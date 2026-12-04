from __future__ import annotations

import time
from typing import Any, Dict, List

from .._lib.errors import ToolExecutionError
from .._lib.timekit_zoned import (
    MS_DAY,
    civil_from_days,
    format_local_iso,
    instant_to_local,
    parse_iso_instant,
    resolve_zone,
    zone_offset_ms,
    zoned_local_to_instant,
)
from .context import ToolContext

MON_N = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
DOW_N = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
MON_A = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
DAY_F = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
KINDS = ['min', 'hour', 'dom', 'mon', 'dow']
RANGE = {'min': (0, 59), 'hour': (0, 23), 'dom': (1, 31), 'mon': (1, 12), 'dow': (0, 7)}
MACROS = {
    '@yearly': '0 0 1 1 *',
    '@annually': '0 0 1 1 *',
    '@monthly': '0 0 1 * *',
    '@weekly': '0 0 * * 0',
    '@daily': '0 0 * * *',
    '@midnight': '0 0 * * *',
    '@hourly': '0 * * * *',
}


def _bad(msg: str) -> ToolExecutionError:
    return ToolExecutionError('INVALID_INPUT', msg)


def _is_digits(s: str, lo: int, hi: int) -> bool:
    return lo <= len(s) <= hi and all('0' <= c <= '9' for c in s)


def _value_of(tok: str, kind: str) -> int:
    if _is_digits(tok, 1, 4):
        return int(tok)
    if kind in ('mon', 'dow') and len(tok) == 3 and tok.isascii() and tok.isalpha():
        names = MON_N if kind == 'mon' else DOW_N
        low = tok.lower()
        if low in names:
            i = names.index(low)
            return i + 1 if kind == 'mon' else i
    raise _bad('Invalid cron value "' + tok + '".')


def _parse_field(text: str, kind: str) -> List[bool]:
    lo, hi = RANGE[kind]
    s = [False] * (hi + 1)
    if text == '':
        raise _bad('Empty cron field.')
    for item in text.split(','):
        if item == '':
            raise _bad('Empty cron list item.')
        sp = item.split('/')
        if len(sp) > 2:
            raise _bad('Invalid cron step.')
        step = 1
        has_step = False
        if len(sp) == 2:
            if not _is_digits(sp[1], 1, 3):
                raise _bad('Invalid cron step.')
            step = int(sp[1])
            if step < 1:
                raise _bad('Cron step must be >= 1.')
            has_step = True
        if sp[0] == '*':
            a, b = lo, hi
        else:
            r = sp[0].split('-')
            if len(r) > 2:
                raise _bad('Invalid cron range.')
            a = _value_of(r[0], kind)
            b = _value_of(r[1], kind) if len(r) == 2 else (hi if has_step else a)
        if a < lo or b > hi or a > b:
            raise _bad('Cron value out of range for ' + kind + '.')
        for v in range(a, b + 1, step):
            s[v] = True
    if kind == 'dow' and s[7]:
        s[0] = True
    return s


def _ord(n: int) -> str:
    r = n % 100
    if 11 <= r <= 13:
        return str(n) + 'th'
    l = n % 10
    return str(n) + ('st' if l == 1 else 'nd' if l == 2 else 'rd' if l == 3 else 'th')


def _label(kind: str, v: int) -> str:
    if kind == 'mon':
        return MON_A[v - 1]
    if kind == 'dow':
        return DAY_F[v % 7]
    return str(v)


def _render_item(item: str, kind: str) -> str:
    sp = item.split('/')
    step = int(sp[1]) if len(sp) == 2 else 0
    if sp[0] == '*':
        return 'every ' + _ord(step) if step else 'any'
    r = sp[0].split('-')
    a = _value_of(r[0], kind)
    has_b = len(r) == 2
    b = _value_of(r[1], kind) if has_b else 0
    if step:
        end = b if has_b else RANGE[kind][1]
        return 'every ' + _ord(step) + ' from ' + _label(kind, a) + ' through ' + _label(kind, end)
    if has_b:
        return _label(kind, a) + ' through ' + _label(kind, b)
    return _label(kind, a)


def _render(field: str, kind: str) -> str:
    return ', '.join(_render_item(i, kind) for i in field.split(','))


