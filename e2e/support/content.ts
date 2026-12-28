import { expect, type Page } from '@playwright/test';

import type { McpClient } from './mcp';
import { GUID } from './seed';

/** A slug from a title: "E2E Sched Later" -> "e2e-sched-later". */
export const slugOf = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** Creates an item (a draft unless `publish`) and returns its node id. */
export async function createItem(mcp: McpClient, contentType: string, fields: Record<string, unknown>, publish = false): Promise<string> {
  const { nodeId } = await mcp.call('create_content', { contentType, fields });
  expect(nodeId, `node id of '${fields.title}'`).toMatch(GUID);
  if (publish) await mcp.call('publish_content', { contentType, nodeId });
  return nodeId;
}

/** Creates a GenericPage at /{slug of the title}. */
export const createPage = (mcp: McpClient, title: string, publish = false, fields: Record<string, unknown> = {}): Promise<string> =>
  createItem(mcp, 'pages', { title, slug: slugOf(title), controllerName: 'GenericPage', ...fields }, publish);

/** Every item of a type, in the default language. */
export async function listAll(mcp: McpClient, contentType: string): Promise<{ id: string; title: string }[]> {
  const all: { id: string; title: string }[] = [];
  for (let skip = 0; ; skip += 200) {
    const page = await mcp.call('list_content', { contentType, skip, take: 200 });
    all.push(...page.items);
    if (skip + 200 >= page.total) return all;
  }
}

/** Deletes every item whose title starts with `prefix`, for good. A spec sweeps before and after, so it can run again on one stack. */
export async function sweep(mcp: McpClient, prefix: string, ...contentTypes: string[]): Promise<void> {
  for (const contentType of contentTypes)
    for (const item of (await listAll(mcp, contentType)).filter((i) => i.title.startsWith(prefix)))
      await mcp.raw('delete_content', { contentType, id: item.id });
  const bin = await mcp.call('list_deleted_content', { take: 200 });
  for (const entry of bin.items.filter((e: { title: string }) => e.title.startsWith(prefix)))
    await mcp.raw('purge_deleted_content', { entryId: entry.entryId });
}

/** Adds a widget to a page's own zone as the zone editor does, with the session of `page`. A draft until the page publishes. */
export async function addWidget(
  page: Page, pageId: string, componentName: string, properties: Record<string, unknown>, slotName = 'Main', metadata: Record<string, unknown> = {},
): Promise<{ itemId: string; zoneId: string }> {
  await page.goto('/wadmin');
  const token = await page.locator('meta[name="csrf-token"]').getAttribute('content');
  const response = await page.request.post('/api/contentzones/items', {
    headers: { RequestVerificationToken: token! },
    data: {
      componentName, parentPageNodeId: pageId, slotName,
      componentPropertiesJson: JSON.stringify(properties), metadataJson: JSON.stringify(metadata),
    },
  });
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

/** A RichText widget with one paragraph. */
export const addText = (page: Page, pageId: string, text: string) => addWidget(page, pageId, 'RichText', { Content: `<p>${text}</p>` });
