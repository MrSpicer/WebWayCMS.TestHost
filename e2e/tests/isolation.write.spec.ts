import { expect, test, type APIRequestContext } from '@playwright/test';

import { createToken } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { slugOf, createItem, createPage, listAll, sweep } from '../support/content';
import { McpClient } from '../support/mcp';
import { allSites, on, type SiteKey } from '../support/sites';

// What one site holds is not there on any other: each site gets one of everything, then every other site is asked for it.
test.use({ storageState: ADMIN_STATE });
test.describe.configure({ mode: 'serial' });

const PREFIX = 'E2E Iso ';

interface Held {
  request: APIRequestContext;
  mcp: McpClient;
  title: string;
  block: string;
  page: string;
  rule: string;
}
const held = {} as Record<SiteKey, Held>;

test.beforeAll(async () => {
  for (const site of allSites) {
    const request = await on(site.adminHost);
    const mcp = await new McpClient(request).open();
    await sweep(mcp, PREFIX, 'pages', 'contentblocks');
    const title = `${PREFIX}${site.key}`;
    const block = await createItem(mcp, 'contentblocks', { title, slug: slugOf(title), content: '<p>x</p>' }, true);
    const binned = await createItem(mcp, 'contentblocks', { title: `${title} binned`, content: '<p>x</p>' });
    await mcp.call('delete_content', { contentType: 'contentblocks', id: binned });
    const page = await createPage(mcp, title, true);
    const rule = await mcp.call('set_permission_rule', { role: 'User', permission: 'content.edit', effect: 'Deny', target: 'contentType', targetKey: 'images', scope: 'Site', scopeId: site.id });
    held[site.key] = { request, mcp, title, block, page, rule: rule.id };
  }
});

test.afterAll(async () => {
  for (const { mcp, request, rule } of Object.values(held)) {
    await mcp.raw('remove_permission_rule', { ruleId: rule });
    await sweep(mcp, PREFIX, 'pages', 'contentblocks');
    await request.dispose();
  }
});

for (const site of allSites) {
  test(`nothing of the other sites is on ${site.name}`, async () => {
    const own = held[site.key];
    const others = allSites.filter((s) => s !== site).map((s) => ({ site: s, ...held[s.key] }));
    const blocks = (await listAll(own.mcp, 'contentblocks')).map((b) => b.title);
    const routes = JSON.stringify(await own.mcp.call('list_content', { contentType: 'cmsroutes', take: 200 }));
    const bin = (await own.mcp.call('list_deleted_content', { take: 200 })).items.map((e: { title: string }) => e.title);
    // Each site has a rule for the same role and action; the one that decides here is this site's.
    const decision = await own.mcp.call('explain_permission', { role: 'User', permission: 'content.edit', target: 'contentType', targetKey: 'images' });
    const settings = JSON.stringify(await own.mcp.call('get_site_settings', {}));
    expect(blocks).toContain(own.title);
    expect(routes).toContain(own.title);
    expect(bin).toContain(`${own.title} binned`);
    expect(decision).toMatchObject({ allowed: false, rule: { id: own.rule } });
    expect((await own.request.get(`/${slugOf(own.title)}`)).status()).toBe(200);

    for (const other of others) {
      const name = other.site.name;
      expect(blocks, name).not.toContain(other.title);
      expect(routes, name).not.toContain(other.title);
      expect(bin, name).not.toContain(`${other.title} binned`);
      if (other.site.key !== 'magazine') expect(settings, name).not.toContain(`${other.site.publicHost}:`);
      expect((await own.request.get(`/${slugOf(other.title)}`)).status(), name).toBe(404);

      // Knowing the id is no way in, to read, change, publish or delete.
      const target = { contentType: 'contentblocks' };
      for (const [tool, args] of [
        ['get_content', { id: other.block }], ['list_versions', { nodeId: other.block }], ['get_content_state', { nodeId: other.block }],
        ['update_content', { id: other.block, fields: { title: 'taken' } }], ['publish_content', { nodeId: other.block }],
        ['delete_content', { id: other.block }],
      ] as const) {
        const answer = await own.mcp.raw(tool, { ...target, ...args });
        const refused = answer.isError || /"(success|deleted)":false/.test(answer.text);
        expect(refused, `${tool} on ${name}: ${answer.text}`).toBe(true);
      }
      expect((await other.mcp.call('get_content', { ...target, id: other.block })).title).toBe(other.title);
    }
  });
}

test('a token limited to one site is refused on every other', async ({ page }) => {
  for (const site of allSites) {
    const token = await createToken(page, `E2E Iso ${site.key} ${Date.now()}`, { site: site.name });
    for (const other of allSites) {
      const response = await held[other.key].request.post('/mcp', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream' },
        data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      if (other === site) expect(response.status(), `${site.name} token at home`).toBe(200);
      else expect([401, 403], `${site.name} token on ${other.name}`).toContain(response.status());
    }
  }
});
