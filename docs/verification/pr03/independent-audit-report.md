# PR03 — Independent Engineering Audit & Readiness Verification Report

**Project:** Sinadia Art Gallery — Cafe Menu & Events (`MahanMzi-git/cafe-menu-events`)
**Audit Date:** 2026-12-13 (Asia/Tehran)
**Worktree:** `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr03`
**Branch:** `ali_03_public_api_and_frontend_integration`
**Base Commit (`origin/main`):** `fc228ca41322b1b4f39a4cea92fbe7d1c76c9f8d`
**Audit Mode:** Strictly read-only code review + isolated verification runs (zero modifications to implementation, migrations, styles, assets, or Git history)

---

## Section 1 — Executive Summary

- **Overall PR03 Readiness:** `NOT READY — FIXES REQUIRED`
- **Verified Areas Passing:** 29 core checks passed (public read-only API security, 405 method enforcement, D01 price storage `190000` vs UI `۱۹۰ تومان`, D03/D04 legacy event hiding, D06 `GalleryItem` exclusion, Jalali parsing/formatting/leap-year/Tehran timezone, Mode A zero-API static fallback, Mode B live Django+PostgreSQL 18.6 integration, TypeScript strict check, 93/93 Django PostgreSQL tests, 38/38 Vitest tests, root/Pages/admin-panel builds, and 24/24 Playwright viewport checks across Desktop/Tablet/Mobile).
- **Failures / Defects Found:** 3 `MEDIUM` defects (`BE-01`, `BE-02`, `FE-01`) and 6 `LOW` defects (`BE-03`, `BE-04`, `FE-02`, `FE-03`, `FE-04`, `FE-05`). Zero `CRITICAL` or `HIGH` defects.
- **Warnings / Environment Issues:** 1 environment line-ending mismatch (`export_legacy_content.mjs --check` fails on Windows CRLF checkout of `legacy_content_v1.json`) and 1 pre-existing baseline issue (`ShopPage` Escape-key navigation on Desktop/Tablet, unchanged).
- **Unresolved Owner Questions Blocking PR03:** 0 (all open business decisions — 4 legacy event dates, single-occurrence restore, retired revision edits, `stopped_after` shortening, D06 gallery items, D05 reservation intake — belong to later phases or remain safely preserved/hidden).

---

## Section 2 — Git Integrity

- **Repository Root:** `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr03`
- **Current Branch:** `ali_03_public_api_and_frontend_integration`
- **Current HEAD:** `fc228ca41322b1b4f39a4cea92fbe7d1c76c9f8d` (no commits created, nothing staged, nothing pushed)
- **Expected Base (`origin/main`):** `fc228ca41322b1b4f39a4cea92fbe7d1c76c9f8d` (`git merge-base --is-ancestor` exit code `0`)
- **`git diff --check`:** Exit code `0` (zero whitespace errors)
- **Other Worktrees Preserved:** `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events` (`d69681e [main]`) untouched.

### Exact Changed-File Inventory

**Modified Tracked Files (14):**
1. `backend/apps/catalog/calendar.py` (+45)
2. `backend/config/urls.py` (+1)
3. `src/components/Reservation.tsx` (+15/-5)
4. `src/components/RouteScroll.tsx` (+3/-1)
5. `src/components/SiteChrome.tsx` (+31/-12)
6. `src/env.d.ts` (+8)
7. `src/lib/assets.ts` (+22/-3)
8. `src/main.tsx` (+5/-2)
9. `src/pages/EventsPage.tsx` (+35/-12)
10. `src/pages/HomePage.tsx` (+31/-12)
11. `src/pages/MenuPage.tsx` (+39/-26)
12. `src/pages/ShopPage.tsx` (+15/-9)
13. `src/types/domain.ts` (+8/-2)
14. `vite.config.ts` (+8)

