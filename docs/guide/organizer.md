# The Smart Organizer

The Smart Organizer turns a chaotic folder into a structured one — by file type, by date, by
**deterministic content similarity**, or by your own patterns — entirely on your machine.
Zero network calls, zero AI: every technique is a fixed mathematical function over the file's
own bytes, name, or metadata, run inside the same auto-governed Web Worker pool (1 to 32 lanes)
the scan pipeline uses. Every organized move is guarded the same way a disposition is: a
checksum-validated `.recovery` manifest and an IndexedDB backup land **before the first byte
moves**, so Organize ▸ **Undo last organization** replays the exact original paths.

```{admonition} TL;DR
:class: tip
1. Open **Organize ▸ The Smart Organizer…** (`Ctrl+3`) — the workspace grows a third tab (no root
   needed to open; the tab itself guides the grant).
2. Pick a folder and a technique — the technique's card shows its name and one-line summary, and
   the **?** button beside the name opens the full explanation (HOW it works, WHAT it detects,
   the output) as a modal; the same detail is one click away at any time instead of occupying
   the column.
3. Press **Analyze** — the live statistics window opens under the buttons (the scan's own card
   mirrored: the phase chips Enumerating → Reading samples → Building the plan, the enumerated
   file/byte counts, the sample-read progress bar, the failure board, the lane figure and the
   running clock, plus the "Reading <file>" right-now line). **Pause** parks the analysis between
   files, **Resume** continues exactly where it parked — and re-verifies the tree first: a root that
   left the Sources sidebar, a granted folder that vanished on disk or sampled enumerated files that
   disappeared while the analysis sat parked stop it automatically (the toast names exactly what
   changed; re-analyze for a fresh enumeration) instead of resuming onto a stale world — and
   **Cancel** settles honestly at the next checkpoint (the enumeration walk itself honors it too:
   a cancelled walk is a cancelled analysis, never a plan over half a folder). The scan's own
   control contract, uniform across both engines. A re-analyze
   RESETS the previous analysis and CLOSES its cluster preview (the note under the buttons says
   so); the fresh analysis reopens the preview automatically the moment it lands (`Ctrl+4`):
   every cluster a card, every file listed, exactly like the Results tab — you see what is
   collected together BEFORE anything moves.
4. Leave **Dry run** on for your first run, read the destination lines, then uncheck it.
5. Press **Organize** — the manifest lands first, the moves follow, and Organize ▸ **Undo last
   organization** opens the recovery dialog with the same preview, remembered folders, restore
   buttons and report a loaded `.recovery` file gets.
```

The scan and the analysis never race one another: a running scan locks Analyze, and a running
analysis locks the scan's Run button — two file-handle read storms over one tree starve each
other's IO (the mid-scan "Full SHA-256 stopped counting" report), so each engine waits its turn
with the reason named in a toast.

## The Organize menu and the two tabs

The menubar carries eight menus: **File, Edit, Selection, View, Tools, Organize, Window, Help**.
The Organize menu is deliberately SHORT — one entry point per surface, no per-technique submenus
(every submenu item opened the same tab anyway, and the submenus refused to open before a root
was granted):

| Menu item | Shortcut | What it does |
| --- | --- | --- |
| **The Smart Organizer…** | `Ctrl+3` | Opens the workspace's third tab — the technique picker, the threshold slider, the regex and rule-set inputs, the destination contract and the live detail panel. No granted root is needed to open it. |
| **Cluster Preview…** | `Ctrl+4` | Opens the workspace's fourth tab — the last analysis's clusters rendered like the Results tab (enabled once an analysis exists). |
| **Rule Builder…** | — | Opens the visual rule builder (ordered conditions → folders; the saved sets run through the organizer). |
| **Undo Last Organization** | — | Loads the newest **unrestored** organizer manifest into the recovery dialog — the same preview, remembered-folders, restore and report flow a loaded `.recovery` file gets. |

