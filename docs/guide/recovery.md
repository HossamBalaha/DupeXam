# Recovery

```{admonition} TL;DR
:class: tip
How to undo a move: load the OP-….recovery manifest in the Recovery dialog (Tools ▸ Recovery…), read the verify-only report, and restore byte for byte. The manifest-fields table documents all twelve fields — from FormatVersion and OperationId through the optional OS paths to ManifestSha256 and the per-file Entries — and the restore wizard is remembered-folders-first across four build cases: desktop with recorded absolute paths, desktop re-picks, Chromium's remembered handles, and the classic grant flow. Restores checksum-reverify every entry, are idempotent, lock the manifest once every entry is OK, clean up only actually-empty destination folders, and report mtime drift rather than hiding it.
```

{guilabel} How to undo a move: load the .recovery file, read the verify-only report, map the folders, and restore byte for byte.

## The move-and-restore cycle

```{mermaid}
sequenceDiagram
  participant U as You
  participant W as Move wizard
  participant D as Destination folder
  participant R as Recovery dialog
  U->>W: Pick destination & move
  W->>D: OP-….recovery manifest (BEFORE the loop)<br/>+ the remembered folder paths (desktop) / handles (browser)
  W->>D: File moves, checksum-verified
  W->>D: DupeXam-Log-OP-….txt / .json
  Note over D: A crash mid-loop still leaves a manifest
  U->>R: Load the .recovery file
  R-->>U: The identity line: app · version · format · created · destination
  R-->>U: Verify-only report: counts, required roots, checksum verdict
  alt the folders are remembered (desktop)
    U->>R: Restore with the remembered folders — one button, zero grants
  else the browser remembers the handles
    U->>R: Use the remembered folders — one permission ask each
  else
    U->>R: Grant the destination + the original root
  end
  R->>D: Read each moved file back
  R->>D: Verify SHA-256 against the manifest
  R->>U: Restore to the exact original paths<br/>with a per-entry report
  R->>D: Remove the emptied destination folders<br/>(only when they are actually empty)
```

## Loading a recovery file

Open the **Recovery** dialog (Tools ▸ Recovery…) and click **Load recovery file…** (the picker accepts `.recovery` and `.json` manifests). The loader validates that the file was produced by DupeXam, that its format version is supported, and that the manifest checksum matches the four blocks it covers — the entries, the summary, the destination name, and the source-root names. A tampered or corrupted file is rejected with the reason. Checksum validation and the restore logic live in `src/lib/dupexam/executor.ts` (the RecoveryEngine).

The moment a manifest loads, the dialog surfaces its **identity stamps**: the recorded `Application` and `ApplicationVersion` (DupeXam 0.1.0), the `FormatVersion` (v1), the creation timestamp, and the destination name — the exact `{ "FormatVersion": 1, "Application": "DupeXam", "ApplicationVersion": "0.1.0" }` header the file carries, rendered before any restore decision, so a recovery file from another tool or a future format version is visible at a glance.

The Operations dialog (Tools ▸ Operation history…) carries a shortcut on every move row: the **.recovery** chip jumps you straight into the Recovery dialog with the operation id pre-named — the toast names the `OP-….recovery` file and the destination folder it lives in, so the round-trip from audit history to restore is one click and one file picker.

## The manifest fields

| Field | What it holds |
| --- | --- |
| `FormatVersion` | The manifest format version (currently 1) — the loader rejects anything it does not support. |
| `Application` / `ApplicationVersion` | The producing app's name and version (shown in the dialog's identity line at load). |
| `OperationId` | The `OP-…` id shared by the manifest, the operation logs, and the operations history. |
| `CreatedAt` | The operation's creation timestamp. |
| `Mode` | The disposition mode — `MoveToFolder`. |
| `Destination` | `{ Name, StructureMode }` — the destination folder's granted name and whether the structure was preserved or flattened. |
| `DestinationOsPath` | Optional — the destination folder's **absolute disk path** as the desktop build recorded it at move time (the restore's remembered folder; a re-grant becomes unnecessary while the folder still exists). |
| `SourceRoots` | The roots the files came from, as `{ Idx, Name }` pairs — the restore asks for one handle per recorded name. |
| `RootOsPaths` | Optional — each source root's **absolute disk path** as the desktop build recorded it (the restore re-uses them without a re-grant). |
| `Summary` | `{ TotalFiles, TotalBytes, Succeeded, Failed }` — the operation's headline counts. |
| `ManifestSha256` | The four-block checksum over the entries, the summary, the destination name, and the source-root names — the integrity guard the loader and the restore both verify. |
| `Entries` | One record per file: `OriginalPath`, `OriginalRootName`, `OriginalRelPath`, `NewRelPath`, `Size`, `Sha256`, `Mtime`, `Status` (`OK` / `Failed` / `Skipped`), `Error`, and `NewPath`. |

