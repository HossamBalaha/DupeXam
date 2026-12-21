# The DupeXam architecture

```{admonition} TL;DR
:class: tip
This document describes the real architecture of the 0.3.0 tree, written against the source: a module-layout table across six layers (marketing pages, the IDE shell, the split React store, the workbench views, the engine under src/lib/dupexam/, and the platform scripts), the staged scan pipeline with its key invariants, the single-context state model with its three coordinated selection sets, and the disposition path from wizard through audit and restore. It closes with the verification surfaces — 348 vitest tests across 34 files, the 1,000-file deterministic corpus, and the bun run check / bun run build gates — and the four deployment surfaces: the standalone server, GitHub Pages, the electron-builder matrix, and ReadTheDocs. Use it to locate a responsibility before reading any module.
```

This document describes the REAL architecture of the 0.3.0 tree — the module layout, the scan pipeline, the state model and the deployment surfaces. It is written against the source (`src/lib/dupexam/`, `src/components/dupexam/`, `src/app/`), not against intent.

## The system at a glance

DupeXam is a local-first duplicate-file workbench: a Next.js 16 (App Router) application with React 19, TypeScript in strict mode, Tailwind CSS v4 and Radix UI primitives, run with bun. Everything executes in the browser (or the Electron desktop shell) — there is no server component, no database and no telemetry. The application reads folders exclusively through the handles the user grants.

```mermaid
flowchart LR
  subgraph Public["The public pages (server-rendered)"]
    Landing["/ — the landing page"]
    Download["/download — the desktop download hub"]
  end
  subgraph Ide["The workbench (client)"]
    Shell["/ide — the IDE shell"]
    Store["The split store (ide-state)"]
    Engine["The engine (src/lib/dupexam)"]
  end
  Landing --> Shell
  Download --> Releases["GitHub Releases (installers + checksums)"]
  Shell --> Store
  Store --> Engine
  Engine --> FS[("The granted folders (File System Access API / directory input)")]
  Engine --> IDB[("IndexedDB (audit, manifests, checkpoints, presets)")]
```

## The module layout

| Layer | Path | Responsibility |
| --- | --- | --- |
| Marketing | `src/app/page.tsx`, `src/app/download/page.tsx`, `src/components/site/site-shell.tsx` | The landing page and the download hub, sharing a responsive chrome (sticky header, mobile menu, a light/dark toggle persisted into the app settings, the three-column footer, scroll-to-top). The download hub resolves the latest published release at build time with a per-arch artifact table. |
| The IDE shell | `src/app/ide/page.tsx` | The window chrome: the Radix menubar, the resizable sources sidebar, the Scan/Results tabs, the bottom output panel, the status footer, the command palette, the settings dialog, the aux modals and the disposition wizards. The shell owns no domain logic. |
| The store | `src/components/dupexam/ide-types.tsx`, `ide-state.tsx`, `ide-actions.ts`, `ide-scan.ts`, `ide-mutations.ts` | The single React context store: the state shape, the action map (selection, strategies, settings, toasts), the scan orchestrator (the runner closures the actions delegate through) and the pure state transforms (the post-disposition prune, the filter-only re-run). |
| The workbench views | `results-view.tsx`, `scan-view.tsx`, `dialogs.tsx`, `panels.tsx`, `menu-bar.tsx`, `settings-dialog.tsx`, `command-palette.tsx`, `guided-tour.tsx`, `app-wizard.tsx`, `workspace-welcome.tsx`, `status-footer.tsx`, `dialog-host.tsx` | The surfaces: the virtualized results table, the group cards, the thumbnail gallery, the biggest-wins list and the beginner overview, the scan sidebar, the auxiliary modals (strategies with the per-strategy `?` help, recovery, operations, log, wasted-by-folder), the disposition wizards, the settings rail and the onboarding pair. |
| The engine | `src/lib/dupexam/` | The pure domain layer: the five-stage pipeline, the worker pool, the scanner and its filter compiler, the selector (the 21 strategies and the selection set operations), the executor (move/trash/delete/export) and the recovery engine (`recovery.ts`, re-exported through the executor), the results filter/export module, the storage (IndexedDB), the themes, the settings schema, the ZIP writer, the digests, the logger and the provider compatibility layer. |
| The platform | `electron-main.js`, `preload.js`, `scripts/*.mjs`, `scripts/*.py` | The Electron main process (port resolution, the origin-checked OS-trash bridge, the navigation guards), the contextBridge preload (the `webUtils.getPathForFile` resolver + the trash call), the dev/server/desktop launchers, the standalone-tree copier, the delivery-archive builder and the deterministic test-corpus generator. |

## The scan pipeline

One shared worker pool and one File-resolution cache serve every stage. Each stage narrows the next one's work; the enumerated tree persists to IndexedDB as a resumable checkpoint before the hashing begins.

