"""Production-safe, systemd-journal-compatible logging configuration for Sinadia.

Redaction is performed at formatting time via ``RedactingFormatter`` so that:
- formatted ``msg % args`` messages (including dict/mapping arguments),
- exception messages and tracebacks (``exc_info``), and
- stack traces (``stack_info``)
are all sanitized without mutating shared ``LogRecord`` objects and while
preserving exception types, file paths, and line numbers for diagnostics.

Both Django (``build_logging_config``) and Gunicorn
(``build_gunicorn_logging_config``) use ``RedactingFormatter``.
"""

from __future__ import annotations

import copy
import logging
import re
from typing import Any

# Ordered patterns for sensitive credentials, cookies, and tokens.
# Each pattern preserves the key/header label while replacing only the secret value.
_SENSITIVE_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    # Authorization header in HTTP text or dict/JSON repr (Bearer, Basic, Token)
    (
        re.compile(
            r"(?i)(['\"]?authorization['\"]?\s*[:=]\s*['\"]?)"
            r"(?:bearer|basic|token)\s+[^\s,;'\"}\]]+"
        ),
        r"\1[REDACTED]",
    ),
    # Cookie / Set-Cookie in dict/JSON repr (stop at closing quote)
    (
        re.compile(
            r"(?i)(['\"](?:set-)?cookie['\"]\s*:\s*['\"])[^'\"\r\n]+(['\"])"
        ),
        r"\1[REDACTED]\2",
    ),
    # Cookie / Set-Cookie in raw HTTP header text (rest of line)
    (
        re.compile(r"(?i)\b((?:set-)?cookie\s*:\s*)[^\r\n]+"),
        r"\1[REDACTED]",
    ),
    # sessionid / csrftoken in cookie/query string or dict/JSON repr
    (
        re.compile(
            r"(?i)(['\"]?(?:sessionid|csrftoken)['\"]?\s*[:=]\s*['\"]?)"
            r"[^\s;,&'\"}\]]+"
        ),
        r"\1[REDACTED]",
    ),
    # Passwords, secret keys, API keys, and access/refresh tokens (kv, header, or dict/JSON)
    (
        re.compile(
            r"(?i)(['\"]?(?:password|passwd|secret_key|django_secret_key|"
            r"api_key|access_token|refresh_token)['\"]?\s*[:=]\s*['\"]?)"
            r"[^\s,'\"&;}\]]+"
        ),
        r"\1[REDACTED]",
    ),
)


def redact_sensitive_text(text: str) -> str:
    """Mask known credential, cookie, CSRF, and secret patterns in a log string."""

    redacted = text
    for pattern, replacement in _SENSITIVE_PATTERNS:
        redacted = pattern.sub(replacement, redacted)
    return redacted


class RedactingFormatter(logging.Formatter):
    """Formatter that redacts sensitive data across message, exc_info, and stack_info.

    Formats a shallow copy of ``record`` so ``logging.Formatter.format`` never
    mutates ``record.message``, ``record.exc_text``, or ``record.asctime`` on
    the caller's ``LogRecord`` (preventing unredacted secret caching across
    shared handlers).
    """

    def format(self, record: logging.LogRecord) -> str:
        isolated_record = copy.copy(record)
        formatted = super().format(isolated_record)
        return redact_sensitive_text(formatted)


class SensitiveDataRedactionFilter(logging.Filter):
    """Lightweight non-mutating pass-through filter retained for backwards compatibility.

    Actual redaction of formatted messages, structured arguments, exception
    tracebacks, and stack info is performed by ``RedactingFormatter`` on every
    configured handler so shared ``LogRecord`` instances are never mutated.
    """

    def filter(self, record: logging.LogRecord) -> bool:
        return True


def build_logging_config(log_level: str = "INFO") -> dict[str, Any]:
    """Return a Django LOGGING dict compatible with systemd journald (stdout/stderr)."""

    return {
        "version": 1,
        "disable_existing_loggers": False,
        "filters": {
            "redact_sensitive": {
                "()": "config.logging.SensitiveDataRedactionFilter",
            },
        },
        "formatters": {
            "journal": {
                "()": "config.logging.RedactingFormatter",
                "format": "%(levelname)s %(name)s [pid=%(process)d] %(message)s",
            },
        },
        "handlers": {
            "console": {
                "class": "logging.StreamHandler",
                "stream": "ext://sys.stdout",
                "formatter": "journal",
                "filters": ["redact_sensitive"],
            },
            "console_errors": {
                "class": "logging.StreamHandler",
                "stream": "ext://sys.stderr",
                "level": "ERROR",
                "formatter": "journal",
                "filters": ["redact_sensitive"],
            },
        },
        "root": {
            "handlers": ["console"],
            "level": log_level,
        },
        "loggers": {
            "django": {
                "handlers": ["console"],
                "level": log_level,
                "propagate": False,
            },
            "django.request": {
                "handlers": ["console_errors"],
                "level": "ERROR",
                "propagate": False,
            },
            "django.security": {
                "handlers": ["console_errors"],
                "level": "WARNING",
                "propagate": False,
            },
            "apps": {
                "handlers": ["console"],
                "level": log_level,
                "propagate": False,
            },
        },
    }


def build_gunicorn_logging_config(log_level: str = "INFO") -> dict[str, Any]:
    """Return a Gunicorn ``logconfig_dict`` using ``RedactingFormatter``."""

    normalized_level = log_level.strip().upper() or "INFO"
    return {
        "version": 1,
        "disable_existing_loggers": False,
        "formatters": {
            "gunicorn_redacting": {
                "()": "config.logging.RedactingFormatter",
                "format": "%(levelname)s %(name)s [pid=%(process)d] %(message)s",
            },
        },
        "handlers": {
            "gunicorn_error_console": {
                "class": "logging.StreamHandler",
                "stream": "ext://sys.stderr",
                "formatter": "gunicorn_redacting",
            },
            "gunicorn_access_console": {
                "class": "logging.StreamHandler",
                "stream": "ext://sys.stdout",
                "formatter": "gunicorn_redacting",
            },
        },
        "loggers": {
            "gunicorn.error": {
                "level": normalized_level,
                "handlers": ["gunicorn_error_console"],
                "propagate": False,
            },
            "gunicorn.access": {
                "level": normalized_level,
                "handlers": ["gunicorn_access_console"],
                "propagate": False,
            },
        },
    }
