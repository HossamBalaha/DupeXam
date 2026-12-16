#!/usr/bin/env python3
'''Package the DupeXam repository into the delivery ZIP (the version and the timestamp stamp come from package.json and the clock — never a frozen constant).'''
import datetime
import json
import os
import zipfile

# The project root and the output path (repo-relative by default — a machine-specific absolute OUTDIR wrote the release archive OUTSIDE the workspace, where the release workflow's artifact glob found nothing and every release shipped without its delivery archive).
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# The version from package.json (the archive name and the root folder always match the app — a hardcoded version drifted on the next bump).
with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as packageFile:
  VERSION = json.load(packageFile)["version"]

# The timestamp stamp (the clock at run time unless DUPEXAM_ZIP_STAMP overrides it).
STAMP = os.environ.get("DUPEXAM_ZIP_STAMP", datetime.datetime.now().strftime("%Y-%m-%d_%H%M"))
OUTDIR = os.environ.get("DUPEXAM_ZIP_OUT", os.path.join(ROOT, "release"))
OUT = os.path.join(OUTDIR, f"DupeXam_{VERSION}_{STAMP}.zip")

# The excluded trees (build outputs, caches, environment state, desktop installers, Pages export, the local Sphinx build output, agent/IDE state).
EXCLUDE_DIRS = {"node_modules", ".next", "cache", "__pycache__", ".git", "dist", "dist-desktop", "out", "build-out", "release", "_build", ".idea", ".vscode", ".claude", ".cursor"}

# The excluded file patterns (build info, logs, OS noise, and every secret-bearing dotfile — a developer's .env on disk used to ship inside every published release archive).
EXCLUDE_SUFFIXES = (".tsbuildinfo", ".log", ".DS_Store")
EXCLUDE_NAMES = {".env", ".env.local", ".env.production", ".env.development"}

def Include(path: str) -> bool:
  # The filter: skip excluded directories, OS noise, and secret-bearing files.
  parts = path.split(os.sep)
  if any(part in EXCLUDE_DIRS for part in parts):
    return False
  if path.endswith(EXCLUDE_SUFFIXES):
    return False
  if os.path.basename(path) in EXCLUDE_NAMES or (os.path.basename(path).startswith(".env") and os.path.basename(path) != ".env.example"):
    return False
  if path.endswith((".pem", ".key")):
    return False
  return True

os.makedirs(os.path.dirname(OUT), exist_ok=True)

# The deterministic entry collection: a SORTED walk with a FIXED ZipInfo timestamp so two runs of the same tree build byte-identical archives (a wall-clock stamp inside the entries made every rebuild differ and broke artifact checksum comparison).
entries = []
for base, dirs, files in os.walk(ROOT):
  dirs[:] = sorted(d for d in dirs if d not in EXCLUDE_DIRS)
  for name in sorted(files):
    full = os.path.join(base, name)
    rel = os.path.relpath(full, ROOT)
    if not Include(rel):
      continue
    entries.append((full, os.path.join(f"DupeXam-{VERSION}", rel.replace(os.sep, "/"))))

count = 0
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as zf:
  for full, arcName in entries:
    info = zipfile.ZipInfo(arcName, date_time=(1980, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    # The permission carry (the executable bit survives the archive — the deb postinst script build/postinst-deb.sh ships runnable; every other file stays 644).
    info.external_attr = (0o755 if os.access(full, os.X_OK) else 0o644) << 16
    with open(full, "rb") as source:
      zf.writestr(info, source.read())
    count += 1
print(f"Wrote {OUT} with {count} files")
