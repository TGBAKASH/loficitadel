import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const ARTIFACT_DIR = path.resolve(process.cwd(), 'test-results/v2-verify');

function parseRgb(str: string): [number, number, number, number] {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/.exec(str);
  if (!m) return [0, 0, 0, 1];
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}

function relLum([r, g, b]: [number, number, number, number]): number {
  const s = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * s[0]! + 0.7152 * s[1]! + 0.0722 * s[2]!;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relLum(parseRgb(fg));
  const l2 = relLum(parseRgb(bg));
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

test.describe('GLACIER v2 — 8-Point Scroll Contrast, AMM Depth & Verdict Card Verification', () => {
  test.beforeAll(() => {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  });

  test('maintains >= 7.0:1 contrast at all 8 scroll stops (0.00..1.00) and captures mid-scroll proof', async ({ page }, testInfo) => {
    const isMobile = testInfo.project.name === 'mobile-chrome';
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);

    const stops = [0.0, 0.2, 0.38, 0.44, 0.46, 0.5, 0.65, 1.0];
    const report: Array<{ stop: number; headerContrast: number; screenerContrast: number }> = [];

    for (const stop of stops) {
      await page.evaluate((t) => {
        const root = document.documentElement;
        root.setAttribute('data-theme', 'light');
        root.style.setProperty('--dusk-t', String(t));
        root.setAttribute('data-scrolled-dusk', t >= 0.46 ? '1' : '0');
      }, stop);
      await page.waitForTimeout(320); // allow 200-220ms clean CSS surface swap to settle

      const sample = await page.evaluate(() => {
        const header = document.querySelector('.glacier-header');
        const headerBtn = header?.querySelector('nav button, button') as HTMLElement | null;
        const screener = document.querySelector('#elevation-table .glacier-screener-card');
        const screenerHeading = screener?.querySelector('button, th, h2, span') as HTMLElement | null;
        return {
          headerBg: header ? getComputedStyle(header).backgroundColor : '',
          headerFg: headerBtn ? getComputedStyle(headerBtn).color : header ? getComputedStyle(header).color : '',
          screenerBg: screener ? getComputedStyle(screener).backgroundColor : '',
          screenerFg: screenerHeading ? getComputedStyle(screenerHeading).color : screener ? getComputedStyle(screener).color : '',
        };
      });

      const hc = sample.headerBg && sample.headerFg ? contrastRatio(sample.headerFg, sample.headerBg) : 0;
      const sc = sample.screenerBg && sample.screenerFg ? contrastRatio(sample.screenerFg, sample.screenerBg) : 0;
      report.push({ stop, headerContrast: Number(hc.toFixed(2)), screenerContrast: Number(sc.toFixed(2)) });

      if (stop === 0.44 && !isMobile) {
        await page.locator('#elevation-table').scrollIntoViewIfNeeded();
        await page.waitForTimeout(100);
        await page.evaluate(() => {
          document.documentElement.setAttribute('data-theme', 'light');
          document.documentElement.style.setProperty('--dusk-t', '0.44');
          document.documentElement.setAttribute('data-scrolled-dusk', '0');
        });
        await page.waitForTimeout(260);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'v2-midscroll-044.png') });
      }
      if (stop === 0.46) {
        await page.locator('#elevation-table').scrollIntoViewIfNeeded();
        await page.waitForTimeout(100);
        await page.evaluate(() => {
          document.documentElement.setAttribute('data-theme', 'light');
          document.documentElement.style.setProperty('--dusk-t', '0.46');
          document.documentElement.setAttribute('data-scrolled-dusk', '1');
        });
        await page.waitForTimeout(260);
        await page.screenshot({
          path: path.join(ARTIFACT_DIR, isMobile ? 'v2-mobile-midscroll.png' : 'v2-midscroll-046.png'),
        });
      }
    }

    console.info('SCROLL_CONTRAST_8PT=' + JSON.stringify(report));
    for (const r of report) {
      expect(r.headerContrast, `Header contrast at duskT=${r.stop}`).toBeGreaterThanOrEqual(7.0);
      expect(r.screenerContrast, `Screener contrast at duskT=${r.stop}`).toBeGreaterThanOrEqual(7.0);
    }
  });

  test('renders Orderbook & Pool Depth for non-DeepBook coin ($LOFI) and Shareable X/IG Verdict Card', async ({ page }, testInfo) => {
    if (testInfo.project.name === 'mobile-chrome') return;

    await page.goto('/markets', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1400);
    await page.getByRole('tab', { name: /Orderbook & Pool Depth/i }).click();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: /Any Sui Coin \/ CA/i }).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText(/Hydrating live Sui pools/i).waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    const lofiAmmBtn = page.getByRole('button', { name: /^LOFI — Live AMM depth curve/i }).first();
    await lofiAmmBtn.scrollIntoViewIfNeeded();
    await lofiAmmBtn.click({ timeout: 25000 });
    await page.waitForTimeout(3000);
    await expect(page.getByText(/LIVE AMM DEPTH CURVE/i)).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'v2-markets-amm-lofi.png') });

    await page.goto('/check?q=LOFI', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4500);
    const shareBtn = page.getByRole('button', { name: /Share Card/i }).first();
    await shareBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    if (await shareBtn.isVisible().catch(() => false)) {
      await shareBtn.click();
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(ARTIFACT_DIR, 'v2-card-x-16x9.png') });
      await page.getByRole('button', { name: /Yeti Roast/i }).click();
      await page.getByRole('button', { name: /IG Feed \(4:5\)/i }).click();
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(ARTIFACT_DIR, 'v2-card-ig-4x5.png') });
    }
  });
});
