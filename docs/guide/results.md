# Results

```{admonition} TL;DR
:class: tip
What the Results view shows: the tick/cross keeper model, the six-cluster ribbon toolbar, five view modes (the virtualized table, group cards, the lazy thumbnail gallery, biggest wins, and the beginner overview) over one shared filter pipeline, and the eight export formats with their Selection (N) / All visible scope toggle. The 0–100 matching score decomposes into five weighted components (name 0.35, size 0.30, extension 0.15, time 0.10, image dHash 0.10) with a why-did-these-match tooltip, and the Filters popover stacks six one-click recipes, the three match kinds, and the size, score, extension and root fields. Read it for the sortable columns, the keyboard row navigation, the group-detail diff preview, the 80-node wasted-by-folder treemap, and the pruning that follows a disposition.
```

{guilabel} What the Results view shows: groups, members, the matching score, and every filter — in five view modes (the table, the group cards, the thumbnail gallery, the biggest-wins list and the beginner overview) — plus the tick/cross keeper model, the eight exporters and the wasted-by-folder map.

## The tick / cross model

Every member row carries one mark, and the mark IS the meaning:

| Mark | State | What it means | Who sets it |
| --- | --- | --- | --- |
| ✓ tick (green) | keeper | This copy is protected — no bulk select, no pattern select and no plain click ever put a cross on it. | You (the keeper cell), a strategy application, the preview pin, or Select-duplicates. |
| ✗ cross (red) | selected | This copy joins the next Move / Trash / Delete. | You (a row click, Space, the Select buttons), a strategy, Select-duplicates. |
| (no mark) | neutral | Neither kept nor picked — every group starts here. | — |

```mermaid
stateDiagram-v2
    [*] --> Neutral : scan completes
    Neutral --> Cross : click / Space / bulk select<br/>(never a ticked row)
    Cross --> Neutral : click again / Clear
    Neutral --> Tick : keeper cell / strategy pin
    Cross --> Tick : keeper cell (the cross falls off)
    Tick --> Neutral : keeper cell again
    Tick --> Tick : a tick is terminal protection —<br/>selects bounce off it
```

The two live chips in the ribbon (`N picked · size` and `N kept`) are the running totals of exactly these two sets — the dispositions act on the crosses, never the ticks.

## The ribbon toolbar

One IDE-style ribbon, left to right:

| Cluster | Controls | Notes |
| --- | --- | --- |
| Search + Filters | The query box (plain text or `/regex`), the **Filters** popover | The popover stacks the quick recipes, the **match-kind** segmented control, the size band, the similar-score floor, the extension and root fields, and the reset — one panel instead of a loose button strip. An active-count badge on the trigger names how many constraints ride the rows. |
| View switcher | Five icon buttons: Table, Cards, Gallery, Biggest wins, Overview | The pick persists (`dupexam.results.viewMode`) and is reachable from the View ▸ Results view submenu and the command palette (`Results view: …`). The **Grouped** toggle beside it applies to the table mode. |
| Keeper strategy | The strategy picker + **Select duplicates** | The picker applies a strategy through the confirm flow (a cancelled confirm changes nothing); **Select duplicates** ticks each group's strategy keeper and crosses every other visible member. |
| Selection utilities | Invert (⇅), Undo (↺), Clear (✕) — icon-only | Invert never crosses a ticked row; Undo pops the last bulk change (Ctrl+Z); Clear empties both sets (undoable from its toast). |
| Dispositions | Move · Trash · Delete — one joined cluster | Each opens its wizard; disabled with no selection. |
| Export | The format dropdown + the scope toggle | Selection (N) or All visible — the scope is explicit, never silent. |

## The five view modes

```mermaid
flowchart LR
    F[One filter pipeline] --> T[Table<br/>the precision rows]
    F --> C[Cards<br/>one per group]
    F --> G[Gallery<br/>thumbnails]
    F --> W[Biggest wins<br/>the reclaimable ranking]
    F --> D[Overview<br/>the beginner dashboard]
    T --> S[One tick / cross state]
    C --> S
    G --> S
    W --> S
    D --> S
    style F fill:#0f7b6c,color:#fff
    style S fill:#0f7b6c,color:#fff
```

