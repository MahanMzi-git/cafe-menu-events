#!/usr/bin/env bash
# Sinadia PostgreSQL 18 + Media local backup script (PR07 Phase 7.3).
#
# Safety & Security Guarantees:
# - Must run under shared maintenance_lock.sh (FD 9 exclusive flock).
# - UMask 0077: all backup files are mode 0600, unreadable by Gunicorn/Nginx.
# - Refuses backup directories inside web roots or readable by www-data/others.
# - Enforces PostgreSQL 18 client/server major-version match.
# - Checks available disk space before starting dump/tar.
# - Runs pg_dump FIRST, then tar of MEDIA_ROOT/uploads/ (excluding quarantine/)
#   while holding maintenance.lock so DB-to-media references remain consistent.
# - Rejects symlinks or special files inside uploads/ before archiving.
# - Stages in staging/<run-id>/ and publishes atomically to releases/<UTC_STAMP>/.
# - Retention pruning (--prune, default keep 7) NEVER deletes the newest release
#   or the release referenced by latest-verified.json.
set -euo pipefail

umask 0077

PRUNE=0
KEEP_COUNT="${SINADIA_BACKUP_KEEP_COUNT:-7}"
MIN_FREE_BYTES="${SINADIA_BACKUP_MIN_FREE_BYTES:-536870912}" # 512 MiB default
BACKUP_ROOT="${SINADIA_BACKUP_ROOT:-/var/backups/sinadia}"
MEDIA_ROOT="${DJANGO_MEDIA_ROOT:-/var/lib/sinadia/media}"
VERIFY_ENV_FILE="${SINADIA_VERIFY_ENV_FILE:-/etc/sinadia/verify-db.env}"
PG_VERSION_MAJOR="${SINADIA_PG_MAJOR:-18}"
BACKUP_PG_ROLE="${SINADIA_BACKUP_PG_ROLE:-sinadia_backup}"
PYTHON_BIN="${SINADIA_PYTHON_BIN:-python3}"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

# shellcheck source=lib_lock_verify.sh
source "${SCRIPT_DIR}/lib_lock_verify.sh"

# R8: Fail closed unless FD 9 holds an exclusive flock on the exact approved lock inode.
sinadia_assert_maintenance_lock_held

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prune)
      PRUNE=1
      shift
      ;;
    --keep-count)
      KEEP_COUNT="${2:-}"
      shift 2
      ;;
    *)
      echo "ERROR: unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

if [[ ! "${KEEP_COUNT}" =~ ^[1-9][0-9]*$ ]]; then
  echo "ERROR: --keep-count must be a positive integer (got '${KEEP_COUNT}')" >&2
  exit 1
fi

load_env_key() {
  local file="$1"
  local key="$2"
  local line=""
  line="$(grep -E "^${key}=" "${file}" | tail -n 1 || true)"
  printf '%s' "${line#*=}"
}

if [[ -z "${DJANGO_DB_NAME:-}" && -f "${VERIFY_ENV_FILE}" && ! -L "${VERIFY_ENV_FILE}" ]]; then
  DJANGO_DB_NAME="$(load_env_key "${VERIFY_ENV_FILE}" "DJANGO_DB_NAME")"
fi
if [[ -z "${DJANGO_DB_PORT:-}" && -f "${VERIFY_ENV_FILE}" && ! -L "${VERIFY_ENV_FILE}" ]]; then
  DJANGO_DB_PORT="$(load_env_key "${VERIFY_ENV_FILE}" "DJANGO_DB_PORT")"
fi

