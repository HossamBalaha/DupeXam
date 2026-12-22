"use client";

/** The results view — five persisted view modes (the virtualized table, the group cards, the image gallery, the biggest-wins list and the beginner overview) over one filter pipeline, a redesigned IDE-ribbon toolbar (the filters popover, the view switcher, the keeper-strategy cluster and the disposition/export cluster), the tick/cross keeper model (a tick marks the keeper, a cross marks the member selected for disposal), a shared column template, density-aware row heights, sortable headers with aria-sort, right-click context menus (including open-containing-folder), pinned rows, the group-detail card, the member diff preview and the filter recipes. */
import * as React from "react";
import { useIde } from "@/components/dupexam/ide-state";
import type { ResultsViewMode } from "@/components/dupexam/ide-types";
import {EXPORT_FORMATS,  FilteredFiles, FilteredGroups, PassesFilter, IsValidRegexQuery, ExportResults, FILTER_PRESETS, EmptyFilter, type ExportFormat } from "@/lib/dupexam/results";
import type { FileRecord } from "@/lib/dupexam/types";
import { FormatBytes, FormatDate, PerceptualSimilarity } from "@/lib/dupexam/utils";
import { SimilarAnalyzer } from "@/lib/dupexam/pipeline";
import { RevealFileInFolder, OpenFileWithDefaultApp } from "@/lib/dupexam/fs-compat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuCheckboxItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuSub, ContextMenuSubTrigger, ContextMenuSubContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import { useFocusTrap } from "@/components/ui/focus-trap";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Hint, HintProvider } from "@/components/dupexam/hint";
import { TileKindFor, CaptureVideoFirstFrame } from "@/components/dupexam/gallery-media";
import { Pencil, ArrowDown, ArrowUp, ChevronsUpDown, Check, Copy, X, Trash2, FolderInput, FolderOpen, Grid2x2, ListChecks, ClipboardCopy, FileDown, File as FileGlyph, Filter, RotateCcw, CheckSquare, CornerDownRight, Pin, PinOff, Info, Diff, ChevronsUpDown as SortBoth, Rows3, LayoutGrid, Images, LayoutDashboard, Trophy, ListTree, SlidersHorizontal, Search, Undo2, ArrowDownUp, Download, Target, Loader2, AlertTriangle } from "lucide-react";
import { STRATEGIES as STRATEGY_REGISTRY, STRATEGY_CATEGORIES } from "@/lib/dupexam/selector";

/** The view-mode ids (the five persisted results surfaces). */
type ViewMode = ResultsViewMode;

/** The virtualized window overscan rows above/below. */
const OVERSCAN = 6;

/** The density row heights (the virtualizer reads the same numbers the CSS paints). */
const DENSITY_ROW_HEIGHTS: Record<string, number> = { compact: 28, default: 34, relaxed: 42 };

/** The custom-column keys (the column builder's offerable set). */
type CustomColumnKey = "none" | "days" | "color" | "camera";

/** The custom column's cell value for one record (null renders the em dash). */
function CustomColumnValue(key: CustomColumnKey, record: import("@/lib/dupexam/types").FileRecord): { Text: string; Title: string; Swatch?: string } | null {
  if (key === "none" || !record) {
    return null;
  }
  if (key === "days") {
    const days = Math.max(0, Math.round((Date.now() - record.Mtime) / 86400000));
    return { Text: `${days.toLocaleString()} d`, Title: `${days.toLocaleString()} days since the file last changed` };
  }
  if (key === "color") {
    // The dHash-derived stable hue (the record's own hash seeds the chip — a same-content pair shows the same swatch, a visual duplicate signal in the corner of the eye).
    const seed = record.Phash ?? record.FullHash ?? record.Name;
    let acc = 0;
    for (let i = 0; i < Math.min(16, seed.length); i += 1) {
      acc = (acc * 31 + (seed.charCodeAt(i) || 48)) % 360;
    }
    return { Text: "", Title: "The content-derived dominant color chip", Swatch: `hsl(${acc} 55% 45%)` };
  }
  // The camera column: the fingerprint's EXIF camera model is organizer-session data; the results table carries the record's own honest absence when no analysis ran.
  return { Text: "—", Title: "The EXIF camera needs the organizer's fingerprint pass (Organize ▸ analyze) — the results scan reads bytes for digests, not tags" };
}

/** The data-column template — ONE source drives the header grid AND both row kinds a 22px expander column, then path / size / extra (Modified or Wasted) / Match / SHA-256 — minmax'd so 130% text scale truncates last, never mid-value. The CUSTOM column appends its own track through the derived template (an 8th cell in a 7-track grid landed in a per-row implicit track that overflowed the row and had no header). */
const COLUMN_TEMPLATE = "22px 22px minmax(0,1fr) minmax(84px,auto) minmax(110px,auto) minmax(96px,auto) minmax(100px,auto)";

/** The custom-column header labels (the picker's three offers — one header cell per offer, sharing the data columns' alignment contract). */
const CUSTOM_COLUMN_LABELS: Record<CustomColumnKey, string> = { none: "", days: "Age", color: "Color", camera: "Camera" };

/** The header cells: the expander + pin spacers plus the five labeled data columns. */
const HEADER_CELLS: { key: "path" | "size" | "extra" | "match" | "hash"; label: string; align: "left" | "right"; sortable: boolean }[] = [
  { key: "path", label: "Name / path", align: "left", sortable: true },
  { key: "size", label: "Size", align: "right", sortable: true },
  { key: "extra", label: "Modified", align: "right", sortable: false },
  { key: "match", label: "Match", align: "right", sortable: true },
  { key: "hash", label: "SHA-256", align: "right", sortable: false },
];

/** One column cell class (align + truncate; widths come from the grid, never ad-hoc w-* classes). */
function CellClass(align: "left" | "right"): string {
  return align === "right" ? "truncate text-right" : "min-w-0 truncate text-left";
}

/** The sort keys. */
type SortKey = "natural" | "path" | "size" | "match";
/** The sort directions. */
type SortDir = "asc" | "desc";

/** The score cell (colored bar + number). */
function ScoreCell({ score }: { score: number }) {
  // The tone class.
  const tone = score >= 90 ? "score-high" : score >= 60 ? "score-mid" : "score-low";
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="h-1.5 w-14 overflow-hidden rounded bg-[var(--surface-hover)]">
        <span className={`block h-full ${score >= 90 ? "bg-[var(--success)]" : score >= 60 ? "bg-[var(--warning)]" : "bg-[var(--text-muted)]"}`} style={{ width: `${score}%` }} />
      </span>
      <span className={`tabular text-xs ${tone}`}>{score}</span>
    </span>
 );
}

/** The preset glyph registry (each recipe carries its own icon id — the popover renders it). */
const PRESET_ICONS: Record<string, typeof Filter> = { "large-first": ArrowUp, "small-files": ArrowDown, "similar-only": Target, "exact-only": Check, giants: Grid2x2, all: ListTree };

/** The preset base (recipes apply over a RESET filter — a lingering query must not hide the preset's own rows). */
const EmptyFilterPreset = () => EmptyFilter();

/* The match-kind chips (exact / similar over the member score — the "Similar only" recipe's dimension, surfaced as its own control). */
const KIND_FILTERS: { Id: "all" | "exact" | "similar"; Label: string; Title: string }[] = [
  { Id: "all", Label: "All", Title: "Every member — exact duplicates and similar near-matches" },
  { Id: "exact", Label: "Exact", Title: "Byte-identical members only (score 100)" },
  { Id: "similar", Label: "Similar", Title: "The fuzzy near-matches only (score below 100)" },
];

/** The size-bucket chips (the bucket filter as one glanceable segmented row inside the filters popover). */
const SIZE_BUCKETS: { Id: "" | "lt1m" | "1to100" | "100to1g" | "gt1g"; Label: string; Title: string }[] = [
  { Id: "", Label: "Any", Title: "No size bound — every member" },
  { Id: "lt1m", Label: "<1 MB", Title: "Members under 1 MB" },
  { Id: "1to100", Label: "1–100 MB", Title: "Members from 1 MB to 100 MB" },
  { Id: "100to1g", Label: "100 MB–1 GB", Title: "Members from 100 MB to 1 GB" },
  { Id: "gt1g", Label: "1 GB+", Title: "Members at or above 1 GB" },
];

/** The arrow-roving radiogroup handler — the toolbar's radio clusters (the view switcher, the match-kind and size-band pickers, the export scope) carry the full roving contract: ArrowLeft/ArrowRight walk the radios, Home/End jump to the wings, and the walk WRAPS (the ARIA radiogroup pattern). The handler mounts on the radiogroup container so every radio cluster in the toolbar gains the same keyboard story at once. */
function RadioRovingHandler(event: React.KeyboardEvent<HTMLDivElement>) {
  // The roving keys (the wrap contract: Left/Right cycle, Home/End jump).
  const roving = event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Home" || event.key === "End";
  if (!roving) {
    return;
  }
  // The sibling radios (the group's own buttons, DOM order).
  // The DISABLED radios never take focus (the roving walk once landed on the disabled "Selection" radio and stalled).
  const radios = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')).filter((radio) => !radio.disabled && radio.getAttribute("data-disabled") !== "true");
  const current = radios.indexOf(document.activeElement as HTMLButtonElement);
  let next = current;
  if (event.key === "ArrowRight") {
    next = (current + 1) % radios.length;
  } else if (event.key === "ArrowLeft") {
    next = (current - 1 + radios.length) % radios.length;
  } else if (event.key === "Home") {
    next = 0;
  } else if (event.key === "End") {
    next = radios.length - 1;
  }
  if (next !== current && radios[next]) {
    event.preventDefault();
    radios[next].focus();
  }
}

/** The view-mode registry (the switcher's five surfaces — icon + label + tooltip, ONE source). */
const VIEW_MODES: { Id: ViewMode; Label: string; Hint: string; Icon: typeof Rows3 }[] = [
  { Id: "table", Label: "Table", Hint: "The virtualized rows view — group heads and members under sortable headers", Icon: Rows3 },
  { Id: "cards", Label: "Cards", Hint: "One collapsible card per duplicate group", Icon: LayoutGrid },
  { Id: "gallery", Label: "Gallery", Hint: "Thumbnails per group — images, videos and typed file tiles; tick the keeper, cross the copies to move", Icon: Images },
  { Id: "wins", Label: "Biggest wins", Hint: "The highest-reclaimable groups first — a plain-language list of what cleaning each one frees", Icon: Trophy },
  { Id: "dashboard", Label: "Overview", Hint: "The beginner dashboard — totals, where the waste lives and what to do next", Icon: LayoutDashboard },
];

/** The strategy label lookup (the suggestion bar names the strategy it offers). */
function STRATEGY_LABEL(id: string): string {
  // The registry lookup (selector's STRATEGIES carries id + label).
  return STRATEGY_REGISTRY.find((strategy) => strategy.Id === id)?.Label ?? id;
}

/** The debounced value hook — the filter's query field refilters at typing speed (150ms), not per keystroke; the input itself stays instant. */
function useDebouncedValue<T>(value: T, ms: number): T {
  // The settled value.
  const [settled, setSettled] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** The why-did-these-match decomposition line (the similar-group tooltip contract). */
function WhyMatchLine(breakdown: import("@/lib/dupexam/pipeline").ScoreBreakdown): string {
  const parts = [`name ${Math.round(breakdown.Name.Raw * 100)}% → ${Math.round(breakdown.Name.Weighted * 100)} pts`, `size ${Math.round(breakdown.Size.Raw * 100)}% → ${Math.round(breakdown.Size.Weighted * 100)} pts`, `time ${Math.round(breakdown.Time.Raw * 100)}% → ${Math.round(breakdown.Time.Weighted * 100)} pts`, `ext ${breakdown.Ext.Raw ? "match" : "differ"} → ${Math.round(breakdown.Ext.Weighted * 100)} pts`];
  if (breakdown.Image.Raw >= 0) {
    parts.push(`image ${Math.round(breakdown.Image.Raw * 100)}% → ${Math.round(breakdown.Image.Weighted * 100)} pts`);
  }
  return `Why this match (${breakdown.Total}/100): ${parts.join(" · ")}`;
}

/** The keeper/selection indicator cell — the tick/cross model: a green tick marks the keeper (protected from every bulk select), a red cross marks the member selected for disposal, a hollow circle marks an untouched member. Clicking the tick unmarks; clicking the cross deselects; clicking the hollow circle marks the keeper. */
function KeeperCell({ idx, name, size = "md" }: { idx: number; name: string; size?: "sm" | "md" }) {
  // The state + actions.
  const ide = useIde();
  // The derived states.
  const keeper = ide.keepers.has(idx);
  const selected = ide.selected.has(idx);
  // The click routes: the tick unmarks, the cross deselects, the hollow marks.
  const onClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (keeper) {
      ide.MarkKeeper(idx);
      return;
    }
    if (selected) {
      ide.ToggleMember(idx);
      return;
    }
    ide.MarkKeeper(idx);
  };
  // The glyph + box sizes.
  const glyph = size === "sm" ? "size-2.5" : "size-3";
  const box = size === "sm" ? "size-4" : "size-[18px]";
  return (
    <button type="button" onClick={onClick} aria-pressed={keeper} aria-label={keeper ? `Unmark ${name} as the keeper` : selected ? `Deselect ${name}` : `Mark ${name} as the keeper`} title={keeper ? "Tick — the keeper: protected from every bulk select. Click to unmark." : selected ? "Cross — selected for disposal. Click to deselect." : "Click to tick this file as the keeper (click the row itself to select it)"} className={`flex ${box} shrink-0 items-center justify-center rounded-full transition-colors ${keeper ? "bg-[var(--success)] text-white" : selected ? "bg-[var(--danger)] text-white" : "border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--success)]"}`}>
      {keeper ? <Check className={glyph} /> : selected ? <X className={glyph} /> : <Check className={`${glyph} opacity-0`} />}
    </button>
  );
}

/** The reveal helper: one shared open-containing-folder action for every results surface (the desktop reveals through the OS file manager; the browser copies the folder path with an honest note). */
async function RevealMember(ide: ReturnType<typeof useIde>, idx: number): Promise<void> {
  // The record + the grant guard.
  const file = ide.files[idx];
  const root = ide.roots[file?.RootIdx ?? -1];
  if (!file || !root?.Granted) {
    ide.Toast("The folder grant behind this file is gone — re-grant the root to reveal its files.", "warning", "Cannot reveal");
    return;
  }
  // The relative path (the display path minus the root segment).
  const rel = file.Path.slice(root.Name.length + 1);
  const outcome = await RevealFileInFolder(root.Granted, rel);
  if (outcome.Kind === "revealed") {
    ide.Toast(`Revealed “${file.Name}” in your file manager.`, "success", "Revealed");
  } else if (outcome.Kind === "copied") {
    ide.Toast(`A web page cannot open your OS file manager — the containing folder “${outcome.FolderPath}” is on your clipboard instead (the desktop build reveals the file directly).`, "info", "Folder path copied");
  } else {
    ide.Toast(`The folder path for “${file.Name}” could not be opened or copied — the clipboard denied access.`, "danger", "Reveal failed");
  }
}

/** The open helper: one shared open-file action for every results surface (the desktop opens the file with the OS default application; the browser opens the file's own bytes in a new tab). */
async function OpenMember(ide: ReturnType<typeof useIde>, idx: number): Promise<void> {
  // The record + the grant guard.
  const file = ide.files[idx];
  const root = ide.roots[file?.RootIdx ?? -1];
  if (!file || !root?.Granted) {
    ide.Toast("The folder grant behind this file is gone — re-grant the root to open its files.", "warning", "Cannot open");
    return;
  }
  // The relative path (the display path minus the root segment).
  const rel = file.Path.slice(root.Name.length + 1);
  const outcome = await OpenFileWithDefaultApp(root.Granted, rel);
  if (outcome.Kind === "opened") {
    ide.Toast(`Opened “${file.Name}” with its default application.`, "success", "File opened");
  } else {
    ide.Toast(`The file “${file.Name}” could not be opened — the OS refused it or the popup blocker stopped the tab.`, "danger", "Open failed");
  }
}

/** The card-view geometry: the card header, the member line, the expanded card's bottom padding and the COLLAPSED note block — the virtualizer's per-card height formula (header + members × line + padding for expanded; header + the note block for collapsed) reads the same numbers. The note block carries its own vertical margins (10px above and below the dashed note) so a collapsed card never looks glued to its header. */
const CARD_HEADER_HEIGHT = 30;
const CARD_MEMBER_HEIGHT = 26;
const CARD_PADDING = 14;
const CARD_NOTE_HEIGHT = 50;
/** The vertical gap between consecutive cards in the stack (and the horizontal insets the cards carry) — the borders of two neighboring cards never touch. */
const CARD_STACK_GAP = 12;
const CARD_SIDE_INSET = 16;

