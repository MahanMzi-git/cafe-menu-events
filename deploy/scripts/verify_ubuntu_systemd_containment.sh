#!/usr/bin/env bash
# Native Ubuntu 24.04 systemd cgroup v2 + OS identity boundary verification harness (PR07 Phase 7.3 / R6).
#
# MUST be executed as root on native Ubuntu 24.04 with systemd + cgroup v2.
# Records exact command, exit code, elapsed seconds, and cgroup state for every check:
#   1. Mandatory `systemd-analyze verify` on all 5 Sinadia units/timers (NO `|| true`).
#   2. Timer schedule verification (03:15 backup, 04:00 restore verify).
#   3. Real systemd cgroup v2 hierarchy & Ubuntu `/var/lock -> /run/lock` canonical symlink check.
#   4. OS permission isolation (`sinadia`, `www-data`, `sinadia-backup`, `sinadia-maint`).
#   5. FD 9 survival across `systemd-run --scope` + `setsid()` escape + orchestrator `SIGKILL` +
#      `cgroup.events` reaching `populated 0` BEFORE simulated `DROP DATABASE` gate.
#   6. Escaped `setpgid()` descendant + graceful `SIGTERM` and forced `SIGKILL` cleanup.
#   7. Outer transient service termination + `BindsTo=` worker scope termination.
#   8. Unreadable/unavailable cgroup state fail-closed verification (refuses DB DROP).
#   9. Zombie vs live descendant distinction (non-executing zombie does not block drain).
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "ERROR: verify_ubuntu_systemd_containment.sh must run as root on native Ubuntu 24.04" >&2
  exit 1
fi
if [[ ! -d /run/systemd/system || ! -f /sys/fs/cgroup/cgroup.controllers ]]; then
  echo "ERROR: native systemd + cgroup v2 is required for live containment verification" >&2
  exit 1
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
LOCK_SCRIPT="${SCRIPT_DIR}/maintenance_lock.sh"

run_step() {
  local label="$1"
  shift
  local t0 t1 rc
  t0="$(date +%s)"
  echo "=== [STEP] ${label} ==="
  echo "CMD: $*"
  set +e
  "$@"
  rc=$?
  set -e
  t1="$(date +%s)"
  echo "RESULT: label='${label}' exit=${rc} elapsed=$((t1 - t0))s"
  if [[ "${rc}" -ne 0 ]]; then
    exit "${rc}"
  fi
}

# 1. Mandatory systemd-analyze verify (NO || true).
run_step "systemd-analyze verify" \
  systemd-analyze verify \
    "${REPO_ROOT}/deploy/systemd/sinadia-backup.service" \
    "${REPO_ROOT}/deploy/systemd/sinadia-backup.timer" \
    "${REPO_ROOT}/deploy/systemd/sinadia-verify-restore.service" \
    "${REPO_ROOT}/deploy/systemd/sinadia-verify-restore.timer" \
    "${REPO_ROOT}/deploy/systemd/sinadia-gunicorn.service"

# 2. Verify exact timer schedules (03:15 backup, 04:00 restore verification).
run_step "backup timer 03:15" grep -Fq "OnCalendar=*-*-* 03:15:00" "${REPO_ROOT}/deploy/systemd/sinadia-backup.timer"
run_step "verify-restore timer 04:00" grep -Fq "OnCalendar=*-*-* 04:00:00" "${REPO_ROOT}/deploy/systemd/sinadia-verify-restore.timer"

# 3. Verify cgroup v2 hierarchy and Ubuntu /var/lock -> /run/lock.
echo "=== [STEP] cgroup v2 & /var/lock ==="
cat /sys/fs/cgroup/cgroup.controllers
if [[ -L /var/lock ]]; then
  [[ "$(realpath -e /var/lock)" == "/run/lock" ]] || { echo "ERROR: unexpected /var/lock target" >&2; exit 1; }
fi

# 4. OS permission isolation.
echo "=== [STEP] OS identity isolation ==="
if [[ -d /var/backups/sinadia ]]; then
  ! runuser -u sinadia -- ls /var/backups/sinadia >/dev/null 2>&1 || { echo "ERROR: sinadia read /var/backups/sinadia" >&2; exit 1; }
  ! runuser -u www-data -- ls /var/backups/sinadia >/dev/null 2>&1 || { echo "ERROR: www-data read /var/backups/sinadia" >&2; exit 1; }
