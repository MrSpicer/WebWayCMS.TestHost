import { test, expect, type APIRequestContext } from '@playwright/test';

import { MINIMAL, on, RENDERING, sites, type SiteInfo } from '../support/sites';

// The host that renders the default tenant's sites on the kernel, Articles, ContentBlocks and Media alone (MinimalHost/),
// from the database the admin host seeds. The rendering host is the same sites on every package. The minimal host leaves the
// themes out, so the two differ in markup and must agree in what a page says, links and shows.
const PAGES: [SiteInfo, string[]][] = [
  [sites.magazine, ['/', '/stories', '/news', '/news/spring-issue', '/about', '/about/team', '/winter-crossing', '/fr', '/fr/a-propos', '/fr-ca/recits', '/lab/routes/simple']],
  [sites.shop, ['/', '/help', '/help/topics/general', '/help/billing-refunds', '/account-guide', '/workshop', '/es/taller', '/offers']],
];

/** What the page's main part says, links and shows. */
function content(html: string) {
  const main = /<main[^>]*>([\s\S]*)<\/main>/.exec(html)?.[1] ?? '';
  const all = (attribute: string) => [...main.matchAll(new RegExp(` ${attribute}="([^"#]+)"`, 'g'))].map((m) => m[1]);
  return { text: main.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), links: all('href'), images: all('src') };
}

/** The page's head without the host's public URL, the layout's title suffix and the stylesheets, which are the theme's. */
function head(html: string): string[] {
  return [...html.matchAll(/<(?:title>[^<]*|meta [^>]+|link rel="(?:canonical|alternate)"[^>]+)/g)]
    .map((m) => m[0].replace(/http:\/\/[a-z.]+:\d+/g, '').replace(/ - (Integration-Host|Field Notes|Harbor Goods)$/, ''));
}

test.describe('minimal host', () => {
  let minimal: APIRequestContext;

  test.beforeAll(async () => {
    minimal = await on('localhost', MINIMAL);
  });

  test.afterAll(async () => {
    await minimal.dispose();
  });

  for (const [site, paths] of PAGES) {
    for (const path of paths) {
      test(`${site.name} ${path} has the content it has on the rendering host`, async () => {
        const [here, there] = [await on(site.publicHost, MINIMAL), await on(site.publicHost, RENDERING)];
        const [actual, expected] = [await here.get(path), await there.get(path)];
        expect(actual.status()).toBe(200);
        const [actualHtml, expectedHtml] = [await actual.text(), await expected.text()];
        expect(content(actualHtml)).toEqual(content(expectedHtml));
        expect(content(actualHtml).text).not.toBe('');
        expect(head(actualHtml)).toEqual(head(expectedHtml));
        await Promise.all([here.dispose(), there.dispose()]);
      });
    }
  }

  test('the site of another tenant is not served', async () => {
    const context = await on(sites.corporate.publicHost, MINIMAL);
    expect((await context.get('/')).status()).toBe(404);
    await context.dispose();
  });

  test('serves the images and styles its pages link', async () => {
    const html = await (await minimal.get('/')).text();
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
