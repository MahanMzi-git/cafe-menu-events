# PR06 — CI Failure Diagnosis & Remediation Report (PR #32)

- **Repository:** `MahanMzi-git/cafe-menu-events`
- **Existing PR:** https://github.com/MahanMzi-git/cafe-menu-events/pull/32
- **Worktree:** `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr06`
- **Branch:** `ali_06_backend_ci_and_media_ops`
- **Existing PR Commit (Unmodified):** `41b23fbd1e46db73313ad2b19e51ae586e78bafb`
- **Base Branch / Expected Base SHA:** `main` / `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`
- **Remediation Status:** Unstaged, uncommitted, unpushed; awaiting independent review and explicit owner authorization.

---

## A. Initial Git State & Starting Commit

Verified prior to any edits:
- `git rev-parse --abbrev-ref HEAD`: `ali_06_backend_ci_and_media_ops`
- `git rev-parse HEAD`: `41b23fbd1e46db73313ad2b19e51ae586e78bafb`
- `git rev-parse origin/main`: `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`
- `git merge-base HEAD origin/main`: `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`
- `git status --short --branch`: clean working tree (`## ali_06_backend_ci_and_media_ops...origin/ali_06_backend_ci_and_media_ops`)
- `git diff --name-status` / `git diff --cached --name-status`: empty (`0` changes)
- `git config --get core.autocrlf`: `true` (Windows)
- `.gitattributes`: contains only `docs/backend-admin-audit.md text eol=lf -whitespace`

---

## B. Failure A — Cross-Platform Legacy Source Digest Mismatch

### B.1 Root Cause (Exact Source Evidence)
- **Observed GitHub Actions failure:** `apps.catalog.tests.test_import.SnapshotTests.test_actual_snapshot_validates_and_source_digests_match` failed on all 4 subtests (`admin-panel/src/data/seed.json`, `src/content/menu.ts`, `src/content/events.ts`, `src/content/jewelry.ts`) in both `Django & PostgreSQL 18 (Python 3.12)` and `Django & PostgreSQL 18 (Python 3.14)` (all other `163/164` tests passed).
- **Exact source locations:**
  1. `backend/scripts/export_legacy_content.mjs:120-123` hashed raw UTF-8 strings read from disk without normalizing `\r\n` to `\n`:
     `createHash("sha256").update([seedSource, menuSource, eventSource, jewelrySource][index]).digest("hex")`
  2. `backend/scripts/export_legacy_content.mjs:137` compared `readFile(fixturePath, "utf8") === serialized` without normalizing `\r\n` to `\n`.
  3. `backend/apps/catalog/tests/test_import.py:49-50` hashed raw bytes directly from disk:
     `source = (importer.REPOSITORY_ROOT / relative_path).read_bytes()`
     `self.assertEqual(hashlib.sha256(source).hexdigest(), expected)`
- **Why Windows and Linux behaved differently:** On Windows (`core.autocrlf = true`), Git checked out the four source files with CRLF (`\r\n`), so `backend/apps/catalog/fixtures/legacy_content_v1.json` stored CRLF SHA-256 digests (`55c371...`, `9d8276...`, `07c45b...`, `39771a...`). On GitHub Actions (`ubuntu-latest`), Git checks out the exact same repository blobs with LF (`\n`), producing LF SHA-256 digests (`fec6e0...`, `a30525...`, `2b1b30...`, `ab78d6...`).

### B.2 Implementation Details & Exact Files/Lines Changed
1. `backend/apps/catalog/management/commands/import_legacy_content.py` (`L1`, `L33-L49`):
   - Added canonical, documented `canonical_source_sha256(content: bytes | str) -> str` (normalizes `b"\r\n"` to `b"\n"` before `hashlib.sha256(...).hexdigest()`) and `canonical_source_file_sha256(path: Path) -> str`.
2. `backend/scripts/export_legacy_content.mjs` (`L23-L31`, `L130-L133`, `L146-L147`):
   - Added matching `canonicalSourceSha256(content)` normalizing `/\r\n/g` to `"\n"` before SHA-256, used it for `source_provenance`, and normalized `\r\n` in `--check` so `export_legacy_content.mjs --check` is deterministic on both Windows and Linux.
3. `backend/apps/catalog/fixtures/legacy_content_v1.json` (`L10-L13`):
   - Regenerated via `node backend/scripts/export_legacy_content.mjs`. Only the 4 `source_provenance` digest strings changed to their exact canonical LF SHA-256 hashes (`fec6e001...`, `a3052580...`, `2b1b301e...`, `ab78d640...`); zero records or source files were modified.
4. `backend/apps/catalog/tests/test_import.py` (`L43-L86`):
   - Updated `test_actual_snapshot_validates_and_source_digests_match` to use `importer.canonical_source_file_sha256(...)`.
   - Added 3 regression tests:
     - `test_canonical_source_sha256_normalizes_crlf_and_lf_identically`
     - `test_canonical_source_sha256_detects_real_content_changes`
     - `test_snapshot_source_validation_detects_genuinely_modified_source`
