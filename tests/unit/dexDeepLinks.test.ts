import { describe, expect, it } from 'vitest';
import { buildOfficialDexSwapUrl } from '../../packages/sui-engine/src/live/protocolRegistry';
import { formatTokenPriceUsd } from '../../packages/sui-engine/src/live/dexScreenerClient';

const SUI = '0x2::sui::SUI';
const LOFI = '0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503::LOFI::LOFI';

describe('buildOfficialDexSwapUrl', () => {
  it('uses browser-verified URL formats for Cetus, Aftermath, Turbos, Bluefin, FlowX, DeepBook, and Momentum', () => {
    expect(buildOfficialDexSwapUrl('cetus_meta', SUI, LOFI).url).toBe(
      `https://app.cetus.zone/swap/${SUI}/${LOFI}`,
    );
    expect(buildOfficialDexSwapUrl('aftermath_sor', SUI, LOFI).url).toBe(
      'https://aftermath.finance/trade?from=SUI&to=LOFI',
    );
    expect(buildOfficialDexSwapUrl('turbos', SUI, LOFI).url).toBe(
      `https://app.turbos.finance/#/trade?input=${SUI}&output=${LOFI}`,
    );
    expect(buildOfficialDexSwapUrl('bluefin', SUI, LOFI).url).toBe(
      'https://trade.bluefin.io/swap/SUI-LOFI',
    );
    expect(buildOfficialDexSwapUrl('flowx', SUI, LOFI).url).toBe(
      'https://flowx.finance/swap/SUI-LOFI',
    );
    expect(buildOfficialDexSwapUrl('deepbook', SUI, LOFI).url).toBe(
      'https://deepbook.tech',
    );
    expect(buildOfficialDexSwapUrl('momentum', SUI, LOFI).url).toBe(
      'https://app.mmt.finance/trade',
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
