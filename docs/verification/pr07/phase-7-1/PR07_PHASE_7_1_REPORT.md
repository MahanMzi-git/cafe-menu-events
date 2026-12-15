# PR07 Phase 7.1 — Production Runtime Foundation Report

- **Repository:** `MahanMzi-git/cafe-menu-events`
- **Feature Branch:** `ali_07_prod_deployment_and_backup_ops`
- **Worktree:** `D:/sinadia-worktrees/cafe-menu-events-pr07` *(created on `D:` because `C:` had ~0.16 GB free; `main` worktree on `C:` remains untouched)*
- **Starting / Base Commit (`main` / `origin/main`):** `addd170ed9ee934f5580f44a495cb0141b532aca` (PR06 / PR `#32` merge commit)
- **Date:** `2026-12-15` (`Asia/Tehran`)
- **Git Publication Status:** Unstaged, uncommitted, unpushed, no PR created, no merge occurred.

---

## 1. Exact Files Changed (Phase 7.1 Scope)

### Modified Tracked Files (`4`)
1. `backend/requirements/production.txt` — Pinned `gunicorn==23.0.0` (only production dependency added; `base.txt` untouched).
2. `backend/config/settings/base.py` — Imported `build_logging_config`, added `env_log_level()` allowlist validator, and configured default systemd-journal-compatible `LOGGING`.
3. `backend/config/settings/production.py` — Added `env_strict_bool()`, fail-closed opt-in `DJANGO_TRUST_PROXY_SSL_HEADER` (default `False` → `SECURE_PROXY_SSL_HEADER = None`; requires `DJANGO_TRUSTED_PROXY_COUNT >= 1` when `True`), and production `LOGGING` rejecting `DEBUG` / invalid levels.
4. `backend/apps/accounts/tests.py` — Added 6 focused Phase 7.1 tests covering trusted-proxy opt-in, incomplete/invalid proxy fail-closed errors, production logging validation, sensitive-data redaction, Gunicorn config defaults, and systemd unit / `.env.example` security properties.

### Added Untracked Files (`9`)
5. `backend/config/logging.py` — `SensitiveDataRedactionFilter`, `redact_sensitive_text()`, and `build_logging_config()` (stdout/stderr journald-compatible handlers with credential/cookie/CSRF/secret redaction).
6. `backend/config/gunicorn.conf.py` — Conservative single-VPS Gunicorn configuration (`bind = 127.0.0.1:8000`, `worker_class = "gthread"`, `workers = 2`, `threads = 2`, `timeout = 60`, `graceful_timeout = 30`, `max_requests = 500`, `max_requests_jitter = 50`, `forwarded_allow_ips = "127.0.0.1"`, safe access log omitting `%(q)s`).
7. `deploy/systemd/sinadia-gunicorn.service` — Non-root (`sinadia:sinadia`) `Type=simple` systemd service unit with explicit `WorkingDirectory`, `EnvironmentFile=/etc/sinadia/backend.env`, `Restart=on-failure`, `TimeoutStopSec=35`, `KillSignal=SIGTERM`, `StandardOutput/Error=journal`, and strict sandboxing (`NoNewPrivileges`, `ProtectSystem=strict`, `PrivateTmp`, `ProtectHome`, `ReadWritePaths=/var/lib/sinadia/media /var/lib/sinadia/quarantine`).
8. `backend/.env.example` — Complete non-secret production environment template with `0640` / `root:sinadia` permission instructions.
9. `docs/verification/pr07/PR07_ARCHITECTURE_DISCOVERY.md` — Copied into PR07 worktree (discovery history preserved intact).
10. `docs/verification/pr07/PR07_SCOPE_AND_IMPLEMENTATION_PLAN.md` — Copied into PR07 worktree with Section 7 addendum recording owner-approved `D10`–`D13`.
11. `docs/verification/pr07/phase-7-1/PR07_PHASE_7_1_REPORT.md` — This report.
12. `docs/verification/pr07/phase-7-1/django-pg18-py314-tests.log` — Full PostgreSQL 18.6 test log on Python `3.14.7`.
13. `docs/verification/pr07/phase-7-1/django-pg18-py312-tests.log` — Full PostgreSQL 18.6 test log on Python `3.12.4`.

