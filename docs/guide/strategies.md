# Selection strategies

```{admonition} TL;DR
:class: tip
How DupeXam decides which copy survives: the 21-strategy registry in seven categories (By time, By scan order, By location, By size, By name, By nesting, Folder-aware) marks its keeper set per group — one keeper for most strategies, one per folder or per root for the folder-aware ones — and crosses the rest for disposal. Four synchronized surfaces reach it (the Strategies dialog, the Selection menu with its seven category submenus and five recent picks, the palette's Strategies group, and the toolbar picker), every card carries a Preview keepers button with per-group pins and a ? worked-example modal computed by the same code the app runs, and a strategy that would select nothing stops at an informative toast instead of a confirm dialog. The page also holds the full category table and the four-member worked example the in-app modal reuses.
```

{guilabel} How DupeXam decides which copy survives: the 21-strategy registry marks its keeper set per group — one keeper for most strategies, one per folder or per root for the folder-aware ones — and crosses the rest for disposal.

## Where strategies live

Four surfaces reach the registry, and they stay **synchronized**: applying a strategy anywhere also updates the Select-all technique, so the toolbar picker, the Selection menu and the settings row always name the same strategy. The toolbar picker itself now applies the picked strategy immediately (through the same confirm flow as the menu), and both dropdowns group the registry under the seven category headers. The Selection menu additionally floats your **recently applied** strategies at the top — the five most-used picks, one click deep.

```{mermaid}
flowchart TD
  A[Pick a strategy<br/>menu / dialog / picker / palette] --> B{Protect a folder?}
  B -- "yes (no root yet)" --> C[Prompt for the protected folder<br/>every surface, even the menubar]
  B -- no --> D
  C --> D[Compute the keeper set per group<br/>Selector.KeepersFor + the root]
  D --> Z{The preview selects 0 files?}
  Z -- "yes" --> Y[Informative toast — nothing to apply<br/>the marks stay untouched]
  Z -- no --> E[Preview dialog<br/>N files, M bytes, overwritten keeper marks<br/>the SAME root the write uses]
  E -- confirm --> F[Tick the keepers<br/>cross the rest]
  E -- cancel --> G[Nothing changes]
  F --> H[Undo toast<br/>one click reverts]
  F --> I[Default strategy syncs<br/>every surface reads the same pick]
  style F fill:#059669,color:#fff
```

The four surfaces: the **Strategies dialog** (Tools ▸ Strategies… — the reference list with descriptions, grouped into the seven category sections), the **Selection** menu on the menubar (the 21 strategies in seven category submenus — By time, By scan order, By location, By size, By name, By nesting, Folder-aware — each item carrying its description as a tooltip), the command palette's **Strategies** group (`Ctrl+K`, one entry per strategy with its category noted), and the **Results-toolbar picker** — the compact strategy select beside the Select-all button, grouped under the same seven category headers, where picking an entry applies it immediately through the same confirm flow. A strategy ticks its keeper set per group and crosses the rest; the result toast reports kept and selected counts.

A strategy that would select **nothing** never reaches its confirm dialog. When the preview computes zero selectable files — every group's keeper is already kept, or the tree holds no duplicates outside the keepers — the old flow still asked *"Keep oldest will select 0 files (0 B). Apply it?"*, and a confirmed apply rewrote the keeper marks to the same values while pushing a pointless undo frame. The guard answers with an informative toast instead (**Nothing to select** — "every duplicate is already a keeper, so there is nothing to apply; pick another strategy or clear the keeper marks first") and the marks stay untouched.

## The strategy preview and the keeper pins

Every strategy card in the Strategies dialog carries a **Preview keepers** button: the preview lists each group with the keepers that strategy would keep and how many members would go (the first 30 groups). Each row carries a **pin keeper** tick — clicking it marks that group's whole keeper set immediately without applying the whole strategy, for the groups where the strategy's pick looks wrong (a second click un-pins what it marked). An un-rooted **Protect a folder** preview prompts for the folder first, so the preview shows the real keeper sets instead of empty rows. The pin is a manual keeper mark; the confirm dialog of a later strategy application names any manual marks it would overwrite. Every card also carries a **?** affordance — the button opens an illustrated how-it-works modal with the strategy's mechanism explained in plain language and a live worked-example table computed by the same code the app runs, so the illustration can never drift from the real behavior.

## The strategy registry

Strategies come from patterns long established across open-source duplicate finders (the reference-folder concept, the first-instance rule, the first-encountered rule) and extend them with folder-order and structural rules:

