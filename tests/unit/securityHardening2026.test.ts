import { describe, expect, it, beforeEach } from 'vitest';
import edgeWorker, {
  _resetEdgeRateLimiterForTests,
  buildCanonicalCacheKey,
  normalizeCanonicalCoinType,
} from '../../apps/web/worker/index';
import {
  buildOfficialDexSwapUrl,
  padSuiHex64,
  safeHttpsUrl,
} from '../../packages/sui-engine/src/live/protocolRegistry';
import { scanWebsiteUrlSafety } from '../../packages/sui-engine/src/live/urlSafetyScanner';
import { evaluateDeepSecurityChecks } from '../../packages/sui-engine/src/live/deepCoinSecurity';
import {
  analyzeUnsignedTxBlastRadius,
  isCanonicalNativeSui,
} from '../../packages/sui-engine/src/live/presignFirewall';
import { evaluateTribunalFirewall } from '../../packages/sui-engine/src/tribunal/ptbFirewall';
import { compileIntentPolicy } from '../../packages/sui-engine/src/tribunal/policyCompiler';
import {
  evaluateTxFirewallPolicy,
  isCanonicalNativeSuiType,
} from '../../apps/web/src/lib/txFirewall';
import {
  signAndExecuteSuiTransaction,
  verifyClearSigningPayload,
  type DiscoveredSuiWallet,
} from '../../apps/web/src/lib/walletStandard';
import { buildRouteUrl, parseRouteFromLocation } from '../../apps/web/src/lib/router';
import {
  decryptCapsule,
  encryptCapsule,
} from '../../packages/walrus-sdk/src/crypto/capsuleCipher';
import { packQuilt, sniffMimeType, unpackQuilt } from '../../packages/walrus-sdk/src/quilt/bundler';
import { renderShieldBadgeHtml } from '../../packages/embed-sui-shield/src/index';
import {
  generateMlDsa65Keypair,
  signAgentChain,
  verifyAgentChain,
} from '../../packages/pqc-core/src/signatures';

describe('Security Hardening 2026 — Edge Worker', () => {
  const spaHtmlEnv = {
    ASSETS: {
      fetch: async () =>
        new Response('<!doctype html><html><body>SPA</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    },
    INODRA_API_KEY: 'test_inodra_key',
  };

  beforeEach(() => {
    _resetEdgeRateLimiterForTests();
  });

  it('blocks untrusted cross-origin callers (zero Access-Control-Allow-Origin: *) and enforces HSTS + JSON CSP', async () => {
    const blocked = await edgeWorker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/health', {
        headers: { Origin: 'https://evil-drainer.example' },
      }),
      spaHtmlEnv,
    );
    expect(blocked.status).toBe(403);
    expect(blocked.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const allowed = await edgeWorker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/health', {
        headers: { Origin: 'https://loficitadel.tgbakash64.workers.dev' },
      }),
      spaHtmlEnv,
    );
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('https://loficitadel.tgbakash64.workers.dev');
    expect(allowed.headers.get('Strict-Transport-Security')).toContain('max-age=31536000');
    expect(allowed.headers.get('Content-Security-Policy')).toBe("default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  });

  it('returns real 404 (not SPA text/html) for superseded /assets/*.js chunks after a redeploy', async () => {
    const res = await edgeWorker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/assets/DeepBookModule-OLD123.js'),
      spaHtmlEnv,
    );
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Type')).toContain('text/plain');
  });

  it('rate-limits paid /api/edge/intel/* requests per IP (30/min) and validates inputs strictly', async () => {
    const badPool = await edgeWorker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/intel/deepbook-ohclv?pool=!!'),
      spaHtmlEnv,
    );
    expect(badPool.status).toBe(400);

    const badDexCoin = await edgeWorker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/dex-cache?q=not::valid::coin!'),
      spaHtmlEnv,
    );
    expect(badDexCoin.status).toBe(400);

    const badAt = await edgeWorker.fetch(
      new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/intel/wallet/balances-at?address=0x2&at=2099-01-01T00:00:00Z'),
      spaHtmlEnv,
    );
    expect(badAt.status).toBe(400);

    let lastStatus = 200;
    for (let i = 0; i < 31; i += 1) {
      const r = await edgeWorker.fetch(
        new Request('https://loficitadel.tgbakash64.workers.dev/api/edge/intel/coin?type=invalid', {
          headers: { 'CF-Connecting-IP': '203.0.113.7' },
        }),
        spaHtmlEnv,
      );
      lastStatus = r.status;
    }
    expect(lastStatus).toBe(429);
  });

  it('canonicalizes coin cache keys deterministically regardless of hex case or param order', () => {
    const a = normalizeCanonicalCoinType('0x2::SUI::sui');
    const b = normalizeCanonicalCoinType('0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI');
    expect(a).toBe(b);
    const k1 = buildCanonicalCacheKey('https://x.dev', '/api/edge/intel/wallet/balances-at', [['at', 't1'], ['address', '0x2']]);
    const k2 = buildCanonicalCacheKey('https://x.dev', '/api/edge/intel/wallet/balances-at', [['address', '0x2'], ['at', 't1']]);
    expect(k1).toBe(k2);
  });
});

