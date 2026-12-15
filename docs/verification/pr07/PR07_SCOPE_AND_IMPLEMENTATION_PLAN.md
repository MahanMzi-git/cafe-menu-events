# PR07 — Production Deployment, Reverse Proxy & Verified Backup/Restore Implementation Plan

- **Repository:** `MahanMzi-git/cafe-menu-events`
- **Verified Baseline (`main` & `origin/main`):** `addd170ed9ee934f5580f44a495cb0141b532aca` (PR06 / PR `#32` merge commit)
- **Proposed PR07 Branch:** `ali_07_prod_deployment_and_backup_ops` *(NOT created yet — awaiting owner approval)*
- **Companion Discovery Report:** [PR07_ARCHITECTURE_DISCOVERY.md](PR07_ARCHITECTURE_DISCOVERY.md)
- **Mode:** Strictly planning-only — zero application code modified, zero branches/commits/PRs created.

---

## 1. Fixed Architectural Constraints

1. **Preserve Sinadia visual design & frontend behavior:** Zero visual/CSS/layout/animation changes in `src/` or `public/`; preserve Mode A GitHub Pages deployment (`.github/workflows/pages.yml` untouched).
2. **NO REDIS:** Retain Django `LocMemCache` (`backend/config/settings/base.py:156-161`) and PostgreSQL-backed sessions (`base.py:163`). Document the accepted process-local throttling boundary across Gunicorn workers.
3. **Zero database migrations:** No model or schema changes in PR07.
4. **Fail-closed production defaults:** `DEBUG = False`, `SECURE_PROXY_SSL_HEADER = None`, `DJANGO_TRUSTED_PROXY_COUNT = 0` by default unless explicitly opted in behind a verified reverse proxy.
5. **Verified backup/restore:** Backup scripts are NOT considered complete until an actual automated `pg_dump` → `pg_restore` + media archive restore drill passes against PostgreSQL 18 in both local verification and CI.
6. **Narrow scope:** No product features (`D05` reservations, `D06` gallery item CRUD, `D09` multi-role RBAC), no S3/CDN migration, no Kubernetes/multi-node clustering.

---

## 2. Unresolved Owner Decisions Required Before PR07 Implementation

Please confirm these four decisions before authorizing PR07 implementation:

| ID | Decision Topic | Recommended Option | Alternative Option | Impact |
|---|---|---|---|---|
| **D10** | **Production runtime packaging** | **Option A: Native Linux `systemd` + `Gunicorn` + `Nginx` + PostgreSQL 18** (leanest RAM/disk for single VPS, simplest `flock` + `MEDIA_ROOT` permissions) | **Option B: `Docker Compose` + `Gunicorn` + `Caddy`/`Nginx` + `postgres:18`** (containerized, full container E2E testable in GitHub Actions) | Determines whether PR07 ships `deploy/systemd/*` + `deploy/nginx/*` OR `Dockerfile` + `docker-compose.prod.yml` + `deploy/caddy/*` (or both config templates). |
| **D11** | **Reverse proxy engine** | **Nginx** (explicit `proxy_set_header X-Forwarded-Proto $scheme`, `client_max_body_size 3m`, Certbot/Let's Encrypt TLS, battle-tested `/media/uploads/` hardening) | **Caddy 2** (automatic zero-config Let's Encrypt HTTPS, concise `Caddyfile`, native `request_body { max_size 3MB }`) | Determines reverse-proxy config files, CI syntax/live-proxy test harness, and TLS renewal runbook. |
| **D12** | **Production URL routing for Admin Panel** | **`https://<domain>/` (Public Mode B) + `https://<domain>/admin/` (Admin Mode B built with `--base=/admin/`) + `/api/` + `/media/uploads/`** (clean custom-domain single origin, while GitHub Pages keeps `/cafe-menu-events/` + `/cafe-menu-events/admin/`) | Keep `/cafe-menu-events/admin/` on production domain | Determines production build script `--base=/admin/` and proxy location blocks. |
| **D13** | **Off-host backup destination** | **Local encrypted/checksummed backup directory outside webroot + documented `rsync`/off-site sync hook** (zero cloud vendor lock-in; operator plugs in target host/S3 later) | Direct S3/object-storage backup tool (e.g., `rclone`/`awscli`) | Determines whether PR07 adds any external backup CLI dependency. |

