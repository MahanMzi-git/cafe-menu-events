#!/usr/bin/env bash
# Build Sinadia Public Mode B (base: /) and Admin Mode B (base: /admin/) production
# static bundles into a unified single-origin layout without modifying GitHub Pages
# build defaults or .github/workflows/pages.yml.
#
# Safety guarantees:
# - Canonicalizes and validates OUTPUT_ROOT BEFORE any build or rm -rf.
# - Refuses filesystem roots, system directories, HOME, REPO_ROOT, parent
#   directories, symlinked roots/children, and any path outside the dedicated
#   approved build-output allowlist (${REPO_ROOT}/.tmp-prod-www[/...] or /var/www/sinadia).
# - Deletes ONLY its own generated public/ and admin-site/admin/ subdirectories.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
REPO_ROOT_CANON="$(realpath -m -- "${REPO_ROOT}")"
APPROVED_LOCAL_ROOT="${REPO_ROOT_CANON}/.tmp-prod-www"
APPROVED_PROD_ROOT="/var/www/sinadia"

RAW_OUTPUT_ROOT="${1:-${APPROVED_LOCAL_ROOT}}"

if [[ -z "${RAW_OUTPUT_ROOT}" || "${RAW_OUTPUT_ROOT}" != /* ]]; then
  echo "ERROR: OUTPUT_ROOT must be a non-empty absolute path: '${RAW_OUTPUT_ROOT}'" >&2
  exit 1
fi

case "${RAW_OUTPUT_ROOT}" in
  *"/.."|*"/../"*|".."|*"//"*)
    echo "ERROR: OUTPUT_ROOT contains disallowed path traversal or duplicate slashes: '${RAW_OUTPUT_ROOT}'" >&2
    exit 1
    ;;
esac

# Validate EVERY existing component of the raw absolute path BEFORE canonicalization,
# rejecting any symlinked parent directory or symlinked final target.
assert_no_symlink_components() {
  local target="$1"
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

assert_no_symlink_components "${RAW_OUTPUT_ROOT}"

OUTPUT_ROOT="$(realpath -m -- "${RAW_OUTPUT_ROOT}")"

# Reject filesystem roots, system directories, HOME, REPO_ROOT, and ancestors of REPO_ROOT.
case "${OUTPUT_ROOT}" in
  ""|"/"|"/bin"|"/boot"|"/dev"|"/etc"|"/home"|"/lib"|"/lib64"|"/opt"|"/proc"|"/root"|"/run"|"/sbin"|"/srv"|"/sys"|"/tmp"|"/usr"|"/var"|"/var/lib"|"/var/www")
    echo "ERROR: refusing unsafe system OUTPUT_ROOT: ${OUTPUT_ROOT}" >&2
    exit 1
    ;;
  "/home/"*|"/root/"*)
    echo "ERROR: refusing home directory OUTPUT_ROOT: ${OUTPUT_ROOT}" >&2
    exit 1
    ;;
esac

if [[ -n "${HOME:-}" ]]; then
  HOME_CANON="$(realpath -m -- "${HOME}")"
  if [[ "${OUTPUT_ROOT}" == "${HOME_CANON}" || "${OUTPUT_ROOT}" == "${HOME_CANON}/"* ]]; then
    # Allow only if REPO_ROOT itself is inside HOME and OUTPUT_ROOT is inside APPROVED_LOCAL_ROOT.
    if [[ "${OUTPUT_ROOT}" != "${APPROVED_LOCAL_ROOT}" && "${OUTPUT_ROOT}" != "${APPROVED_LOCAL_ROOT}/"* ]]; then
      echo "ERROR: refusing HOME OUTPUT_ROOT outside ${APPROVED_LOCAL_ROOT}: ${OUTPUT_ROOT}" >&2
      exit 1
    fi
  fi
fi

if [[ "${OUTPUT_ROOT}" == "${REPO_ROOT_CANON}" || "${REPO_ROOT_CANON}" == "${OUTPUT_ROOT}/"* ]]; then
  echo "ERROR: refusing repository root or ancestor directory as OUTPUT_ROOT: ${OUTPUT_ROOT}" >&2
  exit 1
fi

# Enforce explicit allowlist: ONLY ${REPO_ROOT}/.tmp-prod-www[/...] or /var/www/sinadia.
if [[ "${OUTPUT_ROOT}" != "${APPROVED_LOCAL_ROOT}" \
   && "${OUTPUT_ROOT}" != "${APPROVED_LOCAL_ROOT}/"* \
   && "${OUTPUT_ROOT}" != "${APPROVED_PROD_ROOT}" ]]; then
  echo "ERROR: OUTPUT_ROOT ('${OUTPUT_ROOT}') is outside approved build-output roots ('${APPROVED_LOCAL_ROOT}' or '${APPROVED_PROD_ROOT}')" >&2
  exit 1
fi

# Validate that no existing parent component or target path is a symlink or non-directory.
assert_safe_dir_path() {
  local target="$1"
  local current=""
  local IFS='/'
  local parts=()
  read -r -a parts <<< "${target#/}"
  for seg in "${parts[@]}"; do
    [[ -z "${seg}" ]] && continue
    current="${current}/${seg}"
    if [[ -L "${current}" ]]; then
      echo "ERROR: refusing symlink path component: ${current}" >&2
      exit 1
    fi
  done
  if [[ -e "${target}" && ! -d "${target}" ]]; then
    echo "ERROR: refusing non-directory pre-existing path: ${target}" >&2
    exit 1
  fi
}

PUBLIC_OUT="${OUTPUT_ROOT}/public"
ADMIN_SITE_OUT="${OUTPUT_ROOT}/admin-site"
ADMIN_OUT="${ADMIN_SITE_OUT}/admin"

assert_safe_dir_path "${OUTPUT_ROOT}"
assert_safe_dir_path "${PUBLIC_OUT}"
assert_safe_dir_path "${ADMIN_SITE_OUT}"
assert_safe_dir_path "${ADMIN_OUT}"

command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "ERROR: npm is required" >&2; exit 1; }

if [[ ! -d "${REPO_ROOT}/node_modules" ]]; then
  echo "ERROR: root node_modules missing; run 'npm ci' first" >&2
  exit 1
fi
if [[ ! -d "${REPO_ROOT}/admin-panel/node_modules" ]]; then
  echo "ERROR: admin-panel/node_modules missing; run 'npm ci --prefix admin-panel' first" >&2
  exit 1
fi

echo "==> Building Public frontend Mode B (base=/, VITE_API_BASE_URL=/api/v1)"
(
  cd "${REPO_ROOT}"
  VITE_API_BASE_URL=/api/v1 npm run build
)

echo "==> Building Admin Panel Mode B (base=/admin/, VITE_ADMIN_API_BASE_URL=/api/v1)"
(
  cd "${REPO_ROOT}/admin-panel"
  VITE_ADMIN_API_BASE_URL=/api/v1 npx vite build --configLoader runner --base=/admin/
)

echo "==> Staging unified single-origin output at ${OUTPUT_ROOT}"
# Re-verify child paths right before removing ONLY our own generated public/ and admin-site/admin/ directories.
assert_safe_dir_path "${OUTPUT_ROOT}"
assert_safe_dir_path "${PUBLIC_OUT}"
assert_safe_dir_path "${ADMIN_SITE_OUT}"
assert_safe_dir_path "${ADMIN_OUT}"

rm -rf "${PUBLIC_OUT}" "${ADMIN_OUT}"
mkdir -p "${PUBLIC_OUT}" "${ADMIN_OUT}"
cp -a "${REPO_ROOT}/dist/." "${PUBLIC_OUT}/"
cp -a "${REPO_ROOT}/admin-panel/dist/." "${ADMIN_OUT}/"

test -f "${PUBLIC_OUT}/index.html"
test -f "${PUBLIC_OUT}/menu.html"
test -f "${PUBLIC_OUT}/events.html"
test -f "${PUBLIC_OUT}/shop.html"
test -f "${ADMIN_OUT}/index.html"
grep -q '"/admin/assets/' "${ADMIN_OUT}/index.html"

echo "OK: Production bundles built at ${OUTPUT_ROOT}"
