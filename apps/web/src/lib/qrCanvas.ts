/**
 * Pure TypeScript ISO/IEC 18004 QR Code Generator (`qrCanvas.ts`).
 *
 * Zero npm dependencies, $0, runs offline in browsers. Supports Byte mode
 * (UTF-8) Versions 1..6 at ECC Level L (up to 134 bytes — fits all GLACIER
 * `/card/<target>` share URLs cleanly!).
 */

// GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]!;
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ poly[j]!;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j]!, root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, eccLen: number): Uint8Array {
  const gen = rsGeneratorPoly(eccLen);
  const msg = new Uint8Array(data.length + eccLen);
  msg.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const factor = msg[i]!;
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      msg[i + j] = (msg[i + j] ?? 0) ^ gfMul(gen[j]!, factor);
    }
  }
  return msg.slice(data.length);
}

// Single-block ECC-L specs for QR Versions 1..6 (max bytes, data codewords, ecc codewords, alignment centers)
const QR_SPECS_L: ReadonlyArray<{
  version: number;
  size: number;
  dataCodewords: number;
  eccCodewords: number;
  align: readonly number[];
}> = [
  { version: 1, size: 21, dataCodewords: 19, eccCodewords: 7, align: [] },
  { version: 2, size: 25, dataCodewords: 34, eccCodewords: 10, align: [6, 18] },
  { version: 3, size: 29, dataCodewords: 55, eccCodewords: 15, align: [6, 22] },
  { version: 4, size: 33, dataCodewords: 80, eccCodewords: 20, align: [6, 26] },
  { version: 5, size: 37, dataCodewords: 108, eccCodewords: 26, align: [6, 30] },
  { version: 6, size: 41, dataCodewords: 136, eccCodewords: 18 * 2, align: [6, 34] }, // 2 blocks handled below if v6
];

// Format info bits (15-bit BCH + XOR 0x5412) for ECC Level L (01) and masks 0..7
const FORMAT_BITS_L: readonly number[] = [
  0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976,
];

function encodeByteCodewords(text: string, dataCodewords: number): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8); // char count (8 bits for versions 1..9)
  for (const b of bytes) pushBits(b, 8);
  const totalBits = dataCodewords * 8;
  // Terminator up to 4 zero bits
  for (let i = 0; i < 4 && bits.length < totalBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const out = new Uint8Array(dataCodewords);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b]!;
    out[i] = byte;
  }
  const pad = [0xec, 0x11];
  for (let i = Math.floor(bits.length / 8), p = 0; i < dataCodewords; i++, p++) {
    out[i] = pad[p % 2]!;
  }
  return out;
}

