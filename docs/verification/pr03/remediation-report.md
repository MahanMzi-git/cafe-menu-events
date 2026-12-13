# PR03 — Targeted Defect Remediation & Regression Verification Report

**Project:** Sinadia Art Gallery — Cafe Menu & Events (`MahanMzi-git/cafe-menu-events`)
**Date:** 2026-12-13 (Asia/Tehran)
**Worktree:** `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr03`
**Branch:** `ali_03_public_api_and_frontend_integration`
**Base Commit (`origin/main`):** `fc228ca41322b1b4f39a4cea92fbe7d1c76c9f8d`
**Reference Audit:** `docs/verification/pr03/independent-audit-report.md` (preserved unchanged)

---

## 1. Finding-by-Finding Remediation Matrix

| Finding ID | Original Severity | Disposition | Changed Files & Lines | Technical Explanation |
|---|---|---|---|---|
| **BE-01** | `MEDIUM` | **FIXED** | `backend/apps/catalog/views.py:92` | Changed `ends_on = starts_on + timedelta(days=days)` to `starts_on + timedelta(days=days - 1)` so inclusive recurrence window evaluation (`starts_on <= d <= ends_on`) spans exactly `1` day for `days=1`, `90` days for `days=90`, and `366` days for `days=366`. |
| **BE-02** | `MEDIUM` | **FIXED** | `backend/apps/catalog/recurrence.py:121-150`, `backend/apps/catalog/views.py:105-145` | Added optional `preloaded_schedules` and `preloaded_exceptions` keyword arguments to `enumerate_occurrences()` (preserving existing recurrence semantics and backward compatibility), and used targeted `Prefetch(..., to_attr=...)` in `PublicEventsAPIView` for non-retired schedules and window-bounded exceptions. Eliminated N+1 queries completely. |
| **BE-03** | `LOW` | **FIXED** | `backend/apps/catalog/serializers.py:20-43` | Tightened `format_phone_href()` (allows optional single leading `+`, rejects interior/repeated `+`, requires 7–15 digits, preserves Iranian & international formats) and `format_instagram_url()` (strictly validates `^[A-Za-z0-9._]{1,30}$`, matching `admin-panel/src/pages/Settings.jsx:19`, returning `""` for URLs, paths, query strings, or invalid handles). |
| **BE-04** | `LOW` | **FIXED** | `backend/apps/catalog/views.py:1-5, 130-145` | Guarded per-series `enumerate_occurrences()` calls against `ValidationError` from corrupted overlapping DB schedules, logging diagnostic context via `logging.getLogger(__name__).error(...)` and skipping only the corrupted series so valid public events remain available without leaking stack traces. |
| **FE-01** | `MEDIUM` | **FIXED** | `src/pages/ShopPage.tsx:87-102, 133-163` | Removed all empty `href=""` rendering by conditionally displaying contact/Instagram anchors only when URLs are non-empty, and added concise `role="alert"` + `تلاش مجدد` (`site.retry`) controls in `#gallery-visit` and `.shop-footer` when `site.status === 'error'` in Mode B (zero visual change in Mode A or when API succeeds). |
| **FE-02** | `LOW` | **FIXED** | `src/components/Reservation.tsx:77-81` | Added concise `role="alert"` + `تلاش مجدد` (`site.retry`) notice in `#reserve` when `site.status === 'error'` in Mode B, while keeping existing client-side reservation workflow and appearance unchanged when `site` is available. |
| **FE-03** | `LOW` | **ACCEPTED / DEFERRED** | *(none)* | Eager fetching of the 4 public slices in `CatalogProvider` on initial Mode B mount is retained intentionally as a non-blocking future optimization. |
| **FE-04** | `LOW` | **FIXED** | `src/pages/EventsPage.tsx:61-82` | Applied canonical Mode A ordering (`['kids', 'arts', 'music']`) in Mode B without altering DB `EventCategory.position`, sorting any additional future categories deterministically by `position` then `id`. |
| **FE-05** | `LOW` | **FIXED** | `tests/api-integration.test.tsx` | Added 5 deterministic Vitest integration tests covering Mode B `ShopPage` `/site/` error+retry, `Reservation` `/site/` error+retry + async `?event=` preselection, `HomePage` Mode B favorites/events/story, `EventsPage` Mode A/Mode B identical tab order, and `RouteScroll` async `#hash` scroll. |

---

## 2. Before vs. After SQL Query Counts (`BE-02` on PostgreSQL 18.6)