| Mode | What it renders | Best for |
| --- | --- | --- |
| **Table** | The virtualized grouped/flat rows — the sortable header, the focus ring, Space/Enter keys; grouped member rows indent under their group head through a full-height vertical rail plus a wide branch elbow, sit on the plain page background with slightly softened text, while the group head carries the primary-tinted surface, an accent bar on its left edge and medium weight — the two levels read apart at a glance. | The precision pass: sorting, keyboard walks, dense review. |
| **Cards** | One collapsible card per group (windowed by variable heights, inset 16 px from both viewport edges with a 12 px gap between consecutive cards — the borders never touch); the header carries the counts, sample, kind, wasted; pinned members float their card to the top; a collapsed card shows the dashed “N members hidden” note with breathing room above and below it. | Reading groups one at a time, comparing inside a card. |
| **Gallery** | A thumbnail-strip card per group — up to 12 tiles per card, resolved lazily (an IntersectionObserver loads each file only as it scrolls into view). Images decode **off the main thread** (`createImageBitmap` → a 192×192 cover-cropped JPEG), so scrolling never waits on a multi-megapixel picture; videos render a **captured first frame** (the offscreen seek-and-draw poster with a play glyph), and a video whose frame cannot be captured — an undecodable codec, a vanished file, or a first frame that decodes to a uniform black/gray slate — renders the **video glyph tile instead** (an icon, never a blank or grayish square; the capture probes an 8×8 luminance grid and rejects flat frames by design). Every other type renders its typed glyph tile (no bytes fetched at all). Each tile carries a loading phase (the spinner) and a glyph fallback — never a blank or a frozen scroll — and the tick/cross badge sits on each corner with a right-click menu (open file, reveal, copy, tick, select). | Photo and media libraries — you judge duplicates with your eyes. |
| **Biggest wins** | One ranked row per group by reclaimable bytes — a proportional bar, the plain-language “N copies · each X — cleaning this frees Y” line, the tick/cross aggregates (`3✓ 2✗`), a **Select** button and the full right-click menu per row; the header names what cleaning the top ten frees. | Beginners and tidy-up drives: the few groups worth acting on first. |
| **Overview** | The beginner dashboard — four totals cards (duplicate files, wasted bytes, exact vs. similar, the largest group), the where-the-waste-lives folder bars, the duplicates-by-size-band breakdown, and a numbered what-to-do-next card wired to the app’s own actions (browse strategies, select duplicates, move). | First-time users and a quick answer to “how bad is it?” | The dashboard also carries the 12-week duplicate heatmap (the WHEN of the duplication, with a high-contrast pattern channel so the read survives every color-vision deficiency) and the Visible-groups / Visible-members totals-scope toggle above the cards.

All five read the one filter pipeline and the one tick/cross state — switching modes never loses your selection or your marks. A stored mode from an older build falls back to the table.

## Grouped and flat rows (the table mode)

The Results tab (`Ctrl+2`) has two row modes, toggled from the Grouped toggle, the View menu, or `Alt+G`. **Grouped** shows one header row per duplicate group (member count, file size, wasted bytes, score, the truncated SHA-256, and kind) with its members underneath — the head sits on the primary-tinted surface with an accent bar on its left edge and medium weight, and each member row indents deep under it on the plain page background through a tree guide (a full-height vertical rail that ties the group's members into one column, plus a wide elbow branching into each member's path), so the files read as items INSIDE their group; **Flat** shows every duplicate file as one row (no indent, one level). The column headers are sort buttons (path, size, match — click to toggle ascending/descending; the header renders only where sorting applies). The header grid and the rows share one column template, so the columns always align, and the row height follows the density setting (compact 28 / default 34 / relaxed 42). The tick/cross cell leads every row; double-click expands a group (or selects the member, per Settings → Behavior). The table is virtualized: only the visible window of rows exists in the DOM, so a large real result scrolls at full frame rate.

### The columns

| Column | Grouped view | Flat view | Sortable |
| --- | --- | --- | --- |
| Tick/cross + pin | The keeper mark cell, the pin. | The keeper mark cell, the pin. | — |
| Path | The first member's path as the group's sample. | Every file's full path. | Yes |
| Size | The per-copy byte size (identical inside an exact group). | Per file. | Yes |
| Modified | — (hover the row for the group stats). | The file's mtime. | — |
| Score | 100 for exact groups; the blend for similar groups. | Per-file score inside similar groups. | Yes |
| SHA-256 | The group's truncated digest (hover for the full value). | Per file. | — |

## Keyboard navigation over the table

The table is a focusable grid: click any row (or `Tab` to it) and the arrow keys take over.

| Key | Action |
| --- | --- |
| `ArrowUp` / `ArrowDown` | Move the focus ring one row; the view scrolls to keep it visible. |
| `M` / `T` / `D` / `K` | The quick-disposition hotkeys over the Results tab — Move, Trash, Delete, and Keep (tick the keeper) on the current selection |
| `Alt+G` | Toggle grouped / flat rows |
| `Space` | Toggle the focused row — cross a member (never a ticked one), expand or collapse a group head. |
| `Enter` | Open the focused group's detail card. |
| `Shift+ArrowUp/Down` | Extend the selection from the anchor row along the on-screen order. |

