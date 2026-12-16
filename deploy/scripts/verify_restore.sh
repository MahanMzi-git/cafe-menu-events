#!/usr/bin/env bash
# Unprivileged Sinadia backup restore-verification worker (PR07 Phase 7.3).
#
# Runs as User=sinadia-backup (never root) against an already-created ephemeral
# database owned by sinadia_app. Performs:
# 1. SHA256SUMS + metadata.json integrity check BEFORE touching PostgreSQL or tar.
# 2. Pre-extraction tar safety scan (rejects absolute paths, '..', symlinks,
#    hardlinks, FIFOs, devices, or entries outside uploads/).
# 3. Real pg_restore (--exit-on-error --no-owner --no-acl) connected AS sinadia_app.
# 4. Application-role ownership check (all public tables owned by sinadia_app),
#    migration completeness check, and representative queries as sinadia_app.
# 5. 5-location DB-to-media file integrity cross-check against extracted media.tar.gz.
# 6. Atomic publication of latest-verified.json (0600) ONLY after 100% pass.
set -euo pipefail

umask 0077

VERIFY_DB=""
BACKUP_DIR=""
BACKUP_ROOT="${SINADIA_BACKUP_ROOT:-/var/backups/sinadia}"
VERIFY_ENV_FILE="${SINADIA_VERIFY_ENV_FILE:-/etc/sinadia/verify-db.env}"
PG_VERSION_MAJOR="${SINADIA_PG_MAJOR:-18}"
RESTORE_TIMEOUT_SEC="${SINADIA_RESTORE_TIMEOUT_SEC:-300}"
PYTHON_BIN="${SINADIA_PYTHON_BIN:-python3}"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

# shellcheck source=lib_lock_verify.sh
source "${SCRIPT_DIR}/lib_lock_verify.sh"

# R8: Fail closed unless FD 9 holds an exclusive flock on the exact approved lock inode.
sinadia_assert_maintenance_lock_held

while [[ $# -gt 0 ]]; do
  case "$1" in
    --verify-db)
      VERIFY_DB="${2:-}"
      shift 2
      ;;
    --backup-dir)
      BACKUP_DIR="${2:-}"
      shift 2
      ;;
    *)
      echo "ERROR: unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

VERIFY_DB_REGEX='^sinadia_verify_[0-9]{8}t[0-9]{6}z_[0-9]+$'
if [[ ! "${VERIFY_DB}" =~ ${VERIFY_DB_REGEX} ]]; then
  echo "ERROR: --verify-db must match ${VERIFY_DB_REGEX} (got '${VERIFY_DB}')" >&2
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
if [[ -z "${DJANGO_DB_USER:-}" && -f "${VERIFY_ENV_FILE}" && ! -L "${VERIFY_ENV_FILE}" ]]; then
  DJANGO_DB_USER="$(load_env_key "${VERIFY_ENV_FILE}" "DJANGO_DB_USER")"
fi
if [[ -z "${DJANGO_DB_PASSWORD:-}" && -f "${VERIFY_ENV_FILE}" && ! -L "${VERIFY_ENV_FILE}" ]]; then
  DJANGO_DB_PASSWORD="$(load_env_key "${VERIFY_ENV_FILE}" "DJANGO_DB_PASSWORD")"
fi
if [[ -z "${DJANGO_DB_HOST:-}" && -f "${VERIFY_ENV_FILE}" && ! -L "${VERIFY_ENV_FILE}" ]]; then
  DJANGO_DB_HOST="$(load_env_key "${VERIFY_ENV_FILE}" "DJANGO_DB_HOST")"
fi
if [[ -z "${DJANGO_DB_PORT:-}" && -f "${VERIFY_ENV_FILE}" && ! -L "${VERIFY_ENV_FILE}" ]]; then
  DJANGO_DB_PORT="$(load_env_key "${VERIFY_ENV_FILE}" "DJANGO_DB_PORT")"
fi

