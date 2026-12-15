# PR04 Complete Independent Source-Code, Security, Database, API & Frontend Audit

- **Project**: Sinadia Art Gallery (`MahanMzi-git/cafe-menu-events`)
- **Worktree Audited**: `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr04`
- **Branch**: `ali_04_staff_auth_and_management_api`
- **Expected & Verified Base (`origin/main`)**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0`
- **PR03 Ancestor Verified**: `a8338e3a29f0827b27821ee863280958f7f5facf` (`git merge-base --is-ancestor` exit `0`)
- **Audit Mode**: Strictly Read-Only (zero source edits, zero staging/commits/pushes/PRs/merges)
- **Audit Date**: 2026-12-13

---

## 1. Executive Summary and Final Verdict

**Final Verdict**: **`APPROVED AFTER REMEDIATION`**

PR04 implements the four owner-approved decisions (`D04` custom `accounts.User` model, `D03` Same-Origin Django Session + CSRF authentication, `D07` archive/soft-delete default policy, and PR04 scope covering Backend Auth + `/api/v1/manage/*` + `admin-panel/` Mode B) cleanly within the approved boundary:
- **Zero changes** were made to the public website (`src/`, `public/`), public API (`/api/v1/public/*`), catalog models/migrations (`backend/apps/catalog/models.py`, `migrations/`), or dependency manifests (`package.json`, `backend/requirements/*`).
- All **116 Django tests pass on PostgreSQL 18**, all **50 Vitest tests pass**, `tsc --noEmit` exits `0`, root and `admin-panel` Mode A/Mode B production builds succeed, and live Chromium E2E + responsive checks across `375px`–`1440px` pass.

However, an independent line-by-line source audit identified **0 Critical**, **0 High**, **6 Medium**, and **6 Low/Informational** concrete findings that should be remediated before committing PR04 to GitHub:
- **MED-01**: Four event action views call `request.data.get(...)` without checking `isinstance(request.data, dict)`, causing an unhandled `AttributeError` (`HTTP 500`) on non-object JSON payloads (e.g., `[]`).
- **MED-02**: `_next_position(Model.objects.select_for_update())` runs `.aggregate(Max("position"))`, which drops `FOR UPDATE` in PostgreSQL and does not actually lock against concurrent auto-position inserts.
- **MED-03**: `ManageHomepageFavoritesView.put()` deletes and reinserts all rows without row/table locking, risking `IntegrityError` under concurrent `PUT` requests.
- **MED-04**: `ManageMenuCategoryDetailView.delete()` and `ManageEventCategoryDetailView.delete()` do not catch `(ProtectedError, IntegrityError)` on `category.delete()`, risking `HTTP 500` instead of `409 Conflict` under a concurrent child insert race.
- **MED-05**: `LoginIPRateThrottle` uses DRF's default `get_ident()` without `NUM_PROXIES`, allowing spoofed `X-Forwarded-For` headers to bypass IP-level throttling (account-level throttling still holds), and `CACHES` uses process-local `LocMemCache`.
- **MED-06**: `admin-panel/src/App.jsx` calls `setConfigError(...)` inside `useMemo` (state update during render) and lacks an abort/sequence guard on `loadLiveData()` against concurrent logout.

None of these are architectural blockers, and all 6 Medium items have small, localized, zero-breaking-change remediations listed in Section 18.

---

## 2. Repository, Branch, Base Commit, and Git Status Verification

Independently executed read-only commands in `C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr04`:

```text
=== TOPLEVEL ===
C:/Users/FrsCo/Documents/ChatGPT/sinadia/cafe-menu-events-pr04
=== BRANCH ===
ali_04_staff_auth_and_management_api
=== HEAD ===
aafe1682e797040f7f5a6819e74bfb16f79c82d0
=== ORIGIN_MAIN ===
aafe1682e797040f7f5a6819e74bfb16f79c82d0
=== PR03_ANCESTOR ===
exit=0
=== STAGED ===
(empty)
=== DIFF_CHECK ===
exit=0
```

- **Verified fact**: `HEAD` equals `origin/main` (`aafe1682e797040f7f5a6819e74bfb16f79c82d0`), PR03 (`a8338e3a29f0827b27821ee863280958f7f5facf`) is a verified ancestor, `0` files are staged, `0` commits have been made on the branch, and `git diff --check` exits `0`.
- **Note (Informational)**: Git reported CRLF line-ending normalization warnings for `admin-panel/src/App.jsx` and `admin-panel/vite.config.js` (LF in working copy on Windows `core.autocrlf=true`). No trailing whitespace or conflict markers exist.

---

## 3. Complete Changed and Untracked Files Inventory

Recalculated directly from `git status --short --untracked-files=all` and `git diff --stat`:

### Modified Tracked Files (11 files, +624 / -128 lines)
1. `admin-panel/src/App.jsx` (+490 / -79)
2. `admin-panel/src/components/RecordEditor.jsx` (+30 / -19)
3. `admin-panel/src/layouts/Shell.jsx` (+5 / -2)
4. `admin-panel/src/pages/Settings.jsx` (+8 / -3)
5. `admin-panel/src/services/content.js` (+1 / -1)
6. `admin-panel/src/styles/app.css` (+51 / -0)
7. `admin-panel/vite.config.js` (+10 / -0)
8. `backend/apps/health/tests.py` (+3 / -1)
9. `backend/config/settings/base.py` (+38 / -7)
10. `backend/config/settings/production.py` (+2 / -0)
11. `backend/config/urls.py` (+2 / -0)

### Untracked New Files (29 files prior to this report; 30 including this report)
- **Backend Identity (`backend/apps/accounts/` — 14 files)**:
  `__init__.py`, `apps.py`, `models.py`, `permissions.py`, `throttling.py`, `serializers.py`, `views.py`, `urls.py`, `tests.py`, `migrations/__init__.py`, `migrations/0001_initial.py`, `management/__init__.py`, `management/commands/__init__.py`, `management/commands/provision_staff.py`
- **Backend Management API (`backend/apps/catalog/` — 4 files)**:
  `manage_serializers.py`, `manage_urls.py`, `manage_views.py`, `tests/test_management_api.py`
- **Admin Panel Mode B & Frontend Tests (4 files)**:
  `admin-panel/src/components/LoginView.jsx`, `admin-panel/src/services/adminAdapter.js`, `admin-panel/src/services/api.js`, `tests/adminPanelMode.test.tsx`
- **Verification Reports & Logs (`docs/verification/pr04/` — 7 existing + this report)**:
  `pr04-implementation-report.md`, `pr04-security-audit.md`, `pr04-test-report.md`, `pr04-file-inventory.md`, `pr04-independent-audit-report.md`, `logs/backend-pg18-tests.log`, `logs/frontend-checks.log`, `PR04_COMPLETE_INDEPENDENT_AUDIT.md`

---

## 4. Approved Scope and Protected Areas Verification

Independently verified via:
```text
git diff --name-only -- src/ public/ package.json package-lock.json admin-panel/package.json \
  backend/requirements/ backend/apps/catalog/models.py backend/apps/catalog/views.py \
  backend/apps/catalog/serializers.py backend/apps/catalog/urls.py \
  backend/apps/catalog/recurrence.py backend/apps/catalog/calendar.py \
  backend/apps/catalog/migrations/
```
Output: **(empty — 0 files modified)**.

- **Verified facts**:
  - Public website (`src/`, `public/`): 100% untouched.
  - Public API (`/api/v1/public/*`): 100% untouched.
  - Dependencies/lockfiles: 0 new Python or npm dependencies installed.
  - Deferred features (`GalleryItem` public/manage endpoints, D08 binary media uploads, D05 DB reservations, D03/D10 prod proxy/TLS/CI): confirmed absent (`GET /api/v1/manage/gallery-items/` and `/api/v1/public/gallery-items/` return `404`).

---

## 5. Custom User Model and Migration Safety Audit

- **Files inspected**: `backend/config/settings/base.py:51-78`, `backend/apps/accounts/models.py:1-13`, `backend/apps/accounts/migrations/0001_initial.py:1-45`, `backend/apps/accounts/management/commands/provision_staff.py:1-93`.
- **Verified facts**:
  - `AUTH_USER_MODEL = "accounts.User"` (`base.py:71`) is configured before any `auth`/`accounts`/`sessions` migrations have ever been applied in this repository.
  - `accounts.0001_initial` (`0001_initial.py:13-15`) depends only on `('auth', '0012_alter_user_first_name_max_length')` and declares `'swappable': 'AUTH_USER_MODEL'`.
  - Existing `catalog` migrations (`0001`–`0003`) have zero foreign keys to `auth` or `User` and zero dependencies on `accounts`/`auth`/`sessions`.
  - Clean PostgreSQL 18 migration run (`backend-pg18-tests.log`) applied `contenttypes` (0001–0002), `auth` (0001–0012), `accounts.0001_initial`, `catalog` (0001–0003), and `sessions.0001_initial` cleanly with `No changes detected` on `makemigrations --check --dry-run`.
  - `provision_staff.py` supports `--password-env` (avoiding shell-history exposure), validates passwords via `django.contrib.auth.password_validation.validate_password()` (with `min_length=10` in `base.py:75`), and refuses overwriting existing users without `--update`.
- **Unverified assumption / Missing test (LOW-01)**: While migrating a *clean* DB is verified and the dependency graph is disjoint, there is no automated test rehearsing an *upgrade* migration on an existing database that already has `catalog` 0001–0003 rows before applying `contenttypes`/`auth`/`accounts`/`sessions`.
- **Low finding (LOW-02)**: `provision_staff.py:58` uses `User.objects.filter(username=username).first()` rather than `select_for_update()` inside `@transaction.atomic`, and `--update` unconditionally forces `is_active=True` and `is_staff=True` without a deactivation flag.

---

## 6. Authentication, Session, CSRF, Cookie, and Throttling Security Audit

- **Files inspected**: `backend/apps/accounts/views.py:1-92`, `throttling.py:1-30`, `permissions.py:1-10`, `serializers.py:1-24`, `urls.py:1-10`, `backend/config/settings/base.py:106-136`, `backend/config/settings/production.py:33-42`.
- **Verified facts**:
  - **Login CSRF**: `StaffLoginView` (`views.py:34`) applies `@method_decorator(csrf_protect, name="dispatch")`, closing DRF `APIView.as_view()`'s default `csrf_exempt` gap for anonymous `POST` requests. Tested with `APIClient(enforce_csrf_checks=True)` (`403` without token).
  - **Session & CSRF rotation**: `django.contrib.auth.login(request, user)` (`views.py:61`) cycles session key and rotates CSRF token; `StaffLoginView` returns the rotated `csrfToken` in JSON (`views.py:66`). `logout(request)` (`views.py:80`) flushes session.
  - **Uniform auth failure**: `views.py:53-59` returns identical `401 {"detail": "Invalid credentials."}` for nonexistent user, wrong password, inactive staff, and active non-staff users.
  - **Cookie flags**: `SESSION_COOKIE_HTTPONLY = True`, `SESSION_COOKIE_SAMESITE = "Lax"`, `CSRF_COOKIE_SAMESITE = "Lax"`, `SESSION_COOKIE_AGE = 43200` (`base.py:113-118`); `SESSION_COOKIE_SECURE = True`, `CSRF_COOKIE_SECURE = True`, `SECURE_SSL_REDIRECT = True`, `SECURE_HSTS_SECONDS = 31536000` (`production.py:33-39`).
  - **No public signup**: `/register/`, `/signup/`, `/users/` all return `404`.
  - **No password exposure**: `StaffUserSerializer` (`serializers.py:13-24`) exposes only `id, username, first_name, last_name, email, is_staff, is_superuser`.
- **Medium finding (MED-05 — `backend/apps/accounts/throttling.py:12` & `backend/config/settings/base.py:106-111`)**:
  - `LoginIPRateThrottle.get_cache_key()` calls `self.get_ident(request)`. Without `REST_FRAMEWORK["NUM_PROXIES"]` configured, DRF trusts client-supplied `X-Forwarded-For`, allowing an attacker to rotate fake `X-Forwarded-For` values to bypass IP throttling (note: `LoginAccountRateThrottle` still throttles per username at `5/minute`).
  - `CACHES["default"]` is `LocMemCache` (`base.py:106-111`), which is per-process and does not share throttle counters across multiple production workers.
- **Low finding (LOW-03 — `backend/apps/accounts/views.py:17-19`)**: `_no_store()` is redundant alongside `@method_decorator(never_cache, name="dispatch")` (which overwrites `Cache-Control` with `max-age=0, no-cache, no-store, must-revalidate, private`).

---

## 7. Complete Management API Endpoint and Permission Matrix

Every URL in `backend/apps/catalog/manage_urls.py:29-53` routes to a subclass of `StaffManagementAPIView` (`manage_views.py:120-129`), which enforces `permission_classes = [IsStaffUser]` (`is_authenticated and is_active and is_staff`), inherits `SessionAuthentication` (enforcing CSRF on unsafe methods), and sets `Cache-Control: no-store`.

| URL Pattern (`/api/v1/manage/...`) | View Class | Allowed Methods | Anon / Non-Staff | Staff / Superuser | CSRF on Unsafe |
|---|---|---|---|---|---|
| `menu-categories/` | `ManageMenuCategoryListCreateView` | GET, POST, HEAD, OPTIONS | 403 | 200 / 201 | Enforced |
| `menu-categories/reorder/` | `ManageMenuCategoryReorderView` | POST, OPTIONS | 403 | 200 | Enforced |
| `menu-categories/<int:pk>/` | `ManageMenuCategoryDetailView` | GET, PATCH, DELETE, HEAD, OPTIONS | 403 | 200 / 409 | Enforced |
| `menu-items/` | `ManageMenuItemListCreateView` | GET, POST, HEAD, OPTIONS | 403 | 200 / 201 | Enforced |
| `menu-items/reorder/` | `ManageMenuItemReorderView` | POST, OPTIONS | 403 | 200 | Enforced |
| `menu-items/<int:pk>/` | `ManageMenuItemDetailView` | GET, PATCH, DELETE, HEAD, OPTIONS | 403 | 200 (archive) | Enforced |
| `homepage-favorites/` | `ManageHomepageFavoritesView` | GET, PUT, HEAD, OPTIONS | 403 | 200 | Enforced |
| `event-categories/` | `ManageEventCategoryListCreateView` | GET, POST, HEAD, OPTIONS | 403 | 200 / 201 | Enforced |
| `event-categories/reorder/` | `ManageEventCategoryReorderView` | POST, OPTIONS | 403 | 200 | Enforced |
| `event-categories/<int:pk>/` | `ManageEventCategoryDetailView` | GET, PATCH, DELETE, HEAD, OPTIONS | 403 | 200 / 409 | Enforced |
| `events/` | `ManageEventSeriesListCreateView` | GET, POST, HEAD, OPTIONS | 403 | 200 / 201 | Enforced |
| `events/<int:pk>/` | `ManageEventSeriesDetailView` | GET, PATCH, DELETE, HEAD, OPTIONS | 403 | 200 (archive) | Enforced |
| `events/<int:pk>/occurrences/cancel/` | `ManageEventCancelOccurrenceView` | POST, OPTIONS | 403 | 200 | Enforced |
| `events/<int:pk>/occurrences/edit/` | `ManageEventEditOccurrenceView` | POST, OPTIONS | 403 | 200 | Enforced |
| `events/<int:pk>/edit-future/` | `ManageEventEditFutureView` | POST, OPTIONS | 403 | 200 | Enforced |
| `events/<int:pk>/stop/` | `ManageEventStopView` | POST, OPTIONS | 403 | 200 | Enforced |
| `events/<int:pk>/unstop/` | `ManageEventUnstopView` | POST, OPTIONS | 403 | 200 | Enforced |
| `gallery-collections/` | `ManageGalleryCollectionListCreateView` | GET, POST, HEAD, OPTIONS | 403 | 200 / 201 | Enforced |
| `gallery-collections/reorder/` | `ManageGalleryCollectionReorderView` | POST, OPTIONS | 403 | 200 | Enforced |
| `gallery-collections/<int:pk>/` | `ManageGalleryCollectionDetailView` | GET, PATCH, DELETE, HEAD, OPTIONS | 403 | 200 (archive) | Enforced |
| `editorial-blocks/` | `ManageEditorialBlockListView` | GET, HEAD, OPTIONS | 403 | 200 | N/A |
| `editorial-blocks/<str:block_key>/` | `ManageEditorialBlockDetailView` | GET, PATCH, HEAD, OPTIONS | 403 | 200 (DELETE→405) | Enforced |
| `site-settings/` | `ManageSiteSettingsView` | GET, PUT, PATCH, HEAD, OPTIONS | 403 | 200 (DELETE→405) | Enforced |

---

## 8. Serializer Validation and Database Transaction Safety

- **Verified strengths**:
  - Every model write goes through `_save_with_full_clean()` (`manage_views.py:106-117`), invoking Django `full_clean()` inside `transaction.atomic()` and translating `DjangoValidationError`/`IntegrityError` to `400`.
  - `ManageSiteSettingsView._get_or_create_singleton()` (`manage_views.py:826-835`) correctly uses an inner `with transaction.atomic():` savepoint so catching `IntegrityError` under concurrent first-creation does NOT poison the outer PostgreSQL transaction.
  - `ManageMenuItemSerializer.validate_price_toman()` (`manage_serializers.py:109-114`) rejects booleans, non-integers, and negative integers, preserving integer Toman storage (`190000`).
- **Medium finding (MED-01 — `backend/apps/catalog/manage_views.py:576-697`)**:
  - `ManageEventCancelOccurrenceView.post` (line 578), `ManageEventEditOccurrenceView.post` (line 598), `ManageEventEditFutureView.post` (line 632), and `ManageEventStopView.post` (line 672) call `request.data.get(...)` without checking `isinstance(request.data, dict)`. Sending a JSON array `[]` or primitive `"x"` triggers an unhandled `AttributeError` (`HTTP 500`) instead of `HTTP 400`.
- **Medium finding (MED-03 — `backend/apps/catalog/manage_views.py:324-335`)**:
  - `ManageHomepageFavoritesView.put()` executes `HomepageFavorite.objects.all().delete()` and inserts new rows inside `transaction.atomic()` without locking existing rows (`select_for_update()`). Two concurrent `PUT` calls on PostgreSQL (`READ COMMITTED`) can race and fail with `IntegrityError` (`400`) instead of serializing cleanly.
- **Low finding (LOW-04 — `backend/apps/catalog/manage_views.py:520-522`)**:
  - `ManageEventSeriesDetailView.patch()` copies `title`, `description`, `image`, `alt` directly from `request.data` without a DRF serializer validating field types before passing to `edit_entire_series()`.

---

## 9. Reordering, PostgreSQL Constraints, and Concurrency Audit

- **`_atomic_reorder()` (`backend/apps/catalog/manage_views.py:62-104`) — Verified Sound**:
  - Locks all rows in scope via `queryset.select_for_update().order_by("position", "pk")` (deterministic lock ordering avoids deadlocks between concurrent reorders of the same scope).
  - Rejects duplicate IDs (`ReorderIdsSerializer.validate_ids`, `manage_serializers.py:123-126`), missing IDs, unknown IDs, and cross-audience IDs (`GalleryReorderSerializer` + `GalleryCollection.objects.filter(audience=audience)`).
  - Performs a two-phase positive-offset shift (`offset = max(pos) + len(rows) + 10`, then `1..N`), cleanly supporting both **immediate** (`MenuCategory`, `EventCategory`, `GalleryCollection`) and **deferred** (`MenuItem`) PostgreSQL unique constraints. Verified on PostgreSQL 18.
- **Medium finding (MED-02 — `backend/apps/catalog/manage_views.py:57-59, 150, 244, 356, 721-723, 747-749`)**:
  - `_next_position(queryset)` calls `queryset.aggregate(max_pos=Max("position"))` on a `select_for_update()` queryset. PostgreSQL forbids `FOR UPDATE` with aggregate functions, and Django's `SQLAggregateCompiler` strips `FOR UPDATE` from aggregate queries. Therefore, concurrent `POST` creates omitting `position` do NOT serialize via row locks and can collide on the unique constraint (`400`).
- **Low finding (LOW-05 — `backend/apps/catalog/manage_views.py:263, 274`)**:
  - `MenuItem.objects.select_for_update().select_related("category")` locks both the `MenuItem` and its parent `MenuCategory` row; using `select_for_update(of=("self",))` reduces unnecessary lock contention.

---

## 10. D07 Archive and Referential Integrity Audit

Verified actual `DELETE` handler implementations across all 7 managed models:

| Model | `DELETE` Behavior (`manage_views.py`) | Physical Delete? | Public API Effect | Historical Integrity |
|---|---|---|---|---|
| `MenuItem` | Sets `is_available = False` (`270-283`) | **No** (`200`, `action="archived"`) | Excluded from `/public/menu/` & favorites | Preserves `HomepageFavorite` FK, `legacy_id`, price |
| `MenuCategory` | `409 Conflict` if `items.count() > 0`; else `delete()` (`184-198`) | Only if unreferenced | Removed only if empty | Protected by `PROTECT` FK (see MED-04 race) |
| `EventSeries` | Sets `status = HIDDEN` (`556-570`) | **No** (`200`, `action="archived"`) | Excluded from `/public/events/` | Preserves all `EventSchedule` revisions & exceptions |
| `EventCategory` | `409 Conflict` if `schedules.count() > 0`; else `delete()` (`390-404`) | Only if unreferenced | Removed only if empty | Protected by `PROTECT` FK (see MED-04 race) |
| `GalleryCollection` | Sets `status = DRAFT` (`755-768`) | **No** (`200`, `action="archived"`) | Excluded from `/public/gallery/` | Preserves `GalleryItem` FK & `legacy_id` |
| `EditorialBlock` | `DELETE` not in `http_method_names` (`800`) | **No** (`405`) | N/A | Always preserved |
| `PublicSiteSettings` | `DELETE` not in `http_method_names` (`824`) | **No** (`405`) | N/A | Always preserved |

- **Medium finding (MED-04 — `backend/apps/catalog/manage_views.py:185-198, 391-404`)**:
  - If a concurrent `POST` creates a child `MenuItem` or `EventSchedule` between `count()` and `category.delete()`, Django raises `ProtectedError` (or `IntegrityError`), which is uncaught in `delete()` and returns `HTTP 500` instead of `409 Conflict`.

---

## 11. Event Recurrence, Jalali Calendar, and Legacy Data Audit

- **Verified facts**:
  - All 6 event mutation endpoints delegate directly to existing `recurrence.py` domain services without duplicating recurrence logic: `edit_entire_series` (`manage_views.py:542`), `cancel_occurrence` (`586`), `edit_occurrence` (`620`), `edit_selected_and_future` (`660`), `stop_future_occurrences` (`680`), `unstop_future_occurrences` (`693`).
  - Jalali dates are parsed via `calendar.parse_jalali_date()` (`manage_serializers.py:37`) and formatted via `format_jalali_date()` / `format_jalali_display_label()` under `Asia/Tehran`.
  - Legacy unconfirmed events (`program-reading`, `program-painting`, `program-music`, `program-kids`) are returned in `GET /api/v1/manage/events/` (`EventSeries.objects.administrative()`), cannot be promoted to `status="published"` (`EventSeries.clean()` raises `ValidationError` → `400`, verified in `test_management_api.py:296-303`), and remain excluded from `/api/v1/public/events/`.

---

## 12. Admin Panel Mode A and Mode B Audit

- **Mode A (`VITE_ADMIN_API_BASE_URL` unset)**:
  - `isLiveBackendMode()` returns `false` (`api.js:23-25`).
  - `App.jsx:53-54` initializes `data` from `structuredClone(seed)` and `authStatus = 'authenticated'`; `apiClient` is `null`; `useEffect` (`App.jsx:104`) returns immediately. **Zero network requests are made** (verified by `tests/adminPanelMode.test.tsx:58-68`).
- **Mode B (`VITE_ADMIN_API_BASE_URL=/api/v1`)**:
  - `resolveSameOriginApiBase()` (`api.js:33-58`) accepts same-origin relative paths (`/api/v1`) or matching `window.location.origin` URLs and throws `AdminApiError(code="CROSS_ORIGIN_BLOCKED")` for cross-origin or protocol-relative (`//`) URLs.
  - `createAdminApiClient()` sends `credentials: 'include'`, bootstraps CSRF via `GET /auth/csrf/`, sends `X-CSRFToken` on all unsafe methods, rotates the in-memory CSRF token on response, and never touches `localStorage` or `sessionStorage`.
  - On mount (`App.jsx:103-126`), checks `GET /auth/me/` for session restoration; unauthenticated users see `<LoginView>` only; API errors display an explicit error banner + Retry button without falling back to `seed.json`.
  - Local dev proxy in `admin-panel/vite.config.js:8-15` proxies `/api` to `VITE_DEV_PROXY_TARGET` (dev server only; GitHub Pages `base: '/cafe-menu-events/admin/'` unchanged).

---

## 13. Frontend Security, Error Handling, and State Management

- **Medium finding (MED-06 — `admin-panel/src/App.jsx:76-84, 86-101, 155-168`)**:
  1. `App.jsx:81` calls `setConfigError(...)` inside `useMemo`, violating React's pure-render rule if `VITE_ADMIN_API_BASE_URL` is misconfigured.
  2. `loadLiveData()` (`App.jsx:86-101`) has no abort/sequence guard; if `handleLogout()` runs while `fetchAllAdminData()` is in flight, the resolving promise can write stale data back into React state after logout resets it to `EMPTY_ADMIN_DATA`.
- **Low finding (LOW-06 — `admin-panel/src/App.jsx:197-228` & `admin-panel/src/services/api.js:142`)**:
  1. `Management.jsx` renders reorder arrows for `events`, whereas `reorderAdminRecords` rejects `events` (events are date-ordered), resulting in an error toast if clicked in Mode B.
  2. `api.js:142` treats all `403` responses (including a stale CSRF token) as session expiry, transitioning to `<LoginView>` (fail-closed and safe, though slightly abrupt if only CSRF rotated in another tab).

---

## 14. Automated Test Quality and Missing Coverage

### Executed & Verified Test Evidence (Inline Excerpts)
- **PostgreSQL 18 Backend (`docs/verification/pr04/logs/backend-pg18-tests.log`)**:
  - `manage.py check`: `System check identified no issues (0 silenced).`
  - `manage.py makemigrations --check --dry-run`: `No changes detected`
  - `manage.py test -v 2`: **`Ran 116 tests — OK`** (10 `apps.accounts` tests, 10 `test_management_api` tests, 96 existing PR01–PR03 tests).
- **Frontend (`docs/verification/pr04/logs/frontend-checks.log`)**:
  - `tsc --noEmit`: exit `0`
  - `vitest run`: **`Test Files 11 passed (11), Tests 50 passed (50)`** (7 new `adminPanelMode.test.tsx` tests + 43 existing)
  - `npm run build` (root), `node scripts/check-build.mjs`, `admin-panel` Mode A build, `admin-panel` Mode B build: all exit `0`.

### Missing Test Coverage Identified
1. **Non-dict JSON payload tests** (`[]`, `"str"`) on `/events/<pk>/occurrences/cancel/`, `/occurrences/edit/`, `/edit-future/`, `/stop/` (would have caught MED-01).
2. **Production cookie settings assertion** (`config.settings.production` `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE`, `SESSION_COOKIE_SAMESITE`, `CSRF_COOKIE_SAMESITE`).
3. **Concurrent PostgreSQL write tests** for `_next_position` auto-positioning, `PUT /homepage-favorites/`, and `PATCH /site-settings/` singleton creation.
4. **Upgrade migration test**: migrating `catalog` 0001–0003 with existing rows, then migrating `contenttypes`/`auth`/`accounts`/`sessions` on top.
5. **Full Mode B `App` Vitest integration test** (end-to-end mocked `App` mount → LoginView → login → Dashboard → 403 expiry → LoginView, plus cross-origin config error render).

---

## 15. Browser and Responsive Verification

Verified in real Chromium (`BROWSER_HOST_FACTS`: `visited_origins: http://127.0.0.1:5178, http://127.0.0.1:4174`, `blocked_origins: none`):
- **Admin Panel Mode B (`http://127.0.0.1:5178/cafe-menu-events/admin/` → live Django + PG18)**:
  - Unauthenticated login gate (`PASS`), invalid login `401` (`PASS`), valid login `pr04_staff` loading 54 menu items / 9 categories / 4 hidden legacy events / 7 gallery collections / 6 editorial blocks (`PASS`), reload session restoration (`PASS`), logout `POST /api/v1/auth/logout/` (`PASS`), `0` console errors, `0` broken visible images, `0` horizontal overflow at `375x812`, `390x844`, `768x1024`, `1024x768`, `1280x800`, `1440x900`.
  - *Tool limitation*: Browser sandbox restricts direct JS `localStorage`/`sessionStorage` enumeration; storage cleanliness was verified in Vitest (`tests/adminPanelMode.test.tsx:130-131`).
- **Public Website Mode A (`http://127.0.0.1:4174/`)**:
  - Home, Menu (`۱۹۰ تومان` abbreviated prices intact), Events (all 4 legacy events hidden), Shop: `0` console errors, `0` broken visible images, `0` horizontal overflow across all 6 viewports.
  - Pre-existing ShopPage Escape-key issue on desktop/tablet remains unrelated to PR04.

---

## 16. Complete File-by-File Audit Summary

| File | Status | Notes |
|---|---|---|
| `backend/config/settings/base.py` | Pass w/ note | Correct `AUTH_USER_MODEL`, session/CSRF flags; `LocMemCache` & `NUM_PROXIES` noted (MED-05) |
| `backend/config/settings/production.py` | Pass | Strict HTTPS cookie flags (`Secure`, `HttpOnly`, `SameSite=Lax`) |
| `backend/config/urls.py` | Pass | Cleanly mounts `/api/v1/auth/` and `/api/v1/manage/` |
| `backend/apps/health/tests.py` | Pass | Properly updates PR01 placeholder assertion |
| `backend/apps/accounts/{models,apps,permissions,serializers,urls}.py` | Pass | Clean D04 custom User & `IsStaffUser` |
| `backend/apps/accounts/migrations/0001_initial.py` | Pass | Clean dependency on `auth.0012` only; zero conflict with `catalog` |
| `backend/apps/accounts/views.py` | Pass w/ note | `@csrf_protect` on login is strong; redundant `_no_store` (LOW-03) |
| `backend/apps/accounts/throttling.py` | Needs fix | `get_ident()` XFF spoofing risk without `NUM_PROXIES` (MED-05) |
| `backend/apps/accounts/management/commands/provision_staff.py` | Pass w/ note | Secure `--password-env` + password validation; minor lock note (LOW-02) |
| `backend/apps/accounts/tests.py` | Pass w/ gap | 10 strong tests; add prod cookie & XFF tests |
| `backend/apps/catalog/manage_urls.py` | Pass | Clean REST routing, no `GalleryItem` exposure |
| `backend/apps/catalog/manage_serializers.py` | Pass w/ note | Strong validation; add dedicated PATCH serializer for events (LOW-04) |
| `backend/apps/catalog/manage_views.py` | Needs fix | MED-01 (non-dict JSON 500), MED-02 (`_next_position` lock), MED-03 (favorites lock), MED-04 (`ProtectedError` catch), LOW-05 (`of=("self",)`), dead `_no_store` |
| `backend/apps/catalog/tests/test_management_api.py` | Pass w/ gap | 10 thorough tests; add non-dict JSON & concurrency tests |
| `admin-panel/vite.config.js` | Pass | Dev-only `/api` proxy; GitHub Pages `base` preserved |
| `admin-panel/src/services/api.js` | Pass w/ note | Strong Same-Origin guard & in-memory CSRF; minor 403/CSRF note (LOW-06) |
| `admin-panel/src/services/adminAdapter.js` | Pass | Clean backend↔UI mapping; `galleryItems: []` enforces D06 deferral |
| `admin-panel/src/components/LoginView.jsx` | Pass | Clean validation, accessible error/status roles |
| `admin-panel/src/App.jsx` | Needs fix | MED-06 (`setConfigError` in `useMemo`, `loadLiveData` logout race); LOW-06 |
| `admin-panel/src/components/RecordEditor.jsx` | Pass | Clean Mode A/B branching; D08 upload deferred cleanly |
| `admin-panel/src/layouts/Shell.jsx` | Pass | Mode B staff username + Logout; Mode A untouched |
| `admin-panel/src/pages/Settings.jsx` | Pass | Properly syncs async settings |
| `admin-panel/src/services/content.js` & `styles/app.css` | Pass | Minimal additive `hidden` label and auth-card styles |
| `tests/adminPanelMode.test.tsx` | Pass w/ gap | 7 solid tests; add full Mode B `App` lifecycle test |

---

## 17. All Findings, Prioritized by Severity

| ID | Severity | Location | Summary |
|---|---|---|---|
| **MED-01** | Medium | `backend/apps/catalog/manage_views.py:578,598,632,672` | Unvalidated `request.data.get(...)` causes `HTTP 500` (`AttributeError`) on non-object JSON bodies in 4 event action views. |
| **MED-02** | Medium | `backend/apps/catalog/manage_views.py:57-59,150,244,356,721-723,747-749` | `_next_position(qs.select_for_update())` uses `.aggregate(Max(...))`, which drops `FOR UPDATE` in PostgreSQL and does not serialize concurrent auto-position creates. |
| **MED-03** | Medium | `backend/apps/catalog/manage_views.py:324-335` | `ManageHomepageFavoritesView.put()` deletes/reinserts all rows without locking, risking `IntegrityError` under concurrent `PUT`s. |
| **MED-04** | Medium | `backend/apps/catalog/manage_views.py:185-198,391-404` | `category.delete()` does not catch `(ProtectedError, IntegrityError)`, risking `HTTP 500` instead of `409 Conflict` on a concurrent child insert race. |
| **MED-05** | Medium | `backend/apps/accounts/throttling.py:12`, `backend/config/settings/base.py:106-111` | `LoginIPRateThrottle` uses `get_ident()` without `NUM_PROXIES` (spoofable `X-Forwarded-For`); `LocMemCache` is process-local across multi-worker deployments. |
| **MED-06** | Medium | `admin-panel/src/App.jsx:76-84,86-101,155-168` | `setConfigError(...)` called inside `useMemo` during render; `loadLiveData()` lacks an abort/sequence guard against concurrent logout. |
| **LOW-01** | Low | `backend/apps/accounts/tests.py` | Missing upgrade-migration test (existing PR01–PR03 DB → PR04 migrations) and production cookie-flag unit test. |
| **LOW-02** | Low | `backend/apps/accounts/management/commands/provision_staff.py:58` | Uses `.first()` instead of `select_for_update()` inside `@transaction.atomic`. |
| **LOW-03** | Low | `backend/apps/accounts/views.py:17-19`, `manage_views.py:52-54` | Redundant/unused `_no_store` helper functions. |
| **LOW-04** | Low | `backend/apps/catalog/manage_views.py:520-522` | Whole-series event `PATCH` copies raw text fields without a dedicated DRF serializer. |
| **LOW-05** | Low | `backend/apps/catalog/manage_views.py:263,274` | `select_for_update().select_related("category")` locks parent category row; `of=("self",)` is cleaner. |
| **LOW-06** | Low | `admin-panel/src/App.jsx:197-228`, `api.js:142` | Mode B `Management.jsx` still displays move arrows on date-ordered `events`; `403` CSRF mismatch triggers full logout flow. |

---

## 18. Required Remediations Before Commit

1. **Fix MED-01**: Validate `if not isinstance(request.data, dict): raise DRFValidationError(...)` in `ManageEventCancelOccurrenceView`, `ManageEventEditOccurrenceView`, `ManageEventEditFutureView`, and `ManageEventStopView` (and add regression tests).
2. **Fix MED-02**: Replace `_next_position(Model.objects.select_for_update())` aggregate with locking the highest-position row (`latest = queryset.select_for_update().order_by("-position").first(); return 1 if latest is None else latest.position + 1`) or PostgreSQL advisory lock.
3. **Fix MED-03**: Lock `HomepageFavorite` rows (`list(HomepageFavorite.objects.select_for_update())`) or serialize via PostgreSQL advisory lock before delete+reinsert in `ManageHomepageFavoritesView.put()`.
4. **Fix MED-04**: Catch `(ProtectedError, IntegrityError)` around `category.delete()` in `ManageMenuCategoryDetailView` and `ManageEventCategoryDetailView` and return `409 Conflict`.
5. **Fix MED-05**: Use `request.META.get("REMOTE_ADDR")` (or explicit `NUM_PROXIES = 0` default configurable via env) in `LoginIPRateThrottle` so spoofed `X-Forwarded-For` headers cannot bypass IP throttling; document shared cache requirement for multi-worker production in PR05+.
6. **Fix MED-06**: Return `{ client, configError }` purely from `useMemo` in `admin-panel/src/App.jsx` (no `setConfigError` during render) and add a monotonic request-ID / `loggedInRef` guard in `loadLiveData()` so an in-flight fetch cannot overwrite state after logout.
7. **Close key test gaps**: Add tests for MED-01 (non-dict JSON), MED-05 (XFF spoofing), `production.py` cookie flags, and Mode B `App` login/expiry/config-error flow.

---

## 19. Owner Decisions Required

**None.** All four PR04 owner decisions (`D04`, `D03`, `D07`, and PR04 scope) are already explicitly approved and respected. No new product or architectural decisions are required to complete the targeted remediations above.

---

## 20. Final Verdict and Commit/Push Readiness

- **Final Verdict**: **`APPROVED AFTER REMEDIATION`**
- **Commit/Push Readiness**: **Not yet ready to commit** until the 6 Medium remediations (MED-01 through MED-06) and their targeted regression tests are applied and re-verified on PostgreSQL 18 and Vitest.
- **Safety Confirmation**: Zero application source files were modified, zero files were staged, and no commit, push, PR, or merge was performed during this audit.
