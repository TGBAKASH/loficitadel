import type { EncryptedCapsuleHeader } from '@lofi-citadel/shared-types';

/**
 * Hardened Client-Side AES-256-GCM Encrypted Private Walrus Capsules (`capsuleCipher.ts`).
 * - Header JSON bytes bound as AES-GCM `additionalData` (AAD) so metadata cannot be swapped!
 * - `MAX_HEADER_BYTES = 16_384` & PBKDF2 iterations strictly bounded `100_000..2_000_000` (DoS protection).
 * - Default 600,000 PBKDF2-SHA256 iterations (OWASP 2023+ recommendation) & 12-char min passphrase.
 */

const MAGIC = new Uint8Array([0x4c, 0x4f, 0x46, 0x49, 0x5f, 0x43, 0x41, 0x50]); // "LOFI_CAP"
const DEFAULT_ITERATIONS = 600_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 2_000_000;
const MAX_HEADER_BYTES = 16_384;
const MIN_PASSPHRASE_LEN = 12;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
  return toHex(new Uint8Array(digest));
}

function buildAadBytes(header: Omit<EncryptedCapsuleHeader, 'ciphertextSha256'>): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify([
      'LOFI_CAP_AAD_V1',
      header.version,
      header.cipher,
      header.kdf,
      header.iterations,
      header.saltB64,
      header.ivB64,
      header.originalMime,
      header.originalName,
      header.originalByteSize,
      header.createdAtIso,
    ]),
  );
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[],
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export interface EncryptedCapsuleEnvelope {
  header: EncryptedCapsuleHeader;
  packedBytes: Uint8Array;
}

export async function encryptCapsule(
  plaintext: Uint8Array,
  passphrase: string,
  meta: { originalName: string; originalMime?: string; iterations?: number },
): Promise<EncryptedCapsuleEnvelope> {
  if (!passphrase || passphrase.length < MIN_PASSPHRASE_LEN) {
    throw new Error(`Capsule passphrase must be at least ${MIN_PASSPHRASE_LEN} characters.`);
  }
  const reqIter = meta.iterations ?? DEFAULT_ITERATIONS;
  if (!Number.isInteger(reqIter) || reqIter < MIN_ITERATIONS || reqIter > MAX_ITERATIONS) {
    throw new Error(`PBKDF2 iterations must be between ${MIN_ITERATIONS} and ${MAX_ITERATIONS}.`);
  }

  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const partialHeader: Omit<EncryptedCapsuleHeader, 'ciphertextSha256'> = {
    version: 1,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: reqIter,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    originalMime: (meta.originalMime ?? 'application/octet-stream').slice(0, 120),
    originalName: meta.originalName.slice(0, 180),
    originalByteSize: plaintext.byteLength,
    createdAtIso: new Date().toISOString(),
  };
  const aad = buildAadBytes(partialHeader);
  const key = await deriveAesKey(passphrase, salt, reqIter, ['encrypt']);
  const plainCopy = new Uint8Array(plaintext.byteLength);
  plainCopy.set(plaintext);
  const aadCopy = new Uint8Array(aad.byteLength);
  aadCopy.set(aad);
  const cipherBuf = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aadCopy },
      key,
      plainCopy,
    ),
  );

  const header: EncryptedCapsuleHeader = {
    ...partialHeader,
    ciphertextSha256: await sha256Hex(cipherBuf),
  };

  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  if (headerBytes.byteLength > MAX_HEADER_BYTES) {
    throw new Error('Encrypted capsule header exceeds 16 KB safety cap.');
  }
  const packed = new Uint8Array(MAGIC.byteLength + 4 + headerBytes.byteLength + cipherBuf.byteLength);
  packed.set(MAGIC, 0);
  new DataView(packed.buffer).setUint32(MAGIC.byteLength, headerBytes.byteLength, true);
  packed.set(headerBytes, MAGIC.byteLength + 4);
  packed.set(cipherBuf, MAGIC.byteLength + 4 + headerBytes.byteLength);

  return { header, packedBytes: packed };
}

export async function decryptCapsule(
  packedBytes: Uint8Array,
  passphrase: string,
): Promise<{ header: EncryptedCapsuleHeader; plaintext: Uint8Array }> {
  if (packedBytes.byteLength < MAGIC.byteLength + 4) {
    throw new Error('Invalid encrypted capsule binary.');
  }
  for (let i = 0; i < MAGIC.byteLength; i += 1) {
    if (packedBytes[i] !== MAGIC[i]) {
      throw new Error('Capsule header magic mismatch.');
    }
  }
  const headerLen = new DataView(
    packedBytes.buffer,
    packedBytes.byteOffset,
    packedBytes.byteLength,
  ).getUint32(MAGIC.byteLength, true);
  if (headerLen === 0 || headerLen > MAX_HEADER_BYTES) {
    throw new Error('Corrupted encrypted capsule header length (exceeds 16 KB cap).');
  }
  const headerStart = MAGIC.byteLength + 4;
  const headerEnd = headerStart + headerLen;
  if (headerEnd >= packedBytes.byteLength) {
    throw new Error('Corrupted encrypted capsule header length.');
  }
  const header = JSON.parse(
    new TextDecoder().decode(packedBytes.subarray(headerStart, headerEnd)),
  ) as EncryptedCapsuleHeader;

  if (
    !Number.isInteger(header.iterations) ||
    header.iterations < MIN_ITERATIONS ||
    header.iterations > MAX_ITERATIONS
  ) {
    throw new Error(`Unsafe capsule PBKDF2 iteration count rejected (${header.iterations}).`);
  }

  const ciphertext = packedBytes.subarray(headerEnd);
  const actualHash = await sha256Hex(ciphertext);
  if (!constantTimeEqualHex(actualHash, header.ciphertextSha256)) {
    throw new Error('Capsule ciphertext integrity check failed (SHA-256 mismatch).');
  }

  const salt = fromBase64(header.saltB64);
  const iv = fromBase64(header.ivB64);
  if (salt.byteLength < 16 || iv.byteLength !== 12) {
    throw new Error('Invalid capsule salt/IV length.');
  }
  const ivCopy = new Uint8Array(iv.byteLength);
  ivCopy.set(iv);
  const aad = buildAadBytes(header);
  const aadCopy = new Uint8Array(aad.byteLength);
  aadCopy.set(aad);
  const key = await deriveAesKey(passphrase, salt, header.iterations, ['decrypt']);
  const cipherCopy = new Uint8Array(ciphertext.byteLength);
  cipherCopy.set(ciphertext);

  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivCopy, additionalData: aadCopy },
    key,
    cipherCopy,
  );
  return { header, plaintext: new Uint8Array(plainBuf) };
}
