# Security Policy — GLACIER

GLACIER takes security seriously across our Sui Move contracts, Cloudflare Edge Worker, client PTB builders, and security/forensics engines.

## Supported Versions

| Component | Branch / Version | Security Updates |
| :--- | :--- | :--- |
| Web App & Cloudflare Edge Worker (`apps/web`) | `main` | Yes |
| Core Move Contract (`move/glacier_guard` / active `move/*`) | `main` | Yes |
| Experimental Hackathon Move Packages (`move/experimental/*`) | `main` | Informational only (NOT deployed to Sui Mainnet) |
| TypeScript Packages (`packages/*`) | `main` | Yes |

## Reporting a Vulnerability

**Please do NOT open a public GitHub issue for suspected security vulnerabilities.**

Report vulnerabilities privately via:
1. **GitHub Private Vulnerability Reporting** (`Security` tab → `Report a vulnerability` on this repository), **or**
2. Once onboarded to the Sui \$10M Security Fund program, via our official **HackenProof** program page.

Include:
- Affected component, file path, or Move package/object ID
- Exact reproduction steps or Proof of Concept (prefer local/Testnet repros — **never exploit Mainnet user funds**)
- Impact assessment and suggested remediation if available

## Response Targets & Coordinated Disclosure

- **Initial acknowledgement:** within 48 hours
- **Triage & severity assessment:** within 5 business days
- **Critical / High patch target:** within 14 days (coordinated advisory upon fix deployment)
- **Coordinated disclosure window:** 90 days from verified report

## Safe Harbor

Good-faith security research performed strictly against local builds, Testnet deployments, or read-only endpoints without accessing other users' data, performing denial-of-service attacks, or tampering with Mainnet user funds is authorized and welcome.

## Explicit Scope Boundaries (Honest Status)

- `move/glacier_guard` is prepared for third-party audit / formal verification prior to Mainnet value custody.
- `services/nautilus-enclave` is currently **`ENCLAVE_READY_NOT_DEPLOYED`** (not yet running on AWS Nitro).
- `urlSafetyScanner` / `/api/edge/intel/url-audit` reports point-in-time structural, domain-age, certificate, and blocklist evidence — **not** an absolute guarantee against compromised official frontends or DNS/BGP hijacks.
- Never paste private keys, seed phrases, `.env` values, or API tokens into issues, PRs, or public channels.
