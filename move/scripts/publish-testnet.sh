#!/usr/bin/env bash
set -euo pipefail

# LOFI CITADEL — Sui Testnet Publish Helper
# Requires `sui` CLI authenticated with a funded testnet wallet.
PACKAGES=(
  "citadel_core"
  "walrus_oracle"
  "yeti_legends"
  "deepbook_forge"
  "water_steward"
  "glacial_trials"
  "kiosk_bridge"
)

if ! command -v sui >/dev/null 2>&1; then
  echo "ERROR: sui CLI not installed on PATH." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MOVE_ROOT="$(dirname "$SCRIPT_DIR")"

for pkg in "${PACKAGES[@]}"; do
  echo "==> Testing $pkg"
  sui move test --path "$MOVE_ROOT/$pkg"
done

if [[ "${1:-}" == "--publish" ]]; then
  echo "==> Publishing packages to active Sui environment..."
  for pkg in "${PACKAGES[@]}"; do
    echo "--- Publishing $pkg ---"
    sui client publish --gas-budget 200000000 --path "$MOVE_ROOT/$pkg"
  done
else
  echo "All 7 Move package test commands completed. Pass --publish to broadcast."
fi
