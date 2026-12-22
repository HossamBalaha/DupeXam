"use client";

/** The menu bar — the IDE-style chrome: a Radix Menubar with eight icon-bearing menus (every item carries a lucide glyph like the IDE), plus the right quick-actions strip — Hint-wrapped icon buttons (Operations, Recovery, Organize, Log, Command palette, Shortcuts, the bottom panel, the sidebar), the theme dropdown, the Settings button and the live roots/selection chips. The shell owns zero logic. */
import { PhaseLabel } from "@/components/dupexam/status-footer";
import * as React from "react";
import { Activity, ArrowDownUp, Ban, BookOpen, Boxes, Check, CheckSquare, CircleStop, Clock, Coffee, Command, Copy, Download, Eraser, FileDown, FlaskConical, FolderInput, FolderOpen, FolderSearch, FolderTree, Github, Grid2x2, History, Images, Info, Keyboard, Layers, LayoutDashboard, LayoutGrid, ListChecks, ListFilter, Map, Menu, Moon, Palette, PanelBottom, PanelLeft, Pause, Play, RotateCcw, Rows2, Ruler, Scale, Settings, Sparkles, Sun, Table2, Target, Trophy, Type, Undo2, UserRound, Wand2, X } from "lucide-react";
import { Menubar, MenubarCheckboxItem, MenubarContent, MenubarItem, MenubarLabel, MenubarMenu, MenubarSeparator, MenubarShortcut, MenubarSub, MenubarSubContent, MenubarSubTrigger, MenubarTrigger, MenuTooltipsProvider } from "@/components/ui/menubar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Hint, HintProvider } from "@/components/dupexam/hint";
import { useIde, useModals, IsScanning } from "@/components/dupexam/ide-state";
import { STRATEGIES, STRATEGY_CATEGORIES, type StrategyCategory } from "@/lib/dupexam/selector";
import { LoadRecentStrategies } from "@/components/dupexam/ide-actions";
import { RequestScanCancel } from "@/components/dupexam/scan-view";
import { AllThemes, FindTheme, ThemeToCssVars } from "@/lib/dupexam/themes";
import { APP_VERSION, PublicAsset } from "@/lib/dupexam/config";
import {EXPORT_FORMATS,  ExportResults, FilteredFiles, type ExportFormat } from "@/lib/dupexam/results";
import { UseString } from "@/lib/dupexam/strings";

/** The project links (the canonical repository and docs homes). */
const LINKS = {
  Repo: "https://github.com/HossamBalaha/DupeXam",
  Docs: "https://dupexam.readthedocs.io/",
  Author: "https://hossambalaha.github.io/",
};

/** The export format list (ONE shared registry — lib/dupexam/results.ts carries it; the menubar and the Results toolbar read the same source). */
const EXPORTS = EXPORT_FORMATS;

/** The menu string accessor — the central STRINGS seam (lib/dupexam/strings.ts) carries the menubar, the sidebar and the dialog titles; a translation replaces the values, not the JSX. */
const UseMenuString = UseString;

/** The per-category icon (every submenu trigger carries one glyph). */
const CATEGORY_ICONS: Record<StrategyCategory, typeof Clock> = { time: Clock, order: History, location: Map, size: Ruler, name: Type, structure: Layers, folders: FolderInput };

/** The hint gate: the Interface setting (hint tooltips) toggles every hover card on the right cluster.
 * The gate reads the html dataset the settings apply-step maintains (data-hints="off") — module-level
 * and stable, never a component created during render. */
function HintGate({ hint, children }: { hint: string; children: React.ReactElement }) {
  // The dataset read (fresh on every render of this component).
  const tooltipsOn = !(typeof document !== "undefined" && document.documentElement.dataset.hints === "off");
  // The wrapped control (with the tooltip) or the bare control.
  return tooltipsOn ? <Hint hint={hint}>{children}</Hint> : <>{children}</>;
}

