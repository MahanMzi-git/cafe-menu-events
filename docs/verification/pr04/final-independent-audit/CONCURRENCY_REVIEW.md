# PR04 — Independent Concurrency & Lifecycle Review (Commit `d69ebed`)

## 1. Global Lock Ordering Verification (`backend/apps/catalog/manage_views.py`)

Inspected every write path in `manage_views.py` directly from committed HEAD `d69ebed`:

| Endpoint & Method | Exact Lines | Advisory Lock(s) | Row Lock(s) | Outer `IntegrityError` Catch | Order Valid? |
|---|---|---|---|---|---|
| `MenuCategory.post` | `168-185` | `position:menu_category` (`172`) | None | `_save_with_full_clean` | Yes |
| `MenuCategory.patch` | `197-209` | `position:menu_category` if `position` (`202-203`) | `MenuCategory(pk) FOR UPDATE` (`204`) | `_save_with_full_clean` | Yes |
| `MenuCategory.delete` | `211-235` | None | `MenuCategory(pk) FOR UPDATE` (`213`) | Savepoint `(ProtectedError, IntegrityError)` → `409` (`225-234`) | Yes |
| `MenuCategory.reorder` | `241-250` | `position:menu_category` (`247`) | `MenuCategory(*) FOR UPDATE (position, pk)` (`95`) | Two-phase offset | Yes |
| `MenuItem.post` | `279-296` | `position:menu_item` (`284`) | `MenuCategory(pk) FOR UPDATE` (`287`) | Outer `try/except IntegrityError` → `400` (`282-294`) | Yes |
| `MenuItem.patch` | `306-326` | `position:menu_item` if `position` (`313-314`) | `MenuCategory(target) FOR UPDATE` if `category` (`317`) → `MenuItem(pk) FOR UPDATE OF self` (`319`) | Outer `try/except IntegrityError` → `400` (`310-324`) | Yes |
| `MenuItem.delete` | `328-341` | None | `MenuItem.select_for_update().select_related("category")` (`332`) | `_save_with_full_clean` | Minor note (`AUDIT-LOW-01`: prefer `of=("self",)`) |
| `MenuItem.reorder` | `347-356` | `position:menu_item` (`353`) | `MenuItem(*) FOR UPDATE (position, pk)` (`95`) | Two-phase offset | Yes |
| `HomepageFavorites.put` | `364-386` | `homepage_favorites` (`375`) | None (advisory-serialized full replace) | `_save_with_full_clean` | Yes |
| `EventCategory.post` | `413-430` | `position:event_category` (`417`) | None | `_save_with_full_clean` | Yes |
| `EventCategory.patch` | `442-454` | `position:event_category` if `position` (`447-448`) | `EventCategory(pk) FOR UPDATE` (`449`) | `_save_with_full_clean` | Yes |
| `EventCategory.delete` | `456-480` | None | `EventCategory(pk) FOR UPDATE` (`458`) | Savepoint `(ProtectedError, IntegrityError)` → `409` (`470-479`) | Yes |
| `EventCategory.reorder` | `486-495` | `position:event_category` (`492`) | `EventCategory(*) FOR UPDATE (position, pk)` (`95`) | Two-phase offset | Yes |
| `EventSeries.post` | `526-562` | None | `EventCategory(pk) FOR UPDATE` (`533`) | Outer `try/except IntegrityError` → `400` (`531-559`) | Yes |
| `EventSeries.patch` | `572-647` | None | `EventCategory(target) FOR UPDATE` if `category_id` (`604`) → `EventSeries(pk) FOR UPDATE` (`609`) → `EventSchedule FOR UPDATE` (`recurrence.py`) | Outer `try/except IntegrityError` → `400` (`595-644`) | Yes |
| `GalleryCollection.post` | `812-827` | `position:gallery_collection:{aud}` (`817`) | None | `_save_with_full_clean` | Yes |
| `GalleryCollection.patch` | `837-861` | `men` → `women` alphabetical if `audience`/`position` (`849-851`); none for metadata-only | `GalleryCollection(pk) FOR UPDATE` (`852`) | `_save_with_full_clean` | Yes |
| `GalleryCollection.reorder` | `882-892` | `position:gallery_collection:{aud}` (`889`) | `GalleryCollection(aud) FOR UPDATE (position, pk)` (`95`) | Two-phase offset | Yes |

- **Advisory lock implementation (`manage_views.py:61-74`)**: Uses `SELECT pg_advisory_xact_lock(%s)` with deterministic signed 64-bit SHA-256 key (`"sinadia:catalog:{scope}"`). Held automatically until outermost `COMMIT`/`ROLLBACK`. Works identically on empty and non-empty tables.
- **Deadlock freedom**: Strict DAG (`advisory (alphabetical)` → `parent row` → `child row`). One minor lock-hygiene refinement (`AUDIT-LOW-01`): `MenuItem.delete()` (`line 332`) could use `select_for_update(of=("self",))` to avoid locking the joined `MenuCategory` row during archival.

## 2. D07 Lifecycle / Archival Verification
Independently confirmed in committed `manage_views.py`:
- `MenuItem DELETE` (`328-341`): sets `is_available = False` (`200`, `action="archived"`). No physical delete.
- `EventSeries DELETE` (`649-663`): sets `status = EventSeries.Status.HIDDEN` (`200`, `action="archived"`). Schedules/exceptions preserved.
- `GalleryCollection DELETE` (`863-876`): sets `status = GalleryCollection.Status.DRAFT` (`200`, `action="archived"`). No physical delete.
- `MenuCategory` / `EventCategory DELETE` (`211-235`, `456-480`): returns `409 Conflict` if referenced by items/schedules (including concurrent race via savepoint `ProtectedError`/`IntegrityError` catch).
- `EditorialBlock DELETE` (`909`) & `PublicSiteSettings DELETE` (`933`): `DELETE` excluded from `http_method_names` → `405 Method Not Allowed`.

## 3. PostgreSQL 18 Concurrency Tests Audit (`backend/apps/catalog/tests/test_management_api.py:557-903`)
- Uses `TransactionTestCase` (`line 557`) so transactions commit to PostgreSQL 18 and are visible across connections.
- `_run_two_concurrent()` (`lines 573-613`) spawns 2 threads, calls `connections.close_all()` before/after, queries `SELECT pg_backend_pid()` on each thread, asserts `backend_pids[0] != backend_pids[1]`, synchronizes via `threading.Barrier(2)`, and enforces `join(timeout=20)` + `assertFalse(t.is_alive())` to detect deadlocks.
- **11 meaningful PostgreSQL concurrency tests executed and passed in this audit**:
  1. `test_med02_concurrent_auto_position_on_empty_table`
  2. `test_med02_concurrent_auto_position_same_scope_non_empty`
  3. `test_med02_concurrent_auto_position_independent_scopes`
  4. `test_med03_concurrent_homepage_favorites_put_empty_and_non_empty`
  5. `test_med04_concurrent_child_insert_vs_category_delete`
  6. `test_patch_menu_item_category_vs_target_category_delete`
  7. `test_patch_menu_item_position_vs_concurrent_reorder_and_create`
  8. `test_patch_event_series_category_vs_target_category_delete`
  9. `test_patch_menu_category_position_vs_reorder`
  10. `test_patch_event_category_position_vs_reorder`
  11. `test_patch_gallery_collection_audience_vs_reorder_and_audience_change`
