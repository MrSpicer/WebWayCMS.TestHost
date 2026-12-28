import { expect, test } from '@playwright/test';

import { allSites, DEFAULT_TENANT, MINIMAL, on, RENDERING, sites, WEB } from '../support/sites';

// What a host does with a host name: which sites it serves (Tenancy:Served) and what an unknown name gets
// (Sites:UnknownHost: the default site, or 404).

const home = async (hostname: string, host: string) => {
  const context = await on(hostname, host);
  const response = await context.get('/');
  const text = await response.text();
  await context.dispose();
  return { status: response.status(), text };
};

test('an unknown host name gets the default site on one host and 404 on another', async () => {
  const web = await home('nobody.localhost', WEB);
  expect(web.status).toBe(200);
  expect(web.text).toContain(sites.magazine.homeText);

  const rendering = await home('nobody.localhost', RENDERING);
  expect(rendering.status).toBe(404);
  for (const site of allSites) expect(rendering.text).not.toContain(site.homeText);
});

for (const site of allSites) {
  test(`the minimal host, which serves one tenant, ${site.tenant === DEFAULT_TENANT ? 'has' : 'refuses'} ${site.name}`, async () => {
    const answer = await home(site.publicHost, MINIMAL);
    expect(answer.status).toBe(site.tenant === DEFAULT_TENANT ? 200 : 404);
    expect(answer.text.includes(site.homeText)).toBe(site.tenant === DEFAULT_TENANT);
  });
}

test('an admin host name serves the site and its admin, a public one never the admin', async () => {
  for (const site of [sites.shop, sites.campaign]) {
    const admin = await on(site.adminHost);
    expect((await admin.get(site.pages[0])).status(), `${site.adminHost}${site.pages[0]}`).toBe(200);
    expect((await admin.get('/wadmin', { maxRedirects: 0 })).status(), `${site.adminHost}/wadmin`).toBe(302);
    await admin.dispose();
    const pub = await on(site.publicHost);
    for (const path of ['/wadmin', '/Identity/Account/Login', '/api/media/list', '/_preview/x', '/mcp'])
      expect((await pub.get(path, { maxRedirects: 0 })).status(), `${site.publicHost}${path}`).toBe(404);
    await pub.dispose();
  }
});
