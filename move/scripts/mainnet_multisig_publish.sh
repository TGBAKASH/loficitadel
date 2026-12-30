#!/usr/bin/env bash
# GLACIER — Safe Mainnet Multisig Publish Script for `move/glacier_guard`
# DO NOT RUN until external audit / HackenProof DualDefense review is complete!
#
# Usage (example):
#   MULTISIG_ADDR=0x... bash move/scripts/mainnet_multisig_publish.sh

set -euo pipefail

PKG_DIR="move/glacier_guard"
: "${MULTISIG_ADDR:?Set MULTISIG_ADDR to your verified 2-of-3 hardware Sui multisig address}"
if [[ ! "${MULTISIG_ADDR}" =~ ^0x[0-9a-fA-F]{64}$ ]]; then
  echo "ERROR: MULTISIG_ADDR must be a full 64-hex Sui address (0x followed by 64 hex chars), got '${MULTISIG_ADDR}'."
  exit 1
fi

echo "1) Verifying pinned Sui CLI version & active environment..."
sui --version
ACTIVE_ENV="$(sui client active-env | tr -d '\r\n')"
if [ "${ACTIVE_ENV}" != "mainnet" ]; then
  echo "ERROR: active Sui CLI environment is '${ACTIVE_ENV}', expected 'mainnet'. Run: sui client switch --env mainnet"
  exit 1
fi

echo "2) Running full Move test suite + coverage on ${PKG_DIR}..."
sui move test --path "${PKG_DIR}" --coverage

echo "3) Dry-running Mainnet publish (no gas spent, no state mutated)..."
sui client publish "${PKG_DIR}" --gas-budget 300000000 --dry-run

echo ""
echo "DRY-RUN COMPLETE."
echo "Next manual steps (after verifying dry-run output & multisig address ${MULTISIG_ADDR}):"
echo "  1. Publish: sui client publish ${PKG_DIR} --gas-budget 300000000"
echo "  2. IMMEDIATELY transfer UpgradeCap & AdminCap to your 2-of-3 multisig:"
echo "     sui client transfer --object-id <UPGRADE_CAP_ID> --to ${MULTISIG_ADDR} --gas-budget 10000000"
echo "     sui client transfer --object-id <ADMIN_CAP_ID>   --to ${MULTISIG_ADDR} --gas-budget 10000000"
echo "  3. Confirm both owners on https://suiscan.xyz/mainnet/object/<CAP_ID>"
echo "  4. Record the Mainnet package ID & publish digest in packages/sui-engine/src/proofs/mainnetProofRegistry.ts"
