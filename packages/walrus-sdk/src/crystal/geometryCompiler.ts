import {
  computeByteEntropy,
  createSeededPrng,
  sha256Hex,
} from '@lofi-citadel/math-physics';
import type { CrystalGeometry, DagEdge } from '@lofi-citadel/shared-types';

/**
 * Deterministic Walrus Blob Analyzer & 3D Cryo-Crystal Geometry Compiler.
 * Maps Blob ID + byte entropy + MIME type into physical PBR/shader parameters.
 */

export function detectPayloadMime(bytes: Uint8Array): string {
  if (bytes.length === 0) return 'application/octet-stream';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'image/jpeg';
  }
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif';
  }
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44) {
    return 'application/pdf';
  }
  if (bytes.length >= 8 && bytes[0] === 0x4c && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x49) {
    return 'application/x-lofi-encrypted-capsule';
  }
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 256)).trim();
  if (head.startsWith('{') || head.startsWith('[')) return 'application/json';
  if (head.startsWith('#') || head.includes('```')) return 'text/markdown';
  if (head.includes('module ') && head.includes('public ')) return 'text/x-move';
  return 'text/plain';
}

export function compileBlobCrystal(
  blobId: string,
  payloadBytes?: Uint8Array,
): CrystalGeometry {
  const safeBytes = payloadBytes && payloadBytes.byteLength > 0
    ? payloadBytes
    : new TextEncoder().encode(`walrus::synthetic::${blobId}`);
  const seedHex = sha256Hex(new TextEncoder().encode(`${blobId}:${safeBytes.byteLength}`));
  const rng = createSeededPrng(seedHex);
  const entropy = computeByteEntropy(safeBytes);
  const detectedMime = payloadBytes && payloadBytes.byteLength > 0
    ? detectPayloadMime(safeBytes)
    : 'application/json';

  const genera: Array<CrystalGeometry['polyhedronGenus']> = [
    'icosahedron',
    'dodecahedron',
    'octa_prism',
    'stellated_core',
  ];
  const paletteByMime: Record<string, [string, string, string]> = {
    'application/json': ['#38BDF8', '#0EA5E9', '#2DD4BF'],
    'application/x-lofi-encrypted-capsule': ['#F59E0B', '#B45309', '#38BDF8'],
    'text/x-move': ['#2DD4BF', '#0D9488', '#38BDF8'],
    'image/png': ['#60A5FA', '#38BDF8', '#EDF4FC'],
    'text/markdown': ['#7DD3FC', '#0284C7', '#2DD4BF'],
  };
  const colors = paletteByMime[detectedMime] ?? ['#38BDF8', '#0EA5E9', '#2DD4BF'];

  const sliverCount = 12 + Math.floor(rng.next() * 12);
  const sliverVectors: Array<[number, number, number]> = [];
  for (let i = 0; i < sliverCount; i += 1) {
    const theta = rng.next() * Math.PI * 2;
    const phi = Math.acos(2 * rng.next() - 1);
    sliverVectors.push([
      Number((Math.sin(phi) * Math.cos(theta)).toFixed(4)),
      Number(Math.cos(phi).toFixed(4)),
      Number((Math.sin(phi) * Math.sin(theta)).toFixed(4)),
    ]);
  }

  return {
    blobId,
    seedHex,
    polyhedronGenus: genera[Math.floor(rng.next() * genera.length)] ?? 'octa_prism',
    subdivisions: entropy.normalizedEntropy > 0.72 ? 2 : 1,
    heightScale: Number((1.1 + entropy.normalizedEntropy * 1.1).toFixed(3)),
    radiusScale: Number((0.85 + rng.next() * 0.55).toFixed(3)),
    primaryColorHex: colors[0],
    secondaryColorHex: colors[1],
    emissiveColorHex: colors[2],
    absorptionDensity: Number((0.7 + entropy.normalizedEntropy * 2.1).toFixed(3)),
    crackDensity: Number((0.18 + entropy.normalizedEntropy * 0.65).toFixed(3)),
    entropyScore: Number(entropy.normalizedEntropy.toFixed(4)),
    orbitalRings: 1 + Math.floor(rng.next() * 4),
    sliverVectors,
    entropyBuckets64: entropy.buckets64.map((v) => Number(v.toFixed(4))),
    detectedMime,
    byteLength: safeBytes.byteLength,
  };
}

