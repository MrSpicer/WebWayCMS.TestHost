import { expect, test } from '@playwright/test';

import { open, zone, zoneItems } from '../support/helpers';
import { SiteSeed } from '../support/seed';
import { publicOrigin, sites } from '../support/sites';

// The campaign site has no theme, so its pages use the host's _Layout: brand link, a RouteNavigation navbar built from the
// route table (published pages are named after their title; [CmsRoute] attributes carry their NavigationName), and the
// Footer layout zone, seeded with FaqCount. The code pages are the same.
const seed = new SiteSeed('campaign');
test.use({ baseURL: publicOrigin(sites.campaign) });

const LAYOUT_PAGES = ['/', '/launch-week', '/sign-up', '/lab', '/lab/nested', '/lab/fields', '/lab/routes'];

const TOP_LEVEL = [
  ['Home', '/'],
  ['Launch Week', '/launch-week'],
  ['Sign Up', '/sign-up'],
  ['Wide Page', '/wide'],
  ['Own Layout', '/own-layout'],
];

const sortPairs = (pairs: string[][]) => [...pairs].sort((a, b) => a[1].localeCompare(b[1]));

test.describe('site layout', () => {
  for (const url of LAYOUT_PAGES) {
    test(`${url} renders the brand and the Footer layout zone`, async ({ page }) => {
      await open(page, url);
      await expect(page.locator('a.navbar-brand')).toHaveText('Integration-Host');
      await expect(page.locator('a.navbar-brand')).toHaveAttribute('href', '/');
      const footerZone = zone(page.locator('footer'), 'Footer');
      await expect(zoneItems(footerZone)).toHaveCount(1);
      await expect(footerZone.getByTestId('faq-count')).toHaveAttribute('data-count', '5');
    });
  }

  test('the navbar lists every seeded page and the named [CmsRoute] routes', async ({ page }) => {
    await open(page, '/');
    const nav = page.locator('header ul.navbar-nav');
    const plain = await nav.locator(':scope > li.nav-item:not(.dropdown) > a.nav-link').evaluateAll((els) =>
      els.map((e) => [e.textContent!.trim(), e.getAttribute('href')!]),
    );
    expect(sortPairs(plain)).toEqual(sortPairs(TOP_LEVEL));

    // A page's parent is its route's path prefix, and a code route nests under a page the same way.
    const dropdown = nav.locator(':scope > li.nav-item.dropdown');
    await expect(dropdown).toHaveCount(1);
    await expect(dropdown.locator('a.dropdown-toggle')).toHaveText('Lab');
    const items = await dropdown.locator('a.dropdown-item').evaluateAll((els) =>
      els.map((e) => [e.textContent!.trim(), e.getAttribute('href')!]),
    );
    expect(items[0]).toEqual(['Lab', '/lab']);
    expect(sortPairs(items.slice(1))).toEqual(
      sortPairs([
        ['Fields', '/lab/fields'],
        ['Nested', '/lab/nested'],
        ['CmsRoute Tests', '/lab/routes'],
        ['Simple', '/lab/routes/simple'],
        ['Multi A', '/lab/routes/multi/a'],
        ['Multi B', '/lab/routes/multi/b'],
      ]),
    );
  });

  test('every seeded page title appears in the navbar exactly once', async ({ page }) => {
    await open(page, '/');
    const links = page.locator('header ul.navbar-nav a:not(.dropdown-toggle)');
    for (const p of seed.pages) {
      await expect(links.filter({ hasText: new RegExp(`^\\s*${p.title}\\s*$`) })).toHaveCount(1);
    }
  });

  test('the navbar omits admin, reserved and parameterized routes', async ({ page }) => {
    await open(page, '/');
    const hrefs = await page.locator('header ul.navbar-nav a').evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((h) => h.startsWith('/wadmin'))).toEqual([]);
    expect(hrefs.filter((h) => h.startsWith('/media'))).toEqual([]);
    expect(hrefs.filter((h) => h.includes('{'))).toEqual([]);
  });

  test("Home shows the site's own zone items", async ({ page }) => {
    await open(page, '/');
    await expect(zoneItems(zone(page.locator('main'), 'Main'))).toHaveCount(1);
    await expect(page.locator('main')).toContainText(sites.campaign.homeText);
  });
});