## The verify-only report

Loading a manifest immediately reports what it holds — the entry counts (OK, failed, skipped), the required root names, and the checksum verdict — without granting a single folder. This is the verification pass: inspect a recovery file's contents and integrity before any restore decision. The manifest table beneath lists every entry's original path and status (the first 200 rows preview; the restore processes every entry).

## The restore wizard — the remembered folders first

The wizard's flow is now **remembered-folders-first** — you do not repeat what the move already recorded:

| Build | What the restore uses | What you do |
| --- | --- | --- |
| Desktop (the manifest carries `RootOsPaths` + `DestinationOsPath`) | The manifest's own recorded absolute paths — every one is probed for existence at load, and the native-fs bridge moves each file back over them. | One button: **Restore with the remembered folders** — no grants, no re-picks. |
| Desktop (a manifest written on another machine, or the folders moved) | The re-picked folders through the native picker. | Pick the destination + each original root once (the same one-click native dialog the move used). |
| Browser (Chromium) — the handles the move remembered in IndexedDB | The destination + root handles keyed by the operation id. | One click: **Use the remembered folders…** — each handle re-asks permission once (the browser's own prompt modal), never a fresh folder pick. |
| Browser (Firefox/Safari, or an old manifest) | The classic grant flow. | Grant the destination and one handle per original root — the missing-names warning lists exactly what is missing before anything runs. |

Because the manifest records every file's original root-relative path, restore returns each file to its exact original location, with conflict handling (suffix or skip) for the rare case that the original location is occupied again. The moved file is checksum-reverified on the way back. The restore is idempotent — and once a restore settles with **every entry OK, the manifest locks**: the restore buttons disable with an "Already restored" label and a notice card, both restore actions refuse with their own toast, and only loading a different recovery file clears the lock (a partial failure keeps the buttons, because those entries legitimately retry). No path re-risks a finished restore.

```{mermaid}
flowchart TD
  L[A .recovery manifest loads] --> V{The four-block checksum verifies?}
  V -- no --> X[Rejected — the file is not a valid manifest]
  V -- yes --> R[The verify-only report<br/>entry counts + required roots + the verdict]
  R --> W{Which folders does this build know?}
  W -- "Desktop: RootOsPaths + DestinationOsPath" --> P1{The recorded paths still exist?}
  P1 -- yes --> N[Native restore over the absolute paths<br/>one button, no grants]
  P1 -- no --> RE[Re-pick the destination + each root<br/>through the native picker]
  W -- "Chromium: handles remembered in IndexedDB" --> H[Use the remembered folders<br/>one permission re-ask per handle]
  W -- "Firefox / Safari / an old manifest" --> G[Grant the destination + one handle per root<br/>the missing-names warning lists the gaps]
  RE --> F
  H --> F
  G --> F
  N --> F[The restore loop: checksum-reverify each entry<br/>conflict suffix/skip + idempotent already-restored]
  F --> C[Cleanup: deepest-first removal<br/>of the emptied destination folders]
  F --> T[The per-entry restore report<br/>restored / skipped / failed + mtime drift]
  style N fill:#059669,color:#fff
  style F fill:#0369a1,color:#fff
```

## The emptied-artifacts cleanup

After a successful restore, the destination folder tree the move created can be an empty husk — the folders that held the restored entries are removed **deepest-first and only when they are actually empty**: the removal operation refuses a non-empty folder by construction (the desktop bridge runs `rmdir`, the browser path runs the non-recursive `removeEntry`), so a file that landed in the destination after the move keeps its folder alive. The restore report carries a `Cleanup: removed N emptied destination folders` line naming how many went; the recovery manifest and the operation logs themselves stay on disk (they are the evidence trail, not the artifacts tree).

## The restore report

The restore result is a per-entry table in the dialog — every entry with its outcome line: restored paths, skipped entries (with the reason), failures (a missing grant, a vanished file, a checksum mismatch), and the mtime verification. The counts headline the table (N OK · N failed); no outcome is narrated only through a toast.

## Mtime verification and its limit

Each restored file's modification time is verified against the manifest entry. Native moves (the File System Access API and the desktop build) preserve the timestamp; the browser's copy path — the ZIP-based exports that Firefox and Safari produce — cannot set mtimes, so a drift is reported in the restore report (`mtime drift: recorded → actual`) rather than hidden. The recorded timestamps stay in the manifest for reference. Restoring through the File System Access API works in a Chromium browser on desktop, using the same API the move used.
