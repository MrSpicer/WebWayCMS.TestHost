import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

// Which MCP tools a run called, for tests/mcp-guard.last.spec.ts. Each worker process writes a file of its own.
const FOLDER = path.join(__dirname, '..', '.mcp-calls');

export const forgetToolCalls = () => rmSync(FOLDER, { recursive: true, force: true });

export function recordToolCall(name: string): void {
  mkdirSync(FOLDER, { recursive: true });
  appendFileSync(path.join(FOLDER, String(process.pid)), `${name}\n`);
}

export function calledTools(): Set<string> {
  mkdirSync(FOLDER, { recursive: true });
  return new Set(readdirSync(FOLDER).flatMap((file) => readFileSync(path.join(FOLDER, file), 'utf8').split('\n')));
}