**Untracked Source & Test Files (9):**
1. `backend/apps/catalog/serializers.py`
2. `backend/apps/catalog/views.py`
3. `backend/apps/catalog/urls.py`
4. `backend/apps/catalog/tests/test_public_api.py`
5. `src/components/ApiStateNotice.tsx`
6. `src/lib/api.ts`
7. `src/lib/catalog.tsx`
8. `src/lib/price.ts`
9. `tests/api-integration.test.tsx`

**Untracked Verification Artifacts:** `docs/verification/pr03/*` (logs, Playwright JSON/PNG evidence, implementation report, and this audit report).

**Unexpected Modifications:** None. `src/styles.css`, `src/styles/restoration.css`, `public/assets/`, `src/assets/`, `admin-panel/`, `cafe-menu-events-main/`, `package.json`, `package-lock.json`, `backend/apps/catalog/migrations/`, and `docs/verification/pr02/` have zero modifications.

---

## Section 3 — Backend Findings

### `BE-01` — Off-by-one inclusive query window in `GET /api/v1/public/events/`
- **Severity:** `MEDIUM`
- **File & Lines:** `backend/apps/catalog/views.py:92` (interacting with `backend/apps/catalog/recurrence.py:40, 47, 62`)
- **Actual Behavior:** `_parse_event_query_window()` calculates `ends_on = starts_on + timedelta(days=days)`. Because `_dates_for_schedule()` uses inclusive comparisons (`starts_on <= d <= ends_on`), requesting `days=1` returns 2 calendar days, `days=90` returns 91 calendar days, and `days=366` returns 367 calendar days.
- **Expected Behavior:** Requesting `days=N` should span exactly `N` inclusive calendar days (`starts_on` through `starts_on + timedelta(days=N - 1)`), so `days=1` covers only `starts_on`, `days=90` covers 90 days, and `days=366` covers 366 days.
- **Reproducible Evidence:** Isolated Python probe output:
  - `days=1: starts_on=2026-12-13, ends_on=2026-12-14, inclusive_calendar_days=2 (expected=1)`
  - `days=90: starts_on=2026-12-13, ends_on=2027-03-13, inclusive_calendar_days=91 (expected=90)`
  - `days=366: starts_on=2026-12-13, ends_on=2027-12-14, inclusive_calendar_days=367 (expected=366)`
- **Impact:** Events falling on day `N + 1` leak into a `days=N` query window; `days=1` returns two days instead of a single day.
- **Recommended Minimal Fix:** Change line 92 to `ends_on = starts_on + timedelta(days=days - 1)` and add exact boundary assertions in `test_public_api.py` for `days=1`, `days=90`, and `days=366`.

### `BE-02` — N+1 SQL query pattern on `GET /api/v1/public/events/`
- **Severity:** `MEDIUM`
- **File & Lines:** `backend/apps/catalog/views.py:105-115` (calling `backend/apps/catalog/recurrence.py:137-141`)
- **Actual Behavior:** `PublicEventsAPIView.get()` prefetches `schedules` (`EventSeries.objects.public().prefetch_related("schedules")`), then invokes `enumerate_occurrences(series, starts_on, ends_on)` inside a loop over all published series. Inside `enumerate_occurrences()`, `series.schedules.filter(is_retired=False)...` and `series.occurrence_exceptions.filter(...)` bypass Django's prefetch cache and execute 2 fresh SQL queries per published series (`2N + 3` queries total).
- **Expected Behavior:** Query count should remain bounded (`O(1)`) or avoid redundant prefetching, and `test_public_api.py` should verify query count on `/events/` just as it does on `/menu/` (3), `/gallery/` (1), and `/site/` (2).
- **Reproducible Evidence:** Code path inspection of `views.py:105-115` and `recurrence.py:137-141`; `test_public_api.py` has `assertNumQueries` for `/menu/`, `/gallery/`, `/site/` only.
- **Impact:** As the number of published event series grows, `/api/v1/public/events/` scales linearly in DB round-trips (`2N + 3`).
- **Recommended Minimal Fix:** Either pass pre-fetched non-retired schedules and bounded exceptions into an internal read helper (without changing `enumerate_occurrences` semantics) or pre-load schedules/exceptions in 2 bulk queries in `PublicEventsAPIView`, and add `assertNumQueries` to `test_public_api.py`.

