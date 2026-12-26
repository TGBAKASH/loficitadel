import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128f } from '@noble/post-quantum/slh-dsa.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  sha256HexAsync,
  utf8ToBytes,
} from './utils.js';

/**
 * Audited NIST Post-Quantum Digital Signatures + Hybrid Dual-Signature Envelopes:
 *  - `ML-DSA-65` (FIPS 204 — Sui Protocol Upgrade 145 account signing scheme!)
 *  - `SLH-DSA-SHA2-128f` (FIPS 205 — stateless hash-based Cold Vault signing scheme!)
 *  - `Ed25519 + ML-DSA-65` Hybrid Dual-Sig (requires BOTH classical AND post-quantum signatures!)
 *  - Hash-Chained `ML-DSA-65` Agent Receipt Verifier for tamper-evident YETI SQUAD logs!
 */

export interface PqcSigningKeypair {
  readonly algorithm: 'ML-DSA-65' | 'SLH-DSA-SHA2-128f' | 'Ed25519';
  readonly fips: 'FIPS-204' | 'FIPS-205' | 'RFC-8032';
  readonly publicKey: Uint8Array;
  readonly secretKey: Uint8Array;
  readonly publicKeyB64: string;
  readonly publicKeyBytes: number;
  readonly secretKeyBytes: number;
}

export interface HybridDualSignatureEnvelope {
  readonly scheme: 'Ed25519+ML-DSA-65';
  readonly messageSha256: string;
  readonly ed25519PublicKeyB64: string;
  readonly ed25519SignatureB64: string;
  readonly mlDsa65PublicKeyB64: string;
  readonly mlDsa65SignatureB64: string;
  readonly createdAtIso: string;
}

export function generateMlDsa65Keypair(): PqcSigningKeypair {
  const kp = ml_dsa65.keygen();
  return {
    algorithm: 'ML-DSA-65',
    fips: 'FIPS-204',
    publicKey: kp.publicKey,
    secretKey: kp.secretKey,
    publicKeyB64: bytesToBase64(kp.publicKey),
    publicKeyBytes: kp.publicKey.byteLength,
    secretKeyBytes: kp.secretKey.byteLength,
  };
}

export function signMlDsa65(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  return ml_dsa65.sign(message, secretKey);
}

