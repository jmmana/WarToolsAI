import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { WARTOOLS_CATALOG } from '../src/shared/catalog.ts';
import { DEFAULT_CONFIG, resolveSelectors } from '../src/shared/presets.ts';
import type {
  ScratchpadNote,
  ScratchpadStep,
  SessionSnapshot,
  TraceEvent,
  WarToolEnvelope,
  WarToolsConfig,
} from '../src/shared/types.ts';

interface KvEntry {
  value: unknown;
  updatedAt: string;
  expiresAtMs: number | null;
}

interface CheckpointData {
  name: string;
  timestamp: string;
  kv: Array<{ namespace: string; key: string; entry: KvEntry }>;
  scratchpad: {
    goal: string;
    steps: ScratchpadStep[];
    notes: ScratchpadNote[];
  };
}

interface SessionState {
  kv: Map<string, Map<string, KvEntry>>;
  scratchpad: {
    goal: string;
    steps: ScratchpadStep[];
    notes: ScratchpadNote[];
  };
  checkpoints: Map<string, CheckpointData>;
  traces: TraceEvent[];
}

const sessions = new Map<string, SessionState>();

function getSession(sessionId = 'default'): SessionState {
  let session = sessions.get(sessionId);
  if (!session) {
    session = {
      kv: new Map(),
      scratchpad: { goal: '', steps: [], notes: [] },
      checkpoints: new Map(),
      traces: [],
    };
    sessions.set(sessionId, session);
  }
  return session;
}

export function getSessionSnapshot(sessionId = 'default'): SessionSnapshot {
  const session = getSession(sessionId);
  const now = Date.now();
  const kvList: SessionSnapshot['kv'] = [];

  for (const [namespace, nsMap] of session.kv.entries()) {
    for (const [key, entry] of nsMap.entries()) {
      if (entry.expiresAtMs !== null && entry.expiresAtMs <= now) {
        nsMap.delete(key);
        continue;
      }
      kvList.push({
        namespace,
        key,
        value: entry.value,
        updatedAt: entry.updatedAt,
        expiresAt: entry.expiresAtMs ? new Date(entry.expiresAtMs).toISOString() : null,
      });
    }
  }

  return {
    sessionId,
    kv: kvList,
    scratchpad: {
      goal: session.scratchpad.goal,
      steps: [...session.scratchpad.steps],
      notes: [...session.scratchpad.notes],
    },
    checkpoints: Array.from(session.checkpoints.values()).map((c) => ({
      name: c.name,
      timestamp: c.timestamp,
    })),
    traces: [...session.traces],
  };
}

export function resetSessionState(sessionId = 'default'): void {
  sessions.delete(sessionId);
}

class ToolExecutionError extends Error {
  code: string;
  recoverable: boolean;

  constructor(code: string, message: string, recoverable = true) {
    super(message);
    this.code = code;
    this.recoverable = recoverable;
  }
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    return (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80:') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.')
    );
  }
  return false;
}

function isDomainAllowed(hostname: string, allowDomains: string[]): boolean {
  const host = hostname.toLowerCase();
  if (allowDomains.length === 0) return false;
  return allowDomains.some((pattern) => {
    const clean = pattern.trim().toLowerCase();
    if (!clean) return false;
    if (clean === '*') return true;
    return host === clean || host.endsWith(`.${clean}`);
  });
}

async function safeFetchText(
  rawUrl: string,
  config: WarToolsConfig,
  headers?: Record<string, string>,
  overrideTimeoutMs?: number,
): Promise<{ statusCode: number; contentType: string; body: string; finalUrl: string }> {
  let currentUrl: URL;
  try {
    currentUrl = new URL(rawUrl);
  } catch {
    throw new ToolExecutionError('INVALID_INPUT', 'Provided URL is not valid.');
  }

  const timeoutMs = Math.min(overrideTimeoutMs ?? config.security.timeoutMs ?? 10000, 15000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let redirectCount = 0; redirectCount < 4; redirectCount++) {
      if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
        throw new ToolExecutionError('UNSUPPORTED_PROTOCOL', 'Only http and https URLs are permitted.');
      }

      const host = currentUrl.hostname;
      if (!isDomainAllowed(host, config.security.httpAllowDomains)) {
        throw new ToolExecutionError(
          'DOMAIN_NOT_ALLOWED',
          `Domain "${host}" is not in security.httpAllowDomains.`,
        );
      }

      if (net.isIP(host)) {
        if (isPrivateIp(host)) {
          throw new ToolExecutionError('PRIVATE_NETWORK_BLOCKED', 'Private or loopback IP targets are blocked.');
        }
      } else {
        const records = await dns.lookup(host, { all: true }).catch(() => []);
        if (records.length === 0) {
          throw new ToolExecutionError('DNS_RESOLUTION_FAILED', `Could not resolve hostname "${host}".`);
        }
        if (records.some((r) => isPrivateIp(r.address))) {
          throw new ToolExecutionError('PRIVATE_NETWORK_BLOCKED', 'Target resolved to a private or loopback IP.');
        }
      }

      const response = await fetch(currentUrl.toString(), {
        method: 'GET',
        headers: {
          'User-Agent': 'WarToolsAI/0.1',
          ...(headers ?? {}),
        },
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new ToolExecutionError('REDIRECT_ERROR', 'Redirect response missing Location header.');
        }
        currentUrl = new URL(location, currentUrl);
        continue;
      }

      const contentType = response.headers.get('content-type') ?? 'text/plain';
      const maxBytes = Math.max(config.security.maxOutputChars * 4, 64000);
      const buffer = await response.arrayBuffer();
      const text = new TextDecoder('utf-8', { fatal: false }).decode(
        buffer.byteLength > maxBytes ? buffer.slice(0, maxBytes) : buffer,
      );

      return {
        statusCode: response.status,
        contentType,
        body: text,
        finalUrl: currentUrl.toString(),
      };
    }
    throw new ToolExecutionError('TOO_MANY_REDIRECTS', 'Exceeded maximum allowed redirects.');
  } catch (err) {
    if (err instanceof ToolExecutionError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ToolExecutionError('TIMEOUT', `HTTP request exceeded ${timeoutMs}ms timeout.`);
    }
    throw new ToolExecutionError(
      'HTTP_REQUEST_FAILED',
      err instanceof Error ? err.message : 'Network request failed.',
    );
  } finally {
    clearTimeout(timer);
  }
}

function getWorkspaceRoot(): string {
  return path.resolve(process.cwd(), 'workspace');
}

async function resolveSandboxPath(relativePath = '.'): Promise<{ root: string; target: string; rel: string }> {
  const root = getWorkspaceRoot();
  await fs.mkdir(root, { recursive: true });
  const realRoot = await fs.realpath(root);
  const candidate = path.resolve(realRoot, relativePath || '.');
  const rel = path.relative(realRoot, candidate);

  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new ToolExecutionError(
      'SANDBOX_PATH_DENIED',
      'Requested path escapes the configured fsRoot (./workspace).',
    );
  }

  return { root: realRoot, target: candidate, rel: rel === '' ? '.' : rel };
}

