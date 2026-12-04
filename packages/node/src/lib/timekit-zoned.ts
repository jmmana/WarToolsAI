import { ToolExecutionError } from '../runtime/errors.js';

/** Zoned / DST half of TimeKit (PLAN A10): civil arithmetic, strict ISO parsing, wall<->instant. */
export const MS_DAY = 86400000;

export function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

export function daysFromCivil(y0: number, m: number, d: number): number {
  const y = y0 - (m <= 2 ? 1 : 0);
  const era = floorDiv(y, 400);
  const yoe = y - era * 400;
  const doy = floorDiv(153 * (m + (m > 2 ? -3 : 9)) + 2, 5) + d - 1;
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy;
  return era * 146097 + doe - 719468;
}

export function civilFromDays(z0: number): [number, number, number] {
  const z = z0 + 719468;
  const era = floorDiv(z, 146097);
  const doe = z - era * 146097;
  const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36524) - floorDiv(doe, 146096), 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100));
  const mp = floorDiv(5 * doy + 2, 153);
  const d = doy - floorDiv(153 * mp + 2, 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return [m <= 2 ? y + 1 : y, m, d];
}

export function daysInMonth(y: number, m: number): number {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function zoneFmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

/** UTC offset (ms) of an IANA zone at instant `t` (ms). Throws RangeError for unknown zones. */
export function zoneOffsetMs(tz: string, t: number): number {
  const parts = zoneFmt(tz).formatToParts(new Date(t));
  const g = (k: string): number => Number(parts.find((p) => p.type === k)?.value ?? '0');
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second'));
  return asUtc - Math.floor(t / 1000) * 1000;
}

export function isKnownZone(tz: string): boolean {
  try {
    zoneOffsetMs(tz, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Wall time (expressed as UTC ms) in `tz` -> instant (ms).
 * DST policy shared with time.convert_tz: gap -> previous offset (shifts forward);
 * ambiguous -> first occurrence.
 */
export function zonedLocalToInstant(tz: string, wall: number): number {
  const oa = zoneOffsetMs(tz, wall - MS_DAY);
  const ob = zoneOffsetMs(tz, wall + MS_DAY);
  const cands = oa === ob ? [oa] : [oa, ob];
  const valid = cands.map((o) => wall - o).filter((t, i) => zoneOffsetMs(tz, t) === cands[i]);
  if (valid.length === 0) return wall - oa;
  return Math.min(...valid);
}

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  offsetMs: number;
}

export function instantToLocal(tz: string, t: number): LocalParts {
  const off = zoneOffsetMs(tz, t);
  const local = t + off;
  const dayNum = floorDiv(local, MS_DAY);
  const rem = local - dayNum * MS_DAY;
  const [year, month, day] = civilFromDays(dayNum);
  return {
    year, month, day,
    hour: floorDiv(rem, 3600000),
    minute: floorDiv(rem % 3600000, 60000),
    second: floorDiv(rem % 60000, 1000),
    offsetMs: off,
  };
}

const p2 = (n: number) => String(n).padStart(2, '0');

export function formatLocalIso(p: LocalParts): string {
  const om = Math.round(Math.abs(p.offsetMs) / 60000);
  return `${String(p.year).padStart(4, '0')}-${p2(p.month)}-${p2(p.day)}T${p2(p.hour)}:${p2(p.minute)}:${p2(p.second)}${p.offsetMs < 0 ? '-' : '+'}${p2(Math.floor(om / 60))}:${p2(om % 60)}`;
}

const ISO = /^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:[.][0-9]{1,9})?)?(Z|[+-][0-9]{2}:[0-9]{2})$/;

/** Strict ISO-8601 date-time with mandatory UTC offset -> instant (ms). */
export function parseIsoInstant(s: string, label: string): number {
  const bad = (m: string) => new ToolExecutionError('INVALID_INPUT', m);
  const m = ISO.exec(s);
  if (!m) throw bad(`${label} must be an ISO-8601 date-time with a UTC offset.`);
  const y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], sec = m[6] ? +m[6] : 0;
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo) || h > 23 || mi > 59 || sec > 59) throw bad(`${label} is not a valid date-time.`);
  let off = 0;
  if (m[7] !== 'Z') {
    const oh = +m[7].slice(1, 3), om = +m[7].slice(4, 6);
    if (oh > 23 || om > 59) throw bad(`${label} has an invalid offset.`);
    off = (m[7][0] === '-' ? -1 : 1) * (oh * 60 + om);
  }
  return daysFromCivil(y, mo, d) * MS_DAY + h * 3600000 + mi * 60000 + sec * 1000 - off * 60000;
}
