# Keyboard and accessibility

```{admonition} TL;DR
:class: tip
Shortcuts, focus order, screen-reader labels, and the accessibility suite on one page: 24 shortcut rows (the palette, settings, tabs, scan, the strategy-aware Ctrl+A, undo, sidebar, panel, grouped/flat, theme cycling, focus mode, filter focus, row walking and range select, the context menus, the shortcuts dialog), the seven-layer escape cascade that closes the topmost surface first, and the six chrome chords. It also documents all eleven accessibility switches in Settings → Accessibility and the screen-reader support — Radix menu roles, role=status footer chips, a labeled palette dialog, polite toasts — plus how nested overlays swallow an Esc press to protect edits in progress.
```

{guilabel} Shortcuts, focus order, screen-reader labels, and the accessibility suite.

## Shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl/⌘ + K` | Command palette. |
| `Ctrl/⌘ + ,` | Settings dialog. |
| `Ctrl/⌘ + 1…4` | Switch the workspace tabs — Scan, Results, the Smart Organizer, the cluster preview. |
| `Ctrl/⌘ + Enter` | Run the scan of the granted roots. |
| `Ctrl/⌘ + F` | Focus the results filter — the chord users reach for first (the browser's find bar has nothing to find inside the app). |
| `F3` or `/` | Focus the results filter. |
| `Alt + T` | Toggle light / dark mode. |
| `Shift + Alt + T` | Cycle the 21 themes, one press each. |
| `Ctrl/⌘ + A` | Select every visible results member except the active strategy's keeper per group — the chord is strategy-aware, exactly like the Select-all button (the app owns the chord outside text fields, the browser's select-all is disabled there; inside text entry the native behavior stays). |
| `Ctrl/⌘ + Shift + A` | Select all but the keepers — every visible member except the active strategy's keeper per group. |
| `Ctrl/⌘ + Shift + F` | Select by pattern (Edit menu, through the modal prompt). |
| `Ctrl/⌘ + Shift + I` | Invert the selection over the visible rows (keeper-ticked members stay protected). |
| `Ctrl/⌘ + Z` | Undo the last bulk selection change (the 10-deep stack). |
| `Ctrl/⌘ + B` | Toggle the sources sidebar. |
| `Ctrl/⌘ + J` | Toggle the bottom panel. |
| `Alt + G` | Toggle grouped / flat results. |
| `Alt + F` | Toggle focus mode — hide the sidebar, the output panel and the status footer. |
| `ArrowUp` / `ArrowDown` | Walk the results rows (the focused row carries the ring). |
| `Space` | Toggle the focused row — select a member, expand a group head. |
| `Enter` | Open the focused group's detail card. |
| `Shift + ↑/↓` | Extend the results selection from the anchor row — the cursor follows the anchor, so a Shift+Arrow run grows past two rows (the keyboard range select over the visible rows). |
| Right-click | The context menus over results rows, group heads, folder roots and log lines; elsewhere in the workspace, the app-owned workspace menu (the native menu is suppressed outside text entry). |
| `Esc` | Escape cascade — close the command palette, then the settings dialog, then the aux modals, then the disposition wizard, then the app wizard, then the guided tour, then any open menu. |
| `?` | The keyboard shortcuts dialog. |

### The overlay escape cascade

One `Esc` press closes the topmost open surface — the order matches the overlay stack, and a nested Radix overlay (a Select dropdown, a dropdown menu, a context submenu) swallows the press instead, so closing an inner select never destroys the settings dialog's edits-in-progress:

```{mermaid}
flowchart TD
  E[An Esc press] --> G{A nested overlay open?<br/>dropdown · submenu · listbox}
  G -- yes --> X[The nested overlay swallows the press<br/>the dialog beneath keeps its edits]
  G -- no --> C[The cascade closes the topmost open surface<br/>in stack order]
  C --> O1[1 · The command palette]
  O1 --> O2[2 · The settings dialog]
  O2 --> O3[3 · The aux modals — Strategies / Recovery / Operations / Log / shortcuts / about]
  O3 --> O4[4 · The disposition wizard]
  O4 --> O5[5 · The app wizard]
  O5 --> O6[6 · The guided tour]
  O6 --> O7[7 · Any open menu]
```

The five results view modes switch without the keyboard — the ribbon's view switcher, the View ▸ Results view submenu and the command palette's `Results view: …` entries (Ctrl+K) all reach them. The full map also lives in `docs/shortcuts.md` and in the shortcuts dialog itself (Help menu or the `?` key). The guided tour card and the app wizard are also keyboard-reachable surfaces: both open from the command palette (Help group), the Tools and Help menus, the right quick-actions strip (⌘K and Tour), and the welcome card; finishing the wizard auto-starts the tour, and `Esc` closes either one through the escape cascade. The landing page's "Take the 2-minute tour" opens the workbench at `/ide/?tour=1` with the tour already running.

## The accessibility suite

Settings → Accessibility carries eleven switches: high contrast, reduce motion, color-blind simulation (deuteranopia, protanopia, tritanopia — SVG `feColorMatrix` filters over the main area), dyslexia-friendly font, large click targets (44px minimum), underlined links, readable spacing, tabular numerals, muted colors, focus indicators, and reading-comfort width. All apply immediately as attributes on the document root through the settings module's a11y application and persist to `localStorage`.

## Screen reader support

Every interactive element carries a descriptive label; the menubar uses Radix's menu roles with arrow-key navigation; the status footer chips are `role="status"`; the command palette is a labeled dialog with a query input; toasts are announced politely. The settings schema (`src/lib/dupexam/settings.ts`, schema v5) stores the full a11y profile, exportable and importable as JSON.

## The chrome chords

| Chord | Action |
| --- | --- |
| `Ctrl/⌘ + Z` | Undo the last bulk selection change (the 10-deep stack; never inside a text entry) |
| `Alt + F` | Toggle focus mode — hide the sidebar, the output panel and the status footer for maximum results rows |
| `Ctrl/⌘ + Enter` (inside Settings) | Commit Save (apply & close) |
| `Ctrl/⌘ + ←/→` (over Results) | Cycle the sort column (path → size → match) |
| `Ctrl/⌘ + ↑/↓` (over Results) | Flip the sort direction |
| Right-click | The context menus over results rows, group heads, folder roots and log lines; the workspace menu everywhere else outside text entry |