| Strategy | Keeps |
| --- | --- |
| Keep oldest / newest | The earliest / latest modified copy. |
| Keep priority folder | The copy inside the highest-priority root — the first granted, reorderable per root. |
| Keep shortest / longest path | The copy with the shortest / longest path string. |
| Keep least / most nested | The copy with the fewest / most folder levels. |
| Keep first / last in scan order | The first / last copy encountered (the classic first-encountered rule). |
| Keep smallest / largest file | The copy by bytes — useful for fuzzy groups. |
| Keep canonical name | The copy without copy/backup/v2 markers. |
| Keep newest / oldest per folder | One survivor per folder that holds copies. |
| Keep one per root | One survivor per root — for mirrored libraries. |
| Keep shortest name | The copy with the shortest file name. |
| Keep alphabetically first | The smallest path in sort order — deterministic reruns. |
| Keep densest root | The copy in the root holding most members of the group. |
| Protect a folder | Everything inside the chosen root survives; everything outside is selected — the pick-a-folder strategy (Keep priority folder's priority order is never a pick). |

The registry is defined in `src/lib/dupexam/selector.ts` and covered by a unit test that asserts all 21 entries. The default strategy is a Behavior setting (default `KeepNewest`).

### The full registry, by category

| Category | Strategy | Keeps |
| --- | --- | --- |
| By time | Keep oldest | The earliest modified copy. |
| By time | Keep newest | The latest modified copy. |
| By time | Keep newest per folder | One newest copy in every folder. |
| By time | Keep oldest per folder | One oldest copy in every folder. |
| By scan order | Keep first scanned | The first file the walk met. |
| By scan order | Keep last scanned | The last file the walk met. |
| By location | Keep priority folder | The copy inside the first granted root (the root order is editable from each root's right-click menu). |
| By location | Keep shortest path | The shortest path string. |
| By location | Keep longest path | The longest path string. |
| By location | Keep alphabetically first | The smallest path in sort order — deterministic reruns. |
| By location | Keep densest root | The copy from the root holding most of the group. |
| By size | Keep smallest | The smallest file of the group. |
| By size | Keep largest | The largest file of the group. |
| By name | Keep canonical name | The name without copy / backup / v2 markers. |
| By name | Keep shortest name | The shortest file name. |
| By name | Keep first in folder | The alphabetically first copy inside EACH folder — one keeper per folder the group spans (per-folder semantics), not one for the whole group. |
| By nesting | Keep least nested | The copy closest to its root. |
| By nesting | Keep most nested | The copy deepest in its tree. |
| Folder-aware | Keep one per root | Exactly one copy per granted root — mirrored libraries. |
| Folder-aware | Keep one in each folder | The first copy seen in every distinct folder. |
| Folder-aware | Protect a folder | Everything inside the chosen folder survives; the copies outside are selected. |

## How each strategy chooses

```{mermaid}
mindmap
  root((The 21 strategies))
    By time
      Keep oldest
      Keep newest
    By scan order
      Keep first in scan order
      Keep last in scan order
    By location
      Keep priority folder
      Keep one per root
    By size
      Keep largest
      Keep smallest
    By name
      Keep canonical name
      Keep copy-ish
    By nesting
      Keep shallowest
      Keep deepest
    Folder-aware
      Keep first in folder
      Keep one in each folder
      Protect a folder
```

One worked example — the same four-member sample group the in-app **?** modal uses, one duplicate set of PDFs spread across two granted roots (Archive granted first, Work second). A ✓ marks the member the strategy ticks as its keeper; a ✗ marks the member it crosses for disposal:

| Member | Modified | Root | Keep oldest | Keep newest | Keep priority folder | Keep canonical name | Keep first in folder | Keep one per root | Protect folder “Archive” | Keep one in each folder |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Archive/report.pdf | 2024-01-15 | 1 | ✓ | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Archive/backup/report - Copy.pdf | 2025-06-02 | 1 | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | ✓ | ✓ |
| Work/report.pdf | 2026-03-08 | 2 | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | ✓ |
| Work/report v2.pdf | 2026-08-20 | 2 | ✗ | ✓ | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ |

The single-keeper strategies pick exactly one member: the earliest mtime (Keep oldest), the latest mtime (Keep newest), the copy inside root 1 — the first granted root, raised or lowered per root from the sidebar's right-click menu (Keep priority folder), and the first clean name (Keep canonical name — the “ - Copy” and “ v2” markers disqualify two members, and the tie between the two clean report.pdf copies resolves to the first one seen). The folder-aware strategies keep several: Keep one per root keeps the first member of each root (Archive/report.pdf and Work/report.pdf), Protect a folder with “Archive” shields BOTH Archive members, and Keep first in folder and Keep one in each folder keep one per distinct folder the group spans — this sample holds three (Archive/, Archive/backup/ and Work/), and inside Work the plain byte-wise name sort keeps “report v2.pdf” because the space sorts before the dot. The **?** button on each strategy card runs this exact table live — the keeper ticks come from the same `KeepersFor` call the app runs on your real groups.

## Manual selection tools

Select all (`Ctrl+Shift+A`, or `Ctrl+A` over the results) selects every visible member except the strategy keeper per group (the button and menus name the active technique); clear, invert, and select copy-ish names are available from the Selection menu and the palette's Selection group; per-row checkboxes and the keyboard range select (`Shift+ArrowUp/Down` from the anchor, `Shift+click` over a range) complement the strategies. The pattern tools never select a keeper-marked file — a manual keeper decision wins over every pattern, and the toast names the skipped count. The status footer's selection and keeper chips track the live counts as every tool runs.
