"""Shared settings for the Sinadia backend modular monolith."""

import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

from config.logging import build_logging_config

BASE_DIR = Path(__file__).resolve().parents[2]


def env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    normalized = raw.strip().lower()
    if normalized in {"1", "true", "yes", "on"}:
        return True
    if normalized in {"0", "false", "no", "off"}:
        return False
    raise RuntimeError(f"{name} must be a boolean")


def env_list(name: str, default: list[str] | None = None) -> list[str]:
    raw = os.environ.get(name)
    if raw is None:
        return list(default or [])
    return [item.strip() for item in raw.split(",") if item.strip()]


def env_port(name: str, default: int | None = None) -> int:
    """Read a TCP port and reject values outside the valid 1..65535 range."""

    raw = os.environ.get(name)
    if raw is None:
        if default is None:
            raise ImproperlyConfigured(f"{name} must be configured")
        raw = str(default)
    raw = raw.strip()
    if not raw or not raw.isascii() or not raw.isdecimal():
        raise ImproperlyConfigured(f"{name} must be a TCP port from 1 to 65535")
    port = int(raw)
    if not 1 <= port <= 65535:
        raise ImproperlyConfigured(f"{name} must be a TCP port from 1 to 65535")
    return port


def env_non_negative_int(name: str, default: int = 0) -> int:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    cleaned = raw.strip()
    if not cleaned.isascii() or not cleaned.isdecimal():
        raise ImproperlyConfigured(f"{name} must be a non-negative integer")
    return int(cleaned)


def env_path_or_default(name: str, default: Path) -> Path:
    """Return an explicit non-empty filesystem path or a resolved safe default."""

    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default.resolve()
    return Path(raw.strip())


def env_optional_path(name: str) -> Path | None:
    """Return an explicit non-empty filesystem path when set, or None."""

    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return None
    return Path(raw.strip())


def env_log_level(
    name: str,
    default: str = "INFO",
    *,
    allowed: frozenset[str] = frozenset({"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"}),
) -> str:
    """Validate a Python logging level name against an explicit allowlist."""

    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    level = raw.strip().upper()
    if level not in allowed:
        allowed_list = ", ".join(sorted(allowed))
        raise ImproperlyConfigured(f"{name} must be one of: {allowed_list}")
    return level


SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
DEBUG = env_bool("DJANGO_DEBUG", False)
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS")

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.staticfiles",
    "rest_framework",
    "apps.accounts",
    "apps.health",
    "apps.catalog",
    "apps.sales",
    "apps.expenses",
    "apps.reports",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "apps.catalog.middleware.MediaUploadSizeLimitMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 10}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": "sinadia_pr01_dev",
        "USER": "sinadia_pr01",
        "PASSWORD": "",
        "HOST": "127.0.0.1",
        "PORT": 55432,
        "CONN_MAX_AGE": 0,
        "OPTIONS": {"connect_timeout": 5},
    }
}

LANGUAGE_CODE = "fa"
TIME_ZONE = "Asia/Tehran"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = env_path_or_default("DJANGO_MEDIA_ROOT", BASE_DIR / "media")
MEDIA_QUARANTINE_ROOT = env_optional_path("DJANGO_MEDIA_QUARANTINE_ROOT")
MAINTENANCE_LOCK_FILE = env_optional_path("DJANGO_MAINTENANCE_LOCK_FILE")
STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage",
    },
}

# Bounded media upload policy (D08 / PR05)
MEDIA_UPLOAD_MAX_BYTES = 2 * 1024 * 1024
MEDIA_UPLOAD_MAX_DIMENSION = 4096
MEDIA_UPLOAD_MAX_PIXELS = 16_000_000
FILE_UPLOAD_MAX_MEMORY_SIZE = MEDIA_UPLOAD_MAX_BYTES + 65536
DATA_UPLOAD_MAX_MEMORY_SIZE = MEDIA_UPLOAD_MAX_BYTES + 65536
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Redis is intentionally excluded for Sinadia's modest expected cafe traffic.
# LocMemCache is process-local (throttle counters are per-worker, not shared across workers);
# sessions remain shared and durable in PostgreSQL via django.contrib.sessions.backends.db.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "sinadia-default-cache",
    }
}

SESSION_ENGINE = "django.contrib.sessions.backends.db"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_AGE = 60 * 60 * 12
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_HTTPONLY = False
CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS")

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    # Default 0 ignores client-supplied X-Forwarded-For and uses REMOTE_ADDR.
    # Set DJANGO_TRUSTED_PROXY_COUNT explicitly only behind a trusted reverse proxy.
    "NUM_PROXIES": env_non_negative_int("DJANGO_TRUSTED_PROXY_COUNT", default=0),
    "DEFAULT_THROTTLE_RATES": {
        "login": "5/minute",
        "login_account": "5/minute",
        "media_upload_user": "20/minute",
        "media_upload_ip": "30/minute",
    },
}

APPEND_SLASH = True
# PX-A: Do not trust forwarded HTTPS headers by default. Runtime proxy-header
# activation belongs strictly to PR07 with controlled Nginx/Caddy header stripping.
SECURE_PROXY_SSL_HEADER = None
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"

LOGGING = build_logging_config(env_log_level("DJANGO_LOG_LEVEL", default="INFO"))
