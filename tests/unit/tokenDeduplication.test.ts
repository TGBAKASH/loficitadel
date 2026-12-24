import { describe, expect, it } from 'vitest';
import {
  deduplicateDexScreenerPairs,
  type RawDexScreenerPair,
} from '@lofi-citadel/sui-engine';

describe('Swap Token Picker Deduplication & Multi-Pool Aggregation', () => {
  const BLUB_ADDR = '0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::BLUB::BLUB';
  const BLUB_UNPADDED = '0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::blub::blub';
  const FAKE_BLUB_ADDR = '0xdeadbeef0000000000000000000000000000000000000000000000000000dead::BLUB::BLUB';
  const SUI_ADDR = '0x2::sui::SUI';
  const USDC_ADDR = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';

  it('merges multiple DEX pools for the same coinType into one row with summed liquidity & volume', () => {
    const rawPairs: RawDexScreenerPair[] = [
      {
        chainId: 'sui',
        dexId: 'aftermath',
        pairAddress: '0xpool1',
        url: 'https://dexscreener.com/sui/0xpool1',
        baseToken: { address: BLUB_ADDR, symbol: 'BLUB', name: 'BLUB' },
        quoteToken: { address: SUI_ADDR, symbol: 'SUI', name: 'Sui' },
        info: { imageUrl: 'https://dd.dexscreener.com/blub.png' },
        priceUsd: '0.000000028',
        priceChange: { h24: 2.5 },
        liquidity: { usd: 2_500_000 },
        volume: { h24: 50_000 },
      },
      {
        chainId: 'sui',
        dexId: 'cetus',
        pairAddress: '0xpool2',
        url: 'https://dexscreener.com/sui/0xpool2',
        baseToken: { address: BLUB_UNPADDED, symbol: 'BLUB', name: 'BLUB' },
        quoteToken: { address: USDC_ADDR, symbol: 'USDC', name: 'USD Coin' },
        priceUsd: '0.0000000281',
        priceChange: { h24: 2.4 },
        liquidity: { usd: 800_000 },
        volume: { h24: 15_000 },
      },
      // Duplicate identical pair must NOT double-count
      {
        chainId: 'sui',
        dexId: 'cetus',
        pairAddress: '0xpool2',
        baseToken: { address: BLUB_ADDR, symbol: 'BLUB', name: 'BLUB' },
        quoteToken: { address: USDC_ADDR, symbol: 'USDC', name: 'USD Coin' },
        liquidity: { usd: 800_000 },
        volume: { h24: 15_000 },
      },
    ];

    const out = deduplicateDexScreenerPairs(rawPairs, 'blub');
    expect(out).toHaveLength(1);
    expect(out[0]!.symbol).toBe('BLUB');
    expect(out[0]!.poolCount).toBe(2);
    expect(out[0]!.totalLiquidityUsd).toBe(3_300_000);
    expect(out[0]!.totalVolume24hUsd).toBe(65_000);
    expect(out[0]!.iconUrl).toBe('https://dd.dexscreener.com/blub.png');
    expect(out[0]!.venues[0]!.dexId).toBe('aftermath');
    expect(out[0]!.venues[1]!.dexId).toBe('cetus');
  });

  it('matches tokens sitting on quoteToken side without returning unrelated baseToken (SUI/BLUB fix)', () => {
    const rawPairs: RawDexScreenerPair[] = [
      {
        chainId: 'sui',
        dexId: 'turbos',
        pairAddress: '0xpool_reversed',
        baseToken: { address: SUI_ADDR, symbol: 'SUI', name: 'Sui' },
        quoteToken: { address: BLUB_ADDR, symbol: 'BLUB', name: 'BLUB' },
        liquidity: { usd: 120_000 },
        volume: { h24: 4_000 },
      },
    ];

    const out = deduplicateDexScreenerPairs(rawPairs, 'BLUB');
    expect(out).toHaveLength(1);
    expect(out[0]!.symbol).toBe('BLUB');
    expect(out[0]!.coinType).toBe(BLUB_ADDR);
    expect(out[0]!.venues[0]!.quoteSymbol).toBe('SUI');
  });

  it('keeps genuine copycat tickers with different coinTypes separated and sorted by liquidity', () => {
    const rawPairs: RawDexScreenerPair[] = [
      {
        chainId: 'sui',
        dexId: 'cetus',
        pairAddress: '0xfake',
        baseToken: { address: FAKE_BLUB_ADDR, symbol: 'BLUB', name: 'Fake BLUB' },
        quoteToken: { address: SUI_ADDR, symbol: 'SUI', name: 'Sui' },
        liquidity: { usd: 4_500 },
        volume: { h24: 100 },
      },
      {
        chainId: 'sui',
        dexId: 'aftermath',
        pairAddress: '0xreal',
        baseToken: { address: BLUB_ADDR, symbol: 'BLUB', name: 'BLUB' },
        quoteToken: { address: SUI_ADDR, symbol: 'SUI', name: 'Sui' },
        liquidity: { usd: 2_100_000 },
        volume: { h24: 80_000 },
      },
    ];

    const out = deduplicateDexScreenerPairs(rawPairs, 'BLUB');
    expect(out).toHaveLength(2);
    expect(out[0]!.coinType).toBe(BLUB_ADDR);
    expect(out[1]!.coinType).toBe(FAKE_BLUB_ADDR);
  });
});
