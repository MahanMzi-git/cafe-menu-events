"""Conservative production Gunicorn configuration for Sinadia on a single VPS.

Binding defaults strictly to loopback (``127.0.0.1:8000``) so Gunicorn is never
directly reachable from external clients; Phase 7.2 Nginx terminates TLS and
proxies ``/api/`` to this loopback listener.

Worker sizing is intentionally conservative because Pillow 16 MP RGBA decode +
EXIF transpose can use ~256-320 MB transient peak RAM per concurrent upload
(documented as AUD-LOW-04) and because ``LocMemCache`` throttling is
process-local (Redis is intentionally excluded).
"""

import os
import sys
from pathlib import Path

_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from config.logging import build_gunicorn_logging_config  # noqa: E402


def _int_env(name: str, default: int, *, minimum: int = 1) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    if not raw.isascii() or not raw.isdecimal():
        raise ValueError(f"{name} must be a positive integer")
    value = int(raw)
    if value < minimum:
        raise ValueError(f"{name} must be >= {minimum}")
    return value


def _validate_bind(raw: str) -> str:
    """Strictly allow only literal loopback TCP binds or absolute Unix socket paths.

    An explicitly empty value (``""``) falls back to the default ``127.0.0.1:8000``.
    Any non-empty value containing leading, trailing, or internal whitespace is
    rejected without silent normalization.
    """

    if raw == "":
        return "127.0.0.1:8000"
    if any(ch.isspace() for ch in raw):
        raise ValueError("GUNICORN_BIND must not contain leading, trailing, or internal whitespace")
    candidate = raw
    if candidate.startswith("unix:"):
        sock_path = candidate[len("unix:") :]
        if not sock_path.startswith("/") or len(sock_path) < 2 or ".." in Path(sock_path).parts:
            raise ValueError(
                "GUNICORN_BIND unix socket must be an absolute path without '..' traversal"
            )
        return candidate
    if "://" in candidate:
        raise ValueError("GUNICORN_BIND must not include a URL scheme")

    # Allow ONLY explicit literal loopback TCP hosts (127.0.0.1:<port>, [::1]:<port>);
    # hostnames such as "localhost" are rejected because they depend on /etc/hosts or DNS.
    if candidate.startswith("[::1]:"):
        port_str = candidate[len("[::1]:") :]
    elif candidate.startswith("127.0.0.1:"):
        port_str = candidate[len("127.0.0.1:") :]
    else:
        raise ValueError(
            "GUNICORN_BIND must bind strictly to literal loopback (127.0.0.1:<port>, "
            "[::1]:<port>) or an absolute Unix socket (unix:/run/sinadia/gunicorn.sock)"
        )

    if not port_str or not port_str.isascii() or not port_str.isdecimal():
        raise ValueError("GUNICORN_BIND port must be an integer from 1 to 65535")
    port = int(port_str)
    if not 1 <= port <= 65535:
        raise ValueError("GUNICORN_BIND port must be an integer from 1 to 65535")
    return candidate


# Ensure Django's config package resolves cleanly regardless of invocation cwd.
pythonpath = _BACKEND_DIR

# Bind strictly to loopback (or a local Unix socket such as unix:/run/sinadia/gunicorn.sock).
bind = _validate_bind(os.environ.get("GUNICORN_BIND", "127.0.0.1:8000"))

# Conservative single-VPS concurrency (2 workers x 2 gthreads = 4 concurrent requests).
worker_class = "gthread"
workers = _int_env("GUNICORN_WORKERS", 2, minimum=1)
threads = _int_env("GUNICORN_THREADS", 2, minimum=1)

# Bounded timeouts & periodic worker recycling to prevent long-term memory drift.
timeout = _int_env("GUNICORN_TIMEOUT", 60, minimum=10)
graceful_timeout = _int_env("GUNICORN_GRACEFUL_TIMEOUT", 30, minimum=5)
keepalive = _int_env("GUNICORN_KEEPALIVE", 5, minimum=1)
max_requests = _int_env("GUNICORN_MAX_REQUESTS", 500, minimum=0)
max_requests_jitter = _int_env("GUNICORN_MAX_REQUESTS_JITTER", 50, minimum=0)

# Trust forwarded headers ONLY from loopback (same-host Nginx in Phase 7.2); never "*".
forwarded_allow_ips = "127.0.0.1"

# Route Gunicorn's own access/error loggers through RedactingFormatter to stdout/stderr.
accesslog = "-"
errorlog = "-"
loglevel = os.environ.get("GUNICORN_LOG_LEVEL", "info").strip().lower() or "info"
logconfig_dict = build_gunicorn_logging_config(loglevel)

# Deliberately omits query strings (%(q)s), cookies, and Authorization headers.
access_log_format = '%(h)s "%(m)s %(U)s %(H)s" %(s)s %(B)s %(L)ss'

# Do not preload app before fork so database connections are created cleanly per worker.
preload_app = False
