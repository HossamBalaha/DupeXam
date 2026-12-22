# Scanning

```{admonition} TL;DR
:class: tip
How to scan in the IDE: grant roots through + Add, drag-and-drop (the whole workspace is a drop zone), or the directory input; set the criteria — a ten-row table (every row headed by its own icon: the ruler for min size, the scale for max, the package for extensions, the crossed file for excludes, the search for includes, the eye-off for hidden, the eraser for zero-byte, the sparkles for similar, the gauge for the score floor, the calendar for the time horizon, the scan for byte verification) covering min/max size, extension groups, exclude and include patterns, skip hidden and zero-byte, similar matching with the score floor and time horizon, and byte verification — then run the staged pipeline that verifies bytes, never names. The pipeline table documents all eight stages from enumeration and size grouping through the quick checksum (eight algorithm choices), the optional fast tier, the full SHA-256, byte verification and similar matching, watched by a liveness watchdog that abandons a job only after two minutes of zero progress. Also here: the ten extension groups and the 21-entry exclude registry behind the stay-open picker menus, scan presets, the live progress card with its seven hideable statistics panels and the performance-graphs row, checkpoint resume after an interruption, the two folder-grant providers compared, and the 1,000-file deterministic test corpus — there is no synthetic data path.
```

{guilabel} How to scan in the IDE: add roots on the Scan view, set the criteria, and let the staged pipeline verify bytes — never names.

## Adding roots

The Sources sidebar (`Ctrl+1` lands on the Scan tab; the sidebar itself toggles with `Ctrl+B`) is where a session starts: **+ Add** opens the directory picker and grants read access through the File System Access API, and the drag-and-drop target accepts dropped folders anywhere over the workspace — the whole surface is a drop zone with a full-surface overlay while a drag hovers, on both tabs. Dropped folders grant under their REAL name on every provider: Chromium resolves the directory to a handle, Firefox and Safari 17+ walk the dropped directory's entry tree (the real relative structure — subfolders and all), and inside the desktop shell the dropped root also remembers its absolute disk location (reveals, moves and restores act on it exactly like a picked root). A drop of loose files (no folder) stages the file list as a virtual root named `dropped-files`. Scans run on real roots only — there is no synthetic path.

```{mermaid}
flowchart TD
  D[A folder lands on the drop target] --> Q{What was dropped?}
  Q -- "A directory" --> P{Which resolver does the browser carry?}
  P -- "getAsFileSystemHandle<br/>(Chromium / Electron)" --> H[Handle root<br/>the real folder name]
  P -- "webkitGetAsEntry<br/>(Firefox / Safari 17+)" --> W[Entry-tree walk<br/>the real name + the real relative paths]
  H --> B{Inside the desktop shell?}
  B -- yes --> O[The OS path is stamped<br/>reveal / move / restore work over the real location]
  B -- no --> R1[The granted root lands in the Sources list]
  W --> R1
  O --> R1
  Q -- "Loose files" --> V[The virtual input root<br/>dropped-files]
  V --> R1
  R1 --> L[The loading row shows the spinner<br/>until the root lands]
  style R1 fill:#059669,color:#fff
  style O fill:#0369a1,color:#fff
```

**The whole pick → stage span shows a loading row**: the OS folder dialog's enumeration of a huge tree previously showed nothing between the dialog closing and the root landing, so the + Add button looked dead while the browser walked a 500,000-file folder. The Sources sidebar now carries a spinner row (`role="status"`) from the click to the landing, the Add / Refresh / Scan controls and the drop target disable until the grant settles, and the label names the folder and its staged file count once they are known (a fast grant holds the row for the 300 ms skeleton minimum so it never flashes). The per-root **Refresh** re-enumerations carry the same row.