export interface CrystalDiffResult {
  addedBytes: number;
  removedBytes: number;
  entropyDelta: number;
  changedKeys: string[];
  similarityScore: number;
  summary: string;
}

export function diffCrystalBlobs(bytesA: Uint8Array, bytesB: Uint8Array): CrystalDiffResult {
  const entA = computeByteEntropy(bytesA);
  const entB = computeByteEntropy(bytesB);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  const minLen = Math.min(bytesA.length, bytesB.length);
  let matching = 0;
  for (let i = 0; i < minLen; i += 1) {
    if (bytesA[i] === bytesB[i]) matching += 1;
  }
  const similarity = maxLen > 0 ? matching / maxLen : 1;

  const changedKeys: string[] = [];
  try {
    const objA = JSON.parse(new TextDecoder().decode(bytesA)) as Record<string, unknown>;
    const objB = JSON.parse(new TextDecoder().decode(bytesB)) as Record<string, unknown>;
    if (objA && objB && typeof objA === 'object' && typeof objB === 'object') {
      const keys = new Set([...Object.keys(objA), ...Object.keys(objB)]);
      for (const k of keys) {
        if (JSON.stringify(objA[k]) !== JSON.stringify(objB[k])) {
          changedKeys.push(k);
        }
      }
    }
  } catch {
    // binary diff mode
  }

  const delta = bytesB.length - bytesA.length;
  return {
    addedBytes: Math.max(0, delta),
    removedBytes: Math.max(0, -delta),
    entropyDelta: Number((entB.normalizedEntropy - entA.normalizedEntropy).toFixed(4)),
    changedKeys,
    similarityScore: Number(similarity.toFixed(4)),
    summary:
      changedKeys.length > 0
        ? `${changedKeys.length} JSON field(s) modified (${(similarity * 100).toFixed(1)}% byte similarity).`
        : `Binary delta ${delta >= 0 ? '+' : ''}${delta} bytes (${(similarity * 100).toFixed(1)}% similarity).`,
  };
}

export interface DagNodeLayout {
  blobId: string;
  depth: number;
  position: [number, number, number];
}

export function layoutDagLineage(edges: readonly DagEdge[]): {
  nodes: DagNodeLayout[];
  hasCycle: boolean;
} {
  const allIds = new Set<string>();
  const children = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const e of edges) {
    allIds.add(e.parentBlobId);
    allIds.add(e.childBlobId);
    const list = children.get(e.parentBlobId) ?? [];
    list.push(e.childBlobId);
    children.set(e.parentBlobId, list);
    inDegree.set(e.childBlobId, (inDegree.get(e.childBlobId) ?? 0) + 1);
    if (!inDegree.has(e.parentBlobId)) inDegree.set(e.parentBlobId, 0);
  }

  const queue: string[] = [];
  const depthMap = new Map<string, number>();
  for (const id of allIds) {
    if ((inDegree.get(id) ?? 0) === 0) {
      queue.push(id);
      depthMap.set(id, 0);
    }
  }

  let visited = 0;
  while (queue.length > 0) {
    const curr = queue.shift()!;
    visited += 1;
    const d = depthMap.get(curr) ?? 0;
    for (const next of children.get(curr) ?? []) {
      depthMap.set(next, Math.max(depthMap.get(next) ?? 0, d + 1));
      const rem = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, rem);
      if (rem === 0) queue.push(next);
    }
  }

  const byDepth = new Map<number, string[]>();
  for (const id of allIds) {
    const d = depthMap.get(id) ?? 0;
    const bucket = byDepth.get(d) ?? [];
    bucket.push(id);
    byDepth.set(d, bucket);
  }

  const nodes: DagNodeLayout[] = [];
  for (const [d, ids] of byDepth.entries()) {
    ids.forEach((id, idx) => {
      const span = (ids.length - 1) * 2.8;
      nodes.push({
        blobId: id,
        depth: d,
        position: [idx * 2.8 - span * 0.5, d * 2.2 - 1.2, Math.sin(idx * 1.4 + d) * 1.2],
      });
    });
  }

  return { nodes, hasCycle: visited < allIds.size };
}
