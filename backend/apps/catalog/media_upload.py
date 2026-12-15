"""Secure server-side media upload validation, sanitization, and storage (PR05 / D08)."""

from __future__ import annotations

from dataclasses import dataclass
import io
import logging
from pathlib import PurePosixPath
import struct
import uuid
import zlib

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.utils import timezone
from PIL import Image, ImageFile, ImageOps, UnidentifiedImageError
from rest_framework.settings import api_settings
from rest_framework.throttling import SimpleRateThrottle

logger = logging.getLogger(__name__)

DEFAULT_MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MULTIPART_ENVELOPE_OVERHEAD_BYTES = 64 * 1024
DEFAULT_MAX_DIMENSION = 4096
DEFAULT_MAX_PIXELS = 16_000_000
MAX_FILENAME_LENGTH = 255

_PILLOW_DECODE_ERRORS = (
    UnidentifiedImageError,
    OSError,
    SyntaxError,
    ValueError,
    struct.error,
    zlib.error,
    EOFError,
    TypeError,
    KeyError,
    IndexError,
    OverflowError,
    ZeroDivisionError,
)


class MediaUploadError(Exception):
    """Base error for rejected media uploads."""


class MediaValidationError(MediaUploadError):
    """Raised when an uploaded file fails security, format, or image validation."""


class MediaTooLargeError(MediaUploadError):
    """Raised when an uploaded or processed image exceeds the configured byte limit."""


class MediaStorageError(MediaUploadError):
    """Raised when persisting a validated image to Django storage fails."""


@dataclass(frozen=True)
class ImageFormatSpec:
    pillow_format: str
    canonical_format: str
    extension: str
    allowed_extensions: frozenset[str]
    content_type: str
    allowed_content_types: frozenset[str]


ALLOWED_FORMATS: dict[str, ImageFormatSpec] = {
    "JPEG": ImageFormatSpec(
        pillow_format="JPEG",
        canonical_format="jpeg",
        extension="jpg",
        allowed_extensions=frozenset({".jpg", ".jpeg"}),
        content_type="image/jpeg",
        allowed_content_types=frozenset({"image/jpeg", "image/jpg"}),
    ),
    "PNG": ImageFormatSpec(
        pillow_format="PNG",
        canonical_format="png",
        extension="png",
        allowed_extensions=frozenset({".png"}),
        content_type="image/png",
        allowed_content_types=frozenset({"image/png"}),
    ),
    "WEBP": ImageFormatSpec(
        pillow_format="WEBP",
        canonical_format="webp",
        extension="webp",
        allowed_extensions=frozenset({".webp"}),
        content_type="image/webp",
        allowed_content_types=frozenset({"image/webp"}),
    ),
}

ALL_ALLOWED_EXTENSIONS: frozenset[str] = frozenset().union(
    *(spec.allowed_extensions for spec in ALLOWED_FORMATS.values())
)
ALL_ALLOWED_CONTENT_TYPES: frozenset[str] = frozenset().union(
    *(spec.allowed_content_types for spec in ALLOWED_FORMATS.values())
)


@dataclass(frozen=True)
class ProcessedImage:
    content: bytes
    spec: ImageFormatSpec
    width: int
    height: int


@dataclass(frozen=True)
class StoredMediaResult:
    url: str
    filename: str
    storage_path: str
    format: str
    content_type: str
    width: int
    height: int
    size_bytes: int


class MediaUploadUserRateThrottle(SimpleRateThrottle):
    """Throttle media uploads per authenticated staff account."""

    scope = "media_upload_user"

    def get_rate(self):
        return api_settings.DEFAULT_THROTTLE_RATES.get(self.scope)

    def get_cache_key(self, request, view):
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated:
            return None
        return self.cache_format % {"scope": self.scope, "ident": f"user:{user.pk}"}


class MediaUploadIPRateThrottle(SimpleRateThrottle):
    """Throttle media uploads per client IP respecting DRF NUM_PROXIES."""

    scope = "media_upload_ip"

    def get_rate(self):
        return api_settings.DEFAULT_THROTTLE_RATES.get(self.scope)

    def get_cache_key(self, request, view):
        ident = self.get_ident(request)
        if not ident:
            return None
        return self.cache_format % {"scope": self.scope, "ident": ident}


def get_max_upload_bytes() -> int:
    return int(getattr(settings, "MEDIA_UPLOAD_MAX_BYTES", DEFAULT_MAX_UPLOAD_BYTES))


def get_max_dimension() -> int:
    return int(getattr(settings, "MEDIA_UPLOAD_MAX_DIMENSION", DEFAULT_MAX_DIMENSION))


def get_max_pixels() -> int:
    return int(getattr(settings, "MEDIA_UPLOAD_MAX_PIXELS", DEFAULT_MAX_PIXELS))


