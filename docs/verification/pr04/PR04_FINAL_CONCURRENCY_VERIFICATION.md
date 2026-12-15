# PR04 — Final Critical Concurrency Verification

- **Repository**: `MahanMzi-git/cafe-menu-events`
- **Worktree**: `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr04`
- **Branch**: `ali_04_staff_auth_and_management_api`
- **Base Commit (`origin/main`)**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0`
- **Mode**: Strictly Read-Only Verification (zero source edits, zero staging/commits/pushes/PRs/merges)
- **Date**: 2026-12-13

---

## 1. MED-04 — Deferred Foreign-Key Race Analysis

### Relevant PostgreSQL Constraint Definitions
Django creates every `ForeignKey` on PostgreSQL with `DEFERRABLE INITIALLY DEFERRED`, and `MenuItem.position` explicitly declares `deferrable=models.Deferrable.DEFERRED` (`backend/apps/catalog/models.py:110-114`):
- `catalog_menuitem.category_id`: `FOREIGN KEY (category_id) REFERENCES catalog_menucategory(id) DEFERRABLE INITIALLY DEFERRED`
- `catalog_eventschedule.category_id`: `FOREIGN KEY (category_id) REFERENCES catalog_eventcategory(id) DEFERRABLE INITIALLY DEFERRED`
- `catalog_menuitem.position`: `UNIQUE (position) DEFERRABLE INITIALLY DEFERRED` (`menu_item_position_uniq`)

**Critical PostgreSQL rule**: A nested `with transaction.atomic():` creates a PostgreSQL `SAVEPOINT`, and `RELEASE SAVEPOINT` does **NOT** evaluate `DEFERRABLE INITIALLY DEFERRED` constraints — PostgreSQL evaluates them only at the **outermost transaction `COMMIT`** (unless `SET CONSTRAINTS ... IMMEDIATE` is explicitly executed). Therefore, a nested `try: with transaction.atomic(): category.delete() except IntegrityError:` catches Django's immediate `ProtectedError` (Python-level collector check) and immediate DB errors, **not** deferred FK failures at outermost `COMMIT`.

### Verification of the 4 Inspected `POST` / `DELETE` Methods (`backend/apps/catalog/manage_views.py`)
- `ManageMenuCategoryDetailView.delete()` (`lines 209-233`):
  - Enters `with transaction.atomic():` (`210`), locks `MenuCategory(pk)` with `select_for_update()` (`211`), checks `category.items.count() > 0` → `409` (`212-220`), executes `category.delete()` inside a nested savepoint catching `(ProtectedError, IntegrityError)` → `409` (`222-232`).
- `ManageEventCategoryDetailView.delete()` (`lines 442-466`):
  - Identical structure on `EventCategory(pk)` (`444`), `category.schedules.count() > 0` (`445-453`), and `category.delete()` (`455-465`).
- `ManageMenuItemListCreateView.post()` (`lines 277-294`):
  - Wraps `with transaction.atomic():` inside `try ... except IntegrityError:` (`280-292`), acquires `_acquire_scope_lock("position:menu_item")` (`282`), locks parent `MenuCategory(pk)` with `MenuCategory.objects.select_for_update().filter(pk=category.pk).exists()` (`285`), raises `DRFValidationError` (`400`) if missing (`286`), then inserts `MenuItem` (`289-290`).
- `ManageEventSeriesListCreateView.post()` (`lines 512-545`):
  - Inside `with transaction.atomic():` (`517`), locks parent `EventCategory(pk)` with `EventCategory.objects.select_for_update().filter(pk=data["category"].pk).exists()` (`518`), raises `DRFValidationError` (`400`) if missing (`519`), then inserts `EventSeries` + `EventSchedule` (`520-542`).

### Why Both Race Orderings Between `POST` and `DELETE` Are Safe
- **Ordering A (`POST` acquires parent `FOR UPDATE` row lock first)**:
  1. `POST` locks parent category row `X` (`line 285` / `518`), sees `exists() == True`.
  2. `DELETE` blocks on `select_for_update()` for row `X` (`line 211` / `444`).
  3. `POST` inserts child row and **commits**; deferred FK check succeeds because row `X` exists.
  4. `DELETE` unblocks under PostgreSQL `READ COMMITTED`, sees the newly committed child in `count() >= 1`, and returns **`409 Conflict`** without calling `category.delete()`.
- **Ordering B (`DELETE` acquires parent `FOR UPDATE` row lock first)**:
  1. `DELETE` locks parent category row `X` (`line 211` / `444`).
  2. `POST` blocks on `select_for_update()` for row `X` (`line 285` / `518`).
  3. `DELETE` sees `count == 0`, deletes row `X`, and **commits**.
  4. `POST` unblocks; under PostgreSQL `READ COMMITTED`, `SELECT ... FOR UPDATE` on a committed-deleted row returns **0 rows** (`exists() == False`). `POST` raises `DRFValidationError` (`400`) *before* any child `INSERT`, so no deferred FK violation occurs at `COMMIT`.

### CRITICAL GAP DISCOVERED ON `PATCH` WRITE PATHS (Outermost `COMMIT` Escape Still Possible)
While `POST` vs. `DELETE` is strictly serialized and safe, **two `PATCH` write paths bypass parent-category locking and outermost-`COMMIT` `IntegrityError` handling**:
1. **`ManageMenuItemDetailView.patch()` (`manage_views.py:304-314`)**:
   - Line 309 locks `MenuItem` and its *current* category (`select_for_update().select_related("category")`), **not** a *new* target `category_id` supplied in `PATCH`.
   - If `PATCH` moves an item to an empty category `Y` concurrently with `DELETE /menu-categories/Y/`, neither blocks the other: `DELETE` can pass `count == 0` and commit, and `PATCH` then fails at **outermost `COMMIT`** with an uncaught deferred FK `IntegrityError` → **`HTTP 500`** (or vice versa, `DELETE` fails at outermost `COMMIT` with uncaught deferred FK `IntegrityError` → **`HTTP 500`**).
   - Additionally, `PATCH` allows modifying `MenuItem.position` (`Deferrable.DEFERRED`) without `_acquire_scope_lock("position:menu_item")` and without catching `IntegrityError` outside `with transaction.atomic():`, so a duplicate-position collision escapes at outermost `COMMIT` as **`HTTP 500`**.
2. **`ManageEventSeriesDetailView.patch()` (`manage_views.py:578-586`)**:
   - Line 584 fetches the target `EventCategory` via `EventCategory.objects.get(pk=...)` **without `select_for_update()`**, leaving the identical deferred FK race against `DELETE /event-categories/<target_id>/` at outermost `COMMIT` → **`HTTP 500`**.

---

## 2. MED-02 / MED-03 — Advisory Lock Completeness Table

| Write Endpoint (`manage_views.py`) | Lines | Advisory Lock Scope | Transaction Boundary | Lock Acquisition Order | Status |
|---|---|---|---|---|---|
| `ManageMenuCategoryListCreateView.post` | `171-180` | `position:menu_category` | `transaction.atomic()` | Advisory lock → `_next_position` → insert | **PASS** |
| `ManageMenuCategoryReorderView.post` | `242-246` | `position:menu_category` | `_atomic_reorder` `atomic()` | Advisory lock → `select_for_update` (`position, pk`) | **PASS** |
| `ManageMenuCategoryDetailView.patch` | `201-205` | **None** | `transaction.atomic()` | `select_for_update(pk)` only | **GAP** (if `position` patched) |
| `ManageMenuItemListCreateView.post` | `280-292` | `position:menu_item` | `try` + `transaction.atomic()` | Advisory lock → `MenuCategory` `FOR UPDATE` → `_next_position` → insert | **PASS** |
| `ManageMenuItemReorderView.post` | `338-342` | `position:menu_item` | `_atomic_reorder` `atomic()` | Advisory lock → `select_for_update` (`position, pk`) | **PASS** |
| `ManageMenuItemDetailView.patch` | `308-312` | **None** | `transaction.atomic()` | `MenuItem` + old `MenuCategory` `FOR UPDATE` | **GAP** (deferred `position` & new `category_id`) |
| `ManageHomepageFavoritesView.put` | `374-385` | `homepage_favorites` | `transaction.atomic()` | Advisory lock → validate IDs → delete all → insert | **PASS** |
| `ManageEventCategoryListCreateView.post` | `404-413` | `position:event_category` | `transaction.atomic()` | Advisory lock → `_next_position` → insert | **PASS** |
| `ManageEventCategoryReorderView.post` | `475-479` | `position:event_category` | `_atomic_reorder` `atomic()` | Advisory lock → `select_for_update` (`position, pk`) | **PASS** |
| `ManageEventCategoryDetailView.patch` | `434-438` | **None** | `transaction.atomic()` | `select_for_update(pk)` only | **GAP** (if `position` patched) |
| `ManageGalleryCollectionListCreateView.post` | `789-797` | `position:gallery_collection:{audience}` | `transaction.atomic()` | Advisory lock → `_next_position` → insert | **PASS** |
| `ManageGalleryCollectionReorderView.post` | `853-857` | `position:gallery_collection:{audience}` | `_atomic_reorder` `atomic()` | Advisory lock → `select_for_update` (`position, pk`) | **PASS** |
| `ManageGalleryCollectionDetailView.patch` | `815-827` | `sorted({old_aud, new_aud})` | `transaction.atomic()` | Advisory lock(s) → `select_for_update(pk)` | **MINOR TOCTOU** (`collection.audience` read at `812` before lock) |

### Deadlock Analysis
- Across `POST` and `reorder` paths: lock order is strictly `advisory lock → row lock(s) ordered by (position, pk)`, so **no deadlock cycle exists** between creates and reorders.
- Across `ManageMenuItemListCreateView.post` (`advisory("position:menu_item") → MenuCategory FOR UPDATE`) vs. `ManageMenuCategoryDetailView.delete` (`MenuCategory FOR UPDATE` only): `delete` never acquires `advisory("position:menu_item")`, so **no deadlock cycle exists**.
- In `ManageGalleryCollectionDetailView.patch` (`lines 816-818`): locking `sorted(GalleryCollection.Audience.values)` whenever `"audience" in serializer.validated_data` eliminates the stale-audience TOCTOU from line `812` while keeping alphabetical lock order (`men` → `women`).

---

## 3. PostgreSQL Concurrency-Test Validity (`backend/apps/catalog/tests/test_management_api.py:557-712`)

All five tests live in `ManagementPostgreSQLConcurrencyTests(TransactionTestCase)` and share `_run_two_concurrent(fn_a, fn_b)` (`lines 573-598`):

```python
def _run_two_concurrent(self, fn_a, fn_b):
    barrier = threading.Barrier(2)
    ...
    def worker(idx, fn):
        try:
            connections.close_all()
            client = APIClient()
            client.force_login(self.staff)
            barrier.wait(timeout=10)
            results[idx] = fn(client)
        finally:
            connections.close_all()
