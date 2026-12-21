# File inventory

```{admonition} TL;DR
:class: tip
The file-level manifest of what the repository ships: a ten-row engine-and-state table (the digest cores in worker-core.ts, the real module worker, the central string table, the fs-compat layer, and the five split-store slices), the two desktop-shell files (preload.js with its twenty-two IPC channels and electron-main.js), and the unit-suites table covering the thirty-four vitest suites from crypto's FIPS 180-4 vectors to the PWA + SEO asset contracts, each with its coverage named. The intro maps the repository's directories — including the nine shadcn-style UI primitives and the engine modules — and the closing table points to the three guide pages worth starting from. Use it when you need what a specific file does rather than where it sits.
```

{guilabel} The complete manifest of what the repository ships.

See [project-layout.md](project-layout.md) for the annotated repository tree of the application: the Next.js application shell (`src/app/` — the landing page, the download hub and the IDE shell), the IDE chrome (`src/components/dupexam/` — the split ide-state store slices, the menubar, the views and the dialogs), the UI primitives (`src/components/ui/` — nine shadcn-style modules), the engine (`src/lib/dupexam/` — thirty-four modules including the real module-worker pair `hash-worker.ts` + `hash-worker.worker.ts` with the digest cores in `worker-core.ts`, and the central string table `strings.ts`), the unit tests (`tests/` — thirty-four vitest suites), the launch scripts (`scripts/`), the static assets (`public/`), and the documentation set (`docs/`).

## The engine and state modules

| Path | What it is |
| --- | --- |
| `src/lib/dupexam/worker-core.ts` | The digest cores the worker imports: the quick sampler (head + middle + tail), the fast xxHash64 tier, the full SHA-256 paths (native, WASM-streamed, plain) and the byte verifier, with the constant table shared with `config.ts`. |
| `src/lib/dupexam/hash-worker.worker.ts` | The real module worker entry, loaded through `new Worker(new URL(…), { type: "module" })` and type-checked like every other module. |
| `src/lib/dupexam/strings.ts` | The central string table: the menubar labels, the sidebar sections and the dialog titles all render through one accessor (the i18n seam). |
| `src/lib/dupexam/config.ts` | The app identity block — `APP_NAME`, `APP_VERSION`, `APP_LINKS` (the repo and the releases feed the web recommendation and the download surfaces), the storage keys and the hashing constants. |
| `src/lib/dupexam/fs-compat.ts` | The browser/desktop file access layer — the FS-API and input-mode grants, plus the `GetDesktopBridge` probe and the `DesktopShellConfig` contract the Settings ▸ Desktop tab reads. |
| `src/components/dupexam/ide-types.tsx` | The split store's types — the state, the criteria, the scan, the results and the api surface. |
| `src/components/dupexam/ide-scan.ts` | The scan orchestration — the staged run, the checkpoint, the filter-only re-run. |
| `src/components/dupexam/ide-mutations.ts` | The pure state transforms (the reducer-style mutations over the split store). |
| `src/components/dupexam/ide-actions.ts` | The actions map the views call (roots, scans, selections, dispositions, recovery, exports). |
| `src/components/dupexam/ide-state.tsx` | The compact provider binding the slices into the `useIde` context. |

## The desktop shell

| Path | What it is |
| --- | --- |
| `preload.js` | The Electron context bridge — twenty-two channels under `window.dupexamDesktop`: `trashFile` (the OS trash), `showInFolder` (the reveal), `openFile` (the OS open), `getDesktopConfig` / `setDesktopConfig` (Settings ▸ Desktop), `pickDirectory` (the native picker), `moveFile` (the verified native move), `deleteFile`, `writeTextFile`, `removeEmptyDir` (the emptied-artifacts cleanup) and `pathExists` (the remembered-folders probe). |
| `electron-main.js` | The desktop main process: the `dupexam-desktop.json` config read (the port + the GPU / ANGLE switches applied before the first window), the free-port server boot, the window, the `dupexam:trash-file`, `dupexam:show-in-folder`, `dupexam:get-desktop-config` and `dupexam:set-desktop-config` IPC handlers — every channel gated to the exact local app origin. |

## The unit suites

