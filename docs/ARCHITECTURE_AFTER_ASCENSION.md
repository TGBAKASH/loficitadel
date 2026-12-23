# ARCHITECTURE AFTER ASCENSION — LOFI CITADEL

*(Living architecture record updated continuously as Phases 1–11 land.)*

## Layer Overview
1. **Presentation & Interactive 3D (`apps/web/`)**
   - Deep Midnight Teal / Soft Pearl / Neon Lime dashboard shell hosting 11 lazy-loaded districts (`Sanctuary`, `Yeti Runway`, `AI Squad / Yeti Tribunal`, `Walrus Storage`, `Security Shield v2`, `DeepBook Market`, `Clean Water`, `Photo Studio`, `Arena Duels`, `SDK Hub`, `Ops Console`).
   - Three.js / React Three Fiber 3D worlds (`CitadelCanvas.tsx`) loading Blender 4.2 `.glb` exports + `citadel_studio.hdr` PMREM + 14 custom GLSL shaders + **event-driven Tribunal animation state machine** (strictly reflecting real verification state).
2. **Tribunal Verification & Sui Engine (`packages/sui-engine/src/tribunal/`)**
   - `types.ts`: Strict typed contracts for Intent Policies, PTB command graphs, Adversarial Mutations, Firewall Decisions, Execution Events, and Walrus Evidence Receipts.
   - `policyCompiler.ts`: Compiles & validates immutable user-authorized policy envelopes (rejects unapproved AI relaxations).
   - `ptbFirewall.ts`: Fail-closed deterministic Sui PTB decoder inspecting packages, Move functions, amounts, recipients, gas budgets, object inputs, expiry, and nonces.
   - `redTeamEngine.ts`: 15 reproducible adversarial mutation scenarios with expected invariants and violation proofs.
   - `executionMachine.ts`: Deterministic event-driven lifecycle + predicted-vs-actual effects diff comparator.
   - `evidenceArchive.ts`: SHA-256 + optional ML-DSA-65 signed evidence record builder compatible with Walrus Testnet Publisher/Aggregator.
3. **Trusted Execution & On-Chain Enforcement**
   - `move/yeti_tribunal/`: Sui Move 2024 package integrating native **`0x2::nitro_attestation`** (`load_nitro_attestation`, `pcrs`, `public_key`), enclave registry with PCR0/1/2 verification & revocation, agent policy vault, nonce replay guard, and receipt commitments.
   - `services/nautilus-enclave/`: Complete enclave-ready Rust signer crate (`Cargo.toml`, `Dockerfile.enclave`, reproducible EIF script, policy checker, NSM attestation client stub/feature-gate, tests).
   - Preserved existing 8 Move packages (`citadel_core` & `aegis_vault` live on Sui Testnet Epoch 1322).
4. **Services (`services/`)**
   - `api-gateway/` (Fastify + SQLite 3 WAL): Adds `/api/tribunal/*` endpoints (compile policy, evaluate firewall, run 15-scenario red-team suite, persist receipts, proxy enclave status honestly).
   - `ai-orchestrator/` (Python FastAPI): Multi-provider LLM adapters (`Gemini`, `OpenAI`, `Anthropic`, local `Ollama`, honest `deterministic_local`) guarded by `PromptGuard`.
5. **Blender 4.2 Production Studio (`tools/blender-pipeline/`)**
   - Shared GPU OptiX engine (`common/gpu_cycles.py`).
   - Monumental `tribunal_chamber.blend` + `.glb` (`assets/build_tribunal_chamber.py`).
   - 5 distinct specialist agent `.glb` rigs (`assets/build_tribunal_agents.py`).
   - Resumable 12s 24fps Cycles OptiX cinematic (`render_trial_cinematic.py` → `the_trial_begins.webm` + `4K` hero stills + contact sheet).
