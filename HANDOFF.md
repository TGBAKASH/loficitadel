# LOFI CITADEL — Complete Engineering, 3D & Truth Handoff

> [!IMPORTANT]
> **Mainnet Production Status (`2026-12-31` · Track A Live / Track B Deferred):**
> - **Track A (Zero-Custody Mainnet App & Edge Worker):** Default network is `mainnet`. Swaps, 10-rule `poolIntegrityGuard.ts`, 4-tier `$0` keyless backups (Native 5-DEX Directory + DeepBook v3 + aliased Sui GraphQL swaps + DexScreener/DefiLlama/Hyperliquid/Gate.io), coin/URL/PTB checks, storage-rent reclaim, shared Kiosk detection, live Workers AI Squad SSE, dual-network Walrus archive, `/info` glossary, and clean-water treasury donations are all non-custodial. Two Mainnet proof transactions are verified on-chain: [`BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`](https://suiscan.xyz/mainnet/tx/BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM) (`+887,901 MIST`, `0%` fee) and [`7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`](https://suiscan.xyz/mainnet/tx/7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe) (`99.7779%` swap output / `99.6588%` all-in after gas).
> - **Track B (`move/glacier_guard` Custody Vault):** **`74/74` Move tests passing**. Held as `DEFERRED_AUDIT_MULTISIG` on Testnet until external Move security audit and 2-of-3 hardware multisig setup; all 9 experimental Move packages remain `QUARANTINED_PROTOTYPE`.

> [!NOTE]
> **Post-Transformation Update (2026-12-23T10:44+05:30):** The 10-phase transformation recorded in [IMPLEMENTATION_LOG.md](docs/IMPLEMENTATION_LOG.md), [ARCHITECTURE_AFTER_TRANSFORMATION.md](docs/ARCHITECTURE_AFTER_TRANSFORMATION.md), and [NEXT_SESSION_HANDOFF.md](docs/NEXT_SESSION_HANDOFF.md) is **complete and verified** on top of the baseline audit preserved below:
> - **ESLint:** `0 errors, 0 warnings` (down from 5 errors / 10 warnings)
> - **3D & Blender 4.2 Production:** **`29 / 55` GLBs full-baked at 1024px** (5 embedded PBR maps each), real Cycles studio HDRI `apps/web/public/env/citadel_studio.hdr` (`2.44 MB`, wired via Three.js `HDRLoader`), flush 40-sample Cycles hero posters (`entrance_poster.png`, `flurry_hero_poster.png`), fixed `Well_AquiferGlow` blowout, enriched Flurry stages, vaulted Holo-Vault colonnade, faceted `GlacierPeak` alpine peaks, and `MountainFortress` open-crown blast gates retracting smoothly on entry.
> - **Flagship Systems:** 4-act GSAP `CitadelEntrance`, 7-mission persistent `MissionEngine` + `MissionHubDrawer`, multi-provider LLM adapters (Gemini/OpenAI/Anthropic + honest `deterministic_local`) + 8 PromptGuard-sanitized tools + live SSE streaming (`6,292` bytes verified live through Fastify `:8010` → FastAPI `:8011`), Wallet Clear Signing guards, Walrus Testnet Publisher upload endpoint (`POST /api/live/walrus/testnet/upload`), DeepBook analytics endpoint, true `3840×2160` 4K PNG + GIF89a export, and fixed `services/api-gateway/package.json` `"start"` entrypoint (`dist/index.js`).
> - **Verified Tests:** `vitest` **`28/28`**, `pytest` **`25/25`** (1 warning), `sui move test` **`8/8` packages / `33/33` tests** (`sui 1.86.1`), shaders **`14/14`**, secret scan **`0`**, `npm audit` **`0` vulns**, desktop + 11-district mobile Playwright E2E **PASS** (`0` 404s, `0` console errors, `0` pageerrors).
> - **Still External / Unconfigured:** No LLM API keys set in local shell (`liveLlmAvailable: false`); Move packages not yet published on Testnet (`0xf33a...8ff` has `0.85 SUI`; `yeti_pass.move` Display V1 warning pending Display V2 migration); DeepBook testnet indexer returned HTTP 500 during smoke test (honestly surfaced as `LOCAL_SANDBOX`); Oracle VM deploy & npm publish pending.

---

*(Pre-transformation baseline audit preserved below for honest comparison.)*

**Generated:** 2026-12-23 (`c:\Users\tgbak\lofi hackathon`)  
**Status Legend:**
- **REAL** — Actually executes real math, real crypto, real WebGL2, real SQLite/Fastify/FastAPI, or real tests.
- **READ-ONLY LIVE** — Real live Sui/DeepBook/Walrus HTTP GET path exists via `api-gateway`, falls back to local sandbox if gateway/RPC is offline or unreachable.
- **SIMULATED / SANDBOX** — Interactive UI backed by deterministic local TypeScript/Python generators or in-memory/Zustand state (no on-chain write, no real LLM, no real Walrus Publisher upload).
- **STUB / NOT WORKING** — Placeholder, incomplete, mislabeled, or not yet implemented/deployed.

---

## 1. Honest Answer on Blender / 3D Effort ("Selector = 10% → This = 100%?")

**Short, blunt answer: NO. I did NOT give true 100% Blender / rendering / visual-craft effort yet.**

If a project where Blender is installed, assets are rendered carefully, and image sequences drive smooth scroll animation is your baseline **10%**, then here is where **this** project actually stands right now:

| Dimension | Current Score (Honest) | What Actually Exists on Disk |
| :--- | :---: | :--- |
| **Software / Systems / Security / Tests** | **~75%** | Clean monorepo, 12 lazy-loaded React modules, real NIST FIPS 203/204/205 PQC, real GF(2⁸) Red Stuff, Fastify+SQLite+FastAPI+8 Move packages, `0` npm vulns, passing E2E/unit/Move/pytest suites. |
| **Blender 3D Asset & Sculpt Quality** | **~15%** | **55 GLBs** (`47` LOD0 + `8` LOD1/LOD2, `202,151` total tris across all LODs), **100% procedural `bpy` Python primitives**. Low-to-mid poly counts (`stage_tokyo_alley` = 1,116 tris, `deepbook_terminal_dais` = 540 tris, `walrus_node_rack` = 544 tris, `arena_tile` = 136 tris). **1 rigged mesh** (`lofi_yeti`, 20 bones, 8 actions). **0 sculpted high-poly assets.** |
| **Baked PBR Textures & Surface Realism** | **0%** | **`0 / 55` GLBs have baked textures** (`baked_textures: {}` on every `.meta.json`). Zero normal maps, zero roughness maps, zero AO maps, zero displacement maps, zero painted albedo PNGs. Materials rely on flat vertex/BSDF colors + GLSL shaders. |
| **Cycles / EEVEE Renders, HDRIs & Scroll Cinematics** | **0%** | `apps/web/public/` contains **only `logo-1024.png`** (24.5 KB) plus `.glb`/`.meta.json`. **`--skip-hdri` was used.** **0** rendered `.hdr`/`.exr` environment maps, **0** Cycles hero stills, **0** scroll-driven WebP/AVIF frame sequences, **0** pre-rendered WebM hero loops. |
| **3D Environment Completeness** | **~30%** | Only Sanctuary, Walrus Archive, and Glacial Trials read like framed sets. **Holo-Vault, Yeti Shield, Flurry Studio (`GlacierPeak`), and Wellspring** sit on bare circular discs or rectangular slabs floating in dark empty space. |
| **Live On-Chain / AI Integration** | **~25%** | Read-only live proxy endpoints exist in `api-gateway`, but **0 on-chain writes**, **0 wallet transaction signing**, **0 Walrus Publisher uploads**, **0 live LLM calls** (all AI responses are deterministic templates), **0 published Move packages**. |

> **Why it feels below 100%:** The repo invested heavily in **feature count, cryptography, security hardening, and UI breadth** instead of spending deep Blender Cycles look-dev, sculpting, PBR baking, environment art, HDRI lighting, and cinematic scroll-driven rendered sequences. Even though the Sanctuary, YETI SQUAD War Table, Walrus gimbal, and X-Ray/Gold-Outline Yeti look cool for a fast WebGL2 prototype, the raw 3D art craft is nowhere near a flagship Apple/Active Theory/Igloo Inc. scroll-driven 3D experience yet.

---

## 2. Exact Asset & Media Inventory (`apps/web/public/`)

- **Non-3D images/media:** `apps/web/public/logo-1024.png` (`24,557` bytes) — **the only image in `public/`.**
- **Scroll animation frame sequences:** **None (0 files).**
- **Pre-rendered Cycles/EEVEE stills or WebM videos:** **None (0 files).**
- **HDRI files (`.hdr` / `.exr`):** **None (0 files).** (`StudioEnvironmentController` uses procedural PMREM instead.)
- **GLB assets (`apps/web/public/models/`):** `55` files (`47` LOD0 + `8` LOD1/LOD2):
  - **With `baked_textures`:** **`0 / 55`**
  - **With armature bones (`20` bones):** **`3 / 55`** (`lofi_yeti_lod0/lod1/lod2.glb` — 1 asset at 3 LODs)
  - **With animation actions (`8` actions):** **`3 / 55`** (`lofi_yeti_lod0/lod1/lod2.glb`)
  - **Largest LOD0 meshes (tris):** `walrus_vault` (`31,296`), `citadel_sanctuary` (`25,564`), `lofi_yeti` (`16,648`), `solar_well` (`8,228`), `yeti_pedestal_mystic` (`6,940`), `yeti_pedestal_legend` (`6,548`), `squad_war_table` (`6,236`), `aegis_lattice_dome` (`5,344`), `shield_scanner_ring` (`4,032`), `yeti_pedestal_sage` (`3,388`), `stage_lunar_deck` (`3,260`), `yeti_pedestal_og` (`3,172`), `quantum_key_totem` (`2,996`), `yeti_xray_bones` (`2,640`).
  - **Smallest / sparsest meshes (tris):** `arena_tile` (`136`), `prop_faceted_mask` (`220`), `prop_crescent_moon` (`260`), `well_satellite_node` (`288`), `prop_solar_vest` (`320`), `shield_sentinel_drone` (`320`), `prop_aurora_wings` (`372`), `prop_lofi_snowboard` (`456`), `deepbook_terminal_dais` (`540`), `walrus_node_rack` (`544`), `deepbook_whale_monolith` (`636`), `stage_tokyo_alley` (`1,116`), `stage_solar_ridge` (`1,540`).
- **Custom GLSL Shaders (`14/14` pass `scripts/verify-shaders.mjs`):**
  `auroraRibbons`, `beerLambertIce`, `comicInkCel`, `curlSnowParticles`, `depthTerrain`, `diamondGrillzSparkle`, `earthDayNight`, `pqcLatticeShield`, `rayleighAtmosphere`, `rippleDisplacement`, `subsurfaceFur`, `walrusSliverCrystal`, `waterCaustics`, `yetiArchetypeFx`.
- **Blender Pipeline (`tools/blender-pipeline/`):**
  - `build_all.py`, `optimize_assets.mjs`, `verify_assets.py`, `render_yeti_preview.py`
  - Asset builders: `build_lofi_yeti.py`, `build_citadel_sanctuary.py`, `build_walrus_vault.py`, `build_citadel_expansion.py`, `build_solar_well.py`, `build_flurry_stages.py`, `build_arena_shrines.py`, `build_aegis_pqc.py`, `build_yeti_pedestal.py`, `build_yeti_props.py`, `build_yeti_archetype_props.py`
  - Common helpers: `hdri_studio.py` (skipped in fast run), `mesh_utils.py`, `pbr_materials.py`, `uv_bake_export.py` (baking was **not** executed for the shipped GLBs).

---

## 3. Feature-by-Feature Matrix: Working vs Not Working

### A. Global Shell, Navigation, UX & Performance (`apps/web/src/App.tsx`, `CitadelCanvas.tsx`, `GlobalOverlays.tsx`)

| Feature | Status | Details & Gaps |
| :--- | :---: | :--- |
| 11-view floating bottom dock & keyboard shortcuts (`1–9/0/-`, `⌘K`, `H`, `C`, `P`, `M`, `?`, `Esc`) | **REAL** | All 11 views navigate cleanly with `aria-label` & `aria-current="page"`. `Esc` closes Command Palette, Shortcuts, Mixer, Wallet Modal, and Cinema Mode. |
| Lazy-loaded modular architecture | **REAL** | Split monolithic panels into 12 files under `apps/web/src/modules/` with `React.lazy()` + `<Suspense>`. Initial `index.js` is `518.86 kB` (`gzip 160.03 kB`); district chunks are `4.53–20.91 kB`. *(3D `*World.tsx` scenes are still eagerly imported inside `CitadelCanvas.tsx`.)* |
| Responsive desktop (`1440×900`) & mobile (`390×844`) layout | **REAL** | Verified via Playwright screenshots. Compact mobile top bar (`LOFI` / `Guest`), mobile bottom sheet, top-band `ToastStack`, portrait cameras. **Gap:** Mobile secondary-district Playwright walkthrough (Shield–Ops) is currently skipped (`citadel.spec.ts:110`). |
| `EN / ES / ZH / KO` i18n | **REAL** | 113 keys with 100% parity tested by Vitest. **Gap:** Many hardcoded English strings remain inside individual module JSX panels (tabs, tooltips, toasts, subtitles). |
| `2D Reduced-Motion Fallback` & Quality presets (`auto`/`ultra`/`balanced`/`smooth`/`2d`) | **REAL** | Functional fallback UI and PostFX toggle. |
| Audio Engine v2 (`AcousticDirector` + 4-bus mixer) | **REAL** | Procedural Web Audio synth foley & ambience with mute/volume controls. **Gap:** No studio-recorded/mastered ambient stems or spatial HRTF asset packs. |
| Scroll-driven cinematic storytelling | **STUB / NOT WORKING** | **Does not exist.** App uses a fixed full-bleed `h-screen w-screen overflow-hidden` tab-switcher with orbit cameras, NOT a scroll-choreographed Blender Cycles frame sequence or GSAP/Lenis scroll camera journey. |
| Sui Wallet Standard Connect (`walletStandard.ts`) | **PARTIAL** | Discovers browser wallets (`standard:connect` / `standard:disconnect`) and read-only `0x` address watch. **NOT working:** No `sui:signTransaction` or `sui:signAndExecuteTransaction` signing flow anywhere in the app. |
| Top-bar Network Switcher (`testnet` / `mainnet` / `sandbox`) | **PARTIAL** | Cycles UI state & selects target network for read-only proxy lookups. **Gap:** Does not trigger wallet chain switching or real on-chain tx execution. |
| Truth badges (`LIVE MAINNET`, `LIVE TESTNET`, `REAL PQC CRYPTO`, `SANDBOX`) | **REAL** | Honestly indicates data origin on modules. |
| `Vite` dev/preview proxy when backend is off | **PARTIAL** | Gracefully falls back to client-side simulation, but Vite prints `ECONNREFUSED 127.0.0.1:8010` proxy error logs in terminal during standalone runs. |

---

### B. District-by-District Breakdown (All 11 Views / 13 Modules)

#### 1. Grand Glacial Sanctuary (`SanctuaryModule.tsx` / `SanctuaryWorld.tsx`)
- **Working (`REAL`):** Sculpted dome (`citadel_sanctuary_lod0.glb`), `AEGIS-Q` reactive hex lattice dome (responds to `circuitBreakerPaused` and `pqcPosture`), hero rigged Yeti syncing live Vault archetype/props, 3 low-poly crowd Yetis, aurora + curl-snow shaders, Catmull-Rom guided tour, 3 instant demo personas, 5 clickable district beacons with FlowBeams (clean on desktop and `390px` mobile).
- **Not Working / Weak:** Hero Yeti uses flat procedural toon fur; floor is a dark circle (`circleGeometry`) with no mountain range, clouds, drifting fog volumes, or baked snow PBR textures. Crowd Yetis sit as static small clones.

#### 2. YETI SQUAD — 5-Agent 3D Swarm (`YetiSquadModule.tsx` / `SquadWarTableWorld.tsx`)
- **Working (`REAL`):** 5 specialist drones (`GLACIER`, `SENTINEL`, `ROUTER`, `ARCHIVIST`, `RIPPLE`) on `squad_war_table_lod0.glb`, FlowBeam hand-offs, `Check Before I Ape` / `Quantum Audit` / `Red-Team Attack` / `Glow-Up My Wallet` / `Make Me Viral` / `Test Rug Veto` / `Custom` presets, `0.5×–2×` playback scrubber, `Crew Lanes (5)`, clickable `@agent` filter chips, persistent top-bar live pill, **real in-browser NIST FIPS 204 `ML-DSA-65` hash-chained signing & verification**, 1-byte `Simulate Tamper` catching forged steps and turning central crystal crimson, `Re-Seal ML-DSA-65`.
- **Simulated / Not Working:** **Agent "reasoning" is deterministic rule-based code** (`squadPlanner.ts`, `squad.py`, or `api-gateway` fallback) — NO live LLM API call is actually executed. `Pin Mission Crystal` writes to local Zustand state (and `POST /api/walrus/blobs` metadata SQLite if gateway is running), **NOT** to Walrus mainnet/testnet storage nodes. `squad_drone_avatar` is static unrigged 1,448-tri geometry (no bespoke specialist rigs/faces).

#### 3. 3D Walrus Archive (`WalrusArchiveModule.tsx` / `WalrusArchiveWorld.tsx`)
- **Working (`REAL`):** Deterministic crystal compilation from any Blob ID (`compileBlobCrystal`), Beer-Lambert ice + sliver explosion shader, **real GF(2⁸) Reed-Solomon & 2D Red Stuff node-crash simulator** (click nodes offline, reconstruct shards), **real client-side `AES-256-GCM` passphrase capsule** + **real `ML-KEM-768` + `AES-256-GCM` AAD-bound PQ Capsule**, **real multi-file Quilt packer/unpacker**, **`v1 → v2` Crystal Lineage Diff** (`diffCrystalBlobs`), Threat Crystal constellation with 3-actor anti-Sybil dispute quorum (backed by real SQLite + `ML-DSA-65` signature verification when gateway is live).
- **Read-Only Live:** `Load` calls `/api/live/walrus/:network/:blobId` (GET from Walrus aggregator) if gateway is up.
- **Not Working / Simulated:** **Zero real Walrus Publisher uploads (`PUT /v1/blobs`).** `Anchor Proof on Sui` is simulated (no on-chain `walrus_oracle` tx). Local fallback threat crystals are seeded sample records.

#### 4. Mystic Yetis Holo-Vault (`YetiVaultModule.tsx` / `YetiVaultWorld.tsx`)
- **Working (`REAL`):** **12 canonical TradePort-inspired Yeti archetypes** (`Classic DP Grillz`, `Liquid Water`, `Volcanic Inferno`, `Obsidian Magma`, `Glitch Snowboard`, `Cryo Crystal`, `Gold Outline Void`, `X-Ray Spectral` w/ internal skeleton mesh, `Royal Sovereign`, `Deep-Sea Mariner`, `Nightcrawler`, `Paladin Gold`), 8 face-pad colors, mouth/eyes/headgear/back trait selectors, `Comic Ink Cel` / `Studio PBR` toggle, Frozen → Reveal Voronoi cryo-ice monolith thaw animation with deterministic seed roll, Kiosk filter toggle, quest `Go →` cross-district navigation links, XP leaderboard calculation.
- **Read-Only Live:** `Load Real NFT` queries `/api/live/yetis/:network/:address` via Sui GraphQL when gateway is running.
- **Not Working / Weak:** **5,555 catalog browser is a deterministic 12-item sample generator** (`generateMysticCatalogSample(12)`), NOT a live TradePort/Walrus index of all 5,555 NFTs. Background pedestals sit empty in a dark void with no vault architecture/pillars/display glass. Floating `yetipass_slab` looks small/low-res from default camera. **No real `YetiPass` NFT minting or Kiosk unwrapping transactions.** TradePort floor/supply snapshot (`37.449 SUI`, `2026-12-22`) is static hardcoded data.

#### 5. DeepBook v3 Glacier Terminal (`DeepBookModule.tsx` / `DeepBookWorld.tsx`)
- **Working (`REAL`):** Grounded 3D L2 depth canyon heightmap mesh (`depthTerrain` GLSL shader, bid/ask cliffs plunging flush to the dais mid-price axis), 24-hour depth replay scrubber, audio-reactive hover slippage laser, whale-wall monolith markers, route comparison table (`DeepBook v3`, `Cetus`, `Turbos`, `Aftermath`, `Bluefin`), Dust-to-`$LOFI` Forge with spam-coin exclusion toggle + `1%–5%` clean-water split + Balance-Diff `TxDryRunDrawer`.
- **Read-Only Live:** `Fetch Live Indexer` queries `/api/live/deepbook/:network/:poolKey` when gateway is up.
- **Not Working / Simulated:** Default orderbook & 24h replay frames are **synthetic generated snapshots**; competitor DEX quotes (Cetus/Turbos/Aftermath/Bluefin) are formulaic models, NOT live aggregator quotes; **DustForge swap PTB is simulation-only** (no real `deepbook_forge` execution or wallet signing); `SAMPLE_DUST` coins are hardcoded mock coins, not read from the user's real wallet.

#### 6. Yeti Shield — Move Bytecode X-Ray & `AEGIS-Q` (`YetiShieldModule.tsx` / `ShieldGraphWorld.tsx`)
- **Working (`REAL`):** 3D capability/call-graph gimbal (`shield_scanner_ring_lod0.glb`) + orbiting sentinel drone + reactive `quantum_key_totem_lod0.glb`, Whale Cluster bubble view, **real in-browser `ML-DSA-65` + `Ed25519` hybrid cert signing & verification**, **real live CPU PQC benchmark** (`Ed25519`, `ML-DSA-65`, `SLH-DSA-SHA2-128f`, `ML-KEM-768`), **real live homoglyph/Cyrillic/Greek phishing scanner** (custom input test highlights confusables), **real Anti-Clipper vanity-address poisoning checker** w/ `Test Spoof`, Clear-Signing dry-run guard logic.
- **Read-Only Live:** `Scan` calls `/api/live/package/:network/:packageId` and `/api/live/exposure/:network/:address` when gateway is up.
- **Not Working / Simulated:** Default `$LOFI` audit & whale cluster graph are **preset sandbox fixtures** (`buildPresetLofiAudit()`, 5 hardcoded holder wallets in `CitadelCanvas.tsx:247-255`). **Sui Upgrade 145 posture toggle (`Ed25519` / `Hybrid PQ` / `SLH-DSA`) is a visual simulator only** (Sui mainnet does not yet support on-chain ML-DSA/SLH-DSA account migration). `Tx Firewall` raw-bytes dry-run requires gateway + real base64 tx bytes (no wallet hook intercepting real dApp requests).

#### 7. The Wellspring — Clean Water Globe (`WellspringModule.tsx` / `WellspringWorld.tsx`)
- **Working (`REAL`):** 3D Earth globe with real UTC solar-terminator shader (`earthDayNight` + `rayleighAtmosphere`), orbiting satellite node, great-circle arcs across 5 countries (Pakistan, Nigeria, Ghana, Niger, Puerto Rico), Pakistan Solar Well cutaway (`solar_well_lod0.glb` + fitted `8.1 × 6.2` rectangular basalt plinth + animated electron/water FlowBeams + 7 clickable stages + burst particles), Impact Calculator (`SUI → Liters`), downloadable XML-escaped SVG certificate.
- **Read-Only Live:** `Live Balance` queries `/api/live/foundation/:network` treasury address (`0xb1a9…69c`) when gateway is up.
- **Not Working / Simulated:** **Earth globe uses procedural shader noise, NOT real high-res satellite Blue Marble / bump / night-lights textures.** Solar well bottom-left aquifer face (`arctic_emission_aqua` baked into `solar_well_lod0.glb`) still blooms very bright mint. **Donations do NOT send real SUI on-chain** — they update local session counters & donor wall (`glacier-sage.sui`, `deep-frost.sui` are sample entries).

#### 8. Lofi Flurry Studio (`FlurryStudioModule.tsx` / `FlurryStudioWorld.tsx`)
- **Working (`REAL`):** 4 Blender stages (`GlacierPeak` w/ floor ring, `TokyoAlley`, `SolarWellSite`, `LunarOrbit`), 8 baked Yeti armature poses, 7 canonical Builder Card presets, optical lens selector (`35/50/85mm`) with dynamic DOF focus tracking, live key/rim intensity + rim color + aperture sliders, 2×2 Collage PNG export, 4s `MediaRecorder` WebM export.
- **Bugs / Gaps / Mislabeled:**
  - **`Raw 4K PNG` button is MISLABELED** (`FlurryStudioModule.tsx:129-130`): it copies `src.width × src.height` (current viewport canvas size, e.g. `1440×900`), **NOT `3840×2160` 4K**.
  - **GIF export is NOT implemented** (even though `flurry.exportGif` exists in all 4 i18n locale files).
  - `TokyoAlley` (1,116 tris), `SolarWellSite` (1,540 tris), and `LunarOrbit` (3,260 tris) are **very sparse low-poly backdrops** with zero baked textures or volumetric lighting; `GlacierPeak` is just a glowing ring + flat floor disc (no mountain peaks!).
  - `MediaRecorder` records whatever viewport frame rate the GPU manages — no offline deterministic 60fps Cycles/WebCodecs turntable render.

#### 9. Glacial Trials 3D Arena (`GlacialTrialsModule.tsx` / `GlacialArenaWorld.tsx`)
- **Working (`REAL`):** 5 non-mirror archetype bosses (`Frost Scout` 90 HP → `Solar Sovereign` 140 HP) with elemental bias & defeat checkmarks, 4 elemental stances (`Cryo`, `Gale`, `Tectonic`, `Aurora`), hex arena w/ shrine pylons, clash particle beams, AI EV coach chart, local replay list, real browser SHA-256 **Commit-Reveal** commitment seal & `Test Wrong Salt` rejection.
- **Not Working / Simulated:** **No multiplayer / PvP matchmaking / WebSocket duel lobby.** Commit-Reveal runs strictly locally in the browser — **no on-chain `glacial_trials` SUI escrow or prize settlement.** Minimax AI runs client-side (Python `/v1/trials/ai-move` endpoint exists separately).

#### 10. SDK Hub (`SdkHubModule.tsx`)
- **Working (`REAL`):** Live interactive `@lofi-citadel/embed-walrus-3d` crystal widget mount with explode slider, `YETI SHIELD A+ · 100/100` badge preview, copyable code snippets, live browser HMAC-SHA256 webhook signature test helper, OpenAPI probe button.
- **Not Working / Gaps:** Packages are workspace-local only (**NOT published to npm**). `embed-sui-shield` preview displays a static `A+ · 100/100` badge (doesn't run a live interactive scan picker inside SDK Hub).

#### 11. Ops Console (`OpsConsoleModule.tsx`)
- **Working (`REAL`):** Live client FPS / p95 frame time, active security posture badges, live Nervous System Bus feed, `Probe Gateway`, JSON diagnostics download, global `Emergency Circuit Breaker` toggle (flashes `PAUSED` header pill and shifts Sanctuary lattice dome red).
- **Not Working / Gaps:** Circuit Breaker toggle in the browser only flips **local Zustand state** — it does **NOT** send an authenticated `POST /api/ops/circuit-breaker` call with an admin token, nor pause any Move contract on-chain. Server RAM shows `Sandbox` without running `api-gateway` (`adminToken`). Oracle cgroup stats (`8001/8002/8005 blocked`) are static dev labels until deployed on Linux ARM64.

#### 12. AI Director / Copilot (`CopilotDock.tsx`)
- **Working (`REAL`):** 4 personas (`Auditor`, `Strategist`, `Chronicler`, `Creative Director`), client-side + server-side PromptGuard blocking prompt injection, Unicode tag smuggling, invisible characters, MCP tool poisoning (`tools/list`, `call_tool`), durable-nonce / unlimited-approval lures; triggers real UI actions (`squad`, `walrus`, `wellspring`, `flurry`).
- **Not Working / Simulated:** **No real LLM (Gemini/OpenAI/Anthropic) is called** even when `api-gateway` + `ai-orchestrator` are running — `services/ai-orchestrator/app/agents/router.py` is 100% hardcoded `if/elif` rule templates. `Voice Ready` i18n hint exists, **no speech-to-text / microphone UI exists**.

---

## 4. Backend Services, Move Contracts & Infra Truth Table

| Component | Status | Verified State / Gaps |
| :--- | :---: | :--- |
| **`services/api-gateway`** (Fastify + SQLite 3 WAL) | **REAL** | Builds clean, `api.test.ts` passes live tests: CSP/COOP/CORP/Permissions headers, fail-closed prod secrets, timing-safe admin token, HMAC+timestamp+nonce replay cache, SSRF allowlist, WS `1008` CSWSH origin rejection, anti-Sybil 3-actor threat dispute quorum, `quantum_audit`/`red_team` parity, honest `deterministic_local` fallback source, `15s` balances cache, empty `poolKey` `400`. **Gap:** Not deployed to a live server yet; Playwright runs without it booted. |
| **`services/ai-orchestrator`** (Python FastAPI) | **PARTIAL** | `pytest`: `20 passed, 1 warning` (Starlette `httpx` deprecation). Security validators, PromptGuard, rate limiter, DoS `max_length` caps, `minimax_tactician` (`boss_bias`), `squad.py` (`quantum_audit`, `red_team`) all work. **BIG GAP:** `llm_provider` defaults to `"local"`, zero real LLM SDK integration exists in `router.py` / `squad.py`. |
| **`services/sui-indexer`** | **STUB** | Only `foundationDonations` performs a real RPC call (`getCoinBalance`). The other 5 streams (`mysticYetisKiosk`, `walrusOracle`, `yetiLegends`, `deepbookEvents`, `glacialTrials`) are **synthetic cursor-increment stubs** with no real event parsing or DB persistence. DLQ is capped at 500 items in memory. |
| **`services/telemetry-worker`** | **PARTIAL** | Real Z-score spread anomaly ring buffer + Linux `/sys/fs/cgroup/memory.current` reader. **Not running as a daemon** in local dev; SQLite compaction planner is not wired. |
| **`services/alert-webhooks`** | **PARTIAL** | Discord embed builder, Telegram formatter, HMAC-SHA256 signer/verifier + backoff math exist. **No outbound queue/retry daemon** actually sending alerts to Discord/Telegram. |
| **`move/` (8 packages)** | **LOCAL ONLY** | `sui move test` on `sui 1.86.1`: **`8/8` packages, `32/32` passed, `0` failed** (`aegis_vault` 6, `citadel_core` 10, `deepbook_forge` 4, `glacial_trials` 2, `kiosk_bridge` 1, `walrus_oracle` 5, `water_steward` 2, `yeti_legends` 2). **NOT published to Sui Testnet or Mainnet.** Warnings: deprecated `sui::clock::create_for_testing` in tests, deprecated Display V1 in `yeti_pass.move`, unused `_admin` lint in `water_steward::milestone`. |
| **`infra/oracle/*`** (systemd, nftables, Caddy, scripts) | **UNTESTED** | Files exist on disk; **never deployed or validated on a live ARM64 Oracle Linux/Ubuntu host.** |
| **`packages/*` (7 TS workspace packages)** | **REAL** | All 7 compile cleanly; `pqc-core`, `walrus-sdk`, `math-physics`, `sui-engine`, `shared-types` tested by Vitest (`21/21`). Embed packages (`embed-walrus-3d`, `embed-sui-shield`) are local only (not published to npm). |

---

## 5. Known Bugs, Warnings & Technical Debt

1. **`FlurryStudioModule.tsx` — `Raw 4K PNG` is misleading:** Exports viewport canvas pixels (`src.width × src.height`), not true `3840×2160` offscreen 4K render.
2. **`FlurryStudioModule.tsx` — missing GIF export:** `flurry.exportGif` i18n key exists across all 4 locales with no handler/UI.
3. **Hardcoded English strings inside module JSX:** i18n parity covers the 113 keys in `en/es/zh/ko.json`, not internal labels/buttons/toasts inside `apps/web/src/modules/*`.
4. **Move deprecation warnings (`sui 1.86.1`):** `yeti_pass.move` uses Display V1 (`display::new_with_fields` — Sui warns Display V1 can no longer be created, migrate to `display_registry` Display V2 before publishing!); test suites use deprecated `clock::create_for_testing`.
5. **Eager 3D scene imports:** `CitadelCanvas.tsx` still imports all 9 `*World.tsx` files eagerly (only UI panels are `React.lazy()`).
6. **Leftover tiny dirs:** `test-results-desktop/` and `test-results-final/` (`1` tiny file each, 4 lines) remain from old Playwright runs.
7. **Rollup `zod/v4` annotation warnings & Starlette `httpx` deprecation warning:** Third-party non-blocking noise.
8. **Solar Well bottom-left face (`solar_well_lod0.glb`):** `arctic_emission_aqua` material baked bright inside the GLB still clips near-white under Bloom on the cutaway corner.
9. **Playwright gap:** Mobile test only runs core districts (1–5); secondary districts (6–11) are skipped on `mobile-chrome`. No full-stack Playwright run with `api-gateway` + `ai-orchestrator` booted live.
10. **No real `npm run lint` verification recorded** in the latest pass (ESLint config exists in root).

---

## 6. Verified Baseline Test & Security Counts (as of 2026-12-23)

- `npm run build:packages` / `build:services` / `build:web`: **PASS** (`build:web`: `5.61s`, `0` TS errors, `index.js 518.86 kB` / `gzip 160.03 kB`)
- `npx vitest run` (`v5.1.2`): **`3/3` files, `21/21` passed** (`2.05s`) — includes live HTTP/WS RFC 6455 CSWSH `1008` rejection
- `python -m pytest -q` (`services/ai-orchestrator`): **`20 passed, 1 warning`** (`0.97s`)
- `sui move test` (using `sui 1.86.1`, NOT legacy `1.39.2`): **`8/8` packages, `32/32` passed, `0` failed**
- `node scripts/verify-shaders.mjs`: **`14/14` passed**
- `node scripts/secret-scan.mjs`: **`0` findings**
- `node scripts/verify-env.mjs`: **`13/13` checks OK** (`Node v24.14.0`, `npm 11.9.0`, `Python 3.11.9`, `Blender 4.2.2 LTS`, `Sui 1.86.1`)
- `npm audit` (with `.npmrc` `ignore-scripts=true`): **`found 0 vulnerabilities`**
- Playwright E2E (`$env:PLAYWRIGHT_USE_SYSTEM_CHROME='1'`): core desktop + mobile passed (`0` 404s, `0` console errors, `0` pageerrors); secondary desktop passed (`1 passed, 1.7m`). Refreshed screenshots inspected clean: `01-sanctuary.png`, `03-walrus.png`, `05-deepbook.png`, `06b-shield-quantum.png`, `07-wellspring-cutaway.png`, `08-flurry.png`, `10-ops.png`, `mobile-01-sanctuary.png`, `mobile-02b-squad-veto.png`, `mobile-02c-squad-tamper.png`.

---

## 7. Roadmap to True **100% Effort** (If Taking This to Flagship Studio Grade)

To turn this from a strong functional prototype into a genuinely **100%-effort showcase** that blows past a simple rendered-scroll project:

1. **Blender 4.2 Sculpt + Bake Overhaul (Highest Visual Impact)**
   - Sculpt/subsurf **high-poly hero Lofi Yeti** + distinct **5 specialist squad drone rigs** (unique goggles, headsets, armor, facial blendshapes/shape keys, idle/talk/veto animations).
   - **Actually bake 2K PBR texture sets** (`albedo`, `normal`, `roughness`, `AO`, `metallic`) via `uv_bake_export.py` (currently `0 / 55` GLBs have baked textures) + run `optimize_assets.mjs` with Draco/Meshopt + KTX2/Basis textures.
   - Replace bare voids in **Holo-Vault, Yeti Shield, Flurry Studio, and Wellspring** with **full architectural Blender environments** (carved glacial cavern cathedral, vaulted TradePort gallery with glass alcoves, snowy Tokyo alley with lantern volumetrics, jagged `GlacierPeak` mountain amphitheater, terrain basin around Pakistan solar well).
   - **Render real `.hdr` studio HDRIs** (remove `--skip-hdri`) + bake real high-res **Earth Blue Marble / elevation / night-lights textures** for Wellspring globe.
2. **Cycles-Rendered Cinematic Scroll Landing Sequence**
   - Build a **Blender Cycles camera-flythrough** (`120–180` frames @ `1920×1080` WebP/AVIF + mobile `720p` set) diving from the aurora through the Sanctuary dome into the Yeti Squad War Table and Walrus Archive — **scrubbed cleanly at 60fps via HTML5 Canvas + scroll progress** before transitioning seamlessly into the live interactive WebGL2 Citadel!
   - Pre-render **high-res Cycles turnaround clips / hero posters** for Flurry Studio & Vault archetypes so instant social shares look film-grade.
   - Fix **`Raw 4K PNG`** to render an actual **`3840×2160` offscreen pass** (or Cycles-grade upscale pipeline) + implement real GIF export.
3. **Real On-Chain Testnet Launch & Wallet Signing**
   - Migrate `yeti_pass.move` from **Display V1 → Display V2 (`display_registry`)** and modernize Move test clock helpers.
   - Publish all **8 Move packages** to Sui Testnet (`sui client publish`) and record real package/object IDs in `.env.example` & frontend config.
   - Wire real **`sui:signAndExecuteTransaction`** in `walletStandard.ts` with mandatory Clear Signing `TxDryRunDrawer` balance-diff preview for: DustForge swap, YetiPass mint, clean-water donation, Walrus oracle anchor, and Commit-Reveal Glacial Trials escrow.
   - Wire real **Walrus Publisher `PUT /v1/blobs`** uploads on testnet so crystals actually persist on decentralized Walrus storage.
4. **Real AI & Live Indexer Integration**
   - Wire real streaming **Gemini / OpenAI / Anthropic** calls behind `services/ai-orchestrator/app/agents/{router,squad}.py` (with existing `PromptGuard` + XML envelopes + daily token budget intact) so YETI SQUAD & Copilot genuinely reason over live on-chain fetched bytecode/ABIs/DeepBook orderbooks instead of hardcoded templates.
   - Replace the 5 stub streams in `services/sui-indexer` with real Sui GraphQL/event cursor polling persisted into SQLite WAL + real Discord/Telegram outbound queue.
   - Replace hardcoded `5,555` Vault sample and `SAMPLE_DUST` coins with live indexed wallet/collection reads.
5. **Production Deployment & Full-Stack Verification**
   - Deploy `api-gateway`, `ai-orchestrator`, `sui-indexer`, `telemetry-worker`, and `alert-webhooks` on Oracle ARM64 via `infra/oracle/*`, run `verify-isolation.sh`, capture real TLS/domain URL, run Playwright E2E **against the live backend on both desktop & mobile (all 11 views)**, and record the `< 5:00` demo video.

---

## 8. Key File Quick-Reference for the Next Engineer/Agent

- Frontend shell & lazy routes: [App.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/App.tsx)
- WebGL2 canvas & cameras: [CitadelCanvas.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/components/CitadelCanvas.tsx)
- State store: [useCitadelStore.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/stores/useCitadelStore.ts)
- API client: [apiClient.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/apiClient.ts)
- Wallet adapter (read-only + guards): [walletStandard.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/lib/walletStandard.ts)
- Blender pipeline: [build_all.py](file:///c:/Users/tgbak/lofi%20hackathon/tools/blender-pipeline/build_all.py), [uv_bake_export.py](file:///c:/Users/tgbak/lofi%20hackathon/tools/blender-pipeline/common/uv_bake_export.py), [hdri_studio.py](file:///c:/Users/tgbak/lofi%20hackathon/tools/blender-pipeline/common/hdri_studio.py)
- API Gateway & live proxies: [server.ts](file:///c:/Users/tgbak/lofi%20hackathon/services/api-gateway/src/server.ts), [live.ts](file:///c:/Users/tgbak/lofi%20hackathon/services/api-gateway/src/routes/live.ts)
- Python AI Orchestrator: [main.py](file:///c:/Users/tgbak/lofi%20hackathon/services/ai-orchestrator/app/main.py), [router.py](file:///c:/Users/tgbak/lofi%20hackathon/services/ai-orchestrator/app/agents/router.py), [squad.py](file:///c:/Users/tgbak/lofi%20hackathon/services/ai-orchestrator/app/agents/squad.py)
- Tests: [citadel.spec.ts](file:///c:/Users/tgbak/lofi%20hackathon/tests/e2e/citadel.spec.ts), [api.test.ts](file:///c:/Users/tgbak/lofi%20hackathon/tests/integration/api.test.ts), [core.test.ts](file:///c:/Users/tgbak/lofi%20hackathon/tests/unit/core.test.ts), [pqc.test.ts](file:///c:/Users/tgbak/lofi%20hackathon/tests/unit/pqc.test.ts)
- Submission checklist: [CLAY_III_DEMO_SCRIPT.md](file:///c:/Users/tgbak/lofi%20hackathon/docs/CLAY_III_DEMO_SCRIPT.md)