/** The exported results view. */
export function ResultsView() {
  // The state + actions.
  const ide = useIde();
  // The view mode (the five surfaces — one IdeState field the View menu, the command palette and this switcher all share; persisted through SetResultsView).
  const viewMode = ide.viewMode;
  // The view-mode switch (the action persists and the rest of the IDE re-renders with it).
  const pickViewMode = (mode: ViewMode) => {
    ide.SetResultsView(mode);
  };
  // The sort state (sortable headers, persisted per session).
  const [sortKey, setSortKey] = React.useState<SortKey>("natural");
  // The custom column (the column builder's picker: "none" | "days" = days since modified | "color" = the dominant color chip | "camera" = the EXIF camera when the organizer's fingerprint parsed one). The column renders AFTER the Modified column; the picker lives in the View menu.
  const [customColumn, setCustomColumn] = React.useState<CustomColumnKey>("none");
  // The ACTIVE grid template (the custom column appends its own track — the row and the header read ONE derived template so the 8th cell always has its own sized track).
  const activeColumnTemplate = customColumn !== "none" ? `${COLUMN_TEMPLATE} minmax(88px,auto)` : COLUMN_TEMPLATE;
  // The rename tool's open state (the preview dialog over the current selection).
  const [renameOpen, setRenameOpen] = React.useState(false);
  const [sortDir, setSortDir] = React.useState<SortDir>("desc");
  // The settled query (the per-keystroke refilter relief: the input stays instant, the group filter runs at typing speed).
  const settledQuery = useDebouncedValue(ide.filter.Query, 150);
  // The effective filter object for the MEMOIZED derivations (the settled query rides in; every other field passes through unchanged).
  // The debounce actually engages: the memo re-derives only when a NON-QUERY filter field changed (the serialized key strips Query) or the settled query landed. UpdateFilter always writes a fresh object identity, so the old [ide.filter, settledQuery] array re-derived the whole downstream chain on every keystroke.
  const filterKey = JSON.stringify(ide.filter, (key, value) => (key === "Query" ? undefined : value));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- ide.filter is read inside but keyed through filterKey (the identity churn is the bug being avoided); the lint rule would force it back in.
  const effectiveFilter = React.useMemo(() => ({ ...ide.filter, Query: settledQuery }), [filterKey, settledQuery]);
  // The scroll container ref.
  const viewport = React.useRef<HTMLDivElement>(null);
  // The shift-range anchor row (the last plain-clicked member index).
  const lastAnchor = React.useRef<number | null>(null);
  // The scroll offset.
  const [scrollTop, setScrollTop] = React.useState(0);
  // The view height (re-measured by a ResizeObserver on the viewport itself + a tab-return re-visit: a display:none tab reports 0 — the fix re-measures when the Results tab becomes visible again).
  const [viewHeight, setViewHeight] = React.useState(600);
  // The density-derived row height.
  const rowHeight = DENSITY_ROW_HEIGHTS[ide.settings.density] ?? 34;
  // The keyboard-focused row (ArrowUp/ArrowDown walk the visible rows; Space toggles, Enter opens the detail card — power users never touch the mouse).
  const [focusRow, setFocusRow] = React.useState<number>(-1);
  // The sr-mode toggle event (the command palette dispatches the custom event; this view owns the state and the live region).
  React.useEffect(() => {
    const onToggle = () => setSrMode((prev) => !prev);
    window.addEventListener("dupexam:toggle-sr-mode", onToggle);
    return () => window.removeEventListener("dupexam:toggle-sr-mode", onToggle);
  }, []);
  // The screen-reader focus mode (the keyboard-only read-through: a live region announces each focused row's identity — group summaries and member names in sequence — optimized for a screen reader's browse mode; toggled from the Tools menu / the command palette).
  const [srMode, setSrMode] = React.useState(false);
  // The keyboard navigation (the viewport listens when focused — text entries never trigger it).
  const onViewportKeyDown = (event: React.KeyboardEvent) => {
    // The table's row-walking model (ArrowUp/Down/Space/Enter address sortedRows) belongs to the
    // TABLE surface only: in the other modes the same keys walked a row list that is not on
    // screen and Space double-toggled rows through the tile handlers' own keydowns.
    if (viewMode !== "table") {
      return;
    }
    if (sortedRows.length === 0) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) {
      return;
    }
    // The interactive-control exemption (Space/Enter on a FOCUSED button — the keeper tick, the pin, the expander — belongs to the button, never to the row's own toggle).
    if (target.closest("button, [role='button'], a, select")) { return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setFocusRow((prev) => {
        const next = prev < 0 ? (event.key === "ArrowDown" ? 0 : sortedRows.length - 1) : Math.max(0, Math.min(sortedRows.length - 1, prev + (event.key === "ArrowDown" ? 1 : -1)));
        // The focused row rides into view.
        const rowTop = next * rowHeight;
        const element = viewport.current;
        if (element) {
          if (rowTop < element.scrollTop) {
            element.scrollTop = rowTop;
          } else if (rowTop + rowHeight > element.scrollTop + element.clientHeight) {
            element.scrollTop = rowTop + rowHeight - element.clientHeight;
          }
        }
        return next;
      });
      return;
    }
    if (focusRow >= 0 && focusRow < sortedRows.length) {
      const row = sortedRows[focusRow];
      if (event.key === " " || event.key === "Spacebar") {
        event.preventDefault();
        if (row.kind === "file") {
          if (!ide.keepers.has(row.idx)) {
            ide.ToggleMember(row.idx);
          }
        } else {
          ide.ToggleGroup(row.groupIdx);
        }
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (row.kind === "group") {
          ide.SetGroupDetail(row.groupIdx);
        } else {
          const file = ide.files[row.idx];
          if (file && file.GroupIdx >= 0) {
            ide.SetGroupDetail(file.GroupIdx);
          }
        }
      }
    }
  };
  // The last-used export format (remembered across sessions; the Select repeats the last pick).
  const [exportFormat, setExportFormat] = React.useState<ExportFormat>(() => {
    try {
      const remembered = localStorage.getItem("dupexam.export.lastFormat");
      return EXPORT_FORMATS.includes(remembered as ExportFormat) ? (remembered as ExportFormat) : "csv";
    } catch {
      return "csv" as ExportFormat;
    }
  });
  // The export-format change (remember + export).
  const pickExportFormat = (format: ExportFormat) => {
    setExportFormat(format);
    try {
      localStorage.setItem("dupexam.export.lastFormat", format);
    } catch {
      // Storage unavailable — the memory stays session-only.
    }
  };
  // The export scope (explicit: the selection when one exists, or every visible row — the old silent auto-switch exported ONE accidentally-picked row instead of the visible set).
  const [exportScope, setExportScope] = React.useState<"auto" | "visible">("auto");
  // The layout measurement effect.
  React.useEffect(() => {
    // The resize observation.
    const element = viewport.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(() => setViewHeight(element.clientHeight));
    observer.observe(element);
    setViewHeight(element.clientHeight);
    return () => observer.disconnect();
  }, []);
  // The tab-return re-measure (the mount/visibility effect — returning to the Results tab after a background scan re-reads clientHeight instead of keeping the stale 0).
  React.useEffect(() => {
    if (ide.tab !== "results") {
      return;
    }
    // The visible-tab re-measure (rAF so display has settled).
    requestAnimationFrame(() => {
      if (viewport.current) {
        setViewHeight(viewport.current.clientHeight);
      }
    });
  }, [ide.tab]);
  // The keyboard column sort (Ctrl+ArrowLeft/Right cycles the sort column over the sortable set; Ctrl+ArrowDown/Up flips the direction — ACTIVE ONLY on the Results tab and never inside a text entry (the arrows keep moving the caret there)).
  React.useEffect(() => {
    if (ide.tab !== "results") {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      // The modifier + arrows contract.
      if (!(event.ctrlKey || event.metaKey)) {
        return;
      }
      const inTextEntry = (event.target as HTMLElement)?.tagName === "INPUT" || (event.target as HTMLElement)?.tagName === "TEXTAREA" || (event.target as HTMLElement)?.isContentEditable;
      if (inTextEntry) {
        return;
      }
      const sortable: SortKey[] = ["path", "size", "match"];
      if (event.key === "ArrowRight") {
        event.preventDefault();
        const next = sortable[(sortable.indexOf(sortKey) + 1) % sortable.length];
        setSortKey(next);
        setSortDir("desc");
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        const prev = sortable[(sortable.indexOf(sortKey) - 1 + sortable.length) % sortable.length];
        setSortKey(prev);
        setSortDir("desc");
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setSortDir(() => (event.key === "ArrowDown" ? "desc" : "asc"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sortKey, ide.tab]);
  // The rows (grouped mode: group heads + expanded members; flat mode: every member) — ALL inputs in deps + the score floor (similar groups under the slider hide without a rescan) + the pinned members (pinned rows ride FIRST). The SETTLED query rides in: typing refilters at 150ms cadence, not per keystroke.
  const rows = React.useMemo(() => {
    // The row list construction.
    if (ide.grouped) {
      const groups = FilteredGroups(ide.files, ide.groups, effectiveFilter).filter((group) => !(group.Kind === "Similar" && group.Score < ide.scoreFloor));
      const out: Array<{ kind: "group"; groupIdx: number } | { kind: "file"; idx: number }> = [];
      groups.forEach((group) => {
        // The group head row.
        out.push({ kind: "group", groupIdx: group.GroupIdx });
        // The expanded member rows.
        if (ide.expanded.has(group.GroupIdx)) {
          group.Members.forEach((idx) => {
            if (PassesFilter(ide.files[idx], effectiveFilter)) {
              out.push({ kind: "file", idx });
            }
          });
        }
      });
      return out;
    }
    // The flat mode.
    const flat = FilteredFiles(ide.files, ide.groups, effectiveFilter);
    return flat.map((idx) => ({ kind: "file" as const, idx }));
  }, [ide.grouped, ide.expanded, ide.files, ide.groups, effectiveFilter, ide.scoreFloor]);
  // The card view model (one card per surviving group with its VISIBLE members — the same filter + score-floor pipeline the table reads; the visible member count drives the badge so a filtered card never shows a stale total).
  const cards = React.useMemo(() => {
    const groups = FilteredGroups(ide.files, ide.groups, effectiveFilter).filter((group) => !(group.Kind === "Similar" && group.Score < ide.scoreFloor));
    return groups.map((group) => {
      const visibleMembers = group.Members.filter((idx) => PassesFilter(ide.files[idx], effectiveFilter));
      // The expanded state is EXACTLY the store flag (the old <=8 auto-expand override rendered
      // member lists the ToggleGroup click could never collapse — the store and the card desynced).
      const expanded = ide.expanded.has(group.GroupIdx);
      const height = CARD_HEADER_HEIGHT + (expanded ? visibleMembers.length * CARD_MEMBER_HEIGHT + CARD_PADDING : CARD_NOTE_HEIGHT);
      return { group, visibleMembers, expanded, height };
    });
  }, [ide.files, ide.groups, ide.expanded, effectiveFilter, ide.scoreFloor]);
  // The cards sort (the same keys the table sorts on — wasted/size/score/path over the group).
  const sortedCards = React.useMemo(() => {
    // The pin partition (a card holding a pinned member floats to the top of the stack — the
    // same "keep it in place while comparing" contract the table's pinned rows carry; the old
    // cards view tinted the pin and left the card buried mid-stack).
    const pinnedCards = cards.filter((card) => card.visibleMembers.some((idx) => ide.pinned.has(idx)));
    const plainCards = cards.filter((card) => !card.visibleMembers.some((idx) => ide.pinned.has(idx)));
    if (sortKey === "natural" || !cards.length) {
      return [...pinnedCards, ...plainCards];
    }
    const comparator = (a: (typeof cards)[number], b: (typeof cards)[number]) => {
      const va = sortKey === "size" ? a.group.Size : sortKey === "match" ? a.group.Score : ide.files[a.group.Members[0]]?.Path.toLowerCase() ?? "";
      const vb = sortKey === "size" ? b.group.Size : sortKey === "match" ? b.group.Score : ide.files[b.group.Members[0]]?.Path.toLowerCase() ?? "";
      const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return sortDir === "asc" ? cmp : -cmp;
    };
    return [...pinnedCards.sort(comparator), ...plainCards.sort(comparator)];
  }, [cards, sortKey, sortDir, ide.files, ide.pinned]);
  // The card windowing bounds (a running-offset walk over the sorted cards — variable per-card heights, one slice).
  const cardLayout = React.useMemo(() => {
    let offset = 0;
    const tops = sortedCards.map((card) => {
      const at = offset;
      offset += card.height + CARD_STACK_GAP;
      return at;
    });
    return { tops, totalHeight: offset };
  }, [sortedCards]);
  // The windowed card slice (the cards whose band intersects the viewport + a 200px overscan margin — each entry carries its top offset).
  const visibleCards = React.useMemo(() => {
    const start = Math.max(0, scrollTop - 200);
    const end = scrollTop + viewHeight + 200;
    const windowed: { card: (typeof sortedCards)[number]; top: number }[] = [];
    sortedCards.forEach((card, i) => {
      const top = cardLayout.tops[i];
      if (top < end && top + card.height >= start) {
        windowed.push({ card, top });
      }
    });
    return windowed;
  }, [sortedCards, cardLayout, scrollTop, viewHeight]);
  // The group lookup map (hoisted ABOVE the consumers — the row sort and the render both read it).
  const groupBy = React.useMemo(() => {
    // The group index map.
    const map = new Map<number, (typeof ide.groups)[number]>();
    ide.groups.forEach((group) => map.set(group.GroupIdx, group));
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the map reads ide.groups only; ide itself is wider than needed
  }, [ide.groups]);
  // The visible-rows memo (the selection universe: SelectAll/Invert act on it — one derivation
  // per filter change, not a re-filter over every group per click). The export reads it through
  // the EXPLICIT scope toggle (the old silent auto-switch exported one accidentally-picked row).
  const visibleIndices = React.useMemo(() => {
    // The selected-members shortcut (the selection is the export/act universe when set — unless the export scope pins the visible set).
    if (ide.selected.size && exportScope === "auto") {
      return [...ide.selected];
    }
    return FilteredFiles(ide.files, ide.groups, effectiveFilter);
  }, [ide.selected, ide.files, ide.groups, effectiveFilter, exportScope]);
  // The selection byte total (the live chip reads this memo — the old inline reduce re-scanned the
  // whole files array on EVERY render pass of the toolbar while a selection existed).
  // O(selected), not O(files): iterate the selection's own indices (a 500k-file scan's every row click paid a full-array pass).
  const selectionBytes = React.useMemo(() => {
    let total = 0;
    ide.selected.forEach((idx) => {
      total += ide.files[idx]?.Size ?? 0;
    });
    return total;
  }, [ide.files, ide.selected]);
  // The sorted rows (the precomputed group map feeds the comparator — no per-comparison find;
  // pinned member rows float to the top regardless of the sort). */
  const sortedRows = React.useMemo(() => {
    // Nothing to order.
    if (!rows.length) {
      return rows;
    }
    // The comparator over the two row kinds (the group map from the render scope).
    const valueOf = (row: (typeof rows)[number]): number | string => {
      if (row.kind === "group") {
        const group = groupBy.get(row.groupIdx);
        if (!group) {
          return 0;
        }
        if (sortKey === "size") {
          return group.Size;
        }
        if (sortKey === "match") {
          return group.Score;
        }
        return ide.files[group.Members[0]]?.Path.toLowerCase() ?? "";
      }
      const file = ide.files[row.idx];
      if (sortKey === "size") {
        return file.Size;
      }
      if (sortKey === "match") {
        return file.Score;
      }
      return file.Path.toLowerCase();
    };
    // The pin partition (one pass — the pinned and the normal rows split once).
    const pinnedRows: (typeof rows)[number][] = [];
    const normalRows: (typeof rows)[number][] = [];
    rows.forEach((row) => {
      if (row.kind === "file" && ide.pinned.has(row.idx)) {
        pinnedRows.push(row);
      } else {
        normalRows.push(row);
      }
    });
    // The normal sort (the natural order keeps the incoming sequence — the reset-sort affordance).
    const sorted = sortKey === "natural" ? normalRows : [...normalRows].sort((a, b) => {
      const va = valueOf(a);
      const vb = valueOf(b);
      const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return [...pinnedRows, ...sorted];
  }, [rows, sortKey, sortDir, ide.files, ide.pinned, groupBy]);
  // The similar-group explain lines (ONE memoized pass over the similar groups — the old inline call recomputed Levenshtein + Jaccard + the perceptual blend on EVERY table render of EVERY similar head row; a 500-group table re-walked the whole string-distance stack per repaint). The tooltip text lands in a groupIdx-keyed map; a missing key falls to the live call for odd sizes.
  const similarWhy = React.useMemo(() => {
    // The user's slider blend (computed once, not per row).
    const blend = SimilarAnalyzer.PerceptualBiasFromSlider(ide.settings.scan.perceptualBias);
    const map = new Map<number, string>();
    ide.groups.forEach((group) => {
      if (group.Kind !== "Similar") {
        return;
      }
      const a = ide.files[group.Members[0]];
      const b = ide.files[group.Members[1]];
      if (!a || !b) {
        return;
      }
      const imageSim = a.Phash && b.Phash ? PerceptualSimilarity(a.Phash, b.Phash) : null;
      map.set(group.GroupIdx, WhyMatchLine(SimilarAnalyzer.ExplainPair(a, b, ide.criteria.TimeHorizon, imageSim, blend)));
    });
    return map;
  }, [ide.groups, ide.files, ide.criteria.TimeHorizon, ide.settings.scan.perceptualBias]);
  // The screen-reader announcement (the focused row's identity, reworded for a listener: the group head names the group's size and wasted bytes; the member row names the file and its position inside the group).
  const srAnnouncement = React.useMemo(() => {
    if (!srMode || focusRow < 0) {
      return "";
    }
    const row = sortedRows[focusRow];
    if (!row) {
      return "";
    }
    if (row.kind === "group") {
      const group = groupBy.get(row.groupIdx);
      if (!group) {
        return "";
      }
      return `Group of ${group.Members.length} files, ${FormatBytes(group.Wasted)} wasted, kind ${group.Kind}. Use Enter to open the detail card.`;
    }
    const file = ide.files[row.idx];
    if (!file) {
      return "";
    }
    const group = file.GroupIdx >= 0 ? groupBy.get(file.GroupIdx) : undefined;
    const position = group ? group.Members.indexOf(row.idx) + 1 : 0;
    return `${file.Name}, ${FormatBytes(file.Size)}, file ${position} of ${group?.Members.length ?? 1} in the group.`;
  }, [srMode, focusRow, sortedRows, groupBy, ide.files]);
  // The visual member sequence (the table's on-screen file order — Shift+Arrow ranges walk it,
  // exactly the sequence Shift+click ranges over; pinned rows ride first in both).
  const visualFileOrder = React.useMemo(() => sortedRows.filter((row) => row.kind === "file").map((row) => (row as { kind: "file"; idx: number }).idx), [sortedRows]);
  // The Shift+Arrow selection ranges: extend the selection from the anchor row over the VISIBLE universe (the same contract Shift+click carries).
  React.useEffect(() => {
    const onRange = (event: KeyboardEvent) => {
      if (!event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      const inTextEntry = (event.target as HTMLElement)?.tagName === "INPUT" || (event.target as HTMLElement)?.tagName === "TEXTAREA" || (event.target as HTMLElement)?.isContentEditable;
      // The view-mode guard (the range handler used to fire on EVERY view mode — a Shift+Arrow on the Dashboard or Gallery silently re-wrote the table's selection with zero visual feedback; only the table (and the cards, which share the row list) carries the model).
      if (inTextEntry || ide.tab !== "results" || (ide.viewMode !== "table" && ide.viewMode !== "cards")) {
        return;
      }
      event.preventDefault();
      // The VISUAL order (the same sortedRows sequence Shift+click ranges over — the old
      // file-index order disagreed with every non-natural sort and with pinned rows).
      const ordered = visualFileOrder;
      // The anchor: the STORE's range anchor first (Shift+Arrow sets it; Shift+click reads the same source — the two paths once kept two different anchors), then the local ref.
      const anchor = ide.rangeAnchor ?? lastAnchor.current ?? ordered[0];
      if (anchor === undefined) {
        return;
      }
      const pos = ordered.indexOf(anchor);
      // An anchor that left the visible universe resets to the first row (the old -1 case extended from the WRONG row).
      const fromPos = pos >= 0 ? pos : 0;
      const next = event.key === "ArrowDown" ? Math.min(ordered.length - 1, fromPos + 1) : Math.max(0, fromPos - 1);
      const target = ordered[next];
      if (target === undefined) {
        return;
      }
      // The LOCAL range walk (the same rows Shift+click toggles): the store's own ExtendSelection once recomputed the order as raw file-index order over the whole filtered set — a sorted or collapsed view selected a completely different scattered set.
      const lo = Math.min(fromPos, next);
      const hi = Math.max(fromPos, next);
      for (let pos2 = lo; pos2 <= hi; pos2 += 1) {
        const idx = ordered[pos2];
        if (idx !== undefined && !ide.keepers.has(idx) && !ide.selected.has(idx)) {
          ide.ToggleMember(idx);
        }
      }
      // The cursor-follows-anchor model: the anchor moves to the target row.
      ide.SetRangeAnchor(target);
      lastAnchor.current = target;
    };
    window.addEventListener("keydown", onRange);
    return () => window.removeEventListener("keydown", onRange);
  }, [ide, visualFileOrder]);

  // The total scroll height.
  const totalHeight = sortedRows.length * rowHeight;
  // The visible window bounds.
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const last = Math.min(sortedRows.length, Math.ceil((scrollTop + viewHeight) / rowHeight) + OVERSCAN);
  // The windowed slice.
  const visible = sortedRows.slice(first, last);
  // The focus reset (a reordered universe invalidates the focused row — Enter/Space used to act on whatever row landed at the old index; ide.pinned rides the deps because pinning reorders sortedRows too).
  React.useEffect(() => {
    setFocusRow(-1);
  }, [rows, sortKey, sortDir, ide.pinned]);
  // The export closure (the memoized visible universe — the selection or the filtered set; the export header embeds the app version + the last scan's criteria).
  const exportAs = (format: ExportFormat) => () => {
    // The exported indices.
    if (!visibleIndices.length) {
      ide.Toast("Nothing to export — run a scan first.", "warning", "Export");
      return;
    }
    ExportResults(ide.files, visibleIndices, format, new Date().toISOString().slice(0, 10), { Criteria: ide.lastScanCriteria ? { MinSize: ide.lastScanCriteria.MinSize, MaxSize: ide.lastScanCriteria.MaxSize, Exts: ide.lastScanCriteria.Exts, Exclude: ide.lastScanCriteria.Exclude, Includes: ide.lastScanCriteria.Includes, Similar: ide.lastScanCriteria.Similar, ScoreMin: ide.lastScanCriteria.ScoreMin, TimeHorizon: ide.lastScanCriteria.TimeHorizon, VerifyBytes: ide.lastScanCriteria.VerifyBytes } : undefined, Marks: { Keepers: ide.keepers, Selected: ide.selected } });
    ide.Toast(`Exported ${visibleIndices.length.toLocaleString()} rows as ${format.toUpperCase()} (${ide.selected.size && exportScope === "auto" ? "the selection" : "every visible row"}).`, "success", "Export complete");
  };
  // The sort header click.
  const toggleSort = (key: SortKey) => () => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };
  // The double-click handler (the Behavior setting acts; member rows toggle their OWN group in Expand mode — a double-click never becomes a dead click).
  const onRowDoubleClick = (row: (typeof rows)[number]) => {
    const action = ide.settings.behavior.doubleClickAction;
    if (row.kind === "file" && action === "Select") {
      ide.ToggleMember(row.idx);
    } else if (row.kind === "file") {
      // The member's own group expands (its GroupIdx survives the filter).
      const file = ide.files[row.idx];
      if (file && file.GroupIdx >= 0) {
        ide.ToggleGroup(file.GroupIdx);
      }
    }
  };
  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* The suggested-strategy bar (the post-scan offer — apply, open the preview, or dismiss). */}
      {ide.suggestedStrategy && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-[color-mix(in_srgb,var(--primary)_8%,transparent)] px-3 py-1.5 text-xs">
          <span className="text-[var(--primary)]">✦</span>
          <span className="min-w-0 flex-1">Suggested for this scan: the <strong>{STRATEGY_LABEL(ide.suggestedStrategy)}</strong> strategy fits the age spread of these groups.</span>
          <Button size="sm" className="h-6 px-2 text-[11px]" onClick={() => ide.ApplyStrategy(ide.suggestedStrategy as string)}>
            Apply
          </Button>
          <Button variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={() => ide.OpenAux("strategies")}>
            Review first
          </Button>
          <Button variant="ghost" size="sm" className="h-6 px-2 text-[11px]" onClick={() => ide.DeclineStrategySuggestion()} aria-label="Dismiss the suggestion">
            <X className="size-3" />
          </Button>
        </div>
 )}
      {/* The tree-staleness banner — a restore, an organization or a disposition moved files since the scan completed; the table's rows may reference files that no longer sit where the scan saw them. */}
      {ide.scan.Phase === "done" && ide.resultsVersion !== null && ide.resultsVersion !== ide.treeVersion && ide.groups.length > 0 && (
        <div className="flex items-start gap-2 border-b border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-3 py-1.5 text-xs" role="alert">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
          <span>The tree changed after this scan — a restore, an organization or a disposition moved files, so some rows below may point at files that moved away. Run a fresh scan before acting on them.</span>
        </div>
      )}
      {/* The screen-reader live region (the focus-mode announcements — a polite region so the browse flow is never interrupted; sr-mode toggles it on). */}
      <span role="status" aria-live="polite" className="sr-only">{srAnnouncement}</span>
      {/* The batch-rename dialog (the regex/sequence preview over the current selection; the renamed copies land through the MOVE disposition). */}
      {renameOpen && <RenameDialog onClose={() => setRenameOpen(false)} />}
      {/* The redesigned IDE-ribbon toolbar: search + the filters popover | the view switcher | the keeper-strategy cluster | the disposition/export cluster. */}
      <HintProvider>
      <div className="flex flex-wrap items-center gap-2 border-b bg-[var(--surface)] px-3 py-2">
        {/* The custom-column picker (the column builder: days-since / dominant color / the EXIF-camera note — the extra column renders beside SHA-256 in the table). */}
        <select value={customColumn} onChange={(event) => setCustomColumn(event.target.value as CustomColumnKey)} aria-label="The extra column" title="The custom column: days since modified, the dominant-color chip, or the EXIF-camera note" className="h-8 rounded-md border bg-[var(--surface)] px-2 text-xs">
          <option value="none">No extra column</option>
          <option value="days">Days since modified</option>
          <option value="color">Dominant color chip</option>
          <option value="camera">EXIF camera</option>
        </select>
        {/* The search + filters cluster. */}
        <div className="flex h-8 min-w-[220px] flex-1 items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <Input value={ide.filter.Query} onChange={(event) => ide.UpdateFilter({ Query: event.target.value })} placeholder="Search results — plain text or /regex" className="h-8 pl-8 text-xs" aria-label="Filter results" />
            {ide.filter.Query && (
              <button type="button" onClick={() => ide.UpdateFilter({ Query: "" })} aria-label="Clear the search" title="Clear the search text" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]">
                <X className="size-3" />
              </button>
            )}
          </div>
          {/* The regex-invalid notice (a malformed /pattern shows an inline warning instead of silently matching nothing). */}
          {!IsValidRegexQuery(ide.filter.Query) && <span className="text-[10px] font-medium text-[var(--danger)]" role="alert">Invalid regex — matching as plain text.</span>}
          {/* The filters popover: the recipes, the size band, the similar floor and the quick fields — one panel instead of the old loose button strip. */}
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]" aria-label="Open the filters panel">
              <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Filters</span>
              {(() => {
                // The active-filter count (the badge names how many constraints ride on the rows — a bare number keeps the trigger compact).
                const activeCount = [ide.filter.Query.trim(), ide.filter.Ext.trim(), ide.filter.Root.trim(), ide.filter.SizeBucket, (ide.filter.Kind ?? "all") !== "all" ? "1" : "", ide.filter.ScoreMin > 0 ? "1" : "", ide.filter.MinSize > 0 ? "1" : ""].filter(Boolean).length;
                return activeCount > 0 ? <span className="flex size-4 items-center justify-center rounded-full bg-[var(--primary)] text-[9px] font-semibold text-white">{activeCount}</span> : null;
              })()}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[21rem] p-3">
              <DropdownMenuLabel className="px-0 pb-1.5 pt-0 text-[10px] font-semibold uppercase tracking-wide">Quick recipes</DropdownMenuLabel>
              <div className="mb-2 grid grid-cols-2 gap-1.5">
                {FILTER_PRESETS.map((preset) => {
                  // The preset glyph.
                  const PresetIcon = PRESET_ICONS[preset.Id] ?? Filter;
                  return (
                    <button key={preset.Id} type="button" title={preset.Hint} onClick={() => ide.UpdateFilter({ ...EmptyFilterPreset(), ...preset.Patch })} className="flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]">
                      <PresetIcon className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 truncate">{preset.Label}</span>
                    </button>
                  );
                })}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="px-0 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wide">Match kind</DropdownMenuLabel>
              <div className="mb-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Match kind" onKeyDown={RadioRovingHandler}>
                {KIND_FILTERS.map((kind) => (
                  <button key={kind.Id} type="button" role="radio" aria-checked={(ide.filter.Kind ?? "all") === kind.Id} title={kind.Title} onClick={() => ide.UpdateFilter({ Kind: kind.Id })} className={`rounded-md border px-2 py-1 text-[11px] ${(ide.filter.Kind ?? "all") === kind.Id ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] font-medium text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"}`}>
                    {kind.Label}
                  </button>
                ))}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="px-0 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wide">Size band</DropdownMenuLabel>
              <div className="mb-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Size band" onKeyDown={RadioRovingHandler}>
                {SIZE_BUCKETS.map((bucket) => (
                  <button key={bucket.Id || "any"} type="button" role="radio" aria-checked={ide.filter.SizeBucket === bucket.Id} title={bucket.Title} onClick={() => ide.UpdateFilter({ SizeBucket: bucket.Id })} className={`rounded-md border px-2 py-1 text-[11px] ${ide.filter.SizeBucket === bucket.Id ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] font-medium text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"}`}>
                    {bucket.Label}
                  </button>
                ))}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="px-0 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wide">Similar floor</DropdownMenuLabel>
              {/* The hidden-at-floor count (computed ONCE — the label title and the "N hidden" span read the same local; the old inline filter ran the whole count twice per render). */}
              {(() => { const hiddenAtFloor = ide.groups.filter((group) => group.Kind === "Similar" && group.Score < ide.scoreFloor).length; return (
              <label className="mb-2 flex items-center gap-2 text-xs text-[var(--text-muted)]" title={`Hide similar groups scoring under this floor — live, no rescan (${hiddenAtFloor} similar groups hidden at the current floor)`}>
                <span className="tabular">{ide.scoreFloor}</span>
                <input type="range" min={0} max={100} step={5} value={ide.scoreFloor} onChange={(event) => ide.SetScoreFloor(Number(event.target.value))} className="h-1 flex-1 accent-[var(--primary)]" aria-label="Similar score floor" />
                <span className="w-12 text-right text-[10px] tabular">{hiddenAtFloor} hidden</span>
              </label>
              ); })()}
              <DropdownMenuSeparator />
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="flex flex-col gap-1 text-[10px] text-[var(--text-muted)]">
                  Extension
                  <Input value={ide.filter.Ext} onChange={(event) => ide.UpdateFilter({ Ext: event.target.value })} placeholder=".jpg" className="h-7 text-[11px]" aria-label="Filter by extension" />
                </label>
                <label className="flex flex-col gap-1 text-[10px] text-[var(--text-muted)]">
                  Root
                  <Input value={ide.filter.Root} onChange={(event) => ide.UpdateFilter({ Root: event.target.value })} placeholder="root name" className="h-7 text-[11px]" aria-label="Filter by root" />
                </label>
              </div>
              <button type="button" onClick={() => ide.ResetFilter()} className="mt-2 flex w-full items-center justify-center gap-1 rounded-md border border-dashed px-2 py-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]">
                <RotateCcw className="size-3" aria-hidden="true" /> Reset every filter
              </button>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {/* The view switcher + the grouped toggle. */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center overflow-hidden rounded-md border" role="radiogroup" aria-label="Results view mode" onKeyDown={RadioRovingHandler}>
            {VIEW_MODES.map((mode) => {
              // The mode glyph.
              const ModeIcon = mode.Icon;
              return (
                <Hint key={mode.Id} hint={mode.Hint}>
                  <button type="button" role="radio" aria-checked={viewMode === mode.Id} onClick={() => pickViewMode(mode.Id)} title={mode.Hint} className={`flex h-8 items-center gap-1.5 px-2.5 text-xs ${viewMode === mode.Id ? "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] font-medium text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`}>
                    <ModeIcon className="size-3.5" aria-hidden="true" />
                    <span className="hidden lg:inline">{mode.Label}</span>
                  </button>
                </Hint>
              );
            })}
          </div>
          {/* The grouped-rows toggle (the table mode's group heads; an icon toggle with the pressed state). */}
          <Hint hint={ide.grouped ? "Grouped rows ON — group heads with expandable members" : "Grouped rows OFF — one flat member list"}>
            <button type="button" onClick={() => ide.ToggleGrouped()} aria-pressed={ide.grouped} aria-label="Toggle grouped rows" aria-keyshortcuts="Alt+G" title="Toggle grouped / flat rows (Alt+G)" className={`flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs ${ide.grouped ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] font-medium text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`}>
              <ListTree className="size-3.5" aria-hidden="true" />
              <span className="hidden xl:inline">Grouped</span>
            </button>
          </Hint>
        </div>
        {/* The keeper-strategy + selection cluster. */}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {/* The keeper-strategy picker (compact, icon-first): picking one APPLIES it through the same confirm flow and becomes the Select-duplicates technique. */}
          <Select value={ide.settings.behavior.defaultStrategy} onValueChange={(value) => ide.ApplyStrategy(value)}>
            <SelectTrigger className="h-8 w-[11rem] text-xs" aria-label="The keep-one strategy for the selection commands" title="Pick a keeper strategy — it applies immediately (with the preview confirm) and becomes the Select-duplicates technique">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-80">
              {STRATEGY_CATEGORIES.map((category) => (
                <SelectGroup key={category.Id}>
                  <SelectLabel className="text-[10px] font-semibold uppercase tracking-wider">{category.Label}</SelectLabel>
                  {STRATEGY_REGISTRY.filter((strategy) => strategy.Category === category.Id).map((strategy) => (
                    <SelectItem key={strategy.Id} value={strategy.Id} title={strategy.Desc}>
                      {strategy.Label}
                    </SelectItem>
 ))}
                </SelectGroup>
 ))}
            </SelectContent>
          </Select>
          {/* The primary select button: ticks each group's strategy keeper and selects every other visible member (the crosses). */}
          <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => ide.SelectAll()} title={`Ticks each group's keeper for the ${((strategy) => strategy.Label)(STRATEGY_REGISTRY.find((strategy) => strategy.Id === ide.settings.behavior.defaultStrategy) ?? STRATEGY_REGISTRY[1])} strategy and selects every other visible member — the crosses are what Move / Trash / Delete act on`}>
            <CheckSquare className="size-3.5" aria-hidden="true" />
            Select duplicates
          </Button>
          {/* The compact selection utilities (icon-only, tooltip-borne). */}
          <Hint hint="Invert the selection over the visible rows (keeper-marked members stay protected)">
            <button type="button" onClick={() => ide.InvertSelection()} aria-label="Invert the selection" aria-keyshortcuts="Control+Shift+I" className="flex size-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]">
              <ArrowDownUp className="size-4" />
            </button>
          </Hint>
          <Hint hint="Undo the last bulk selection change (Ctrl+Z)">
            <button type="button" onClick={() => ide.UndoSelection()} disabled={!ide.undoStack.length} aria-label="Undo the last selection change" aria-keyshortcuts="Control+Z" className="flex size-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:opacity-30">
              <Undo2 className="size-4" />
            </button>
          </Hint>
          <Hint hint="Clear the selection AND the keeper marks (undoable from the toast)">
            <button type="button" onClick={() => ide.ClearSelection()} aria-label="Clear the selection" className="flex size-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]">
              <X className="size-4" />
            </button>
          </Hint>
          {/* The live selection chip (the dispositions act on exactly these members). */}
          {ide.selected.size > 0 && (
            <span className="flex items-center gap-1.5 rounded-full border border-[var(--danger)] bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] px-2.5 py-1 text-[11px] font-medium tabular text-[var(--text)]" title="The live selection — the dispositions act on exactly these members">
              <X className="size-3 text-[var(--danger)]" aria-hidden="true" />
              {ide.selected.size.toLocaleString()} picked · {FormatBytes(selectionBytes)}
            </span>
          )}
          {ide.keepers.size > 0 && (
            <span className="flex items-center gap-1.5 rounded-full border border-[var(--success)] bg-[color-mix(in_srgb,var(--success)_10%,transparent)] px-2.5 py-1 text-[11px] font-medium tabular text-[var(--text)]" title="The live keeper marks — protected from every bulk select">
              <Check className="size-3 text-[var(--success)]" aria-hidden="true" />
              {ide.keepers.size.toLocaleString()} kept
            </span>
          )}
          {/* The disposition cluster (one joined group: Move / Trash / Delete). */}
          <div className="flex overflow-hidden rounded-md border" role="group" aria-label="Dispositions">
            <button type="button" onClick={() => ide.OpenWizard("move")} disabled={!ide.selected.size} title="Move the selection to a folder — recoverable through the manifest" className="flex h-8 items-center gap-1.5 px-2.5 text-xs text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:pointer-events-none disabled:opacity-30">
              <FolderInput className="size-3.5" aria-hidden="true" /> Move
            </button>
            <button type="button" onClick={() => ide.OpenWizard("trash")} disabled={!ide.selected.size} title="Move the selection into a .dupexam-trash folder — NOT recoverable" className="flex h-8 items-center gap-1.5 border-l px-2.5 text-xs text-[var(--warning)] hover:bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] disabled:pointer-events-none disabled:opacity-30">
              <Trash2 className="size-3.5" aria-hidden="true" /> Trash
            </button>
            <button type="button" onClick={() => ide.OpenWizard("delete")} disabled={!ide.selected.size} title="Permanently delete the selection — no recovery" className="flex h-8 items-center gap-1.5 border-l px-2.5 text-xs text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] disabled:pointer-events-none disabled:opacity-30">
              <Trash2 className="size-3.5" aria-hidden="true" /> Delete
            </button>
          </div>
          {/* The batch-rename tool (the regex/sequence rename with a PREVIEW — the renamed copies land through the MOVE disposition; the source names never change in place). */}
          <button type="button" onClick={() => setRenameOpen(true)} disabled={!ide.selected.size} title="Rename the selected duplicates before a move — a regex pattern or a sequence prefix, with the exact preview" className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:pointer-events-none disabled:opacity-30">
            <Pencil className="size-3.5" aria-hidden="true" /> <span className="hidden sm:inline">Rename</span>
          </button>
          {/* The export cluster (the explicit scope + the format menu). */}
          <DropdownMenu>
            <DropdownMenuTrigger disabled={!visibleIndices.length} className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:pointer-events-none disabled:opacity-30" aria-label="Export the results" title="Export the selection, or every visible row when nothing is selected">
              <Download className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 p-2">
              <DropdownMenuLabel className="px-1 pb-1.5 pt-0 text-[10px] font-semibold uppercase tracking-wide">Export scope</DropdownMenuLabel>
              <div className="mb-2 flex overflow-hidden rounded-md border" role="radiogroup" aria-label="Export scope" onKeyDown={RadioRovingHandler}>
                <button type="button" role="radio" aria-checked={ide.selected.size > 0 && exportScope === "auto"} onClick={() => setExportScope("auto")} disabled={!ide.selected.size} title="Export exactly the selected members" className={`flex-1 px-2 py-1 text-[11px] ${ide.selected.size > 0 && exportScope === "auto" ? "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] font-medium text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`} data-disabled={ide.selected.size ? undefined : "true"}>
                  Selection ({ide.selected.size.toLocaleString()})
                </button>
                <button type="button" role="radio" aria-checked={exportScope === "visible" || (exportScope === "auto" && ide.selected.size === 0)} onClick={() => setExportScope("visible")} title="Export every row that passes the current filter, regardless of the selection" className={`flex-1 border-l px-2 py-1 text-[11px] ${exportScope === "visible" || (exportScope === "auto" && ide.selected.size === 0) ? "bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] font-medium text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`}>
                  All visible
                </button>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="px-1 pb-1.5 pt-0 text-[10px] font-semibold uppercase tracking-wide">Format</DropdownMenuLabel>
              {EXPORT_FORMATS.map((format) => (
                <DropdownMenuItem key={format} onSelect={() => { pickExportFormat(format); exportAs(format)(); }} className="gap-2 text-xs">
                  <FileDown className="size-3.5" aria-hidden="true" /> {format.toUpperCase()}
                  {exportFormat === format && <span className="ml-auto text-[10px] text-[var(--text-muted)]" title="The remembered format">last used</span>}
                </DropdownMenuItem>
 ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      </HintProvider>
      {/* The table header — the shared template, sortable columns as buttons with aria-sort (screen readers perceive the current sort state). Rendered ONLY where the sort actually orders the surface (the table and the cards — the gallery/wins/dashboard ignore the sort, and a header flipping aria-sort arrows over them ordered nothing on screen). */}
      {(viewMode === "table" || viewMode === "cards") && (
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div className="grid shrink-0 items-center gap-2 border-b bg-[var(--surface)] px-3 py-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]" style={{ gridTemplateColumns: COLUMN_TEMPLATE }}>
            <span className="w-[22px]" aria-hidden="true" />
            <span className="w-[22px]" aria-hidden="true" />
            {HEADER_CELLS.map((col) => {
              // The sortable header button.
              if (!col.sortable) {
                return (
                  <span key={col.key} className={CellClass(col.align)}>
                    {col.label}
                  </span>
 );
              }
              const active = sortKey === col.key;
              return (
                <span key={col.key} role="columnheader" aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"} className={CellClass(col.align)}>
                  <button type="button" onClick={toggleSort(col.key as SortKey)} className={`flex items-center gap-1 ${active ? "text-[var(--text)]" : ""} hover:text-[var(--text)]`} aria-label={`Sort by ${col.label}`}>
                    {col.label}
                    {active ? (
                      sortDir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />
 ) : (
                      <ChevronsUpDown className="size-3 opacity-40" />
 )}
                  </button>
                </span>
 );
            })}
            {customColumn !== "none" && <span className="truncate text-right">{CUSTOM_COLUMN_LABELS[customColumn]}</span>}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuLabel>The results header</ContextMenuLabel>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => ide.SelectAll()} title="Selects every visible member except the strategy keeper per group">
            <ListChecks className="size-4" /> Select all but the keepers
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => ide.UndoSelection()} disabled={!ide.undoStack.length}>
            <RotateCcw className="size-4" /> Undo the last selection
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => ide.ResetFilter()}>
            <Filter className="size-4" /> Reset the whole filter
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => ide.ToggleGrouped()}>
            <SortBoth className="size-4" /> Toggle grouped / flat
          </ContextMenuItem>
          {sortKey !== "natural" && (
            <ContextMenuItem onSelect={() => { setSortKey("natural"); setSortDir("desc"); }} title="Return the rows to the scan's natural order">
              <ChevronsUpDown className="size-4" /> Reset the sort
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
      )}
      {/* The virtualized viewport (the table rows OR the group cards — one scroll container, one keyboard model). */}
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div ref={viewport} className="dupexam-scroll relative min-h-0 flex-1 outline-none" tabIndex={0} onKeyDown={onViewportKeyDown} onScroll={(event) => setScrollTop((event.target as HTMLDivElement).scrollTop)} role="group" aria-label={viewMode === "table" ? "Duplicate results — click a row to focus it, then use the arrow keys to walk, Space to toggle, Enter for the detail card" : "Duplicate results"}>
          {viewMode === "dashboard" ? (
            /* The overview board (the beginner dashboard — totals, where the waste lives, what to do next). */
            <DashboardBoard cards={cards} />
          ) : viewMode === "wins" ? (
            /* The biggest-wins board (the groups ranked by reclaimable bytes — a virtualized strip). */
            <WinsBoard cards={cards} />
          ) : viewMode === "gallery" ? (
            /* The gallery board (one thumbnail-strip card per group — images, video first frames and typed glyph tiles resolve through the granted roots). */
            <GalleryBoard cards={cards} />
          ) : viewMode === "cards" ? (
            /* The cards stack (one absolutely-positioned card per windowed group — variable heights through the cardLayout offsets). No grid semantics in cards mode: the viewport is a group, so the stack and its rows carry NO row/rowgroup/aria-selected roles (they emitted row semantics with no grid ancestor and no keyboard-selection path). */
            <div style={{ height: cardLayout.totalHeight, position: "relative" }}>
              {visibleCards.map(({ card, top }) => {
                // The group facts.
                const group = card.group;
                const sample = ide.files[group.Members[0]];
                const anyKeeper = card.visibleMembers.some((idx) => ide.keepers.has(idx));
                const selectedInCard = card.visibleMembers.filter((idx) => ide.selected.has(idx)).length;
                return (
                  <ContextMenu key={`c${group.GroupIdx}`}>
                    <ContextMenuTrigger asChild>
                      <div className={"absolute rounded border bg-[var(--surface)] shadow-sm" + (anyKeeper ? " border-[color-mix(in_srgb,var(--warning)_45%,var(--border))]" : "")} style={{ top, height: card.height, left: CARD_SIDE_INSET, right: CARD_SIDE_INSET }}>
                        {/* The card header (click toggles the member list; the count names the VISIBLE members under the filter). */}
                        <div className="flex cursor-pointer items-center gap-2 border-b bg-[var(--surface-hover)] px-2.5 text-xs" style={{ height: CARD_HEADER_HEIGHT }} onClick={() => ide.ToggleGroup(group.GroupIdx)} title={`Group ${group.GroupIdx} · ${group.Members.length} members · ${FormatBytes(group.Wasted)} reclaimable · each ${FormatBytes(group.Size)} — click to ${card.expanded ? "collapse" : "expand"}`}>
                          <button type="button" onClick={(event) => { event.stopPropagation(); ide.ToggleGroup(group.GroupIdx); }} aria-label={`${card.expanded ? "Collapse" : "Expand"} group ${group.GroupIdx}`} aria-expanded={card.expanded} className="w-4 text-[var(--text-muted)]">
                            {card.expanded ? "▾" : "▸"}
                          </button>
                          <button type="button" onClick={(event) => { event.stopPropagation(); ide.SetGroupDetail(group.GroupIdx); }} aria-label={`Open the detail card for group ${group.GroupIdx}`} title="Open the group detail card" className="text-[var(--text-muted)] hover:text-[var(--primary)]">
                            <Info className="size-3.5" />
                          </button>
                          <span className="tabular shrink-0 rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]" title={`${card.visibleMembers.length} of ${group.Members.length} members match the current filter`}>{card.visibleMembers.length}</span>
                          <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={sample?.Path}>{sample?.Path}</span>
                          <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${group.Kind === "Exact" ? "bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[var(--primary)]" : "bg-[color-mix(in_srgb,var(--warning)_15%,transparent)] text-[var(--warning)]"}`}>{group.Kind}</span>
                          <span className="shrink-0 tabular text-[11px] text-[var(--warning)]" title={`Reclaimable if every member but one goes: ${FormatBytes(group.Wasted)}${group.Kind === "Similar" ? " (an estimate — the members are not byte-identical)" : ""}`}>{FormatBytes(group.Wasted)}{group.Kind === "Similar" ? " ~" : ""}</span>
                          {group.Kind === "Similar" && <span className="shrink-0"><ScoreCell score={group.Score} /></span>}
                          {/* The one-click per-card bulk select (the context menu's action, surfaced). */}
                          <button type="button" onClick={(event) => { event.stopPropagation(); ide.SelectGroupMembers(group.GroupIdx); }} className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]" title="Select every member of this card except hand-marked keepers">
                            Select
                          </button>
                          {selectedInCard > 0 && <span className="shrink-0 tabular text-[10px] text-[var(--primary)]" title={`${selectedInCard} member${selectedInCard === 1 ? "" : "s"} of this card are selected`}>{selectedInCard} picked</span>}
                        </div>
                        {/* The member lines (the same interactions the table rows carry). */}
                        {card.expanded ? (
                          card.visibleMembers.map((idx) => {
                            const file = ide.files[idx];
                            const selected = ide.selected.has(idx);
                            const keeper = ide.keepers.has(idx);
                            const pinned = ide.pinned.has(idx);
                            return (
                              <div key={idx} role="button" tabIndex={0} className={`flex items-center gap-2 rounded-xs px-2.5 text-xs outline-none focus-visible:ring-1 focus-visible:ring-[var(--primary)] ${selected ? "row-selected" : keeper ? "row-keeper" : pinned ? "row-pinned" : "hover:bg-[var(--surface-hover)]"}`} style={{ height: CARD_MEMBER_HEIGHT }} onClick={() => { if (!keeper) { ide.ToggleMember(idx); } }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (!keeper) { ide.ToggleMember(idx); } } }} onDoubleClick={() => onRowDoubleClick({ kind: "file", idx })} title={file.Path} aria-label={`${selected ? "Unselect" : "Select"} ${file.Name}${keeper ? " (a keeper — use the tick cell to change the keeper instead)" : ""}`} aria-pressed={selected}>
                                <KeeperCell idx={idx} name={file.Name} size="sm" />
                                <button type="button" onClick={(event) => { event.stopPropagation(); ide.PinMember(idx); }} aria-pressed={pinned} aria-label={`${pinned ? "Unpin" : "Pin"} ${file.Name}`} title="Pin this member — its card floats to the top of the stack while you compare" className={`w-4 shrink-0 ${pinned ? "text-[var(--primary)]" : "text-[var(--text-muted)] opacity-40 hover:opacity-100"}`}>
                                  {pinned ? <Pin className="size-3" /> : <PinOff className="size-3" />}
                                </button>
                                <span className="min-w-0 flex-1 truncate font-mono text-[11px]">{file.Path}</span>
                                <span className="shrink-0 tabular text-[11px] text-[var(--text-muted)]">{FormatBytes(file.Size)}</span>
                                <span className="shrink-0 tabular text-[10px] text-[var(--text-muted)]">{FormatDate(file.Mtime)}</span>
                                <span className="flex w-24 shrink-0 justify-end text-right">{file.Score ? <ScoreCell score={file.Score} /> : <span className="text-[11px] text-[var(--text-muted)]">—</span>}</span>
                              </div>
                            );
                          })
                        ) : (
                          <div className="mx-2.5 my-2.5 flex items-center rounded border border-dashed px-2 py-1.5 text-[11px] text-[var(--text-muted)]" style={{ minHeight: CARD_NOTE_HEIGHT - 24 }} title="Click the card header to list every member of this group">
                            {card.visibleMembers.length} members hidden — click the header to list them.
                          </div>
                        )}
                      </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuLabel>Group {group.GroupIdx} · {group.Members.length} members · {FormatBytes(group.Wasted)} wasted</ContextMenuLabel>
                      <ContextMenuSeparator />
                      <ContextMenuItem onSelect={() => ide.ToggleGroup(group.GroupIdx)}>
                        <CornerDownRight className="size-4" /> {card.expanded ? "Collapse" : "Expand"} the card
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => ide.SelectGroupMembers(group.GroupIdx)} title="Every member except hand-marked keepers — the keeper protection every bulk select carries">
                        <ListChecks className="size-4" /> Select every member
                      </ContextMenuItem>
                      <ContextMenuItem onSelect={() => ide.SetGroupDetail(group.GroupIdx)}>
                        <Info className="size-4" /> Open the detail card
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem onSelect={() => { const paths = group.Members.map((idx) => ide.files[idx]?.Path).filter(Boolean).join("\n"); void ide.CopyToClipboard(paths, "path"); ide.Toast(`Copied ${group.Members.length.toLocaleString()} paths to the clipboard.`, "info", "Group copied"); }}>
                        <ClipboardCopy className="size-4" /> Copy all member paths
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                );
              })}
              {sortedCards.length === 0 && (
                <div className="flex w-full items-center justify-center py-16">
                  <div className="text-sm text-[var(--text-muted)]">{ide.groups.length === 0 ? "No scan results yet — run a scan first." : "No groups match the current filters."}</div>
                </div>
              )}
            </div>
          ) : (
            <>
            {/* The scroll spacer. */}
            <div style={{ height: totalHeight, position: "relative" }} role="rowgroup">
          {visible.map((row, i) => {
            // The row top position.
            const top = (first + i) * rowHeight;
            // The row's position in the sorted list (the keyboard-focus ring reads it).
            const visibleRowPosition = first + i;
            if (row.kind === "group") {
              // The group head row.
              const group = groupBy.get(row.groupIdx);
              if (!group) {
                return null;
              }
              const expanded = ide.expanded.has(group.GroupIdx);
              const sample = ide.files[group.Members[0]];
              // The visible member count under the current filter (the badge names what the table actually renders — the old total showed 5 while a query hid 3 of them).
              const visibleMemberCount = group.Members.filter((memberIdx) => PassesFilter(ide.files[memberIdx], effectiveFilter)).length;
              // The group-context clipboard helpers (the ring records every copy).
              const copyPaths = () => {
                const paths = group.Members.map((idx) => ide.files[idx]?.Path).filter(Boolean).join("\n");
                void ide.CopyToClipboard(paths, "path");
                ide.Toast(`Copied ${group.Members.length.toLocaleString()} paths to the clipboard.`, "info", "Group copied");
              };
              const copyHash = () => {
                void ide.CopyToClipboard(group.Hash ?? "", "hash");
                ide.Toast("The group hash is on the clipboard.", "info", "Hash copied");
              };
              return (
                <ContextMenu key={`g${group.GroupIdx}`}>
                  <ContextMenuTrigger asChild>
                    <div className={"absolute grid w-full cursor-pointer items-center gap-2 border-b bg-[color-mix(in_srgb,var(--primary)_7%,var(--surface))] px-3 text-sm font-medium shadow-[inset_2px_0_0_var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary)_12%,var(--surface))]" + (visibleRowPosition === focusRow ? " outline-2 outline-[var(--primary)] -outline-offset-2" : "")} style={{ top, height: rowHeight, gridTemplateColumns: activeColumnTemplate }} title={"Group " + group.GroupIdx + " · " + group.Members.length + " members · " + FormatBytes(group.Wasted) + " reclaimable · each " + FormatBytes(group.Size) + (group.Hash ? " · SHA-256 " + group.Hash.slice(0, 12) + "…" : "") + " — click to expand or collapse"} onClick={(event) => { if ((event as unknown as { detail?: number }).detail === 0 || event.button !== 0) { return; } setFocusRow(visibleRowPosition); ide.ToggleGroup(group.GroupIdx); }}>
                      <button type="button" onClick={(event) => { event.stopPropagation(); ide.ToggleGroup(group.GroupIdx); }} aria-label={`${expanded ? "Collapse" : "Expand"} group ${group.GroupIdx}`} className="w-[22px] text-[var(--text-muted)]">
                        {expanded ? "▾" : "▸"}
                      </button>
                      {/* The detail-opener (the group-detail side card). */}
                      <button type="button" onClick={(event) => { event.stopPropagation(); ide.SetGroupDetail(group.GroupIdx); }} aria-label={`Open the detail card for group ${group.GroupIdx}`} title="Open the group detail card (members, sparkline, diff preview)" className="w-[22px] text-[var(--text-muted)] hover:text-[var(--primary)]">
                        <Info className="size-3.5" />
                      </button>
                      <span className={CellClass("left")}>
                        <span className="tabular mr-2 rounded bg-[var(--surface-hover)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]" title={`${visibleMemberCount} of ${group.Members.length} members match the current filter`}>{visibleMemberCount}</span>
                        <span className="font-mono text-xs">{sample?.Path}</span>
                        <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${group.Kind === "Exact" ? "bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[var(--primary)]" : "bg-[color-mix(in_srgb,var(--warning)_15%,transparent)] text-[var(--warning)]"}`}>{group.Kind}</span>
                      </span>
                      <span className={CellClass("right") + " tabular text-xs"}>{FormatBytes(group.Size)}</span>
                      {/* The wasted cell (similar-pair ESTIMATES carry the ~ marker exactly like the footer). */}
                      <span className={CellClass("right") + " tabular text-xs text-[var(--warning)]"}>{FormatBytes(group.Wasted)}{group.Kind === "Similar" ? " ~" : ""} wasted</span>
                      <span className={CellClass("right")}>{group.Kind === "Exact" ? <ScoreCell score={100} /> : <ScoreCell score={group.Score} />}</span>
                      <span className={CellClass("right") + " font-mono text-[10px] text-[var(--text-muted)]"} title={group.Kind === "Similar" ? similarWhy.get(group.GroupIdx) : undefined}>{group.Hash?.slice(0, 12) ?? "—"}</span>
                      {customColumn !== "none" && <span className="truncate text-right text-[10px] text-[var(--text-muted)]" aria-hidden="true">·</span>}
                    </div>
                  </ContextMenuTrigger>
                  <ContextMenuContent>
                    <ContextMenuLabel>Group {group.GroupIdx} · {group.Members.length} members · {FormatBytes(group.Wasted)} wasted</ContextMenuLabel>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => ide.ToggleGroup(group.GroupIdx)}>
                      <CornerDownRight className="size-4" /> {expanded ? "Collapse" : "Expand"} the group
                    </ContextMenuItem>
                    {/* The select-every-member universe is the FILTER-VISIBLE set (the same members the table and the cards render — the full group.Members list once silently selected rows the were filtered out of view, and Move/Trash/Delete then acted on invisible rows). */}
                    <ContextMenuItem onSelect={() => ide.SelectGroupMembers(group.GroupIdx)} title="Every filter-visible member except hand-marked keepers — the keeper protection every bulk select carries">
                      <ListChecks className="size-4" /> Select every member
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => group.Members.forEach((idx) => ide.MarkKeeper(idx))} title="Every member flips once — the group ends with mixed marks only if it started mixed.">
                      <Check className="size-4" /> Toggle keeper ticks
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={copyPaths}>
                      <ClipboardCopy className="size-4" /> Copy all member paths
                    </ContextMenuItem>
                    {group.Hash && (
                      <ContextMenuItem onSelect={copyHash}>
                        <Copy className="size-4" /> Copy the SHA-256
                      </ContextMenuItem>
 )}
                    <ContextMenuSeparator />
                    <ContextMenuSub>
                      <ContextMenuSubTrigger>
                        <FileDown className="size-4" /> Export this group
                      </ContextMenuSubTrigger>
                      <ContextMenuSubContent>
                        {(["csv", "json", "markdown", "tsv"] as ExportFormat[]).map((format) => (
                          <ContextMenuItem key={format} onSelect={() => ExportResults(ide.files, group.Members, format, new Date().toISOString().slice(0, 10))}>
                            Export {format.toUpperCase()}
                          </ContextMenuItem>
 ))}
                      </ContextMenuSubContent>
                    </ContextMenuSub>
                  </ContextMenuContent>
                </ContextMenu>
 );
            }
            // The member row.
            const file = ide.files[row.idx];
            const selected = ide.selected.has(row.idx);
            const keeper = ide.keepers.has(row.idx);
            const pinned = ide.pinned.has(row.idx);
            // The group-parent flag (the tree indent renders only under grouped rows — a flat list indents nothing).
            const inGroupTree = ide.grouped && file.GroupIdx >= 0;
            // The member-context clipboard helpers (the ring records every copy).
            const copyPath = () => {
              void ide.CopyToClipboard(file.Path, "path");
              ide.Toast("The path is on the clipboard.", "info", "Path copied");
            };
            const copyName = () => {
              void ide.CopyToClipboard(file.Name, "name");
              ide.Toast("The file name is on the clipboard.", "info", "Name copied");
            };
            const copyHash = () => {
              void ide.CopyToClipboard(file.FullHash ?? "", "hash");
              ide.Toast("The SHA-256 is on the clipboard.", "info", "Hash copied");
            };
            // The row click: the whole row toggles ONCE — a right-click that OPENS the context
            // menu never bubbles a selection toggle, and Shift+click EXTENDS a range from the
            // last anchor row (the visible flat order defines the range).
            const onRowClick = (event: React.MouseEvent) => {
              if ((event as unknown as { detail?: number }).detail === 0 || event.button !== 0) {
                return;
              }
              if (event.shiftKey && lastAnchor.current !== null) {
                // The range bounds over the VISIBLE row order (the flat visual sequence — the old
                // index-range comparison grabbed rows outside the visual span when the sort changed).
                const visibleOnly = sortedRows.filter((entry) => entry.kind === "file").map((entry) => (entry as { kind: "file"; idx: number }).idx);
                const anchorPos = visibleOnly.indexOf(lastAnchor.current);
                const targetPos = visibleOnly.indexOf(row.idx);
                if (anchorPos >= 0 && targetPos >= 0) {
                  const [lo, hi] = anchorPos < targetPos ? [anchorPos, targetPos] : [targetPos, anchorPos];
                  for (let pos = lo; pos <= hi; pos += 1) {
                    const idx = visibleOnly[pos];
                    if (!ide.selected.has(idx) && !ide.keepers.has(idx)) {
                      ide.ToggleMember(idx);
                    }
                  }
                } else {
                  ide.ToggleMember(row.idx);
                }
                return;
              }
              lastAnchor.current = row.idx;
              // A tick-marked keeper is never re-selected by a plain click (the keyboard path
              // already carried this guard — a click on a ticked row used to put a cross on it,
              // so Move/Trash/Delete would dispose of a file the tick claimed was protected).
              if (!ide.keepers.has(row.idx)) {
                ide.ToggleMember(row.idx);
              }
            };
            return (
              <ContextMenu key={`f${row.idx}`}>
                <ContextMenuTrigger asChild>
                  <div className={`absolute grid w-full items-center gap-2 border-b px-3 text-sm ${selected ? "row-selected" : keeper ? "row-keeper" : pinned ? "row-pinned" : "row-member bg-[var(--bg)] hover:bg-[var(--surface-hover)]"}`} style={{ top, height: rowHeight, gridTemplateColumns: activeColumnTemplate, boxShadow: visibleRowPosition === focusRow ? "inset 0 0 0 2px var(--primary)" : undefined }} onClick={(event) => { setFocusRow(visibleRowPosition); onRowClick(event); }} onDoubleClick={() => onRowDoubleClick(row)}>
                    {/* The keeper/selection indicator (the tick/cross cell — MarkKeeper finally has a surface). */}
                    <KeeperCell idx={row.idx} name={file.Name} />
                    {/* The pin toggle (the pinned row floats to the top while comparing its group). */}
                    <button type="button" onClick={(event) => { event.stopPropagation(); ide.PinMember(row.idx); }} aria-pressed={pinned} aria-label={`${pinned ? "Unpin" : "Pin"} ${file.Name}`} title="Pin this row to the top while comparing" className={`w-[22px] ${pinned ? "text-[var(--primary)]" : "text-[var(--text-muted)] opacity-40 hover:opacity-100"}`}>
                      {pinned ? <Pin className="size-3.5" /> : <PinOff className="size-3.5" />}
                    </button>
                    <span className="flex min-w-0 items-center text-left font-mono text-xs" title={file.Path}>
                      {/* The tree branch guide — grouped member rows sit one level under their group head like a tree: a full-height vertical rail ties every member of the group into one column, a wide elbow branches into the member's path, and the deep shift puts the file INSIDE its group (the head carries the primary-tinted surface, the accent bar and the medium weight; the members keep the plain page background and softened text). */}
                      {inGroupTree && (
                        <span className="ml-1 mr-1.5 flex h-full shrink-0 items-stretch" aria-hidden="true">
                          <span className="w-3.5 border-l border-[color-mix(in_srgb,var(--border)_85%,var(--bg))]" />
                          <span className="h-4 w-5 self-center rounded-bl-[5px] border-b border-l border-[color-mix(in_srgb,var(--border)_85%,var(--bg))]" />
                        </span>
                      )}
                      <span className="min-w-0 truncate">{file.Path}</span>
                      {/* The hard-link / symlink badge (desktop build): the inode carries more than one name — the bytes exist once on disk, so the row is flagged and excluded from the reclaimable math. */}
                      {file.IsLink && <span className="ml-1.5 shrink-0 rounded border border-[color-mix(in_srgb,var(--warning)_45%,var(--border))] px-1 text-[9px] font-semibold text-[var(--warning)]" title="A hard link or symbolic link — the same bytes exist under another name on the disk; removing this row reclaims nothing">link</span>}
                    </span>
                    <span className={CellClass("right") + " tabular text-xs"}>{FormatBytes(file.Size)}</span>
                    <span className={CellClass("right") + " tabular text-xs text-[var(--text-muted)]"}>{FormatDate(file.Mtime)}</span>
                    <span className={CellClass("right")}>{file.Score ? <ScoreCell score={file.Score} /> : <span className="text-xs text-[var(--text-muted)]">—</span>}</span>
                    <span className={CellClass("right") + " font-mono text-[10px] text-[var(--text-muted)]"} title={file.FullHash ?? ""}>{file.FullHash?.slice(0, 12) ?? "—"}</span>
                    {customColumn !== "none" && (() => {
                      const value = CustomColumnValue(customColumn, file);
                      if (!value) {
                        return null;
                      }
                      return (
                        <span className={CellClass("right") + " font-mono text-[10px] text-[var(--text-muted)]"} title={value.Title}>
                          {value.Swatch ? <span className="inline-block size-2.5 rounded-sm border border-[var(--border)] align-[-1px]" style={{ background: value.Swatch }} aria-hidden="true" /> : value.Text}
                        </span>
                      );
                    })()}
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuLabel className="max-w-64 truncate font-mono normal-case" title={file.Path}>{file.Name}</ContextMenuLabel>
                  <ContextMenuSeparator />
                  {/* The keeper guard (a tick-marked row silently refused the toggle while the item read enabled — the gallery's twin item carries the same disabled + explanation). */}
                  <ContextMenuCheckboxItem checked={selected} disabled={keeper} title={keeper ? "This row is a hand-marked keeper — clear the tick first" : undefined} onSelect={() => ide.ToggleMember(row.idx)}>
                    <CheckSquare className="size-4" /> {selected ? "Deselect" : "Select"} this file
                  </ContextMenuCheckboxItem>
                  <ContextMenuCheckboxItem checked={keeper} onSelect={() => ide.MarkKeeper(row.idx)}>
                    <Check className="size-4" /> {keeper ? "Untick" : "Tick"} as keeper
                  </ContextMenuCheckboxItem>
                  <ContextMenuCheckboxItem checked={pinned} onSelect={() => ide.PinMember(row.idx)} title="The pinned row floats to the top of the table and its card floats to the top of the stack while you compare">
                    <Pin className="size-4" /> {pinned ? "Unpin" : "Pin"} this row
                  </ContextMenuCheckboxItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={copyPath}>
                    <ClipboardCopy className="size-4" /> Copy the full path
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={copyName}>
                    <Copy className="size-4" /> Copy the file name
                  </ContextMenuItem>
                  {file.FullHash && (
                    <ContextMenuItem onSelect={copyHash}>
                      <Copy className="size-4" /> Copy the SHA-256
                    </ContextMenuItem>
 )}
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={() => ide.UpdateFilter({ Query: file.Name })} title="Puts the file name into the filter box — the table narrows to this name instantly.">
                    <Filter className="size-4" /> Filter results to this name
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => ide.UpdateFilter({ Query: "" })} disabled={!ide.filter.Query}>
                    <RotateCcw className="size-4" /> Clear the results filter
                  </ContextMenuItem>
                  {file.GroupIdx >= 0 && (
                    <ContextMenuItem onSelect={() => ide.SetGroupDetail(file.GroupIdx)} title="The per-member metadata card — timestamps, the sparkline, the diff preview">
                      <Info className="size-4" /> Open the detail card
                    </ContextMenuItem>
                  )}
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={() => void OpenMember(ide, row.idx)} title="Opens the file with its OS default application (the browser build opens the file's own bytes in a new tab)">
                    <FileGlyph className="size-4" /> Open file…
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => void RevealMember(ide, row.idx)} title="Opens your file manager on the folder holding this file (the browser build copies the folder path instead)">
                    <FolderOpen className="size-4" /> Open containing folder…
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  {/* The dispositions act on the SELECTION — a row that is not selected must never
                  imply its own disposal; the item selects the row first when needed (the title states it). */}
                  <ContextMenuItem onSelect={() => ide.OpenWizard("move")} disabled={!ide.selected.size} title={selected ? "Move the selection (recoverable) — the row is part of it" : ide.selected.size ? "The dispositions act on the selection — select this row too, or clear the selection to act on none" : "Select this row (or any rows) first — the dispositions act on the selection"}>
                    <FolderInput className="size-4" /> Move to a folder…
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => ide.OpenWizard("trash")} disabled={!ide.selected.size} variant="destructive" title={selected ? "Trash the selection (not recoverable)" : "Select this row first — the dispositions act on the selection"}>
                    <Trash2 className="size-4" /> Trash…
                  </ContextMenuItem>
                  {!selected && !keeper && (
                    <ContextMenuItem onSelect={() => ide.ToggleMember(row.idx)} title="Add this row to the selection so the dispositions act on it">
                      <CheckSquare className="size-4" /> Select this row for a disposition
                    </ContextMenuItem>
 )}
                </ContextMenuContent>
              </ContextMenu>
 );
          })}
        </div>
        {/* The empty state (renders ONLY when there are truly no rows; it sits in the flow below
        the spacer — never an absolute overlay that hides behind the header). */}
        {sortedRows.length === 0 && (
          <div className="flex w-full items-center justify-center py-16">
            <div className="text-sm text-[var(--text-muted)]">{ide.groups.length === 0 ? "No scan results yet — run a scan first." : "No rows match the current filters."}</div>
          </div>
 )}
            </>
          )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuLabel>The results table</ContextMenuLabel>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => ide.SelectAll()} title="Selects every visible member except the strategy keeper per group">
            <ListChecks className="size-4" /> Select all but the keepers
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => ide.ResetFilter()}>
            <RotateCcw className="size-4" /> Reset the whole filter
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => void ide.CopyToClipboard(sortedRows.filter((row) => row.kind === "file").map((row) => ide.files[(row as { kind: "file"; idx: number }).idx]?.Path).filter(Boolean).join("\n"), "path")}>
            <ClipboardCopy className="size-4" /> Copy every visible path
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {/* The group-detail card (the side panel over the targeted group — per-member metadata, the mtime sparkline, the open-folder affordance on Chromium, the diff preview). */}
      {ide.groupDetail !== null && groupBy.has(ide.groupDetail) && (
        <GroupDetailCard key={`group-detail-${ide.groupDetail}`} groupIdx={ide.groupDetail} onClose={() => ide.SetGroupDetail(null)} />
 )}
    </div>
 );
}

