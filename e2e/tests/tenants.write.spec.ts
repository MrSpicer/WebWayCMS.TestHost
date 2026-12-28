import { expect, test, type APIRequestContext } from '@playwright/test';

import { McpClient } from '../support/mcp';
import { BUSINESS_TENANT, on, RENDERING, sites } from '../support/sites';

// The Business tenant has a database of its own (contentseed/corporate-site.json). The rendering host boots after the admin
// host has created it, so a page it serves also proves that a host starts with such a tenant already in the catalog.
const TENANT_ID = BUSINESS_TENANT;
const SITE_ID = sites.corporate.id;

test.describe('a tenant with its own database', () => {
  const contexts: Record<string, APIRequestContext> = {};

  test.beforeAll(async () => {
    contexts.main = await on('localhost');
    contexts.tenant = await on('corporate.localhost');
    contexts.rendered = await on('corporate.localhost', RENDERING);
  });

  test.afterAll(async () => {
    await Promise.all(Object.values(contexts).map((context) => context.dispose()));
  });

  test('serves its own content, on both hosts', async () => {
    for (const host of ['tenant', 'rendered']) {
      expect(await (await contexts[host].get('/')).text(), host).toContain('We build and run ports and railways.');
      expect(await (await contexts[host].get('/company')).text(), host).toContain('Four thousand people');
      expect((await contexts[host].get('/stories')).status(), host).toBe(404);
    }
    expect(await (await contexts.main.get('/')).text()).not.toContain('We build and run ports and railways.');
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

    expect(await (await contexts.tenant.get('/')).text()).toContain('We build and run ports and railways.');
  });

  test('keeps working after a rename and after its site changes', async () => {
    const main = await new McpClient(contexts.main).open();

    await main.call('update_tenant', { id: TENANT_ID, name: 'Renamed Tenant' });
    await main.call('update_site', { siteId: SITE_ID, name: 'Renamed Tenant Site' });
    expect(await (await contexts.tenant.get('/')).text()).toContain('We build and run ports and railways.');

    // Activating provisions again: its database is migrated and its sites mirrored a second time.
    const state = JSON.stringify(await main.call('set_tenant_state', { id: TENANT_ID, state: 'Active' }));
    expect(state).toContain('Active');
    expect(state).not.toContain('Unavailable');
    expect(await (await contexts.tenant.get('/')).text()).toContain('We build and run ports and railways.');

    await main.call('update_tenant', { id: TENANT_ID, name: 'Business' });
    await main.call('update_site', { siteId: SITE_ID, name: sites.corporate.name });
  });
});
