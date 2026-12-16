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
MAINTENANCE_LOCK_FILE = env_path_or_default(  # noqa: F405
    "DJANGO_MAINTENANCE_LOCK_FILE",
    Path("/var/lock/sinadia/maintenance.lock"),
)
# Preserve kernel-inherited setgid (2750 sinadia:www-data) on dynamic YYYY/MM dirs
# while enforcing 0640 (rw-r-----) on uploaded image files for Nginx www-data read access.
FILE_UPLOAD_PERMISSIONS = 0o640
FILE_UPLOAD_DIRECTORY_PERMISSIONS = None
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

def env_strict_bool(name: str, default: bool = False) -> bool:
    """Read a boolean environment variable, raising ImproperlyConfigured on invalid values."""

    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    normalized = raw.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise ImproperlyConfigured(f"{name} must be a valid boolean (true/false)")


# Trusted reverse-proxy HTTPS-awareness configuration (PR07 Phase 7.1).
# Fail-closed by default: both DJANGO_TRUSTED_PROXY_COUNT=0 and
# DJANGO_TRUST_PROXY_SSL_HEADER=false ignore all client-supplied X-Forwarded-* headers.
#
# Enabling DJANGO_TRUST_PROXY_SSL_HEADER=true is ONLY safe when Phase 7.2 Nginx
# enforces ALL of the following deployment invariants:
#   1. Gunicorn binds strictly to 127.0.0.1:8000 (or a local Unix socket), unreachable externally.
#   2. Nginx unconditionally overwrites X-Forwarded-Proto ($scheme) and X-Forwarded-For ($remote_addr).
#   3. DJANGO_TRUSTED_PROXY_COUNT matches the exact number of trusted reverse-proxy hops (>= 1).
TRUST_PROXY_SSL_HEADER = env_strict_bool("DJANGO_TRUST_PROXY_SSL_HEADER", default=False)
if TRUST_PROXY_SSL_HEADER:
    if REST_FRAMEWORK["NUM_PROXIES"] < 1:  # noqa: F405
        raise ImproperlyConfigured(
            "DJANGO_TRUST_PROXY_SSL_HEADER=true requires DJANGO_TRUSTED_PROXY_COUNT >= 1 "
            "behind a verified reverse proxy that strips/overwrites X-Forwarded-* headers"
        )
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
else:
    SECURE_PROXY_SSL_HEADER = None

# Production logging forbids DEBUG level to prevent verbose sensitive-data exposure.
LOGGING = build_logging_config(  # noqa: F405
    env_log_level(  # noqa: F405
        "DJANGO_LOG_LEVEL",
        default="INFO",
        allowed=frozenset({"INFO", "WARNING", "ERROR", "CRITICAL"}),
    )
)

SECURE_SSL_REDIRECT = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"
SECURE_HSTS_SECONDS = 31536000
# Do not enable includeSubDomains by default until all subdomains are verified HTTPS-ready.
# Nginx is the sole external HSTS owner and hides upstream HSTS via proxy_hide_header.
SECURE_HSTS_INCLUDE_SUBDOMAINS = env_strict_bool("DJANGO_HSTS_INCLUDE_SUBDOMAINS", default=False)
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
