#!/usr/bin/env python3
"""Keep server.json (MCP Registry manifest) in step with the packages. Stdlib only.

Checks: the version in server.json equals the npm, PyPI and NuGet versions; every package entry
points at the right identifier and version; npm package.json carries mcpName and the PyPI README the
mcp-name marker (the registry verifies ownership by reading the PUBLISHED package).
If `jsonschema` is installed it also validates against the schema named in $schema (set
WARTOOLS_SCHEMA_FILE to a local copy to skip the network).
"""
import json, os, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
server = json.loads((ROOT / "server.json").read_text(encoding="utf-8"))
node = json.loads((ROOT / "packages/node/package.json").read_text(encoding="utf-8"))
py = (ROOT / "packages/python/pyproject.toml").read_text(encoding="utf-8")
cs = (ROOT / "packages/dotnet/src/WarlockCode.WarToolsAI/WarlockCode.WarToolsAI.csproj").read_text(encoding="utf-8")
py_readme = (ROOT / "packages/python/README.md").read_text(encoding="utf-8")

errors = []
ver = server["version"]
versions = {
    "npm": node["version"],
    "pypi": re.search(r'^version\s*=\s*"([^"]+)"', py, re.M).group(1),
    "nuget": re.search(r"<Version>([^<]+)</Version>", cs).group(1),
}
for k, v in versions.items():
    if v != ver:
        errors.append(f"server.json version {ver} != {k} version {v}")
name = server["name"]
if node.get("mcpName") != name:
    errors.append(f"packages/node/package.json mcpName must be {name!r}")
if f"mcp-name: {name}" not in py_readme:
    errors.append(f"packages/python/README.md must contain 'mcp-name: {name}'")
expected = {"npm": node["name"], "pypi": re.search(r'^name\s*=\s*"([^"]+)"', py, re.M).group(1)}
for pkg in server.get("packages", []):
    t = pkg["registryType"]
    if pkg["identifier"] != expected.get(t):
        errors.append(f"{t} package identifier {pkg['identifier']!r} != {expected.get(t)!r}")
    if pkg["version"] != ver:
        errors.append(f"{t} package version {pkg['version']} != {ver}")
if len(server.get("description", "")) > 100:
    errors.append("server.json description must be at most 100 characters")

try:
    import jsonschema, urllib.request
    local = os.environ.get("WARTOOLS_SCHEMA_FILE")
    schema = json.loads(Path(local).read_text()) if local else json.loads(urllib.request.urlopen(server["$schema"], timeout=20).read())
    jsonschema.validate(server, schema)
    print("server.json validates against", server["$schema"])
except ImportError:
    pass
except Exception as e:  # schema or network problem is reported but real validation errors are not hidden
    if e.__class__.__name__ == "ValidationError":
        errors.append(f"schema: {e.message} at {list(e.absolute_path)}")
    else:
        print(f"note: schema validation skipped ({e.__class__.__name__}: {e})")

if errors:
    print("server.json check FAILED:\n - " + "\n - ".join(errors), file=sys.stderr)
    sys.exit(1)
print(f"OK: server.json {name} {ver} matches npm, PyPI and NuGet")
