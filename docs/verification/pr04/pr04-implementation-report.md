# PR04 Implementation Report — Staff Auth, Management API & Admin Panel Mode B

- **Project**: Sinadia Art Gallery (`MahanMzi-git/cafe-menu-events`)
- **Branch**: `ali_04_staff_auth_and_management_api`
- **Worktree**: `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr04`
- **Base Commit (`origin/main`)**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0` (PR #29 merge commit)
- **PR03 Implementation Ancestor**: `a8338e3a29f0827b27821ee863280958f7f5facf` (verified ancestor of `origin/main`)
- **Date**: 2026-12-13
- **Status**: Uncommitted, unstaged, ready for independent review

---

## 1. Approved Owner Decisions Implemented

| Decision | Requirement | Implementation Evidence |
|---|---|---|
| **D04** | Custom Django User model (`AbstractUser`), native `is_staff`/`is_superuser`, no public registration, CLI-only staff provisioning | `backend/apps/accounts/models.py` (`User(AbstractUser)`), `AUTH_USER_MODEL = "accounts.User"` in `backend/config/settings/base.py`, `backend/apps/accounts/migrations/0001_initial.py`, `backend/apps/accounts/management/commands/provision_staff.py` |
| **D03** | Same-Origin Django Session + CSRF (`SameSite=Lax`, `HttpOnly=True`, `Secure=True` in prod), no cross-origin credentialed CORS, no browser storage of session/credentials, GitHub Pages Mode A preserved | `backend/config/settings/base.py`, `backend/config/settings/production.py`, `backend/apps/accounts/views.py`, `admin-panel/src/services/api.js` (`resolveSameOriginApiBase`), `admin-panel/vite.config.js` (dev-only `/api` proxy) |
| **D07** | Archive / Soft Delete default policy reusing existing model lifecycle fields; reject physical deletion of referenced categories | `backend/apps/catalog/manage_views.py`: `MenuItem` → `is_available=False`; `EventSeries` → `status="hidden"`; `GalleryCollection` → `status="draft"`; `MenuCategory`/`EventCategory` → `409 Conflict` if referenced; `EditorialBlock` & `PublicSiteSettings` → `405` on `DELETE` |
| **SCOPE** | Backend Auth + Management API (`/api/v1/manage/*`) + Admin Panel Mode B (`admin-panel/`); exclude D08 binary media upload, D06 public/manage `GalleryItem`, D05 DB reservations, D03/D10 prod infra | Zero changes in `src/` or `/api/v1/public/*`; `GalleryItem` excluded (returns 404); binary file upload disabled in Mode B with explicit PR05 note |

---

## 2. Database Migration Graph & Safety

- Added `apps.accounts` (`0001_initial.py`) alongside Django's built-in `auth`, `contenttypes`, and `sessions` apps.
- Existing `apps.catalog` migrations (`0001_initial`, `0002_strict_prices_and_event_clock_constraints`, `0003_stabilize_constraints_normalization_and_visibility`) were NOT modified or rewritten.
- Verified clean forward migration from scratch on PostgreSQL 18 (`manage.py migrate`, `manage.py check` = 0 issues, `manage.py makemigrations --check --dry-run` = `No changes detected`).

---

## 3. API Endpoint Inventory

### Authentication (`/api/v1/auth/`)
- `GET /api/v1/auth/csrf/` — Issues `csrftoken` cookie and JSON token (`AllowAny`, `Cache-Control: no-store`).
- `POST /api/v1/auth/login/` — CSRF-protected (`@csrf_protect`), dual-throttled (`LoginIPRateThrottle` + `LoginAccountRateThrottle`, `5/minute`), authenticates active `is_staff` users, rotates session & CSRF token, returns uniform `401` on failure.
- `POST /api/v1/auth/logout/` — Flushes session (`IsAuthenticated`, CSRF-protected).
- `GET /api/v1/auth/me/` — Returns current staff user profile (`IsStaffUser`, never exposes password hash).

### Authenticated Staff Management (`/api/v1/manage/`, all require `IsStaffUser`)
- `GET, POST /api/v1/manage/menu-categories/` | `GET, PATCH, DELETE /api/v1/manage/menu-categories/<pk>/` | `POST /api/v1/manage/menu-categories/reorder/`
- `GET, POST /api/v1/manage/menu-items/` | `GET, PATCH, DELETE /api/v1/manage/menu-items/<pk>/` | `POST /api/v1/manage/menu-items/reorder/`
- `GET, PUT /api/v1/manage/homepage-favorites/`
- `GET, POST /api/v1/manage/event-categories/` | `GET, PATCH, DELETE /api/v1/manage/event-categories/<pk>/` | `POST /api/v1/manage/event-categories/reorder/`
- `GET, POST /api/v1/manage/events/` | `GET, PATCH, DELETE /api/v1/manage/events/<pk>/`
- `POST /api/v1/manage/events/<pk>/occurrences/cancel/` (delegates to `recurrence.cancel_occurrence`)
- `POST /api/v1/manage/events/<pk>/occurrences/edit/` (delegates to `recurrence.edit_occurrence`)
- `POST /api/v1/manage/events/<pk>/edit-future/` (delegates to `recurrence.edit_selected_and_future`)
- `POST /api/v1/manage/events/<pk>/stop/` (delegates to `recurrence.stop_future_occurrences`)
- `POST /api/v1/manage/events/<pk>/unstop/` (delegates to `recurrence.unstop_future_occurrences`)
- `GET, POST /api/v1/manage/gallery-collections/` | `GET, PATCH, DELETE /api/v1/manage/gallery-collections/<pk>/` | `POST /api/v1/manage/gallery-collections/reorder/`
- `GET /api/v1/manage/editorial-blocks/` | `GET, PATCH /api/v1/manage/editorial-blocks/<block_key>/`
- `GET, PUT, PATCH /api/v1/manage/site-settings/`

---

## 4. Admin Panel Mode A vs. Mode B & Deployment Topology

- **Mode A (`VITE_ADMIN_API_BASE_URL` unset)**: Static `seed.json` demo for GitHub Pages (`/cafe-menu-events/admin/`). Issues zero network requests. Verified by Vitest (`tests/adminPanelMode.test.tsx`) and `admin-panel` Mode A build.
- **Mode B (`VITE_ADMIN_API_BASE_URL=/api/v1`)**:
  - Enforces Same-Origin URL validation (`resolveSameOriginApiBase`), rejecting cross-origin credentialed targets.
  - Checks `GET /api/v1/auth/me/` on mount; renders `<LoginView>` when unauthenticated; never silently falls back to `seed.json` on error.
  - Sends `credentials: "include"` and in-memory `X-CSRFToken` on unsafe mutations; never writes credentials or session IDs to `localStorage` or `sessionStorage`.
  - **Local development proxy**: `admin-panel/vite.config.js` proxies `/api` to `VITE_DEV_PROXY_TARGET` (default `http://127.0.0.1:8000`) during `vite dev` only.
  - **Production reverse-proxy assumption**: A same-origin reverse proxy (e.g., Nginx/Caddy, deferred to PR05+ per D03/D10) serves the frontend and routes `/api/` to Django under the same HTTPS origin.

---

## 5. Preservation Guarantees

- **Public website (`src/`)**: `git diff --name-only -- src/` is empty (0 files changed).
- **Public API (`/api/v1/public/*`)**: `backend/apps/catalog/views.py`, `serializers.py`, `urls.py`, `models.py`, `recurrence.py`, and `calendar.py` were not modified.
- **Deferred Work**: Binary media upload pipeline (D08), public/manage `GalleryItem` (D06), database-backed reservations (D05), production reverse proxy / TLS / backup / CI (D03/D10).
- **Known Pre-Existing Issue (Unrelated to PR04)**: ShopPage Escape-key behavior on desktop/tablet (documented in PR02/PR03 baselines; untouched by PR04).
