# LOFI CITADEL — System Architecture

> **Status:** Flagship Hackathon Architecture (`CLAY Hackathon III — Track 2: AI Product`)
> **Monorepo:** `npm workspaces` + Turborepo (`Node 22+` / `Python 3.12` / `Sui Move 2024.alpha`)
> **Verified Mainnet Anchors:** `$LOFI` (`0xf22da9a2...c7c17503::LOFI::LOFI`), `MysticYetis` (`0xb07b09b0...b061bee::mystic_yeti::MysticYeti`), `Lofi Foundation` (`0xb1a99b21...66ce69c`)
> **Citadel Testnet Package IDs:** `[TBD upon sui client publish]`

---

## 1. High-Level Monorepo Architecture

```mermaid
flowchart TD
    subgraph Client["Browser / Edge Client (React 19 + WebGL2 + R3F)"]
        Web["apps/web\n(12 Product Modules + 7 3D Worlds + 2D Fallback)"]
        Engine["engine/ + shaders/\n(AgX, N8AO, Selective Bloom, 10 GLSL Shaders, QualityGovernor)"]
        Crypto["Client-Side WebCrypto\n(AES-256-GCM Capsule Cipher + Non-Custodial Wallet Signer)"]
        Embed["Standalone Open-Source SDKs\n@lofi-citadel/walrus-3d & @lofi-citadel/sui-shield"]
        Web --> Engine
        Web --> Crypto
        Embed -.-> Web
    end

    subgraph Shared["Shared TypeScript Packages (packages/*)"]
        SharedTypes["packages/shared-types\n(Zod Schemas, Error Codes, Lofi Constants, i18n Keys)"]
        MathPhysics["packages/math-physics\n(GF(2^8), Noise, Splines, WGS84, ForceGraph3D, RiskMath)"]
        WalrusSDK["packages/walrus-sdk\n(NodePool, Quilt, RedStuff, CrystalCompiler, DAG, Diff)"]
        SuiEngine["packages/sui-engine\n(DualNetwork, MysticScanner, BytecodeAuditor, DeepBook, PTB Firewall)"]
        WalrusSDK --> MathPhysics
        WalrusSDK --> SharedTypes
        SuiEngine --> MathPhysics
        SuiEngine --> SharedTypes
    end

    subgraph Edge["Caddy Reverse Proxy (Oracle ARM64 92.4.69.154)"]
        Caddy["caddy.service (:443 TLS)\nCSP + HSTS + X-Frame-Options: DENY + Rate Limit"]
    end

    subgraph Backend["Isolated 5-Service Backend (lofi_citadel / lofi_ai UIDs)"]
        API["services/api-gateway\nFastify TS (127.0.0.1:8010)\nREST + WS Hub + OpenAPI + Gas Relay"]
        DB[("Embedded SQLite 3 (WAL)\n/opt/apps/lofi-citadel/data/citadel.sqlite\nZero Shared MongoDB")]
        AI["services/ai-orchestrator\nPython 3.12 FastAPI\n/run/lofi-citadel/ai.sock (Unix Socket Only)"]
        Indexer["services/sui-indexer\nCheckpointed Event Pollers + DLQ"]
        Telemetry["services/telemetry-worker\nDeepBook RingBuffer, Quorum, Cgroup Reader"]
        Alerts["services/alert-webhooks\nDiscord / Telegram / Generic HMAC Dispatchers"]

        API <--> DB
        API <-->|"0660 UDS"| AI
        Indexer --> DB
        Telemetry --> DB
        Alerts --> DB
        Telemetry --> Alerts
        Indexer --> Alerts
    end

    subgraph External["Allowlisted External Networks (Anti-SSRF Enforced)"]
        SuiMain["Sui Mainnet (Read-Only)\nfullnode.mainnet.sui.io\nsui-mainnet.mystenlabs.com/graphql"]
        SuiTest["Sui Testnet (Write / Sandbox)\nfullnode.testnet.sui.io\nsui-testnet.mystenlabs.com/graphql"]
        WalrusNet["Walrus Decentralized Storage\nMysten + Staketab Publishers/Aggregators\n(Red Stuff 2D Erasure Coding)"]
        DeepBook["DeepBook v3 CLOB\nLOFI_SUI / DEEP_SUI / SUI_USDC"]
        LLM["Optional LLM API\n(Falls back to local_deterministic)"]
    end

    subgraph Move["7 Sui Move 2024.alpha Packages (move/*)"]
        M1["citadel_core"]
        M2["walrus_oracle"]
        M3["yeti_legends"]
        M4["deepbook_forge"]
        M5["water_steward"]
        M6["glacial_trials"]
        M7["kiosk_bridge"]
    end

    Web --> WalrusSDK
    Web --> SuiEngine
    Web -->|"HTTPS / WSS"| Caddy
    Caddy -->|"127.0.0.1:8010"| API
    API --> SuiMain
    API --> SuiTest
    API --> WalrusNet
    Indexer --> SuiMain
    Indexer --> SuiTest
    Telemetry --> DeepBook
    Telemetry --> WalrusNet
    AI -.->|"Optional"| LLM
    SuiEngine --> Move
    SuiMain --- DeepBook
    SuiTest --- Move
```