### `BE-03` — Permissive phone and Instagram URL normalization in `PublicSiteSettingsSerializer`
- **Severity:** `LOW`
- **File & Lines:** `backend/apps/catalog/serializers.py:19-35`
- **Actual Behavior:**
  - `format_phone_href("+++")` returns `"tel:+++"` (zero digits); `"0915+8585443"` retains the interior `+` (`"tel:0915+8585443"`).
  - `format_instagram_url("https://www.instagram.com/sinadia_artgallery/")` returns `"https://www.instagram.com/https://www.instagram.com/sinadia_artgallery//"`; `"bad/path?x=1"` and `"javascript:alert(1)"` produce malformed Instagram URLs instead of returning `""`.
- **Expected Behavior:** Only valid numeric phone numbers (with optional single leading `+`) should produce `tel:` links; only valid Instagram usernames (`^[A-Za-z0-9._]{1,30}$`, matching `admin-panel/src/pages/Settings.jsx:19`) should produce `https://www.instagram.com/<handle>/`, returning `""` otherwise.
- **Reproducible Evidence:** Isolated Python probe confirmed all outputs verbatim.
- **Impact:** Malformed admin settings could produce broken or invalid links in the public footer/shop page.
- **Recommended Minimal Fix:** Validate `phone` digits (strip interior `+`, require at least 7 digits) and validate `cleaned` Instagram handle against `^[A-Za-z0-9._]{1,30}$` before formatting; add unit tests in `test_public_api.py`.

### `BE-04` — Uncaught `ValidationError` from `enumerate_occurrences` in `PublicEventsAPIView`
- **Severity:** `LOW`
- **File & Lines:** `backend/apps/catalog/views.py:114`
- **Actual Behavior:** If corrupted DB state ever causes overlapping schedule revisions on a published series, `enumerate_occurrences()` raises `django.core.exceptions.ValidationError`, which is not caught by `PublicEventsAPIView` and would return an unhandled HTTP `500`.
- **Expected Behavior:** Existing recurrence validation should stay intact, and if an unexpected data integrity error occurs, it should fail safely or be logged cleanly without leaking internals.
- **Reproducible Evidence:** Code inspection of `views.py:114` and `recurrence.py:149`.
- **Impact:** Low probability (prevented by normal edit flows), but would take down the entire `/public/events/` response if one series had corrupt revisions.
- **Recommended Minimal Fix:** Document or guard with explicit logging/handling in PR04 admin validation; no business-rule change needed.

### Verified Passing Backend Areas
- **Security & Permissions:** `PublicReadOnlyAPIView` sets `permission_classes = [AllowAny]` and `http_method_names = ["get", "head", "options"]`. Global DRF `DEFAULT_PERMISSION_CLASSES` remains `["rest_framework.permissions.IsAuthenticated"]`. All 4 endpoints reject `POST/PUT/PATCH/DELETE` with HTTP `405`.
- **Menu & D01 Price Integrity:** `price_toman` is returned as exact integer `190000`; `is_available=False` items are excluded from both `items` and `favorites`; 3 SQL queries total.
- **Jalali Calendar & Timezone (`calendar.py`):** Verified Persian digits, Arabic digits, `/` and `-` separators, Jalali leap year (`1403-12-30` -> `2025-03-20`), non-leap rejection (`1404-12-30`), invalid month/day rejection, all 7 Persian weekday labels, and `Asia/Tehran` (`+03:30`) wall-time offset.
- **Gallery (D06):** `PublicGalleryAPIView` runs 1 SQL query on `GalleryCollection.objects.filter(status="published")`, preserves `category`, `position` (focal position), `sort_order` (ordering position), `width`, `height`, and never exposes `GalleryItem`.
- **Legacy Events (D03/D04):** All 4 `program-*` series remain `hidden`/`unconfirmed` and are completely excluded from `/api/v1/public/events/`.

---

