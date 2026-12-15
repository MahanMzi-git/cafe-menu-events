# PR05 Verification Report — Secure Media Upload Pipeline

- **Repository**: `MahanMzi-git/cafe-menu-events`
- **Working Branch**: `ali_05_media_upload_pipeline`
- **Worktree**: `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr05`
- **Verified Base Commit (`main` / `origin/main`)**: `3a8f73071ffc25b36e3604969dc472fc04a54e70` (PR #30 merge commit)
- **Verification Date**: `2026-12-15` (`Asia/Tehran`)
- **Final Verdict**: **`READY FOR OWNER REVIEW`**

---

## 1. Implementation Summary

PR05 delivers the owner-approved **Secure Media Upload Pipeline (`D08`)** and integrates live `multipart/form-data` binary image upload into **Admin Panel Mode B** while keeping **Admin Panel Mode A**, the **Public Website (`src/`, `public/`)**, and all **Public API contracts (`/api/v1/public/*`)** completely unchanged and backward-compatible.

Key deliverables:
- Added staff-only, CSRF-protected, throttled upload endpoint `POST /api/v1/manage/media/upload/`.
- Enforced server-side image security with `Pillow==13.0.0`: strict 2 MB limit (`413`), JPEG/PNG/WebP allowlist only (blocking SVG, HTML, executables, animated WebP, and polyglots), client-filename & MIME/extension cross-checking, container-level truncation & trailing-payload verification (JPEG EOI scan parser, PNG `IEND`, WebP RIFF length), dimension (`<= 4096px`) and pixel-count (`<= 16,000,000`) / decompression-bomb protection, EXIF orientation normalization, full pixel-buffer reconstruction (`Image.frombytes`) stripping all EXIF/XMP/ICC/text metadata, and clean re-encoding.
- Persisted sanitized images via Django's `default_storage` (`FileSystemStorage` under `MEDIA_ROOT` / `MEDIA_URL`) with server-generated UUID filenames (`uploads/YYYY/MM/<uuid>.<ext>`), post-save orphan cleanup on storage errors, and zero absolute filesystem path leakage.
- Enabled live multipart upload in Admin Panel Mode B (`RecordEditor.jsx`, `api.js`, `adminAdapter.js`, `App.jsx`, `admin-panel/vite.config.js`) with same-origin `credentials: 'include'`, `X-CSRFToken`, XHR upload progress, duplicate-submit protection, clear error reporting without corrupting existing records, retry for transient failures, and image preview/save/reload persistence across `MenuItem`, `EventSeries`, and `GalleryCollection`.

---

## 2. Architecture and Security Decisions

1. **Zero Schema Migration (Smallest Compatible Design)**:
   - Phase A audit confirmed all three catalog models store image paths as `CharField(max_length=1024, blank=True, default="")`: `MenuItem.image`, `EventSchedule.image` (plus `EventOccurrenceException.overrides["image"]`), and `GalleryCollection.image` (with existing optional `image_width` and `image_height` integer fields).
   - Both `/api/v1/public/*` and `src/lib/assets.ts` (`assetUrl`) already pass `/media/...` URLs through unchanged.
   - Therefore, no `MediaAsset` table or database migration is introduced in PR05 (`makemigrations --check --dry-run` reports `No changes detected`).
2. **Scoped Multipart Parsing**:
   - `REST_FRAMEWORK["DEFAULT_PARSER_CLASSES"]` remains strictly `["rest_framework.parsers.JSONParser"]`.
   - Only `ManageMediaUploadView` sets `parser_classes = [MultiPartParser]`; non-multipart payloads return HTTP `415`, malformed multipart returns HTTP `400`.
3. **Defense-in-Depth Image Sanitization**:
   - Never trusts browser `Content-Type`, client filename, or extension alone.
   - All validation and re-encoding run in memory (bounded to `2 MiB`) **before** `default_storage.save()` is called, so rejected uploads write zero files.
   - Uses `Image.frombytes(converted.mode, converted.size, converted.tobytes())` after full pixel decode and optional EXIF orientation transpose so zero EXIF, XMP, ICC, comments, PNG text chunks, or appended polyglot bytes can survive into storage.
   - Verifies the re-encoded bytes decode cleanly with Pillow and contain zero EXIF tags before saving.
4. **Auth, CSRF, and Throttling**:
   - Inherits `StaffManagementAPIView` (`IsStaffUser`, `SessionAuthentication`, `Cache-Control: no-store`) plus `@method_decorator(csrf_protect, name="dispatch")`.
   - Enforces dual throttles: `MediaUploadUserRateThrottle` (`20/minute` per authenticated staff user) and `MediaUploadIPRateThrottle` (`30/minute` per IP respecting `NUM_PROXIES = 0` so spoofed `X-Forwarded-For` cannot bypass limits).
   - Both throttle classes dynamically resolve `api_settings.DEFAULT_THROTTLE_RATES` via `get_rate()`.
5. **Storage & Media Serving Topology**:
   - Configured Django 5.2 `STORAGES["default"]` (`FileSystemStorage`) with `MEDIA_URL = "/media/"` and `MEDIA_ROOT` overridable via `DJANGO_MEDIA_ROOT` (isolated `BASE_DIR / ".tmp-test-media"` in `settings/test.py`, preserving fail-closed `settings/production.py` tests).
   - `backend/config/urls.py` serves `MEDIA_URL` **only when `settings.DEBUG` is True** (local development). Production (`DEBUG=False`) must serve `MEDIA_ROOT` via the same-origin reverse proxy with `X-Content-Type-Options: nosniff` and script execution disabled.
   - `admin-panel/vite.config.js` proxies both `/api` and `/media` to `VITE_DEV_PROXY_TARGET` during local development so Mode B remains strictly same-origin.

---

## 3. Changed Files and Reasons

### Backend (`backend/` & `.gitignore`)
- `.gitignore` — Ignore local `backend/media/` uploads so dev artifacts are never committed.
- `backend/requirements/base.txt` — Pin owner-approved `Pillow==13.0.0`.
- `backend/config/settings/base.py` — Add `MEDIA_URL`, `MEDIA_ROOT`, `STORAGES`, `MEDIA_UPLOAD_MAX_BYTES` (`2 MiB`), `MEDIA_UPLOAD_MAX_DIMENSION` (`4096`), `MEDIA_UPLOAD_MAX_PIXELS` (`16_000_000`), upload memory caps, and `media_upload_user`/`media_upload_ip` throttle rates.
- `backend/config/settings/test.py` — Isolate default test `MEDIA_ROOT` under `BASE_DIR / ".tmp-test-media"`.
- `backend/config/urls.py` — Mount `static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)` exclusively under `if settings.DEBUG:`.
- `backend/apps/catalog/media_upload.py` *(new)* — Image validation, magic-byte/container checks, Pillow decode/EXIF-strip/re-encode pipeline, safe UUID Django storage persistence with orphan cleanup, and upload throttles.
- `backend/apps/catalog/manage_views.py` — Add `ManageMediaUploadView` (`POST /api/v1/manage/media/upload/`).
- `backend/apps/catalog/manage_urls.py` — Register `media/upload/` route (`name="manage-media-upload"`).
- `backend/apps/catalog/tests/test_media_upload.py` *(new)* — 15 comprehensive security, validation, storage-cleanup, catalog-integration, and throttling tests.

### Admin Panel & Frontend Tests (`admin-panel/`, `tests/`)
- `admin-panel/vite.config.js` — Proxy `/media` alongside `/api` to Django in local dev.
- `admin-panel/src/services/api.js` — Support `FormData` without manual `Content-Type`, add `uploadFile()` and `uploadMedia()` with same-origin credentials, CSRF bootstrap/header, XHR upload progress, `413` (`PAYLOAD_TOO_LARGE`) handling, and `401`/`403` session expiry handling.
- `admin-panel/src/services/adminAdapter.js` — Map and persist optional `image_width`/`image_height` on `GalleryCollection` while preserving existing string `image` contracts for menu, events, and collections.
- `admin-panel/src/components/RecordEditor.jsx` — Replace Mode B PR05 placeholder with live multipart upload UI, progress indicator, duplicate-submit & duplicate-upload protection, error formatting, retry button for transient errors, unmount abort cleanup, and unchanged Mode A `FileReader` offline flow.
- `admin-panel/src/App.jsx` — Pass `onUploadImage` to `RecordEditor` only in Mode B (`liveMode && apiClient`).
- `admin-panel/src/styles/app.css` — Add minimal upload action/progress/disabled utility styles aligned with existing admin design tokens.
- `admin-panel/src/i18n/en.json` — Add English translations for new Mode B upload status and error messages.
- `tests/adminPanelMode.test.tsx` — Add 7 PR05 Vitest tests covering `asset()`, `uploadMedia()` fetch & XHR progress paths, Mode B `RecordEditor` upload/duplicate-submit/error/retry/save-reload flows, and Mode A `FileReader` zero-network regression.

### Verification Artifacts (`docs/verification/pr05/`)
- `docs/verification/pr05/PR05_VERIFICATION_REPORT.md` *(this report)*
- `docs/verification/pr05/django-pg18-tests.log` *(complete UTF-8 PostgreSQL 18 Django test log)*
- `docs/verification/pr05/screenshots/` *(14 curated browser QA screenshots)*

### Protected Paths Verification
Zero modifications confirmed via `git diff --name-only` across:
- `src/` (public website components, CSS, fonts, routes, assets helper)
- `public/`
- `backend/apps/catalog/views.py`, `serializers.py`, `models.py`, `migrations/`
- `backend/apps/accounts/`
- `docs/verification/pr01/` through `docs/verification/pr04/`
- Main worktree `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events` (untouched at `3a8f73071ffc25b36e3604969dc472fc04a54e70` with `plans/` preserved).

---

## 4. Database Migrations

**None.** `python manage.py makemigrations --check --dry-run` returned `No changes detected` (exit code `0`). Existing migrations (`accounts.0001`, `catalog.0001`–`0003`) are completely untouched.

---

## 5. API Request / Response Examples

### Request
```http
POST /api/v1/manage/media/upload/ HTTP/1.1
Host: 127.0.0.1:5175
Cookie: sessionid=<staff-session>; csrftoken=<csrf-token>
X-CSRFToken: <csrf-token>
Accept: application/json
Content-Type: multipart/form-data; boundary=----WebKitFormBoundary...

------WebKitFormBoundary...
Content-Disposition: form-data; name="file"; filename="valid-coffee.jpg"
Content-Type: image/jpeg

<binary JPEG bytes>
------WebKitFormBoundary...--
```

### Success Response (`201 Created`, `Cache-Control: no-store`)
```json
{
  "url": "/media/uploads/2026/12/c213570c798744f789557a1af585dfa0.jpg",
  "filename": "c213570c798744f789557a1af585dfa0.jpg",
  "format": "jpeg",
  "content_type": "image/jpeg",
  "width": 480,
  "height": 360,
  "size_bytes": 10579
}
```

### Validation Error (`400 Bad Request` — e.g. spoofed SVG renamed `.jpg`)
```json
{
  "file": [
    "Unsupported or unrecognized image format. Only JPG, PNG, and WebP are allowed."
  ],
  "detail": "Unsupported or unrecognized image format. Only JPG, PNG, and WebP are allowed."
}
```

### Oversized Payload (`413 Payload Too Large`)
```json
{
  "file": ["Image size must not exceed 2 MB."],
  "detail": "Image size must not exceed 2 MB."
}
```

### Unauthorized / Missing CSRF (`403 Forbidden`)
```json
{
  "detail": "Staff authentication is required."
}
```

---

## 6. Dependency Changes

- **Backend (`backend/requirements/base.txt`)**: Added `Pillow==13.0.0` (owner-approved; verified codecs `JPG=True`, `ZLIB=True`, `WEBP=True` on Python `3.14.7`).
- **Frontend (`package.json`, `package-lock.json`, `admin-panel/package.json`, `admin-panel/package-lock.json`)**: **No dependency or lockfile changes.**

---

## 7. Exact Automated Test Commands

### Backend (PostgreSQL 18.6 on isolated loopback cluster `127.0.0.1:55446`)
```powershell
$env:DJANGO_SETTINGS_MODULE = 'config.settings.test'
$env:DJANGO_TEST_DB_NAME = 'sinadia_pr05_test'
$env:DJANGO_TEST_DB_USER = 'sinadia_test'
$env:DJANGO_TEST_DB_PASSWORD = 'test-pass'
$env:DJANGO_TEST_DB_HOST = '127.0.0.1'
$env:DJANGO_TEST_DB_PORT = '55446'
backend\.venv\Scripts\python.exe backend\manage.py check
backend\.venv\Scripts\python.exe backend\manage.py makemigrations --check --dry-run
backend\.venv\Scripts\python.exe backend\manage.py test -v 2
```

### Frontend (Clean-Room Order Matching `.github/workflows/pages.yml`)
Executed while `admin-panel/node_modules` did not exist (`ADMIN_NODE_MODULES_BEFORE=False`):
```powershell
npm ci
npm run typecheck
npm test
npm run build:pages
npm run check:build -- dist /cafe-menu-events/
npm ci --prefix admin-panel
npm run build --prefix admin-panel
$env:VITE_ADMIN_API_BASE_URL = '/api/v1'; npm run build --prefix admin-panel
```

---

## 8. Actual Test Results and Counts

| Check / Suite | Exit Code | Result | Evidence |
|---|---|---|---|
| `manage.py check` (`config.settings.test`) | `0` | `System check identified no issues (0 silenced).` | `docs/verification/pr05/django-pg18-tests.log` |
| `manage.py makemigrations --check --dry-run` | `0` | `No changes detected` | `docs/verification/pr05/django-pg18-tests.log` |
| `manage.py test -v 2` (PostgreSQL 18.6) | `0` | **`147 / 147` passed** in `90.994s` (`0` failed, `0` skipped — 15 new PR05 tests + all 132 existing PR01–PR04 tests including 11 PG18 concurrency tests) | `docs/verification/pr05/django-pg18-tests.log` |
| `npm run typecheck` (`tsc --noEmit`) | `0` | Clean (`0` errors) | Clean-room run (`ADMIN_NODE_MODULES_BEFORE=False`) |
| `npm test` (`vitest run --configLoader runner`) | `0` | **`11 / 11` files, `59 / 59` tests passed** (`4.50s` — 7 new PR05 tests + all 52 existing tests) | Clean-room run (`ADMIN_NODE_MODULES_BEFORE=False`) |
| `npm run build:pages` | `0` | Built `dist/` for `/cafe-menu-events/` (`2.18s`) | Verified |
| `npm run check:build -- dist /cafe-menu-events/` | `0` | Verified 5 routes + 3 nested aliases, 75 unique media assets, 109 file references | Verified |
| `npm run build --prefix admin-panel` (Mode A) | `0` | Built `admin-panel/dist/` (`1.53s`) | Verified |
| `VITE_ADMIN_API_BASE_URL=/api/v1 npm run build --prefix admin-panel` (Mode B) | `0` | Built `admin-panel/dist/` (`1.22s`) | Verified |
| `git diff --check` | `0` | Clean (zero whitespace/conflict issues) | Verified |

---

## 9. Real Browser QA Scenarios and Results

Executed in two single-origin Chromium passes against the isolated live stack (PostgreSQL 18.6 `:55446`, Django `:8005`, Admin Mode B `:5175`, Admin Mode A `:5176`, Public Website Mode A `:4175`), verified independently via `BROWSER_HOST_FACTS`, Django server logs, `.tmp-pr05-qa-media/` disk inspection, and PostgreSQL 18 queries:

| Scenario | Description | Result | Observed Evidence |
|---|---|---|---|
| 1–2 | Open Mode B admin & staff login (`qa_staff`) | **PASS** | `GET /api/v1/auth/csrf/` `200`, `POST /api/v1/auth/login/` `200`, live catalog loaded from PG18 |
| 3–9 | Upload valid JPEG (`valid-coffee.jpg` with EXIF) on Menu Item #1 (`اسپرسو`), preview, save, full reload | **PASS** | `POST /api/v1/manage/media/upload/` `201` -> `/media/uploads/2026/12/c213570c798744f789557a1af585dfa0.jpg` (`480x360`, `10579` B); `PATCH /api/v1/manage/menu-items/1/` `200`; persisted after `page.reload()` (`GET /media/...` `304`); disk verification confirmed **`EXIF_TAGS=0`, `HAS_EXIF_MARKER=False`** |
| 10a | Upload valid PNG (`valid-event.png` RGBA) on Event #1 (`نمایشنامه خوانی`), save, reload | **PASS** | `POST /api/v1/manage/media/upload/` `201` -> `/media/uploads/2026/12/e6cb85faca144e1ebb011ff09eb23243.png` (`480x320`, RGBA, `1676` B); `PATCH /api/v1/manage/events/1/` `200`; persisted in DB & post-reload (`304`) |
| 10b | Upload valid WebP (`valid-gallery.webp`) on Gallery Collection #1 (`گردنبند`), save, reload | **PASS** | `POST /api/v1/manage/media/upload/` `201` -> `/media/uploads/2026/12/5f289bbae6384f3690f59a36f299fd4e.webp` (`480x480`, `4450` B); `PATCH /api/v1/manage/gallery-collections/1/` `200`; DB stored URL + `image_width=480, image_height=480`; persisted post-reload (`304`) |
| 11 | Select oversized file (`oversized-over2mb.jpg`, `2,147,156` B) | **PASS** | Rejected with alert `حجم تصویر بیش از ۲ مگابایت مجاز است.`; saved image preview untouched; server-side `413` independently verified in `test_rejects_oversized_files_server_side_with_413` |
| 12–13 | Select unsupported (`unsupported.svg`) and spoofed (`spoofed-svg.jpg`) files | **PASS** | `unsupported.svg` rejected client-side; `spoofed-svg.jpg` sent to Django -> **`HTTP 400`**, UI rendered `فایل انتخاب‌شده یک تصویر معتبر JPG، PNG یا WebP نیست.`, saved image preserved; total stored files on disk remained exactly `3` (zero orphans) |
| 14 | Admin Panel Mode A offline & `FileReader` (`http://127.0.0.1:5176`) | **PASS** | No login screen; `modea-demo.jpg` produced `data:image/jpeg;base64,...` local preview and in-memory save with **`0` `/api/` requests** |
| 15 | Public Website regression (`http://127.0.0.1:4175/cafe-menu-events/`) | **PASS** | Home, Menu (`۱۹۰ تومان` preserved, 60/60 images intact), Events (all 4 unconfirmed legacy `program-*` events hidden per D04), Shop (collections intact), and `375x812` mobile Menu (`360px` width <= `376px`) rendered with `0` `/api/` requests |
| Responsive | Mode B RecordEditor across `375px`, `768px`, `1024px`, `1440px` | **PASS** | Zero page horizontal overflow (`375.2px` subpixel at `375`, exact `768`/`1024`/`1440`); modal preview, upload/remove controls, and scrollable form actions accessible at all four breakpoints |

*Browser tool limitation noted transparently*: The built-in `webview_browser` sandbox does not expose `page.evaluate`, so direct in-page JS injection to bypass frontend size checks (`413`) and raw `scrollWidth` queries were not executed via `page.evaluate`. Server-side `413` enforcement (`2 MiB + 1 B` and `3 MiB`) is fully verified in `test_media_upload.py`, and responsive bounds were verified via Playwright `boundingBox()` checks plus visual inspection of all captured screenshots.

---

## 10. Browser Console & Network Diagnostics

- **Pass 1 (`http://127.0.0.1:5175` — Admin Mode B)**:
  - Console errors / uncaught page errors: **`0`**.
  - Unexpected failed network requests: **`0`**.
  - Non-2xx responses observed (all expected): initial unauthenticated `GET /api/v1/auth/me/` (`403`) before login, and Scenario 12 `POST /api/v1/manage/media/upload/` for `spoofed-svg.jpg` (`400`, verified in Django access log).
- **Pass 2 (`http://127.0.0.1:5176` Admin Mode A & `http://127.0.0.1:4175` Public Site)**:
  - Console errors / uncaught page errors: **`0`**.
  - Failed network requests: **`0`**.
  - Requests to `/api/`: **`0`** (corroborated by zero Django hits during Pass 2 window).

---

## 11. Screenshot Evidence Paths

All 14 curated screenshots are stored under `docs/verification/pr05/screenshots/`:
1. `docs/verification/pr05/screenshots/pr05-modeb-before-upload.png`
2. `docs/verification/pr05/screenshots/pr05-modeb-after-jpeg-upload.png`
3. `docs/verification/pr05/screenshots/pr05-modeb-menu-reloaded.png`
4. `docs/verification/pr05/screenshots/pr05-modeb-gallery-webp-reloaded.png`
5. `docs/verification/pr05/screenshots/pr05-modeb-error-state.png`
6. `docs/verification/pr05/screenshots/pr05-modeb-375px.png`
7. `docs/verification/pr05/screenshots/pr05-modeb-768px.png`
8. `docs/verification/pr05/screenshots/pr05-modeb-1024px.png`
9. `docs/verification/pr05/screenshots/pr05-modeb-1440px.png`
10. `docs/verification/pr05/screenshots/pr05-modea-filereader.png`
11. `docs/verification/pr05/screenshots/pr05-public-home-1440px.png`
12. `docs/verification/pr05/screenshots/pr05-public-menu-1440px.png`
13. `docs/verification/pr05/screenshots/pr05-public-menu-375px.png`
14. `docs/verification/pr05/screenshots/pr05-public-shop-1440px.png`

---

## 12. Public Site Regression Findings

- Zero files changed under `src/`, `public/`, `backend/apps/catalog/views.py`, or `backend/apps/catalog/serializers.py`.
- All 32+ public frontend Vitest tests (`styling`, `routes`, `content`, `legacy-parity`, `reservation`, `shop-navigation`, `events`, `navigation`, `playback`, `api-integration`) and `npm run check:build -- dist /cafe-menu-events/` passed unchanged.
- Live visual inspection of `pr05-public-menu-1440px.png`, `pr05-public-home-1440px.png`, `pr05-public-shop-1440px.png`, and `pr05-public-menu-375px.png` confirmed zero design/typography/color/layout drift, intact `۱۹۰ تومان` price formatting (`D01`), and hidden unconfirmed legacy `program-*` events (`D04`).

---

## 13. Known Limitations

- **Unreferenced uploads (deferred cleanup job)**: Because `POST /api/v1/manage/media/upload/` uploads prior to record save (stateless design with zero schema changes), if a staff user uploads an image and then clicks "Cancel" without saving the record, that sanitized file remains in `MEDIA_ROOT/uploads/YYYY/MM/` until a future garbage-collection command/policy (`D10` media retention) is defined in PR06+. Failed validations and storage write errors leave zero orphan files.
- **Process-local throttle cache**: `CACHES["default"]` remains `LocMemCache` (carried forward from PR04; shared Redis cache is deferred to production infrastructure PR06 `D03`/`D10`).
- **Production static media serving**: `backend/config/urls.py` serves `/media/` only when `DEBUG=True`. Production deployments must configure the same-origin reverse proxy (e.g., Nginx `location /media/`) to serve `MEDIA_ROOT` with `X-Content-Type-Options: nosniff`, `client_max_body_size 3m`, and no script execution.
- **No automated backend CI workflow yet**: `.github/workflows/pages.yml` tests frontend/Pages only; PostgreSQL backend CI remains planned for PR06.

---

## 14. Remaining Risks

- **Multi-worker throttling**: Under multi-process Gunicorn/Uvicorn in production, `LocMemCache` enforces upload rate limits per worker rather than cluster-wide until Redis is configured (`D03`/`D10`).
- **Reverse-proxy body limits**: Without a reverse-proxy `client_max_body_size` cap in production, Django's `CsrfViewMiddleware` parses multipart requests before the view checks `CONTENT_LENGTH` (spilling >2 MiB bodies transiently to OS temp files before returning `413`). Configuring `client_max_body_size` at the reverse proxy (PR06) mitigates large-body bandwidth/temp-disk pressure at the edge.
- **Disk growth**: Without periodic retention pruning of abandoned pre-save uploads (`D10`), `MEDIA_ROOT` grows monotonically if staff repeatedly upload and discard images.

---

## 15. Final Acceptance Checklist

- [x] Secure staff-only `POST /api/v1/manage/media/upload/` implemented with `IsStaffUser`, session auth, CSRF protection, and user+IP throttling.
- [x] Server-side `2 MB` size limit (`413`) and Pillow decoding/re-encoding (`Pillow==13.0.0`) enforced regardless of frontend validation.
- [x] Valid JPEG, PNG, and WebP uploads succeed, strip EXIF/metadata, and store decodable UUID-named files via Django `default_storage`.
- [x] SVG, HTML, executables, polyglots, animated WebP, corrupt, truncated, empty, missing, oversized, excessive-dimension, decompression-bomb, path-traversal, and malformed multipart requests rejected cleanly with zero orphan files.
- [x] Admin Panel Mode B uploads real images with progress, duplicate-submit protection, clear error display, retry, preview, save, and reload persistence.
- [x] Admin Panel Mode A preserves `FileReader` offline behavior with zero backend API calls.
- [x] Public website (`src/`, `public/`) and `/api/v1/public/*` contracts remain 100% unchanged and verified.
- [x] Full PostgreSQL 18 Django test suite passes (`147/147`).
- [x] Clean-room frontend verification passes (`tsc --noEmit`, `59/59` Vitest tests, Pages build + check, Admin Mode A & Mode B builds).
- [x] Real Chromium browser QA executed across Mode B, Mode A, Public Website, and `375px`/`768px`/`1024px`/`1440px` viewports with screenshot evidence and zero unexplained console/network errors.
- [x] On branch `ali_05_media_upload_pipeline` from `3a8f73071ffc25b36e3604969dc472fc04a54e70`; zero commits, zero staging, zero push, zero PR/merge, `main` untouched.
