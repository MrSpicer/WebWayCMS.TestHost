import { expect, request as playwrightRequest, test, type APIRequestContext, type APIResponse } from '@playwright/test';

import { ADMIN_STATE } from '../support/admin';
import { McpClient } from '../support/mcp';
import { ISOLATED, publicOrigin, RENDERING, sites, WEB, type SiteInfo } from '../support/sites';

// The delivery API (/content-api) on the admin host, the rendering-only host and the isolated host: what it returns, what it
// never does, and to whom. Everything written is titled "E2E Delivery …" and swept before and after.
test.describe.configure({ mode: 'default' });

const API = '/content-api';
const PREFIX = 'E2E Delivery ';
const run = Date.now().toString(36);
// The other hosts poll the database for what the admin host published.
const POLL = { timeout: 30_000, intervals: [500] };
const INTERNAL = ['contentzones', 'contentzoneitems', 'routes', 'pagelayouts', 'widgets', 'pagetypes', 'contenttypes', 'segments'];

type Zone = { name: string; items: { id: string; widget: string; settings: Record<string, any>; zones: Zone[] }[] };
type Host = { name: string; url: string; host?: string; pages: [SiteInfo, string][]; zonePage: string };
// Pages with translated, themed, nested and inheriting widgets.
const BUSINESS: [SiteInfo, string][] = [
  [sites.corporate, '/'], [sites.corporate, '/company'], [sites.campaign, '/launch-week'], [sites.campaign, '/lab/nested'],
];
const PAGES: [SiteInfo, string][] = [
  [sites.magazine, '/about'], [sites.magazine, '/fr/a-propos'], [sites.magazine, '/winter-crossing'], [sites.magazine, '/fr/winter-crossing'],
  [sites.shop, '/help'], [sites.shop, '/account-guide'], ...BUSINESS,
];
const HOSTS: Host[] = [
  { name: 'admin', url: WEB, pages: PAGES, zonePage: '/winter-crossing' },
  { name: 'rendering-only', url: RENDERING, pages: PAGES, zonePage: '/winter-crossing' },
  { name: 'isolated', url: ISOLATED, host: 'corporate.localhost', pages: BUSINESS, zonePage: '/company/history/early-years' },
];

let admin: APIRequestContext;
let mcp: McpClient;

const context = (host: Host, state?: string) =>
  playwrightRequest.newContext({
    baseURL: host.url,
    storageState: state ?? { cookies: [], origins: [] },
    extraHTTPHeaders: host.host ? { Host: host.host } : {},
  });

async function json(response: APIResponse, status = 200): Promise<any> {
  expect(response.status(), await response.text()).toBe(status);
  return response.json();
}

const byUrl = (api: APIRequestContext, path: string) => api.get(`${API}/pages/by-url?path=${encodeURIComponent(path)}`);

/** Every item of a type. */
async function all(api: APIRequestContext, type: string): Promise<any[]> {
  const items: any[] = [];
  for (let total = 1; items.length < total; ) {
    const page = await json(await api.get(`${API}/items/${type}?take=200&skip=${items.length}`));
    items.push(...page.items);
    total = page.items.length === 0 ? items.length : page.total;
  }
  return items;
}

async function sweep(client: McpClient): Promise<void> {
  for (const contentType of ['contentblocks', 'faqs'])
    for (let found = true; found; ) {
      const { items } = await client.call('list_content', { contentType, take: 200 });
      const mine = items.filter((i: { title: string }) => i.title.startsWith(PREFIX));
      for (const item of mine) await client.call('delete_content', { contentType, id: item.id });
      found = mine.length > 0;
    }
}

/** Creates an item through MCP, published unless told otherwise. */
async function create(client: McpClient, contentType: string, fields: Record<string, unknown>, publish = true): Promise<string> {
  const created = await client.call('create_content', { contentType, fields });
  const id = created.id ?? created.nodeId;
  if (publish) await client.call('publish_content', { contentType, nodeId: id });
  return id;
}

