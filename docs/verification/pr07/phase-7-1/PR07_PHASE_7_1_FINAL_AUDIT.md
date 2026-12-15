# PR07 Phase 7.1 — Final Independent Security & Runtime Audit

- **Repository:** `MahanMzi-git/cafe-menu-events`
- **Worktree:** `D:/sinadia-worktrees/cafe-menu-events-pr07`
- **Branch:** `ali_07_prod_deployment_and_backup_ops`
- **Base Commit (`main` / `origin/main`):** `addd170ed9ee934f5580f44a495cb0141b532aca`
- **Preserved Prior Reports & Logs:** `PR07_PHASE_7_1_REPORT.md`, `PR07_PHASE_7_1_REMEDIATION_REPORT.md`, `django-pg18-py314-tests.log`, `django-pg18-py312-tests.log`, `django-pg18-py314-remediation-tests.log`, `django-pg18-py312-remediation-tests.log` (all untouched)
- **Git Publication Status:** `0` staged files, uncommitted, unpushed, no PR created, no merge occurred. Phase 7.2 NOT started.

---

## 1. Claims Reviewed & Exact Source References

| # | Claim Reviewed | Exact Source Reference | Audit Finding & Disposition |
|---|---|---|---|
| 1 | `RedactingFormatter` is non-mutating and prevents secret caching on shared `LogRecord`s | `backend/config/logging.py:73-84` | **DEFECT FOUND & FIXED (`AUD-P71-01`):** Previously, `super().format(record)` mutated `record.message` and `record.exc_text` on the caller's `LogRecord` with unredacted text. Fixed by formatting `isolated_record = copy.copy(record)` so the original `LogRecord` is untouched across all attributes. |
| 2 | Redaction covers Bearer, Basic, Token, Cookie, Set-Cookie, sessionid, csrftoken, password, secret keys, API keys, access/refresh tokens, structured dicts, tracebacks, and `stack_info` | `backend/config/logging.py:21-84`; `backend/apps/accounts/tests.py:555-669` | **VERIFIED:** All listed patterns, structured dicts (preserving non-sensitive fields like `request_id`), real `exc_info` tracebacks (preserving exception class and stack frames), and `stack_info` are redacted cleanly. |
| 3 | Gunicorn `logconfig_dict` integrates with `RedactingFormatter` without bypassing redaction | `backend/config/gunicorn.conf.py:16-22, 85-88`; `backend/config/logging.py:155-189` | **VERIFIED (static + live `logging.config.dictConfig`):** Both `gunicorn.error` (`stderr`) and `gunicorn.access` (`stdout`) use `config.logging.RedactingFormatter` with `propagate: False` (no duplicate root emission). `pythonpath = _BACKEND_DIR` ensures `config.logging` resolves from the systemd working directory or repo root. |
| 4 | `_validate_bind()` restricts Gunicorn strictly to literal loopback TCP or valid absolute Unix sockets | `backend/config/gunicorn.conf.py:36-76`; `backend/apps/accounts/tests.py:725-767` | **DEFECT FOUND & FIXED (`AUD-P71-02`, tightened):** Replaced denylist with strict allowlist accepting ONLY `127.0.0.1:<1..65535>`, `[::1]:<1..65535>`, or absolute `unix:/...` without `..` traversal; removed `localhost:<port>` and removed silent `.strip()` normalization so leading, trailing, internal, and whitespace-only values are rejected (`""` explicitly falls back to `127.0.0.1:8000`). |
| 5 | `forwarded_allow_ips` and Django proxy trust defaults remain fail-closed | `backend/config/gunicorn.conf.py:83`; `backend/config/settings/base.py:198`; `backend/config/settings/production.py:109-118` | **VERIFIED:** `forwarded_allow_ips = "127.0.0.1"` (hardcoded, never `"*"`), `DJANGO_TRUSTED_PROXY_COUNT=0` default, `DJANGO_TRUST_PROXY_SSL_HEADER=false` default → `SECURE_PROXY_SSL_HEADER = None`; enabling `DJANGO_TRUST_PROXY_SSL_HEADER=true` with count `0` raises `ImproperlyConfigured`. |
| 6 | systemd writable directories (`/var/lib/sinadia/media`, `/var/lib/sinadia/quarantine`) | `deploy/systemd/sinadia-gunicorn.service:28-44` | **VERIFIED (Prerequisite Only — Not Yet Automated):** Currently documented as a prerequisite (`sinadia:sinadia`, `0750`) under `ProtectSystem=strict`. Automated directory creation and pre-start verification are explicitly deferred to Phase 7.2/7.4 deployment scripts/runbook, which MUST create and verify both paths and permissions before starting `sinadia-gunicorn.service`. |

---

## 2. LogRecord Non-Mutation Snapshot Verification

Tested in `ProductionSettingsTests.test_sensitive_data_redaction_formatter_masks_messages_dicts_and_tracebacks` (`backend/apps/accounts/tests.py:637-672`):
- Constructed a `LogRecord` containing a password in `args`, a `Cookie: sessionid=...` in `exc_info` (`ValueError`), and an `Authorization: Bearer ...` in `stack_info`.
- Snapshotted `msg`, `args`, `hasattr(record, "message")`, `getattr(record, "message", None)`, `exc_text`, `stack_info`, and `hasattr(record, "asctime")` **before** and **after** `RedactingFormatter.format(record)`.
- **Result:** `before_snapshot == after_snapshot`, `record.exc_text is None`, `hasattr(record, "message") is False`, all 3 secrets absent from formatted output, and `ValueError` diagnostic preserved.

