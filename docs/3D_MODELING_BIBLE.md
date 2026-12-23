# LOFI CITADEL — 3D Modeling, Shading & Look-Dev Bible

> **Design Philosophy:** *Arctic Swiss Architectural OS* — precision architectural typography, physically calibrated optical ice/obsidian/aluminum materials, disciplined lighting ratios, and zero uncalibrated Three.js defaults or primitive boxes.
> **Authoritative Palette Tokens:** [lofi.ts](file:///c:/Users/tgbak/lofi%20hackathon/packages/shared-types/src/constants/lofi.ts#L255-L265)

---

## 1. Visual Aesthetic & Color System

Every 3D frame and UI overlay adheres to a restrained arctic palette that maximizes legibility, optical depth, and contrast against abyssal slate shadows. Neon purple/pink gradients and uncalibrated whiteouts are strictly prohibited.

| Role | Token | Hex / RGBA | Usage Rule |
| :--- | :--- | :--- | :--- |
| **Background Void / Abyss** | `abyssalSlate` | `#05090F` | Canvas clear color, atmospheric zenith, deep architectural shadow base |
| **Primary Accent (Ice Cobalt)** | `iceCobalt` | `#38BDF8` | Primary interactive focus, rim light tint, `Tier 1` Yeti accent, bid-side signals, active spline beacons |
| **Verified Aqua (Foundation)** | `cleanAqua` | `#2DD4BF` | Lofi Foundation clean-water flows, safe Move audit states, `Tier 2` Yeti accent, reconstructed Walrus slivers |
| **Prestige Gold (Mystic)** | `mysticGold` | `#F59E0B` | `Mystic Yeti` 1/1 shrines, anodized monolith inlay trim, ask-wall liquidity crests, warning thresholds |
| **Hazard Rose (Risk)** | `riskRose` | `#F43F5E` | Mutable `Mint`/`TreasuryCap`/`UpgradeCap` flags, offline Red Stuff nodes, high-slippage warnings |
| **Glass Surface** | `smokedAcrylic` | `rgba(11, 18, 29, 0.74)` | UI panels (`backdrop-filter: blur(24px)`), `1px solid rgba(186, 220, 255, 0.14)` hairline borders |
| **Primary Text** | `glacialPorcelain` | `#EDF4FC` | Headings, hero metrics, high-contrast labels |
| **Secondary Text** | `telemetrySlate` | `#7B95B5` | Subtitles, units, axis ticks, metadata |

*TradePort Verified Rarity Tier Palette:* `Tier 1` (`38.29%`, `#38BDF8`), `Tier 2` (`33.75%`, `#2DD4BF`), `Tier 3` (`18.00%`, `#60A5FA`), `Tier 4` (`6.23%`, `#818CF8`), `Mystic Yeti` 1/1 customs (`3.73%` total / `0.02%` each, `#F59E0B`). Canonical `@lofitheyeti` skin uses `#F5F9FF` spiky fur with `#4D7EAF` steel-blue face pad, ears, temple horns, hands, and feet (`comicInkCel` + `yetiArchetypeFx` + `diamondGrillzSparkle` — **14 studio shaders** across **55 verified GLBs**).

### Typography System
| Role | Font Family | Styling & Discipline |
| :--- | :--- | :--- |
| **Display & District Headers** | `Space Grotesk` | Tight negative tracking (`-0.025em` to `-0.03em`), weights `500–700`, sentence case or disciplined uppercase eyebrows |
| **UI Prose & Simple Explanations** | `Inter` | Clean optical rhythm (`1.45–1.6` line-height), weights `400–600`, WCAG `AA` contrast on `smokedAcrylic` |
| **Telemetry, Addresses, Prices & Gas** | `JetBrains Mono` | Mandatory `font-variant-numeric: tabular-nums` so streaming DeepBook orderbooks, Blob IDs, Move addresses, and gas deltas never jitter horizontally |

---

## 2. Calibrated 3-Point Studio Lighting Ratio Rig

Flat global `ambientLight` washes out bevel geometry and destroys dielectric depth. All scenes derive illumination from `apps/web/src/engine/StudioEnvironment.ts` using a calibrated cinematic temperature split (`5200K` / `8500K` / `2800K`) paired with a procedural equirectangular **PMREM HDRI Dome** (`tools/blender-pipeline/common/hdri_studio.py`).

| Rig Element | Color Temp | Hex | Intensity | Placement / Function |
| :--- | :--- | :--- | :--- | :--- |
| **Key Light (Glacial Daylight)** | `5200K` | `#F0F7FF` | `2.6` | Directional light at `~42°` elevation, offset `35°` from primary camera axis; casts PCSS soft shadows (`2048×2048` on Ultra, `1024×1024` on Balanced). |
| **Arctic Rim Light** | `8500K` | `#38BDF8` | `1.8` | High-elevation rear backlight carving icy silhouettes cleanly out of `#05090F` shadow troughs and igniting crystal Fresnel edges. |
| **Quartz Practical Bounce / Fill** | `2800K` | `#FFCE9E` | `0.45` | Tightly attenuated warm ground bounce focused exclusively on pedestals, solar-well tap stands, and the Yeti Guardian chest core for emotional human contrast. |
| **Environment IBL (PMREM)** | Twilight Ridge | `.hdr` | `0.65–0.85` | Procedural equirectangular twilight horizon + softbox overhead strips giving obsidian, brushed aluminum, and glass crisp anisotropic reflections. |

**Lighting Ratio Check:** Key-to-practical-fill ratio stays near `5.8 : 1` (sculpted architectural contrast), while the cool `8500K` rim against warm `2800K` practical bounce delivers immediate focal separation without saturating midtones.

---

## 3. Physically Calibrated Material Table (`IOR` / `Roughness` / `Metalness`)

All Blender procedural materials (`tools/blender-pipeline/common/pbr_materials.py`) and Three.js PBR/GLSL shaders adhere to physically plausible Fresnel and roughness values. Roughness `0.0` mirrors and arbitrary `metalness: 0.5` values are banned except on intentionally worn edge transitions.

| Material | `IOR` | `Roughness` | `Metalness` | Map Stack / Custom Shader Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **Glacial Crystal / Walrus Sliver** | `1.31` | `0.06–0.14` | `0.0` | `beerLambertIce.glsl.ts` / `walrusSliverCrystal.glsl.ts`: Beer-Lambert depth absorption, `thicknessMap` SSS, Snell screen-space refraction, RGB chromatic dispersion (`0.012`), internal Voronoi micro-fractures. |
| **Packed Alpine Snow** | `1.31` | `0.78–0.92` | `0.0` | Triplanar sparkle micro-glints driven by view-angle Voronoi noise, soft wrap diffuse (`0.25`), subtle cobalt shadow scatter tint. |
| **Honed Obsidian Monolith** | `1.52` | `0.08–0.16` | `0.08` | Edge-worn bevel normal map, subtle micro-scratch roughness variation, anodized Mystic Gold (`#F59E0B`) inlaid trim channels. |
| **Brushed Solar Aluminum** | — | `0.26–0.38` | `0.94` | Anisotropic streak normal map aligned with extrusion axis, dielectric dust AO baked into concave structural crevices. |
| **Clean Water Basin / Wellspring** | `1.333` | `0.03` | `0.0` | `waterCaustics.glsl.ts`: Dual-octave Gerstner wave vertex displacement + animated refractive caustics projected onto tiled basin floor. |
| **Lofi Yeti Fur Shell** | — | `0.68–0.85` | `0.0` | Multi-layer alpha-tested fur-card shell geometry paired with `subsurfaceFur.glsl.ts` (Kajiya-Kay anisotropic specular lobe + backlit cobalt rim scatter). |

---

## 4. Blender 4.2 `bpy` Asset Pipeline & Geometry Budgets

Every hero asset is authored procedurally in headless **Blender 4.2 (`bpy`)** inside `tools/blender-pipeline/`, ensuring reproducible geometry, deterministic UV layouts, and zero hand-hacked binary drift.

### Authoring Standards (`common/uv_bake_export.py`)
- **Zero Crude Primitives:** Every structural silhouette receives **weighted bevel modifiers (`segments=3, miter='ARC'`)** so `5200K`/`8500K` lights catch crisp chamfer highlights.
- **UV Discipline:** Non-overlapping Smart UV islands with explicit texel-density packing margins (preventing mipmap bleed during KTX2 compression).
- **2K PBR Bake Set:** Cycles bakes `BaseColor`, `OpenGL Normal` (`+Y`), packed `ORM` (`R=AO`, `G=Roughness`, `B=Metalness`), `Emissive`, and `Thickness` (used for glacial SSS absorption).
- **QA Gate (`verify_assets.py`):** Blocks export on inverted normals, out-of-bounds UVs, unweighted vertices on rigged armatures, missing PBR channels, or triangle-budget overruns.

### Per-Asset LOD & Texture Budget (`optimize_assets.mjs`)

| Script | Asset | `LOD0` Tris (Hero) | `LOD1` Tris (Mid) | `LOD2` Tris (Overview / Mobile) | Special Rig / Features |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `assets/build_lofi_yeti.py` | **Canonical Lofi Yeti (`@lofitheyeti`)** | `~16,000` | `~7,300` | `~2,950` | Spiky white crown tufts & cheek mane, `#4D7EAF` steel-blue inset face pad, low ears, small curved temple horns, heavy-lidded chill oval eyes, 2 nostril dots, wide thick rubbery lips, 5 swappable mouths (incl. `diamond_grillz`), 5 swappable eyes, 8 baked actions (`idle_breathe`, `grillz_flex`, `vibe_coder_lean`, `snowboard_stance`, `meditate_think`, `shield_alert`, `celebrate_water`, `strike_combo`). |
| `assets/build_yeti_archetype_props.py` | **12 TradePort Iconic Props + X-Ray Bones** | `220–2,640` | — | — | `prop_lofi_snowboard`, `prop_diving_helm`, `prop_royal_cape`, `prop_faceted_mask`, `prop_paladin_helm`, `prop_sui_tea_mug`, `prop_headphones_vibe`, `prop_iced_sui_chain`, `prop_crescent_moon`, `prop_walrus_tee`, `prop_snow_goggles`, `yeti_xray_bones`. |
| `assets/build_citadel_sanctuary.py` | **Citadel Sanctuary Ring** | `35,000–55,000` | `12,000–16,000` | `3,000–4,500` | Terraced basalt/glacier architectural ring, stepped snow plinths, frost arches, recessed light coves, beveled bridge walkways, central cryo obelisk. |
| `assets/build_walrus_vault.py` | **Walrus Cryo-Vault** | `28,000–42,000` | `10,000–14,000` | `2,500–4,000` | Suspended cryo-containment ring, 8 chamfered collector pylons, rotating brass/obsidian gimbal arms cradling active Blob Crystal. |
| `assets/build_yeti_pedestal.py` | **4-Tier Monolith Pedestals** | `25,000–35,000` | `8,000–12,000` | `2,000–3,200` | Modular slab frames (`OG`, `Sage`, `Legend`, `Mystic 1/1` crown filigree) + engraved `YetiPass` chassis accepting dynamic canvas textures. |
| `assets/build_solar_well.py` | **Pakistan Solar Well Cutaway** | `38,000–56,000` | `12,000–17,000` | `3,000–4,800` | Sloped PV truss array, submersible borehole casing, dual stainless filtration tanks, UV sterilization chamber, overhead gravity tank, community brass tap stand. |
| `assets/build_arena_shrines.py` | **Glacial Arena Shrines** | `25,000–38,000` | `8,000–13,000` | `2,000–3,600` | `Cryo`, `Gale`, `Tectonic`, `Aurora` elemental boundary pylons + shattered-ice arena floor tiles for `Glacial Trials`. |

**Global LOD Tiers & KTX2 Compression Spec:**
| LOD Tier | Triangle Envelope | Texture Resolution & KTX2 Transcoding |
| :--- | :--- | :--- |
| **`LOD0` (Hero Close-up)** | `25K–60K` tris | `2K` (`UASTC` for Normal/ORM/Thickness, `ETC1S` for BaseColor/Emissive) |
| **`LOD1` (Mid-shot)** | `8K–18K` tris | `1K` (`UASTC` / `ETC1S`) |
| **`LOD2` (Overview / Mobile)** | `2K–5K` tris | `512px` (`ETC1S` + compact normal) |

### Initial Landing Download Budget (`< 4.2 MB`)
`optimize_assets.mjs` runs `@gltf-transform` (`dedup` → `weld` → `Meshopt` geometry compression → `toktx`/Basis KTX2 transcoding) and emits a strict asset manifest with compressed byte counts and triangle counts.
- **Hard Landing Gate:** Total initial Sanctuary landing payload (Sanctuary ring `LOD1/LOD2`, Yeti Guardian `LOD1`, compact PMREM `.hdr`, critical KTX2 sheets) **MUST remain `< 4.2 MB` compressed**.
- Districts (`walrus-archive`, `yeti-vault`, `deepbook-glacier`, `wellspring-globe`, `shield-graph`, `flurry-studio`, `glacial-trials`) stream lazily via `AssetStreamer.ts` with `AbortController` cancellation on route change.
- **Dev Fallback:** If `.glb` artifacts are absent during local headless builds, `LofiYetiAvatar.tsx` and district scenes render clean beveled procedural meshes respecting the identical palette, `IOR`, and lighting rig.

---

## 5. Post-Processing Pipeline (`apps/web/src/engine/PostFXPipeline.ts`)

Order of operations is fixed in linear HDR space (`LinearSRGBColorSpace`) before final display output encoding:

1. **Main Linear HDR Render Pass:** Geometry, PBR, refraction/transmission FBO (scene pre-pass), custom GLSL shaders.
2. **Half-Res Ambient Occlusion (`N8AO`):** Contact shadowing inside stepped snow plinths, brushed aluminum crevices, and basalt monolith joints at half viewport resolution for high mobile throughput. (Bypassed automatically in `Smooth` governor tier.)
3. **Selective HDR Bloom:** Luminance threshold `1.15`, intensity `0.35`. Only intentionally HDR-driven emissives (aurora crests, active sliver rims, Mystic 1/1 core, clean-water energy beams) bloom — porcelain text and snow highlights stay razor-sharp.
4. **`AgX` Tone Mapping:** Filmic highlight roll-off preventing snow and glacial specular clipping into flat `#FFFFFF`.
5. **Micro-Finish Pass:** Subtle radial vignette plus restrained chromatic micro-aberration (`0.0004`) preserving Swiss optical sharpness.
6. **Optional Studio DOF Bokeh:** Activated *exclusively* inside **Lofi Flurry Studio** (`35mm`, `50mm`, `85mm` virtual lenses) for portrait photography and 4K PNG/WebM/GIF exports.

---

## 6. Technical Specification — 10 Custom GLSL Shaders

All 10 studio shaders reside under `apps/web/src/shaders/` and are syntax-validated in CI via `npm run verify:shaders` (see [.github/workflows/ci.yml](file:///c:/Users/tgbak/lofi%20hackathon/.github/workflows/ci.yml#L43-L44)).

| # | File | Target Scene(s) | Key Uniforms & Inputs | Optical / Mathematical Technique |
| :- | :--- | :--- | :--- | :--- |
| **1** | `beerLambertIce.glsl.ts` | Sanctuary obelisk, Hero crystals, Arena ice | `uTime`, `uThicknessMap`, `uAbsorptionColor`, `uAbsorptionDensity`, `uDispersion` (`0.012`), `uSceneColorTex`, `uSceneDepthTex` | Thickness-weighted subsurface scatter, exponential Beer-Lambert transmission ($T = e^{-\sigma d}$), screen-space Snell refraction (`IOR 1.31`) with RGB chromatic dispersion split, procedural 3D Voronoi internal micro-fractures. |
| **2** | `walrusSliverCrystal.glsl.ts` | Walrus Archive (`BlobCrystalMesh`, `SliverExplosionRig`) | `uExplodeOffset`, `uEntropyBuckets[64]`, `uNodeHealth`, `uHoverXray`, `uCrackDensity`, `uEmissiveHex` | Per-sliver radial displacement explode vector, Shannon entropy rim heatmap ramp, animated X-ray wireframe pulse on hover, automatic saturation crush & hairline crimson tint when simulated storage node goes `offline`. |
| **3** | `subsurfaceFur.glsl.ts` | `LofiYetiAvatar`, `YetiDuelistRig` | `uLightDir`, `uRimDir`, `uRimColor` (`#38BDF8`), `uAnisoShift`, `uShellIndex` | Multi-shell alpha-tested fur card lighting combining Kajiya-Kay tangent specular shift, soft wrap diffuse, and view-dependent cobalt backlit rim scattering matching Yeti silhouette clarity. |
| **4** | `auroraRibbons.glsl.ts` | Sanctuary sky dome, Flurry `GlacierPeak` | `uTime`, `uCurlScale`, `uCobaltColor`, `uAquaColor`, `uIntensity` | Vertex-sheared curtain ribbons advected by low-frequency 3D curl noise with vertical exponential attenuation; strictly muted cobalt/teal luminance so it never hijacks foreground focus. |
| **5** | `rayleighAtmosphere.glsl.ts` | Wellspring Earth globe (`AtmosphereHalo`) | `uSunDir`, `uPlanetRadius`, `uAtmoRadius`, `uRayleighCoeff`, `uMieG` | Physical single-scattering Rayleigh/Mie limb glow integrating optical depth along view rays, yielding natural blue-to-amber twilight scattering around the globe edge. |
| **6** | `earthDayNight.glsl.ts` | Wellspring Earth globe (`EarthGlobeMesh`) | `uSunDir` (live UTC solar vector), `uDayTex`, `uNightLightsTex`, `uCloudTex`, `uSpecMask` | Computes smooth terminator transition from real UTC timestamp (`geodesic.ts`), blending sunlit topography, specular ocean glint, warm twilight scattering band, and urban night-light emission. |
| **7** | `waterCaustics.glsl.ts` | Sanctuary pool, Wellspring basin & solar well tank | `uTime`, `uWaveAmp`, `uWaveDir[2]`, `uCausticScale`, `uShallowColor` (`#2DD4BF`) | Dual-octave Gerstner wave vertex offset paired with animated interference-pattern refractive caustics projected across basin floor geometry (`IOR 1.333`). |
| **8** | `depthTerrain.glsl.ts` | DeepBook v3 Glacier Terminal (`OrderbookCanyonMesh`) | `uScrubPrice`, `uMidPrice`, `uWhaleThreshold`, `uLogScale`, `uBidColor`, `uAskColor` | Logarithmic vertical depth compression preventing whale walls from flattening micro-levels, crisp elevation contour lines, dynamic cursor slippage laser intersection highlight, ask walls tinted Mystic Gold (`#F59E0B`). |
| **9** | `curlSnowParticles.glsl.ts` | Sanctuary, Walrus Vault, Arena | `uTime`, `uBounds`, `uWindVec`, `uInstanceCount` (`2K–16K`), `uPixelRatio` | GPU-instanced diamond-dust ice crystals advected along divergence-free 3D curl noise velocity fields with view-dependent soft radial bokeh and near-camera fade clipping. |
| **10** | `rippleDisplacement.glsl.ts` | Sanctuary reflection pool, Wellspring donation drops, Arena cracks | `uPrevStateTex`, `uImpulsePos`, `uImpulseStrength`, `uDamping`, `uTexelSize` | Offscreen ping-pong floating-point FBO implementing 2D discrete wave-equation height propagation for interactive footsteps, donation impact rings, and combat shockwave ripples. |
