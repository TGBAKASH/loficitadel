import { ed25519 } from '@noble/curves/ed25519.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128f } from '@noble/post-quantum/slh-dsa.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { utf8ToBytes } from './utils.js';

/**
 * Live In-Browser / Node CPU Micro-Benchmark comparing real NIST PQC primitives
 * side-by-side against classical `Ed25519`. Zero fake numbers!
 */

export interface PqcBenchRow {
  readonly algorithm: string;
  readonly fips: string;
  readonly kind: 'signature' | 'kem';
  readonly publicKeyBytes: number;
  readonly signatureOrCtBytes: number;
  readonly keygenMs: number;
  readonly signOrEncapMs: number;
  readonly verifyOrDecapMs: number;
  readonly verified: boolean;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function runLivePqcBenchmark(includeSlhDsa = true): PqcBenchRow[] {
  const msg = utf8ToBytes('LOFI CITADEL AEGIS-Q Sui Upgrade 145 Benchmark Envelope');
  const rows: PqcBenchRow[] = [];

  // 1. Classical Ed25519
  {
    const t0 = nowMs();
    const kp = ed25519.keygen();
    const t1 = nowMs();
    const sig = ed25519.sign(msg, kp.secretKey);
    const t2 = nowMs();
    const ok = ed25519.verify(sig, msg, kp.publicKey);
    const t3 = nowMs();
    rows.push({
      algorithm: 'Ed25519',
      fips: 'RFC-8032',
      kind: 'signature',
      publicKeyBytes: kp.publicKey.byteLength,
      signatureOrCtBytes: sig.byteLength,
      keygenMs: Number((t1 - t0).toFixed(2)),
      signOrEncapMs: Number((t2 - t1).toFixed(2)),
      verifyOrDecapMs: Number((t3 - t2).toFixed(2)),
      verified: ok,
    });
  }

  // 2. ML-DSA-65 (FIPS 204 — Sui Native PQ Auth)
  {
    const t0 = nowMs();
    const kp = ml_dsa65.keygen();
    const t1 = nowMs();
    const sig = ml_dsa65.sign(msg, kp.secretKey);
    const t2 = nowMs();
    const ok = ml_dsa65.verify(sig, msg, kp.publicKey);
    const t3 = nowMs();
    rows.push({
      algorithm: 'ML-DSA-65',
      fips: 'FIPS-204',
      kind: 'signature',
      publicKeyBytes: kp.publicKey.byteLength,
      signatureOrCtBytes: sig.byteLength,
      keygenMs: Number((t1 - t0).toFixed(2)),
      signOrEncapMs: Number((t2 - t1).toFixed(2)),
      verifyOrDecapMs: Number((t3 - t2).toFixed(2)),
      verified: ok,
    });
  }

  // 3. ML-KEM-768 (FIPS 203 — Hybrid Capsule Key Exchange)
  {
    const t0 = nowMs();
    const kp = ml_kem768.keygen();
    const t1 = nowMs();
    const { cipherText, sharedSecret: s1 } = ml_kem768.encapsulate(kp.publicKey);
    const t2 = nowMs();
    const s2 = ml_kem768.decapsulate(cipherText, kp.secretKey);
    const t3 = nowMs();
    const ok = s1.byteLength === s2.byteLength && s1.every((b, i) => b === s2[i]);
    rows.push({
      algorithm: 'ML-KEM-768',
      fips: 'FIPS-203',
      kind: 'kem',
      publicKeyBytes: kp.publicKey.byteLength,
      signatureOrCtBytes: cipherText.byteLength,
      keygenMs: Number((t1 - t0).toFixed(2)),
      signOrEncapMs: Number((t2 - t1).toFixed(2)),
      verifyOrDecapMs: Number((t3 - t2).toFixed(2)),
      verified: ok,
    });
  }

  // 4. SLH-DSA-SHA2-128f (FIPS 205 — Conservative Hash-Based Cold Vault)
  if (includeSlhDsa) {
    const t0 = nowMs();
    const kp = slh_dsa_sha2_128f.keygen();
    const t1 = nowMs();
    const sig = slh_dsa_sha2_128f.sign(msg, kp.secretKey);
    const t2 = nowMs();
    const ok = slh_dsa_sha2_128f.verify(sig, msg, kp.publicKey);
    const t3 = nowMs();
    rows.push({
      algorithm: 'SLH-DSA-128f',
      fips: 'FIPS-205',
      kind: 'signature',
      publicKeyBytes: kp.publicKey.byteLength,
      signatureOrCtBytes: sig.byteLength,
      keygenMs: Number((t1 - t0).toFixed(2)),
      signOrEncapMs: Number((t2 - t1).toFixed(2)),
      verifyOrDecapMs: Number((t3 - t2).toFixed(2)),
      verified: ok,
    });
  }

  return rows;
}
