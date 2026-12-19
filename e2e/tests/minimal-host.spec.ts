import { test, expect, request as playwrightRequest, type APIRequestContext } from '@playwright/test';

// The host that renders this site on the kernel, Articles, ContentBlocks and Media alone (MinimalHost/), from the
// database the admin host seeds. The rendering host is the same site on every package, so the two must agree.
const MINIMAL_URL = process.env.MINIMAL_URL ?? 'http://localhost:45856';
const RENDERING_URL = process.env.RENDERING_URL ?? 'http://localhost:45854';

// Between them these pages use every page type, layout and widget the seed places.
const PAGES = [
  '/', '/faq-test', '/faq-test/topics/general', '/faq-test/billing-refunds', '/page-test', '/page-test/nested',
  '/zones', '/zones-landing', '/configured', '/articles-test', '/articles-test/premier-article', '/inherit',
  '/layout-test', '/layout-own', '/code-test/simple', '/fr-ca/faq-test',
];

/**
 * The page without what differs by render (the accordion's random id) or by host: its public URL (PublicUrl__BaseUrl), the import map (one entry per packaged
 * script), the CSS scope ids and the fingerprint of the stylesheet that uses them.
 */
function comparable(html: string): string {
  return html
    .replace(/http:\/\/localhost:\d+/g, '')
    .replace(/faq-accordion-[0-9a-f]{32}/g, 'faq-accordion')
    .replace(/<script type="importmap">[\s\S]*?<\/script>/, '')
    .replace(/ b-[a-z0-9]{10}(?=[\s>])/g, '')
    .replace(/Integration-Host\.[a-z0-9]+\.styles\.css/, 'Integration-Host.styles.css');
}

test.describe('minimal host', () => {
  let minimal: APIRequestContext;
  let rendering: APIRequestContext;

  test.beforeAll(async () => {
    minimal = await playwrightRequest.newContext({ baseURL: MINIMAL_URL });
    rendering = await playwrightRequest.newContext({ baseURL: RENDERING_URL });
  });

  test.afterAll(async () => {
    await minimal.dispose();
    await rendering.dispose();
  });

  for (const path of PAGES) {
    test(`renders ${path} like the rendering host`, async () => {
      const actual = await minimal.get(path);
      const expected = await rendering.get(path);

      expect(actual.status()).toBe(200);
      expect(comparable(await actual.text())).toBe(comparable(await expected.text()));
    });
  }

  test('serves the images and styles its pages link', async () => {
    const html = await (await minimal.get('/zones-landing')).text();
    const image = /<img[^>]+src="([^"]+)"/.exec(html)?.[1];
    expect(image).toBeTruthy();

    for (const path of [image!, '/css/site.css', '/Integration-Host.styles.css', '/lib/bootstrap/dist/css/bootstrap.min.css']) {
      expect((await minimal.get(path)).status(), path).toBe(200);
    }
  });

  for (const path of ['/wadmin', '/wadmin/pages', '/Identity/Account/Login', '/_content/WebWayCMS.Admin/js/admin.js']) {
    test(`has no ${path}`, async () => {
      expect((await minimal.get(path, { maxRedirects: 0 })).status()).toBe(404);
    });
  }

  test('has no MCP endpoint', async () => {
    // The endpoint takes only POST: a host that has it answers 401 without a token.
    expect((await minimal.post('/mcp', { data: {} })).status()).toBe(404);
  });
});
