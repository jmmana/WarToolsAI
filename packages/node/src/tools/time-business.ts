import { ToolExecutionError } from '../runtime/errors.js';
import { formatIsoDate, parseIsoDate, weekdayIso } from '../lib/timekit.js';
import type { ToolHandlerMap } from './context.js';

const MAX_SPAN_DAYS = 36500;
const MAX_ADD = 10000;
const MAX_HOLIDAYS = 1000;

function bad(msg: string): never {
  throw new ToolExecutionError('INVALID_INPUT', msg, true);
}

function dateArg(v: unknown, name: string): number {
  if (typeof v !== 'string') bad(`${name} must be a YYYY-MM-DD string.`);
  const d = parseIsoDate(v as string);
  if (d === null) bad(`${name} must be a valid YYYY-MM-DD date.`);
  return d as number;
}

export const timeBusinessHandlers: ToolHandlerMap = {
  'time.business_days': (ctx) => {
    const input = ctx.input as Record<string, unknown>;
    const start = dateArg(input.start, 'start');
    const hasEnd = input.end !== undefined && input.end !== null;
    const hasAdd = input.add !== undefined && input.add !== null;
    if (hasEnd === hasAdd) bad('Provide exactly one of end or add.');

    let weekend = new Set<number>([6, 7]);
    if (input.weekend !== undefined && input.weekend !== null) {
      if (!Array.isArray(input.weekend)) bad('weekend must be an array of ISO weekdays 1-7.');
      weekend = new Set<number>();
      for (const w of input.weekend as unknown[]) {
        if (typeof w !== 'number' || !Number.isInteger(w) || w < 1 || w > 7) bad('weekend must contain integers 1-7.');
        weekend.add(w as number);
      }
      if (weekend.size >= 7) bad('weekend cannot cover every weekday.');
    }
    const holidays = new Set<number>();
    if (input.holidays !== undefined && input.holidays !== null) {
      if (!Array.isArray(input.holidays)) bad('holidays must be an array of YYYY-MM-DD strings.');
      const hs = input.holidays as unknown[];
      if (hs.length > MAX_HOLIDAYS) bad(`holidays supports at most ${MAX_HOLIDAYS} entries.`);
      hs.forEach((h, i) => holidays.add(dateArg(h, `holidays[${i}]`)));
    }
    const isBusiness = (d: number) => !weekend.has(weekdayIso(d)) && !holidays.has(d);

    if (hasEnd) {
      const end = dateArg(input.end, 'end');
      if (input.inclusive !== undefined && typeof input.inclusive !== 'boolean') bad('inclusive must be a boolean.');
      const inclusive = input.inclusive === true;
      if (Math.abs(end - start) > MAX_SPAN_DAYS) bad(`Range exceeds ${MAX_SPAN_DAYS} days.`);
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      const last = inclusive ? hi : hi - 1;
      let count = 0;
      for (let d = lo; d <= last; d++) if (isBusiness(d)) count++;
      return {
        start: formatIsoDate(start),
        end: formatIsoDate(end),
        inclusive,
        businessDays: end >= start ? count : -count,
        calendarDays: end - start,
      };
    }

    if (input.inclusive !== undefined) bad('inclusive only applies with end.');
    const add = input.add;
    if (typeof add !== 'number' || !Number.isInteger(add)) bad('add must be an integer.');
    const n = add as number;
    if (Math.abs(n) > MAX_ADD) bad(`add must be within +/-${MAX_ADD}.`);
    const step = n >= 0 ? 1 : -1;
    let remaining = Math.abs(n);
    let cur = start;
    while (remaining > 0) {
      cur += step;
      if (isBusiness(cur)) remaining--;
    }
    return {
      start: formatIsoDate(start),
      added: n,
      result: formatIsoDate(cur),
      resultWeekday: weekdayIso(cur),
      calendarDays: cur - start,
    };
  },
};
