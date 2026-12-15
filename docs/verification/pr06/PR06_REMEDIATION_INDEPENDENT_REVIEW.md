# PR06-AUD-MED-01 — Independent Read-Only Remediation Review

- **Repository:** `MahanMzi-git/cafe-menu-events`
- **Worktree:** `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr06`
- **Branch:** `ali_06_backend_ci_and_media_ops`
- **Base Commit:** `dc65733f9daf40d81a158e0f63041c4a71bfb2ea` (`HEAD` and `origin/main` identical)
- **Review Mode:** Strictly read-only (no existing files, code, tests, or historical reports modified; nothing staged, committed, pushed, or merged)
- **Reviewed Remediation:** `PR06-AUD-MED-01` from `docs/verification/pr06/PR06_INDEPENDENT_AUDIT.md`

---

## Final Verdict

**`APPROVED WITH NON-BLOCKING NOTES`**

The `PR06-AUD-MED-01` remediation resolves the confirmed Medium finding in `run_purge_quarantine()` by moving to a fresh, complete, five-location database-reference check immediately before each individual permanent `unlink()`, with fail-closed abort on database errors, atomic manifest flushing of already-purged entries in a `finally:` block, genuine PostgreSQL regression tests, and an honest residual-TOCTOU analysis. Two minor non-blocking notes (`REV-LOW-01` and `REV-LOW-02`) are documented below; neither blocks commit or PR creation.

---

## 1. Criterion-by-Criterion Verification

### 1.1 Fresh Per-File Reference Check Immediately Before `unlink()` — PASS

- **File:** `backend/apps/catalog/media_cleanup.py` (`L775-L802`)
- **Verified behavior:**
  - `run_purge_quarantine()` performs an initial scan-level five-location reference check at `L658` (to populate accurate dry-run counts and skip already-referenced candidates before entering the apply loop).
  - Inside `if apply:` (`L772`), inside `try:` (`L775`), for every `(rel_path, target_resolved, manifest_path)` in `purge_targets` (`L777`):
    1. Calls `fresh_refs = collect_referenced_upload_paths(effective_media_url)` (`L782`) immediately before unlinking that specific file.
    2. If `rel_path in fresh_refs` (`L783`), increments `report.referenced_files += 1`, appends `rel_path` to `report.skipped_referenced`, records a clear warning in `report.warnings`, and executes `continue` (`L784-L789`) without touching the file.
    3. Re-verifies confinement under `quarantine_root` (`L791-L793`) and `os.lstat(target_resolved)` non-symlink regular-file invariants (`L795-L797`).
    4. Executes `target_resolved.unlink()` (`L798`) and records `deleted_by_manifest[manifest_path].add(rel_path)` (`L799-L800`).

### 1.2 Complete Five-Location Reference Coverage — PASS

- **File:** `backend/apps/catalog/media_cleanup.py` (`L181-L236`)
- **Verified behavior:** `collect_referenced_upload_paths()` queries all five persisted catalog reference locations on every call:
  1. `MenuItem.objects.exclude(image="").values_list("image", flat=True)` (`L210-L212`)
  2. `EventSchedule.objects.exclude(image="").values_list("image", flat=True)` (`L214-L216`) — includes both active and retired (`is_retired=True`), hidden, and draft schedules because no status/visibility filter is applied.
  3. `EventOccurrenceException.objects.values_list("overrides", flat=True)` (`L217-L221`) — extracts `overrides["image"]` whenever `overrides` is a `dict` with a non-empty string `"image"`.
  4. `GalleryCollection.objects.exclude(image="").values_list("image", flat=True)` (`L223-L225`)
  5. `GalleryItem.objects.exclude(image="").values_list("image", flat=True)` (`L226-L227`)
- Every URL is normalized through `extract_managed_upload_relpath()` (`L153-L178`), enforcing `uploads/` prefix and rejecting traversal/invalid paths safely.

### 1.3 Fail-Closed Database Exception Handling — PASS

- **Files:**
  - `backend/apps/catalog/media_cleanup.py` (`L228-L233`, `L775-L822`)
  - `backend/apps/catalog/management/commands/cleanup_abandoned_media.py` (`L118-L119`)
- **Verified behavior:**
  - Any `Exception` raised during any of the five ORM queries in `collect_referenced_upload_paths()` is wrapped and raised as `MediaCleanupDatabaseError` (`L228-L233`).
  - Because `fresh_refs = collect_referenced_upload_paths(effective_media_url)` (`L782`) executes **before** `target_resolved.unlink()` (`L798`), an exception aborts the loop immediately: neither the current candidate nor any subsequent unverified candidate is unlinked.
  - The management command catches `MediaCleanupError` (parent of `MediaCleanupDatabaseError`) and raises `CommandError(str(exc))` (`cleanup_abandoned_media.py:118-119`), ensuring a non-zero exit code and no misleading success report.

