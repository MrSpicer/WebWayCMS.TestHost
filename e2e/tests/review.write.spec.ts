import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { signedInAs } from '../support/account';
import { ADMIN_STATE } from '../support/admin';
import { createItem, sweep } from '../support/content';
import { open } from '../support/helpers';
import { McpClient } from '../support/mcp';
import { on } from '../support/sites';

// The approval path through the screens: an Editor submits, an Admin rejects and approves, the Editor publishes. Only FAQ
// topics need approval here, which no other spec edits on this site.
test.use({ storageState: ADMIN_STATE });
// One worker runs this file in order: its sweeps would take another worker's items.
test.describe.configure({ mode: 'default' });

const PREFIX = 'E2E Review ';
const TYPE = 'faqtopics';

let web: APIRequestContext;
let mcp: McpClient;
let editor: Page;

test.beforeAll(async ({ browser }) => {
  web = await on('localhost');
  mcp = await new McpClient(web).open();
  await sweep(mcp, PREFIX, TYPE);
  editor = await signedInAs(browser, mcp, 'Editor');
});

test.afterAll(async () => {
  await editor.context().close();
  await sweep(mcp, PREFIX, TYPE);
  await web.dispose();
});

test('a submitted draft waits on the Dashboard, is rejected with a reason, then approved and published', async ({ page }) => {
  test.setTimeout(60_000);
  const title = `${PREFIX}Topic`;
  const nodeId = await createItem(mcp, TYPE, { title, slug: 'e2e-review-topic' });
  const edit = `/wadmin/${TYPE}/edit/${nodeId}`;
  const row = (on: Page) => on.locator('tbody tr', { hasText: title });
  // A draft in review shows the review actions whether or not its type needs approval.
  await mcp.call('review_content', { contentType: TYPE, nodeId, action: 'submit' });

  await open(page, '/wadmin');
  const waiting = page.getByTestId('dashboard-awaiting-review');
  await expect(waiting).toContainText(title);
  // The Editor may not approve, so nothing waits for them.
  await open(editor, '/wadmin');
  await expect(editor.getByTestId('dashboard-awaiting-review')).toHaveCount(0);

  await waiting.locator('tr', { hasText: title }).getByRole('link', { name: 'Review' }).click();
  await expect(page).toHaveURL(new RegExp(nodeId));
  await page.getByLabel('Reason for rejecting').fill('needs a summary');
  await page.getByRole('button', { name: 'Reject' }).click();
  await open(page, `/wadmin/${TYPE}/versions/${nodeId}`);
  await expect(page.locator('tbody')).toContainText('needs a summary');

  await open(editor, edit);
  await editor.locator('#Title').fill(`${title} again`);
  await editor.getByRole('button', { name: 'Save as Draft' }).click();
  await mcp.call('review_content', { contentType: TYPE, nodeId, action: 'submit' });
  await open(editor, `/wadmin/${TYPE}`);
  await expect(row(editor)).toContainText('In review');
  await open(editor, edit);
  await expect(editor.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  await open(page, edit);
  await page.getByRole('button', { name: 'Approve' }).click();
  await open(editor, `/wadmin/${TYPE}`);
  await expect(row(editor)).toContainText('Approved');
  await mcp.call('publish_content', { contentType: TYPE, nodeId });
  await open(editor, `/wadmin/${TYPE}`);
  await expect(row(editor)).toContainText('Live');
  await open(page, '/wadmin');
  await expect(page.locator('main')).not.toContainText(/Awaiting Review[\s\S]*E2E Review[\s\S]*Recent/);
});
