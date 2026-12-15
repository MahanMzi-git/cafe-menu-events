"""Request-size guard middleware for staff media uploads (PR06 / AUD-LOW-05)."""

from __future__ import annotations

from django.http import JsonResponse

from .media_upload import MULTIPART_ENVELOPE_OVERHEAD_BYTES, get_max_upload_bytes

MEDIA_UPLOAD_PATH_PREFIX = "/api/v1/manage/media/upload"


class MediaUploadSizeLimitMiddleware:
    """Reject oversized media upload requests before CsrfViewMiddleware parses request.POST."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method == "POST" and request.path.rstrip("/") == MEDIA_UPLOAD_PATH_PREFIX:
            raw_content_length = request.META.get("CONTENT_LENGTH")
            if raw_content_length not in (None, ""):
                try:
                    content_length = int(raw_content_length)
                except (TypeError, ValueError):
                    response = JsonResponse(
                        {"detail": "Invalid Content-Length header."},
                        status=400,
                    )
                    response["Cache-Control"] = "no-store"
                    return response
                if content_length < 0:
                    response = JsonResponse(
                        {"detail": "Invalid Content-Length header."},
                        status=400,
                    )
                    response["Cache-Control"] = "no-store"
                    return response
                if content_length > get_max_upload_bytes() + MULTIPART_ENVELOPE_OVERHEAD_BYTES:
                    response = JsonResponse(
                        {
                            "file": ["Image size must not exceed 2 MB."],
                            "detail": "Image size must not exceed 2 MB.",
                        },
                        status=413,
                    )
                    response["Cache-Control"] = "no-store"
                    return response
        return self.get_response(request)