export function verifyMlDsa65(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  try {
    return ml_dsa65.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

export function generateSlhDsa128fKeypair(): PqcSigningKeypair {
  const kp = slh_dsa_sha2_128f.keygen();
  return {
    algorithm: 'SLH-DSA-SHA2-128f',
    fips: 'FIPS-205',
    publicKey: kp.publicKey,
    secretKey: kp.secretKey,
    publicKeyB64: bytesToBase64(kp.publicKey),
    publicKeyBytes: kp.publicKey.byteLength,
    secretKeyBytes: kp.secretKey.byteLength,
  };
}

export function signSlhDsa128f(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  return slh_dsa_sha2_128f.sign(message, secretKey);
}

export function verifySlhDsa128f(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  try {
    return slh_dsa_sha2_128f.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

export function generateEd25519Keypair(): PqcSigningKeypair {
  const kp = ed25519.keygen();
  return {
    algorithm: 'Ed25519',
    fips: 'RFC-8032',
    publicKey: kp.publicKey,
    secretKey: kp.secretKey,
    publicKeyB64: bytesToBase64(kp.publicKey),
    publicKeyBytes: kp.publicKey.byteLength,
    secretKeyBytes: kp.secretKey.byteLength,
  };
}

const HYBRID_DUAL_DOMAIN_PREFIX = utf8ToBytes('LOFI_HYBRID_DUAL_V1:');
const AGENT_CHAIN_DOMAIN_TAG = 'LOFI_AGENT_CHAIN_V2:';

function prependDomain(prefix: Uint8Array, message: Uint8Array): Uint8Array {
  const out = new Uint8Array(prefix.byteLength + message.byteLength);
  out.set(prefix, 0);
  out.set(message, prefix.byteLength);
  return out;
}

export async function signHybridDual(
  message: Uint8Array,
  edSecretKey: Uint8Array,
  edPublicKey: Uint8Array,
  mlSecretKey: Uint8Array,
  mlPublicKey: Uint8Array,
): Promise<HybridDualSignatureEnvelope> {
  const domainMsg = prependDomain(HYBRID_DUAL_DOMAIN_PREFIX, message);
  const edSig = ed25519.sign(domainMsg, edSecretKey);
  const mlSig = ml_dsa65.sign(domainMsg, mlSecretKey);
  return {
    scheme: 'Ed25519+ML-DSA-65',
    messageSha256: await sha256HexAsync(message),
    ed25519PublicKeyB64: bytesToBase64(edPublicKey),
    ed25519SignatureB64: bytesToBase64(edSig),
    mlDsa65PublicKeyB64: bytesToBase64(mlPublicKey),
    mlDsa65SignatureB64: bytesToBase64(mlSig),
    createdAtIso: new Date().toISOString(),
  };
}

export async function verifyHybridDual(
  message: Uint8Array,
  env: HybridDualSignatureEnvelope,
): Promise<{ valid: boolean; ed25519Valid: boolean; mlDsa65Valid: boolean; digestValid: boolean }> {
  const digestValid = (await sha256HexAsync(message)) === env.messageSha256;
  const domainMsg = prependDomain(HYBRID_DUAL_DOMAIN_PREFIX, message);
  let ed25519Valid = false;
  let mlDsa65Valid = false;
  try {
    ed25519Valid = ed25519.verify(
      base64ToBytes(env.ed25519SignatureB64),
      domainMsg,
      base64ToBytes(env.ed25519PublicKeyB64),
    );
  } catch {
    ed25519Valid = false;
  }
  mlDsa65Valid = verifyMlDsa65(
    base64ToBytes(env.mlDsa65SignatureB64),
    domainMsg,
    base64ToBytes(env.mlDsa65PublicKeyB64),
  );
  return {
    valid: digestValid && ed25519Valid && mlDsa65Valid,
    ed25519Valid,
    mlDsa65Valid,
    digestValid,
  };
}

export interface ChainableAgentEntry {
  readonly id: string;
  readonly stepIndex: number;
  readonly from: string;
  readonly to: string;
  readonly kind: string;
  readonly headline: string;
  readonly summarySimple: string;
  readonly toolName: string;
  readonly status?: string;
  readonly summaryPro?: string;
  readonly timestampMs?: number;
  readonly xmlWrapped?: boolean | string;
}

export interface SignedAgentChainLink {
  readonly prevHashHex: string;
  readonly postHashHex: string;
  readonly sigAlg: 'ML-DSA-65';
  readonly signatureB64: string;
  readonly pubKeyB64: string;
}

export function canonicalAgentPayload(entry: ChainableAgentEntry, prevHashHex: string): string {
  return JSON.stringify({
    d: AGENT_CHAIN_DOMAIN_TAG,
    v: 2,
    id: entry.id,
    i: entry.stepIndex,
    f: entry.from,
    t: entry.to,
    k: entry.kind,
    h: entry.headline,
    s: entry.summarySimple,
    sp: entry.summaryPro ?? '',
    st: entry.status ?? '',
    ts: entry.timestampMs ?? 0,
    xw: entry.xmlWrapped ?? '',
    tool: entry.toolName,
    prev: prevHashHex,
  });
}

export async function signAgentChain<T extends ChainableAgentEntry>(
  entries: readonly T[],
  keypair: PqcSigningKeypair = generateMlDsa65Keypair(),
): Promise<{
  publicKeyB64: string;
  links: Array<T & SignedAgentChainLink>;
  rootHashHex: string;
}> {
  let prev = '0'.repeat(64);
  const links: Array<T & SignedAgentChainLink> = [];
  for (const entry of entries) {
    const canonical = canonicalAgentPayload(entry, prev);
    const bytes = utf8ToBytes(canonical);
    const postHashHex = await sha256HexAsync(bytes);
    const sig = signMlDsa65(utf8ToBytes(`${AGENT_CHAIN_DOMAIN_TAG}${postHashHex}`), keypair.secretKey);
    links.push({
      ...entry,
      prevHashHex: prev,
      postHashHex,
      sigAlg: 'ML-DSA-65',
      signatureB64: bytesToBase64(sig),
      pubKeyB64: keypair.publicKeyB64,
    });
    prev = postHashHex;
  }
  return {
    publicKeyB64: keypair.publicKeyB64,
    links,
    rootHashHex: prev,
  };
}

export interface ChainVerifyResult {
  readonly allValid: boolean;
  readonly selfSigned?: boolean;
  readonly brokenIndex: number | null;
  readonly reason: string | null;
  readonly checkedCount: number;
}

export async function verifyAgentChain(
  links: ReadonlyArray<ChainableAgentEntry & Partial<SignedAgentChainLink>>,
  expectedSignerPubKeyB64?: string,
): Promise<ChainVerifyResult> {
  if (links.length === 0) {
    return { allValid: false, brokenIndex: 0, reason: 'Empty agent receipt chain rejected.', checkedCount: 0 };
  }
  let expectedPrev = '0'.repeat(64);
  const selfSigned = !expectedSignerPubKeyB64;
  const pinnedPubKey = expectedSignerPubKeyB64 ?? links[0]?.pubKeyB64 ?? null;
  for (let i = 0; i < links.length; i += 1) {
    const link = links[i]!;
    if (!link.prevHashHex || !link.postHashHex || !link.signatureB64 || !link.pubKeyB64) {
      return { allValid: false, selfSigned, brokenIndex: i, reason: 'Missing ML-DSA-65 signature envelope.', checkedCount: i + 1 };
    }
    if (link.sigAlg && link.sigAlg !== 'ML-DSA-65') {
      return { allValid: false, selfSigned, brokenIndex: i, reason: `Unsupported signature algorithm: ${link.sigAlg}.`, checkedCount: i + 1 };
    }
    if (pinnedPubKey && link.pubKeyB64 !== pinnedPubKey) {
      return { allValid: false, selfSigned, brokenIndex: i, reason: 'Signer key substitution detected (pubKey mismatch).', checkedCount: i + 1 };
    }
    if (link.prevHashHex !== expectedPrev) {
      return { allValid: false, selfSigned, brokenIndex: i, reason: 'Hash-chain linkage broken (prevHash mismatch).', checkedCount: i + 1 };
    }
    const recomputed = await sha256HexAsync(utf8ToBytes(canonicalAgentPayload(link, link.prevHashHex)));
    if (recomputed !== link.postHashHex) {
      return { allValid: false, selfSigned, brokenIndex: i, reason: 'Payload tampered (SHA-256 mismatch).', checkedCount: i + 1 };
    }
    let sigOk = false;
    try {
      sigOk = verifyMlDsa65(
        base64ToBytes(link.signatureB64),
        utf8ToBytes(`${AGENT_CHAIN_DOMAIN_TAG}${link.postHashHex}`),
        base64ToBytes(link.pubKeyB64),
      );
    } catch {
      sigOk = false;
    }
    if (!sigOk) {
      return { allValid: false, selfSigned, brokenIndex: i, reason: 'ML-DSA-65 cryptographic signature invalid.', checkedCount: i + 1 };
    }
    expectedPrev = link.postHashHex;
  }
  return { allValid: true, selfSigned, brokenIndex: null, reason: null, checkedCount: links.length };
}

export function fingerprintPublicKeyHex(pubKey: Uint8Array): string {
  return bytesToHex(pubKey.subarray(0, 10));
}
