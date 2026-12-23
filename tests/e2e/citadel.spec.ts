import { expect, test, type Page } from '@playwright/test';

async function attachErrorCollectors(page: Page) {
  const errors: string[] = [];
  const failed404: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (res) => {
    if (res.status() === 404 && !res.url().includes('fonts.') && !res.url().includes('entrance_poster')) {
      failed404.push(res.url());
    }
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (
        !text.includes('fonts.googleapis') &&
        !text.includes('fonts.gstatic') &&
        !text.includes('Failed to load resource')
      ) {
        errors.push(`console.error: ${text}`);
      }
    }
  });
  return { errors, failed404 };
}

async function openNav(page: Page, isMobile: boolean, label: string) {
  if (isMobile) {
    const openMenu = page.getByRole('button', { name: 'Open navigation menu' });
    if (await openMenu.isVisible().catch(() => false)) {
      await openMenu.click();
      await page.waitForTimeout(220);
    }
  }
  await page.getByRole('navigation', { name: 'Citadel Districts' }).getByRole('button', { name: label, exact: true }).click();
  await page.waitForTimeout(450);
}

test.describe('LOFI CITADEL Ambrel Shell & Yeti Runway E2E', () => {
  test('overview, yeti runway carousel, lightbox pins & AI squad', async ({ page }, testInfo) => {
    const { errors, failed404 } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name.includes('mobile');
    const prefix = isMobile ? 'mobile-' : '';

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#boot-loader').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(350);

    // Overview dashboard loads with zero lag & clear guidance
    await expect(page.getByText('Core Purpose')).toBeVisible();
    await expect(page.getByText('Guide & Platform Overview')).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}01-overview.png` });

    // Switch guide tab
    await page.getByRole('tab', { name: 'How to start' }).click();
    await expect(page.getByText('1. Scan a token or wallet')).toBeVisible();

    // Flagship Yeti Runway ("Try the Look" 3D ring)
    await openNav(page, isMobile, 'Yeti Runway');
    await expect(page.getByText('Try the Look.')).toBeVisible();
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `test-results/${prefix}02-runway.png` });

    // Click Next arrow & inspect front look pins popup
    await page.getByRole('button', { name: 'Next look' }).click();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: /Inspect pins for/i }).click({ timeout: 10000 });
    await expect(page.getByRole('dialog', { name: /Inspect /i })).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/${prefix}02b-runway-pins.png` });
    await page.getByRole('button', { name: 'Close look inspector' }).click();

    // Equip full look & open Loadout Bag
    await page.getByRole('button', { name: 'Equip full look' }).click();
    await page.getByRole('button', { name: 'Open loadout bag' }).click();
    await expect(page.getByRole('dialog', { name: 'Saved Yeti Loadout Bag' })).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}02c-runway-bag.png` });
    await page.keyboard.press('Escape');

    // Redesigned AI Squad (Page 2)
    await openNav(page, isMobile, 'AI Squad');
    await expect(page.getByText('5-Agent Verification Squad')).toBeVisible();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `test-results/${prefix}03-squad.png` });

    await page.getByRole('button', { name: /Test Rug Veto/i }).click();
    await page.waitForTimeout(900);
    await page.getByRole('button', { name: /Simulate Tamper/i }).click();
    await expect(page.getByText(/TAMPER CAUGHT/i)).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}03b-squad-tamper.png` });

    // Yeti Tribunal Red-Team Arena (15-attack suite + enclave honesty badge + Cycles renders)
    await page.getByRole('button', { name: 'Red-Team Arena' }).click();
    await expect(page.getByText(/ENCLAVE-READY SOURCE/i)).toBeVisible();
    await page.getByRole('button', { name: /Run All 15 Attacks/i }).click();
    await expect(page.getByText(/15 \/ 15 Attacks Deterministically Blocked/i)).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}03c-tribunal-arena.png` });

    expect(failed404).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('ecosystem workspaces: Walrus, Security Shield, DeepBook, Clean Water, Ops', async ({ page }, testInfo) => {
    const { errors, failed404 } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name.includes('mobile');
    const prefix = isMobile ? 'mobile-' : '';

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);

    await openNav(page, isMobile, 'Walrus Storage');
    await expect(page.getByText('3D Walrus Archive')).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}04-walrus.png` });

    await openNav(page, isMobile, 'Security Shield');
    await expect(page.getByText(/Sui Incinerator & Storage-Rebate Reclaimer/i)).toBeVisible();
    await expect(page.getByText('Paste Address (Read-Only)')).toBeVisible();
    await expect(page.getByText('Connect Wallet & Claim')).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(page.getByText(/Empty Zero-Balance Coins/i)).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}05a-rebate-cleaner.png` });

    // Universal URL phishing check (100% client-side, zero network SSRF)
    await page.getByRole('button', { name: 'Fake Cetus Phish URL' }).click();
    await expect(page.getByText(/PHISHING RISK/i)).toBeVisible();

    // Switch to live Sui Testnet Guardrail Vault tab and verify validator enforcement
    await page.getByRole('button', { name: 'Guardrail Vault' }).click();
    await expect(page.getByText(/On-Chain Guardrail Policy/i)).toBeVisible();
    await page.getByRole('button', { name: /Test Valid \(0\.10 SUI\)/i }).click();
    await expect(page.getByText(/VALIDATOR: SUCCESS/i)).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /Try Rogue AI \(5\.00 SUI\)/i }).click();
    await expect(page.getByText(/ESpendCapExceeded/i)).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /Verify Our Deployer Caps/i }).click();
    await expect(page.getByText(/UpgradeCap\(s\)/i)).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: `test-results/${prefix}05-guardrail-vault.png` });

    // Switch to Deep Scan v2 tab
    await page.getByRole('button', { name: 'Deep Scan v2' }).click();
    await expect(page.getByText(/AEGIS v2 — Deep Coin & Honeypot Scanner/i)).toBeVisible();
    await page.waitForTimeout(3200);
    await expect(page.getByText(/Live Round-Trip Honeypot Simulator/i)).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}05-shield.png`, fullPage: false });

    // Switch to Hot-Cap Shield tab and capture real UpgradeCap detections on Testnet deployer
    await page.getByRole('button', { name: 'Hot-Cap Shield' }).click();
    await expect(page.getByText(/Exposed Hot-Wallet Authority Caps/i)).toBeVisible();
    await page.waitForTimeout(2200);
    await page.screenshot({ path: `test-results/${prefix}05b-shield-hotcaps.png` });

    // Expand Advanced drawer -> Tx Firewall and verify spoofed drainer triggers DENY policy
    await page.getByRole('button', { name: /Advanced/i }).click();
    await page.getByRole('button', { name: 'Tx Firewall' }).click();
    await page.getByRole('button', { name: /Test Spoofed Drainer/i }).click();
    await expect(page.getByText(/DENY · Risk/i)).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}05c-shield-firewall.png` });

    await openNav(page, isMobile, 'DeepBook Market');
    await expect(page.getByText('Live Sui Swap Router & DeepBook Terminal')).toBeVisible();
    await expect(page.getByText(/Surplus Proof & MEV \/ Slippage Advisor/i)).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /Measure Slippage Curve/i }).click();
    await expect(page.getByText(/0\.2×/i)).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `test-results/${prefix}06-deepbook.png` });

    await openNav(page, isMobile, 'Clean Water');
    await expect(page.getByText('The Wellspring')).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}07-wellspring.png` });

    if (!isMobile) {
      await openNav(page, isMobile, 'Photo Studio');
      await expect(page.getByText(/Flurry/i).first()).toBeVisible();
      await openNav(page, isMobile, 'Arena Duels');
      await expect(page.getByText('Glacial Trials 3D Arena')).toBeVisible();
      await openNav(page, isMobile, 'SDK Hub');
      await expect(page.getByText(/YETI SHIELD A\+/i)).toBeVisible();
      await openNav(page, isMobile, 'Ops Console');
      await expect(page.getByText(/Ops|Isolation|Security & Telemetry/i).first()).toBeVisible();
      await page.screenshot({ path: 'test-results/08-ops.png' });
    }

    expect(failed404).toEqual([]);
    expect(errors).toEqual([]);
  });
});
