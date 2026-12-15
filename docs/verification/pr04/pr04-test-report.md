# PR04 Test & Verification Report

- **Branch**: `ali_04_staff_auth_and_management_api`
- **Base Commit**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0`
- **Date**: 2026-12-13

---

## 1. Automated Verification Summary

| Suite / Check | Environment | Result | Evidence Log |
|---|---|---|---|
| `python manage.py check` | PostgreSQL 18 (isolated port `55439`) | **PASS** (0 issues) | `docs/verification/pr04/logs/backend-pg18-tests.log` |
| `python manage.py makemigrations --check --dry-run` | PostgreSQL 18 | **PASS** (`No changes detected`) | `docs/verification/pr04/logs/backend-pg18-tests.log` |
| `python manage.py test -v 2` | Clean PostgreSQL 18 DB | **PASS — 116 / 116 tests** (10 new `accounts` tests + 10 new `test_management_api` tests + 96 existing PR01–PR03 tests) | `docs/verification/pr04/logs/backend-pg18-tests.log` |
| `npx tsc --noEmit` | Node.js / TypeScript | **PASS** (exit 0) | `docs/verification/pr04/logs/frontend-checks.log` |
| `npx vitest run` | Vitest 3.2.4 | **PASS — 11 / 11 files, 50 / 50 tests** (7 new `adminPanelMode` tests + 43 existing) | `docs/verification/pr04/logs/frontend-checks.log` |
| `npm run build` (root public site) | Vite 7.1.12 | **PASS** (exit 0) | `docs/verification/pr04/logs/frontend-checks.log` |
| `node scripts/check-build.mjs` | Node.js | **PASS** (exit 0) | `docs/verification/pr04/logs/frontend-checks.log` |
| `admin-panel` Mode A `npm run build` | Vite 7.1.12 (API unset) | **PASS** (exit 0) | `docs/verification/pr04/logs/frontend-checks.log` |
| `admin-panel` Mode B `npm run build` | Vite 7.1.12 (`VITE_ADMIN_API_BASE_URL=/api/v1`) | **PASS** (exit 0) | `docs/verification/pr04/logs/frontend-checks.log` |
| `git diff --check` | Git | **PASS** (exit 0) | Verified directly |

---

## 2. Live Real-Browser E2E & Responsive Verification

Executed in a real Chromium browser against:
1. **Admin Panel Mode B** (`http://127.0.0.1:5178/cafe-menu-events/admin/`) proxied same-origin to live Django + PostgreSQL 18 (`127.0.0.1:8004`, seeded via `import_legacy_content` + `provision_staff`).
2. **Public Website Mode A** (`http://127.0.0.1:4174/` serving production `dist/`).

### Results Across All 6 Required Viewports (`375px`, `390px`, `768px`, `1024px`, `1280px`, `1440px`)

- **Admin Panel Mode B**:
  - Unauthenticated access shows Login screen (`ورود به پنل مدیریت سینادیا`); no protected records visible.
  - Invalid login returns HTTP `401` and displays error alert.
  - Valid staff login (`pr04_staff`) returns HTTP `200` and loads live DB data (54 menu items, 9 categories, 4 hidden legacy events, 7 gallery collections, 6 editorial blocks, site settings).
  - Page reload restores authenticated session cleanly (`0` failed requests).
  - All 6 admin views (`Dashboard`, `Menu`, `Events`, `Gallery`, `Content`, `Settings`) rendered with `0` console errors, `0` broken visible images, and `0` horizontal overflow at `375x812`, `390x844`, `768x1024`, `1024x768`, `1280x800`, and `1440x900`.
  - Logout (`خروج از حساب`) calls `POST /api/v1/auth/logout/` (`200`) and returns to Login screen.
  - *Sandbox note*: Direct JS `localStorage`/`sessionStorage` enumeration is disabled in the browser subagent sandbox, so browser-storage cleanliness was verified in Vitest (`tests/adminPanelMode.test.tsx`, `localStorage.length === 0`, `sessionStorage.length === 0`) and DOM inspection.
- **Public Website Mode A**:
  - Home (`/`), Menu (`/menu.html`), Events (`/events.html`), and Shop (`/shop.html`) returned HTTP `200` with `0` console errors, `0` broken visible images, and `0` horizontal overflow across all 6 viewports.
  - Menu preserves abbreviated Persian price display (`۱۹۰ تومان`, `۱۹۵ تومان`, etc.).
  - Events hides all 4 unconfirmed legacy events (`نمایشنامه خوانی`, `نقاشی بزرگسالان`, `موسیقی سنتی`, `نقاشی با کودک`).
- **Known Pre-Existing Baseline Item**: ShopPage Escape-key behavior on desktop/tablet remains a pre-existing baseline issue unrelated to PR04.