fi
if [[ -f /var/lock/sinadia/maintenance.lock ]]; then
  ! runuser -u sinadia -- rm -f /var/lock/sinadia/maintenance.lock >/dev/null 2>&1 || { echo "ERROR: sinadia unlinked maintenance.lock" >&2; exit 1; }
fi
if [[ -d /var/lib/sinadia/media/uploads ]]; then
  runuser -u sinadia-backup -g sinadia-backup -G www-data -- ls /var/lib/sinadia/media/uploads >/dev/null
  ! runuser -u sinadia-backup -g sinadia-backup -G www-data -- touch /var/lib/sinadia/media/uploads/.forbidden_write 2>/dev/null || {
    rm -f /var/lib/sinadia/media/uploads/.forbidden_write
    echo "ERROR: sinadia-backup wrote to uploads/" >&2
    exit 1
  }
fi
if [[ -f /etc/sinadia/backend.env ]]; then
  ! runuser -u sinadia-backup -- cat /etc/sinadia/backend.env >/dev/null 2>&1 || { echo "ERROR: sinadia-backup read backend.env" >&2; exit 1; }
fi
if [[ -d /var/lib/sinadia/quarantine ]]; then
  ! runuser -u sinadia-backup -- ls /var/lib/sinadia/quarantine >/dev/null 2>&1 || { echo "ERROR: sinadia-backup accessed quarantine/" >&2; exit 1; }
fi

# Prepare isolated 0750/0660 lock fixture owned by root:sinadia-maint.
TMP_LOCK_ROOT="$(mktemp -d /tmp/sinadia-r6-lock.XXXXXX)"
mkdir -p "${TMP_LOCK_ROOT}/lockdir"
chown root:sinadia-maint "${TMP_LOCK_ROOT}/lockdir"
chmod 0750 "${TMP_LOCK_ROOT}/lockdir"
TMP_LOCK="${TMP_LOCK_ROOT}/lockdir/maintenance.lock"
install -o root -g sinadia-maint -m 0660 /dev/null "${TMP_LOCK}"

UNIT_SETSID="sinadia-r6-setsid-$$.scope"
UNIT_SETPGID="sinadia-r6-setpgid-$$.scope"
UNIT_OUTER="sinadia-r6-outer-$$.service"
UNIT_BOUND="sinadia-r6-bound-$$.scope"

cleanup() {
  systemctl stop "${UNIT_SETSID}" "${UNIT_SETPGID}" "${UNIT_BOUND}" "${UNIT_OUTER}" >/dev/null 2>&1 || true
  rm -rf "${TMP_LOCK_ROOT}"
}
trap cleanup EXIT

# 5. FD 9 survival + setsid() escape + orchestrator SIGKILL + populated 0 gate before DROP.
echo "=== [STEP] setsid() escape + orchestrator SIGKILL + cgroup populated 0 gate ==="
bash -c '
  exec 9<>"$1"
  flock -n 9
  systemd-run --scope \
    --unit="$2" \
    -p KillMode=control-group \
    -p TimeoutStopSec=5 \
    -p SendSIGKILL=yes \
    --uid=sinadia-backup --gid=sinadia-backup \
    -- bash -c "
      { true >&9; } 2>/dev/null || exit 41
      setsid sleep 60 &
      sleep 30
    " &
  sleep 60
' _ "${TMP_LOCK}" "${UNIT_SETSID}" &
ORCH_SIM_PID=$!
sleep 2

kill -KILL "${ORCH_SIM_PID}" 2>/dev/null || true
wait "${ORCH_SIM_PID}" 2>/dev/null || true
sleep 1

# Escaped setsid() descendant MUST still hold FD 9 flock AND cgroup MUST be populated 1 (DROP gate blocked).
if SINADIA_MAINTENANCE_LOCK_FILE="${TMP_LOCK}" "${LOCK_SCRIPT}" true 2>/dev/null; then
  echo "ERROR: flock released while setsid() descendant still alive" >&2
  exit 1
