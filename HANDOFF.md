# GLACIER (LOFI CITADEL) — Engineering & Truth Handoff

> [!IMPORTANT]
> **Current Production Status (`2026-12-31` · Track A Live at `0c885ec`; local trust-hardening patch verified & awaiting deploy approval / Track B Deferred):**
> - **Track A (Zero-Custody Mainnet App & Edge Worker):** Deployed at https://loficitadel.tgbakash64.workers.dev (currently serving committed `0c885ec`; local working tree holds verified `HEL-01`–`HEL-09` hardening changes ready for commit/deploy once approved). Default network is `mainnet`. Unites 10-rule `poolIntegrityGuard.ts` (Rules 1–10 + Rule 6 dust guards preserved intact; Rules 8 & 9 live-wired and now separating `CONFIRMED_EXECUTION_RESTRICTION` vs `QUOTE_ONLY_ASYMMETRY` and `singleLpConcentrated` vs `creatorSupplyConcentrated`), 10-state `PoolLifecycleState` + Turbos Dec 28, 2026 wind-down `DEPRECATED` handling + Momentum `mmt_v3` + Bluefin `position_index`, 4-tier `$0` keyless backup routing (Native 5-DEX Directory + aliased Sui GraphQL swaps + DeepBook v3 `TOKEN_CLOB_PROXY` + DexScreener / DefiLlama / Hyperliquid / Gate.io with `deferStaleForLiveBackup: true` and `UNSUPPORTED_DEX_TAPE`), coin/URL/PTB forensics (dynamic `getManyCoinMetadataLive`), `0%`-fee storage-rent reclaim (`99.99%` Kiosk rebate & per-chunk dry-run isolation), live Workers AI Squad SSE, Walrus Testnet SHA-256 check receipts, `/markets`, `/tribunal`, `/info` glossary, and multi-asset `address.balances(first: 50)` clean-water treasury reads.
> - **Real Mainnet Proofs (On-Chain Verified):**
>   - Proof #1 (Rent Reclaim, `0%` fee): [`BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`](https://suiscan.xyz/mainnet/tx/BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM) (`+887,901 MIST` net reclaimed: `storageRebate=987901 - computationCost=100000`, re-verified read-only `2026-12-31`)
>   - Proof #2 (Swap Output Parity): [`7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`](https://suiscan.xyz/mainnet/tx/7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe) (`99.7779%` swap output / `99.6588%` all-in after gas; `status=SUCCESS` re-verified read-only `2026-12-31`)
> - **Track B (`move/glacier_guard` v2):** **`74/74` Sui Move tests passing** (historical CI `52913883202`, unchanged in working tree) — strictly **`DEFERRED_AUDIT_MULTISIG`** (held pending external Move security audit and 2-of-3 hardware multisig publish; never hot-wallet published). All 9 legacy experimental Move packages under `move/experimental/` (`50/50` tests passing) stay **`QUARANTINED_PROTOTYPE`** (Testnet demo only for `aegis_vault` / `yeti_tribunal`).

---

## 1. Current Verified State (`2026-12-31` Local Working Tree on `0c885ec`)

