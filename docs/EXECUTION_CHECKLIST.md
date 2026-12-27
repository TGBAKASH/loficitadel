# GLACIER — Master Plan Execution Checklist (Persistent Multi-Session State)

> **Baseline Commit:** `b67ddf1`
> **Decisions Locked:**
> 1. `LICENSE`: **Apache-2.0**
> 2. Move Mainnet Scope: **1 lean auditable `move/glacier_guard` package**; legacy hackathon extras moved to `move/experimental/`
> 3. Funding Lead Order: **Hydropower Accelerator (DeFAI Pre-Sign Firewall) + Sui \$10M Security Fund (HackenProof) + Milestone RFP Packet**
> 4. **DEFERRED BY USER (REMIND USER LATER):**
>    - [ ] `npx wrangler login` (or set `CLOUDFLARE_API_TOKEN`) and deploy latest `main` to `https://loficitadel.tgbakash64.workers.dev`
>    - [ ] Execute 2 tiny (`~1–2 SUI` working capital) Mainnet proof transactions and record digests in `packages/sui-engine/src/proofs/mainnetProofRegistry.ts`:
>      - 1 real Mainnet **Storage-Rebate Rent Reclaim** tx digest
>      - 1 real Mainnet **`~1 SUI -> LOFI -> SUI` Round-Trip Swap** tx digest
>    - [ ] (Optional, when ready for Mainnet contract launch) Publish `move/glacier_guard` via 2-of-3 hardware multisig runbook (`docs/MAINNET_MULTISIG_RUNBOOK.md`)
> 5. Execute **Phase 0 -> Phase 8** sequentially with atomic verified commits.

---

## Phase 0 — Repo Trust Files, Real Move CI, Pinned Actions & Build Metadata
- [x] `P0.1` Add `LICENSE` (Apache-2.0), `SECURITY.md`, `CONTRIBUTING.md`, and this checklist
- [x] `P0.2` Pin all 9 `move/*/Move.toml` to `edition = "2024"` and `rev = "a303423c935923b65499483aaf0a6c53b376cf37"`, normalize `Move.lock` POSIX slashes, verify `sui move test` passes locally (9/9 packages, 50/50 tests PASS)
- [x] `P0.3` Pin all GH Actions in `.github/workflows/ci.yml` to 40-char SHAs & enforce real SHA-256 verified Sui CLI Move tests (remove skip loophole)
- [x] `P0.4` Add `.github/workflows/codeql.yml` (pinned SHA v4) & `.github/dependabot.yml`
- [x] `P0.5` Add non-sensitive `buildVersion` to `/api/edge/health` in `apps/web/worker/index.ts`
- [ ] `P0.6` **DEFERRED (Decision 4):** `wrangler login` & live deploy to `loficitadel.tgbakash64.workers.dev`

## Phase 1 — Trusted Official-Org Audit Tooling & Baseline Report
- [x] `P1.1` Install `@axe-core/playwright`, `axe-core`, `knip`, `fast-check` (0 vulnerabilities)
- [x] `P1.2` Add `knip.json`, `.semgrep/glacier-invariants.yml`, `.semgrep/glacier-move.yml` (no untrusted third-party scripts)
- [x] `P1.3` Add `tests/e2e/glacier-a11y-audit.spec.ts` (`AxeBuilder` WCAG 2.1 AA across core routes)
- [x] `P1.4` Add `scripts/run-security-audit.mjs` orchestrator (local-only / `--metrics=off` / `--offline-scan`)
- [~] `P1.5` Run baseline scans + manual Trail-of-Bits-style logic review (`audit-context-building`, `sharp-edges`, `entry-point-analyzer`) → write `docs/SECURITY_AND_LOGIC_AUDIT_BASELINE.md`

## Phase 2 — All 8 Judge-Proof Data, Forensics & Accuracy Upgrades
- [ ] `P2.1` Purge remaining synthetic PRNG `$3.42` orderbook & route helpers from `bookClient.ts`, `useCitadelStore.ts`, `squadPlanner.ts`
- [ ] `P2.2` Add Worker edge-cached GeckoTerminal routes (`/api/edge/market/gecko-screener`, `/api/edge/market/gecko-inflow`) + wire `liveDataClient.ts`
- [ ] `P2.3` Build server-side live URL intelligence (RDAP domain age + CT cert metadata + `MystenLabs/wallet_blocklist` + Compromised-Frontend Guard UI)
- [ ] `P2.4` Merge `/api/edge/intel/coin-holders` into `holderAndLpForensics.ts`, add loud `PARTIAL SAMPLE` coverage badge & `Export Proof CSV` in `HolderBubbleClusterCanvas.tsx`
- [ ] `P2.5` Add Validator Unsigned PTB Dry-Run layer to Exit Liquidity Test alongside router quotes (`deepCoinSecurity.ts`)
- [ ] `P2.6` Upgrade DeepBook margin liquidation risk (`deepbookIndexerV2.ts`, `LiquidationIntelPanel.tsx`): per-pool `R_liq` config loader, `±85%` tail-exposure counter + toggle, rolling snapshot history support
- [ ] `P2.7` Add `"System Provenance & Trust Status"` Live vs Simulated matrix to `OpsConsoleModule.tsx` & `README.md`

