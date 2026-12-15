# PR06 Verification Report — Backend CI, Upload Security, Media Operations & Live E2E

- **Repository**: `MahanMzi-git/cafe-menu-events`
- **Working Branch**: `ali_06_backend_ci_and_media_ops`
- **Worktree**: `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr06`
- **Verified Base Commit (`main` / `origin/main`)**: `dc65733f9daf40d81a158e0f63041c4a71bfb2ea` (PR05 / PR #31 merge commit)
- **Verification Date**: `2026-12-15` (`Asia/Tehran`)
- **Git / Merge Status**: **Unstaged, uncommitted, unpushed, no PR created, no merge occurred** (ready for independent pre-commit audit)

---

## 1. Implementation Summary

PR06 implements the approved **Revision 3** plan plus mandatory live Playwright E2E CI conditions while keeping **Redis excluded**, **`SECURE_PROXY_SSL_HEADER = None` (PX-A)**, **zero database migrations**, and **zero edits to protected public website, Admin Panel, or Pages workflow paths**:

1. **PostgreSQL 18 Backend CI & Live Playwright E2E Workflow** (`.github/workflows/backend-ci.yml`):
   - `backend-tests`: Matrix on **Python `3.12` and `3.14`** against a **`postgres:18`** service container (zero Redis), running `pip check`, `manage.py check`, `manage.py makemigrations --check --dry-run`, full backend tests (`162` tests), and `manage.py check --deploy --fail-level ERROR` with synthetic production settings.
   - `parity-and-mode-b-build`: Cross-platform legacy content parity (`node backend/scripts/check_legacy_source_parity.mjs`) and Admin Panel Mode B build (`VITE_ADMIN_API_BASE_URL=/api/v1`).
   - `playwright-live-e2e`: Real PostgreSQL 18 + live Django + Admin Mode B + Public Mode B + Mode A static previews, installing Playwright Chromium (`npx playwright install --with-deps chromium`), running `npm run test:e2e`, and uploading `.tmp-playwright-report/` and `.tmp-playwright-results/` via `actions/upload-artifact@v4`.
2. **Production Settings Hardening & PX-A Boundary** (`backend/config/settings/base.py`, `production.py`):
   - `AUD-LOW-03`: Empty or whitespace `DJANGO_MEDIA_ROOT` in `base.py` resolves safely to `(BASE_DIR / "media").resolve()` (never `Path(".")`).
   - Mandatory external absolute `DJANGO_MEDIA_ROOT` in `production.py`: fails closed with `ImproperlyConfigured` if missing, empty, whitespace, placeholder, relative, equal to `BASE_DIR`, inside `BASE_DIR`, or containing `BASE_DIR`.
   - `DJANGO_CSRF_TRUSTED_ORIGINS` validation in `production.py`: rejects non-`https://`, wildcard, path, or credentialed origins.
   - **PX-A**: `SECURE_PROXY_SSL_HEADER = None` and `NUM_PROXIES = 0` preserved in both `base.py` and `production.py`; proxy-header trust activation stays deferred to PR07.
   - **NO REDIS**: `CACHES["default"]` remains `LocMemCache` with existing DRF throttles and PostgreSQL-backed sessions (`django.contrib.sessions.backends.db`).
3. **PR05 Audit Follow-Up Remediation** (`AUD-LOW-01`, `AUD-LOW-02`, `AUD-LOW-03`, `AUD-LOW-05`):
   - `AUD-LOW-01` (`backend/apps/catalog/media_upload.py`): Broadened Pillow EXIF/decode exception tuple (`struct.error`, `zlib.error`, `EOFError`, `TypeError`, `KeyError`, `IndexError`, `OverflowError`, `ZeroDivisionError`) and `isinstance(orientation, int)` guard so malformed EXIF/codec failures return HTTP `400` with zero stored files.
   - `AUD-LOW-02` (`backend/apps/catalog/media_upload.py`): Removed non-thread-safe `warnings.catch_warnings()` / `warnings.simplefilter()` blocks; relies on deterministic pre-decode `_check_dimensions()` + Pillow `DecompressionBombError`.
   - `AUD-LOW-05` (`backend/apps/catalog/middleware.py`, `base.py`): Added `MediaUploadSizeLimitMiddleware` immediately before `CsrfViewMiddleware` for `POST /api/v1/manage/media/upload/`, rejecting oversized/invalid `Content-Length` with `413`/`400` (`Cache-Control: no-store`) before `CsrfViewMiddleware` reads `request.POST` / `MultiPartParser`.
   - `AUD-LOW-04` and `AUD-LOW-06` remain documented follow-ups (unchanged).
4. **Quarantine-First Abandoned-Media Cleanup** (`backend/apps/catalog/media_cleanup.py`, `backend/apps/catalog/management/commands/cleanup_abandoned_media.py`):
   - Scans all **five** DB image reference locations (`MenuItem.image`, active & retired `EventSchedule.image`, `EventOccurrenceException.overrides["image"]`, `GalleryCollection.image`, `GalleryItem.image`).
   - Enforces **72h unused before quarantine** + **72h in quarantine before permanent deletion** (`144h` minimum total).
   - External quarantine directory strictly **outside `MEDIA_ROOT`** (explicit `--quarantine-dir` or `DJANGO_MEDIA_QUARANTINE_ROOT`; never falls back to `MEDIA_ROOT/.quarantine`; bidirectional non-overlap against `MEDIA_ROOT`, `BASE_DIR`, `STATIC_ROOT`; symlink and write-permission checks).
   - Dry-run default for both `--quarantine` and separate `--purge-quarantine`; explicit `--apply` required for any mutation.
   - Mandatory **second complete 5-location DB reference check** before permanent deletion; `--max-files` circuit breaker (`100` default); JSON audit output and SHA-256 verified quarantine `manifest.json`.
5. **Pinned Playwright Live E2E Suite (`PW-A`)**:
   - Pinned `"@playwright/test": "1.66.0"` in root `package.json` / `package-lock.json` + `"test:e2e": "playwright test"`, `playwright.config.ts`, `e2e/pr06-live-e2e.spec.ts`, and `/media` dev proxy parity in `vite.config.ts`.

---

## 2. Exact Files Changed

### Modified Tracked Files (`8`)
1. `backend/config/settings/base.py` — `env_path_or_default` (`AUD-LOW-03`), `env_optional_path` (`MEDIA_QUARANTINE_ROOT`), `MediaUploadSizeLimitMiddleware` before `CsrfViewMiddleware` (`AUD-LOW-05`), explicit `SECURE_PROXY_SSL_HEADER = None` (`PX-A`), `LocMemCache` documentation comment.
2. `backend/config/settings/production.py` — Mandatory external absolute `DJANGO_MEDIA_ROOT`, `DJANGO_CSRF_TRUSTED_ORIGINS` HTTPS/no-wildcard validation, explicit `SECURE_PROXY_SSL_HEADER = None` (`PX-A`).
3. `backend/apps/catalog/media_upload.py` — `AUD-LOW-01` broadened EXIF/decode exceptions + int orientation guard; `AUD-LOW-02` removed `warnings.catch_warnings()`; shared `MULTIPART_ENVELOPE_OVERHEAD_BYTES`.
4. `backend/apps/accounts/tests.py` — Updated production settings test with external `DJANGO_MEDIA_ROOT` + added `AUD-LOW-03`, `DJANGO_MEDIA_ROOT` valid/invalid matrix, `DJANGO_CSRF_TRUSTED_ORIGINS`, and `PX-A` forged `X-Forwarded-Proto` tests.
5. `backend/apps/catalog/tests/test_media_upload.py` — Added `AUD-LOW-01`, `AUD-LOW-02`, and `AUD-LOW-05` (`MultiPartParser.parse.assert_not_called()`) regression tests.
6. `package.json` — Added exact pinned `"@playwright/test": "1.66.0"` (`devDependencies`) and `"test:e2e": "playwright test"`.
7. `package-lock.json` — Lockfile update for `@playwright/test@1.66.0` only.
8. `vite.config.ts` — Added `VITE_DEV_PROXY_TARGET` and `/media` dev proxy alongside `/api` (dev server only; zero production/Pages build change).

### New Untracked Files (`20`)
- **Code, CI & Tests (`7`)**:
  1. `.github/workflows/backend-ci.yml`
  2. `backend/apps/catalog/middleware.py`
  3. `backend/apps/catalog/media_cleanup.py`
  4. `backend/apps/catalog/management/commands/cleanup_abandoned_media.py`
  5. `backend/apps/catalog/tests/test_media_cleanup.py`
  6. `playwright.config.ts`
  7. `e2e/pr06-live-e2e.spec.ts`
- **Verification Evidence (`13`)**:
  8. `docs/verification/pr06/PR06_VERIFICATION_REPORT.md` *(this report)*
  9. `docs/verification/pr06/django-pg18-py314-tests.log` *(UTF-8)*
  10. `docs/verification/pr06/django-pg18-py312-tests.log` *(UTF-8)*
  11. `docs/verification/pr06/playwright-live-e2e.log` *(UTF-8)*
  12–20. Nine PNG screenshots under `docs/verification/pr06/screenshots/` (`e2e-01` through `e2e-08`).

### Protected Paths Verified Untouched (`0` Changes)
- `src/`, `public/`, `admin-panel/`, `.github/workflows/pages.yml`
- `backend/requirements/*.txt`, `backend/apps/catalog/models.py`, `backend/apps/catalog/migrations/*`, `backend/apps/catalog/views.py`, `backend/apps/catalog/serializers.py`
- `docs/backend-admin-audit.md`, `docs/verification/pr01/`–`pr05/`
- Main worktree `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events` (`main` at `dc65733`, `plans/` and local PR06 planning docs untouched).

---

## 3. Security Review

- **Redis Exclusion & Accepted `LocMemCache` Limitation**: Zero Redis packages, configs, or services introduced. `LocMemCache` throttling is process-local (not shared across multiple WSGI workers); documented and accepted for Sinadia's modest expected café traffic while staff sessions remain PostgreSQL-backed (`db`).
- **Reverse-Proxy Boundary (`PX-A`)**: `SECURE_PROXY_SSL_HEADER = None` and `NUM_PROXIES = 0` prevent direct clients from spoofing `X-Forwarded-Proto` or `X-Forwarded-For`. Runtime proxy-header trust stays strictly deferred to PR07 where controlled Nginx/Caddy header stripping and loopback-only Gunicorn binding are verified together.
- **Production Media Storage**: `DJANGO_MEDIA_ROOT` is mandatory in `production.py`, must be absolute, and must resolve strictly outside `BASE_DIR` (and cannot contain `BASE_DIR`).
- **Quarantine Isolation & Data Safety**: Quarantine must be explicitly configured outside `MEDIA_ROOT`, `BASE_DIR`, and `STATIC_ROOT` (zero fallback to `MEDIA_ROOT/.quarantine`). Cross-device verified SHA-256 moves, dry-run default, 72h + 72h retention, mandatory second 5-location DB reference check before permanent deletion, symlink rejection, and `--max-files` circuit breaker prevent accidental deletion of active, historical, retired, override, or restored-DB media.
- **Upload Hardening (`AUD-LOW-01/02/03/05`)**: Verified via unit/API/live-E2E tests. `AUD-LOW-04` (transient ~256–320 MB 16 MP RGBA peak RAM) and `AUD-LOW-06` (strict JPEG EOI vs. smartphone MPF) remain documented follow-ups.

---

## 4. Test Evidence & Results (Separated by Category)

### Category 1 — Django / PostgreSQL 18.6 Automated Tests
Executed against an isolated disposable PostgreSQL `18.6` cluster (`127.0.0.1:55447`, database `sinadia_pr06_test`):

| Runtime | Command | Exit | Result | Evidence |
|---|---|---|---|---|
| **Python `3.14.7`** | `pip check`, `manage.py check`, `makemigrations --check --dry-run` | `0` | `No broken requirements`, `0 issues`, `No changes detected` | Verified |
| **Python `3.14.7`** | `manage.py test apps.health apps.accounts apps.catalog --noinput -v 2` | `0` | **`162 / 162` passed** in `116.181s` (`0` failed, `0` skipped — 15 new PR06 tests + all 147 prior tests including 11 PG18 concurrency tests) | `docs/verification/pr06/django-pg18-py314-tests.log` |
| **Python `3.12.4`** | `pip check` + `manage.py test apps.health apps.accounts apps.catalog --noinput -v 2` | `0` | **`162 / 162` passed** in `193.991s` (`0` failed, `0` skipped) | `docs/verification/pr06/django-pg18-py312-tests.log` |

### Category 2 — Django Security & Production Configuration Tests
- `manage.py check --deploy --fail-level ERROR` (`config.settings.production` with synthetic non-production env & external `DJANGO_MEDIA_ROOT`): **Exit `0`** on **both** Python `3.14.7` and `3.12.4` (only expected `security.W021` for `SECURE_HSTS_PRELOAD`, intentionally unset prior to a live domain).
- Verified passing inside the 162-test PG18 suite:
  - `test_production_settings_enforce_cookie_and_proxy_defaults` (`SECURE_PROXY_SSL_HEADER=None`, `NUM_PROXIES=0`, `LocMemCache`)
  - `test_base_settings_empty_media_root_falls_back_safely_away_from_cwd` (`AUD-LOW-03`)
  - `test_production_settings_require_explicit_external_absolute_media_root` (9 invalid cases + valid external path)
  - `test_production_settings_validate_csrf_trusted_origins_and_ignore_forged_forwarded_proto` (5 invalid origins + valid HTTPS + forged `X-Forwarded-Proto` ignored)
  - `test_aud_low_01_malformed_exif_and_pillow_decode_errors_return_400_not_500`
  - `test_aud_low_02_decompression_bomb_rejection_does_not_mutate_global_warnings`
  - `test_aud_low_05_middleware_rejects_oversized_and_invalid_content_length_before_multipart_parse`
  - All 9 tests in `test_media_cleanup.py` (5 DB locations including retired schedules & `EventOccurrenceException.overrides["image"]`, dry-run default, external quarantine rejection rules, 72h + 72h retention, mandatory second 5-location DB check before purge, DB failure abort, circuit breaker, manifest path traversal, `MEDIA_QUARANTINE_ROOT` setting).

### Category 3 — Automated Playwright Live E2E Tests (`@playwright/test@1.66.0`, Chromium `160.0.8195.19`)
Executed via `npm run test:e2e` against the live disposable stack (`PostgreSQL 18.6 :55447` + `Django :8016` seeded with 102 legacy records + `e2e_staff`, `Admin Mode B :5186`, `Public Mode B :5187`, `Public Mode A :5188`, `Admin Mode A :5189`):

| # | Playwright Spec Case | Result | Duration |
|---|---|---|---|
| 0 | Pre-flight: live Django + PG18 `/api/v1/health/ready/` (`200`) & unauth `/api/v1/manage/menu-items/` (`403`) | **PASS** | `81ms` |
| 1 | Admin authentication, invalid credential `401`, access restrictions, valid login `200`, logout `200` | **PASS** | `2.0s` |
| 2 | Live Mode B upload (JPEG/PNG/WebP `201`), save (`PATCH 200`), reload persistence, live Public Mode B rendering | **PASS** | `7.0s` |
| 3 | Invalid `.svg` client block, spoofed `.jpg` server `400`, client `>2 MB` block, direct authenticated server `413` | **PASS** | `2.3s` |
| 4 | Upload `500` error handling preserves unsaved edits & image, recovers cleanly on `تلاش مجدد` retry (`201`) | **PASS** | `1.8s` |
| 5 | Admin regressions: Mode B mobile `375x812` zero overflow + Mode A offline `FileReader` (`0` `/api/` calls) | **PASS** | `1.6s` |
| 6 | Public site regressions (Mode A & Mode B, Desktop `1440x900` & Mobile `375x812`, `D01` `۱۹۰`, `D04` hidden legacy events, `0` `/api/` on Mode A) | **PASS** | `2.2s` |

- **Total**: **`7 / 7` passed in `18.3s`** (`PLAYWRIGHT_E2E_EXIT=0`, log: `docs/verification/pr06/playwright-live-e2e.log`).
- **Screenshots (`9` files under `docs/verification/pr06/screenshots/`)**:
  - `e2e-01-admin-login-error.png`, `e2e-02-admin-dashboard-1440.png`, `e2e-03-admin-menu-uploaded-reloaded.png`, `e2e-04-public-modeb-menu-live-upload.png`, `e2e-05-admin-invalid-upload-400.png`, `e2e-06-admin-modeb-menu-375.png`, `e2e-07-public-modea-menu-1440.png`, `e2e-07-public-modea-menu-375.png`, `e2e-08-public-modeb-events-375.png`.

### Category 4 — Interactive / Manual Real-Browser QA
Executed independently via the `browser` QA subagent against all 4 live local origins (independently corroborated by `BROWSER_HOST_FACTS`: `visited_origins: http://127.0.0.1:5186, http://127.0.0.1:5187, http://127.0.0.1:5188, http://127.0.0.1:5189`, `blocked_origins: none`):
- **Admin Mode B (`1440x900`)**: Persian RTL login rendered cleanly; `e2e_staff` login loaded live counts (`۵۴` items, `۹` categories, `۴` events, `۷` collections, `اتصال زنده`); Menu screen rendered `57` images with `0` broken images including live `/media/uploads/...` JPEG.
- **Public Mode B (`1440x900`)**: `menu.html` preserved `۱۹۰ تومان` formatting and rendered `60` images including the live uploaded `/media/uploads/...` image (`HTTP 200`) with `0` broken images.
- **Public Mode A Mobile (`375x812`)**: `index.html` and `events.html` had `dir="rtl"`, `lang="fa"`, `0` horizontal page overflow (`overflowBoxes: []`), and all 4 unconfirmed legacy events remained hidden (`D04`).
- **Admin Mode A (`1440x900`)**: Opened directly into the RTL demo dashboard (`پیش‌نمایش مدیریت محتوا`) with zero login gate and zero failed requests.
- **Console errors**: `0` across all 4 origins.

### Clean-Room Frontend & GitHub Pages Preservation Checks
Executed with `ADMIN_NODE_MODULES_BEFORE=False` (matching `.github/workflows/pages.yml` order):
- `npm run typecheck` (`tsc --noEmit`): **PASS** (`0` errors)
- `npm test` (Vitest): **PASS** (`11 / 11` files, `59 / 59` tests in `6.60s` — `e2e/` excluded cleanly)
- `node backend/scripts/check_legacy_source_parity.mjs`: **PASS** (`54` menu, `14` favorites, `4` events, `7` collections, `0` mismatches)
- `npm run build:pages` + `npm run check:build -- dist /cafe-menu-events/`: **PASS** (`5` routes + `3` aliases, `75` assets, `109` refs)
- `npm ci --prefix admin-panel` + Mode A build + Mode B (`VITE_ADMIN_API_BASE_URL=/api/v1`) build: **PASS**
- `git diff --check`: **PASS** (exit `0`, zero whitespace issues)

---

## 5. CI Run Details

- **Workflow file**: `.github/workflows/backend-ci.yml` (`Verify backend and live E2E`).
- **Jobs**: `backend-tests` (`postgres:18`, Python `3.12` + `3.14`), `parity-and-mode-b-build` (Node `22`), and `playwright-live-e2e` (`postgres:18`, Python `3.12`, Node `22`, `npx playwright install --with-deps chromium`, `npm run test:e2e`, `actions/upload-artifact@v4`).
- **Remote GitHub Actions status**: Not yet triggered on GitHub because no push or PR is authorized until independent audit completes; every command in all 3 jobs was executed and verified locally on this workstation.

---

## 6. Deviations from the Approved Plan

1. **Cross-platform legacy parity command in CI**: `.github/workflows/backend-ci.yml` runs `node backend/scripts/check_legacy_source_parity.mjs` instead of `node backend/scripts/export_legacy_content.mjs --check`. Direct local testing proved that `legacy_content_v1.json`'s stored `source_provenance` SHA-256 hashes were generated from Windows CRLF bytes, so `export_legacy_content.mjs --check` would always fail on Linux (`ubuntu-latest`) LF checkouts even when all 102 content records match 100%. `check_legacy_source_parity.mjs` verifies actual parsed content parity cross-platform without touching `legacy_content_v1.json`.
2. **Oversized `413` E2E payload size over Vite dev proxy**: In `e2e/pr06-live-e2e.spec.ts` Test 3d, the browser `fetch` through Vite's `http-proxy` sends `2 MiB + 2 KiB` (strictly exceeding the `2 MiB` server limit and returning real Django HTTP `413` + `Cache-Control: no-store` cleanly), because payloads `> 2 MiB + 64 KiB` cause Django's `runserver` (`wsgiref`) to close the HTTP/1.1 socket early before reading the body, triggering a Vite `http-proxy` `ECONNRESET` retry loop. `MediaUploadSizeLimitMiddleware`'s pre-CSRF `CONTENT_LENGTH` `413` rejection (`> 2 MiB + 64 KiB`) is independently proven in `test_media_upload.py` (`MultiPartParser.parse.assert_not_called()`).

---

## 7. Remaining Risks

- **Process-local throttling (`LocMemCache`)**: Accepted limitation for modest café traffic; throttle counters are per-worker and reset on restart (sessions remain PostgreSQL-backed).
- **Chunked oversized uploads without `Content-Length`**: `MediaUploadSizeLimitMiddleware` guards `Content-Length` requests pre-CSRF; chunked transfer-encoded streams without `Content-Length` still rely on PR07 reverse-proxy `client_max_body_size 3m` at the edge.
- **GitHub Actions `ubuntu-latest` Python `3.14` wheel/runner resolution**: Verified locally on Python `3.14.7` and `3.12.4`; live GitHub Actions execution will confirm `actions/setup-python@v5` `3.14` runner availability once pushed.
- **Unresolved PR07 infrastructure**: Nginx vs. Caddy, Gunicorn + Docker vs. systemd, HTTPS/TLS, and backup/restore automation remain cleanly scoped to PR07 (`ali_07_prod_deployment_and_backup_ops`).

---

## 8. Explicit Confirmations

- **No merge occurred.**
- **No staging (`git add`), no commit, no push, and no Pull Request creation occurred.**
- **`main` (`C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events`) remains completely untouched at `dc65733f9daf40d81a158e0f63041c4a71bfb2ea` with `plans/` and all historical verification documents preserved.**
- Stopping here to await independent code and diff audit before staging, committing, pushing, or creating a pull request.
