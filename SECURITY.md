# Security Policy — GLACIER

## Supported Scope
- Web app & Cloudflare Worker edge (`apps/web/`)
- Sui forensics, ABI detectors, and PTB dry-run firewall (`packages/sui-engine/`, `packages/edge-intel/`)
- Walrus & Post-Quantum signing wrappers (`packages/walrus-sdk/`, `packages/pqc-core/`)
- `glacier_guard` Move package (`move/glacier_guard/`) — *pre-audit; do not deploy with unverified production TVL*

## Honest Security Boundaries
- **Zero custody:** GLACIER never requests, transmits, or stores private keys or seed phrases.
- **Static ABI heuristics != formal proof:** Contract interrogation and Nemo/Typus/Kai/Cetus ABI detectors highlight known risky patterns, not mathematically exhaustive audits.
- **Prompt injection containment:** On-chain strings passed to Workers AI are quarantined inside `<untrusted_onchain_data>` delimiters and verified against deterministic chain outputs before surfacing PTBs or veto rulings.

## Reporting a Vulnerability
Please report suspected vulnerabilities privately via GitHub Security Advisories (`TGBAKASH/loficitadel`) rather than opening a public issue. Include reproduction steps, affected file paths, and impact scope. Do **not** test against other users' funds or live Mainnet liquidity pools.
