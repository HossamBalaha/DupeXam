# Feature matrix — DupeXam 0.3.0

Every feature in the application, grouped by area, with the implementing file and its status. **Implemented** means the feature is present in the codebase; **Verified** means it was additionally exercised in the verification run.

## Engine

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 1 | File System Access API folder walk with batched yielding | src/lib/dupexam/scanner.ts | Implemented |
| 2 | Real-root scanning only — no demo-data generator exists | src/lib/dupexam/scanner.ts | Verified |
| 3 | Empty-scan guard — a warning toast instead of fabricated results | src/components/dupexam/ide-scan.ts | Implemented |
| 4 | Running byte total during enumeration (O(n)) | src/lib/dupexam/scanner.ts | Implemented |
| 5 | Stage 1 — exact size grouping | src/lib/dupexam/pipeline.ts | Verified |
| 6 | Stage 2 — size-salted quick checksum sampling head/middle/tail 64 KB | src/lib/dupexam/worker-core.ts, tests/features.test.ts | Verified |
| 7 | Stage 3 — full SHA-256 confirming digest (native crypto.subtle ≤ limit, WASM-streamed beyond) | src/lib/dupexam/worker-core.ts | Verified |
| 8 | Stage 4 — duplicate grouping | src/lib/dupexam/pipeline.ts | Verified |
| 9 | Stage 5 — optional byte-by-byte verification | src/lib/dupexam/pipeline.ts | Implemented |
| 10 | Configurable quick-hash algorithm — eight registered hashes (xxHash64, xxHash32, xxHash3, CRC-32, MD5, SHA-1, SHA-256 default, BLAKE3; WASM via hash-wasm) with the in-app pros/cons panel | src/lib/dupexam/worker-core.ts, src/lib/dupexam/hash-algos.ts, Settings ▸ Performance | Verified |
| 11 | Optional fast intermediate tier — full-file xxHash64 before the confirming SHA-256 | src/lib/dupexam/pipeline.ts, Settings ▸ Performance | Implemented |
| 12 | Similar matching with transitive clustering via union-find into multi-member variant groups | src/lib/dupexam/pipeline.ts, tests/features.test.ts | Verified |
| 13 | Content-weighted similar score — size, extension, and perceptual signals outweigh name identity | src/lib/dupexam/pipeline.ts, tests/features.test.ts | Verified |
| 14 | Time-similarity horizon setting (default 180 days) | src/lib/dupexam/pipeline.ts, src/components/dupexam/scan-view.tsx | Verified |
| 15 | Perceptual image hashing — dHash 8×8 over image files in the similar pass | src/lib/dupexam/utils.ts | Verified |
| 16 | "Why did these match?" tooltip decomposing a similar group's score | src/components/dupexam/results-view.tsx | Implemented |
| 17 | Per-root include patterns (glob, `root:pattern`; never prunes directories) | src/lib/dupexam/scanner.ts, src/components/dupexam/scan-view.tsx | Verified |
| 18 | Diff-criteria re-run over the hashed tree without re-reading a byte | src/components/dupexam/ide-scan.ts, src/components/dupexam/scan-view.tsx | Verified |
| 19 | Enumeration checkpoints to IndexedDB, offered after an interrupted scan only while roots stay reachable; unreachable checkpoints discarded at boot | src/components/dupexam/ide-scan.ts, src/components/dupexam/scan-view.tsx | Implemented |
| 20 | Real module worker (`new Worker(new URL(…), { type: "module" })`), type-checked end to end | src/lib/dupexam/hash-worker.ts, hash-worker.worker.ts, worker-core.ts | Implemented |
| 21 | One shared worker pool + one File-resolution cache across all scan stages | src/lib/dupexam/pipeline.ts (StageContext) | Implemented |
| 22 | Per-job timeouts (45 s + 60 s/GB) — a stalled lane settles as a failure and is replaced | src/lib/dupexam/pipeline.ts | Implemented |
| 23 | Cross-root digest memo — the same file granted under two roots hashes once (name+size+mtime identity) | src/lib/dupexam/pipeline.ts (FileCache) | Implemented |
| 24 | Largest-first quick hashing | src/lib/dupexam/pipeline.ts | Implemented |
| 25 | 21 keeper strategies | src/lib/dupexam/selector.ts | Verified |
| 26 | Selection set operations (all / invert / clear / copy-ish), never selecting keeper-marked files | src/lib/dupexam/selector.ts, src/components/dupexam/ide-actions.ts | Implemented |
| 27 | Move disposition with preserve/flatten structure and conflict policy | src/lib/dupexam/executor.ts | Implemented |
| 28 | Trash disposition — OS trash via the desktop bridge; `.dupexam-trash/<OpId>/` fallback in the browser | src/lib/dupexam/executor.ts, preload.js | Implemented |
| 29 | Permanent delete with typed-DELETE confirmation | src/lib/dupexam/executor.ts | Implemented |
| 30 | Dry-run mode in every disposition wizard (default from Settings ▸ Scan) | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 31 | List-the-files-first expansion before the typed DELETE gate | src/components/dupexam/dialogs.tsx | Implemented |
| 32 | Source verification before removal — trash/delete skip changed files with a named reason; a move re-verifies and moves the current bytes, stamping a fresh size + SHA-256 into the manifest | src/lib/dupexam/executor.ts | Implemented |
| 33 | Move/trash/delete progress bar with "Cancel the rest" | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 34 | RecoveryEngine with checksum-validated `OP-….recovery` manifests (four-block checksum) | src/lib/dupexam/executor.ts | Implemented |
| 35 | Pre-move manifest persisted to IndexedDB (Manifests store) beside the destination copy | src/lib/dupexam/executor.ts, src/lib/dupexam/storage.ts | Implemented |
| 36 | Verify-only manifest loading — counts, required roots, checksum verdict, no grant needed | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 37 | Per-entry restore report table with restored-mtime verification (drift reported) | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 38 | Compressed copy-export ZIP — DEFLATE via CompressionStream + sidecar `.sha256` checksum file | src/lib/dupexam/zip.ts, executor.ts, Settings ▸ Scan | Implemented |
| 39 | Operation history (IndexedDB Operations store) with CSV export | src/lib/dupexam/storage.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 40 | Directory-handle memory (Handles store), session snapshots, scan checkpoint (Sessions store) | src/lib/dupexam/storage.ts | Implemented |
| 41 | Ring-buffer logger with level floors and TXT/CSV/JSON export | src/lib/dupexam/logger.ts | Implemented |
| 42 | Results filters: path search, regex queries, extension, root, size buckets, explicit bounds, score | src/lib/dupexam/results.ts | Implemented |
| 43 | 8 export formats (CSV, JSON, HTML, Markdown, SQL, TSV, XML, log), each embedding the app version + scan criteria | src/lib/dupexam/results.ts | Implemented |
| 44 | Pure SHA-256 implementation (FIPS 180-4 vectors, million-'a' stream) | src/lib/dupexam/crypto.ts | Verified |
| 45 | CRC32 (check value cbf43926) and FNV-1a (e40c292c) | src/lib/dupexam/crypto.ts | Verified |

