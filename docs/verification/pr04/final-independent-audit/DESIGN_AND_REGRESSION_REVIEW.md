# PR04 — Design Preservation & Frontend Regression Review (Commit `d69ebed`)

## 1. Public Website Preservation (`src/` and `public/`)
- **Diff check**: `git diff --name-only origin/main...HEAD -- src/ public/` returned **empty (0 files modified)**.
- Public website layouts, CSS, colors, typography/fonts, spacing, animations, responsive breakpoints, interactions, routes, and Mode A/Mode B public catalog integration are **100% untouched**.
- `npm run build:pages` and `npm run check:build -- dist /cafe-menu-events/` both passed (`exit 0`), confirming 5 routes + 3 nested aliases, 75 unique media assets, and 109 file references remain intact for GitHub Pages.
- All 43 existing public frontend Vitest tests (`styling`, `routes`, `content`, `legacy-parity`, `shop-navigation`, `reservation`, `events`, `navigation`, `playback`, `api-integration`) passed.

## 2. Public API Contract Protection (`/api/v1/public/*`)
- **Diff check**: `backend/apps/catalog/{models,views,serializers,urls,recurrence,calendar}.py` and `backend/apps/catalog/migrations/` have **0 lines changed**.
- All four public endpoints (`/api/v1/public/menu/`, `/events/`, `/gallery/`, `/site/`) retain identical response shapes, integer toman prices (`190000`), D03/D04 legacy event hiding, and GalleryCollection-only exposure (`GalleryItem` remains excluded; `404` verified).

## 3. Admin Panel Changed Files Assessment (`admin-panel/` — 10 files)

| File | Change Type | Purpose & Safety Assessment |
|---|---|---|
| `admin-panel/vite.config.js` | Modified (+10) | Dev-only `/api` proxy (`VITE_DEV_PROXY_TARGET`). Preserves `base: '/cafe-menu-events/admin/'`. Safe. |
| `admin-panel/src/services/api.js` | Added (+215) | Same-Origin guard (`resolveSameOriginApiBase`), `credentials: 'include'`, in-memory CSRF, `AbortSignal`, zero browser storage. Safe. |
| `admin-panel/src/services/adminAdapter.js` | Added (+345) | Maps `/api/v1/manage/*` ↔ admin UI shape; sets `galleryItems: []` (D06 deferred). Safe. |
| `admin-panel/src/components/LoginView.jsx` | Added (+82) | Staff login card rendered only in Mode B when unauthenticated. Safe. |
| `admin-panel/src/App.jsx` | Modified (+537/-79) | Mode A (`VITE_ADMIN_API_BASE_URL` unset = zero-network `seed.json` demo) vs Mode B (pure `useMemo` config validation, `AbortController` + `sessionGenRef` logout race guard, no silent static fallback). Safe. |
| `admin-panel/src/components/RecordEditor.jsx` | Modified (+30/-19) | Mode B integer Toman validation, Jalali date/recurrence inputs, `hidden` event status, D08 deferred upload note; Mode A unchanged. Safe. |
| `admin-panel/src/layouts/Shell.jsx` | Modified (+5/-2) | Shows staff username and Logout button in Mode B only; Mode A unchanged. Minor note: Logout button sits near bottom fold at `1280x800` (`AUDIT-LOW-04`). |
| `admin-panel/src/pages/Settings.jsx` | Modified (+8/-3) | Syncs async settings prop and live-save button state. Safe. |
| `admin-panel/src/services/content.js` | Modified (+1/-1) | Adds Persian label `'پنهان'` for `hidden` event status. Safe. |
| `admin-panel/src/styles/app.css` | Modified (+51) | Appends `.admin-auth-screen`, `.admin-auth-card`, `.admin-auth-brand`, `.admin-status-banner`, `.admin-status-error`, `.logout-button` only; zero changes to existing rules. Safe. |

## 4. Test Regression & CI Defect (`tests/adminPanelMode.test.tsx`)
- **HIGH-SEVERITY CI BLOCKER (`AUDIT-HIGH-01`)**: `tests/adminPanelMode.test.tsx:2-3` hardcodes imports from `../admin-panel/node_modules/react/index.js` and `../admin-panel/node_modules/react-dom/client.js`.
- In `.github/workflows/pages.yml`, `npm test` runs at line 28 **before** `npm ci --prefix admin-panel` at line 35. On a clean CI runner, `admin-panel/node_modules/` does not exist yet during `npm test`, causing Vitest to fail deterministically.
- **Note on Environment Variable Name (`AUDIT-INFO-01`)**: Admin panel intentionally checks `VITE_ADMIN_API_BASE_URL` (per approved PR04 spec), separate from the public site's `VITE_API_BASE_URL` (PR03).

## 5. Browser Visual Verification Limitation
- Standalone Playwright npm package is not installed in `package.json`, so Playwright CLI suites could not be run in this turn. Prior live Chromium responsive checks (`375px`–`1440px`) passed before commit `d69ebed` with zero subsequent frontend edits.
