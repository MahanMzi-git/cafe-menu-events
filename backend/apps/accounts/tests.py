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
        self.assertIn("DJANGO_LOG_LEVEL=INFO", env_text)
        self.assertIn("GUNICORN_BIND=127.0.0.1:8000", env_text)
        self.assertIn("REPLACE_WITH_", env_text)
