#!/usr/bin/env bash
# Non-destructive native Ubuntu 24.04 PostgreSQL 18 provisioning for Sinadia (PR07 Phase 7.3).
#
# Guarantees:
# - Never drops, resets, or reinitializes an existing PostgreSQL cluster, database, or role.
# - Reads DJANGO_DB_NAME / DJANGO_DB_USER / DJANGO_DB_PASSWORD from /etc/sinadia/backend.env
#   (single source of truth; never passes passwords on CLI argv or logs secrets).
# - Provisions least-privilege application role (NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION)
#   and dedicated read-only backup role sinadia_backup (PASSWORD NULL, pg_read_all_data, peer auth).
# - Renders strict pg_ident.conf (sinadia_backup_map) and pg_hba.conf rules with explicit
#   IPv4 (0.0.0.0/0) and IPv6 (::/0) reject rules preventing silent password fallback.
# - Writes DB-only /etc/sinadia/verify-db.env (0640 root:sinadia-backup, never DJANGO_SECRET_KEY).
set -euo pipefail

MODE="provision"
if [[ "${1:-}" == "--render-hba" ]]; then
  MODE="render-hba"
  shift
elif [[ "${1:-}" == "--ci-provision" ]]; then
  MODE="ci-provision"
  shift
fi

ENV_FILE="${SINADIA_ENV_FILE:-/etc/sinadia/backend.env}"
VERIFY_ENV_FILE="${SINADIA_VERIFY_ENV_FILE:-/etc/sinadia/verify-db.env}"
BACKUP_OS_USER="${SINADIA_BACKUP_USER:-sinadia-backup}"
BACKUP_PG_ROLE="${SINADIA_BACKUP_PG_ROLE:-sinadia_backup}"
PG_VERSION_MAJOR="${SINADIA_PG_MAJOR:-18}"
PG_CONF_DIR="${SINADIA_PG_CONF_DIR:-/etc/postgresql/${PG_VERSION_MAJOR}/main}"
PG_SOCKET_DIR="${SINADIA_PG_SOCKET_DIR:-/var/run/postgresql}"

validate_pg_ident() {
  local label="$1"
  local val="$2"
  if [[ ! "${val}" =~ ^[a-z][a-z0-9_]{0,62}$ ]]; then
    echo "ERROR: invalid PostgreSQL identifier for ${label}: '${val}'" >&2
    exit 1
  fi
}

load_env_key() {
  local file="$1"
  local key="$2"
  local line=""
  line="$(grep -E "^${key}=" "${file}" | tail -n 1 || true)"
  printf '%s' "${line#*=}"
}

render_hba_block() {
  local db_name="$1"
  local app_user="$2"
  local backup_role="$3"
  cat <<EOF
# BEGIN SINADIA MANAGED HBA (PR07 Phase 7.3)
local   all             postgres                                peer
local   ${db_name}      ${backup_role}                          peer map=sinadia_backup_map
local   all             ${backup_role}                          reject
host    all             ${backup_role}  0.0.0.0/0               reject
host    all             ${backup_role}  ::/0                    reject
local   all             ${app_user}                             scram-sha-256
host    all             ${app_user}     127.0.0.1/32            scram-sha-256
host    all             ${app_user}     ::1/128                 scram-sha-256
# END SINADIA MANAGED HBA
EOF
}

if [[ "${MODE}" == "render-hba" ]]; then
  DB_NAME="${1:-${DJANGO_DB_NAME:-}}"
  APP_USER="${2:-${DJANGO_DB_USER:-sinadia_app}}"
  validate_pg_ident "DJANGO_DB_NAME" "${DB_NAME}"
  validate_pg_ident "DJANGO_DB_USER" "${APP_USER}"
  validate_pg_ident "BACKUP_PG_ROLE" "${BACKUP_PG_ROLE}"
  render_hba_block "${DB_NAME}" "${APP_USER}" "${BACKUP_PG_ROLE}"
  exit 0
fi

if [[ "${MODE}" == "provision" ]]; then
  if [[ "${EUID}" -ne 0 ]]; then
    echo "ERROR: provision_postgres18_ubuntu.sh must run as root" >&2
    exit 1
  fi
  if [[ ! -f "${ENV_FILE}" || -L "${ENV_FILE}" ]]; then
    echo "ERROR: required environment file missing or symlink: ${ENV_FILE}" >&2
    exit 1
  fi
  DB_NAME="$(load_env_key "${ENV_FILE}" "DJANGO_DB_NAME")"
  APP_USER="$(load_env_key "${ENV_FILE}" "DJANGO_DB_USER")"
  APP_PASS="$(load_env_key "${ENV_FILE}" "DJANGO_DB_PASSWORD")"
  DB_HOST="$(load_env_key "${ENV_FILE}" "DJANGO_DB_HOST")"
  DB_PORT="$(load_env_key "${ENV_FILE}" "DJANGO_DB_PORT")"
  DB_HOST="${DB_HOST:-${PG_SOCKET_DIR}}"
  DB_PORT="${DB_PORT:-5432}"
