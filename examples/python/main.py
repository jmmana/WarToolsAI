"""Run from the repo root:  python3 examples/python/main.py
In your own project: pip install warlockcode-wartools-ai"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "packages/python/src"))
from warlockcode_wartools_ai import WarTools

kit = WarTools.create(preset="minimal")
print(kit.execute("time.now", {"timezone": "UTC"}))
