#!/usr/bin/env node
/**
 * LOFI CITADEL — Genuine Non-Blank, Non-Comment LOC Auditor
 * Walks all monorepo modules and reports exact source/test/doc/infra counts.
 * Zero dependency external packages; runs on Node 20+.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.turbo',
  'coverage',
  'playwright-report',
  'test-results',
  '__pycache__',
  '.pytest_cache',
  '.venv',
  'venv',
  'renders',
  'cache',
  'data',
]);

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.css',
  '.glsl',
  '.vert',
  '.frag',
  '.py',
  '.move',
  '.sql',
  '.sh',
  '.nft',
  '.service',
  '.caddy',
  '.toml',
  '.json',
  '.yml',
  '.yaml',
  '.md',
]);

const SKIP_FILES = new Set(['package-lock.json', 'lofi_citadel_master_plan.md']);

function countNonBlankLines(content, ext) {
  const lines = content.split(/\r?\n/);
  let total = lines.length;
  if (total > 0 && lines[total - 1] === '') total -= 1;
  let code = 0;
  let inBlockComment = false;

  const isCLike = new Set([
    '.ts',
    '.tsx',
    '.mts',
    '.cts',
    '.js',
    '.jsx',
    '.mjs',
    '.cjs',
    '.css',
    '.glsl',
    '.vert',
    '.frag',
    '.move',
  ]).has(ext);
  const isHashComment = new Set(['.py', '.sh', '.nft', '.service', '.toml', '.yml', '.yaml', '.caddy']).has(ext);

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (isCLike) {
      if (inBlockComment) {
        if (line.includes('*/')) {
          inBlockComment = false;
          const after = line.slice(line.indexOf('*/') + 2).trim();
          if (after && !after.startsWith('//')) code += 1;
        }
        continue;
      }
      if (line.startsWith('//')) continue;
      if (line.startsWith('/*')) {
        if (!line.includes('*/')) {
          inBlockComment = true;
        } else {
          const after = line.slice(line.indexOf('*/') + 2).trim();
          if (after && !after.startsWith('//')) code += 1;
        }
        continue;
      }
      code += 1;
    } else if (isHashComment) {
      if (line.startsWith('#')) continue;
      code += 1;
    } else if (ext === '.sql') {
      if (line.startsWith('--')) continue;
      code += 1;
    } else {
      code += 1;
    }
  }
  return { total, code };
}

function classifyBucket(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  const parts = norm.split('/');
  if (parts.length === 1) return 'root';
  if (parts[0] === 'packages' && parts[1]) return `packages/${parts[1]}`;
  if (parts[0] === 'services' && parts[1]) return `services/${parts[1]}`;
  if (parts[0] === 'apps' && parts[1]) {
    if (parts[2] === 'src' && parts[3]) return `apps/${parts[1]}/src/${parts[3]}`;
    return `apps/${parts[1]}`;
  }
  if (parts[0] === 'move' && parts[1]) return `move/${parts[1]}`;
  if (parts[0] === 'tools' && parts[1]) return `tools/${parts[1]}`;
  if (parts[0] === 'tests' && parts[1]) return `tests/${parts[1]}`;
  if (parts[0] === 'infra') return 'infra';
  if (parts[0] === 'docs') return 'docs';
  if (parts[0] === 'scripts') return 'scripts';
  return parts[0];
}

function walk(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, results);
    } else if (entry.isFile()) {
      if (SKIP_FILES.has(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!CODE_EXTENSIONS.has(ext) && !entry.name.endsWith('.service')) continue;
      results.push(full);
    }
  }
  return results;
}

const files = walk(ROOT);
const buckets = new Map();
let grandFiles = 0;
let grandTotal = 0;
let grandCode = 0;

for (const file of files) {
  const rel = path.relative(ROOT, file);
  const ext = path.extname(file).toLowerCase();
  const content = fs.readFileSync(file, 'utf8');
  const { total, code } = countNonBlankLines(content, ext);
  const bucket = classifyBucket(rel);
  const prev = buckets.get(bucket) ?? { files: 0, total: 0, code: 0 };
  prev.files += 1;
  prev.total += total;
  prev.code += code;
  buckets.set(bucket, prev);
  grandFiles += 1;
  grandTotal += total;
  grandCode += code;
}

const sorted = [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0]));
const asJson = process.argv.includes('--json');

if (asJson) {
  console.log(
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        totals: { files: grandFiles, totalLines: grandTotal, nonBlankCodeLines: grandCode },
        buckets: Object.fromEntries(sorted),
      },
      null,
      2,
    ),
  );
} else {
  console.log('LOFI CITADEL — Modular LOC Audit (excluding blank/comment-only lines & lockfiles)');
  console.log('='.repeat(82));
  console.log(
    `${'Module'.padEnd(36)} ${'Files'.padStart(7)} ${'Total Lines'.padStart(14)} ${'Code LOC'.padStart(14)}`,
  );
  console.log('-'.repeat(82));
  for (const [bucket, stats] of sorted) {
    console.log(
      `${bucket.padEnd(36)} ${String(stats.files).padStart(7)} ${String(stats.total).padStart(14)} ${String(stats.code).padStart(14)}`,
    );
  }
  console.log('='.repeat(82));
  console.log(
    `${'TOTAL'.padEnd(36)} ${String(grandFiles).padStart(7)} ${String(grandTotal).padStart(14)} ${String(grandCode).padStart(14)}`,
  );
}

const minArgIdx = process.argv.indexOf('--min');
if (minArgIdx !== -1) {
  const minLoc = Number(process.argv[minArgIdx + 1]);
  if (Number.isFinite(minLoc) && grandTotal < minLoc) {
    console.error(`ERROR: Total lines ${grandTotal} is below threshold ${minLoc}`);
    process.exit(1);
  }
}