def _validate_client_filename(raw_name: str | None) -> str:
    """Validate client filename strictly against traversal and unsupported extensions.

    The client filename is never used on disk; this check rejects malicious
    traversal attempts and extension-spoofed uploads early.
    """

    if not isinstance(raw_name, str) or not raw_name.strip():
        raise MediaValidationError("Uploaded file must include a valid filename.")
    if len(raw_name) > MAX_FILENAME_LENGTH:
        raise MediaValidationError("Uploaded filename is too long.")
    if "\x00" in raw_name or "/" in raw_name or "\\" in raw_name or ".." in raw_name:
        raise MediaValidationError("Invalid filename.")
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in raw_name):
        raise MediaValidationError("Invalid filename.")
    if raw_name.startswith(".") or raw_name.endswith("."):
        raise MediaValidationError("Invalid filename.")

    ext = PurePosixPath(raw_name).suffix.lower()
    if ext not in ALL_ALLOWED_EXTENSIONS:
        raise MediaValidationError("Only JPG, PNG, and WebP images are allowed.")
    return ext


def _validate_declared_content_type(raw_content_type: str | None) -> str:
    if not raw_content_type:
        return ""
    cleaned = str(raw_content_type).split(";", 1)[0].strip().lower()
    if not cleaned:
        return ""
    if cleaned not in ALL_ALLOWED_CONTENT_TYPES:
        raise MediaValidationError("Unsupported image media type. Only JPG, PNG, and WebP are allowed.")
    return cleaned


def _detect_magic_format(raw_bytes: bytes) -> str:
    if len(raw_bytes) < 12:
        raise MediaValidationError("Uploaded file is not a valid JPG, PNG, or WebP image.")
    if raw_bytes.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
        return "WEBP"
    raise MediaValidationError("Unsupported or unrecognized image format. Only JPG, PNG, and WebP are allowed.")


def _validate_png_structure(raw_bytes: bytes) -> None:
    offset = 8
    total = len(raw_bytes)
    saw_iend = False
    while offset + 12 <= total:
        chunk_len = int.from_bytes(raw_bytes[offset : offset + 4], "big")
        chunk_type = raw_bytes[offset + 4 : offset + 8]
        chunk_end = offset + 12 + chunk_len
        if chunk_end > total:
            raise MediaValidationError("Uploaded PNG image is truncated or corrupt.")
        offset = chunk_end
        if chunk_type == b"IEND":
            if chunk_len != 0:
                raise MediaValidationError("Uploaded PNG image is corrupt.")
            saw_iend = True
            break
    if not saw_iend:
        raise MediaValidationError("Uploaded PNG image is truncated or corrupt.")
    if offset != total:
        raise MediaValidationError("Uploaded PNG image contains unexpected trailing data.")


def _validate_webp_structure(raw_bytes: bytes) -> None:
    riff_size = int.from_bytes(raw_bytes[4:8], "little")
    expected_len = 8 + riff_size
    padded_len = expected_len + (riff_size & 1)
    if len(raw_bytes) < expected_len:
        raise MediaValidationError("Uploaded WebP image is truncated or corrupt.")
    if len(raw_bytes) > padded_len:
        raise MediaValidationError("Uploaded WebP image contains unexpected trailing data.")


def _validate_jpeg_structure(raw_bytes: bytes) -> None:
    total = len(raw_bytes)
    pos = 2  # Immediately after SOI (0xFF 0xD8)
    saw_eoi = False

    while pos < total:
        if raw_bytes[pos] != 0xFF:
            raise MediaValidationError("Uploaded JPEG image is corrupt.")
        while pos < total and raw_bytes[pos] == 0xFF:
            pos += 1
        if pos >= total:
            raise MediaValidationError("Uploaded JPEG image is truncated or corrupt.")
        marker = raw_bytes[pos]
        pos += 1

        if marker == 0xD9:  # EOI
            saw_eoi = True
            break
        if marker == 0x01 or 0xD0 <= marker <= 0xD7:  # TEM or RST0..RST7
            continue
        if marker == 0xD8:  # Unexpected nested SOI outside APP segment
            raise MediaValidationError("Uploaded JPEG image is corrupt.")
        if pos + 2 > total:
            raise MediaValidationError("Uploaded JPEG image is truncated or corrupt.")

        seg_len = int.from_bytes(raw_bytes[pos : pos + 2], "big")
        if seg_len < 2 or pos + seg_len > total:
            raise MediaValidationError("Uploaded JPEG image is truncated or corrupt.")
        pos += seg_len

        if marker == 0xDA:  # Start of Scan (entropy-coded segment)
            while pos < total:
                next_ff = raw_bytes.find(b"\xff", pos)
                if next_ff == -1:
                    raise MediaValidationError("Uploaded JPEG image is truncated or corrupt.")
                j = next_ff + 1
                while j < total and raw_bytes[j] == 0xFF:
                    j += 1
                if j >= total:
                    raise MediaValidationError("Uploaded JPEG image is truncated or corrupt.")
                next_marker = raw_bytes[j]
                if next_marker == 0x00 or 0xD0 <= next_marker <= 0xD7:
                    pos = j + 1
                    continue
                pos = next_ff
                break

    if not saw_eoi:
        raise MediaValidationError("Uploaded JPEG image is truncated or corrupt.")
    if raw_bytes[pos:].strip(b"\x00"):
        raise MediaValidationError("Uploaded JPEG image contains unexpected trailing data.")


