import type { ToolHandlerMap } from './context.js';
import { ToolExecutionError } from '../runtime/errors.js';
import {
  MS_DAY,
  civilFromDays,
  formatLocalIso,
  instantToLocal,
  isKnownZone,
  parseIsoInstant,
  zoneOffsetMs,
  zonedLocalToInstant,
} from '../lib/timekit-zoned.js';

const bad = (m: string) => new ToolExecutionError('INVALID_INPUT', m);
const MON_N = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DOW_N = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MON_A = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_F = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const KINDS = ['min', 'hour', 'dom', 'mon', 'dow'];
const RANGE: Record<string, [number, number]> = { min: [0, 59], hour: [0, 23], dom: [1, 31], mon: [1, 12], dow: [0, 7] };
const MACROS = new Map<string, string>([
  ['@yearly', '0 0 1 1 *'],
  ['@annually', '0 0 1 1 *'],
  ['@monthly', '0 0 1 * *'],
  ['@weekly', '0 0 * * 0'],
  ['@daily', '0 0 * * *'],
  ['@midnight', '0 0 * * *'],
  ['@hourly', '0 * * * *'],
]);

function isDigits(s: string, lo: number, hi: number): boolean {
  return s.length >= lo && s.length <= hi && /^[0-9]+$/.test(s);
}
function valueOf(tok: string, kind: string): number {
  if (isDigits(tok, 1, 4)) return parseInt(tok, 10);
  if ((kind === 'mon' || kind === 'dow') && /^[A-Za-z]{3}$/.test(tok)) {
    const i = (kind === 'mon' ? MON_N : DOW_N).indexOf(tok.toLowerCase());
    if (i >= 0) return kind === 'mon' ? i + 1 : i;
  }
  throw bad(`Invalid cron value "${tok}".`);
}
function parseField(text: string, kind: string): boolean[] {
  const [min, max] = RANGE[kind];
  const set: boolean[] = new Array(max + 1).fill(false);
  if (text === '') throw bad('Empty cron field.');
  for (const item of text.split(',')) {
    if (item === '') throw bad('Empty cron list item.');
    const sp = item.split('/');
    if (sp.length > 2) throw bad('Invalid cron step.');
    let step = 1;
    let hasStep = false;
    if (sp.length === 2) {
      if (!isDigits(sp[1], 1, 3)) throw bad('Invalid cron step.');
      step = parseInt(sp[1], 10);
      if (step < 1) throw bad('Cron step must be >= 1.');
      hasStep = true;
    }
    let a: number;
    let b: number;
    if (sp[0] === '*') {
      a = min;
      b = max;
    } else {
      const r = sp[0].split('-');
      if (r.length > 2) throw bad('Invalid cron range.');
      a = valueOf(r[0], kind);
      b = r.length === 2 ? valueOf(r[1], kind) : hasStep ? max : a;
    }
    if (a < min || b > max || a > b) throw bad(`Cron value out of range for ${kind}.`);
    for (let v = a; v <= b; v += step) set[v] = true;
  }
  if (kind === 'dow' && set[7]) set[0] = true;
  return set;
}

function ord(n: number): string {
  const r = n % 100;
  if (r >= 11 && r <= 13) return `${n}th`;
  const l = n % 10;
  return l === 1 ? `${n}st` : l === 2 ? `${n}nd` : l === 3 ? `${n}rd` : `${n}th`;
}
function label(kind: string, v: number): string {
  if (kind === 'mon') return MON_A[v - 1];
  if (kind === 'dow') return DAY_F[v % 7];
  return String(v);
}
function renderItem(item: string, kind: string): string {
  const sp = item.split('/');
  const step = sp.length === 2 ? parseInt(sp[1], 10) : 0;
  if (sp[0] === '*') return step ? `every ${ord(step)}` : 'any';
  const r = sp[0].split('-');
  const a = valueOf(r[0], kind);
  const hasB = r.length === 2;
  const b = hasB ? valueOf(r[1], kind) : 0;
  if (step) return `every ${ord(step)} from ${label(kind, a)} through ${label(kind, hasB ? b : RANGE[kind][1])}`;
  return hasB ? `${label(kind, a)} through ${label(kind, b)}` : label(kind, a);
}
function render(field: string, kind: string): string {
  return field.split(',').map((i) => renderItem(i, kind)).join(', ');
}
function describe(f: string[]): string {
  const pad = (n: string) => n.padStart(2, '0');
  let s: string;
  if (isDigits(f[0], 1, 4) && isDigits(f[1], 1, 4)) {
    s = `At ${pad(String(parseInt(f[1], 10)))}:${pad(String(parseInt(f[0], 10)))}`;
  } else {
    const mp = f[0] === '*' ? 'every minute' : `minute ${render(f[0], 'min')}`;
    const hp = f[1] === '*' ? 'every hour' : `hour ${render(f[1], 'hour')}`;
    s = `At ${mp} past ${hp}`;
  }
  if (!f[2].startsWith('*') && !f[4].startsWith('*')) {
    s += `, on day-of-month ${render(f[2], 'dom')} or ${render(f[4], 'dow')}`;
    if (f[3] !== '*') s += `, in ${render(f[3], 'mon')}`;
    return s;
  }
  if (f[2] !== '*') s += `, on day-of-month ${render(f[2], 'dom')}`;
  if (f[3] !== '*') s += `, in ${render(f[3], 'mon')}`;
  if (f[4] !== '*') s += `, on ${render(f[4], 'dow')}`;
  return s;
}