The **third and fourth tabs are closable** (the `✕` chip on the tab; Scan and Results are
permanent). Closing falls the active tab back; the last analysis survives in the preview (a
reopen shows the clusters exactly as they were). Both organizer surfaces stay mounted while
their tabs are open — a hidden tab never kills an in-flight analysis — and the four workspace
tabs answer `Ctrl+1` through `Ctrl+4`, the workspace right-click menu, and the command palette's
**Navigate** group.

### The Smart Organizer tab

A two-column workbench: the controls on the left (the folder picker over the scan's grants, the
technique picker grouped by family, the threshold slider, the regex and rule-set inputs, the
destination folder, the conflict policy and the dry-run default), the **live detail panel** on
the right. Selecting a technique auto-changes the panel's three labeled rows — **How it works**
(the exact math — rendered as real inline $LaTeX$ through the client-side KaTeX renderer — and the sampling window), **What it detects** (the relationships that land
together and the ones that stay out) and **The output** (the folder naming the plan mints) — so
the selection itself explains the technique. The panel also names the live threshold's meaning
for the gated techniques.

#### The preset row — the one-click starts

Above the pickers sits a row of six **presets**, each a sensible technique (+ threshold) for a
common organization job. Clicking one arms the technique, shows its "when to use" line as a
toast, and resets any stale plan — the advanced registry stays one picker away, but the common
path is one click:

| Preset | Arms | Built for |
| --- | --- | --- |
| **Tidy by type** | By Extension | A mixed dump of photos, documents and installers into clean type folders — the safest first run. |
| **Photos by year** | By Date Modified | Camera dumps and download piles into a YYYY/MM/DD hierarchy. |
| **Near-duplicate photos** | Color Histograms | Burst shots and edited copies whose pixels are close but not identical. |
| **Same-looking documents** | Jaccard Text Similarity | Revised drafts and re-exported PDFs whose text overlaps heavily. |
| **Camera names (regex)** | Regex Patterns | `IMG_1234.jpg` style names grouped by their own naming pattern. |
| **My rule set** | Rule Builder set | The folders YOU defined in the rule builder — the most advanced and the most personal. |

#### The plan's stat strip

Once an analysis lands, the plan summary carries a three-cell stat strip — **Matched** (the
percentage of enumerated files the technique claims), **Bytes** (the organized total) and **Top
destination** (the largest cluster by bytes) — beside the cluster table, so the plan's reach is
readable before the preview tab even opens.

#### The staleness guard — one tree, one live plan

Every tree-mutating operation (a restore, a move/trash/delete disposition, another organization)
advances an internal **tree epoch**. Each analysis records the epoch it enumerated against, and
both organizer surfaces compare:

