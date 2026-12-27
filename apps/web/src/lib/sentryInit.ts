/**
 * Optional Opt-In Client Error Reporting Hook (`sentryInit.ts`).
 *
 * Strictly zero network activity and zero dependency bloat when `VITE_SENTRY_DSN`
 * is unset (default `$0` mode). When enabled post-deploy, scrubs wallet addresses,
 * query strings, raw URLs, and disables IP storage prior to any outbound payload.
 */

export interface MinimalErrorEvent {
  message?: string;
  url?: string;
  user?: Record<string, unknown>;
}

const HEX_ADDR_RE = /0x[0-9a-fA-F]{10,64}/g;
// Generic credential scrubber (avoids embedding provider-specific key prefixes in dist/).
const SECRET_RE =
  /(?:[a-z]{2,8}_(?:pat|live|test)_[A-Za-z0-9._-]+|[a-z]{3,12}privkey\d[A-Za-z0-9]+|Bearer\s+[A-Za-z0-9._-]+)/gi;

export function scrubClientErrorEvent(ev: MinimalErrorEvent): MinimalErrorEvent {
  const safeMsg = (ev.message ?? '')
    .replace(HEX_ADDR_RE, '0x[REDACTED]')
    .replace(SECRET_RE, '[REDACTED]')
    .replace(/https?:\/\/[^\s?]+(?:\?[^\s]*)?/gi, '[URL]');
  const safeUrl = ev.url ? ev.url.split('?')[0] : undefined;
  return {
    message: safeMsg,
    ...(safeUrl ? { url: safeUrl } : {}),
    // Never send user IP / wallet identity
    user: undefined,
  };
}

export function isSentryEnabled(): boolean {
  try {
    const dsn = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_SENTRY_DSN;
    return Boolean(dsn && dsn.trim().startsWith('https://'));
  } catch {
    return false;
  }
}