Zero deleted files. Zero database migrations. Zero changes to `.github/workflows/pages.yml`, `src/`, `public/`, `admin-panel/`, `models.py`, `migrations/`, `plans/`, `main`, or any PR01–PR06 verification evidence.

---

## 2. Runtime Architecture, Process Lifecycle & Environment Variables

- **Process topology (`D10`):** Native Ubuntu Linux `systemd` (`sinadia-gunicorn.service`) supervises Gunicorn (`2` `gthread` workers × `2` threads = `4` concurrent requests), bound strictly to loopback `127.0.0.1:8000` (never `0.0.0.0`).
- **Memory & recycling rationale:** Conservative `2` workers bound transient RAM during worst-case 16 MP RGBA Pillow decodes (`AUD-LOW-04`, ~256–320 MB peak per upload) while `max_requests = 500` (`±50` jitter) recycles workers cleanly. `preload_app = False` guarantees per-worker PostgreSQL connections after fork.
- **Graceful shutdown & reload:** `KillSignal=SIGTERM` + `TimeoutStopSec=35` (> `graceful_timeout = 30`) allows in-flight requests to drain cleanly before force-stop; `ExecReload=/bin/kill -s HUP $MAINPID` enables zero-downtime worker reload.
- **Environment file:** `/etc/sinadia/backend.env` (`chown root:sinadia`, `chmod 0640`, strictly outside repository and web root). Template documented in `backend/.env.example`.
- **Logging:** Structured stdout/stderr logs collected by `systemd-journald` (`SyslogIdentifier=sinadia-gunicorn`). `SensitiveDataRedactionFilter` masks `Authorization`, `Cookie`, `Set-Cookie`, `sessionid=`, `csrftoken=`, `password=`, and `DJANGO_SECRET_KEY=` patterns. `DJANGO_LOG_LEVEL` rejects `DEBUG` and invalid strings in `production.py`.

---

## 3. Proxy Trust Model & Security Assumptions

- **Default (fail-closed):** `DJANGO_TRUSTED_PROXY_COUNT=0` (`REST_FRAMEWORK["NUM_PROXIES"] = 0`) and `DJANGO_TRUST_PROXY_SSL_HEADER=false` (`SECURE_PROXY_SSL_HEADER = None`). Client-supplied `X-Forwarded-Proto` and `X-Forwarded-For` are completely ignored.
- **Explicit opt-in:** Setting `DJANGO_TRUST_PROXY_SSL_HEADER=true` requires `DJANGO_TRUSTED_PROXY_COUNT >= 1`; otherwise Django fails closed at startup with `ImproperlyConfigured`. Invalid booleans or negative/non-numeric proxy counts also raise `ImproperlyConfigured`.
- **Mandatory Phase 7.2 Nginx invariants (not yet deployed in Phase 7.1):**
  1. Gunicorn remains bound exclusively to `127.0.0.1:8000` (unreachable directly from external clients).
  2. Nginx unconditionally overwrites `X-Forwarded-Proto` (`proxy_set_header X-Forwarded-Proto $scheme;`) and `X-Forwarded-For` (`proxy_set_header X-Forwarded-For $remote_addr;` for single-hop proxy).
  3. `DJANGO_TRUSTED_PROXY_COUNT` matches the exact number of controlled proxy hops (`1` for single-VPS Nginx).
  4. `gunicorn.conf.py` restricts `forwarded_allow_ips = "127.0.0.1"` (never `"*"`).

---

## 4. Test Commands, Counts & Exit Codes (PostgreSQL `18.6`)

