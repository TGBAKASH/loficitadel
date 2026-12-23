# `LOFI CITADEL` — 5× Interconnected Expansion Plan (`5h Quota Execution Blueprint`)

> **Core Rule — Zero Filler, Zero Gimmicks, 100% Connected:**
> Every single new feature, Blender 4.2 `.glb` model, shader pass, particle system, UI panel, and sound cue MUST connect to at least **two other districts** through one shared **Citadel Nervous System** (Event Bus + Artifact Ledger + `YetiPass` XP + Water Impact Counter + Walrus DAG + Spatial Audio Foley). Nothing sits orphaned.

---

## 0. Current Baseline Audit (Verified on `2026-12-22`)

Before expanding, these exact gaps were verified directly in the workspace:

| Area | Current State | Highest-Leverage 5× Unlock |
| :--- | :--- | :--- |
| **Rendering Pipeline** | [PostFXPipeline.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/engine/PostFXPipeline.ts) (`27 KB`) and [StudioEnvironment.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/engine/StudioEnvironment.ts) (`29 KB`) exist **unwired** inside [CitadelCanvas.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/components/CitadelCanvas.tsx). | Wire PMREM studio HDRI dome + Half-Res AO + Selective HDR Bloom (`threshold=1.15`) + AgX vignette + Flurry DOF bokeh. Instant **3× visual jump**. |
| **Spatial Audio** | [SpatialAudioSynth.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/engine/SpatialAudioSynth.ts) is triggered in only 2 places. | Full **Acoustic Engine v2**: per-district ambient beds, UI micro-clicks, crystal hover harmonics, Red Stuff outage alarm + rebuild chord, DeepBook laser tick sonification, Wellspring pump hum + droplet pings, Arena elemental cast/hit/KO foley, smooth crossfades + master mixer. |
| **Blender 4.2 Assets** | `22` `.glb` files (`5.94 MB`), yet `arena_tile_lod0.glb` is **unused**, `citadel_sanctuary` arch glows pink/rose, and 4 districts lack bespoke sculpted props. | Re-tune Sanctuary arch to Arctic Cobalt/Aqua + add **18 new real Blender 4.2 `.glb` assets** (incl. **`squad_war_table.glb`** & **`squad_drone_avatar.glb`**, total **`40` `.glb`s**, `< 3.4 MB` landing budget!). |
| **UI Architecture** | All 10 panels live inside 2 files ([CoreModules.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/components/CoreModules.tsx) + [SecondaryModules.tsx](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/components/SecondaryModules.tsx)). | Split into **12 rich multi-tab Studio Workstations** with collapsible left rail, contextual right-side **Inspector / Live Ledger Drawer**, anchored **3D World-Space Callout Pins**, drag-drop zones, live canvas previews, and smooth animated layout transitions. |
| **Cross-District State** | Modules are mostly isolated islands; backend `api-gateway` isn't hydrated into the UI. | Unified **Citadel Nervous System** (`citadelEventBus` + `useCitadelStore` v2 + typed `apiClient` with seamless SQLite-live ↔ offline-sandbox fallback) linking every click across districts, XP, Water, Walrus DAG, Audio & AI. |
| **3D FX & Interactivity** | `Walrus`, `DeepBook`, `Wellspring`, `Shield`, `Flurry`, and `Trials` have minimal animated VFX. | Dedicated VFX suite: animated **solar water droplets & electron pulses**, **4 elemental Arena projectiles + shatter bursts + hit-stop**, **Shield call-edge packet pulses & threat radar**, **DeepBook trade-flow ribbons & floating whale-wall labels**, **Walrus DAG constellation beams & laser reconstruction arcs**, **interactive raycast picking** everywhere. |

---

## 1. The Citadel Nervous System (How Everything Links Together)

Every module emits typed events into a single cross-district bus (`apps/web/src/stores/citadelBus.ts`) that updates **3D effects, Spatial Audio, persistent Walrus Artifacts, `YetiPass` XP, Water Impact totals, Quests, and the Ops Audit Stream** simultaneously:

```mermaid
flowchart TD
    SHIELD["Yeti Shield Scan"] -->|"Pin Audit Dossier"| WALRUS["Walrus 3D Archive (DAG Crystal)"]
    SQUAD["YETI SQUAD (5-Agent 3D Swarm)"] -->|"Live @mention Tasks"| SHIELD
    SQUAD -->|"Quote & Dust Plans"| DEEP["DeepBook Dust Forge (1-5% Split)"]
    SQUAD -->|"Pin Mission Crystal"| WALRUS
    SQUAD -->|"Impact Briefs & Cards"| FLURRY["Flurry 4K Photo-Booth"]
    SQUAD -->|"Water Calc & Arcs"| WELL["Wellspring Donation"]
    SQUAD -->|"Tactical Coaching"| TRIALS["Glacial Trials Duel"]
    SQUAD -.->|"Real-Time Step Stream"| OPS["Ops Console & Audio/VFX Director"]
    TRIALS["Glacial Trials Duel"] -->|"Auto-Save Match Replay"| WALRUS
    COPILOT["AI Copilot (Cmd+K)"] -->|"Save Reasoning DAG"| WALRUS
    WELL["Wellspring Donation"] -->|"Mint Certificate Blob"| WALRUS
    DEEP["DeepBook Dust Forge (1-5% Split)"] -->|"Atomic Water Arc + Liters"| WELL
    WALRUS -->|"New Artifact + DAG Edge"| XP["YetiPass Dynamic 3D Slab & XP"]
    SHIELD -->|"First X-Ray Quest"| XP
    TRIALS -->|"Victory + Streak XP"| XP
    WELL -->|"Steward Badge Tier Up"| XP
    XP -->|"Unlocked Props & Badges"| FLURRY["Flurry 4K Photo-Booth"]
    FLURRY -->|"Campaign Card Blob"| WALRUS
    WALRUS -.->|"Live Event Stream"| OPS["Ops Console & Audio/VFX Director"]
    DEEP -.->|"Whale / Spread Alerts"| OPS
    SHIELD -.->|"Homoglyph / Risk Alerts"| OPS
```