else
  # CI non-root mode against an existing PostgreSQL 18 admin connection (PGHOST/PGPORT/PGUSER/PGPASSWORD)
  DB_NAME="${DJANGO_DB_NAME:-}"
  APP_USER="${DJANGO_DB_USER:-sinadia_app}"
  APP_PASS="${DJANGO_DB_PASSWORD:-}"
  DB_HOST="${DJANGO_DB_HOST:-${PGHOST:-127.0.0.1}}"
  DB_PORT="${DJANGO_DB_PORT:-${PGPORT:-5432}}"
fi

validate_pg_ident "DJANGO_DB_NAME" "${DB_NAME}"
validate_pg_ident "DJANGO_DB_USER" "${APP_USER}"
validate_pg_ident "BACKUP_PG_ROLE" "${BACKUP_PG_ROLE}"

if [[ -z "${APP_PASS}" || "${APP_PASS}" == *"REPLACE_WITH"* || "${APP_PASS}" == "change-me" ]]; then
  echo "ERROR: DJANGO_DB_PASSWORD must be explicitly configured with a non-placeholder secret" >&2
  exit 1
fi

run_admin_psql() {
  if [[ "${MODE}" == "provision" ]]; then
    runuser -u postgres -- psql -h "${PG_SOCKET_DIR}" -p "${DB_PORT}" -v ON_ERROR_STOP=1 -At "$@"
  else
    psql -v ON_ERROR_STOP=1 -At "$@"
  fi
}

# 1. Verify PostgreSQL server major version is 18.
SERVER_VER_NUM="$(run_admin_psql -d postgres -c "SHOW server_version_num;")"
SERVER_MAJOR="$(( SERVER_VER_NUM / 10000 ))"
if [[ "${SERVER_MAJOR}" -ne "${PG_VERSION_MAJOR}" ]]; then
  echo "ERROR: PostgreSQL server major version ${SERVER_MAJOR} does not match required ${PG_VERSION_MAJOR} (server_version_num=${SERVER_VER_NUM})" >&2
  exit 1
fi

# 2. Idempotently create least-privilege application role WITHOUT passing password in argv (R3).
PYTHON_BIN="${SINADIA_PYTHON_BIN:-python3}"
APP_ROLE_EXISTS="$(run_admin_psql -d postgres -v app_user="${APP_USER}" <<< "SELECT 1 FROM pg_roles WHERE rolname = :'app_user';")"
APP_ROLE_EXISTS="${APP_ROLE_EXISTS%$'\r'}"
if [[ "${APP_ROLE_EXISTS}" != "1" ]]; then
  TMP_SQL_DIR="$(mktemp -d "${TMPDIR:-/tmp}/sinadia-prov-sql.XXXXXX")"
  chmod 0700 "${TMP_SQL_DIR}"
  TMP_ROLE_SQL="${TMP_SQL_DIR}/create_app_role.sql"
  trap 'rm -rf "${TMP_SQL_DIR}"' EXIT
  # Feed password exclusively over stdin -> 0600 SQL file with proper SQL single-quote escaping.
  printf '%s' "${APP_PASS}" | "${PYTHON_BIN}" -c '
import os, sys
app_user, out_path = sys.argv[1], sys.argv[2]
password = sys.stdin.read()
if not password:
    raise SystemExit("ERROR: empty password received on stdin")