---

## 3. Gunicorn Logging & Bind Allowlist Verification

- **Gunicorn logging (`test_gunicorn_configuration_has_conservative_loopback_defaults_and_safe_access_log`):**
  - Loaded `logconfig_dict` directly via `logging.config.dictConfig(...)` and logged `Worker failed Authorization: Bearer gunicorn-secret-99` through `logging.getLogger("gunicorn.error")`; verified `gunicorn-secret-99` was stripped and `[REDACTED]` emitted.
  - **Static vs. Ubuntu caveat:** Actual `gunicorn --check-config` was NOT run because this host is Windows (Gunicorn uses POSIX `fcntl` at runtime). That check remains unverified static validation until executed on Ubuntu Linux (Phase 7.4 CI / VPS).
- **Bind allowlist boundary results (`23` invalid rejected with `ValueError`, `5` valid accepted):**
  - **Rejected (`23`):** `0.0.0.0:8000`, `0.0.0.0`, `[::]:8000`, `::`, `*:8000`, `localhost:8000`, `192.168.1.5:8000`, `10.0.0.1:8000`, `127.0.0.1:0`, `127.0.0.1:65536`, `127.0.0.1:abc`, `127.0.0.1:`, `http://127.0.0.1:8000`, `unix:`, `unix:relative.sock`, `unix:/run/../etc/evil.sock`, `127.0.0.1:8000 extra`, `"   "`, `" 127.0.0.1:8000"`, `"127.0.0.1:8000 "`, `" 127.0.0.1:8000 "`, `"127.0.0.1: 8000"`, `"unix:/run/sinadia/gunicorn.sock "`.
  - **Accepted (`5`):** `""` (→ `127.0.0.1:8000`), `127.0.0.1:1`, `127.0.0.1:65535`, `[::1]:8000`, `unix:/run/sinadia/gunicorn.sock`.

---

## 4. Final Test Results & Exit Codes (PostgreSQL `18.6`, Windows Host)

| Command | Runtime | Result | Duration | Exit | Evidence Log |
|---|---|---|---|---|---|
| `python backend/manage.py check` | Python `3.14.7` | `0 issues (0 silenced)` | — | `0` | Verified |
| `python backend/manage.py makemigrations --check --dry-run` | Python `3.14.7` | `No changes detected` | — | `0` | Verified |
| `python backend/manage.py test apps.health apps.accounts apps.catalog --noinput -v 2` | Python `3.14.7` | **`173 / 173` passed** (`0` failed, `0` skipped) | `108.986s` | `0` | `django-pg18-py314-final-audit-tests.log` |
| `python backend/manage.py check --deploy --fail-level ERROR` (proxy OFF & ON) | Python `3.14.7` | `PASS` (both exit `0`; only expected `security.W021`) | — | `0` | Verified |
| `python backend/manage.py check` | Python `3.12.4` | `0 issues (0 silenced)` | — | `0` | Verified |
| `python backend/manage.py makemigrations --check --dry-run` | Python `3.12.4` | `No changes detected` | — | `0` | Verified |
| `python backend/manage.py test apps.health apps.accounts apps.catalog --noinput -v 2` | Python `3.12.4` | **`173 / 173` passed** (`0` failed, `0` skipped) | `188.926s` | `0` | `django-pg18-py312-final-audit-tests.log` |
| `python backend/manage.py check --deploy --fail-level ERROR` (proxy OFF & ON) | Python `3.12.4` | `PASS` (both exit `0`; only expected `security.W021`) | — | `0` | Verified |
| `git diff --check` | Git | Clean | — | `0` | Verified |

---

## 5. Remaining Limitations, Blockers & Git Status

- **Blockers for Phase 7.1:** **None.**
- **Explicit non-blocking limitations:**
  1. `gunicorn --check-config` and `systemd-analyze verify` + live Ubuntu service boot remain unverified on Windows and must be executed on Ubuntu Linux (Phase 7.4 CI / VPS).
  2. Creation and ownership verification (`sinadia:sinadia`, `0750`) of `/var/lib/sinadia/media` and `/var/lib/sinadia/quarantine` is documented as a prerequisite in Phase 7.1 and must be enforced by the Phase 7.2/7.4 deployment script before starting `sinadia-gunicorn.service`.
- **Exact Git state:** Branch `ali_07_prod_deployment_and_backup_ops` at `addd170ed9ee934f5580f44a495cb0141b532aca`, **`0` staged files**, `4` modified tracked files (`backend/apps/accounts/tests.py`, `backend/config/settings/base.py`, `backend/config/settings/production.py`, `backend/requirements/production.txt`), `15` untracked Phase 7.1 files (`backend/.env.example`, `backend/config/gunicorn.conf.py`, `backend/config/logging.py`, `deploy/systemd/sinadia-gunicorn.service`, and `11` files under `docs/verification/pr07/`), `git diff --check` exit `0`, `main` worktree and `plans/` untouched.
