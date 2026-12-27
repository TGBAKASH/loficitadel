#!/usr/bin/env node
/**
 * GLACIER — Anti-Reverse-Engineering Zero-Rule-Leak Bundle Gate
 *
 * Scans `apps/web/dist/` after `vite build` to verify:
 *   1. Zero `.map` source maps exist in the shipped browser bundle.
 *   2. Zero private API keys or server-only env names appear in client assets.
 *   3. Zero proprietary URL phishing rule arrays / heuristics / scoring deltas
 *      from `@lofi-citadel/edge-intel` leaked into client JavaScript or WASM.
 *
 * (Official user-facing clickable protocol links like `lofifoundation.com` are
 *  distinct from scanner rule sets; this gate specifically forbids rule arrays,
 *  regexes, weights, and server module tokens.)
 */
import fs from 'node:fs';
import path from 'node:path';

const DIST_DIR = path.resolve(process.cwd(), 'apps/web/dist');

const FORBIDDEN_BUNDLE_PATTERNS = [
  { name: 'Server-only edge-intel package leak', regex: /@lofi-citadel\/edge-intel|urlAuditServer|evaluateUrlRulesServer|forensicsScoringServer|blocklistSync/ },
  { name: 'Private URL phishing regex/array leak', regex: /PHISH_PATH_RE|SPOOF_WORD_RE|RISKY_TLDS|BRAND_ALIASES|drainer\|connect-\?wallet/ },
  { name: 'Internal URL phishing scoring delta leak', regex: /fake-subdomain-|brand-lure-|brand-alias-|rdap-ultra-new|mysten-blocklist-hit/ },
  { name: 'MystenLabs blocklist server URL leaked to client', regex: /MystenLabs\/wallet_blocklist\/main\/blocklists/ },
  { name: 'Private API key / env binding name leak', regex: /TIDE_API_KEY|INODRA_API_KEY|CLOUDFLARE_API_TOKEN|indr_pat_|tide_live_|tide_test_|suiprivkey1/ },
];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

if (!fs.existsSync(DIST_DIR)) {
  console.error('ZERO-RULE-LEAK FAILED: apps/web/dist does not exist. Run npm run build:web first.');
  process.exit(1);
}

const files = walk(DIST_DIR);
const failures = [];
let forensicsWorkerBytes = 0;

for (const file of files) {
  const rel = path.relative(DIST_DIR, file).replace(/\\/g, '/');
  if (rel.endsWith('.map')) {
    failures.push(`${rel}: forbidden sourcemap file shipped in dist/`);
    continue;
  }
  if (/forensics\.worker-.*\.js$/i.test(rel)) {
    forensicsWorkerBytes = fs.statSync(file).size;
  }
  if (!/\.(js|mjs|cjs|html|wasm)$/i.test(rel)) continue;
  const text = rel.endsWith('.wasm')
    ? fs.readFileSync(file).toString('latin1')
    : fs.readFileSync(file, 'utf8');
  for (const rule of FORBIDDEN_BUNDLE_PATTERNS) {
    if (rule.regex.test(text)) {
      failures.push(`${rel}: ${rule.name} (matched ${rule.regex})`);
    }
  }
}

if (forensicsWorkerBytes > 250 * 1024) {
  failures.push(
    `forensics.worker bundle is ${(forensicsWorkerBytes / 1024).toFixed(1)} KB (> 250 KB cap — root sui-engine barrel leak!)`,
  );
}

if (failures.length > 0) {
  console.error(`ZERO-RULE-LEAK FAILED (${failures.length} issue(s)):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(
  `ZERO-RULE-LEAK PASSED — ${files.length} dist files scanned, 0 rule/secret/map leaks` +
    (forensicsWorkerBytes ? `, forensics.worker=${(forensicsWorkerBytes / 1024).toFixed(1)} KB` : ''),
);
