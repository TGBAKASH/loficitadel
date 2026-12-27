import crypto from 'node:crypto';
export { GLACIER_MAINNET_WATCH_CONFIG, sanitizeAlertSummary, type GlacierUpgradeWatchConfig } from './upgradeWatchConfig.js';

/**
 * Outbound Alert Webhooks Dispatcher (`alert-webhooks`):
 * Formats Discord embeds, Telegram messages, and HMAC-SHA256 signed JSON webhooks
 * with replay timestamps and exponential backoff scheduling.
 */

export type AlertKind = 'whaleAlert' | 'rugWarning' | 'waterDonation' | 'flurryCampaign';

export interface AlertPayload {
  kind: AlertKind;
  title: string;
  summary: string;
  severity: 'info' | 'warning' | 'critical';
  metadata: Record<string, string | number | boolean>;
  timestampMs: number;
}

function safeClip(value: string, maxLen: number): string {
  let out = '';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if ((code >= 0x20 && code !== 0x7f) || code === 0x09 || code === 0x0a || code === 0x0d) {
      out += ch;
    }
    if (out.length >= maxLen) break;
  }
  return out;
}

export function buildDiscordEmbed(alert: AlertPayload) {
  const color =
    alert.severity === 'critical' ? 0xf43f5e : alert.severity === 'warning' ? 0xf59e0b : 0x38bdf8;
  return {
    embeds: [
      {
        title: safeClip(`LOFI CITADEL · ${alert.title}`, 256),
        description: safeClip(alert.summary, 2048),
        color,
        fields: Object.entries(alert.metadata)
          .slice(0, 20)
          .map(([name, value]) => ({
            name: safeClip(name, 256),
            value: safeClip(String(value), 1024),
            inline: true,
          })),
        timestamp: new Date(alert.timestampMs).toISOString(),
      },
    ],
  };
}

export function buildTelegramMessage(alert: AlertPayload): string {
  const lines = [
    safeClip(`[${alert.severity.toUpperCase()}] ${alert.title}`, 256),
    safeClip(alert.summary, 1024),
    ...Object.entries(alert.metadata)
      .slice(0, 20)
      .map(([k, v]) => `- ${safeClip(k, 64)}: ${safeClip(String(v), 256)}`),
  ];
  return lines.join('\n').slice(0, 4096);
}

export function signWebhookBody(secret: string, timestampMs: number, bodyJson: string, nonce?: string): {
  headers: Record<string, string>;
  signature: string;
  nonce: string;
} {
  const ts = String(timestampMs);
  const effectiveNonce = nonce ?? crypto.randomBytes(16).toString('hex');
  // Always bind effectiveNonce into the HMAC input so X-Citadel-Nonce cannot be swapped in transit.
  const material = `${ts}.${effectiveNonce}.${bodyJson}`;
  const digest = crypto.createHmac('sha256', secret).update(material).digest('hex');
  const signature = `sha256=${digest}`;
  return {
    signature,
    nonce: effectiveNonce,
    headers: {
      'Content-Type': 'application/json',
      'X-Citadel-Timestamp': ts,
      'X-Citadel-Nonce': effectiveNonce,
      'X-Citadel-Signature': signature,
    },
  };
}

export function verifyWebhookSignature(
  secret: string,
  timestampHeader: string,
  rawBody: string,
  signatureHeader: string,
  maxSkewMs = 300_000,
  nonceHeader?: string,
): boolean {
  if (!secret || !signatureHeader.startsWith('sha256=') || !/^\d{10,16}$/.test(timestampHeader)) {
    return false;
  }
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > maxSkewMs) return false;
  const material = nonceHeader ? `${timestampHeader}.${nonceHeader}.${rawBody}` : `${timestampHeader}.${rawBody}`;
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(material).digest('hex')}`;
  const a = crypto.createHash('sha256').update(expected).digest();
  const b = crypto.createHash('sha256').update(signatureHeader).digest();
  return crypto.timingSafeEqual(a, b);
}

export function computeBackoffDelayMs(attempt: number, baseMs = 1_000, capMs = 60_000): number {
  return Math.min(capMs, baseMs * Math.pow(2, Math.max(0, attempt)));
}
