# PR07 Phase 7.1 — Independent Review & Remediation Report

- **Repository:** `MahanMzi-git/cafe-menu-events`
- **Worktree:** `D:/sinadia-worktrees/cafe-menu-events-pr07`
- **Branch:** `ali_07_prod_deployment_and_backup_ops`
- **Base Commit (`main` / `origin/main`):** `addd170ed9ee934f5580f44a495cb0141b532aca`
- **Preserved Prior Report & Logs:** `PR07_PHASE_7_1_REPORT.md`, `django-pg18-py314-tests.log`, `django-pg18-py312-tests.log` (all preserved unmodified)
- **Git Publication Status:** Unstaged (`0` staged), uncommitted, unpushed, no PR created, no merge occurred. Phase 7.2 NOT started.

---

## 1. Findings Discovered & Remediated

| ID | Area | Finding | Remediation Implemented |
|---|---|---|---|
| `P71-REM-01` | **Logging — Exceptions, Tracebacks & Shared LogRecord Mutation** | `SensitiveDataRedactionFilter` previously mutated `record.msg`/`record.args` and did NOT redact `exc_info` tracebacks, `stack_info`, `Authorization: Basic`, `api_key`, `access_token`, `refresh_token`, or quoted dict values. | Introduced non-mutating `RedactingFormatter(logging.Formatter)` in `backend/config/logging.py` that calls `super().format(record)` (covering `msg`, `args`, structured dicts, `exc_info` tracebacks, and `stack_info`) and applies `redact_sensitive_text()` across the complete formatted output while preserving exception classes, stack frames, and non-sensitive diagnostic fields. |
| `P71-REM-02` | **Gunicorn Independent Logging Pipeline** | `backend/config/gunicorn.conf.py` previously relied on Gunicorn's default `logconfig_dict`, bypassing `config.logging` redaction for `gunicorn.error` and `gunicorn.access`. | Added `build_gunicorn_logging_config()` in `backend/config/logging.py` and wired `logconfig_dict = build_gunicorn_logging_config(loglevel)` + `pythonpath = _BACKEND_DIR` in `backend/config/gunicorn.conf.py`, routing both `gunicorn.error` (`stderr`) and `gunicorn.access` (`stdout`) through `RedactingFormatter`. |
| `P71-REM-03` | **Gunicorn Non-Loopback Wildcard Bind Guard** | `GUNICORN_BIND` previously accepted any string, including `0.0.0.0:8000` or `[::]:8000`, which would expose Gunicorn directly outside loopback. | Added `_validate_bind()` in `backend/config/gunicorn.conf.py` rejecting wildcard binds (`0.0.0.0:`, `[::]:`, `*:`) with `ValueError` while allowing loopback `127.0.0.1:<port>` and local Unix sockets (`unix:/run/sinadia/gunicorn.sock`). |
| `P71-REM-04` | **systemd `ProtectSystem=strict` Storage Prerequisite** | Under `ProtectSystem=strict`, `ReadWritePaths=/var/lib/sinadia/media /var/lib/sinadia/quarantine` requires those directories to exist before service startup (fail-closed behavior). | Documented the exact `sinadia:sinadia` (`0750`) pre-creation requirement explicitly inside `deploy/systemd/sinadia-gunicorn.service`. |

---

## 2. Files Changed by This Remediation

1. `backend/config/logging.py` — Added `RedactingFormatter`, expanded `_SENSITIVE_PATTERNS` (`Bearer`, `Basic`, `Token`, dict/header `Cookie`/`Set-Cookie`, `sessionid`, `csrftoken`, `password`, `passwd`, `secret_key`, `django_secret_key`, `api_key`, `access_token`, `refresh_token`), made `SensitiveDataRedactionFilter` non-mutating, and added `build_gunicorn_logging_config()`.
2. `backend/config/gunicorn.conf.py` — Added `pythonpath`, `_validate_bind()` wildcard-bind rejection, and `logconfig_dict = build_gunicorn_logging_config(loglevel)`.
3. `deploy/systemd/sinadia-gunicorn.service` — Added explicit `ReadWritePaths` ownership/existence prerequisite comment.
4. `backend/apps/accounts/tests.py` — Expanded `test_sensitive_data_redaction_formatter_masks_messages_dicts_and_tracebacks` (Bearer, Basic, Cookie, Set-Cookie, sessionid, csrftoken, password, DJANGO_SECRET_KEY, api_key, access_token, refresh_token, structured dict preservation, real `exc_info` traceback redaction, non-mutation of `LogRecord`) and `test_gunicorn_configuration_has_conservative_loopback_defaults_and_safe_access_log` (`logconfig_dict` verification, wildcard bind rejection, Unix socket acceptance).
5. `docs/verification/pr07/phase-7-1/PR07_PHASE_7_1_REMEDIATION_REPORT.md` *(this report)* + new uniquely named logs `django-pg18-py314-remediation-tests.log` and `django-pg18-py312-remediation-tests.log`.