---

## 2. Monorepo Directory Topology

| Workspace Path | Language / Runtime | Primary Responsibility |
| :--- | :--- | :--- |
| `packages/shared-types` | TypeScript + Zod | Canonical ecosystem addresses ([lofi.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/shared-types/src/constants/lofi.ts)), Move/API error codes ([errors.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/shared-types/src/constants/errors.ts)), all domain Zod schemas, and typed `en`/`es`/`zh`/`ko` i18n keys ([keys.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/shared-types/src/i18n/keys.ts)). |
| `packages/math-physics` | TypeScript | Seedable `xoshiro128` PRNG, 3D simplex/FBM/Voronoi/curl noise, polyhedra & spline math, WGS84 geodesics & UTC solar terminator, damped springs, Barnes-Hut 3D force graph, `GF(2^8)` Reed-Solomon erasure coding, Gini/HHI/Shannon entropy analytics. |
| `packages/walrus-sdk` | TypeScript | Failover Walrus HTTP/gRPC node pool, streaming chunk reader, WebCrypto AES-256-GCM capsule cipher, multi-file Quilt bundler, Red Stuff 2D sliver simulator, deterministic 3D crystal geometry compiler, DAG lineage resolver, binary/JSON diff engine. |
| `packages/sui-engine` | TypeScript | Dual-network Mainnet-read/Testnet-write client, SuiNS resolver, Mystic Yeti + Kiosk dynamic-field scanner, `$LOFI` & `Lofi Legends XP` calculators, Move bytecode capability auditor, whale cluster analyzer, spam classifier, DeepBook v3 book client & router, Dust-to-`$LOFI` PTB Forge, `devInspectTransactionBlock` dry-run firewall, zkLogin session helper. |
| `packages/embed-walrus-3d` | TypeScript / React | Standalone embeddable `<WalrusCrystal3D />` and vanilla `mountWalrusCrystal(el, opts)` widget. |
| `packages/embed-sui-shield` | TypeScript / React | Standalone embeddable `<YetiShieldBadge />` and headless `auditCoinPackage()` utility. |
| `apps/web` | React 19 + R3F + WebGL2 | All 12 product modules, 7 interactive 3D worlds + Glacial Arena, custom studio rendering engine, 10 GLSL shaders, Arctic Swiss design system (`Simple`/`Pro`, `⌘K`, `EN/ES/ZH/KO`, 2D Reduced-Motion fallback). |
| `services/api-gateway` | Node 22 + Fastify TS | Loopback REST + WebSocket hub (`127.0.0.1:8010`), embedded SQLite WAL store, anti-SSRF/rate-limit/HMAC middleware, live OpenAPI generator, capped Testnet zkGas relay. |
| `services/sui-indexer` | Node 22 + TS | Checkpointed pollers for Foundation donations, Mystic Yetis Kiosks, Walrus proofs, Yeti Legends XP, DeepBook events, and Glacial Trials settlements with DLQ retry. |
| `services/ai-orchestrator` | Python 3.12 + FastAPI | Unix-socket-only AI service (`/run/lofi-citadel/ai.sock`), XML prompt-injection guard, Move static analyzer, 4 tool-calling personas, Walrus DAG reasoning trace builder, 3-tier minimax Glacial Trials tactician. |
| `services/telemetry-worker` | Node 22 + TS | DeepBook ring buffer, Cetus aggregator probe, Walrus quorum checker, RPC latency/error monitors, Linux cgroup v2 reader, anomaly detectors, SQLite retention compaction. |
| `services/alert-webhooks` | Node 22 + TS | Outbound Discord, Telegram, and HMAC-SHA256 webhook dispatcher with subscription filtering and exponential backoff queue. |
| `move/*` | Sui Move 2024.alpha | 7 audited modular packages: `citadel_core`, `walrus_oracle`, `yeti_legends`, `deepbook_forge`, `water_steward`, `glacial_trials`, `kiosk_bridge`. |
| `tools/blender-pipeline` | Python (`bpy`) + Node | Headless Blender 4.2 procedural sculpting, 2K PBR baking, LOD0–LOD2 generation, Meshopt + KTX2/Basis optimization, automated mesh QA verifier. |
| `infra/oracle` | Shell / systemd / nftables | Zero-blast-radius multi-tenant Oracle ARM64 isolation pack (`bootstrap-users.sh`, systemd sandboxes, `lofi-isolation.nft`, `citadel.caddy`, `verify-isolation.sh`). |
| `scripts/*` | Node ESM | Zero-dependency CI tooling: [loc-audit.mjs](file:///c:/Users/tgbak/lofi%20hackathon/scripts/loc-audit.mjs), [secret-scan.mjs](file:///c:/Users/tgbak/lofi%20hackathon/scripts/secret-scan.mjs), `verify-env.mjs`. |

---

## 3. Data Flow Across All 12 Product Modules

Every module separates **read-only live telemetry** from **non-custodial user-signed mutations** and supports both `Simple` (plain-English guidance, zero jargon) and `Pro` (tabular-nums telemetry, raw ABI/byte metrics, PTB payloads) views without reloading state.

| # | Module | Primary Data Inputs | Processing Path | Persistence & On-Chain Output |
| :- | :--- | :--- | :--- | :--- |
| **1** | **Grand Glacial Sanctuary** | Persona presets (`explorer`, `collector`, `quant`), district health summary | `AssetStreamer` + `CameraRig` Catmull-Rom rail; zero-wallet guest state hydration | Local UI store (`useCitadelStore`); zero required writes |
| **2** | **3D Walrus Archive** | User drag-drop file(s), Blob ID, or encrypted capsule passphrase | `walrus-sdk`: SHA-256 entropy → `crystal/geometryCompiler.ts` → `GF(2^8)` Red Stuff matrix; optional WebCrypto AES-256-GCM encryption | Walrus `PUT /v1/blobs`; optional `walrus_oracle::blob_proof::anchor_blob` (`[TBD upon sui client publish]`) |
| **3** | **Mystic Yetis Holo-Vault & `Lofi Legends XP`** | Sui Mainnet GraphQL ownership + Kiosk dynamic fields (`0xb07b09b0...`) | `mysticScanner.ts` unwraps Kiosks, classifies 4 tiers (`OG` 3,100 / `Sage` 1,800 / `Legend` 620 / `Mystic 1/1` 35), computes rarity & weighted XP | SQLite `xp` cache; Testnet `yeti_legends::yeti_pass` mint/upgrade & quest claims |
| **4** | **DeepBook v3 Glacier Terminal** | Live L2 books (`LOFI_SUI`, `DEEP_SUI`, `SUI_USDC`), DEX quotes, wallet coins | `telemetry-worker` ring buffer → 24h `DepthTerrainSlice` mesh; `dustForge.ts` batches `< $5` dust coins with optional `100–500 bps` (`1%–5%`) clean-water split | Dry-run via `devInspectTransactionBlock`; user-signed PTB invoking `deepbook_forge::forge_router` |
| **5** | **Yeti Shield — Move Bytecode X-Ray** | Normalized Move modules, coin holder snapshots, wallet objects | `bytecodeAuditor.ts` extracts capability graph (`TreasuryCap`, `DenyCap`, `UpgradeCap`, `AdminCap`); `holderCluster.ts` computes Gini/HHI; `ai-orchestrator` static rules | Signed `AuditDossier` JSON pinned to Walrus + anchored in `walrus_oracle` (`content_kind = 0`) |
| **6** | **The Wellspring — Clean Water Globe** | Live `0xb1a99b21...` treasury events, 5 GPS site anchors (`FOUNDATION_SITES`) | `geodesic.ts` projects WGS84 coordinates & live UTC solar terminator; `SolarWellCutaway` animates `65,000 L/day` benchmark flow | `water_steward::steward_badge` evolving NFT (Bronze/Silver/Gold/Glacier) + Walrus certificate |
| **7** | **Lofi Flurry Studio** | Selected 3D stage (`GlacierPeak`, `TokyoAlley`, `SolarWellSite`, `LunarOrbit`), lens (`35`/`50`/`85mm`), Yeti pose, telemetry overlay | Offscreen high-res `ExportRenderer.ts` renders 4K PNG, WebM (`MediaRecorder`), or GIF frame stack | Optional 1-click Walrus upload (`content_kind = 2` `flurry_card`) + X share brief |
| **8** | **Glacial Trials 3D Arena** | Player stance (`Cryo`, `Gale`, `Tectonic`, `Aurora`), Blake2b commit salt | AI sparring runs `minimaxTactician.py` (`initiate`/`tactician`/`grandmaster`); PvP runs commit-reveal escrow (`180_000 ms` timeout) | `glacial_trials::arena` settlement + Walrus replay blob (`content_kind = 3`) |
| **9** | **Universal AI Copilot (`⌘K`)** | User prompt (text/voice), active district context, untrusted chain strings | `api-gateway` → `/run/lofi-citadel/ai.sock` → `xmlEnvelope.py` quarantine → Zod tool call (`auditor`, `strategist`, `chronicler`, `creative_director`) → `dryRunFirewall.ts` | Structured `ReasoningTraceNode[]` serialized as `traceBlobReadyJson` for optional Walrus pinning |
| **10** | **Open-Source Embeddable SDKs** | External dApp props (`blobId`, `coinType`, `network`) | Zero-config React/vanilla bundles hitting read-only API/Walrus endpoints | Consumer-side integration; OpenAPI spec + HMAC alert webhooks |
| **11** | **Accessibility & i18n** | OS `prefers-reduced-motion`, viewport size, locale (`en`/`es`/`zh`/`ko`), Guest toggle | `ReducedMotionFallback.tsx` renders 2D Swiss-editorial views (`DepthTable2D`, flat telemetry cards) preserving 100% functional parity | Browser local storage preferences |
| **12** | **Security & Telemetry Console** | Linux cgroup v2 stats, RPC/Walrus quorum probes, rate-limit buckets, audit log | Loopback/admin-token gated Fastify `/api/admin/*` + WebSocket `telemetry` channel | Controls `citadel_core` circuit breaker pause state and alerts retention |

---

## 4. Dual-Network Routing (Mainnet-Read / Testnet-Write)

`LOFI CITADEL` deliberately splits blockchain reads and writes across Sui networks in `packages/sui-engine/src/clients/dualNetwork.ts` so visitors experience authentic live ecosystem data without risking Mainnet funds during hackathon exploration or sandbox demos.

| Operation Class | Target Network | Transport & Endpoint | Examples |
| :--- | :--- | :--- | :--- |
| **Ecosystem Reads** | **Sui Mainnet** | `SuiGrpcClient` (`fullnode.mainnet.sui.io:443`) + `SuiGraphQLClient` (`sui-mainnet.mystenlabs.com/graphql`) | `$LOFI` supply/balances, `MysticYetis` `5,555` Kiosk ownership, `Lofi Foundation` `0xb1a9...` treasury inflows, DeepBook v3 L2 orderbooks, Move bytecode auditing of real Mainnet packages |
| **Sandbox / Citadel Contract Writes** | **Sui Testnet** (default; Mainnet switchable post-audit) | Wallet-signed PTB via `@mysten/dapp-kit` → `fullnode.testnet.sui.io:443` | `anchor_blob`, `mint_pass`, `upgrade_pass`, `donate_water`, `create_trial`, `join_trial`, `reveal_trial`, `claim_timeout`, Dust-to-`$LOFI` dry-run/demo execution |
| **Dry-Run Simulation** | Matches target PTB network | `devInspectTransactionBlock` | Pre-sign balance diff calculation, gas estimation (`computation + storage - rebate`), object create/mutate/delete audit |
| **Optional Gas Sponsorship** | **Sui Testnet ONLY** | `services/api-gateway/src/relay/zkGasStation.ts` | Disabled by default (`GAS_RELAY_ENABLED=false`); strictly capped at `0.05 SUI / IP / day` using faucet-only micro-balance |

**Resilience Controls in `dualNetwork.ts`:**
- Request coalescing deduplicates concurrent identical GraphQL/RPC queries inside the same tick.
- Exponential backoff with full jitter prevents thundering-herd retries on HTTP `429`/`503`.
- Rolling EWMA latency and error-rate tracking feeds `RpcQuorumSchema` in the Operations Console.
- All external hostnames are strictly validated against `ALLOWED_EXTERNAL_HOSTS` from [lofi.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/shared-types/src/constants/lofi.ts#L337-L348).

---

## 5. Walrus Red Stuff 2D Erasure-Coding Pipeline

Walrus provides decentralized blob storage using **Red Stuff**, a two-dimensional erasure-coding protocol combining primary and secondary sliver matrices so any blob can be reconstructed efficiently even when storage nodes fail. `LOFI CITADEL` implements both real Walrus network storage (`PUT /v1/blobs`, `GET /v1/blobs/:id`) and an authentic browser/Node `GF(2^8)` mathematical simulator (`packages/math-physics/src/coding/galoisField256.ts` + `packages/walrus-sdk/src/redstuff/simulator.ts`).

```mermaid
flowchart LR
    File["Input File / Quilt / Capsule\n(Optional AES-256-GCM Ciphertext)"] --> Hash["SHA-256 Digest\n& 64-Bucket Shannon Entropy"]
    Hash --> Split["2D Matrix Framing\n(dataRows x dataCols + parityRows/Cols)"]
    Split --> GF["GF(2^8) Encoding\n(Primary + Secondary + Parity Slivers)"]
    GF --> Pool["Multi-Node Failover Pool\nMysten + Staketab Endpoints"]
    GF --> Crystal["crystal/geometryCompiler.ts\nPolyhedron Genus, Crack Density,\nAbsorption, Sliver Vectors"]
    Crystal --> Render["walrusSliverCrystal.glsl.ts\nInteractive 3D Cryo-Crystal"]
    Pool --> Oracle["walrus_oracle::blob_proof\nOn-Chain Content Kind & DAG Edge"]
    Render --> Sim["Interactive Kill-Node Simulator\nMark nodes offline -> Reconstruct via GF(2^8)\nVerify SHA-256 root match"]
```

**Deterministic Crystal Mapping:**
- `seedHex` (SHA-256 of Blob ID + payload digest) drives `xoshiro128` for reproducible polyhedron geometry (`icosahedron`, `dodecahedron`, `octa_prism`, or `stellated_core`) with `subdivisions` in `[1..3]`.
- `entropyBuckets64` (64 normalized byte-frequency entropy buckets) feeds both the 3D crystal's shader rim heatmap and the **3D Byte-Entropy Terrain** heightfield.
- `content_kind` maps directly to `walrus_oracle` codes: `0=audit`, `1=capsule`, `2=flurry_card`, `3=replay`, `4=certificate` (plus off-chain UI kinds `quilt` and `generic`).
- **Node Pool Failover (`nodePool.ts`):** Routes across `testnet-mysten-pub`, `testnet-staketab-pub`, `testnet-mysten-agg`, `testnet-staketab-agg`, `mainnet-mysten-pub`, and `mainnet-mysten-agg` using latency EWMA and per-node circuit breakers.
- **Client-Side Private Capsules (`capsuleCipher.ts`):** Passphrase-derived `PBKDF2-SHA256` (`100,000–2,000,000` iterations) or `HKDF-SHA256` produces an `AES-256-GCM` key strictly inside WebCrypto. Only the `EncryptedCapsuleHeader` metadata and ciphertext reach Walrus; neither `api-gateway` nor `ai-orchestrator` ever receives plaintext or key material.

---

## 6. Isolated 5-Service Backend Topology

Designed to run safely on multi-tenant Oracle ARM64 (`92.4.69.154`) alongside existing production services with zero shared databases, zero privilege escalation, and strict loopback/Unix-socket boundaries.

| Service | Runtime & UID | Bind / IPC | Memory / CPU Cap | Responsibilities |
| :--- | :--- | :--- | :--- | :--- |
| `api-gateway` | Node 22 Fastify (`lofi_citadel`) | `127.0.0.1:8010` (Caddy-only ingress via `nftables`) | `1024M` / `60%` / `128 tasks` | REST API, WebSocket hub (`/ws`), OpenAPI JSON spec, Zod validation, anti-SSRF guard, rate limiting, HMAC auth, capped Testnet gas relay. |
| `ai-orchestrator` | Python 3.12 FastAPI (`lofi_ai`) | Unix socket `/run/lofi-citadel/ai.sock` (`0660`, no TCP port) | `1024M` / `60%` / `64 tasks` | XML prompt-injection defense, Move static analysis, 4 Copilot personas, Walrus DAG trace serialization, minimax Trials AI. Enforces `MemoryDenyWriteExecute=yes`. |
| `sui-indexer` | Node 22 Worker (`lofi_citadel`) | Outbound HTTPS only (no listening port) | Shared cgroup budget | Checkpointed event polling for Foundation, Kiosk, Walrus Oracle, Yeti Legends, DeepBook, Glacial Trials + DLQ retries. |
| `telemetry-worker` | Node 22 Worker (`lofi_citadel`) | Outbound HTTPS + local SQLite (no listening port) | Shared cgroup budget | DeepBook 24h ring buffer, DEX quote sampling, Walrus quorum prober, RPC health monitor, cgroup v2 stats reader, SQLite retention compaction. |
| `alert-webhooks` | Node 22 Worker (`lofi_citadel`) | Outbound HTTPS only (no listening port) | Shared cgroup budget | Subscribed event dispatch to Discord embeds, Telegram Bot API, and generic HMAC-SHA256 webhooks with exponential retry queue. |

> **Blast-Radius Guarantee:** Even a full remote code execution inside `lofi_citadel` cannot bind privileged ports, execute new binaries from writable memory, read `/opt/bots`, `/opt/apps/slugterra`, `/var/lib/mongodb`, or `/etc/caddy`, reach neighbor loopback ports (`8001`, `8002`, `8005`, `27017`, `2019`), or query OCI instance metadata (`169.254.169.254`). See [ORACLE_MULTI_TENANT_RUNBOOK.md](file:///c:/Users/tgbak/lofi%20hackathon/docs/ORACLE_MULTI_TENANT_RUNBOOK.md) and [SECURITY_THREAT_MODEL.md](file:///c:/Users/tgbak/lofi%20hackathon/docs/SECURITY_THREAT_MODEL.md).

---

## 7. Embedded SQLite 3 WAL Design

`LOFI CITADEL` intentionally avoids the shared host `mongod` (`127.0.0.1:27017`) and stores all application state inside a private embedded SQLite 3 database at `/opt/apps/lofi-citadel/data/citadel.sqlite` (`0700` directory owned exclusively by `lofi_citadel:lofi_citadel`).

**Operational Pragmas & Concurrency Model:**
```sql
PRAGMA journal_mode = WAL;          -- Concurrent readers + single serialized writer
PRAGMA synchronous = NORMAL;        -- Durable against app crash with high ARM64 IOPS
PRAGMA busy_timeout = 5000;         -- 5s backoff prevents SQLITE_BUSY under indexer bursts
PRAGMA foreign_keys = ON;           -- Strict relational integrity across repositories
PRAGMA temp_store = MEMORY;         -- Avoids spilling scratch sorts to disk
PRAGMA cache_size = -32768;         -- ~32 MiB page cache cap within 1024M MemoryMax
```

**Core Repositories (`services/api-gateway/src/db/repositories/`):**
- `blobs.ts` — Indexed Walrus Blob summaries, entropy scores, MIME types, DAG edges, anchored tx digests.
- `audits.ts` — Cached `MoveCapabilityAudit` JSON, risk grades, superseding version links, dossier Blob IDs.
- `foundation.ts` — Historical donation events (`direct`, `dust_forge_split`, `swap_split`, `flurry_campaign`), site metrics, issued certificates.
- `book.ts` — Compacted 24h DeepBook L2 `DepthTerrainSlice` snapshots and spread anomalies.
- `xp.ts` — Season XP snapshots, quest definitions/progress, referral links, leaderboard materialized views.
- `capsules.ts` — Public `EncryptedCapsuleHeader` descriptors only (**zero plaintext, zero keys**).
- `sessions.ts` — Replay-protection nonces, zkLogin ephemeral session records, daily per-IP gas relay counters.
- `alerts.ts` — Webhook subscriptions, delivery audit records, DLQ retry counters, tamper-evident operational events.

**Bounded Disk Footprint:** `services/telemetry-worker/src/compaction/retentionJob.ts` prunes granular book slices older than `48h`, completed webhook deliveries older than `14d`, and expired session/nonce rows hourly, then invokes `PRAGMA wal_checkpoint(TRUNCATE)` when WAL growth exceeds target thresholds (`sqliteWalSizeMb` monitored continuously on the Ops Console).

---

## 8. Adaptive GPU Governor Architecture (`QualityGovernor.ts`)

Because `LOFI CITADEL` runs on hardware spanning 4K desktop GPUs, MacBook Air integrated graphics, and mid-range mobile devices, `apps/web/src/engine/QualityGovernor.ts` continuously governs visual fidelity without requiring manual tweaking.

```mermaid
flowchart TD
    Frame["requestAnimationFrame Timing Sample"] --> Window["Rolling 120-Frame Buffer\nCompute p95 Frame Duration"]
    Window --> Check{"Preset == 'auto'?"}
    Check -- "No" --> Fixed["Apply User Preset\n(Ultra / Balanced / Smooth / 2D)"]
    Check -- "Yes" --> Eval{"p95 Threshold Evaluation"}
    Eval -- "p95 > 22 ms (~45 FPS)\nfor 2 consecutive windows" --> Down["Step Down Tier\n(Hysteresis prevents thrashing)"]
    Eval -- "p95 < 12 ms (~83 FPS)\nfor 3 consecutive windows" --> Up["Step Up Tier"]
    Eval -- "12 ms <= p95 <= 22 ms" --> Hold["Hold Current Tier"]
    Down --> Apply["Adjust DPR, Shadow Map,\nRefraction FBO & Particle Count"]
    Up --> Apply
    Fixed --> Apply
```

| Tier | `dpr` Cap | Shadow Resolution | Refraction / Transmission FBO | Snow / VFX Particles | PostFX Stack |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`Ultra`** | `2.0` | `2048×2048` PCSS | Full-res screen-space FBO | `16,000` instanced | Half-Res N8AO + Selective Bloom + AgX + Micro-CA |
| **`Balanced`** | `1.5` | `1024×1024` PCF | Half-res FBO | `8,000` instanced | Half-Res N8AO + Selective Bloom + AgX |
| **`Smooth`** | `1.0` | Baked / static map | Analytical Schlick fallback | `2,000` instanced | Selective Bloom + AgX (AO skipped) |
| **`2D` (Fallback)** | DOM | N/A | N/A | N/A | Swiss-editorial 2D tables (`DepthTable2D`, flat cards); activates automatically on `prefers-reduced-motion` or WebGL2 context loss |

**Safety Mechanisms:**
- `WebGLBootstrap.ts` handles `webglcontextlost` and `webglcontextrestored` events gracefully, falling back to `2D` mode immediately rather than crashing the React tree.
- `AssetStreamer.ts` uses `AbortController` cancellation on rapid district switching and explicitly disposes unused geometries, textures, materials, and render targets to prevent GPU memory leaks across extended sessions.
