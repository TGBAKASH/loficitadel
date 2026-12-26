#!/usr/bin/env bash
set -euo pipefail

# LOFI CITADEL — Atomic Immutable Release Deployment for Oracle ARM64
# Usage: sudo bash deploy-release.sh <tarball.tar.gz> <expected_sha256>

TARBALL="${1:-}"
EXPECTED_SHA="${2:-}"
BASE_DIR="/opt/apps/lofi-citadel"
RELEASE_ROOT="${BASE_DIR}/release"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET_DIR="${RELEASE_ROOT}/${TIMESTAMP}"
CURRENT_LINK="${RELEASE_ROOT}/current"
PREV_LINK="${RELEASE_ROOT}/previous"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "ERROR: deploy-release.sh must run as root." >&2
  exit 1
fi
if [[ -z "${TARBALL}" || ! -f "${TARBALL}" ]]; then
  echo "ERROR: Missing release tarball path." >&2
  exit 1
fi
if [[ -z "${EXPECTED_SHA}" ]]; then
  echo "ERROR: Mandatory <expected_sha256> argument missing — refusing unverified release tarball." >&2
  exit 1
fi
ACTUAL_SHA="$(sha256sum "${TARBALL}" | awk '{print $1}')"
if [[ "${ACTUAL_SHA}" != "${EXPECTED_SHA}" ]]; then
  echo "ERROR: SHA-256 mismatch! expected=${EXPECTED_SHA} actual=${ACTUAL_SHA}" >&2
  exit 1
fi

mkdir -p "${TARGET_DIR}"
tar -xzf "${TARBALL}" -C "${TARGET_DIR}"
chown -R root:lofi_citadel "${TARGET_DIR}"
find "${TARGET_DIR}" -type d -exec chmod 0750 {} +
find "${TARGET_DIR}" -type f -exec chmod 0640 {} +

if [[ -L "${CURRENT_LINK}" ]]; then
  OLD_TARGET="$(readlink -f "${CURRENT_LINK}")"
  ln -sfn "${OLD_TARGET}" "${PREV_LINK}"
fi

ln -sfn "${TARGET_DIR}" "${CURRENT_LINK}"
systemctl daemon-reload
systemctl restart lofi-citadel-ai.service lofi-citadel-api.service lofi-citadel-indexer.service lofi-citadel-telemetry.service

sleep 2
if ! bash "${BASE_DIR}/release/current/infra/oracle/scripts/healthcheck.sh"; then
  echo "ERROR: Healthcheck failed — rolling back!" >&2
  bash "$(dirname "${BASH_SOURCE[0]}")/rollback.sh"
  exit 1
fi

echo "DEPLOY SUCCESSFUL: ${TARGET_DIR}"
