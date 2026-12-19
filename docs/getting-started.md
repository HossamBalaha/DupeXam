# Getting started

```{admonition} TL;DR
:class: tip
Prerequisites, install, the first scan, and where your data lives, in that order. The prerequisites table names three requirements (bun 1.3+, a Chromium desktop browser for the File System Access API, or Firefox/Safari 17+ with degraded write dispositions), install is three commands to a production server on localhost:3458, and the full commit gate is bun run check. The first run chains the five-step app wizard into the eight-step guided tour, the six-step walkthrough carries a complete session (grant roots, set criteria, scan, apply a strategy, export in any of the eight formats), and the data table maps every byte to localStorage or IndexedDB — nothing leaves the browser.
```

{guilabel} Prerequisites, install, the first scan, and where your data lives.

## Prerequisites

| Requirement | Why | Notes |
| --- | --- | --- |
| **bun 1.3+** | The package manager and script runner (`packageManager: bun@1.3.14`). | Node 20.9+ also runs the dev and server scripts. |
| **A Chromium desktop browser** (Chrome, Edge, Opera) | Grants folders through the File System Access API — scanning and the write dispositions run natively. | The status footer's availability chip confirms the provider. |
| **Firefox or Safari 17+** (as an alternative) | Grants folders through the directory input — scanning, hashing, verification and similar matching all work. | The write dispositions degrade to the bundled-ZIP export; Delete is refused with the reason. |

## Install, build, start

```bash
bun install
bun run build
bun run start
```

The production server (`scripts/server.mjs`) listens on http://localhost:3458. For development:

```bash
bun run dev    # scripts/dev.mjs — the Turbopack dev server
```

The full gate before committing is `bun run check` — lint, typecheck, and the unit tests in one command. `bun run test` runs the vitest suites alone; `bun run zip` builds the distributable archive.

## Your first run and first scan

```mermaid
flowchart TB
    B[First load ever] --> T[The guided tour starts<br/>by itself — 8 spotlighted steps]
    T --> L[The first workspace tab<br/>the Scan settings]
    L --> W{Want the five-step setup?}
    W -- the highlighted wizard button --> WZ[The app wizard<br/>5 steps]
    WZ --> G[Grant a folder root]
    W -- skip it --> G
    G --> C[Set the criteria<br/>sizes, extensions, exclude]
    C --> R[Press Scan]
    R --> P[The results<br/>5 view modes]
    style T fill:#0f7b6c,color:#fff
    style L fill:#0f7b6c,color:#fff
    style P fill:#059669,color:#fff
```

A **very first run** always lands on the first workspace tab (the Scan settings surface) — a tab remembered from an older session never hijacks the onboarding landing. From the second run on, the workspace restores the tab you last used (`dupexam.layout.tab`).