### 1.4 Selective Preservation of Newly Referenced Candidates — PASS

- **File:** `backend/apps/catalog/media_cleanup.py` (`L783-L789`)
- **Verified behavior:**
  - When a candidate becomes referenced after the initial scan, `L783-L789` preserves the file on disk, leaves its manifest entry intact (it is never added to `deleted_by_manifest`), records it in `report.skipped_referenced` and `report.warnings`, and continues processing subsequent unreferenced candidates cleanly.

### 1.5 Manifest Persistence on Partial Deletion and Exceptional Exits — PASS (with Low Note `REV-LOW-01`)

- **File:** `backend/apps/catalog/media_cleanup.py` (`L774-L822`)
- **Verified behavior:**
  - `deleted_by_manifest: dict[Path, set[str]] = {}` (`L774`) accumulates only entries whose `target_resolved.unlink()` (`L798`) succeeded.
  - The `finally:` block (`L802-L822`) iterates `deleted_by_manifest.items()`, reads each affected `manifest.json`, removes only the `deleted_rel_paths` set, and atomically replaces the manifest via `tmp_manifest = manifest_path.with_suffix(".json.tmp")` + `os.replace(tmp_manifest, manifest_path)` (`L814-L820`).
  - If all files in a batch were purged (`not remaining`), the manifest is removed (`manifest_path.unlink()`, `L822`). If any files remain (including newly referenced files or unverified files left behind after a DB error), the manifest stays accurate and consistent with disk state.
- **Non-blocking note (`REV-LOW-01`):** If an unexpected `OSError` occurs *inside* the `finally:` block while rewriting `manifest.json` after a `MediaCleanupDatabaseError` was raised in `try:`, Python would replace the active `MediaCleanupDatabaseError` with the `OSError`. Likelihood is very low (the manifest directory was already verified writable and readable), and no unverified files are deleted in either case.

### 1.6 Preserved Safety Invariants — PASS

Independently verified unchanged in `backend/apps/catalog/media_cleanup.py` and `backend/apps/catalog/management/commands/cleanup_abandoned_media.py`:
- **Dry-run default:** `apply: bool = False` (`media_cleanup.py:617`, `L772`).
- **Explicit `--apply` gate:** required to mutate disk (`cleanup_abandoned_media.py:95-98`).
- **72-hour quarantine retention floor:** `MIN_QUARANTINE_RETENTION_HOURS = 72` (`media_cleanup.py:46`, enforced at `L641`).
- **`--max-files` circuit breaker:** `MAX_FILES_UPPER_BOUND = 500`, aborting before any deletion when eligible count exceeds limit (`L763-L770`).
- **Path confinement & symlink protections:** external `quarantine_root` validated outside `MEDIA_ROOT` (`L279-L333`), per-file confinement re-check (`L791-L793`), and `os.lstat` symlink/regular-file check (`L795-L797`).

### 1.7 Regression Test Genuineness — PASS (with Low Note `REV-LOW-02`)

- **File:** `backend/apps/catalog/tests/test_media_cleanup.py` (`L565-L668`)
- **Inspected assertions and mocks:**
  1. `test_pr06_aud_med_01_reference_created_after_initial_scan_skips_file_and_purges_others` (`L569-L623`):
     - Seeds 3 aged quarantined files (`rel_1`, `rel_2`, `rel_3`) in one batch manifest.
     - Wraps the **real** `media_cleanup.collect_referenced_upload_paths` via a spy (`L587-L601`). On call `#3` (the per-file check for `rel_2`, after initial scan `#1` and `rel_1` check `#2`), inserts a real PostgreSQL `MenuItem` row pointing to `/media/<rel_2>` and delegates to the real `original_collect(media_url)`.
     - Asserts `call_count["n"] == 4` (1 initial + 3 per-file), `report.deleted_count == 2`, `report.skipped_referenced == [rel_2]`, `rel_1` and `rel_3` removed from disk, `rel_2` still present on disk, and `manifest.json` contains exactly `[rel_2]`.
     - **Assessment:** Genuine end-to-end PostgreSQL reproduction of the race window.
  2. `test_pr06_aud_med_01_db_failure_during_final_per_file_check_aborts_unverified_candidates` (`L625-L668`):
     - Seeds 3 aged quarantined files (`rel_1`, `rel_2`, `rel_3`).
     - Calls real `original_collect` on calls `#1` (initial scan) and `#2` (`rel_1`), then raises `MediaCleanupDatabaseError("simulated DB failure during per-file recheck")` on call `#3` (`rel_2`).
     - Asserts `MediaCleanupDatabaseError` propagates out of `run_purge_quarantine()`, `call_count["n"] == 3` (never proceeds to `rel_3`), `rel_1` deleted, `rel_2` and `rel_3` remain untouched on disk, and `manifest.json` was flushed to exactly `[rel_2, rel_3]`.
     - **Assessment:** Genuine reproduction of partial-purge abort + manifest flush consistency.