function splitWs(s: string): string[] {
  return s.split(String.fromCharCode(9)).join(' ').split(' ').filter((p) => p !== '');
}

function cronNext(input: Record<string, unknown>): unknown {
  const expr = input.expression;
  if (typeof expr !== 'string') throw bad('expression must be a string.');
  let parts = splitWs(expr);
  if (parts.length === 1 && parts[0].startsWith('@')) {
    const mac = MACROS.get(parts[0]);
    if (!mac) throw bad(`Unsupported cron macro "${parts[0]}".`);
    parts = mac.split(' ');
  }
  if (parts.length !== 5) throw bad('Cron expression must have exactly 5 fields.');
  const sets = parts.map((p, i) => parseField(p, KINDS[i]));

  let tz = 'UTC';
  if (input.timezone != null) {
    if (typeof input.timezone !== 'string' || input.timezone === '') throw bad('timezone must be a non-empty string.');
    tz = input.timezone;
  }
  if (!isKnownZone(tz)) throw bad(`Unknown timezone "${tz}".`);
  // count: any integral JSON number 1..100 (3 and 3.0 are the same value in every SDK).
  let count = 1;
  if (input.count != null) {
    if (typeof input.count !== 'number' || !Number.isInteger(input.count) || input.count < 1 || input.count > 100) {
      throw bad('count must be an integer between 1 and 100.');
    }
    count = input.count;
  }
  let fromMs = Date.now();
  if (input.from != null) {
    if (typeof input.from !== 'string') throw bad('from must be a string.');
    fromMs = parseIsoInstant(input.from, 'from');
  }

  const startMs = (Math.floor(fromMs / 60000) + 1) * 60000;
  const startLocal = startMs + zoneOffsetMs(tz, startMs);
  const day0 = Math.floor(startLocal / MS_DAY) - 1;
  const lastYear = civilFromDays(day0 + 1)[0] + 5;
  const domStar = parts[2].startsWith('*');
  const dowStar = parts[4].startsWith('*');
  const hours: number[] = [];
  const minutes: number[] = [];
  for (let i = 0; i < sets[1].length; i++) if (sets[1][i]) hours.push(i);
  for (let i = 0; i < sets[0].length; i++) if (sets[0][i]) minutes.push(i);

  const results: number[] = [];
  let exhausted = false;
  let done = false;
  for (let day = day0; !done; day++) {
    const [y, mo, d] = civilFromDays(day);
    if (y > lastYear) {
      exhausted = true;
      break;
    }
    if (!sets[3][mo]) continue;
    const wd = (((day + 4) % 7) + 7) % 7;
    const domOk = sets[2][d] === true;
    const dowOk = sets[4][wd] === true;
    const ok = !domStar && !dowStar ? domOk || dowOk : domOk && dowOk;
    if (!ok) continue;
    const ts: number[] = [];
    for (const h of hours) {
      for (const m of minutes) {
        const t = zonedLocalToInstant(tz, day * MS_DAY + h * 3600000 + m * 60000);
        if (t >= startMs) ts.push(t);
      }
    }
    ts.sort((a, b) => a - b);
    let prev = Number.NaN;
    for (const t of ts) {
      if (t === prev) continue;
      prev = t;
      results.push(t);
      if (results.length >= count) {
        done = true;
        break;
      }
    }
  }
  return {
    expression: expr,
    timezone: tz,
    next: results.map((t) => formatLocalIso(instantToLocal(tz, t))),
    exhausted,
    description: describe(parts),
  };
}

export const timeCronHandlers: ToolHandlerMap = {
  'time.cron_next': (ctx) => cronNext(ctx.input as Record<string, unknown>),
};