1. Open the app; on the very first load the **guided tour** starts by itself — once, exactly once: eight spotlighted steps (the menubar, the sources sidebar, the scan criteria, the run controls, the workspace, the output panel, the status footer, and the shortcuts wrap-up) with a dimming cutout that tracks each target, a numbered badge on the ring, step dots, and a resume memory (a re-open offers to continue where you left off). The **app wizard** never opens by itself — it is the deeper five-step setup (welcome, the real-scan contract with the provider-aware grant explainer, default criteria, a starting theme, and the finish step with the safety reminders) that runs from a button: the welcome card's highlighted **Run the app wizard · start here** button on a first run, File ▸ Run the app wizard…, Help ▸ Getting started, the ⌘Tour quick action's sibling, and the palette's Help group. The tour re-opens from Help ▸ Show the guided tour, the Tools menu, the welcome card, and the `/ide/?tour=1` link.
2. After onboarding the IDE shell shows the menubar on top, the sources sidebar on the left (roots, criteria, run controls — resizable with a persisted width), the workspace in the middle (the Scan and Results tabs; Strategies, Recovery, Operations and Log live as modals under Tools), and the status footer along the bottom. With no scan loaded, the Results tab shows the workspace welcome card — the real-folder entry point, the tour and wizard buttons, and a hints grid. The bottom panel (Log / Operations tabs) can be collapsed and resized by dragging its gutter; the height persists across sessions.
3. On the **Scan** view, add one or more root folders (**+ Add**, or drop folders anywhere over the workspace — the whole surface is a drop zone). The order roots are added matters: the grant order is the root priority that *Keep priority folder* (first granted root wins; reorder via right-click ▸ Raise/Lower priority) and *Keep densest root* read, so add your canonical library first and the incoming copies last. Each root carries a per-root refresh button, and the Folder roots header refreshes all of them without re-granting.
4. Review the criteria (minimum/maximum size, extensions, exclude and include patterns, skip hidden, skip zero-byte, fuzzy similar matching with the score floor and the time horizon, byte verification) and press **Scan** (the menubar strip, the File menu, or `Ctrl+Enter`). The pipeline runs entirely on this machine — and when only filter fields changed since the last scan, the "Re-run changed filters" button re-applies them without re-reading a byte. Progress appears per stage in the scan card — the animated stage tracker, the live statistics grid (seven panels: enumerated files with the pre-hashed-in-walk count, the hash pipeline's done-of-total sets and read bytes, the duplicates found so far, the CPU &amp; lanes panel with the worker lanes and the items in flight, the GPU accelerator panel with the jobs served and the share of quick checksums, the time panel with the whole-scan and per-stage estimates, and the digest-cache panel — plus the performance-graphs row of five one-minute sparklines — item rate, read rate, lane allocation, GPU dispatches and cache-served digests), every section hideable through its chip — and in the status footer's phase, files, rate, and workers chips; cancelling asks a confirmation first; after an interrupted scan, the sidebar offers to load the persisted checkpoint instead of re-walking — while its roots stay reachable (granted or restorable from the saved session snapshot).
5. When the scan finishes the **Results** tab shows one row per duplicate group, expandable to its members. Apply a strategy from the **Selection** menu, the Strategies dialog (Tools ▸ Strategies…), or the palette: one keeper per group carries the tick mark, the rest are selected and carry the cross mark (the export mark column writes `keeper` / `selected`). The footer's files / groups / reclaimable chips update live as you work. Edit ▸ Select by pattern… (`Ctrl+Shift+F`) selects by a typed substring or glob through a themed prompt dialog.
6. Export from the File menu or the Results view in any of the eight formats — CSV, JSON, HTML, Markdown, SQL, TSV, XML, or log, each carrying the version and the criteria as comment lines — then move, trash, or delete the selection through the Move/Trash/Delete buttons on the Results toolbar (Tools ▸ Recovery… reaches the restore flow; every wizard opens with a dry-run toggle).

## Where data lives

| Data | Where |
| --- | --- |
| Settings, theme, accessibility profile | `localStorage` (`dupexam.settings.v1`), written instantly and exportable as JSON |
| Layout geometry (bottom panel height) | `localStorage` (`dupexam.layout.bottom.height`) |
| Session snapshots and operation history | IndexedDB (`DupeXam` → `Sessions`, `Operations`) |
| Remembered output folder | IndexedDB (`DupeXam` → `Handles`) |

Nothing leaves the browser: no network calls, no server-side storage, no accounts. Clearing the site data in the browser removes all of it.

## Next steps

- [Onboarding](guide/onboarding.md) — the app wizard, the guided tour, and the welcome card in depth.
- [Scanning](guide/scanning.md) — roots, criteria, presets, and the five-stage pipeline.
- [Results](guide/results.md) — the table and card views, filters, exports.
- [Strategies](guide/strategies.md) — the 21-strategy registry.
- [Dispositions](guide/dispositions.md) — move, trash, and delete in depth.
- [Recovery](guide/recovery.md) — the .recovery manifest and the restore flow.
- [Themes](guide/themes.md) — the theme registry, modes, and the custom creator.
- [Performance](guide/performance.md) — virtualization, the worker pool, and the throughput settings.
- [Desktop app](guide/desktop.md) — the Electron shell and the installers.
- [Settings](settings.md) — the ten tabs and every key with its default.
- [Keyboard](guide/keyboard.md) — the full shortcut map.
