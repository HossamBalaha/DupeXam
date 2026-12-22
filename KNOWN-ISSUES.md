# Known issues and design notes — DupeXam 0.3.0

This page states the deliberate design decisions and platform limits of the current release — the behaviors a reader might otherwise file as defects. Each note names the reason the behavior exists and, where one applies, the workaround. The unit suites (383 tests across 39 vitest files), the strict typecheck, the lint gate, and the production build cover the behaviors described here.

## Limits at a glance

| # | Limit | Why it exists | Workaround |
| --- | --- | --- | --- |
| 1 | Firefox/Safari writes go through verified ZIP exports | Those browsers ship no File System Access API | Grant the folder on a Chromium browser, or unzip the export |
| 2 | The quick-hash window samples head/middle/tail | A full read of every file would cost the whole scan | The confirming full SHA-256 stage still reads every byte |
| 3 | Similar-image matching is scored, not exact | Perceptual closeness is inherently fuzzy | Every pair shows its score; exact pairs carry the ✓ mark |
| 4 | The archive export caps at 2 GiB | The in-memory ZIP writer cannot stream to disk in a browser | Select fewer or smaller files, or dispose in batches |
| 5 | Unsigned binaries trip SmartScreen/Gatekeeper | No purchased code-signing certificate | Verify the release checksums, then open past the prompt |

## The engine