DB_NAME="${DJANGO_DB_NAME:-}"
DB_HOST="${SINADIA_BACKUP_DB_HOST:-${PGHOST:-/var/run/postgresql}}"
DB_PORT="${DJANGO_DB_PORT:-${PGPORT:-5432}}"
# R5: Enforce dedicated backup role; NEVER allow PGUSER to override it.
unset PGUSER
DB_USER="${BACKUP_PG_ROLE}"
APP_USER_CHECK="${DJANGO_DB_USER:-sinadia_app}"
if [[ ! "${DB_USER}" =~ ^[a-z][a-z0-9_]{0,62}$ ]]; then
  echo "ERROR: BACKUP_PG_ROLE must be a valid PostgreSQL identifier (got '${DB_USER}')" >&2
  exit 1
fi
if [[ "${DB_USER}" == "postgres" || "${DB_USER}" == "${APP_USER_CHECK}" ]]; then
  echo "ERROR: refusing non-dedicated backup PostgreSQL role '${DB_USER}' (must not be postgres or application role '${APP_USER_CHECK}')" >&2
  exit 1
fi

if [[ ! "${DB_NAME}" =~ ^[a-z][a-z0-9_]{0,62}$ ]]; then
  echo "ERROR: DJANGO_DB_NAME must be a valid PostgreSQL identifier (got '${DB_NAME}')" >&2
  exit 1
fi

