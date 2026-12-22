# Settings reference

```{admonition} TL;DR
:class: tip
Every setting, its shape, and its default: 68 keys across the ten tabs (Appearance 5, Accessibility 11, Interface 7, Behavior 3, Performance 9, Scan 13, Organization 9, Notifications 7, Logs 3, Data 1) plus the four desktop-shell rows that persist to dupexam-desktop.json instead. The dialog is a fixed-height vertical rail whose ten tabs pin to the top, with a flat search matching labels, hints, keywords and tab names; the very first run opens on Appearance and later opens restore the last-used tab. Storage is schema v5 under dupexam.settings.v1, deep-merged over defaults with version-checked import, and the themeId + themeMode pair is coherent by construction.
```

{guilabel} Every setting, its shape, and its default — persisted instantly in `localStorage` under the key `dupexam.settings.v1` (schema v5, deep-merged over defaults; an older file imports with a version warning and the missing sections fill from defaults).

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


The settings dialog opens from the gear button, the View menu, or `Ctrl/⌘ + ,`; it is a fixed-height vertical-rail modal — the tab names sit at a **fixed height pinned to the top** of the rail (the rail never stretches with the modal's height), the content pushes to the top, and only the content column scrolls. **On the very first run** (before the app wizard's done flag exists) the dialog opens on the FIRST tab — Appearance — so a stale remembered tab from an older session never hijacks the first Settings visit; every later open restores the last-used tab (`dupexam.settings.lastTab`). The search strip sits under the title: a **full-width search box** with the magnifier and the Clear chip inside it, the "Current tab only" scope checkbox and the live match count on the line below. The flat search matches the label, the hint, the **keywords** and even the tab name — searching "color" finds the color-blind row, "font" finds the font family and the dyslexia switch — and each result carries its live value chip and tab badge; the jump switches the tab, scrolls the row into view and rings it with a wide accent outline that never touches the text. The Behavior tab's default-strategy picker groups the 21 strategies under their seven category headers, matching the Selection menu and the toolbar picker. The footer keeps Export / Import / Reset on the left and Save (`Ctrl+Enter`) on the right. A corrupted store falls back to defaults, and the schema version lets future releases migrate rather than discard.

```{mermaid}
flowchart TD
    G[The gear button / View menu / Ctrl+comma] --> O[The fixed-height vertical-rail dialog]
    O --> F{First run ever?<br/>the wizard done flag is absent}
    F -- yes --> A[Open on the FIRST tab — Appearance]
    F -- no --> L[Restore the last-used tab<br/>dupexam.settings.lastTab]
    A --> S
    L --> S
    S[The flat search strip<br/>matches label + hint + keywords + tab name] -- a result clicked --> J[The jump: switch the tab,<br/>scroll the row in, ring it for 2 s]
    S -- no query --> R[The vertical rail: 10 tab rows,<br/>active tab = the accent left border]
    R --> C[The content column — the ONLY<br/>scrollable region, with jump chips per section]
    C --> FT["The footer: Export / Import / Reset left,<br/>Save (Ctrl+Enter) right — every change persists instantly"]
    style A fill:#059669,color:#fff
    style J fill:#059669,color:#fff
```

The theme pair (`themeId` + `themeMode`) is **coherent by construction**: picking a palette switches the mode to its family, switching the mode re-points a mismatched palette to the family's default, and the system mode adopts the OS family (an OS flip mid-session follows it). A dark palette rendered without the dark class — or the reverse — cannot occur.

## Appearance

| Key | Shape | Default |
| --- | --- | --- |
| `themeId` | One of the 21 theme ids — chosen from the live swatch grid in Settings → Appearance | `dupexam-light` |
| `themeMode` | light / dark / system | `light` |
| `fontId` | system / mono / serif / rounded | `system` |
| `textScale` | 90–130 (%) | `100` |
| `density` | compact / default / relaxed | `default` |

## Accessibility

