# Project layout

```{admonition} TL;DR
:class: tip
The annotated repository tree of the application: every directory and file with a one-to-three-line note — the src/app pages (landing, download hub, IDE shell), the components (the dupexam workbench chrome, the site shell, the nine shadcn-style UI primitives), the 24 engine modules under src/lib/dupexam/, the 19 test suites, the launch and release scripts, the public assets, and the .github workflows. The closing Conventions section states the code rules: strict TypeScript, the useIde context over prop drilling, theme values reaching the DOM as CSS variables through ThemeToCssVars, and every menubar, sidebar and dialog string flowing through the central string table. Use it to find where a responsibility lives before reading the code.
```

{guilabel} The annotated repository tree of the application.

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


```text
DupeXam/
├── src/
│   ├── app/
│   │   ├── layout.tsx           Root layout: fonts, metadata, the app shell frame.
│   │   ├── page.tsx             The marketing landing page (the sticky nav, the hero, the pillars,
│   │   │                        the pipeline strip, the resources, the closing CTA, the footer).
│   │   ├── download/page.tsx    The download hub (the latest published release resolved at
│   │   │                        build time, the per-arch artifact table, the checksums, the
│   │   │                        install guidance).
│   │   ├── ide/page.tsx         The IDE shell: the layout, the keyboard map, the
│   │   │                        workspace drop zone, the workspace context menu.
│   │   └── globals.css          Tailwind v4 entry plus the theme variable plumbing.
│   ├── components/
│   │   ├── dupexam/
│   │   │   ├── ide-types.tsx    The store types: the IdeState shape, the action map
│   │   │   │                    interface, the ScanCheckpoint record.
│   │   │   ├── ide-scan.ts      The scan orchestration: the staged run over the shared
│   │   │   │                    pool, the checkpoint persistence, the filter-only
│   │   │   │                    re-run gate, the presets, the chime/speech helpers.
│   │   │   ├── ide-mutations.ts The pure state transforms.
│   │   │   ├── ide-actions.ts   The actions map (selection, roots, exports, toasts).
│   │   │   ├── ide-state.tsx   The compact provider (IdeProvider/useIde).
│   │   │   ├── menu-bar.tsx     The Radix Menubar with the seven menus, the right
│   │   │   │                    quick-actions strip and the theme dropdown.
│   │   │   ├── app-wizard.tsx   The first-run five-step app wizard.
│   │   │   ├── guided-tour.tsx  The eight-step spotlight guided tour.
│   │   │   ├── dialog-host.tsx  The themed Prompt/Confirm/Alert modal host (useModals).
│   │   │   ├── hint.tsx         The hint tooltip provider.
│   │   │   ├── workspace-welcome.tsx The pre-first-scan welcome card.
│   │   │   ├── status-footer.tsx The VSCode-style status bar with live chips.
│   │   │   ├── scan-view.tsx    Roots (the per-root refresh), criteria (includes, time
│   │   │   │                    horizon), the checkpoint offer, run controls, progress.
│   │   │   ├── results-view.tsx Grouped/flat results, the debounced filter, sorting,
│   │   │   │                    the score floor, the why-matched tooltip, exports.
│   │   │   ├── panels.tsx       The resizable bottom panel (Log) and the log modal body.
│   │   │   ├── command-palette.tsx The Ctrl+K fuzzy command list with its groups.
│   │   │   ├── settings-dialog.tsx The vertical-rail settings modal (9 tabs, including the Desktop shell tab).
│   │   │   └── dialogs.tsx      The aux dialogs (strategies with the keeper pins,
│   │   │                        recovery with the verify-only report and the restore
│   │   │                        report, the treemap, operations) and the disposition
│   │   │                        wizards (dry run, progress, list-first delete).
│   │   ├── site/
│   │   │   └── site-shell.tsx   The shared marketing chrome for the public pages: the sticky
│   │   │                        header, the mobile menu, the light/dark toggle (persisted
│   │   │                        into the same settings document the app reads), the footer,
│   │   │                        the scroll-to-top.
│   │   └── ui/                  shadcn-style primitives: button, context-menu, dialog,
│   │                             dropdown-menu, input, menubar, select, switch, tabs.
│   ├── fonts/                   Self-hosted JetBrains Mono (variable + italic, woff2).
│   └── lib/dupexam/             The engine (24 TypeScript modules):
│       ├── config.ts            Identity block, storage keys, pipeline constants.
│       ├── types.ts             The shared type definitions.
│       ├── utils.ts             Formatting, glob, similarity, the perceptual dHash.
│       ├── crypto.ts            Pure SHA-256 class, CRC32, FNV-1a.
│       ├── hash-algos.ts       The eight-algorithm quick-hash registry (the facts
│       │                        card each picker subheader renders).
│       ├── hash-worker.ts       The worker factory + job contracts.
│       ├── hash-worker.worker.ts The real module worker entry (the job dispatcher).
│       ├── worker-core.ts       The digest cores: the head+middle+tail quick sample,
│       │                        the fast xxHash64 tier, the full SHA-256 paths, the
│       │                        byte verifier, the shared constant table.
│       ├── gpu-core.ts         The WGSL shader source + its pure-JS mirror (the
│       │                        batched WebGPU SHA-256 quick lane).
│       ├── gpu-worker.worker.ts The GPU accelerator worker (the adapter probe, the
│       │                        Ready handshake, the batched dispatch loop).
│       ├── scan-stats.ts       The live-statistics external store (the 8-10 Hz ticks
│       │                        re-render only the scan card and the status chips).
│       ├── scanner.ts           The unified root walk (both providers), the criteria
│       │                        compiler (exclude + includes), batched yielding.
│       ├── pipeline.ts          The staged pipeline over one shared pool + cache
│       │                        (StageContext, FileCache with the digest memo and the
│       │                        persistent-digest sink, the liveness watchdog +
│       │                        least-loaded lane dispatch), the SimilarAnalyzer with
│       │                        the transitive clustering and the score breakdown.
│       ├── digest-cache.ts      The persistent digest dictionary (the cross-session
│       │                        checksum/SHA cache): the path-keyed entries, the size +
│       │                        mtime + disk-path validation, the memo seed, the
│       │                        batched capture with the bounded eviction.
│       ├── selector.ts          The 21-strategy registry and selection set operations.
│       ├── executor.ts          Move/trash/delete (dry run, source verification,
│       │                        progress), the OS-trash bridge probe, RecoveryEngine
│       │                        (VerifyOnly, the restore report, mtime verification),
│       │                        the copy-export ZIP path.
│       ├── storage.ts           IndexedDB wrapper (Operations, Handles, Sessions,
│       │                        Manifests, Digests — the batched put, the count and
│       │                        the oldest-first eviction walk).
│       ├── logger.ts            Ring-buffer logger with level floors and exports.
│       ├── settings.ts          Schema v5, defaults, deep merge, a11y attributes.
│       ├── strings.ts           The central string table (the i18n seam).
│       ├── themes.ts            The 21 themes serialized to CSS variables.
│       ├── results.ts           Filters, size buckets, regex queries, the 8 exporters
│       │                        with the version + criteria comment lines.
│       ├── fs-compat.ts         The unified grant abstraction (FS API + input + drops).
│       └── zip.ts               The spec-valid ZIP writer (store + DEFLATE).
├── tests/
│   ├── crypto.test.ts           FIPS 180-4 SHA-256 vectors, CRC32, FNV-1a (vitest).
│   ├── engine.test.ts           The pipeline stages, the pool contract.
│   ├── scanner.test.ts          The criteria compiler, the walk.
│   ├── utils.test.ts            Utils and the 21-strategy registry.
│   ├── features.test.ts         The release features: the middle-sampled quick hash,
│   │                            the xxHash64 option, the transitive clustering, the
│   │                            horizon, the includes, the filter-only gate, the
│   │                            perceptual helper, the treemap layout.
│   ├── regressions.test.ts      The engine regressions: the worker SHA-256 padding
│   │                            classes, the scanner filter grammar, the export
│   │                            escaping + mark column, the per-group strategy
│   │                            scoping, the copy-ish boundaries, the null-digest
│   │                            guard, the match-kind filters, the /regex probe.
│   ├── pipeline-recovery.test.ts  The byte-verification waves, the recovery-manifest
│   │                            gates, the worker-count gate, the bucket split.
│   ├── desktop-bridge.test.ts   The quick-hash registry, the desktop bridge gating,
│   │                            the native move manifest, the native restore.
│   ├── keepers.test.ts          The keeper-set contracts.
│   ├── selection-settings.test.ts  The Select-all contract, KeepPriorityFolder, the
│   │                            ProtectFolder guard, the settings schema.
│   ├── pickers.test.ts          The multi-pick grammar, the size-field decomposition.
│   ├── grants.test.ts           The folder-grant machinery: the dropped-directory
│   │                            resolution, the legacy entry-tree walk, the hard-cancel
│   │                            surface.
│   ├── live-scan.test.ts       The live-scan contracts: the quick-sample byte counter,
│   │                            the stage read accumulators, the shipped defaults, the
│   │                            scan-in-flight refusals, the recovery restored lock.
│   ├── stream-quick.test.ts    The enumeration-overlap streaming quick-hash scheduler.
│   ├── hash-pool.test.ts       The shared worker pool: the lane ladder, the resize
│   │                            contract, the least-loaded dispatch.
│   ├── gpu-mirror.test.ts      The WGSL shader's pure-JS mirror against the CPU
│   │                            SHA-256 over the standard vectors.
│   ├── digest-cache.test.ts     The persistent digest dictionary: the validation
│   │                            contract, the memo seed, the capture merge, the
│   │                            round-trip and the flush degradation.
│   ├── zip.test.ts              The ZIP writer against Python's zipfile shapes.
│   └── pwa-assets.test.ts       The PWA + SEO asset contracts: the service worker's
│                                cache stamp tracks the package version, the precache
│                                list carries the manifest icons and both public routes,
│                                the sitemap lists every route, the robots file points
│                                at it.
├── scripts/
│   ├── dev.mjs                  The dev-server launcher.
│   ├── server.mjs               The production server (port 3458).
│   ├── desktop.mjs              The desktop launcher (app-mode / --native webview).
│   ├── copy-standalone.mjs      The standalone tree assembly for the desktop shell.
│   ├── BuildZip.py               The release archive builder.
│   └── MakeTestCorpus.py         The deterministic test-corpus builder (1,000 files, 200
│                                 planted duplicates, the ground-truth manifest).
├── public/                      Favicon suite, logo.svg, sw.js (the offline shell),
│                               site.webmanifest, browserconfig.xml, og-image.png,
│                               splash-logo.png.
├── docs/                        This Sphinx set: index, getting-started, features-overview,
│                               settings, shortcuts, safety, privacy, security,
│                               accessibility, ip-notice, conf.py, guide/ (including
│                               desktop.md), reference/, developer/.
├── .github/                     CI, Pages, Release, Release-desktop, CodeQL workflows;
│                               FUNDING.yml; CODEOWNERS; SECURITY-INSIGHTS.yml (the
│                               OSSF security-posture summary); the PR template;
│                               the issue templates.
└── (root meta)                  electron-main.js + preload.js (the desktop shell),
                                LICENSE, CITATION.cff, CONTRIBUTING, CODE_OF_CONDUCT,
                                SECURITY, DISCLAIMER, IP_NOTICE, ATTRIBUTION.
```

## Conventions

TypeScript in strict mode; the engine modules carry doc comments above blocks ending in periods; components read state through the `useIde` context (the split store slices) rather than prop drilling; theme values reach the DOM as CSS variables written by `ThemeToCssVars` over the app and shadcn token families, so components stay theme-agnostic; every user-facing string on the menubar, the sidebar and the dialog titles renders through the central string table.