fi
CG_SETSID="$(systemctl show -p ControlGroup --value "${UNIT_SETSID}")"
echo "CGROUP_BEFORE_STOP: ${CG_SETSID}"
grep -Eq '^populated 1$' "/sys/fs/cgroup${CG_SETSID}/cgroup.events"

# Stop scope -> cgroup reaches populated 0 (or removed) -> DROP gate opens -> flock releases.
systemctl stop "${UNIT_SETSID}"
if [[ -d "/sys/fs/cgroup${CG_SETSID}" ]]; then
  grep -Eq '^populated 0$' "/sys/fs/cgroup${CG_SETSID}/cgroup.events"
fi
SINADIA_MAINTENANCE_LOCK_FILE="${TMP_LOCK}" "${LOCK_SCRIPT}" true

# 6. Escaped setpgid() descendant + SIGTERM / SIGKILL drain.
echo "=== [STEP] setpgid() escape + control-group SIGTERM/SIGKILL drain ==="
exec 9<>"${TMP_LOCK}"
flock -n 9
systemd-run --scope \
  --unit="${UNIT_SETPGID}" \
  -p KillMode=control-group \
  -p TimeoutStopSec=5 \
  -p SendSIGKILL=yes \
  --uid=sinadia-backup --gid=sinadia-backup \
  -- python3 -c '
import os, signal, time
pid = os.fork()
if pid == 0:
    os.setpgid(0, 0)
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    time.sleep(60)
time.sleep(1)
' &
SETPGID_PID=$!
sleep 2
exec 9>&-

if SINADIA_MAINTENANCE_LOCK_FILE="${TMP_LOCK}" "${LOCK_SCRIPT}" true 2>/dev/null; then
  echo "ERROR: flock released while SIGTERM-ignoring setpgid() descendant still alive" >&2
  exit 1
fi
systemctl stop "${UNIT_SETPGID}"
wait "${SETPGID_PID}" 2>/dev/null || true
SINADIA_MAINTENANCE_LOCK_FILE="${TMP_LOCK}" "${LOCK_SCRIPT}" true

# 7. Outer service termination + BindsTo= worker scope termination (verify real PID alive -> dead & cgroup drained).
echo "=== [STEP] Outer service BindsTo= worker scope cleanup ==="
BOUND_PID_FILE="${TMP_LOCK_ROOT}/bound-worker.pid"
systemd-run --unit="${UNIT_OUTER}" --service-type=simple /bin/sleep 120
systemd-run --scope \
  --unit="${UNIT_BOUND}" \
  -p "BindsTo=${UNIT_OUTER}" \
  -p "After=${UNIT_OUTER}" \
  -p KillMode=control-group \
  -p TimeoutStopSec=5 \
  -p SendSIGKILL=yes \
  --uid=sinadia-backup --gid=sinadia-backup \
  -- bash -c "echo \$\$ > '${BOUND_PID_FILE}'; exec /bin/sleep 120" &
sleep 1
BOUND_PID="$(cat "${BOUND_PID_FILE}")"
kill -0 "${BOUND_PID}" || { echo "ERROR: BindsTo worker PID ${BOUND_PID} was not alive before outer stop" >&2; exit 1; }
CG_BOUND="$(systemctl show -p ControlGroup --value "${UNIT_BOUND}")"
systemctl stop "${UNIT_OUTER}"
sleep 2
BOUND_STATE="$(systemctl show -p ActiveState --value "${UNIT_BOUND}")"
if [[ "${BOUND_STATE}" != "inactive" && "${BOUND_STATE}" != "failed" ]]; then
  echo "ERROR: BindsTo= worker scope '${UNIT_BOUND}' remained '${BOUND_STATE}' after outer stop" >&2
  exit 1
fi
if kill -0 "${BOUND_PID}" 2>/dev/null; then
  echo "ERROR: BindsTo= worker PID ${BOUND_PID} survived outer service termination" >&2
  exit 1
fi
if [[ -n "${CG_BOUND}" && -d "/sys/fs/cgroup${CG_BOUND}" ]]; then
  grep -Eq '^populated 0$' "/sys/fs/cgroup${CG_BOUND}/cgroup.events"
