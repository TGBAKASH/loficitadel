# GLACIER — Security & Logic Audit Baseline (`Phase 1`)

> **Date:** 2026-12-27 · **Commit Baseline:** `4763167` (Phase 0 complete on top of `b67ddf1`)
> **Methodology:** Strictly official-org, local-first, telemetry-disabled tooling + manual Trail-of-Bits-style `audit-context-building`, `sharp-edges`, and `entry-point-analyzer` review. **Zero secrets or `.env` values printed.**

---

## 1. Automated Baseline Tool Outputs

| Tool (Official Org) | Status | Result Summary |
| :--- | :--- | :--- |
| `npm audit --audit-level=high` | **PASS** | `0 vulnerabilities` across `473` audited packages |
| `scripts/no-fake-fallbacks-check.mjs` | **PASS** | `11 / 11` regression guard rules passed |
| `scripts/secret-scan.mjs` | **CI PASS / Local `.env` Note** | Zero committed secrets in git; local gitignored `.env` (`git check-ignore .env` verified) holds user's local Inodra key — **never staged or read** |
| `sui move test` (`9/9` packages, `edition = "2024"`, pinned `a303423c9359...`) | **PASS** | `50 / 50` Move tests passed (`aegis_vault` 11, `citadel_core` 10, `deepbook_forge` 4, `glacial_trials` 2, `kiosk_bridge` 2, `walrus_oracle` 5, `water_steward` 4, `yeti_legends` 2, `yeti_tribunal` 10) |
| `webpro-nl/knip` (ISC, 100% local) | **FINDINGS** | `10` unused files, `6` unused workspace deps, `3` unlisted direct imports (`@noble/hashes/sha2.js` × 2, `@mysten/sui/grpc` × 1), `88` unused exports |
| `gitleaks` / `osv-scanner` / `trivy` / `semgrep` | **NOT INSTALLED LOCALLY** | Orchestrated in `scripts/run-security-audit.mjs` with `--metrics=off` / `--offline-scan` flags; install official release binaries locally or run via CI |
| `dequelabs/axe-core-npm` (`@axe-core/playwright`) | **WIRED** | `tests/e2e/glacier-a11y-audit.spec.ts` added — executed in Phase 7 |
| `dubzzz/fast-check` | **INSTALLED** | 10,000-run property fuzzing suites built in Phase 4 |

---

## 2. Prioritized Findings Register (Security, Anti-RE, Data Accuracy & Move Logic)