function formatInTimezone(date: Date, timezone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);

    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
    const dateStr = `${get('year')}-${get('month')}-${get('day')}`;
    const hour = get('hour') === '24' ? '00' : get('hour');
    const timeStr = `${hour}:${get('minute')}:${get('second')}`;

    const tzOffsetParts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'shortOffset',
    }).formatToParts(date);
    const offsetRaw = tzOffsetParts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    let offsetIso = 'Z';
    const match = offsetRaw.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (match) {
      const sign = match[1];
      const h = match[2].padStart(2, '0');
      const m = (match[3] ?? '00').padStart(2, '0');
      offsetIso = `${sign}${h}:${m}`;
    }

    const weekday = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'long',
    }).format(date);

    return {
      iso: `${dateStr}T${timeStr}${offsetIso}`,
      date: dateStr,
      time: timeStr,
      weekday,
      offsetIso,
    };
  } catch {
    throw new ToolExecutionError('INVALID_TIMEZONE', `Unknown IANA timezone "${timezone}".`);
  }
}

// Safe recursive-descent math parser (no eval / Function)
function evaluateMathAst(expression: string): number {
  let pos = 0;
  const src = expression.trim();
  if (!src) throw new ToolExecutionError('EXPRESSION_ERROR', 'Expression cannot be empty.');

  const skipWs = () => {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
  };

  const peek = () => {
    skipWs();
    return src[pos];
  };

  const parseExpression = (): number => parseAddSub();

  const parseAddSub = (): number => {
    let left = parseMulDiv();
    while (true) {
      const ch = peek();
      if (ch === '+') {
        pos++;
        left += parseMulDiv();
      } else if (ch === '-') {
        pos++;
        left -= parseMulDiv();
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): number => {
    let left = parsePower();
    while (true) {
      const ch = peek();
      if (ch === '*') {
        pos++;
        left *= parsePower();
      } else if (ch === '/') {
        pos++;
        const denom = parsePower();
        if (denom === 0) throw new ToolExecutionError('DIVISION_BY_ZERO', 'Division by zero.');
        left /= denom;
      } else if (ch === '%') {
        pos++;
        const denom = parsePower();
        if (denom === 0) throw new ToolExecutionError('DIVISION_BY_ZERO', 'Modulo by zero.');
        left %= denom;
      } else {
        break;
      }
    }
    return left;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    if (peek() === '^') {
      pos++;
      return Math.pow(base, parsePower());
    }
    return base;
  };

  const parseUnary = (): number => {
    const ch = peek();
    if (ch === '-') {
      pos++;
      return -parseUnary();
    }
    if (ch === '+') {
      pos++;
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const ch = peek();
    if (ch === '(') {
      pos++;
      const val = parseExpression();
      if (peek() !== ')') throw new ToolExecutionError('EXPRESSION_ERROR', 'Missing closing parenthesis.');
      pos++;
      return val;
    }

    if (/[0-9.]/.test(ch)) {
      const start = pos;
      while (pos < src.length && /[0-9.]/.test(src[pos])) pos++;
      const num = Number(src.slice(start, pos));
      if (Number.isNaN(num)) throw new ToolExecutionError('EXPRESSION_ERROR', 'Invalid number literal.');
      return num;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      const start = pos;
      while (pos < src.length && /[a-zA-Z0-9_]/.test(src[pos])) pos++;
      const ident = src.slice(start, pos).toLowerCase();
      if (ident === 'pi') return Math.PI;
      if (ident === 'e') return Math.E;

      if (peek() !== '(') {
        throw new ToolExecutionError('EXPRESSION_ERROR', `Unknown identifier "${ident}".`);
      }
      pos++;
      const args: number[] = [];
      if (peek() !== ')') {
        while (true) {
          args.push(parseExpression());
          if (peek() === ',') {
            pos++;
          } else {
            break;
          }
        }
      }
      if (peek() !== ')') {
        throw new ToolExecutionError('EXPRESSION_ERROR', `Expected ")" after ${ident} arguments.`);
      }
      pos++;

      switch (ident) {
        case 'round': {
          const digits = args[1] ?? 0;
          const factor = Math.pow(10, digits);
          return Math.round(args[0] * factor) / factor;
        }
        case 'ceil':
          return Math.ceil(args[0]);
        case 'floor':
          return Math.floor(args[0]);
        case 'sqrt':
          if (args[0] < 0) throw new ToolExecutionError('EXPRESSION_ERROR', 'sqrt input must be non-negative.');
          return Math.sqrt(args[0]);
        case 'abs':
          return Math.abs(args[0]);
        case 'min':
          return Math.min(...args);
        case 'max':
          return Math.max(...args);
        default:
          throw new ToolExecutionError('EXPRESSION_ERROR', `Unsupported function "${ident}".`);
      }
    }

    throw new ToolExecutionError('EXPRESSION_ERROR', `Unexpected character "${ch ?? 'EOF'}".`);
  };

  const result = parseExpression();
  skipWs();
  if (pos < src.length) {
    throw new ToolExecutionError('EXPRESSION_ERROR', `Unexpected trailing token near "${src.slice(pos)}".`);
  }
  return result;
}

function parseCsvLines(csvText: string, explicitDelimiter?: string): { headers: string[]; rows: Record<string, unknown>[] } {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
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
        } else {
          inQuotes = !inQuotes;
        }
      } else if (c === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += c;
      }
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
      if (raw === '') {
        row[h] = null;
      } else if (/^-?\d+(\.\d+)?$/.test(raw)) {
        row[h] = Number(raw);
      } else if (raw === 'true' || raw === 'false') {
        row[h] = raw === 'true';
      } else {
        row[h] = raw;
      }
    });
    rows.push(row);
  }
  return { headers, rows };
}

function luhnValid(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function htmlToMarkdown(html: string, includeLinks = true): { title: string; markdown: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripHtmlTags(titleMatch[1]) : 'Untitled';

  let clean = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '');

  clean = clean
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, '\n$1\n');

  if (includeLinks) {
    clean = clean.replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)');
  }

  const markdown = clean
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { title, markdown };
}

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

  const tokens = clean
    .replace(/\[(\d+|\*)\]/g, '.$1')
    .split('.')
    .filter(Boolean);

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

export async function executeWarTool(
  toolName: string,
  input: Record<string, unknown> = {},
  config: WarToolsConfig = DEFAULT_CONFIG,
): Promise<WarToolEnvelope> {
  const start = performance.now();

  const descriptor = WARTOOLS_CATALOG.find((t) => t.name === toolName);
  if (!descriptor) {
    return {
      ok: false,
      tool: toolName,
      data: null,
      error: {
        code: 'TOOL_NOT_FOUND',
        message: `Tool "${toolName}" is not registered in the WarToolsAI catalog.`,
        recoverable: false,
      },
      meta: { durationMs: Math.round(performance.now() - start), truncated: false },
    };
  }

  const activeTools = resolveSelectors(WARTOOLS_CATALOG, config.preset, config.enable);
  if (!activeTools.has(toolName)) {
    return {
      ok: false,
      tool: toolName,
      data: null,
      error: {
        code: 'TOOL_DISABLED',
        message: `Tool "${toolName}" is disabled under the active Default-Off policy. Enable it explicitly or select a preset.`,
        recoverable: true,
      },
      meta: { durationMs: Math.round(performance.now() - start), truncated: false },
    };
  }

  try {
    const data = await dispatchTool(toolName, input, config, activeTools);
    const serialized = JSON.stringify(data);
    const maxChars = config.security?.maxOutputChars ?? 16000;
    const truncated = serialized.length > maxChars;

    return {
      ok: true,
      tool: toolName,
      data,
      error: null,
      meta: {
        durationMs: Math.max(1, Math.round(performance.now() - start)),
        truncated,
      },
    };
  } catch (err) {
    const toolErr =
      err instanceof ToolExecutionError
        ? err
        : new ToolExecutionError(
            'EXECUTION_ERROR',
            err instanceof Error ? err.message : 'Unexpected tool failure.',
            true,
          );
    return {
      ok: false,
      tool: toolName,
      data: null,
      error: {
        code: toolErr.code,
        message: toolErr.message,
        recoverable: toolErr.recoverable,
      },
      meta: {
        durationMs: Math.max(1, Math.round(performance.now() - start)),
        truncated: false,
      },
    };
  }
}