/** The zones that hold widgets, by name, with their widget count and what is nested in them. */
const shape = (zones: Zone[]): any[] =>
  zones
    .filter((z) => z.items.length > 0)
    .map((z) => ({ name: z.name, count: z.items.length, nested: z.items.flatMap((i) => shape(i.zones)) }))
    .sort((a, b) => a.name.localeCompare(b.name));

test.beforeAll(async () => {
  admin = await context(HOSTS[0]);
  mcp = await new McpClient(admin).open();
});

test.afterAll(async () => admin.dispose());

// The admin host writes, for the site each host serves; the other hosts show it once they have polled the database.
for (const host of HOSTS)
  test.describe(`the ${host.name} host`, () => {
    let api: APIRequestContext;
    let writer: APIRequestContext;
    let site: McpClient;

    test.beforeAll(async () => {
      api = await context(host);
      writer = await context({ ...host, url: WEB });
      site = await new McpClient(writer).open();
      await sweep(site);
    });

    test.afterAll(async () => {
      await sweep(site);
      await Promise.all([api.dispose(), writer.dispose()]);
    });

    test('returns published content, and never the admin\'s or an internal type', async () => {
      const types = (await json(await api.get(`${API}/types`))).map((t: { type: string }) => t.type);
      expect(types).toEqual(expect.arrayContaining(['pages', 'articles', 'contentblocks', 'images', 'faqs']));
      expect(types.filter((t: string) => INTERNAL.includes(t))).toEqual([]);
      for (const type of INTERNAL) expect((await api.get(`${API}/items/${type}`)).status(), type).toBe(404);

      const pages = await all(api, 'pages');
      expect(pages.length).toBeGreaterThan(0);
      expect(pages.filter((p) => /users|recycle|permission|dashboard|logs|tenant/i.test(p.slug ?? '')).map((p) => p.slug)).toEqual([]);
      for (const path of ['/wadmin', '/wadmin/users', '/WADMIN/users/', '//wadmin/users', '/fr/wadmin'])
        expect((await byUrl(api, path)).status(), path).toBe(404);

      const home = await json(await byUrl(api, '/'));
      expect(home.type).toBe('pages');
      expect(home.head.title).toBeTruthy();
      const document = await json(await api.get(`${API}/openapi.json`));
      expect(Object.keys(document.paths)).toHaveLength(5);
    });

    test('shows a publish, and never a draft, a binned item or an unpublished edit', async () => {
      const slug = (name: string) => `e2e-delivery-${name}-${host.name}-${run}`;
      const block = (name: string, publish = true) =>
        create(site, 'contentblocks', { title: `${PREFIX}${host.name} ${name}`, slug: slug(name), content: `<p>${name}</p>` }, publish);
      const status = async (id: string) => (await api.get(`${API}/items/contentblocks/${id}`)).status();
      const content = async (id: string) => (await (await api.get(`${API}/items/contentblocks/${id}`)).json()).fields?.content;

      const draft = await block('draft', false);
      const binned = await block('binned');
      const edited = await block('edited');
      await expect.poll(() => status(binned), POLL).toBe(200);
      await expect.poll(() => content(edited), POLL).toBe('<p>edited</p>');

      await site.call('update_content', { contentType: 'contentblocks', id: edited, fields: { content: '<p>unpublished</p>' } });
      await site.call('delete_content', { contentType: 'contentblocks', id: binned });
      await expect.poll(() => status(binned), POLL).toBe(404);
      for (const [id, name] of [[draft, 'draft'], [binned, 'binned']]) {
        expect(await status(id), name).toBe(404);
        expect((await api.get(`${API}/items/contentblocks/by-slug/${slug(name)}`)).status(), name).toBe(404);
      }
      const listed = (await all(api, 'contentblocks')).map((b) => b.id);
      expect([listed.includes(edited), listed.includes(draft), listed.includes(binned)]).toEqual([true, false, false]);
      expect(await content(edited)).toBe('<p>edited</p>');

      await site.call('publish_content', { contentType: 'contentblocks', nodeId: edited });
      await expect.poll(() => content(edited), POLL).toBe('<p>unpublished</p>');
    });

    test('never returns the fields that are kept out', async () => {
      const slug = `e2e-delivery-faq-${host.name}-${run}`;
      await create(site, 'faqs', { title: `${PREFIX}${host.name}`, slug, question: 'Q?', answer: '<p>A</p>', helpfulnessRating: 4 });
      // By slug, which reads the list: another host keeps the one it has until it polls.
      await expect.poll(async () => (await api.get(`${API}/items/faqs/by-slug/${slug}`)).status(), POLL).toBe(200);
      const item = await json(await api.get(`${API}/items/faqs/by-slug/${slug}`));
      expect(Object.keys(item)).toEqual(['id', 'type', 'title', 'slug', 'culture', 'publishedUtc', 'fields']);
      expect(Object.keys(item.fields).sort()).toEqual(['answer', 'faqTopicId', 'question', 'topicIds']);
      const types = await json(await api.get(`${API}/types`));
      const names = types.flatMap((t: { fields: { name: string }[] }) => t.fields.map((f) => f.name));
      for (const name of ['helpfulnessRating', 'isHidden', 'publicationDate', 'publicationEndDate', 'routeIds', 'createdBy', 'changeNote'])
        expect(names).not.toContain(name);
    });

    test('each allowed origin gets its own header on a cached answer, and an unlisted one none', async () => {
      const path = `${API}/items/pages?take=7&skip=0`;
      const ask = async (origin?: string) => {
        const response = await api.get(path, { headers: origin ? { Origin: origin } : {} });
        expect(response.status()).toBe(200);
        expect(response.headers()['vary']).toContain('Origin');
        expect(response.headers()['access-control-allow-credentials']).toBeUndefined();
        return response.headers()['access-control-allow-origin'];
      };
      for (let round = 0; round < 3; round++) {
        expect(await ask('https://one.example')).toBe('https://one.example');
        expect(await ask('https://two.example')).toBe('https://two.example');
        expect(await ask('https://evil.example')).toBeUndefined();
        expect(await ask()).toBeUndefined();
      }
    });

    for (const [on, path] of host.pages)
      test(`${on.name} ${path} holds the zones and widgets the site renders`, async ({ page }) => {
        const there = await context({ ...host, host: on.publicHost });
        const delivered = await json(await byUrl(there, path));
        await there.dispose();
        expect((await page.goto(publicOrigin(on, host.url) + path))!.status()).toBe(200);
        const rendered = await page.evaluate(() => {
          const direct = (root: Element) =>
            [...root.querySelectorAll('.content-zone[data-zone-name]')].filter((z) => {
              const outer = z.parentElement!.closest('.content-zone[data-zone-name]');
              return outer === null ? root === document.body : outer === root;
            });
          const read = (root: Element): any[] =>
            direct(root)
              .map((z) => ({
                name: z.getAttribute('data-zone-name')!,
                count: [...z.children].filter((c) => c.classList.contains('zone-object')).length,
                nested: read(z),
              }))
              .sort((a, b) => a.name.localeCompare(b.name));
          return read(document.body);
        });
        expect(shape([...(delivered.layout?.zones ?? []), ...delivered.zones])).toEqual(rendered);
        expect(await page.title()).toContain(delivered.head.title);
        expect(delivered.culture).toBe(path === '/fr/a-propos' ? 'fr' : 'en-us');
      });

    test('a widget, or a whole zone, that Everyone is denied View on is left out without a publish', async () => {
      test.setTimeout(90_000);
      const zones = async (): Promise<Zone[]> => (await json(await byUrl(api, host.zonePage))).zones;
      const before = (await zones()).find((z) => z.items.length > 0)!;
      const read = async () => (await zones()).find((z) => z.name === before.name);
      const widget = before.items[0].id;
      const zoneId = (await site.call('get_child', { childType: 'contentzoneitems', id: widget })).contentZoneNodeId;

      const deny = async (nodeId: string, check: () => Promise<void>) => {
        const rule = await site.call('set_permission_rule', { role: 'Everyone', permission: 'content.view', effect: 'Deny', nodeId });
        try {
          await check();
        } finally {
          await site.call('remove_permission_rule', { ruleId: rule.id, nodeId });
        }
      };

      await deny(widget, async () => 
        expect.poll(async () => (await read())!.items.map((i) => i.id), POLL).toEqual(before.items.slice(1).map((i) => i.id)));
      await expect.poll(read, POLL).toEqual(before);
      expect(zoneId, 'the zone of the widget').toBeTruthy();
      await deny(zoneId, () => expect.poll(read, POLL).toBeUndefined());
      await expect.poll(read, POLL).toEqual(before);

      // The same rule on the page takes it out of every endpoint.
      const page = await json(await byUrl(api, host.zonePage));
      await deny(page.id, async () => {
        await expect.poll(async () => (await byUrl(api, host.zonePage)).status(), POLL).toBe(404);
        expect((await api.get(`${API}/items/pages/${page.id}`)).status()).toBe(404);
        expect((await all(api, 'pages')).map((p) => p.id)).not.toContain(page.id);
      });
      await expect.poll(async () => (await byUrl(api, host.zonePage)).status(), POLL).toBe(200);
    });
  });

