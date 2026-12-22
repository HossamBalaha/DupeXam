# Menus reference

```{admonition} TL;DR
:class: tip
Every menu, group and item of the eight-menu menubar — File, Edit, Selection, View, Tools, Organize, Window, Help — itemized in order with each item's action and shortcut, including the Selection menu's 21 strategies in their seven category submenus and the Edit menu's eight-format Export results submenu. Beyond the menubar it documents the right quick-actions strip, the sources sidebar, the two-tab output panel, the thirteen status-footer chips, the app-owned workspace context menu, and the twelve command-palette groups from Navigate to Themes. The right-click layer contrasts the desktop and plain-browser behaviors of Open file… and Open containing folder…, and the mid-scan lock explains which items disable while a scan runs.
```

{guilabel} Every menu and menu item, in order — plus the right quick-actions strip, the sources sidebar, the output panel, the status footer, the workspace context menu, and the command palette groups.

```{mermaid}
flowchart LR
  MB[The menubar<br/>eight menus] --> F[File<br/>roots · presets · the scan ·<br/>the app wizard]
  MB --> E[Edit<br/>selection · pattern · copy]
  MB --> S[Selection<br/>the 21 strategies<br/>in seven categories]
  MB --> V[View<br/>tabs · panels · themes]
  MB --> T[Tools<br/>the modals: strategies · recovery ·<br/>operations · log · wasted]
  MB --> O[Organize<br/>the Smart Organizer · cluster preview ·<br/>rule builder · undo]
  MB --> W[Window<br/>layout resets · zoom]
  MB --> H[Help<br/>tour · wizard · docs · repo]
  style MB fill:#059669,color:#fff
```


The menubar carries eight menus — File, Edit, Selection, View, Tools, Organize, Window, Help — between the brand block (logo and the version chip) on the left and the quick-actions strip on the right. Every item carries a lucide icon, and every label flows through the central string table (`src/lib/dupexam/strings.ts`). Items ending in an ellipsis open a further surface; the Help menu's external items open in a new browser tab with `noopener`.

## File

| Item | Opens or does | Shortcut |
| --- | --- | --- |
| Scan setup… | Switches to the Scan tab. | `Ctrl+1` |
| Run the app wizard… | Re-opens the first-run five-step wizard at any time. | — |
| Scan the granted roots | Runs the real scan of the granted roots — disabled mid-scan or with no root granted. | `Ctrl+↵` |
| Pause the scan / Resume the scan | Suspends or continues the running scan (shown mid-scan only). | — |
| Cancel the scan | Asks the themed confirmation first — confirming aborts the running scan at the next item boundary (the checkpoint keeps the walk); shown mid-scan only. | — |
| Operation history… | Opens the operations modal. | — |
| Recovery… | Opens the recovery modal. | — |

## Edit

| Item | Opens or does | Shortcut |
| --- | --- | --- |
| Select by pattern… | Opens the modal host's themed prompt (placeholder `copy\|backup\|*.tmp`) and selects every group member whose name or path matches the substring or glob token — never a keeper-marked file, and the toast names the skipped count. Disabled until a scan produced rows, and locked while a scan runs (the tooltip says so). | `Ctrl+Shift+F` |
| Select copy-ish names | Selects the copy-shaped name variants — never a keeper-marked file. Disabled until a scan produced rows, and locked while a scan runs. | — |
| Select all but the keepers | The strategy-aware select-all — every visible member except the keeper the active strategy keeps per group (and every manual keeper mark); the item's tooltip names the active technique. Disabled until a scan produced rows, and locked while a scan runs. | `Ctrl+Shift+A` |
| Invert selection | Inverts the current selection. Disabled until a scan produced rows, and locked while a scan runs. | — |
| Clear selection | Empties the crosses and the keeper ticks together; the one-click undo toast restores both. Disabled until something is selected, and locked while a scan runs. | — |
| **Export results ▸** (submenu) | The eight-format exporter group: Export CSV… · Export JSON… · Export HTML… · Export MARKDOWN… · Export SQL… · Export TSV… · Export XML… · Export LOG… — writes the selected members when a selection exists, otherwise every row surviving the results filter, with the app version and the scan criteria embedded as leading comment lines. The submenu and every item inside it disable until a scan produced rows. | — |
| Clear the results filter | Empties the whole filter state — the query, the size band, the score floor, the extension and the root. | — |

The mid-scan lock is the UI half of the action-layer guard: the selection, strategy, disposition, preset and checkpoint actions all refuse while a scan runs (the refusal toasts name the lock), and the menu items show the same state instead of surprising the user with it — cancel or pause the scan first.

