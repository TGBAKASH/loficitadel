/**
 * Procedural Polyhedra & Geometry Helpers (`polyhedra.ts`)
 * Zero-dependency generators for geodesic icosahedra, stellated cores,
 * dual polyhedra, beveled crystal prisms, vertex normals, and tangents.
 */

export interface GeometryBuffers {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  tangents?: Float32Array;
  faceCount: number;
  vertexCount: number;
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function computeSphericalUv(nx: number, ny: number, nz: number): [number, number] {
  const u = 0.5 + Math.atan2(nz, nx) / (2 * Math.PI);
  const v = 0.5 - Math.asin(Math.max(-1, Math.min(1, ny))) / Math.PI;
  return [u, v];
}

export function computeVertexNormals(
  positions: Float32Array,
  indices: Uint32Array,
): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = (indices[i] ?? 0) * 3;
    const i1 = (indices[i + 1] ?? 0) * 3;
    const i2 = (indices[i + 2] ?? 0) * 3;

    const ax = positions[i0] ?? 0;
    const ay = positions[i0 + 1] ?? 0;
    const az = positions[i0 + 2] ?? 0;
    const e1x = (positions[i1] ?? 0) - ax;
    const e1y = (positions[i1 + 1] ?? 0) - ay;
    const e1z = (positions[i1 + 2] ?? 0) - az;
    const e2x = (positions[i2] ?? 0) - ax;
    const e2y = (positions[i2 + 1] ?? 0) - ay;
    const e2z = (positions[i2 + 2] ?? 0) - az;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    normals[i0] = (normals[i0] ?? 0) + nx;
    normals[i0 + 1] = (normals[i0 + 1] ?? 0) + ny;
    normals[i0 + 2] = (normals[i0 + 2] ?? 0) + nz;
    normals[i1] = (normals[i1] ?? 0) + nx;
    normals[i1 + 1] = (normals[i1 + 1] ?? 0) + ny;
    normals[i1 + 2] = (normals[i1 + 2] ?? 0) + nz;
    normals[i2] = (normals[i2] ?? 0) + nx;
    normals[i2 + 1] = (normals[i2 + 1] ?? 0) + ny;
    normals[i2 + 2] = (normals[i2 + 2] ?? 0) + nz;
  }

  for (let i = 0; i < normals.length; i += 3) {
    const [nx, ny, nz] = normalize3(normals[i] ?? 0, normals[i + 1] ?? 1, normals[i + 2] ?? 0);
    normals[i] = nx;
    normals[i + 1] = ny;
    normals[i + 2] = nz;
  }
  return normals;
}