## Section 4 — Frontend Findings

### `FE-01` — `ShopPage` lacks Mode B error/retry UI for `/api/v1/public/site/` and renders empty `href=""` links
- **Severity:** `MEDIUM`
- **File & Lines:** `src/pages/ShopPage.tsx:29-33, 87, 98, 137, 149`
- **Actual Behavior:** When `VITE_API_BASE_URL` is configured (Mode B) and `GET /api/v1/public/site/` fails (`site.status === 'error'`), `galleryAddress`, `instagramUrl`, `phoneHref`, `phoneLabel`, and `galleryStory` all evaluate to `""`. Unlike `SiteChrome.tsx` `Footer` (which displays `role="alert"` + retry button), `ShopPage.tsx` renders `<a href="">گالری سینادیا</a>`, `<a href="">دیدن مدل‌ها در اینستاگرام ←</a>`, `<a href="">تماس با خانه</a>`, `<a href="">گفت‌وگو با گالری</a>`, and `<a href=""></a>` with no error alert or retry button.
- **Expected Behavior:** In Mode B, if `/site/` fails on `ShopPage`, empty `href=""` anchors should not be rendered and an explicit error + retry control should be shown in the contact/footer area (matching `SiteChrome.tsx`).
- **Reproducible Evidence:** Direct code inspection of `ShopPage.tsx:29-33, 87, 98, 137, 149` vs `SiteChrome.tsx:148-156`.
- **Impact:** Broken self-reloading links and no recovery option for site contact details on `/shop.html` if `/api/v1/public/site/` fails.
- **Recommended Minimal Fix:** Conditionally render phone/Instagram links only when `phoneHref`/`instagramUrl` are non-empty, and display the same concise `role="alert"` + `تلاش مجدد` control in `shop-footer` when `site.status === 'error'`.

### `FE-02` — `Reservation` has no explicit error/retry notice if `/site/` fails in Mode B
- **Severity:** `LOW`
- **File & Lines:** `src/components/Reservation.tsx:8-14, 77-79`
- **Actual Behavior:** If `GET /api/v1/public/site/` fails in Mode B, `phoneLabel` and `reservationHelpText` become `""` and disappear without alerting the user or offering a retry button, even though the reservation workflow relies on calling the cafe.
- **Expected Behavior:** Show a minimal `role="alert"` + `تلاش مجدد` notice when `site.status === 'error'` in Mode B.
- **Reproducible Evidence:** Code inspection of `Reservation.tsx:10-14, 77`.
- **Impact:** User cannot see the cafe phone number or retry fetching contact details in `#reserve` if `/site/` fails.
- **Recommended Minimal Fix:** Render a minimal inline retry notice inside the left column of `#reserve` when `site.status === 'error'`.

### `FE-03` — `CatalogProvider` eagerly fetches all 4 endpoints on initial page load in Mode B
- **Severity:** `LOW`
- **File & Lines:** `src/lib/catalog.tsx:235-238`
- **Actual Behavior:** On mount in Mode B, `CatalogProvider` unconditionally fetches `menu`, `events`, `gallery`, and `site` regardless of the current route (confirmed in Playwright: `apiCalls: 4` on every route including `/shop.html` and `/menu.html`).
- **Expected Behavior:** Ideally, `gallery` is only needed on `/shop.html`, and `menu`/`events` are only needed on cafe pages (or fetched lazily on demand).
- **Reproducible Evidence:** `docs/verification/pr03/playwright/playwright-api-results.json` shows `apiCalls: 4` on every route.
- **Impact:** 1–2 extra small GET requests on initial page load (cached afterward across SPA transitions; no duplicate calls).
- **Recommended Minimal Fix:** Optional future optimization or lazy resource trigger per page; acceptable as-is if simplicity is preferred, or easily optimized with `ensureResource(name)`.

