#!/usr/bin/env python3
"""Insert the missing mermaid diagrams and tables into the docs pages.

The documentation's design standard: every flow, architecture and decision is a
rendered diagram, every enumeration a table. This script adds the diagrams to
the pages that still lack one (shortcuts, the developer reference pages, the
reference catalogs) and converts the IP notice's prose enumerations into
tables. Each insertion anchors on a unique existing line; an anchor that no
longer matches fails loudly instead of silently misplacing the block.
"""

import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "docs"))

# Each insertion: (relative path, the unique anchor line, the block to insert after it).
INSERTIONS = [
  (
    "shortcuts.md",
    "{guilabel} Every shortcut in DupeXam 0.1.0, by scope.",
    """
```{mermaid}
flowchart TD
  K[A chord is pressed] --> T{Inside a text<br/>entry control?}
  T -- yes --> O[The control keeps the key<br/>an app chord never fires]
  T -- no --> M{An overlay is open?<br/>palette · settings · a dialog ·<br/>the wizard · the tour}
  M -- yes --> D[The dialog owns the key<br/>app chords stay inert]
  M -- no --> S{The chord's scope}
  S -- global --> G[Palette Ctrl+K · settings Ctrl+, ·<br/>tabs Ctrl+1/2 · panels Ctrl+B/J]
  S -- results --> R[Filter / or F3 · select-all Ctrl+Shift+A ·<br/>pattern Ctrl+Shift+F · invert Ctrl+Shift+I]
  S -- app-wide --> A[Scan Ctrl+Enter · undo Ctrl+Z ·<br/>theme Alt+T · cycle themes Shift+Alt+T]
  style O fill:#9ca3af,color:#111
  style D fill:#9ca3af,color:#111
```
""",
  ),
  (
    "developer/testing.md",
    "{guilabel} The gate pyramid: unit vectors, contracts, assembly, and browser smoke.",
    """
```{mermaid}
flowchart TD
  U[The unit suites<br/>vitest — the algorithm and<br/>contract vectors] --> B[The bundle gates<br/>lint · typecheck · the<br/>changelog structure checker] --> S[The assembly gate<br/>bun run zip — the deterministic<br/>delivery archive] --> H[The browser smoke<br/>an HTTP-200 pass over the<br/>production server]
  B -. every push and pull request .-> CI[The CI workflow]
  U --> CI
  B -. on the release tag .-> REL[The Release workflow<br/>tests → build → the draft<br/>→ the desktop matrix]
  style CI fill:#059669,color:#fff
  style REL fill:#2563eb,color:#fff
```
""",
  ),
  (
    "developer/release-workflow.md",
    "The CI workflow (`ci.yml`) runs on every push and pull request with the same bun gate — install on the frozen lockfile, test, build, lint, typecheck, and an HTTP-200 smoke on the production server at port 3458 — so a broken gate stops the release before the tag.",
    """
```{mermaid}
sequenceDiagram
  participant Dev as The maintainer
  participant CI as CI (every push)
  participant R as Release (the tag)
  participant D as Release desktop (the matrix)
  Dev->>CI: push — the gates run
  CI->>CI: lint · typecheck · tests · build ·<br/>the HTTP-200 smoke on :3458
  Dev->>R: tag vX.Y.Z
  R->>R: verify → build → the delivery archive
  R->>R: create the DRAFT release
  R->>D: dispatch (the draft exists first)
  D->>D: build the matrix<br/>(win · linux · macos)
  D->>D: attach binaries + feeds +<br/>.sha256 checksums
  D->>R: publish — the draft flips only<br/>after every platform attached
```
""",
  ),
  (
    "reference/menus-reference.md",
    "{guilabel} Every menu and menu item, in order — plus the right quick-actions strip, the sources sidebar, the output panel, the status footer, the workspace context menu, and the command palette groups.",
    """
```{mermaid}
flowchart LR
  MB[The menubar<br/>seven menus] --> F[File<br/>roots · presets · the scan ·<br/>the app wizard]
  MB --> E[Edit<br/>selection · pattern · copy]
  MB --> S[Selection<br/>the 21 strategies<br/>in seven categories]
  MB --> V[View<br/>tabs · panels · themes]
  MB --> T[Tools<br/>the modals: strategies · recovery ·<br/>operations · log · wasted]
  MB --> W[Window<br/>layout resets · zoom]
  MB --> H[Help<br/>tour · wizard · docs · repo]
  style MB fill:#059669,color:#fff
```
""",
  ),
  (
    "reference/project-layout.md",
    "{guilabel} The annotated repository tree of the application.",
    """
```{mermaid}
flowchart TD
  APP["src/app — the routes<br/>(landing · download hub · the IDE)"] --> SHELL["src/app/ide — the shell<br/>menubar · sidebar · workspace · output panel"]
  SHELL --> COMP["src/components/dupexam — the surfaces<br/>scan · results · settings · dialogs · tour"]
  COMP --> STATE["ide-state · ide-actions · ide-scan ·<br/>ide-mutations · ide-types — the store slices"]
  STATE --> LIB["src/lib/dupexam — the pure domain<br/>pipeline · scanner · selector · results · storage"]
  LIB --> WORK["the workers — hash-worker ·<br/>gpu-worker (the WebGPU lane)"]
  style LIB fill:#059669,color:#fff
  style WORK fill:#2563eb,color:#fff
```
""",
  ),
  (
    "settings.md",
    "{guilabel} Every setting, its shape, and its default — persisted instantly in `localStorage` under the key `dupexam.settings.v1` (schema v5, deep-merged over defaults; an older file imports with a version warning and the missing sections fill from defaults).",
    """
```{mermaid}
flowchart TD
  O[Settings open — Ctrl+, · the gear<br/>· the View menu · the palette] --> L[The vertical rail<br/>the tab list, fixed]
  O --> Q[The flat search<br/>across every tab's rows]
  Q -- a hit --> J[Jump: the tab switches,<br/>the row scrolls into view,<br/>the ring highlight marks it]
  L --> B[The rows — every row one shared<br/>shape: label · hint · control]
  B -- change --> DR[The DRAFT holds the edit<br/>nothing persists yet]
  DR -- Save --> P[Persisted to localStorage<br/>a toast confirms]
  DR -- Reset --> C[The draft discards<br/>the stored values return]
  style P fill:#059669,color:#fff
```
""",
  ),
  (
    "index.md",
    "See [Getting started](getting-started.md) for the full walkthrough and [Desktop app](guide/desktop.md) for the desktop builds.",
    """
```{mermaid}
flowchart LR
  I[Install — bun install] --> B[Build — bun run build] --> S[Start — bun run start<br/>http://localhost:3458] --> G[Grant a folder root] --> C[Review the criteria] --> R[Run the scan] --> V[The five-stage pipeline<br/>verify bytes, never names] --> P[Pick a strategy · preview · act<br/>with a recovery manifest]
  style R fill:#059669,color:#fff
```
""",
  ),
]

