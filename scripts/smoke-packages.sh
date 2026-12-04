#!/usr/bin/env bash
# Installs the three BUILT packages in clean environments and runs the real thing, so a package
# that only works from the repo checkout (missing manifest, missing files) never gets published.
# Usage: scripts/smoke-packages.sh   (from the repo root; needs node, python3 and dotnet)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
INIT='{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}'
LIST='{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'

check_mcp() { # name, then the server command
  local name="$1"; shift
  local out
  out="$(printf '%s\n%s\n' "$INIT" "$LIST" | "$@" 2>/dev/null | head -2)"
  echo "$out" | grep -q '"serverInfo"' || { echo "FAIL [$name]: no initialize response"; exit 1; }
  local n; n="$(echo "$out" | tail -1 | python3 -c 'import sys,json; print(len(json.load(sys.stdin)["result"]["tools"]))')"
  [ "$n" -ge 9 ] || { echo "FAIL [$name]: tools/list returned $n tools, expected the 9 of the minimal preset"; exit 1; }
  echo "OK   [$name]: $n tools from a clean install"
}

# npm: build if needed, pack, install into an empty project, run the bin
[ -d "$ROOT/packages/node/dist" ] || ( cd "$ROOT" && npm ci --silent && npm run build:node --silent )
( cd "$ROOT/packages/node" && npm pack --silent --pack-destination "$WORK" >/dev/null )
mkdir "$WORK/node" && ( cd "$WORK/node" && npm init -y >/dev/null && npm i --silent "$WORK"/warlockcode-wartools-ai-*.tgz >/dev/null )
check_mcp npm "$WORK/node/node_modules/.bin/wartools-ai" --preset minimal

# PyPI: build the wheel, install it into a fresh venv, run the console script
python3 -m venv "$WORK/pybuild" && "$WORK/pybuild/bin/pip" -q install build
( cd "$ROOT/packages/python" && "$WORK/pybuild/bin/python" -m build --wheel -o "$WORK/whl" . >/dev/null )
python3 -m venv "$WORK/py" && "$WORK/py/bin/pip" -q install "$WORK"/whl/*.whl
check_mcp pypi "$WORK/py/bin/wartools-ai" --preset minimal

# NuGet: pack, reference the .nupkg from a fresh console app, execute a tool
export DOTNET_ROLL_FORWARD=LatestMajor DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1
dotnet pack "$ROOT/packages/dotnet/src/WarlockCode.WarToolsAI/WarlockCode.WarToolsAI.csproj" -c Release -o "$WORK/nupkg" >/dev/null
VER="$(ls "$WORK"/nupkg/WarlockCode.WarToolsAI.*.nupkg | sed -E 's#.*/WarlockCode\.WarToolsAI\.(.*)\.nupkg#\1#' | grep -v symbols | head -1)"
dotnet new console -o "$WORK/app" >/dev/null
cat > "$WORK/app/Program.cs" <<CS
using WarlockCode.WarToolsAI;
var kit = WarTools.Create(new WarToolsOptions { Preset = "minimal" });
var res = await kit.ExecuteAsync("time.now", new { timezone = "UTC" });
Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(res));
CS
( cd "$WORK/app" && dotnet add package WarlockCode.WarToolsAI --version "$VER" --source "$WORK/nupkg" >/dev/null )
rm -rf "$HOME/.nuget/packages/warlockcode.wartoolsai/$VER"
OUT="$(cd "$WORK/app" && dotnet run 2>&1 | tail -3)"
echo "$OUT" | grep -q '"Ok":true\|"ok":true' || { echo "FAIL [nuget]: $OUT"; exit 1; }
echo "OK   [nuget]: time.now ran from the packed nupkg ($VER)"
