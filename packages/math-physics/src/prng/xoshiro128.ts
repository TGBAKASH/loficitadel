/**
 * Deterministic seedable PRNG (`xoshiro128**`), SplitMix32 seeding, and pure-JS
 * synchronous SHA-256 seed derivation (FIPS 180-4) with zero runtime dependencies.
 *
 * Works identically in Node, browsers, Web Workers, Vitest, and embeddable SDKs.
 */

export type Xoshiro128State = readonly [number, number, number, number];

const TWO_POW_32_INV = 1 / 4294967296;
const TWO_POW_32_MINUS_1_INV = 1 / 4294967295;
const TWO_PI = Math.PI * 2;

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

/** Jump polynomial constants for xoshiro128** (advances state by 2^64 steps). */
const JUMP_POLY = new Uint32Array([0x8764000b, 0xf542d2d3, 0x6fa035c3, 0x77f2db5b]);

/** Long-jump polynomial constants for xoshiro128** (advances state by 2^96 steps). */
const LONG_JUMP_POLY = new Uint32Array([0xb523952e, 0x0b6f099f, 0x95f6f1db, 0x47c6aab2]);

function rotl32(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

function rotr32(x: number, k: number): number {
  return ((x >>> k) | (x << (32 - k))) >>> 0;
}

/**
 * Pure-JS UTF-8 encoder (avoids depending on DOM/Node `TextEncoder`).
 * Correctly encodes ASCII, BMP, and surrogate-pair code points.
 */
export function utf8ToBytes(input: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      } else {
        code = 0xfffd;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      code = 0xfffd;
    }

    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code <= 0x7ff) {
      bytes.push(0xc0 | (code >>> 6), 0x80 | (code & 0x3f));
    } else if (code <= 0xffff) {
      bytes.push(
        0xe0 | (code >>> 12),
        0x80 | ((code >>> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (code >>> 18),
        0x80 | ((code >>> 12) & 0x3f),
        0x80 | ((code >>> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return Uint8Array.from(bytes);
}

/** Converts a byte array into a lowercase hexadecimal string. */
export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0;
    out += b.toString(16).padStart(2, '0');
  }
  return out;
}

/** Parses a hexadecimal string into bytes (ignores optional `0x` prefix). */
export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') || hex.startsWith('0X') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0) {
    throw new Error(`Invalid hex string length: ${clean.length}`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) {
      throw new Error(`Invalid hex byte at offset ${i * 2}`);
    }
    out[i] = byte;
  }
  return out;
}

/**
 * Synchronous pure-JS SHA-256 digest (FIPS 180-4).
 * Accepts raw bytes or a UTF-8 string and returns a 32-byte digest.
 */
export function sha256(input: Uint8Array | string): Uint8Array {
  const message = typeof input === 'string' ? utf8ToBytes(input) : input;
  const msgLen = message.length;

  // Message padding: append 0x80, zero bytes until length ≡ 56 (mod 64), then 64-bit big-endian bit length.
  const paddedLen = Math.ceil((msgLen + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(message);
  padded[msgLen] = 0x80;

  const bitLenHi = Math.floor((msgLen * 8) / 4294967296);
  const bitLenLo = (msgLen * 8) >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  let h0 = SHA256_INIT[0] ?? 0;
  let h1 = SHA256_INIT[1] ?? 0;
  let h2 = SHA256_INIT[2] ?? 0;
  let h3 = SHA256_INIT[3] ?? 0;
  let h4 = SHA256_INIT[4] ?? 0;
  let h5 = SHA256_INIT[5] ?? 0;
  let h6 = SHA256_INIT[6] ?? 0;
  let h7 = SHA256_INIT[7] ?? 0;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let t = 0; t < 16; t++) {
      w[t] = view.getUint32(offset + t * 4, false);
    }
    for (let t = 16; t < 64; t++) {
      const w15 = w[t - 15] ?? 0;
      const w2 = w[t - 2] ?? 0;
      const w16 = w[t - 16] ?? 0;
      const w7 = w[t - 7] ?? 0;
      const s0 = rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10);
      w[t] = (w16 + s0 + w7 + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let t = 0; t < 64; t++) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const wt = w[t] ?? 0;
      const kt = SHA256_K[t] ?? 0;
      const temp1 = (h + S1 + ch + kt + wt) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

/** Returns lowercase hexadecimal SHA-256 digest of bytes or UTF-8 string. */
export function sha256Hex(input: Uint8Array | string): string {
  return bytesToHex(sha256(input));
}

/**
 * SplitMix32 generator used to expand a 32-bit integer seed into the
 * four non-zero 32-bit state words required by `xoshiro128**`.
 */
export class SplitMix32 {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  nextUint32(): number {
    this.state = (this.state + 0x9e3779b9) >>> 0;
    let z = this.state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  }

  nextFloat(): number {
    return this.nextUint32() * TWO_POW_32_INV;
  }
}

/** Expands a single 32-bit seed via SplitMix32 into a non-zero xoshiro128** state. */
export function seedFromUint32(seed: number): Xoshiro128State {
  const sm = new SplitMix32(seed);
  const s0 = sm.nextUint32();
  const s1 = sm.nextUint32();
  const s2 = sm.nextUint32();
  const s3 = sm.nextUint32();
  if ((s0 | s1 | s2 | s3) === 0) {
    return [0x9e3779b9, 0x243f6a88, 0x85a308d3, 0x13198a2e];
  }
  return [s0, s1, s2, s3];
}

/** Derives four 32-bit xoshiro128** state words deterministically from any seed input via SHA-256. */
export function deriveSeedWords(input: Uint8Array | string | number, salt = ''): Xoshiro128State {
  if (typeof input === 'number' && salt.length === 0) {
    return seedFromUint32(input);
  }
  const base =
    typeof input === 'number'
      ? utf8ToBytes(`${input >>> 0}:${salt}`)
      : typeof input === 'string'
        ? utf8ToBytes(salt.length > 0 ? `${input}:${salt}` : input)
        : salt.length > 0
          ? concatBytes(input, utf8ToBytes(`:${salt}`))
          : input;

  const digest = sha256(base);
  const view = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const s0 = view.getUint32(0, true);
  const s1 = view.getUint32(4, true);
  const s2 = view.getUint32(8, true);
  const s3 = view.getUint32(12, true);
  if ((s0 | s1 | s2 | s3) === 0) {
    return [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a];
  }
  return [s0, s1, s2, s3];
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/**
 * Full `xoshiro128**` 1.0 PRNG (Blackman & Vigna, 2018).
 * Period: `2^128 - 1`, passes BigCrush, suitable for deterministic procedural
 * generation, crystal identities, particle systems, and simulation replays.
 */
export class Xoshiro128StarStar {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;
  private hasSpareNormal = false;
  private spareNormal = 0;

  constructor(seed: number | Xoshiro128State = 0x12345678) {
    const init = typeof seed === 'number' ? seedFromUint32(seed) : seed;
    this.s0 = init[0] >>> 0;
    this.s1 = init[1] >>> 0;
    this.s2 = init[2] >>> 0;
    this.s3 = init[3] >>> 0;
    if ((this.s0 | this.s1 | this.s2 | this.s3) === 0) {
      this.s0 = 0x9e3779b9;
      this.s1 = 0x243f6a88;
      this.s2 = 0x85a308d3;
      this.s3 = 0x13198a2e;
    }
  }

  /** Creates a PRNG seeded deterministically from a UTF-8 string (e.g., blobId or txDigest). */
  static fromString(seedText: string, salt = ''): Xoshiro128StarStar {
    return new Xoshiro128StarStar(deriveSeedWords(seedText, salt));
  }

  /** Creates a PRNG seeded deterministically from arbitrary bytes (e.g., Walrus blob digest). */
  static fromBytes(bytes: Uint8Array, salt = ''): Xoshiro128StarStar {
    return new Xoshiro128StarStar(deriveSeedWords(bytes, salt));
  }

  /** Returns the current 128-bit internal state snapshot. */
  getState(): Xoshiro128State {
    return [this.s0, this.s1, this.s2, this.s3];
  }

  /** Restores a previously captured 128-bit internal state snapshot. */
  setState(state: Xoshiro128State): void {
    const [a, b, c, d] = state;
    if (((a | b | c | d) >>> 0) === 0) {
      throw new Error('xoshiro128** state cannot be all zeros');
    }
    this.s0 = a >>> 0;
    this.s1 = b >>> 0;
    this.s2 = c >>> 0;
    this.s3 = d >>> 0;
    this.hasSpareNormal = false;
    this.spareNormal = 0;
  }

  /** Returns an independent clone at the exact same stream position. */
  clone(): Xoshiro128StarStar {
    const copy = new Xoshiro128StarStar([this.s0, this.s1, this.s2, this.s3]);
    copy.hasSpareNormal = this.hasSpareNormal;
    copy.spareNormal = this.spareNormal;
    return copy;
  }

  /** Advances the generator by `2^64` calls for parallel non-overlapping streams. */
  jump(): void {
    this.applyJumpPolynomial(JUMP_POLY);
  }

  /** Advances the generator by `2^96` calls for independent worker/node streams. */
  longJump(): void {
    this.applyJumpPolynomial(LONG_JUMP_POLY);
  }

  private applyJumpPolynomial(poly: Uint32Array): void {
    let t0 = 0;
    let t1 = 0;
    let t2 = 0;
    let t3 = 0;
    for (let i = 0; i < 4; i++) {
      const p = poly[i] ?? 0;
      for (let b = 0; b < 32; b++) {
        if ((p & (1 << b)) !== 0) {
          t0 = (t0 ^ this.s0) >>> 0;
          t1 = (t1 ^ this.s1) >>> 0;
          t2 = (t2 ^ this.s2) >>> 0;
          t3 = (t3 ^ this.s3) >>> 0;
        }
        this.nextUint32();
      }
    }
    this.s0 = t0;
    this.s1 = t1;
    this.s2 = t2;
    this.s3 = t3;
    this.hasSpareNormal = false;
    this.spareNormal = 0;
  }

  /** Generates the next unsigned 32-bit integer in `[0, 2^32 - 1]`. */
  nextUint32(): number {
    const result = Math.imul(rotl32(Math.imul(this.s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.s1 << 9) >>> 0;

    this.s2 = (this.s2 ^ this.s0) >>> 0;
    this.s3 = (this.s3 ^ this.s1) >>> 0;
    this.s1 = (this.s1 ^ this.s2) >>> 0;
    this.s0 = (this.s0 ^ this.s3) >>> 0;

    this.s2 = (this.s2 ^ t) >>> 0;
    this.s3 = rotl32(this.s3, 11);

    return result;
  }

  /** Uniform floating-point value in `[0, 1)`. */
  nextFloat(): number {
    return this.nextUint32() * TWO_POW_32_INV;
  }

  /** Uniform floating-point value in `[0, 1]`. */
  nextFloatInclusive(): number {
    return this.nextUint32() * TWO_POW_32_MINUS_1_INV;
  }

  /** Uniform floating-point value in `[min, max)`. */
  range(min: number, max: number): number {
    return min + (max - min) * this.nextFloat();
  }

  /** Uniform integer in `[min, max]` (inclusive on both bounds). */
  int(min: number, max: number): number {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (hi < lo) {
      throw new Error(`Invalid integer range [${min}, ${max}]`);
    }
    const span = hi - lo + 1;
    if (span <= 1) {
      return lo;
    }
    // Rejection sampling prevents modulo bias for arbitrary spans.
    if (span <= 0x100000000) {
      const limit = Math.floor(0x100000000 / span) * span;
      let v = this.nextUint32();
      while (v >= limit) {
        v = this.nextUint32();
      }
      return lo + (v % span);
    }
    return lo + Math.floor(this.nextFloat() * span);
  }

  /** Returns `true` with probability `p` in `[0, 1]`. */
  bool(probability = 0.5): boolean {
    if (probability <= 0) return false;
    if (probability >= 1) return true;
    return this.nextFloat() < probability;
  }

  /** Returns `-1` or `+1` with equal probability. */
  sign(): -1 | 1 {
    return (this.nextUint32() & 1) === 0 ? -1 : 1;
  }

  /** Gaussian / normal variate via Box-Muller transform with spare caching. */
  normal(mean = 0, stdDev = 1): number {
    if (this.hasSpareNormal) {
      this.hasSpareNormal = false;
      return mean + stdDev * this.spareNormal;
    }
    let u1 = this.nextFloat();
    while (u1 <= 1e-12) {
      u1 = this.nextFloat();
    }
    const u2 = this.nextFloat();
    const mag = Math.sqrt(-2 * Math.log(u1));
    const angle = TWO_PI * u2;
    this.spareNormal = mag * Math.sin(angle);
    this.hasSpareNormal = true;
    return mean + stdDev * (mag * Math.cos(angle));
  }

  /** Uniform random unit direction on a 2D circle. */
  unitCircle(): { x: number; y: number } {
    const theta = this.nextFloat() * TWO_PI;
    return { x: Math.cos(theta), y: Math.sin(theta) };
  }

  /** Uniform random unit direction on a 3D sphere (Archimedes' hat-box theorem). */
  unitSphere(): { x: number; y: number; z: number } {
    const z = this.range(-1, 1);
    const theta = this.nextFloat() * TWO_PI;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    return { x: r * Math.cos(theta), y: r * Math.sin(theta), z };
  }

  /** Picks a uniformly random element from a non-empty array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array');
    }
    const idx = this.int(0, items.length - 1);
    const value = items[idx];
    if (value === undefined) {
      throw new Error(`Unexpected undefined element at index ${idx}`);
    }
    return value;
  }

  /** Fisher-Yates shuffle in place and returns the same array reference. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const tmp = items[i];
      const other = items[j];
      if (tmp !== undefined && other !== undefined) {
        items[i] = other;
        items[j] = tmp;
      } else {
        items[i] = other as T;
        items[j] = tmp as T;
      }
    }
    return items;
  }

  /** Returns a shuffled shallow copy without mutating the input array. */
  shuffled<T>(items: readonly T[]): T[] {
    const copy = items.slice();
    return this.shuffle(copy);
  }

  /** Picks an element according to non-negative relative weights. */
  weightedPick<T>(items: readonly T[], weights: readonly number[]): T {
    if (items.length === 0) {
      throw new Error('Cannot weightedPick from an empty array');
    }
    if (items.length !== weights.length) {
      throw new Error('items and weights must have equal length');
    }
    let totalWeight = 0;
    for (let i = 0; i < weights.length; i++) {
      const w = weights[i] ?? 0;
      if (w < 0 || !Number.isFinite(w)) {
        throw new Error(`Invalid weight ${w} at index ${i}`);
      }
      totalWeight += w;
    }
    if (totalWeight <= 0) {
      throw new Error('Total weight must be greater than zero');
    }
    const target = this.nextFloat() * totalWeight;
    let cumulative = 0;
    for (let i = 0; i < items.length; i++) {
      const w = weights[i] ?? 0;
      cumulative += w;
      if (w > 0 && target < cumulative) {
        const value = items[i];
        if (value !== undefined) {
          return value;
        }
      }
    }
    // Floating-point tail guard: return last positive-weight item.
    for (let i = items.length - 1; i >= 0; i--) {
      if ((weights[i] ?? 0) > 0) {
        const value = items[i];
        if (value !== undefined) {
          return value;
        }
      }
    }
    const fallback = items[items.length - 1];
    if (fallback === undefined) {
      throw new Error('Failed to select weighted element');
    }
    return fallback;
  }
}

/** Convenience factory creating a `xoshiro128**` PRNG from a numeric, string, or byte seed. */
export function createRng(seed: number | string | Uint8Array, salt = ''): Xoshiro128StarStar {
  if (typeof seed === 'number') {
    return salt.length > 0
      ? new Xoshiro128StarStar(deriveSeedWords(seed, salt))
      : new Xoshiro128StarStar(seed);
  }
  return new Xoshiro128StarStar(deriveSeedWords(seed, salt));
}

/** Derives a reproducible 32-bit unsigned integer hash from string/bytes and optional namespace. */
export function deriveSeedUint32(input: string | Uint8Array, salt = ''): number {
  const words = deriveSeedWords(input, salt);
  return words[0];
}
