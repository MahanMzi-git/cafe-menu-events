from django.db import connection
from django.db.utils import InterfaceError, OperationalError
from django.views.decorators.cache import never_cache
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, renderer_classes
from rest_framework.permissions import AllowAny
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response


def _response(payload: dict[str, str], http_status: int = status.HTTP_200_OK) -> Response:
    response = Response(payload, status=http_status)
    response["Cache-Control"] = "no-store"
    return response


def _check_database() -> None:
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
        cursor.fetchone()


@never_cache
@api_view(["GET", "HEAD"])
@permission_classes([AllowAny])
@renderer_classes([JSONRenderer])
def live(request):
    """Process liveness only; deliberately does not access the database."""

    return _response({"status": "ok"})


@never_cache
@api_view(["GET", "HEAD"])
@permission_classes([AllowAny])
@renderer_classes([JSONRenderer])
def ready(request):
    """Database readiness with a deliberately minimal failure response."""

    try:
        _check_database()
    except (OperationalError, InterfaceError):
        return _response({"status": "unavailable"}, status.HTTP_503_SERVICE_UNAVAILABLE)
    return _response({"status": "ok"})