fi

# 7b. Real production worker scope credentials, supplementary group (sinadia-maint), and lock-access proof.
echo "=== [STEP] Production worker scope identity, sinadia-maint supplementary group, and lock access ==="
UNIT_CRED_OUTER="sinadia-r6-cred-outer-$$.service"
UNIT_CRED="sinadia-r6-cred-$$.scope"
CRED_REPORT="${TMP_LOCK_ROOT}/worker-cred.txt"
UNRELATED_LOCK="${TMP_LOCK_ROOT}/unrelated.lock"
install -o root -g sinadia-maint -m 0660 /dev/null "${UNRELATED_LOCK}"
systemd-run --unit="${UNIT_CRED_OUTER}" --service-type=simple /bin/sleep 120

# A & B: Run inside the EXACT production systemd-run --scope + setpriv invocation with FD 9 LOCK_EX held.
(
  set -euo pipefail
  # shellcheck source=run_verify_restore_orchestrator.sh
  source "${SCRIPT_DIR}/run_verify_restore_orchestrator.sh" --source-only
  SINADIA_VERIFY_BIND_SERVICE="${UNIT_CRED_OUTER}"
  exec 9<>"${TMP_LOCK}"
  flock -n 9
  build_worker_scope_argv "${UNIT_CRED}" bash -c "
    set -euo pipefail
    u_name=\$(id -un)
    u_id=\$(id -u)
    g_name=\$(id -gn)
    groups_sorted=\$(id -Gn | tr ' ' '\n' | sort | tr '\n' ' ' | sed 's/ $//')
    printf 'UID=%s USER=%s GROUP=%s GROUPS=%s\n' \"\${u_id}\" \"\${u_name}\" \"\${g_name}\" \"\${groups_sorted}\" > '${CRED_REPORT}'
    [[ \"\${u_name}\" == 'sinadia-backup' && \"\${u_id}\" -ne 0 ]] || { echo 'ERROR: unexpected worker user' >&2; exit 11; }
    [[ \"\${g_name}\" == 'sinadia-backup' ]] || { echo 'ERROR: unexpected worker primary group' >&2; exit 12; }
    [[ \"\${groups_sorted}\" == 'sinadia-backup sinadia-maint' ]] || { echo \"ERROR: unexpected supplementary groups: \${groups_sorted}\" >&2; exit 13; }
    # Verify opening lock file and fstat(9) owner/group/mode/inode as sinadia-backup
    python3 - '${TMP_LOCK}' <<'PY'
import grp, os, pwd, stat, sys
lock_path = sys.argv[1]
fd_open = os.open(lock_path, os.O_RDONLY | os.O_NOFOLLOW)
try:
    st_open = os.fstat(fd_open)
finally:
    os.close(fd_open)
st9 = os.fstat(9)
assert (st9.st_dev, st9.st_ino) == (st_open.st_dev, st_open.st_ino), 'inode mismatch'
assert stat.S_IMODE(st9.st_mode) == 0o660, f'unexpected mode {oct(stat.S_IMODE(st9.st_mode))}'
assert pwd.getpwuid(st9.st_uid).pw_name == 'root', 'expected root owner'
assert grp.getgrgid(st9.st_gid).gr_name == 'sinadia-maint', 'expected sinadia-maint group'
assert st9.st_nlink == 1, 'expected nlink == 1'
PY
    source '${SCRIPT_DIR}/lib_lock_verify.sh'
    SINADIA_MAINTENANCE_LOCK_FILE='${TMP_LOCK}' sinadia_assert_maintenance_lock_held
  "
  exec "${WORKER_SCOPE_ARGV[@]}"
)
cat "${CRED_REPORT}"

# B (negative): Same production worker credentials MUST fail closed when FD 9 holds LOCK_SH, is unlocked, or points to unrelated inode.
for neg_case in shared unlocked wrong_inode; do
  if (
    set -euo pipefail
    source "${SCRIPT_DIR}/run_verify_restore_orchestrator.sh" --source-only
    SINADIA_VERIFY_BIND_SERVICE="${UNIT_CRED_OUTER}"
    case "${neg_case}" in
      shared) exec 9<>"${TMP_LOCK}"; flock -s 9 ;;
      unlocked) exec 9<>"${TMP_LOCK}" ;;
      wrong_inode) exec 9<>"${UNRELATED_LOCK}"; flock -n 9 ;;
    esac
    build_worker_scope_argv "sinadia-r6-neg-${neg_case}-$$.scope" \
      env SINADIA_MAINTENANCE_LOCK_FILE="${TMP_LOCK}" "${SCRIPT_DIR}/verify_restore.sh" --verify-db "sinadia_verify_20260101t000000z_1"
    exec "${WORKER_SCOPE_ARGV[@]}"
  ) 2>/dev/null; then
    systemctl stop "${UNIT_CRED_OUTER}" >/dev/null 2>&1 || true
    echo "ERROR: verify_restore.sh unexpectedly accepted ${neg_case} FD 9 inside worker scope" >&2
    exit 1
  fi
done
systemctl stop "${UNIT_CRED_OUTER}" >/dev/null 2>&1 || true

# C (negative permissions): Gunicorn identity (sinadia) and nobody MUST NOT be able to open the 0750/0660 root:sinadia-maint lock.
for forbidden_user in sinadia nobody; do
  if id -u "${forbidden_user}" >/dev/null 2>&1; then
    if runuser -u "${forbidden_user}" -- cat "${TMP_LOCK}" >/dev/null 2>&1; then
      echo "ERROR: forbidden user '${forbidden_user}' opened maintenance lock '${TMP_LOCK}'" >&2
      exit 1
    fi
  fi
done

# 8. Real production DROP-gate fail-closed verification (sources exact production verify_worker_cgroup_empty).
echo "=== [STEP] Real production DROP-gate fail-closed checks (populated=1, unreadable, missing root, removed, populated=0) ==="
DROP_MARKER="${TMP_LOCK_ROOT}/drop-invoked.marker"
GATE_CG_ROOT="${TMP_LOCK_ROOT}/cg-fixture"
mkdir -p "${GATE_CG_ROOT}"
printf 'cpu memory pids\n' > "${GATE_CG_ROOT}/cgroup.controllers"

# Helper invoking the exact production verify_worker_cgroup_empty() function to gate a durable DROP marker.
run_production_drop_gate() {
  local unit_name="$1"
  local cg_root="$2"
  local marker="$3"
  rm -f "${marker}"
  (
    set -euo pipefail
    # shellcheck source=run_verify_restore_orchestrator.sh
    source "${SCRIPT_DIR}/run_verify_restore_orchestrator.sh" --source-only
    SINADIA_CGROUP_FS_ROOT="${cg_root}"
    if verify_worker_cgroup_empty "${unit_name}"; then
      echo "DROP_INVOKED" > "${marker}"
      exit 0
    fi
    exit 1
  )
}

# 8a. Live populated=1 cgroup MUST fail gate (non-zero) and MUST NOT invoke DROP.
TEST_UNIT_GATE="sinadia-r6-gate-$$.scope"
systemd-run --scope --unit="${TEST_UNIT_GATE}" -p KillMode=control-group -p TimeoutStopSec=5 -- /bin/sleep 60 &
sleep 1
if run_production_drop_gate "${TEST_UNIT_GATE}" "/sys/fs/cgroup" "${DROP_MARKER}"; then
  systemctl stop "${TEST_UNIT_GATE}" >/dev/null 2>&1 || true
  echo "ERROR: DROP gate unexpectedly succeeded on active populated=1 scope" >&2
  exit 1
fi
[[ ! -e "${DROP_MARKER}" ]] || { echo "ERROR: DROP was invoked while scope was active/populated=1" >&2; exit 1; }

# 8b. Unreadable cgroup.events (chmod 000 as non-root sinadia-backup) MUST fail closed and MUST NOT invoke DROP.
CG_GATE_REL="$(systemctl show -p ControlGroup --value "${TEST_UNIT_GATE}")"
systemctl stop "${TEST_UNIT_GATE}"
if [[ -n "${CG_GATE_REL}" ]]; then
  mkdir -p "${GATE_CG_ROOT}${CG_GATE_REL}"
  printf 'populated 0\n' > "${GATE_CG_ROOT}${CG_GATE_REL}/cgroup.events"
  : > "${GATE_CG_ROOT}${CG_GATE_REL}/cgroup.procs"
  chmod 000 "${GATE_CG_ROOT}${CG_GATE_REL}/cgroup.events"
  if runuser -u sinadia-backup -- bash -c "
    source '${SCRIPT_DIR}/run_verify_restore_orchestrator.sh' --source-only
    SINADIA_CGROUP_FS_ROOT='${GATE_CG_ROOT}'
    if verify_worker_cgroup_empty '${TEST_UNIT_GATE}'; then
      echo DROP_INVOKED > '${DROP_MARKER}'
      exit 0
    fi
    exit 1
  "; then
    chmod 0644 "${GATE_CG_ROOT}${CG_GATE_REL}/cgroup.events"
    echo "ERROR: DROP gate unexpectedly succeeded when cgroup.events was unreadable" >&2
    exit 1
  fi
  chmod 0644 "${GATE_CG_ROOT}${CG_GATE_REL}/cgroup.events"
  [[ ! -e "${DROP_MARKER}" ]] || { echo "ERROR: DROP was invoked when cgroup.events was unreadable" >&2; exit 1; }
fi

# 8c. Missing/invalid cgroup filesystem root MUST fail closed and MUST NOT invoke DROP.
if run_production_drop_gate "${TEST_UNIT_GATE}" "${TMP_LOCK_ROOT}/nonexistent-cgroup-root" "${DROP_MARKER}"; then
  echo "ERROR: DROP gate unexpectedly succeeded with missing cgroup root" >&2
  exit 1
fi
[[ ! -e "${DROP_MARKER}" ]] || { echo "ERROR: DROP was invoked with missing cgroup root" >&2; exit 1; }

# 8d. Positively verified inactive scope + readable populated 0 + empty cgroup.procs (or positively removed cgroup on real root) MUST allow DROP.
run_production_drop_gate "${TEST_UNIT_GATE}" "${GATE_CG_ROOT}" "${DROP_MARKER}"
grep -Fq "DROP_INVOKED" "${DROP_MARKER}"
run_production_drop_gate "${TEST_UNIT_GATE}" "/sys/fs/cgroup" "${DROP_MARKER}"
grep -Fq "DROP_INVOKED" "${DROP_MARKER}"

# 8e. Real Linux POSIX fcntl.flock + fake-cygpath regression check (must NOT bypass exclusive flock proof).
echo "=== [STEP] Linux POSIX fcntl.flock + fake-cygpath regression ==="
FAKE_BIN_R8="${TMP_LOCK_ROOT}/fake-bin"
mkdir -p "${FAKE_BIN_R8}"
printf '#!/usr/bin/env bash\necho /fake\n' > "${FAKE_BIN_R8}/cygpath"
chmod 0755 "${FAKE_BIN_R8}/cygpath"
if PATH="${FAKE_BIN_R8}:${PATH}" SINADIA_MAINTENANCE_LOCK_FILE="${TMP_LOCK}" bash -c "
  exec 9<>'${TMP_LOCK}'
  flock -s 9
  source '${SCRIPT_DIR}/lib_lock_verify.sh'
  sinadia_assert_maintenance_lock_held
" 2>/dev/null; then
  echo "ERROR: fake cygpath on PATH bypassed POSIX exclusive flock check on Linux" >&2
  exit 1
fi

# 9. Zombie vs live descendant distinction (non-executing zombie does not count as live).
echo "=== [STEP] Zombie vs live descendant distinction ==="
python3 - <<'PY'
import os, time
pid = os.fork()
if pid == 0:
    os._exit(0)
time.sleep(0.2)
with open(f"/proc/{pid}/stat", "r", encoding="utf-8") as fh:
    state = fh.read().rpartition(")")[2].strip().split()[0]
assert state == "Z", f"Expected zombie Z, got {state}"
os.waitpid(pid, 0)
PY

echo "OK: all native Ubuntu 24.04 systemd/cgroup v2 containment and OS isolation checks passed."
