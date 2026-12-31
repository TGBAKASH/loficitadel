# GLACIER — Free-Tier Rate-Limit & Backup Plan (`$0` Budget)

> **Verified:** `2026-12-30` (live read-only probes against Cloudflare Worker `buildVersion: a168dde`, DeepBook v3 Mainnet indexer, and GeckoTerminal Sui public API).
> **Core rule:** **Zero fake data.** When an upstream rate-limits or goes offline, GLACIER serves either a real backup source, a real cached snapshot honestly tagged `Stale` with its exact timestamp (`X-Glacier-Stale: 1` + `X-Glacier-As-Of`), or an explicit status (`Quiet`, `Unindexed`, `Rate-limited`, `Upstream error`). Missing data is **never** coerced to `$0`.

---

## 1. Root Cause Found on Live `NET FLOW` Column (`2026-12-30`)

In the Home screener screenshot, only `MAGMA` and `DEEP` showed Net Flow values while `CETUS`, `MMT`, `TRUTH`, `HAEDAL`, `NAVX`, `haSUI`, `HIPPO`, `SCA`, and `US` showed `"—"`.

A live read-only probe of `POST /api/edge/market/inflow-batch` on `loficitadel.tgbakash64.workers.dev` proved why:

| Layer | What was actually happening | Verified evidence (`2026-12-30`) |
| :--- | :--- | :--- |
| **Worker subrequest burst** | One `inflow-batch` call with 12 uncached pools ran up to 24 Tier-1 Gecko calls (with immediate 429 retry!) + 48 Tier-3 Gecko fallback calls + 2 uncached DeepBook calls = **up to 74 subrequests**, blowing Cloudflare Free Tier's **50 subrequests/request** cap. | Pools 9–12 (`DEEP`, `HAEDAL`, `USDSUI`, `SUI`) returned `status=UPSTREAM_ERROR, http=null`; pools 13–14 (`TRUTH`, `USDSUI`) were sliced to `null`. |
| **Shared Cloudflare IP 429** | Immediate retry on HTTP `429` without a circuit breaker hammered GeckoTerminal's ~30 req/min/IP window across pools 1–8. | Pools 1–6 (`USDC`, `CETUS`, `MAGMA`) returned `status=RATE_LIMITED, http=429`, while **direct** GeckoTerminal queries for `CETUS`, `HAEDAL`, and `TRUTH` returned **300 real executed trades** each. |
| **Client ignoring 429 & re-bursting** | `fetchPoolInflowBatchLive` ignored `RATE_LIMITED`/`UPSTREAM_ERROR` responses from Edge, sliced at 24 coins, and fell back to direct browser calls spaced `900 ms` apart (~66 req/min > 30/min). | Caused secondary browser `429`s and left cells rendering `"—"` forever. |
| **No durable stale fallback & KV write risk** | Per-pool KV keys expired in `120 s` (nothing left for 429 fallback!) and could theoretically burn `14,400+` KV writes/day (vs `1,000/day` Free Tier cap). `withCorsHeaders()` also stripped `X-Glacier-Stale` / `X-Glacier-As-Of` / `Retry-After` on Cache API hits. | Upgraded to packed KV keys (`glacier:inflow:v1:all`, `glacier:stale:v1:all`, `glacier:oi:v1:all`) + header passthrough. |

---

## 2. Verified Free Upstream Sources & Limits

