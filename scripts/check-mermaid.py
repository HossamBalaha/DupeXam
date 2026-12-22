#!/usr/bin/env python3
"""Validate every mermaid fence in the docs tree with the mermaid CLI (mmdc).

The docs build (sphinxcontrib-mermaid) embeds the diagrams but renders them
CLIENT-SIDE — a broken diagram ships green through every build gate and dies
in the reader's browser. This gate renders each fence through mmdc headlessly.
"""
import os
import re
import subprocess
import sys
import tempfile

DOCS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "docs")

fence_re = re.compile(r"```(?:\{)?mermaid(?:\})?\n(.*?)```", re.DOTALL)

total = 0
failed = []
for base, _dirs, names in os.walk(DOCS):
    for name in sorted(names):
        if not name.endswith(".md"):
            continue
        text = open(os.path.join(base, name), encoding="utf-8").read()
        for index, match in enumerate(fence_re.finditer(text)):
            total += 1
            with tempfile.NamedTemporaryFile("w", suffix=".mmd", delete=False) as handle:
                handle.write(match.group(1))
                path = handle.name
            result = subprocess.run(["mmdc", "-i", path, "-o", path + ".svg"], capture_output=True, text=True)
            os.unlink(path)
            if os.path.exists(path + ".svg"):
                os.unlink(path + ".svg")
            if result.returncode != 0:
                failed.append((os.path.relpath(os.path.join(base, name), DOCS), index + 1, (result.stderr or "").strip().splitlines()[-1] if (result.stderr or "").strip() else "(no stderr)"))

print(f"validated {total} mermaid diagrams")
for (page, index, error) in failed:
    print(f"  FAIL {page} diagram #{index}: {error}")
sys.exit(1 if failed else 0)
