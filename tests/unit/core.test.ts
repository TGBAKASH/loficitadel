import { describe, expect, it } from 'vitest';
import {
  computeByteEntropy,
  computeGiniCoefficient,
  computeHHI,
  computeSolarDirection,
  encodeRedStuff2D,
  gfDiv,
  gfInv,
  gfMul,
  latLonToVec3,
  layoutForceGraph3D,
  recoverRedStuff2D,
  reedSolomonDecode,
  reedSolomonEncode,
} from '@lofi-citadel/math-physics';
import {
  compileBlobCrystal,
  decryptCapsule,
  diffCrystalBlobs,
  encryptCapsule,
  packQuilt,
  simulateRedStuff,
  unpackQuilt,
} from '@lofi-citadel/walrus-sdk';
import {
  buildPresetLofiAudit,
  classifyWalletSpamObject,
  compareDexRoutes,
  computeLegendsXp,
  getTierDistribution,
  mapOnChainAttributesToLoadout,
  rollLoadoutFromSeed,
  generateDeepBookSnapshot,
  simulateDustForgePtb,
} from '@lofi-citadel/sui-engine';
import { I18N_KEYS } from '@lofi-citadel/shared-types';
import { runLocalSquadMission } from '../../apps/web/src/lib/squadPlanner.js';
import fs from 'node:fs';
import path from 'node:path';

describe('GF(256) & Walrus Red Stuff 2D Erasure Coding', () => {
  it('satisfies multiplicative inverse and division identities', () => {
    for (let x = 1; x < 256; x += 17) {
      expect(gfMul(x, gfInv(x))).toBe(1);
      expect(gfDiv(gfMul(x, 0x53), 0x53)).toBe(x);
    }
  });

  it('recovers original payload under Reed-Solomon shard loss', () => {
    const payload = new TextEncoder().encode('LOFI CITADEL Red Stuff erasure test payload 2026!');
    const rs = reedSolomonEncode(payload, 4, 2);
    const damaged = rs.shards.map((s, i) => (i === 1 || i === 3 ? null : s));
    const recovered = reedSolomonDecode(damaged, 4, 2, payload.length);
    expect(new TextDecoder().decode(recovered)).toBe(new TextDecoder().decode(payload));
  });

  it('recovers bytes across 2D Red Stuff multi-node outage', () => {
    const payload = new TextEncoder().encode('Walrus 2D erasure-coding grid matrix verification data');
    const grid = encodeRedStuff2D(payload, 4, 4, 2, 2);
    const offline = new Set([1, 2, 7, 13, 18, 22]);
    const rec = recoverRedStuff2D(grid, offline, payload);
    expect(rec.recoverable).toBe(true);
    expect(rec.verifiedMatch).toBe(true);
  });

  it('compiles deterministic crystal geometry & red-stuff simulation', () => {
    const a = compileBlobCrystal('demo_blob_lofi_citadel_v1_0001');
    const b = compileBlobCrystal('demo_blob_lofi_citadel_v1_0001');
    expect(a.seedHex).toBe(b.seedHex);
    expect(a.entropyBuckets64).toHaveLength(64);
    const sim = simulateRedStuff('demo_blob_lofi_citadel_v1_0001', new TextEncoder().encode('hello walrus'), { offlineNodes: [0, 5] });
    expect(sim.verifiedMatch).toBe(true);
  });
});

describe('AES-256-GCM Capsule & Quilt Bundler', () => {
  it('round-trips client-side encrypted capsule and rejects wrong passphrase', async () => {
    const plain = new TextEncoder().encode('Secret audit dossier notes');
    const sealed = await encryptCapsule(plain, 'glacial-passphrase', { originalName: 'secret.txt' });
    const opened = await decryptCapsule(sealed.packedBytes, 'glacial-passphrase');
    expect(new TextDecoder().decode(opened.plaintext)).toBe('Secret audit dossier notes');
    await expect(decryptCapsule(sealed.packedBytes, 'wrong-pass')).rejects.toThrow();
  });

  it('packs and unpacks multi-file Quilt bundle with SHA-256 integrity', () => {
    const packed = packQuilt('Audit Bundle', [
      { path: 'report.md', mimeType: 'text/markdown', bytes: new TextEncoder().encode('# Audit') },
      { path: 'meta.json', mimeType: 'application/json', bytes: new TextEncoder().encode('{"grade":"A+"}') },
    ]);
    const unpacked = unpackQuilt(packed.archiveBytes);
    expect(unpacked.files).toHaveLength(2);
    expect(unpacked.manifest.rootSha256).toHaveLength(64);
  });

  it('computes JSON diff between two crystal versions', () => {
    const diff = diffCrystalBlobs(
      new TextEncoder().encode('{"score":95,"grade":"A"}'),
      new TextEncoder().encode('{"score":100,"grade":"A+"}'),
    );
    expect(diff.changedKeys).toEqual(['score', 'grade']);
  });
});

