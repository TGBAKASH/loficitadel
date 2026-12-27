# GLACIER — Local Security & Logic-Audit Toolkit Setup (Official Orgs Only)

> Every command below points strictly to an **audited, official organization repository** with zero telemetry enabled.
> **Explicitly blocked:** Do NOT install random community GitHub Actions or individual-user repos (e.g. `NanoJS10/sui-sentinel`).

## 1. Zero-Docker Windows Tools (Already Covered in GitHub CI Automatically!)
You do **not** have to install these on Windows because `.github/workflows/security-scanners.yml`, `codeql.yml`, `dast.yml`, and `scorecard.yml` run them on Linux runners on every push — install locally only if you want instant terminal feedback:

```powershell
# Official package managers only (verify publisher before confirming):
winget install Gitleaks.Gitleaks
winget install Google.OSVScanner
winget install AquaSecurity.Trivy

# Semgrep CLI + Semgrep MCP (always pass --metrics=off):
winget install astral-sh.uv
$env:SEMGREP_SEND_METRICS = "off"
uvx semgrep-mcp
```

Run the unified local orchestrator at any time:
```powershell
node scripts/run-security-audit.mjs --json-out docs/evidence/security_audit_baseline.json
```

## 2. Trail of Bits Audit Playbooks (`trailofbits/skills`)
Read-only security audit methodology playbooks (zero external server, zero Docker):
```powershell
git clone https://github.com/trailofbits/skills.git "$env:USERPROFILE\tools\trailofbits-skills"
```
Key playbooks used for GLACIER: `audit-context-building`, `sharp-edges`, `variant-analysis`, `entry-point-analyzer`, `property-based-testing`, `differential-review`, `static-analysis` (`--metrics=off`).

## 3. Optional Deep Static / IDE / Move Tools (Linux / WSL 2 Recommended)
- **CodeQL CLI + MCP:** `https://github.com/advanced-security/codeql-development-mcp-server` (GitHub Actions already runs `codeql.yml`!)
- **Joern (CPG multi-step bug hunting):** `https://github.com/joernio/joern` (100% local JVM)
- **MoveBit LSP:** `https://github.com/movebit/sui-move-analyzer` (local IDE diagnostics)
- **SonarQube MCP:** `https://github.com/SonarSource/sonarqube-mcp-server` (point ONLY at a local SonarQube Community instance, never public SaaS)
- **Asymptotic Sui Prover & FuzzingLabs sui-fuzzer:** See `move/glacier_guard/PROVER_AND_FUZZER_GUIDE.md`

## 4. Intentionally Excluded Paid / Heavy Items (Per \$0 Policy)
- **AWS Nitro Enclave (EC2):** Costs `~\$30–\$100+/mo` — UI honestly displays `ENCLAVE_READY_NOT_DEPLOYED`.
- **Paid Inodra / Tide indexer plans:** Stick to free public RPC + optional free-tier keys; Bubble Map honestly displays `PARTIAL SAMPLE` when `< 80%` supply coverage.
- **Docker `usestrix/strix` / `KeygraphHQ/shannon`:** Autonomous white-box AI pentest agents requiring Docker + WSL 2 + BYOK LLM API keys (`\$10–\$50+` per deep scan). If ever run pre-launch, point ONLY at a stripped secret-free staging copy with zero `.env` files.
