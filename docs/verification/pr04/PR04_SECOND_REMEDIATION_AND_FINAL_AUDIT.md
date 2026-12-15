# PR04 — Second Concurrency Remediation & Final Independent Audit

- **Repository**: `MahanMzi-git/cafe-menu-events`
- **Worktree**: `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr04`
- **Branch**: `ali_04_staff_auth_and_management_api`
- **Base Commit (`origin/main`)**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0`
- **Date**: 2026-12-14
- **Git State**: Unstaged (`0` staged files), uncommitted (`HEAD == origin/main`), unpushed, `git diff --check` exit `0`

---

## 1. Modified Files & Exact Line Ranges (Second Pass)

Only two files were modified in this surgical concurrency pass:
1. `backend/apps/catalog/manage_views.py`:
   - `ManageMenuCategoryDetailView.patch()` (`lines 197-209`)
   - `ManageMenuItemDetailView.patch()` (`lines 306-326`)
   - `ManageEventCategoryDetailView.patch()` (`lines 442-454`)
   - `ManageEventSeriesListCreateView.post()` (`lines 531-563`)
   - `ManageEventSeriesDetailView.patch()` (`lines 595-648`)
   - `ManageGalleryCollectionDetailView.patch()` (`lines 837-863`)
2. `backend/apps/catalog/tests/test_management_api.py`:
   - `ManagementPostgreSQLConcurrencyTests._run_two_concurrent()` (`lines 573-613`) — added `SELECT pg_backend_pid()` distinctness assertion and thread-timeout deadlock detection.
   - 6 new real multi-connection PostgreSQL 18 concurrency tests (`lines 726-901`).

Zero changes were made to `src/`, `public/`, `/api/v1/public/*`, `admin-panel/`, models, migrations, dependencies, or any existing verification report/log.

---

## 2. Root Cause & Exact Remediation per Finding

1. **`ManageMenuItemDetailView.patch()` (`manage_views.py:306-326`)**:
   - *Root cause*: Did not lock a reassigned target `MenuCategory`, did not acquire `position:menu_item` advisory lock when patching `position`, and did not wrap the outer `transaction.atomic()` to catch commit-time `DEFERRABLE INITIALLY DEFERRED` `IntegrityError`.
   - *Remediation*: Wrapped `with transaction.atomic():` in `try ... except IntegrityError:` → `400`; acquires `_acquire_scope_lock("position:menu_item")` if `"position" in validated_data`; locks target `MenuCategory` via `select_for_update().filter(pk=target_category.pk).exists()` (returning `400` if deleted concurrently) BEFORE locking `MenuItem` via `select_for_update(of=("self",))`.
2. **`ManageEventSeriesDetailView.patch()` & `ManageEventSeriesListCreateView.post()` (`manage_views.py:531-563, 595-648`)**:
   - *Root cause*: `patch()` read target `EventCategory` via `.get()` without `select_for_update()`, leaving a deferred FK race against `ManageEventCategoryDetailView.delete()`.
   - *Remediation*: Acquires `EventCategory.objects.select_for_update().filter(pk=target_category_id).first()` BEFORE `EventSeries.objects.select_for_update()` (returning `400` if deleted concurrently), and wraps the outermost `transaction.atomic()` in `try ... except IntegrityError:` → `400` on both `post()` and `patch()`.
3. **`ManageMenuCategoryDetailView.patch()` (`197-209`) & `ManageEventCategoryDetailView.patch()` (`442-454`)**:
   - *Root cause*: Patching `position` did not acquire the corresponding position advisory lock.
   - *Remediation*: Conditionally acquires `_acquire_scope_lock("position:menu_category")` / `_acquire_scope_lock("position:event_category")` BEFORE `select_for_update()` ONLY when `"position" in serializer.validated_data` (unrelated name edits remain unserialized across categories).
4. **`ManageGalleryCollectionDetailView.patch()` (`837-863`)**:
   - *Root cause*: Read `collection.audience` before entering `transaction.atomic()` (stale-audience TOCTOU).
   - *Remediation*: When `"audience"` or `"position"` is in `validated_data`, acquires both audience scope locks in deterministic alphabetical order (`"position:gallery_collection:men"` → `"position:gallery_collection:women"`) BEFORE `GalleryCollection.objects.select_for_update()`. Why both scopes are strictly required here: any pre-lock read of `collection.audience` is stale under concurrency, locking the row before advisory locks would invert lock order against `reorder`/`create` (deadlock), and `Audience` has exactly 2 buckets (`men`, `women`). Unrelated metadata PATCHes (`title`, `description`, `status`, etc.) acquire zero advisory locks.

---

## 3. Global Lock-Order Table (All Affected Write Paths)

**Global Rule**: `Outer transaction.atomic()` → `Advisory xact lock(s) (alphabetical)` → `Parent row FOR UPDATE` → `Child row FOR UPDATE` → `Validate & write` → `COMMIT`.

| Write Path (`manage_views.py`) | Advisory Lock(s) | Row Lock(s) | Outer `IntegrityError` Guard |
|---|---|---|---|
| `MenuCategory.post` | `position:menu_category` | None (`_next_position` + insert) | `_save_with_full_clean` (immediate) |
| `MenuCategory.patch` | `position:menu_category` (if `position`) | `MenuCategory(pk) FOR UPDATE` | `_save_with_full_clean` (immediate) |
| `MenuCategory.delete` | None | `MenuCategory(pk) FOR UPDATE` | Savepoint + `(ProtectedError, IntegrityError)` → `409` |
| `MenuCategory.reorder` | `position:menu_category` | `MenuCategory(*) FOR UPDATE (position, pk)` | Two-phase offset |
| `MenuItem.post` | `position:menu_item` | `MenuCategory(pk) FOR UPDATE` | Outer `try/except IntegrityError` → `400` |
| `MenuItem.patch` | `position:menu_item` (if `position`) | `MenuCategory(target) FOR UPDATE` (if `category`) → `MenuItem(pk) FOR UPDATE OF self` | Outer `try/except IntegrityError` → `400` |
| `MenuItem.reorder` | `position:menu_item` | `MenuItem(*) FOR UPDATE (position, pk)` | Two-phase offset |
| `HomepageFavorites.put` | `homepage_favorites` | None (delete + insert under advisory lock) | `_save_with_full_clean` |
| `EventCategory.post` | `position:event_category` | None | `_save_with_full_clean` (immediate) |
| `EventCategory.patch` | `position:event_category` (if `position`) | `EventCategory(pk) FOR UPDATE` | `_save_with_full_clean` (immediate) |
| `EventCategory.delete` | None | `EventCategory(pk) FOR UPDATE` | Savepoint + `(ProtectedError, IntegrityError)` → `409` |
| `EventCategory.reorder` | `position:event_category` | `EventCategory(*) FOR UPDATE (position, pk)` | Two-phase offset |
| `EventSeries.post` | None | `EventCategory(pk) FOR UPDATE` | Outer `try/except IntegrityError` → `400` |
| `EventSeries.patch` | None | `EventCategory(target) FOR UPDATE` (if `category_id`) → `EventSeries(pk) FOR UPDATE` → `EventSchedule FOR UPDATE` | Outer `try/except IntegrityError` → `400` |
| `GalleryCollection.post` | `position:gallery_collection:{aud}` | None | `_save_with_full_clean` (immediate) |
| `GalleryCollection.patch` | `men` → `women` (only if `audience`/`position`) | `GalleryCollection(pk) FOR UPDATE` | `_save_with_full_clean` (immediate) |
| `GalleryCollection.reorder` | `position:gallery_collection:{aud}` | `GalleryCollection(aud) FOR UPDATE (position, pk)` | Two-phase offset |

---

## 4. Deadlock Freedom Proof

The lock graph is a strict Directed Acyclic Graph (DAG):
- **Menu domain**: `advisory("position:menu_item")` → `MenuCategory(pk)` → `MenuItem(pk)` (and `advisory("position:menu_category")` → `MenuCategory(pk)`). Neither `MenuCategory.delete` nor `MenuCategory.patch` ever acquires `MenuItem` or `advisory("position:menu_item")`; `MenuItem.patch` uses `of=("self",)` so it never acquires the old `MenuCategory` row after locking `MenuItem`.
- **Event domain**: `advisory("position:event_category")` → `EventCategory(pk)` → `EventSeries(pk)` → `EventSchedule`. `EventCategory.delete` never acquires `EventSeries` or `EventSchedule`.
- **Gallery domain**: `advisory("position:gallery_collection:men")` → `advisory("position:gallery_collection:women")` → `GalleryCollection(pk)`. Every caller acquires advisory locks before row locks and in alphabetical order.
- **Result**: No circular wait cycle can form between any combination of `POST`, `PATCH`, `DELETE`, and `reorder`.

---

## 5. Deferred Foreign-Key Handling at Outermost `COMMIT`

Because PostgreSQL evaluates `DEFERRABLE INITIALLY DEFERRED` foreign keys (`MenuItem.category`, `EventSchedule.category`) and `MenuItem.position` (`Deferrable.DEFERRED`) at outermost `COMMIT`:
1. **Primary prevention**: Every child `POST` and category-reassignment `PATCH` acquires `SELECT ... FOR UPDATE` on the target parent category row *before* writing. Under `READ COMMITTED`, if a concurrent `DELETE` committed first, `select_for_update()` returns 0 rows and returns `400` before any write; if `POST`/`PATCH` acquired the lock first, `DELETE` blocks until commit, then observes `count >= 1` and returns `409`.
2. **Outermost-`COMMIT` defense in depth**: `MenuItem.post`, `MenuItem.patch`, `EventSeries.post`, and `EventSeries.patch` wrap their outermost `with transaction.atomic():` in `try ... except IntegrityError:` → `DRFValidationError` (`400`), ensuring no commit-time deferred constraint violation can ever escape as an unhandled `HTTP 500`.

---

## 6. PostgreSQL Backend PID Evidence & Concurrency Test Results

`_run_two_concurrent()` (`test_management_api.py:573-613`) executes `SELECT pg_backend_pid()` on each worker thread after `connections.close_all()` and asserts `backend_pids[0] != backend_pids[1]` plus `not t.is_alive()` (20s deadlock timeout).

### Full Execution Results (PostgreSQL 18, Isolated Cluster Port `55443`)
```text
System check identified no issues (0 silenced).
No changes detected
Found 132 test(s).
...
test_med02_concurrent_auto_position_independent_scopes ... ok
test_med02_concurrent_auto_position_on_empty_table ... ok
test_med02_concurrent_auto_position_same_scope_non_empty ... ok
test_med03_concurrent_homepage_favorites_put_empty_and_non_empty ... ok
test_med04_concurrent_child_insert_vs_category_delete ... ok
test_patch_event_category_position_vs_reorder ... ok
test_patch_event_series_category_vs_target_category_delete ... ok
test_patch_gallery_collection_audience_vs_reorder_and_audience_change ... ok
test_patch_menu_category_position_vs_reorder ... ok
test_patch_menu_item_category_vs_target_category_delete ... ok
test_patch_menu_item_position_vs_concurrent_reorder_and_create ... ok
...
Ran 132 tests in 71.635s
OK
```

### Frontend, TypeScript & Build Verification
```text
npx tsc --noEmit -> exit 0
npx vitest run -> Test Files 11 passed (11), Tests 52 passed (52)
npm run build (root) -> exit 0
node scripts/check-build.mjs -> Verified 5 routes plus 3 nested aliases, 75 unique source media assets, and 109 file references for / (exit 0)
admin-panel Mode A build -> exit 0
admin-panel Mode B build (VITE_ADMIN_API_BASE_URL=/api/v1) -> exit 0
SUMMARY: tsc=0 vitest=0 rootBuild=0 checkBuild=0 adminBuildA=0 adminBuildB=0
```
*(No frontend files changed since the previous post-remediation live Chromium verification across `375`–`1440px`, which passed with `0` console errors and `0` horizontal overflow.)*

---

## 7 & 8. Git Status & Protected-Scope Verification

- **Branch**: `ali_04_staff_auth_and_management_api`
- **HEAD**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0` (`== origin/main`)
- **Staged files**: `0` | **Commits / pushes / PRs / merges**: `0`
- **`git diff --check`**: exit `0`
- **Protected boundaries diff (`src/`, `public/`, `package.json`, `package-lock.json`, `admin-panel/package.json`, `backend/requirements/`, `backend/apps/catalog/{models,views,serializers,urls,recurrence,calendar}.py`, `backend/apps/catalog/migrations/`)**: **0 files modified**.

---

## 9. Remaining Risks & Deferred Production Limitations

- **Multi-worker login throttling (`LocMemCache`)**: Process-local cache; production multi-worker deployments (PR05+, D03/D10) require a shared cache backend or reverse-proxy rate limiting plus explicit `DJANGO_TRUSTED_PROXY_COUNT`.
- **Deferred PR05+ features**: Binary media uploads (`D08`), public/manage `GalleryItem` (`D06`), DB-backed reservations (`D05`), production reverse proxy / TLS / CI (`D03`/`D10`).
- **Pre-existing unrelated baseline item**: ShopPage Escape-key behavior on desktop/tablet.

---

## 10. Final Verdict

**`APPROVED FOR OWNER COMMIT`**

All global lock-ordering invariants, outermost-`COMMIT` deferred-constraint guards, and 11 real PostgreSQL 18 multi-connection concurrency tests (verified with distinct `pg_backend_pid()` values) pass cleanly alongside all 132 Django tests, 52 Vitest tests, TypeScript checks, and Mode A/Mode B production builds. PR04 is ready for owner staging, commit, push, and pull request creation.
