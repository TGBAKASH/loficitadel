import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditWebsiteUrlServer } from '@lofi-citadel/edge-intel';

afterEach(() => {
  vi.restoreAllMocks();
});

function makeFetchRouter(handlers: {
  allowlist?: string[];
  blocklist?: string[];
  rdap?: (url: string) => Response;
  crt?: (url: string) => Response;
}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const u = String(input);
    if (u.includes('/allowlists/domain-list.json')) {
      return new Response(JSON.stringify(handlers.allowlist ?? ['app.cetus.zone']), { status: 200 });
    }
    if (u.includes('/blocklists/domain-list.json')) {
      return new Response(JSON.stringify(handlers.blocklist ?? ['evil-drain.example']), { status: 200 });
    }
    if (u.startsWith('https://rdap.org/domain/')) {
      return handlers.rdap ? handlers.rdap(u) : new Response('{}', { status: 404 });
    }
    if (u.startsWith('https://crt.sh/')) {
      return handlers.crt ? handlers.crt(u) : new Response('[]', { status: 200 });
    }
    return new Response('unexpected_host', { status: 500 });
  });
}

describe('Server-side URL Intelligence (urlAuditServer.ts — all live branches)', () => {
  it('flags official MystenLabs/wallet_blocklist hit as PHISHING_RISK with proofUrl', async () => {
    makeFetchRouter({ blocklist: ['fresh-scam-site.org'] });
    const rep = await auditWebsiteUrlServer('https://fresh-scam-site.org', { liveIntel: true });
    expect(rep.verdict).toBe('PHISHING_RISK');
    expect(rep.intelSources.mystenBlocklist).toBe('LIVE_HIT');
    expect(rep.findings.some((f) => f.id === 'mysten-blocklist-hit' && f.proofUrl?.includes('wallet_blocklist'))).toBe(true);
  });

  it('flags brand-new RDAP domain (<7 days old) as PHISHING_RISK with rdap.org proof', async () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
    makeFetchRouter({
      blocklist: [],
      rdap: () =>
        new Response(
          JSON.stringify({ events: [{ eventAction: 'registration', eventDate: twoDaysAgo }] }),
          { status: 200 },
        ),
    });
    const rep = await auditWebsiteUrlServer('https://brandnew-clean-name.org', { liveIntel: true });
    expect(rep.verdict).toBe('PHISHING_RISK');
    expect(rep.intelSources.rdapDomainAgeDays).toBeLessThan(7);
    expect(rep.findings.some((f) => f.id === 'rdap-ultra-new')).toBe(true);
  });

  it('warns on recently registered RDAP domain (15 days) and fresh CT certificate', async () => {
    const fifteenDaysAgo = new Date(Date.now() - 15 * 86_400_000).toISOString();
    const oneDayAgo = new Date(Date.now() - 86_400_000).toISOString();
    makeFetchRouter({
      blocklist: [],
      rdap: () =>
        new Response(
          JSON.stringify({ events: [{ eventAction: 'registration', eventDate: fifteenDaysAgo }] }),
          { status: 200 },
        ),
      crt: () => new Response(JSON.stringify([{ not_before: oneDayAgo }]), { status: 200 }),
    });
    const rep = await auditWebsiteUrlServer('https://young-portal-example.com', { liveIntel: true });
    expect(rep.intelSources.rdapDomainAgeDays).toBeGreaterThanOrEqual(14);
    expect(rep.intelSources.ctCertAgeDays).toBeLessThan(7);
    expect(rep.findings.some((f) => f.id === 'rdap-young')).toBe(true);
    expect(rep.findings.some((f) => f.id === 'ct-fresh-cert')).toBe(true);
  });

  it('blocks SSRF HTTP/localhost redirects in RDAP lookup safely', async () => {
    const spy = makeFetchRouter({
      blocklist: [],
      rdap: () => new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1:8080/internal' } }),
    });
    const rep = await auditWebsiteUrlServer('https://ssrf-redirect-test.com', { liveIntel: true });
    expect(rep.intelSources.rdapDomainAgeDays).toBeNull();
    expect(spy.mock.calls.some(([u]) => String(u).includes('127.0.0.1'))).toBe(false);
  });

  it('always attaches compromisedFrontendGuard even on OFFICIAL allowlisted domains', async () => {
    makeFetchRouter({ allowlist: ['app.cetus.zone'], blocklist: [] });
    const rep = await auditWebsiteUrlServer('https://app.cetus.zone', { liveIntel: true });
    expect(rep.verdict).toBe('OFFICIAL');
    expect(rep.compromisedFrontendGuard).toMatch(/DNS\/CDN hijacks|Pre-Sign Firewall/i);
  });

  it('blocks DNS-rebinding/metadata RDAP redirects and oversized responses safely', async () => {
    const spy = makeFetchRouter({
      blocklist: [],
      rdap: () => new Response(null, { status: 302, headers: { Location: 'https://127.0.0.1.nip.io/domain/x' } }),
      crt: () => new Response('x'.repeat(600 * 1024), { status: 200 }),
    });
    const rep = await auditWebsiteUrlServer('https://rebinding-check.example', { liveIntel: true });
    expect(rep.intelSources.rdapDomainAgeDays).toBeNull();
    expect(rep.intelSources.ctCertAgeDays).toBeNull();
    expect(spy.mock.calls.some(([u]) => String(u).includes('nip.io'))).toBe(false);
  });

  it('blocks trailing-dot FQDN SSRF bypasses in RDAP redirects', async () => {
    const spy = makeFetchRouter({
      blocklist: [],
      rdap: () => new Response(null, { status: 302, headers: { Location: 'https://127.0.0.1.nip.io./domain/x' } }),
    });
    const rep = await auditWebsiteUrlServer('https://trailing-dot-check.example', { liveIntel: true });
    expect(rep.intelSources.rdapDomainAgeDays).toBeNull();
    expect(spy.mock.calls.some(([u]) => String(u).includes('nip.io'))).toBe(false);
    const direct = await auditWebsiteUrlServer('https://127.0.0.1.nip.io./login', { liveIntel: true });
    expect(direct.verdict).toBe('CAUTION');
    expect(direct.findings.some((f) => f.id === 'local-or-rebinding-host')).toBe(true);
    expect(direct.intelSources.rdapDomainAgeDays).toBeNull();
  });
});
