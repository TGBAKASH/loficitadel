# GLACIER — Master Plan Execution Checklist (Persistent Multi-Session State)

> **Baseline Commit:** `b67ddf1`
> **Decisions Locked:**
> 1. `LICENSE`: **Apache-2.0**
> 2. Move Mainnet Scope: **1 lean auditable `move/glacier_guard` package (`74/74` Move tests passing, `DEFERRED_AUDIT_MULTISIG`)**; 9 legacy hackathon extras quarantined under `move/experimental/` (`50/50` tests passing, `QUARANTINED_PROTOTYPE`)
> 3. Funding Lead Order: **Hydropower Accelerator (DeFAI Pre-Sign Firewall) + Sui \$10M Security Fund (HackenProof) + Milestone RFP Packet**
> 4. **Status of Prior Deferred Items (`2026-12-31`):**
>    - [x] Live Worker deployed at `https://loficitadel.tgbakash64.workers.dev` (Track A live)
>    - [x] Two real Mainnet proof transactions executed and stamped in `packages/sui-engine/src/proofs/mainnetProofRegistry.ts`:
>      - **Rent Reclaim (`0%` fee):** `BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM` (`+887,901 MIST` net reclaimed)
>      - **Swap Output Parity:** `7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe` (`99.7779%` swap output / `99.6588%` all-in after gas)
>    - [x] Worker `GLACIER_KV` + `*/15 * * * *` Cron binding live on Cloudflare Worker
>    - [ ] Post-audit 2-of-3 hardware multisig publish of `move/glacier_guard` v2 (`docs/MAINNET_MULTISIG_RUNBOOK.md` — `DEFERRED_AUDIT_MULTISIG`)
>    - [ ] Grant / accelerator submissions requiring KYC/KYB (`docs/grants/`)
> 5. Execute **Phase 0 -> Phase 8** sequentially with atomic verified commits.

---

## Phase 0 — Repo Trust Files, Real Move CI, Pinned Actions & Build Metadata
- [x] `P0.1` Add `LICENSE` (Apache-2.0), `SECURITY.md`, `CONTRIBUTING.md`, and this checklist
- [x] `P0.2` Pin all 9 `move/*/Move.toml` to `edition = "2024"` and `rev = "a303423c935923b65499483aaf0a6c53b376cf37"`, normalize `Move.lock` POSIX slashes, verify `sui move test` passes locally (9/9 packages, 50/50 tests PASS)
- [x] `P0.3` Pin all GH Actions in `.github/workflows/ci.yml` to 40-char SHAs & enforce real SHA-256 verified Sui CLI Move tests (remove skip loophole)
- [x] `P0.4` Add `.github/workflows/codeql.yml` (pinned SHA v4) & `.github/dependabot.yml`
- [x] `P0.5` Add non-sensitive `buildVersion` to `/api/edge/health` in `apps/web/worker/index.ts`
- [x] `P0.6` Live deploy completed via Cloudflare Workers Builds (`https://loficitadel.tgbakash64.workers.dev`, serving `buildVersion=2fab947`)

## Phase 1 — Trusted Official-Org Audit Tooling & Baseline Report
- [x] `P1.1` Install `@axe-core/playwright`, `axe-core`, `knip`, `fast-check` (0 vulnerabilities)
- [x] `P1.2` Add `knip.json`, `.semgrep/glacier-invariants.yml`, `.semgrep/glacier-move.yml` (no untrusted third-party scripts)
- [x] `P1.3` Add `tests/e2e/glacier-a11y-audit.spec.ts` (`AxeBuilder` WCAG 2.1 AA across core routes)
- [x] `P1.4` Add `scripts/run-security-audit.mjs` orchestrator (local-only / `--metrics=off` / `--offline-scan`)
- [x] `P1.5` Run baseline scans + manual Trail-of-Bits-style logic review (`audit-context-building`, `sharp-edges`, `entry-point-analyzer`) → write `docs/SECURITY_AND_LOGIC_AUDIT_BASELINE.md`

