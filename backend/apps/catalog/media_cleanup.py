"""Quarantine-first abandoned-media cleanup engine (PR06 / D10).

Safety invariants:
- Scans ONLY regular non-symlink files inside ``MEDIA_ROOT/uploads/``.
- Collects database references across ALL FIVE catalog image locations:
  1. ``MenuItem.image``
  2. ``EventSchedule.image`` (including retired revisions and hidden/draft series)
  3. ``EventOccurrenceException.overrides["image"]``
  4. ``GalleryCollection.image``
  5. ``GalleryItem.image``
- Enforces at least 72 hours unused before quarantine AND at least 72 hours in
  quarantine before permanent deletion (144 hours minimum total).
- Quarantine storage MUST be explicitly configured strictly outside ``MEDIA_ROOT``
  (never silently falls back to ``MEDIA_ROOT/.quarantine``).
- Dry-run is the default for both quarantine and permanent purge; mutation
  requires explicit ``apply=True``.
- Permanent deletion is a separate explicit operation that repeats the complete
  five-location database reference check before unlinking any quarantined file.
"""

from __future__ import annotations

from contextlib import contextmanager
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone as dt_timezone
import errno
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
from urllib.parse import urlsplit
import uuid

try:
    import fcntl
except ImportError:  # pragma: no cover - Windows local test environment
    fcntl = None  # type: ignore[assignment]

from django.conf import settings
from django.db import DatabaseError

from .models import (
    EventOccurrenceException,
    EventSchedule,
    GalleryCollection,
    GalleryItem,
    MenuItem,
)

MIN_UNUSED_HOURS = 72
MIN_QUARANTINE_HOURS = 72
DEFAULT_MAX_FILES = 100
UPLOADS_SUBDIR = "uploads"
MANIFEST_FILENAME = "manifest.json"
MANIFEST_VERSION = 1


class MediaCleanupError(Exception):
    """Base error for abandoned-media cleanup failures."""


class MediaCleanupConfigError(MediaCleanupError):
    """Raised when cleanup configuration, retention, or quarantine path is invalid."""


class MediaCleanupSafetyError(MediaCleanupError):
    """Raised when path confinement, symlink, permission, or circuit-breaker checks fail."""


class MediaCleanupDatabaseError(MediaCleanupError):
    """Raised when database reference collection fails; aborts without filesystem mutations."""


@dataclass(frozen=True)
class ReferenceSnapshot:
    referenced_paths: frozenset[str]
    counts_by_source: dict[str, int]
    ignored_non_upload_refs: int
    malformed_refs: tuple[str, ...]


@dataclass(frozen=True)
class AbandonedFileCandidate:
    relative_path: str
    media_url: str
    size_bytes: int
    mtime_utc: str
    age_hours: float


@dataclass(frozen=True)
class QuarantineEntry:
    relative_path: str
    media_url: str
    quarantined_relpath: str
    size_bytes: int
    sha256: str
    original_mtime_utc: str
    quarantined_at_utc: str


@dataclass
class CleanupAuditReport:
    action: str
    apply: bool
    executed_at_utc: str
    media_root: str
    quarantine_root: str | None
    min_age_hours: int | None = None
    quarantine_age_hours: int | None = None
    max_files: int = DEFAULT_MAX_FILES
    db_reference_counts: dict[str, int] = field(default_factory=dict)
    total_unique_db_references: int = 0
    scanned_files: int = 0
    referenced_files: int = 0
    grace_protected_files: int = 0
    eligible_count: int = 0
    eligible_bytes: int = 0
    moved_count: int = 0
    moved_bytes: int = 0
    deleted_count: int = 0
    deleted_bytes: int = 0
    skipped_referenced: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    batch_id: str | None = None
    manifest_path: str | None = None
    candidates: list[dict] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def _utc_now(now: datetime | None = None) -> datetime:
    if now is None:
        return datetime.now(dt_timezone.utc)
    if now.tzinfo is None:
        return now.replace(tzinfo=dt_timezone.utc)
    return now.astimezone(dt_timezone.utc)


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _normalize_db_media_reference(raw_value: str | None, media_url_prefix: str) -> tuple[str | None, bool]:
    """Normalize a DB image string into a canonical ``uploads/...`` POSIX path.

    Returns ``(normalized_path, is_malformed)`` where ``normalized_path`` is
    ``None`` for non-upload static paths (e.g. ``/assets/...`` or empty strings).
    """

    if not isinstance(raw_value, str):
        return None, False
    cleaned = raw_value.strip()
    if not cleaned:
        return None, False

    parsed = urlsplit(cleaned)
    path_part = parsed.path or cleaned
    if "\\" in path_part or "\x00" in path_part:
        return None, True

    normalized_prefix = "/" + media_url_prefix.strip("/") + "/"
    candidate = path_part
    if candidate.startswith(normalized_prefix):
        candidate = candidate[len(normalized_prefix) :]
    elif candidate.startswith(media_url_prefix.lstrip("/")):
        candidate = candidate[len(media_url_prefix.lstrip("/")) :]
    else:
        return None, False

    candidate = candidate.lstrip("/")
    if not candidate:
        return None, True

    parts = PurePosixPath(candidate).parts
    if not parts or parts[0] != UPLOADS_SUBDIR or any(part in {"", ".", ".."} for part in parts):
        return None, True
    return PurePosixPath(*parts).as_posix(), False


