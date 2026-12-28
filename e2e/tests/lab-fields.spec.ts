import { expect, test } from '@playwright/test';

import { expectData, open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { GUID, SiteSeed, textOf } from '../support/seed';
import { on, publicOrigin, sites } from '../support/sites';

const seed = new SiteSeed('campaign');
test.use({ baseURL: publicOrigin(sites.campaign) });

// /lab/fields is a ConfiguredPage: one config value per EditorType, echoed as data-cfg-* attributes,
// proving the seeded ConfigurationJson -> CMS:PageConfig round-trip. FeaturedFaqId is an @seed:
// reference to the 'dates' FAQ, resolved to that FAQ's generated node id.

const cfg = seed.page('fields').config as Record<string, string | number | boolean>;

test.describe('/lab/fields (ConfiguredPage)', () => {
  test('echoes every seeded configuration value', async ({ page }) => {
    await open(page, '/lab/fields');
    const root = page.getByTestId('configured-page');
    await expectData(root, {
      'cfg-heading': String(cfg.heading),
      'cfg-intro': String(cfg.intro),
      'cfg-body': String(cfg.body),
      'cfg-maxitems': '7',
      'cfg-showdetails': 'true',
      'cfg-sortorder': 'title-asc',
      'cfg-anchorslug': 'configured-anchor',
      'cfg-accentcolor': '#336699',
      'cfg-moreurl': 'https://example.com/more',
      'cfg-contactemail': 'hello@example.com',
      // Dates are formatted by FormValueFormatter (yyyy-MM-dd / yyyy-MM-ddTHH:mm).
      'cfg-effectivedate': '2026-01-15',
      'cfg-reviewedat': '2026-01-15T09:30',
      'cfg-featuredfaqid': GUID,
      'cfg-viewname': 'Default',
      'cfg-detailpagecontroller': 'GenericPage',
      'cfg-testmarker': 'seeded-marker',
      'cfg-headingicon': 'fa-solid fa-star',
    });
    await expect(root).toHaveAttribute('id', 'configured-anchor');
  });

  test('the @seed: FeaturedFaqId resolves to the FAQ it names', async ({ page }) => {
    await open(page, '/lab/fields');
    const configured = await page.getByTestId('configured-page').getAttribute('data-cfg-featuredfaqid');
    expect(configured).toMatch(GUID);
    const admin = await on(sites.campaign.adminHost);
    const mcp = await new McpClient(admin).open();
    expect((await mcp.call('get_content', { contentType: 'faqs', id: configured })).title).toBe(seed.faq('dates').title);
    await admin.dispose();
  });

  test('renders the heading with its icon, the intro and the rich-text body', async ({ page }) => {
    await open(page, '/lab/fields');
    const root = page.getByTestId('configured-page');
    await expect(root.locator('h1')).toHaveText(String(cfg.heading));
    await expect(root.locator('h1 i.fa-solid.fa-star')).toHaveCount(1);
    await expect(root.locator(':scope > p')).toHaveText(String(cfg.intro));
    await expect(root.locator(':scope > div > p')).toHaveText(textOf(String(cfg.body)));
  });
});
