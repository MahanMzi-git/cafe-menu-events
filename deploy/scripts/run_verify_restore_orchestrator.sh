#!/usr/bin/env bash
# Single-orchestrator restore verification lifecycle controller (PR07 Phase 7.3).
#
# Architectural Guarantees:
# - Must be launched via maintenance_lock.sh with FD 9 holding the exclusive
#   flock(2) on /var/lock/sinadia/maintenance.lock continuously from Step A
#   through Step D cleanup.
# - Production execution requires systemd cgroup v2 containment via a dedicated
#   transient scope (systemd-run --scope, KillMode=control-group,
#   BindsTo=sinadia-verify-restore.service, After=sinadia-verify-restore.service).
#   Unrestricted bare-shell production execution is refused (operators run:
#     sudo systemctl start --wait sinadia-verify-restore.service).
# - Inherits FD 9 into the worker scope so flock(2) survives even if the
#   orchestrator is terminated by SIGKILL/OOM while any worker descendant is alive.
# - Strict fail-closed cleanup invariant: DROP DATABASE executes ONLY after
#   positive verification that the worker scope is inactive/failed AND its
#   cgroup v2 is absent or populated==0 with zero live processes. If cgroup
#   state cannot be verified, fails closed and preserves VERIFY_DB for inspection.
set -euo pipefail

umask 0077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
LIFECYCLE_HELPER="${SCRIPT_DIR}/pg_verify_db_lifecycle.sh"
VERIFY_WORKER="${SCRIPT_DIR}/verify_restore.sh"
BACKUP_OS_USER="${SINADIA_BACKUP_USER:-sinadia-backup}"
BACKUP_OS_GROUP="${SINADIA_BACKUP_GROUP:-sinadia-backup}"
MAINT_OS_GROUP="${SINADIA_MAINT_GROUP:-sinadia-maint}"
PYTHON_BIN="${SINADIA_PYTHON_BIN:-python3}"

CI_PGID_ONLY=0
SOURCE_ONLY=0
EXTRA_WORKER_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --source-only)
      SOURCE_ONLY=1
      shift
      ;;
    --allow-ci-pgid-only-for-test)
      CI_PGID_ONLY=1
      shift
      ;;
    --backup-dir)
      EXTRA_WORKER_ARGS+=(--backup-dir "${2:-}")
      shift 2
      ;;
    *)
      echo "ERROR: unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

RUN_ID="$(date -u +%Y%m%dt%H%M%sz)_$$"
VERIFY_DB="sinadia_verify_${RUN_ID}"
WORKER_UNIT="sinadia-verify-worker-${RUN_ID}.scope"
CHILD_PID=""
DB_CREATED=0
INTERRUPTED_RC=0
WORKER_RC=0

inspect_pgid_zombie_aware() {
  local target_pgid="$1"
  "${PYTHON_BIN}" - "${target_pgid}" <<'PY'
import os, sys

target = int(sys.argv[1])
live = 0
zombies = 0
unknown = 0
try:
    entries = list(os.scandir("/proc"))
except OSError:
    print("0 0 1")
    sys.exit(0)

for entry in entries:
    if not entry.name.isdigit():
        continue
    stat_path = os.path.join(entry.path, "stat")
    try:
        with open(stat_path, "r", encoding="utf-8", errors="replace") as fh:
            raw = fh.read()
    except (FileNotFoundError, ProcessLookupError):
        continue
    except OSError:
        unknown += 1
        continue
    _, sep, rest = raw.rpartition(")")
    if not sep:
        unknown += 1
        continue
    fields = rest.strip().split()
    if len(fields) < 3:
        unknown += 1
        continue
    state = fields[0]
    try:
        pgrp = int(fields[2])
    except ValueError:
        unknown += 1
        continue
    if pgrp == target:
        if state in ("Z", "X"):
            zombies += 1
        else:
            live += 1

print(f"{live} {zombies} {unknown}")
PY
}