## Phase 2 — All 8 Judge-Proof Data, Forensics & Accuracy Upgrades (Deepened)
- [x] `P2.1` Purged synthetic PRNG `$3.42` orderbook & route helpers from runtime (`useCitadelStore.ts` uses `createEmptyBookSnapshot` + live observed replay frames; `squadPlanner.ts` emits explicit offline notice with zero fake quotes/bps)
- [x] `P2.2` Worker edge-cached, coalesced + stale-on-429 GeckoTerminal routes (`/api/edge/market/gecko-screener`, `/api/edge/market/gecko-inflow`) wired for BOTH screener AND trade tape/inflow in `geckoTerminalClient.ts` (stops browser direct calls when Worker returns `429`)
- [x] `P2.3` Server-side live URL intelligence (`urlAuditServer.ts` with SSRF-hardened manual HTTPS RDAP redirect validation + CT cert metadata + `MystenLabs/wallet_blocklist` + Compromised-Frontend Guard UI)
- [x] `P2.4` Unified `holderAndLpForensics.ts` merges `/api/edge/intel/coin-holders` top-50 indexed balances WITH direct Sui GraphQL `proofTxDigest` deployer links & SuiNS (`dataSource` badge + loud `PARTIAL SAMPLE` badge + `Export Proof CSV` in `HolderBubbleClusterCanvas.tsx`; duplicate hardcoded-false block removed from `UniversalCheckBar.tsx`)
- [x] `P2.5` Live Exit Liquidity layer (`executionLayer` + `executionLayerNote`) + real 0-gas `Validator Dry-Run` button in `UniversalCheckBar.tsx` calling `compileAndSimulateSwapPtb` (`VALIDATOR_DRYRUN_PASS` / `VALIDATOR_DRYRUN_BLOCKED` / `QUOTE_ONLY`)
- [x] `P2.6` Upgraded DeepBook margin liquidation panel (`deepbookIndexerV2.ts` + `LiquidationIntelPanel.tsx`): parses real per-position Pyth oracle prices (`base_pyth_price` / `quote_pyth_price`), `What-If R_liq` override label, `Show Full Range` toggle, exact `±85%` tail-exposure disclosure, plus Worker `scheduled()` 15m Cron + `/api/edge/intel/oi-history` KV ring buffer
- [x] `P2.7` `"System Provenance & Trust Status"` matrix in `OpsConsoleModule.tsx` with exact `yeti_tribunal` vs `glacier_guard` status + live zero-PII `/api/edge/metrics/summary` display

## Phase 3 — Anti-Reverse-Engineering Migration (`packages/edge-intel` + Zero-Leak Gate)
- [x] `P3.1` Private server-only workspace `packages/edge-intel` (`urlAuditServer.ts`, `forensicsScoringServer.ts`, `blocklistSync.ts`)
- [x] `P3.2` `urlSafetyScanner.ts` refactored to thin public types + Worker API client (zero `grade: 'A+'..'F'` / `scoreDelta` in browser)
- [x] `P3.3` Slim `apps/web/src/workers/forensics.worker.ts` (`moveBytecodePure.ts`, `forensics.worker` shrunk from `541.7 KB` -> `17.4 KB`)
- [x] `P3.4` `/api/edge/intel/url-audit` (`20 req/60s/IP`) and `POST /api/edge/intel/forensics-score` wired live into `UniversalCheckBar.tsx` via `classifyForensicsViaEdge()`
- [x] `P3.5` ESLint `no-restricted-imports` rule blocking `@lofi-citadel/edge-intel` in `apps/web/src/**`
- [x] `P3.6` `scripts/verify-zero-rule-leak.mjs` hardened to scan `.wasm` files & `evaluateUrlRulesServer` in `package.json` + `.github/workflows/ci.yml`

