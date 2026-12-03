import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

function detect(text: string): { type: string; suggestedTool: string | null } {
  const sample = Array.from(text).slice(0, 512).join('');
  const t = sample.trim();
  if (!t) return { type: 'empty', suggestedTool: null };
  const lower = t.toLowerCase();
  const lines = t.split('\n').map((l) => l.replace(/\r$/, ''));
  const nonblank = lines.filter((l) => l.trim() !== '');

  if (t[0] === '{' && t.includes('"')) return { type: 'json', suggestedTool: 'json.query' };
  if (t[0] === '[') {
    const next = t.slice(1).trimStart()[0];
    if (next !== undefined && '{["-0123456789tfn]'.includes(next)) return { type: 'json', suggestedTool: 'json.query' };
  }
  if (lower.startsWith('<!doctype html') || lower.startsWith('<html') || (t[0] === '<' && lower.includes('</'))) {
    return { type: 'html', suggestedTool: 'doc.extract_tables' };
  }
  if (
    lines.some((l) => /^#{1,6} /.test(l) || l.startsWith('```') || (l.startsWith('|') && l.includes('---'))) ||
    (t.includes('](') && t.includes('['))
  ) {
    return { type: 'markdown', suggestedTool: 'doc.extract_tables' };
  }
  if (
    nonblank.some((l) => /^(def |function |class |import |const |let |var |public |private |#include|using |package |return )/.test(l.trimStart())) ||
    nonblank.some((l) => l.endsWith(';') || l.endsWith('{'))
  ) {
    return { type: 'code', suggestedTool: 'text.chunk' };
  }
  if (nonblank.length >= 2) {
    const first5 = nonblank.slice(0, 5);
    for (const d of [',', ';', '\t']) {
      const k = first5[0].split(d).length - 1;
      if (k >= 1 && first5.every((l) => l.split(d).length - 1 === k)) return { type: 'csv', suggestedTool: 'csv.parse' };
    }
  }
  const first5 = nonblank.slice(0, 5);
  const yamlLine = /^[ \t]*([A-Za-z0-9_-]+:( .*)?|- .*)$/;
  if ((nonblank[0] === '---' || /^[A-Za-z0-9_-]+:( .*)?$/.test(nonblank[0])) && first5.every((l) => l === '---' || yamlLine.test(l))) {
    return { type: 'yaml', suggestedTool: 'text.chunk' };
  }
  return { type: 'text', suggestedTool: 'text.chunk' };
}

export const docDetectHandlers: ToolHandlerMap = {
  'doc.detect_type': ({ input }) => {
    if (typeof input.text !== 'string') throw new ToolExecutionError('INVALID_INPUT', 'text must be a string.');
    return detect(input.text);
  },
};
