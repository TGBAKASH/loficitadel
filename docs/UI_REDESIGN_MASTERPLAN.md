# LOFI CITADEL — UI/UX Redesign Masterplan (Minimal Glacial)

## 1. Objective

Transform LOFI CITADEL from a high-saturation Deep Midnight Teal + Neon Lime dashboard into a calm, precise, commercial-grade **Minimal Glacial** product inspired by Linear's typography and restraint, Vercel's console hierarchy, and Stripe's financial clarity — while preserving every live Sui integration, cryptographic check, 3D scene, keyboard shortcut, and i18n capability.

**Standard:** The application must read like a serious developer product even when 3D effects are completely turned off.

## 2. Staged Rollout Strategy

Per user checkpoint direction, this redesign executes in verified stages rather than a blind single pass:

### Stage 1 — Foundation & Primary Shell (Current Checkpoint)
- **Phase 1:** Full audit of routes, design tokens, shared primitives, overlays, and Playwright selectors.
- **Phase 2:** Global Minimal Glacial design system (`tokens.css`, `index.html`, boot splash, shared primitives, `.ambrel-scope` harmonization layer so un-refactored routes remain calm and readable immediately).
- **Phase 3:** Collapsible desktop sidebar (`224px` ↔ `56px` icon rail w/ tooltips), mobile drawer, consolidated top bar (breadcrumb, search `⌘K`, network selector, activity popover, preferences menu, wallet/account menu), and grouped `WORKSPACE` / `ECOSYSTEM` / `STUDIO` / `DEVELOPER` IA.
- **Phase 4:** Complete `Overview` (`SanctuaryModule.tsx`) redesign removing the promotional hero banner, 4 identical KPI boxes, neon bar chart, and seeded fake activity rows.
- **Verification Gate:** Production build, ESLint (`0/0`), secret scan, Vitest, and Playwright visual QA across desktop (`1440×900`), tablet (`1024×768`), mobile (`390×844`), and collapsed sidebar state. Pause for visual sign-off.

### Stage 2 — Direct Module Refactors (After Stage 1 Sign-Off)
- **Phase 5:** Direct JSX refactor of `YetiSquadModule`, `TribunalArenaPanel`, `YetiShieldModule` (Incinerator, Guardrail Vault, Deep Scan, Hot-Cap Shield, Tx Firewall).
- **Phase 6:** Direct JSX refactor of `DeepBookModule`, `WalrusArchiveModule`, `WellspringModule` (proper financial tables, file listings, verified impact ledgers).
- **Phase 7:** Direct JSX refactor of `FlurryStudioModule`, `YetiRunwayModule` (preserve full-bleed 3D ring while harmonizing chrome), `GlacialTrialsModule`, `SdkHubModule`, `OpsConsoleModule`.
- **Phase 8:** Remaining shared UI components (`DataTable`, `InspectorDrawer`, `EmptyState`, `ErrorState`, `Tabs`, `FormField`) adopted across modules.
- **Phase 9:** Tablet, mobile, focus-trap, screen-reader, and reduced-motion polish across every route.
- **Phase 10:** Full desktop + mobile regression suite, before/after comparison report, and legacy `.ambrel-scope` remap removal.

## 3. Non-Negotiables

- Zero deletion or regression of existing routes, APIs, Move integrations, wallet flows, `?scan=` deep links, or shortcuts (`1–9/0/-`, `⌘K`, `H`, `P`, `M`, `?`, `Esc`).
- Zero fabricated live activity, fake balances, or decorative charts.
- Honest provenance badges (`LIVE MAINNET`, `LIVE TESTNET`, `REAL PQC CRYPTO`, `SANDBOX`, `ENCLAVE-READY SOURCE`).
- Zero neon lime dominance, zero excessive teal backgrounds, zero ambient glow shadows, zero nested bordered cards.
