import json
import os
import subprocess
import sys
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

User = get_user_model()


class IdentityAndAuthTests(TestCase):
    def setUp(self):
        cache.clear()
        self.staff_password = "Sinadia-Staff-Pass-2026!"
        self.regular_password = "Sinadia-Regular-Pass-2026!"
        self.staff_user = User.objects.create_user(
            username="sinadia_staff",
            email="staff@sinadia.example",
            first_name="Ali",
            last_name="Staff",
            password=self.staff_password,
            is_staff=True,
            is_active=True,
        )
        self.superuser = User.objects.create_superuser(
            username="sinadia_owner",
            email="owner@sinadia.example",
            password=self.staff_password,
        )
        self.regular_user = User.objects.create_user(
            username="sinadia_guest",
            email="guest@sinadia.example",
            password=self.regular_password,
            is_staff=False,
            is_active=True,
        )
        self.inactive_staff = User.objects.create_user(
            username="sinadia_inactive",
            email="inactive@sinadia.example",
            password=self.staff_password,
            is_staff=True,
            is_active=False,
        )

    def tearDown(self):
        cache.clear()

    def _csrf_client(self) -> tuple[APIClient, str]:
        client = APIClient(enforce_csrf_checks=True)
        resp = client.get("/api/v1/auth/csrf/")
        self.assertEqual(resp.status_code, 200)
        self.assertIn("no-store", resp["Cache-Control"])
        token = resp.json()["csrfToken"]
        self.assertTrue(token)
        self.assertIn("csrftoken", resp.cookies)
        return client, token

    def test_custom_user_model_is_configured(self):
        self.assertEqual(settings.AUTH_USER_MODEL, "accounts.User")
        self.assertEqual(User._meta.label, "accounts.User")

    def test_provision_staff_cli_creates_and_updates_staff_and_superuser(self):
        out = StringIO()
        with patch.dict(os.environ, {"SINADIA_INIT_PW": "Strong-Cli-Password-2026!"}):
            call_command(
                "provision_staff",
                username="cli_staff",
                email="cli@sinadia.example",
                first_name="Sara",
                password_env="SINADIA_INIT_PW",
                stdout=out,
            )
        created = User.objects.get(username="cli_staff")
        self.assertTrue(created.is_staff)
        self.assertFalse(created.is_superuser)
        self.assertTrue(created.check_password("Strong-Cli-Password-2026!"))
        self.assertIn("Provisioned staff account: cli_staff", out.getvalue())

        # Reject duplicate without --update
        with patch.dict(os.environ, {"SINADIA_INIT_PW": "Another-Strong-Pass-2026!"}):
            with self.assertRaises(CommandError):
                call_command("provision_staff", username="cli_staff", password_env="SINADIA_INIT_PW")

        # Allow --update + --superuser
        with patch.dict(os.environ, {"SINADIA_INIT_PW": "Updated-Strong-Pass-2026!"}):
            call_command(
                "provision_staff",
                username="cli_staff",
                superuser=True,
                update=True,
                password_env="SINADIA_INIT_PW",
                stdout=StringIO(),
            )
        created.refresh_from_db()
        self.assertTrue(created.is_superuser)
        self.assertTrue(created.check_password("Updated-Strong-Pass-2026!"))

        # Reject weak password
        with patch.dict(os.environ, {"SINADIA_WEAK_PW": "12345"}):
            with self.assertRaises(CommandError):
                call_command("provision_staff", username="weak_staff", password_env="SINADIA_WEAK_PW")

    def test_no_public_registration_endpoint_exists(self):
        client = APIClient()
        for path in ("/api/v1/auth/register/", "/api/v1/auth/signup/", "/api/v1/auth/users/"):
            with self.subTest(path=path):
                self.assertEqual(client.post(path, data={}).status_code, 404)

    def test_login_requires_csrf_token(self):
        client = APIClient(enforce_csrf_checks=True)
        resp = client.post(
            "/api/v1/auth/login/",
            {"username": self.staff_user.username, "password": self.staff_password},
            format="json",
        )
        self.assertEqual(resp.status_code, 403)

    def test_login_session_rotation_cookie_flags_and_logout(self):
        client, csrf_token = self._csrf_client()
        resp = client.post(
            "/api/v1/auth/login/",
            {"username": self.staff_user.username, "password": self.staff_password},
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
        )
        self.assertEqual(resp.status_code, 200)
        self.assertIn("no-store", resp["Cache-Control"])
        payload = resp.json()
        self.assertEqual(payload["user"]["username"], self.staff_user.username)
        self.assertTrue(payload["user"]["is_staff"])
        self.assertNotIn("password", payload["user"])
        rotated_csrf = payload["csrfToken"]
        self.assertNotEqual(rotated_csrf, csrf_token)

        session_cookie = resp.cookies["sessionid"]
        self.assertTrue(session_cookie["httponly"])
        self.assertEqual(session_cookie["samesite"], "Lax")
        old_session_key = session_cookie.value

        # /me works with authenticated staff session
        me_resp = client.get("/api/v1/auth/me/")
        self.assertEqual(me_resp.status_code, 200)
        self.assertEqual(me_resp.json()["user"]["username"], self.staff_user.username)

        # Logout requires CSRF
        bad_logout = client.post("/api/v1/auth/logout/")
        self.assertEqual(bad_logout.status_code, 403)

        # Logout with rotated CSRF succeeds and invalidates session
        logout_resp = client.post("/api/v1/auth/logout/", HTTP_X_CSRFTOKEN=rotated_csrf)
        self.assertEqual(logout_resp.status_code, 200)
        self.assertNotEqual(client.cookies.get("sessionid").value, old_session_key)
        self.assertEqual(client.get("/api/v1/auth/me/").status_code, 403)

    def test_non_staff_inactive_and_wrong_password_get_uniform_401(self):
        cases = [
            (self.regular_user.username, self.regular_password),
            (self.inactive_staff.username, self.staff_password),
            (self.staff_user.username, "wrong-password-123"),
            ("nonexistent_user", "wrong-password-123"),
        ]
        for username, password in cases:
            cache.clear()
            client, csrf_token = self._csrf_client()
            with self.subTest(username=username):
                resp = client.post(
                    "/api/v1/auth/login/",
                    {"username": username, "password": password},
                    format="json",
                    HTTP_X_CSRFTOKEN=csrf_token,
                )
                self.assertEqual(resp.status_code, 401)
                self.assertEqual(resp.json(), {"detail": "Invalid credentials."})

    def test_authenticated_non_staff_cannot_access_me(self):
        client = APIClient()
        client.force_login(self.regular_user)
        self.assertEqual(client.get("/api/v1/auth/me/").status_code, 403)

    def test_anonymous_cannot_access_me_or_logout(self):
        client = APIClient()
        self.assertEqual(client.get("/api/v1/auth/me/").status_code, 403)
        self.assertEqual(client.post("/api/v1/auth/logout/").status_code, 403)

    def test_login_throttling_blocks_brute_force_by_ip_and_account(self):
        client, csrf_token = self._csrf_client()
        for attempt in range(5):
            resp = client.post(
                "/api/v1/auth/login/",
                {"username": f"target_{attempt}", "password": "bad-password"},
                format="json",
                HTTP_X_CSRFTOKEN=csrf_token,
                REMOTE_ADDR="198.51.100.10",
            )
            self.assertEqual(resp.status_code, 401)

        throttled = client.post(
            "/api/v1/auth/login/",
            {"username": "target_6", "password": "bad-password"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
            REMOTE_ADDR="198.51.100.10",
        )
        self.assertEqual(throttled.status_code, 429)
        self.assertIn("Retry-After", throttled)

        # Distributed attempts against a single username from different IPs are also throttled
        cache.clear()
        for idx in range(5):
            client_i, token_i = self._csrf_client()
            resp = client_i.post(
                "/api/v1/auth/login/",
                {"username": self.staff_user.username, "password": "bad-password"},
                format="json",
                HTTP_X_CSRFTOKEN=token_i,
                REMOTE_ADDR=f"203.0.113.{idx + 1}",
            )
            self.assertEqual(resp.status_code, 401)

        client_final, token_final = self._csrf_client()
        throttled_account = client_final.post(
            "/api/v1/auth/login/",
            {"username": self.staff_user.username, "password": self.staff_password},
            format="json",
            HTTP_X_CSRFTOKEN=token_final,
            REMOTE_ADDR="203.0.113.99",
        )
        self.assertEqual(throttled_account.status_code, 429)

    def test_auth_endpoints_reject_unsupported_methods(self):
        client = APIClient()
        self.assertEqual(client.post("/api/v1/auth/csrf/").status_code, 405)
        self.assertEqual(client.get("/api/v1/auth/login/").status_code, 405)
        self.assertEqual(client.get("/api/v1/auth/logout/").status_code, 403)
        self.assertEqual(client.post("/api/v1/auth/me/").status_code, 403)

        staff_client = APIClient()
        staff_client.force_login(self.staff_user)
        self.assertEqual(staff_client.get("/api/v1/auth/logout/").status_code, 405)
        self.assertEqual(staff_client.post("/api/v1/auth/me/").status_code, 405)

    def test_med05_spoofed_x_forwarded_for_does_not_bypass_ip_throttling(self):
        client, csrf_token = self._csrf_client()
        for attempt in range(5):
            resp = client.post(
                "/api/v1/auth/login/",
                {"username": f"xff_user_{attempt}", "password": "bad-password"},
                format="json",
                HTTP_X_CSRFTOKEN=csrf_token,
                REMOTE_ADDR="198.51.100.50",
                HTTP_X_FORWARDED_FOR=f"10.0.0.{attempt + 1}",
            )
            self.assertEqual(resp.status_code, 401)

        throttled = client.post(
            "/api/v1/auth/login/",
            {"username": "xff_user_6", "password": "bad-password"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf_token,
            REMOTE_ADDR="198.51.100.50",
            HTTP_X_FORWARDED_FOR="10.0.0.99",
        )
        self.assertEqual(throttled.status_code, 429)

    def test_med05_trusted_proxy_count_uses_rightmost_proxy_ip(self):
        with override_settings(REST_FRAMEWORK={**settings.REST_FRAMEWORK, "NUM_PROXIES": 1}):
            from rest_framework.settings import api_settings

            api_settings.reload()
            try:
                client, csrf_token = self._csrf_client()
                for attempt in range(5):
                    resp = client.post(
                        "/api/v1/auth/login/",
                        {"username": f"proxy_user_{attempt}", "password": "bad-password"},
                        format="json",
                        HTTP_X_CSRFTOKEN=csrf_token,
                        REMOTE_ADDR="127.0.0.1",
                        HTTP_X_FORWARDED_FOR=f"1.1.1.{attempt + 1}, 203.0.113.42",
                    )
                    self.assertEqual(resp.status_code, 401)

                throttled = client.post(
                    "/api/v1/auth/login/",
                    {"username": "proxy_user_6", "password": "bad-password"},
                    format="json",
                    HTTP_X_CSRFTOKEN=csrf_token,
                    REMOTE_ADDR="127.0.0.1",
                    HTTP_X_FORWARDED_FOR="9.9.9.9, 203.0.113.42",
                )
                self.assertEqual(throttled.status_code, 429)
            finally:
                api_settings.reload()

    def _base_production_env(self, media_root: str | None = None) -> dict[str, str]:
        import tempfile

        env = os.environ.copy()
        resolved_media = media_root if media_root is not None else str(
            (Path(tempfile.gettempdir()) / "sinadia-prod-media-test").resolve()
        )
        env.update(
            DJANGO_SETTINGS_MODULE="config.settings.production",
            DJANGO_SECRET_KEY="s" * 60,
            DJANGO_ALLOWED_HOSTS="sinadia.example",
            DJANGO_DB_NAME="prod_db",
            DJANGO_DB_USER="prod_user",
            DJANGO_DB_PASSWORD="prod_password",
            DJANGO_DB_HOST="127.0.0.1",
            DJANGO_DB_PORT="5432",
            DJANGO_MEDIA_ROOT=resolved_media,
        )
        env.pop("DJANGO_TRUSTED_PROXY_COUNT", None)
        env.pop("DJANGO_CSRF_TRUSTED_ORIGINS", None)
        return env

    def _run_settings_subprocess(self, code: str, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-c", code],
            cwd=Path(__file__).resolve().parents[2],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_production_settings_enforce_cookie_and_proxy_defaults(self):
        env = self._base_production_env()
        code = (
            "import json; from config.settings import production as p; "
            "print(json.dumps({"
            "'session_secure': p.SESSION_COOKIE_SECURE,"
            "'csrf_secure': p.CSRF_COOKIE_SECURE,"
            "'session_httponly': p.SESSION_COOKIE_HTTPONLY,"
            "'session_samesite': p.SESSION_COOKIE_SAMESITE,"
            "'csrf_samesite': p.CSRF_COOKIE_SAMESITE,"
            "'num_proxies': p.REST_FRAMEWORK['NUM_PROXIES'],"
            "'secure_proxy_ssl_header': p.SECURE_PROXY_SSL_HEADER,"
            "'cache_backend': p.CACHES['default']['BACKEND']"
            "}))"
        )
        result = self._run_settings_subprocess(code, env)
        self.assertEqual(result.returncode, 0, result.stderr)
        flags = json.loads(result.stdout.strip())
        self.assertEqual(
            flags,
            {
                "session_secure": True,
                "csrf_secure": True,
                "session_httponly": True,
                "session_samesite": "Lax",
                "csrf_samesite": "Lax",
                "num_proxies": 0,
                "secure_proxy_ssl_header": None,
                "cache_backend": "django.core.cache.backends.locmem.LocMemCache",
            },
        )

    def test_base_settings_empty_media_root_falls_back_safely_away_from_cwd(self):
        """AUD-LOW-03: Empty or whitespace DJANGO_MEDIA_ROOT must never resolve to Path('.')."""

        backend_dir = Path(__file__).resolve().parents[2]
        expected = str((backend_dir / "media").resolve())
        for raw_value in ("", "   "):
            with self.subTest(raw_value=raw_value):
                env = os.environ.copy()
                env["DJANGO_MEDIA_ROOT"] = raw_value
                result = self._run_settings_subprocess(
                    "from config.settings import base as b; print(str(b.MEDIA_ROOT))",
                    env,
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout.strip(), expected)

    def test_production_settings_require_explicit_external_absolute_media_root(self):
        import tempfile

        backend_dir = Path(__file__).resolve().parents[2].resolve()
        invalid_cases = [
            ("missing", None),
            ("empty", ""),
            ("whitespace", "   "),
            ("placeholder", "change-me"),
            ("relative", "./media"),
            ("relative_parent", "../sinadia-media"),
            ("base_dir", str(backend_dir)),
            ("inside_base_dir", str(backend_dir / "media")),
            ("parent_containing_base_dir", str(backend_dir.parent)),
        ]
        for label, value in invalid_cases:
            with self.subTest(case=label):
                env = self._base_production_env()
                if value is None:
                    env.pop("DJANGO_MEDIA_ROOT", None)
                else:
                    env["DJANGO_MEDIA_ROOT"] = value
                result = self._run_settings_subprocess("import config.settings.production", env)
                self.assertNotEqual(result.returncode, 0, f"Expected failure for {label}={value!r}")
                self.assertIn("DJANGO_MEDIA_ROOT", result.stderr)

        # Valid external absolute path outside BASE_DIR succeeds
        valid_dir = str((Path(tempfile.gettempdir()) / "sinadia-valid-external-media").resolve())
        env = self._base_production_env(media_root=valid_dir)
        result = self._run_settings_subprocess(
            "from config.settings import production as p; print(str(p.MEDIA_ROOT))",
            env,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), valid_dir)

    def test_production_settings_validate_csrf_trusted_origins_and_ignore_forged_forwarded_proto(self):
        invalid_origins = [
            "http://sinadia.example",
            "https://*.sinadia.example",
            "https://sinadia.example/api",
            "https://user:pass@sinadia.example",
            "sinadia.example",
        ]
        for bad_origin in invalid_origins:
            with self.subTest(origin=bad_origin):
                env = self._base_production_env()
                env["DJANGO_CSRF_TRUSTED_ORIGINS"] = bad_origin
                result = self._run_settings_subprocess("import config.settings.production", env)
                self.assertNotEqual(result.returncode, 0, f"Expected failure for {bad_origin!r}")
                self.assertIn("DJANGO_CSRF_TRUSTED_ORIGINS", result.stderr)

        # Valid explicit HTTPS origins succeed and forged X-Forwarded-Proto stays untrusted (PX-A)
        env = self._base_production_env()
        env["DJANGO_CSRF_TRUSTED_ORIGINS"] = "https://sinadia.example,https://www.sinadia.example"
        code = (
            "import json, django; django.setup(); "
            "from django.conf import settings; "
            "from django.test import RequestFactory; "
            "req = RequestFactory().get('/api/v1/health/live/', HTTP_X_FORWARDED_PROTO='https'); "
            "print(json.dumps({"
            "'origins': settings.CSRF_TRUSTED_ORIGINS,"
            "'proxy_header': settings.SECURE_PROXY_SSL_HEADER,"
            "'is_secure': req.is_secure()"
            "}))"
        )
        result = self._run_settings_subprocess(code, env)
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(result.stdout.strip())
        self.assertEqual(
            payload,
            {
                "origins": ["https://sinadia.example", "https://www.sinadia.example"],
                "proxy_header": None,
                "is_secure": False,
            },
        )
