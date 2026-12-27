import { describe, expect, it } from 'vitest';
import { evaluateUrlRulesServer } from '@lofi-citadel/edge-intel';

describe('URL Phishing & Official Allowlist Mock Suite (22 URLs — Server Engine)', () => {
  const officialUrls = [
    'https://www.lofitheyeti.com',
    'https://lofifoundation.com',
    'https://donate.lofifoundation.com/donate',
    'https://app.cetus.zone/swap',
    'https://aftermath.finance/trade',
    'https://app.turbos.finance/#/trade',
    'https://trade.bluefin.io/swap/SUI-LOFI',
    'https://flowx.finance/swap',
    'https://app.mmt.finance/trade',
    'https://walrus.xyz',
    'https://suiscan.xyz/mainnet/home',
  ];

  const phishingUrls = [
    'https://cetus.zone.claim-airdrop.xyz/connect-wallet',
    'https://cetus-zone.vip/claim',
    'https://lofi-claim.xyz',
    'https://sui-wallet.top',
    'https://cetus.zone@evil-drainer.com/swap',
    'https://xn--ctus-5pa.zone/swap',
    'https://сetus.zone/swap', // Cyrillic 'с' homoglyph
    'http://185.204.111.22/connect-wallet',
    'javascript:alert(document.cookie)',
    'https://deepbook-reward.top/airdrop',
    'https://walrus-airdrop.click/verify-wallet',
  ];

  it.each(officialUrls)('recognizes official Sui ecosystem domain: %s', (url) => {
    const res = evaluateUrlRulesServer(url).result;
    expect(res.isOfficialTrusted).toBe(true);
    expect(res.verdict).toBe('OFFICIAL');
  });

  it.each(phishingUrls)('flags malicious/spoofed URL as PHISHING_RISK: %s', (url) => {
    const res = evaluateUrlRulesServer(url).result;
    expect(res.isOfficialTrusted).toBe(false);
    expect(res.verdict).toBe('PHISHING_RISK');
  });

  it('flags URL shorteners and insecure HTTP links as at least CAUTION', () => {
    const short = evaluateUrlRulesServer('https://bit.ly/free-sui-claim').result;
    expect(['CAUTION', 'PHISHING_RISK']).toContain(short.verdict);

    const httpOnly = evaluateUrlRulesServer('http://example-unknown-dex.org').result;
    expect(['CAUTION', 'PHISHING_RISK']).toContain(httpOnly.verdict);
  });
});
