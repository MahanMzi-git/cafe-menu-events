# PR04 — Targeted Remediation (MED-01 to MED-06) & Independent Final Re-Audit

- **Repository**: `MahanMzi-git/cafe-menu-events`
- **Worktree**: `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr04`
- **Branch**: `ali_04_staff_auth_and_management_api`
- **Base Commit (`origin/main`)**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0`
- **Date**: 2026-12-13
- **Git State**: Unstaged, uncommitted, unpushed, zero changes to protected public website (`src/`, `public/`) or `/api/v1/public/*`

---

## 1. Executive Summary

All six Medium findings (`MED-01` through `MED-06`) identified in `docs/verification/pr04/PR04_COMPLETE_INDEPENDENT_AUDIT.md` have been remediated cleanly within PR04 scope, verified with dedicated backend, frontend, real multi-connection PostgreSQL 18 concurrency tests, and post-remediation live Chromium responsive QA, and independently re-audited.

During real PostgreSQL 18 multi-connection concurrency testing, two additional real-world defects were uncovered and fixed immediately:
1. DRF's auto-generated `UniqueTogetherValidator` on `ManageGalleryCollectionSerializer` was overriding `position` optionality (`required=False`), blocking auto-position creation on `POST /api/v1/manage/gallery-collections/`.
2. PostgreSQL's `DEFERRABLE INITIALLY DEFERRED` foreign-key constraint on `MenuItem.category` raised `IntegrityError` at transaction `COMMIT` time (outside `_save_with_full_clean`) when a concurrent `MenuCategory` deletion committed first.

**Final Verdict**: **`READY FOR OWNER REVIEW`**

---

## 2. Original Six Findings and Resolution Status

| ID | Finding | Resolution Status | Verified By |
|---|---|---|---|
| **MED-01** | Non-object JSON payloads caused `HTTP 500` (`AttributeError`) in 4 event action views | **RESOLVED** | `test_med01_event_action_views_reject_non_object_json_with_400` (PG18) |
| **MED-02** | `_next_position(qs.select_for_update())` used `Max()` aggregate which drops `FOR UPDATE` in PostgreSQL | **RESOLVED** | `test_med02_concurrent_auto_position_on_empty_table`, `test_med02_concurrent_auto_position_same_scope_non_empty`, `test_med02_concurrent_auto_position_independent_scopes` (PG18 multi-connection) |
| **MED-03** | `ManageHomepageFavoritesView.put()` deleted/reinserted without stable concurrency serialization | **RESOLVED** | `test_med03_concurrent_homepage_favorites_put_empty_and_non_empty` (PG18 multi-connection) |
| **MED-04** | Category `delete()` did not catch `(ProtectedError, IntegrityError)` on concurrent child-insert race | **RESOLVED** | `test_med04_category_delete_protected_error_race_returns_409` + `test_med04_concurrent_child_insert_vs_category_delete` (PG18 multi-connection) |
| **MED-05** | `LoginIPRateThrottle` trusted arbitrary `X-Forwarded-For` when `NUM_PROXIES` was unset | **RESOLVED** | `test_med05_spoofed_x_forwarded_for_does_not_bypass_ip_throttling`, `test_med05_trusted_proxy_count_uses_rightmost_proxy_ip`, `test_production_settings_enforce_cookie_and_proxy_defaults` |
| **MED-06** | `App.jsx` called `setConfigError` inside `useMemo` and lacked logout/in-flight-fetch race protection | **RESOLVED** | `tests/adminPanelMode.test.tsx` (2 new Vitest regression tests + live Chromium QA) |

---

## 3. Root Cause, Technical Remediation & Independent Re-Audit per Finding

### MED-01 — Non-Object JSON Payloads in Event Action Endpoints
- **Original root cause**: `ManageEventCancelOccurrenceView`, `ManageEventEditOccurrenceView`, `ManageEventEditFutureView`, and `ManageEventStopView` called `request.data.get(...)` without checking `isinstance(request.data, dict)`, raising `AttributeError` (`HTTP 500`) on JSON arrays/strings/null/numbers.
- **Changed file & lines**: `backend/apps/catalog/manage_views.py:55-58, 547-565, 632-755`.
- **Remediation**: Added `_require_json_object(request)` raising `DRFValidationError({"detail": "Request body must be a JSON object."})` (`HTTP 400`) and invoked it at the top of `ManageEventSeriesDetailView.patch` and all four event action `post` handlers.
- **Why it closes the failure mode**: Non-dict payloads are rejected before any `.get()` call, producing a uniform `400 Bad Request`.
- **Regression test**: `ManagementAPITests.test_med01_event_action_views_reject_non_object_json_with_400` (`[]`, `"not-an-object"`, `null`, `123` across all 4 endpoints) — **PASS**.

### MED-02 — Concurrent Automatic Position Allocation
- **Original root cause**: `_next_position(Model.objects.select_for_update())` called `.aggregate(max_pos=Max("position"))`, which strips `FOR UPDATE` in PostgreSQL and provides zero serialization on both empty and non-empty tables. Additionally, `ManageGalleryCollectionSerializer` inherited DRF's `UniqueTogetherValidator` on `(audience, position)`, unexpectedly requiring `position` on `POST`.
- **Changed files & lines**:
  - `backend/apps/catalog/manage_views.py:61-100, 171-180, 232-240, 277-293, 330-338, 398-408, 458-466, 780-852`
  - `backend/apps/catalog/manage_serializers.py:337-360`
- **Remediation**:
  - Added `_acquire_scope_lock(scope)` executing `SELECT pg_advisory_xact_lock(%s)` with a deterministic signed 64-bit SHA-256 key namespaced by `"sinadia:catalog:{scope}"` inside `transaction.atomic()`.
  - Independent scopes: `"position:menu_category"`, `"position:menu_item"`, `"position:event_category"`, and `f"position:gallery_collection:{audience}"`.
  - `_atomic_reorder()` acquires the same scope lock *before* `select_for_update()`, guaranteeing a single consistent lock order between concurrent creates and reorders (deadlock-free).
  - `ManageGalleryCollectionDetailView.patch()` acquires audience locks in deterministic alphabetical order `sorted({old_audience, new_audience})` when moving across audiences.
  - Declared explicit optional `position = serializers.IntegerField(min_value=0, required=False)` and `validators = []` on `ManageGalleryCollectionSerializer` (uniqueness remains enforced by `full_clean()` and DB constraints).
- **Why it closes the failure mode**: PostgreSQL transaction-level advisory locks serialize concurrent inserts *even when the table or scope is completely empty*, remain held until `COMMIT`/`ROLLBACK`, and allow independent scopes (e.g., `women` vs. `men`) to proceed concurrently.
- **Regression tests**: 3 real multi-connection PostgreSQL 18 `TransactionTestCase` tests (`test_med02_concurrent_auto_position_on_empty_table`, `test_med02_concurrent_auto_position_same_scope_non_empty`, `test_med02_concurrent_auto_position_independent_scopes`) — all **PASS**.

### MED-03 — Concurrent Homepage Favorites Replacement
- **Original root cause**: `ManageHomepageFavoritesView.put()` executed `HomepageFavorite.objects.all().delete()` followed by inserts without a table/scope lock, allowing concurrent `PUT` transactions to collide on `(group, position)` or `(group, item)` unique constraints.
- **Changed file & lines**: `backend/apps/catalog/manage_views.py:368-379`.
- **Remediation**: Acquires `_acquire_scope_lock("homepage_favorites")` at the start of `with transaction.atomic():` before validating item IDs, deleting existing favorites, and inserting the replacement set.
- **Why it closes the failure mode**: Works identically on empty and non-empty `HomepageFavorite` tables; concurrent `PUT`s execute strictly sequentially with atomic commit/rollback and never produce mixed states or `IntegrityError`.
- **Regression test**: `ManagementPostgreSQLConcurrencyTests.test_med03_concurrent_homepage_favorites_put_empty_and_non_empty` (tested on both empty and non-empty initial tables with 2 independent PG18 connections + `threading.Barrier(2)`) — **PASS**.

### MED-04 — Concurrent Category Deletion vs. Child Creation Race
- **Original root cause**: `ManageMenuCategoryDetailView.delete()` and `ManageEventCategoryDetailView.delete()` did not catch `(ProtectedError, IntegrityError)` on `category.delete()`, and `ManageMenuItemListCreateView.post()` / `ManageEventSeriesListCreateView.post()` did not lock the parent category row or catch commit-time deferred FK `IntegrityError`.
- **Changed file & lines**: `backend/apps/catalog/manage_views.py:209-230, 277-293, 436-457, 517-521`.
- **Remediation**:
  - Wrapped `category.delete()` in a nested savepoint (`with transaction.atomic():`) catching `(ProtectedError, IntegrityError)` and returning `409 Conflict` with consistent JSON.
  - Locked the parent `MenuCategory` / `EventCategory` row (`select_for_update().filter(pk=...).exists()`) inside `ManageMenuItemListCreateView.post()` and `ManageEventSeriesListCreateView.post()` (returning `400` if deleted concurrently) and caught commit-time `IntegrityError` outside `transaction.atomic()` on `MenuItem` creation.
- **Why it closes the failure mode**: Neither concurrent delete nor concurrent child insert can ever return `HTTP 500`, and referential integrity is preserved in both race orderings.
- **Regression tests**: `test_med04_category_delete_protected_error_race_returns_409` and real PG18 multi-connection `test_med04_concurrent_child_insert_vs_category_delete` — both **PASS**.

### MED-05 — Login IP Throttling & Forwarded-IP Trust
- **Original root cause**: `REST_FRAMEWORK["NUM_PROXIES"]` was unset (`None`), causing DRF's `BaseThrottle.get_ident()` to trust arbitrary client-supplied `X-Forwarded-For` headers.
- **Changed files & lines**: `backend/config/settings/base.py:47-55, 136-138`, `backend/apps/accounts/throttling.py:6-20`.
- **Remediation**: Added `env_non_negative_int("DJANGO_TRUSTED_PROXY_COUNT", default=0)` and configured `"NUM_PROXIES": env_non_negative_int("DJANGO_TRUSTED_PROXY_COUNT", default=0)` in `REST_FRAMEWORK`. With default `0`, DRF ignores `X-Forwarded-For` completely and keys strictly on `REMOTE_ADDR`. Behind a known number of trusted proxies, operators explicitly set `DJANGO_TRUSTED_PROXY_COUNT=N` so DRF extracts the rightmost proxy-appended IP.
- **Why it closes the failure mode**: Spoofing/rotating `X-Forwarded-For` headers from a direct client no longer creates new IP throttle keys, while account-level throttling (`LoginAccountRateThrottle`) remains active in parallel.
- **Regression tests**: `test_med05_spoofed_x_forwarded_for_does_not_bypass_ip_throttling`, `test_med05_trusted_proxy_count_uses_rightmost_proxy_ip`, and `test_production_settings_enforce_cookie_and_proxy_defaults` — all **PASS**.

### MED-06 — React Render Purity & Logout vs. In-Flight Fetch Race
- **Original root cause**: `admin-panel/src/App.jsx` called `setConfigError(...)` inside `useMemo` during render, and `loadLiveData()` had no abort or session-generation guard to discard late responses after `handleLogout()` or `handleSessionExpired()`.
- **Changed files & lines**:
  - `admin-panel/src/App.jsx:2, 60-139, 199-214`
  - `admin-panel/src/services/api.js:93-128`
  - `admin-panel/src/services/adminAdapter.js:119-139`
- **Remediation**:
  - Removed `configError` state setter and derived `{ apiClient, configError }` purely inside `useMemo`.
  - Forwarded `AbortSignal` through `apiClient.request()` and `fetchAllAdminData()` (mapping `AbortError` to `AdminApiError(code="ABORTED")`).
  - Added `sessionGenRef` (monotonic counter) and `loadAbortRef` (`AbortController`) in `App.jsx`; both `handleLogout()` and `handleSessionExpired()` call `invalidateInFlightLoads()`, immediately aborting pending fetches and incrementing `sessionGenRef` so any late resolution is discarded.
- **Why it closes the failure mode**: Zero state updates occur during render, and late network responses after logout can never overwrite `EMPTY_ADMIN_DATA` or restore authenticated UI state.
- **Regression tests**: `tests/adminPanelMode.test.tsx` (`MED-06: derives cross-origin config error purely without state updates during render` and `MED-06: logout aborts and discards in-flight loadLiveData responses so stale data cannot reappear`) — both **PASS**.

---

## 4. Exact Source Files & Line Ranges Changed in Remediation

- `backend/config/settings/base.py:47-55, 136-138`
- `backend/apps/accounts/throttling.py:6-20`
- `backend/apps/accounts/tests.py:1-15, 250-350`
- `backend/apps/catalog/manage_serializers.py:337-360`
- `backend/apps/catalog/manage_views.py:1-10, 55-100, 171-240, 277-379, 398-466, 517-565, 632-755, 780-852`
- `backend/apps/catalog/tests/test_management_api.py:1-15, 500-715`
- `admin-panel/src/services/api.js:93-128`
- `admin-panel/src/services/adminAdapter.js:119-139`
- `admin-panel/src/App.jsx:2, 60-139, 199-214`
- `tests/adminPanelMode.test.tsx:295-400`

---

## 5. PostgreSQL Locking Strategy & Concurrency-Test Evidence

All concurrency tests ran against an isolated **PostgreSQL 18** cluster (`127.0.0.1:55441`) inside Django `TransactionTestCase` using `threading.Thread`, `threading.Barrier(2)`, and `connections.close_all()` per worker so each thread established an **independent PostgreSQL connection and transaction**:

```text
test_med02_concurrent_auto_position_independent_scopes ... ok
test_med02_concurrent_auto_position_on_empty_table ... ok
test_med02_concurrent_auto_position_same_scope_non_empty ... ok
test_med03_concurrent_homepage_favorites_put_empty_and_non_empty ... ok
test_med04_concurrent_child_insert_vs_category_delete ... ok
```

---

## 6 & 7. Backend, Frontend & Full Test-Suite Results (Concise Inline Logs)

### Backend (PostgreSQL 18)
```text
System check identified no issues (0 silenced).
No changes detected
Found 126 test(s).
...
Ran 126 tests in 52.577s
OK
```
(116 original PR01–PR04 tests + 10 new remediation/concurrency tests = **126 / 126 PASS**.)

### Frontend & Builds
```text
npx tsc --noEmit -> exit 0
npx vitest run -> Test Files 11 passed (11), Tests 52 passed (52)
npm run build (root) -> dist/ built in 2.69s (exit 0)
node scripts/check-build.mjs -> Verified 5 routes plus 3 nested aliases, 75 unique source media assets, and 109 file references for / (exit 0)
admin-panel Mode A build -> dist/ built in 1.59s (exit 0)
admin-panel Mode B build (VITE_ADMIN_API_BASE_URL=/api/v1) -> dist/ built in 1.28s (exit 0)
SUMMARY: tsc=0 vitest=0 rootBuild=0 checkBuild=0 adminBuildA=0 adminBuildB=0
```

---

## 8. Browser and Responsive Verification

Verified in real Chromium (`visited_origins: http://127.0.0.1:5178, http://127.0.0.1:4174`, `blocked_origins: none`) across **`375x812`, `390x844`, `768x1024`, `1024x768`, `1280x800`, `1440x900`**:
- **Admin Panel Mode B** (proxied same-origin to live Django + PG18): Unauthenticated Login gate (`403` on `/auth/me/`), valid login as `pr04_staff`, live DB counts (`54` menu items, `9` categories, `4` events, `7` collections, `6` editorial blocks), reload session restoration (`0` console errors, `0` failed requests), `0` horizontal overflow across all 6 viewports, and Logout (`POST /api/v1/auth/logout/` `200`) returning to Login screen with zero stale authenticated data.
  - *Minor UX observation (non-blocking)*: At `1280x800` viewport height, the sidebar bottom Logout button sits near the bottom fold (`y=798..842`); scrolling or taller viewports (`1440x900`) click it directly.
- **Public Website Mode A** (`http://127.0.0.1:4174/`): Home, Menu (`۱۹۰ تومان` abbreviated prices intact), Events (all 4 legacy unconfirmed events hidden), Shop — `0` console errors, `0` broken visible images, `0` horizontal overflow across all 6 viewports.

---

## 9 & 10. Complete Changed/Untracked File Inventory & Full Git Status

- **Branch**: `ali_04_staff_auth_and_management_api`
- **HEAD**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0`
- **Staged files**: `0` | **`git diff --check`**: `0`
- **Protected areas diff (`src/`, `public/`, `package.json`, `backend/requirements/`, `backend/apps/catalog/{models,views,serializers,urls,recurrence,calendar}.py`, `backend/apps/catalog/migrations/`)**: **0 files changed**.

### Modified Tracked Files (11 files, +684 / -128 lines)
`admin-panel/src/App.jsx`, `admin-panel/src/components/RecordEditor.jsx`, `admin-panel/src/layouts/Shell.jsx`, `admin-panel/src/pages/Settings.jsx`, `admin-panel/src/services/content.js`, `admin-panel/src/styles/app.css`, `admin-panel/vite.config.js`, `backend/apps/health/tests.py`, `backend/config/settings/base.py`, `backend/config/settings/production.py`, `backend/config/urls.py`.

### Untracked New Files (31 files)
- `backend/apps/accounts/` (14 files)
- `backend/apps/catalog/manage_{serializers,urls,views}.py` + `backend/apps/catalog/tests/test_management_api.py` (4 files)
- `admin-panel/src/components/LoginView.jsx`, `admin-panel/src/services/{adminAdapter,api}.js`, `tests/adminPanelMode.test.tsx` (4 files)
- `docs/verification/pr04/` (9 files: 5 original reports, 2 original UTF-8 logs, `PR04_COMPLETE_INDEPENDENT_AUDIT.md`, and this `PR04_REMEDIATION_AND_FINAL_AUDIT.md`).

---

## 11. Remaining Low / Informational Findings (Non-Blocking)

- **LOW-01**: Upgrade-migration rehearsal test (existing PR01–PR03 DB → PR04 migrations) not yet automated (clean DB migration and disjoint graph are verified).
- **LOW-02**: `provision_staff.py` uses `.first()` instead of `select_for_update()` (single-operator CLI).
- **LOW-03**: `backend/apps/accounts/views.py` has a redundant `_no_store` helper alongside `@never_cache`.
- **LOW-04**: `ManageEventSeriesDetailView.patch()` copies raw text fields rather than using a dedicated DRF PATCH serializer (still validated by `edit_entire_series` + `full_clean()`).
- **LOW-05**: `MenuItem.objects.select_for_update().select_related("category")` locks both `MenuItem` and parent `MenuCategory` (`of=("self",)` is an optional future optimization).
- **LOW-06**: Mode B `Management.jsx` still displays move arrows on date-ordered `events`, and sidebar Logout button sits near the bottom fold on `800px`-tall desktops.

---

## 12. Deferred Production Limitations

- **Multi-Worker Login Throttling (`LocMemCache`)**: `CACHES["default"]` uses process-local `LocMemCache` (sufficient for single-process deployment and tests, NOT shared across multiple Gunicorn/ASGI workers). Production multi-worker deployments (PR05+, D03/D10) must configure a shared cache backend or reverse-proxy rate limiting, and set `DJANGO_TRUSTED_PROXY_COUNT` explicitly to match the trusted proxy hop count.
- **Deferred PR05+ Features**: Binary media upload pipeline (`D08`), public/manage `GalleryItem` (`D06`), database-backed reservations (`D05`), production reverse proxy / TLS / backups / CI (`D03`/`D10`).

---

## 13. Final Verdict and Readiness Recommendation

- **Final Verdict**: **`READY FOR OWNER REVIEW`**
- All six Medium findings (`MED-01`–`MED-06`) and the two concurrency/serializer defects discovered during PG18 testing are resolved and proven with automated regression and real PostgreSQL 18 multi-connection concurrency tests (`126/126` Django tests, `52/52` Vitest tests, `tsc`, all 3 production builds, and live Chromium QA across 6 viewports).
- Ready for owner authorization to stage, commit, push, and open PR04.