### `FE-04` — Event category tab order differs between Mode A and Mode B
- **Severity:** `LOW`
- **File & Lines:** `src/pages/EventsPage.tsx:10-15, 71-75` and `src/lib/catalog.tsx:90-96` vs `backend/apps/catalog/fixtures/legacy_content_v1.json`
- **Actual Behavior:** Mode A (`STATIC_EVENTS_PAYLOAD` / `defaultCategories`) orders event category tabs as `all, kids, arts, music`. Imported DB `EventCategory` records order them as `arts (0), music (1), kids (2)`, so Mode B renders `all, arts, music, kids`.
- **Expected Behavior:** Mode A and Mode B should present the same deterministic tab order (either aligning Mode A to DB `position` or keeping `kids, arts, music` consistent).
- **Reproducible Evidence:** `EventsPage.tsx:10-15` (`kids, arts, music`) vs `test_public_api.py` / `legacy_content_v1.json` (`arts, music, kids`).
- **Impact:** Minor tab-order shift when toggling between Mode A and Mode B.
- **Recommended Minimal Fix:** Confirm desired order with owner or keep `EventsPage` consistent with `EventCategory.position`.

### `FE-05` — Gaps in automated frontend integration test coverage
- **Severity:** `LOW`
- **File & Lines:** `tests/api-integration.test.tsx`
- **Actual Behavior:** Current tests cover `MenuPage` (Mode A + Mode B error/retry), `ShopPage` (Mode B happy path), `EventsPage` (Mode B empty), `formatMenuCardPrice`, `assetUrl`, and `api.ts`. They do not yet test Mode B `HomePage` (featured tabs + events + story), `Reservation` async `?event=<id>` preselection after API resolution, `RouteScroll` async hash scrolling, or `ShopPage` `/site/` error handling.
- **Expected Behavior:** Add targeted Vitest cases covering those remaining Mode B paths.
- **Impact:** Lower confidence on async edge cases if refactored later.
- **Recommended Minimal Fix:** Add 3–4 focused test cases in `tests/api-integration.test.tsx`.

---

## Section 5 — Test Results

All checks below were executed directly on `cafe-menu-events-pr03` (`HEAD = fc228ca41322b1b4f39a4cea92fbe7d1c76c9f8d`):

| Check | Exact Command | Exit Code | Status | Key Output & Environment |
|---|---|---|---|---|
| Django system check | `.\.venv\Scripts\python.exe manage.py check` (`config.settings.test`, PG 18.6) | `0` | **PASS** | `System check identified no issues (0 silenced).` |
| Django migration consistency | `.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run` | `0` | **PASS** | `No changes detected` |
| Django PostgreSQL test suite | `.\.venv\Scripts\python.exe manage.py test apps.health apps.catalog --noinput --verbosity 2` | `0` | **PASS** | `Ran 93 tests in 11.985s — OK` on PostgreSQL 18.6 |
| Isolated backend edge-case probes | Python probe on `_parse_event_query_window`, `calendar.py`, `serializers.py` | `0` | **FINDINGS** | Reproduced `BE-01` (off-by-one days+1) and `BE-03` (phone/Instagram edge inputs); all Jalali/timezone checks passed |
| TypeScript check | `npm.cmd run typecheck` (`tsc --noEmit`) | `0` | **PASS** | Zero errors (`strict: true`) |
| Frontend Vitest suite | `npm.cmd test` (`vitest run --configLoader runner`) | `0` | **PASS** | `Test Files 10 passed (10)`, `Tests 38 passed (38)` |
| Standard production build | `npm.cmd run build` | `0` | **PASS** | Built in `2.18s`, `63 modules` |
| Root build validation | `npm.cmd run check:build -- dist /` | `0` | **PASS** | `5 routes + 3 nested aliases, 75 unique source media assets, 109 file references` |
| GitHub Pages production build | `npm.cmd run build:pages` | `0` | **PASS** | Built in `2.12s` (`--base=/cafe-menu-events/`) |
| Pages build validation | `npm.cmd run check:build -- dist /cafe-menu-events/` | `0` | **PASS** | `5 routes + 3 nested aliases, 75 unique source media assets, 109 file references` |
| Admin panel build compatibility | `npm.cmd run build --prefix admin-panel` | `0` | **PASS** | Built in `1.27s`, zero tracked `admin-panel/` files modified |
| Legacy source parity | `node backend/scripts/check_legacy_source_parity.mjs` | `0` | **PASS** | `status: "PASS"`, `mismatches: []` |
| Legacy export check | `node backend/scripts/export_legacy_content.mjs --check` | `1` | **FAIL (ENV)** | `Legacy snapshot differs...` due to Windows `core.autocrlf=true` checking out `legacy_content_v1.json` with CRLF (`hasCRLF: true`) while script compares against LF |
| Playwright Mode B (Live Django + PG 18.6) | Edge 159 via `playwright-core 1.66.0` on Desktop/Tablet/Mobile × 4 routes | `0` | **PASS** | `12/12 PASS`, `apiCalls: 4` (`200`), `overflow: false`, `brokenImages: 0`, `۱۹۰ تومان` verified, 4 legacy events hidden |
| Playwright Mode A (Static / Pages) | Edge 159 via `playwright-core 1.66.0` on Desktop/Tablet/Mobile × 4 routes | `0` | **PASS** | `12/12 PASS`, `apiCalls: 0`, `overflow: false`, `brokenImages: 0` |