### 8 End-to-End Cross-District Flows (Zero Dead Ends)
1. **Audit → Crystallize → Share:** Scan any package in `Yeti Shield` → click **Pin Dossier to Walrus** → smoothly flies to `Walrus Archive`, spawns a green/amber/rose crystal linked via a **3D DAG beam** to `$LOFI`, plays crystalline chord, awards `+320 XP`, updates your **engraved 3D `YetiPass` slab**, logs to `Ops Console`.
2. **Dust → `$LOFI` → Clean Water → Certificate:** Batch-select dust coins in `DeepBook` → adjust `1%–5%` water slider → confirm in **Balance-Diff Firewall** → animated **Aqua Impact Arc** fires on `Wellspring` globe straight into Pakistan/Nigeria/Ghana/Niger/Puerto Rico, increments cumulative liters + Donor Wall, upgrades `WaterStewardBadge`, pins certificate to `Walrus`, plays sonar droplet foley!
3. **Node Outage → Recovery → Reward:** Crash 3+ nodes in `Walrus Archive` → alarm ping + fractured rose shards burst outward → click **Reconstruct** → laser repair beams snap shards back via real `GF(2^8)` math with ascending harmonic arpeggio → completes quest → unlocks **"Red Stuff Survivor" badge overlay** inside `Flurry Studio`!
4. **Duel → Replay Crystal → Highlight Card:** Play AI sparring or Commit-Reveal PvP in `Glacial Trials` → real elemental projectile clashes + hit-stop shake + hex floor cracks → match auto-compiles into a **Walrus Replay Blob** → jump directly to **3D Replay Theater** (play/pause/scrub/`0.25x` slow-mo/free cam) → 1-click **"Send Victory Frame to Flurry"** loads the arena pose into the photo booth!
5. **Trait Atelier → Live Yeti → Flurry → `YetiPass`:** Equip real Blender-sculpted 3D headgear/staff/aura props in `Holo-Vault Trait Atelier` → **immediately updates the rigged Yeti in `Sanctuary`, `Flurry Studio`, AND `Glacial Trials`**, plus re-renders the live `YetiPass` 3D engraved canvas texture!
6. **AI Copilot (`⌘K`) as Live 3D Director:** Ask the AI to *"show me why `$LOFI` is safe"*, *"simulate losing 4 Walrus nodes"*, *"find best $LOFI/SUI route"*, or *"frame a sunset solar well shot"* → Copilot executes **typed UI/3D camera commands**, focuses the exact 3D mesh/node, opens the right inspector tab, and lets you pin its **Reasoning Trace DAG** to Walrus!
7. **Live Backend Sync (With Instant Offline Fallback):** `apiClient.ts` talks directly to `api-gateway` (`127.0.0.1:8010` SQLite WAL) + `ai-orchestrator` (`127.0.0.1:8011` / Unix socket) when running, and gracefully falls back to deterministic in-browser SDK execution when static-hosted — displaying a subtle `LIVE SQLITE` vs `SANDBOX` pill in `Ops Console`.
8. **Launch a `YETI SQUAD` Mission (Centerpiece Swarm Flow):** Tap **"Check Before I Ape"**, **"Glow-Up My Wallet"**, **"Make Me Viral"**, **"Coach My Duel"**, or type any custom mission → `GLACIER` splits tasks in parallel across `SENTINEL`, `ROUTER`, `ARCHIVIST`, and `RIPPLE` → glowing `FlowBeam` hand-off packets shoot across the **3D Squad War Table** as live `@mention` posts stream onto the **shared Mission Board** → `SENTINEL` can publicly **veto (`BLOCK`)** risky coins → finishes in **one clear verdict + optional Balance-Diff Firewall action + Shareable Mission Replay Crystal pinned to Walrus!**

---

## 1B. Headline Flagship Feature: `YETI SQUAD` — Live Autonomous 3D Mission Swarm (Module #13)

Inspired by the transparency, detail, and real utility of a multi-agent **Swarm**, `YETI SQUAD` replaces boring single-box AI chat with a **5-Yeti Specialist Crew you can *literally watch collaborate, debate, fact-check, and build deliverables in 3D*!** Built to click in **3 seconds for younger users** (zero blank-prompt paralysis, Discord-fast Mission Board energy, real rug-protection utility, shareable replay cards).

