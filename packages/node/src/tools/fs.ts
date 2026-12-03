import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveSandboxPath } from '../lib/sandbox.js';
import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

export const fsHandlers: ToolHandlerMap = {
  'fs.list_dir': async ({ input, security }) => {
    const { target, rel } = await resolveSandboxPath(
      security.fsRoot,
      typeof input.relativePath === 'string' ? input.relativePath : '.',
    );
    const recursive = Boolean(input.recursive);
    const maxDepth = Math.max(1, Math.min(Number(input.maxDepth ?? 2), 5));
    const entries: Array<{ name: string; type: 'file' | 'dir'; sizeBytes: number }> = [];
    const walk = async (dir: string, prefix: string, depth: number) => {
      const list = await fs.readdir(dir, { withFileTypes: true });
      for (const item of list) {
        const full = path.join(dir, item.name);
        const display = prefix ? `${prefix}/${item.name}` : item.name;
        if (item.isDirectory()) {
          entries.push({ name: display, type: 'dir', sizeBytes: 0 });
          if (recursive && depth < maxDepth) await walk(full, display, depth + 1);
        } else if (item.isFile()) {
          const st = await fs.stat(full);
          entries.push({ name: display, type: 'file', sizeBytes: st.size });
        }
      }
    };
    await walk(target, '', 1);
    return { path: rel, entries };
  },
  'fs.read_file': async ({ input, security }) => {
    const relInput = String(input.relativePath ?? '');
    if (!relInput) throw new ToolExecutionError('INVALID_INPUT', 'relativePath is required.');
    const { target, rel } = await resolveSandboxPath(security.fsRoot, relInput);
    let content: string;
    try {
      content = await fs.readFile(target, 'utf-8');
    } catch {
      throw new ToolExecutionError('FILE_NOT_FOUND', `File "${rel}" does not exist in sandbox.`);
    }
    const allLines = content.split('\n');
    const startLine = Math.max(1, Number(input.startLine ?? 1));
    const endLine = Math.min(allLines.length, Number(input.endLine ?? allLines.length));
    const maxChars = Math.min(Number(input.maxChars ?? security.maxOutputChars ?? 16000), 32000);
    const slice = allLines.slice(startLine - 1, endLine).join('\n');
    const truncated = slice.length > maxChars || endLine < allLines.length;
    return { path: rel, content: slice.slice(0, maxChars), totalLines: allLines.length, truncated };
  },
  'fs.write_file': async ({ input, security }) => {
    const relInput = String(input.relativePath ?? '');
    if (typeof input.content !== 'string') throw new ToolExecutionError('INVALID_INPUT', 'content is required and must be a string.');
    const content = input.content;
    if (!relInput) throw new ToolExecutionError('INVALID_INPUT', 'relativePath is required.');
    const { target, rel } = await resolveSandboxPath(security.fsRoot, relInput, true);
    const overwrite = input.overwrite !== false;
    let existed = false;
    try {
      await fs.access(target);
      existed = true;
    } catch {
      existed = false;
    }
    if (existed && !overwrite) throw new ToolExecutionError('FILE_EXISTS', `File "${rel}" already exists.`);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf-8');
    return { path: rel, bytesWritten: Buffer.byteLength(content, 'utf-8'), created: !existed };
  },
  'fs.search_text': async ({ input, security }) => {
    const query = String(input.query ?? '');
    if (!query) throw new ToolExecutionError('INVALID_INPUT', 'query is required.');
    const { target, root } = await resolveSandboxPath(
      security.fsRoot,
      typeof input.relativePath === 'string' ? input.relativePath : '.',
    );
    const maxResults = Math.min(Number(input.maxResults ?? 50), 200);
    const matches: Array<{ file: string; line: number; snippet: string }> = [];
    const scan = async (dir: string) => {
      const list = await fs.readdir(dir, { withFileTypes: true });
      for (const item of list) {
        if (matches.length >= maxResults) return;
        const full = path.join(dir, item.name);
        if (item.isDirectory()) await scan(full);
        else if (item.isFile()) {
          const text = await fs.readFile(full, 'utf-8').catch(() => '');
          text.split('\n').forEach((lineText, idx) => {
            if (matches.length < maxResults && lineText.includes(query)) {
              matches.push({ file: path.relative(root, full).replace(/\\/g, '/'), line: idx + 1, snippet: lineText.trim().slice(0, 160) });
            }
          });
        }
      }
    };
    await scan(target);
    return { matches, totalMatches: matches.length };
  },
};
