# PR07 Phase 7.2 — Nginx, TLS & Single-Origin Routing Implementation Report

- **Repository:** `MahanMzi-git/cafe-menu-events`
- **Worktree:** `D:/sinadia-worktrees/cafe-menu-events-pr07`
- **New Branch:** `ali_07_2_nginx_tls_single_origin`
- **Starting / Base Commit (`origin/main`):** `0df86f1eb705a15f8262dd055ce588052089a2f9` (PR `#33` / Phase 7.1 merge commit)
- **Git Publication Status:** Unstaged (`0` staged), uncommitted, unpushed, no PR created, no merge occurred.

---

## 1. Exact Files Changed (`21` Total: `4` Modified Tracked + `17` Added Untracked)

*(Note: Initial Phase 7.2 = `15` files; first remediation added `3` new logs = `18` files; final two-point remediation preserved all `6` prior logs untouched and added `3` new `final-remediation-*.log` files = `21` total files.)*

### Modified Tracked Files (`4`)
1. `backend/config/settings/production.py` — Added `FILE_UPLOAD_PERMISSIONS = 0o640`, `FILE_UPLOAD_DIRECTORY_PERMISSIONS = None` (preserving kernel `setgid` `2750` on dynamic `YYYY/MM` upload directories), and `SECURE_HSTS_INCLUDE_SUBDOMAINS = env_strict_bool("DJANGO_HSTS_INCLUDE_SUBDOMAINS", default=False)`.
2. `backend/.env.example` — Documented `DJANGO_HSTS_INCLUDE_SUBDOMAINS=false`.
3. `deploy/systemd/sinadia-gunicorn.service` — Added `SupplementaryGroups=www-data` alongside `User=sinadia`, `Group=sinadia`, `UMask=0027`, and updated the prerequisite storage comment to match `/var/lib/sinadia/media` (`sinadia:www-data`, `2750 setgid`) and `/var/lib/sinadia/quarantine` (`sinadia:sinadia`, `0700` private).
4. `backend/apps/accounts/tests.py` — Updated systemd/env test and added `6` Phase 7.2 tests:
   - `test_production_settings_file_upload_permissions_and_hsts_subdomains_default_false`
   - `test_phase_7_2_nginx_templates_and_snippets_enforce_approved_security_invariants` (including regression check requiring `listen 443 ssl http2;` / `listen [::]:443 ssl http2;` and rejecting standalone `http2 on;`)
   - `test_phase_7_2_build_and_provisioning_scripts_enforce_safety_and_permissions` (including `bash -n` syntax validation and domain/SNI/Host checks on `validate_nginx_ubuntu.sh`)
   - `test_phase_7_2_prepare_runtime_dirs_executable_safety_and_idempotency` (executable tests for malicious env overrides, symlinked parent components, symlinked upload entries, safe idempotent execution, and secret-free output)
   - `test_phase_7_2_build_production_frontend_rejects_unsafe_output_roots_without_deletion` (executable negative tests proving unsafe, symlink-root, symlink-child, and symlinked-parent descendant `OUTPUT_ROOT` paths fail closed before canonicalization/deletion without touching outside or inside sentinel files)
   - `test_phase_7_2_validate_nginx_ubuntu_distinguishes_tls_rejection_from_http_444_and_tcp_errors` (executable bash tests proving `verify_unknown_sni_result` accepts only TLS handshake rejection exit `35` + TLS alert, `verify_mismatched_host_result` accepts only completed TLS + mismatched `Host` + exit `52` empty reply, and `verify_single_hsts_headers` enforces exact single HSTS)

