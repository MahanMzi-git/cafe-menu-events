from unittest.mock import patch

from django.db.utils import OperationalError
from django.test import SimpleTestCase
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

    def test_readiness_reports_database_unavailable_without_details(self):
        with patch("apps.health.views._check_database", side_effect=OperationalError("private detail")):
            response = self.client.get("/api/v1/health/ready/")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {"status": "unavailable"})
        self.assertNotIn("private detail", response.content.decode())

    def test_health_rejects_mutating_methods(self):
        response = self.client.post("/api/v1/health/live/", data={})
        self.assertEqual(response.status_code, 405)

    def test_unknown_management_path_is_not_present(self):
        response = self.client.get("/api/v1/manage/menu-items/")
        self.assertEqual(response.status_code, 404)

    def test_unannotated_api_view_uses_deny_by_default_permission(self):
        @api_view(["GET"])
        def unannotated_view(request):
            return Response({"status": "unexpected"})

        response = unannotated_view(APIRequestFactory().get("/api/private/"))
        self.assertEqual(response.status_code, 403)
