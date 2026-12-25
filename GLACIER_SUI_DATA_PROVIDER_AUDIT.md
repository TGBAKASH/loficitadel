# GLACIER — Sui Data Provider Deep Technical Audit

**Audit Timestamp:** `2026-12-25T15:25Z` (IST `20:55`)  
**Repository:** `c:\Users\tgbak\lofi hackathon` (read-only research — zero edits made to `apps/`, `packages/`, `services/`, or `move/`)  
**Execution Harness:** `tools/provider-audit/` (`audit-tide.mjs`, `audit-inodra.mjs`, `audit-sui-deepbook.mjs`, `audit-protocols-nansen.mjs`, `audit-retest.mjs`, `run-wallet-mirror-benchmark.mjs`)  
**Live PoC Artifact:** `glacier_liquidation_heatmap_poc.html`  
**Secret Hygiene:** `INODRA_API_KEY` was supplied in-memory via `process.env` only, never saved to disk or echoed. **Action required:** Because that key was shared in chat with the red **`Manage`** scope toggled ON, rotate/revoke it in `inodra.com/dashboard/api-keys` after review and issue a **read-only (`Data` + `Streams` only)** key.

---

## 1. Executive Summary

We experimentally tested **8 data sources** against identical Sui Mainnet reconciliation targets (`$LOFI`, `$DEEP`, `$USDC`, Lofi Foundation Treasury `0xb1a9…69c`, and control transaction `38oAVkz6…7rjm`).

### Top 5 Empirical Findings (No Marketing Claims)

