# Themes and appearance

```{admonition} TL;DR
:class: tip
All 21 themes — 9 light and 12 dark families from DupeXam Light through High Contrast Dark — selected three ways: the Appearance tab's swatch grid, the View menu's 21-entry submenu, and the palette's Themes group, with live preview on hover and Shift+Alt+T cycling the registry one press at a time. The page also covers the light/dark/system mode coherence (picking a palette sets the mode to its family), the four font families including self-hosted JetBrains Mono, text scaling from 90 to 130 percent, the three densities, and the custom-theme creator with its 11 color pickers that saves to localStorage as Custom. Everything persists instantly under dupexam.settings.v1 and exports, imports, or resets from the settings footer.
```

{guilabel} 21 themes, light/dark/system modes, four fonts, three densities, and text scaling — all in the settings dialog's Appearance tab.

## The theme registry

The 21 themes are defined in `src/lib/dupexam/themes.ts` and serialized to CSS variables by `ThemeToCssVars`, which writes both the app token family and the shadcn token family so every component works under any theme without special cases:

| Theme | Family |
| --- | --- |
| DupeXam Light | light |
| DupeXam Dark | dark |
| GitHub Light | light |
| GitHub Dark | dark |
| Catppuccin Latte | light |
| Catppuccin Mocha | dark |
| Dracula | dark |
| Nord | dark |
| Nord Light | light |
| Paper Sepia | light |
| Gruvbox Light | light |
| Gruvbox Dark | dark |
| Solarized Light | light |
| Solarized Dark | dark |
| Cyberpunk | dark |
| Matrix | dark |
| Blueprint | dark |
| Rosewood | dark |
| Alabaster | light |
| High Contrast Light | light |
| High Contrast Dark | dark |

Themes are selected three ways: the settings dialog (Appearance tab), the View menu's Theme submenu (21 entries, active checkmarked), and the command palette's Themes group. Switching via the palette was verified in the browser check: `data-theme` on the document root changes to `dracula` and `--bg` resolves to `#282a36`.

## Live preview and cycling

The theme menus **preview on hover**: moving the pointer over an entry applies its palette instantly, and leaving the menu without a click restores the saved theme — a click persists. The right-cluster theme dropdown and the View menu's submenu both carry the preview. `Shift+Alt+T` cycles the 21 themes one press at a time (a quick way to flip through the registry without opening anything); `Alt+T` keeps the light/dark flip.

## Modes and typography

`themeMode` can be light, dark, or **system** (follows the OS via `prefers-color-scheme`), toggled quickly with `Alt+T` or the View menu's Dark mode entry. The mode and the palette are **coherent by construction**: a dark palette always renders with the dark class on — picking a palette sets the mode to its family, switching the mode re-points a mismatched palette to the family's default, and the system mode follows the OS family live (an OS flip mid-session switches the palette with it):

```{mermaid}
stateDiagram-v2
  direction TB
  [*] --> Light
  Light --> Dark: Alt+T / the View menu
  Dark --> Light: Alt+T / the View menu
  Light --> SystemMode: themeMode = system
  Dark --> SystemMode: themeMode = system
  SystemMode --> Light: themeMode = light
  SystemMode --> Dark: themeMode = dark
  SystemMode --> SystemMode: the OS family flips
  note right of Light
    Picking a palette switches the mode
    to that palette's family — a dark
    palette picked here moves the mode
    to Dark automatically.
  end note
  note left of Dark
    Switching the mode re-points a
    mismatched palette to the new
    family's default.
  end note
  note right of SystemMode
    The system mode follows the OS
    family live — an OS flip mid-session
    switches the palette with it.
  end note
```

Font choices are System, Monospace (the self-hosted JetBrains Mono woff2 pair in `src/fonts/`), Serif, and Rounded; text scaling runs 90–130% and density (compact/default/relaxed) changes row heights across the workspace.

## Custom theme

The settings dialog's Appearance tab carries a theme creator: **11 color pickers** over the full token set — background, surface, surface hover, border, text, muted text, primary, primary foreground, success, warning, and danger. **Apply** saves the palette to `localStorage` as **Custom** (the built-in registry stays static; the custom entry rides alongside) and switches to it immediately. The saved entry joins every picking surface — the swatch grid in the dialog, the View menu's Theme submenu, the palette's Themes group, and the `Shift+Alt+T` cycle — until **Clear** removes it and falls back to the built-ins. A partial or malformed save merges over the DupeXam Light base, so a schema change never breaks the custom entry.

## Persistence

All appearance settings persist instantly to `localStorage` under `dupexam.settings.v1` and can be exported, imported, or reset from the settings dialog footer.
