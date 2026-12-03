import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

function validateJsonSchemaSimple(
  data: unknown,
  schema: Record<string, any>,
  currentPath = '$',
): Array<{ path: string; message: string }> {
  const errors: Array<{ path: string; message: string }> = [];
  if (schema.type) {
    const actualType = Array.isArray(data) ? 'array' : data === null ? 'null' : typeof data;
    const expected = schema.type === 'integer' ? 'number' : schema.type;
    if (actualType !== expected) {
      errors.push({ path: currentPath, message: `Expected ${schema.type}, got ${actualType}` });
      return errors;
    }
  }
  if (typeof data === 'number') {
    if (typeof schema.minimum === 'number' && data < schema.minimum) {
      errors.push({ path: currentPath, message: `Value ${data} is less than minimum ${schema.minimum}` });
    }
    if (typeof schema.maximum === 'number' && data > schema.maximum) {
      errors.push({ path: currentPath, message: `Value ${data} exceeds maximum ${schema.maximum}` });
    }
  }
  if (typeof data === 'string') {
    if (typeof schema.minLength === 'number' && data.length < schema.minLength) {
      errors.push({ path: currentPath, message: `Length must be >= ${schema.minLength}` });
    }
    if (typeof schema.maxLength === 'number' && data.length > schema.maxLength) {
      errors.push({ path: currentPath, message: `Length must be <= ${schema.maxLength}` });
    }
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(data)) {
    errors.push({ path: currentPath, message: `Value must be one of: ${schema.enum.join(', ')}` });
  }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (!(reqKey in obj) || obj[reqKey] === undefined) {
          errors.push({ path: `${currentPath}.${reqKey}`, message: 'Required field is missing' });
        }
      }
    }
    if (schema.properties && typeof schema.properties === 'object') {
      for (const [k, propSchema] of Object.entries(schema.properties)) {
        if (k in obj && propSchema && typeof propSchema === 'object') {
          errors.push(...validateJsonSchemaSimple(obj[k], propSchema as Record<string, any>, `${currentPath}.${k}`));
        }
      }
    }
  }
  return errors;
}

function queryJsonPath(root: unknown, expr: string): unknown[] {
  const clean = expr.trim().replace(/^\$\.?/, '');
  if (!clean) return [root];
  const tokens = clean.replace(/\[(\d+|\*)\]/g, '.$1').split('.').filter(Boolean);
  let current: unknown[] = [root];
  for (const token of tokens) {
    const next: unknown[] = [];
    for (const item of current) {
      if (token === '*') {
        if (Array.isArray(item)) next.push(...item);
        else if (item && typeof item === 'object') next.push(...Object.values(item));
      } else if (/^\d+$/.test(token) && Array.isArray(item)) {
        const idx = Number(token);
        if (idx < item.length) next.push(item[idx]);
      } else if (item && typeof item === 'object' && !Array.isArray(item)) {
        const rec = item as Record<string, unknown>;
        if (token in rec) next.push(rec[token]);
      }
    }
    current = next;
  }
  return current;
}

