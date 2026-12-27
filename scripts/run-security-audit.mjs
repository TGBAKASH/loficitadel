#!/usr/bin/env node
/**
 * GLACIER — Local-First Official-Org Security & Hygiene Audit Runner
 *
 * Strictly uses official, open-source, telemetry-disabled tools:
 *   - Built-in: scripts/secret-scan.mjs, scripts/no-fake-fallbacks-check.mjs, scripts/verify-zero-rule-leak.mjs
 *   - npm devDeps: npm audit --audit-level=high, knip
 *   - Optional local binaries (auto-detected if installed on PATH, zero telemetry):
 *       gitleaks (MIT, local), osv-scanner (Apache-2.0, package versions only),
 *       trivy --offline-scan (Apache-2.0), semgrep --metrics=off (LGPL-2.1)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const isWin = process.platform === 'win32';
const strictMode = process.argv.includes('--strict');
const outJsonIdx = process.argv.indexOf('--json-out');
const outJsonPath = outJsonIdx !== -1 ? process.argv[outJsonIdx + 1] : null;

function run(label, cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: opts.shell ?? isWin,
    env: {
      ...process.env,
      SEMGREP_SEND_METRICS: 'off',
      TRIVY_SKIP_UPDATE_CHECK: 'true',
      TRIVY_DISABLE_TELEMETRY: 'true',
      ...(opts.env ?? {}),
    },
    timeout: opts.timeoutMs ?? 120_000,
  });
  const ok = res.status === 0;
  const output = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim();
  return { label, cmd: `${cmd} ${args.join(' ')}`, status: res.status ?? -1, ok, output: output.slice(0, 4000) };
}

function hasBinary(bin) {
  const probe = spawnSync(isWin ? 'where' : 'which', [bin], { encoding: 'utf8', shell: false });
  return probe.status === 0;
}

const results = [];

console.log('=== GLACIER Trusted Local Security Audit ===');
results.push(run('secret-scan', 'node', ['scripts/secret-scan.mjs'], { shell: false }));
results.push(run('no-fake-fallbacks', 'node', ['scripts/no-fake-fallbacks-check.mjs'], { shell: false }));

if (fs.existsSync(path.join(ROOT, 'scripts/verify-zero-rule-leak.mjs')) && fs.existsSync(path.join(ROOT, 'apps/web/dist'))) {
  results.push(run('zero-rule-leak', 'node', ['scripts/verify-zero-rule-leak.mjs'], { shell: false }));
} else {
  results.push({ label: 'zero-rule-leak', cmd: 'node scripts/verify-zero-rule-leak.mjs', status: -2, ok: true, skipped: true, output: 'Skipped (build apps/web/dist first).' });
}

results.push(run('npm-audit-high', 'npm', ['audit', '--audit-level=high']));
results.push(run('knip-dead-code', 'npx', ['knip', '--no-exit-code']));

// Optional verified local-only official binaries
const optionalChecks = [
  { bin: 'gitleaks', label: 'gitleaks-git', args: ['git', '--redact', '--no-banner'] },
  { bin: 'osv-scanner', label: 'osv-scanner', args: ['scan', '--recursive', '.'] },
  { bin: 'trivy', label: 'trivy-config-offline', args: ['config', '--offline-scan', '--skip-version-check', '--severity', 'HIGH,CRITICAL', '.'] },
  {
    bin: 'semgrep',
    label: 'semgrep-local-metrics-off',
    args: ['--metrics=off', '--config', '.semgrep/glacier-invariants.yml', '--config', '.semgrep/glacier-move.yml', '--error', '.'],
  },
];

for (const chk of optionalChecks) {
  if (hasBinary(chk.bin)) {
    results.push(run(chk.label, chk.bin, chk.args, { shell: false }));
  } else {
    results.push({
      label: chk.label,
      cmd: `${chk.bin} ${chk.args.join(' ')}`,
      status: -2,
      ok: true,
      skipped: true,
      output: `${chk.bin} not installed locally (skipped — install from official org release when ready).`,
    });
  }
}

for (const r of results) {
  const tag = r.skipped ? 'SKIP' : r.ok ? 'PASS' : 'FAIL';
  console.log(`[${tag}] ${r.label} (exit=${r.status})`);
  if (!r.ok && r.output) {
    console.log(r.output.split(/\r?\n/).slice(0, 12).map((l) => `   ${l}`).join('\n'));
  }
}

if (outJsonPath) {
  const absOut = path.resolve(ROOT, outJsonPath);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
  console.log(`Audit JSON written to ${absOut}`);
}

const failures = results.filter((r) => !r.ok && !r.skipped);
if (strictMode && failures.length > 0) {
  process.exit(1);
}
process.exit(failures.some((f) => ['secret-scan', 'no-fake-fallbacks', 'zero-rule-leak'].includes(f.label)) ? 1 : 0);
