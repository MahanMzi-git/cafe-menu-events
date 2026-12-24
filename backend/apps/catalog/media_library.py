"""Reusable Media Library & secure video upload service built on Django default_storage."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone as dt_timezone
from pathlib import Path, PurePosixPath
import uuid

from django.conf import settings
from django.core.files.storage import default_storage
from django.utils import timezone

from .media_upload import (
    MAX_FILENAME_LENGTH,
    MediaStorageError,
    MediaTooLargeError,
    MediaValidationError,
    MULTIPART_ENVELOPE_OVERHEAD_BYTES,
)
from .models import EditorialBlock, EventSchedule, GalleryCollection, MenuItem

DEFAULT_MAX_VIDEO_UPLOAD_BYTES = 25 * 1024 * 1024  # 25 MB


@dataclass(frozen=True)
class VideoFormatSpec:
    canonical_format: str
    extension: str
    allowed_extensions: frozenset[str]
    content_type: str
    allowed_content_types: frozenset[str]


ALLOWED_VIDEO_FORMATS: dict[str, VideoFormatSpec] = {
    "MP4": VideoFormatSpec(
        canonical_format="mp4",
        extension="mp4",
        allowed_extensions=frozenset({".mp4", ".m4v"}),
        content_type="video/mp4",
        allowed_content_types=frozenset({"video/mp4", "application/mp4"}),
    ),
    "WEBM": VideoFormatSpec(
        canonical_format="webm",
        extension="webm",
        allowed_extensions=frozenset({".webm"}),
        content_type="video/webm",
        allowed_content_types=frozenset({"video/webm"}),
    ),
}

ALL_ALLOWED_VIDEO_EXTENSIONS: frozenset[str] = frozenset().union(
    *(spec.allowed_extensions for spec in ALLOWED_VIDEO_FORMATS.values())
)
ALL_ALLOWED_VIDEO_CONTENT_TYPES: frozenset[str] = frozenset().union(
    *(spec.allowed_content_types for spec in ALLOWED_VIDEO_FORMATS.values())
)

BUILTIN_PUBLIC_MEDIA_ASSETS: tuple[dict[str, object], ...] = (
    {
        "id": "builtin:cinadia-hero.mp4",
        "url": "/assets/cafe/media/cinadia-hero.mp4",
        "filename": "cinadia-hero.mp4",
        "storage_path": "",
        "media_type": "video",
        "content_type": "video/mp4",
        "size_bytes": None,
        "uploaded_at": None,
        "source": "builtin",
        "deletable": False,
        "label": "ویدیوی پیش‌فرض هیرو صفحه اصلی (فایل فعلی دارای واترمارک MINIMAX)",
    },
    {
        "id": "builtin:landingpage-video.mp4",
        "url": "/assets/cafe/media/landingpage-video.mp4",
        "filename": "landingpage-video.mp4",
        "storage_path": "",
        "media_type": "video",
        "content_type": "video/mp4",
        "size_bytes": None,
        "uploaded_at": None,
        "source": "builtin",
        "deletable": False,
        "label": "ویدیوی پیش‌فرض بخش داستان ما",
    },
    {
        "id": "builtin:cinadia-poster.webp",
        "url": "/assets/cafe/media/cinadia-poster.webp",
        "filename": "cinadia-poster.webp",
        "storage_path": "",
        "media_type": "image",
        "content_type": "image/webp",
        "size_bytes": None,
        "uploaded_at": None,
        "source": "builtin",
        "deletable": False,
        "label": "پوستر پیش‌فرض ویدیوی هیرو",
    },
    {
        "id": "builtin:cinadia-story-poster.webp",
        "url": "/assets/cafe/media/cinadia-story-poster.webp",
        "filename": "cinadia-story-poster.webp",
        "storage_path": "",
        "media_type": "image",
        "content_type": "image/webp",
        "size_bytes": None,
        "uploaded_at": None,
        "source": "builtin",
        "deletable": False,
        "label": "پوستر پیش‌فرض ویدیوی داستان ما",
    },
)

EDITORIAL_LOCATION_LABELS: dict[str, str] = {
    "home-hero-video": "صفحه اصلی · ویدیوی هیرو",
    "home-hero-poster": "صفحه اصلی · پوستر هیرو",
    "home-story-video": "صفحه اصلی · ویدیوی داستان ما",
    "home-story-poster": "صفحه اصلی · پوستر داستان ما",
}


class MediaInUseError(Exception):
    """Raised when attempting to delete an actively referenced media asset without confirmation."""

    def __init__(self, usages: list[dict[str, object]]):
        self.usages = usages
        super().__init__("Media asset is currently referenced by website content.")


def get_max_video_upload_bytes() -> int:
    return int(getattr(settings, "MEDIA_VIDEO_UPLOAD_MAX_BYTES", DEFAULT_MAX_VIDEO_UPLOAD_BYTES))


def _raise_video_error(message: str, code: str) -> None:
    err = MediaValidationError(message)
    err.error_code = code
    raise err


def _validate_video_filename(raw_name: str | None) -> str:
    if not isinstance(raw_name, str) or not raw_name.strip():
        _raise_video_error("Uploaded video must include a valid filename.", "INVALID_FILENAME")
    if len(raw_name) > MAX_FILENAME_LENGTH:
        _raise_video_error("Uploaded filename is too long.", "INVALID_FILENAME")
    if "\x00" in raw_name or "/" in raw_name or "\\" in raw_name or ".." in raw_name:
        _raise_video_error("Invalid filename.", "INVALID_FILENAME")
    ext = PurePosixPath(raw_name.strip()).suffix.lower()
    if ext not in ALL_ALLOWED_VIDEO_EXTENSIONS:
        _raise_video_error("Unsupported video format. Only MP4 and WebM videos are allowed.", "UNSUPPORTED_VIDEO_FORMAT")
    return ext


def _detect_video_format_from_header(header: bytes) -> VideoFormatSpec | None:
    if len(header) >= 12 and header[4:8] == b"ftyp":
        return ALLOWED_VIDEO_FORMATS["MP4"]
    if len(header) >= 4 and header[:4] == b"\x1a\x45\xdf\xa3":
        return ALLOWED_VIDEO_FORMATS["WEBM"]
    return None


def process_and_store_uploaded_video(uploaded_file) -> dict[str, object]:
    """Validate and store a staff-uploaded MP4/WebM video in existing Django default_storage."""

    max_bytes = get_max_video_upload_bytes()
    ext = _validate_video_filename(getattr(uploaded_file, "name", None))

    declared_ct = (getattr(uploaded_file, "content_type", "") or "").split(";")[0].strip().lower()
    if declared_ct and declared_ct not in ALL_ALLOWED_VIDEO_CONTENT_TYPES and declared_ct != "application/octet-stream":
        _raise_video_error("Unsupported video content type. Only MP4 and WebM are allowed.", "UNSUPPORTED_VIDEO_FORMAT")

    declared_size = getattr(uploaded_file, "size", None)
    if declared_size is not None and declared_size > max_bytes:
        err = MediaTooLargeError(f"Video size must not exceed {max_bytes // (1024 * 1024)} MB.")
        err.error_code = "VIDEO_TOO_LARGE"
        raise err

    # Read magic header bytes safely without buffering an unbounded file
    try:
        uploaded_file.seek(0)
        header = uploaded_file.read(32)
        uploaded_file.seek(0)
    except Exception as exc:
        err = MediaValidationError("Could not read uploaded video file.")
        err.error_code = "UNREADABLE_VIDEO_FILE"
        raise err from exc

    if not header:
        _raise_video_error("Uploaded video file is empty.", "EMPTY_VIDEO_FILE")

    spec = _detect_video_format_from_header(header)
    if spec is None:
        _raise_video_error("File signature is not a valid MP4 or WebM video.", "INVALID_VIDEO_SIGNATURE")
    if ext not in spec.allowed_extensions:
        _raise_video_error("Video file extension does not match its actual binary format.", "EXTENSION_MISMATCH")

    # Verify exact byte count while streaming chunks if size wasn't trusted
    total_bytes = 0
    for chunk in uploaded_file.chunks():
        total_bytes += len(chunk)
        if total_bytes > max_bytes:
            err = MediaTooLargeError(f"Video size must not exceed {max_bytes // (1024 * 1024)} MB.")
            err.error_code = "VIDEO_TOO_LARGE"
            raise err
    if total_bytes == 0:
        _raise_video_error("Uploaded video file is empty.", "EMPTY_VIDEO_FILE")

    uploaded_file.seek(0)
    now = timezone.now()
    filename = f"{uuid.uuid4().hex}.{spec.extension}"
    rel_path = f"uploads/videos/{now:%Y/%m}/{filename}"

    try:
        saved_path = default_storage.save(rel_path, uploaded_file)
        url = default_storage.url(saved_path)
    except Exception as exc:
        raise MediaStorageError("Could not store uploaded video.") from exc

    return {
        "id": saved_path,
        "url": url,
        "filename": filename,
        "storage_path": saved_path,
        "media_type": "video",
        "format": spec.canonical_format,
        "content_type": spec.content_type,
        "size_bytes": total_bytes,
        "uploaded_at": now.isoformat(),
        "source": "uploaded",
        "deletable": True,
        "usages": [],
    }


def _collect_media_usages() -> dict[str, list[dict[str, object]]]:
    usages: dict[str, list[dict[str, object]]] = {}

    def _add(url: str, location: str, key: str, is_draft: bool = False):
        clean = (url or "").strip()
        if not clean:
            return
        usages.setdefault(clean, []).append(
            {
                "location": location,
                "key": key,
                "is_draft": is_draft,
            }
        )

    for block in EditorialBlock.objects.all():
        raw_key = block.block_key
        is_draft = raw_key.startswith("draft:")
        base_key = raw_key[6:] if is_draft else raw_key
        if base_key in EDITORIAL_LOCATION_LABELS:
            loc = EDITORIAL_LOCATION_LABELS[base_key]
            if is_draft:
                loc = f"{loc} (پیش‌نویس)"
            _add(block.text, loc, base_key, is_draft=is_draft)

    for item in MenuItem.objects.exclude(image="").only("id", "name", "image"):
        _add(item.image, f"منو · {item.name}", f"menu:{item.pk}")

    for ev in EventSchedule.objects.filter(is_retired=False).exclude(image="").only("id", "title", "image"):
        _add(ev.image, f"رویداد · {ev.title}", f"event:{ev.pk}")

    for col in GalleryCollection.objects.exclude(image="").only("id", "name", "image"):
        _add(col.image, f"گالری · {col.name}", f"gallery:{col.pk}")

    return usages


def list_media_library_assets() -> list[dict[str, object]]:
    """Return built-in public media assets + all staff-uploaded images & videos in MEDIA_ROOT."""

    usage_map = _collect_media_usages()
    assets: list[dict[str, object]] = []

    media_root = Path(settings.MEDIA_ROOT).resolve()
    uploads_dir = (media_root / "uploads").resolve()
    if uploads_dir.exists() and uploads_dir.is_dir():
        video_exts = {".mp4", ".m4v", ".webm"}
        image_exts = {".jpg", ".jpeg", ".png", ".webp"}
        discovered: list[tuple[float, dict[str, object]]] = []
        for file_path in uploads_dir.rglob("*"):
            if file_path.is_symlink():
                continue
            try:
                resolved_path = file_path.resolve(strict=True)
            except OSError:
                continue
            if resolved_path == uploads_dir or not resolved_path.is_relative_to(uploads_dir):
                continue
            if not resolved_path.is_file():
                continue
            ext = file_path.suffix.lower()
            if ext in video_exts:
                media_type = "video"
                ct = "video/webm" if ext == ".webm" else "video/mp4"
            elif ext in image_exts:
                media_type = "image"
                ct = "image/png" if ext == ".png" else "image/webp" if ext == ".webp" else "image/jpeg"
            else:
                continue
            rel_posix = file_path.relative_to(media_root).as_posix()
            url = default_storage.url(rel_posix)
            stat = file_path.stat()
            uploaded_at = datetime.fromtimestamp(stat.st_mtime, tz=dt_timezone.utc).isoformat()
            discovered.append(
                (
                    stat.st_mtime,
                    {
                        "id": rel_posix,
                        "url": url,
                        "filename": file_path.name,
                        "storage_path": rel_posix,
                        "media_type": media_type,
                        "content_type": ct,
                        "size_bytes": stat.st_size,
                        "uploaded_at": uploaded_at,
                        "source": "uploaded",
                        "deletable": True,
                        "label": file_path.name,
                        "usages": usage_map.get(url, []),
                    },
                )
            )
        discovered.sort(key=lambda pair: pair[0], reverse=True)
        assets.extend(item for _, item in discovered)

    for builtin in BUILTIN_PUBLIC_MEDIA_ASSETS:
        entry = dict(builtin)
        entry["usages"] = usage_map.get(str(entry["url"]), [])
        assets.append(entry)

    return assets


def delete_uploaded_media_asset(storage_path: str, *, force: bool = False) -> dict[str, object]:
    """Safely delete an uploaded media asset after verifying path boundaries and live references."""

    if not isinstance(storage_path, str) or not storage_path.strip():
        raise MediaValidationError("A valid storage_path is required.")
    if "\x00" in storage_path:
        raise MediaValidationError("Invalid media path.")
    clean = storage_path.strip().replace("\\", "/")
    if ".." in clean or clean.startswith("/") or not clean.startswith("uploads/"):
        raise MediaValidationError("Only staff-uploaded files under uploads/ can be deleted.")

    media_root = Path(settings.MEDIA_ROOT).resolve()
    uploads_root = (media_root / "uploads").resolve()
    raw_target = media_root / clean
    if raw_target.is_symlink():
        raise MediaValidationError("Invalid media path.")
    target = raw_target.resolve()
    if target == uploads_root or not target.is_relative_to(uploads_root):
        raise MediaValidationError("Invalid media path.")
    if not target.exists() or not target.is_file():
        raise FileNotFoundError("Media asset not found.")

    url = default_storage.url(clean)
    usages = _collect_media_usages().get(url, [])
    if usages and not force:
        raise MediaInUseError(usages)

    default_storage.delete(clean)
    return {"deleted": True, "storage_path": clean, "url": url, "cleared_usages": len(usages)}
