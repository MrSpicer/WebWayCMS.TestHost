import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { McpClient } from '../support/mcp';
import { BUSINESS_TENANT, ISOLATED, on, RENDERING, WEB } from '../support/sites';

// Tenants and sites made while the hosts run, over MCP. Each run makes its own tenant and database, and turns the tenant
// off at the end (there is no tool that deletes one).
// The rendering host reads the catalog's stamp every 5 seconds.
const POLL = { timeout: 30_000, intervals: [1_000] };
// An isolated host doesn't poll a disabled tenant: it sees it active again within a minute.
const MINUTE_POLL = { timeout: 90_000, intervals: [1_000] };

// In order: the last test turns off the tenant that the first one checks is still served.
test.describe.configure({ mode: 'default' });

const connection = (database: string, password = 'integration-host') =>
  `Host=db;Port=5432;Database=${database};Username=integration-host;Password=${password}`;

test('a tenant whose database fails takes only itself out, and comes back with another connection', async () => {
  test.setTimeout(180_000);
  const run = `e2e-${Date.now()}`;
  const hostname = `${run}.localhost`;
  const contexts: APIRequestContext[] = [];
  const open = async (host: string, baseURL?: string) => {
    const context = await on(host, baseURL);
    contexts.push(context);
    return context;
  };
  const main = await open('localhost');
  const tenantHere = await open(hostname);
  const tenantRendered = await open(hostname, RENDERING);
  const mcp = await new McpClient(main).open();

  // The wrong password: the tenant is kept, but nothing of it can be served.
  const tenant = await mcp.call('create_tenant', { name: run, connectionString: connection(run, 'wrong') });
  let siteId: string | undefined;
  try {
    expect(JSON.stringify(await mcp.call('list_tenants', {}))).toContain(tenant.id);
    expect(tenant.state).toBe('Unavailable');
    siteId = (await mcp.call('create_site', { name: run, hostnames: [hostname], hostnameKinds: ['Both'], tenantId: tenant.id })).id;
    expect((await tenantHere.get('/')).status()).toBe(503);
    await expect.poll(async () => (await tenantRendered.get('/')).status(), POLL).toBe(503);
    for (const url of [WEB, RENDERING]) {
      const other = await open('localhost', url);
      expect((await other.get('/')).status(), url).toBe(200);
      expect((await other.get('/healthz/ready')).status(), url).toBe(200);
      expect(await (await (await open('corporate.localhost', url)).get('/')).text(), url).toContain('We build and run ports and railways.');
    }

    // The right one: its database is created, migrated and seeded, with the site made meanwhile.
    const updated = await mcp.call('update_tenant', { id: tenant.id, connectionString: connection(run) });
    expect(updated.state).toBe('Active');
    expect((await tenantHere.get('/')).status()).toBe(200);
    expect((await tenantHere.get('/wadmin', { maxRedirects: 0 })).status()).toBe(302);
    await expect.poll(async () => (await tenantRendered.get('/')).status(), POLL).toBe(200);

    // A second site of a running tenant serves its Home at once.
    const second = `second-${hostname}`;
    const secondId = (await mcp.call('create_site', { name: second, hostnames: [second], hostnameKinds: ['Both'], tenantId: tenant.id })).id;
    expect((await (await open(second)).get('/')).status()).toBe(200);

    // Deleting asks for the content to be named; then nothing of it is served any more.
    const refused = await mcp.raw('delete_site', { siteId: secondId });
    expect(refused.isError).toBe(true);
    await mcp.call('delete_site', { siteId: secondId, deleteContent: true });
    expect(JSON.stringify(await mcp.call('list_sites', {}))).not.toContain(secondId);
    expect((await tenantHere.get('/')).status()).toBe(200);
  } finally {
    if (siteId) await mcp.raw('delete_site', { siteId, deleteContent: true });
    await mcp.raw('set_tenant_state', { id: tenant.id, state: 'Disabled' });
    await Promise.all(contexts.map((context) => context.dispose()));
  }
});

// The isolated host has only that tenant's own database to learn it from.
test('a disabled tenant is not served by an isolated host either, until it is on again', async () => {
  test.setTimeout(240_000);
  const main = await playwrightRequest.newContext({ baseURL: WEB });
  const isolated = await playwrightRequest.newContext({ baseURL: ISOLATED, extraHTTPHeaders: { Host: 'corporate.localhost' } });
  const mcp = await new McpClient(main).open();
  const status = async (path = '/') => (await isolated.get(path)).status();
  try {
    expect(await status()).toBe(200);
    await mcp.call('set_tenant_state', { id: BUSINESS_TENANT, state: 'Disabled' });
    await expect.poll(() => status(), MINUTE_POLL).toBe(503);
    expect(await status('/company')).toBe(503);
    expect(await status('/healthz/ready')).toBe(200);
  } finally {
    await mcp.raw('set_tenant_state', { id: BUSINESS_TENANT, state: 'Active' });
  }
  await expect.poll(() => status(), MINUTE_POLL).toBe(200);
  expect(await (await isolated.get('/')).text()).toContain('We build and run ports and railways.');
  await Promise.all([main.dispose(), isolated.dispose()]);
});
