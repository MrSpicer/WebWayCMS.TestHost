import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test';

import { McpClient } from '../support/mcp';

// A publish empties the page cache of its own tenant and leaves the other tenants' alone.
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';

const on = (host: string) => playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Host: host } });
// A page that is rendered is sent in chunks; one from the output cache has a length.
const cached = async (site: APIRequestContext) => (await site.get('/faq-test')).headers()['content-length'] !== undefined;

test('a publish evicts the cached pages of its own tenant only', async () => {
  test.setTimeout(120_000);
  const main = await on('localhost');
  const tenant = await on('tenant.localhost');
  const clients = { main: await new McpClient(main).open(), tenant: await new McpClient(tenant).open() };
  // The page itself, saved as it is: nothing is left behind, and nothing goes to the bin that another spec empties.
  const publish = async (client: McpClient) => {
    const pages = await client.call('list_content', { contentType: 'pages', take: 200 });
    const page = pages.items.find((p: { path: string }) => p.path === '/faq-test');
    await client.call('update_content', { contentType: 'pages', id: page.id, fields: { title: page.title } });
    await client.call('publish_content', { contentType: 'pages', nodeId: page.id });
  };
  try {
    for (const [client, own, other] of [[clients.main, main, tenant], [clients.tenant, tenant, main]] as const) {
      // The specs beside this one change sites and tenants, which empties every cache: then it takes another try.
      await expect(async () => {
        await own.get('/faq-test');
        await other.get('/faq-test');
        expect(await cached(own), 'primed').toBe(true);
        expect(await cached(other), 'primed').toBe(true);
        await publish(client);
        expect({ own: await cached(own), other: await cached(other) }).toEqual({ own: false, other: true });
      }).toPass({ timeout: 90_000 });
    }
  } finally {
    await Promise.all([main.dispose(), tenant.dispose()]);
  }
});
