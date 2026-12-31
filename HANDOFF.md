# GLACIER (LOFI CITADEL) — Engineering & Truth Handoff

> [!IMPORTANT]
> **Current Production Status (`2026-12-31` · Track A Live / Track B Deferred):**
> - **Track A (Zero-Custody Mainnet App & Edge Worker):** Live at https://loficitadel.tgbakash64.workers.dev. Default network is `mainnet`. Unites 10-rule `poolIntegrityGuard.ts` (including live-wired Rule 8 asymmetric exit-tax / honeypot check and Rule 9 single-LP / creator-cluster concentration check in `tokenIntegrityRules.ts` + `swarmController.ts` + `UniversalCheckBar.tsx`, plus tightened Rule 6 `detectWashVolumeSuspect` dust guards), 4-tier `$0` keyless backup routing (Native 5-DEX Directory + DeepBook v3 + aliased Sui GraphQL swaps + DexScreener / DefiLlama / Hyperliquid / Gate.io), coin/URL/PTB forensics, `0%`-fee storage-rent reclaim, live Workers AI Squad SSE, Walrus Testnet SHA-256 check receipts, `/markets`, `/tribunal`, `/info` glossary, and clean-water treasury reads.
> - **Real Mainnet Proofs (On-Chain Verified):**
>   - Proof #1 (Rent Reclaim, `0%` fee): [`BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`](https://suiscan.xyz/mainnet/tx/BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM) (`+887,901 MIST` net reclaimed)
>   - Proof #2 (Swap Output Parity): [`7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`](https://suiscan.xyz/mainnet/tx/7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe) (`99.7779%` swap output / `99.6588%` all-in after gas)
> - **Track B (`move/glacier_guard` v2):** **`74/74` Sui Move tests passing** — strictly **`DEFERRED_AUDIT_MULTISIG`** (held pending external Move security audit and 2-of-3 hardware multisig publish; never hot-wallet published). All 9 legacy experimental Move packages under `move/experimental/` (`50/50` tests passing) stay **`QUARANTINED_PROTOTYPE`** (Testnet demo only for `aegis_vault` / `yeti_tribunal`).

---

## 1. Current Verified State (`2026-12-31`)

| Layer | Status | Verified Output |
| :--- | :---: | :--- |
| **Cloudflare Worker (`apps/web/worker/`)** | **LIVE** | Deployed at `https://loficitadel.tgbakash64.workers.dev`; `26/26` cross-checks passing in `docs/evidence/cross_check_report.json` (on `a162b7c`, `7160ms` total, `p50=1743ms`, `p95=4488ms`). Read-only guard on `POST /api/edge/sui-graphql` (`403` mutations, `413` >12 KB). `runRoastOrFlexCard` sends rounded `liquidityUsd` + `liquidityLabel` and normalizes raw USD floats in AI taglines. |
| **Pool Integrity Guard (`poolIntegrityGuard.ts`)** | **REAL** | All 10 deterministic rules implemented: Rules 1–7, 10 filter spoofed/wrapper/zombie/impostor/outlier/wash/phantom-APR pools; Rule 6 tightened so tiny dust samples (`haSUI` 9 swaps / `$4.42` / `71.0%`, `BLUE` 7 swaps / `$19.60` / `87.5%`) and normal 6–9 swap retail samples do not false-flag while real wash loops (`>=6` swaps / `<=2` wallets / `>=$250`, `>=6` swaps / `>=$1,000` / `>90%` top-2 dust-wallet bypass guard, or `>=10` swaps / `>=$1,000` / `>70%` top-2) are caught; Rules 8 & 9 wired into `swarmController.ts` and `UniversalCheckBar.tsx` via `tokenIntegrityRules.ts` (zero extra network calls, zero UI bloat, `VerdictSummaryCard` explanation/pill/`Share Card` synced, `NaN` & `suiUsdUsed === 0` false-positive guards); `directPoolInspector.ts` detects Bluefin `is_paused` alongside Cetus `is_pause`. |
| **Frontend Build & Anti-RE Gate** | **PASS** | `npm run build:packages` + `npm run build:web` clean; `verify-zero-rule-leak.mjs` scanned `576` dist files, `0` leaks, `forensics.worker=18.7 KB`; `no-fake-fallbacks-check.mjs` `10/10` rules passed. |
| **Vitest Suite** | **PASS** | `48 passed | 1 skipped (49)` files, `346 passed | 17 skipped (363)` tests (live-network tests gated on `RUN_LIVE_TESTS=1` / `RUN_MAINNET_TESTS=1`). |
| **Sui Move Suites (CI `52913883202`)** | **PASS** | `move/glacier_guard`: **`74/74`** (`DEFERRED_AUDIT_MULTISIG`). 9 quarantined packages in `move/experimental/*`: **`50/50`** (`aegis_vault` 11, `citadel_core` 10, `deepbook_forge` 4, `glacial_trials` 2, `kiosk_bridge` 2, `walrus_oracle` 5, `water_steward` 4, `yeti_legends` 2, `yeti_tribunal` 10). Total: **`124/124`**. |
| **Python AI Orchestrator (`pytest`)** | **PASS** | `25 passed, 1 warning` (`services/ai-orchestrator`). |
| **Rust Enclave Prototype (`cargo test`)** | **PASS** | `4 passed, 0 failed` (`ENCLAVE_READY_NOT_DEPLOYED` — no live AWS Nitro host). |
| **Shaders & 3D Assets** | **PASS** | `16/16` custom GLSL shaders pass `scripts/verify-shaders.mjs`; `63` `.glb` files in `apps/web/public/models/`. |
| **Supply Chain & Security Workflows** | **PASS** | `npm audit --omit=dev --audit-level=high`: `0 vulnerabilities`. All 5 workflows (`GLACIER CI` `7/7`, `Security Scanners`, `OpenSSF Scorecard`, `CodeQL SAST`, `DAST (OWASP ZAP) & Anti-RE (webcrack)`) passed on `f687115` (re-verified on final HEAD). |
| **Walrus Testnet Receipt Parity** | **PASS** | Live UI `Anchor Check Receipt (SHA-256 · Walrus Testnet)` round-trip verified on `a162b7c` via blob `l0G5MNFQwZD7_9E551g-WuYb7L1FghCwbQL43yPd9Kc` (`HTTP 200`, `392` bytes, `sha256:c63b2d20e2a2d8be72505e12bfa1e3818055cbe451e21ca415807f2d2312e30f`, includes `verdict: "CAUTION"` and `exitRetentionPct: 99.46`). |
| **Playwright E2E & Visual Audit** | **PASS** | Live `a162b7c` screenshots verified on desktop dark/light Home, Overview (`canonicalizePairKey` dedups reversed `SUI/USDC` vs `USDC / SUI`, singular `"1 trade"`), desktop dark left scrim (`WAL`/`CETUS` legible), reactive Share Card (`EXIT RETENTION / LIQ`, formatted `$82.6K`), and mobile `390×844` dark Home & `/tribunal` (`0` overflow, `0` pageerrors). `tests/e2e/citadel.spec.ts:220` live-pillar timeout bumped `15s` → `30s`. |