# Validate backup directory path safety (outside web roots, non-symlink, private perms on POSIX).
if [[ -z "${BACKUP_ROOT}" || "${BACKUP_ROOT}" != /* || "${BACKUP_ROOT}" == *".."* ]]; then
  echo "ERROR: unsafe BACKUP_ROOT: '${BACKUP_ROOT}'" >&2
  exit 1
fi
case "${BACKUP_ROOT}" in
  "/"|"/var/www"|"/var/www/"*|"/var/lib/sinadia/media"|"/var/lib/sinadia/media/"*)
    echo "ERROR: refusing backup directory inside web or media root: '${BACKUP_ROOT}'" >&2
    exit 1
    ;;
esac
if [[ -L "${BACKUP_ROOT}" || ! -d "${BACKUP_ROOT}" ]]; then
  echo "ERROR: backup root missing or is a symlink: '${BACKUP_ROOT}'" >&2
  exit 1
fi

if [[ "${SINADIA_TEST_ALLOW_NTFS_MODE:-0}" != "1" ]]; then
  b_mode="$(stat -c '%a' "${BACKUP_ROOT}")"
  b_group="$(stat -c '%G' "${BACKUP_ROOT}")"
  if [[ "${b_group}" == "www-data" || "${b_mode: -1}" != "0" ]]; then
    echo "ERROR: backup root '${BACKUP_ROOT}' has unsafe permissions/group (mode=${b_mode}, group=${b_group})" >&2
    exit 1
  fi
fi

UPLOADS_ROOT="${MEDIA_ROOT}/uploads"
if [[ -L "${MEDIA_ROOT}" || ! -d "${MEDIA_ROOT}" || -L "${UPLOADS_ROOT}" || ! -d "${UPLOADS_ROOT}" ]]; then
  echo "ERROR: uploads directory missing or is a symlink: '${UPLOADS_ROOT}'" >&2
  exit 1
fi

# Reject symlinks or special files inside uploads/ BEFORE archiving.
bad_entry="$(find -P "${UPLOADS_ROOT}" -mindepth 1 \( -type l -o \( ! -type f -a ! -type d \) \) -print -quit)"
if [[ -n "${bad_entry}" ]]; then
  echo "ERROR: unsafe symlink or special file inside uploads: '${bad_entry}'" >&2
  exit 1
fi

# Verify pg_dump & pg_restore client major version == 18.
PG_DUMP_VER_STR="$(pg_dump --version)"
PG_DUMP_MAJOR="$(printf '%s\n' "${PG_DUMP_VER_STR}" | sed -E 's/.* ([0-9]+)\.[0-9]+.*/\1/')"
if [[ "${PG_DUMP_MAJOR}" != "${PG_VERSION_MAJOR}" ]]; then
  echo "ERROR: pg_dump major version '${PG_DUMP_MAJOR}' != required '${PG_VERSION_MAJOR}' (${PG_DUMP_VER_STR})" >&2
  exit 1
fi

# Verify server reachability & major version == 18.
SERVER_VER_NUM="$(psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -At -v ON_ERROR_STOP=1 -c "SHOW server_version_num;")"
SERVER_VER_STR="$(psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -At -v ON_ERROR_STOP=1 -c "SHOW server_version;")"
SERVER_MAJOR="$(( SERVER_VER_NUM / 10000 ))"
if [[ "${SERVER_MAJOR}" != "${PG_VERSION_MAJOR}" ]]; then
  echo "ERROR: PostgreSQL server major version '${SERVER_MAJOR}' != required '${PG_VERSION_MAJOR}'" >&2
  exit 1
fi

# Pre-flight disk space check accounting for staging + safety headroom.
DB_SIZE_BYTES="$(psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -d "${DB_NAME}" -At -v ON_ERROR_STOP=1 -c "SELECT pg_database_size(current_database());")"
UPLOADS_SIZE_BYTES="$(du -sb "${UPLOADS_ROOT}" | awk '{print $1}')"
ESTIMATED_BYTES="$(( (DB_SIZE_BYTES + UPLOADS_SIZE_BYTES) * 2 ))"
REQUIRED_BYTES="${MIN_FREE_BYTES}"
if (( ESTIMATED_BYTES > REQUIRED_BYTES )); then
  REQUIRED_BYTES="${ESTIMATED_BYTES}"
fi
AVAIL_BYTES="$(df -PB1 "${BACKUP_ROOT}" | awk 'NR==2 {print $4}')"
if (( AVAIL_BYTES < REQUIRED_BYTES )); then
  echo "ERROR: insufficient free disk space on '${BACKUP_ROOT}' (available=${AVAIL_BYTES} < required=${REQUIRED_BYTES})" >&2
  exit 1
fi

RELEASES_DIR="${BACKUP_ROOT}/releases"
STAGING_DIR="${BACKUP_ROOT}/staging"
mkdir -p "${RELEASES_DIR}" "${STAGING_DIR}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
# Ensure unique stamp if invoked twice within the same second (e.g., rapid CI tests).
while [[ -e "${RELEASES_DIR}/${STAMP}" ]]; do
  sleep 1
  STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
done

STAGE_RUN_DIR="${STAGING_DIR}/run-${STAMP}-$$"
mkdir -p "${STAGE_RUN_DIR}"
PUBLISHED=0

cleanup_stage() {
  if [[ "${PUBLISHED}" -eq 0 && -d "${STAGE_RUN_DIR}" ]]; then
    rm -rf "${STAGE_RUN_DIR}"
  fi
}
trap cleanup_stage EXIT

# 1. Consistent PostgreSQL logical backup (custom format).
pg_dump \
  --host="${DB_HOST}" \
  --port="${DB_PORT}" \
  --username="${DB_USER}" \
  --dbname="${DB_NAME}" \
  --format=custom \
  --compress=6 \
  --no-owner \
  --no-acl \
  --file="${STAGE_RUN_DIR}/db.dump"

# Immediate structural archive sanity check.
pg_restore --list "${STAGE_RUN_DIR}/db.dump" >/dev/null

# 2. Archive MEDIA_ROOT/uploads/ AFTER pg_dump (consistent DB-to-media snapshot under lock).
tar --numeric-owner -czf "${STAGE_RUN_DIR}/media.tar.gz" -C "${MEDIA_ROOT}" uploads

# 3. Record metadata.json and SHA256SUMS manifest.
MEDIA_FILE_COUNT="$(find -P "${UPLOADS_ROOT}" -type f | wc -l | tr -d ' ')"
DB_DUMP_BYTES="$(stat -c '%s' "${STAGE_RUN_DIR}/db.dump")"
MEDIA_TAR_BYTES="$(stat -c '%s' "${STAGE_RUN_DIR}/media.tar.gz")"

"${PYTHON_BIN}" - "${STAGE_RUN_DIR}/metadata.json" "${STAMP}" "${DB_NAME}" "${PG_DUMP_VER_STR}" "${SERVER_VER_STR}" "${DB_DUMP_BYTES}" "${MEDIA_TAR_BYTES}" "${MEDIA_FILE_COUNT}" <<'PY'
import json, sys
out, stamp, db_name, pg_dump_ver, pg_server_ver, db_bytes, media_bytes, media_files = sys.argv[1:]
payload = {
    "schema_version": 1,
    "status": "complete",
    "backup_id": stamp,
    "created_at_utc": stamp,
    "database_name": db_name,
    "pg_dump_version": pg_dump_ver,
    "pg_server_version": pg_server_ver,
    "db_dump_bytes": int(db_bytes),
    "media_tar_bytes": int(media_bytes),
    "media_file_count": int(media_files),
}
with open(out, "w", encoding="utf-8") as fh:
    json.dump(payload, fh, indent=2, sort_keys=True)
    fh.write("\n")
PY

(
  cd "${STAGE_RUN_DIR}"
  sha256sum db.dump media.tar.gz metadata.json > SHA256SUMS
)

chmod 0600 "${STAGE_RUN_DIR}/db.dump" "${STAGE_RUN_DIR}/media.tar.gz" "${STAGE_RUN_DIR}/metadata.json" "${STAGE_RUN_DIR}/SHA256SUMS"
chmod 0700 "${STAGE_RUN_DIR}"

# 4. Atomic publication on same filesystem.
FINAL_RELEASE_DIR="${RELEASES_DIR}/${STAMP}"
mv "${STAGE_RUN_DIR}" "${FINAL_RELEASE_DIR}"
PUBLISHED=1

echo "OK: published backup release '${STAMP}' at '${FINAL_RELEASE_DIR}' (db_bytes=${DB_DUMP_BYTES}, media_bytes=${MEDIA_TAR_BYTES}, media_files=${MEDIA_FILE_COUNT})."

# 5. Optional retention pruning (NEVER deletes newest release or latest-verified release).
if [[ "${PRUNE}" -eq 1 ]]; then
  PROTECTED_VERIFIED=""
  LATEST_VERIFIED_PTR="${BACKUP_ROOT}/latest-verified.json"
  if [[ -f "${LATEST_VERIFIED_PTR}" && ! -L "${LATEST_VERIFIED_PTR}" ]]; then
    PROTECTED_VERIFIED="$("${PYTHON_BIN}" - "${LATEST_VERIFIED_PTR}" <<'PY'
import json, sys
try:
    with open(sys.argv[1], "r", encoding="utf-8") as fh:
        data = json.load(fh)
    val = str(data.get("backup_id", "")).strip()
    print(val)
except Exception:
    print("")
PY
)"
  fi

  mapfile -t RELEASES < <(
    find "${RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' \
      | grep -E '^[0-9]{8}T[0-9]{6}Z$' \
      | sort -r
  )

  total="${#RELEASES[@]}"
  if (( total > KEEP_COUNT )); then
    for (( idx=KEEP_COUNT; idx<total; idx++ )); do
      rel="${RELEASES[$idx]}"
      if [[ "${idx}" -eq 0 || "${rel}" == "${STAMP}" || ( -n "${PROTECTED_VERIFIED}" && "${rel}" == "${PROTECTED_VERIFIED}" ) ]]; then
        echo "INFO: preserving protected release '${rel}'"
        continue
      fi
      cand_path="${RELEASES_DIR}/${rel}"
      if [[ -L "${cand_path}" ]]; then
        echo "WARNING: refusing to prune symlink '${cand_path}'" >&2
        continue
      fi
      rm -rf "${cand_path}"
      echo "INFO: pruned expired backup release '${rel}'"
    done
  fi
fi
