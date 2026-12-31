import { describe, expect, it } from 'vitest';
import {
  analyzeExecutedPoolTrades,
  type RawGeckoTradeItem,
} from '../../packages/sui-engine/src/live/geckoTerminalClient';

function makeTrade(overrides: {
  maker: string;
  kind: 'buy' | 'sell';
  vol: number;
  block?: number;
  txHash?: string;
}): RawGeckoTradeItem {
  return {
    attributes: {
      block_number: overrides.block ?? 100,
      block_timestamp: '2026-12-25T08:00:00Z',
      tx_hash: overrides.txHash ?? `0x${Math.random().toString(16).slice(2, 10)}`,
      tx_from_address: overrides.maker,
      kind: overrides.kind,
      volume_in_usd: String(overrides.vol),
      price_to_in_usd: '0.005',
      price_from_in_usd: '0.005',
      to_token_amount: '1000',
      from_token_amount: '1000',
    },
  };
}

describe('analyzeExecutedPoolTrades (GeckoTerminal wash-trade & sniper forensics)', () => {
  it('flags WASH_RISK when ping-pong wallets drive >= 55% of sampled volume', () => {
    const trades: RawGeckoTradeItem[] = [];
    for (let i = 0; i < 6; i += 1) {
      trades.push(makeTrade({ maker: '0xwasher1', kind: 'buy', vol: 1200, block: 100 + i }));
      trades.push(makeTrade({ maker: '0xwasher1', kind: 'sell', vol: 1200, block: 101 + i }));
    }
    trades.push(makeTrade({ maker: '0xorganic1', kind: 'buy', vol: 100, block: 200 }));
    trades.push(makeTrade({ maker: '0xorganic2', kind: 'buy', vol: 100, block: 201 }));

    const res = analyzeExecutedPoolTrades(trades);
    expect(res.flowVerdict).toBe('WASH_RISK');
    expect(res.pingPongWalletCount).toBe(1);
    expect(res.pingPongVolumeSharePct).toBeGreaterThan(55);
    expect(res.uniqueWallets).toBe(3);
  });

  it('detects BOT_HEAVY from same-block buy bursts', () => {
    const trades: RawGeckoTradeItem[] = [
      makeTrade({ maker: '0xb1', kind: 'buy', vol: 50, block: 500 }),
      makeTrade({ maker: '0xb2', kind: 'buy', vol: 50, block: 500 }),
      makeTrade({ maker: '0xb3', kind: 'buy', vol: 50, block: 500 }),
      makeTrade({ maker: '0xb4', kind: 'buy', vol: 50, block: 501 }),
      makeTrade({ maker: '0xb5', kind: 'buy', vol: 50, block: 501 }),
      makeTrade({ maker: '0xb6', kind: 'buy', vol: 50, block: 501 }),
      makeTrade({ maker: '0xb7', kind: 'sell', vol: 50, block: 502 }),
      makeTrade({ maker: '0xb8', kind: 'sell', vol: 50, block: 503 }),
      makeTrade({ maker: '0xb9', kind: 'buy', vol: 50, block: 504 }),
      makeTrade({ maker: '0xb10', kind: 'sell', vol: 50, block: 505 }),
    ];

    const res = analyzeExecutedPoolTrades(trades);
    expect(res.sameBlockBurstCount).toBe(2);
    expect(res.maxBuysInSingleBlock).toBe(3);
    expect(res.flowVerdict).toBe('BOT_HEAVY');
  });

  it('classifies diverse one-way retail trades as ORGANIC_FLOW and tracks whale net flow >= $500', () => {
    const trades: RawGeckoTradeItem[] = Array.from({ length: 18 }, (_, i) =>
      makeTrade({
        maker: `0xwallet_${i}`,
        kind: i % 3 === 0 ? 'sell' : 'buy',
        vol: i === 1 ? 800 : i === 3 ? 520 : 280,
        block: 1000 + i,
      }),
    );

    const res = analyzeExecutedPoolTrades(trades);
    expect(res.flowVerdict).toBe('ORGANIC_FLOW');
    expect(res.pingPongWalletCount).toBe(0);
    expect(res.whaleBuyUsd).toBe(800);
    expect(res.whaleSellUsd).toBe(520);
    expect(res.netWhaleFlowUsd).toBe(280);
    expect(res.largestTradeUsd).toBe(800);
  });

  it('classifies broad multi-wallet two-sided arbitrage/MM pools as BOT_HEAVY (NOT WASH_RISK)', () => {
    const trades: RawGeckoTradeItem[] = [];
    // Simulate a liquid blue-chip pool (DEEP / CETUS): 20 unique wallets, 1 top MM bot trading both sides (~45%), rest <5%
    for (let i = 0; i < 10; i += 1) {
      trades.push(makeTrade({ maker: '0xmmbot', kind: 'buy', vol: 200, block: 100 + i }));
      trades.push(makeTrade({ maker: '0xmmbot', kind: 'sell', vol: 200, block: 101 + i }));
    }
    for (let i = 0; i < 19; i += 1) {
      trades.push(makeTrade({ maker: `0xtrader_${i}`, kind: i % 2 === 0 ? 'buy' : 'sell', vol: 120, block: 200 + i }));
      if (i < 5) {
        trades.push(makeTrade({ maker: `0xtrader_${i}`, kind: i % 2 === 0 ? 'sell' : 'buy', vol: 120, block: 220 + i }));
      }
    }
    const res = analyzeExecutedPoolTrades(trades);
    expect(res.uniqueWallets).toBeGreaterThanOrEqual(15);
    expect(res.top3WalletVolumeSharePct).toBeLessThan(75);
    expect(res.pingPongVolumeSharePct).toBeGreaterThan(55);
    expect(res.flowVerdict).toBe('BOT_HEAVY');
    expect(res.flowSummary).toMatch(/not proof of wash trading/i);
  });
});