PROD_DB="${DJANGO_DB_NAME:-}"
APP_USER="${DJANGO_DB_USER:-sinadia_app}"
APP_PASS="${DJANGO_DB_PASSWORD:-}"
DB_HOST="${DJANGO_DB_HOST:-/var/run/postgresql}"
DB_PORT="${DJANGO_DB_PORT:-5432}"

if [[ "${VERIFY_DB}" == "${PROD_DB}" || "${VERIFY_DB}" == "postgres" || "${VERIFY_DB}" == "template0" || "${VERIFY_DB}" == "template1" ]]; then
  echo "ERROR: refusing protected target database '${VERIFY_DB}'" >&2
  exit 1
fi
if [[ -z "${APP_PASS}" ]]; then
  echo "ERROR: DJANGO_DB_PASSWORD is required for application-role restore verification" >&2
  exit 1
fi

# Select newest completed release if --backup-dir not explicitly provided.
RELEASES_DIR="${BACKUP_ROOT}/releases"
if [[ -z "${BACKUP_DIR}" ]]; then
  LATEST_ID="$(
    find "${RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' \
      | grep -E '^[0-9]{8}T[0-9]{6}Z$' \
      | sort -r \
      | head -n 1 || true
  )"
  if [[ -z "${LATEST_ID}" ]]; then
    echo "ERROR: no completed backup releases found under '${RELEASES_DIR}'" >&2
    exit 1
  fi
  BACKUP_DIR="${RELEASES_DIR}/${LATEST_ID}"
fi

if [[ -L "${BACKUP_DIR}" || ! -d "${BACKUP_DIR}" ]]; then
  echo "ERROR: backup directory missing or is a symlink: '${BACKUP_DIR}'" >&2
  exit 1
fi
BACKUP_ID="$(basename "${BACKUP_DIR}")"

for req_file in db.dump media.tar.gz metadata.json SHA256SUMS; do
  if [[ ! -f "${BACKUP_DIR}/${req_file}" || -L "${BACKUP_DIR}/${req_file}" ]]; then
    echo "ERROR: required backup artifact missing or symlink: '${BACKUP_DIR}/${req_file}'" >&2
    exit 1
  fi
done

# 1. Verify SHA256SUMS and metadata.json BEFORE touching PostgreSQL or extracting tar.
(
  cd "${BACKUP_DIR}"
  sha256sum -c SHA256SUMS >/dev/null
)

"${PYTHON_BIN}" - "${BACKUP_DIR}/metadata.json" <<'PY'
import json, sys
with open(sys.argv[1], "r", encoding="utf-8") as fh:
    meta = json.load(fh)
if meta.get("status") != "complete":
    raise SystemExit(f"ERROR: backup metadata status is not complete: {meta.get('status')!r}")
if not meta.get("backup_id"):
    raise SystemExit("ERROR: backup metadata missing backup_id")
PY

# Verify pg_restore client major version == 18.
PG_RESTORE_VER_STR="$(pg_restore --version)"
PG_RESTORE_MAJOR="$(printf '%s\n' "${PG_RESTORE_VER_STR}" | sed -E 's/.* ([0-9]+)\.[0-9]+.*/\1/')"
if [[ "${PG_RESTORE_MAJOR}" != "${PG_VERSION_MAJOR}" ]]; then
  echo "ERROR: pg_restore major version '${PG_RESTORE_MAJOR}' != required '${PG_VERSION_MAJOR}' (${PG_RESTORE_VER_STR})" >&2
  exit 1
fi

TMP_WORK="$(mktemp -d "${TMPDIR:-/tmp}/sinadia-verify-work.XXXXXX")"
TMP_PGPASS="${TMP_WORK}/pgpass"
TMP_MEDIA_DIR="${TMP_WORK}/media"
mkdir -p "${TMP_MEDIA_DIR}"

cleanup_work() {
  rm -rf "${TMP_WORK}"
}
trap cleanup_work EXIT