- **The organize run asks first** when the epoch moved — the proceed-or-re-analyze modal (the
  same shape as the Results tab's stale-board gate). *Re-analyze first* lands on the organizer tab
  with the hint; *Proceed anyway* runs the plan with every file still verified before it moves (a
  file that moved simply fails its check and lands in the report — never in the wrong cluster).
- **The cluster preview shows a warning banner** in the same case, and a green **settled banner**
  once a plan organized (the same plan never double-moves).
- **The Results tab shows its own banner** after the same operations — the scan's rows may point
  at files that moved away. A fresh scan clears it.

### The cluster preview tab

The analysis's landing surface — a review workbench over the clusters, not just a list:

| Affordance | What it does |
| --- | --- |
| **The stats strip** | Four cells — Matched (count + %), Bytes organized, Clusters, Biggest cluster — the plan's shape at a glance. |
| **The search box** | Substring search over cluster keys AND member names/paths — the one cluster you came to find. |
| **The sort picker** | Plan order, Largest first (bytes), Most files first, or Name A→Z. |
| **The expand/collapse-all row** | Two chords open or close every visible cluster's file list at once (rendered when more than one cluster is visible). |
| **The keyboard cluster walk** | `ArrowDown`/`ArrowUp` on a focused cluster header moves the focus to the next/previous cluster card; `Enter`/`Space` toggles it — a full keyboard review over any cluster count. |
| **The first-cluster auto-open** | A freshly landed analysis opens its first cluster card expanded, so the board never lands as an all-collapsed list. |
| **The per-cluster share bar** | Each cluster header carries a bar sized against the biggest cluster's bytes. |
| **The extension chips** | Each header shows its top 3 extensions by count (`.jpg ×412`) — a cluster's composition without expanding it. |
| **The cluster cards** | Destination folder, file/byte counts, an expandable capped file list (name, size, relative path) with "show all" lifts. |
| **The file-preview drawer** | Every file NAME in a cluster card is a button — the Results tab's detail-card rhythm. The side drawer shows the metadata (full path, size, modified, extension, the destination folder it lands under) and the head bytes as an image thumbnail, decoded text (800 characters) or a hex dump (128 bytes in 8×16 rows) — exactly the bytes the content techniques judged, read-only. |
| **The pair diff** | The results' diff-pick flow: pick two files of the SAME cluster (the per-row compare icon, or "Compare with…" in the drawer) and BOTH heads are re-read and compared in 1 KB blocks — a green/red equality strip plus the size and modified-day deltas. A stronger claim than the Results' digest summary, because the bytes are actually re-read. Read-only, never a modification path. |
| **The staleness/settled banners** | The warning banner when the tree changed since the analysis; the green banner once a plan organized. |
| **The run panel** | The dry-run and organize buttons live here too — the run panel is shared, so a run started in either tab reports its live progress in both and one cancel stops it. |

## The flow

```{mermaid}
flowchart TD
  A[Grant a folder root] --> B[Pick a technique] --> C[Analyze<br/>enumerate + fingerprint in the worker pool] --> D[The deterministic plan<br/>clusters, counts, bytes] --> E{Dry run first?}
  E -- yes --> F[Destination preview<br/>nothing moves] --> G
  E -- no --> G[Organize<br/>manifest lands BEFORE the first byte] --> H{Source vanished at move time?}
  H -- "yes (deleted or moved after the analysis)" --> I[Named skip — the stale row<br/>never a failure]
  H -- no --> J[The verified move<br/>conflict-resolved names]
  I --> K[The final manifest<br/>Succeeded + Failed + Skipped = Total]
  J --> K
  K --> L[Undo in one click<br/>the ORG-….recovery manifest replays]
  style I fill:#b45309,color:#fff
  style L fill:#059669,color:#fff
```

```{mermaid}
flowchart TB
  A["Organize ▸ The Smart Organizer…<br/>(the closable third tab, Ctrl+3)"] --> B[Grant the folder<br/>the scan-side grants]
  B --> C{Does the technique<br/>read bytes?}
  C -- No --> P
  C -- Yes --> F["The fingerprint pass<br/>1-32 worker lanes<br/>8 KB head sample (the Content sample budget setting, 2-64 KB) per file"]
  F --> P[BuildOrganizePlan<br/>the deterministic clustering]
  P --> Q["The cluster preview tab opens<br/>(the closable fourth tab, Ctrl+4)<br/>every cluster carded, every file listed"]
  Q --> R{Dry run?}
  R -- Yes --> S[The destination list<br/>nothing moves, nothing is created]
  R -- No --> M["The manifest lands FIRST<br/>ORG-….recovery beside the tree<br/>+ the IndexedDB backup"]
  M --> V[The guarded moves<br/>verified copy + delete,<br/>progress + cancel]
  V --> U[Undo any time<br/>Organize ▸ Undo last organization]
  style A fill:#059669,color:#fff
  style M fill:#047857,color:#fff
  style U fill:#0f7b6c,color:#fff
```

Three properties hold at every step:

1. **Determinism** — no `Math.random`, no timestamps, no network. The same folder under the
   same technique and threshold produces the same plan on every run and every machine.
2. **Locality** — every byte read stays in a worker lane on your machine; the organizer makes
   no network calls at all.
3. **Recoverability** — the `.recovery` manifest (the same four-block SHA-256 checksum
   contract the dispositions carry) and its IndexedDB copy are written **before** the first
   move; a crash mid-run always leaves a replayable record.

## The deterministic techniques

### Extension and magic-byte routing

*By Extension* maps extensions to eleven category folders:

| Category | The extensions |
| --- | --- |
| Images | `.jpg .jpeg .png .gif .bmp .webp .avif .heic .heif .tiff .svg .ico …` |
| Videos | `.mp4 .mkv .avi .mov .wmv .flv .webm .m4v .mpg .mpeg .3gp …` |
| Audio | `.mp3 .wav .flac .aac .ogg .opus .m4a .wma .aiff .mid …` |
| Documents | `.pdf .doc .docx .ppt .pptx .odt .rtf .txt .md .tex .epub …` |
| Spreadsheets | `.csv .tsv .xls .xlsx .ods .parquet .feather …` |
| Archives | `.zip .rar .7z .tar .gz .bz2 .xz .zst .tgz .iso .cab .jar …` |
| Code | `.js .ts .tsx .py .rb .go .rs .java .kt .swift .c .h .cpp .cs .php .sh …` |
| Data | `.json .jsonl .xml .yaml .toml .ini .cfg .db .sqlite .sql .lock …` |
| Fonts | `.ttf .otf .woff .woff2 .eot` |
| Design | `.psd .ai .sketch .fig .blend .obj .stl .glb .gltf …` |
| Installers | `.exe .msi .dmg .pkg .deb .rpm .appimage .apk …` |
| Other | an unknown extension keeps its own folder (`Other (FOOBAR)`) |

*By Magic Bytes* reads the first 8-16 bytes and matches them against a hardcoded signature
dictionary — `89 50 4E 47` is a PNG whatever its name says, `25 50 44 46` is a PDF, `49 44 33`
is an MP3's ID3 tag. ZIP containers refine by extension (a `.docx` lands under Word documents, an `.epub` under EPUB books, a `.jar` under Java archives) and the `.iso` signature — at offset 0x8001, far beyond any head sample — is probed on demand when the extension says `.iso`; a WAVE file scores `RIFF`+`WAVE` and beats the bare `RIFF` of the WebP row. The dictionary carries 58 file signatures (plus 19 ZIP child labels) from the classic formats (PNG, JPEG,
GIF, BMP, TIFF, WebP, AVIF, PDF, PostScript) through the archive family (ZIP, RAR, 7-Zip, gzip,
bzip2, XZ, Zstandard, tar), the media family (WAVE, AIFF, FLAC, Ogg, MP3, MP4, Matroska, AVI,
MPEG), the executables (MZ, ELF, Mach-O, Java class), the databases (SQLite), the design files
(Photoshop, Illustrator) and more. A file whose signature matches nothing groups under
`Unknown format`; a file too short to carry a signature stays in place (never force-fit).

