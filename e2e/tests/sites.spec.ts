import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { McpClient } from '../support/mcp';

// Two sites in one database, told apart by host name (contentseed/pages.json and second-site.json). The second one
// splits its names: one for the public, one for the admin.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const RENDERING_URL = process.env.RENDERING_URL ?? 'http://localhost:45854';

const on = (host: string, baseURL = BASE_URL) => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { Host: host } });

test.describe('two sites', () => {
  const contexts: Record<string, APIRequestContext> = {};

  test.beforeAll(async () => {
    contexts.main = await on('localhost');
    contexts.second = await on('second.localhost');
    contexts.secondAdmin = await on('admin.second.localhost');
    contexts.unknown = await on('unknown.example.com');
    contexts.rendered = await on('second.localhost', RENDERING_URL);
  });

  test.afterAll(async () => {
    await Promise.all(Object.values(contexts).map((context) => context.dispose()));
  });

  test('each host name serves its own Home, on both hosts', async () => {
    for (const site of ['second', 'secondAdmin', 'rendered'])
      expect(await (await contexts[site].get('/')).text(), site).toContain('Welcome to the second site.');
    const main = await contexts.main.get('/');
    expect(main.status()).toBe(200);
    expect(await main.text()).not.toContain('Welcome to the second site.');
  });

  test('the same URL is another page on each site', async () => {
    const second = await (await contexts.second.get('/faq-test')).text();
    const main = await (await contexts.main.get('/faq-test')).text();

    expect(second).toContain('The second site has its own page here.');
    expect(second).not.toContain('Seeded FAQ List');
    expect(main).toContain('Seeded FAQ List');
    expect(main).not.toContain('The second site has its own page here.');
  });

  test("a site does not serve or link the other's pages", async () => {
    expect((await contexts.main.get('/second-only')).status()).toBe(404);
    expect((await contexts.second.get('/second-only')).status()).toBe(200);
    expect((await contexts.second.get('/zones')).status()).toBe(404);
    expect((await contexts.second.get('/fr-ca/faq-test')).status()).toBe(404);
    expect(await (await contexts.second.get('/')).text()).not.toContain('/zones-landing');
  });

  test('an undeclared host name shows the default site, without the admin', async () => {
    expect(await (await contexts.unknown.get('/faq-test')).text()).toContain('Seeded FAQ List');
    expect((await contexts.unknown.get('/wadmin', { maxRedirects: 0 })).status()).toBe(404);
  });

  for (const path of ['/wadmin', '/Identity/Account/Login', '/mcp']) {
    test(`${path} answers on the admin name only`, async () => {
      const ask = async (site: string) =>
        (path === '/mcp' ? await contexts[site].post(path, { data: {} }) : await contexts[site].get(path, { maxRedirects: 0 })).status();

      expect(await ask('second')).toBe(404);
      expect(await ask('secondAdmin')).not.toBe(404);
    });
  }

  test('MCP lists only the content of the site it is called on', async () => {
    const main = await new McpClient(contexts.main).open();
    const second = await new McpClient(contexts.secondAdmin).open();
    const pages = async (client: McpClient) => JSON.stringify(await client.call('list_content', { contentType: 'pages' }));

    const [mainPages, secondPages] = [await pages(main), await pages(second)];

    expect(mainPages).toContain('Zone Showcase');
    expect(mainPages).not.toContain('Second Site Only');
    expect(secondPages).toContain('Second Site Only');
    expect(secondPages).not.toContain('Zone Showcase');
    expect(JSON.stringify(await main.call('list_sites', {}))).toContain('Second Site');
  });
});
