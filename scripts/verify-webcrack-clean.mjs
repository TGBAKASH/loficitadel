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

function walkJs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkJs(full, out);
    else if (e.isFile() && e.name.endsWith('.js')) out.push(full);
  }
  return out;
}

try {
  for (const chunk of jsChunks) {
    // Copy chunk into space-free tmp input path so Windows cmd/npx quoting never breaks!
    const tmpIn = path.join(tmpRoot, chunk.name);
    fs.copyFileSync(chunk.full, tmpIn);
    const outDir = path.join(tmpRoot, `out_${chunk.name.replace(/[^A-Za-z0-9_-]/g, '_')}`);

    const cmd = process.platform === 'win32'
      ? `npx.cmd --yes webcrack@2.16.0 "${tmpIn}" -o "${outDir}"`
      : null;
    const res = cmd
      ? spawnSync(cmd, { encoding: 'utf8', timeout: 90_000, shell: true })
      : spawnSync('npx', ['--yes', 'webcrack@2.16.0', tmpIn, '-o', outDir], { encoding: 'utf8', timeout: 90_000 });

    let targetText = '';
    const outFiles = res.status === 0 ? walkJs(outDir) : [];
    if (outFiles.length > 0) {
      webcrackRan = true;
      for (const f of outFiles) {
        targetText += fs.readFileSync(f, 'utf8') + '\n';
        decompiledCount += 1;
      }
    } else {
      const stderrShort = (res.stderr ?? '').trim().slice(0, 180);
      if (stderrShort) console.warn(`  [warn] webcrack skipped ${chunk.name}: ${stderrShort}`);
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
