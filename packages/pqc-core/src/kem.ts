import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  bytesToUtf8,
  concatBytes,
  sha256BytesAsync,
  sha256HexAsync,
  toArrayBuffer,
  utf8ToBytes,
} from './utils.js';

/**
 * Audited NIST FIPS 203 `ML-KEM-768` Post-Quantum Key Encapsulation +
 * Hybrid `ML-KEM-768 + AES-256-GCM` Encrypted Walrus Capsule (`.lofi.pqcap`).
 * Defends long-lived archives against "harvest-now, decrypt-later" quantum threats.
 */

const PQCAP_MAGIC = new Uint8Array([0x4c, 0x4f, 0x46, 0x49, 0x50, 0x51, 0x43, 0x31]); // "LOFIPQC1"
const MAX_HEADER_BYTES = 16_384;

function buildCapsuleAad(fields: {
  version: number;
  format: string;
  kemAlgorithm: string;
  cipher: string;
  kemCipherTextB64: string;
  kemCipherTextBytes: number;
  ivB64: string;
  hkdfSaltB64: string;
  originalName: string;
  originalMime: string;
  originalByteSize: number;
  recipientFingerprintHex: string;
}): Uint8Array {
  return utf8ToBytes(
    JSON.stringify([
      fields.version,
      fields.format,
      fields.kemAlgorithm,
      fields.cipher,
      fields.kemCipherTextB64,
      fields.kemCipherTextBytes,
      fields.ivB64,
      fields.hkdfSaltB64,
      fields.originalName,
      fields.originalMime,
      fields.originalByteSize,
      fields.recipientFingerprintHex,
    ]),
  );
}

export interface MlKemKeypair {
  readonly algorithm: 'ML-KEM-768';
  readonly fips: 'FIPS-203';
  readonly publicKey: Uint8Array;
  readonly secretKey: Uint8Array;
  readonly publicKeyB64: string;
  readonly publicKeyBytes: number;
  readonly secretKeyBytes: number;
}

export interface PqCapsuleHeader {
  readonly version: 2;
  readonly format: 'LOFI_PQCAP';
  readonly kemAlgorithm: 'ML-KEM-768';
  readonly cipher: 'AES-256-GCM';
  readonly kemCipherTextB64: string;
  readonly kemCipherTextBytes: number;
  readonly ivB64: string;
  readonly hkdfSaltB64: string;
  readonly originalName: string;
  readonly originalMime: string;
  readonly originalByteSize: number;
  readonly ciphertextSha256: string;
  readonly recipientFingerprintHex: string;
  readonly createdAtIso: string;
}

export interface PqCapsuleEnvelope {
  readonly header: PqCapsuleHeader;
  readonly packedBytes: Uint8Array;
  readonly totalBytes: number;
}

export function generateMlKem768Keypair(): MlKemKeypair {
  const kp = ml_kem768.keygen();
  return {
    algorithm: 'ML-KEM-768',
    fips: 'FIPS-203',
    publicKey: kp.publicKey,
    secretKey: kp.secretKey,
    publicKeyB64: bytesToBase64(kp.publicKey),
    publicKeyBytes: kp.publicKey.byteLength,
    secretKeyBytes: kp.secretKey.byteLength,
  };
}

export function encapsulateMlKem768(recipientPublicKey: Uint8Array): {
  cipherText: Uint8Array;
  sharedSecret: Uint8Array;
} {
  return ml_kem768.encapsulate(recipientPublicKey);
}

export function decapsulateMlKem768(cipherText: Uint8Array, recipientSecretKey: Uint8Array): Uint8Array {
  return ml_kem768.decapsulate(cipherText, recipientSecretKey);
}