def collect_referenced_upload_paths(media_url: str | None = None) -> ReferenceSnapshot:
    """Collect every ``uploads/...`` path referenced across all five catalog models."""

    effective_media_url = str(media_url or getattr(settings, "MEDIA_URL", "/media/"))
    referenced: set[str] = set()
    counts: dict[str, int] = {
        "MenuItem.image": 0,
        "EventSchedule.image": 0,
        "EventOccurrenceException.overrides.image": 0,
        "GalleryCollection.image": 0,
        "GalleryItem.image": 0,
    }
    ignored_non_upload = 0
    malformed: list[str] = []

    def _record(source: str, raw_value: str | None) -> None:
        nonlocal ignored_non_upload
        normalized, is_malformed = _normalize_db_media_reference(raw_value, effective_media_url)
        if is_malformed:
            malformed.append(f"{source}:{raw_value!r}")
            return
        if normalized is None:
            if isinstance(raw_value, str) and raw_value.strip():
                ignored_non_upload += 1
            return
        referenced.add(normalized)
        counts[source] += 1

    try:
        for raw in MenuItem.objects.exclude(image="").values_list("image", flat=True).iterator():
            _record("MenuItem.image", raw)

        # Include ALL schedule rows (active, retired revisions, hidden and draft series).
        for raw in EventSchedule.objects.exclude(image="").values_list("image", flat=True).iterator():
            _record("EventSchedule.image", raw)

        for overrides in EventOccurrenceException.objects.values_list("overrides", flat=True).iterator():
            if isinstance(overrides, dict):
                override_img = overrides.get("image")
                if isinstance(override_img, str) and override_img.strip():
                    _record("EventOccurrenceException.overrides.image", override_img)

        for raw in GalleryCollection.objects.exclude(image="").values_list("image", flat=True).iterator():
            _record("GalleryCollection.image", raw)

        for raw in GalleryItem.objects.exclude(image="").values_list("image", flat=True).iterator():
            _record("GalleryItem.image", raw)
    except DatabaseError as exc:
        raise MediaCleanupDatabaseError("Database reference check failed; aborting without modifying files.") from exc
    except Exception as exc:
        raise MediaCleanupDatabaseError(
            "Unexpected error while collecting database media references; aborting without modifying files."
        ) from exc

    return ReferenceSnapshot(
        referenced_paths=frozenset(referenced),
        counts_by_source=counts,
        ignored_non_upload_refs=ignored_non_upload,
        malformed_refs=tuple(malformed),
    )


def _paths_overlap(path_a: Path, path_b: Path) -> bool:
    return path_a == path_b or path_a.is_relative_to(path_b) or path_b.is_relative_to(path_a)


def _check_directory_writable(path: Path) -> bool:
    if path.exists():
        return path.is_dir() and not path.is_symlink() and os.access(path, os.R_OK | os.W_OK | os.X_OK)
    parent = path.parent
    while not parent.exists() and parent != parent.parent:
        parent = parent.parent
    return parent.exists() and parent.is_dir() and not parent.is_symlink() and os.access(parent, os.W_OK | os.X_OK)


def validate_media_root(media_root_override: Path | str | None = None) -> Path:
    """Validate and return the resolved ``MEDIA_ROOT`` directory safely."""

    raw = media_root_override if media_root_override is not None else getattr(settings, "MEDIA_ROOT", None)
    if raw is None or not str(raw).strip():
        raise MediaCleanupConfigError("MEDIA_ROOT is not configured.")
    candidate = Path(str(raw).strip())
    if not candidate.is_absolute():
        raise MediaCleanupConfigError("MEDIA_ROOT must be an absolute path.")
    if candidate.is_symlink():
        raise MediaCleanupSafetyError("MEDIA_ROOT cannot be a symlink.")
    if candidate.exists() and not candidate.is_dir():
        raise MediaCleanupSafetyError("MEDIA_ROOT must be a directory.")

    resolved = candidate.resolve(strict=False)
    uploads_dir = resolved / UPLOADS_SUBDIR
    if uploads_dir.is_symlink():
        raise MediaCleanupSafetyError("MEDIA_ROOT/uploads cannot be a symlink.")
    if uploads_dir.exists() and not uploads_dir.is_dir():
        raise MediaCleanupSafetyError("MEDIA_ROOT/uploads must be a directory.")
    return resolved


