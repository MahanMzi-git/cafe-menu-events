"""Test settings with an explicitly isolated database configuration."""

import os

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403

DEBUG = False
SECRET_KEY = "test-only-not-a-production-secret"
ALLOWED_HOSTS = ["testserver", "localhost", "127.0.0.1"]
MEDIA_ROOT = BASE_DIR / ".tmp-test-media"  # noqa: F405


def required_test(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value or value.lower() in {"change-me", "changeme", "placeholder"}:
        raise ImproperlyConfigured(f"{name} must be explicitly configured for tests")
    return value


DATABASES["default"].update(  # noqa: F405
    NAME=required_test("DJANGO_TEST_DB_NAME"),  # noqa: F405
    USER=required_test("DJANGO_TEST_DB_USER"),  # noqa: F405
    PASSWORD=required_test("DJANGO_TEST_DB_PASSWORD"),  # noqa: F405
    HOST=required_test("DJANGO_TEST_DB_HOST"),  # noqa: F405
    PORT=env_port("DJANGO_TEST_DB_PORT"),  # noqa: F405
)