The order you add roots is remembered: the grant order is the root priority, and **Keep priority folder** (the first granted root wins; reorder any root through its right-click ▸ Raise/Lower priority) and **Keep densest root** both read it, so add your canonical library first and the incoming copies last. Each root row shows its granted name, a per-root refresh button (re-enumerate that one root without re-granting), and a remove button; the Folder roots header carries a Refresh-all over every granted root and a **Clear** button that removes EVERY granted root at once — the same confirm-first contract the single removal carries (the confirmation names how many scanned files and groups leave the results with the roots, and the keeper/selection marks clear with them). **Removing a root asks first**: the confirm names how many of the current results came from that root — on confirm, its files leave the results (their groups re-splice, the marks on them clear, the wasted totals recompute) and the session snapshot drops; on cancel nothing changes. A non-Chromium browser's degraded write access is stated once at the bottom of the roots block, after the list — never in the way of the roots you manage. The status footer's roots chip and FS API availability chip keep the capability state visible. When previous sessions saved input-mode grants, the **Saved grants from your last session** strip lists them as one-click re-grant chips whose file paths wrap to the sidebar's width — a long saved path folds onto as many lines as it needs instead of overflowing or clipping.

## The criteria

The criteria card controls what the enumeration step indexes at all:

| Criterion | Effect |
| --- | --- |
| Minimum / maximum size | Bounds the indexed set before any hashing happens — each is a number input plus a unit list (B / KB / MB / GB / TB; the maximum adds a “no cap” entry that means unbounded). The pair wraps onto two lines when the sidebar is narrow, so the unit list never collapses to an invisible sliver. |
| Extensions | An allow list of file extensions — type a comma list or tick whole groups (Images, Videos, Documents, Archives, Code…) from the picker menu; the “Clear all” entry empties the list and the menu stays open so one or two fresh groups follow immediately. |
| Exclude pattern | Glob patterns for paths to skip — tick the common targets (node_modules, .git, caches, build output…) from the picker menu or add custom entries; the menu STAYS OPEN while you tick, so multiple targets are picked in one open, and the “Clear all” entry empties the list the same way. A plain name matches a whole folder or file name, and naming a granted root skips that whole root. `root:pattern` targets one root. |
| Includes pattern | A glob of paths to keep (empty = everything); `root:pattern` targets one root. Includes never prune directories — a matching file inside a non-matching folder still indexes. |
| Skip hidden | Ignores dot-prefixed files and folders (`.git`, `.DS_Store`). |
| Skip zero-byte | Ignores empty files, which are legal but rarely interesting duplicates. |
| Fuzzy similar matching | Adds the scored similar-file stage for non-identical sets. |
| Minimum score | The similar-stage floor in points (0–100 pts), surfaced beside the field. |
| Time horizon | The similar-matching time window in days (default 180, the unit rides the field) — two files modified within the window score higher on time. |
| Byte verification | Compares final group members literally, chunk against chunk — no hashing, the raw bytes of each member pair, catching digest collisions at the cost of a full extra read. The digests that grouped the members first are listed on the field's ? card with their recommendation and speed (see the digest-algorithm table in [performance](performance.md)). |

Every criterion field carries a **?** help button beside its label — hover or focus it for a card explaining what the field does, and **click it to pin the card open**: the pinned card stays until a second click, Escape, or a click outside, so a long explanation can actually be read (the help card also works with the hover-hint setting turned off, because it is an explicit affordance rather than a passive hover). The card supports multi-line explanations and bullet lists — the Byte verification card carries the digest-algorithm list with each algorithm's recommendation and speed. Criteria defaults persist in the settings dialog (Scan tab) and apply to every new scan. When only filter fields (sizes, extensions, exclude, includes, skip hidden, skip zero) changed since the last scan, the sidebar offers **Re-run changed filters** — the new filters re-apply over the already-hashed tree without re-reading a byte; anything that touches the matching stages (similar, score floor, verification, horizon) needs a fresh scan.

### The picker menus

Both pattern fields (Extensions and Exclude) open a stay-open picker menu with one shared design: a **Clear all** action at the top (it empties the field and keeps the list open), the tick list under it, and a custom-entry row at the bottom. The tick state is a plain checkbox — **a box with a tick means the group is in the field, an empty box means it is not** — with no color coding to decode. Ticks apply immediately and the list stays open, so several groups are picked in one open; unticking a group removes exactly its tokens (anything you typed yourself stays).

The registries behind the two menus are fixed in the source (`src/components/dupexam/scan-view.tsx`) and counted by script — `python scripts/count-doc-numbers.py` renders the chart below from the tree, so the numbers can never drift from the code:

