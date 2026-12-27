import { randomUUID } from 'node:crypto';

import { expect, request as playwrightRequest, test } from '@playwright/test';

import { McpClient } from '../support/mcp';

// A tenant's log is in the tenant's own database, whichever host wrote it (/_diag/log writes one warning).
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';
const RENDERING_URL = process.env.RENDERING_URL ?? 'http://localhost:45854';
const ISOLATED_URL = process.env.ISOLATED_URL ?? 'http://localhost:45857';
const POLL = { timeout: 30_000, intervals: [1_000] };

const on = (host: string, baseURL = BASE_URL) => playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { Host: host } });

const entries = async (client: McpClient, text: string) => (await client.call('list_logs', { text })).items;

/** Logs one warning on that host name, and hands its id to `check` with a client on the main and on the tenant's site. */
async function logOn(host: string, baseURL: string, check: (id: string, main: McpClient, tenant: McpClient) => Promise<void>) {
  const [site, main, tenant] = [await on(host, baseURL), await on('localhost'), await on('tenant.localhost')];
  try {
    const id = randomUUID();
    expect((await site.get(`/_diag/log?id=${id}`)).status()).toBe(200);
    await check(id, await new McpClient(main).open(), await new McpClient(tenant).open());
  } finally {
    for (const context of [site, main, tenant]) await context.dispose();
  }
}

for (const [name, url] of [['admin', BASE_URL], ['rendering', RENDERING_URL], ['isolated', ISOLATED_URL]]) {
  test(`a tenant's log entry from the ${name} host shows on the tenant's site only`, async () => {
    await logOn('tenant.localhost', url, async (id, main, tenant) => {
      await expect.poll(async () => (await entries(tenant, id)).length, POLL).toBe(1);
      const [entry] = await entries(tenant, id);
      expect(entry.id).toBeLessThan(0);
      expect(JSON.stringify(await tenant.call('get_log', { id: entry.id }))).toContain(id);
      expect(await entries(main, id)).toEqual([]);
    });
  });
}

test("a log entry of the default tenant's sites stays in the main database", async () => {
  await logOn('second.localhost', BASE_URL, async (id, main, tenant) => {
    await expect.poll(async () => (await entries(main, id)).length, POLL).toBe(1);
    expect((await entries(main, id))[0].id).toBeGreaterThan(0);
    expect(await entries(tenant, id)).toEqual([]);
  });
});