## Phase 4 — Property-Based Fuzzing (`fast-check`) & Historical Sui Exploit Replay
- [x] `P4.1` `tests/property/ptbFirewall.property.test.ts` (10,000-run invariants — verified fail-closed)
- [x] `P4.2` `tests/property/liquidationMath.property.test.ts` (15,000-run algebraic inversion & safety — caught & fixed real `pLiq` `.toFixed(5)` rounding-to-zero bug)
- [x] `P4.3` `tests/property/incineratorSafety.property.test.ts` (10,000-run cap/LP/non-zero safety lock)
- [x] `P4.4` `packages/sui-engine/src/tribunal/historicalExploitCorpus.ts` + `tests/forensics/historicalExploitReplay.test.ts` (all 6/6 historical archetypes actually replayed through real GLACIER code)
- [x] `P4.5` `TribunalArenaPanel.tsx` honest naming (`15 Agent-PTB Firewall Invariant Suites` + Fuzzing + Historical Exploit Matrix)

## Phase 5 — Move Consolidation (`move/glacier_guard`), Formal Specs & Multisig Runbook
- [x] `P5.1` Lean auditable `move/glacier_guard` (`353` lines, `AdminCap`, `VaultOwnerCap`, `version: u64`, `migrate_registry()`, `Table`, checked `u128` math, events; untracked stray `.coverage_map.mvcov` & added `*.mvcov` to `.gitignore`)
- [x] `P5.2` Moved 9 non-Mainnet hackathon extras into `move/experimental/` (preserved with `README.md`)
- [x] `P5.3` Formal invariant spec guide (`PROVER_AND_FUZZER_GUIDE.md`) + `74/74` `move/glacier_guard` tests passing (`DEFERRED_AUDIT_MULTISIG`; external audit + 2-of-3 multisig still required before Mainnet publish)
- [x] `P5.4` `move/scripts/mainnet_multisig_publish.sh` & `docs/MAINNET_MULTISIG_RUNBOOK.md` (2-of-3 hardware multisig `UpgradeCap` + optional `GLACIER_KV` / 15m Cron setup)

## Phase 6 — Mainnet Proof Registry, Public Wallet/Agent SDK & Privacy-Safe Metrics
- [x] `P6.1` `packages/sui-engine/src/proofs/mainnetProofRegistry.ts` (`Pending Mainnet Execution` slots — zero fake hashes) wired into `SdkHubModule.tsx`
- [x] `P6.2` Keyless public composable `/api/edge/v1/coin-xray` (Sui Mainnet GraphQL direct), `/api/edge/v1/url-audit`, `POST /api/edge/v1/ptb-dryrun` (parsed gas, balance deltas & cap risk flags), `/api/edge/intel/oi-history`, and KV-capable zero-PII `/api/edge/metrics/summary` — verified by `tests/unit/edgeHardeningDeep.test.ts`
- [x] `P6.3` `SdkHubModule.tsx` copy-paste 10-line wallet/DeFAI agent integration snippets
- [x] `P6.4` Real Mainnet receipts stamped in `packages/sui-engine/src/proofs/mainnetProofRegistry.ts` (`rent_reclaim`: `BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`, `round_trip_swap`: `7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`; `glacier_guard_publish` stays `DEFERRED_AUDIT_MULTISIG`)

## Phase 7 — Full Verification, Accessibility, Leak Gate & Ground-Truth Parity
- [x] `P7.1` Full workspace rebuild, `typecheck`, `lint`, `verify:zero-rule-leak`, `verify:shaders`, `vitest run` (incl. `edgeHardeningDeep.test.ts` & 6/6 exploit replays), `sui move test --coverage`
- [x] `P7.2` `scripts/run-security-audit.mjs` → `docs/evidence/security_audit_baseline.json` (`no-fake-fallbacks`, `zero-rule-leak`, `npm-audit`, `knip` PASS; local gitignored `.env` noted)
- [x] `P7.3` Playwright E2E + `axe-core` WCAG 2.1 AA in real system Chrome (**16/16 PASS, 0 critical WCAG violations**; serious contrast/nested-interactive findings logged for follow-up UI polish)
- [x] `P7.4` Live read-only `tools/provider-audit/verify-live-ground-truth.mjs` → `docs/evidence/ground_truth_report.json` (`LOFI`/`DEEP`/`WAL` exact match, DeepBook v3 `27` pools, `1,360` margin states)

