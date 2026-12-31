import { describe, expect, it } from 'vitest';
import {
  evaluateDeepSecurityChecks,
  type HoneypotRoundTripResult,
} from '@lofi-citadel/sui-engine';
import {
  buildSimulatedAttackDryRun,
  DEFAULT_FIREWALL_POLICY,
  evaluateTxFirewallPolicy,
} from '../../apps/web/src/lib/txFirewall';
import {
  buildSignedSecurityPassport,
  tamperSecurityPassport,
  verifySecurityPassport,
} from '../../apps/web/src/lib/securityPassport';

const CLEAN_HONEYPOT: HoneypotRoundTripResult = {
  tested: true,
  sellable: true,
  verdict: 'TRADEABLE',
  suiIn: 10,
  tokensBought: 1180,
  suiBack: 9.88,
  retentionPct: 98.8,
  buyVenue: 'Meta-Split (Cetus v3)',
  sellVenue: 'Aftermath SOR',
  crossDeltaPct: 0.12,
  note: '10 SUI -> 1180 LOFI -> 9.88 SUI',
};

describe('AEGIS Core Security v2 — Deep Coin Engine', () => {
  it('awards A+ (100/100) for clean immutable coin with healthy round-trip liquidity', () => {
    const res = evaluateDeepSecurityChecks({
      coinType: '0xabc::lofi::LOFI',
      metadata: {
        name: 'LOFI',
        symbol: 'LOFI',
        decimals: 9,
        description: 'Official clean coin',
        iconUrl: '',
        supplyRaw: '1000000000000000000',
        supplyFormatted: 1_000_000_000,
      },
      packageVersion: 1,
      deployAgeDays: 420,
      moduleNames: ['lofi'],
      structNames: ['lofi::LOFI'],
      dangerousFunctions: [],
      packageEntryTraps: [],
      otwValid: true,
      capQueryOk: true,
      capOwnership: [{ capType: 'TreasuryCap', objectId: '0x111122223333', ownerKind: 'Immutable' }],
      honeypot: CLEAN_HONEYPOT,
    });
    expect(res.score).toBe(100);
    expect(res.grade).toBe('A+');
    expect(res.riskVerdict).toBe('SAFE');
  });

  it('catches shared TreasuryCap, DenyCapV2, public(package) entry trap, homoglyph lure, and honeypot', () => {
    const res = evaluateDeepSecurityChecks({
      coinType: '0xbad::scam::SCAM',
      metadata: {
        name: 'L\u041eFI Free Airdrop',
        symbol: 'L\u041eFI',
        decimals: 9,
        description: 'Claim now airdrop voucher',
        iconUrl: '',
        supplyRaw: '999999999',
        supplyFormatted: 1,
      },
      packageVersion: 3,
      deployAgeDays: 0.2,
      moduleNames: ['scam'],
      structNames: ['scam::SCAM', 'scam::UpgradeCap'],
      dangerousFunctions: ['scam::mint', 'scam::drain'],
      packageEntryTraps: ['scam::internal_drain'],
      otwValid: false,
      capQueryOk: true,
      capOwnership: [
        { capType: 'TreasuryCap', objectId: '0x1', ownerKind: 'Shared' },
        { capType: 'DenyCapV2', objectId: '0x2', ownerKind: 'AddressOwner', ownerAddress: '0xdev' },
      ],
      honeypot: {
        tested: true,
        sellable: false,
        verdict: 'HONEYPOT_RISK',
        suiIn: 10,
        tokensBought: 5000,
        suiBack: 0.4,
        retentionPct: 4,
        buyVenue: 'Cetus',
        sellVenue: 'NO SELL ROUTE',
        crossDeltaPct: 0,
        note: 'Cannot sell back',
      },
    });
    expect(res.score).toBeLessThan(20);
    expect(res.grade).toBe('F');
    expect(res.riskVerdict).toBe('CRITICAL');
    expect(res.checks.find((c) => c.id === 'pkg-entry-trap')?.status).toBe('fail');
    expect(res.checks.find((c) => c.id === 'metadata-phish')?.status).toBe('fail');
    expect(res.checks.find((c) => c.id === 'honeypot-roundtrip')?.status).toBe('fail');
    expect(res.checks.find((c) => c.id === 'deploy-age')?.status).toBe('fail');
  });

  it('never falsely passes TreasuryCap when GraphQL cap lookup failed', () => {
    const res = evaluateDeepSecurityChecks({
      coinType: '0xabc::tok::TOK',
      metadata: null,
      packageVersion: 1,
      moduleNames: ['tok'],
      structNames: [],
      dangerousFunctions: [],
      packageEntryTraps: [],
      otwValid: null,
      capQueryOk: false,
      capOwnership: [],
      honeypot: CLEAN_HONEYPOT,
    });
    expect(res.checks.find((c) => c.id === 'treasury-cap')?.status).toBe('warn');
    expect(res.checks.find((c) => c.id === 'deny-cap')?.status).toBe('warn');
  });
});

