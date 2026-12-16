# Feature matrix — DupeXam 0.1.0

Every feature in the application, numbered and grouped by area, with the implementing file and its status. Implemented means the feature is present in the codebase; Verified means it was additionally exercised in the verification run.

## Engine

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 1 | File System Access API folder walk with batched yielding | src/lib/dupexam/scanner.ts | Implemented |
| 2 | Real-root scanning only — the demo generator does not exist | src/lib/dupexam/scanner.ts | Verified |
| 3 | Empty-scan guard — a warning toast instead of fabricated results | src/components/dupexam/ide-scan.ts | Implemented |
| 4 | Running byte total during enumeration (O(n) instead of per-file recompute) | src/lib/dupexam/scanner.ts | Implemented |
| 5 | Stage 1 — exact size grouping | src/lib/dupexam/pipeline.ts | Verified |
| 6 | Stage 2 — size-salted quick checksum sampling head + middle + tail 64 KB (files over three windows) | src/lib/dupexam/worker-core.ts, tests/features.test.ts | Verified |
| 7 | Configurable quick-hash algorithm — any of the eight registered quick hashes (xxHash64, xxHash32, xxHash3, CRC-32, MD5, SHA-1, SHA-256 default, BLAKE3; WASM via hash-wasm) with the in-app pros/cons subheader | src/lib/dupexam/worker-core.ts, src/lib/dupexam/hash-algos.ts, Settings ▸ Performance | Verified |
| 8 | Optional fast intermediate tier — full-file xxHash64 before the confirming SHA-256 | src/lib/dupexam/pipeline.ts, Settings ▸ Performance | Implemented |
| 9 | Stage 3 — full SHA-256 as the confirming digest (native crypto.subtle ≤ limit, WASM-streamed or plain 8 MB chunks beyond) | src/lib/dupexam/worker-core.ts | Verified |
| 10 | Stage 4 — duplicate grouping | src/lib/dupexam/pipeline.ts | Verified |
| 11 | Stage 5 — optional byte-by-byte verification | src/lib/dupexam/pipeline.ts | Implemented |
| 12 | Similar matching with transitive clustering — pairs merge through a union-find into multi-member variant groups | src/lib/dupexam/pipeline.ts, tests/features.test.ts | Verified |
| 13 | Content-weighted similar score — size + extension + perceptual signals outweigh name identity | src/lib/dupexam/pipeline.ts, tests/features.test.ts | Verified |
| 14 | Time-similarity horizon setting (default 180 days, the sidebar's Time horizon field) | src/lib/dupexam/pipeline.ts, src/components/dupexam/scan-view.tsx | Verified |
| 15 | Perceptual image hashing — dHash 8×8 over image files in the similar pass | src/lib/dupexam/utils.ts | Verified |
| 16 | The "why did these match?" tooltip decomposing a similar group's score | src/components/dupexam/results-view.tsx | Implemented |
| 17 | Per-root include patterns — the criteria "Includes" field (glob, root:pattern; never prunes directories) | src/lib/dupexam/scanner.ts, src/components/dupexam/scan-view.tsx | Verified |
| 18 | Diff-criteria re-run — "Re-run changed filters" over the hashed tree without re-reading a byte | src/components/dupexam/ide-scan.ts, src/components/dupexam/scan-view.tsx | Verified |
| 19 | Enumeration checkpoints — the tree persists to IndexedDB; the sidebar offers to load it after an interrupted scan | src/components/dupexam/ide-scan.ts, src/components/dupexam/scan-view.tsx | Implemented |
| 20 | The real module worker — new Worker(new URL(…), { type: "module" }), type-checked end to end | src/lib/dupexam/hash-worker.ts, hash-worker.worker.ts, worker-core.ts | Implemented |
| 21 | One shared worker pool + one File-resolution cache across all scan stages | src/lib/dupexam/pipeline.ts (StageContext) | Implemented |
| 22 | Per-job timeouts (45 s + 60 s/GB) — a stalled lane settles as a failure and is replaced | src/lib/dupexam/pipeline.ts | Implemented |
| 23 | Cross-root digest memo — the same file granted under two roots hashes once (name+size+mtime identity) | src/lib/dupexam/pipeline.ts (FileCache) | Implemented |
| 24 | Largest-first quick hashing — progress surfaces on heavy files sooner | src/lib/dupexam/pipeline.ts | Implemented |
| 25 | 21 keeper strategies | src/lib/dupexam/selector.ts | Verified |
| 26 | Selection set operations (all / invert / clear / copy-ish) — never selecting keeper-marked files | src/lib/dupexam/selector.ts, src/components/dupexam/ide-actions.ts | Implemented |
| 27 | Move disposition with preserve/flatten structure and conflict policy | src/lib/dupexam/executor.ts | Implemented |
| 28 | Trash disposition — OS trash through the desktop bridge; .dupexam-trash/<OpId>/ fallback in the browser | src/lib/dupexam/executor.ts, preload.js | Implemented |
| 29 | Permanent delete with typed-DELETE confirmation | src/lib/dupexam/executor.ts | Implemented |
| 30 | Dry-run mode in every disposition wizard (default from Settings ▸ Scan) | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 31 | List-the-files-first expansion before the typed DELETE gate | src/components/dupexam/dialogs.tsx | Implemented |
| 32 | Source-digest verification before removal — changed files skipped with a named reason | src/lib/dupexam/executor.ts | Implemented |
| 33 | Move/trash/delete progress bar with "Cancel the rest" (stops at the next file) | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 34 | RecoveryEngine with checksum-validated `OP-….recovery` manifests (the four-block checksum) | src/lib/dupexam/executor.ts | Implemented |
| 35 | The pre-move manifest persisted to IndexedDB (Manifests store) beside the destination copy | src/lib/dupexam/executor.ts, src/lib/dupexam/storage.ts | Implemented |
| 36 | Verify-only manifest loading — counts, required roots, the checksum verdict, no grant needed | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 37 | Per-entry restore report table with restored-mtime verification (drift reported, never hidden) | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 38 | The compressed copy-export ZIP — DEFLATE via CompressionStream + the sidecar .sha256 checksum file | src/lib/dupexam/zip.ts, executor.ts, Settings ▸ Scan | Implemented |
| 39 | Operation history (IndexedDB Operations store) with CSV export | src/lib/dupexam/storage.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 40 | Directory-handle memory (Handles store), session snapshots and the scan checkpoint (Sessions store) | src/lib/dupexam/storage.ts | Implemented |
| 41 | Ring-buffer logger with level floors and TXT/CSV/JSON export | src/lib/dupexam/logger.ts | Implemented |
| 42 | Results filters: path search, regex queries, extension, root, size buckets, explicit bounds, score | src/lib/dupexam/results.ts | Implemented |
| 43 | 8 export formats — CSV, JSON, HTML, Markdown, SQL, TSV, XML, log — each embedding the app version + the scan criteria | src/lib/dupexam/results.ts | Implemented |
| 44 | Pure SHA-256 class (FIPS 180-4 vectors, million-'a' stream) | src/lib/dupexam/crypto.ts | Verified |
| 45 | CRC32 (check value cbf43926) and FNV-1a (e40c292c) | src/lib/dupexam/crypto.ts | Verified |

## IDE chrome

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 46 | Single-page IDE shell over the split context store (ide-types / ide-scan / ide-mutations / ide-actions / ide-state) | src/app/ide/page.tsx, src/components/dupexam/ide-state.tsx + slices | Verified |
| 47 | Radix Menubar — seven iconified menus (File, Edit, Selection, View, Tools, Window, Help); File carries the scan lifecycle and the 8-format export submenu | src/components/dupexam/menu-bar.tsx | Verified |
| 48 | Edit menu (pattern select via modal prompt, copy-ish, the strategy-aware select-all, invert, clear, clear filter) | src/components/dupexam/menu-bar.tsx | Verified |
| 49 | Selection menu (keeper count + the 21 strategies in seven category submenus) | src/components/dupexam/menu-bar.tsx | Implemented |
| 50 | View menu (grouped/flat, panels, dark mode, 21 themes, settings) | src/components/dupexam/menu-bar.tsx | Implemented |
| 51 | Tools menu — the merged Strategies/Recovery/Operations/Log/Wasted-by-folder modals, palette, shortcuts, tour | src/components/dupexam/menu-bar.tsx | Verified |
| 52 | Help menu (wizard, tour, shortcuts, docs, GitHub, releases, author, about) | src/components/dupexam/menu-bar.tsx | Implemented |
| 53 | Right quick-actions strip — Scan button (real roots, live phase, disabled mid-scan or rootless), the icon cluster, the theme dropdown, the Settings gear, the roots/selection chips | src/components/dupexam/menu-bar.tsx | Verified |
| 54 | Resizable sources sidebar (roots, criteria, run controls) with a persisted width; per-root refresh buttons + Refresh-all | src/components/dupexam/scan-view.tsx | Verified |
| 55 | Resizable bottom output panel (Log/Operations tabs, pointer-drag gutter, persisted height and open state) | src/app/ide/page.tsx, src/components/dupexam/panels.tsx | Verified |
| 56 | Persisted layout keys (sidebar width, bottom height, tab) | src/lib/dupexam/config.ts | Implemented |
| 57 | VSCode-style status footer — phase chip, files/groups/wasted counts, selection, rate, workers, roots, FS API availability, version | src/components/dupexam/status-footer.tsx | Verified |
| 58 | Command palette (Ctrl+K, fuzzy list, 11 groups: Navigate/Scan/View/Dialogs/App/Help/Selection/Strategies/Themes plus Data and the dynamic Scan presets) | src/components/dupexam/command-palette.tsx | Verified |
| 59 | Settings dialog (Ctrl+, fixed-height vertical-rail layout — stable height across tabs, content pushed to the top, 9 tabs, the flat search across every tab with the Current-tab-only scope, match count, value + tab badges and the jump highlight, remembered last tab) | src/components/dupexam/settings-dialog.tsx | Verified |
| 60 | Settings export / import / reset in the dialog footer | src/components/dupexam/settings-dialog.tsx | Implemented |
| 61 | Modal host — themed Prompt/Confirm/Alert dialogs replacing window.prompt/confirm/alert (`useModals()`) | src/components/dupexam/dialog-host.tsx | Verified |
| 62 | Disposition wizards — Move (preserve/flatten + conflict policy + dry run + progress + recovery manifest), Trash, Delete (list-first) | src/components/dupexam/dialogs.tsx | Implemented |
| 63 | Toast notifications | src/components/dupexam/ide-state.tsx | Implemented |
| 64 | Keyboard shortcuts dialog (? key) | src/components/dupexam/dialogs.tsx | Implemented |
| 65 | App wizard — first-run 5-step modal (welcome, the real-scan contract, criteria, theme, finish), persisted done flag, finishes into the tour | src/components/dupexam/app-wizard.tsx | Verified |
| 66 | Guided tour — 5 spotlight steps over data-tutorial targets, docked card, Back/Next/Done/Skip; the /ide/?tour=1 deep link | src/components/dupexam/guided-tour.tsx, src/app/ide/page.tsx | Verified |
| 67 | Workspace welcome card — entry points, tour/wizard buttons, hints grid | src/components/dupexam/workspace-welcome.tsx | Verified |
| 68 | Scan view — roots, criteria (min/max size, extensions, exclude, includes, time horizon), run controls, live progress | src/components/dupexam/scan-view.tsx | Verified |
| 69 | Results view — grouped/flat virtualized table, filters, sorting, the debounced query (150 ms) | src/components/dupexam/results-view.tsx | Verified |
| 70 | Results view modes — the virtualized table (tree-indented groups), the group cards, the thumbnail gallery, the biggest-wins list and the beginner overview with a persisted switch (older stored modes fall back to the table) | src/components/dupexam/results-view.tsx | Verified |
| 71 | Export scope — an explicit Selection/All-visible toggle beside the export picker | src/components/dupexam/results-view.tsx | Implemented |
| 72 | "Wasted by folder" — the squarified treemap dialog with the top-10 table (Tools ▸ Wasted by folder…) | src/components/dupexam/dialogs.tsx, tests/features.test.ts | Verified |
| 73 | Strategy preview with per-group keeper pins (pin without applying the strategy) | src/components/dupexam/dialogs.tsx | Implemented |
| 74 | Strategy help — a ? affordance on every strategy card opening a mechanism modal with a live worked example | src/components/dupexam/dialogs.tsx | Implemented |
| 75 | App-owned Ctrl+A — selects every visible results member except the strategy keeper per group (the browser select-all disabled outside text fields) | src/app/ide/page.tsx | Verified |
| 76 | The workspace right-click menu (navigation, selection actions, copy paths, palette, settings) — the native menu suppressed outside text entry | src/app/ide/page.tsx | Implemented |
| 77 | Shift+ArrowUp/Down keyboard range select from the anchor row | src/components/dupexam/results-view.tsx | Implemented |
| 78 | Shadcn-style UI primitives (button, dialog, dropdown, input, menubar, select, switch, tabs, context menu) | src/components/ui/* | Implemented |

## Platform

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 79 | 21 themes serialized to CSS variables (app + shadcn token families) + the custom-theme creator | src/lib/dupexam/themes.ts | Verified |
| 80 | Light/dark/system theme mode | src/lib/dupexam/settings.ts | Verified |
| 81 | Four font families with self-hosted JetBrains Mono woff2 | src/fonts/, src/lib/dupexam/settings.ts | Implemented |
| 82 | Text scale 90–130% and three density modes | src/components/dupexam/settings-dialog.tsx | Implemented |
| 83 | 11 accessibility switches (contrast, motion, CVD feColorMatrix filters, dyslexia font, 44px targets, underline links, spacing, tabular numbers, muted colors, focus indicators, reading comfort) | src/lib/dupexam/settings.ts | Implemented |
| 84 | Keyboard map — Ctrl+K palette, Ctrl+, settings, Ctrl+1/2 tabs, Ctrl+B sidebar, Ctrl+J output panel, Ctrl+Enter scan, Ctrl+A select all, Ctrl+Z undo, Alt+F focus mode, Alt+G grouped, Alt+T theme, / or F3 filter, ? shortcuts; composition-guarded, capture-phase Escape | src/app/ide/page.tsx | Verified |
| 85 | Escape cascade closing dialogs, app wizard, guided tour, palette, menus | src/app/ide/page.tsx | Verified |
| 86 | Settings persistence — schema v4, deep merge, `localStorage` key `dupexam.settings.v1` | src/lib/dupexam/settings.ts | Verified |
| 87 | The central i18n string table — the menubar, the sidebar and the dialog titles render through one seam | src/lib/dupexam/strings.ts | Implemented |
| 88 | The split ide-state store — ide-types (types), ide-scan (scan orchestration), ide-mutations (pure transforms), ide-actions (the actions map), ide-state (the provider) | src/components/dupexam/ide-*.ts* | Implemented |
| 89 | PWA — site.webmanifest, the shell-caching service worker with an offline fallback, favicon suite, browserconfig.xml | public/ | Implemented |
| 90 | Whole-workspace drag-and-drop grants — the full-surface overlay on both tabs; a dropped DIRECTORY grants under its real name on every provider (the handle grant on Chromium/Electron, the legacy entry-tree walk with the real relative structure on Firefox/Safari 17+, the desktop OS-path stamp from the parallel dropped-directory File), and a dropped file list stages as a virtual root | src/app/ide/page.tsx, src/lib/dupexam/fs-compat.ts (ResolveDroppedDirectories), src/components/dupexam/scan-view.tsx (GrantDrop), tests/grants.test.ts | Verified |
| 91 | Security headers — X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy | next.config.ts | Implemented |
| 92 | React strict mode | next.config.ts | Implemented |
| 93 | Production server on port 3458 | scripts/server.mjs | Verified |
| 94 | Dev server launcher | scripts/dev.mjs | Implemented |
| 95 | Release archive builder | scripts/BuildZip.py | Implemented |
| 96 | Unit test suites under vitest — 224 tests across 20 files (crypto, desktop-bridge, digest-cache, engine, features, gpu-mirror, grants, hash-pool, keepers, live-scan, pickers, pipeline-recovery, pwa-assets, regressions, scan-stats-store, scanner, selection-settings, stream-quick, utils, zip) | tests/ | Verified |
| 97 | Sphinx documentation set | docs/ | Implemented |
| 98 | Bun CI workflow — bun 1.3.14, frozen lockfile, test/build/lint/typecheck, production-server HTTP-200 smoke on port 3458 | .github/workflows/ci.yml | Implemented |
| 99 | Bun Pages workflow (build + deploy) and bun Release workflow (gates, `bun run zip`, gh-release) | .github/workflows/pages.yml, .github/workflows/release.yml | Implemented |
| 100 | PR template listing the bun gate commands | .github/PULL_REQUEST_TEMPLATE.md | Implemented |

## Desktop and the public site

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 101 | The Electron shell booting the standalone server on a free port from 3458 | electron-main.js | Implemented |
| 102 | The native-fs preload bridge — nine channels (the OS trash, the file-manager reveal, the desktop config, the native directory picker, the verified move, the permanent delete, the text-file write, the empty-folder cleanup, the path probe), each gated to the exact local origin and absolute paths only | preload.js, electron-main.js | Implemented |
| 103 | Desktop build targets — Windows NSIS + portable, macOS dmg x64 + arm64, Linux AppImage + deb | package.json (electron-builder) | Implemented |
| 104 | Desktop scripts — `bun run desktop`, `bun run desktop:native`, `bun run desktop:build` | scripts/desktop.mjs, package.json | Implemented |
| 105 | The release workflow attaching .sha256 checksum files to every GitHub Release | .github/workflows/release-desktop.yml | Implemented |
| 106 | The landing page — sticky nav, three hero CTAs, six feature pillars, the pipeline strip, the resources strip, the closing CTA, the three-column footer with Support the project | src/app/page.tsx | Implemented |
| 107 | The download hub — the platform table, the checksums, the verify commands | src/app/download/page.tsx | Implemented |
| 108 | The live workbench at /ide/ with the ?tour=1 deep link | src/app/ide/page.tsx | Implemented |
| 136 | The desktop native-fs layer — roots granted through the OS file dialog so every file carries its real disk path; a dropped folder stamps the same absolute location from the parallel dropped-directory File; reveal, move, trash, delete and restore operate on absolute paths | src/lib/dupexam/fs-compat.ts, electron-main.js, preload.js | Verified |
| 137 | The installer that starts reliably — no nsDialogs code at .onInit (the 1018-control ask that aborted Setup.exe before any UI); the upgrade notice only | build/installer.nsh | Implemented |
| 138 | The desktop's themed exit modal — the close confirmation (window.dupexamDesktopClosePrompt) with the native box only as the fallback; the port choice never interrupts a first launch — the shell serves the default silently and Settings ▸ Desktop owns the change, with a toast that says to restart the app | src/app/ide/page.tsx, electron-main.js, src/components/dupexam/settings-dialog.tsx | Implemented |
| 139 | The remembered-folder recovery — the manifest records the roots' + destination's absolute paths; the restore needs no re-grant while the folders exist (IndexedDB handle memory on the browser) | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 140 | The emptied-artifacts cleanup — the restore removes the destination folders it emptied, deepest-first, only when actually empty | src/lib/dupexam/executor.ts (RecoveryEngine) | Implemented |
| 141 | The social share card — scripts/gen-og-image.py renders public/og-image.png on the TeXam design contract | scripts/gen-og-image.py | Implemented |
| 142 | The counted docs figure — scripts/count-doc-numbers.py renders docs/_static/test-suite-coverage.png from the tree | scripts/count-doc-numbers.py, docs/developer/testing.md | Implemented |

## The scan sidebar, the results surfaces and the interface contracts

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 109 | The multi-pick Exclude picker — a tick list over the common exclusion targets, an exclude-nothing reset, a custom-token add row and the live token count | src/components/dupexam/scan-view.tsx (MultiPickField) | Verified |
| 110 | The Extensions picker — whole-group ticking (Images, Videos, Documents…) with an all-extensions reset and custom entries | src/components/dupexam/scan-view.tsx (MultiPickField) | Verified |
| 111 | The unit-list size fields — Min size and Max size as a number input plus a unit list (B/KB/MB/GB/TB; the maximum adds the no-cap entry) | src/components/dupexam/scan-view.tsx (SizeField) | Verified |
| 112 | Open containing folder — the desktop reveal bridge (shell.showItemInFolder through the preload) with the browser degradation copying the folder path | electron-main.js, preload.js, src/lib/dupexam/fs-compat.ts, src/components/dupexam/results-view.tsx | Verified |
| 113 | Root removal clears the root's scanned results — the confirm-first flow prunes its files, re-splices groups, remaps the marks and shifts the surviving RootIdx values | src/components/dupexam/ide-actions.ts (RemoveRoot) | Verified |
| 114 | The dry-run gates on the export degradation — a dry run never exports copies on a picker-less browser (Move/Trash) and the delete dry run skips the typed gate | src/components/dupexam/ide-actions.ts, src/components/dupexam/dialogs.tsx | Verified |
| 115 | The root-level exclude gate — an exclude token naming a granted root skips the whole root; raw literal tokens match whole path segments | src/lib/dupexam/scanner.ts | Verified |
| 116 | The first-run first-tab contract — the very first run always lands on the Scan settings tab; a stored tab from an older session never hijacks the onboarding | src/components/dupexam/ide-state.tsx, src/app/ide/page.tsx | Verified |
| 117 | The sidebar/dialog i18n seam — the sidebar labels, section titles and dialog titles render through the central string table (the previously dead keys are wired) | src/lib/dupexam/strings.ts, src/components/dupexam/scan-view.tsx, src/components/dupexam/dialogs.tsx | Verified |
| 118 | The biggest-wins view — the reclaimable-ranked group list with proportional bars, plain-language savings lines and per-row Select | src/components/dupexam/results-view.tsx (WinsBoard) | Verified |
| 119 | The overview view — the beginner dashboard: totals cards, the where-the-waste-lives folder bars, the size-band breakdown and the wired what-to-do-next card | src/components/dupexam/results-view.tsx (DashboardBoard) | Verified |
| 120 | Gallery typed tiles — image thumbnails decoded off the main thread (createImageBitmap → a cover-cropped JPEG), captured video first-frame posters with a play glyph (the offscreen seek-and-draw pipeline), and typed glyph tiles that never fetch a byte; a loading spinner while resolving and a glyph fallback when the decode refuses | src/components/dupexam/results-view.tsx (GalleryTile, CaptureVideoFirstFrame) | Verified |
| 121 | The debounced log search — the log filter runs at typing cadence (150 ms) over the whole ring instead of per keystroke | src/components/dupexam/panels.tsx (LogBody) | Verified |
| 122 | Segment-matched excludes regression suite — the whole-name, multi-segment, wildcard and root-gate behaviors locked under tests | tests/scanner.test.ts | Verified |
| 123 | The pinned "?" help cards — a click pins the criterion explanation open until a second click, Escape, or a pointer-down outside (hover/focus still open it; works with the hover-hint setting off); the Byte verification card lists the digest algorithms with each one's recommendation and speed | src/components/dupexam/scan-view.tsx (FieldHelp) | Verified |
| 124 | The wrapping size fields — the Min/Max input + unit pair wraps onto two lines at narrow sidebar widths; the unit list keeps its own minimum width so it never collapses invisible | src/components/dupexam/scan-view.tsx (SizeField) | Verified |
| 125 | The stay-open multi-pick menus — the Exclude/Extensions picker lists stay open across ticks (checkbox role semantics) so several targets are picked in one open; the Clear all action empties the field without closing the menu; the tick indicator is a plain checkbox (tick or empty box, no fill) | src/components/dupexam/scan-view.tsx (MultiPickField) | Verified |
| 126 | The wrapping saved-grant chips — the session-restore chips fold long saved paths to the sidebar's width instead of overflowing it | src/components/dupexam/scan-view.tsx (ScanView) | Verified |
| 127 | The first-run settings tab — the very first run (the wizard flag absent) opens the Settings dialog on the first tab (Appearance); a remembered tab only restores on later runs | src/components/dupexam/settings-dialog.tsx | Verified |
| 128 | The table's tree levels — grouped member rows sit on the plain page background with softened text under a full-height vertical rail plus a wide branch elbow (the files read as items inside their group), while the group head carries the primary-tinted surface, an accent bar on its left edge and medium weight | src/components/dupexam/results-view.tsx, src/app/globals.css (.row-member) | Verified |
| 129 | The cards' breathing room — a 12 px stack gap between consecutive cards, 16 px horizontal insets, and the vertically margined members-hidden note with the virtualizer's height formula tracking it | src/components/dupexam/results-view.tsx (the card geometry block) | Verified |
| 130 | The digest-algorithm reference — the performance guide's algorithm table (role, speed class, recommendation) and the bytes-per-stage chart mirror the in-app "?" card list | docs/guide/performance.md | Verified |
| 131 | The Desktop settings tab — the Praxam-parity shell rows (desktop server port, update channel stable/beta, GPU fallback, ANGLE backend) writing a user-writable dupexam-desktop.json through the desktop-config IPC bridge; "Desktop app only" placeholders in the web build; the rows join the flat search | src/components/dupexam/settings-dialog.tsx, electron-main.js, preload.js, src/lib/dupexam/fs-compat.ts | Verified |
| 132 | The desktop-config bridge — the dupexam-desktop.json read at boot (the port joins the port resolution; the GPU / ANGLE switches apply before the first window) and the get/set IPC handlers gated to the exact local app origin | electron-main.js, preload.js | Verified |
| 133 | The web-build desktop recommendation — the Scan tab's idle card names the desktop shell's advantages (the OS trash, reveal-in-folder, native paths) with the Get the desktop app link to the GitHub Releases page; absent inside the Electron shell | src/components/dupexam/scan-view.tsx (DesktopRecommendation) | Verified |
| 134 | The bounded sticky tables — the Recovery entries preview and the Operations history table each scroll in their own bounded box so the sticky header pins to the table's own top instead of floating loose against the dialog's scroll edge | src/components/dupexam/dialogs.tsx | Verified |
| 135 | The unified wordmark — the site navbar and the IDE menu bar render "DupeXam" as one unbroken word beside the logo (no split coloring) | src/components/site/site-shell.tsx, src/components/dupexam/menu-bar.tsx | Verified |
| 143 | The Edit ▸ Export results submenu — the eight-format exporter's single menu home (the flat block that padded the File menu is gone); the submenu and every item inside it disable until a scan produced rows, with the reason as the tooltip | src/components/dupexam/menu-bar.tsx | Verified |
| 144 | The scan-state menu gating — every Edit selection operation, the Selection menu's select/invert/clear and every strategy entry disable until a scan produced rows (groups) or a selection exists, each naming the reason in its tooltip; the Scan items also disable while a folder grant is loading | src/components/dupexam/menu-bar.tsx | Verified |
| 145 | The folder-loading row — the whole pick → stage span of a folder grant (the picker, the drop walk, the staging, the per-root refresh) shows a role="status" spinner row in the Sources sidebar and disables the Add / Refresh / Scan controls and the drop target until the root lands; a fast grant holds the row for the 300 ms skeleton minimum so it never flashes | src/components/dupexam/scan-view.tsx, src/components/dupexam/workspace-welcome.tsx, src/components/dupexam/ide-actions.ts (RefreshRoot), src/components/dupexam/ide-types.tsx (rootLoading, SetRootLoading) | Verified |
| 146 | The immediate scan cancel — the abort flag stops the stage gates while the runner's hard-kill handle terminates the in-flight hash lanes outright (a multi-GB full-hash lane no longer drains for minutes after the click); a cancelled lane never logs as a scan issue; every Cancel affordance asks a confirmation first (the checkpoint keeps the walk) | src/components/dupexam/ide-scan.ts (CancelInFlight), src/components/dupexam/ide-state.tsx (CancelScan), src/components/dupexam/scan-view.tsx (RequestScanCancel), src/lib/dupexam/pipeline.ts (the abort-gated failure reports) | Verified |
| 155 | The auto worker governor — the `auto` hash-worker setting ramps the live lane count between 1 and 32 mid-scan (a 1.5 s throughput sampler grows the pool on rising throughput and shrinks it after two regressing windows; only idle lanes are reclaimed, so a resize never kills an in-flight digest); the explicit ladder carries 16- and 32-lane steps and the status bar's worker chip shows the live figure | src/lib/dupexam/pipeline.ts (HashPool.Resize, StageContext.ArmAutoGovernor, RunBounded's dynamic width), src/components/dupexam/status-footer.tsx | Verified |
| 156 | GPU acceleration for the quick stage — a WebGPU worker lane batches the SHA-256 quick checksums (one workgroup per file, up to 256 files or 16 MiB per dispatch with a 12 ms flush hold) after a Ready handshake; the staged bytes equal the CPU quick stream so the digests are interchangeable, the WGSL shader implements FIPS 180-4 SHA-256 and the mirror cross-check in the test suite proves the algorithm; the fast/full/verify stages always run on the CPU lanes | src/lib/dupexam/gpu-core.ts, src/lib/dupexam/gpu-worker.worker.ts, src/lib/dupexam/hash-worker.ts (CreateGpuWorker), tests/gpu-mirror.test.ts | Verified |
| 157 | The live-statistics external store — the scan runner's 8–10 Hz progress ticks (files seen, stage done/total pairs, byte counters, rate, live lanes) write to a useSyncExternalStore singleton that only the scan card, the status chips and the output-panel phase label subscribe to, so the rest of the IDE never re-renders for a live counter | src/lib/dupexam/scan-stats.ts, src/components/dupexam/ide-scan.ts, src/components/dupexam/scan-view.tsx, src/components/dupexam/status-footer.tsx | Verified |
| 147 | The live scan statistics panel — the runner maintains real counters (files and bytes enumerated, the quick / fast / full / verify done-of-total sets, the cumulative bytes the hash stages READ from disk, the prefilter candidates and pre-matches, the live groups / duplicate files / wasted bytes) and the Scan tab renders them as four cards — enumerated files, the hash pipeline with per-stage mini bars, the duplicates found so far, and the time card (elapsed, stage elapsed, the whole-scan estimate, the per-stage estimate, the estimated total) — plus an animated pipeline stage tracker and the shimmer-on-progress bar; a master switch and per-card chips hide/show every section, persisted per install | src/lib/dupexam/types.ts (ScanState), src/components/dupexam/ide-scan.ts (the stage tick writes), src/lib/dupexam/pipeline.ts (the cumulative byte callbacks, QuickSampleBytes), src/components/dupexam/scan-view.tsx (the statistics panel), src/app/globals.css (the shimmer and pulse animations) | Verified |
| 148 | The scan-in-flight refusal guard — the strategy applications, every bulk selection, the dispositions, the presets and the checkpoint resume / discard are refused while a scan runs (a toast names what was NOT made and says to cancel or pause first); the Selection menu items and the strategy submenus disable with the reason; the Scan tab states the lock in a note on the running card | src/components/dupexam/ide-actions.ts (guardScanIdle), src/components/dupexam/menu-bar.tsx, src/components/dupexam/scan-view.tsx | Verified |
| 149 | The recovery restored lock — a restore that settles with every entry OK locks the manifest: the restore buttons disable with an "Already restored" label and notice card, both restore actions refuse with their own toast, and loading a different manifest file resets the lock (a partial failure keeps the buttons for the retry) | src/components/dupexam/ide-actions.ts (RestoreRecovery, RestoreRecoveryNative), src/components/dupexam/dialogs.tsx (RecoveryDialogBody), src/components/dupexam/ide-types.tsx (recoveryRestored) | Verified |
| 150 | The merged toast settings — the Toasts switch and the Toast duration segments live together on the Notifications tab's Channels section (one search hit, one jump), and the flat settings index follows the new home | src/components/dupexam/settings-dialog.tsx | Verified |
| 151 | The log level chips out of the scroll flow — the debug / info / warn / error quick-floor chips render in the Output toolbar and the Log modal's toolbar, above the scrolling lines, so no log line can pass underneath them; the shared LevelChips component owns the pressed state | src/components/dupexam/panels.tsx (LevelChips) | Verified |
| 152 | The persistent digest cache — every computed digest (the sampled quick checksum, the fast xxHash64 tier, the confirming full SHA-256) lands in the IndexedDB "Digests" dictionary keyed by the file's display path; the next scan loads the dictionary while the tree enumerates, validates each entry (same path + same size + same mtime + the root's disk path when both sides know one), seeds the in-scan memo with every matching digest, and captures every digest it computes back for the scan after; batches persist mid-scan every 4,000 entries (a crash keeps what already hashed), the store is capped at 250,000 paths with an oldest-first eviction sweep, the quick checksum serves only under the algorithm it was computed with, byte verification never consumes the dictionary, and a store that refuses writes degrades to the in-scan memo with a logged warning | src/lib/dupexam/digest-cache.ts, src/lib/dupexam/storage.ts (DB v5, the Digests store + the WrittenAt index, PutRecordBatch, CountRecords, DeleteOldestByIndex), src/lib/dupexam/pipeline.ts (FileCache.PersistentSink), src/components/dupexam/ide-scan.ts (the baseline load, the seed, the capture attach, the final flush), src/components/dupexam/settings-dialog.tsx (the switch, the remembered-path count, the guarded Clear button), tests/digest-cache.test.ts | Verified |
| 153 | The mid-scan grant refusal — a drag-and-drop or a folder pick while a scan session is running refuses with a toast (wait until the session completes or cancel it first) instead of granting a root the running pipeline never reads; every grant path carries the same contract: the workspace-wide drop target, the scan-surface drop, the sidebar picker and the welcome-card picker | src/components/dupexam/scan-view.tsx (GrantDrop, PickRoot), src/components/dupexam/workspace-welcome.tsx | Verified |
| 154 | The one-command Windows desktop chain — `desktop:build` regenerates the favicon suite (the web set + the 256 px desktop `icon.ico`), builds the standalone server, dereferences it, then runs electron-builder for the Windows portable + NSIS setup with publishing disabled, mirroring the reference build chain (`gen-favicons → build → dereference → electron-builder --win --publish never`) | package.json (gen:favicons, desktop:build), scripts/gen-favicons.py, scripts/dereference-standalone.js | Verified |
| 158 | The Settings first-open skeleton's self-managed settle timer — the 350 ms timer rides a ref slot the open effect never cleans up mid-flight (the jump-target branch's provider state write re-runs the effect and the old return cleanup killed the pending timer, stranding the skeleton true forever); the slot re-arms cleanly and drains on unmount | src/components/dupexam/settings-dialog.tsx (skeletonTimer) | Verified |
| 159 | The in-flight disposition-wizard guard — a pointer-down outside, an Escape and an outside interaction are all refused while the progress strip is live; the footer Cancel becomes "Cancel the rest…" and routes through the themed confirm modal with the exact done/total counts; every wizard input (folder structure, conflict policy, dry run, the pickers, the typed-DELETE gate) disables for the run | src/components/dupexam/dialogs.tsx (WizardDialog), src/components/dupexam/dialog-host.tsx (Confirm cancelLabel) | Verified |
| 160 | The honest GPU fallback surface — the refused handshake publishes its reason with GpuActive=false (the scan card renders a GPU fallback row naming which of the three probes failed); the desktop shell's GPU-fallback config is pre-checked before the lane is created (a `--disable-gpu` shell skips the lane and logs the setting) | src/lib/dupexam/gpu-worker.worker.ts (the labeled refusals), src/lib/dupexam/pipeline.ts (OnGpuStatus engaged flag), src/components/dupexam/ide-scan.ts (shellGpuAllowed), src/components/dupexam/scan-view.tsx (the fallback row) | Verified |
| 161 | The module-level SHA-256 constant table — the plain fallback core reads one frozen 64-entry round-constant array instead of rebuilding the literal per 64-byte block (tens of millions of avoided allocations on a multi-GB digest); the fast/full stages dispatch at the full live lane width instead of the old hard 8-lane cap | src/lib/dupexam/worker-core.ts (SHA256_K), src/lib/dupexam/pipeline.ts (the stage width) | Verified |

## The browser capability map

| Capability | Chromium (FS API) | Firefox / Safari (directory input) |
| --- | --- | --- |
| Grant a folder | `showDirectoryPicker` (read/write) | the hidden folder input (read-only) |
| Scan / hash / verify / similar | full | full (identical pipeline) |
| Move / Trash dispositions | native, recovery manifest written | bundled ZIP export of copies + manifest (source untouched) |
| Delete disposition | native | refused with the reason |
| Trash destination | OS trash in the desktop build; `.dupexam-trash/<OpId>/` in a granted root in a Chromium browser | the ZIP export of copies + manifest (source untouched) |
| Session restore of roots | re-grant via the Handles store | saved input snapshots re-grant with one click |
