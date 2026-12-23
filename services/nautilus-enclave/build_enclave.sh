#!/usr/bin/env bash
# Reproducible AWS Nitro Enclave build script (requires Linux EC2 host with `nitro-cli` & Docker).
set -euo pipefail

IMAGE_TAG="yeti-tribunal-enclave:v1"
EIF_OUT="yeti-tribunal-enclave.eif"

docker build -f Dockerfile.enclave -t "${IMAGE_TAG}" .
nitro-cli build-enclave --docker-uri "${IMAGE_TAG}" --output-file "${EIF_OUT}" | tee pcr_measurements.json

echo "=== REAL PCR0 / PCR1 / PCR2 WRITTEN TO pcr_measurements.json ==="
echo "Pin on Sui Testnet via:"
echo "sui client call --package \$TRIBUNAL_PKG --module enclave_registry --function update_pcrs --args \$CONFIG_ID \$ADMIN_CAP 0x<PCR0> 0x<PCR1> 0x<PCR2>"
