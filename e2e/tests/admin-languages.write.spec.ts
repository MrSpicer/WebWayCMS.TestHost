import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';

// Writes in the admin's languages: two tabs in different languages each save to their own variant, and a dimmed
// (untranslated) row is translated and published from the French list. Everything it adds is "E2E Lang …" (a prefix
// no other spec's sweep matches) and swept before and after, so the suite stays re-runnable on one stack.
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'serial' });

const PREFIX = 'E2E Lang ';

let api: APIRequestContext;
let mcp: McpClient;

async function sweep(): Promise<void> {
  const pages = (await mcp.call('list_content', { contentType: 'pages' })).items;
  for (const p of pages.filter((x: { title: string }) => x.title.startsWith(PREFIX)))
    await mcp.call('delete_content', { contentType: 'pages', id: p.id });
}

/** Creates a GenericPage in the default language and returns its node id. */
async function createPage(name: string, publish: boolean): Promise<string> {
  const stamp = Date.now();
  const created = await mcp.call('create_content', {
    contentType: 'pages',
    fields: { title: `${PREFIX}${name} ${stamp}`, slug: `e2e-lang-${name.toLowerCase()}-${stamp}`, controllerName: 'GenericPage' },
  });
  const id = created.id ?? created.nodeId;
  if (publish) await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
  return id;
}

async function pickLanguage(page: Page, culture: string, lang: RegExp): Promise<void> {
  await open(page, '/wadmin');
  await page.locator('#cultureDropdownTrigger').click();
  await page.locator(`#cultureDropdownMenu button[value="${culture}"]`).click();
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
}

test.beforeAll(async () => {
  api = await playwrightRequest.newContext({ baseURL: process.env.BASE_URL ?? 'http://localhost:45847' });
  mcp = await new McpClient(api).open();
  await sweep();
});

test.afterAll(async () => {
  await sweep();
  await api.dispose();
});

test('two tabs in different languages each save to their own variant', async ({ page, context }) => {
  // The French tab starts a new translation: an English save in the other tab must not refuse it.
  const id = await createPage('Tabs', false);

  // Tab A loads the English form; then tab B switches the (shared) cookie to French and opens the same item.
  await open(page, `/wadmin/pages/edit/${id}`);
  const french = await context.newPage();
  await pickLanguage(french, 'fr-ca', /^fr/i);
  await open(french, `/wadmin/pages/edit/${id}`);

  const english = `${PREFIX}Tabs EN ${Date.now()}`;
  await page.locator('input[name="Title"]').fill(english);
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  // A save returns to the list, which keeps the tab's language (it differs from the cookie's).
  await expect(page).toHaveURL(/\/wadmin\/pages\?culture=en-us$/);

  const frenchTitle = `Onglet FR ${Date.now()}`;
  await french.locator('input[name="Title"]').fill(frenchTitle);
  await french.getByRole('button', { name: 'Enregistrer comme brouillon' }).click();
  await expect(french).toHaveURL(/\/wadmin\/pages$/);

  expect((await mcp.call('get_content', { contentType: 'pages', id })).title).toBe(english);
  expect((await mcp.call('get_content', { contentType: 'pages', id, culture: 'fr-ca' })).title).toBe(frenchTitle);
});

test('a dimmed row is translated and goes live from the French list', async ({ page }) => {
  const id = await createPage('Row', true);
  await pickLanguage(page, 'fr-ca', /^fr/i);

  await open(page, '/wadmin/pages');
  const row = page.locator('tr', { has: page.locator(`a[href$="/wadmin/pages/edit/${id}"]`) });
  await expect(row).toContainText('Non traduit');
  await row.getByRole('link', { name: 'Traduire' }).click();

  const frenchTitle = `${PREFIX}Ligne ${Date.now()}`;
  await page.locator('input[name="Title"]').fill(frenchTitle);
  await page.getByRole('button', { name: 'Enregistrer et publier' }).click();

  await open(page, '/wadmin/pages');
  const translated = page.locator('tr', { hasText: frenchTitle });
  await expect(translated).not.toContainText('Non traduit');
  await expect(translated).toContainText('En ligne');
});
