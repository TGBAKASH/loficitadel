#!/usr/bin/env node
/**
 * LOFI CITADEL — Static Secret & Credential Scanner
 * Blocks accidental commit of private keys, Sui keystores, bearer tokens, or mnemonics.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const STRICT_ALL = process.argv.includes('--strict-all');

function isGitIgnoredAndUntracked(relPath) {
  if (STRICT_ALL) return false;
  try {
    // Never treat a tracked file as ignored even if it matches .gitignore.
    const tracked = execFileSync('git', ['ls-files', '--error-unmatch', relPath], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    void tracked;
    return false;
  } catch {
    // Not tracked — now check whether .gitignore excludes it cleanly.
  }
  try {
    execFileSync('git', ['check-ignore', '-q', '--', relPath], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    return true;
  } catch {
    return false;
  }
}

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'target',
  '.turbo',
  'coverage',
  'playwright-report',
  'test-results',
  '__pycache__',
  '.pytest_cache',
  'renders',
  'cache',
  'data',
]);

const FORBIDDEN_FILENAMES = [
  /^\.env$/i,
  /^\.env\.(?!example$)/i,
  /\.keystore$/i,
  /\.pem$/i,
  /\.key$/i,
  /^id_rsa$/i,
  /^id_ed25519$/i,
];

const SECRET_PATTERNS = [
  { name: 'Sui Bech32 Private Key', regex: /\bsuiprivkey1[0-9a-z]{40,}\b/g },
  { name: 'PEM Private Key Header', regex: /-----BEGIN (?:RSA |EC |OPENSSH |ED25519 )?PRIVATE KEY-----/g },
  { name: 'OpenAI Live API Key', regex: /\bsk-[A-Za-z0-9]{32,}\b/g },
  { name: 'GitHub PAT', regex: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/g },
  { name: 'Google API Key', regex: /\bAIza[0-9A-Za-z\-_]{35}\b/g },
  { name: 'AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'Slack Token', regex: /\bxox[baprs]-[0-9A-Za-z-]{24,}\b/g },
  { name: 'Telegram Bot Token', regex: /\b\d{9,10}:[A-Za-z0-9_-]{35}\b/g },
  { name: 'Anthropic API Key', regex: /\bsk-ant-api[0-9A-Za-z\-_]{40,}\b/g },
  { name: 'OpenAI Project Key', regex: /\bsk-proj-[A-Za-z0-9\-_]{32,}\b/g },
  { name: 'npm Automation Token', regex: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: 'GitLab Personal Access Token', regex: /\bglpat-[A-Za-z0-9\-_]{20,}\b/g },
  { name: 'Discord Webhook URL', regex: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9\-_]{30,}/g },
  { name: 'Inodra PAT', regex: /\bindr_pat_[A-Za-z0-9_-]{32,}\b/g },
  { name: 'Tide API Key', regex: /\btide_(?:live|test)_[A-Za-z0-9_-]{24,}\b/g },
  { name: 'Gemini AQ Token', regex: /\bAQ\.[A-Za-z0-9_-]{32,}\b/g },
  { name: 'npmrc Auth Token', regex: /_authToken\s*=\s*(?!\$\{)[^\s]+/g },
];

const BINARY_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.woff',
  '.woff2',
  '.glb',
  '.gltf',
  '.ktx2',
  '.hdr',
  '.bin',
  '.mp4',
  '.webm',
  '.zip',
  '.gz',
  '.sqlite',
  '.db',
  '.pdf',
]);

const findings = [];
const ignoredLocalFindings = [];

function recordFinding(rel, line, rule) {
  if (isGitIgnoredAndUntracked(rel)) {
    ignoredLocalFindings.push({ file: rel, line, rule });
  } else {
    findings.push({ file: rel, line, rule });
  }
}

function scanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      scanDir(full);
      continue;
    }
    if (!entry.isFile()) continue;

    for (const pattern of FORBIDDEN_FILENAMES) {
      if (pattern.test(entry.name)) {
        recordFinding(rel, 0, `Forbidden file name (${pattern})`);
      }
    }

    const ext = path.extname(entry.name).toLowerCase();
    if (BINARY_EXTS.has(ext) || entry.name === 'package-lock.json') continue;

    let content = '';
    try {
      const stat = fs.statSync(full);
      if (stat.size > 2 * 1024 * 1024) continue;
      content = fs.readFileSync(full, 'utf8');
    } catch {
      continue;
    }

    if (entry.name === 'secret-scan.mjs') continue;

    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      if (line.includes('secret-scan:allow-placeholder')) continue;
      for (const { name, regex } of SECRET_PATTERNS) {
        regex.lastIndex = 0;
        if (regex.test(line)) {
          recordFinding(rel, i + 1, name);
        }
      }
    }
  }
}

scanDir(ROOT);

if (findings.length > 0) {
  console.error(`SECRET SCAN FAILED — ${findings.length} potential secret(s) detected in tracked/committable files:`);
  for (const f of findings) {
    console.error(`  - ${f.file}${f.line ? `:${f.line}` : ''} [${f.rule}]`);
  }
  process.exit(1);
}

if (ignoredLocalFindings.length > 0) {
  console.log(
    `SECRET SCAN PASSED — 0 secrets in tracked/committable files (${ignoredLocalFindings.length} finding(s) strictly in gitignored local file(s): ${[...new Set(ignoredLocalFindings.map((f) => f.file))].join(', ')}).`,
  );
} else {
  console.log('SECRET SCAN PASSED — zero private keys, keystores, or API tokens found.');
}