describe('Security Hardening 2026 — Links, URLs, Scanners & Firewalls', () => {
  it('fixes Momentum link, anchors padSuiHex64, and sanitizes external URLs', () => {
    expect(buildOfficialDexSwapUrl('momentum', '0x2::sui::SUI', '0x2::sui::SUI').url).toBe('https://app.mmt.finance/trade');
    expect(padSuiHex64('0x2evil')).toBe('0x2evil');
    expect(safeHttpsUrl('javascript:alert(1)')).toBe('');
    expect(safeHttpsUrl('//evil.example/a.png')).toBe('');
    expect(safeHttpsUrl('https://cdn.dexscreener.com/logo.png')).toBe('https://cdn.dexscreener.com/logo.png');
  });

  it('does not treat arbitrary *.walrus.site subdomains as official trusted domains', () => {
    const rep = scanWebsiteUrlSafety('https://scam-drainer.walrus.site/claim-airdrop');
    expect(rep.isOfficialTrusted).toBe(false);
    expect(rep.verdict).not.toBe('OFFICIAL');
  });

  it('does not certify empty top-level TreasuryCap query as fixed-supply pass', () => {
    const res = evaluateDeepSecurityChecks({
      coinType: '0x1234::fake::FAKE',
      moduleNames: ['fake'],
      structNames: ['fake::FAKE'],
      packageVersion: 1,
      capQueryOk: true,
      capOwnership: [],
      dangerousFunctions: [],
      packageEntryTraps: [],
      otwValid: true,
      honeypot: {
        tested: false,
        sellable: true,
        canBuy: true,
        canSell: true,
        retentionPct: 99,
        buyVenue: 'test',
        sellVenue: 'test',
        suiIn: 10,
        tokensBought: 10,
        suiBack: 9.9,
        crossDexDeltaPct: 0,
        verdict: 'TRADEABLE',
        reason: 'ok',
      } as never,
    });
    expect(res.checks.find((c) => c.id === 'treasury-cap')?.status).toBe('warn');
  });

  it('enforces real decimals, blocks non-SUI drains, UpgradeCap moves, spoofed SUI & malformed amounts in txFirewall', () => {
    const sender = '0x000000000000000000000000000000000000000000000000000000000000aaaa';
    expect(isCanonicalNativeSuiType('0x2::sui::SUI')).toBe(true);
    expect(isCanonicalNativeSuiType('0xdead::sui::SUI')).toBe(false);
    expect(isCanonicalNativeSui('0xdead::sui::SUI')).toBe(false);

    const fw = evaluateTxFirewallPolicy({
      senderAddress: sender,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'AAAAAAAAAAAAAAAAAAAA',
        txBytesSha256: 'abc',
        senderAddress: sender,
        gasComputationMist: '1000',
        gasStorageMist: '0',
        netGasMist: '1000',
        balanceChanges: [
          {
            owner: sender,
            coinType: '0xfa7ac3951fdca92c5200d468d31a365eb03b2be9936fde615e69f0c1274ad3a0::BLUB::BLUB',
            amount: '-1000', // 10.00 BLUB (2 decimals!)
          },
          {
            owner: sender,
            coinType: '0xdeeb7a4662eec9f2f3def03fb937a663dddaa2e215b8078a284d026b7946c270::deep::DEEP',
            amount: '-5000000', // 5 DEEP (6 decimals!)
          },
        ],
      },
      transferredObjectTypes: ['0x2::package::UpgradeCap'],
    });
    expect(fw.action).toBe('DENY');
    expect(fw.coinDeltas[0]?.formattedAmount).toBe(-10);
    expect(fw.triggeredRules.some((r) => r.id === 'privileged-cap-transfer')).toBe(true);
    expect(fw.triggeredRules.some((r) => r.id === 'non-sui-one-way-outflow')).toBe(true);
  });

  it('rejects oversized >256KB unsigned tx payloads in presignFirewall', async () => {
    const huge = 'A'.repeat(400_000);
    const rep = await analyzeUnsignedTxBlastRadius({ txBytesBase64: huge });
    expect(rep.verdict).toBe('FAILED');
    expect(rep.error).toBe('payload_too_large');
  });

  it('enforces real WalletAccount ownership, SHA-256 byte equality, and v1 fallback in walletStandard', async () => {
    expect(
      verifyClearSigningPayload({
        expectedChain: 'sui:mainnet',
        targetChain: 'sui:mainnet',
        txBytesB64: 'AAAAAAAAAAAAAAAAAAAA',
        dryRunVerified: true,
        expectedTxBytesSha256: 'aaa',
        actualTxBytesSha256: 'bbb',
      }).ok,
    ).toBe(false);

    const fakeAcct = {
      address: '0x0000000000000000000000000000000000000000000000000000000000001234',
      publicKey: new Uint8Array([1, 2, 3]),
      chains: ['sui:mainnet'],
      features: [],
    };
    const v1Calls: unknown[] = [];
    const mockWallet = {
      name: 'LegacyWallet',
      icon: '',
      chains: ['sui:mainnet'],
      accounts: [fakeAcct],
      features: {
        'sui:signAndExecuteTransactionBlock': {
          signAndExecuteTransactionBlock: async (inp: unknown) => {
            v1Calls.push(inp);
            return { digest: 'Digest12345678901234567890' };
          },
        },
      },
    } as unknown as DiscoveredSuiWallet['wallet'];

    // Unconnected watch address MUST be rejected!
    const denied = await signAndExecuteSuiTransaction({
      entry: { name: 'LegacyWallet', icon: '', wallet: mockWallet },
      expectedChain: 'sui:mainnet',
      targetChain: 'sui:mainnet',
      txBytesB64: 'AAAAAAAAAAAAAAAAAAAA',
      dryRunVerified: true,
      accountAddress: '0x0000000000000000000000000000000000000000000000000000000000009999',
      transactionObject: { toJSON: async () => '{}' },
    });
    expect(denied.ok).toBe(false);

    // Connected account succeeds via v1 fallback and receives real WalletAccount object!
    const ok = await signAndExecuteSuiTransaction({
      entry: { name: 'LegacyWallet', icon: '', wallet: mockWallet },
      expectedChain: 'sui:mainnet',
      targetChain: 'sui:mainnet',
      txBytesB64: 'AAAAAAAAAAAAAAAAAAAA',
      dryRunVerified: true,
      accountAddress: fakeAcct.address,
      transactionObject: { toJSON: async () => '{}' },
    });
    expect(ok.ok).toBe(true);
    expect((v1Calls[0] as { account: typeof fakeAcct }).account).toBe(fakeAcct);
  });
});

