import hashlib

from rest_framework.throttling import SimpleRateThrottle


class LoginIPRateThrottle(SimpleRateThrottle):
    """Limit login attempts per client IP address.

    Respects DRF's ``NUM_PROXIES`` setting (default ``0`` in ``base.py``),
    which ignores untrusted client-provided ``X-Forwarded-For`` headers and
    keys strictly on ``REMOTE_ADDR`` unless a trusted proxy count is explicitly
    configured via ``DJANGO_TRUSTED_PROXY_COUNT``.
    """

    scope = "login"

    def get_cache_key(self, request, view):
        ident = self.get_ident(request)
        if not ident:
            return None
        return self.cache_format % {"scope": self.scope, "ident": ident}


class LoginAccountRateThrottle(SimpleRateThrottle):
    """Limit login attempts per submitted username to slow distributed guessing."""

    scope = "login_account"

    def get_cache_key(self, request, view):
        raw_username = ""
        if isinstance(request.data, dict):
            raw_username = str(request.data.get("username") or "").strip().lower()
        if not raw_username:
            return None
        digest = hashlib.sha256(raw_username.encode("utf-8")).hexdigest()[:32]
        return self.cache_format % {"scope": self.scope, "ident": digest}
