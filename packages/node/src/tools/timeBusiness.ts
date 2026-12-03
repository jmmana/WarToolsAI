import type { ToolHandlerMap } from './context.js';
class ToolExecutionError extends Error {
  code: string;
  recoverable: boolean;
  constructor(code: string, message: string, recoverable = true) {
    super(message);
    this.name = 'ToolExecutionError';
    this.code = code;
    this.recoverable = recoverable;
  }
}

const MAX_SPAN_DAYS = 36600;
const MAX_ADD = 10000;
const MAX_ITER = 200000;
const MAX_HOLIDAYS = 1000;

function bad(msg: string): ToolExecutionError {
  return new ToolExecutionError('INVALID_INPUT', msg, true);
}

function isDigits(s: string): boolean {
  if (s.length === 0) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeap(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

function daysFromCivil(y0: number, m: number, d: number): number {
  const y = m <= 2 ? y0 - 1 : y0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z0: number): [number, number, number] {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return [m <= 2 ? y + 1 : y, m, d];
}

function isoWeekday(days: number): number {
  return ((((days + 3) % 7) + 7) % 7) + 1;
}

function pad(n: number, w: number): string {
  return String(n).padStart(w, '0');
}

function fmt(days: number): string {
  const [y, m, d] = civilFromDays(days);
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

function parseDate(v: unknown, field: string): number {
  if (typeof v !== 'string') throw bad(`${field} must be an ISO date string`);
  const s = v.trim();
  if (s.length < 10 || (s.length > 10 && s[10] !== 'T' && s[10] !== ' ')) throw bad(`${field} must be YYYY-MM-DD or ISO datetime`);
  const ys = s.slice(0, 4);
  const ms = s.slice(5, 7);
  const ds = s.slice(8, 10);
  if (!isDigits(ys) || !isDigits(ms) || !isDigits(ds) || s[4] !== '-' || s[7] !== '-') throw bad(`${field} must be YYYY-MM-DD or ISO datetime`);
  const y = Number(ys);
  const m = Number(ms);
  const d = Number(ds);
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) throw bad(`${field} is not a valid calendar date`);
  return daysFromCivil(y, m, d);
}

function businessDays(input: Record<string, any>): Record<string, unknown> {
  const hasEnd = input.end !== undefined && input.end !== null;
  const hasAdd = input.add !== undefined && input.add !== null;
  if (hasEnd === hasAdd) throw bad('Provide exactly one of "end" or "add"');
  const start = parseDate(input.start, 'start');

  const weekend = new Set<number>();
  if (input.weekend !== undefined && input.weekend !== null) {
    if (!Array.isArray(input.weekend)) throw bad('weekend must be an array of ISO weekdays 1-7');
    for (const w of input.weekend) {
      if (typeof w !== 'number' || !Number.isInteger(w) || w < 1 || w > 7) throw bad('weekend values must be integers 1-7');
      weekend.add(w);
    }
    if (weekend.size >= 7) throw bad('weekend cannot cover all 7 weekdays');
  } else {
    weekend.add(6);
    weekend.add(7);
  }

  const holidays = new Set<number>();
  if (input.holidays !== undefined && input.holidays !== null) {
    if (!Array.isArray(input.holidays)) throw bad('holidays must be an array of date strings');
    if (input.holidays.length > MAX_HOLIDAYS) throw bad(`holidays supports at most ${MAX_HOLIDAYS} entries`);
    for (const h of input.holidays) holidays.add(parseDate(h, 'holidays[]'));
  }
  const inclusive = input.inclusive === true;
  const isBiz = (d: number): boolean => !weekend.has(isoWeekday(d)) && !holidays.has(d);

  if (hasEnd) {
    const end = parseDate(input.end, 'end');
    const span = Math.abs(end - start);
    if (span > MAX_SPAN_DAYS) throw bad(`Date span exceeds ${MAX_SPAN_DAYS} days`);
    let lo: number;
    let hi: number;
    let sign: number;
    if (end >= start) {
      lo = start;
      hi = inclusive ? end : end - 1;
      sign = 1;
    } else {
      lo = end;
      hi = inclusive ? start : start - 1;
      sign = -1;
    }
    let count = 0;
    for (let d = lo; d <= hi; d++) if (isBiz(d)) count++;
    return {
      mode: 'count',
      startDate: fmt(start),
      endDate: fmt(end),
      businessDays: sign * count,
      calendarDays: end - start,
      endWeekday: isoWeekday(end),
    };
  }

  const add = input.add;
  if (typeof add !== 'number' || !Number.isInteger(add)) throw bad('add must be an integer');
  if (Math.abs(add) > MAX_ADD) throw bad(`add must be within +/-${MAX_ADD}`);
  const step = add < 0 ? -1 : 1;
  let remaining = Math.abs(add);
  let cur = start;
  let iter = 0;
  while (remaining > 0) {
    cur += step;
    if (++iter > MAX_ITER) throw bad('Could not find enough business days');
    if (isBiz(cur)) remaining--;
  }
  return {
    mode: 'add',
    startDate: fmt(start),
    endDate: fmt(cur),
    businessDays: add,
    calendarDays: cur - start,
    endWeekday: isoWeekday(cur),
  };
}

export const timeBusinessHandlers: ToolHandlerMap = {
  'time.business_days': (ctx) => businessDays(ctx.input),
};
