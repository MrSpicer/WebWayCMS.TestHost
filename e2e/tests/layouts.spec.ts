import { expect, request as playwrightRequest, test, type Page } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { open, zone, zoneItems } from '../support/helpers';
import { GUID } from '../support/seed';
import { publicOrigin, RENDERING, sites } from '../support/sites';

// Page layouts as seeded: the CMS's Default (_Layout, the site default) and Admin (_LayoutAdmin), plus the seeded
// Feature (_LayoutFeature, a file of the Magazine theme) with a RichText in its Banner layout zone, which /winter-crossing picks.
// On the campaign site, without a theme, Wide is a file of the host; /own-layout picks it too, but its view sets its own
// layout, which wins. Read-only.

/** A page layout's node id, from the Page Layouts admin list. */
async function layoutId(page: Page, title: string): Promise<string> {
  await open(page, '/wadmin/pagelayouts');
  const href = await page.locator('a.admin-list-title', { hasText: new RegExp(`^\\s*${title}\\s*$`) }).getAttribute('href');
  const id = href?.split('/').pop() ?? '';
  expect(id, `node id of page layout '${title}'`).toMatch(GUID);
  return id;
}

/** A page's node id, from the Pages admin list. */
async function pageId(page: Page, title: string): Promise<string> {
  await open(page, '/wadmin/pages');
  const href = await page.locator('a.admin-list-title', { hasText: new RegExp(`^\\s*${title}\\s*$`) }).getAttribute('href');
  const id = href?.split('/').pop() ?? '';
  expect(id, `node id of page '${title}'`).toMatch(GUID);
  return id;
}

test.describe('page layouts (public)', () => {
  test('a page that picks the Feature layout renders in it, with its Banner layout zone', async ({ page }) => {
    await open(page, '/winter-crossing');
    await expect(page.getByTestId('layout-feature')).toHaveCount(1);
    const banner = zone(page.getByTestId('feature-banner'), 'Banner');
    await expect(zoneItems(banner)).toHaveCount(1);
    await expect(banner).toContainText('From the winter issue');
  });

  test('a host layout file, and a view that sets its own layout and keeps it whatever its page picks', async ({ page }) => {
    const campaign = publicOrigin(sites.campaign);
    await open(page, `${campaign}/wide`);
    await expect(page.getByTestId('layout-wide')).toHaveCount(1);
    await expect(zone(page.getByTestId('wide-banner'), 'Banner')).toContainText('Launch Week starts in May');
    // Not the Default layout: no footer and its Footer layout zone.
    await expect(page.locator('footer')).toHaveCount(0);

    await open(page, `${campaign}/own-layout`);
    await expect(page.getByTestId('showcase-view-ownlayout')).toHaveCount(1);
    await expect(page.getByTestId('layout-wide')).toHaveCount(0);
    await expect(zone(page.locator('footer'), 'Footer').getByTestId('faq-count')).toHaveCount(1);
  });

  test('pages that pick no layout render in the site default', async ({ page }) => {
    for (const url of ['/', '/about']) {
      await open(page, url);
      await expect(page.getByTestId('layout-feature')).toHaveCount(0);
      await expect(zone(page.locator('footer'), 'Footer')).toHaveCount(1);
    }
  });

  test('the rendering-only host renders the same layouts', async () => {
    const rendering = await playwrightRequest.newContext({ baseURL: RENDERING });
    const feature = await rendering.get('/winter-crossing');
    expect(feature.status()).toBe(200);
    const html = await feature.text();
    expect(html).toContain('data-testid="layout-feature"');
    expect(html).toContain('From the winter issue');
    const home = await (await rendering.get('/')).text();
    expect(home).toContain('data-zone-name="Footer"');
    expect(home).not.toContain('data-testid="layout-feature"');
    await rendering.dispose();
  });
});

test.describe('page layouts (admin)', () => {
  test.use({ storageState: ADMIN_STATE });

  test('/wadmin/pagelayouts lists the seeded layouts and marks the site default', async ({ page }) => {
    await open(page, '/wadmin/pagelayouts');
    const titles = (await page.locator('a.admin-list-title').allTextContents()).map((t) => t.trim());
    expect(titles.sort()).toEqual(['Admin', 'Default', 'Feature']);
    const rows = page.locator('tbody tr');
    await expect(rows.filter({ hasText: 'Site default' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Site default' }).locator('a.admin-list-title')).toHaveText('Default');
    await expect(rows.filter({ has: page.locator('code', { hasText: /^_LayoutFeature$/ }) })).toHaveCount(1);
  });

  test('the layout editor shows the layout\'s own zones', async ({ page }) => {
    const feature = await layoutId(page, 'Feature');
    await open(page, `/wadmin/contentzones/layout/${feature}`);
    await expect(page.locator('h1')).toContainText('Feature');
    await expect(page.locator(`[data-zone-name="Banner"][data-page-node-id="${feature}"]`).first()).toHaveCount(1);
    await expect(page.locator('.zone-object-edit[data-component-name="RichText"]')).toHaveCount(1);
    // A layout's editor links to no other layout.
    await page.getByTestId('page-zones-menu').click();
    await expect(page.locator('#page-zones-menu')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit layout' })).toHaveCount(0);
  });

  test('a layout previews on its own, with its zones', async ({ page }) => {
    const feature = await layoutId(page, 'Feature');
    await open(page, `/_preview/${feature}`);
    await expect(page.getByTestId('layout-feature')).toHaveCount(1);
    await expect(page.getByTestId('layout-preview')).toHaveCount(1);
    await expect(page.getByTestId('feature-banner')).toContainText('From the winter issue');
  });

  test('a page\'s editor links to its layout: its own choice, else the site default', async ({ page }) => {
    const feature = await layoutId(page, 'Feature');
    const fallback = await layoutId(page, 'Default');
    for (const [title, expected] of [['Winter Crossing', feature], ['About', fallback]]) {
      const id = await pageId(page, title);
      await open(page, `/wadmin/contentzones/page/${id}`);
      await page.getByTestId('page-zones-menu').click();
      await expect(page.getByRole('link', { name: 'Edit layout' })).toHaveAttribute('href', `/wadmin/contentzones/layout/${expected}`);
    }
  });
});
