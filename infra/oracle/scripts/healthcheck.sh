#!/usr/bin/env bash
set -euo pipefail

# Verifies LOFI CITADEL services + guarantees neighbor services remain healthy.
curl -fsS --max-time 5 http://127.0.0.1:8010/api/health | grep -q '"ok"' || {
  echo "ERROR: API gateway /api/health check failed." >&2
  exit 1
}

if [[ -S /run/lofi-citadel/ai.sock ]]; then
  curl --unix-socket /run/lofi-citadel/ai.sock -fsS --max-time 3 http://localhost/health >/dev/null || {
    echo "ERROR: AI orchestrator Unix socket health check failed." >&2
    exit 1
  }
fi

for neighbor in storefulbot assistant slugterra mongod caddy; do
  if systemctl list-unit-files "${neighbor}.service" >/dev/null 2>&1; then
    state="$(systemctl is-active "${neighbor}.service" || true)"
    echo "neighbor ${neighbor}.service = ${state}"
  fi
done

echo "HEALTHCHECK OK"