---

## 3. Proxy Trust & Security Review Confirmation

- `DJANGO_TRUSTED_PROXY_COUNT` defaults to `0` (`base.py:198`); `DJANGO_TRUST_PROXY_SSL_HEADER` defaults to `False` (`production.py:109`) → `SECURE_PROXY_SSL_HEADER = None`.
- Enabling `DJANGO_TRUST_PROXY_SSL_HEADER=true` without `DJANGO_TRUSTED_PROXY_COUNT >= 1` fails closed with `ImproperlyConfigured` (`production.py:111-115`).
- Gunicorn hardcodes `forwarded_allow_ips = "127.0.0.1"` (never `"*"`) and rejects wildcard binds (`0.0.0.0:`, `[::]:`, `*:`).
- Phase 7.2 Nginx unconditional overwrite of `X-Forwarded-Proto` and `X-Forwarded-For` remains a mandatory deployment invariant and is NOT weakened.

---

## 4. Exact Post-Remediation Test Results (PostgreSQL `18.6`)

| Command | Runtime | Result | Duration | Exit |
|---|---|---|---|---|
| `python backend/manage.py check` | Python `3.14.7` | `System check identified no issues (0 silenced).` | — | `0` |
| `python backend/manage.py makemigrations --check --dry-run` | Python `3.14.7` | `No changes detected` | — | `0` |
| `python backend/manage.py test apps.health apps.accounts apps.catalog --noinput -v 2` | Python `3.14.7` | **`173 / 173` passed** (`0` failed, `0` skipped) | `105.399s` | `0` |
| `python backend/manage.py check --deploy --fail-level ERROR` (proxy OFF & ON) | Python `3.14.7` | `PASS` (both exit `0`; only expected `security.W021`) | — | `0` |
| `python backend/manage.py check` | Python `3.12.4` | `System check identified no issues (0 silenced).` | — | `0` |
| `python backend/manage.py makemigrations --check --dry-run` | Python `3.12.4` | `No changes detected` | — | `0` |
| `python backend/manage.py test apps.health apps.accounts apps.catalog --noinput -v 2` | Python `3.12.4` | **`173 / 173` passed** (`0` failed, `0` skipped) | `180.658s` | `0` |
| `python backend/manage.py check --deploy --fail-level ERROR` (proxy OFF & ON) | Python `3.12.4` | `PASS` (both exit `0`; only expected `security.W021`) | — | `0` |
| `git diff --check` | Git | Clean | — | `0` |

New evidence logs saved (preserving prior logs untouched):
- `docs/verification/pr07/phase-7-1/django-pg18-py314-remediation-tests.log`
- `docs/verification/pr07/phase-7-1/django-pg18-py312-remediation-tests.log`

---

## 5. Runtime Environment Limitations & Remaining Risks

- **Windows static vs. Ubuntu runtime validation:** Local tests ran on Windows (`PostgreSQL 18.6`, Python `3.12.4` and `3.14.7`). Gunicorn config (`runpy` + `logconfig_dict`) and systemd unit (`configparser`) are **statically verified** here; actual `gunicorn --check-config`, `systemd-analyze verify`, and live Ubuntu `systemd` process startup remain pending Ubuntu Linux execution (Phase 7.4 CI / VPS deployment).
- **Redaction scope boundary:** `RedactingFormatter` protects all logs emitted through Django and Gunicorn Python logging pipelines matching the documented patterns; arbitrary unstructured secrets without recognizable keys/headers or third-party C-level stderr output outside Python logging cannot be guaranteed redacted.
- **Deferred:** Phase 7.2 (Nginx/TLS/production `/admin/`), Phase 7.3 (same-VPS backups + verified restore drill), Phase 7.4 (Ubuntu CI production-runtime job & runbooks).