### Date hierarchical routing

The three date techniques format their clock into `YYYY/MM/DD` (your local calendar — the
folders are for you, not for a server) and create the nested directory chain through the File
System Access API (or the native bridge on the desktop build) before moving the file. The
EXIF/media route parses:

| Source | The fields read |
| --- | --- |
| EXIF (JPEG/TIFF) | `DateTimeOriginal` (0x9003), `CreateDate` (0x9004), `ModifyDate` (0x0132) |
| ID3 (MP3) | `TDRC` / `TYER` (recording date), `TDTG` (tagging time) |
| MP4 / M4V / MOV | the `mvhd` creation epoch — the END-placed `moov` box gets a 64 KB tail probe |
| PDF | `/CreationDate` — the file-tail `/Info` dictionary gets a 64 KB tail probe |

A file with no parseable media date stays in place — the preview's notes name the count.

### Textual fingerprinting (Jaccard similarity)

The first 4,096 characters of a text-decodable file are lowercased and tokenized into a word
set. Two files cluster when their exact Jaccard similarity

$$
J(A, B) \;=\; \frac{|A \cap B|}{|A \cup B|}
$$

meets the floor (default **0.60**, adjustable 0.10–0.95 in the dialog's slider and the
Settings ▸ Organization tab). The clustering is a greedy representative walk in the stable
enumeration order: the first file founds each cluster, and every later file joins the first
cluster whose founder it clears the floor with — deterministic by construction.