async function dispatchTool(
  toolName: string,
  input: Record<string, any>,
  config: WarToolsConfig,
  activeTools: Set<string>,
): Promise<unknown> {
  const sessionId = typeof input.sessionId === 'string' && input.sessionId ? input.sessionId : 'default';
  const session = getSession(sessionId);

  switch (toolName) {
    // P0: time.*
    case 'time.now': {
      const tz = typeof input.timezone === 'string' && input.timezone ? input.timezone : 'UTC';
      const now = new Date();
      const formatted = formatInTimezone(now, tz);
      return {
        iso: formatted.iso,
        unixMs: now.getTime(),
        date: formatted.date,
        time: formatted.time,
        weekday: formatted.weekday,
        timezone: tz,
      };
    }

    case 'time.diff': {
      const startMs = Date.parse(String(input.start ?? ''));
      const endMs = Date.parse(String(input.end ?? ''));
      if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
        throw new ToolExecutionError('INVALID_INPUT', 'start and end must be valid ISO-8601 strings.');
      }
      const diffMs = endMs - startMs;
      const totalSeconds = Math.round(diffMs / 1000);
      const totalHours = Number((diffMs / 3600000).toFixed(4));
      const totalDays = Number((diffMs / 86400000).toFixed(4));
      const absSec = Math.abs(totalSeconds);
      const d = Math.floor(absSec / 86400);
      const h = Math.floor((absSec % 86400) / 3600);
      const m = Math.floor((absSec % 3600) / 60);
      const s = absSec % 60;
      const sign = totalSeconds < 0 ? '-' : '';
      return {
        totalSeconds,
        totalHours,
        totalDays,
        humanReadable: `${sign}${d}d ${h}h ${m}m ${s}s`,
      };
    }

    case 'time.add': {
      const amount = Number(input.amount);
      const unit = String(input.unit ?? '');
      if (Number.isNaN(amount)) {
        throw new ToolExecutionError('INVALID_INPUT', 'amount must be a number.');
      }
      const base = input.baseDate ? new Date(String(input.baseDate)) : new Date();
      if (Number.isNaN(base.getTime())) {
        throw new ToolExecutionError('INVALID_INPUT', 'baseDate is not a valid ISO timestamp.');
      }
      const result = new Date(base.getTime());
      if (unit === 'minutes') result.setUTCMinutes(result.getUTCMinutes() + amount);
      else if (unit === 'hours') result.setUTCHours(result.getUTCHours() + amount);
      else if (unit === 'days') result.setUTCDate(result.getUTCDate() + amount);
      else if (unit === 'weeks') result.setUTCDate(result.getUTCDate() + amount * 7);
      else if (unit === 'months') result.setUTCMonth(result.getUTCMonth() + amount);
      else throw new ToolExecutionError('INVALID_INPUT', 'unit must be minutes, hours, days, weeks, or months.');

      const tz = typeof input.timezone === 'string' && input.timezone ? input.timezone : 'UTC';
      const fmt = formatInTimezone(result, tz);
      return {
        resultIso: fmt.iso,
        resultDate: fmt.date,
        weekday: fmt.weekday,
      };
    }

    case 'time.convert_tz': {
      const dtRaw = String(input.dateTime ?? '');
      const fromTz = String(input.fromTimezone ?? 'UTC');
      const toTz = String(input.toTimezone ?? 'UTC');
      if (!dtRaw) throw new ToolExecutionError('INVALID_INPUT', 'dateTime is required.');

      let instant: Date;
      if (/[Z+-]\d{2}:?\d{2}$/.test(dtRaw) || dtRaw.endsWith('Z')) {
        instant = new Date(dtRaw);
      } else {
        const approxUtc = new Date(`${dtRaw.replace(' ', 'T')}Z`);
        if (Number.isNaN(approxUtc.getTime())) {
          throw new ToolExecutionError('INVALID_INPUT', 'dateTime could not be parsed.');
        }
        const fromFmt = formatInTimezone(approxUtc, fromTz);
        const offsetMatch = fromFmt.offsetIso.match(/^([+-])(\d{2}):(\d{2})$/);
        const offsetMinutes = offsetMatch
          ? (offsetMatch[1] === '+' ? 1 : -1) * (Number(offsetMatch[2]) * 60 + Number(offsetMatch[3]))
          : 0;
        instant = new Date(approxUtc.getTime() - offsetMinutes * 60000);
      }
      if (Number.isNaN(instant.getTime())) {
        throw new ToolExecutionError('INVALID_INPUT', 'Invalid dateTime value.');
      }
      const fromInfo = formatInTimezone(instant, fromTz);
      const toInfo = formatInTimezone(instant, toTz);
      return {
        convertedIso: toInfo.iso,
        offsetChange: `${fromInfo.offsetIso} -> ${toInfo.offsetIso}`,
      };
    }

    // P0 + P2: kv.*
    case 'kv.set': {
      const key = String(input.key ?? '');
      if (!key) throw new ToolExecutionError('INVALID_INPUT', 'key is required.');
      const namespace = String(input.namespace ?? 'default');
      let nsMap = session.kv.get(namespace);
      if (!nsMap) {
        nsMap = new Map();
        session.kv.set(namespace, nsMap);
      }
      const ttl = typeof input.ttlSeconds === 'number' && input.ttlSeconds > 0 ? input.ttlSeconds : null;
      const expiresAtMs = ttl ? Date.now() + ttl * 1000 : null;
      nsMap.set(key, {
        value: input.value ?? null,
        updatedAt: new Date().toISOString(),
        expiresAtMs,
      });
      return {
        key,
        namespace,
        expiresAt: expiresAtMs ? new Date(expiresAtMs).toISOString() : null,
        stored: true,
      };
    }

    case 'kv.get': {
      const key = String(input.key ?? '');
      if (!key) throw new ToolExecutionError('INVALID_INPUT', 'key is required.');
      const namespace = String(input.namespace ?? 'default');
      const nsMap = session.kv.get(namespace);
      const entry = nsMap?.get(key);
      if (!entry || (entry.expiresAtMs !== null && entry.expiresAtMs <= Date.now())) {
        if (entry) nsMap?.delete(key);
        return { found: false, key, value: null, updatedAt: null };
      }
      return { found: true, key, value: entry.value, updatedAt: entry.updatedAt };
    }

    case 'kv.delete': {
      const key = String(input.key ?? '');
      if (!key) throw new ToolExecutionError('INVALID_INPUT', 'key is required.');
      const namespace = String(input.namespace ?? 'default');
      const deleted = session.kv.get(namespace)?.delete(key) ?? false;
      return { deleted, key };
    }

    case 'kv.list': {
      const namespace = String(input.namespace ?? 'default');
      const prefix = String(input.prefix ?? '');
      const limit = Math.max(1, Math.min(Number(input.limit ?? 100), 500));
      const nsMap = session.kv.get(namespace);
      const now = Date.now();
      const keys: string[] = [];
      if (nsMap) {
        for (const [k, entry] of nsMap.entries()) {
          if (entry.expiresAtMs !== null && entry.expiresAtMs <= now) {
            nsMap.delete(k);
            continue;
          }
          if (!prefix || k.startsWith(prefix)) keys.push(k);
        }
      }
      const sliced = keys.slice(0, limit);
      return { keys: sliced, count: sliced.length };
    }

    case 'kv.incr': {
      const key = String(input.key ?? '');
      if (!key) throw new ToolExecutionError('INVALID_INPUT', 'key is required.');
      const delta = typeof input.delta === 'number' ? input.delta : 1;
      const namespace = String(input.namespace ?? 'default');
      let nsMap = session.kv.get(namespace);
      if (!nsMap) {
        nsMap = new Map();
        session.kv.set(namespace, nsMap);
      }
      const existing = nsMap.get(key);
      const currentNum = existing && typeof existing.value === 'number' ? existing.value : 0;
      const nextNum = currentNum + delta;
      nsMap.set(key, {
        value: nextNum,
        updatedAt: new Date().toISOString(),
        expiresAtMs: existing?.expiresAtMs ?? null,
      });
      return { key, value: nextNum };
    }

    // P0: scratchpad.*
    case 'scratchpad.set_plan': {
      const goal = String(input.goal ?? '');
      const rawSteps = Array.isArray(input.steps) ? input.steps : [];
      if (!goal || rawSteps.length === 0) {
        throw new ToolExecutionError('INVALID_INPUT', 'goal and non-empty steps array are required.');
      }
      const steps: ScratchpadStep[] = rawSteps.map((s: any, idx: number) => ({
        id: String(s?.id ?? `step_${idx + 1}`),
        title: String(s?.title ?? `Step ${idx + 1}`),
        status: 'pending',
      }));
      session.scratchpad.goal = goal;
      session.scratchpad.steps = steps;
      return { goal, steps };
    }

    case 'scratchpad.update_step': {
      const stepId = String(input.stepId ?? '');
      const status = String(input.status ?? '');
      const allowed = new Set(['pending', 'in_progress', 'completed', 'blocked', 'skipped']);
      if (!stepId || !allowed.has(status)) {
        throw new ToolExecutionError('INVALID_INPUT', 'Valid stepId and status are required.');
      }
      const target = session.scratchpad.steps.find((s) => s.id === stepId);
      if (!target) {
        throw new ToolExecutionError('STEP_NOT_FOUND', `Step "${stepId}" was not found in active plan.`);
      }
      target.status = status as ScratchpadStep['status'];
      if (typeof input.resultSummary === 'string') {
        target.resultSummary = input.resultSummary;
      }
      const total = session.scratchpad.steps.length || 1;
      const done = session.scratchpad.steps.filter((s) => s.status === 'completed' || s.status === 'skipped').length;
      const nextPendingStep = session.scratchpad.steps.find((s) => s.status === 'pending') ?? null;
      return {
        updated: true,
        progressPercent: Math.round((done / total) * 100),
        nextPendingStep,
      };
    }

    case 'scratchpad.add_note': {
      const content = String(input.content ?? '');
      if (!content) throw new ToolExecutionError('INVALID_INPUT', 'content is required.');
      const note: ScratchpadNote = {
        noteId: `note_${session.scratchpad.notes.length + 1}`,
        tag: typeof input.tag === 'string' && input.tag ? input.tag : 'general',
        content,
        createdAt: new Date().toISOString(),
      };
      session.scratchpad.notes.push(note);
      return { noteId: note.noteId, totalNotes: session.scratchpad.notes.length };
    }

    case 'scratchpad.get_workspace': {
      const includeNotes = input.includeNotes !== false;
      const total = session.scratchpad.steps.length;
      const done = session.scratchpad.steps.filter((s) => s.status === 'completed' || s.status === 'skipped').length;
      return {
        goal: session.scratchpad.goal,
        steps: session.scratchpad.steps,
        notes: includeNotes ? session.scratchpad.notes : [],
        progressPercent: total > 0 ? Math.round((done / total) * 100) : 0,
      };
    }

    // P1: web.*
    case 'web.fetch_markdown': {
      const url = String(input.url ?? '');
      const maxChars = Math.min(Number(input.maxChars ?? config.security.maxOutputChars ?? 16000), 32000);
      const includeLinks = input.includeLinks !== false;
      const res = await safeFetchText(url, config);
      const { title, markdown } = htmlToMarkdown(res.body, includeLinks);
      const truncated = markdown.length > maxChars;
      const out = truncated ? markdown.slice(0, maxChars) : markdown;
      return {
        url: res.finalUrl,
        title,
        markdown: out,
        truncated,
        charCount: out.length,
      };
    }

    case 'web.fetch_json': {
      const url = String(input.url ?? '');
      const res = await safeFetchText(url, config, input.headers, input.timeoutMs);
      let parsed: unknown;
      try {
        parsed = JSON.parse(res.body);
      } catch {
        throw new ToolExecutionError('INVALID_JSON_RESPONSE', 'Remote endpoint did not return valid JSON.');
      }
      return {
        statusCode: res.statusCode,
        data: parsed,
        contentType: res.contentType,
      };
    }

    case 'web.extract_links': {
      const url = String(input.url ?? '');
      const sameDomainOnly = Boolean(input.sameDomainOnly);
      const filterPattern = typeof input.filterPattern === 'string' ? input.filterPattern : '';
      const res = await safeFetchText(url, config);
      const baseHost = new URL(res.finalUrl).hostname;
      const regex = /<a[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
      const links: Array<{ text: string; href: string }> = [];
      let match: RegExpExecArray | null;
      while ((match = regex.exec(res.body)) !== null && links.length < 100) {
        try {
          const resolved = new URL(match[1], res.finalUrl);
          if (sameDomainOnly && resolved.hostname !== baseHost) continue;
          const text = stripHtmlTags(match[2]);
          const href = resolved.toString();
          if (filterPattern && !href.includes(filterPattern) && !text.includes(filterPattern)) continue;
          links.push({ text: text || href, href });
        } catch {
          // ignore invalid link
        }
      }
      return { baseUrl: res.finalUrl, links, count: links.length };
    }

    case 'web.extract_metadata': {
      const url = String(input.url ?? '');
      const res = await safeFetchText(url, config);
      const html = res.body;
      const getMeta = (attr: string) => {
        const m = html.match(
          new RegExp(`<meta[^>]+(?:name|property)=["']${attr}["'][^>]+content=["']([^"']*)["']`, 'i'),
        );
        return m ? m[1] : null;
      };
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const langMatch = html.match(/<html[^>]+lang=["']([^"']+)["']/i);
      return {
        title: titleMatch ? stripHtmlTags(titleMatch[1]) : '',
        description: getMeta('description') ?? getMeta('og:description') ?? '',
        author: getMeta('author'),
        publishedAt: getMeta('article:published_time'),
        language: langMatch ? langMatch[1] : null,
      };
    }

    // P1 + P2: json.*
    case 'json.query': {
      const expression = String(input.expression ?? '$');
      let parsed = input.data;
      if (typeof parsed === 'string') {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          throw new ToolExecutionError('INVALID_INPUT', 'data string is not valid JSON.');
        }
      }
      const matches = queryJsonPath(parsed, expression);
      return { matches, count: matches.length };
    }

    case 'json.repair': {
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
        const data = JSON.parse(raw);
        return { repaired: true, data, fixesApplied };
      } catch {
        throw new ToolExecutionError('REPAIR_FAILED', 'Could not repair malformed JSON input.');
      }
    }

    case 'json.validate': {
      if (!input.schema || typeof input.schema !== 'object') {
        throw new ToolExecutionError('INVALID_INPUT', 'schema object is required.');
      }
      const errors = validateJsonSchemaSimple(input.data, input.schema as Record<string, any>);
      return { valid: errors.length === 0, errors };
    }

    case 'json.diff': {
      const before = (input.before && typeof input.before === 'object' ? input.before : {}) as Record<string, unknown>;
      const after = (input.after && typeof input.after === 'object' ? input.after : {}) as Record<string, unknown>;
      const added: Record<string, unknown> = {};
      const removed: Record<string, unknown> = {};
      const modified: Record<string, { before: unknown; after: unknown }> = {};

      for (const k of Object.keys(after)) {
        if (!(k in before)) added[k] = after[k];
        else if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
          modified[k] = { before: before[k], after: after[k] };
        }
      }
      for (const k of Object.keys(before)) {
        if (!(k in after)) removed[k] = before[k];
      }
      const hasChanges =
        Object.keys(added).length > 0 || Object.keys(removed).length > 0 || Object.keys(modified).length > 0;
      return { hasChanges, added, removed, modified };
    }

    case 'json.flatten': {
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
            if (v && typeof v === 'object' && !Array.isArray(v)) {
              walk(v as Record<string, unknown>, key);
            } else {
              out[key] = v;
            }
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
    }

    // P1 + P2: text.*
    case 'text.chunk': {
      const text = String(input.text ?? '');
      const maxChars = Math.max(20, Number(input.maxChars ?? 500));
      const overlap = Math.max(0, Math.min(Number(input.overlapChars ?? 0), Math.floor(maxChars / 2)));
      const strategy = String(input.strategy ?? 'paragraph');

      let units: string[];
      if (strategy === 'markdown') {
        units = text.split(/(?=^#{1,6}\s)/m).filter(Boolean);
      } else if (strategy === 'sentence') {
        units = text.split(/(?<=[.!?])\s+/).filter(Boolean);
      } else {
        units = text.split(/\n{2,}/).filter(Boolean);
      }

      const chunks: Array<{ index: number; text: string; charCount: number }> = [];
      let buffer = '';
      for (const unit of units) {
        if (buffer.length + unit.length + 1 <= maxChars) {
          buffer = buffer ? `${buffer}\n${unit}` : unit;
        } else {
          if (buffer) {
            chunks.push({ index: chunks.length, text: buffer, charCount: buffer.length });
          }
          const tail = overlap > 0 && buffer ? buffer.slice(-overlap) : '';
          buffer = `${tail}${tail ? '\n' : ''}${unit}`.slice(0, maxChars);
        }
      }
      if (buffer) {
        chunks.push({ index: chunks.length, text: buffer, charCount: buffer.length });
      }
      return { chunks, totalChunks: chunks.length };
    }

    case 'text.regex_extract': {
      const text = String(input.text ?? '').slice(0, 100000);
      const pattern = String(input.pattern ?? '');
      if (!pattern) throw new ToolExecutionError('INVALID_INPUT', 'pattern is required.');
      const flags = typeof input.flags === 'string' && input.flags ? input.flags : 'g';
      const normalizedFlags = flags.includes('g') ? flags : `${flags}g`;
      const maxMatches = Math.min(Number(input.maxMatches ?? 50), 200);
      let regex: RegExp;
      try {
        regex = new RegExp(pattern, normalizedFlags);
      } catch {
        throw new ToolExecutionError('INVALID_REGEX', 'Invalid regular expression pattern.');
      }
      const matches: Array<{ fullMatch: string; groups: string[]; index: number }> = [];
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text)) !== null && matches.length < maxMatches) {
        matches.push({
          fullMatch: m[0],
          groups: m.slice(1).map((g) => g ?? ''),
          index: m.index,
        });
        if (m[0].length === 0) regex.lastIndex++;
      }
      return { matches, count: matches.length };
    }

    case 'text.count_tokens_approx': {
      const text = String(input.text ?? '');
      const chars = text.length;
      const words = text.trim() ? text.trim().split(/\s+/).length : 0;
      const lines = text ? text.split(/\r?\n/).length : 0;
      const approxTokens = Math.max(words > 0 ? 1 : 0, Math.ceil(chars / 4));
      return { approxTokens, words, lines, chars };
    }

    case 'text.diff': {
      const a = String(input.original ?? '').split('\n');
      const b = String(input.updated ?? '').split('\n');
      const lines: string[] = ['--- original', '+++ updated'];
      let additions = 0;
      let deletions = 0;
      const maxLen = Math.max(a.length, b.length);
      for (let i = 0; i < maxLen; i++) {
        if (a[i] === b[i]) {
          if (a[i] !== undefined) lines.push(` ${a[i]}`);
        } else {
          if (a[i] !== undefined) {
            lines.push(`-${a[i]}`);
            deletions++;
          }
          if (b[i] !== undefined) {
            lines.push(`+${b[i]}`);
            additions++;
          }
        }
      }
      return { unifiedDiff: lines.join('\n'), additions, deletions };
    }

    case 'text.redact_pii': {
      let text = String(input.text ?? '');
      const allowedTypes = new Set<string>(
        Array.isArray(input.types) && input.types.length > 0
          ? input.types
          : ['email', 'phone', 'card', 'ip', 'secret'],
      );
      const detected = new Set<string>();
      let findingsCount = 0;

      if (allowedTypes.has('email')) {
        text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, () => {
          detected.add('email');
          findingsCount++;
          return '[REDACTED_EMAIL]';
        });
      }
      if (allowedTypes.has('secret')) {
        text = text.replace(/\b(?:sk_(?:live|test)_[A-Za-z0-9]{10,}|ghp_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{16,})\b/g, () => {
          detected.add('secret');
          findingsCount++;
          return '[REDACTED_SECRET]';
        });
      }
      if (allowedTypes.has('card')) {
        text = text.replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
          const digits = match.replace(/\D/g, '');
          if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
            detected.add('card');
            findingsCount++;
            return '[REDACTED_CARD]';
          }
          return match;
        });
      }
      if (allowedTypes.has('ip')) {
        text = text.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (match) => {
          const ok = match.split('.').every((n) => Number(n) <= 255);
          if (ok) {
            detected.add('ip');
            findingsCount++;
            return '[REDACTED_IP]';
          }
          return match;
        });
      }
      if (allowedTypes.has('phone')) {
        text = text.replace(/(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g, () => {
          detected.add('phone');
          findingsCount++;
          return '[REDACTED_PHONE]';
        });
      }
      return {
        redactedText: text,
        findingsCount,
        typesDetected: Array.from(detected),
      };
    }

    case 'text.template_render': {
      const template = String(input.template ?? '');
      const vars = (input.variables && typeof input.variables === 'object' ? input.variables : {}) as Record<
        string,
        unknown
      >;
      const strict = Boolean(input.strict);
      const missingVariables: string[] = [];
      const rendered = template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key: string) => {
        if (key in vars && vars[key] !== undefined && vars[key] !== null) {
          return String(vars[key]);
        }
        missingVariables.push(key);
        return '';
      });
      if (strict && missingVariables.length > 0) {
        throw new ToolExecutionError(
          'MISSING_TEMPLATE_VARIABLES',
          `Missing template variables: ${missingVariables.join(', ')}`,
        );
      }
      return { rendered, missingVariables };
    }

    // P2: math.*
    case 'math.eval': {
      const expr = String(input.expression ?? '');
      const value = evaluateMathAst(expr);
      const precision = typeof input.precision === 'number' ? Math.max(0, Math.min(input.precision, 12)) : null;
      const numeric = precision !== null ? Number(value.toFixed(precision)) : value;
      return {
        result: precision !== null ? value.toFixed(precision) : String(value),
        numeric,
      };
    }

    case 'math.stats': {
      const values = Array.isArray(input.values) ? input.values.map(Number).filter((n) => !Number.isNaN(n)) : [];
      if (values.length === 0) {
        throw new ToolExecutionError('INVALID_INPUT', 'values must be a non-empty array of numbers.');
      }
      const sorted = [...values].sort((a, b) => a - b);
      const count = sorted.length;
      const sum = sorted.reduce((acc, v) => acc + v, 0);
      const mean = sum / count;
      const mid = Math.floor(count / 2);
      const median = count % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      const variance = sorted.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / count;
      const p95Idx = Math.min(count - 1, Math.ceil(0.95 * count) - 1);
      return {
        count,
        sum: Number(sum.toFixed(6)),
        mean: Number(mean.toFixed(6)),
        median,
        min: sorted[0],
        max: sorted[count - 1],
        stdDev: Number(Math.sqrt(variance).toFixed(6)),
        p95: sorted[p95Idx],
      };
    }

    case 'math.convert_unit': {
      const value = Number(input.value);
      const fromUnit = String(input.fromUnit ?? '');
      const toUnit = String(input.toUnit ?? '');
      if (Number.isNaN(value) || !fromUnit || !toUnit) {
        throw new ToolExecutionError('INVALID_INPUT', 'value, fromUnit, and toUnit are required.');
      }

      const tempUnits = new Set(['C', 'F', 'K']);
      if (tempUnits.has(fromUnit.toUpperCase()) && tempUnits.has(toUnit.toUpperCase())) {
        const f = fromUnit.toUpperCase();
        const t = toUnit.toUpperCase();
        const celsius = f === 'C' ? value : f === 'F' ? ((value - 32) * 5) / 9 : value - 273.15;
        const out = t === 'C' ? celsius : t === 'F' ? (celsius * 9) / 5 + 32 : celsius + 273.15;
        return { value: Number(out.toFixed(6)), unit: toUnit };
      }

      const tables: Array<Record<string, number>> = [
        { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, ft: 0.3048, in: 0.0254 },
        { kg: 1, g: 0.001, mg: 1e-6, lb: 0.45359237, oz: 0.028349523125 },
        { s: 1, ms: 0.001, min: 60, h: 3600, d: 86400 },
        {
          B: 1,
          KB: 1000,
          MB: 1e6,
          GB: 1e9,
          TB: 1e12,
          KiB: 1024,
          MiB: 1024 ** 2,
          GiB: 1024 ** 3,
          TiB: 1024 ** 4,
        },
      ];

      const group = tables.find((tbl) => fromUnit in tbl && toUnit in tbl);
      if (!group) {
        throw new ToolExecutionError('UNSUPPORTED_UNIT', `Cannot convert from "${fromUnit}" to "${toUnit}".`);
      }
      const base = value * group[fromUnit];
      const converted = base / group[toUnit];
      return { value: Number(converted.toFixed(6)), unit: toUnit };
    }

    // P2: csv.*
    case 'csv.parse': {
      const csvText = String(input.csvText ?? '');
      const { headers, rows } = parseCsvLines(csvText, typeof input.delimiter === 'string' ? input.delimiter : undefined);
      const offset = Math.max(0, Number(input.offset ?? 0));
      const limit = Math.max(1, Math.min(Number(input.limit ?? 100), 500));
      const sliced = rows.slice(offset, offset + limit);
      return {
        headers,
        rows: sliced,
        totalRows: rows.length,
        returnedRows: sliced.length,
      };
    }

    case 'csv.summarize': {
      const csvText = String(input.csvText ?? '');
      const sampleSize = Math.max(1, Math.min(Number(input.sampleSize ?? 5), 20));
      const { headers, rows } = parseCsvLines(csvText);
      const columns = headers.map((name) => {
        const vals = rows.map((r) => r[name]);
        const nonNull = vals.filter((v) => v !== null && v !== undefined);
        const nullCount = vals.length - nonNull.length;
        const inferredType =
          nonNull.length === 0
            ? 'unknown'
            : nonNull.every((v) => typeof v === 'number')
              ? 'number'
              : nonNull.every((v) => typeof v === 'boolean')
                ? 'boolean'
                : 'string';
        const sampleValues = Array.from(new Set(nonNull.map((v) => v))).slice(0, sampleSize);
        return { name, inferredType, nullCount, sampleValues };
      });
      return { rowCount: rows.length, columns };
    }

    case 'csv.filter_aggregate': {
      const csvText = String(input.csvText ?? '');
      const { rows } = parseCsvLines(csvText);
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
          if (agg.op === 'count') {
            row[label] = groupRows.length;
          } else {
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
    }

    // P2: fs.* (Sandboxed to ./workspace)
    case 'fs.list_dir': {
      const { target, rel } = await resolveSandboxPath(typeof input.relativePath === 'string' ? input.relativePath : '.');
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
            if (recursive && depth < maxDepth) {
              await walk(full, display, depth + 1);
            }
          } else if (item.isFile()) {
            const st = await fs.stat(full);
            entries.push({ name: display, type: 'file', sizeBytes: st.size });
          }
        }
      };
      await walk(target, '', 1);
      return { path: rel, entries };
    }

    case 'fs.read_file': {
      const relInput = String(input.relativePath ?? '');
      if (!relInput) throw new ToolExecutionError('INVALID_INPUT', 'relativePath is required.');
      const { target, rel } = await resolveSandboxPath(relInput);
      let content: string;
      try {
        content = await fs.readFile(target, 'utf-8');
      } catch {
        throw new ToolExecutionError('FILE_NOT_FOUND', `File "${rel}" does not exist in sandbox.`);
      }
      const allLines = content.split('\n');
      const startLine = Math.max(1, Number(input.startLine ?? 1));
      const endLine = Math.min(allLines.length, Number(input.endLine ?? allLines.length));
      const maxChars = Math.min(Number(input.maxChars ?? config.security.maxOutputChars ?? 16000), 32000);
      const slice = allLines.slice(startLine - 1, endLine).join('\n');
      const truncated = slice.length > maxChars || endLine < allLines.length;
      return {
        path: rel,
        content: slice.slice(0, maxChars),
        totalLines: allLines.length,
        truncated,
      };
    }

    case 'fs.write_file': {
      const relInput = String(input.relativePath ?? '');
      const content = String(input.content ?? '');
      if (!relInput) throw new ToolExecutionError('INVALID_INPUT', 'relativePath is required.');
      const { target, rel } = await resolveSandboxPath(relInput);
      const overwrite = input.overwrite !== false;
      let existed = false;
      try {
        await fs.access(target);
        existed = true;
      } catch {
        existed = false;
      }
      if (existed && !overwrite) {
        throw new ToolExecutionError('FILE_EXISTS', `File "${rel}" already exists and overwrite is false.`);
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content, 'utf-8');
      return {
        path: rel,
        bytesWritten: Buffer.byteLength(content, 'utf-8'),
        created: !existed,
      };
    }

    case 'fs.search_text': {
      const query = String(input.query ?? '');
      if (!query) throw new ToolExecutionError('INVALID_INPUT', 'query is required.');
      const { target, root } = await resolveSandboxPath(typeof input.relativePath === 'string' ? input.relativePath : '.');
      const maxResults = Math.min(Number(input.maxResults ?? 50), 200);
      const matches: Array<{ file: string; line: number; snippet: string }> = [];

      const scan = async (dir: string) => {
        const list = await fs.readdir(dir, { withFileTypes: true });
        for (const item of list) {
          if (matches.length >= maxResults) return;
          const full = path.join(dir, item.name);
          if (item.isDirectory()) {
            await scan(full);
          } else if (item.isFile()) {
            const text = await fs.readFile(full, 'utf-8').catch(() => '');
            const lines = text.split('\n');
            lines.forEach((lineText, idx) => {
              if (matches.length < maxResults && lineText.includes(query)) {
                matches.push({
                  file: path.relative(root, full),
                  line: idx + 1,
                  snippet: lineText.trim().slice(0, 160),
                });
              }
            });
          }
        }
      };
      await scan(target);
      return { matches, totalMatches: matches.length };
    }

    // P3: crypto.*
    case 'crypto.hash': {
      const content = String(input.content ?? '');
      const algo = String(input.algorithm ?? 'sha256').toLowerCase();
      if (!['sha256', 'sha384', 'sha512'].includes(algo)) {
        throw new ToolExecutionError('INVALID_INPUT', 'algorithm must be sha256, sha384, or sha512.');
      }
      const enc = input.encoding === 'base64' ? 'base64' : 'utf8';
      const buf = Buffer.from(content, enc);
      const digest = crypto.createHash(algo).update(buf);
      const digestBuf = digest.digest();
      return {
        algorithm: algo,
        hex: digestBuf.toString('hex'),
        base64: digestBuf.toString('base64'),
      };
    }

    case 'crypto.uuid': {
      const version = String(input.version ?? 'v4');
      const count = Math.max(1, Math.min(Number(input.count ?? 1), 50));
      const ids: string[] = [];
      for (let i = 0; i < count; i++) {
        if (version === 'v7') {
          const ts = BigInt(Date.now());
          const bytes = crypto.randomBytes(16);
          bytes[0] = Number((ts >> 40n) & 0xffn);
          bytes[1] = Number((ts >> 32n) & 0xffn);
          bytes[2] = Number((ts >> 24n) & 0xffn);
          bytes[3] = Number((ts >> 16n) & 0xffn);
          bytes[4] = Number((ts >> 8n) & 0xffn);
          bytes[5] = Number(ts & 0xffn);
          bytes[6] = (bytes[6] & 0x0f) | 0x70;
          bytes[8] = (bytes[8] & 0x3f) | 0x80;
          const h = bytes.toString('hex');
          ids.push(`${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`);
        } else if (version === 'ulid') {
          const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
          let t = Date.now();
          let timePart = '';
          for (let j = 0; j < 10; j++) {
            timePart = alphabet[t % 32] + timePart;
            t = Math.floor(t / 32);
          }
          const rand = crypto.randomBytes(16);
          let randPart = '';
          for (let j = 0; j < 16; j++) randPart += alphabet[rand[j] % 32];
          ids.push(timePart + randPart);
        } else {
          ids.push(crypto.randomUUID());
        }
      }
      return { ids };
    }

    // P3: encoding.*
    case 'encoding.base64': {
      const raw = String(input.input ?? '');
      const action = String(input.action ?? 'encode');
      const urlSafe = Boolean(input.urlSafe);
      if (action === 'encode') {
        const enc = Buffer.from(raw, 'utf8').toString(urlSafe ? 'base64url' : 'base64');
        return { output: enc };
      }
      if (action === 'decode') {
        const out = Buffer.from(raw, urlSafe ? 'base64url' : 'base64').toString('utf8');
        return { output: out };
      }
      throw new ToolExecutionError('INVALID_INPUT', 'action must be encode or decode.');
    }

    case 'encoding.jwt_inspect': {
      const token = String(input.token ?? '');
      const parts = token.split('.');
      if (parts.length < 2) {
        throw new ToolExecutionError('INVALID_JWT', 'Token must contain at least header and payload segments.');
      }
      try {
        const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        const exp = typeof payload.exp === 'number' ? payload.exp * 1000 : null;
        return {
          header,
          payload,
          isExpired: exp !== null ? Date.now() >= exp : false,
          expiresAt: exp !== null ? new Date(exp).toISOString() : null,
        };
      } catch {
        throw new ToolExecutionError('INVALID_JWT', 'Could not decode JWT header or payload.');
      }
    }

    // P3: security.*
    case 'security.scan_prompt_injection': {
      const text = String(input.text ?? '');
      const flags: string[] = [];
      if (/ignore (?:all |previous |prior )+instructions/i.test(text)) {
        flags.push('instruction_override_phrase');
      }
      if (/(?:reveal|print|dump|leak).{0,24}(?:system prompt|secret|api key)/i.test(text)) {
        flags.push('secret_or_prompt_exfiltration');
      }
      if (/(?:^|\n)\s*(?:system|developer|assistant)\s*:/i.test(text) || /<\|im_start\|>/i.test(text)) {
        flags.push('role_impersonation_marker');
      }
      if (/[\u200B-\u200F\u202A-\u202E\uFEFF]/.test(text)) {
        flags.push('hidden_unicode_control_chars');
      }
      const riskLevel = flags.length >= 2 ? 'high' : flags.length === 1 ? 'medium' : 'low';
      const sanitizedText = text.replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '');
      return { riskLevel, flags, sanitizedText };
    }

    case 'security.url_inspect': {
      const rawUrl = String(input.url ?? '');
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return {
          valid: false,
          protocol: '',
          host: '',
          isPrivateNetwork: false,
          isPunycode: false,
          queryParams: {},
        };
      }
      const host = parsed.hostname.toLowerCase();
      const isLocal =
        host === 'localhost' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        (net.isIP(host) !== 0 && isPrivateIp(host));
      const queryParams: Record<string, string> = {};
      parsed.searchParams.forEach((v, k) => {
        queryParams[k] = v;
      });
      return {
        valid: true,
        protocol: parsed.protocol.replace(/:$/, ''),
        host,
        isPrivateNetwork: isLocal,
        isPunycode: host.includes('xn--'),
        queryParams,
      };
    }

    // P3: validate.* & state.*
    case 'validate.batch_rules': {
      const records = Array.isArray(input.records) ? input.records : [];
      const rules = (input.rules && typeof input.rules === 'object' ? input.rules : {}) as Record<
        string,
        Record<string, any>
      >;
      const errors: Array<{ index: number; field: string; message: string }> = [];
      let validCount = 0;

      records.forEach((record: any, idx: number) => {
        let recordValid = true;
        for (const [field, rule] of Object.entries(rules)) {
          const val = record?.[field];
          if (rule.required && (val === undefined || val === null || val === '')) {
            errors.push({ index: idx, field, message: 'Field is required' });
            recordValid = false;
            continue;
          }
          if (val === undefined || val === null) continue;
          if (typeof rule.min === 'number' && Number(val) < rule.min) {
            errors.push({ index: idx, field, message: `Must be >= ${rule.min}` });
            recordValid = false;
          }
          if (typeof rule.max === 'number' && Number(val) > rule.max) {
            errors.push({ index: idx, field, message: `Must be <= ${rule.max}` });
            recordValid = false;
          }
          if (rule.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(val))) {
            errors.push({ index: idx, field, message: 'Invalid email format' });
            recordValid = false;
          }
          if (rule.iso_date && Number.isNaN(Date.parse(String(val)))) {
            errors.push({ index: idx, field, message: 'Invalid ISO date' });
            recordValid = false;
          }
          if (Array.isArray(rule.enum) && !rule.enum.includes(val)) {
            errors.push({ index: idx, field, message: `Must be one of: ${rule.enum.join(', ')}` });
            recordValid = false;
          }
          if (typeof rule.regex === 'string' && !new RegExp(rule.regex).test(String(val))) {
            errors.push({ index: idx, field, message: `Does not match pattern ${rule.regex}` });
            recordValid = false;
          }
        }
        if (recordValid) validCount++;
      });

      return {
        validCount,
        invalidCount: records.length - validCount,
        errors,
      };
    }

    case 'state.checkpoint': {
      const action = String(input.action ?? 'list');
      const checkpointName = String(input.checkpointName ?? 'default');
      const nowIso = new Date().toISOString();

      if (action === 'save') {
        const kvEntries: CheckpointData['kv'] = [];
        for (const [ns, nsMap] of session.kv.entries()) {
          for (const [key, entry] of nsMap.entries()) {
            kvEntries.push({ namespace: ns, key, entry: { ...entry } });
          }
        }
        session.checkpoints.set(checkpointName, {
          name: checkpointName,
          timestamp: nowIso,
          kv: kvEntries,
          scratchpad: {
            goal: session.scratchpad.goal,
            steps: session.scratchpad.steps.map((s) => ({ ...s })),
            notes: session.scratchpad.notes.map((n) => ({ ...n })),
          },
        });
      } else if (action === 'restore') {
        const cp = session.checkpoints.get(checkpointName);
        if (!cp) {
          throw new ToolExecutionError('CHECKPOINT_NOT_FOUND', `Checkpoint "${checkpointName}" does not exist.`);
        }
        session.kv.clear();
        for (const item of cp.kv) {
          let nsMap = session.kv.get(item.namespace);
          if (!nsMap) {
            nsMap = new Map();
            session.kv.set(item.namespace, nsMap);
          }
          nsMap.set(item.key, { ...item.entry });
        }
        session.scratchpad = {
          goal: cp.scratchpad.goal,
          steps: cp.scratchpad.steps.map((s) => ({ ...s })),
          notes: cp.scratchpad.notes.map((n) => ({ ...n })),
        };
      }

      return {
        checkpointName,
        timestamp: nowIso,
        availableCheckpoints: Array.from(session.checkpoints.keys()),
      };
    }

    // P4: catalog.*, doc.*, trace.*
    case 'catalog.search': {
      const query = String(input.query ?? '').toLowerCase();
      const domain = typeof input.domain === 'string' && input.domain ? input.domain.toLowerCase() : null;
      const includeDisabled = input.includeDisabled !== false;
      const results = WARTOOLS_CATALOG.filter((t) => {
        const enabled = activeTools.has(t.name);
        if (!includeDisabled && !enabled) return false;
        if (domain && t.domain !== domain) return false;
        return (
          !query ||
          t.name.toLowerCase().includes(query) ||
          t.summary.toLowerCase().includes(query) ||
          t.domain.toLowerCase().includes(query)
        );
      }).map((t) => ({
        name: t.name,
        domain: t.domain,
        enabled: activeTools.has(t.name),
        summary: t.summary,
      }));
      return { results };
    }

    case 'doc.extract_tables': {
      const content = String(input.content ?? '');
      const format = String(input.format ?? 'markdown');
      const tables: Array<{ headers: string[]; rows: Record<string, string>[] }> = [];

      if (format === 'markdown') {
        const lines = content.split('\n').map((l) => l.trim());
        for (let i = 0; i < lines.length - 1; i++) {
          if (lines[i].startsWith('|') && /^\|[\s:|-]+\|?$/.test(lines[i + 1])) {
            const headers = lines[i]
              .split('|')
              .slice(1, -1)
              .map((s) => s.trim());
            const rows: Record<string, string>[] = [];
            let j = i + 2;
            while (j < lines.length && lines[j].startsWith('|')) {
              const cells = lines[j]
                .split('|')
                .slice(1, -1)
                .map((s) => s.trim());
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
          const extractCells = (tr: string) =>
            (tr.match(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi) ?? []).map((c) => stripHtmlTags(c));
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
    }

    case 'doc.to_markdown_report': {
      const title = String(input.title ?? 'Report');
      const summary = typeof input.summary === 'string' ? input.summary : '';
      const sections = Array.isArray(input.sections) ? input.sections : [];
      const out: string[] = [`# ${title}`, ''];
      if (summary) {
        out.push(summary, '');
      }
      for (const sec of sections as Array<{ heading?: string; body?: string; table?: Record<string, unknown>[] }>) {
        if (sec.heading) out.push(`## ${sec.heading}`, '');
        if (sec.body) out.push(sec.body, '');
        if (Array.isArray(sec.table) && sec.table.length > 0) {
          const cols = Object.keys(sec.table[0]);
          out.push(`| ${cols.join(' | ')} |`);
          out.push(`| ${cols.map(() => '---').join(' | ')} |`);
          for (const row of sec.table) {
            out.push(`| ${cols.map((c) => String(row[c] ?? '')).join(' | ')} |`);
          }
          out.push('');
        }
      }
      const markdown = out.join('\n').trim();
      return { markdown, charCount: markdown.length };
    }

    case 'trace.log_event': {
      const step = String(input.step ?? '');
      const message = String(input.message ?? '');
      if (!step || !message) {
        throw new ToolExecutionError('INVALID_INPUT', 'step and message are required.');
      }
      const level = (['info', 'warn', 'error'].includes(String(input.level)) ? input.level : 'info') as
        | 'info'
        | 'warn'
        | 'error';
      const timestamp = new Date().toISOString();
      session.traces.push({
        timestamp,
        level,
        step,
        message,
        metadata: input.metadata && typeof input.metadata === 'object' ? input.metadata : undefined,
      });
      return { recorded: true, timestamp, eventCount: session.traces.length };
    }

    default:
      throw new ToolExecutionError('NOT_IMPLEMENTED', `Handler for "${toolName}" is not wired.`);
  }
}
