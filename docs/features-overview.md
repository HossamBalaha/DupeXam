# Features overview

```{admonition} TL;DR
:class: tip
The counted inventory of every feature DupeXam 0.3.0 ships, by area. The quick-facts table gives the numbers — 21 selection strategies, 21 themes, 5 pipeline stages, 11 accessibility switches, 3 dispositions, 8 export formats, 17 organizer techniques, 8 menubar menus, 4 font families, 3 density modes, and 351 unit tests across 35 suites — and the by-area sections then walk the engine, IDE chrome, onboarding, modal host, platform, and repository one by one. The page closes with the 16-row power-conveniences table (undo toasts, live theme preview, scan ETA, checkpoint resume, results view modes, and the rest) naming where each lives.
```

{guilabel} The counted inventory — every feature the application ships, by area.

## The capability map

```mermaid
flowchart TB
    SCAN[Scan<br/>roots + criteria + presets] --> PIPE[The 5-stage pipeline<br/>size, quick, fast, full, verify]
    PIPE --> GROUPS[Groups<br/>exact + similar]
    GROUPS --> VIEWS[5 view modes<br/>table / cards / gallery / wins / overview]
    VIEWS --> SEL[21 keeper strategies<br/>tick / cross model]
    SEL --> DISP[3 dispositions<br/>move / trash / delete]
    DISP --> AUDIT[Audit<br/>log + operations + manifests]
    AUDIT -.->|restore| DISP
    style PIPE fill:#0f7b6c,color:#fff
    style DISP fill:#059669,color:#fff
```

## Quick facts

| Area | Count |
| --- | --- |
| Selection strategies | 21 |
| Themes | 21 |
| Pipeline stages | 5 named (size grouping, quick checksums, full hashes, grouping, byte verification — with the optional fast intermediate tier between quick and full) |
| Accessibility switches | 11 |
| Dispositions | 3 (move — recoverable; trash; delete — both labeled not recoverable) |
| Exporters | 8 formats (CSV, JSON, HTML, Markdown, SQL, TSV, XML, log) |
| Menubar menus | 8 (File, Edit, Selection, View, Tools, Organize, Window, Help) |
| Fonts | 4 families (self-hosted JetBrains Mono included) |
| Density modes | 3 |
| Unit tests | 351 across 35 suites (FIPS 180-4 SHA-256 vectors incl. the million-'a' stream, CRC32 cbf43926, FNV-1a e40c292c, the ZIP writer, the scanner, the engine, the release features, the regression and hardening gates, the streaming quick-hash scheduler, utils) |

## By area

