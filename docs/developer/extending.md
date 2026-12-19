# Extending DupeXam

```{admonition} TL;DR
:class: tip
How to extend DupeXam at each known depth: the module graph (surfaces over the split store over the lib modules over the worker) sets where every extension lands. The page walks the recipes — adding a keeper strategy to STRATEGIES in selector.ts, an export format in results.ts, a theme in themes.ts plus the matching globals.css block, a settings key in settings.ts plus a dialog row, a view, and a new hash-worker job mode — each naming the exact files and what updates automatically, since the menus, the palette, and the pickers all read the registries. Read it before changing the engine or the chrome.
```

The application is modular by design: the engine lives in `src/lib/dupexam/` as independent TypeScript modules, and the IDE chrome lives in `src/components/dupexam/` on top of the split React context store.

## The module graph

```mermaid
flowchart TB
    UI[src/components/dupexam<br/>the surfaces] --> STATE[ide-state + ide-types<br/>the store]
    STATE --> ACTIONS[ide-actions / ide-scan / ide-mutations]
    ACTIONS --> LIB[src/lib/dupexam]
    LIB --> CORE[scanner / pipeline / executor<br/>selector / results]
    CORE --> LOW[crypto / zip / storage / fs-compat<br/>logger / worker-core]
    LOW --> W[hash-worker.worker.ts<br/>the module worker]
    style STATE fill:#0f7b6c,color:#fff
    style LIB fill:#059669,color:#fff
```

Every extension lands at a known depth: a new surface reads the store, a new action joins the actions map, a new engine pass joins the lib layer, and only byte-level primitives belong in the worker.

## Where each extension lands

| Extension | Files touched | What updates automatically | What to test |
| --- | --- | --- | --- |
| Keeper strategy | `src/lib/dupexam/selector.ts` (`STRATEGIES` + `PickKeeper`) | Selection menu, Strategies modal, command palette, settings default picker | `tests/keepers.test.ts`, `tests/pickers.test.ts` |
| Export format | `src/lib/dupexam/results.ts` (`ExportFormat` + `payloads`) | Results export picker, metadata header | `tests/utils.test.ts` (serialization parity) |
| Theme | `src/lib/dupexam/themes.ts` + the matching block in `src/app/globals.css` | Theme picker, boot script fallback pair | `tests/features.test.ts` (theme registry) |
| Settings key | `src/lib/dupexam/settings.ts` + a row in `settings-dialog.tsx` | Persistence, deep merge, import/export | `tests/selection-settings.test.ts` |
| Organizer technique | `src/lib/dupexam/organizer.ts` (`TECHNIQUES` registry) | Technique picker, detail panel, presets | `tests/organizer.test.ts` (registry routing) |
| Worker job mode | `HashJob` union + `worker-core.ts` + the pipeline call | Crash drains, liveness watchdog, lane sizing | `tests/hash-pool.test.ts` |
| Workspace view | The tab set in `src/app/ide/page.tsx` + the view body | `Ctrl+N` hotkeys, tab close/restore | `tests/ui-guards.test.ts` |

The organizer's technique registry is the same shape as the strategy registry: a `TechniqueById()` lookup, a family grouping, and the descriptor fields (`How`, `Detects`, `Output`, `Threshold`, `Min`/`Max`/`Step`) that the detail panel renders — one registry row lights up the picker, the detail panel, and the preview tab's header at once.

```{mermaid}
flowchart LR
    R["The registry row<br/>(selector / results / themes / organizer)"] --> P[The pickers and menus<br/>read the registry]
    R --> D[The detail panels<br/>render the descriptor]
    R --> T["The test suite<br/>covers the contract"]
    P --> S[One addition appears everywhere]
    D --> S
    style R fill:#0f7b6c,color:#fff
    style S fill:#059669,color:#fff
```

## Adding a keeper strategy

Append the entry to `STRATEGIES` in `src/lib/dupexam/selector.ts` (id, label, description, category) and, when the pick rule is not "first member", extend `Selector.PickKeeper` with the comparison. The Selection menu, the Strategies modal, the command palette, and the settings default-strategy picker all read the registry, so one addition appears everywhere.

## Adding an export format

Extend `ExportFormat` and the `payloads` map in `src/lib/dupexam/results.ts`. The Results view export picker lists every entry automatically, and the metadata header (the app version + the scan criteria as leading comment lines) rides along through the shared serialization.

## Adding a theme

Add the definition to `THEMES` in `src/lib/dupexam/themes.ts`, then add the matching `html[data-theme="..."]` block to `src/app/globals.css` with the same token values — the runtime `ThemeToCssVars()` and the pre-paint CSS blocks must agree.

## Adding a settings key

Extend the `Settings` interface and `DefaultSettings()` in `src/lib/dupexam/settings.ts`, then surface it with a row in the matching tab of `src/components/dupexam/settings-dialog.tsx`. Persistence and the deep merge need no extra work.

## Adding a view

Add the id to the workspace tab set and render the view body in the shell's switch. The keyboard `Ctrl+N` hotkeys follow the tab order.

## The hash worker

The worker is a real ES module: `src/lib/dupexam/hash-worker.worker.ts` is loaded through `new Worker(new URL("./hash-worker.worker.ts", import.meta.url), { type: "module" })` (see `CreateHashWorker()` in `hash-worker.ts`). There is no source-string serialization and no string-parsed parity shim — the worker imports its digest cores from `worker-core.ts`, TypeScript checks every line of the worker source, and the constants come from the same module `config.ts` feeds. To add a job mode: extend the `Mode` union in the `HashJob` contract (and its mirror in the worker entry), implement the digest in `worker-core.ts`, and add the pipeline call through `HashPool.Run` — the pool's crash drains and the liveness watchdog cover the new mode with no extra wiring (post the Start/Progress pings from the new digest's chunk loop and the pool guards it exactly like the built-in modes).
