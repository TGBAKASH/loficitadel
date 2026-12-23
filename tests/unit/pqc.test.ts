import { describe, expect, it } from 'vitest';
import {
  buildSealPolicyPreview,
  generateEd25519Keypair,
  generateMlDsa65Keypair,
  generateMlKem768Keypair,
  generateSlhDsa128fKeypair,
  openPqCapsule,
  renderSealMovePolicySnippet,
  runLivePqcBenchmark,
  scoreQuantumExposure,
  sealPqCapsule,
  signAgentChain,
  signHybridDual,
  signMlDsa65,
  signSlhDsa128f,
  utf8ToBytes,
  validateNautilusAttestationSchema,
  verifyAgentChain,
  verifyHybridDual,
  verifyMlDsa65,
  verifySlhDsa128f,
} from '@lofi-citadel/pqc-core';

describe('AEGIS-Q Real Post-Quantum Cryptography (NIST FIPS 203/204/205)', () => {
  it('round-trips ML-KEM-768 + AES-256-GCM PQ Capsule and rejects 1-bit tamper', async () => {
    const kp = generateMlKem768Keypair();
    const secret = utf8ToBytes('Long-lived clean-water audit proof for Walrus archive');
    const env = await sealPqCapsule(secret, kp.publicKey, { originalName: 'audit.txt' });
    expect(env.header.kemAlgorithm).toBe('ML-KEM-768');

    const opened = await openPqCapsule(env.packedBytes, kp.secretKey);
    expect(new TextDecoder().decode(opened.plaintext)).toBe(new TextDecoder().decode(secret));

    // Flip last byte of ciphertext -> integrity check MUST reject
    const tampered = new Uint8Array(env.packedBytes);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0x01;
    await expect(openPqCapsule(tampered, kp.secretKey)).rejects.toThrow();

    // Wrong secret key MUST fail decryption
    const other = generateMlKem768Keypair();
    await expect(openPqCapsule(env.packedBytes, other.secretKey)).rejects.toThrow();
  });

  it('signs and verifies real ML-DSA-65, SLH-DSA-SHA2-128f, and Hybrid Ed25519+ML-DSA-65', async () => {
    const msg = utf8ToBytes('Sui Protocol Upgrade 145 hybrid auth test message');

    const ml = generateMlDsa65Keypair();
    const mlSig = signMlDsa65(msg, ml.secretKey);
    expect(verifyMlDsa65(mlSig, msg, ml.publicKey)).toBe(true);
    expect(verifyMlDsa65(mlSig, utf8ToBytes('tampered'), ml.publicKey)).toBe(false);

    const slh = generateSlhDsa128fKeypair();
    const slhSig = signSlhDsa128f(msg, slh.secretKey);
    expect(verifySlhDsa128f(slhSig, msg, slh.publicKey)).toBe(true);
    expect(verifySlhDsa128f(slhSig, utf8ToBytes('tampered'), slh.publicKey)).toBe(false);

    const ed = generateEd25519Keypair();
    const dual = await signHybridDual(msg, ed.secretKey, ed.publicKey, ml.secretKey, ml.publicKey);
    const ok = await verifyHybridDual(msg, dual);
    expect(ok.valid).toBe(true);
    expect(ok.ed25519Valid).toBe(true);
    expect(ok.mlDsa65Valid).toBe(true);

    const bad = await verifyHybridDual(utf8ToBytes('forged'), dual);
    expect(bad.valid).toBe(false);
  });

  it('chains YETI SQUAD agent entries with ML-DSA-65 and pinpoints exact tampered step', async () => {
    const entries = [
      { id: 'p1', stepIndex: 0, from: 'glacier', to: 'all', kind: 'dispatch', headline: 'Start', summarySimple: 'Dispatch', toolName: 'dispatch' },
      { id: 'p2', stepIndex: 1, from: 'sentinel', to: 'router', kind: 'veto', headline: 'VETO', summarySimple: 'DenyCap found', toolName: 'audit' },
      { id: 'p3', stepIndex: 2, from: 'archivist', to: 'user', kind: 'proof', headline: 'Sealed', summarySimple: 'Done', toolName: 'seal' },
    ];
    const chain = await signAgentChain(entries);
    const good = await verifyAgentChain(chain.links);
    expect(good.allValid).toBe(true);
    expect(good.brokenIndex).toBeNull();

    const forged = chain.links.map((l, i) => (i === 1 ? { ...l, headline: 'SAFE [FORGED]' } : l));
    const caught = await verifyAgentChain(forged);
    expect(caught.allValid).toBe(false);
    expect(caught.brokenIndex).toBe(1);

    // Key-substitution attack: attacker re-signs tail of chain with their own valid ML-DSA-65 keypair
    const attackerKp = generateMlDsa65Keypair();
    const attackerTail = await signAgentChain([entries[1]!], attackerKp);
    const substituted = [chain.links[0]!, { ...attackerTail.links[0]!, prevHashHex: chain.links[0]!.postHashHex }];
    const subResult = await verifyAgentChain(substituted);
    expect(subResult.allValid).toBe(false);
    expect(subResult.brokenIndex).toBe(1);
    expect(subResult.reason).toContain('key substitution');
  });

  it('binds PQ Capsule header metadata via AES-GCM AAD and rejects oversized headers', async () => {
    const kp = generateMlKem768Keypair();
    const env = await sealPqCapsule(utf8ToBytes('Secret Walrus dossier'), kp.publicKey, { originalName: 'real.txt' });

    // Rewrite header originalName while keeping ciphertextSha256 intact -> AAD MUST fail decryption
    const magicLen = 8;
    const oldHeaderLen = new DataView(env.packedBytes.buffer, env.packedBytes.byteOffset + magicLen, 4).getUint32(0, true);
    const headerStart = magicLen + 4;
    const hdr = JSON.parse(new TextDecoder().decode(env.packedBytes.subarray(headerStart, headerStart + oldHeaderLen)));
    hdr.originalName = 'spoofed.exe';
    const newHeaderBytes = new TextEncoder().encode(JSON.stringify(hdr));
    const rebuilt = new Uint8Array(magicLen + 4 + newHeaderBytes.byteLength + (env.packedBytes.byteLength - headerStart - oldHeaderLen));
    rebuilt.set(env.packedBytes.subarray(0, magicLen), 0);
    new DataView(rebuilt.buffer).setUint32(magicLen, newHeaderBytes.byteLength, true);
    rebuilt.set(newHeaderBytes, headerStart);
    rebuilt.set(env.packedBytes.subarray(headerStart + oldHeaderLen), headerStart + newHeaderBytes.byteLength);
    await expect(openPqCapsule(rebuilt, kp.secretKey)).rejects.toThrow();

    // Oversized header length (> 16,384 bytes) MUST be rejected before parsing
    const evilLen = new Uint8Array(env.packedBytes);
    new DataView(evilLen.buffer).setUint32(magicLen, 20_000, true);
    await expect(openPqCapsule(evilLen, kp.secretKey)).rejects.toThrow(/header length/i);
  });

  it('scores quantum exposure accurately and runs live CPU benchmark + Seal/Nautilus schema checks', () => {
    const exposed = scoreQuantumExposure({
      address: '0xabc',
      outboundTxCount: 18,
      suiBalance: 1500,
      activeCapsCount: 1,
      currentPosture: 'classical',
      classicalEncryptedBlobs: 2,
      dataSource: 'LIVE_TESTNET',
    });
    expect(exposed.priority).toBe('IMMEDIATE');
    expect(exposed.pubKeyRevealed).toBe(true);

    const shielded = scoreQuantumExposure({
      address: '0xabc',
      outboundTxCount: 18,
      suiBalance: 1500,
      currentPosture: 'cold_slhdsa',
      dataSource: 'LIVE_TESTNET',
    });
    expect(shielded.priority).toBe('SHIELDED');

    const bench = runLivePqcBenchmark(false);
    expect(bench.every((r) => r.verified)).toBe(true);
    expect(bench.find((r) => r.algorithm === 'ML-DSA-65')?.signatureOrCtBytes).toBeGreaterThan(2000);

    const seal = buildSealPolicyPreview({ movePackageId: '0x0', ruleKind: 'mystic_yeti_holder' });
    expect(renderSealMovePolicySnippet(seal)).toContain('seal_approve');

    const att = validateNautilusAttestationSchema({
      enclaveId: 'nitro-001',
      pcr0Hex: 'a'.repeat(64),
      codeDigestSha256: 'b'.repeat(64),
      issuedAtMs: Date.now(),
      expiresAtMs: Date.now() + 60_000,
      quoteFormat: 'aws-nitro-v1',
      signatureB64: 'c'.repeat(24),
    });
    expect(att.valid).toBe(true);
  });
});