## The group-detail card

`Enter` on a focused group — or the ⓘ button on its header row, card or wins strip — opens the group-detail card: a right-hand side panel over the targeted group with one row per member. Each row carries the tick/cross cell, the path, the **mtime sparkline** tick (each member's modification time as a proportional tick over the group's min…max window, so the age spread reads at a glance), a diff-pick toggle, and the **reveal** button (open the containing folder in the OS file manager on the desktop build; the folder path lands on the clipboard in the browser). Pick two members and a read-only **diff preview** appears beneath the list — size identity, SHA-256 identity, the day delta, and the identity strip (solid when the pair is hash-identical, hatched when it differs). The footer carries **Copy paths** (every member's path to the clipboard). One `Esc` press closes the card (an Escape inside a text field belongs to the field first). Picking two members of the same group also arms the dedicated split view — the side-by-side line diff for decodable text and the image slider overlay for near-duplicate images.

## The matching score column

Every row carries a 0–100 **Match** score. Exact byte-identical duplicates are always 100. Fuzzy similar sets — enabled in the scan criteria — are scored by the SimilarAnalyzer from name similarity, size proximity, modification-time proximity (over the configured horizon), extension match, and — for image files — a perceptual dHash. Content-derived signals outweigh the file name in the blend, and pairs cluster transitively: three edited variants of one photo arrive as a single group. Hover the SHA-256 cell of a similar group's header row for the **why did these match?** tooltip — it decomposes the score into each component's raw and weighted contribution.

### Score components

| Component | Signal | Weight |
| --- | --- | --- |
| Name | The Jaccard/Levenshtein blend — whichever similarity wins. | 0.35 |
| Size | Byte-size proximity (1 − the relative size gap). | 0.30 |
| Time | mtime proximity over the horizon setting (default 180 days). | 0.10 |
| Extension | An exact extension match. | 0.15 |
| Image | Perceptual dHash similarity — image pairs only. | 0.10 |

Non-image pairs carry no perceptual component, so the four text signals renormalize over the full 0–100 scale — a pair of documents never hits a flat ceiling just for not being pictures.

## Filters

The Filters popover (and the search box) work together: path search (substring or `/regex` after a leading slash — a malformed pattern degrades to plain text with an inline notice), the match kind, minimum score, extension, root, size bucket, and explicit min/max size. The query refilters at typing cadence (150 ms after the last keystroke), so the table does not re-window on every character.

### Match kind

| Kind | What passes |
| --- | --- |
| All | Every member — exact duplicates and similar near-matches. |
| Exact | Byte-identical members only (score 100). |
| Similar | The fuzzy near-matches only (score below 100). |

### Filter recipes

The popover's one-click recipe chips each apply their preset patch over a **reset** filter, so a lingering query can never hide the preset's own rows:

| Recipe | What it filters |
| --- | --- |
| Similar only | The fuzzy near-matches only (the Kind = Similar patch). |
| Exact only | The byte-identical members only (the Kind = Exact patch). |
| Large first | Duplicate members in the 1–100 MB band — the big reclaimable ones first. |
| Small files | Duplicates at or above 1 KB (the sub-1 KB noise drops out). |
| Giants | Duplicates at or above 1 GB. |
| Everything | No filter at all — every group member, the one-click reset. |

## Sorting and selection

Click any column header to sort (click again to flip direction). Selection is click-per-row (a plain click never crosses a tick), or strategy-driven; selected rows highlight with the accent color and keepers with the success color. `Ctrl+A` (and **Select duplicates**) tick each group's strategy keeper and cross every other visible member — the button names the active technique and the picker beside it switches the strategy; `Shift+ArrowUp/Down` extends the selection from the anchor row along the on-screen order; `Shift+click` ranges over the same visual order. Right-click any row, group header, card, wins strip or gallery tile for the context actions: select or keep the file, pin it, select the whole group, **open its containing folder**, or copy its path, name, or SHA-256 to the clipboard. Double-click behavior follows the Behavior setting (expand group or toggle selection).

**Clear clears everything.** The **Clear** button on the ribbon (and Edit ▸ Clear selection) clears the crosses AND every tick in one move — the toast's **Undo** restores both, so a stray click never costs an afternoon of hand-marked keepers.

## The out-of-date board — the proceed-or-re-scan modal

A restore, an organization or a disposition moves files on disk, and the scan's rows can silently drift from that new reality: a row may point at a file that already moved away. The board says so — the **"The tree changed after this scan"** banner — and from that moment every file-touching action (move, trash, delete — from the ribbon, a context menu or the overview) opens ONE modal instead of acting straight away:

> **The results are out of date — proceed anyway?**
> …the selected rows may point at files that already moved away. Acting on them can move, trash or delete the wrong files.
> **[Re-scan first]** **[Proceed anyway]**

```{mermaid}
flowchart TB
  A["A disposition is requested<br/>(move / trash / delete)"] --> B{"Is the board out of date?<br/>(the tree epoch moved since the scan)"}
  B -- "No — fresh" --> C["The wizard opens directly"]
  B -- "Yes — stale" --> D["The proceed-or-re-scan modal"]
  D -- "Re-scan first" --> E["Back to the Scan tab —<br/>a fresh board replaces the rows"]
  D -- "Proceed anyway" --> F["The wizard opens —<br/>each file is still checked before it acts,<br/>and a moved file fails its check<br/>and lands in the report, not in the wrong folder"]
```

| Board state | What the disposition gets |
| --- | --- |
| Fresh (the tree epoch matches the scan) | The wizard opens directly — no extra clicks. |
| Out of date (a restore, an organization or a disposition moved files since) | The proceed-or-re-scan modal. Proceeding keeps the per-file guards (existence + size + digest checks); refusing lands on the Scan tab with a hint to re-run. |
| In-flight scan | The Results tab is locked entirely — see the Scan guide's "What stays locked while a scan runs". |

The same guard covers the Smart Organizer's organize run in mirrored form: **The analysis is out of date — proceed anyway?** with **Re-analyze first** / **Proceed anyway** (every file still verified before it moves).

## Wasted by folder

The Tools ▸ Wasted by folder… dialog renders the squarified treemap: each folder's box sized by its share of the wasted bytes, capped at 80 nodes with the smaller-folder tail folded into one aggregate node, and a top-10 table beneath the canvas. The dialog always aggregates the whole scan; the Overview view mode carries the filtered per-folder bars for the current surface.

## The dispositions from the ribbon

**Move**, **Trash**, and **Delete** open their wizards (see [Dispositions](dispositions.md)). Every wizard carries a **Dry run** toggle — the exact destination paths render without touching a file — and once an operation runs, a live progress bar with the current file and a **Cancel the rest** button (the operation stops at the next file) replaces guesswork with narration. While an operation runs, the wizard's own Cancel and the Escape key arm the cancel probe instead of closing the dialog and orphaning the run.

## Exporting

Export from the Edit menu (**Edit ▸ Export results ▸** — the eight-format submenu) or the ribbon's Export dropdown in any of the eight formats: CSV, JSON, HTML, Markdown, SQL, TSV, XML, and log. The same Edit area also carries the standalone HTML report (self-contained, offline, a path filter), the SQLite export (a `.sql` companion + the `.sqlite` container), the session-snapshot save/load (a `.dupexam-session` review copy), and the signed audit export (the operation history with an ECDSA signature). Every export embeds the app version and the scan criteria as leading comment lines, and every tabular format now carries a **mark** column — `keeper` (a tick) or `selected` (a cross) per row — so a file that leaves the workbench still names the conditions that produced it and the marks you had made. When a selection exists, an explicit **Selection (N) / All visible** scope toggle sits beside the format picker — the export follows it: Selection (N) writes exactly the picked members, All visible writes every row that passes the current filter regardless of the selection. The menu submenu and every item inside it disable until a scan produced rows. The exporters live in `src/lib/dupexam/results.ts` alongside the filters, the size buckets, the match-kind dimension and the cached regex query handling.

## The clean-tree card (a scan that found nothing)

A scan that completes with zero duplicate groups lands on a dedicated card, not the first-run welcome: the check glyph, the headline — *No duplicates found among N scanned files* — and the guidance line (adjust the size bounds or enable similar matching, then run another scan). Below the guidance the **Scan statistics (read-only)** block keeps the run's honest final figures on screen: files scanned, bytes scanned, roots granted, the bytes read while hashing, the GPU-served quick checksums, the digest-cache hits, and the duration — plus the "Filtered by the criteria" row, whose wrapped note explains every file the walker saw but the criteria rejected (hidden, zero-byte, size, extension or pattern) — all rendered from the settled state, no control touches them. Two affordances sit under the card:

| Affordance | What it does |
| --- | --- |
| **Copy the summary** | The full row set plus the headline and the guidance text, on the clipboard in one click — a standalone record for a chat, an issue report or a note |
| **Show the summary** | The same rows in a dialog, alongside the criteria that produced them (min/max size, extensions, byte verification, similar matching with its score floor), with its own copy button |

One source builds all three surfaces (the card, the dialog and the clipboard text), so they can never disagree. An interrupted scan (cancelled or errored) names its partial state instead — these files are parked, not a clean result.
