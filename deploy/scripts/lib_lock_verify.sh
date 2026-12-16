#!/usr/bin/env bash
# Shared R1/R8 maintenance-lock path normalization, permission validation,
# and non-spoofable FD 9 flock ownership verification (PR07 Phase 7.3).
#
# R1 Policy:
# - Standard Ubuntu 24.04 exposes /var/lock as a symlink to /run/lock.
# - ONLY that exact system symlink (/var/lock -> /run/lock, or
#   <SANDBOX>/var/lock -> <SANDBOX>/run/lock in sandboxed tests) is permitted.
# - Every other symlink component in the resolved lock path is rejected.
# - On POSIX (unless SINADIA_TEST_ALLOW_NTFS_MODE=1), validates directory mode
#   0750 (never world-accessible or www-data) and lock file mode 0660 (regular,
#   non-symlink, never world-accessible or www-data).
#
# R8 Policy:
# - Verifies FD 9 is open AND fstat(9) is a regular file whose (st_dev, st_ino)
#   matches the resolved approved lock file AND an independent probe open()
#   attempting LOCK_EX|LOCK_NB fails with EWOULDBLOCK (proving an exclusive
#   kernel flock is actively held on that exact inode).

sinadia_resolve_safe_lock_path() {
  local raw_path="$1"
  local sandbox_root="${SINADIA_LOCK_SANDBOX_ROOT:-}"
  if [[ -z "${raw_path}" || "${raw_path}" != /* ]]; then
    echo "ERROR: maintenance lock path must be an absolute path: '${raw_path}'" >&2
    return 1
  fi
  case "${raw_path}" in
    *"/.."|*"/../"*|".."|*"//"*)
      echo "ERROR: maintenance lock path contains disallowed traversal or duplicate slashes: '${raw_path}'" >&2
      return 1
      ;;
  esac

  local normalized="${raw_path}"
  if [[ -n "${sandbox_root}" ]]; then
    local sb_var_lock="${sandbox_root}/var/lock"
    local sb_run_lock="${sandbox_root}/run/lock"
    if [[ "${normalized}" == "${sb_var_lock}" || "${normalized}" == "${sb_var_lock}/"* ]]; then
      if [[ -L "${sb_var_lock}" ]]; then
        local resolved_sb=""
        resolved_sb="$(realpath -e -- "${sb_var_lock}" 2>/dev/null || true)"
        local expected_sb=""
        expected_sb="$(realpath -m -- "${sb_run_lock}" 2>/dev/null || true)"
        if [[ -z "${resolved_sb}" || "${resolved_sb}" != "${expected_sb}" ]]; then
          echo "ERROR: refusing unexpected sandbox /var/lock symlink target: '${sb_var_lock}' -> '${resolved_sb}'" >&2
          return 1
        fi
        normalized="${sb_run_lock}${normalized#"${sb_var_lock}"}"
      fi
    fi
  else
    if [[ "${normalized}" == "/var/lock" || "${normalized}" == "/var/lock/"* ]]; then
      if [[ -L "/var/lock" ]]; then
        local resolved_sys=""
        resolved_sys="$(realpath -e -- /var/lock 2>/dev/null || true)"
        if [[ "${resolved_sys}" != "/run/lock" ]]; then
          echo "ERROR: refusing unexpected /var/lock symlink target: '/var/lock' -> '${resolved_sys}' (expected '/run/lock')" >&2
          return 1
        fi
        normalized="/run/lock${normalized#/var/lock}"
      fi
    fi
  fi

  # Walk every existing component of the normalized path and reject ANY symlink.
  local current=""
  local IFS='/'
  local parts=()
  read -r -a parts <<< "${normalized#/}"
  for seg in "${parts[@]}"; do
    [[ -z "${seg}" ]] && continue
    current="${current}/${seg}"
    if [[ -L "${current}" ]]; then
      echo "ERROR: refusing symlink path component in lock path: ${current} (normalized from ${raw_path})" >&2
      return 1
    fi
  done

  printf '%s' "${normalized}"
}

sinadia_validate_lock_perms() {
  local resolved_lock="$1"
  local lock_dir
  lock_dir="$(dirname -- "${resolved_lock}")"

  if [[ ! -d "${lock_dir}" || -L "${lock_dir}" ]]; then
    echo "ERROR: maintenance lock directory missing or is a symlink: ${lock_dir}" >&2
    return 1
  fi
  if [[ ! -f "${resolved_lock}" || -L "${resolved_lock}" ]]; then
    echo "ERROR: pre-provisioned maintenance lock file missing or not a regular file: ${resolved_lock}" >&2
    return 1
  fi

  if [[ "${SINADIA_TEST_ALLOW_NTFS_MODE:-0}" == "1" ]]; then
    return 0
  fi

  local dir_mode file_mode dir_owner file_owner dir_group file_group file_nlink
  dir_mode="$(stat -c '%a' "${lock_dir}")"
  file_mode="$(stat -c '%a' "${resolved_lock}")"
  dir_owner="$(stat -c '%U' "${lock_dir}")"
  file_owner="$(stat -c '%U' "${resolved_lock}")"
  dir_group="$(stat -c '%G' "${lock_dir}")"
  file_group="$(stat -c '%G' "${resolved_lock}")"
  file_nlink="$(stat -c '%h' "${resolved_lock}")"

  if [[ "${dir_group}" == "www-data" || "${file_group}" == "www-data" ]]; then
    echo "ERROR: maintenance lock must never be owned by group www-data" >&2
    return 1
  fi
  if [[ "${dir_mode}" != "750" ]]; then
    echo "ERROR: maintenance lock directory '${lock_dir}' must have mode 0750 (found ${dir_mode})" >&2
    return 1
  fi
  if [[ "${file_mode}" != "660" ]]; then
    echo "ERROR: maintenance lock file '${resolved_lock}' must have mode 0660 (found ${file_mode})" >&2
    return 1
  fi
  if [[ "${file_nlink}" != "1" ]]; then
    echo "ERROR: refusing hard-linked maintenance lock file '${resolved_lock}' (nlink=${file_nlink})" >&2
    return 1
  fi

  # R1: Unconditionally enforce owner:group in production (never gated on an optional env var).
  # In isolated sandbox tests (SINADIA_LOCK_SANDBOX_ROOT set), expected owner/group may be
  # explicitly set via SINADIA_TEST_LOCK_OWNER / SINADIA_TEST_LOCK_GROUP.
  local expected_owner="root"
  local expected_group="${SINADIA_MAINT_GROUP:-sinadia-maint}"
  if [[ -n "${SINADIA_LOCK_SANDBOX_ROOT:-}" ]]; then
    expected_owner="${SINADIA_TEST_LOCK_OWNER:-$(id -un)}"
    expected_group="${SINADIA_TEST_LOCK_GROUP:-$(id -gn)}"
  fi
  if [[ "${dir_owner}" != "${expected_owner}" || "${dir_group}" != "${expected_group}" ]]; then
    echo "ERROR: maintenance lock directory '${lock_dir}' ownership must be ${expected_owner}:${expected_group} (found ${dir_owner}:${dir_group})" >&2
    return 1
  fi
  if [[ "${file_owner}" != "${expected_owner}" || "${file_group}" != "${expected_group}" ]]; then
    echo "ERROR: maintenance lock file '${resolved_lock}' ownership must be ${expected_owner}:${expected_group} (found ${file_owner}:${file_group})" >&2
    return 1
  fi
}

sinadia_is_windows_msys_runtime() {
  local os_name=""
  os_name="$(uname -s 2>/dev/null || true)"
  case "${os_name}" in
    MSYS_NT-*|MINGW32_NT-*|MINGW64_NT-*)
      return 0
      ;;
    Linux|Darwin|FreeBSD|OpenBSD|NetBSD|CYGWIN_NT-*)
      return 1
      ;;
    *)
      echo "ERROR: unrecognized or ambiguous platform '${os_name}' (fail closed)" >&2
      return 2
      ;;
  esac
}

sinadia_assert_maintenance_lock_held() {
  local raw_lock="${SINADIA_MAINTENANCE_LOCK_FILE:-/var/lock/sinadia/maintenance.lock}"
  local py_bin="${SINADIA_PYTHON_BIN:-python3}"
  local resolved_lock=""
  resolved_lock="$(sinadia_resolve_safe_lock_path "${raw_lock}")" || return 1
  sinadia_validate_lock_perms "${resolved_lock}" || return 1

  # R8: Positively identify Windows MSYS/MinGW runtime via `uname -s` ONLY
  # (never via `command -v cygpath`, which could exist on Linux). Fail closed on ambiguous OS.
  local plat_rc=0
  sinadia_is_windows_msys_runtime || plat_rc=$?
  if [[ "${plat_rc}" -eq 2 ]]; then
    return 1
  fi
  if [[ "${plat_rc}" -eq 0 ]]; then
    if ! { true >&9; } 2>/dev/null; then
      echo "ERROR: maintenance lock FD 9 is not open" >&2
      return 1
    fi
    local fd9_type fd9_id exp_id
    fd9_type="$(stat -L -c '%F' /dev/fd/9 2>/dev/null || true)"
    if [[ "${fd9_type}" != "regular file" && "${fd9_type}" != "regular empty file" ]]; then
      echo "ERROR: maintenance lock FD 9 is not a regular file (found '${fd9_type}')" >&2
      return 1
    fi
    fd9_id="$(stat -L -c '%d:%i' /dev/fd/9 2>/dev/null || true)"
    exp_id="$(stat -c '%d:%i' "${resolved_lock}" 2>/dev/null || true)"
    if [[ -z "${fd9_id}" || "${fd9_id}" != "${exp_id}" ]]; then
      echo "ERROR: FD 9 inode (${fd9_id}) does not match approved lock '${resolved_lock}' (${exp_id})" >&2
      return 1
    fi
    return 0
  fi

  # POSIX / Ubuntu production & CI: ALWAYS execute full Python fstat(9) + (dev, ino) +
  # nlink==1 + independent LOCK_SH|LOCK_NB fcntl.flock exclusive-lock verification.
  "${py_bin}" - "${resolved_lock}" <<'PY'
import errno
import os
import stat
import sys

expected_path = sys.argv[1]
try:
    st9 = os.fstat(9)
except OSError as exc:
    raise SystemExit(f"ERROR: maintenance lock FD 9 is not open: {exc}")

if not stat.S_ISREG(st9.st_mode):
    raise SystemExit("ERROR: maintenance lock FD 9 is not a regular file (spoofed or invalid FD)")

try:
    st_exp = os.stat(expected_path, follow_symlinks=False)
except OSError as exc:
    raise SystemExit(f"ERROR: cannot stat approved maintenance lock '{expected_path}': {exc}")

if (st9.st_dev, st9.st_ino) != (st_exp.st_dev, st_exp.st_ino):
    raise SystemExit(
        f"ERROR: FD 9 inode ({st9.st_dev}:{st9.st_ino}) does not match approved lock '{expected_path}' ({st_exp.st_dev}:{st_exp.st_ino})"
    )
if st9.st_nlink != 1:
    raise SystemExit(f"ERROR: refusing hard-linked maintenance lock inode (nlink={st9.st_nlink})")

try:
    import fcntl
except ImportError:
    raise SystemExit("ERROR: POSIX fcntl is required to prove exclusive flock ownership")

# R8: Probe with LOCK_SH | LOCK_NB on a brand-new open file description.
# - If FD 9 truly holds an EXCLUSIVE lock (LOCK_EX), LOCK_SH|LOCK_NB MUST fail with EWOULDBLOCK.
# - If FD 9 holds only a SHARED lock (LOCK_SH) or is unlocked, LOCK_SH|LOCK_NB succeeds -> FAIL CLOSED!
probe_fd = os.open(expected_path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
try:
    try:
        fcntl.flock(probe_fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
    except OSError as exc:
        if exc.errno in (errno.EACCES, errno.EAGAIN, errno.EWOULDBLOCK):
            sys.exit(0)
        raise SystemExit(f"ERROR: unexpected error probing exclusive maintenance lock: {exc}")
    else:
        fcntl.flock(probe_fd, fcntl.LOCK_UN)
        raise SystemExit(
            f"ERROR: FD 9 points to '{expected_path}' but does NOT hold an exclusive flock (shared or unlocked descriptor detected)"
        )
finally:
    os.close(probe_fd)
PY
}