escaped_pass = password.replace("\x27", "\x27\x27")
sql = (
    "SET password_encryption = \x27scram-sha-256\x27;\n"
    f"CREATE ROLE \"{app_user}\" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS "
    f"PASSWORD \x27{escaped_pass}\x27;\n"
)
fd = os.open(out_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
try:
    os.write(fd, sql.encode("utf-8"))
finally:
    os.close(fd)
' "${APP_USER}" "${TMP_ROLE_SQL}"
  chmod 0600 "${TMP_ROLE_SQL}"
  run_admin_psql -d postgres < "${TMP_ROLE_SQL}"
  rm -rf "${TMP_SQL_DIR}"
  trap - EXIT
fi

# 3. Idempotently create read-only backup role (PASSWORD NULL, pg_read_all_data).
BACKUP_ROLE_EXISTS="$(run_admin_psql -d postgres -v backup_role="${BACKUP_PG_ROLE}" <<< "SELECT 1 FROM pg_roles WHERE rolname = :'backup_role';")"
BACKUP_ROLE_EXISTS="${BACKUP_ROLE_EXISTS%$'\r'}"
if [[ "${BACKUP_ROLE_EXISTS}" != "1" ]]; then
  run_admin_psql -d postgres -v backup_role="${BACKUP_PG_ROLE}" <<'SQL'
SELECT format(
  'CREATE ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD NULL',
  :'backup_role'
)\gexec
SQL
fi

# 4. Idempotently create production database ONLY if absent (never drops or reinitializes).
DB_EXISTS="$(run_admin_psql -d postgres -v db_name="${DB_NAME}" <<< "SELECT 1 FROM pg_database WHERE datname = :'db_name';")"
DB_EXISTS="${DB_EXISTS%$'\r'}"
if [[ "${DB_EXISTS}" != "1" ]]; then
  run_admin_psql -d postgres -v db_name="${DB_NAME}" -v app_user="${APP_USER}" <<'SQL'
SELECT format(
  'CREATE DATABASE %I WITH OWNER %I ENCODING ''UTF8'' LOCALE_PROVIDER builtin BUILTIN_LOCALE ''C.UTF-8'' TEMPLATE template0',
  :'db_name', :'app_user'
)\gexec
SQL
fi

# 5. Enforce least-privilege grants (idempotent).
#    In PostgreSQL 18, pg_read_all_data is granted ONLY when absent with explicit
#    least-privilege options: ADMIN FALSE, INHERIT TRUE, SET FALSE (never silently
#    rewriting an unsafe pre-existing membership — R4 validation below will fail closed).
run_admin_psql -d "${DB_NAME}" -v db_name="${DB_NAME}" -v app_user="${APP_USER}" -v backup_role="${BACKUP_PG_ROLE}" <<'SQL'
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db_name')\gexec
SELECT format('GRANT CONNECT, TEMP ON DATABASE %I TO %I', :'db_name', :'app_user')\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'db_name', :'backup_role')\gexec
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SELECT format('GRANT USAGE, CREATE ON SCHEMA public TO %I', :'app_user')\gexec
SELECT format(
  'GRANT pg_read_all_data TO %I WITH ADMIN FALSE, INHERIT TRUE, SET FALSE',
  :'backup_role'
)
WHERE NOT EXISTS (
  SELECT 1
  FROM pg_auth_members m
  JOIN pg_roles grp ON grp.oid = m.roleid
  JOIN pg_roles mem ON mem.oid = m.member
  WHERE grp.rolname = 'pg_read_all_data' AND mem.rolname = :'backup_role'
)\gexec
SQL

# 5b. R4: Strictly validate PostgreSQL 18 catalog support, direct role attributes, AND
#     ALL recursive role memberships including admin_option, inherit_option, and set_option.
#     Expected PG18 least-privilege policy:
#       - sinadia_app:    no memberships ("")
#       - sinadia_backup: ONLY "pg_read_all_data:f:t:f" (admin=f, inherit=t, set=f)
#         * inherit=t: automatically inherits read-only SELECT during pg_dump
#         * set=f:     cannot SET ROLE pg_read_all_data
#         * admin=f:   cannot grant pg_read_all_data to any other role
CATALOG_COLS="$(run_admin_psql -d postgres -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='pg_catalog' AND table_name='pg_auth_members' AND column_name IN ('admin_option','inherit_option','set_option');")"
CATALOG_COLS="${CATALOG_COLS%$'\r'}"
if [[ "${CATALOG_COLS}" != "3" ]]; then
  echo "ERROR: PostgreSQL catalog pg_auth_members does not expose required PG18 columns (admin_option, inherit_option, set_option)" >&2
  exit 1
fi

validate_role_policy() {
  local role_name="$1"
  local allowed_memberships="$2" # comma-separated sorted "rolname:admin:inherit:set", or empty
  local attr_row=""
  attr_row="$(run_admin_psql -d postgres -F ',' -v rname="${role_name}" <<'SQL'
SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
FROM pg_roles
WHERE rolname = :'rname';
SQL
)"
  attr_row="${attr_row%$'\r'}"
  if [[ "${attr_row}" != "t,f,f,f,f,f" ]]; then
    echo "ERROR: role '${role_name}' violates least-privilege attributes (expected login=t,super=f,createdb=f,createrole=f,repl=f,bypassrls=f; found '${attr_row}')" >&2
    exit 1
  fi

  local memberships=""
  memberships="$(run_admin_psql -d postgres -v rname="${role_name}" <<'SQL'