### The 5 Named Crew Members (Distinct Roles, Colors, Sounds & 3D Drones)
| Agent | Color | Audio Signature | Owns | Real Tools & Veto Power |
| :--- | :--- | :--- | :--- | :--- |
| **`GLACIER`** *(Lead Coordinator)* | Ice Cobalt `#38BDF8` | Crisp glass dispatch ping | Breaks 1-line missions into parallel lanes, delegates `@mentions`, resolves conflicts, writes final **TL;DR / Pro verdict**. | Task planner, 3D camera director, conflict arbiter. |
| **`SENTINEL`** *(Rug Hunter)* | Risk Rose `#F43F5E` | Sharp alert chime / low veto horn | Scans Move caps (`TreasuryCap`/`DenyCap`/`UpgradeCap`), Gini/HHI whale clusters, Cyrillic homoglyph phishing. | `audit_move_capabilities`, `compute_holder_clusters`, `classify_spam_item` — **can publicly `VETO` unsafe actions!** |
| **`ROUTER`** *(Liquidity Scout)* | Mystic Gold `#F59E0B` | Mechanical tick/chime | DeepBook v3 vs Cetus/Turbos/Aftermath quotes, slippage curves, dust coin cleanup + `1–5%` water split math. | `compareDexRoutes`, `simulateDustForgePtb`, `choose_ai_move` (trial opponent EV). |
| **`ARCHIVIST`** *(Proof Keeper)* | Glacial Porcelain `#EDF4FC` | Harmonic crystal chime | SHA-256 hashes every agent output, checks `GF(2^8)` Red Stuff durability, chains the Mission DAG into a **3D Walrus Crystal**, updates XP. | `compileBlobCrystal`, `simulateRedStuff`, `package_reasoning_dag`, `computeLegendsXp`. |
| **`RIPPLE`** *(Impact & Creator)* | Clean Aqua `#2DD4BF` | Soft sonar water drop | Turns numbers into real **clean-water liters & village days**, drafts hype-free captions, frames **Flurry 4K victory cards**. | Foundation benchmark calculator, `flurry/brief`, Share Card composer. |

### 5 One-Click Mission Presets (Zero Blank-Prompt Friction)
1. **`Check Before I Ape`** — Paste any coin/package ID → `SENTINEL` X-rays caps & whales, `ROUTER` measures DEX liquidity & exit slippage, `ARCHIVIST` pins a shareable **Safety Receipt Crystal**, `GLACIER` returns **`SAFE / CAUTION / AVOID`** + downloadable card.
2. **`Glow-Up My Wallet`** — Audits wallet dust & spam → `SENTINEL` flags homoglyph/phishing lures, `ROUTER` batches safe dust → `$LOFI` (`2%` clean-water split), `RIPPLE` computes village water impact, hands off directly to **Balance-Diff Firewall**.
3. **`Make Me Viral (Zero Slop)`** — Takes a meme theme, audit win, or match replay → `ARCHIVIST` locks *verified* on-chain numbers (zero fake hype!), `RIPPLE` crafts post & hashtag hook, `GLACIER` steers `Flurry Studio` to export a **4K PNG / WebM turntable**.
4. **`Coach My Duel`** — Analyzes recent `Glacial Trials` turns → `ROUTER` computes payoff EV vs opponent habits, `SENTINEL` exposes your predictable tells, `ARCHIVIST` pulls your Walrus replay crystal, `GLACIER` calls your counter-stance.
5. **`Custom Mission`** — Natural language in `EN / ES / ZH / KO`; `GLACIER` dynamically assigns the right subset of crew members!

### Why Young Users Will Love It (Crystal-Clear, Transparent & Shareable)
- **Live 3D Squad War Table (`apps/web/src/scenes/yeti-squad/`):** Central Blender-sculpted **`squad_war_table.glb`** surrounded by **5 hovering `squad_drone_avatar.glb` specialists**. Active hand-offs fire **animated `FlowBeam` energy packets** agent-to-agent; each drone wears a live status ring (`WAITING` slate, `WORKING` pulsing accent, `NEEDS YOU` gold, `VETO` rose, `VERIFIED` aqua).
- **Shared Public Mission Board (`@mention` Stream):** Exact `sender → @recipient`, **live state pills**, **parallel swimlanes**, **tool badge + runtime (`ms`)**, **PromptGuard XML envelope badge**, expandable structured evidence cards (never wall-of-text!), and a **real Challenge/Debate loop** (e.g. `SENTINEL` interrupting `@router HOLD — DenyCap active / < $1K liquidity`).
- **Time-Control & Replayability:** **`Pause / Step / 0.5× / 1× / 2×`** scrubber so newcomers can *watch and learn how pros audit, route, and verify*! Every completed mission compiles into an immutable **Walrus Mission Crystal** friends can replay or remix.
- **Persistent Global "Squad Live Pill":** Subtle compact status badge in the top bar across ALL districts (`SQUAD · 3 working` / `MISSION READY`) that expands or teleports straight back to the War Table.
- **Real Backend Execution:** New `POST /v1/squad/mission` + `GET /v1/squad/presets` in Python `services/ai-orchestrator` calling the **actual** Move static analyzer, Gini/HHI cluster math, homoglyph detector, XML PromptGuard, Walrus DAG packager, and tactical minimax engine — streamed step-by-step via `api-gateway` SSE/WS (with deterministic in-browser fallback when offline!).

