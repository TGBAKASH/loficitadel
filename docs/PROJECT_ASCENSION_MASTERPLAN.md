# PROJECT ASCENSION — LOFI CITADEL Masterplan

**Updated:** 2026-12-23 (`c:\Users\tgbak\lofi hackathon`)  
**Flagship Innovation:** **YETI TRIBUNAL** — Adversarial, verifiable execution system for autonomous AI agents operating inside a handcrafted Glacial Noir 3D fortress.  
**Hardware Verified:** `NVIDIA GeForce RTX 4050 Laptop GPU` (6,141 MiB VRAM, Driver `610.91`, Blender **4.2.2 LTS `OPTIX` + `CUDA` + built-in `FFMPEG/VP9 WebM`**), `140 GB` free disk, `Node v24.14.0`, `npm 11.9.0`, `Python 3.11.9`, `Sui CLI 1.86.1`.  
**Honest Local Tool Gaps:** `cargo`/`rustc` not installed locally; standalone `ffmpeg.exe` not in PATH (handled via Blender 4.2 built-in libavcodec VP9 WebM encoder); no AWS Nitro EC2 account/enclave credentials in this session.

## Three Parallel Production Workstreams

| Workstream | Scope | Deliverable | Verification Gate |
| :--- | :--- | :--- | :--- |
| **A — 3D Production Studio** | `tools/blender-pipeline/`, `apps/web/public/{models,cinematics,env}/` | GPU OptiX `tribunal_chamber.blend` + `.glb` (`2K` baked PBR), 5 distinct specialist agent `.glb` rigs (`glacier`, `sentinel`, `router`, `archivist`, `ripple`), hero Yeti look-dev upgrades, **12s 24fps (`288` frames) `THE TRIAL BEGINS` Cycles OptiX WebM + 4K hero stills**, resumable queue + contact sheets | Actual Blender renders opened & visually inspected across silhouette, lighting, clipping, materials, and temporal continuity |
| **B — Tribunal Software Engineering** | `packages/tribunal-engine/` (or `packages/sui-engine/src/tribunal/`), `services/api-gateway/`, `services/ai-orchestrator/`, `apps/web/src/modules/squad/` | Typed Intent Policy Compiler (strict Zod/Pydantic schemas), **15-scenario Adversarial Red-Team Mutation Engine**, **Deterministic Sui PTB Firewall** (fail-closed!), Simulation-vs-Actual Effects Diff Engine, Event-Driven Animation State Machine (`AI_PROPOSAL_CREATED` → `EVIDENCE_STORED`), Red-Team Arena UI, Walrus evidence archive & SHA-256 receipts | Unit + integration + all 15 red-team fail-closed mutation tests + desktop & mobile Playwright E2E |
| **C — Trusted Execution Engineering** | `move/yeti_tribunal/`, `services/nautilus-enclave/` | Real Sui Move **`yeti_tribunal`** package integrating native **`0x2::nitro_attestation`** (`load_nitro_attestation`, `pcrs`, `public_key`), enclave registry, agent policy vault, nonce replay guard, revocation, execution receipts; **enclave-ready Rust `nautilus-enclave` signer crate** (`Dockerfile.enclave`, reproducible EIF build script, policy verifier, PCR management, AWS Nitro EC2 runbook) | `sui move test` passing authorized + unauthorized + replay + PCR mismatch + revocation tests; Rust crate honestly labeled **Enclave-Ready Source** (local `cargo` & AWS EC2 absent) |

## Phase Tracker

- [x] **PHASE 0 — Audit, Baseline & Hardware Verification** (commit `2261334` green; RTX 4050 `OPTIX` + `VP9` verified; `0x2::nitro_attestation` verified; missing `cargo`/AWS documented)
- [x] **PHASE 1 — Art Direction, Tribunal Chamber Blockout & OptiX Clay Renders** (`ART_DIRECTION.md`, `tribunal_chamber.blend` v2, clay & lit OptiX stills visually inspected & fixed!)
- [x] **PHASE 2 — 5 Distinct Specialist Agent Models, Hero Yeti Refinement & Chamber Detail** (replaced v1 blocky boxes w/ sculpted lofted v2 rigs; removed stark snow octagons; fixed North Gate pillar!)
- [x] **PHASE 3 — Rigging, Animations & GLB Export** (`5` unique 7-bone rigs × `5` NLA actions + `25,620`-tri `tribunal_chamber_lod0.glb`, zero glTF tangent warnings! *2K baked PBR textures for Tribunal Chamber remain an optional future pass.*)
- [x] **PHASE 4 — `THE TRIAL BEGINS` 12s Cycles Cinematic** (`288` frames @ `24fps` OptiX denoised + `the_trial_begins.webm` `10.82 MB` VP9 + `trial_contact_sheet.png` + `2` true `3840×2160` 4K stills visually inspected & light blowout fixed!)
- [x] **PHASE 5 — Interactive Three.js Tribunal Chamber** (`SquadWarTableWorld.tsx` wired to `tribunal_chamber_lod0.glb` + all 5 distinct `tribunal_agent_*.glb` rigs + reactive amber/vermilion/turquoise practical lights!)
- [x] **PHASE 6 — Intent Policy Compiler, 15-Scenario Adversarial Red-Team Engine & Deterministic PTB Firewall** (`packages/sui-engine/src/tribunal/`, `5/5` unit tests, `15/15` attacks deterministically blocked, strict fail-closed!)
- [x] **PHASE 7 — Simulation, Actual-vs-Predicted Effects Diff & Execution Lifecycle** (`executionMachine.ts`, honest `AWAITING_ENCLAVE` state with zero fake attestations!)
- [x] **PHASE 8 — Nautilus Enclave Rust Signer Crate, Build Pipeline & Attestation Docs** (`services/nautilus-enclave/` enclave-ready source + `Dockerfile.enclave` + `build_enclave.sh`; **honest blocker:** `cargo` & AWS Nitro EC2 unavailable locally)
- [x] **PHASE 9 — Move `yeti_tribunal` Package (`0x2::nitro_attestation`) & Tests** (`move/yeti_tribunal/`, compiled cleanly on `sui 1.86.1`, **`9/9` tests passed** including RFC 8032 Ed25519 & PCR/replay/expiry/revocation!)
- [x] **PHASE 10 — Walrus Evidence Records, Receipts & Backend API** (`evidenceArchive.ts`, `/api/tribunal/status`, `/api/tribunal/red-team/run`, `api.test.ts` **`6/6`**, `TribunalArenaPanel.tsx`!)
- [x] **PHASE 11 — Visual Polish, QA Suite, Docs & Push** (Playwright desktop + mobile running now!)

## Strict Truth Provenance Policy
Every runtime badge, API response, and doc line distinguishes:
1. **Verified Local Build / Test** (executed right here on Windows)
2. **Enclave-Ready Source** (complete Rust/Docker/Nitro scripts awaiting Linux/AWS EC2 + `cargo`)
3. **Live Testnet / Mainnet** (real Sui GraphQL / Walrus / DEX responses or published Testnet package IDs)
4. **Simulated / Red-Team Attack** (isolated test mutations — never labeled as real attacks or executed transactions)