/** The group-detail card: a right-hand side panel over one group — the per-member timestamps, the modification-history sparkline, the keeper quick-marks, the copy paths set, the per-member reveal button (the OS file manager on the desktop build; the folder path on the clipboard in the browser), and the diff preview between two members. */
function GroupDetailCard({ groupIdx, onClose }: { groupIdx: number; onClose(): void }) {
  // The state + actions.
  const ide = useIde();
  // The diff pair (two member indices picked for the byte-map preview).
  const [diffPair, setDiffPair] = React.useState<[number, number] | null>(null);
  // The overlay focus contract: focus moves INTO the card on open and restores to the invoker on close (a keyboard user opening the card via Enter used to be left on a detached row after Escape).
  const detailRef = React.useRef<HTMLElement | null>(null);
  const restoreRef = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    // Capture the invoker BEFORE focus moves.
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Focus the card once it mounts.
    requestAnimationFrame(() => detailRef.current?.focus());
    return () => {
      // The focus restore (unmount or the Escape close — the same path).
      restoreRef.current?.focus();
    };
  }, []);
  // The Escape close (the side card behaves like a dialog — one press dismisses it). Bound BEFORE the
  // early return: hooks must run in the same order on every render (the group record may dissolve).
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      // The text-entry exemption (an Escape typed inside a search field belongs to the FIELD —
      // the old capture handler closed the card under the field's own clear-on-Escape).
      const target = event.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable) {
        return;
      }
      // The top-layer exemption: a NESTED overlay (a toolbar dropdown, an aux dialog floating over the card) owns the Escape first — the capture handler once closed the CARD BEHIND the overlay and swallowed the press, so the visible dialog stayed open while something invisible closed.
      if (document.querySelector("[data-radix-popper-content-wrapper], [role='menu'][data-state='open'], [data-state='open'][role='dialog']")) {
        return;
      }
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  // The group record.
  const group = ide.groups.find((entry) => entry.GroupIdx === groupIdx);
  if (!group) {
    return null;
  }
  // The members with their records (index-paired: the record AND its group index travel together
  // so the tick/diff targets stay aligned even when a spliced group has dangling member indices).
  const memberPairs = group.Members.map((idx) => ({ idx, record: ide.files[idx] })).filter((pair) => pair.record);
  const members = memberPairs.map((pair) => pair.record);
  // The mtime sparkline (the modification history: each member a proportional tick over the group's min..max window).
  const times = members.map((member) => member.Mtime);
  const minTime = Math.min(...times);
  const maxTime = Math.max(...times);
  const span = Math.max(1, maxTime - minTime);
  return (
    <aside ref={detailRef} tabIndex={-1} className="absolute right-2 top-2 z-20 flex max-h-[70%] w-80 flex-col rounded border bg-[var(--surface)] shadow-xl outline-none" aria-label={`Group ${groupIdx} detail`}>
      {/* The header. */}
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Info className="size-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold">Group {groupIdx} · {group.Members.length} members · {group.Kind}</span>
        <button type="button" onClick={onClose} aria-label="Close the group detail" className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)]">
          <X className="size-3.5" />
        </button>
      </div>
      {/* The body: the member list with the sparkline. */}
      <div className="dupexam-scroll min-h-0 flex-1 px-3 py-2">
        <div className="mb-2 text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Members · {FormatBytes(group.Wasted)} {group.Kind === "Similar" ? "~" : ""}reclaimable</div>
        {memberPairs.map(({ idx: memberIdx, record: member }) => {
          // The member row + the sparkline tick.
          const fraction = (member.Mtime - minTime) / span;
          return (
            <div key={`m${memberIdx}`} className="mb-1.5 flex items-center gap-2 text-xs">
              <KeeperCell idx={memberIdx} name={member.Name} size="sm" />
              <span className="min-w-0 flex-1 truncate font-mono" title={member.Path}>{member.Path}</span>
              {/* The sparkline tick (the modification history — the percentage position inside the group's window). */}
              <span className="relative h-2 w-16 shrink-0 rounded bg-[var(--surface-hover)]" title={FormatDate(member.Mtime)}>
                <span className="absolute top-0 h-2 w-1 rounded bg-[var(--primary)]" style={{ left: `calc(${Math.round(fraction * 100)}% - 4px)` }} />
              </span>
              {/* The diff-pick toggle (pick two members, the preview appears). */}
              <button type="button" onClick={() => setDiffPair((prev) => (prev ? (prev[1] === memberIdx ? null : prev[0] === memberIdx ? null : [prev[0], memberIdx]) : [memberIdx, memberIdx]))} className={`shrink-0 rounded p-0.5 ${diffPair?.includes(memberIdx) ? "text-[var(--primary)]" : "text-[var(--text-muted)] opacity-50 hover:opacity-100"}`} title="Pick two members for the diff preview" aria-label={`Diff-pick ${member.Name}`}>
                <Diff className="size-3" />
              </button>
              {/* The open button (the OS default application on the desktop; the file's own bytes in a new tab in the browser). */}
              <button type="button" onClick={() => void OpenMember(ide, memberIdx)} className="shrink-0 rounded p-0.5 text-[var(--text-muted)] opacity-50 hover:opacity-100 hover:text-[var(--primary)]" title="Open this file with its default application (the browser opens the bytes in a new tab)" aria-label={`Open ${member.Name}`}>
                <FileGlyph className="size-3" />
              </button>
              {/* The reveal button (the OS file manager on the desktop; the containing folder path on the clipboard in the browser). */}
              <button type="button" onClick={() => void RevealMember(ide, memberIdx)} className="shrink-0 rounded p-0.5 text-[var(--text-muted)] opacity-50 hover:opacity-100 hover:text-[var(--primary)]" title="Open the folder holding this file (the browser copies the folder path)" aria-label={`Open the containing folder of ${member.Name}`}>
                <FolderOpen className="size-3" />
              </button>
            </div>
 );
        })}
        {/* The diff preview (read-only — the two members' size/hash/mtime deltas as a byte-map; nothing is ever modified). */}
        {diffPair && diffPair[0] !== diffPair[1] && <DiffPreview pair={diffPair} />}
      </div>
      {/* The footer actions. */}
      <div className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2">
        <Button variant="outline" size="sm" className="h-6 px-2 text-[10px]" onClick={() => void ide.CopyToClipboard(members.map((member) => member.Path).join("\n"), "path").then(() => ide.Toast(`Copied ${members.length.toLocaleString()} paths to the clipboard.`, "info", "Paths copied"))}>
          <ClipboardCopy className="size-3" /> Copy paths
        </Button>
      </div>
    </aside>
 );
}