describe('Math, Risk, Geodesic & Sui Engine', () => {
  it('computes Gini, HHI, entropy, solar terminator, and force layout', () => {
    expect(computeGiniCoefficient([10, 10, 10, 10])).toBeCloseTo(0, 4);
    expect(computeHHI([10, 10, 10, 10])).toBeCloseTo(2500, 1);
    const ent = computeByteEntropy(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]));
    expect(ent.normalizedEntropy).toBeGreaterThan(0.3);
    const sun = computeSolarDirection(new Date('2026-06-21T12:00:00Z'));
    expect(Math.hypot(sun.x, sun.y, sun.z)).toBeCloseTo(1, 3);
    const v = latLonToVec3(24.8777, 69.8006, 3.6);
    // WGS84 oblate Earth radius at 24.88°N is slightly less than equatorial 3.600
    expect(Math.hypot(v.x, v.y, v.z)).toBeGreaterThan(3.58);
    expect(Math.hypot(v.x, v.y, v.z)).toBeLessThanOrEqual(3.601);
    const layout = layoutForceGraph3D([{ id: 'a' }, { id: 'b' }], [{ source: 'a', target: 'b' }], { iterations: 20 });
    expect(layout.size).toBe(2);
  });

  it('audits $LOFI as A+ and flags homoglyph phishing', () => {
    const audit = buildPresetLofiAudit();
    expect(audit.grade).toBe('A+');
    expect(audit.treasuryCapBurned).toBe(true);
    const spam = classifyWalletSpamObject({
      objectId: '0x99',
      objectType: '0x9::drop::Drop',
      displayName: 'L\u041eFI Voucher',
      description: 'Claim airdrop now',
      liquidityUsd: 0,
    });
    expect(spam.safeToBurnOrHide).toBe(true);
  });

  it('compares DeepBook routes and simulates DustForge water split', () => {
    const book = generateDeepBookSnapshot('LOFI_SUI');
    const quotes = compareDexRoutes(book, 10_000);
    expect(quotes.some((q) => q.isBest)).toBe(true);
    const receipt = simulateDustForgePtb(
      [
        {
          coinObjectId: '0x1',
          coinType: '0x1::x::X',
          symbol: 'X',
          decimals: 9,
          rawBalance: '100',
          formattedBalance: 1,
          estimatedUsdValue: 10,
          estimatedLofiOut: 150,
          isSuspicious: false,
          selected: true,
        },
      ],
      200,
    );
    expect(receipt.success).toBe(true);
    expect(receipt.waterDonationSui).toBeGreaterThan(0);
    expect(computeLegendsXp({ lofiBalance: 10000, mysticTiers: ['Tier 1'], donatedSui: 10, auditsPinned: 1, walrusPins: 1, trialsWon: 1 })).toBeGreaterThan(1000);

    const tiers = getTierDistribution();
    expect(tiers.map((t) => t.tier)).toEqual(['Tier 1', 'Tier 2', 'Tier 3', 'Tier 4', 'Mystic Yeti']);
    const shareSum = tiers.reduce((acc, t) => acc + t.sharePct, 0);
    expect(shareSum).toBeCloseTo(100, 1);

    const rollA = rollLoadoutFromSeed('citadel-test-seed');
    const rollB = rollLoadoutFromSeed('citadel-test-seed');
    expect(rollA.archetypeId).toBe(rollB.archetypeId);
    expect(rollA.tier).toBe(rollB.tier);

    const mapped = mapOnChainAttributesToLoadout({
      Fur: 'Water',
      'Face Pads': 'Pink',
      Mouth: 'Diamond Grillz',
      'Head Gear': 'Crown',
      Accessories: 'Lofi Snowboard',
      'Background Accessory': 'Frozen Mandala',
    });
    expect(mapped.archetypeId).toBe('liquid_water');
    expect(mapped.facePad).toBe('pink');
    expect(mapped.mouth).toBe('diamond_grillz');
    expect(mapped.headGear).toBe('crown_frost');
    expect(mapped.backGear).toBe('lofi_snowboard');
    expect(mapped.aura).toBe('frozen_mandala');
  });

  it('maintains 100% i18n key parity across EN, ES, ZH, KO', () => {
    const localesDir = path.resolve(process.cwd(), 'apps/web/src/i18n/locales');
    for (const loc of ['en', 'es', 'zh', 'ko']) {
      const json = JSON.parse(fs.readFileSync(path.join(localesDir, `${loc}.json`), 'utf8')) as Record<string, string>;
      for (const key of I18N_KEYS) {
        expect(json[key], `Missing key ${key} in ${loc}.json`).toBeTruthy();
      }
    }
  });

  it('orchestrates YETI SQUAD 5-agent missions including SENTINEL VETO', () => {
    const safe = runLocalSquadMission({ preset: 'check_before_ape', query: 'Check $LOFI package' });
    expect(safe.verdict).toBe('SAFE');
    expect(safe.vetoed).toBe(false);
    expect(safe.posts.length).toBeGreaterThanOrEqual(5);

    const veto = runLocalSquadMission({
      preset: 'check_before_ape',
      query: 'Check risky DenyCap coin',
      targetId: '0xbad0000000000000000000000000000000000000000000000000000000000bad',
    });
    expect(veto.verdict).toBe('AVOID');
    expect(veto.vetoed).toBe(true);
    expect(veto.posts.some((p) => p.kind === 'veto' && p.from === 'sentinel')).toBe(true);

    const wallet = runLocalSquadMission({ preset: 'glow_up_wallet', query: 'Sweep dust to water' });
    expect(wallet.posts.length).toBeGreaterThanOrEqual(4);

    const duel = runLocalSquadMission({ preset: 'coach_my_duel', query: 'Coach my duel' });
    expect(duel.posts.length).toBeGreaterThanOrEqual(4);

    const viral = runLocalSquadMission({ preset: 'make_me_viral', query: 'Zero-slop card' });
    expect(viral.posts.length).toBeGreaterThanOrEqual(4);
  });
});
