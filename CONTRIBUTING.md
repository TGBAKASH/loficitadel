# Contributing to GLACIER

Thank you for contributing to GLACIER — Sui's open pre-sign transaction firewall, on-chain token/pool forensics engine, and zero-fee Storage Fund rent reclaimer.

## Prerequisites

- **Node.js** `>= 22` and **npm** `>= 10`
- **Python** `3.12` (for AI orchestrator tests and Blender pipeline checks)
- **Sui CLI** `1.86.1` (exact pinned revision `a303423c935923b65499483aaf0a6c53b376cf37`, installable via [`MystenLabs/suiup`](https://github.com/MystenLabs/suiup))

## Local Verification Commands

Run before opening any Pull Request:

```bash
npm ci
npm run verify:secrets
node scripts/no-fake-fallbacks-check.mjs
npm run typecheck
npm run lint
npm run build
npm run verify:zero-rule-leak
npm run test
```

For Move contracts:

```bash
sui move test --path move/glacier_guard
```

## Non-Negotiable Engineering Rules

1. **Zero fake fallbacks or simulated production data.** Never invent token prices, APYs, holder counts, tx digests, or health scores when an upstream API fails. Show an explicit honest error or unavailable state.
2. **Honest provenance labeling.** Every simulated/test-only dataset must carry an explicit label (e.g., `SIMULATED_RED_TEAM`, `ENCLAVE_READY_NOT_DEPLOYED`, `PARTIAL_SAMPLE`).
3. **Strict server-side secret & rule isolation.** Proprietary phishing heuristics, blocklist scoring weights, and API keys (`TIDE_API_KEY`, `INODRA_API_KEY`) must stay inside `packages/edge-intel` and `apps/web/worker/index.ts`. Client code (`apps/web/src/**`) may never import `@lofi-citadel/edge-intel`.
4. **Move security discipline.** Pin exact framework git commits, use `edition = "2024"`, use the Capability pattern (`AdminCap` / `PolicyOwnerCap`), version shared objects, bound all `vector`s (use `Table`/`Bag` for growth), and never leave `UpgradeCap` on a single hot wallet.
5. **Supply-chain safety.** Only add well-maintained packages from verified organizations; pin GitHub Actions to 40-char commit SHAs; never commit `.env`, `.keystore`, `.pem`, or tokens.

## Security Issues

See [SECURITY.md](SECURITY.md) — never report vulnerabilities in public issues.

## License

Contributions are licensed under the [Apache License 2.0](LICENSE).
