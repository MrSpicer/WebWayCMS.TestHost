import { expect, test, type Page } from '@playwright/test';

import { adminState } from '../support/admin';
import { open } from '../support/helpers';
import { GUID, SiteSeed } from '../support/seed';
import { adminOrigin, sites } from '../support/sites';

// Read-only checks of the admin UI for the seeded content, as the seeded admin. Nothing here writes:
// the suite must stay re-runnable against the same stack.
const seed = new SiteSeed('shop');
test.use({ baseURL: adminOrigin(sites.shop), storageState: adminState(sites.shop) });

async function pageNodeId(page: Page, title: string): Promise<string> {
  await open(page, '/wadmin/pages');
  const href = await page.locator('a.admin-list-title', { hasText: new RegExp(`^\\s*${title}\\s*$`) }).getAttribute('href');
  const id = href?.split('/').pop() ?? '';
  expect(id, `node id of page '${title}'`).toMatch(GUID);
  return id;
}

test.describe('admin (seeded content)', () => {
  test('/wadmin/faqs lists all seven FAQs; only the draft offers Publish', async ({ page }) => {
    await open(page, '/wadmin/faqs');
    const rows = page.locator('table tbody tr');
    await expect(rows).toHaveCount(seed.faqs.length);
    for (const f of seed.faqs) {
      const row = rows.filter({ has: page.locator('td', { hasText: new RegExp(`^${f.slug}$`) }) });
      await expect(row).toHaveCount(1);
      await expect(row.locator('td').first()).toHaveText(f.title);
      await expect(row.getByRole('button', { name: f.published ? 'Unpublish' : 'Publish', exact: true })).toHaveCount(1);
    }
  });

  test('/wadmin/pages lists every seeded page plus the default Home and Dashboard', async ({ page }) => {
    await open(page, '/wadmin/pages');
    const titles = (await page.locator('a.admin-list-title').allTextContents()).map((t) => t.trim());
    // Home (/), the /wadmin Dashboard and the /wadmin/users and /wadmin/roles pages come from the CMS's own seed file (cms-pages.contentseed.json),
    // /wadmin/logs from the WebWayCMS.Widgets package's seed (widgets-pages.contentseed.json) and /wadmin/recycle-bin from
    // the Admin package's, not the TestHost's.
    expect(titles.sort()).toEqual([...seed.pages.map((p) => p.title), 'Home', 'Dashboard', 'Users', 'Roles', 'Logs', 'Recycle bin'].sort());
  });

  test('the help draft preview reads drafts for that request only', async ({ page }) => {
    const draft = seed.faq('draft-unpublished');
    const nodeId = await pageNodeId(page, 'Help');

    const response = await open(page, `/_preview/${nodeId}`);
    expect(response.headers()['x-frame-options']).toBe('SAMEORIGIN');
    expect(response.headers()['cache-control']).toContain('no-store');

    await expect(page.locator('main').getByTestId('faq-count')).toHaveAttribute('data-count', '7');
    // "Draft FAQ" sorts third by title, inside the list's MaxItems of 5.
    const questions = page.getByTestId('faq-list').locator('summary');
    await expect(questions).toHaveText([
      seed.faq('general-account-page').question,
      seed.faq('general-contact-support').question,
      draft.question,
      seed.faq('billing-refunds').question,
      seed.faq('general-reset-password').question,
    ]);

    // There is no preview cookie: the live page in the same session is still published-only.
    await open(page, '/help');
    await expect(page.locator('main').getByTestId('faq-count')).toHaveAttribute('data-count', '6');
    await expect(page.locator('body')).not.toContainText(draft.question);
  });
});

test.describe('admin (the magazine)', () => {
  test.use({ baseURL: adminOrigin(sites.magazine), storageState: adminState(sites.magazine) });

  test('/wadmin/articlelists lists both lists, and each its own articles', async ({ page }) => {
    for (const [title, articles] of [
      ['News', ['Reader Evening', 'Spring Issue Is Out']],
      ['Stories', ['A Boat for One', 'Crossing the Ice Field', 'Night Trains North']],
    ] as const) {
      await open(page, '/wadmin/articlelists');
      const list = page.locator('a.admin-list-title', { hasText: new RegExp(`^\\s*${title}\\s*$`) });
      await expect(list).toHaveCount(1);
      await list.click();
      await expect(page).toHaveURL(/\/wadmin\/articles\?list=[0-9a-f-]{36}$/i);
      await expect(page.locator('h1')).toHaveText(`${title} — Articles`);
      const titles = (await page.locator('a.admin-list-title').allTextContents()).map((t) => t.trim());
      expect(titles.sort()).toEqual([...articles]);
    }
  });
});
