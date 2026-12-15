# PR06 Medium Finding Remediation Report — `PR06-AUD-MED-01`

- **Repository**: `MahanMzi-git/cafe-menu-events`
- **Branch**: `ali_06_backend_ci_and_media_ops`
- **Worktree**: `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr06`
- **Base Commit**: `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`
- **Finding Addressed**: `PR06-AUD-MED-01` (sole finding in scope from `docs/verification/pr06/PR06_INDEPENDENT_AUDIT.md`)
- **Date**: `2026-12-15` (`Asia/Tehran`)
- **Git Status**: Unstaged, uncommitted, unpushed, no PR created, no merge occurred

---

## 1. Exact Files Changed by This Remediation

Only two existing PR06 untracked files were updated, plus this new remediation report:

1. `backend/apps/catalog/media_cleanup.py` (`L775-L824`) — Added per-file fresh five-location database reference check immediately before each `target_resolved.unlink()` inside `run_purge_quarantine()`, with `finally:` manifest persistence for already-unlinked entries.
2. `backend/apps/catalog/tests/test_media_cleanup.py` (`L565-L668`) — Added two focused regression tests covering mid-run reference creation across multiple candidates and mid-run database failure during the final per-file check.
3. `docs/verification/pr06/PR06_MEDIUM_FINDING_REMEDIATION.md` *(this report)* — New remediation report; `PR06_VERIFICATION_REPORT.md`, `PR06_INDEPENDENT_AUDIT.md`, all prior PR01–PR05 reports, and `plans/` remain untouched.

Zero changes to unrelated backend code, public website files, public APIs, dependencies, migrations, workflows, or `main`.

---

## 2. Implementation Explanation

Previously, `run_purge_quarantine()` called `collect_referenced_upload_paths()` once at `L658` before scanning quarantine batches and then unlinked every candidate in `purge_plan` without re-querying the database.

In the remediated `run_purge_quarantine()` (`media_cleanup.py:775-824`):

1. **Per-file final five-location DB re-check (`L777-L788`)**:
   - Immediately before unlinking each candidate in `purge_plan`, `fresh_refs = collect_referenced_upload_paths(effective_media_url)` queries all five catalog reference locations (`MenuItem.image`, active & retired `EventSchedule.image`, `EventOccurrenceException.overrides["image"]`, `GalleryCollection.image`, and `GalleryItem.image`).
   - If `rel_path in fresh_refs.referenced_paths`, the file is **not unlinked**; it is recorded in `report.skipped_referenced`, incremented in `report.referenced_files`, logged in `report.warnings`, and skipped (`continue`) while remaining intact in quarantine and in `manifest.json`.
   - If any database query raises `DatabaseError` (or any unexpected exception), `collect_referenced_upload_paths()` raises `MediaCleanupDatabaseError`, immediately aborting the loop without unlinking the affected candidate or any subsequent unverified candidate.
2. **Preserved filesystem & policy invariants (`L790-L796`)**:
   - Dry-run remains the default (`if not apply or not purge_plan: return report` at `L772`).
   - Hard `72`-hour minimum unused period and `72`-hour minimum quarantine retention (`144` hours total) remain unchanged.
   - `--max-files` circuit breaker (`L763-L770`) remains enforced before any unlink begins.
   - Path confinement (`target_resolved.is_relative_to(batch_resolved)`) and non-symlink regular-file checks (`os.lstat` + `stat.S_ISREG`) run immediately before `target_resolved.unlink()`.
3. **Crash-safe manifest update (`finally:` block at `L801-L822`)**:
   - If candidate #1 was verified and unlinked and candidate #2 aborts on a database failure, `finally:` updates `manifest.json` only for `deleted_by_manifest` (removing candidate #1) while keeping candidate #2 and all unverified candidates tracked in `manifest.json` and intact on disk.

---

## 3. Concurrency Analysis & Limitations (Clarified)

A fresh per-file five-location database check narrows the staleness window compared to checking once before scanning all quarantine batches, but **it does NOT eliminate every theoretical concurrency window before `target_resolved.unlink()` executes**:

- **Multi-query `READ COMMITTED` snapshot window**:
  - `collect_referenced_upload_paths()` executes **five separate ORM queries** (`MenuItem`, `EventSchedule`, `EventOccurrenceException`, `GalleryCollection`, and `GalleryItem`).
  - Under PostgreSQL's default `READ COMMITTED` isolation level, each of those five queries may observe a **different database snapshot**.
  - Consequently, a reference inserted into a model after that model's query has already completed—but while the remaining queries are still running—may not be observed by that per-file check.
  - Therefore, the residual TOCTOU window is **not** limited to a sub-millisecond interval between the final `SELECT` and `unlink()`; it spans from the start of the first query in `collect_referenced_upload_paths()` through the remaining queries and up to `target_resolved.unlink()`.
