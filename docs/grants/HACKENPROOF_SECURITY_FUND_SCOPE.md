# GLACIER — Sui \$10M Security Fund / HackenProof Audit Scope Packet

> **Target Program:** Sui Security Expansion Program (HackenProof DualDefense / subsidized audit contest / formal verification)
> **Status:** Scope prepared — ready to submit once commit is tagged & frozen for review.

---

## 1. Exact Audit Scope (Frozen Minimal Surface)

| Package | Path | Edition & Framework Pin | Lines (Source) | Mainnet Target? |
| :--- | :--- | :--- | :--- | :--- |
| **`glacier_guard`** | `move/glacier_guard/sources/guard_vault.move` | `edition = "2024"`, commit `a303423c935923b65499483aaf0a6c53b376cf37` | `353` | **Yes** |

**Explicitly Out of Scope for Mainnet Audit:** `move/experimental/*` (archived hackathon lab prototypes, clearly flagged non-Mainnet) and `services/nautilus-enclave` (`ENCLAVE_READY_NOT_DEPLOYED`).

*(Optional secondary audit target if included in web/API contest scope: `apps/web/worker/index.ts` and `packages/edge-intel/src/*` — rate limits, SSRF bounds, CORS, RDAP/blocklist parsing, zero secret echo.)*

---

## 2. Threat Model & Assets at Risk
- **Protected Assets:** Authorized autonomous-agent / user spend caps (`GuardVault`), global receipt integrity (`GuardRegistry::receipts`), and governance capabilities (`AdminCap`, `UpgradeCap`).
- **Attacker Capabilities:** Arbitrary unprivileged caller, compromised AI agent submitting crafted parameters/replayed nonces, compromised `guardian` key (must be able to pause/revoke ONLY — **never** unpause or consume funds), stale package-version call after upgrade, or spam receipt anchoring attempting to bloat shared-object size.
- **Explicit Out-of-Scope:** Compromise of the 2-of-3 hardware multisig holding `AdminCap`/`UpgradeCap`, or L1 Sui consensus failure.

## 3. Core Invariants Verified by Tests (`move/glacier_guard/tests/glacier_guard_tests.move`)
1. `spent_today_mist <= daily_spend_cap_mist` within any rolling `86_400_000 ms` window (checked `u128` addition).
2. `guardian != @0x0 && guardian != owner` (strict separation of duties).
3. Single-use bounded nonces stored in `sui::table::Table` (O(1) object size; zero 250 KB vector-bloat DoS).
4. `revoked == true` permanently blocks both `authorize_and_consume` and `unpause_vault`.
5. `VaultOwnerCap` is strictly bound (`owner_cap.vault_id == object::id(vault)`).
6. Shared `GuardRegistry` enforces `registry.version == CURRENT_VERSION` and monotonic `new_version > registry.version` migration guarded by `&AdminCap`.
7. Duplicate `receipt_sha256` anchoring always aborts (`EDuplicateReceipt`).

## 4. Key Questions Requested of Auditors
1. Any possibility of `VaultOwnerCap` mismatch, transfer-induced lockup, or bypass of `guardian` vs `owner` privileges?
2. Any clock-boundary edge case around `now >= last_reset_ms + 86_400_000`?
3. Any dynamic-field / `Table` griefing vector on `GuardRegistry::receipts` or `GuardVault::used_nonces`?
4. Confirmation of zero unintended `public` entry points in disassembled bytecode (`sui move disassemble`).
5. Review of `apps/web/worker/index.ts` SSRF defenses (`redirect: 'error'` on untrusted/proxy fetches, `MAX_UPSTREAM_BYTES`, `AbortSignal.timeout`).

## 5. Governance & Disclosure
- Vulnerability disclosure policy & 90-day safe harbor: [`SECURITY.md`](../../SECURITY.md)
- Mainnet multisig custody runbook: [`docs/MAINNET_MULTISIG_RUNBOOK.md`](../MAINNET_MULTISIG_RUNBOOK.md)
- Local `sui-prover` & `sui-fuzzer` guide: [`move/glacier_guard/PROVER_AND_FUZZER_GUIDE.md`](../../move/glacier_guard/PROVER_AND_FUZZER_GUIDE.md)
