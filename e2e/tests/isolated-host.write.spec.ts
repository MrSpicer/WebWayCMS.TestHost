import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { McpClient } from '../support/mcp';

// The host that is given the second tenant's database and nothing else (the `isolated` service). It learns of everything
// through what the admin host writes to that database.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const ISOLATED_URL = process.env.ISOLATED_URL ?? 'http://localhost:45857';
const SITE_ID = '517e0000-0000-4000-8000-000000000003';
const POLL = { timeout: 30_000, intervals: [1_000] };

const on = (host: string, baseURL = ISOLATED_URL) => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { Host: host } });

// One after the other: they change the same site.
test.describe.configure({ mode: 'serial' });

test.describe('isolated host', () => {
  let tenant: APIRequestContext;
  let admin: APIRequestContext;

  test.beforeAll(async () => {
    tenant = await on('tenant.localhost');
    admin = await on('tenant.localhost', BASE_URL);
  });

  test.afterAll(async () => {
    await tenant.dispose();
    await admin.dispose();
  });

  test('serves its tenant, and is ready', async () => {
    expect(await (await tenant.get('/')).text()).toContain('Welcome to the second tenant.');
    expect(await (await tenant.get('/faq-test')).text()).toContain('The second tenant has its own page here.');
    expect((await tenant.get('/healthz/ready')).status()).toBe(200);
  });

  for (const path of ['/wadmin', '/Identity/Account/Login', '/zones', '/second-only']) {
    test(`has no ${path}`, async () => {
      expect((await tenant.get(path, { maxRedirects: 0 })).status()).toBe(404);
    });
  }

  test('serves no other tenant, whatever the host name', async () => {
    for (const host of ['localhost', 'second.localhost', 'unknown.example.com']) {
      const context = await on(host);
      const html = await (await context.get('/')).text();
      expect(html, host).not.toContain('Welcome to the second site.');
      expect((await context.get('/zones')).status(), host).toBe(404);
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
    const main = await playwrightRequest.newContext({ baseURL: BASE_URL });
    const mcp = await new McpClient(main).open();
    const added = `isolated-${Date.now()}.localhost`;
    const robots = async () => (await tenant.get('/robots.txt')).text();
    try {
      await mcp.call('set_site_setting', { scopeId: SITE_ID, key: 'Robots:ExtraDisallow', value: '/not-for-robots' });
      await expect.poll(robots, POLL).toContain('/not-for-robots');

      await mcp.call('set_site_hostnames', { siteId: SITE_ID, hostnames: ['tenant.localhost', added], hostnameKinds: ['Both', 'Public'] });
      await expect.poll(async () => JSON.stringify(await mcp.call('list_sites', {}))).toContain(added);
      const renamed = await on(added);
      await expect.poll(async () => (await renamed.get('/')).text(), POLL).toContain('Welcome to the second tenant.');
      await renamed.dispose();
    } finally {
      await mcp.raw('set_site_hostnames', { siteId: SITE_ID, hostnames: ['tenant.localhost'], hostnameKinds: ['Both'] });
      await mcp.raw('set_site_setting', { scopeId: SITE_ID, key: 'Robots:ExtraDisallow', value: '' });
      await main.dispose();
    }
  });
});