| Layer | Status | Verified Output |
| :--- | :---: | :--- |
| **Cloudflare Worker (`apps/web/worker/`)** | **PASS (Dry-Run)** | Live prod stays at `0c885ec` until deploy approval. Local patch bundles cleanly via `wrangler 4.177.0` (`--dry-run`: `550.28 KiB / gzip: 125.30 KiB`, `612` assets). Tiered NAT IP limits (`360/90/18` per 60s), `validateReadOnlyGraphqlQuery` (`403` mutations, `400` `>16` aliases or `>12` brace depth, `413` >12 KB), `deferStaleForLiveBackup: true` (`MAX_STALE_FALLBACK_SEC=900`), `inflightPoolInflow` single-flight coalescing (`200` concurrent → `1` upstream call in unit test), `UNSUPPORTED_DEX_TAPE`, `TOKEN_CLOB_PROXY` scoping, and 3-hop `ProtectedTreasury` walk pinned to verified Mainnet `0xdeeb7a46...c270::deep::protectedtreasury`. Historical prod cross-check: `26/26` on `a162b7c` (`docs/evidence/cross_check_report.json`). |
| **Pool Integrity Guard (`poolIntegrityGuard.ts`)** | **REAL** | All 10 deterministic rules & Rule 6 dust guards (`haSUI`, `BLUE`, `<$50` 3rd+ wallet bypass) preserved intact. Added 10-state `PoolLifecycleState`, `DEPRECATED_DEX_PROTOCOLS` (`turbos` Dec 28, 2026 wind-down; `suiswap`), NFKC/zero-width normalization in impostor check, `UNVERIFIED` / `UNVERIFIED_ORACLE_UNAVAILABLE` when `suiUsd <= 0`. `evaluatePoolIntegrity` now also wired into `dexScreenerClient.ts` `summarizePools` (single + batch) and `aiOrchestratorEdge.ts`. |
| **CDES & Holder Forensics (`holderAndLpForensics.ts`)** | **REAL** | 8-label `WalletRelationshipLabel`, 4-tier `WalletEvidenceTier`, `entityRegistry.ts` common-infrastructure flags (`0x6`, `0xb`, Aftermath, FlowX, Wormhole), directional deployer funding (`>=0.02 SUI` out / `>=0.01 SUI` in, excluding DEX/infra `MoveCallCommand`s via live `kind.commands.nodes` schema) with `evidenceTxDigest`, BigInt share math, and strict `<100%` partial-sample rule (`totalSampleRaw < exactTotalSupplyRaw`, rounded `100` clamped to `99.999`, hatched `Uncovered Supply` segment, zero-balance creator anchor excluded from supply). |
| **Browser GeckoTerminal Bypass Removal** | **PASS** | `0` `api.geckoterminal.com` references in `apps/web/src/`. `AmmCoinDepthPanel.tsx` routes strictly via Worker with `Reference Token Price Series (Off-Pool)` / `Cached Xm ago` indicators. All `geckoTerminalClient.ts` direct calls gated behind `import.meta.env.DEV`. `inflow-batch` chunks set to `20`. |
| **Frontend Build & Anti-RE Gate** | **PASS** | `npm --workspace @lofi-citadel/sui-engine run build` + `npm run build:web` clean (`3236 modules`, `commit=0c885ec`); `verify-zero-rule-leak.mjs` scanned `576` dist files, `0` leaks, `forensics.worker=18.7 KB`; `no-fake-fallbacks-check.mjs` `10/10` rules passed. |
| **Vitest Suite** | **PASS** | `50 passed | 1 skipped (51)` files, `382 passed | 17 skipped (399)` tests (`7.94s`; includes `dec31GlacierTrustFixes.test.ts` and `hel08AndDeepTreasuryFixes.test.ts` covering 14 Pool Risk, 12 CDES, provider failover, GraphQL alias/depth, NAT rate limiters, Rule 8/9 parity, Wellspring `address.balances` + `effects.status`, `txForensics` dynamic decimals, Kiosk `99.99%` rebate & per-chunk isolation, live `$DEEP` `deep::protectedtreasury` parity, and 2 live `workerDefault.fetch()` integration tests; `17` live-network tests remain gated on `RUN_LIVE_TESTS=1` / `RUN_MAINNET_TESTS=1`). |
| **Sui Move Suites (CI `52913883202`)** | **PASS (Historical)** | Untouched by local edits. `move/glacier_guard`: **`74/74`** (`DEFERRED_AUDIT_MULTISIG`). 9 quarantined packages in `move/experimental/*`: **`50/50`**. Total: **`124/124`**. |
| **Python AI Orchestrator (`pytest`)** | **PASS (Historical)** | Untouched by local edits. `25 passed, 1 warning` (`services/ai-orchestrator`). |
| **Rust Enclave Prototype (`cargo test`)** | **PASS (Historical)** | Untouched by local edits. `4 passed, 0 failed` (`ENCLAVE_READY_NOT_DEPLOYED` — no live AWS Nitro host). |
| **Shaders & 3D Assets** | **PASS (Historical)** | Untouched by local edits. `16/16` custom GLSL shaders pass `scripts/verify-shaders.mjs`; `63` `.glb` files in `apps/web/public/models/`. |
| **Supply Chain & Secret Hygiene** | **PASS** | `wrangler` pinned to `4.177.0` in `apps/web/package.json` & locked in `package-lock.json`. `npm audit --omit=dev --audit-level=high`: `0 vulnerabilities`. `secret-scan.mjs`: `0` secrets in tracked/committable files (`2` strictly in gitignored local `.env`). Local `verify-edge-concurrency.mjs` harness passed. 5 remote CI workflows passed historically on `f687115` (not yet re-run on local patch). |
| **Walrus Testnet Receipt Parity** | **PASS (Historical)** | Live UI round-trip verified on `a162b7c` via blob `l0G5MNFQwZD7_9E551g-WuYb7L1FghCwbQL43yPd9Kc` (`HTTP 200`, `392` bytes, `sha256:c63b2d20e2a2d8be72505e12bfa1e3818055cbe451e21ca415807f2d2312e30f`). |
| **Playwright E2E & Visual Audit** | **PASS (Historical `a162b7c`)** | Verified on deployed `a162b7c` (desktop/mobile dark & light). Not yet re-captured against the uncommitted local `HEL-01`–`HEL-09` build (see `GLACIER_FINAL_RELEASE_AUDIT.md` §14). |

## 2. Honest Feature-Status Flags
- **`Track A`:** Live non-custodial Sui Mainnet web app + Cloudflare Worker (`GLACIER_KV` + `*/15 * * * *` Cron bound). Zero protocol fee, zero custody.
- **`DEFERRED_AUDIT_MULTISIG`:** `move/glacier_guard` v2 (`74/74` Move tests) held pending external audit + 2-of-3 hardware multisig Mainnet publish.
- **`QUARANTINED_PROTOTYPE`:** 9 legacy packages under `move/experimental/` (`aegis_vault` and `yeti_tribunal` deployed strictly as Testnet demos).
- **`ENCLAVE_READY_NOT_DEPLOYED`:** Rust enclave prototype passes `4/4` unit tests; no paid AWS Nitro EC2 enclave is deployed.
- **`SIMULATED_RED_TEAM`:** `/tribunal` runs 15 deterministic local single-field attack mutation suites (`0` funds risked); not an on-chain exploit runner.
- **`PARTIAL SAMPLE`:** Holder bubble map and distribution bar display exact supply coverage % and `dataSource` badge whenever indexer/GraphQL covers **`<100%`** of total supply (`99.999%` max when partial — never hidden behind a `99.9%` threshold), with hatched `Uncovered Supply` visualization.
- **`QUOTE_ONLY` / `VALIDATOR_DRYRUN_*`:** Rule 8 and round-trip exit checks clearly distinguish quote-only asymmetry (`CAUTION`) from confirmed `DenyCap` / validator dry-run execution restrictions (`AVOID`).
- **`DEPRECATED` (Turbos Finance):** Officially winding down as of Dec 28, 2026 (60-day self-service LP exit window closing Feb 26, 2027); excluded from default yield aggregation and marked exit-only.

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
