#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="/opt/apps/lofi-citadel"
CURRENT_LINK="${BASE_DIR}/release/current"
PREV_LINK="${BASE_DIR}/release/previous"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "ERROR: rollback.sh must run as root." >&2
  exit 1
fi
if [[ ! -L "${PREV_LINK}" ]]; then
  echo "ERROR: No previous release symlink found at ${PREV_LINK}." >&2
  exit 1
fi

TARGET="$(readlink -f "${PREV_LINK}")"
ln -sfn "${TARGET}" "${CURRENT_LINK}"
systemctl restart lofi-citadel-ai.service lofi-citadel-api.service lofi-citadel-indexer.service lofi-citadel-telemetry.service
sleep 2
curl -fsS --max-time 5 http://127.0.0.1:8010/api/health >/dev/null
echo "ROLLBACK COMPLETE -> ${TARGET}"
