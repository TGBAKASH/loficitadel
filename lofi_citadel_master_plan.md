# `LOFI CITADEL` — Studio-Grade 3D & Full-Stack Flagship Blueprint (`~90,800 LOC` | 5 Build Waves | Dec 22–30)

> **Why This Blueprint Exists (Upgraded from the Shallow Sketch):**
> A high-level feature bullet list causes coding agents to emit primitive boxes, flat lighting, and ~6,000 lines of thin boilerplate before declaring "done."
> This blueprint fixes both problems at the root:
> 1. **Real Studio-Grade 3D Pipeline (Zero Trash Primitives):** Headless **Blender 4.x `bpy` procedural sculpting, beveled masonry, IK-rigged Yeti armature, UV unwrapping, 2K PBR texture baking, LOD0–LOD2, Meshopt + KTX2/Basis compression**, paired with a calibrated **WebGL2 PBR + Subsurface Scattering + Snell Refraction + Rayleigh Atmosphere + PCSS/N8AO/AgX** rendering engine.
> 2. **Universal 12-Module Flagship Product (Useful to Everyone, Simple to Enter, Deep to Master):** Seamless **`Simple / Guide` vs. `Pro / Quant-Dev`** modes, **1-Click Zero-Wallet Guest Sandbox**, **`EN / ES / ZH / KO`** localization (honoring Lofi Foundation's Puerto Rico Spanish blockchain course), **2D Swiss-Editorial Reduced-Motion Fallback**, and **standalone embeddable open-source SDKs**.
> 3. **File-by-File Execution Lock (`5 Waves × ~17.6K–18.8K LOC = ~90,800 Genuine LOC`):** Every single wave maps to one intensive **5-hour build session** with exact file paths, concrete technical contracts, shader uniforms, Move structs, API schemas, line-count scopes, and hard exit gates—zero filler, zero copy-paste bloat, and **all 5 waves complete by Dec 29, leaving Dec 30 as pure QA, video capture & CLAY III submission buffer**.

---

## 0. Verified Environments & Toolchain Baseline

*Inspected directly on `2026-12-22` (read-only):*

| Environment | Verified Installed | Needs Installing (Wave 1 Setup) | Notes |
| :--- | :--- | :--- | :--- |
| **Local Dev (Windows)** | `Node v24.14.0`, `npm 11.9.0`, `Python 3.11.9`, `git 2.51.1` | `sui` CLI (Windows binary or WSL/Oracle), optional `blender` | Use native **`npm workspaces`** (zero dependency on `pnpm`). |
| **Oracle VM (`92.4.69.154`)** | Ubuntu 24.04 ARM64 (`aarch64`), `11 Gi` RAM (`~7.4 Gi` free), `184 G` free disk, `Node v22.24.0`, `Python 3.12.3`, `ffmpeg`, `caddy` | `blender` (headless ARM64 APT/tarball for `.glb` baking), `nftables` ruleset | `Node v22.24.0` satisfies `@mysten/deepbook-v3` (`Node 22+`). |

**Live Neighbor Services on Oracle (MUST Remain 100% Untouched):**
`storefulbot.service` (`127.0.0.1:8001`, `/opt/bots/storefulbot`) · `assistant.service` (`127.0.0.1:8002`, `/opt/bots/assistant`) · `slugterra.service` (`127.0.0.1:8005`, `/opt/apps/slugterra`) · `b4f3-paper.service` (`/opt/bots/b4f3_paper`) · `claimer.service` (`/opt/bots/claimer`) · `mongod.service` (`127.0.0.1:27017`) · `caddy.service` (`127.0.0.1:2019` admin, `:80`, `:443`) · `oci-keepalive.service`.

---

## 1. Verified Official Lofi Ecosystem Anchors

| Asset | Exact Mainnet Reference | Role Inside `LOFI CITADEL` |
| :--- | :--- | :--- |
| **`$LOFI` Coin** | `0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI` | `1B` fixed supply, `TreasuryCap` burned (MoveBit audited), traded on Cetus/Turbos/Aftermath/Bluefin/Full Sail. Reference "Gold Standard Immutable Coin" inside **Yeti Shield**, target output of **Dust-to-`$LOFI` Forge**, live depth surface in **DeepBook Glacier**. |
| **`Mystic Yetis` NFTs** | `0xb07b09b016d28f989b6adda8069096da0c0a0ff6490f6e0866858c023b061bee::mystic_yeti::MysticYeti` | `5,555` NFTs across 4 official tiers (**`OG Yetis`**, **`Sage Yetis`**, **`Legend Yetis`**, **`Mystic Yetis 1/1`**). Historic Tusky → **Walrus** migration celebrated in **Walrus Archive**. Unlocks **`Lofi Legends XP`** promised on `www.lofitheyeti.com`. |
| **`Lofi Foundation` Water** | `0xb1a99b2135e594ed62506352a79362a146dda11398cacb187cb42533b66ce69c` | Real treasury address feeding **3D Wellspring Earth Globe** & **Pakistan Solar Well Cutaway** (`$230K+` raised, `25,000+` lives, `6` solar facilities @ `65,000 L/day`, `12` wells across Pakistan/Nigeria/Ghana/Niger/Puerto Rico). |
| **Partner `AlphaCity`** | `alphacity.tech` (`Alchemy` dust-to-`$LOFI`/`$CITY` cleanup, staking, vesting, terminal) | Directly inspires our **Batch Dust-to-`$LOFI` PTB Forge** + dry-run balance simulator + optional `1%–5%` Clean-Water auto-split! |
| **CLAY III Targets** | `hackathon.lofitheyeti.com` (`Dec 31` cutoff; `$1,500` / `$700` / `$250`; **Track 2: AI Product**) | Mandatory deliverables: `Title`, `Description`, `1:1 Logo`, **Public GitHub Repo**, **`3–5 min` YouTube Video**, **Live Website**, **On-chain `Package ID`**, highlighting **Sui, Move, Walrus, DeepBook, DeFi**. |

---

## 2. Senior 3D Engineering & Visual Craft Bible (Anti-Trash Guarantee)

Every 3D frame must look **intentionally designed by a senior technical artist**, not slapped together by Three.js defaults:

### A. Visual Aesthetic & Palette ("Arctic Swiss Architectural OS")
- **Surfaces:** Abyssal Slate `#05090F` (background void — zero purple/pink AI slop!), Frosted Smoked Acrylic `rgba(11, 18, 29, 0.74)` with `1px solid rgba(186, 220, 255, 0.14)` hairline borders & `24px` blur, Glacial Porcelain `#EDF4FC`, Telemetry Slate `#7B95B5`.
- **Calibrated Accents:** Lofi Ice Cobalt `#38BDF8` (primary), Foundation Clean Aqua `#2DD4BF` (verified water/safety), Mystic Gold `#F59E0B` (1/1 Mythic / ask wall / prestige), Risk Rose `#F43F5E` (mutable Mint/Upgrade hazards).
- **Typography:** `Space Grotesk` (headers, tight tracking) · `Inter` (clean UI prose) · `JetBrains Mono` (`tabular-nums` for orderbook prices, Blob IDs, Move addresses, gas).
- **Lighting Ratio Standard (Zero Flat `ambientLight`!):**
  - **Key Light:** Glacial Daylight `5200K` (`#F0F7FF`), directional PCSS shadow caster, intensity `2.6`.
  - **Arctic Rim Light:** High-elevation Cobalt `8500K` (`#38BDF8`), intensity `1.8` isolating silhouettes cleanly against slate shadows.
  - **Quartz Bounce / Practical Fill:** Subtle ground bounce `2800K` (`#FFCE9E`), intensity `0.45` only on pedestals and Yeti chest core for warm human emotional contrast.
  - **Environment Map:** Custom procedural **PMREM HDRI Dome** generated in Blender/Three (`equirectangular` twilight ridge + overcast softbox strips) so ice, obsidian, and brushed aluminum catch realistic studio reflections!

### B. Physically Accurate Material Calibration (`IOR` & Roughness Discipline)
| Material | `IOR` | `Roughness` | `Metalness` | Special Shader / Map Stack |
| :--- | :--- | :--- | :--- | :--- |
| **Glacial Crystal / Walrus Sliver** | `1.31` | `0.06–0.14` | `0.0` | Beer-Lambert absorption + `thicknessMap` SSS + Snell screen-space refraction + subtle RGB chromatic dispersion (`0.012`) + Voronoi internal micro-fractures |
| **Packed Alpine Snow** | `1.31` | `0.78–0.92` | `0.0` | Triplanar sparkle micro-glints + soft wrap diffuse + blue shadow scatter |
| **Honed Obsidian Monolith** | `1.52` | `0.08–0.16` | `0.08` | Edge-worn bevel normal map + subtle micro-scratch roughness + gold anodized trim inlay |
| **Brushed Solar Aluminum** | — | `0.26–0.38` | `0.94` | Anisotropic streak normal + dielectric dust AO crevices |
| **Clean Water Basin / Wellspring** | `1.333` | `0.03` | `0.0` | Gerstner wave vertex offset + animated refractive caustics projected onto tiled basin floor |
| **Lofi Yeti Fur Shell** | — | `0.68–0.85` | `0.0` | Multi-layer alpha-tested fur-card shell + Kajiya-Kay specular highlight + icy blue rim wrap |

### C. Asset Production Rules (`tools/blender-pipeline/` Headless `bpy`)
1. **Zero Crude Primitives:** Every hero mesh gets **weighted bevel modifiers (`segments=3, miter='ARC'`)**, clean topology, **non-overlapping Smart UV islands**, and **baked 2K PBR maps** (`BaseColor`, `OpenGL Normal`, `ORM` packed `AO/Rough/Metal`, `Emissive`, `Thickness`).
2. **LOD & GPU Budget:**
   - **LOD0** (Hero Close-up): `25K–60K` tris, `2K KTX2` (`UASTC` normals / `ETC1S` albedo).
   - **LOD1** (Mid-shot): `8K–18K` tris, `1K KTX2`.
   - **LOD2** (Overview/Mobile): `2K–5K` tris, `512px KTX2`.
   - **Total Initial Landing Download Target:** `< 4.2 MB` compressed (`Draco/Meshopt` + lazy per-district streaming!).
3. **Post-Processing & Performance Governor (`apps/web/src/engine/`):**
   - Pipeline order: Render Pass → Half-Res `N8AO` → Selective Bloom (`threshold=1.15`, `intensity=0.35` only on HDR emissives!) → **`AgX` Tone Mapping** (zero whiteout!) → Subtle Vignette & Chromatic Micro-Aberration (`0.0004`).
   - **Adaptive GPU Governor:** Samples rolling `p95` frame duration every `120` frames; gracefully adjusts `dpr` (`2.0 → 1.0`), shadow resolution (`2048 → 1024 → baked`), refraction pass, and particle count (`16K → 2K`) so **mobile phones, MacBook Airs, and 4K desktops ALL stay silky smooth**.

---

## 3. All 12 Product Modules (Useful to *Everyone*, Easily Accessible)

| # | Module | Who Uses It Daily | Headline 3D & Interactive Craft |
| :- | :--- | :--- | :--- |
| **1** | **Grand Glacial Sanctuary** | Everyone / First-Time Visitors | Continuous 60 FPS Himalayan Sanctuary with 5 architectural districts, Catmull-Rom spline tour, **3 live Persona Sandboxes**, and **1-click `Simple` vs `Pro` mode toggle**. |
| **2** | **3D Walrus Archive** | Everyday Users, NFT Collectors, Devs | Paste ANY Blob ID or drag-drop files -> unique **3D Refracting Cryo-Crystal**. **Interactive Red Stuff 2D Erasure-Coding Node Simulator** (kill storage nodes & watch shards reconstruct!), **Multi-File Quilt Bundler**, **3D Byte-Entropy Terrain**, **Time-Travel Diff Crystal**, **DAG Lineage Constellation**, **Client-Side AES-256-GCM Encrypted Private Vault**. |
| **3** | **Mystic Yetis Holo-Vault & `Lofi Legends XP`** | `$LOFI` & NFT Holders | Full `5,555` explorer, **Kiosk unwrap scanner**, 4-tier holographic monolith shrines, **3D Trait Atelier**, engraved **Dynamic `YetiPass` NFT**, daily quests, seasonal leaderboard, referral tree. |
| **4** | **DeepBook v3 Glacier Terminal** | Traders, Whales, AlphaCity Users | **3D L2 Bid/Ask Heightmap Canyon** + **24h Replay Scrubber**, cursor slippage laser, **DeepBook vs Cetus/Turbos/Aftermath router**, **Batch Dust-to-`$LOFI` PTB Forge**, DCA/Limit dry-run intents. |
| **5** | **Yeti Shield — Move Bytecode X-Ray** | Anyone Before Buying/Signing | **3D Force-Directed Move Module & Cap Graph** (`TreasuryCap`, `DenyCap`, `UpgradeCap`), **Wallet Spam/Poison Cleaner**, Universal PTB dry-run Balance-Diff Firewall, **3D Whale/Holder Cluster Bubble Map**, Walrus-pinned signed Audit Dossiers. |
| **6** | **The Wellspring — Clean Water Globe** | Donors, Ambassadors, Public | **3D Rayleigh Earth Globe** w/ day/night terminator & city lights, **zoomable 3D Pakistan Solar Water Well cutaway diorama** (`65,000 L/day` animated flow!), live `0xb1a9...` treasury pulse beams, automated swap-split impact tracker, **Walrus Donation Certificates**. |
| **7** | **Lofi Flurry Studio** | Creators, Meme Makers, Ambassadors | **4 baked 3D studio photo-booth stages**, `35/50/85mm` camera + bokeh DOF + pose rig + live telemetry overlays -> **Export 4K PNG / WebM Turntable / GIF** -> 1-click Walrus upload + X campaign tracking. |
| **8** | **Glacial Trials 3D Arena** | Gamers, Community Tournaments | Brand-new **3D Elemental Yeti Duel** (`Cryo`, `Gale`, `Tectonic`, `Aurora`), IK choreography + hit-stop/shatter VFX, **3-tier Adaptive AI Tactician + Coach**, **Trustless 1v1 Commit-Reveal PvP Escrow**, **Walrus Replay Theater**. |
| **9** | **Universal AI Copilot (`⌘K`)** | Everyone | **4 specialized tool-calling personas** (*Auditor*, *Strategist*, *Chronicler*, *Creative Director*), **Walrus DAG Reasoning Traces**, voice input hook, strict **zero-hallucination PTB dry-run gate**, Plain-English vs Quant output. |
| **10** | **Open-Source Embeddable SDKs** | Sui Ecosystem Developers | Standalone `@lofi-citadel/walrus-3d` & `@lofi-citadel/sui-shield` npm widgets + OpenAPI spec + Discord/Telegram alert webhooks. |
| **11** | **Accessibility & i18n** | Global Audience | Zero-wallet Guest Mode, zkLogin Google-ready hook, full keyboard nav, **`prefers-reduced-motion` + 2D Swiss Fallback**, **`EN` / `ES` / `ZH` / `KO`** locales. |
| **12** | **Security & Telemetry Console** | Admin / Ops (Loopback-Gated) | Live Oracle cgroup RAM/CPU gauges, Sui RPC/Walrus publisher quorum monitors, rate-limit heatmaps, Move circuit-breaker switches, tamper-evident audit stream. |

---

## 4. Zero-Blast-Radius Oracle ARM64 Isolation (`92.4.69.154`)

Compromise of `lofi-citadel` **MUST** yield **zero** access to `storefulbot`, `assistant`, `b4f3-paper`, `claimer`, `slugterra`, `mongod`, `caddy`, or OCI metadata — and vice versa.

### Exact 5-Layer Confinement Specification (`infra/`)
1. **Dedicated Non-Login UIDs & Filesystem ACLs:**
   - Users: `lofi_citadel` (`/usr/sbin/nologin`, no sudo, no SSH) + `lofi_ai` (`/usr/sbin/nologin`).
   - Layout under `/opt/apps/lofi-citadel/`:
     - `release/` → `root:lofi_citadel` `0750` (immutable code — compromised app **cannot** modify its own JS/Python!)
     - `data/` → `lofi_citadel:lofi_citadel` `0700` (**embedded SQLite 3 WAL DB** — zero shared MongoDB `27017`!)
     - `secrets/` → `root:lofi_citadel` `0550`, env files `0440` (loaded via systemd `LoadCredentialEncrypted=` / `EnvironmentFile=` before privilege drop)
     - `/run/lofi-citadel/ai.sock` → `0660` (`lofi_citadel:lofi_ai`, internal Unix domain socket — **no TCP port exposed for AI worker**!)
2. **Systemd Kernel Mount-Namespace Sandbox (Target `systemd-analyze security ≤ 1.5 SAFE`):**
   ```ini
   [Service]
   User=lofi_citadel
   Group=lofi_citadel
   NoNewPrivileges=yes
   CapabilityBoundingSet=
   AmbientCapabilities=
   PrivateDevices=yes
   PrivateTmp=yes
   ProtectSystem=strict
   ProtectHome=yes
   ProtectKernelTunables=yes
   ProtectKernelModules=yes
   ProtectControlGroups=yes
   ProtectProc=invisible
   ProcSubset=pid
   LockPersonality=yes
   RestrictSUIDSGID=yes
   RestrictNamespaces=yes
   RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
   SystemCallFilter=@system-service
   SystemCallFilter=~@privileged @resources @mount @debug
   InaccessiblePaths=/opt/bots /opt/apps/slugterra /home/ubuntu /var/lib/mongodb /etc/caddy /root
   ReadOnlyPaths=/opt/apps/lofi-citadel/release
   ReadWritePaths=/opt/apps/lofi-citadel/data
   RuntimeDirectory=lofi-citadel
   RuntimeDirectoryMode=0750
   MemoryMax=1024M
   CPUQuota=60%
   TasksMax=128
   ```
   *(AI worker unit adds `MemoryDenyWriteExecute=yes`, `User=lofi_ai`, `MemoryMax=1024M`, `CPUQuota=60%`, `TasksMax=64`, leaving `> 5.4 GiB` RAM untouched for sibling bots!)*
3. **`nftables` UID-Matched Loopback & OCI Metadata Firewall (`infra/nftables/lofi-isolation.nft`):**
   - On `oifname "lo"` for `meta skuid { lofi_citadel, lofi_ai }`:
     - **ALLOW** `127.0.0.1:53` (DNS) and internal loopback self-check `127.0.0.1:8010`.
     - **DROP** `8001` (`storefulbot`), `8002` (`assistant`), `8005` (`slugterra`), `27017` (`mongod`), `2019` (`Caddy Admin API`!), `40000`, `22` (`ssh`).
   - On all egress for `meta skuid { lofi_citadel, lofi_ai }`:
     - **DROP** `169.254.169.254` (OCI IMDSv1/v2 credential metadata!) + RFC1918 private subnets (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`).
   - **Reverse Isolation:** On `lo`, **DROP** non-`caddy`/non-`root` UIDs connecting to `127.0.0.1:8010`.
4. **Application-Layer Security:**
   - **Non-Custodial Signing:** Zero user private keys ever hit Oracle; optional Testnet gas relay wallet holds strictly capped faucet micro-balances + per-IP daily limits.
   - **Zero Arbitrary URL Fetching (Anti-SSRF):** Backend validates strict allowlist regexes (`0x[0-9a-f]{1,64}` Package/Coin IDs, base64url Walrus Blob IDs, SuiNS `[a-z0-9-]+\.sui`). Only calls pinned official Sui/Walrus/DeepBook/LLM HTTPS hosts.
   - **Prompt-Injection Defense:** All on-chain names/descriptions/Walrus strings wrapped inside untrusted XML envelopes; AI tool calls execute strictly against typed Zod schemas + mandatory `dryRunTransactionBlock` simulation preview.
5. **Caddy Edge Hardening:** New standalone site block (e.g. `citadel.blockchain-games.site` or `yeti.blockchain-games.site`) → `reverse_proxy 127.0.0.1:8010` with strict `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `Referrer-Policy`, and burst rate limiting. Zero modifications to existing `storefulbot` / `assistant` Caddy blocks!
6. **Mandatory Lateral-Pivot Pentest (`infra/scripts/verify-isolation.sh`):**
   Automated post-deploy check verifying `sudo -u lofi_citadel` gets **100% failure** on: `ls /opt/bots`, `ls /opt/apps/slugterra`, `cat /etc/caddy/Caddyfile`, `nc -zv 127.0.0.1 8001`, `8002`, `8005`, `27017`, `2019`, `curl --max-time 2 http://169.254.169.254/opc/v2/instance/`.

---

## 5. Exact 5-Wave Execution Plan (`~90,800` Genuine Modular LOC | Dec 22 → Dec 30)

> **How to Run Each 5-Hour Quota Window:**
> Open the new repo folder (`c:\Users\tgbak\lofi-citadel`) and prompt: **`"Execute Wave N in full from lofi_citadel_master_plan.md — implement every listed file completely with zero stubs/TODOs and verify the Wave Exit Gate."`**
> Every Wave ships **`~17.6K–18.8K` real, compiled, tested lines** and ends at a clean green checkpoint!

| Wave | Window | Primary Deliverables | Exact Target LOC |
| :--- | :--- | :--- | ---: |
| **Wave 1** | Dec 22–23 | Monorepo Root, `shared-types`, `math-physics`, **Blender `bpy` 6-Asset PBR Pipeline**, **7 Sui Move 2024 Packages + Tests** | **`18,800`** |
| **Wave 2** | Dec 24 | `walrus-sdk` (Red Stuff + AES-256 + Crystal Compiler), `sui-engine`, **2 Embeddable SDKs**, **WebGL2 PBR Engine**, **10 Custom GLSL Shaders** | **`18,200`** |
| **Wave 3** | Dec 25–26 | **7 Handcrafted Interactive 3D Worlds** + **Bespoke Arctic Swiss Design System (`⌘K`, Fallbacks)** | **`18,400`** |
| **Wave 4** | Dec 27 | **5 Isolated Backend Services** (`api-gateway`, `sui-indexer`, `ai-orchestrator`, `telemetry-worker`, `alert-webhooks`) | **`17,800`** |
| **Wave 5** | Dec 28–29 | **Glacial Trials 3D Arena**, **All 12 Wired Web Modules + i18n (`EN/ES/ZH/KO`)**, **Enterprise Test/Fuzz/Playwright Suites**, **Oracle Hardening Infra**, **Docs & Audit Pack** | **`17,600`** |
| **Buffer** | Dec 30 | Full Live Smoke QA, Lateral-Pivot Pentest Sign-Off, 4K Demo Video (`3:45–4:30`), GitHub Public Release & `hackathon.lofitheyeti.com` Submission | — |
| **TOTAL** | **8 Days** | **Zero-Padding Flagship Monorepo** | **`90,800 LOC`** |

---

### WAVE 1 — Foundation, Math/GF(256), Blender 3D Pipeline & 7 Sui Move 2024 Modules (`~18,800 LOC`)

#### 1.1 Monorepo Root & Tooling (`~1,000 LOC`)
- `package.json` (`npm workspaces` across `packages/*`, `services/*`, `apps/*`), `turbo.json`, `tsconfig.base.json` (TS 6 strict, `noUncheckedIndexedAccess`), `eslint.config.mjs`, `.prettierrc`, `.gitignore`, `.env.example`, `.github/workflows/ci.yml`, `scripts/loc-audit.mjs` (tracks genuine non-blank LOC per package), `scripts/secret-scan.mjs` (blocks accidental private keys/tokens), `scripts/verify-env.mjs`.

#### 1.2 `packages/shared-types` (`~3,600 LOC`)
- `src/constants/lofi.ts` (exact `$LOFI`, `MysticYetis`, `Lofi Foundation` addresses, 5 real foundation GPS coordinates & verified solar well capacities, official Walrus nodes, DeepBook pool keys)
- `src/constants/errors.ts` (complete Move abort code tables across all 7 contracts, HTTP/WS error catalog, human-friendly Plain-English + Pro messages)
- `src/schemas/walrus.ts` (`BlobIdSchema`, `RedStuffMatrixSchema`, `SliverDescriptorSchema`, `CrystalGeometrySchema`, `QuiltManifestSchema`, `EncryptedCapsuleHeaderSchema`, `DagEdgeSchema`)
- `src/schemas/mysticYetis.ts` (4-tier enums, trait rarity weights, Kiosk listing schema, `YetiPassStateSchema`, `QuestDefinitionSchema`, `LeaderboardEntrySchema`)
- `src/schemas/deepbook.ts` (`L2BookSnapshotSchema`, `DepthTerrainSliceSchema`, `RouteQuoteSchema`, `DustCoinSchema`, `SwapIntentSchema`, `PtbSimulationReceiptSchema`, `TimeScrubFrameSchema`)
- `src/schemas/shield.ts` (`MoveCapabilityAuditSchema`, `ModuleCallGraphSchema`, `HolderClusterNodeSchema`, `RiskVectorSchema`, `SpamObjectClassificationSchema`, `AuditDossierSchema`)
- `src/schemas/foundation.ts` (`WellSiteMetricsSchema`, `DonationEventSchema`, `WaterCertificateSchema`, `ImpactCalculationSchema`, `DonorLeaderboardSchema`)
- `src/schemas/trials.ts` (`YetiStanceEnum`, `BattleCommitSchema`, `TurnActionSchema`, `ReplayFrameSchema`, `CoachCommentarySchema`)
- `src/schemas/ai.ts` (`CopilotPersonaEnum`, `ToolCallRequestSchema`, `ReasoningTraceNodeSchema`, `FlurryCampaignBriefSchema`, `UntrustedXmlEnvelopeSchema`)
- `src/schemas/telemetry.ts` (`OracleHealthSchema`, `RpcQuorumSchema`, `RateLimitMetricsSchema`, `CircuitBreakerStateSchema`, `WsEventUnionSchema`)
- `src/i18n/keys.ts` + typed message contracts covering `en`, `es`, `zh`, `ko`.

#### 1.3 `packages/math-physics` (`~3,600 LOC`)
- `src/prng/xoshiro128.ts` (seedable PRNG + SHA-256 seed derivation for deterministic blob crystals & replays)
- `src/noise/simplex3d.ts`, `src/noise/fbm.ts`, `src/noise/voronoi3d.ts`, `src/noise/curlNoise.ts` (terrain, clouds, drifting snow, crystal cracks)
- `src/geometry/polyhedra.ts` (geodesic icosahedron, stellated dodecahedron, dual mesh extrusion, radial bevel normals, tangent space computation)
- `src/geometry/splines.ts` (Catmull-Rom arc-length parameterized camera rails, cubic Bezier donation arcs, easing library)
- `src/geometry/heightmaps.ts` (bicubic interpolation, orderbook depth canyon triangulation, contour line marching squares)
- `src/earth/geodesic.ts` (WGS84 `lat/lon → Vector3`, slerp great-circle arcs, solar terminator Sun vector calculation by UTC timestamp!)
- `src/physics/springs.ts` (critically damped second-order spring integrators for camera, pose bones, UI panels, shard explode/snap)
- `src/physics/forceGraph3d.ts` (Barnes-Hut octree / velocity-Verlet 3D layout solver for Move bytecode & whale holder graphs)
- `src/coding/galoisField256.ts` (**authentic `GF(2^8)` arithmetic + Reed-Solomon / 2D erasure-coding shard recovery math** powering the interactive Walrus Red Stuff simulator!)
- `src/analytics/riskMath.ts` (Gini coefficient, Herfindahl-Hirschman concentration index, entropy across 64 byte buckets, slippage integral math).

#### 1.4 `tools/blender-pipeline` (`~4,400 LOC` — Real Sculpted `.glb` + 2K PBR + LOD0–2!)
- `common/pbr_materials.py` (procedural node graphs: subsurface glacial ice, micro-scratched obsidian, brushed solar aluminum, packed snow, fur shell cards, anodized mystic gold)
- `common/uv_bake_export.py` (Smart UV pack, Cycles 2K `BaseColor`/`Normal`/`ORM`/`Thickness`/`Emissive` bake, decimation LOD0/LOD1/LOD2 generator, glTF export with Draco/tangent/armature flags)
- `common/hdri_studio.py` (procedural arctic twilight HDRI panorama renderer -> equirectangular `.hdr` for PMREM studio reflections)
- `assets/build_lofi_yeti.py` (hero articulated **Lofi Yeti Guardian**: sculpted anatomy, brow/jaw/smile blendshapes, fur-shell layering, stylized ice goggles/scarf cloth strip, full Mixamo-compatible IK armature + 5 baked actions: `idle_breathe`, `meditate_think`, `shield_alert`, `celebrate_water`, `strike_combo`)
- `assets/build_citadel_sanctuary.py` (terraced basalt-and-glacier architectural ring, stepped snow plinths, frost arches, recessed light coves, beveled bridge walkways, central cryo obelisk)
- `assets/build_walrus_vault.py` (suspended cryo-containment ring, 8 chamfered collector pylons, rotating brass/obsidian gimbal arms around the active Blob Crystal)
- `assets/build_yeti_pedestal.py` (4-tier modular holographic slab frames: `OG`, `Sage`, `Legend`, `Mystic 1/1` crown filigree + engraved `YetiPass` chassis)
- `assets/build_solar_well.py` (authentic **Lofi Foundation Pakistan Solar Water Well cutaway diorama**: sloped PV array truss, submersible borehole casing, dual stainless filtration tanks, UV chamber, overhead gravity tank, community brass tap stand!)
- `assets/build_arena_shrines.py` (`Cryo`, `Gale`, `Tectonic`, `Aurora` elemental boundary pylons & shattered ice battlefloor tiles)
- `optimize_assets.mjs` (`@gltf-transform` pipeline: dedup, weld, meshopt compression, `toktx`/KTX2 Basis texture transcoding, manifest JSON emitter with byte budgets & triangle counts)
- `verify_assets.py` (automated polygon budget, zero-inverted-normal, UV-bounds, bone-weight, and PBR channel completeness verifier).

#### 1.5 `move/` — 7 Sui Move 2024.alpha Packages + Exhaustive Unit Tests (`~6,200 LOC`)
1. `citadel_core` (`sources/` + `tests/` ~`900 LOC`): `ProtocolConfig`, `AdminCap`, 24h timelock queue, `CircuitBreaker` pause flag, version migration gate, fee-split BPS registry.
2. `walrus_oracle` (`~950 LOC`): `WalrusBlobProof`, `DagLink`, `content_kind` (`audit`, `capsule`, `flurry_card`, `replay`, `certificate`), sliver/epoch attestation, superseding audit version chain, query events.
3. `yeti_legends` (`~1,000 LOC`): Dynamic `YetiPass` NFT (`sui::display` SVG/Walrus URL), verifiable XP accrual caps (`authorized_module` witness!), seasonal reset epochs, tier rank thresholds, quest completion receipts, referral tree links.
4. `deepbook_forge` (`~900 LOC`): `ForgeReceipt`, atomic `split_and_route_impact` (`1%–5%` direct to `Lofi Foundation` treasury `0xb1a9...` with invariant checks!), slippage floor assertion, cumulative impact tracker.
5. `water_steward` (`~850 LOC`): Evolving `WaterStewardBadge` NFT (Bronze/Silver/Gold/Glacier tiers), `liters_funded` conversion constant (`65,000 L/day` benchmark metadata), shareable certificate proofs, top-donor table index.
6. `glacial_trials` (`~1,000 LOC`): Cleanly re-architected Blake2b Commit-Reveal 1v1 PvP Escrow (`sui::random`, 4 Yeti elemental stances, 3-minute reveal timeout claim, draw refund, AI sparring proof mint, `walrus_replay_blob_id` trophy binding).
7. `kiosk_bridge` (`~600 LOC`): `MysticYeti` Kiosk verification helpers & optional TransferPolicy read-side hooks for vault perks.
- **Wave 1 Exit Gate:** `npm run typecheck`, `python -m py_compile tools/blender-pipeline/**/*.py`, `verify_assets.py` (when Blender present), `sui move test` passing 100% across all 7 packages + `loc-audit.mjs` reports `≥ 17,500 LOC`.

---

### WAVE 2 — Walrus/Sui/DeepBook SDKs, Embeddable Packages, WebGL2 Engine & 10 GLSL Shaders (`~18,200 LOC`)

#### 2.1 `packages/walrus-sdk` (`~4,200 LOC`)
- `src/client/nodePool.ts` (multi-endpoint Publisher/Aggregator failover across official/Staketab Testnet & Mainnet nodes, circuit-breaker health scoring, latency EWMA)
- `src/client/walrusHttp.ts` (`PUT /v1/blobs`, `GET /v1/blobs/:id`, streaming chunk reader with AbortController & byte cap)
- `src/client/mystenAdapter.ts` (native `@mysten/walrus` `SuiGrpcClient.$extend(walrus())` bridge)
- `src/crypto/capsuleCipher.ts` (browser/Node WebCrypto **AES-256-GCM + PBKDF2/HKDF** client-side encrypted private Walrus capsules with zero server key custody!)
- `src/quilt/bundler.ts` (multi-file archive pack/unpack with SHA-256 file manifest, MIME sniffing, preview extraction)
- `src/redstuff/simulator.ts` (real `GF(2^8)` 2D sliver matrix builder, random node-offline failure injector, live reconstruction proof metrics & step-by-step animation frames!)
- `src/analyzer/entropy.ts` (64-bucket Shannon entropy, byte histogram, JSON/Markdown/Move-ABI/PNG structural detector)
- `src/crystal/geometryCompiler.ts` (maps Blob ID hash + entropy + MIME + sliver count -> deterministic 3D Crystal blueprint JSON: polyhedron genus, facet color ramp, crack density, sliver radial vectors, orbital shell rings)
- `src/dag/lineage.ts` (resolves parent/child Walrus Blob DAG chains, cycle detection, topological layout coordinates)
- `src/diff/crystalDiff.ts` (computes structural binary & JSON diff between 2 Blob versions for Time-Travel Diff Crystal).

#### 2.2 `packages/sui-engine` (`~6,400 LOC`)
- `src/clients/dualNetwork.ts` (Mainnet read + Testnet/Mainnet write router via `SuiGrpcClient` & `SuiGraphQLClient`, retry jitter, request coalescing, RPC quota monitor)
- `src/suins/resolver.ts` (bidirectional `.sui` ↔ `0x...` cache)
- `src/yeti/mysticScanner.ts` (paginated GraphQL ownership scan + **Kiosk dynamic-field unwrap**, official 4-tier classifier, trait rarity percentile calculator, Walrus metadata resolver)
- `src/yeti/lofiBalance.ts` (exact `$LOFI` 9-decimal balance formatter, whale tier brackets, holder snapshot loader for Demo Personas)
- `src/yeti/legendsXp.ts` (verifiable weighted XP formula combining `$LOFI`, Mystic Yeti tier, Foundation donations, Shield audits, Walrus pins, Trial wins + quest progress tracker)
- `src/shield/bytecodeAuditor.ts` (parses normalized Move modules, detects `TreasuryCap`/`DenyCap`/`UpgradeCap`/`AdminCap`, classifies `entry` vs `public` privilege surface, builds 3D node-graph topology!)
- `src/shield/holderCluster.ts` (analyzes top coin holders, clusters shared funding origins into 3D bubble groups, computes Gini/HHI concentration)
- `src/shield/spamClassifier.ts` (heuristic wallet hygiene scanner flagging phishing air-dropped NFTs, zero-liquidity fake coins, homoglyph tickers)
- `src/deepbook/bookClient.ts` (`@mysten/deepbook-v3` L2 orderbook loader for `$LOFI/SUI`, `$DEEP/SUI`, `$SUI/USDC`, spread bps, mid-price, whale-wall detector)
- `src/deepbook/router.ts` (aggregates quotes across DeepBook v3 + Cetus/Turbos/Aftermath interfaces, exact price-impact curve computation)
- `src/deepbook/dustForge.ts` (scans wallet dust coins `< $5`, constructs batched multi-coin **Dust-to-`$LOFI` + optional `1%–5%` Foundation Water Split PTB**)
- `src/deepbook/intentBuilder.ts` (DCA & Limit-Order dry-run PTB blueprint builder)
- `src/ptb/dryRunFirewall.ts` (`devInspectTransactionBlock` wrapper returning human-readable balance diffs, created/mutated/deleted objects, exact gas breakdown, and red-flag warnings before wallet signing!)
- `src/ptb/citadelCalls.ts` (typed PTB builders for all 7 Move packages: `anchor_blob`, `mint_pass`, `upgrade_pass`, `donate_water`, `create_trial`, `join_trial`, `reveal_trial`, `claim_timeout`)
- `src/zklogin/session.ts` (ephemeral Ed25519 keypair, nonce/salt interface, OAuth callback state verifier, capped gas-sponsorship relay client).

#### 2.3 Standalone Open-Source SDK Packages (`~2,400 LOC`)
- `packages/embed-walrus-3d` (`~1,300 LOC`): zero-config `<WalrusCrystal3D blobId="..." />` + vanilla `mountWalrusCrystal(el, opts)` package w/ README & TypeDoc exports.
- `packages/embed-sui-shield` (`~1,100 LOC`): `<YetiShieldBadge coinType="..." />` + headless `auditCoinPackage()` utility for third-party wallets/DEXs.

#### 2.4 `apps/web/src/engine` — WebGL2 Studio Rendering Pipeline (`~3,100 LOC`)
- `WebGLBootstrap.ts` (WebGL2 context guard, lost-context recovery, color management `LinearSRGB`, `AgX` tone mapping, `maxAnisotropy`)
- `StudioEnvironment.ts` (PMREM procedural HDRI generator + 3-point key/rim/bounce rig + light probe switcher across all 7 districts)
- `PostFXPipeline.ts` (half-res `N8AO` + selective HDR Bloom + subtle vignette + optional DOF bokeh pass for Flurry Studio)
- `AssetStreamer.ts` (DRACO/Meshopt/KTX2 lazy loader with AbortController, LOD0–LOD2 distance switching, memory dispose tracker!)
- `QualityGovernor.ts` (samples `p95` frame duration every `120` frames; auto-tunes DPR, shadow maps, particles, refraction FBO + exposes `Auto / Ultra / Balanced / Smooth / 2D` preset API)
- `CameraRig.ts` (Catmull-Rom spline district rail, critically damped spring orbit, focus bounding-box solver, collision clamping, shake impulse)
- `SpatialAudioSynth.ts` (zero-asset Web Audio API: filtered polar wind bed, crystalline harmonic chimes, hydraulic vault lock, sonar water drop, arena impact stingers, mute & per-channel gain).

#### 2.5 `apps/web/src/shaders` — 10 Custom Studio GLSL Shaders (`~2,100 LOC`)
1. `beerLambertIce.glsl.ts` (thickness SSS + absorption + chromatic Snell refraction + Voronoi micro-fractures)
2. `walrusSliverCrystal.glsl.ts` (per-shard explode offset uniform, entropy heatmap rim, hover X-ray wireframe pulse, damaged-node desaturation!)
3. `subsurfaceFur.glsl.ts` (Lofi Yeti anisotropic Kajiya-Kay fur wrap + icy backlit rim scatter)
4. `auroraRibbons.glsl.ts` (muted cobalt-teal atmospheric curtain shader driven by curl noise)
5. `rayleighAtmosphere.glsl.ts` (physical Mie/Rayleigh limb scattering for Wellspring Earth globe)
6. `earthDayNight.glsl.ts` (real UTC solar terminator blending daylight topography, twilight band, and warm city-lights emission!)
7. `waterCaustics.glsl.ts` (dual-octave Gerstner ripples + animated projected basin caustics)
8. `depthTerrain.glsl.ts` (DeepBook canyon gradient contours, logarithmic height compression, scrubber laser intersection line)
9. `curlSnowParticles.glsl.ts` (GPU-instanced drifting ice crystals advected by divergence-free 3D curl noise)
10. `rippleDisplacement.glsl.ts` (offscreen ping-pong FBO ripple/footprint wave propagation for Sanctuary pool & donation drops).
- **Wave 2 Exit Gate:** `npm run build` green across all packages + shader syntax validation (`glsl` compile test script) + Vitest unit tests for `GF(256)` erasure recovery & Move auditor passing 100% + `loc-audit.mjs` cumulative `≥ 35,500 LOC`.

---

### WAVE 3 — 7 Handcrafted Interactive 3D Worlds & Arctic Swiss Design System (`~18,400 LOC`)

- `apps/web/src/scenes/sanctuary/` (`~2,600 LOC`): `SanctuaryWorld.tsx`, `TerrainMesh.tsx`, `ArchitecturalRing.tsx`, `AuroraDome.tsx`, `SnowFieldGPU.tsx`, `DistrictBeacons.tsx`, `CameraTourController.tsx`, `PersonaSpawnLights.tsx`, `FootprintPoolFBO.tsx`.
- `apps/web/src/scenes/walrus-archive/` (`~3,000 LOC`): `WalrusArchiveWorld.tsx`, `BlobCrystalMesh.tsx`, `SliverExplosionRig.tsx`, `RedStuffMatrix3D.tsx` (**interactive 3D node rack: click nodes to crash them and watch surviving slivers reconstruct data live!**), `ByteEntropyTerrain.tsx`, `DagConstellation.tsx`, `TimeTravelDiffPair.tsx`, `GimbalContainmentRing.tsx`, `DragDropCrystallizer.tsx`.
- `apps/web/src/scenes/yeti-vault/` (`~2,400 LOC`): `YetiVaultWorld.tsx`, `LofiYetiAvatar.tsx` (rigged IK breathing/blinking/morph state machine + fallback procedural sculpted rig if `.glb` absent during dev!), `MysticMonolithRing.tsx` (`OG/Sage/Legend/Mystic 1/1` aura shaders), `TraitAtelierPreview.tsx`, `YetiPassSlab3D.tsx` (dynamic engraved surface canvas texture!), `QuestShrineArtifacts.tsx`.
- `apps/web/src/scenes/deepbook-glacier/` (`~2,000 LOC`): `DeepBookWorld.tsx`, `OrderbookCanyonMesh.tsx`, `WhaleWallPillars.tsx`, `LaserCrosshairScrubber.tsx`, `ReplayTimelineRig.tsx` (**24h depth evolution scrubber!**), `SwapFlowRibbons.tsx`, `ImpactSplitDroplets.tsx`.
- `apps/web/src/scenes/wellspring-globe/` (`~2,400 LOC`): `WellspringWorld.tsx`, `EarthGlobeMesh.tsx`, `AtmosphereHalo.tsx`, `ImpactPinMarkers.tsx` (Pakistan, Nigeria, Ghana, Niger, Puerto Rico), `LiveDonationArcs.tsx`, `SolarWellCutaway.tsx` (**zoom-in 3D cutaway of PV panels, pump, UV tank, animated water particles!**), `DonorMonumentWall.tsx`.
- `apps/web/src/scenes/shield-graph/` (`~1,800 LOC`): `ShieldGraphWorld.tsx`, `MoveModuleGraph3D.tsx`, `CapabilityBadgeNodes.tsx`, `WhaleBubbleClusters3D.tsx`, `CallEdgeFlowPulses.tsx`, `RiskHeatmapOverlay.tsx`.
- `apps/web/src/scenes/flurry-studio/` (`~1,700 LOC`): `FlurryStudioWorld.tsx`, `StudioStageBackdrop.tsx` (`GlacierPeak`, `TokyoAlley`, `SolarWellSite`, `LunarOrbit`), `VirtualCameraRig.tsx` (`35mm/50mm/85mm` + DOF focus plane), `LightStandHandles.tsx`, `ExportRenderer.ts` (**4K PNG snapshot, WebM turntable encoder via `MediaRecorder`, animated GIF frame packer!**).
- `apps/web/src/design-system/` (`~2,500 LOC`): `tokens.css`, `FrostPanel.tsx`, `TelemetryMetric.tsx`, `RadialGauge.tsx`, `CommandPalette.tsx` (`⌘K` fuzzy + keyboard + tool intents), `ModeSwitch.tsx` (`Simple / Pro`), `LocaleSwitch.tsx`, `QualityBadge.tsx`, `AddressPill.tsx`, `TxDryRunDrawer.tsx` (color-coded balance deltas + safety checklist), `SparklineChart.tsx`, `DepthTable2D.tsx`, `ModalSheet.tsx`, `ToastStack.tsx`, `ErrorBoundary.tsx`, `ReducedMotionFallback.tsx`.
- **Wave 3 Exit Gate:** `apps/web` TypeScript strict build green (`tsc -b && vite build`), zero React Three Fiber/Three disposal warnings, every scene renders interactive placeholder/baked meshes cleanly with `Simple` & `Pro` overlays, `loc-audit.mjs` cumulative `≥ 53,500 LOC`.

---

### WAVE 4 — 5 Isolated Backend Microservices & Multi-Agent AI Core (`~17,800 LOC`)

- `services/api-gateway/` (`~5,000 LOC` — Fastify TS + SQLite 3 WAL, binds strictly `127.0.0.1:8010`):
  - `db/schema.sql`, `db/migrations/`, `db/repositories/{blobs,audits,foundation,book,xp,capsules,sessions,alerts}.ts`
  - `middleware/{rateLimit,hmacAuth,zodValidate,securityHeaders,requestId,antiSsrf,errorHandler}.ts`
  - `routes/{wallet,walrus,deepbook,shield,foundation,flurry,trials,ai,sdk,health,admin,relay}.ts`
  - `ws/{hub,channels,heartbeat,backpressure}.ts` (real-time pushes for Foundation donations, DeepBook mid-price, Whale walls, Trial lobby moves)
  - `openapi/generator.ts` (live Swagger/OpenAPI JSON schema serving external devs!)
  - `relay/zkGasStation.ts` (budget-capped Testnet sponsor endpoint w/ per-IP daily limits).
- `services/sui-indexer/` (`~3,600 LOC` — TS background worker):
  - `pollers/{foundationDonations,mysticYetisKiosk,walrusOracle,yetiLegends,deepbookEvents,glacialTrials}.ts`
  - `cursors/checkpointStore.ts`, `processors/normalizer.ts`, `backfill/cli.ts`, `dlq/retryQueue.ts`, `metrics/lagReporter.ts`.
- `services/ai-orchestrator/` (`~4,400 LOC` — Python 3.12 FastAPI over Unix Socket `/run/lofi-citadel/ai.sock`):
  - `security/{xmlEnvelope,inputValidators,promptGuard,rateBudget}.py` (zero arbitrary URL fetching!)
  - `analyzers/{moveStaticRules,capabilityScorer,giniCluster,spamHeuristics,diffAuditor}.py`
  - `agents/{baseAgent,shieldAuditor,liquidityStrategist,foundationChronicler,flurryCreativeDirector}.py`
  - `tools/{suiReadTools,deepbookTools,walrusTools,ptbTemplateTools,foundationTools}.py` (strictly typed schemas — **never emits raw unverified PTB bytes!**)
  - `traces/walrusDagLogger.py` (packages structured reasoning steps into signed JSON DAG payloads ready to pin onto Walrus!)
  - `trials/{minimaxTactician,difficultyProfiles,coachingNarrator}.py` (3-tier AI Yeti opponent + tactical coach!).
- `services/telemetry-worker/` (`~2,000 LOC`):
  - `samplers/{deepbookRingBuffer,cetusAggregator,walrusQuorumProber,rpcHealthCheck,oracleCgroupReader}.ts`
  - `detectors/{spreadAnomaly,whaleWallAlert,foundationMilestone}.ts`
  - `compaction/retentionJob.ts` (keeps SQLite bounded on Oracle!).
- `services/alert-webhooks/` (`~2,800 LOC`):
  - `dispatchers/{discordEmbed,telegramBot,genericHmacWebhook}.ts`
  - `subscriptions/manager.ts`, `templates/{whaleAlert,rugWarning,waterDonation,flurryCampaign}.ts`, `crypto/signatureVerifier.ts`, `retry/exponentialQueue.ts`.
- **Wave 4 Exit Gate:** All 4 Node services compile & boot locally against SQLite temp DB; Python `pytest` + FastAPI contract tests pass; OpenAPI schema validates; `loc-audit.mjs` cumulative `≥ 71,000 LOC`.

---

### WAVE 5 — Glacial Trials 3D Arena, All 12 Web Workspaces, i18n, Enterprise Tests, Oracle Hardening & Audit Docs (`~17,600 LOC`)

- `apps/web/src/scenes/glacial-trials/` (`~2,800 LOC`):
  - `GlacialArenaWorld.tsx`, `YetiDuelistRig.tsx` (IK stance animations: `Cryo`, `Gale`, `Tectonic`, `Aurora`), `ElementalVfxBurst.tsx`, `HitStopCameraRig.tsx`, `ArenaFloorCrackFBO.tsx`, `ReplayTheaterControls.tsx` (play/pause/scrub matches straight from Walrus Blobs!), `CoachOverlay3D.tsx`.
- `apps/web/src/modules/` (`~6,600 LOC`):
  - `sanctuary/SanctuaryModule.tsx` (+ 60s guided onboarding tour + 3 real Demo Persona switchers)
  - `walrus/WalrusArchiveModule.tsx` (Blob lookup, Drag-Drop Quilt uploader, Private AES-256 Capsule encrypt/decrypt UI, Red Stuff kill-node controls, Time-Travel Diff drawer, Move anchor CTA)
  - `vault/YetiVaultModule.tsx` (`5,555` collection browser, Kiosk toggle, Trait Atelier, Dynamic `YetiPass` forge, Seasonal Quests, Leaderboard)
  - `deepbook/DeepBookModule.tsx` (pair switcher, 24h replay timeline, DEX comparison matrix, Dust-to-`$LOFI` batch selector, `2%` Water Split toggle, DCA/Limit dry-run builder)
  - `shield/YetiShieldModule.tsx` (Package/Coin X-Ray, Wallet Spam Cleaner, Whale Cluster viewer, downloadable PDF/JSON Audit Dossier + Walrus Pin)
  - `wellspring/WellspringModule.tsx` (5 impact site stories, Pakistan Solar Well cutaway controls, Live Donor Feed, Impact Calculator, Walrus Certificate Mint)
  - `flurry/FlurryStudioModule.tsx` (Stage/Pose/Lens/Lighting workbench, live telemetry overlays, 4K PNG/WebM/GIF export, X share + Ambassador campaign log)
  - `trials/GlacialTrialsModule.tsx` (AI Sparring 3 tiers, PvP Commit-Reveal lobby creator/joiner/timeout claim, Walrus Replay Library)
  - `copilot/CopilotDock.tsx` (`⌘K` + 4 Persona selector + voice input + Reasoning Trace viewer + Dry-Run PTB confirm cards)
  - `sdk-hub/DeveloperSdkModule.tsx` (interactive code snippets for `@lofi-citadel/walrus-3d` & `@lofi-citadel/sui-shield`, OpenAPI explorer, Webhook setup)
  - `admin/OpsConsoleModule.tsx` (Oracle cgroups, RPC/Walrus quorum, circuit breaker, audit log tail — loopback/admin-auth gated)
  - `stores/` (`useCitadelStore.ts`, `useWalletStore.ts`, `useWalrusStore.ts`, `useDeepBookStore.ts`, `useTrialsStore.ts`, `useLocaleStore.ts`)
  - `i18n/locales/{en,es,zh,ko}.json` (complete translated UI copy across Simple & Pro labels!).
- `tests/` (`~4,600 LOC`):
  - `tests/unit/` (Vitest: `math-physics`, `GF(256)` recovery, `entropy`, `riskMath`, `dustForge` PTB shapes, `capsuleCipher` round-trip, `i18n` key parity!)
  - `tests/integration/` (API gateway REST/WS contracts, SQLite migration/WAL concurrency, AI orchestrator XML prompt-injection tests, SSRF blocked-host fuzzing, HMAC replay rejection, rate-limit exhaustion!)
  - `tests/e2e/` (Playwright Chromium suite: desktop `1440×900` + mobile `390×844` across all 12 modules, WebGL shader compile assertions, zero console/4xx/5xx errors, **live Walrus Blob 3D shatter interaction**, `Simple/Pro` + `ES/ZH/KO` switchers, 2D Reduced-Motion mode, memory leak `heapUsed` check!)
  - `tests/move-fuzz/` (property/edge-case tests for rounding, overflow, unauthorized capabilities, commit-reveal griefing timeouts).
- `infra/` (`~1,800 LOC`):
  - `oracle/bootstrap-users.sh` (creates `lofi_citadel`, `lofi_ai`, ACL dirs `0750`/`0700`)
  - `oracle/systemd/{lofi-citadel-api,lofi-citadel-indexer,lofi-citadel-ai,lofi-citadel-telemetry}.service` (all hardened w/ `InaccessiblePaths`, `MemoryMax`, `CPUQuota`, `ProtectSystem=strict`, `SystemCallFilter`)
  - `oracle/nftables/lofi-isolation.nft` + `install-firewall.sh` (UID loopback & IMDS blocklist + reverse isolation!)
  - `oracle/caddy/citadel.caddy` (CSP, HSTS, X-Frame-Options, rate limit, reverse proxy `127.0.0.1:8010`)
  - `oracle/scripts/{deploy-release.sh,rollback.sh,verify-isolation.sh,healthcheck.sh}`.
- `docs/` (`~1,800 LOC`):
  - `ARCHITECTURE.md`, `3D_MODELING_BIBLE.md`, `SECURITY_THREAT_MODEL.md`, `ORACLE_MULTI_TENANT_RUNBOOK.md`, `MOVE_AUDIT_NOTES.md`, `SDK_GUIDE.md`, `CLAY_III_DEMO_SCRIPT.md` (`3:45–4:30` shot-by-shot storyboard + voiceover cues + submission form copy!).
- **Wave 5 Exit Gate:** Full monorepo build + Vitest + Pytest + Playwright visual/E2E green (`0` errors, `0` skipped critical specs, `≥ 55 FPS` 3D desktop), `verify-isolation.sh` returns **100% lateral-pivot denial** on Oracle, `systemd-analyze security` ≤ `1.5`, live public URL serving cleanly, **`loc-audit.mjs` reports `~90,800` genuine modular LOC**!

---

## 6. Dec 30 Buffer — Final CLAY Hackathon III Verification & Submission
1. Run end-to-end live verification against real Sui Mainnet reads + real Sui Testnet writes + real Walrus Put/Get/Explode round-trip on the public domain.
2. Verify `git log` / public GitHub repo contains **zero secrets, zero `.env`, zero SSH keys**, clean `1:1` logo, crisp README with architecture diagram & verified Package IDs.
3. Record **`3:45–4:30` YouTube Demo Video** (strictly `< 5:00`):
   - `0:00–0:20`: Grand Glacial Sanctuary + Lofi Yeti Guardian hook (zero login!)
   - `0:20–1:15`: **3D Walrus Archive** (live upload -> crystal spawns -> crash nodes in Red Stuff simulator -> explode shards -> Move anchor!)
   - `1:15–2:05`: **Mystic Yetis Holo-Vault & `Lofi Legends XP`** + **DeepBook 3D Depth Canyon + 24h Scrubber + Dust-to-`$LOFI` PTB dry-run with `2%` Water Split**
   - `2:05–2:55`: **Yeti Shield 3D Bytecode X-Ray** + `⌘K` AI Copilot audit pinned to Walrus
   - `2:55–3:45`: **3D Wellspring Globe -> zoom into Pakistan Solar Water Well cutaway** + **Flurry 4K Studio export** + **Glacial Trials 3D replay**
   - `3:45–4:15`: Real SuiScan tx digest, Oracle isolation summary, SDK embed snippet, roadmap & close!
4. Complete the 4-step wizard at `https://hackathon.lofitheyeti.com` and verify confirmation email lands before Dec 31 midnight UTC.

---

## 7. Ready to Kick Off Wave 1 — Confirm 3 Inputs
Once you create the new project folder outside `c:\Users\tgbak\slug`:
1. **Local workspace path** (e.g., `c:\Users\tgbak\lofi-citadel`) & whether to run `git init`.
2. **Oracle subdomain** for Caddy (`citadel.blockchain-games.site` or `yeti.blockchain-games.site` — keeping `storefulbot`, `assistant`, and `slugterra` untouched until you choose otherwise).
3. **Optional Asset Mode:** Approve installing headless **Blender 4.x** on Oracle (`184G` free disk) to execute `tools/blender-pipeline/*.py` for real sculpted `.glb` + 2K KTX2 PBR bakes during Wave 1/3 (recommended!).
