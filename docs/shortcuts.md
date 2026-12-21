# Keyboard shortcuts

```{admonition} TL;DR
:class: tip
Every shortcut in DupeXam 0.3.0, by scope, in three tables: 19 global bindings (palette, settings, tabs, scan, the strategy-aware select-all, undo, sidebar, panel, grouped/flat, theme cycling and mode toggle, focus mode, filter focus, row walking, the shortcuts dialog, and the escape cascade), 5 menubar-menu bindings, and 7 results-view bindings (sort, cycle column, flip direction, double-click, range select, the context menu). Use it when you need the exact chord for an action; the same map lives in the in-app ? dialog and in the Keyboard guide.
```

{guilabel} Every shortcut in DupeXam 0.3.0, by scope.

```{mermaid}
flowchart TD
  K[A chord is pressed] --> T{Inside a text<br/>entry control?}
  T -- yes --> O[The control keeps the key<br/>an app chord never fires]
  T -- no --> M{An overlay is open?<br/>palette · settings · a dialog ·<br/>the wizard · the tour}
  M -- yes --> D[The dialog owns the key<br/>app chords stay inert]
  M -- no --> S{The chord's scope}
  S -- global --> G[Palette Ctrl+K · settings Ctrl+, ·<br/>tabs Ctrl+1/2 · panels Ctrl+B/J]
  S -- results --> R[Filter / or F3 · select-all Ctrl+Shift+A ·<br/>pattern Ctrl+Shift+F · invert Ctrl+Shift+I]
  S -- app-wide --> A[Scan Ctrl+Enter · undo Ctrl+Z ·<br/>theme Alt+T · cycle themes Shift+Alt+T]
  style O fill:#9ca3af,color:#111
  style D fill:#9ca3af,color:#111
```


## Global

| Keys | Action |
| --- | --- |
| `Ctrl/⌘ + K` | Command palette (fuzzy list grouped into Navigate, Scan, View, App, Help, Selection, Strategies, Themes, Dialogs, Data, Scan presets, Organize). |
| `Ctrl/⌘ + ,` | Open the settings dialog (ten-tab vertical rail; the last tab is remembered). |
| `Ctrl/⌘ + 1…4` | Switch the workspace tabs — Scan, Results, the Smart Organizer, the cluster preview. |
| `Ctrl/⌘ + Enter` | Run the scan of the granted roots. |
| `Ctrl/⌘ + A` | Select every visible results member except the strategy keeper per group — the app owns the chord outside text fields (the browser's select-all stays inside text entry). |
| `Ctrl/⌘ + Z` | Undo the last bulk selection change (the 10-deep stack). |
| `Ctrl/⌘ + B` | Toggle the sources sidebar. |
| `Ctrl/⌘ + J` | Toggle the bottom panel (Log / Operations tabs). |
| `Alt + G` | Toggle grouped / flat results. |
| `Alt + T` | Toggle light / dark theme mode. |
| `Alt + F` | Toggle focus mode — hide the sidebar, the output panel and the status footer. |
| `F3` or `/` | Focus the results filter. |
| `Ctrl/⌘ + F` | Focus the results filter too — the chord users reach for first. |
| `Shift + Alt + T` | Cycle the 21 themes, one press each. |
| `ArrowUp` / `ArrowDown` | Walk the results rows (the focused row carries the ring). |
| `Space` | Toggle the focused row — select a member, expand a group head. |
| `Enter` | Open the focused group's detail card. |
| `?` (`Shift + /`) | The keyboard shortcuts dialog. |
| `Esc` | Escape cascade — close the command palette first, then the settings dialog, then the auxiliary modals, then the disposition wizard, then the app wizard, then the guided tour, in that order (an open menu or submenu closes through its own handler first). |

## Menubar and menu items

| Keys | Action |
| --- | --- |
| `Ctrl/⌘ + Shift + F` | Select by pattern (Edit menu; opens the modal-host prompt). |
| `Ctrl/⌘ + Shift + A` | Select all but the keepers — every visible member except the active strategy's keeper per group (the same contract `Ctrl/⌘ + A` carries). |
| Click trigger, then arrows | Open a menubar menu (File, Edit, Selection, View, Tools, Organize, Window, Help) and move through its items. |
| Arrow keys | Move within an open submenu (for example the 21-entry theme list) or the palette list. |
| `Enter` | Activate the selected palette command. |

## Results view

| Keys | Action |
| --- | --- |
| `M` / `T` / `D` / `K` | Quick dispositions over the selection — Move, Trash, Delete open their wizards; K marks every selected file a keeper (no modifier, Results tab only, never in a text entry or behind an overlay). |
| Click header | Sort column (repeat flips direction). |
| `Ctrl/⌘ + ←/→` | Cycle the sort column (path → size → match). |
| `Ctrl/⌘ + ↑/↓` | Flip the sort direction. |
| Double-click row | Expand the file's group, or toggle selection — per the Behavior setting. |
| `Shift + ↑/↓` | Extend the selection from the anchor row (the keyboard range select over the visible rows). |
| Right-click row | The context actions on the selection (copy path/name, group operations); right-clicking elsewhere in the workspace opens the app-owned workspace menu instead of the browser's. |

The shortcuts dialog itself opens from the `?` key, the Help menu, or the command palette; the full map also lives in the docs (`docs/shortcuts.md`) and in [Keyboard](guide/keyboard.md). The onboarding surfaces — the app wizard and the guided tour — are listed with their entry points in [Onboarding](guide/onboarding.md).
