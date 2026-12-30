# GLACIER — Sui Move 2024 Package Layout & Mainnet Audit Scope

> **Audit Scope Rule:** ONLY **`move/glacier_guard`** is in Mainnet audit and multisig publish scope.
> All **9** packages under `move/experimental/` are **quarantined prototypes** and must NOT be published to Mainnet or included in audit scope.

## 1. Mainnet Audit Target (1 Package)

| Package | Path | Status | Purpose |
| :--- | :--- | :--- | :--- |
| **`glacier_guard`** | `move/glacier_guard` | `v2 — READY FOR EXTERNAL AUDIT` (NOT published) | Capability-bound policy vault (`VaultOwnerCap`, epoch-bound `GuardianCap`, revocable-by-ID `AgentCap`), `per_tx_limit <= daily_limit`, `migrate_vault` + `migrate_registry`, generic `CustodyVault<T>` with emergency withdrawal even when paused/revoked, and `GuardRegistry` SHA-256 + Walrus audit receipt table. |

Publish **only** via a post-audit 2-of-3 hardware Sui native multisig:
```bash
MULTISIG_ADDR=0x<VERIFIED_2_OF_3_MULTISIG> bash move/scripts/mainnet_multisig_publish.sh
```
See [MAINNET_MULTISIG_RUNBOOK.md](../docs/MAINNET_MULTISIG_RUNBOOK.md).

## 2. Quarantined Experimental Prototypes (9 Packages — Out of Mainnet Audit Scope)

| Package | Path | Historical Role | Quarantine Reason |
| :--- | :--- | :--- | :--- |
| `aegis_vault` | `move/experimental/aegis_vault` | Early agent session vault prototype | **Excluded — known broken patterns:** owned-object entry constructors block guardian/operator calls, and `revoke_operator_session` requires possessing `&mut OperatorSessionCap`. Replaced by `glacier_guard` v2. |
| `citadel_core` | `move/experimental/citadel_core` | Legacy `ProtocolConfig`, timelock, circuit breaker | Superseded prototype (`1001–1099`) |
| `deepbook_forge` | `move/experimental/deepbook_forge` | Legacy water-split wrapper & DCA escrow | Superseded prototype (`4001–4099`) |
| `glacial_trials` | `move/experimental/glacial_trials` | Legacy commit-reveal 1v1 PvP prototype | Hackathon prototype (`6001–6099`) |
| `kiosk_bridge` | `move/experimental/kiosk_bridge` | Legacy Kiosk perk verification prototype | Hackathon prototype (`7001–7099`) |
| `walrus_oracle` | `move/experimental/walrus_oracle` | Legacy Walrus DAG proof prototype | Superseded by `GuardRegistry` (`2001–2099`) |
| `water_steward` | `move/experimental/water_steward` | Legacy donation badge prototype | Hackathon prototype (`5001–5099`) |
| `yeti_legends` | `move/experimental/yeti_legends` | Legacy `YetiPass` XP NFT prototype | Hackathon prototype (`3001–3099`) |
| `yeti_tribunal` | `move/experimental/yeti_tribunal` | Legacy enclave attestation registry prototype | Superseded by `glacier_guard` (`enclave_registry.move`) |

*(Legacy `move/scripts/publish-mainnet.mjs` targets `move/experimental/*` only and is NOT used for `glacier_guard`.)*
