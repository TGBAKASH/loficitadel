#!/usr/bin/env bash
# ==============================================================================
# LOFI CITADEL — Oracle ARM64 Non-Login User & ACL Bootstrap
# ==============================================================================
# Idempotently creates dedicated non-login accounts (`lofi_citadel`, `lofi_ai`),
# the immutable release/data/secrets/backups directory hierarchy, POSIX ACLs
# for cross-UID Unix socket IPC without shared privileged groups, and the
# systemd-tmpfiles entry for /run/lofi-citadel.
#
# Zero modifications are made to neighbor services, /opt/bots,
# /opt/apps/slugterra, /etc/caddy, /var/lib/mongodb, /home/ubuntu, or /root.
# ==============================================================================
set -euo pipefail
IFS=$'\n\t'

readonly SCRIPT_NAME="$(basename "$0")"
readonly CITADEL_USER="lofi_citadel"
readonly CITADEL_GROUP="lofi_citadel"
readonly AI_USER="lofi_ai"
readonly AI_GROUP="lofi_ai"
readonly NOLOGIN_SHELL="/usr/sbin/nologin"
readonly BASE_DIR_DEFAULT="/opt/apps/lofi-citadel"
readonly RUN_DIR="/run/lofi-citadel"
readonly TMPFILES_CONF="/etc/tmpfiles.d/lofi-citadel.conf"

BASE_DIR="${BASE_DIR_DEFAULT}"
DRY_RUN=0

usage() {
  cat <<EOF
Usage: ${SCRIPT_NAME} [OPTIONS]

Options:
  --base-dir PATH   Base application directory (default: ${BASE_DIR_DEFAULT})
  --dry-run         Print every planned action without modifying the system
  -h, --help        Show this help message and exit
EOF
}

log() {
  printf '[bootstrap-users] %s\n' "$*"
}

warn() {
  printf '[bootstrap-users] WARN: %s\n' "$*" >&2
}