| Suite / Command | Runtime | Result | Duration | Exit |
|---|---|---|---|---|
| `python backend/manage.py check` | Python `3.14.7` | `System check identified no issues (0 silenced).` | — | `0` |
| `python backend/manage.py makemigrations --check --dry-run` | Python `3.14.7` | `No changes detected` | — | `0` |
| `python backend/manage.py test apps.health apps.accounts apps.catalog --noinput -v 2` | Python `3.14.7` | **`173 / 173` passed** (`6` new Phase 7.1 tests + `167` existing) | `113.765s` | `0` |
| `python backend/manage.py check --deploy --fail-level ERROR` (proxy OFF) | Python `3.14.7` | `PASS` (only expected `security.W021`) | — | `0` |
| `python backend/manage.py check --deploy --fail-level ERROR` (proxy ON: count=1, ssl=true) | Python `3.14.7` | `PASS` (only expected `security.W021`) | — | `0` |
| `python backend/manage.py check` | Python `3.12.4` | `System check identified no issues (0 silenced).` | — | `0` |
| `python backend/manage.py makemigrations --check --dry-run` | Python `3.12.4` | `No changes detected` | — | `0` |
| `python backend/manage.py test apps.health apps.accounts apps.catalog --noinput -v 2` | Python `3.12.4` | **`173 / 173` passed** (`0` failed, `0` skipped) | `185.958s` | `0` |
| `python backend/manage.py check --deploy --fail-level ERROR` (proxy OFF & ON) | Python `3.12.4` | `PASS` (both exit `0`, only expected `security.W021`) | — | `0` |
| `git diff --check` | Git | Clean (`0` whitespace issues) | — | `0` |

---

## 5. Ubuntu Runtime Validation Status & Reproducible Procedure

- **Honest status:** Local execution ran on **Windows** (`PostgreSQL 18.6`, Python `3.12.4` and `3.14.7`). Therefore, Gunicorn (`backend/config/gunicorn.conf.py`) and systemd (`deploy/systemd/sinadia-gunicorn.service`) were verified **statically** (Python `runpy` evaluation + `configparser` unit-file security/lifecycle assertions), **NOT** booted as a live Ubuntu `systemd` service locally.
- **Reproducible Ubuntu validation commands (for target Ubuntu 24.04 VPS or Ubuntu CI runner):**
  ```bash
  # 1. Verify production requirements & Gunicorn config syntax on Ubuntu
  pip install -r backend/requirements/production.txt
  pip check
  gunicorn --check-config --config backend/config/gunicorn.conf.py --chdir backend config.wsgi:application

  # 2. Verify systemd unit syntax on Ubuntu
  systemd-analyze verify deploy/systemd/sinadia-gunicorn.service

  # 3. Smoke-test live Gunicorn on loopback and verify health endpoints
  DJANGO_SETTINGS_MODULE=config.settings.production ... \
    gunicorn --config backend/config/gunicorn.conf.py --chdir backend config.wsgi:application &
  curl -fsS http://127.0.0.1:8000/api/v1/health/live/
  curl -fsS http://127.0.0.1:8000/api/v1/health/ready/
  ```

---

## 6. Rollback Procedure & Deferred Work

- **Rollback (Phase 7.1):** Revert the Phase 7.1 commit (or stop `sinadia-gunicorn.service` via `systemctl stop sinadia-gunicorn && systemctl disable sinadia-gunicorn`). Because Phase 7.1 adds zero database migrations and keeps default `DJANGO_TRUST_PROXY_SSL_HEADER=false` / `DJANGO_TRUSTED_PROXY_COUNT=0`, rollback has zero schema or data impact.
- **Deferred to later PR07 phases (intentionally NOT implemented in Phase 7.1):**
  - Phase 7.2: Nginx reverse-proxy virtual host, TLS/Certbot, `/`, `/admin/` (`--base=/admin/`), `/api/`, and `/media/uploads/` hardened serving.
  - Phase 7.3: Same-VPS PostgreSQL 18 + media backup scripts, `flock` coordination, retention, and automated `pg_restore` verification drill.
  - Phase 7.4: Ubuntu CI production-runtime + restore verification job and full deployment/rollback runbooks.