## IDE chrome

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 46 | Single-page IDE shell over the split context store (ide-types / ide-scan / ide-mutations / ide-actions / ide-state) | src/app/ide/page.tsx, src/components/dupexam/ide-state.tsx + slices | Verified |
| 47 | Radix Menubar — eight iconified menus (File, Edit, Selection, View, Tools, Organize, Window, Help); File carries the scan lifecycle and the 8-format export submenu | src/components/dupexam/menu-bar.tsx | Verified |
| 48 | Edit menu — pattern select, copy-ish, strategy-aware select-all, invert, clear, clear filter | src/components/dupexam/menu-bar.tsx | Verified |
| 49 | Selection menu — keeper count + the 21 strategies in seven category submenus | src/components/dupexam/menu-bar.tsx | Implemented |
| 50 | View menu — grouped/flat, panels, dark mode, 21 themes, settings | src/components/dupexam/menu-bar.tsx | Implemented |
| 51 | Tools menu — Strategies/Recovery/Operations/Log/Wasted-by-folder modals, palette, shortcuts, tour | src/components/dupexam/menu-bar.tsx | Verified |
| 52 | Help menu — wizard, tour, shortcuts, docs, GitHub, releases, author, about | src/components/dupexam/menu-bar.tsx | Implemented |
| 53 | Right quick-actions strip — Scan button (live phase, disabled mid-scan or rootless), icon cluster, theme dropdown, Settings gear, roots/selection chips | src/components/dupexam/menu-bar.tsx | Verified |
| 54 | Resizable sources sidebar (roots, criteria, run controls) with persisted width; per-root refresh + refresh-all | src/components/dupexam/scan-view.tsx | Verified |
| 55 | Resizable bottom output panel (Log/Operations tabs, pointer-drag gutter, persisted height and open state) | src/app/ide/page.tsx, src/components/dupexam/panels.tsx | Verified |
| 56 | Persisted layout keys (sidebar width, bottom height, tab) | src/lib/dupexam/config.ts | Implemented |
| 57 | VSCode-style status footer — phase chip, files/groups/wasted counts, selection, rate, workers, roots, FS API availability, version | src/components/dupexam/status-footer.tsx | Verified |
| 58 | Command palette (Ctrl+K, fuzzy list, 12 groups incl. the dynamic Scan presets) | src/components/dupexam/command-palette.tsx | Verified |
| 59 | Settings dialog — fixed-height vertical-rail layout, 10 tabs, flat search across every tab with scope toggle, match count, value + tab badges, jump highlight, remembered tab | src/components/dupexam/settings-dialog.tsx | Verified |
| 60 | Settings export / import / reset in the dialog footer | src/components/dupexam/settings-dialog.tsx | Implemented |
| 61 | Modal host — themed Prompt/Confirm/Alert dialogs replacing window.prompt/confirm/alert | src/components/dupexam/dialog-host.tsx | Verified |
| 62 | Disposition wizards — Move (preserve/flatten + conflict policy + dry run + progress + recovery manifest), Trash, Delete (list-first) | src/components/dupexam/dialogs.tsx | Implemented |
| 63 | Toast notifications | src/components/dupexam/ide-state.tsx | Implemented |
| 64 | Keyboard shortcuts dialog (? key) | src/components/dupexam/dialogs.tsx | Implemented |
| 65 | App wizard — first-run five-step modal, persisted done flag, finishes into the tour | src/components/dupexam/app-wizard.tsx | Verified |
| 66 | Guided tour — eight spotlight steps over data-tutorial targets, docked card, Back/Next/Done/Skip; `/ide/?tour=1` deep link | src/components/dupexam/guided-tour.tsx, src/app/ide/page.tsx | Verified |
| 67 | Workspace welcome card — entry points, tour/wizard buttons, hints grid | src/components/dupexam/workspace-welcome.tsx | Verified |
| 68 | Scan view — roots, criteria (min/max size, extensions, excludes, includes, time horizon), run controls, live progress | src/components/dupexam/scan-view.tsx | Verified |
| 69 | Results view — grouped/flat virtualized table, filters, sorting, debounced query (150 ms) | src/components/dupexam/results-view.tsx | Verified |
| 70 | Results view modes — table (tree-indented), group cards, thumbnail gallery, biggest-wins list, beginner overview; persisted switch | src/components/dupexam/results-view.tsx | Verified |
| 71 | Export scope — explicit Selection/All-visible toggle beside the export picker | src/components/dupexam/results-view.tsx | Implemented |
| 72 | "Wasted by folder" squarified treemap dialog with top-10 table | src/components/dupexam/dialogs.tsx, tests/features.test.ts | Verified |
| 73 | Strategy preview with per-group keeper pins | src/components/dupexam/dialogs.tsx | Implemented |
| 74 | Strategy help — a ? affordance on every strategy card opening a mechanism modal with a live worked example | src/components/dupexam/dialogs.tsx | Implemented |
| 75 | App-owned Ctrl+A — selects every visible results member except the strategy keeper per group | src/app/ide/page.tsx | Verified |
| 76 | Workspace right-click menu; the native menu suppressed outside text entry | src/app/ide/page.tsx | Implemented |
| 77 | Shift+ArrowUp/Down keyboard range select from the anchor row | src/components/dupexam/results-view.tsx | Implemented |
| 78 | Shadcn-style UI primitives (button, dialog, dropdown, input, menubar, select, switch, tabs, context menu) | src/components/ui/* | Implemented |

## Platform

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 79 | 21 themes serialized to CSS variables (app + shadcn token families) + custom-theme creator | src/lib/dupexam/themes.ts | Verified |
| 80 | Light/dark/system theme mode | src/lib/dupexam/settings.ts | Verified |
| 81 | Four font families with self-hosted JetBrains Mono woff2 | src/fonts/, src/lib/dupexam/settings.ts | Implemented |
| 82 | Text scale 90–130% and three density modes | src/components/dupexam/settings-dialog.tsx | Implemented |
| 83 | 11 accessibility switches (contrast, motion, CVD feColorMatrix filters, dyslexia font, 44px targets, underline links, spacing, tabular numbers, muted colors, focus indicators, reading comfort) | src/lib/dupexam/settings.ts | Implemented |
| 84 | Keyboard map — Ctrl+K palette, Ctrl+, settings, Ctrl+1/2 tabs, Ctrl+B sidebar, Ctrl+J output panel, Ctrl+Enter scan, Ctrl+A select all, Ctrl+Z undo, Alt+F focus mode, Alt+G grouped, Alt+T theme, / or F3 filter, ? shortcuts; composition-guarded, capture-phase Escape | src/app/ide/page.tsx | Verified |
| 85 | Escape cascade closing dialogs, app wizard, guided tour, palette, menus | src/app/ide/page.tsx | Verified |
| 86 | Settings persistence — schema v5, deep merge, localStorage key `dupexam.settings.v1` | src/lib/dupexam/settings.ts | Verified |
| 87 | Central i18n string table for the menubar, sidebar, and dialog titles | src/lib/dupexam/strings.ts | Implemented |
| 88 | Split ide-state store (types / scan orchestration / pure transforms / actions map / provider) | src/components/dupexam/ide-*.ts* | Implemented |
| 89 | PWA — site.webmanifest, shell-caching service worker with offline fallback, favicon suite, browserconfig.xml | public/ | Implemented |
| 90 | Whole-workspace drag-and-drop grants — handle grant on Chromium/Electron, legacy entry-tree walk on Firefox/Safari 17+, desktop OS-path stamp from the parallel dropped-directory File; loose files stage as a virtual root | src/app/ide/page.tsx, src/lib/dupexam/fs-compat.ts, tests/grants.test.ts | Verified |
| 91 | Security headers — X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy | next.config.ts | Implemented |
| 92 | React strict mode | next.config.ts | Implemented |
| 93 | Production server on port 3458 | scripts/server.mjs | Verified |
| 94 | Dev server launcher | scripts/dev.mjs | Implemented |
| 95 | Release archive builder | scripts/BuildZip.py | Implemented |
| 96 | Unit suites under vitest — 383 tests across 39 files (crypto, desktop-bridge, digest-cache, engine, features, gpu-mirror, grants, hash-pool, keepers, live-scan, native-retry, organizer-pool, pickers, pipeline-recovery, pwa-assets, regressions, scan-stats-store, scanner, selection-settings, session-fixes, stream-quick, tree-drift, utils, worker-registration, zip) | tests/ | Verified |
| 97 | Sphinx documentation set | docs/ | Implemented |
| 98 | Bun CI workflow — Bun 1.3.14, frozen lockfile, test/build/lint/typecheck, production-server HTTP-200 smoke on port 3458 | .github/workflows/ci.yml | Implemented |
| 99 | Bun Pages workflow (build + deploy) and Release workflow (gates, `bun run zip`, gh-release) | .github/workflows/pages.yml, .github/workflows/release.yml | Implemented |
| 100 | PR template listing the bun gate commands | .github/PULL_REQUEST_TEMPLATE.md | Implemented |

## Desktop and the public site

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 101 | Electron shell booting the standalone server on a free port from 3458 | electron-main.js | Implemented |
| 102 | Native-fs preload bridge — twenty-two channels (OS trash, file-manager reveal, desktop config, native directory picker, verified move, permanent delete, text-file write, empty-folder cleanup, path probe, file times), each gated to the exact local origin and absolute paths only | preload.js, electron-main.js | Implemented |
| 103 | Desktop build targets — Windows NSIS + portable, macOS DMG x64 + arm64, Linux AppImage + deb | package.json (electron-builder) | Implemented |
| 104 | Desktop scripts — `bun run desktop`, `desktop:native`, `desktop:build` | scripts/desktop.mjs, package.json | Implemented |
| 105 | Release workflow attaching per-platform `checksums-<platform>.txt` files to every GitHub Release | .github/workflows/release-desktop.yml | Implemented |
| 106 | Landing page — sticky nav, three hero CTAs, six feature pillars, pipeline strip, resources strip, closing CTA, three-column footer | src/app/page.tsx | Implemented |
| 107 | Download hub — platform table, checksums, verify commands | src/app/download/page.tsx | Implemented |
| 108 | Live workbench at /ide/ with the `?tour=1` deep link | src/app/ide/page.tsx | Implemented |
| 109 | Desktop native-fs layer — OS-dialog grants with real disk paths; reveal, move, trash, delete, and restore on absolute paths | src/lib/dupexam/fs-compat.ts, electron-main.js, preload.js | Verified |
| 110 | Installer that starts reliably — no nsDialogs code at `.onInit` (the 1018-control trap that aborted Setup.exe); upgrade notice only | build/installer.nsh | Implemented |
| 111 | Themed desktop exit modal with the native box only as fallback; the port choice never interrupts a first launch | src/app/ide/page.tsx, electron-main.js, src/components/dupexam/settings-dialog.tsx | Implemented |
| 112 | Remembered-folder recovery — the manifest records roots' + destination's absolute paths; the restore needs no re-grant while the folders exist | src/lib/dupexam/executor.ts, src/components/dupexam/dialogs.tsx | Implemented |
| 113 | Emptied-artifacts cleanup — restore removes emptied destination folders deepest-first, only when actually empty | src/lib/dupexam/executor.ts (RecoveryEngine) | Implemented |
| 114 | Social share card — scripts/gen-og-image.py renders public/og-image.png | scripts/gen-og-image.py | Implemented |
| 115 | Counted docs figures — scripts/count-doc-numbers.py renders docs/_static/test-suite-coverage.png from the tree | scripts/count-doc-numbers.py, docs/developer/testing.md | Implemented |

## Scan sidebar, results surfaces, and interface contracts

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 116 | Multi-pick Exclude picker — tick list, reset, custom-token add row, live token count | src/components/dupexam/scan-view.tsx (MultiPickField) | Verified |
| 117 | Extensions picker — whole-group ticking, all-extensions reset, custom entries | src/components/dupexam/scan-view.tsx (MultiPickField) | Verified |
| 118 | Unit-list size fields (B/KB/MB/GB/TB; the maximum adds the no-cap entry) | src/components/dupexam/scan-view.tsx (SizeField) | Verified |
| 119 | Open containing folder — desktop reveal bridge; browser degradation copies the folder path | electron-main.js, preload.js, src/lib/dupexam/fs-compat.ts, src/components/dupexam/results-view.tsx | Verified |
| 120 | Root removal prunes the root's results, re-splices groups, remaps marks, shifts RootIdx | src/components/dupexam/ide-actions.ts (RemoveRoot) | Verified |
| 121 | Dry-run gates on the export degradation; delete dry run skips the typed gate | src/components/dupexam/ide-actions.ts, src/components/dupexam/dialogs.tsx | Verified |
| 122 | Root-level exclude gate — an exclude token naming a granted root skips the whole root | src/lib/dupexam/scanner.ts | Verified |
| 123 | First-run first-tab contract — first run lands on the Scan settings tab; a stored tab never hijacks onboarding | src/components/dupexam/ide-state.tsx, src/app/ide/page.tsx | Verified |
| 124 | Sidebar/dialog i18n seam through the central string table | src/lib/dupexam/strings.ts, src/components/dupexam/scan-view.tsx, src/components/dupexam/dialogs.tsx | Verified |
| 125 | Biggest-wins view — reclaimable-ranked list with proportional bars and per-row Select | src/components/dupexam/results-view.tsx (WinsBoard) | Verified |
| 126 | Overview view — beginner dashboard: totals cards, folder bars, size-band breakdown, what-to-do-next card | src/components/dupexam/results-view.tsx (DashboardBoard) | Verified |
| 127 | Gallery typed tiles — off-thread image decode (createImageBitmap → cover-cropped JPEG), captured video first frames, typed glyphs, IntersectionObserver resolution | src/components/dupexam/results-view.tsx (GalleryTile, CaptureVideoFirstFrame) | Verified |
| 128 | Debounced log search (150 ms) over the whole ring | src/components/dupexam/panels.tsx (LogBody) | Verified |
| 129 | Segment-matched excludes regression suite (whole-name, multi-segment, wildcard, root-gate) | tests/scanner.test.ts | Verified |
| 130 | Pinnable "?" help cards on criterion fields | src/components/dupexam/scan-view.tsx (FieldHelp) | Verified |
| 131 | Wrapping size fields at narrow sidebar widths | src/components/dupexam/scan-view.tsx (SizeField) | Verified |
| 132 | Stay-open multi-pick menus (checkbox role semantics) with Clear-all that keeps the list open | src/components/dupexam/scan-view.tsx (MultiPickField) | Verified |
| 133 | Wrapping saved-grant chips | src/components/dupexam/scan-view.tsx (ScanView) | Verified |
| 134 | First-run settings tab (Appearance); remembered tab restores on later runs only | src/components/dupexam/settings-dialog.tsx | Verified |
| 135 | Table tree levels — grouped member rows under a rail + branch elbow; group head carries the tinted surface and accent bar | src/components/dupexam/results-view.tsx, src/app/globals.css (.row-member) | Verified |
| 136 | Card view geometry — 12 px stack gap, 16 px insets, virtualizer-aware members-hidden note | src/components/dupexam/results-view.tsx | Verified |
| 137 | Digest-algorithm reference mirroring the in-app list | docs/guide/performance.md | Verified |
| 138 | Desktop settings tab — port, update channel, GPU fallback, ANGLE backend, writing dupexam-desktop.json; web placeholders | src/components/dupexam/settings-dialog.tsx, electron-main.js, preload.js, src/lib/dupexam/fs-compat.ts | Verified |
| 139 | Desktop-config bridge — config read at boot, IPC gated to the exact local origin | electron-main.js, preload.js | Verified |
| 140 | Web-build desktop recommendation card linking GitHub Releases | src/components/dupexam/scan-view.tsx (DesktopRecommendation) | Verified |
| 141 | Bounded sticky tables — Recovery preview and Operations history scroll in their own boxes with pinned headers | src/components/dupexam/dialogs.tsx | Verified |
| 142 | Unified wordmark — "DupeXam" as one unbroken word on the site navbar and IDE menubar | src/components/site/site-shell.tsx, src/components/dupexam/menu-bar.tsx | Verified |
| 143 | Edit ▸ Export results submenu — the eight formats' single home, disabled with a reason until rows exist | src/components/dupexam/menu-bar.tsx | Verified |
| 144 | Scan-state menu gating — selection and strategy items disable with reasons until a scan/selection exists | src/components/dupexam/menu-bar.tsx | Verified |
| 145 | Folder-loading row (`role="status"`) across pick → stage, with a 300 ms skeleton minimum | src/components/dupexam/scan-view.tsx, src/components/dupexam/workspace-welcome.tsx, src/components/dupexam/ide-actions.ts | Verified |
| 146 | Immediate scan cancel — abort flag plus hard-kill of in-flight lanes, with a confirmation first | src/components/dupexam/ide-scan.ts, src/components/dupexam/ide-state.tsx, src/components/dupexam/scan-view.tsx, src/lib/dupexam/pipeline.ts | Verified |
| 147 | Live scan statistics panel — four cards + animated stage tracker + shimmer, with persisted visibility chips | src/lib/dupexam/types.ts, src/components/dupexam/ide-scan.ts, src/lib/dupexam/pipeline.ts, src/components/dupexam/scan-view.tsx | Verified |
| 148 | Scan-in-flight refusal guard for strategies, selections, dispositions, presets, checkpoint actions | src/components/dupexam/ide-actions.ts (guardScanIdle), src/components/dupexam/menu-bar.tsx, src/components/dupexam/scan-view.tsx | Verified |
| 149 | Recovery restored lock — Restored:1 + RestoredAt rewritten to the on-disk file on both builds; buttons lock; partial failure keeps the retry | src/components/dupexam/ide-actions.ts, src/components/dupexam/dialogs.tsx, src/components/dupexam/ide-types.tsx | Verified |
| 150 | Merged toast settings on the Notifications tab; flat search follows | src/components/dupexam/settings-dialog.tsx | Verified |
| 151 | Log level chips out of the scroll flow (shared LevelChips) | src/components/dupexam/panels.tsx | Verified |
| 152 | Persistent digest cache — validated seeding and capture, mid-scan batch persistence, 250,000-path cap, refusal degradation | src/lib/dupexam/digest-cache.ts, storage.ts, pipeline.ts, ide-scan.ts, settings-dialog.tsx, tests/digest-cache.test.ts | Verified |
| 153 | Mid-scan grant refusal across every grant path | src/components/dupexam/scan-view.tsx, src/components/dupexam/workspace-welcome.tsx | Verified |
| 154 | One-command Windows desktop chain (gen-favicons → build → dereference → electron-builder --win --publish never) | package.json, scripts/gen-favicons.py, scripts/dereference-standalone.js | Verified |
| 155 | Auto worker governor — 1.5 s throughput sampler ramps 1–32 lanes; only idle lanes reclaimed | src/lib/dupexam/pipeline.ts, src/components/dupexam/status-footer.tsx | Verified |
| 156 | GPU acceleration — WebGPU SHA-256 quick hashing (≤256 files / 16 MiB per dispatch, 12 ms flush), digest-identical to the CPU stream, WGSL cross-checked in tests | src/lib/dupexam/gpu-core.ts, gpu-worker.worker.ts, hash-worker.ts, tests/gpu-mirror.test.ts | Verified |
| 157 | Live-statistics external store — 8–10 Hz ticks through useSyncExternalStore so only scan surfaces re-render | src/lib/dupexam/scan-stats.ts, src/components/dupexam/ide-scan.ts, scan-view.tsx, status-footer.tsx | Verified |
| 158 | Settings first-open skeleton settle timer (self-managed ref slot) | src/components/dupexam/settings-dialog.tsx | Verified |
| 159 | In-flight disposition-wizard guard — outside dismissal refused; Cancel routes through the themed confirm | src/components/dupexam/dialogs.tsx, src/components/dupexam/dialog-host.tsx | Verified |
| 160 | GPU fallback surface — labeled refusal reasons, desktop config pre-checked, honest idle explanation | src/lib/dupexam/gpu-worker.worker.ts, pipeline.ts, ide-scan.ts, scan-view.tsx | Verified |
| 161 | Module-level SHA-256 constant table; full live lane width in the fast/full stages | src/lib/dupexam/worker-core.ts, pipeline.ts | Verified |
| 162 | GPU-lane CPU fallback and mid-scan retire (one retry per job, three failures retire) | src/lib/dupexam/pipeline.ts, tests/gpu-failure.test.ts, tests/gpu-fallback-pool.test.ts | Verified |
| 163 | CPU-lane-only governor + zero-lane self-heal | src/lib/dupexam/pipeline.ts, tests/e2e-scan.test.ts | Verified |
| 164 | Shell-level scan progress mirror — document title + taskbar button, cleared on every terminal phase | src/components/dupexam/scan-view.tsx (ScanProgressMirror), src/app/ide/page.tsx | Verified |
| 165 | Verified crash-marker restore (size + SHA-256-verified adoption) | src/lib/dupexam/executor.ts | Verified |
| 166 | Per-record native-bridge isolation + honest native dry run | src/lib/dupexam/executor.ts | Verified |
| 167 | End-to-end scan regression suite over byte-identical roots through the real stages | tests/e2e-scan.test.ts, tests/overlap-fallback.test.ts | Verified |

## Smart Organizer

| # | Feature | Location | Status |
| --- | --- | --- | --- |
| 168 | Smart Organizer module — eighteen deterministic organizing techniques across four families, the fingerprint worker pool under the same 1–32 lane governance, the plan builder, guarded execution, and undo | src/lib/dupexam/organizer.ts, content-cluster.ts, organizer-pool.ts, organizer.worker.ts, tests/organizer.test.ts | Verified |
| 169 | Organize menu — the eighth menubar menu (By Type / By Date / By Content / By Pattern, Rule Builder, Undo last organization), mirrored in the mobile hamburger and the palette | src/components/dupexam/menu-bar.tsx, command-palette.tsx | Verified |
| 170 | Organizer workspace tab — technique picker, threshold slider, regex box, rule-set picker, destination + policy row, live detail panel, analysis flow, preview table, dry-run contract, run strip | src/components/dupexam/organizer-dialog.tsx | Verified |
| 171 | Cluster preview tab — the last analysis's clusters as expandable cards with search, sort, byte-share bars, extension chips, file drawer, List/Gallery switcher | src/components/dupexam/organizer-dialog.tsx | Verified |
| 172 | Visual rule builder — ordered rules (extension lists, substrings, regexes, size bands, magic formats) with ALL/ANY joins, first-match-wins routing, catch-all, persisted rule sets, live sample verdicts | src/components/dupexam/rule-builder.tsx, src/lib/dupexam/organizer.ts | Verified |
| 173 | Manifest-first recovery contract for the organizer — checksummed `ORG-….recovery` manifest + IndexedDB backup before the first byte moves; idempotent reverse-order undo | src/lib/dupexam/organizer.ts | Verified |
| 174 | MinHash-LSH text signatures (64 seeded-FNV rows, 16×4 banding, Jaccard-gated joins) and Markov spectral profiles (stationary distribution, Hellinger clustering) | src/lib/dupexam/content-cluster.ts | Verified |
| 175 | True creation-time bridge — the desktop file-times IPC reads the filesystem birth time (0 → fallback to mtime) | electron-main.js, preload.js, src/lib/dupexam/fs-compat.ts | Verified |
| 176 | Organization settings tab — technique thresholds, sample budgets, destination folder, conflict policy, dry-run default, fractional NumberFields | src/lib/dupexam/settings.ts, src/components/dupexam/settings-dialog.tsx | Verified |
| 177 | Six organizer presets (Tidy by type, Photos by year, Near-duplicate photos, Same-looking documents, Camera names, My rule set) | src/components/dupexam/organizer-dialog.tsx | Verified |
| 178 | Organizer preset row and plan stat strip (matched %, organized bytes, top destination) | src/components/dupexam/organizer-dialog.tsx | Verified |
| 179 | Measurement consent gate on the hosted pages (banner, stored grant/denial, GTM loads only after Allow) | src/components/site/consent-gate.tsx | Implemented |
| 180 | Cookie disclosure and terms-of-use pages in the docs toctree and the site footer | docs/cookies.md, docs/terms.md, src/components/site/site-shell.tsx | Implemented |
| 181 | Skip link on the workbench and the marketing pages (WCAG 2.4.1 bypass blocks) | src/app/ide/page.tsx, src/components/site/site-shell.tsx | Implemented |
| 182 | prefers-reduced-motion honored before first paint (the manual switch stays as an override) | src/app/layout.tsx, src/lib/dupexam/settings.ts | Implemented |
| 183 | Settings switch rows carry their row names to screen readers (27 switch rows) | src/components/dupexam/settings-dialog.tsx | Implemented |
| 184 | The organizer's vanished-source guard — missing files are named skips, never failures | src/lib/dupexam/organizer.ts, electron-main.js, tests/organizer.test.ts | Verified |
| 185 | OFL 1.1 license text beside the vendored JetBrains Mono fonts | src/fonts/OFL.txt | Implemented |

## Browser capability map

| Capability | Chromium (FS API) | Firefox / Safari (directory input) |
| --- | --- | --- |
| Grant a folder | `showDirectoryPicker` (read/write) | hidden folder input (read-only) |
| Scan / hash / verify / similar | full | full (identical pipeline) |
| Move / Trash dispositions | native, recovery manifest written | bundled ZIP export of copies + manifest (source untouched) |
| Delete disposition | native | refused with the reason |
| Trash destination | OS trash in the desktop build; `.dupexam-trash/<OpId>/` in a granted root in a browser | ZIP export of copies + manifest |
| Session restore of roots | re-grant via the Handles store | saved input snapshots re-grant with one click |

## The implementation matrix (every feature → its file)

| # | Feature | Implementation | Status |
| --- | --- | --- | --- |
| 186 | Unified group bulk select — one SelectGroupMembers action for every surface (table, cards, gallery, wins) | src/components/dupexam/ide-actions.ts, results-view.tsx | Implemented |
| 187 | Overview totals-scope toggle (visible groups vs. visible members) | src/components/dupexam/results-view.tsx | Implemented |
| 188 | Disposition wizard scan-lock decoupling (no armed strip on refusal) | src/components/dupexam/dialogs.tsx | Implemented |
| 189 | Checksum-sidecar retry chip in the export completion toast | src/lib/dupexam/zip.ts, executor.ts, ide-actions.ts | Implemented |
| 190 | Phased interface-language packs (en/es/fr/de) + the boot locale stamp | src/lib/dupexam/strings.ts, settings.ts, settings-dialog.tsx | Implemented |
| 191 | Ephemeral scan mode (no persistent scan writes) | src/lib/dupexam/settings.ts, ide-scan.ts | Implemented |
| 192 | Versioned-name grouping technique (the 18th organizer technique) | src/lib/dupexam/organizer.ts | Implemented |
| 193 | Hard-link / symlink detection (link-info bridge + the link badge + reclaim math exclusion) | electron-main.js, preload.js, ide-scan.ts, results-view.tsx | Implemented |
| 194 | Native-bridge rate limiter (64 mutating calls/s sliding window) | electron-main.js | Implemented |
| 195 | Vanished-source audit trail (timestamp + suspected cause in the manifest) | src/lib/dupexam/executor.ts | Implemented |
| 196 | The themed 404 page | src/app/not-found.tsx | Implemented |
| 197 | Person + WebSite (SearchAction) structured data on the landing page | src/app/page.tsx | Implemented |
| 198 | CSP worker-src 'self' directive | src/app/layout.tsx | Implemented |
| 199 | High-contrast heatmap pattern channel | src/components/dupexam/results-view.tsx | Implemented
| 200 | The disposition retry action (the pinned not-done snapshot the retry re-runs) | src/components/dupexam/ide-actions.ts | Implemented |
| 201 | The styled tooltip layer (every native title renders through the themed card, gated by the hint setting) | src/components/dupexam/styled-tooltips.tsx | Implemented |
| 202 | The static self-contained worker assets (hash, GPU, organizer lanes — built by scripts/build-workers.mjs) | scripts/build-workers.mjs + public/workers/ | Implemented |
| 203 | ZIP64 archive support (the EOCD64 tier + per-entry extra fields past the classic limits) | src/lib/dupexam/zip.ts | Implemented |
| 204 | The filtered-by-criteria counter + its wrapped note | src/app/ide/page.tsx | Implemented |
| 205 | The download hub's live release re-check button | src/components/site/release-recheck.tsx | Implemented |
| 206 | The settings' loopback webhook row | src/components/dupexam/settings-dialog.tsx | Implemented |
| 207 | Session snapshot save/load (.dupexam-session review copies) | src/components/dupexam/menu-bar.tsx | Implemented |
| 208 | The standalone HTML report export | src/components/dupexam/menu-bar.tsx | Implemented |
| 209 | The SQLite export (.sql + .sqlite) | src/components/dupexam/menu-bar.tsx | Implemented |
| 210 | The signed audit export (ECDSA P-256) | src/components/dupexam/menu-bar.tsx | Implemented |
| 211 | PII redaction in the copy export | src/lib/dupexam/executor.ts | Implemented |
| 212 | The secure-erase disposition | electron-main.js + src/lib/dupexam/executor.ts | Implemented |
| 213 | The metadata strip on move | src/lib/dupexam/organizer.ts | Implemented |
| 214 | The dupexam:// deep link + tray quick actions + watchdog | electron-main.js | Implemented |
| 215 | The 12-week duplicate heatmap + totals-scope toggle | src/components/dupexam/results-view.tsx | Implemented |
| 216 | Batch-rename preview + custom column picker | src/components/dupexam/results-view.tsx | Implemented |
| 217 | M/T/D/K quick-disposition hotkeys | src/app/ide/page.tsx | Implemented |
| 218 | Treemap click-to-filter | src/components/dupexam/dialogs.tsx | Implemented |
| 219 | The honest read-failure reasons (name + code, never the no-reason placeholder) | src/lib/dupexam/organizer-fingerprint.ts | Implemented |
| 220 | The resume-time tree-drift gate (the pause→world-changed→resume auto-stop, both engines) | src/lib/dupexam/tree-drift.ts | Verified |
| 221 | The organizer enumeration's cancel + pause probes (the walk honors both buttons) | src/components/dupexam/organizer-dialog.tsx | Verified |
| 222 | The shared focus-trap primitive (technique modal, lightbox, batch-rename) | src/components/ui/focus-trap.ts | Implemented |
| 223 | The log header's live count chip (subscribed to the logger's pub/sub) | src/components/dupexam/panels.tsx | Implemented |
| 224 | The app wizard's drafts-differ commit gate | src/components/dupexam/app-wizard.tsx | Implemented |
| 225 | The pre-package dist-desktop sweep (the NSIS held-open guard) | scripts/clean-dist-desktop.mjs | Implemented |
| 226 | The tree-drift regression suite (14 cases: every drift class + the wiring contracts) | tests/tree-drift.test.ts | Verified |