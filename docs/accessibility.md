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
| Reading comfort | Caps dialog text width near 78 characters. |

## How the switches reach the interface

Every accessibility switch writes one `data-*` attribute on the document root at apply time — the CSS layer reads exactly those attributes, so the filter chain stays declarative and the browser's own `prefers-*` queries land in the same place:

```{mermaid}
flowchart LR
    S[Settings ▸ Accessibility switches] --> AP[ApplySettings on every change] --> D[One data-attribute per switch on the html element] --> CSS[The CSS layer<br/>contrast / saturation / CVD filters,<br/>motion, dyslexia spacing, focus rings]
    MQ[prefers-reduced-motion] -. the OS query .-> S
    CSS --> UI[The interface — every surface,<br/>no per-component wiring]
    style D fill:#059669,color:#fff
```

## Semantics

The app ships with a skip link, `role="banner"`/`main`/`contentinfo` landmarks, `aria-label` on every control, `aria-sort` on sortable headers, `aria-expanded` on menus and group chevrons, `role="status"` skeletons, a polite toast region, and a labeled log view. Keyboard users can reach everything: menus support arrow keys, the palette supports arrows and Enter, and the table is focusable with a grid role.

## Responsive layout

Below 960px the quick-action icon clusters and the secondary chips hide (the `dupexam-hide-mobile` rule in `globals.css`), and the menubar collapses into a mobile dropdown that routes every quick action — the scan, the dialogs, the palette, the shortcuts, the panel toggles, dark mode and settings. Below 640px the shell takes the full viewport height (`100dvh`), so mobile browser chrome never clips the status footer. The layout never breaks at 375px width.
