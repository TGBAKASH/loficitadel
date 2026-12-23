#!/usr/bin/env bash
set -euo pipefail

# Safe headless Blender 4.x installer for Ubuntu 24.04 ARM64 (Oracle 92.4.69.154).
if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run as root: sudo bash install-blender-arm64.sh" >&2
  exit 1
fi
apt-get update -y
DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends blender python3-numpy python3-pil libgl1 libglib2.0-0
blender --version | head -n 3
