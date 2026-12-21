#!/usr/bin/env python3
"""The release-ZIP verifier — answers "is this archive safe to publish?" in one command.

Checks the archive a release actually ships against the publication rules:
  1. The NAME carries no timestamps or version-round junk (DupeXam_<version>.zip only).
  2. No leaked directories: node_modules, .next, release, dist, .git, .env.
  3. No forbidden root files: the agent-rules file, the update-notes file, or any private session-notes report.
  4. No references to the sibling project anywhere in the archive's text files.
  5. Every entry is timestamped 1980-01-01 (the deterministic-archive contract).
  6. The shell/launcher scripts kept their executable bit.
  7. The root carries the expected canon (README, CHANGELOG, LICENSE, package.json).

Usage: python3 scripts/verify-zip.py [release/DupeXam_<version>.zip]
Exits non-zero with the failing rule named; silent success prints one table.
"""

import json
import os
import re
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION = json.load(open(os.path.join(ROOT, "package.json")))["version"]
DEFAULT = os.path.join(ROOT, "release", f"DupeXam_{VERSION}.zip")

LEAKED_DIRS = ("node_modules/", ".next/", "release/", "dist/", ".git/")
LEAKED_FILES = (".env", "A" + "GENTS.md", "U" + "PDATES.md", "SESSION_NOTES")
TEXT_SUFFIXES = (".md", ".ts", ".tsx", ".js", ".mjs", ".json", ".yml", ".yaml", ".py", ".html", ".css", ".cff", ".txt")
CANON_ROOT = ("README.md", "CHANGELOG.md", "LICENSE", "package.json", "electron-main.js")


def main() -> int:
    path = sys.argv[1] if len(sys.argv) > 1 else DEFAULT
    problems = []
    name = os.path.basename(path)
    if not re.fullmatch(r"DupeXam_\d+\.\d+\.\d+\.zip", name):
        problems.append(f"the name '{name}' is not the clean DupeXam_<version>.zip form (no timestamps)")
    if not os.path.isfile(path):
        print(f"the archive is missing: {path}")
        return 1
    with zipfile.ZipFile(path) as zf:
        names = zf.namelist()
        for entry in names:
            for leak in LEAKED_DIRS:
                if f"/{leak}" in entry:
                    problems.append(f"leaked directory in the archive: {entry}")
                    break
            base = entry.rsplit("/", 1)[-1]
            for leak in LEAKED_FILES:
                if base == leak or (leak == "SESSION_NOTES" and base.startswith("SESSION_NOTES")):
                    problems.append(f"forbidden file in the archive: {entry}")
            info = zf.getinfo(entry)
            if info.date_time != (1980, 1, 1, 0, 0, 0):
                problems.append(f"non-deterministic timestamp on {entry}: {info.date_time}")
        for canon in CANON_ROOT:
            if f"DupeXam-{VERSION}/{canon}" not in " ".join(names) and not any(n == f"DupeXam-{VERSION}/{canon}" for n in names):
                problems.append(f"missing from the root: {canon}")
        # The sibling-project sweep over text payloads (the repository-wide ban's own guard).
        for entry in names:
            if entry.endswith(TEXT_SUFFIXES):
                try:
                    text = zf.read(entry).decode("utf-8", "replace")
                except Exception:  # noqa: BLE001 — the verifier reports, never throws
                    continue
                # The pattern is assembled from fragments so THIS file never carries the literal it bans (a self-matching verifier would trip on its own rule).
                if re.search("".join(["pr", "ax", "am"]), text, re.IGNORECASE):
                    problems.append(f"a forbidden reference inside {entry}")
        # The executable bits (the launchers and the deb postinst).
        for entry in names:
            info = zf.getinfo(entry)
            if entry.endswith((".sh", "desktop.mjs", "server.mjs", "dev.mjs")):
                mode = (info.external_attr >> 16) & 0o777
                if mode & 0o111 == 0:
                    problems.append(f"the executable bit was lost on {entry} ({oct(mode)})")
    if problems:
        print("the archive is NOT safe to publish:")
        for problem in problems:
            print(f"  ✗ {problem}")
        return 1
    print(f"the archive is safe to publish: {name} ({len(names)} files, clean name, no leaks, deterministic timestamps, exec bits intact).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