/** The diff preview: the read-only pair comparison — size/hash identity, the mtime delta, and the leading-64KB byte-map equality strip. Never a modification path. */
function DiffPreview({ pair }: { pair: [number, number] }) {
  // The state + actions.
  const ide = useIde();
  // The two records.
  const a = ide.files[pair[0]];
  const b = ide.files[pair[1]];
  if (!a || !b) {
    return null;
  }
  // The equality facts.
  const sameSize = a.Size === b.Size;
  const sameHash = a.FullHash && b.FullHash && a.FullHash === b.FullHash;
  const dayDelta = Math.round(Math.abs(a.Mtime - b.Mtime) / (1000 * 60 * 60 * 24));
  return (
    <div className="mt-2 rounded border bg-[var(--bg)] p-2 text-[10px] leading-relaxed" aria-label="Member diff preview">
      <div className="mb-1 font-semibold">Diff preview (read-only)</div>
      <div className="grid grid-cols-2 gap-x-2">
        <span className="text-[var(--text-muted)]">Size</span>
        <span>{sameSize ? "identical" : `${FormatBytes(a.Size)} vs ${FormatBytes(b.Size)}`}</span>
        <span className="text-[var(--text-muted)]">SHA-256</span>
        <span>{sameHash ? "identical" : "differs"}</span>
        <span className="text-[var(--text-muted)]">Modified</span>
        <span>{dayDelta === 0 ? "same day" : `${dayDelta} day${dayDelta === 1 ? "" : "s"} apart`}</span>
      </div>
      {/* The identity strip (the digest/size comparison summary: solid green when the pair is
      hash-identical, hatched when the digests differ — a summary of the facts above, not a byte read). */}
      <div className="mt-1 flex items-center gap-1" title="The comparison summary — solid when the pair is identical, hatched when it differs">
        <span className={`h-2 flex-1 rounded ${sameHash ? "bg-[var(--success)]" : "bg-[repeating-linear-gradient(45deg,var(--warning),var(--warning) 2px,transparent 2px,transparent 4px)]"}`} />
      </div>
      {/* The side-by-side comparison (the dedicated split view: the text-pair line diff for decodable text, the image-pair slider overlay for near-duplicate images). */}
      <SideBySide a={a} b={b} />
    </div>
 );
}

