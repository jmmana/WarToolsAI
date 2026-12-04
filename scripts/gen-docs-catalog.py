#!/usr/bin/env python3
"""Generate docs/catalog.md and docs/catalog.es.md from spec/registry-manifest.json.

Status: a tool is 'released' if it exists in the manifest of the latest git tag,
otherwise 'main' (implemented in the three SDKs, not yet released).
"""
import json, subprocess
from pathlib import Path

root = Path(__file__).resolve().parent.parent
m = json.loads((root / "spec/registry-manifest.json").read_text())

def sh(*a):
    r = subprocess.run(a, cwd=root, capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else ""

tag = sh("git", "describe", "--tags", "--abbrev=0")
released = set()
if tag:
    old = sh("git", "show", f"{tag}:spec/registry-manifest.json")
    if old:
        released = {t["name"] for t in json.loads(old)["tools"]}

T = {
 "en": dict(title="Tool catalog", intro="{n} tools in {d} domains, generated from `spec/registry-manifest.json`. About {tok} tokens of schemas if you enable all of them. Status: **Released** = in `{tag}`; **On main** = implemented in the three SDKs, ships in the next release.",
            h=["Tool","Domain","Priority","Description","Status","Approval"], rel="Released", main="On main", yes="required", dom="Domain"),
 "es": dict(title="Catálogo de herramientas", intro="{n} herramientas en {d} dominios, generado desde `spec/registry-manifest.json`. Unos {tok} tokens de esquemas si las habilitas todas. Estado: **Publicada** = en `{tag}`; **En main** = implementada en los tres SDK, sale en el próximo release.",
            h=["Herramienta","Dominio","Prioridad","Descripción","Estado","Aprobación"], rel="Publicada", main="En main", yes="requerida", dom="Dominio"),
}
tools = m["tools"]
tok = sum(t["approxSchemaTokens"] for t in tools)
doms = sorted({t["domain"] for t in tools})
for lang, s in T.items():
    out = [f"# {s['title']}", "", s["intro"].format(n=len(tools), d=len(doms), tok=f"{tok:,}", tag=tag or "latest"), ""]
    out.append("| " + " | ".join(s["h"]) + " |")
    out.append("| :--- | :--- | :-: | :--- | :-: | :-: |")
    for t in tools:
        st = s["rel"] if (not released or t["name"] in released) else s["main"]
        ap = s["yes"] if t.get("requiresApproval") else ""
        summ = t["summary"].replace("|", "\\|")
        out.append(f"| `{t['name']}` | {t['domain']} | {t['priority']} | {summ} | {st} | {ap} |")
    name = "catalog.md" if lang == "en" else "catalog.es.md"
    (root / "docs" / name).write_text("\n".join(out) + "\n")
print(f"{len(tools)} tools, {len(released)} released in {tag}")