- **Why practical risk remains low for Sinadia**:
  - Any file eligible for `--purge-quarantine` has already been absent from `MEDIA_ROOT/uploads/` for at least 72 hours (144 hours total since last modification). Normal staff uploads always generate fresh `uuid4` filenames and cannot reuse a quarantined path, and unauthenticated users cannot create media references.
  - Because `run_purge_quarantine()` only unlinks files inside external quarantine (never live `MEDIA_ROOT/uploads/`), concurrent new uploads cannot collide with purge targets.
- **Required operational coordination (zero schema/architecture change)**:
  - Permanent quarantine purge (`cleanup_abandoned_media --purge-quarantine --apply`) **must not overlap** with `pg_restore`, manual SQL reference modifications, or another `cleanup_abandoned_media` (quarantine or purge) process.
  - If PR07 introduces a host-level maintenance lock (e.g., `flock`), **every relevant maintenance operation** (`--quarantine`, `--purge-quarantine`, `pg_restore`, and any scripted SQL maintenance) must explicitly acquire and honor that same lock. A host-level lock only serializes processes that participate in it; it does **not** protect against operations that do not acquire the lock (such as ad-hoc manual `psql` edits or concurrent web/API writes).
- **Explicit non-goals in PR06**:
  - No Redis, no new database models, no migrations, no broad application-level locking, and no unrelated implementation changes are introduced here.
- **Future application-level option (deferred beyond PR06 zero-migration scope)**:
  - If strict database-enforced serialization is ever required in a future PR, the appropriate mechanism is a dedicated `MediaAsset` lifecycle table (`active` → `quarantined` → `purged`) with row-level locking (`SELECT ... FOR UPDATE`) and referential checks rejecting references to `quarantined`/`purged` assets.

---

## 4. Test Commands & Results

Executed against isolated disposable PostgreSQL `18.6` (`127.0.0.1:55447`, database `sinadia_pr06_test`, `DJANGO_SETTINGS_MODULE=config.settings.test`):

| Suite | Python | Exact Command | Exit | Result |
|---|---|---|---|---|
| Media cleanup suite | `3.14.7` | `python backend/manage.py test apps.catalog.tests.test_media_cleanup --noinput --verbosity 2` | `0` | **`11 / 11` passed** in `0.558s` (`0` failed, `0` skipped) |
| Media cleanup suite | `3.12.4` | `python backend/manage.py test apps.catalog.tests.test_media_cleanup --noinput --verbosity 2` | `0` | **`11 / 11` passed** in `0.573s` (`0` failed, `0` skipped) |
| System & migration checks | `3.14.7` | `python backend/manage.py check && python backend/manage.py makemigrations --check --dry-run` | `0` | `System check identified no issues (0 silenced).` / `No changes detected` |
| Full backend regression | `3.14.7` | `python backend/manage.py test apps.health apps.accounts apps.catalog --noinput --verbosity 1` | `0` | **`164 / 164` passed** in `93.678s` (`0` failed, `0` skipped) |

### New Regression Tests Verified
- `test_pr06_aud_med_01_reference_created_after_initial_scan_skips_file_and_purges_others`:
  - Verifies 3 quarantined candidates (`rel_1`, `rel_2`, `rel_3`), injects a DB reference to `rel_2` after the initial scan and after `rel_1` is checked, asserts `collect_referenced_upload_paths` ran `4` times (`1` scan + `3` per-file checks), `rel_1` and `rel_3` are purged (`deleted_count == 2`), `rel_2` is skipped (`skipped_referenced == [rel_2]`), remains on disk in quarantine, and remains in `manifest.json`.
- `test_pr06_aud_med_01_db_failure_during_final_per_file_check_aborts_unverified_candidates`:
  - Verifies 3 quarantined candidates where `rel_1` passes and is deleted, `rel_2` triggers `MediaCleanupDatabaseError` during its final per-file check, and asserts `MediaCleanupDatabaseError` propagates while both `rel_2` (failed check) and `rel_3` (subsequent unverified candidate) remain untouched on disk and tracked in `manifest.json`.

---

## 5. Remaining Risks & Confirmations

- **Remaining risks**: Residual TOCTOU window spanning the five separate `READ COMMITTED` ORM queries in `collect_referenced_upload_paths()` through `target_resolved.unlink()` (mitigated operationally by never overlapping permanent purge with `pg_restore`, manual SQL reference modifications, or another cleanup/purge run; any host-level maintenance lock introduced in PR07 must be honored by all participating maintenance operations and does not protect operations that do not acquire it).
- **Confirmations**: No unrelated functionality modified; no public website or API changes; no Redis or new dependencies; no migrations; no staging, commit, push, PR creation, or merge; `main` and `plans/` untouched.

Stopping here to wait for independent review.
