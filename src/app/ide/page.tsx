"use client";

/** The IDE shell — the IDE architecture restyled for DupeXam: a Radix menubar, a resizable left sidebar (scan roots and criteria), the center workspace (the Scan / Results tabs plus the closable Smart Organizer and cluster-preview tabs), a bottom output panel (Log / Operations), a status bar, the command palette, the settings dialog, the merged auxiliary modals and the disposition wizards. The shell owns no domain logic — everything lives in ide-state. */
import * as React from "react";
import { ListTree, Table2, ScanSearch, X, CheckSquare, ArrowDownUp, Eraser, ClipboardCopy, Command, Settings, FolderPlus, CircleCheck, CircleStop, LogOut, Boxes, FolderTree } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { IdeProvider, useIde, IsScanning } from "@/components/dupexam/ide-state";
import { DupexamMenuBar } from "@/components/dupexam/menu-bar";
import { StatusFooter } from "@/components/dupexam/status-footer";
import { ScanView, ScanSurface, GrantDrop, ScanProgressMirror } from "@/components/dupexam/scan-view";
import { ResultsView } from "@/components/dupexam/results-view";
import { LogView } from "@/components/dupexam/panels";
import { OperationsDialogBody } from "@/components/dupexam/dialogs";
import { CommandPalette, ToggleFocusMode } from "@/components/dupexam/command-palette";
import { AllThemes } from "@/lib/dupexam/themes";
import { SettingsDialog } from "@/components/dupexam/settings-dialog";
import { AboutDialog, AuxDialogs, ShortcutsDialog, SupportDialog, ToastStack, WizardDialog } from "@/components/dupexam/dialogs";
import { AppWizard } from "@/components/dupexam/app-wizard";
import { GuidedTour } from "@/components/dupexam/guided-tour";
import { WorkspaceWelcome } from "@/components/dupexam/workspace-welcome";
import { OrganizerTabBody, OrganizerPreviewTabBody } from "@/components/dupexam/organizer-dialog";
import { StyledTooltips } from "@/components/dupexam/styled-tooltips";
import { LAYOUT_KEYS, TOUR_SEEN_KEY } from "@/lib/dupexam/config";
import { useLiveScanStats } from "@/lib/dupexam/scan-stats";
import { FormatBytes, FormatDurationMs } from "@/lib/dupexam/utils";

/** The layout snapshot the shell persists (one writer, surfaced failures). */
interface LayoutSnapshot {
  sidebarWidth: number;
  bottomHeight: number;
  tab: "scan" | "results";
  bottomOpen: boolean;
}

/** The narrow-viewport breakpoint: below this width the sidebar renders as an overlay drawer (a fixed 300-380px sidebar beside a ~375px viewport leaves the workspace nothing — the drawer covers the workspace while open instead of squeezing it). */
const NARROW_VIEWPORT_PX = 768;