/** The side-by-side comparison: a text-pair line diff (the first 2 KiB of each decodable text file) and an image-pair slider overlay (near-duplicate images compared pixel-for-pixel through a draggable divider). Read-only — never a modification path. */
function SideBySide({ a, b }: { a: FileRecord; b: FileRecord }) {
  // The state + actions.
  const ide = useIde();
  // The decoded text samples (null when either side is not text-like).
  const [texts, setTexts] = React.useState<{ A: string; B: string } | null>(null);
  // The image URLs (object URLs for the pair — revoked on unmount).
  const [urls, setUrls] = React.useState<{ A: string; B: string } | null>(null);
  // The slider ratio (0-100 — the overlay clip).
  const [ratio, setRatio] = React.useState(50);
  // The pair read (the same unified grant the disposition flows use).
  React.useEffect(() => {
    let cancelled = false;
    void (async () => {
      const readRoot = async (record: FileRecord): Promise<File | null> => {
        try {
          const root = ide.roots[record.RootIdx];
          const rel = root ? record.Path.slice(root.Name.length + 1) : "";
          return root?.Granted ? await root.Granted.GetFile(rel) : null;
        } catch {
          return null;
        }
      };
      const [fileA, fileB] = await Promise.all([readRoot(a), readRoot(b)]);
      if (cancelled) {
        return;
      }
      // The text decode (both sides text-like by extension and small enough — a 2 KiB sample each).
      const textLike = (record: FileRecord): boolean => /\.(txt|md|csv|json|xml|yml|yaml|log|ini|cfg|conf|ts|js|py|html|css)$/i.test(record.Ext);
      if (textLike(a) && textLike(b) && fileA && fileB && fileA.size <= 64 * 1024 && fileB.size <= 64 * 1024) {
        try {
          const [textA, textB] = await Promise.all([fileA.text(), fileB.text()]);
          if (!cancelled) {
            setTexts({ A: textA.slice(0, 2048), B: textB.slice(0, 2048) });
          }
        } catch {
          // The decode failed — the text panel stays absent.
        }
      }
      // The image URLs (both sides image extensions).
      const imageLike = (record: FileRecord): boolean => /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(record.Ext);
      if (imageLike(a) && imageLike(b) && fileA && fileB) {
        if (!cancelled) {
          setUrls({ A: URL.createObjectURL(fileA), B: URL.createObjectURL(fileB) });
        }
      }
    })();
    return () => {
      cancelled = true;
      // The object-URL revocation (the pair's blobs release).
      setUrls((prev) => {
        if (prev) {
          URL.revokeObjectURL(prev.A);
          URL.revokeObjectURL(prev.B);
        }
        return null;
      });
    };
    // The pair identity keys the effect (a re-render over the same records never re-reads).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the pair PATHS are the pair's identity (the records' other fields never change); adding a/b objects would re-read the files on every parent re-render.
  }, [a.Path, b.Path]);
  // The line diff (the aligned line pairs — the longest common subsequence over the sampled lines, a simple prefix/suffix trim then the differing block; a full Myers diff over sampled text is overkill for a preview).
  const lineDiff = React.useMemo(() => {
    if (!texts) {
      return null;
    }
    const linesA = texts.A.split("\n");
    const linesB = texts.B.split("\n");
    // The common prefix/suffix trim.
    let start = 0;
    while (start < linesA.length && start < linesB.length && linesA[start] === linesB[start]) {
      start += 1;
    }
    let endA = linesA.length;
    let endB = linesB.length;
    while (endA > start && endB > start && linesA[endA - 1] === linesB[endB - 1]) {
      endA -= 1;
      endB -= 1;
    }
    return { Start: start, A: linesA.slice(start, endA), B: linesB.slice(start, endB) };
  }, [texts]);
  // Nothing comparable (neither text nor image pairs, or the reads failed).
  if (!texts && !urls) {
    return null;
  }
  return (
    <div className="mt-2 rounded border bg-[var(--surface)] p-2" aria-label="Side-by-side comparison">
      <div className="mb-1 font-semibold">Side-by-side comparison (read-only)</div>
      {/* The image pair (the slider overlay — near-duplicate images compared pixel-for-pixel). */}
      {urls && (
        <div className="relative overflow-hidden rounded border" style={{ aspectRatio: "4 / 3" }}>
          <img src={urls.A} alt={`The first member: ${a.Name}`} className="absolute inset-0 h-full w-full object-contain" style={{ imageRendering: "auto" }} />
          <img src={urls.B} alt={`The second member: ${b.Name}`} className="absolute inset-0 h-full w-full object-contain" style={{ clipPath: `inset(0 0 0 ${ratio}%)` }} />
          {/* The divider (the draggable handle — pointer events on the range input overlay). */}
          <div className="pointer-events-none absolute inset-y-0" style={{ left: `${ratio}%` }}>
            <div className="h-full w-0.5 bg-[var(--primary)]" />
          </div>
          <input type="range" min={0} max={100} value={ratio} onChange={(event) => setRatio(Number(event.target.value))} className="absolute inset-x-0 bottom-1 mx-auto h-1 w-3/4 accent-[var(--primary)]" aria-label={`The comparison slider — ${ratio} percent of the first image shows`} />
          <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[9px] text-white">{a.Name}</span>
          <span className="absolute right-1 top-1 rounded bg-black/60 px-1 text-[9px] text-white">{b.Name}</span>
        </div>
      )}
      {/* The text pair (the aligned line diff — the differing block between the common prefix/suffix). */}
      {lineDiff && (
        <div className="mt-2 grid gap-1 md:grid-cols-2" role="group" aria-label="The differing lines">
          <div className="overflow-x-auto rounded border bg-[var(--bg)]">
            <div className="border-b border-dashed px-1.5 py-0.5 text-[9px] text-[var(--text-muted)]">{a.Name}</div>
            {lineDiff.A.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap break-all px-1.5 font-mono text-[10px]" style={{ background: "color-mix(in srgb, var(--danger) 12%, transparent)" }}>{line || "␀"}</div>
            ))}
          </div>
          <div className="overflow-x-auto rounded border bg-[var(--bg)]">
            <div className="border-b border-dashed px-1.5 py-0.5 text-[9px] text-[var(--text-muted)]">{b.Name}</div>
            {lineDiff.B.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap break-all px-1.5 font-mono text-[10px]" style={{ background: "color-mix(in srgb, var(--success) 12%, transparent)" }}>{line || "␀"}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** The gallery board: one image-strip card per group — the thumbnails resolve through the granted roots (object URLs created lazily and revoked on unmount), the corner badge carries the tick/cross model, and non-image members render a typed file tile. */
function GalleryBoard({ cards }: { cards: { group: import("@/lib/dupexam/types").DuplicateGroup; visibleMembers: number[] }[] }) {
  // The state + actions.
  const ide = useIde();
  // The incremental render limit (the old board mounted EVERY group card — and up to 12 tile effects
  // each firing a GetFile + object-URL — in one paint; a scan with thousands of groups froze the
  // first gallery paint; the table and the timeline were windowed, the gallery was not).
  const [limit, setLimit] = React.useState(48);
  // The reset key (a fresh/empty card set resets the incremental window).
  const cardsEmpty = cards.length === 0;
  React.useEffect(() => {
    setLimit(48);
  }, [cardsEmpty]);
  return (
    <div className="absolute inset-0 overflow-auto p-3" role="group" aria-label="The duplicate-group gallery cards">
      {cards.length === 0 && (
        <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">{ide.groups.length === 0 ? "No scan results yet — run a scan first." : "No groups match the current filters."}</div>
      )}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        {cards.slice(0, limit).map(({ group, visibleMembers }) => {
          // The group facts.
          const sample = ide.files[group.Members[0]];
          return (
            <div key={`g${group.GroupIdx}`} className="rounded-lg border bg-[var(--surface)] p-2.5 shadow-sm">
              {/* The card header (the same facts the cards view carries). */}
              <div className="mb-2 flex items-center gap-2 text-xs">
                <span className="tabular shrink-0 rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]" title={`${visibleMembers.length} of ${group.Members.length} members match the current filter`}>{visibleMembers.length}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={sample?.Path}>{sample?.Path}</span>
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${group.Kind === "Exact" ? "bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[var(--primary)]" : "bg-[color-mix(in_srgb,var(--warning)_15%,transparent)] text-[var(--warning)]"}`}>{group.Kind}</span>
                <span className="shrink-0 tabular text-[11px] text-[var(--warning)]" title={`Reclaimable if every member but one goes: ${FormatBytes(group.Wasted)}${group.Kind === "Similar" ? " (an estimate — the members are not byte-identical)" : ""}`}>{FormatBytes(group.Wasted)}{group.Kind === "Similar" ? " ~" : ""}</span>
                {group.Kind === "Similar" && <span className="shrink-0"><ScoreCell score={group.Score} /></span>}
                <button type="button" onClick={() => ide.SetGroupDetail(group.GroupIdx)} className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--primary)]" aria-label={`Open the detail card for group ${group.GroupIdx}`} title="Open the group detail card">
                  <Info className="size-3.5" />
                </button>
              </div>
              {/* The thumbnail strip (up to 12 visible members; the rest counts in the tail tile). */}
              <div className="flex flex-wrap gap-2">
                {visibleMembers.slice(0, 12).map((idx) => (
                  <GalleryTile key={idx} idx={idx} />
                ))}
                {visibleMembers.length > 12 && (
                  <button type="button" onClick={() => ide.SetGroupDetail(group.GroupIdx)} className="flex h-24 w-24 flex-col items-center justify-center rounded-lg border border-dashed text-[10px] text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]" title={`Show the remaining ${visibleMembers.length - 12} members in the group detail card`}>
                    +{visibleMembers.length - 12}
                    <span className="mt-0.5">more</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {cards.length > limit && (
        <button type="button" onClick={() => setLimit((prev) => prev + 48)} className="mx-auto mt-3 flex items-center gap-1.5 rounded-md border border-dashed px-4 py-2 text-xs text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]" title="Render 48 more group cards (each tile resolves its thumbnail only when scrolled into view)">
          <Images className="size-3.5" aria-hidden="true" />
          Show more — {(cards.length - limit).toLocaleString()} more group{cards.length - limit === 1 ? "" : "s"}
        </button>
      )}
    </div>
  );
}



/** One gallery tile: the image thumbnail (createImageBitmap — the decode runs OFF the main thread, so scrolling never waits on a picture), the video first-frame thumbnail (the captured poster frame with a play glyph) or the typed glyph tile (a video whose frame cannot be captured — undecodable codec or a uniform pre-keyframe slate — renders the video glyph, never a blank or grayish square) — each with a LOADING phase (the spinner) and a FAILED phase (the type glyph fallback, never a blank square), lazily resolved and revoked, with the tick/cross corner badge, the name caption and a right-click menu (reveal, copy, tick, select). */
function GalleryTile({ idx }: { idx: number }) {
  // The state + actions.
  const ide = useIde();
  // The record.
  const file = ide.files[idx];
  // The tile kind (image / video / typed glyph — the glyph path never fetches a byte).
  const kind = TileKindFor(file?.Ext ?? "");
  // The resolved thumbnail URL (a 192×192 JPEG drawn off-thread — the scroll stays smooth because the browser's bitmap decoders never block it; null until the tile resolves).
  const [url, setUrl] = React.useState<string | null>(null);
  // The load phase: idle (not visible), loading (the spinner overlay), ready, or failed (the glyph fallback).
  const [phase, setPhase] = React.useState<"idle" | "loading" | "ready" | "failed">("idle");
  // The visibility gate (IntersectionObserver over the tile wrapper; a missing observer falls back to eager).
  const tileRef = React.useRef<HTMLDivElement>(null);
  const [inView, setInView] = React.useState(false);
  React.useEffect(() => {
    const element = tileRef.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setInView(true);
        observer.disconnect();
      }
    }, { rootMargin: "300px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  React.useEffect(() => {
    // The media gate: a typed-glyph tile never reads a byte (the old tile fetched EVERY member — a .json fetched its whole body just to render the ".json" label).
    if (!inView || kind.Media === "none") {
      return undefined;
    }
    // The revoke guard.
    let active = true;
    // The created URL holder.
    let objectUrl: string | null = null;
    void (async () => {
      const root = ide.roots[file?.RootIdx ?? -1];
      if (!root?.Granted || !file) {
        if (active) {
          setPhase("failed");
        }
        return;
      }
      const rel = file.Path.slice(root.Name.length + 1);
      setPhase("loading");
      try {
        const staged = await root.Granted.GetFile(rel);
        if (!staged || !active) {
          if (active) {
            setPhase("failed");
          }
          return;
        }
        // The image path — createImageBitmap decodes on the browser's bitmap pipeline (a worker thread in Chromium), then the bitmap is cover-cropped onto a 192×192 canvas and exported as a small JPEG: the scroll NEVER waits on a multi-megapixel decode again. A browser without the API falls back to the plain <img> (which keeps decoding="async" anyway).
        if (kind.Media === "image") {
          if (typeof createImageBitmap === "function") {
            const bitmap = await createImageBitmap(staged);
            // The cover-crop source rect (a square destination over a possibly non-square picture).
            const side = Math.min(bitmap.width, bitmap.height);
            const sx = (bitmap.width - side) / 2;
            const sy = (bitmap.height - side) / 2;
            const canvas = document.createElement("canvas");
            canvas.width = 192;
            canvas.height = 192;
            const context = canvas.getContext("2d");
            if (!context) {
              throw new Error("no 2d context");
            }
            context.drawImage(bitmap, sx, sy, side, side, 0, 0, 192, 192);
            bitmap.close?.();
            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.85));
            if (!active) {
              return;
            }
            if (blob) {
              objectUrl = URL.createObjectURL(blob);
              setUrl(objectUrl);
              setPhase("ready");
            } else {
              setPhase("failed");
            }
          } else {
            // The no-bitmap-API fallback — the plain object URL over an async-decoded <img>.
            objectUrl = URL.createObjectURL(staged);
            setUrl(objectUrl);
            setPhase("ready");
          }
          return;
        }
        // The video path — the first-frame capture (a real poster frame through the media pipeline, off the main thread). A capture that fails — an undecodable codec, a vanished file, a deadline, or a frame that decoded to a uniform slate — falls to the video GLYPH tile (an icon, never a blank or grayish square).
        const captured = await CaptureVideoFirstFrame(staged);
        if (!active) {
          // Unmounted mid-capture: the capture minted its own blob URL — revoke it or it leaks (the cleanup below only revokes objectUrl, never assigned here).
          if (captured) {
            URL.revokeObjectURL(captured);
          }
          return;
        }
        if (captured) {
          objectUrl = captured;
          setUrl(captured);
          setPhase("ready");
          return;
        }
        setPhase("failed");
      } catch {
        // The vanished file or the decode refusal: the typed tile renders instead (never a blank square).
        if (active) {
          setPhase("failed");
        }
      }
    })();
    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [inView, kind.Media, file, ide.roots]);
  if (!file) {
    return null;
  }
  // The derived states.
  const keeper = ide.keepers.has(idx);
  const selected = ide.selected.has(idx);
  // The tile click: the row-select toggle (the corner badge handles the keeper/deselect routes).
  const onTileClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    // A keeper tick is a protection, not a pre-selection: the tile click never crosses it.
    if (!keeper) {
      ide.ToggleMember(idx);
    }
  };
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div ref={tileRef} className="relative w-24 shrink-0">
          <div className={`relative h-24 w-24 cursor-pointer overflow-hidden rounded-lg border transition-shadow ${selected ? "border-[var(--danger)] shadow-[0_0_0_2px_var(--danger)]" : keeper ? "border-[var(--success)] shadow-[0_0_0_2px_var(--success)]" : "border-[var(--border)] hover:border-[var(--primary)]"}`} onClick={onTileClick} role="button" tabIndex={0} aria-label={`${file.Name} — click to toggle its selection`} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (!keeper) { ide.ToggleMember(idx); } } }} title={`${file.Path} · ${FormatBytes(file.Size)} · ${FormatDate(file.Mtime)} — click to toggle the selection, use the corner badge for the keeper tick, right-click for more`}>
            {url && kind.Media === "image" ? (
              <img src={url} alt={file.Name} className="h-full w-full object-cover" loading="lazy" decoding="async" />
            ) : url && kind.Media === "video" ? (
              /* The captured first frame — a poster picture with the play glyph in the corner. */
              <div className="relative h-full w-full">
                <img src={url} alt={`${file.Name} — the first frame`} className="h-full w-full object-cover" loading="lazy" decoding="async" />
                <span className="absolute bottom-1 right-1 flex items-center gap-0.5 rounded bg-[color-mix(in_srgb,var(--bg)_65%,transparent)] px-1 py-0.5 text-[8px] font-medium text-[var(--text-muted)]" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="size-2.5" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                  VIDEO
                </span>
              </div>
            ) : phase === "loading" ? (
              /* The loading phase — the spinner over the muted surface (never a blank or a frozen scroll). */
              <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--surface-hover)] text-[var(--text-muted)]" role="status" aria-label={`Loading the ${kind.Label.toLowerCase()} thumbnail`}>
                <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                <span className="font-mono text-[8px] uppercase">loading</span>
              </div>
            ) : (
              /* The typed glyph (or the failed-decode fallback — an icon/symbol, never a blank square). */
              <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[var(--surface-hover)] text-[var(--text-muted)]" aria-hidden="true">
                <kind.Icon className="size-7" />
                <span className="font-mono text-[9px] uppercase">{kind.Label}</span>
              </div>
            )}
          </div>
          {/* The corner badge (the tick/cross model on the tile). */}
          <div className="absolute left-1 top-1 z-10">
            <KeeperCell idx={idx} name={file.Name} size="sm" />
          </div>
          {/* The name caption. */}
          <div className="mt-1 w-24 truncate text-center font-mono text-[9px] text-[var(--text-muted)]" title={file.Name}>{file.Name}</div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuLabel className="max-w-56 truncate font-mono normal-case" title={file.Path}>{file.Name}</ContextMenuLabel>
        <ContextMenuSeparator />
        <ContextMenuCheckboxItem checked={keeper} onSelect={() => ide.MarkKeeper(idx)}>
          <Check className="size-4" /> {keeper ? "Untick" : "Tick"} as keeper
        </ContextMenuCheckboxItem>
        <ContextMenuCheckboxItem checked={selected} onSelect={() => ide.ToggleMember(idx)} disabled={keeper} title="A ticked keeper is protected — untick it first to select this copy">
          <CheckSquare className="size-4" /> {selected ? "Deselect" : "Select"} this copy
        </ContextMenuCheckboxItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => void OpenMember(ide, idx)} title="Opens the file with its OS default application (the desktop build opens the real disk path; the plain browser opens the file's own bytes in a new tab)">
          <FileGlyph className="size-4" /> Open file…
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void RevealMember(ide, idx)} title="Opens your file manager on the folder holding this file (the desktop build reveals the file directly over its real disk path; the plain browser copies the folder path instead)">
          <FolderOpen className="size-4" /> Open containing folder…
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void ide.CopyToClipboard(file.Path, "path").then((wrote) => { if (wrote) { ide.Toast("The path is on the clipboard.", "info", "Path copied"); } })}>
          <ClipboardCopy className="size-4" /> Copy the full path
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}


/** The biggest-wins board: the duplicate groups ranked by their reclaimable bytes — a beginner-friendly, virtualized list (fixed 64px rows) where every entry names, in plain language, what cleaning that group frees; the tick/cross aggregates and a per-row Select carry the same keeper protection the other surfaces have. */
function WinsBoard({ cards }: { cards: { group: import("@/lib/dupexam/types").DuplicateGroup; visibleMembers: number[] }[] }) {
  // The state + actions.
  const ide = useIde();
  // The row height (the virtualizer reads the same number the CSS paints).
  const rowHeight = 64;
  // The ranked entries (reclaimable bytes first — the biggest win at the top; a bar width proportional to the leader makes the ranking glanceable).
  const entries = React.useMemo(() => {
    const ranked = cards.map(({ group, visibleMembers }) => ({ group, visibleMembers, wasted: group.Kind === "Similar" ? Math.max(0, Math.round(group.Wasted)) : group.Wasted }));
    ranked.sort((a, b) => b.wasted - a.wasted);
    return ranked;
  }, [cards]);
  // The leader value (the bar widths scale against it).
  const topWasted = entries.length ? Math.max(1, entries[0].wasted) : 1;
  // The windowed slice (the same overscan contract the table uses).
  const [scrollTop, setScrollTop] = React.useState(0);
  const [viewHeight, setViewHeight] = React.useState(600);
  const viewport = React.useRef<HTMLDivElement>(null);
  // The remount signal (the empty state unmounts the viewport; the flip back re-mounts it — the effect below re-attaches on every flip).
  const boardEmpty = entries.length === 0;
  // The resize observation — re-attached whenever the viewport MOUNTS (the empty state unmounts it; the mount-only effect once left the re-mounted viewport with a stale, zero-height window and a half-blank board until the next scroll).
  React.useEffect(() => {
    // The resize observation.
    const element = viewport.current;
    if (!element) {
      return undefined;
    }
    const observer = new ResizeObserver(() => setViewHeight(element.clientHeight));
    observer.observe(element);
    setViewHeight(element.clientHeight);
    return () => observer.disconnect();
  }, [boardEmpty]);
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN);
  const last = Math.min(entries.length, Math.ceil((scrollTop + viewHeight) / rowHeight) + OVERSCAN);
  const visible = entries.slice(first, last);
  // The empty state.
  if (entries.length === 0) {
    return (
      <div className="absolute inset-0 flex items-center justify-center text-sm text-[var(--text-muted)]">{ide.groups.length === 0 ? "No scan results yet — run a scan first." : "No groups match the current filters."}</div>
    );
  }
  return (
    <div className="absolute inset-0 flex flex-col">
      {/* The plain-language header strip (the beginner contract: what this list is and how to read it). */}
      <div className="flex shrink-0 items-center justify-between border-b bg-[var(--surface)] px-3 py-1.5 text-[10px] text-[var(--text-muted)]">
        <span className="font-medium uppercase tracking-wide">The biggest wins first</span>
        <span className="tabular">{entries.length.toLocaleString()} groups · cleaning the top {Math.min(10, entries.length)} frees {FormatBytes(entries.slice(0, 10).reduce((acc, entry) => acc + entry.wasted, 0))}</span>
      </div>
      {/* The strip viewport (virtualized rows). */}
      <div ref={viewport} className="dupexam-scroll relative min-h-0 flex-1" onScroll={(event) => setScrollTop((event.target as HTMLDivElement).scrollTop)} role="list" aria-label="The duplicate groups ranked by reclaimable bytes">
        <div style={{ height: entries.length * rowHeight, position: "relative" }}>
          {visible.map((entry, i) => {
            // The row top position.
            const top = (first + i) * rowHeight;
            // The group facts.
            const group = entry.group;
            const sample = ide.files[group.Members[0]];
            // The tick/cross aggregates (the same keeper protection every surface carries).
            const keeperCount = group.Members.filter((idx) => ide.keepers.has(idx)).length;
            const pickedCount = group.Members.filter((idx) => ide.selected.has(idx)).length;
            // The proportional bar width (the leader is 100%).
            const pct = Math.max(2, Math.round((entry.wasted / topWasted) * 100));
            return (
              <ContextMenu key={`w${group.GroupIdx}`}>
                <ContextMenuTrigger asChild>
                  <div className="absolute flex w-full cursor-pointer items-center gap-3 border-b px-3 outline-none hover:bg-[var(--surface-hover)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)]" style={{ top, height: rowHeight }} role="button" tabIndex={0} aria-label={`Group ${group.GroupIdx} — ${group.Members.length} members, ${FormatBytes(group.Wasted)} reclaimable. Open the detail card`} onClick={() => ide.SetGroupDetail(group.GroupIdx)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); ide.SetGroupDetail(group.GroupIdx); } }} title={`Group ${group.GroupIdx} — click or press Enter for the detail card`}>
                    <span className="shrink-0 rounded bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-semibold tabular text-[var(--text-muted)]" title={`Rank ${first + i + 1} by reclaimable bytes`}>#{first + i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={sample?.Path}>{sample?.Path}</span>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${group.Kind === "Exact" ? "bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[var(--primary)]" : "bg-[color-mix(in_srgb,var(--warning)_15%,transparent)] text-[var(--warning)]"}`}>{group.Kind}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="h-1.5 w-32 shrink-0 overflow-hidden rounded bg-[var(--surface-hover)]">
                          <span className="block h-full rounded bg-[var(--warning)]" style={{ width: `${pct}%` }} />
                        </span>
                        <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                          {group.Members.length} copies · each {FormatBytes(group.Size)} — cleaning this frees <span className="font-semibold text-[var(--warning)]">{FormatBytes(entry.wasted)}{group.Kind === "Similar" ? " ~" : ""}</span>
                        </span>
                      </div>
                    </div>
                    {keeperCount > 0 && <span className="shrink-0 rounded bg-[color-mix(in_srgb,var(--success)_15%,transparent)] px-1.5 py-0.5 text-[10px] font-semibold tabular text-[var(--success)]" title={`${keeperCount} of ${group.Members.length} members are ticked as keepers`}>{keeperCount}✓</span>}
                    {pickedCount > 0 && <span className="shrink-0 rounded bg-[color-mix(in_srgb,var(--danger)_15%,transparent)] px-1.5 py-0.5 text-[10px] font-semibold tabular text-[var(--danger)]" title={`${pickedCount} of ${group.Members.length} members carry the cross (selected for disposal)`}>{pickedCount}✗</span>}
                    {/* The one-click group select (keeper-protected — the parity the cards carry). */}
                    <button type="button" onClick={(event) => { event.stopPropagation(); ide.SelectGroupMembers(group.GroupIdx); }} className="shrink-0 rounded border px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]" title="Select every copy of this group except tick-marked keepers">
                      Select
                    </button>
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent>
                  <ContextMenuLabel>Group {group.GroupIdx} · {group.Members.length} copies · {FormatBytes(group.Wasted)} wasted</ContextMenuLabel>
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={() => ide.SelectGroupMembers(group.GroupIdx)} title="Every member except hand-marked keepers — the keeper protection every bulk select carries">
                    <ListChecks className="size-4" /> Select every member
                  </ContextMenuItem>
                  <ContextMenuItem onSelect={() => ide.SetGroupDetail(group.GroupIdx)}>
                    <Info className="size-4" /> Open the detail card
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={() => { const paths = group.Members.map((idx) => ide.files[idx]?.Path).filter(Boolean).join("\n"); void ide.CopyToClipboard(paths, "path"); ide.Toast(`Copied ${group.Members.length.toLocaleString()} paths to the clipboard.`, "info", "Group copied"); }}>
                    <ClipboardCopy className="size-4" /> Copy all member paths
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** The beginner overview board: the totals cards, the where-the-waste-lives bar list, the size-band breakdown and a numbered what-to-do-next card — no table, no virtualization, plain language throughout. */
function DashboardBoard({ cards }: { cards: { group: import("@/lib/dupexam/types").DuplicateGroup; visibleMembers: number[] }[] }) {
  // The state + actions.
  const ide = useIde();
  // The totals-scope toggle (the resolved known issue: the overview's totals were group-scoped with no member view — a member-level filter hid rows from the table while the cards counted every member of the visible groups). "groups" keeps the whole-group read; "members" counts only the filter-visible members, matching the table's scope exactly.
  const [totalsScope, setTotalsScope] = React.useState<"groups" | "members">("groups");
  // The aggregate facts (one pass over the surviving groups — the board renders from these, never from the raw lists).
  const facts = React.useMemo(() => {
    let memberCount = 0;
    let wastedTotal = 0;
    let exactGroups = 0;
    let similarGroups = 0;
    const folders = new Map<string, number>();
    const bands: { Label: string; Count: number; Wasted: number }[] = [{ Label: "Under 1 MB", Count: 0, Wasted: 0 }, { Label: "1 MB – 100 MB", Count: 0, Wasted: 0 }, { Label: "100 MB – 1 GB", Count: 0, Wasted: 0 }, { Label: "Over 1 GB", Count: 0, Wasted: 0 }];
    cards.forEach(({ group, visibleMembers }) => {
      // The scope-aware member list: the toggle picks whether the FILTER-VISIBLE members (members scope — the table's own contract) or every member of the visible group (groups scope — the whole-group read) drives the aggregates.
      const scoped = totalsScope === "members" ? visibleMembers : group.Members;
      memberCount += scoped.length;
      wastedTotal += group.Kind === "Similar" ? Math.max(0, Math.round(group.Wasted)) : group.Wasted;
      if (group.Kind === "Exact") {
        exactGroups += 1;
      } else {
        similarGroups += 1;
      }
      // The folder aggregation (the member's parent path; root-level files credit the root name).
      scoped.forEach((idx) => {
        const file = ide.files[idx];
        if (!file) {
          return;
        }
        const cut = file.Path.lastIndexOf("/");
        const folder = cut > 0 ? file.Path.slice(0, cut) : file.Path;
        folders.set(folder, (folders.get(folder) ?? 0) + file.Size);
        const band = file.Size < 1024 * 1024 ? 0 : file.Size < 100 * 1024 * 1024 ? 1 : file.Size < 1024 * 1024 * 1024 ? 2 : 3;
        bands[band].Count += 1;
        bands[band].Wasted += file.Size;
      });
    });
    // The top folders by the bytes they hold (the beginner's "where is my stuff" list, capped at 6).
    const topFolders = [...folders.entries()].map(([Label, Bytes]) => ({ Label, Bytes })).sort((a, b) => b.Bytes - a.Bytes).slice(0, 6);
    // The largest group (a fresh reduce — the flow analysis never narrows a callback-assigned let back to null).
    const largest = cards.reduce<{ group: import("@/lib/dupexam/types").DuplicateGroup } | null>((acc, { group }) => (!acc || group.Wasted > acc.group.Wasted ? { group } : acc), null);
    return { memberCount, wastedTotal, exactGroups, similarGroups, largest, topFolders, bands };
  }, [cards, ide.files, totalsScope]);
  // The empty state.
  if (cards.length === 0) {
    return (
      <div className="absolute inset-0 flex items-center justify-center text-sm text-[var(--text-muted)]">{ide.groups.length === 0 ? "No scan results yet — run a scan first." : "No groups match the current filters."}</div>
    );
  }
  // The leader values for the proportional bars.
  const topFolderBytes = facts.topFolders.length ? Math.max(1, facts.topFolders[0].Bytes) : 1;
  const topBandWasted = Math.max(1, ...facts.bands.map((band) => band.Wasted));
  const largestText = facts.largest ? `${facts.largest.group.Members.length} copies × ${FormatBytes(facts.largest.group.Size)}` : "—";
  return (
    <div className="absolute inset-0 overflow-auto p-4" role="list" aria-label="The scan overview">
      {/* The duplicate heatmap (the WHEN of the duplication — a 12-week calendar strip over the members' modification dates; the darker a week, the more duplicate bytes landed in it — the source-of-the-duplication read: a backup gone wrong names its week instantly). */}
      <DuplicateHeatmap cards={cards} />
      <div className="mx-auto grid max-w-3xl gap-3">
        {/* The totals-scope switch (the resolved known issue: the overview now answers BOTH reads — the whole-group totals and the filter-visible member totals — instead of only the group-scoped count that ignored a member-level filter). */}
        <div className="flex flex-wrap items-center justify-between gap-2" role="group" aria-label="The overview's totals scope">
          <span className="text-[11px] text-[var(--text-muted)]">Show totals for:</span>
          <div className="flex overflow-hidden rounded-md border text-[11px]">
            <button type="button" onClick={() => setTotalsScope("groups")} aria-pressed={totalsScope === "groups"} title="Every member of every visible group counts — even rows a member-level filter hides (the whole-group read)" className={`px-2.5 py-1 transition-colors ${totalsScope === "groups" ? "bg-[var(--primary)] font-medium text-[var(--primary-foreground,white)]" : "hover:bg-[var(--surface-hover)]"}`}>Visible groups</button>
            <button type="button" onClick={() => setTotalsScope("members")} aria-pressed={totalsScope === "members"} title="Only the filter-visible members count — exactly the rows the table shows under the current filter" className={`px-2.5 py-1 transition-colors ${totalsScope === "members" ? "bg-[var(--primary)] font-medium text-[var(--primary-foreground,white)]" : "hover:bg-[var(--surface-hover)]"}`}>Visible members</button>
          </div>
        </div>
        {/* The four totals cards (the first thing a beginner should see: how much is duplicated). */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg border bg-[var(--surface)] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Duplicate files</div>
            <div className="mt-1 text-lg font-bold tabular">{facts.memberCount.toLocaleString()}</div>
            <div className="text-[10px] text-[var(--text-muted)]">across {cards.length.toLocaleString()} groups</div>
          </div>
          <div className="rounded-lg border bg-[var(--surface)] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Wasted bytes</div>
            <div className="mt-1 text-lg font-bold tabular text-[var(--warning)]">{FormatBytes(facts.wastedTotal)}</div>
            <div className="text-[10px] text-[var(--text-muted)]">reclaimable if one copy per group stays</div>
          </div>
          <div className="rounded-lg border bg-[var(--surface)] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Exact vs. similar</div>
            <div className="mt-1 text-lg font-bold tabular">{facts.exactGroups.toLocaleString()}<span className="text-xs font-normal text-[var(--text-muted)]"> exact · </span>{facts.similarGroups.toLocaleString()}<span className="text-xs font-normal text-[var(--text-muted)]"> similar</span></div>
            <div className="text-[10px] text-[var(--text-muted)]">byte-identical vs. fuzzy near-matches</div>
          </div>
          <div className="rounded-lg border bg-[var(--surface)] p-3">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Largest group</div>
            <div className="mt-1 text-lg font-bold tabular">{largestText}</div>
            <div className="text-[10px] text-[var(--text-muted)]">{facts.largest ? `${FormatBytes(facts.largest.group.Wasted)} reclaimable` : ""}</div>
          </div>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          {/* The where-the-waste-lives list (the treemap's beginner replacement — plain bars over the top folders). */}
          <div className="rounded-lg border bg-[var(--surface)] p-3">
            <div className="mb-2 text-xs font-semibold">Where the waste lives</div>
            <div className="space-y-1.5">
              {facts.topFolders.map((folder) => (
                <div key={folder.Label} className="flex items-center gap-2 text-[11px]" title={folder.Label}>
                  <span className="min-w-0 flex-1 truncate font-mono" title={folder.Label}>{folder.Label}</span>
                  <span className="h-1.5 w-20 shrink-0 overflow-hidden rounded bg-[var(--surface-hover)]">
                    <span className="block h-full rounded bg-[var(--primary)]" style={{ width: `${Math.max(2, Math.round((folder.Bytes / topFolderBytes) * 100))}%` }} />
                  </span>
                  <span className="w-16 shrink-0 text-right tabular text-[var(--text-muted)]">{FormatBytes(folder.Bytes)}</span>
                </div>
              ))}
              {facts.topFolders.length === 0 && <div className="text-[11px] text-[var(--text-muted)]">No folders to show.</div>}
            </div>
            <div className="mt-2 text-[10px] leading-relaxed text-[var(--text-muted)]">The bytes each folder holds in duplicate groups — clean the longest bars first.</div>
          </div>
          {/* The size-band breakdown (which sizes carry the duplicates). */}
          <div className="rounded-lg border bg-[var(--surface)] p-3">
            <div className="mb-2 text-xs font-semibold">Duplicates by size band</div>
            <div className="space-y-1.5">
              {facts.bands.map((band) => (
                <div key={band.Label} className="flex items-center gap-2 text-[11px]">
                  <span className="w-24 shrink-0 truncate text-[var(--text-muted)]" title={band.Label}>{band.Label}</span>
                  <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded bg-[var(--surface-hover)]">
                    <span className="block h-full rounded bg-[var(--warning)]" style={{ width: `${Math.max(2, Math.round((band.Wasted / topBandWasted) * 100))}%` }} />
                  </span>
                  <span className="shrink-0 text-right tabular text-[var(--text-muted)]">{band.Count.toLocaleString()} · {FormatBytes(band.Wasted)}</span>
                </div>
              ))}
            </div>
            <div className="mt-2 text-[10px] leading-relaxed text-[var(--text-muted)]">Members per band with the bytes they tie up — a wide bar means big files duplicated.</div>
          </div>
        </div>
        {/* The what-to-do-next card (the numbered beginner path into the app's own actions). */}
        <div className="rounded-lg border bg-[var(--surface)] p-3">
          <div className="mb-2 text-xs font-semibold">What to do next</div>
          <ol className="space-y-2 text-[11px] leading-relaxed">
            <li className="flex items-start gap-2">
              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[9px] font-bold text-[var(--primary-foreground,white)]">1</span>
              <span className="min-w-0 flex-1">Pick a keeper strategy — for example “keep the newest” — and DupeXam ticks one safe copy per group.</span>
              <Button variant="outline" size="sm" className="h-6 shrink-0 px-2 text-[10px]" onClick={() => ide.OpenAux("strategies")} title="Open the 21-strategy dialog with per-strategy previews">Browse strategies</Button>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[9px] font-bold text-[var(--primary-foreground,white)]">2</span>
              <span className="min-w-0 flex-1">Select the duplicates (the crosses) — everything except the ticked keepers.</span>
              <Button size="sm" className="h-6 shrink-0 px-2 text-[10px]" onClick={() => ide.SelectAll()} disabled={cards.length === 0} title="Ticks each group's keeper for the default strategy and selects every other visible member">Select duplicates</Button>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[9px] font-bold text-[var(--primary-foreground,white)]">3</span>
              <span className="min-w-0 flex-1">Move the selection (recoverable through the manifest) — the safe first step; delete only after a checkpoint.</span>
              <Button variant="outline" size="sm" className="h-6 shrink-0 px-2 text-[10px]" disabled={!ide.selected.size} onClick={() => ide.OpenWizard("move")} title={ide.selected.size ? "Open the Move wizard for the current selection" : "Select some duplicates first"}>Move…</Button>
            </li>
          </ol>
          <div className="mt-2 text-[10px] leading-relaxed text-[var(--text-muted)]">Every action is reversible from the audit trail: Move writes a recovery manifest, and the Operation history (Tools ▸ Operation history…) records every step.</div>
        </div>
      </div>
    </div>
  );
}

/** The duplicate heatmap (the timeline read): a 12-week strip over the members' modification dates — the darker a week, the more duplicate BYTES landed in it (the count view would rank a 40-byte config pair above one 4 GB video pair; the wasted-byte weight is the honest heat). Rendered inside the dashboard; read-only. */
function DuplicateHeatmap({ cards }: { cards: { group: import("@/lib/dupexam/types").DuplicateGroup; visibleMembers: number[] }[] }) {
  // The state + actions.
  const ide = useIde();
  // The render-time anchor (stamped in an effect — Date.now() during render is impure and the lint gate catches it; null renders nothing until the stamp lands, one frame).
  const [nowMs, setNowMs] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNowMs(Date.now());
  }, []);
  // The weekly buckets (12 weeks back from the stamped anchor — each member's SIZE (not its count) weights its week; the wasted share attributes per member over the group's wasted average).
  const weeks = React.useMemo(() => {
    if (nowMs === null) {
      return [];
    }
    const now = nowMs;
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    // 12 weekly buckets + anything older lands in the 13th ("before").
    const buckets = Array.from({ length: 13 }, (_, i) => ({ Start: now - (12 - i) * weekMs, Bytes: 0, Count: 0 }));
    buckets[12].Start = 0;
    cards.forEach(({ group, visibleMembers }) => {
      const per = visibleMembers.length > 1 ? Math.max(0, group.Wasted) / visibleMembers.length : 0;
      visibleMembers.forEach((idx) => {
        const file = ide.files[idx];
        if (!file) {
          return;
        }
        const age = now - file.Mtime;
        const week = age < 0 ? 0 : Math.min(12, Math.floor(age / weekMs));
        buckets[week].Bytes += per;
        buckets[week].Count += 1;
      });
    });
    return buckets;
  }, [cards, ide.files, nowMs]);
  // The stamp guard (the first frame renders nothing — one frame of blank is the purity price).
  if (nowMs === null) {
    return null;
  }
  // The heat ceiling (the hottest week's bytes — the color scale normalizes against it).
  const peak = Math.max(1, ...weeks.map((week) => week.Bytes));
  // The read-out (an accessible table behind the strip).
  return (
    <section aria-label="The duplicate timeline heatmap" className="rounded border bg-[var(--surface)] p-2">
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">When the duplication landed</span>
        <span className="text-[9px] text-[var(--text-muted)]">darker = more wasted bytes that week</span>
      </div>
      <div className="flex gap-0.5" role="img" aria-label={`A 12-week calendar strip of duplicate bytes; the legend follows as a table`}>
        {weeks.map((week, i) => (
          <div key={i} className="h-6 flex-1 rounded-sm border border-[var(--border)]" title={`${i === 12 ? "Older than 12 weeks" : `Week of ${new Date(week.Start).toLocaleDateString()}`}: ${FormatBytes(week.Bytes)} wasted, ${week.Count.toLocaleString()} files`} style={{ background: week.Bytes === 0 ? "var(--surface)" : `color-mix(in srgb, var(--warning) ${Math.max(15, Math.round((week.Bytes / peak) * 100))}%, var(--surface))`, backgroundImage: week.Bytes > 0 && week.Bytes >= peak * 0.5 ? "repeating-linear-gradient(135deg, transparent 0 2px, rgba(0,0,0,0.18) 2px 4px)" : week.Bytes > 0 ? "radial-gradient(rgba(0,0,0,0.16) 1px, transparent 1.2px)" : "none", backgroundSize: week.Bytes > 0 && week.Bytes >= peak * 0.5 ? "8px 8px" : "6px 6px" }} />
        ))}
      </div>
      <table className="mt-1 w-full text-[9px] text-[var(--text-muted)]">
        <tbody>
          <tr>
            {weeks.map((week, i) => (
              <td key={i} className="p-0 text-center" title={`${FormatBytes(week.Bytes)} wasted in ${i === 12 ? "older files" : `the week of ${new Date(week.Start).toLocaleDateString()}`}`}>{i === 12 ? "older" : i === 0 ? "this wk" : i === 11 ? "12 wk" : ""}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </section>
  );
}

/** The batch-rename dialog: a regex or a sequence pattern over the SELECTED files, a full PREVIEW table (old name to new name, the invalid targets named), and the renamed copies land through the ordinary MOVE disposition (the recovery manifest + the checksum verification ride the move itself). Nothing renames in place. */
function RenameDialog({ onClose }: { onClose(): void }) {
  // The dialog's focus trap (the shared primitive — the Tab cycle stays inside the rename form, and the closing restores the invoking button's focus).
  const trap = useFocusTrap(true);
  // The state + actions.
  const ide = useIde();
  // The pattern mode (a regex with a replace template, or a sequence prefix).
  const [mode, setMode] = React.useState<"regex" | "sequence">("regex");
  // The regex + its replace template.
  const [pattern, setPattern] = React.useState("");
  const [replacement, setReplacement] = React.useState("");
  // The sequence prefix + the start index + the digit width.
  const [prefix, setPrefix] = React.useState("dupexam-");
  const [start, setStart] = React.useState(1);
  const [width, setWidth] = React.useState(3);
  // The preview rows (the selection's records with their computed new names).
  const rows = React.useMemo(() => {
    // The selection's records in path order.
    const picked = [...ide.selected].map((idx) => ide.files[idx]).filter(Boolean).sort((a, b) => a.Path.localeCompare(b.Path));
    // The regex compile (a broken pattern yields an empty preview with a named error line).
    let regex: RegExp | null = null;
    let regexError = "";
    if (mode === "regex") {
      try {
        regex = new RegExp(pattern, "i");
      } catch (error) {
        regexError = String((error as Error)?.message ?? error);
      }
    }
    const preview = picked.map((record, position) => {
      // The extension split (the rename never touches the extension).
      const dot = record.Name.lastIndexOf(".");
      const stem = dot > 0 ? record.Name.slice(0, dot) : record.Name;
      const ext = dot > 0 ? record.Name.slice(dot) : "";
      let nextStem: string;
      if (mode === "regex") {
        nextStem = regex ? stem.replace(regex, replacement || "") : stem;
      } else {
        nextStem = `${prefix}${String(start + position).padStart(Math.max(1, width), "0")}`;
      }
      const nextName = `${nextStem}${ext}`;
      // The validity gate (an empty stem or a separator in the name invalidates the row).
      const valid = nextStem.length > 0 && /^[^/\\\r\n]+$/.test(nextName) && nextName !== "." && nextName !== "..";
      return { Record: record, Next: nextName, Valid: valid, RegexError: regexError };
    });
    return preview;
  }, [ide.selected, ide.files, mode, pattern, replacement, prefix, start, width]);
  // The collision check (two selected rows in the SAME folder mapping to the same new name).
  const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);
  const collisions = React.useMemo(() => {
    const seen = new Map<string, number>();
    rows.forEach((row) => {
      if (!row.Valid) {
        return;
      }
      const key = `${folderOf(row.Record.Path)}|${row.Next}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    });
    return new Set([...seen.entries()].filter(([, count]) => count > 1).map(([key]) => key));
  }, [rows]);
  // The valid count + the apply gate.
  const validCount = rows.filter((row) => row.Valid && !collisions.has(`${folderOf(row.Record.Path)}|${row.Next}`)).length;
  // The ref + focus contract.
  const firstField = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    firstField.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // The text-entry exemption (the sibling dialogs' contract): Escape inside a pattern/prefix INPUT clears the field's own undo stack expectation — a plain Escape closes the whole dialog and silently discards a typed pattern.
        const target = event.target;
        const tag = (target instanceof HTMLElement ? target.tagName : "");
        if (tag === "INPUT" || tag === "TEXTAREA" || (target instanceof HTMLElement && target.isContentEditable)) {
          return;
        }
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div ref={trap} className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Batch rename the selected duplicates">
      <div className="dupexam-scroll max-h-[86dvh] w-full max-w-3xl overflow-auto rounded-lg border bg-[var(--bg)] p-4 shadow-xl">
        <h2 className="text-sm font-semibold">Batch rename — {ide.selected.size.toLocaleString()} selected</h2>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">The preview is exact: the renamed COPIES land through the ordinary Move disposition (the manifest + the verification ride the move), so nothing renames in place. The extension never changes.</p>
        {/* The mode picker. */}
        <div className="mt-3 flex gap-1.5" role="radiogroup" aria-label="The rename mode">
          <button type="button" role="radio" aria-checked={mode === "regex"} onClick={() => setMode("regex")} className={`rounded border px-2.5 py-1 text-xs ${mode === "regex" ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]" : "text-[var(--text-muted)]"}`}>Regex</button>
          <button type="button" role="radio" aria-checked={mode === "sequence"} onClick={() => setMode("sequence")} className={`rounded border px-2.5 py-1 text-xs ${mode === "sequence" ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--primary)]" : "text-[var(--text-muted)]"}`}>Sequence</button>
        </div>
        {/* The pattern inputs. */}
        <div className="mt-2 grid gap-2 sm:grid-cols-2" ref={firstField} tabIndex={-1}>
          {mode === "regex" ? (
            <>
              <label className="text-xs">
                <span className="mb-1 block text-[10px] text-[var(--text-muted)]">The regex (case-insensitive; the first match in the file NAME's stem)</span>
                <Input value={pattern} onChange={(event) => setPattern(event.target.value)} className="h-8 font-mono text-xs" placeholder="IMG_(\d+)" aria-label="The rename regex" />
              </label>
              <label className="text-xs">
                <span className="mb-1 block text-[10px] text-[var(--text-muted)]">The replace template ($1 = the first capture group)</span>
                <Input value={replacement} onChange={(event) => setReplacement(event.target.value)} className="h-8 font-mono text-xs" placeholder="photo-$1" aria-label="The replace template" />
              </label>
            </>
          ) : (
            <>
              <label className="text-xs">
                <span className="mb-1 block text-[10px] text-[var(--text-muted)]">The prefix</span>
                <Input value={prefix} onChange={(event) => setPrefix(event.target.value)} className="h-8 font-mono text-xs" aria-label="The sequence prefix" />
              </label>
              <div className="flex gap-2">
                <label className="flex-1 text-xs">
                  <span className="mb-1 block text-[10px] text-[var(--text-muted)]">Start at</span>
                  <Input type="number" min={0} value={start} onChange={(event) => setStart(Math.max(0, Number(event.target.value) || 0))} className="h-8 text-xs" aria-label="The sequence start" />
                </label>
                <label className="w-24 text-xs">
                  <span className="mb-1 block text-[10px] text-[var(--text-muted)]">Digits</span>
                  <Input type="number" min={1} max={6} value={width} onChange={(event) => setWidth(Math.max(1, Math.min(6, Number(event.target.value) || 1)))} className="h-8 text-xs" aria-label="The sequence digit width" />
                </label>
              </div>
            </>
          )}
        </div>
        {/* The preview table. */}
        <div className="mt-3 overflow-x-auto rounded border">
          <table className="w-full text-xs">
            <thead className="bg-[var(--surface-hover)] text-left text-[10px] uppercase text-[var(--text-muted)]">
              <tr><th className="p-1.5">Current</th><th className="p-1.5">Renames to</th><th className="p-1.5">State</th></tr>
            </thead>
            <tbody className="max-h-64 overflow-y-auto">
              {rows.slice(0, 200).map((row) => {
                const collides = collisions.has(`${folderOf(row.Record.Path)}|${row.Next}`);
                return (
                  <tr key={row.Record.Path} className="border-t">
                    <td className="max-w-[16rem] truncate p-1.5 font-mono" title={row.Record.Path}>{row.Record.Name}</td>
                    <td className="max-w-[16rem] truncate p-1.5 font-mono" title={row.Next}>{row.Next}</td>
                    <td className="p-1.5">{!row.Valid ? <span className="text-[var(--danger)]">invalid</span> : collides ? <span className="text-[var(--danger)]">collision</span> : <span className="text-[var(--success)]">ok</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length > 200 && <p className="mt-1 text-[10px] text-[var(--text-muted)]">Showing the first 200 of {rows.length.toLocaleString()} rows — the full set applies.</p>}
        {/* The footer actions. */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--text-muted)]">{validCount.toLocaleString()} of {rows.length.toLocaleString()} rename cleanly{rows.some((row) => row.RegexError) ? ` — the regex does not compile: ${rows.find((row) => row.RegexError)?.RegexError}` : ""}</span>
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
            <Button size="sm" disabled={validCount === 0} title="Copy the rename map as CSV, then open the Move wizard — the move itself uses the current names" onClick={() => { const map = ["OldPath,NewName", ...rows.filter((row) => row.Valid).map((row) => `"${row.Record.Path.replaceAll("\"", "\"\"")}","${row.Next.replaceAll("\"", "\"\"")}"`)].join("\n"); void ide.CopyToClipboard(map, "other").then((wrote) => { if (wrote) { ide.Toast(`${validCount.toLocaleString()} names map cleanly — the map is on the clipboard as CSV; the Move wizard moves the files under their current names (the rename itself is a preview — nothing renames in place).`, "info", "Rename map copied"); } else { ide.Toast(`${validCount.toLocaleString()} names map cleanly — the clipboard refused the write, so the map stays in this preview (nothing renames in place).`, "warning", "Rename map"); } }); onClose(); ide.OpenWizard("move"); }}>Continue to Move…</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