die() {
  printf '[bootstrap-users] ERROR: %s\n' "$*" >&2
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

write_file() {
  local target="$1"
  local mode="$2"
  local content="$3"
  if ((DRY_RUN)); then
    printf '[dry-run] write %s (mode %s)\n' "${target}" "${mode}"
    return 0
  fi
  local tmp
  tmp="$(mktemp "${target}.tmp.XXXXXX")"
  printf '%s' "${content}" >"${tmp}"
  chown root:root "${tmp}"
  chmod "${mode}" "${tmp}"
  mv -f "${tmp}" "${target}"
}

parse_args() {
  while (($# > 0)); do
    case "$1" in
      --base-dir)
        (($# >= 2)) || die "--base-dir requires a path argument"
        BASE_DIR="$2"
        shift 2
        ;;
      --dry-run)
        DRY_RUN=1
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

  [[ "${BASE_DIR}" == /* && "${BASE_DIR}" != "/" && "${BASE_DIR}" != *".."* ]] \
    || die "Invalid --base-dir path: ${BASE_DIR}"
}

require_root_unless_dry_run() {
  if ((DRY_RUN == 0 && EUID != 0)); then
    die "Must be run as root (or pass --dry-run to preview)."
  fi
}

ensure_nologin_shell() {
  if [[ ! -x "${NOLOGIN_SHELL}" ]]; then
    if [[ -x "/bin/false" ]]; then
      warn "${NOLOGIN_SHELL} not found; verify nologin shell availability before running in production."
    else
      die "Neither ${NOLOGIN_SHELL} nor /bin/false is available."
    fi
  fi
}

ensure_system_group() {
  local grp="$1"
  if getent group "${grp}" >/dev/null 2>&1; then
    log "Group '${grp}' already exists."
  else
    log "Creating system group '${grp}'."
    run groupadd --system "${grp}"
  fi
}

ensure_system_user() {
  local usr="$1"
  local grp="$2"
  local comment="$3"
  local forbidden_groups=(sudo wheel adm docker lxd shadow root staff ubuntu)

  if id "${usr}" >/dev/null 2>&1; then
    log "User '${usr}' already exists; verifying confinement."
    local current_shell
    current_shell="$(getent passwd "${usr}" | cut -d: -f7)"
    if [[ "${current_shell}" != "${NOLOGIN_SHELL}" && "${current_shell}" != "/bin/false" ]]; then
      log "Updating shell of '${usr}' from '${current_shell}' to '${NOLOGIN_SHELL}'."
      run usermod --shell "${NOLOGIN_SHELL}" "${usr}"
    fi
    local member_of
    member_of="$(id -nG "${usr}")"
    local fg
    for fg in "${forbidden_groups[@]}"; do
      if [[ " ${member_of} " == *" ${fg} "* ]]; then
        die "Security invariant violated: user '${usr}' belongs to privileged group '${fg}'."
      fi
    done
  else
    log "Creating non-login system user '${usr}' (group '${grp}')."
    run useradd \
      --system \
      --gid "${grp}" \
      --no-create-home \
      --home-dir /nonexistent \
      --shell "${NOLOGIN_SHELL}" \
      --comment "${comment}" \
      "${usr}"
  fi

  # Lock password so interactive/SSH auth is impossible even if misconfigured.
  run passwd --lock "${usr}" >/dev/null 2>&1 || run usermod --lock "${usr}"
}

ensure_directory_tree() {
  local parent_apps
  parent_apps="$(dirname "${BASE_DIR}")"
  if [[ ! -d "${parent_apps}" ]]; then
    log "Creating parent directory '${parent_apps}' (0755 root:root)."
    run install -d -o root -g root -m 0755 "${parent_apps}"
  fi

  log "Ensuring directory hierarchy under '${BASE_DIR}'."
  # Base directory: traversable by lofi_citadel; lofi_ai gets --x via POSIX ACL only.
  run install -d -o root -g "${CITADEL_GROUP}" -m 0750 "${BASE_DIR}"
  # Immutable code directory: root-owned so compromised services cannot edit their own code.
  run install -d -o root -g "${CITADEL_GROUP}" -m 0750 "${BASE_DIR}/release"
  # Embedded SQLite 3 WAL storage: private strictly to lofi_citadel.
  run install -d -o "${CITADEL_USER}" -g "${CITADEL_GROUP}" -m 0700 "${BASE_DIR}/data"
  # Secrets directory: root-owned read/traverse only for lofi_citadel; systemd reads EnvironmentFile as root.
  run install -d -o root -g "${CITADEL_GROUP}" -m 0550 "${BASE_DIR}/secrets"
  # Backups and deploy audit logs: strictly root-only.
  run install -d -o root -g root -m 0700 "${BASE_DIR}/backups"

  # Ensure existing env files strictly conform to 0440 without overwriting contents.
  ensure_env_file_perms "${BASE_DIR}/secrets/api.env" "${CITADEL_GROUP}"
  ensure_env_file_perms "${BASE_DIR}/secrets/indexer.env" "${CITADEL_GROUP}"
  ensure_env_file_perms "${BASE_DIR}/secrets/telemetry.env" "${CITADEL_GROUP}"
  ensure_env_file_perms "${BASE_DIR}/secrets/ai.env" "${AI_GROUP}"

  # Ensure no accidental SSH directory exists for either account.
  if [[ -e "/home/${CITADEL_USER}/.ssh" || -e "/home/${AI_USER}/.ssh" ]]; then
    die "Unexpected .ssh directory detected for service account."
  fi
}

ensure_env_file_perms() {
  local env_path="$1"
  local grp="$2"
  if [[ -e "${env_path}" ]]; then
    log "Enforcing 0440 root:${grp} on existing '${env_path}'."
    run chown "root:${grp}" "${env_path}"
    run chmod 0440 "${env_path}"
  fi
}

ensure_runtime_socket_acls() {
  log "Ensuring runtime socket directory '${RUN_DIR}' and tmpfiles persistence."
  run install -d -o "${CITADEL_USER}" -g "${CITADEL_GROUP}" -m 0770 "${RUN_DIR}"

  local has_setfacl=0
  if command -v setfacl >/dev/null 2>&1; then
    has_setfacl=1
  elif ((DRY_RUN)); then
    has_setfacl=1
    warn "setfacl not checked in dry-run; ensure package 'acl' is installed on target host."
  else
    warn "Package 'acl' (setfacl) is not installed. Installing POSIX ACLs is required so lofi_ai can bind ${RUN_DIR}/ai.sock without joining ${CITADEL_GROUP}."
  fi

  local tmpfiles_body
  tmpfiles_body="$(cat <<EOF
# Managed by Lofi Citadel bootstrap-users.sh
# Creates /run/lofi-citadel on boot with strict cross-UID socket IPC ACLs.
d ${RUN_DIR} 0770 ${CITADEL_USER} ${CITADEL_GROUP} -
a+ ${RUN_DIR} - - - - u:${AI_USER}:rwx,u:${CITADEL_USER}:r-x,d:u:${AI_USER}:rwx,d:u:${CITADEL_USER}:rw-,d:m::rwx
EOF
)"
  write_file "${TMPFILES_CONF}" "0644" "${tmpfiles_body}"$'\n'

  if ((has_setfacl)); then
    # Traverse-only ACL on BASE_DIR and release/ so lofi_ai can execute its own
    # service tree after deploy-release.sh grants rX on services/ai-orchestrator,
    # while remaining locked out of data/, secrets/, and backups/.
    run setfacl -m "u:${AI_USER}:--x" "${BASE_DIR}"
    run setfacl -m "u:${AI_USER}:r-x" "${BASE_DIR}/release"

    # Cross-UID Unix socket ACL on /run/lofi-citadel:
    # - lofi_ai can create/unlink /run/lofi-citadel/ai.sock
    # - default ACL grants lofi_citadel rw- on newly created ai.sock
    # - other users get zero access (---)
    run setfacl -m "u:${AI_USER}:rwx,u:${CITADEL_USER}:r-x,m::rwx" "${RUN_DIR}"
    run setfacl -d -m "u:${AI_USER}:rwx,u:${CITADEL_USER}:rw-,m::rwx" "${RUN_DIR}"
  else
    die "Missing 'setfacl'. Install with: apt-get update && apt-get install -y acl"
  fi

  if command -v systemd-tmpfiles >/dev/null 2>&1; then
    run systemd-tmpfiles --create "${TMPFILES_CONF}"
  fi
}

print_summary() {
  cat <<EOF

[bootstrap-users] Complete (${DRY_RUN:+DRY-RUN; }no neighbor services touched).
  Users:
    ${CITADEL_USER}  (shell: ${NOLOGIN_SHELL}, no sudo, no ssh)
    ${AI_USER}       (shell: ${NOLOGIN_SHELL}, no sudo, no ssh)
  Directories:
    ${BASE_DIR}          root:${CITADEL_GROUP} 0750 (+ACL u:${AI_USER}:--x)
    ${BASE_DIR}/release  root:${CITADEL_GROUP} 0750 (+ACL u:${AI_USER}:r-x)
    ${BASE_DIR}/data     ${CITADEL_USER}:${CITADEL_GROUP} 0700
    ${BASE_DIR}/secrets  root:${CITADEL_GROUP} 0550 (env files: 0440)
    ${BASE_DIR}/backups  root:root 0700
    ${RUN_DIR}           ${CITADEL_USER}:${CITADEL_GROUP} 0770 (+ACL u:${AI_USER}:rwx, d:u:${CITADEL_USER}:rw-)
EOF
}

main() {
  parse_args "$@"
  require_root_unless_dry_run
  ensure_nologin_shell
  ensure_system_group "${CITADEL_GROUP}"
  ensure_system_group "${AI_GROUP}"
  ensure_system_user "${CITADEL_USER}" "${CITADEL_GROUP}" "Lofi Citadel Isolated Runtime"
  ensure_system_user "${AI_USER}" "${AI_GROUP}" "Lofi Citadel Isolated AI Worker"
  ensure_directory_tree
  ensure_runtime_socket_acls
  print_summary
}

main "$@"
