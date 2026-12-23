#!/usr/bin/env bash
# ==============================================================================
# LOFI CITADEL — Atomic nftables Isolation Installer & Rollback Helper
# ==============================================================================
# Validates `lofi-isolation.nft` with `nft -c -f`, installs strictly the
# dedicated `inet lofi_isolation` table atomically without touching existing
# host firewall rules, and persists a systemd load-on-boot unit.
# ==============================================================================
set -euo pipefail
IFS=$'\n\t'

readonly SCRIPT_NAME="$(basename "$0")"
readonly SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly DEFAULT_RULES_FILE="${SCRIPT_DIR}/lofi-isolation.nft"
readonly INSTALL_DIR="/etc/nftables.d"
readonly INSTALLED_RULES="${INSTALL_DIR}/lofi-isolation.nft"
readonly BACKUP_DIR="/opt/apps/lofi-citadel/backups"
readonly UNIT_NAME="lofi-isolation-nftables.service"
readonly UNIT_PATH="/etc/systemd/system/${UNIT_NAME}"
readonly TABLE_NAME="lofi_isolation"
readonly REQUIRED_USERS=(root caddy lofi_citadel lofi_ai)

RULES_FILE="${DEFAULT_RULES_FILE}"
DRY_RUN=0
ROLLBACK=0

usage() {
  cat <<EOF
Usage: ${SCRIPT_NAME} [OPTIONS]

Options:
  --rules-file PATH   Path to nftables rule file (default: ${DEFAULT_RULES_FILE})
  --dry-run           Validate syntax and print planned actions without applying
  --rollback          Remove inet ${TABLE_NAME} table and disable boot unit
  -h, --help          Show this help message and exit
EOF
}

log() {
  printf '[install-firewall] %s\n' "$*"
}

warn() {
  printf '[install-firewall] WARN: %s\n' "$*" >&2
}

die() {
  printf '[install-firewall] ERROR: %s\n' "$*" >&2
  exit 1
}

run() {
  if ((DRY_RUN)); then
    printf '[dry-run]'
    printf ' %q' "$@"
    printf '\n'
    return 0
  fi
  "$@"
}

parse_args() {
  while (($# > 0)); do
    case "$1" in
      --rules-file)
        (($# >= 2)) || die "--rules-file requires a path argument"
        RULES_FILE="$2"
        shift 2
        ;;
      --dry-run)
        DRY_RUN=1
        shift
        ;;
      --rollback)
        ROLLBACK=1
        shift
        ;;
      -h | --help)
        usage
        exit 0
        ;;
      *)
        die "Unknown argument: $1 (try --help)"
        ;;
    esac
  done
}

require_root_unless_dry_run() {
  if ((DRY_RUN == 0 && EUID != 0)); then
    die "Must be run as root (or pass --dry-run to preview)."
  fi
}

check_nft_binary() {
  if ! command -v nft >/dev/null 2>&1; then
    die "nft binary not found. Install with: apt-get update && apt-get install -y nftables"
  fi
}

check_required_users() {
  local usr
  for usr in "${REQUIRED_USERS[@]}"; do
    if ! id "${usr}" >/dev/null 2>&1; then
      if ((DRY_RUN)); then
        warn "User '${usr}' does not exist on this host yet (run bootstrap-users.sh before live install)."
      else
        die "Required user '${usr}' does not exist. Run bootstrap-users.sh first (and verify caddy is installed)."
      fi
    fi
  done
}

do_rollback() {
  log "Rolling back ONLY table 'inet ${TABLE_NAME}' (host firewall rules untouched)."

  if systemctl list-unit-files "${UNIT_NAME}" >/dev/null 2>&1; then
    run systemctl disable --now "${UNIT_NAME}" || true
  fi

  if nft list table inet "${TABLE_NAME}" >/dev/null 2>&1; then
    run nft delete table inet "${TABLE_NAME}"
    log "Deleted active table 'inet ${TABLE_NAME}'."
  else
    log "Table 'inet ${TABLE_NAME}' is not currently loaded."
  fi

  if [[ -f "${UNIT_PATH}" ]]; then
    run rm -f "${UNIT_PATH}"
    run systemctl daemon-reload
    log "Removed '${UNIT_PATH}'."
  fi

  local latest_backup=""
  if [[ -d "${BACKUP_DIR}" ]]; then
    latest_backup="$(ls -1t "${BACKUP_DIR}"/lofi-isolation.nft.*.bak 2>/dev/null | head -n 1 || true)"
  fi

  if [[ -n "${latest_backup}" ]]; then
    log "Previous rules backup retained at '${latest_backup}' (not auto-reloaded during rollback)."
  fi

  log "Rollback complete."
}

