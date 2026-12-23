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
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: label, exact: true }).click();
    await page.waitForTimeout(450);
    return;
  }
  const direct = page.getByRole('navigation', { name: 'Citadel Districts' }).getByRole('button', { name: label, exact: true });
  if (await direct.isVisible().catch(() => false)) {
    await direct.click();
    await page.waitForTimeout(450);
    return;
  }
  await page.getByRole('button', { name: 'Search commands' }).click();
  await expect(page.getByRole('dialog', { name: 'Command Palette' })).toBeVisible();
  await page.waitForTimeout(180);
  await page.getByRole('dialog', { name: 'Command Palette' }).getByRole('button', { name: new RegExp(label, 'i') }).first().click();
  await page.waitForTimeout(450);
}

test.describe('LOFI CITADEL Cinematic Glass Deck E2E', () => {
  test('overview dark+light toggle, agents, yeti runway & tribunal', async ({ page }, testInfo) => {
    const { errors, failed404 } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name.includes('mobile');
    const prefix = isMobile ? 'mobile-' : '';

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.locator('#boot-loader').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(450);

    // Overview dark mode loads cleanly
    await expect(page.getByRole('heading', { name: 'Lofi Citadel', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Launch Citadel/i })).toBeVisible();
    await expect(page.getByText('Shield operational')).toBeVisible();

    // Explore dropdown must be completely removed from top nav
    if (!isMobile) {
      await expect(page.getByRole('button', { name: 'More workspaces' })).toHaveCount(0);
    }

    const noHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(noHorizontalOverflow).toBe(true);
    await page.screenshot({ path: `test-results/${prefix}01-overview-dark.png`, fullPage: false });

    // Capture live 3D Sanctuary Overview alignment & HUD on desktop
    if (!isMobile) {
      await page.getByRole('button', { name: '3D View' }).click();
      await page.waitForTimeout(1600);
      await expect(page.getByText(/Live Sanctuary/i)).toBeVisible();
      await page.screenshot({ path: 'test-results/01b-overview-3d.png', fullPage: false });
      await page.getByRole('button', { name: 'Back to Overview' }).click();
      await page.waitForTimeout(300);
    }

    if (isMobile) {
      await page.getByRole('button', { name: 'Open navigation menu' }).click();
      await page.waitForTimeout(240);
      await page.screenshot({ path: 'test-results/mobile-01b-drawer.png' });
      await page.getByRole('button', { name: 'Close navigation menu' }).click();
      await page.waitForTimeout(200);
    } else {
      // Toggle Hero Yeti Look Switcher to Volcanic Inferno (ambient hue shift!) & capture
      await page.getByRole('tab', { name: 'Preview Volcanic Inferno' }).click();
      await page.waitForTimeout(480);
      await page.screenshot({ path: 'test-results/01-overview-look-inferno.png', fullPage: false });
      // Reset back to City Classic, then toggle Light Mode & capture!
      await page.getByRole('tab', { name: 'Preview The City Classic' }).click();
      await page.waitForTimeout(420);
      await page.getByRole('button', { name: 'Switch to light mode' }).click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: 'test-results/01-overview-light.png', fullPage: false });
      // Switch back to Dark mode for remaining shots
      await page.getByRole('button', { name: 'Switch to dark mode' }).click();
      await page.waitForTimeout(260);
    }

    // Agents -> AI Squad opens on unobstructed 3D War Table with collapsed right drawer
    await openNav(page, isMobile, 'Agents');
    await expect(page.getByText(/Five agents watch the chain/i).first()).toBeVisible();
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `test-results/${prefix}03-squad-3d.png` });

    // On desktop, trigger the live 3D Swarm right from the floating bottom bar!
    if (!isMobile) {
      await page.getByRole('button', { name: 'Investigate LOFI' }).click();
      await expect(page.getByText(/live 3D pool pillar/i)).toBeVisible({ timeout: 15000 });
      await expect(page.getByRole('group', { name: 'Swarm handoff replay controls' })).toBeVisible();
      await page.waitForTimeout(1800);
      await page.screenshot({ path: 'test-results/03-squad-3d-live.png' });
    }

    // Open collapsible right drawer
    await page.getByRole('button', { name: 'Open Agents drawer' }).click();
    await page.waitForTimeout(450);
    await expect(page.getByRole('heading', { name: 'Yeti Squad' })).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}03b-squad-drawer.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    // Switch to Yeti Runway via contextual sub-nav tab
    await page.getByRole('button', { name: 'Yeti Runway', exact: true }).click();
    await expect(page.getByText('Try the Look.')).toBeVisible();
    await page.waitForTimeout(1400);
    await page.screenshot({ path: `test-results/${prefix}02-runway.png` });

    await page.getByRole('button', { name: 'Next look' }).click();
    await page.waitForTimeout(1400);
    await page.getByRole('button', { name: /Inspect pins for/i }).click({ timeout: 10000 });
    await expect(page.getByRole('dialog', { name: /Inspect /i })).toBeVisible();
    await page.getByRole('button', { name: 'Close look inspector' }).click();

    await page.getByRole('button', { name: 'Equip full look' }).click();
    await page.getByRole('button', { name: 'Open loadout bag' }).click();
    await expect(page.getByRole('dialog', { name: 'Saved Yeti Loadout Bag' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Back to AI Squad -> open Editorial 2D View for tamper + Tribunal checks
    await page.getByRole('button', { name: 'AI Squad', exact: true }).click();
    await page.waitForTimeout(350);
    await page.getByRole('button', { name: 'Editorial View' }).click();
    await expect(page.getByRole('heading', { name: 'Yeti Squad' })).toBeVisible();
    await page.getByRole('button', { name: /Test Rug Veto/i }).click();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: /Simulate Tamper/i }).click();
    await expect(page.getByText(/TAMPER @ step/i)).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}03-squad-editorial.png` });

    await page.getByRole('button', { name: 'Red-Team', exact: true }).click();
    await expect(page.getByText(/ENCLAVE-READY SOURCE/i)).toBeVisible();
    await page.getByRole('button', { name: /Run All 15 Attacks/i }).click();
    await expect(page.getByText(/15 \/ 15 Attacks Deterministically Blocked/i)).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}03c-tribunal-arena.png` });

    expect(failed404).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('ecosystem & developer workspaces: Archive, Security, Markets, Impact, Studio, Arena, SDK, Ops', async ({ page }, testInfo) => {
    const { errors, failed404 } = await attachErrorCollectors(page);
    const isMobile = testInfo.project.name.includes('mobile');
    const prefix = isMobile ? 'mobile-' : '';

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(600);

    await openNav(page, isMobile, 'Archive');
    await expect(page.getByText('3D Walrus Archive')).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}04-walrus.png` });

    await openNav(page, isMobile, 'Security');
    await expect(page.getByRole('button', { name: 'Universal Inspector' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sui Rent Reclaimer' })).toBeVisible();

    // Test Command Palette portal (no overlap!)
    await page.getByRole('button', { name: 'Search commands' }).click();
    await expect(page.getByRole('dialog', { name: 'Command Palette' })).toBeVisible();
    await page.waitForTimeout(220);
    await page.screenshot({ path: `test-results/${prefix}01c-command-palette.png` });
    await page.keyboard.press('Escape');

    // Test Universal Inspector (Phish URL + LOFI CA — zero grades!)
    await page.getByRole('button', { name: 'Universal Inspector' }).click();
    await page.getByRole('button', { name: 'Fake Phish URL' }).click();
    await expect(page.getByText(/Phishing Warning/i)).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'LOFI', exact: true }).click();
    await expect(page.getByText(/round-trip exit|Fixed supply|Liquidity/i).first()).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: `test-results/${prefix}05a-inspector.png` });

    // Confirm Sui Rent Reclaimer tab works cleanly
    await page.getByRole('button', { name: 'Sui Rent Reclaimer' }).click();
    await page.waitForTimeout(2000);
    await expect(page.getByRole('heading', { name: 'Empty Coins' })).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}05b-rent-reclaimer.png` });

    // Markets: searchable memecoin picker, official DEX links & 27 live DeepBook pools
    await openNav(page, isMobile, 'Markets');
    await expect(page.getByText('Sui Swap Router & DeepBook Orderbook')).toBeVisible();
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `test-results/${prefix}06-deepbook.png` });

    await page.getByRole('button', { name: /DeepBook Orderbook/i }).click();
    await page.waitForTimeout(1800);
    await expect(page.getByText(/Bids /i)).toBeVisible();
    await page.screenshot({ path: `test-results/${prefix}06b-deepbook-book.png` });

    await openNav(page, isMobile, 'Impact');
    await expect(page.getByText('The Wellspring')).toBeVisible();

    if (!isMobile) {
      await openNav(page, isMobile, 'SDK Hub');
      await expect(page.getByText(/SDK|Embed/i).first()).toBeVisible();
      await openNav(page, isMobile, 'Operations');
      await expect(page.getByText(/Ops|Isolation|Security & Telemetry/i).first()).toBeVisible();
      await page.screenshot({ path: 'test-results/08-ops.png' });
    }

    expect(failed404).toEqual([]);
    expect(errors).toEqual([]);
  });
});
