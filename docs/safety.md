# Safety model

```{admonition} TL;DR
:class: tip
This page explains why a duplicate claim is trustworthy and how the app refuses unsafe actions. A pair only reports after the quick checksum and the confirming full SHA-256 both collide (with byte verification on, members also compare literally), and every removal re-checks the source first — trash and delete skip a file that changed since the scan with a named reason; a move re-verifies and moves the file's CURRENT bytes (a fresh size + SHA-256 in the manifest). The disposition ladder table covers all three dispositions — move (recoverable, .recovery manifest), trash and delete (both plainly labeled NOT recoverable, with delete requiring the typed DELETE gate) — each with a dry-run toggle and a live cancel, and there is no synthetic data path: every record comes from a granted root.
```

{guilabel} Why a duplicate claim is trustworthy, and how the app refuses unsafe actions.

## Verification before action

A file pair is only reported as a duplicate after bytes agree: size equality (Stage 1) is treated as a hint, never proof; the quick checksum (Stage 2 — a size-salted sample of the head, middle and tail 64 KB bands) and the confirming full SHA-256 (Stage 3) must both collide; and with byte verification on, members are compared literally (Stage 4). Cryptographic collisions are not a practical concern — the literal stage exists because some workflows want the strongest possible guarantee before deletion.

The dispositions inspect the source before acting: trash and delete skip a changed file with a named reason instead of acting blind; a move re-verifies at move time and moves the file's CURRENT bytes — the manifest entry carries the fresh size and a fresh SHA-256, so the recovery contract stays verifiable. A vanished file is skipped (a stale row) and prunes from the results.

## Non-recoverable actions are labeled

Trash and permanent delete state it before confirmation: **this operation is NOT recoverable**. Delete requires typing the word DELETE (after the "List the N files first" expansion renders every removal target); trash requires the acknowledgment checkbox. No recovery file is produced for either, and the interface says so at the moment of decision, not after. Every wizard opens with a **dry run** toggle — the exact destination paths render without touching a file — and a running operation carries a live progress bar with a "Cancel the rest" button that stops at the next file.

## No synthetic records exist

Every record comes from a granted root — the app offers no demo generator and no seed — so every disposition acts on real files. The executors validate each record before acting.

## The disposition ladder

| Disposition | Destination | Recovery file | Confirmation gate | Dry run |
| --- | --- | --- | --- | --- |
| **Move** | A folder you pick (structure preserved or flattened) | `.recovery` manifest beside the copies + an IndexedDB copy | The wizard's review step | Yes |
| **Trash** | `.dupexam-trash/<operation id>/` inside the picked root (the OS trash on the desktop build) | None — stated before confirming | The reviewed trash-root step | Yes |
| **Delete** | Removed from disk | None — stated before confirming | Type `DELETE` after the list-first expansion | Yes |

```mermaid
flowchart TB
    S[The selection<br/>the crossed members] --> V{Source digest<br/>still matches?}
    V -- no --> SKIP[Skipped with a named reason<br/>the file is untouched]
    V -- yes --> D{Disposition}
    D -- Move --> M[Copies land + the .recovery manifest<br/>RESTORABLE]
    D -- Trash --> T[.dupexam-trash / OS trash<br/>NOT restorable]
    D -- Delete --> X[Permanent removal<br/>NOT restorable]
    M --> R[Restore reads the manifest<br/>validates every checksum]
    style M fill:#059669,color:#fff
    style R fill:#059669,color:#fff
    style T fill:#d29922,color:#000
    style X fill:#cf222e,color:#fff
```

On a browser without the File System Access API (Firefox, Safari) the write dispositions degrade: Move and Trash export a bundled ZIP of copies plus the recovery manifest to your downloads — the source folder is never touched — and Delete is refused with the reason. A **dry run never exports**: it renders the report, not the disposition.

## The recovery contract

Moves write a checksummed `.recovery` manifest before the first file moves (and persist a copy to the IndexedDB Manifests store beside the destination copy); restoring validates the checksum first, rejects tampered files, verifies presence at the destination, and returns each file to its exact original path. The restore report lists every entry with its outcome, and each restored file's modification time is verified against the manifest — the browser's copy path cannot set mtimes, so a drift is reported in the report, never hidden. Loading a manifest alone is read-only: the verify-only report shows the entry counts, the required roots and the checksum verdict without granting anything.
