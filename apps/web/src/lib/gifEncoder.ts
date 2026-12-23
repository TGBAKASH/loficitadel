/**
 * Compact, zero-dependency pure-TypeScript Animated GIF89a Encoder (`gifEncoder.ts`).
 * Uses a 6×6×6 RGB web-safe palette (216 colors + 40 neutral/arctic slots) + LZW compression
 * and NETSCAPE2.0 infinite looping so Flurry Studio exports real playable animated GIFs in-browser.
 */

function buildArcticPalette(): Uint8Array {
  const pal = new Uint8Array(256 * 3);
  let i = 0;
  for (let r = 0; r < 6; r += 1) {
    for (let g = 0; g < 6; g += 1) {
      for (let b = 0; b < 6; b += 1) {
        pal[i++] = Math.round((r / 5) * 255);
        pal[i++] = Math.round((g / 5) * 255);
        pal[i++] = Math.round((b / 5) * 255);
      }
    }
  }
  // Fill remaining 40 slots with fine arctic grayscale ramp
  for (let k = 0; k < 40; k += 1) {
    const v = Math.round((k / 39) * 255);
    pal[i++] = v;
    pal[i++] = v;
    pal[i++] = v;
  }
  return pal;
}

const ARCTIC_PALETTE = buildArcticPalette();

function quantizeFrame(rgba: Uint8ClampedArray): Uint8Array {
  const pixels = rgba.length / 4;
  const out = new Uint8Array(pixels);
  for (let p = 0; p < pixels; p += 1) {
    const r = rgba[p * 4] ?? 0;
    const g = rgba[p * 4 + 1] ?? 0;
    const b = rgba[p * 4 + 2] ?? 0;
    const ri = Math.round((r / 255) * 5);
    const gi = Math.round((g / 255) * 5);
    const bi = Math.round((b / 255) * 5);
    out[p] = ri * 36 + gi * 6 + bi;
  }
  return out;
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): number[] {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  const maxCode = 4096;

  let dict = new Map<string, number>();
  const resetDict = () => {
    dict = new Map();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  const out: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;
  const emit = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      out.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  emit(clearCode);
  let prefix = indices[0] ?? 0;
  for (let i = 1; i < indices.length; i += 1) {
    const k = indices[i] ?? 0;
    const key = `${prefix},${k}`;
    const hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
    } else {
      emit(prefix);
      if (nextCode < maxCode) {
        dict.set(key, nextCode++);
        if (nextCode === (1 << codeSize) && codeSize < 12) codeSize += 1;
      } else {
        emit(clearCode);
        resetDict();
      }
      prefix = k;
    }
  }
  emit(prefix);
  emit(eoiCode);
  if (bitCount > 0) out.push(bitBuf & 0xff);
  return out;
}

function writeSubBlocks(buf: number[], data: number[]): void {
  for (let i = 0; i < data.length; i += 255) {
    const chunk = data.slice(i, i + 255);
    buf.push(chunk.length);
    for (let j = 0; j < chunk.length; j += 1) buf.push(chunk[j]!);
  }
  buf.push(0);
}

export function encodeAnimatedGif(
  frames: readonly ImageData[],
  width: number,
  height: number,
  delayCentiseconds = 12,
): Uint8Array {
  if (frames.length === 0) throw new Error('At least one frame is required to encode GIF.');
  const buf: number[] = [];
  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i += 1) buf.push(s.charCodeAt(i));
  };
  const pushU16 = (n: number) => {
    buf.push(n & 0xff, (n >> 8) & 0xff);
  };

  // Header + Logical Screen Descriptor (Global Color Table, 256 colors)
  pushStr('GIF89a');
  pushU16(width);
  pushU16(height);
  buf.push(0xf7, 0x00, 0x00);
  for (let i = 0; i < ARCTIC_PALETTE.length; i += 1) buf.push(ARCTIC_PALETTE[i]!);

  // NETSCAPE 2.0 Infinite Loop Application Extension
  buf.push(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  buf.push(0x03, 0x01);
  pushU16(0);
  buf.push(0x00);

  for (const frame of frames) {
    // Graphic Control Extension
    buf.push(0x21, 0xf9, 0x04, 0x04);
    pushU16(delayCentiseconds);
    buf.push(0x00, 0x00);

    // Image Descriptor
    buf.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    buf.push(0x00);

    // LZW Image Data
    const indexed = quantizeFrame(frame.data);
    buf.push(0x08);
    writeSubBlocks(buf, lzwEncode(indexed, 8));
  }

  buf.push(0x3b);
  return new Uint8Array(buf);
}