| The Extensions groups | The extensions one tick writes |
| --- | --- |
| Images | `.jpg` `.jpeg` `.png` `.gif` `.webp` `.bmp` `.svg` `.heic` (8) |
| Videos | `.mp4` `.mov` `.avi` `.mkv` `.webm` (5) |
| Audio | `.mp3` `.wav` `.flac` `.m4a` `.ogg` (5) |
| Documents | `.pdf` `.doc` `.docx` `.txt` `.md` `.odt` (6) |
| Spreadsheets | `.xls` `.xlsx` `.csv` `.ods` (4) |
| Presentations | `.ppt` `.pptx` `.odp` (3) |
| Archives | `.zip` `.rar` `.7z` `.tar` `.gz` (5) |
| Code | `.js` `.ts` `.tsx` `.py` `.c` `.cpp` `.h` `.java` `.rs` `.go` `.php` `.rb` (12) |
| Data | `.json` `.xml` `.yaml` `.yml` `.sql` `.db` (6) |
| E-books | `.epub` `.mobi` `.azw3` (3) |

```{image} /_static/picker-coverage.png
:alt: One horizontal bar per extension group with its token count, counted from scan-view.tsx by scripts/count-doc-numbers.py
:width: 100%
```

The Exclude picker's registry carries 21 common targets — the dependency trees (`node_modules`, `.venv`, `__pycache__`), the VCS internals (`.git`, `.vs`, `.idea`), the build outputs (`build`, `dist`, `target`, `bin`, `obj`, `.next`), the caches and temporaries (`.cache`, `tmp`, `*.bak`, `*.tmp`, `*.old`) the OS metadata files (`.DS_Store`, `Thumbs.db`, `desktop.ini`), and the app's own trash root (`.dupexam-trash`) — each tick writes its token into the pattern exactly as if you had typed it, and every one of them accepts the same custom-entry row for anything the registry does not carry.

## Scan presets

The sidebar carries a **Scan presets** section: name the current criteria + root-name set, **Save preset**, and the named chip joins the list — click it to apply its criteria, click its × to delete it. The palette's **Scan presets** group runs them whole — **Run saved scan “…”** applies the preset's criteria and starts the scan in one command. Presets persist per browser in `localStorage` (`dupexam.presets.v1`), independently of any granted handle, so they survive reloads and browser restarts even where the grants themselves do not.

## The pipeline

```{mermaid}
flowchart LR
  A[Granted roots] --> B[Enumerate<br/>size / ext / exclude filters]
  B --> C{Size grouping}
  C -- singletons --> X1[Not duplicates]
  C -- same size --> D[Quick checksum<br/>head + middle + tail 64 KB]
  D -- no collision --> X1
  D -- collision --> E{Fast tier?}
  E -- xxHash64 full --> F[xxHash64-identical only]
  E -- off --> G
  F --> G[Full SHA-256<br/>the confirming digest]
  G --> H{Exact grouping}
  H --> I[Byte verification<br/>optional, literal]
  I --> J[Exact groups]
  H -. similar matching on .-> K[SimilarAnalyzer<br/>transitive clusters + dHash]
  K --> L[Similar groups<br/>scored estimates]
  style J fill:#059669,color:#fff
  style L fill:#059669,color:#fff
```

| Stage | What it does | Cost profile | Configurable |
| --- | --- | --- | --- |
| Enumerate | Walks the granted tree, applies the size, extension, include and exclude filters. A folder that vanished or locked mid-walk (deleted, renamed, permission revoked between the push and the pop) is **skipped with the reason named** — never a whole-scan abort. | One directory read per folder; yields between batches. | Batch size (Performance tab) |
| Size grouping | Buckets by exact byte size — the content-agnostic prefilter. | Free (metadata only) | — |
| Quick checksums | Samples head + middle + tail 64 KB, salted with size. | ~192 KB per file | Algorithm: any of the eight registered quick hashes (xxHash64, xxHash32, xxHash3, CRC-32, MD5, SHA-1, SHA-256, BLAKE3) — the verdict digest stays SHA-256; with GPU acceleration on `auto` and a WebGPU adapter present, the SHA-256 quick checksums hash in GPU batches (up to 256 files per dispatch) |
| Fast tier | Full-file xxHash64 over quick-colliding candidates. | One full read per candidate | On / off (Performance tab) |
| Full SHA-256 | The confirming digest — the recovery-manifest contract. | One full read per surviving candidate | Native limit + chunk size |
| Grouping | Full-digest collisions become the exact groups. | Free | — |
| Byte verification | Literal chunk-by-chunk comparison; real subgroups survive the anchor waves. | One read per pair | On / off (criteria) |
| Similar matching | Scored pairs over the ungrouped set; transitive clusters; image dHash. | Pairwise inside buckets | Score floor, time horizon |

