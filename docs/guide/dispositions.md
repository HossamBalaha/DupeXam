# Dispositions

```{admonition} TL;DR
:class: tip
What happens to selected files: the three dispositions — move (the only recoverable one, writing an OP-….recovery manifest), trash (.dupexam-trash/<OpId>/ in the browser or the OS trash on desktop), and permanent delete (the typed DELETE gate) — compared in a table across recoverability, confirmation gates, what is written, and the Firefox/Safari fallback. Every wizard opens with a dry-run toggle, verifies each file's quick digest before acting, and carries a live progress strip whose Cancel the rest button is the single stop path. The page also covers the browser ZIP-export degradation (Delete is refused with the reason), where operation logs land, and how the results table prunes itself after an operation settles.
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

Every disposition verifies each file's quick digest against the scan-time sample before touching it — a file that changed since the scan is skipped with a named reason (the verification accepts both quick-hash algorithms, so an xxHash64 scan disposes exactly like a SHA-256 scan). Move reports each file's own failure reason; the per-operation audit record is failure-isolated (a full IndexedDB never flips a successful move into an error path).

| | Move | Trash | Delete |
| --- | --- | --- | --- |
| Recoverability | Recoverable — the `OP-….recovery` manifest restores every file byte for byte. | Not recoverable — no recovery file is produced. | Not recoverable — the files skip every trash. |
| Confirmation gate | The wizard's review list, with the Dry run toggle beside it. | An explicit **this operation is NOT recoverable** acknowledgement before the button enables. | Type the word `DELETE` (case-insensitive), with the **List the N files first** expansion rendering every target. |
| What is written | `<OpId>.recovery` + `DupeXam-Log-OP-….txt`/`.json` in the destination; the manifest also persists to the IndexedDB Manifests store. | The operation log inside `.dupexam-trash/<OpId>/` (browser) or the OS trash (desktop). | Only the audit record in the operations history. |
| Firefox / Safari | Exports a bundled ZIP of copies + the manifest — the source is never touched. | The same ZIP export + manifest. | Refused with the reason rather than silently no-oping. |

## Dry run, progress, and cancel

Every wizard opens with a **Dry run** toggle — the exact destination paths render without touching a file, and the report replaces the disposition. The default state of the toggle is a setting (Settings ▸ Scan ▸ Dry run by default). Once a real operation runs, the wizard locks every configuration input (the choices were consumed when the operation started) and carries a live progress strip — the done/total counter, a progress bar, and the current file's path.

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

**Move** on the Results view toolbar opens the wizard: it collects the destination, the structure mode (preserve or flatten), and the conflict policy (suffix, skip, or overwrite), shows a review list, then executes. Before any file moves, DupeXam verifies the source digest — a file that changed since the scan is skipped with a named reason, never moved blind. The destination receives `<OpId>.recovery` — the undo manifest, checksum-validated by the four-block SHA-256 over the entries, summary, destination name and source-root names — plus `DupeXam-Log-OP-….txt` and `.json`, the human and machine readable operation logs. The pre-move manifest is also persisted to the IndexedDB Manifests store, so a copy survives beside the destination even if the disk copy is lost. This is the only recoverable disposition.

## App trash (not recoverable)

**Trash** on the Results view toolbar moves files out of your tree. In the desktop build the files go to the operating system's trash (Finder, the Windows Recycle Bin, the Linux trash) through the Electron preload bridge; in a browser they move into a hidden `.dupexam-trash/<OpId>/` folder inside a location you pick, preserving structure, with the operation log written there. Before you confirm, the wizard states it plainly: **this operation is NOT recoverable** — no recovery file is produced, and DupeXam provides no way to return the files. You must acknowledge it before the button enables.

## Permanent delete (not recoverable)

**Delete** on the Results view toolbar removes the files permanently after you type the word `DELETE` (case-insensitive). The **List the N files first** expansion renders every removal target before the typed gate, so the confirmation names exactly what leaves. The wizard states it plainly: the files do not go to any trash and no recovery file is produced; only the audit log remains. Source-digest verification runs here too — a file that changed since the scan is skipped with the reason.

## The Firefox/Safari export path

On browsers without the File System Access API, Move and Trash export the selected files as one bundled ZIP of copies plus the standard `OP-….recovery` manifest — the source folder is never touched. The ZIP supports DEFLATE compression through the browser's CompressionStream (Settings ▸ Scan ▸ Compress the ZIP export; store-only where the API is missing), always downloads a sidecar `.sha256` checksum file, and the manifest inside verifies exactly like a move manifest. Delete is refused with the reason rather than silently no-oping.

## Where logs land and what is recorded

Move and trash logs land inside the operation folder automatically. Every operation is recorded in the operations audit history — the Operations dialog (Tools ▸ Operation history…) and the Operations tab of the bottom panel (`Ctrl+J`) — with its mode, volume, and recoverability state, persisted in the IndexedDB `Operations` store, and exportable as CSV. The wizards, the RecoveryEngine, and the manifest format live in `src/lib/dupexam/executor.ts`.

## After the operation

The results table prunes itself the moment a disposition settles: disposed members leave the table, singleton survivors splice out of their groups (a group that no longer holds duplicates disappears), and the wasted totals recompute over what remains. The selection, the keeper marks, and the pins keep only their surviving members — a keeper whose group dissolved goes with it — so the toolbar's counts and the footer's chips stay honest without a rescan. The Overview folder bars follow the pruning too; only a new scan resets the picture entirely.
