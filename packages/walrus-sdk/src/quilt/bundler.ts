import type { QuiltFileEntry, QuiltManifest } from '@lofi-citadel/shared-types';
import { sha256Hex as syncSha256Hex } from '@lofi-citadel/math-physics';

/**
 * Multi-file Walrus Quilt Archive bundler/unpacker with SHA-256 manifest verification.
 */

export interface QuiltInputFile {
  path: string;
  mimeType: string;
  bytes: Uint8Array;
}

const QUILT_MAGIC = new Uint8Array([0x4c, 0x51, 0x55, 0x49, 0x4c, 0x54, 0x30, 0x31]); // "LQUILT01"

export function sniffMimeType(fileName: string, bytes: Uint8Array): string {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif';
  }
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'application/pdf';
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.md')) return 'text/markdown';
  if (lower.endsWith('.move')) return 'text/x-move';
  if (lower.endsWith('.txt') || lower.endsWith('.csv')) return 'text/plain';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.glb')) return 'model/gltf-binary';
  return 'application/octet-stream';
}

export function packQuilt(title: string, files: readonly QuiltInputFile[]): {
  manifest: QuiltManifest;
  archiveBytes: Uint8Array;
} {
  if (files.length === 0) throw new Error('Quilt archive requires at least one file.');
  if (files.length > 64) throw new Error('Quilt archive supports up to 64 files.');

  const entries: QuiltFileEntry[] = [];
  let offset = 0;
  for (const f of files) {
    entries.push({
      path: f.path.replace(/^\/+/, '').slice(0, 255),
      mimeType: f.mimeType || sniffMimeType(f.path, f.bytes),
      byteSize: f.bytes.byteLength,
      offset,
      sha256: syncSha256Hex(f.bytes),
    });
    offset += f.bytes.byteLength;
  }

  const rootSha256 = syncSha256Hex(
    new TextEncoder().encode(entries.map((e) => `${e.path}:${e.sha256}`).join('|')),
  );
  const manifest: QuiltManifest = {
    version: 1,
    quiltId: `quilt_${rootSha256.slice(0, 16)}`,
    title: title.slice(0, 140),
    createdAtIso: new Date().toISOString(),
    totalBytes: offset,
    entries,
    rootSha256,
  };

  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const archive = new Uint8Array(QUILT_MAGIC.byteLength + 4 + manifestBytes.byteLength + offset);
  archive.set(QUILT_MAGIC, 0);
  new DataView(archive.buffer).setUint32(QUILT_MAGIC.byteLength, manifestBytes.byteLength, true);
  archive.set(manifestBytes, QUILT_MAGIC.byteLength + 4);

  let writePtr = QUILT_MAGIC.byteLength + 4 + manifestBytes.byteLength;
  for (const f of files) {
    archive.set(f.bytes, writePtr);
    writePtr += f.bytes.byteLength;
  }
  return { manifest, archiveBytes: archive };
}

export function unpackQuilt(archiveBytes: Uint8Array): {
  manifest: QuiltManifest;
  files: QuiltInputFile[];
} {
  if (archiveBytes.byteLength < QUILT_MAGIC.byteLength + 4) {
    throw new Error('Archive too small to be a valid Quilt bundle.');
  }
  for (let i = 0; i < QUILT_MAGIC.byteLength; i += 1) {
    if (archiveBytes[i] !== QUILT_MAGIC[i]) {
      throw new Error('Invalid Quilt magic bytes.');
    }
  }
  const manifestLen = new DataView(
    archiveBytes.buffer,
    archiveBytes.byteOffset,
    archiveBytes.byteLength,
  ).getUint32(QUILT_MAGIC.byteLength, true);
  const manifestStart = QUILT_MAGIC.byteLength + 4;
  const payloadStart = manifestStart + manifestLen;
  const manifest = JSON.parse(
    new TextDecoder().decode(archiveBytes.subarray(manifestStart, payloadStart)),
  ) as QuiltManifest;

  const files: QuiltInputFile[] = [];
  for (const entry of manifest.entries) {
    const start = payloadStart + entry.offset;
    const slice = archiveBytes.slice(start, start + entry.byteSize);
    const actualHash = syncSha256Hex(slice);
    if (actualHash !== entry.sha256) {
      throw new Error(`Quilt integrity error on "${entry.path}": SHA-256 mismatch.`);
    }
    files.push({
      path: entry.path,
      mimeType: entry.mimeType,
      bytes: slice,
    });
  }
  return { manifest, files };
}
