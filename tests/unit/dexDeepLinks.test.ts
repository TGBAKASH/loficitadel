import { describe, expect, it } from 'vitest';
import { buildOfficialDexSwapUrl } from '../../packages/sui-engine/src/live/protocolRegistry';
import { formatTokenPriceUsd } from '../../packages/sui-engine/src/live/dexScreenerClient';

const SUI = '0x2::sui::SUI';
const LOFI = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI';

describe('buildOfficialDexSwapUrl', () => {
  it('encodes exact from/to coinTypes for Cetus, Aftermath, 7K, Turbos, Bluefin, and FlowX', () => {
    const f = encodeURIComponent(SUI);
    const t = encodeURIComponent(LOFI);

    expect(buildOfficialDexSwapUrl('cetus_meta', SUI, LOFI).url).toBe(
      `https://app.cetus.zone/swap?from=${f}&to=${t}`,
    );
    expect(buildOfficialDexSwapUrl('aftermath_sor', SUI, LOFI).url).toBe(
      `https://aftermath.finance/trade?from=${f}&to=${t}`,
    );
    expect(buildOfficialDexSwapUrl('sevenk', SUI, LOFI).url).toBe(
      `https://7k.ag/swap/${f}-${t}`,
    );
    expect(buildOfficialDexSwapUrl('turbos', SUI, LOFI).url).toBe(
      `https://app.turbos.finance/#/trade?input=${f}&output=${t}`,
    );
    expect(buildOfficialDexSwapUrl('bluefin', SUI, LOFI).url).toBe(
      `https://trade.bluefin.io/swap/${f}-${t}`,
    );
    expect(buildOfficialDexSwapUrl('flowx', SUI, LOFI).url).toBe(
      `https://flowx.finance/swap?coinIn=${f}&coinOut=${t}`,
    );
  });
});

describe('formatTokenPriceUsd', () => {
  it('formats micro-cap meme prices using readable Unicode subscript zero notation (no e-9)', () => {
    const blubPrice = formatTokenPriceUsd(2.84e-9);
    expect(blubPrice).toBe('$0.0₈284');
    expect(blubPrice).not.toContain('e-');
  });

  it('formats normal and small prices cleanly', () => {
    expect(formatTokenPriceUsd(0)).toBe('—');
    expect(formatTokenPriceUsd(0.00475)).toBe('$0.00475');
    expect(formatTokenPriceUsd(3.4521)).toBe('$3.45');
  });
});
