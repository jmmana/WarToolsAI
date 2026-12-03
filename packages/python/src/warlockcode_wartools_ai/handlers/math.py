from __future__ import annotations

import math
from typing import Any, Dict, List, Optional

from .._lib.common import clean_number
from .._lib.errors import ToolExecutionError
from .context import Handler, ToolContext


def evaluate_math_ast(expression: str) -> float:
    src = expression.strip()
    if not src:
        raise ToolExecutionError("EXPRESSION_ERROR", "Expression cannot be empty.")
    pos = 0

    def skip_ws() -> None:
        nonlocal pos
        while pos < len(src) and src[pos].isspace():
            pos += 1

    def peek() -> Optional[str]:
        skip_ws()
        return src[pos] if pos < len(src) else None

    def parse_expression() -> float:
        return parse_add_sub()

    def parse_add_sub() -> float:
        left = parse_mul_div()
        while True:
            ch = peek()
            if ch == "+":
                nonlocal pos
                pos += 1
                left += parse_mul_div()
            elif ch == "-":
                pos += 1
                left -= parse_mul_div()
            else:
                break
        return left

    def parse_mul_div() -> float:
        nonlocal pos
        left = parse_power()
        while True:
            ch = peek()
            if ch == "*":
                pos += 1
                left *= parse_power()
            elif ch == "/":
                pos += 1
                d = parse_power()
                if d == 0:
                    raise ToolExecutionError("DIVISION_BY_ZERO", "Division by zero.")
                left /= d
            elif ch == "%":
                pos += 1
                d = parse_power()
                if d == 0:
                    raise ToolExecutionError("DIVISION_BY_ZERO", "Modulo by zero.")
                left %= d
            else:
                break
        return left

    def parse_power() -> float:
        nonlocal pos
        base = parse_unary()
        if peek() == "^":
            pos += 1
            return math.pow(base, parse_power())
        return base

    def parse_unary() -> float:
        nonlocal pos
        ch = peek()
        if ch == "-":
            pos += 1
            return -parse_unary()
        if ch == "+":
            pos += 1
            return parse_unary()
        return parse_primary()

    def parse_primary() -> float:
        nonlocal pos
        ch = peek()
        if ch == "(":
            pos += 1
            val = parse_expression()
            if peek() != ")":
                raise ToolExecutionError("EXPRESSION_ERROR", "Missing closing parenthesis.")
            pos += 1
            return val
        if ch is not None and (ch.isdigit() or ch == "."):
            start = pos
            while pos < len(src) and (src[pos].isdigit() or src[pos] == "."):
                pos += 1
            try:
                return float(src[start:pos])
            except ValueError:
                raise ToolExecutionError("EXPRESSION_ERROR", "Invalid number literal.")
        if ch is not None and (ch.isalpha() or ch == "_"):
            start = pos
            while pos < len(src) and (src[pos].isalnum() or src[pos] == "_"):
                pos += 1
            ident = src[start:pos].lower()
            if ident == "pi":
                return math.pi
            if ident == "e":
                return math.e
            if peek() != "(":
                raise ToolExecutionError("EXPRESSION_ERROR", f'Unknown identifier "{ident}".')
            pos += 1
            args: List[float] = []
            if peek() != ")":
                while True:
                    args.append(parse_expression())
                    if peek() == ",":
                        pos += 1
                    else:
                        break
            if peek() != ")":
                raise ToolExecutionError("EXPRESSION_ERROR", f'Expected ")" after {ident}.')
            pos += 1
            if ident == "round":
                digits = int(args[1]) if len(args) > 1 else 0
                return round(args[0], digits)
            if ident == "ceil":
                return float(math.ceil(args[0]))
            if ident == "floor":
                return float(math.floor(args[0]))
            if ident == "sqrt":
                if args[0] < 0:
                    raise ToolExecutionError("EXPRESSION_ERROR", "sqrt input must be non-negative.")
                return math.sqrt(args[0])
            if ident == "abs":
                return abs(args[0])
            if ident == "min":
                return min(args)
            if ident == "max":
                return max(args)
            raise ToolExecutionError("EXPRESSION_ERROR", f'Unsupported function "{ident}".')
        raise ToolExecutionError("EXPRESSION_ERROR", f'Unexpected character "{ch or "EOF"}".')

    res = parse_expression()
    skip_ws()
    if pos < len(src):
        raise ToolExecutionError("EXPRESSION_ERROR", f'Unexpected token "{src[pos:]}".')
    return res