---

## Section 6 — Regression Analysis

- **New PR03 Regressions / Defects:**
  - `BE-01`: Off-by-one inclusive query window (`days=N` returns `N + 1` days).
  - `BE-02`: N+1 SQL queries in `PublicEventsAPIView` (`2N + 3` queries).
  - `FE-01`: Missing `/site/` error handling and empty `href=""` links on `ShopPage` in Mode B.
  - `BE-03`, `BE-04`, `FE-02`, `FE-03`, `FE-04`, `FE-05` (`LOW`).
- **Pre-Existing Baseline Issues (Not PR03 Regressions):**
  - `ShopPage` Escape-key navigation after gallery search scroll/focus on Desktop (`1440×900`) and Tablet (`768×1024`): reproduced unchanged (`shopEscapeClosed=false` on Desktop/Tablet, `true` on Mobile), matching PR02 baseline `docs/verification/pr02/2026-12-12/playwright-run.log`.
- **Environment-Related Failures:**
  - `node backend/scripts/export_legacy_content.mjs --check` (exit code `1`): caused by Windows CRLF checkout of `legacy_content_v1.json`, not a content change (confirmed by `test_actual_snapshot_validates_and_source_digests_match` passing in Django).
- **Unverified Behavior:**
  - Live cross-origin production deployment topology (deferred to `D03` / PR05; PR03 verified same-origin `/api/v1` proxy + Mode A static Pages build).

---

## Section 7 — Owner Decisions

No new owner business decisions are required to fix the identified PR03 defects (`BE-01`, `BE-02`, `FE-01`, `BE-03`).

Previously open owner decisions (`program-*` exact Jalali dates, single-occurrence restore policy, retired-revision edit policy, `stopped_after` shortening policy, `D06` gallery child exposure, `D05` reservation intake, `D03`/`D04`/`D07`/`D10` hosting/auth/retention/backup) remain properly deferred outside PR03.

---

## Section 8 — Final Readiness Decision

`NOT READY — FIXES REQUIRED`

**Evidence-Based Justification:**
While PR03's architecture, security boundaries, D01 price handling, D03/D04 legacy hiding, D06 gallery protection, design preservation, and automated test suites are solid (zero `CRITICAL` or `HIGH` issues), this independent audit reproducibly identified **3 `MEDIUM` defects** (`BE-01` off-by-one event query window returning `days + 1` calendar days, `BE-02` N+1 SQL queries in `/api/v1/public/events/`, and `FE-01` missing `/site/` error handling with broken empty `href=""` links on `ShopPage` in Mode B) plus low-severity sanitizer hardening (`BE-03`) and missing edge-case tests (`FE-05`). Fixing these targeted items is low-risk and small in scope, and should be completed and re-verified before committing PR03.
