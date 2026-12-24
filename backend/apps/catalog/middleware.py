"""Request-size guard middleware for staff media uploads (PR06 / AUD-LOW-05)."""

from __future__ import annotations

from django.http import JsonResponse

from .media_library import get_max_video_upload_bytes
from .media_upload import MULTIPART_ENVELOPE_OVERHEAD_BYTES, get_max_upload_bytes

MEDIA_UPLOAD_PATH_PREFIX = "/api/v1/manage/media/upload"
MEDIA_VIDEO_UPLOAD_PATH_PREFIX = "/api/v1/manage/media/video-upload"


class MediaUploadSizeLimitMiddleware:
    """Reject oversized media upload requests before CsrfViewMiddleware parses request.POST."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path.rstrip("/")
        is_image_upload = request.method == "POST" and path == MEDIA_UPLOAD_PATH_PREFIX
        is_video_upload = request.method == "POST" and path == MEDIA_VIDEO_UPLOAD_PATH_PREFIX
        if is_image_upload or is_video_upload:
            max_bytes = get_max_video_upload_bytes() if is_video_upload else get_max_upload_bytes()
            limit_mb = max_bytes // (1024 * 1024)
            label = "Video" if is_video_upload else "Image"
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
                if content_length > max_bytes + MULTIPART_ENVELOPE_OVERHEAD_BYTES:
                    msg = f"{label} size must not exceed {limit_mb} MB."
                    response = JsonResponse(
                        {
                            "code": "VIDEO_TOO_LARGE" if is_video_upload else "IMAGE_TOO_LARGE",
                            "file": [msg],
                            "detail": msg,
                        },
                        status=413,
                    )
                    response["Cache-Control"] = "no-store"
                    return response
        return self.get_response(request)
