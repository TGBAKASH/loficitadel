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
  test('reports critical/serious WCAG violations across core routes in Light & Dark themes', async ({ page }) => {
    const violationsSummary: Array<{ route: string; theme: string; id: string; impact: string; nodes: number }> = [];

    for (const theme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: 1440, height: 900 });
      for (const r of A11Y_ROUTES) {
        await page.goto(r.path, { waitUntil: 'domcontentloaded' });
        await page.evaluate((t) => {
          document.documentElement.setAttribute('data-theme', t);
          if (t === 'dark') {
            document.documentElement.setAttribute('data-scrolled-dusk', '1');
            document.documentElement.style.setProperty('--dusk-t', '1');
          } else {
            document.documentElement.setAttribute('data-scrolled-dusk', '0');
            document.documentElement.style.setProperty('--dusk-t', '0');
          }
        }, theme);
        await page.waitForTimeout(1100);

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
    }

    if (violationsSummary.length > 0) {
      console.info('AXE_VIOLATIONS_JSON=' + JSON.stringify(violationsSummary));
    }
    const critical = violationsSummary.filter((v) => v.impact === 'critical');
    expect(critical, `Critical WCAG violations: ${JSON.stringify(critical)}`).toEqual([]);
  });
});
