# TEE THREAT MODEL — Nautilus & Restricted Agent Execution

## Official MystenLabs Nautilus Model (Verified Against `docs.sui.io` & `0x2::nitro_attestation`)
- **Enclave Image (`.eif`):** Reproducible build producing three SHA-384 Platform Configuration Registers:
  - **`PCR0`**: hash of enclave image file (`.eif`)
  - **`PCR1`**: hash of enclave Linux kernel & boot image
  - **`PCR2`**: hash of enclave application container / binary
- **Hardware Attestation (`NSM`):** Running AWS Nitro Enclave queries `/dev/nsm` to emit a CBOR/COSE attestation document containing its ephemeral public key, `timestamp`, optional `user_data`, and PCRs `0–4, 8` (plus non-zero custom PCRs), signed by the **AWS Nitro Root CA**.
- **On-Chain Sui Verification (`0x2::nitro_attestation`):**
  1. `sui::nitro_attestation::load_nitro_attestation(attestation_bytes, clock)` parses CBOR/COSE, verifies AWS certificate chain & timestamp, and aborts on `ENotSupportedError (0)`, `EParseError (1)`, `EVerifyError (2)`, or `EInvalidPCRsError (3)`.
  2. Our Move module `yeti_tribunal::enclave_registry` iterates `pcrs(&doc)`, compares `PCR0`, `PCR1`, and `PCR2` byte-for-byte against admin-pinned expected values, extracts `public_key(&doc)`, and stores the registered enclave object only if every check passes.
  3. **No arbitrary claimed PCR strings are ever accepted as proof.**

## Trust Boundaries & Mitigations

| Attack Surface | Threat | Enforcement Control |
| :--- | :--- | :--- |
| **LLM / Agent Prompt Injection** | Malicious token metadata, web pages, or tool outputs alter swap recipient or amount | Intent Policy is compiled & frozen by the user **before** agent execution; `ptbFirewall` decodes raw PTB bytes and rejects mutations |
| **Compromised Host OS (Parent EC2)** | Attacker inspects parent RAM or swaps signing binary | Signing key generated inside Nitro Enclave ephemeral memory (`zeroized` on exit); swapped binary changes `PCR0`/`PCR2`, rejected by `load_nitro_attestation` |
| **Key Extraction via API** | Caller requests raw signature for arbitrary digest | Enclave signer validates policy hash, expiry, unused nonce, allowed Move target, spend cap, and gas ceiling **before** signing |
| **Replay / Double-Spend** | Captured valid signed tx or intent replayed | On-chain `NonceRegistry` (`Table<vector<u8>, bool>`) + enclave LRU/persistent nonce tracker + strict `expires_at_ms` against Sui `Clock` |
| **Simulation Outage Bypass** | RPC fails and client falls back to "optimistic approve" | **Strict fail-closed:** missing simulation response always returns `DENY (SIMULATION_UNAVAILABLE)` |
| **Arbitrary Third-Party Move Calls** | Move vault cannot intercept arbitrary non-cooperating contracts | Explicitly restricted to registered protocol adapters; non-adapted PTBs require **direct user wallet signing** |
| **Stale Market Price Manipulation** | Agent quotes cached 30m-old DEX price to justify bad slippage | `RIPPLE` freshness gate rejects quotes older than `maxAgeMs` (`30_000 ms` default) |
| **Revoked / Outdated Enclave** | Vulnerability found in previous enclave version | Admin `revoke_enclave` flips `active = false` + `update_pcrs` rotates allowed hashes; all future verifications abort immediately |
| **Side-Channel / Logging Leaks** | Secret keys, seeds, or auth tokens logged to stdout/Walrus | Strict allowlist redaction; Walrus evidence contains digests, hashes, policy metadata, and public verdicts **only** |

## Honest Deployment Status Matrix

| Layer | Current Status | Notes |
| :--- | :--- | :--- |
| **Sui Move `yeti_tribunal` (`0x2::nitro_attestation`)** | **Verified Local Build / Test** (Phase 9) | Compiled & tested with `sui 1.86.1` |
| **Rust `services/nautilus-enclave` Signer Crate** | **Enclave-Ready Source** (Phase 8) | `cargo`/`rustc` not installed locally; reproducible Dockerfile/Nitro scripts documented for Linux EC2 |
| **AWS Nitro Enclave Runtime & Hardware PCRs** | **Not Yet Deployed** | Requires AWS EC2 Nitro-enabled Linux host (`c5/m6i/c6i`) & IAM/VPC setup — unavailable in this Windows session |
| **Live Attested On-Chain Registration** | **Not Yet Executed** | Pending live AWS Nitro attestation document; **never faked** |
