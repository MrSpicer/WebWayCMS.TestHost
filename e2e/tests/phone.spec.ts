import { expect, test } from '@playwright/test';

import { open } from '../support/helpers';
import { allSites, publicOrigin } from '../support/sites';

// The public pages at phone size (the `phone` project): nothing wider than the screen, a menu that opens and leads
// somewhere, and images that load.

for (const site of allSites) {
  test(`${site.name} fits a phone`, async ({ page }) => {
    const base = publicOrigin(site);
    const urls = [...site.cultures.map((c, i) => (i === 0 ? '/' : `/${c}`)), ...site.pages];
    for (const url of urls) {
      await open(page, base + url);
      const { content, screen } = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, screen: window.innerWidth }));
      expect(content, `width of ${url}`).toBeLessThanOrEqual(screen);
      for (const image of await page.locator('main img').all()) {
        await image.scrollIntoViewIfNeeded();
        await expect(image, `an image on ${url}`).toHaveJSProperty('complete', true);
        expect(await image.evaluate((i) => (i as HTMLImageElement).naturalWidth), `an image on ${url}`).toBeGreaterThan(0);
      }
    }
  });

  test(`the menu of ${site.name} opens and leads to a page`, async ({ page }) => {
    await open(page, publicOrigin(site));
    // The themes use <details>; the unthemed site has the host's Bootstrap navbar.
    const link = page.locator('header a:visible, nav a:visible').filter({ hasText: /^(Stories|Help|Company|Launch Week)$/i });
    await expect(link).toHaveCount(0);
    await (site.publicTheme ? page.getByTestId('site-menu').locator('summary') : page.locator('.navbar-toggler')).click();
    await link.first().click();
    await expect(page).toHaveURL(publicOrigin(site) + site.pages[0]);
  });
}
