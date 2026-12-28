import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { McpClient } from '../support/mcp';
import { ISOLATED, on, sites, WEB } from '../support/sites';

// The host that is given the Business tenant's database and nothing else (the `isolated` service). It learns of everything
// through what the admin host writes to that database.
const SITE_ID = sites.corporate.id;
const POLL = { timeout: 30_000, intervals: [1_000] };

// One after the other: they change the same site.
test.describe.configure({ mode: 'serial' });

test.describe('isolated host', () => {
  let tenant: APIRequestContext;
  let admin: APIRequestContext;

  test.beforeAll(async () => {
    tenant = await on('corporate.localhost', ISOLATED);
    admin = await on('corporate.localhost', WEB);
  });

  test.afterAll(async () => {
    await tenant.dispose();
    await admin.dispose();
  });

  test('serves its tenant, and is ready', async () => {
    for (const site of [sites.corporate, sites.campaign]) {
      const context = await on(site.publicHost, ISOLATED);
      expect(await (await context.get('/')).text(), site.name).toContain(site.homeText);
      expect((await context.get(site.pages[0])).status(), site.name).toBe(200);
      await context.dispose();
    }
    expect((await tenant.get('/healthz/ready')).status()).toBe(200);
  });

  for (const path of ['/wadmin', '/Identity/Account/Login', '/stories', '/workshop']) {
    test(`has no ${path}`, async () => {
      expect((await tenant.get(path, { maxRedirects: 0 })).status()).toBe(404);
    });
  }

  test('serves no other tenant, whatever the host name', async () => {
    for (const host of ['localhost', 'shop.localhost', 'unknown.example.com']) {
      const context = await on(host, ISOLATED);
      const html = await (await context.get('/')).text();
      for (const site of [sites.magazine, sites.shop]) expect(html, host).not.toContain(site.homeText);
      expect((await context.get('/stories')).status(), host).toBe(404);
      await context.dispose();
    }
  });

  test('shows a publish made on the admin host within a poll', async () => {
    const mcp = await new McpClient(admin).open();
    const slug = `isolated-${Date.now()}`;
    expect((await tenant.get(`/${slug}`)).status()).toBe(404);

    const created = await mcp.call('create_content', { contentType: 'pages', fields: { title: slug, slug, controllerName: 'GenericPage' } });
    const id = created.id ?? created.nodeId;
    await mcp.call('publish_content', { contentType: 'pages', nodeId: id });
    await expect.poll(async () => (await tenant.get(`/${slug}`)).status(), POLL).toBe(200);

    await mcp.call('delete_content', { contentType: 'pages', id });
    await expect.poll(async () => (await tenant.get(`/${slug}`)).status(), POLL).toBe(404);
  });

  test('follows a setting and a host name of its site within a poll', async () => {
    const main = await playwrightRequest.newContext({ baseURL: WEB });
    const mcp = await new McpClient(main).open();
    const added = `isolated-${Date.now()}.localhost`;
    const robots = async () => (await tenant.get('/robots.txt')).text();
    try {
      await mcp.call('set_site_setting', { scopeId: SITE_ID, key: 'Robots:ExtraDisallow', value: '/not-for-robots' });
      await expect.poll(robots, POLL).toContain('/not-for-robots');

      await mcp.call('set_site_hostnames', { siteId: SITE_ID, hostnames: ['corporate.localhost', added], hostnameKinds: ['Both', 'Public'] });
      await expect.poll(async () => JSON.stringify(await mcp.call('list_sites', {}))).toContain(added);
      const renamed = await on(added, ISOLATED);
      await expect.poll(async () => (await renamed.get('/')).text(), POLL).toContain('We build and run ports and railways.');
      await renamed.dispose();
    } finally {
      await mcp.raw('set_site_hostnames', { siteId: SITE_ID, hostnames: ['corporate.localhost'], hostnameKinds: ['Both'] });
      await mcp.raw('set_site_setting', { scopeId: SITE_ID, key: 'Robots:ExtraDisallow', value: '/board-papers' });
      await main.dispose();
    }
  });
});
