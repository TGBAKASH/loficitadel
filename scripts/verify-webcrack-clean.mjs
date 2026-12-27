#!/usr/bin/env node
/**
 * GLACIER — Empirical Decompiler (`webcrack`) Anti-RE Smoke Gate.
 *
 * Unpacks/beautifies the top 5 largest browser JS chunks from `apps/web/dist/assets/`
 * into a temp directory using `webcrack` (never bundled in app dependencies) and scans
 * the decompiled output for any leaked phishing rule sets, server module names, or secrets.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ASSETS_DIR = path.resolve(process.cwd(), 'apps/web/dist/assets');
if (!fs.existsSync(ASSETS_DIR)) {
  console.error('WEBCRACK-CHECK FAILED: apps/web/dist/assets missing — run npm run build:web first.');
  process.exit(1);
}

const FORBIDDEN = [
  /@lofi-citadel\/edge-intel|urlAuditServer|evaluateUrlRulesServer|forensicsScoringServer|blocklistSync/,
  /PHISH_PATH_RE|SPOOF_WORD_RE|RISKY_TLDS|BRAND_ALIASES|drainer\|connect-\?wallet/,
  /fake-subdomain-|brand-lure-|brand-alias-|rdap-ultra-new|mysten-blocklist-hit/,
  /TIDE_API_KEY|INODRA_API_KEY|CLOUDFLARE_API_TOKEN|indr_pat_|suiprivkey1/,
];

const jsChunks = fs
  .readdirSync(ASSETS_DIR)
  .filter((f) => f.endsWith('.js'))
  .map((f) => ({ name: f, full: path.join(ASSETS_DIR, f), size: fs.statSync(path.join(ASSETS_DIR, f)).size }))
  .sort((a, b) => b.size - a.size)
  .slice(0, 5);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'glacier-webcrack-'));
let decompiledCount = 0;
let webcrackRan = false;
const failures = [];

try {
  for (const chunk of jsChunks) {
    const outDir = path.join(tmpRoot, chunk.name.replace(/\.js$/, ''));
    const res = spawnSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['--yes', 'webcrack@2.16.0', chunk.full, '-o', outDir],
      { encoding: 'utf8', timeout: 60_000, shell: process.platform === 'win32' },
    );
    let targetText = '';
    if (res.status === 0 && fs.existsSync(outDir)) {
      webcrackRan = true;
      for (const f of fs.readdirSync(outDir)) {
        if (f.endsWith('.js')) {
          targetText += fs.readFileSync(path.join(outDir, f), 'utf8') + '\n';
          decompiledCount += 1;
        }
      }
    } else {
      // Fallback: still scan raw minified chunk directly if offline/npx unavailable
      targetText = fs.readFileSync(chunk.full, 'utf8');
    }

    for (const re of FORBIDDEN) {
      if (re.test(targetText)) {
        failures.push(`${chunk.name}: leaked pattern ${re}`);
      }
    }
  }
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`WEBCRACK-CHECK FAILED (${failures.length} leak(s)):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(
  `WEBCRACK-CHECK PASSED — inspected top ${jsChunks.length} chunks` +
    (webcrackRan ? ` (${decompiledCount} webcrack-decompiled files)` : ' (raw chunk scan; webcrack offline)') +
    ', 0 rule/secret leaks.',
);
