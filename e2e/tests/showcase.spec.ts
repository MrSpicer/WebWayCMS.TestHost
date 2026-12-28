import { expect, test } from '@playwright/test';

import { expectData, open, zone, zoneItems } from '../support/helpers';
import { GUID, SiteSeed, textOf } from '../support/seed';
import { publicOrigin, sites } from '../support/sites';

const seed = new SiteSeed('campaign');
test.use({ baseURL: publicOrigin(sites.campaign) });

// /launch-week is a ZoneShowcasePage on the TwoColumn view. Seeded zones:
//   PageHeader     ContentBlock "Launch Header"
//   PageMain       Layout (TwoColumnSidebar) -> nested Main: ContentBlock "Launch Main"
//                                            -> nested Sidebar: Faq List (list.Compact, MaxItems 3)
//   PageAside      FaqCount
//   PageFooter     (nothing)

test.describe('/launch-week (ZoneShowcasePage, TwoColumn)', () => {
  test('renders the TwoColumn view with the seeded heading and note', async ({ page }) => {
    await open(page, '/launch-week');
    const root = page.getByTestId('showcase-view-two-column');
    await expect(root).toHaveCount(1);
    await expect(root.locator('h1')).toHaveText(String(seed.page('launch-week').config.heading));
    await expect(root.locator('p.text-muted')).toHaveText(String(seed.page('launch-week').config.note));
  });

  test('the page diagnostics reflect the published page and its route', async ({ page }) => {
    await open(page, '/launch-week');
    await expect(page.getByTestId('active-view')).toHaveText('TwoColumn');
    await expect(page.getByTestId('page-controller')).toHaveText('ZoneShowcasePage');
    await expect(page.getByTestId('page-viewname')).toHaveText('TwoColumn');
    await expect(page.getByTestId('page-slug')).toHaveText('launch-week');
    await expect(page.getByTestId('page-node-id')).toHaveText(GUID);
    await expect(page.getByTestId('page-version')).toHaveText(/^\d+ \(Published\)$/);
    await expect(page.getByTestId('route-pattern')).toHaveText('/launch-week');
  });

  test('PageHeader holds the header content block', async ({ page }) => {
    await open(page, '/launch-week');
    const items = zoneItems(zone(page.getByTestId('zone-page-header'), 'PageHeader'));
    await expect(items).toHaveCount(1);
    await expect(items.locator('p')).toHaveText(textOf(seed.content('launch-header').content));
  });

  test('PageMain holds a TwoColumnSidebar Layout with nested Main and Sidebar zones', async ({ page }) => {
    await open(page, '/launch-week');
    const pageMain = zone(page.getByTestId('zone-page-main'), 'PageMain');
    const items = zoneItems(pageMain);
    await expect(items).toHaveCount(1);

    // The host's Bootstrap Layout override: Main in col-md-8, Sidebar in col-md-4.
    const layout = items.first().locator(':scope > .container.py-5 > .row');
    const nestedMain = zone(layout.locator(':scope > .col-md-8'), 'Main');
    const nestedSidebar = zone(layout.locator(':scope > .col-md-4'), 'Sidebar');

    await expect(zoneItems(nestedMain)).toHaveCount(1);
    await expect(nestedMain.locator('p')).toHaveText(textOf(seed.content('launch-main').content));
    await expect(zoneItems(nestedSidebar)).toHaveCount(1);
  });

  test('the nested Sidebar Faq List renders list.Compact with the first three FAQs by title', async ({ page }) => {
    await open(page, '/launch-week');
    const list = zone(page.getByTestId('zone-page-main'), 'Sidebar').getByTestId('faq-list');
    await expectData(list, {
      view: 'Compact',
      'faq-count': '3',
      'cfg-heading': 'Sidebar FAQs',
      'cfg-maxitems': '3',
      'cfg-showanswers': 'false',
      'cfg-testmarker': 'launch-sidebar-list',
      'cfg-headingicon': '',
    });
    await expect(list.locator('h2.faq-list-heading')).toHaveText('Sidebar FAQs');
    await expect(list.locator('h2 i')).toHaveCount(0);

    const expected = ['contact', 'dates', 'recordings'].map((slug) => seed.faq(slug));
    const items = list.locator('ul.faq-list-links > li');
    await expect(items).toHaveText(expected.map((f) => f.question));
    for (let i = 0; i < expected.length; i++) {
      await expect(items.nth(i)).toHaveAttribute('data-faq-rating', String(expected[i].rating));
      await expect(items.nth(i).locator('a')).toHaveAttribute('href', `#${expected[i].slug}`);
    }
  });

  test('PageAside holds FaqCount', async ({ page }) => {
    await open(page, '/launch-week');
    await expect(page.getByTestId('zone-page-aside').getByTestId('faq-count')).toHaveAttribute('data-count', '5');
  });

  test('the empty PageFooter zone renders no zone markup', async ({ page }) => {
    await open(page, '/launch-week');
    await expect(page.getByTestId('zone-page-footer').locator('.content-zone')).toHaveCount(0);
  });

  test('page-scoped and nested zone names stay distinct in the DOM', async ({ page }) => {
    await open(page, '/launch-week');
    const names = await page.locator('main .content-zone').evaluateAll((els) =>
      els.map((e) => e.getAttribute('data-zone-name')),
    );
    expect(names).toEqual(['PageHeader', 'PageMain', 'Main', 'Sidebar', 'PageAside']);
  });
});
