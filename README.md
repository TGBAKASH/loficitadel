# GLACIER (LOFI CITADEL)

**Non-Custodial Sui Mainnet Token Forensics, Multi-DEX Market Terminal & Pre-Sign Transaction Safety Suite.**

> **Current Production Status (`2026-12-31` · Track A Live / Track B Deferred):**
> - **Track A (Live Zero-Custody Mainnet App & Edge Worker):** https://loficitadel.tgbakash64.workers.dev · Public repo: https://github.com/TGBAKASH/loficitadel
> - **Real Mainnet Proof #1 — 0%-Fee Storage Rent Reclaim:** [`BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`](https://suiscan.xyz/mainnet/tx/BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM) (`+887,901 MIST` net reclaimed, `0%` protocol fee)
> - **Real Mainnet Proof #2 — Swap Output Parity:** [`7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`](https://suiscan.xyz/mainnet/tx/7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe) (`99.7779%` swap output / `99.6588%` all-in after gas)
> - **Track B (`move/glacier_guard` v2):** **`74/74` Sui Move unit tests passing** — strictly **`DEFERRED_AUDIT_MULTISIG`** (never hot-wallet published; held pending external audit + 2-of-3 hardware multisig). All 9 legacy experimental Move packages under `move/experimental/` (`50/50` tests passing) stay **`QUARANTINED_PROTOTYPE`**.

Built for **CLAY Hackathon III** (`hackathon.lofitheyeti.com`), uniting **10-rule Pool Integrity Guard** (`poolIntegrityGuard.ts` filtering spoofed 1-sided LP, wrapper/zombie pools, impostor tickers, wash loops, asymmetric exit-tax / honeypot risk, and single-LP / creator-cluster concentration), **4-tier `$0` keyless backup routing** (Native 5-DEX Directory, DeepBook v3, aliased Sui GraphQL swap decoding, DexScreener, Hyperliquid/Gate.io perps, DefiLlama), **all 27 DeepBook v3 CLOB orderbooks + 119 verified AMM assets / 200 pools**, **Plain-English `/info` Glossary**, **Theme-True `/tribunal` Pre-Sign Policy Firewall**, **real NIST FIPS 203/204/205 post-quantum cryptography (`AEGIS-Q`)**, **Walrus storage check receipts (`SHA-256`)**, and **direct Clean Water donations**.