function escapeNewlinesInStrings(raw: string): string {
  let out = '';
  let inStr = false;
  let esc = false;
  for (const ch of raw) {
    if (inStr) {
      if (esc) { esc = false; out += ch; continue; }
      if (ch === '\\') { esc = true; out += ch; continue; }
      if (ch === '"') { inStr = false; out += ch; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') { out += '\\r'; continue; }
      out += ch;
    } else {
      if (ch === '"') inStr = true;
      out += ch;
    }
  }
  return out;
}

export const jsonHandlers: ToolHandlerMap = {
  'json.query': ({ input }) => {
    let parsed = input.data;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        throw new ToolExecutionError('INVALID_INPUT', 'data string is not valid JSON.');
      }
    }
    const matches = queryJsonPath(parsed, String(input.expression ?? '$'));
    return { matches, count: matches.length };
  },
  'json.repair': ({ input }) => {
    let raw = String(input.rawText ?? '');
    const fixesApplied: string[] = [];
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fenced) {
      raw = fenced[1];
      fixesApplied.push('stripped_markdown_fence');
    }
    raw = raw.trim();
    if (/,\s*[}\]]/.test(raw)) {
      raw = raw.replace(/,\s*([}\]])/g, '$1');
      fixesApplied.push('removed_trailing_commas');
    }
    if (/'/.test(raw) && !/"/.test(raw)) {
      raw = raw.replace(/'/g, '"');
      fixesApplied.push('normalized_single_quotes');
    }
    const escaped = escapeNewlinesInStrings(raw);
    if (escaped !== raw) {
      raw = escaped;
      fixesApplied.push('escaped_newlines_in_strings');
    }
    const openBraces = (raw.match(/\{/g) || []).length - (raw.match(/\}/g) || []).length;
    if (openBraces > 0) {
      raw += '}'.repeat(openBraces);
      fixesApplied.push('closed_missing_braces');
    }
    const openBrackets = (raw.match(/\[/g) || []).length - (raw.match(/\]/g) || []).length;
    if (openBrackets > 0) {
      raw += ']'.repeat(openBrackets);
      fixesApplied.push('closed_missing_brackets');
    }
    try {
      return { repaired: true, data: JSON.parse(raw), fixesApplied, repairsApplied: [...fixesApplied] };
    } catch {
      throw new ToolExecutionError('REPAIR_FAILED', 'Could not repair malformed JSON input.');
    }
  },
  'json.validate': ({ input }) => {
    if (!input.schema || typeof input.schema !== 'object') {
      throw new ToolExecutionError('INVALID_INPUT', 'schema object is required.');
    }
    const errors = validateJsonSchemaSimple(input.data, input.schema as Record<string, any>);
    return { valid: errors.length === 0, errors };
  },
  'json.diff': ({ input }) => {
    const isObj = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
    if (!isObj(input.before) || !isObj(input.after)) {
      throw new ToolExecutionError('INVALID_INPUT', 'before and after must be JSON objects.');
    }
    const before = input.before as Record<string, unknown>;
    const after = input.after as Record<string, unknown>;
    const added: Record<string, unknown> = {};
    const removed: Record<string, unknown> = {};
    const modified: Record<string, { before: unknown; after: unknown }> = {};
    for (const k of Object.keys(after)) {
      if (!(k in before)) added[k] = after[k];
      else if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) modified[k] = { before: before[k], after: after[k] };
    }
    for (const k of Object.keys(before)) {
      if (!(k in after)) removed[k] = before[k];
    }
    return {
      hasChanges: Object.keys(added).length > 0 || Object.keys(removed).length > 0 || Object.keys(modified).length > 0,
      added,
      removed,
      modified,
    };
  },
  'json.flatten': ({ input }) => {
    const data = input.data;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new ToolExecutionError('INVALID_INPUT', 'data must be a JSON object.');
    }
    const mode = input.mode === 'unflatten' ? 'unflatten' : 'flatten';
    const sep = typeof input.separator === 'string' && input.separator ? input.separator : '.';
    if (mode === 'flatten') {
      const out: Record<string, unknown> = {};
      const walk = (obj: Record<string, unknown>, prefix = '') => {
        for (const [k, v] of Object.entries(obj)) {
          const key = prefix ? `${prefix}${sep}${k}` : k;
          if (v && typeof v === 'object' && !Array.isArray(v)) walk(v as Record<string, unknown>, key);
          else out[key] = v;
        }
      };
      walk(data as Record<string, unknown>);
      return { result: out };
    }
    const out: Record<string, any> = {};
    for (const [flatKey, val] of Object.entries(data as Record<string, unknown>)) {
      const parts = flatKey.split(sep);
      let cur = out;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
        cur = cur[parts[i]];
      }
      cur[parts[parts.length - 1]] = val;
    }
    return { result: out };
  },
};
