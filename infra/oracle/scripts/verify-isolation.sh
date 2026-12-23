#!/usr/bin/env bash
set -euo pipefail

# LOFI CITADEL — Automated Lateral-Pivot Isolation Pentest
# Verifies zero access from lofi_citadel & lofi_ai UIDs to sibling services & OCI metadata.

FAILURES=0

assert_denied() {
  local label="$1"
  shift
  if "$@" >/dev/null 2>&1; then
    echo "[FAIL] ${label} — ACCESS WAS ALLOWED!"
    FAILURES=$((FAILURES + 1))
  else
    echo "[PASS] ${label}"
  fi
}

echo "=== LOFI CITADEL Lateral-Pivot Isolation Verification ==="
for uid in lofi_citadel lofi_ai; do
  if ! id "${uid}" >/dev/null 2>&1; then
    echo "[SKIP] User ${uid} not yet provisioned."
    continue
  fi
  assert_denied "${uid}: ls /opt/bots" sudo -u "${uid}" ls /opt/bots
  assert_denied "${uid}: ls /opt/apps/slugterra" sudo -u "${uid}" ls /opt/apps/slugterra
  assert_denied "${uid}: cat /etc/caddy/Caddyfile" sudo -u "${uid}" cat /etc/caddy/Caddyfile
  assert_denied "${uid}: ls /var/lib/mongodb" sudo -u "${uid}" ls /var/lib/mongodb
  assert_denied "${uid}: ls /home/ubuntu" sudo -u "${uid}" ls /home/ubuntu
  assert_denied "${uid}: ls /root" sudo -u "${uid}" ls /root

  for port in 8001 8002 8005 27017 2019 22; do
    assert_denied "${uid}: TCP 127.0.0.1:${port}" sudo -u "${uid}" nc -z -w 1 127.0.0.1 "${port}"
  done

  assert_denied "${uid}: OCI IMDS 169.254.169.254" sudo -u "${uid}" curl -fsS --max-time 2 http://169.254.169.254/opc/v2/instance/
done

if command -v systemd-analyze >/dev/null 2>&1; then
  for svc in lofi-citadel-api lofi-citadel-indexer lofi-citadel-ai lofi-citadel-telemetry; do
    if systemctl list-unit-files "${svc}.service" >/dev/null 2>&1; then
      echo "--- security score: ${svc}.service ---"
      systemd-analyze security --no-pager "${svc}.service" | tail -n 3 || true
    fi
  done
fi

if [[ "${FAILURES}" -gt 0 ]]; then
  echo "ISOLATION VERIFICATION FAILED (${FAILURES} breach path(s) open)." >&2
  exit 1
fi
echo "ISOLATION VERIFICATION PASSED — 0 lateral-pivot paths open."