The Edit menu's Select-all label is static — "Select all but the keepers" — and the ACTIVE STRATEGY rides the item's tooltip (which names the technique the ticks keep for; a baked label garbled ProtectFolder into "Select all but protect a folder"), exactly like the Select-all button and the `Ctrl+A` contract.

## Selection

| Item | Opens or does | Shortcut |
| --- | --- | --- |
| Open the strategies dialog… | Opens the Strategies dialog — the 21 cards grouped by category, the live search, the pinned preview strip and the per-card `?` help. Every card's apply button and the preview's pin tick lock while a scan runs (the same mid-scan lock the Selection menu carries). | — |
| Invert selection | Inverts the current selection. | `Ctrl+Shift+I` |
| Select all but the keepers (the active strategy) | The palette's strategy-aware select-all — every visible member except the active strategy's keeper per group (and every manual keeper mark). | `Ctrl+Shift+A` |
| Clear selection | Empties the crosses and the keeper ticks together; the one-click undo toast restores both. | — |
| *n keepers marked · n selected* | The live count line. | — |
| *Recently applied* (label) | The five most-used strategies above the categories; a strategy applied anywhere (the dialog, the toolbar picker, the palette) refreshes it on the next open. | — |
| *Keep-one strategies (21)* (label) | **Seven category submenus** — By time, By scan order, By location, By size, By name, By nesting, Folder-aware — each item carrying its description as a tooltip; picking one marks the keeper per group and selects the rest, syncs the default strategy everywhere, and offers the one-click undo toast. | — |

`Ctrl+A` anywhere outside a text field selects every visible results member except the strategy keeper per group — the app owns the chord, and the menu items name the active technique.

## View

| Item | Opens or does | Shortcut |
| --- | --- | --- |
| Scan tab | Switches to the Scan tab. | — |
| Results tab | Switches to the Results tab. | — |
| Grouped results (uncheck for flat) | Toggles grouped vs flat rendering in the results table. | — |
| Results view (submenu) | The five results view modes, the active one checkmarked — Table, Group cards, Thumbnail gallery, Biggest wins, Overview. | — |
| Output panel (checkbox) | Toggles the bottom output panel. | `Ctrl+J` |
| Sources sidebar (checkbox) | Toggles the sources sidebar. | `Ctrl+B` |
| Dark mode (checkbox) | Toggles the light/dark theme mode. | `Alt+T` |
| Theme (submenu) | The 21 entries, active checkmarked, **live preview on hover** — leaving without a click restores the saved theme; `Shift+Alt+T` cycles the registry from anywhere. | — |
| Settings… | Opens the settings dialog. | `Ctrl+,` |

## Tools

| Item | Opens or does | Shortcut |
| --- | --- | --- |
| Strategies… | Opens the Strategies dialog. | — |
| Recovery… | Opens the recovery dialog. | — |
| Operation history… | Opens the operations modal. | — |
| Log… | Opens the log dialog. | — |
| Wasted by folder… | Opens the treemap dialog — the squarified folder boxes sized by their share of the current results' wasted bytes, with the top-10 table beneath the canvas (the whole scan, not the active filter — the Overview view carries the filtered bars). | — |
| Command palette… | Opens the command palette. | `Ctrl+K` |
| Keyboard shortcuts | Opens the shortcuts dialog. | — |
| Show the guided tour | Restarts the eight-step spotlight tour. | — |

## Organize

The sixth menu — the Smart Organizer. One entry point opens the organizer workspace tab with its own technique picker (the per-technique submenus opened the same surface anyway, and they refused to open without a granted root); the analysis (a read-only enumeration + the fingerprint pass for the content techniques) runs first and nothing moves until you press Organize on a previewed plan.

| Item | Opens or does | Reads bytes? |
| --- | --- | --- |
| The Smart Organizer… | Opens the organizer workspace tab — eighteen deterministic techniques in one picker (By Type, By Date, By Content, By Pattern), each auto-explaining how it works, what it detects and what the output is; the analysis opens the cluster preview so you see what lands together before anything moves. No granted root needed to open. | on analyze |
| Cluster Preview… | The fourth tab — the last analysis's clusters listed like the Results tab (enabled after an analysis runs): per-file click opens the preview drawer (metadata + the head bytes as an image/text/hex view) and the per-row compare icon renders the same-cluster pair diff. | — |
| Rule Builder… | Opens the visual rule builder: ordered rules of extensions, substrings, regexes, size bands and true formats → folders; the saved sets run through the organizer. | No |
| Undo Last Organization | Replays the newest unrestored organizer manifest — every file returns to its exact original path, idempotently (already-restored files report and skip); a fully restored one never replays. | — |

