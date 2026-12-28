import { expect, request as playwrightRequest, test, type Page } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { open, zone, zoneItems } from '../support/helpers';
import { GUID } from '../support/seed';

// Page layouts as seeded: the CMS's Default (_Layout, the site default) and Admin (_LayoutAdmin), plus the TestHost's
// Wide (_LayoutWide, contentseed/layouts.json) with a RichText in its Banner layout zone. /layout-test picks Wide;
// /layout-own picks Wide too, but its view sets its own layout, which wins. Read-only.

const RENDERING_URL = process.env.RENDERING_URL ?? 'http://localhost:45854';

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
  test('a page that picks the Wide layout renders in it, with its Banner layout zone', async ({ page }) => {
    await open(page, '/layout-test');
    await expect(page.getByTestId('layout-wide')).toHaveCount(1);
    const banner = zone(page.getByTestId('wide-banner'), 'Banner');
    await expect(zoneItems(banner)).toHaveCount(1);
    await expect(banner).toContainText('Seeded wide banner');
    // Not the Default layout: no footer and its Footer layout zone.
    await expect(page.locator('footer')).toHaveCount(0);
  });

  test('a view that sets its own layout keeps it, whatever layout its page picks', async ({ page }) => {
    await open(page, '/layout-own');
    await expect(page.getByTestId('showcase-view-ownlayout')).toHaveCount(1);
    await expect(page.getByTestId('layout-wide')).toHaveCount(0);
    await expect(zone(page.locator('footer'), 'Footer').getByTestId('faq-count')).toHaveCount(1);
  });

  test('pages that pick no layout render in the site default', async ({ page }) => {
    for (const url of ['/', '/faq-test']) {
      await open(page, url);
      await expect(page.getByTestId('layout-wide')).toHaveCount(0);
      await expect(zone(page.locator('footer'), 'Footer')).toHaveCount(1);
    }
  });

  test('the rendering-only host renders the same layouts', async () => {
    const rendering = await playwrightRequest.newContext({ baseURL: RENDERING_URL });
    const wide = await rendering.get('/layout-test');
    expect(wide.status()).toBe(200);
    const html = await wide.text();
    expect(html).toContain('data-testid="layout-wide"');
    expect(html).toContain('Seeded wide banner');
    const home = await (await rendering.get('/')).text();
    expect(home).toContain('data-zone-name="Footer"');
    expect(home).not.toContain('data-testid="layout-wide"');
    await rendering.dispose();
  });
});

test.describe('page layouts (admin)', () => {
  test.use({ storageState: ADMIN_STATE });

  test('/wadmin/pagelayouts lists the seeded layouts and marks the site default', async ({ page }) => {
    await open(page, '/wadmin/pagelayouts');
    const titles = (await page.locator('a.admin-list-title').allTextContents()).map((t) => t.trim());
    expect(titles.sort()).toEqual(['Admin', 'Default', 'Wide']);
    const rows = page.locator('tbody tr');
    await expect(rows.filter({ hasText: 'Site default' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Site default' }).locator('a.admin-list-title')).toHaveText('Default');
    await expect(rows.filter({ has: page.locator('code', { hasText: /^_LayoutWide$/ }) })).toHaveCount(1);
  });

  test('the layout editor shows the layout\'s own zones', async ({ page }) => {
    const wide = await layoutId(page, 'Wide');
    await open(page, `/wadmin/contentzones/layout/${wide}`);
    await expect(page.locator('h1')).toContainText('Wide');
    await expect(page.locator(`[data-zone-name="Banner"][data-page-node-id="${wide}"]`).first()).toHaveCount(1);
    await expect(page.locator('.zone-object-edit[data-component-name="RichText"]')).toHaveCount(1);
    // A layout's editor links to no other layout.
    await page.getByTestId('page-zones-menu').click();
    await expect(page.locator('#page-zones-menu')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Edit layout' })).toHaveCount(0);
  });

  test('a layout previews on its own, with its zones', async ({ page }) => {
    const wide = await layoutId(page, 'Wide');
    await open(page, `/_preview/${wide}`);
    await expect(page.getByTestId('layout-wide')).toHaveCount(1);
    await expect(page.getByTestId('layout-preview')).toHaveCount(1);
    await expect(page.getByTestId('wide-banner')).toContainText('Seeded wide banner');
  });

  test('a page\'s editor links to its layout: its own choice, else the site default', async ({ page }) => {
    const wide = await layoutId(page, 'Wide');
    const fallback = await layoutId(page, 'Default');
    for (const [title, expected] of [['Layout Test', wide], ['FAQ Test', fallback]]) {
      const id = await pageId(page, title);
      await open(page, `/wadmin/contentzones/page/${id}`);
      await page.getByTestId('page-zones-menu').click();
      await expect(page.getByRole('link', { name: 'Edit layout' })).toHaveAttribute('href', `/wadmin/contentzones/layout/${expected}`);
    }
  });
});
