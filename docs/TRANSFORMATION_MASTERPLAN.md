# LOFI CITADEL — Transformation Masterplan

**Date:** 2026-12-23  
**Objective:** Transform LOFI CITADEL from a broad prototype (`~75%` engineering/security, `~15%` 3D craft, `~25%` live AI/on-chain) into an extraordinary, cohesive, verifiable **AI-powered Sui Command World** ready for CLAY Hackathon III.

## Baseline (Verified Before Edits)
- `build:packages`, `build:services`, `build:web`: **PASS** (`index.js` `518.86 kB` / `gzip 160.03 kB`; 3D `*World.tsx` still eagerly bundled)
- `npm run lint`: **FAIL (`5 errors, 10 warnings`)**:
  - `CitadelCanvas.tsx:114` unknown rule `react-hooks/exhaustive-deps`
  - `securityHelpers.tsx:3` & `services/api-gateway/src/server.ts:44` `no-misleading-character-class`
  - `scripts/secret-scan.mjs:47` `no-useless-escape`
  - `services/alert-webhooks/src/index.ts:21` `no-control-regex`
  - `consistent-type-imports` warnings across `apiClient.ts`, `GlacialArenaWorld.tsx`, `ShieldGraphWorld.tsx`, `citadel.spec.ts`
- `vitest`: **`21/21` passed** (`3/3` files)
- `pytest` (`ai-orchestrator`): **`20 passed, 1 warning`**
- `sui move test` (`sui 1.86.1`): **`8/8` packages, `32/32` passed** (deprecation warnings: `display::new_with_fields` Display V1 in `yeti_pass.move`, `clock::create_for_testing` in tests, unused `_admin` in `water_steward::milestone`)
- `npm audit`: **`0 vulnerabilities`**
- `verify-shaders.mjs`: **`14/14` passed**
- `secret-scan.mjs`: **`0` findings**
- Blender assets: **`55` GLBs (`47` LOD0), `0/55` baked textures, `0` HDRIs, `0` Cycles stills/sequences, `1` rigged asset (`lofi_yeti`)**
- External LLM env keys: **None currently set** (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` absent) — adapters must execute real HTTP calls when configured and honestly disclose `deterministic_local` mode when unconfigured.

## Core Positioning
**An immersive AI-powered Sui command world where users explore, investigate, protect, build, and complete verifiable missions.**

Hierarchy shifts from 11 flat dashboards to:
1. **Cinematic Citadel Entrance** (multi-act GSAP + WebGL flythrough, animated fortress gates, mountain amphitheater, optional Cycles poster/sequence, Skip & Reduced Motion)
2. **Command Core** — Sanctuary Fortress, **Mission Command Center** (7 cross-district verifiable missions + persistent progression/levels/unlocks), and **YETI SQUAD** (5-agent LLM + real tool-calling war room)
3. **Ecosystem Wings** — Walrus Crystal Cathedral (real publisher uploads & integrity verify), DeepBook Liquidity Canyon (real reads + anomaly engine), Yeti Shield Security Lab (real Move bytecode scan + PQC + clear signing), Holo-Vault Museum (persistent progression unlocks + live NFT lookup)
4. **Impact, Creator & Ops** — Wellspring Basin & Globe, Flurry Studio (true `3840×2160` 4K PNG + pure-TS GIF encoder + WebM), Glacial Trials Arena (boss progression + live room commit-reveal), SDK Hub (interactive shield + crystal embeds), Ops Console (real gateway-synced circuit breaker)

## Phase Roadmap & Exit Criteria

| Phase | Scope | Concrete Verification |
| :--- | :--- | :--- |
| **Phase 1** | Lint cleanup (`0 errors, 0 warnings`), lazy 3D `*World.tsx` chunks, design-system primitives (`Dialog`, `ProgressBar`, `Skeleton`), reduced-motion CSS, persistence helpers | `npm run lint` clean, `build:web` splits 9 world chunks, `vitest` passes |
| **Phase 2** | GSAP-driven multi-act Citadel Entrance, animated mountain fortress gates, layered alpine Sanctuary environment, seamless handoff to interactive world | Entrance plays, Skip & reduced-motion work, Playwright captures entrance & fortress |
| **Phase 3** | Reusable `MissionEngine` + Zod schemas + 7 real cross-district missions + `MissionHubDrawer` + persistent XP/Level/Cosmetic/Achievement profile synced to `citadelBus` | Unit tests for engine/progression/unlocks + interactive completion & persistence |
| **Phase 4** | Real LLM provider adapters (Gemini, OpenAI, Anthropic via `httpx` server-side only) + SSE streaming + 8 real executable tools + hardened PromptGuard on tool results + Squad live UI | Pytest mocks/contract tests + live gateway SSE proxy test + honest provenance badge |
| **Phase 5** | Sui wallet `sui:signTransaction` / `sui:signAndExecuteTransaction`, Clear Signing preview + RPC dry-run + tx history ledger + Move 2024 audit & Display V2/warning fixes across all 8 packages | `sui move test` `8/8` warning-clean + wallet guard unit tests |
| **Phase 6** | Real Walrus Publisher upload (`PUT /v1/blobs`), retrieve + SHA-256 verify, DeepBook live analytics + Z-score anomaly API, real Sui event polling upgrades in `sui-indexer` | API integration tests + real testnet probe (honestly reporting network reachability) |
| **Phase 7** | Blender 4.2 production upgrade: real `.hdr` studio HDRI, full-bake PBR texture maps (`albedo/normal/ORM`), upgraded Sanctuary fortress / Vault museum / Flurry `GlacierPeak` / Solar Well bloom fix / Squad crests, Cycles hero stills & entrance frame sequence | `verify_assets.py` + `baked_textures > 0` + `.hdr` & Cycles frames present on disk |
| **Phase 8** | Flurry **true `3840×2160` 4K PNG** + pure-TS animated GIF encoder, interactive SDK Hub `embed-sui-shield` scanner, Ops Console authenticated circuit breaker, Copilot Web Speech voice input, Glacial Trials gateway commit-reveal room | Unit tests for GIF encoder & room relay + browser verification |
| **Phase 9** | Mobile Playwright across **all 11 districts**, keyboard/focus polish, `prefers-reduced-motion` audit, GPU disposal audit, cleanup stray folders, `npm audit` = `0`, `secret-scan` = `0` | Clean lint, audit, shaders, secrets, desktop + full mobile E2E |
| **Phase 10** | Full-stack live E2E (`api-gateway` + `ai-orchestrator` booted), final screenshot review, updated docs (`IMPLEMENTATION_LOG.md`, `ARCHITECTURE_AFTER_TRANSFORMATION.md`, `NEXT_SESSION_HANDOFF.md`, `HANDOFF.md`) | Exact verified command outputs recorded |
