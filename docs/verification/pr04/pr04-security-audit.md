# PR04 Security Audit Report

- **Branch**: `ali_04_staff_auth_and_management_api`
- **Base Commit**: `aafe1682e797040f7f5a6819e74bfb16f79c82d0`
- **Date**: 2026-12-13

---

## 1. Permission Matrix

| Endpoint Group | Anonymous | Auth Non-Staff | Active Staff | Superuser | CSRF on Unsafe |
|---|---|---|---|---|---|
| `GET /api/v1/health/*` | 200 | 200 | 200 | 200 | N/A (GET only) |
| `GET /api/v1/public/*` | 200 | 200 | 200 | 200 | N/A (GET only) |
| `GET /api/v1/auth/csrf/` | 200 | 200 | 200 | 200 | N/A (GET only) |
| `POST /api/v1/auth/login/` | 200 (staff creds) / 401 | 200 (staff creds) / 401 | 200 / 401 | 200 / 401 | **Required (`@csrf_protect`)** |
| `POST /api/v1/auth/logout/` | **403** | 200 | 200 | 200 | **Required** |
| `GET /api/v1/auth/me/` | **403** | **403** | 200 | 200 | N/A (GET only) |
| `/api/v1/manage/*` (all) | **403** | **403** | 200/201 | 200/201 | **Required** |

---

## 2. Security Controls Verification (15 Requirements)

1. **Anonymous access denied on all management endpoints**: Verified by `ManagementAPITests.test_authorization_matrix_anonymous_and_non_staff_denied` (`403` across all 8 resource groups).
2. **Authenticated non-staff denied on all management endpoints & `/auth/me/`**: Verified (`403`).
3. **Staff users access only intended management functionality**: Verified (`IsStaffUser` checks `is_authenticated and is_active and is_staff`).
4. **Superusers retain full administrative access**: Verified (`200`).
5. **Login brute-force protection**: Dual DRF throttle (`LoginIPRateThrottle` + `LoginAccountRateThrottle`, `5/minute`) verified with `429 Too Many Requests` + `Retry-After` header in `IdentityAndAuthTests.test_login_throttling_blocks_brute_force_by_ip_and_account`.
6. **CSRF enforcement on all unsafe requests (including login)**: `@method_decorator(csrf_protect, name="dispatch")` on `StaffLoginView` + DRF `SessionAuthentication` on all authenticated endpoints. Verified with `APIClient(enforce_csrf_checks=True)` returning `403` without `X-CSRFToken`.
7. **Session & CSRF rotation on login/logout**: `django.contrib.auth.login()` rotates session key and CSRF token; `logout()` flushes session. Verified in `test_login_session_rotation_cookie_flags_and_logout`.
8. **Cookie flags**: `SESSION_COOKIE_HTTPONLY = True`, `SESSION_COOKIE_SAMESITE = "Lax"`, `CSRF_COOKIE_SAMESITE = "Lax"` in `base.py`; `SESSION_COOKIE_SECURE = True`, `CSRF_COOKIE_SECURE = True`, `SECURE_SSL_REDIRECT = True`, `SECURE_HSTS_SECONDS = 31536000` in `production.py`.
9. **No cross-origin credentialed CORS**: `django-cors-headers` is not installed; `admin-panel/src/services/api.js` blocks cross-origin URLs in `resolveSameOriginApiBase`.
10. **No credential/secret leakage**: Uniform `401 {"detail": "Invalid credentials."}` on failed/non-staff/inactive logins; `StaffUserSerializer` excludes `password`; `Cache-Control: no-store` on all `/auth/*` and `/manage/*` responses; `localStorage`/`sessionStorage` remain empty in Mode B client tests.
11. **Server-side validation**: Every write calls `serializer.is_valid(raise_exception=True)` and model `full_clean()` inside `transaction.atomic()`.
12. **Archive/soft-delete integrity (D07)**: `DELETE` archives `MenuItem` (`is_available=False`), `EventSeries` (`status="hidden"`), `GalleryCollection` (`status="draft"`); rejects referenced `MenuCategory`/`EventCategory` deletion with `409 Conflict`; preserves all FKs, schedules, revisions, and exceptions.
13. **CLI-only staff provisioning**: No `/register/`, `/signup/`, or `/users/` HTTP routes exist (`404`). `provision_staff` supports `--password-env` (avoiding shell history) and enforces Django password validators (`min_length=10`).
14. **Unsupported HTTP methods rejected**: Verified `405` on disallowed methods (`POST /auth/csrf/`, `GET /auth/login/`, authenticated `GET /auth/logout/`, authenticated `POST /auth/me/`, `DELETE /manage/editorial-blocks/<key>/`, `DELETE /manage/site-settings/`).
15. **Scope/parent validation on mutations**: Gallery collection reorder validates all IDs belong to the submitted `audience`; menu/event category deletes check child count; legacy unconfirmed events cannot be promoted to `published` without confirmed dates.

---

## 3. Remaining Security Notes / Deferred Operational Controls

- **Distributed Cache for Multi-Worker Throttling**: `CACHES` currently defaults to `LocMemCache` (sufficient for single-process deployment and tests). When deploying multiple Gunicorn/ASGI workers in PR05+ (D03/D10), configure a shared cache backend or reverse-proxy rate limiting for login throttling.
- **Production Reverse Proxy & TLS**: Deferred to PR05+ per approved scope.
