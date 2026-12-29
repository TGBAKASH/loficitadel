import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const distDir = path.resolve(process.cwd(), 'apps/web/dist');
if (!fs.existsSync(distDir)) {
  console.error(`[build-manifest] Missing dist dir: ${distDir}`);
  process.exit(1);
}

let commitSha = 'unknown';
try {
  commitSha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
} catch {
  // leave unknown outside git checkout
}
if (!commitSha || commitSha === 'unknown') {
  const ciSha = (process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA || '').trim();
  if (ciSha) commitSha = ciSha.slice(0, 7);
}

const files = {};
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(js|mjs|css|wasm|html)$/i.test(entry.name)) continue;
    if (entry.name === 'build-manifest.json') continue;
    const rel = path.relative(distDir, full).replace(/\\/g, '/');
    const buf = fs.readFileSync(full);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    files[rel] = { bytes: buf.byteLength, sha256 };
  }
};
walk(distDir);

const manifest = {
  schema: 'glacier-build-manifest/v1',
  commitSha,
  generatedAtIso: new Date().toISOString(),
  fileCount: Object.keys(files).length,
  note: 'Verify downloaded JS/CSS/WASM SHA-256 digests against this manifest or deploy the immutable Walrus Sites mirror for off-Cloudflare JS integrity.',
  files,
};

const outPath = path.join(distDir, 'build-manifest.json');
fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2), 'utf8');
console.log(`[build-manifest] Wrote ${outPath} (${manifest.fileCount} files, commit=${commitSha})`);
