# PR04 — Minimal CI Remediation Report (`AUDIT-HIGH-01`)

- **Repository**: `MahanMzi-git/cafe-menu-events`
- **Branch**: `ali_04_staff_auth_and_management_api`
- **Current HEAD**: `d69ebed2c5d6e5f15d13389dfcc75c88a2a3cc36` (uncommitted remediation in working tree)
- **Date**: 2026-12-15

---

## 1. Root Cause (`AUDIT-HIGH-01`)

`tests/adminPanelMode.test.tsx:2-3` previously imported React and ReactDOM directly from internal Admin Panel dependency paths:
- `../admin-panel/node_modules/react/index.js`
- `../admin-panel/node_modules/react-dom/client.js`

This workaround had been introduced locally to prevent a dual-React hook error when `admin-panel/node_modules/react` coexisted with root `node_modules/react`. However, `.github/workflows/pages.yml` (the repository's sole GitHub Actions workflow) runs `npm test` at line 28 **before** `npm ci --prefix admin-panel` at line 35. On a clean GitHub Actions runner, `admin-panel/node_modules/` does not exist during `npm test`, causing deterministic module-resolution failure in CI and in the `main` GitHub Pages deployment job.

---

## 2. Exact Files Changed (2 files, +24 / -3 lines)

1. `tests/adminPanelMode.test.tsx` (`lines 2-3`):
   - Replaced hardcoded `../admin-panel/node_modules/...` imports with standard `'react'` and `'react-dom/client'`.
2. `vitest.config.ts` (`lines 1-25`):
   - Added `resolve.dedupe: ['react', 'react-dom']` and explicit `resolve.alias` entries pointing `react`, `react/*`, `react-dom`, and `react-dom/*` to the root `node_modules` packages via `fileURLToPath(new URL('./node_modules/...', import.meta.url))`.

---

## 3. Why This Fix Is the Smallest & Most Reliable Solution

- Eliminates structurally improper direct `../admin-panel/node_modules/` imports permanently.
- Leaves `.github/workflows/pages.yml` **completely unchanged**, preserving existing GitHub Pages deployment behavior and avoiding extra workflow dependencies.
- Guarantees a single React instance during Vitest execution in **both** environments:
  1. **Clean-room CI** (`admin-panel/node_modules/` absent when `npm test` runs).
  2. **Local developer checkouts** (both root `node_modules/` and `admin-panel/node_modules/` present).
- Adds **0 new dependencies** and modifies **0 lockfiles**.
- **0 tests skipped or weakened**: all 9 tests in `tests/adminPanelMode.test.tsx` and all 52 Vitest tests run identically with full assertions intact.

---

## 4. Workflow Execution Order (Before vs. After)

`.github/workflows/pages.yml` execution order remains unchanged:
1. `npm ci` (root only; `admin-panel/node_modules/` absent)
2. `npm run typecheck`
3. `npm test` ← **Before**: failed on missing `../admin-panel/node_modules/react/index.js`. **After**: passes all 52/52 tests using root `node_modules` React.
4. `npm run build:pages`
5. `npm run check:build -- dist /cafe-menu-events/`
6. `npm ci --prefix admin-panel`
7. `npm run build --prefix admin-panel`

---

## 5. Clean-Room Verification Summary & Limitations

- **Local Clean-Room Verification**: Executed end-to-end after deleting both `node_modules/` and `admin-panel/node_modules/` (confirmed `root_nm=False, admin_nm=False`). Every single step (`s1` through `s9`, including `npm test` BEFORE `npm ci --prefix admin-panel` AND again AFTER `npm ci --prefix admin-panel`) exited **`0`** with **52 / 52 Vitest tests passing** (full log in `CLEAN_ROOM_TEST_LOG.md`).
- **Distinction from Real GitHub Actions CI**: Because this task is not authorized to commit, push, or open PR #30, a live GitHub Actions runner check has **not yet run** on this remediation. Once the owner commits these 2 files, pushes to `ali_04_staff_auth_and_management_api`, and opens PR #30, GitHub Actions will confirm the green remote workflow run.

---

## 6. Working Tree State & Readiness Verdict

- **HEAD**: `d69ebed2c5d6e5f15d13389dfcc75c88a2a3cc36` (unchanged; 0 staged files, 0 commits created)
- **Modified tracked files**: `tests/adminPanelMode.test.tsx`, `vitest.config.ts` (`git diff --check` exit `0`)
- **Verdict**: **`REMEDIATION VERIFIED — READY FOR OWNER REVIEW`**