- **Non-blocking note (`REV-LOW-02`):** The DB-failure test raises `MediaCleanupDatabaseError` directly from the spy rather than a raw Django `DatabaseError` inside an ORM queryset. Raw `DatabaseError` -> `MediaCleanupDatabaseError` conversion inside `collect_referenced_upload_paths()` is already independently tested in `test_database_failure_aborts_cleanly_without_file_changes` (`test_media_cleanup.py:428-L459`), so combined coverage is complete.

### 1.8 Residual TOCTOU Limitation & Operational Coordination — PASS

- **File:** `docs/verification/pr06/PR06_MEDIUM_FINDING_REMEDIATION.md` (`Section 3`)
- **Assessment:**
  - Honestly documents that a fresh per-file `SELECT` eliminates the multi-file batch window (reducing the gap to sub-millisecond `SELECT` -> `unlink()`) without falsely claiming zero theoretical TOCTOU risk.
  - Correctly notes that normal admin upload flows generate fresh UUID filenames and never reference files already quarantined under an external `quarantine_root`, so the only realistic concurrent actor is an out-of-band `pg_restore` or manual SQL reference edit.
  - Proposed operational coordination (run `--purge-quarantine --apply` outside backup/restore windows or under a PR07 host-level maintenance `flock` lock) is proportionate and appropriate for Sinadia's architecture without introducing unnecessary DB table locks or Redis.

### 1.9 Complete PR06 Diff Hygiene — PASS

- Verified `git diff --stat` and `git diff --check`:
  - `git diff --check` exited `0` (zero whitespace errors).
  - Tracked modified files remain the exact same 8 files verified in `PR06_INDEPENDENT_AUDIT.md` (zero unintended changes to public frontend `src/`, `public/`, `admin-panel/`, migrations, or public APIs):
    1. `.github/workflows/pages.yml`
    2. `backend/apps/catalog/media_upload.py`
    3. `backend/apps/catalog/tests/test_media_upload.py`
    4. `backend/config/settings.py`
    5. `backend/config/tests.py`
    6. `package-lock.json`
    7. `package.json`
    8. `vite.config.ts`
  - Only `backend/apps/catalog/media_cleanup.py`, `backend/apps/catalog/tests/test_media_cleanup.py`, and the new remediation report `docs/verification/pr06/PR06_MEDIUM_FINDING_REMEDIATION.md` were touched by the remediation.

### 1.10 Git State, Branch Identity & Preservation — PASS

- **PR06 worktree (`cafe-menu-events-pr06`):**
  - Branch: `ali_06_backend_ci_and_media_ops`
  - `HEAD`: `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`
  - `origin/main`: `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`
  - Staged files: `0` (`git diff --cached --stat` empty)
- **Main worktree (`cafe-menu-events`):**
  - Branch: `main` at `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`, untouched.
  - `plans/` directory and all historical verification reports (`docs/verification/pr02..pr05` and prior `pr06` reports) preserved unmodified.

---

## 2. Independent Test Re-Run Evidence (PostgreSQL 18.6)

Re-executed `apps.catalog.tests.test_media_cleanup` independently against a disposable PostgreSQL `18.6` instance (`127.0.0.1:55447`) across both supported Python versions:

| Runtime | Command | Result | Duration |
| :--- | :--- | :--- | :--- |
| Python `3.14.7` (`.venv`) | `python manage.py test apps.catalog.tests.test_media_cleanup --verbosity=2` | **11 / 11 PASSED** (`OK`, exit `0`) | `0.565s` |
| Python `3.12.4` (`venv-py312`) | `python manage.py test apps.catalog.tests.test_media_cleanup --verbosity=2` | **11 / 11 PASSED** (`OK`, exit `0`) | `0.574s` |

Both new `PR06-AUD-MED-01` regression tests passed on both Python `3.14.7` and Python `3.12.4`, alongside all 9 pre-existing media cleanup tests.

---

## 3. Summary of Remaining Notes

| ID | Severity | Location | Summary | Blocking? |
| :--- | :--- | :--- | :--- | :--- |
| `REV-LOW-01` | Low | `backend/apps/catalog/media_cleanup.py:802-822` | An `OSError` while rewriting `manifest.json` inside `finally:` could mask a preceding `MediaCleanupDatabaseError` (no unverified file deletion occurs). | No |
| `REV-LOW-02` | Low | `backend/apps/catalog/tests/test_media_cleanup.py:625-668` | DB-failure test raises `MediaCleanupDatabaseError` directly rather than raw `DatabaseError` (raw `DatabaseError` wrapping is already covered at `L428-L459`). | No |

---

## Final Determination

**`APPROVED WITH NON-BLOCKING NOTES`**
