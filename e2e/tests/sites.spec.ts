import { expect, test, type APIRequestContext } from '@playwright/test';

import { McpClient } from '../support/mcp';
import { on, RENDERING, sites } from '../support/sites';

// Two sites in one database, told apart by host name (contentseed/magazine-*.json and shop-*.json). The shop splits its
// names: one for the public, one for the admin.
test.describe('two sites', () => {
  const contexts: Record<string, APIRequestContext> = {};

  test.beforeAll(async () => {
    contexts.main = await on('localhost');
    contexts.shop = await on('shop.localhost');
    contexts.shopAdmin = await on('admin.shop.localhost');
    contexts.unknown = await on('unknown.example.com');
    contexts.rendered = await on('shop.localhost', RENDERING);
  });

  test.afterAll(async () => {
    await Promise.all(Object.values(contexts).map((context) => context.dispose()));
  });

  test('each host name serves its own Home, on both hosts', async () => {
    for (const site of ['shop', 'shopAdmin', 'rendered'])
      expect(await (await contexts[site].get('/')).text(), site).toContain(sites.shop.homeText);
    const main = await contexts.main.get('/');
    expect(main.status()).toBe(200);
    expect(await main.text()).toContain(sites.magazine.homeText);
  });

  test("a site does not serve or link the other's pages", async () => {
    expect((await contexts.main.get('/workshop')).status()).toBe(404);
    expect((await contexts.shop.get('/workshop')).status()).toBe(200);
    expect((await contexts.shop.get('/stories')).status()).toBe(404);
    expect((await contexts.shop.get('/fr/a-propos')).status()).toBe(404);
    expect(await (await contexts.shop.get('/')).text()).not.toContain('/stories');
  });

  test('an undeclared host name shows the default site, without the admin', async () => {
    expect(await (await contexts.unknown.get('/')).text()).toContain(sites.magazine.homeText);
    expect((await contexts.unknown.get('/wadmin', { maxRedirects: 0 })).status()).toBe(404);
  });

  for (const path of ['/wadmin', '/Identity/Account/Login', '/mcp']) {
    test(`${path} answers on the admin name only`, async () => {
      const ask = async (site: string) =>
        (path === '/mcp' ? await contexts[site].post(path, { data: {} }) : await contexts[site].get(path, { maxRedirects: 0 })).status();

      expect(await ask('shop')).toBe(404);
      expect(await ask('shopAdmin')).not.toBe(404);
    });
  }

  test('MCP lists only the content of the site it is called on', async () => {
    const main = await new McpClient(contexts.main).open();
    const shop = await new McpClient(contexts.shopAdmin).open();
    const pages = async (client: McpClient) => JSON.stringify(await client.call('list_content', { contentType: 'pages', take: 200 }));

    const [mainPages, shopPages] = [await pages(main), await pages(shop)];

    expect(mainPages).toContain('Winter Crossing');
    expect(mainPages).not.toContain('Our Workshop');
    expect(shopPages).toContain('Our Workshop');
    expect(shopPages).not.toContain('Winter Crossing');
    expect(JSON.stringify(await main.call('list_sites', {}))).toContain(sites.shop.name);
  });
});
