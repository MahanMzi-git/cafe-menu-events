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
  ALLOWED_ENV_FILE="${TEST_SANDBOX}/etc/sinadia/backend.env"
else
  ALLOWED_STATE_ROOT="/var/lib/sinadia"
  ALLOWED_WWW_ROOT="/var/www/sinadia"
  ALLOWED_CERTBOT_ROOT="/var/www/certbot"
  ALLOWED_ENV_FILE="/etc/sinadia/backend.env"
fi

STATE_ROOT="${SINADIA_STATE_ROOT:-${ALLOWED_STATE_ROOT}}"
WWW_ROOT="${SINADIA_WWW_ROOT:-${ALLOWED_WWW_ROOT}}"
CERTBOT_ROOT="${SINADIA_CERTBOT_ROOT:-${ALLOWED_CERTBOT_ROOT}}"
ENV_FILE="${SINADIA_ENV_FILE:-${ALLOWED_ENV_FILE}}"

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
enforce_allowlisted_path "SINADIA_ENV_FILE" "${ENV_FILE}" "${ALLOWED_ENV_FILE}"

MEDIA_ROOT="${STATE_ROOT}/media"
UPLOADS_ROOT="${MEDIA_ROOT}/uploads"
QUARANTINE_ROOT="${STATE_ROOT}/quarantine"

if [[ -z "${TEST_SANDBOX}" ]]; then
  if [[ "${EUID}" -ne 0 ]]; then
    echo "ERROR: prepare_runtime_dirs.sh must run as root" >&2
    exit 1
  fi
  id -u "${SINADIA_USER}" >/dev/null 2>&1 || { echo "ERROR: user '${SINADIA_USER}' does not exist" >&2; exit 1; }
  getent group "${SINADIA_GROUP}" >/dev/null 2>&1 || { echo "ERROR: group '${SINADIA_GROUP}' does not exist" >&2; exit 1; }
  getent group "${NGINX_GROUP}" >/dev/null 2>&1 || { echo "ERROR: group '${NGINX_GROUP}' does not exist" >&2; exit 1; }
fi

# --- Pre-flight validation (ZERO mutations allowed before all checks pass) ---
for target_dir in \
  "${STATE_ROOT}" \
  "${MEDIA_ROOT}" \
  "${UPLOADS_ROOT}" \
  "${QUARANTINE_ROOT}" \
  "${WWW_ROOT}" \
  "${WWW_ROOT}/public" \
  "${WWW_ROOT}/admin-site" \
  "${WWW_ROOT}/admin-site/admin" \
  "${CERTBOT_ROOT}"; do
  assert_dir_or_absent "${target_dir}"
done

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

# 4. Static web roots & ACME challenge directory (approved root-owned paths only).
ensure_dir "${WWW_ROOT}" "root:${NGINX_GROUP}" "0755"
ensure_dir "${WWW_ROOT}/public" "root:${NGINX_GROUP}" "0755"
ensure_dir "${WWW_ROOT}/admin-site" "root:${NGINX_GROUP}" "0755"
ensure_dir "${WWW_ROOT}/admin-site/admin" "root:${NGINX_GROUP}" "0755"
ensure_dir "${CERTBOT_ROOT}" "root:${NGINX_GROUP}" "0755"

echo "OK: Sinadia runtime directories and permissions verified."
