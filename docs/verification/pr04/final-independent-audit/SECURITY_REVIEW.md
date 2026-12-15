# PR04 — Independent Security Review (Commit `d69ebed`)

## 1. Custom User Model & Provisioning (D04)
- **Verified**: `AUTH_USER_MODEL = "accounts.User"` (`backend/config/settings/base.py:81`), `class User(AbstractUser)` with `swappable = "AUTH_USER_MODEL"` (`backend/apps/accounts/models.py:4-13`), initial migration `backend/apps/accounts/migrations/0001_initial.py:13-15` depending cleanly on `('auth', '0012_alter_user_first_name_max_length')`.
- **Verified**: No public signup/registration routes exist (`/api/v1/auth/register/`, `/signup/`, `/users/` all return `404`).
- **Verified**: CLI-only provisioning via `backend/apps/accounts/management/commands/provision_staff.py` supports `--password-env` (avoiding shell history exposure), enforces Django password validators (`min_length=10` in `base.py:85`), and refuses overwriting existing accounts unless `--update` is passed.

## 2. Session Authentication, CSRF & Cookies (D03)
- **Verified**:
  - `GET /api/v1/auth/csrf/` (`accounts/views.py:22-31`): `@ensure_csrf_cookie`, `@never_cache`, returns `{"csrfToken": ...}`.
  - `POST /api/v1/auth/login/` (`accounts/views.py:34-69`): explicitly decorated with `@method_decorator(csrf_protect, name="dispatch")` (closing DRF `APIView`'s default `csrf_exempt` for anonymous POSTs), calls `django.contrib.auth.login(request, user)` (preventing session fixation by cycling session key and rotating CSRF token), returns uniform `401 {"detail": "Invalid credentials."}` for invalid password, unknown user, inactive staff, or active non-staff user (no user enumeration).
  - `POST /api/v1/auth/logout/` (`accounts/views.py:72-81`): `permission_classes = [IsAuthenticated]`, CSRF-enforced by `SessionAuthentication`, flushes session via `logout(request)`.
  - `GET /api/v1/auth/me/` (`accounts/views.py:84-92`): `permission_classes = [IsStaffUser]`, exposes only safe fields (`StaffUserSerializer` excludes `password`, `user_permissions`, `groups`).
- **Cookie Security Flags**:
  - `base.py:124-129`: `SESSION_COOKIE_HTTPONLY = True`, `SESSION_COOKIE_SAMESITE = "Lax"`, `CSRF_COOKIE_SAMESITE = "Lax"`, `SESSION_COOKIE_AGE = 43200`.
  - `production.py:33-42`: `SECURE_SSL_REDIRECT = True`, `SESSION_COOKIE_SECURE = True`, `CSRF_COOKIE_SECURE = True`, `SESSION_COOKIE_HTTPONLY = True`, `SESSION_COOKIE_SAMESITE = "Lax"`, `CSRF_COOKIE_SAMESITE = "Lax"`, `SECURE_HSTS_SECONDS = 31536000`, `X_FRAME_OPTIONS = "DENY"`.
  - Verified by automated test `test_production_settings_enforce_cookie_and_proxy_defaults`.

## 3. Staff Authorization Across `/api/v1/manage/*`
- **Verified**: Every single one of the 23 routes in `backend/apps/catalog/manage_urls.py:29-53` subclasses `StaffManagementAPIView` (`manage_views.py:144-153`), which enforces `permission_classes = [IsStaffUser]` (`user.is_authenticated and user.is_active and user.is_staff`) and `Cache-Control: no-store`.
- Global DRF default remains fail-closed (`DEFAULT_PERMISSION_CLASSES = ["rest_framework.permissions.IsAuthenticated"]`, `base.py:135`).
- Anonymous and authenticated non-staff users receive `403 Forbidden` across every management endpoint and `/api/v1/auth/me/`.

## 4. Login Throttling & Forwarded Headers
- **Verified**: `StaffLoginView` applies `[LoginIPRateThrottle, LoginAccountRateThrottle]` (`5/minute` each).
  - `LoginAccountRateThrottle` (`throttling.py:25-36`) normalizes `username` with `.strip().lower()` and SHA-256 hashes it, preventing case-variation bypasses and safe on non-dict/non-string input.
  - `REST_FRAMEWORK["NUM_PROXIES"]` defaults to `0` via `env_non_negative_int("DJANGO_TRUSTED_PROXY_COUNT", default=0)` (`base.py:47-55, 139`). With `NUM_PROXIES = 0`, DRF ignores `HTTP_X_FORWARDED_FOR` and uses `REMOTE_ADDR` exclusively.
  - `SECURE_PROXY_SSL_HEADER` is NOT enabled prematurely (production reverse proxy is deferred to PR05+, D03/D10).
  - Verified by `test_med05_spoofed_x_forwarded_for_does_not_bypass_ip_throttling` and `test_med05_trusted_proxy_count_uses_rightmost_proxy_ip`.
- **Production Operational Limitation (Informational)**: `CACHES["default"]` is `LocMemCache` (process-local). Multi-worker production deployments (PR05+) must configure a shared cache backend or reverse-proxy rate limiting.

## 5. Admin Frontend Security (`admin-panel/src/services/api.js`)
- **Verified**: `resolveSameOriginApiBase()` (`api.js:33-58`) rejects cross-origin and protocol-relative (`//`) URLs with `AdminApiError(code="CROSS_ORIGIN_BLOCKED")`.
- **Verified**: Session IDs and CSRF tokens are NEVER stored in `localStorage` or `sessionStorage`; CSRF token is kept strictly in module memory (`inMemoryCsrfToken`) and sent via `X-CSRFToken` with `credentials: 'include'`.
- **Verified**: No silent fallback to `seed.json` on API error in Mode B; logout and 401/403 expiry abort in-flight loads and clear state (`App.jsx:72-89, 199-215`).