def validate_quarantine_root(
    quarantine_dir: Path | str | None,
    *,
    media_root: Path,
    must_exist: bool = False,
) -> Path:
    """Validate that quarantine storage is explicitly configured and strictly outside MEDIA_ROOT."""

    raw = quarantine_dir if quarantine_dir is not None else getattr(settings, "MEDIA_QUARANTINE_ROOT", None)
    if raw is None or not str(raw).strip():
        raise MediaCleanupConfigError(
            "Quarantine directory must be explicitly configured outside MEDIA_ROOT via "
            "--quarantine-dir or DJANGO_MEDIA_QUARANTINE_ROOT."
        )

    candidate = Path(str(raw).strip())
    if not candidate.is_absolute():
        raise MediaCleanupConfigError("Quarantine directory must be an absolute path outside MEDIA_ROOT.")
    if candidate.is_symlink():
        raise MediaCleanupSafetyError("Quarantine directory must not be a symlink.")

    resolved = candidate.resolve(strict=False)
    media_resolved = media_root.resolve(strict=False)

    if _paths_overlap(resolved, media_resolved):
        raise MediaCleanupSafetyError(
            "Quarantine directory must be strictly outside MEDIA_ROOT and must not contain MEDIA_ROOT."
        )

    base_dir = getattr(settings, "BASE_DIR", None)
    if base_dir is not None:
        base_resolved = Path(base_dir).resolve(strict=False)
        if _paths_overlap(resolved, base_resolved):
            raise MediaCleanupSafetyError(
                "Quarantine directory must not overlap BASE_DIR."
            )

    static_root = getattr(settings, "STATIC_ROOT", None)
    if static_root is not None and str(static_root).strip():
        static_resolved = Path(static_root).resolve(strict=False)
        if _paths_overlap(resolved, static_resolved):
            raise MediaCleanupSafetyError(
                "Quarantine directory must not overlap STATIC_ROOT."
            )

    if resolved.exists():
        if resolved.is_symlink() or not resolved.is_dir():
            raise MediaCleanupSafetyError("Quarantine path must be an existing non-symlink directory.")
    elif must_exist:
        raise MediaCleanupConfigError(f"Quarantine directory does not exist: {resolved}")

    if not _check_directory_writable(resolved):
        raise MediaCleanupSafetyError(f"Quarantine directory is not writable: {resolved}")

    return resolved


def _is_relative_upload_posix(path_str: str) -> bool:
    if not isinstance(path_str, str) or not path_str or "\\" in path_str or "\x00" in path_str:
        return False
    parts = PurePosixPath(path_str).parts
    return bool(parts) and parts[0] == UPLOADS_SUBDIR and all(p not in {"", ".", ".."} for p in parts)


def _scan_abandoned_uploads(
    *,
    media_root: Path,
    referenced_paths: frozenset[str],
    min_age_hours: int,
    now: datetime,
    media_url: str,
) -> tuple[list[AbandonedFileCandidate], int, int, int, list[str]]:
    uploads_root = media_root / UPLOADS_SUBDIR
    warnings: list[str] = []
    candidates: list[AbandonedFileCandidate] = []
    scanned = 0
    referenced_count = 0
    grace_protected = 0

    if not uploads_root.exists():
        return candidates, scanned, referenced_count, grace_protected, warnings

    uploads_resolved = uploads_root.resolve(strict=True)
    url_prefix = "/" + media_url.strip("/") + "/"

    for dirpath, dirnames, filenames in os.walk(uploads_resolved, followlinks=False):
        current_dir = Path(dirpath)
        safe_subdirs: list[str] = []
        for dirname in sorted(dirnames):
            sub_path = current_dir / dirname
            if sub_path.is_symlink():
                warnings.append(f"Skipped symlinked directory inside uploads: {sub_path.name}")
                continue
            resolved_sub = sub_path.resolve(strict=False)
            if not resolved_sub.is_relative_to(uploads_resolved):
                warnings.append(f"Skipped directory escaping uploads root: {sub_path.name}")
                continue
            safe_subdirs.append(dirname)
        dirnames[:] = safe_subdirs

        for filename in sorted(filenames):
            file_path = current_dir / filename
            try:
                st = os.lstat(file_path)
            except OSError as exc:
                raise MediaCleanupSafetyError(f"Unable to inspect upload file {file_path}: {exc}") from exc

            if stat.S_ISLNK(st.st_mode):
                warnings.append(f"Skipped symlinked file inside uploads: {file_path.name}")
                continue
            if not stat.S_ISREG(st.st_mode):
                warnings.append(f"Skipped non-regular file inside uploads: {file_path.name}")
                continue

            resolved_file = file_path.resolve(strict=False)
            if not resolved_file.is_relative_to(uploads_resolved):
                raise MediaCleanupSafetyError(f"Upload file escapes uploads root: {file_path}")

            rel_from_media = resolved_file.relative_to(media_root).as_posix()
            if not _is_relative_upload_posix(rel_from_media):
                raise MediaCleanupSafetyError(f"Unexpected upload relative path: {rel_from_media}")

            scanned += 1
            if rel_from_media in referenced_paths:
                referenced_count += 1
                continue

            mtime_utc = datetime.fromtimestamp(st.st_mtime, tz=dt_timezone.utc)
            age_hours = (now - mtime_utc).total_seconds() / 3600.0
            if age_hours < min_age_hours:
                grace_protected += 1
                continue

            candidates.append(
                AbandonedFileCandidate(
                    relative_path=rel_from_media,
                    media_url=f"{url_prefix}{rel_from_media}",
                    size_bytes=st.st_size,
                    mtime_utc=mtime_utc.isoformat(),
                    age_hours=round(age_hours, 2),
                )
            )

    return candidates, scanned, referenced_count, grace_protected, warnings


