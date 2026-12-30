import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const A11Y_ROUTES = [
  { path: '/', label: 'home' },
  { path: '/check?q=LOFI', label: 'check-lofi' },
  { path: '/markets', label: 'markets' },
  { path: '/rent', label: 'rent' },
  { path: '/firewall', label: 'firewall' },
  { path: '/tribunal', label: 'tribunal' },
  { path: '/ops', label: 'ops' },
];

test.describe('GLACIER Accessibility & WCAG 2.1 AA Audit (axe-core, 100% local)', () => {
  test.use({ reducedMotion: 'reduce' });
  for (const theme of ['light', 'dark'] as const) {
    test(`reports critical/serious WCAG violations across core routes (${theme} theme)`, async ({ page }) => {
      const violationsSummary: Array<{ route: string; theme: string; id: string; impact: string; nodes: number }> = [];
      let seededOrigin = false;
      for (const r of A11Y_ROUTES) {
        // Persist theme in localStorage before React initializes so app state matches DOM theme cleanly,
        // and preserve each Playwright project's configured viewport (1440×900 desktop / 390×844 mobile).
        await page.goto(r.path, { waitUntil: 'domcontentloaded' });
        const neededReload = await page.evaluate((t) => {
          const prev = window.localStorage.getItem('glacier-theme-v1');
          try {
            window.localStorage.setItem('glacier-theme-v1', t);
          } catch {
            // ignore storage errors
          }
          document.documentElement.setAttribute('data-theme', t);
          document.documentElement.setAttribute('data-scrolled-dusk', t === 'dark' ? '1' : '0');
          document.documentElement.style.setProperty('--dusk-t', t === 'dark' ? '1' : '0');
          return prev !== t;
        }, theme);
        if (!seededOrigin && neededReload) {
          seededOrigin = true;
          await page.reload({ waitUntil: 'domcontentloaded' });
        } else {
          seededOrigin = true;
        }
        // Wait for boot splash fade-out + finite entrance animations so axe never samples mid-transition opacity.
        await page.locator('#boot-loader').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(900);
        await page.evaluate(async () => {
          if (document.fonts?.ready) {
            await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
          }
          const finite = document
            .getAnimations()
            .filter((a) => a.effect?.getTiming().iterations !== Infinity);
          await Promise.race([
            Promise.allSettled(finite.map((a) => a.finished)),
            new Promise((r) => setTimeout(r, 1200)),
          ]);
        });

        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa'])
          .exclude('canvas')
          .analyze();

        for (const v of results.violations) {
          if (v.impact === 'critical' || v.impact === 'serious') {
            violationsSummary.push({
              route: r.label,
              theme,
              id: v.id,
              impact: v.impact,
              nodes: v.nodes.length,
            });
            if (process.env.AXE_VERBOSE === '1') {
              console.info(
                `AXE_DETAIL ${r.label} [${theme}] ${v.id} (${v.nodes.length}): ` +
                  JSON.stringify(
                    v.nodes.slice(0, 6).map((n) => ({
                      target: n.target,
                      html: n.html.slice(0, 140),
                      msg: (n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 160),
                    })),
                  ),
              );
            }
          }
        }
      }

      if (violationsSummary.length > 0) {
        console.info('AXE_VIOLATIONS_JSON=' + JSON.stringify(violationsSummary));
      }
      const critical = violationsSummary.filter((v) => v.impact === 'critical');
      const seriousContrast = violationsSummary.filter((v) => v.impact === 'serious' && v.id === 'color-contrast');
      expect(critical, `Critical WCAG violations: ${JSON.stringify(critical)}`).toEqual([]);
      expect(seriousContrast, `Serious WCAG color-contrast violations: ${JSON.stringify(seriousContrast)}`).toEqual([]);
    });
  }
});