### Shannon entropy profiling

For the first 8 KB of every file, the byte-value frequencies give the Shannon entropy

$$
H \;=\; -\sum_{i=0}^{255} p_i \log_2 p_i \quad\text{bits/byte}
$$

and files band into four deterministic groups:

| Band | Range | What lands there |
| --- | --- | --- |
| Low entropy | 0 – 3 bits | sparse or padded data |
| Text-like | 3 – 6 bits | plain text, source code, CSV |
| Structured binary | 6 – 7.5 bits | media, databases, executables |
| High entropy | 7.5 – 8 bits | compressed or encrypted files |

The cluster key carries the exact value (`Text-like (3 – 6 bits) — plain text… [4.31 bits]`), so
two text files never share a folder with a video. Plain English lands around 4.2–4.8 bits,
compressed archives sit just under 8.0 — the banding is honest even when compression and
encryption are indistinguishable (both are maximal entropy; the band says exactly that).

### SimHash structural similarity

Every 3-byte gram of the sampled chunk is hashed with FNV-1a-64; each hash **votes** +1 or −1
per bit position, and the fingerprint sets a bit where the votes end positive:

$$
\text{simhash}(X) \;=\; \sum_{i=0}^{63} [\,v_i(X) > 0\,]\cdot 2^i,\qquad v_i(X) = \sum_{g \in \text{grams}(X)} \text{sign}\big(\text{bit}_i(F(g))\big)
$$

Two files sharing most grams share most vote signs, so their fingerprints differ in few bits.
Files cluster when the **Hamming distance** — the popcount of the XOR — is at most the ceiling
(default **≤ 5 bits**, adjustable 0–24). A one-word edit between two documents lands within a
few bits; a text file against a database header lands far away.

### Image color histograms

Each image decodes to a 32×32 thumbnail; every pixel quantizes into a 4×4×4 RGB grid (each
channel splits into four uniform bins, 64 cells total), the histogram is L1-normalized, and
images cluster by the **Bhattacharyya distance**

$$
BC(h, g) = \sum_{i=1}^{64} \sqrt{h_i\,g_i}, \qquad D(h, g) = \sqrt{1 - BC(h,g)} \in [0, 1]
$$

with the default ceiling at **0.30**. Two photos of the same scene and lighting land close; a
night shot against a daylight shot lands far. The alpha channel is ignored (transparent PNGs
would otherwise all cluster by their emptiness), and an image that fails to decode falls out
of the technique honestly — never as a zero-filled palette.

### The first agent-invented technique: MinHash-LSH text signatures

**The mathematical foundation.** For a uniformly random permutation π over the token universe,
the probability that two sets share their minimum under π equals their Jaccard similarity
*exactly*:

$$
\Pr\big[\min_\pi(A) = \min_\pi(B)\big] \;=\; J(A, B)
$$

So a k-permutation MinHash signature — the vector of the set's minimum under each of k
permutations — estimates J by its matching-row fraction with standard error $O(1/\sqrt{k})$;
at k = 64, σ ≈ 0.062, tight enough to gate at 0.60 honestly. The "permutations" here are
seeded FNV-1a re-hashes (fixed salts, row 0…63), so the signature is identical on every
machine and every run — a Math.random permutation would make the whole clustering
irreproducible.

**The LSH banding trick.** The k = 64 signature rows split into **b = 16 bands of r = 4 rows**;
two files become a *candidate* pair the moment any band matches exactly. The collision
probability at true similarity s follows the S-curve

$$
P(\text{candidate}\mid s) \;=\; 1 - (1 - s^{r})^{b}
$$