def math_eval(ctx: ToolContext) -> Any:
    inp = ctx.input
    val = evaluate_math_ast(str(inp.get("expression") or ""))
    prec_raw = inp.get("precision")
    if isinstance(prec_raw, (int, float)):
        prec = max(0, min(int(prec_raw), 12))
        numeric = clean_number(round(val, prec))
        return {"result": f"{val:.{prec}f}", "numeric": numeric}
    cleaned = clean_number(val)
    return {"result": str(cleaned), "numeric": cleaned}


def math_stats(ctx: ToolContext) -> Any:
    inp = ctx.input
    raw_vals = inp.get("values")
    if not isinstance(raw_vals, list) or not raw_vals:
        raise ToolExecutionError("INVALID_INPUT", "values must be a non-empty number array.")
    nums = sorted(float(v) for v in raw_vals)
    count = len(nums)
    total = sum(nums)
    mean = total / count
    mid = count // 2
    median = (nums[mid - 1] + nums[mid]) / 2.0 if count % 2 == 0 else nums[mid]
    variance = sum((v - mean) ** 2 for v in nums) / count
    p95_idx = min(count - 1, math.ceil(0.95 * count) - 1)
    return {
        "count": count,
        "sum": clean_number(round(total, 6)),
        "mean": clean_number(round(mean, 6)),
        "median": clean_number(median),
        "min": clean_number(nums[0]),
        "max": clean_number(nums[-1]),
        "stdDev": clean_number(round(math.sqrt(variance), 6)),
        "p95": clean_number(nums[p95_idx]),
    }


def math_convert_unit(ctx: ToolContext) -> Any:
    inp = ctx.input
    try:
        value = float(inp.get("value"))  # type: ignore[arg-type]
    except Exception:
        raise ToolExecutionError("INVALID_INPUT", "value, fromUnit, and toUnit are required.")
    from_unit = str(inp.get("fromUnit") or "")
    to_unit = str(inp.get("toUnit") or "")
    if not from_unit or not to_unit:
        raise ToolExecutionError("INVALID_INPUT", "value, fromUnit, and toUnit are required.")
    if from_unit.upper() in {"C", "F", "K"} and to_unit.upper() in {"C", "F", "K"}:
        f, t = from_unit.upper(), to_unit.upper()
        c = value if f == "C" else (value - 32.0) * 5.0 / 9.0 if f == "F" else value - 273.15
        out = c if t == "C" else (c * 9.0 / 5.0) + 32.0 if t == "F" else c + 273.15
        return {"value": clean_number(round(out, 6)), "unit": to_unit}
    tables = [
        {"m": 1.0, "km": 1000.0, "cm": 0.01, "mm": 0.001, "mi": 1609.344, "ft": 0.3048, "in": 0.0254},
        {"kg": 1.0, "g": 0.001, "mg": 1e-6, "lb": 0.45359237, "oz": 0.028349523125},
        {"s": 1.0, "ms": 0.001, "min": 60.0, "h": 3600.0, "d": 86400.0},
        {"B": 1.0, "KB": 1000.0, "MB": 1e6, "GB": 1e9, "TB": 1e12, "KiB": 1024.0, "MiB": float(1024**2), "GiB": float(1024**3), "TiB": float(1024**4)},
    ]
    group = next((tbl for tbl in tables if from_unit in tbl and to_unit in tbl), None)
    if not group:
        raise ToolExecutionError("UNSUPPORTED_UNIT", f'Cannot convert "{from_unit}" to "{to_unit}".')
    return {"value": clean_number(round((value * group[from_unit]) / group[to_unit], 6)), "unit": to_unit}


HANDLERS: Dict[str, Handler] = {
    "math.eval": math_eval,
    "math.stats": math_stats,
    "math.convert_unit": math_convert_unit,
}