export function computeTangents(
  positions: Float32Array,
  normals: Float32Array,
  uvs: Float32Array,
  indices: Uint32Array,
): Float32Array {
  const vCount = positions.length / 3;
  const tan1 = new Float32Array(vCount * 3);
  const tan2 = new Float32Array(vCount * 3);

  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] ?? 0;
    const b = indices[i + 1] ?? 0;
    const c = indices[i + 2] ?? 0;

    const a3 = a * 3;
    const b3 = b * 3;
    const c3 = c * 3;
    const x1 = (positions[b3] ?? 0) - (positions[a3] ?? 0);
    const y1 = (positions[b3 + 1] ?? 0) - (positions[a3 + 1] ?? 0);
    const z1 = (positions[b3 + 2] ?? 0) - (positions[a3 + 2] ?? 0);
    const x2 = (positions[c3] ?? 0) - (positions[a3] ?? 0);
    const y2 = (positions[c3 + 1] ?? 0) - (positions[a3 + 1] ?? 0);
    const z2 = (positions[c3 + 2] ?? 0) - (positions[a3 + 2] ?? 0);

    const a2 = a * 2;
    const b2 = b * 2;
    const c2 = c * 2;
    const s1 = (uvs[b2] ?? 0) - (uvs[a2] ?? 0);
    const t1 = (uvs[b2 + 1] ?? 0) - (uvs[a2 + 1] ?? 0);
    const s2 = (uvs[c2] ?? 0) - (uvs[a2] ?? 0);
    const t2 = (uvs[c2 + 1] ?? 0) - (uvs[a2 + 1] ?? 0);

    const denom = s1 * t2 - s2 * t1;
    if (Math.abs(denom) < 1e-8) continue;
    const r = 1 / denom;

    const sx = (t2 * x1 - t1 * x2) * r;
    const sy = (t2 * y1 - t1 * y2) * r;
    const sz = (t2 * z1 - t1 * z2) * r;
    const tx = (s1 * x2 - s2 * x1) * r;
    const ty = (s1 * y2 - s2 * y1) * r;
    const tz = (s1 * z2 - s2 * z1) * r;

    for (const idx of [a3, b3, c3]) {
      tan1[idx] = (tan1[idx] ?? 0) + sx;
      tan1[idx + 1] = (tan1[idx + 1] ?? 0) + sy;
      tan1[idx + 2] = (tan1[idx + 2] ?? 0) + sz;
      tan2[idx] = (tan2[idx] ?? 0) + tx;
      tan2[idx + 1] = (tan2[idx + 1] ?? 0) + ty;
      tan2[idx + 2] = (tan2[idx + 2] ?? 0) + tz;
    }
  }

  const out = new Float32Array(vCount * 4);
  for (let v = 0; v < vCount; v += 1) {
    const v3 = v * 3;
    const nx = normals[v3] ?? 0;
    const ny = normals[v3 + 1] ?? 1;
    const nz = normals[v3 + 2] ?? 0;
    const t1x = tan1[v3] ?? 1;
    const t1y = tan1[v3 + 1] ?? 0;
    const t1z = tan1[v3 + 2] ?? 0;

    const dot = nx * t1x + ny * t1y + nz * t1z;
    const [tx, ty, tz] = normalize3(t1x - nx * dot, t1y - ny * dot, t1z - nz * dot);

    const cx = ny * t1z - nz * t1y;
    const cy = nz * t1x - nx * t1z;
    const cz = nx * t1y - ny * t1x;
    const handedness = cx * (tan2[v3] ?? 0) + cy * (tan2[v3 + 1] ?? 0) + cz * (tan2[v3 + 2] ?? 0) < 0 ? -1 : 1;

    const v4 = v * 4;
    out[v4] = tx;
    out[v4 + 1] = ty;
    out[v4 + 2] = tz;
    out[v4 + 3] = handedness;
  }
  return out;
}

export function createGeodesicIcosahedron(radius = 1, subdivisions = 1): GeometryBuffers {
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawVerts: Array<[number, number, number]> = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ].map(([x, y, z]) => normalize3(x ?? 0, y ?? 0, z ?? 0));

  let faces: Array<[number, number, number]> = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  const midpointCache = new Map<string, number>();
  const midpoint = (a: number, b: number): number => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    const existing = midpointCache.get(key);
    if (existing !== undefined) return existing;
    const va = rawVerts[a] ?? [0, 1, 0];
    const vb = rawVerts[b] ?? [0, 1, 0];
    const idx = rawVerts.length;
    rawVerts.push(normalize3((va[0] + vb[0]) * 0.5, (va[1] + vb[1]) * 0.5, (va[2] + vb[2]) * 0.5));
    midpointCache.set(key, idx);
    return idx;
  };

  for (let s = 0; s < Math.max(0, Math.min(4, subdivisions)); s += 1) {
    const nextFaces: Array<[number, number, number]> = [];
    for (const [a, b, c] of faces) {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      nextFaces.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = nextFaces;
  }

  const positions = new Float32Array(rawVerts.length * 3);
  const uvs = new Float32Array(rawVerts.length * 2);
  for (let i = 0; i < rawVerts.length; i += 1) {
    const [nx, ny, nz] = rawVerts[i] ?? [0, 1, 0];
    positions[i * 3] = nx * radius;
    positions[i * 3 + 1] = ny * radius;
    positions[i * 3 + 2] = nz * radius;
    const [u, v] = computeSphericalUv(nx, ny, nz);
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }

  const indices = new Uint32Array(faces.length * 3);
  for (let i = 0; i < faces.length; i += 1) {
    const f = faces[i] ?? [0, 1, 2];
    indices[i * 3] = f[0];
    indices[i * 3 + 1] = f[1];
    indices[i * 3 + 2] = f[2];
  }

  const normals = computeVertexNormals(positions, indices);
  const tangents = computeTangents(positions, normals, uvs, indices);
  return {
    positions,
    normals,
    uvs,
    indices,
    tangents,
    faceCount: faces.length,
    vertexCount: rawVerts.length,
  };
}

