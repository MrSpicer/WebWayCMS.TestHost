import { test, expect } from '@playwright/test';

import { adminState } from '../support/admin';
import { adminOrigin, sites } from '../support/sites';

// The page editor's "View Name" options are the chosen page type's views, loaded by PageUpsert.js. Read-only.
test.use({ baseURL: adminOrigin(sites.campaign), storageState: adminState(sites.campaign) });

test('the view picker offers the page type\'s views and keeps the stored one', async ({ page }) => {
  await page.goto('/wadmin/pages');
  const row = page.locator('tr', { hasText: 'Sign Up' });
  await page.goto((await row.locator('a[href*="/wadmin/pages/edit/"]').first().getAttribute('href'))!);

  const picker = page.locator('#ViewName');
  await expect(picker).toHaveValue('Landing');
  await expect(picker.locator('option')).toContainText(['TwoColumn']);
});
