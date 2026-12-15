# PR04 — Independent Test Execution Log (Commit `d69ebed`)

- **Audit Date**: 2026-12-15
- **Commit Tested**: `d69ebed2c5d6e5f15d13389dfcc75c88a2a3cc36`
- **Database Engine**: PostgreSQL 18 (disposable isolated cluster on `127.0.0.1:55444`, destroyed after run)

---

## 1. Git & GitHub CLI Verification (Executed)

| Command | Exit Code | Result |
|---|---|---|
| `git fetch origin && git rev-parse HEAD origin/ali_04_staff_auth_and_management_api origin/main` | `0` | `HEAD == origin/ali_04... == d69ebed2...`; `origin/main == aafe1682...` |
| `git rev-list --left-right --count origin/main...HEAD` | `0` | `0	1` (0 behind, 1 ahead) |
| `git diff --check origin/main...HEAD` | `0` | Clean (no whitespace/conflict issues) |
| `gh pr list --head ali_04_staff_auth_and_management_api --state all` | `0` | `[]` (no PR opened yet) |
| `gh pr view 30` | `1` | `GraphQL: Could not resolve to a PullRequest with the number of 30` |
| `gh api repos/MahanMzi-git/cafe-menu-events/commits/d69ebed2c5d6e5f15d13389dfcc75c88a2a3cc36/check-runs` | `0` | `{"total_count":0,"check_runs":[]}` |

---

## 2. PR03 → PR04 Upgrade Migration Rehearsal on PostgreSQL 18 (Executed)

**Exact Procedure**:
1. Created fresh PG18 DB `sinadia_audit_upgrade`.
2. Ran `python manage.py migrate catalog --noinput` (applies only PR03 baseline `catalog.0001..0003`) + `python manage.py import_legacy_content`.
3. Captured row counts:
   ```json
   BEFORE_UPGRADE={"mc": 9, "mi": 54, "hf": 14, "ec": 3, "es": 4, "gc": 7, "eb": 6, "ss": 1}
   ```
4. Ran `python manage.py migrate --noinput` (applied `contenttypes.0001..0002`, `auth.0001..0012`, `accounts.0001_initial`, `sessions.0001_initial`) and `python manage.py provision_staff --username audit_staff --password-env SINADIA_AUDIT_PW`.
5. Captured post-upgrade row counts:
   ```json
   AFTER_UPGRADE={"mc": 9, "mi": 54, "hf": 14, "ec": 3, "es": 4, "gc": 7, "eb": 6, "ss": 1, "users": 1}
   ```
- **Exit Code**: `0` | **Status**: **PASS** (100% row preservation, zero schema conflict).

---

## 3. Backend System Checks, Migration Drift & Full Django Suite on PostgreSQL 18 (Executed)

| Command | Exit Code | Passed | Failed | Skipped | Notes |
|---|---|---|---|---|---|
| `python manage.py check` | `0` | — | 0 | 0 | `System check identified no issues (0 silenced).` |
| `python manage.py makemigrations --check --dry-run` | `0` | — | 0 | 0 | `No changes detected` |
| `python manage.py test -v 2` | `0` | **132** | **0** | **0** | `Ran 132 tests in 84.477s — OK` on fresh PG18 test DB (`test_sinadia_audit_test`) |

Breakdown of the 132 executed Django tests:
- `apps.accounts.tests.IdentityAndAuthTests`: **13 passed**
- `apps.catalog.tests.test_management_api.ManagementAPITests`: **12 passed**
- `apps.catalog.tests.test_management_api.ManagementPostgreSQLConcurrencyTests`: **11 passed** (all with `SELECT pg_backend_pid()` distinctness assertions)
- Existing PR01–PR03 tests (`health`, `catalog` models, migrations, recurrence, import, price correction, public API): **96 passed**

---

## 4. Frontend, TypeScript & Build Checks (Executed)

| Command | Exit Code | Passed | Failed | Skipped | Notes |
|---|---|---|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | `0` | — | 0 | 0 | Clean |
| `npm test` (`vitest run --configLoader runner`) | `0` | **52** (11 files) | **0** | **0** | **LOCAL ONLY — relies on pre-installed `admin-panel/node_modules/` (`AUDIT-HIGH-01`)** |
| `npm run build:pages` | `0` | — | 0 | 0 | Built `dist/` for `/cafe-menu-events/` in 4.04s |
| `npm run check:build -- dist /cafe-menu-events/` | `0` | — | 0 | 0 | `Verified 5 routes plus 3 nested aliases, 75 unique source media assets, and 109 file references` |
| `npm run build --prefix admin-panel` (Mode A) | `0` | — | 0 | 0 | Built `admin-panel/dist/` in 1.82s |
| `VITE_ADMIN_API_BASE_URL=/api/v1 npm run build --prefix admin-panel` (Mode B) | `0` | — | 0 | 0 | Built `admin-panel/dist/` in 1.58s |

---

## 5. Browser / Playwright E2E Verification Status

- **Standalone Playwright CLI (`scripts/verify-pr02.mjs`, etc.)**: **NOT EXECUTED** in this environment because `playwright` is not a dependency in `package.json` and is not installed globally in `node_modules`.
- **Prior Live Chromium E2E Evidence**: Live Chromium checks across `375px`, `390px`, `768px`, `1024px`, `1280px`, `1440px` were executed prior to commit `d69ebed` (`PR04_REMEDIATION_AND_FINAL_AUDIT.md`), and zero frontend source files changed between that browser run and commit `d69ebed`. This limitation is disclosed transparently; it is not claimed as a fresh browser execution in this turn.
