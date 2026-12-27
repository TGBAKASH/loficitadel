# `glacier_guard` — Formal Verification (`sui-prover`) & Fuzzing (`sui-fuzzer`) Guide

## Core Security Invariants to Prove / Fuzz
1. **Daily Spend Conservation:** Across any sequence of `authorize_and_consume` calls within one 24h window (`now < last_reset_ms + 86_400_000`), `spent_today_mist <= daily_spend_cap_mist` and `spent_today_mist` is monotonically non-decreasing.
2. **Nonce Uniqueness:** No two successful `authorize_and_consume` invocations may share the same `nonce`.
3. **Revocation Finality:** Once `revoked == true`, neither `authorize_and_consume` nor `unpause_vault` may ever succeed.
4. **Capability Binding:** No call to `authorize_and_consume`, `unpause_vault`, or `anchor_audit_receipt` may succeed with a `VaultOwnerCap` whose `vault_id != object::id(vault)`.
5. **Version Gate:** After `migrate_registry(reg, &admin, v)` where `v > CURRENT_VERSION`, version-checked mutators abort with `EWrongVersion`.
6. **Receipt Immutability:** Once `receipt_sha256` is inserted into `GuardRegistry::receipts`, duplicate anchoring aborts with `EDuplicateReceipt`.

## Trusted Official-Org Commands (Run on Linux / WSL 2)
```bash
# 1. Official Sui CLI Move tests + line/branch coverage
sui move test --path move/glacier_guard --coverage
sui move coverage summary --path move/glacier_guard

# 2. Disassemble bytecode to confirm zero unintended public entry points
sui move disassemble move/glacier_guard/build/glacier_guard/bytecode_modules/guard_vault.mv

# 3. Formal verification via Asymptotic Sui Prover (Boogie + Z3)
# Repo: https://github.com/asymptotic-code/sui-prover
sui prover --path move/glacier_guard

# 4. Stateful coverage-guided fuzzing via FuzzingLabs sui-fuzzer
# Repo: https://github.com/FuzzingLabs/sui-fuzzer
sui-fuzzer fuzz --path move/glacier_guard
```
