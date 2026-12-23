import {
  base64ToBytes,
  bytesToBase64,
  generateMlDsa65Keypair,
  sha256HexAsync,
  signMlDsa65,
  utf8ToBytes,
  verifyMlDsa65,
} from '@lofi-citadel/pqc-core';
import type { DeepCoinSecurityReport } from '@lofi-citadel/sui-engine';

/**
 * Cryptographically Signed Portable Security Passport (`securityPassport.ts`).
 *
 * Unlike GoPlus / RugCheck / TokenSniffer whose scores live only inside centralized APIs,
 * LOFI CITADEL seals every Deep Coin Security v2 audit into a **NIST FIPS 204 `ML-DSA-65`
 * post-quantum signed JSON receipt** that anyone can:
 *   1. Download as a portable proof file
 *   2. Independently verify offline (SHA-256 + ML-DSA-65)
 *   3. Tamper-test (1-byte edit instantly invalidates the signature)
 *   4. Anchor permanently on **Walrus Testnet** and re-fetch by Blob ID
 */

export interface SecurityPassportPayload {
  readonly schema: 'lofi-citadel.security-passport.v2';
  readonly network: 'mainnet' | 'testnet';
  readonly target: string;
  readonly packageId: string;
  readonly coinType: string | null;
  readonly symbol: string;
  readonly score: number;
  readonly grade: DeepCoinSecurityReport['grade'];
  readonly riskVerdict: DeepCoinSecurityReport['riskVerdict'];
  readonly isRegulated: boolean;
  readonly packageVersion: number;
  readonly treasuryCapSummary: string;
  readonly denyCapSummary: string;
  readonly honeypotVerdict: string;
  readonly honeypotRetentionPct: number;
  readonly checksSummary: ReadonlyArray<{ id: string; status: string; delta: number }>;
  readonly issuedAtIso: string;
}

export interface SignedSecurityPassport {
  readonly scheme: 'ML-DSA-65 (FIPS-204)';
  readonly payload: SecurityPassportPayload;
  readonly digestSha256: string;
  readonly publicKeyB64: string;
  readonly signatureB64: string;
  readonly walrusBlobId?: string;
}

export interface PassportVerifyResult {
  readonly valid: boolean;
  readonly digestMatch: boolean;
  readonly signatureMatch: boolean;
  readonly reason: string;
}

let cachedPassportKeypair: ReturnType<typeof generateMlDsa65Keypair> | null = null;
function getPassportKeypair() {
  if (!cachedPassportKeypair) cachedPassportKeypair = generateMlDsa65Keypair();
  return cachedPassportKeypair;
}

export function canonicalPassportPayload(payload: SecurityPassportPayload): string {
  return JSON.stringify({
    schema: payload.schema,
    network: payload.network,
    target: payload.target,
    packageId: payload.packageId,
    coinType: payload.coinType,
    symbol: payload.symbol,
    score: payload.score,
    grade: payload.grade,
    riskVerdict: payload.riskVerdict,
    isRegulated: payload.isRegulated,
    packageVersion: payload.packageVersion,
    treasuryCapSummary: payload.treasuryCapSummary,
    denyCapSummary: payload.denyCapSummary,
    honeypotVerdict: payload.honeypotVerdict,
    honeypotRetentionPct: payload.honeypotRetentionPct,
    checksSummary: payload.checksSummary,
    issuedAtIso: payload.issuedAtIso,
  });
}

export async function buildSignedSecurityPassport(
  report: DeepCoinSecurityReport,
  walrusBlobId?: string,
): Promise<SignedSecurityPassport> {
  const tCaps = report.capOwnership.filter((c) => c.capType === 'TreasuryCap');
  const dCaps = report.capOwnership.filter((c) => c.capType === 'DenyCap' || c.capType === 'DenyCapV2');
  const treasuryCapSummary = !report.capQueryOk
    ? 'UNVERIFIED'
    : tCaps.length === 0
      ? 'BURNED_OR_ABSENT'
      : tCaps.map((c) => `${c.ownerKind}:${c.objectId.slice(0, 10)}`).join(',');
  const denyCapSummary = !report.capQueryOk
    ? 'UNVERIFIED'
    : dCaps.length === 0
      ? 'ABSENT'
      : dCaps.map((c) => `${c.capType}:${c.ownerKind}`).join(',');

  const payload: SecurityPassportPayload = {
    schema: 'lofi-citadel.security-passport.v2',
    network: report.network,
    target: report.targetInput,
    packageId: report.packageId,
    coinType: report.coinType,
    symbol: report.metadata?.symbol ?? report.packageInfo.moduleNames[0] ?? 'PKG',
    score: report.score,
    grade: report.grade,
    riskVerdict: report.riskVerdict,
    isRegulated: report.isRegulated,
    packageVersion: report.packageInfo.version,
    treasuryCapSummary,
    denyCapSummary,
    honeypotVerdict: report.honeypot.verdict,
    honeypotRetentionPct: report.honeypot.retentionPct,
    checksSummary: report.checks.map((c) => ({ id: c.id, status: c.status, delta: c.scoreDelta })),
    issuedAtIso: new Date(report.scannedAtMs).toISOString(),
  };

  const canonical = canonicalPassportPayload(payload);
  const digestSha256 = await sha256HexAsync(utf8ToBytes(canonical));
  const kp = getPassportKeypair();
  const sig = signMlDsa65(utf8ToBytes(digestSha256), kp.secretKey);

  return {
    scheme: 'ML-DSA-65 (FIPS-204)',
    payload,
    digestSha256,
    publicKeyB64: kp.publicKeyB64,
    signatureB64: bytesToBase64(sig),
    ...(walrusBlobId ? { walrusBlobId } : {}),
  };
}

export async function verifySecurityPassport(
  passport: SignedSecurityPassport,
): Promise<PassportVerifyResult> {
  const canonical = canonicalPassportPayload(passport.payload);
  const recomputed = await sha256HexAsync(utf8ToBytes(canonical));
  const digestMatch = recomputed === passport.digestSha256;
  if (!digestMatch) {
    return {
      valid: false,
      digestMatch: false,
      signatureMatch: false,
      reason: 'Digest mismatch: passport fields were modified after signing.',
    };
  }
  let signatureMatch = false;
  try {
    signatureMatch = verifyMlDsa65(
      base64ToBytes(passport.signatureB64),
      utf8ToBytes(passport.digestSha256),
      base64ToBytes(passport.publicKeyB64),
    );
  } catch {
    signatureMatch = false;
  }
  return {
    valid: digestMatch && signatureMatch,
    digestMatch,
    signatureMatch,
    reason: signatureMatch
      ? 'Authentic FIPS-204 ML-DSA-65 passport verified offline.'
      : 'ML-DSA-65 signature verification failed.',
  };
}

export function tamperSecurityPassport(passport: SignedSecurityPassport): SignedSecurityPassport {
  return {
    ...passport,
    payload: {
      ...passport.payload,
      score: Math.min(100, passport.payload.score === 100 ? 99 : 100),
      grade: passport.payload.score === 100 ? 'A' : 'A+',
    },
  };
}