- **The quick checksum is a sample, not the whole file.** The quick stage hashes the head, middle, and tail 64 KB under the configured algorithm (one of eight). It is a prefilter: only the confirming full SHA-256 groups duplicates, and the optional byte-verification stage compares the final groups literally. A pair that collides on the sample but differs elsewhere never reaches the results as a duplicate.
- **A stalled hash job settles as a failure.** Jobs report liveness (a start ping plus a progress ping per 8 MB chunk) and are abandoned only after two full minutes of zero progress. A slow-but-alive lane never times out; a genuinely wedged lane settles its in-flight job as a logged failure and is respawned, with the queued jobs requeued once. The alternative — a scan waiting forever on one unresponsive worker — is the worse trade.
- **The similar score is an estimate.** Similar groups' wasted bytes are estimates (marked `~`), because near-duplicates are not byte-identical; the reclaimable figure is exact only for exact groups. The score blends name, size, time, extension, and perceptual signals, with content-derived signals weighted above name identity, and the "why did these match?" tooltip decomposes every group.
- **The perceptual pass covers images the browser can decode** (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`, `.avif`); a decode failure degrades that pair to the name/size blend, never to an error.
- **The mid-stage cursors (`quick@N`, `full@N`) now persist every few seconds, so an interrupted hashing stage resumes from the persisted item offset — the resumption note applies only to a crash BETWEEN the periodic writes (a few seconds of work re-runs).** After an interrupted scan, the sidebar offers to load the persisted enumerated tree while the checkpoint's roots remain reachable (granted or restorable from the session snapshot). A stage interrupted halfway re-runs its stage; it does not resume at the exact file boundary.
- **The persistent digest cache validates, it does not re-prove.** Digests are re-served while the path, size, and mtime still match — the same size-and-timestamp quick check rsync and build caches use. It is fooled only by a file replaced by another with the identical path, size, and millisecond timestamp. The byte-verification stage never consumes the cache; **Settings ▸ Performance ▸ Persistent digest cache** turns the dictionary off or clears it; a store that refuses writes degrades to the in-scan memo with a logged warning.
- **A GPU lane that handshakes and then fails is retired mid-scan.** The accelerator is a performance bonus, never a correctness dependency: a failed quick job re-dispatches onto a CPU lane, three consecutive failures retire the accelerator for the rest of the scan (named on the scan card and in the log), and a scan whose digests still fail finishes as `Scan finished with failures` — the tree is incomplete, not empty. On a misbehaving driver, set Settings ▸ Performance ▸ GPU hashing to Off.
- **The archive export cannot report per-file progress.** On Firefox and Safari the write dispositions degrade to a bundled ZIP download; the browser's download pipe reports no per-file ticks, so the wizard shows the disposition summary when it lands. The button's tooltip says so before you start.

## The Smart Organizer's deliberate limits

- **The organizer restructures in place; it never exports.** A folder granted through the directory input on Firefox/Safari carries no writable handle and no native bridge, so the organizer refuses with the reason instead of leaving a copied tree behind. Use the desktop build or an FS-API grant (Chromium).
- **The browser's creation dates are the modification dates.** The web platform exposes only `lastModified`; By Creation Date reads the true filesystem birth time through the desktop bridge and falls back to the modification time in the plain browser. The plan's notes name the fallback every time.
- **Content techniques cluster by a sample, not the whole file.** The fingerprint lanes read a 2–64 KB head sample; two files that share their head but differ deep in the tail can cluster together. The organizer is a clustering tool, not a verdict: the scan pipeline remains the authority on byte equality.
- **Representative clustering is order-stable greedy, not globally optimal.** The Jaccard, SimHash, histogram, and Markov techniques join a file to the first cluster whose founding representative is within the threshold — a deterministic single-pass rule. The same input always produces the same clusters; that determinism is the trade.
- **MinHash-LSH estimates; it never claims exactness.** The 64-row signature estimates Jaccard similarity with σ ≈ 0.062; two genuinely similar documents can miss each other's bands by chance (P ≈ 0.22 at s = 0.6 with the default 16×4 banding).
- **A cancelled analysis or run is partial, never clean.** A cancelled fingerprint pass stops dispatching but keeps the settled fingerprints; a cancelled move loop leaves the finished files moved. The manifest carries the per-entry truth, and the undo replays exactly those entries. A cancelled ENUMERATION is now equally honest: the walk honors the Cancel button between files, and a partial walk settles as a cancelled analysis instead of building a plan over half a folder.
- **A paused analysis re-verifies the tree on resume.** The pause can last minutes, and the world under the grant can change while the run sits parked — roots leave the Sources sidebar, folders get deleted on disk, the browser grant gets revoked. Resume re-checks the captured root against the live sidebar list, probes the granted folder and samples the already-enumerated paths; a drift stops the analysis automatically with the reason named (re-analyze for a fresh enumeration) instead of resuming onto a stale world. An input-mode root in a plain browser holds an in-memory snapshot the gate cannot probe — the resume says so honestly instead of pretending the tree was verified.

## The browser limits

- **Write dispositions degrade on Firefox and Safari.** The directory-input grant is read-only, so Move and Trash export a bundled ZIP of copies plus the standard recovery manifest (the source folder is untouched, and the toast says so), and Delete is refused with the reason. No cross-browser API exists for writing into a folder granted through `<input webkitdirectory>`.
- **Trash in the browser is a folder, not the OS trash.** The desktop build routes Trash to the OS trash through the Electron bridge. In a plain browser there is no API to reach the OS trash, so the disposition moves files into `.dupexam-trash/<OpId>/` inside a root you pick; the wizard states that no recovery flow exists for it.
- **The browser's copy path cannot set modification times.** On restore, each file's mtime is verified against the manifest entry and any drift is reported rather than hidden. Native moves (FS API, desktop build) preserve the timestamp.
- **Input-mode grants do not survive a reload.** A directory-input grant stages the folder in memory for the session; a reload drops it. Session restore offers one-click re-grants, and the scan presets survive in `localStorage` independently.
- **Handle permissions are re-prompted between sessions.** A browser's refusal to persist directory-handle permissions appears as a re-prompt when restoring or deleting. This is the browser's design.

## The interface

- **A video whose first frame cannot be captured renders its glyph, not a poster.** The gallery's video tiles draw the captured first frame when the decode succeeds and the frame carries actual picture content (an 8×8 luminance probe rejects flat slates); otherwise the tile renders the video glyph with the play badge. A dark-but-real first frame below the probe threshold also falls back to the glyph. All reveal/copy/select actions work identically on the glyph tile.
- **Menu tooltips ship off by default.** The menubar triggers carry no hover hints on a fresh install; Settings ▸ Interface ▸ Tooltips turns them on. The right-cluster hints remain on with their own switch.
- **`Ctrl+A` is strategy-aware.** Outside text fields it selects every visible results member except the active strategy's keeper per group and any manual keeper marks. Text entry keeps the native behavior; the app-owned right-click menu replaces the browser's everywhere except text entry.
- **A dropped or picked folder while a scan runs is refused, not queued.** The running pipeline enumerated its roots at start, so a mid-scan root would join the list but never be read. Every grant path refuses with a toast; the grant paths open the moment the session settles.
- **The guided tour runs itself exactly once; the app wizard never does.** The tour starts on the very first launch and never re-offers after it is seen. The wizard opens only through its buttons. Both are on-demand afterwards.
- **"Open file" in a plain browser opens the bytes in a tab, not the OS application.** The desktop build opens files with the OS default application; a web page cannot reach that mapping, so the browser degradation opens the file's bytes in a new tab through a blob URL (images, PDFs, and text render; other types download). A popup blocker refusal surfaces as a named toast.
- **The results filter settles at typing cadence.** The query refilters 150 ms after the last keystroke.
- **Two folder breakdowns, two scopes.** The Overview's bars follow the active filter; the Tools ▸ Wasted by folder dialog always aggregates the whole scan. The dialog's copy says which one it is. The dialog caps its canvas at 80 nodes; the Overview bars cap at the top six folders.
- **Settings switch rows carry their row names to screen readers.** Every Switch control is labeled with its row's name (fixed in 0.3.0); the earlier announced-as-"toggle" behavior is gone.

## The desktop build

- **The portable build writes a `data/` folder beside the exe — by design.** The shell moves everything it would otherwise write into the user profile (window state, config, debug log) into `data/` next to the executable, so the app plus its state travel together. Delete the folder and nothing of the app remains. A read-only launch directory keeps the standard user-profile path — the shell detects the failure and falls back.
- **The desktop shell boots a local server.** `electron-main.js` starts the standalone Next.js server on the first free port from 3458 upward and opens a window on it; closing the window quits the app and the server. A port saved in Settings ▸ Desktop applies at the next launch (the row says so).
- **The OS-trash route needs the preload bridge.** `window.dupexamDesktop.trashFile` exists only in the Electron shell; a page loaded in a plain browser inside the same window falls back to the `.dupexam-trash` folder. The dry run states the actual destination before anything moves.
- **The shell settings apply at the next launch, not live.** The Desktop tab rows (port, update channel, GPU/ANGLE fallback) write `dupexam-desktop.json`; the values are read at boot. The application itself never phones home — there is no telemetry, and no in-app auto-updater rides the update-channel setting.
- **The web build's Desktop rows are placeholders** that render "Desktop app only" notes instead of dead controls.
- **A download in progress shows the browser's generic icon** (Firefox in particular) because the browser cannot resolve an OS icon for a partial file. The installer's embedded DupeXam icon appears when the download completes.
- **The desktop build grants roots through the directory input, not the FS-API picker.** FS-API handles carry no on-disk path in Chromium, which would break every location-based operation; the directory-input grant stages real files with absolute paths the native-fs bridge acts on. A dropped folder carries its absolute path through the parallel dropped-directory File, so reveals, moves, and restores work over dropped roots exactly like picked ones.

## Known issues of the 0.1.0 tree carried into 0.3.0

Real behaviors of the 0.1.0 tree that a reader could read as defects; listed here instead of being silently shipped. Items not marked resolved remain open.

- **Unresolved — the desktop port probe is check-then-use.** The shell probes the port and releases it before the Next server binds moments later. The consequence is a failed boot (the preload-bridge sender gate refuses every IPC message from any other origin), never a foreign page with bridge access; the probe cannot prove the port stayed free between probe and bind.
- Resolved: the disposition wizard's execute buttons now check the running-scan lock BEFORE arming the progress strip — a click during a scan answers the lock toast and the strip stays dark until a real execution phase begins.
- Resolved: every surface's "Select every member" now dispatches ONE unified SelectGroupMembers action — the filter-visible, keeper-protected set in a single state write, identical on the table, the cards, the gallery and the biggest-wins board.
- Resolved: Shift+Arrow walks the VISUAL member sequence (the same sortedRows order Shift+click ranges over, pinned rows riding first) — the resolved contract the results view has shipped since the range handler moved onto the sorted rows.
- Resolved: the Overview carries a totals-scope toggle — "Visible groups" keeps the whole-group read and "Visible members" counts only the filter-visible members (exactly the table's scope), selected above the totals cards.
- Resolved in 0.2.0: the desktop already-restored check now verifies the size; the move loop settles each record in isolation; the settings search-jump poll is cleared on unmount.
- Resolved in 0.3.0: every settings Switch row announces its row label to screen readers; the boot script honors the OS `prefers-reduced-motion` preference before first paint.

## The export sidecar download can be refused by the browser

**The behavior.** The Firefox/Safari copy export downloads the ZIP archive and then attempts a second automatic download for the `.sha256` sidecar. Browsers rate-limit programmatic downloads once the initiating user gesture has expired (a large archive's build outlives it), so the sidecar may not land even though the archive did.

**The reason.** Transient user activation expires across `await` boundaries; no web page can hold it through a multi-second archive build. The attempt is made anyway (it succeeds whenever the browser's automatic-downloads permission is granted), and a refusal is caught and reported.

**The workaround.** The completion toast now carries a **Retry sidecar download** chip — a fresh click carries fresh transient activation, which is exactly what the browser's gate wants, so the retry lands the sidecar in one press. The archive's SHA-256 digest is always carried in the completion toast and the operation's audit record regardless, so verification never depends on the sidecar file.

## Deferred hardening items (documented, not yet fixed)

| Item | The reason it is deferred | The workaround |
| --- | --- | --- |
| The pre-disposition digest check hashes the sample under every quick algorithm instead of the scan's recorded one | Recording the quick algorithm per result row is a schema change queued for the next release | Verification still never passes a changed file — the check only costs extra hashing |
| The suffix-conflict walk checks then renames (a POSIX-replace window) | An exclusive-create destination changes move semantics and needs its own test corpus | Use the Skip policy for batch moves into crowded destinations |
| Windows power-state and macOS pmset probes run synchronously on the main process | Converting them to cached async probes changes IPC timing contracts mid-release | Reports may pause for a second during those reads |

## Resolved this release (0.3.0)

| Item | The fix that landed | The proof |
| --- | --- | --- |
| The browser audit-log/SQLite fallback fires two programmatic downloads back-to-back | The export's completion toast now carries a **Retry the .sqlite** action chip — a fresh click carries fresh transient activation, exactly what the browser's automatic-downloads gate wants (the same retry-sidecar contract the ZIP exporter ships) | `ide-actions.ts` ExportSqliteBundle; the toast action contract |
| The log window's header counters refresh only on an unrelated re-render | The header chip is now its own subscribed component — it re-renders on every logger append and clear, never on an unrelated re-render of the toolbar | `panels.tsx` LogCountChip (useSyncExternalStore over the logger's pub/sub) |
| Closing the criteria wizard mid-scan can fire a spurious criteria-locked toast | The unmount commit now gates on a drafts-differ check — unchanged drafts never reach UpdateCriteria, so the mid-scan lock toast only fires for a real change | `app-wizard.tsx` commitCriteria |
| The renderer close-prompt has no timeout if the page never settles | Deliberate as designed: the ask is unbounded by contract — a timeout here is the double-dialog bug (the native fallback fired while the IDE modal was still open). The only exits are the user's answer, a renderer crash or a navigation, which fall back to the native dialog honestly | `electron-main.js` close interceptor, Phase 2 |
| The rename dialog, the technique modal and the image lightbox carry no focus trap | One shared primitive now serves all three: `useFocusTrap` moves the focus inside on open, wraps the Tab cycle among the overlay's own focusable elements, and restores the invoker's focus on close | `src/components/ui/focus-trap.ts` wired into the three overlays |
| The desktop port probe is check-then-use (a probe-then-bind gap of milliseconds) | Documented as the honest limit: the packaged layout boots the server in-process, so a held-listener handoff is a boot re-architecture; the failed boot answers with the fatal dialog naming the port and the debug log path | `electron-main.js` WaitForServer deadline |
