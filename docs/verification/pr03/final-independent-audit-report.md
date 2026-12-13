# PR03 — Final Independent Post-Remediation Audit Report

**Project:** Sinadia Art Gallery — Cafe Menu & Events (`MahanMzi-git/cafe-menu-events`)
**Audit Date:** 2026-12-13 (Asia/Tehran)
**Worktree:** `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr03`
**Branch:** `ali_03_public_api_and_frontend_integration`
**Base Commit (`origin/main`):** `fc228ca41322b1b4f39a4cea92fbe7d1c76c9f8d`
**Audit Mode:** Strictly READ-ONLY (zero edits to application code, tests, styles, migrations, or Git history; previous reports `independent-audit-report.md` and `remediation-report.md` preserved unchanged)

---

## 1. Git Integrity & Complete File Inventory

- **Branch:** `ali_03_public_api_and_frontend_integration`
- **HEAD:** `fc228ca41322b1b4f39a4cea92fbe7d1c76c9f8d` (identical to `origin/main`; `git merge-base --is-ancestor` exit code `0`)
- **`git diff --check`:** Exit code `0` (zero whitespace errors)
- **Previous Reports Preserved:** `docs/verification/pr03/independent-audit-report.md`, `docs/verification/pr03/remediation-report.md`, `docs/verification/pr03/independent-audit-summary.json` all present and intact.
- **Zero Unrelated Changes:** `src/styles.css`, `src/styles/restoration.css`, `public/assets/`, `src/assets/`, `admin-panel/`, `cafe-menu-events-main/`, `package.json`, `package-lock.json`, `backend/apps/catalog/migrations/`, and `docs/verification/pr02/` remain 100% unmodified.

### Modified Tracked Files (15)
1. `backend/apps/catalog/calendar.py` — Added `to_persian_digits`, `format_jalali_display_label`, `format_persian_time` for public Jalali event labels.
2. `backend/apps/catalog/recurrence.py` — Added backward-compatible optional `preloaded_schedules` and `preloaded_exceptions` kwargs to `enumerate_occurrences()` without altering any recurrence rule.
3. `backend/config/urls.py` — Mounted `/api/v1/public/` pointing to `apps.catalog.urls`.
4. `src/components/Reservation.tsx` — Connected to `useCatalog()` (`events`, `site`), preserved client-side reservation workflow, added Mode B `/site/` error + retry notice (`FE-02`).
5. `src/components/RouteScroll.tsx` — Re-runs `#hash` scroll target resolution when async catalog slices transition to `ready`.
6. `src/components/SiteChrome.tsx` — Connected `SiteHeader` search and `Footer` to `useCatalog()` with explicit Mode B error/retry.
7. `src/env.d.ts` — Typed `ImportMetaEnv.VITE_API_BASE_URL`.
8. `src/lib/assets.ts` — Preserved `/assets/...` + `BASE_URL`, passed `http(s)://` through verbatim, supported future `/media/...` cleanly.
9. `src/main.tsx` — Wrapped `<App />` and `<RouteScroll />` in `<CatalogProvider>`.
10. `src/pages/EventsPage.tsx` — Connected to `useCatalog()`, enforced canonical `['kids', 'arts', 'music']` tab ordering in both Mode A and Mode B (`FE-04`).
11. `src/pages/HomePage.tsx` — Connected featured menu, events preview, and editorial story blocks to `useCatalog()`.
12. `src/pages/MenuPage.tsx` — Connected categories, items, and `menu-intro` to `useCatalog()`, keeping `filterLabels` and `#hash` unlock intact.
13. `src/pages/ShopPage.tsx` — Connected published gallery collections and site settings/story to `useCatalog()`, guarded empty `href=""` links, and added Mode B `/site/` error + retry controls (`FE-01`).
14. `src/types/domain.ts` — Extended interfaces (`priceToman?`, `SiteSettings`, `EditorialBlocks`, category DTOs) backward-compatibly.
15. `vite.config.ts` — Added dev-only `server.proxy` for `/api -> http://127.0.0.1:8000`.

### New Source & Test Files (9)
- `backend/apps/catalog/serializers.py`
- `backend/apps/catalog/views.py`
- `backend/apps/catalog/urls.py`
- `backend/apps/catalog/tests/test_public_api.py`
- `src/components/ApiStateNotice.tsx`
- `src/lib/api.ts`
- `src/lib/catalog.tsx`
- `src/lib/price.ts`
- `tests/api-integration.test.tsx`