## Phase 3 — Anti-Reverse-Engineering Migration (`packages/edge-intel` & Zero-Leak Gate)
- [ ] `P3.1` Create private server-only workspace `packages/edge-intel` (`urlAuditServer.ts`, `forensicsScoringServer.ts`, `blocklistSync.ts`)
- [ ] `P3.2` Refactor `urlSafetyScanner.ts` to thin public types + Worker API client (strip `grade: 'A+'..'F'` & raw `scoreDelta` from browser)
- [ ] `P3.3` Slim `apps/web/src/workers/forensics.worker.ts` (remove root `@lofi-citadel/sui-engine` barrel pull)
- [ ] `P3.4` Wire `/api/edge/intel/url-audit` (`20 req/60s/IP`) and `/api/edge/intel/forensics-score` in `apps/web/worker/index.ts`
- [ ] `P3.5` Add ESLint `no-restricted-imports` rule blocking `@lofi-citadel/edge-intel` in `apps/web/src/**`
- [ ] `P3.6` Add `scripts/verify-zero-rule-leak.mjs` and wire into `package.json` + `.github/workflows/ci.yml`

## Phase 4 — Property-Based Fuzzing (`fast-check`) & Historical Sui Exploit Replay
- [ ] `P4.1` `tests/property/ptbFirewall.property.test.ts` (10,000-run invariants)
- [ ] `P4.2` `tests/property/liquidationMath.property.test.ts` (10,000-run algebraic inversion & safety)
- [ ] `P4.3` `tests/property/incineratorSafety.property.test.ts` (10,000-run cap/LP/non-zero safety lock)
- [ ] `P4.4` `packages/sui-engine/src/tribunal/historicalExploitCorpus.ts` + `tests/forensics/historicalExploitReplay.test.ts`
- [ ] `P4.5` Update `TribunalArenaPanel.tsx` honest naming (`15 Agent-PTB Firewall Invariant Suites` + Fuzzing + Historical Replay scorecard)

## Phase 5 — Move Consolidation (`move/glacier_guard`), Formal Specs & Multisig Runbook
- [ ] `P5.1` Create lean auditable `move/glacier_guard` (Policy Vault + Verifiable Audit Receipt Registry + `AdminCap` + `version: u64` + `migrate()` + `Table` + `u128` checked math + structured events)
- [ ] `P5.2` Move non-Mainnet hackathon extras into `move/experimental/` (preserve & verify tests still pass)
- [ ] `P5.3` Add formal invariant spec module / `sui-prover` & `sui-fuzzer` harness configs + `>= 90%` test coverage verification on `glacier_guard`
- [ ] `P5.4` Add `move/scripts/mainnet_multisig_publish.sh` & `docs/MAINNET_MULTISIG_RUNBOOK.md` (2-of-3 hardware multisig `UpgradeCap`)

## Phase 6 — Mainnet Proof Registry, Public Wallet/Agent SDK & Privacy-Safe Metrics
- [ ] `P6.1` Create `packages/sui-engine/src/proofs/mainnetProofRegistry.ts` (`Pending Mainnet Execution` slots — zero fake hashes) & wire into `IncineratorPanel.tsx` / `UniversalCheckBar.tsx`
- [ ] `P6.2` Add public composable `/api/edge/v1/{coin-xray,url-audit,ptb-dryrun}` + privacy-safe aggregate counter `/api/edge/metrics/summary` in `apps/web/worker/index.ts`
- [ ] `P6.3` Update `SdkHubModule.tsx` with copy-paste 10-line wallet/DeFAI agent integration snippets
- [ ] `P6.4` **DEFERRED (Decision 4):** User executes 1 rent reclaim + 1 `~1 SUI` round-trip swap on Mainnet and records digests

## Phase 7 — Full Verification, Accessibility, Leak Gate & Ground-Truth Parity
- [ ] `P7.1` Run `typecheck`, `lint`, `build`, `verify:zero-rule-leak`, `verify:shaders`, `vitest run`, `sui move test --coverage`
- [ ] `P7.2` Run `scripts/run-security-audit.mjs` (secrets, regression guard, `knip`, `npm audit`)
- [ ] `P7.3` Run Playwright E2E + `axe-core` WCAG audit
- [ ] `P7.4` Run live read-only `tools/provider-audit/verify-live-ground-truth.mjs` → `docs/evidence/ground_truth_report.json`

## Phase 8 — Sui Funding / Grant Dossier, HackenProof Scope & Judge PDF v2
- [ ] `P8.1` Write `docs/grants/SUI_GRANT_AND_HYDROPOWER_PROPOSAL.md` (Hydropower DeFAI wedge, competitor matrix vs Sui Sentinel, 4 milestones, line-item budget, KYC/KYB checklist)
- [ ] `P8.2` Write `docs/grants/HACKENPROOF_SECURITY_FUND_SCOPE.md` (frozen commit, exact `glacier_guard` SLOC, threat model, invariants, coverage)
- [ ] `P8.3` Build & visually verify `docs/GLACIER_Judge_QA_and_Mainnet_Readiness_v2.pdf`
