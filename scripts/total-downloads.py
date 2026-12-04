#!/usr/bin/env python3
"""Download counters for the README badges (shields.io endpoint JSON), stdlib only.

Writes docs/assets/downloads/{npm,pypi,nuget,total}.json, which the docs workflow publishes at
https://jmmana.github.io/WarToolsAI/assets/downloads/<name>.json. A registry that has no data yet
(a brand new package) counts as 0, so a badge always shows a number and never an error.
"""
import json, sys, urllib.request, urllib.error
from datetime import date
from pathlib import Path

NPM, PYPI, NUGET = "@warlockcode/wartools-ai", "warlockcode-wartools-ai", "WarlockCode.WarToolsAI"
OUT = Path(__file__).resolve().parent.parent / "docs" / "assets" / "downloads"


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "wartoolsai-download-counters"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def npm():
    # range API: sum every day since the first release (max 18 months per call; the package is younger)
    d = get(f"https://api.npmjs.org/downloads/range/2026-01-01:{date.today().isoformat()}/{NPM}")
    return sum(x["downloads"] for x in d.get("downloads", []))


def pypi():
    # pepy.tech counts CI installs too (the number other READMEs show); it only tracks a project
    # after its first lookup, so fall back to pypistats (no mirrors) while pepy answers 404.
    try:
        return int(get(f"https://pepy.tech/api/v2/projects/{PYPI}").get("total_downloads", 0))
    except urllib.error.HTTPError as e:
        if e.code != 404:
            raise
    d = get(f"https://pypistats.org/api/packages/{PYPI}/overall?mirrors=false")
    return sum(x["downloads"] for x in d.get("data", []) if x.get("category") == "without_mirrors")


def nuget():
    d = get(f"https://azuresearch-usnc.nuget.org/query?q=packageid:{NUGET}&prerelease=true")
    return sum(x.get("totalDownloads", 0) for x in d.get("data", []) if x.get("id", "").lower() == NUGET.lower())


counts = {}
for name, fn in (("npm", npm), ("pypi", pypi), ("nuget", nuget)):
    try:
        counts[name] = int(fn())
    except urllib.error.HTTPError as e:  # 404: the registry does not know the package yet
        print(f"{name}: HTTP {e.code}, counted as 0")
        counts[name] = 0
    except Exception as e:
        print(f"{name}: {e.__class__.__name__}: {e}, counted as 0", file=sys.stderr)
        counts[name] = 0
counts["total"] = sum(counts.values())

COLORS = {"npm": "CB3837", "pypi": "10B981", "nuget": "004880", "total": "3B82F6"}
LABELS = {"npm": "npm downloads", "pypi": "PyPI downloads", "nuget": "NuGet downloads", "total": "total downloads"}
OUT.mkdir(parents=True, exist_ok=True)
for k, n in counts.items():
    (OUT / f"{k}.json").write_text(json.dumps({
        "schemaVersion": 1, "label": LABELS[k], "message": f"{n:,}",
        "color": COLORS[k] if n else "6B7280", "cacheSeconds": 3600,
    }, indent=2) + "\n", encoding="utf-8")
print("downloads:", counts)
