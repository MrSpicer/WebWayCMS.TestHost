import { existsSync } from 'node:fs';

import { expect, request, test as setup } from '@playwright/test';

import { ADMIN_EMAIL, ADMIN_PASSWORD, adminState } from '../support/admin';
import { adminOrigin, allSites } from '../support/sites';
import { forgetToolCalls } from '../support/tool-calls';

// No other project runs before this one, so what is forgotten is the last run's.
setup('forget the MCP tools the last run called', () => forgetToolCalls());

for (const site of allSites) {
  setup(`log in as the seeded admin on ${site.name}`, async ({ browser }) => {
    const baseURL = adminOrigin(site);
    const state = adminState(site);
    // The Identity endpoints are rate-limited per client IP, so reuse a saved session while it still opens /wadmin.
    if (existsSync(state)) {
      const saved = await request.newContext({ baseURL, storageState: state });
      const probe = await saved.get('/wadmin', { maxRedirects: 0 });
      await saved.dispose();
      if (probe.status() === 200) return;
    }

    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await page.goto('/Identity/Account/Login');
    await page.locator('input[name="Input.Email"]').fill(ADMIN_EMAIL);
    await page.locator('input[name="Input.Password"]').fill(ADMIN_PASSWORD);
    await page.locator('#login-submit').click();
    await page.waitForURL((url) => !url.pathname.startsWith('/Identity/Account/Login'));

    await page.goto('/wadmin');
    await expect(page).toHaveURL(/\/wadmin/);
    await context.storageState({ path: state });
    await context.close();
  });
}
