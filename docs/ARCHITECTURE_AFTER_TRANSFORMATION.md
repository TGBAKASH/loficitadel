# LOFI CITADEL — Architecture After Transformation

*(Verified post-transformation snapshot — 2026-12-23)*

## System Topology

```mermaid
flowchart LR
  User["Browser (Desktop / Mobile)"] --> Entrance["CitadelEntrance (4-Act GSAP + MountainFortress Gates)"]
  Entrance --> Shell["App Shell + MissionEngine + Persistent Profile"]
  Shell --> Canvas["CitadelCanvas (1 Eager + 8 Lazy 3D Worlds + HDRLoader)"]
  Shell --> Panels["12 Lazy District Modules + MissionHubDrawer + Yeti Squad"]
  Panels --> Wallet["Sui Wallet Standard (Clear Sign, Dry-Run, Execute)"]
  Panels --> API["Fastify API Gateway (:8010, dist/index.js, SQLite WAL)"]
  API --> LiveSui["Sui Mainnet/Testnet RPC + GraphQL"]
  API --> Walrus["Walrus Aggregator + Testnet Publisher (PUT /v1/blobs)"]
  API --> DeepBook["DeepBook v3 Indexer + Imbalance/Anomaly Engine"]
  API --> AI["Python FastAPI AI Orchestrator (:8011, SSE Stream)"]
  AI --> Providers["LLM Adapters (Gemini / OpenAI / Anthropic / Local)"]
  AI --> Tools["8 Read/Verify Tools (PromptGuard + XML Wrapped Outputs)"]
  Move["8 Move 2024 Packages (33/33 Tests Passed on sui 1.86.1)"] --> LiveSui
```

## Key Subsystems
- **Client Shell (`apps/web/src/`):** React 19, Vite 7, Zustand 5, R3F 9, Three 0.180, GSAP 3.15, Tailwind 4. Both district UI panels (12 chunks) and all 8 secondary 3D `*World.tsx` scenes are lazy-loaded (`SanctuaryWorld` eager for instant first frame).
- **Mission & Progression Engine (`packages/shared-types/src/schemas/missions.ts`, `apps/web/src/lib/missionEngine.ts`):** Event-driven engine listening to `citadelBus` so real actions advance steps, verify evidence hashes, grant XP/levels, unlock cosmetics/archetypes, record achievements, and persist safely in `localStorage` (`citadel.profile.v1`).
- **YETI SQUAD AI Orchestrator (`services/ai-orchestrator/`):** Multi-provider LLM interface (`gemini`, `openai`, `anthropic`, `deterministic_local`), SSE streaming, timeouts/retries/cancel, Pydantic-validated structured outputs, 8 executable read/verify tools, PromptGuard wrapping both user input and untrusted tool outputs, and strict SENTINEL veto supremacy.
- **Blender 4.2 Production Pipeline (`tools/blender-pipeline/`):** High-detail procedural architecture, real `.hdr` studio HDRI (`apps/web/public/env/citadel_studio.hdr`, `2.44 MB`, loaded live via Three.js `HDRLoader` in `sanctuary`, `flurry`, and `vault`), **`29 / 55` GLBs full-baked at 1024px** (5 embedded PBR maps each), and flush 40-sample Cycles hero posters (`apps/web/public/cinematics/entrance_poster.png`, `flurry_hero_poster.png`).
- **Security & Trust Boundaries:** Zero client-side secrets; AI cannot execute transactions; Clear Signing balance-diff firewall required before any wallet signature; strict `LIVE MAINNET` / `LIVE TESTNET` / `LIVE LLM` / `REAL PQC CRYPTO` / `SANDBOX` / `ENGINE · DETERMINISTIC` origin badges; CSWSH origin rejection (`1008`), CSP, SSRF allowlist, HMAC replay protection.
