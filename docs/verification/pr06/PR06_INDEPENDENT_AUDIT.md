# PR06 Independent Final Code Audit Report

- **Repository**: `MahanMzi-git/cafe-menu-events`
- **Implementation Branch**: `ali_06_backend_ci_and_media_ops`
- **Worktree Audited**: `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr06`
- **Exact Audited Commit (`HEAD` / `origin/main` / `merge-base`)**: `dc65733f9daf40d81a158e0f63041c4a71bfb2ea` (uncommitted working-tree changes on top of `dc65733`)
- **Audit Date**: `2026-12-15` (`Asia/Tehran`)
- **Audit Mode**: Strictly READ-ONLY (zero implementation, test, config, workflow, or existing report files modified; zero staging, commits, pushes, PRs, or merges)
- **Executive Verdict**: **`APPROVED WITH NON-BLOCKING NOTES`**

---

## 1. Repository Identity, Git Integrity & Full Changed-File Inventory

Independently verified via `git rev-parse`, `git diff --stat`, `git diff --cached --name-status`, `git ls-files --others --exclude-standard`, and `git diff --check`:

- **Branch & Base**: `ali_06_backend_ci_and_media_ops` at `HEAD == origin/main == merge-base == dc65733f9daf40d81a158e0f63041c4a71bfb2ea`.
- **Staged changes**: **None (`0`)**.
- **`git diff --check`**: Clean (`exit 0`, zero whitespace/conflict markers).
- **Main worktree (`C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events`)**: Untouched on `main` at `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`; `plans/handoffs/HANDOFF_backend-admin-discovery_2026-11-28.md` and local PR06 planning docs preserved.
- **Reported 28-file count verification**: **Accurate prior to this audit report** (`8` modified tracked + `20` untracked = `28`; adding this audit report makes `29` total unstaged/untracked entries in the PR06 worktree).
- **Protected-path diff check**: **Zero changes** across `src/`, `public/`, `admin-panel/`, `.github/workflows/pages.yml`, `backend/requirements/`, `backend/apps/catalog/models.py`, `backend/apps/catalog/migrations/`, `backend/apps/catalog/views.py`, `backend/apps/catalog/serializers.py`, `docs/backend-admin-audit.md`, and `docs/verification/pr01..pr05/`.

### Complete Changed-File Inventory

