"""Fail-closed production settings for Sinadia."""

import os
from pathlib import Path
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403


def required(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value or value.lower() in {"change-me", "changeme", "placeholder"}:
        raise ImproperlyConfigured(f"{name} must be explicitly configured")
    return value


def required_external_media_root(name: str = "DJANGO_MEDIA_ROOT") -> Path:
    """Require an explicit absolute media storage path strictly outside BASE_DIR."""

    raw = required(name)
    candidate = Path(raw)
    if not candidate.is_absolute():
        raise ImproperlyConfigured(
            f"{name} must be an absolute path outside the project directory"
        )
    base_resolved = BASE_DIR.resolve()  # noqa: F405
    resolved = candidate.resolve(strict=False)
    if (
        resolved == base_resolved
        or resolved.is_relative_to(base_resolved)
        or base_resolved.is_relative_to(resolved)
    ):
        raise ImproperlyConfigured(
            f"{name} must resolve outside BASE_DIR and cannot contain BASE_DIR"
        )
    return resolved


def validate_production_csrf_origins(origins: list[str]) -> list[str]:
    """Validate optional production CSRF_TRUSTED_ORIGINS as explicit HTTPS origins."""

    validated: list[str] = []
    for origin in origins:
        parsed = urlsplit(origin)
        if (
            parsed.scheme != "https"
            or not parsed.netloc
            or "*" in origin
            or parsed.path != ""
            or parsed.query != ""
            or parsed.fragment != ""
            or parsed.username is not None
            or parsed.password is not None
        ):
            raise ImproperlyConfigured(
                "DJANGO_CSRF_TRUSTED_ORIGINS entries in production must be explicit https:// origins without paths or wildcards"
            )
        validated.append(origin)
    return validated


DEBUG = False
SECRET_KEY = required("DJANGO_SECRET_KEY")
if len(SECRET_KEY) < 50:
    raise ImproperlyConfigured("DJANGO_SECRET_KEY must contain at least 50 characters")
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS")  # noqa: F405
if not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS or any("://" in host for host in ALLOWED_HOSTS):
    raise ImproperlyConfigured("DJANGO_ALLOWED_HOSTS must contain explicit hostnames")

MEDIA_ROOT = required_external_media_root("DJANGO_MEDIA_ROOT")
CSRF_TRUSTED_ORIGINS = validate_production_csrf_origins(
    env_list("DJANGO_CSRF_TRUSTED_ORIGINS")  # noqa: F405
)

DATABASES["default"].update(  # noqa: F405
    NAME=required("DJANGO_DB_NAME"),  # noqa: F405
    USER=required("DJANGO_DB_USER"),  # noqa: F405
    PASSWORD=required("DJANGO_DB_PASSWORD"),  # noqa: F405
    HOST=required("DJANGO_DB_HOST"),  # noqa: F405
    PORT=env_port("DJANGO_DB_PORT"),  # noqa: F405
)

# PX-A: Proxy-header trust is intentionally NOT activated in PR06.
# Do not trust client-supplied X-Forwarded-Proto until PR07 introduces a verified
# reverse proxy that unconditionally overwrites/strips forwarded headers and binds
# Django/Gunicorn strictly to loopback or a Unix socket.
SECURE_PROXY_SSL_HEADER = None

SECURE_SSL_REDIRECT = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