which at b = 16, r = 4 gives P ≈ 0.78 at s = 0.6, P ≈ 0.999 at s = 0.8, and P ≈ 0.05 at
s = 0.3 — a sharp threshold that surfaces the similar pairs **without comparing all pairs**:
candidate generation is O(n) bucket lookups, not the O(n²) all-pairs Jaccard evaluation.
The exact estimated similarity still gates every candidate join (a band collision alone never
clusters two files), and the merges ride a union-find, so the clustering is transitive and
deterministic.

```{mermaid}
flowchart LR
  A[The token set] --> B[64 seeded FNV-1a re-hashes<br/>the MinHash signature]
  B --> C[16 bands × 4 rows<br/>the LSH keys]
  C --> D{Any shared band?}
  D -- No --> E[Not candidates<br/>no pairwise work at all]
  D -- Yes --> F[Estimated Jaccard ≥ floor?]
  F -- Yes --> G[Union-find<br/>same cluster]
  F -- No --> H[Stays separate]
  style B fill:#059669,color:#fff
  style C fill:#047857,color:#fff
```

### The second agent-invented technique: Markov spectral profiles

**The mathematical foundation.** Model the sampled byte stream as a first-order Markov chain
over the state space {0…255}: the transition counts $C[i][j]$ (how often byte j follows byte
i) normalize into the row-stochastic matrix $P$ with $P[i][j] = C[i][j]/\sum_j C[i][j]$.
The chain's **stationary distribution** π — the dominant left eigenvector, $P^{T}\pi = \pi$,
$\sum_i \pi_i = 1$ — is a canonical, deterministic summary of "which byte values this file's
structure keeps returning to": two files with the same encoding or packing style (two SQL
dumps, two PNGs, two exports from the same encoder) share π even when their exact bytes
differ completely.

π is computed by **power iteration** from the uniform start vector — the Perron–Frobenius
theorem guarantees convergence, and the fixed 512-iteration cap plus the L1 residual
$\lVert\pi_{t+1}-\pi_t\rVert_1 < 10^{-12}$ stop keeps the result bit-identical across machines
(the iteration order is fixed, so floating-point determinism holds).

**The distance.** Two profiles cluster by the **Hellinger distance**

$$
H(p, q) \;=\; \frac{1}{\sqrt{2}}\,\lVert\sqrt{p}-\sqrt{q}\rVert_2 \;=\; \sqrt{1 - \sum_i \sqrt{p_i q_i}} \;\in\; [0, 1]
$$

with the default ceiling at **0.30**. H = 0 for identical profiles, 1 for disjoint supports —
and because the Hellinger form is bounded and square-rooted, it is far less sensitive to
single-value spikes than the raw L1 distance would be.

### Regex pattern clustering and the rule builder

*Regex Name Matching* compiles your expression (case-insensitive, JavaScript syntax) and groups
each filename by its **first capture group** — the whole match when the pattern captures
nothing. A broken regex never organizes anything: the plan refuses with a note and the
preview shows zero moves. The **rule builder** composes ordered rules — each a join (ALL or
ANY) of conditions:

| Condition | The value shape | Reads bytes? |
| --- | --- | --- |
| Extension is | `.png, .jpg, .webp` (a comma/space list) | No |
| Name contains | a case-insensitive substring | No |
| Name matches | a JavaScript regex | No |
| Size at least / at most | a size string (`10 MB`) | No |
| True format is | a magic-byte label (`PDF documents`) | Yes (through the fingerprint pass) |

Rules evaluate top-down; the **first match wins**, a catch-all folder claims the unmatched,
and a file no rule claims stays exactly where it is. The rule sets persist in `localStorage`
and the builder carries a live sample-filename check that names the winning rule before you
ever run anything.

## The recovery contract

The organizer's undo is not a convenience — it is the same guarded contract the dispositions
carry, extended to the organized tree:

