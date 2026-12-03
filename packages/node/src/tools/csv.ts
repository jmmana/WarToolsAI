import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

function parseCsvLines(csvText: string, explicitDelimiter?: string): { headers: string[]; rows: Record<string, unknown>[] } {
  const lines = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };
  const delimiter = explicitDelimiter || (lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',');
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = !inQuotes;
      } else if (c === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else cur += c;
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseLine(lines[0]);
  const rows: Record<string, unknown>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseLine(lines[i]);
    const row: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      const raw = cols[idx] ?? '';
      if (raw === '') row[h] = null;
      else if (/^-?\d+(\.\d+)?$/.test(raw)) row[h] = Number(raw);
      else if (raw === 'true' || raw === 'false') row[h] = raw === 'true';
      else row[h] = raw;
    });
    rows.push(row);
  }
  return { headers, rows };
}

export const csvHandlers: ToolHandlerMap = {
  'csv.parse': ({ input }) => {
    const { headers, rows } = parseCsvLines(String(input.csvText ?? ''), typeof input.delimiter === 'string' ? input.delimiter : undefined);
    const offset = Math.max(0, Number(input.offset ?? 0));
    const limit = Math.max(1, Math.min(Number(input.limit ?? 100), 500));
    const sliced = rows.slice(offset, offset + limit);
    return { headers, rows: sliced, totalRows: rows.length, returnedRows: sliced.length };
  },
  'csv.summarize': ({ input }) => {
    if (typeof input.csvText !== 'string') throw new ToolExecutionError('INVALID_INPUT', 'csvText is required and must be a string.');
    const sampleSize = Math.max(1, Math.min(Number(input.sampleSize ?? 5), 20));
    const { headers, rows } = parseCsvLines(String(input.csvText ?? ''));
    const columns = headers.map((name) => {
      const vals = rows.map((r) => r[name]);
      const nonNull = vals.filter((v) => v !== null && v !== undefined);
      const inferredType =
        nonNull.length === 0
          ? 'unknown'
          : nonNull.every((v) => typeof v === 'number')
            ? 'number'
            : nonNull.every((v) => typeof v === 'boolean')
              ? 'boolean'
              : 'string';
      return {
        name,
        inferredType,
        nullCount: vals.length - nonNull.length,
        sampleValues: Array.from(new Set(nonNull)).slice(0, sampleSize),
      };
    });
    return { rowCount: rows.length, columns };
  },
  'csv.filter_aggregate': ({ input }) => {
    if (typeof input.csvText !== 'string') throw new ToolExecutionError('INVALID_INPUT', 'csvText is required and must be a string.');
    const { rows } = parseCsvLines(String(input.csvText ?? ''));
    const filter = input.filter as { field?: string; op?: string; value?: unknown } | undefined;
    const filtered = filter?.field
      ? rows.filter((r) => {
          const v = r[filter.field!];
          if (filter.op === 'eq') return v === filter.value;
          if (filter.op === 'gt') return Number(v) > Number(filter.value);
          if (filter.op === 'lt') return Number(v) < Number(filter.value);
          if (filter.op === 'contains') return String(v ?? '').includes(String(filter.value ?? ''));
          return true;
        })
      : rows;
    const groupBy = typeof input.groupBy === 'string' && input.groupBy ? input.groupBy : null;
    const aggs = Array.isArray(input.aggregations) ? input.aggregations : [{ field: '*', op: 'count' }];
    const groups = new Map<string, Record<string, unknown>[]>();
    for (const r of filtered) {
      const gKey = groupBy ? String(r[groupBy] ?? 'null') : '__all__';
      const list = groups.get(gKey) ?? [];
      list.push(r);
      groups.set(gKey, list);
    }
    const results = Array.from(groups.entries()).map(([groupVal, groupRows]) => {
      const row: Record<string, unknown> = groupBy ? { [groupBy]: groupVal } : {};
      for (const agg of aggs as Array<{ field: string; op: string }>) {
        const label = `${agg.op}_${agg.field}`;
        if (agg.op === 'count') row[label] = groupRows.length;
        else {
          const nums = groupRows.map((r) => Number(r[agg.field])).filter((n) => !Number.isNaN(n));
          if (agg.op === 'sum') row[label] = nums.reduce((a, b) => a + b, 0);
          else if (agg.op === 'avg') row[label] = nums.length ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(4)) : 0;
          else if (agg.op === 'min') row[label] = nums.length ? Math.min(...nums) : null;
          else if (agg.op === 'max') row[label] = nums.length ? Math.max(...nums) : null;
        }
      }
      return row;
    });
    return { results, matchedRows: filtered.length };
  },
};
