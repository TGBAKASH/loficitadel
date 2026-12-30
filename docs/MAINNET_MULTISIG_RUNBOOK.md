# GLACIER Mainnet Multisig & `UpgradeCap` Custody Runbook

> **Status:** Ready for post-audit execution (Deferred per Decision 4 — **no Mainnet publish performed yet**).

## 1. Why Never Hold `UpgradeCap` or `AdminCap` on One Hot Wallet
If a single hot wallet key is compromised, an attacker can upgrade contract logic or pause registries globally. Sui Foundation Mainnet standards (`docs.sui.io`) require wrapping `UpgradeCap` inside a **Sui native multisig** backed by independent hardware signers (or restricting policy / calling `package::make_immutable`).

## 2. Create a 2-of-3 Sui Native Multisig Address
Generate or import 3 separate public keys (ideally 3 hardware wallets or physically separate devices):
```bash
sui keytool multi-sig-address \
  --pks <PK_1_BASE64> <PK_2_BASE64> <PK_3_BASE64> \
  --weights 1 1 1 \
  --threshold 2
```
Verify the derived `0x...` address twice and save the public-key config off-line.

## 3. Pre-Publish Gates (Every Box Must Be Checked)
- [ ] External audit / Sui \$10M Security Fund HackenProof DualDefense review closed with zero open Critical/High issues.
- [ ] `sui move test --path move/glacier_guard --coverage` green (`>= 90%`).
- [ ] `asymptotic-code/sui-prover` & `FuzzingLabs/sui-fuzzer` runs archived.
- [ ] `move/glacier_guard/Move.lock` pinned to exact audited commit SHA.
- [ ] Zero uncommitted local changes.

## 4. Dry-Run, Publish & Transfer Caps
Run:
```bash
MULTISIG_ADDR=0x<YOUR_2_OF_3_MULTISIG> bash move/scripts/mainnet_multisig_publish.sh
```
After publishing:
1. Immediately transfer **`UpgradeCap`** to `MULTISIG_ADDR`.
2. Immediately transfer **`AdminCap`** to `MULTISIG_ADDR`.
3. Optional maximum trust guarantee: call `0x2::package::make_immutable(upgrade_cap)` once logic is finalized.
4. Monitor `AuditReceiptAnchoredEvent`, `RegistryPauseEvent`, and `RegistryMigratedEvent` continuously.
5. Update `MAINNET_PROOF_REGISTRY` inside `packages/sui-engine/src/proofs/mainnetProofRegistry.ts`.

## 5. Incident Response & Emergency Pause (v2 Capability Model)
- Either the **`VaultOwnerCap`** holder (`pause_vault_by_owner` / `revoke_vault`) **or** the active epoch-matched **`GuardianCap`** holder (`pause_vault` / `revoke_vault_by_guardian`) can halt a vault immediately.
- Note: `revoke_vault_by_guardian` is **permanent**; if a guardian is compromised or decommissioned, strip/rotate it immediately with `rotate_guardian` or `remove_guardian` (epoch bump invalidates old caps without possessing them).
- Compromised scoped **`AgentCap`**s are revoked strictly by `ID` via `revoke_agent` (no need to possess the stolen cap).
- `CustodyVault<T>::owner_emergency_withdraw` remains usable even when the linked `GuardVault` is paused, revoked, or on an older version.
- Global `GuardRegistry` pause (`set_registry_paused`) and migration (`migrate_registry`, bounded to `<= CURRENT_VERSION`) require 2-of-3 `AdminCap` multisig approval.
- Follow [SECURITY.md](../SECURITY.md) for coordinated advisories and HackenProof triage.

## 6. Optional Free-Tier Cloudflare KV + 15-Minute OI History Cron
After authenticating `npx wrangler login`, create a free KV namespace and add these lines to `wrangler.jsonc` to persist zero-PII aggregate counters, stale-on-429 GeckoTerminal snapshots, and rolling 24h DeepBook OI history:
```jsonc
"kv_namespaces": [{ "binding": "GLACIER_KV", "id": "<YOUR_KV_NAMESPACE_ID>" }],
"triggers": { "crons": ["*/15 * * * *"] }
```