/** The exported bar component. */
export function DupexamMenuBar() {
  // The state + actions.
  const ide = useIde();
  // The modal host (prompts instead of window.prompt).
  const modals = useModals();
  // The scanning flag (the Scan button contract).
  const scanning = IsScanning(ide.scan);
  // The tab-switch closure.
  const go = (tab: "scan" | "results") => () => ide.SetTab(tab);
  // The external link opener (a named target; nothing opens in-app).
  const openLink = (url: string) => () => window.open(url, "_blank", "noopener,noreferrer");
  // The pattern-select flow (the modal-host prompt; also reachable through the
  // Ctrl+Shift+F chord the Edit menu advertises — page.tsx dispatches the event).
  const selectByPattern = async () => {
    // The pattern prompt (substring or glob token).
    const pattern = await modals.Prompt("Select by pattern", "Select every group member whose name or path matches this pattern (substring or glob):", { placeholder: "copy|backup|*.tmp" });
    if (pattern && pattern.trim()) {
      // SelectByPattern emits its own count toast — the old second card here stacked two
      // notifications for one action.
      ide.SelectByPattern(pattern.trim());
    }
  };
  // The chord bridge (the menubar owns the prompt surface).
  React.useEffect(() => {
    const handler = () => void selectByPattern();
    window.addEventListener("dupexam:select-by-pattern", handler);
    return () => window.removeEventListener("dupexam:select-by-pattern", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the handler reads the stable actions surface only (ide/modals re-bind per render with identical behavior); the pattern prompt itself carries no state.
  }, []);
  // The exportable indices (LAZY — the old memo re-ran the full O(files) filter on every keystroke of the results search box because `ide.filter` changes identity per keystroke; the set is derived only when the Export submenu actually opens).
  const [exportableIndices, setExportableIndices] = React.useState<number[]>([]);
  const refreshExportableIndices = React.useCallback(() => {
    setExportableIndices(ide.selected.size ? [...ide.selected] : FilteredFiles(ide.files, ide.groups, ide.filter));
  }, [ide.selected, ide.files, ide.groups, ide.filter]);
  // The export closure.
  const exportAs = (format: ExportFormat) => () => {
    // The exported indices.
    if (!exportableIndices.length) {
      ide.Toast("Nothing to export — run a scan first.", "warning", "Export");
      return;
    }
    ExportResults(ide.files, exportableIndices, format, new Date().toISOString().slice(0, 10), { Criteria: ide.lastScanCriteria ? { MinSize: ide.lastScanCriteria.MinSize, MaxSize: ide.lastScanCriteria.MaxSize, Exts: ide.lastScanCriteria.Exts, Exclude: ide.lastScanCriteria.Exclude, Includes: ide.lastScanCriteria.Includes, Similar: ide.lastScanCriteria.Similar, ScoreMin: ide.lastScanCriteria.ScoreMin, TimeHorizon: ide.lastScanCriteria.TimeHorizon, VerifyBytes: ide.lastScanCriteria.VerifyBytes } : undefined });
    ide.Toast(`Exported ${exportableIndices.length.toLocaleString()} rows as ${format.toUpperCase()}.`, "success", "Export complete");
  };
  // The active theme + the full theme list (the registry plus the custom entry — one source for the dropdown, the counters and the swatches).
  const themeList = AllThemes();
  const activeTheme = FindTheme(ide.settings.themeId);
  // The tooltip gating (the Interface setting owns every menu trigger hint).
  const menuTip = (text: string): string | undefined => (ide.settings.ui.menuTooltips ? text : undefined);
  // The theme live preview: hovering (or focusing — keyboard parity) a theme entry applies its tokens WITHOUT persisting; a click persists through UpdateSettings; leaving the theme list without a click restores the saved theme immediately (the old preview stuck until the whole menu closed).
  const PreviewThemeHover = (theme: { Id: string; Dark: boolean }) => {
    ThemeToCssVars(FindTheme(theme.Id));
    document.documentElement.classList.toggle("dark", theme.Dark);
  };
  const RestoreThemeFromSettings = () => {
    const saved = FindTheme(ide.settings.themeId);
    ThemeToCssVars(saved);
    // The restore mirrors the PROVIDER's formula exactly (mode "dark" or system-and-OS-dark — NOT the theme's own family): themeId and themeMode are independent settings, so keying the class on saved.Dark left .dark stuck on the opposite of the provider's last apply whenever the two disagreed, and the palette's light/dark toggle then wrote the wrong mode.
    document.documentElement.classList.toggle("dark", ide.settings.themeMode === "dark" || (ide.settings.themeMode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches));
  };
  // The recently-applied strategies (the Selection menu floats them — the five most-used picks skip the category walk).
  const [recentStrategies, setRecentStrategies] = React.useState<string[]>(() => LoadRecentStrategies());
  // The recents refresh on every menu open — through the trigger's onClick AND onFocus (the keyboard path: tabbing onto the trigger focuses it), so both opens refresh.
  // The dynamic Select-all facts (the active strategy names the technique through the tooltip — the old baked label garbled ProtectFolder into "Select all but protect a folder").
  const defaultStrategy = STRATEGIES.find((strategy) => strategy.Id === ide.settings.behavior.defaultStrategy) ?? STRATEGIES.find((strategy) => strategy.Id === "KeepNewest");
  const selectAllLabel = UseMenuString("edit.all");
  const selectAllTitle = `Ticks each group's keeper for the ${defaultStrategy?.Label ?? "strategy"} strategy and selects every other visible member — the crosses are what Move / Trash / Delete act on`;

  return (
    <MenuTooltipsProvider enabled={ide.settings.ui.menuTooltips}>
    <HintProvider>
      <div className="flex h-10 items-center gap-1 border-b bg-[var(--surface)] px-2" data-tutorial="menubar">
        {/* The brand block (the IDE left-edge mark). */}
        <div className="flex shrink-0 items-center gap-2 pr-3">
          <img src={PublicAsset("/logo.svg")} alt="" className="h-5 w-5" aria-hidden="true" />
          <span className="text-sm font-semibold tracking-tight">DupeXam</span>
          <span className="rounded bg-[var(--surface-hover)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">v{APP_VERSION}</span>
        </div>
        {/* The desktop menubar hides below md — the strip clipped at ~320px of menu width with overflow:hidden while the hamburger owns the narrow contract. */}
        <Menubar className="dupexam-menubar-row hidden h-full min-w-0 border-none bg-transparent shadow-none md:flex">
          {/* FILE — roots, scan lifecycle, exports. */}
          <MenubarMenu>
            <MenubarTrigger className="data-[highlighted]:bg-[var(--surface-hover)]" title={menuTip("File menu — roots, scan lifecycle, exports")}>
              File
            </MenubarTrigger>
            <MenubarContent align="start">
              <MenubarItem onSelect={go("scan")}>
                <FolderSearch className="size-4" /> {UseMenuString("file.scanSetup")} <MenubarShortcut>Ctrl+1</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAppWizard()}>
                <Wand2 className="size-4" /> {UseMenuString("file.runWizard")}
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onSelect={() => ide.RunScan()} disabled={scanning || ide.roots.length === 0 || ide.rootLoading !== null} title={ide.rootLoading !== null ? "A folder is still loading — the scan unlocks when it lands" : undefined}>
                <Play className="size-4" /> {UseMenuString("file.scan")} <MenubarShortcut>Ctrl+↵</MenubarShortcut>
              </MenubarItem>
              {scanning && !ide.scan.Paused && <MenubarItem onSelect={() => ide.PauseScan()}><Pause className="size-4" /> {UseMenuString("file.pause")}</MenubarItem>}
              {scanning && ide.scan.Paused && <MenubarItem onSelect={() => ide.ResumeScan()}><Play className="size-4" /> {UseMenuString("file.resume")}</MenubarItem>}
              {scanning && <MenubarSeparator />}
              {scanning && <MenubarItem onSelect={() => RequestScanCancel(ide)}><Ban className="size-4" /> {UseMenuString("file.cancel")}</MenubarItem>}
              <MenubarSeparator />
              <MenubarItem onSelect={() => ide.OpenAux("operations")}>
                <History className="size-4" /> {UseMenuString("file.operations")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAux("recovery")}>
                <RotateCcw className="size-4" /> {UseMenuString("file.recovery")}
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          {/* EDIT — selection operations. */}
          <MenubarMenu>
            <MenubarTrigger className="data-[highlighted]:bg-[var(--surface-hover)]" title={menuTip("Edit menu — selection operations and the filter")}>
              Edit
            </MenubarTrigger>
            <MenubarContent align="start">
              <MenubarItem onSelect={() => void selectByPattern()} disabled={ide.files.length === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.files.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : undefined}>
                <ListFilter className="size-4" /> {UseMenuString("edit.pattern")} <MenubarShortcut>Ctrl+Shift+F</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onSelect={() => ide.SelectCopyish()} disabled={ide.files.length === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.files.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : undefined}>
                <Copy className="size-4" /> {UseMenuString("edit.copyish")}
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onSelect={() => ide.SelectAll()} disabled={ide.files.length === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.files.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : ide.settings.ui.hintTooltips ? selectAllTitle : undefined}>
                <CheckSquare className="size-4" /> {selectAllLabel} <MenubarShortcut>Ctrl+Shift+A</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onSelect={() => ide.InvertSelection()} disabled={ide.files.length === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.files.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : undefined}>
                <ArrowDownUp className="size-4" /> {UseMenuString("edit.invert")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.ClearSelection()} disabled={ide.selected.size === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.selected.size === 0 ? "Nothing is selected — pick rows in the results first" : undefined}>
                <Ban className="size-4" /> {UseMenuString("edit.clear")}
              </MenubarItem>
              <MenubarSeparator />
              {/* The export results submenu (the eight-format exporter's single menu home — the flat block that used to pad the File menu is gone, so the exporter lives in ONE place beside the selection operations that produce its scope). The submenu and every item inside it disable until a scan produced rows; the OPEN refreshes the exportable set lazily (the old eager memo re-ran the full O(files) filter on every keystroke of the results search). */}
              <MenubarSub onOpenChange={(open: boolean) => { if (open) { refreshExportableIndices(); } }}>
                <MenubarSubTrigger disabled={ide.files.length === 0} title={ide.files.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : "Exports the selected members when a selection exists, otherwise every row that passes the current filter"}>
                  <FileDown className="size-4" /> {UseMenuString("file.exports")}
                </MenubarSubTrigger>
                <MenubarSubContent>
                  {EXPORTS.map((format) => (
                    <MenubarItem key={format} onSelect={exportAs(format)} disabled={ide.files.length === 0} title={ide.files.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : ide.selected.size ? `Exports the ${ide.selected.size.toLocaleString()}-member selection (the scope the toolbar's Export menu can switch to all visible rows)` : "Exports every row that passes the current filter"}>
                      <FileDown className="size-4" /> Export {format.toUpperCase()}…
                    </MenubarItem>
                  ))}
                  <MenubarSeparator />
                  {/* The standalone HTML report (self-contained — the data rides inline; opens in any browser with no app and no network). */}
                  <MenubarItem onSelect={() => ide.ExportHtmlReport()} disabled={ide.files.length === 0} title="A standalone interactive HTML report — open it in any browser, offline: the findings, the fold-out member lists and a path filter, all inline">
                    <FileDown className="size-4" /> HTML report…
                  </MenubarItem>
                  {/* The SQLite export (the .sql companion + the .sqlite container). */}
                  <MenubarItem onSelect={() => ide.ExportSqliteBundle()} disabled={ide.files.length === 0} title="The scan metadata as SQL — a .sql file (CREATE TABLE + INSERT for every file, group and root — executes in any SQL client) and the .sqlite container the DB Browser opens">
                    <FileDown className="size-4" /> SQLite export…
                  </MenubarItem>
                </MenubarSubContent>
              </MenubarSub>
              <MenubarSeparator />
              {/* The session snapshot pair (the .dupexam-session export + the loader — the findings, filters and marks reviewable on another machine without re-scanning). */}
              <MenubarItem onSelect={() => ide.ExportSessionSnapshot()} disabled={ide.files.length === 0} title="The scan state, the filters and the selections as a .dupexam-session file — load it on any machine to review the findings without re-scanning">
                <FileDown className="size-4" /> Save session snapshot…
              </MenubarItem>
              <MenubarItem onSelect={() => ide.ImportSessionSnapshot()} title="Load a .dupexam-session file — the findings, the filters and the marks restore onto this boot as a review copy (dispositions stay disabled until the roots are re-granted)">
                <FolderOpen className="size-4" /> Load session snapshot…
              </MenubarItem>
              <MenubarSeparator />
              {/* The signed audit export (the compliance contract — the operations history with a cryptographic signature). */}
              <MenubarItem onSelect={() => ide.ExportSignedAudit()} disabled={ide.operations.length === 0} title={ide.operations.length === 0 ? "The operation history is empty — a signed audit of nothing is not a document" : "The operation history as a signed JSON document — the SHA-256 digest and the ECDSA P-256 signature ride inside; any verifier checks it offline"}>
                <FileDown className="size-4" /> Signed audit export…
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onSelect={() => ide.ResetFilter()} disabled={ide.files.length === 0} title={ide.files.length === 0 ? "Needs a completed scan — there is nothing to filter yet" : "Resets the whole filter state — the query, the size band, the score floor, the extension and the root (the old item only cleared the query text while its label promised the whole filter)"}>
                <Eraser className="size-4" /> {UseMenuString("edit.clearFilter")}
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          {/* SELECTION — keepers and the 21 strategies in category submenus. */}
          <MenubarMenu>
            <MenubarTrigger className="data-[highlighted]:bg-[var(--surface-hover)]" title={menuTip("Selection menu — keepers and the 21 keeper strategies")} onClick={() => setRecentStrategies(LoadRecentStrategies())} onFocus={() => setRecentStrategies(LoadRecentStrategies())}>
              Selection
            </MenubarTrigger>
            <MenubarContent align="start">
              <MenubarItem onSelect={() => ide.OpenAux("strategies")}>
                <Scale className="size-4" /> Open the strategies dialog…
              </MenubarItem>
              <MenubarItem onSelect={() => ide.InvertSelection()} disabled={ide.files.length === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.files.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : undefined}>
                <ArrowDownUp className="size-4" /> {UseMenuString("edit.invert")} <MenubarShortcut>Ctrl+Shift+I</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onSelect={() => ide.SelectAll()} disabled={ide.files.length === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.files.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : ide.settings.ui.hintTooltips ? selectAllTitle : undefined}>
                <CheckSquare className="size-4" /> {selectAllLabel} <MenubarShortcut>Ctrl+Shift+A</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onSelect={() => ide.ClearSelection()} disabled={ide.selected.size === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.selected.size === 0 ? "Nothing is selected — pick rows in the results first" : undefined}>
                <Ban className="size-4" /> {UseMenuString("edit.clear")}
              </MenubarItem>
              <MenubarLabel className="text-[11px] normal-case text-[var(--text-muted)]">
                {ide.keepers.size.toLocaleString()} keepers marked · {ide.selected.size.toLocaleString()} selected
              </MenubarLabel>
              <MenubarSeparator />
              {recentStrategies.length > 0 && (
                <>
                  <MenubarLabel className="text-[10px] uppercase tracking-wide">Recently applied</MenubarLabel>
                  {recentStrategies.map((id) => {
                    // The recent strategy record.
                    const strategy = STRATEGIES.find((entry) => entry.Id === id);
                    if (!strategy) {
                      return null;
                    }
                    return (
                      <MenubarItem key={`recent-${strategy.Id}`} onSelect={() => ide.ApplyStrategy(strategy.Id)} disabled={ide.groups.length === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.groups.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : strategy.Desc}>
                        <Target className="size-4" /> {strategy.Label}
                      </MenubarItem>
                    );
                  })}
                  <MenubarSeparator />
                </>
              )}
              <MenubarLabel className="text-[10px] uppercase tracking-wide">Keep-one strategies ({STRATEGIES.length})</MenubarLabel>
              {STRATEGY_CATEGORIES.map((category) => {
                // The category glyph.
                const Icon = CATEGORY_ICONS[category.Id];
                // The category strategies.
                const entries = STRATEGIES.filter((strategy) => strategy.Category === category.Id);
                return (
                  <MenubarSub key={category.Id}>
                    <MenubarSubTrigger disabled={ide.groups.length === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.groups.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : category.Blurb}>
                      <Icon className="size-4" /> {category.Label} ({entries.length})
                    </MenubarSubTrigger>
                    <MenubarSubContent>
                      {entries.map((strategy) => (
                        <MenubarItem key={strategy.Id} onSelect={() => ide.ApplyStrategy(strategy.Id)} disabled={ide.groups.length === 0 || scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : ide.groups.length === 0 ? "Needs a completed scan — run a scan over the granted roots first" : strategy.Desc}>
                          <Target className="size-4" /> {strategy.Label}
                        </MenubarItem>
 ))}
                    </MenubarSubContent>
                  </MenubarSub>
 );
              })}
            </MenubarContent>
          </MenubarMenu>
          {/* VIEW — layout, tabs, theme. */}
          <MenubarMenu>
            <MenubarTrigger className="data-[highlighted]:bg-[var(--surface-hover)]" title={menuTip("View menu — tabs, panels, theme")}>
              View
            </MenubarTrigger>
            <MenubarContent align="start" onCloseAutoFocus={RestoreThemeFromSettings}>
              <MenubarItem onSelect={go("scan")}>
                <FolderSearch className="size-4" /> {UseMenuString("view.tabScan")}
              </MenubarItem>
              <MenubarItem onSelect={go("results")}>
                <Table2 className="size-4" /> {UseMenuString("view.tabResults")}
              </MenubarItem>
              <MenubarSeparator />
              <MenubarCheckboxItem checked={ide.grouped} onSelect={() => ide.ToggleGrouped()}>
                <Rows2 className="size-4" /> {UseMenuString("view.grouped")}
              </MenubarCheckboxItem>
              <MenubarSub>
                <MenubarSubTrigger>
                  <Grid2x2 className="size-4" /> Results view
                </MenubarSubTrigger>
                <MenubarSubContent>
                  {([
                    { Id: "table", Label: "Table", Icon: Table2 },
                    { Id: "cards", Label: "Group cards", Icon: LayoutGrid },
                    { Id: "gallery", Label: "Thumbnail gallery", Icon: Images },
                    { Id: "wins", Label: "Biggest wins", Icon: Trophy },
                    { Id: "dashboard", Label: "Overview", Icon: LayoutDashboard },
                  ] as const).map((mode) => (
                    <MenubarCheckboxItem key={mode.Id} checked={ide.viewMode === mode.Id} onSelect={() => ide.SetResultsView(mode.Id)}>
                      <mode.Icon className="size-4" /> {mode.Label}
                    </MenubarCheckboxItem>
                  ))}
                </MenubarSubContent>
              </MenubarSub>
              <MenubarSeparator />
              <MenubarCheckboxItem checked={ide.bottomOpen} onSelect={() => ide.ToggleBottom()}>
                <PanelBottom className="size-4" /> {UseMenuString("view.output")} <MenubarShortcut>Ctrl+J</MenubarShortcut>
              </MenubarCheckboxItem>
              <MenubarCheckboxItem checked={ide.sidebarOpen} onSelect={() => ide.ToggleSidebar()}>
                <PanelLeft className="size-4" /> {UseMenuString("view.sidebar")} <MenubarShortcut>Ctrl+B</MenubarShortcut>
              </MenubarCheckboxItem>
              <MenubarSeparator />
              <MenubarCheckboxItem checked={ide.settings.themeMode === "dark"} onSelect={() => ide.UpdateSettings({ themeMode: ide.settings.themeMode === "dark" ? "light" : "dark" })}>
                <Moon className="size-4" /> {UseMenuString("view.dark")} <MenubarShortcut>Alt+T</MenubarShortcut>
              </MenubarCheckboxItem>
              <MenubarSub>
                <MenubarSubTrigger>
                  <Palette className="size-4" /> {UseMenuString("view.theme")} ({themeList.length})
                </MenubarSubTrigger>
                <MenubarSubContent onMouseLeave={RestoreThemeFromSettings} onBlur={(event: React.FocusEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { RestoreThemeFromSettings(); } }}>
                  {themeList.map((theme) => (
                    <MenubarCheckboxItem key={theme.Id} checked={ide.settings.themeId === theme.Id} onMouseEnter={() => PreviewThemeHover(theme)} onFocus={() => PreviewThemeHover(theme)} onSelect={() => ide.UpdateSettings({ themeId: theme.Id })}>
                      {theme.Dark ? <Moon className="size-3.5" /> : <Sun className="size-3.5" />} {theme.Label}
                    </MenubarCheckboxItem>
 ))}
                </MenubarSubContent>
              </MenubarSub>
              <MenubarSeparator />
              <MenubarItem onSelect={() => ide.OpenSettings()}>
                <Settings className="size-4" /> {UseMenuString("view.settings")} <MenubarShortcut>Ctrl+,</MenubarShortcut>
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          {/* TOOLS — the merged dialogs. */}
          <MenubarMenu>
            <MenubarTrigger className="data-[highlighted]:bg-[var(--surface-hover)]" title={menuTip("Tools menu — the workbench dialogs")}>
              Tools
            </MenubarTrigger>
            <MenubarContent align="start">
              <MenubarItem onSelect={() => ide.OpenAux("strategies")}>
                <Scale className="size-4" /> {UseMenuString("tools.strategies")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAux("recovery")}>
                <RotateCcw className="size-4" /> {UseMenuString("tools.recovery")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAux("operations")}>
                <History className="size-4" /> {UseMenuString("tools.operations")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAux("log")}>
                <Activity className="size-4" /> {UseMenuString("tools.log")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAux("treemap")}>
                <Grid2x2 className="size-4" /> {UseMenuString("tools.treemap")}
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onSelect={() => ide.OpenPalette()}>
                <Command className="size-4" /> {UseMenuString("tools.palette")} <MenubarShortcut>Ctrl+K</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAux("shortcuts")}>
                <Keyboard className="size-4" /> {UseMenuString("tools.shortcuts")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.StartTour()}>
                <Sparkles className="size-4" /> {UseMenuString("tools.tour")}
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          {/* ORGANIZE — the Smart File Organizer: ONE entry point (every technique lives in the organizer tab's own picker — the per-technique submenus opened the same surface anyway, and they refused to open without a granted root), the rule builder and the undo. */}
          <MenubarMenu>
            <MenubarTrigger className="data-[highlighted]:bg-[var(--surface-hover)]" title={menuTip("Organize menu — the Smart Organizer tab, the rule builder and the one-click undo")}>
              Organize
            </MenubarTrigger>
            <MenubarContent align="start">
              <MenubarItem onSelect={() => ide.OpenOrganizer()} title="The Smart Organizer tab — eighteen deterministic techniques (type, date, content and pattern clustering) in one picker, each one auto-explaining how it works, what it detects and what the output is; the analysis opens the cluster preview so you see what lands together before anything moves. No granted root needed to open: the tab carries its own grant guidance">
                <Boxes className="size-4" /> The Smart Organizer…
                <MenubarShortcut>Ctrl+3</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenOrganizerPreview()} disabled={!ide.organizerSession} title={ide.organizerSession ? "The cluster preview tab — the last analysis's clusters listed like the Results tab, before anything moves" : "Run an analysis in the Smart Organizer first — the preview renders the clusters it built"}>
                <FolderTree className="size-4" /> Cluster Preview…
                <MenubarShortcut>Ctrl+4</MenubarShortcut>
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onSelect={() => ide.OpenRuleBuilder()} title="The visual rule builder: ordered rules of extensions, substrings, regexes, size bands and true formats — the saved sets run in the organizer's Rule Builder technique">
                <ListFilter className="size-4" /> Rule Builder…
              </MenubarItem>
              <MenubarItem onSelect={() => void ide.UndoLastOrganization()} title="The newest UNRESTORED organizer manifest loads into the recovery dialog — the same preview, remembered-folders and restore-report flow a loaded .recovery file gets; a fully restored organization never replays">
                <Undo2 className="size-4" /> Undo Last Organization
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          {/* WINDOW — layout resets (the IDE Window slot). */}
          <MenubarMenu>
            <MenubarTrigger className="data-[highlighted]:bg-[var(--surface-hover)]" title={menuTip("Window menu — layout toggles and resets")}>
              Window
            </MenubarTrigger>
            <MenubarContent align="start">
              <MenubarCheckboxItem checked={ide.sidebarOpen} onSelect={() => ide.ToggleSidebar()}>
                <PanelLeft className="size-4" /> Sources sidebar
              </MenubarCheckboxItem>
              <MenubarCheckboxItem checked={ide.bottomOpen} onSelect={() => ide.ToggleBottom()}>
                <PanelBottom className="size-4" /> Output panel
              </MenubarCheckboxItem>
              <MenubarSeparator />
              <MenubarItem onSelect={() => window.dispatchEvent(new CustomEvent("dupexam:reset-layout"))}>
                <Grid2x2 className="size-4" /> {UseMenuString("window.reset")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAux("shortcuts")}>
                <Keyboard className="size-4" /> {UseMenuString("tools.shortcuts")}… <MenubarShortcut>?</MenubarShortcut>
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
          {/* HELP. */}
          <MenubarMenu>
            <MenubarTrigger className="data-[highlighted]:bg-[var(--surface-hover)]" title={menuTip("Help menu — tour, docs, about")}>
              Help
            </MenubarTrigger>
            <MenubarContent align="start">
              <MenubarLabel className="text-[10px] uppercase tracking-wide">{UseMenuString("help.gettingStarted")}</MenubarLabel>
              <MenubarItem onSelect={() => ide.OpenAppWizard()}>
                <Wand2 className="size-4" /> {UseMenuString("help.wizard")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.StartTour()}>
                <Sparkles className="size-4" /> {UseMenuString("tools.tour")}
              </MenubarItem>
              {/* The safe rehearsal item: the deterministic test corpus (Help owns it — the Scan tab stays about the user's real roots). */}
              <MenubarItem onSelect={() => ide.OpenAux("corpus")}>
                <FlaskConical className="size-4" /> {UseMenuString("help.corpus")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAux("shortcuts")}>
                <Keyboard className="size-4" /> {UseMenuString("tools.shortcuts")}
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onSelect={openLink(LINKS.Docs)}>
                <BookOpen className="size-4" /> {UseMenuString("help.docs")}
              </MenubarItem>
              <MenubarItem onSelect={openLink(LINKS.Repo)}>
                <Github className="size-4" /> {UseMenuString("help.github")}
              </MenubarItem>
              <MenubarItem onSelect={openLink(`${LINKS.Repo}/releases`)}>
                <Download className="size-4" /> {UseMenuString("help.releases")} (v{APP_VERSION})
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onSelect={() => ide.OpenAux("support")}>
                <Coffee className="size-4" /> Support The Project ☕
              </MenubarItem>
              <MenubarItem onSelect={openLink(LINKS.Author)}>
                <UserRound className="size-4" /> {UseMenuString("help.author")}
              </MenubarItem>
              <MenubarItem onSelect={() => ide.OpenAux("about")}>
                <Info className="size-4" /> {UseMenuString("help.about")}
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>
        {/* ─── The mobile hamburger (the same menus in a dropdown — the narrow-screen contract). The quick menu carries the CRITICAL menubar items too (scan lifecycle + Export results): the desktop Menubar hides below md and a phone without these entries could not pause, cancel or export a scan at all. */}
        <div className="ml-auto flex items-center gap-0.5 md:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)]" aria-label="Open the quick menu">
              <Menu className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Scan</DropdownMenuLabel>
              {/* The disabled-gate tooltip bridge (the dropdown items disable pointer events, so a native title never shows — the same span wrapper the Menubar items use). */}
              <DropdownMenuItem className="gap-2 [&>[data-slot=dropdown-tip]]:pointer-events-auto" onSelect={() => ide.RunScan()} disabled={scanning || ide.roots.length === 0 || ide.rootLoading !== null}>
                <span className="contents" data-slot="dropdown-tip" title={ide.rootLoading !== null ? "A folder is still loading — the scan unlocks when it lands" : undefined}>
                  <Play className="size-3.5 shrink-0" /> Scan the granted roots
                </span>
              </DropdownMenuItem>
              {scanning && !ide.scan.Paused ? (
                <DropdownMenuItem className="gap-2" onSelect={() => ide.PauseScan()}>
                  <Pause className="size-3.5 shrink-0" /> Pause the scan
                </DropdownMenuItem>
              ) : null}
              {scanning && ide.scan.Paused ? (
                <DropdownMenuItem className="gap-2" onSelect={() => ide.ResumeScan()}>
                  <Play className="size-3.5 shrink-0" /> Resume the paused scan
                </DropdownMenuItem>
              ) : null}
              {scanning ? (
                <DropdownMenuItem className="gap-2" onSelect={() => void RequestScanCancel(ide)}>
                  <CircleStop className="size-3.5 shrink-0" /> Cancel the scan…
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem className="gap-2" onSelect={() => ide.SetTab("results")} disabled={ide.files.length === 0}>
                <Table2 className="size-3.5 shrink-0" /> Results tab
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.SetTab("scan")}>
                <FolderSearch className="size-3.5 shrink-0" /> Scan tab
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Results</DropdownMenuLabel>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenAux("operations")}>
                <History className="size-3.5 shrink-0" /> Operation history…
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenAux("recovery")}>
                <RotateCcw className="size-3.5 shrink-0" /> Recovery…
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenAux("strategies")}>
                <Scale className="size-3.5 shrink-0" /> Strategies…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Organize</DropdownMenuLabel>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenOrganizer()}>
                <Boxes className="size-3.5 shrink-0" /> The Smart Organizer…
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenOrganizerPreview()} disabled={!ide.organizerSession}>
                <FolderTree className="size-3.5 shrink-0" /> Cluster preview…
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenRuleBuilder()}>
                <ListChecks className="size-3.5 shrink-0" /> Rule builder…
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => void ide.UndoLastOrganization()}>
                <Undo2 className="size-3.5 shrink-0" /> Undo the last organization
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenAux("log")}>
                <Activity className="size-3.5 shrink-0" /> Log…
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenAux("treemap")}>
                <Grid2x2 className="size-3.5 shrink-0" /> Wasted by folder…
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => { ide.SetTab("results"); ide.Toast("The export formats live on the Results toolbar's Export menu.", "info", "Export results"); }} disabled={ide.files.length === 0}>
                <FileDown className="size-3.5 shrink-0" /> Export results…
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Window</DropdownMenuLabel>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.TogglePalette()}>
                <Command className="size-3.5 shrink-0" /> Command palette
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenAux("shortcuts")}>
                <Keyboard className="size-3.5 shrink-0" /> Keyboard shortcuts
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.ToggleBottom()}>
                <PanelBottom className="size-3.5 shrink-0" /> Toggle the output panel
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.ToggleSidebar()}>
                <PanelLeft className="size-3.5 shrink-0" /> Toggle the sources sidebar
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.UpdateSettings({ themeMode: ide.settings.themeMode === "dark" ? "light" : "dark" })}>
                <Moon className="size-3.5 shrink-0" /> Toggle dark mode
              </DropdownMenuItem>
              <DropdownMenuItem className="gap-2" onSelect={() => ide.OpenSettings()}>
                <Settings className="size-3.5 shrink-0" /> Settings…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {/* ─── The right quick-actions strip (the IDE contract: Hint-wrapped icon buttons, the theme dropdown, the Settings button and the live chips) ─── */}
        <div className="ml-auto hidden items-center gap-0.5 md:flex">
          {/* The Scan button: real roots only, disabled mid-scan like an IDE's Compile button. */}
          <HintGate hint={scanning ? `A scan is already running (${ide.scan.Phase})` : ide.roots.length === 0 ? "Grant a folder root first (File ▸ Scan setup)" : `Scan ${ide.roots.length} granted root${ide.roots.length === 1 ? "" : "s"}`}>
            <button type="button" onClick={() => ide.RunScan()} disabled={scanning || ide.roots.length === 0 || ide.rootLoading !== null} aria-label="Scan the granted roots" aria-keyshortcuts="Control+Enter" title={ide.rootLoading !== null ? "A folder is still loading — the scan unlocks when it lands" : undefined} className="flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[var(--success)] hover:bg-[var(--surface-hover)] disabled:opacity-40">
              <Play className="size-3.5" />
              <span className="hidden font-mono text-[9px] sm:inline">{scanning ? PhaseLabel(ide.scan.Phase) : "Scan"}</span>
            </button>
          </HintGate>
          {/* The operations-history quick button. */}
          <HintGate hint="Operation history — every move, trash, delete and restore">
            <button type="button" onClick={() => ide.OpenAux("operations")} aria-label="Operation history" className="hidden size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] md:flex">
              <History className="size-4" />
            </button>
          </HintGate>
          {/* The recovery quick button. */}
          <HintGate hint="Recovery — load a manifest and restore a move">
            <button type="button" onClick={() => ide.OpenAux("recovery")} aria-label="Recovery" className="hidden size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] md:flex">
              <RotateCcw className="size-4" />
            </button>
          </HintGate>
          {/* The Smart Organizer quick button. */}
          <HintGate hint="The Smart Organizer — cluster a chaotic folder by type, date, content or pattern">
            <button type="button" onClick={() => ide.OpenOrganizer()} aria-label="The Smart Organizer" className="hidden size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] md:flex">
              <Boxes className="size-4" />
            </button>
          </HintGate>
          {/* The strategies quick button. */}
          <HintGate hint="The 21 keep-one strategies">
            <button type="button" onClick={() => ide.OpenAux("strategies")} aria-label="Strategies" className="hidden size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] md:flex">
              <Scale className="size-4" />
            </button>
          </HintGate>
          {/* The log quick button. */}
          <HintGate hint="The operation log (live tail)">
            <button type="button" onClick={() => ide.OpenAux("log")} aria-label="Log" className="hidden size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] md:flex">
              <Activity className="size-4" />
            </button>
          </HintGate>
          {/* The command palette button. */}
          <HintGate hint="Command palette (Ctrl+K)">
            <button type="button" onClick={() => ide.TogglePalette()} aria-label="Command palette" aria-keyshortcuts="Control+K" className="flex size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)]">
              <Command className="size-4" />
            </button>
          </HintGate>
          {/* The shortcuts button. */}
          <HintGate hint="Keyboard shortcuts (?)">
            <button type="button" onClick={() => ide.OpenAux("shortcuts")} aria-label="Keyboard shortcuts" className="hidden size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] md:flex">
              <Keyboard className="size-4" />
            </button>
          </HintGate>
          {/* The bottom-panel button. */}
          <HintGate hint="Toggle the output panel (Ctrl+J)">
            <button type="button" onClick={() => ide.ToggleBottom()} aria-label="Toggle the output panel" aria-keyshortcuts="Control+J" className="hidden size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] md:flex">
              <PanelBottom className="size-4" />
            </button>
          </HintGate>
          {/* The sidebar button. */}
          <HintGate hint="Toggle the sources sidebar (Ctrl+B)">
            <button type="button" onClick={() => ide.ToggleSidebar()} aria-label="Toggle the sources sidebar" aria-keyshortcuts="Control+B" className="hidden size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)] md:flex">
              <PanelLeft className="size-4" />
            </button>
          </HintGate>
          {/* The theme dropdown (the family submenus are DROPDOWN submenus — the menubar-context subcomponents crash inside a dropdown). */}
          <DropdownMenu>
            <HintGate hint={`Theme: ${activeTheme.Label}`}>
              <DropdownMenuTrigger className="flex size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)]" aria-label="Pick a theme">
                <Palette className="size-4" />
              </DropdownMenuTrigger>
            </HintGate>
            <DropdownMenuContent align="end" className="w-52" onCloseAutoFocus={RestoreThemeFromSettings}>
              <DropdownMenuLabel>Theme ({themeList.length})</DropdownMenuLabel>
              {(["light", "dark"] as const).map((family) => (
                <DropdownMenuSub key={family}>
                  <DropdownMenuSubTrigger aria-label={family === "light" ? "Light family themes" : "Dark family themes"}>{family === "light" ? "Light family" : "Dark family"}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent onMouseLeave={RestoreThemeFromSettings} onBlur={(event: React.FocusEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { RestoreThemeFromSettings(); } }}>
                    {/* The hover OR FOCUS preview per item (keyboard parity with the View ▸ Theme submenu — a keyboard user once had to commit blind to see a palette); the active theme carries the same visual state the menubar's checkbox shows. */}
                    {themeList.filter((theme) => theme.Dark === (family === "dark")).map((theme) => (
                      <DropdownMenuCheckboxItem key={theme.Id} checked={ide.settings.themeId === theme.Id} onMouseEnter={() => PreviewThemeHover(theme)} onFocus={() => PreviewThemeHover(theme)} onSelect={() => ide.UpdateSettings({ themeId: theme.Id })} className={`gap-2 ${ide.settings.themeId === theme.Id ? "font-semibold text-[var(--primary)]" : ""}`}>
                        {theme.Dark ? <Moon className="size-3.5 shrink-0" /> : <Sun className="size-3.5 shrink-0" />}
                        <span className="flex-1 truncate">{theme.Label}</span>
                        <span className="size-3 shrink-0 rounded-full border" style={{ background: theme.Primary }} aria-hidden="true" />
                      </DropdownMenuCheckboxItem>
 ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
 ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="gap-2 text-[var(--primary)]" onSelect={() => ide.OpenSettings()}>
                <Settings className="size-3.5 shrink-0" />
                <span className="flex-1 truncate">More settings…</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {/* The settings button (the gear). */}
          <HintGate hint="Settings (Ctrl+,)">
            <button type="button" onClick={() => ide.OpenSettings()} aria-label="Settings" aria-keyshortcuts="Control+," className="flex size-7 items-center justify-center rounded-md hover:bg-[var(--surface-hover)]">
              <Settings className="size-4" />
            </button>
          </HintGate>
          {/* The live roots chip (the IDE contract). */}
          <HintGate hint={`Granted roots: ${ide.roots.length} (${ide.roots.map((root) => root.Name).join(", ") || "none yet"})`}>
            <span className="ml-1 hidden max-w-40 items-center gap-1 rounded-md bg-[var(--surface-hover)] px-2 py-0.5 text-[10px] text-[var(--text-muted)] md:flex">
              <FolderInput className="size-3 shrink-0" />
              <span className="truncate">{ide.roots.length} root{ide.roots.length === 1 ? "" : "s"}</span>
            </span>
          </HintGate>
          {/* The live selection + keeper chip (the tick/cross model: cross = selected for disposal, check = keeper). */}
          <HintGate hint={`Selected for disposal: ${ide.selected.size.toLocaleString()} · keepers ticked: ${ide.keepers.size.toLocaleString()}`}>
            <span className="ml-1 hidden items-center gap-1 rounded-md bg-[var(--surface-hover)] px-2 py-0.5 text-[10px] text-[var(--text-muted)] lg:flex">
              <X className="size-3 shrink-0 text-[var(--danger)]" aria-hidden="true" />
              <span className="truncate">{ide.selected.size.toLocaleString()} sel</span>
              <Check className="size-3 shrink-0 text-[var(--success)]" aria-hidden="true" />
              <span className="truncate">{ide.keepers.size.toLocaleString()} kept</span>
            </span>
          </HintGate>
        </div>
      </div>
    </HintProvider>
    </MenuTooltipsProvider>
  );
}
