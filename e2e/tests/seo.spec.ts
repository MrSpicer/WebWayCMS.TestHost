import { expect, test, type Page } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { listAll } from '../support/content';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { allSites, on, publicOrigin, RENDERING, sites, WEB } from '../support/sites';

// The page head, from the search and social fields of a page's configuration. /about fills every one.

const meta = (page: Page, name: string) => page.locator(`head meta[name="${name}"], head meta[property="${name}"]`);
const canonical = (page: Page) => page.locator('head link[rel="canonical"]');

for (const [name, host] of [['admin', WEB], ['rendering-only', RENDERING]] as const) {
  test(`every search and social field is in the head, on the ${name} host`, async ({ page }) => {
    await open(page, `${host}/about`);
    await expect(page).toHaveTitle('About Field Notes - Field Notes');
    for (const [key, value] of Object.entries({
      description: 'Who writes Field Notes, and why.',
      keywords: 'outdoors, stories',
      author: 'Field Notes',
      'og:title': 'Meet Field Notes',
      'og:description': 'The people behind the stories.',
      'og:url': 'https://fieldnotes.example/about',
      'og:image:alt': 'A ridge at dawn',
      'og:type': 'website',
      'twitter:card': 'summary_large_image',
    }))
      await expect(meta(page, key), key).toHaveAttribute('content', value);
    await expect(canonical(page)).toHaveAttribute('href', 'https://fieldnotes.example/about');
    await expect(meta(page, 'robots')).toHaveCount(0);
    expect(await page.locator('head style').textContent()).toContain('.about-lede');

    const image = (await meta(page, 'og:image').getAttribute('content'))!;
    expect(image).toMatch(/^https?:\/\/[^/]+\/media\/[0-9a-f]{64}\//);
    expect((await page.request.get(host + new URL(image).pathname)).headers()['content-type']).toBe('image/png');
  });
}

test('a page without those fields falls back to its own title and address', async ({ page }) => {
  await open(page, '/news');
  await expect(page).toHaveTitle('News - Field Notes');
  await expect(canonical(page)).toHaveAttribute('href', `${WEB}/news`);
  await expect(meta(page, 'og:title')).toHaveAttribute('content', 'News');
  await expect(meta(page, 'twitter:card')).toHaveAttribute('content', 'summary');
  await expect(meta(page, 'og:image')).toHaveCount(0);
});

test('a page hidden from search engines says so', async ({ page }) => {
  await open(page, '/drafts-desk');
  await expect(meta(page, 'robots')).toHaveAttribute('content', 'noindex, nofollow');
});

test('each public language of a page names the others by their own address', async ({ page }) => {
  for (const url of ['/about', '/fr/a-propos']) {
    await open(page, url);
    const alternates = Object.fromEntries(await page.locator('head link[rel="alternate"][hreflang]')
      .evaluateAll((links) => links.map((l) => [l.getAttribute('hreflang'), l.getAttribute('href')])));
    expect(alternates).toMatchObject({ 'en-us': `${WEB}/about`, fr: `${WEB}/fr/a-propos`, 'x-default': `${WEB}/about` });
    expect(Object.keys(alternates).sort()).toEqual(['en-us', 'fr', 'fr-ca', 'x-default']);
  }
  // A language that only the admin has is never offered; a site with one language offers no other.
  await open(page, `${publicOrigin(sites.shop)}/workshop`);
  await expect(page.locator('head link[hreflang="zh-hans"]')).toHaveCount(0);
  await expect(page.locator('head link[hreflang="es"]')).toHaveAttribute('href', `${publicOrigin(sites.shop)}/es/taller`);
  await open(page, `${publicOrigin(sites.campaign)}/launch-week`);
  await expect(page.locator('head link[hreflang]:not([hreflang="en-us"], [hreflang="x-default"])')).toHaveCount(0);
});

test('robots.txt keeps the admin, previews, accounts and APIs out, on every site', async () => {
  for (const site of allSites) {
    const host = await on(site.publicHost);
    const response = await host.get('/robots.txt');
    expect(response.headers()['content-type'], site.name).toContain('text/plain');
    expect(await response.text(), site.name).toMatch(/User-agent: \*\s+Disallow: \/wadmin\s+Disallow: \/_preview\s+Disallow: \/Identity\s+Disallow: \/api/);
    // A site's own setting (corporate-site.json) adds to its file only.
    expect((await response.text()).includes('Disallow: /board-papers'), site.name).toBe(site === sites.corporate);
    await host.dispose();
  }
});

test.describe('signed in', () => {
  test.use({ storageState: ADMIN_STATE });

  test('a preview is never indexed or stored', async ({ page }) => {
    const web = await on('localhost');
    const about = (await listAll(await new McpClient(web).open(), 'pages')).find((p) => p.title === 'About')!;
    const response = await open(page, `/_preview/${about.id}`);
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(`${response.headers()['x-robots-tag'] ?? ''}${await meta(page, 'robots').first().getAttribute('content').catch(() => '')}`).toContain('noindex');
    await web.dispose();
  });
});