Measured on `GET /api/v1/public/events/?from=2026-12-15&days=30` with weekly recurring series containing both cancelled occurrences and overridden occurrences:

| Published Event Series | Before Fix (SQL Queries) | After Fix (SQL Queries) | Returned Uncancelled Occurrences (30 Inclusive Days) |
|---|---:|---:|---:|
| `1` series | `5` (`2*1 + 3`) | **`4`** | `3` |
| `5` series | `13` (`2*5 + 3`) | **`4`** | `15` |
| `10` series | `23` (`2*10 + 3`) | **`4`** | `30` |

Query count is now strictly `O(1)` (`4` SQL queries: `EventCategory`, `EventSeries.objects.public()`, active `EventSchedule` bulk prefetch, window-bounded `EventOccurrenceException` bulk prefetch), enforced by `assertNumQueries(4)` in `test_public_api.py`.

---

## 3. Regression Verification Results

### Backend (PostgreSQL 18.6)
| Command | Exit Code | Result |
|---|---:|---|
| `.\.venv\Scripts\python.exe manage.py check` (`config.settings.test`) | `0` | **PASS** — `System check identified no issues (0 silenced).` |
| `.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run` | `0` | **PASS** — `No changes detected` |
| `.\.venv\Scripts\python.exe manage.py test apps.health apps.catalog --noinput --verbosity 2` | `0` | **PASS** — **`97/97` tests OK** in `9.543s` (including new `BE-01`, `BE-02`, `BE-03`, `BE-04` tests) |

### Frontend & Builds
| Command | Exit Code | Result |
|---|---:|---|
| `npm.cmd run typecheck` | `0` | **PASS** (`tsc --noEmit`, `strict: true`) |
| `npm.cmd test` | `0` | **PASS** — **`10` files, `43/43` tests OK** (`11` tests in `tests/api-integration.test.tsx`) |
| `npm.cmd run build` | `0` | **PASS** (`63 modules`, `1.77s`) |
| `npm.cmd run check:build -- dist /` | `0` | **PASS** (`5 routes + 3 nested aliases, 75 unique source media assets, 109 file references`) |
| `npm.cmd run build:pages` | `0` | **PASS** (`--base=/cafe-menu-events/`, `1.97s`) |
| `npm.cmd run check:build -- dist /cafe-menu-events/` | `0` | **PASS** (`75 unique source media assets, 109 file references`) |
| `npm.cmd run build --prefix admin-panel` | `0` | **PASS** (`1.21s`, zero tracked files changed in `admin-panel/`) |

### Browser Verification (Playwright / Edge 159 — Desktop `1440×900`, Tablet `768×1024`, Mobile `375×812`)
- **Mode B (Live Django + PostgreSQL 18.6):** **`12/12` PASS** (`apiCalls: 4` HTTP `200` per route, `۱۹۰ تومان` verified on `coffee-0`, all 4 legacy `program-*` events hidden, `overflow: false`, `brokenImages: 0`, zero console/network errors).
- **Mode A (Static / GitHub Pages):** **`12/12` PASS** (`apiCalls: 0` on every route, `overflow: false`, `brokenImages: 0`).
- **Pre-existing Baseline Issue (`ShopPage Escape`):** Reproduced unchanged on Desktop & Tablet (`shopEscapeClosed=false`), passing on Mobile (`true`); intentionally not altered per scope rules.

---

## 4. Remaining Risks & Accepted Non-Blocking Items

- **`FE-03` (Accepted Optimization):** Eager fetching of all 4 public slices on initial Mode B mount remains deferred to a future optimization phase.
- **Windows CRLF Environment Note:** `node backend/scripts/export_legacy_content.mjs --check` reports line-ending differences on Windows `core.autocrlf=true` checkouts; `legacy_content_v1.json` is untouched and Django's `test_actual_snapshot_validates_and_source_digests_match` passes 100%.

---

## 5. Final Readiness Decision

`READY FOR OWNER REVIEW`

All 3 `MEDIUM` defects (`BE-01`, `BE-02`, `FE-01`) and 5 `LOW` findings (`BE-03`, `BE-04`, `FE-02`, `FE-04`, `FE-05`) have been resolved with minimal, surgical changes and verified by `97/97` PostgreSQL backend tests, `43/43` Vitest tests, dual production builds, `admin-panel` build compatibility, and `24/24` Playwright viewport checks. Zero CSS, asset, migration, or `admin-panel` files were modified, and `git diff --check` exits with code `0`.
