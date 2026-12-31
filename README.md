# GLACIER (LOFI CITADEL)

**Non-Custodial Sui Mainnet Token Forensics, Multi-DEX Market Terminal & Pre-Sign Transaction Safety Suite.**

> **Current Production Status (`2026-12-31` · Track A Live / Track B Deferred):**
> - **Track A (Live Zero-Custody Mainnet App & Edge Worker):** https://loficitadel.tgbakash64.workers.dev · Public repo: https://github.com/TGBAKASH/loficitadel
> - **Real Mainnet Proof #1 — 0%-Fee Storage Rent Reclaim:** [`BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`](https://suiscan.xyz/mainnet/tx/BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM) (`+887,901 MIST` net reclaimed, `0%` protocol fee)
> - **Real Mainnet Proof #2 — Swap Output Parity:** [`7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`](https://suiscan.xyz/mainnet/tx/7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe) (`99.7779%` swap output / `99.6588%` all-in after gas)
> - **Track B (`move/glacier_guard` v2):** **`74/74` Sui Move unit tests passing** — strictly **`DEFERRED_AUDIT_MULTISIG`** (never hot-wallet published; held pending external audit + 2-of-3 hardware multisig). All 9 legacy experimental Move packages stay `QUARANTINED_PROTOTYPE`.

Built for **CLAY Hackathon III** (`hackathon.lofitheyeti.com`), uniting **10-rule Pool Integrity Guard** (`poolIntegrityGuard.ts` filtering spoofed 1-sided LP, wrapper/zombie pools, impostor tickers, and wash loops), **4-tier `$0` keyless backup routing** (Native 5-DEX Directory, DeepBook v3, aliased Sui GraphQL swap decoding, DexScreener, Hyperliquid/Gate.io perps, DefiLlama), **all 27 DeepBook v3 CLOB orderbooks + 80–120+ verified AMM assets**, **Plain-English `/info` Glossary**, **Theme-True `/tribunal` Pre-Sign Check Simulator**, **real NIST FIPS 203/204/205 post-quantum cryptography (`AEGIS-Q`)**, **Walrus storage receipts**, and **direct Clean Water donations**.

