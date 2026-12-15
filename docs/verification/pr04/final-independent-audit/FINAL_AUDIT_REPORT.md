# PR04 — Independent Final Pull Request Audit (Pre-Merge)

## A. Executive Summary

- **Repository**: `MahanMzi-git/cafe-menu-events`
- **Pull Request**: **NOT OPENED ON GITHUB** (PR #30 does not exist; latest repository PR is #29, `MERGED`)
- **Branch**: `ali_04_staff_auth_and_management_api` (`origin/ali_04_staff_auth_and_management_api`)
- **Exact Commit Under Review**: `d69ebed2c5d6e5f15d13389dfcc75c88a2a3cc36` (`d69ebed` — `feat(admin): add staff authentication and management API`)
- **Base Branch (`origin/main`)**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0` (0 commits behind, 1 commit ahead)
- **Overall Verdict**: **`CHANGES REQUIRED`**
- **Finding Counts**:
  - Critical: **0**
  - High: **2** (`AUDIT-HIGH-01` deterministic GitHub Actions CI / GitHub Pages build failure; `AUDIT-HIGH-02` PR #30 not opened / 0 CI check runs)
  - Medium: **0**
  - Low: **4**
  - Informational: **3**
- **Safe to Merge Right Now?**: **NO.** Although the backend authentication, PostgreSQL concurrency locking, D07 archival semantics, migration graph (both fresh and PR03→PR04 upgrade), public website preservation, and public API compatibility all passed independent verification cleanly (`132/132` Django tests on PostgreSQL 18, `52/52` local Vitest tests), `tests/adminPanelMode.test.tsx:2-3` imports React directly from `../admin-panel/node_modules/`, which **does not exist** when `.github/workflows/pages.yml` executes `npm test` at line 28 (before `npm ci --prefix admin-panel` at line 35). Merging `d69ebed` as-is would break both PR CI and the `main` GitHub Pages deployment workflow.

---

## B. Repository and PR Verification

Verified directly via `git` and authenticated `gh` CLI (read-only):

| Item | Verified Value |
|---|---|
| Remote URL | `https://github.com/MahanMzi-git/cafe-menu-events.git` |
| Worktree Path | `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr04` |
| Current Branch | `ali_04_staff_auth_and_management_api` |
| Local `HEAD` | `d69ebed2c5d6e5f15d13389dfcc75c88a2a3cc36` |
| `origin/ali_04_staff_auth_and_management_api` | `d69ebed2c5d6e5f15d13389dfcc75c88a2a3cc36` (matches `HEAD`) |
| `origin/main` | `aafe1682e797040f7f5a6819e74bfb16f79c82d0` |
| Merge-Base (`git merge-base HEAD origin/main`) | `aafe1682e797040f7f5a6819e74bfb16f79c82d0` (`main` has NOT advanced) |
| Behind / Ahead of `origin/main` | `0` behind, `1` ahead |
| `git diff --check origin/main...HEAD` | Exit `0` (clean) |
| GitHub PR #30 Status | **Does not exist** (`gh pr view 30` → `Could not resolve to a PullRequest with the number of 30`; `gh pr list --head ali_04_staff_auth_and_management_api --state all` → `[]`) |
| GitHub Actions CI Status on `d69ebed` | `0` check runs (`{"total_count": 0, "check_runs": []}`) |

---

## C. Detailed Findings

### `AUDIT-HIGH-01` — Deterministic GitHub Actions CI & Pages Deployment Failure in `tests/adminPanelMode.test.tsx`
- **Severity**: **High** (Blocks merge)
- **File path**: `tests/adminPanelMode.test.tsx` (vs. `.github/workflows/pages.yml`)
- **Lines**: `tests/adminPanelMode.test.tsx:2-3`, `.github/workflows/pages.yml:26-39`
- **Reproducible evidence**:
  - `tests/adminPanelMode.test.tsx:2-3`:
    ```ts
    import { act, createElement } from '../admin-panel/node_modules/react/index.js';
    import { createRoot } from '../admin-panel/node_modules/react-dom/client.js';
    ```
  - `.github/workflows/pages.yml:26-37`:
    ```yaml
    - run: npm ci
    - run: npm run typecheck
    - run: npm test
    ...
    - name: Build admin panel
      run: |
        npm ci --prefix admin-panel
        npm run build --prefix admin-panel
    ```
- **Security / Operational Impact**: On a clean checkout or GitHub Actions runner executing `pages.yml`, `admin-panel/node_modules/` does not exist when `npm test` runs. Vitest will fail module resolution on `../admin-panel/node_modules/react/index.js`, breaking PR verification CI and breaking the `main` GitHub Pages deploy job if merged.
- **Required Remediation**: Import standard `'react'` and `'react-dom/client'` in `tests/adminPanelMode.test.tsx`, and configure `resolve.alias` (mapping `'react'` and `'react-dom'` to the root `node_modules` directory) or `resolve.dedupe: ['react', 'react-dom']` in `vitest.config.ts` so tests resolve one single React instance whether `admin-panel/node_modules/` is installed or absent. Verify with `npm test` both *without* and *with* `admin-panel/node_modules/`.
- **Blocks Merge?**: **YES**.

### `AUDIT-HIGH-02` — Pull Request #30 Not Opened & Zero GitHub Actions CI Runs Executed
- **Severity**: **High** (Blocks merge)
- **Location**: GitHub repository `MahanMzi-git/cafe-menu-events`
- **Reproducible evidence**: `gh pr view 30` returned `GraphQL: Could not resolve to a PullRequest with the number of 30`, `gh pr list --head ali_04_staff_auth_and_management_api --state all` returned `[]`, and `gh api repos/MahanMzi-git/cafe-menu-events/commits/d69ebed2c5d6e5f15d13389dfcc75c88a2a3cc36/check-runs` returned `{"total_count": 0, "check_runs": []}`.
- **Operational Impact**: There is no GitHub PR #30 to merge, no GitHub review/mergeability status, and no remote CI check-run verification on `d69ebed`.
- **Required Remediation**: After fixing `AUDIT-HIGH-01` and pushing the fix commit to `ali_04_staff_auth_and_management_api`, open the Pull Request against `main` and confirm the `Verify and deploy frontend` GitHub Actions workflow passes green.
- **Blocks Merge?**: **YES**.

### `AUDIT-LOW-01` — `ManageMenuItemDetailView.delete()` Locks Joined `MenuCategory` Row
- **Severity**: Low (Non-blocking)
- **File path**: `backend/apps/catalog/manage_views.py:332`
- **Details**: Uses `MenuItem.objects.select_for_update().select_related("category")` (which issues `FOR UPDATE` on the joined `MenuCategory` row as well) instead of `select_for_update(of=("self",))`. Archiving only mutates `MenuItem.is_available`; narrowing to `of=("self",)` keeps lock order strictly aligned with `MenuCategory → MenuItem`.
- **Blocks Merge?**: No.

### `AUDIT-LOW-02` — Redundant `_no_store` Helper Alongside `@never_cache`
- **Severity**: Low (Non-blocking)
- **File path**: `backend/apps/accounts/views.py:17-19`
- **Details**: `@method_decorator(never_cache, name="dispatch")` already applies `Cache-Control: max-age=0, no-cache, no-store, must-revalidate, private`. `_no_store()` is harmlessly redundant.
- **Blocks Merge?**: No.

### `AUDIT-LOW-03` — Raw Text Copying in `ManageEventSeriesDetailView.patch()`
- **Severity**: Low (Non-blocking)
- **File path**: `backend/apps/catalog/manage_views.py:611-613`
- **Details**: Copies `title`, `description`, `image`, `alt` directly from `payload` without a dedicated DRF PATCH serializer; still validated by `edit_entire_series()` and Django `full_clean()`.
- **Blocks Merge?**: No.

### `AUDIT-LOW-04` — Minor Admin Mode B UX Rough Edges
- **Severity**: Low (Non-blocking)
- **File path**: `admin-panel/src/App.jsx:239-270`, `admin-panel/src/layouts/Shell.jsx:60`
- **Details**: `Management.jsx` still displays up/down move buttons on date-ordered `events` (clicking in Mode B triggers an error toast because events are date-ordered), and at `1280x800` viewport height the sidebar Logout button sits near the bottom fold.
- **Blocks Merge?**: No.

### Informational Notes
- **`AUDIT-INFO-01`**: Admin panel uses `VITE_ADMIN_API_BASE_URL` (matching the owner-approved PR04 spec), keeping it independent from the public site's `VITE_API_BASE_URL` (PR03).
- **`AUDIT-INFO-02`**: `CACHES["default"]` uses `LocMemCache` (single-process only). Multi-worker production deployments (PR05+, D03/D10) must add a shared cache or reverse-proxy rate limit and explicitly configure `DJANGO_TRUSTED_PROXY_COUNT`.
- **`AUDIT-INFO-03`**: Standalone Playwright CLI is not installed in `package.json`; automated Playwright tests (`scripts/verify-pr02.mjs`) could not be re-executed locally without an external `NODE_PATH`. Live Chromium browser/responsive checks (`375`–`1440px`) were executed prior to commit `d69ebed`, and zero frontend files changed after that check.

---

## D. Previous Findings Reverification

| Prior Finding | Reverification Status | Committed Code Evidence |
|---|---|---|
| Global lock ordering (`atomic → advisory → parent row → child row`) | **Resolved and independently verified** | `manage_views.py:61-128, 171-180, 201-207, 282-294, 310-324, 374-386, 404-413, 446-452, 531-559, 595-644, 815-824, 842-861` |
| MenuItem PATCH (`position` lock, target `category` lock, `of=("self",)`, outer `IntegrityError`) | **Resolved and independently verified** | `manage_views.py:306-326`; tested by `test_patch_menu_item_category_vs_target_category_delete` & `test_patch_menu_item_position_vs_concurrent_reorder_and_create` |
| EventSeries POST & PATCH (target `EventCategory` lock + outer `IntegrityError`) | **Resolved and independently verified** | `manage_views.py:531-559, 595-644`; tested by `test_patch_event_series_category_vs_target_category_delete` |
| MenuCategory / EventCategory PATCH (`position` advisory lock before row lock) | **Resolved and independently verified** | `manage_views.py:201-207, 446-452`; tested by `test_patch_menu_category_position_vs_reorder` & `test_patch_event_category_position_vs_reorder` |
| GalleryCollection PATCH (TOCTOU-free alphabetical audience locks before row lock; metadata-only unlocked) | **Resolved and independently verified** | `manage_views.py:841-861`; tested by `test_patch_gallery_collection_audience_vs_reorder_and_audience_change` |
| Real PG18 concurrency tests with distinct `pg_backend_pid()` | **Resolved and independently verified** | `test_management_api.py:573-903` — 11 real `TransactionTestCase` tests verified on PostgreSQL 18 |
| MED-01 (non-object JSON 400), MED-03 (`homepage_favorites` lock), MED-04 (`ProtectedError` 409), MED-05 (`NUM_PROXIES=0` XFF defense), MED-06 (pure `useMemo` + logout `AbortController`) | **Resolved and independently verified** | Verified in committed `d69ebed` source and passing PG18/Vitest runs |

---

## E. Test Results Summary (Full Log in `TEST_EXECUTION_LOG.md`)

- **PR03 → PR04 PostgreSQL 18 Upgrade Migration**: **PASS** (`9/54/14/3/4/7/6/1` catalog rows preserved identically; `accounts.0001_initial`, `auth`, `contenttypes`, `sessions` applied cleanly; `provision_staff` created custom `accounts.User`).
- **PostgreSQL 18 Full Django Suite**: `manage.py check` (`0`), `makemigrations --check --dry-run` (`No changes detected`), **`132 / 132` tests PASS** (84.48s), including all 11 multi-connection concurrency tests.
- **Local Frontend Checks**: `npm run typecheck` (`0`), `npm test` (**`11 / 11` files, `52 / 52` tests PASS** — *with local `admin-panel/node_modules` present; will fail in CI per `AUDIT-HIGH-01`*), `npm run build:pages` (`0`), `npm run check:build -- dist /cafe-menu-events/` (`0`), `admin-panel` Mode A & Mode B builds (`0`).
- **Playwright CLI**: Not installed in `package.json`; not executed in this turn (see `DESIGN_AND_REGRESSION_REVIEW.md`).

---

## F. Design and Regression Assessment

Detailed in `DESIGN_AND_REGRESSION_REVIEW.md`:
- `src/` and `public/`: **0 files modified**. Public website visual identity, typography, CSS, animations, responsive behavior, and Mode A/B contracts remain 100% untouched.
- `/api/v1/public/*`: **0 files modified** (`views.py`, `serializers.py`, `urls.py`, `models.py`, `recurrence.py`, `calendar.py` untouched).
- `admin-panel/`: 10 files changed/added cleanly isolated to Mode B auth/live API wiring and minimal `.admin-auth-*` / `.logout-button` CSS. Mode A static demo remains functional with zero API requests.

---

## G. Scope Compliance

Detailed in `PR_DIFF_AND_SCOPE_REVIEW.md`:
- **Included (Approved)**: Custom `accounts.User` (D04), Same-Origin Session+CSRF auth & throttling (D03), `/api/v1/manage/*` CRUD/reorder/D07 archive, Admin Panel Mode A/B integration.
- **Excluded & Verified Absent**: D08 binary media uploads, D06 public/manage `GalleryItem` (`404` verified), D05 DB reservations, D03/D10 prod reverse proxy/TLS/backup/backend CI, new dependencies.

---

## H. Final Decision

**`CHANGES REQUIRED`**

**Reason**: Backend code quality, PostgreSQL concurrency safety, migration safety, security controls, and public-site design preservation are all verified sound, **but two High-severity blockers prevent merging `d69ebed` as-is**:
1. **`AUDIT-HIGH-01`**: `tests/adminPanelMode.test.tsx:2-3` hardcodes imports into `../admin-panel/node_modules/`, which will fail `.github/workflows/pages.yml` on GitHub Actions because `npm test` runs before `npm ci --prefix admin-panel`.
2. **`AUDIT-HIGH-02`**: Pull Request #30 has not been opened on GitHub yet and has zero CI check runs.

Fixing `AUDIT-HIGH-01` (a small test/Vitest config fix), pushing to `ali_04_staff_auth_and_management_api`, opening PR #30, and confirming green GitHub Actions CI will clear PR04 for merge.