| Path | What it covers |
| --- | --- |
| `tests/organizer-pool.test.ts` | The organizer pool's failure-reason contract: a result with no reason lands as the honest placeholder (never the empty `" \| "` bar the all-failed toast once rendered), a lane that dies mid-job names its file, and the silence watchdog retires a wedged lane class and transfers the queue to the inline fallback. |
| `tests/ui-guards.test.ts` | The workspace guards: the Results tab stays locked on every in-flight scan phase (click, chord, menu — all routes through the one action) and unlocks on the settled phases; a disposition on an out-of-date board never opens the wizard before the proceed-or-re-scan modal answers (the host-less confirm resolves FALSE — the safe refusal). |
| `tests/gpu-handshake-watchdog.test.ts` | The GPU handshake watchdog: a silent wedge retires at 15 seconds with the honest reason, an answered handshake stands the backstop down on both outcomes, a crashed lane's respawn re-arms it and re-bases the probing row's counter (the "23s of 12s" report), and shutdown stands it down. |
| `tests/math-text.test.ts` | The technique panels' equation rendering: every registry row renders through the REAL MathText component (KaTeX via react-dom/server), the prose before a fence survives, a currency pair never pairs into bogus math (the Pandoc fence rule), and a malformed segment falls back to its literal source. |
| `tests/session-fixes.test.ts` | The field-report regressions: the changed-file move (fresh bytes + a fresh SHA-256 in the manifest), the checkpoint reachability gate, the on-disk Restored stamp and the magic-byte ZIP-children refinement. |
| `tests/features.test.ts` | The release-feature suite: the middle-sampled quick hash, the xxHash64 option, the transitive similar clustering, the content-weighted score with the configurable horizon, the per-root includes, the filter-only re-run gate, the perceptual-similarity helper and the squarified treemap layout. |
| `tests/regressions.test.ts` | The engine regressions: the worker core's SHA-256 across every padding class (including the 56–63 mod 64 boundary), the scanner filter grammar (multi-dot extensions, brace exclusions), the export escaping and the mark column, the selector's per-group strategy scoping and the multi-keeper pin semantics, the ProtectFolder contract, the copy-ish word boundaries, the null-digest guard, the match-kind filter dimension, the cached `/regex` probe, the parser unit spellings, the logger ring and the duration formatter. |
| `tests/pipeline-recovery.test.ts` | The strategy categories, the byte-verification survivor waves, the recovery-manifest validation gates, the worker-count gate and the similar-bucket split. |
| `tests/desktop-bridge.test.ts` | The desktop-layer contracts: the eight-algorithm quick-hash registry's facts and hints, the desktop bridge gating and the input-root OS-path derivation, the native move's checksum-verified manifest (the four-block digest over the native fields), the dry-run's zero side effects, and the native restore's idempotency + emptied-artifacts cleanup. |
| `tests/selection-settings.test.ts` | The strategy-aware Select-all contract, the KeepPriorityFolder root priority, the ProtectFolder empty-root guard, the interface settings schema and the toast-duration table. |
| `tests/keepers.test.ts` | The keeper-set contracts: KeepersFor semantics, the strategy-surface agreement, the brace alternation, the logger Seq and the ZIP timestamp. |
| `tests/pickers.test.ts` | The multi-pick picker grammar (the brace-aware split, the leaf expansion, the untick round-trip), the size-field unit decomposition and the picker registries. |
| `tests/pwa-assets.test.ts` | The PWA + SEO asset contracts: the service worker's version-tracked cache stamp, the precache list's manifest icons and public routes, and the sitemap's route listing. |
| `tests/crypto.test.ts` | The FIPS 180-4 SHA-256 vectors (including the million-'a' stream), CRC32 and FNV-1a. |
| `tests/engine.test.ts`, `tests/scanner.test.ts`, `tests/utils.test.ts`, `tests/zip.test.ts` | The engine stages, the scanner, the formatters and the ZIP writer (cross-checked against Python's `zipfile`). |

```{mermaid}
flowchart LR
    T["tests/<br/>the vitest suites"] --> E["The engine contracts<br/>crypto · scanner · engine · zip"]
    T --> P["The pipeline lanes<br/>hash-pool · gpu-* · organizer-pool"]
    T --> U["The UI guards<br/>ui-guards · math-text · features"]
    T --> D["The desktop bridge<br/>desktop-bridge · session-fixes"]
    P --> CI["The CI gate<br/>lint + typecheck + the full suite<br/>before every release"]
    E --> CI
    U --> CI
    D --> CI
    style T fill:#0f7b6c,color:#fff
    style CI fill:#059669,color:#fff
```

## The guides worth starting from

| Path | What it documents |
| --- | --- |
| `docs/guide/desktop.md` | The desktop guide: the shell, the desktop shell settings (`dupexam-desktop.json`), the OS bridges, the launcher scripts, the installers and the release checksums. |
| `docs/guide/scanning.md` | The Scan tab — roots, criteria, the stages, the checkpoint resume and the web-build desktop recommendation. |
| `docs/guide/results.md` | The five view modes, the tick/cross model, the table's tree indents and every surface's interactions. |