| Key | Shape | Default |
| --- | --- | --- |
| `a11y.highContrast` | boolean | `false` |
| `a11y.reduceMotion` | boolean | `false` |
| `a11y.colorBlindMode` | none / deuteranopia / protanopia / tritanopia (SVG `feColorMatrix`) | `none` |
| `a11y.dyslexiaFont` | boolean | `false` |
| `a11y.largeTargets` | boolean (44px minimum) | `false` |
| `a11y.underlineLinks` | boolean | `false` |
| `a11y.readableSpacing` | boolean | `false` |
| `a11y.alignNumbers` | boolean (tabular numerals) | `true` |
| `a11y.muteColors` | boolean | `false` |
| `a11y.focusIndicators` | boolean | `true` |
| `a11y.readingComfort` | boolean | `false` |

## Interface

| Key | Shape | Default |
| --- | --- | --- |
| `ui.menuTooltips` | boolean (the menubar trigger title hints) | `false` |
| `ui.hintTooltips` | boolean — gates EVERY tooltip surface in the workbench through ONE styled layer: the duplicate rows' and gallery tiles' path cards, the toolbar hints, the criteria "?" cards, the badges and the menu-item titles all render through the app's own themed card (a native OS tooltip never shows while it is on; the menu bar's right-cluster hints follow the same switch) | `true` |
| `ui.interfaceLocale` | `en` / `es` / `fr` / `de` — the interface language pack (the menubar, the sidebar and the dialog titles render in this locale) | `en` |
| `ui.clipboardCapacity` | 5 / 10 / 25 | `10` |
| `ui.confirmLogClear` | boolean (a confirmation before the log clears) | `true` |
| `ui.jumpToResults` | boolean (switch to the Results tab when a scan finishes) | `true` |

## Behavior

| Key | Shape | Default |
| --- | --- | --- |
| `behavior.defaultStrategy` | One of the 21 strategy ids — it drives the strategy-aware Select all (the button names the technique) | `KeepNewest` |
| `behavior.doubleClickAction` | Expand / Select | `Expand` |
| `behavior.askBeforeLeaving` | boolean (warn when a scan is running) | `false` |

## Performance

