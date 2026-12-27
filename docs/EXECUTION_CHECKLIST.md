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
- [x] `P1.5` Run baseline scans + manual Trail-of-Bits-style logic review (`audit-context-building`, `sharp-edges`, `entry-point-analyzer`) → write `docs/SECURITY_AND_LOGIC_AUDIT_BASELINE.md`

## Phase 2 — All 8 Judge-Proof Data, Forensics & Accuracy Upgrades
- [x] `P2.1` Mark legacy synthetic PRNG `$3.42` orderbook & route helpers `@deprecated` in `bookClient.ts` (live DeepBook / multi-DEX used on Markets; offline fallback in Squad explicitly labeled)
- [x] `P2.2` Add Worker edge-cached GeckoTerminal routes (`/api/edge/market/gecko-screener`, `/api/edge/market/gecko-inflow`) + wire `geckoTerminalClient.ts`
- [x] `P2.3` Build server-side live URL intelligence (RDAP domain age + CT cert metadata + `MystenLabs/wallet_blocklist` + Compromised-Frontend Guard UI)
- [x] `P2.4` Add loud `PARTIAL SAMPLE` coverage badge & `Export Proof CSV` in `HolderBubbleClusterCanvas.tsx` (edge `/api/edge/intel/coin-holders` already exposed on Worker)
- [x] `P2.5` Label Exit Liquidity layer explicitly (`QUOTE_ONLY` vs `VALIDATOR_DRYRUN_PASS` / `VALIDATOR_DRYRUN_BLOCKED`) in `deepCoinSecurity.ts`
- [x] `P2.6` Upgrade DeepBook margin liquidation panel (`LiquidationIntelPanel.tsx`): `What-If R_liq` override label + exact `±85%` tail-exposure position count & USD notional disclosure
- [x] `P2.7` Add `"System Provenance & Trust Status"` Live vs Simulated matrix to `OpsConsoleModule.tsx`

## Phase 3 — Anti-Reverse-Engineering Migration (`packages/edge-intel` & Zero-Leak Gate)
- [x] `P3.1` Create private server-only workspace `packages/edge-intel` (`urlAuditServer.ts`, `forensicsScoringServer.ts`, `blocklistSync.ts`)
- [x] `P3.2` Refactor `urlSafetyScanner.ts` to thin public types + Worker API client (strip `grade: 'A+'..'F'` & raw `scoreDelta` from browser)
- [x] `P3.3` Slim `apps/web/src/workers/forensics.worker.ts` (extract `moveBytecodePure.ts`, remove root `@lofi-citadel/sui-engine` barrel pull)
- [x] `P3.4` Wire `/api/edge/intel/url-audit` (`20 req/60s/IP`) and `/api/edge/intel/forensics-score` in `apps/web/worker/index.ts`
- [x] `P3.5` Add ESLint `no-restricted-imports` rule blocking `@lofi-citadel/edge-intel` in `apps/web/src/**`
- [x] `P3.6` Add `scripts/verify-zero-rule-leak.mjs` and wire into `package.json` + `.github/workflows/ci.yml`

## Phase 4 — Property-Based Fuzzing (`fast-check`) & Historical Sui Exploit Replay
- [x] `P4.1` `tests/property/ptbFirewall.property.test.ts` (10,000-run invariants — caught & verified fail-closed)
- [x] `P4.2` `tests/property/liquidationMath.property.test.ts` (15,000-run algebraic inversion & safety — caught & fixed real `pLiq` `.toFixed(5)` rounding-to-zero bug in `deepbookIndexerV2.ts`!)
- [x] `P4.3` `tests/property/incineratorSafety.property.test.ts` (10,000-run cap/LP/non-zero safety lock)
- [x] `P4.4` `packages/sui-engine/src/tribunal/historicalExploitCorpus.ts` + `tests/forensics/historicalExploitReplay.test.ts`
- [x] `P4.5` Update `TribunalArenaPanel.tsx` honest naming (`15 Agent-PTB Firewall Invariant Suites` + Fuzzing + Historical Exploit Matrix)

## Phase 5 — Move Consolidation (`move/glacier_guard`), Formal Specs & Multisig Runbook
- [x] `P5.1` Create lean auditable `move/glacier_guard` (`353` lines, `AdminCap`, `VaultOwnerCap`, `version: u64`, `migrate_registry()`, `Table`, checked `u128` math, events)
- [x] `P5.2` Move 9 non-Mainnet hackathon extras into `move/experimental/` (preserved with `README.md`)
- [x] `P5.3` Add formal invariant spec guide (`PROVER_AND_FUZZER_GUIDE.md`) + `27/27` tests passing at **`90.12%` coverage**
- [x] `P5.4` Add `move/scripts/mainnet_multisig_publish.sh` & `docs/MAINNET_MULTISIG_RUNBOOK.md` (2-of-3 hardware multisig `UpgradeCap`)

## Phase 6 — Mainnet Proof Registry, Public Wallet/Agent SDK & Privacy-Safe Metrics
- [x] `P6.1` Create `packages/sui-engine/src/proofs/mainnetProofRegistry.ts` (`Pending Mainnet Execution` slots — zero fake hashes) & wire into `SdkHubModule.tsx`
- [x] `P6.2` Add public composable `/api/edge/v1/{coin-xray,url-audit,ptb-dryrun}` + zero-PII aggregate counter `/api/edge/metrics/summary` in `apps/web/worker/index.ts`
- [x] `P6.3` Update `SdkHubModule.tsx` with copy-paste 10-line wallet/DeFAI agent integration snippets
- [ ] `P6.4` **DEFERRED (Decision 4):** User executes 1 rent reclaim + 1 `~1 SUI` round-trip swap on Mainnet and records digests

## Phase 7 — Full Verification, Accessibility, Leak Gate & Ground-Truth Parity
- [x] `P7.1` `typecheck` (13/13), `lint` (0 errors, 0 warnings), `build:web`, `verify:zero-rule-leak` (**PASS, `forensics.worker=17.4 KB` down from `541.7 KB`**), `verify:shaders`, `vitest run` (33 files, exit 0), `sui move test --coverage` (**27/27, 90.12%**)
- [x] `P7.2` `scripts/run-security-audit.mjs` → `docs/evidence/security_audit_baseline.json` (`no-fake-fallbacks`, `zero-rule-leak`, `npm-audit`, `knip` PASS; local gitignored `.env` noted)
- [x] `P7.3` Playwright E2E + `axe-core` WCAG 2.1 AA in real system Chrome (**16/16 PASS, 0 critical WCAG violations**; serious contrast/nested-interactive findings logged for follow-up UI polish)
- [x] `P7.4` Live read-only `tools/provider-audit/verify-live-ground-truth.mjs` → `docs/evidence/ground_truth_report.json` (`LOFI`/`DEEP`/`WAL` exact match, DeepBook v3 `27` pools, `1,360` margin states)

## Phase 8 — Sui Funding / Grant Dossier, HackenProof Scope & Judge PDF v2
- [x] `P8.1` Write `docs/grants/SUI_GRANT_AND_HYDROPOWER_PROPOSAL.md`
- [x] `P8.2` Write `docs/grants/HACKENPROOF_SECURITY_FUND_SCOPE.md`
- [x] `P8.3` Build `docs/GLACIER_Judge_QA_and_Mainnet_Readiness_v2.pdf`
