import crypto from 'node:crypto';
import { ALLOWED_EXTERNAL_HOSTS } from '@lofi-citadel/shared-types';

/**
 * Security middleware helpers: bounded-memory rate limiter, strict anti-SSRF validator,
 * constant-time secret comparison, nonce replay cache, and HMAC-SHA256 verifier.
 */

export class SlidingRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private totalRequests = 0;
  private blockedRequests = 0;

  constructor(
    private readonly maxRequests = 120,
    private readonly windowMs = 60_000,
    private readonly maxTrackedKeys = 4_096,
  ) {}

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    for (const [k, timestamps] of this.hits) {
      const alive = timestamps.filter((t) => t > cutoff);
      if (alive.length === 0) {
        this.hits.delete(k);
      } else if (alive.length !== timestamps.length) {
        this.hits.set(k, alive);
      }
    }
    while (this.hits.size >= this.maxTrackedKeys) {
      const oldestKey = this.hits.keys().next().value;
      if (oldestKey === undefined) break;
      this.hits.delete(oldestKey);
    }
  }

  check(key: string, nowMs = Date.now()): { allowed: boolean; remaining: number } {
    this.totalRequests += 1;
    if (!this.hits.has(key) && this.hits.size >= this.maxTrackedKeys) {
      this.prune(nowMs);
    }
    const cutoff = nowMs - this.windowMs;
    const bucket = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (bucket.length >= this.maxRequests) {
      this.blockedRequests += 1;
      this.hits.set(key, bucket);
      return { allowed: false, remaining: 0 };
    }
    bucket.push(nowMs);
    this.hits.set(key, bucket);
    return { allowed: true, remaining: this.maxRequests - bucket.length };
  }

  metrics() {
    return {
      windowSeconds: Math.round(this.windowMs / 1000),
      totalRequests: this.totalRequests,
      blockedRequests: this.blockedRequests,
      trackedKeys: this.hits.size,
      buckets: [
        { routeGroup: 'api_global', requests: this.totalRequests, blocked: this.blockedRequests },
      ],
    };
  }
}

export class NonceReplayCache {
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly ttlMs = 5 * 60_000,
    private readonly maxEntries = 10_000,
  ) {}

  private prune(nowMs: number): void {
    for (const [nonce, expiresAt] of this.seen) {
      if (expiresAt <= nowMs) this.seen.delete(nonce);
    }
    while (this.seen.size >= this.maxEntries) {
      const oldest = this.seen.keys().next().value;
      if (oldest === undefined) break;
      this.seen.delete(oldest);
    }
  }

  /** Returns true iff `nonce` is well-formed and has not been seen inside the TTL window. */
  checkAndRecord(nonce: string, nowMs = Date.now()): boolean {
    if (!nonce || nonce.length < 8 || nonce.length > 128 || !/^[A-Za-z0-9_.:-]+$/.test(nonce)) {
      return false;
    }
    const existing = this.seen.get(nonce);
    if (existing !== undefined && existing > nowMs) {
      return false;
    }
    if (this.seen.size >= this.maxEntries) {
      this.prune(nowMs);
    }
    this.seen.set(nonce, nowMs + this.ttlMs);
    return true;
  }
}

const IP_LITERAL_RE = /^(\d{1,3}\.){3}\d{1,3}$|^\[.*\]$|:/;

export function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    if (parsed.hostname.endsWith('.') || IP_LITERAL_RE.test(parsed.hostname)) return false;
    return ALLOWED_EXTERNAL_HOSTS.includes(parsed.hostname as (typeof ALLOWED_EXTERNAL_HOSTS)[number]);
  } catch {
    return false;
  }
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function signHmacPayload(secret: string, timestampMs: string, rawBody: string, nonce?: string): string {
  const material = nonce ? `${timestampMs}.${nonce}.${rawBody}` : `${timestampMs}.${rawBody}`;
  return `sha256=${crypto.createHmac('sha256', secret).update(material).digest('hex')}`;
}

export function verifyHmacPayload(
  secret: string,
  timestampMs: string,
  rawBody: string,
  signature: string,
  maxSkewMs = 5 * 60_000,
  nonce?: string,
): boolean {
  if (!secret || !signature.startsWith('sha256=')) return false;
  if (!/^\d{10,16}$/.test(timestampMs)) return false;
  const ts = Number(timestampMs);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > maxSkewMs) return false;
  const expected = signHmacPayload(secret, timestampMs, rawBody, nonce);
  return timingSafeEqualStr(expected, signature);
}
