import { describe, expect, it } from 'vitest';
import { encodeAnimatedGif } from '../../apps/web/src/lib/gifEncoder.js';

describe('Pure-TS Animated GIF89a Encoder', () => {
  it('encodes multi-frame RGBA ImageData into valid looping GIF89a bytes', () => {
    const w = 16;
    const h = 12;
    const frameA = new Uint8ClampedArray(w * h * 4);
    const frameB = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) {
      frameA[i * 4] = 56;
      frameA[i * 4 + 1] = 189;
      frameA[i * 4 + 2] = 248;
      frameA[i * 4 + 3] = 255;

      frameB[i * 4] = 45;
      frameB[i * 4 + 1] = 212;
      frameB[i * 4 + 2] = 191;
      frameB[i * 4 + 3] = 255;
    }

    const bytes = encodeAnimatedGif(
      [
        { data: frameA, width: w, height: h, colorSpace: 'srgb' } as ImageData,
        { data: frameB, width: w, height: h, colorSpace: 'srgb' } as ImageData,
      ],
      w,
      h,
      10,
    );
    const header = String.fromCharCode(...bytes.slice(0, 6));
    expect(header).toBe('GIF89a');
    expect(bytes[bytes.length - 1]).toBe(0x3b); // GIF trailer
    expect(bytes.byteLength).toBeGreaterThan(800);
  });
});
