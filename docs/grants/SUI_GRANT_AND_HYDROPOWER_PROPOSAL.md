# GLACIER — Sui Hydropower Accelerator & Milestone RFP Proposal Draft

> **Submission Lead Order (Locked):**
> 1. **Sui Hydropower Accelerator / Fellowship** (*DeFAI / Agentic Finance Pre-Sign Firewall*, 0% upfront equity)
> 2. **Sui \$10M Security Fund / HackenProof Expansion** (subsidized DualDefense audit for `move/glacier_guard` — see [`HACKENPROOF_SECURITY_FUND_SCOPE.md`](./HACKENPROOF_SECURITY_FUND_SCOPE.md))
> 3. **Targeted / DeepBook / Walrus RFP** (milestone-unlocked open infrastructure)

---

## 1. One-Sentence Wedge
**GLACIER is Sui's verifiable pre-sign transaction firewall, live token/pool forensics engine, and zero-fee Storage Fund rent reclaimer — built so humans, wallets, and DeFAI agents verify exact on-chain reality *before* signing.**

---

## 2. Why Sui Needs GLACIER Right Now (2024–2026 Context)
- Sui DeFi matured rapidly (`< \$210M` TVL early 2024 → `\$2.55B+` peak mid-2025), attracting memecoins, autonomous AI agents, and institutional volume — **and** increasing phishing, rug-pulls, and agent-execution risk.
- The **May 2025 Cetus exploit (~\$223M)** proved third-party math/helper bugs and blind transaction signing are existential threats.
- Existing tools scatter discovery (DexScreener), explorer state (Suiscan), and wallet cleanup across disconnected tabs without offering a composable **Sui-native pre-sign firewall API**.

### Honest Competitor Differentiation
| Platform | Strength | Where GLACIER Is Different |
| :--- | :--- | :--- |
| **Sui Sentinel / Red Sentinel** *(Overflow 2025 3rd, Cryptography)* | AI threat-detection using Nautilus + AWS Nitro Enclaves | GLACIER delivers direct-validator unsigned PTB dry-runs, real-supply Bubble Maps with clickable SuiScan `proofTxDigest` links, DeepBook/Aftermath/NAVI risk telemetry, and 0%-fee Storage Fund rent reclaim. **We transparently mark TEE `ENCLAVE_READY_NOT_DEPLOYED` until Nitro EC2 is funded.** |
| **DexScreener / Birdeye** | Fast market charts & feeds | No Move capability X-ray (`TreasuryCap`/`DenyCap`/`UpgradeCap`/OTW), no PTB firewall, no rent reclaim, and no outlier-quote filtering (GLACIER hides broken pool outliers such as FlowX `-71.67%`). |
| **Suiscan** | Authoritative object explorer | Raw explorer views — does not combine automated round-trip honeypot quotes, server-side RDAP/blocklist URL checks, or `DenyList`-bisected rebate reclaiming. |
| **ChatGPT / LLMs** | Explains static text | Cannot read live Sui validator objects, run RDAP domain-age checks, pull live Cetus/Aftermath quotes, or dry-run raw unsigned PTBs. |

---

## 3. Technical Architecture & Anti-Evasion Isolation
- **Thin Open Frontend (`apps/web/src`):** React 19, Vite, Tailwind, 100% Apache-2.0 licensed, zero private keys or rules in client bundles.
- **Private Server-Side Edge Intel (`packages/edge-intel` → Cloudflare Worker):** Houses proprietary URL phishing heuristics, `MystenLabs/wallet_blocklist` sync, authoritative **IANA RDAP domain-age checks**, Certificate Transparency recency signals, and forensics anomaly categorization — verified by an automated post-build zero-rule-leak CI gate (`scripts/verify-zero-rule-leak.mjs`).
- **Lean Auditable Mainnet Contract (`move/glacier_guard`):** Single `edition = "2024"` package (`353` lines of Move), pinned to `a303423c935923b65499483aaf0a6c53b376cf37`, capability-gated (`AdminCap`, `VaultOwnerCap`), versioned shared `GuardRegistry` (`Table` storage, zero unbounded `vector`s), checked `u128` math, separation of duties (`guardian != owner`). Legacy hackathon modules archived in `move/experimental/`.
- **Composable Open Edge API (`/api/edge/v1/*`):**
  - `GET /api/edge/v1/url-audit?url=...`
  - `GET /api/edge/v1/coin-xray?type=...`
  - `POST /api/edge/v1/ptb-dryrun`
  - `GET /api/edge/metrics/summary` *(zero-PII aggregate counters only)*

