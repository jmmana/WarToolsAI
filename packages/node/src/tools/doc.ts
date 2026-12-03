import { stripHtmlTags } from '../lib/html.js';
import type { ToolHandlerMap } from './context.js';

export const docHandlers: ToolHandlerMap = {
  'doc.extract_tables': ({ input }) => {
    const content = String(input.content ?? '');
    const format = String(input.format ?? 'markdown');
    const tables: Array<{ headers: string[]; rows: Record<string, string>[] }> = [];
    if (format === 'markdown') {
      const lines = content.split('\n').map((l) => l.trim());
      for (let i = 0; i < lines.length - 1; i++) {
        if (lines[i].startsWith('|') && /^\|[\s:|-]+\|?$/.test(lines[i + 1])) {
          const headers = lines[i].split('|').slice(1, -1).map((s) => s.trim());
          const rows: Record<string, string>[] = [];
          let j = i + 2;
          while (j < lines.length && lines[j].startsWith('|')) {
            const cells = lines[j].split('|').slice(1, -1).map((s) => s.trim());
            const rowObj: Record<string, string> = {};
            headers.forEach((h, idx) => {
              rowObj[h] = cells[idx] ?? '';
            });
            rows.push(rowObj);
            j++;
          }
          tables.push({ headers, rows });
          i = j;
        }
      }
    } else {
      const tableMatches = content.match(/<table[\s\S]*?<\/table>/gi) ?? [];
      for (const tbl of tableMatches) {
        const rowMatches = tbl.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
        if (rowMatches.length === 0) continue;
        const extractCells = (tr: string) => (tr.match(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi) ?? []).map((c) => stripHtmlTags(c));
        const headers = extractCells(rowMatches[0] ?? '');
        const rows = rowMatches.slice(1).map((tr) => {
          const cells = extractCells(tr);
          const obj: Record<string, string> = {};
          headers.forEach((h, idx) => {
            obj[h] = cells[idx] ?? '';
          });
          return obj;
        });
        tables.push({ headers, rows });
      }
    }
    return { tables, tableCount: tables.length };
  },
  'doc.to_markdown_report': ({ input }) => {
    const title = String(input.title ?? 'Report');
    const summary = typeof input.summary === 'string' ? input.summary : '';
    const sections = Array.isArray(input.sections) ? input.sections : [];
    const out: string[] = [`# ${title}`, ''];
    if (summary) out.push(summary, '');
    for (const sec of sections as Array<{ heading?: string; body?: string; table?: Record<string, unknown>[] }>) {
      if (sec.heading) out.push(`## ${sec.heading}`, '');
      if (sec.body) out.push(sec.body, '');
      if (Array.isArray(sec.table) && sec.table.length > 0) {
        const cols = Object.keys(sec.table[0]);
        out.push(`| ${cols.join(' | ')} |`);
        out.push(`| ${cols.map(() => '---').join(' | ')} |`);
        for (const row of sec.table) out.push(`| ${cols.map((c) => String(row[c] ?? '')).join(' | ')} |`);
        out.push('');
      }
    }
    const markdown = out.join('\n').trim();
    return { markdown, charCount: markdown.length };
  },
};
