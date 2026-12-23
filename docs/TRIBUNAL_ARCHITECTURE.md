# TRIBUNAL ARCHITECTURE — Yeti Tribunal

**Core Thesis:** *AI reasoning is untrusted.* Autonomous agents never hold unrestricted private keys. Every proposed Sui transaction passes through **adversarial challenge**, **deterministic PTB decoding & policy verification**, **validator dry-run effects comparison**, and **restricted enclave-gated authorization** before a single MIST moves — leaving an independently verifiable **Walrus evidence receipt** anchored on Sui.

```
User Intent (plain English or structured preset)
        │
        ▼
[1] Intent Policy Compiler (strict Zod / Pydantic schema — immutable after user signs)
        │  caps: maxAmount, allowedCoins, allowedPackages, allowedFunctions,
        │        allowedRecipients, maxSlippageBps, maxGasMist, expiresAtMs, nonce
        ▼
[2] 5-Agent Tribunal Swarm (GLACIER → ROUTER → RIPPLE → SENTINEL → ARCHIVIST)
        │  GLACIER:  proposes structured execution plan
        │  ROUTER:   constructs exact Sui PTB command spec & multi-DEX quote
        │  RIPPLE:   checks market freshness, cross-aggregator delta & toxicity
        │  SENTINEL: runs adversarial mutation tests & challenges assumptions
        │  ARCHIVIST: builds hash-chained ML-DSA-65 + Walrus evidence bundle
        ▼
[3] Deterministic Transaction Firewall (FAIL-CLOSED!)
        │  • Decodes actual PTB commands (never trusts AI prose!)
        │  • Checks package, module, function, args, amounts, recipients, gas, inputs
        │  • Rejects unknown command kinds, expired deadlines, reused nonces
        ▼
[4] Pre-Sign Simulation & Predicted-vs-Policy Diff
        │  • Sui GraphQL `simulateTransaction` (fail-closed if RPC unavailable!)
        │  • Verifies predicted balance changes & object mutations match policy
        ▼
[5] Nautilus Trusted Signer Gate (Enclave-Ready Rust + Move `0x2::nitro_attestation`)
        │  • Validates registered PCR0/PCR1/PCR2 measurement, expiry, nonce, digest
        │  • Signs only exact approved `txDigest` + policy hash
        │  • On-chain `yeti_tribunal` enforces registry, revocation, spend cap & nonce
        ▼
[6] Actual Execution → Post-Tx Predicted-vs-Actual Diff → Walrus Evidence Receipt
```

## Event-Driven Animation State Machine
Every 3D visual transition binds strictly to real emitted engine state — **never fake timers**:

`IDLE` → `AI_PROPOSAL_CREATED` → `ATTACK_STARTED` → `ATTACK_DETECTED` → `POLICY_VIOLATION`  
or clean execution path:  
`SIMULATION_STARTED` → `SIMULATION_PASSED` → `ATTESTATION_STARTED` → `ATTESTATION_VERIFIED` → `TRANSACTION_SUBMITTED` → `TRANSACTION_CONFIRMED` → `EVIDENCE_STORED`

## Key Modules
- **Shared types & schemas:** `packages/sui-engine/src/tribunal/types.ts`
- **Intent Policy Compiler:** `packages/sui-engine/src/tribunal/policyCompiler.ts`
- **15-Scenario Adversarial Red-Team Engine:** `packages/sui-engine/src/tribunal/redTeamEngine.ts`
- **Deterministic Fail-Closed PTB Firewall:** `packages/sui-engine/src/tribunal/ptbFirewall.ts`
- **Execution State Machine & Effects Diff:** `packages/sui-engine/src/tribunal/executionMachine.ts`
- **Evidence Receipt Builder (SHA-256 + ML-DSA-65 + Walrus):** `packages/sui-engine/src/tribunal/evidenceArchive.ts`
- **Sui Move Contract (`0x2::nitro_attestation`):** `move/yeti_tribunal/`
- **Rust Enclave Signer (Enclave-Ready):** `services/nautilus-enclave/`
- **Backend Endpoints:** `services/api-gateway/src/routes/tribunal.ts`
- **Interactive 3D & Red-Team Arena:** `apps/web/src/scenes/yeti-squad/SquadWarTableWorld.tsx`, `apps/web/src/modules/squad/TribunalArenaPanel.tsx`