def _describe(f: List[str]) -> str:
    if _is_digits(f[0], 1, 4) and _is_digits(f[1], 1, 4):
        s = 'At %02d:%02d' % (int(f[1]), int(f[0]))
    else:
        mp = 'every minute' if f[0] == '*' else 'minute ' + _render(f[0], 'min')
        hp = 'every hour' if f[1] == '*' else 'hour ' + _render(f[1], 'hour')
        s = 'At ' + mp + ' past ' + hp
    if not f[2].startswith('*') and not f[4].startswith('*'):
        s += ', on day-of-month ' + _render(f[2], 'dom') + ' or ' + _render(f[4], 'dow')
        if f[3] != '*':
            s += ', in ' + _render(f[3], 'mon')
        return s
    if f[2] != '*':
        s += ', on day-of-month ' + _render(f[2], 'dom')
    if f[3] != '*':
        s += ', in ' + _render(f[3], 'mon')
    if f[4] != '*':
        s += ', on ' + _render(f[4], 'dow')
    return s


def _split_ws(s: str) -> List[str]:
    return [p for p in s.replace(chr(9), ' ').split(' ') if p != '']


def _cron_next(inp: Dict[str, Any]) -> Dict[str, Any]:
    expr = inp.get('expression')
    if not isinstance(expr, str):
        raise _bad('expression must be a string.')
    parts = _split_ws(expr)
    if len(parts) == 1 and parts[0].startswith('@'):
        mac = MACROS.get(parts[0])
        if mac is None:
            raise _bad('Unsupported cron macro "' + parts[0] + '".')
        parts = mac.split(' ')
    if len(parts) != 5:
        raise _bad('Cron expression must have exactly 5 fields.')
    sets = [_parse_field(p, KINDS[i]) for i, p in enumerate(parts)]

    tz_name = 'UTC'
    if inp.get('timezone') is not None:
        tzv = inp['timezone']
        if not isinstance(tzv, str) or tzv == '':
            raise _bad('timezone must be a non-empty string.')
        tz_name = tzv
    tz = resolve_zone(tz_name)

    # count: any integral JSON number 1..100 (3 and 3.0 are the same value in every SDK).
    count = 1
    if inp.get('count') is not None:
        c = inp['count']
        if isinstance(c, bool) or not isinstance(c, (int, float)):
            raise _bad('count must be an integer between 1 and 100.')
        if isinstance(c, float):
            if not c.is_integer():
                raise _bad('count must be an integer between 1 and 100.')
            c = int(c)
        if c < 1 or c > 100:
            raise _bad('count must be an integer between 1 and 100.')
        count = c
    from_ms = int(time.time() * 1000)
    if inp.get('from') is not None:
        if not isinstance(inp['from'], str):
            raise _bad('from must be a string.')
        from_ms = parse_iso_instant(inp['from'], 'from')

    start_ms = (from_ms // 60000 + 1) * 60000
    start_local = start_ms + zone_offset_ms(tz, start_ms)
    day0 = start_local // MS_DAY - 1
    last_year = civil_from_days(day0 + 1)[0] + 5
    dom_star = parts[2].startswith('*')
    dow_star = parts[4].startswith('*')
    hours = [i for i, v in enumerate(sets[1]) if v]
    minutes = [i for i, v in enumerate(sets[0]) if v]

    results: List[int] = []
    exhausted = False
    done = False
    day = day0
    while not done:
        y, mo, d = civil_from_days(day)
        if y > last_year:
            exhausted = True
            break
        if sets[3][mo]:
            wd = (day + 4) % 7
            dom_ok = sets[2][d]
            dow_ok = sets[4][wd]
            ok = (dom_ok or dow_ok) if (not dom_star and not dow_star) else (dom_ok and dow_ok)
            if ok:
                ts = sorted({t for t in (zoned_local_to_instant(tz, day * MS_DAY + h * 3600000 + m * 60000) for h in hours for m in minutes) if t >= start_ms})
                for t in ts:
                    results.append(t)
                    if len(results) >= count:
                        done = True
                        break
        day += 1
    return {
        'expression': expr,
        'timezone': tz_name,
        'next': [format_local_iso(instant_to_local(tz, t)) for t in results],
        'exhausted': exhausted,
        'description': _describe(parts),
    }


def _handler(ctx: ToolContext) -> Dict[str, Any]:
    return _cron_next(ctx.input)


HANDLERS = {"time.cron_next": _handler}