def _move_file_verified(src: Path, dst: Path) -> str:
    """Move a regular file safely across same or distinct filesystems with SHA-256 verification."""

    src_hash = _sha256_file(src)
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp_dst = dst.parent / f".{dst.name}.{uuid.uuid4().hex}.tmp"
    try:
        shutil.copy2(src, tmp_dst)
        copied_hash = _sha256_file(tmp_dst)
        if copied_hash != src_hash:
            raise MediaCleanupSafetyError(f"Checksum mismatch while quarantining {src.name}.")
        os.replace(tmp_dst, dst)
    except Exception:
        if tmp_dst.exists():
            try:
                tmp_dst.unlink()
            except OSError:
                pass
        raise
    src.unlink()
    return src_hash


def _prune_empty_dirs(root: Path) -> None:
    if not root.exists():
        return
    for dirpath, dirnames, filenames in os.walk(root, topdown=False, followlinks=False):
        current = Path(dirpath)
        if current == root or current.is_symlink():
            continue
        try:
            if not any(current.iterdir()):
                current.rmdir()
        except OSError:
            pass


def _resolve_safe_maintenance_lock_path(raw_lock: Path | str) -> Path:
    """Validate maintenance lock path with R1 Ubuntu /var/lock -> /run/lock compatibility.

    Permits ONLY the canonical Ubuntu system symlink `/var/lock` -> `/run/lock`
    (or `<sandbox>/var/lock` -> `<sandbox>/run/lock` when DJANGO_MAINTENANCE_LOCK_SANDBOX_ROOT
    is set for isolated tests), and rejects every other symlink component.
    """

    lock_str = os.fspath(raw_lock).strip()
    if not lock_str:
        raise MediaCleanupConfigError("Maintenance lock path cannot be empty.")

    lock_path = Path(lock_str)
    if not lock_path.is_absolute():
        raise MediaCleanupConfigError(f"Maintenance lock path must be absolute: {lock_str}")
    if ".." in lock_path.parts:
        raise MediaCleanupSafetyError(f"Maintenance lock path must not contain '..': {lock_str}")

    sandbox_root = os.environ.get("DJANGO_MAINTENANCE_LOCK_SANDBOX_ROOT", "").strip()
    normalized = lock_path
    if os.name != "nt":
        if sandbox_root:
            sb_var_lock = Path(sandbox_root) / "var" / "lock"
            sb_run_lock = Path(sandbox_root) / "run" / "lock"
            if lock_path == sb_var_lock or sb_var_lock in lock_path.parents:
                if sb_var_lock.is_symlink():
                    if sb_var_lock.resolve(strict=True) != sb_run_lock.resolve(strict=False):
                        raise MediaCleanupSafetyError(
                            f"Refusing unexpected sandbox /var/lock symlink target: {sb_var_lock}"
                        )
                    normalized = sb_run_lock / lock_path.relative_to(sb_var_lock)
        else:
            sys_var_lock = Path("/var/lock")
            sys_run_lock = Path("/run/lock")
            if lock_path == sys_var_lock or sys_var_lock in lock_path.parents:
                if sys_var_lock.is_symlink():
                    if sys_var_lock.resolve(strict=True) != sys_run_lock:
                        raise MediaCleanupSafetyError(
                            f"Refusing unexpected /var/lock symlink target: {sys_var_lock}"
                        )
                    normalized = sys_run_lock / lock_path.relative_to(sys_var_lock)

    # Walk every component of the normalized path and reject ANY symlink.
    current = Path(normalized.anchor)
    for part in normalized.parts[1:]:
        current = current / part
        if current.is_symlink():
            raise MediaCleanupSafetyError(f"Refusing symlink component in maintenance lock path: {current}")
    return normalized


