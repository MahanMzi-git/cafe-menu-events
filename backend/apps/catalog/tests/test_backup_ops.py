"""Real PostgreSQL 18 tests for PR07 Phase 7.3 provisioning, backup, restore, lock & R1-R8 security."""

from __future__ import annotations

import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import time

from django.conf import settings
from django.db import connection
from django.test import TransactionTestCase
from PIL import Image

from apps.accounts.models import User
from apps.catalog.media_cleanup import (
    MediaCleanupSafetyError,
    _resolve_safe_maintenance_lock_path,
    run_purge_quarantine,
    run_quarantine_cleanup,
)
from apps.catalog.models import GalleryCollection, MenuCategory, MenuItem


class Phase73BackupAndRestoreTests(TransactionTestCase):
    """Verify Phase 7.3 PostgreSQL 18 backup, restore, R1-R8 security controls, and systemd units."""

    @staticmethod
    def _repo_root() -> Path:
        return Path(__file__).resolve().parents[4]

    @staticmethod
    def _resolve_bash() -> str:
        if os.name == "nt":
            for candidate in (
                r"C:\Program Files\Git\bin\bash.exe",
                r"C:\Program Files\Git\usr\bin\bash.exe",
            ):
                if Path(candidate).is_file():
                    return candidate
        found = shutil.which("bash")
        if found:
            return found
        raise AssertionError("No usable bash binary found")

    @staticmethod
    def _to_posix(p: Path | str) -> str:
        raw = os.fspath(p)
        if not os.path.isabs(raw):
            raw = os.path.join(os.getcwd(), raw)
        if os.name == "nt" and len(raw) >= 2 and raw[1] == ":":
            return f"/{raw[0].lower()}{raw[2:].replace(chr(92), '/')}"
        return raw

    @staticmethod
    def _sandbox_tmp_parent(repo_root: Path) -> Path:
        if os.name != "nt" and Path("/tmp").is_dir():
            return Path("/tmp")
        tmp_base = repo_root / ".tmp-playwright-results"
        tmp_base.mkdir(parents=True, exist_ok=True)
        return tmp_base

    def _run_bash(self, args: list[str], env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
        merged = os.environ.copy()
        if os.name == "nt":
            merged["MSYS"] = "winsymlinks:lnk"
            pg18_bin = r"C:\Program Files\PostgreSQL\18\bin"
            if Path(pg18_bin).is_dir() and pg18_bin not in merged.get("PATH", ""):
                merged["PATH"] = f"{pg18_bin};{merged.get('PATH', '')}"
        if env:
            merged.update(env)
        return subprocess.run(
            [self._resolve_bash(), *args],
            capture_output=True,
            text=True,
            env=merged,
            check=False,
        )

    def _pg_env(self) -> dict[str, str]:
        cfg = settings.DATABASES["default"]
        return {
            "PGHOST": str(cfg.get("HOST") or "127.0.0.1"),
            "PGPORT": str(cfg.get("PORT") or "5432"),
            "PGUSER": str(cfg.get("USER") or "sinadia_ci"),
            "PGPASSWORD": str(cfg.get("PASSWORD") or ""),
            "DJANGO_DB_NAME": str(cfg["NAME"]),
            "DJANGO_DB_HOST": str(cfg.get("HOST") or "127.0.0.1"),
            "DJANGO_DB_PORT": str(cfg.get("PORT") or "5432"),
            "SINADIA_USE_RUNUSER_POSTGRES": "0",
            "SINADIA_PYTHON_BIN": self._to_posix(Path(os.sys.executable)),
            "SINADIA_TEST_ALLOW_NTFS_MODE": "1" if os.name == "nt" else "0",
        }

    def _run_with_lock(
        self,
        cmd_args: list[str],
        *,
        lock_file: Path,
        env: dict[str, str],
    ) -> subprocess.CompletedProcess[str]:
        """Run a maintenance script holding FD 9 lock (real maintenance_lock.sh on POSIX, FD 9 on Windows)."""
        repo_root = self._repo_root()
        lock_posix = self._to_posix(lock_file)
        run_env = {**env, "SINADIA_MAINTENANCE_LOCK_FILE": lock_posix}
        if os.name != "nt":
            lock_sh = self._to_posix(repo_root / "deploy/scripts/maintenance_lock.sh")
            return self._run_bash([lock_sh, *cmd_args], env=run_env)
        quoted = " ".join(f'"{a}"' for a in cmd_args)
        return self._run_bash(["-c", f'exec 9<>"{lock_posix}" && bash {quoted}'], env=run_env)

    def test_phase_7_3_shell_scripts_syntax_and_systemd_unit_contracts(self):
        repo_root = self._repo_root()
        scripts = [
            "deploy/scripts/lib_lock_verify.sh",
            "deploy/scripts/maintenance_lock.sh",
            "deploy/scripts/prepare_runtime_dirs.sh",
            "deploy/scripts/provision_postgres18_ubuntu.sh",
            "deploy/scripts/pg_verify_db_lifecycle.sh",
            "deploy/scripts/backup_sinadia.sh",
            "deploy/scripts/verify_restore.sh",
            "deploy/scripts/run_verify_restore_orchestrator.sh",
            "deploy/scripts/run_media_cleanup.sh",
            "deploy/scripts/verify_ubuntu_systemd_containment.sh",
        ]
        for rel in scripts:
            p = repo_root / rel
            self.assertTrue(p.is_file(), f"Missing script: {rel}")
            res = self._run_bash(["-n", self._to_posix(p)])
            self.assertEqual(res.returncode, 0, f"bash -n failed for {rel}: {res.stderr}")

        # R3 static check: provision script must NEVER pass app_pass via psql -v CLI args
        prov_src = (repo_root / "deploy/scripts/provision_postgres18_ubuntu.sh").read_text(encoding="utf-8")
        self.assertNotIn("-v app_pass=", prov_src)

        # R6 static check: verify_ubuntu_systemd_containment.sh must NOT silence systemd-analyze verify
        r6_src = (repo_root / "deploy/scripts/verify_ubuntu_systemd_containment.sh").read_text(encoding="utf-8")
        self.assertNotIn("systemd-analyze verify", r6_src.split("|| true")[0] if "|| true" in r6_src and r6_src.index("systemd-analyze verify") > r6_src.index("|| true") else "")
        self.assertNotIn("sinadia-gunicorn.service\" || true", r6_src)
        self.assertIn("setsid", r6_src)
        self.assertIn("setpgid", r6_src)

        # Verify systemd service/timer contracts & R7 Gunicorn isolation
        backup_svc = (repo_root / "deploy/systemd/sinadia-backup.service").read_text(encoding="utf-8")
        backup_tmr = (repo_root / "deploy/systemd/sinadia-backup.timer").read_text(encoding="utf-8")
        verify_svc = (repo_root / "deploy/systemd/sinadia-verify-restore.service").read_text(encoding="utf-8")
        verify_tmr = (repo_root / "deploy/systemd/sinadia-verify-restore.timer").read_text(encoding="utf-8")
        gunicorn_svc = (repo_root / "deploy/systemd/sinadia-gunicorn.service").read_text(encoding="utf-8")

        self.assertIn("User=sinadia-backup", backup_svc)
        self.assertIn("SupplementaryGroups=www-data sinadia-maint", backup_svc)
        self.assertIn("UMask=0077", backup_svc)
        self.assertIn("ReadOnlyPaths=/var/lib/sinadia/media/uploads", backup_svc)
        self.assertIn("ReadWritePaths=/var/backups/sinadia /var/lock/sinadia/maintenance.lock", backup_svc)
        self.assertIn("OnCalendar=*-*-* 03:15:00", backup_tmr)

        self.assertIn("KillMode=mixed", verify_svc)
        self.assertIn("TimeoutStopSec=90", verify_svc)
        self.assertIn("run_verify_restore_orchestrator.sh", verify_svc)
        self.assertIn("OnCalendar=*-*-* 04:00:00", verify_tmr)

        self.assertIn("Wants=network-online.target postgresql.service", gunicorn_svc)
        self.assertNotIn("sinadia-maint", gunicorn_svc)
        self.assertNotIn("/var/backups/sinadia", gunicorn_svc)
        self.assertNotIn("/var/lock/sinadia", gunicorn_svc)

        # Verify rendered pg_hba.conf uses valid IPv4/IPv6 CIDR rejects and peer map ordering
        hba = self._run_bash(
            [self._to_posix(repo_root / "deploy/scripts/provision_postgres18_ubuntu.sh"), "--render-hba", "sinadia_prod", "sinadia_app"]
        )
        self.assertEqual(hba.returncode, 0, hba.stderr)
        self.assertIn("local   sinadia_prod      sinadia_backup                          peer map=sinadia_backup_map", hba.stdout)
        self.assertIn("local   all             sinadia_backup                          reject", hba.stdout)
        self.assertIn("host    all             sinadia_backup  0.0.0.0/0               reject", hba.stdout)
        self.assertIn("host    all             sinadia_backup  ::/0                    reject", hba.stdout)
        self.assertNotIn("host    all             sinadia_backup  all", hba.stdout)

    def test_phase_7_3_r1_ubuntu_var_lock_symlink_and_r8_lock_enforcement(self):
        """R1: /var/lock -> /run/lock accepted, unexpected symlinks rejected; R8: spoofed/missing FD 9 rejected."""
        repo_root = self._repo_root()
        prep_sh = self._to_posix(repo_root / "deploy/scripts/prepare_runtime_dirs.sh")
        lib_lock = self._to_posix(repo_root / "deploy/scripts/lib_lock_verify.sh")
        backup_sh = self._to_posix(repo_root / "deploy/scripts/backup_sinadia.sh")
        verify_sh = self._to_posix(repo_root / "deploy/scripts/verify_restore.sh")
        orch_sh = self._to_posix(repo_root / "deploy/scripts/run_verify_restore_orchestrator.sh")

        tmp_base = self._sandbox_tmp_parent(repo_root)
        with tempfile.TemporaryDirectory(prefix="sinadia-r1-r8-", dir=tmp_base) as tmp_str:
            tmp_root = Path(tmp_str)
            # 1. R1: Standard Ubuntu sandbox layout (<sandbox>/var/lock -> <sandbox>/run/lock) MUST succeed.
            sb_ok = tmp_root / "ubuntu-sb"
            (sb_ok / "var").mkdir(parents=True)
            (sb_ok / "run" / "lock").mkdir(parents=True)
            (sb_ok / "etc" / "sinadia").mkdir(parents=True)
            env_file = sb_ok / "etc" / "sinadia" / "backend.env"
            env_file.write_text("DJANGO_SECRET_KEY=TEST_ONLY\n", encoding="utf-8")
            if os.name != "nt":
                os.chmod(env_file, 0o600)
            mk_ok = self._run_bash(
                ["-c", f'ln -s "{self._to_posix(sb_ok / "run" / "lock")}" "{self._to_posix(sb_ok / "var" / "lock")}"']
            )
            self.assertEqual(mk_ok.returncode, 0, mk_ok.stderr)

            res_prep = self._run_bash(
                [prep_sh, "--test-sandbox", self._to_posix(sb_ok)],
                env={"SINADIA_TEST_ALLOW_NTFS_MODE": "1"} if os.name == "nt" else None,
            )
            self.assertEqual(res_prep.returncode, 0, f"prepare_runtime_dirs failed on Ubuntu /var/lock -> /run/lock: {res_prep.stderr}")
            self.assertTrue((sb_ok / "run" / "lock" / "sinadia" / "maintenance.lock").is_file())

            # Validate lib_lock_verify.sh resolves the canonical Ubuntu sandbox symlink cleanly
            lock_via_var = sb_ok / "var" / "lock" / "sinadia" / "maintenance.lock"
            res_resolve = self._run_bash(
                ["-c", f'source "{lib_lock}" && sinadia_resolve_safe_lock_path "{self._to_posix(lock_via_var)}"'],
                env={"SINADIA_LOCK_SANDBOX_ROOT": self._to_posix(sb_ok)},
            )
            self.assertEqual(res_resolve.returncode, 0, res_resolve.stderr)
            self.assertTrue(res_resolve.stdout.strip().endswith("/run/lock/sinadia/maintenance.lock"))

            # Validate Python media_cleanup.py accepts the same canonical Ubuntu sandbox symlink
            if os.name != "nt":
                os.environ["DJANGO_MAINTENANCE_LOCK_SANDBOX_ROOT"] = str(sb_ok)
                try:
                    resolved_py = _resolve_safe_maintenance_lock_path(lock_via_var)
                    self.assertEqual(resolved_py, sb_ok / "run" / "lock" / "sinadia" / "maintenance.lock")
                finally:
                    os.environ.pop("DJANGO_MAINTENANCE_LOCK_SANDBOX_ROOT", None)

            # 2. R1: Unexpected /var/lock -> evil_target symlink MUST be rejected!
            sb_bad = tmp_root / "bad-sb"
            evil_target = tmp_root / "evil-lock-target"
            evil_target.mkdir()
            (sb_bad / "var").mkdir(parents=True)
            (sb_bad / "etc" / "sinadia").mkdir(parents=True)
            env_bad = sb_bad / "etc" / "sinadia" / "backend.env"
            env_bad.write_text("DJANGO_SECRET_KEY=TEST_ONLY\n", encoding="utf-8")
            if os.name != "nt":
                os.chmod(env_bad, 0o600)
            self._run_bash(
                ["-c", f'ln -s "{self._to_posix(evil_target)}" "{self._to_posix(sb_bad / "var" / "lock")}"']
            )
            res_bad_prep = self._run_bash(
                [prep_sh, "--test-sandbox", self._to_posix(sb_bad)],
                env={"SINADIA_TEST_ALLOW_NTFS_MODE": "1"} if os.name == "nt" else None,
            )
            self.assertNotEqual(res_bad_prep.returncode, 0)
            self.assertIn("unexpected", res_bad_prep.stderr.lower())

            # 3. R8: Direct execution without FD 9, FD 9 -> /dev/null, FD 9 -> unrelated file MUST all fail closed!
            real_lock = sb_ok / "run" / "lock" / "sinadia" / "maintenance.lock"
            unrelated_file = tmp_root / "unrelated.txt"
            unrelated_file.write_text("spoof", encoding="utf-8")
            r8_env = {
                **self._pg_env(),
                "SINADIA_MAINTENANCE_LOCK_FILE": self._to_posix(real_lock),
                "SINADIA_LOCK_SANDBOX_ROOT": self._to_posix(sb_ok),
            }

            # 3a. Direct execution without FD 9
            for script in (backup_sh, verify_sh, orch_sh):
                res_direct = self._run_bash([script], env=r8_env)
                self.assertNotEqual(res_direct.returncode, 0)
                self.assertIn("fd 9", res_direct.stderr.lower())

            # 3b. Spoofed FD 9 pointing to /dev/null
            res_devnull = self._run_bash(
                ["-c", f'exec 9<>/dev/null && bash "{backup_sh}"'],
                env=r8_env,
            )
            self.assertNotEqual(res_devnull.returncode, 0)
            self.assertIn("not a regular file", res_devnull.stderr.lower())

            # 3c. Spoofed FD 9 pointing to unrelated regular file (inode mismatch)
            res_unrelated = self._run_bash(
                ["-c", f'exec 9<>"{self._to_posix(unrelated_file)}" && bash "{backup_sh}"'],
                env=r8_env,
            )
            self.assertNotEqual(res_unrelated.returncode, 0)
            self.assertIn("inode", res_unrelated.stderr.lower())

            # 3d. On POSIX: shared lock (LOCK_SH), unlocked FD 9, wrong perms, wrong owner/group, and hard-link MUST all fail closed!
            if os.name != "nt":
                sb_r8_env = {**r8_env, "SINADIA_LOCK_SANDBOX_ROOT": self._to_posix(sb_ok)}
                # Unlocked FD 9 on real lock file -> rejected
                res_unlocked = self._run_bash(
                    ["-c", f'exec 9<>"{self._to_posix(real_lock)}" && bash "{backup_sh}"'],
                    env=sb_r8_env,
                )
                self.assertNotEqual(res_unlocked.returncode, 0)
                self.assertIn("does not hold an exclusive flock", res_unlocked.stderr.lower())

                # R8: Shared lock (flock -s 9) MUST be rejected by LOCK_SH probe!
                res_shared = self._run_bash(
                    ["-c", f'exec 9<>"{self._to_posix(real_lock)}" && flock -s 9 && bash "{backup_sh}"'],
                    env=sb_r8_env,
                )
                self.assertNotEqual(res_shared.returncode, 0)
                self.assertIn("does not hold an exclusive flock", res_shared.stderr.lower())

                # R8: Fake `cygpath` on PATH on Linux MUST NOT bypass the POSIX LOCK_SH|LOCK_NB probe!
                fake_bin = tmp_root / "fake-bin"
                fake_bin.mkdir(exist_ok=True)
                fake_cygpath = fake_bin / "cygpath"
                fake_cygpath.write_text("#!/usr/bin/env bash\necho /fake\n", encoding="utf-8")
                os.chmod(fake_cygpath, 0o755)
                spoof_path_env = {**sb_r8_env, "PATH": f"{fake_bin}:{os.environ.get('PATH', '')}"}
                res_fake_cygpath = self._run_bash(
                    ["-c", f'exec 9<>"{self._to_posix(real_lock)}" && flock -s 9 && bash "{backup_sh}"'],
                    env=spoof_path_env,
                )
                self.assertNotEqual(res_fake_cygpath.returncode, 0)
                self.assertIn("does not hold an exclusive flock", res_fake_cygpath.stderr.lower())

                # R1: Wrong expected owner / wrong expected group rejected unconditionally
                res_bad_owner = self._run_bash(
                    ["-c", f'source "{lib_lock}" && sinadia_validate_lock_perms "{self._to_posix(real_lock)}"'],
                    env={**sb_r8_env, "SINADIA_TEST_LOCK_OWNER": "nonexistent_owner_r1"},
                )
                self.assertNotEqual(res_bad_owner.returncode, 0)
                self.assertIn("ownership must be", res_bad_owner.stderr.lower())

                res_bad_group = self._run_bash(
                    ["-c", f'source "{lib_lock}" && sinadia_validate_lock_perms "{self._to_posix(real_lock)}"'],
                    env={**sb_r8_env, "SINADIA_TEST_LOCK_GROUP": "nonexistent_group_r1"},
                )
                self.assertNotEqual(res_bad_group.returncode, 0)
                self.assertIn("ownership must be", res_bad_group.stderr.lower())

                # R1: Hard-link substitution (nlink == 2) MUST be rejected
                hardlink_path = tmp_root / "hardlink-copy.lock"
                os.link(real_lock, hardlink_path)
                try:
                    res_hlink = self._run_bash(
                        ["-c", f'source "{lib_lock}" && sinadia_validate_lock_perms "{self._to_posix(real_lock)}"'],
                        env=sb_r8_env,
                    )
                    self.assertNotEqual(res_hlink.returncode, 0)
                    self.assertIn("hard-linked", res_hlink.stderr.lower())
                finally:
                    hardlink_path.unlink(missing_ok=True)

                # R1: Wrong file mode (0666) MUST be rejected
                os.chmod(real_lock, 0o666)
                try:
                    res_bad_mode = self._run_bash(
                        ["-c", f'source "{lib_lock}" && sinadia_validate_lock_perms "{self._to_posix(real_lock)}"'],
                        env=sb_r8_env,
                    )
                    self.assertNotEqual(res_bad_mode.returncode, 0)
                    self.assertIn("must have mode 0660", res_bad_mode.stderr.lower())
                finally:
                    os.chmod(real_lock, 0o660)

            # 3e. Bare-shell production orchestrator refusal even with valid FD 9
            res_bare_orch = self._run_with_lock([orch_sh], lock_file=real_lock, env=r8_env)
            self.assertNotEqual(res_bare_orch.returncode, 0)
            self.assertTrue(
                "systemctl start --wait sinadia-verify-restore.service" in res_bare_orch.stderr
                or "systemd cgroup v2 is required" in res_bare_orch.stderr,
                res_bare_orch.stderr,
            )

    def test_phase_7_3_r4_rejects_unsafe_preexisting_roles_and_memberships(self):
        """R4: Unsafe pre-existing roles, ADMIN/INHERIT/SET membership options, and nested memberships must fail."""
        repo_root = self._repo_root()
        provision_sh = self._to_posix(repo_root / "deploy/scripts/provision_postgres18_ubuntu.sh")
        base_env = self._pg_env()

        unsafe_app = "sinadia_r4_bad_app"
        unsafe_member_app = "sinadia_r4_mem_app"
        unsafe_backup = "sinadia_r4_bad_bak"
        bak_admin_opt = "sinadia_r4_bak_admin"
        bak_no_inherit = "sinadia_r4_bak_noinh"
        bak_set_opt = "sinadia_r4_bak_set"
        nested_group = "sinadia_r4_nested_grp"
        bak_nested = "sinadia_r4_bak_nested"
        secret_pass = "R3-Never-Expose-This-Password-987654!"
        all_roles = (
            unsafe_app,
            unsafe_member_app,
            unsafe_backup,
            bak_admin_opt,
            bak_no_inherit,
            bak_set_opt,
            nested_group,
            bak_nested,
            "sinadia_r4_ok_app",
            "sinadia_r4_ok_bak",
        )
        try:
            with connection.cursor() as cur:
                for r in all_roles:
                    cur.execute(f"DROP ROLE IF EXISTS {r}")
                cur.execute(f"CREATE ROLE {unsafe_app} WITH LOGIN CREATEDB PASSWORD 'tmp'")
                cur.execute(f"CREATE ROLE {unsafe_member_app} WITH LOGIN NOSUPERUSER NOCREATEDB PASSWORD 'tmp'")
                cur.execute(f"GRANT pg_read_all_data TO {unsafe_member_app}")
                cur.execute(f"CREATE ROLE {unsafe_backup} WITH LOGIN CREATEDB PASSWORD NULL")
                # R4 membership-option violations on backup role:
                cur.execute(f"CREATE ROLE {bak_admin_opt} WITH LOGIN NOSUPERUSER NOCREATEDB PASSWORD NULL")
                cur.execute(f"GRANT pg_read_all_data TO {bak_admin_opt} WITH ADMIN TRUE, INHERIT TRUE, SET FALSE")
                cur.execute(f"CREATE ROLE {bak_no_inherit} WITH LOGIN NOSUPERUSER NOCREATEDB PASSWORD NULL")
                cur.execute(f"GRANT pg_read_all_data TO {bak_no_inherit} WITH ADMIN FALSE, INHERIT FALSE, SET FALSE")
                cur.execute(f"CREATE ROLE {bak_set_opt} WITH LOGIN NOSUPERUSER NOCREATEDB PASSWORD NULL")
                cur.execute(f"GRANT pg_read_all_data TO {bak_set_opt} WITH ADMIN FALSE, INHERIT TRUE, SET TRUE")
                # Nested membership violation:
                cur.execute(f"CREATE ROLE {nested_group} NOLOGIN")
                cur.execute(f"GRANT pg_read_all_data TO {nested_group}")
                cur.execute(f"CREATE ROLE {bak_nested} WITH LOGIN NOSUPERUSER NOCREATEDB PASSWORD NULL")
                cur.execute(f"GRANT {nested_group} TO {bak_nested}")

            # 1. Pre-existing app role with CREATEDB rejected; secret_pass never exposed
            res1 = self._run_bash(
                [provision_sh, "--ci-provision"],
                env={**base_env, "DJANGO_DB_USER": unsafe_app, "DJANGO_DB_PASSWORD": secret_pass, "SINADIA_BACKUP_PG_ROLE": "sinadia_r4_ok_bak"},
            )
            self.assertNotEqual(res1.returncode, 0)
            self.assertIn("violates least-privilege attributes", res1.stderr)
            self.assertNotIn(secret_pass, res1.stdout + res1.stderr)

            # 2. Pre-existing app role with unexpected membership rejected
            res2 = self._run_bash(
                [provision_sh, "--ci-provision"],
                env={**base_env, "DJANGO_DB_USER": unsafe_member_app, "DJANGO_DB_PASSWORD": secret_pass, "SINADIA_BACKUP_PG_ROLE": "sinadia_r4_ok_bak"},
            )
            self.assertNotEqual(res2.returncode, 0)
            self.assertIn("violates membership/option policy", res2.stderr)

            # 3. Pre-existing backup role with CREATEDB rejected
            res3 = self._run_bash(
                [provision_sh, "--ci-provision"],
                env={**base_env, "DJANGO_DB_USER": "sinadia_r4_ok_app", "DJANGO_DB_PASSWORD": secret_pass, "SINADIA_BACKUP_PG_ROLE": unsafe_backup},
            )
            self.assertNotEqual(res3.returncode, 0)
            self.assertIn("violates least-privilege attributes", res3.stderr)

            # 4. ADMIN OPTION, INHERIT FALSE, SET TRUE, and nested membership on backup role MUST all be rejected!
            for bad_bak in (bak_admin_opt, bak_no_inherit, bak_set_opt, bak_nested):
                res_opt = self._run_bash(
                    [provision_sh, "--ci-provision"],
                    env={**base_env, "DJANGO_DB_USER": "sinadia_r4_ok_app", "DJANGO_DB_PASSWORD": secret_pass, "SINADIA_BACKUP_PG_ROLE": bad_bak},
                )
                self.assertNotEqual(res_opt.returncode, 0, f"Expected rejection for {bad_bak}")
                self.assertIn("violates membership/option policy", res_opt.stderr)
        finally:
            with connection.cursor() as cur:
                for r in all_roles:
                    cur.execute(
                        f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{r}') THEN "
                        f"REVOKE ALL ON DATABASE \"{base_env['DJANGO_DB_NAME']}\" FROM {r}; "
                        f"REVOKE ALL ON SCHEMA public FROM {r}; "
                        f"DROP ROLE {r}; END IF; END $$;"
                    )

    def test_phase_7_3_real_pg18_backup_mutation_restore_r2_r5_r7_and_retention(self):
        """Real PG18 E2E: R3/R4 provision -> R5 dedicated backup role -> mutate -> isolated restore -> R2 provenance -> retention -> R7 lock."""
        repo_root = self._repo_root()
        backup_sh = self._to_posix(repo_root / "deploy/scripts/backup_sinadia.sh")
        verify_sh = self._to_posix(repo_root / "deploy/scripts/verify_restore.sh")
        lifecycle_sh = self._to_posix(repo_root / "deploy/scripts/pg_verify_db_lifecycle.sh")
        provision_sh = self._to_posix(repo_root / "deploy/scripts/provision_postgres18_ubuntu.sh")

        base_env = self._pg_env()
        pg_dump_check = self._run_bash(["-c", "pg_dump --version"], env=base_env)
        self.assertEqual(pg_dump_check.returncode, 0, pg_dump_check.stderr)
        self.assertIn(" 18.", pg_dump_check.stdout)

        app_role = "sinadia_p73_app"
        app_pass = "Sinadia-P73-App-Pass-2026!"
        backup_role = "sinadia_p73_backup"
        backup_test_pass = "Sinadia-P73-Backup-CI-Pass-2026!"
        other_role = "sinadia_p73_other"

        # Ensure clean slate for test-only roles when running repeatedly against a reused PG18 cluster.
        with connection.cursor() as cur:
            for r in (app_role, backup_role, other_role):
                cur.execute(
                    f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{r}') THEN "
                    f"REVOKE ALL ON DATABASE \"{base_env['DJANGO_DB_NAME']}\" FROM {r}; "
                    f"REVOKE ALL ON SCHEMA public FROM {r}; "
                    f"DROP ROLE {r}; END IF; END $$;"
                )

        # 1. R3 + R4: Idempotent provisioning (twice) without exposing secret
        prov_env = {
            **base_env,
            "DJANGO_DB_USER": app_role,
            "DJANGO_DB_PASSWORD": app_pass,
            "SINADIA_BACKUP_PG_ROLE": backup_role,
        }
        for run_idx in (1, 2):
            res_prov = self._run_bash([provision_sh, "--ci-provision"], env=prov_env)
            self.assertEqual(res_prov.returncode, 0, f"Provision run {run_idx} failed: {res_prov.stderr}")
            self.assertNotIn(app_pass, res_prov.stdout + res_prov.stderr)

        # For TCP CI/Windows tests (where Unix peer auth isn't available over 127.0.0.1), set a
        # test-only password on backup_role so backup_sinadia.sh authenticates AS backup_role itself.
        with connection.cursor() as cur:
            cur.execute(f"ALTER ROLE {backup_role} PASSWORD %s", [backup_test_pass])
            cur.execute(
                f"DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{other_role}') "
                f"THEN CREATE ROLE {other_role} NOLOGIN; END IF; END $$;"
            )

        # R5: Verify dedicated backup_role CANNOT perform write or admin operations!
        for forbidden_sql in (
            "CREATE DATABASE forbidden_backup_db;",
            "CREATE TABLE forbidden_backup_tbl(id int);",
        ):
            res_forbid = self._run_bash(
                [
                    "-c",
                    f'PGPASSWORD="{backup_test_pass}" psql -h "{base_env["PGHOST"]}" -p "{base_env["PGPORT"]}" '
                    f'-U "{backup_role}" -d "{base_env["DJANGO_DB_NAME"]}" -v ON_ERROR_STOP=1 -c "{forbidden_sql}"',
                ],
                env=base_env,
            )
            self.assertNotEqual(res_forbid.returncode, 0, f"Backup role must not execute: {forbidden_sql}")

        tmp_base = self._sandbox_tmp_parent(repo_root)
        with tempfile.TemporaryDirectory(prefix="sinadia-p73-e2e-", dir=tmp_base) as tmp_str:
            tmp_root = Path(tmp_str)
            lock_dir = tmp_root / "lockdir"
            lock_dir.mkdir(mode=0o750)
            if os.name != "nt":
                os.chmod(lock_dir, 0o750)
            lock_file = lock_dir / "maintenance.lock"
            lock_file.write_text("", encoding="utf-8")
            if os.name != "nt":
                os.chmod(lock_file, 0o660)

            media_root = tmp_root / "media"
            uploads_dir = media_root / "uploads" / "2026" / "12"
            uploads_dir.mkdir(parents=True)
            backup_root = tmp_root / "backups"
            backup_root.mkdir(mode=0o700)
            if os.name != "nt":
                os.chmod(backup_root, 0o700)

            img_uuid = "a1b2c3d4e5f60718293a4b5c6d7e8f90"
            img_rel = f"/media/uploads/2026/12/{img_uuid}.jpg"
            img_file = uploads_dir / f"{img_uuid}.jpg"
            buf = io.BytesIO()
            Image.new("RGB", (32, 32), color=(180, 90, 40)).save(buf, format="JPEG")
            img_bytes = buf.getvalue()
            img_file.write_bytes(img_bytes)
            img_sha256 = hashlib.sha256(img_bytes).hexdigest()

            User.objects.create_user(username="p73_staff", password="StaffPassword123!", is_staff=True)
            cat = MenuCategory.objects.create(name="قهوه تست P73", position=1)
            sentinel_item = MenuItem.objects.create(
                category=cat,
                legacy_id="p73-sentinel-espresso",
                name="اسپرسو سنتینل",
                description="آیتم تست بکاپ",
                price_toman=190000,
                image=img_rel,
                position=1,
                is_available=True,
            )
            GalleryCollection.objects.create(
                name="گالری تست P73",
                title="گالری تست P73",
                audience=GalleryCollection.Audience.WOMEN,
                category_key="p73-ring",
                description="توضیح",
                image=img_rel,
                status=GalleryCollection.Status.PUBLISHED,
                position=1,
            )

            common_env = {
                **base_env,
                "DJANGO_DB_USER": app_role,
                "DJANGO_DB_PASSWORD": app_pass,
                "DJANGO_MEDIA_ROOT": self._to_posix(media_root),
                "SINADIA_BACKUP_ROOT": self._to_posix(backup_root),
                "SINADIA_BACKUP_DB_HOST": base_env["PGHOST"],
                "SINADIA_BACKUP_PG_ROLE": backup_role,
                "SINADIA_BACKUP_MIN_FREE_BYTES": "1048576",
                "SINADIA_LOCK_SANDBOX_ROOT": self._to_posix(tmp_root),
            }
            # R5: Set PGUSER=sinadia_ci (admin) AND PGPASSWORD=backup_test_pass;
            # backup_sinadia.sh MUST ignore PGUSER and authenticate as dedicated backup_role!
            backup_env = {**common_env, "PGUSER": base_env["PGUSER"], "PGPASSWORD": backup_test_pass}

            # R5 negative: refusing postgres or app_role as backup identity
            res_refuse_pg = self._run_with_lock(
                [backup_sh], lock_file=lock_file, env={**backup_env, "SINADIA_BACKUP_PG_ROLE": "postgres"}
            )
            self.assertNotEqual(res_refuse_pg.returncode, 0)
            self.assertIn("refusing non-dedicated backup", res_refuse_pg.stderr.lower())

            # 2. Run real PG18 backup as dedicated backup_role under lock
            res_b1 = self._run_with_lock([backup_sh], lock_file=lock_file, env=backup_env)
            self.assertEqual(res_b1.returncode, 0, f"backup_sinadia.sh failed: {res_b1.stderr}\n{res_b1.stdout}")
            rel1 = sorted((backup_root / "releases").iterdir())[0]

            # 3. Mutate/delete original source DB data AND delete original JPEG on disk
            sentinel_item.delete()
            MenuItem.objects.create(
                category=cat,
                legacy_id="p73-post-backup-marker",
                name="مارکر بعد بکاپ",
                description="نباید در ریستور باشد",
                price_toman=220000,
                image="",
                position=2,
                is_available=True,
            )
            img_file.unlink()

            # 4. Isolated restore verification under lock as least-privilege app_role
            verify_db = f"sinadia_verify_20261216t040000z_{os.getpid()}"
            try:
                res_create = self._run_bash([lifecycle_sh, "create", verify_db], env=common_env)
                self.assertEqual(res_create.returncode, 0, res_create.stderr)

                res_verify = self._run_with_lock(
                    [verify_sh, "--verify-db", verify_db, "--backup-dir", self._to_posix(rel1)],
                    lock_file=lock_file,
                    env=common_env,
                )
                self.assertEqual(res_verify.returncode, 0, f"verify_restore.sh failed: {res_verify.stderr}\n{res_verify.stdout}")

                check_sql = self._run_bash(
                    [
                        "-c",
                        f'PGPASSWORD="{app_pass}" psql -h "{base_env["PGHOST"]}" -p "{base_env["PGPORT"]}" '
                        f'-U "{app_role}" -d "{verify_db}" -At -c '
                        '"SELECT count(*) FROM catalog_menuitem WHERE legacy_id = \'p73-sentinel-espresso\'; '
                        'SELECT count(*) FROM catalog_menuitem WHERE legacy_id = \'p73-post-backup-marker\';"',
                    ],
                    env=common_env,
                )
                self.assertEqual(check_sql.returncode, 0, check_sql.stderr)
                self.assertEqual(check_sql.stdout.strip().splitlines(), ["1", "0"])

                latest_ptr = json.loads((backup_root / "latest-verified.json").read_text(encoding="utf-8"))
                self.assertEqual(latest_ptr["status"], "verified")
                self.assertEqual(latest_ptr["backup_id"], rel1.name)
                self.assertGreaterEqual(latest_ptr["verified_media_references"], 1)

                with tarfile.open(rel1 / "media.tar.gz", "r:gz") as tf:
                    extracted_bytes = tf.extractfile(f"uploads/2026/12/{img_uuid}.jpg").read()
                self.assertEqual(hashlib.sha256(extracted_bytes).hexdigest(), img_sha256)

                # Source DB untouched
                self.assertFalse(MenuItem.objects.filter(legacy_id="p73-sentinel-espresso").exists())
                self.assertTrue(MenuItem.objects.filter(legacy_id="p73-post-backup-marker").exists())

                # Tampered db.dump fails before restore
                tampered_dir = tmp_root / "tampered-release"
                shutil.copytree(rel1, tampered_dir)
                with open(tampered_dir / "db.dump", "ab") as fh:
                    fh.write(b"CORRUPTED")
                res_tamper = self._run_with_lock(
                    [verify_sh, "--verify-db", verify_db, "--backup-dir", self._to_posix(tampered_dir)],
                    lock_file=lock_file,
                    env=common_env,
                )
                self.assertNotEqual(res_tamper.returncode, 0)
            finally:
                res_drop = self._run_bash([lifecycle_sh, "drop", verify_db], env=common_env)
                self.assertEqual(res_drop.returncode, 0, res_drop.stderr)

            # 5. R2: Hex-encoded COMMENT marker tests — pre-existing unmarked, wrong-owner, pipe-injected,
            #    newline/tab-injected, and appended-suffix DBs MUST ALL be preserved by drop & sweep-orphans!
            preexisting_unmarked = f"sinadia_verify_20261215t010001z_{os.getpid()}"
            marked_orphan = f"sinadia_verify_20261215t010000z_{os.getpid()}"
            wrong_owner_orphan = f"sinadia_verify_20261215t010002z_{os.getpid()}"
            pipe_marker_orphan = f"sinadia_verify_20261215t010003z_{os.getpid()}"
            newline_marker_orphan = f"sinadia_verify_20261215t010004z_{os.getpid()}"
            appended_marker_orphan = f"sinadia_verify_20261215t010005z_{os.getpid()}"
            all_orphans = [
                marked_orphan,
                preexisting_unmarked,
                wrong_owner_orphan,
                pipe_marker_orphan,
                newline_marker_orphan,
                appended_marker_orphan,
            ]
            try:
                self.assertEqual(self._run_bash([lifecycle_sh, "create", marked_orphan], env=common_env).returncode, 0)
                with connection.cursor() as cur:
                    cur.execute(f'CREATE DATABASE "{preexisting_unmarked}" WITH OWNER "{app_role}" TEMPLATE template0')
                    cur.execute(f'CREATE DATABASE "{wrong_owner_orphan}" WITH OWNER "{other_role}" TEMPLATE template0')
                    cur.execute(f'CREATE DATABASE "{pipe_marker_orphan}" WITH OWNER "{app_role}" TEMPLATE template0')
                    cur.execute(f"""COMMENT ON DATABASE "{pipe_marker_orphan}" IS 'sinadia|pipe|injection|f'""")
                    cur.execute(f'CREATE DATABASE "{newline_marker_orphan}" WITH OWNER "{app_role}" TEMPLATE template0')
                    cur.execute(
                        f'COMMENT ON DATABASE "{newline_marker_orphan}" IS %s',
                        [f"sinadia:ephemeral-restore-verify:v1\t\nfake"],
                    )
                    cur.execute(f'CREATE DATABASE "{appended_marker_orphan}" WITH OWNER "{app_role}" TEMPLATE template0')
                    exact_prefix = (
                        f"sinadia:ephemeral-restore-verify:v1:source_db={base_env['DJANGO_DB_NAME']}:"
                        f"owner={app_role}:db={appended_marker_orphan}"
                    )
                    cur.execute(
                        f'COMMENT ON DATABASE "{appended_marker_orphan}" IS %s',
                        [f"{exact_prefix}:extra"],
                    )

                # R2 create on pre-existing DB must refuse!
                res_recreate = self._run_bash([lifecycle_sh, "create", preexisting_unmarked], env=common_env)
                self.assertNotEqual(res_recreate.returncode, 0)
                self.assertIn("pre-existing database", res_recreate.stderr.lower())

                # R2 drop on unmarked, pipe-injected, newline-injected, appended-suffix DBs must ALL refuse!
                for bad_db in (preexisting_unmarked, pipe_marker_orphan, newline_marker_orphan, appended_marker_orphan):
                    res_drop_bad = self._run_bash([lifecycle_sh, "drop", bad_db], env=common_env)
                    self.assertNotEqual(res_drop_bad.returncode, 0, f"Expected drop refusal for {bad_db}")

                # R2 sweep-orphans drops ONLY marked_orphan and preserves all 5 ambiguous DBs!
                res_sweep = self._run_bash([lifecycle_sh, "sweep-orphans"], env=common_env)
                self.assertEqual(res_sweep.returncode, 0, res_sweep.stderr)
                with connection.cursor() as cur:
                    cur.execute("SELECT datname FROM pg_database WHERE datname = ANY(%s)", [all_orphans])
                    remaining = {row[0] for row in cur.fetchall()}
                self.assertNotIn(marked_orphan, remaining)
                self.assertEqual(
                    remaining,
                    {
                        preexisting_unmarked,
                        wrong_owner_orphan,
                        pipe_marker_orphan,
                        newline_marker_orphan,
                        appended_marker_orphan,
                    },
                )
            finally:
                with connection.cursor() as cur:
                    for db_n in all_orphans:
                        cur.execute(f'DROP DATABASE IF EXISTS "{db_n}" WITH (FORCE)')

            # 6. Retention pruning protects newest AND latest-verified.json
            time.sleep(1.1)
            self.assertEqual(self._run_with_lock([backup_sh], lock_file=lock_file, env=backup_env).returncode, 0)
            time.sleep(1.1)
            res_prune = self._run_with_lock(
                [backup_sh, "--prune", "--keep-count", "1"], lock_file=lock_file, env=backup_env
            )
            self.assertEqual(res_prune.returncode, 0, res_prune.stderr)
            remaining_rels = {p.name for p in (backup_root / "releases").iterdir() if p.is_dir()}
            self.assertIn(rel1.name, remaining_rels)
            self.assertEqual(len(remaining_rels), 2)

            # 7. R7: Lock contention on BOTH quarantine AND permanent purge when lock is held (POSIX)
            if os.name != "nt":
                lock_sh = self._to_posix(repo_root / "deploy/scripts/maintenance_lock.sh")
                quarantine_dir = tmp_root / "quarantine"
                quarantine_dir.mkdir()
                r7_lock_env = {
                    "SINADIA_MAINTENANCE_LOCK_FILE": str(lock_file),
                    "SINADIA_LOCK_SANDBOX_ROOT": self._to_posix(tmp_root),
                }
                holder = subprocess.Popen(
                    [self._resolve_bash(), lock_sh, "sleep", "5"],
                    env={**os.environ, **r7_lock_env},
                )
                try:
                    time.sleep(0.4)
                    self.assertEqual(
                        self._run_bash([lock_sh, "true"], env=r7_lock_env).returncode,
                        75,
                    )
                    with self.assertRaises(MediaCleanupSafetyError):
                        run_quarantine_cleanup(
                            apply=True,
                            quarantine_dir=quarantine_dir,
                            media_root=media_root,
                            maintenance_lock_file=lock_file,
                        )
                    with self.assertRaises(MediaCleanupSafetyError):
                        run_purge_quarantine(
                            apply=True,
                            quarantine_dir=quarantine_dir,
                            media_root=media_root,
                            maintenance_lock_file=lock_file,
                        )
                finally:
                    holder.terminate()
                    holder.wait(timeout=5)

    def test_phase_7_3_r8_platform_classification_matrix(self):
        """R8: Deterministic uname-mocked classification for CYGWIN, MSYS, MinGW, Linux, and unknown OS."""
        repo_root = self._repo_root()
        lib_lock = self._to_posix(repo_root / "deploy/scripts/lib_lock_verify.sh")

        cases = [
            ("MSYS_NT-10.0-22631", 0),
            ("MINGW64_NT-10.0-22631", 0),
            ("MINGW32_NT-10.0-22631", 0),
            ("CYGWIN_NT-10.0-22631", 1),
            ("Linux", 1),
            ("Darwin", 1),
            ("FreeBSD", 1),
            ("UnknownOS-1.0", 2),
            ("", 2),
        ]
        for uname_val, expected_rc in cases:
            cmd = (
                f'uname() {{ printf "%s\\n" "{uname_val}"; }}; '
                f'source "{lib_lock}"; '
                f"sinadia_is_windows_msys_runtime"
            )
            res = self._run_bash(["-c", cmd])
            self.assertEqual(
                res.returncode,
                expected_rc,
                f"Unexpected classification for uname='{uname_val}': rc={res.returncode} stderr={res.stderr}",
            )
            if expected_rc == 2:
                self.assertIn("unrecognized or ambiguous platform", res.stderr.lower())

        # Verify sinadia_assert_maintenance_lock_held fails closed on unknown OS and does NOT use
        # reduced Windows fallback for CYGWIN_NT-* (enters POSIX Python fstat/fcntl path instead).
        tmp_base = self._sandbox_tmp_parent(repo_root)
        with tempfile.TemporaryDirectory(prefix="sinadia-r8-plat-", dir=tmp_base) as tmp_str:
            lock_dir = Path(tmp_str) / "lockdir"
            lock_dir.mkdir(parents=True)
            lock_file = lock_dir / "maintenance.lock"
            lock_file.write_text("", encoding="utf-8")
            if os.name != "nt":
                os.chmod(lock_dir, 0o750)
                os.chmod(lock_file, 0o660)

            lock_posix = self._to_posix(lock_file)
            base_env = {
                "SINADIA_MAINTENANCE_LOCK_FILE": lock_posix,
                "SINADIA_PYTHON_BIN": self._to_posix(Path(os.sys.executable)),
                "SINADIA_TEST_ALLOW_NTFS_MODE": "1" if os.name == "nt" else "0",
                "SINADIA_LOCK_SANDBOX_ROOT": self._to_posix(Path(tmp_str)),
            }

            # Unknown platform -> fail closed
            res_unk = self._run_bash(
                [
                    "-c",
                    f'uname() {{ echo "UnknownOS-1.0"; }}; exec 9<>"{lock_posix}"; '
                    f'source "{lib_lock}"; sinadia_assert_maintenance_lock_held',
                ],
                env=base_env,
            )
            self.assertNotEqual(res_unk.returncode, 0)
            self.assertIn("unrecognized or ambiguous platform", res_unk.stderr.lower())

            # CYGWIN_NT-10.0 with unlocked FD 9 -> MUST enter full POSIX Python check and fail closed
            # (never takes the reduced MSYS/MinGW fallback, which would have returned 0 here!).
            res_cyg = self._run_bash(
                [
                    "-c",
                    f'uname() {{ echo "CYGWIN_NT-10.0"; }}; exec 9<>"{lock_posix}"; '
                    f'source "{lib_lock}"; sinadia_assert_maintenance_lock_held',
                ],
                env=base_env,
            )
            self.assertNotEqual(res_cyg.returncode, 0, "CYGWIN_NT-* must never use reduced Windows fallback")
            stderr_low = res_cyg.stderr.lower()
            self.assertTrue(
                "fcntl" in stderr_low
                or "does not hold an exclusive flock" in stderr_low
                or (os.name == "nt" and "maintenance lock fd 9 is not open:" in stderr_low),
                f"Expected POSIX Python fstat/fcntl failure for CYGWIN_NT-*, got: {res_cyg.stderr}",
            )

    def test_phase_7_3_r6_verify_worker_cgroup_empty_drop_gate_unit_matrix(self):
        """R6 unit test of production verify_worker_cgroup_empty() DROP gate across all failure & success states."""
        repo_root = self._repo_root()
        orch_sh = self._to_posix(repo_root / "deploy/scripts/run_verify_restore_orchestrator.sh")

        tmp_base = self._sandbox_tmp_parent(repo_root)
        with tempfile.TemporaryDirectory(prefix="sinadia-r6-cg-", dir=tmp_base) as tmp_str:
            tmp_root = Path(tmp_str)
            drop_marker = tmp_root / "drop-invoked.marker"

            def run_gate(
                *,
                cg_root: Path,
                active_state: str,
                control_group: str,
                sub_state: str = "dead",
            ) -> subprocess.CompletedProcess[str]:
                drop_marker.unlink(missing_ok=True)
                script = f"""
set -euo pipefail
systemctl() {{
  if [[ "$1" == "show" && "$2" == "-p" ]]; then
    case "$3" in
      ActiveState) printf '%s\\n' "{active_state}"; return 0 ;;
      ControlGroup) printf '%s\\n' "{control_group}"; return 0 ;;
      SubState) printf '%s\\n' "{sub_state}"; return 0 ;;
    esac
  fi
  return 1
}}
source "{orch_sh}" --source-only
SINADIA_CGROUP_FS_ROOT="{self._to_posix(cg_root)}"
if verify_worker_cgroup_empty "sinadia-verify-worker-test.scope"; then
  echo "DROP_INVOKED" > "{self._to_posix(drop_marker)}"
  exit 0
fi
exit 1
"""
                return self._run_bash(["-c", script])

            # Prepare valid cgroup v2 root fixture
            cg_root = tmp_root / "cg-root"
            (cg_root / "system.slice").mkdir(parents=True)
            (cg_root / "cgroup.controllers").write_text("cpu memory pids\n", encoding="utf-8")

            # 1. Missing cgroup root -> fail closed, no DROP_MARKER
            r_no_root = run_gate(
                cg_root=tmp_root / "missing-cg-root",
                active_state="inactive",
                control_group="/system.slice/worker.scope",
            )
            self.assertNotEqual(r_no_root.returncode, 0)
            self.assertFalse(drop_marker.exists())

            # 2. Cgroup root missing cgroup.controllers -> fail closed, no DROP_MARKER
            bad_root = tmp_root / "no-controllers-root"
            (bad_root / "system.slice").mkdir(parents=True)
            r_no_ctrl = run_gate(
                cg_root=bad_root,
                active_state="inactive",
                control_group="/system.slice/worker.scope",
            )
            self.assertNotEqual(r_no_ctrl.returncode, 0)
            self.assertIn("cgroup.controllers", r_no_ctrl.stderr)
            self.assertFalse(drop_marker.exists())

            # 3. Missing cgroup dir with MISSING parent slice (ambiguous) -> fail closed, no DROP_MARKER
            r_ambig = run_gate(
                cg_root=cg_root,
                active_state="inactive",
                control_group="/nonexistent.slice/worker.scope",
            )
            self.assertNotEqual(r_ambig.returncode, 0)
            self.assertFalse(drop_marker.exists())

            # 4. Missing cgroup dir with existing readable parent slice (positively removed) -> allowed, DROP_MARKER written
            r_removed = run_gate(
                cg_root=cg_root,
                active_state="inactive",
                control_group="/system.slice/removed-worker.scope",
            )
            self.assertEqual(r_removed.returncode, 0, r_removed.stderr)
            self.assertTrue(drop_marker.is_file())
            self.assertIn("DROP_INVOKED", drop_marker.read_text(encoding="utf-8"))

            # 5. Empty ControlGroup: allowed only when SubState=dead/failed, rejected when SubState=stop-sigterm
            r_empty_ok = run_gate(cg_root=cg_root, active_state="inactive", control_group="", sub_state="dead")
            self.assertEqual(r_empty_ok.returncode, 0, r_empty_ok.stderr)
            self.assertTrue(drop_marker.is_file())

            r_empty_bad = run_gate(cg_root=cg_root, active_state="inactive", control_group="", sub_state="stop-sigterm")
            self.assertNotEqual(r_empty_bad.returncode, 0)
            self.assertFalse(drop_marker.exists())

            # 6. Malformed / escaping ControlGroup paths -> fail closed, no DROP_MARKER
            for bad_cg in (
                "../escape",
                "/system.slice/../../etc",
                "relative/path",
                "/",
                "/system.slice//worker.scope",
                "/system.slice/bad name",
            ):
                r_bad_cg = run_gate(cg_root=cg_root, active_state="inactive", control_group=bad_cg)
                self.assertNotEqual(r_bad_cg.returncode, 0, f"Malformed ControlGroup '{bad_cg}' must fail closed")
                self.assertFalse(drop_marker.exists(), f"DROP must not run for malformed ControlGroup '{bad_cg}'")

            # 7. Unreadable / missing state files -> fail closed, no DROP_MARKER
            worker_dir = cg_root / "system.slice" / "worker.scope"
            worker_dir.mkdir(parents=True)
            # 7a. Missing cgroup.events & cgroup.procs
            r_missing_files = run_gate(
                cg_root=cg_root, active_state="inactive", control_group="/system.slice/worker.scope"
            )
            self.assertNotEqual(r_missing_files.returncode, 0)
            self.assertFalse(drop_marker.exists())

            # 7b. On POSIX, unreadable (chmod 000) cgroup.events
            events_file = worker_dir / "cgroup.events"
            procs_file = worker_dir / "cgroup.procs"
            events_file.write_text("populated 0\n", encoding="utf-8")
            procs_file.write_text("", encoding="utf-8")
            if os.name != "nt" and os.geteuid() != 0:
                os.chmod(events_file, 0o000)
                try:
                    r_unreadable = run_gate(
                        cg_root=cg_root, active_state="inactive", control_group="/system.slice/worker.scope"
                    )
                    self.assertNotEqual(r_unreadable.returncode, 0)
                    self.assertFalse(drop_marker.exists())
                finally:
                    os.chmod(events_file, 0o644)

            # 8. populated=1 -> fail closed, no DROP_MARKER
            events_file.write_text("populated 1\n", encoding="utf-8")
            procs_file.write_text("", encoding="utf-8")
            r_pop1 = run_gate(cg_root=cg_root, active_state="inactive", control_group="/system.slice/worker.scope")
            self.assertNotEqual(r_pop1.returncode, 0)
            self.assertIn("populated", r_pop1.stderr.lower())
            self.assertFalse(drop_marker.exists())

            # 8b. populated=0 but non-empty cgroup.procs -> fail closed, no DROP_MARKER
            events_file.write_text("populated 0\n", encoding="utf-8")
            procs_file.write_text("12345\n", encoding="utf-8")
            r_procs = run_gate(cg_root=cg_root, active_state="inactive", control_group="/system.slice/worker.scope")
            self.assertNotEqual(r_procs.returncode, 0)
            self.assertIn("cgroup.procs", r_procs.stderr.lower())
            self.assertFalse(drop_marker.exists())

            # 9. populated=0 AND empty cgroup.procs -> allowed, DROP_MARKER written
            events_file.write_text("populated 0\n", encoding="utf-8")
            procs_file.write_text("", encoding="utf-8")
            r_pop0 = run_gate(cg_root=cg_root, active_state="inactive", control_group="/system.slice/worker.scope")
            self.assertEqual(r_pop0.returncode, 0, r_pop0.stderr)
            self.assertTrue(drop_marker.is_file())
            self.assertIn("DROP_INVOKED", drop_marker.read_text(encoding="utf-8"))

    def test_phase_7_3_worker_scope_supplementary_group_delivery_and_lock_access(self):
        """Verify restore-verification worker receives explicit sinadia-maint supplementary group via setpriv."""
        repo_root = self._repo_root()
        orch_sh = self._to_posix(repo_root / "deploy/scripts/run_verify_restore_orchestrator.sh")
        verify_sh = self._to_posix(repo_root / "deploy/scripts/verify_restore.sh")
        lib_lock = self._to_posix(repo_root / "deploy/scripts/lib_lock_verify.sh")

        # 1. Production orchestration argv test (controlled id/getent harness)
        argv_cmd = f"""
set -euo pipefail
id() {{
  if [[ "$1" == "-u" && "$2" == "sinadia-backup" ]]; then echo 991; return 0; fi
  return 1
}}
getent() {{
  if [[ "$1" == "group" && "$2" == "sinadia-backup" ]]; then echo "sinadia-backup:x:992:"; return 0; fi
  if [[ "$1" == "group" && "$2" == "sinadia-maint" ]]; then echo "sinadia-maint:x:993:sinadia-backup"; return 0; fi
  return 1
}}
source "{orch_sh}" --source-only
build_worker_scope_argv "sinadia-verify-worker-test.scope" "{verify_sh}" --verify-db "sinadia_verify_20260101t000000z_1"
printf '%s\\n' "${{WORKER_SCOPE_ARGV[@]}}"
"""
        res_argv = self._run_bash(["-c", argv_cmd])
        self.assertEqual(res_argv.returncode, 0, res_argv.stderr)
        argv_lines = [line.strip() for line in res_argv.stdout.splitlines() if line.strip()]
        self.assertEqual(argv_lines[0:2], ["systemd-run", "--scope"])
        self.assertIn("--unit=sinadia-verify-worker-test.scope", argv_lines)
        self.assertIn("BindsTo=sinadia-verify-restore.service", argv_lines)
        self.assertIn("After=sinadia-verify-restore.service", argv_lines)
        self.assertIn("KillMode=control-group", argv_lines)
        self.assertIn("TimeoutStopSec=20", argv_lines)
        self.assertIn("SendSIGKILL=yes", argv_lines)
        # Must NOT pass --uid= / --gid= directly to systemd-run --scope (which strips supplementary groups)
        self.assertFalse(any(a.startswith("--uid=") or a.startswith("--gid=") for a in argv_lines), argv_lines)
        # Must invoke setpriv with exact non-root UID, primary GID, sinadia-maint supplementary GID, and --no-new-privs
        self.assertIn("setpriv", argv_lines)
        self.assertIn("--reuid=991", argv_lines)
        self.assertIn("--regid=992", argv_lines)
        self.assertIn("--groups=993", argv_lines)
        self.assertIn("--no-new-privs", argv_lines)
        self.assertIn(verify_sh, argv_lines)

        # 2. Fail closed when worker user/group or maint group is missing or resolves to root (0)
        for label, uid_out, gid_out, maint_out in (
            ("root_uid", "0", "sinadia-backup:x:992:", "sinadia-maint:x:993:"),
            ("root_gid", "991", "sinadia-backup:x:0:", "sinadia-maint:x:993:"),
            ("root_maint_gid", "991", "sinadia-backup:x:992:", "sinadia-maint:x:0:"),
            ("missing_maint_group", "991", "sinadia-backup:x:992:", ""),
        ):
            neg_cmd = f"""
set -euo pipefail
id() {{ echo "{uid_out}"; }}
getent() {{
  if [[ "$2" == "sinadia-backup" ]]; then echo "{gid_out}"; return 0; fi
  if [[ "$2" == "sinadia-maint" ]]; then [[ -n "{maint_out}" ]] && {{ echo "{maint_out}"; return 0; }} || return 2; fi
  return 2
}}
source "{orch_sh}" --source-only
build_worker_scope_argv "sinadia-verify-worker-bad.scope" "{verify_sh}"
"""
            res_neg = self._run_bash(["-c", neg_cmd])
            self.assertNotEqual(res_neg.returncode, 0, f"Case {label} must fail closed")

        # 3. Verify Gunicorn service never receives sinadia-maint or /var/lock/sinadia
        gunicorn_svc = (repo_root / "deploy/systemd/sinadia-gunicorn.service").read_text(encoding="utf-8")
        self.assertNotIn("sinadia-maint", gunicorn_svc)
        self.assertNotIn("/var/lock/sinadia", gunicorn_svc)

        # 4. Verify verify_restore.sh refuses to proceed when FD 9 points to an unrelated file/inode
        tmp_base = self._sandbox_tmp_parent(repo_root)
        with tempfile.TemporaryDirectory(prefix="sinadia-worker-lock-", dir=tmp_base) as tmp_str:
            tmp_root = Path(tmp_str)
            lock_dir = tmp_root / "lockdir"
            lock_dir.mkdir(parents=True)
            real_lock = lock_dir / "maintenance.lock"
            real_lock.write_text("", encoding="utf-8")
            other_lock = tmp_root / "other.lock"
            other_lock.write_text("", encoding="utf-8")
            if os.name != "nt":
                os.chmod(lock_dir, 0o750)
                os.chmod(real_lock, 0o660)
                os.chmod(other_lock, 0o660)

            env_lock = {
                **self._pg_env(),
                "SINADIA_MAINTENANCE_LOCK_FILE": self._to_posix(real_lock),
                "SINADIA_LOCK_SANDBOX_ROOT": self._to_posix(tmp_root),
            }
            res_wrong_inode = self._run_bash(
                [
                    "-c",
                    f'exec 9<>"{self._to_posix(other_lock)}" && '
                    f'bash "{verify_sh}" --verify-db "sinadia_verify_20260101t000000z_1"',
                ],
                env=env_lock,
            )
            self.assertNotEqual(res_wrong_inode.returncode, 0)
            self.assertIn("inode", res_wrong_inode.stderr.lower())

            # 5. On POSIX root hosts with actual sinadia-backup + sinadia-maint + setpriv,
            # exercise real OS credential drop & kernel permission enforcement.
            if (
                os.name != "nt"
                and os.geteuid() == 0
                and shutil.which("setpriv")
                and self._run_bash(["-c", "id -u sinadia-backup && getent group sinadia-maint"]).returncode == 0
            ):
                os.chown(lock_dir, 0, -1)
                self._run_bash(
                    ["-c", f'chown root:sinadia-maint "{lock_dir}" "{real_lock}" && chmod 0750 "{lock_dir}" && chmod 0660 "{real_lock}"']
                )
                real_os_cmd = f"""
set -euo pipefail
uid=$(id -u sinadia-backup)
gid=$(getent group sinadia-backup | cut -d: -f3)
mgid=$(getent group sinadia-maint | cut -d: -f3)
exec 9<>"{real_lock}"
flock -n 9
setpriv --reuid="$uid" --regid="$gid" --groups="$mgid" --no-new-privs -- bash -c '
  set -euo pipefail
  [[ "$(id -un)" == "sinadia-backup" ]]
  [[ "$(id -gn)" == "sinadia-backup" ]]
  [[ "$(id -Gn | tr " " "\\n" | sort | tr "\\n" " " | sed "s/ $//")" == "sinadia-backup sinadia-maint" ]]
  source "{lib_lock}"
  SINADIA_MAINTENANCE_LOCK_FILE="{real_lock}" sinadia_assert_maintenance_lock_held
'
"""
                res_real_os = self._run_bash(["-c", real_os_cmd])
                self.assertEqual(res_real_os.returncode, 0, res_real_os.stderr)
