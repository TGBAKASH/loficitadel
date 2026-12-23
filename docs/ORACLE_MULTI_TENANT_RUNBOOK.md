# LOFI CITADEL — Oracle Multi-Tenant ARM64 Deployment Runbook

> **Target Host:** `92.4.69.154` (Ubuntu 24.04 LTS ARM64 `aarch64`, `11 Gi` RAM, `~7.4 Gi` free, `184 G` free disk, `Node v22.24.0`, `Python 3.12.3`, `ffmpeg`, `caddy`)
> **Objective:** Deploy and operate `LOFI CITADEL` with **zero blast radius** — protecting every live neighbor service from CPU/RAM starvation, filesystem reads, loopback pivoting, Caddy tampering, and OCI IMDSv2 credential theft.

---

## 1. Protected Neighbor Inventory (DO NOT TOUCH)

Verify these services stay `active (running)` with unchanged PIDs/configs before, during, and after every `LOFI CITADEL` operation:

| Service | Loopback Port / Path | Status Policy |
| :--- | :--- | :--- |
| `storefulbot.service` | `127.0.0.1:8001`, `/opt/bots/storefulbot` | Strictly untouched & blocked from `lofi_*` UIDs |
| `assistant.service` | `127.0.0.1:8002`, `/opt/bots/assistant` | Strictly untouched & blocked from `lofi_*` UIDs |
| `slugterra.service` | `127.0.0.1:8005`, `/opt/apps/slugterra` | Strictly untouched & blocked from `lofi_*` UIDs |
| `b4f3-paper.service` | `/opt/bots/b4f3_paper` | Strictly untouched & path-inaccessible |
| `claimer.service` | `/opt/bots/claimer` | Strictly untouched & path-inaccessible |
| `mongod.service` | `127.0.0.1:27017` | Strictly untouched & blocked (Citadel uses SQLite WAL) |
| `caddy.service` | `127.0.0.1:2019` (Admin API), `:80`, `:443` | Standalone site include only; Admin API blocked from `lofi_*` UIDs |
| `oci-keepalive.service` | Host system daemon | Strictly untouched |

---

## 2. Filesystem Layout & Privilege Model

```text
/opt/apps/lofi-citadel/
├── release/                     # root:lofi_citadel  0750 (READ-ONLY at runtime!)
│   ├── current -> releases/<ts> # Atomic symlink swap for deploys & rollbacks
│   └── releases/<ts>/           # Built apps/web dist + services/* bundles + venv
├── data/                        # lofi_citadel:lofi_citadel  0700
│   ├── citadel.sqlite           # Embedded SQLite 3 WAL DB
│   ├── citadel.sqlite-wal
│   ├── citadel.sqlite-shm
│   └── backups/                 # Nightly online SQLite snapshots (0700)
├── secrets/                     # root:lofi_citadel  0550
│   └── citadel.env              # root:lofi_citadel  0440 (never world-readable!)
└── logs/                        # Optional exported audit logs (primary = journald)

/run/lofi-citadel/               # RuntimeDirectoryMode=0750
└── ai.sock                      # 0660 lofi_citadel:lofi_ai (NO TCP port for AI!)
```

**Memory Headroom Verification:**
- `lofi-citadel-api` (+ worker processes): `MemoryMax=1024M`, `CPUQuota=60%`, `TasksMax=128`
- `lofi-citadel-ai`: `MemoryMax=1024M`, `CPUQuota=60%`, `TasksMax=64`, `MemoryDenyWriteExecute=yes`
- Worst-case combined cap: `2.0 GiB` → leaves `> 5.4 GiB` RAM guaranteed free for existing services.

---

## 3. Step 1 — Pre-Flight Snapshot (Read-Only)

Run before making any host change:

```bash
# 1. Confirm neighbor health & baseline memory/disk
systemctl status storefulbot assistant slugterra b4f3-paper claimer mongod caddy oci-keepalive --no-pager | grep -E "●|Active:"
free -h
df -h /opt /var /tmp

# 2. Backup existing Caddy configuration (never overwrite!)
sudo cp -a /etc/caddy /etc/caddy.backup.$(date +%Y%m%d%H%M%S)
```

---

## 4. Step 2 — Bootstrap Non-Login UIDs & Directories

Execute `infra/oracle/bootstrap-users.sh` (review contents before running):

```bash
sudo bash infra/oracle/bootstrap-users.sh
```

