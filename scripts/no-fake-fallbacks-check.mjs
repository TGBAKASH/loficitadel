#!/usr/bin/env node
/**
 * Automated Regression Guard (`scripts/no-fake-fallbacks-check.mjs`).
 * Fails CI immediately if any previously-fixed fake fallback, dead DEX URL,
 * error-code drift, or unguarded "Verified official token" string sneaks back in.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

const RULES = [
  {
    name: 'WalletMirrorCard error-code drift (must import EdgeErrorCode intel_source_unavailable)',
    file: 'apps/web/src/modules/shield/WalletMirrorCard.tsx',
    forbid: /inodra_key_not_configured/,
  },
  {
    name: 'Dead 7k.ag/swap URL in primary UI or protocolRegistry',
    file: 'packages/sui-engine/src/live/protocolRegistry.ts',
    forbid: /https:\/\/7k\.ag\/swap/,
  },
  {
    name: 'Hardcoded $0.56 SUI fallback price in liveDataClient',
    file: 'apps/web/src/lib/liveDataClient.ts',
    forbid: /return\s*\{\s*price:\s*0\.56\b/,
  },
  {
    name: 'Hardcoded $0.59 SUI fallback price in directPoolInspector',
    file: 'packages/sui-engine/src/live/directPoolInspector.ts',
    forbid: /params\.suiUsd\s*>\s*0\s*\?\s*params\.suiUsd\s*:\s*0\.59/,
  },
  {
    name: 'Hardcoded $0.59 SUI fallback price in UniversalCheckBar',
    file: 'apps/web/src/modules/shield/UniversalCheckBar.tsx',
    forbid: /suiPx\.price\s*>\s*0\s*\?\s*suiPx\.price\s*:\s*0\.59/,
  },
  {
    name: 'Fake 50% real-cash backing fallback in UniversalCheckBar',
    file: 'apps/web/src/modules/shield/UniversalCheckBar.tsx',
    forbid: /mkt\?\.totalLiquidityUsd\s*\?\s*50\s*:\s*0/,
  },
  {
    name: 'Unguarded "Verified official token; deployer wallet" string in UniversalCheckBar',
    file: 'apps/web/src/modules/shield/UniversalCheckBar.tsx',
    forbid: /Verified official token; deployer wallet holds UpgradeCap/,
  },
  {
    name: 'Fake pool-as-whale holder clusters in CitadelCanvas',
    file: 'apps/web/src/components/CitadelCanvas.tsx',
    forbid: /pools\.map\(\(p,\s*i\)\s*=>\s*\(\{\s*address:\s*`0x\$\{p\.dexId/,
  },
  {
    name: 'Strict === SUI_COIN_TYPE check in swapPtbCompiler water deduction',
    file: 'packages/sui-engine/src/swap/swapPtbCompiler.ts',
    forbid: /req\.from\.coinType\s*===\s*SUI_COIN_TYPE/,
  },
  {
    name: 'Runway neon-lime button with light-mode white ink',
    file: 'apps/web/src/modules/runway/runway.css',
    forbid: /linear-gradient\(180deg,\s*#c8ff4c/,
  },
  {
    name: 'Typo SBLUB in TokenAvatar',
    file: 'apps/web/src/components/TokenAvatar.tsx',
    forbid: /'SBLUB'/,
  },
];

let failed = 0;
for (const rule of RULES) {
  const full = path.join(ROOT, rule.file);
  if (!fs.existsSync(full)) {
    console.error(`[FAIL] Missing file for rule: ${rule.name} (${rule.file})`);
    failed += 1;
    continue;
  }
  const text = fs.readFileSync(full, 'utf8');
  if (rule.forbid.test(text)) {
    console.error(`[FAIL] ${rule.name}\n       in ${rule.file}`);
    failed += 1;
  }
}

if (failed > 0) {
  console.error(`\n${failed} regression guard rule(s) failed.`);
  process.exit(1);
}
console.log(`All ${RULES.length} regression guard rules passed.`);