describe('AEGIS Core Security v2 — PTB Firewall Policy Engine', () => {
  it('returns ALLOW for clean small SUI transfer to matching recipient', () => {
    const sender = `0x${'1'.repeat(64)}`;
    const recipient = `0x${'2'.repeat(64)}`;
    const res = evaluateTxFirewallPolicy({
      senderAddress: sender,
      expectedRecipient: recipient,
      actualRecipient: recipient,
      policy: DEFAULT_FIREWALL_POLICY,
      dryRun: {
        ok: true,
        network: 'testnet',
        txBytesB64: 'AAAABBBBCCCCDDDD',
        gasComputationMist: '1000000',
        gasStorageMist: '500000',
        netGasMist: '1500000',
        balanceChanges: [{ owner: sender, coinType: '0x2::sui::SUI', amount: '-10000000' }],
      },
    });
    expect(res.action).toBe('ALLOW');
    expect(res.riskScore).toBe(0);
    expect(res.plainEnglish.some((l) => l.includes('You send 0.01 SUI'))).toBe(true);
  });

  it('catches BigInt >2^53 outflow, ignores spoofed 0xevil::sui::SUI, and denies bidi/isolate spoofing', () => {
    const sender = `0x${'1'.repeat(64)}`;
    const recipient = `0x${'2'.repeat(64)}`;

    // 1. Huge outflow > 2^53 MIST must trigger DENY via BigInt cap check
    const big = evaluateTxFirewallPolicy({
      senderAddress: sender,
      expectedRecipient: recipient,
      actualRecipient: recipient,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'AAAABBBBCCCCDDDD',
        gasComputationMist: '1000000',
        gasStorageMist: '0',
        netGasMist: '1000000',
        balanceChanges: [{ owner: sender, coinType: '0x2::sui::SUI', amount: '-100000000000000000' }],
      },
    });
    // Wave 1 (P0-1): large SUI outflows (> 3x cap) require explicit confirmation (WARN), not un-overridable DENY.
    expect(big.action).toBe('WARN');
    expect(big.triggeredRules.some((r) => r.id === 'outflow-limit' && r.severity === 'warn')).toBe(true);

    // 2. Spoofed 0xevil::sui::SUI must NOT count as native SUI delta
    const spoof = evaluateTxFirewallPolicy({
      senderAddress: sender,
      expectedRecipient: recipient,
      actualRecipient: recipient,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'AAAABBBBCCCCDDDD',
        gasComputationMist: '1000000',
        gasStorageMist: '0',
        netGasMist: '1000000',
        balanceChanges: [{ owner: sender, coinType: '0xdead::sui::SUI', amount: '-100000000000' }],
      },
    });
    expect(spoof.netSuiDelta).toBe(0);

    // 3. Unicode bidi/isolate characters in coinType must trigger DENY
    const bidi = evaluateTxFirewallPolicy({
      senderAddress: sender,
      expectedRecipient: recipient,
      actualRecipient: recipient,
      dryRun: {
        ok: true,
        network: 'mainnet',
        txBytesB64: 'AAAABBBBCCCCDDDD',
        gasComputationMist: '1000000',
        gasStorageMist: '0',
        netGasMist: '1000000',
        balanceChanges: [{ owner: sender, coinType: '0xabc::fake::\u2066SUI\u2069\u202E', amount: '100' }],
      },
    });
    expect(bidi.action).toBe('DENY');
    expect(bidi.triggeredRules.some((r) => r.id === 'homoglyph-coin')).toBe(true);
  });

  it('returns DENY for simulated vanity-clipper + large outflow + homoglyph + DenyCap attack', () => {
    const sender = `0x${'1'.repeat(64)}`;
    const expected = `0xabcd${'3'.repeat(56)}ef01`;
    const sim = buildSimulatedAttackDryRun(sender, expected);
    const res = evaluateTxFirewallPolicy({
      senderAddress: sender,
      expectedRecipient: expected,
      actualRecipient: sim.actualRecipient,
      targetHasDenyCap: true,
      targetPackageVersion: 3,
      mutatedObjectsCount: 16,
      dryRun: sim.dryRun,
    });
    expect(res.action).toBe('DENY');
    expect(res.triggeredRules.some((r) => r.id === 'recipient-mismatch')).toBe(true);
    expect(res.triggeredRules.some((r) => r.id === 'homoglyph-coin')).toBe(true);
    expect(res.triggeredRules.some((r) => r.id === 'outflow-limit')).toBe(true);
  });
});

describe('AEGIS Core Security v2 — ML-DSA-65 Signed Security Passport', () => {
  it('signs, verifies offline, and catches 1-byte tampering', async () => {
    const passport = await buildSignedSecurityPassport({
      live: true,
      network: 'mainnet',
      targetInput: '0xabc::lofi::LOFI',
      packageId: '0xabc',
      coinType: '0xabc::lofi::LOFI',
      score: 100,
      grade: 'A+',
      riskVerdict: 'SAFE',
      metadata: { name: 'LOFI', symbol: 'LOFI', decimals: 9, description: '', iconUrl: '', supplyRaw: '100', supplyFormatted: 100 },
      packageInfo: {
        version: 1,
        moduleCount: 1,
        moduleNames: ['lofi'],
        deployerAddress: '0x1',
        deployTimestamp: '2024-11-22T23:09:55Z',
        deployAgeDays: 400,
        deployTxDigest: 'dig1',
        dangerousFunctions: [],
        packageEntryTraps: [],
        otwValid: true,
      },
      capQueryOk: true,
      isRegulated: false,
      capOwnership: [{ capType: 'TreasuryCap', objectId: '0x9', ownerKind: 'Immutable' }],
      honeypot: CLEAN_HONEYPOT,
      checks: [{ id: 'treasury-cap', category: 'supply', title: 'TreasuryCap', status: 'pass', scoreDelta: 0, evidence: 'Immutable', explanation: 'Locked' }],
      scannedAtMs: Date.now(),
      latencyMs: 120,
    });
    const ok = await verifySecurityPassport(passport);
    expect(ok.valid).toBe(true);
    expect(ok.digestMatch).toBe(true);
    expect(ok.signatureMatch).toBe(true);

    const forged = tamperSecurityPassport(passport);
    const bad = await verifySecurityPassport(forged);
    expect(bad.valid).toBe(false);
    expect(bad.digestMatch).toBe(false);
  });
});