# 2. Pre-extraction tar safety scan (rejects absolute paths, '..', symlinks, hardlinks, specials, outside uploads/).
"${PYTHON_BIN}" - "${BACKUP_DIR}/media.tar.gz" <<'PY'
import pathlib, sys, tarfile

tar_path = sys.argv[1]
with tarfile.open(tar_path, "r:gz") as tf:
    members = tf.getmembers()
    if not members:
        raise SystemExit("ERROR: media archive is empty")
    for m in members:
        name = m.name.replace("\\", "/")
        if name.startswith("/") or name.startswith("~"):
            raise SystemExit(f"ERROR: unsafe absolute tar entry: {m.name}")
        parts = pathlib.PurePosixPath(name).parts
        if ".." in parts:
            raise SystemExit(f"ERROR: unsafe traversal tar entry: {m.name}")
        if m.issym() or m.islnk():
            raise SystemExit(f"ERROR: refusing symlink/hardlink in media archive: {m.name}")
        if not (m.isfile() or m.isdir()):
            raise SystemExit(f"ERROR: refusing special file in media archive: {m.name}")
        clean = name.lstrip("./")
        if clean != "uploads" and not clean.startswith("uploads/"):
            raise SystemExit(f"ERROR: refusing tar entry outside uploads/: {m.name}")
PY

# 3. Build private 0600 PGPASSFILE for sinadia_app and run real pg_restore.
chmod 0700 "${TMP_WORK}"
printf '*:%s:%s:%s:%s\n' "${DB_PORT}" "${VERIFY_DB}" "${APP_USER}" "${APP_PASS}" > "${TMP_PGPASS}"
chmod 0600 "${TMP_PGPASS}"
EFFECTIVE_PGPASS="${TMP_PGPASS}"
if command -v cygpath >/dev/null 2>&1; then
  EFFECTIVE_PGPASS="$(cygpath -w "${TMP_PGPASS}")"
fi

env -u PGPASSWORD PGPASSFILE="${EFFECTIVE_PGPASS}" timeout "${RESTORE_TIMEOUT_SEC}" pg_restore \
  --exit-on-error \
  --no-owner \
  --no-acl \
  --host="${DB_HOST}" \
  --port="${DB_PORT}" \
  --username="${APP_USER}" \
  --dbname="${VERIFY_DB}" \
  "${BACKUP_DIR}/db.dump"

run_app_psql() {
  env -u PGPASSWORD PGPASSFILE="${EFFECTIVE_PGPASS}" psql \
    -h "${DB_HOST}" -p "${DB_PORT}" -U "${APP_USER}" -d "${VERIFY_DB}" \
    -v ON_ERROR_STOP=1 -At "$@"
}

# 4. Verify application-role table ownership, migrations, and representative queries AS sinadia_app.
NON_APP_TABLES="$(run_app_psql -v app_user="${APP_USER}" <<< "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tableowner <> :'app_user';")"
if [[ "${NON_APP_TABLES}" != "0" ]]; then
  echo "ERROR: found ${NON_APP_TABLES} public table(s) not owned by '${APP_USER}'" >&2
  exit 1
fi

MIG_COUNT="$(run_app_psql -c "
  SELECT count(*) FROM django_migrations
  WHERE (app = 'accounts' AND name = '0001_initial')
     OR (app = 'catalog' AND name IN (
          '0001_initial',
          '0002_strict_prices_and_event_clock_constraints',
          '0003_stabilize_constraints_normalization_and_visibility'
        ));
")"
if [[ "${MIG_COUNT}" != "4" ]]; then
  echo "ERROR: expected 4 core Sinadia migrations in restored DB, found ${MIG_COUNT}" >&2
  exit 1
fi

COUNTS_ROW="$(run_app_psql -F ',' -c "
  SELECT
    (SELECT count(*) FROM accounts_user),
    (SELECT count(*) FROM catalog_menucategory),
    (SELECT count(*) FROM catalog_menuitem),
    (SELECT count(*) FROM catalog_eventseries),
    (SELECT count(*) FROM catalog_eventschedule),
    (SELECT count(*) FROM catalog_eventoccurrenceexception),
    (SELECT count(*) FROM catalog_gallerycollection),
    (SELECT count(*) FROM catalog_galleryitem);