export function generateQrMatrix(text: string): boolean[][] | null {
  const rawLen = new TextEncoder().encode(text).length;
  // Versions 1..5 use single-block RS (<= 106 bytes). Version 6-L uses 2 equal RS blocks (68 data + 18 ecc each -> <= 134 bytes).
  const spec = QR_SPECS_L.find((s) => rawLen + 2 <= s.dataCodewords);
  if (!spec) return null;

  const data = encodeByteCodewords(text, spec.dataCodewords);
  const stream: number[] = [];
  if (spec.version <= 5) {
    const ecc = rsComputeEcc(data, spec.eccCodewords);
    for (const b of data) for (let i = 7; i >= 0; i--) stream.push((b >>> i) & 1);
    for (const b of ecc) for (let i = 7; i >= 0; i--) stream.push((b >>> i) & 1);
  } else {
    // Version 6-L ISO/IEC 18004: 2 interleaved blocks of (68 data, 18 ECC) codewords.
    const b1 = data.slice(0, 68);
    const b2 = data.slice(68, 136);
    const e1 = rsComputeEcc(b1, 18);
    const e2 = rsComputeEcc(b2, 18);
    for (let i = 0; i < 68; i++) {
      for (let bit = 7; bit >= 0; bit--) stream.push((b1[i]! >>> bit) & 1);
      for (let bit = 7; bit >= 0; bit--) stream.push((b2[i]! >>> bit) & 1);
    }
    for (let i = 0; i < 18; i++) {
      for (let bit = 7; bit >= 0; bit--) stream.push((e1[i]! >>> bit) & 1);
      for (let bit = 7; bit >= 0; bit--) stream.push((e2[i]! >>> bit) & 1);
    }
  }

  const N = spec.size;
  const grid: Array<Array<boolean | null>> = Array.from({ length: N }, () => new Array<boolean | null>(N).fill(null));
  const reserved: boolean[][] = Array.from({ length: N }, () => new Array<boolean>(N).fill(false));

  const setMod = (r: number, c: number, val: boolean, lock = true) => {
    if (r < 0 || c < 0 || r >= N || c >= N) return;
    grid[r]![c] = val;
    if (lock) reserved[r]![c] = true;
  };

  // Finder patterns + separators
  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const rr = r0 + dr;
        const cc = c0 + dc;
        if (rr < 0 || cc < 0 || rr >= N || cc >= N) continue;
        const onOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 && (dr === 0 || dr === 6 || dc === 0 || dc === 6);
        const onInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setMod(rr, cc, onOuter || onInner, true);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, N - 7);
  drawFinder(N - 7, 0);

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    setMod(6, i, i % 2 === 0, true);
    setMod(i, 6, i % 2 === 0, true);
  }

  // Alignment pattern (version >= 2)
  if (spec.align.length > 0) {
    for (const r of spec.align) {
      for (const c of spec.align) {
        if (reserved[r]?.[c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) === 2 || (dr === 0 && dc === 0);
            setMod(r + dr, c + dc, dark, true);
          }
        }
      }
    }
  }

  // Dark module
  setMod(4 * spec.version + 9, 8, true, true);

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (!reserved[8]![i]) reserved[8]![i] = true;
    if (!reserved[i]![8]) reserved[i]![8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8]![N - 1 - i] = true;
    reserved[N - 1 - i]![8] = true;
  }

  // Place data & ECC bits in zigzag columns
  let bitIdx = 0;
  let upward = true;
  for (let col = N - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < N; step++) {
      const r = upward ? N - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r]![c]) continue;
        const bit = bitIdx < stream.length ? stream[bitIdx++] === 1 : false;
        // Apply Mask 0: (r + c) % 2 === 0
        grid[r]![c] = (r + c) % 2 === 0 ? !bit : bit;
      }
    }
    upward = !upward;
  }

  // Write Format Information (ECC-L + Mask 0)
  const fmt = FORMAT_BITS_L[0]!;
  const getFmt = (i: number) => ((fmt >>> i) & 1) === 1;
  // Top-left copy
  for (let i = 0; i <= 5; i++) grid[8]![i] = getFmt(14 - i);
  grid[8]![7] = getFmt(8);
  grid[8]![8] = getFmt(7);
  grid[7]![8] = getFmt(6);
  for (let i = 0; i <= 5; i++) grid[5 - i]![8] = getFmt(5 - i);
  // Bottom-left & top-right copies
  for (let i = 0; i < 7; i++) grid[N - 1 - i]![8] = getFmt(14 - i);
  for (let i = 0; i < 8; i++) grid[8]![N - 8 + i] = getFmt(7 - i);

  return grid.map((row) => row.map((v) => Boolean(v)));
}

export function drawQrOnCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  sizePx: number,
): boolean {
  const mat = generateQrMatrix(text);
  if (!mat) return false;
  const n = mat.length;
  const quiet = 4; // ISO/IEC 18004 required 4-module quiet zone
  const mod = sizePx / (n + quiet * 2);
  ctx.fillStyle = '#f4f7fb';
  ctx.fillRect(x, y, sizePx, sizePx);
  ctx.fillStyle = '#07101d';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r]![c]) {
        const x0 = Math.round(x + (c + quiet) * mod);
        const y0 = Math.round(y + (r + quiet) * mod);
        const x1 = Math.round(x + (c + quiet + 1) * mod);
        const y1 = Math.round(y + (r + quiet + 1) * mod);
        ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
      }
    }
  }
  return true;
}