1. **Nansen Is Retiring Sui on February 1, 2027 (38 Days Away):** Confirmed verbatim from [`https://docs.nansen.ai/api/changelog/29-10-2026-chain-retirement.md`](https://docs.nansen.ai/api/changelog/29-10-2026-chain-retirement.md) (updated Dec 12, 2026). Nansen is dropping 21 of 27 chains — **including `sui`** — keeping only Ethereum, Solana, Base, BNB Chain, Hyperliquid, and Robinhood. Requests specifying `sui` will fail hard after Feb 1, 2027.
2. **Bluefin Perps Shut Down December 4, 2026:** Live probe to `dapi.api.sui-prod.bluefin.io` returned **HTTP `403`** across both `exchangeInfo` and `ticker`. Live Sui derivatives/liquidation data now lives on **DeepBook v3 Isolated Margin** (`1,362` live open positions free & keyless!), **Aftermath Perps** (HTTP `200`, keyless!), **Parchment** (`7,585` historical liquidations via Tide `1 cr`!), **Suilend**, **Scallop**, and **NAVI**.
3. **Sui 2026 Address Balance Gotcha Discovered Live:** `SuiGrpcClient.listBalances` proved the Lofi Foundation Treasury holds **`2,742.788 SUI` in Sui Address Balance** (`sui::balance::send_funds`) and only **`87.732 SUI` in `Coin<SUI>` objects** — **96.9%** of its SUI is invisible to naive `Coin<T>` object samplers! Both **Tide** and **Inodra** correctly sum `coinBalance + addressBalance = 2,830.519848663 SUI`.
4. **Move Module Casing Is Strict + GLACIER's `TreasuryCap` False Positive:**
   - Querying lowercase `::lofi::LOFI` returned `404` on Tide and `holderCount: 0` on Inodra; uppercase `::LOFI::LOFI` matched identically on both (**`23,266`** vs **`23,109`** holders; rank #1–#5 raw balances bit-for-bit identical!).
   - Tide caught that `$DEEP`'s `TreasuryCap` is wrapped inside an **immutable burn-only `ProtectedTreasury` object (`0x032a…1ffe`)** — meaning `$DEEP` is fixed-supply, whereas naive `ObjectOwner` checks flag it as mintable.
5. **Best Low-Cost Stack = \$0/mo to Launch:**
   - **Official Sui GraphQL + gRPC (`\$0`, keyless):** Live `SuiGrpcClient.streamCheckpoints` passed with `resumeToken` support, and public GraphQL served filtered txs all the way back to checkpoint `1,000` (April 2023)!
   - **Mysten DeepBook v3 Indexer (`\$0`, keyless):** All 27 pools, L2 depth, `/ohclv` (note Mysten's live typo — `/ohlcv` returns `404`!), AND **`1,362` live leveraged `MarginManager` positions** at zero cost!
   - **Tide (`\$0` Free key = 5M cr/mo via 1 wallet signature on `tide.ad/developers/keys`):** Best-in-class enrichment (`priceAsOf` historical USD, 86 public ClickHouse SQL tables, exchange/deployer labels, `funded-by` lineage, Launch Safety, Parchment/Perpsplexity, and `0 cr` SSE/WS streams!). Extra credits: **\$3 / 1M** in Sui USDC.
   - **Inodra (`\$0` Free key = 1M cr/mo, already keyed & verified `12/12 PASS`):** Best archival backup & raw gRPC HTTP/2 failover (`2 cr` Genesis reads, `2 cr` flat Indexed Stats beta), though beware **nested GraphQL credit amplification** (one 5-tx query with nested `balanceChanges` cost **`24 credits`**!).

---

## 2. Existing GLACIER Codebase Audit (Read-Only)

- **Environment keys present (names only):** `.env.example` defines `SUI_MAINNET_GRAPHQL`, `SUI_TESTNET_GRAPHQL`, `SUI_MAINNET_RPC`, `SUI_TESTNET_RPC`, `LOFI_SQLITE_PATH`, `WALRUS_*`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `VITE_API_BASE_URL`, `VITE_WS_BASE_URL`. No `TIDE_API_KEY`, `INODRA_API_KEY`, `NANSEN_API_KEY`, or `BLOCKVISION_API_KEY` existed in repo or shell prior to this test.
- **Legacy JSON-RPC status:** **CLEAN.** Mysten Labs disabled JSON-RPC on Mainnet full nodes the week of July 27, 2026 (decommission Oct 2026). GLACIER already uses `@mysten/sui` `v3.2.0` GraphQL + gRPC-Web in `packages/sui-engine/src/transport/suiTransportPool.ts`.
- **Duplicated / Expensive Queries Found:**
  1. **6 files bypass `sharedSuiTransport`:** `deepCoinSecurity.ts`, `txForensics.ts`, `suiIncinerator.ts`, `copilotEngine.ts`, `suiTxBuilder.ts`, `walletStandard.ts` call `fetch('https://graphql.mainnet.sui.io/graphql')` directly — losing EWMA failover, circuit breakers, and retry jitter.
  2. **12x pool query fan-out on `/check`:** `directPoolInspector.ts` fires 12 separate HTTP POSTs per token check instead of 1 aliased GraphQL query.
  3. **Duplicate `coinMetadata` reads:** Fetched separately by `deepCoinSecurity.ts` and `holderAndLpForensics.ts`.
  4. **Synthetic 60-trade candles:** `deepbookIndexerV2.ts` reconstructs candles from only the last 60 trades instead of calling Mysten's native `/ohclv/:pool_name`.
  5. **Stub background indexer:** `services/sui-indexer/src/index.ts` polls a balance/checkpoint heartbeat every 30s without writing time-series data into `services/api-gateway/src/db/database.ts` (`node:sqlite` WAL).
  6. **Unscaled `AddressBalance` risk:** Object samplers scanning only `0x2::coin::Coin<T>` miss Sui 2026 Address Balances (`sui::balance::send_funds`).

---

## 3. Provider Comparison Matrix

| Criterion | **Tide** (`api.tide.ad`) | **Inodra** (`mainnet-api.inodra.com`) | **Official Sui** (`*.mainnet.sui.io`) | **DeepBook v3** (`mystenlabs.com`) | **BlockVision** | **Nansen** |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Free / Keyless Access** | **YES** (1K cr/d REST, 10K cr/d GQL) | NO (`HTTP 402` x402 offer) | **YES** (unlimited public tier, unguaranteed SLA) | **YES** (keyless public) | NO (`HTTP 403` `apikey must`) | NO (`HTTP 402` x402 EVM/Sol) |
| **Free Key Quota** | **5,000,000 cr/mo** (15L/5H RPS) | **1,000,000 cr/mo** (10 RPS) | Public shared | Public shared | 30 trial Indexing calls | 100 trial + 10/d floor |
| **Paid Overage Rate** | **\$3 / 1M cr** (Sui USDC) | **\$5–\$10 / 1M cr** (Team \$49/mo) | Self-hosted | Self-hosted | **\$199/mo** Pro gate | \$1 / 1,000 cr (\$1,000 / 1M) |
| **Historical Depth** | Genesis (cp `0`), `lagMs ~480ms` | Genesis (cp `0`), exact `coverage` | Verified cp `1` + cp `1,000` live | Live + collateral backfill | Pro gated | **Sui RETIRES Feb 1, 2027** |
| **SQL Analytics Engine** | **86 ClickHouse tables** (HTTP `200`) | None | None | None | None | None |
| **Historical USD Prices** | **YES** (`priceAsOf` exact tx ts!) | None | None | Quote ratios only | Limited | Retiring |
| **Entity Labels / SuiNS** | **YES** (Coinbase, MEXC, Gate, Kraken, deployers) | None | SuiNS only | None | Limited | Retiring |
| **Streaming / Webhooks** | `0 cr` SSE/WS + webhooks | gRPC streams + Warp (`48 cr/m`) + HMAC webhooks | Free gRPC `streamCheckpoints` (`resumeToken`) | Polling only | Paid | None |
| **Sui Address Balances** | **YES** (verified `2,830.52 SUI`) | **YES** (verified `2,830.52 SUI`) | **YES** (`grpc.listBalances`) | N/A | Unknown (gated) | Retiring |
| **gRPC HTTP/2 (`sui.rpc.v2`)** | Available (`rpc.tide.ad:443`) | **PASS** (`grpc=0`, `1 cr`) | **PASS** (free) | N/A | Paid | None |

*Note on credit equivalence:* **1M Tide credits ≠ 1M Inodra credits ≠ 1M Nansen credits.** On Inodra, one 5-tx nested GraphQL query consumed `24 cr` (per-item billing); on Tide, `coins.get` = `1 cr`, `tx.parse` = `1 cr`, `wallet.history` = `10 cr`, `SSE stream` = `0 cr`; on Nansen, 1M credits cost **\$1,000** vs **\$3** on Tide (a **333× price difference**!).

---

## 4. Verified API Test Results (Dec 25, 2026)

### 4.1 Tide (`tools/provider-audit/artifacts/tide_results.json` + `retest_results.json`) — **Keyless Mode**
Total observed credits: **`~118` / `1,000` daily keyless budget** (includes `21 cr` SQL run + `7 cr` Wallet Mirror identity lookups).

| Endpoint | HTTP | Latency | Credits | Status | Key Empirical Finding |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `GET /v0/status` | 200 | 1,134ms | `0` | **PASS** | `index=up`, `lagMs=864ms`, `history.fullFrom=0` |
| `GET /v1/sql/pulse` | 200 | 5,944ms | `0` | **PASS** | `7.21B` txs, `62,539` active wallets, `19.85M` Walrus blobs, `\$16.08M` 24h DEX vol |
| `GET /v0/stream/replay-info` | 200 | 548ms | `0` | **PASS** | Keyless `replayDays=0`, `rateLimit=2 RPS` |
| `GET /v1/sql/schema` | 200 | 909ms | `0` | **PASS** | **`86` public ClickHouse tables** (`dex.*`, `lending.*`, `prices.*`, `sui.*`, `labels.*`) |
| `GET /v1/epochs?limit=3` | 200 | 562ms | `1` | **PASS** | Epoch `#1352`, `RGP=100`, `storageFundMist` |
| `GET /v1/validators?limit=3` | 200 | 331ms | `1` | **PASS** | `121` validators, `6.998B SUI` staked, APY/commission/superminority |
| `POST /v0/transactions` (control tx) | 200 | 1,410ms | `1` | **PASS** | Plain English + `priceAsOf` USD on every `balanceChanges` row |
| `GET /v1/coins/::LOFI::LOFI` | 200 | 6,286ms | `1` | **PASS** | `23,266` holders, `treasuryCap: "frozen"`, exact fixed-supply proof |
| `GET /v1/coins/::LOFI::LOFI/security` | 200 | 808ms | `2` | **PASS** | `honeypot: false`, `MetadataCap` deleted, dev `<10%` |
| `GET /v1/coins/::deep::DEEP` | 200 | 319ms | `1` | **PASS** | Caught wrapped burn-only `ProtectedTreasury` (`0x032a…1ffe`)! |
| `GET /v1/coins/::usdc::USDC/security` | 200 | 281ms | `2` | **PASS** | Named Circle `master minter`, `blocklister`, `pauser`, `8 minters` |
| `GET /v1/coins/::LOFI::LOFI/holders?limit=5` | 200 | 799ms | `5` | **PASS** | `top10Pct: 18.42%` + CEX labels (`MEXC`, `Gate`, `Kraken`) |
| `GET /v1/coins/::LOFI::LOFI/pools?limit=5` | 200 | 928ms | `2` | **PASS** | Turbos (`\$66.9K`), Cetus (`\$24.9K`), Momentum (`\$2.1K`) |
| `GET /v1/coins/::sui::SUI/candles?interval=1h` | 200 | 687ms | `2` | **PASS** | Real OHLCV + `volumeUsd` |
| `POST /v1/prices` (`{coinTypes, at}`) | 200 | 461ms | `1` | **PASS** | Exact historical USD at `2026-12-22T06:06:30Z` for 4 coins |
| `GET /v1/wallet/:treasury/balances` | 200 | 570ms | `10` | **PASS** | `2,830.52 SUI` (`\$1,648.29`), includes `SUICAT` (`\$231.68`) & `USDC` |
| `GET /v1/wallet/:treasury/history?limit=5` | 200 | 658ms | `10` | **PASS** | Exact Dec 22 incoming txs, cursor pagination (`355230919.7`) |
| `GET /v1/wallet/:treasury/identity` | 200 | 290ms | `1` | **PASS** | `lofifoundation.sui` (also resolved `Coinbase Hot Wallet 3`, `Mysten-2`) |
| `GET /v1/wallet/:treasury/funded-by` | 200 | 8,200ms | `10` | **PASS** | `Coinbase Hot Wallet 3`, `90 SUI`, `2024-12-11`, cp `89,441,561` |
| `GET /v1/wallet/:treasury/pnl` | 200 | 504ms | `10` | **PASS** | `rows: []` (correctly did NOT count raw SUI donations as profit!) |
| `GET /v1/wallet/:treasury/positions` | 200 | 301ms | `10` | **PASS** | `rows: []` (no LP/lending on treasury) |
| `GET /v1/wallet/:treasury/balance-at` | 200 | 522ms | `10` | **PASS** | `2026-11-01` → `2,827,975,397,004` MIST (exact match w/ Inodra!) |
| `GET /v1/packages/:lofiPkg/versions` | 200 | 384ms | `2` | **PASS** | `v1`, `publish`, `modulesAdded: ["LOFI"]`, publisher `0x6fe4…28ab` |
| `GET /v1/parchment` | 200 | 301ms | `1` | **PASS** | `118 KB`: live perp open positions, `liqPrice`, `7,585` liquidations! |
| `GET /v1/perpsplexity/solvency` | 200 | 345ms | `1` | **PASS** | `371 KB`: `156` pools, live contract solvency ratios (`2.35×`) |
| `POST /v1/sql/execute` (`SELECT 1`) | 200 | 316ms | `21` (in stats) | **PASS** | ClickHouse engine, `2ms` exec, `lag_ms=837ms` |
| `POST graphql.tide.ad/graphql` (cp `1`) | 200 | 983ms | `?` | **PASS** | Genesis checkpoint `#1` (`2023-04-13T13:21:33Z`) + control tx |
| `GET /v1/coins/::LOFI::LOFI/holders-at` | 500 | 752ms | `0` | **FAILED** | `internal error` (retry with free API key once created; `0 cr` charged) |
| `POST /v1/sql/execute` (`sui.checkpoints`) | 500 | 5,304ms | `0` | **FAILED** | Keyless `internal error` on full table scan (`DESC LIMIT 5` likely timed out/gated) |

### 4.2 Inodra (`tools/provider-audit/artifacts/inodra_results.json` + `retest_results.json`) — **Keyed Free Plan**
Total observed credits: **`57` / `1,000,000` monthly free quota** (`999,943` remaining, replenishes `2027-01-25`).

| Endpoint | HTTP | Latency | Credits | Status | Key Empirical Finding |
| :--- | :---: | :---: | :---: | :---: | :--- |
| Keyless `POST /v1/graphql` | 402 | 1,302ms | `0` | **BLOCKED** | x402 v2 offer: `\$0.01` = `1,000` cr in Sui `USDC` or `USDsui` |
| `graphql.live_tip` | 200 | 591ms | `1` | **PASS** | `cp 359,836,767`, `7.2127B` total txs |
| `graphql.archive_cp1` | 200 | 299ms | `2` | **PASS** | Genesis checkpoint `#1` (`2023-04-13T13:21:33.366Z`) |
| `graphql.archive_object_cp50M` | 200 | 626ms | `2` | **PASS** | Historical `Clock` (`0x6`) version `73,553,152` |
| `graphql.control_tx` | 200 | 258ms | `3` | **PASS** | Exact match (`cp 358,637,900`, `2026-12-22T06:06:30.137Z`) |
| `graphql.treasury_txs_first5` | 200 | 680ms | **`24`** | **PASS** | **Warning:** nested `balanceChanges(first: 5)` bills per item! |
| `graphql.events_first3` | 200 | 1,330ms | `3` | **PASS** | Live `StakingRequestEvent` nodes |
| `jsonrpc.latest_checkpoint` | 200 | 270ms | `1` | **PASS** | Drop-in legacy compat works (avoid for new code) |
| `GET /v1/chain/stats/totals` | 200 | 603ms | `2` | **PASS** | `248.8M` addresses, `199.2K` coin types, `315.2K` pkgs, TPS series |
| `GET /v1/coins/::LOFI::LOFI/holders` | 200 | 1,033ms | `2` | **PASS** | `23,109` holders (rank #1–#5 match Tide to last MIST digit!) |
| `GET /v1/accounts/:addr/balances-at?at=` | 200 | 440ms | `2` | **PASS** | **Must use `?at=`**, NOT `?timestamp=`! `2026-11-01` = `2,827,975,397,004` MIST; `2025-12-31` = `444,012,951,779` MIST |
| `GET /v1/chain/stats/protocols` | 200 | 372ms | `2` | **PASS** | Weekly active tx/user delta: Cetus (`566K`/`15.3K`), Bluefin (`434K`/`4.1K`), Magma (`263K`), DeepBook (`188K`), Turbos (`185K`) |
| `GET /v1/packages/:lofiPkg/stats` | 200 | 311ms | `2` | **PASS** | Works (`uniqueSenders: 0` because coins use `0x2::coin`, not pkg calls) |
| `GET /v1/accounts/:addr/stakes` | 200 | 407ms | `2` | **PASS** | `epoch 1352`, validator breakdown |
| `gRPC sui.rpc.v2.LedgerService/GetServiceInfo` | 200 | 4,672ms | `1` | **PASS** | Raw HTTP/2 protobuf `grpc-status=0`, `sui-node/1.86.1` |

*Gotcha logged:* Sending `?timestamp=...` instead of `?at=...` to Inodra `balances-at` **silently fell back to the live tip checkpoint** without raising HTTP `400`! Always validate `asOfTimestamp` against requested timestamp in GLACIER's adapter.

### 4.3 Official Sui Infra & DeepBook v3 (`official_sui_deepbook_results.json`) — **\$0 Keyless**

- **Official Sui GraphQL (`graphql.mainnet.sui.io/graphql`):** `archive_cp1` (**PASS**, 1,220ms), `control_tx` (**PASS**, 356ms), AND **all 8 filtered checkpoint probes from cp `1,000` (2023) to `349,800,000` returned `hasData: true`!** No short 30d cliff observed on public GraphQL during this probe window (still expect rate throttling under heavy load without SLA).
- **Official Sui gRPC (`fullnode.mainnet.sui.io:443` via `@mysten/sui/grpc` `v3.2.0`):**
  - `listBalances`: **PASS** (`473ms`, 25 coins, separates `coinBalance` vs `addressBalance`!)
  - `listOwnedObjects`: **PASS** (`197ms`, Display template included)
  - `streamCheckpoints`: **PASS** (`952ms`, 3 live frames up to cp `359,836,905`, **`hasResumeToken: true`**!)
- **DeepBook v3 Indexer (`deepbook-indexer.mainnet.mystenlabs.com`):**
  - `20/21` endpoints **PASS** (`get_pools` = 27 pools, `summary`, `ticker`, `assets`, `orderbook` depth 50, `trades`, **`/ohclv`** 168h, `historical_volume`, `margin_supply`, **`/margin_manager_states?max_risk_ratio=100.0`** = **`1,365` live positions**, `margin_manager_created`, `loan_borrowed`, `loan_repaid`, `/liquidation` singular `200`, `portfolio`, `order_updates`, `trade_count`).
  - `/ohlcv` (correct English spelling) = **HTTP `404`**; `/liquidations` (plural) = **HTTP `404`**.
  - **Data anomaly caught:** `XBTC_USDC` 1h candle `1798203600000` printed a freak wick high of **`\$85,998`** vs close `\$49,716` (`+73%`). GLACIER charts MUST median-filter / cross-check against Pyth oracle prices!

### 4.4 DeFi Lending, CLMM, Perps, BlockVision & Nansen (`protocols_nansen_results.json`)

- **Bluefin Legacy Perps (`dapi.api.sui-prod.bluefin.io`):** **BLOCKED** (HTTP `403` Cloudflare block — matches Dec 4, 2026 shutdown).
- **Aftermath Perps (`POST /api/perpetuals/all-markets` & `/markets`):** **PASS** (HTTP `200`, 704–851ms, keyless! Returns live `openInterest`, `indexPrice`, `estimatedFundingRate`, `marginRatioInitial/Maintenance` across crypto & TradFi perps!).
- **NAVI Protocol (`open-api.naviprotocol.io/api/navi/pools?env=prod`):** **PASS** (HTTP `200`, 85 KB, returns `ltv`, `emodes`, `lt`, `bonus`, borrow/supply indexes!). Direct Sui GraphQL events **PASS** (465ms).
- **Suilend Direct On-Chain (Sui GraphQL):** `LendingMarket` (`0x8403…ece1`), `Obligation` objects, AND `25` live `LiquidateEvent`s (Dec 16–22, 2026) **PASS** (347–1,277ms). Note: `api.suilend.fi` returned `403 RBAC`.
- **Scallop Direct On-Chain (Sui GraphQL):** `Market` (`0xa757…39d9`), `Obligation` objects, AND `LiquidateEvent`s **PASS** (1,202ms). Note: `sdk.api.scallop.io` hit Vercel Security Checkpoint `HTTP 429`!
- **Cetus CLMM Direct Tick Manager:** `object(poolId).dynamicFields` **PASS** (1,204ms).
- **BlockVision (`api.blockvision.org/v2/sui/...`):** **BLOCKED** (`HTTP 403`, `{"code":-32002,"message":"apikey must"}`; Indexing APIs gated behind \$199/mo Pro after 30 trial calls).
- **Astros (`api.astros.ag/v1/markets`):** **BLOCKED** (`HTTP 403 nginx`).
- **Nansen (`api.nansen.ai`):** `tgm/token-information` & `profiler/address/current-balance` returned **HTTP `402` x402** (`\$0.01/call` on Base/Solana/BNB, NOT Sui!), `tgm/nansen-indicators` returned **HTTP `401`**. Retirement notice fetched **HTTP `200`**: **`sui` retires Feb 1, 2027**.

---

## 5. Sanitized Sample JSON Responses (Cross-Provider Reconciliation)

### Control Tx `38oAVkz6vhh4WzBwdCQrBpo1cp7a3x4ByfAYJd5o7rjm` — Reconciled Across 3 Providers
All three agreed on `checkpoint = 358637900`, `timestamp = 2026-12-22T06:06:30.137Z`, `status = SUCCESS`, `sender = 0xfd26bf41…6f2d`:
```json
// Tide POST /v0/transactions (1 credit) — adds tx-time USD + plain English!
{
  "digest": "38oAVkz6vhh4WzBwdCQrBpo1cp7a3x4ByfAYJd5o7rjm",
  "checkpoint": 358637900,
  "type": "TRANSFER",
  "description": "Sent 0.02 SUI ($0.01) to 0xb1a9…e69c.",
  "balanceChanges": [
    { "owner": "0xb1a99b21…6ce69c", "amount": 0.02, "usd": 0.010997, "priceAsOf": "2026-12-22T06:06:30.137Z" }
  ]
}
```
### Historical Balance Reconciliation (`2026-11-01T00:00:00Z`)
- **Tide `wallet.balance-at`:** `checkpoint: 340305463`, `balanceRaw: "2827975397004"` (**PASS**)
- **Inodra `balances-at?at=`:** `asOfCheckpoint: 340305463`, `balance: "2827975397004"` (**EXACT BIT-FOR-BIT MATCH!**)

### Top-5 `$LOFI` Holders Reconciliation (`::LOFI::LOFI`)
- **Tide** (`cp 359837322`): `23,266` holders · Rank #1 `0x4c54bea7…` = `"47394258670500000"`, #2 `MEXC Hot Wallet 1` = `"28231761475238182"`
- **Inodra** (`cp 359836599`): `23,109` holders (`-157` due to cp lag/dust threshold) · Rank #1–#5 raw integers **100% identical**.

---

## 6. Feature-to-Provider Coverage Matrix

| GLACIER Feature | Primary Source | Fallback / Supplement | Self-Indexed by GLACIER? |
| :--- | :--- | :--- | :--- |
| **Wallet Mirror** | Tide (`history` + `prices` + `identity`) | Official Sui GraphQL + Inodra (`balances-at`) | **YES** (`wallet_tx_facts`, transfer-separated FIFO PnL) |
| **Wallet Behaviour DNA** | Official Sui GraphQL + Tide (`history`) | Inodra (`activity`) | **YES** (entropy, command kinds, holding quartiles) |
| **Personal Impact** | Official Sui GraphQL (`StakedSui`, LP objs) | Inodra (`stakes`) + Tide (`positions`) | **YES** (time-weighted LP/stake snapshots) |
| **Token Flow Replay** | Tide (`tx.parse` + `coin_transfers` SQL) | Official Sui GraphQL (`balanceChanges`) | **YES** (`Coin<T>` parent-child object lineage) |
| **Hidden Wallet Relationships** | Tide (`funded-by`) + Sui GraphQL | Self-built graph | **YES** (`<3 checkpoint` sync buys + co-funding) |
| **Treasury Intelligence** | Official Sui GraphQL + Tide (`balances`) | Inodra (`balances-at`) | **YES** (destination classifier: CEX/DEX/payout) |
| **Trust Drift** | Official Sui GraphQL + Tide (`versions`, `security`) | Direct bytecode audit (`moveBytecodeInspector`) | **YES** (`package_trust_snapshots` diffing) |
| **Liquidity Heatmap** | Direct CLMM GraphQL + DeepBook `/orderbook` | Tide (`pools`) | **YES** (tick density + real-vs-paper cash ratio) |
| **Liquidation Intelligence** | **DeepBook `/margin_manager_states`** + **Suilend/Scallop/NAVI GraphQL** | **Aftermath Perps** + **Tide `/v1/parchment`** | **YES** (`liquidation_band_snapshots` every 5 min!) |
| **Ecosystem Radar** | Inodra (`stats/protocols`) + Tide (`sql.pulse`) | DefiLlama (TVL/DEX vol) | **YES** (rolling 7d/30d cohorts) |
| **Transaction Inspector** | Official Sui GraphQL + Tide (`tx.parse`) | Inodra GraphQL (`archive`) | **YES** (GLACIER Pre-Sign Firewall rules) |
| **Wallet Alerts** | Official Sui gRPC `streamCheckpoints` | Tide SSE (`0 cr`) / Inodra Warp webhook | **YES** (alert dispatcher + `resumeToken`) |

---

## 7. Data Accuracy & Completeness Audit

- **USD price at tx timestamp:** Only **Tide** provides `priceAsOf` inline (`tx.parse`, `POST /v1/prices`). Missing prices MUST be marked `price_unavailable` — never `0`.
- **Transfers vs swaps:** Tide distinguishes `TRANSFER` vs swap types, and `wallet.pnl` correctly returned `rows: []` for the donation-receiving treasury.
- **Address Balances vs Coin objects:** **96.9%** of Lofi Foundation's SUI lives in `addressBalance`, NOT `Coin<SUI>`. Always use `balances` APIs or `SuiGrpcClient.listBalances`, never `Coin<T>` summation alone.
- **Freak wick prints:** DeepBook `XBTC_USDC` had a `\$85,998` print (`+73%` vs Pyth `\$49,244`). Always cross-validate spot candles against Pyth/oracle index.
- **Silent query-param fallback:** Inodra `balances-at?timestamp=...` silently returned live tip instead of failing; enforce `asOfTimestamp` tolerance checks in GLACIER's adapter.
- **Holder count divergence:** Tide (`23,266`) vs Inodra (`23,109`) differed by `0.67%` due to a 723-checkpoint lag & dust filter. Always surface `asOfCheckpoint` beside holder totals.

---

## 8. CoinGlass-Style Sui Liquidation Heatmap Research (Live Results)

See interactive artifact: **`glacier_liquidation_heatmap_poc.html`** (powered by `tools/provider-audit/artifacts/heatmap_poc_data.json`).

### Active Sui Leverage & Lending Matrix (Dec 25, 2026)
- **Bluefin Perps:** **DEAD** (closed Dec 4, 2026; HTTP `403`).
- **DeepBook v3 Isolated Margin:** **LIVE & FREE (`1,362` positions)** — `SUI_USDC` (`1,013` pos; `794` longs = `\$46,951` notional, `54` shorts = `\$404` debt), `DEEP_USDC` (`130`), `XBTC_USDC` (`94`), `WAL_USDC` (`67`), `SUI_SUIUSDE` (`43`), `SUIUSDE_USDC` (`15`).
  - Largest live `SUI_USDC` long liquidation clusters (at `R_liq = 1.10×`): **`\$0.47` (`\$13,024`)**, **`\$0.40` (`\$12,575`)**, **`\$0.30` (`\$7,241`)**, **`\$0.31` (`\$5,636`)**.
- **Suilend Main Pool:** **LIVE on-chain** — `25` real settled `LiquidateEvent`s fetched Dec 16–22 (`USDC→SUI`, `AUSD→SUI`, `USDC→SPRING_SUI`, `USDT→WAL`, `USDC→DEEP`).
- **Scallop & NAVI:** **LIVE on-chain** — `Market`, `Obligation`s, reserve LTV/LT/bonus (`NAVI open-api` + direct GraphQL).
- **Aftermath Perps:** **LIVE keyless** (`openInterest`, `indexPrice`, `estimatedFundingRate` across crypto & TradFi perps).
- **Parchment (via Tide `1 cr`):** **LIVE** (`open` positions with exact `entry` + `liqPrice`, `7,585` historical liquidations).

### Honest Provenance Tiers
- **Actual observed liquidation:** Real settled Suilend/Scallop/NAVI/Parchment `LiquidateEvent`s.
- **Reconstructed open-position exposure:** Exact live DeepBook `B, Q, D_B, D_Q` and `Obligation` collateral/debt vectors.
- **Estimated liquidation level:** Solved via $P_{\text{liq}} = P_{\text{quote}} (R_{\text{liq}} D_Q - Q) / (B - R_{\text{liq}} D_B)$ (governed by `R_liq` sensitivity slider `1.05×–1.20×`).
- **Unavailable historical information:** Past open-interest snapshots **cannot** be pulled from any public API today; GLACIER must record 5-minute snapshots in `liquidation_band_snapshots` starting Day 1.

---

## 9. Nansen Competitive Intelligence Audit

- **Fatal Sui Risk:** Official deprecation notice (`29-10-2026-chain-retirement.md`) retires `sui` on **February 1, 2027**.
- **Missing even before retirement:** `tgm/nansen-indicators` (risk score) does **not** support Sui; Nansen has no Sui Move `TreasuryCap`/`DenyCapV2`/`UpgradeCap` checks, no CLMM fake-cash X-Ray, and costs **\$1,000 / 1M credits** (vs Tide \$3 / 1M).
- **What Nansen did well (GLACIER opportunity):** Clean entity labels (`Coinbase`, `MEXC`, `Kraken`, `Funds`), smart-money netflows, and wallet-to-wallet graphs — **all reproducible on Sui using Tide (`labels` + `funded-by`) + GLACIER's own verifiable on-chain entity registry**, right as Nansen's Sui users look for a replacement!

---

## 10. Personalized Wallet Mirror Benchmark (7 Real Mainnet Wallets)

Artifact: `tools/provider-audit/artifacts/wallet_mirror_benchmark.json`

| Expected Role | Address | Sent (sample) | Pkgs | Entropy $H$ | Staked | Tide Label | Naive Archetype Result |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :--- |
| Treasury Holder | `0xb1a9…69c` | 17 | 16 | `3.570` | 0 | `lofifoundation.sui` | DeFi Explorer *(needs multisig/treasury inflow ratio)* |
| Exchange Hub | `0x2e47…2be` | 30 | 1 | `0.000` | 0 | `Coinbase Hot Wallet 3` | Frequent Bot *(add `H=0` + `coin::send_funds` rule!)* |
| Retail Donor | `0xfd26…6f2d` | 30 | 10 | `2.324` | 0 | — | Frequent Trader (`clearing_house` perp orders!) |
| Perp Trader | `0xc7e1…28fd` | 30 | 21 | `2.763` | 0 | — | DeFi Explorer (`lending_market::claim_rewards`) |
| High-Lev Trader | `0xd4b5…3a21` | 30 | 23 | `3.925` | 0 | — | Frequent Trader (`pyth` + `cetus::swap`) |
| Token Publisher | `0x6fe4…28ab` | 30 | 22 | `3.601` | 0 | `Lofi The Yeti deployer` | DeFi Explorer *(add `Publish` cmd + `lp_burn` check!)* |
| Validator | `0xcb7e…16cd7` | 10 | 4 | `1.689` | 32 | `Mysten-2 validator` | **Long-Term Staker (PASS!)** |

**Metrics:** `uniqueInsights = 7/7` (every wallet cited distinct Move calls & tx digests), `naiveArchetypeAccuracy = 3/7` — proving exact classification upgrades required for `walletMirrorEngine.ts` (Move `Publish` detection, `H=0` hub fan-out detection, `StakedSui` & protocol call tagging, and tx-time USD pricing via Tide).

---

## 11. Monthly Operating Cost Model (Cached Edge Architecture)

Assumptions: Server-side proxy (`apps/web/worker/index.ts`) caches token checks `5 min`, wallet views `60s`, liquidation snapshot `5 min`, DeepBook candles `60s`; ~10% cache miss rate on shared tokens, ~100% miss on unique wallets; 20 sessions/active user/month.

| Tier | Estimated Requests/mo (after cache) | **GLACIER Optimal Stack (Official Sui + DeepBook + Tide + Inodra)** | BlockVision Pro Alternative | Nansen Pre-Retirement Alternative |
| :--- | :--- | :--- | :--- | :--- |
| **100 MAU** | ~2,000 wallet lookups, ~1,200 token checks, 8,640 liq snapshots | **\$0 / mo** (`~65K` Tide cr = `1.3%` of Free 5M; `~30K` Inodra cr = `3%` of Free 1M) | \$199 / mo | \$49–\$69 / mo + credits |
| **1,000 MAU** | ~20K wallet lookups, ~8K token checks, 8,640 liq snapshots | **\$0 / mo** (`~620K` Tide cr = `12%` of Free 5M; `~180K` Inodra cr = `18%` of Free 1M) | \$199 / mo | ~\$150–\$300 / mo |
| **10,000 MAU** | ~200K wallet lookups, ~40K token checks, 8,640 liq snapshots | **~\$29–\$44 / mo** (Tide Developer \$29 = 30M cr + optional Inodra free/\$49 backup) | \$199–\$500+ / mo | \$1,000+ / mo *(and dead Feb 2027)* |

---

## 12. Recommended GLACIER Data Architecture

- **Primary Enrichment / Historical USD / Labels / SQL:** **Tide** (Free 5M cr/mo key server-side; upgrade to \$29/mo only past 5M cr).
- **Secondary / Archival Failover & Protocol Stats:** **Inodra** (Free 1M cr/mo read-only `Data`+`Streams` key server-side; enforce flat Indexed REST & narrow GraphQL masks to avoid item amplification).
- **Zero-Cost Real-Time Ingestion & Core Reads:** **Official Sui `SuiGrpcClient`** (`streamCheckpoints` w/ `resumeToken`, `listBalances`) + **pooled GraphQL** (`sharedSuiTransport`).
- **Zero-Cost Derivatives / Orderbooks / Margin:** **Mysten DeepBook v3 Indexer** (`/ohclv`, `/orderbook`, `/margin_manager_states`, `/liquidation`) + **Aftermath Perps** + **NAVI `open-api`** + **Direct Suilend/Scallop/Cetus GraphQL**.
- **Storage Strategy (Dual-Target):** Keep \$0 Cloudflare Workers Edge Cache + D1/SQLite WAL for live hosting; deploy partitioned **PostgreSQL 16** on Oracle VM for heavy 8-table historical indexing (`price_candles_usd`, `wallet_tx_facts`, `package_trust_snapshots`, `holder_distribution_snapshots`, `lending_obligations_state`, `liquidation_events`, `liquidation_band_snapshots`, `entity_labels_evidence`).

---

## 13. Integrate Immediately vs. Avoid

### Integrate Immediately (High ROI, \$0)
1. Unify all 6 direct `fetch` callers onto `sharedSuiTransport` & collapse `directPoolInspector.ts` 12 POSTs → 1 aliased GraphQL query.
2. Switch `deepbookIndexerV2.ts` to Mysten's native `/ohclv` + `/margin_manager_states` + `/liquidation` (with Pyth outlier wick filter).
3. Switch wallet balances to `listBalances` / `balances` (fixes the `96.9%` `addressBalance` blind spot!).
4. Add server-side `/api/edge/intel/*` proxy with caching for **Tide** (`coins.get`, `coins.security` burn-only `ProtectedTreasury` awareness, `funded-by`, `/v1/prices`, `/v1/parchment`) + **Inodra** archival failover (`?at=` validated!).
5. Add **Aftermath Perps**, **NAVI `open-api`**, and direct **Suilend/Scallop `LiquidateEvent`** collectors + 5-min `liquidation_band_snapshots` recorder.

### Avoid
1. **Nansen API** for Sui (retires Feb 1, 2027; \$1,000/1M cr; missing Sui indicators).
2. **Legacy Bluefin Perps** (`dapi.api.sui-prod.bluefin.io` — dead Dec 4, 2026).
3. **BlockVision Paid Indexing** (\$199/mo unnecessary while Tide 5M + Inodra 1M + Official Sui cover everything).
4. **Sui JSON-RPC** (disabled on Mysten Mainnet full nodes July 2026; only use Inodra's compat endpoint for emergencies).
5. **`sdk.api.scallop.io` / `api.suilend.fi` / `api.astros.ag` REST** (blocked by Vercel `429` / RBAC `403` / nginx `403` — read their Move objects directly via Sui GraphQL!).

---

## 14. Documentation References

- Tide Docs & API: `https://tide.ad/docs` · `https://api.tide.ad/llms.txt` · `https://api.tide.ad/openapi.json`
- Inodra Docs: `https://docs.inodra.com/llms.txt` · `https://docs.inodra.com/getting-started/credits.md` · `https://docs.inodra.com/api-reference/indexed.md`
- Official Sui Data & DeepBook v3: `https://docs.sui.io/develop/accessing-data/graphql/graphql-rpc` · `https://docs.sui.io/develop/accessing-data/streams-webhooks-data-apis` · `https://docs.sui.io/onchain-finance/deepbook/deepbookv3/deepbookv3-indexer`
- Aftermath Perps API: `https://aftermath.finance/api/perpetuals/markets`
- NAVI Protocol Open API: `https://open-api.naviprotocol.io/api/navi/pools?env=prod`
- Nansen Chain Retirement Notice: `https://docs.nansen.ai/api/changelog/29-10-2026-chain-retirement.md`
- BlockVision Pricing: `https://docs.blockvision.org`

---

## 15. Next Step Security & Implementation Checklist

1. **Rotate** the Inodra PAT shared in chat (`Manage` was enabled) → create a new **Data + Streams only** key in `inodra.com/dashboard/api-keys`.
2. **Create** your free **Tide** API key (5M cr/mo, 15L/5H RPS) via the blue **"Your keys"** button at `tide.ad/docs/methods/keys.create`.
3. Store both keys ONLY in server-side env (`.env` locally, Cloudflare Worker Secrets `wrangler secret put` in production) — never `VITE_*`.
4. Proceed to **Plan 2 Phase 1** on **Gemini Helium (`Extra`)** or **Orchestrator (`Carbon`)**.