---

## 3. Proposed PR07 Implementation Phases & Acceptance Criteria

### Phase 7.1 — Production WSGI Runtime, Logging & Proxy-Header Guard (`backend/`)
- **Files:**
  - `backend/requirements/production.txt`: Pin `gunicorn==23.0.0` (verified compatible with Python 3.12 & 3.14).
  - `backend/config/gunicorn.conf.py`: Loopback/Unix-socket default (`127.0.0.1:8000`), conservative worker count (`2` workers, `2` threads, `--max-requests 500`, `--max-requests-jitter 50`, `timeout 60`), structured stdout/stderr access & error logs, `forwarded_allow_ips = "127.0.0.1"`.
  - `backend/config/settings/production.py`:
    - Add explicit opt-in `DJANGO_TRUST_PROXY_SSL_HEADER` (default `False` → `SECURE_PROXY_SSL_HEADER = None`).
    - Configuration-consistency guard: if `DJANGO_TRUST_PROXY_SSL_HEADER=true` while `DJANGO_TRUSTED_PROXY_COUNT == 0`, raise `ImproperlyConfigured` (explicitly documented as a consistency guard, NOT proof of proxy security).
    - Add clean structured `LOGGING` config (stdout/stderr, `WARNING`/`INFO` levels, zero secret/cookie/password logging).
  - `backend/.env.example`: Complete template of all required and optional production environment variables with safe non-secret placeholders and permission notes (`chmod 600`).
  - `backend/apps/accounts/tests.py`: Add tests for `DJANGO_TRUST_PROXY_SSL_HEADER` default-false, guard error when `DJANGO_TRUSTED_PROXY_COUNT=0`, valid opt-in when `DJANGO_TRUSTED_PROXY_COUNT=1`, and `check --deploy --fail-level ERROR`.
- **Acceptance criteria:** `gunicorn config.wsgi:application --check-config` exits `0`; `manage.py check --deploy --fail-level ERROR` exits `0` on Python 3.12 & 3.14; all new and existing Django tests pass on PostgreSQL 18.