| Source | Cost | Verified Rate Limit / Cap | CORS | Primary Use | Circuit Breaker / Cooldown |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **GeckoTerminal Public v2** (`api.geckoterminal.com/api/v2`) | `$0` | ~`30 req/min` per IP (shared on Cloudflare Workers egress!) | `*` | Screener feeds, AMM pool trades (Net Flow + wash checks), OHLCV candles | Worker + Client: trip immediately on HTTP `429` (no instant retry!), honor `Retry-After` clamped `15–120 s` (default `45 s` Edge / `30 s` browser). Client serializes direct calls at `>= 2,200 ms` spacing (`<= 27 req/min`). |
| **DexScreener Public** (`api.dexscreener.com/latest/dex`) | `$0` | ~`300 req/min` (batches capped at 30 returned pairs total, so GLACIER chunks 4 tokens/call) | `*` | Spot prices, 24h volume, liquidity, icons, search, launch discovery | Client breaker (`30 s` on `429`, `20 s` after 3× `5xx`) + fallback to `/api/edge/dex-cache` + 1 h stale memory cache. |
| **DeepBook v3 Indexer** (`deepbook-indexer.mainnet.mystenlabs.com`) | `$0` | Generous public keyless indexer (no hard published minute cap; cached aggressively to be polite) | `*` | Real L2 CLOB orderbook, **27 total / 12 active** Mainnet pools (`2026-12-30`), margin risk, OHCLV, Tier-2 Net Flow fallback | Worker: `/summary` cached `30 s`, `/get_pools` cached `600 s`, breaker on `429` / 3× `5xx`. Client: `4 s` fresh / `15 m` stale orderbooks, `5 m` fresh / `24 h` stale pool list, Edge backup `/api/edge/deepbook/pools`. |
| **Sui Mainnet GraphQL** (`graphql.mainnet.sui.io/graphql`) | `$0` | Official Mysten public endpoint (query-complexity limits; no key required) | `*` | Coin X-Ray, Move caps (`TreasuryCap`/`DenyCap`/`DenyCapV2`), Scallop on-chain Market table bypass | Worker `suigraphql` breaker + packed stale cache (`X-Glacier-Stale: 1`) + Tide optional fallback. |
| **Scallop REST API** (`sdk.api.scallop.io/api/market`) | `$0` | Strict public rate limit (frequently returns `429`) | Restricted / varies | Lending utilization, supply/borrow APY, collateral/liquidation factors | Tier 1 bypass reads Scallop's live on-chain `Market` tables via Sui GraphQL + DefiLlama coin prices (`0` REST calls needed during `429`). Tier 2 falls back to DefiLlama TVL summary. |
| **DefiLlama** (`api.llama.fi`, `coins.llama.fi`) | `$0` | Generous keyless public cache | `*` | Lending/protocol TVL cliffs, Suilend TVL, coin USD spot prices for Scallop bypass | Worker `defillama` breaker + Cache API (`120–180 s`) + compact `/tvl/suilend` fallback. |
| **Multi-DEX LP Yield APIs** (Cetus CLMM/DLMM, Bluefin, Turbos, Momentum) | `$0` | Keyless public REST APIs (cached `120 s` at Edge) | Via Edge | Real fee APR vs emission/reward APR breakdown | Per-venue `Promise.allSettled` + per-host breaker + packed stale KV + honest `staleVenues` / `rateLimitedVenues` flags in JSON & headers. |
| **NAVI Open API** & **Aftermath Perps** | `$0` | Keyless public endpoints | Via Edge | Lending pools (`60 s` cache) & perpetual markets (`30 s` cache) | Worker host breaker + packed stale KV fallback. |
| **Optional keyed Intel** (`Tide`, `Inodra`) | Optional | Plan-dependent | Worker-only | Optional holder/historical `balances-at` enrichment | Server-side secrets only (never in browser bundle). Falls back to keyless Sui GraphQL / Tide when unavailable. |

### Verified DeepBook v3 Mainnet Pool Count (`2026-12-30` read-only check)
- **`GET /get_pools`:** **`27` total pools**
- **`GET /summary`:** **`12` active pools with 24h volume** (`SUI_USDC`, `USDSUI_USDC`, `DEEP_USDC`, `XBTC_USDC`, `DEEP_SUI`, `HBTC_USDC`, `WAL_USDC`, `SUI_USDSUI`, `LZWBTC_USDC`, `SUIUSDE_USDC`, `SEND_USDC`, `IKA_USDC`)
- Remaining **15** pools (`NS_SUI`, `NS_USDC`, `WAL_SUI`, `TYPUS_SUI`, `ALKIMI_SUI`, `DRF_SUI`, `GR_USDC`, `GY_USDC`, `AUSD_USDC`, `BWETH_USDC`, `WUSDC_USDC`, `WUSDT_USDC`, `USDT_USDC`, `SUI_AUSD`, `SUI_SUIUSDE`) currently report `0` 24h volume.
- AMM-only coins (`CETUS`, `MAGMA`, `MMT`, `TRUTH`, `HAEDAL`, `NAVX`, `haSUI`, `HIPPO`, `SCA`, `US`, etc.) do **not** have a DeepBook v3 CLOB orderbook; they trade on AMMs (Cetus/Bluefin/Turbos/Momentum/etc.).

---

## 3. Failover Chain per Feature