")"

# 5. Extract validated media.tar.gz and cross-check ALL 5 catalog DB reference locations.
tar -xzf "${BACKUP_DIR}/media.tar.gz" -C "${TMP_MEDIA_DIR}"

REF_PATHS="$(run_app_psql -c "
  SELECT DISTINCT ref FROM (
    SELECT image AS ref FROM catalog_menuitem WHERE image LIKE '/media/uploads/%'
    UNION ALL
    SELECT image AS ref FROM catalog_eventschedule WHERE image LIKE '/media/uploads/%'
    UNION ALL
    SELECT overrides->>'image' AS ref FROM catalog_eventoccurrenceexception WHERE overrides->>'image' LIKE '/media/uploads/%'
    UNION ALL
    SELECT image AS ref FROM catalog_gallerycollection WHERE image LIKE '/media/uploads/%'
    UNION ALL
    SELECT image AS ref FROM catalog_galleryitem WHERE image LIKE '/media/uploads/%'
  ) t
  WHERE ref IS NOT NULL AND ref <> ''
  ORDER BY ref;
")"

VERIFIED_MEDIA_REFS=0
while IFS= read -r ref_url; do
  [[ -z "${ref_url}" ]] && continue
  rel_path="${ref_url#/media/}"
  if [[ "${rel_path}" == *".."* || "${rel_path}" != uploads/* ]]; then
    echo "ERROR: unsafe media reference in restored DB: '${ref_url}'" >&2
    exit 1
  fi
  full_path="${TMP_MEDIA_DIR}/${rel_path}"
  if [[ ! -f "${full_path}" || -L "${full_path}" || ! -s "${full_path}" ]]; then
    echo "ERROR: DB-referenced media file missing or empty in restored archive: '${ref_url}'" >&2
    exit 1
  fi
  VERIFIED_MEDIA_REFS=$(( VERIFIED_MEDIA_REFS + 1 ))
done <<< "${REF_PATHS}"

# 6. Atomically publish latest-verified.json ONLY after 100% of checks pass.
VERIFIED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
LATEST_PTR="${BACKUP_ROOT}/latest-verified.json"
TMP_PTR="${BACKUP_ROOT}/.latest-verified.json.tmp.$$"

"${PYTHON_BIN}" - "${TMP_PTR}" "${BACKUP_ID}" "${VERIFIED_AT}" "${VERIFY_DB}" "${COUNTS_ROW}" "${VERIFIED_MEDIA_REFS}" <<'PY'
import json, os, sys
tmp_ptr, backup_id, verified_at, verify_db, counts_row, media_refs = sys.argv[1:]
counts = [int(x) for x in counts_row.split(",")]
payload = {
    "schema_version": 1,
    "status": "verified",
    "backup_id": backup_id,
    "verified_at_utc": verified_at,
    "verification_database": verify_db,
    "verified_media_references": int(media_refs),
    "table_counts": {
        "accounts_user": counts[0],
        "catalog_menucategory": counts[1],
        "catalog_menuitem": counts[2],
        "catalog_eventseries": counts[3],
        "catalog_eventschedule": counts[4],
        "catalog_eventoccurrenceexception": counts[5],
        "catalog_gallerycollection": counts[6],
        "catalog_galleryitem": counts[7],
    },
}
with open(tmp_ptr, "w", encoding="utf-8") as fh:
    json.dump(payload, fh, indent=2, sort_keys=True)
    fh.write("\n")
    fh.flush()
    os.fsync(fh.fileno())
os.chmod(tmp_ptr, 0o600)
PY

mv -f "${TMP_PTR}" "${LATEST_PTR}"
echo "OK: verified backup '${BACKUP_ID}' in '${VERIFY_DB}' (table_counts=${COUNTS_ROW}, verified_media_refs=${VERIFIED_MEDIA_REFS})."