@contextmanager
def _maintenance_lock_context(*, apply: bool, lock_file: Path | str | None = None):
    """Acquire shared exclusive POSIX flock(2) on the pre-provisioned maintenance lock during apply=True."""

    if not apply:
        yield
        return

    raw_lock = (
        lock_file
        or getattr(settings, "MAINTENANCE_LOCK_FILE", None)
        or os.environ.get("DJANGO_MAINTENANCE_LOCK_FILE")
    )
    if not raw_lock:
        yield
        return

    lock_path = _resolve_safe_maintenance_lock_path(raw_lock)

    if fcntl is None:  # pragma: no cover - Windows local environment
        if not lock_path.is_file():
            raise MediaCleanupSafetyError(f"Pre-provisioned maintenance lock file missing: {lock_path}")
        yield
        return

    lock_dir = lock_path.parent
    try:
        dir_st = os.stat(str(lock_dir), follow_symlinks=False)
    except OSError as exc:
        raise MediaCleanupSafetyError(f"Maintenance lock directory missing or unreadable: {lock_dir}") from exc
    if not stat.S_ISDIR(dir_st.st_mode):
        raise MediaCleanupSafetyError(f"Maintenance lock parent is not a directory: {lock_dir}")
    dir_mode = stat.S_IMODE(dir_st.st_mode)
    if dir_mode != 0o750:
        raise MediaCleanupSafetyError(
            f"Maintenance lock directory '{lock_dir}' must have mode 0750 (found {oct(dir_mode)})"
        )

    # R1: Unconditionally enforce root:sinadia-maint ownership in production (no opt-in env var).
    # Sandbox tests may explicitly configure DJANGO_MAINTENANCE_LOCK_SANDBOX_ROOT + test owner/group.
    import grp
    import pwd

    sandbox_root = os.environ.get("DJANGO_MAINTENANCE_LOCK_SANDBOX_ROOT", "").strip()
    if sandbox_root:
        expected_owner = os.environ.get("DJANGO_TEST_LOCK_OWNER", "").strip() or pwd.getpwuid(os.getuid()).pw_name
        expected_group = os.environ.get("DJANGO_TEST_LOCK_GROUP", "").strip() or grp.getgrgid(os.getgid()).gr_name
    else:
        expected_owner = "root"
        expected_group = os.environ.get("SINADIA_MAINT_GROUP", "sinadia-maint").strip() or "sinadia-maint"

    try:
        dir_owner_name = pwd.getpwuid(dir_st.st_uid).pw_name
        dir_group_name = grp.getgrgid(dir_st.st_gid).gr_name
    except KeyError as exc:
        raise MediaCleanupSafetyError(f"Unable to resolve maintenance lock directory ownership: {exc}") from exc
    if dir_group_name == "www-data":
        raise MediaCleanupSafetyError("Maintenance lock directory must never belong to group www-data")
    if dir_owner_name != expected_owner or dir_group_name != expected_group:
        raise MediaCleanupSafetyError(
            f"Maintenance lock directory '{lock_dir}' ownership must be {expected_owner}:{expected_group} "
            f"(found {dir_owner_name}:{dir_group_name})"
        )

    open_flags = os.O_RDWR | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(str(lock_path), open_flags)
    except OSError as exc:
        raise MediaCleanupSafetyError(
            f"Unable to open pre-provisioned maintenance lock file '{lock_path}': {exc}"
        ) from exc

    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise MediaCleanupSafetyError(f"Maintenance lock path is not a regular file: {lock_path}")
        if st.st_nlink != 1:
            raise MediaCleanupSafetyError(
                f"Refusing hard-linked maintenance lock file '{lock_path}' (nlink={st.st_nlink})"
            )
        file_mode = stat.S_IMODE(st.st_mode)
        if file_mode != 0o660:
            raise MediaCleanupSafetyError(
                f"Maintenance lock file '{lock_path}' must have mode 0660 (found {oct(file_mode)})"
            )
        try:
            file_owner_name = pwd.getpwuid(st.st_uid).pw_name
            file_group_name = grp.getgrgid(st.st_gid).gr_name
        except KeyError as exc:
            raise MediaCleanupSafetyError(f"Unable to resolve maintenance lock file ownership: {exc}") from exc
        if file_group_name == "www-data":
            raise MediaCleanupSafetyError("Maintenance lock file must never belong to group www-data")
        if file_owner_name != expected_owner or file_group_name != expected_group:
            raise MediaCleanupSafetyError(
                f"Maintenance lock file '{lock_path}' ownership must be {expected_owner}:{expected_group} "
                f"(found {file_owner_name}:{file_group_name})"
            )
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            if exc.errno in (errno.EACCES, errno.EAGAIN, errno.EWOULDBLOCK):
                raise MediaCleanupSafetyError(
                    f"Maintenance lock is currently held by another operation: {lock_path}"
                ) from exc
            raise MediaCleanupSafetyError(
                f"Failed to acquire maintenance lock '{lock_path}': {exc}"
            ) from exc
        # Post-lock inode verification: detect any unlink/replacement race before yielding.
        try:
            path_st = os.stat(str(lock_path), follow_symlinks=False)
        except OSError as exc:
            raise MediaCleanupSafetyError(
                f"Maintenance lock path disappeared after lock acquisition: {lock_path}"
            ) from exc
        if (path_st.st_dev, path_st.st_ino) != (st.st_dev, st.st_ino):
            raise MediaCleanupSafetyError(
                f"Maintenance lock inode was replaced during acquisition: {lock_path}"
            )
        try:
            yield
        finally:
            try:
                fcntl.flock(fd, fcntl.LOCK_UN)
            except OSError:
                pass
    finally:
        os.close(fd)


def run_quarantine_cleanup(
    *,
    apply: bool = False,
    require_quarantine: bool = False,
    quarantine_dir: Path | str | None = None,
    min_age_hours: int = MIN_UNUSED_HOURS,
    max_files: int = DEFAULT_MAX_FILES,
    allow_large_batch: bool = False,
    media_root: Path | str | None = None,
    media_url: str | None = None,
    now: datetime | None = None,
    maintenance_lock_file: Path | str | None = None,
) -> CleanupAuditReport:
    """Scan abandoned uploads and optionally move verified >=72h files into external quarantine."""

    with _maintenance_lock_context(apply=apply, lock_file=maintenance_lock_file):
        return _run_quarantine_cleanup_locked(
            apply=apply,
            require_quarantine=require_quarantine,
            quarantine_dir=quarantine_dir,
            min_age_hours=min_age_hours,
            max_files=max_files,
            allow_large_batch=allow_large_batch,
            media_root=media_root,
            media_url=media_url,
            now=now,
        )


