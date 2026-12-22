# DupeXam

```{admonition} TL;DR
:class: tip
DupeXam is a local-first duplicate file workbench restyled as an IDE: scan folders with the File System Access API, verify duplicates with a staged SHA-256 pipeline, score fuzzy near-matches, pick keepers with selection strategies, move, trash, or delete the copies with full audit logging and a checksum-validated `.recovery` manifest — and reorganize a chaotic folder with the Smart Organizer's eighteen deterministic organizing techniques — all in a Next.js application that never leaves your machine.
```

```{raw} html
<p style="display: flex; flex-wrap: wrap; gap: 0.35rem; margin: 0.75rem 0 1.25rem;">
  <a href="https://hossambalaha.github.io/DupeXam/"><img alt="Live site" src="https://img.shields.io/badge/live_site-hossambalaha.github.io%2FDupeXam-0f6cbd?logo=github"></a>
  <a href="https://github.com/HossamBalaha/DupeXam"><img alt="GitHub repo" src="https://img.shields.io/badge/GitHub-HossamBalaha%2FDupeXam-181717?logo=github"></a>
  <a href="https://github.com/HossamBalaha/DupeXam/blob/main/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-blue.svg?logo=opensourceinitiative"></a>
  <a href="https://nextjs.org/"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-black?logo=next.js"></a>
  <a href="https://react.dev/"><img alt="React 19" src="https://img.shields.io/badge/React-19-61dafb?logo=react"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript 5 strict" src="https://img.shields.io/badge/TypeScript-5_strict-3178c6?logo=typescript"></a>
  <a href="https://bun.sh/"><img alt="Bun 1.3" src="https://img.shields.io/badge/Bun-1.3-f9f1e5?logo=bun"></a>
  <a href="https://vitest.dev/"><img alt="Vitest 3" src="https://img.shields.io/badge/Vitest-3-6e9f18?logo=vitest"></a>
  <a href="https://dupexam.readthedocs.io/"><img alt="Docs on ReadTheDocs" src="https://img.shields.io/badge/docs-ReadTheDocs-8ca1af?logo=readthedocs"></a>
  <a href="https://github.com/HossamBalaha/DupeXam/blob/main/CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-brightgreen?logo=github"></a>
  <a href="https://www.buymeacoffee.com/hossammbalaha"><img alt="Buy Me A Coffee" src="https://img.shields.io/badge/Buy_Me_A_Coffee-say_thanks-FFDD00?logo=buy-me-a-coffee&logoColor=black"></a>
</p>
```