5. `.github/workflows/backend-ci.yml` (`L95-L96`):
   - Added `node backend/scripts/export_legacy_content.mjs --check` alongside `node backend/scripts/check_legacy_source_parity.mjs` in `parity-and-mode-b-build`.

### B.3 Before / After Evidence
- **Before (PR #32 remote CI run `49546214519`):** `163/164` passed, `4` subtest failures in `test_actual_snapshot_validates_and_source_digests_match` on both Python `3.12` and `3.14`.
- **After:** `167/167` passed on both Python `3.14.7` and `3.12.4` against PostgreSQL `18.6`, and `node backend/scripts/export_legacy_content.mjs --check` exited `0` on Windows CRLF checkout.

---

## C. Failure B — Playwright Admin Vite Server Root

### C.1 Confirmed Diagnosis (Reproduced Locally Against Exact CI Commands)
- **Root cause confirmed:** In `.github/workflows/backend-ci.yml` (`L183`, `L194`), `npx --prefix admin-panel vite ...` and `npx --prefix admin-panel vite preview ...` only resolved the `vite` executable from `admin-panel/node_modules` **without changing the process working directory to `admin-panel/`**. Consequently, Vite loaded the repository root `vite.config.ts`, root `index.html`, and root `dist/` for both Admin origins (`5186` and `5189`), while `curl -fsS` still returned HTTP `200` via SPA fallback.

### C.2 Exact Before vs. After Origin Evidence

| Origin | URL | Command & Working Directory (Before -> After) | HTTP Status | Served `<title>` (Before -> After) | Served `<script src>` (Before -> After) |
|---|---|---|---|---|---|
| **Admin Mode B** | `http://127.0.0.1:5186/cafe-menu-events/admin/` | **Before:** `npx --prefix admin-panel vite ...` (`cwd=<repo>`) -> **After:** `(cd admin-panel && npx vite ...)` (`cwd=<repo>/admin-panel`) | `200` -> `200` | `خانه سینادیا` (WRONG public site) -> **`مدیریت خانه سینادیا`** | `/@vite/client, /src/main.tsx` -> **`/cafe-menu-events/admin/@vite/client, /cafe-menu-events/admin/src/main.jsx`** |
| **Public Mode B** | `http://127.0.0.1:5187/` | `npx vite ...` (`cwd=<repo>`) | `200` | `خانه سینادیا` | `/@vite/client, /src/main.tsx` |
| **Admin Mode A** | `http://127.0.0.1:5189/cafe-menu-events/admin/` | **Before:** `npx --prefix admin-panel vite preview ...` (`cwd=<repo>`) -> **After:** `(cd admin-panel && npx vite preview ...)` (`cwd=<repo>/admin-panel`) | `200` -> `200` | `خانه سینادیا` (WRONG public `dist/`) -> **`مدیریت خانه سینادیا`** | `/assets/main-d62enNPz.js` -> **`/cafe-menu-events/admin/assets/index-D9OlAfxl.js`** |

### C.3 Implementation Details
- `.github/workflows/backend-ci.yml` (`L181-L237`):
  - Changed Admin Mode B (`5186`) to `(cd admin-panel && VITE_ADMIN_API_BASE_URL=/api/v1 VITE_DEV_PROXY_TARGET=http://127.0.0.1:8016 npx vite --configLoader runner --host 127.0.0.1 --port 5186 --strictPort)`.
  - Changed Admin Mode A (`5189`) to `(cd admin-panel && npx vite preview --configLoader runner --host 127.0.0.1 --port 5189 --strictPort)`.
  - Added an explicit post-readiness HTML verification loop confirming that both `5186` and `5189` serve `مدیریت خانه سینادیا` (`admin-panel/index.html`) before launching Playwright.
  - Zero changes to UI selectors, Playwright assertions, `admin-panel/` code, or routing.

### C.4 Browser Verification Results
- With the fixed server topology, all `7` Playwright tests (including Test 1 Admin login heading `ورود به پنل مدیریت سینادیا`, invalid credential `401`, login `200`, logout `200`, live uploads, and Mode A/B regressions) passed in `17.1s` with zero console errors or unexpected network failures.

---

## D. Full Regression Matrix

- **PostgreSQL version:** `PostgreSQL 18.6 on x86_64-windows, compiled by msvc-19.44.35229, 64-bit` (`127.0.0.1:55447`)

| Check / Suite | Runtime / Scope | Result | Duration | Exit | Evidence |
|---|---|---|---|---|---|
| `manage.py check` | Python `3.14.7` | `0 issues (0 silenced)` | — | `0` | Verified |
| `manage.py makemigrations --check --dry-run` | Python `3.14.7` | `No changes detected` | — | `0` | Verified |
| `manage.py check --deploy --fail-level ERROR` | Python `3.14.7` | `PASS` (only expected `security.W021`) | — | `0` | Verified |
| Full Django PG18 suite | Python `3.14.7` | **`167 / 167` passed** (`0` failed, `0` skipped) | `96.367s` | `0` | `ci-remediation/django-pg18-py314-tests.log` |
| `manage.py check` | Python `3.12.4` | `0 issues (0 silenced)` | — | `0` | Verified |
| `manage.py makemigrations --check --dry-run` | Python `3.12.4` | `No changes detected` | — | `0` | Verified |
| `manage.py check --deploy --fail-level ERROR` | Python `3.12.4` | `PASS` (only expected `security.W021`) | — | `0` | Verified |
| Full Django PG18 suite | Python `3.12.4` | **`167 / 167` passed** (`0` failed, `0` skipped) | `166.979s` | `0` | `ci-remediation/django-pg18-py312-tests.log` |
| `check_legacy_source_parity.mjs` | Node `22` | `PASS` (`0` mismatches) | — | `0` | Verified |
| `export_legacy_content.mjs --check` | Node `22` | `verified_without_writing` | — | `0` | Verified |
| `npx tsc --noEmit` | TypeScript | Clean (`0` errors) | — | `0` | Verified |
| `npm test` (Vitest) | `11` test files | **`59 / 59` passed** | `6.12s` | `0` | Verified |
| Public Mode B build (`VITE_API_BASE_URL=/api/v1`) | Vite `7.1.12` | `PASS` | `2.01s` | `0` | Verified |
| Public Mode A build | Vite `7.1.12` | `PASS` | `2.22s` | `0` | Verified |
| Admin Mode B build (`VITE_ADMIN_API_BASE_URL=/api/v1`) | Vite `7.1.12` | `PASS` | `1.35s` | `0` | Verified |
| Admin Mode A build | Vite `7.1.12` | `PASS` | `1.25s` | `0` | Verified |
| Live Playwright E2E (`npm run test:e2e`) | Real Django + PG18 + fixed Vite origins | **`7 / 7` passed** (`0` skipped) | `17.1s` | `0` | `ci-remediation/playwright-live-e2e.log` + `9` PNGs |

### All 7 Live Playwright Tests Executed
0. `0. Pre-flight: live Django + PostgreSQL 18 backend is ready behind same-origin proxy` — **PASS** (`113ms`)
1. `1. Admin authentication, invalid credential rejection, access restrictions, and logout` — **PASS** (`1.9s`)
2. `2. Live Mode B media upload (JPEG/PNG/WebP), reload persistence, and live Public Mode B rendering` — **PASS** (`6.5s`)
3. `3. Rejects invalid file types (.svg client-side & spoofed .jpg server-side 400) and oversized uploads (client & server 413)` — **PASS** (`2.2s`)
4. `4. Upload error handling preserves unsaved edits and recovers cleanly on retry` — **PASS** (`1.8s`)
5. `5. Admin regressions (Mode B mobile 375px + filters + language toggle & Mode A offline zero-API)` — **PASS** (`1.6s`)
6. `6. Public website visual & functional regressions (Mode A & Mode B, Desktop 1440px & Mobile 375px)` — **PASS** (`2.0s`)

---

## E. Final Git & Scope Audit

- **Branch:** `ali_06_backend_ci_and_media_ops`
- **Current `HEAD` (Unmodified):** `41b23fbd1e46db73313ad2b19e51ae586e78bafb`
- **`origin/main` / `merge-base`:** `dc65733f9daf40d81a158e0f63041c4a71bfb2ea`
- **Staged files:** `0` (`git diff --cached --name-status` empty)
- **`git diff --check`:** exit `0` (clean)
- **Modified tracked files (`5`, `+96 / -12`):**
  1. `.github/workflows/backend-ci.yml` (`+22 / -3`)
  2. `backend/apps/catalog/fixtures/legacy_content_v1.json` (`+4 / -4`)
  3. `backend/apps/catalog/management/commands/import_legacy_content.py` (`+20 / -0`)
  4. `backend/apps/catalog/tests/test_import.py` (`+38 / -2`)
  5. `backend/scripts/export_legacy_content.mjs` (`+12 / -3`)
- **New untracked remediation evidence (`13` files under `docs/verification/pr06/ci-remediation/`):**
  - `PR06_CI_FAILURE_REMEDIATION_REPORT.md`
  - `django-pg18-py314-tests.log`, `django-pg18-py312-tests.log`, `playwright-live-e2e.log`
  - `9` fresh Playwright screenshots under `screenshots/`
- **Protected-path audit:** `0` changes across `src/`, `public/`, `admin-panel/`, `models.py`, `migrations/`, `serializers.py`, `views.py`, `.github/workflows/pages.yml`, `docs/verification/pr01..pr05/`, all prior PR06 reports/logs/screenshots, `main` worktree, and `plans/`.

---

## F. Remaining Risks & Limitations

- **Remote Ubuntu Linux GitHub Actions verification is pending:** Local verification ran on Windows (`PostgreSQL 18.6`, Python `3.12.4` and `3.14.7`, Node `22`, Chromium). Final confirmation of Linux LF checkout behavior and Ubuntu bash subshell execution in `.github/workflows/backend-ci.yml` will occur once this remediation commit is authorized, pushed to `ali_06_backend_ci_and_media_ops`, and executed on GitHub Actions for PR #32.
- **No deviations from approved scope:** Zero schema/migration changes, zero public UI/API modifications, zero skipped or weakened tests.