| # | Relative Path | Status | Plan / Approval Alignment |
|---|---|---|---|
| 1 | `backend/config/settings/base.py` | Modified | Approved (Rev. 3 allowlist #2) |
| 2 | `backend/config/settings/production.py` | Modified | Approved (Rev. 3 allowlist #3, PX-A) |
| 3 | `backend/apps/catalog/media_upload.py` | Modified | Approved (Rev. 3 allowlist #5, AUD-LOW-01/02) |
| 4 | `backend/apps/accounts/tests.py` | Modified | Approved (Rev. 3 allowlist #10) |
| 5 | `backend/apps/catalog/tests/test_media_upload.py` | Modified | Approved (Rev. 3 allowlist #8) |
| 6 | `package.json` | Modified | Approved (`PW-A`: pinned `@playwright/test@1.66.0` + `test:e2e`) |
| 7 | `package-lock.json` | Modified | Approved (`PW-A`: adds only `@playwright/test`, `playwright`, `playwright-core` `1.66.0`) |
| 8 | `vite.config.ts` | Modified | Approved (Rev. 3 allowlist #11, dev-only `/media` proxy) |
| 9 | `.github/workflows/backend-ci.yml` | Untracked | Approved (Rev. 3 allowlist #1 + Mandatory Condition #2) |
| 10 | `backend/apps/catalog/middleware.py` | Untracked | Approved (Rev. 3 allowlist #4, AUD-LOW-05) |
| 11 | `backend/apps/catalog/media_cleanup.py` | Untracked | Approved (Rev. 3 allowlist #6) |
| 12 | `backend/apps/catalog/management/commands/cleanup_abandoned_media.py` | Untracked | Approved (Rev. 3 allowlist #7) |
| 13 | `backend/apps/catalog/tests/test_media_cleanup.py` | Untracked | Approved (Rev. 3 allowlist #9) |
| 14 | `playwright.config.ts` | Untracked | Approved (`PW-A`) |
| 15 | `e2e/pr06-live-e2e.spec.ts` | Untracked | Approved (`PW-A`) |
| 16 | `docs/verification/pr06/PR06_VERIFICATION_REPORT.md` | Untracked | Approved (Required completion report) |
| 17–19 | `docs/verification/pr06/{django-pg18-py314-tests,django-pg18-py312-tests,playwright-live-e2e}.log` | Untracked | Verification evidence logs (all valid UTF-8, no BOM) |
| 20–28 | `docs/verification/pr06/screenshots/e2e-01..e2e-08*.png` (`9` PNGs) | Untracked | Verification evidence screenshots (all Pillow-verified PNGs) |
| 29 | `docs/verification/pr06/PR06_INDEPENDENT_AUDIT.md` | Untracked | This independent audit report |

---

## 2. File-by-File Code Audit Findings

- **`backend/config/settings/base.py` (`L57-73`, `L94`, `L134-135`, `L153-160`, `L190-192`)**:
  - `env_path_or_default()` (`L57-63`) properly strips whitespace and falls back to `(BASE_DIR / "media").resolve()` when `DJANGO_MEDIA_ROOT` is unset or blank (`AUD-LOW-03` resolved).
  - `MEDIA_QUARANTINE_ROOT` (`L135`) defaults to `None` (no silent fallback to `MEDIA_ROOT/.quarantine`).
  - `MediaUploadSizeLimitMiddleware` (`L94`) sits immediately before `CsrfViewMiddleware` (`L95`) as intended.
  - `CACHES["default"]` remains `LocMemCache` (`L156-160`) with clear comment documenting Redis exclusion and process-local throttling; `SESSION_ENGINE` remains `django.contrib.sessions.backends.db`.
  - `SECURE_PROXY_SSL_HEADER = None` (`L192`) and `NUM_PROXIES = 0` (`L178`) enforce fail-closed defaults (`PX-A`).
- **`backend/config/settings/production.py` (`L19-61`, `L74-77`, `L91-95`)**:
  - `required_external_media_root()` (`L19-38`) enforces mandatory non-empty `DJANGO_MEDIA_ROOT`, rejects relative paths (`not candidate.is_absolute()`), resolves symlinks via `candidate.resolve(strict=False)`, and rejects `resolved == base_resolved`, `resolved.is_relative_to(base_resolved)`, and `base_resolved.is_relative_to(resolved)` (preventing `/` or repo root as `MEDIA_ROOT`).
  - `validate_production_csrf_origins()` (`L41-61`) enforces `https` scheme, non-empty `netloc`, no `*`, no path/query/fragment/credentials.
  - `SECURE_PROXY_SSL_HEADER = None` (`L95`) explicitly enforces `PX-A`.
- **`backend/apps/catalog/middleware.py` (`L1-48`)**:
  - Narrowly scoped to `request.method == "POST"` and `request.path.rstrip("/") == "/api/v1/manage/media/upload"` (`L19`).
  - Rejects invalid/negative `CONTENT_LENGTH` (`400`) and `content_length > get_max_upload_bytes() + MULTIPART_ENVELOPE_OVERHEAD_BYTES` (`413`) with `Cache-Control: no-store` before `CsrfViewMiddleware` runs.
  - Zero information disclosure in error responses.
- **`backend/apps/catalog/media_upload.py` (`L10-41`, `L367-445`)**:
  - `AUD-LOW-01`: `_PILLOW_DECODE_ERRORS` (`L28-41`) cleanly catches `struct.error`, `zlib.error`, `EOFError`, `TypeError`, `KeyError`, `IndexError`, `OverflowError`, `ZeroDivisionError` alongside prior Pillow errors without catching `MemoryError`/`BaseException`; `isinstance(orientation, int)` (`L391`) guards EXIF orientation transpose.
  - `AUD-LOW-02`: Both `warnings.catch_warnings()` blocks removed; `_check_dimensions()` (`L377`, `L384`, `L409`) enforces `<= 4096px` and `<= 16 MP` pre-decode without global filter mutation.
- **`backend/apps/catalog/media_cleanup.py` (`L1-806`) & `cleanup_abandoned_media.py` (`L1-139`)**:
  - See detailed security & race-condition analysis in Section 4.
- **`vite.config.ts` (`L6-20`)**:
  - Adds `devProxyTarget = process.env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:8000'` and `/media` proxy exclusively under `server.proxy` (development server only; zero impact on `vite build` or `build:pages`).
- **`package.json` & `package-lock.json`**:
  - Adds exact `"@playwright/test": "1.66.0"` in `devDependencies` and `"test:e2e": "playwright test"` script. Lockfile diff verified to add only `@playwright/test`, `playwright`, and `playwright-core` `1.66.0` — zero unrelated package churn.

---

## 3. Security Findings (Classified)

- **Critical**: **None (`0`)**
- **High**: **None (`0`)**
- **Medium**: **1**
- **Low**: **4**

| ID | Severity | Location | Finding & Impact |
|---|---|---|---|
| `PR06-AUD-MED-01` | **Medium** | `backend/apps/catalog/media_cleanup.py:658`, `L731`, `L776-783` | In `run_purge_quarantine()`, the mandatory second 5-location DB check runs once at `L658` *before* walking all quarantine batches and manifests (`L675-761`), and `target_resolved.unlink()` (`L780`) does not repeat a fresh `collect_referenced_upload_paths()` right before the delete loop (unlike `run_quarantine_cleanup()`, which runs `collect_referenced_upload_paths()` at `L499` AND again at `L547` immediately before moving). Additionally, no lock prevents two overlapping CLI invocations on the same quarantine directory. Practical risk is low because quarantined files have been out of `MEDIA_ROOT/uploads/` for `>= 72h`, but adding a fresh DB re-check immediately before `L776` tightens the TOCTOU window cleanly. |
| `PR06-AUD-LOW-01` | **Low** | `backend/apps/catalog/media_cleanup.py:561-620`, `L776-796` | During `run_quarantine_cleanup(apply=True)`, files are moved inside the loop (`L587`) and `manifest.json` is written only after the loop completes (`L618-619`). A mid-batch `OSError` leaves already-moved files safely intact in `batch_dir` (zero data loss) but without a manifest until manually inspected. Similarly, in `run_purge_quarantine()`, `manifest.json` is rewritten after all unlinks (`L785-796`); a mid-loop crash leaves already-deleted paths in the manifest (harmlessly skipped with a warning on next run, never causing unintended deletion). |
| `PR06-AUD-LOW-02` | **Low** | `e2e/pr06-live-e2e.spec.ts:216-298` | Test 3 verifies HTTP `400` (spoofed `.jpg`) and `413` (oversized) responses and unchanged preview image, but does not inspect `E2E_MEDIA_ROOT` on disk to assert zero orphan files were created during the E2E run (already thoroughly verified in Django unit tests `test_media_upload.py` via `self._stored_files()`). |
| `PR06-AUD-LOW-03` | **Low** | `e2e/pr06-live-e2e.spec.ts:268-295` vs `middleware.py:38` | E2E Test 3d sends `2 MiB + 2 KiB` through Vite's dev proxy, which is below `MediaUploadSizeLimitMiddleware`'s `2 MiB + 64 KiB` threshold and therefore exercises `ManageMediaUploadView` + `_read_bounded_upload()` `413` rather than the pre-CSRF middleware `413` over a live socket (see Section 6 full trace). |
| `PR06-AUD-LOW-04` | **Low** | `.github/workflows/backend-ci.yml:161`, `L166` | `E2E_DJANGO_URL` and `E2E_MEDIA_ROOT` are exported in the `playwright-live-e2e` job environment but not currently consumed by `e2e/pr06-live-e2e.spec.ts`. Harmless, though `E2E_MEDIA_ROOT` could be used to close `PR06-AUD-LOW-02`. |

---

## 4. Media Cleanup & Race-Condition Audit (Critical Review)

All 15 required safety properties were traced directly in `backend/apps/catalog/media_cleanup.py` and `cleanup_abandoned_media.py`:

1. **All 5 DB reference locations checked**: Verified (`L210-227`): `MenuItem.image`, `EventSchedule.image` (all rows, including `is_retired=True` and hidden/draft series), `EventOccurrenceException.overrides["image"]`, `GalleryCollection.image`, and `GalleryItem.image`.
2. **Safe JSONField parsing**: Verified (`L217-221`): checks `isinstance(overrides, dict)` and `isinstance(override_img, str)` before normalization; malformed strings are recorded in `malformed_refs` without crashing or matching invalid traversal paths.
3. **Path confinement (`MEDIA_ROOT/uploads/`)**: Verified (`L256-276`, `L364-399`, `L569-574`): `os.walk(..., followlinks=False)`, `os.lstat()`, `stat.S_ISREG()`, `resolved_file.is_relative_to(uploads_resolved)`, and `_is_relative_upload_posix()` prevent escaping `MEDIA_ROOT/uploads/`.
4. **Symlink prevention**: Verified across `MEDIA_ROOT` (`L265`), `MEDIA_ROOT/uploads` (`L272`), `quarantine_root` (`L297`, `L325`), subdirs & files inside `uploads/` (`L369`, `L386`, `L571`), batch dirs & manifests (`L676`, `L685`), and purge targets (`L715`, `L725`, `L778`).
5. **External quarantine strictly outside `MEDIA_ROOT`**: Verified (`L279-333`): requires explicit `--quarantine-dir` or `DJANGO_MEDIA_QUARANTINE_ROOT`, rejects relative paths, enforces bidirectional `_paths_overlap()` against `MEDIA_ROOT`, `BASE_DIR`, and `STATIC_ROOT`, checks directory writability, and never falls back to `MEDIA_ROOT/.quarantine`.
6. **Dry-run default**: Verified (`cleanup_abandoned_media.py:90-117`, `media_cleanup.py:538`, `L772`): neither bare command, `--quarantine`, nor `--purge-quarantine` mutates files without explicit `--apply`; `--apply` alone fails with `CommandError`.
7. **72h + 72h retention**: Verified (`MIN_UNUSED_HOURS = 72` at `L45`, `L476`; `MIN_QUARANTINE_HOURS = 72` at `L46`, `L641`); hard minimums `< 72` are rejected with `MediaCleanupConfigError`.
8. **Separate explicit purge operation**: Verified (`--quarantine` and `--purge-quarantine` are mutually exclusive CLI stages; `run_purge_quarantine()` operates exclusively on manifests inside external quarantine, never directly on `MEDIA_ROOT/uploads/`).
9. **Race-condition analysis**:
   - **Concurrent upload during quarantine**: Protected by the `72`-hour `mtime` grace period (`L408`) plus re-checking `os.lstat` `mtime` immediately before move (`L576-581`).
   - **Concurrent DB save referencing an old unreferenced file during quarantine**: Protected by the second `collect_referenced_upload_paths()` at `L547` immediately before moving (`L562-567`), plus the fact that moving to quarantine is reversible (`manifest.json` + SHA-256 verified copy before `src.unlink()` at `L425-445`).
   - **Concurrent DB restore / re-reference during permanent purge**: Protected by the DB check at `L658` / `L731`, with the narrow TOCTOU window noted in `PR06-AUD-MED-01` (between `L658` and `L780`).
   - **DB/filesystem failure safety**: Any `DatabaseError` or unexpected DB exception raises `MediaCleanupDatabaseError` (`L228-233`) before any move or unlink; circuit breaker (`--max-files`, default `100`) aborts with `MediaCleanupSafetyError` (`L529-536`, `L763-770`) before any mutation.

---

## 5. Playwright & CI Audit

Independently inspected `playwright.config.ts`, `e2e/pr06-live-e2e.spec.ts`, `package.json`, `package-lock.json`, and `.github/workflows/backend-ci.yml`:

- **Real Django + PostgreSQL 18**: Confirmed (`backend-ci.yml:107-120`, `L172-179`; `e2e/pr06-live-e2e.spec.ts:61-69` verifies `/api/v1/health/ready/` == `200 {"status":"ok"}` and unauth `403`).
- **Isolated disposable test data**: Confirmed (`sinadia_ci_test` and `sinadia_e2e_db` in ephemeral `postgres:18` containers, `/tmp/sinadia-e2e-media`, ephemeral CI-only passwords; zero production secrets).
- **Workflow actually executes Playwright**: Confirmed (`backend-ci.yml:141` installs `chromium` with `--with-deps`, `L221` runs `npm run test:e2e`, `L223-231` uploads `.tmp-playwright-report/` and `.tmp-playwright-results/` with `if: always()`).
- **Server cleanup**: Confirmed (`trap cleanup EXIT` kills all 5 background server PIDs at `backend-ci.yml:197-200`).
- **Python matrix failure visibility**: Confirmed (`strategy.fail-fast: false`, `matrix.python-version: ['3.12', '3.14']` at `backend-ci.yml:21-24`, zero `continue-on-error`).
- **Existing frontend CI unaffected**: `.github/workflows/pages.yml` is completely untouched (`0` diff); `vitest.config.ts:23` scopes Vitest to `tests/**/*.test.{ts,tsx}` so `e2e/` never interferes with `npm test`.

---

## 6. Mandatory Investigation of Two Reported Oversized-Upload (`413`) Details

### Investigation 1 — `2 MiB + 2 KiB` vs `2 MiB + 64 KiB` Threshold
- `MEDIA_UPLOAD_MAX_BYTES` (`base.py:146`) = `2,097,152` B (`2 MiB`).
- `MULTIPART_ENVELOPE_OVERHEAD_BYTES` (`media_upload.py:25`) = `65,536` B (`64 KiB`).
- `MediaUploadSizeLimitMiddleware` (`middleware.py:38`) triggers **only** when `CONTENT_LENGTH > 2,162,688` B (`2 MiB + 64 KiB`).
- `e2e/pr06-live-e2e.spec.ts:278` sends `2,099,200` B (`2 MiB + 2 KiB`, total multipart body ~`2,099,400` B `<= 2,162,688` B).
- **Verified execution path in E2E Test 3d**: `MediaUploadSizeLimitMiddleware` lets the request pass → `CsrfViewMiddleware` validates CSRF → `ManageMediaUploadView.post()` parses `request.FILES` → `_read_bounded_upload()` (`media_upload.py:310-311`) raises `MediaTooLargeError` → `ManageMediaUploadView.post()` (`manage_views.py:1063-1067`) returns **HTTP `413`** with `Cache-Control: no-store`.
- **Where `MediaUploadSizeLimitMiddleware` IS genuinely exercised**:
  - `backend/apps/catalog/tests/test_media_upload.py:828-868` (`test_aud_low_05_middleware_rejects_oversized_and_invalid_content_length_before_multipart_parse`): sends `CONTENT_LENGTH = 2,359,296` B (`2 MiB + 256 KiB` `> 2,162,688` B) and proves HTTP `413` + `Cache-Control: no-store` while asserting `django.http.multipartparser.MultiPartParser.parse` was **never called**.
  - `backend/apps/catalog/tests/test_media_upload.py:528-535` (`3 MiB` payload).

### Investigation 2 — Complete Provenance of Every Oversized-Upload Test

| Test Location | Payload Size | Exact Component Generating Result | Observed Outcome |
|---|---|---|---|
| `e2e/pr06-live-e2e.spec.ts:255-266` | `2 MiB + 4 KiB` | Frontend `RecordEditor.jsx:125-128` | Client-side alert (`۲ مگابایت`), `0` HTTP requests (not an HTTP `413`) |
| `e2e/pr06-live-e2e.spec.ts:268-295` | `2 MiB + 2 KiB` | Backend `ManageMediaUploadView` + `_read_bounded_upload()` | Real server HTTP `413`, `Cache-Control: no-store` |
| `test_media_upload.py:517-525` | `2 MiB + 1 B` | Backend `ManageMediaUploadView` + `_read_bounded_upload()` | Server HTTP `413` |
| `test_media_upload.py:528-535` | `3 MiB` | Backend `MediaUploadSizeLimitMiddleware` (`middleware.py:38`) | Server HTTP `413` (pre-CSRF) |
| `test_media_upload.py:828-868` | `2 MiB + 256 KiB` (`CONTENT_LENGTH`) | Backend `MediaUploadSizeLimitMiddleware` (`middleware.py:38`) | Server HTTP `413`, `Cache-Control: no-store`, `MultiPartParser.parse` not called |

- **Discrepancy assessment**: `PR06_VERIFICATION_REPORT.md` Section 6 Deviation #2 accurately discloses why E2E Test 3d uses `2 MiB + 2 KiB` and distinguishes it from `test_media_upload.py`'s middleware proof; no false claim is made, though the middleware's `> 2 MiB + 64 KiB` path is verified only by Django test-client tests, not over a live socket in Playwright.

---

## 7. Regression, Compatibility & Evidence Verification

- **Logs independently verified**:
  - `docs/verification/pr06/django-pg18-py314-tests.log`: `35,985` B, `283` lines, valid UTF-8 (no BOM) — confirms `Found 162 test(s).`, `Ran 162 tests in 116.181s`, `OK`.
  - `docs/verification/pr06/django-pg18-py312-tests.log`: `36,324` B, `284` lines, valid UTF-8 (no BOM) — confirms `Found 162 test(s).`, `Ran 162 tests in 193.991s`, `OK`.
  - `docs/verification/pr06/playwright-live-e2e.log`: `1,732` B, `14` lines, valid UTF-8 (no BOM) — confirms `Running 7 tests using 1 worker`, all `7` cases `ok`, `7 passed (18.3s)`.
- **Screenshots independently verified**: All `9` PNGs under `docs/verification/pr06/screenshots/` passed Pillow `verify()` with genuine desktop (`1440x900`) and mobile (`375x812`) dimensions (`30 KB`–`692 KB`) and visual inspection confirmed intact RTL layout, `۱۹۰ تومان` price formatting, hidden legacy events, and live `/media/uploads/...` rendering.
- **Scope deviations**: Two documented, justified adaptations (CI uses cross-platform `check_legacy_source_parity.mjs` instead of CRLF-sensitive `export_legacy_content.mjs --check`; E2E Test 3d uses `2 MiB + 2 KiB` over Vite proxy). Zero unapproved scope creep.

---

## 8. Checks Not Independently Verifiable Prior to Push

- **Remote GitHub Actions execution** (`.github/workflows/backend-ci.yml` on `ubuntu-latest` with `postgres:18`, `actions/setup-python@v5` for Python `3.12` and `3.14`, `npx playwright install --with-deps chromium`, and `actions/upload-artifact@v4`): **UNVERIFIED remotely** because the branch has not been pushed and no PR has been created.
- **Remote GitHub Pages workflow run** (`.github/workflows/pages.yml` on PR): **UNVERIFIED remotely** (locally verified via clean-room `tsc`, `59/59` Vitest, `build:pages`, `check:build`, and Admin Mode A build; `.github/workflows/pages.yml` has `0` diff).
- **POSIX `chmod 0o700` enforcement on newly created quarantine directories**: Code path executes on Windows with `OSError` tolerated; actual POSIX permission bits require verification on Linux (`ubuntu-latest` CI or Linux staging host).

---

## 9. Verdict & Recommended Non-Blocking Polish

- **Verdict**: **`APPROVED WITH NON-BLOCKING NOTES`**
- **Required blocking fixes**: **None (`0`)**.
- **Optional non-blocking polish before commit (only if owner requests a quick follow-up pass)**:
  1. (`PR06-AUD-MED-01`) Add a fresh `collect_referenced_upload_paths(effective_media_url)` immediately before the `unlink()` loop in `run_purge_quarantine()` (`media_cleanup.py:775`) to close the narrow scan-to-unlink TOCTOU window.
  2. (`PR06-AUD-LOW-01`) Flush `manifest.json` in a `finally:` block if `manifest_entries` is non-empty during `run_quarantine_cleanup()`.
  3. (`PR06-AUD-LOW-02`) Assert unchanged file count in `E2E_MEDIA_ROOT` after failed uploads in `e2e/pr06-live-e2e.spec.ts` Test 3.

Stopping here without modifying any implementation files, staging, committing, pushing, or creating a pull request.