def _run_quarantine_cleanup_locked(
    *,
    apply: bool = False,
    require_quarantine: bool = False,
    quarantine_dir: Path | str | None = None,
    min_age_hours: int = MIN_UNUSED_HOURS,
    max_files: int = DEFAULT_MAX_FILES,
    allow_large_batch: bool = False,
    media_root: Path | str | None = None,
    media_url: str | None = None,
    now: datetime | None = None,
) -> CleanupAuditReport:

    if min_age_hours < MIN_UNUSED_HOURS:
        raise MediaCleanupConfigError(
            f"Minimum unused grace period is {MIN_UNUSED_HOURS} hours; received {min_age_hours}."
        )
    if max_files < 1:
        raise MediaCleanupConfigError("max_files must be at least 1.")

    resolved_media_root = validate_media_root(media_root)
    effective_media_url = str(media_url or getattr(settings, "MEDIA_URL", "/media/"))
    resolved_quarantine: Path | None = None
    if (
        apply
        or require_quarantine
        or quarantine_dir is not None
        or getattr(settings, "MEDIA_QUARANTINE_ROOT", None) is not None
    ):
        resolved_quarantine = validate_quarantine_root(
            quarantine_dir,
            media_root=resolved_media_root,
            must_exist=False,
        )

    now_utc = _utc_now(now)
    refs = collect_referenced_upload_paths(effective_media_url)
    candidates, scanned, referenced_count, grace_protected, warnings = _scan_abandoned_uploads(
        media_root=resolved_media_root,
        referenced_paths=refs.referenced_paths,
        min_age_hours=min_age_hours,
        now=now_utc,
        media_url=effective_media_url,
    )
    if refs.malformed_refs:
        warnings.append(f"Encountered {len(refs.malformed_refs)} malformed database media reference(s).")

    report = CleanupAuditReport(
        action="quarantine",
        apply=apply,
        executed_at_utc=now_utc.isoformat(),
        media_root=str(resolved_media_root),
        quarantine_root=str(resolved_quarantine) if resolved_quarantine is not None else None,
        min_age_hours=min_age_hours,
        max_files=max_files,
        db_reference_counts=dict(refs.counts_by_source),
        total_unique_db_references=len(refs.referenced_paths),
        scanned_files=scanned,
        referenced_files=referenced_count,
        grace_protected_files=grace_protected,
        eligible_count=len(candidates),
        eligible_bytes=sum(item.size_bytes for item in candidates),
        warnings=list(warnings),
        candidates=[asdict(item) for item in candidates],
    )

    if len(candidates) > max_files and not allow_large_batch:
        msg = (
            f"Circuit breaker: {len(candidates)} eligible file(s) exceed --max-files={max_files}. "
            "No files were moved. Inspect the dry-run report or pass --allow-large-batch explicitly."
        )
        if apply:
            raise MediaCleanupSafetyError(msg)
        report.warnings.append(msg)

    if not apply or not candidates:
        return report

    if resolved_quarantine is None:
        raise MediaCleanupConfigError(
            "Quarantine directory must be explicitly configured outside MEDIA_ROOT."
        )

    # Re-check database references immediately before moving any files.
    fresh_refs = collect_referenced_upload_paths(effective_media_url)
    resolved_quarantine.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(resolved_quarantine, 0o700)
    except OSError:
        pass

    batch_id = f"{now_utc.strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:8]}"
    batch_dir = resolved_quarantine / batch_id
    batch_dir.mkdir(parents=True, exist_ok=False)

    manifest_entries: list[QuarantineEntry] = []
    uploads_resolved = (resolved_media_root / UPLOADS_SUBDIR).resolve(strict=True)

    for candidate in candidates:
        if candidate.relative_path in fresh_refs.referenced_paths:
            report.skipped_referenced.append(candidate.relative_path)
            report.warnings.append(
                f"Skipped {candidate.relative_path}: became referenced in database before move."
            )
            continue

        src = resolved_media_root / PurePosixPath(candidate.relative_path)
        st = os.lstat(src)
        if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
            raise MediaCleanupSafetyError(f"Refusing to quarantine non-regular or symlink file: {src}")
        if not src.resolve(strict=True).is_relative_to(uploads_resolved):
            raise MediaCleanupSafetyError(f"Source file escapes uploads directory: {src}")

        mtime_utc = datetime.fromtimestamp(st.st_mtime, tz=dt_timezone.utc)
        if (now_utc - mtime_utc).total_seconds() / 3600.0 < min_age_hours:
            report.warnings.append(
                f"Skipped {candidate.relative_path}: file mtime changed within grace window."
            )
            continue

        dst = batch_dir / PurePosixPath(candidate.relative_path)
        if not dst.resolve(strict=False).is_relative_to(batch_dir.resolve(strict=True)):
            raise MediaCleanupSafetyError(f"Quarantine destination escapes batch directory: {dst}")

        file_hash = _move_file_verified(src, dst)
        manifest_entries.append(
            QuarantineEntry(
                relative_path=candidate.relative_path,
                media_url=candidate.media_url,
                quarantined_relpath=candidate.relative_path,
                size_bytes=st.st_size,
                sha256=file_hash,
                original_mtime_utc=mtime_utc.isoformat(),
                quarantined_at_utc=now_utc.isoformat(),
            )
        )
        report.moved_count += 1
        report.moved_bytes += st.st_size

    if not manifest_entries:
        try:
            batch_dir.rmdir()
        except OSError:
            pass
        return report

    manifest_payload = {
        "version": MANIFEST_VERSION,
        "batch_id": batch_id,
        "created_at_utc": now_utc.isoformat(),
        "media_root": str(resolved_media_root),
        "entries": [asdict(entry) for entry in manifest_entries],
    }
    manifest_path = batch_dir / MANIFEST_FILENAME
    tmp_manifest = batch_dir / f".{MANIFEST_FILENAME}.tmp"
    tmp_manifest.write_text(json.dumps(manifest_payload, indent=2, sort_keys=True), encoding="utf-8")
    os.replace(tmp_manifest, manifest_path)

    _prune_empty_dirs(uploads_resolved)

    report.batch_id = batch_id
    report.manifest_path = str(manifest_path)
    return report


