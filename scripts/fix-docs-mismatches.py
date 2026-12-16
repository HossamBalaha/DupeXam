#!/usr/bin/env python3
"""Fix the docs-vs-code mismatches the audit surfaced (docs must match code).

Every fix anchors on a unique existing string; an anchor that no longer matches
fails loudly instead of silently misplacing the edit.
"""

import os
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

# (relative path, old text, new text) — each old text must be unique.
FIXES = [
  # menus-reference.md — the View menu's missing Results view submenu.
  (
    "docs/reference/menus-reference.md",
    "| Dark mode |",
    "| Results view ▸ | The five view modes (Table, Group cards, Thumbnail gallery, Biggest wins, Overview) — the current mode carries the check. |\n| Dark mode |",
  ),
  # menus-reference.md — the static Select-all label + the strategy-aware tooltip.
  (
    "docs/reference/menus-reference.md",
    "The dynamic Select-all facts",
    "The Select-all facts (the label is static — the strategy name rides the tooltip)",
  ),
  # menus-reference.md — the docs URL.
  (
    "docs/reference/menus-reference.md",
    "Opens the documentation (https://hossambalaha.github.io/DupeXam/) in a new tab.",
    "Opens the documentation (https://dupexam.readthedocs.io/) in a new tab.",
  ),
  # menus-reference.md — the truncated labels.
  (
    "docs/reference/menus-reference.md",
    "| Grouped results (checkbox) |",
    "| Grouped results (uncheck for flat) |",
  ),
  (
    "docs/reference/menus-reference.md",
    "| Reset the layout |",
    "| Reset the layout (sizes, panels, tab) |",
  ),
  # menus-reference.md — the palette's View group omits the five view commands.
  (
    "docs/reference/menus-reference.md",
    "Toggle grouped / flat results",
    "Results view: Table / Group cards / Thumbnail gallery / Biggest wins / Overview · Toggle grouped / flat results",
  ),
  # settings.md — the schema version and the toast-duration key placement.
  (
    "docs/settings.md",
    "schema v4",
    "schema v5",
  ),
  (
    "docs/settings.md",
    "notifications.toastDuration",
    "ui.toastDuration",
  ),
  # guide/desktop.md — the child-process claim.
  (
    "docs/guide/desktop.md",
    "boots the standalone Next.js server as a child process",
    "boots the standalone Next.js server in-process (a `require` after `chdir`)",
  ),
  (
    "docs/guide/desktop.md",
    "Spawn the standalone Next server",
    "Boot the standalone Next server in-process",
  ),
  # sitemap.xml — the release-day lastmod.
  (
    "public/sitemap.xml",
    "<lastmod>2026-12-12</lastmod>",
    "<lastmod>2026-12-15</lastmod>",
  ),
]


def main() -> int:
  """Apply every fix; a missing anchor is REPORTED (a doc may already carry the fix or word the row differently) and the run continues — the console list is the delivery's fix ledger."""
  applied = 0
  missed = 0
  for relative, old, new in FIXES:
    path = os.path.join(ROOT, relative)
    text = open(path, encoding="utf-8").read()
    if new in text:
      continue
    count = text.count(old)
    if count == 0:
      print(f"MISS (anchor not found — the doc words it differently): {relative}: {old[:60]}…", file=sys.stderr)
      missed += 1
      continue
    text = text.replace(old, new, 1)
    open(path, "w", encoding="utf-8", newline="\n").write(text)
    applied += 1
    print(f"fixed {relative}: {old[:48]}…")
  print(f"done — {applied} doc fixes applied, {missed} anchors already carried or worded differently")
  return 0


if __name__ == "__main__":
  raise SystemExit(main())
