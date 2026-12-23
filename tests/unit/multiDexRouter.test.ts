import { describe, expect, it } from 'vitest';
import {
  SUPPORTED_SWAP_TOKENS,
  fromRawUnits,
  parseAftermathSorResponse,
  parseCetusV3Response,
  rankMultiDexQuotes,
  stripBigIntSuffix,
  toRawUnits,
} from '@lofi-citadel/sui-engine';

describe('Multi-DEX Live Meta-Router Engine', () => {
  it('converts decimal token amounts and strips Aftermath trailing BigInt suffix', () => {
    expect(stripBigIntSuffix('10000000000n')).toBe(10_000_000_000n);
    expect(stripBigIntSuffix('1181632210935')).toBe(1_181_632_210_935n);
    expect(toRawUnits(10, 9)).toBe(10_000_000_000n);
    expect(fromRawUnits('5575316', 6)).toBeCloseTo(5.575316, 6);
  });

  it('parses real captured Cetus v3 and Aftermath SOR payloads accurately', () => {
    const cetusPayload = {
      code: 200,
      msg: 'Success',
      data: {
        amount_in: 10_000_000_000,
        amount_out: 1_181_632_210_935,
        deviation_ratio: '0.00058484',
        paths: [
          {
            id: '0xd6918afa64d432b84b48088d165b0dda0b7459463a7d66365f7ff890cae22d2d',
            provider: 'CETUS',
            from: SUPPORTED_SWAP_TOKENS[0]!.coinType,
            target: SUPPORTED_SWAP_TOKENS[1]!.coinType,
            fee_rate: '0.0025',
            amount_in: 10_000_000_000,
            amount_out: 1_181_632_210_935,
          },
        ],
      },
    };
    const aftPayload = {
      routes: [
        {
          portion: '1000000000000000000n',
          coinIn: { type: SUPPORTED_SWAP_TOKENS[0]!.coinType, amount: '10000000000n' },
          coinOut: { type: SUPPORTED_SWAP_TOKENS[1]!.coinType, amount: '1175000000000n' },
          paths: [
            {
              protocolName: 'Cetus',
              poolId: '0xd6918afa64d432b84b48088d165b0dda0b7459463a7d66365f7ff890cae22d2d',
              coinIn: { type: SUPPORTED_SWAP_TOKENS[0]!.coinType, amount: '10000000000n', tradeFee: '25000000n' },
              coinOut: { type: SUPPORTED_SWAP_TOKENS[1]!.coinType, amount: '1175000000000n' },
            },
          ],
        },
      ],
    };

    const qCetus = parseCetusV3Response({
      venueId: 'cetus_meta',
      venueLabel: 'Meta-Split (Cetus v3)',
      payload: cetusPayload,
      amountInRaw: 10_000_000_000n,
      fromDecimals: 9,
      toDecimals: 9,
      latencyMs: 120,
    });
    const qAft = parseAftermathSorResponse({
      payload: aftPayload,
      amountInRaw: 10_000_000_000n,
      fromDecimals: 9,
      toDecimals: 9,
      latencyMs: 145,
    });

    expect(qCetus.ok).toBe(true);
    expect(qCetus.amountOut).toBeCloseTo(1181.632211, 4);
    expect(qCetus.avgFeeBps).toBe(25);
    expect(qAft.ok).toBe(true);
    expect(qAft.amountOut).toBeCloseTo(1175, 4);
    expect(qAft.avgFeeBps).toBe(25);

    const ranked = rankMultiDexQuotes({
      from: SUPPORTED_SWAP_TOKENS[0]!,
      to: SUPPORTED_SWAP_TOKENS[1]!,
      amountIn: 10,
      amountInRaw: 10_000_000_000n,
      quotes: [qAft, qCetus],
    });
    expect(ranked.live).toBe(true);
    expect(ranked.bestVenue).toBe('Meta-Split (Cetus v3)');
    expect(ranked.spreadSavingsPct).toBeGreaterThan(0.5);
    expect(ranked.anomalyWarning).toBeNull();
  });

  it('flags cross-aggregator divergence anomalies honestly and handles empty payloads', () => {
    const base = {
      source: 'cetus_v3' as const,
      ok: true,
      amountInRaw: '10000000000',
      amountOutRaw: '1000',
      effectivePrice: 1,
      deviationPct: 0.1,
      avgFeeBps: 25,
      gasEstimateSui: 0.002,
      hopCount: 1,
      protocolsUsed: ['CETUS'],
      hops: [],
      latencyMs: 80,
      isBest: false,
      savingsVsWorstPct: 0,
      savingsVsWorstOut: 0,
    };
    const ranked = rankMultiDexQuotes({
      from: SUPPORTED_SWAP_TOKENS[0]!,
      to: SUPPORTED_SWAP_TOKENS[2]!,
      amountIn: 10,
      amountInRaw: 10_000_000_000n,
      quotes: [
        { ...base, venueId: 'cetus_meta', venueLabel: 'Meta-Split (Cetus v3)', amountOut: 5.5 },
        { ...base, source: 'aftermath_sor', venueId: 'aftermath_sor', venueLabel: 'Aftermath SOR', amountOut: 5.1 },
      ],
    });
    expect(ranked.crossAggregatorDeltaPct).toBeGreaterThan(3);
    expect(ranked.anomalyWarning).toContain('High aggregator divergence');

    const empty = rankMultiDexQuotes({
      from: SUPPORTED_SWAP_TOKENS[0]!,
      to: SUPPORTED_SWAP_TOKENS[1]!,
      amountIn: 10,
      amountInRaw: 10_000_000_000n,
      quotes: [{ ...base, ok: false, amountOut: 0, error: 'timeout' }],
    });
    expect(empty.live).toBe(false);
    expect(empty.dataOrigin).toBe('LOCAL_SANDBOX');
  });
});
