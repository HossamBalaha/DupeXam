# Onboarding

```{admonition} TL;DR
:class: tip
The first-run surfaces in depth: the five-step app wizard (welcome, mode, criteria, theme, finish with the safety reminders) — a button-only setup that never interrupts the first load — and the eight-step spotlight guided tour (menu bar, sources sidebar, criteria, run controls, workspace, output panel, status footer, wrap-up) that starts by itself exactly once, on the very first launch. The workspace welcome card carries a first-run highlight on its Run-the-app-wizard button, the tour remembers the furthest step and offers Resume, and every surface stays re-runnable from the File, Help and Tools menus, the quick-actions strip, the welcome card, the palette, and the /ide/?tour=1 deep link. The palette's Help group carries five commands — the wizard, the tour, the documentation and the GitHub repository.
```

{guilabel} The first-run surfaces: the app wizard, the guided tour, the workspace welcome card, and the palette's Help group. A **very first run always lands on the first workspace tab** (the Scan settings surface) — a tab remembered from an older session never hijacks the onboarding landing; from the second run on, the workspace restores the tab you last used.

DupeXam ships three onboarding surfaces that cover the same ground in different depths: the guided tour walks the IDE's surfaces with a dimming spotlight in eight steps and is the ONE surface that runs automatically — exactly once, on the very first launch; the app wizard is a five-step setup that only ever opens through a button (it never interrupts the first load with a modal); and the welcome card keeps every scan entry point one click away until the first scan loads. Nothing onboarding-shaped blocks the workbench: the tour starts by itself once, the wizard waits behind a highlighted button, and both stay re-runnable at any time — onboarding is a reference, not a one-time gate.

```{mermaid}
flowchart TD
  A[The very first load<br/>no tour-seen flag yet] --> B[The guided tour starts<br/>by itself — eight spotlighted steps]
  B -- Done or Skip --> C[The workspace welcome card<br/>the wizard button carries the first-run highlight]
  A2[A later load<br/>tour already seen] --> C
  C --> H{Want the five-step setup?}
  H -- the highlighted button · File ▸ Run the app wizard · the palette --> W[The app wizard<br/>mode, criteria, theme, finish]
  W -- "Take the guided tour" --> B
  W -- "Open the workbench" --> E[The first scan<br/>grant a root, review the criteria, run]
  C --> E
  C -. one click .-> B
  B -. re-runnable .-> G[Help ▸ Show the guided tour<br/>Tools menu · welcome card · palette · ?tour=1]
  style E fill:#059669,color:#fff
```

## The app wizard — button-only by design

The wizard never opens by itself. The first-run experience is the guided tour (below); the wizard is the deeper, five-step setup that a reader launches deliberately — from File ▸ Run the app wizard…, Help ▸ Getting started ▸ Run the app wizard, the command palette's Help group, or the welcome card, whose **Run the app wizard · start here** button carries a first-run ring highlight (a gentle pulse you can follow, not a modal you must dismiss) until the wizard has been finished or skipped once. The steps run in order with a Back and Continue footer and a progress-dot row:

| Step | What it sets | Where to change it later |
| --- | --- | --- |
| 1 · Welcome | Nothing — the orientation: what DupeXam does (the five-stage checksum pipeline, one keeper per group, the recovery manifest and audit log, everything local) and what the IDE gives you (the resizable sources sidebar, the `Ctrl+K` command palette, the live status bar). | Re-run the wizard; the Help menu's documentation links. |
| 2 · Mode | The real-scan contract: DupeXam scans real folders only (File System Access API; a Chromium browser, marked unavailable where the API is missing). There is no synthetic data path; the step explains the requirement instead of offering one. | The status footer's FS API availability chip. |
| 3 · Criteria | The default scan criteria: minimum size (text field), skip hidden files, similar matching, and byte verification — mirrored live into the criteria store as they change, so the sidebar and the wizard never disagree mid-run. | Settings → Scan, or the criteria card on the Scan view. |
| 4 · Theme | A curated set of four starting themes (DupeXam Light, DupeXam Dark, GitHub Light, GitHub Dark) plus a follow-the-system-mode switch. The full 21-theme set lives in Settings → Appearance, the View menu, and the palette. | Settings → Appearance, the View menu's Theme submenu, `Shift+Alt+T`. |
| 5 · Finish | The chain choice and the safety reminders: **Take the guided tour** (the eight spotlighted steps) or **Open the workbench** (straight to the Scan tab), and the reminder card — move is the recoverable disposition and writes an `OP-….recovery` manifest; trash and delete are not recoverable, and delete asks for a typed confirmation; the log and operation history record every action. | The Operations dialog and the Log tab of the bottom panel. |