| Feature | Tier 1 (Live Primary) | Tier 2 (Live Backup) | Tier 3 (Stale Last-Good) | Tier 4 (Honest Empty State) |
| :--- | :--- | :--- | :--- | :--- |
| **Net Flow (`/api/edge/market/inflow-batch`)** | Cache API (`120 s`) / packed KV (`glacier:inflow:v1:all`) -> GeckoTerminal `/pools/{addr}/trades` (waves of 8, breaker-gated, no 429 retry) | DeepBook v3 `/trades/{PAIR}?limit=200` with **strict canonical `coinType === base_asset_id`** check & live `*_USDC` quote conversion (works even when Gecko breaker is open!) | GeckoTerminal `/tokens/{coinType}/pools` top 24h-vol pool (`10 m` cache, only if Gecko healthy), then 24 h packed KV / `sessionStorage` snapshot tagged `stale: true` + `asOfIso` (direct paced browser fallback `>= 2.2 s` runs **only** when Edge itself is unreachable / Vite-only preview — never after Edge reports `RATE_LIMITED`, avoiding GeckoTerminal CORS-less `429` console errors) | Explicit `QUIET_ZERO_TRADES` ("Quiet"), `UNINDEXED` ("Unindexed"), `RATE_LIMITED` ("Limit" + `retryAfterSec`), or `UPSTREAM_ERROR` — **never `$0` fake flow** |
| **Home Discovery Feeds (`gecko-screener`)** | Edge Cache (`60 s`) + coalesced GeckoTerminal | Direct paced browser GeckoTerminal (`<= 27 req/min`) + DexScreener screener rows | Packed KV `glacier:stale:v1:all` + browser `sessionStorage` `glacier-gt-stale-v1:*` (`X-Glacier-Stale: 1`) | Explicit rate-limited empty notice (`rateLimited: true`) |
| **Pool Tape & OHLCV Candles** | Edge Cache (`45–60 s`) + coalesced GeckoTerminal | Direct paced browser GeckoTerminal (if Edge hit shared-IP 429) | In-memory / packed KV stale snapshot (`stale: true`, `asOfIso`) | Honest `RATE_LIMITED` or `UNINDEXED` message (candles shown alone if tape throttled) |
| **Token Search & Spot Liquidity** | Direct DexScreener (chunked 4/call, ~300/min) | Cloudflare Worker `/api/edge/dex-cache` (`15 s` cache + stale KV) | 1 h memory cache tagged `stale: true`, `asOfIso` | Empty/error notice (no invented `$1.00` prices) |
| **Orderbook & Pools (`DeepBook`)** | Direct DeepBook v3 indexer (`4 s` book / `5 m` pools) | `/api/edge/deepbook/pools` edge cache for pool list | `15 m` stale orderbook / `24 h` stale pool list tagged `stale: true`, `asOfIso` | Honest unavailable/rate-limited banner |
| **Multi-DEX LP Yields** | Edge `multi-dex-yield` (`120 s` per venue, `Promise.allSettled`) | Individual surviving venues stay live when one venue fails | Per-venue packed KV + client `1 h` stale cache (`staleVenues`, `X-Glacier-Stale: 1`) | Honest per-venue `rateLimitedVenues` / `venuesFailed` badge |
| **Coin X-Ray (`v1/coin-xray`)** | Edge Cache (`180 s`) + Sui Mainnet GraphQL | Packed stale KV snapshot (`X-Glacier-Stale: 1`), then Tide security endpoint (if configured) | Last-good snapshot tagged stale | Explicit HTTP error (`502`/`503`) |
| **Scallop Lending Risk** | Edge Cache (`60 s`) + Scallop REST API | Live on-chain Sui GraphQL `Market` tables + DefiLlama coin prices | Packed KV stale snapshot / DefiLlama TVL summary | Explicit `scallop_rate_limited` banner |

---

## 4. Cloudflare Workers Free-Tier Budget

| Resource | Free-Tier Hard Cap | GLACIER Enforced Ceiling | Margin |
| :--- | :--- | :--- | :--- |
| **Subrequests per invocation** | `50` / request | **`<= 36`** in `inflow-batch` (`INFLOW_MAX_SUBREQUESTS = 36`, wave cap `8` uncached pools, cached DeepBook metadata = `0` warm subrequests) | `>= 28%` headroom |
| **KV writes per day** | `1,000` / day | **`<= 672` / day worst-case ceiling** (packed into 4 keys below; real traffic typically `100–350`/day) | `>= 32.8%` headroom |
| **Workers Cron triggers** | `3` / account | `1` (`*/15 * * * *` -> `96` runs/day) | `67%` headroom |
| **Worker requests** | `100,000` / day | Coalesced + Cache API (`15–600 s`) + browser `sessionStorage` (`3 m`) | High headroom |

### Daily KV Write Breakdown (Worst-Case Ceiling)
| KV Key | Purpose | Retention TTL | Min Write Interval | Max Writes / Day |
| :--- | :--- | :--- | :--- | :--- |
| `glacier:oi:v1:all` | Packed DeepBook v3 OI history (all pairs, 96-pt 24h ring buffer) | `7 days` | `15 min` (Cron) | `96` |
| `glacier:inflow:v1:all` | Packed Net Flow last-good `OK` snapshots (up to 120 pools) | `24 hours` | `10 min` | `<= 144` |
| `glacier:stale:v1:all` | Packed last-good upstream snapshots (up to 40 entries, `< 450 KB`) | `24 hours` | `10 min` | `<= 144` |
| `glacier:metrics:v1` | Aggregate zero-PII counters | Persistent | `5 min` | `<= 288` |
| **Total** | | | | **`<= 672 / 1,000`** |

