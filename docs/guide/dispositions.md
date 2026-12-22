# Dispositions

```{admonition} TL;DR
:class: tip
What happens to selected files: the three dispositions — move (the only recoverable one, writing an OP-….recovery manifest), trash (.dupexam-trash/<OpId>/ in the browser or the OS trash on desktop), and permanent delete (the typed DELETE gate) — compared in a table across recoverability, confirmation gates, what is written, and the Firefox/Safari fallback. Every wizard opens with a dry-run toggle, inspects the source before acting (trash and delete skip files that changed since the scan; a move re-verifies and moves the file's CURRENT bytes), and carries a live progress strip whose Cancel the rest button is the single stop path. The page also covers the browser ZIP-export degradation (Delete is refused with the reason), where operation logs land, and how the results table prunes itself after an operation settles.
```

{guilabel} What happens to selected files: move (recoverable), trash (not recoverable), or permanent delete (not recoverable) — each through its wizard from the Move / Trash / Delete buttons on the Results view toolbar.

## Choosing a disposition

```{mermaid}
flowchart TD
  A[N files selected] --> B{Need them back later?}
  B -- yes --> C[Move<br/>recoverable via .recovery manifest]
  B -- no --> D{Comfortable with permanent loss?}
  D -- no --> E[Trash<br/>.dupexam-trash folder or the OS trash<br/>not recoverable]
  D -- yes --> F[Delete<br/>typed DELETE gate<br/>permanent]
  C --> G{Browser has the<br/>File System Access API?}
  G -- no --> H[Export the bundled ZIP<br/>+ manifest — source untouched]
  G -- yes --> I[Native move + manifest]
  style C fill:#059669,color:#fff
  style E fill:#b45309,color:#fff
  style F fill:#b91c1c,color:#fff
```