| Key | Shape | Default |
| --- | --- | --- |
| `performance.workerCount` | auto / 1 / 2 / 4 / 8 / 16 / 32 — `auto` starts modest and ramps the live lane count between 1 and 32 while the scan works (the status bar's worker chip shows the live figure); a pinned number holds its lane count for the whole scan | `auto` |
| `performance.batchSize` | UI batch size (500–10000, clamped) | `2000` |
| `performance.largeFileNativeLimit` | Native `crypto.subtle` full-hash limit (1 / 8 / 32 / 128 MB) | `33554432` (32 MB) |
| `performance.hashChunk` | Streaming hash chunk size (1–64 MB, clamped) | `8388608` (8 MB) |
| `performance.quickHashAlgo` | xxhash64 / xxhash32 / xxhash3 / crc32 / md5 / sha1 / sha256 / blake3 — the quick-checksum algorithm; picking one renders its pros/cons subheader (bits · speed · time · commonality · recommendation), and the performance guide's table (see Performance ▸ The digest algorithms) compares all eight | `sha256` |
| `performance.fastIntermediate` | boolean — quick-colliding candidates hash fully under xxHash64 first; only xxHash64-identical sets reach the confirming SHA-256 | `false` |
| `performance.digestCache` | boolean — the persistent digest cache: every computed checksum and SHA-256 is remembered by its file path (validated by size + mtime + the root's disk path), and a re-scan of an unchanged tree reuses them instead of re-reading the bytes; the row also carries the remembered-path count and the Clear button (a confirmation guards it — the next scan re-hashes everything) | `true` |
| `performance.gpuHashing` | auto / off — `auto` probes the machine's WebGPU adapter at scan start and hashes the SHA-256 quick checksums in batched GPU dispatches (one dispatch covers up to 256 files); the fast, full and verify stages always run on the CPU lanes, and a machine without a usable adapter falls back to the CPU lanes (the scan card names the reason in its GPU accelerator panel row) | `auto` |
| `performance.overlapEnumeration` | boolean — the enumeration-overlap streaming quick-hash scheduler: while the directory walk still enumerates, the size-colliding candidates already hash on the same worker pool (the GPU lane serves the SHA-256 quick jobs exactly as the ordinary quick stage would), so the quick stage starts with most of its work already done; a paused scan parks the pump with the walk, a cancel drops its queue with the lanes, and the scan card's pre-hashed row and the completion log name how many landed during the walk | `true` |

## Scan

| Key | Shape | Default |
| --- | --- | --- |
| `scan.minSize` | Size string (the same grammar the sidebar's unit list writes: `0 B`, `512 KB`, `1.5 MB`) | `0 B` |
| `scan.skipHidden` | boolean | `true` |
| `scan.skipZero` | boolean | `false` |
| `scan.similar` | boolean (fuzzy matching) | `false` |
| `scan.scoreMin` | Fuzzy score threshold (0–100, clamped) | `70` |
| `scan.perceptualBias` | The similar-matching blend's perceptual share (0 metadata-led … 100 pixels-led; the blend renormalizes to the same 0-100 scale, text corpora keep a metadata floor) | `50` |
| `scan.timeHorizonDays` | The similar-matching time window in days (1–3650, clamped) | `180` |
| `scan.verifyBytes` | boolean (byte verification ships ON — exact groups compare literally before reporting) | `true` |
| `scan.defaultExclude` | Glob | `{node_modules,.git,.dupexam-trash}` |
| `scan.defaultIncludes` | Glob (empty = everything) | `` (empty) |
| `scan.zipDeflate` | boolean — DEFLATE the copy-export ZIP through the browser's CompressionStream when available; store-only otherwise | `false` |
| `scan.dryRunDefault` | boolean — the disposition wizards open with the dry-run toggle pre-checked | `false` |
| `scan.ephemeralScan` | boolean — skip every persistent write a scan causes: no digest-cache entries, no checkpoints, no session snapshots (the scan itself still works over the granted roots; nothing about the tree is remembered afterwards) | `false` |

## Organization (the Smart Organizer tab)

The seventh tab — the Smart Organizer's knobs. Every threshold the organizer's dialog exposes also lives here as the persistent default (the dialog's slider overrides per run).

| Key | Shape | Default |
| --- | --- | --- |
| `organization.jaccardFloor` | The similarity floor for Textual Fingerprinting and MinHash-LSH Text Signatures (0.10–0.95) | `0.6` |
| `organization.simhashBits` | The Hamming bit ceiling for SimHash Structural Similarity (0–24) | `5` |
| `organization.histogramDistance` | The Bhattacharyya distance ceiling for Image Color Histograms (0.05–0.90) | `0.3` |
| `organization.markovDistance` | The Hellinger distance ceiling for Markov Spectral Profiles (0.05–0.90) | `0.3` |
| `organization.byteSampleKb` | The head bytes the fingerprint lanes read per file (2–64 KB — one sample feeds the entropy, SimHash, Markov, magic-byte and metadata analyses) | `8` |
| `organization.textSampleChars` | The sampled characters the text techniques tokenize (256–16,384) | `4096` |
| `organization.destinationFolder` | The folder inside the granted root the organized trees land in | `_Organized` |
| `organization.conflictPolicy` | suffix / skip / overwrite — what an organized move does on a same-name collision | `suffix` |
| `organization.dryRunDefault` | boolean — the organizer dialog opens with the dry-run toggle pre-checked | `false` |

The full technique-by-technique math (what each threshold means and how it gates the cluster) lives in [the Smart Organizer guide](guide/organizer.md).

## Notifications

| Key | Shape | Default |
| --- | --- | --- |
| `notifications.toasts` | boolean | `true` |
| `ui.toastDuration` | short (2.6s) / normal (5.2s) / long (9s) — the duration segments sit BESIDE the Toasts switch on the Notifications tab's Channels section, one home for the whole card | `normal` |
| `notifications.sound` | boolean | `false` |
| `notifications.soundTheme` | classic / gentle / alert (the WebAudio chime set) | `classic` |
| `notifications.voice` | boolean | `false` |
| `notifications.voiceKind` | browser / female / male | `browser` |
| `notifications.voiceSpeed` | slow / normal / fast | `normal` |

## Logs (the Data tab)

| Key | Shape | Default |
| --- | --- | --- |
| `logs.level` | debug / info / warn / error | `debug` |
| `logs.maxEntries` | Ring-buffer capacity (resizes the live ring immediately) | `5000` |
| `logs.autoscroll` | boolean | `true` |

The Data tab carries the Log section (the level floor, the ring-buffer capacity, autoscroll — the table above), the History section (the operation-history record count, pointing at Tools ▸ Operation history — the records live in IndexedDB on this machine) and the Integrations section — the loopback scan-summary webhook row below (the search index pointed at this row before it existed; it renders now). The Export / Import / Reset actions are not part of the Data tab — they live in the dialog FOOTER, on the left beside the Save button, where they stay reachable from every tab.

| Key | Shape | Default |
| --- | --- | --- |
| `integrations.webhookUrl` | Loopback URL string — one optional POST of the scan summary to a home-lab dashboard when a scan completes (desktop build only; empty = Off; only `http://127.0.0.1`, `http://localhost` or `http://[::1]` URLs are accepted, re-verified at post time — a remote endpoint is refused in the main process, so the summary never leaves the machine) | `` (empty) |

## Desktop (the shell tab)

The Desktop tab is the exception to the localStorage rule: its rows configure the **Electron shell**, not the workbench — they persist to a user-writable `dupexam-desktop.json` through the desktop bridge (`window.dupexamDesktop.getDesktopConfig` / `setDesktopConfig` over the `dupexam:get-desktop-config` / `dupexam:set-desktop-config` IPC channels) and apply at the next launch. In the plain browser the same rows render "Desktop app only" placeholders — the same honest contract the plain web build carries. The rows also join the flat search, so "port", "channel", "gpu" or "angle" finds them from any tab.

| Row | Shape | Default | Applies |
| --- | --- | --- | --- |
| Desktop server port | 1024–65535 (default 3458, auto-incremented when busy; the `DUPEXAM_PORT` env override wins over the file; the saved pick's toast says to restart the app) | `3458` | After an app restart |
| Update channel | stable / beta — read in-app at boot; both channels read the same `latest.yml` feed, beta turns on `allowPrerelease` (pre-release visibility) | `stable` | Next launch |
| GPU fallback | boolean — disables hardware acceleration entirely (software rendering, the most compatible fallback for broken drivers) | `off` | Next launch |
| ANGLE backend | default / GL / D3D11 / Vulkan / SwiftShader (`use-angle`); ignored while software rendering is on | `default` | Next launch |

The config file is read at boot in a fixed candidate order — the user-data copy first, then a copy next to the executable, then the resources directory — so a portable build can carry its own config; the Settings dialog always writes the user-data copy (no elevation needed). See the [desktop guide](guide/desktop.md) for the boot flow and the installers.

## Notes on the dialog's layout

- **The footer layout**: Export / Import / Reset sit on the LEFT of the settings footer; the Save (apply & close) button sits on the RIGHT. `Ctrl+Enter` inside the dialog commits Save.
- **The storage note**: the "Stored locally" badge lives once in the dialog header as the subheader.
- **The vertical rail**: the tab list is a fixed left rail and the content scrolls independently beside it, so long tabs (Scan, Appearance) never force the dialog to grow with them.
- **Notifications ▸ Channels** carries the **Chime set** control (Classic / Gentle / Alert — the WebAudio flavor for scan completion and disposition chimes).
- **Appearance ▸ Theme** carries the **custom-theme creator**: eleven color pickers over the token set; Apply saves it to localStorage as "Custom" and it joins the swatch grid until removed.
- **Settings import** version-checks the file: a v1/v2 document merges with a warning naming the schema gap instead of silently filling holes; quota failures on persist surface as a toast.
