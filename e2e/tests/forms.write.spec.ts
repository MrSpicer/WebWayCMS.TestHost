import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { adminState } from '../support/admin';
import { createPage, listAll, slugOf, sweep } from '../support/content';
import { expectData, open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { adminOrigin, on, publicOrigin, sites } from '../support/sites';

// Every form control, filled in through the browser on a ConfiguredPage (one setting per editor type) and read back from the
// published page, which echoes them as data-cfg-* attributes.
test.use({ baseURL: adminOrigin(sites.campaign), storageState: adminState(sites.campaign) });
// One worker runs this file in order: its sweeps would take another worker's items.
test.describe.configure({ mode: 'default' });

const PREFIX = 'E2E Forms ';

let admin: APIRequestContext;
let mcp: McpClient;

test.beforeAll(async () => {
  admin = await on(sites.campaign.adminHost);
  mcp = await new McpClient(admin).open();
  await sweep(mcp, PREFIX, 'pages');
});

test.afterAll(async () => {
  await sweep(mcp, PREFIX, 'pages');
  await admin.dispose();
});

const prop = (page: Page, name: string) => page.locator(`main [data-prop="${name}"]`);

async function newConfiguredPage(page: Page, title: string): Promise<void> {
  await open(page, '/wadmin/pages/create');
  await page.locator('#Title').fill(title);
  await page.locator('#Slug').fill(slugOf(title));
  await page.locator('#ControllerName').selectOption('ConfiguredPage');
  await expect(prop(page, 'Heading')).toBeVisible();
}

test('each control saves what was entered, and shows it again', async ({ page }) => {
  test.setTimeout(60_000);
  const title = `${PREFIX}Controls`;
  await newConfiguredPage(page, title);
  const faq = (await listAll(mcp, 'faqs'))[0];

  await prop(page, 'Heading').fill('Typed "heading" & more');
  await prop(page, 'Intro').fill('Two\nlines');
  await page.locator('main .ck-editor__editable').first().click();
  await page.keyboard.type('Rich words');
  await prop(page, 'MaxItems').fill('12');
  await prop(page, 'ShowDetails').check();
  await prop(page, 'SortOrder').selectOption('newest');
  await prop(page, 'AnchorSlug').fill('typed-anchor');
  await prop(page, 'AccentColor').fill('#12ab34');
  await prop(page, 'MoreUrl').fill('https://example.com/typed');
  await prop(page, 'ContactEmail').fill('typed@example.com');
  await prop(page, 'EffectiveDate').fill('2027-02-03');
  await prop(page, 'ReviewedAt').fill('2027-02-03T04:05');
  await prop(page, 'FeaturedFaqId').selectOption(faq.id);
  await prop(page, 'ViewName').selectOption({ index: 1 });
  await prop(page, 'DetailPageController').selectOption('GenericPage');
  await prop(page, 'HeadingIcon').selectOption('fa-solid fa-book');
  const view = await prop(page, 'ViewName').inputValue();
  await page.getByRole('button', { name: 'Save and Publish' }).click();
  await expect(page).toHaveURL(/\/wadmin\/pages$/);

  const id = (await listAll(mcp, 'pages')).find((p) => p.title === title)!.id;
  await open(page, `${publicOrigin(sites.campaign)}/${slugOf(title)}`);
  await expectData(page.getByTestId('configured-page'), {
    'cfg-heading': 'Typed "heading" & more',
    'cfg-intro': /^Two\r?\nlines$/,
    'cfg-body': /<p>Rich words<\/p>/,
    'cfg-maxitems': '12',
    'cfg-showdetails': 'true',
    'cfg-sortorder': 'newest',
    'cfg-anchorslug': 'typed-anchor',
    'cfg-accentcolor': '#12ab34',
    'cfg-moreurl': 'https://example.com/typed',
    'cfg-contactemail': 'typed@example.com',
    'cfg-effectivedate': '2027-02-03',
    'cfg-reviewedat': '2027-02-03T04:05',
    'cfg-featuredfaqid': faq.id,
    'cfg-viewname': view,
    'cfg-detailpagecontroller': 'GenericPage',
    'cfg-headingicon': 'fa-solid fa-book',
  });

  await open(page, `/wadmin/pages/edit/${id}`);
  await expect(prop(page, 'Heading')).toHaveValue('Typed "heading" & more');
  await expect(prop(page, 'ShowDetails')).toBeChecked();
  await expect(page.getByTestId('icon-preview').locator('i')).toHaveClass(/fa-book/);
  await expect(prop(page, 'ReviewedAt')).toHaveValue('2027-02-03T04:05');
  await expect(prop(page, 'FeaturedFaqId')).toHaveValue(faq.id);
  await expect(page.locator('main .ck-editor__editable').first()).toHaveText('Rich words');
});

test('wrong values are refused with the reason, and nothing is saved', async ({ page }) => {
  const title = `${PREFIX}Wrong`;
  await newConfiguredPage(page, title);
  for (const [name, value] of [
    ['Heading', ''], ['MaxItems', '21'], ['AnchorSlug', 'Not A Slug'],
  ])
    await prop(page, name).fill(value);
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  const main = page.locator('main');
  for (const reason of [/Heading.*required/i, 'Max Items must be at most 20', 'Anchor slug may contain only'])
    await expect(main).toContainText(reason);
  // The form comes back with what was typed.
  await expect(page.locator('#Title')).toHaveValue(title);
  await expect(prop(page, 'AnchorSlug')).toHaveValue('Not A Slug');
  expect((await listAll(mcp, 'pages')).some((p) => p.title === title)).toBe(false);
});

test('a required title is refused by the server too, and the form keeps what was typed', async ({ page }) => {
  await open(page, '/wadmin/contentblocks/create');
  await page.locator('main form').first().evaluate((form) => ((form as HTMLFormElement).noValidate = true));
  await page.locator('#Slug').fill('e2e-forms-kept');
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await expect(page.locator('main')).toContainText(/title.*required/i);
  await expect(page.locator('#Slug')).toHaveValue('e2e-forms-kept');
});

test('a widget turned off in the registry leaves the Add Widget dialog', async ({ page }) => {
  const pageId = await createPage(mcp, `${PREFIX}Picker`);
  const widget = (await listAll(mcp, 'widgets')).find((w) => /faq ?count/i.test(w.title))!;
  const offered = async () => {
    await open(page, `/wadmin/contentzones/page/${pageId}`);
    return page.locator('.component-selector').first().locator('option[value="FaqCount"]').count();
  };
  const setActive = async (isActive: boolean) => {
    await mcp.call('update_content', { contentType: 'widgets', id: widget.id, fields: { isActive } });
    await mcp.call('publish_content', { contentType: 'widgets', nodeId: widget.id });
  };
  expect(await offered()).toBe(1);
  try {
    await setActive(false);
    await expect.poll(offered).toBe(0);
  } finally {
    await setActive(true);
  }
  await expect.poll(offered).toBe(1);
});
