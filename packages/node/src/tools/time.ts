import { ToolExecutionError } from '../runtime/errors.js';
import type { ToolHandlerMap } from './context.js';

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
      offsetIso = `${match[1]}${match[2].padStart(2, '0')}:${(match[3] ?? '00').padStart(2, '0')}`;
      if (Number(match[2]) === 0 && Number(match[3] ?? '0') === 0) offsetIso = 'Z'; // ICU may print "GMT+0" for UTC
    }

    const weekday = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'long' }).format(date);
    return { iso: `${dateStr}T${timeStr}${offsetIso}`, date: dateStr, time: timeStr, weekday, offsetIso };
  } catch {
    throw new ToolExecutionError('INVALID_TIMEZONE', `Unknown IANA timezone "${timezone}".`);
  }
}

export const timeHandlers: ToolHandlerMap = {
  'time.now': ({ input }) => {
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
  },
  'time.diff': ({ input }) => {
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
    return {
      totalSeconds,
      totalHours,
      totalDays,
      humanReadable: `${totalSeconds < 0 ? '-' : ''}${d}d ${h}h ${m}m ${s}s`,
    };
  },
  'time.add': ({ input }) => {
    const amount = Number(input.amount);
    const unit = String(input.unit ?? '');
    if (Number.isNaN(amount)) throw new ToolExecutionError('INVALID_INPUT', 'amount must be a number.');
    const base = input.baseDate ? new Date(String(input.baseDate)) : new Date();
    if (Number.isNaN(base.getTime())) throw new ToolExecutionError('INVALID_INPUT', 'baseDate is invalid.');
    const result = new Date(base.getTime());
    if (unit === 'minutes') result.setUTCMinutes(result.getUTCMinutes() + amount);
    else if (unit === 'hours') result.setUTCHours(result.getUTCHours() + amount);
    else if (unit === 'days') result.setUTCDate(result.getUTCDate() + amount);
    else if (unit === 'weeks') result.setUTCDate(result.getUTCDate() + amount * 7);
    else if (unit === 'months') result.setUTCMonth(result.getUTCMonth() + amount);
    else throw new ToolExecutionError('INVALID_INPUT', 'unit must be minutes, hours, days, weeks, or months.');
    const tz = typeof input.timezone === 'string' && input.timezone ? input.timezone : 'UTC';
    const fmt = formatInTimezone(result, tz);
    return { resultIso: fmt.iso, resultDate: fmt.date, weekday: fmt.weekday };
  },
  'time.convert_tz': ({ input }) => {
    const dtRaw = String(input.dateTime ?? '');
    const fromTz = String(input.fromTimezone ?? 'UTC');
    const toTz = String(input.toTimezone ?? 'UTC');
    if (!dtRaw) throw new ToolExecutionError('INVALID_INPUT', 'dateTime is required.');
    let instant: Date;
    if (/[Z+-]\d{2}:?\d{2}$/.test(dtRaw) || dtRaw.endsWith('Z')) {
      instant = new Date(dtRaw);
    } else {
      const approxUtc = new Date(`${dtRaw.replace(' ', 'T')}Z`);
      if (Number.isNaN(approxUtc.getTime())) throw new ToolExecutionError('INVALID_INPUT', 'Invalid dateTime.');
      const fromFmt = formatInTimezone(approxUtc, fromTz);
      const offsetMatch = fromFmt.offsetIso.match(/^([+-])(\d{2}):(\d{2})$/);
      const offsetMinutes = offsetMatch
        ? (offsetMatch[1] === '+' ? 1 : -1) * (Number(offsetMatch[2]) * 60 + Number(offsetMatch[3]))
        : 0;
      instant = new Date(approxUtc.getTime() - offsetMinutes * 60000);
    }
    if (Number.isNaN(instant.getTime())) throw new ToolExecutionError('INVALID_INPUT', 'Invalid dateTime.');
    const fromInfo = formatInTimezone(instant, fromTz);
    const toInfo = formatInTimezone(instant, toTz);
    return { convertedIso: toInfo.iso, offsetChange: `${fromInfo.offsetIso} -> ${toInfo.offsetIso}` };
  },
};
