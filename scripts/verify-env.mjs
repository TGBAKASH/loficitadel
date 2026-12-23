#!/usr/bin/env node
/**
 * LOFI CITADEL — Environment & Toolchain Preflight Verifier
 * Checks Node, npm, Python, Blender, Sui CLI, and required Python packages.
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';

function probe(cmd, args = ['--version']) {
  try {
    const out = execFileSync(cmd, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 8000,
    });
    return { ok: true, detail: out.trim().split(/\r?\n/)[0] ?? 'ok' };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message.split(/\r?\n/)[0] ?? 'missing' : 'missing' };
  }
}

function probeNpm() {
  try {
    const out = execSync('npm -v', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 8000 });
    return { ok: true, detail: out.trim().split(/\r?\n/)[0] ?? 'ok' };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message.split(/\r?\n/)[0] ?? 'missing' : 'missing' };
  }
}

function findBlender() {
  const candidates = [
    'blender',
    'C:\\Program Files\\Blender Foundation\\Blender 4.2\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.3\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.1\\blender.exe',
    '/usr/bin/blender',
    '/usr/local/bin/blender',
  ];
  for (const bin of candidates) {
    if (bin !== 'blender' && !fs.existsSync(bin)) continue;
    const res = probe(bin, ['--version']);
    if (res.ok) return { bin, ...res };
  }
  return { bin: 'blender', ok: false, detail: 'not installed' };
}

const checks = [
  { name: 'Node.js', required: true, ...probe('node', ['-v']) },
  { name: 'npm', required: true, ...probeNpm() },
  { name: 'Git', required: true, ...probe('git', ['--version']) },
  { name: 'Python', required: true, ...probe(process.platform === 'win32' ? 'python' : 'python3', ['--version']) },
  { name: 'Blender 4.x', required: false, ...findBlender() },
  { name: 'Sui CLI', required: false, ...probe('sui', ['--version']) },
];

const nodeMajor = Number(process.versions.node.split('.')[0]);
console.log('LOFI CITADEL — Environment Verification');
console.log('-'.repeat(72));
let failed = false;
for (const c of checks) {
  const status = c.ok ? 'OK  ' : c.required ? 'FAIL' : 'OPT ';
  console.log(`[${status}] ${c.name.padEnd(16)} ${c.detail}`);
  if (!c.ok && c.required) failed = true;
}

if (nodeMajor < 20) {
  console.error(`[FAIL] Node.js 20+ required (found ${process.versions.node})`);
  failed = true;
}

const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
for (const mod of ['fastapi', 'uvicorn', 'pydantic', 'httpx', 'pytest', 'numpy', 'PIL']) {
  const res = probe(pyCmd, ['-c', `import ${mod}; print(getattr(${mod}, '__version__', 'installed'))`]);
  console.log(`[${res.ok ? 'OK  ' : 'OPT '}] py:${mod.padEnd(13)} ${res.detail}`);
}

console.log('-'.repeat(72));
if (failed) {
  console.error('Environment preflight failed.');
  process.exit(1);
}
console.log('Environment preflight passed.');