```mermaid
flowchart TD
  Enumerate["1 · Enumerate — the granted trees walk with size/extension/include/exclude/hidden filters; a checkpoint persists"]
  Quick["2 · Quick hash — a size-salted head+middle+tail 64 KB checksum (SHA-256 or xxHash64) buckets the candidates, largest first"]
  Fast["3 · Fast tier (optional) — the full-file xxHash64 filters quick-colliding candidates before the expensive pass"]
  Full["4 · Full SHA-256 — only colliding candidates hash fully; native subtle under the cap, WASM-streamed above it"]
  Group["5 · Group — identical digests form exact groups; optional byte verification splices mismatches into their own waves"]
  Similar["6 · Similar (optional) — ungrouped files score 0-100 (name/size/time/extension + the perceptual dHash for images) and cluster transitively"]
  Enumerate --> Quick --> Fast --> Full --> Group --> Similar
```

Key invariants the engine guarantees:

- **A false pair never reports.** An exact group requires an identical full SHA-256 (and, with verification on, byte equality through re-anchoring waves that survive an odd-one-out anchor).
- **The digests are earned.** The cross-root digest memo serves the quick sample only — the confirming fast/full digests always read the file's own bytes.
- **A lane failure never hangs a scan.** The liveness watchdog (a job is abandoned only after 2 minutes of zero progress; slow-but-alive lanes never die), lane replacement on crash with one-shot job requeueing, and resolve-as-failure drains.
- **A cancelled scan settles.** The bounded runner stops launching lanes, the in-flight lanes drain, and the phase promise resolves.

## The state model

The store is one React context over a single immutable state object; every mutation flows through the writer. The action map re-binds each render but reads the live state through refs — no action ever closes over a stale snapshot.

```mermaid
flowchart LR
  Actions["The action map (ide-actions)"] -->|write| State["The state (files, groups, selected, keepers, pinned, expanded, filter, settings, scan, toasts…)"]
  State -->|read| Views["The views (results table + cards, scan sidebar, dialogs, footer)"]
  Runner["The scan runner (ide-scan)"] -->|progress + records| State
  Mutations["The pure transforms (ide-mutations)"] -->|prune / re-run| State
  State -->|persist| Persist[("localStorage: settings, layout, presets; IndexedDB: operations, manifests, checkpoints")]
```

The selection model carries three coordinated sets: `selected` (the disposition targets), `keepers` (the star marks — never selectable) and `pinned` (comparison pins). The undo stack stores `{Selected, Keepers}` pairs, so the bulk operations — including Clear, which empties both — restore both.

## The disposition path

```mermaid
flowchart TD
  Select["The selection (the toolbar chips name it)"]
  Wizard["The disposition wizard (dry-run toggle, structure mode, conflict policy, the typed DELETE gate)"]
  Move["Move — copy+remove with a checksum-verified write; the OP-…recovery manifest lands BEFORE the first file moves (plus an IndexedDB copy)"]
  Trash["Trash — the OS trash through the desktop bridge, else the .dupexam-trash folder inside a granted root"]
  Delete["Delete — permanent removeEntry after the typed confirmation"]
  Audit["The audit trail — every operation records to IndexedDB; the logs export TXT/CSV/JSON"]
  Restore["Restore — the manifest re-grants the roots and returns every entry to its exact original path (mtime-verified)"]
  Select --> Wizard
  Wizard --> Move --> Audit
  Wizard --> Trash --> Audit
  Wizard --> Delete --> Audit
  Move -.->|the manifest| Restore
```

## The verification surfaces

- **The unit suites** — 348 vitest tests across 34 files (`tests/`): the engine stages, the scanner filter grammar, the selector contracts, the executor's manifest checksum, the ZIP writer, the logger ring, the export escaping and the strategy registry shape.
- **The deterministic test corpus** — `python3 scripts/MakeTestCorpus.py` builds a 1,000-file folder (800 unique + 200 byte-identical copies across 130 groups, sizes from ~171 B to ~1.9 MB) with a ground-truth manifest; a scan of the granted `SampleLibrary` folder (Min size 0 B) must surface every planted group.
- **The delivery gates** — `bun run check` (lint + typecheck + the unit suites) and `bun run build` (the standalone production build the desktop shell boots).

## The deployment surfaces

| Surface | Path | Notes |
| --- | --- | --- |
| The web app | `next build` → the standalone server | The loopback-only production server (`scripts/server.mjs`). |
| GitHub Pages | `.github/workflows/pages.yml` | The static export under the `/DupeXam` base path (the landing page, the download hub, the IDE). |
| The desktop builds | `.github/workflows/release-desktop.yml` | The electron-builder matrix (NSIS + portable for Windows, per-arch dmg for macOS, AppImage + deb for Linux) with SHA-256 checksum files on every artifact. |
| ReadTheDocs | `.readthedocs.yaml` + `docs/` | The Sphinx documentation site (this document lives there). |