| Property | The implementation |
| --- | --- |
| Manifest-first | The `ORG-….recovery` file (the four-block SHA-256 checksum over entries + summary + destination + roots) lands **before the first byte moves** — a crash mid-run always leaves a replayable record. |
| The IndexedDB backup | The same manifest persists to the `Manifests` store with the `Kind: "Organize"` marker, so the browser-side copy survives the folder. |
| Verified moves | The browser path uses the native `move()` when the browser offers it, else the checksum-verified streamed copy + delete; the desktop path moves over absolute OS paths through the native bridge with the same conflict policy. |
| The vanished-source guard | Every source file is probed for existence before its move (the desktop build through the bridge's `pathExists`, the browser through the parent-handle resolution): a file deleted or moved after the analysis is a deliberate skip with the stale-row reason in the manifest entry and the completion toast — never a mid-flight failure. The DRY RUN names the same vanished sources, so the report never promises a move the real run would skip. |
| Idempotent undo | Replaying the manifest skips an entry whose original path already holds a same-size file ("already restored"), reports a vanished organized copy instead of failing, and walks the entries in reverse order so the deepest paths restore after their parents re-create. |
| The audit record | Every run writes an `Organize` operation record (counts, bytes, destination) to the IndexedDB history and a log line to the operations log. |
| The re-run guard | A second organization over an already-organized root never re-moves the destination tree — files inside the destination folder stay put, and the dry run names them. |
| The restored flag | A fully successful restore stamps the manifest with `RestoredAt` in the IndexedDB copy AND rewrites the on-disk `.recovery` file on both builds (the desktop bridge over the recorded absolute paths; the browser through the move's remembered destination handle — best-effort).

## The settings

The Settings dialog's seventh tab — **Organization** — carries the technique thresholds and the
destination contract:

| Setting | Default | Range | What it owns |
| --- | --- | --- | --- |
| Jaccard floor | 0.60 | 0.10 – 0.95 | Textual Fingerprinting + MinHash-LSH (the dialog's slider overrides per run) |
| SimHash Hamming ceiling | 5 bits | 0 – 24 | SimHash Structural Similarity |
| Histogram distance ceiling | 0.30 | 0.05 – 0.90 | Image Color Histograms (Bhattacharyya) |
| Markov distance ceiling | 0.30 | 0.05 – 0.90 | Markov Spectral Profiles (Hellinger) |
| Content sample budget | 8 KB | 2 – 64 KB | The head bytes the fingerprint lanes read per file |
| Text sample budget | 4,096 chars | 256 – 16,384 | The sampled characters the text techniques tokenize |
| Destination folder | `_Organized` | any safe name | The folder inside the granted root (overridable per run) |
| Name-conflict policy | Suffix | Suffix / Skip / Overwrite | What an organized move does on a same-name collision |
| Dry run by default | Off | on/off | The dialog opens with the dry-run toggle pre-checked |

Every threshold also has the math reference above linked from the tab, and the numeric
ceiling bands clamp on import — a hand-edited settings file can never push a threshold
outside its sound range.

## When content sampling reads nothing — the honest zero

The By-Content techniques are the only ones that READ bytes, so they are also the only ones that can fail at reading. When not one file of a granted root can be sampled, the error no longer blames the grant — the file list itself (names, sizes, counts) came through that same grant, so "re-grant the folder" was a misdiagnosis. The message now carries the ACTUAL per-file failure reasons the sampling lanes collected (the first two, verbatim) and names the two real suspects: a permission/security refusal (re-granting helps) or another process locking the files (nothing DupeXam-side will). Every failure carries a real reason — a read error names its error text, a lane that died mid-job names the file it was reading, and a run that settled early names the unreported count — so the board can never render an empty reason (the old `the reads failed:  | ` bar, two nothings separated by a pipe). A belt-and-braces accounting also counts any job that never reported back, and a lane-silence watchdog retires a lane class that goes quiet mid-run (20 seconds with zero answers from every live lane): the remaining queue transfers to the main-thread inline fallback instead of hanging the analysis spinner forever. The name- and date-based techniques keep working in the same situation because they never open a byte.

| Failure shape on the board | What it means | What to do |
| --- | --- | --- |
| `the sample read failed (…)` with the error text | The file refused its head read — a permission refusal or a lock | Re-grant the folder when the text names a permission/security error; close the locking process otherwise |
| `the lane for “name” died mid-read (a worker error)` | The worker lane crashed while reading that file | Retry the analysis; a repeat names a hostile file (report it) |
| `N jobs never reported back — the sampling run settled early` | Jobs settled without answers (a lane class that died silently) | Retry; the retry runs through the remaining or the inline lanes |
| `(no reason was reported for this failure)` | A result carried no reason field at all | Retry — the placeholder guarantees the board is never blank |

## The worker pool

The fingerprint pass runs over the same lane governance the scan pool uses: the
Settings ▸ Performance ▸ Hash workers ladder resolves the lane count (auto = cores − 1,
clamped to the 1–32 band), the organizer's pool spins that many `organizer.worker.ts` lanes,
A crashing fingerprint computation always becomes a `Done` result with a null fingerprint (never a hang), and when no worker lane can be created — or every lane dies mid-run — the remaining jobs run on the MAIN THREAD (the inline fallback) with a cooperative yield every ~40 files, so the By-Content techniques still produce their clusters; fingerprint failures surface as toasts and plan notes, never console-only lines.
A lane-silence watchdog guards the whole class: 20 seconds with zero answers from every live lane retires the lanes and transfers the queue to that same inline fallback — a wedged worker bootstrap can never leave the analysis spinner running forever. The watchdog never fires over a legitimate PAUSE (the parked queue is silent by design; it re-arms on the first post-resume answer), and the pause itself is the scan's own contract: **Pause** parks the queue — an in-flight head-sample read finishes in under a second, nothing new dispatches — and **Resume** re-pumps it; the inline fallback parks the same way through a registered-waiter loop that never spins.
A cancelled dialog cancels its pool and reports exactly where it stopped — a cancelled-while-paused run unblocks its parked loop too. The UI thread never hashes — a 100,000-file analysis
leaves the workbench responsive.

## Where the organizer will not move a file

- **A folder granted through the browser's directory input on Firefox/Safari** (a read-only
  grant with no writable handle and no native bridge): the organizer refuses with the reason
  instead of exporting a copy — organizing is a *restructuring*, and a copy would leave a
  second tree behind. Use the desktop build, or grant the folder through the File System
  Access API (Chromium), where the in-root moves are writable.
- **A file inside the destination tree**: never re-moved (no loops).
- **A file that vanished between the analysis and the run** (deleted or moved by another tool after the plan was built): a deliberate skip — the entry records the stale-row reason ("the source file is no longer in its folder"), the completion toast carries the vanished count, and the undo manifest never replays the missing file. The desktop `move-file` bridge answers the same case as a typed skip, so a vanished file never surfaces as a mid-flight failure.
- **A scan running over the same roots**: the organizer locks until the scan settles (the
  enumeration would race the same tree).

### The three media techniques

| Technique | The signal | The gate | Detects |
| --- | --- | --- | --- |
| Visual Similarity (dHash grid) | The 64-bit difference hash over the 32×32 thumbnail the fingerprint lane decodes | Hamming distance ≤ 6 (the slider) | Near-duplicate photos — re-encodes, resized copies, brightness edits |
| Audio Fingerprints (spectral hash) | The head sample's byte-flow banding (the Markov/SimHash pair the lane already computes over audio extensions) | Hamming distance ≤ 8 | The same recording at different bitrates/containers, duplicated rips |
| Video Keyframe Hashing | The head+tail byte-flow cadence (the I-frame spacing a container's stream carries) | Hamming distance ≤ 8 | The same clip re-exported, trimmed variants |

All three are deterministic (the same bytes produce the same fingerprint), run in the same worker lanes, and name their non-participants in the plan notes. The rule set exports and imports as JSON (the Rule Builder's share contract); the organizer's move can strip EXIF/ID3 metadata on the desktop build (the privacy scrub toggle).
