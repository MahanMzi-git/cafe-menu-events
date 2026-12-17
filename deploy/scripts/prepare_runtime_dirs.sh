#!/usr/bin/env bash
# Prepare and verify Sinadia runtime directories and permissions on Ubuntu BEFORE
# starting sinadia-gunicorn.service (required under ProtectSystem=strict).
#
# Security guarantees:
# - Enforces an explicit hardcoded allowlist of canonical absolute Sinadia paths.
# - Rejects /, /etc, /usr, /var, /var/lib, /var/www, home directories, relative
#   paths, '..' segments, and any path outside the approved Sinadia roots.
# - Validates all existing parent path components and targets for symlinks BEFORE
#   performing any mkdir, chown, or chmod mutation.
# - Scans existing upload entries without following symlinks (find -P) and aborts
#   before mutating anything if any symlink is present.
# - Validates /etc/sinadia/backend.env (0640/0600) without ever printing secrets.
# - Idempotent on repeated safe runs.
set -euo pipefail

TEST_SANDBOX=""
if [[ "${1:-}" == "--test-sandbox" ]]; then
  if [[ -z "${2:-}" || $# -ne 2 ]]; then
    echo "ERROR: usage: $0 [--test-sandbox <abs-dir>]" >&2
    exit 1
  fi
  if [[ "${EUID}" -eq 0 ]]; then
    echo "ERROR: --test-sandbox is strictly forbidden when running as root" >&2
    exit 1
  fi
  TEST_SANDBOX="$2"
elif [[ $# -gt 0 ]]; then
  echo "ERROR: unexpected arguments: $*" >&2
  exit 1
fi

SINADIA_USER="${SINADIA_USER:-sinadia}"
SINADIA_GROUP="${SINADIA_GROUP:-sinadia}"
SINADIA_BACKUP_USER="${SINADIA_BACKUP_USER:-sinadia-backup}"
SINADIA_BACKUP_GROUP="${SINADIA_BACKUP_GROUP:-sinadia-backup}"
SINADIA_MAINT_GROUP="${SINADIA_MAINT_GROUP:-sinadia-maint}"
NGINX_GROUP="${NGINX_GROUP:-www-data}"

reject_forbidden_path() {
  local p="$1"
  local home_dir="${HOME:-}"
  case "${p}" in
    ""|"/"|"/bin"|"/boot"|"/dev"|"/etc"|"/home"|"/lib"|"/lib64"|"/opt"|"/proc"|"/root"|"/run"|"/sbin"|"/srv"|"/sys"|"/tmp"|"/usr"|"/var"|"/var/lib"|"/var/www")
      echo "ERROR: refusing forbidden system path: ${p}" >&2
      exit 1
      ;;
    "/home/"*|"/root/"*)
      echo "ERROR: refusing home directory path: ${p}" >&2
      exit 1
      ;;
  esac
  if [[ -n "${home_dir}" && ( "${p}" == "${home_dir}" || "${p}" == "${home_dir}/"* ) ]]; then
    echo "ERROR: refusing HOME directory path: ${p}" >&2
    exit 1
  fi
}

assert_clean_abs_path() {
  local label="$1"
  local raw="$2"
  if [[ -z "${raw}" || "${raw}" != /* ]]; then
    echo "ERROR: ${label} must be an absolute path: '${raw}'" >&2
    exit 1
  fi
  case "${raw}" in
    *"/.."|*"/../"*|".."|*"//"*)
      echo "ERROR: ${label} contains disallowed path traversal or duplicate slashes: '${raw}'" >&2
      exit 1
      ;;
  esac
  if [[ "${raw}" != "/" && "${raw}" == */ ]]; then
    echo "ERROR: ${label} must not have a trailing slash: '${raw}'" >&2
    exit 1
  fi
}

# Walk every existing component from / down to target and fail if ANY is a symlink.
assert_no_symlink_components() {
  local target="$1"
  assert_clean_abs_path "target" "${target}"
  local current=""
  local IFS='/'
  local parts=()
  read -r -a parts <<< "${target#/}"
  for seg in "${parts[@]}"; do
    [[ -z "${seg}" ]] && continue
    current="${current}/${seg}"
    if [[ -L "${current}" ]]; then
      echo "ERROR: refusing symlink path component: ${current} (while validating ${target})" >&2
      exit 1
    fi
  done
}

# R1: Allow ONLY the canonical Ubuntu 24.04 /var/lock -> /run/lock system symlink
# (or <TEST_SANDBOX>/var/lock -> <TEST_SANDBOX>/run/lock in sandboxed tests);
# reject every other symlink component.
normalize_lock_path_allow_ubuntu_var_lock() {
  local raw="$1"
  assert_clean_abs_path "lock path" "${raw}"
  if [[ -n "${TEST_SANDBOX}" ]]; then
    local sb_var_lock="${TEST_SANDBOX}/var/lock"
    local sb_run_lock="${TEST_SANDBOX}/run/lock"
    if [[ "${raw}" == "${sb_var_lock}" || "${raw}" == "${sb_var_lock}/"* ]]; then
      if [[ -L "${sb_var_lock}" ]]; then
        local resolved_sb=""
        resolved_sb="$(realpath -e -- "${sb_var_lock}" 2>/dev/null || true)"
        local expected_sb=""
        expected_sb="$(realpath -m -- "${sb_run_lock}" 2>/dev/null || true)"
        if [[ -z "${resolved_sb}" || "${resolved_sb}" != "${expected_sb}" ]]; then
          echo "ERROR: refusing unexpected sandbox /var/lock symlink target: '${sb_var_lock}' -> '${resolved_sb}'" >&2
          exit 1
        fi
        raw="${sb_run_lock}${raw#"${sb_var_lock}"}"
      fi
    fi
  else
    if [[ "${raw}" == "/var/lock" || "${raw}" == "/var/lock/"* ]]; then
      if [[ -L "/var/lock" ]]; then
        local resolved_sys=""
        resolved_sys="$(realpath -e -- /var/lock 2>/dev/null || true)"
        if [[ "${resolved_sys}" != "/run/lock" ]]; then
          echo "ERROR: refusing unexpected /var/lock symlink target: '/var/lock' -> '${resolved_sys}' (expected '/run/lock')" >&2
          exit 1
        fi
        raw="/run/lock${raw#/var/lock}"
      fi
    fi
  fi
  assert_no_symlink_components "${raw}"
  printf '%s' "${raw}"
}

assert_dir_or_absent() {
  local dir_path="$1"
  assert_no_symlink_components "${dir_path}"
  if [[ -e "${dir_path}" && ! -d "${dir_path}" ]]; then
    echo "ERROR: expected directory but found non-directory: ${dir_path}" >&2
    exit 1
  fi
}

if [[ -n "${TEST_SANDBOX}" ]]; then
  assert_clean_abs_path "TEST_SANDBOX" "${TEST_SANDBOX}"
  reject_forbidden_path "${TEST_SANDBOX}"
  assert_no_symlink_components "${TEST_SANDBOX}"
  if [[ ! -d "${TEST_SANDBOX}" ]]; then
    echo "ERROR: test sandbox directory does not exist: ${TEST_SANDBOX}" >&2
    exit 1
  fi
  ALLOWED_STATE_ROOT="${TEST_SANDBOX}/var/lib/sinadia"
  ALLOWED_WWW_ROOT="${TEST_SANDBOX}/var/www/sinadia"
  ALLOWED_CERTBOT_ROOT="${TEST_SANDBOX}/var/www/certbot"
  ALLOWED_BACKUP_ROOT="${TEST_SANDBOX}/var/backups/sinadia"
  ALLOWED_LOCK_DIR="${TEST_SANDBOX}/var/lock/sinadia"
  ALLOWED_ENV_FILE="${TEST_SANDBOX}/etc/sinadia/backend.env"
  ALLOWED_VERIFY_ENV_FILE="${TEST_SANDBOX}/etc/sinadia/verify-db.env"
else
  ALLOWED_STATE_ROOT="/var/lib/sinadia"
  ALLOWED_WWW_ROOT="/var/www/sinadia"
  ALLOWED_CERTBOT_ROOT="/var/www/certbot"
  ALLOWED_BACKUP_ROOT="/var/backups/sinadia"
  ALLOWED_LOCK_DIR="/var/lock/sinadia"
  ALLOWED_ENV_FILE="/etc/sinadia/backend.env"
  ALLOWED_VERIFY_ENV_FILE="/etc/sinadia/verify-db.env"
fi

STATE_ROOT="${SINADIA_STATE_ROOT:-${ALLOWED_STATE_ROOT}}"
WWW_ROOT="${SINADIA_WWW_ROOT:-${ALLOWED_WWW_ROOT}}"
CERTBOT_ROOT="${SINADIA_CERTBOT_ROOT:-${ALLOWED_CERTBOT_ROOT}}"
BACKUP_ROOT="${SINADIA_BACKUP_ROOT:-${ALLOWED_BACKUP_ROOT}}"
LOCK_DIR="${SINADIA_LOCK_DIR:-${ALLOWED_LOCK_DIR}}"
ENV_FILE="${SINADIA_ENV_FILE:-${ALLOWED_ENV_FILE}}"
VERIFY_ENV_FILE="${SINADIA_VERIFY_ENV_FILE:-${ALLOWED_VERIFY_ENV_FILE}}"

# Enforce strict canonical allowlist BEFORE any root/user checks or filesystem mutations.
enforce_allowlisted_path() {
  local var_name="$1"
  local actual="$2"
  local allowed="$3"
  assert_clean_abs_path "${var_name}" "${actual}"
  reject_forbidden_path "${actual}"
  if [[ "${actual}" != "${allowed}" ]]; then
    echo "ERROR: ${var_name} ('${actual}') is outside the approved Sinadia allowlist (expected '${allowed}')" >&2
    exit 1
  fi
}

enforce_allowlisted_path "SINADIA_STATE_ROOT" "${STATE_ROOT}" "${ALLOWED_STATE_ROOT}"
enforce_allowlisted_path "SINADIA_WWW_ROOT" "${WWW_ROOT}" "${ALLOWED_WWW_ROOT}"
enforce_allowlisted_path "SINADIA_CERTBOT_ROOT" "${CERTBOT_ROOT}" "${ALLOWED_CERTBOT_ROOT}"
enforce_allowlisted_path "SINADIA_BACKUP_ROOT" "${BACKUP_ROOT}" "${ALLOWED_BACKUP_ROOT}"
enforce_allowlisted_path "SINADIA_LOCK_DIR" "${LOCK_DIR}" "${ALLOWED_LOCK_DIR}"
enforce_allowlisted_path "SINADIA_ENV_FILE" "${ENV_FILE}" "${ALLOWED_ENV_FILE}"
enforce_allowlisted_path "SINADIA_VERIFY_ENV_FILE" "${VERIFY_ENV_FILE}" "${ALLOWED_VERIFY_ENV_FILE}"

MEDIA_ROOT="${STATE_ROOT}/media"
UPLOADS_ROOT="${MEDIA_ROOT}/uploads"
QUARANTINE_ROOT="${STATE_ROOT}/quarantine"
BACKUP_RELEASES_ROOT="${BACKUP_ROOT}/releases"
BACKUP_STAGING_ROOT="${BACKUP_ROOT}/staging"
LOCK_DIR="$(normalize_lock_path_allow_ubuntu_var_lock "${LOCK_DIR}")"
LOCK_FILE="$(normalize_lock_path_allow_ubuntu_var_lock "${LOCK_DIR}/maintenance.lock")"

if [[ -z "${TEST_SANDBOX}" ]]; then
  if [[ "${EUID}" -ne 0 ]]; then
    echo "ERROR: prepare_runtime_dirs.sh must run as root" >&2
    exit 1
  fi
  id -u "${SINADIA_USER}" >/dev/null 2>&1 || { echo "ERROR: user '${SINADIA_USER}' does not exist" >&2; exit 1; }
  getent group "${SINADIA_GROUP}" >/dev/null 2>&1 || { echo "ERROR: group '${SINADIA_GROUP}' does not exist" >&2; exit 1; }
  id -u "${SINADIA_BACKUP_USER}" >/dev/null 2>&1 || { echo "ERROR: user '${SINADIA_BACKUP_USER}' does not exist" >&2; exit 1; }
  getent group "${SINADIA_BACKUP_GROUP}" >/dev/null 2>&1 || { echo "ERROR: group '${SINADIA_BACKUP_GROUP}' does not exist" >&2; exit 1; }
  getent group "${SINADIA_MAINT_GROUP}" >/dev/null 2>&1 || { echo "ERROR: group '${SINADIA_MAINT_GROUP}' does not exist" >&2; exit 1; }
  getent group "${NGINX_GROUP}" >/dev/null 2>&1 || { echo "ERROR: group '${NGINX_GROUP}' does not exist" >&2; exit 1; }
fi

# --- Pre-flight validation (ZERO mutations allowed before all checks pass) ---
for target_dir in \
  "${STATE_ROOT}" \
  "${MEDIA_ROOT}" \
  "${UPLOADS_ROOT}" \
  "${QUARANTINE_ROOT}" \
  "${BACKUP_ROOT}" \
  "${BACKUP_RELEASES_ROOT}" \
  "${BACKUP_STAGING_ROOT}" \
  "${LOCK_DIR}" \
  "${WWW_ROOT}" \
  "${WWW_ROOT}/public" \
  "${WWW_ROOT}/admin-site" \
  "${WWW_ROOT}/admin-site/admin" \
  "${CERTBOT_ROOT}"; do
  assert_dir_or_absent "${target_dir}"
done

assert_no_symlink_components "${LOCK_FILE}"
if [[ -e "${LOCK_FILE}" && ( ! -f "${LOCK_FILE}" || -L "${LOCK_FILE}" ) ]]; then
  echo "ERROR: maintenance lock path exists and is not a regular file: ${LOCK_FILE}" >&2
  exit 1
fi

# Reject any symlink inside existing uploads tree BEFORE any chown/chmod.
if [[ -d "${UPLOADS_ROOT}" ]]; then
  symlink_hit="$(find -P "${UPLOADS_ROOT}" -mindepth 1 -type l -print -quit)"
  if [[ -n "${symlink_hit}" ]]; then
    echo "ERROR: symlink found inside uploads: ${symlink_hit}" >&2
    exit 1
  fi
fi

# Validate environment file presence, non-symlink components, and private permissions (never prints contents).
assert_no_symlink_components "${ENV_FILE}"
if [[ ! -f "${ENV_FILE}" || -L "${ENV_FILE}" ]]; then
  echo "ERROR: required environment file missing or is a symlink: ${ENV_FILE}" >&2
  exit 1
fi
env_mode="$(stat -c '%a' "${ENV_FILE}")"
if [[ "${env_mode}" != "640" && "${env_mode}" != "600" ]]; then
  if [[ -n "${TEST_SANDBOX}" && "${SINADIA_TEST_ALLOW_NTFS_MODE:-0}" == "1" ]]; then
    : # Windows NTFS test sandbox cannot represent POSIX 0640/0600 mode bits in stat(1).
  else
    echo "ERROR: ${ENV_FILE} must have mode 0640 or 0600 (found ${env_mode})" >&2
    exit 1
  fi
fi

# --- Mutations (only reached after all allowlist & symlink checks succeed) ---
ensure_dir() {
  local dir_path="$1"
  local owner="$2"
  local mode="$3"
  assert_dir_or_absent "${dir_path}"
  mkdir -p "${dir_path}"
  assert_no_symlink_components "${dir_path}"
  if [[ -z "${TEST_SANDBOX}" ]]; then
    chown -h "${owner}" "${dir_path}"
  fi
  chmod "${mode}" "${dir_path}"
}

# 1. Parent state root: traverse-only (x) for www-data, no directory listing (0751).
ensure_dir "${STATE_ROOT}" "root:${SINADIA_GROUP}" "0751"

# 2. Public media root & uploads: setgid (2750) sinadia:www-data so dynamic YYYY/MM
#    subdirectories and uploaded files inherit group www-data cleanly.
ensure_dir "${MEDIA_ROOT}" "${SINADIA_USER}:${NGINX_GROUP}" "2750"
ensure_dir "${UPLOADS_ROOT}" "${SINADIA_USER}:${NGINX_GROUP}" "2750"

# Safely normalize existing non-symlink subdirectories and files ONLY inside UPLOADS_ROOT.
if [[ -z "${TEST_SANDBOX}" ]]; then
  find -P "${UPLOADS_ROOT}" -mindepth 1 -type d -exec chown -h "${SINADIA_USER}:${NGINX_GROUP}" {} + -exec chmod 2750 {} +
  find -P "${UPLOADS_ROOT}" -mindepth 1 -type f -exec chown -h "${SINADIA_USER}:${NGINX_GROUP}" {} + -exec chmod 0640 {} +
else
  find -P "${UPLOADS_ROOT}" -mindepth 1 -type d -exec chmod 2750 {} +
  find -P "${UPLOADS_ROOT}" -mindepth 1 -type f -exec chmod 0640 {} +
fi

# 3. External quarantine: strictly private to sinadia:sinadia (0700) — unreadable by www-data.
ensure_dir "${QUARANTINE_ROOT}" "${SINADIA_USER}:${SINADIA_GROUP}" "0700"

# 4. Private backup storage: strictly isolated to sinadia-backup:sinadia-backup (0700) —
#    inaccessible to Gunicorn (sinadia) and Nginx (www-data).
ensure_dir "${BACKUP_ROOT}" "${SINADIA_BACKUP_USER}:${SINADIA_BACKUP_GROUP}" "0700"
ensure_dir "${BACKUP_RELEASES_ROOT}" "${SINADIA_BACKUP_USER}:${SINADIA_BACKUP_GROUP}" "0700"
ensure_dir "${BACKUP_STAGING_ROOT}" "${SINADIA_BACKUP_USER}:${SINADIA_BACKUP_GROUP}" "0700"

# 5. Protected maintenance lock directory (0750 root:sinadia-maint) and pre-created lock inode
#    (0660 root:sinadia-maint) so neither sinadia nor sinadia-backup can unlink or replace it.
ensure_dir "${LOCK_DIR}" "root:${SINADIA_MAINT_GROUP}" "0750"
assert_no_symlink_components "${LOCK_FILE}"
if [[ ! -f "${LOCK_FILE}" ]]; then
  if [[ -z "${TEST_SANDBOX}" ]]; then
    install -o root -g "${SINADIA_MAINT_GROUP}" -m 0660 /dev/null "${LOCK_FILE}"
  else
    : > "${LOCK_FILE}"
    chmod 0660 "${LOCK_FILE}"
  fi
else
  if [[ -z "${TEST_SANDBOX}" ]]; then
    chown -h "root:${SINADIA_MAINT_GROUP}" "${LOCK_FILE}"
  fi
  chmod 0660 "${LOCK_FILE}"
fi

# Validate verify-db.env if present (contains DB-only credentials for restore verification, never DJANGO_SECRET_KEY).
if [[ -e "${VERIFY_ENV_FILE}" || -L "${VERIFY_ENV_FILE}" ]]; then
  assert_no_symlink_components "${VERIFY_ENV_FILE}"
  if [[ ! -f "${VERIFY_ENV_FILE}" || -L "${VERIFY_ENV_FILE}" ]]; then
    echo "ERROR: verify-db env file is not a regular file: ${VERIFY_ENV_FILE}" >&2
    exit 1
  fi
  verify_env_mode="$(stat -c '%a' "${VERIFY_ENV_FILE}")"
  if [[ "${verify_env_mode}" != "640" && "${verify_env_mode}" != "600" ]]; then
    if [[ -n "${TEST_SANDBOX}" && "${SINADIA_TEST_ALLOW_NTFS_MODE:-0}" == "1" ]]; then
      :
    else
      echo "ERROR: ${VERIFY_ENV_FILE} must have mode 0640 or 0600 (found ${verify_env_mode})" >&2
      exit 1
    fi
  fi
fi

# 6. Static web roots & ACME challenge directory (approved root-owned paths only).
ensure_dir "${WWW_ROOT}" "root:${NGINX_GROUP}" "0755"
ensure_dir "${WWW_ROOT}/public" "root:${NGINX_GROUP}" "0755"
ensure_dir "${WWW_ROOT}/admin-site" "root:${NGINX_GROUP}" "0755"
ensure_dir "${WWW_ROOT}/admin-site/admin" "root:${NGINX_GROUP}" "0755"
ensure_dir "${CERTBOT_ROOT}" "root:${NGINX_GROUP}" "0755"

echo "OK: Sinadia runtime directories and permissions verified."
