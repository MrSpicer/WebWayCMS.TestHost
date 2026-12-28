import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { signedInAs } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { createItem, createPage, slugOf, sweep } from '../support/content';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { on, RENDERING, WEB } from '../support/sites';

// Publication and end dates on a live host. The stack polls every 5 seconds (Scheduling__PollInterval), so a date a few
// seconds ahead is reached within the test.
test.use({ storageState: ADMIN_STATE });
// One worker runs this file in order: its sweeps would take another worker's items.
test.describe.configure({ mode: 'default' });

const PREFIX = 'E2E Sched ';
const POLL = { timeout: 45_000, intervals: [1_000] };

let web: APIRequestContext;
let rendering: APIRequestContext;
let mcp: McpClient;

const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const status = async (host: APIRequestContext, title: string) => (await host.get(`/${slugOf(title)}`)).status();
const rowOf = (page: Page, title: string) => page.locator('tbody tr', { hasText: title });

test.beforeAll(async () => {
  web = await on('localhost', WEB);
  rendering = await on('localhost', RENDERING);
  mcp = await new McpClient(web).open();
  await sweep(mcp, PREFIX, 'pages', 'contentblocks');
});

test.afterAll(async () => {
  await sweep(mcp, PREFIX, 'pages', 'contentblocks');
  await Promise.all([web.dispose(), rendering.dispose()]);
});

test('a page goes live at its publication date and comes down at its end date, on both hosts', async ({ page }) => {
  test.setTimeout(150_000);
  const title = `${PREFIX}Window ${Date.now()}`;
  const id = await createPage(mcp, title, false, { publicationDate: inSeconds(15), publicationEndDate: inSeconds(40) });
  // Publishing now schedules it instead.
  const answer = await mcp.raw('publish_content', { contentType: 'pages', nodeId: id });
  expect(answer.isError, answer.text).toBe(false);
  expect(answer.text).toContain('Scheduled');
  expect(await status(web, title)).toBe(404);

  await open(page, '/wadmin/pages');
  await expect(rowOf(page, title)).toContainText('Scheduled');

  await expect.poll(() => status(web, title), POLL).toBe(200);
  await expect.poll(() => status(rendering, title), POLL).toBe(200);
  await open(page, '/wadmin/pages');
  await expect(rowOf(page, title)).toContainText(/Live.*Ends/s);

  await expect.poll(() => status(web, title), POLL).toBe(404);
  await expect.poll(() => status(rendering, title), POLL).toBe(404);
  // It went live once: its old start does not put it back.
  await page.waitForTimeout(7_000);
  expect(await status(web, title)).toBe(404);
});

test('a scheduled edit of a live page leaves the live version alone until its date', async ({ page }) => {
  test.setTimeout(90_000);
  const title = `${PREFIX}Update ${Date.now()}`;
  const id = await createPage(mcp, title, true);
  const next = `${title} later`;
  await mcp.call('update_content', { contentType: 'pages', id, fields: { title: next, publicationDate: inSeconds(15) } });
  expect(await (await web.get(`/${slugOf(title)}`)).text()).not.toContain(next);
  await open(page, '/wadmin/pages');
  await expect(rowOf(page, next)).toContainText('Update scheduled');
  await expect.poll(async () => (await (await web.get(`/${slugOf(title)}`)).text()).includes(next), POLL).toBe(true);
});

test('the form takes the dates in local time, and refuses an end before the start', async ({ browser }) => {
  const id = await createItem(mcp, 'contentblocks', { title: `${PREFIX}Form`, content: '<p>x</p>' });
  // Five hours behind UTC in January.
  const context = await browser.newContext({ storageState: ADMIN_STATE, timezoneId: 'America/New_York' });
  const page = await context.newPage();
  const start = page.getByLabel('Publication Date', { exact: true });
  const end = page.getByLabel('Publication End Date', { exact: true });

  await open(page, `/wadmin/contentblocks/edit/${id}`);
  await start.fill('2090-01-10T08:00');
  await end.fill('2090-01-09T08:00');
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await expect(page.locator('main')).toContainText(/end date.*after/i);

  await end.fill('2090-01-11T08:00');
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await expect(page).toHaveURL(/\/wadmin\/contentblocks$/);
  const stored = await mcp.call('get_content', { contentType: 'contentblocks', id });
  expect(stored.publicationDate).toMatch(/^2090-01-10T13:00/);
  expect(stored.publicationEndDate).toMatch(/^2090-01-11T13:00/);
  await open(page, `/wadmin/contentblocks/edit/${id}`);
  await expect(start).toHaveValue('2090-01-10T08:00');
  await context.close();
});

test('someone who may not publish cannot schedule', async ({ browser }) => {
  test.setTimeout(60_000);
  const role = `E2E Sched ${Date.now()}`;
  await mcp.call('create_role', { name: role });
  for (const permission of ['admin.use', 'content.view', 'content.edit'])
    await mcp.call('set_permission_rule', { role, permission, effect: 'Allow' });
  const id = await createItem(mcp, 'contentblocks', { title: `${PREFIX}Refused`, content: '<p>x</p>' });
  const member = await signedInAs(browser, mcp, role);
  try {
    await open(member, `/wadmin/contentblocks/edit/${id}`);
    await member.getByLabel('Publication Date', { exact: true }).fill('2090-01-10T08:00');
    await member.getByRole('button', { name: 'Save as Draft' }).click();
    await expect(member.locator('main')).toContainText(/not allowed|may not|permission/i);
    expect((await mcp.call('get_content', { contentType: 'contentblocks', id })).publicationDate).toBeFalsy();

    // Without a date the same edit is saved.
    await member.getByLabel('Publication Date', { exact: true }).fill('');
    await member.getByRole('button', { name: 'Save as Draft' }).click();
    await expect(member).toHaveURL(/\/wadmin\/contentblocks$/);
  } finally {
    await member.context().close();
  }
});