## 2. Honest Feature-Status Flags
- **`Track A`:** Live non-custodial Sui Mainnet web app + Cloudflare Worker (`GLACIER_KV` + `*/15 * * * *` Cron bound). Zero protocol fee, zero custody.
- **`DEFERRED_AUDIT_MULTISIG`:** `move/glacier_guard` v2 (`74/74` Move tests) held pending external audit + 2-of-3 hardware multisig Mainnet publish.
- **`QUARANTINED_PROTOTYPE`:** 9 legacy packages under `move/experimental/` (`aegis_vault` and `yeti_tribunal` deployed strictly as Testnet demos).
- **`ENCLAVE_READY_NOT_DEPLOYED`:** Rust enclave prototype passes `4/4` unit tests; no paid AWS Nitro EC2 enclave is deployed.
- **`SIMULATED_RED_TEAM`:** `/tribunal` runs 15 deterministic local single-field attack mutation suites (`0` funds risked); not an on-chain exploit runner.
- **`PARTIAL SAMPLE`:** Holder bubble map displays exact supply coverage % and `dataSource` badge whenever indexer/GraphQL covers `<100%` of total supply.
- **`QUOTE_ONLY` / `VALIDATOR_DRYRUN_*`:** Round-trip exit checks clearly distinguish quote checks from explicit 0-gas Sui validator dry-runs.

## 3. Deferred External / Manual Items
1. External Move security audit + 2-of-3 hardware multisig publish of `move/glacier_guard` v2 (`docs/MAINNET_MULTISIG_RUNBOOK.md`).
2. Grant / accelerator submissions requiring KYC/KYB (`docs/grants/`).
3. Paid Nitro Enclave deployment (optional; `$0` free stack remains default).

## 4. Key File Quick-Reference
- Pool Integrity Guard (Rules 1–10): [poolIntegrityGuard.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/poolIntegrityGuard.ts)
- Token Integrity Pipeline Adapters (Rules 8–9): [tokenIntegrityRules.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/tokenIntegrityRules.ts)
- Swarm Controller & Universal Check UI: [swarmController.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/swarmController.ts), [UniversalCheckBar.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/UniversalCheckBar.tsx)
- Cloudflare Edge Worker & On-Chain Swap Decoder: [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts), [onchainPoolSwaps.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/onchainPoolSwaps.ts), [nativeAmmDirectory.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/nativeAmmDirectory.ts)
- Pre-Sign Firewall UI: [TribunalArenaPanel.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/squad/TribunalArenaPanel.tsx)
- Verdict Card & Walrus Testnet Anchor: [ArcticVerdictCardModal.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/components/ArcticVerdictCardModal.tsx)
- Track B Move Vault (`74/74` tests, `DEFERRED_AUDIT_MULTISIG`): `move/glacier_guard/`
- Mainnet Proof Registry: [mainnetProofRegistry.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/proofs/mainnetProofRegistry.ts)
- Unit Tests (Pool Integrity, Backups, Rules 6/8/9): [dec31PoolIntegrityAndBackups.test.ts](file:///c:/Users/tgbak/lofi%20hackathon/tests/unit/dec31PoolIntegrityAndBackups.test.ts)
- Execution Checklist: [EXECUTION_CHECKLIST.md](file:///c:/Users/tgbak/lofi%20hackathon/docs/EXECUTION_CHECKLIST.md)

---

## 5. Historical Note (`2026-12-23` Pre-GLACIER Snapshot)
Earlier iterations of this file documented the initial `2026-12-23` prototype baseline (`55` unbaked GLBs, `8` Move packages / `32` tests, `14` shaders, `21` Vitest tests, synthetic DeepBook book fixtures, and unpublished Testnet packages). Those gaps were superseded across the Mainnet hardening, rebrand to **GLACIER**, Waves A–G (`bd622cf`), `fea23c2`, Round 2 (`855abed`–`f687115`), and Round 3 polish (`a162b7c`) recorded in git history and [docs/EXECUTION_CHECKLIST.md](docs/EXECUTION_CHECKLIST.md).
