import { expect, test } from '@playwright/test';

import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { on, publicOrigin, sites } from '../support/sites';

// Languages as seeded: the magazine has French and, falling back to it, Canadian French; the shop has Spanish and an
// admin-only Chinese; the corporate site has Chinese and French in public. Read-only.
const CORPORATE = publicOrigin(sites.corporate);
const SHOP = publicOrigin(sites.shop);

test.describe('translated pages', () => {
  test('a translation has its own slug, title and text, and the default page keeps its own', async ({ page }) => {
    await open(page, '/fr/a-propos');
    await expect(page.locator('html')).toHaveAttribute('lang', /^fr$/i);
    await expect(page).toHaveTitle(/À propos/);
    await expect(page.locator('main')).toContainText('écrit par ceux qui y étaient');

    await open(page, '/about');
    await expect(page.locator('html')).toHaveAttribute('lang', /^en-us$/i);
    await expect(page.locator('main')).toContainText('written by people who were there');
    await expect(page.locator('main')).not.toContainText('ceux qui y étaient');
  });

  test('hreflang alternates name every public language and x-default', async ({ page }) => {
    await open(page, '/fr/a-propos');
    const href = (tag: string) => page.locator(`link[rel="alternate"][hreflang="${tag}"]`);
    await expect(href('fr')).toHaveAttribute('href', /\/fr\/a-propos$/);
    await expect(href('en-us')).toHaveAttribute('href', /\/about$/);
    await expect(href('x-default')).toHaveAttribute('href', /\/about$/);
  });

  test('an untranslated page falls back to the default content', async ({ page }) => {
    await open(page, '/fr/winter-crossing');
    await expect(page.locator('html')).toHaveAttribute('lang', /^fr$/i);
    await expect(page.locator('main')).toContainText('A feature in one long page.');
  });

  test('Chinese pages are public on the corporate site', async ({ page }) => {
    await open(page, `${CORPORATE}/zh-hans`);
    await expect(page.locator('html')).toHaveAttribute('lang', /^zh-hans$/i);
    await expect(page.locator('main h1')).toHaveText('子午线集团');
    await open(page, `${CORPORATE}/zh-hans/company`);
    await expect(page).toHaveTitle(/公司简介/);
    await expect(page.locator('main')).toContainText('四千名员工');
  });

  test('a language only the admin has is not public', async ({ page }) => {
    await open(page, `${SHOP}/zh-hans/workshop`, 404);
    await open(page, `${SHOP}/workshop`);
    await expect(page.locator('link[rel="alternate"][hreflang="es"]')).toHaveCount(1);
    await expect(page.locator('link[rel="alternate"][hreflang="zh-hans"]')).toHaveCount(0);
  });

  test("a site does not answer in another site's language", async ({ page }) => {
    await open(page, '/es', 404);
    await open(page, `${SHOP}/fr`, 404);
  });
});

test.describe('regional fallback: fr-ca, then fr, then the default', () => {
  test('Home has its own Canadian text; a page translated in French only shows the French', async ({ page }) => {
    await open(page, '/fr-ca');
    await expect(page.locator('main')).toContainText('beau temps mauvais temps');
    await open(page, '/fr-ca/a-propos');
    await expect(page.locator('main')).toContainText('écrit par ceux qui y étaient');
    await open(page, '/fr-ca/winter-crossing');
    await expect(page.locator('main')).toContainText('A feature in one long page.');
  });

  test('each article of a list is in the nearest language it has', async ({ page }) => {
    await open(page, '/fr-ca/recits');
    await expect(page.locator('main h2')).toHaveText([
      'Night Trains North',
      'Une chaloupe pour une personne',
      'La traversée du champ de glace',
    ]);
    // The Canadian translation is not French for everyone.
    await open(page, '/fr/recits');
    await expect(page.locator('main h2')).toHaveText(['Night Trains North', 'A Boat for One', 'La traversée du champ de glace']);

    await open(page, '/fr/recits/traversee-du-champ-de-glace');
    await expect(page.locator('main .card-content p.title')).toHaveText('La traversée du champ de glace');
    await expect(page.locator('main .card-content')).toContainText('Nous avons quitté le refuge avant le jour.');
  });
});

test('page history is kept per variant', async () => {
  const api = await on(sites.magazine.adminHost);
  const mcp = await new McpClient(api).open();
  const pages = await mcp.call('list_content', { contentType: 'pages', take: 200 });
  const about = pages.items.find((p: { title: string }) => p.title === 'About');
  expect(about, 'seeded About page').toBeTruthy();

  const english = await mcp.call('list_page_history', { pageNodeId: about.id });
  const french = await mcp.call('list_page_history', { pageNodeId: about.id, culture: 'fr' });
  expect(english.pageTitle).toBe('About');
  expect(french.pageTitle).toBe('À propos');
  expect(english.totalCount).toBeGreaterThan(0);
  expect(french.totalCount).toBeGreaterThan(0);
  // The entries themselves differ: the French history is its own publish/change stream.
  const englishIds = new Set(english.entries.map((e: { id: string }) => e.id));
  expect(french.entries.some((e: { id: string }) => !englishIds.has(e.id))).toBe(true);
  await api.dispose();
});