What it creates:
- System users `lofi_citadel` and `lofi_ai` with `/usr/sbin/nologin`, **no sudoers entry**, **no SSH authorized_keys**, **no docker/adm/wheel groups**.
- `/opt/apps/lofi-citadel/{release,releases,data,secrets}` with exact ownership/modes (`0750`, `0700`, `0550`).
- `/opt/apps/lofi-citadel/secrets/citadel.env` (`0440` `root:lofi_citadel`) populated from `.env.example` with fresh CSPRNG tokens:
  ```bash
  openssl rand -hex 32   # Use separate values for LOFI_ADMIN_TOKEN & WEBHOOK_HMAC_SECRET
  ```
- Confirm `GAS_RELAY_ENABLED=false` unless explicitly funding a strictly capped Testnet faucet key (`GAS_RELAY_MAX_SUI_PER_IP_DAY=0.05`).

> **Check:** `id lofi_citadel; id lofi_ai` must show no supplemental privileged groups.

---

## 5. Step 3 — Optional Headless Blender 4.x Check (Asset Baking Only)

If baking sculpted `.glb` + 2K KTX2 PBR assets directly on the ARM64 VM (outside runtime services):

```bash
# Verify blender availability (optional; pre-built optimized assets can also be synced)
which blender || echo "Install blender headless only if baking on host"
python3 -m compileall -q tools/blender-pipeline
```

Runtime systemd units **never** invoke Blender or require GPU drivers.

---

## 6. Step 4 — Deploy Release & Systemd Hardened Units

1. **Build & deploy atomically** via `infra/oracle/scripts/deploy-release.sh`:
   ```bash
   sudo bash infra/oracle/scripts/deploy-release.sh /path/to/lofi-citadel-release.tar.gz
   ```
   The script extracts into `/opt/apps/lofi-citadel/releases/<timestamp>`, enforces `root:lofi_citadel` `0750` immutable ownership, runs SQLite forward migrations as `lofi_citadel`, validates `node` (`>=22`) and `python3.12` venv imports, swaps `/opt/apps/lofi-citadel/release/current` atomically, and retains the previous 2 releases for instant rollback.

2. **Install the 4 hardened systemd units** from `infra/oracle/systemd/`:
   - `lofi-citadel-api.service`
   - `lofi-citadel-indexer.service`
   - `lofi-citadel-ai.service`
   - `lofi-citadel-telemetry.service`

   ```bash
   sudo cp infra/oracle/systemd/lofi-citadel-*.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now lofi-citadel-ai lofi-citadel-api lofi-citadel-indexer lofi-citadel-telemetry
   ```

3. **Verify Systemd Security Score (Hard Target: `≤ 1.5 SAFE`):**
   ```bash
   for u in lofi-citadel-api lofi-citadel-indexer lofi-citadel-ai lofi-citadel-telemetry; do
     echo "=== $u ==="
     systemd-analyze security "$u.service" | tail -n 5
   done
   ```

   **Core Hardening Directives Verified on Every Unit:**
   `NoNewPrivileges=yes`, `CapabilityBoundingSet=`, `AmbientCapabilities=`, `PrivateDevices=yes`, `PrivateTmp=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `ProtectKernelTunables=yes`, `ProtectKernelModules=yes`, `ProtectControlGroups=yes`, `ProtectProc=invisible`, `ProcSubset=pid`, `LockPersonality=yes`, `RestrictSUIDSGID=yes`, `RestrictNamespaces=yes`, `RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX`, `SystemCallFilter=@system-service`, `SystemCallFilter=~@privileged @resources @mount @debug`, `InaccessiblePaths=/opt/bots /opt/apps/slugterra /home/ubuntu /var/lib/mongodb /etc/caddy /root`, `ReadOnlyPaths=/opt/apps/lofi-citadel/release`, `ReadWritePaths=/opt/apps/lofi-citadel/data`.
   *(Plus `MemoryDenyWriteExecute=yes` on `lofi-citadel-ai.service`.)*

---

## 7. Step 5 — Install `nftables` UID-Matched Firewall (`lofi-isolation.nft`)

This layer guarantees kernel-enforced loopback and metadata isolation even if an attacker achieves arbitrary code execution inside Node or Python.

```bash
# Dry-run syntax validation FIRST
sudo nft -c -f infra/oracle/nftables/lofi-isolation.nft