### Added Untracked Files (`17`)
5. `deploy/nginx/sinadia.conf.template` — Parameterized production Nginx site config (`__DOMAIN__`, `__SSL_CERT__`, `__SSL_KEY__`) targeting Ubuntu 24.04 LTS packaged Nginx `1.24.x`: HTTP `:80` default `444` + ACME HTTP-01 + `301` HTTPS redirect; HTTPS `:443` default `ssl_reject_handshake on;` + `return 444;` (with documented Nginx `< 1.19.4` fallback); HTTPS canonical server using `listen 443 ssl http2;` and `listen [::]:443 ssl http2;` (no unsupported standalone `http2 on;`), root-based `/admin/` (`/var/www/sinadia/admin-site/admin/`), dotfile regex FIRST without `^~` bypass, strict `/media/uploads/` UUID+ext allowlist (`root /var/lib/sinadia;`, `disable_symlinks on;`, `sandbox` CSP, `return 404` on other `/media/`), `/api/` proxying to `127.0.0.1:8000` (`3m` on upload, `1m` default), query-string-free access log format.
6. `deploy/nginx/snippets/sinadia-security-headers.conf` — Single external HSTS (`max-age=31536000` `always`, no `includeSubDomains`, no `preload`) + `nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`. Included in `server` block AND every `location` defining `add_header`.
7. `deploy/nginx/snippets/sinadia-proxy-params.conf` — Canonical `Host __DOMAIN__;`, `X-Forwarded-Proto https;`, `X-Forwarded-For $remote_addr;`, `X-Real-IP $remote_addr;`, `Forwarded "";` (no `$proxy_add_x_forwarded_for`), `proxy_hide_header Strict-Transport-Security;`.
8. `deploy/scripts/build_production_frontend.sh` — Builds Public Mode B (`base=/`, `VITE_API_BASE_URL=/api/v1`) and Admin Mode B (`base=/admin/`, `VITE_ADMIN_API_BASE_URL=/api/v1`) into unified `public/` and `admin-site/admin/` layout. Canonicalizes and allowlists `OUTPUT_ROOT` (`${REPO_ROOT}/.tmp-prod-www[/...]` or `/var/www/sinadia`), refuses system/repo/parent/HOME/symlinked paths before any build or `rm -rf`, and deletes only its own `public/` and `admin-site/admin/` subdirectories.
9. `deploy/scripts/prepare_runtime_dirs.sh` — Idempotent root provisioning script enforcing an explicit canonical allowlist (`/var/lib/sinadia`, `/var/www/sinadia`, `/var/www/certbot`, `/etc/sinadia/backend.env`), rejecting system/home/traversal/outside paths, validating all existing parent components and upload entries (`find -P`) for symlinks before any mutation, enforcing `0751 root:sinadia` (`/var/lib/sinadia`), `2750 sinadia:www-data` (`media` & `media/uploads`), `0640 sinadia:www-data` (uploaded files), `0700 sinadia:sinadia` (`quarantine`), root-owned web/Certbot roots, and validating `/etc/sinadia/backend.env` (`0640`/`0600`) without printing secrets.
10. `deploy/scripts/validate_nginx_ubuntu.sh` — Reproducible Ubuntu 24.04 Nginx validation script (`nginx -v`, `nginx -t`, `nginx -s reload`) using domain-aligned `BASE_URL="https://${DOMAIN}"` + `--resolve "${DOMAIN}:443:${CONNECT_IP}"` with explicit checks for canonical domain + SNI, unknown SNI handshake rejection, valid SNI + mismatched HTTP `Host` connection drop (`444`), single HSTS on `/`, `/admin/`, and `/api/v1/health/live/`, Admin SPA, dotfiles, and strict media allowlist.
11. `e2e/pr07-2-production-routing.spec.ts` — Playwright browser verification against real built production `/` and `/admin/` bundles served behind a **simulated local Node HTTP server** enforcing the Phase 7.2 routing contract (distinct from live Ubuntu Nginx/TLS testing).
12. `docs/verification/pr07/phase-7-2/PR07_PHASE_7_2_REPORT.md` — This report.
13–15. Initial pre-remediation logs (preserved untouched): `django-pg18-py314-tests.log`, `django-pg18-py312-tests.log`, `playwright-phase-7-2.log`.
16–18. First-remediation logs (preserved untouched): `remediation-django-pg18-py314-tests.log`, `remediation-django-pg18-py312-tests.log`, `remediation-playwright-phase-7-2.log`.
19–21. Final two-point remediation logs: `final-remediation-django-pg18-py314-tests.log`, `final-remediation-django-pg18-py312-tests.log`, `final-remediation-playwright-phase-7-2.log`.

Zero database migrations. Zero changes to `.github/workflows/pages.yml`, `src/`, `public/`, `admin-panel/`, `models.py`, `migrations/`, `plans/`, `main`, or any PR01–PR06 / Phase 7.1 historical evidence.

---

## 2. TLS / Certbot Bootstrap Procedure (Native Ubuntu 24.04 LTS + Packaged Nginx 1.24.x)

1. **Prerequisites:** DNS `A` (and optional `AAAA`) record pointing `<DOMAIN>` to VPS public IP; firewall (`ufw`) allowing ONLY `22/tcp`, `80/tcp`, and `443/tcp` (ports `8000` and `5432` closed externally).
2. **Pre-start provisioning (MUST run before starting Gunicorn):**
   ```bash
   sudo deploy/scripts/prepare_runtime_dirs.sh
   ```
3. **Bootstrap certificate (webroot mode, zero Nginx downtime):**
   ```bash
   sudo certbot certonly --webroot -w /var/www/certbot -d <DOMAIN> \
     --deploy-hook "systemctl reload nginx"
   ```
4. **Render `sinadia.conf.template`** replacing `__DOMAIN__`, `__SSL_CERT__`, `__SSL_KEY__`, install snippets into `/etc/nginx/snippets/`, run `sudo nginx -t && sudo systemctl reload nginx`, and verify `systemctl status certbot.timer`.

---

## 3. Complete Post-Remediation Test Results & Exit Codes