def _validate_container_structure(magic_format: str, raw_bytes: bytes) -> None:
    if magic_format == "PNG":
        _validate_png_structure(raw_bytes)
    elif magic_format == "WEBP":
        _validate_webp_structure(raw_bytes)
    elif magic_format == "JPEG":
        _validate_jpeg_structure(raw_bytes)


def _check_dimensions(width: int, height: int) -> None:
    max_dim = get_max_dimension()
    max_pixels = get_max_pixels()
    if width <= 0 or height <= 0:
        raise MediaValidationError("Uploaded image has invalid dimensions.")
    if width > max_dim or height > max_dim:
        raise MediaValidationError(
            f"Image dimensions must not exceed {max_dim}x{max_dim} pixels."
        )
    if width * height > max_pixels:
        raise MediaValidationError("Image pixel count exceeds the maximum allowed limit.")


def _read_bounded_upload(uploaded_file, max_bytes: int) -> bytes:
    declared_size = getattr(uploaded_file, "size", None)
    if isinstance(declared_size, int):
        if declared_size == 0:
            raise MediaValidationError("Uploaded file is empty.")
        if declared_size > max_bytes:
            raise MediaTooLargeError("Image size must not exceed 2 MB.")

    if hasattr(uploaded_file, "seek"):
        try:
            uploaded_file.seek(0)
        except Exception:
            pass

    raw_bytes = uploaded_file.read(max_bytes + 1)
    if not raw_bytes:
        raise MediaValidationError("Uploaded file is empty.")
    if len(raw_bytes) > max_bytes:
        raise MediaTooLargeError("Image size must not exceed 2 MB.")
    return raw_bytes


def validate_and_reencode_image(uploaded_file) -> ProcessedImage:
    """Validate an uploaded image and re-encode clean pixel data with metadata stripped."""

    max_bytes = get_max_upload_bytes()
    ext = _validate_client_filename(getattr(uploaded_file, "name", None))
    declared_content_type = _validate_declared_content_type(
        getattr(uploaded_file, "content_type", None)
    )
    raw_bytes = _read_bounded_upload(uploaded_file, max_bytes)

    magic_format = _detect_magic_format(raw_bytes)
    spec = ALLOWED_FORMATS[magic_format]

    if ext not in spec.allowed_extensions:
        raise MediaValidationError("File extension does not match the actual image format.")
    if declared_content_type and declared_content_type not in spec.allowed_content_types:
        raise MediaValidationError("Declared media type does not match the actual image format.")

    _validate_container_structure(magic_format, raw_bytes)

    if ImageFile.LOAD_TRUNCATED_IMAGES:
        raise MediaValidationError("Strict truncated image rejection is required.")

    try:
        # Pass 1: header inspection, format/dimension validation, and structural verify().
        # _check_dimensions() enforces <= 4096px and <= 16 MP immediately after header open
        # without mutating process-global warnings.filters (AUD-LOW-02).
        with Image.open(io.BytesIO(raw_bytes)) as img_probe:
            detected_format = (img_probe.format or "").upper()
            if detected_format != spec.pillow_format:
                raise MediaValidationError("Image content does not match an allowed format.")
            if getattr(img_probe, "is_animated", False) or getattr(img_probe, "n_frames", 1) > 1:
                raise MediaValidationError("Animated images are not supported.")
            _check_dimensions(*img_probe.size)
            img_probe.verify()

        # Pass 2: full pixel decode, safe orientation transpose, metadata strip, and re-encode.
        with Image.open(io.BytesIO(raw_bytes)) as img:
            if (img.format or "").upper() != spec.pillow_format:
                raise MediaValidationError("Image content does not match an allowed format.")
            _check_dimensions(*img.size)
            img.load()

            exif_data = img.getexif()
            orientation = exif_data.get(274) if exif_data else None
            working = img
            if isinstance(orientation, int) and orientation in {2, 3, 4, 5, 6, 7, 8}:
                working = ImageOps.exif_transpose(img)
                _check_dimensions(*working.size)

            has_alpha = (
                "A" in working.mode
                or (working.mode in {"P", "L"} and "transparency" in working.info)
            )
            if spec.pillow_format == "JPEG":
                converted = working.convert("RGB")
            else:
                converted = working.convert("RGBA" if has_alpha else "RGB")

            # Reconstruct image purely from raw pixel buffer so EXIF, XMP,
            # ICC profiles, comments, and PNG text chunks are completely stripped.
            clean_image = Image.frombytes(converted.mode, converted.size, converted.tobytes())
            width, height = clean_image.size
            _check_dimensions(width, height)

            output = io.BytesIO()
            if spec.pillow_format == "JPEG":
                clean_image.save(output, format="JPEG", quality=88, optimize=True)
            elif spec.pillow_format == "PNG":
                clean_image.save(output, format="PNG", optimize=True)
            else:
                clean_image.save(output, format="WEBP", quality=85, method=4)

            clean_bytes = output.getvalue()
    except MediaUploadError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise MediaValidationError("Image dimensions exceed the maximum allowed limit.") from exc
    except _PILLOW_DECODE_ERRORS as exc:
        raise MediaValidationError("Uploaded file is not a valid or readable image.") from exc

    if not clean_bytes:
        raise MediaValidationError("Image processing produced an empty result.")
    if len(clean_bytes) > max_bytes:
        raise MediaTooLargeError("Processed image exceeds the 2 MB size limit.")

    # Verify the re-encoded image itself decodes cleanly and retains no EXIF tags.
    try:
        with Image.open(io.BytesIO(clean_bytes)) as verified:
            if (verified.format or "").upper() != spec.pillow_format:
                raise MediaValidationError("Re-encoded image format verification failed.")
            if verified.size != (width, height):
                raise MediaValidationError("Re-encoded image dimensions verification failed.")
            verified.load()
            if len(verified.getexif()) != 0:
                raise MediaValidationError("Image metadata stripping verification failed.")
    except MediaUploadError:
        raise
    except Exception as exc:
        raise MediaValidationError("Processed image failed verification.") from exc

    return ProcessedImage(content=clean_bytes, spec=spec, width=width, height=height)


