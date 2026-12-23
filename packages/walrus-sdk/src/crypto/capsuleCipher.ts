import type { EncryptedCapsuleHeader } from '@lofi-citadel/shared-types';

/**
 * Client-Side AES-256-GCM Encrypted Private Walrus Capsules (`capsuleCipher.ts`).
 * Uses native WebCrypto (`globalThis.crypto.subtle`) — works identically in
 * browsers and Node 20+ with zero server key custody.
 */

const MAGIC = new Uint8Array([0x4c, 0x4f, 0x46, 0x49, 0x5f, 0x43, 0x41, 0x50]); // "LOFI_CAP"
const DEFAULT_ITERATIONS = 150_000;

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

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
  return toHex(new Uint8Array(digest));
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
  if (!passphrase || passphrase.length < 6) {
    throw new Error('Capsule passphrase must be at least 6 characters.');
  }
  const iterations = Math.max(100_000, meta.iterations ?? DEFAULT_ITERATIONS);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);
  const plainCopy = new Uint8Array(plaintext.byteLength);
  plainCopy.set(plaintext);
  const cipherBuf = new Uint8Array(
    await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainCopy),
  );

  const header: EncryptedCapsuleHeader = {
    version: 1,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    originalMime: meta.originalMime ?? 'application/octet-stream',
    originalName: meta.originalName.slice(0, 180),
    originalByteSize: plaintext.byteLength,
    ciphertextSha256: await sha256Hex(cipherBuf),
    createdAtIso: new Date().toISOString(),
  };

  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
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
  const headerStart = MAGIC.byteLength + 4;
  const headerEnd = headerStart + headerLen;
  if (headerEnd >= packedBytes.byteLength) {
    throw new Error('Corrupted encrypted capsule header length.');
  }
  const header = JSON.parse(
    new TextDecoder().decode(packedBytes.subarray(headerStart, headerEnd)),
  ) as EncryptedCapsuleHeader;
  const ciphertext = packedBytes.subarray(headerEnd);

  const actualHash = await sha256Hex(ciphertext);
  if (actualHash !== header.ciphertextSha256) {
    throw new Error('Capsule ciphertext integrity check failed (SHA-256 mismatch).');
  }

  const salt = fromBase64(header.saltB64);
  const iv = fromBase64(header.ivB64);
  const ivCopy = new Uint8Array(iv.byteLength);
  ivCopy.set(iv);
  const key = await deriveAesKey(passphrase, salt, header.iterations, ['decrypt']);
  const cipherCopy = new Uint8Array(ciphertext.byteLength);
  cipherCopy.set(ciphertext);

  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivCopy },
    key,
    cipherCopy,
  );
  return { header, plaintext: new Uint8Array(plainBuf) };
}