Every disposition inspects the source before touching it (the inspection accepts the scan's quick-hash algorithm — any of the eight in the registry): trash and delete skip a file that changed since the scan with a named reason, while a MOVE re-verifies at move time and moves the file's CURRENT bytes — the manifest entry carries the fresh size and a fresh SHA-256, and the toast names the "moved with fresh bytes" board. A vanished file (a stale row) is skipped everywhere and prunes from the results (the old note said "both quick-hash algorithms, so an xxHash64 scan disposes exactly like a SHA-256 scan). Move reports each file's own failure reason; the per-operation audit record is failure-isolated (a full IndexedDB never flips a successful move into an error path).

### Retrying the not-done rows

A settled move, trash or delete that ended with failures (or deliberate conflict skips) leaves exactly those **not-done rows selected** in the results table, and its completion toast carries a **Retry the N not-done files** action — one click re-runs the SAME disposition (the same destination, structure mode, conflict policy, trash root or secure flag) over exactly the pinned row set, so a mid-session selection change can never redirect a destructive retry. Rows that left the results between the run and the retry (restored, re-organized, pruned) are skipped by name and reported in the retry's own note; when none survive, the retry refuses with the reason instead of disposing whatever is currently selected. The desktop build additionally paces every native mutation through a single-paced retry: a rate-limited call waits out the limiter's one-second window and tries once more, so an over-budget second can no longer fail hundreds of files permanently.

| | Move | Trash | Delete |
| --- | --- | --- | --- |
| Recoverability | Recoverable — the `OP-….recovery` manifest restores every file byte for byte. | Not recoverable — no recovery file is produced. | Not recoverable — the files skip every trash. |
| Confirmation gate | The wizard's review list, with the Dry run toggle beside it. | An explicit **this operation is NOT recoverable** acknowledgement before the button enables. | Type the word `DELETE` (case-insensitive), with the **List the N files first** expansion rendering every target. |
| What is written | `<OpId>.recovery` + `DupeXam-Log-OP-….txt`/`.json` in the destination; the manifest also persists to the IndexedDB Manifests store. | The operation log inside `.dupexam-trash/<OpId>/` (browser) or the OS trash (desktop). | Only the audit record in the operations history. |
| Firefox / Safari | Exports a bundled ZIP of copies + the manifest — the source is never touched. | The same ZIP export + manifest. | Refused with the reason rather than silently no-oping. |

## Dry run, progress, and cancel

Every wizard opens with a **Dry run** toggle — the exact destination paths render without touching a file, and the report replaces the disposition. The preview resolves names under the **same conflict policy the real run uses** (a skip-policy preview shows the skip, an overwrite preview shows the plain name), and the dry run honors the cancel probe and reports progress like the real one — a huge tree's preview is never a progress-free block. The default state of the toggle is a setting (Settings ▸ Scan ▸ Dry run by default). Once a real operation runs, the wizard locks every configuration input (the choices were consumed when the operation started) and carries a live progress strip — the done/total counter, a progress bar, and the current file's path.

```{mermaid}
flowchart TD
  A[The operation runs] --> B[Progress strip<br/>done / total · the bar · the last path]
  B --> C{The user clicks the footer's<br/>Cancel — the ONE stop path}
  C -- "the themed confirm:" <br/>Cancel the rest --> D[The cancel probe arms]
  C -- "Keep it running" --> B
  D --> E[Stops at the next file<br/>finished files stay done<br/>the manifest carries the truth]
  B --> F[The operation settles<br/>the wizard closes itself]
  style E fill:#b45309,color:#fff
  style F fill:#059669,color:#fff
```

The footer's **Cancel** button — the one beside the wizard's action button — is the single stop path: while an operation runs it reads **Cancel the rest…** and opens the themed confirmation (Cancel the rest / Keep it running), so an accidental click can never orphan a long-running move behind a closed dialog. The already-finished files stay done; the recovery manifest and the log record every skipped file. Escape, the X and an outside click during a run route through the same confirmation instead of dismissing the wizard.

## Move to folder (recoverable)

**Move** on the Results view toolbar opens the wizard: it collects the destination, the structure mode (preserve or flatten), and the conflict policy (suffix, skip, or overwrite), shows a review list, then executes. Before any file moves, DupeXam re-verifies the source: a changed file still moves — its CURRENT bytes land, the manifest entry carries the fresh size and a fresh SHA-256 (with an honest "Moved the file's CURRENT bytes — it changed since the scan" note), and the copy-vs-source verification inside the move still guards a mid-write mutation. Only a vanished file (a stale row) is skipped, never moved blind. The destination receives `<OpId>.recovery` — the undo manifest, checksum-validated by the four-block SHA-256 over the entries, summary, destination name and source-root names — plus `DupeXam-Log-OP-….txt` and `.json`, the human and machine readable operation logs. The pre-move manifest is also persisted to the IndexedDB Manifests store, so a copy survives beside the destination even if the disk copy is lost. This is the only recoverable disposition.

## App trash (not recoverable)

**Trash** on the Results view toolbar moves files out of your tree. In the desktop build the files go to the operating system's trash (Finder, the Windows Recycle Bin, the Linux trash) through the Electron preload bridge; in a browser they move into a hidden `.dupexam-trash/<OpId>/` folder inside a location you pick, preserving structure, with the operation log written there. Before you confirm, the wizard states it plainly: **this operation is NOT recoverable** — no recovery file is produced, and DupeXam provides no way to return the files. You must acknowledge it before the button enables.

## Permanent delete (not recoverable)

**Delete** on the Results view toolbar removes the files permanently after you type the word `DELETE` (case-insensitive). The **List the N files first** expansion renders every removal target before the typed gate, so the confirmation names exactly what leaves. The wizard states it plainly: the files do not go to any trash and no recovery file is produced; only the audit log remains. Source-digest verification runs here too — a file that changed since the scan is skipped with the reason.

## The Firefox/Safari export path

On browsers without the File System Access API, Move and Trash export the selected files as one bundled ZIP of copies plus the standard `OP-….recovery` manifest — the source folder is never touched. The ZIP supports DEFLATE compression through the browser's CompressionStream (Settings ▸ Scan ▸ Compress the ZIP export; store-only where the API is missing), always downloads a sidecar `.sha256` checksum file, and the manifest inside verifies exactly like a move manifest. Delete is refused with the reason rather than silently no-oping.

## Where logs land and what is recorded

Move and trash logs land inside the operation folder automatically. Every operation is recorded in the operations audit history — the Operations dialog (Tools ▸ Operation history…) and the Operations tab of the bottom panel (`Ctrl+J`) — with its mode, volume, and recoverability state, persisted in the IndexedDB `Operations` store, and exportable as CSV. The wizards and the manifest format live in `src/lib/dupexam/executor.ts`; the RecoveryEngine (and `ValidateRecoveryRoots`) live in `src/lib/dupexam/recovery.ts`, re-exported from the executor module.

## Restoring: the recovery dialog

Tools ▸ **Recovery** (or a manifest chip in the operations history) loads any `OP-….recovery`
or `ORG-….recovery` file. The load row prints a friendly one-line summary — which undo record,
how many entries, how many bytes, how many moved — never a raw JSON fragment; the manifest card
beneath carries the full identity (the operation id, the format version, the application
stamp, the destination, the entry-by-entry table with wrapping long paths). The desktop build
resolves the folders the operation itself remembered (no re-grant while they exist); a browser
re-grants the destination and the original root, and the restore replays every entry to its
exact original path, idempotently, with a per-entry report.

**A fully successful restore settles the manifest for good**: the app stamps `RestoredAt` into
the IndexedDB copy and rewrites the on-disk `.recovery` file on both builds (the desktop bridge, or the browser's remembered destination handle — best-effort). Loading a
stamped manifest keeps the restore buttons locked across sessions and reloads, and the Smart
Organizer's Undo Last Organization skips it — **no recovery executes twice**. A partial failure
stamps nothing: the buttons stay open for the retry.

## After the operation

The results table prunes itself the moment a disposition settles: disposed members leave the table, singleton survivors splice out of their groups (a group that no longer holds duplicates disappears), and the wasted totals recompute over what remains. The selection, the keeper marks, and the pins keep only their surviving members — a keeper whose group dissolved goes with it — so the toolbar's counts and the footer's chips stay honest without a rescan. The Overview folder bars follow the pruning too; only a new scan resets the picture entirely.