write_boot_unit() {
  local nft_bin
  nft_bin="$(command -v nft)"
  local unit_body
  unit_body="$(cat <<EOF
# Managed by Lofi Citadel install-firewall.sh
[Unit]
Description=Lofi Citadel nftables Isolation Table (inet ${TABLE_NAME})
DefaultDependencies=no
After=local-fs.target systemd-tmpfiles-setup.service
Before=network-pre.target lofi-citadel-api.service lofi-citadel-indexer.service lofi-citadel-ai.service lofi-citadel-telemetry.service
Wants=network-pre.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=${nft_bin} -f ${INSTALLED_RULES}
ExecReload=${nft_bin} -f ${INSTALLED_RULES}
ExecStop=${nft_bin} delete table inet ${TABLE_NAME}

[Install]
WantedBy=multi-user.target
EOF
)"

  if ((DRY_RUN)); then
    printf '[dry-run] write %s (mode 0644)\n' "${UNIT_PATH}"
    return 0
  fi

  local tmp
  tmp="$(mktemp "${UNIT_PATH}.tmp.XXXXXX")"
  printf '%s\n' "${unit_body}" >"${tmp}"
  chown root:root "${tmp}"
  chmod 0644 "${tmp}"
  mv -f "${tmp}" "${UNIT_PATH}"
}

do_install() {
  [[ -f "${RULES_FILE}" ]] || die "Rules file not found: ${RULES_FILE}"
  check_required_users

  log "Validating '${RULES_FILE}' with 'nft -c -f'..."
  if ((DRY_RUN)); then
    if nft -c -f "${RULES_FILE}"; then
      log "Syntax check PASSED."
    else
      warn "Syntax check failed (expected if running unprivileged or before users exist)."
    fi
  else
    nft -c -f "${RULES_FILE}" || die "Validation failed; refusing to touch kernel nftables state."
    log "Syntax check PASSED."
  fi

  run install -d -o root -g root -m 0750 "${INSTALL_DIR}"

  if [[ -f "${INSTALLED_RULES}" ]]; then
    local stamp
    stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    run install -d -o root -g root -m 0700 "${BACKUP_DIR}"
    log "Backing up previous rules to '${BACKUP_DIR}/lofi-isolation.nft.${stamp}.bak'."
    run cp -p "${INSTALLED_RULES}" "${BACKUP_DIR}/lofi-isolation.nft.${stamp}.bak"
  fi

  log "Installing '${INSTALLED_RULES}' (0640 root:root)."
  run install -o root -g root -m 0640 "${RULES_FILE}" "${INSTALLED_RULES}"

  log "Applying table 'inet ${TABLE_NAME}' atomically."
  run nft -f "${INSTALLED_RULES}"

  log "Installing and enabling systemd persistence unit '${UNIT_NAME}'."
  write_boot_unit
  run systemctl daemon-reload
  run systemctl enable "${UNIT_NAME}"
  run systemctl start "${UNIT_NAME}"

  if ((DRY_RUN == 0)); then
    nft list table inet "${TABLE_NAME}" >/dev/null \
      || die "Post-install verification failed: table 'inet ${TABLE_NAME}' missing."
    log "Active table 'inet ${TABLE_NAME}' verified. Existing host tables were untouched."
  else
    log "Dry-run complete."
  fi
}

main() {
  parse_args "$@"
  require_root_unless_dry_run
  check_nft_binary
  if ((ROLLBACK)); then
    do_rollback
  else
    do_install
  fi
}

main "$@"
