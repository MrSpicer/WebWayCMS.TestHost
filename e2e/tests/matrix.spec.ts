import { expect, test, type Page } from '@playwright/test';

import { open } from '../support/helpers';
import { allSites, ISOLATED, MINIMAL, origin, publicOrigin, RENDERING, WEB, type SiteInfo } from '../support/sites';

// Every site, on every host that serves it, in each of its public languages: the right content, language and theme, and
// nothing of another site. A new site is covered by its record in support/sites.ts.

const hostNames: Record<string, string> = { [WEB]: 'admin host', [RENDERING]: 'rendering-only host', [MINIMAL]: 'minimal host', [ISOLATED]: 'isolated host' };

/** The path of a page in a language, as the page's own head gives it (a translation may have its own slug). */
async function pathIn(page: Page, culture: string): Promise<string> {
  const href = await page.locator(`head link[hreflang="${culture}"]`).getAttribute('href');
  return new URL(href!).pathname;
}

async function expectThisSite(page: Page, site: SiteInfo, host: string, culture: string): Promise<void> {
  expect((await page.locator('html').getAttribute('lang'))!.toLowerCase()).toBe(culture);
  // The minimal host ignores public themes.
  const theme = host === MINIMAL ? null : site.publicTheme?.toLowerCase() ?? null;
  expect(await page.locator('body').getAttribute('data-theme')).toBe(theme);

  const html = await page.content();
  for (const other of allSites.filter((s) => s !== site)) {
    expect(html, `text of ${other.name}`).not.toContain(other.homeText);
    if (other.publicTheme) expect(html, `assets of ${other.name}`).not.toContain(`Theme.${other.publicTheme}/`);
  }
}

for (const site of allSites) {
  for (const host of site.servedBy) {
    for (const culture of site.cultures) {
      test(`${site.name} on the ${hostNames[host]} in ${culture}`, async ({ page }) => {
        const problems: string[] = [];
        page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
        page.on('pageerror', (error) => problems.push(error.message));
        page.on('response', (response) => response.status() >= 400 && problems.push(`${response.status()} ${response.url()}`));
        const base = origin(site.publicHost, host);

        await open(page, culture === site.cultures[0] ? `${base}/` : `${base}/${culture}`);
        await expectThisSite(page, site, host, culture);
        await expect(page.locator('nav a').first()).toBeAttached();
        if (culture === site.cultures[0]) await expect(page.locator('main')).toContainText(site.homeText);

        for (const path of site.pages) {
          await open(page, `${base}${path}`);
          if (culture !== site.cultures[0]) await open(page, base + (await pathIn(page, culture)));
          await expectThisSite(page, site, host, culture);
          await expect(page.locator('main')).not.toBeEmpty();
        }
        expect(problems).toEqual([]);
      });
    }
  }

  test(`the pages of the other sites are not found on ${site.name}`, async ({ request }) => {
    for (const other of allSites.filter((s) => s !== site))
      for (const path of other.pages.filter((p) => !site.pages.includes(p)))
        expect((await request.get(publicOrigin(site) + path)).status(), `${other.name} ${path}`).toBe(404);
  });
}
