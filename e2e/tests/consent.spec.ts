import { expect, test } from '@playwright/test';

import { publicOrigin, sites } from '../support/sites';

const SHOP = publicOrigin(sites.shop);

test.describe('cookie consent (read-only)', () => {
  test('the banner is shown and no gated script or embed loads before consent, also on a cached page', async ({ page }) => {
    const gatedRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/_diag/consent-')) gatedRequests.push(request.url());
    });

    await page.goto(`${SHOP}/privacy`);
    const banner = page.locator('[data-cms-consent-banner]');
    await expect(banner).toBeVisible();
    await expect(page.locator('[data-consent-choice="statistics"]')).not.toBeChecked();
    await expect(page.locator('[data-consent-choice="marketing"]')).not.toBeChecked();
    expect(await page.locator('[data-testid="consent-frame"]').getAttribute('src')).toBeNull();
    expect(gatedRequests).toEqual([]);

    // A page that is rendered is sent in chunks; one from the output cache has a length.
    // A change elsewhere can empty the cache in between, so it may take another reload.
    await expect(async () => {
      const cached = await page.reload();
      expect(cached!.headers()['content-length'], 'the reload comes from the cache').toBeDefined();
    }).toPass({ timeout: 20_000 });
    await expect(banner).toBeVisible();
    expect(await page.evaluate(() => (window as any).__consentStatisticsLoaded)).toBeUndefined();
    expect(await page.evaluate(() => (window as any).__consentMarketingLoaded)).toBeUndefined();
    expect(gatedRequests).toEqual([]);
  });

  test('accepting a category loads its script, rejecting withdraws it and deletes its cookies', async ({ page }) => {
    await page.goto(`${SHOP}/privacy`);
    await expect(page.locator('[data-cms-consent-banner]')).toBeVisible();
    await page.evaluate(() => { document.cookie = 'ww_test_statistics=1; Path=/; SameSite=Lax'; });

    await page.locator('[data-consent-choice="statistics"]').check();
    await page.locator('[data-cms-consent-accept]').click();
    await expect(page.locator('[data-cms-consent-banner]')).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as any).__consentStatisticsLoaded)).toBe(true);
    expect(await page.evaluate(() => (window as any).__consentMarketingLoaded)).toBeUndefined();
    expect(await page.locator('[data-testid="consent-frame"]').getAttribute('src')).toBeNull();
    expect(await page.evaluate(() => document.cookie)).toContain('ww_test_statistics=1');

    await page.locator('[data-cms-consent-open]').click();
    await expect(page.locator('[data-cms-consent-banner]')).toBeVisible();
    await expect(page.locator('[data-consent-choice="statistics"]')).toBeChecked();
    await page.locator('[data-consent-choice="statistics"]').uncheck();
    await Promise.all([
      page.waitForLoadState('load'),
      page.locator('[data-cms-consent-accept]').click(),
    ]);
    await expect(page.locator('[data-cms-consent-banner]')).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as any).__consentStatisticsLoaded)).toBeUndefined();
    expect(await page.evaluate(() => document.cookie)).not.toContain('ww_test_statistics=1');
    expect(await page.evaluate(() => (window as any).__consentMarketingLoaded)).toBeUndefined();
  });

  test('rejecting loads nothing and the choice holds across a reload', async ({ page }) => {
    const gatedRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/_diag/consent-')) gatedRequests.push(request.url());
    });
    await page.goto(`${SHOP}/privacy`);
    await expect(page.locator('[data-cms-consent-banner]')).toBeVisible();

    await page.locator('[data-cms-consent-reject]').click();
    await expect(page.locator('[data-cms-consent-banner]')).toBeHidden();
    await page.reload();
    await expect(page.locator('[data-cms-consent-banner]')).toBeHidden();
    expect(await page.evaluate(() => (window as any).__consentStatisticsLoaded)).toBeUndefined();
    expect(gatedRequests).toEqual([]);
  });
});