### Phase 7.2 — Hardened Reverse Proxy, TLS & Single-Origin Routing (`deploy/`)
- **Files (tailored to approved D10/D11/D12):**
  - `deploy/nginx/sinadia.conf` (or `deploy/caddy/Caddyfile`):
    - HTTP → HTTPS `301` redirect + ACME challenge path.
    - TLS 1.2/1.3 modern cipher config + HSTS.
    - Unconditional overwrite of `X-Forwarded-Proto` (`$scheme`), `X-Forwarded-For` (`$remote_addr` for single-hop proxy), and `Host`.
    - `/` → Public Mode B static bundle (`dist/`).
    - `/admin/` → Admin Mode B static bundle (`admin-panel/dist/` built with `--base=/admin/`).
    - `/api/v1/manage/media/upload/` → `client_max_body_size 3m`, proxied to Gunicorn `127.0.0.1:8000`.
    - `/api/` → `client_max_body_size 1m`, proxied to Gunicorn `127.0.0.1:8000`.
    - `/media/uploads/` → static alias to `DJANGO_MEDIA_ROOT/uploads/` with `autoindex off`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: public, max-age=31536000, immutable`, and explicit `404`/`403` on dotfiles, non-upload paths, and quarantine paths.
  - `deploy/systemd/` (if Option A) or `Dockerfile` + `docker-compose.prod.yml` (if Option B):
    - `sinadia-gunicorn.service` (`User=sinadia`, `EnvironmentFile=/etc/sinadia/backend.env`, `ProtectSystem=strict`, `ReadWritePaths=<MEDIA_ROOT> <QUARANTINE_ROOT>`).
    - `sinadia-backup.service` + `sinadia-backup.timer` (daily off-peak).
    - `sinadia-media-quarantine.service` + `sinadia-media-quarantine.timer` (daily dry-run or `--quarantine --apply` under shared `flock`).
  - `deploy/scripts/build_production_frontend.sh`: Builds Public Mode B (`VITE_API_BASE_URL=/api/v1`) and Admin Mode B (`VITE_ADMIN_API_BASE_URL=/api/v1 --base=/admin/`) cleanly without affecting `.github/workflows/pages.yml`.
- **Acceptance criteria:** Reverse proxy config passes syntax validation (`nginx -t` / `caddy validate`), live proxy integration test proves forged `X-Forwarded-Proto` / `X-Forwarded-For` are stripped/overwritten, `/media/uploads/` returns `nosniff` + `sandbox` CSP, and dotfiles/non-upload media paths return `403`/`404`.

### Phase 7.3 — Coordinated Backup, Verified Restore & `flock` Maintenance Scripts (`deploy/scripts/`)
- **Files:**
  - `deploy/scripts/maintenance_lock.sh`: Shared `flock` wrapper (`/var/lock/sinadia-maintenance.lock`, non-blocking or bounded timeout) used by backup, restore, and `cleanup_abandoned_media` commands.
  - `deploy/scripts/backup_sinadia.sh`:
    - Acquires shared `flock` lock.
    - Step 1: `pg_dump --format=custom --no-owner --no-acl` into `<BACKUP_DIR>/<timestamp>/db.dump` (PostgreSQL 18).
    - Step 2: Archives `MEDIA_ROOT/uploads/` (`tar -czf media.tar.gz`) **after** DB dump so any media referenced in the DB dump is present on disk (or quarantined, never prematurely purged during backup).
    - Step 3: Writes `SHA256SUMS` manifest + `metadata.json` (timestamp, PG version, file counts, byte sizes), sets `chmod 600`.
    - Step 4: Retention pruning with dry-run default and explicit `--prune` flag (never deletes the newest backup).
  - `deploy/scripts/verify_restore.sh`:
    - Validates `SHA256SUMS` before touching any database or directory.
    - Restores `db.dump` into an **isolated disposable test database** (`pg_restore --clean --if-exists --no-owner --no-acl`) and extracts `media.tar.gz` into a temporary directory.
    - Runs automated integrity assertions: `manage.py check`, table row counts (`MenuCategory`, `MenuItem`, `EventSeries`, `GalleryCollection`, `User`), and verifies every DB-referenced `/media/uploads/...` file exists in the restored media directory.
    - Drops the disposable test database and removes the temporary restore directory on exit.
- **Acceptance criteria (Mandatory Actual Restore Test):**
  - Executed against real PostgreSQL 18 with seeded catalog data + real uploaded JPEG/PNG/WebP media files:
    1. Backup creates `db.dump`, `media.tar.gz`, `SHA256SUMS`, `metadata.json`.
    2. Tampering a byte in `db.dump` or `media.tar.gz` causes `verify_restore.sh` to abort with non-zero exit before restore.
    3. Valid backup restores cleanly into a fresh PostgreSQL 18 database + temp media root, with 100% matching record counts and 100% DB-to-media file integrity.
    4. Concurrent `flock` invocation refuses overlap cleanly with non-zero exit and clear message.

### Phase 7.4 — CI Verification & Operational Documentation (`docs/`, `.github/workflows/`)
- **Files:**
  - `.github/workflows/backend-ci.yml`:
    - Add `gunicorn --check-config` check in `backend-tests`.
    - Add a new `production-ops-verification` job on `ubuntu-latest` with `postgres:18` that:
      1. Validates Nginx/Caddy configuration syntax.
      2. Boots real `gunicorn` + real `Nginx`/`Caddy` against `postgres:18`, verifies `/api/v1/health/live/`, `/api/v1/health/ready/`, `/`, `/admin/`, `/media/uploads/` headers (`nosniff`, `sandbox` CSP), forged `X-Forwarded-Proto` stripping, and oversized upload `413` at the proxy edge.
      3. Runs a real `backup_sinadia.sh` → `verify_restore.sh` drill against `postgres:18` with uploaded media and asserts exit `0`.
  - `docs/deployment/PRODUCTION_DEPLOYMENT.md`: End-to-end VPS provisioning, TLS/Certbot setup, `.env` secrets, Gunicorn + reverse proxy setup, health monitoring, and step-by-step rollback procedure (code + DB + media).
  - `docs/deployment/BACKUP_AND_RESTORE_RUNBOOK.md`: Backup schedule, RPO/RTO targets, `flock` maintenance coordination rules, and quarterly restore drill checklist.
  - `backend/README.md`: Synchronize references to PR05–PR07 capabilities and link to `docs/deployment/`.

---

## 4. CI & Browser-Based E2E Test Plan for PR07

1. **Django / PostgreSQL 18 (Python 3.12 & 3.14):** Full suite (`167+` tests including new `DJANGO_TRUST_PROXY_SSL_HEADER` and `LOGGING` tests), `check`, `makemigrations --check --dry-run`, `check --deploy --fail-level ERROR`, `gunicorn --check-config`.
2. **Production Proxy & Backup/Restore CI Job (`ubuntu-latest` + `postgres:18`):**
   - Real Gunicorn + real Nginx/Caddy serving built Public Mode B (`/`), Admin Mode B (`/admin/`), `/api/`, and `/media/uploads/`.
   - Live Playwright browser verification against the **production reverse-proxy topology** (confirming Admin login, CSRF cookie over proxy, live image upload, `/media/uploads/` rendering with `nosniff` + `sandbox` CSP, and Public Mode B rendering with zero console/network errors).
   - Live `backup_sinadia.sh` + `verify_restore.sh` drill (including checksum-tamper rejection and `flock` contention check).
3. **Zero-Regression Frontend Checks:** Existing `.github/workflows/pages.yml` (`typecheck`, `59/59` Vitest, `build:pages`, `check:build`, Admin Mode A build) remains 100% green and untouched.

---

## 5. Explicit Out-of-Scope Items

- **Redis** (excluded per owner decision; `LocMemCache` + PostgreSQL sessions retained).
- **Database migrations or model changes.**
- **Public website visual redesign** or edits to `src/` / `public/` styling, fonts, layouts, or animations.
- **Product features:** `D05` reservation persistence/API, `D06` gallery item CRUD UI/API, `D09` granular staff RBAC.
- **Cloud vendor lock-in:** S3/object storage, CDN provisioning, Kubernetes, Terraform, or multi-node HA clustering.

---

## 6. Dependencies & Operational Risks

| Risk / Dependency | Mitigation |
|---|---|
| **New Python production dependency (`gunicorn`)** | Pinned exact version in `backend/requirements/production.txt` only (not `base.txt`), verified via `pip check` on Python 3.12 & 3.14. |
| **Target VPS OS / domain availability** | All configs use parameterized placeholders (`sinadia.example.com`, `/var/lib/sinadia/media`, `/var/backups/sinadia`) and are verified locally/in CI using loopback/self-signed or HTTP-local test overrides without requiring a live production domain to merge PR07. |
| **Windows local dev vs. Linux production scripts** | Operational scripts (`backup_sinadia.sh`, `verify_restore.sh`, `maintenance_lock.sh`) are POSIX/Bash for Ubuntu Linux production hosts and are verified directly on `ubuntu-latest` in GitHub Actions CI. |
| **GitHub Actions Node 20 deprecation warning** | Optional low-risk upgrade of `actions/checkout`, `actions/setup-node`, `actions/setup-python` can be included or deferred per owner preference. |

---

**STOP — Awaiting independent ChatGPT review and explicit owner decisions on `D10`–`D13` before creating `ali_07_prod_deployment_and_backup_ops` or modifying any code.**

---

## 7. Owner-Approved Architectural Decisions Ledger (`2026-12-15`)

The following owner decisions are approved and locked for PR07 implementation (original discovery and decision options above are preserved unchanged as historical record):

- **`D10` — Runtime:** Native Ubuntu deployment using `systemd`, `Gunicorn`, `Nginx`, and PostgreSQL 18. No Docker requirement.
- **`D11` — Reverse Proxy:** `Nginx`.
- **`D12` — Production Admin URL:** `https://<domain>/admin/`. GitHub Pages retains its existing `/cafe-menu-events/admin/` base.
- **`D13` — Backups:** Local backups on the same VPS, strictly outside the web root. No second VPS, S3, or external storage integration in PR07. Implement reasonable retention, integrity checks, and an actual restore verification process in Phase 7.3. **Explicit risk acknowledgment:** Same-server backups do not protect against total VPS loss (hardware failure, host compromise, or account termination).
- **Execution Gate:** Phase 7.1 (Production Runtime Foundation ONLY) is authorized first; Phases 7.2–7.4 remain deferred until Phase 7.1 passes independent review.
