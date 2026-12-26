/// <reference lib="webworker" />
import {
  generateMlDsa65Keypair,
  signMlDsa65,
  verifyMlDsa65,
  generateSlhDsa128fKeypair,
  signSlhDsa128f,
  verifySlhDsa128f,
  generateMlKem768Keypair,
  sealPqCapsule,
  openPqCapsule,
  signAgentChain,
  verifyAgentChain,
  base64ToBytes,
  bytesToBase64,
  type ChainableAgentEntry,
  type SignedAgentChainLink,
  type PqCapsuleEnvelope,
} from '@lofi-citadel/pqc-core';
import { simulateRedStuff } from '@lofi-citadel/walrus-sdk';

/**
 * Off-Thread Post-Quantum Cryptography & GF(2^8) Red Stuff Erasure Worker (`pqc.worker.ts`).
 * Moves heavy FIPS-203 ML-KEM-768, FIPS-204 ML-DSA-65, FIPS-205 SLH-DSA-128f,
 * hash-chain verification, and 6x6 RS matrix recovery off the 60fps UI/WebGL thread.
 */

export type PqcWorkerRequest =
  | {
      id: number;
      op: 'sign_agent_chain';
      entries: ChainableAgentEntry[];
    }
  | {
      id: number;
      op: 'verify_agent_chain';
      links: Array<ChainableAgentEntry & Partial<SignedAgentChainLink>>;
      expectedSignerPubKeyB64?: string;
    }
  | {
      id: number;
      op: 'benchmark_and_sign_sample';
      payloadText: string;
    }
  | {
      id: number;
      op: 'seal_pq_capsule';
      plaintext: Uint8Array;
      recipientPubKeyB64?: string;
      meta: { originalName: string; originalMime?: string };
    }
  | {
      id: number;
      op: 'open_pq_capsule';
      packedBytes: Uint8Array;
      secretKeyB64: string;
    }
  | {
      id: number;
      op: 'simulate_redstuff';
      blobId: string;
      payloadBytes: Uint8Array;
      offlineNodes: number[];
    };

let cachedMlDsaKp: ReturnType<typeof generateMlDsa65Keypair> | null = null;

self.onmessage = async (event: MessageEvent<PqcWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.op === 'sign_agent_chain') {
      if (!cachedMlDsaKp) cachedMlDsaKp = generateMlDsa65Keypair();
      const signed = await signAgentChain(req.entries, cachedMlDsaKp);
      self.postMessage({ id: req.id, ok: true, result: signed });
      return;
    }

    if (req.op === 'verify_agent_chain') {
      const verified = await verifyAgentChain(req.links, req.expectedSignerPubKeyB64);
      self.postMessage({ id: req.id, ok: true, result: verified });
      return;
    }

    if (req.op === 'benchmark_and_sign_sample') {
      const bytes = new TextEncoder().encode(req.payloadText);
      const t0 = performance.now();
      const mlKp = generateMlDsa65Keypair();
      const sig = signMlDsa65(bytes, mlKp.secretKey);
      const mlValid = verifyMlDsa65(sig, bytes, mlKp.publicKey);
      const mlMs = Number((performance.now() - t0).toFixed(2));

      const t1 = performance.now();
      const slhKp = generateSlhDsa128fKeypair();
      const slhSig = signSlhDsa128f(bytes, slhKp.secretKey);
      const slhValid = verifySlhDsa128f(slhSig, bytes, slhKp.publicKey);
      const slhMs = Number((performance.now() - t1).toFixed(2));

      self.postMessage({
        id: req.id,
        ok: true,
        result: {
          mlDsa65: { valid: mlValid, ms: mlMs, sigBytes: sig.byteLength, pubBytes: mlKp.publicKeyBytes },
          slhDsa128f: { valid: slhValid, ms: slhMs, sigBytes: slhSig.byteLength, pubBytes: slhKp.publicKeyBytes },
        },
      });
      return;
    }

    if (req.op === 'seal_pq_capsule') {
      // Always generate a fresh ephemeral ML-KEM-768 keypair per capsule when no recipient key is passed,
      // then zeroize the local secret buffer after returning it to the caller.
      const ephemeralKp = req.recipientPubKeyB64 ? null : generateMlKem768Keypair();
      const pubBytes = req.recipientPubKeyB64
        ? base64ToBytes(req.recipientPubKeyB64)
        : ephemeralKp!.publicKey;
      const env: PqCapsuleEnvelope = await sealPqCapsule(req.plaintext, pubBytes, req.meta);
      const ephemeralSecretKeyB64 = ephemeralKp ? bytesToBase64(ephemeralKp.secretKey) : null;
      if (ephemeralKp) ephemeralKp.secretKey.fill(0);
      self.postMessage({
        id: req.id,
        ok: true,
        result: {
          header: env.header,
          packedBytes: env.packedBytes,
          recipientPubKeyB64: bytesToBase64(pubBytes),
          ephemeralSecretKeyB64,
        },
      });
      return;
    }

    if (req.op === 'open_pq_capsule') {
      const sk = base64ToBytes(req.secretKeyB64);
      const opened = await openPqCapsule(req.packedBytes, sk);
      self.postMessage({ id: req.id, ok: true, result: opened });
      return;
    }

    if (req.op === 'simulate_redstuff') {
      const matrix = simulateRedStuff(req.blobId, req.payloadBytes, {
        offlineNodes: req.offlineNodes,
      });
      self.postMessage({ id: req.id, ok: true, result: matrix });
      return;
    }
  } catch (err) {
    self.postMessage({
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : 'pqc_worker_failed',
    });
  }
};
