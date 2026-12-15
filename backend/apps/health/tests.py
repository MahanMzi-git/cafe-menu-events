import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

from django.core.exceptions import ImproperlyConfigured
from django.test import SimpleTestCase
from django.db.utils import InterfaceError, OperationalError
from rest_framework.decorators import api_view
from rest_framework.response import Response
from rest_framework.test import APIClient, APIRequestFactory


class HealthEndpointTests(SimpleTestCase):
    def setUp(self):
        self.client = APIClient()

    def test_liveness_is_public_and_does_not_need_database(self):
        with patch("apps.health.views._check_database", side_effect=AssertionError("liveness touched DB")):
            response = self.client.get("/api/v1/health/live/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})
        self.assertIn("no-store", response["Cache-Control"])

    def test_readiness_reports_expected_database_errors_without_details(self):
        for error in (OperationalError, InterfaceError):
            with self.subTest(error=error.__name__), patch(
                "apps.health.views._check_database", side_effect=error("private detail")
            ):
                response = self.client.get("/api/v1/health/ready/")
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json(), {"status": "unavailable"})
            self.assertNotIn("private detail", response.content.decode())

    def test_health_rejects_mutating_methods(self):
        response = self.client.post("/api/v1/health/live/", data={})
        self.assertEqual(response.status_code, 405)

    def test_unknown_management_path_is_not_present(self):
        response = self.client.get("/api/v1/manage/nonexistent-resource/")
        self.assertEqual(response.status_code, 404)
        protected = self.client.get("/api/v1/manage/menu-items/")
        self.assertEqual(protected.status_code, 403)

    def test_unannotated_api_view_uses_deny_by_default_permission(self):
        @api_view(["GET"])
        def unannotated_view(request):
            return Response({"status": "unexpected"})

        response = unannotated_view(APIRequestFactory().get("/api/private/"))
        self.assertEqual(response.status_code, 403)

    def test_database_port_validation_accepts_only_valid_tcp_ports(self):
        from config.settings.base import env_port

        for raw in ("1", "5432", "65535"):
            with self.subTest(raw=raw), patch.dict(os.environ, {"TEST_PORT": raw}):
                self.assertEqual(env_port("TEST_PORT"), int(raw))
        for raw in ("", "abc", "0", "-1", "65536", "  "):
            with self.subTest(raw=raw), patch.dict(os.environ, {"TEST_PORT": raw}):
                with self.assertRaises(ImproperlyConfigured):
                    env_port("TEST_PORT")

    def test_test_settings_ignore_production_database_environment(self):
        env = os.environ.copy()
        env.update(
            DJANGO_SETTINGS_MODULE="config.settings.test",
            DJANGO_DB_NAME="production-name",
            DJANGO_DB_USER="production-user",
            DJANGO_DB_PASSWORD="production-password",
            DJANGO_DB_HOST="production.example",
            DJANGO_DB_PORT="6432",
            DJANGO_TEST_DB_NAME="isolated-test-name",
            DJANGO_TEST_DB_USER="isolated-test-user",
            DJANGO_TEST_DB_PASSWORD="isolated-test-password",
            DJANGO_TEST_DB_HOST="127.0.0.1",
            DJANGO_TEST_DB_PORT="55433",
        )
        result = self._run_python(
            "import json; from config.settings.test import DATABASES; print(json.dumps(DATABASES['default']))",
            env,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        database = json.loads(result.stdout.strip())
        self.assertEqual(database["NAME"], "isolated-test-name")
        self.assertEqual(database["USER"], "isolated-test-user")
        self.assertEqual(database["HOST"], "127.0.0.1")
        self.assertEqual(database["PORT"], 55433)
        self.assertNotIn("production-password", result.stdout)

    def test_test_settings_fail_without_explicit_test_database(self):
        env = os.environ.copy()
        env["DJANGO_SETTINGS_MODULE"] = "config.settings.test"
        for name in (
            "DJANGO_TEST_DB_NAME",
            "DJANGO_TEST_DB_USER",
            "DJANGO_TEST_DB_PASSWORD",
            "DJANGO_TEST_DB_HOST",
            "DJANGO_TEST_DB_PORT",
        ):
            env.pop(name, None)
        env["DJANGO_DB_NAME"] = "production-name"
        result = self._run_python("import config.settings.test", env)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("DJANGO_TEST_DB_NAME", result.stderr)
        self.assertNotIn("production-name", result.stderr)

    def test_entry_points_do_not_default_to_local_settings(self):
        for module in ("config.wsgi", "config.asgi"):
            with self.subTest(module=module):
                env = os.environ.copy()
                env.pop("DJANGO_SETTINGS_MODULE", None)
                result = self._run_python(f"import {module}", env)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("DJANGO_SETTINGS_MODULE", result.stderr)
                self.assertNotIn("config.settings.local", result.stderr)
        env = os.environ.copy()
        env.pop("DJANGO_SETTINGS_MODULE", None)
        result = subprocess.run(
            [sys.executable, "manage.py", "check"],
            cwd=Path(__file__).resolve().parents[2],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("DJANGO_SETTINGS_MODULE", result.stderr)
        self.assertNotIn("config.settings.local", result.stderr)

    @staticmethod
    def _run_python(code: str, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-c", code],
            cwd=Path(__file__).resolve().parents[2],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