```

| Test Method | `TransactionTestCase`? | Independent PG Connections? | Synchronization | Invariant Asserted | Fails Against Original Code? |
|---|---|---|---|---|---|
| `test_med02_concurrent_auto_position_on_empty_table` (`600-609`) | Yes | Yes (2 threads, thread-local `connections` + `close_all()`) | `threading.Barrier(2)` | Both `201`, positions `[1, 2]` | Yes (both read `None` → both insert `1` → `IntegrityError`) |
| `test_med02_concurrent_auto_position_same_scope_non_empty` (`611-629`) | Yes | Yes (2 independent PG connections) | `threading.Barrier(2)` | Both `201`, positions `[1, 2, 3]` | Yes (both read `max=1` → both insert `2` → `IntegrityError`) |
| `test_med02_concurrent_auto_position_independent_scopes` (`631-659`) | Yes | Yes (2 independent PG connections) | `threading.Barrier(2)` | Both `201`, `women` pos `1` & `men` pos `1` | Yes (actually caught DRF `UniqueTogetherValidator` `400`!) |
| `test_med03_concurrent_homepage_favorites_put_empty_and_non_empty` (`661-690`) | Yes | Yes (2 independent PG connections) | `threading.Barrier(2)` | Both `200`, final state equals complete `payload_a` or `payload_b` (no mix) | Yes (concurrent delete+insert collides on `(group, position)`) |
| `test_med04_concurrent_child_insert_vs_category_delete` (`692-712`) | Yes | Yes (2 independent PG connections) | `threading.Barrier(2)` | No `500`; either (`200` del + `400` ins) or (`409` del + `201` ins) | **Proven empirically**: first run reproduced deferred FK `IntegrityError` on `catalog_menuitem_category_id`! |

- **Evidence of real overlap**: During remediation testing, `test_med04_concurrent_child_insert_vs_category_delete` genuinely reproduced PostgreSQL's `IntegrityError: insert or update on table "catalog_menuitem" violates foreign key constraint ... Key (category_id)=(125) is not present in table "catalog_menucategory"`, proving real two-connection transaction overlap.
- **Minor test enhancement note**: Explicitly capturing `SELECT pg_backend_pid()` in `_run_two_concurrent` and asserting `pids[0] != pids[1]` would make connection independence self-verifying in test assertions too.

---

## 4. Final Git Safety Verification

Verified directly in `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr04`:
- **Branch**: `ali_04_staff_auth_and_management_api`
- **HEAD**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0` (`== origin/main`)
- **Staged files**: `0`
- **Commits / pushes / PRs / merges**: `0`
- **Protected public website & public API (`src/`, `public/`, `backend/apps/catalog/{models,views,serializers,urls}.py`, `migrations/`)**: `0` files modified
- **`git diff --check`**: exit `0`

