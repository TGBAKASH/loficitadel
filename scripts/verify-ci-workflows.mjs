#!/usr/bin/env node
/**
 * GLACIER — CI Supply-Chain Pinning Verifier
 * Fails if any `uses:` action reference in `.github/workflows/*.yml` is NOT
 * pinned to an immutable 40-character hexadecimal commit SHA.
 */
import fs from 'node:fs';
import path from 'node:path';

const WF_DIR = path.resolve(process.cwd(), '.github/workflows');
const PINNED_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*@[0-9a-f]{40}$/;

const files = fs.readdirSync(WF_DIR).filter((f) => /\.ya?ml$/i.test(f)).sort();
const failures = [];
let checked = 0;

for (const file of files) {
  const lines = fs.readFileSync(path.join(WF_DIR, file), 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    const m = /^\s*(?:-\s*)?uses:\s*([^\s#]+)/.exec(line);
    if (!m) return;
    const ref = m[1].replace(/^['"]|['"]$/g, '');
    if (ref.startsWith('./')) return; // local action
    checked += 1;
    if (!PINNED_RE.test(ref)) {
      failures.push(`${file}:${idx + 1}: unpinned action "${ref}" (must be 40-char commit SHA)`);
    }
  });
}

if (failures.length > 0) {
  console.error(`CI-PIN-CHECK FAILED (${failures.length} issue(s)):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(`CI-PIN-CHECK PASSED — ${checked} action ref(s) across ${files.length} workflow(s) pinned to 40-char SHAs.`);