async function deriveCapsuleAesKey(
  sharedSecret: Uint8Array,
  salt: Uint8Array,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  // HKDF-SHA256 domain-separated derivation into AES-256-GCM key
  const ikm = await globalThis.crypto.subtle.importKey(
    'raw',
    toArrayBuffer(sharedSecret),
    'HKDF',
    false,
    ['deriveKey'],
  );
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(utf8ToBytes('LOFI-CITADEL-AEGIS-Q-PQCAP-v1')),
    },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export async function sealPqCapsule(
  plaintext: Uint8Array,
  recipientPublicKey: Uint8Array,
  meta: { originalName: string; originalMime?: string },
): Promise<PqCapsuleEnvelope> {
  const { cipherText: kemCt, sharedSecret } = encapsulateMlKem768(recipientPublicKey);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveCapsuleAesKey(sharedSecret, salt, ['encrypt']);

  const fpBytes = await sha256BytesAsync(recipientPublicKey);
  const kemCipherTextB64 = bytesToBase64(kemCt);
  const ivB64 = bytesToBase64(iv);
  const hkdfSaltB64 = bytesToBase64(salt);
  const originalName = meta.originalName.slice(0, 180);
  const originalMime = (meta.originalMime ?? 'application/octet-stream').slice(0, 120);
  const recipientFingerprintHex = bytesToHex(fpBytes.subarray(0, 8));
  const aad = buildCapsuleAad({
    version: 2,
    format: 'LOFI_PQCAP',
    kemAlgorithm: 'ML-KEM-768',
    cipher: 'AES-256-GCM',
    kemCipherTextB64,
    kemCipherTextBytes: kemCt.byteLength,
    ivB64,
    hkdfSaltB64,
    originalName,
    originalMime,
    originalByteSize: plaintext.byteLength,
    recipientFingerprintHex,
  });

  const encrypted = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad) },
      aesKey,
      toArrayBuffer(plaintext),
    ),
  );

  const header: PqCapsuleHeader = {
    version: 2,
    format: 'LOFI_PQCAP',
    kemAlgorithm: 'ML-KEM-768',
    cipher: 'AES-256-GCM',
    kemCipherTextB64,
    kemCipherTextBytes: kemCt.byteLength,
    ivB64,
    hkdfSaltB64,
    originalName,
    originalMime,
    originalByteSize: plaintext.byteLength,
    ciphertextSha256: await sha256HexAsync(encrypted),
    recipientFingerprintHex,
    createdAtIso: new Date().toISOString(),
  };

  const headerBytes = utf8ToBytes(JSON.stringify(header));
  const lenPrefix = new Uint8Array(4);
  new DataView(lenPrefix.buffer).setUint32(0, headerBytes.byteLength, true);
  const packedBytes = concatBytes(PQCAP_MAGIC, lenPrefix, headerBytes, encrypted);

  return { header, packedBytes, totalBytes: packedBytes.byteLength };
}

export async function openPqCapsule(
  packedBytes: Uint8Array,
  recipientSecretKey: Uint8Array,
): Promise<{ header: PqCapsuleHeader; plaintext: Uint8Array }> {
  if (packedBytes.byteLength < PQCAP_MAGIC.byteLength + 4) {
    throw new Error('Invalid .lofi.pqcap envelope (truncated).');
  }
  for (let i = 0; i < PQCAP_MAGIC.byteLength; i += 1) {
    if (packedBytes[i] !== PQCAP_MAGIC[i]) {
      throw new Error('Invalid .lofi.pqcap magic header.');
    }
  }
  const headerLen = new DataView(
    packedBytes.buffer,
    packedBytes.byteOffset + PQCAP_MAGIC.byteLength,
    4,
  ).getUint32(0, true);
  const headerStart = PQCAP_MAGIC.byteLength + 4;
  const headerEnd = headerStart + headerLen;
  if (headerLen === 0 || headerLen > MAX_HEADER_BYTES || headerEnd >= packedBytes.byteLength) {
    throw new Error('Corrupted .lofi.pqcap header length.');
  }

  const header = JSON.parse(bytesToUtf8(packedBytes.subarray(headerStart, headerEnd))) as PqCapsuleHeader;
  if (
    header.version !== 2 ||
    header.format !== 'LOFI_PQCAP' ||
    header.kemAlgorithm !== 'ML-KEM-768' ||
    header.cipher !== 'AES-256-GCM' ||
    typeof header.ciphertextSha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(header.ciphertextSha256) ||
    typeof header.kemCipherTextB64 !== 'string' ||
    typeof header.ivB64 !== 'string' ||
    typeof header.hkdfSaltB64 !== 'string' ||
    typeof header.originalName !== 'string' ||
    typeof header.originalMime !== 'string' ||
    typeof header.originalByteSize !== 'number' ||
    typeof header.recipientFingerprintHex !== 'string'
  ) {
    throw new Error('Invalid .lofi.pqcap header schema.');
  }
  const ciphertext = packedBytes.subarray(headerEnd);
  const actualSha = await sha256HexAsync(ciphertext);
  if (actualSha !== header.ciphertextSha256) {
    throw new Error('PQ Capsule integrity check failed (ciphertext SHA-256 mismatch).');
  }

  const kemCt = base64ToBytes(header.kemCipherTextB64);
  const sharedSecret = decapsulateMlKem768(kemCt, recipientSecretKey);
  const aesKey = await deriveCapsuleAesKey(sharedSecret, base64ToBytes(header.hkdfSaltB64), ['decrypt']);
  const aad = buildCapsuleAad(header);

  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(header.ivB64)), additionalData: toArrayBuffer(aad) },
    aesKey,
    toArrayBuffer(ciphertext),
  );
  return { header, plaintext: new Uint8Array(plainBuf) };
}
