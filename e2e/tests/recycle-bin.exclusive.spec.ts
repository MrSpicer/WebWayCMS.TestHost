import { expect, request as playwrightRequest, test } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:45847';

test.use({ storageState: ADMIN_STATE });

// Emptying takes everything in the site's bin, so it runs after the write specs, which bin and restore their own items.
test('Empty bin deletes every entry for good, a translation deleted before its page included', async ({ page }) => {
  const api = await playwrightRequest.newContext({ baseURL: BASE_URL });
  try {
    const mcp = await new McpClient(api).open();
    const create = async (title: string) =>
      (await mcp.call('create_content', { contentType: 'contentblocks', fields: { title, content: '<p>bin</p>' } })).nodeId as string;
    const translated = await create('E2E Empty Translated');
    await mcp.call('create_variant', { contentType: 'contentblocks', nodeId: translated, culture: 'fr-ca' });
    await mcp.call('delete_variant', { contentType: 'contentblocks', nodeId: translated, culture: 'fr-ca' });
    await mcp.call('delete_content', { contentType: 'contentblocks', id: translated });
    await mcp.call('delete_content', { contentType: 'contentblocks', id: await create('E2E Empty Other') });
    const total = async () => (await mcp.call('list_deleted_content', { take: 1 })).total as number;
    expect(await total()).toBeGreaterThanOrEqual(3);

    // Purging the item takes the entry of its translation with it.
    const entries = (await mcp.call('list_deleted_content', { contentType: 'contentblocks', take: 200 })).items;
    const whole = entries.find((e: { nodeId: string; culture: string | null }) => e.nodeId === translated && e.culture === null);
    await mcp.call('purge_deleted_content', { entryId: whole.entryId });
    const left = (await mcp.call('list_deleted_content', { contentType: 'contentblocks', take: 200 })).items;
    expect(left.filter((e: { nodeId: string }) => e.nodeId === translated)).toHaveLength(0);

    await open(page, '/wadmin/recycle-bin');
    page.once('dialog', (dialog) => dialog.accept());
    await Promise.all([page.waitForURL(/\/wadmin\/recycle-bin/), page.getByTestId('recycle-bin-empty').click()]);
    await expect(page.getByTestId('recycle-bin-row')).toHaveCount(0);
    expect(await total()).toBe(0);
  } finally {
    await api.dispose();
  }
});