verify_worker_cgroup_empty() {
  local unit_name="$1"
  local cg_fs_root="${SINADIA_CGROUP_FS_ROOT:-/sys/fs/cgroup}"
  local cg_root_real=""
  local active_state=""
  local sub_state=""
  local cg_rel=""
  local cg_dir=""
  local cg_dir_norm=""
  local cg_parent=""

  # Case 3 (fail closed): Validate cgroup v2 filesystem root BEFORE interpreting any unit or path state.
  if [[ -z "${cg_fs_root}" || "${cg_fs_root}" != /* || -L "${cg_fs_root}" || ! -d "${cg_fs_root}" ]]; then
    echo "ERROR: invalid or unavailable cgroup filesystem root '${cg_fs_root}'" >&2
    return 1
  fi
  if [[ ! -r "${cg_fs_root}/cgroup.controllers" || -L "${cg_fs_root}/cgroup.controllers" ]]; then
    echo "ERROR: cgroup v2 root '${cg_fs_root}' missing readable cgroup.controllers" >&2
    return 1
  fi
  cg_root_real="$(realpath -e -- "${cg_fs_root}" 2>/dev/null || true)"
  if [[ -z "${cg_root_real}" || ! -d "${cg_root_real}" ]]; then
    echo "ERROR: unable to canonicalize cgroup filesystem root '${cg_fs_root}'" >&2
    return 1
  fi

  if ! active_state="$(systemctl show -p ActiveState --value "${unit_name}" 2>/dev/null)"; then
    echo "ERROR: unable to inspect ActiveState for worker unit '${unit_name}'" >&2
    return 1
  fi
  if [[ "${active_state}" != "inactive" && "${active_state}" != "failed" ]]; then
    echo "ERROR: worker unit '${unit_name}' is still '${active_state}'" >&2
    return 1
  fi

  if ! cg_rel="$(systemctl show -p ControlGroup --value "${unit_name}" 2>/dev/null)"; then
    echo "ERROR: unable to inspect ControlGroup for worker unit '${unit_name}'" >&2
    return 1
  fi

  if [[ -z "${cg_rel}" ]]; then
    # Empty ControlGroup is valid ONLY when the stopped transient scope has been
    # reaped by systemd (SubState=dead or failed) while cg_fs_root is verified readable.
    if ! sub_state="$(systemctl show -p SubState --value "${unit_name}" 2>/dev/null)"; then
      echo "ERROR: unable to inspect SubState for worker unit '${unit_name}' with empty ControlGroup" >&2
      return 1
    fi
    if [[ "${sub_state}" != "dead" && "${sub_state}" != "failed" ]]; then
      echo "ERROR: ambiguous empty ControlGroup while unit '${unit_name}' has SubState='${sub_state}'" >&2
      return 1
    fi
    return 0
  fi

  # Validate ControlGroup path lexically and canonically to guarantee strict confinement under cg_root_real.
  case "${cg_rel}" in
    /*) ;;
    *)
      echo "ERROR: malformed ControlGroup path (must be absolute): '${cg_rel}'" >&2
      return 1
      ;;
  esac
  case "${cg_rel}" in
    "/"|*"/.."|*"/../"*|".."|*"//"*)
      echo "ERROR: malformed or escaping ControlGroup path: '${cg_rel}'" >&2
      return 1
      ;;
    *[[:space:]]*)
      echo "ERROR: malformed ControlGroup path containing whitespace: '${cg_rel}'" >&2
      return 1
      ;;
  esac

  cg_dir="${cg_root_real}${cg_rel}"
  cg_dir_norm="$(realpath -m -- "${cg_dir}" 2>/dev/null || true)"
  if [[ -z "${cg_dir_norm}" || "${cg_dir_norm}" != "${cg_root_real}/"* ]]; then
    echo "ERROR: ControlGroup path '${cg_rel}' escapes cgroup root '${cg_root_real}'" >&2
    return 1
  fi

  # Reject any symlink component inside the worker cgroup path.
  if [[ -L "${cg_dir}" ]]; then
    echo "ERROR: refusing symlink worker cgroup path '${cg_dir}'" >&2
    return 1
  fi

  # Case 1: Worker cgroup directory exists -> must positively prove populated 0 AND empty cgroup.procs.
  if [[ -d "${cg_dir}" ]]; then
    if [[ ! -r "${cg_dir}/cgroup.events" || ! -r "${cg_dir}/cgroup.procs" ]]; then
      echo "ERROR: unable to read cgroup v2 state files under '${cg_dir}'" >&2
      return 1
    fi
    if ! grep -Eq '^populated 0$' "${cg_dir}/cgroup.events"; then
      echo "ERROR: worker cgroup '${cg_dir}' is still populated" >&2
      return 1
    fi
    if [[ -s "${cg_dir}/cgroup.procs" ]]; then
      echo "ERROR: worker cgroup '${cg_dir}/cgroup.procs' is non-empty" >&2
      return 1
    fi
    return 0
  fi

  # Non-directory entry at cg_dir is ambiguous -> fail closed.
  if [[ -e "${cg_dir}" ]]; then
    echo "ERROR: worker cgroup path '${cg_dir}' exists but is not a directory" >&2
    return 1
  fi

  # Case 2: Worker cgroup directory is absent -> accept ONLY if parent slice exists,
  # is readable, is not a symlink, and resides inside cg_root_real (proving positive removal).
  cg_parent="$(dirname -- "${cg_dir}")"
  if [[ -L "${cg_parent}" || ! -d "${cg_parent}" || ! -r "${cg_parent}" ]]; then
    echo "ERROR: cannot positively confirm removal of '${cg_dir}': parent '${cg_parent}' is missing, symlinked, or unreadable" >&2
    return 1
  fi
  return 0
}

WORKER_UID=""
WORKER_GID=""
WORKER_MAINT_GID=""
WORKER_SCOPE_ARGV=()

# Resolve and validate non-root worker credentials and explicit supplementary maintenance group.
# Fails closed if any user/group is missing or resolves to UID/GID 0 (root).
resolve_worker_credentials() {
  local user_name="${1:-${BACKUP_OS_USER}}"
  local group_name="${2:-${BACKUP_OS_GROUP}}"
  local maint_group_name="${3:-${MAINT_OS_GROUP}}"

  WORKER_UID=""
  WORKER_GID=""
  WORKER_MAINT_GID=""

  WORKER_UID="$(id -u "${user_name}" 2>/dev/null || true)"
  if [[ ! "${WORKER_UID}" =~ ^[0-9]+$ || "${WORKER_UID}" -eq 0 ]]; then
    echo "ERROR: invalid or root worker UID for '${user_name}': '${WORKER_UID}'" >&2
    return 1
  fi

  WORKER_GID="$(getent group "${group_name}" 2>/dev/null | cut -d: -f3 || true)"
  if [[ ! "${WORKER_GID}" =~ ^[0-9]+$ || "${WORKER_GID}" -eq 0 ]]; then
    echo "ERROR: invalid or root worker primary GID for '${group_name}': '${WORKER_GID}'" >&2
    return 1
  fi

  WORKER_MAINT_GID="$(getent group "${maint_group_name}" 2>/dev/null | cut -d: -f3 || true)"
  if [[ ! "${WORKER_MAINT_GID}" =~ ^[0-9]+$ || "${WORKER_MAINT_GID}" -eq 0 ]]; then
    echo "ERROR: invalid or root maintenance supplementary GID for '${maint_group_name}': '${WORKER_MAINT_GID}'" >&2
    return 1
  fi
  return 0
}

# Build the exact production transient-scope command.
# Uses `setpriv --reuid --regid --groups --no-new-privs` inside `systemd-run --scope`
# because `systemd-run --scope --uid --gid` clears supplementary groups and `.scope`
# units do not support `SupplementaryGroups=`. `setpriv` preserves FD 9 and execs the
# worker in-place with ONLY sinadia-maint as supplementary group.
build_worker_scope_argv() {
  local unit_name="$1"
  shift
  local bind_service="${SINADIA_VERIFY_BIND_SERVICE:-sinadia-verify-restore.service}"
  if [[ -z "${unit_name}" || $# -lt 1 ]]; then
    echo "ERROR: build_worker_scope_argv requires <unit_name> and <command...>" >&2
    return 1
  fi
  resolve_worker_credentials "${BACKUP_OS_USER}" "${BACKUP_OS_GROUP}" "${MAINT_OS_GROUP}" || return 1
  WORKER_SCOPE_ARGV=(
    systemd-run --scope
    "--unit=${unit_name}"
    -p "BindsTo=${bind_service}"
    -p "After=${bind_service}"
    -p KillMode=control-group
    -p TimeoutStopSec=20
    -p SendSIGKILL=yes
    --
    setpriv
    "--reuid=${WORKER_UID}"
    "--regid=${WORKER_GID}"
    "--groups=${WORKER_MAINT_GID}"
    --no-new-privs
    --
    "$@"
  )
  return 0
}

if [[ "${SOURCE_ONLY}" -eq 1 ]]; then
  return 0 2>/dev/null || exit 0
fi

# shellcheck source=lib_lock_verify.sh
source "${SCRIPT_DIR}/lib_lock_verify.sh"

# R8: Non-spoofable verification that FD 9 holds an exclusive flock on the exact approved lock inode.
sinadia_assert_maintenance_lock_held

# Enforce systemd cgroup v2 containment in production (refuse unrestricted bare-shell runs).
if [[ "${CI_PGID_ONLY}" -eq 0 ]]; then
  if [[ "${EUID}" -ne 0 ]]; then
    echo "ERROR: production restore verification must run via: sudo systemctl start --wait sinadia-verify-restore.service" >&2
    exit 1
  fi
  if [[ ! -d /run/systemd/system || ! -f /sys/fs/cgroup/cgroup.controllers ]]; then
    echo "ERROR: systemd cgroup v2 is required for production restore verification; refusing bare-shell execution" >&2
    exit 1
  fi
  command -v systemd-run >/dev/null 2>&1 || { echo "ERROR: systemd-run is required" >&2; exit 1; }
  command -v systemctl >/dev/null 2>&1 || { echo "ERROR: systemctl is required" >&2; exit 1; }
  command -v setpriv >/dev/null 2>&1 || { echo "ERROR: setpriv is required to drop worker privileges with explicit supplementary group" >&2; exit 1; }
  resolve_worker_credentials "${BACKUP_OS_USER}" "${BACKUP_OS_GROUP}" "${MAINT_OS_GROUP}"
fi

drain_worker_and_verify() {
  if [[ -z "${CHILD_PID}" ]]; then
    return 0
  fi

  if [[ "${CI_PGID_ONLY}" -eq 0 ]]; then
    # Stop transient scope (KillMode=control-group, TimeoutStopSec=20, SendSIGKILL=yes)
    # so even setsid()/setpgid() escaped descendants are terminated.
    systemctl stop "${WORKER_UNIT}" >/dev/null 2>&1 || true
    wait "${CHILD_PID}" 2>/dev/null || true

    local attempt=1
    while (( attempt <= 25 )); do
      if verify_worker_cgroup_empty "${WORKER_UNIT}"; then
        return 0
      fi
      sleep 0.2
      attempt=$(( attempt + 1 ))
    done
    echo "ERROR: fail-closed — could not positively verify cgroup drain for '${WORKER_UNIT}'" >&2
    return 1
  else
    # Non-systemd CI test harness fallback: zombie-aware PGID drain.
    local target_pgid="${CHILD_PID}"
    kill -TERM -- "-${target_pgid}" 2>/dev/null || true
    local i=0
    while (( i < 50 )); do
      if [[ ! -e "/proc/${CHILD_PID}" ]] || grep -Eq '^[^ ]+ \([^)]*\) [ZX] ' "/proc/${CHILD_PID}/stat" 2>/dev/null; then
        wait "${CHILD_PID}" 2>/dev/null || true
      fi
      read -r live_c zomb_c unk_c <<< "$(inspect_pgid_zombie_aware "${target_pgid}")"
      if [[ "${unk_c}" -eq 0 && "${live_c}" -eq 0 ]]; then
        return 0
      fi
      sleep 0.2
      i=$(( i + 1 ))
    done
    kill -KILL -- "-${target_pgid}" 2>/dev/null || true
    wait "${CHILD_PID}" 2>/dev/null || true
    i=0
    while (( i < 25 )); do
      read -r live_c zomb_c unk_c <<< "$(inspect_pgid_zombie_aware "${target_pgid}")"
      if [[ "${unk_c}" -eq 0 && "${live_c}" -eq 0 ]]; then
        return 0
      fi
      sleep 0.2
      i=$(( i + 1 ))
    done
    echo "ERROR: fail-closed — CI PGID drain failed (live=${live_c:-?} unknown=${unk_c:-?})" >&2
    return 1
  fi
}

cleanup() {
  local exit_rc="$?"
  if [[ "${INTERRUPTED_RC}" -ne 0 ]]; then
    exit_rc="${INTERRUPTED_RC}"
  elif [[ "${WORKER_RC}" -ne 0 && "${exit_rc}" -eq 0 ]]; then
    exit_rc="${WORKER_RC}"
  fi

  local drain_ok=1
  if ! drain_worker_and_verify; then
    drain_ok=0
    exit_rc=1
  fi

  if [[ "${DB_CREATED}" -eq 1 ]]; then
    if [[ "${drain_ok}" -eq 1 ]]; then
      # R2: Always enforce strict owner + exact marker check on drop (never --allow-unmarked-own).
      "${LIFECYCLE_HELPER}" drop "${VERIFY_DB}" || exit_rc=1
    else
      echo "ERROR: preserving '${VERIFY_DB}' because worker drain could not be positively verified" >&2
    fi
  fi

  exit "${exit_rc}"
}

on_signal() {
  INTERRUPTED_RC="$1"
  exit "${INTERRUPTED_RC}"
}

trap cleanup EXIT
trap 'on_signal 143' TERM
trap 'on_signal 130' INT

# Step A (under lock): fail-closed orphan sweep (drops ONLY exact-owner + exact-marker DBs).
"${LIFECYCLE_HELPER}" sweep-orphans

# Step B (under lock): create execution-private ephemeral verification database.
# DB_CREATED is set ONLY after create (including exact COMMENT marker) succeeds.
"${LIFECYCLE_HELPER}" create "${VERIFY_DB}"
DB_CREATED=1

# Step C (under lock): run unprivileged verification worker with FD 9 INHERITED
# and explicit supplementary group sinadia-maint via setpriv inside the transient scope.
if [[ "${CI_PGID_ONLY}" -eq 0 ]]; then
  build_worker_scope_argv "${WORKER_UNIT}" \
    "${VERIFY_WORKER}" --verify-db "${VERIFY_DB}" ${EXTRA_WORKER_ARGS[@]+"${EXTRA_WORKER_ARGS[@]}"}
  "${WORKER_SCOPE_ARGV[@]}" &
  CHILD_PID=$!
else
  setsid "${VERIFY_WORKER}" --verify-db "${VERIFY_DB}" ${EXTRA_WORKER_ARGS[@]+"${EXTRA_WORKER_ARGS[@]}"} &
  CHILD_PID=$!
fi

set +e
wait "${CHILD_PID}"
WORKER_RC=$?
set -e

if [[ "${WORKER_RC}" -ne 0 ]]; then
  echo "ERROR: verification worker exited with code ${WORKER_RC}" >&2
  exit "${WORKER_RC}"
fi
