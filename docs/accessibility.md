# Accessibility

```{admonition} TL;DR
:class: tip
This page covers DupeXam's accessibility suite, its semantics, and its responsive layout. It lists all 11 switches — high contrast, reduce motion, the color-blind simulation (deuteranopia, protanopia, tritanopia), dyslexia-friendly font, large click targets, underline links, readable spacing, tabular numerals, muted colors, focus indicators, and reading comfort — each of which writes one data-* attribute on the document root that the CSS layer reads directly. It also documents the screen-reader semantics (skip link, landmarks, aria labels, grid-role table) and the responsive breakpoints: below 960px the quick actions hide, below 640px the shell goes full viewport, and the layout never breaks at 375px.
```

{guilabel} The suite, the semantics, and the responsive layout.

## The accessibility suite

| Switch | Effect |
| --- | --- |
| High contrast | Stronger borders and text contrast (`data-contrast`). |
| Reduce motion | Animations and transitions reduced to near-zero (`data-motion`); also honors `prefers-reduced-motion`. |
| Color-blind mode | Deuteranopia/protanopia/tritanopia simulation filters over the interface (`data-cvd`). |
| Dyslexia-friendly font | Wider letter and word spacing. |
| Large click targets | Minimum 44px interactive controls. |
| Underline links | Always-underline for links and cards. |
| Readable spacing | Increased line height. |
| Tabular numerals | Aligned digits in data columns. |
| Muted colors | Reduced saturation. |
| Focus indicators | Visible focus ring on every control. |
| Reading comfort | A warmer, paper-toned reading palette for the shell, dialogs and menus (a color treatment, not a width cap). |

## How the switches reach the interface

Every accessibility switch writes one `data-*` attribute on the document root at apply time — the CSS layer reads exactly those attributes, so the filter chain stays declarative and the browser's own `prefers-*` queries land in the same place:

```{mermaid}
flowchart LR
    S[Settings ▸ Accessibility switches] --> AP[ApplySettings on every change] --> D[One data-attribute per switch on the html element] --> CSS[The CSS layer<br/>contrast / saturation / CVD filters,<br/>motion, dyslexia spacing, focus rings]
    MQ[prefers-reduced-motion] -. the OS query .-> S
    CSS --> UI[The interface — every surface,<br/>no per-component wiring]
    style D fill:#059669,color:#fff
```

## Painting without a flash

The stored switches are read by a small before-first-paint script in the document head — it parses `dupexam.settings.v1`, writes the theme tokens, and stamps the a11y attributes onto the document root before the browser composes its first frame, so a high-contrast or reduced-motion visitor never sees the default interface flash first:

```{mermaid}
flowchart LR
    S["The before-first-paint script"] -- "reads dupexam.settings.v1" --> V["The CSS variables swap"]
    V -- "theme tokens + the a11y attributes on the root" --> F["The first frame"]
    style F fill:#059669,color:#fff
```

One honest edge: the script covers the switches the CSS layer can express alone (contrast, motion, the CVD filters, dyslexia, large targets, underlined links, readable spacing, muted colors); the remaining ones — focus indicators, aligned numbers, and the reading-comfort body class — land with the hydrated app a beat later, because they need the body element or the full settings module.

## The switch-to-attribute map

The eleven switches, what each one changes, and how it composes with its neighbors — the first three ride one composed `filter` declaration on the document root, so contrast, saturation and the color-blind filters multiply instead of overriding each other:

| Switch | What it changes | How it stacks |
| --- | --- | --- |
| High contrast | Border and text contrast (a 1.25 contrast multiplier) | `data-contrast` — one factor of the composed root filter |
| Color-blind mode | The deuteranopia/protanopia/tritanopia simulation filters | `data-cvd` — the filter factor in the same composed root filter |
| Mute colors | Reduced saturation (0.6) | `data-muted-colors` — the saturation factor in the same composed root filter |
| Reading comfort tint | A warm sepia wash over the shell surfaces, dialogs and menus included | The `reading-comfort` class on the body — rides alongside the root filter, never fights it |
| Dyslexia-friendly font | The dyslexia font stack with wider letter and word spacing | `data-dyslexia` — an independent font rule |
| Aligned numbers | Tabular figures in tables, menus, status chips and grid cells | `data-numbers` — an independent numeral rule |
| Reduce motion | Animations and transitions reduced to near-zero | `data-motion` — independent, and the OS `prefers-reduced-motion` query lands in the same place |
| Large click targets | Minimum 44px interactive controls | `data-targets` — an independent sizing rule |
| Underline links | Every in-content link carries a visible underline | `data-links` — an independent decoration rule |
| Readable spacing | Grown paragraph and list spacing, relaxed line height | `data-spacing` — an independent layout rule |
| Focus indicators | A visible focus ring on every control | `data-focus` — an independent outline rule |

## Semantics

The app ships with a skip link, `role="banner"`/`main`/`contentinfo` landmarks, `aria-label` on every control, `aria-sort` on sortable headers, `aria-expanded` on menus and group chevrons, `role="status"` skeletons, a polite toast region, and a labeled log view. Keyboard users can reach everything: menus support arrow keys, the palette supports arrows and Enter, and the table is focusable with a grid role.

The keyboard story in one table — where the ring walks, and what each press does over it:

| Key | Surface | What one press does |
| --- | --- | --- |
| ⬆️ / ⬇️ | Menus, the palette, the results grid | Arrow-key roving — the focus ring walks one entry at a time, no pointer needed |
| `Space` | The results grid | Toggles the focused row — select a member, expand a group head |
| `Enter` | The results grid | Opens the focused group's detail card |
| `Esc` | Anywhere | Three-way: a nested overlay swallows the press (the dialog beneath keeps its edits), the cascade closes the topmost open surface, and a running disposition wizard arms its cancel confirmation instead of closing |

## Responsive layout

Below 960px the quick-action icon clusters and the secondary chips hide (the `dupexam-hide-mobile` rule in `globals.css`), and the menubar collapses into a mobile dropdown that routes every quick action — the scan, the dialogs, the palette, the shortcuts, the panel toggles, dark mode and settings. Below 640px the shell takes the full viewport height (`100dvh`), so mobile browser chrome never clips the status footer. The layout never breaks at 375px width.
