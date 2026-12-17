#!/usr/bin/env bash
# Strictly validated ephemeral restore-verification database lifecycle helper (PR07 Phase 7.3).
#
# Subcommands:
#   create <db_name>                      Create ephemeral DB owned by APP_USER + exact COMMENT marker.
#   drop <db_name> [--allow-unmarked-own] Drop ephemeral DB after verifying owner + marker (with retries).
#   sweep-orphans                         Fail-closed orphan sweep: drops ONLY DBs matching name regex,
#                                         exact owner, AND exact COMMENT marker; preserves & logs all others.
#
# Safety guarantees:
# - Never operates on DJANGO_DB_NAME, postgres, template0, template1, or template databases.
# - Strict regex: ^sinadia_verify_[0-9]{8}t[0-9]{6}z_[0-9]+$
# - Fails closed on any missing/mismatched owner or marker.
set -euo pipefail

CMD="${1:-}"
shift || true

VERIFY_ENV_FILE="${SINADIA_VERIFY_ENV_FILE:-/etc/sinadia/verify-db.env}"
PG_SOCKET_DIR="${SINADIA_PG_SOCKET_DIR:-/var/run/postgresql}"
USE_RUNUSER_POSTGRES="${SINADIA_USE_RUNUSER_POSTGRES:-auto}"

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
if [[ -z "${DJANGO_DB_PORT:-}" && -f "${VERIFY_ENV_FILE}" && ! -L "${VERIFY_ENV_FILE}" ]]; then
  DJANGO_DB_PORT="$(load_env_key "${VERIFY_ENV_FILE}" "DJANGO_DB_PORT")"
fi

PROD_DB="${DJANGO_DB_NAME:-}"
APP_USER="${DJANGO_DB_USER:-sinadia_app}"
DB_PORT="${DJANGO_DB_PORT:-${PGPORT:-5432}}"

if [[ ! "${PROD_DB}" =~ ^[a-z][a-z0-9_]{0,62}$ ]]; then
  echo "ERROR: DJANGO_DB_NAME must be a valid identifier (found '${PROD_DB}')" >&2
  exit 1
fi
if [[ ! "${APP_USER}" =~ ^[a-z][a-z0-9_]{0,62}$ ]]; then
  echo "ERROR: DJANGO_DB_USER must be a valid identifier (found '${APP_USER}')" >&2
  exit 1
fi

VERIFY_DB_REGEX='^sinadia_verify_[0-9]{8}t[0-9]{6}z_[0-9]+$'

PYTHON_BIN="${SINADIA_PYTHON_BIN:-python3}"

expected_marker_for() {
  local db_name="$1"
  printf 'sinadia:ephemeral-restore-verify:v1:source_db=%s:owner=%s:db=%s' "${PROD_DB}" "${APP_USER}" "${db_name}"
}

expected_marker_hex_for() {
  local db_name="$1"
  local marker
  marker="$(expected_marker_for "${db_name}")"
  "${PYTHON_BIN}" -c 'import sys; print(sys.argv[1].encode("utf-8").hex())' "${marker}"
}

validate_verify_db_name() {
  local db_name="$1"
  if [[ ! "${db_name}" =~ ${VERIFY_DB_REGEX} ]]; then
    echo "ERROR: refusing non-verification database name: '${db_name}'" >&2
    exit 1
  fi
  if [[ "${db_name}" == "${PROD_DB}" || "${db_name}" == "postgres" || "${db_name}" == "template0" || "${db_name}" == "template1" ]]; then
    echo "ERROR: refusing protected database name: '${db_name}'" >&2
    exit 1
  fi
}

run_pg_admin() {
  if [[ "${USE_RUNUSER_POSTGRES}" == "1" || ( "${USE_RUNUSER_POSTGRES}" == "auto" && "${EUID}" -eq 0 ) ]]; then
    runuser -u postgres -- psql -h "${PG_SOCKET_DIR}" -p "${DB_PORT}" -v ON_ERROR_STOP=1 -At "$@"
  else
    psql -v ON_ERROR_STOP=1 -At "$@"
  fi
}