**Version:** {{ dupeXamVersion }} · **License:** MIT · **Live app:** [hossambalaha.github.io/DupeXam](https://hossambalaha.github.io/DupeXam/) · **Source:** [github.com/HossamBalaha/DupeXam](https://github.com/HossamBalaha/DupeXam) · **Docs:** [dupexam.readthedocs.io](https://dupexam.readthedocs.io/)

DupeXam {{ dupeXamVersion }} is a Next.js 16 application (App Router, Turbopack) with React 19, TypeScript in strict mode, Tailwind CSS v4, and Radix UI primitives, run with bun. The engine is implemented in TypeScript under `src/lib/dupexam/`, and the interface is a desktop-style IDE: an eight-menu menubar (File, Edit, Selection, View, Tools, Organize, Window, Help) with a right quick-actions strip, a resizable sources sidebar over a tabbed workspace, a resizable bottom output panel, a clickable status footer, a command palette, a vertical-rail ten-tab settings dialog, the merged Strategies/Recovery/Operations/Log/Wasted-by-folder modals, and a first-run onboarding pair — an app wizard that finishes into a spotlight guided tour — backed by a themed modal host for every prompt, confirm, and alert. Scans read real folders only, and the same workbench ships as desktop builds for Windows, macOS and Linux.

## Feature highlights

- **The staged pipeline** — exact size grouping; a size-salted quick checksum sampling the head, middle and tail 64 KB bands (SHA-256 default or xxHash64 via WASM); the optional fast intermediate tier (full-file xxHash64); the confirming full SHA-256; duplicate grouping; and optional byte-by-byte verification. One shared worker pool and one resolution cache span every stage, every job reports liveness (a Start ping when it begins and a Progress ping per 8 MB chunk — a job is abandoned only after two minutes of zero progress, so slow-but-alive lanes never die), a file granted under two roots hashes once, and interrupted scans resume from the IndexedDB checkpoint.
- **21 keeper strategies** in seven category submenus (by time, scan order, location, size, name, nesting, folder-aware) with keeper-safe selection set operations; **21 themes**; **3 dispositions** (move — recoverable; trash; delete — both plainly labeled not recoverable) with dry-run mode, source-digest verification, progress and cancel; **8 export formats** (CSV, JSON, HTML, Markdown, SQL, TSV, XML, log) each embedding the version and the criteria.
- **Similar matching that groups variants** — transitive clustering, a perceptual dHash for images, content-derived signals above name identity, a configurable time horizon, and the "why did these match?" score decomposition.
- **The Smart Organizer** — a chaotic folder becomes a structured one through eighteen deterministic techniques (extension and magic-byte routing; creation/modification/EXIF date hierarchies; exact Jaccard, MinHash-LSH with 16-band locality-sensitive hashing, 64-bit SimHash, Shannon entropy bands, 4×4×4 image color histograms, Markov stationary profiles; regex capture groups; the visual rule builder), every analysis running in the same 1-32 lane worker pool, every move guarded by the checksum-validated `.recovery` manifest + the IndexedDB backup that land before the first byte moves, and a one-click idempotent undo. No AI, no network — fixed mathematics over the file's own bytes. See {doc}`The Smart Organizer <guide/organizer>`.
- **A recovery engine** with checksum-validated `OP-….recovery` manifests (persisted beside the destination copy), verify-only loading, a per-entry restore report, and mtime verification.
- **An accessibility suite** with 11 switches, including color-vision-deficiency simulation via SVG `feColorMatrix` filters.
- **Real scans only** — every record comes from a granted root (the picker, the whole-workspace drag-and-drop, or the directory input); there is no synthetic data path. The public site carries the landing page, the download hub and the live workbench at `/ide/`.
- **Onboarding and help** — a first-run app wizard (the real-scan contract, criteria, theme, safety reminders) that finishes into an eight-step spotlight guided tour (also reachable at `/ide/?tour=1`); a workspace welcome card with every scan entry point; a themed modal host replacing the browser's native prompt/confirm/alert; the palette's Help group; and the Help menu's links to the documentation, the GitHub repository, the releases page, and the author's site.

## The workbench at a glance

```{mermaid}
flowchart TB
  subgraph IDE[The IDE shell]
    M[Menubar — File / Edit / Selection / View / Tools / Organize / Window / Help] --> W
    W[Tabbed workspace — Scan / Results] --> P[Status footer — every chip clickable]
    S[Sources sidebar — roots, criteria, presets] --> W
    B[Output panel — log / operations] --> W
  end
  subgraph Core[The engine — src/lib/dupexam]
    E1[scanner.ts — enumeration + filters] --> E2[pipeline.ts — the staged hashing]
    E2 --> E3[selector.ts — the 21 strategies]
    E3 --> E4[executor.ts — dispositions]
    E4 --> R[recovery.ts — the restore engine]
    E5[results.ts — filtering + 8 exporters] --> E4
  end
  IDE --> Core
  style IDE fill:#0f7b6c,color:#fff
  style Core fill:#059669,color:#fff
```

| The quick facts | |
| --- | --- |
| Runs entirely in the browser | The File System Access API (Chromium) or the directory input (Firefox / Safari 17+) — no server, no uploads. |
| The engine pipeline | Size grouping → quick checksums → (fast tier) → full SHA-256 → grouping → (byte verification) → (similar matching). |
| Safety | Dry runs everywhere, source verification before every removal (trash/delete skip changed files; move re-verifies and moves the current bytes with a fresh size + SHA-256), checksummed `.recovery` manifests, a typed-DELETE gate, IndexedDB audit history. |
| Power features | Undo toasts on every bulk selection, the pausable progress card with ETA, recent-strategy and recent-command memory, fuzzy palette matching, keyboard row navigation in the table, live theme preview. |

## Quick start

Requires bun 1.3+. Scans work in every modern desktop browser: Chromium grants folders through the File System Access API or a drag-and-drop; Firefox and Safari 17+ grant them through the directory input or a dropped file list (write dispositions export copies + manifests there). The desktop build (`bun run desktop`, `bun run desktop:native`, `bun run desktop:build`) wraps the same app in an Electron window for Windows, macOS and Linux.

```bash
bun install
bun run build
bun run start   # http://localhost:3458
```

See [Getting started](getting-started.md) for the full walkthrough and [Desktop app](guide/desktop.md) for the desktop builds.

```{mermaid}
flowchart LR
  I[Install — bun install] --> B[Build — bun run build] --> S[Start — bun run start<br/>http://localhost:3458] --> G[Grant a folder root] --> C[Review the criteria] --> R[Run the scan] --> V[The five-stage pipeline<br/>verify bytes, never names] --> P[Pick a strategy · preview · act<br/>with a recovery manifest]
  style R fill:#059669,color:#fff
```


## Quick facts

| Area | Count |
| --- | --- |
| Selection strategies | 21 |
| Themes | 21 |
| Pipeline stages | 5 named (size grouping, quick checksums, full hashes, grouping, byte verification — with the optional fast intermediate tier between quick and full) |
| Quick-hash algorithms | 8 registered (xxHash64, xxHash32, xxHash3, CRC-32, MD5, SHA-1, SHA-256, BLAKE3 — compared in the performance guide) |
| Desktop IPC bridges | 22 channels (the OS trash, the reveal, the open-file, the desktop config read + write, the native picker, the verified move, the delete, the text write, the empty-dir cleanup, the path probe — the exit prompt rides executeJavaScript, not IPC) |
| Exporters | 8 formats (CSV, JSON, HTML, Markdown, SQL, TSV, XML, log) |
| Dispositions | 3 (move — recoverable; trash; delete — both not recoverable) |
| Menubar menus | 8 (File, Edit, Selection, View, Tools, Organize, Window, Help) |
| Results view modes | 5 (the table, the group cards, the thumbnail gallery, the biggest-wins list, the overview dashboard) |
| Accessibility switches | 11 |
| Settings tabs | 10 (Appearance, Accessibility, Interface, Behavior, Performance, Scan, Notifications, Organization, Data, Desktop) |
| Unit tests | 383 across 39 suites (the worker-registration and native-retry contracts joined the set) (FIPS 180-4 SHA-256 vectors, CRC32, FNV-1a, the ZIP writer, the scanner, the engine, the release features, utils, the selection operations, the export escaping, the settings contracts, the picker contracts, the regression sets, the folder-grant machinery, the live-scan contracts and the streaming quick-hash scheduler) |

## The documentation map

| Section | What it covers |
| --- | --- |
| [Getting started](getting-started.md) | Prerequisites, install, the first scan, where data lives. |
| [Features overview](features-overview.md) | The counted inventory of everything the app ships. |
| User guide | Onboarding, scanning, results, strategies, dispositions, recovery, the desktop app, themes, performance, keyboard. |
| Reference | Project layout, menus, settings, shortcuts. |
| Developer guide | Testing, the release workflow, and how to extend the app. |
| Project | Privacy, the safety model, the security policy, accessibility, the IP notice. |

```{toctree}
:maxdepth: 2

getting-started
features-overview
```

```{toctree}
:caption: User Guide
:maxdepth: 2

guide/onboarding
guide/scanning
guide/results
guide/strategies
guide/dispositions
guide/recovery
guide/organizer
guide/desktop
guide/themes
guide/performance
guide/keyboard
```

```{toctree}
:caption: Reference
:maxdepth: 1

reference/project-layout
reference/menus-reference
reference/file-inventory
settings
shortcuts
```

```{toctree}
:caption: Developer Guide
:maxdepth: 1

ARCHITECTURE-DOCUMENT
developer/testing
developer/release-workflow
developer/extending
```

```{toctree}
:caption: Project
:maxdepth: 1

privacy
cookies
terms
safety
security
accessibility
ip-notice
release-notes
```
