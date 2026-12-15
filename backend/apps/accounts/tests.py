import json
import os
import shutil
import subprocess
import sys
import tempfile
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

    def test_production_proxy_trust_valid_explicit_configuration_enables_https_awareness(self):
        env = self._base_production_env()
        env["DJANGO_TRUSTED_PROXY_COUNT"] = "1"
        env["DJANGO_TRUST_PROXY_SSL_HEADER"] = "true"
        code = (
            "import json, django; django.setup(); "
            "from django.conf import settings; "
            "from django.test import RequestFactory; "
            "rf = RequestFactory(); "
            "https_req = rf.get('/api/v1/health/live/', HTTP_X_FORWARDED_PROTO='https'); "
            "http_req = rf.get('/api/v1/health/live/', HTTP_X_FORWARDED_PROTO='http'); "
            "print(json.dumps({"
            "'proxy_header': list(settings.SECURE_PROXY_SSL_HEADER) if settings.SECURE_PROXY_SSL_HEADER else None,"
            "'num_proxies': settings.REST_FRAMEWORK['NUM_PROXIES'],"
            "'https_is_secure': https_req.is_secure(),"
            "'http_is_secure': http_req.is_secure(),"
            "'session_cookie_secure': settings.SESSION_COOKIE_SECURE,"
            "'csrf_cookie_secure': settings.CSRF_COOKIE_SECURE,"
            "'ssl_redirect': settings.SECURE_SSL_REDIRECT,"
            "'hsts': settings.SECURE_HSTS_SECONDS"
            "}))"
        )
        result = self._run_settings_subprocess(code, env)
        self.assertEqual(result.returncode, 0, result.stderr)
        payload = json.loads(result.stdout.strip())
        self.assertEqual(
            payload,
            {
                "proxy_header": ["HTTP_X_FORWARDED_PROTO", "https"],
                "num_proxies": 1,
                "https_is_secure": True,
                "http_is_secure": False,
                "session_cookie_secure": True,
                "csrf_cookie_secure": True,
                "ssl_redirect": True,
                "hsts": 31536000,
            },
        )

    def test_production_proxy_trust_incomplete_or_invalid_configuration_fails_safely(self):
        invalid_cases = [
            ("ssl_header_without_proxy_count", {"DJANGO_TRUST_PROXY_SSL_HEADER": "true", "DJANGO_TRUSTED_PROXY_COUNT": "0"}, "DJANGO_TRUST_PROXY_SSL_HEADER"),
            ("ssl_header_with_unset_proxy_count", {"DJANGO_TRUST_PROXY_SSL_HEADER": "true"}, "DJANGO_TRUST_PROXY_SSL_HEADER"),
            ("invalid_bool_maybe", {"DJANGO_TRUST_PROXY_SSL_HEADER": "maybe", "DJANGO_TRUSTED_PROXY_COUNT": "1"}, "DJANGO_TRUST_PROXY_SSL_HEADER"),
            ("invalid_bool_numeric", {"DJANGO_TRUST_PROXY_SSL_HEADER": "2", "DJANGO_TRUSTED_PROXY_COUNT": "1"}, "DJANGO_TRUST_PROXY_SSL_HEADER"),
            ("negative_proxy_count", {"DJANGO_TRUSTED_PROXY_COUNT": "-1"}, "DJANGO_TRUSTED_PROXY_COUNT"),
            ("non_numeric_proxy_count", {"DJANGO_TRUSTED_PROXY_COUNT": "one"}, "DJANGO_TRUSTED_PROXY_COUNT"),
        ]
        for label, overrides, expected_err in invalid_cases:
            with self.subTest(case=label):
                env = self._base_production_env()
                env.pop("DJANGO_TRUSTED_PROXY_COUNT", None)
                env.pop("DJANGO_TRUST_PROXY_SSL_HEADER", None)
                env.update(overrides)
                result = self._run_settings_subprocess("import config.settings.production", env)
                self.assertNotEqual(result.returncode, 0, f"Expected failure for {label}")
                self.assertIn(expected_err, result.stderr)

    def test_production_logging_configuration_and_level_validation(self):
        # Default INFO and explicit WARNING succeed
        for raw_level, expected_level in ((None, "INFO"), ("warning", "WARNING")):
            with self.subTest(level=raw_level):
                env = self._base_production_env()
                if raw_level is None:
                    env.pop("DJANGO_LOG_LEVEL", None)
                else:
                    env["DJANGO_LOG_LEVEL"] = raw_level
                code = (
                    "import json; from config.settings import production as p; "
                    "print(json.dumps({"
                    "'root_level': p.LOGGING['root']['level'],"
                    "'filters': list(p.LOGGING['filters'].keys()),"
                    "'console_stream': p.LOGGING['handlers']['console']['stream'],"
                    "'error_stream': p.LOGGING['handlers']['console_errors']['stream']"
                    "}))"
                )
                result = self._run_settings_subprocess(code, env)
                self.assertEqual(result.returncode, 0, result.stderr)
                payload = json.loads(result.stdout.strip())
                self.assertEqual(payload["root_level"], expected_level)
                self.assertIn("redact_sensitive", payload["filters"])
                self.assertEqual(payload["console_stream"], "ext://sys.stdout")
                self.assertEqual(payload["error_stream"], "ext://sys.stderr")

        # Production rejects DEBUG and invalid log levels
        for bad_level in ("DEBUG", "TRACE", "INVALID"):
            with self.subTest(bad_level=bad_level):
                env = self._base_production_env()
                env["DJANGO_LOG_LEVEL"] = bad_level
                result = self._run_settings_subprocess("import config.settings.production", env)
                self.assertNotEqual(result.returncode, 0, f"Expected failure for {bad_level}")
                self.assertIn("DJANGO_LOG_LEVEL", result.stderr)

    def test_sensitive_data_redaction_formatter_masks_messages_dicts_and_tracebacks(self):
        import logging
        from config.logging import RedactingFormatter

        formatter = RedactingFormatter("%(levelname)s %(name)s %(message)s")
        samples = [
            ("Auth header Authorization: Bearer super-secret-jwt-123 failed", "super-secret-jwt-123"),
            ("Auth header Authorization: Basic dXNlcjpzZWNyZXRwYXNz failed", "dXNlcjpzZWNyZXRwYXNz"),
            ("Incoming Cookie: sessionid=abc987xyz; csrftoken=csrf456def", "abc987xyz"),
            ("Incoming Cookie: sessionid=abc987xyz; csrftoken=csrf456def", "csrf456def"),
            ("Response Set-Cookie: sessionid=s3cr3t; HttpOnly; Secure", "s3cr3t"),
            ("Login failed for user=staff password=MySecretPassword99", "MySecretPassword99"),
            ("Config DJANGO_SECRET_KEY=topsecretvalue1234567890", "topsecretvalue1234567890"),
            ("Client api_key=sk_live_998877 access_token=atk_1122 refresh_token=rtk_3344", "sk_live_998877"),
            ("Client api_key=sk_live_998877 access_token=atk_1122 refresh_token=rtk_3344", "atk_1122"),
            ("Client api_key=sk_live_998877 access_token=atk_1122 refresh_token=rtk_3344", "rtk_3344"),
        ]
        for message, secret in samples:
            with self.subTest(secret=secret):
                record = logging.LogRecord(
                    name="apps.accounts",
                    level=logging.WARNING,
                    pathname=__file__,
                    lineno=1,
                    msg="%s",
                    args=(message,),
                    exc_info=None,
                )
                rendered = formatter.format(record)
                self.assertNotIn(secret, rendered)
                self.assertIn("[REDACTED]", rendered)
                # Shared LogRecord must not be mutated by formatting
                self.assertEqual(record.msg, "%s")
                self.assertEqual(record.args, (message,))

        # Structured dict arguments preserve non-sensitive fields while redacting secrets
        structured = {
            "request_id": "req-42",
            "Authorization": "Basic YWxpOnBhc3M=",
            "Cookie": "sessionid=dictsess99; csrftoken=dictcsrf88",
            "password": "DictPassword77",
            "api_key": "dict-key-55",
        }
        dict_record = logging.LogRecord(
            name="apps.accounts",
            level=logging.INFO,
            pathname=__file__,
            lineno=1,
            msg="Request payload: %s",
            args=(structured,),
            exc_info=None,
        )
        dict_rendered = formatter.format(dict_record)
        self.assertIn("req-42", dict_rendered)
        for leaked in ("YWxpOnBhc3M=", "dictsess99", "dictcsrf88", "DictPassword77", "dict-key-55"):
            self.assertNotIn(leaked, dict_rendered)

        # Exception messages & tracebacks redact secrets while preserving diagnostics
        try:
            raise RuntimeError("Upstream error with Authorization: Bearer tb-secret-777 and password=TbPassword88")
        except RuntimeError:
            import sys

            exc_record = logging.LogRecord(
                name="django.request",
                level=logging.ERROR,
                pathname=__file__,
                lineno=1,
                msg="Unhandled failure during login",
                args=(),
                exc_info=sys.exc_info(),
            )
        exc_rendered = formatter.format(exc_record)
        self.assertIn("RuntimeError", exc_rendered)
        self.assertIn("Traceback (most recent call last):", exc_rendered)
        self.assertIn("Unhandled failure during login", exc_rendered)
        self.assertNotIn("tb-secret-777", exc_rendered)
        self.assertNotIn("TbPassword88", exc_rendered)
        self.assertIn("[REDACTED]", exc_rendered)

        # Full LogRecord field-snapshot non-mutation check (including exc_info & stack_info)
        try:
            raise ValueError("Secret cookie Cookie: sessionid=snap999")
        except ValueError:
            import sys

            snap_record = logging.LogRecord(
                name="apps.accounts",
                level=logging.ERROR,
                pathname=__file__,
                lineno=1,
                msg="Snapshot %s",
                args=("password=SnapPw123",),
                exc_info=sys.exc_info(),
                sinfo="Stack info with Authorization: Bearer stack-secret-456",
            )
        before_snapshot = {
            "msg": snap_record.msg,
            "args": snap_record.args,
            "has_message": hasattr(snap_record, "message"),
            "message": getattr(snap_record, "message", None),
            "exc_text": snap_record.exc_text,
            "stack_info": snap_record.stack_info,
            "has_asctime": hasattr(snap_record, "asctime"),
        }
        snap_rendered = formatter.format(snap_record)
        after_snapshot = {
            "msg": snap_record.msg,
            "args": snap_record.args,
            "has_message": hasattr(snap_record, "message"),
            "message": getattr(snap_record, "message", None),
            "exc_text": snap_record.exc_text,
            "stack_info": snap_record.stack_info,
            "has_asctime": hasattr(snap_record, "asctime"),
        }
        self.assertEqual(before_snapshot, after_snapshot)
        self.assertIsNone(snap_record.exc_text)
        self.assertFalse(hasattr(snap_record, "message"))
        for secret in ("SnapPw123", "snap999", "stack-secret-456"):
            self.assertNotIn(secret, snap_rendered)
        self.assertIn("ValueError", snap_rendered)

    def test_gunicorn_configuration_has_conservative_loopback_defaults_and_safe_access_log(self):
        import io
        import logging
        import logging.config
        import runpy

        backend_dir = Path(__file__).resolve().parents[2]
        gunicorn_conf = backend_dir / "config" / "gunicorn.conf.py"
        self.assertTrue(gunicorn_conf.is_file())

        with patch.dict(os.environ, {}, clear=False):
            for key in (
                "GUNICORN_BIND",
                "GUNICORN_WORKERS",
                "GUNICORN_THREADS",
                "GUNICORN_TIMEOUT",
                "GUNICORN_GRACEFUL_TIMEOUT",
                "GUNICORN_KEEPALIVE",
                "GUNICORN_MAX_REQUESTS",
                "GUNICORN_MAX_REQUESTS_JITTER",
                "GUNICORN_LOG_LEVEL",
            ):
                os.environ.pop(key, None)
            namespace = runpy.run_path(str(gunicorn_conf))

        self.assertEqual(namespace["bind"], "127.0.0.1:8000")
        self.assertEqual(namespace["forwarded_allow_ips"], "127.0.0.1")
        self.assertNotEqual(namespace["forwarded_allow_ips"], "*")
        self.assertEqual(namespace["worker_class"], "gthread")
        self.assertEqual(namespace["workers"], 2)
        self.assertEqual(namespace["threads"], 2)
        self.assertEqual(namespace["timeout"], 60)
        self.assertEqual(namespace["graceful_timeout"], 30)
        self.assertEqual(namespace["max_requests"], 500)
        self.assertEqual(namespace["accesslog"], "-")
        self.assertEqual(namespace["errorlog"], "-")
        self.assertNotIn("%(q)s", namespace["access_log_format"])
        self.assertIs(namespace["preload_app"], False)

        # Gunicorn's independent logconfig_dict loads cleanly and redacts emitted logs
        logconfig = namespace["logconfig_dict"]
        self.assertEqual(
            logconfig["formatters"]["gunicorn_redacting"]["()"],
            "config.logging.RedactingFormatter",
        )
        self.assertIn("gunicorn.error", logconfig["loggers"])
        self.assertIn("gunicorn.access", logconfig["loggers"])
        buf = io.StringIO()
        test_cfg = json.loads(json.dumps(logconfig))
        test_cfg["handlers"]["gunicorn_error_console"]["stream"] = buf
        logging.config.dictConfig(test_cfg)
        logging.getLogger("gunicorn.error").error("Worker failed Authorization: Bearer gunicorn-secret-99")
        emitted = buf.getvalue()
        self.assertNotIn("gunicorn-secret-99", emitted)
        self.assertIn("[REDACTED]", emitted)

        # Strict allowlist: reject wildcards, non-loopback IPs, bad ports, schemes, relative/traversal unix sockets
        invalid_binds = [
            "0.0.0.0:8000",
            "0.0.0.0",
            "[::]:8000",
            "::",
            "*:8000",
            "localhost:8000",
            "192.168.1.5:8000",
            "10.0.0.1:8000",
            "127.0.0.1:0",
            "127.0.0.1:65536",
            "127.0.0.1:abc",
            "127.0.0.1:",
            "http://127.0.0.1:8000",
            "unix:",
            "unix:relative.sock",
            "unix:/run/../etc/evil.sock",
            "127.0.0.1:8000 extra",
            "   ",
            " 127.0.0.1:8000",
            "127.0.0.1:8000 ",
            " 127.0.0.1:8000 ",
            "127.0.0.1: 8000",
            "unix:/run/sinadia/gunicorn.sock ",
        ]
        for unsafe_bind in invalid_binds:
            with self.subTest(unsafe_bind=unsafe_bind):
                with patch.dict(os.environ, {"GUNICORN_BIND": unsafe_bind}, clear=False):
                    with self.assertRaises(ValueError):
                        runpy.run_path(str(gunicorn_conf))

        # Valid loopback TCP boundary ports and absolute Unix socket are accepted
        valid_binds = [
            ("", "127.0.0.1:8000"),
            ("127.0.0.1:1", "127.0.0.1:1"),
            ("127.0.0.1:65535", "127.0.0.1:65535"),
            ("[::1]:8000", "[::1]:8000"),
            ("unix:/run/sinadia/gunicorn.sock", "unix:/run/sinadia/gunicorn.sock"),
        ]
        for raw_bind, expected_bind in valid_binds:
            with self.subTest(valid_bind=raw_bind):
                with patch.dict(os.environ, {"GUNICORN_BIND": raw_bind}, clear=False):
                    ns = runpy.run_path(str(gunicorn_conf))
                    self.assertEqual(ns["bind"], expected_bind)

        # Invalid numeric worker override fails cleanly
        with patch.dict(os.environ, {"GUNICORN_WORKERS": "0"}, clear=False):
            with self.assertRaises(ValueError):
                runpy.run_path(str(gunicorn_conf))

    def test_systemd_gunicorn_unit_and_env_example_security_properties(self):
        import configparser

        repo_root = Path(__file__).resolve().parents[3]
        unit_path = repo_root / "deploy" / "systemd" / "sinadia-gunicorn.service"
        env_example_path = repo_root / "backend" / ".env.example"
        self.assertTrue(unit_path.is_file())
        self.assertTrue(env_example_path.is_file())

        parser = configparser.ConfigParser(interpolation=None, strict=False)
        parser.read(unit_path, encoding="utf-8")
        for section in ("Unit", "Service", "Install"):
            self.assertIn(section, parser)

        svc = parser["Service"]
        self.assertEqual(svc["Type"], "simple")
        self.assertEqual(svc["User"], "sinadia")
        self.assertEqual(svc["Group"], "sinadia")
        self.assertEqual(svc["SupplementaryGroups"], "www-data")
        self.assertNotEqual(svc["User"], "root")
        self.assertEqual(svc["WorkingDirectory"], "/opt/sinadia/app/backend")
        self.assertEqual(svc["EnvironmentFile"], "/etc/sinadia/backend.env")
        self.assertIn("gunicorn.conf.py", svc["ExecStart"])
        self.assertIn("config.wsgi:application", svc["ExecStart"])
        self.assertEqual(svc["Restart"], "on-failure")
        self.assertEqual(svc["KillSignal"], "SIGTERM")
        self.assertEqual(svc["StandardOutput"], "journal")
        self.assertEqual(svc["StandardError"], "journal")
        self.assertEqual(svc["NoNewPrivileges"], "true")
        self.assertEqual(svc["PrivateTmp"], "true")
        self.assertEqual(svc["ProtectSystem"], "strict")
        self.assertEqual(svc["ProtectHome"], "true")
        self.assertIn("/var/lib/sinadia/media", svc["ReadWritePaths"])
        self.assertIn("/var/lib/sinadia/quarantine", svc["ReadWritePaths"])

        unit_text = unit_path.read_text(encoding="utf-8")
        self.assertNotIn("DJANGO_SECRET_KEY", unit_text)
        self.assertNotIn("DJANGO_DB_PASSWORD", unit_text)

        env_text = env_example_path.read_text(encoding="utf-8")
        self.assertIn("DJANGO_DEBUG=false", env_text)
        self.assertIn("DJANGO_TRUSTED_PROXY_COUNT=0", env_text)
        self.assertIn("DJANGO_TRUST_PROXY_SSL_HEADER=false", env_text)
        self.assertIn("DJANGO_HSTS_INCLUDE_SUBDOMAINS=false", env_text)
        self.assertIn("DJANGO_LOG_LEVEL=INFO", env_text)
        self.assertIn("GUNICORN_BIND=127.0.0.1:8000", env_text)
        self.assertIn("REPLACE_WITH_", env_text)

    def test_production_settings_file_upload_permissions_and_hsts_subdomains_default_false(self):
        # Default: FILE_UPLOAD_PERMISSIONS=0o640, FILE_UPLOAD_DIRECTORY_PERMISSIONS=None, HSTS includeSubDomains=False
        env = self._base_production_env()
        env.pop("DJANGO_HSTS_INCLUDE_SUBDOMAINS", None)
        code = (
            "import json; from config.settings import production as p; "
            "print(json.dumps({"
            "'file_perms': p.FILE_UPLOAD_PERMISSIONS,"
            "'dir_perms': p.FILE_UPLOAD_DIRECTORY_PERMISSIONS,"
            "'hsts_seconds': p.SECURE_HSTS_SECONDS,"
            "'hsts_subdomains': p.SECURE_HSTS_INCLUDE_SUBDOMAINS"
            "}))"
        )
        result = self._run_settings_subprocess(code, env)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(
            json.loads(result.stdout.strip()),
            {
                "file_perms": 0o640,
                "dir_perms": None,
                "hsts_seconds": 31536000,
                "hsts_subdomains": False,
            },
        )

        # Explicit opt-in DJANGO_HSTS_INCLUDE_SUBDOMAINS=true succeeds; invalid bool fails closed
        env["DJANGO_HSTS_INCLUDE_SUBDOMAINS"] = "true"
        opt_in = self._run_settings_subprocess(
            "from config.settings import production as p; print(p.SECURE_HSTS_INCLUDE_SUBDOMAINS)",
            env,
        )
        self.assertEqual(opt_in.returncode, 0, opt_in.stderr)
        self.assertEqual(opt_in.stdout.strip(), "True")

        env["DJANGO_HSTS_INCLUDE_SUBDOMAINS"] = "sometimes"
        bad = self._run_settings_subprocess("import config.settings.production", env)
        self.assertNotEqual(bad.returncode, 0)
        self.assertIn("DJANGO_HSTS_INCLUDE_SUBDOMAINS", bad.stderr)

    def test_phase_7_2_nginx_templates_and_snippets_enforce_approved_security_invariants(self):
        repo_root = Path(__file__).resolve().parents[3]
        conf_path = repo_root / "deploy" / "nginx" / "sinadia.conf.template"
        sec_path = repo_root / "deploy" / "nginx" / "snippets" / "sinadia-security-headers.conf"
        proxy_path = repo_root / "deploy" / "nginx" / "snippets" / "sinadia-proxy-params.conf"
        for p in (conf_path, sec_path, proxy_path):
            self.assertTrue(p.is_file(), f"Missing Phase 7.2 Nginx artifact: {p}")

        conf = conf_path.read_text(encoding="utf-8")
        sec = sec_path.read_text(encoding="utf-8")
        proxy = proxy_path.read_text(encoding="utf-8")
        active_conf = "\n".join(line for line in conf.splitlines() if not line.lstrip().startswith("#"))
        active_sec = "\n".join(line for line in sec.splitlines() if not line.lstrip().startswith("#"))
        active_proxy = "\n".join(line for line in proxy.splitlines() if not line.lstrip().startswith("#"))

        # 1. Root-based Admin SPA layout (zero alias directives anywhere in site template)
        #    and Public SPA fallback on / while keeping /assets/ and /admin/assets/ strict =404.
        self.assertNotIn("alias ", active_conf)
        self.assertIn("root /var/www/sinadia/admin-site;", active_conf)
        self.assertIn("try_files $uri $uri/ /admin/index.html;", active_conf)
        self.assertIn("location /admin/assets/", active_conf)
        self.assertIn("location /assets/", active_conf)
        self.assertIn("try_files $uri $uri/ /index.html;", active_conf)
        self.assertNotIn("try_files $uri $uri/ =404;", active_conf)
        self.assertIn("location /api/ {", active_conf)
        self.assertIn("proxy_pass http://127.0.0.1:8000;", active_conf)

        # 2. No ^~ prefix blocks on static/admin/media that would bypass dotfile regex
        for unsafe_prefix in ("location ^~ /admin", "location ^~ /assets", "location ^~ /media"):
            self.assertNotIn(unsafe_prefix, active_conf)
        dotfile_pos = active_conf.find(r"location ~ /\.(?!well-known(?:/|$))")
        media_regex_pos = active_conf.find(r"location ~ ^/media/uploads/[0-9]{4}/[0-9]{2}/[0-9a-f]{32}\.(?:jpg|png|webp)$")
        self.assertGreater(dotfile_pos, 0)
        self.assertGreater(media_regex_pos, dotfile_pos)

        # 3. Strict media allowlist, root /var/lib/sinadia, symlink/sandbox protections, fallback 404
        self.assertIn("root /var/lib/sinadia;", active_conf)
        self.assertIn("disable_symlinks on;", active_conf)
        self.assertIn("autoindex off;", active_conf)
        self.assertIn("limit_except GET HEAD", active_conf)
        self.assertIn('add_header Content-Security-Policy "default-src \'none\'; sandbox" always;', active_conf)
        self.assertIn("location /media/ {", active_conf)

        # 4. HTTPS default server rejects both unknown SNI and post-TLS mismatched Host,
        #    and canonical HTTPS server uses Ubuntu 24.04 Nginx 1.24-compatible HTTP/2 syntax.
        self.assertIn("ssl_reject_handshake on;", active_conf)
        self.assertIn("return 444;", active_conf)
        self.assertIn("listen 443 ssl http2;", active_conf)
        self.assertIn("listen [::]:443 ssl http2;", active_conf)
        self.assertNotIn("http2 on;", active_conf)

        # 5. Canonical Host & forwarded-header overwrite + upstream HSTS hiding
        self.assertIn("proxy_set_header Host __DOMAIN__;", active_proxy)
        self.assertIn("proxy_set_header X-Forwarded-Proto https;", active_proxy)
        self.assertIn("proxy_set_header X-Forwarded-For $remote_addr;", active_proxy)
        self.assertIn("proxy_set_header X-Real-IP $remote_addr;", active_proxy)
        self.assertIn('proxy_set_header Forwarded "";', active_proxy)
        self.assertNotIn("$proxy_add_x_forwarded_for", active_proxy)
        self.assertIn("proxy_hide_header Strict-Transport-Security;", active_proxy)

        # 6. Single Nginx HSTS without includeSubDomains or preload
        self.assertIn('add_header Strict-Transport-Security "max-age=31536000" always;', active_sec)
        self.assertNotIn("includeSubDomains", active_sec)
        self.assertNotIn("preload", active_sec)
        self.assertIn('add_header X-Content-Type-Options "nosniff" always;', active_sec)
        self.assertIn('add_header X-Frame-Options "DENY" always;', active_sec)

        # 7. Access log omits query strings
        self.assertNotIn("$args", active_conf)
        self.assertNotIn("$query_string", active_conf)

    def test_phase_7_2_build_and_provisioning_scripts_enforce_safety_and_permissions(self):
        repo_root = Path(__file__).resolve().parents[3]
        build_sh = repo_root / "deploy" / "scripts" / "build_production_frontend.sh"
        prep_sh = repo_root / "deploy" / "scripts" / "prepare_runtime_dirs.sh"
        val_sh = repo_root / "deploy" / "scripts" / "validate_nginx_ubuntu.sh"
        for p in (build_sh, prep_sh, val_sh):
            self.assertTrue(p.is_file(), f"Missing script: {p}")
            text = p.read_text(encoding="utf-8")
            self.assertIn("set -euo pipefail", text)

        build_text = build_sh.read_text(encoding="utf-8")
        self.assertIn("VITE_API_BASE_URL=/api/v1", build_text)
        self.assertIn("VITE_ADMIN_API_BASE_URL=/api/v1", build_text)
        self.assertIn("--base=/admin/", build_text)
        self.assertIn("admin-site/admin", build_text)

        prep_text = prep_sh.read_text(encoding="utf-8")
        self.assertIn('"0751"', prep_text)
        self.assertIn('"2750"', prep_text)
        self.assertIn("chmod 0640", prep_text)
        self.assertIn('"0700"', prep_text)
        self.assertIn("assert_no_symlink_components", prep_text)
        self.assertIn("find -P", prep_text)
        self.assertNotIn("cat \"${ENV_FILE}\"", prep_text)

        val_text = val_sh.read_text(encoding="utf-8")
        self.assertIn('BASE_URL="${SINADIA_TEST_BASE_URL:-https://${DOMAIN}}"', val_text)
        self.assertNotIn("https://127.0.0.1", val_text)
        self.assertIn("check_unknown_sni_rejected", val_text)
        self.assertIn("check_mismatched_host_dropped", val_text)
        self.assertIn('check_single_hsts "/"', val_text)
        self.assertIn('check_single_hsts "/admin/"', val_text)
        self.assertIn('check_single_hsts "/api/v1/health/live/"', val_text)

        bash_bin = self._resolve_bash()
        for p in (build_sh, prep_sh, val_sh):
            syntax = subprocess.run(
                [bash_bin, "-n", self._to_posix_path(p)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(syntax.returncode, 0, f"bash -n failed for {p}: {syntax.stderr}")

    @staticmethod
    def _resolve_bash() -> str:
        if os.name == "nt":
            for candidate in (
                r"C:\Program Files\Git\bin\bash.exe",
                r"C:\Program Files\Git\usr\bin\bash.exe",
            ):
                if Path(candidate).is_file():
                    return candidate
        found = shutil.which("bash")
        if found:
            return found
        raise AssertionError("No usable bash binary found to execute Phase 7.2 shell safety tests")

    @staticmethod
    def _to_posix_path(p: Path | str) -> str:
        # Preserve lexical path and symlink components; never dereference symlinks
        # with Path.resolve() or os.path.realpath().
        raw = os.fspath(p)
        if not os.path.isabs(raw):
            raw = os.path.join(os.getcwd(), raw)
        if os.name == "nt" and len(raw) >= 2 and raw[1] == ":":
            drive = raw[0].lower()
            rest = raw[2:].replace("\\", "/")
            return f"/{drive}{rest}"
        return raw

    @staticmethod
    def _sandbox_tmp_parent(repo_root: Path) -> Path:
        # On POSIX (e.g., GitHub Actions ubuntu-latest where repo_root is under /home/runner),
        # use /tmp so test sandboxes live outside home directories. On Windows, keep inside
        # the workspace drive where free space is guaranteed.
        if os.name != "nt" and Path("/tmp").is_dir():
            return Path("/tmp")
        tmp_base = repo_root / ".tmp-playwright-results"
        tmp_base.mkdir(parents=True, exist_ok=True)
        return tmp_base

    def _run_bash(self, args: list[str], env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
        merged_env = os.environ.copy()
        if os.name == "nt":
            merged_env["MSYS"] = "winsymlinks:lnk"
        if env:
            merged_env.update(env)
        return subprocess.run(
            [self._resolve_bash(), *args],
            capture_output=True,
            text=True,
            env=merged_env,
            check=False,
        )

    def test_phase_7_2_prepare_runtime_dirs_executable_safety_and_idempotency(self):
        repo_root = Path(__file__).resolve().parents[3]
        prep_sh = self._to_posix_path(repo_root / "deploy" / "scripts" / "prepare_runtime_dirs.sh")

        # 1. Malicious environment overrides must fail closed before any mutation or root action.
        malicious_cases = [
            {"SINADIA_STATE_ROOT": "/"},
            {"SINADIA_STATE_ROOT": "/etc"},
            {"SINADIA_STATE_ROOT": "/usr"},
            {"SINADIA_STATE_ROOT": "/var"},
            {"SINADIA_STATE_ROOT": "/var/lib"},
            {"SINADIA_STATE_ROOT": "/var/www"},
            {"SINADIA_STATE_ROOT": "/home/victim"},
            {"SINADIA_STATE_ROOT": "/tmp/evil"},
            {"SINADIA_STATE_ROOT": "/var/lib/sinadia/../etc"},
            {"SINADIA_WWW_ROOT": "/var/www"},
            {"SINADIA_CERTBOT_ROOT": "/tmp/certbot"},
            {"SINADIA_ENV_FILE": "/etc/passwd"},
        ]
        for bad_env in malicious_cases:
            res = self._run_bash([prep_sh], env=bad_env)
            self.assertNotEqual(res.returncode, 0, f"Expected failure for malicious override {bad_env}")
            self.assertIn("ERROR:", res.stderr)

        tmp_base = self._sandbox_tmp_parent(repo_root)
        with tempfile.TemporaryDirectory(prefix="sinadia-prep-test-", dir=tmp_base) as tmp_str:
            tmp_root = Path(tmp_str)
            outside = tmp_root / "outside-target"
            outside.mkdir()
            sentinel = outside / "do-not-touch.txt"
            sentinel.write_text("INTACT", encoding="utf-8")

            # 2. Symlinked parent component must abort before mutating outside target.
            sym_parent_sandbox = tmp_root / "sandbox-sym-parent"
            (sym_parent_sandbox / "var").mkdir(parents=True)
            (sym_parent_sandbox / "etc" / "sinadia").mkdir(parents=True)
            env_file_1 = sym_parent_sandbox / "etc" / "sinadia" / "backend.env"
            env_file_1.write_text("DJANGO_SECRET_KEY=NEVER_PRINT_THIS\n", encoding="utf-8")
            if os.name != "nt":
                os.chmod(env_file_1, 0o600)
            mk_sym = self._run_bash(
                [
                    "-c",
                    f'ln -s "{self._to_posix_path(outside)}" "{self._to_posix_path(sym_parent_sandbox / "var" / "lib")}"',
                ]
            )
            self.assertEqual(mk_sym.returncode, 0, mk_sym.stderr)
            res_parent = self._run_bash(
                [prep_sh, "--test-sandbox", self._to_posix_path(sym_parent_sandbox)],
                env={"SINADIA_TEST_ALLOW_NTFS_MODE": "1"} if os.name == "nt" else None,
            )
            self.assertNotEqual(res_parent.returncode, 0)
            self.assertIn("symlink", res_parent.stderr.lower())
            self.assertFalse((outside / "sinadia").exists())
            self.assertEqual(sentinel.read_text(encoding="utf-8"), "INTACT")

            # 3. Symlinked upload entry inside existing uploads must abort BEFORE creating quarantine or mutating dirs.
            sym_upload_sandbox = tmp_root / "sandbox-sym-upload"
            uploads_dir = sym_upload_sandbox / "var" / "lib" / "sinadia" / "media" / "uploads" / "2026" / "12"
            uploads_dir.mkdir(parents=True)
            (sym_upload_sandbox / "etc" / "sinadia").mkdir(parents=True)
            env_file_2 = sym_upload_sandbox / "etc" / "sinadia" / "backend.env"
            env_file_2.write_text("DJANGO_SECRET_KEY=NEVER_PRINT_THIS\n", encoding="utf-8")
            if os.name != "nt":
                os.chmod(env_file_2, 0o600)
            mk_upload_sym = self._run_bash(
                [
                    "-c",
                    f'ln -s "{self._to_posix_path(sentinel)}" "{self._to_posix_path(uploads_dir / "evil.jpg")}"',
                ]
            )
            self.assertEqual(mk_upload_sym.returncode, 0, mk_upload_sym.stderr)
            res_upload = self._run_bash(
                [prep_sh, "--test-sandbox", self._to_posix_path(sym_upload_sandbox)],
                env={"SINADIA_TEST_ALLOW_NTFS_MODE": "1"} if os.name == "nt" else None,
            )
            self.assertNotEqual(res_upload.returncode, 0)
            self.assertIn("symlink", res_upload.stderr.lower())
            self.assertFalse((sym_upload_sandbox / "var" / "lib" / "sinadia" / "quarantine").exists())

            # 4. Safe idempotent execution (twice) + secret value never printed.
            clean_sandbox = tmp_root / "sandbox-clean"
            (clean_sandbox / "etc" / "sinadia").mkdir(parents=True)
            secret_marker = "SUPER_SECRET_NEVER_PRINT_1234567890"
            env_file_3 = clean_sandbox / "etc" / "sinadia" / "backend.env"
            env_file_3.write_text(f"DJANGO_SECRET_KEY={secret_marker}\n", encoding="utf-8")
            if os.name != "nt":
                os.chmod(env_file_3, 0o600)
            sandbox_env = {"SINADIA_TEST_ALLOW_NTFS_MODE": "1"} if os.name == "nt" else None
            for run_idx in (1, 2):
                res_ok = self._run_bash(
                    [prep_sh, "--test-sandbox", self._to_posix_path(clean_sandbox)],
                    env=sandbox_env,
                )
                self.assertEqual(res_ok.returncode, 0, f"Run {run_idx} failed: {res_ok.stderr}")
                self.assertNotIn(secret_marker, res_ok.stdout)
                self.assertNotIn(secret_marker, res_ok.stderr)
            for expected_rel in (
                "var/lib/sinadia/media/uploads",
                "var/lib/sinadia/quarantine",
                "var/www/sinadia/public",
                "var/www/sinadia/admin-site/admin",
                "var/www/certbot",
            ):
                self.assertTrue((clean_sandbox / expected_rel).is_dir(), f"Missing {expected_rel}")

    def test_phase_7_2_build_production_frontend_rejects_unsafe_output_roots_without_deletion(self):
        repo_root = Path(__file__).resolve().parents[3]
        build_sh = self._to_posix_path(repo_root / "deploy" / "scripts" / "build_production_frontend.sh")

        # 1. System directories, repo root, parent directory, /root/*, and /home/* must be rejected immediately.
        unsafe_static_paths = [
            "/",
            "/etc",
            "/usr",
            "/var",
            "/var/lib",
            "/var/www",
            "/home/victim",
            "/root",
            "/root/evil",
            "/root/.tmp-prod-www",
            self._to_posix_path(repo_root),
            self._to_posix_path(repo_root.parent),
        ]
        for bad_path in unsafe_static_paths:
            res = self._run_bash([build_sh, bad_path])
            self.assertNotEqual(res.returncode, 0, f"Expected rejection for unsafe OUTPUT_ROOT={bad_path}")
            self.assertIn("ERROR:", res.stderr)
            if bad_path == "/home/victim":
                self.assertIn("refusing home directory output_root", res.stderr.lower())
            elif bad_path.startswith("/root/"):
                self.assertIn("refusing root home directory output_root", res.stderr.lower())

        # 2. Outside directory, symlinked OUTPUT_ROOT, and symlinked generated children must all fail
        #    WITHOUT deleting or modifying sentinel files outside the approved area.
        tmp_base = self._sandbox_tmp_parent(repo_root)
        approved_local_root = repo_root / ".tmp-prod-www"
        approved_local_root.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="sinadia-build-outside-", dir=tmp_base) as outside_str:
            outside_dir = Path(outside_str)
            outside_public = outside_dir / "public"
            outside_public.mkdir()
            sentinel = outside_public / "keep-me.txt"
            sentinel.write_text("DO_NOT_DELETE", encoding="utf-8")

            # 2a. Arbitrary directory outside approved roots
            res_outside = self._run_bash([build_sh, self._to_posix_path(outside_dir)])
            self.assertNotEqual(res_outside.returncode, 0)
            self.assertIn("outside approved build-output roots", res_outside.stderr.lower())
            self.assertTrue(sentinel.is_file())
            self.assertEqual(sentinel.read_text(encoding="utf-8"), "DO_NOT_DELETE")

            # 2b. Symlinked OUTPUT_ROOT inside approved local root pointing outside
            sym_root = approved_local_root / "test-symlink-escape"
            if sym_root.exists() or sym_root.is_symlink():
                shutil.rmtree(sym_root, ignore_errors=True)
                sym_root.unlink(missing_ok=True)
            try:
                mk1 = self._run_bash(
                    ["-c", f'ln -s "{self._to_posix_path(outside_dir)}" "{self._to_posix_path(sym_root)}"']
                )
                self.assertEqual(mk1.returncode, 0, mk1.stderr)
                posix_sym_root = self._to_posix_path(sym_root)
                # Prove _to_posix_path preserves lexical symlink path without dereferencing.
                self.assertTrue(posix_sym_root.endswith("/test-symlink-escape"))
                self.assertNotEqual(posix_sym_root, self._to_posix_path(outside_dir))
                res_sym_root = self._run_bash([build_sh, posix_sym_root])
                self.assertNotEqual(res_sym_root.returncode, 0)
                self.assertIn("refusing symlink path component", res_sym_root.stderr.lower())
                self.assertTrue(sentinel.is_file())
                self.assertEqual(sentinel.read_text(encoding="utf-8"), "DO_NOT_DELETE")
            finally:
                self._run_bash(["-c", f'rm -f "{self._to_posix_path(sym_root)}"'])

            # 2c. Symlinked generated children (public/, admin-site/, admin-site/admin/) inside
            #     separate temporary directories directly under approved_local_root, pointing to
            #     outside targets under _sandbox_tmp_parent(repo_root), must be rejected by raw
            #     symlink-component validation BEFORE canonicalization or cleanup.
            child_symlink_cases = (
                ("sinadia-case2c-public-", ("public",)),
                ("sinadia-case2c-admin-site-", ("admin-site",)),
                ("sinadia-case2c-admin-nested-", ("admin-site", "admin")),
            )
            for prefix, rel_parts in child_symlink_cases:
                with tempfile.TemporaryDirectory(prefix=prefix, dir=approved_local_root) as case_dir_str:
                    case_dir = Path(case_dir_str)
                    sym_path = case_dir.joinpath(*rel_parts)
                    sym_path.parent.mkdir(parents=True, exist_ok=True)
                    try:
                        mk_child = self._run_bash(
                            ["-c", f'ln -s "{self._to_posix_path(outside_public)}" "{self._to_posix_path(sym_path)}"']
                        )
                        self.assertEqual(mk_child.returncode, 0, mk_child.stderr)
                        res_child = self._run_bash([build_sh, self._to_posix_path(case_dir)])
                        self.assertNotEqual(res_child.returncode, 0)
                        stderr_child = res_child.stderr.lower()
                        self.assertIn("refusing symlink path component", stderr_child)
                        self.assertNotIn("refusing home directory", stderr_child)
                        self.assertNotIn("refusing home output_root", stderr_child)
                        self.assertNotIn("outside approved build-output roots", stderr_child)
                        self.assertTrue(sentinel.is_file())
                        self.assertEqual(sentinel.read_text(encoding="utf-8"), "DO_NOT_DELETE")
                    finally:
                        self._run_bash(["-c", f'rm -f "{self._to_posix_path(sym_path)}"'])

            # 2d. Symlinked parent inside approved local root pointing outside, with descendant path as OUTPUT_ROOT
            sym_parent_out = approved_local_root / "test-symlink-parent-outside"
            inside_target = approved_local_root / "test-inside-real-target"
            inside_nested_public = inside_target / "nested-child" / "public"
            inside_nested_public.mkdir(parents=True, exist_ok=True)
            inside_sentinel = inside_nested_public / "inside-keep.txt"
            inside_sentinel.write_text("INSIDE_INTACT", encoding="utf-8")
            sym_parent_in = approved_local_root / "test-symlink-parent-inside"
            try:
                mk3 = self._run_bash(
                    ["-c", f'ln -s "{self._to_posix_path(outside_dir)}" "{self._to_posix_path(sym_parent_out)}"']
                )
                self.assertEqual(mk3.returncode, 0, mk3.stderr)
                posix_sym_parent_out_desc = self._to_posix_path(sym_parent_out / "nested-child")
                self.assertTrue(posix_sym_parent_out_desc.endswith("/test-symlink-parent-outside/nested-child"))
                res_sym_parent_out = self._run_bash([build_sh, posix_sym_parent_out_desc])
                self.assertNotEqual(res_sym_parent_out.returncode, 0)
                self.assertIn("refusing symlink path component", res_sym_parent_out.stderr.lower())
                self.assertTrue(sentinel.is_file())
                self.assertEqual(sentinel.read_text(encoding="utf-8"), "DO_NOT_DELETE")

                # 2e. Symlinked parent inside approved local root pointing to another inside dir
                mk4 = self._run_bash(
                    ["-c", f'ln -s "{self._to_posix_path(inside_target)}" "{self._to_posix_path(sym_parent_in)}"']
                )
                self.assertEqual(mk4.returncode, 0, mk4.stderr)
                posix_sym_parent_in_desc = self._to_posix_path(sym_parent_in / "nested-child")
                self.assertTrue(posix_sym_parent_in_desc.endswith("/test-symlink-parent-inside/nested-child"))
                res_sym_parent_in = self._run_bash([build_sh, posix_sym_parent_in_desc])
                self.assertNotEqual(res_sym_parent_in.returncode, 0)
                self.assertIn("refusing symlink path component", res_sym_parent_in.stderr.lower())
                self.assertTrue(inside_sentinel.is_file())
                self.assertEqual(inside_sentinel.read_text(encoding="utf-8"), "INSIDE_INTACT")
            finally:
                self._run_bash(
                    [
                        "-c",
                        f'rm -f "{self._to_posix_path(sym_parent_out)}" "{self._to_posix_path(sym_parent_in)}" '
                        f'&& rm -rf "{self._to_posix_path(inside_target)}"',
                    ]
                )

            # 2f. Narrow HOME exception: when REPO_ROOT itself resides inside HOME, ONLY
            #     ${REPO_ROOT}/.tmp-prod-www[/...] passes all path/HOME/allowlist guards
            #     (stopping later at missing node_modules in this isolated fake repo);
            #     sibling prefixes, parent dirs, and unrelated HOME paths are still rejected.
            with tempfile.TemporaryDirectory(prefix="sinadia-home-exc-", dir=tmp_base) as home_sim_str:
                fake_home = Path(home_sim_str)
                fake_repo = fake_home / "work" / "repo"
                fake_script = fake_repo / "deploy" / "scripts" / "build_production_frontend.sh"
                fake_script.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(repo_root / "deploy" / "scripts" / "build_production_frontend.sh", fake_script)
                fake_env = {"HOME": self._to_posix_path(fake_home)}
                fake_build_sh = self._to_posix_path(fake_script)

                # Approved local root inside HOME-hosted repo must pass all path guards.
                res_ok_guard = self._run_bash(
                    [fake_build_sh, self._to_posix_path(fake_repo / ".tmp-prod-www")],
                    env=fake_env,
                )
                self.assertNotEqual(res_ok_guard.returncode, 0)
                self.assertIn("root node_modules missing", res_ok_guard.stderr.lower())

                # Sibling prefix (.tmp-prod-www-evil), unrelated HOME dir, and repo root must be rejected by HOME guard.
                for rejected_home_path in (
                    fake_repo / ".tmp-prod-www-evil",
                    fake_home / "unrelated-dir",
                    fake_repo,
                ):
                    res_rej_home = self._run_bash(
                        [fake_build_sh, self._to_posix_path(rejected_home_path)],
                        env=fake_env,
                    )
                    self.assertNotEqual(res_rej_home.returncode, 0)
                    self.assertIn("refusing home output_root outside", res_rej_home.stderr.lower())
                    self.assertNotIn("root node_modules missing", res_rej_home.stderr.lower())

    def test_phase_7_2_validate_nginx_ubuntu_distinguishes_tls_rejection_from_http_444_and_tcp_errors(self):
        repo_root = Path(__file__).resolve().parents[3]
        val_sh = self._to_posix_path(repo_root / "deploy" / "scripts" / "validate_nginx_ubuntu.sh")

        def run_val_fn(fn_call: str, diag_payload: str) -> subprocess.CompletedProcess[str]:
            cmd = f'source "{val_sh}" && {fn_call}'
            return self._run_bash(["-c", cmd], env={"TEST_DIAG_PAYLOAD": diag_payload})

        tls_reject_diag = (
            "* TLSv1.3 (OUT), TLS handshake, Client hello (1):\n"
            "* TLSv1.3 (IN), TLS alert, unrecognized name (112):\n"
            "curl: (35) error:0A000458:SSL routines::tlsv1 unrecognized name\n"
        )
        tls_handshake_failure_diag = (
            "* TLSv1.3 (OUT), TLS handshake, Client hello (1):\n"
            "* TLSv1.3 (IN), TLS alert, handshake failure (40):\n"
            "curl: (35) error:0A000410:SSL routines::sslv3 alert handshake failure\n"
        )
        tls_unrelated_alert_diag = (
            "* TLSv1.3 (IN), TLS alert, bad certificate (42):\n"
            "curl: (35) error:0A000412:SSL routines::sslv3 alert bad certificate\n"
        )
        http_444_diag = (
            "* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384\n"
            "> GET / HTTP/1.1\n"
            "> Host: mismatched.invalid\n"
            "* Empty reply from server\n"
            "curl: (52) Empty reply from server\n"
        )
        tcp_refused_diag = "* Failed to connect to 127.0.0.1 port 443: Connection refused\ncurl: (7) Failed to connect\n"
        dns_fail_diag = "* Could not resolve host: unknown-sni.invalid\ncurl: (6) Could not resolve host\n"
        timeout_diag = "* Operation timed out after 5000 milliseconds\ncurl: (28) Operation timed out\n"

        # 1. Unknown SNI: accepts ONLY explicit TLS unrecognized_name / handshake_failure alert (exit 35)
        self.assertEqual(
            run_val_fn('verify_unknown_sni_result 35 000 "$TEST_DIAG_PAYLOAD"', tls_reject_diag).returncode,
            0,
        )
        self.assertEqual(
            run_val_fn('verify_unknown_sni_result 35 000 "$TEST_DIAG_PAYLOAD"', tls_handshake_failure_diag).returncode,
            0,
        )
        for label, bad_exit, bad_diag in (
            ("tcp_refused", 7, tcp_refused_diag),
            ("dns_fail", 6, dns_fail_diag),
            ("timeout", 28, timeout_diag),
            ("http_444", 52, http_444_diag),
            ("ssl_connect_reset", 35, "curl: (35) OpenSSL SSL_connect: Connection reset by peer\n"),
            ("ssl_connect_wrong_version", 35, "curl: (35) OpenSSL SSL_connect: wrong version number\n"),
            ("ssl_connect_unexpected_eof", 35, "curl: (35) OpenSSL SSL_connect: unexpected EOF\n"),
            ("generic_ssl_connect_error", 35, "curl: (35) SSL connect error\n"),
            ("unrelated_tls_alert", 35, tls_unrelated_alert_diag),
            ("tls_unrecognized_name_without_alert", 35, "TLS diagnostic: unrecognized name\n"),
            ("tls_handshake_failure_without_alert", 35, "TLS connection failed: handshake failure\n"),
            ("generic_tls_error_no_alert", 35, "curl: (35) TLS error: connection terminated\n"),
            (
                "multiline_split_alert_and_reason",
                35,
                "* TLSv1.3 (IN), TLS alert, bad certificate (42):\nTLS diagnostic: unrecognized name\n",
            ),
            ("generic_non_tls_35", 35, "curl: (35) generic non-tls text\n"),
        ):
            res = run_val_fn(f'verify_unknown_sni_result {bad_exit} 000 "$TEST_DIAG_PAYLOAD"', bad_diag)
            self.assertNotEqual(res.returncode, 0, f"verify_unknown_sni_result must reject {label} (exit={bad_exit})")

        # 2. Valid SNI + mismatched Host: accepts ONLY completed TLS + mismatched Host + exit 52 empty reply
        self.assertEqual(
            run_val_fn('verify_mismatched_host_result 52 000 "$TEST_DIAG_PAYLOAD"', http_444_diag).returncode,
            0,
        )
        for bad_exit, bad_diag in (
            (35, tls_reject_diag),
            (7, tcp_refused_diag),
            (52, "> Host: mismatched.invalid\n* Empty reply from server\n"),
            (52, "* SSL connection using TLSv1.3\n> Host: sinadia.example.com\n* Empty reply from server\n"),
        ):
            res = run_val_fn(f'verify_mismatched_host_result {bad_exit} 000 "$TEST_DIAG_PAYLOAD"', bad_diag)
            self.assertNotEqual(res.returncode, 0, f"verify_mismatched_host_result must reject exit={bad_exit}")

        # 3. Single HSTS header check: accepts exactly 1 max-age=31536000; rejects missing/duplicate/subdomains/preload
        good_headers = "HTTP/2 200\r\nstrict-transport-security: max-age=31536000\r\n"
        self.assertEqual(
            run_val_fn('verify_single_hsts_headers "/" "$TEST_DIAG_PAYLOAD"', good_headers).returncode,
            0,
        )
        for bad_headers in (
            "HTTP/2 200\r\n",
            "HTTP/2 200\r\nstrict-transport-security: max-age=31536000\r\nstrict-transport-security: max-age=31536000\r\n",
            "HTTP/2 200\r\nstrict-transport-security: max-age=31536000; includeSubDomains\r\n",
            "HTTP/2 200\r\nstrict-transport-security: max-age=31536000; preload\r\n",
        ):
            res = run_val_fn('verify_single_hsts_headers "/" "$TEST_DIAG_PAYLOAD"', bad_headers)
            self.assertNotEqual(res.returncode, 0, f"verify_single_hsts_headers must reject: {bad_headers!r}")
