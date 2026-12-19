#!/usr/bin/env python3
'''Package the DupeXam repository into the delivery ZIP (the version comes from package.json — never a frozen constant, and never a wall-clock stamp in the NAME: two runs of the same tree produce the same archive name, so a release never carries a rebuild-dependent file name).'''
import json
import os
import zipfile

# The project root and the output path (repo-relative by default — a machine-specific absolute OUTDIR wrote the release archive OUTSIDE the workspace, where the release workflow's artifact glob found nothing and every release shipped without its delivery archive).
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# The version from package.json (the archive name and the root folder always match the app — a hardcoded version drifted on the next bump).
with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as packageFile:
  VERSION = json.load(packageFile)["version"]

# The output (VERSION-stamped only — a timestamped name changed on every rebuild, and a tag release carrying `DupeXam_0.2.0_2026-12-16_0429.zip` pointed at WHICH rebuild, not WHICH code; the tag itself is the timestamp).
OUTDIR = os.environ.get("DUPEXAM_ZIP_OUT", os.path.join(ROOT, "release"))
OUT = os.path.join(OUTDIR, f"DupeXam_{VERSION}.zip")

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
    entries.append((full, f"DupeXam-{VERSION}/" + rel.replace(os.sep, "/")))

count = 0
with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as zf:
  for full, arcName in entries:
    info = zipfile.ZipInfo(arcName, date_time=(1980, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    # The Unix host stamp (ZipInfo's create_system defaults to 0 (FAT) on Windows and 3 (Unix) elsewhere — the "byte-identical archives" contract broke across build platforms before this pin).
    info.create_system = 3
    # The permission carry from the REAL mode bits (os.access(X_OK) is true for any readable file on Windows — a Windows-built archive marked EVERY entry 755; the stat mask reads the actual execute permission).
    info.external_attr = (0o755 if (os.stat(full).st_mode & 0o111) != 0 else 0o644) << 16
    with open(full, "rb") as source:
      zf.writestr(info, source.read())
    count += 1
print(f"Wrote {OUT} with {count} files")