## Live On-Chain Proofs & Reference Contracts
- **Mainnet Proof #1 — Rent Reclaim (`0%` fee):** [`BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`](https://suiscan.xyz/mainnet/tx/BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM) (`+887,901 MIST` net reclaimed)
- **Mainnet Proof #2 — Swap Output Parity:** [`7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`](https://suiscan.xyz/mainnet/tx/7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe) (`99.7779%` swap output / `99.6588%` all-in after gas)
- **Legacy Testnet Demo Packages (`QUARANTINED_PROTOTYPE`, zero Mainnet user funds):**
  - `citadel_core` (Testnet): [`0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6`](https://suiscan.xyz/testnet/object/0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6) (Tx [`5Q67wmk1cobTpf4yZEjwM1Jwg7wHq184PysK19HJNDy6`](https://suiscan.xyz/testnet/tx/5Q67wmk1cobTpf4yZEjwM1Jwg7wHq184PysK19HJNDy6))
  - `aegis_vault` PolicyVault (Testnet): [`0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770`](https://suiscan.xyz/testnet/object/0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770) (Tx [`77uUh65vAmKvEggRPAmJquu1SXcCdwiK3pj9mUS8qYn`](https://suiscan.xyz/testnet/tx/77uUh65vAmKvEggRPAmJquu1SXcCdwiK3pj9mUS8qYn))
  - Demo `PolicyVault` Object: `0x51e639448410f28b8878b36804057e123476b84c82e69487b2d6163fd94254c9` (see [docs/TESTNET_DEPLOYMENTS.md](docs/TESTNET_DEPLOYMENTS.md))
- **Live Site (Cloudflare Worker + Static Assets):** https://loficitadel.tgbakash64.workers.dev
- **Display V2:** `move/experimental/yeti_legends/sources/yeti_pass.move` uses `sui::display_registry` (zero Display V1 deprecation warnings).

## 2-Minute Demo Path
1. **0:00 – Home (`/`) & Discovery Columns:** Browse live `Trending`, `Net Flow (24h)` (real executed buy USD minus sell USD across GeckoTerminal, DeepBook v3, and on-chain Sui GraphQL swaps), `New Launches`, and `DeepBook Pairs`, plus the sunlit-to-dusk Arctic sanctuary and `/info` glossary.
2. **0:30 – Universal Token, URL & Wallet Inspector (`/check`):** Paste any `0x...::mod::COIN`, ticker (`LOFI`, `BLUB`, `WAL`), wallet address, URL, or tx digest. Inspect Move caps (`TreasuryCap`, `DenyCap`, `UpgradeCap`), normalized Move ABI, 24h candles / wash-trade tape, insider bubble cluster map (`PARTIAL SAMPLE` clearly labeled), `$25 / $250 / $1,000 / $5,000` exit cliff, direct-chain pool cash vs paper depth, Pool Integrity Rules 8 & 9, optional 0-gas `Validator Dry-Run`, and shareable verdict cards with **Walrus Testnet SHA-256 check receipts**.
3. **1:00 – Rent Refund (`/check` → `Rent Refund`) & Markets (`/markets`):** Scan any Sui wallet read-only for empty/fragmented coin rent refunds (`0%` fee, proven live on Mainnet), then explore live AMM pools (`119` tokens / `200` pools filtered by `poolIntegrityGuard.ts`), DeepBook v3 orderbooks (`27` pools), and official DEX deep-links (`Cetus`, `Aftermath`, `FlowX`, `Momentum`) with zero inbuilt third-party swap signing.
4. **1:30 – Pre-Sign Policy Firewall (`/tribunal`) & 3D Squad (`/squad`):** Replay 4 real Sui historical incidents (`Cetus May 2025` honestly marked out of scope, `Nemo Sep 2025`, `Typus Oct 2025`, `Kai Dec 2026`), run `15/15` local policy mutation checks (`SIMULATED_RED_TEAM`), inspect `glacier_guard v2` (`74/74` Move tests, `DEFERRED_AUDIT_MULTISIG`), and launch the 5-agent `YETI SQUAD` War Table with `ML-DSA-65` hash-chained verification.

*Honest Data Provenance:* Every view displays live source badges (`LIVE MAINNET`, `LIVE TESTNET`, `REAL PQC CRYPTO`, `SIMULATED_RED_TEAM`, `DEFERRED_AUDIT_MULTISIG`, `PARTIAL SAMPLE`, or `QUOTE_ONLY`). Simulated previews are never presented as executed on-chain transactions.

## Core Modules & Routes
- **Home (`/`)** — Arctic daylight-to-dusk sanctuary, `Trending`, `Net Flow (24h)`, `New Launches`, `DeepBook Pairs`, sortable live Sui screener, and 4 free safety tools.
- **Check (`/check`)** — Universal `Inspector` (5 forensic sections + Rules 8–9 exit-tax & LP/creator concentration + edge verdict + validator dry-run + Walrus SHA-256 receipt), `Pre-Sign` firewall, and `0%`-fee `Rent Refund`.
- **Markets (`/markets`)** — Native 5-DEX AMM directory (`poolIntegrityGuard.ts`), DeepBook v3 L2 depth & margin liquidation intelligence, lending/yield views, perps feed, and official DEX deep-links.
- **Policy Firewall (`/tribunal`)** — 4 historical Sui incident replays, 15 deterministic local attack simulations (`SIMULATED_RED_TEAM`), exploit coverage matrix, and `glacier_guard v2` status (`DEFERRED_AUDIT_MULTISIG`).
- **Yeti Squad (`/squad`)** — 5 specialist agents (`GLACIER`, `SENTINEL`, `ROUTER`, `ARCHIVIST`, `RIPPLE`) with live hand-offs, tamper simulation, and in-browser NIST FIPS 204 `ML-DSA-65` hash-chained verification.
- **Storage (`/archive`)** — 3D Walrus crystal visualizer, GF(2⁸) Red Stuff erasure-recovery simulator, Quilt bundler, `ML-KEM-768 + AES-256-GCM` PQ Capsule, and live Walrus Testnet receipt verification.
- **Impact (`/impact`)** — Clean water solar well cutaway diorama and transparent treasury read-only tracking.
- **Developers (`/sdk`), Status (`/ops`), Glossary (`/info`)** — Composable keyless Edge APIs (`/api/edge/v1/*`), provenance/trust matrix, zero-PII metrics, and plain-English crypto safety glossary.
- **Studio & Vault (`/vault`, `/studio`, `/arena`)** — Mystic Yetis holo-vault, Flurry Studio card/PNG/GIF/WebM exports, and Glacial Trials commit-reveal arena.

## Security & Anti-Reverse-Engineering Posture
- Strict CSP (`default-src 'self'`, `'wasm-unsafe-eval'`), `COOP`/`CORP: same-origin`, `Permissions-Policy`, `nosniff`, and `no-store`.
- Server-only `@lofi-citadel/edge-intel` (`urlAuditServer.ts`, `forensicsScoringServer.ts`, `blocklistSync.ts`) isolated inside the Cloudflare Worker; ESLint `no-restricted-imports` + `verify-zero-rule-leak.mjs` block client/WASM leaks (`0` leaks across `576` dist files, `forensics.worker=18.7 KB`).
- Automated CI security gates: `Security Scanners (Zero-Telemetry)` (`gitleaks`, `osv-scanner`, `trivy --offline-scan`, `semgrep --metrics=off`, blocking `knip`), `CodeQL SAST`, `OpenSSF Scorecard`, and `DAST (OWASP ZAP) & Anti-RE (webcrack)`.
- Fail-closed read-only GraphQL guard on `POST /api/edge/sui-graphql` (blocks mutations `403`, oversized queries `413`).
- `.npmrc` supply-chain hardening (`ignore-scripts=true`, `audit=true`, `engine-strict=true`), `npm audit --omit=dev --audit-level=high`: **0 vulnerabilities**.

## Quick Start
```bash
npm install
npm run build:packages
npm run build:services
npm run build:web
npm run test
npm run verify:shaders
npm run verify:zero-rule-leak
node scripts/no-fake-fallbacks-check.mjs
```

Deploy Track A Worker + Static Assets to Cloudflare (zero cost):
```bash
npm run build:packages && npm run build:web
npx wrangler deploy   # uses root wrangler.jsonc -> ./apps/web/dist
```

Test `move/glacier_guard` (Track B, `DEFERRED_AUDIT_MULTISIG`) and the 9 quarantined experimental packages (`move/experimental/*`):
```bash
sui move test --path move/glacier_guard
Get-ChildItem move/experimental -Directory | ForEach-Object { sui move test --path $_.FullName }
```

## Verified Status Snapshot (`2026-12-31`)
| Check | Result |
| :--- | :--- |
| `npm run build:packages` / `build:web` | **PASS** (`0` TS errors, `forensics.worker=18.7 KB`) |
| `npx vitest run` | **PASS** (`48 passed | 1 skipped (49)` files, `342 passed | 17 skipped (359)` tests; live suites gated on `RUN_LIVE_TESTS=1` / `RUN_MAINNET_TESTS=1`) |
| `sui move test` (`move/glacier_guard`) | **PASS** (`74/74` tests — `DEFERRED_AUDIT_MULTISIG`) |
| `sui move test` (`move/experimental/*`, 9 quarantined pkgs) | **PASS** (`50/50` tests — `QUARANTINED_PROTOTYPE`) |
| `python -m pytest -q` (`services/ai-orchestrator`) | **PASS** (`25 passed, 1 warning`) |
| Rust enclave prototype tests (`cargo test`) | **PASS** (`4 passed, 0 failed` — `ENCLAVE_READY_NOT_DEPLOYED`) |
| `verify:shaders` / `verify:zero-rule-leak` / `no-fake-fallbacks` | **PASS** (`16/16` shaders, `576` dist files / `0` leaks, `10/10` rules) |
| `npm audit --omit=dev --audit-level=high` | **PASS** (`0 vulnerabilities`) |
| Blender `.glb` assets in `apps/web/public/models/` | `63` `.glb` files |
| Live Worker cross-check (`docs/evidence/cross_check_report.json`) | **PASS** (`26/26` on `fea23c2`) |

## Documentation
- [HANDOFF.md](HANDOFF.md)
- [docs/EXECUTION_CHECKLIST.md](docs/EXECUTION_CHECKLIST.md)
- [docs/TESTNET_DEPLOYMENTS.md](docs/TESTNET_DEPLOYMENTS.md)
- [docs/MAINNET_MULTISIG_RUNBOOK.md](docs/MAINNET_MULTISIG_RUNBOOK.md)
- [docs/SECURITY_THREAT_MODEL.md](docs/SECURITY_THREAT_MODEL.md)
- [docs/MOVE_AUDIT_NOTES.md](docs/MOVE_AUDIT_NOTES.md)
- [docs/SDK_GUIDE.md](docs/SDK_GUIDE.md)
- [docs/CLAY_III_DEMO_SCRIPT.md](docs/CLAY_III_DEMO_SCRIPT.md)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