Scanning runs in phases with live progress per stage; the scan card shows the stage, rate, and bytes seen, and the status footer mirrors the phase, files, rate, and workers chips. Enumeration yields to the browser between batches (the batch size is a performance setting). Then `src/lib/dupexam/pipeline.ts` runs the stages over one shared worker pool and one File-resolution cache:

1. **Size grouping** — the content-agnostic prefilter; same-size candidates surface instantly.
2. **Quick checksums** — a size-salted sample of the head 64 KB, the middle 64 KB band and the tail 64 KB (files over three windows), hashed largest-first so progress shows on heavy files soonest. The algorithm is a Performance setting — any of the eight registered quick hashes (xxHash64, xxHash32, xxHash3, CRC-32, MD5, SHA-1, SHA-256, BLAKE3; SHA-256 is the conservative default, xxHash64 the fast path for huge trees; the [performance guide](performance.md#the-digest-algorithms) compares all eight). With GPU acceleration on `auto`, the SHA-256 quick checksums run on the GPU in batched dispatches (one dispatch covers up to 256 files); every other algorithm stays on the CPU worker lanes. Head-and-tail collisions with different middles — media containers, archives — no longer survive this stage.
3. **The fast intermediate tier** (optional, Performance setting) — quick-colliding candidates hash fully under xxHash64 first; only xxHash64-identical sets continue. Huge trees skip most of the expensive pass.
4. **Full SHA-256** — the confirming digest and the recovery-manifest integrity contract (native `crypto.subtle` at or below the limit, streamed 8 MB chunks beyond it).
5. **Duplicate grouping** — only full-digest collisions group.
6. **Byte verification** (optional) — final group members compare literally, chunk against chunk; mismatches splice out in one survivor pass.

With fuzzy matching on, the SimilarAnalyzer scores the ungrouped candidates after the exact pass: pairs cluster transitively (A~B, B~C variants form one three-member group), image files score through a perceptual dHash, content-derived signals (size, extension, perceptual) outweigh name identity, and the time horizon sets the time-similarity window.

Every job reports liveness: the worker posts a Start ping when it begins and a Progress ping per completed 8 MB chunk, and a job is abandoned only after two full minutes of zero progress — a multi-gigabyte digest on a slow disk can never time out for being big, while a genuinely wedged lane settles as a logged failure, is respawned, and its queued jobs are requeued onto fresh lanes; a scan can never freeze mid-stage.

The same resilience covers the enumeration walk itself. A tree can change while it is being read: a folder deleted or renamed between the moment the walk pushes it and the moment it pops, or a grant whose permission was revoked mid-scan, refuses its directory iterator with the File System Access API's `NotFoundError`. The walk catches the refusal, **skips that subtree, and keeps the rest of the tree** — the skip is logged (`The enumeration skipped N folders on <root>` with the first five paths and reasons) and recorded as a `ScanIssue` row in the Operations dialog, so the hole in the tree is named, never silent and never fatal. A vanished *file* was always skipped the same way; the two guards now match.

```{mermaid}
flowchart TD
  A[The stack walk pops a directory] --> B{"The iterator answers?"}
  B -- yes --> C[Yield the files<br/>push the subdirectories]
  B -- "no (NotFoundError / locked)" --> D[Skip the subtree<br/>name the path + reason]
  C --> E{More directories?}
  D --> E
  E -- yes --> A
  E -- no --> F[The tree that survived<br/>+ a ScanIssue row per skipped folder]
  style F fill:#059669,color:#fff
```

## The idle card and the desktop recommendation

While no scan has run, the workspace card carries the three-step strip (Enumerate → Hash → Act) and the drag-and-drop grant target. In a **plain browser** session the card also carries a bordered recommendation: **DupeXam also runs as a desktop app** — the OS trash (the Recycle Bin, Finder, the Linux trash) instead of the in-root fallback, the reveal-in-folder shortcut through the OS file manager, and native file paths with no permission re-prompts between sessions — with the **Get the desktop app** link to the GitHub Releases page (every release carries its SHA-256 checksums) and a latest-release link. Inside the Electron desktop shell the recommendation disappears entirely (the preload bridge is detected), and on the web build it never interrupts a running scan — the idle card is its only surface.

## The live progress card

While a scan runs, the workspace card shows the stage label with its detail line, the animated progress bar (a moving shimmer reads as files flowing through the pipeline while the ratio sits between zero and done), the running clock, and its own **Pause**, **Resume** and **Cancel** controls — the File menu's items and the `Ctrl+Enter` chord cover the same actions. **Cancelling asks first**: every Cancel affordance (the card, the sidebar, the File menu, the command palette) opens the themed confirmation naming what parks and what the checkpoint keeps — one stray click never kills a running scan. Pausing parks every stage between items and wakes instantly on resume — and **Resume re-verifies the world first**: a pause can last minutes, and the resume-time drift gate re-checks every captured root against the live Sources sidebar, probes the granted folder on disk and samples the already-enumerated paths; a root that left the sidebar, a folder that vanished or sampled files that disappeared while the scan sat parked stops the scan automatically (the `Scan auto-stopped` toast names exactly what changed and says to re-run for a fresh enumeration) instead of resuming onto a stale world. Once confirmed, **the cancel takes effect immediately**: the abort flag stops new work at the next item boundary, and the in-flight hash lanes are terminated outright (a multi-gigabyte full-hash lane no longer keeps hashing for minutes after the click — the pool shutdown settles the lanes at once, the phase lands on `cancelled`, and the sidebar unlocks) — and a cancelled lane never logs as a scan issue. Each completed stage writes a duration-and-throughput line into the Log view, so the stage-by-stage profile of a scan is one click away.

```{mermaid}
flowchart LR
  S[The running card] --> T[The stage tracker<br/>Enumerate → Quick → Full → Grouping<br/>→ Verify* → Similar*]
  S --> G[The statistics grid<br/>8 panels + the graphs row,<br/>every one hideable]
  T --> P{Pause or Cancel?}
  P -- Pause --> W[Every stage parks between items]
  W --> R[Resume re-verifies the tree first:<br/>the roots, the grants,<br/>a sample of the enumerated paths]
  R -- The tree changed --> A[The scan stops itself<br/>the toast names what changed]
  R -- Unchanged --> S
  P -- Cancel --> C[The themed confirmation<br/>names what parks]
  C -- Confirm --> K[The lanes terminate at once<br/>the checkpoint keeps the walk]
  C -- Cancel --> S
  style S fill:#059669,color:#fff
```

### The pipeline stage tracker

A chip strip walks the pipeline beside the progress bar — Enumerate, Quick hash, Full hash, Grouping, plus Verify when byte verification is armed and Similar when similar matching is armed. Each chip settles with a check mark as its stage completes, and the active chip pulses; the fast-digest tier rides the Quick hash chip. The strip carries its own hide/show chip in the statistics header.

### The live statistics

The card's statistics grid renders **seven real-counter panels in a four-column layout** (two columns on tablets, one on phones — every one of them hides behind its own chip, the chips stay visible so a hidden panel is one click away, and a master switch hides the whole grid). The hardware story splits into its own **CPU &amp; lanes** panel and **GPU accelerator** panel (the accelerator's batching and the stages it serves ride the GPU card). Below the eight panels sits the **performance graphs row** — five one-minute sparklines (Item rate, Read rate, Lane allocation, GPU dispatches, Cache served) that draw the scan's shape live. The visibility picks persist per install:

| Panel | What it shows |
| --- | --- |
| Enumerated files | The files and bytes seen so far, **the filtered-by-criteria count** (the files the walker SAW but the criteria rejected — hidden dot-files and folders, zero-byte files, size bounds, the extension allow-list and the exclude patterns; a tree staging 69,828 files that keeps 69,500 shows "328 filtered" here, so the difference never reads as lost files), the walk rate (files per second), **the pre-hashed-in-walk count** (the quick checksums the enumeration-overlap scheduler already hashed while the walk still enumerated), and the granted roots this scan reads |
| Hash pipeline | The quick / fast / full / verify done-of-total counters with per-stage mini bars (the fast row appears when the tier is armed, the verify row when byte verification is), the cumulative bytes the hash stages READ from disk (quick samples + fast + full + verify pairs — memo hits read nothing), the last-second read rate, and the active stage's throughput |
| Duplicates found | The size-collision candidates, the same-name-same-folder pre-matches, the groups confirmed so far, the duplicate files inside them, and the wasted bytes of the live exact groups |
| CPU &amp; lanes | The CPU cores, the device memory (the Chromium RAM hint, an honest dash where the browser hides it), the worker-lane allocation (the live count under the auto governor, or the pinned figure), **the peak lanes this scan reached** (the governor's high-water mark — a ramp that already shrank back stays visible), the lane mode (auto governor vs pinned), and the live items-in-flight count |
| GPU accelerator | The adapter probe status (probing with its own age — the row reads "Ns of 12s" against the CURRENT boot's own budget, switches to "retiring the lane" once the budget is spent, and re-bases to a fresh 12s when a crashed lane respawns and re-probes; a pool-side watchdog also retires a silent wedge at 15 seconds, so the probe can never wait forever. The label when engaged, or the refusal reason), **the GPU jobs the accelerator lane actually served this scan** (zero names its honest reason — the digest cache answered everything, or the quick algorithm is not SHA-256), the GPU's share of the completed quick checksums, the dispatch batching (up to 256 files / 16 MiB per dispatch), and the stages served (the quick checksums only — the fast, full and verify stages always ride the CPU lanes) |
| Time | The elapsed time, the current stage's elapsed, the whole-scan estimate (from the overall progress share, shown once measurable), the current stage's own estimate (from its done/total counters), and the estimated total duration |
| Digest cache | The digests served from the persistent cache, the files they covered, the bytes the cache saved (never read this scan), and **the streamed pre-hits** (the cache answers that landed while the walk still enumerated) |

The **performance graphs row** carries five sparklines, each drawing the last minute with one bar per second (four on a laptop-width card, five on the widest walls): the **Item rate** chart (the active stage's items per second), the **Read rate** chart (the bytes the hash and verify stages read per second), the **Lane allocation** chart (the live worker-lane count under the auto governor), the **GPU dispatches** chart (the accelerator's served jobs per second — a flat window on a CPU-only or cache-served scan is an honest idle, not a broken chart), and the **Cache served** chart (the digest-memo hits served per second — a warm re-scan shows a plateau here while the read-rate chart stays flat) — the warm-up ramp, the steady plateau and the big-file dips read as a shape, not as numbers to subtract in your head.

The card's **detail lines** under the stage label render one fact per line and wrap to the card's full width — nothing truncates behind an ellipsis: during enumeration the walk line (`N files · X enumerated · N files/s · N filtered by the criteria`) rides a second line naming the overlap's parallel hashing (`N quick checksums pre-hashed during the walk · N on the GPU · across N worker lanes`), and the quick stage carries its done/total pair, the size-candidate count and the same-name-same-folder pre-match count each on its own line.

The counters come from the runner itself — every stage tick writes its done/total set and the bytes it actually read into the scan state, so the numbers on the card are the pipeline's own bookkeeping, not estimates. The bytes-read figure mirrors the sampler's real windows: a quick checksum reads the 64 KB head, the 64 KB tail past one window, and the 64 KB middle band past three (`QuickSampleBytes` in `src/lib/dupexam/pipeline.ts`); the fast and full stages read whole files; byte verification reads both members of every compared pair.

### What stays locked while a scan runs

While the scan is in flight, the critical mutations are refused — applying a strategy, the bulk selections and manual keeper marks, the dispositions (move, trash, delete), applying a preset, and the checkpoint resume or discard. A refusal names itself: the toast says the change was NOT made and to cancel or pause the scan first, and the strategy menus disable with the reason in their tooltips. The running card states the lock in its note, and the sidebar's roots and criteria lock for the run as before — their edits apply from the next scan.

**The Results tab itself locks too.** A board built while the scan is still moving would be a partial snapshot of a growing tree — groups appear stage by stage, so mid-scan numbers are neither the old scan's truth nor the new one's. The tab button disables with the reason in its tooltip, and every other route to it (the `Ctrl+2` chord, the Window and View menus, the status-bar chips, the command palette) gets the same honest answer: *the board unlocks the moment the scan settles* — done, cancelled or errored. The scan's own completion landing still switches to Results automatically; only a human click mid-flight is asked to wait.

## Resuming after an interruption

The enumerated tree persists to IndexedDB as a checkpoint before the hashing stages. After a cancelled scan, a reload, or a browser crash, the Scan sidebar offers **Load the checkpoint** — but only while every checkpoint root is still reachable: granted in this session, or restorable from the saved session snapshot (the input-root one-click restore chips). A checkpoint whose roots survive neither path can never resume (its bytes are unreachable), so it is discarded silently at boot — no dead "grant these roots first" offer ever surfaces. When the offer shows, the saved tree reloads and the next Scan run continues with the hashing stages over the reloaded records instead of re-walking the folders. Discarding the checkpoint is one click beside the offer.

## There are no synthetic datasets

There are no synthetic scans in this release: every record comes from a granted root — the app offers no demo generator and no seed. Use a real folder (a copy of a small library works, or the generator below) to exercise the interface — filtering, sorting, grouping, strategies and exports all operate on the real records. Empty scans (no file matched the criteria) report a warning toast instead of fabricating results.

```{admonition} Trying it safely
:class: tip
Help ▸ **Rehearse safely with the test corpus…** opens the in-app walkthrough for this path (the same dialog the command palette reaches as "Rehearse safely with the test corpus"). The underlying command: run `python3 scripts/MakeTestCorpus.py` from the repository — it builds a deterministic 1,000-file test folder (a deliberately messy tree: nested year folders, an old-laptop backup, “copy of stuff”, “final FINAL”) with exactly 200 planted byte-identical duplicates and a ground-truth manifest (`ground-truth.csv` + `ground-truth.json`) into `build-out/DupeXam-TestCorpus/`. Grant the **SampleLibrary** folder with **Min size 0 B** so the smallest duplicates are not filtered, run the scan, and verify the results against `ground-truth.csv`: every byte-identical group listed there must appear — 200 duplicate files across the listed groups. Near-name variants the similar tier surfaces on top are not errors; the generator's seed is fixed, so the corpus rebuilds identically run for run.
```

## The folder-grant providers

Scans read granted folders through one of two providers, chosen automatically:

| Capability | The File System Access API | The directory input |
| --- | --- | --- |
| Browsers | Chrome, Edge, Opera on desktop. | Firefox, Safari 17+, every mobile Chromium. |
| Grant method | The `showDirectoryPicker` grant; a dropped directory resolves to a handle (and inside the desktop shell the dropped root also carries its absolute disk path). | The hidden `<input webkitdirectory>` grant; a dropped directory is walked through its entry tree — the real folder name and the real relative structure — and a dropped file list stages as a virtual root. |
| Read / write | Full read and write. | Full read; the write side degrades. |
| Dispositions available | Move, trash and delete run natively. | Move/Trash export a bundled ZIP of copies + the recovery manifest; Delete is refused with the reason. |
| Reload persistence | The handle lives for the session — a reload drops the root and it is re-granted from the picker. | The staged file list is snapshotted to IndexedDB — the session-restore offer re-grants the saved roots with one click. |
| Provider chip | `handle` on the root row, `FS API` in the status footer. | `input` on the root row, `Input mode` in the status footer. |

Scanning, hashing, verification and similar matching behave identically under both providers; the **+ Add** button follows whichever one the browser has, and the scan presets survive in `localStorage` independently of either.

The scan itself gains: per-root dashboard chips in the sidebar (file counts, click-to-filter the results), named scan presets (save the current criteria + root names, apply or run them from the palette), and the empty-scan hint that names the filters that excluded everything.