---

## 2. Finding-by-Finding Independent Verification

### `BE-01` — Exact Event Date Window (`backend/apps/catalog/views.py:92`) — **VERIFIED FIXED**
- `_parse_event_query_window()` computes `ends_on = starts_on + timedelta(days=days - 1)` for `1 <= days <= 366` (default `90`, `Asia/Tehran`).
- `test_public_events_query_window_exact_inclusive_boundaries` in `test_public_api.py` verifies real HTTP `GET /api/v1/public/events/` responses:
  - `days=1`: returns `ev-day-0` only (`ends_on == starts_on`); `ev-day-1` excluded.
  - `days=90`: returns `ev-day-0, ev-day-1, ev-day-89`; `ev-day-90` excluded.
  - `days=366`: returns `ev-day-0..ev-day-365`; `ev-day-366` excluded.
  - `<1`, `>366`, non-integer, and invalid `from` return HTTP `400`.

### `BE-02` — Query Optimization & Recurrence Parity (`views.py:105-145`, `recurrence.py:121-150`) — **VERIFIED FIXED**
- **SQL Query Counts (PostgreSQL 18.6):** `assertNumQueries(4)` passes for `1`, `5`, and `10` published weekly series with cancellations and overrides (down from `5`, `13`, `23` before remediation).
- **12-Case Prefetched vs. Non-Prefetched Parity Proof (executed independently on PostgreSQL 18.6):**
  - `p-weekly` (weekly recurrence + override on first window date + cancellation + `edit_selected_and_future` revision + override on final window date + exception *outside* window + `stopped_after`): `6 occurrences IDENTICAL`, and `window_exceptions loaded=3` confirms the out-of-window exception was NOT loaded.
  - `p-once` (one-time event + retired revision): `1 occurrence IDENTICAL`.
  - `p-empty` (empty schedule series): `0 occurrences IDENTICAL`.
  - `p-overlap` (two overlapping active revisions): both direct and prefetched paths raise `ValidationError`.
- Existing callers of `enumerate_occurrences(series, starts_on, ends_on)` remain 100% backward-compatible.

### `BE-03` — Contact Data Validation (`backend/apps/catalog/serializers.py:20-43`) — **VERIFIED FIXED**
- Independent probe passed `11/11` phone cases (`۰۹۱۵۸۵۸۵۴۴۳` -> `tel:+989158585443`, `+98 915 858 5443` -> `tel:+989158585443`, `+1 (555) 123-4567` -> `tel:+15551234567`; rejected `++98...`, `0915+8585443`, `+++`, `abc`, `123456`, 16 digits, `""`, `None` with `""`).
- Independent probe passed `10/10` Instagram cases (`sinadia_artgallery` and `@sinadia.cafe_1` valid; rejected full URLs, `foo/bar`, `foo?x=1`, `javascript:alert(1)`, `@@double`, 31 chars, `""`, `None` with `""`).

### `BE-04` — `ValidationError` Handling (`backend/apps/catalog/views.py:130-145`) — **VERIFIED FIXED**
- Catches strictly `django.core.exceptions.ValidationError` around `enumerate_occurrences()`. Unrelated programming errors (`TypeError`, `AttributeError`, `RuntimeError`) are NOT caught and cannot be silently hidden.
- Valid business scenarios cannot trigger `ValidationError` inside `PublicEventsAPIView` (`starts_on <= ends_on` and `days <= 366` are validated upfront; max weekly occurrences in 366 days is `53 < 500`; DB CHECK constraints enforce valid weekdays on weekly rows).
- Logs `ERROR` with `series_public_id` and error details via `apps.catalog.views` logger, skips only the corrupt series, returns valid series with HTTP `200`, and exposes zero stack traces. Verified by `test_corrupted_overlapping_series_is_logged_and_skipped_without_breaking_valid_events`.

