import { describe, expect, it } from 'vitest';
import {
  LOFI_COIN_TYPE,
} from '@lofi-citadel/shared-types';
import {
  formatUsdCompact,
  simulateOrderbookFill,
  verifyContractAuthenticity,
} from '@lofi-citadel/sui-engine';

describe('Core Mechanics: Official Contract Registry & L2 Fill Simulator', () => {
  it('never false-flags official Walrus or Lofi objects even when labeled voucher/airdrop', () => {
    const lofiVoucher = verifyContractAuthenticity(LOFI_COIN_TYPE, 'LOFI Reward Voucher Airdrop');
    expect(lofiVoucher.status).toBe('verified_official');
    expect(lofiVoucher.protocolName).toBe('Lofi The Yeti');

    const walrusVoucher = verifyContractAuthenticity(
      '0x356a26eb9e012a68958082340d4c4116e7f55615cf27affcff209cf0ae544f59::wal::WAL',
      'Walrus Storage Voucher',
    );
    expect(walrusVoucher.status).toBe('verified_official');
    expect(walrusVoucher.protocolName).toBe('Walrus Protocol');
  });

  it('flags fake impersonator contracts claiming Lofi/Walrus voucher from unknown package IDs', () => {
    const fake = verifyContractAuthenticity(
      '0xdeadbeef00000000000000000000000000000000000000000000000000000000::bait::Voucher',
      'Claim Free LOFI Airdrop Voucher',
    );
    expect(fake.status).toBe('impersonator_suspect');
  });

  it('walks real L2 orderbook levels accurately for buy & sell slippage simulation', () => {
    const mockBook = {
      poolKey: 'SUI_USDC',
      baseSymbol: 'SUI',
      quoteSymbol: 'USDC',
      timestampMs: 0,
      midPrice: 1.0,
      bestBid: 0.99,
      bestAsk: 1.01,
      spreadBps: 200,
      bidDepthNotional: 0,
      askDepthNotional: 0,
      bids: [
        { price: 0.99, quantity: 100, cumulativeQty: 100, notionalQuote: 99, isWhaleWall: false },
        { price: 0.95, quantity: 200, cumulativeQty: 300, notionalQuote: 190, isWhaleWall: false },
      ],
      asks: [
        { price: 1.01, quantity: 100, cumulativeQty: 100, notionalQuote: 101, isWhaleWall: false },
        { price: 1.05, quantity: 200, cumulativeQty: 300, notionalQuote: 210, isWhaleWall: false },
      ],
      source: 'deepbook_v3_live' as const,
    };

    const buy = simulateOrderbookFill(mockBook, 'buy', 200);
    expect(buy.isComplete).toBe(true);
    expect(buy.levelsConsumed).toBe(2);
    expect(buy.quoteTotal).toBe(206); // 100 * 1.01 + 100 * 1.05
    expect(buy.avgFillPrice).toBe(1.03);
    expect(buy.slippagePct).toBe(3);

    const partial = simulateOrderbookFill(mockBook, 'sell', 500);
    expect(partial.isComplete).toBe(false);
    expect(partial.filledQty).toBe(300);
    expect(partial.unfilledQty).toBe(200);
  });

  it('formats USD amounts compactly without NaN or slop', () => {
    expect(formatUsdCompact(0)).toBe('$0');
    expect(formatUsdCompact(0.00475)).toBe('$0.00475');
    expect(formatUsdCompact(95120)).toBe('$95.1K');
    expect(formatUsdCompact(4760000)).toBe('$4.76M');
  });
});
