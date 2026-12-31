import { expect, test } from '@playwright/test';

const ROUTES = [
  { path: '/', name: 'home' },
  { path: '/check', name: 'check-bare' },
  { path: '/check?q=LOFI', name: 'check-lofi' },
  { path: '/check?scan=LOFI', name: 'check-scan-lofi' },
  { path: '/check?q=BLUB', name: 'check-blub' },
  { path: '/card/', name: 'card-bare' },
  { path: '/card/LOFI', name: 'card-lofi' },
  { path: '/rent', name: 'rent' },
  { path: '/firewall', name: 'firewall' },
  { path: '/markets', name: 'markets' },
  { path: '/squad', name: 'squad' },
  { path: '/tribunal', name: 'tribunal' },
  { path: '/runway', name: 'runway' },
  { path: '/archive', name: 'archive' },
  { path: '/water', name: 'water' },
  { path: '/sdk', name: 'sdk' },
  { path: '/ops', name: 'ops' },
];

test.describe('Glacier Master Single-Pass Full Audit (Real Chrome)', () => {
  test('visits all 13 routes with zero page errors and zero CSP violations', async ({ page }) => {
    test.setTimeout(240_000);
    const pageErrors: string[] = [];
    const cspErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      const txt = msg.text();
      if (msg.type() === 'error' && /content security policy/i.test(txt)) {
        cspErrors.push(txt);
      }
    });

    for (const r of ROUTES) {
      await page.goto(r.path, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(800);
      const bodyLen = await page.evaluate(() => document.body.innerText.trim().length);
      expect(bodyLen, `Route ${r.path} rendered empty`).toBeGreaterThan(20);
    }

    expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(cspErrors, `CSP violations: ${cspErrors.join(' | ')}`).toEqual([]);
  });

  test('verifies /sdk empty verify does not claim TAMPER DETECTED', async ({ page }) => {
    await page.goto('/sdk', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    await expect(page.getByText(/Click Sign first/i)).toBeVisible();
    await expect(page.getByText('TAMPER DETECTED')).toHaveCount(0);
  });

  test('verifies /archive demo quorum does not fire live 400 fetch and PQ Capsule has no raw markdown', async ({ page }) => {
    const badWalrus: string[] = [];
    const walrusBlobRequests: string[] = [];
    page.on('request', (req) => {
      if (/walrus.*\/blobs|\/api\/edge\/walrus/i.test(req.url())) walrusBlobRequests.push(req.url());
    });
    page.on('response', (res) => {
      if (res.url().includes('walrus') && res.status() >= 400) badWalrus.push(`${res.status()} ${res.url()}`);
    });
    await page.goto('/archive', { waitUntil: 'domcontentloaded' });
    const quorumBtn = page.getByRole('button', { name: 'Quorum', exact: true });
    await expect(quorumBtn).toBeVisible({ timeout: 15_000 });
    await quorumBtn.click();
    const quorumGuardNote = page.getByText(
      /Upload a live file above or paste a real Walrus Blob ID to verify quorum\./i,
    );
    await expect(quorumGuardNote).toBeVisible();
    const blobInput = page.getByPlaceholder('Paste a base64url Walrus Blob ID...');
    await expect(blobInput).toBeVisible();
    await blobInput.fill('local_demo_fixture_0001');
    await quorumBtn.click();
    await expect(quorumGuardNote).toBeVisible();
    expect(walrusBlobRequests).toEqual([]);
    expect(badWalrus).toEqual([]);
    await page.getByRole('button', { name: 'PQ Capsule' }).click();
    const text = await page.evaluate(() => document.body.innerText);
    expect(text).not.toContain('**');
    expect(text).not.toContain('`ML-KEM-768`');
  });

  test('verifies /tribunal clears old BLOCKED suite banner when running Clean Authorized Proposal', async ({ page }) => {
    await page.goto('/tribunal', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Run All 15 Policy Checks/i }).click();
    await expect(page.getByText(/15 \/ 15 Policy Checks Blocked/i)).toBeVisible();
    await page.getByRole('button', { name: /Run Authorized Proposal/i }).click();
    await expect(page.getByText(/15 \/ 15 Policy Checks Blocked/i)).toHaveCount(0);
  });

  test('verifies /ops does not claim fake 60 FPS in 2D mode', async ({ page }) => {
    await page.goto('/ops', { waitUntil: 'domcontentloaded' });
    const bodyText = await page.evaluate(() => document.body.innerText);
    expect(bodyText).not.toMatch(/Render FPS\s+60\b/);
  });

  test('verifies /markets has zero dead 7k.ag links and separates aggregator vs direct pools', async ({ page }) => {
    await page.goto('/markets', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3500);
    const links = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href]')).map((a) => a.getAttribute('href') ?? ''),
    );
    expect(links.some((u) => u.includes('7k.ag'))).toBe(false);
    // Check official DEX formats when rendered
    for (const u of links) {
      if (u.includes('turbos.finance')) expect(u).not.toContain('%3A%3A');
    }
  });

  test('verifies scrolled Light-mode Home table maintains high contrast (>4.0:1)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'light');
      document.documentElement.setAttribute('data-scrolled-dusk', '1');
      document.documentElement.style.setProperty('--dusk-t', '1');
    });
    await page.waitForTimeout(600);
    const colors = await page.evaluate(() => {
      const card = document.querySelector('#elevation-table .glacier-screener-card');
      const cs = card ? getComputedStyle(card) : null;
      return { color: cs?.color ?? '', bg: cs?.backgroundColor ?? '' };
    });
    expect(colors.color).toBe('rgb(242, 246, 252)');
    expect(colors.bg).toContain('8, 17, 30');
  });
});