- **Engine** — the TypeScript engine under `src/lib/dupexam/`: the unified root walk with batched yielding and the criteria compiler (exclude + includes) (`scanner.ts`), the staged pipeline — size grouping, the head/middle/tail-sampled quick checksum (SHA-256 or xxHash64), the optional fast intermediate tier, the confirming full SHA-256, grouping, byte verification — with the shared worker pool, the liveness watchdog (Start/Progress pings; a job is abandoned only after two minutes of zero progress), the least-loaded lane dispatch, the IO/CPU read-ahead loop (the next chunk reads while the current one hashes; the quick windows and the verify pairs read in parallel), the session-singleton GPU accelerator lane (one probe per session against a single 12-second OVERALL budget covering requestAdapter + requestDevice + the pipeline compile, a cached-handshake re-adoption per scan, and the explicit device destroy on every teardown), the cross-root digest memo and the transitive, content-weighted SimilarAnalyzer (`pipeline.ts`, `worker-core.ts`, `hash-worker.ts`, `hash-worker.worker.ts`, `gpu-worker.worker.ts`), the 21-strategy selector (`selector.ts`), move/trash/delete with dry run, source-digest verification, the OS-trash bridge and the RecoveryEngine with checksum-validated `OP-….recovery` manifests, verify-only loading and the per-entry restore report (`recovery.ts`, re-exported from `executor.ts`), the IndexedDB Operations/Handles/Sessions/Manifests stores (`storage.ts`), the ring-buffer logger with TXT/CSV/JSON export (`logger.ts`), the perceptual dHash (`utils.ts`), filters/size buckets/regex queries/the 8 exporters with the version + criteria headers (`results.ts`), pure SHA-256/CRC32/FNV-1a (`crypto.ts`), and the central string table (`strings.ts`).
- **The Smart Organizer** — the deterministic file organizer and content-clustering module (`organizer.ts`, `content-cluster.ts`, `organizer-pool.ts`, `organizer.worker.ts`, `organizer-dialog.tsx`, `rule-builder.tsx`): eighteen techniques across four families (extension and 58-signature magic-byte routing (19 more ZIP child labels refine archives); creation/modification/EXIF-media date hierarchies — the desktop build reads true filesystem birth times through a native bridge; exact Jaccard, metadata identity, Shannon entropy bands, 64-bit SimHash with Hamming gating, 4×4×4 image color histograms with Bhattacharyya distance, MinHash-LSH with 16-band locality-sensitive hashing, Markov stationary profiles with Hellinger distance; regex capture groups; the visual rule builder with ordered rules and a catch-all), the fingerprint pass over the same auto-governed 1-32 lane worker pool (one 2-64 KB head sample per file feeding every analysis), the WORKSPACE-TAB architecture (the closable Smart Organizer tab with the live per-technique detail panel — how it works, what it detects, the output — and the closable cluster-preview tab that renders every cluster results-style before anything moves, both backed by one shared run store), the dry-run contract, the guarded execution (the checksum-validated `ORG-….recovery` manifest + the IndexedDB backup landing BEFORE the first byte moves, verified moves, per-run progress and cancel), the recovery-dialog undo that skips already-restored manifests (the durable `RestoredAt` stamp — no recovery executes twice), the seventh Settings tab (Organization), and the audit records — no AI, no network, fixed mathematics.
- **IDE chrome** — the menubar with its eight iconified menus (File, Edit, Selection, View, Tools, Organize, Window, Help — every label through the i18n seam) and the right quick-actions strip, the resizable sources sidebar (roots with per-root refresh, criteria including the Includes and Time horizon fields, the checkpoint offer, run controls — persisted width), the tabbed workspace (Scan / Results — persisted tab) with the whole-surface drop zone, the resizable bottom output panel with Log and Operations tabs (persisted height and open state), the clickable status footer, the workspace welcome card shown before the first scan, the merged Strategies / Recovery / Operations / Log / Wasted-by-folder modals, the `Ctrl+K` command palette with its groups, the vertical-rail settings dialog with search and export/import/reset, the disposition wizards with dry run and progress, the app-owned `Ctrl+A` / `Shift+Arrow` selection chords, the workspace right-click menu, toasts, and the keyboard shortcuts dialog.
- **Onboarding and help** — the eight-step spotlight guided tour (a dimming cutout ring that tracks each `data-tutorial` target, a numbered step badge, positioned cards, step dots, and a persisted resume memory) that starts by itself exactly once on the very first launch, reachable afterwards through the `/ide/?tour=1` deep link and `dupexam://tour` in the desktop build; the five-step app wizard (mode, criteria, theme, the finish choice and safety reminders) as a button-only setup behind the welcome card's first-run highlight; the welcome card's entry-point grid and hints; and the Help menu's external links to the documentation, the GitHub repository, the releases page, and the author's site.
- **Modal host** — themed Prompt / Confirm / Alert dialogs (`useModals()`) replacing the browser's native `window.prompt` / `window.confirm` / `window.alert`, with pattern validation on prompts and destructive styling on confirms; used by Edit ▸ Select by pattern and Settings ▸ Data ▸ Reset.
- **Platform** — 21 themes serialized to CSS variables across the app and shadcn token families plus the custom-theme creator, four font families with the self-hosted woff2, text scaling and density, the 11-switch accessibility suite with SVG `feColorMatrix` CVD filters, the full keyboard map, the PWA shell with the offline fallback, per-response security headers, layout geometry persisted in `localStorage` (the sidebar's widened 450 px default with a one-time migration for returning installs), and the support surfaces — Help ▸ Support The Project ☕ with its in-app coffee-QR dialog, the palette entry, the site footer's clickable QR with its enlarged viewer modal, and the README QR.
- **Repository** — bun-based CI / Pages / Release / Release-desktop / CodeQL workflows, the PR template listing the bun gate commands, community files, the vitest suites, the `check` gate (lint, clean typecheck, passing tests), the desktop shell (`electron-main.js` + `preload.js`) with its launcher and installer targets, and this Sphinx documentation set.

## The power conveniences

| Feature | Where | What it does |
| --- | --- | --- |
| [Undo toasts](guide/results.md) | Select-all, Invert, Clear, strategy application | A one-click Undo chip rides the toast — the prior selection is one click away. |
| [Pause-on-hover toasts](settings.md) | The notification stack | Hovering a card stops its countdown; a Clear-all chip appears when more than one is up. |
| [Fuzzy command palette](guide/keyboard.md) | `Ctrl+K` | Subsequence scoring (earlier + consecutive matches rank higher) and the recently-run commands float first on an empty query. |
| [Recent strategies](guide/strategies.md) | The Selection menu | The five most-applied strategies sit above the category submenus. |
| [Strategy synchronization](guide/strategies.md) | The toolbar picker, the menu, the settings | Applying a strategy anywhere updates the Select-all technique everywhere; the picker applies on selection and groups the registry under category headers. |
| [Live theme preview](guide/themes.md) | The theme dropdown, the View menu | Hovering a theme entry previews it; leaving without a click restores. |
| [Keyboard row navigation](guide/keyboard.md) | The results table | The focused row carries a ring: arrows walk, `Space` toggles, `Enter` opens the detail card. |
| [Scan ETA + controls](guide/scanning.md) | The progress card | The estimated time left, the running-for readout, and in-card Pause / Resume / Cancel. |
| [Stage profiling](guide/scanning.md) | The Log view | Every completed stage logs its item count, duration and throughput; quick level chips narrow the view without a settings trip. |
| [Export format memory](guide/results.md) | The toolbar exporter | The last-used format preselects on the next session. |
| [Live selection stats](guide/results.md) | The toolbar | The picked count and byte total sit beside the disposition buttons. |
| [Score-floor readout](guide/results.md) | The toolbar slider | The chip names how many similar groups the current floor hides. |
| [Root priority reorder](guide/scanning.md) | A root's right-click menu | Raise / lower the root's grant order (the priority-folder strategy reads it) and exclude a whole root from the next scan. |
| [Checkpoint resume card](guide/scanning.md) | The Sources sidebar | The Load-the-checkpoint offer — shown only while the checkpoint's roots are still reachable (granted or restorable from the saved session snapshot); an unreachable checkpoint is discarded at boot. |
| [Results view modes](guide/results.md) | The ribbon, View ▸ Results view, the command palette | Five modes over one filter pipeline — the virtualized table (grouped member rows indent under their head like a tree), the group cards (pinned members float their card to the top), the lazy thumbnail gallery (image thumbnails, video first frames, typed file glyphs), the biggest-wins list and the beginner overview — persisted across sessions. |
| [Strategy help](guide/strategies.md) | Every strategy card | The `?` affordance opens a mechanism modal — the plain-language rule plus a live worked example computed by the same `KeepersFor` the app runs. |
