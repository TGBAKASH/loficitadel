import { afterEach, describe, expect, it, vi } from 'vitest';
import { addAmounts, amountToFloat, maxAmount, minAmount } from '@lofi-citadel/policy';
import {
  analyzeUnsignedTxBlastRadius,
  classifyWalletObjectsForRebate,
  fetchMultiDexRoutesLive,
  resolveSwapTokenSpec,
  sharedSuiTransport,
} from '@lofi-citadel/sui-engine';
import * as coinMetadataRegistry from '../../packages/sui-engine/src/transport/coinMetadataRegistry.js';
import { clearBotCache, executeBotIntent, type BotContextSnapshot } from '../../apps/web/src/lib/copilotEngine';
import * as liveDataClient from '../../apps/web/src/lib/liveDataClient';
import { drawQrOnCanvas, generateQrMatrix } from '../../apps/web/src/lib/qrCanvas';
import { evaluateTxFirewallPolicy } from '../../apps/web/src/lib/txFirewall';

const SENDER = '0x0000000000000000000000000000000000000000000000000000000000001111';
const OTHER = '0x0000000000000000000000000000000000000000000000000000000000002222';
const SUI = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI';
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC';
const CUSTOM_COIN = `0x${'a'.repeat(64)}::meme::MEME`;

const CTX: BotContextSnapshot = {
  defaultNetwork: 'mainnet',
  connectedAddress: null,
  activeScanTarget: '',
  activeDistrict: 'sanctuary',
};

function encodeUleb128(n: number): number[] {
  const out: number[] = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function hexToBytes(hex: string): number[] {
  const clean = hex.replace(/^0x/, '').padStart(64, '0');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 2) {
    out.push(parseInt(clean.slice(i, i + 2), 16));
  }
  return out;
}

