# Contributing to GLACIER

Thank you for contributing to GLACIER — Sui's open safety terminal, pre-sign firewall, and free rent reclaimer.

## Principles
1. **Zero fake data:** Never add mock prices, hardcoded fallbacks, or synthetic tx digests to live views. Label partial/cached/fallback data honestly (`PARTIAL SAMPLE`, `DETERMINISTIC_FALLBACK`, `STATIC_ABI_HEURISTIC`).
2. **Zero custody & secret hygiene:** Never commit `.env` values, API keys, tokens, or generated Move coverage/trace artifacts.
3. **Free-first (`$0`):** Prefer keyless public Sui endpoints, Cloudflare Workers free tier, and direct Sui GraphQL reads.

## Local Verification
```powershell
npm run typecheck
npm test
npm run build
node scripts/verify-zero-rule-leak.mjs
```
