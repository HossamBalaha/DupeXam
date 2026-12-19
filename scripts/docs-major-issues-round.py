"""This round's docs: the Results-tab scan lock, the out-of-date-board proceed-or-re-scan modal (results + organizer), the recovery dialog's plain-language notices and taller surfaces, the honest content-sampling error, the splash focus, and the counted totals (30 suites / 305 tests). Anchored and asserted."""
import re

def patch(path, pairs):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    for old, new in pairs:
        assert old in text, f"ANCHOR MISSING in {path}: {old[:70]!r}"
        assert text.count(old) == 1, f"ANCHOR NOT UNIQUE in {path}: {old[:70]!r}"
        text = text.replace(old, new, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"ok {path} ({len(pairs)} edits)")

# 1. The scanning guide — the Results-tab lock joins the in-flight locks.
patch("docs/guide/scanning.md", [
    (
        """### What stays locked while a scan runs

While the scan is in flight, the critical mutations are refused — applying a strategy, the bulk selections and manual keeper marks, the dispositions (move, trash, delete), applying a preset, and the checkpoint resume or discard. A refusal names itself: the toast says the change was NOT made and to cancel or pause the scan first, and the strategy menus disable with the reason in their tooltips. The running card states the lock in its note, and the sidebar's roots and criteria lock for the run as before — their edits apply from the next scan.""",
        """### What stays locked while a scan runs

While the scan is in flight, the critical mutations are refused — applying a strategy, the bulk selections and manual keeper marks, the dispositions (move, trash, delete), applying a preset, and the checkpoint resume or discard. A refusal names itself: the toast says the change was NOT made and to cancel or pause the scan first, and the strategy menus disable with the reason in their tooltips. The running card states the lock in its note, and the sidebar's roots and criteria lock for the run as before — their edits apply from the next scan.

**The Results tab itself locks too.** A board built while the scan is still moving would be a partial snapshot of a growing tree — groups appear stage by stage, so mid-scan numbers are neither the old scan's truth nor the new one's. The tab button disables with the reason in its tooltip, and every other route to it (the `Ctrl+2` chord, the Window and View menus, the status-bar chips, the command palette) gets the same honest answer: *the board unlocks the moment the scan settles* — done, cancelled or errored. The scan's own completion landing still switches to Results automatically; only a human click mid-flight is asked to wait.""",
    ),
])

# 2. The results guide — the out-of-date board + the proceed-or-re-scan modal.
patch("docs/guide/results.md", [
    (
        """## Wasted by folder""",
        """## The out-of-date board — the proceed-or-re-scan modal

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

## Wasted by folder""",
    ),
])

# 3. The organizer guide — the staleness bullets now describe the modal, plus the honest sampling error.
patch("docs/guide/organizer.md", [
    (
        """- **The organize buttons lock** when the epoch moved — a toast names what changed and asks for a
  re-analysis (the plan's file paths no longer match the disk).
- **The cluster preview shows a warning banner** in the same case, and a green **settled banner**
  once a plan organized (the same plan never double-moves).""",
        """- **The organize run asks first** when the epoch moved — the proceed-or-re-analyze modal (the
  same shape as the Results tab's stale-board gate). *Re-analyze first* lands on the organizer tab
  with the hint; *Proceed anyway* runs the plan with every file still verified before it moves (a
  file that moved simply fails its check and lands in the report — never in the wrong cluster).
- **The cluster preview shows a warning banner** in the same case, and a green **settled banner**
  once a plan organized (the same plan never double-moves).""",
    ),
    (
        """## The worker pool""",
        """## When content sampling reads nothing — the honest zero

The By-Content techniques are the only ones that READ bytes, so they are also the only ones that can fail at reading. When not one file of a granted root can be sampled, the error no longer blames the grant — the file list itself (names, sizes, counts) came through that same grant, so "re-grant the folder" was a misdiagnosis. The message now carries the ACTUAL per-file failure reasons the sampling lanes collected (the first two, verbatim) and names the two real suspects: a permission/security refusal (re-granting helps) or another process locking the files (nothing DupeXam-side will). A belt-and-braces accounting also counts any job that never reported back — a sampling run can no longer settle early and read as a reasonless zero. The name- and date-based techniques keep working in the same situation because they never open a byte.

## The worker pool""",
    ),
])