### `FE-01` & `FE-02` — Error & Retry (`ShopPage.tsx`, `Reservation.tsx`) — **VERIFIED FIXED**
- When `/api/v1/public/site/` fails in Mode B, `ShopPage` renders zero `a[href=""]` links, displays accessible `role="alert"` notices with working `تلاش مجدد` (`site.retry`) buttons in `#gallery-visit` and `.shop-footer`, and restores `tel:` and Instagram links upon successful retry.
- `Reservation` displays a minimal `role="alert"` + `تلاش مجدد` button when `/site/` fails, hides empty phone links, preserves client-side form behavior (zero reservation API), and never silently falls back to static data in Mode B.

### `FE-04` — Category Ordering (`EventsPage.tsx:61-82`) — **VERIFIED FIXED**
- Verified identical rendered tab order `['all', 'kids', 'arts', 'music']` in both Mode A and Mode B even when API returns `arts, music, kids`, without modifying DB `EventCategory.position`. Additional categories sort deterministically by `(position, id)`.

### `FE-05` — Test Quality (`tests/api-integration.test.tsx`) — **VERIFIED**
- All 11 tests in `tests/api-integration.test.tsx` (including the 5 newly added tests) exercise real user-visible DOM behavior (`role="alert"`, button clicks, `<select>` value, `scrollIntoView`, `aria-controls` tab order, `bdi` price text), use deterministic async `act(async () => ...)` without flaky arbitrary sleeps, and properly clean up (`root.unmount()`, `container.remove()`, `vi.restoreAllMocks()`, `vi.unstubAllGlobals()`).

---

## 3. Independent Test Execution Results

| Check | Exact Command | Exit Code | Result |
|---|---|---:|---|
| Django system check | `.\.venv\Scripts\python.exe manage.py check` (`config.settings.test`) | `0` | **PASS** — `0 silenced` |
| Migration consistency | `.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run` | `0` | **PASS** — `No changes detected` |
| Backend PostgreSQL 18.6 suite | `.\.venv\Scripts\python.exe manage.py test apps.health apps.catalog --noinput --verbosity 1` | `0` | **PASS** — **`97/97` OK** (`15.739s`) |
| BE-02/BE-03 isolated audit probes | Python probe on PostgreSQL 18.6 (`11` phone, `10` IG, `4` parity series) | `0` | **PASS** — 100% parity & validation |
| TypeScript strict check | `npm.cmd run typecheck` | `0` | **PASS** |
| Frontend Vitest suite | `npm.cmd test` | `0` | **PASS** — **`10` files, `43/43` OK** (`5.71s`) |
| Standard production build | `npm.cmd run build` | `0` | **PASS** (`2.22s`) |
| Root build check | `npm.cmd run check:build -- dist /` | `0` | **PASS** (`75` media assets, `109` refs) |
| GitHub Pages build | `npm.cmd run build:pages` | `0` | **PASS** (`2.19s`) |
| Pages build check | `npm.cmd run check:build -- dist /cafe-menu-events/` | `0` | **PASS** (`75` media assets, `109` refs) |
| Admin-panel build | `npm.cmd run build --prefix admin-panel` | `0` | **PASS** (`1.14s`, zero tracked edits) |
| Playwright Mode B (Live Django + PG 18.6) | Edge 159 on Desktop/Tablet/Mobile × 4 routes (`playwright-api-results.json`) | `0` | **PASS** — **`12/12` OK** (`apiCalls: 4`, `overflow: false`, `brokenImages: 0`) |
| Playwright Mode A (Static / Pages) | Edge 159 on Desktop/Tablet/Mobile × 4 routes (`playwright-static-results.json`) | `0` | **PASS** — **`12/12` OK** (`apiCalls: 0`, `overflow: false`, `brokenImages: 0`) |

---

## 4. Remaining Risks & Non-Blocking Notes

- **`FE-03` (Accepted / Deferred):** Eager fetching of all 4 public endpoints on initial Mode B mount remains intentionally unchanged for simplicity and may be lazily optimized in a future phase.
- **Pre-existing Baseline Issue (`ShopPage Escape`):** Remains untouched and reproducible on Desktop/Tablet (`shopEscapeClosed=false`, Mobile `true`), outside PR03 scope.
- **Staging Note for Owner:** Binary screenshots under `docs/verification/pr03/playwright/*.png` may be excluded from Git staging at the owner's discretion (matching PR02's convention), while keeping code, tests, and markdown/JSON/log reports staged.

---

## 5. Final Audit Decision

`READY FOR OWNER APPROVAL`