drop_db_with_retry() {
  local db_name="$1"
  local attempt=1
  local max_attempts=3
  while (( attempt <= max_attempts )); do
    if run_pg_admin -d postgres -v db_name="${db_name}" <<'SQL' >/dev/null
SELECT format('DROP DATABASE IF EXISTS %I WITH (FORCE)', :'db_name')\gexec
SQL
    then
      return 0
    fi
    if (( attempt < max_attempts )); then
      sleep 2
    fi
    attempt=$(( attempt + 1 ))
  done
  echo "ERROR: failed to drop verification database '${db_name}' after ${max_attempts} attempts" >&2
  return 1
}

case "${CMD}" in
  create)
    DB_NAME="${1:-}"
    validate_verify_db_name "${DB_NAME}"
    # R2: Refuse to proceed if a database with this name already exists (prevents
    # ever claiming provenance over or later deleting a pre-existing database).
    PREEXISTING="$(run_pg_admin -d postgres -v db_name="${DB_NAME}" <<< "SELECT 1 FROM pg_database WHERE datname = :'db_name';")"
    PREEXISTING="${PREEXISTING%$'\r'}"
    if [[ "${PREEXISTING}" == "1" ]]; then
      echo "ERROR: refusing to create or claim pre-existing database '${DB_NAME}'" >&2
      exit 1
    fi
    MARKER="$(expected_marker_for "${DB_NAME}")"
    run_pg_admin -d postgres -v db_name="${DB_NAME}" -v app_user="${APP_USER}" -v marker="${MARKER}" <<'SQL'
SELECT format(
  'CREATE DATABASE %I WITH OWNER %I ENCODING ''UTF8'' LOCALE_PROVIDER builtin BUILTIN_LOCALE ''C.UTF-8'' TEMPLATE template0',
  :'db_name', :'app_user'
)\gexec
SELECT format('COMMENT ON DATABASE %I IS %L', :'db_name', :'marker')\gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db_name')\gexec
SELECT format('GRANT CONNECT, TEMP ON DATABASE %I TO %I', :'db_name', :'app_user')\gexec
SQL
    run_pg_admin -d "${DB_NAME}" -v app_user="${APP_USER}" <<'SQL'
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SELECT format('GRANT USAGE, CREATE ON SCHEMA public TO %I', :'app_user')\gexec
SQL
    echo "OK: created ephemeral verification database '${DB_NAME}' owned by '${APP_USER}'."
    ;;

  drop)
    DB_NAME="${1:-}"
    validate_verify_db_name "${DB_NAME}"
    EXPECTED_HEX="$(expected_marker_hex_for "${DB_NAME}")"
    # R2: Encode COMMENT as lowercase UTF-8 hex in SQL so arbitrary delimiters
    # ('|', tabs, newlines) in COMMENT can NEVER confuse parsing.
    ROW="$(run_pg_admin -d postgres -F ' ' -v db_name="${DB_NAME}" <<'SQL'
SELECT d.datname,
       pg_get_userbyid(d.datdba),
       d.datistemplate,
       COALESCE(NULLIF(encode(convert_to(COALESCE(shobj_description(d.oid, 'pg_database'), ''), 'UTF8'), 'hex'), ''), 'EMPTY')
