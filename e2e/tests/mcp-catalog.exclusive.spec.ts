import { expect, test } from '@playwright/test';

import { createItem, slugOf } from '../support/content';
import { McpClient } from '../support/mcp';
import { on, sites } from '../support/sites';

// Tools that change something every other spec relies on; each is put back.

test('another site becomes the default, which an unknown host name then gets', async () => {
  const web = await on('localhost');
  const unknown = await on('nobody.localhost');
  const mcp = await new McpClient(web).open();
  const home = async () => (await unknown.get('/')).text();
  expect(await home()).toContain(sites.magazine.homeText);
  try {
    await mcp.call('set_default_site', { siteId: sites.shop.id });
    await expect.poll(home, { timeout: 15_000 }).toContain(sites.shop.homeText);
    expect(await (await web.get('/')).text(), 'its own name still finds it').toContain(sites.magazine.homeText);
  } finally {
    await mcp.call('set_default_site', { siteId: sites.magazine.id });
  }
  await expect.poll(home, { timeout: 15_000 }).toContain(sites.magazine.homeText);
  await Promise.all([web.dispose(), unknown.dispose()]);
});

test("emptying a site's bin leaves another site's alone", async () => {
  const title = `E2E Bin ${Date.now()}`;
  const [magazine, shop] = [await on('localhost'), await on(sites.shop.adminHost)];
  const [here, there] = [await new McpClient(magazine).open(), await new McpClient(shop).open()];
  for (const mcp of [here, there]) {
    const id = await createItem(mcp, 'contentblocks', { title, slug: slugOf(title), content: '<p>x</p>' });
    await mcp.call('delete_content', { contentType: 'contentblocks', id });
  }
  const titles = async (mcp: McpClient) => (await mcp.call('list_deleted_content', { take: 200 })).items.map((e: { title: string }) => e.title);
  expect(await titles(here)).toContain(title);
  await here.call('empty_recycle_bin', {});
  expect(await titles(here)).toEqual([]);
  expect(await titles(there)).toContain(title);
  await there.call('empty_recycle_bin', {});
  await Promise.all([magazine.dispose(), shop.dispose()]);
});