---

## 5. Final Verdict

**`ADDITIONAL FIX REQUIRED`**

### Exact Remaining Fixes Required (Small, Surgical, ~20 lines total)
1. **`ManageMenuItemDetailView.patch()` (`backend/apps/catalog/manage_views.py:304-314`)**:
   - Wrap `with transaction.atomic():` in `try ... except IntegrityError:` (for deferred `MenuItem.position` and deferred FK).
   - Acquire `_acquire_scope_lock("position:menu_item")` if `"position" in serializer.validated_data`.
   - If `"category" in serializer.validated_data`, lock target `MenuCategory` via `MenuCategory.objects.select_for_update().filter(pk=new_cat.pk).exists()` (returning `400` if deleted concurrently) before saving.
2. **`ManageEventSeriesDetailView.patch()` (`backend/apps/catalog/manage_views.py:578-586`)**:
   - Lock target `EventCategory` via `EventCategory.objects.select_for_update().get(pk=int(payload["category_id"]))` so moving an event series to another category serializes cleanly with `ManageEventCategoryDetailView.delete()`.
3. **`ManageMenuCategoryDetailView.patch()` (`201-205`) & `ManageEventCategoryDetailView.patch()` (`434-438`)**:
   - Acquire `_acquire_scope_lock("position:menu_category")` / `_acquire_scope_lock("position:event_category")` when `"position" in serializer.validated_data`.
4. **`ManageGalleryCollectionDetailView.patch()` (`815-820`)**:
   - When `"audience" in serializer.validated_data`, lock `sorted(GalleryCollection.Audience.values)` so stale pre-transaction `collection.audience` cannot miss the current audience scope.
5. **Add `pg_backend_pid()` distinctness assertion** in `_run_two_concurrent` (`test_management_api.py:573-598`) and a concurrent `PATCH category_id` vs. `DELETE category` test.