describe('Security Hardening 2026 — Crypto, Walrus Quilt, Embeds, Tribunal & Router', () => {
  it('binds capsule header metadata as AES-GCM AAD and enforces strong passphrase & iteration caps', async () => {
    await expect(
      encryptCapsule(new Uint8Array([1, 2, 3]), 'short', { originalName: 'a.txt' }),
    ).rejects.toThrow();
    await expect(
      encryptCapsule(new Uint8Array([1, 2, 3]), 'very-strong-passphrase', {
        originalName: 'a.txt',
        iterations: 9_000_000,
      }),
    ).rejects.toThrow();

    const env = await encryptCapsule(new TextEncoder().encode('hello glacier'), 'very-strong-passphrase', {
      originalName: 'report.txt',
      iterations: 100_000,
    });
    const ok = await decryptCapsule(env.packedBytes, 'very-strong-passphrase');
    expect(new TextDecoder().decode(ok.plaintext)).toBe('hello glacier');

    // Tamper originalName inside header -> AES-GCM AAD MUST reject decryption!
    const headerLen = new DataView(env.packedBytes.buffer).getUint32(8, true);
    const headerJson = new TextDecoder().decode(env.packedBytes.subarray(12, 12 + headerLen));
    const tamperedHeader = new TextEncoder().encode(headerJson.replace('report.txt', 'evil00.txt'));
    expect(tamperedHeader.byteLength).toBe(headerLen);
    const tamperedPacked = new Uint8Array(env.packedBytes);
    tamperedPacked.set(tamperedHeader, 12);
    await expect(decryptCapsule(tamperedPacked, 'very-strong-passphrase')).rejects.toThrow();
  });

  it('rejects path traversal and neutralizes active SVG MIME in Quilt bundler', () => {
    expect(() =>
      packQuilt('bad', [{ path: '../etc/passwd', mimeType: 'text/plain', bytes: new Uint8Array([1]) }]),
    ).toThrow();
    expect(sniffMimeType('xss.svg', new TextEncoder().encode('<svg/>'))).toBe('application/octet-stream');

    const packed = packQuilt('good', [
      { path: 'doc.txt', mimeType: 'text/plain', bytes: new TextEncoder().encode('verified') },
    ]);
    const unpacked = unpackQuilt(packed.archiveBytes);
    expect(unpacked.files[0]?.path).toBe('doc.txt');
  });

  it('escapes untrusted HTML/XSS inside embed-sui-shield badge output', () => {
    const html = renderShieldBadgeHtml({
      grade: '"><script>alert(1)</script>' as 'A',
      overallScore: 95,
    } as never);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&quot;');
  });

  it('enforces network, sender, future quote timestamp, and malformed gas checks in tribunal ptbFirewall', () => {
    const now = Date.now();
    const policy = compileIntentPolicy({
      userAddress: '0x2',
      network: 'testnet',
      intentSummary: 'Security regression test swap',
      allowedPackages: ['0x3'],
      allowedMoveFunctions: ['0x3::m::swap'],
      allowedRecipients: ['0x2'],
      allowedCoinTypes: ['0x2::sui::SUI'],
      maxAmountMist: '1000000000',
      maxSlippageBps: 100,
      maxGasBudgetMist: '50000000',
      ttlMs: 60_000,
      nonce: 'nonce-12345678',
      nowMs: now,
    });
    const decision = evaluateTribunalFirewall({
      policy,
      proposal: {
        proposalId: 'p1',
        network: 'mainnet', // wrong network!
        sender: '0x9', // wrong sender!
        nonce: 'nonce-12345678',
        gasBudgetMist: '1000000',
        quoteTimestampMs: now + 60_000, // future timestamp!
        declaredSummary: 'swap',
        inputObjectIds: [],
        commands: [],
      },
      simulation: {
        available: true,
        success: true,
        gasUsedMist: 'not-a-number',
        netOutflowMistByCoin: { '0xdead::scam::SCAM': '10' },
        recipientsTouched: [],
        mutatedObjectCount: 0,
      },
      usedNonces: new Set(),
      nowMs: now,
    });
    expect(decision.allowed).toBe(false);
    expect(decision.violations.length).toBeGreaterThanOrEqual(4);
  });

  it('rejects empty agent chains and flags selfSigned when no expected pubkey is pinned', async () => {
    const empty = await verifyAgentChain([]);
    expect(empty.allValid).toBe(false);

    const kp = generateMlDsa65Keypair();
    const chain = await signAgentChain(
      [
        {
          id: 's1',
          stepIndex: 0,
          from: 'glacier',
          to: 'sentinel',
          kind: 'check',
          headline: 'Start',
          summarySimple: 'Begin check',
          toolName: 'inspect',
          status: 'ok',
        },
      ],
      kp,
    );
    const verified = await verifyAgentChain(chain.links);
    expect(verified.allValid).toBe(true);
    expect(verified.selfSigned).toBe(true);

    const tampered = [{ ...chain.links[0]!, status: 'vetoed' }];
    const caught = await verifyAgentChain(tampered, kp.publicKeyB64);
    expect(caught.allValid).toBe(false);
  });

  it('routes /firewall cleanly in SPA history router', () => {
    expect(buildRouteUrl({ district: 'shield', shieldTab: 'firewall' })).toBe('/firewall');
    expect(parseRouteFromLocation('/firewall', '')).toMatchObject({
      district: 'shield',
      shieldTab: 'firewall',
    });
  });
});