---

## 4. Security & Verification Bar Already Completed
- **Apache-2.0 `LICENSE`**, **`SECURITY.md`** (90-day disclosure + HackenProof safe harbor), **`CONTRIBUTING.md`**.
- **All GitHub Actions pinned to 40-char commit SHAs**, `permissions: contents: read`, **CodeQL** (`security-extended`), **Dependabot**, SHA-256 verified official `MystenLabs/sui` Linux binary running **real `sui move test`** in CI.
- **35,000+ `fast-check` property fuzz runs** verifying PTB firewall cap monotonicity, allowlist closure, nonce/TTL finality, DeepBook liquidation formula inversion, and Storage Fund incinerator safety locks.
- **Historical Sui exploit replay corpus** honestly labeling caught archetypes vs out-of-scope smart-contract math bugs (e.g., Cetus May 2025 `integer-mate`).
- **Trusted official-org audit runner** (`scripts/run-security-audit.mjs` — `secret-scan`, `no-fake-fallbacks`, `verify-zero-rule-leak`, `knip`, `npm audit`, `@axe-core/playwright`, plus optional local `gitleaks`, `osv-scanner`, `trivy --offline-scan`, `semgrep --metrics=off`).

---

## 5. Proposed 4-Milestone Delivery Schedule & Line-Item Budget Template

> *Note: Adjust exact USD amounts to match the specific open RFP cap prior to submission. All payouts unlock strictly upon verified milestone acceptance.*

| Milestone | Deliverable & Objective Verification Check | Timeline | Budget Line-Item Share |
| :--- | :--- | :--- | :--- |
| **M1 — Public Pre-Sign SDK & Parity Suite** | Production `/api/edge/v1/*` endpoints, `@glacier/sdk` npm client, live read-only parity CI vs Sui GraphQL/DeepBook/Cetus, published docs & real Mainnet proof digests | Weeks 1–4 | 25% (eng + edge infra) |
| **M2 — `glacier_guard` Audit & Mainnet Multisig Launch** | Complete external audit / HackenProof DualDefense review + `sui-prover`/`sui-fuzzer` run; publish `glacier_guard` with `UpgradeCap` & `AdminCap` on 2-of-3 hardware multisig | Weeks 5–8 | 30% (audit gap + eng) |
| **M3 — Full Historical Holder & Liquidation Indexer** | Lift public GraphQL `~200`-object Bubble Map cap to full indexed supply coverage (`>= 95%`), store 15m rolling DeepBook/Aftermath OI snapshots for historical liquidation playback | Weeks 9–12 | 30% (indexer + DB infra) |
| **M4 — Wallet/Agent Plugin Adoption & Continuous Bounty** | Integrate pre-sign dry-run API with ≥ 2 Sui wallets or DeFAI frameworks, launch continuous HackenProof bug bounty, publish quarterly transparency metrics | Weeks 13–16 | 15% (bounty seed + GTM) |

---

## 6. Mandatory Compliance & KYC/KYB Readiness Checklist
- [ ] Founder / team lead government ID ready for Sui Foundation KYC.
- [ ] Legal entity formation & KYB documents (if applying as an entity).
- [ ] Line-item budget spreadsheet reconciling eng hours, RPC/indexer hosting, audit, and bounty reserve.
- [ ] Live Cloudflare Worker deployed (`wrangler login`) + 2 Mainnet proof digests recorded in `mainnetProofRegistry.ts`. *(Pending Decision 4)*
- [ ] 2-minute live walkthrough video demonstrating Check → Pre-Sign Firewall → Rent Refund → Tribunal/Fuzz scorecard.