### 3.1 Backend (PostgreSQL `18.6` — Executed Locally on Windows)
| Suite / Command | Runtime | Result | Duration | Exit | Log |
|---|---|---|---|---|---|
| `manage.py check` | Python `3.14.7` | `0 issues (0 silenced)` | — | `0` | `final-remediation-django-pg18-py314-tests.log` |
| `manage.py makemigrations --check --dry-run` | Python `3.14.7` | `No changes detected` | — | `0` | `final-remediation-django-pg18-py314-tests.log` |
| Full Django PG18 suite (`apps.health apps.accounts apps.catalog`) | Python `3.14.7` | **`179 / 179` passed** (`6` Phase 7.2 tests incl. executable shell-script & TLS/444 validator tests + `173` existing) | `124.990s` | `0` | `final-remediation-django-pg18-py314-tests.log` |
| `manage.py check --deploy --fail-level ERROR` | Python `3.14.7` | `PASS` (only expected `security.W005` & `security.W021`) | — | `0` | `final-remediation-django-pg18-py314-tests.log` |
| `manage.py check` | Python `3.12.4` | `0 issues (0 silenced)` | — | `0` | `final-remediation-django-pg18-py312-tests.log` |
| `manage.py makemigrations --check --dry-run` | Python `3.12.4` | `No changes detected` | — | `0` | `final-remediation-django-pg18-py312-tests.log` |
| Full Django PG18 suite (`apps.health apps.accounts apps.catalog`) | Python `3.12.4` | **`179 / 179` passed** (`0` failed, `0` skipped) | `211.268s` | `0` | `final-remediation-django-pg18-py312-tests.log` |
| `manage.py check --deploy --fail-level ERROR` | Python `3.12.4` | `PASS` (only expected `security.W005` & `security.W021`) | — | `0` | `final-remediation-django-pg18-py312-tests.log` |

### 3.2 Frontend Builds, GitHub Pages Compatibility, Shell Syntax & Simulated-Routing Playwright Tests (Executed Locally on Windows)
| Check / Command | Result | Duration | Exit |
|---|---|---|---|
| `bash -n` on `prepare_runtime_dirs.sh`, `build_production_frontend.sh`, `validate_nginx_ubuntu.sh` | All `3` valid shell syntax | — | `0` |
| `npm run typecheck` | Clean (`0` errors) | — | `0` |
| `npm test` (Vitest) | **`59 / 59` passed** (`11` test files) | `5.90s` | `0` |
| Production Public Mode B build (`VITE_API_BASE_URL=/api/v1 npm run build`) | `PASS` (`/assets/main-*.{css,js}`) | `2.22s` | `0` |
| Production Admin Mode B build (`VITE_ADMIN_API_BASE_URL=/api/v1 npx vite build --configLoader runner --base=/admin/`) | `PASS` (`/admin/assets/index-*.{css,js}`) | `1.45s` | `0` |
| GitHub Pages Public build (`npm run build:pages`) | `PASS` | `2.00s` | `0` |
| GitHub Pages build integrity (`npm run check:build -- dist /cafe-menu-events/`) | `Verified 5 routes plus 3 nested aliases, 75 unique source media assets, and 109 file references` | — | `0` |
| GitHub Pages Admin build (`npm run build --prefix admin-panel`) | `PASS` | `1.37s` | `0` |
| Playwright browser tests against **simulated Node HTTP routing contract** (`npx playwright test e2e/pr07-2-production-routing.spec.ts`) | **`2 / 2` passed** (Public `/` + `.html` routes + `404`s + zero cross-origin; Admin `/admin` `301`→`/admin/`, `/admin/menu/items` + refresh, real hashed `/admin/assets/*` `200`, missing asset `404`, dotfiles `404`, same-origin `/api/v1/auth/me/`) | `31.2s` | `0` |

---

## 4. Tests NOT Executed on Windows (Ubuntu Live Nginx/TLS/systemd Validation Pending)

- **Important Distinction:** `e2e/pr07-2-production-routing.spec.ts` verifies the real built Vite production bundles against a **simulated Node HTTP server** mirroring the Nginx routing contract. It does **not** substitute for real Nginx/TLS/systemd execution on Ubuntu.
- **Not executed locally (Windows host — `nginx`, `systemd`, `certbot`, and Linux kernel POSIX `2750` `setgid` / `chown` unavailable):**
  - `deploy/scripts/validate_nginx_ubuntu.sh` (`nginx -v`, `nginx -t`, `nginx -s reload`)
  - Live HTTPS `:443 default_server` unknown-SNI handshake rejection (`ssl_reject_handshake on;`) and post-TLS mismatched `Host` `444` drop
  - Live single-HSTS verification from real Nginx + Gunicorn
  - Live Nginx `disable_symlinks on;` filesystem symlink test and Linux `2750` `setgid` `sinadia:www-data` ownership/permission inheritance under `sinadia-gunicorn.service`
  - Live root execution of `prepare_runtime_dirs.sh` and `certbot certonly --webroot` on Ubuntu 24.04 LTS
- All of these remain deferred to Ubuntu execution (Phase 7.4 `ubuntu-latest` CI / target VPS) and are NOT claimed as executed here.
