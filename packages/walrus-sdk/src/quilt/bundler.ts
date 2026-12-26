import type { QuiltFileEntry, QuiltManifest } from '@lofi-citadel/shared-types';
import { sha256Hex as syncSha256Hex } from '@lofi-citadel/math-physics';

/**
 * Hardened Multi-file Walrus Quilt Archive bundler/unpacker with strict schema,
 * path-traversal blocking, non-overlapping range checks, and constant-time root SHA-256 verification.
 */

export interface QuiltInputFile {
  path: string;
  mimeType: string;
  bytes: Uint8Array;
}

const QUILT_MAGIC = new Uint8Array([0x4c, 0x51, 0x55, 0x49, 0x4c, 0x54, 0x30, 0x31]); // "LQUILT01"
const MAX_QUILT_FILES = 64;
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

function constantTimeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function sanitizeQuiltPath(raw: string): string {
  const cleaned = raw.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.length > 255) {
    throw new Error(`Invalid Quilt file path length: "${raw.slice(0, 32)}"`);
  }
  if (cleaned.includes('\\') || cleaned.includes('\0')) {
    throw new Error(`Invalid characters in Quilt file path: "${cleaned}"`);
  }
  const segments = cleaned.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    throw new Error(`Path traversal rejected in Quilt file path: "${cleaned}"`);
  }
  return cleaned;
}

function computeCanonicalRootSha256(entries: readonly QuiltFileEntry[]): string {
  const canonical = JSON.stringify(entries.map((e) => [e.path, e.mimeType, e.byteSize, e.sha256]));
  return syncSha256Hex(new TextEncoder().encode(canonical));
}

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
  // Neutralize active-content formats (SVG/HTML/JS) to prevent stored XSS when opened.
  if (lower.endsWith('.svg') || lower.endsWith('.html') || lower.endsWith('.htm')) {
    return 'application/octet-stream';
  }
  if (lower.endsWith('.glb')) return 'model/gltf-binary';
  return 'application/octet-stream';
}

export function packQuilt(title: string, files: readonly QuiltInputFile[]): {
  manifest: QuiltManifest;
  archiveBytes: Uint8Array;
} {
  if (files.length === 0) throw new Error('Quilt archive requires at least one file.');
  if (files.length > MAX_QUILT_FILES) throw new Error(`Quilt archive supports up to ${MAX_QUILT_FILES} files.`);

  const entries: QuiltFileEntry[] = [];
  const seenPaths = new Set<string>();
  let offset = 0;
  for (const f of files) {
    const safePath = sanitizeQuiltPath(f.path);
    if (seenPaths.has(safePath)) throw new Error(`Duplicate Quilt file path: "${safePath}"`);
    seenPaths.add(safePath);
    if (offset + f.bytes.byteLength > MAX_ARCHIVE_BYTES) {
      throw new Error('Quilt archive exceeds 64 MB safety cap.');
    }
    const rawMime = f.mimeType || sniffMimeType(safePath, f.bytes);
    const safeMime = /svg|html|javascript/i.test(rawMime) ? 'application/octet-stream' : rawMime;
    entries.push({
      path: safePath,
      mimeType: safeMime,
      byteSize: f.bytes.byteLength,
      offset,
      sha256: syncSha256Hex(f.bytes),
    });
    offset += f.bytes.byteLength;
  }

  const rootSha256 = computeCanonicalRootSha256(entries);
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
  if (archiveBytes.byteLength > MAX_ARCHIVE_BYTES) {
    throw new Error('Archive exceeds 64 MB safety cap.');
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
  if (manifestLen === 0 || manifestLen > MAX_MANIFEST_BYTES) {
    throw new Error('Quilt manifest length out of safe bounds.');
  }
  const manifestStart = QUILT_MAGIC.byteLength + 4;
  const payloadStart = manifestStart + manifestLen;
  if (payloadStart > archiveBytes.byteLength) {
    throw new Error('Truncated Quilt manifest.');
  }

  const parsed = JSON.parse(
    new TextDecoder().decode(archiveBytes.subarray(manifestStart, payloadStart)),
  ) as Partial<QuiltManifest>;
  if (
    parsed.version !== 1 ||
    !Array.isArray(parsed.entries) ||
    parsed.entries.length === 0 ||
    parsed.entries.length > MAX_QUILT_FILES ||
    typeof parsed.rootSha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(parsed.rootSha256)
  ) {
    throw new Error('Malformed Quilt manifest schema.');
  }

  const manifest = parsed as QuiltManifest;
  const payloadLen = archiveBytes.byteLength - payloadStart;
  const sortedEntries = [...manifest.entries].sort((a, b) => a.offset - b.offset);
  const seenPaths = new Set<string>();
  let cursor = 0;
  for (const entry of sortedEntries) {
    const safePath = sanitizeQuiltPath(entry.path);
    if (seenPaths.has(safePath)) throw new Error(`Duplicate Quilt entry path: "${safePath}"`);
    seenPaths.add(safePath);
    if (
      !Number.isInteger(entry.offset) ||
      !Number.isInteger(entry.byteSize) ||
      entry.offset < cursor ||
      entry.byteSize < 0 ||
      entry.offset + entry.byteSize > payloadLen
    ) {
      throw new Error(`Overlapping or out-of-bounds range for Quilt entry "${safePath}".`);
    }
    if (typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256)) {
      throw new Error(`Invalid SHA-256 digest for Quilt entry "${safePath}".`);
    }
    cursor = entry.offset + entry.byteSize;
  }

  const expectedRoot = computeCanonicalRootSha256(manifest.entries);
  if (!constantTimeEqualStr(expectedRoot, manifest.rootSha256)) {
    throw new Error('Quilt manifest rootSha256 verification failed.');
  }

  const files: QuiltInputFile[] = [];
  for (const entry of manifest.entries) {
    const safePath = sanitizeQuiltPath(entry.path);
    const start = payloadStart + entry.offset;
    const slice = archiveBytes.slice(start, start + entry.byteSize);
    const actualHash = syncSha256Hex(slice);
    if (!constantTimeEqualStr(actualHash, entry.sha256)) {
      throw new Error(`Quilt integrity error on "${safePath}": SHA-256 mismatch.`);
    }
    const safeMime = /svg|html|javascript/i.test(entry.mimeType)
      ? 'application/octet-stream'
      : entry.mimeType;
    files.push({
      path: safePath,
      mimeType: safeMime,
      bytes: slice,
    });
  }
  return { manifest, files };
}
