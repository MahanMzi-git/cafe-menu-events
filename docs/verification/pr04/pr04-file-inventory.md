# PR04 File Inventory

- **Branch**: `ali_04_staff_auth_and_management_api`
- **Base Commit**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0`
- **Date**: 2026-12-13

---

## 1. Modified Tracked Files (11 files)

| File | Scope | Purpose |
|---|---|---|
| `backend/config/settings/base.py` | Backend Auth | Enable `auth`, `contenttypes`, `sessions`, `apps.accounts`, `AUTH_USER_MODEL`, `SessionAuthentication`, password validators, cookie flags, login throttle rates |
| `backend/config/settings/production.py` | Backend Auth | Explicitly assert `SESSION_COOKIE_SAMESITE = "Lax"` and `CSRF_COOKIE_SAMESITE = "Lax"` |
| `backend/config/urls.py` | Backend Routing | Mount `/api/v1/auth/` and `/api/v1/manage/` |
| `backend/apps/health/tests.py` | Backend Tests | Update PR01 placeholder route test so nonexistent manage route checks `404` and `/api/v1/manage/menu-items/` checks `403` |
| `admin-panel/vite.config.js` | Admin Mode B | Add dev-only `/api` proxy to Django for Same-Origin local dev while preserving GitHub Pages `base` |
| `admin-panel/src/App.jsx` | Admin Mode A/B | Dual-mode orchestration (Mode A zero-network demo vs Mode B session auth, live `/manage/*` CRUD, archive, reorder, expiry handling) |
| `admin-panel/src/components/RecordEditor.jsx` | Admin Mode A/B | Mode B integer Toman validation, Jalali date/recurrence inputs, `hidden` event status, D08 deferred upload note; Mode A preserved |
| `admin-panel/src/layouts/Shell.jsx` | Admin Mode A/B | Display staff username and Logout button in Mode B; Mode A preserved |
| `admin-panel/src/pages/Settings.jsx` | Admin Mode A/B | Sync async loaded settings and live-mode saving state |
| `admin-panel/src/services/content.js` | Admin Mode A/B | Add Persian label for `hidden` event status |
| `admin-panel/src/styles/app.css` | Admin Mode B | Minimal styling for `.admin-auth-screen`, `.admin-auth-card`, `.admin-status-banner`, `.logout-button` |

---

## 2. New Files (29 files)

### Backend Identity App (`apps.accounts`)
- `backend/apps/accounts/__init__.py`
- `backend/apps/accounts/apps.py`
- `backend/apps/accounts/models.py`
- `backend/apps/accounts/permissions.py`
- `backend/apps/accounts/throttling.py`
- `backend/apps/accounts/serializers.py`
- `backend/apps/accounts/views.py`
- `backend/apps/accounts/urls.py`
- `backend/apps/accounts/tests.py`
- `backend/apps/accounts/migrations/__init__.py`
- `backend/apps/accounts/migrations/0001_initial.py`
- `backend/apps/accounts/management/__init__.py`
- `backend/apps/accounts/management/commands/__init__.py`
- `backend/apps/accounts/management/commands/provision_staff.py`

### Backend Management API (`apps.catalog`)
- `backend/apps/catalog/manage_serializers.py`
- `backend/apps/catalog/manage_views.py`
- `backend/apps/catalog/manage_urls.py`
- `backend/apps/catalog/tests/test_management_api.py`

### Admin Panel Mode B & Tests
- `admin-panel/src/services/api.js`
- `admin-panel/src/services/adminAdapter.js`
- `admin-panel/src/components/LoginView.jsx`
- `tests/adminPanelMode.test.tsx`

### PR04 Verification Reports & Logs
- `docs/verification/pr04/pr04-implementation-report.md`
- `docs/verification/pr04/pr04-security-audit.md`
- `docs/verification/pr04/pr04-test-report.md`
- `docs/verification/pr04/pr04-file-inventory.md`
- `docs/verification/pr04/pr04-independent-audit-report.md`
- `docs/verification/pr04/logs/backend-pg18-tests.log`
- `docs/verification/pr04/logs/frontend-checks.log`

---

## 3. Untouched Protected Areas Verified

- `src/`: **0 files modified**
- `public/`: **0 files modified**
- `backend/apps/catalog/models.py`, `views.py`, `serializers.py`, `urls.py`, `recurrence.py`, `calendar.py`, `migrations/`: **0 files modified**
- `package.json`, `package-lock.json`, `admin-panel/package.json`, `backend/requirements/*`: **0 files modified**
- Previous `docs/verification/pr01..pr03` reports: **0 files modified**
