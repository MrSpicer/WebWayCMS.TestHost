import { expect, test } from '@playwright/test';

import { McpClient } from '../support/mcp';
import { on } from '../support/sites';
import { calledTools } from '../support/tool-calls';

// The last project of a full run: every tool the server offers was called by some test.
test('no MCP tool is left without a test', async () => {
  const web = await on('localhost');
  const tools = await (await new McpClient(web).open()).tools();
  expect(tools.length).toBeGreaterThan(80);
  const called = calledTools();
  expect(tools.filter((name) => !called.has(name)), 'tools that no test calls').toEqual([]);
  await web.dispose();
});