| **Tier 0..5 Net Flow & Pool Tape** | Added `2026-12-30`: **Tier-0** batched Sui Mainnet GraphQL pool + generic `coinType` spoof verification (`copycatRejected: true` even when Gecko `429`s), **Tier-3b** direct Sui GraphQL `affectedObject` AMM swap parser (`Cetus`, `Momentum`, `FlowX`, `Turbos` → `venueSource: 'sui_graphql_onchain'`), and Cron `*/15` pre-warm reusing `glacier:inflow:v1:all`. |
| **4-Tier OHLCV Candles** | Added `2026-12-30`: GeckoTerminal → DexScreener pool resolver (`300 req/min`) → DefiLlama `coins.llama.fi/chart/sui:{CA}` → Gate.io exact-CA spot candles (`SUI`, `LOFI`, `CETUS`, `DEEP`, `WAL`, `BLUE`, `NS`) → Sui GraphQL on-chain swap synthesis. |
| **5-Source Stablecoin & Spot Oracles** | Added `2026-12-30`: `/api/edge/market/prices` merges **DefiLlama** (`<= 30 m` fresh, `30 m–4 h` stale-tagged), **DexScreener** (`liq >= $5k`), **DeepBook v3 `*_USDC`**, **Kraken** (`SUIUSD`, `USDCUSD`, `USDTZUSD`), **Coinbase**, and **Gate.io** exact-CA backup (`>15%` disagreement = fail-closed omission). Wired live into `YieldAndLpPanel.tsx`. |
| **3-Tier Sui Read Failover & Global DO Rate Limiter** | Added `2026-12-30` (updated `2026-12-31`): `SuiTransportPool.fetchBalanceWithFailover` falls over `GraphQL -> gRPC-Web -> https://fullnode.mainnet.sui.io:443` JSON-RPC (`suix_getBalance`; dead `mainnet.suiet.app` 521 removed). `GlacierRateLimiterDO` (SQLite Durable Object, `$0` Workers Free plan) enforces global atomic caps for `url-audit` (`20/60s`) & `ai/*` (`12/60s`). |

> **Never poison cache/KV:** Transient `RATE_LIMITED`, `UPSTREAM_ERROR`, and `stale: true` responses are **never** written over healthy Cache API or packed KV entries.

---

## 5. Honest UI Degradation Rules & Headers

Every Worker endpoint passes these headers through CORS and Cache API hits (`withCorsHeaders`):
- `X-Glacier-Stale: 1` — Payload came from last-good cached history because the live upstream throttled or failed.
- `X-Glacier-As-Of: <ISO-8601>` — Exact timestamp when the underlying data was actually captured.
- `X-Glacier-Rate-Limited: 1` — Upstream returned HTTP `429` (no fake zeros fabricated).
- `X-Glacier-Circuit-Open: 1` — Host circuit breaker is cooling down (outbound `fetch()` skipped to protect quota & latency).
- `X-Glacier-Unindexed: 1` — Pool returned HTTP `404` on GeckoTerminal (genuinely unindexed).
- `X-Glacier-Subrequests: <n>` — Outbound subrequest count inside `inflow-batch`.
- `Retry-After: <seconds>` — Safe cooldown seconds before retrying.

### Required UI Rendering Rules
1. `status === 'OK'` with `totalTradesSampled > 0`: render signed USD (`+$4.2K` / `-$1.0K`) + buy/sell bar; if `stale === true`, add a muted `"Stale"` indicator with the `asOfIso` timestamp tooltip.
2. `status === 'QUIET_ZERO_TRADES'`: render `"Quiet"` (`0` real executed trades verified).
3. `status === 'UNINDEXED'`: render `"Unindexed"`.
4. `status === 'RATE_LIMITED'`: render `"Limit"` with `"Rate-limited — retrying shortly"` tooltip.
5. `status === 'UPSTREAM_ERROR'`: render `"Unavailable"` (never `$0`).
6. **Sorting:** Any row without numeric `netInflowUsd` (`null`, `QUIET_ZERO_TRADES`, `UNINDEXED`, `RATE_LIMITED`, `UPSTREAM_ERROR`) **always sorts last** in both ascending and descending directions.

---

## 6. Optional Future Upgrades (NOT Required Today — `$0` Stays Default)

Only consider paid tiers if daily traffic or shared Cloudflare IP throttling hits real user limits:
- Dedicated Sui indexer / RPC key (`Tide` / `Inodra` / `BlockVision` / `Helius`-style equivalent) stored strictly as Worker secrets (`wrangler secret put`).
- CoinGecko / GeckoTerminal Pro API key (`COINGECKO_PRO_API_KEY`) to bypass shared Cloudflare Worker egress IP `30 req/min` throttling completely (`$0` public stays active until then).
- Cloudflare Workers Paid (`$5/mo`) if KV writes exceed `1,000/day` or subrequests per invocation exceed `50`.