export function createCrystalPrism(
  sides = 6,
  radius = 0.55,
  bodyHeight = 1.4,
  tipHeight = 0.72,
  bevelTaper = 0.88,
): GeometryBuffers {
  const n = Math.max(5, Math.min(12, Math.floor(sides)));
  const halfH = bodyHeight * 0.5;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  const pushVert = (x: number, y: number, z: number, u: number, v: number): number => {
    const index = pos.length / 3;
    pos.push(x, y, z);
    uvs.push(u, v);
    return index;
  };

  const pushTri = (a: number, b: number, c: number): void => {
    idx.push(a, b, c);
  };

  const bottomTip: [number, number, number] = [0, -(halfH + tipHeight * 0.78), 0];
  const topTip: [number, number, number] = [0, halfH + tipHeight, 0];

  for (let i = 0; i < n; i += 1) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const x0 = Math.cos(a0) * radius;
    const z0 = Math.sin(a0) * radius;
    const x1 = Math.cos(a1) * radius;
    const z1 = Math.sin(a1) * radius;
    const tx0 = x0 * bevelTaper;
    const tz0 = z0 * bevelTaper;
    const tx1 = x1 * bevelTaper;
    const tz1 = z1 * bevelTaper;

    // Flat-shaded faceted body quad
    const u0 = i / n;
    const u1 = (i + 1) / n;
    const b0 = pushVert(x0, -halfH, z0, u0, 0.25);
    const b1 = pushVert(x1, -halfH, z1, u1, 0.25);
    const t0 = pushVert(tx0, halfH, tz0, u0, 0.75);
    const t1 = pushVert(tx1, halfH, tz1, u1, 0.75);
    pushTri(b0, b1, t1);
    pushTri(b0, t1, t0);

    // Top pyramid facet
    const ft0 = pushVert(tx0, halfH, tz0, u0, 0.75);
    const ft1 = pushVert(tx1, halfH, tz1, u1, 0.75);
    const ftApex = pushVert(topTip[0], topTip[1], topTip[2], (u0 + u1) * 0.5, 1.0);
    pushTri(ft0, ft1, ftApex);

    // Bottom pyramid facet
    const fb0 = pushVert(x0, -halfH, z0, u0, 0.25);
    const fb1 = pushVert(x1, -halfH, z1, u1, 0.25);
    const fbApex = pushVert(bottomTip[0], bottomTip[1], bottomTip[2], (u0 + u1) * 0.5, 0.0);
    pushTri(fb1, fb0, fbApex);
  }

  const positions = new Float32Array(pos);
  const uvArr = new Float32Array(uvs);
  const indices = new Uint32Array(idx);
  const normals = computeVertexNormals(positions, indices);
  return {
    positions,
    normals,
    uvs: uvArr,
    indices,
    faceCount: indices.length / 3,
    vertexCount: positions.length / 3,
  };
}

