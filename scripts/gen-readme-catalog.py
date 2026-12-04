#!/usr/bin/env python3
"""Regenerate the tool catalog tables in README.md and README.es.md from spec/registry-manifest.json.

Shipped tools come from the manifest. In-review / planned items live in PLANNED and RUNTIME below:
edit them when an issue merges, then run:  python3 scripts/gen-readme-catalog.py
The generated block sits between <!-- catalog:start --> and <!-- catalog:end -->.
"""
import json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
M = json.loads((ROOT / "spec" / "registry-manifest.json").read_text(encoding="utf-8"))
TOOLS = M["tools"]
NAMES = {t["name"] for t in TOOLS}
ISSUES = "https://github.com/jmmana/WarToolsAI/issues/"

# (tool name, domain, what it does EN, issue number)  — dropped automatically once it is in the manifest
PLANNED = [
    ("security.redact_secrets", "security", "Detect and redact secrets, plus a secret vault.", 60),
    ("kv.search", "kv", "Search stored values.", 64),
]
# (state, feature EN, what it does EN, feature ES, issue, done?)
RUNTIME = [
    ("✅", "Approval gate (`requiresApproval`)", "Single-use approvals bound to tool, arguments and session", "Puerta de aprobación (`requiresApproval`)", 68),
    ("✅", "Budget guard", "Per-session limits on calls, per-tool calls and cost", "Límite de presupuesto por sesión", 66),
    ("✅", "Retry with backoff + idempotency cache", "Safe retries for flaky tools", "Reintentos con backoff e idempotencia", 67),
    ("✅", "`SqliteKvStore`", "Persistent KV with TTL, namespaces and FTS5", "`SqliteKvStore` (TTL, namespaces, FTS5)", 65),
    ("💡", "`wartools-ml` (ONNX models)", "Optional separate package", "`wartools-ml` (modelos ONNX, paquete aparte)", 69),
]

def short(s, n=95):
    s = s.strip().replace("|", "\\|")
    return s if len(s) <= n else s[:n].rsplit(" ", 1)[0].rstrip(",;:") + "…"

planned = [p for p in PLANNED if p[0] not in NAMES]
shipped_rows_en = "\n".join(f"| ✅ | `{t['name']}` | {t['domain']} | {t['priority']} | {short(t['summary'])} |" for t in TOOLS)
shipped_rows_es = "\n".join(f"| ✅ | `{t['name']}` | {t['domain']} | {t['priority']} |" for t in TOOLS)
N = len(TOOLS)

def en():
    plan = "\n".join(f"| ⏳ | `{n}` | {d} | {w} | [#{i}]({ISSUES}{i}) |" for n, d, w, i in planned) or "| | _Nothing pending_ | | | |"
    rt = "\n".join(f"| {s} | {f} | {w} | [#{i}]({ISSUES}{i}) |" for s, f, w, _, i in RUNTIME)
    return f"""## Tool catalog and status

**{N} tools shipped**, identical in TypeScript, Python and .NET. {len(planned)} more tool(s) planned.

| | Meaning |
| :-: | :--- |
| ✅ | Shipped and covered by the shared contract tests |
| 🟡 | Implemented, in review (open pull request) |
| ⏳ | Planned, tracked in an issue |
| 💡 | Idea, design only |

### Shipped tools

| | Tool | Domain | Priority | What it does |
| :-: | :--- | :--- | :-: | :--- |
{shipped_rows_en}

### Planned tools

| | Tool | Domain | What it does | Tracking |
| :-: | :--- | :--- | :--- | :--- |
{plan}

### Runtime and store features

| | Feature | What it does | Tracking |
| :-: | :--- | :--- | :--- |
{rt}

Full schemas live in [`spec/registry-manifest.json`](./spec/registry-manifest.json), the single source of truth.
"""

def es():
    plan = "\n".join(f"| ⏳ | `{n}` | {d} | [#{i}]({ISSUES}{i}) |" for n, d, w, i in planned) or "| | _Nada pendiente_ | | |"
    rt = "\n".join(f"| {s} | {f} | [#{i}]({ISSUES}{i}) |" for s, _, _, f, i in RUNTIME)
    return f"""## Catálogo de herramientas y estado

**{N} herramientas entregadas**, idénticas en TypeScript, Python y .NET. {len(planned)} más planeada(s).

| | Significado |
| :-: | :--- |
| ✅ | Entregada y cubierta por los tests de contrato compartidos |
| 🟡 | Implementada, en revisión (pull request abierto) |
| ⏳ | Planeada, con issue |
| 💡 | Idea, solo diseño |

### Herramientas entregadas

| | Herramienta | Dominio | Prioridad |
| :-: | :--- | :--- | :-: |
{shipped_rows_es}

### Herramientas planeadas

| | Herramienta | Dominio | Seguimiento |
| :-: | :--- | :--- | :--- |
{plan}

### Runtime y almacenamiento

| | Función | Seguimiento |
| :-: | :--- | :--- |
{rt}

Los esquemas completos están en [`spec/registry-manifest.json`](./spec/registry-manifest.json), la única fuente de verdad.
"""

START, END = "<!-- catalog:start -->", "<!-- catalog:end -->"
for name, body in (("README.md", en()), ("README.es.md", es())):
    p = ROOT / name
    s = p.read_text(encoding="utf-8")
    block = f"{START}\n{body}{END}"
    if START in s:
        s = re.sub(re.escape(START) + r".*?" + re.escape(END), lambda _: block, s, flags=re.S)
    else:  # first run: replace the hand-made section
        head = "## Tool catalog and status" if name == "README.md" else "## Catálogo de herramientas y estado"
        stop = "### Presets" if name == "README.md" else "## Arquitectura Entregada"
        a, b = s.index(head), s.index(stop)
        s = s[:a] + block + "\n\n" + s[b:]
    s = re.sub(r"\*\*\d+ small, deterministic utilities\*\*", f"**{N} small, deterministic utilities**", s)
    p.write_text(s, encoding="utf-8")
print(f"README catalogs regenerated: {N} shipped, {len(planned)} planned")
