# LOFI CITADEL — Oracle ARM64 Isolation Infrastructure

All scripts follow a 5-layer zero-blast-radius architecture protecting live sibling
services (`storefulbot`, `assistant`, `slugterra`, `b4f3-paper`, `claimer`, `mongod`, `caddy`).

## Deployment Sequence
1. `sudo bash infra/oracle/bootstrap-users.sh`
2. `sudo bash infra/oracle/nftables/install-firewall.sh`
3. Install `infra/oracle/systemd/*.service` to `/etc/systemd/system/`
4. Include `infra/oracle/caddy/citadel.caddy` without modifying neighbor blocks
5. `sudo bash infra/oracle/scripts/deploy-release.sh release.tar.gz <sha256>`
6. `sudo bash infra/oracle/scripts/verify-isolation.sh`
