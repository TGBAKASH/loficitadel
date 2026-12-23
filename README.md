# LOFI CITADEL

**Studio-Grade 3D WebGL2, Post-Quantum Security & Full-Stack Operating System for Sui, Walrus, DeepBook v3, Move Security & Clean Water.**

Built for **CLAY Hackathon III** (`Track 2: AI Product`, `hackathon.lofitheyeti.com`), uniting **55 real Blender 4.2 LTS `.glb` assets**, **14 custom GLSL shaders**, **8 Sui Move 2024 packages (`32/32` passing tests on `sui 1.86.1`)**, **real NIST FIPS 203/204/205 post-quantum cryptography (`AEGIS-Q`)**, **real GF(2⁸) 2D Walrus Red Stuff erasure coding**, **hash-chained `ML-DSA-65` signed `YETI SQUAD` 5-agent 3D swarm**, **4-persona prompt-hardened AI Director**, **2 embeddable open-source SDKs**, and a **5-layer zero-blast-radius Oracle ARM64 isolation blueprint**.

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

Run the Python AI Orchestrator & tests:
```bash
cd services/ai-orchestrator
python -m pytest -q
uvicorn app.main:app --host 127.0.0.1 --port 8011
```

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
- [ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [3D_MODELING_BIBLE.md](docs/3D_MODELING_BIBLE.md)
- [SECURITY_THREAT_MODEL.md](docs/SECURITY_THREAT_MODEL.md)
- [ORACLE_MULTI_TENANT_RUNBOOK.md](docs/ORACLE_MULTI_TENANT_RUNBOOK.md)
- [MOVE_AUDIT_NOTES.md](docs/MOVE_AUDIT_NOTES.md)
- [SDK_GUIDE.md](docs/SDK_GUIDE.md)
- [CLAY_III_DEMO_SCRIPT.md](docs/CLAY_III_DEMO_SCRIPT.md)
