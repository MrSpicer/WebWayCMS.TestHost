import { expect, test } from '@playwright/test';

import { adminState } from '../support/admin';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { adminOrigin, allSites, MINIMAL, on, publicOrigin, RENDERING, sites, WEB } from '../support/sites';

const asset = (theme: string, file: string) => new RegExp(`WebWayCMS\\.TestHost\\.Theme\\.${theme}/css/${file}\\.[^"']+\\.css`);

test.describe('themes (read-only)', () => {
  for (const site of allSites) {
    test(`${site.name} uses ${site.publicTheme ?? 'no theme'} on the admin and rendering hosts, and no other site's`, async () => {
      for (const host of [WEB, RENDERING]) {
        const context = await on(site.publicHost, host);
        const html = await (await context.get('/')).text();
        await context.dispose();
        expect([...html.matchAll(/ data-theme="([^"]+)"/g)].map((m) => m[1])).toEqual(site.publicTheme ? [site.publicTheme.toLowerCase()] : []);
        expect(new Set([...html.matchAll(/TestHost\.Theme\.(\w+)\//g)].map((m) => m[1]))).toEqual(new Set(site.publicTheme ? [site.publicTheme] : []));
        if (site.publicTheme) {
          expect(html).toContain(`data-theme-page="${site.publicTheme.toLowerCase()}"`);
          expect(html).toMatch(asset(site.publicTheme, 'theme'));
        }
      }
    });
  }

  test('account pages follow the public theme on the admin host name', async () => {
    for (const site of allSites) {
      const context = await on(site.adminHost);
      const response = await context.get('/Identity/Account/Login');
      expect(response.status(), site.name).toBe(200);
      const html = await response.text();
      if (site.publicTheme) expect(html, site.name).toMatch(asset(site.publicTheme, 'account'));
      else expect(html, site.name).not.toContain('WebWayCMS.TestHost.Theme');
      await context.dispose();
    }
  });

  test('a host with Themes:Ignore=Public renders the same sites without their themes', async () => {
    for (const site of [sites.magazine, sites.shop]) {
      const ignoring = await on(site.publicHost, MINIMAL);
      const response = await ignoring.get('/');
      expect(response.status()).toBe(200);
      const html = await response.text();
      expect(html).toContain(site.homeText);
      expect(html).not.toContain('data-theme');
      await ignoring.dispose();
    }
  });

  test("a theme's views apply to its own site only", async ({ page }) => {
    await open(page, `${publicOrigin(sites.shop)}/offers`);
    await expect(page.locator('[data-theme-variant="shop-callout"]')).toContainText('Free repairs for a year.');
    await open(page, `${publicOrigin(sites.shop)}/workshop`);
    await expect(page.locator('[data-theme-view="shop"]')).toContainText('cut and sewn by the harbor');
    for (const site of [sites.magazine, sites.corporate, sites.campaign]) {
      await open(page, publicOrigin(site));
      await expect(page.locator('[data-theme-view="shop"]'), site.name).toHaveCount(0);
    }
  });

  for (const site of allSites) {
    test.describe(`the admin of ${site.name}`, () => {
      test.use({ storageState: adminState(site) });

      test(`wears ${site.adminTheme ?? 'no theme'}`, async ({ page }) => {
        await open(page, `${adminOrigin(site)}/wadmin`);
        const themed = site.adminTheme ? 1 : 0;
        await expect(page.locator('[data-theme-admin="corporate"]')).toHaveCount(themed);
        await expect(page.locator('link[href*="WebWayCMS.TestHost.Theme."]')).toHaveCount(themed);
        if (themed) await expect(page.locator('[data-theme-admin="corporate"]')).toContainText('Meridian admin');
      });
    });
  }

  test('theme assets are served from each theme package', async () => {
    const context = await on(sites.shop.publicHost);
    for (const theme of ['Magazine', 'Shop', 'Corporate']) {
      const response = await context.get(`/_content/WebWayCMS.TestHost.Theme.${theme}/css/theme.css`);
      expect(response.status(), theme).toBe(200);
      expect(await response.text()).toContain('--accent');
    }
    await context.dispose();
  });

  test('MCP list_themes reports each installed theme and the sites using it', async () => {
    const context = await on(sites.magazine.adminHost);
    const mcp = await new McpClient(context).open();
    const themes: { name: string; sites: { siteName: string; public: boolean; admin: boolean }[] }[] = await mcp.call('list_themes', {});
    expect(themes.map((t) => t.name).sort()).toEqual(['Corporate', 'Magazine', 'Shop']);
    for (const site of [sites.magazine, sites.shop, sites.corporate]) {
      const theme = themes.find((t) => t.name === site.publicTheme)!;
      expect(theme.sites.map((s) => [s.siteName, s.public, s.admin])).toEqual([[site.name, true, site.adminTheme !== null]]);
    }
    await context.dispose();
  });
});