export function createStellatedCore(
  radius = 0.9,
  spikeScale = 1.48,
  subdivisions = 1,
): GeometryBuffers {
  const base = createGeodesicIcosahedron(radius, subdivisions);
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i < base.indices.length; i += 3) {
    const ia = (base.indices[i] ?? 0) * 3;
    const ib = (base.indices[i + 1] ?? 0) * 3;
    const ic = (base.indices[i + 2] ?? 0) * 3;

    const ax = base.positions[ia] ?? 0;
    const ay = base.positions[ia + 1] ?? 0;
    const az = base.positions[ia + 2] ?? 0;
    const bx = base.positions[ib] ?? 0;
    const by = base.positions[ib + 1] ?? 0;
    const bz = base.positions[ib + 2] ?? 0;
    const cx = base.positions[ic] ?? 0;
    const cy = base.positions[ic + 1] ?? 0;
    const cz = base.positions[ic + 2] ?? 0;

    const [mx, my, mz] = normalize3((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3);
    const tipR = radius * (i % 6 === 0 ? spikeScale : spikeScale * 0.86);
    const tx = mx * tipR;
    const ty = my * tipR;
    const tz = mz * tipR;

    const baseIdx = pos.length / 3;
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, tx, ty, tz);
    uvs.push(0, 0, 1, 0, 0.5, 0.5, 0.5, 1);
    idx.push(
      baseIdx, baseIdx + 1, baseIdx + 3,
      baseIdx + 1, baseIdx + 2, baseIdx + 3,
      baseIdx + 2, baseIdx, baseIdx + 3,
    );
  }

  const positions = new Float32Array(pos);
  const uvArr = new Float32Array(uvs);
  const indices = new Uint32Array(idx);
  const normals = computeVertexNormals(positions, indices);
  return {
    positions,
    normals,
    uvs: uvArr,
    indices,
    faceCount: indices.length / 3,
    vertexCount: positions.length / 3,
  };
}

export function computeSignedVolume(positions: Float32Array, indices: Uint32Array): number {
  let vol = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = (indices[i] ?? 0) * 3;
    const b = (indices[i + 1] ?? 0) * 3;
    const c = (indices[i + 2] ?? 0) * 3;
    const ax = positions[a] ?? 0;
    const ay = positions[a + 1] ?? 0;
    const az = positions[a + 2] ?? 0;
    const bx = positions[b] ?? 0;
    const by = positions[b + 1] ?? 0;
    const bz = positions[b + 2] ?? 0;
    const cx = positions[c] ?? 0;
    const cy = positions[c + 1] ?? 0;
    const cz = positions[c + 2] ?? 0;
    vol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  return vol;
}

export function computeBoundingSphere(positions: Float32Array): {
  center: [number, number, number];
  radius: number;
} {
  const count = positions.length / 3;
  if (count === 0) return { center: [0, 0, 0], radius: 0 };
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (let i = 0; i < positions.length; i += 3) {
    sx += positions[i] ?? 0;
    sy += positions[i + 1] ?? 0;
    sz += positions[i + 2] ?? 0;
  }
  const cx = sx / count;
  const cy = sy / count;
  const cz = sz / count;
  let maxR = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const d = Math.hypot((positions[i] ?? 0) - cx, (positions[i + 1] ?? 0) - cy, (positions[i + 2] ?? 0) - cz);
    if (d > maxR) maxR = d;
  }
  return { center: [cx, cy, cz], radius: maxR };
}

export function ensureOutwardWinding(geometry: GeometryBuffers): GeometryBuffers {
  if (computeSignedVolume(geometry.positions, geometry.indices) >= 0) {
    return geometry;
  }
  const flipped = new Uint32Array(geometry.indices.length);
  for (let i = 0; i < geometry.indices.length; i += 3) {
    flipped[i] = geometry.indices[i] ?? 0;
    flipped[i + 1] = geometry.indices[i + 2] ?? 0;
    flipped[i + 2] = geometry.indices[i + 1] ?? 0;
  }
  return {
    ...geometry,
    indices: flipped,
    normals: computeVertexNormals(geometry.positions, flipped),
  };
}