FROM pg_database d
WHERE d.datname = :'db_name';
SQL
)"
    if [[ -z "${ROW}" ]]; then
      echo "OK: verification database '${DB_NAME}' already absent."
      exit 0
    fi
    read -r found_name found_owner found_is_template found_comment_hex extra_tokens <<< "${ROW}"
    found_comment_hex="${found_comment_hex%$'\r'}"
    extra_tokens="${extra_tokens%$'\r'}"
    if [[ -n "${extra_tokens}" || -z "${found_name}" || -z "${found_owner}" || -z "${found_is_template}" || -z "${found_comment_hex}" ]]; then
      echo "ERROR: malformed catalog output while inspecting '${DB_NAME}' (fail closed)" >&2
      exit 1
    fi
    if [[ "${found_name}" != "${DB_NAME}" ]]; then
      echo "ERROR: catalog database name mismatch ('${found_name}' != '${DB_NAME}')" >&2
      exit 1
    fi
    if [[ "${found_is_template}" != "f" ]]; then
      echo "ERROR: refusing to drop template or ambiguous database '${DB_NAME}' (datistemplate='${found_is_template}')" >&2
      exit 1
    fi
    if [[ "${found_owner}" != "${APP_USER}" ]]; then
      echo "ERROR: refusing to drop '${DB_NAME}': owner '${found_owner}' != expected '${APP_USER}'" >&2
      exit 1
    fi
    if [[ "${found_comment_hex}" == "EMPTY" ]]; then
      echo "ERROR: refusing to drop unmarked database '${DB_NAME}' (preserved for manual inspection)" >&2
      exit 1
    fi
    if [[ ! "${found_comment_hex}" =~ ^[0-9a-f]+$ ]]; then
      echo "ERROR: malformed hex comment encoding for '${DB_NAME}' (fail closed)" >&2
      exit 1
    fi
    if [[ "${found_comment_hex}" != "${EXPECTED_HEX}" ]]; then
      echo "ERROR: refusing to drop '${DB_NAME}': ownership marker mismatch (preserved for manual inspection)" >&2
      exit 1
    fi
    drop_db_with_retry "${DB_NAME}"
    echo "OK: dropped ephemeral verification database '${DB_NAME}'."
    ;;

  sweep-orphans)
    ROWS="$(run_pg_admin -d postgres -F ' ' -v prod_db="${PROD_DB}" <<'SQL'
SELECT d.datname,
       pg_get_userbyid(d.datdba),
       d.datistemplate,
       COALESCE(NULLIF(encode(convert_to(COALESCE(shobj_description(d.oid, 'pg_database'), ''), 'UTF8'), 'hex'), ''), 'EMPTY')
FROM pg_database d
WHERE d.datname ~ '^sinadia_verify_[0-9]{8}t[0-9]{6}z_[0-9]+$'
  AND d.datistemplate = false
  AND d.datname NOT IN ('postgres', 'template0', 'template1', :'prod_db')
ORDER BY d.datname;
SQL
)"
    if [[ -z "${ROWS}" ]]; then
      echo "OK: no orphan verification databases found."
      exit 0
    fi
    while read -r cand_name cand_owner cand_is_template cand_comment_hex extra_tokens; do
      cand_comment_hex="${cand_comment_hex%$'\r'}"
      extra_tokens="${extra_tokens%$'\r'}"
      [[ -z "${cand_name}" ]] && continue
      if [[ -n "${extra_tokens}" || "${cand_is_template}" != "f" || ! "${cand_name}" =~ ${VERIFY_DB_REGEX} ]]; then
        echo "WARNING: preserving malformed/ambiguous candidate row '${cand_name}' (manual_review_required=true)" >&2
        continue
      fi
      expected_hex="$(expected_marker_hex_for "${cand_name}")"
      if [[ "${cand_owner}" != "${APP_USER}" ]]; then
        echo "WARNING: preserving unmatched candidate database '${cand_name}' (reason=owner_mismatch owner='${cand_owner}' expected='${APP_USER}' manual_review_required=true)" >&2
        continue
      fi
      if [[ "${cand_comment_hex}" == "EMPTY" ]]; then
        echo "WARNING: preserving unmarked candidate database '${cand_name}' (owner='${cand_owner}' comment_present=false manual_review_required=true)" >&2
        continue
      fi
      if [[ ! "${cand_comment_hex}" =~ ^[0-9a-f]+$ || "${cand_comment_hex}" != "${expected_hex}" ]]; then
        echo "WARNING: preserving candidate database '${cand_name}' (reason=marker_mismatch owner='${cand_owner}' manual_review_required=true)" >&2
        continue
      fi
      echo "INFO: sweeping verified orphan database '${cand_name}'"
      drop_db_with_retry "${cand_name}"
    done <<< "${ROWS}"
    echo "OK: orphan sweep completed."
    ;;

  *)
    echo "ERROR: usage: $0 {create <db_name>|drop <db_name> [--allow-unmarked-own]|sweep-orphans}" >&2
    exit 2
    ;;
esac