# The IP notice's enumerations, converted from prose bullets to the tables the standard asks for.
IP_TABLES = [
  (
    "## What is reserved",
    """- The **DupeXam name and brand**, the logo, and the visual identity of the interface.
- The **documentation set** as published (ReadTheDocs and GitHub Pages renders).
- The **idea layer**: the described workflow combinations — the multi-stage verified pipeline with a matching score, the recovery-manifest undo system, the strategy registry, and the disposition/recovery wizard organization — as documented across this repository, in the changelog, and in the README. "Open source" does not mean "open invention": copying the code with the identity and calling it a different product is not permitted.""",
    """| Reserved layer | What it covers |
| --- | --- |
| The name and brand | The DupeXam name, the logo, and the visual identity of the interface. |
| The documentation set | The pages as published (the ReadTheDocs and GitHub Pages renders). |
| The idea layer | The described workflow combinations — the multi-stage verified pipeline with a matching score, the recovery-manifest undo system, the strategy registry, and the disposition/recovery wizard organization — as documented across this repository, in the changelog, and in the README. "Open source" does not mean "open invention": copying the code with the identity and calling it a different product is not permitted. |""",
  ),
  (
    "## What you may do",
    """Use, study, modify, and share the software under the MIT license terms; fork for personal or academic use with attribution; quote short passages of documentation with a link back.""",
    """| Permission | The grant |
| --- | --- |
| Use, study, modify, share | The software, under the MIT license terms. |
| Fork | Personal or academic use, with attribution. |
| Quote | Short passages of documentation, with a link back. |""",
  ),
  (
    "## What you may not do",
    """Remove or alter the attribution, rebrand the application as your own, or commercialize the identity without written permission.""",
    """| Prohibition | The line it draws |
| --- | --- |
| Attribution removal | Do not remove or alter the attribution. |
| Rebranding | Do not present the application as your own product. |
| Identity commercialization | Not without written permission. |""",
  ),
]


def main() -> int:
  """Apply every insertion, asserting one exact anchor per file."""
  changed = 0
  for relative, anchor, block in INSERTIONS:
    path = os.path.join(DOCS, relative)
    text = open(path, encoding="utf-8").read()
    if anchor not in text:
      print(f"ANCHOR NOT FOUND in {relative}: {anchor[:60]}…", file=sys.stderr)
      return 1
    if text.count(anchor) != 1:
      print(f"ANCHOR NOT UNIQUE in {relative} ({text.count(anchor)} matches)", file=sys.stderr)
      return 1
    if block.strip() in text:
      print(f"already inserted in {relative} — skipped (idempotent)")
      continue
    text = text.replace(anchor, anchor + "\n" + block.rstrip("\n") + "\n", 1)
    open(path, "w", encoding="utf-8", newline="\n").write(text)
    changed += 1
    print(f"inserted a diagram into {relative}")
  # The IP notice's table conversions.
  path = os.path.join(DOCS, "ip-notice.md")
  text = open(path, encoding="utf-8").read()
  for heading, old, new in IP_TABLES:
    if new in text:
      continue
    if old not in text:
      print(f"IP ANCHOR NOT FOUND: {heading}", file=sys.stderr)
      return 1
    text = text.replace(old, new, 1)
    print("converted an IP-notice enumeration into a table")
  open(path, "w", encoding="utf-8", newline="\n").write(text)
  print(f"done — {changed} diagrams inserted")
  return 0


if __name__ == "__main__":
  raise SystemExit(main())