function buildCanonicalMoveCallB64(): string {
  const pkgBytes = hexToBytes(OTHER);
  const mod = Array.from(new TextEncoder().encode('router'));
  const fn = Array.from(new TextEncoder().encode('swap'));
  const bytes = Uint8Array.from([
    0, // TransactionData::V1
    0, // TransactionKind::ProgrammableTransaction
    0, // 0 inputs
    1, // 1 command
    0, // Command::MoveCall
    ...pkgBytes,
    ...encodeUleb128(mod.length),
    ...mod,
    ...encodeUleb128(fn.length),
    ...fn,
    0, // 0 type_args
    0, // 0 args
    ...hexToBytes(SENDER), // sender
    0, // 0 gas payment objects
    ...hexToBytes(SENDER), // gas owner
    ...Array(8).fill(0).map((_, i) => (i === 0 ? 0xe8 : i === 1 ? 0x03 : 0)), // price 1000
    ...Array(8).fill(0).map((_, i) => (i === 0 ? 0x40 : i === 1 ? 0x42 : i === 2 ? 0x0f : 0)), // budget 1_000_000
    0, // Expiration::None
  ]);
  return Buffer.from(bytes).toString('base64');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('pre-Mainnet hardening regression checks', () => {
  it('fails closed in addAmounts, maxAmount, minAmount, and amountToFloat on malformed inputs', () => {
    expect(addAmounts('1000', '250')).toBe('1250');
    expect(addAmounts('9007199254740993', '9007199254740993')).toBe('18014398509481986');
    expect(maxAmount('9007199254740993', '9007199254740994')).toBe('9007199254740994');
    expect(minAmount('9007199254740993', '9007199254740994')).toBe('9007199254740993');
    expect(amountToFloat('1500000', 6)).toBe(1.5);
    expect(() => addAmounts('-1', '10')).toThrow(/Invalid base-unit amount/);
    expect(() => addAmounts('10', '1.5')).toThrow(/Invalid base-unit amount/);
    expect(() => addAmounts('abc', '10')).toThrow(/Invalid base-unit amount/);
    expect(() => addAmounts('', '0')).toThrow(/Invalid base-unit amount/);
    expect(() => addAmounts(' 10', '5')).toThrow(/Invalid base-unit amount/);
    expect(() => maxAmount('bad', '10')).toThrow(/Invalid base-unit amount/);
    expect(() => minAmount('10', 'bad')).toThrow(/Invalid base-unit amount/);
    expect(() => amountToFloat('bad', 6)).toThrow(/Invalid base-unit amount/);
    expect(() => amountToFloat('100', 19)).toThrow(/Invalid decimals/);
    expect(() => amountToFloat('100', -1)).toThrow(/Invalid decimals/);
  });

  it('resolves live decimals for raw coinType /holders, rejects fallback/out-of-range, and does not cache refusals', async () => {
    clearBotCache();
    vi.spyOn(liveDataClient, 'searchDexScreenerDirect').mockResolvedValue([]);
    const holdersSpy = vi.spyOn(liveDataClient, 'inspectHoldersAndLpDirect').mockResolvedValue({
      live: true,
      network: 'mainnet',
      coinType: CUSTOM_COIN,
      decimals: 6,
      totalSupplyRaw: '1000000',
      sampledCoins: 1,
      sampledNonZeroHolders: 1,
      dataSource: 'graphql_sample_only',
      partialSample: true,
      sampleCoveragePct: 10,
      topHolders: [],
      lpPools: [],
      deployerFundedLinks: [],
      concentrationReport: {
        top10Pct: 10,
        hhi: 100,
        sybilClusterCount: 0,
        clusters: [],
        riskFlags: [],
      },
    } as never);

    vi.spyOn(coinMetadataRegistry, 'getCoinMetadataLive').mockResolvedValueOnce({
      coinType: CUSTOM_COIN,
      normalizedType: CUSTOM_COIN,
      symbol: 'MEME',
      name: 'Meme',
      decimals: 9,
      description: '',
      iconUrl: '',
      supplyRaw: '0',
      resolvedFrom: 'fallback',
      cachedAtMs: Date.now(),
    });

    const fbRes = await executeBotIntent(`/holders ${CUSTOM_COIN}`, CTX);
    expect(fbRes.card.kind).toBe('text');
    expect(fbRes.card.kind === 'text' ? fbRes.card.text : '').toMatch(/Refusing to guess 9 decimals/i);
    expect(holdersSpy).not.toHaveBeenCalled();

    // Immediately retry WITHOUT clearBotCache() — refusal must not have been cached.
    vi.spyOn(coinMetadataRegistry, 'getCoinMetadataLive').mockResolvedValueOnce({
      coinType: CUSTOM_COIN,
      normalizedType: CUSTOM_COIN,
      symbol: 'MEME',
      name: 'Meme',
      decimals: 25,
      description: '',
      iconUrl: '',
      supplyRaw: '1000000',
      resolvedFrom: 'graphql_live',
      cachedAtMs: Date.now(),
    });

    const badDecRes = await executeBotIntent(`/holders ${CUSTOM_COIN}`, CTX);
    expect(badDecRes.card.kind).toBe('text');
    expect(holdersSpy).not.toHaveBeenCalled();

    // Immediately retry again WITHOUT clearBotCache() — live valid metadata should now succeed.
    vi.spyOn(coinMetadataRegistry, 'getCoinMetadataLive').mockResolvedValueOnce({
      coinType: CUSTOM_COIN,
      normalizedType: CUSTOM_COIN,
      symbol: 'MEME',
      name: 'Meme',
      decimals: 6,
      description: '',
      iconUrl: '',
      supplyRaw: '1000000',
      resolvedFrom: 'graphql_live',
      cachedAtMs: Date.now(),
    });

    const okRes = await executeBotIntent(`/holders ${CUSTOM_COIN}`, CTX);
    expect(okRes.card.kind).toBe('holders_report');
    expect(holdersSpy).toHaveBeenCalledWith(
      expect.objectContaining({ coinType: CUSTOM_COIN, decimals: 6, network: 'mainnet' }),
    );
  });

  it('never treats fallback metadata as verified in presignFirewall or multiDexRouter', async () => {
    vi.spyOn(coinMetadataRegistry, 'getCoinMetadataLive').mockResolvedValue({
      coinType: CUSTOM_COIN,
      normalizedType: CUSTOM_COIN,
      symbol: 'MEME',
      name: 'Meme',
      decimals: 9,
      description: '',
      iconUrl: '',
      supplyRaw: '0',
      resolvedFrom: 'fallback',
      cachedAtMs: Date.now(),
    });

    vi.spyOn(sharedSuiTransport, 'simulateRawTransaction').mockResolvedValueOnce({
      success: true,
      gasComputationMist: '1000',
      gasStorageMist: '0',
      gasRebateMist: '0',
      netGasMist: '1000',
      balanceChanges: [
        { owner: SENDER, coinType: CUSTOM_COIN, amount: '-1000000' },
        { owner: SENDER, coinType: USDC, amount: '5000000' },
      ],
      latencyMs: 5,
    });

    const fwRep = await analyzeUnsignedTxBlastRadius({
      txBytesBase64: buildCanonicalMoveCallB64(),
      network: 'mainnet',
      expectedSender: SENDER,
      skipLivePriceFetch: true,
    });
    const customDelta = fwRep.balanceDeltas.find((d) => d.coinType === CUSTOM_COIN);
    expect(customDelta?.decimalsVerified).toBe(false);
    expect(fwRep.verdict).toBe('CAUTION');

    const resolvedSpec = await resolveSwapTokenSpec({
      symbol: 'MEME',
      coinType: CUSTOM_COIN,
      decimals: 9,
      decimalsUnverified: true,
    });
    expect(resolvedSpec.decimalsUnverified).toBe(true);

    const routeRes = await fetchMultiDexRoutesLive({
      from: { symbol: 'MEME', coinType: CUSTOM_COIN, decimals: 9, decimalsUnverified: true },
      to: { symbol: 'USDC', coinType: USDC, decimals: 6 },
      amountIn: 10,
    });
    expect(routeRes.quotes).toHaveLength(0);
    expect(routeRes.live).toBe(false);
  });

  it('catches native SUI bait-return swaps while allowing fair swaps and pure-gas claims in txFirewall', () => {
    const drain = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      usdPricesByCoinType: { [SUI]: 1.5, [USDC]: 1.0 },
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '2000000',
        gasStorageMist: '0',
        netGasMist: '2000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-20002000000' }, // -20 SUI swap + 0.002 gas
          { owner: SENDER, coinType: USDC, amount: '10001' }, // ~$0.01 USDC back
        ],
      },
    });
    expect(drain.action).toBe('DENY');
    expect(drain.triggeredRules.some((r) => r.id === 'bait-return-value-loss')).toBe(true);

    const fair = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      usdPricesByCoinType: { [SUI]: 1.5, [USDC]: 1.0 },
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '2000000',
        gasStorageMist: '0',
        netGasMist: '2000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-10002000000' }, // -10 SUI swap + 0.002 gas
          { owner: SENDER, coinType: USDC, amount: '15000000' }, // +$15 USDC
        ],
      },
    });
    expect(fair.action).toBe('ALLOW');

    const unpriced = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '2000000',
        gasStorageMist: '0',
        netGasMist: '2000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-10002000000' },
          { owner: SENDER, coinType: USDC, amount: '15000000' },
        ],
      },
    });
    expect(unpriced.action).toBe('WARN');
    expect(unpriced.triggeredRules.some((r) => r.id === 'unverified-swap-value-ratio')).toBe(true);

    const pureGasClaim = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '2000000',
        gasStorageMist: '0',
        netGasMist: '2000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-2000000' }, // gas only
          { owner: SENDER, coinType: USDC, amount: '10000000' }, // +10 USDC reward claim
        ],
      },
    });
    expect(pureGasClaim.action).toBe('ALLOW');

    // Exact dust-major boundary (10_000 raw = $0.01 USDC) returning for 20 SUI MUST be denied!
    const dustBoundaryDrain = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      usdPricesByCoinType: { [SUI]: 1.5, [USDC]: 1.0 },
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '2000000',
        gasStorageMist: '0',
        netGasMist: '2000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-20002000000' },
          { owner: SENDER, coinType: USDC, amount: '10000' },
        ],
      },
    });
    expect(dustBoundaryDrain.action).toBe('DENY');
    expect(dustBoundaryDrain.triggeredRules.some((r) => r.id === 'bait-return-dust-major')).toBe(true);

    // Non-major unknown bait return for 20 SUI must WARN (never silently ALLOW).
    const nonMajorReturn = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '2000000',
        gasStorageMist: '0',
        netGasMist: '2000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-20002000000' },
          { owner: SENDER, coinType: CUSTOM_COIN, amount: '500000000' },
        ],
      },
    });
    expect(nonMajorReturn.action).toBe('WARN');
    expect(nonMajorReturn.triggeredRules.some((r) => r.id === 'unverified-swap-value-ratio')).toBe(true);

    // Plain one-way native SUI transfer below policy cap stays ALLOW.
    const plainSuiSend = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '2000000',
        gasStorageMist: '0',
        netGasMist: '2000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-20002000000' },
          { owner: OTHER, coinType: SUI, amount: '20000000000' },
        ],
      },
    });
    expect(plainSuiSend.action).toBe('ALLOW');

    // Pure gas claim receiving dust USDC (no SUI sent beyond gas) stays ALLOW.
    const pureGasDustClaim = evaluateTxFirewallPolicy({
      senderAddress: SENDER,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: '',
        txBytesSha256: '',
        senderAddress: SENDER,
        gasComputationMist: '2000000',
        gasStorageMist: '0',
        netGasMist: '2000000',
        balanceChanges: [
          { owner: SENDER, coinType: SUI, amount: '-2000000' },
          { owner: SENDER, coinType: USDC, amount: '10000' },
        ],
      },
    });
    expect(pureGasDustClaim.action).toBe('ALLOW');
  });

  it('flags missing metadata as decimalsVerified: false in classifyWalletObjectsForRebate', () => {
    const rep = classifyWalletObjectsForRebate({
      address: SENDER,
      network: 'mainnet',
      objects: [
        {
          objectId: `0x${'1'.repeat(64)}`,
          version: 1,
          digest: 'd1',
          storageRebateMist: '1000000',
          typeRepr: `0x2::coin::Coin<${CUSTOM_COIN}>`,
          balanceRaw: '500000',
        },
        {
          objectId: `0x${'2'.repeat(64)}`,
          version: 1,
          digest: 'd2',
          storageRebateMist: '1000000',
          typeRepr: `0x2::coin::Coin<${CUSTOM_COIN}>`,
          balanceRaw: '250000',
        },
      ],
      coinMetaMap: {},
      hasMorePages: false,
      suiBalance: { mist: '0', sui: 0 },
      latencyMs: 1,
    });
    expect(rep.fragmentedCoins).toHaveLength(1);
    expect(rep.fragmentedCoins[0]?.decimalsVerified).toBe(false);
  });

  it('draws a full ISO 4-module quiet zone around QR modules for both V3 and max-length V6-L URLs', () => {
    for (const url of [
      'https://loficitadel.tgbakash64.workers.dev/card/LOFI',
      'https://loficitadel.tgbakash64.workers.dev/card/0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503%3A%3Alofi%3A%3ALOFI',
    ]) {
      const mat = generateQrMatrix(url)!;
      expect(mat).not.toBeNull();
      const n = mat.length;
      const mod = 4;
      const sizePx = (n + 8) * mod;
      const rects: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
      const mockCtx = {
        fillStyle: '',
        fillRect(x: number, y: number, w: number, h: number) {
          rects.push({ x, y, w, h, fill: this.fillStyle });
        },
      } as unknown as CanvasRenderingContext2D;

      expect(drawQrOnCanvas(mockCtx, url, 10, 20, sizePx)).toBe(true);
      const darkRects = rects.filter((r) => r.fill === '#07101d');
      expect(darkRects.length).toBeGreaterThan(0);
      const margin = 4 * mod;
      for (const r of darkRects) {
        expect(r.x).toBeGreaterThanOrEqual(10 + margin);
        expect(r.y).toBeGreaterThanOrEqual(20 + margin);
        expect(r.x + r.w).toBeLessThanOrEqual(10 + sizePx - margin);
        expect(r.y + r.h).toBeLessThanOrEqual(20 + sizePx - margin);
      }
    }
  });
});
