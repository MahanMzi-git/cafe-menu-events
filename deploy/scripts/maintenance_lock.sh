#!/usr/bin/env bash
# Shared exclusive POSIX flock wrapper for Sinadia maintenance operations
# (backup, restore verification, retention pruning, and manual media cleanup).
#
# Security & Concurrency Guarantees (R1 + R8):
# - Supports standard Ubuntu 24.04 /var/lock -> /run/lock while rejecting any
#   other symlink component in the lock path.
# - Verifies lock directory mode 0750 and pre-provisioned lock file mode 0660
#   (never www-data, never world-accessible).
# - Acquires exclusive non-blocking flock(2) on FD 9 (exits 75 on contention).
# - Execs the wrapped command with FD 9 inherited (NO FD_CLOEXEC) so the kernel
#   open file description remains locked until the command AND all descendants
#   holding FD 9 exit.
set -euo pipefail

EX_TEMPFAIL=75
LOCK_FILE="${SINADIA_MAINTENANCE_LOCK_FILE:-/var/lock/sinadia/maintenance.lock}"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if [[ $# -lt 1 ]]; then
  echo "ERROR: usage: $0 <command> [args...]" >&2
  exit 2
fi

# shellcheck source=lib_lock_verify.sh
source "${SCRIPT_DIR}/lib_lock_verify.sh"

RESOLVED_LOCK_FILE="$(sinadia_resolve_safe_lock_path "${LOCK_FILE}")"
sinadia_validate_lock_perms "${RESOLVED_LOCK_FILE}"

command -v flock >/dev/null 2>&1 || {
  echo "ERROR: flock command is required for maintenance locking" >&2
  exit 1
}

# Open existing lock inode read-write on FD 9 without creating or replacing it.
exec 9<>"${RESOLVED_LOCK_FILE}"

if ! flock -n 9; then
  echo "ERROR: maintenance lock is currently held by another operation: ${RESOLVED_LOCK_FILE}" >&2
  exit "${EX_TEMPFAIL}"
fi

export SINADIA_ACTIVE_LOCK_FILE="${RESOLVED_LOCK_FILE}"
exec "$@"