test('no admin page is returned by any endpoint, though each is a published page', async () => {
  const { items } = await mcp.call('list_content', { contentType: 'pages', take: 200 });
  const delivered = new Set((await all(admin, 'pages')).map((p) => p.id));
  let refused = 0;
  for (const page of items.filter((p: { id: string }) => !delivered.has(p.id))) {
    expect((await admin.get(`${API}/items/pages/${page.id}`)).status(), page.title).toBe(404);
    refused++;
  }
  expect(refused, 'the admin pages in the seed').toBeGreaterThanOrEqual(5);
  const dashboard = items.find((p: { title: string }) => /dashboard/i.test(p.title));
  expect(dashboard, 'the seeded dashboard').toBeTruthy();
  expect(delivered.has(dashboard.id)).toBe(false);
});

test("a signed-in admin gets the visitor's answer", async () => {
  const signedIn = await context(HOSTS[0], ADMIN_STATE);
  for (const path of [`${API}/items/pages?take=200`, `${API}/pages/by-url?path=/about`])
    expect(await json(await signedIn.get(path)), path).toEqual(await json(await admin.get(path)));
  await signedIn.dispose();
});

// The two hosts read content in a language of their own accord, so each is asked.
for (const host of HOSTS.slice(0, 2))
  test(`on the ${host.name} host the language comes from the path or the query, with its fallback, and an unknown one is refused`, async () => {
    const api = await context(host);
    const text = JSON.stringify((await json(await byUrl(api, '/fr/a-propos'))).zones);
    expect(text).toContain('écrit par ceux qui y étaient');
    expect(JSON.stringify((await json(await byUrl(api, '/about'))).zones)).not.toContain('écrit par ceux qui y étaient');

    const french = await json(await api.get(`${API}/items/articles/by-slug/traversee-du-champ-de-glace?culture=fr`));
    expect([french.culture, french.title]).toEqual(['fr', 'La traversée du champ de glace']);
    const fallback = await json(await api.get(`${API}/items/articles/by-slug/a-boat-for-one?culture=fr`));
    expect(fallback.culture).toBe('en-us');
    expect((await api.get(`${API}/items/articles?culture=it`)).status()).toBe(400);

    const article = await json(await byUrl(api, '/fr/recits/traversee-du-champ-de-glace'));
    expect(article.routeValues.slug).toBe('traversee-du-champ-de-glace');
    await api.dispose();
  });
