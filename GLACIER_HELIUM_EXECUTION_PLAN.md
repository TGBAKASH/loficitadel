# GLACIER — PRINCIPAL ENGINEERING AUDIT, DEEP RESEARCH & MASTER EXECUTION PLAN FOR HELIUM

> **Project:** GLACIER (`lofi hackathon`, formerly *LOFI CITADEL*)  
> **Repository Root:** `c:\Users\tgbak\lofi hackathon` | **Branch / HEAD:** `main` @ `0c885ec` (clean working tree)  
> **Live Production Worker:** https://loficitadel.tgbakash64.workers.dev (`buildVersion: "0c885ec"`, verified live `2026-12-31`)  
> **Planning Model:** Carbon High (Research, Audit & Blueprint Only — Zero Source Edits)  
> **Execution Model:** Helium (Direct Implementation Target)  
> **Guiding Principle:** **Make Glacier trustworthy before making it bigger.** Return explicit `unknown`, `unavailable`, `unverified`, `stale`, or `partial` states whenever evidence is insufficient. Never mask uncertainty with plausible defaults.  
> **Cost Constraint:** `\$0` free-tier infrastructure only (Cloudflare Workers/KV free tier, public Sui Mainnet GraphQL/JSON-RPC, keyless public market endpoints).

---

## 1. Executive summary

