"use client";

/** The command palette — Ctrl+K overlay with fuzzy-matched commands over the tab/dialog model. Listbox semantics (role, aria-selected, the active item scrolls into view under keyboard navigation) and every reachable surface has a command. */
import * as React from "react";
import { useIde, IsScanning } from "@/components/dupexam/ide-state";
import { RequestScanCancel } from "@/components/dupexam/scan-view";
import { STRATEGIES } from "@/lib/dupexam/selector";
import { AllThemes } from "@/lib/dupexam/themes";

/** The recent-commands storage key. */
const RECENT_COMMANDS_KEY = "dupexam.palette.recent";

/** Read the recently-run command ids (most-recent first, capped at 8). */
function LoadRecentCommands(): string[] {
  // The guarded read.
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_COMMANDS_KEY) ?? "[]") as string[];
    return Array.isArray(raw) ? raw.filter((id) => typeof id === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

/** Record a run command id at the head of the recents (returns the new list). */
function PushRecentCommand(id: string): string[] {
  // The guarded write.
  const next = [id, ...LoadRecentCommands().filter((entry) => entry !== id)].slice(0, 8);
  try {
    localStorage.setItem(RECENT_COMMANDS_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable — the recents stay session-only.
  }
  return next;
}

/** One palette command. */
interface Command {
  /** The command id. */
  id: string;
  /** The display label. */
  label: string;
  /** The group label. */
  group: string;
  /** The execution. */
  run(): void;
  /** Optional: the running-scan lock (the command renders dimmed and refuses to run while a scan is live — the same guard the action layer carries, shown instead of surprised). */
  disabledWhileScanning?: boolean;
}

/** The focus-mode class flipper (one definition — the shell's Alt+F chord and this palette share it). */
export function ToggleFocusMode(): void {
  // The class toggle (the CSS hides the sidebar, the output panel and the status footer).
  document.documentElement.classList.toggle("dupexam-focus-mode");
}

/** The exported palette. */
export function CommandPalette() {
  // The state + actions.
  const ide = useIde();
  // The query.
  const [query, setQuery] = React.useState("");
  // The selected index.
  const [active, setActive] = React.useState(0);
  // The input ref.
  const input = React.useRef<HTMLInputElement>(null);
  // The active item ref (keyboard navigation scrolls it into view).
  const activeItem = React.useRef<HTMLButtonElement>(null);
  // The previously-focused element (restored when the palette closes).
  const previouslyFocused = React.useRef<HTMLElement | null>(null);
  // The live-context ref (the commands memo intentionally does NOT depend on the whole context — the commands that read LIVE state (the groups, the current theme set) read it through this ref, refreshed every render, so a run after a scan finds the groups and a custom theme created in Settings appears in the Themes group without rebuilding the list per render).
  const ideRef = React.useRef(ide);
  ideRef.current = ide;
  // The command list (memoized).
  const commands = React.useMemo<Command[]>(() => {
    // The tab commands (the organizer surfaces open on demand — the closable tabs the palette may re-open).
    const tabs: { tab: "scan" | "results" | "organizer" | "organizer-preview"; label: string }[] = [
      { tab: "scan", label: "Go to the Scan tab" },
      { tab: "results", label: "Go to the Results tab" },
      { tab: "organizer", label: "The Smart Organizer tab" },
      { tab: "organizer-preview", label: "The cluster preview tab" },
    ];
    const list: Command[] = [
 ...tabs.map((entry) => ({ id: `tab.${entry.tab}`, label: entry.label, group: "Navigate", run: () => { if (entry.tab === "organizer") { ideRef.current.OpenOrganizer(); } else if (entry.tab === "organizer-preview") { ideRef.current.OpenOrganizerPreview(); } else { ideRef.current.SetTab(entry.tab); } } })),
      { id: "scan.run", label: "Run a scan on the granted roots", group: "Scan", disabledWhileScanning: true, run: () => ideRef.current.RunScan() },
      { id: "scan.pause", label: "Pause the running scan", group: "Scan", disabledWhileScanning: true, run: () => ideRef.current.PauseScan() },
      { id: "scan.resume", label: "Resume the paused scan", group: "Scan", disabledWhileScanning: true, run: () => ideRef.current.ResumeScan() },
      { id: "scan.cancel", label: "Cancel the running scan", group: "Scan", disabledWhileScanning: true, run: () => RequestScanCancel(ideRef.current) },
      { id: "view.grouped", label: "Toggle grouped / flat results", group: "View", run: () => ideRef.current.ToggleGrouped() },
      ...([
        { id: "table", label: "Results view: Table (the virtualized rows)" },
        { id: "cards", label: "Results view: Group cards" },
        { id: "gallery", label: "Results view: Thumbnail gallery" },
        { id: "wins", label: "Results view: Biggest wins" },
        { id: "dashboard", label: "Results view: Overview" },
      ] as const).map((mode) => ({ id: `view.results.${mode.id}`, label: mode.label, group: "View", run: () => ide.SetResultsView(mode.id) })),
      { id: "view.treemap", label: "Open the wasted-by-folder tree map", group: "View", run: () => ide.OpenAux("treemap") },
      { id: "panel.bottom", label: "Toggle the output panel", group: "View", run: () => ide.ToggleBottom() },
      { id: "panel.sidebar", label: "Toggle the sources sidebar", group: "View", run: () => ide.ToggleSidebar() },
      { id: "organizer.open", label: "Open the Smart Organizer tab", group: "Organize", run: () => ideRef.current.OpenOrganizer() },
      { id: "organizer.preview", label: "Open the cluster preview (the last analysis)", group: "Organize", run: () => ideRef.current.OpenOrganizerPreview() },
      { id: "organizer.rulebuilder", label: "Open the visual rule builder", group: "Organize", run: () => ide.OpenRuleBuilder() },
      { id: "organizer.undo", label: "Undo the last organization (the recovery dialog flow)", group: "Organize", run: () => void ide.UndoLastOrganization() },
      { id: "dialog.strategies", label: "Open the strategies dialog", group: "Dialogs", run: () => ide.OpenAux("strategies") },
      { id: "dialog.recovery", label: "Open the recovery dialog", group: "Dialogs", run: () => ide.OpenAux("recovery") },
      { id: "dialog.operations", label: "Open the operation history", group: "Dialogs", run: () => ide.OpenAux("operations") },
      { id: "dialog.log", label: "Open the log dialog", group: "Dialogs", run: () => ide.OpenAux("log") },
      { id: "app.settings", label: "Open settings", group: "App", run: () => ide.OpenSettings() },
      { id: "app.shortcuts", label: "Show keyboard shortcuts", group: "App", run: () => ide.OpenAux("shortcuts") },
      { id: "app.about", label: "About DupeXam", group: "App", run: () => ide.OpenAux("about") },
      { id: "app.support", label: "Support the project (the coffee QR)", group: "App", run: () => ide.OpenAux("support") },
      { id: "view.biggest-group", label: "Open the biggest group's detail card", group: "View", disabledWhileScanning: true, run: () => { const groups = ideRef.current.groups; if (groups.length === 0) { ideRef.current.Toast("No groups yet — run a scan first.", "info", "Biggest group"); return; } const biggest = groups.reduce((best, group) => (group.Wasted > best.Wasted ? group : best), groups[0]); ideRef.current.SetTab("results"); ideRef.current.SetGroupDetail(biggest.GroupIdx); } },
      { id: "app.wizard", label: "Run the app wizard", group: "Help", run: () => ide.OpenAppWizard() },
      { id: "app.tour", label: "Show the guided tour", group: "Help", run: () => ide.StartTour() },
      { id: "app.corpus", label: "Rehearse safely with the test corpus", group: "Help", run: () => ide.OpenAux("corpus") },
      { id: "app.docs", label: "Open the documentation", group: "Help", run: () => window.open("https://dupexam.readthedocs.io/", "_blank", "noopener,noreferrer") },
      { id: "app.github", label: "View the GitHub repository", group: "Help", run: () => window.open("https://github.com/HossamBalaha/DupeXam", "_blank", "noopener,noreferrer") },
      { id: "app.dark", label: "Toggle light / dark mode", group: "App", run: () => ide.UpdateSettings({ themeMode: (document.documentElement.classList.contains("dark") ? "light" : "dark") }) },
      { id: "selection.all", label: "Select all but the keepers (the active strategy)", group: "Selection", disabledWhileScanning: true, run: () => ide.SelectAll() },
      { id: "selection.invert", label: "Invert selection", group: "Selection", disabledWhileScanning: true, run: () => ide.InvertSelection() },
      { id: "selection.clear", label: "Clear selection", group: "Selection", disabledWhileScanning: true, run: () => ide.ClearSelection() },
      { id: "selection.copyish", label: "Select copy-ish names", group: "Selection", disabledWhileScanning: true, run: () => ide.SelectCopyish() },
      { id: "selection.undo", label: "Undo the last selection change", group: "Selection", run: () => ide.UndoSelection() },
      { id: "filter.reset", label: "Reset the results filter", group: "Selection", run: () => ide.ResetFilter() },
      { id: "view.focus", label: "Toggle focus mode (hide sidebar, panel, footer)", group: "View", run: () => ToggleFocusMode() },
      // The results-read mode (the screen-reader announcements over the focused rows).
      { id: "view.srmode", label: "Toggle screen-reader mode (announce the focused rows)", group: "View", run: () => { const event = new CustomEvent("dupexam:toggle-sr-mode"); window.dispatchEvent(event); } },
      // The standalone exports (HTML report, SQLite, signed audit, session snapshots).
      { id: "data.report.html", label: "Export the standalone HTML report", group: "Data", run: () => ide.ExportHtmlReport() },
      { id: "data.export.sqlite", label: "Export the scan metadata as SQLite (SQL + container)", group: "Data", run: () => ide.ExportSqliteBundle() },
      { id: "data.audit.signed", label: "Export the signed audit (the operations history + signature)", group: "Data", run: () => ide.ExportSignedAudit() },
      { id: "data.session.save", label: "Save the session snapshot (.dupexam-session)", group: "Data", run: () => ide.ExportSessionSnapshot() },
      { id: "data.session.load", label: "Load a session snapshot", group: "Data", run: () => ide.ImportSessionSnapshot() },
      { id: "data.clipboard.clear", label: "Clear the clipboard history", group: "Data", run: () => ide.ClearClipboard() },
      { id: "data.operations.export", label: "Export the operation history as CSV", group: "Data", run: () => ide.ExportOperationsCsv() },
      // The scan presets (every saved preset is a palette command — "Run saved scan …"). A preset rewrites the criteria + runs the scan — the mid-scan lock the criteria fields carry applies here too.
 ...ide.presets.map((preset) => ({ id: `preset.${preset.Id}`, label: `Run saved scan “${preset.Label}”`, group: "Scan presets", disabledWhileScanning: true, run: () => { ide.ApplyPreset(preset.Id); ide.RunScan(); } })),
 ...STRATEGIES.map((strategy) => ({ id: `strategy.${strategy.Id}`, label: `Strategy: ${strategy.Label} (${strategy.Category === "time" ? "by time" : strategy.Category === "order" ? "scan order" : strategy.Category === "location" ? "by location" : strategy.Category === "size" ? "by size" : strategy.Category === "name" ? "by name" : strategy.Category === "structure" ? "by nesting" : "folder-aware"})`, group: "Strategies", disabledWhileScanning: true, run: () => ide.ApplyStrategy(strategy.Id) })),
 ...AllThemes().map((theme) => ({ id: `theme.${theme.Id}`, label: `Theme: ${theme.Label}`, group: "Themes", run: () => ide.UpdateSettings({ themeId: theme.Id }) })),
    ];
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the list reads presets + the stable action map (re-bound per render but identical in behavior); the settings object rides the deps so a custom theme saved in Settings joins the Themes group without rebuilding the list every render.
  }, [ide.presets, ide.settings]);
  // The recently-run command ids (the empty palette floats them first — the power-user loop).
  const [recents, setRecents] = React.useState<string[]>(() => LoadRecentCommands());
  // The filtered commands (FUZZY subsequence scoring with recents floated on an empty query, capped at 24).
  const filtered = React.useMemo(() => {
    // The query filter (subsequence match with a simple score: consecutive-character runs and earlier matches score higher).
    const lower = query.trim().toLowerCase();
    if (!lower) {
      const recentFirst = [...recents.map((id) => commands.find((command) => command.id === id)).filter((command): command is Command => Boolean(command)), ...commands.filter((command) => !recents.includes(command.id))];
      return recentFirst.slice(0, 24);
    }
    const scored = commands.flatMap((command) => {
      const label = command.label.toLowerCase();
      let score = 0;
      let cursor = 0;
      let run = 0;
      for (const character of lower) {
        const found = label.indexOf(character, cursor);
        if (found < 0) {
          return [];
        }
        run = found === cursor ? run + 1 : 0;
        score += 1 + run + (found === 0 ? 3 : 0);
        cursor = found + 1;
      }
      return [{ command, score }];
    });
    return scored.sort((a, b) => b.score - a.score).slice(0, 24).map((entry) => entry.command);
  }, [commands, query, recents]);
  // The reset on open.
  React.useEffect(() => {
    // The fresh query + focus when the palette opens; the PREVIOUS focus is remembered and restored on close (a closed overlay returns the caret to where the user was).
    if (ide.paletteOpen) {
      previouslyFocused.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setQuery("");
      setActive(0);
      requestAnimationFrame(() => input.current?.focus());
    } else {
      previouslyFocused.current?.focus?.();
    }
  }, [ide.paletteOpen]);
  // The active-item scroll (keyboard navigation keeps the highlighted row in view).
  React.useEffect(() => {
    if (ide.paletteOpen) {
      activeItem.current?.scrollIntoView({ block: "nearest" });
    }
  }, [active, ide.paletteOpen]);
  // The running-scan lock (the guarded command groups render dimmed and refuse to run — the same lock the menubar and the strategies dialog carry).
  const scanning = IsScanning(ide.scan);
  // The run closure (the close lands AFTER the command ran — a command that opens another
  // overlay must not have that overlay instantly closed by this palette's own dismiss). A locked command never runs and never closes the palette.
  const run = (command: Command) => {
    // The mid-scan lock (the guarded commands stay visible but refuse — the label already says the scan owns the surface).
    if (command.disabledWhileScanning && scanning) {
      return;
    }
    // The execution first.
    command.run();
    // The recent-command memory (the next empty-query palette floats it).
    setRecents(PushRecentCommand(command.id));
    // The palette close second.
    ide.ClosePalette();
  };
  // The keyboard navigation.
  const onKeyDown = (event: React.KeyboardEvent) => {
    // The focus trap (Tab cycles through the options and back to the input — focus used to escape behind the modal overlay into the blocked page).
    if (event.key === "Tab") {
      event.preventDefault();
      if (filtered.length > 0) {
        setActive((prev) => (event.shiftKey ? Math.max(0, prev - 1) : Math.min(filtered.length - 1, prev + 1)));
      }
      return;
    }
    // The arrow navigation (the empty-list guard: with zero matches the old Math.min(-1, 1) produced an out-of-range -1 that desynced aria-activedescendant until the query changed).
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (filtered.length > 0) {
        setActive((prev) => Math.min(filtered.length - 1, prev + 1));
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (filtered.length > 0) {
        setActive((prev) => Math.max(0, prev - 1));
      }
    } else if (event.key === "Home") {
      // The WAI-ARIA combobox pattern's Home/End (first/last option — End once scrolled the page behind the overlay).
      event.preventDefault();
      if (filtered.length > 0) {
        setActive(0);
      }
    } else if (event.key === "End") {
      event.preventDefault();
      if (filtered.length > 0) {
        setActive(filtered.length - 1);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      const command = filtered[active];
      if (command) {
        run(command);
      }
    } else if (event.key === "Escape") {
      ide.ClosePalette();
    }
  };
  if (!ide.paletteOpen) {
    return null;
  }
  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-black/40 pt-24" onClick={() => ide.ClosePalette()} role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="w-[560px] max-w-[92vw] overflow-hidden rounded-lg border bg-[var(--surface)] shadow-xl" onClick={(event) => event.stopPropagation()}>
        {/* The query input. */}
        <input ref={input} value={query} onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={onKeyDown} placeholder="Type a command…" className="w-full border-b bg-transparent px-4 py-3 text-sm outline-none" aria-label="Command query" aria-controls="command-palette-list" role="combobox" aria-expanded="true" aria-haspopup="listbox" aria-activedescendant={filtered[active] ? `command-palette-option-${filtered[active].id}` : undefined} />
        {/* The results list (listbox semantics: options carry aria-selected; the active item scrolls into view). */}
        <div className="dupexam-scroll max-h-80" role="listbox" id="command-palette-list" aria-label="Matching commands" onKeyDown={(event) => { if (event.key === "Tab") { event.preventDefault(); input.current?.focus(); } }}>
          {filtered.map((command, i) => {
            // The mid-scan lock (the guarded commands render dimmed with the locked title).
            const locked = command.disabledWhileScanning === true && scanning;
            return (
            <button key={command.id} id={`command-palette-option-${command.id}`} type="button" ref={i === active ? activeItem : undefined} role="option" aria-selected={i === active} aria-disabled={locked} onClick={() => run(command)} onMouseEnter={() => setActive(i)} title={locked ? "Locked while a scan runs — cancel or pause the scan first" : undefined} className={`flex w-full items-start gap-3 px-4 py-2 text-left text-sm ${locked ? "cursor-not-allowed opacity-40" : ""} ${i === active && !locked ? "bg-[var(--surface-hover)]" : !locked ? "hover:bg-[var(--surface-hover)]" : ""}`}>
              <span className="w-20 shrink-0 text-[10px] font-medium uppercase leading-5 tracking-wide text-[var(--text-muted)]">{command.group}</span>
              <span className="min-w-0 flex-1">{command.label}</span>
              {i === active && <span className="shrink-0 text-[10px] leading-5 text-[var(--text-muted)]">{locked ? "🔒" : "↵"}</span>}
            </button>
            );
          })}
          {/* The empty state. */}
          {filtered.length === 0 && <div className="px-4 py-6 text-center text-sm text-[var(--text-muted)]">No commands match “{query}”.</div>}
        </div>
      </div>
    </div>
 );
}
