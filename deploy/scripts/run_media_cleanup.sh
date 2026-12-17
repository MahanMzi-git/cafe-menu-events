#!/usr/bin/env bash
# Hardened operator entrypoint for Sinadia abandoned-media cleanup (PR07 Phase 7.3 / R7).
#
# Security Model:
# - Gunicorn runs as sinadia:sinadia (+www-data ONLY) and is deliberately excluded
#   from group sinadia-maint so web workers cannot access or lock maintenance.lock.
# - Operators invoke maintenance cleanup via root:
#     sudo /opt/sinadia/app/deploy/scripts/run_media_cleanup.sh --quarantine [--apply]
#     sudo /opt/sinadia/app/deploy/scripts/run_media_cleanup.sh --purge-quarantine [--apply]
# - This wrapper drops privileges to OS user `sinadia` with supplementary group
#   `sinadia-maint` ONLY for the CLI maintenance run; Python `media_cleanup.py`
#   then acquires the shared exclusive flock(2) on /var/lock/sinadia/maintenance.lock
#   before performing any destructive move or unlink (--apply).
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "ERROR: run_media_cleanup.sh must be invoked via sudo/root (never from Gunicorn)" >&2
  exit 1
fi

SINADIA_USER="${SINADIA_USER:-sinadia}"
SINADIA_GROUP="${SINADIA_GROUP:-sinadia}"
SINADIA_MAINT_GROUP="${SINADIA_MAINT_GROUP:-sinadia-maint}"
APP_BACKEND_DIR="${SINADIA_BACKEND_DIR:-/opt/sinadia/app/backend}"
VENV_PYTHON="${SINADIA_VENV_PYTHON:-/opt/sinadia/venv/bin/python}"
ENV_FILE="${SINADIA_ENV_FILE:-/etc/sinadia/backend.env}"

if [[ ! -f "${ENV_FILE}" || -L "${ENV_FILE}" ]]; then
  echo "ERROR: required environment file missing or symlink: ${ENV_FILE}" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

export DJANGO_SETTINGS_MODULE="${DJANGO_SETTINGS_MODULE:-config.settings.production}"
export DJANGO_MAINTENANCE_LOCK_FILE="${DJANGO_MAINTENANCE_LOCK_FILE:-/var/lock/sinadia/maintenance.lock}"

exec runuser -u "${SINADIA_USER}" -g "${SINADIA_GROUP}" -G "${SINADIA_MAINT_GROUP}" -- \
  "${VENV_PYTHON}" "${APP_BACKEND_DIR}/manage.py" cleanup_abandoned_media "$@"