Glacier is an ambitious, genuinely live zero-custody Sui Mainnet intelligence and safety application. Direct verification against Sui Mainnet GraphQL, Walrus Testnet, and the deployed Cloudflare Worker (`0c885ec`) confirms that its core infrastructure is real—not mockware:
- **Both on-chain Mainnet proofs in [HANDOFF.md](file:///c:/Users/tgbak/lofi%20hackathon/HANDOFF.md) are MIST-exact:** Storage Rent Reclaim (`BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`, `+887,901 MIST` net reclaimed, `0` protocol fee, matching live Sui `storage_rebate_rate = 9999` bps) and Round-Trip Swap Parity (`7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`, `99.7779%` pure swap parity, `99.6588%` two-leg all-in parity after gas).
- **Walrus Testnet cryptographic receipt** (`l0G5MNFQwZD7_9E551g-WuYb7L1FghCwbQL43yPd9Kc`) resolves HTTP `200` and matches `sha256:c63b2d20e2a2d8be72505e12bfa1e3818055cbe451e21ca415807f2d2312e30f` byte-for-byte.
- **Zero-custody & security hygiene baselines hold:** `0` production `npm audit` high/critical vulnerabilities, `0` tracked secrets (`scripts/secret-scan.mjs`), `10/10` static anti-fake-fallback guards pass (`scripts/no-fake-fallbacks-check.mjs`), read-only edge GraphQL proxy blocks mutations (`403`) and `>12 KB` bodies (`413`), and Track B (`move/glacier_guard`) plus experimental Move packages (`move/experimental/*`) are properly quarantined off Mainnet.

However, **end-to-end code and runtime path tracing uncovered eight critical (`P0`) trustworthiness defects** where passing unit tests (`346` Vitest) and `26/26` cross-checks did not prevent misleading blockchain conclusions, broken provider failover, false insider accusations, or uninspected DEX struct mismatches:

1. **4-Tier GeckoTerminal Failover Is Short-Circuited by `<24h` Stale KV `HTTP 200` Responses & Unpaced Client Calls (`ISS-01`, `ISS-02`, `ISS-03`, `ISS-04`):**
   - In [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L488-L496) and [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L565-L573), `cachedCoalescedUpstreamJson` returns `<24h` stale KV payloads with **HTTP `200`** (`res.ok === true`, `X-Glacier-Stale: 1`) whenever GeckoTerminal returns `429`/`5xx` or `geckoBreaker` is open. Because `/api/edge/market/gecko-screener`, `/api/edge/market/pool-ohlcv`, `/api/edge/market/pool-trades`, and `/api/edge/market/gecko-inflow` only trigger fallback tiers on `if (!res.ok)`, **their backup tiers never run whenever any `<24h` stale KV entry exists**—serving hours-old cached data or propagating rate-limit flags instead of live on-chain data.
   - When Tier 3 (`fetchOnChainPoolSwaps`) *is* reached on `/api/edge/market/gecko-inflow?poolAddress=...` ([index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L3422)), `rawCoinTypesHint` is omitted, so [onchainPoolSwaps.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/onchainPoolSwaps.ts#L454-L461) never queries `coinMetadata`, leaving decimals `null` and returning `0` trades for **every token outside the 19 hardcoded `VERIFIED_SUI_TOKENS`**.
   - On `/api/edge/market/inflow-batch` ([index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L2769)), unsupported DEX swap event structs (Aftermath AMM, FlowX v3, Kriya, Cetus DLMM) return `0` parsed swaps and are falsely stamped **`QUIET_ZERO_TRADES`** (*"Verified 0 executed trades"*), while `rateLimited` is set globally to `true` whenever `geckoBreaker.open` is true even if backups succeeded (`L2842, L2852`).
   - Meanwhile, [AmmCoinDepthPanel.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/AmmCoinDepthPanel.tsx#L134-L150) (`loadOhlcv`) and `L305-310` (`fetchTape`) fire unpaced browser-direct requests to `api.geckoterminal.com` on Edge `5xx`, burning the user's shared IP `30 req/min` quota, and [geckoTerminalClient.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/geckoTerminalClient.ts#L1126-L1128) aborts *before* calling the Worker when client-side `geckoCooldownUntil` is set.
   - Several backup tiers silently substitute **non-equivalent metrics**: token-wide multi-DEX TVL/volume packed into a single `topPoolAddress` row ([nativeAmmDirectory.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/nativeAmmDirectory.ts#L681-L695)), Gate.io CEX `USDT` candles/volume cached under a Sui `poolAddress` ([onchainPoolSwaps.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/onchainPoolSwaps.ts#L818-L855)), and DeepBook CLOB `*_USDC` volume mapped onto an AMM `poolAddress` ([index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L2681-L2716)).

2. **Three Primary Market & AI Paths Completely Bypass `poolIntegrityGuard.ts` (`ISS-05`):**
   - The 10-rule [poolIntegrityGuard.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/poolIntegrityGuard.ts) is well-designed and **must be preserved**, not rewritten. However, [dexScreenerClient.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/dexScreenerClient.ts#L557-L571) (`fetchDexScreenerTokenLive`), `L680-752` (`fetchDexScreenerBatchLive`), and [aiOrchestratorEdge.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/aiOrchestratorEdge.ts#L675-L691) (`gatherLiveCoinEvidence`) **never invoke `evaluatePoolIntegrity`**. Spoofed one-sided `\$157M` pools, `Dex_steamm` wrappers, zombie pools, and price outliers directly win `priceUsd`, `topPoolAddress`, and `totalLiquidityUsd` on `/check`, Home cards, wallet valuation, and AI `LIQ-1` evidence.

3. **False "Co-Funded Insider" Wallet Clustering Cascades into RED `AVOID — Concentrated LP / Creator` Verdicts (`ISS-06`):**
   - [holderAndLpForensics.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/holderAndLpForensics.ts#L221-L265) brands **every address appearing anywhere in `effects.balanceChanges` of the deployer's oldest 15 sent transactions** as `deployerCoFunded: true` (*"co-funded insider"*), without checking balance delta direction (`+` vs `-`), coin type (`0x2::sui::SUI` gas funding vs swap fills), `isPool`, or known infrastructure ([entityRegistry.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/entityRegistry.ts) is completely unwired dead code).
   - Rule 9 in [tokenIntegrityRules.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/tokenIntegrityRules.ts#L132-L160) sums `deployerPct + coFundedPct` across token holders and at `>= 35%` flips the top verdict in [UniversalCheckBar.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/UniversalCheckBar.tsx#L865-L875) to RED **`AVOID — Concentrated LP / Creator`**, conflating token supply holdings (including protocol treasuries, vesting vaults, and market makers) with LP concentration. Furthermore, [HolderDistributionBar.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/HolderDistributionBar.tsx#L20-L26) plots `shareOfSamplePct` instead of `shareOfTotalSupplyPct` (inflating partial 200-coin samples to `100%`) and fails to exclude `isPool` from the insider segment.

4. **On-Chain DEX Pool Inspector Fails on Live Turbos, Bluefin & Momentum Move Structs + Turbos Dec-2026 Platform Wind-Down (`ISS-07`):**
   - Live Mainnet Move verification proved: (a) **Turbos** uses **3** type arguments `Pool<CoinA, CoinB, FeeType>` and `unlocked: bool`—so [directPoolInspector.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/directPoolInspector.ts#L19-L23) (2 type args) matches **0 Turbos pools**; worse, **Turbos Finance initiated an orderly platform wind-down in late December 2026** (swaps/deposits disabled; 60-day LP withdrawal window closes **February 26, 2027**), meaning Turbos pools must carry an explicit **`Deprecated`** lifecycle status rather than active swap/yield recommendations; (b) **Bluefin Spot** stores `position_index` at top level (`L171-180` looks inside non-existent `position_manager`, always yielding `lpPositionCount = null`); (c) **Momentum (`mmt_v3`)** (`0x70285592...::pool::Pool<X, Y>`) is omitted entirely; and (d) when all pools are `PAUSED` (`isPaused: true`) with `>=\$2,500` reserves, `overallVerdict` (`L291-299`) still returns **`REAL_DEPTH`**.

5. **Cross-Module Verdict Contradictions on `$DEEP`, `DenyCap`, Rule 8 Exit Quotes, and Bubble Map `<80%` Partial Badge (`ISS-08`):**
   - [aiOrchestratorEdge.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/aiOrchestratorEdge.ts#L603-L605) lacks the 3-hop `0x2::coin::ProtectedTreasury` check present in [deepCoinSecurity.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/deepCoinSecurity.ts#L716-L777), causing `AiInterrogationCard` to warn `PRIVILEGED_CAUTION` on `\$DEEP` right below `UniversalCheckBar`'s green `Locked (ProtectedTreasury)`.
   - [agentExecutionGraph.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/agents/agentExecutionGraph.ts#L175) treats an active `DenyCap` freeze authority as mere `CAUTION`, contradicting `UniversalCheckBar` and `aiOrchestratorEdge`.
   - Rule 8 labels aggregator 1-SUI round-trip quote failure/slippage as *"Exit Blocked / Honeypot Risk"* without separating **confirmed execution restrictions** (`DenyCap` / validator dry-run abort) from **quote asymmetry / thin route warnings**.
   - [HolderBubbleClusterCanvas.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/HolderBubbleClusterCanvas.tsx#L315) hides the `PARTIAL SAMPLE` badge whenever `coverageOfTotalSupplyPct >= 80` (contradicting [HANDOFF.md](file:///c:/Users/tgbak/lofi%20hackathon/HANDOFF.md)'s `<100%` claim) AND hides it completely when total supply is unknown (`supplyBasis === 'sample_only'`).

### Master Execution Budget (`5h 15m` Total — Within the `5–6h` Window)
- **Carbon High Audit, Live Verification & Blueprint (Completed):** `~1h 15m`
- **Helium Implementation (`HEL-01` → `HEL-09`, Mandatory `P0` + Essential `P1`):** `2h 55m`
- **Helium Independent Verification, Stress Testing & Release Gate (`HEL-10`):** `1h 05m`
- **Optional Buffer (`HEL-OPT-11`, Bounded Token Flow Timeline):** `35m` *(attempt only if `HEL-01`..`HEL-10` pass ahead of schedule)*

---

## 2. Verified project baseline

> **Note on Handoff Filename:** Prompt Section 2 references `HANDOFF(2).md` (*"project state as of December 31, 2026"*). In the workspace root, that exact document exists at [HANDOFF.md](file:///c:/Users/tgbak/lofi%20hackathon/HANDOFF.md) (`9,405` bytes, header `Last Updated: 2026-12-31`, `HEAD = a162b7c` + commit `0c885ec` sync). All claims in `HANDOFF.md` were reconciled line-by-line against `HEAD = 0c885ec` and live Mainnet/Worker responses.

### 2.1 Repository, Git, and Live Deployment State (`2026-12-31`)

| Baseline Dimension | Observed Value | Evidence / Command Verified |
| :--- | :--- | :--- |
| **Git Branch & HEAD** | `main` @ `0c885ec` (`docs: sync HANDOFF.md with Rule 6 micro-sample wash fix, 346 Vitest, 26/26 cross-checks`) | `git status --short -b` & `git log -n 10 --oneline` |
| **Working Tree State** | Clean (`0` staged, `0` unstaged, `0` untracked modifications prior to this plan file) | `git status --short` |
| **Recent Commit Lineage** | `0c885ec` ← `a162b7c` (Rule 6 dust-sample wash guard) ← `ff448d6` (Rules 8 & 9 + VerdictSummaryCard/ShareCard sync) ← `24a8428` (4-tier backup routing) ← `d4c0576` (Bubble Map pan/zoom) ← `e2a0044` (7-rule Pool Integrity Guard) | `git log -n 10` |
| **Live Production Worker** | `https://loficitadel.tgbakash64.workers.dev` returns HTTP `200` on `/api/edge/health` with `"buildVersion": "0c885ec"`, `"network": "mainnet"`, `"kvBound": true`, `"aiBound": true` | Read-only HTTP `GET /api/edge/health` |
| **Cross-Check Evidence Report** | [cross_check_report.json](file:///c:/Users/tgbak/lofi%20hackathon/docs/evidence/cross_check_report.json) records `26/26` passed at `commit: "a162b7c"` (`1` doc-only commit behind `0c885ec`) | Direct read of `docs/evidence/cross_check_report.json` |
| **Supply-Chain & Static Guards** | `npm audit --omit=dev --audit-level=high` → `0 vulnerabilities`; `node scripts/no-fake-fallbacks-check.mjs` → `10/10 rules passed`; `node scripts/secret-scan.mjs` → `0 tracked secrets` (`2` findings strictly in gitignored `.env`, never inspected) | Executed read-only in session |

### 2.2 Independent On-Chain & Cryptographic Proof Verification

1. **Proof #1 — Storage Rent Reclaim (`BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`):**
   - Queried directly against `https://graphql.mainnet.sui.io/graphql`:
     - `status`: `SUCCESS`, `checkpoint`: `361563655`, `timestamp`: `2026-12-30T11:26:20.313Z`.
     - `gasEffects.gasSummary`: `computationCost = 100,000`, `storageCost = 0`, `storageRebate = 987,901`, `nonRefundableStorageFee = 99`.
     - Sender `balanceChanges` (`0x2::sui::SUI`): **`+887,901 MIST`** (`987,901 - 100,000`), with **zero** third-party fee recipient (`0%` protocol fee confirmed).
     - Live Sui Mainnet `protocolConfigs` query confirmed `storage_rebate_rate = "9999"` (`99.99%`), `storage_gas_price = "76"`, verifying `REBATE_REFUND_BPS = 9999n` in [suiIncinerator.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/suiIncinerator.ts#L19).
2. **Proof #2 — Round-Trip Swap Output Parity (`2cfx8SNn7tCqNZQmX5KSQBwjeBLT4HS6owaJpbvmPaYR` + `7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`):**
   - **Leg 1 (`cp 361563579`):** Sender spent `-1,001,424,716 MIST` SUI (`1,000,000,000 MIST` swap input + `1,424,716 MIST` net gas) and received `+117,383,100,482` raw LOFI.
   - **Leg 2 (`cp 361563604`):** Sender swapped `-117,383,100,482` raw LOFI and received `+998,012,733 MIST` net SUI wallet balance delta, decomposed into **`997,779,250 MIST` pure swap output (`99.7779%` parity)** plus `+233,483 MIST` net gas storage credit (`storageRebate 9,164,683 - storageCost 8,831,200 - computationCost 100,000`). Two-leg all-in retained SUI: `996,588,017 / 1,000,000,000` = **`99.6588%`** (**100% confirmed**).
3. **Walrus Testnet SHA-256 Check Receipt (`l0G5MNFQwZD7_9E551g-WuYb7L1FghCwbQL43yPd9Kc`):**
   - Queried directly via `https://aggregator.walrus-testnet.walrus.space/v1/blobs/l0G5MNFQwZD7_9E551g-WuYb7L1FghCwbQL43yPd9Kc` → HTTP `200`, `392` bytes, computed SHA-256 = `c63b2d20e2a2d8be72505e12bfa1e3818055cbe451e21ca415807f2d2312e30f` (**exact match** to [walrus_check_receipt_proof.json](file:///c:/Users/tgbak/lofi%20hackathon/docs/evidence/walrus_check_receipt_proof.json)).

---

## 3. Architecture overview

Glacier is an npm workspaces monorepo (`apps/web`, `packages/*`, `services/*`, `move/*`) deployed as a single Cloudflare Worker (`loficitadel`) serving both static React SPA assets (`apps/web/dist`) and edge API routes (`/api/edge/*`).

```mermaid
flowchart TD
  subgraph Browser["Browser Client (apps/web/src — React 18 + Vite + Zustand)"]
    UI["4 Views: Home (/), Check (/check), Markets (/markets), Ops (/ops)"]
    FW["forensics.worker.ts (Off-main-thread coin/holder scan)"]
    SE["@lofi-citadel/sui-engine (live/*, agents/*, ptb/*)"]
    UI --> FW
    UI --> SE
  end

  subgraph Edge["Cloudflare Worker (apps/web/worker/index.ts — loficitadel)"]
    RL["Edge Rate Limiter (Isolate Map 120/60s; DO class exported but unbound)"]
    KV["Cloudflare KV (GLACIER_KV) + Cron (*/15 * * * *)"]
    GQLP["POST /api/edge/sui-graphql (Read-only, <=12KB, mutations 403)"]
    MKT["/api/edge/market/* (gecko-screener, inflow-batch, gecko-inflow, pool-ohlcv, pool-trades)"]
    INT["/api/edge/intel/* (perps, url-audit, rug-corpus) + /api/edge/ai/* (Workers AI SSE)"]
    WAL["/api/edge/walrus/* (Walrus Testnet publisher/aggregator proxy)"]
  end

  subgraph Upstreams["External Zero-Cost Upstreams"]
    SUI["Sui Mainnet GraphQL & JSON-RPC (graphql.mainnet.sui.io / fullnode.mainnet.sui.io)"]
    DB3["DeepBook v3 Indexer + Pyth Hermes + Suilend/Aftermath APIs"]
    GT["GeckoTerminal v2 (30 req/min free beta)"]
    BK["Native 5-DEX APIs (Cetus, Bluefin, Turbos, Momentum, Aftermath) + DexScreener + DefiLlama + Gate.io"]
    WTN["Walrus Testnet (publisher / aggregator)"]
  end

  SE --> GQLP --> SUI
  SE --> BK
  UI --> MKT --> KV
  MKT --> GT
  MKT --> BK
  MKT --> DB3
  MKT --> SUI
  UI --> INT
  UI --> WAL --> WTN
```

### Component & Package Inventory

| Layer / Package | Path | Actual Production Role & Status |
| :--- | :--- | :--- |
| **Web SPA** | `apps/web/src` | React 18 + Zustand (`useCitadelStore.ts`). 4 top-level views (`Home`, `Check`, `Markets`, `Ops`), lazy-loaded Arctic WebGL scene, Web Worker forensics (`forensics.worker.ts`), zero-custody `@mysten/dapp-kit` wallet signing. |
| **Edge Worker** | `apps/web/worker/` | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts) (`3,670` lines), [nativeAmmDirectory.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/nativeAmmDirectory.ts), [onchainPoolSwaps.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/onchainPoolSwaps.ts), [aiOrchestratorEdge.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/aiOrchestratorEdge.ts), [rugCorpus.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/rugCorpus.ts). Configured via [wrangler.jsonc](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/wrangler.jsonc) with `GLACIER_KV`, Workers `AI`, and Cron `*/15 * * * *`. **Note:** `GlacierRateLimiterDO` is exported in code (`index.ts:103`) for paid Workers plans, **not** bound in `wrangler.jsonc` (`$0` free-tier compatibility). |
| **`@lofi-citadel/sui-engine`** | `packages/sui-engine` | Core blockchain engine: `suiMainnetClient.ts`, `poolIntegrityGuard.ts`, `directPoolInspector.ts`, `deepCoinSecurity.ts`, `holderAndLpForensics.ts`, `dexScreenerClient.ts`, `dexQuotesLive.ts`, `deepbookIndexerV2.ts`, `suiIncinerator.ts`, `walletObjectStreamer.ts`, `presignFirewall.ts`, `txForensics.ts`, `waterDonationLive.ts`, `agentExecutionGraph.ts`, `entityRegistry.ts` (**currently unwired in prod**). |
| **`@lofi-citadel/edge-intel`** | `packages/edge-intel` | `urlAuditServer.ts` (anti-SSRF DNS/IPv4/IPv6 URL phishing scanner), `providerAdapters.ts` (**partially unwired**: `normalizeTidePricesPayload` only exercised in tests), `forensicsEngine.ts`. |
| **`@lofi-citadel/ptb-checker`** | `packages/ptb-checker` | Deterministic client-side PTB intent & command verifier (`intentVerifier.ts`) + red-team simulated policy suite (`SIMULATED_RED_TEAM`). |
| **`@lofi-citadel/walrus-sdk` & `pqc-core`** | `packages/walrus-sdk`, `packages/pqc-core` | SHA-256 canonical receipt hashing, Walrus Testnet blob upload/verify, `@noble/post-quantum` ML-DSA-65 client signing receipts. |
| **Auxiliary Microservices** | `services/enclave-scorer`, `indexer-go`, `ptb-analyzer-rs`, `quant-py` | Standalone prototypes / parity suites. **Not** deployed in production (`ENCLAVE_READY_NOT_DEPLOYED` honest flag in `OpsConsoleModule.tsx`). |
| **Move Packages** | `move/glacier_guard`, `move/experimental/*` | Track B (`glacier_guard`) = `DEFERRED_AUDIT_MULTISIG` (`published-at = 0x0`); `experimental/*` (`glacier_margin_guard`, `glacier_Proof_badge`, `lofi_wellspring`) = `QUARANTINED_PROTOTYPE`. **Must remain untouched off Mainnet.** |

---

## 4. Critical data-flow map

Every major user-facing metric was traced across all nine stages (`Original source → retrieval → parsing → validation → transformation → storage/cache → backend response → frontend processing → displayed result`):

1. **Coin Check (`/check?coin=...` — Price, Liquidity, Verdict, Caps, Round-Trip, Bubble Map, AI Squad):**
   - *Cap & Bytecode Forensics:* Sui Mainnet GraphQL (`objects`, `normalizedMoveModule`, `transactions`) via `/api/edge/sui-graphql` → `deepCoinSecurity.ts` (`inspectCoinCapabilities`, `inspectPackageUpgradeHistory`, `analyzeMoveBytecodeDisassembly`, 3-hop `ProtectedTreasury` resolver) → `forensics.worker.ts` / `swarmController.ts` → `UniversalCheckBar.tsx` + `VerdictSummaryCard.tsx`.
   - *DEX Market Discovery (**Defect Path `ISS-05`**):* `dexScreenerClient.ts` (`fetchDexScreenerTokenLive` calls `api.dexscreener.com/token-pairs/v1/sui/{coinType}` directly from browser, falling back to `geckoTerminalClient.ts`) → sorts raw pools by `liquidityUsd` **without calling `evaluatePoolIntegrity`** → feeds `topPoolAddress`, `priceUsd`, and `totalLiquidityUsd` into `swarmController.ts` → `UniversalCheckBar.tsx` & `AmmCoinDepthPanel.tsx`.
   - *Direct On-Chain Pool Reserve X-Ray (**Defect Path `ISS-07`**):* `directPoolInspector.ts` queries Sui GraphQL `objects(filter:{type:...})` across 12 sequential POSTs for Cetus, Bluefin, Turbos (`Pool<A,B>` 2-arg mismatch!), Aftermath, Suiswap, FlowX (missing Momentum!) → computes `quoteReserveUsd` & `overallVerdict` (`PAUSED` pools still pass as `REAL_DEPTH`!).
   - *Holder & Insider Cluster Map (**Defect Path `ISS-06`, `ISS-08`**):* Sui GraphQL `objects(type: "0x2::coin::Coin<T>")` (`<=250` pages/coins) + `coinMetadata` + deployer oldest 15 sent txs `balanceChanges` → `holderAndLpForensics.ts` → marks all `balanceChanges` counterparties `deployerCoFunded: true` → `tokenIntegrityRules.ts` Rule 9 (`>=35%` flips `UniversalCheckBar` to RED `AVOID`) + `HolderDistributionBar.tsx` (`shareOfSamplePct` bug) + `HolderBubbleClusterCanvas.tsx` (`<80%` partial badge bug).
   - *Edge AI Interrogation (**Defect Path `ISS-05`, `ISS-08`**):* `POST /api/edge/ai/interrogate` → `aiOrchestratorEdge.ts` (`gatherLiveCoinEvidence`) fetches unguarded DexScreener pools + shallow `TreasuryCap` owner check (missing `ProtectedTreasury` walk) → Workers AI Llama-3.3-70B + `independentVerifier` deterministic cross-check → SSE stream to `AiInterrogationCard.tsx`.

2. **Home Market Discovery & Net Inflow Leaderboard (`/` — Trending, Top Net Inflow, New Launches, DeepBook Pairs):**
   - *Screener:* `geckoTerminalClient.ts` → `GET /api/edge/market/gecko-screener?feed=trending|new_pools` → `cachedCoalescedUpstreamJson` (`GLACIER_KV`, TTL `90s`, **returns `<24h` stale cache as HTTP `200` on `429`/`5xx` — `ISS-01`**) → Tier 1 `buildScreenerFromNativeDirectory` (`nativeAmmDirectory.ts`, mixes token-wide TVL into pool row — `ISS-04`) → Tier 2 `fetchBackupScreenerPools` (DexScreener/DeepBook) → `evaluatePoolIntegrity` Rules 1–5 & 7 in `geckoTerminalClient.ts` → `GlacierHomeOverview.tsx`.
   - *Batch Inflows:* `POST /api/edge/market/inflow-batch` (chunked `8` pools/request) → KV `market:inflow:v1:{pool}` (`180s` fresh, `300s` empty) → Tier 1 GeckoTerminal `/trades` → Tier 2 DeepBook v3 `/summary` (**maps token CLOB volume to AMM pool key — `ISS-04`**) → Tier 3 `fetchBatchOnChainPoolSwaps` (aliased Sui GraphQL `queryBatchEvents`; **unparsed DEX events become `QUIET_ZERO_TRADES` & `geckoBreaker.open` forces global `rateLimited: true` — `ISS-03`**) → Rule 6 wash evaluation → UI cards.

3. **Pool Depth, Candles & Trade Tape (`AmmCoinDepthPanel.tsx`):**
   - Browser calls `/api/edge/market/pool-ohlcv` and `/api/edge/market/pool-trades` → Worker `cachedCoalescedUpstreamJson` (**stale `<24h` HTTP `200` blocks Tier 2/3 backups — `ISS-01`**; Tier 3 `fetchBackupOhlcv` substitutes DefiLlama flat pseudo-candles or Gate.io CEX `USDT` candles — `ISS-04`) → on Edge `5xx`, `AmmCoinDepthPanel.tsx` (`L134`, `L305`) **bypasses Worker and calls `api.geckoterminal.com` directly without pacing (`ISS-02`)**.

4. **Markets View (`/markets` — DeepBook v3 CLOB, Multi-DEX Yield/LP, Liquidation Radar):**
   - DeepBook v3 Mainnet Indexer (`/summary`, `/level2_ticks_from_price`, `/trades`) + Pyth Hermes oracle + `/api/edge/intel/perps` (`88` Aftermath Perps markets verified live) + Suilend Mainnet stats + `multiDexYieldClient.ts` (Cetus, Bluefin, **Turbos — currently lacks Dec-2026 deprecation guard**, Momentum, Aftermath) → `evaluatePoolIntegrity` Rule 7 APR cap → `DeepBookModule.tsx`, `YieldAndLpPanel.tsx`, `LiquidationIntelPanel.tsx`.

5. **Pre-Sign PTB Firewall, Tx Digest Forensics & Storage Rent Reclaim (`/check` tabs):**
   - *Pre-Sign & Digest:* Raw PTB base64 or 44-char digest → `suiMainnetClient.ts` (`dryRunTransactionBlock` / `getTransactionBlock`) → `presignFirewall.ts` + `intentVerifier.ts` + `txForensics.ts` (**`inferDecimals` defaults non-USDC/USDT/DEEP coins to `9` decimals — `ISS-11`**) → `PreSignFirewallPanel.tsx`.
   - *Rent Reclaim:* Wallet address → `walletObjectStreamer.ts` + `suiIncinerator.ts` (`0`-balance `Coin<T>`, empty `Kiosk`, burned NFTs; `99.99%` `storage_rebate_rate`) → `incineratorPtb.ts` (`MAX_COMMANDS = 360`, **empty Kiosk gross estimate uses `100%` instead of `99.99%` and multi-chunk dry-run skips per-item isolation — `ISS-12`**) → user wallet signs directly (`0%` Glacier fee).

6. **Wellspring Charity Treasury (`/ops` / `WellspringModule.tsx`):**
   - `waterDonationLive.ts` queries `0x7a098f883f44ffbc1fb7fb758aa1770a7ba0ea339bb6317b241f36b15219d20a` via Sui GraphQL for **only 3 hardcoded coinTypes** (`SUI`, `LOFI`, `USDC` — **misses `wWAL` and arbitrary assets, values historical txs at spot USD, and UI `Estimate Cert` button writes unexecuted donations into local history/Walrus state — `ISS-09`**).

---

## 5. Handoff reconciliation

Every major technical claim in [HANDOFF.md](file:///c:/Users/tgbak/lofi%20hackathon/HANDOFF.md) (`HANDOFF(2).md`) was verified independently against `HEAD = 0c885ec`, Git history, tests, and live endpoints:

| Handoff Claim (`HANDOFF.md`) | Audit Status | Independent Evidence & Exact Discrepancy |
| :--- | :--- | :--- |
| **Live Worker `https://loficitadel.tgbakash64.workers.dev` on Mainnet, KV + Cron `*/15 * * * *`, zero custody, `0%` fee** | **Confirmed** | `/api/edge/health` returns `200` (`buildVersion: "0c885ec"`, `kvBound: true`, `aiBound: true`); `wrangler.jsonc` binds `*/15 * * * *`; `incineratorPtb.ts` & `dexQuotesLive.ts` take `0%` protocol fee and never touch private keys. |
| **Proof #1 (`BJSpWr6B...`, `+887,901 MIST`) & Proof #2 (`7VtBdM8b...`, `99.7779%` / `99.6588%`)** | **Confirmed** | Recomputed directly from Sui Mainnet GraphQL `effects.gasEffects` and `balanceChanges` at checkpoints `361563655`, `361563579`, and `361563604`. |
| **Walrus Testnet SHA-256 Receipt (`l0G5MNFQ...`)** | **Confirmed** | Live blob download (`392` bytes) SHA-256 matches `c63b2d20...` (`walrus_check_receipt_proof.json`). |
| **Read-only `/api/edge/sui-graphql` (`403` mutations, `413` `>12 KB`)** | **Partially Confirmed** | Mutation block (`403`) and `12,288`-byte body cap (`413`) are live (`index.ts:1548-1595`), **but** GraphQL alias count and query depth are uncapped, permitting single `<12 KB` requests with 100+ heavy aliases (`ISS-11`). |
| **Track B (`move/glacier_guard` = `DEFERRED_AUDIT_MULTISIG`) & `move/experimental/*` (`QUARANTINED_PROTOTYPE`) & Enclave (`ENCLAVE_READY_NOT_DEPLOYED`)** | **Confirmed** | Verified in `Move.toml`, `OpsConsoleModule.tsx`, and `HANDOFF.md`. Zero Mainnet deployment claims exist for these modules. |
| **10-Rule Pool Integrity Guard (`poolIntegrityGuard.ts`) active across token & pool checks** | **Partially Confirmed** | Rules 1–10 exist in `poolIntegrityGuard.ts` + `tokenIntegrityRules.ts` and work on GeckoTerminal screener/yield paths, **but** `dexScreenerClient.ts` (`fetchDexScreenerTokenLive`, `fetchDexScreenerBatchLive`) and `aiOrchestratorEdge.ts` (`gatherLiveCoinEvidence`) **completely bypass `evaluatePoolIntegrity`** (`ISS-05`). |
| **Rule 6 Wash Loop micro-sample dust protection (`haSUI` 9 swaps/\$4.42, `BLUE` 7 swaps/\$19.60 not flagged; 3 wash branches active)** | **Confirmed** | Verified in `poolIntegrityGuard.ts:289-329` and unit tests in `poolIntegrityGuard.test.ts` (commit `a162b7c`). |
| **Rule 8 (Exit-tax / honeypot) & Rule 9 (Single-LP / creator-cluster) add zero extra network calls and sync VerdictSummaryCard + Share Card** | **Partially Confirmed** | Zero extra network calls and UI/PNG pill sync (`VerdictSummaryCard.tsx`, `shareCardPng.ts`) are confirmed. **However**, Rule 8 conflates 1-SUI aggregator quote failure/slippage with confirmed honeypot execution lock, and Rule 9 consumes `holderAndLpForensics.ts`'s broken `deployerCoFunded` flag + holder % under a `"Concentrated LP / Creator"` `AVOID` banner (`ISS-06`, `ISS-08`). |
| **Bluefin `is_paused` & Cetus `is_pause` detection + `suiUsdUsed === 0` false-positive guard** | **Partially Confirmed** | `is_paused` / `is_pause` parsing exists in `directPoolInspector.ts:154-169`, and `UniversalCheckBar.tsx` guards `suiUsdUsed > 0` for `FAKE_DEPTH_RISK`. **However**, `directPoolInspector.ts` itself still returns `overallVerdict = 'REAL_DEPTH'` when all pools are `PAUSED` (`L291-299`), returns `FAKE_DEPTH_RISK` inside `directPoolInspector.ts` when `suiUsd === 0` (`L213, L294`), fails to parse **Bluefin** `position_index` (`lpPositionCount` always `null`), matches **0 Turbos pools** (`Pool<A,B>` vs 3-arg `Pool<A,B,Fee>`), and omits **Momentum** (`ISS-07`). |
| **4-Tier Zero-Cost Keyless Backup Routing eliminates GeckoTerminal `429` failures** | **Contradicted** | Code for backup helpers exists, **but** (1) `cachedCoalescedUpstreamJson` returns `<24h` stale KV with `HTTP 200`, preventing fallback execution on 4 Worker routes (`ISS-01`); (2) `AmmCoinDepthPanel.tsx` makes unpaced browser-direct GeckoTerminal calls (`ISS-02`); (3) `gecko-inflow` omits `rawCoinTypesHint`, failing on all tokens outside the 19 hardcoded tokens (`ISS-03`); (4) `inflow-batch` stamps unparsed DEX events as `QUIET_ZERO_TRADES` and leaks `rateLimited: true` (`ISS-03`); and (5) fallback tiers silently substitute token-wide TVL or Gate.io CEX candles for Sui pool metrics (`ISS-04`). |
| **Bubble Map displays explicit `PARTIAL SAMPLE (<100%)` badge whenever coverage is partial** | **Contradicted** | `HolderBubbleClusterCanvas.tsx:315` renders `PARTIAL SAMPLE` **only** when `isRealSupply && coverage < 80`. Samples covering `80%–99.9%` OR tokens with `supplyBasis === 'sample_only'` (unknown total supply) show **no** partial badge (`ISS-08`), and `HolderDistributionBar.tsx` scales partial samples to `100%` (`ISS-06`). |
| **26/26 Live External Cross-Checks (`cross_check_report.json`)** | **Outdated (Minor)** | Report file was generated at `a162b7c` (`1` doc commit behind `0c885ec`) and tests happy-path major tokens (`SUI`, `USDC`, `DEEP`, `LOFI`), which masked the unseeded-token metadata failure (`>19` tokens) and `$DEEP` AI squad `ProtectedTreasury` mismatch. |

---

## 6. Documentation and research findings

All technical designs in this blueprint were checked against primary official documentation and live Mainnet/API inspection (`2026-12-31`):

| Source Name | Official URL / Repo | Technical Capability Verified | Application to Glacier | Verified Limitations | Recommended Implementation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Sui GraphQL RPC & Protocol Configs** | https://docs.sui.io/concepts/data-access/graphql-rpc | Cursor pagination (`first`/`after`), aliased multi-queries, `CoinMetadata`, `protocolConfigs` (`storage_rebate_rate = 9999`), SIP-58 `AddressBalance` (`totalBalance`, `coinBalance`, `addressBalance`), `serviceConfig { maxRichQueries }`. | Primary read path for `/api/edge/sui-graphql`, `directPoolInspector.ts`, `holderAndLpForensics.ts`, `onchainPoolSwaps.ts`, `waterDonationLive.ts`. | Public `graphql.mainnet.sui.io` caps rich queries per request (`RESOURCE_EXHAUSTED` on excessive aliases) and paginates `Coin<T>` objects (`50`/page). | Batch `directPoolInspector` into 2 aliased queries (<=6 aliases each); cap `/api/edge/sui-graphql` to `<=15` aliases & depth `<=8`; use `address.balances` for full multi-asset treasury discovery. |
| **Cetus CLMM Protocol** | https://cetus-1.gitbook.io/cetus-developer-docs/developer/via-contract | `pool::Pool<CoinA, CoinB>` Move struct fields: `coin_a`, `coin_b`, `current_sqrt_price`, `liquidity`, `fee_rate`, `is_pause: bool`, `position_manager.position_index`. | Direct pool reserve X-ray, pause detection, LP position count, and `SwapEvent` decoding. | Post-2025 pool recovery introduced migrated pools alongside legacy zero-liquidity pools; active `is_pause == true` halts swaps even when reserves remain non-zero. | Keep `is_pause` check; prevent `PAUSED` pools from receiving `REAL_DEPTH` verdict (`ISS-07`); distinguish `Paused` vs `Zero-liquidity` vs `Migrated`. |
| **Bluefin Spot CLMM** | https://learn.bluefin.io / Mainnet package `0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267` | Live Mainnet Move struct `pool::Pool<A, B>` exposes `coin_a`, `coin_b`, `current_sqrt_price`, `liquidity`, `fee_rate`, `is_paused: bool`, and **top-level `position_index: u64`** (no `position_manager` wrapper). *(Note: Bluefin discontinued Perps in Dec 2026 to focus on Spot CLMM / RWA.)* | Direct reserve inspection, pause check, and Rule 9 single-LP position count. | `directPoolInspector.ts:171-180` currently reads `json.position_manager.position_index` (always `undefined` on Bluefin!). | Read `json.position_index ?? pm?.position_index` so Bluefin `lpPositionCount` resolves accurately (`ISS-07`). |
| **Turbos Finance CLMM (Dec-2026 Wind-Down)** | https://docs.turbos.finance / Mainnet package `0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1` | Live Move struct uses **3 type args**: `pool::Pool<CoinA, CoinB, FeeType>`, fields `coin_a`, `coin_b`, `sqrt_price`, `liquidity`, `fee`, `unlocked: bool` (`!unlocked` = paused), `positions`. **Critical Ecosystem Event:** Turbos initiated an **orderly platform wind-down in late Dec 2026** (swaps/deposits/launches disabled; 60-day LP withdrawal window closes **Feb 26, 2027**). | Pool lifecycle state engine (`Deprecated`), `directPoolInspector.ts`, `multiDexYieldClient.ts`, `dexQuotesLive.ts`. | 2-arg GraphQL filter matches `0` Turbos pools; showing Turbos pools as active yield/swap venues misleads users during wind-down. | Use prefix/3-arg type matching for `Pool<CoinA, CoinB,` in `directPoolInspector`, parse `unlocked === false` as paused, and mark all Turbos pools **`Deprecated` (Exit-Only Wind-Down until Feb 26, 2027)** (`ISS-07`). |
| **Momentum (`mmt_v3`) CLMM** | https://docs.mmt.finance / Mainnet package `0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860` | Active top-tier Sui CLMM: `pool::Pool<X, Y>` exposes `reserve_x`, `reserve_y`, `sqrt_price`, `liquidity`, `swap_fee_rate`; `SwapEvent` in `onchainPoolSwaps.ts`. | Already in `nativeAmmDirectory.ts` and `onchainPoolSwaps.ts`, **missing** in `directPoolInspector.ts`. | Reserve fields are named `reserve_x` / `reserve_y` rather than `coin_a` / `coin_b`. | Add Momentum `mmt_v3::pool::Pool` support (`reserve_x`, `reserve_y`, `swap_fee_rate`) to `directPoolInspector.ts` (`ISS-07`). |
| **DeepBook v3 CLOB & Margin** | https://docs.sui.io/standards/deepbookv3 | Public Mainnet indexer (`deepbook-indexer.mainnet.sui.io`): `/summary`, `/orderbook/{pool}`, `/trades/{pool}`, `/ohclv/{pool}`, `/margin_manager_states`. | `/markets` CLOB book, spread/slippage simulator, Margin Liquidation Radar, and DeepBook pool metrics. | Only covers registered DeepBook CLOB pairs (`SUI_USDC`, `DEEP_USDC`, `WAL_USDC`, etc.), **not** arbitrary meme AMM pools. | Never map DeepBook `*_USDC` CLOB volume onto a non-DeepBook AMM `poolAddress` without explicit `scope: 'TOKEN_CLOB_PROXY'` metadata (`ISS-04`). |
| **GeckoTerminal Public API v2** | https://apiguide.geckoterminal.com | Keyless beta endpoints for Sui trending/new pools, pool OHLCV, and last-300 pool trades (`include=from_token,to_token`). | Primary discovery, pool candle, and inflow-trade feed via Cloudflare Worker cache. | Strict **`30 calls/minute` per IP** free limit; ~60s upstream cache; shared Cloudflare egress IPs or browser-direct calls rapidly trigger HTTP `429`. | Eliminate all browser-direct calls; decouple KV stale fallback from `HTTP 200` failover trigger; coalesce `inflow-batch` per pool (`ISS-01`, `ISS-02`, `ISS-10`). |
| **DexScreener Public API** | https://docs.dexscreener.com/api/reference | `/token-pairs/v1/sui/{tokenAddress}` and `/tokens/v1/sui/{addresses}` (`300 req/min`), pool-level liquidity, 24h volume, `txns.h24.buys/sells`, `pairCreatedAt`. | `/check` market discovery, Worker backup screener, and pool metadata resolution. | Returns **raw unvetted DEX pools** (including 1-sided spoofed TVL, `Dex_steamm` wrappers, and dead legacy pools); does **not** expose OHLCV candles or per-wallet trade tape; ToS forbids direct clone UIs. | Mandatory `evaluatePoolIntegrity` pass on every DexScreener response (`ISS-05`); use only for pool metadata/24h stats, never as fake trade tape. |
| **DefiLlama Coins API** | https://defillama.com/docs/api | Keyless `coins.llama.fi/prices/current/sui:{coinType}` & `/chart/sui:{coinType}` returning token USD price + **`confidence`** score (`>= 0.9` = high-liquidity reliable pricing). | Independent reference price for Rule 5 outlier checks and token-level historical price chart fallback. | Token-wide reference price only—**zero** pool reserve, pool volume, buy/sell count, or candle OHLC wick/volume data. | Gate outlier comparisons on `confidence >= 0.85`; never synthesize 0-volume OHLCV candles masquerading as pool candles (`ISS-04`). |
| **Entity Attribution Standards (Arkham / Bubblemaps / Nansen)** | Arkham Intel (`intel.arkm.com`), Bubblemaps v2 (`docs.bubblemaps.io`), Nansen Wallet Labels | Arkham strictly separates verified Entities from lower-confidence heuristic predictions; Bubblemaps draws links strictly on direct funding/transfer edges while excluding known CEX/DEX/bridge addresses from insider percentages. | CDES / Wallet relationship labeling (`holderAndLpForensics.ts`, `HolderBubbleClusterCanvas.tsx`, `Rule 9`). | Single-hop `balanceChanges` co-appearance without direction, coin-type, or infra filtering creates severe false accusations on normal traders/MMs/pools. | Replace binary `deployerCoFunded` with 8 distinct analytical labels, direction-verified `SUI` funding checks, infra exclusions, and categorical confidence (`ISS-06`). |

---

## 7. Complete requirement coverage matrix

Every mandatory requirement across Sections 1–19 of the audit specification is accounted for below:

| Prompt Section & Requirement | Audit & Design Section | Issue IDs | Helium Task IDs |
| :--- | :--- | :--- | :--- |
| **§1 Operating Rules** (Planning-only, preserve git/working modules, zero fabrication, `unknown` > incorrect, trace full path) | §1, §2, §5, §20, §25 | All | Guardrails across `HEL-01`..`HEL-10` |
| **§2 Baseline & Handoff Reconciliation** (Worker, KV, Cron, Proofs #1 & #2, Walrus receipt, Rules 1–10, 4-tier routing) | §2, §3, §4, §5 | `ISS-01`..`ISS-08` | `HEL-01`..`HEL-07` |
| **§3 Research & Primary Docs** (Sui GraphQL, SIP-58/Metadata, Cetus/Bluefin/Turbos/Momentum/DeepBook, GeckoTerminal/DexScreener/DefiLlama, Arkham/Bubblemaps) | §6 | `ISS-01`, `ISS-04`, `ISS-06`, `ISS-07` | `HEL-01`, `HEL-03`, `HEL-04`, `HEL-05` |
| **§4 Full Repository & Architecture Audit** (Frontend, Worker, `sui-engine`, `edge-intel`, `ptb-checker`, `walrus-sdk`, `services/*`, `move/*`) | §3, §4, §17 | `ISS-01`..`ISS-14` | `HEL-01`..`HEL-10` |
| **§5 End-to-End Data Provenance** (9-stage data flow, decimal precision, BigInt supply math, partial sample honesty, cross-card consistency) | §4, §8, §11, §12, §17 | `ISS-04`, `ISS-06`, `ISS-08`, `ISS-09`, `ISS-11` | `HEL-02`, `HEL-03`, `HEL-05`, `HEL-06`, `HEL-08` |
| **§6 Pool Integrity Guard Audit** (Preserve existing guard; audit Rules 1–10 individually; Rule 6 dust/manipulation; Rule 8 quote vs execution lock; Rule 9 LP vs holder/infra; 14-case test matrix) | §11 | `ISS-05`, `ISS-06`, `ISS-07`, `ISS-08` | `HEL-03`, `HEL-04`, `HEL-05`, `HEL-06`, `HEL-10` |
| **§7 CDES & Wallet Relationship Audit** (Audit all 21 signals; common-infra strategy; 8 labels; non-fabricated confidence; explainability; 12-case negative/positive matrix) | §12 | `ISS-06`, `ISS-08` | `HEL-05`, `HEL-10` |
| **§8 Pool Lifecycle & Trading Availability** (Cetus, Bluefin, Turbos Dec-2026 deprecation, Momentum, DeepBook, Aftermath, FlowX; 10 distinct lifecycle states) | §13 | `ISS-07` | `HEL-04`, `HEL-10` |
| **§9 GeckoTerminal Rate-Limit & 4-Tier Fallback** (Every call path; per-metric coverage proof; stale-KV HTTP 200 bug; unseeded-token bug; 10-case failure matrix) | §14 | `ISS-01`, `ISS-02`, `ISS-03`, `ISS-04` | `HEL-01`, `HEL-02`, `HEL-10` |
| **§10 Module-by-Module Functional Audit** (`10.1`–`10.15`: Overview, `/check`, Markets, Yield/LP, Bubble Map, Wallet Mirror, CDES, Token Flow Replay, Pre-Sign, Rent Reclaim, AI Squad, Walrus, Treasury, Share Cards, Ops) | §17 | `ISS-01`..`ISS-14` | `HEL-01`..`HEL-10` |
| **§11 Concurrency & 1,000-User Scalability** (NAT IP limiter, `inflow-batch` coalescing, GraphQL alias cap, background tab polling, local stress-test plan) | §15 | `ISS-10`, `ISS-11` | `HEL-07`, `HEL-10` |
| **§12 Security Audit** (Secrets, wallet boundary, SSRF/GraphQL proxy, Worker headers, `wrangler` lockfile pin, Track B/experimental/Testnet boundaries) | §16 | `ISS-11`, `ISS-13` | `HEL-07`, `HEL-08` |
| **§13 Independent Verification Methodology** (`Raw source → backend → normalized response → UI`, real Mainnet cases, mocked failures) | §21 | All | `HEL-10` |
| **§14 Product Strategy: Missing Capabilities** (`Essential`, `High-value`, `Optional`, `Avoid`) | §10 | `ISS-14` | `HEL-01`..`HEL-09`, `HEL-OPT-11` |
| **§15–§19 Register, Helium Tasks, Dependency Graph, 5–6h Scope, Self-Audit** (17-field issues, 19-field tasks, 25 sections, 22 self-audit checks) | §18–§25 | `ISS-01`..`ISS-14` | `HEL-01`..`HEL-10` |

---

## 8. Confirmed defects

Every defect listed below is **100% confirmed** by direct source-code inspection and/or live endpoint execution (full 17-field entries are in **Section 18**):

1. **`ISS-01` (`P0`, Provider):** `cachedCoalescedUpstreamJson` ([index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L488-L496), `L565-573`) returns `<24h` stale KV entries with **HTTP `200`** (`X-Glacier-Stale: 1`) when GeckoTerminal returns `429`/`5xx` or `geckoBreaker` is open, preventing `if (!res.ok)` failover on `/api/edge/market/gecko-screener` (`L3274`), `pool-ohlcv` (`L3123`), `pool-trades` (`L3205`), and `gecko-inflow` (`L3368, L3406`).
2. **`ISS-02` (`P0`, Provider):** [AmmCoinDepthPanel.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/AmmCoinDepthPanel.tsx#L134-L150) and `L305-310` make unpaced browser-direct `api.geckoterminal.com` calls on Edge `5xx`, while [geckoTerminalClient.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/geckoTerminalClient.ts#L1126-L1128) and `L1267-1272` short-circuit *before* calling `/api/edge/market/*` when client-side `geckoCooldownUntil` is active.
3. **`ISS-03` (`P0`, Provider/Data):** `/api/edge/market/gecko-inflow?poolAddress=...` ([index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L3422)) omits `rawCoinTypesHint`, causing [onchainPoolSwaps.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/onchainPoolSwaps.ts#L454-L461) to fail decimal resolution and return `0` trades for every token outside the 19 hardcoded `VERIFIED_SUI_TOKENS`. On `inflow-batch` (`index.ts:2769`), unparsed DEX swap event structs return `0` trades and are falsely labeled **`QUIET_ZERO_TRADES`**, while `rateLimited: hasAnyRateLimit || geckBreaker.open` (`L2842, L2852`) flags healthy backup responses as rate-limited.
4. **`ISS-04` (`P0`, Data Semantics):** Backup tiers silently substitute non-equivalent metrics under pool keys: [nativeAmmDirectory.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/nativeAmmDirectory.ts#L681-L695) writes token-wide multi-DEX TVL/volume into a single `topPoolAddress` row (and returns mature tokens with `pool_created_at: null` on `feed=new_pools`); [onchainPoolSwaps.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/onchainPoolSwaps.ts#L818-L855) caches flat 0-volume DefiLlama pseudo-candles and Gate.io CEX `USDT` candles under Sui `poolAddress`; and `inflow-batch` (`index.ts:2681-2716`) maps DeepBook `*_USDC` CLOB volume onto AMM `poolAddress` keys.
5. **`ISS-05` (`P0`, Analytics/Security):** [dexScreenerClient.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/dexScreenerClient.ts#L557-L571) (`fetchDexScreenerTokenLive`), `L680-752` (`fetchDexScreenerBatchLive`), and [aiOrchestratorEdge.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/aiOrchestratorEdge.ts#L675-L691) (`gatherLiveCoinEvidence`) never call `evaluatePoolIntegrity`, allowing spoofed/wrapper/zombie/outlier pools to win `priceUsd`, `topPoolAddress`, and `totalLiquidityUsd`.
6. **`ISS-06` (`P0`, Analytics / CDES / Rule 9):** [holderAndLpForensics.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/holderAndLpForensics.ts#L221-L265) flags all `balanceChanges` addresses in the deployer's oldest 15 txs as `deployerCoFunded: true` regardless of delta sign, coin type, `isPool`, or known infrastructure (`entityRegistry.ts` is unwired), cascading into false RED `AVOID — Concentrated LP / Creator` verdicts via Rule 9 (`tokenIntegrityRules.ts:132-160`), `shareOfSamplePct` bar inflation (`HolderDistributionBar.tsx:20-26`), and `Number(exactTotalSupplyRaw)` precision loss above $2^{53}-1$ (`L276`).
7. **`ISS-07` (`P0`, DEX Lifecycle):** [directPoolInspector.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/directPoolInspector.ts) matches `0` Turbos pools (`Pool<A,B>` vs 3-arg `Pool<A,B,Fee>`), lacks Turbos Dec-2026 **`Deprecated`** wind-down status across swap/yield/pool modules, fails to parse top-level Bluefin `position_index` (`lpPositionCount` always `null`), omits Momentum (`mmt_v3`), stamps `PAUSED` pools as `REAL_DEPTH` (`L291-299`), stamps `suiUsd === 0` as `FAKE_DEPTH_RISK` (`L213, L294`), and fires 12 unbatched GraphQL POSTs.
8. **`ISS-08` (`P0`, Cross-Module Consistency):** [aiOrchestratorEdge.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/aiOrchestratorEdge.ts#L603-L605) misses 3-hop `0x2::coin::ProtectedTreasury` (causing `$DEEP` mismatch vs `deepCoinSecurity.ts`), [agentExecutionGraph.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/agents/agentExecutionGraph.ts#L175) downgrades `DenyCap` freeze risk to `CAUTION`, Rule 8 conflates quote failure/slippage with confirmed honeypot execution lock, and [HolderBubbleClusterCanvas.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/HolderBubbleClusterCanvas.tsx#L315) hides `PARTIAL SAMPLE` for `80%–99.9%` coverage and `sample_only` unknown-supply tokens (and omits 0-balance deployers from link edges).
9. **`ISS-09` (`P1`, Treasury):** [waterDonationLive.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/waterDonationLive.ts#L107-L111) queries only 3 hardcoded coinTypes (`SUI`, `LOFI`, `USDC`), values historical donations at spot USD, and [WellspringModule.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/wellspring/WellspringModule.tsx#L218) `Estimate Cert` persists unsigned/unexecuted donations into local history and Walrus artifact pinning.
10. **`ISS-10` (`P1`, Concurrency):** Isolate-local `PUBLIC_RATE_LIMIT = 120 req/60s` per `CF-Connecting-IP` ([index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L154)) throttles `>8–10` concurrent users behind shared conference/campus NAT Wi-Fi; `inflow-batch` lacks per-pool single-flight coalescing; and `DeepBookModule.tsx` (`12s`) / `LiquidationIntelPanel.tsx` (`30s` × 8 requests) poll continuously in hidden background tabs.
11. **`ISS-11` (`P1`, Security & Tx Decimal Accuracy):** `/api/edge/sui-graphql` lacks GraphQL alias-count and nesting-depth caps; [txForensics.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/txForensics.ts#L44-L48) `inferDecimals` hardcodes `6` for `USDC/USDT/DEEP` and defaults **all other Sui coins to `9` decimals** (`10^3`–`10^7`× wrong amounts on `BLUB` `2`, `FUD` `5`, `NS` `6`).
12. **`ISS-12` (`P1`, Rent Reclaim Precision & Batch Isolation):** [incineratorPtb.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/incineratorPtb.ts#L404-L417) adds `100%` of empty-Kiosk `storageRebateMist` instead of `99.99%` (`refundMist9999`), and [IncineratorPanel.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/incinerator/IncineratorPanel.tsx#L254) skips `dryRunIncineratorWithIsolation` when `chunks.length > 1`.
13. **`ISS-13` (`P2`, Supply Chain Reproducibility):** `wrangler` is absent from `devDependencies` / `package-lock.json`, relying on unpinned `npx wrangler` during dev/deploy (`apps/web/package.json`).

---

## 9. Suspected weaknesses

Per Section 15, items where static/read-only evidence suggests fragility under edge conditions—but live destructive/load verification was prohibited during planning—are separated here with exact missing evidence:

1. **Public Sui GraphQL `RESOURCE_EXHAUSTED` Under Cold-Cache Cron + Concurrent `/check` Scans:**
   - *Observed:* Cron `*/15 * * * *` warms screener + top inflows while cold `/check` scans issue `Coin<T>` pagination (`<=5` pages), deployer tx queries, and 12 pool-type queries.
   - *Missing Evidence:* Actual `graphql.mainnet.sui.io` per-isolate rate/cost rejection threshold under simultaneous burst (`50+` concurrent uncached `/check` scans).
   - *Mitigation in Plan:* `HEL-04` collapses `directPoolInspector.ts`'s 12 sequential POSTs into 2 aliased GraphQL POSTs, and `HEL-07` adds Worker single-flight coalescing + alias caps.
2. **Cloudflare Free-Tier KV Daily Write Quota (`1,000` writes/day on Workers Free Plan vs `GLACIER_KV`):**
   - *Observed:* `wrangler.jsonc` binds `GLACIER_KV`. Cron runs `96` times/day (`*/15 * * * *`) writing multiple market keys per run, plus user-triggered cache misses (`inflow-batch` writes 1 KV key per pool!). If the Cloudflare account is on the strict Free plan (`1,000` KV writes/day), heavy uncached pool exploration could hit `KV PUT` quota errors late in the UTC day (currently caught silently by `.catch(() => {})` in `index.ts:465`).
   - *Missing Evidence:* Whether `tgbakash64` Cloudflare account is Workers Free (`1k` KV writes/day) or Workers Paid (`\$5/mo`).
   - *Mitigation in Plan:* `HEL-01` & `HEL-07` batch `inflow-batch` KV writes / use Worker Cache API (`caches.default`, unlimited free reads/writes per datacenter!) ahead of `GLACIER_KV` so free-tier KV writes drop by `>85%`.
3. **SIP-58 `AddressBalance` Vault Coins vs Classic `0x2::coin::Coin<T>` Object Enumeration:**
   - *Observed:* Sui SIP-58 introduced account-level `addressBalance` accumulator storage alongside `Coin<T>` objects (`totalBalance = coinBalance + addressBalance`). `holderAndLpForensics.ts` enumerates `objects(filter:{type:"0x2::coin::Coin<T>"})`.
   - *Missing Evidence:* Prevalence of SIP-58 `addressBalance`-only whale holdings across non-SUI meme coins as of Dec 2026.
   - *Mitigation in Plan:* `HEL-05` explicitly documents `Coin<T>` object sampling basis and enforces `PARTIAL SAMPLE (<100%)` whenever sampled `Coin<T>` sum `< 99.9%` of `Supply` (`totalSupply`), guaranteeing SIP-58 off-object balances are transparently reflected in the uncovered supply gap rather than hidden.

---

## 10. Missing capabilities

Evaluated against Glacier's core mission (**zero-custody pre-trade token, pool, wallet, and PTB verification on Sui Mainnet**) and competitor benchmarks (Arkham, Bubblemaps, Nansen, Suiscan, Birdeye, DexScreener):

| Proposed Capability | Classification | Strategic & Technical Justification | Target Scope |
| :--- | :--- | :--- | :--- |
| **1. Protocol-Specific 10-State Pool Lifecycle Classifier (incl. Turbos Dec-2026 Wind-Down & Momentum `mmt_v3`)** | **Essential** | Existing pool existence ≠ tradability. Users must immediately see `Paused`, `Deprecated` (Turbos wind-down), `Zero-liquidity`, or `Active and tradable` across `/check` and `/markets`. | **In Scope (`HEL-04`)** |
| **2. Direction-Verified 8-Label Wallet Relationship & Common-Infra Registry (CDES Foundation)** | **Essential** | Current binary `deployerCoFunded` mislabels pools, MMs, and counterparties as insiders and triggers false `AVOID` verdicts. Must be replaced for analytical credibility. | **In Scope (`HEL-05`)** |
| **3. Guarded Multi-Source Pool Selection & Provenance-Tagged Metrics Across All Entry Paths** | **Essential** | Applying `poolIntegrityGuard` to `dexScreenerClient.ts` + `aiOrchestratorEdge.ts` and labeling `TOKEN_AGGREGATE` / `CEX_REFERENCE` / `STALE_CACHE` closes the biggest data-trust gap. | **In Scope (`HEL-01`..`HEL-03`)** |
| **4. Explicit Quote-Asymmetry vs Confirmed Execution-Restriction Split (Rule 8)** | **Essential** | Prevents thin/unrouted tokens from being falsely accused of bytecode honeypots while keeping real `DenyCap`/abort warnings sharp. | **In Scope (`HEL-06`)** |
| **5. Full Multi-Asset Treasury Discovery (`address.balances`) & Executed-Only Receipt Guard** | **Essential** | Ensures Wellspring Treasury reflects 100% of real on-chain assets (`wWAL`, etc.) and never mixes simulated certificates with real tx proofs. | **In Scope (`HEL-08`)** |
| **6. Bounded Single-Wallet / Token Chronological Flow Timeline (`<=25` recent txs)** | **Optional** (`P2`) | Glacier lacks multi-tx token flow replay (`§10.8`). A bounded 1-wallet chronological coin-delta timeline using existing GraphQL `transactions` is useful *only* if all `P0`/`P1` tasks finish early. | **Stretch (`HEL-OPT-11`)** |
| **7. Full Multi-Hop Historical Sui Chain Graph Indexer / Arbitrary Sybil Percentage Scorer** | **Avoid** | Requires a dedicated archival Postgres/ClickHouse indexer (`>\$100/mo`, weeks of work). Attempting a partial multi-hop crawler in 5 hours will hit public RPC timeouts and invent unverified edges. State limitation honestly instead. | **Deferred / Avoid** |
| **8. Publishing Track B `glacier_guard` or Experimental Move Packages to Mainnet** | **Avoid** | Violates audit/multisig quarantine and Section 1.1 / Section 12.6 safety boundaries. | **Strictly Excluded** |
| **9. Custom Built-In Swap Router Taking Custody or Protocol Fees** | **Avoid** | Duplicates Cetus/Aftermath/DeepBook routers and weakens Glacier's neutral zero-custody verifier positioning. Official deep-links + parity verifier already differentiate Glacier. | **Strictly Excluded** |

---

## 11. Pool Integrity Guard audit

> **Architectural Preservation Mandate:** [poolIntegrityGuard.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/poolIntegrityGuard.ts) (`501` lines) and its frontend companion [tokenIntegrityRules.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/tokenIntegrityRules.ts) (`191` lines) form a clean, fast, deterministic rule engine. **Helium MUST NOT rewrite or replace `poolIntegrityGuard.ts` with a generic risk scorer.** Keep all 10 rules and existing Rule 6 dust-sample protections intact; apply only the surgical wiring and precision fixes audited below.

### 11.1 Rule-by-Rule Technical Audit (Rules 1–10)

| Rule # & Code | Purpose & Exact Condition (`poolIntegrityGuard.ts` / `tokenIntegrityRules.ts`) | Inputs & Data Source | False-Positive Risk | False-Negative / Evasion Vector | Test Coverage (`poolIntegrityGuard.test.ts`) | Verdict & Required Action |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Rule 1:** `SPOOFED_ONE_SIDED_TVL` (`HARD_EXCLUDE`) | `liquidityUsd >= \$25,000` AND (`vol24h < \$50` OR `vol24h / liq < 0.0005` [0.05%] OR (`txns24h === 0` AND `vol24h < \$250`)). | Pool `liquidityUsd`, `volume24hUsd`, `txCount24h` (GeckoTerminal / DexScreener). | Low for active AMM pools; **Medium** if a newly seeded legitimate institutional vault/stable pool has `<1h` of history or `txCount24h` was hardcoded to `0` by `nativeAmmDirectory.ts`! | Attacker washes `\$150` volume (`0.06%` on `\$250k` spoofed TVL) across 2 txs to clear `0.0005` turnover. (Caught downstream on `/check` by `directPoolInspector` `cashRatio < 15%` once `ISS-05`/`ISS-07` are wired.) | Covered (`\$157M` spoofed pool test). | **Keep threshold.** Fix `nativeAmmDirectory.ts` (`ISS-04`) so unknown `txCount24h` is `null` (not synthetic `0`), and wire `dexScreenerClient.ts` (`ISS-05`). |
| **Rule 2:** `WRAPPER_SYNTHETIC_QUOTE` (`HARD_EXCLUDE` / `WARN_ONLY` fallback) | Regex `/(dex_steamm\|steamm_\|b_sui\|b_usdc\|LP Token\|Wrapper)/i` on pool name, coin types, or DEX id (`steamm`). Demotes to `WARN_ONLY` only if **no** clean pool exists for the token. | `poolName`, `dexId`, `baseCoinType`, `quoteCoinType`. | Very Low (`steamm` `bToken` wrapper vaults misreport underlying lending TVL as spot swap depth on aggregators). | New wrapper prefixes (`s_sui`, custom Receipt tokens). | Covered (`Dex_steamm` wrapper test + sole-pool demotion). | **Keep intact.** Wire into `dexScreenerClient.ts` & `aiOrchestratorEdge.ts` (`ISS-05`). |
| **Rule 3:** `ZOMBIE_ZERO_ACTIVITY` (`HARD_EXCLUDE` if sibling active; else `WARN_ONLY`) | `vol24h < \$1` AND (`txns24h === null \|\| txns24h === 0`). Excluded when a healthy sibling pool (`vol >= \$50`, `liq >= \$1,000`) exists; otherwise `WARN_ONLY` (` Inactive Pool`). | `volume24hUsd`, `txCount24h`, peer pools of same `baseKey`. | Low when `txCount24h` is genuine. | Single `\$1.50` dust ping every 24h keeps legacy pool alive (`WARN` handled by Rule 4/lifecycle state). | Covered (legacy dead pool vs sole-pool quiet token). | **Keep intact.** Align `WARN_ONLY` zombie label with Section 13 `Inactive` lifecycle state. |
| **Rule 4:** `UNVERIFIED_IMPOSTOR_TICKER` (`HARD_EXCLUDE` discovery / `WARN_ONLY` direct lookup) | Symbol matches one of 19 canonical `VERIFIED_SUI_TOKENS` (`SUI`, `USDC`, `DEEP`, `WAL`, `CETUS`, `LOFI`, etc.) **and** `normalizeSuiCoinType(baseCoinType)` ≠ canonical Move type. | `baseSymbol`, `baseCoinType`, `VERIFIED_SUI_TOKENS` map (`L82-104`). | Near Zero (exact canonical Move type comparison after `0x0*` normalization). | Impostor clones of popular tokens **outside** the 19-token map (e.g., `IKA`, `ALKIMI`, `SEND` if unmapped) or Unicode homoglyphs (`ЅUI`). | Covered (fake `USDC` / fake `WAL` tests). | **Preserve.** Add NFKC/ASCII confusable trim helper for symbol lookup + wire `dexScreenerClient.ts` (`ISS-05`). |
| **Rule 5:** `PRICE_OUTLIER_POOL` (`HARD_EXCLUDE`) | `basePriceUsd / refPrice > 3.0` OR `< 1/3` (`>3x` divergence) against `referencePriceUsd` (DefiLlama/Pyth) OR deepest clean sibling pool (`liq >= \$5,000`, `vol >= \$250`). | `basePriceUsd`, `referencePriceUsd`, peer pool prices/TVL. | Low **provided** `referencePriceUsd` has high DefiLlama confidence (`>= 0.85`) and sibling anchor passed Rules 1–4. | Thin token with **no** DefiLlama price and `<\$5,000` deepest pool has no anchor (`refPrice = null`). | Covered (`>3x` broken decimal / stale tick pool test). | **Keep `3.0x` threshold.** Pass DefiLlama `confidence >= 0.85` check when feeding `referencePriceUsd`. |
| **Rule 6:** `SUSPICIOUS_WASH_VOLUME` (`WARN_ONLY` + demote inflow rank) | **Pre-guard:** `totalTrades >= 6 && totalVolUsd >= \$250`. **3 branches (`L289-329`):** (A) `uniqueWallets <= 2` (`>=6` swaps, `>=\$250`); (B) `top2Share > 0.90 && totalVolUsd >= \$1,000 && !(uniqueWallets >= 3 && thirdPlusVolUsd < \$50)` (dust-wallet bypass guard); (C) `totalTrades >= 10 && totalVolUsd >= \$1,000 && top2Share > 0.70`. | Sampled trade tape (`uniqueWallets`, `top1WalletShare`, `top2WalletShare`, `totalTradesSampled`, `totalVolumeSampledUsd`). | **Well-calibrated** after `a162b7c`: small retail samples (`haSUI` 9 swaps/`\$4.42`/`71%`, `BLUE` 7 swaps/`\$19.60`/`87.5%`, and 1 whale + 2 dust arb bots `<\$50` in 6–9 swaps) do **not** false-positive. | **3-wallet Sybil ring:** 3 bots splitting `\$900` evenly (`33.3%` each, `top2Share = 66.7% < 70%`) evade all 3 branches. Also **router/aggregator sender attribution**: if `sender` is a shared aggregator contract rather than the user signer, `uniqueWallets` could collapse (currently `onchainPoolSwaps` uses `tx.sender` / `event.sender`, where Sui PTB `sender` *is* the user signer—safe!). | Covered (`haSUI`, `BLUE`, dust-bypass, and 2-wallet wash loop tests). | **Preserve all 3 branches & dust guards unchanged.** Document 3+ wallet Sybil ring boundary honestly in tooltip (`"Top-2 wallet concentration check on recent sample"`). |
| **Rule 7:** `PHANTOM_APR_OUTLIER` (`WARN_ONLY` + cap display / exclude top-yield default) | `aprPct > 1,000%` AND (`liquidityUsd < \$10,000` OR `vol24h < \$1,000`), OR `aprPct > 5,000%` unconditionally (`MAX_DISPLAY_SANE_APR_PCT = 5000`). | `aprPct`, `liquidityUsd`, `volume24hUsd` (`multiDexYieldClient.ts`). | Low (`>1,000%` APR on `<\$10k` TVL is mathematically ephemeral fee extrapolation from 1 burst hour). | Pool with `\$12k` TVL and `\$1,500` 1-day wash burst showing `950%` APR (caught if Rule 6 wash badge is cross-checked). | Covered (`84,000%` micro-pool APR test). | **Keep intact.** Add Turbos Dec-2026 `Deprecated` exclusion in `multiDexYieldClient.ts` (`HEL-04`). |
| **Rule 8:** `ASYMMETRIC_EXIT_TAX` (`WARN_ONLY` in `poolIntegrityGuard`; escalates to RED `AVOID` in `UniversalCheckBar` when `sellSucceeded === false` or `retention < 50%`) | Evaluates 1-SUI round-trip quote (`SUI -> Token -> SUI` via Aftermath/Cetus in `deepCoinSecurity.ts:1049-1114`). Flags `sellSucceeded === false` (`"Exit Blocked / Honeypot Risk"`) or `retentionPct < 50%` (`"High Exit Loss"`) or `< 80%` (`"Elevated Round-Trip Slippage"`). | `roundTripQuoteTest` (`buySucceeded`, `sellSucceeded`, `roundTripRetentionPct`, `isQuoteOnly: true`). | **HIGH FALSE-POSITIVE RISK on thin/unrouted tokens (`ISS-08`):** If a legitimate low-cap or CLOB-only or newly migrated token has a buy route on Aftermath for 1 SUI (`~\$1.50`–`\$4`) but Aftermath's router lacks a reverse route or 1 SUI exceeds thin pool depth (`retention < 50%`), `tokenIntegrityRules.ts:95-110` + `UniversalCheckBar.tsx:865` brands it **"Exit Blocked / Honeypot Risk (`AVOID`)"**—even when the Move bytecode has **zero** `DenyCap`, **zero** transfer lock, and `isQuoteOnly` is `true`! | Bytecode transfer tax or `DenyList` freeze where off-chain router quote cache still returns a stale math quote without running validator `devInspect`/`dryRun`. | Unit tests check static flag shapes, not thin-pool false-honeypot cases. | **Surgical Fix (`HEL-06`):** Strictly separate **(A) `CONFIRMED_EXECUTION_RESTRICTION`** (active `DenyCap` / regulated freeze / validator dry-run abort) from **(B) `NO_SELL_ROUTE_OBSERVED` / `QUOTE_SLIPPAGE_ASYMMETRY`** (`WARN_ONLY`: *"Quote-only router test found no reverse route or >50% price impact for 1 SUI — not proof of bytecode honeypot"*). |
| **Rule 9:** `CONCENTRATED_LP_CREATOR` (`WARN_ONLY` in `poolIntegrityGuard`; escalates to RED `AVOID` in `UniversalCheckBar` via `tokenIntegrityRules.ts:132-160`) | Flags (1) `minActivePoolLpPositions === 1 && liquidityUsd >= \$1,000` (single LP position); OR (2) `creatorClusterSupplyPct >= 35%` (`AVOID`) / `>= 20%` (`WARN`), where `UniversalCheckBar.tsx:644-650` sets `creatorClusterSupplyPct = deployerPct + coFundedPct` from sampled **coin holders**! | `directPoolInspector` (`lpPositionCount`) + `holderAndLpForensics` (`deployerConcentrationPct` + `deployerCoFunded` holders). | **CRITICAL FALSE-POSITIVE (`ISS-06` + `ISS-07`):** (1) `coFundedPct` includes every `balanceChanges` counterparty in the deployer's first 15 txs (pools, MMs, CEXs, buyers); (2) token **holder** supply (e.g., locked foundation treasury or ecosystem vault holding `40%` of supply while LP has `150` independent LPs!) is labeled **`AVOID — Concentrated LP / Creator`**; (3) Bluefin `lpPositionCount` is always `null` (`ISS-07`), missing real single-LP Bluefin rugs! | Creator withdraws LP across 2 positions (`lpPositionCount = 2`, `99.9%` + `0.1%` dust position) or transfers tokens through 2 hops. | Unit tests pass synthetic numbers; live false-positive path untested. | **Surgical Fix (`HEL-04`, `HEL-05`, `HEL-06`):** (1) Fix Bluefin/Turbos `lpPositionCount`; (2) Split **LP Position Concentration** (`SINGLE_LP_PULL_RISK`) from **Creator/Direct-Funded Holder Supply Concentration** (`CREATOR_SUPPLY_CONCENTRATION`); (3) Exclude pools, known infra/treasuries (`entityRegistry`), and non-funded counterparties; never trigger `AVOID` from unverified co-appearance. |
| **Rule 10:** `PAUSED_POOL_PROTOCOL` (`HARD_EXCLUDE` discovery; `WARN_ONLY` direct check if sole pool) | `poolPaused === true` (`Cetus` `is_pause`, `Bluefin` `is_paused`, and once fixed, `Turbos` `!unlocked`). | `directPoolInspector` on-chain Move struct boolean. | Near Zero (direct on-chain Move struct field). | Currently missed on **all Turbos pools** (`!unlocked` unparsed + Dec-2026 platform wind-down unmarked) and `directPoolInspector.overallVerdict` still returns `REAL_DEPTH` when paused (`ISS-07`)! | Covered for Cetus/Bluefin synthetic unit cases. | **Surgical Fix (`HEL-04`):** Add Turbos `!unlocked` + `Deprecated` wind-down rule, and prevent `PAUSED`/`DEPRECATED` pools from contributing to `REAL_DEPTH`. |

### 11.2 Mandatory 14-Case Pool Risk Test Matrix (Target for `HEL-03`, `HEL-04`, `HEL-06`, `HEL-10`)

Helium must encode all 14 scenarios in `packages/sui-engine/src/__tests__/poolIntegrityGuard.test.ts` and `directPoolInspector.test.ts`:

| # | Test Scenario | Required Guard / Inspector Outcome |
| :--- | :--- | :--- |
| 1 | **Healthy Blue-Chip Pool** (`SUI/USDC` Cetus, `\$18M` TVL, `\$45M` 24h vol, `1,200` LPs, `is_pause: false`) | `CLEAN`, `Active and tradable`, `REAL_DEPTH`, `0` flags. |
| 2 | **Genuine Low-Liquidity New Launch** (`\$6,500` TVL, `\$2,400` vol, `38` swaps across `24` wallets, `<24h` old, `3` LPs) | `CLEAN` (or `Active but low-liquidity` badge if `<\$10k`), **not** excluded by Rule 1 or Rule 6. |
| 3 | **Tiny-Volume Retail Micro-Sample** (`haSUI` 9 swaps / `\$4.42` / `71%` top-2; `BLUE` 7 swaps / `\$19.60` / `87.5%` top-2) | `CLEAN` — Rule 6 `\$250` minimum volume guard prevents false wash flag. |
| 4 | **Two-Wallet Wash Loop** (`8` swaps, `2` unique wallets, `\$1,400` sampled volume, `100%` top-2 share) | `WARN_ONLY` (`SUSPICIOUS_WASH_VOLUME`), demoted from Top Net Inflow rank. |
| 5 | **Multi-Wallet Coordinated Concentration** (`14` swaps, `5` wallets, `\$4,200` volume, top-2 wallets = `78%`, 3rd+ wallets = `\$924`) | `WARN_ONLY` (`SUSPICIOUS_WASH_VOLUME` via Branch C `>=10` swaps, `>=\$1k`, `>70%`). |
| 6 | **One-Sided Spoofed Liquidity** (`\$157,000,000` reported TVL, `\$12` 24h volume, `quoteReserveUsd = \$45`, `cashRatio = 0.00003%`) | `HARD_EXCLUDE` (`SPOOFED_ONE_SIDED_TVL`) across GeckoTerminal, **DexScreener**, and **AI Squad** + `FAKE_DEPTH_RISK` on direct inspector. |
| 7 | **Synthetic Wrapper Pool** (`Dex_steamm` `b_SUI / b_USDC` wrapper when real `SUI/USDC` pool exists vs when sole pool) | `HARD_EXCLUDE` when clean sibling exists; `WARN_ONLY` (`WRAPPER_SYNTHETIC_QUOTE`) when sole pool. |
| 8 | **Zombie Pool** (`\$42,000` abandoned v1 pool, `\$0` 24h vol, `0` txns alongside active v2 pool) | `HARD_EXCLUDE` (`ZOMBIE_ZERO_ACTIVITY`) from discovery/price selection; lifecycle = `Inactive`. |
| 9 | **Paused Pool** (Cetus `is_pause: true` or Bluefin `is_paused: true` with `\$85,000` locked reserves) | `HARD_EXCLUDE` (`PAUSED_POOL_PROTOCOL`), lifecycle = `Paused`, `directPoolInspector.overallVerdict = 'PAUSED_NO_ACTIVE_DEPTH'` (**never** `REAL_DEPTH`). |
| 10 | **Impostor Token** (Unverified Move package minting `0xdead...::usdc::USDC` symbol `"USDC"`) | `HARD_EXCLUDE` in discovery / prominent `UNVERIFIED_IMPOSTOR_TICKER` warning on direct `/check` by exact coinType. |
| 11 | **Price Outlier Pool** (Broken tick dust pool quoting `SUI` at `\$19.50` vs `\$3.20` reference/anchor price) | `HARD_EXCLUDE` (`PRICE_OUTLIER_POOL`) across both GeckoTerminal and DexScreener paths. |
| 12 | **Single-LP Pull Risk (incl. Bluefin top-level `position_index = 1`)** (`\$18,000` TVL held in `1` LP NFT) | `WARN_ONLY` (`SINGLE_LP_CONCENTRATION`: *"1 LP position controls pool liquidity"*), accurately parsed on Cetus, Bluefin, and Turbos. |
| 13 | **Quote-Only Thin/Unrouted Exit vs Confirmed Execution Restriction** (Case 13a: No `DenyCap`, clean bytecode, Aftermath lacks reverse route for 1 SUI; Case 13b: Active `DenyCap` / DenyList freeze) | **13a:** `WARN_ONLY` (`QUOTE_ROUTE_ASYMMETRY`, `CAUTION`, labeled `QUOTE_ONLY`, **not** `AVOID / Honeypot`). **13b:** `CRITICAL` (`CONFIRMED_EXECUTION_RESTRICTION` / `Freeze Authority`). |
| 14 | **Conflicting / Missing Upstream Data** (`suiUsdUsed === 0` oracle outage OR `txCount24h === null` from native AMM directory) | `suiUsdUsed === 0` returns `UNVERIFIED_ORACLE_UNAVAILABLE` (**never** `FAKE_DEPTH_RISK`); `txCount24h === null` skips `txns === 0` branch rather than faking `0` trades. |

---

## 12. CDES and wallet relationship audit

> **Reality Check on CDES:** No module named `CDES` exists in the repository today. Wallet relationship and behavioral attribution are split across three files:
> 1. [holderAndLpForensics.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/holderAndLpForensics.ts) — samples `<=250` `Coin<T>` objects, aggregates top 40 holders, and inspects `balanceChanges` of the deployer's oldest 15 sent txs (`deployerCoFunded`).
> 2. [entityRegistry.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/entityRegistry.ts) — static map of 15 Sui protocol package IDs and treasuries (**currently imported nowhere in production code**).
> 3. [walletMirrorClassifier.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/walletMirrorClassifier.ts) — single-wallet 30-tx behavioral archetype classifier (`Institutional / Whale`, `Active DeFi Trader`, `Yield Farmer / Staker`, `NFT Collector`, `Fresh / Light Wallet`).

### 12.1 Audit of All 21 Candidate Relationship Signals (Prompt Section 7.2)

| # | Signal | Currently Used? | What It Actually Proves | What It CANNOT Prove Alone | Common False-Positive Scenarios | Safe Role in Glacier (`HEL-05`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Direct SUI gas funding** (`Sender A` delta `< 0 SUI`, `Recipient B` delta `> 0 SUI`, non-swap transfer/PaySui) | **No** (current code checks undirected `balanceChanges`!) | `A` transferred SUI directly to `B` (strong operational link when `A` is deployer and `B` is not infra/CEX). | Common beneficial ownership if `A` is a CEX hot wallet, faucet, bridge, or airdrop distributor. | Binance/OKX hot wallet withdrawal funding 10,000 unrelated users; public gas faucet. | **Primary `Directly Funded by Deployer` signal** *only* after checking `SUI` delta signs (`deployer < 0`, `holder > 0`), no swap event in tx, and recipient not in `KNOWN_INFRA_ENTITIES`. |
| 2 | **Repeated direct token transfers** (`Coin<T>` transfer without DEX pool interaction) | **No** | Direct off-market token distribution from `A` to `B` (genesis allocation, OTC, team/vesting split, or self-transfer). | Malicious Sybil intent (could be legitimate airdrop, public presale claim, or team vesting contract). | Public claim distributor or payroll transfer. | Label neutrally as **`Direct Genesis / Off-Market Recipient`** (`Directly Verified` transfer, **not** automatic "Sybil"). |
| 3 | **Shared funder wallet** (`F` funded both `W1` and `W2` with initial gas SUI) | **No** | `W1` and `W2` received gas SUI from the same upstream address `F`. | Coordination if `F` is a CEX hot wallet, bridge relayer, or reward distributor! | Two strangers both withdrawing SUI from OKX or Wormhole bridge. | Valid **only** when `F` is verified non-infra/non-CEX (`txCount` / fan-out bound) → label **`Shared Non-Infra Gas Funder`** (`Strong Heuristic`). Out of scope for arbitrary N-hop scan in 5h unless `F === deployer`. |
| 4 | **Deployer / creator relationship** (tx sender of package `Publish` or `TreasuryCap` holder) | **Yes** (`deepCoinSecurity.ts` + `holderAndLpForensics.ts`) | On-chain cryptographic publisher or cap owner. | Current control if `UpgradeCap`/`TreasuryCap` were subsequently burned/frozen and deployer holds `0%`. | Factory contract (`pump`/`hop`/`move_pump` launchpad) acting as technical publisher for thousands of unrelated token creators. | Label **`Creator / Publisher`** (`Directly Verified`); if publisher is a known launchpad factory, label **`Launchpad Factory Contract`**. |
| 5 | **Synchronised mint / early acquisition** (acquired in publish checkpoint or blocks `0..N` post-launch) | **No** | Early entry relative to pool creation. | Insider coordination (public MEV snipers monitor `Publish` / `CreatePool` events automatically). | Independent MEV sniper bot buying block-0 alongside creator. | Contextual tag only (`Early Block Acquisition`); **never** merge into creator cluster without direct deployer funding/transfer. |
| 6 | **Synchronised trading timing** | **No** | Correlated execution timestamps. | Shared ownership (copy-trading bots, Telegram signal groups, arbitrage bots all react to the same tick). | Two arb bots back-running the same whale swap in the same checkpoint. | **Do not use** to link wallets into ownership clusters. |
| 7 | **Repeated opposing swaps** (`A` buys, `B` sells repeatedly in tight loop) | **Partial** (Rule 6 top-2 volume share, single-wallet ping-pong) | Concentrated volume loop between 1–2 addresses (`SUSPICIOUS_WASH_VOLUME`). | That `A` and `B` are the token deployer (could be LP fee farming bots or arb pair). | Market-maker inventory rebalancing vs retail flow. | Keep strictly as pool-level **Rule 6 Wash Volume Warning**, not wallet ownership proof. |
| 8 | **Shared LP provisioning** | **No** | Multiple wallets added liquidity to the same pool. | Coordination (yield farmers independently chase high APR pools). | Two Suilend/Cetus users depositing into an incentivized pool. | Never cluster wallets merely for LPing the same pool. |
| 9 | **Coordinated withdrawals** | **No** | Correlated LP exit timing. | Shared control (rational LPs all exit simultaneously during an exploit, pause, or wind-down like Turbos!). | Public LPs withdrawing after an announcement. | Contextual pool outflow signal only. |
| 10 | **Common fee payer / sponsored gas** (`gasOwner !== sender`) | **No** | `Sponsor` paid gas for `Sender` via Sui Sponsored Transactions. | Insider ownership if `Sponsor` is Shinami, Enoki, Aftermath gasless router, or wallet sponsor! | Enoki zkLogin / gas-station sponsoring thousands of retail app users. | Only meaningful if `Sponsor === deployer` (non-infra); never cluster known gas-station sponsors. |
| 11 | **Object ownership lineage** (`previousTransaction` / parent object transfer) | **Partial** (`TreasuryCap` 3-hop `ObjectOwner` walk) | Exact cryptographic custody chain of a specific Sui object (`Cap`, `Kiosk`, `Position`). | Relationship beyond that specific object transfer. | NFT bought on TradePort has previous owner in lineage. | Use for `Cap` custody (`ProtectedTreasury`) and direct deployer coin distribution. |
| 12 | **Package interaction patterns** | **Partial** (`walletMirrorClassifier.ts` single-wallet) | Behavioral profile of *one* wallet (DeFi trader vs NFT collector). | Any link *between* two wallets! | Millions of users call Cetus router `0x1eab...`. | Single-wallet behavioral archetype only; **zero** cross-wallet clustering weight. |
| 13 | **CEX deposit-address reuse** (Wallet `W1` and `W2` both sweep funds *into* the exact same user-unique CEX deposit address `D`) | **No** | Strong industry heuristic (Arkham/Chainalysis): CEXs assign unique deposit addresses per KYC user (`W1 -> D` and `W2 -> D`, where `D` only sweeps to CEX hot wallet). | Reverse direction (`CEX hot wallet -> W1, W2` proves **nothing**!). Requires verified CEX hot-wallet sweep topology. | Misidentifying a DEX router or merchant wallet as a CEX deposit address. | **Defer** until verified CEX hot-wallet sweep graph exists; never guess CEX deposit addresses without sweep proof. |
| 14 | **Bridge interactions** | **No** | Cross-chain asset ingress/egress via Wormhole / Sui Bridge. | Shared ownership across users touching the bridge contract. | Wormhole relayer touching hundreds of recipients. | Exclude bridge contracts via `KNOWN_INFRA_ENTITIES`. |
| 15 | **Router usage** | **BUGGY (`ISS-06`)** | User routed a swap through Aftermath/Cetus/Hop. | Nothing about relationship—yet current `balanceChanges` scan flags router/pool addresses touched in deployer's first 15 txs! | Deployer seeds initial LP and swaps once; pool/router fee recipient gets flagged `deployerCoFunded`! | **Fix immediately (`HEL-05`):** Exclude pools (`isPool`), routers, and swap-tx counterparties. |
| 16 | **Staking / validator interactions** | **BUGGY (`ISS-06`)** | Delegation to a public Sui validator (`0x3::sui_system`). | Any link between delegators. | Deployer stakes SUI in early tx. | Exclude `0x3::sui_system` and non-direct-transfer txs. |
| 17 | **Faucet usage** | **No** | Testnet/promo gas receipt. | Any wallet coordination. | Shared faucet sender. | Exclude known faucets/high-fanout distributors. |
| 18 | **Airdrop claim contracts** | **No** | User claimed a public token distribution. | Insider status. | Thousands of wallets claiming `$DEEP` or `$WAL` airdrop. | Exclude known claim/treasury contracts in `entityRegistry.ts`. |
| 19 | **Market-maker behaviour** | **No** | High-frequency two-sided quoting across pools. | Malicious wash trading or creator control (wintermute/institutional MMs hold inventory & trade high volume). | Active MM wallet holding 4% inventory and quoting DeepBook/Cetus. | Label high-tx multi-pool inventory wallets neutrally (`High-Frequency / Market-Maker Profile` or `Whale`), never "Insider" without direct deployer genesis funding. |
| 20 | **Public protocol vaults** (Suilend, NAVI, Scallop, Aftermath, Cetus vaults, `ProtectedTreasury`) | **Partial** (`isPool` regex checks `pool\|vault\|lp\|amm\|clmm\|treasury\|lock\|vesting` on owner type, **not** plain address owners!) | Tokens sit in a protocol custody address or vesting module. | Creator dump risk! Currently `isPool` only inspects `ObjectOwner` Move struct strings—standard `AddressOwner` protocol vaults/escrows look like regular whale wallets! | Foundation treasury address (`0x7a098f...` Wellspring, DeepBook treasury) flagged as whale/creator dump vector. | Wire expanded `entityRegistry.ts` into `holderAndLpForensics.ts` so known protocol/treasury addresses carry **`Protocol / Treasury / Infrastructure`**. |
| 21 | **Dust / spam attacks** (`0.000001 SUI` unsolicited transfer + phishing NFT/coin sent to famous whales/deployers) | **No** | Someone sent unsolicited dust *to* an address. | Any cooperation by the recipient! Current undirected `balanceChanges` scan allows a spammer or tiny dust transfer (`< 0.005 SUI`) to pollute attribution. | Dust poisoning bot sends `1,000 MIST` to top holders. | Enforce minimum meaningful gas funding floor (`>= 0.02 SUI` = `20,000,000 MIST` net outflow from deployer to recipient) and ignore inbound dust to deployer. |

### 12.2 The 8 Mandatory Analytical Wallet Labels & Non-Fabricated Confidence Model (`HEL-05`)

Helium must replace the binary `deployerCoFunded: boolean` badge across `holderAndLpForensics.ts`, `HolderBubbleClusterCanvas.tsx`, `HolderDistributionBar.tsx`, and `tokenIntegrityRules.ts` with these **8 distinct, non-accusatory analytical labels** and **4 categorical evidence tiers** (zero invented `%` probability scores):

| Analytical Label | Required On-Chain Evidence Criteria | Evidence Tier | Counts Toward Rule 9 Creator Supply Concentration? |
| :--- | :--- | :--- | :--- |
| 1. **`Verified Entity`** | Exact normalized address match in `entityRegistry.ts` (`KNOWN_SUI_ENTITIES`: Wellspring Treasury, Mysten/Sui System, verified foundation treasuries). | `Directly Verified` | **No** (excluded as disclosed entity; shown with entity name). |
| 2. **`Protocol / Pool / Infrastructure`** | `ObjectOwner` matching AMM/Vault/Lending/Treasury Move struct (`pool`, `vault`, `reserve`, `treasury`, `vesting`, `lock`, `clmm`, `dlmm`, `orderbook`) OR known router/DEX/bridge/launchpad address in `entityRegistry.ts`. | `Directly Verified` | **No** (strictly excluded from holder insider %, `deployerSharedFunderCount`, and Rule 9!). |
| 3. **`Creator / Publisher`** | Exact match to `deployer` address (package `Publish` sender or active `TreasuryCap`/`UpgradeCap` owner, provided address is not a launchpad factory). | `Directly Verified` | **Yes** (`creatorDirectPct`). |
| 4. **`Deployer-Funded Wallet`** | In deployer's sampled outbound txs: (a) deployer `0x2::sui::SUI` delta `<= -20,000,000 MIST` (`-0.02 SUI`) OR direct non-DEX `Coin<T>` transfer from deployer (`deployer Coin<T> delta < 0`, `recipient Coin<T> delta > 0`); (b) tx contains **no** DEX swap / router command; (c) recipient is **not** `isPool` or `Verified Entity` / `Infrastructure`; (d) records exact `evidenceTxDigest`! | `Strong Heuristic` (labeled *"Direct SUI gas or off-market token transfer from creator in tx `<digest>` — does not prove single-person control"*) | **Yes — separately reported** (`deployerFundedPct`), never silently called "LP Concentration". |
| 5. **`Coordinated Cluster Candidate`** | Reserved for `2+` non-infra wallets sharing exact same non-infra/non-CEX direct gas funder or off-market genesis split tx with `evidenceTxDigest`. | `Strong Heuristic` | Reported transparently as heuristic cluster; **does not** trigger automatic `AVOID` alone. |
| 6. **`Behaviourally Similar`** | Single-wallet behavioral archetype from `walletMirrorClassifier.ts` (`Active DeFi Trader`, `Yield Farmer`, `Market-Maker Profile`, etc.). | `Contextual / Weak` | **No** (behavioral similarity never links wallets). |
| 7. **`Independent High-Value Holder`** | Sampled holder (`>= 1%` of total supply or top-40) with zero verified deployer funding/transfer link and not pool/infra. | `Directly Verified` (holding) / `Independent` | **No**. |
| 8. **`Unknown / Unattributed`** | Wallet where deployer history is unavailable (`deployer === null`), launchpad-published coin without distinct creator, or insufficient tx sample coverage. | `Inconclusive` | **No** (rendered honestly as `Unattributed`). |

**Mandatory Explainability Object (`WalletRelationshipExplanation`):** Every linked node or non-default badge in `holderAndLpForensics.ts` must attach `{ label, evidenceTier, reasonSummary, evidenceTxDigest: string | null, assetType: string | null, caveat: string }` so hovering/clicking a node in `HolderBubbleClusterCanvas.tsx` shows the exact tx digest and what is unknown.

### 12.3 Mandatory 12-Case CDES Negative & Positive Test Matrix (`HEL-05`, `HEL-10`)

Helium must implement all 12 test cases in `packages/sui-engine/src/__tests__/holderAndLpForensics.test.ts`:
1. **Two unrelated retail users swapping via the same Cetus/Aftermath router** → `Independent High-Value Holder` (`0` link edges).
2. **Deployer seeds initial Cetus pool (`CreatePool` + `AddLiquidity` in tx #2)** → Pool object/address receives `Protocol / Pool / Infrastructure`, **never** `Deployer-Funded Wallet`, and `0%` added to Rule 9 creator supply.
3. **Two independent traders withdrawing SUI from the same high-fanout CEX hot wallet / distributor** → `Independent` (`0` insider flag).
4. **Two users interacting with the same Wormhole / Sui Bridge contract** → `Independent` (`0` insider flag).
5. **Independent MEV sniper buying in an early swap tx where deployer also appears in pool state** → Swap tx exclusion prevents false `Deployer-Funded Wallet` link.
6. **Unsolicited dust poisoning (`1,000 MIST` = `0.000001 SUI` transfer from/to deployer)** → Rejected by `20,000,000 MIST` (`0.02 SUI`) gas-funding floor.
7. **Market-maker wallet holding `6%` supply across 500 two-sided DEX swaps with zero direct deployer transfer** → `Independent High-Value Holder`, **not** creator cluster.
8. **Protocol Vesting / Foundation Treasury (`ObjectOwner` `vesting::Escrow` or `entityRegistry` match holding `40%` supply)** → `Protocol / Pool / Infrastructure` or `Verified Entity`; excluded from `AVOID` rug flag.
9. **True Creator Genesis Split (Positive Case):** Deployer publishes coin in tx #1, then sends `0.1 SUI` gas + `12%` `Coin<T>` directly (no DEX commands) to 4 fresh wallets (`48%` combined) in tx #3 → All 4 labeled `Deployer-Funded Wallet` (`Strong Heuristic`) with `evidenceTxDigest`, dashed edge to Creator node (**even if Creator currently holds `0` tokens!**), and `CREATOR_SUPPLY_CONCENTRATION` warning surfaces accurately.
10. **Launchpad Factory Publisher (`move_pump` / factory package publisher)** → Recognizes high-coin-count / factory publisher or avoids blaming unrelated tokens created by the same factory.
11. **Partial Sample (`200` `Coin<T>` objects covering `84.2%` of total supply) & Unknown Supply (`supplyBasis === 'sample_only'`)** → `HolderBubbleClusterCanvas` shows `PARTIAL SAMPLE (84.2% OF SUPPLY)` and `SAMPLE ONLY (TOTAL SUPPLY UNVERIFIED)` respectively; `HolderDistributionBar` renders an explicit gray **`Uncovered Supply (15.8%)`** segment instead of scaling `84.2%` to `100%`!
12. **High-Supply `u64` Token (`10^18` raw units > `Number.MAX_SAFE_INTEGER`)** → `BigInt`-scaled basis-point division (`(raw * 1000000n) / totalSupplyBigInt`) preserves exact percentages without IEEE-754 float drift.

---

## 13. Pool lifecycle audit

### 13.1 Protocol-Specific On-Chain & API Lifecycle Evidence Across Sui DEXs

| Sui DEX Protocol | Mainnet Package / Source Inspected | Exact On-Chain / API State Fields | Critical Finding in Current Glacier Code |
| :--- | :--- | :--- | :--- |
| **Cetus CLMM** | `0x1eabed72c53feb3805120a081dc15963c204dc8d091542592abaf7a35689b2fb::pool::Pool<A, B>` | `coin_a`, `coin_b`, `liquidity`, `current_sqrt_price`, `is_pause: bool`, `position_manager.position_index` | `is_pause` parsed (`directPoolInspector.ts:157`), **but** `overallVerdict` (`L291-299`) ignores `isPaused: true` and returns `REAL_DEPTH`! |
| **Bluefin Spot CLMM** | `0x3492c874c1e3b3e2984e8c41b589e642d4d0a5d6459e5a9cfc2d52fd7c89c267::pool::Pool<A, B>` | `coin_a`, `coin_b`, `liquidity`, `current_sqrt_price`, `is_paused: bool`, **top-level `position_index: u64`** | `is_paused` parsed (`L160`), **but** `lpPositionCount` looks under non-existent `position_manager` (`L171-180` → always `null`), and `overallVerdict` ignores `isPaused`. |
| **Turbos Finance CLMM** | `0x91bfbc386a41afcfd9b2533058d7e915a1d3829089cc268ff4333d54d6339ca1::pool::Pool<A, B, Fee>` | **3 type args** `<CoinA, CoinB, FeeType>`, `coin_a`, `coin_b`, `liquidity`, `sqrt_price`, **`unlocked: bool`** (`!unlocked` = paused). **Platform Wind-Down:** Swaps/deposits disabled late Dec 2026; LP exit window ends **Feb 26, 2027**. | **0 Turbos pools match** `directPoolInspector.ts` (uses 2 type args `Pool<A, B>`), `unlocked` is unparsed, and `multiDexYieldClient.ts` / `dexQuotesLive.ts` still treat Turbos as an active swap/yield venue! |
| **Momentum (`mmt_v3`)** | `0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860::pool::Pool<X, Y>` | `reserve_x`, `reserve_y`, `liquidity`, `sqrt_price`, `swap_fee_rate` | **Completely missing** from `directPoolInspector.ts` (tokens whose primary liquidity lives on Momentum get `NO_POOLS_FOUND` in on-chain reserve X-ray!). |
| **DeepBook v3 CLOB** | `deepbook-indexer.mainnet.sui.io/summary` & `/orderbook/{pool}` | `base_volume`, `quote_volume`, `lowest_ask`, `highest_bid`, orderbook bid/ask depth arrays | Active CLOB pairs work well; empty orderbook (`bids.length === 0 && asks.length === 0`) must classify as `Zero-liquidity` / `Inactive`, and CLOB token volume must not impersonate an AMM pool address. |
| **Aftermath AMM & FlowX** | `0xefe170ec0be4d762196bedecd7a065816576198a6527c99282a2551aaa7da38c` (Aftermath), `0xba153169476e8c3114962261d1edc70de5ad9781b83cc617ecc8c192a191c00a` (FlowX v2) | Aftermath weighted vault balances / API `/api/pools`; FlowX `reserve_x`, `reserve_y` | FlowX v2 reserves parse in `directPoolInspector.ts`; FlowX v3 CLMM and Aftermath swap events lack event parsers in `onchainPoolSwaps.ts` (causing false `QUIET_ZERO_TRADES` in `inflow-batch` — `ISS-03`). |

### 13.2 Mandatory 10-State Pool Lifecycle Taxonomy (`PoolLifecycleState` in `HEL-04`)

Helium must introduce an explicit, deterministic `PoolLifecycleState` union in `packages/sui-engine/src/live/poolIntegrityGuard.ts` & `directPoolInspector.ts` so every inspected pool resolves to **exactly one** honest state:

| # | Lifecycle State (`PoolLifecycleState`) | Exact Deterministic Classification Rule | Allowed as Primary Price/Swap Venue? | UI Badge & User Action Guidance |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **`ACTIVE_TRADABLE`** (*Active and tradable*) | Protocol not deprecated, not paused (`is_pause/is_paused === false`, `unlocked !== false`), `liquidityUsd >= \$2,500` (or `quoteReserveUsd >= \$1,000`), `activeLiquidity > 0`, and `vol24h >= \$1` (or verified recent trades). | **Yes** | Green `Active` — Safe for price discovery & official DEX deep-link. |
| 2 | **`ACTIVE_LOW_LIQUIDITY`** (*Active but low-liquidity*) | Not paused/deprecated, non-zero reserves (`> \$50`), tradable, **but** `liquidityUsd < \$2,500` (or `quoteReserveUsd < \$1,000`). | **Caution only** (sole-pool fallback with high-slippage warning) | Amber `Thin Liquidity` — Warn high price impact before any swap. |
| 3 | **`ZERO_LIQUIDITY`** (*Zero-liquidity*) | Pool object exists on-chain or in indexer, not formally deleted, **but** `liquidity === 0n` OR `(coinARaw === 0n || coinBRaw === 0n)` OR `liquidityUsd < \$50` / empty CLOB orderbook. | **No** | Gray/Red `Zero Liquidity` — All LPs exited; cannot execute swaps. |
| 4 | **`PAUSED`** (*Paused*) | Direct on-chain pause flag active: Cetus `is_pause === true` OR Bluefin `is_paused === true`. | **No** (`HARD_EXCLUDE` in discovery) | Red `Protocol Paused` — Swaps halted on-chain despite visible locked reserves. |
| 5 | **`TRADING_DISABLED`** (*Trading-disabled*) | Pool `unlocked === false` (Turbos lock) OR underlying coin has active `DenyList` global pause / `CONFIRMED_EXECUTION_RESTRICTION`. | **No** | Red `Trading Disabled` — Execution locked at pool or coin level. |
| 6 | **`INACTIVE`** (*Inactive*) | Reserves `>= \$50`, not paused/deprecated, **but** `volume24hUsd < \$1` and `txCount24h === 0` (`ZOMBIE_ZERO_ACTIVITY` with no sibling replacement proof). | **No** (unless sole pool with explicit stale-price badge) | Gray `Inactive (0 24h Trades)` — Last price may be stale. |
| 7 | **`MIGRATED`** (*Migrated*) | Zombie/low-activity legacy pool (`v1` / old fee tier / post-recovery legacy pool) where an `ACTIVE_TRADABLE` sibling pool for the exact same canonical pair holds `>= 10x` its liquidity and `>= \$10,000` TVL. | **No** (auto-route display to active sibling pool) | Slate `Migrated to Active Pool` — Points user to the live pool. |
| 8 | **`DEPRECATED`** (*Deprecated*) | Protocol-level wind-down registry match — specifically **all Turbos Finance pools** (`dexId` matching `/turbos/i` or package `0x91bfbc38...`: late Dec-2026 wind-down, LP withdrawal window closes **Feb 26, 2027**) and legacy `Suiswap` v1 pools. | **No** (excluded from Yield recommendations & swap routing) | Amber/Red `Deprecated Venue (Exit-Only)` — *"Turbos is winding down (LP withdrawals close Feb 26, 2027); do not deposit or route swaps."* |
| 9 | **`CLOSED_OR_REMOVED`** (*Formally closed or removed*) | Direct lookup by `poolAddress` where Sui GraphQL `object(address)` returns `null` (deleted/wrapped object) or `previousTransaction` deleted pool state. | **No** | Gray `Closed / Not Found On-Chain`. |
| 10 | **`UNKNOWN_UNVERIFIED`** (*Unknown or unable to verify*) | DEX Move package has no direct struct parser (e.g., Kriya, Magma, FlowX v3 CLMM when indexer stats are incomplete) OR `suiUsdUsed === 0` oracle outage prevents USD reserve verification. | **Conditional** (show raw token balances only; never claim `REAL_DEPTH`) | Neutral `Unverified Pool State` — Explains exact missing parser or oracle input. |

---

## 14. Provider and rate-limit architecture

### 14.1 Complete GeckoTerminal Call-Path Inventory (Worker & Browser)

Every single file and function touching GeckoTerminal (`api.geckoterminal.com` or `/api/edge/market/*`) was traced end-to-end:

| # | Location (`file:line`) | Function / Route | Trigger & Frequency | Caching / Pacing Mechanism | Confirmed Failure Mode Found |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L3264-L3338) | `GET /api/edge/market/gecko-screener` | Home load (`trending` + `new_pools` = 2 reqs), manual refresh, Cron `*/15` | `cachedCoalescedUpstreamJson` (`TTL = 90s`, `geckoBreaker` `60s` after 3 fails) | **`ISS-01`:** Returns `<24h` stale KV as `HTTP 200` on `429`/breaker-open → `if (!res.ok)` at `L3274` is **skipped**, serving hours-old screener rows instead of Tier 1/2 live backups! **`ISS-04`:** Tier 1 `nativeAmmDirectory` mixes token-wide TVL into pool row & returns mature tokens on `new_pools`. |
| 2 | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L2547-L2860) | `POST /api/edge/market/inflow-batch` | Home Top Net Inflow (`1..8` chunked POSTs of `<=8` pools), Cron `*/15` | Per-pool KV `market:inflow:v1:{pool}` (`180s` fresh, `300s` empty); sequential Gecko loop (`<=2` upstream calls before `gecko429Hit` aborts loop) | **`ISS-03`:** Unparsed DEX events return `0` trades → falsely stamped `QUIET_ZERO_TRADES` (`L2769`); `rateLimited: hasAnyRateLimit \|\| geckBreaker.open` (`L2842`) stays `true` even when backups succeed! **`ISS-04`:** Tier 2 maps DeepBook `*_USDC` volume onto AMM `poolAddress` (`L2681`). **`ISS-10`:** No per-pool single-flight coalescing across concurrent users. |
| 3 | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L3340-L3444) | `GET /api/edge/market/gecko-inflow` | Single-pool trade/wash fallback (`?poolAddress=...`) or discovery (`?mode=discovery`) | `cachedCoalescedUpstreamJson` (`TTL = 90s` trades, `120s` discovery) | **`ISS-01`:** `<24h` stale KV `HTTP 200` skips `if (!tRes.ok)` at `L3406`. **`ISS-03`:** `fetchOnChainPoolSwaps` at `L3422` omits `rawCoinTypesHint`, returning `0` trades for **every token outside the 19 hardcoded tokens** and falling through to HTTP `429` `RATE_LIMITED`! |
| 4 | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L3105-L3185) | `GET /api/edge/market/pool-ohlcv` | `/check` `AmmCoinDepthPanel` candle chart (`15m` / `1h` / `1d`) | `cachedCoalescedUpstreamJson` (`TTL = 120s`) | **`ISS-01`:** `<24h` stale KV `HTTP 200` blocks Tier 2/3 OHLCV fallback. **`ISS-04`:** Tier 3 `fetchBackupOhlcv` synthesizes 0-volume DefiLlama flat candles or substitutes Gate.io CEX `USDT` candles under `poolAddress`. |
| 5 | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L3187-L3262) | `GET /api/edge/market/pool-trades` | `/check` `AmmCoinDepthPanel` recent swap tape | `cachedCoalescedUpstreamJson` (`TTL = 45s`) | **`ISS-01`:** `<24h` stale KV `HTTP 200` blocks Tier 2 on-chain GraphQL swap fallback (`L3205`). Also omits `rawCoinTypesHint` on `fetchOnChainPoolSwaps` (`L3214`). |
| 6 | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L3560-L3648) | `scheduled()` Cron `*/15 * * * *` | Every 15 minutes in Cloudflare edge | Warms `trending_pools`, `new_pools`, and top 8 pool trades (`650ms` delay = `~10` Gecko calls/run) | Consumes `10` of the isolate's `30/min` Gecko quota in a `~6s` burst every 15m; if users hit cold pools simultaneously, `429` triggers `geckoBreaker` (`60s`). |
| 7 | [geckoTerminalClient.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/geckoTerminalClient.ts#L450-L530) & `L1126, L1267` | Browser client wrapper (`geckoFetchJson`, `fetchGeckoRealInflowLeaderboardLive`, `fetchPoolTapeAndWashAnalysisLive`) | Home & `/check` loads | `inFlightRequests` single-flight Map + `45s` `responseCache` + `2,200ms` direct queue (`scheduleGeckoDirectFetch`) | **`ISS-02`:** `L1126-1128` and `L1267-1272` check `Date.now() < geckoCooldownUntil` **before** calling `/api/edge/market/*`, aborting client requests even when the Worker's keyless on-chain backups can serve fresh data! And `L492` falls back to browser-direct `api.geckoterminal.com` when Edge fails. |
| 8 | [AmmCoinDepthPanel.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/AmmCoinDepthPanel.tsx#L134-L150) & `L305-310` | `loadOhlcv()` & `fetchTape()` | Every `/check` coin load & timeframe tab click | **NONE** — raw `fetch('https://api.geckoterminal.com/api/v2/...')`! | **`ISS-02`:** Completely bypasses `scheduleGeckoDirectFetch` and single-flight cache whenever Edge returns `5xx` or throws, hammering GeckoTerminal directly from the user's browser IP! |

### 14.2 Per-Metric 4-Tier Provider Coverage & Equivalence Proof

The table below proves **why** the 4 tiers in [HANDOFF.md](file:///c:/Users/tgbak/lofi%20hackathon/HANDOFF.md) are **not** drop-in equivalents for every metric, and specifies the exact provenance-honest contract Helium must enforce (`HEL-01`, `HEL-02`):

| Requested Metric | Primary: GeckoTerminal v2 | Tier 1: Native 5-DEX Directory (`nativeAmmDirectory.ts`) | Tier 2: DeepBook v3 Public Indexer | Tier 3: Aliased Sui GraphQL Swaps (`onchainPoolSwaps.ts`) | Tier 4: DexScreener / DefiLlama / Hyperliquid / Gate.io | Required Provenance Contract (`HEL-01` / `HEL-02`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Trending Pools (Pool-Level TVL & 24h Vol)** | Exact pool TVL, 24h vol, 24h `%`, buy/sell txns | **Partial / Non-Equivalent:** Currently aggregates **token-wide** multi-DEX TVL/vol into 1 pool row (`ISS-04`), lacks 24h `%` on Cetus/Bluefin/Turbos (`0%`), `txns = 0`. | CLOB pairs only (`~15–25` pairs), no AMM pools. | Event stream only (no TVL). | **DexScreener** provides **exact pool-level** TVL, 24h vol, 24h `%`, `buys/sells`, `pairCreatedAt` (`300 req/min`)! | Promote **DexScreener (guarded by `evaluatePoolIntegrity`)** for exact pool-level stats; when `nativeAmmDirectory` is used, keep per-pool TVL/vol (do not sum across DEXs into `topPoolAddress`) and emit `null` (never `0`) for unknown `priceChange24hPct` & `txns24h`. |
| **New Launches (`new_pools` + Age)** | Exact `pool_created_at` chronological feed | **Unsupported (`null` timestamp):** Returning top-volume tokens (`SUI`, `USDC`, `WAL`) as "New Launches" is **false (`ISS-04`)**! | Unsupported. | Can verify `CreatePool` event age per pool, not global feed. | DexScreener `/token-profiles/latest/v1` + Sui pair filter (`pairCreatedAt`) or recent `CreatePool` events. | **Never** serve `nativeAmmDirectory` top-TVL tokens on `feed=new_pools`! Filter strictly to `poolCreatedAt !== null && age <= 7d`; if unavailable, return `{ status: 'UNAVAILABLE_NEW_POOLS_FEED' }` or `<15m` cached launches labeled `STALE_CACHE`. |
| **Signed Net Inflow & Wash-Trade Wallet Sample** | Last 300 pool swaps with `tx_from_address` & USD volume | **Unsupported** (no trade tape). | **Non-Equivalent:** `/summary` gives unsigned 24h CLOB volume (`0` wallet addresses, `buy == sell == vol/2`, wrong pool venue!). | **Exact On-Chain Equivalence** for Cetus, Bluefin, Turbos, Momentum, DeepBook (`sender`, `isBuy`, exact raw amounts) **once `CoinMetadata` decimals are resolved for all coinTypes (`ISS-03`)**! Unsupported DEX structs (Aftermath/FlowX v3/Kriya) cannot be parsed yet. | **Unsupported** (DexScreener gives 24h buy/sell counts, **no** wallet addresses for Rule 6 wash detection; CEX tapes are off-chain). | Tier 1 = GeckoTerminal `/trades`; Tier 2 = **Sui GraphQL `onchainPoolSwaps` with dynamic `CoinMetadata` lookup + pool-object coinType extraction** (`>19` tokens fixed!). Remove DeepBook CLOB impersonation of AMM pools. If DEX event struct is unsupported, return `UNSUPPORTED_DEX_TAPE` (**never** `QUIET_ZERO_TRADES`!). |
| **Pool OHLCV Candles (`15m`/`1h`/`1d`)** | Exact pool OHLCV + pool volume bars | Unsupported. | **Exact** for DeepBook CLOB pools only (`/ohclv/{pool}`). | **Exact recent candles** aggregated from on-chain pool `SwapEvent`s (covers recent 50–150 swaps; sparse on high-frequency pools over `1d`). | **Non-Equivalent (`ISS-04`):** DefiLlama `/chart` is token-level close-only (`vol = 0`); Hyperliquid/Gate.io are **off-chain CEX perp/spot `USDT` markets**! | Cache pool OHLCV strictly separate from CEX reference charts! Tier 1 = GeckoTerminal; Tier 2 = DeepBook `/ohclv` (DeepBook pools only) or Sui GraphQL `buildOhlcvFromSwaps`; Tier 3 = DefiLlama/CEX **only** if response sets `candleScope: 'TOKEN_REFERENCE_PRICE' \| 'CEX_REFERENCE_MARKET'` and UI displays prominent **"Reference Token Chart (Off-Pool)"** banner with volume hidden on DefiLlama charts. |
| **Live Swap Trade Tape (`AmmCoinDepthPanel`)** | Last 300 pool swaps | Unsupported. | Exact `/trades/{pool}` for DeepBook pools. | **Exact** on-chain `SwapEvent` tape via Sui GraphQL (with dynamic `CoinMetadata` resolution). | Unsupported. | Remove all browser-direct GeckoTerminal fetches (`AmmCoinDepthPanel.tsx`); route exclusively through `/api/edge/market/pool-trades` → Sui GraphQL `fetchOnChainPoolSwaps` with dynamic decimals. |

### 14.3 Corrected Edge Caching, Coalescing & Stale-Failover Policy (`HEL-01`)

1. **Fix `cachedCoalescedUpstreamJson` Stale-vs-Failover Contract (`index.ts:436-578`):**
   - Pass `{ preferFreshBackupOverStale: true, maxStaleFallbackSec: 900 }` on `/api/edge/market/gecko-screener`, `pool-ohlcv`, `pool-trades`, and `gecko-inflow`.
   - When GeckoTerminal returns `429`/`5xx` or `geckoBreaker` is open: **do NOT immediately return `<24h` stale KV as HTTP `200`!** Instead, return `{ ok: false, status: 429, staleCandidate }` (or `X-Glacier-Needs-Backup: 1`) so the route executes its **live** on-chain / DexScreener backup first.
   - **Only if all live equivalent backups also fail** may the Worker serve `staleCandidate`—and strictly capped to `<= 15 minutes` (`900s`, never `24h`!), carrying explicit JSON metadata `{ isStale: true, staleAgeSec, provenance: 'GECKO_STALE_CACHE' }` so the UI renders a visible `Cached Xm ago` pill.
2. **Eliminate Browser-Direct GeckoTerminal Calls & Client Pre-Edge Cooldown Blocks (`HEL-02`):**
   - Remove raw `api.geckoterminal.com` fallback fetches from `AmmCoinDepthPanel.tsx:134-150` and `L305-310` (and gate `geckoTerminalClient.ts:492` so browser-direct calls run **only** in local unit tests / serverless-less dev when `/api/edge/*` returns `404`).
   - Remove the pre-edge `Date.now() < geckoCooldownUntil` early-abort in `geckoTerminalClient.ts:1126` and `L1267` so the Worker's live backups always answer.
3. **Two-Tier Edge Cache (`caches.default` + `GLACIER_KV`) + Single-Flight `inflow-batch` Coalescing (`HEL-01`, `HEL-07`):**
   - Check Cloudflare datacenter `caches.default` (`TTL 45–180s`, zero KV write quota cost!) before `GLACIER_KV`, and coalesce concurrent `inflow-batch` pool lookups via an isolate `inFlightPoolInflows: Map<string, Promise<PoolInflowEntry>>`.

### 14.4 Mandatory 10-Case Provider Failure & Recovery Matrix (`HEL-01`, `HEL-02`, `HEL-10`)

| # | Simulated Failure Mode | Required Deterministic Glacier Behaviour |
| :--- | :--- | :--- |
| 1 | **GeckoTerminal HTTP `429` (with `<24h` stale KV entry present!)** | Worker **skips** stale `HTTP 200` short-circuit, executes live equivalent backup (`DexScreener` + `PoolIntegrityGuard` for screener; `Sui GraphQL` + `CoinMetadata` for trades/inflows), returns HTTP `200` with accurate `source` and `rateLimited: false`. |
| 2 | **GeckoTerminal HTTP `500` / `502`** | `geckoBreaker` increments failure count; route fails over immediately to live Tier 1/2/3 equivalent backup without browser-direct retry. |
| 3 | **GeckoTerminal `8,000ms` Upstream Timeout** | `AbortSignal.timeout(6500)` aborts cleanly, triggers live backup tier within total `<9s` budget. |
| 4 | **Malformed / Empty JSON Payload (`data: null` or truncated JSON)** | Schema validator rejects payload (`!Array.isArray(json?.data)`), does **not** poison KV cache, fails over to next tier. |
| 5 | **Stale Data (`primary + all live backups down`, `8m`-old KV snapshot exists vs `3h`-old KV snapshot)** | `8m` snapshot served with `{ isStale: true, staleAgeSec: 480 }` + UI `Stale (8m ago)` badge; `3h` (`>15m`) snapshot **rejected** in favor of honest `UNAVAILABLE` state. |
| 6 | **Partial Token / Unseeded Meme Coin (`>19` tokens, e.g. `BLUB` / `AAA` / new launch pool)** | `onchainPoolSwaps.ts` inspects pool object Move type args + queries Sui GraphQL `coinMetadata(coinType)` dynamically, decodes exact decimals, and returns real on-chain net inflow & wash metrics (zero `RATE_LIMITED` collapse). |
| 7 | **Unsupported DEX Swap Event Struct (e.g., Aftermath AMM or FlowX v3 pool during Gecko `429`)** | Returns `dataStatus: 'UNSUPPORTED_DEX_TAPE'` (*"Trade tape unavailable during primary cooldown for this DEX"*), **never** `QUIET_ZERO_TRADES` (*"0 executed trades"*). |
| 8 | **Missing Liquidity / Missing `pool_created_at` on `new_pools` Backup** | Pools without verified `poolCreatedAt <= 7d` are excluded from `New Launches`; missing 24h `%` renders `—` (`null`), never `0.00%`. |
| 9 | **Conflicting Prices Across Providers (`>3x` pool tick outlier vs DefiLlama `confidence >= 0.9` price)** | `evaluatePoolIntegrity` Rule 5 excludes outlier pool across **both** GeckoTerminal and DexScreener paths. |
| 10 | **Simultaneous Primary + Backup Outage** | Returns explicit structured `{ ok: false, errorCode: 'UPSTREAM_UNAVAILABLE', retryAfterSec: 30 }`; UI shows calm retry state with zero fabricated `$0` / `0` trades numbers. |

---

## 15. Concurrency and scalability

### 15.1 1,000-Simultaneous-User Fan-Out & Bottleneck Analysis

Simulating **1,000 simultaneous active users** (`600` landing on Home `/`, `250` running `/check?coin=...`, `120` viewing `/markets`, `30` inspecting `/ops`) exposes five concrete architectural bottlenecks:

| Bottleneck | Exact Code Location | Observed Math at 1,000 Simultaneous Users | Consequence Today | Surgical Fix (`HEL-04`, `HEL-07`) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Shared-NAT Per-IP Rate Limiter (`120 req/60s`)** | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L154) & `L1143-1180` | `1` user cold-loading Home + `/check` emits **`14–18` `/api/edge/*` calls** (`2` screener + `4..8` chunked `inflow-batch` + `4..6` `sui-graphql` + `pool-ohlcv` + `pool-trades`). Just **`8–10` judges/attendees on the same conference/office NAT IP** breach `120 req/60s` and receive HTTP `429` from Glacier's own Worker! | Immediate self-inflicted `429` errors on shared Wi-Fi even when caches are warm. | Tier the Worker IP limiter by route cost: **`360 req/60s`** for cached GET/batch market reads (`/api/edge/market/*`, `/api/edge/intel/perps`), **`90 req/60s`** for `/api/edge/sui-graphql`, and **`15 req/60s`** for `/api/edge/ai/*` & `/api/edge/walrus/upload` + consolidate client `inflow-batch` chunk size from `8` → `20` pools (`1–2` POSTs instead of `5–8`). |
| **2. Uncoalesced `inflow-batch` Misses** | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L2595-L2790) | Unlike `cachedCoalescedUpstreamJson` GET routes (`inflightUpstream` Map), `POST /api/edge/market/inflow-batch` has **no per-pool single-flight Map**. `200` cold users requesting the same `16` trending pools simultaneously trigger `200` duplicate GraphQL/Gecko batch fetches in the same isolate! | Upstream `429` + Sui GraphQL `RESOURCE_EXHAUSTED` stampede on cache expiry every `180s`. | Add `inflightPoolInflow = new Map<string, Promise<PoolInflowResult>>()` per normalized `poolAddress` inside `inflow-batch`. `200` concurrent requests for `pool X` collapse into **`1`** upstream fetch. |
| **3. 12 Sequential GraphQL POSTs in `directPoolInspector.ts`** | [directPoolInspector.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/directPoolInspector.ts#L101-L131) | Every `/check` scan fires `6 DEXs × 2 type orders (Coin,SUI & SUI,Coin) = 12` separate POSTs to `/api/edge/sui-graphql` (`250 users × 12 = 3,000` GraphQL POSTs!). | Burns 12 IP rate-limit slots per `/check` and adds `1.5–3.0s` serial RTT latency. | Batch into **`2` aliased GraphQL POSTs** (`<=7` aliases per query covering Cetus, Bluefin, Turbos 3-arg/prefix, Momentum `mmt_v3`, Aftermath, FlowX, Suiswap), cutting GraphQL HTTP requests by **`83%`**. |
| **4. Hidden-Tab Unpaused Interval Polling** | [DeepBookModule.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/deepbook/DeepBookModule.tsx#L921) (`12s`), [LiquidationIntelPanel.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/markets/LiquidationIntelPanel.tsx#L419) (`30s` × 8 reqs) | `120` open `/markets` tabs emit `600` DeepBook + `1,920` Margin/Perps/Suilend requests **every minute forever**, even while minimized or in background tabs. | Continuous background quota drain and laptop battery/CPU churn. | Gate all `setInterval` pollers on `document.visibilityState === 'visible'` and re-fetch once on `visibilitychange` when returning after `>15s`. |
| **5. Free-Tier Cloudflare KV Write Ceiling (`1,000` PUTs/day)** | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L465) & `L2656, L2780` | `inflow-batch` executes `env.GLACIER_KV.put(...)` once **per pool** (`16` PUTs per cold Home load + `96` Cron runs × `10` keys = `960+` KV PUTs/day from Cron alone!). On Cloudflare Free plan (`1,000` KV writes/day), `KV.put` silently fails after midday UTC, turning every subsequent request into an uncached cold hit! | Complete loss of persistent caching mid-day on free tier. | Layer **Cloudflare Edge Cache API (`caches.default`)** (unlimited `\$0` reads/writes per PoP!) as L1 cache (`TTL 60–180s`) in front of `GLACIER_KV`, and throttle `GLACIER_KV.put` to write only when prior KV snapshot is missing or `>10m` old. |

### 15.2 Controlled Local Stress-Test Plan (`HEL-07` / `HEL-10`)

> **Safety Rule:** Never flood live `graphql.mainnet.sui.io`, `api.geckoterminal.com`, or `loficitadel.tgbakash64.workers.dev` with synthetic 1,000-user load.

Helium will create a deterministic local stress harness (`scripts/verify-edge-concurrency.mjs`) targeting the Worker handler in-memory (with mocked upstream latency `120ms` and injected `429` bursts):
1. **Scenario A — `200` Simultaneous Cold Home Sessions (`inflow-batch` Stampede Test):** Fire `200` concurrent `POST /api/edge/market/inflow-batch` requests for the same `16` pool addresses. **Pass Criterion:** Upstream mock is invoked **`<= 1` time per unique pool** (`100%` single-flight coalescing), `0` unhandled rejections, p95 response `< 450ms`.
2. **Scenario B — `25` Concurrent Users Behind `1` Shared Conference NAT IP:** Replay a realistic 15-request session (`Home` → `/check` → `/markets`) × `25` users (`375` requests in `30s` from `CF-Connecting-IP: 203.0.113.10`). **Pass Criterion:** `0` false `429` responses on cached market reads; abusive burst (`>100` uncached `/api/edge/sui-graphql` POSTs from 1 IP in `10s`) still cleanly receives `429` with `Retry-After`.
3. **Scenario C — GeckoTerminal Hard `429` + `<24h` Stale KV Present Under `100` Concurrent Readers:** Pre-populate KV with a `2-hour-old` stale entry, force upstream Gecko `429`, fire `100` concurrent `/api/edge/market/gecko-screener` and `/api/edge/market/gecko-inflow` requests. **Pass Criterion:** Worker fails over to live mocked DexScreener / Sui GraphQL `CoinMetadata` path (`1` coalesced backup call), returning fresh data (`isStale: false`, `rateLimited: false`).

---

## 16. Security audit

| Security Domain | Current Verified Posture | Confirmed Gaps / Findings | Required Action (`HEL-07`, `HEL-08`) |
| :--- | :--- | :--- | :--- |
| **16.1 Secrets & Client Bundle Hygiene** | `scripts/secret-scan.mjs` → `0` tracked secrets (`.env` gitignored; never read); `verify-zero-rule-leak.mjs` + `webcrack@2.16.0` verify `0` leaked private keys or Worker secrets in `apps/web/dist`. | Clean. Keep running `secret-scan.mjs` and `verify-zero-rule-leak.mjs` before every release. | Preserve existing pre-release scans in `HEL-10`. |
| **16.2 Zero-Custody Wallet & Signing Boundary** | `@mysten/dapp-kit` only requests signatures on explicit user click (`IncineratorPanel`, `WellspringModule`); `0` seed phrases/private keys handled; `0%` protocol fee on Rent Reclaim & DEX deep-links. | **`ISS-09`:** `WellspringModule.tsx:218` `Estimate Cert` button calls `recordDonation()` + `pinArtifact()` *without* an executed wallet transaction, creating local/Walrus donation receipts with no on-chain tx! | Separate dry-run preview from `recordDonation`; require a verified Mainnet `txDigest` (`status === 'SUCCESS'`) before writing receipts (`HEL-08`). |
| **16.3 Input Validation, SSRF & GraphQL Edge Proxy** | `urlAuditServer.ts` blocks loopback, RFC1918, link-local (`169.254.169.254`), IPv6 ULA/mapped IPv4, and DNS-rebinding targets. `/api/edge/sui-graphql` (`index.ts:1548-1595`) enforces `POST`, `<= 12,288` bytes (`413`), and rejects `mutation` (`403`). | **`ISS-11`:** `/api/edge/sui-graphql` does **not** cap GraphQL **alias count** or **selection depth**. An attacker can send a `4 KB` query containing `120` aliased `objects(first:50)` blocks (`q1: objects... q120: objects...`), exhausting the Worker's upstream `graphql.mainnet.sui.io` quota for all users. Also regex `mutation` check should strip GraphQL `# comments` first so `# mutation` in a comment never false-blocks and block-string obfuscation cannot slip through. | Add lightweight lexer check in `/api/edge/sui-graphql`: strip `#` line comments & quoted strings, reject `mutation`/`subscription`, enforce **`<= 15` top-level/nested field aliases** (`:`) and **brace nesting depth `<= 10`** (`400 Bad Request`) (`HEL-07`). |
| **16.4 Worker Security Headers & Error Sanitization** | Worker sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `CORS` origin checks, and structured JSON errors without stack traces. | Verify `X-Frame-Options: DENY` / `frame-ancestors 'none'` and ensure upstream fetch errors never echo internal upstream URLs with query tokens if optional future API keys are ever bound. | Keep strict error-message sanitization in `index.ts` (`HEL-07`). |
| **16.5 Dependencies & Lockfile Supply Chain** | `npm audit --omit=dev --audit-level=high` → **`0` vulnerabilities**. | **`ISS-13`:** `wrangler` is not pinned in `apps/web/package.json` (`npx wrangler` pulls ambient/latest CLI at deploy time, risking build drift or supply-chain churn). | Pin `wrangler` in `apps/web/package.json` `devDependencies` (matching tested v3/v4 version in local npm cache without breaking existing scripts) or document exact version gate (`HEL-08`). |
| **16.6 Track A / Track B / Experimental / Testnet Boundaries** | Track A is zero-custody Mainnet. Track B (`move/glacier_guard`) is marked `DEFERRED_AUDIT_MULTISIG`. `move/experimental/*` (`glacier_margin_guard`, `glacier_Proof_badge`, `lofi_wellspring`) are `QUARANTINED_PROTOTYPE`. Enclave scorer is `ENCLAVE_READY_NOT_DEPLOYED`. PTB red-team suite is `SIMULATED_RED_TEAM`. Walrus receipts explicitly state **Walrus Testnet** (`walrus-testnet.walrus.space`). | **All boundaries confirmed intact.** | **Hard Constraint:** Helium must **not** deploy, expand, or advertise Track B, experimental Move packages, or Enclave TEE as live Mainnet services. |

---

## 17. Module-by-module audit

Every major Glacier user-facing and backend module required by Prompt Section 10 (`10.1`–`10.15`) was inspected directly in source code:

| § | Module | Key Files Inspected | Verified Working Capabilities | Defects / Limitations Identified | Fix Task |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **17.1** | **Overview & Market Discovery (`/`)** | `GlacierHomeOverview.tsx`, `geckoTerminalClient.ts`, `worker/index.ts`, `nativeAmmDirectory.ts` | 4 Top-5 domain cards (`Trending`, `Top Net Inflow`, `New Launches`, `DeepBook Pairs`), Rules 1–7 active on Gecko path, clickable row navigation to `/check`. | Stale `<24h` KV `HTTP 200` blocks failover (`ISS-01`); client `geckoCooldownUntil` aborts pre-Worker (`ISS-02`); unparsed DEX events marked `QUIET_ZERO_TRADES` & global `rateLimited: true` leak (`ISS-03`); `nativeAmmDirectory` mixes token-wide TVL into pool row & leaks mature coins into `new_pools` (`ISS-04`). | `HEL-01`, `HEL-02` |
| **17.2** | **Token & Pool Check (`/check`)** | `UniversalCheckBar.tsx`, `VerdictSummaryCard.tsx`, `AmmCoinDepthPanel.tsx`, `deepCoinSecurity.ts`, `directPoolInspector.ts`, `dexScreenerClient.ts` | Cap ownership (`TreasuryCap`, `UpgradeCap`, `DenyCap`, 3-hop `ProtectedTreasury`), Move bytecode disassembly risk scan, package upgrade history, round-trip quote check. | `dexScreenerClient.ts` bypasses `poolIntegrityGuard` (`ISS-05`); `AmmCoinDepthPanel` makes unpaced browser-direct Gecko calls & shows unlabeled CEX/DefiLlama backup candles (`ISS-02`, `ISS-04`); `directPoolInspector` misses Turbos 3-arg, Bluefin `position_index`, Momentum, and marks `PAUSED` pools `REAL_DEPTH` (`ISS-07`); Rule 8 & Rule 9 false-positive `AVOID` escalations (`ISS-06`, `ISS-08`). | `HEL-02`, `HEL-03`, `HEL-04`, `HEL-05`, `HEL-06` |
| **17.3** | **Markets, DeepBook v3 & Liquidation Intel (`/markets`)** | `DeepBookModule.tsx`, `LiquidationIntelPanel.tsx`, `deepbookIndexerV2.ts`, `worker/index.ts` (`/intel/perps`) | Real DeepBook v3 L2 orderbook, mid-price, spread, execution impact simulator, Pyth oracle cross-check, `88` live Aftermath Perps markets, DeepBook Margin liquidation proximity radar, Suilend stats. | Unpaused `12s` and `30s` polling in hidden background tabs (`ISS-10`). Empty DeepBook orderbooks should explicitly surface `Zero-liquidity` / `Inactive` lifecycle badge (`HEL-04`). | `HEL-04`, `HEL-07` |
| **17.4** | **Yield & LP Opportunities (`/markets`)** | `YieldAndLpPanel.tsx`, `multiDexYieldClient.ts`, `poolIntegrityGuard.ts` | Aggregates live pools from Cetus, Bluefin, Turbos, Momentum, Aftermath; applies Rule 7 (`PHANTOM_APR_OUTLIER` `5,000%` cap & `<\$10k` filter) + Rules 1–4. | Still surfaces **Turbos Finance** pools as active LP yield opportunities despite late Dec-2026 platform wind-down (`Deprecated`, exit-only until Feb 26, 2027 — `ISS-07`). | `HEL-04` |
| **17.5** | **Bubble Map & Holder Distribution (`/check`)** | `HolderBubbleClusterCanvas.tsx`, `HolderDistributionBar.tsx`, `holderAndLpForensics.ts` | Interactive HTML5 Canvas pan/zoom/reset, `Coin<T>` pagination (`<=250` objects), exact `totalSupply` fetch via `suix_getTotalSupply`. | Undirected `balanceChanges` brands pools/MMs/counterparties as `deployerCoFunded` (`ISS-06`); `HolderDistributionBar` plots `shareOfSamplePct` (`100%`) instead of `shareOfTotalSupplyPct` and includes `isPool` in insiders (`ISS-06`); `PARTIAL SAMPLE` hidden for `80%–99.9%` coverage & `sample_only` unknown supply, and 0-balance deployer drops link edges (`ISS-08`); `Number(exactTotalSupplyRaw)` `>2^{53}-1` precision loss (`ISS-06`). | `HEL-05` |
| **17.6** | **Wallet Mirror (`/check`)** | `WalletMirrorCard.tsx`, `walletMirrorClassifier.ts`, `walletObjectStreamer.ts` | Zero default wallet on load, hides `$0` spam dust by default, classifies 30-tx history into clear behavioral profiles (`Institutional / Whale`, `Active DeFi Trader`, etc.). | Holdings USD valuation calls `fetchDexScreenerBatchLive` which lacks `poolIntegrityGuard` (`ISS-05` — spoofed pool can inflate wallet USD value!). Fixed automatically once `HEL-03` guards `fetchDexScreenerBatchLive`. | `HEL-03` |
| **17.7** | **CDES & Entity Attribution** | `holderAndLpForensics.ts`, `entityRegistry.ts`, `walletMirrorClassifier.ts` | `entityRegistry.ts` has 15 canonical Sui packages/treasuries; `walletMirrorClassifier` profiles single wallets. | `entityRegistry.ts` is **completely unwired in production**; binary `deployerCoFunded` violates multi-tier attribution standards (`ISS-06`). Replaced by 8-label CDES attribution + explainability in `HEL-05`. | `HEL-05` |
| **17.8** | **Token Flow Replay** | `txForensics.ts` (single-tx delta), `holderAndLpForensics.ts` | Single-transaction asset delta table (`balanceChanges` + object changes) works for any 44-char tx digest. | **Genuine Missing Capability:** No multi-transaction chronological token flow replay exists today (`§10`). Must not be advertised as complete; bounded 1-wallet chronological coin-flow timeline (`<=25` txs) scoped as optional `P2` stretch (`HEL-OPT-11`) only after `P0`/`P1` pass. | Honest Scope / `HEL-OPT-11` |
| **17.9** | **Pre-Sign Firewall & PTB Analysis (`/check` → `Pre-Sign`)** | `PreSignFirewallPanel.tsx`, `presignFirewall.ts`, `txForensics.ts`, `intentVerifier.ts`, `urlAuditServer.ts` | Base64 PTB validator `dryRunTransactionBlock`, command-level risk breakdown (`Upgrade`, `TransferObjects`, coin drain), tx-digest forensics, anti-SSRF URL phishing scanner. | `txForensics.ts:44-48` (`inferDecimals`) hardcodes `6` for `USDC/USDT/DEEP` and defaults **every other Sui coin to `9` decimals** (`ISS-11` — wrong human amounts on `BLUB` `2`, `FUD` `5`, `NS` `6`!). | `HEL-08` |
| **17.10** | **Storage Rent Reclaim (`/check` → `Rent Refund`)** | `IncineratorPanel.tsx`, `incineratorPtb.ts`, `suiIncinerator.ts` | Zero-balance `Coin<T>` destroy, empty `Kiosk` close, optional spam-coin burn, `99.99%` protocol rebate match (`Proof #1` verified `+887,901 MIST`), `0%` fee, `360`-command chunking. | Empty Kiosk gross estimate uses `100%` instead of `99.99%` (`refundMist9999`), and multi-batch wallets (`chunks.length > 1`) skip `dryRunIncineratorWithIsolation` so 1 frozen coin aborts the whole batch preview (`ISS-12`). | `HEL-08` |
| **17.11** | **AI Squad & Edge AI (`/check` + Copilot)** | `AiInterrogationCard.tsx`, `CopilotDock.tsx`, `aiOrchestratorEdge.ts`, `agentExecutionGraph.ts` | 4-specialist Workers AI Llama-3.3-70B SSE stream + deterministic `independentVerifier` cross-check catching LLM hallucinations. | `aiOrchestratorEdge.ts` misses 3-hop `ProtectedTreasury` (`$DEEP` false `PRIVILEGED_CAUTION` — `ISS-08`), reads unguarded DexScreener liquidity (`ISS-05`), and `agentExecutionGraph.ts` downgrades `DenyCap` freeze risk to `CAUTION` (`ISS-08`). | `HEL-03`, `HEL-06` |
| **17.12** | **Walrus Receipts (`/check` + `/ops`)** | `WalrusArchiveModule.tsx`, `packages/walrus-sdk`, `worker/index.ts` (`/api/edge/walrus/*`) | Canonical JSON SHA-256 hashing, live Walrus Testnet upload/read (`Proof blob l0G5MNFQ...` verified live), ML-DSA-65 client receipt signature, honest **Walrus Testnet** network label. | Working as documented. Ensure `WellspringModule` does not pin unexecuted `Estimate Cert` previews (`ISS-09` / `HEL-08`). | `HEL-08` |
| **17.13** | **Charity / Wellspring Treasury (`/ops`)** | `WellspringModule.tsx`, `waterDonationLive.ts` | Queries live Mainnet treasury `0x7a098f88...` and recent incoming tx digests; builds zero-custody donation PTB. | Queries **only 3 hardcoded coins** (`SUI`, `LOFI`, `USDC`), missing `wWAL` & arbitrary assets; values historical txs at current spot USD without labeling `spotUsdEstimate`; `Estimate Cert` records unexecuted donations (`ISS-09`). | `HEL-08` |
| **17.14** | **Share Cards (`/check`)** | `shareCardPng.ts`, `VerdictSummaryCard.tsx`, `UniversalCheckBar.tsx` | Client-side Canvas PNG generator exports verdict, price, liquidity, Rule 8/9 pills, and timestamp cleanly. | Inherits upstream verdict/liquidity inputs—once `HEL-03`..`HEL-06` fix `dexScreenerClient`, Rule 8, Rule 9, and lifecycle badges, `shareCardPng.ts` must include any `Paused` / `Deprecated` / `Quote-Only` qualifier so exported PNGs never overstate safety. | `HEL-06` |
| **17.15** | **Ops Console & Status Reporting (`/ops`)** | `OpsConsoleModule.tsx`, `worker/index.ts` (`/api/edge/health`) | Displays live Worker health, `buildVersion`, KV/AI binding status, `ENCLAVE_READY_NOT_DEPLOYED`, `DEFERRED_AUDIT_MULTISIG` (Track B), `SIMULATED_RED_TEAM`. | Honest boundary reporting is strong. Add provider circuit-breaker & cache-tier telemetry (`geckoBreakerOpen`, `cacheLayer`) to `/api/edge/health` for instant judge/operator verification (`HEL-01`). | `HEL-01` |

---

## 18. Prioritised issue register

Every issue below uses the **exact 17 required fields** from Prompt Section 15, ranked strictly by user-facing correctness and submission risk (`P0` → `P1` → `P2`).

### `ISS-01` — Stale `<24h` KV `HTTP 200` Short-Circuit Blocks 4-Tier Provider Failover Across 4 Worker Market Routes
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-01` |
| **Title** | `cachedCoalescedUpstreamJson` returns `<24h` stale KV entries as `HTTP 200`, preventing live Tier 1–4 backup execution on GeckoTerminal `429`/`5xx` |
| **Category** | Provider |
| **Status** | Confirmed |
| **Evidence** | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L488-L496) & `L565-573` return `new Response(staleEntry.body, { status: 200, headers: { 'X-Glacier-Stale': '1' } })` when `age < 86400`; callers at `L3123` (`pool-ohlcv`), `L3205` (`pool-trades`), `L3274` (`gecko-screener`), and `L3368, L3406` (`gecko-inflow`) only execute backups inside `if (!res.ok)`. |
| **Current behaviour** | Whenever a pool or screener feed was cached anywhere within the last 24 hours and GeckoTerminal hits `429` or `geckoBreaker` opens, the Worker returns hours-old stale prices/liquidity/trades with `HTTP 200` and **never invokes** its live native AMM, DexScreener, DeepBook, or Sui GraphQL backups. |
| **Root cause** | Stale-if-error emergency caching (`<24h`) was placed inside the low-level fetch wrapper returning `status: 200` before route-level live backup tiers check `!res.ok`. |
| **User impact** | Users see up to 24-hour-old prices, TVL, candles, and trade tapes labeled as live data during GeckoTerminal rate limits, or hit cascading stale/rate-limit states. |
| **Severity** | Critical |
| **Priority** | `P0` |
| **Proposed correction** | Add `bypassStaleOnError?: boolean` (or inspect `res.headers.get('X-Glacier-Stale') === '1'`) on all routes with live backups so live equivalent backup tiers execute **first**; only fall back to stale KV if **all** live backups fail, cap stale fallback age to `<= 900s` (`15m`), and attach `{ isStale: true, staleAgeSec }` metadata. |
| **Files affected** | `apps/web/worker/index.ts` |
| **Dependencies** | None (foundational Worker fix — must execute first). |
| **Risks** | If backup tiers are slow or broken (`ISS-03`, `ISS-04`), bypassing stale cache immediately exposes backup bugs—therefore `ISS-01`, `ISS-03`, and `ISS-04` must ship together in `HEL-01`. |
| **Verification** | Unit/integration test seeding KV with a `2h`-old entry + mocked Gecko `429` proves live backup executes (`isStale: false`), and when both Gecko + backup `500`, `10m`-old stale entry returns with `isStale: true` while `2h`-old entry returns honest `UPSTREAM_UNAVAILABLE`. |
| **Acceptance criteria** | `0` routes skip live backups due to `X-Glacier-Stale: 1`; no stale payload older than `15m` is ever served; every served stale payload carries `isStale: true` and `staleAgeSec`. |
| **Helium task** | `HEL-01` |

### `ISS-02` — Unpaced Browser-Direct GeckoTerminal Calls & Pre-Edge Client Cooldown Short-Circuit
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-02` |
| **Title** | Browser bypasses Edge pacing via raw `api.geckoterminal.com` calls in `AmmCoinDepthPanel.tsx` and aborts pre-Worker in `geckoTerminalClient.ts` |
| **Category** | Provider |
| **Status** | Confirmed |
| **Evidence** | [AmmCoinDepthPanel.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/AmmCoinDepthPanel.tsx#L134-L150) (`loadOhlcv`) & `L305-310` (`fetchTape`) call `fetch('https://api.geckoterminal.com/api/v2/...')` directly; [geckoTerminalClient.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/geckoTerminalClient.ts#L1126-L1128) & `L1267-1272` abort when `Date.now() < geckoCooldownUntil` **before** calling `/api/edge/market/*`. |
| **Current behaviour** | Any Edge `5xx`/timeout causes the browser to fire unpaced direct requests to GeckoTerminal (burning the user/NAT IP's `30/min` quota), and once `geckoCooldownUntil` trips on the client, subsequent inflow/wash calls abort locally without asking the Worker's keyless Sui GraphQL backups. |
| **Root cause** | Legacy client-direct fallback fetches remained in `AmmCoinDepthPanel.tsx` and pre-edge cooldown guards were placed ahead of Worker proxy calls in `geckoTerminalClient.ts`. |
| **User impact** | Repeated `429` rate-limit errors in the browser console and missing inflow/chart/tape data on `/check` and Home. |
| **Severity** | Critical |
| **Priority** | `P0` |
| **Proposed correction** | Delete raw `api.geckoterminal.com` fetches from `AmmCoinDepthPanel.tsx`; route exclusively via `/api/edge/market/pool-ohlcv` and `/api/edge/market/pool-trades`; in `geckoTerminalClient.ts`, always call `/api/edge/market/*` even if `geckoCooldownUntil` is set, applying `geckoCooldownUntil` strictly to the dev-only direct fallback when `/api/edge/*` returns `404`. |
| **Files affected** | `apps/web/src/modules/shield/AmmCoinDepthPanel.tsx`, `apps/web/src/lib/geckoTerminalClient.ts` |
| **Dependencies** | `HEL-01` (Worker market backups reliable). |
| **Risks** | Local `vite` dev without `wrangler dev` (`404` on `/api/edge/*`) still needs `geckoTerminalClient`'s paced `scheduleGeckoDirectFetch` fallback—preserve direct fallback **only** on HTTP `404` from `/api/edge/*`. |
| **Verification** | Grep `api.geckoterminal.com` across `apps/web/src` confirms `0` occurrences outside `geckoTerminalClient.ts` `404`-dev fallback; simulated Edge `429` test confirms `0` browser-direct Gecko requests. |
| **Acceptance criteria** | Production browser sessions emit **`0`** direct requests to `api.geckoterminal.com`; `/api/edge/market/*` is always queried even during Gecko cooldown. |
| **Helium task** | `HEL-02` |

### `ISS-03` — On-Chain Swap Fallback Fails for All Unseeded Tokens (`>19` Coins), Emits False `QUIET_ZERO_TRADES`, and Leaks Global `rateLimited: true`
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-03` |
| **Title** | Missing dynamic `CoinMetadata` resolution in `gecko-inflow`/`pool-trades`, false `QUIET_ZERO_TRADES` on unparsed DEX events, and sticky `rateLimited: true` in `inflow-batch` |
| **Category** | Provider / Data |
| **Status** | Confirmed |
| **Evidence** | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L3422) (`gecko-inflow`) & `L3214` (`pool-trades`) call `fetchOnChainPoolSwaps` without `rawCoinTypesHint`; [onchainPoolSwaps.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/onchainPoolSwaps.ts#L454-L461) only queries `coinMetadata` if `rawCoinTypesHint` is supplied, returning `dec = null` → `0` swaps for any token outside the 19 hardcoded tokens; `index.ts:2769` stamps `0` swaps from unsupported DEX event structs as `QUIET_ZERO_TRADES`; `index.ts:2842, 2852` sets `rateLimited: hasAnyRateLimit \|\| geckBreaker.open`. |
| **Current behaviour** | During Gecko cooldown, single-pool trade/inflow fallback fails (`429 RATE_LIMITED`) for **every Sui token outside 19 hardcoded tickers**; active Aftermath/FlowX v3/Kriya pools are falsely labeled `"Verified 0 executed trades"` (`QUIET_ZERO_TRADES`); and Home displays rate-limit degradation even when backups succeeded. |
| **Root cause** | `onchainPoolSwaps.ts` did not extract full Move coin types from the pool object's `type` string (`Pool<CoinA, CoinB>`) to look up `coinMetadata` automatically, and `inflow-batch` conflated "0 parsed events from known parser" with "unsupported DEX parser" and breaker state with response failure. |
| **User impact** | Meme coins, new launches, and ecosystem tokens outside the 19-token list fail inflow/tape checks under load, while active non-CLMM pools are misreported as dead (`0` trades). |
| **Severity** | Critical |
| **Priority** | `P0` |
| **Proposed correction** | In `onchainPoolSwaps.ts`, inspect the pool object's on-chain Move `type` via GraphQL (`object(address){ asMoveObject { contents { type { repr } } } }`) to extract `CoinA`/`CoinB` types whenever hints are absent, cache `coinMetadata` decimals in Worker memory/KV, add `parserSupported: boolean` so unknown DEX packages return `UNSUPPORTED_DEX_TAPE` (never `QUIET_ZERO_TRADES`), and set `rateLimited: true` **only** when unresolved pools remain (`unresolvedRateLimitedCount > 0`). |
| **Files affected** | `apps/web/worker/onchainPoolSwaps.ts`, `apps/web/worker/index.ts` |
| **Dependencies** | Ships with `HEL-01`. |
| **Risks** | Extra GraphQL `object` + `coinMetadata` lookup adds `~120ms` on cold unseeded pools—mitigate with isolate `Map` cache (`decimalsByCoinType`, `poolMetaByAddress`). |
| **Verification** | Test `fetchOnChainPoolSwaps` on a live/mocked unseeded token pool (e.g., `BLUB` `dec=2` or arbitrary meme `0xabc::meme::MEME` `dec=6`) without `rawCoinTypesHint` → resolves decimals and decodes trades; test Aftermath pool address → returns `UNSUPPORTED_DEX_TAPE`, not `QUIET_ZERO_TRADES`. |
| **Acceptance criteria** | `100%` of Cetus/Bluefin/Turbos/Momentum/DeepBook pools resolve exact decimals regardless of whether the token is in `VERIFIED_SUI_TOKENS`; `0` unsupported DEX pools emit `QUIET_ZERO_TRADES`; `rateLimited` is `false` whenever backup tiers resolve the batch. |
| **Helium task** | `HEL-01` |

### `ISS-04` — Non-Equivalent Metric Substitutions Across Screener, Inflow, and OHLCV Fallbacks
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-04` |
| **Title** | Backup tiers silently pack token-wide multi-DEX TVL into 1 pool row, return mature coins on `new_pools`, map DeepBook CLOB volume to AMM pools, and serve CEX/0-vol charts as pool OHLCV |
| **Category** | Data |
| **Status** | Confirmed |
| **Evidence** | [nativeAmmDirectory.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/nativeAmmDirectory.ts#L681-L695) (`entry.totalTvlUsd` / `totalVol24hUsd` written into `topPoolAddress`, `h24: 0`, `buys: 0, sells: 0`); `index.ts:3291` calls `buildScreenerFromNativeDirectory` for `feed=new_pools` (`pool_created_at: null`); `index.ts:2681-2716` writes DeepBook `*_USDC` summary volume into AMM `poolAddress`; `onchainPoolSwaps.ts:818-855` + `index.ts:3142` cache DefiLlama 0-vol flat candles & Gate.io CEX `USDT` candles under `poolAddress`. |
| **Current behaviour** | During failover, a single pool row can display summed TVL across 5 DEXs with fake `0.00%` 24h change and `0` txns (which can even trip Rule 1 `txns === 0`!), `New Launches` can list `SUI`/`USDC`/`WAL`, AMM inflows can show unsigned DeepBook CLOB volume, and `/check` pool depth charts can plot Gate.io CEX `USDT` candles as if they were Sui pool liquidity candles. |
| **Root cause** | Backup adapters coerced token-level or CEX data into GeckoTerminal's pool-level JSON schema without preserving metric scope (`POOL_EXACT` vs `TOKEN_REFERENCE` vs `CEX_REFERENCE`). |
| **User impact** | Directly violates *"Unknown is better than incorrect"*—displays inaccurate pool TVL, wrong launch lists, and off-chain CEX volume as on-chain Sui pool activity. |
| **Severity** | Critical |
| **Priority** | `P0` |
| **Proposed correction** | (1) Screener backup: prioritize pool-exact DexScreener pairs guarded by `evaluatePoolIntegrity`; in `nativeAmmDirectory`, emit **per-pool** TVL/volume (`topPool.tvlUsd`, not summed `entry.totalTvlUsd`), use `null` (not `0`) for unknown `priceChange24h` & `txns`, and **never** use `nativeAmmDirectory` for `feed=new_pools` (require verified `poolCreatedAt <= 7d` or return honest `UNAVAILABLE_NEW_POOLS_FEED`). (2) `inflow-batch`: remove Tier 2 DeepBook `*_USDC` substitution for non-DeepBook AMM pool addresses. (3) `pool-ohlcv`: prioritize DeepBook `/ohclv` (for DeepBook pools) and `buildOhlcvFromSwaps` (on-chain swaps); if falling back to DefiLlama/CEX reference price series, cache under a separate `ref-chart:` key, return `candleScope: 'TOKEN_REFERENCE_PRICE' \| 'CEX_REFERENCE_MARKET'`, and show an explicit **"Reference Token Chart (Off-Pool)"** banner in `AmmCoinDepthPanel.tsx`. |
| **Files affected** | `apps/web/worker/nativeAmmDirectory.ts`, `apps/web/worker/onchainPoolSwaps.ts`, `apps/web/worker/index.ts`, `apps/web/src/modules/shield/AmmCoinDepthPanel.tsx`, `apps/web/src/lib/geckoTerminalClient.ts` |
| **Dependencies** | `HEL-01`, `HEL-02`. |
| **Risks** | `AmmCoinDepthPanel` chart header must handle `candleScope !== 'POOL_EXACT'` cleanly without layout shift. |
| **Verification** | Unit tests verify: `feed=new_pools` backup contains `0` `pool_created_at === null` rows; `nativeAmmDirectory` row TVL equals single pool TVL (`topPool.tvlUsd`); AMM pool `inflow-batch` never returns `source: 'deepbook_v3'`; CEX/DefiLlama fallback chart returns `candleScope !== 'POOL_EXACT'` and renders banner. |
| **Acceptance criteria** | Zero token-aggregate or CEX numbers are ever presented unlabeled as Sui pool-level metrics; `0` mature null-timestamp tokens appear in `New Launches`. |
| **Helium task** | `HEL-01`, `HEL-02` |

### `ISS-05` — Three Primary Market & AI Paths Bypass `poolIntegrityGuard.ts`
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-05` |
| **Title** | `dexScreenerClient.ts` (`fetchDexScreenerTokenLive`, `fetchDexScreenerBatchLive`) and `aiOrchestratorEdge.ts` (`gatherLiveCoinEvidence`) never run `evaluatePoolIntegrity` |
| **Category** | Analytics / Security |
| **Status** | Confirmed |
| **Evidence** | [dexScreenerClient.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/dexScreenerClient.ts#L557-L571) sorts raw DexScreener pairs by `b.liquidityUsd - a.liquidityUsd` with zero integrity checks; `L680-752` (`fetchDexScreenerBatchLive`) sums raw `liquidityUsd` and picks highest raw TVL pair; [aiOrchestratorEdge.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/aiOrchestratorEdge.ts#L675-L691) sums raw `liquidity.usd` across all returned DexScreener pairs for `LIQ-1`. |
| **Current behaviour** | On `/check?coin=...`, Wallet Mirror holdings valuation, and Edge AI Squad (`LIQ-1`), a spoofed one-sided `\$157M` pool, `Dex_steamm` synthetic wrapper, zombie v1 pool, or `>3x` broken-tick outlier pool wins `topPoolAddress`, `priceUsd`, and `totalLiquidityUsd`. |
| **Root cause** | `poolIntegrityGuard.ts` was wired into `geckoTerminalClient.ts` and `multiDexYieldClient.ts`, but omitted from `dexScreenerClient.ts` (which is the **primary** market fetcher for `/check` in `swarmController.ts`!) and `aiOrchestratorEdge.ts`. |
| **User impact** | High-risk tokens with fake one-sided TVL display millions in "liquidity" on `/check` and AI Squad, defeating the Pool Integrity Guard on the main inspection screen. |
| **Severity** | Critical |
| **Priority** | `P0` |
| **Proposed correction** | Run `evaluatePoolIntegrity` across all candidate pools in `fetchDexScreenerTokenLive`, `fetchDexScreenerBatchLive`, `aiOrchestratorEdge.ts` (`gatherLiveCoinEvidence`), and `worker/onchainPoolSwaps.ts` (`fetchBackupScreenerPools`): exclude `HARD_EXCLUDE` pools from `totalLiquidityUsd`, `priceUsd`, and `topPoolAddress` selection (falling back to demoted `WARN_ONLY` with exposed `integrityFlags` only when zero clean pools exist). |
| **Files affected** | `packages/sui-engine/src/live/dexScreenerClient.ts`, `apps/web/worker/aiOrchestratorEdge.ts`, `apps/web/worker/onchainPoolSwaps.ts` |
| **Dependencies** | Preserve `poolIntegrityGuard.ts` rules 1–10 intact. |
| **Risks** | Legitimate sole-pool tokens matching Rule 2 (`WRAPPER_SYNTHETIC_QUOTE`) or Rule 3 (`ZOMBIE_ZERO_ACTIVITY`) must retain sole-pool demotion to `WARN_ONLY` rather than vanishing completely—reuse `evaluatePoolIntegrityBatch` / peer-pool sibling context. |
| **Verification** | Unit tests feed a token with a `\$157M` `\$8`-vol spoofed pool + a `\$42k` `\$19k`-vol real Cetus pool into `fetchDexScreenerTokenLive` and `gatherLiveCoinEvidence` → both select the `\$42k` Cetus pool, report `totalLiquidityUsd = \$42,000`, and record `1` excluded spoofed pool. |
| **Acceptance criteria** | `100%` of market discovery, `/check`, Wallet Mirror valuation, and AI Squad paths enforce `evaluatePoolIntegrity`. |
| **Helium task** | `HEL-03` |

### `ISS-06` — Deployer `balanceChanges` Co-Appearance Bug Causes False Insider Clustering & False RED `AVOID` Verdicts
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-06` |
| **Title** | Undirected `balanceChanges` scan in `holderAndLpForensics.ts` marks pools, routers, MMs, and counterparties as `deployerCoFunded`, inflating `HolderDistributionBar` and flipping Rule 9 to RED `AVOID` |
| **Category** | Analytics |
| **Status** | Confirmed |
| **Evidence** | [holderAndLpForensics.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/holderAndLpForensics.ts#L221-L265) adds every `bc.owner.address` in deployer's oldest 15 txs to `deployerCoFundedAddresses` regardless of delta sign, coin type, swap events, or `entityRegistry.ts` (unwired); `L276` uses `Number(exactTotalSupplyRaw)` (`>2^{53}-1` precision loss); `L378` includes `isPool` in `deployerSharedFunderCount`; [HolderDistributionBar.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/HolderDistributionBar.tsx#L20-L26) uses `shareOfSamplePct` instead of `shareOfTotalSupplyPct` and omits `!h.isPool`; [tokenIntegrityRules.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/tokenIntegrityRules.ts#L132-L160) + [UniversalCheckBar.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/UniversalCheckBar.tsx#L865-L875) escalate `deployerPct + coFundedPct >= 35%` to RED **`AVOID — Concentrated LP / Creator`**. |
| **Current behaviour** | Legitimate Sui tokens where the creator seeded an initial DEX pool, interacted with a router/validator/bridge, or holds disclosed treasury/vesting tokens get branded with false "Co-Funded Insiders" and flipped to a top-level RED `AVOID — Concentrated LP / Creator` verdict. Meanwhile partial holder samples (`e.g. 30%` of supply) render as a `100%`-wide bar without showing the `70%` uncovered supply. |
| **Root cause** | Undirected co-appearance in transaction `balanceChanges` was equated with insider gas funding, `entityRegistry.ts` was never wired in, and Rule 9 merged holder supply share with LP position concentration. |
| **User impact** | High risk of falsely accusing legitimate Sui protocols and traders of insider rug setups—a direct submission-threatening analytical credibility failure. |
| **Severity** | Critical |
| **Priority** | `P0` |
| **Proposed correction** | Implement Section 12.2 in full: wire expanded `entityRegistry.ts`; require directional outbound deployer funding (`deployer SUI delta <= -20,000,000 MIST` or direct off-market `Coin<T>` transfer in a tx with **zero** DEX swap commands) with recorded `evidenceTxDigest`; exclude `isPool` and `Verified Entity` / `Infrastructure`; use `BigInt` basis-point division for `totalSupply`; replace binary `deployerCoFunded` with the 8 analytical labels + categorical evidence tiers; fix `HolderDistributionBar.tsx` to plot `shareOfTotalSupplyPct` with an explicit `Uncovered Supply` gray segment when `<99.9%`; and separate Rule 9 `SINGLE_LP_CONCENTRATION` from `CREATOR_SUPPLY_CONCENTRATION` (`WARN_ONLY` heuristic, never false `"Concentrated LP"` `AVOID`). |
| **Files affected** | `packages/sui-engine/src/live/entityRegistry.ts`, `packages/sui-engine/src/live/holderAndLpForensics.ts`, `apps/web/src/components/HolderDistributionBar.tsx`, `apps/web/src/lib/tokenIntegrityRules.ts`, `apps/web/src/modules/shield/UniversalCheckBar.tsx` |
| **Dependencies** | Coordinate shared `UniversalCheckBar.tsx` & `tokenIntegrityRules.ts` edits with `HEL-06`. |
| **Risks** | Changing `TopHolderEntry` interface fields could break `HolderBubbleClusterCanvas.tsx` or tests if not kept backward-compatible—keep deprecated `deployerCoFunded: boolean` populated strictly from `relationshipLabel === 'DEPLOYER_FUNDED'` while adding `relationshipLabel` and `relationshipExplanation`. |
| **Verification** | Run all **12 Mandatory Negative & Positive CDES Tests** (Section 12.3). |
| **Acceptance criteria** | `0` pools, routers, CEXs, bridges, swap counterparties, or dust transfers are flagged as `Deployer-Funded`; every linked bubble displays its exact `evidenceTxDigest` and `Strong Heuristic` caveat; partial samples render an explicit `Uncovered Supply` segment. |
| **Helium task** | `HEL-05`, `HEL-06` |

### `ISS-07` — `directPoolInspector.ts` Move Struct Mismatches (Turbos 3-Arg, Bluefin `position_index`, Momentum Missing), `PAUSED` → `REAL_DEPTH` Bug & Turbos Dec-2026 Wind-Down
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-07` |
| **Title** | On-chain pool inspector misses all Turbos & Momentum pools, misses Bluefin LP counts, labels `PAUSED` pools `REAL_DEPTH`, and lacks Turbos Dec-2026 `Deprecated` lifecycle status |
| **Category** | Data / Analytics |
| **Status** | Confirmed |
| **Evidence** | Live Sui Mainnet GraphQL verification vs [directPoolInspector.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/directPoolInspector.ts): `L19-23` filters `turbos::pool::Pool<CoinA, CoinB>` (`0` matches because live Turbos struct is 3-arg `Pool<CoinA, CoinB, FeeType>` with `unlocked: bool`); `L171-180` reads `json.position_manager.position_index` (`null` on Bluefin where `position_index` is top-level); Momentum `0x70285592...::pool::Pool<X, Y>` (`reserve_x`, `reserve_y`) is absent; `L291-299` returns `overallVerdict = 'REAL_DEPTH'` even when every pool has `isPaused: true`; `L213, L294` returns `FAKE_DEPTH_RISK` when `suiUsd === 0`; `multiDexYieldClient.ts` & `dexQuotesLive.ts` still recommend Turbos despite late Dec-2026 platform wind-down (withdrawals end Feb 26, 2027). |
| **Current behaviour** | Tokens with primary liquidity on Momentum or Turbos show `NO_POOLS_FOUND` in on-chain reserve X-ray; single-LP rugs on Bluefin evade Rule 9 (`lpPositionCount === null`); paused Cetus/Bluefin pools pass as `REAL_DEPTH`; oracle failure (`suiUsd = 0`) triggers false `FAKE_DEPTH_RISK`; and Turbos pools are recommended as active swap/yield venues during platform shutdown. |
| **Root cause** | Move struct layouts were assumed uniform across CLMMs without checking live Mainnet struct JSON for Turbos/Bluefin/Momentum, `overallVerdict` did not filter `!p.isPaused && p.lifecycleState === 'ACTIVE_TRADABLE'`, and Turbos's late Dec-2026 wind-down post-dated initial DEX adapter setup. |
| **User impact** | Wrong reserve verdicts, missed Bluefin single-LP rugs, 12 slow serial GraphQL POSTs per check, and active routing/yield recommendations toward a winding-down DEX (`Turbos`). |
| **Severity** | Critical |
| **Priority** | `P0` |
| **Proposed correction** | (1) Implement the **10-State `PoolLifecycleState`** engine (§13.2); (2) Fix `directPoolInspector.ts`: query Turbos via type prefix `0x91bfbc38...::pool::Pool<CoinA, CoinB` (matching all `FeeType` 3rd args) + parse `unlocked === false`, read Bluefin top-level `json.position_index`, add Momentum `mmt_v3::pool::Pool` (`reserve_x`, `reserve_y`), batch all DEX type filters into **2 aliased GraphQL POSTs**, guard `suiUsd <= 0` → `UNVERIFIED_ORACLE_UNAVAILABLE`, and require `>=1` `ACTIVE_TRADABLE` pool before returning `REAL_DEPTH` (returning `PAUSED_OR_DEPRECATED_ONLY` when only paused/deprecated pools exist); (3) Mark all Turbos pools `DEPRECATED` (`Exit-Only until Feb 26, 2027`) in `directPoolInspector.ts`, `poolIntegrityGuard.ts`, `multiDexYieldClient.ts` (excluded from default yield recommendations), and `dexQuotesLive.ts` / `UniversalCheckBar.tsx` deep-links. |
| **Files affected** | `packages/sui-engine/src/live/directPoolInspector.ts`, `packages/sui-engine/src/live/poolIntegrityGuard.ts`, `packages/sui-engine/src/live/multiDexYieldClient.ts`, `packages/sui-engine/src/live/dexQuotesLive.ts`, `apps/web/src/modules/shield/UniversalCheckBar.tsx`, `apps/web/src/modules/markets/YieldAndLpPanel.tsx` |
| **Dependencies** | None (`HEL-04` can run in Wave 1/2 prior to `HEL-06` UI verdict polish). |
| **Risks** | Sui GraphQL `objects(filter: { type: ... })` supports module/struct prefix `pkg::module::Struct` or exact type args: verify against live GraphQL syntax (`pkg::pool::Pool` or standard Turbos fee types `fee500bps`, `fee3000bps`, `fee10000bps`, `fee100bps` aliased!)—aliasing the 4 canonical Turbos fee types or `pkg::pool::Pool` guarantees `100%` GraphQL schema compatibility! |
| **Verification** | Live/fixture unit tests for Cetus, Bluefin (`position_index`), Turbos 3-arg (`Deprecated` + `unlocked`), Momentum (`reserve_x/y`), paused pool (`!= REAL_DEPTH`), and `suiUsd = 0` (`UNVERIFIED`). |
| **Acceptance criteria** | All 7 Sui DEX families classify deterministically into the 10 lifecycle states; Bluefin `lpPositionCount` resolves non-null; `directPoolInspector` uses `<=2` GraphQL POSTs; `0` Turbos pools are recommended for new deposits or swaps. |
| **Helium task** | `HEL-04` |

### `ISS-08` — Cross-Module Contradictions (`$DEEP` `ProtectedTreasury`, `agentExecutionGraph` `DenyCap`, Rule 8 Quote-Only Honeypot Label & Bubble Map `<80%` Partial Badge)
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-08` |
| **Title** | Contradictory verdicts across `UniversalCheckBar`, `AiInterrogationCard`, `agentExecutionGraph`, Rule 8 quote checks, and `HolderBubbleClusterCanvas` partial badges |
| **Category** | Analytics / UI |
| **Status** | Confirmed |
| **Evidence** | (1) [aiOrchestratorEdge.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/aiOrchestratorEdge.ts#L603-L605) checks `ownerKind !== 'Immutable'` without walking `ObjectOwner` for `0x2::coin::ProtectedTreasury` (unlike `deepCoinSecurity.ts:716-777`), flagging `\$DEEP` as `PRIVILEGED_CAUTION`; (2) [agentExecutionGraph.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/agents/agentExecutionGraph.ts#L175) & `L232` maps `DenyCap` (`Freeze`) to `hasWarn -> CAUTION` (*"Safe to simulate swaps"*); (3) [tokenIntegrityRules.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/tokenIntegrityRules.ts#L95-L110) + `UniversalCheckBar.tsx:865` escalates 1-SUI quote-only `sellSucceeded === false` or `retention < 50%` to RED `AVOID ("Exit Blocked / Honeypot Risk")` even with clean Move bytecode; (4) [HolderBubbleClusterCanvas.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/shield/HolderBubbleClusterCanvas.tsx#L315) renders `PARTIAL SAMPLE` only when `isRealSupply && coverage < 80` (hiding partial badge for `80%–99.9%` and `sample_only` unknown supply, and omitting 0-balance deployers from link edges). |
| **Current behaviour** | Checking `\$DEEP` shows green `Locked (ProtectedTreasury)` at the top and yellow `Mutable Supply Authority` in AI Squad below; `DenyCap` tokens get conflicting severity between Swarm and Check Bar; thin/CLOB-routed tokens with missing Aftermath reverse quote get branded `"Honeypot Risk (AVOID)"`; and partial holder samples (`80–99%` or unknown total supply) omit the `PARTIAL SAMPLE` disclosure promised in `HANDOFF.md`. |
| **Root cause** | Edge AI, client Swarm graph, Rule 8 UI escalation, and Bubble Map badge conditions drifted from `deepCoinSecurity.ts` and `HANDOFF.md` invariants. |
| **User impact** | Visible self-contradictions on flagship Sui tokens (`\$DEEP`) and misleading honeypot/full-supply impressions. |
| **Severity** | Critical |
| **Priority** | `P0` |
| **Proposed correction** | (1) Port the 3-hop `ObjectOwner` `0x2::coin::ProtectedTreasury` check into `aiOrchestratorEdge.ts`; (2) Elevate active `DenyCap` (`!isImmutable`) in `agentExecutionGraph.ts` so it never emits `"Safe to simulate swaps"` without explicit freeze-authority warning parity; (3) Split Rule 8 into `CONFIRMED_EXECUTION_RESTRICTION` (`DenyCap`/freeze/validator abort → `CRITICAL/AVOID`) vs `QUOTE_ROUTE_ASYMMETRY` (quote-only missing reverse route or `>50%` 1-SUI price impact → `CAUTION / WARN_ONLY` with `QUOTE_ONLY` qualifier synced to `VerdictSummaryCard` & `shareCardPng.ts`); (4) In `HolderBubbleClusterCanvas.tsx`, show `PARTIAL SAMPLE (<coverage>% OF SUPPLY)` whenever `coverage < 99.9` AND show `SAMPLE ONLY (TOTAL SUPPLY UNVERIFIED)` when `!isRealSupply`, plus render a pinned `Creator (0% Held)` anchor node whenever `deployerFunded` edges exist so provenance lines never disappear. |
| **Files affected** | `apps/web/worker/aiOrchestratorEdge.ts`, `packages/sui-engine/src/agents/agentExecutionGraph.ts`, `apps/web/src/lib/tokenIntegrityRules.ts`, `apps/web/src/modules/shield/UniversalCheckBar.tsx`, `apps/web/src/modules/shield/VerdictSummaryCard.tsx`, `apps/web/src/lib/shareCardPng.ts`, `apps/web/src/modules/shield/HolderBubbleClusterCanvas.tsx` |
| **Dependencies** | `HEL-03`, `HEL-04`, `HEL-05`. |
| **Risks** | Update existing snapshot/unit assertions in `tokenIntegrityRules` or `UniversalCheckBar` tests that expected quote-only missing route to force `AVOID`. |
| **Verification** | Check `\$DEEP` fixture across `deepCoinSecurity` + `aiOrchestratorEdge` → both report `ProtectedTreasury (Immutable Lock)`; check `85%` coverage & `sample_only` Bubble Map → both display explicit partial badges; check thin clean token without reverse quote → `CAUTION (Quote-Only Route Asymmetry)`, not `"Honeypot"`. |
| **Acceptance criteria** | Zero verdict contradictions across Check Bar, Verdict Summary, Share PNG, Swarm Graph, Bubble Map, and AI Squad. |
| **Helium task** | `HEL-05`, `HEL-06` |

### `ISS-09` — Wellspring Charity Treasury Queries Only 3 Hardcoded Coins & Records Unexecuted `Estimate Cert` Previews
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-09` |
| **Title** | `waterDonationLive.ts` omits non-`SUI/LOFI/USDC` treasury assets (`wWAL`, etc.), uses unlabeled spot USD for historical txs, and `WellspringModule` persists unsigned preview certificates |
| **Category** | Data / Security |
| **Status** | Confirmed |
| **Evidence** | [waterDonationLive.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/waterDonationLive.ts#L107-L111) hardcodes `s: balance(coinType: SUI)`, `l: LOFI`, `u: USDC`; [WellspringModule.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/wellspring/WellspringModule.tsx#L218) `Estimate Cert` handler invokes `recordDonation()` + `pinArtifact()` with a synthetic non-chain ID when wallet is not signing. |
| **Current behaviour** | Any `wWAL`, `DEEP`, `USDT`, or other Sui asset held by the Wellspring treasury is invisible (`\$0`), historical donations are valued at today's spot price without disclosure, and clicking `Estimate Cert` adds fake unexecuted donations to local history/Walrus receipts. |
| **Root cause** | Fixed 3-alias GraphQL balance query instead of `address.balances` enumeration, and shared receipt-recording callback between simulated preview and real wallet execution. |
| **User impact** | Understates or misstates real on-chain charity treasury balances and contaminates verifiable donation receipts with unexecuted previews. |
| **Severity** | High |
| **Priority** | `P1` |
| **Proposed correction** | Query `address(address: $treasury) { balances(first: 50) { nodes { coinType { repr } totalBalance } } }`, resolve `CoinMetadata` decimals/symbols dynamically, value priced assets via guarded spot prices while listing unpriced assets with raw + formatted token balance (`usdValue: null`, `"Unpriced Asset"`), label historical USD totals `"Valued at current spot reference"`, and restrict `recordDonation()` / Walrus pinning in `WellspringModule.tsx` strictly to verified on-chain `txDigest` executions (turning `Estimate Cert` into a read-only `SIMULATED_PREVIEW` modal/card that writes nothing to donation history). |
| **Files affected** | `packages/sui-engine/src/live/waterDonationLive.ts`, `apps/web/src/modules/wellspring/WellspringModule.tsx` |
| **Dependencies** | `HEL-03` (guarded DexScreener batch price lookup). |
| **Risks** | Pagination if treasury holds `>50` spam coin types—filter out `0` balances and separate verified/priced assets from unverified dust tokens (`N unpriced token types`). |
| **Verification** | Live/mocked GraphQL test with 5 coinTypes (`SUI`, `USDC`, `LOFI`, `wWAL`, `UNKNOWN_TOKEN`) returns all 5 accurately; clicking `Estimate Cert` leaves persisted donation store count unchanged. |
| **Acceptance criteria** | `100%` of non-zero treasury coin balances are enumerated; unpriced tokens show exact token amount with `USD unavailable`; `0` unexecuted previews enter donation receipts. |
| **Helium task** | `HEL-08` |

### `ISS-10` — Concurrency Bottlenecks at 1,000 Simultaneous Users (Shared-NAT `120/60s` Limit, Uncoalesced `inflow-batch`, KV Write Burn & Hidden-Tab Polling)
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-10` |
| **Title** | Shared-IP rate limit (`120/60s`), missing `inflow-batch` single-flight coalescing, per-pool KV write amplification, and background tab polling degrade at 1,000 users |
| **Category** | Performance |
| **Status** | Confirmed |
| **Evidence** | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L154) (`PUBLIC_RATE_LIMIT = 120`), `L2595-2790` (`inflow-batch` uncoalesced loop + per-pool `GLACIER_KV.put`), [DeepBookModule.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/deepbook/DeepBookModule.tsx#L921), [LiquidationIntelPanel.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/markets/LiquidationIntelPanel.tsx#L419). |
| **Current behaviour** | `>8–10` users on shared conference Wi-Fi trigger Worker `429`s; simultaneous cold loads stampede upstream APIs in `inflow-batch`; per-pool KV `put`s risk exhausting free-tier `1,000` writes/day; hidden `/markets` tabs poll `20+` endpoints/min indefinitely. |
| **Root cause** | Single flat IP bucket across cheap cached reads and heavy uncached RPC POSTs, missing isolate `Map` coalescer on `POST /inflow-batch`, no `caches.default` L1 cache layer, and visibility-unaware `setInterval` hooks. |
| **User impact** | Self-inflicted `429` errors during live judging demos on shared Wi-Fi and afternoon KV cache degradation. |
| **Severity** | High |
| **Priority** | `P1` |
| **Proposed correction** | Split Worker IP limiter buckets (`360/60s` cached market reads, `90/60s` `/sui-graphql`, `15/60s` `/ai/*` & `/walrus/upload`); add `inflightPoolInflow` Map coalescing in `inflow-batch`; increase client `inflow-batch` chunk size from `8` → `20`; add `caches.default` L1 PoP cache ahead of `GLACIER_KV` (throttling `KV.put` refresh writes); and pause `DeepBookModule` / `LiquidationIntelPanel` / `AmmCoinDepthPanel` timers when `document.visibilityState === 'hidden'`. |
| **Files affected** | `apps/web/worker/index.ts`, `apps/web/src/lib/geckoTerminalClient.ts`, `apps/web/src/modules/deepbook/DeepBookModule.tsx`, `apps/web/src/modules/markets/LiquidationIntelPanel.tsx`, `apps/web/src/modules/shield/AmmCoinDepthPanel.tsx` |
| **Dependencies** | `HEL-01`, `HEL-02`. |
| **Risks** | `caches.default` in Vitest/Node environment may be `undefined`—always guard `const edgeCache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined`. |
| **Verification** | `node scripts/verify-edge-concurrency.mjs` Scenarios A, B, and C pass (§15.2). |
| **Acceptance criteria** | `25` simultaneous users on `1` NAT IP experience `0` Worker `429`s; `200` concurrent `inflow-batch` calls coalesce to `1` upstream fetch per pool; hidden tabs emit `0` polling requests. |
| **Helium task** | `HEL-07` |

### `ISS-11` — Uncapped GraphQL Proxy Alias Amplification & Hardcoded `9`-Decimal Fallback in `txForensics.ts`
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-11` |
| **Title** | `/api/edge/sui-graphql` lacks alias/depth limits and `txForensics.ts` `inferDecimals` defaults all non-`USDC/USDT/DEEP` tokens to `9` decimals |
| **Category** | Security / Data |
| **Status** | Confirmed |
| **Evidence** | [index.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/worker/index.ts#L1548-L1595) checks `<= 12,288` bytes and `/\bmutation\b/i` only; [txForensics.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/sui-engine/src/live/txForensics.ts#L44-L48) (`inferDecimals`) returns `6` for `USDC\|USDT\|DEEP` and `9` for **all** other Sui coins (`BLUB` has `2`, `FUD` has `5`, `NS`/`BUCK`/`AUSD` have `6`!). |
| **Current behaviour** | A `<12 KB` request with 100+ GraphQL aliases can amplify upstream RPC cost `100x`; inspecting any transaction digest involving `BLUB`, `FUD`, `NS`, `AUSD`, `BUCK`, or custom-decimal tokens displays amounts wrong by **`1,000x` to `10,000,000x`**! |
| **Root cause** | Missing structural lexer check on `/api/edge/sui-graphql` and synchronous placeholder `inferDecimals` instead of `getManyCoinMetadataLive`. |
| **User impact** | Upstream RPC quota amplification vector + wildly wrong token amounts in Tx Digest Forensics (`Pre-Sign` tab). |
| **Severity** | High |
| **Priority** | `P1` |
| **Proposed correction** | (1) In `/api/edge/sui-graphql`, strip comments/strings and enforce `0` `mutation`/`subscription` ops, `<= 15` GraphQL aliases, and `<= 10` brace nesting depth (`400 Bad Request`). (2) In `txForensics.ts` (`inspectTxDigestLive` & `presignFirewall.ts` balance-change formatting), batch-fetch real `decimals` and `symbol` via `getManyCoinMetadataLive(uniqueCoinTypes)` from Sui RPC/GraphQL; if metadata is genuinely missing on-chain, display raw integer units (`"12,500 raw units (decimals unverified)"`), **never** guess `9`! |
| **Files affected** | `apps/web/worker/index.ts`, `packages/sui-engine/src/live/txForensics.ts`, `packages/sui-engine/src/live/presignFirewall.ts` |
| **Dependencies** | Verify all legitimate Glacier GraphQL queries use `<= 15` aliases (confirmed: max after `HEL-04` batching is `7–8` aliases). |
| **Risks** | Ensure GraphQL variable definitions `($addr: SuiAddress!)` using `:` inside `(...)` parentheses are **not** counted as field aliases (`alias: field`)—only count `:` when `parenDepth === 0`! |
| **Verification** | Unit tests: (a) GraphQL query with `($a: SuiAddress!, $b: Int)` + `8` aliases passes (`200`), while `20` field aliases returns `400`; (b) `txForensics` test with `BLUB` (`dec=2`) and unknown coin (`metadata=null`) formats exact `BLUB` amount and raw-unit fallback respectively. |
| **Acceptance criteria** | `0` guessed decimals in `txForensics.ts` / `presignFirewall.ts`; `/api/edge/sui-graphql` blocks `>15` field aliases without false-blocking `$var: Type` definitions. |
| **Helium task** | `HEL-07`, `HEL-08` |

### `ISS-12` — Storage Rent Reclaim Empty-Kiosk `100%` Rebate Overestimate & Multi-Chunk Dry-Run Isolation Skip
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-12` |
| **Title** | `incineratorPtb.ts` estimates `100%` instead of `99.99%` on empty Kiosk rebates and `IncineratorPanel.tsx` skips bad-object isolation when `chunks.length > 1` |
| **Category** | Data / Reliability |
| **Status** | Confirmed |
| **Evidence** | [incineratorPtb.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/incineratorPtb.ts#L404-L417) adds raw `BigInt(ek.storageRebateMist)` (`100%`) instead of `refundMist9999` (`99.99%` used for coins at `L365`); [IncineratorPanel.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/modules/incinerator/IncineratorPanel.tsx#L254) runs `dryRunIncineratorWithIsolation` only when `chunks.length === 1`. |
| **Current behaviour** | Wallets closing empty Kiosks see slightly overstated gross MIST rebate vs validator dry-run (`0.01%` non-refundable fee omitted), and heavy wallets with `>360` reclaimable objects (`2+` PTB chunks) fail the entire dry-run if just 1 regulated/frozen coin exists in chunk 1 or 2. |
| **Root cause** | `refundMist9999` helper was applied to coin burns/merges but missed in the Kiosk loop, and isolation recursion was only wired for single-chunk PTBs. |
| **User impact** | MIST estimate discrepancy on Kiosks and blocked Rent Refund dry-runs for heavy power-user wallets (`>360` dust objects). |
| **Severity** | Medium |
| **Priority** | `P1` |
| **Proposed correction** | Apply `refundMist9999(BigInt(ek.storageRebateMist))` to empty Kiosks in `incineratorPtb.ts`, and run `dryRunIncineratorWithIsolation` **per chunk** across multi-chunk batches in `IncineratorPanel.tsx` (quarantining any failing object ID and rebuilding clean chunks). |
| **Files affected** | `apps/web/src/lib/incineratorPtb.ts`, `apps/web/src/modules/incinerator/IncineratorPanel.tsx` |
| **Dependencies** | None. |
| **Risks** | Per-chunk isolation on 3 chunks must bound binary-search retries (`<= 6` dry-run RPC calls max) so slow wallets never hang UI. |
| **Verification** | Unit test verifying empty Kiosk `storageRebateMist = 1,000,000` yields `999,900 MIST` expected gross rebate, and 2-chunk batch containing 1 failing frozen object isolates that 1 object and succeeds on the remaining `399` objects. |
| **Acceptance criteria** | Kiosk rebate math matches Sui Mainnet `9999` bps protocol config; multi-chunk Rent Reclaim isolates frozen objects cleanly. |
| **Helium task** | `HEL-08` |

### `ISS-13` — Unpinned `wrangler` CLI in Workspace Dependencies
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-13` |
| **Title** | `wrangler` is missing from `apps/web/package.json` `devDependencies` and `package-lock.json` |
| **Category** | Security |
| **Status** | Confirmed |
| **Evidence** | [apps/web/package.json](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/package.json) invokes `wrangler deploy` / `wrangler dev` without declaring `wrangler` in `devDependencies`. |
| **Current behaviour** | Running `npx wrangler` resolves whatever version is cached globally or latest on npm, creating reproducibility and supply-chain drift risk. |
| **Root cause** | `wrangler` was executed via `npx` during initial deployment without saving `--save-dev`. |
| **User impact** | Potential breaking CLI behavior or unvetted transitive package pull during final deployment. |
| **Severity** | Low |
| **Priority** | `P2` |
| **Proposed correction** | Pin the verified `wrangler` version in `apps/web/package.json` `devDependencies` and regenerate `package-lock.json` cleanly (verifying `npm audit --omit=dev --audit-level=high` remains `0`). |
| **Files affected** | `apps/web/package.json`, `package-lock.json` |
| **Dependencies** | Run only after code edits stabilize (`HEL-09`). |
| **Risks** | Installing `wrangler` on Windows could take `30–60s` or touch native `workerd` binary—verify `npx wrangler --version` locally first and pin that exact working major/minor version. |
| **Verification** | `npm ls wrangler` resolves deterministic locked version; `npm run build` succeeds. |
| **Acceptance criteria** | Reproducible locked `wrangler` dependency with `0` production audit vulnerabilities. |
| **Helium task** | `HEL-09` |

### `ISS-14` — Absence of Chronological Multi-Transaction Token Flow Replay (`§10.8`)
| Field | Detail |
| :--- | :--- |
| **Issue ID** | `ISS-14` |
| **Title** | Glacier has single-tx balance forensics (`txForensics.ts`), not multi-tx token flow replay |
| **Category** | Product |
| **Status** | Missing |
| **Evidence** | Codebase search across `packages/sui-engine` and `apps/web/src` confirms `txForensics.ts` inspects 1 digest, `holderAndLpForensics.ts` scans deployer's oldest 15 txs, and `WalletMirrorCard.tsx` summarizes 30-tx counts—no chronological coin-movement replay timeline exists. |
| **Current behaviour** | Users can inspect current holders or a single tx digest, but cannot view a chronological recent transfer/swap flow timeline for a wallet + coin pair. |
| **Root cause** | Never implemented; full multi-hop chain replay requires an archival indexer outside the `\$0` free-tier architecture. |
| **User impact** | Moderate analytical gap (does **not** corrupt existing numbers as long as Glacier does not falsely claim multi-hop flow replay). |
| **Severity** | Low |
| **Priority** | `P2` |
| **Proposed correction** | **Primary Rule:** Do **not** advertise full multi-hop chain replay; ensure docs/UI describe single-tx forensics & direct deployer-funding provenance accurately. **Optional Stretch (`HEL-OPT-11`, only if `HEL-01`..`HEL-10` complete with `>=45m` spare budget):** Add a bounded, zero-cost `"Recent 20-Tx Wallet Flow Timeline"` collapsible drawer in `WalletMirrorCard.tsx` querying Sui GraphQL `transactions(filter:{affectedAddress: $addr}, last: 20)` with verified `CoinMetadata` decimals and explicit `"Bounded sample: latest 20 transactions"` badge. |
| **Files affected** | `HANDOFF.md` (honest capability description); optionally `WalletMirrorCard.tsx` (`HEL-OPT-11`). |
| **Dependencies** | Strictly gated behind `100%` completion and verification of `HEL-01`..`HEL-10`. |
| **Risks** | Must not consume time needed for `P0`/`P1` correctness fixes. |
| **Verification** | Documentation & UI labels match actual deployed capability `100%`. |
| **Acceptance criteria** | Zero overstated replay claims; if `HEL-OPT-11` is skipped, zero broken UI stubs exist. |
| **Helium task** | `HEL-OPT-11` (Deferred/Optional) |

---

## 19. Helium implementation tasks

> **Execution Rules for Helium:**
> - **Windows PowerShell 5.1 Shell:** Do **not** chain commands with `&&` or `||`; use `;` and check `$LASTEXITCODE`, and quote workspace paths containing the space in `lofi hackathon`.
> - **Preserve Working Features & Safety Boundaries:** Do **not** rewrite `poolIntegrityGuard.ts` from scratch; do **not** touch `move/glacier_guard` (`DEFERRED_AUDIT_MULTISIG`) or `move/experimental/*` (`QUARANTINED_PROTOTYPE`); never read or print `.env` values.
> - **Shared-File Discipline:** Follow the wave ordering in **Section 20** so shared files (`apps/web/worker/index.ts`, `UniversalCheckBar.tsx`, `tokenIntegrityRules.ts`) are edited sequentially without merge conflicts.

---

### `HEL-01` — Worker 4-Tier Market Failover, Dynamic On-Chain Swap Decimals (`>19` Coins) & Provenance-Honest Backups

1. **Task ID:** `HEL-01`
2. **Priority:** `P0` (Impl: `35m` | Test: `10m`)
3. **Objective:** Make Cloudflare Worker market failover genuinely execute live equivalent backups during GeckoTerminal `429`/`5xx`/breaker-open states, resolve on-chain swap decimals for **all** Sui tokens (`>19` hardcoded tokens), eliminate false `QUIET_ZERO_TRADES` and sticky `rateLimited: true`, and enforce pool-vs-token/CEX provenance boundaries.
4. **Confirmed problem:** `ISS-01`, `ISS-03`, `ISS-04`.
5. **Evidence:** `apps/web/worker/index.ts:488-496, 565-573` (`HTTP 200` `<24h` stale KV blocks `if (!res.ok)` at `L3123, L3205, L3274, L3368, L3406`); `index.ts:3214, 3422` & `onchainPoolSwaps.ts:454-461` (`fetchOnChainPoolSwaps` lacks dynamic pool coinType + `coinMetadata` lookup when `rawCoinTypesHint` is omitted); `index.ts:2681-2716` (DeepBook CLOB volume mapped onto AMM pool key); `index.ts:2769` (`QUIET_ZERO_TRADES` on unparsed DEX events); `index.ts:2842, 2852` (`rateLimited: hasAnyRateLimit || geckBreaker.open`); `nativeAmmDirectory.ts:681-695` (token-wide TVL packed into 1 pool row, `0%` 24h change, `0` txns, used on `new_pools`); `onchainPoolSwaps.ts:818-855` (DefiLlama 0-vol / Gate.io CEX candles cached under `poolAddress`).
6. **Exact repository files:**
   - `apps/web/worker/index.ts`
   - `apps/web/worker/onchainPoolSwaps.ts`
   - `apps/web/worker/nativeAmmDirectory.ts`
7. **Relevant functions and components:** `cachedCoalescedUpstreamJson`, `/api/edge/market/gecko-screener`, `/api/edge/market/inflow-batch`, `/api/edge/market/gecko-inflow`, `/api/edge/market/pool-ohlcv`, `/api/edge/market/pool-trades`, `/api/edge/health`, `fetchOnChainPoolSwaps`, `fetchBatchOnChainPoolSwaps`, `fetchBackupOhlcv`, `buildScreenerFromNativeDirectory`.
8. **Current implementation behaviour:** `<24h` stale KV entries return `status: 200`, skipping all route backup blocks; unseeded tokens without `rawCoinTypesHint` return `0` swaps; unknown DEX swap structs return `QUIET_ZERO_TRADES`; token-wide/CEX metrics overwrite pool-level keys unlabeled.
9. **Required modification:**
   - **A. Fix Stale-vs-Backup Priority (`index.ts`):** Add `options?: { deferStaleForLiveBackup?: boolean; maxStaleSec?: number }` to `cachedCoalescedUpstreamJson`. On `gecko-screener`, `gecko-inflow`, `pool-ohlcv`, and `pool-trades`, pass `{ deferStaleForLiveBackup: true, maxStaleSec: 900 }`. When upstream fails or `geckoBreaker` is open, return a `503`/`429` internal response carrying `staleCandidate` (not `status: 200`) so the route runs its **live equivalent backup** first. Serve `staleCandidate` **only** if all live backups fail and `staleAgeSec <= 900` (`15m`), injecting `"meta": { "isStale": true, "staleAgeSec": ... }`.
   - **B. Dynamic Pool Type & `CoinMetadata` Resolution (`onchainPoolSwaps.ts`):** Add an isolate-cached helper `resolvePoolCoinTypesAndDecimals(poolAddress, hint?)`: if `hint` is missing, query Sui GraphQL `object(address: $pool) { asMoveObject { contents { type { repr } } } }`, extract `<CoinA, CoinB>` generic type args (supporting 2-arg and Turbos 3-arg `<CoinA, CoinB, FeeType>`), and resolve missing decimals via `coinMetadata(coinType)` cached in an isolate `Map<string, number>` (`MAX 500` entries). Return `{ swaps, parserSupported: boolean, dexProtocol: string | null }`.
   - **C. Fix `QUIET_ZERO_TRADES` & `rateLimited` (`index.ts` `inflow-batch` & `gecko-inflow`):** Remove Tier 2 DeepBook `*_USDC` substitution for non-DeepBook AMM `poolAddress`es (`L2681-2716`; only allow DeepBook `/summary` or `/trades` when the pool *is* a DeepBook pool). When `onchainPoolSwaps` returns `parserSupported === false`, set `dataStatus: 'UNSUPPORTED_DEX_TAPE'` (*never* `QUIET_ZERO_TRADES`). Set `rateLimited: unresolvedCount > 0` (do **not** OR with `geckoBreaker.open` when backups resolved the pools!).
   - **D. Provenance-Honest Screener & OHLCV Backups (`nativeAmmDirectory.ts`, `onchainPoolSwaps.ts`, `index.ts`):**
     - For `gecko-screener?feed=trending`: try guarded DexScreener pool backup first (exact pool TVL, 24h `%`, `buys/sells`), then `buildScreenerFromNativeDirectory` modified to emit **`topPool.tvlUsd` and `topPool.vol24hUsd`** (single pool, **not** `entry.totalTvlUsd`) and `null` (not `0`) for unknown `price_change_percentage.h24` and `transactions.h24`.
     - For `gecko-screener?feed=new_pools`: **never** call `buildScreenerFromNativeDirectory` (`pool_created_at: null`). Filter DexScreener backup strictly to `pairCreatedAt` within `<= 7 days`; if `0` verified recent launches are available and `<15m` stale cache is absent, return `{ data: [], meta: { status: 'UNAVAILABLE_NEW_POOLS_FEED' } }`.
     - For `pool-ohlcv`: Tier 1 = GeckoTerminal; Tier 2 = DeepBook `/ohclv` (DeepBook pools) or `buildOhlcvFromSwaps` (on-chain pool swaps); Tier 3 = `fetchBackupOhlcv` (DefiLlama / Gate.io / Hyperliquid) stored under a **separate** cache key `market:ref-ohlcv:v1:{coinType}` and returning `"meta": { "candleScope": "TOKEN_REFERENCE_PRICE" | "CEX_REFERENCE_MARKET", "venueLabel": ... }` (with DefiLlama synthetic volume set to `null`/`0` flagged `volumeAvailable: false`).
   - **E. Health Telemetry:** Include `geckoBreakerOpen: geckoBreaker.isOpen()` in `GET /api/edge/health`.
10. **Expected data flow:** `Client → /api/edge/market/* → L1 Edge Cache / Fresh KV → GeckoTerminal → (on 429/5xx/breaker) Live Equivalent On-Chain/DexScreener Backup → (only if backup fails) <=15m Stale KV with isStale:true → Structured Unavailable`.
11. **Data-source requirements:** Public Sui Mainnet GraphQL (`object`, `coinMetadata`, `events`), DexScreener public API, DeepBook v3 Indexer, DefiLlama (`confidence >= 0.85`).
12. **Failure handling:** Malformed JSON (`!data`) rejected before caching; `>15m` stale KV discarded; unsupported DEX event schemas labeled `UNSUPPORTED_DEX_TAPE`.
13. **Edge cases:** 3-arg Turbos `Pool<A, B, Fee>`, coins with `0` or `2` decimals (`BLUB`), pools with `0` genuine swaps on a supported DEX (`parserSupported: true && swaps.length === 0` → legitimate `QUIET_ZERO_TRADES`).
14. **Security considerations:** Validate `poolAddress` matches `/^0x[a-fA-F0-9]{64}$/` before interpolating or passing as GraphQL `$pool: SuiAddress!` variable (use GraphQL variables, never raw string concatenation).
15. **Dependencies:** Wave 1 starter task (no prior task dependencies).
16. **Regression risks:** Existing Worker route tests expecting `200` on `<24h` stale cache without backup mocks—update tests to verify live backup priority + `<=15m` stale fallback.
17. **Test scenarios:** All **10 Provider Failure & Recovery Matrix cases** (§14.4).
18. **Acceptance criteria:** `10/10` §14.4 cases pass; unseeded non-19 token pool resolves decimals & trades on `/api/edge/market/gecko-inflow?poolAddress=...`; `0` null-timestamp rows on `new_pools`; `0` false `QUIET_ZERO_TRADES` on Aftermath/FlowX v3 pools.
19. **Expected deliverable:** Updated `apps/web/worker/index.ts`, `onchainPoolSwaps.ts`, `nativeAmmDirectory.ts` + unit tests in `apps/web/src/__tests__/workerMarketFailover.test.ts`.

---

### `HEL-02` — Eliminate Browser-Direct GeckoTerminal Calls, Pre-Edge Client Cooldown Blocks & Surface Provenance/Stale Badges

1. **Task ID:** `HEL-02`
2. **Priority:** `P0` (Impl: `20m` | Test: `10m`)
3. **Objective:** Ensure production browser clients make **`0`** direct calls to `api.geckoterminal.com`, stop client-side `geckoCooldownUntil` from blocking `/api/edge/market/*` calls, and surface honest UI banners when viewing `isStale` or `TOKEN_REFERENCE_PRICE` / `CEX_REFERENCE_MARKET` charts.
4. **Confirmed problem:** `ISS-02`, `ISS-04` (UI chart/screener rendering).
5. **Evidence:** `AmmCoinDepthPanel.tsx:134-150` (`loadOhlcv`) & `L305-310` (`fetchTape`); `geckoTerminalClient.ts:492, 1126-1128, 1267-1272`.
6. **Exact repository files:**
   - `apps/web/src/modules/shield/AmmCoinDepthPanel.tsx`
   - `apps/web/src/lib/geckoTerminalClient.ts`
   - `apps/web/src/modules/home/GlacierHomeOverview.tsx`
7. **Relevant functions and components:** `loadOhlcv`, `fetchTape`, `AmmCoinDepthPanel`, `geckoFetchJson`, `fetchGeckoRealInflowLeaderboardLive`, `fetchPoolTapeAndWashAnalysisLive`, `GlacierHomeOverview`.
8. **Current implementation behaviour:** `AmmCoinDepthPanel` fires raw browser fetches to `api.geckoterminal.com` on Edge error; `geckoTerminalClient` aborts before hitting `/api/edge/market/*` during cooldown and renders `null` 24h changes as `0.00%` or unlabeled CEX backup candles as pool candles.
9. **Required modification:**
   - Delete direct `https://api.geckoterminal.com/...` calls in `AmmCoinDepthPanel.tsx` (`loadOhlcv` & `fetchTape`). Route exclusively through `/api/edge/market/pool-ohlcv` and `/api/edge/market/pool-trades`.
   - In `geckoTerminalClient.ts`, remove `if (Date.now() < geckoCooldownUntil)` pre-checks **before** `/api/edge/market/*` fetches (`L1126`, `L1267`), and restrict `geckoFetchJson`'s direct `api.geckoterminal.com` fallback (`L492`) strictly to local serverless-less dev (`edgeRes.status === 404 && import.meta.env.DEV`).
   - Increase `inflow-batch` client chunk size in `geckoTerminalClient.ts` from `8` → `20` pools (`<=20` matches Worker cap, cutting request count by `60%`).
   - In `AmmCoinDepthPanel.tsx`, read `meta.candleScope` and `meta.isStale`: if `candleScope === 'TOKEN_REFERENCE_PRICE' || candleScope === 'CEX_REFERENCE_MARKET'`, display a clear top pill (`"Reference Token Price Series (Pool OHLCV Unavailable)"`, hiding volume bars when `volumeAvailable === false`); if `meta.isStale`, show `"Cached ${Math.round(staleAgeSec/60)}m ago"`.
   - In `geckoTerminalClient.ts` / `GlacierHomeOverview.tsx`, preserve `priceChange24hPct: number | null` so `null` renders `—` instead of `0.00%`, and render `UNSUPPORTED_DEX_TAPE` cleanly (`"Tape unindexed"` rather than `"0 trades"`).
10. **Expected data flow:** `Browser UI → /api/edge/market/* (always) → Provenance-tagged JSON → Honest Pool vs Reference / Cached UI badge`.
11. **Data-source requirements:** Worker `/api/edge/market/*` responses from `HEL-01`.
12. **Failure handling:** When `/api/edge/market/*` returns `UPSTREAM_UNAVAILABLE`, render non-alarmist `"Upstream market feed cooling down — retry in 30s"` state with `0` fake numbers.
13. **Edge cases:** `import.meta.env.DEV` running pure Vite without Worker (`404` on `/api/edge/*`) still works via paced `scheduleGeckoDirectFetch`.
14. **Security considerations:** Prevents leaking client requests/headers directly to third-party GeckoTerminal servers in production.
15. **Dependencies:** `HEL-01`.
16. **Regression risks:** Ensure `priceChange24hPct: null` does not throw `.toFixed()` errors in `GlacierHomeOverview.tsx` or `UniversalCheckBar.tsx` (guard `typeof val === 'number' ? ... : '—'`).
17. **Test scenarios:** Grep assertion (`0` `api.geckoterminal.com` strings in `AmmCoinDepthPanel.tsx`); unit test verifying `fetchGeckoRealInflowLeaderboardLive` still calls `/api/edge/market/inflow-batch` when `geckoCooldownUntil > Date.now()`.
18. **Acceptance criteria:** `0` production browser-direct calls to `api.geckoterminal.com`; `null` 24h `%` renders `—`; reference charts and stale caches display explicit provenance pills.
19. **Expected deliverable:** Updated `AmmCoinDepthPanel.tsx`, `geckoTerminalClient.ts`, `GlacierHomeOverview.tsx` + client tests.

---

### `HEL-03` — Enforce `poolIntegrityGuard.ts` Across `dexScreenerClient.ts`, Wallet Valuation & Edge AI Squad

1. **Task ID:** `HEL-03`
2. **Priority:** `P0` (Impl: `20m` | Test: `10m`)
3. **Objective:** Close the three unguarded market discovery paths (`fetchDexScreenerTokenLive`, `fetchDexScreenerBatchLive`, and `aiOrchestratorEdge.ts` `gatherLiveCoinEvidence`) by wiring the existing 10-rule `poolIntegrityGuard.ts` without rewriting it.
4. **Confirmed problem:** `ISS-05`.
5. **Evidence:** `dexScreenerClient.ts:557-571, 680-752`; `aiOrchestratorEdge.ts:675-691`; `onchainPoolSwaps.ts` (`fetchBackupScreenerPools`).
6. **Exact repository files:**
   - `packages/sui-engine/src/live/dexScreenerClient.ts`
   - `apps/web/worker/aiOrchestratorEdge.ts`
   - `apps/web/worker/onchainPoolSwaps.ts`
7. **Relevant functions and components:** `fetchDexScreenerTokenLive`, `fetchDexScreenerBatchLive`, `gatherLiveCoinEvidence`, `fetchBackupScreenerPools`, `evaluatePoolIntegrity`.
8. **Current implementation behaviour:** Raw DexScreener pairs are sorted by `liquidityUsd` and summed into `totalLiquidityUsd` without running Rules 1–5 or 10, letting spoofed `\$157M` pools, `Dex_steamm` wrappers, zombie pools, and price outliers hijack `/check`, Wallet Mirror USD totals, and AI `LIQ-1` evidence.
9. **Required modification:**
   - **Preserve `poolIntegrityGuard.ts` rules intact** (adding only NFKC/ASCII trim normalization for Rule 4 impostor ticker matching and `DEPRECATED` awareness from `HEL-04`).
   - In `dexScreenerClient.ts` (`fetchDexScreenerTokenLive` and `fetchDexScreenerBatchLive`): map each candidate pair through `evaluatePoolIntegrity` (computing clean sibling anchor price for Rule 5 outlier checks and sibling activity for Rule 2/3 sole-pool demotion, matching `geckoTerminalClient.ts`'s two-pass sibling pattern). Exclude `HARD_EXCLUDE` pools from `totalLiquidityUsd`, `topPoolAddress`, and `priceUsd`; expose `excludedPoolsCount` and `poolIntegrityFlags` on the returned summary (falling back to demoted `WARN_ONLY` only if zero clean pools exist).
   - In `aiOrchestratorEdge.ts` (`gatherLiveCoinEvidence`) and `onchainPoolSwaps.ts` (`fetchBackupScreenerPools`): apply the exact same `evaluatePoolIntegrity` filter before computing `totalLiquidityUsd` / `LIQ-1` or returning backup screener rows.
10. **Expected data flow:** `DexScreener raw pairs → Sibling Anchor Pass → evaluatePoolIntegrity (Rules 1–5, 7, 10) → Clean pools only feed priceUsd, totalLiquidityUsd, topPoolAddress & AI LIQ-1`.
11. **Data-source requirements:** Existing DexScreener pair payload (`liquidity.usd`, `volume.h24`, `txns.h24.buys/sells`, `dexId`, `baseToken`, `quoteToken`, `priceUsd`) + optional DefiLlama `confidence >= 0.85` reference price when present.
12. **Failure handling:** If **all** pools for a scam token are `HARD_EXCLUDE` (e.g., 1 spoofed `\$157M` one-sided pool and 0 real pools), set `totalLiquidityUsd: 0` (or `verifiedLiquidityUsd: 0`, `rawSpoofedLiquidityExcludedUsd: 157000000`), `priceUsd: null`, and surface `SPOOFED_ONE_SIDED_TVL` prominently instead of displaying `\$157M`!
13. **Edge cases:** Sole-pool quiet legitimate token (`vol24h = \$0`, `liq = \$4,000`) demotes Rule 3 to `WARN_ONLY` (`Inactive`) rather than zeroing out its existence; sole-pool `SPOOFED_ONE_SIDED_TVL` (`>=\$25k` TVL, `<\$50` vol) **stays** `HARD_EXCLUDE` (`verifiedLiquidityUsd = 0`).
14. **Security considerations:** Prevents attackers from spoofing Wallet Mirror portfolio USD value or deceiving Workers AI `LIQ-1` via a `\$10` single-sided pool mint.
15. **Dependencies:** Wave 1 (safe in parallel with `HEL-01` except `onchainPoolSwaps.ts` helper call—run immediately after `HEL-01`).
16. **Regression risks:** Check existing `dexScreenerClient.test.ts` fixtures to ensure mock pairs include realistic `volume24hUsd` (`>0.05%` of `liquidityUsd` when `TVL >= \$25k`) so synthetic healthy fixtures aren't flagged as spoofed.
17. **Test scenarios:** Matrix Cases #1, #2, #6 (`\$157M` spoofed pool on DexScreener), #7 (`Dex_steamm` wrapper), #8 (Zombie sibling), #10 (Impostor `USDC`), #11 (`>3x` price outlier).
18. **Acceptance criteria:** `fetchDexScreenerTokenLive`, `fetchDexScreenerBatchLive`, and `gatherLiveCoinEvidence` reject `100%` of spoofed/outlier/zombie-sibling pools and agree on `totalLiquidityUsd` and `priceUsd`.
19. **Expected deliverable:** Guarded `dexScreenerClient.ts`, `aiOrchestratorEdge.ts`, `onchainPoolSwaps.ts` + new unit tests in `dexScreenerClient.test.ts`.

---

### `HEL-04` — Protocol-Specific 10-State Pool Lifecycle Engine, Live Move Struct Fixes (Turbos 3-Arg, Bluefin `position_index`, Momentum `mmt_v3`) & Turbos Dec-2026 Deprecation

1. **Task ID:** `HEL-04`
2. **Priority:** `P0` (Impl: `30m` | Test: `10m`)
3. **Objective:** Fix `directPoolInspector.ts` against real Mainnet Move structs for Turbos, Bluefin, and Momentum, collapse 12 serial GraphQL POSTs into 2 aliased POSTs, fix `PAUSED` → `REAL_DEPTH` and `suiUsd === 0` → `FAKE_DEPTH_RISK`, implement the 10-state `PoolLifecycleState` classifier (§13.2), and mark Turbos Finance `DEPRECATED` (late Dec-2026 wind-down, exit window ending Feb 26, 2027) across pool, yield, and swap surfaces.
4. **Confirmed problem:** `ISS-07`.
5. **Evidence:** `directPoolInspector.ts:19-23` (2-arg Turbos filter matches `0` pools), `L101-131` (12 serial POSTs), `L171-180` (Bluefin top-level `position_index` missed), `L213, L291-299` (`PAUSED` → `REAL_DEPTH`, `suiUsd=0` → `FAKE_DEPTH_RISK`), Momentum `0x70285592...` absent; `multiDexYieldClient.ts` & `dexQuotesLive.ts` recommending Turbos.
6. **Exact repository files:**
   - `packages/sui-engine/src/live/directPoolInspector.ts`
   - `packages/sui-engine/src/live/poolIntegrityGuard.ts`
   - `packages/sui-engine/src/live/multiDexYieldClient.ts`
   - `packages/sui-engine/src/live/dexQuotesLive.ts`
   - `apps/web/src/modules/markets/YieldAndLpPanel.tsx`
7. **Relevant functions and components:** `inspectOnChainPoolsLive`, `classifyPoolLifecycleState`, `evaluatePoolIntegrity`, `fetchMultiDexYieldPoolsLive`, `YieldAndLpPanel`, `buildOfficialDexDeepLink`.
8. **Current implementation behaviour:** Misses Turbos & Momentum pools on-chain, returns `lpPositionCount: null` on all Bluefin pools, returns `REAL_DEPTH` when all pools are `PAUSED`, returns `FAKE_DEPTH_RISK` when `suiUsd === 0`, fires 12 GraphQL POSTs, and recommends Turbos for yield/swaps.
9. **Required modification:**
   - **A. Export `PoolLifecycleState` (10 exact states from §13.2) & `DEPRECATED_DEX_PROTOCOLS` (`turbos`, `suiswap`)** in `poolIntegrityGuard.ts`:
     - `ACTIVE_TRADABLE`, `ACTIVE_LOW_LIQUIDITY`, `ZERO_LIQUIDITY`, `PAUSED`, `TRADING_DISABLED`, `INACTIVE`, `MIGRATED`, `DEPRECATED`, `CLOSED_OR_REMOVED`, `UNKNOWN_UNVERIFIED`.
     - Add Turbos deprecation metadata: `{ status: 'DEPRECATED', sunsetNote: 'Turbos initiated platform wind-down in Dec 2026; LP withdrawals close Feb 26, 2027. Do not deposit or route swaps.' }`.
   - **B. Fix Live Move Structs & Batch into 2 Aliased GraphQL POSTs (`directPoolInspector.ts`):**
     - Add **Momentum (`mmt_v3`)**: `0x70285592c97965e811e0c6f98dccc3a9c2b4ad854b3594faab9597ada267b860::pool::Pool<A, B>` reading `reserve_x`, `reserve_y`, `liquidity`, `sqrt_price`.
     - Fix **Turbos 3-arg `Pool<A, B, FeeType>`**: query canonical Turbos fee tiers (`fee100bps`, `fee500bps`, `fee3000bps`, `fee10000bps`) or module struct filter `0x91bfbc38...::pool::Pool` filtered by `<CoinA, CoinB` in `type.repr`; parse `json.unlocked === false` → `TRADING_DISABLED` / `isPaused: true`, and stamp `lifecycleState = 'DEPRECATED'`.
     - Fix **Bluefin `lpPositionCount`**: parse `const rawPosIdx = json.position_index ?? pm?.position_index` so top-level `position_index` resolves accurately!
     - Collapse the `DEX × direction` queries into **2 aliased GraphQL POSTs** (`<=7` aliases per POST, well inside the `<=15` alias security limit in `HEL-07`).
   - **C. Fix `overallVerdict` & `suiUsd <= 0` Guard (`directPoolInspector.ts`):**
     - If `(quoteIsSui && (!suiUsd || suiUsd <= 0))`, set `quoteReserveUsd: null` (not `0`) and return `overallVerdict: 'UNVERIFIED_ORACLE_UNAVAILABLE'` (**never** `FAKE_DEPTH_RISK`).
     - Compute `activeTradablePools = pools.filter(p => p.lifecycleState === 'ACTIVE_TRADABLE' || p.lifecycleState === 'ACTIVE_LOW_LIQUIDITY')`. Only `activeTradablePools` may contribute to `REAL_DEPTH`! If `pools.length > 0 && activeTradablePools.length === 0`, return `PAUSED_OR_DEPRECATED_ONLY` (or `ZERO_LIQUIDITY` if all are empty).
   - **D. Exclude `DEPRECATED` Venues from Yield & Swap Recommendations:**
     - In `multiDexYieldClient.ts` & `YieldAndLpPanel.tsx`, exclude `DEPRECATED` (`Turbos`) pools from default Top Yield lists (or hide behind an off-by-default `"Show Deprecated / Winding-Down Venues"` filter with a red `Exit-Only (Closes Feb 26, 2027)` badge).
     - In `dexQuotesLive.ts`, do not select Turbos as primary swap deep-link when an active Cetus/Aftermath/Bluefin/DeepBook venue exists, and warn if sole pool is on Turbos.
10. **Expected data flow:** `2 Aliased Sui GraphQL POSTs → Exact Move Struct Decoders (Cetus, Bluefin, Turbos 3-arg, Momentum, Aftermath, FlowX) → 10-State Lifecycle Classifier → Honest Reserve Verdict & Yield/Swap Filtering`.
11. **Data-source requirements:** Sui Mainnet GraphQL `objects(filter:{type:...})`.
12. **Failure handling:** If GraphQL `object(poolAddress)` returns `null` on a direct pool lookup, classify as `CLOSED_OR_REMOVED`; if DEX struct is unknown, classify as `UNKNOWN_UNVERIFIED`.
13. **Edge cases:** Token paired solely against `USDC` (not `SUI`) still verifies `quoteReserveUsd` accurately even if `suiUsd === 0`!
14. **Security considerations:** Prevents users from depositing LP capital or routing swaps into paused or winding-down (`Turbos`) pools.
15. **Dependencies:** Wave 1/2 (independent of `HEL-01`/`HEL-02`; coordinate `poolIntegrityGuard.ts` export additions before `HEL-06`).
16. **Regression risks:** Keep existing `overallVerdict` union backwards-compatible or update all switch/equality consumers (`UniversalCheckBar.tsx`, `VerdictSummaryCard.tsx`, tests) in the same commit.
17. **Test scenarios:** §11.2 Pool Risk Matrix Cases #1, #2, #8, #9 (`Paused` ≠ `REAL_DEPTH`), #12 (Bluefin top-level `position_index = 1`), #14 (`suiUsd === 0`), plus Turbos 3-arg `DEPRECATED` & Momentum `reserve_x/y` unit tests.
18. **Acceptance criteria:** All 10 lifecycle states tested; Bluefin `lpPositionCount` non-null; Momentum & Turbos pools decoded; `<=2` GraphQL POSTs per `inspectOnChainPoolsLive` call; `0` Turbos pools recommended as active yield opportunities.
19. **Expected deliverable:** Updated `directPoolInspector.ts`, `poolIntegrityGuard.ts`, `multiDexYieldClient.ts`, `dexQuotesLive.ts`, `YieldAndLpPanel.tsx` + `directPoolInspector.test.ts`.

---

### `HEL-05` — CDES 8-Label Wallet Attribution, Common-Infra Registry, BigInt Supply Math & Honest Partial Bubble Map

1. **Task ID:** `HEL-05`
2. **Priority:** `P0` (Impl: `35m` | Test: `15m`)
3. **Objective:** Eliminate false `"Co-Funded Insider"` accusations by implementing directional outbound deployer funding checks, wiring an expanded `entityRegistry.ts`, adopting the 8 analytical wallet labels + categorical confidence + `evidenceTxDigest` explainability (§12.2), fixing `BigInt` supply precision, and making `HolderDistributionBar` and `HolderBubbleClusterCanvas` `100%` honest on partial/unknown supply coverage and 0-balance creator anchors.
4. **Confirmed problem:** `ISS-06`, `ISS-08` (Bubble Map `<80%` & 0-balance creator edge loss).
5. **Evidence:** `holderAndLpForensics.ts:221-265, 276, 378`; `entityRegistry.ts` (unwired); `HolderDistributionBar.tsx:20-26`; `HolderBubbleClusterCanvas.tsx:315`.
6. **Exact repository files:**
   - `packages/sui-engine/src/live/entityRegistry.ts`
   - `packages/sui-engine/src/live/holderAndLpForensics.ts`
   - `apps/web/src/components/HolderDistributionBar.tsx`
   - `apps/web/src/modules/shield/HolderBubbleClusterCanvas.tsx`
7. **Relevant functions and components:** `lookupKnownSuiEntity`, `isKnownInfraOrRouterAddress`, `inspectCoinHoldersAndLpLive`, `HolderDistributionBar`, `HolderBubbleClusterCanvas`.
8. **Current implementation behaviour:** Every address in `balanceChanges` of deployer's oldest 15 txs becomes `deployerCoFunded: true`; `entityRegistry.ts` is unused; `isPool` is counted in `deployerSharedFunderCount` and insider bar; `HolderDistributionBar` plots `shareOfSamplePct` (`100%`); `HolderBubbleClusterCanvas` hides `PARTIAL SAMPLE` for `80%–99.9%` coverage and `sample_only` tokens, and drops 0-balance deployers.
9. **Required modification:**
   - **A. Expand & Wire `entityRegistry.ts`:** Add normalized lookup helpers `lookupKnownEntity(addr)` and `isCommonInfraTypeOrAddress(addr, ownerStructType?)` covering Sui System (`0x3`), Bridge/Wormhole packages, Cetus/Bluefin/Turbos/Aftermath/DeepBook/FlowX/Momentum routers & global configs, Suilend/NAVI/Scallop lending reserves, Enoki/Shinami gas-sponsor patterns, launchpad factories (`move_pump` / `hop`), and Wellspring/DeepBook treasuries.
   - **B. Directional Deployer Funding & 8-Label Attribution (`holderAndLpForensics.ts`):**
     - In the deployer's oldest 15 outbound txs query, also request `transactionBlock { kind { __typename ... on ProgrammableTransactionBlock { transactions(first: 20) { nodes { __typename ... on MoveCallTransaction { package module function } } } } } }` (1 lightweight extra selection in the same GraphQL query!).
     - Classify a tx as a **DEX / Infra Interaction Tx** if any `MoveCallTransaction` calls `swap*`, `add_liquidity*`, `create_pool*`, `stake*`, `claim*`, or a known DEX/bridge/lending package.
     - Only assign **`DEPLOYER_FUNDED` (`Deployer-Funded Wallet`, `Strong Heuristic`)** to recipient `R` when:
       1. `R !== deployer`, `!isPool(R)`, and `!lookupKnownEntity(R)`;
       2. Tx is **not** a DEX / Infra Interaction Tx; and
       3. Either **(Gas Funding):** `deployer` `0x2::sui::SUI` delta `<= -20,000,000n` (`-0.02 SUI`) AND `R` `0x2::sui::SUI` delta `>= 10,000,000n` (`+0.01 SUI`, defeating `<0.005 SUI` dust poisoning!), OR **(Direct Off-Market Token Split):** `deployer` `Coin<T>` delta `< 0n` AND `R` `Coin<T>` delta `> 0n`.
       4. Record `relationshipExplanation: { label, evidenceTier, reasonSummary, evidenceTxDigest: tx.digest, assetType, caveat: 'Heuristic funding/transfer link; does not prove single-entity control.' }`.
     - Populate all **8 analytical labels** (§12.2): `VERIFIED_ENTITY`, `PROTOCOL_POOL_INFRA`, `CREATOR_PUBLISHER`, `DEPLOYER_FUNDED`, `COORDINATED_CLUSTER_CANDIDATE`, `BEHAVIOURALLY_SIMILAR`, `INDEPENDENT_HOLDER`, `UNKNOWN_UNATTRIBUTED`. Keep `deployerCoFunded = (label === 'DEPLOYER_FUNDED')` and compute `deployerSharedFunderCount` strictly across `label === 'DEPLOYER_FUNDED'` (never `isPool` or `CREATOR_PUBLISHER`).
   - **C. Exact `BigInt` Supply Math (`holderAndLpForensics.ts:276`):** Compute percentages via `(holderRawBigInt * 1_000_000n) / totalSupplyBigInt` → `Number(ppm) / 10_000` so tokens with `> 2^{53}-1` raw units (`u64` max `1.84 × 10^{19}`) suffer zero precision loss.
   - **D. Honest `HolderDistributionBar.tsx`:** When `supplyBasis === 'exact_total_supply'`, size every segment by `shareOfTotalSupplyPct` (excluding `PROTOCOL_POOL_INFRA` and `VERIFIED_ENTITY` from insider red/amber segments—give `Pools / Vaults` its own distinct slate/cyan segment!) and render an explicit hatched gray **`Uncovered Supply (${(100 - sampledPct).toFixed(1)}%)`** segment whenever `sampledPct < 99.9%`. When `supplyBasis === 'sample_only'`, label the bar header **`Share of Sampled Coins Only (Total Supply Unverified)`**.
   - **E. Honest `HolderBubbleClusterCanvas.tsx`:**
     - Show `PARTIAL SAMPLE (${coverage.toFixed(1)}% OF TOTAL SUPPLY)` whenever `isRealSupply && coverage < 99.9`, and show `SAMPLE ONLY (TOTAL SUPPLY UNVERIFIED)` whenever `!isRealSupply`.
     - Whenever `deployer` is known and `>=1` `DEPLOYER_FUNDED` holder exists—even if `deployer` currently holds `0` tokens—inject a pinned center/anchor node `Creator (0% Held)` so dashed provenance link edges and hover `evidenceTxDigest` tooltips are always visible!
10. **Expected data flow:** `Sui GraphQL Coin<T> + suix_getTotalSupply + Deployer Outbound Txs (MoveCalls + BalanceChanges) + entityRegistry → 8-Label Attribution with evidenceTxDigest → BigInt % → Honest Distribution Bar & Bubble Map`.
11. **Data-source requirements:** Public Sui Mainnet GraphQL & JSON-RPC (`suix_getTotalSupply`), static `entityRegistry.ts`.
12. **Failure handling:** If `deployer` cannot be resolved (e.g., genesis system coin or pruned tx), set non-pool holders to `UNKNOWN_UNATTRIBUTED` / `INDEPENDENT_HOLDER` with caveat `"Creator address unavailable — funding lineage not evaluated"`.
13. **Edge cases:** `u64` max supply (`18,446,744,073,709,551,615` raw units), `0`-balance creator who distributed `60%` to 4 wallets, `1,000 MIST` dust spam, launchpad factory publisher.
14. **Security considerations:** Eliminates defamatory false-positive accusations against legitimate Sui protocols and traders while catching real creator genesis splits with cryptographic `txDigest` proof.
15. **Dependencies:** Wave 2 (independent of `HEL-01`..`HEL-04`).
16. **Regression risks:** Preserve backwards-compatible fields on `HolderForensicsReport` (`deployerCoFunded`, `deployerConcentrationPct`) alongside new `relationshipLabel`, `relationshipExplanation`, `deployerFundedSupplyPct` fields.
17. **Test scenarios:** All **12 Mandatory CDES Negative & Positive Test Cases** (§12.3).
18. **Acceptance criteria:** `12/12` §12.3 tests pass; `PARTIAL SAMPLE` displays for `<99.9%` and `sample_only`; `HolderDistributionBar` never scales a `40%` partial sample to `100%` of total supply.
19. **Expected deliverable:** Updated `entityRegistry.ts`, `holderAndLpForensics.ts`, `HolderDistributionBar.tsx`, `HolderBubbleClusterCanvas.tsx` + `holderAndLpForensics.test.ts`.

---

### `HEL-06` — Cross-Module Verdict Alignment (`$DEEP` `ProtectedTreasury`, `DenyCap` Parity, Rule 8 Quote-vs-Execution Split, Rule 9 LP-vs-Supply Split & Share Card Sync)

1. **Task ID:** `HEL-06`
2. **Priority:** `P0` (Impl: `25m` | Test: `10m`)
3. **Objective:** Eliminate every verdict contradiction across `UniversalCheckBar`, `VerdictSummaryCard`, `shareCardPng`, `AiInterrogationCard` (`aiOrchestratorEdge`), and `agentExecutionGraph`, while calibrating Rule 8 (quote asymmetry vs confirmed execution lock) and Rule 9 (LP concentration vs creator supply concentration).
4. **Confirmed problem:** `ISS-06` (Rule 9 escalation), `ISS-08`.
5. **Evidence:** `aiOrchestratorEdge.ts:603-605`; `agentExecutionGraph.ts:175, 232`; `tokenIntegrityRules.ts:95-160`; `UniversalCheckBar.tsx:644-650, 865-875`; `VerdictSummaryCard.tsx`; `shareCardPng.ts`.
6. **Exact repository files:**
   - `apps/web/worker/aiOrchestratorEdge.ts`
   - `packages/sui-engine/src/agents/agentExecutionGraph.ts`
   - `apps/web/src/lib/tokenIntegrityRules.ts`
   - `apps/web/src/modules/shield/UniversalCheckBar.tsx`
   - `apps/web/src/modules/shield/VerdictSummaryCard.tsx`
   - `apps/web/src/lib/shareCardPng.ts`
8. **Current implementation behaviour:** `aiOrchestratorEdge` flags `$DEEP` `ProtectedTreasury` as mutable `PRIVILEGED_CAUTION`; `agentExecutionGraph` treats active `DenyCap` as mild `CAUTION`; Rule 8 brands quote-only missing reverse routes as `"Exit Blocked / Honeypot Risk (AVOID)"`; Rule 9 sums `deployerPct + broken coFundedPct` into `"AVOID — Concentrated LP / Creator"`.
7. **Relevant functions and components:** `gatherLiveCoinEvidence`, `independentVerifier`, `runAgentExecutionGraph`, `evaluateTokenIntegrityRules`, `UniversalCheckBar`, `VerdictSummaryCard`, `renderVerdictShareCardPng`.
9. **Required modification:**
   - **A. `$DEEP` 3-Hop `ProtectedTreasury` Parity (`aiOrchestratorEdge.ts`):** When `TreasuryCap` `ownerKind === 'ObjectOwner'` (or wrapped parent object), walk up to 3 parent `object(address: $parentOwner)` hops via GraphQL matching `0x0*2::coin::ProtectedTreasury` (mirroring `deepCoinSecurity.ts:716-777`) so `CAP-1` resolves to `IMMUTABLE_LOCKED (ProtectedTreasury)` with `0` mismatch against Section A.
   - **B. `DenyCap` Freeze Parity (`agentExecutionGraph.ts`):** Treat active mutable `DenyCap` / regulated freeze authority as high-risk `FREEZE_AUTHORITY_ACTIVE` (never emitting `"Safe to simulate swaps"` without prominent freeze warning aligned with `UniversalCheckBar` and `aiOrchestratorEdge`).
   - **C. Rule 8 Surgical Calibration (`tokenIntegrityRules.ts`, `UniversalCheckBar.tsx`):**
     - **Case 1 (`CONFIRMED_EXECUTION_RESTRICTION` → RED `AVOID`):** Active `DenyCap` global pause, validator `dryRun` execution abort on transfer/sell, or verified bytecode transfer-block pattern.
     - **Case 2 (`QUOTE_ROUTE_ASYMMETRY` → AMBER `CAUTION / WARN_ONLY`):** `roundTripQuoteTest.isQuoteOnly === true` where `buySucceeded && (!sellSucceeded || retentionPct < 50)` **without** bytecode/DenyCap lock. Pill text: `"Quote Asymmetry (Quote-Only)"` — explanation: *"1-SUI aggregator quote found no reverse route or >50% slippage; verify pool depth before swapping (not a confirmed bytecode lock)."*
   - **D. Rule 9 Surgical Split (`tokenIntegrityRules.ts`, `UniversalCheckBar.tsx`):**
     - **Sub-rule 9A (`SINGLE_LP_CONCENTRATION`):** `minActivePoolLpPositions === 1 && activeLiquidityUsd >= 1000` → Amber `CAUTION` (`"Single-LP Pool (1 LP position controls liquidity)"`), escalating to `AVOID` only if combined with spoofed/fake depth or creator holding `>=50%` of supply.
     - **Sub-rule 9B (`CREATOR_SUPPLY_CONCENTRATION`):** Uses `creatorDirectPct + verifiedDeployerFundedPct` (from `HEL-05`, excluding pools, `Verified Entity`, and `Infrastructure`!). `>= 35%` → Amber `CAUTION` (`"High Creator / Deployer-Funded Supply (${pct}%)"` with `Strong Heuristic` qualifier if `deployerFundedPct > 0`), escalating to `AVOID` only when `creatorDirectPct >= 50%` alongside mutable `TreasuryCap`/`UpgradeCap` or single-LP pool. Never label holder supply concentration as `"Concentrated LP"`!
   - **E. Lifecycle & Share Card Sync (`UniversalCheckBar.tsx`, `VerdictSummaryCard.tsx`, `shareCardPng.ts`):** Surface `PAUSED` and `DEPRECATED` (Turbos wind-down) pills prominently in `VerdictSummaryCard` and exported Share Card PNGs.
10. **Expected data flow:** `Consistent Cap + Lifecycle + Rule 8 + Rule 9 Signals → Unified Verdict across Check Bar, VerdictSummaryCard, Share PNG, Swarm Graph, and Edge AI Squad`.
11. **Data-source requirements:** Outputs from `deepCoinSecurity.ts`, `HEL-03`, `HEL-04`, and `HEL-05`.
12. **Failure handling:** When round-trip quote times out or network fails (`buySucceeded === false && sellSucceeded === false`), classify Rule 8 as `UNVERIFIED_QUOTE_UNAVAILABLE` (neutral info pill, `0` risk penalty).
13. **Edge cases:** `$DEEP` (`ProtectedTreasury`), `$USDC` (Circle regulated `DenyCap` — clearly labeled `Regulated Stablecoin Freeze Authority`, not "rug honeypot"!), thin legitimate CLOB-only token, Turbos-only deprecated token.
14. **Security considerations:** Preserves hard `AVOID` warnings on genuine `FAKE_DEPTH_RISK`, spoofed TVL, active malicious `TreasuryCap` + `DenyCap` combos, and confirmed execution locks.
15. **Dependencies:** **Wave 3** — runs **after** `HEL-03`, `HEL-04`, and `HEL-05` so all inputs (`dexScreenerClient`, `PoolLifecycleState`, `deployerFundedSupplyPct`) are ready.
16. **Regression risks:** Update `tokenIntegrityRules.test.ts` and `shareCardPng` tests for refined Rule 8 / Rule 9 pill titles.
17. **Test scenarios:** `$DEEP` end-to-end cap parity test; `$USDC` regulated `DenyCap` test; Pool Risk Matrix Cases #9, #12, #13a, #13b.
18. **Acceptance criteria:** `0` contradictions between `UniversalCheckBar`, `VerdictSummaryCard`, `shareCardPng`, `agentExecutionGraph`, and `AiInterrogationCard`.
19. **Expected deliverable:** Updated `aiOrchestratorEdge.ts`, `agentExecutionGraph.ts`, `tokenIntegrityRules.ts`, `UniversalCheckBar.tsx`, `VerdictSummaryCard.tsx`, `shareCardPng.ts` + unit tests.

---

### `HEL-07` — 1,000-User Concurrency Hardening (Tiered NAT Rate Limiter, `inflow-batch` Single-Flight Coalescing, `caches.default` L1 Cache, GraphQL Alias Cap & Visibility-Aware Polling)

1. **Task ID:** `HEL-07`
2. **Priority:** `P1` (Impl: `25m` | Test: `10m`)
3. **Objective:** Make Glacier resilient under 1,000 simultaneous users (including 25+ users on shared conference NAT Wi-Fi), protect Cloudflare Free-tier KV write quotas, prevent `/api/edge/sui-graphql` alias amplification, and pause background tab polling.
4. **Confirmed problem:** `ISS-10`, `ISS-11` (GraphQL proxy alias/depth cap).
5. **Evidence:** `apps/web/worker/index.ts:154, 1143-1180, 1548-1595, 2595-2790`; `DeepBookModule.tsx:921`; `LiquidationIntelPanel.tsx:419`; `AmmCoinDepthPanel.tsx`.
6. **Exact repository files:**
   - `apps/web/worker/index.ts`
   - `apps/web/src/modules/deepbook/DeepBookModule.tsx`
   - `apps/web/src/modules/markets/LiquidationIntelPanel.tsx`
   - `apps/web/src/modules/shield/AmmCoinDepthPanel.tsx`
7. **Relevant functions and components:** `checkPublicRateLimit`, `/api/edge/sui-graphql`, `/api/edge/market/inflow-batch`, `cachedCoalescedUpstreamJson`, `DeepBookModule`, `LiquidationIntelPanel`, `AmmCoinDepthPanel`.
8. **Current implementation behaviour:** Flat `120 req/60s` per IP blocks `>8–10` NAT users; `inflow-batch` duplicates upstream calls across simultaneous cache misses and writes KV per pool on every miss; `/api/edge/sui-graphql` allows unlimited field aliases in `<12 KB`; `/markets` intervals run forever in hidden tabs.
9. **Required modification:**
   - **A. Tiered Route-Bucket IP Rate Limiter (`index.ts`):** Separate rate-limit buckets by `(clientIp, bucket)`:
     - `market_read` (`/api/edge/market/*`, `/api/edge/intel/perps`, `/api/edge/health`): **`360 req / 60s`** per IP.
     - `graphql_rpc` (`/api/edge/sui-graphql`): **`90 req / 60s`** per IP (note `HEL-04` reduced `/check` pool inspection from 12 POSTs to 2 POSTs!).
     - `compute_heavy` (`/api/edge/ai/*`, `/api/edge/walrus/upload`, `/api/edge/intel/url-audit`): **`18 req / 60s`** per IP.
   - **B. Single-Flight Per-Pool Coalescing & L1 `caches.default` Cache (`index.ts`):**
     - Add `const inflightPoolInflow = new Map<string, Promise<PoolInflowEntry>>()` in `inflow-batch` so concurrent requests for the same `poolAddress` await one shared Promise.
     - Check `caches.default` (`CacheStorage` PoP L1 cache, guarded for Node/Vitest where `caches` may be undefined) before `GLACIER_KV` on `cachedCoalescedUpstreamJson` and `inflow-batch`, and only write `GLACIER_KV.put` when `caches.default` missed AND existing KV entry is absent or `>600s` old (slashing free-tier KV writes by `>85%`).
   - **C. GraphQL Alias & Depth Guard (`index.ts` `/api/edge/sui-graphql`):**
     - Write deterministic helper `validateReadOnlyGraphqlQuery(query: string): { ok: boolean; reason?: string }`: strip `#...` line comments and `"..."` / `"""..."""` string literals; reject `/\b(mutation|subscription)\b/i` (`403`); track `parenDepth` `(...)` and `braceDepth` `{...}`; reject `maxBraceDepth > 12` (`400`); count `:` tokens **only when `parenDepth === 0`** (field aliases `a1: object(...)`, ignoring `($addr: SuiAddress!)` variable definitions and `filter: { type: ... }` input arguments inside parentheses or input objects—specifically count `identifier : identifier` inside selection sets where `inputBraceDepth === 0` or cap total selection aliases `<= 16`) (`400 Bad Request`). *(Tip: distinguishing field aliases cleanly: in GraphQL, input object `{ key: val }` only occurs inside `(...)` arguments (`parenDepth > 0`)! Outside `(...)` (`parenDepth === 0`), `:` **only** occurs in field aliases `alias: field` and fragment `... on Type` (which has no `:`)! Verify `parenDepth === 0` → `100%` exact field-alias counter!)*
   - **D. Visibility-Aware Frontend Polling (`DeepBookModule.tsx`, `LiquidationIntelPanel.tsx`, `AmmCoinDepthPanel.tsx`):** Skip timer ticks when `typeof document !== 'undefined' && document.visibilityState === 'hidden'`, and trigger an immediate refresh on `visibilitychange` back to `'visible'` if `Date.now() - lastFetchAt > 15_000`.
10. **Expected data flow:** `Request → Tiered IP Bucket → L1 caches.default → Single-Flight Isolate Coalescer → Validated Upstream Fetch`.
11. **Data-source requirements:** Existing Worker bindings (`GLACIER_KV` + runtime `caches.default`).
12. **Failure handling:** Return standard `429` JSON with `Retry-After` header on bucket exhaustion; return `400` `{ error: 'GRAPHQL_QUERY_COMPLEXITY_EXCEEDED' }` when aliases `> 16` or depth `> 12`.
13. **Edge cases:** GraphQL inline fragments `... on MoveObject { contents { ... } }` (`no :`), GraphQL variables `query ($a: SuiAddress!, $b: Int)` (`parenDepth === 1`, ignored!), GraphQL filter args `objects(filter: { type: "0x2::coin::Coin" })` (`parenDepth === 1`, ignored!).
14. **Security considerations:** Closes the `<12 KB` 100-alias GraphQL amplification DoS vector without false-blocking any legitimate Glacier query.
15. **Dependencies:** **Wave 2** — edits `apps/web/worker/index.ts` **sequentially after `HEL-01`** finishes.
16. **Regression risks:** Test every GraphQL query string in `packages/sui-engine` and `apps/web/worker` against `validateReadOnlyGraphqlQuery` in a Vitest test to prove **`0` false positives** on Glacier's own queries!
17. **Test scenarios:** `scripts/verify-edge-concurrency.mjs` Scenarios A, B, C (§15.2) + unit test running `validateReadOnlyGraphqlQuery` on all repo queries + malicious 50-alias amplification payload + comment-wrapped `# safe\nmutation { ... }`.
18. **Acceptance criteria:** All Glacier queries pass `validateReadOnlyGraphqlQuery`; `>16`-alias & `mutation` payloads are blocked; `200`-request concurrency stampede coalesces to `1` upstream fetch per pool; hidden tabs stop polling.
19. **Expected deliverable:** Hardened `apps/web/worker/index.ts`, visibility-gated `DeepBookModule.tsx` / `LiquidationIntelPanel.tsx` / `AmmCoinDepthPanel.tsx`, and `scripts/verify-edge-concurrency.mjs`.

---

### `HEL-08` — Wellspring Multi-Asset Treasury & Executed-Receipt Guard, Dynamic `txForensics` Decimals & Multi-Chunk Rent Reclaim Isolation

1. **Task ID:** `HEL-08`
2. **Priority:** `P1` (Impl: `25m` | Test: `10m`)
3. **Objective:** Fix the remaining numerical precision and state-integrity bugs in Wellspring Treasury (`ISS-09`), Transaction Digest Forensics (`ISS-11`), and Storage Rent Reclaim (`ISS-12`).
4. **Confirmed problem:** `ISS-09`, `ISS-11` (`txForensics` decimals), `ISS-12`.
5. **Evidence:** `waterDonationLive.ts:107-111`; `WellspringModule.tsx:218`; `txForensics.ts:44-48`; `incineratorPtb.ts:404-417`; `IncineratorPanel.tsx:254`.
6. **Exact repository files:**
   - `packages/sui-engine/src/live/waterDonationLive.ts`
   - `apps/web/src/modules/wellspring/WellspringModule.tsx`
   - `packages/sui-engine/src/live/txForensics.ts`
   - `packages/sui-engine/src/live/presignFirewall.ts`
   - `apps/web/src/lib/incineratorPtb.ts`
   - `apps/web/src/modules/incinerator/IncineratorPanel.tsx`
7. **Relevant functions and components:** `fetchWellspringTreasuryLive`, `WellspringModule`, `inspectTxDigestLive`, `inferDecimals`, `buildIncineratorPtbChunks`, `dryRunIncineratorBatches`.
8. **Current implementation behaviour:** Treasury queries only `SUI`/`LOFI`/`USDC` and allows `Estimate Cert` to persist unexecuted donations; `txForensics.ts` guesses `9` decimals for every coin except `USDC/USDT/DEEP`; `incineratorPtb.ts` uses `100%` instead of `99.99%` on empty Kiosk rebates and skips bad-object isolation on multi-chunk wallets.
9. **Required modification:**
   - **A. Multi-Asset Treasury & Executed-Only Receipts (`waterDonationLive.ts`, `WellspringModule.tsx`):**
     - Replace hardcoded 3-coin GraphQL query with `address(address: $treasury) { balances(first: 50) { nodes { coinType { repr } totalBalance } } }`.
     - Fetch `CoinMetadata` (`decimals`, `symbol`) for all non-zero `coinType`s via `getManyCoinMetadataLive`, price them via guarded `fetchDexScreenerBatchLive` (`HEL-03`), expose both priced assets and unpriced holdings (`usdValue: null`, exact token balance shown), and tag USD values `"Valued at current spot reference"`.
     - In `WellspringModule.tsx`, make `Estimate Cert` render a local ephemeral `SIMULATED PREVIEW (NOT EXECUTED ON-CHAIN)` preview card—**never** call `recordDonation()` or `pinArtifact()` unless an actual Mainnet wallet transaction returned a non-empty `txDigest` with confirmed success!
   - **B. Real On-Chain Decimals in `txForensics.ts` (& `presignFirewall.ts`):**
     - Replace `inferDecimals` guesswork in `inspectTxDigestLive` (and any dry-run balance delta formatter in `presignFirewall.ts`) with `await getManyCoinMetadataLive(uniqueCoinTypes)`. When `metadata?.decimals` is resolved, format exact decimal amount; when `metadata` is absent on-chain, return `decimals: null` and format as `"<rawAmount> raw units (decimals unverified)"`—**never** guess `9`!
   - **C. Kiosk `99.99%` Rebate & Per-Chunk Dry-Run Isolation (`incineratorPtb.ts`, `IncineratorPanel.tsx`):**
     - Apply `refundMist9999(BigInt(ek.storageRebateMist))` to empty Kiosks in `incineratorPtb.ts:404-417`.
     - In `IncineratorPanel.tsx:254` (`dryRunIncineratorBatches`), invoke `dryRunIncineratorWithIsolation` for **each** chunk (`for (const chunk of chunks)`) with a max retry cap so a single frozen/DenyList coin inside a `>360`-object wallet is isolated cleanly without failing the entire multi-batch dry-run.
10. **Expected data flow:** `On-chain GraphQL balances + getManyCoinMetadataLive + Validator DryRun → Exact Decimal / MIST / Executed-Only Outputs`.
11. **Data-source requirements:** Sui Mainnet GraphQL (`address.balances`, `coinMetadata`) and JSON-RPC (`dryRunTransactionBlock`).
12. **Failure handling:** Unpriced treasury tokens show exact token quantity + `"USD price unavailable"`; unverified coin decimals show raw units; isolated bad incinerator objects appear in `quarantinedObjects` list with reason.
13. **Edge cases:** `BLUB` (`2` decimals), `FUD` (`5` decimals), `wWAL` (`9` decimals), empty `Kiosk` (`999,900` of `1,000,000 MIST` refunded), `450`-coin wallet with `1` frozen regulated coin in chunk #1.
14. **Security considerations:** Prevents fake donation certificates from being pinned or displayed as executed charity transfers.
15. **Dependencies:** Wave 2/3 (`waterDonationLive.ts` benefits from `HEL-03`'s guarded `fetchDexScreenerBatchLive`).
16. **Regression risks:** Check `txForensics.test.ts` and `suiIncinerator.test.ts` for any synchronous mock assumptions on `getManyCoinMetadataLive`.
17. **Test scenarios:** Unit tests for 5-asset treasury (`incl. wWAL + unpriced token`), `Estimate Cert` zero-persistence check, `txForensics` `BLUB` (`dec=2`) + unknown-metadata formatting, Kiosk `9999` bps math, and 2-chunk isolation.
18. **Acceptance criteria:** `0` guessed `9`-decimal fallbacks; `0` unexecuted donation receipts persisted; Kiosk rebate matches `99.99%`; multi-chunk dry-run isolates bad objects.
19. **Expected deliverable:** Updated `waterDonationLive.ts`, `WellspringModule.tsx`, `txForensics.ts`, `presignFirewall.ts`, `incineratorPtb.ts`, `IncineratorPanel.tsx` + tests.

---

### `HEL-09` — Lockfile `wrangler` Pinning & Documentation Truth Sync

1. **Task ID:** `HEL-09`
2. **Priority:** `P2` (Impl: `10m` | Test: `5m`)
3. **Objective:** Pin `wrangler` in `apps/web/package.json` + `package-lock.json` for deterministic builds (`ISS-13`) and update `HANDOFF.md` so every architectural description matches verified reality (`0` overstated multi-hop flow replay claims, accurate `<99.9%` partial sample & 4-tier provenance documentation, Turbos Dec-2026 deprecation note).
4. **Confirmed problem:** `ISS-13`, `ISS-14` (honest capability statement), Section 5 handoff discrepancies.
5. **Evidence:** `apps/web/package.json`, `package-lock.json`, `HANDOFF.md`.
6. **Exact repository files:**
   - `apps/web/package.json`
   - `package-lock.json`
   - `HANDOFF.md`
7. **Relevant functions and components:** Workspace dependency manifest and engineering handoff documentation.
8. **Current implementation behaviour:** `wrangler` is unlocked; `HANDOFF.md` slightly overstates 4-tier metric equivalence and `<100%` partial badge behavior prior to `HEL-01`..`HEL-08`.
9. **Required modification:**
   - Check `npx wrangler --version` locally, add that exact tested semver range to `apps/web/package.json` `devDependencies`, run `npm install --package-lock-only` (or standard `npm install` verifying `0` unexpected dependency upgrades), and re-run `npm audit --omit=dev --audit-level=high`.
   - Sync `HANDOFF.md` with the post-`HEL-01`..`HEL-08` technical truth, preserving all historical on-chain proofs (`BJSpWr6B...`, `7VtBdM8b...`, Walrus `l0G5MNFQ...`) and all Track B / Experimental / Enclave / Simulated Red-Team safety labels intact.
10. **Expected data flow:** Deterministic CLI toolchain & truthful submission documentation.
11. **Data-source requirements:** Local npm registry metadata.
12. **Failure handling:** If `npm install` fails offline or hits Windows `workerd` file-lock, document exact `wrangler` version and restore clean `package-lock.json` rather than leaving partial lock state.
13. **Edge cases:** Windows path with space (`"c:\Users\tgbak\lofi hackathon"`).
14. **Security considerations:** `npm audit --omit=dev --audit-level=high` must remain `0` vulnerabilities.
15. **Dependencies:** Wave 3 (after `HEL-01`..`HEL-08` code changes complete).
16. **Regression risks:** Minimal.
17. **Test scenarios:** `npm ls wrangler`; `npm audit --omit=dev --audit-level=high`; `npm run build`.
18. **Acceptance criteria:** Locked `wrangler` version, `0` prod vulnerabilities, `HANDOFF.md` 100% aligned with code.
19. **Expected deliverable:** Updated `apps/web/package.json`, `package-lock.json`, `HANDOFF.md`.

---

### `HEL-10` — Independent End-to-End Verification, Concurrency Stress Harness & Release Gate Suite

1. **Task ID:** `HEL-10`
2. **Priority:** `P0` Release Gate (Impl of missing test fixtures: `10m` | Full Verification Execution: `15m`, following `50m` cumulative per-task testing = `1h 05m` total testing budget)
3. **Objective:** Prove every single fix across `HEL-01`..`HEL-09` from raw upstream source → backend normalization → UI state, execute the 14-case Pool Risk Matrix, 12-case CDES Negative/Positive Matrix, 10-case Provider Failover Matrix, 3-scenario Concurrency Stress Harness, live cross-check suite, bundle build, anti-fake-fallback check, zero-rule-leak check, and secret scan.
4. **Confirmed problem:** End-to-end verification mandate (Prompt Sections 13, 17, 19 & `USER_WORKING_GUIDE.md` §12).
5. **Evidence:** `docs/evidence/cross_check_report.json`, `scripts/no-fake-fallbacks-check.mjs`, `scripts/secret-scan.mjs`, `scripts/verify-zero-rule-leak.mjs`, Vitest suites.
6. **Exact repository files:**
   - `packages/sui-engine/src/__tests__/poolIntegrityGuard.test.ts`
   - `packages/sui-engine/src/__tests__/directPoolInspector.test.ts`
   - `packages/sui-engine/src/__tests__/holderAndLpForensics.test.ts`
   - `packages/sui-engine/src/__tests__/dexScreenerClient.test.ts`
   - `apps/web/src/__tests__/workerMarketFailover.test.ts`
   - `scripts/verify-edge-concurrency.mjs`
   - `docs/evidence/cross_check_report.json` (refreshed read-only verification report)
7. **Relevant functions and components:** Full test, build, security, and live parity verification pipeline.
8. **Current implementation behaviour:** `346` unit tests and `26/26` cross-checks pass on happy-path seeded tokens, missing unseeded token fallbacks, DexScreener spoofed pools, Turbos/Bluefin/Momentum struct parity, `$DEEP` AI cap parity, and CDES false-positive negative cases.
9. **Required modification:** Execute and verify all test matrices and gates listed in **Section 21**; fix any failing assertion or typecheck/build regression before declaring completion; do **not** push or deploy unless explicitly instructed by the user's execution prompt.
10. **Expected data flow:** `Raw Sui Mainnet / Mocked Failure Fixtures → Engine & Worker Handlers → Normalized Outputs → UI Component Assertions → Verified Evidence Report`.
11. **Data-source requirements:** Read-only Sui Mainnet GraphQL/RPC + deterministic local failure mocks (`429`, `500`, timeout, malformed JSON, stale KV).
12. **Failure handling:** Any skipped or failing gate must be fixed or reported bluntly as `FAILED` / `BLOCKED`—never masked.
13. **Edge cases:** Windows PowerShell 5.1 space-in-path handling (`webcrack`, `vitest`, `tsc`).
14. **Security considerations:** Run `node scripts/secret-scan.mjs` and `node scripts/verify-zero-rule-leak.mjs` as final gates; never touch `.env`.
15. **Dependencies:** **Wave 4 (Final Gate)** — runs after `HEL-01`..`HEL-09`.
16. **Regression risks:** None (verification gate).
17. **Test scenarios:** Complete **Section 21** Verification Plan (`14` Pool Risk + `12` CDES + `10` Provider Failover + `3` Concurrency + live Mainnet read-only parity + build/security scans).
18. **Acceptance criteria:** `100%` pass across TypeScript `tsc`, Vite production build, all Vitest suites (`385+` tests), `verify-edge-concurrency.mjs`, `no-fake-fallbacks-check.mjs`, `secret-scan.mjs`, and `verify-zero-rule-leak.mjs`.
19. **Expected deliverable:** Passing verification logs and updated `docs/evidence/cross_check_report.json`.

---

### `HEL-OPT-11` *(Optional Stretch — Attempt ONLY if `HEL-01`..`HEL-10` Pass with `>=45m` Spare Budget)* — Bounded 20-Tx Wallet Coin-Flow Timeline

1. **Task ID:** `HEL-OPT-11`
2. **Priority:** `P2` Optional Stretch (Impl: `25m` | Test: `10m`)
3. **Objective:** Add a zero-cost, bounded `"Recent 20-Tx Coin Flow Timeline"` collapsible drawer inside `WalletMirrorCard.tsx` showing chronological net coin deltas (`+/-` with verified `CoinMetadata` decimals, counterparty/protocol label from `entityRegistry.ts`, and clickable Suiscan tx digest) for the inspected wallet.
4. **Confirmed problem:** `ISS-14` (`§10.8` missing multi-tx flow view).
5. **Evidence:** `WalletMirrorCard.tsx`, `txForensics.ts`.
6. **Exact repository files:** `packages/sui-engine/src/live/txForensics.ts`, `apps/web/src/modules/shield/WalletMirrorCard.tsx`.
7. **Relevant functions and components:** `fetchBoundedWalletFlowTimelineLive`, `WalletMirrorCard`.
8. **Current implementation behaviour:** `WalletMirrorCard` displays aggregate 30-tx archetype counts and current holdings, without chronological per-tx asset flow rows.
9. **Required modification:** Query `transactions(filter: { affectedAddress: $addr }, last: 20)` with `effects.balanceChanges` + `timestamp`, resolve decimals via `getManyCoinMetadataLive`, tag known DEX/protocol packages via `entityRegistry.ts`, and display a clean chronological list explicitly badged **`Bounded Sample: Latest 20 Transactions (Not Full Chain History)`**.
10. **Expected data flow:** `Sui GraphQL transactions(last:20) → getManyCoinMetadataLive → Chronological Delta Rows`.
11. **Data-source requirements:** Public Sui Mainnet GraphQL (`1` query on drawer expand, lazy-loaded!).
12. **Failure handling:** On RPC timeout, display `"Flow timeline temporarily unavailable"` without affecting `WalletMirrorCard` holdings.
13. **Edge cases:** Unverified coin metadata → display raw units; `>20` historical txs → show `"Showing latest 20 transactions"` disclosure.
14. **Security considerations:** Lazy-load on user click only so cold `/check` scans add `0` extra RPC calls.
15. **Dependencies:** Strictly after `HEL-01`..`HEL-10` are `100%` green.
16. **Regression risks:** Low (isolated lazy drawer).
17. **Test scenarios:** Unit test with 3 chronological swap/transfer txs (`SUI`, `USDC`, `BLUB`).
18. **Acceptance criteria:** Exact decimal deltas, clickable tx digests, explicit 20-tx sample boundary badge, `0` extra RPC calls on initial page load.
19. **Expected deliverable:** Optional flow drawer in `WalletMirrorCard.tsx` + unit test.

---

## 20. Dependency graph

```mermaid
flowchart TD
  subgraph Wave1["Wave 1 — Core Backend & Engine Foundations (Parallel Across Disjoint Files)"]
    H1["HEL-01: Worker 4-Tier Failover, Dynamic Swap Decimals & Provenance (worker/index.ts, onchainPoolSwaps.ts, nativeAmmDirectory.ts)"]
    H4["HEL-04: 10-State Pool Lifecycle, Turbos/Bluefin/Momentum Structs & Wind-Down (directPoolInspector.ts, poolIntegrityGuard.ts, multiDexYieldClient.ts)"]
    H5["HEL-05: CDES 8-Label Attribution, entityRegistry, BigInt Supply & Bubble Map (entityRegistry.ts, holderAndLpForensics.ts, HolderBubbleClusterCanvas.tsx, HolderDistributionBar.tsx)"]
  end

  subgraph Wave2["Wave 2 — Client Failover, Guard Wiring, Concurrency & Precision Fixes"]
    H2["HEL-02: Remove Browser-Direct Gecko, Pre-Edge Cooldown & Chart Provenance Badges (AmmCoinDepthPanel.tsx, geckoTerminalClient.ts)"]
    H3["HEL-03: Wire poolIntegrityGuard into dexScreenerClient & aiOrchestratorEdge (dexScreenerClient.ts, aiOrchestratorEdge.ts)"]
    H7["HEL-07: 1,000-User Tiered Rate Limiter, inflow-batch Coalescer, L1 Cache, GraphQL Alias Cap & Hidden-Tab Polling (worker/index.ts, DeepBookModule.tsx, LiquidationIntelPanel.tsx)"]
    H8["HEL-08: Multi-Asset Wellspring Treasury, txForensics Real Decimals & Rent Reclaim Kiosk/Isolation (waterDonationLive.ts, WellspringModule.tsx, txForensics.ts, incineratorPtb.ts)"]
  end

  subgraph Wave3["Wave 3 — Cross-Module Verdict Unification & Packaging"]
    H6["HEL-06: $DEEP ProtectedTreasury, DenyCap Parity, Rule 8/9 Calibration & Verdict/ShareCard Sync (aiOrchestratorEdge.ts, agentExecutionGraph.ts, tokenIntegrityRules.ts, UniversalCheckBar.tsx, VerdictSummaryCard.tsx, shareCardPng.ts)"]
    H9["HEL-09: Pin wrangler in Lockfile & Sync HANDOFF.md Truth"]
  end

  subgraph Wave4["Wave 4 — Independent Release Verification Gate"]
    H10["HEL-10: 14 Pool Tests + 12 CDES Tests + 10 Failover Tests + Concurrency Stress + Build & Security Scans"]
    H11["HEL-OPT-11 (Optional Stretch): Bounded 20-Tx Wallet Flow Drawer"]
  end

  H1 --> H2
  H1 --> H7
  H1 --> H3
  H4 --> H3
  H3 --> H8
  H3 --> H6
  H4 --> H6
  H5 --> H6
  H2 --> H7
  H6 --> H9
  H7 --> H9
  H8 --> H9
  H9 --> H10
  H10 -. "Only if >=45m left" .-> H11
```

### Shared-File Lock & Parallelisation Boundary Table

| Critical Shared File | Touching Tasks | Mandatory Execution Order (Never Edit Concurrently) |
| :--- | :--- | :--- |
| `apps/web/worker/index.ts` | `HEL-01` → `HEL-07` | **Strictly Sequential:** Complete `HEL-01` market route failover edits before `HEL-07` adds tiered IP limiter, `caches.default`, `inflow-batch` coalescer, and GraphQL alias lexer. |
| `apps/web/worker/onchainPoolSwaps.ts` | `HEL-01` → `HEL-03` | **Strictly Sequential:** `HEL-01` adds dynamic `CoinMetadata` & `candleScope`; `HEL-03` adds `evaluatePoolIntegrity` to `fetchBackupScreenerPools`. |
| `packages/sui-engine/src/live/poolIntegrityGuard.ts` | `HEL-04` → `HEL-03` / `HEL-06` | **Strictly Sequential:** `HEL-04` exports `PoolLifecycleState` & `DEPRECATED_DEX_PROTOCOLS` first; `HEL-03` and `HEL-06` consume them. |
| `apps/web/worker/aiOrchestratorEdge.ts` | `HEL-03` → `HEL-06` | **Strictly Sequential:** `HEL-03` guards DexScreener `LIQ-1` liquidity; `HEL-06` adds 3-hop `ProtectedTreasury` `CAP-1` resolution. |
| `apps/web/src/modules/shield/AmmCoinDepthPanel.tsx` | `HEL-02` → `HEL-07` | **Strictly Sequential:** `HEL-02` removes browser-direct Gecko fetches & adds chart provenance banner; `HEL-07` adds `document.visibilityState` pause guard. |
| `apps/web/src/modules/shield/UniversalCheckBar.tsx` & `tokenIntegrityRules.ts` | `HEL-06` (sole owner!) | **Consolidated into `HEL-06` in Wave 3** after `HEL-04` and `HEL-05` expose clean typed fields, preventing multi-task JSX merge collisions. |

**Safe Parallel Groups (if Helium spawns worker subagents on separate file sets):**
- **Wave 1 Parallel Trio:** `HEL-01` (`apps/web/worker/*`) **||** `HEL-04` (`directPoolInspector.ts`, `poolIntegrityGuard.ts`, `multiDexYieldClient.ts`, `YieldAndLpPanel.tsx`) **||** `HEL-05` (`entityRegistry.ts`, `holderAndLpForensics.ts`, `HolderDistributionBar.tsx`, `HolderBubbleClusterCanvas.tsx`) — **zero overlapping files!**
- **Wave 2 Parallel Pair:** `HEL-03` (`dexScreenerClient.ts`, `aiOrchestratorEdge.ts`) **||** `HEL-08` (`waterDonationLive.ts`, `WellspringModule.tsx`, `txForensics.ts`, `incineratorPtb.ts`, `IncineratorPanel.tsx`) — **zero overlapping files!**

---

## 21. Verification plan

Helium must verify every modified pathway across all four layers (`Raw source → Backend/Engine → Normalized Response → Frontend Rendering`) using real Mainnet read-only targets alongside deterministic failure injection:

### 21.1 Real Mainnet Read-Only Ground-Truth Targets

| Target Asset / Object | Exact Mainnet Identifier | What Helium Must Verify End-to-End |
| :--- | :--- | :--- |
| **`$DEEP` (ProtectedTreasury)** | `0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP` | `deepCoinSecurity.ts` AND `aiOrchestratorEdge.ts` (`CAP-1`) both resolve `ProtectedTreasury` (`IMMUTABLE_LOCKED`), `0` contradiction in `AiInterrogationCard`. |
| **`$USDC` (Circle Regulated `DenyCap`)** | `0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC` | `UniversalCheckBar`, `agentExecutionGraph`, and `aiOrchestratorEdge` consistently report `DenyCap` freeze authority without calling `$USDC` a "rug honeypot". |
| **`$LOFI` + Proofs #1 & #2** | `0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI`, `BJSpWr6B...`, `7VtBdM8b...` | Guarded liquidity matches real Cetus/AMM pools; `txForensics` decodes Proof #2 `LOFI` & `SUI` amounts accurately; Proof #1 `+887,901 MIST` invariant preserved. |
| **Non-19 Custom-Decimal Coin (`$BLUB` `dec=2` or `$FUD` `dec=5`)** | `0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::BLUB::BLUB` | `onchainPoolSwaps.ts` resolves `decimals = 2` dynamically without `rawCoinTypesHint`; `txForensics.ts` formats `dec = 2` accurately (not `9`!). |
| **Bluefin, Momentum & Turbos Live Pools** | Live Mainnet pool objects from `directPoolInspector` | Bluefin resolves non-null `lpPositionCount` (`position_index`); Momentum decodes `reserve_x`/`reserve_y`; Turbos 3-arg pool decodes `unlocked` and classifies `DEPRECATED` (excluded from `YieldAndLpPanel` top recommendations). |
| **Wellspring Treasury** | `0x7a098f883f44ffbc1fb7fb758aa1770a7ba0ea339bb6317b241f36b15219d20a` | `waterDonationLive.ts` enumerates all non-zero `address.balances` coin types (`SUI`, `LOFI`, `USDC`, `wWAL`, etc.). |

### 21.2 Mandatory Automated Verification Gate Commands (Windows PowerShell 5.1 Safe)

Helium must execute every command below and observe real passing output before marking the release ready:

```powershell
# 1. Full TypeScript typecheck & production bundle build across workspaces
npm run build; if ($LASTEXITCODE -ne 0) { throw "Build failed" }

# 2. Full Vitest suite (including 14 Pool Risk + 12 CDES + 10 Provider Failover + Worker + PTB tests)
npx vitest run; if ($LASTEXITCODE -ne 0) { throw "Vitest failed" }

# 3. Controlled 1,000-user / 200-request local concurrency & GraphQL alias stress harness
node scripts/verify-edge-concurrency.mjs; if ($LASTEXITCODE -ne 0) { throw "Concurrency check failed" }

# 4. Static anti-fake-fallback guard (10 rules), secret scan (0 tracked secrets), and bundle zero-rule-leak check
node scripts/no-fake-fallbacks-check.mjs; if ($LASTEXITCODE -ne 0) { throw "Fallback guard failed" }
node scripts/secret-scan.mjs; if ($LASTEXITCODE -ne 0) { throw "Secret scan failed" }
node scripts/verify-zero-rule-leak.mjs; if ($LASTEXITCODE -ne 0) { throw "Rule leak scan failed" }

# 5. Production dependency vulnerability audit
npm audit --omit=dev --audit-level=high; if ($LASTEXITCODE -ne 0) { throw "npm audit failed" }
```

---

## 22. Submission-critical scope

### 22.1 Minimum Reliable Release Scope & Separate Implementation vs Testing Time Budget

Total remaining budget required by Helium: **`4h 00m`** (`2h 55m` implementation + `1h 05m` testing/verification). Combined with Carbon High's `~1h 15m` audit & blueprint, total workflow time is **`5h 15m`**—squarely inside the **5–6 hour** deadline with a `45m` safety cushion.

| Wave & Task | Scope Classification | Implementation Effort | Testing Effort | Cumulative Remaining Time |
| :--- | :--- | :--- | :--- | :--- |
| **Wave 1 — `HEL-01`** (Worker 4-tier failover, `<24h` stale fix, dynamic `CoinMetadata`, provenance) | **Must-Fix (`P0`)** | `35m` | `10m` | `0h 45m` |
| **Wave 1 — `HEL-04`** (10-state pool lifecycle, Bluefin/Turbos/Momentum Move structs, Turbos deprecation) | **Must-Fix (`P0`)** | `30m` | `10m` | `1h 25m` |
| **Wave 1 — `HEL-05`** (CDES 8-label attribution, `entityRegistry`, `BigInt` supply, partial Bubble Map/Bar) | **Must-Fix (`P0`)** | `35m` | `15m` | `2h 15m` |
| **Wave 2 — `HEL-02`** (Eliminate browser-direct Gecko calls, pre-edge cooldown fix, chart provenance pills) | **Must-Fix (`P0`)** | `20m` | `10m` | `2h 45m` |
| **Wave 2 — `HEL-03`** (Wire `poolIntegrityGuard` into `dexScreenerClient` & `aiOrchestratorEdge`) | **Must-Fix (`P0`)** | `20m` | `10m` | `3h 15m` |
| **Wave 2 — `HEL-07`** (1,000-user tiered IP limiter, `inflow-batch` coalescing, L1 cache, GraphQL alias cap, visibility polling) | **Must-Fix (`P1`)** | `25m` | `10m` | `3h 50m` *(Note: `1h 15m` faster if Wave 1/2 parallel subagents used)* |
| **Wave 2 — `HEL-08`** (Multi-asset Wellspring + executed-only certs, `txForensics` decimals, Rent Reclaim Kiosk/isolation) | **Must-Fix (`P1`)** | `25m` | `10m` | *(Sequential total tracked below)* |
| **Wave 3 — `HEL-06`** (`$DEEP` `ProtectedTreasury`, `DenyCap` parity, Rule 8/9 calibration, Share Card sync) | **Must-Fix (`P0`)** | `25m` | `10m` | — |
| **Wave 3 — `HEL-09`** (`wrangler` lockfile pin & `HANDOFF.md` truth sync) | **Important (`P2`)** | `10m` | `5m` | — |
| **Wave 4 — `HEL-10`** (Full regression gate, concurrency stress harness & live Mainnet cross-checks) | **Must-Verify (`P0`)** | `10m` *(harness)* | `15m` *(gate run)* | — |
| **TOTAL MANDATORY SCOPE (`HEL-01`..`HEL-10`)** *(with Wave 1 `HEL-04\|\|HEL-05` & Wave 2 `HEL-03\|\|HEL-08` parallelized; or `3h 35m` impl / `1h 45m` test purely serial = `5h 20m`)* | **Submission Release** | **`2h 55m` wall-clock** (`3h 55m` serial task-sum) | **`1h 05m` wall-clock** (`1h 45m` serial task-sum) | **`4h 00m` wall-clock** (`5h 15m` incl. Carbon audit) |
| **Optional Stretch — `HEL-OPT-11`** (Bounded 20-Tx Wallet Coin-Flow Drawer) | **Deferrable (`P2`)** | `+25m` | `+10m` | `+0h 35m` *(only if ahead of schedule)* |

### 22.2 Features That Must Carry Explicit Scope Labels (Never Advertise as Full / Unbounded)
1. **Holder Bubble Map & Distribution Bar:** Explicitly labeled `PARTIAL SAMPLE (<coverage>% OF SUPPLY)` whenever `<99.9%` of `totalSupply` is covered by the `<=250` `Coin<T>` sample, and `SAMPLE ONLY (TOTAL SUPPLY UNVERIFIED)` when `totalSupply` is unavailable.
2. **Wallet Relationship Links (`Deployer-Funded Wallet`):** Explicitly labeled `Strong Heuristic` with exact `evidenceTxDigest` (*"Direct gas or off-market token transfer from creator — does not prove single-person control"*).
3. **Rule 8 Round-Trip Exit Check:** Explicitly labeled `QUOTE_ONLY` (*"Aggregator 1-SUI quote test — not a live token execution or proof of bytecode honeypot"* unless `DenyCap`/validator execution lock is confirmed).
4. **Backup Reference Charts (DefiLlama / CEX):** Explicitly labeled `Reference Token Price Series (Off-Pool)`.
5. **Walrus Cryptographic Receipts:** Explicitly labeled **Walrus Testnet** alongside Sui Mainnet check targets.
6. **Track B (`glacier_guard`), Experimental Move, Enclave TEE & PTB Red-Team:** Keep existing `DEFERRED_AUDIT_MULTISIG`, `QUARANTINED_PROTOTYPE`, `ENCLAVE_READY_NOT_DEPLOYED`, and `SIMULATED_RED_TEAM` statuses untouched.

---

## 23. Deferred work

The following items must **NOT** be attempted within the remaining submission window:

1. **Track B (`move/glacier_guard`) Mainnet Deployment & `move/experimental/*` Publication:** Deferred pending external Move audit and multisig `UpgradeCap` ceremony. Keep `published-at = 0x0`.
2. **Paid Infrastructure (`AWS Nitro Enclave` EC2 host, paid Redis/Upstash, paid GeckoTerminal Pro / Birdeye Enterprise API keys, Cloudflare Paid Durable Objects binding):** Violates the `\$0` free-tier architecture constraint; `caches.default` + `GLACIER_KV` + isolate single-flight coalescing solve the 1,000-user bottleneck at `\$0`.
3. **Full Multi-Hop Historical Sui Archival Indexer (N-hop Sybil & CEX Deposit-Sweep Graph):** Requires an archival database indexing billions of historical Sui checkpoints. Keep out of scope rather than faking partial multi-hop percentages.
4. **Custom Swap Execution Router / Custom AMM Aggregator Smart Contracts:** Official zero-fee DEX deep-links + validator dry-run parity checks already deliver safer user outcomes without smart-contract custody risk.
5. **Cosmetic WebGL / 3D Scene Rewrites or Theme Redesigns:** Existing Arctic UI is clean and functional; spend 100% of engineering budget on data truthfulness, failover reliability, and cross-module consistency.

---

## 24. Known uncertainties and limitations

Even after `HEL-01`..`HEL-10` are completed, these external ecosystem constraints remain inherent to a `\$0` zero-custody public-RPC architecture and must be documented transparently:

1. **Public Sui GraphQL Rich-Query Ceilings & Pagination Horizon:** `graphql.mainnet.sui.io` paginates `Coin<T>` objects (`50`/page). For widely distributed coins with `100,000+` fragmented `Coin<T>` objects (and SIP-58 `addressBalance` vault balances), a sub-3-second interactive `/check` scan samples the top `~200–250` returned `Coin<T>` objects rather than scanning every object on the network—hence the mandatory `<99.9%` `PARTIAL SAMPLE` disclosure and `Uncovered Supply` bar segment.
2. **3+ Wallet Balanced Sybil Wash Rings:** Rule 6 deterministically catches 1–2 wallet wash loops and top-2 dominant volume (`>70%` / `>90%`), while protecting retail micro-samples (`<\$250`). A sophisticated wash operator splitting volume evenly across `4+` funded bots (`<=25%` each) within a 50-swap window will not trigger Rule 6's top-2 concentration check.
3. **Unparsed Long-Tail DEX Event Schemas During Primary Cooldown:** Dynamic `CoinMetadata` + `onchainPoolSwaps.ts` covers **Cetus CLMM, Bluefin Spot, Turbos CLMM, Momentum (`mmt_v3`), and DeepBook v3** (`>90%` of Sui DEX volume). Long-tail DEXs with custom swap events (e.g., Kriya, Magma, Aftermath weighted pools, FlowX v3) will honestly report `UNSUPPORTED_DEX_TAPE` for trade-tape inflows during a simultaneous GeckoTerminal `429` cooldown rather than fabricating `0` trades.
4. **Cloudflare Free-Tier Isolate Locality:** Without paid Durable Objects bound in `wrangler.jsonc`, rate-limit counters and `inflightPoolInflow` Maps are per-isolate/PoP; however, `caches.default` shares cached responses across the entire Cloudflare PoP datacenter at `\$0` cost.
5. **Turbos Finance Feb 26, 2027 Wind-Down Deadline:** Turbos pools currently hold residual locked liquidity during the 60-day LP withdrawal window closing **February 26, 2027**. Marking them `DEPRECATED (Exit-Only)` reflects verified late-December 2026 platform state.

---

## 25. Final readiness assessment

### 25.1 Current Readiness Verdict (`HEAD = 0c885ec`, Pre-Helium)

**Current Status: `NOT SUBMISSION-READY WITHOUT P0 CORRECTIONS` (`Conditional GO` upon completing `HEL-01`..`HEL-10`).**

Glacier's engineering foundation—zero-custody architecture, MIST-accurate Mainnet proofs (`BJSpWr6B...` and `7VtBdM8b...`), Walrus SHA-256 receipts, Move capability/bytecode disassembly, DeepBook v3 CLOB/Margin analytics, and 10-rule `poolIntegrityGuard.ts` design—is far above typical hackathon projects. **However, submitting `0c885ec` as-is carries four high-probability judging failure traps:**
1. Judges testing `/check` on tokens with spoofed DexScreener pools or checking `$DEEP` alongside AI Squad will hit unguarded DexScreener TVL (`ISS-05`) or `$DEEP` `ProtectedTreasury` self-contradiction (`ISS-08`).
2. Judges inspecting legitimate Sui tokens whose deployer seeded an early pool or interacted with a router can see false `"Co-Funded Insider"` badges and a false RED `AVOID — Concentrated LP / Creator` banner (`ISS-06`).
3. Judges testing under GeckoTerminal `429` pressure (or on shared venue Wi-Fi) will hit `<24h` stale KV `HTTP 200` short-circuits, browser-direct Gecko `429`s, unseeded-token (`>19` coins) swap-fallback failures, false `QUIET_ZERO_TRADES`, or Worker `120/60s` shared-IP throttling (`ISS-01`..`ISS-04`, `ISS-10`).
4. Judges inspecting Bluefin, Momentum, or winding-down Turbos pools will hit Move struct mismatches or active recommendations for a deprecating DEX (`ISS-07`).

**Executing `HEL-01` through `HEL-10` (`~4h 00m` wall-clock work) resolves all eight `P0` defects and all four essential `P1` reliability gaps cleanly, deterministically, and without destructive rewrites—raising Glacier to a genuinely trustworthy, submission-ready Mainnet release.**

### 25.2 Section 19 Final Self-Audit Verification (`22 / 22` Verified)

| # | Mandatory Self-Audit Question (Prompt Section 19) | Verified Answer & Plan Reference |
| :--- | :--- | :--- |
| 1 | Did I inspect the actual project instead of relying on the handoff alone? | **Yes** — Every core Worker, `sui-engine`, `edge-intel`, `ptb-checker`, `walrus-sdk`, `move/*`, and React module was read directly, plus live Mainnet GraphQL & Worker endpoints queried (§2, §4, §5, §17). |
| 2 | Did I account for every documented existing feature? | **Yes** — All 15 modules (`10.1`–`10.15`), both Mainnet proofs, Walrus receipt, Cron, KV, and all 10 guard rules audited (§5, §11, §17). |
| 3 | Did I investigate the entire GeckoTerminal request path? | **Yes** — All 8 Worker + Browser call paths mapped line-by-line, exposing `AmmCoinDepthPanel.tsx` direct calls, `geckoCooldownUntil` pre-edge aborts, and `<24h` stale KV `HTTP 200` short-circuits (§14.1). |
| 4 | Did I prove whether the four-tier routing actually covers each requested metric? | **Yes** — Per-metric coverage matrix (§14.2) proved where token-wide TVL, DeepBook CLOB volume, DefiLlama 0-vol prices, and Gate.io CEX candles are non-equivalent to Sui pool metrics (`ISS-04`). |
| 5 | Did I investigate the reported repeated rate-limit problem? | **Yes** — Root causes proven in `ISS-01`, `ISS-02`, `ISS-03`, and `ISS-10` (§14, §15). |
| 6 | Did I investigate false wallet relationships? | **Yes** — Proved undirected `balanceChanges` co-appearance bug + unwired `entityRegistry.ts` (`ISS-06`) and audited all 21 signals (§12.1–12.3). |
| 7 | Did I investigate pool lifecycle and trading availability? | **Yes** — Verified live Move structs on Mainnet (`Turbos` 3-arg + Dec-2026 wind-down, `Bluefin` top-level `position_index`, `Momentum` `reserve_x/y`, `PAUSED` → `REAL_DEPTH` bug) and defined 10 distinct states (§13). |
| 8 | Did I inspect every Pool Integrity Guard rule? | **Yes** — Rules 1–10 individually audited with exact formulas, false-positive/negative vectors, and 14-case test matrix (§11). |
| 9 | Did I examine existing dust guards and thresholds? | **Yes** — Verified Rule 6 `\$250` floor, `haSUI` / `BLUE` micro-sample protections, and `<\$50` 3rd+ wallet dust-bypass guard in `poolIntegrityGuard.ts:289-329` (§11.1). |
| 10 | Did I inspect the Rule 8 and Rule 9 integrations? | **Yes** — Traced across `poolIntegrityGuard.ts`, `tokenIntegrityRules.ts`, `UniversalCheckBar.tsx`, `VerdictSummaryCard.tsx`, and `shareCardPng.ts` (`ISS-06`, `ISS-08`, `HEL-06`). |
| 11 | Did I audit every major Glacier feature? | **Yes** — Complete 15-module audit table in §17 (`17.1`–`17.15`). |
| 12 | Did I investigate data provenance and numerical accuracy? | **Yes** — Caught `Number(exactTotalSupplyRaw)` `>2^{53}-1` precision loss (`ISS-06`), `txForensics` guessed `9` decimals (`ISS-11`), Kiosk `100%` vs `99.99%` rebate (`ISS-12`), and spot-valued treasury history (`ISS-09`). |
| 13 | Did I account for partial holder-map coverage? | **Yes** — Caught `<80%` threshold hiding `80–99.9%` partial samples, missing badge on `sample_only` unknown supply (`ISS-08`), and `shareOfSamplePct` `100%` bar inflation (`ISS-06`). |
| 14 | Did I preserve Track B and experimental-package restrictions? | **Yes** — Hard-locked `move/glacier_guard` (`DEFERRED_AUDIT_MULTISIG`) and `move/experimental/*` (`QUARANTINED_PROTOTYPE`) off Mainnet (§3, §16.6, §23). |
| 15 | Did I preserve existing Mainnet safety boundaries? | **Yes** — Zero live transactions, zero protocol fees, zero custody, honest `Walrus Testnet` / `ENCLAVE_READY_NOT_DEPLOYED` / `SIMULATED_RED_TEAM` / `QUOTE_ONLY` labels preserved (§16, §22.2). |
| 16 | Did I identify genuine missing functionality? | **Yes** — Classified capabilities strictly into `Essential`, `High-value`, `Optional` (`§10.8` multi-tx token flow replay), and `Avoid` (§10). |
| 17 | Did I separate confirmed problems from assumptions? | **Yes** — Confirmed code/live defects in §8 & §18 (`Status: Confirmed`) are strictly separated from runtime/quota suspected weaknesses in §9 & known limitations in §24. |
| 18 | Did I identify exact repository files? | **Yes** — Every issue (§18) and Helium task (§19) cites exact verified workspace paths, functions, and line ranges. |
| 19 | Did I define testable acceptance criteria? | **Yes** — Every issue and task includes deterministic observable acceptance criteria + 14 Pool, 12 CDES, 10 Failover, and 3 Concurrency test cases (§11.2, §12.3, §14.4, §15.2, §21). |
| 20 | Did I avoid recommending unnecessary rewrites? | **Yes** — `poolIntegrityGuard.ts`, Worker architecture, UI views, and all working engines are preserved via surgical targeted modifications. |
| 21 | Did I make the plan realistic for the available time? | **Yes** — `2h 55m` implementation + `1h 05m` testing (`4h 00m` remaining; `5h 15m` total including Carbon planning) fits inside the 5–6h window with separate impl/test budgets (§22.1). |
| 22 | Can Helium execute each task without guessing? | **Yes** — All 10 tasks (`HEL-01`..`HEL-10`) specify all 19 mandatory fields, exact data structures, edge cases, shared-file wave locks (§20), and PowerShell-5.1 verification commands (§21.2). |
