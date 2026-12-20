import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { McpClient } from '../support/mcp';

// A second tenant with a database of its own (contentseed/second-tenant.json). The rendering host boots after the admin
// host has created it, so a page it serves also proves that a host starts with such a tenant already in the catalog.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const RENDERING_URL = process.env.RENDERING_URL ?? 'http://localhost:45854';
const TENANT_ID = '7e4a0000-0000-4000-8000-000000000002';
const SITE_ID = '517e0000-0000-4000-8000-000000000003';

const on = (host: string, baseURL = BASE_URL) => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { Host: host } });

test.describe('a tenant with its own database', () => {
  const contexts: Record<string, APIRequestContext> = {};

  test.beforeAll(async () => {
    contexts.main = await on('localhost');
    contexts.tenant = await on('tenant.localhost');
    contexts.rendered = await on('tenant.localhost', RENDERING_URL);
  });

  test.afterAll(async () => {
    await Promise.all(Object.values(contexts).map((context) => context.dispose()));
  });

  test('serves its own content, on both hosts', async () => {
    for (const host of ['tenant', 'rendered']) {
      expect(await (await contexts[host].get('/')).text(), host).toContain('Welcome to the second tenant.');
      expect(await (await contexts[host].get('/faq-test')).text(), host).toContain('The second tenant has its own page here.');
      expect((await contexts[host].get('/zones')).status(), host).toBe(404);
    }
    expect(await (await contexts.main.get('/')).text()).not.toContain('Welcome to the second tenant.');
  });

  test('is active, and its content is written to its own database only', async () => {
    const main = await new McpClient(contexts.main).open();
    const tenant = await new McpClient(contexts.tenant).open();
    const tenants = JSON.stringify(await main.call('list_tenants', {}));
    expect(tenants).toContain(TENANT_ID);
    expect(tenants).not.toContain('Unavailable');

    const title = `Tenant block ${Date.now()}`;
    await tenant.call('create_content', { contentType: 'contentblocks', fields: { title, content: '<p>tenant</p>' } });

    const blocks = async (client: McpClient) => JSON.stringify(await client.call('list_content', { contentType: 'contentblocks' }));
    expect(await blocks(tenant)).toContain(title);
    expect(await blocks(main)).not.toContain(title);
  });

  test('refuses to delete its site from the main host while the site has content', async () => {
    const main = await new McpClient(contexts.main).open();

    const result = await main.raw('delete_site', { siteId: SITE_ID });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('still has content');

    expect(await (await contexts.tenant.get('/')).text()).toContain('Welcome to the second tenant.');
  });

  test('keeps working after a rename and after its site changes', async () => {
    const main = await new McpClient(contexts.main).open();

    await main.call('update_tenant', { id: TENANT_ID, name: 'Renamed Tenant' });
    await main.call('update_site', { siteId: SITE_ID, name: 'Renamed Tenant Site' });
    expect(await (await contexts.tenant.get('/')).text()).toContain('Welcome to the second tenant.');

    // Activating provisions again: its database is migrated and its sites mirrored a second time.
    const state = JSON.stringify(await main.call('set_tenant_state', { id: TENANT_ID, state: 'Active' }));
    expect(state).toContain('Active');
    expect(state).not.toContain('Unavailable');
    expect(await (await contexts.tenant.get('/')).text()).toContain('Welcome to the second tenant.');

    await main.call('update_tenant', { id: TENANT_ID, name: 'Second Tenant' });
    await main.call('update_site', { siteId: SITE_ID, name: 'Second Tenant Site' });
  });
});