The eighteen techniques (each a row in the organizer's own picker, grouped by family):

| Family | Technique | One-liner |
| --- | --- | --- |
| By Type | By Extension / By Magic Bytes | The claimed type; or the TRUE format from a 58-signature (plus 19 ZIP child labels), evidence-ranked dictionary (ZIP children refine by extension — a `.docx` lands under Word documents; the `.iso` signature at 0x8001 is probed on demand). |
| By Date | Creation / Modification / EXIF-Media | The `YYYY/MM/DD` hierarchies; the media date parses EXIF, ID3, MP4 `mvhd` and PDF `/CreationDate` — the MP4 `moov` and PDF `/Info` blocks (both file-tail structures) get 64 KB tail probes. |
| By Content | Jaccard · Metadata · Entropy · SimHash · Color histograms · MinHash-LSH · Markov | The seven fingerprint clusters — the formulas render as inline $LaTeX$ in the technique panel ($J(A,B)$, $H = -\sum_i p_i \log_2 p_i$, the Hamming popcount, the Bhattacharyya root, the LSH band curve, the Hellinger form). |
| By Pattern | Regex / Rule Builder | Your regex's first capture group; your saved rule sets. |


The same entries surface in the mobile hamburger menu (the menubar hides below `md`), in the command palette's **Organize** group, and on the quick-actions strip's organizer button. The technique math lives in [the Smart Organizer guide](../guide/organizer.md).

## Window

| Item | Opens or does | Shortcut |
| --- | --- | --- |
| Sources sidebar (checkbox) | Toggles the sources sidebar. | — |
| Output panel (checkbox) | Toggles the bottom output panel. | — |
| Reset the layout (sizes, panels, tab) | Restores the default sizes, panels and workspace tab. | — |
| Keyboard shortcuts… | Opens the shortcuts dialog. | `?` |

## Help

| Item | Opens or does | Shortcut |
| --- | --- | --- |
| *Getting started* (label) | The wizard, tour, the test-corpus rehearsal and the shortcuts group below. | — |
| Run the app wizard | Re-opens the first-run app wizard. | — |
| Show the guided tour | Restarts the spotlight guided tour. | — |
| Rehearse safely with the test corpus… | Opens the test-corpus walkthrough dialog — the `python3 scripts/MakeTestCorpus.py` command (copyable), the SampleLibrary folder to grant, the criteria to set (Min size 0 B) and the ground-truth verification steps. | — |
| Keyboard shortcuts | Opens the shortcuts dialog. | — |
| Read the docs | Opens the documentation (https://dupexam.readthedocs.io/) in a new tab. | — |
| View on GitHub | Opens the repository (https://github.com/HossamBalaha/DupeXam) in a new tab. | — |
| View releases | Opens the repository's releases page — the label carries the current version. | — |
| Support The Project ☕ | Opens the support dialog — the coffee QR (scannable from a phone) and the link to the optional Buy Me A Coffee page; the same QR lives in the site footer and the README. | — |
| About the author | Opens the author's site (https://hossambalaha.github.io/) in a new tab. | — |
| About DupeXam | Opens the about dialog. | — |

The dispositions do not live on the menubar: Move, Trash, and Delete run from the Results toolbar once a selection exists, and recovery opens from Tools ▸ Recovery….

## The right quick-actions strip

The Scan button — runs the real scan of the granted roots, shows the live scan phase in its label while a scan runs, and disables itself mid-scan or when no root is granted — then the Hint-wrapped icon buttons for Operations history, Recovery, Strategies, the Log, the command palette (`Ctrl+K`), the shortcuts, the output panel (`Ctrl+J`) and the sidebar (`Ctrl+B`), the grouped theme dropdown (light/dark families with live accent swatches plus a "More settings…" row), the Settings gear, and the live roots/selection chips. Below `md` the mobile hamburger routes every quick action through one dropdown.

## The sources sidebar

The resizable left column (persisted width, `Ctrl+B`): the **Folder roots** header with the Refresh-all button, the **Clear** button (removes every granted root at once behind a confirmation naming the scanned results that leave with them) and the + Add grant (its icon becomes a spinner while a folder grant is loading), one chip per root (the provider tag, the per-root refresh, the remove button), the **loading row** (`role="status"`, a spinner + the label naming the folder being staged — shown across the whole pick → stage span of a grant, while the Add / Refresh / Scan controls and the drop target disable), the scan presets, and the criteria card (min/max size, extensions, exclude, includes, similar matching with the score floor and the Time horizon, byte verification) with the run controls. After an interrupted scan the checkpoint offer (Load the checkpoint / discard) appears at the top of the card — but only while the checkpoint's roots are still reachable (granted now, or restorable from the saved session snapshot); an unreachable checkpoint never surfaces (it is discarded at boot). The sidebar collapses with `Ctrl+B`, freeing the workspace.

## The bottom panel

Two tabs — **Log** (the ring-buffer logger output with level floors, autoscroll, search and the TXT/CSV/JSON exports) and **Operations** (the operation history with mode, volume, and recoverability state, and the Export CSV button). The panel opens and closes with `Ctrl+J` and resizes by dragging its pointer gutter; the height persists in `localStorage` as `dupexam.layout.bottom.height`.

## The status footer

Chips, left to right: the **scan phase** (with per-stage detail on hover), **files enumerated** (the kept count — the "Filtered by criteria" row on the scan card names how many the walker saw and the criteria rejected), **duplicate groups**, **reclaimable bytes**, **selected members** and **keeper members**, the **scan rate** (bytes and files/s while scanning), the **GPU accelerator** (the label it engaged with — a GPU lane hashing quick checksums; absent on the plain-browser path), the **hash worker count**, the **root count**, the **File System Access API availability** (success tone in Chromium, warning elsewhere), and the **app version**.

## The workspace context menu

`Ctrl+A` selects every visible results member except the strategy keeper per group (the browser's select-all is disabled outside text fields — inside text entry the native behavior stays). The native right-click menu is suppressed across the workbench outside text entry; right-clicking the workspace opens the app-owned menu instead — Go to the Scan tab, Go to the Results tab, Select all but the keepers, Invert the selection, Clear the selection, Copy the selected paths, the command palette, and Settings. The results rows, group heads, folder roots and log lines carry their own Radix context menus, which take precedence over the workspace menu on their targets.

## The command palette

`Ctrl+K` opens the fuzzy list; type to filter by substring, arrows to move, `Enter` to run, `Esc` to close. Groups:

| Group | Commands |
| --- | --- |
| Navigate | Go to Scan / Results. |
| Scan | Run a scan on the granted roots · Pause the running scan · Resume the paused scan · Cancel the running scan. Run is dimmed with a 🔒 glyph while a scan is live. |
| View | Results view: Table / Group cards / Thumbnail gallery / Biggest wins / Overview · Toggle grouped / flat results · Toggle the output panel · Toggle the sources sidebar · Open the wasted-by-folder tree map · Toggle focus mode. |
| Dialogs | Open the strategies dialog · Open the recovery dialog · Open the operation history · Open the log dialog. |
| App | Open settings · Show keyboard shortcuts · About DupeXam · Toggle light / dark mode. |
| Help | Run the app wizard · Show the guided tour · Rehearse safely with the test corpus · Open the documentation · View the GitHub repository. |
| Selection | Select all but the keepers (the active strategy) · Invert selection · Clear selection · Select copy-ish names · Undo the last selection change · Reset the results filter. The first four dim with the 🔒 glyph while a scan runs. |
| Data | Clear the clipboard history · Export the operation history as CSV · Export the findings as the standalone HTML report · Export the scan metadata as SQLite (SQL + container) · Export the signed audit export · Save a session snapshot · Load a session snapshot. |
| Scan presets | Run saved scan “…” — one dynamic entry per saved scan preset. Dimmed with the 🔒 glyph while a scan runs (a preset rewrites the criteria and starts a scan). |
| Strategies | Strategy: … — one entry per registry strategy (21). Dimmed with the 🔒 glyph while a scan runs. |
| Organize | Open the Smart Organizer tab · Open the cluster preview · Open the visual rule builder · Undo the last organization |
| Themes | Theme: … — one entry per theme (21). |

## The right-click layer

Context menus on results member rows (select/keeper/pin/copy path/name/hash/filter-to-name/**open file**/open containing folder/move/trash), group head rows (expand/select-all/toggle keepers/copy paths/SHA-256/per-group export/open the detail card), folder-root cards (copy name/filter-to-root/grant another/scan/remove — the per-root refresh is the button on the chip) and every log line (copy line/copy message). The native browser menu never appears on those targets.

| Action | Desktop build | Plain browser |
| --- | --- | --- |
| **Open file…** (member rows, the gallery tiles, the detail card's per-member open glyph) | Opens the file with the OS default application for its type — the image viewer, the PDF reader, the media player the OS maps to the extension. | Opens the file's own bytes in a new browser tab through a blob URL — images, PDFs and text render; other types download. |
| **Open containing folder…** | Reveals the file in the OS file manager with the entry preselected. | Copies the containing folder path to the clipboard (a web page cannot open the OS file manager). |

Both actions sit in the menu's reveal block, "Open file…" directly above "Open containing folder…", and both degrade honestly — a refused open (the file vanished, the popup blocker stopped the tab) names itself in a toast.
