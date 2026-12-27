import { describe, expect, it } from 'vitest';
import { sanitizeAlertSummary, GLACIER_MAINNET_WATCH_CONFIG } from '@lofi-citadel/alert-webhooks';
import { scrubClientErrorEvent } from '../../apps/web/src/lib/sentryInit.js';

describe('Phase C6 Monitoring & PII Scrubbing Helpers', () => {
  it('scrubs wallet addresses, secrets, query strings and user identity from client errors', () => {
    const out = scrubClientErrorEvent({
      message: 'Failed on 0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503 with indr_pat_secret123 https://evil.test/?token=abc',
      url: 'https://loficitadel.tgbakash64.workers.dev/check?q=0x123456',
      user: { ip: '1.2.3.4' },
    });
    expect(out.message).not.toContain('indr_pat_');
    expect(out.message).not.toContain('0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503');
    expect(out.message).not.toContain('token=abc');
    expect(out.url).toBe('https://loficitadel.tgbakash64.workers.dev/check');
    expect(out.user).toBeUndefined();
  });

  it('sanitizes webhook alert payloads and pins Sui framework release monitoring', () => {
    const msg = sanitizeAlertSummary('Event from 0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef key suiprivkey1abc');
    expect(msg).not.toContain('suiprivkey1abc');
    expect(msg).toContain('0x123456…cdef');
    expect(GLACIER_MAINNET_WATCH_CONFIG.pinnedSuiRevision).toBe('a303423c935923b65499483aaf0a6c53b376cf37');
    expect(GLACIER_MAINNET_WATCH_CONFIG.watchedMoveEvents.length).toBeGreaterThanOrEqual(5);
  });
});