Finishing applies the drafted criteria, writes the done flag to `localStorage` (`dupexam.wizard.done.v1` — the flag marks "the reader finished or skipped the setup", retires the welcome card's first-run highlight, and never re-offers itself), and lands on the workbench. The finish step's **Take the guided tour** button chains straight into the tour; a finish on the very first run (before the tour ever ran) chains into it too, so the explicit choice is honored whichever order the two surfaces are met in. The wizard can be re-run at any time from File ▸ Run the app wizard…, Help ▸ Getting started ▸ Run the app wizard, the welcome card, and the palette's Help group.

## The guided tour — once on the first launch

The tour is the one onboarding surface that runs by itself: on the very first launch — the tour's seen flag (`dupexam.tour.seen.v1`) absent — it starts the moment the boot skeleton settles, spotlighting the IDE's surfaces in eight steps. The seen flag is written the instant the tour opens, so a skipped tour never re-offers itself on a later boot; every later run is the reader's own click (Help ▸ Show the guided tour, Tools ▸ Show the guided tour, the menubar's ⌘Tour quick action, the welcome card, the palette's Help group, the landing page's "Take the 2-minute tour" link at `/ide/?tour=1` — the deep link consumes its own parameter after starting, so closing the tour never loops back into it).

The eight steps, each spotlighting a live surface:

| Step | Surface | What the card says |
| --- | --- | --- |
| 1 | The menu bar | File grants roots and runs scans, Selection holds the 21 keeper strategies, View switches tabs, panels and the 21 themes, Window resets the layout, Help reaches the wizard, this tour, the docs and the repository. Every trigger carries a tooltip. |
| 2 | The sources sidebar | The resizable Sources column — folder roots (FS API or the directory input on Firefox), the criteria fields, and the run controls; `Ctrl+B` hides it. |
| 3 | The scan criteria | The size band, the extension allow-list, the exclude and include globs, the hidden/zero skips, similar matching with its score floor, and the byte-verification toggle — every field carries a "?" help card; invalid bounds surface inline before the run. |
| 4 | The run controls | Scan (`Ctrl+Enter`) starts the five-stage pipeline; Pause and Cancel sit beside it while a scan works, and a filter-only change offers the instant Re-run without re-reading a byte. |
| 5 | The workspace | The Scan and Results tabs — five view modes over one filter pipeline with the tick / cross marks; the former Strategies, Recovery, Operations and Log views live as modals under Tools. |
| 6 | The output panel | The Log and Operations tabs tail the run live; `Ctrl+J` toggles the panel. |
| 7 | The status footer | The live scan phase, counts, reclaimable bytes, selection size, rate, worker count and the grant provider — every chip is clickable. |
| 8 · wrap-up | You're all set (centered) | `Ctrl+K` palette, `Ctrl+,` settings, `Ctrl+1/2` tabs, `Ctrl+B` sidebar, `Ctrl+J` panel — and where the tour and the app wizard re-open. |

Each step SPOTLIGHTS its target — the tour resolves the surface's `data-tutorial` attribute, scrolls it into view, and paints a dimming cutout ring that tracks the target through resizes, scrolls and lazily-mounted surfaces, with a numbered step badge pinned to the ring's corner (the number matches the card's "Step N of 8" counter, so the spotlight and the card can never come apart). The card positions itself beside its target — below, above, right, or centered for the wrap-up — and docks as a bottom sheet on a phone-width window. `→` / `←` walk the steps, `Esc` or a backdrop click closes the tour, and the card carries a Back/Next/Done/Skip row, the keyboard-hint line, and step dots.

The tour remembers where you leave off: the furthest step persists to `localStorage` (`dupexam.tour.progress.v1`), and a re-open offers **Resume at step N** instead of always restarting at step one.

## The workspace welcome card

When the Results tab is selected and no scan has been loaded, the workspace area shows a welcome card instead of an empty table: the brand block with the version, two entry-point cards (grant a real folder through the File System Access API — disabled where the API is unavailable — and open the scan setup), a button row (show the guided tour, run the app wizard, browse the strategies), and a seven-row hints grid — `Ctrl+K` command palette, `Ctrl+1/2` tab switching, `Ctrl+B` sources sidebar, `Ctrl+J` output panel, `Alt+G` grouped/flat, `?` shortcuts. The card disappears once a scan produces groups and the Results tab has something to show.

The workspace itself is a drop zone: dragging folders over any part of it — either tab — raises a full-surface overlay ("Drop folders to add scan roots"), and the drop grants them as roots under their real name on every provider: Chromium resolves the dropped directories to handles, Firefox and Safari walk the dropped directory's entry tree (the real relative structure), and the desktop shell additionally remembers the folder's absolute disk location. A drop of loose files (no folder) stages the file list as a virtual root. While a grant resolves, the Sources sidebar shows its loading row and the grant controls disable until the root lands. The same grant path serves the sidebar's roots list and the welcome card's entry point, so adding roots never depends on which surface you happen to be looking at.

## The palette's Help group

The workspace welcome card is a launchpad: **Scan a real folder** and **Open the scan setup** cards, the guided tour, the app wizard, the strategies browser and the documentation link. The scan-checkpoint offer lives in the Sources sidebar — and only while the checkpoint's roots are still reachable (granted, or restorable from the saved session snapshot).

The command palette carries a Help group with four commands: Run the app wizard, Show the guided tour, Open the documentation (https://hossambalaha.github.io/DupeXam/), and View the GitHub repository (https://github.com/HossamBalaha/DupeXam). The same four entry points sit on the Help menu alongside the keyboard shortcuts dialog and the about dialog, so onboarding and the external resources are reachable from the keyboard alone.