def _normalize_safe_media_url(raw_url: str) -> str:
    if not isinstance(raw_url, str) or not raw_url.strip():
        raise MediaStorageError("Storage backend returned an empty media URL.")

    normalized = raw_url.strip()
    media_root_str = str(getattr(settings, "MEDIA_ROOT", ""))
    if media_root_str and media_root_str in normalized:
        raise MediaStorageError("Storage backend returned an unsafe filesystem path.")
    if "\\" in normalized or ".." in normalized:
        raise MediaStorageError("Storage backend returned an unsafe media URL.")

    configured_media_url = str(getattr(settings, "MEDIA_URL", "/media/"))
    if configured_media_url.startswith("/"):
        if not normalized.startswith(configured_media_url):
            raise MediaStorageError("Storage backend returned an unexpected media URL prefix.")
        if "://" in normalized or normalized.startswith("//"):
            raise MediaStorageError("Storage backend returned an unexpected absolute URL.")
    return normalized


def store_processed_image(processed: ProcessedImage) -> StoredMediaResult:
    """Persist sanitized image bytes via Django default_storage with UUID naming and orphan cleanup."""

    today = timezone.localdate()
    generated_filename = f"{uuid.uuid4().hex}.{processed.spec.extension}"
    relative_path = f"uploads/{today.year:04d}/{today.month:02d}/{generated_filename}"

    stored_name: str | None = None
    try:
        stored_name = default_storage.save(relative_path, ContentFile(processed.content))
        normalized_storage_path = stored_name.replace("\\", "/")
        media_url = _normalize_safe_media_url(default_storage.url(stored_name))
        safe_basename = PurePosixPath(normalized_storage_path).name
    except Exception as exc:
        if stored_name:
            try:
                default_storage.delete(stored_name)
            except Exception:
                logger.exception("Failed to delete orphaned media file after storage error.")
        logger.exception("Media storage persistence failed.")
        raise MediaStorageError("Could not store uploaded image.") from exc

    return StoredMediaResult(
        url=media_url,
        filename=safe_basename,
        storage_path=normalized_storage_path,
        format=processed.spec.canonical_format,
        content_type=processed.spec.content_type,
        width=processed.width,
        height=processed.height,
        size_bytes=len(processed.content),
    )


def process_and_store_uploaded_image(uploaded_file) -> StoredMediaResult:
    """Validate, sanitize, re-encode, and persist an uploaded image."""

    processed = validate_and_reencode_image(uploaded_file)
    return store_processed_image(processed)