| ID | Severity | Area / File | Finding (Trail-of-Bits Style) | Target Fix Phase |
| :- | :--- | :--- | :--- | :--- |
| **F-01** | **Critical** | `packages/sui-engine/src/live/urlSafetyScanner.ts` & `apps/web/src/workers/forensics.worker.ts` | Client JS bundle exposes phishing rules (`lofifoundation`, `mmt.finance`, `PHISH_PATH_RE`, `RISKY_TLDS`, `scoreDelta`, `LOOKS_CLEAN`), and `forensics.worker.ts:2` pulls the full `@lofi-citadel/sui-engine` barrel (**541 KB**). Scammers can inspect DevTools to evade detection. | **Phase 3** |
| **F-02** | **Critical** | `packages/sui-engine/src/deepbook/bookClient.ts:23-120`, `useCitadelStore.ts:366,846`, `squadPlanner.ts:185` | Legacy synthetic PRNG orderbook (`baseMid = 3.42` for `SUI_USDC`) and synthetic route quotes still seed initial 3D Depth Canyon frames and Squad offline fallback — risks presenting synthetic prices if live fetch fails or isn't refreshed. | **Phase 2** |
| **F-03** | **High** | `packages/sui-engine/src/live/urlSafetyScanner.ts` | Local URL heuristics only; no live **IANA RDAP** domain-age check, no Certificate Transparency recency signal, and no official `MystenLabs/wallet_blocklist` sync. Fresh clean-looking scam domains can return `LOOKS_CLEAN`. | **Phase 2 & 3** |
| **F-04** | **High** | `packages/sui-engine/src/forensics/holderAndLpForensics.ts:111` | Bubble Map stops at `4 × 50 = ~200` `Coin<T>` objects (~45 wallets) via public GraphQL and does not merge Worker `/api/edge/intel/coin-holders` or display a loud `PARTIAL SAMPLE` warning when `< 80%` of total supply is mapped. | **Phase 2** |
| **F-05** | **High** | `packages/sui-engine/src/live/deepCoinSecurity.ts` | Exit Liquidity Test relies solely on router quotes (Cetus v3 / Aftermath SOR); stateful Move transfer hooks or post-buy cooldowns require a validator-level unsigned PTB `dryRun` layer. | **Phase 2** |
| **F-06** | **High** | `move/aegis_vault`, `move/yeti_tribunal` (all 9 packages) | 9 separate Move packages inflate audit cost/surface. Missing `version: u64` + `migrate()` on `PolicyVault` / `AgentVault`; `agent_vault::create_agent_vault` lacks `guardian != owner` check; `enclave_registry::EnclaveConfig` stores stale `admin: address` even after `RegistryAdminCap` transfers to multisig; `policy_vault::check_and_consume_budget` omits `amount_mist > 0` check and `BudgetConsumedEvent`. | **Phase 5** |
| **F-07** | **Medium** | `apps/web/worker/index.ts` & `geckoTerminalClient.ts` | GeckoTerminal `trending_pools`, `new_pools`, and `trades` are called directly from browsers without a Worker edge cache, causing `429` drops on Home `Top Net Inflow`. | **Phase 2** |
| **F-08** | **Medium** | `packages/sui-engine/src/deepbook/deepbookIndexerV2.ts:588-655`, `LiquidationIntelPanel.tsx` | Single global `R_liq = 1.10` slider across all pairs instead of per-pool on-chain risk ratio defaults; positions clipped outside `±85%` of spot lack an explicit tail-exposure disclosure counter; snapshot-only OI (no historical series). | **Phase 2** |
| **F-09** | **Medium** | `apps/web/worker/index.ts:66-104` | Isolate-local in-memory `rateBuckets` resets on Worker cold starts and scans up to 2,048 keys when full. Acceptable as free-tier Layer 1 defense; document Cloudflare WAF Rate Limiting rule requirement for production DoS defense. | **Phase 3 & 8** |
| **F-10** | **Medium** | `apps/web/src/lib/walletStandard.ts`, `packages/sui-engine/src/tribunal/policyCompiler.ts` | `knip` caught unlisted direct import `@noble/hashes/sha2.js` relying on npm hoisting (fragile under strict pnpm/upgrades). | **Phase 3 / 7** |
| **F-11** | **Low** | `apps/web/src/**` (`knip` 10 unused files) | Legacy removed features (`FlurryStudioModule`, `GlacialTrialsModule`, `YetiVaultModule`, `GuardrailVaultPanel`, `MissionHubDrawer`, `CitadelEntrance`, `IglooPortalStage`, `GlacierIglooScene`, `iglooHearthIce.glsl.ts`, `useGlassTilt.ts`) remain unused in source tree. | **Documented (cleanup optional — avoid touching unrelated UI)** |
| **F-12** | **Low** | `move/aegis_vault/sources/policy_vault.move:95-96` | Redundant duplicate `assert!(guardian != owner, EInvalidGuardian);` right before `assert!(guardian != @0x0 && guardian != owner, EInvalidGuardian);`. Superseded by consolidated `move/glacier_guard` in Phase 5. | **Phase 5** |
| **F-13** | **Info** | `apps/web/src/modules/squad/TribunalArenaPanel.tsx` & `OpsConsoleModule.tsx` | Explicitly ensure UI labels clarify: `15 Agent-PTB Firewall Invariant Suites (SIMULATED_RED_TEAM)`, `ENCLAVE_READY_NOT_DEPLOYED`, `5 Deterministic Engines + Real ML-DSA-65`, and `Live vs Simulated` matrix. | **Phase 2 & 4** |

---

## 3. Supply-Chain & Privacy Attestation
- Zero random community GitHub Actions installed.
- Zero unauthorized individual repos executed (`NanoJS10/sui-sentinel` explicitly **blocked** from execution).
- All GitHub Actions in `.github/workflows/ci.yml` and `.github/workflows/codeql.yml` are pinned to verified 40-char commit SHAs.
- `scripts/run-security-audit.mjs` enforces `SEMGREP_SEND_METRICS=off`, `TRIVY_SKIP_UPDATE_CHECK=true`, and `TRIVY_DISABLE_TELEMETRY=true`.
