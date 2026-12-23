/**
 * Deterministic Quantum Exposure Scoring Engine (`exposure.ts`).
 * Accurately distinguishes:
 *  - On-chain public-key exposure (addresses that have already signed outbound transactions)
 *  - Classical-only vs Hybrid (`Ed25519 + ML-DSA-65`) account posture
 *  - Harvest-now, decrypt-later archive exposure (classical vs `ML-KEM-768` capsules)
 *  - Never fear-mongers: maps straight to Sui Protocol Upgrade 145 migration steps!
 */

export interface QuantumExposureInput {
  readonly address: string;
  readonly outboundTxCount: number;
  readonly suiBalance: number;
  readonly activeCapsCount?: number;
  readonly currentPosture: 'classical' | 'hybrid_mldsa65' | 'cold_slhdsa';
  readonly classicalEncryptedBlobs?: number;
  readonly dataSource: 'LIVE_MAINNET' | 'LIVE_TESTNET' | 'LOCAL_SANDBOX';
}

export interface QuantumExposureFactor {
  readonly id: string;
  readonly label: string;
  readonly severity: 'safe' | 'warn' | 'critical';
  readonly points: number;
  readonly simpleNote: string;
  readonly technicalNote: string;
}

export interface QuantumExposureReport {
  readonly address: string;
  readonly score: number; // 0 = shielded, 100 = high exposure
  readonly priority: 'SHIELDED' | 'RECOMMENDED' | 'IMMEDIATE';
  readonly pubKeyRevealed: boolean;
  readonly headlineSimple: string;
  readonly headlinePro: string;
  readonly factors: readonly QuantumExposureFactor[];
  readonly migrationSteps: readonly string[];
  readonly dataSource: QuantumExposureInput['dataSource'];
}

export function scoreQuantumExposure(input: QuantumExposureInput): QuantumExposureReport {
  const pubKeyRevealed = input.outboundTxCount > 0;
  const factors: QuantumExposureFactor[] = [];
  let score = 0;

  if (input.currentPosture === 'cold_slhdsa') {
    factors.push({
      id: 'posture-slh',
      label: 'SLH-DSA Cold Vault Posture',
      severity: 'safe',
      points: 0,
      simpleNote: 'Protected with conservative hash-based signatures (FIPS 205).',
      technicalNote: 'SLH-DSA-SHA2-128f target vault policy active (no lattice assumption).',
    });
  } else if (input.currentPosture === 'hybrid_mldsa65') {
    score += 8;
    factors.push({
      id: 'posture-hybrid',
      label: 'Hybrid Ed25519 + ML-DSA-65 Posture',
      severity: 'safe',
      points: 8,
      simpleNote: 'Dual protection active — attacker must break BOTH classical and post-quantum math.',
      technicalNote: 'Sui Protocol Upgrade 145 hybrid auth posture simulated/declared.',
    });
  } else {
    const pts = pubKeyRevealed ? 42 : 18;
    score += pts;
    factors.push({
      id: 'posture-classical',
      label: pubKeyRevealed ? 'Classical Key Revealed On-Chain' : 'Unexposed Classical Key',
      severity: pubKeyRevealed ? 'critical' : 'warn',
      points: pts,
      simpleNote: pubKeyRevealed
        ? `This wallet signed ${input.outboundTxCount} outbound tx(s), revealing its classical public key on-chain.`
        : 'Receive-only so far — public key stays hidden behind its address hash until your first send.',
      technicalNote: pubKeyRevealed
        ? `outbound_txs=${input.outboundTxCount}; Ed25519/ECDSA pubkey exposed to future Shor-class adversary.`
        : 'outbound_txs=0; only BLAKE2b address digest is public.',
    });
  }

  if (input.suiBalance >= 100 && input.currentPosture === 'classical') {
    const pts = input.suiBalance >= 1000 ? 24 : 14;
    score += pts;
    factors.push({
      id: 'value-at-risk',
      label: 'Classical Balance Concentration',
      severity: input.suiBalance >= 1000 ? 'critical' : 'warn',
      points: pts,
      simpleNote: `~${input.suiBalance.toFixed(1)} SUI sits under a single classical signature key.`,
      technicalNote: `liquid_sui=${input.suiBalance.toFixed(4)} without ML-DSA-65 / SLH-DSA threshold policy.`,
    });
  }

  if ((input.activeCapsCount ?? 0) > 0 && input.currentPosture === 'classical') {
    const pts = Math.min(20, (input.activeCapsCount ?? 0) * 10);
    score += pts;
    factors.push({
      id: 'admin-caps',
      label: 'Privileged Move Capabilities Detected',
      severity: 'critical',
      points: pts,
      simpleNote: `${input.activeCapsCount} admin/upgrade key(s) held in a classical-only wallet.`,
      technicalNote: `priv_caps=${input.activeCapsCount}; rotate to hybrid multisig immediately.`,
    });
  }

  if ((input.classicalEncryptedBlobs ?? 0) > 0) {
    const pts = Math.min(18, (input.classicalEncryptedBlobs ?? 0) * 6);
    score += pts;
    factors.push({
      id: 'hndl-storage',
      label: 'Harvest-Now-Decrypt-Later Storage Risk',
      severity: 'warn',
      points: pts,
      simpleNote: `${input.classicalEncryptedBlobs} private archive(s) should be re-sealed with ML-KEM-768.`,
      technicalNote: 'Upgrade long-lived Walrus capsules to LOFI_PQCAP (ML-KEM-768 + HKDF-SHA256 + AES-256-GCM).',
    });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const priority: QuantumExposureReport['priority'] =
    score >= 55 ? 'IMMEDIATE' : score >= 20 ? 'RECOMMENDED' : 'SHIELDED';

  const migrationSteps =
    priority === 'SHIELDED'
      ? [
          'Maintain ML-KEM-768 sealing for all private Walrus archives.',
          'Keep daily spend cap active inside `aegis_vault::policy_vault`.',
          'Prepare SLH-DSA-SHA2-128s cold-vault upgrade once H1 2027 Move verifier ships.',
        ]
      : [
          'Keep your existing mnemonic — Sui Upgrade 145 derives ML-DSA-65 keys without changing your address.',
          'Rotate authorization to Hybrid `Ed25519 + ML-DSA-65` multisig in wallet developer/PQ settings.',
          'Re-seal sensitive Walrus documents using `.lofi.pqcap` (`ML-KEM-768 + AES-256-GCM`).',
          'Register your declared posture & daily cap on-chain in `aegis_vault`.',
        ];

  return {
    address: input.address,
    score,
    priority,
    pubKeyRevealed,
    headlineSimple:
      priority === 'IMMEDIATE'
        ? 'Your classical public key is visible on-chain — plan a zero-address-change rotation to Hybrid ML-DSA-65.'
        : priority === 'RECOMMENDED'
          ? 'Moderate future exposure. Re-seal long-term archives with ML-KEM-768 and test Hybrid rotation.'
          : 'Shielded posture active — protected against harvest-now-decrypt-later & classical key compromise.',
    headlinePro: `score=${score}/100 priority=${priority} pubkey_revealed=${pubKeyRevealed} posture=${input.currentPosture} source=${input.dataSource}`,
    factors,
    migrationSteps,
    dataSource: input.dataSource,
  };
}
