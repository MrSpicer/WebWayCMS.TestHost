import { expect, test, type Locator, type Page } from '@playwright/test';

import { adminState } from '../support/admin';
import { open } from '../support/helpers';
import { GUID } from '../support/seed';
import { adminOrigin, sites } from '../support/sites';

// The zone editor side of inheritance on the seeded /account-guide page: the parent FAQ's Related drop zone is edited
// in place, a widget dropped into it starts out showing the FAQ's related topics, and a Single child can pick a
// specific related topic instead of the first. The pick is saved and then put back, so the suite stays re-runnable.
test.use({ baseURL: adminOrigin(sites.shop), storageState: adminState(sites.shop) });
test.describe.configure({ mode: 'serial' });

async function pageId(page: Page): Promise<string> {
  await open(page, '/wadmin/pages');
  const href = await page.locator('a.admin-list-title', { hasText: /^\s*Account Guide\s*$/ }).getAttribute('href');
  const id = href?.split('/').pop() ?? '';
  expect(id, 'node id of the Account Guide page').toMatch(GUID);
  return id;
}

async function openEditor(page: Page): Promise<void> {
  await open(page, `/wadmin/contentzones/page/${await pageId(page)}`);
}

function relatedZone(page: Page): Locator {
  return page.locator('.content-zone-edit[data-zone-name="Related"]');
}

/** The config modal of a zone container, once its form has loaded. */
async function activeModal(page: Page): Promise<Locator> {
  const modal = page.locator('.modal.is-active');
  await expect(modal.locator('.dynamic-properties')).not.toBeEmpty();
  return modal;
}

async function editItem(page: Page, item: Locator): Promise<Locator> {
  await item.locator(':scope > .zone-object-toolbar .zone-edit-item').click();
  return activeModal(page);
}

/** The Single FaqTopic in the Related zone (the one whose config has a TopicId field). */
function singleTopic(page: Page): Locator {
  return relatedZone(page).locator(':scope > .zone-object-edit[data-component-name="FaqTopic"]').nth(1);
}

async function props(modal: Locator): Promise<Record<string, unknown>> {
  return JSON.parse((await modal.locator('.component-props-json').inputValue()) || '{}');
}

async function save(page: Page, modal: Locator): Promise<void> {
  await Promise.all([page.waitForEvent('load'), modal.locator('.save-widget-btn').click()]);
}

async function previewTopic(page: Page): Promise<string | null> {
  await open(page, `/_preview/${await pageId(page)}`);
  return page.getByTestId('faq-related').getByTestId('faq-topic').getAttribute('data-topic');
}

test('the parent FAQ\'s drop zone is edited inside the FAQ, not as unplaced content', async ({ page }) => {
  await openEditor(page);
  const faq = page.locator('.zone-object-edit[data-component-name="Faq"]');
  await expect(faq.locator('.content-zone-edit[data-zone-name="Related"]')).toHaveCount(1);
  await expect(relatedZone(page).locator(':scope > .zone-object-edit')).toHaveCount(2);
  await expect(page.getByText('Unplaced content')).toHaveCount(0);
});

test('a top-level widget offers no inherit toggle', async ({ page }) => {
  await openEditor(page);
  const modal = await editItem(page, page.locator('.zone-object-edit[data-component-name="Faq"]'));
  await expect(modal.locator('.entity-picker-inherit')).toHaveCount(0);
});

test('a widget dropped into the zone starts out inheriting the FAQ\'s topics', async ({ page }) => {
  await openEditor(page);
  await relatedZone(page).locator(':scope > .zone-add-widget .zone-add-btn').click();
  const modal = page.locator('.modal.is-active');
  await modal.locator('.component-selector').selectOption('FaqTopic');
  await expect(modal.locator('.dynamic-properties')).not.toBeEmpty();

  // Single: the first related topic by default, any related topic pickable.
  const single = modal.locator('.entity-picker-inherit[data-inherit-prop="TopicId"]');
  await expect(single).toHaveAttribute('data-inherit-mode', 'inherit');
  await expect(single.locator('.entity-picker-inherit-select option:checked')).toHaveText('FAQ › Topics');
  await expect(single.locator('.entity-picker-inherit-item-field:not(.is-hidden) option')).toHaveText(['First related item', 'General', 'Billing']);
  expect((await props(modal))['TopicId@inherit']).toEqual({ type: 'faqs', relation: 'TopicIds' });

  // List: every related topic.
  await modal.locator('[data-display-mode="List"]').click();
  const list = modal.locator('.entity-picker-inherit[data-inherit-prop="TopicIds"]');
  await expect(list).toHaveAttribute('data-inherit-mode', 'inherit');
  await expect(list.locator('.entity-picker-inherit-select option:checked')).toHaveText('FAQ › Topics');
  expect((await props(modal))['TopicIds@inherit']).toEqual({ type: 'faqs', relation: 'TopicIds' });
});

test('a Single child can pick a specific related topic, and back to the first', async ({ page }) => {
  await openEditor(page);
  let modal = await editItem(page, singleTopic(page));
  const item = modal.locator('.entity-picker-inherit[data-inherit-prop="TopicId"] .entity-picker-inherit-item-field:not(.is-hidden) select');
  await item.selectOption({ label: 'Billing' });
  expect(((await props(modal))['TopicId@inherit'] as { item?: string }).item).toMatch(GUID);
  await save(page, modal);
  expect(await previewTopic(page)).toBe('billing');

  await openEditor(page);
  modal = await editItem(page, singleTopic(page));
  const reopened = modal.locator('.entity-picker-inherit[data-inherit-prop="TopicId"] .entity-picker-inherit-item-field:not(.is-hidden) select');
  await expect(reopened.locator('option:checked')).toHaveText('Billing');
  await reopened.selectOption({ label: 'First related item' });
  expect((await props(modal))['TopicId@inherit']).toEqual({ type: 'faqs', relation: 'TopicIds' });
  await save(page, modal);
  expect(await previewTopic(page)).toBe('general');
});

test('switching to Select item and back round-trips the binding through a save', async ({ page }) => {
  await openEditor(page);
  let modal = await editItem(page, singleTopic(page));
  await modal.locator('.entity-picker-inherit[data-inherit-prop="TopicId"] [data-inherit-mode-value="select"]').click();
  const picker = modal.locator('select.entity-picker[data-prop="TopicId"]');
  await expect(picker).toBeVisible();
  await expect(picker.locator('option', { hasText: 'Billing' })).toHaveCount(1);
  await picker.selectOption({ label: 'Billing' });
  expect((await props(modal))['TopicId@inherit']).toBeNull();
  await save(page, modal);

  modal = await editItem(page, singleTopic(page));
  const toggle = modal.locator('.entity-picker-inherit[data-inherit-prop="TopicId"]');
  await expect(toggle).toHaveAttribute('data-inherit-mode', 'select');
  await toggle.locator('[data-inherit-mode-value="inherit"]').click();
  expect((await props(modal))['TopicId@inherit']).toEqual({ type: 'faqs', relation: 'TopicIds' });
  await save(page, modal);

  modal = await editItem(page, singleTopic(page));
  await expect(modal.locator('.entity-picker-inherit[data-inherit-prop="TopicId"]')).toHaveAttribute('data-inherit-mode', 'inherit');
});