/** The narrow-viewport probe hook (SSR-safe: false on the server, the listener keeps it live). */
function UseNarrowViewport(): boolean {
  const [narrow, setNarrow] = React.useState(false);
  React.useEffect(() => {
    const query = window.matchMedia(`(max-width: ${NARROW_VIEWPORT_PX}px)`);
    const apply = () => setNarrow(query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  return narrow;
}

/** The layout defaults (the sidebar tightened back to a compact 380 so the workspace center keeps its room — the criteria rows still fit: the size/unit field pair, the picker fields and the preset row each hold one line, and the resize gutter stays for anything finer; the minimum keeps the criteria rows from colliding even at 130% text scale; the maximum leaves resize headroom above the default). */
const LAYOUT_DEFAULTS: LayoutSnapshot = { sidebarWidth: 380, bottomHeight: 208, tab: "scan", bottomOpen: true };
const SIDEBAR_MIN = 300;
const SIDEBAR_MAX = 640;
const BOTTOM_MIN = 140;
const BOTTOM_MAX = 640;

/** Read the persisted layout with clamps (a corrupt value falls back, never persists garbage). */
function ReadLayout(): LayoutSnapshot {
  // The SSR guard.
  if (typeof window === "undefined") {
    return { ...LAYOUT_DEFAULTS };
  }
  const out = { ...LAYOUT_DEFAULTS };
  try {
    const width = parseInt(localStorage.getItem(LAYOUT_KEYS.sidebarWidth) || "", 10);
    if (Number.isFinite(width) && width >= SIDEBAR_MIN && width <= SIDEBAR_MAX) {
      // The one-time default migration: a stored width that exactly matches a RETIRED default (322 or the 450 of the wide-default era) was never a hand resize — it upgrades to the new default so returning installs see the compact sidebar too; any other value is the user's own resize and stays.
      out.sidebarWidth = width === 322 || width === 450 ? LAYOUT_DEFAULTS.sidebarWidth : width;
    }
    const height = parseInt(localStorage.getItem(LAYOUT_KEYS.bottomHeight) || "", 10);
    if (Number.isFinite(height) && height >= BOTTOM_MIN && height <= BOTTOM_MAX) {
      out.bottomHeight = height;
    }
    // The first-run guard: the very first run (the guided tour's seen flag absent) keeps the FIRST workspace tab — the persisted tab of an older session never hijacks the onboarding landing.
    const firstRun = !localStorage.getItem(TOUR_SEEN_KEY);
    const tab = firstRun ? "scan" : localStorage.getItem(LAYOUT_KEYS.tab);
    if (tab === "scan" || tab === "results") {
      out.tab = tab;
    }
    if (localStorage.getItem(LAYOUT_KEYS.bottomOpen) === "closed") {
      out.bottomOpen = false;
    }
  } catch {
    // Storage unavailable — session defaults.
  }
  return out;
}

/** Write one layout key; report failures through the callback (quota errors surface, never vanish). */
function WriteLayoutKey(key: string, value: string, onWriteFail: (message: string) => void): void {
  // The guarded write.
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    onWriteFail(`Layout could not be saved (${(error as Error)?.name ?? "error"}). Geometry changes stay session-only.`);
  }
}

/** The shaped boot skeleton (sidebar-shaped + table-shaped blocks, matching the real layout). */
function BootSkeleton() {
  return (
    <div className="flex h-full min-h-0" role="status" aria-label="Loading the workspace">
      {/* The sidebar-shaped column (the width matches the restored default so the skeleton never shifts the layout when the real shell lands). */}
      <div className="flex w-full shrink-0 flex-col gap-3 border-r p-3 md:w-[380px]">
        <div className="dupexam-skeleton h-8" />
        <div className="dupexam-skeleton h-20" />
        <div className="dupexam-skeleton h-40" />
        <div className="dupexam-skeleton h-12" />
      </div>
      {/* The table-shaped column. */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
        <div className="dupexam-skeleton h-8 w-1/3" />
        <div className="dupexam-skeleton h-6 w-full" />
        <div className="dupexam-skeleton h-6 w-full opacity-80" />
        <div className="dupexam-skeleton h-6 w-full opacity-60" />
        <div className="dupexam-skeleton h-6 w-11/12 opacity-40" />
      </div>
    </div>
 );
}

/** The bottom-panel header's live phase label — a TINY subscriber of the external scan-stats store (the header's 8-10 Hz label updates re-render this span alone, never the whole shell). */
function LivePhaseLabel() {
  const live = useLiveScanStats();
  return (
    <span className="tabular" title="The live scan phase">
      {live.ProgressLabel || live.Phase}
    </span>
  );
}

/** The clean-scan summary rows (ONE source — the read-only card, the Show dialog and the Copy text all derive from it, so the three surfaces can never disagree). Each row reads the SETTLED state: the ide store's completion snapshot (files, roots, criteria) plus the live-stats store's final figures (bytes read, digests, GPU jobs, cache hits, duration) — read-only by construction, no control touches it. A row may carry a NOTE — the long explanation that used to ride INSIDE the value (a 170-character single-cell string that overflowed the card's right edge instead of wrapping; the note now renders as its own wrapped, muted second line and the value stays the bare figure). */
function BuildScanSummaryRows(ide: ReturnType<typeof useIde>, live: ReturnType<typeof useLiveScanStats>): { label: string; value: string; note?: string }[] {
  // The duration (started→now of the settled scan; the completion snapshot left the final wall time on the store).
  const durationMs = live.StartedAt > 0 ? Math.max(0, (live.Phase === "done" || live.Phase === "cancelled" || live.Phase === "error" ? Math.max(live.StartedAt, live.StageStartedAt || live.StartedAt) : Date.now()) - live.StartedAt) : 0;
  return [
    { label: "Files scanned", value: ide.files.length.toLocaleString() },
    { label: "Filtered by the criteria", value: live.FilesFiltered > 0 ? live.FilesFiltered.toLocaleString() : "0", note: live.FilesFiltered > 0 ? "Hidden, zero-byte, size, extension or pattern — the walker saw these files and skipped them by the scan criteria; the count explains a kept figure smaller than the staged root count." : undefined },
    { label: "Bytes scanned", value: FormatBytes(live.BytesSeen > 0 ? live.BytesSeen : ide.files.reduce((acc, file) => acc + file.Size, 0)) },
    { label: "Roots granted", value: ide.roots.length.toLocaleString() },
    { label: "Duplicate groups", value: "0" },
    { label: "Bytes read while hashing", value: FormatBytes(live.BytesHashed) },
    { label: "Quick checksums served by GPU", value: live.GpuJobsServed.toLocaleString() },
    { label: "Digest-cache hits", value: live.CacheHits.toLocaleString() },
    { label: "Scan duration", value: FormatDurationMs(durationMs) },
  ];
}

/** The clipboard text form (the Copy-the-summary button writes this — the same rows, plain text, one "label: value" pair per line with the headline and the guidance). */
function BuildScanSummaryText(ide: ReturnType<typeof useIde>, live: ReturnType<typeof useLiveScanStats>): string {
  // The headline + guidance the empty state carries (the copied summary reads standalone in a chat or an issue report).
  const headline = `No duplicates found among ${ide.files.length.toLocaleString()} scanned file${ide.files.length === 1 ? "" : "s"}.`;
  const guidance = "The tree you granted is clean under the current criteria — adjust the size bounds or enable similar matching in the Scan tab, then run another scan.";
  const rows = BuildScanSummaryRows(ide, live).map((row) => `${row.label}: ${row.value}${row.note ? ` (${row.note})` : ""}`);
  return ["DupeXam scan summary", headline, ...rows, guidance].join("\n");
}

/** The Copy-the-summary button (a TINY subscriber of the live-stats store — the click reads the settled snapshot and writes the clipboard through the shared helper). */
function CopySummaryButton({ ide }: { ide: ReturnType<typeof useIde> }) {
  // The live-stats final snapshot (subscribed here so the parent never re-renders for it).
  const live = useLiveScanStats();
  return (
    <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => { const summary = BuildScanSummaryText(ide, live); void ide.CopyToClipboard(summary, "other").then((wrote) => { if (wrote) { ide.Toast("The scan summary is on the clipboard.", "info", "Summary copied"); } }); }}>
      <ClipboardCopy className="size-3.5" aria-hidden="true" /> Copy the summary
    </Button>
  );
}

/** The read-only completion statistics card (renders under the clean-tree message; every row is a settled figure — there is nothing to edit on this surface). */
function CleanScanSummary({ ide }: { ide: ReturnType<typeof useIde> }) {
  // The live-stats final snapshot (the completion publish stamped the settled figures here).
  const live = useLiveScanStats();
  const rows = BuildScanSummaryRows(ide, live);
  return (
    <div className="mt-3 w-full max-w-xl overflow-x-auto rounded-lg border bg-[var(--surface)] p-0 text-left" aria-label="The scan's final statistics (read-only)">
      <div className="border-b bg-[var(--surface-hover)] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Scan statistics (read-only)</div>
      <div className="grid grid-cols-1 sm:grid-cols-2">
        {rows.map((row) => (
          <div key={row.label} className="flex flex-col items-baseline justify-between gap-0.5 border-b border-[var(--border)]/40 px-3 py-1.5 text-xs last:border-b-0">
            <span className="flex w-full min-w-0 items-baseline justify-between gap-3">
              <span className="min-w-0 shrink text-[var(--text-muted)]">{row.label}</span>
              <span className="min-w-0 shrink-0 font-mono tabular text-[11px] font-medium">{row.value}</span>
            </span>
            {row.note && <span className="w-full min-w-0 whitespace-normal break-words text-[10px] leading-relaxed text-[var(--text-muted)]">{row.note}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The summary dialog (the Show-the-summary button opens it — the full row set plus the criteria that produced it, with its own Copy button so the widest surface still copies in one click). */
function SummaryDialog({ ide, open, onClose }: { ide: ReturnType<typeof useIde>; open: boolean; onClose(): void }) {
  // The live-stats final snapshot.
  const live = useLiveScanStats();
  const rows = BuildScanSummaryRows(ide, live);
  const criteria = ide.lastScanCriteria ?? ide.criteria;
  const criteriaRows: { label: string; value: string }[] = [
    { label: "Min size", value: criteria.MinSize || "—" },
    { label: "Max size", value: criteria.MaxSize || "—" },
    { label: "Extensions", value: criteria.Exts || "all" },
    { label: "Verify bytes", value: criteria.VerifyBytes ? "on" : "off" },
    { label: "Similar matching", value: criteria.Similar ? `on (score ≥ ${criteria.ScoreMin})` : "off" },
  ];
  if (!open) {
    return null;
  }
  return (
    <Dialog open onOpenChange={(next) => { if (!next) { onClose(); } }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader className="px-5 pt-4">
          <DialogTitle>Scan summary</DialogTitle>
          <DialogDescription>The settled figures of the last scan — read-only statistics over the granted tree.</DialogDescription>
        </DialogHeader>
        <div className="dupexam-scroll max-h-[55vh] overflow-y-auto px-5">
          <div className="overflow-x-auto rounded-lg border">
            <div className="border-b bg-[var(--surface-hover)] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Scan statistics</div>
            {rows.map((row) => (
              <div key={row.label} className="flex flex-col items-baseline gap-0.5 border-b border-[var(--border)]/40 px-3 py-1.5 text-xs last:border-b-0">
                <span className="flex w-full min-w-0 items-baseline justify-between gap-3">
                  <span className="min-w-0 shrink text-[var(--text-muted)]">{row.label}</span>
                  <span className="min-w-0 shrink-0 font-mono tabular text-[11px] font-medium">{row.value}</span>
                </span>
                {row.note && <span className="w-full min-w-0 whitespace-normal break-words text-[10px] leading-relaxed text-[var(--text-muted)]">{row.note}</span>}
              </div>
            ))}
          </div>
          <div className="mt-3 overflow-x-auto rounded-lg border">
            <div className="border-b bg-[var(--surface-hover)] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">The criteria that produced it</div>
            {criteriaRows.map((row) => (
              <div key={row.label} className="flex items-baseline justify-between gap-3 border-b border-[var(--border)]/40 px-3 py-1.5 text-xs">
                <span className="min-w-0 shrink text-[var(--text-muted)]">{row.label}</span>
                <span className="shrink-0 font-mono tabular text-[11px] font-medium">{row.value}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t px-5 py-3">
          <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => { const text = BuildScanSummaryText(ide, live); void ide.CopyToClipboard(text, "other").then((wrote) => { if (wrote) { ide.Toast("The scan summary is on the clipboard.", "info", "Summary copied"); } }); }}>
            <ClipboardCopy className="size-3.5" aria-hidden="true" /> Copy the summary
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The inner shell (inside the provider so hooks see the store). */
function IdeShell() {
  // The state + actions.
  const ide = useIde();
  // The workspace context-menu geometry (the app's own right-click menu on the empty surfaces).
  const [workspaceMenu, setWorkspaceMenu] = React.useState<{ X: number; Y: number } | null>(null);
  // The whole-workspace drag state (a drop ANYWHERE over the main column grants roots — the sidebar's target is only one of several).
  const [dropActive, setDropActive] = React.useState(false);
  // The layout state (defaults first — the persisted geometry lands through the effect below, never through the state initializer: the initializer ran ReadLayout during the HYDRATION render and React flagged the mismatched inline style whenever the persisted sizes differed from the server defaults).
  const [layout, setLayout] = React.useState<LayoutSnapshot>(() => ({ ...LAYOUT_DEFAULTS }));
  // The narrow-viewport drawer mode probe.
  const narrowViewport = UseNarrowViewport();
  // The bottom panel tab (local — the panel owns its tab).
  const [bottomTab, setBottomTab] = React.useState<"log" | "operations">("log");
  // The layout-write failure surfacer.
  const reportWriteFail = React.useCallback((message: string) => {
    ide.Toast(message, "warning", "Layout");
  }, [ide]);
  // The layout persistence helper.
  const persist = React.useCallback((key: string, value: string) => {
    WriteLayoutKey(key, value, reportWriteFail);
  }, [reportWriteFail]);

  // The restored tab + bottom state ride into the store once; the persisted GEOMETRY lands in the same effect (post-hydration, mismatch-free).
  React.useEffect(() => {
    const restored = ReadLayout();
    setLayout((prev) => ({ ...prev, sidebarWidth: restored.sidebarWidth, bottomHeight: restored.bottomHeight }));
    if (ide.tab !== restored.tab && !IsScanning(ide.scan)) {
      ide.SetTab(restored.tab);
    }
    if (ide.bottomOpen !== restored.bottomOpen) {
      ide.SetBottomOpen(restored.bottomOpen);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the restore runs once per mount.
  }, []);

  // The bottom-panel drag gutter: live value during the drag, persist on release (double-click resets to default).
  const dragBottom = (event: React.PointerEvent) => {
    // The left-button gate (a right-button press on the gutter opened the workspace menu AND started a phantom drag).
    if (event.button !== 0) {
      return;
    }
    // The pointer capture (a release OUTSIDE the window still fires the end event — the old window listeners stranded mid-drag and the panel kept "resizing" on re-entry).
    event.currentTarget.setPointerCapture?.(event.pointerId);
    // The pointer-drag contract.
    const startY = event.clientY;
    const startHeight = layout.bottomHeight;
    let latest = startHeight;
    const move = (e: PointerEvent) => {
      // The clamped height (growing upward).
      const next = Math.max(BOTTOM_MIN, Math.min(BOTTOM_MAX, startHeight - (e.clientY - startY)));
      latest = next;
      setLayout((prev) => ({ ...prev, bottomHeight: next }));
    };
    const up = () => {
      // The persisted live value + the full teardown (pointercancel and lostpointercapture release the same way — the capture-loss listener exists now, not just in the comment: a gutter unmounting mid-drag used to leak the window listeners and the panel kept resizing on every move).
      persist(LAYOUT_KEYS.bottomHeight, String(latest));
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("lostpointercapture", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("lostpointercapture", up);
  };
  // The bottom gutter reset.
  const resetBottom = () => {
    setLayout((prev) => ({ ...prev, bottomHeight: LAYOUT_DEFAULTS.bottomHeight }));
    persist(LAYOUT_KEYS.bottomHeight, String(LAYOUT_DEFAULTS.bottomHeight));
  };
  // The sidebar drag gutter.
  const dragSidebar = (event: React.PointerEvent) => {
    // The left-button gate (a right-button press on the gutter opened the workspace menu AND started a phantom drag).
    if (event.button !== 0) {
      return;
    }
    // The pointer capture (a release OUTSIDE the window still fires the end event).
    event.currentTarget.setPointerCapture?.(event.pointerId);
    // The pointer-drag contract.
    const startX = event.clientX;
    const startWidth = layout.sidebarWidth;
    let latest = startWidth;
    const move = (e: PointerEvent) => {
      // The clamped width (growing rightward).
      const next = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, startWidth + (e.clientX - startX)));
      latest = next;
      setLayout((prev) => ({ ...prev, sidebarWidth: next }));
    };
    const up = () => {
      // The persisted live value + the full teardown (the same capture-loss listener as the bottom gutter).
      persist(LAYOUT_KEYS.sidebarWidth, String(latest));
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("lostpointercapture", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("lostpointercapture", up);
  };
  // The sidebar gutter reset.
  const resetSidebar = () => {
    setLayout((prev) => ({ ...prev, sidebarWidth: LAYOUT_DEFAULTS.sidebarWidth }));
    persist(LAYOUT_KEYS.sidebarWidth, String(LAYOUT_DEFAULTS.sidebarWidth));
  };
  // The layout reset from the Window menu ( for the shell half).
  const ResetLayout = () => {
    // Everything back to defaults: panels open, sizes default, tab Scan.
    setLayout({ ...LAYOUT_DEFAULTS });
    if (!ide.sidebarOpen) {
      ide.ToggleSidebar();
    }
    if (!ide.bottomOpen) {
      ide.SetBottomOpen(true);
    }
    if (ide.tab !== "scan") {
      ide.SetTab("scan");
    }
    persist(LAYOUT_KEYS.sidebarWidth, String(LAYOUT_DEFAULTS.sidebarWidth));
    persist(LAYOUT_KEYS.bottomHeight, String(LAYOUT_DEFAULTS.bottomHeight));
  };
  // Expose the reset for the menubar (a custom event — the shell owns the geometry, the menu only
  // triggers it; the listener binds ONCE per mount, never per render).
  React.useEffect(() => {
    const handler = () => ResetLayout();
    window.addEventListener("dupexam:reset-layout", handler);
    return () => window.removeEventListener("dupexam:reset-layout", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the listener re-arms with the live panel/tab state (the old mount-only binding read the FIRST render's defaults — a closed sidebar stayed closed after the "reset").
  }, [ide.sidebarOpen, ide.bottomOpen, ide.tab]);

  // The app-owned select-all chord (Ctrl/Cmd+A OUTSIDE text entry): the browser's native select-all
  // is disabled on the workbench — the chord selects the visible results rows instead (the same
  // contract Select all / Ctrl+Shift+A already carry, now on the chord users reach for first).
  React.useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.isComposing) {
        return;
      }
      const inTextEntry = (event.target as HTMLElement)?.tagName === "INPUT" || (event.target as HTMLElement)?.tagName === "TEXTAREA" || (event.target as HTMLElement)?.isContentEditable;
      // The overlay gate (the app chord stays inert behind the settings dialog, the wizards, the palette, the tour, the modal-host's own confirmation — the data attribute the dialog host sets — AND any open Radix menu: a chord once ran Select-all behind a floating menubar submenu, silently switching tabs and rewriting the selection under it; the same open-overlay query the Escape cascade uses).
      const overlayOpen = ide.paletteOpen || ide.settingsOpen || ide.aux !== null || ide.wizard !== null || ide.appWizardOpen || ide.tourOpen || document.documentElement.dataset.modalOpen === "1" || document.querySelector("[data-radix-popper-content-wrapper], [role='menu'][data-state='open']") !== null;
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "a" && !inTextEntry && !overlayOpen) {
        event.preventDefault();
        if (ide.groups.length === 0) {
          ide.Toast("Nothing to select — run a scan first.", "info", "Select all");
          return;
        }
        ide.SetTab("results");
        // SelectAll emits its OWN undo-chipped count toast — a second same-titled toast here used to merge into the action card and garble the real count.
        ide.SelectAll();
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [ide]);

  // The app-owned right-click contract: the native browser menu is suppressed across the workbench
  // (rows/roots/log lines already show their own Radix menus — those call preventDefault themselves, so
  // this listener skips an already-handled event). Text-entry fields keep the native menu (spell-check
  // paste/cut). Every other surface opens the workspace menu with the app's own actions.
  React.useEffect(() => {
    const handler = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || !target || target.closest("input, textarea, [contenteditable=true]")) {
        return;
      }
      event.preventDefault();
      setWorkspaceMenu({ X: event.clientX, Y: event.clientY });
    };
    document.addEventListener("contextmenu", handler);
    return () => document.removeEventListener("contextmenu", handler);
  }, []);

  // The FIRST-RUN guided tour (the one automatic onboarding surface): exactly once, on the first launch (the tour's seen flag absent), the tour starts by itself once the boot skeleton settles — every later open is the reader's own click (Help ▸ Guided tour, Tools ▸ Show the guided tour, the welcome card, the command palette, the ?tour=1 link). The seen flag is written the moment the tour OPENS, so a skipped tour never re-offers itself on a later boot.
  React.useEffect(() => {
    if (ide.booting || ide.tourOpen || ide.appWizardOpen) {
      return;
    }
    let firstRun = false;
    try {
      firstRun = localStorage.getItem(TOUR_SEEN_KEY) !== "1";
    } catch {
      firstRun = false;
    }
    if (firstRun) {
      ide.StartTour();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the first-run check runs once per boot-transition; the tour's own open writes the seen flag, so the gate cannot re-fire.
  }, [ide.booting]);

  // The ?tour=1 deep link (the landing page's "Take the 2-minute tour" opens the workbench with the tour running). The link starts the tour whenever it is not already on screen — the first-run effect above covers the never-seen case, so this branch only needs the explicit-request one. The param is CONSUMED after use (history.replaceState): the effect re-runs when the tour closes, and a lingering ?tour=1 in the address would re-open the tour in an endless close→reopen loop.
  React.useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get("tour") !== "1" || ide.tourOpen || ide.appWizardOpen) {
      return;
    }
    try {
      const freshUrl = new URL(window.location.href);
      freshUrl.searchParams.delete("tour");
      window.history.replaceState(null, "", freshUrl.pathname + (freshUrl.searchParams.toString() ? `?${freshUrl.searchParams.toString()}` : ""));
    } catch {
      // The param cleanup is best-effort — the tour still starts.
    }
    ide.StartTour();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the deep link fires once per explicit request; the consumed param makes the re-arm inert.
  }, [ide.appWizardOpen, ide.tourOpen]);

  // The ?scan=<path> deep link (dupexam://scan?path=... — the automation script and the browser extension feed it): the desktop shell opens the workbench with the folder already staged as a pending root offer. The browser build without a granted handle CANNOT auto-open an arbitrary disk folder (the File System Access API's contract is user-gesture-driven) — the deep link lands as a visible staging card naming the path, and one click on the card's Grant button finishes the grant the user started. The param is CONSUMED after use (the same history.replaceState contract the tour link carries).
  React.useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const scanPath = params.get("scan");
    if (!scanPath || scanPath.length === 0) {
      return;
    }
    try {
      const freshUrl = new URL(window.location.href);
      freshUrl.searchParams.delete("scan");
      window.history.replaceState(null, "", freshUrl.pathname + (freshUrl.searchParams.toString() ? `?${freshUrl.searchParams.toString()}` : ""));
    } catch {
      // The param cleanup is best-effort — the staged path still lands.
    }
    // The staged path lands as the scan criteria's noted intent + a toast naming the next click (the grant itself stays the user's gesture, on every platform).
    ide.Toast(`Deep link: scan “${scanPath}” — grant the folder in the Sources sidebar (Add a root), then Start the scan. The shell cannot grant access to a folder by itself.`, "info", "Deep-link scan");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the deep link fires once per explicit request; the consumed param makes the re-arm inert.
  }, []);

  // The workspace-menu close cascade (any click, Escape, scroll or resize closes it).
  React.useEffect(() => {
    if (!workspaceMenu) {
      return;
    }
    const close = () => setWorkspaceMenu(null);
    // The Escape close (the role="menu" contract — the old menu only closed on click/blur/resize/scroll, a keyboard dead-end).
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setWorkspaceMenu(null);
      }
    };
    window.addEventListener("click", close);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [workspaceMenu]);

  // The global keyboard shortcuts.
  React.useEffect(() => {
    // The shortcut handler.
    const handler = (event: KeyboardEvent) => {
      // The composition guard (dead-key and IME composition never triggers a chord).
      if (event.isComposing || (event as KeyboardEvent & { keyCode?: number }).keyCode === 229) {
        return;
      }
      // The text-entry guard (shared by every non-input chord below — ).
      const inTextEntry = (event.target as HTMLElement)?.tagName === "INPUT" || (event.target as HTMLElement)?.tagName === "TEXTAREA" || (event.target as HTMLElement)?.isContentEditable;
      // The overlay gate: with a modal surface open (the settings, the wizards, the palette, the tour, an aux dialog, OR the modal-host's own Prompt/Confirm/Alert — read through the data attribute the dialog host sets, so even the local-state confirmations gate the chords) the app chords stay inert — the old Ctrl+A switched tabs and rewrote the selection BEHIND the dialog.
      const modalHostOpen = document.documentElement.dataset.modalOpen === "1";
      const overlayOpen = ide.paletteOpen || ide.settingsOpen || ide.aux !== null || ide.wizard !== null || ide.appWizardOpen || ide.tourOpen || modalHostOpen;
      // The scan hotkey (Ctrl+Enter — the chord the File menu shows; never inside a text entry or behind an overlay).
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !inTextEntry && !overlayOpen && !IsScanning(ide.scan) && ide.roots.length > 0) {
        event.preventDefault();
        ide.RunScan();
        return;
      }
      // The selection undo hotkey (Ctrl+Z pops the last bulk selection change — never inside a text entry, where Undo edits the text, and never behind an open overlay).
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !inTextEntry && !overlayOpen && ide.undoStack.length > 0) {
        event.preventDefault();
        ide.UndoSelection();
        return;
      }
      // The focus mode hotkey (Alt+F hides the sidebar, the output panel AND the status footer for maximum rows — the same chord toggles everything back; never behind an open overlay).
      if (event.altKey && event.key.toLowerCase() === "f" && !inTextEntry && !overlayOpen) {
        event.preventDefault();
        ToggleFocusMode();
        return;
      }
      // The quick-disposition hotkeys (M/T/D/K over the Results tab — the keyboard-driven workflow: no modifier, no menu, no mouse; the guard set matches every chord above — never in a text entry, never behind an overlay, never mid-scan, and only with a selection to act on; each key opens the SAME wizard the toolbar button opens, so the wizard's own confirmations still gate the act).
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && !inTextEntry && !overlayOpen && !IsScanning(ide.scan) && ide.tab === "results" && ide.selected.size > 0) {
        const key = event.key.toLowerCase();
        if (key === "m") {
          event.preventDefault();
          ide.OpenWizard("move");
          return;
        }
        if (key === "t") {
          event.preventDefault();
          ide.OpenWizard("trash");
          return;
        }
        if (key === "d") {
          event.preventDefault();
          ide.OpenWizard("delete");
          return;
        }
        if (key === "k") {
          event.preventDefault();
          // The keeper toggle over the whole selection (the same action the context menu's "Keep" carries — the keyboard flow never needs the mouse either).
          ide.selected.forEach((idx) => {
            if (!ide.keepers.has(idx)) {
              ide.ToggleMember(idx);
            }
          });
          ide.Toast(`Marked ${ide.selected.size.toLocaleString()} file${ide.selected.size === 1 ? "" : "s"} as keepers — the strategies and the bulk selects skip them.`, "success", "Keepers set");
          return;
        }
      }
      // The selection menu's advertised chords (Ctrl+Shift+F pattern select, Ctrl+Shift+A
      // select all, Ctrl+Shift+C copy the selected paths) — the menu displays them; the handler must actually run them (never behind an open overlay — the old chord rewrote the selection through the settings dialog).
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && !inTextEntry && !overlayOpen) {
        if (event.key.toLowerCase() === "c") {
          event.preventDefault();
          if (ide.selected.size === 0) {
            ide.Toast("Nothing selected — pick rows in the Results tab first.", "info", "Copy paths");
            return;
          }
          void ide.CopyToClipboard([...ide.selected].map((idx) => ide.files[idx]?.Path ?? "").filter(Boolean).join("\n"), "path").then((wrote) => { if (wrote) { ide.Toast(`Copied ${ide.selected.size.toLocaleString()} selected path${ide.selected.size === 1 ? "" : "s"} to the clipboard.`, "info", "Paths copied"); } });
          return;
        }
        if (event.key.toLowerCase() === "f") {
          event.preventDefault();
          // The pattern-select prompt lives behind the Edit menu's modal-host prompt — open
          // the Edit surface through the palette-less path: the strategies aux hosts no
          // prompt; the cleanest reachable surface is the results tab + pattern select.
          ide.SetTab("results");
          window.dispatchEvent(new CustomEvent("dupexam:select-by-pattern"));
          return;
        }
        if (event.key.toLowerCase() === "a") {
          event.preventDefault();
          ide.SelectAll();
          return;
        }
        // The Selection menu's advertised inversion chord (the menu showed it; the handler now runs it).
        if (event.key.toLowerCase() === "i") {
          event.preventDefault();
          ide.InvertSelection();
          return;
        }
      }
      // The palette hotkey (never behind another overlay — the old path opened the palette UNDER a Radix dialog at the same z-index and the app appeared frozen with focus trapped in an invisible input).
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !overlayOpen) {
        event.preventDefault();
        ide.TogglePalette();
        return;
      }
      // The settings hotkey (gated like every chord — the old path stacked the settings dialog on top of a live palette/aux modal).
      if ((event.ctrlKey || event.metaKey) && event.key === "," && !overlayOpen) {
        event.preventDefault();
        ide.ToggleSettings();
        return;
      }
      // The tab hotkeys (1-4) — never inside a text-entry control, never behind an overlay (the old path flipped hidden tabs behind a modal). 3 opens the Smart Organizer's tab, 4 the cluster preview (each opens on demand — a closable tab the chord re-opens). 
      if ((event.ctrlKey || event.metaKey) && /^[1234]$/.test(event.key) && !inTextEntry && !overlayOpen) {
        event.preventDefault();
        if (event.key === "1") {
          ide.SetTab("scan");
        } else if (event.key === "2") {
          ide.SetTab("results");
        } else if (event.key === "3") {
          ide.OpenOrganizer();
        } else {
          ide.OpenOrganizerPreview();
        }
        return;
      }
      // The panel hotkeys (gated — the old path mutated hidden panels behind a modal).
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "j" && !overlayOpen) {
        event.preventDefault();
        ide.ToggleBottom();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b" && !overlayOpen) {
        event.preventDefault();
        ide.ToggleSidebar();
        return;
      }
      // The grouped toggle.
      if (event.altKey && event.key.toLowerCase() === "g" && !inTextEntry && !overlayOpen) {
        event.preventDefault();
        ide.ToggleGrouped();
        return;
      }
      // The mode toggle (Alt+T flips light/dark; Shift+Alt+T CYCLES the 21 themes — the palette picker without the palette).
      if (event.altKey && event.key.toLowerCase() === "t" && !inTextEntry && !overlayOpen) {
        event.preventDefault();
        if (event.shiftKey) {
          const themeList = AllThemes();
          const current = themeList.findIndex((theme) => theme.Id === ide.settings.themeId);
          const next = themeList[(current + 1 + themeList.length) % themeList.length];
          ide.UpdateSettings({ themeId: next.Id });
        } else {
          ide.UpdateSettings({ themeMode: ide.settings.themeMode === "dark" ? "light" : "dark" });
        }
        return;
      }
      // The shortcuts dialog (gated behind the overlays — the old chord stacked the shortcuts dialog over the settings dialog).
      if (event.key === "?" && !event.ctrlKey && !event.metaKey && !inTextEntry && !overlayOpen) {
        event.preventDefault();
        ide.OpenAux("shortcuts");
        return;
      }
      // The filter focus also rides Ctrl+F (the browser's find bar has nothing to find inside the app surface — the chord reaches the results filter instead; never behind an open overlay).
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f" && !inTextEntry && !overlayOpen) {
        event.preventDefault();
        if (ide.groups.length === 0) { ide.Toast("There is nothing to filter yet — run a scan first.", "info", "Results filter"); return; }
        ide.SetTab("results");
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[aria-label="Filter results"]')?.focus());
        return;
      }
      // The filter focus (never behind an open overlay — the old chord moved focus into a surface the modal hid).
      if ((event.key === "/" || event.key === "F3") && !inTextEntry && !overlayOpen) {
        event.preventDefault();
        if (ide.groups.length === 0) { ide.Toast("There is nothing to filter yet — run a scan first.", "info", "Results filter"); return; }
        ide.SetTab("results");
        requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[aria-label="Filter results"]')?.focus());
        return;
      }
      // The escape cascade (capture-phase so it runs BEFORE Radix closes its own submenu, closing
      // the topmost overlay in one press — the order matches the overlay stack: the palette over
      // the settings over the aux modals over the wizards over the tour). A NESTED Radix overlay
      // (a Select dropdown, a dropdown menu, a context submenu) swallows the press instead: closing
      // the whole settings dialog because an inner select opened would destroy the user's edits-in-progress.
      if (event.key === "Escape") {
        // The nested-overlay guard EXCLUDES the command palette's own option list (a [role=listbox] that IS the palette body — with focus moved onto an option button the guard ate the press and nothing closed).
        const nestedOverlay = document.querySelector("[data-radix-popper-content-wrapper], [role='menu'][data-state='open'], [role='listbox']:not(#command-palette-list)");
        if (nestedOverlay) {
          return;
        }
        // The ModalHost guard: a confirm/alert modal floating over the settings dialog or an aux surface owns the Escape FIRST (the cascade's CloseSettings/CloseAux + stopImmediatePropagation closed the dialog UNDERNEATH the confirm and left the confirm orphaned on screen — the modal host manages its own Escape and dataset.modalOpen, so the press is simply handed over).
        if (document.documentElement.dataset.modalOpen === "1") {
          return;
        }
        // The nested-dialog guard: a SECOND open Radix dialog (a strategy-help modal over the strategies dialog) owns the Escape before the cascade — Radix dismisses the topmost dialog; the cascade would otherwise close BOTH in one press.
        if (document.querySelectorAll('[role="dialog"][data-state="open"]').length > 1) {
          return;
        }
        // The text-entry exemption: an Escape typed inside a search field belongs to the FIELD first (the settings search and the strategies needle clear their own text; a second press closes the dialog through Radix). The old cascade closed the whole dialog under the field's own clear-on-Escape handler, making that handler dead code.
        if (inTextEntry) {
          return;
        }
        const handled =
          ide.paletteOpen ? (ide.ClosePalette(), true) :
          ide.settingsOpen ? (ide.CloseSettings(), true) :
          ide.aux ? (ide.CloseAux(), true) :
          // The dispositions WIZARD is deliberately absent: it is a Radix dialog whose own Escape path carries the in-flight confirmation guard — the cascade's unconditional close (plus stopImmediatePropagation) unmounted it mid-run and orphaned the operation's cancel probe.
          ide.appWizardOpen ? (ide.CloseAppWizard(), true) :
          ide.tourOpen ? (ide.EndTour(), true) : false;
        if (handled) {
          event.stopImmediatePropagation();
        }
      }
    };
    // Capture phase: beats Radix's own Escape handling to the punch.
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [ide]);
  // The leave guard.
  React.useEffect(() => {
    // The pending-work warning.
    if (!ide.settings.behavior.askBeforeLeaving) {
      return;
    }
    const guard = (event: BeforeUnloadEvent) => {
      // A confirmed desktop exit bypasses the guard — the shell already asked through the IDE-styled modal, the user answered Exit, and the shell's win.close() is on its way; a beforeunload veto there cancelled the close while the shell had already marked it confirmed, leaving the app running with no way to ask again (the second X click sailed straight through with no prompt at all).
      if (desktopExitBypassRef.current) {
        return;
      }
      // A running scan OR a pending selection is unfinished work — the warning covers both.
      if (IsScanning(ide.scan) || ide.selected.size > 0) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [ide.settings.behavior.askBeforeLeaving, ide.selected.size, ide.scan]);
  // The scanning flag (shared by the panel header).
  const scanning = IsScanning(ide.scan);
  // ── THE DESKTOP CLOSE GUARD — the IDE-styled exit confirmation (the desktop shell asks
  // through window.dupexamDesktopClosePrompt before the window may actually close; the
  // native fallback dialog only runs when this bridge is absent — the same desktop contract).
  const [desktopExitPrompt, setDesktopExitPrompt] = React.useState(false);
  // The clean-scan summary dialog open flag (the Show-the-summary button on the clean-tree empty state).
  const [summaryDialogOpen, setSummaryDialogOpen] = React.useState(false);
  // The pending exit resolver (the bridge's Promise<boolean> settles when the user answers).
  const pendingExitResolveRef = React.useRef<((confirmed: boolean) => void) | null>(null);
  // The confirmed-exit bypass (the desktop modal's Exit answer sets it — the beforeunload guard above must not veto the close the shell is already performing on the user's confirmed answer).
  const desktopExitBypassRef = React.useRef(false);
  // The bridge registration — the desktop-shell question is answerable by THIS page only
  // (the shell's executeJavaScript resolves the promise through this registration; a
  // non-IDE surface leaves it absent so the native fallback runs there).
  React.useEffect(() => {
    // The typed host (the shell owns the same name).
    const host = window as unknown as { dupexamDesktopClosePrompt?: () => Promise<boolean> };
    host.dupexamDesktopClosePrompt = () => {
      // A fresh promise per ask — the shell awaits it before the window may close.
      return new Promise<boolean>((resolve) => {
        // A new ask clears any stale bypass (only the Exit answer may set it).
        desktopExitBypassRef.current = false;
        pendingExitResolveRef.current = resolve;
        setDesktopExitPrompt(true);
      });
    };
    return () => {
      // The teardown (a navigation away unregisters the bridge — the shell's native fallback takes over).
      delete host.dupexamDesktopClosePrompt;
    };
  }, []);
  // The results gate for the workspace.
  const hasResults = ide.groups.length > 0;
  // A completed scan with zero duplicates must NOT fall back to the first-run welcome card (the old gate read only groups.length, so a clean scan looked like a scan that never ran). A FINISHED scan (phase done) renders the clean-tree empty state; an idle tree counts ONLY when a criteria stamp accompanies it (a RESUMED checkpoint parks files at phase idle without any comparison ever running — the old `files.length > 0` arm counted that un-compared tree as a finished clean scan, a false negative).
  const scanCompleted = ide.scan.Phase === "done" || (ide.scan.Phase === "idle" && ide.lastScanCriteria !== null);
  // An interrupted scan (cancelled or failed) with partial files parked in state — the Results tab names it instead of the false "no duplicates found".
  const scanInterrupted = (ide.scan.Phase === "cancelled" || ide.scan.Phase === "error") && ide.files.length > 0 && ide.groups.length === 0;
  return (
    <div className="dupexam-shell">
      {/* The skip link — the first focusable element (WCAG 2.4.1: a keyboard user lands in the menubar without one and tabs through every menu before the workspace; the link is visually hidden until focused, then jumps focus past the chrome to the workspace panel). */}
      <a href="#workspace-panel" className="dupexam-skip-link">Skip to the workspace</a>
      {/* The menu bar. */}
      <DupexamMenuBar />
      {/* The body row. */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* The resizable left sidebar (this is the ONE owner of the sidebar toggle). On a NARROW viewport it renders as an overlay drawer: full height, nearly full width, above a scrim — the workspace keeps the whole viewport underneath. */}
        {ide.sidebarOpen && (
          <>
            {narrowViewport && <button type="button" aria-label="Close the sidebar" className="fixed inset-0 z-30 bg-black/40" onClick={() => ide.ToggleSidebar()} />}
            <aside className={`${narrowViewport ? "fixed inset-y-0 left-0 z-40 flex w-[min(92vw,26rem)] flex-col shadow-2xl" : "flex min-h-0 shrink-0 flex-col border-r bg-[var(--surface)]"} bg-[var(--surface)]`} style={narrowViewport ? undefined : { width: layout.sidebarWidth }} data-tutorial="sidebar" aria-label="Scan sources sidebar">
              {/* The sidebar header (output identity, the panel header contract). */}
              <div className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
                <ListTree className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                <span className="text-xs font-medium">Sources</span>
                <span className="text-xs text-[var(--text-muted)]">·</span>
                <span className="min-w-0 truncate text-xs text-[var(--text-muted)]">{ide.roots.length} root{ide.roots.length === 1 ? "" : "s"}</span>
                <button type="button" onClick={() => ide.ToggleSidebar()} aria-label="Hide the sidebar" title="Hide the sidebar (Ctrl+B)" className="ml-auto shrink-0 rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]">
                  <X className="size-3.5" />
                </button>
              </div>
              {/* The sidebar body: the Scan setup (roots + criteria + run) fills it. */}
              <div className="min-h-0 flex-1 overflow-hidden">
                <ScanView />
              </div>
            </aside>
            {/* The sidebar resize gutter (double-click resets; hidden in the drawer mode — a phone has no drag-resize story). */}
            {!narrowViewport && <div className="dupexam-split-gutter" role="separator" aria-orientation="vertical" aria-label="Resize the sidebar (double-click to reset)" onPointerDown={dragSidebar} onDoubleClick={resetSidebar} />}
          </>
 )}
        {/* The main column — a whole-surface drop target: folders dropped anywhere over the workspace grant as roots (handle grants on Chromium, staged files elsewhere). The FILES-ONLY gate: a drag that carries no file (a text selection dragged from the log panel or the output tabs toward a resize gutter, a link dragged from the docs) is IGNORED — the overlay never opens for it and the drop never navigates. */}
        <div
          className="relative flex min-w-0 flex-1 flex-col"
          data-tutorial="workspace"
          onDragOver={(event) => { if (!event.dataTransfer.types.includes("Files")) { return; } event.preventDefault(); event.dataTransfer.dropEffect = "copy"; if (!dropActive) { setDropActive(true); } }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) { setDropActive(false); } }}
          onDrop={(event) => { setDropActive(false); if (event.defaultPrevented) { return; } if (!event.dataTransfer.types.includes("Files")) { return; } void GrantDrop(ide, event); }}
        >
          {/* The drop overlay (the full-surface affordance while a drag hovers the workspace). */}
          {dropActive && (
            <div className="pointer-events-none absolute inset-2 z-40 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,var(--bg))] text-center" aria-hidden="true">
              <FolderPlus className="size-8 text-[var(--primary)]" />
              <div className="text-sm font-semibold">Drop folders to add scan roots</div>
              <div className="text-xs text-[var(--text-muted)]">Handles grant directly on Chromium; other browsers stage the dropped files as a virtual root</div>
            </div>
 )}
          {/* The workspace tab strip (the right toggles are GONE — the Window menu and Ctrl+B/J own the panels). The organizer (3rd) and cluster-preview (4th) tabs are CLOSABLE: the X chip abandons the surface (the organizer tab's in-flight analysis keeps running through the keep-alive wrapper — only the run guard asks) and the active tab falls back. */}
          <div className="flex h-9 shrink-0 items-stretch border-b bg-[var(--surface)]" role="tablist" aria-label="Workspace" onKeyDown={(event) => {
            // The ARIA tabs pattern: ArrowRight/ArrowLeft move focus (and activation) across the workspace tabs — the roving tabIndex alone never moved focus.
            if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") { return; }
            event.preventDefault();
            const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button[role="tab"]:not([disabled])'));
            if (tabs.length === 0) { return; }
            const current = tabs.indexOf(document.activeElement as HTMLElement);
            const delta = event.key === "ArrowRight" ? 1 : -1;
            const next = tabs[(current + delta + tabs.length) % tabs.length];
            if (next) { next.focus(); next.click(); }
          }}>
            <button type="button" id="workspace-tab-scan" role="tab" aria-selected={ide.tab === "scan"} aria-controls="workspace-panel" tabIndex={ide.tab === "scan" ? 0 : -1} onClick={() => ide.SetTab("scan")} className={`flex items-center gap-1.5 border-r px-4 text-xs ${ide.tab === "scan" ? "border-t-2 border-t-[var(--primary)] bg-[var(--surface-hover)] font-medium" : "border-t-2 border-t-transparent text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`}>
              <ScanSearch className="size-3.5" aria-hidden="true" />
              Scan
            </button>
            <button type="button" id="workspace-tab-results" role="tab" aria-selected={ide.tab === "results"} aria-controls="workspace-panel" aria-disabled={IsScanning(ide.scan)} tabIndex={ide.tab === "results" ? 0 : -1} disabled={IsScanning(ide.scan)} onClick={() => ide.SetTab("results")} title={IsScanning(ide.scan) ? "The Results tab is locked while a scan runs — the board would be a partial snapshot of a moving tree. It unlocks the moment the scan settles" : "The duplicate groups this scan found (Ctrl+2)"} className={`flex items-center gap-1.5 border-r px-4 text-xs ${ide.tab === "results" ? "border-t-2 border-t-[var(--primary)] bg-[var(--surface-hover)] font-medium" : "border-t-2 border-t-transparent text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"} ${IsScanning(ide.scan) ? "cursor-not-allowed opacity-50" : ""}`}>
              <Table2 className="size-3.5" aria-hidden="true" />
              Results
              {ide.groups.length > 0 && <span className="rounded-full bg-[var(--primary)] px-1.5 text-[9px] font-medium leading-4 text-[var(--primary-foreground)]">{ide.groups.length}</span>}
            </button>
            {ide.organizerTabOpen && (
              <button type="button" id="workspace-tab-organizer" role="tab" aria-selected={ide.tab === "organizer"} aria-controls="workspace-panel" tabIndex={ide.tab === "organizer" ? 0 : -1} onClick={() => ide.SetTab("organizer")} className={`group flex items-center gap-1.5 border-r pl-4 pr-2 text-xs ${ide.tab === "organizer" ? "border-t-2 border-t-[var(--primary)] bg-[var(--surface-hover)] font-medium" : "border-t-2 border-t-transparent text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`} title="The Smart Organizer — the deterministic techniques, the analysis and the guarded run (Ctrl+3)">
                <Boxes className="size-3.5" aria-hidden="true" />
                Smart Organizer
                <span role="button" tabIndex={0} aria-label="Close the Smart Organizer tab" title="Close this tab (the analysis stays in the preview; Ctrl+3 reopens it)" onClick={(event) => { event.stopPropagation(); ide.CloseOrganizerTab(); }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); ide.CloseOrganizerTab(); } }} className="rounded p-0.5 text-[var(--text-muted)] opacity-60 hover:bg-[var(--surface-hover)] hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--primary)]">
                  <X className="size-3" aria-hidden="true" />
                </span>
              </button>
            )}
            {ide.organizerPreviewOpen && (
              <button type="button" id="workspace-tab-organizer-preview" role="tab" aria-selected={ide.tab === "organizer-preview"} aria-controls="workspace-panel" tabIndex={ide.tab === "organizer-preview" ? 0 : -1} onClick={() => ide.SetTab("organizer-preview")} className={`group flex items-center gap-1.5 border-r pl-4 pr-2 text-xs ${ide.tab === "organizer-preview" ? "border-t-2 border-t-[var(--primary)] bg-[var(--surface-hover)] font-medium" : "border-t-2 border-t-transparent text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`} title="The cluster preview — what lands together, before anything moves (Ctrl+4)">
                <FolderTree className="size-3.5" aria-hidden="true" />
                Cluster preview
                {ide.organizerSession && <span className="rounded-full bg-[var(--primary)] px-1.5 text-[9px] font-medium leading-4 text-[var(--primary-foreground)]">{ide.organizerSession.Plan.Clusters.length}</span>}
                <span role="button" tabIndex={0} aria-label="Close the cluster preview tab" title="Close this tab (Ctrl+4 reopens it when an analysis exists)" onClick={(event) => { event.stopPropagation(); ide.CloseOrganizerPreview(); }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); ide.CloseOrganizerPreview(); } }} className="rounded p-0.5 text-[var(--text-muted)] opacity-60 hover:bg-[var(--surface-hover)] hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--primary)]">
                  <X className="size-3" aria-hidden="true" />
                </span>
              </button>
            )}
          </div>
          {/* The active workspace surface (shaped boot skeleton; the tablist's aria-controls target). The organizer surfaces render through KEEP-ALIVE wrappers: the organizer tab and the preview tab stay MOUNTED once opened (hidden, not unmounted, while another tab shows) so an in-flight analysis — a worker-pool fingerprint pass over thousands of files — survives every tab switch; only the X close (or the session clear) unmounts them. */}
          <div id="workspace-panel" role="tabpanel" aria-labelledby={ide.tab === "scan" ? "workspace-tab-scan" : ide.tab === "results" ? "workspace-tab-results" : ide.tab === "organizer" ? "workspace-tab-organizer" : "workspace-tab-organizer-preview"} className="min-h-0 flex-1 overflow-hidden">
            {ide.booting ? (
              <BootSkeleton />
            ) : (
              <>
                {/* The PERMANENT surfaces (Scan + Results) — conditionally rendered; they hold no long-running component work (a scan's state lives in the runner and the external store, not in the surface), so the unmount-on-switch the IDE always carried stays. */}
                {ide.tab !== "organizer" && ide.tab !== "organizer-preview" && (ide.tab === "results" ? (hasResults ? <ResultsView /> : scanCompleted ? (
                  <div className="dupexam-scroll flex h-full flex-col items-center justify-center gap-2 overflow-y-auto px-4 py-6 text-center">
                    <CircleCheck className="size-10 shrink-0 text-[var(--success)]" aria-hidden="true" />
                    <p className="max-w-xl text-balance text-sm font-medium">No duplicates found among {ide.files.length.toLocaleString()} scanned file{ide.files.length === 1 ? "" : "s"}.</p>
                    <p className="max-w-md text-balance text-xs text-[var(--text-muted)]">The tree you granted is clean under the current criteria — adjust the size bounds or enable similar matching in the Scan tab, then run another scan.</p>
                    {/* The read-only completion statistics (the honest final figures the scan closed on — read-only by construction: every row renders from the settled state, no control touches it). */}
                    <CleanScanSummary ide={ide} />
                    {/* The two affordances the user asked for: copy the summary, show the summary. */}
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                      <CopySummaryButton ide={ide} />
                      <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setSummaryDialogOpen(true)}>
                        <Table2 className="size-3.5" aria-hidden="true" /> Show the summary
                      </Button>
                    </div>
                  </div>
                ) : scanInterrupted ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                    <CircleStop className="size-10 text-[var(--warning)]" aria-hidden="true" />
                    <p className="text-sm font-medium">The last scan was {ide.scan.Phase === "error" ? "interrupted by an error" : "cancelled"} — these {ide.files.length.toLocaleString()} partial files are parked, not a clean result.</p>
                    <p className="max-w-md text-xs text-[var(--text-muted)]">Run the scan again for a complete picture of the granted roots.</p>
                  </div>
                ) : <WorkspaceWelcome />) : <ScanSurface />)}
                {/* The CLOSABLE organizer surfaces — KEEP-ALIVE: each renders in ONE STABLE TREE POSITION for as long as its tab is open (a className flip hides it, never a remount), so an in-flight analysis — a worker-pool fingerprint pass over thousands of files — and the picker drafts survive EVERY tab switch; only the tab's X close (or the session clear) unmounts them. */}
                {ide.organizerTabOpen && (
                  <div className={ide.tab === "organizer" ? "h-full" : "hidden"} aria-hidden={ide.tab === "organizer" ? undefined : true}>
                    <OrganizerTabBody />
                  </div>
                )}
                {ide.organizerPreviewOpen && (
                  <div className={ide.tab === "organizer-preview" ? "h-full" : "hidden"} aria-hidden={ide.tab === "organizer-preview" ? undefined : true}>
                    <OrganizerPreviewTabBody />
                  </div>
                )}
              </>
            )}
          </div>
          {/* The bottom output panel. */}
          {ide.bottomOpen && (
            <>
              {/* The drag gutter (double-click resets). */}
              <div className="dupexam-split-gutter dupexam-split-gutter-horizontal" role="separator" aria-orientation="horizontal" aria-label="Resize the output panel (double-click to reset)" onPointerDown={dragBottom} onDoubleClick={resetBottom} />
              <div className="flex shrink-0 flex-col border-t" style={{ height: layout.bottomHeight }} data-tutorial="bottom">
                {/* The header row (the count chip always shows BOTH — phase and entries, one labeled each). */}
                <div className="flex h-8 shrink-0 items-center gap-2 border-b bg-[var(--surface)] px-2.5">
                  <span className="text-xs font-medium">Output</span>
                  <span className="text-xs text-[var(--text-muted)]">·</span>
                  {(["log", "operations"] as const).map((entry) => (
                    <button key={entry} type="button" onClick={() => setBottomTab(entry)} aria-current={bottomTab === entry ? "true" : undefined} className={`rounded px-2.5 py-1 text-xs ${bottomTab === entry ? "bg-[var(--surface-hover)] font-medium text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`}>
                      {entry === "log" ? "Log" : "Operations"}
                    </button>
 ))}
                  <span className="ml-auto flex shrink-0 items-center gap-2 text-[10px] text-[var(--text-muted)]">
                    {scanning && <LivePhaseLabel />}
                    <span className="tabular" title="Log entries">
                      {ide.logCount} entries
                    </span>
                  </span>
                  <button type="button" onClick={() => ide.ToggleBottom()} aria-label="Close the output panel" title="Close the output panel (Ctrl+J)" className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)]">
                    <X className="size-3.5" />
                  </button>
                </div>
                {/* The tab body. */}
                <div className="dupexam-scroll min-h-0 flex-1">{bottomTab === "log" ? <LogView /> : <OperationsDialogBody historyLimit={200} />}</div>
              </div>
            </>
 )}
        </div>
      </div>
      {/* The status bar. */}
      <StatusFooter />
      {/* The overlays: palette, settings, the merged auxiliary modals, wizards. */}
      <CommandPalette />
      <SettingsDialog />
      <AuxDialogs />
      <ShortcutsDialog />
      <AboutDialog />
      <SupportDialog />
      <WizardDialog />
      {/* The app wizard (button-only: Help ▸ Run the app wizard, the welcome card, the command palette). */}
      {ide.appWizardOpen && (
        <AppWizard
          onFinish={(startTour) => {
            // The wizard closes; the tour chains only when the reader asked for it (the finish step's "Take the guided tour" button) or has never seen it — the tour's own first-run auto-start already covered the brand-new install, so this chain is the reader's explicit choice.
            const tourSeen = (() => {
              try {
                return localStorage.getItem(TOUR_SEEN_KEY) === "1";
              } catch {
                return true;
              }
            })();
            ide.CloseAppWizard();
            if (startTour || !tourSeen) {
              ide.StartTour();
            }
          }}
        />
      )}
      {/* The guided tour (spotlights each surface; docked bottom-RIGHT-of-center so it never stacks on the toasts). */}
      {ide.tourOpen && <GuidedTour onClose={() => ide.EndTour()} />}
      {/* The app-owned workspace context menu (the native right-click is suppressed everywhere except text entry). */}
      {workspaceMenu && (
        <div role="menu" aria-label="Workspace actions" className="fixed z-[70] min-w-56 overflow-hidden rounded-md border bg-[var(--surface)] py-1 text-xs shadow-lg" style={{ left: Math.max(8, Math.min(workspaceMenu.X, window.innerWidth - 300)), top: Math.max(8, Math.min(workspaceMenu.Y, Math.max(window.innerHeight - 420, 8))) }} onClick={(event) => event.stopPropagation()} ref={(node) => { if (node && document.activeElement?.getAttribute("role") !== "menuitem") { node.querySelector<HTMLElement>("button:not([disabled])")?.focus(); } }} onKeyDown={(event) => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not([disabled])")); const current = buttons.indexOf(document.activeElement as HTMLButtonElement); const next = event.key === "ArrowDown" ? buttons[Math.min(buttons.length - 1, current + 1)] : buttons[Math.max(0, current - 1)]; next?.focus(); } }}>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); ide.SetTab("scan"); }}>
            <ListTree className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> Go to the Scan tab <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">Ctrl+1</span>
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); ide.SetTab("results"); }}>
            <Table2 className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> Go to the Results tab <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">Ctrl+2</span>
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); ide.OpenOrganizer(); }}>
            <Boxes className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> The Smart Organizer tab <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">Ctrl+3</span>
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); ide.OpenOrganizerPreview(); }}>
            <FolderTree className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> The cluster preview tab <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">Ctrl+4</span>
          </button>
          <div className="my-1 border-t" />
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); ide.SelectAll(); }} disabled={ide.groups.length === 0}>
            <CheckSquare className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> Select all but the keepers <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">Ctrl+A</span>
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); ide.InvertSelection(); }} disabled={ide.groups.length === 0}>
            <ArrowDownUp className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> Invert the selection
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); ide.ClearSelection(); }} disabled={ide.selected.size === 0}>
            <Eraser className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> Clear the selection
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); void ide.CopyToClipboard([...ide.selected].map((idx) => ide.files[idx]?.Path ?? "").filter(Boolean).join("\n"), "path").then((wrote) => { if (wrote) { ide.Toast(`Copied ${ide.selected.size.toLocaleString()} selected path${ide.selected.size === 1 ? "" : "s"} to the clipboard.`, "info", "Paths copied"); } }); }} disabled={ide.selected.size === 0}>
            <ClipboardCopy className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> Copy the selected paths <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">Ctrl+Shift+C</span>
          </button>
          <div className="my-1 border-t" />
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); ide.TogglePalette(); }}>
            <Command className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> Command palette <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">Ctrl+K</span>
          </button>
          <button type="button" role="menuitem" className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-[var(--surface-hover)]" onClick={() => { setWorkspaceMenu(null); ide.OpenSettings(); }}>
            <Settings className="size-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" /> Settings <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)]">Ctrl+,</span>
          </button>
        </div>
 )}
      {/* The DESKTOP close guard — the IDE-styled exit confirmation (the desktop shell asks through window.dupexamDesktopClosePrompt before the window may actually close; the same themed dialog family the app uses, never an OS-styled native box on a healthy install). */}
      <Dialog open={desktopExitPrompt} onOpenChange={(open) => { if (!open) { pendingExitResolveRef.current?.(false); pendingExitResolveRef.current = null; setDesktopExitPrompt(false); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Exit DupeXam?</DialogTitle>
            <DialogDescription>A running scan stops at the next file — enumeration checkpoints and the recovery manifests let you resume or restore later. The audit log keeps everything already written.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => { pendingExitResolveRef.current?.(false); pendingExitResolveRef.current = null; setDesktopExitPrompt(false); }}>Cancel</Button>
            <Button variant="destructive" onClick={() => { desktopExitBypassRef.current = true; pendingExitResolveRef.current?.(true); pendingExitResolveRef.current = null; setDesktopExitPrompt(false); }}>
              <LogOut className="size-4" aria-hidden="true" /> Exit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* The clean-scan summary dialog (the Show-the-summary button on the clean-tree empty state). */}
      <SummaryDialog ide={ide} open={summaryDialogOpen} onClose={() => setSummaryDialogOpen(false)} />
      {/* The always-mounted progress mirror: the document title + the desktop taskbar button track the live scan percent from the SHELL level, and every terminal phase (done, cancelled, error) clears them — the old per-surface writer unmounted with the Results tab jump and the taskbar stayed lodged at the last ratio. */}
      <ScanProgressMirror />
      {/* The styled-tooltip layer: every native title attribute in the workbench (the duplicate rows' and gallery tiles' paths first among them) renders through the app's own tooltip card — one document-level runtime, gated by the Interface ▸ hint-tooltips setting. */}
      <StyledTooltips />
      <ToastStack />
    </div>
 );
}

/** The IDE page export. */
export default function IdePage() {
  // The provider wraps the shell (ModalHost nests inside IdeProvider).
  return (
    <IdeProvider>
      <IdeShell />
    </IdeProvider>
 );
}