---

## 2. New Blender 4.2 Assets (`tools/blender-pipeline/` — +18 Real `.glb` Models)

Every asset keeps strict bevels, non-overlapping UVs, calibrated PBR materials, and LOD budgets:

| # | Script & Export | District(s) Linked | What It Adds (Real Geometry, Zero Trash Boxes) |
| :--- | :--- | :--- | :--- |
| **1** | Update [build_citadel_sanctuary.py](file:///c:/Users/tgbak/lofi%20hackathon/tools/blender-pipeline/assets/build_citadel_sanctuary.py) | `Sanctuary` | Replace neon pink/rose arch glow with calibrated **Ice Cobalt `#38BDF8` & Clean Aqua `#2DD4BF`**, add outer perimeter snow monoliths & recessed district floor signage rings. |
| **2** | `assets/build_yeti_props.py` → `prop_crown_frost.glb`, `prop_walrus_helm.glb`, `prop_cryo_staff.glb`, `prop_solar_vest.glb`, `prop_aurora_wings.glb` (`5` GLBs) | `Holo-Vault`, `Flurry`, `Trials`, `Sanctuary` | Real modular 3D accessories socketed directly onto the rigged `lofi_yeti` `head`/`hand`/`spine` bones! Swapping a trait in Vault updates **all 4 Yeti worlds**. |
| **3** | `assets/build_flurry_stages.py` → `stage_tokyo_alley.glb`, `stage_solar_ridge.glb`, `stage_lunar_deck.glb` (`3` GLBs) | `Flurry Studio` | **3 real sculpted photo-booth environments** (beveled rainy lantern alley framing, Tharparkar desert ridge dunes + PV frame, curved orbital deck viewport overlooking Earth) replacing flat colored discs! |
| **4** | `assets/build_deepbook_dais.py` → `deepbook_terminal_dais.glb`, `deepbook_whale_monolith.glb` (`2` GLBs) | `DeepBook Glacier` | Architectural curved trading pit rim framing the 3D depth canyon + sculpted chamfered glass/gold whale-wall monolith markers. |
| **5** | `assets/build_shield_cage.py` → `shield_scanner_ring.glb`, `shield_sentinel_drone.glb` (`2` GLBs) | `Yeti Shield` | Gimbal X-Ray containment scanner ring around the Move bytecode graph + orbiting mini scan-drone beam targeting selected capabilities. |
| **6** | `assets/build_walrus_props.py` → `walrus_node_rack.glb`, `walrus_quilt_cube.glb` (`2` GLBs) | `Walrus Archive` | Multi-bay server-pillar cryo-rack housing (with heat-sink fins & indicator lenses!) replacing plain hexagonal cylinders + layered multi-file Quilt artifact cube. |
| **7** | `assets/build_water_props.py` → `well_village_jug.glb`, `well_satellite_node.glb` (`2` GLBs) | `Wellspring` | Brass/terracotta community water vessels at the Pakistan tap stand + tiny orbiting telemetry satellite above the Earth globe beaming pulse lines to active solar wells. |
| **8** | `assets/build_squad_war_table.py` → `squad_war_table.glb`, `squad_drone_avatar.glb` (`2` GLBs) | `YETI SQUAD` *(centerpiece)* | Curved beveled obsidian-and-brushed-aluminum **5-station holographic War Table** with recessed glowing crew rings + sleek hovering **Yeti Specialist Drone** (visor lens, side fins, status halo ring, antenna core) instanced ×5 with per-agent accent colors! |

---

## 3. Rendering, Shader VFX & Spatial Audio Upgrades

### A. Real Post-Processing & Studio Reflections (`apps/web/src/engine/` + `CitadelCanvas.tsx`)
- Wire [StudioEnvironment.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/engine/StudioEnvironment.ts) into R3F `<Canvas>`: live **PMREM procedural studio HDRI dome** + per-district Kelvin light-rig crossfade (key `5200K` / rim `8500K` / bounce `2800K` shifting naturally across `Sanctuary`, `DeepBook`, `TokyoAlley`, `SolarWellSite`, `Trials`!).
- Wire [PostFXPipeline.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/engine/PostFXPipeline.ts) into an R3F `EffectBridge`: Half-Res Horizon AO + **Selective HDR Bloom (`threshold=1.15, strength=0.32`)** + subtle vignette/chromatic micro-aberration (`0.0004`) + **live Flurry Studio DOF Bokeh** tied to the `35mm / 50mm / 85mm` lens selector! Auto-bypasses cleanly under `Smooth` / `2D` governor presets.
- Add **3 new GPU FX helpers** (`apps/web/src/scenes/shared/VfxPrimitives.tsx`):
  1. **`FlowBeam`** — animated glowing Bezier/arc energy & water-droplet shader tubes (used for `Walrus DAG` edges, `Wellspring` donation arcs, `Shield` call-edge packets, `DeepBook` swap flow ribbons!).
  2. **`BurstParticles`** — pooled GPU shatter/spark/droplet emitter (used for `Trials` elemental impacts, `Walrus` node crash/rebuild bursts, `Wellspring` tap splash mist, `Vault` XP level-up confetti glint!).
  3. **`WorldAnchorCallout`** — crisp Swiss hairline 3D-to-2D diegetic pin labels (togglable in HUD so beauty shots stay spotless!) anchored to whale walls, risky Move caps, well sites, and active Walrus nodes.

### B. Full Reactive Spatial Audio Engine v2 (`apps/web/src/engine/AcousticDirector.ts`)
Expands [SpatialAudioSynth.ts](file:///c:/Users/tgbak/lofi%20hackathon/apps/web/src/engine/SpatialAudioSynth.ts) — **100% zero-asset Web Audio API** with individual mixer buses (`Ambience`, `Foley`, `Alerts`, `Arena`):
- **Per-District Ambient Beds (smooth 0.8s crossfade):** Polar wind (`Sanctuary`), deep sub-crystalline hum (`Walrus`), airy vault resonance (`Vault`), hushed sonar pulse (`DeepBook`), warm distant breeze + gentle water trickle (`Wellspring`), clean studio silence/room tone (`Flurry`), tense glacial drone (`Trials`).
- **Tactile UI & Interaction Foley:** Subtle glass detent click on nav/mode switch, pitch-mapped crystal ping on Walrus hover/load, soft hydraulic latch on Firewall drawer open/close, harmonic chime when completing a quest or earning XP.
- **Event-Driven Soundscapes:**
  - **Walrus:** Low warning glitch tone when crashing a node → rising **GF(256) major-9th reconstruction swell** when shards verify!
  - **DeepBook:** Crisp micro-tick pitch-scaled to orderbook level when sweeping the slippage laser across the 3D canyon; heavy resonant thud on whale-wall hit!
  - **Wellspring:** Authentic filtered water-drop plink + gentle solar pump pulse scaled to `L/day` site capacity!
  - **Glacial Trials:** Distinct synthesized signatures for **`Cryo`** (icy glass shatter), **`Gale`** (filtered wind whoosh), **`Tectonic`** (sub-bass impact boom), **`Aurora`** (shimmering harmonic sweep) + KO gong!
  - **`YETI SQUAD` Swarm:** Distinct per-agent dispatch chime (`GLACIER` / `SENTINEL` / `ROUTER` / `ARCHIVIST` / `RIPPLE`), hand-off packet swoosh, dramatic **`SENTINEL VETO` horn**, and uplifting **Mission Complete harmonic chord**!

---

## 4. 5× Interface & Module Expansion Map (12 Modular Workstations)

Every district upgrades from a single small card into a **dedicated folder** (`apps/web/src/modules/<district>/`) with crisp **tabs**, **interactive 3D synchronization**, **collapsible rail**, **right-side contextual Inspector Drawer** (only opens when inspecting/needed so 65%+ of the 3D viewport always breathes!), and **full `EN/ES/ZH/KO` parity**:

| # | Upgraded Module | New High-Value Features (Every One Linked!) |
| :--- | :--- | :--- |
| **1** | **Sanctuary** (`modules/sanctuary/`) | Animated **District Portal Radar** + **First-Visit 30s Interactive Tour Cards** + **Global Live Activity Ticker** (shows latest real/simulated audit, donation, crystal, duel with 1-click teleport!) + **Equipped Yeti Mirror** + **Audio Mixer Popover**. |
| **2** | **Walrus Archive** (`modules/walrus/`) | 5 real tabs: **Crystal** (live lookup, pinned Artifact Library, 1-click seed chips, byte-entropy 3D bar terrain), **Red Stuff Lab** (real node-rack click-to-crash, preset outage scenarios like *Regional Rack Failure*, *Random 6-Node Storm*, live GF(256) recovery matrix heatmap + step log!), **Quilt Bundler** (real multi-file drag-and-drop -> `packQuilt()` / `unpackQuilt()` + SHA-256 preview!), **Time-Travel Diff** (side-by-side dual 3D crystals comparing v1 vs v2 JSON/binary delta!), **Private AES-256 Capsule** (real file encrypt → download `.loficap` → re-drop & decrypt!). **DAG Constellation View** renders every artifact created anywhere in the app! |
| **3** | **Holo-Vault & `YetiPass`** (`modules/vault/`) | 4 tabs: **Collection** (search, tier/element/Kiosk filter, rarity percentile bar, click any Yeti to load its **3D Trait Rig + Aura** live!), **Trait Atelier** (live swap real Blender-sculpted **Crown / Walrus Helm / Cryo Staff / Solar Vest / Aurora Wings** synced across Sanctuary/Flurry/Trials!), **Dynamic `YetiPass`** (live high-res **HTML5 Canvas engraved card texture** applied directly onto the rotating 3D `yetipass_slab_lod0.glb` reflecting YOUR real XP, tier, water liters, audits & streak + download PNG!), **Quests & Leaderboard** (claim buttons with XP particle burst + referral link generator!). |
| **4** | **DeepBook Glacier** (`modules/deepbook/`) | 4 tabs: **Canyon** (live pair switcher, `24h` auto-play **Replay Scrubber** w/ play/pause/speed, live cursor slippage calculator + whale-wall alerts + toggleable 3D callout labels!), **DEX Router** (interactive swap-size slider showing live price-impact curve SVG + DeepBook vs Cetus/Turbos/Aftermath/Bluefin breakdown!), **Dust-to-`$LOFI` Forge** (per-coin checkbox table, auto-exclude suspicious bait toggle, `1%–5%` water split slider, **fires Balance-Diff Firewall + sends live water arc to `Wellspring`!**), **Limit / DCA Intents** (non-custodial draft escrow builder with expiry preview & local ledger!). |
| **5** | **Yeti Shield** (`modules/shield/`) | 4 tabs: **Capability X-Ray** (interactive **click any 3D node** to inspect functions/risks/Move source evidence + orbiting scan-drone locks onto node!), **Whale Clusters** (live 3D bubble map + Gini/HHI gauge + suspicious shared-funder inspector!), **Wallet Hygiene** (multi-item scan with Cyrillic homoglyph character-highlighter, phishing tag breakdown, bulk-quarantine checklist!), **Audit Dossiers** (v1 vs v2 **Capability Diff**, printable/downloadable JSON Dossier + **1-click Pin to Walrus DAG**!). |
| **6** | **Wellspring** (`modules/wellspring/`) | 3 modes: **Earth Globe** (live UTC solar terminator readout, orbiting telemetry satellite, click any 5 country pin to smoothly fly & open story sheet, **live donation arc VFX**!), **Solar Well Cutaway** (interactive **stage inspector**: click *PV Array → Inverter → Borehole Pump → Filtration → UV → Gravity Tank → Brass Taps* to highlight stage, animate **water droplets & solar electron flow**, toggle **Day/Night solar output curve!**), **Impact & Certificates** (live multi-currency SUI/USD estimator, village-days metric, live Donor Wall synced with DeepBook splits, **mint downloadable SVG/PNG Clean-Water Certificate + pin to Walrus!**). |
| **7** | **Flurry Studio** (`modules/flurry/`) | Full creator workstation: **4 real Blender 3D stages** (`GlacierPeak`, `TokyoAlley`, `SolarWellSite`, `LunarOrbit`), **live Yeti rig props** inherited from `Holo-Vault`, **3-Point Studio Lighting Drag/Slider Rig** (Key/Rim/Bounce color & angle + Kelvin presets!), **Optical Lens & DOF Bokeh** (`35/50/85mm` + aperture `f/1.4–f/16` live PostFX!), **Live Telemetry Watermark Overlay** (brand mark, `$LOFI`, water liters, Red Stuff Survivor badge, YetiPass tier!), **Real Media Exports**: **`4K/2K PNG`**, **`WebM 360° Turntable` (`MediaRecorder`)**, and **Animated Sprite/Frame Strip Export**, plus **1-click Save Card to Walrus Archive!** |
| **8** | **Glacial Trials** (`modules/trials/`) | 3 real modes on **`arena_tile_lod0.glb` hexagonal battlefloor** with **4 elemental projectiles & shattered VFX**: **AI Sparring** (3 adaptive tiers: *Initiate / Tactician / Grandmaster* with live **AI Coach** EV payoff probabilities & opponent tendency bars!), **Commit-Reveal PvP Lobby** (real client-side **Blake2b/SHA-256 commit sealing** with visible salt, reveal step, and **180s anti-griefing timeout countdown timer** demo!), **3D Replay Theater** (every finished duel auto-pins to `Walrus Archive` — load any match and scrub turn-by-turn in **slow-mo `0.25×` / `1×` / `2×` with free camera** + send victory frame to Flurry!). |
| **9** | **AI Copilot (`⌘K`)** (`modules/copilot/`) | True **4-persona tool-executing director**: actually executes **typed Citadel actions** (navigate district, focus 3D node, trigger Red Stuff crash/repair, set DeepBook pair/size, equip Flurry preset, run Shield scan, toggle Solar Cutaway!), **collapsible visual DAG Reasoning Trace timeline**, **1-click "Pin Reasoning DAG to Walrus"**, **Web Speech API voice-input hook** (graceful fallback if unavailable), **PromptGuard Live Security Badge** showing XML wrapping & injection score! |
| **10** | **SDK Hub** (`modules/sdk-hub/`) | Live **interactive `<WalrusCrystal3D />` sandbox playground** (tweak explode/color/size & copy exact React/HTML snippet!), **live `<YetiShieldBadge />` preview**, **interactive OpenAPI endpoint tester** (hits real `/api/*` gateway!), **Webhook HMAC-SHA256 signer/verifier playground** (generate timestamped signature, tamper payload & watch verification fail!). |
| **11** | **Ops Console** (`modules/ops/`) | Real-time **live backend sync** (`/api/ops/telemetry`, `/api/health`, `WS /ws` live pulse badge!), **live rolling FPS / p95 / heap memory sparkline**, **RPC & Walrus endpoint quorum latency grid**, **interactive Rate-Limit & Circuit-Breaker panel** with real **Audit Event Log tail**, **Cross-District Event Bus live inspector**, and **exportable Diagnostic Bundle JSON**. |
| **12** | **Global UX Polish** | **Keyboard shortcuts** (`1–9`/`0` jump districts, `Space` play/pause replay, `M` mute audio, `P` Simple/Pro, `⌘K` Command Palette, `?` Shortcuts sheet!), **Responsive mobile slide-up bottom sheet** (`390×844` verified!), **Zero-clutter Cinema Mode toggle (`H`)** hiding all HUD overlays for effortless 4K YouTube B-roll capture! |
| **13** | **`YETI SQUAD` *(Centerpiece Swarm)*** (`modules/squad/`) | **Live 5-Yeti Autonomous Mission Swarm**: **3D War Table + 5 orbiting drones**, 5 one-click presets (*Check Before I Ape*, *Glow-Up My Wallet*, *Make Me Viral*, *Coach My Duel*, *Custom*), live **`@mention` Public Mission Board** with **parallel swimlanes**, `SENTINEL` **`VETO` / debate loop**, `Pause / Step / 0.5×–2×` replay scrubber, top-bar **Squad Live Pill**, real Python `POST /v1/squad/mission` + SSE/WS stream (deterministic offline fallback!), **1-click Pin Mission Crystal to Walrus + Share Card to Flurry!** |

---

## 5. Exact 5-Hour Quota Execution Schedule (5 Surgical Sprints × ~1 Hour)

> **Execution Discipline (Zero Quota Waste):**
> Build **one sprint per prompt / checkpoint** — keep **at most 2–3 focused parallel batches** instead of 9 sprawling subagents (prevents context multiplication & 429 walls!), verify with `tsc` + `vite build` + `vitest` + Playwright visual screenshots at the end of EVERY sprint!

| Sprint | Est. Quota | Exact Deliverables | Hard Exit Gate |
| :--- | :--- | :--- | :--- |
| **Sprint 1 — Nervous System, Audio v2 & PostFX** | `~55 min` | `citadelBus.ts`, `apiClient.ts` (live backend + offline fallback), upgraded `useCitadelStore.ts` (equipped props, artifact DAG registry, live activity ticker, audio mixer, water ledger, replays), **`AcousticDirector.ts`**, wire **`StudioEnvironment.ts` + `PostFXPipeline.ts` (PMREM + Half-Res AO + Selective Bloom + DOF)** into `CitadelCanvas.tsx`, **`VfxPrimitives.tsx`** (`FlowBeam`, `BurstParticles`, `WorldAnchorCallout`), Cinema Mode (`H`), Keyboard Shortcuts (`1–9`, `M`, `P`, `?`). | `tsc` + `vite build` green; Sanctuary renders with real PMREM reflections + selective bloom + live audio unlock. |
| **Sprint 2 — 18 New Blender 4.2 Models + Sanctuary Polish** | `~55 min` | Re-tune Sanctuary arch from pink/rose to Ice Cobalt/Aqua + write & execute `build_yeti_props.py` (5), `build_flurry_stages.py` (3), `build_deepbook_dais.py` (2), `build_shield_cage.py` (2), `build_walrus_props.py` (2), `build_water_props.py` (2), **`build_squad_war_table.py` (2)** under headless Blender 4.2.2 LTS → `verify_assets.py` + `optimize_assets.mjs` (**`40` total verified `.glb`s**, `< 3.4 MB` landing!). Upgrade `GlbAsset.tsx` with bone-socket attachment (`head`/`hand`/`spine`) for modular Yeti props! | All `40` `.glb`s pass `verify_assets.py`; landing stays `< 4.2 MB`; screenshot shows equipped Yeti props, War Table & clean cobalt Sanctuary. |
| **Sprint 3 — Deepen Core 4 Workstations & 3D Worlds** | `~65 min` | Split into clean modular folders: **`Walrus Archive`** (5 tabs + real drag-drop Quilt + AES-256 file decrypt + Time-Travel Dual-Crystal Diff + interactive 3D DAG Constellation + `walrus_node_rack.glb` + GF(256) repair laser beams!), **`Holo-Vault`** (4 tabs + live 3D Trait Atelier equipping Blender props across ALL worlds + live HTML5 Canvas engraved **`YetiPass`** texture + Claim XP bursts!), **`DeepBook Glacier`** (4 tabs + auto-play 24h scrubber + slippage curve SVG + `deepbook_terminal_dais.glb` + **real water-arc handoff to Wellspring**!), **`Yeti Shield`** (4 tabs + clickable 3D node inspector + orbiting `shield_sentinel_drone.glb` + homoglyph highlighter + **1-click Pin Dossier to Walrus**!). | Every cross-district jump works live (`Shield → Walrus`, `DeepBook → Wellspring`, `Vault → Sanctuary/Flurry/Trials`); `vite build` green. |
| **Sprint 4 — Wellspring, Flurry 4K/WebM Studio & Glacial Trials v2** | `~65 min` | **`Wellspring`** (UTC clock readout + `well_satellite_node.glb` + live Donation Arcs + Pakistan Solar Well **7-stage clickable cutaway** with animated **water droplets, solar electrons, day/night output slider** + downloadable Clean-Water Certificate SVG/PNG + Walrus pin!), **`Flurry Studio`** (3 new Blender stages + live 3-point lighting sliders + optical DOF bokeh hooked to `PostFXPipeline` + live Telemetry/Badge compositor + **real `WebM` 360° turntable recorder & 4K PNG export** + Walrus card save!), **`Glacial Trials`** (`arena_tile_lod0.glb` hex floor + **4 elemental projectiles, shatter bursts, hit-stop slow-mo** + real AI Coach EV bars + **Blake2b/SHA-256 Commit-Reveal PvP sandbox w/ 180s timer** + **3D Replay Theater** auto-saving to Walrus & forwarding victory frames to Flurry!). | Real WebM export produces non-empty video blob; elemental clash VFX & Replay Theater scrub verified visually; `vite build` green. |
| **Sprint 5 — `YETI SQUAD` Swarm Centerpiece, SDK Playground, Ops Sync & Full QA** | `~65 min` | **`YETI SQUAD` (Module #13)**: `apps/web/src/scenes/yeti-squad/SquadWarTableWorld.tsx` (5 orbiting `squad_drone_avatar.glb` + live `FlowBeam` hand-offs + status rings!), `modules/squad/` (5 presets, live `@mention` Mission Board w/ parallel lanes, `SENTINEL` VETO debate loop, `Pause/Step/0.5×–2×` replay, shareable Walrus Mission Crystal, top-bar **Squad Live Pill**!), Python `POST /v1/squad/mission` + `GET /v1/squad/presets` + `api-gateway` SSE/WS stream (deterministic offline fallback!), **AI Copilot (`⌘K`)** live 3D camera/action director, **`SDK Hub`** live widget & HMAC tamper playground, **`Ops Console`** live telemetry sync & event-bus tail, **Mobile `390×844` sheet polish**, **`EN/ES/ZH/KO` parity**, and expanded **Vitest + Pytest + Playwright E2E** capturing **all 11 3D districts incl. `YETI SQUAD`** (`0` errors / `0` 404s / `0` secrets)! | `npm run build` + `pytest` + `vitest` + `verify-shaders` + `verify_assets` + **Playwright Desktop & Mobile E2E 100% green** + visual review of every upgraded screenshot incl. `YETI SQUAD`! |

---

## 6. Hard Quality Guardrails (Anti-Slop Contract)
1. **Zero Dead Buttons:** Every button, slider, tab, and 3D mesh either mutates live 3D state, triggers a real calculation/export, fires cross-district linkage, or calls the real API/SDK.
2. **Zero Neon Purple/Pink AI Slop:** Strictly enforce `#05090F`, `#EDF4FC`, `#7B95B5`, `#38BDF8`, `#2DD4BF`, `#F59E0B`, `#F43F5E` — including fixing the pink glow strip on `citadel_sanctuary`.
3. **Viewport First:** At least `60–65%` of the desktop screen remains unobstructed live 3D canvas; secondary inspectors/drawers collapse cleanly, and `H` toggles **Cinema Mode** for spotless 4K B-roll capture.
4. **Performance Protected:** All 18 new `.glb`s stay within `< 4.2 MB` landing budget via lazy per-district loading + `QualityGovernor` (`Ultra` / `Balanced` / `Smooth` / `2D`) + clean GPU resource disposal on every scene unmount.
5. **100% Secret & Security Discipline:** `secret-scan.mjs`, SSRF allowlists, XML prompt-injection envelopes, and zero server key custody remain strictly enforced on every new route and client action.

---

## 7. Ready-to-Paste Prompt (Fresh 5-Hour Window)
```text
/goal execute lofi_citadel_5x_expansion_plan.md sprint by sprint (Sprints 1 through 5).
Make YETI SQUAD (Module #13 — 5-agent 3D Mission Swarm: GLACIER, SENTINEL, ROUTER, ARCHIVIST, RIPPLE) the centerpiece flagship — real Blender 4.2 War Table & 5 specialist drones, animated FlowBeam hand-offs, live @mention Mission Board with parallel swimlanes, SENTINEL VETO challenge/debate loop, Pause/Step/0.5x-2x replay scrubber, real Python FastAPI /v1/squad/mission backend + SSE/WS stream (with offline deterministic fallback), persistent top-bar Squad Live Pill, and full cross-district linkage to Walrus DAG Crystals, YetiPass XP, DeepBook water splits, Wellspring arcs, Yeti Shield, Flurry 4K/WebM Studio, Glacial Trials, and Acoustic Engine v2 audio foley.
Use at most 2-3 focused parallel batches per sprint (never sprawl subagents). After each sprint, run tsc + vite build + tests, inspect live Playwright screenshots (desktop 1440x900 + mobile 390x844), fix any visual/runtime defects immediately, and keep zero dead buttons, zero neon pink/purple slop, zero secrets, and zero filler.
```

Or run one sprint at a time to track quota directly:
`"Execute Sprint 1 of lofi_citadel_5x_expansion_plan.md — verify build & screenshots before stopping."`