## Live On-Chain Proof (Sui Testnet · Epoch 1322)
- **`citadel_core` Package:** [`0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6`](https://suiscan.xyz/testnet/object/0x116b99aef1f7f187ebe8d7a7a007befc6e1ba7f125aaa99407eec37f080fdba6) (Tx [`5Q67wmk1cobTpf4yZEjwM1Jwg7wHq184PysK19HJNDy6`](https://suiscan.xyz/testnet/tx/5Q67wmk1cobTpf4yZEjwM1Jwg7wHq184PysK19HJNDy6), `1.160364 SUI` gas)
- **`aegis_vault` PolicyVault Package:** [`0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770`](https://suiscan.xyz/testnet/object/0x3d275c08ebc2536688222d801c9cae73a54a0cef1644e34d037a63e035f6d770) (Tx [`77uUh65vAmKvEggRPAmJquu1SXcCdwiK3pj9mUS8qYn`](https://suiscan.xyz/testnet/tx/77uUh65vAmKvEggRPAmJquu1SXcCdwiK3pj9mUS8qYn), `1.085019 SUI` gas, Checkpoint `421142162`)
- **Live Demo `PolicyVault` Object:** `0x51e639448410f28b8878b36804057e123476b84c82e69487b2d6163fd94254c9` (`0.50 SUI/24h` cap, `1.50%` max slippage — live Testnet validator dry-runs prove `0.10 SUI → SUCCESS`, `5.00 SUI → MoveAbort #7 ESpendCapExceeded`, stranger pause → `OBJECT_OWNERSHIP_GUARD`)
- **Live Site (Cloudflare Workers Static Assets):** https://loficitadel.tgbakash64.workers.dev (full deployment IDs in [docs/TESTNET_DEPLOYMENTS.md](docs/TESTNET_DEPLOYMENTS.md))
- **Display V2:** `move/yeti_legends/sources/yeti_pass.move` uses `sui::display_registry` (zero Display V1 deprecation warnings).

## 2-Minute Judge Demo Path
1. **0:00 – Overview & Universal Safety Check:** Paste any website URL, `0x...::mod::COIN`, wallet, or Sui tx digest — or hit **Reclaim Locked SUI** straight into the **Sui Incinerator** (`0%` fee, 3-step read-only → validator dry-run → connect wallet & claim; verified `+0.027697 SUI` net profit on Lofi Foundation Mainnet wallet).
2. **0:30 – On-Chain Guardrail Vault (Live Testnet):** Open **Security Shield → Guardrail Vault**, click **Test Valid (0.10 SUI)**, then **Try Rogue AI (5.00 SUI)** to watch real Sui Testnet validators abort with `ESpendCapExceeded #7`, plus **Verify Our Deployer Caps** for honest self-audit transparency.
3. **1:00 – Multi-DEX Router, Surplus Proof & Slippage Curve:** Open **DeepBook Market → Live Multi-DEX Router** (`Cetus v3`, `Aftermath SOR`, `Turbos`, `Bluefin`, `FlowX`, `DeepBook v3`), inspect CoW-style **Surplus Proof & MEV / Slippage Advisor**, and hit **Measure Slippage Curve** (`0.2× / 1× / 5× / 25×`).
4. **1:30 – Flagship `YETI SQUAD` & Yeti Runway:** Test **Test Rug Veto** + **Simulate Tamper (1-byte)** (`ML-DSA-65`), browse the 6 canonical Yetis on **Yeti Runway**, and export `1200×630` PNG proof cards or `4K` renders in **Flurry Studio**.

*Honest Data Provenance:* Every view displays live source badges (`LIVE MAINNET`, `LIVE TESTNET`, `LIVE LLM`, `REAL PQC CRYPTO`, `ENGINE · DETERMINISTIC`, or `SANDBOX`). Simulated previews are never presented as executed on-chain transactions.

## Highlights (11 Interactive Views · 13 Product Modules)
1. **Grand Glacial Sanctuary** — Continuous 3D sanctuary with canonical rigged Blender 4.2 Lofi Yeti Guardian, reactive `AEGIS-Q` quantum lattice dome, Catmull-Rom spline tour, `Simple / Pro` toggle, and 3 zero-wallet demo personas.
2. **YETI SQUAD — Live 3D Mission Swarm (Flagship)** — 5 specialist Yeti agents (`GLACIER`, `SENTINEL`, `ROUTER`, `ARCHIVIST`, `RIPPLE`) on a 3D War Table with animated FlowBeam hand-offs, `SENTINEL VETO` challenge loop, 1-byte tamper detection, clickable `@agent` filter chips, `0.5×–2×` replay scrubber, and **in-browser `ML-DSA-65` hash-chained post verification**.
3. **3D Walrus Archive** — Paste any Blob ID -> deterministic refracting cryo-crystal, `v1 → v2` Crystal Lineage Diff, interactive **GF(2⁸) Red Stuff node-crash simulator**, Quilt bundler, **ML-KEM-768 + AES-256-GCM PQ Capsule**, and Crowd-Immune **Threat Crystal Network** (anti-Sybil 3-actor dispute quorum).
4. **Mystic Yetis Holo-Vault & `Lofi Legends XP`** — **12 canonical archetypes** inspired by TradePort 1/1s & `@lofitheyeti` posts, `Comic Ink Cel` / `Studio PBR` toggle, Frozen → Reveal thaw monolith, live Sui GraphQL owned-NFT lookup, Kiosk filter, quest jump links, and dynamic `YetiPass` tablet.
5. **DeepBook v3 Glacier Terminal** — Grounded 3D L2 depth canyon heightmap with 24h replay scrubber, slippage laser, DEX route comparison, and **Dust-to-`$LOFI` Forge** with `1%–5%` clean-water split + Balance-Diff Clear-Signing Firewall drawer.
6. **Yeti Shield — Move Bytecode X-Ray & `AEGIS-Q`** — 3D capability & call-graph scanner, `$LOFI` A+ immutable verification, **Quantum Readiness** (`Ed25519` / `Hybrid PQ` / `SLH-DSA` posture simulation & live browser CPU benchmark), whale cluster map, **Anti-Clipper Address Poisoning Checker**, and homoglyph/phishing wallet cleaner.
7. **The Wellspring — Clean Water Globe** — Real UTC solar-terminator Earth globe linking Pakistan, Nigeria, Ghana, Niger & Puerto Rico + **zoomable 3D Pakistan Solar Water Well cutaway diorama** (`$230K+` raised, `65,000 L/day` across 6 solar facilities) with 7 interactive stages and XML-escaped SVG certificates.
8. **Lofi Flurry Studio** — 4 sculpted Blender backdrops (`GlacierPeak`, `TokyoAlley`, `SolarWellSite`, `LunarOrbit`), 8 baked armature poses, optical lenses (`35/50/85mm`) with dynamic DOF focus, Builder Trading Cards, 2×2 collage, 4K PNG & WebM turntable export.
9. **Glacial Trials 3D Arena** — 5 non-mirror archetype bosses (`Frost Scout` → `Solar Sovereign`) with elemental bias & scaled HP, adaptive AI tactician, `Cryo / Gale / Tectonic / Aurora` duels, and SHA-256 **Commit-Reveal** escrow with wrong-salt rejection.
10. **Open-Source Embeddable SDKs** — `@lofi-citadel/embed-walrus-3d` & `@lofi-citadel/embed-sui-shield` with live interactive previews & copyable snippets.
11. **Ops Console, Accessibility & i18n** — Loopback/token-gated telemetry console, global Emergency Circuit Breaker (`PAUSED` banner + reactive dome), active security posture grid, lazy-loaded per-district bundles, `EN / ES / ZH / KO` 100% key parity, `2D Reduced-Motion Fallback`, and keyboard shortcuts (`1–9/0/-`, `⌘K`, `H`, `C`, `P`, `M`, `?`, `Esc`).

## Security Posture (2025–2026 Hardening)
- Strict CSP (`default-src 'self'`, `'wasm-unsafe-eval'`), `COOP`/`CORP: same-origin`, `Permissions-Policy`, `nosniff`, and `no-store`.
- Fail-closed production secrets (`LOFI_ADMIN_TOKEN`, `WEBHOOK_HMAC_SECRET`), timing-safe token comparison, HMAC timestamp + `NonceReplayCache` anti-replay.
- WebSocket `Origin` allowlist anti-CSWSH (`1008` close on unauthorized origins) & SSRF hostname/port allowlist on RPC/Walrus/AI proxies.
- PromptGuard + client firewall blocking Unicode tag smuggling, invisible characters, MCP tool poisoning (`tools/list`, `call_tool`), durable-nonce / unlimited-approval lures, and XML envelope escapes.
- `.npmrc` supply-chain hardening (`ignore-scripts=true`, `audit=true`, `engine-strict=true`), `npm audit`: **0 vulnerabilities**.
- Anti-clipper vanity-address poisoning detector, Clear Signing chain mismatch checks, and 3-actor anti-Sybil threat crystal dispute quorum.

## Quick Start
```bash
npm install
npm run build:packages
npm run build:services
npm run build:web
npm run test
npm run verify:shaders
npm run verify:secrets
```

Run the Python AI Orchestrator & tests (supports free Google AI Studio `GEMINI_API_KEY`, free offline `OLLAMA_MODEL`, or zero-key `deterministic_local`):
```bash
cd services/ai-orchestrator
python -m pytest -q
# Optional free live AI (server-side only — never put in frontend env):
# $env:GEMINI_API_KEY="your-key"        # defaults to gemini-3.5-flash-lite
# OR $env:OLLAMA_MODEL="llama3.2"       # offline loopback 127.0.0.1:11434
uvicorn app.main:app --host 127.0.0.1 --port 8011
```

Deploy Frontend to Cloudflare Workers Static Assets / Pages (zero cost):
```bash
npm run build:packages && npm run build:web
npx wrangler deploy   # uses root wrangler.jsonc -> ./apps/web/dist
```

## Verified Status Snapshot (2026-12-23)
| Check | Result |
| :--- | :--- |
| `npm run lint` | **PASS** (`0 errors, 0 warnings`) |
| `build:packages` / `build:services` / `build:web` | **PASS** |
| `npx vitest run` | **PASS** (`10/10` unit+api files, `48/48` tests) |
| `RUN_LIVE_TESTS=1 npx vitest run tests/integration/live-network.test.ts` | **PASS** (`9/9` real Mainnet + Testnet + Walrus tests) |
| `python -m pytest -q` | **PASS** (`25 passed, 1 warning`) |
| `sui move test` (8 packages, `sui 1.86.1`) | **PASS** (`aegis_vault 9/9`, total `36/36` tests) |
| `verify:shaders` / `verify:secrets` / `npm audit --omit=dev` | **PASS** (`14/14` shaders, `0` secrets, `0` vulns) |
| Playwright E2E (`desktop` + `mobile`, all 11 districts) | **PASS** (`4/4` tests, `0` 404s, `0` console errors, `0` pageerrors) |

Test all 8 Sui Move 2024 packages (requires Sui CLI `1.86.1+`):
```bash
Get-ChildItem move -Directory | ForEach-Object { sui move test --path $_.FullName }
```

Rebuild all 55 Blender 4.2 `.glb` assets:
```bash
blender --factory-startup --background --python tools/blender-pipeline/build_all.py -- --mode fast --out apps/web/public/models --skip-hdri
node tools/blender-pipeline/optimize_assets.mjs apps/web/public/models
```

## Documentation
- [TESTNET_DEPLOYMENTS.md](docs/TESTNET_DEPLOYMENTS.md)
- [IMPLEMENTATION_LOG.md](docs/IMPLEMENTATION_LOG.md)
- [ARCHITECTURE_AFTER_TRANSFORMATION.md](docs/ARCHITECTURE_AFTER_TRANSFORMATION.md)
- [NEXT_SESSION_HANDOFF.md](docs/NEXT_SESSION_HANDOFF.md)
- [ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [3D_MODELING_BIBLE.md](docs/3D_MODELING_BIBLE.md)
- [SECURITY_THREAT_MODEL.md](docs/SECURITY_THREAT_MODEL.md)
- [ORACLE_MULTI_TENANT_RUNBOOK.md](docs/ORACLE_MULTI_TENANT_RUNBOOK.md)
- [MOVE_AUDIT_NOTES.md](docs/MOVE_AUDIT_NOTES.md)
- [SDK_GUIDE.md](docs/SDK_GUIDE.md)
- [CLAY_III_DEMO_SCRIPT.md](docs/CLAY_III_DEMO_SCRIPT.md)