WITH RECURSIVE role_tree AS (
  SELECT m.roleid, m.admin_option, m.inherit_option, m.set_option
  FROM pg_auth_members m
  JOIN pg_roles r ON r.oid = m.member
  WHERE r.rolname = :'rname'
  UNION
  SELECT m.roleid, m.admin_option, m.inherit_option, m.set_option
  FROM pg_auth_members m
  JOIN role_tree rt ON rt.roleid = m.member
)
SELECT COALESCE(
  string_agg(
    r.rolname || ':' ||
    CASE WHEN rt.admin_option THEN 't' ELSE 'f' END || ':' ||
    CASE WHEN rt.inherit_option THEN 't' ELSE 'f' END || ':' ||
    CASE WHEN rt.set_option THEN 't' ELSE 'f' END,
    ',' ORDER BY r.rolname, rt.admin_option, rt.inherit_option, rt.set_option
  ),
  ''
)
FROM role_tree rt
JOIN pg_roles r ON r.oid = rt.roleid;
SQL
)"
  memberships="${memberships%$'\r'}"
  if [[ "${memberships}" != "${allowed_memberships}" ]]; then
    echo "ERROR: role '${role_name}' violates membership/option policy (expected '${allowed_memberships}'; found '${memberships}')" >&2
    exit 1
  fi
}

validate_role_policy "${APP_USER}" ""
validate_role_policy "${BACKUP_PG_ROLE}" "pg_read_all_data:f:t:f"

if [[ "${MODE}" == "provision" ]]; then
  # 6. Configure pg_ident.conf mapping (sinadia-backup -> sinadia_backup).
  IDENT_FILE="${PG_CONF_DIR}/pg_ident.conf"
  IDENT_LINE="sinadia_backup_map    ${BACKUP_OS_USER}      ${BACKUP_PG_ROLE}"
  if ! grep -Fq "${IDENT_LINE}" "${IDENT_FILE}"; then
    printf '\n%s\n' "${IDENT_LINE}" >> "${IDENT_FILE}"
  fi

  # 7. Prepend managed HBA block before generic rules (idempotent replacement).
  HBA_FILE="${PG_CONF_DIR}/pg_hba.conf"
  TMP_HBA="$(mktemp "${PG_CONF_DIR}/.pg_hba.sinadia.XXXXXX")"
  trap 'rm -f "${TMP_HBA}"' EXIT
  {
    render_hba_block "${DB_NAME}" "${APP_USER}" "${BACKUP_PG_ROLE}"
    printf '\n'
    awk '
      /^# BEGIN SINADIA MANAGED HBA/ { skip=1; next }
      /^# END SINADIA MANAGED HBA/   { skip=0; next }
      !skip { print }
    ' "${HBA_FILE}"
  } > "${TMP_HBA}"
  chown postgres:postgres "${TMP_HBA}"
  chmod 0640 "${TMP_HBA}"
  mv -f "${TMP_HBA}" "${HBA_FILE}"
  trap - EXIT

  systemctl enable postgresql >/dev/null 2>&1 || true
  systemctl reload postgresql

  # 8. Write DB-only /etc/sinadia/verify-db.env (0640 root:sinadia-backup, never DJANGO_SECRET_KEY).
  TMP_VENV="$(mktemp "/etc/sinadia/.verify-db.env.XXXXXX")"
  trap 'rm -f "${TMP_VENV}"' EXIT
  umask 0077
  cat > "${TMP_VENV}" <<EOF
# DB-only credentials for Sinadia restore verification (never includes DJANGO_SECRET_KEY).
DJANGO_DB_NAME=${DB_NAME}
DJANGO_DB_USER=${APP_USER}
DJANGO_DB_PASSWORD=${APP_PASS}
DJANGO_DB_HOST=${DB_HOST}
DJANGO_DB_PORT=${DB_PORT}
EOF
  chown "root:${BACKUP_OS_USER}" "${TMP_VENV}"
  chmod 0640 "${TMP_VENV}"
  mv -f "${TMP_VENV}" "${VERIFY_ENV_FILE}"
  trap - EXIT

  # 9. Verify real connectivity as both sinadia_app (SCRAM via PGPASSFILE) and sinadia-backup (peer).
  TMP_PGPASS="$(mktemp /tmp/.sinadia-prov-pgpass.XXXXXX)"
  trap 'rm -f "${TMP_PGPASS}"' EXIT
  chmod 0600 "${TMP_PGPASS}"
  printf '*:%s:%s:%s:%s\n' "${DB_PORT}" "${DB_NAME}" "${APP_USER}" "${APP_PASS}" > "${TMP_PGPASS}"
  PGPASSFILE="${TMP_PGPASS}" psql -h "${DB_HOST}" -p "${DB_PORT}" -U "${APP_USER}" -d "${DB_NAME}" -At -c "SELECT current_database(), current_user;" >/dev/null
  rm -f "${TMP_PGPASS}"
  trap - EXIT

  runuser -u "${BACKUP_OS_USER}" -- psql -h "${PG_SOCKET_DIR}" -p "${DB_PORT}" -U "${BACKUP_PG_ROLE}" -d "${DB_NAME}" -At -c "SELECT current_database(), current_user;" >/dev/null
fi

echo "OK: PostgreSQL ${PG_VERSION_MAJOR} provisioned safely for database '${DB_NAME}' (app='${APP_USER}', backup='${BACKUP_PG_ROLE}')."