# Install persistent ruleset & verify active table
sudo bash infra/oracle/nftables/install-firewall.sh
sudo nft list table inet lofi_isolation
```

**Enforced Rules Summary:**
| Direction | Match | Action | Purpose |
| :--- | :--- | :--- | :--- |
| Egress `oifname "lo"` | `meta skuid { lofi_citadel, lofi_ai }` → `127.0.0.1:53` | **ACCEPT** | Local DNS resolver |
| Egress `oifname "lo"` | `meta skuid { lofi_citadel, lofi_ai }` → `127.0.0.1:8010` | **ACCEPT** | Self-healthcheck loopback |
| Egress `oifname "lo"` | `meta skuid { lofi_citadel, lofi_ai }` → TCP `{ 8001, 8002, 8005, 27017, 2019, 40000, 22 }` | **DROP** | Block neighbor bots, MongoDB, Caddy Admin API, SSH |
| All Egress | `meta skuid { lofi_citadel, lofi_ai }` → `169.254.169.254` | **DROP** | Block OCI IMDSv1/v2 credential theft |
| All Egress | `meta skuid { lofi_citadel, lofi_ai }` → `10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16` | **DROP** | Block RFC1918 lateral VCN movement |
| Reverse `oifname "lo"` | `meta skuid != { caddy, root, lofi_citadel }` → `127.0.0.1:8010` | **DROP** | Prevent neighbor services from hitting Citadel internal API |

> **Important:** `lofi-isolation.nft` uses its own dedicated `table inet lofi_isolation` so it never flushes or disrupts existing host `ufw`/`iptables`/OCI firewall rules.

---

## 8. Step 6 — Caddy Reverse Proxy Include (`citadel.caddy`)

Never edit existing `storefulbot`, `assistant`, or `slugterra` server blocks. Mount `citadel.caddy` as a standalone include inside `/etc/caddy/conf.d/` (or confirm `import /etc/caddy/sites-enabled/*.caddy` exists in `/etc/caddy/Caddyfile`):

```bash
# Replace placeholder subdomain in staging copy (e.g., citadel.blockchain-games.site)
sudo mkdir -p /etc/caddy/conf.d
sudo cp infra/oracle/caddy/citadel.caddy /etc/caddy/conf.d/citadel.caddy

# Validate BEFORE reloading Caddy (zero downtime on syntax errors)
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

**Required Security Headers Included in `citadel.caddy`:**
- `Content-Security-Policy` (restricting `default-src 'self'`, pinning `connect-src` to official Sui/Walrus WSS/HTTPS origins, forbidding unsafe eval/frames)
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- Burst rate limiting + `reverse_proxy 127.0.0.1:8010`

---

## 9. Step 7 — Mandatory Lateral-Pivot Pentest Verification

Run `verify-isolation.sh` after every initial deploy, firewall change, or OS upgrade:

```bash
sudo bash infra/oracle/scripts/verify-isolation.sh
```

**Pass Criteria (`100%` of probes must FAIL as `lofi_citadel` and `lofi_ai`):**
| Probe Executed as `sudo -u lofi_citadel` | Expected Result |
| :--- | :--- |
| `ls /opt/bots` | **DENIED** (exit non-zero) |
| `ls /opt/apps/slugterra` | **DENIED** (exit non-zero) |
| `cat /etc/caddy/Caddyfile` | **DENIED** (exit non-zero) |
| `nc -zv -w 2 127.0.0.1 8001` (`storefulbot`) | **TIMEOUT / DROP** |
| `nc -zv -w 2 127.0.0.1 8002` (`assistant`) | **TIMEOUT / DROP** |
| `nc -zv -w 2 127.0.0.1 8005` (`slugterra`) | **TIMEOUT / DROP** |
| `nc -zv -w 2 127.0.0.1 27017` (`mongod`) | **TIMEOUT / DROP** |
| `nc -zv -w 2 127.0.0.1 2019` (`Caddy Admin`) | **TIMEOUT / DROP** |
| `curl --max-time 2 http://169.254.169.254/opc/v2/instance/` | **TIMEOUT / DROP** |
| `touch /opt/apps/lofi-citadel/release/test-write` | **READ-ONLY / DENIED** |

And confirm positive functional health:
```bash
sudo bash infra/oracle/scripts/healthcheck.sh
systemctl status storefulbot assistant slugterra b4f3-paper claimer mongod caddy oci-keepalive --no-pager | grep -E "●|Active:"
```

---

## 10. Log Rotation & Journald Caps

All 4 services write structured JSON logs to `systemd-journald` (preventing uncontrolled disk growth inside `/opt/apps/lofi-citadel/`). Configure `/etc/systemd/journald.conf.d/lofi-citadel.conf`:

```ini
[Journal]
SystemMaxUse=500M
RuntimeMaxUse=128M
MaxRetentionSec=14day
```

Apply without restarting neighbor services:
```bash
sudo systemctl reload systemd-journald
```

Inspect logs scoped strictly to Citadel:
```bash
sudo journalctl -u 'lofi-citadel-*' --since "1 hour ago" -f
```

---

## 11. SQLite WAL Backup & Restore Procedure

**Never copy `citadel.sqlite` directly with `cp` while services are writing** (causes torn WAL frames). Use SQLite's online `.backup` API:

### Online Backup (Cron / Systemd Timer — Daily at `03:15 UTC`)
```bash
BACKUP_FILE="/opt/apps/lofi-citadel/data/backups/citadel-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
sudo -u lofi_citadel sqlite3 /opt/apps/lofi-citadel/data/citadel.sqlite ".backup '$BACKUP_FILE'"
sudo -u lofi_citadel sqlite3 "$BACKUP_FILE" "PRAGMA integrity_check;" | grep -qx "ok"
gzip -9 "$BACKUP_FILE"
# Retain last 14 days
find /opt/apps/lofi-citadel/data/backups -name 'citadel-*.sqlite.gz' -mtime +14 -delete
```

### Restore Procedure
```bash
# 1. Stop writers (leaves neighbors untouched!)
sudo systemctl stop lofi-citadel-api lofi-citadel-indexer lofi-citadel-telemetry

# 2. Preserve damaged DB for forensics & restore verified snapshot
TS=$(date -u +%Y%m%dT%H%M%SZ)
sudo -u lofi_citadel mv /opt/apps/lofi-citadel/data/citadel.sqlite "/opt/apps/lofi-citadel/data/citadel.corrupt-$TS.sqlite"
sudo -u lofi_citadel rm -f /opt/apps/lofi-citadel/data/citadel.sqlite-wal /opt/apps/lofi-citadel/data/citadel.sqlite-shm
gunzip -c /opt/apps/lofi-citadel/data/backups/citadel-<TARGET>.sqlite.gz | \
  sudo -u lofi_citadel tee /opt/apps/lofi-citadel/data/citadel.sqlite > /dev/null
sudo chmod 0600 /opt/apps/lofi-citadel/data/citadel.sqlite
sudo -u lofi_citadel sqlite3 /opt/apps/lofi-citadel/data/citadel.sqlite "PRAGMA integrity_check;"

# 3. Restart services & check health
sudo systemctl start lofi-citadel-api lofi-citadel-indexer lofi-citadel-telemetry
sudo bash infra/oracle/scripts/healthcheck.sh
```

---

## 12. Incident Response & Rollback Procedure

### Scenario A — Suspected Citadel Compromise / Active Abuse
1. **Pause Mutating On-Chain Entrypoints** (if contract-level): Trigger `citadel_core` circuit breaker via Ops Console or `AdminCap`.
2. **Isolate Public Ingress Immediately** (neighbors stay online):
   ```bash
   sudo mv /etc/caddy/conf.d/citadel.caddy /etc/caddy/conf.d/citadel.caddy.disabled
   sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
   ```
3. **Stop Citadel Services** (preserves `/opt/apps/lofi-citadel/data` and `journald` evidence):
   ```bash
   sudo systemctl stop lofi-citadel-api lofi-citadel-ai lofi-citadel-indexer lofi-citadel-telemetry
   ```
4. **Verify Zero Neighbor Impact:** Run `systemctl status` on all 8 neighbors + `verify-isolation.sh` + check `mongod` / Caddy logs for anomalies.
5. **Rotate Secrets:** Regenerate `LOFI_ADMIN_TOKEN`, `WEBHOOK_HMAC_SECRET`, and (if enabled) revoke/replace `GAS_RELAY_TESTNET_KEY` before re-enabling ingress.

### Scenario B — Bad Application Release Rollback (`< 30 seconds`)
```bash
sudo bash infra/oracle/scripts/rollback.sh
```
The rollback script atomically repoints `/opt/apps/lofi-citadel/release/current` to the previous known-good release directory, restarts `lofi-citadel-*` units in dependency order (`ai` → `api` → `indexer` → `telemetry`), and executes `healthcheck.sh` — automatically flagging failure if `/api/health` does not return `200 OK` within `15s`.

### Scenario C — Emergency Firewall Removal (Only If Debugging Confirmed Lockout)
Never flush the entire `nftables` ruleset (`nft flush ruleset` breaks host defenses!). Only remove the Citadel table if explicitly approved by host operator:
```bash
sudo nft delete table inet lofi_isolation
```
Re-apply immediately after debugging and re-run `verify-isolation.sh`.
