import { expect, type APIRequestContext } from '@playwright/test';

import { recordToolCall } from './tool-calls';

// A minimal MCP client over streamable HTTP for specs that write through the tools (the admin's seeded token from
// WebWayCMS.TestHost/docker-compose.yml, a throwaway test stack).
const apiKey = process.env.MCP_APIKEY ?? '9d7437edbe9cd29b4b71f53a51b66378bc3b1808355a7e47';

export interface McpResult {
  isError: boolean;
  text: string;
}

export class McpClient {
  private session = '';

  constructor(private readonly request: APIRequestContext, private readonly key: string = apiKey) {}

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.key}`,
      Accept: 'application/json, text/event-stream',
      ...(this.session ? { 'Mcp-Session-Id': this.session } : {}),
    };
  }

  private static async sse(res: Awaited<ReturnType<APIRequestContext['post']>>): Promise<any> {
    const line = (await res.text()).split('\n').reverse().find((l) => l.startsWith('data: '));
    expect(line, 'SSE data line').not.toBeUndefined();
    return JSON.parse(line!.slice('data: '.length));
  }

  async open(): Promise<this> {
    const res = await this.request.post('/mcp', {
      headers: this.headers(),
      data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'e2e', version: '1.0' } } },
    });
    expect(res.status(), 'MCP initialize').toBe(200);
    this.session = res.headers()['mcp-session-id'] ?? '';
    await this.request.post('/mcp', { headers: this.headers(), data: { jsonrpc: '2.0', method: 'notifications/initialized' } });
    return this;
  }

  /** The names of the tools the server offers this caller. */
  async tools(): Promise<string[]> {
    const res = await this.request.post('/mcp', { headers: this.headers(), data: { jsonrpc: '2.0', id: 3, method: 'tools/list' } });
    return (await McpClient.sse(res)).result.tools.map((t: { name: string }) => t.name);
  }

  /** Calls a tool and returns its raw result (an error result is not thrown). */
  async raw(name: string, args: Record<string, unknown>): Promise<McpResult> {
    recordToolCall(name);
    const res = await this.request.post('/mcp', {
      headers: this.headers(),
      data: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } },
    });
    expect(res.status(), `status of ${name}`).toBe(200);
    const json = await McpClient.sse(res);
    return { isError: !!json.result.isError, text: json.result.content[0].text as string };
  }

  /** Calls a tool that must succeed and returns its parsed JSON result. */
  async call(name: string, args: Record<string, unknown>): Promise<any> {
    const result = await this.raw(name, args);
    expect(result.isError, `${name}: ${result.text}`).toBe(false);
    const parsed = JSON.parse(result.text);
    if (parsed && typeof parsed === 'object' && 'success' in parsed) expect(parsed.success, `${name}: ${result.text}`).toBe(true);
    return parsed;
  }
}