def run_purge_quarantine(
    *,
    apply: bool = False,
    quarantine_dir: Path | str | None = None,
    quarantine_age_hours: int = MIN_QUARANTINE_HOURS,
    max_files: int = DEFAULT_MAX_FILES,
    allow_large_batch: bool = False,
    media_root: Path | str | None = None,
    media_url: str | None = None,
    now: datetime | None = None,
    maintenance_lock_file: Path | str | None = None,
) -> CleanupAuditReport:
    """Permanently delete quarantined files aged >=72h after a second complete 5-model DB check."""

    with _maintenance_lock_context(apply=apply, lock_file=maintenance_lock_file):
        return _run_purge_quarantine_locked(
            apply=apply,
            quarantine_dir=quarantine_dir,
            quarantine_age_hours=quarantine_age_hours,
            max_files=max_files,
            allow_large_batch=allow_large_batch,
            media_root=media_root,
            media_url=media_url,
            now=now,
        )


def _run_purge_quarantine_locked(
    *,
    apply: bool = False,
    quarantine_dir: Path | str | None = None,
    quarantine_age_hours: int = MIN_QUARANTINE_HOURS,
    max_files: int = DEFAULT_MAX_FILES,
    allow_large_batch: bool = False,
    media_root: Path | str | None = None,
    media_url: str | None = None,
    now: datetime | None = None,
) -> CleanupAuditReport:

    if quarantine_age_hours < MIN_QUARANTINE_HOURS:
        raise MediaCleanupConfigError(
            f"Minimum quarantine retention is {MIN_QUARANTINE_HOURS} hours; received {quarantine_age_hours}."
        )
    if max_files < 1:
        raise MediaCleanupConfigError("max_files must be at least 1.")

    resolved_media_root = validate_media_root(media_root)
    effective_media_url = str(media_url or getattr(settings, "MEDIA_URL", "/media/"))
    resolved_quarantine = validate_quarantine_root(
        quarantine_dir,
        media_root=resolved_media_root,
        must_exist=True,
    )
    now_utc = _utc_now(now)

    # Mandatory second complete 5-location DB reference check before any permanent deletion.
    refs = collect_referenced_upload_paths(effective_media_url)

    report = CleanupAuditReport(
        action="purge_quarantine",
        apply=apply,
        executed_at_utc=now_utc.isoformat(),
        media_root=str(resolved_media_root),
        quarantine_root=str(resolved_quarantine),
        quarantine_age_hours=quarantine_age_hours,
        max_files=max_files,
        db_reference_counts=dict(refs.counts_by_source),
        total_unique_db_references=len(refs.referenced_paths),
    )

    purge_plan: list[tuple[Path, Path, dict, dict]] = []
    batch_manifests: dict[Path, dict] = {}

    for batch_dir in sorted(resolved_quarantine.iterdir()):
        if batch_dir.is_symlink():
            raise MediaCleanupSafetyError(f"Symlink detected inside quarantine directory: {batch_dir}")
        if not batch_dir.is_dir():
            continue
        batch_resolved = batch_dir.resolve(strict=True)
        if not batch_resolved.is_relative_to(resolved_quarantine):
            raise MediaCleanupSafetyError(f"Quarantine batch escapes quarantine root: {batch_dir}")

        manifest_path = batch_resolved / MANIFEST_FILENAME
        if manifest_path.is_symlink():
            raise MediaCleanupSafetyError(f"Manifest cannot be a symlink: {manifest_path}")
        if not manifest_path.exists():
            report.warnings.append(f"Skipped quarantine folder without manifest: {batch_dir.name}")
            continue

        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise MediaCleanupSafetyError(f"Invalid quarantine manifest {manifest_path}: {exc}") from exc

        entries = manifest.get("entries")
        if not isinstance(entries, list):
            raise MediaCleanupSafetyError(f"Malformed quarantine manifest entries in {manifest_path}.")
        batch_manifests[manifest_path] = manifest

        for entry in entries:
            if not isinstance(entry, dict):
                raise MediaCleanupSafetyError(f"Malformed quarantine entry in {manifest_path}.")
            rel_path = entry.get("relative_path")
            q_rel = entry.get("quarantined_relpath")
            q_time_raw = entry.get("quarantined_at_utc")
            if (
                not _is_relative_upload_posix(str(rel_path or ""))
                or not _is_relative_upload_posix(str(q_rel or ""))
                or not isinstance(q_time_raw, str)
            ):
                raise MediaCleanupSafetyError(f"Unsafe or incomplete manifest entry in {manifest_path}.")

            target = batch_resolved / PurePosixPath(q_rel)
            if target.is_symlink():
                raise MediaCleanupSafetyError(f"Symlink detected in quarantined file target: {target}")
            if not target.exists():
                report.warnings.append(f"Manifest entry already missing on disk: {rel_path}")
                continue
            target_resolved = target.resolve(strict=True)
            if not target_resolved.is_relative_to(batch_resolved):
                raise MediaCleanupSafetyError(f"Quarantined file escapes batch directory: {target}")

            st = os.lstat(target_resolved)
            if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
                raise MediaCleanupSafetyError(f"Quarantined target is not a regular file: {target_resolved}")

            report.scanned_files += 1

            # Mandatory second DB check: refuse to delete if referenced again (e.g., DB restore).
            if rel_path in refs.referenced_paths:
                report.referenced_files += 1
                report.skipped_referenced.append(rel_path)
                report.warnings.append(
                    f"Refused permanent deletion of {rel_path}: path is referenced in the database."
                )
                continue

            try:
                quarantined_at = datetime.fromisoformat(q_time_raw)
            except ValueError as exc:
                raise MediaCleanupSafetyError(f"Invalid quarantined_at_utc in {manifest_path}: {q_time_raw!r}") from exc
            if quarantined_at.tzinfo is None:
                quarantined_at = quarantined_at.replace(tzinfo=dt_timezone.utc)
            quarantined_age = (now_utc - quarantined_at.astimezone(dt_timezone.utc)).total_seconds() / 3600.0
            if quarantined_age < quarantine_age_hours:
                report.grace_protected_files += 1
                continue

            report.eligible_count += 1
            report.eligible_bytes += st.st_size
            report.candidates.append(
                {
                    "batch_id": batch_dir.name,
                    "relative_path": rel_path,
                    "size_bytes": st.st_size,
                    "quarantined_at_utc": quarantined_at.isoformat(),
                    "quarantine_age_hours": round(quarantined_age, 2),
                }
            )
            purge_plan.append((manifest_path, target_resolved, entry, {"size_bytes": st.st_size}))

    if len(purge_plan) > max_files and not allow_large_batch:
        msg = (
            f"Circuit breaker: {len(purge_plan)} quarantined file(s) exceed --max-files={max_files}. "
            "No files were permanently deleted. Inspect the dry-run report or pass --allow-large-batch explicitly."
        )
        if apply:
            raise MediaCleanupSafetyError(msg)
        report.warnings.append(msg)

    if not apply or not purge_plan:
        return report

    deleted_by_manifest: dict[Path, set[str]] = {}
    try:
        for manifest_path, target_resolved, entry, meta in purge_plan:
            rel_path = entry["relative_path"]
            # Fresh complete five-location DB reference check immediately before each unlink
            # (PR06-AUD-MED-01). Any DB error aborts immediately without unlinking this or
            # any subsequent unverified candidate.
            fresh_refs = collect_referenced_upload_paths(effective_media_url)
            if rel_path in fresh_refs.referenced_paths:
                report.referenced_files += 1
                report.skipped_referenced.append(rel_path)
                report.warnings.append(
                    f"Refused permanent deletion of {rel_path}: path became referenced in the database during final pre-delete check."
                )
                continue

            batch_resolved = manifest_path.parent.resolve(strict=True)
            if not target_resolved.is_relative_to(batch_resolved):
                raise MediaCleanupSafetyError(f"Quarantined file escapes batch directory: {target_resolved}")

            st = os.lstat(target_resolved)
            if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
                raise MediaCleanupSafetyError(f"Refusing to delete non-regular or symlink file: {target_resolved}")
            target_resolved.unlink()
            report.deleted_count += 1
            report.deleted_bytes += meta["size_bytes"]
            deleted_by_manifest.setdefault(manifest_path, set()).add(rel_path)
    finally:
        for manifest_path, removed_paths in deleted_by_manifest.items():
            manifest = batch_manifests[manifest_path]
            remaining = [
                entry for entry in manifest["entries"] if entry.get("relative_path") not in removed_paths
            ]
            batch_dir = manifest_path.parent
            _prune_empty_dirs(batch_dir)
            if remaining:
                manifest["entries"] = remaining
                tmp_manifest = batch_dir / f".{MANIFEST_FILENAME}.tmp"
                tmp_manifest.write_text(json.dumps(manifest, indent=2, sort_keys=True), encoding="utf-8")
                os.replace(tmp_manifest, manifest_path)
            else:
                manifest_path.unlink()
                _prune_empty_dirs(batch_dir)
                try:
                    if not any(batch_dir.iterdir()):
                        batch_dir.rmdir()
                except OSError:
                    pass

    return report
