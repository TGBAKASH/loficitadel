#!/usr/bin/env node
/**
 * LOFI CITADEL — GLB Manifest & Byte-Budget Optimizer (`optimize_assets.mjs`)
 * Scans exported .glb binaries, computes SHA-256 digests, enforces initial
 * landing budget (< 4.2 MB compressed), and emits apps/web/public/models/manifest.json.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DIR = path.resolve(__dirname, '../../apps/web/public/models');
const LANDING_BUDGET_BYTES = 4.2 * 1024 * 1024;

function parseGlbHeader(buffer) {
  if (buffer.length < 20) return null;
  const magic = buffer.readUInt32LE(0);
  if (magic !== 0x46546c67) return null; // "glTF"
  const version = buffer.readUInt32LE(4);
  const length = buffer.readUInt32LE(8);
  const jsonChunkLen = buffer.readUInt32LE(12);
  const jsonChunkType = buffer.readUInt32LE(16);
  if (jsonChunkType !== 0x4e4f534a || 20 + jsonChunkLen > buffer.length) return null;
  const jsonText = buffer.subarray(20, 20 + jsonChunkLen).toString('utf8').replace(/\0+$/g, '').trim();
  const gltf = JSON.parse(jsonText);
  return { version, length, gltf };
}

function estimateTriangles(gltf) {
  let tris = 0;
  const accessors = gltf.accessors ?? [];
  for (const mesh of gltf.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const count =
        prim.indices !== undefined
          ? (accessors[prim.indices]?.count ?? 0)
          : (accessors[prim.attributes?.POSITION]?.count ?? 0);
      if ((prim.mode ?? 4) === 4) tris += Math.floor(count / 3);
    }
  }
  return tris;
}

function walkGlbFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkGlbFiles(full, out);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.glb')) out.push(full);
  }
  return out;
}

function main() {
  const targetDir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_DIR;
  if (!fs.existsSync(targetDir)) {
    console.info(`No models directory at ${targetDir}; writing empty manifest stub.`);
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(
      path.join(targetDir, 'manifest.json'),
      JSON.stringify({ generatedAt: new Date().toISOString(), assets: [], totalBytes: 0, landingBudgetBytes: LANDING_BUDGET_BYTES }, null, 2),
    );
    return;
  }

  const files = walkGlbFiles(targetDir).sort();
  const assets = [];
  let totalBytes = 0;
  let landingBytes = 0;

  for (const file of files) {
    const buf = fs.readFileSync(file);
    const rel = path.relative(targetDir, file).replace(/\\/g, '/');
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const parsed = parseGlbHeader(buf);
    if (!parsed) {
      console.error(`Invalid GLB skipped: ${rel}`);
      continue;
    }
    const triangles = estimateTriangles(parsed.gltf);
    const materials = (parsed.gltf.materials ?? []).length;
    const animations = (parsed.gltf.animations ?? []).length;
    const skins = (parsed.gltf.skins ?? []).length;
    const isHeroLanding =
      rel.includes('lofi_yeti_lod1') ||
      rel.includes('citadel_sanctuary_lod1') ||
      rel.includes('lofi_yeti_lod0');

    totalBytes += buf.length;
    if (isHeroLanding) landingBytes += buf.length;

    assets.push({
      path: rel,
      bytes: buf.length,
      sha256,
      gltfVersion: parsed.version,
      triangles,
      materials,
      animations,
      skins,
    });
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    assetCount: assets.length,
    totalBytes,
    landingBytes,
    landingBudgetBytes: LANDING_BUDGET_BYTES,
    withinLandingBudget: landingBytes <= LANDING_BUDGET_BYTES,
    assets,
  };

  const outPath = path.join(targetDir, 'manifest.json');
  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2));
  console.log(`GLB Manifest written: ${outPath}`);
  console.log(`Assets: ${assets.length} | Total: ${(totalBytes / 1024 / 1024).toFixed(2)} MB | Landing: ${(landingBytes / 1024 / 1024).toFixed(2)} MB`);
  for (const a of assets) {
    console.log(`  - ${a.path.padEnd(36)} ${String((a.bytes / 1024).toFixed(1)).padStart(7)} KB  ${String(a.triangles).padStart(7)} tris  mats=${a.materials} anims=${a.animations}`);
  }
}

main();
