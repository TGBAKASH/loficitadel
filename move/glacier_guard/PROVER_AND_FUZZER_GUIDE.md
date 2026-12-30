# `glacier_guard` — Formal Verification (`sui-prover`) & Fuzzing (`sui-fuzzer`) Guide

> Verified upstream tool commits (read-only metadata checked 2026-12-27):
> - `asymptotic-code/sui-prover`: `ec5e3913529144a7902dabfb1265983463aaac97`
> - `FuzzingLabs/sui-fuzzer`: `3edc451dbe3da0eedd1e5a86288d62c75e02cdf4`

## Core Security Invariants to Prove / Fuzz (v2 `guard_vault.move`)
1. **Daily & Per-Tx Spend Conservation:** Across any sequence of `authorize_and_consume` / `owner_authorize_and_consume` calls within one fixed 24h window (`now < last_reset_ms + 86_400_000`), `amount_mist <= per_tx_limit_mist`, `spent_today_mist <= daily_spend_cap_mist`, and `spent_today_mist` is monotonically non-decreasing. (Exact rolling 24h windows are enforced off-chain in `@lofi-citadel/policy`.)
2. **Nonce Uniqueness:** No two successful `authorize_and_consume` or `owner_authorize_and_consume` invocations may share the same `nonce`.
3. **Revocation Finality:** Once `revoked == true`, `authorize_and_consume`, `owner_authorize_and_consume`, `unpause_vault`, `update_limits`, `mint_agent_cap`, `rotate_guardian`, `remove_guardian`, and `pause_vault_by_owner` must all abort with `EVaultRevoked` (while `owner_emergency_withdraw` on `CustodyVault<T>` remains usable).
4. **Strict Capability Binding:** No mutator accepts raw `sender == @addr` checks; every call requires matching `VaultOwnerCap` / `GuardianCap` (matching `active_guardian_epoch` & `!guardian_removed`) / active non-expired `AgentCap` bound to `object::id(vault)`.
5. **Bounded Version Migration:** `migrate_registry` and `migrate_vault` enforce `old_version < new_version <= CURRENT_VERSION`, preventing arbitrary version overshoots that would brick the shared object.
6. **Per-Vault Receipt Immutability:** `GuardRegistry.receipts` is keyed by `ReceiptKey { vault_id, receipt_sha256 }` so one vault cannot front-run another vault's receipt hash; duplicate anchoring for the same vault aborts with `EDuplicateReceipt`.
7. **Stolen `AgentCap` Revocation:** `revoke_agent` removes an `AgentCap` strictly by `ID` without possessing the stolen cap object.

## Exact Verified Commands (Linux / macOS / WSL 2)
```bash
# 1. Official Sui CLI Move tests + line/branch coverage (zero deprecation warnings)
sui move test --path move/glacier_guard --coverage
sui move coverage summary --path move/glacier_guard

# 2. Disassemble bytecode to audit exact exposed public surface
sui move disassemble move/glacier_guard/build/glacier_guard/bytecode_modules/guard_vault.mv

# 3. Formal verification via Asymptotic Sui Prover (Boogie + Z3)
# Official README recommends Homebrew + sibling specs/ package:
brew install asymptotic-code/sui-prover/sui-prover
# Sibling spec template:
#   workspace/glacier_guard/Move.toml
#   workspace/glacier_guard_specs/sources/guard_vault_specs.move
#   (uses #[mode(spec), ext(spec(prove, target = glacier_guard::guard_vault::authorize_and_consume))])

# 4. Stateful coverage-guided fuzzing via FuzzingLabs sui-fuzzer
git clone --recursive https://github.com/FuzzingLabs/sui-fuzzer.git
# Run stateful fuzzing using move/glacier_guard/sui-fuzzer.config.json
make CONFIG_PATH="../loficitadel/move/glacier_guard/sui-fuzzer.config.json" \
  TARGET_MODULE="guard_vault" \
  TARGET_FUNCTIONS="create_vault,update_limits,rotate_guardian,remove_guardian,mint_agent_cap,revoke_agent,authorize_and_consume,owner_authorize_and_consume,pause_vault,pause_vault_by_owner,unpause_vault,revoke_vault,revoke_vault_by_guardian,create_custody_vault,deposit_balance,owner_emergency_withdraw,anchor_audit_receipt,set_registry_paused,migrate_registry,migrate_vault"
```
