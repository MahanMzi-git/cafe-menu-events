"""Test settings; database credentials remain explicit and environment-driven."""

from .base import *  # noqa: F403

DEBUG = False
SECRET_KEY = "test-only-not-a-production-secret"
ALLOWED_HOSTS = ["testserver", "localhost", "127.0.0.1"]