## Phase 8 — Sui Funding / Grant Dossier, HackenProof Scope & Judge PDF v2
- [x] `P8.1` `docs/grants/SUI_GRANT_AND_HYDROPOWER_PROPOSAL.md`
- [x] `P8.2` `docs/grants/HACKENPROOF_SECURITY_FUND_SCOPE.md`
- [x] `P8.3` `docs/GLACIER_Judge_QA_and_Mainnet_Readiness_v2.pdf` (regenerated post-deepening with Page 3 wrap fixed)

---

## Closure Phases (`C1 -> C7` — Completing Every Remaining Gap)
- [x] `C1` Generated & POSIX-normalized `move/glacier_guard/Move.lock`; migrated `glacier_guard_tests.move` to `clock::borrow()` + `set_clock_timestamp()` (initially `27/27`, expanded to **`74/74` PASS**); fixed all `knip` deps (`gsap`/`idb-keyval`/unused workspace refs removed, `@noble/hashes` declared explicitly)
- [x] `C2` Added `.github/workflows/security-scanners.yml` (SHA-256 verified `gitleaks v8.30.1`, `osv-scanner v2.8.1`, `trivy v0.77.0 --offline-scan`, `semgrep --metrics=off`, blocking `knip --files --dependencies`, `verify-ci-workflows.mjs`) + `.github/workflows/scorecard.yml` (SHA-pinned `ossf/scorecard-action@4eaacf05...` v2.4.3)
- [x] `C3` Added `.github/workflows/dast.yml` (local `wrangler dev` + `run-dast-contract-suite.mjs` + official OWASP ZAP baseline `-config telemetry.enabled=false` + `verify-webcrack-clean.mjs` `webcrack@2.16.0` + local filesystem-only `lighthouserc.json`)
- [x] `C4` Added `.github/workflows/move-formal.yml` (coverage + `sui move disassemble` surface artifact), `move/glacier_guard/sui-fuzzer.config.json`, and updated `PROVER_AND_FUZZER_GUIDE.md` with verified upstream SHAs
- [x] `C5` Created & ran live `tools/provider-audit/verify-dex-quote-parity.mjs` (`docs/evidence/dex_quote_parity.json` — **0 bps delta** across `SUI/USDC`, `SUI/LOFI`, `SUI/DEEP`, `SUI/WAL`!); wired live on-chain DeepBook v3 `MarginRegistry` `getLiquidationRiskRatio()` into `deepbookIndexerV2.ts` + `LiquidationIntelPanel.tsx`; added `tests/integration/urlAuditServer.test.ts` & Worker coalescing/stale-on-429 tests in `tests/unit/edgeHardeningDeep.test.ts`
- [x] `C6` Added `services/alert-webhooks/src/upgradeWatchConfig.ts`, optional PII-scrubbing `apps/web/src/lib/sentryInit.ts`, `tests/unit/closureC6Helpers.test.ts`, and `docs/LOCAL_SECURITY_TOOLKIT_SETUP.md`
- [x] `C7` **Track A Live + Rounds 2–3 Hardening (`2026-12-31`):** Worker live (`https://loficitadel.tgbakash64.workers.dev`, `GLACIER_KV` + `*/15 * * * *` Cron bound), 2 Mainnet proof txs stamped (`BJSpWr6BwNXTBdd8LiqwCTA6AeTkK9C8f88EWFSG8KkM`, `7VtBdM8bLBa1G6cxyo7TwKvEZWBXekfPCUNhsiTjRyfe`), Waves A–G + Round 2 + Round 3 (`a162b7c`: reversed-pair flow dedup, singular `"1 trade"`, desktop dark left scrim, reactive Share Card verdict sync, `exitRetentionPct` in Walrus receipt JSON, accurate `EXIT RETENTION / LIQ` label, rounded/normalized AI USD taglines, `30s` E2E live-pillar timeout, fresh `26/26` `cross_check_report.json`) complete. Remaining optional/external items: post-audit multisig `glacier_guard` publish (`DEFERRED_AUDIT_MULTISIG`) and KYC/KYB grant submissions.