# 4. The recovery guide — the plain-language notices + the taller surfaces.
patch("docs/guide/recovery.md", [
    (
        """| `1` | A restore already settled every entry — the files are back. | Loading the file locks EVERY restore affordance — the restore buttons, "Use the remembered folders…" and "+ Grant a folder" — and shows the red `role="alert"` notice naming the settle date; both restore actions refuse with "Recovery already done"; the one-click organizer undo skips it. |""",
        """| `1` | A restore already settled every entry — the files are back. | Loading the file locks EVERY restore affordance — the restore buttons, "Use the remembered folders…" and "+ Grant a folder" — and shows a calm amber notice in plain language: *this recovery file was already used — its files were put back (with the date); there is nothing left to recover here, so the restore buttons stay locked*. Both restore actions refuse with "Already used"; the one-click organizer undo skips it. |""",
    ),
])

# 5. The desktop guide — the splash's explicit focus hand-off.
patch("docs/guide/desktop.md", [
    (
        """The shell also watches the first paint: if the workbench has not painted within 45 seconds (a wedged server), the window shows anyway and the splash closes, so the app is never an unclosable frameless square.""",
        """The shell also watches the first paint: if the workbench has not painted within 45 seconds (a wedged server), the window shows anyway and the splash closes, so the app is never an unclosable frameless square. The hand-off takes the focus explicitly too: the splash owns the keyboard focus until it dies, so the moment the workbench paints, the shell calls `focus()` on it — the boot ends with the IDE itself focused and ready for input, not with the OS holding the focus on a window that is about to close.""",
    ),
])

# 6. The counted totals: 30 suites / 305 test cases.
subs = [
    ("README.md", [("tests-299%2B", "tests-305%2B"), ("299 unit tests across 29 suites", "305 unit tests across 30 suites"), ("`tests` (29 vitest suites)", "`tests` (30 vitest suites)"), ("299 unit tests across 29 vitest files", "305 unit tests across 30 vitest files")]),
    ("docs/developer/testing.md", [("29 suites, 299 test cases", "30 suites, 305 test cases"), ("| Unit suites | 29 |", "| Unit suites | 30 |"), ("| Test cases | 299 |", "| Test cases | 305 |")]),
    ("FEATURE-MATRIX.md", [("299 tests across 29 files", "305 tests across 30 files"), ("299 tests across 29 vitest", "305 tests across 30 vitest")]),
    ("KNOWN-ISSUES.md", [("299 tests across 29 vitest files", "305 tests across 30 vitest files")]),
    ("docs/features-overview.md", [("299 across 29 suites", "305 across 30 suites")]),
    ("docs/index.md", [("299 across 29 suites", "305 across 30 suites")]),
    ("docs/ARCHITECTURE-DOCUMENT.md", [("299 vitest tests across 29 files", "305 vitest tests across 30 files")]),
    ("docs/reference/file-inventory.md", [("twenty-nine vitest suites", "thirty vitest suites"), ("29 vitest suites", "30 vitest suites")]),
]
for path, pairs in subs:
    with open(path, encoding="utf-8") as f:
        text = f.read()
    changed = 0
    for old, new in pairs:
        if old in text:
            text = text.replace(old, new)
            changed += 1
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"ok {path} ({changed} count edits)")

# 7. The file inventory — this round's suite row.
with open("docs/reference/file-inventory.md", encoding="utf-8") as f:
    inv = f.read()
anchor = "| `tests/gpu-handshake-watchdog.test.ts` |"
assert anchor in inv, "inventory anchor missing"
addition = """| `tests/ui-guards.test.ts` | The workspace guards: the Results tab stays locked on every in-flight scan phase (click, chord, menu — all routes through the one action) and unlocks on the settled phases; a disposition on an out-of-date board never opens the wizard before the proceed-or-re-scan modal answers (the host-less confirm resolves FALSE — the safe refusal). |
"""
inv = inv.replace(anchor, addition + anchor, 1)
with open("docs/reference/file-inventory.md", "w", encoding="utf-8") as f:
    f.write(inv)
print("ok docs/reference/file-inventory.md (suite row)")

print("ALL DOC PATCHES APPLIED")
