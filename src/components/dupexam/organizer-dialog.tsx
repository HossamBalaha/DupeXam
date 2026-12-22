"use client";

/** The Smart Organizer's WORKSPACE TAB surfaces (the Organize menu's single entry opens the closable third tab; a completed analysis opens the closable fourth tab — the cluster preview rendered like the Results tab so the collected groups are reviewable BEFORE anything moves). The tab carries the modal's whole contract — pick a root, pick a deterministic technique, analyze (the fingerprint pass over the auto-governed worker lanes), review the preview, dry-run, then organize with the checksum-validated `.recovery` manifest + the IndexedDB backup landing BEFORE the first byte moves — plus the live detail panel: selecting a technique auto-shows HOW it works, WHAT it detects and WHAT the output is. One shared run store serves both tab instances (a run started in either surface reports its live progress in both, and one cancel stops it). */

import * as React from "react";
import "katex/dist/katex.min.css";
import { AlertTriangle, ArrowDownUp, Boxes, CalendarClock, ChevronRight, CircleCheck, Columns2, Copy, File as FileGlyph, FileText, Fingerprint, FolderOpen, FolderTree, Images, Info, Layers, ListChecks, Pause, Play, Regex, Rows3, ScanSearch, Search, Type, Undo2, Wand2, X, ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { useFocusTrap } from "@/components/ui/focus-trap";
import { MathText } from "@/components/dupexam/math-text";
import { MediaThumb } from "@/components/dupexam/media-thumb";
import { useIde, IsScanning, type OrganizerSession } from "@/components/dupexam/ide-state";
import { SetOrganizerAnalyzing } from "@/lib/dupexam/organizer-analyzing";
import { ProbeTreeDrift, BuildDriftSample } from "@/lib/dupexam/tree-drift";
import { SetLiveOrganizerStats, EmptyOrganizerStats, GetLiveOrganizerStats, useLiveOrganizerStats, WaitForOrganizerResume, WakeOrganizerWaiters, type OrganizerAnalysisPhase } from "@/lib/dupexam/organizer-stats";
import { LAYOUT_KEYS } from "@/lib/dupexam/config";
import { DownloadText, FormatBytes, FormatDate, FormatDurationMs, ParseSize } from "@/lib/dupexam/utils";
import { Logger } from "@/lib/dupexam/logger";
import { GetDesktopBridge, OpenFileWithDefaultApp, RevealFileInFolder } from "@/lib/dupexam/fs-compat";
import { OrganizerPool } from "@/lib/dupexam/organizer-pool";
import { RuleBuilderCore } from "@/components/dupexam/rule-builder";
import {
  BuildOrganizePlan, ExecuteOrganize, LoadRuleSets, SaveRuleSets, TechniqueById, EXTENSION_CATEGORIES, ExportRuleSetJson, ImportRuleSetJson, ORGANIZE_TECHNIQUES,
  type OrganizeFile, type OrganizePlan, type OrganizeTechniqueId, type OrganizeRuleSet, type OrganizeTechnique,
} from "@/lib/dupexam/organizer";

/** The family labels + glyphs (the picker's groups — the technique registry's four families). */
const FAMILY_META: Record<string, { Label: string; Icon: React.ComponentType<{ className?: string }>; Blurb: string }> = {
  type: { Label: "By type", Icon: Type, Blurb: "The name the file carries, or the bytes it truly is." },
  date: { Label: "By date", Icon: CalendarClock, Blurb: "A YYYY/MM/DD hierarchy from the file's own clocks." },
  content: { Label: "By content", Icon: Fingerprint, Blurb: "The bytes themselves — similarity, identity, randomness, structure, color, flow." },
  pattern: { Label: "By pattern", Icon: Regex, Blurb: "Your own rules: regular expressions and the visual rule builder." },
};

/** One step of the analyze flow (the status strip). */
type Phase = "idle" | "enumerating" | "fingerprinting" | "planning" | "ready" | "done";

/* ── THE SHARED RUN STORE (one live organize run, reported in both tab surfaces) ── */

/** The live run state (a run started from either tab surfaces in both, and one cancel stops it). */
interface OrganizerRunState {
  /** True while the move loop works. */
  Running: boolean;
  /** The done count. */
  Done: number;
  /** The total count. */
  Total: number;
  /** The last destination path. */
  Last: string;
  /** The running operation's id ("" while none). */
  OpId: string;
}

/** The module-level run state + its listener set (the same external-store pattern the live scan stats use — a run's 8-10 Hz progress ticks re-render only the run panels, never the whole IDE). */
let organizerRun: OrganizerRunState = { Running: false, Done: 0, Total: 0, Last: "", OpId: "" };
const runListeners = new Set<() => void>();

/** Merge one patch into the shared run state and notify the subscribers. */
function SetOrganizerRun(patch: Partial<OrganizerRunState>): void {
  organizerRun = { ...organizerRun, ...patch };
  runListeners.forEach((listener) => listener());
}

/** The subscription registrar (useSyncExternalStore's subscribe). */
function SubscribeOrganizerRun(listener: () => void): () => void {
  runListeners.add(listener);
  return () => runListeners.delete(listener);
}

/** The live snapshot reader. */
function GetOrganizerRun(): OrganizerRunState {
  return organizerRun;
}

/** The React hook — the run panels re-render on every patch; every other component does not. */
function useOrganizerRun(): OrganizerRunState {
  return React.useSyncExternalStore(SubscribeOrganizerRun, GetOrganizerRun, GetOrganizerRun);
}

/** The run cancel probe (module-level — the cancel button in EITHER surface flips the ONE flag). */
let organizerRunCancel = false;

/** The auto-stop reason (the resume-time drift gate writes it — the analysis's own cancelled branches then tell the user WHY it stopped itself instead of a bare “cancelled”). */
let organizerAutoStopReason = "";

/** Request the running organize run to stop at the next file (the finished files stay moved; the manifest carries the truth). */
function RequestOrganizerRunCancel(): void {
  organizerRunCancel = true;
}

/* ── THE ANALYSIS STATISTICS WINDOW (the scan's statistics card mirrored) ─── */

/** The live analysis-statistics card — the organizer's mirror of the scan card's live half: the phase chip strip (Enumerating → Reading samples → Building the plan, the scan's own pulse styling), the enumerated file/byte pair, the sample-read done/total bar, the failure board, the lane figure, the stage clock and the last-file line ("what is happening right now" — the scan's Enumerating [file] contract). Reads ONLY the external organizer-stats store: the 8-10 Hz ticks re-render this card, never the IDE. */
function OrganizerAnalysisStatsCard() {
  // The live store (the runner's hot ticks).
  const live = useLiveOrganizerStats();
  // The ticking clock (a 1 Hz re-render for the elapsed/stage durations only). The NOW figure rides the STATE — Date.now() is called inside the interval EFFECT (the render-purity rule: an impure call in the render body yields unstable results), and the render derives both durations from the same frozen instant.
  const [now, setNow] = React.useState(0);
  React.useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const elapsedMs = live.StartedAt > 0 && now > live.StartedAt ? now - live.StartedAt : 0;
  const stageMs = live.StageStartedAt > 0 && now > live.StageStartedAt ? now - live.StageStartedAt : 0;
  // The phase chips (the scan's stage-tracker rhythm).
  const phases: { Id: OrganizerAnalysisPhase; Label: string }[] = [
    { Id: "enumerating", Label: "Enumerating" },
    { Id: "fingerprinting", Label: "Reading samples" },
    { Id: "planning", Label: "Building the plan" },
  ];
  const activeIndex = phases.findIndex((entry) => entry.Id === live.Phase);
  const sampleRatio = live.SamplesTotal > 0 ? Math.min(1, live.SamplesDone / live.SamplesTotal) : 0;
  return (
    <div className="rounded border bg-[var(--surface)] p-3" data-testid="organizer-analysis-stats">
      {/* The header: the live phase + the paused mark + the clocks (the scan card's header row). */}
      <div className="flex flex-wrap items-center gap-2">
        <span className={`size-2 shrink-0 rounded-full bg-[var(--primary)] ${live.Paused ? "" : "animate-pulse"}`} aria-hidden="true" />
        <span className="text-sm font-medium">{live.Paused ? `Analyzing — paused (${phases[activeIndex]?.Label ?? live.Phase})` : `Analyzing — ${phases[activeIndex]?.Label ?? live.Phase}`}</span>
        <span className="ml-auto tabular text-[11px] text-[var(--text-muted)]" title="The time since this analysis started">{elapsedMs > 0 ? `running for ${FormatDurationMs(elapsedMs)}` : "starting…"}</span>
      </div>
      {/* The phase chip strip (the scan's pipeline-stage tracker). */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5" role="list" aria-label="Analysis phases">
        {phases.map((entry, idx) => (
          <span key={entry.Id} role="listitem" className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${idx === activeIndex && !live.Paused ? "dupexam-scan-pulse border-[var(--primary)] text-[var(--primary)]" : idx < activeIndex ? "border-[var(--success)]/50 text-[var(--success)]" : "text-[var(--text-muted)]"}`}>
            {idx < activeIndex ? "✓" : idx === activeIndex ? (live.Paused ? "⏸" : "▶") : "·"} {entry.Label}
          </span>
        ))}
      </div>
      {/* The live figures grid (the scan's StatCard rows, condensed to the organizer's own counters). */}
      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded border bg-[var(--surface-hover)] px-2.5 py-1.5">
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Enumerated</div>
          <div className="tabular text-sm font-semibold">{live.FilesSeen.toLocaleString()} <span className="text-[10px] font-normal text-[var(--text-muted)]">files</span></div>
        </div>
        <div className="rounded border bg-[var(--surface-hover)] px-2.5 py-1.5">
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Bytes seen</div>
          <div className="tabular text-sm font-semibold">{FormatBytes(live.BytesSeen)}</div>
        </div>
        <div className="rounded border bg-[var(--surface-hover)] px-2.5 py-1.5">
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Samples read</div>
          <div className="tabular text-sm font-semibold">{live.SamplesTotal > 0 ? `${live.SamplesDone.toLocaleString()} / ${live.SamplesTotal.toLocaleString()}` : "—"}</div>
        </div>
        <div className="rounded border bg-[var(--surface-hover)] px-2.5 py-1.5">
          <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Read failures</div>
          <div className={`tabular text-sm font-semibold ${live.SamplesFailed > 0 ? "text-[var(--danger)]" : ""}`}>{live.SamplesFailed > 0 ? live.SamplesFailed.toLocaleString() : "—"}</div>
        </div>
      </div>
      {/* The sample-read progress bar (the scan's shimmer contract — indeterminate while enumerating, determinate while the samples read). */}
      {live.SamplesTotal > 0 && (
        <div className="mt-2.5 h-1.5 overflow-hidden rounded bg-[var(--surface-hover)]" role="progressbar" aria-valuenow={Math.round(sampleRatio * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Sample reading progress">
          <div className={`relative h-full bg-[var(--primary)] transition-[width] duration-200 ${sampleRatio > 0 && sampleRatio < 1 ? "dupexam-scan-shimmer" : ""}`} style={{ width: `${Math.round(sampleRatio * 100)}%` }} />
        </div>
      )}
      {/* The "what is happening right now" line (the scan's Enumerating [file] contract): the last file a lane reported, the lane figure and the stage clock. */}
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
        {live.LastFile && <span className="min-w-0 max-w-full truncate font-mono" title={live.LastFile}>Reading {live.LastFile}</span>}
        {live.Lanes > 0 && <span title="The worker lanes the fingerprint pool sized to (the same 1-32 lane governance the scan uses)">{live.Lanes.toLocaleString()} lane{live.Lanes === 1 ? "" : "s"}</span>}
        {live.InlineFallback && <span title="The worker lanes were unavailable in this environment — the samples read on the main thread, honestly slower">main-thread fallback</span>}
        <span className="ml-auto tabular" title="The time in the current phase">{stageMs > 0 ? `this phase ${FormatDurationMs(stageMs)}` : ""}</span>
      </div>
      {/* The failure board (the first distinct reasons — the same honest naming the completion toast carries). */}
      {live.FailureReasons.length > 0 && (
        <p className="mt-1.5 rounded border border-dashed px-2 py-1.5 text-[10px] leading-relaxed text-[var(--text-muted)]">
          {live.SamplesFailed > 0 ? `${live.SamplesFailed.toLocaleString()} read failure${live.SamplesFailed === 1 ? "" : "s"} so far — ` : ""}{live.FailureReasons.slice(0, 2).join("; ")}
        </p>
      )}
    </div>
  );
}

/* ── THE TECHNIQUE DETAIL PANEL (auto-changing with the picker) ─────────────── */

/** The live detail panel: HOW the selected technique works, WHAT it detects and WHAT the output is — three labeled rows that swap the instant the picker moves (the selection IS the explanation). */
function TechniqueDetailPanel({ descriptor, threshold }: { descriptor: OrganizeTechnique; threshold: number }) {
  // The family blurb (the picker group's one-liner).
  const family = FAMILY_META[descriptor.Family];
  return (
    <div className="space-y-2 rounded-md border bg-[var(--surface-hover)] p-3" aria-live="polite">
      {/* The header — the technique's family + the needs-content badge. */}
      <div className="flex flex-wrap items-center gap-2">
        {family ? <family.Icon className="size-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" /> : null}
        <span className="text-xs font-semibold">{family?.Label ?? "Technique"} · {descriptor.Label}</span>
        {descriptor.NeedsContent && <span className="rounded-full border border-[var(--primary)]/50 px-1.5 py-0.5 text-[9px] font-medium text-[var(--primary)]" title="The technique reads a small head sample of every file in the worker lanes before the plan builds">reads bytes · worker lanes</span>}
      </div>
      {/* The three detail rows — how it works, what it detects, the output. The HOW and DETECTS rows render through MathText: the $LaTeX$ segments in the technique registry (the Jaccard fraction, the Shannon sum, the Hamming popcount, the Bhattacharyya root) render as real equations, and plain prose passes through untouched. */}
      <div className="space-y-1.5">
        <div className="flex items-start gap-1.5">
          <span className="mt-0.5 shrink-0 rounded bg-[var(--surface)] px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">How it works</span>
          <p className="dupexam-math-row min-w-0 flex-1 text-[11px] leading-relaxed"><MathText>{descriptor.How}</MathText></p>
        </div>
        <div className="flex items-start gap-1.5">
          <span className="mt-0.5 shrink-0 rounded bg-[var(--surface)] px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">What it detects</span>
          <p className="dupexam-math-row min-w-0 flex-1 text-[11px] leading-relaxed"><MathText>{descriptor.Detects}</MathText></p>
        </div>
        <div className="flex items-start gap-1.5">
          <span className="mt-0.5 shrink-0 rounded bg-[var(--surface)] px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">The output</span>
          <p className="min-w-0 flex-1 font-mono text-[10px] leading-relaxed break-words">{descriptor.Output}</p>
        </div>
      </div>
      {/* The threshold line (the gated techniques name the live slider value's meaning). */}
      {descriptor.Threshold !== "none" && (
        <p className="flex items-start gap-1.5 border-t pt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
          <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          {descriptor.Threshold === "similarity"
            ? `The live floor is ${threshold.toFixed(2)} — a file joins a cluster only when the measured similarity reaches it (higher = tighter, smaller clusters).`
            : descriptor.Id === "content-simhash"
              ? `The live ceiling is ${Math.round(threshold)} Hamming bits — a file joins only when its 64-bit fingerprint differs from the cluster's founder in at most that many positions.`
              : `The live ceiling is ${threshold.toFixed(2)} — a file joins only when the measured distance stays under it (lower = tighter, smaller clusters).`}
        </p>
      )}
    </div>
  );
}

/* ── THE SHARED RUN PANEL (the guarded move loop — both tabs render it) ─────── */

/** The shared organize-run panel: the dry-run and the real organize buttons, the live progress bar and the cancel — the ONE shared run store backs it, so a run started here reports in the other tab too and one cancel stops it. */
function OrganizeRunPanel({ session, compact }: { session: OrganizerSession; compact?: boolean }) {
  // The IDE context.
  const ide = useIde();
  // The shared live run (the external store — re-renders this panel only).
  const run = useOrganizerRun();
  // The root the session analyzed (the run replays against the same grant; a root removed since the analysis refuses the run).
  const root = ide.roots.find((entry) => entry.Name.toLowerCase() === session.RootName.toLowerCase()) ?? null;
  // The scan guard (an organizing run while a scan works over the same tree would race the enumeration).
  const scanning = IsScanning(ide.scan);
  // The privacy-scrub toggle (EXIF/ID3 strip on move — the desktop build rewrites the header region in place; the browser build cannot rewrite bytes in a granted folder and the toast says so).
  const [stripMetadata, setStripMetadata] = React.useState(false);
  // The run launch (the dry-run report or the guarded move loop).
  const launch = async (dryRun: boolean) => {
    if (!root) {
      ide.Toast(`The folder “${session.RootName}” is no longer granted — re-grant it in the Sources sidebar, then run again.`, "warning", "Root missing");
      return;
    }
    if (scanning) {
      ide.Toast("A scan is running over the roots — wait for it to settle or cancel it first (the organizer's moves and the scan's walk would race the same tree).", "warning", "Scan in progress");
      return;
    }
    // The staleness gate: a restore, a disposition or another organization already moved files since this analysis enumerated them — the plan's file list no longer matches the disk. The PROCEED-OR-RE-ANALYZE modal mirrors the results board's stale gate: the executor still verifies every file before it moves (a file that moved simply fails its check and lands in the report), so proceeding is guarded — but the user decides knowingly instead of being flatly refused.
    if (session.TreeVersion !== ide.treeVersion) {
      const proceed = await import("@/components/dupexam/dialog-host").then(({ GetModalApi }) => GetModalApi().Confirm(
        "The analysis is out of date — proceed anyway?",
        `The tree changed since this analysis ran: a restore, a disposition or another organization moved files, so the plan's ${session.Plan.Entries.length.toLocaleString()} file paths may no longer match the disk. Organizing on it can skip the moved files or land the wrong ones together.\n\nRe-analyze first for a trustworthy plan, or proceed anyway (every file is still verified before it moves — a file that moved simply fails its check and lands in the report).`,
        { destructive: true, confirmLabel: "Proceed anyway", cancelLabel: "Re-analyze first" },
      ));
      if (!proceed) {
        ide.OpenOrganizer();
        ide.Toast("Re-analyze in the Smart Organizer first — the fresh plan replaces the out-of-date one.", "info", "Back to the analysis");
        return;
      }
      ide.Toast("Proceeding on the out-of-date plan — every file is still verified before it moves.", "warning", "Organizing an out-of-date plan");
    }
    // The settled guard: this plan already organized — a second run would double-move.
    if (session.Settled) {
      ide.Toast("This plan already organized its files — run a fresh analysis before organizing again.", "info", "Already organized");
      return;
    }
    // The one-run gate (a second click while a run works changes nothing).
    if (GetOrganizerRun().Running) {
      return;
    }
    organizerRunCancel = false;
    SetOrganizerRun({ Running: true, Done: 0, Total: session.Plan.Entries.length, Last: "", OpId: "" });
    try {
      // The privacy-scrub honesty gate (the browser build cannot rewrite bytes in a granted folder — the strip silently degrades to nothing without this toast naming it).
      if (stripMetadata && !dryRun) {
        const bridge = GetDesktopBridge();
        if (!bridge?.stripMetadata) {
          ide.Toast("The metadata strip needs the desktop build — in this browser the files move with their EXIF/ID3 tags intact.", "warning", "Strip unavailable");
        }
      }
      const outcome = await ExecuteOrganize({
        Root: root,
        Files: session.Files,
        Plan: session.Plan,
        DestinationFolder: session.DestinationFolder,
        ConflictPolicy: session.ConflictPolicy,
        DryRun: dryRun,
        StripMetadata: stripMetadata,
        ChunkBytes: ide.settings.performance.hashChunk,
        // The 100ms throttle (the executor ticks PER FILE — the store notifies both mounted run panels each time; the scan pipeline's own MakeThrottle cadence).
        OnProgress: (() => { let lastTick = 0; return (done: number, total: number, last: string) => { const now = Date.now(); if (now - lastTick >= 100 || done === total) { lastTick = now; SetOrganizerRun({ Done: done, Total: total, Last: last }); } }; })(),
        ShouldCancel: () => organizerRunCancel,
      });
      SetOrganizerRun({ Running: false, OpId: outcome.OpId });
      // The outcome toasts (the manifest's landing is named in every non-dry line).
      if (dryRun) {
        // The vanished line (the report names the stale plan rows the real run would skip — the toast carries it too so the skip count never reads as an unexplained mystery).
        const dryVanishedLine = outcome.VanishedCount ? ` ${outcome.VanishedCount.toLocaleString()} source${outcome.VanishedCount === 1 ? " was" : "s were"} already gone (stale plan rows — re-analyze for a fresh plan).` : "";
        ide.Toast(`The dry run listed ${outcome.DryRunLines.length.toLocaleString()} destination lines — nothing moved, nothing created.${dryVanishedLine}`, "info", "Dry run complete");
      } else if (outcome.Reason) {
        ide.Toast(outcome.Reason, "danger", "Organize refused");
      } else {
        // A CANCELLED run is neither a success nor a settled plan: the toast names the partial
        // board, the epoch still bumps (the finished files DID move) but the session stays
        // UNSETTLED — the same plan's re-run is safe (the same-folder guard skips the moved
        // files) and beats a full re-analysis after an accidental cancel.
        if (outcome.Cancelled) {
          ide.BumpTreeVersion();
          ide.Toast(`The organization was cancelled partway — ${outcome.Succeeded.toLocaleString()} files moved, the rest stay in place. Re-running the same plan skips the moved files.`, "warning", "Organize cancelled");
        } else {
          // The tree changed: the epoch bumps (the results table's banner wakes; the session marks settled so the same plan never double-moves; a re-analysis re-enumerates the organized tree fresh).
          ide.BumpTreeVersion();
          ide.MarkOrganizerSessionSettled();
          const manifestLine = outcome.ManifestOk ? `the recovery manifest ${outcome.OpId}.recovery landed in “${root.Name}” first` : "the recovery manifest could NOT be written — nothing moved";
          // The vanished-source line (files that were missing at move time — named so the skip count never reads as an unexplained mystery).
          const vanishedLine = outcome.VanishedCount ? `${outcome.VanishedCount.toLocaleString()} source${outcome.VanishedCount === 1 ? " was" : "s were"} already gone (stale plan rows — re-analyze for a fresh plan)` : "";
          const skipLine = `${outcome.Skipped.toLocaleString()} skipped${vanishedLine ? ` — ${vanishedLine}` : ""}`;
          ide.Toast(`Organized ${outcome.Succeeded.toLocaleString()} files into “${session.DestinationFolder}/” (${skipLine}, ${outcome.Failed.toLocaleString()} failed) — ${manifestLine}. Undo it from Organize ▸ Undo last organization.`, outcome.Failed || !outcome.ManifestOk ? "warning" : "success", "Organization complete");
        }
      }
    } catch (error) {
      SetOrganizerRun({ Running: false });
      Logger.Error("The organizer run failed", String((error as Error)?.message ?? error));
      ide.Toast(`The run failed: ${String((error as Error)?.message ?? error)}`, "danger", "Organize failed");
    }
  };
  return (
    <div className="space-y-2">
      {/* The button row. */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => void launch(true)} disabled={run.Running || scanning || session.Plan.Entries.length === 0} title="Lists the exact destination paths — nothing moves, nothing is created">
          <ListChecks className="size-3.5" /> Dry run
        </Button>
        <Button size="sm" onClick={() => void launch(false)} disabled={run.Running || scanning || session.Plan.Entries.length === 0 || session.Settled} title={session.Settled ? "This plan already organized its files — run a fresh analysis" : `Moves ${session.Plan.Entries.length.toLocaleString()} files into ${session.DestinationFolder}/ — the checksum-validated recovery manifest + the IndexedDB backup land BEFORE the first byte moves`}>
          {run.Running ? <span className="size-3.5 animate-pulse">…</span> : <Play className="size-3.5" />}
          {run.Running ? "Organizing…" : `Organize ${session.Plan.Entries.length.toLocaleString()} files`}
        </Button>
        {!compact && <span className="text-[11px] text-[var(--text-muted)]">{session.Plan.Clusters.length.toLocaleString()} clusters · {session.Plan.Unmatched.toLocaleString()} stay put</span>}
      </div>
      {/* The privacy-scrub toggle (EXIF/ID3 strip on move — the desktop build rewrites the header region in place; the browser build cannot and the toast names it at launch). */}
      <label className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
        <input type="checkbox" checked={stripMetadata} onChange={(event) => setStripMetadata(event.target.checked)} className="size-3.5 accent-[var(--primary)]" disabled={run.Running} />
        Strip EXIF/ID3 metadata when moving (privacy scrubbing — the desktop build rewrites the header region in place)
      </label>
      {/* The live progress strip. */}
      {run.Running && (
        <div className="space-y-1">
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-hover)]">
            <div className="h-full rounded-full bg-[var(--primary)] transition-[width]" style={{ width: `${run.Total > 0 ? Math.round((run.Done / run.Total) * 100) : 0}%` }} />
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span className="min-w-0 truncate font-mono">{run.Done.toLocaleString()} / {run.Total.toLocaleString()} — {run.Last || "(starting)"}</span>
            <button type="button" onClick={() => RequestOrganizerRunCancel()} className="shrink-0 rounded px-1.5 py-0.5 text-[var(--danger)] hover:bg-[var(--surface-hover)]">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── THE SMART ORGANIZER TAB (the modal's whole contract, as a workspace tab) ─ */


/** The technique presets — one-click sensible combos for the common organization jobs (the easy path into the registry: pick a preset, the technique + its threshold arm, the detail panel explains the rest). */
/** The 150ms settled-value hook (the sibling results filter's cadence — import-parity without a shared module). */
function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}

const ORGANIZE_PRESETS: { Id: string; Label: string; Technique: OrganizeTechniqueId; Threshold?: number; When: string }[] = [
  { Id: "tidy-types", Label: "Tidy by type", Technique: "ext", When: "A mixed dump of photos, documents and installers into clean type folders — the safest first run." },
  { Id: "by-year", Label: "Photos by year", Technique: "date-modified", When: "Camera dumps and download piles into a YYYY/MM/DD hierarchy." },
  { Id: "near-dupes", Label: "Near-duplicate photos", Technique: "content-histogram", When: "Burst shots and edited copies whose pixels are close but not identical." },
  { Id: "same-docs", Label: "Same-looking documents", Technique: "content-jaccard", When: "Revised drafts and re-exported PDFs whose text overlaps heavily." },
  { Id: "camera-regex", Label: "Camera names (regex)", Technique: "pattern-regex", When: "IMG_1234.jpg style names grouped by their own naming pattern." },
  { Id: "my-rules", Label: "My rule set", Technique: "rules", When: "The folders YOU defined in the rule builder — the most advanced and the most personal." },
];

/** The Smart Organizer tab body: the pickers and the analysis on the left, the auto-changing technique detail panel on the right, the cluster summary once the analysis lands — and the analysis opens the cluster-preview tab automatically (the same scan-then-results rhythm the scanner carries). */
export function OrganizerTabBody() {
  // The IDE context.
  const ide = useIde();
  // The shared live run (the tab's own run panel reads it too — the strip below renders in the preview tab as well).
  const run = useOrganizerRun();
  // The chosen technique (the menu's hand-off consumed once, then the picker owns it; a restored session's technique initializes it).
  const [technique, setTechnique] = React.useState<OrganizeTechniqueId>(() => ide.organizerSession?.Technique ?? "ext");
  React.useEffect(() => {
    if (ide.organizerTechnique) {
      setTechnique(ide.organizerTechnique);
      ide.ConsumeOrganizerTechnique();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the consumption runs once per hand-off, on the hand-off only.
  }, [ide.organizerTechnique]);
  // The chosen root index (the session's root first, then the first root by default).
  const [rootIdx, setRootIdx] = React.useState(() => Math.max(0, ide.roots.findIndex((entry) => entry.Name.toLowerCase() === (ide.organizerSession?.RootName ?? "").toLowerCase())));
  // The root-index CLAMP (the roots list is live under this keep-alive tab): a stale index pointed past the end whenever the roots shrank (root 3 selected, all roots removed, one folder dropped in) — the picker VISUALLY fell back to its first option while `ide.roots[rootIdx]` stayed undefined, so the Analyze button read "no root" and never re-enabled although a granted root sat right there in the select. The clamp re-aligns the state with what the picker displays, and a re-alignment after a SHRINK resets the plan (the old plan named a root that no longer exists).
  const rootCount = ide.roots.length;
  React.useEffect(() => {
    setRootIdx((prev) => {
      if (rootCount === 0) {
        return prev === 0 ? prev : 0;
      }
      return prev >= rootCount || prev < 0 ? rootCount - 1 : prev;
    });
  }, [rootCount]);
  // The threshold (the technique's default; re-arms on a technique switch — one numeric state serves the similarity floors, the fractional distance ceilings and the integer Hamming ceiling alike).
  const [threshold, setThreshold] = React.useState(() => ide.organizerSession?.Descriptor.DefaultThreshold || TechniqueById("ext").DefaultThreshold || 0.6);
  // The regex draft.
  const [regex, setRegex] = React.useState("^(\\d{4})-(\\d{2})");
  // The chosen rule set.
  const [ruleSets, setRuleSets] = React.useState<OrganizeRuleSet[]>(() => LoadRuleSets());
  const [ruleSetId, setRuleSetId] = React.useState("");
  // The embedded rule builder's open flag (the tab's right column carries the builder beside the technique panel — compose a set and use it without leaving the organizer).
  const [builderOpen, setBuilderOpen] = React.useState(false);
  // The destination folder draft (the session's destination restores after a close/reopen).
  const [destination, setDestination] = React.useState(() => ide.organizerSession?.DestinationFolder ?? ide.settings.organization.destinationFolder);
  // The conflict policy.
  const [conflict, setConflict] = React.useState<"suffix" | "skip" | "overwrite">(() => ide.organizerSession?.ConflictPolicy ?? ide.settings.organization.conflictPolicy);
  // The dry-run toggle.
  const [dryRun, setDryRun] = React.useState(() => ide.organizerSession?.DryRun ?? ide.settings.organization.dryRunDefault);
  // The analysis state (the local plan mirror — the shared session carries it across the tab close).
  const [phase, setPhase] = React.useState<Phase>(ide.organizerSession ? "ready" : "idle");
  const [status, setStatus] = React.useState("");
  const [files, setFiles] = React.useState<OrganizeFile[]>([]);
  const [plan, setPlan] = React.useState<OrganizePlan | null>(ide.organizerSession?.Plan ?? null);
  // The largest cluster by bytes (computed ONCE per plan — the old inline `slice().sort()[0]` ran the full sort on every render, and the preview tab re-renders at ~10 Hz during an organize run).
  const topClusterKey = React.useMemo(() => (plan && plan.Clusters.length > 0 ? [...plan.Clusters].sort((a, b) => b.Bytes - a.Bytes)[0].Key : null), [plan]);
  // The cancel probe (the analysis).
  const cancelAnalyzeRef = React.useRef(false);
  // The pause probe + the paused flag (the scan's own mirror: the PAUSE parks the analysis between files — the pool dispatches nothing further while paused, an in-flight head-sample read finishes in under a second, and the resume pulse re-pumps the queue).
  const pauseAnalyzeRef = React.useRef(false);
  const [analyzePaused, setAnalyzePaused] = React.useState(false);
  // The technique-explanation modal (the "?" affordance opens it; Escape closes — a window listener, because a backdrop div carries no focus).
  const [techniqueModalOpen, setTechniqueModalOpen] = React.useState(false);
  // The modal's focus trap (the shared primitive — the Tab cycle stays inside the explanation, and the closing restores the "?" button's focus).
  const techniqueModalTrap = useFocusTrap(techniqueModalOpen);
  React.useEffect(() => {
    if (!techniqueModalOpen) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTechniqueModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [techniqueModalOpen]);
  // The active pool (one analysis at a time).
  const poolRef = React.useRef<OrganizerPool | null>(null);
  // The cleanup on unmount (a closed tab never leaves lanes alive).
  React.useEffect(() => () => {
    poolRef.current?.Cancel();
    poolRef.current = null;
    cancelAnalyzeRef.current = true;
  }, []);

  /** The embedded builder's "use this set now": switch to the rules technique and pick the just-saved set (the analysis stays one click away). */
  const ApplySavedSet = (set: OrganizeRuleSet) => {
    setTechnique("rules");
    setRuleSetId(set.Id);
    setRuleSets(LoadRuleSets());
    setPlan(null);
    setPhase("idle");
    ide.Toast(`The ${set.Label} rule set is picked — press Analyze to build its plan.`, "success", "Rule set ready");
  };

  // The descriptor + the threshold re-arm on a technique switch.
  const descriptor = TechniqueById(technique);
  React.useEffect(() => {
    // The rules-technique hand-off (MAJOR 7): picking the Rule Builder technique with NO saved sets opens the embedded builder card on its own — the picker's empty state points here, so the user never hunts for the compose surface (a set saved from the card arms the technique in one click through ApplySavedSet).
    if (technique === "rules" && LoadRuleSets().length === 0) {
      setBuilderOpen(true);
    }
    // The Settings ▸ Organization knobs (jaccardFloor, simhashBits, histogramDistance, markovDistance) serve as the per-technique armed defaults — the four rows were written but never read before.
    const orgSettings = ide.settings.organization;
    const techniqueDefaults: Partial<Record<OrganizeTechniqueId, number>> = {
      "content-jaccard": orgSettings.jaccardFloor,
      "content-simhash": orgSettings.simhashBits,
      "content-histogram": orgSettings.histogramDistance,
      "content-markov": orgSettings.markovDistance,
    };
    setThreshold(techniqueDefaults[technique] ?? descriptor.DefaultThreshold);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the threshold re-arms on a technique switch only.
  }, [technique]);

  // The session's run-side fields stay in sync with the drafts (the user edits the destination, the policy or the dry-run default AFTER an analysis — the shared session the preview tab and both run panels read must carry the LIVE choices, not the analysis-time ones).
  React.useEffect(() => {
    if (!ide.organizerSession || phase !== "ready") {
      return;
    }
    if (ide.organizerSession.DestinationFolder === destination && ide.organizerSession.ConflictPolicy === conflict && ide.organizerSession.DryRun === dryRun) {
      return;
    }
    ide.SetOrganizerSession({ ...ide.organizerSession, DestinationFolder: destination, ConflictPolicy: conflict, DryRun: dryRun });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the sync runs on the drafts' change only (the session reference rides the read).
  }, [destination, conflict, dryRun, phase]);

  // The scanning lock (an analysis while a scan works over the same tree would race the enumeration; the RUN carries its own guard in the shared panel).
  const scanning = IsScanning(ide.scan);
  // The chosen root.
  const root = ide.roots[rootIdx] ?? null;

  /** Enumerate the chosen root into the organizer's file array (the walk is read-only; the content techniques fetch the File objects lazily through the grant). */
  const enumerateRoot = async (): Promise<OrganizeFile[]> => {
    if (!root) {
      return [];
    }
    // The granted walk (the same provider abstraction the scan uses — FS-API handles or the staged input map).
    const enumerated: OrganizeFile[] = [];
    for await (const entry of root.Granted.Enumerate()) {
      // The hidden-file skip (the same convention the scanner applies — a dot-prefixed segment never organizes).
      if (entry.RelPath.split("/").some((segment) => segment.startsWith("."))) {
        continue;
      }
      // The destination tree itself never re-organizes (a second run over an organized root stays idempotent).
      if (entry.RelPath.startsWith(`${destination}/`) || entry.RelPath === destination) {
        continue;
      }
      const name = entry.RelPath.split("/").pop() ?? entry.RelPath;
      enumerated.push({
        Idx: enumerated.length,
        RelPath: entry.RelPath,
        Name: name,
        // The dot guard (a dotless name's lastIndexOf is -1 and slice(-1) returned the final CHARACTER — "Makefile" read as ext "e").
        Ext: name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : "",
        Size: entry.File.size,
        Mtime: entry.File.lastModified,
        File: entry.File,
      });
      // The cancel probe (the walk honors the button — a 200k-file enumeration otherwise outlives the click and the Cancel reads as dead).
      if (cancelAnalyzeRef.current) {
        break;
      }
      // The pause park (the scan's own contract): the enumeration walk parks between files while paused; the resume pulse re-pumps it (an in-flight yield settles in under a frame).
      while (pauseAnalyzeRef.current && !cancelAnalyzeRef.current) {
        await WaitForOrganizerResume();
      }
      if (cancelAnalyzeRef.current) {
        break;
      }
      // The cooperative yield (a 200k-file walk never freezes the tab).
      if (enumerated.length % 2500 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        setStatus(`Enumerating ${root.Name}… ${enumerated.length.toLocaleString()} files`);
      }
    }
    return enumerated;
  };

  /** Fetch the creation times through the desktop bridge (the true birth times; the map is empty in the plain browser). */
  const fetchBirthTimes = async (list: OrganizeFile[]): Promise<Map<number, number>> => {
    // The bridge probe.
    const bridge = GetDesktopBridge();
    const times = new Map<number, number>();
    if (!bridge?.fileTimes || !root?.Granted?.OsPath) {
      return times;
    }
    for (let fileIdx = 0; fileIdx < list.length; fileIdx += 1) {
      const file = list[fileIdx];
      // The cooperative yield + the cancel probe (100k files = 100k serialized IPC calls — the loop never froze the tab and never ignored a cancel before). The INDEX counts the cadence now — the old list.indexOf(file) re-scanned the array from its head on every iteration (an O(n^2) walk over a 100k-file analysis).
      if (fileIdx % 500 === 0) {
        if (cancelAnalyzeRef.current) {
          break;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      // The pause park (the scan's registered-waiter contract — the birth-time pass parks between batches while paused; the resume pulse re-pumps it).
      while (pauseAnalyzeRef.current && !cancelAnalyzeRef.current) {
        await WaitForOrganizerResume();
      }
      if (cancelAnalyzeRef.current) {
        break;
      }
      // The OS path join (the bridge normalizes the separators).
      const outcome = await bridge.fileTimes(`${root.Granted.OsPath}/${file.RelPath}`).catch(() => null);
      if (outcome?.Ok && typeof outcome.BirthMs === "number" && outcome.BirthMs > 0) {
        times.set(file.Idx, outcome.BirthMs);
      }
    }
    return times;
  };

  /** The analyze flow: enumerate → (the content techniques) fingerprint → plan → the shared session + the preview tab. */
  const analyze = async () => {
    if (!root) {
      ide.Toast("Grant a folder root first (the Sources sidebar's picker or a drag-and-drop) — the organizer works over the same grants the scan uses.", "warning", "No folder granted");
      return;
    }
    if (scanning) {
      ide.Toast("A scan is running over the roots — wait for it to settle or cancel it first (the organizer's enumeration and the scan's walk would race the same tree).", "warning", "Scan in progress");
      return;
    }
      cancelAnalyzeRef.current = false;
      pauseAnalyzeRef.current = false;
      setAnalyzePaused(false);
      SetOrganizerAnalyzing(true);
      // The statistics-window reset (the scan's own baseline contract — a fresh run starts from zeroed counters, never the previous run's tail).
      SetLiveOrganizerStats({ ...EmptyOrganizerStats(), Phase: "enumerating", StartedAt: Date.now(), StageStartedAt: Date.now() });
      setPhase("enumerating");
      setStatus(`Enumerating ${root.Name}…`);
      // MAJOR 3: the re-run RESETS the shared session and CLOSES the cluster preview — a stale plan left open reads as the live result while the fresh analysis runs (the "reanalyze while the old preview is open" confusion: the preview kept rendering the previous analysis until the new one landed).
      ide.SetOrganizerSession(null);
      setPlan(null);
      try {
      // The enumeration.
      const list = await enumerateRoot();
      setFiles(list);
      SetLiveOrganizerStats({ FilesSeen: list.length, BytesSeen: list.reduce((acc, file) => acc + file.Size, 0) });
      // The cancelled-enumeration gate (the walk honors the Cancel button now): a partial list from a cancelled walk is NOT a tree — the analysis settles as cancelled instead of planning over half a folder (the non-content techniques never read a byte, so before this gate their Cancel click did literally nothing and the analysis completed anyway).
      if (cancelAnalyzeRef.current) {
        const autoReason = organizerAutoStopReason;
        organizerAutoStopReason = "";
        setPhase("idle");
        setStatus("");
        SetLiveOrganizerStats({ Phase: "idle", Paused: false });
        ide.Toast(autoReason ? `The analysis stopped itself: ${autoReason} — re-analyze for a fresh enumeration of the tree as it stands now.` : "The analysis was cancelled — nothing moved.", "warning", autoReason ? "Analysis auto-stopped" : "Analysis cancelled");
        return;
      }
      if (list.length === 0) {
        setPhase("idle");
        setStatus("");
        ide.Toast(`The folder "${root.Name}" carries no organizable files (after the hidden-file and destination-tree skips).`, "info", "Nothing to organize");
        return;
      }
      // The content techniques: the fingerprint pass over the pool.
      let fingerprints: Map<number, import("@/lib/dupexam/organizer").OrganizeFingerprint> | null = null;
      if (descriptor.NeedsContent) {
        setPhase("fingerprinting");
        const pool = new OrganizerPool(ide.settings.performance.workerCount);
        // The pause wiring (the scan's own contract): the pool parks its queue while the pause flag stands; the resume pulse re-pumps. The inline fallback parks the same way through the registered-waiter loop.
        pool.SetPauseProbe(() => pauseAnalyzeRef.current, WaitForOrganizerResume);
        poolRef.current = pool;
        setStatus(`Reading content samples… 0 / ${list.length.toLocaleString()}`);
        SetLiveOrganizerStats({ Phase: "fingerprinting", StageStartedAt: Date.now(), SamplesTotal: list.length, Lanes: pool.LaneCount() });
        const outcome = await pool.Run(
          list.map((file) => ({ Idx: file.Idx, File: file.File as File, Name: file.Name })),
          Math.max(2, ide.settings.organization.byteSampleKb) * 1024,
          Math.max(256, ide.settings.organization.textSampleChars),
          (done, total, last) => {
            setStatus(`Reading content samples… ${done.toLocaleString()} / ${total.toLocaleString()} (${last})`);
            SetLiveOrganizerStats({ SamplesDone: done, SamplesTotal: total, LastFile: last, BytesSampled: Math.min(done, total) * Math.max(2, ide.settings.organization.byteSampleKb) * 1024 });
          },
          () => cancelAnalyzeRef.current,
        );
        poolRef.current = null;
        fingerprints = outcome.Fingerprints;
        SetLiveOrganizerStats({ SamplesFailed: outcome.Failed, FailureReasons: [...(outcome.FailureReasons ?? [])].slice(0, 3), InlineFallback: outcome.InlineFallback, SamplesDone: outcome.Cancelled ? GetLiveOrganizerStats().SamplesDone : list.length });
        if (outcome.Cancelled) {
          // The auto-stop reason (the resume-time drift gate names WHY the run refused to continue — a bare “cancelled” after a self-stop reads as a button click that never happened).
          const autoReason = organizerAutoStopReason;
          organizerAutoStopReason = "";
          setPhase("idle");
          setStatus("");
          SetLiveOrganizerStats({ Phase: "idle", Paused: false });
          ide.Toast(autoReason ? `The analysis stopped itself: ${autoReason} — re-analyze for a fresh enumeration of the tree as it stands now.` : "The analysis was cancelled — nothing moved.", "warning", autoReason ? "Analysis auto-stopped" : "Analysis cancelled");
          return;
        }
        // The honest failure board — NEVER a console-only line: a fingerprint failure class reads as "the By-Content techniques return empty" when it stays invisible, so the first DISTINCT reasons land in a toast AND in the plan's own notes (the reasons join with "; " between distinct classes — the old " | " bar read as a broken table when a placeholder landed beside a reason).
        if (outcome.Failed > 0) {
          const reasons = [...new Set(outcome.FailureReasons ?? [])].slice(0, 2).join("; ");
          ide.Toast(`${outcome.Failed.toLocaleString()} of ${list.length.toLocaleString()} content samples could not be read${reasons ? ` — ${reasons}` : ""} — those files stay out of every content cluster.`, "warning", "Content samples failed");
          Logger.Warn("The organizer's fingerprint pass had failures", `${outcome.Failed.toLocaleString()} samples could not be read (locked or vanished files) — those files stay out of every content cluster${reasons ? ` (${reasons})` : ""}`);
        }
        // The inline-fallback notice — the run still produced its clusters, on the slower path (a worker-restricted embed or a dead lane class); the user deserves the reason, not a silent slowdown.
        if (outcome.InlineFallback) {
          ide.Toast("The content samples were read on the main thread (the worker lanes were unavailable in this environment) — the analysis is complete, just slower on huge trees.", "info", "Inline sampling");
        }
        // The all-empty guard: files exist but not ONE fingerprint landed — every By-Content board would render empty. The message stays HONEST about what this proves: the enumeration just walked this same grant (the file list, the names and the sizes all came through it), so "re-grant the folder" was the WRONG diagnosis — the per-file READ failed, and the pool's own collected reasons name what actually happened. The name- and date-based techniques keep working because they never read a byte. The retry advice is CLASS-AWARE: a permission/security refusal points at re-granting, anything else (a lane failure, a wedged read, a locked file) points at a retry — never one long both-ways paragraph that names every suspect at once.
        if (outcome.Fingerprints.size === 0 && list.length > 0) {
          setPhase("idle");
          setStatus("");
          const reasons = [...new Set(outcome.FailureReasons ?? [])].slice(0, 2).join("; ");
          const reasonText = reasons || "no per-file reason was collected — the sampling run settled before any read reported";
          const permissionClass = /permission|security|access|not allowed|denied/i.test(reasonText);
          const advice = permissionClass
            ? "The reason names a permission or security refusal — re-granting the folder (removing it in the Sources sidebar and picking it again) answers it."
            : "The reason does not name permissions: another process may be locking the files, or the machine is under memory pressure — running the analysis again answers it.";
          ide.Toast(`None of the ${list.length.toLocaleString()} files could be read for content sampling — ${reasonText}. The grant is not the suspect: the file list itself came through it, and the name- and date-based techniques will still work (they never read bytes). ${advice}`, "danger", "No content samples");
          Logger.Error("The organizer's content sampling read zero files", `${list.length.toLocaleString()} files enumerated through the grant, but every head-sample read failed (${reasonText})`);
          return;
        }
      }
      // The creation-date bridge (the desktop build only).
      let birthTimes: Map<number, number> | null = null;
      if (technique === "date-created") {
        setStatus("Reading the true creation times…");
        birthTimes = await fetchBirthTimes(list);
      }
      // The plan.
      setPhase("planning");
      setStatus("Building the plan…");
      SetLiveOrganizerStats({ Phase: "planning", StageStartedAt: Date.now() });
      const built = BuildOrganizePlan(
        { Technique: technique, Files: list, Fingerprints: fingerprints, Threshold: descriptor.Threshold === "none" ? undefined : threshold, Regex: regex, Rules: ruleSets.find((set) => set.Id === ruleSetId), BirthTimes: birthTimes },
        ParseSize,
      );
      setPlan(built);
      setPhase("ready");
      setStatus("");
      SetLiveOrganizerStats({ Phase: "ready", StageStartedAt: Date.now() });
      // The shared session + the preview tab landing in ONE atomic write (a separate OpenOrganizerPreview call read the pre-render state and raced the false "No analysis yet" toast against this completion toast).
      ide.SetOrganizerSession({ RootName: root.Name, Technique: technique, Descriptor: descriptor, Threshold: descriptor.Threshold === "none" ? "" : String(threshold), Files: list, Plan: built, DestinationFolder: destination, ConflictPolicy: conflict, DryRun: dryRun, BuiltAt: Date.now(), TreeVersion: ide.treeVersion, Settled: false }, true);
      // The honest completion line (the clusters + the unmatched).
      const clusterLine = `${built.Clusters.length.toLocaleString()} cluster${built.Clusters.length === 1 ? "" : "s"} · ${built.Entries.length.toLocaleString()} file${built.Entries.length === 1 ? "" : "s"} · ${built.Unmatched.toLocaleString()} stay put`;
      ide.Toast(`The ${descriptor.Label} analysis found ${clusterLine} — the cluster preview opened.`, "success", "Analysis complete");
    } catch (error) {
      setPhase("idle");
      setStatus("");
      Logger.Error("The organizer's analysis failed", String((error as Error)?.message ?? error));
      ide.Toast(`The analysis failed: ${String((error as Error)?.message ?? error)}`, "danger", "Analysis failed");
    } finally {
      // The flag falls on EVERY exit path — completion, the honest empty boards, the cancel, and the failure (a stale true flag would tell every later preview click "still running" forever). The pause flag falls with it and the parked waiters (if any) unblock — a cancelled-while-paused analysis never leaves a parked loop behind.
      pauseAnalyzeRef.current = false;
      setAnalyzePaused(false);
      WakeOrganizerWaiters();
      SetOrganizerAnalyzing(false);
    }
  };

  /** Resume the paused analysis through the drift gate: the pause may have lasted minutes, and the world under the grant can change while the run sits parked — roots leave the Sources sidebar, folders get deleted on disk, the browser grant gets revoked. The gate re-verifies the captured root against the live sidebar list and probes a spread sample of the enumerated paths BEFORE the resume pulse re-pumps anything; a drift settles the analysis as auto-stopped with the reason named, never a resume onto a vanished tree (the exact scan-side contract — one uniform behavior across both engines). */
  const resumeAnalysis = async () => {
    if (!analyzePaused) {
      return;
    }
    // The drift probe (the captured root + the live sidebar + the enumerated sample).
    const capturedRoot = root;
    if (capturedRoot) {
      const drift = await ProbeTreeDrift([capturedRoot], ide.roots.map((entry) => entry.Name), BuildDriftSample(files.map((file) => ({ RootName: capturedRoot.Name, RelPath: file.RelPath }))));
      if (drift.Drifted) {
        // The auto-stop (the same semantics as the Cancel click, with the reason named): the parked loops wake, the pool settles cancelled, the analysis's own cancelled branch tells the user WHY.
        organizerAutoStopReason = drift.Reason;
        cancelAnalyzeRef.current = true;
        pauseAnalyzeRef.current = false;
        WakeOrganizerWaiters();
        poolRef.current?.Cancel();
        setAnalyzePaused(false);
        Logger.Warn("The organizer analysis auto-stopped on resume", drift.Reason);
        return;
      }
      // The honest notice (the probe could not verify an input-mode root's disk state — the resume proceeds on the in-memory snapshot).
      if (!drift.Probed && files.length > 0) {
        ide.Toast("This root's disk state cannot be probed in this browser (an in-memory snapshot) — the analysis resumes on the enumerated snapshot.", "info", "Resume unchecked");
      }
    }
    // The resume pulse (the parked enumeration walk / birth-time pass / pool queue re-pump).
    pauseAnalyzeRef.current = false;
    setAnalyzePaused(false);
    WakeOrganizerWaiters();
    poolRef.current?.ResumePump();
    SetLiveOrganizerStats({ Paused: false });
  };

  // The busy flag (the pickers disable while the analysis or the run works).
  const busy = phase === "enumerating" || phase === "fingerprinting" || phase === "planning" || run.Running;
  // The analyze label (the re-run names itself).
  const analyzeLabel = phase === "ready" ? "Re-analyze" : "Analyze";

  return (
    <div className="dupexam-scroll h-full overflow-y-auto" data-tutorial="organizer">
      <div className="mx-auto w-full max-w-[110rem] p-6">
        {/* The tab header — the one-line mission + the undo pointer. */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold"><Boxes className="size-4 text-[var(--primary)]" aria-hidden="true" /> The Smart Organizer</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">{ORGANIZE_TECHNIQUES.length} deterministic techniques — no AI, no network — every move guarded by a checksum-validated recovery manifest that lands before the first byte moves.</p>
          </div>
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => void ide.UndoLastOrganization()} title="The newest unrestored organizer manifest loads into the recovery dialog — the same preview, remembered-folders and restore-report flow a loaded .recovery file gets">
            <Undo2 className="size-3.5" /> Undo last organization
          </Button>
        </div>

        {/* The two-column layout: the controls on the left, the live detail panel on the right (the detail auto-changes with the picker). */}
        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,32rem)] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,36rem)]">
          {/* The controls column. */}
          <div className="space-y-4">
            {/* The presets row — the one-click starts (a preset arms the technique + its threshold and resets the plan; the detail panel on the right explains what it chose). */}
            <div>
              <div className="mb-1.5 text-xs font-medium text-[var(--text-muted)]">Start from a preset</div>
              <div className="flex flex-wrap gap-1.5">
                {ORGANIZE_PRESETS.map((preset) => (
                  <button key={preset.Id} type="button" disabled={busy} onClick={() => { setTechnique(preset.Technique); if (preset.Threshold !== undefined) { setThreshold(preset.Threshold); } setPlan(null); setPhase("idle"); ide.Toast(`${preset.Label}: ${preset.When}`, "info", "Preset armed"); }} title={preset.When} className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors disabled:opacity-50 ${technique === preset.Technique ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] font-medium text-[var(--primary)]" : "hover:bg-[var(--surface-hover)]"}`}>
                    {preset.Label}
                  </button>
                ))}
              </div>
            </div>
            {/* The root + technique pickers. */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-muted)]" htmlFor="organizer-root">The folder to organize</label>
                <select id="organizer-root" value={rootIdx} onChange={(event) => { setRootIdx(Number(event.target.value)); setPlan(null); setPhase("idle"); }} className="h-9 w-full rounded-md border bg-[var(--surface)] px-2 text-sm" disabled={busy}>
                  {ide.roots.length === 0 ? <option value={0}>No folder granted yet</option> : ide.roots.map((entry, idx) => <option key={`${entry.Name}-${idx}`} value={idx}>{entry.Name}{entry.FileCount > 0 ? ` (${entry.FileCount.toLocaleString()} files)` : ""}</option>)}
                </select>
                <p className="text-[11px] text-[var(--text-muted)]">{ide.roots.length === 0 ? "The organizer works over the same grants the scan uses — grant a folder in the Sources sidebar (or drop one over the workspace) and it appears here." : "The organizer works over the same grants the scan uses — the Scan tab's roots feed this picker."}</p>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-muted)]" htmlFor="organizer-technique">The technique</label>
                <select id="organizer-technique" value={technique} onChange={(event) => { setTechnique(event.target.value as OrganizeTechniqueId); setPlan(null); setPhase("idle"); }} className="h-9 w-full rounded-md border bg-[var(--surface)] px-2 text-sm" disabled={busy}>
                  {(["type", "date", "content", "pattern"] as const).map((family) => (
                    <optgroup key={family} label={FAMILY_META[family].Label}>
                      {(ORGANIZE_TECHNIQUE_IDS_FOR_SELECT[family]).map((id) => <option key={id} value={id}>{id === "rules" ? "Rule Builder set" : TechniqueById(id).Label}</option>)}
                    </optgroup>
                  ))}
                </select>
                <p className="flex items-start gap-1 text-[11px] text-[var(--text-muted)]"><Info className="mt-0.5 size-3 shrink-0" />{descriptor.Desc}</p>
              </div>
            </div>

            {/* The threshold slider (the similarity / distance techniques only). */}
            {descriptor.Threshold !== "none" && (
              <div className="space-y-1.5 rounded-md border bg-[var(--surface-hover)] p-3">
                <div className="flex items-center justify-between">
                  <label htmlFor="organizer-threshold" className="text-xs font-medium">{descriptor.Threshold === "similarity" ? "The similarity floor (Jaccard / MinHash)" : `The distance ceiling (${technique === "content-simhash" ? "Hamming bits" : "Bhattacharyya / Hellinger"})`}</label>
                  <span className="font-mono text-xs">{descriptor.Threshold === "distance" && technique === "content-simhash" ? String(Math.round(threshold)) : threshold.toFixed(2)}</span>
                </div>
                <input
                  id="organizer-threshold"
                  type="range"
                  min={descriptor.Min}
                  max={descriptor.Max}
                  step={descriptor.Step}
                  value={threshold}
                  onChange={(event) => setThreshold(Number(event.target.value))}
                  className="w-full accent-[var(--primary)]"
                  disabled={busy}
                />
                <p className="text-[11px] text-[var(--text-muted)]">{descriptor.Threshold === "similarity" ? `Files join a cluster when the measured similarity is at least ${threshold.toFixed(2)} (a higher floor means tighter, smaller clusters).` : technique === "content-simhash" ? `Files join when the 64-bit fingerprints differ in at most ${Math.round(threshold)} bit positions (a lower ceiling means tighter clusters).` : `Files join when the distributional distance is at most ${threshold.toFixed(2)} — a lower ceiling means tighter, smaller clusters.`}</p>
              </div>
            )}

            {/* The regex box (the pattern technique only). */}
            {technique === "pattern-regex" && (
              <div className="space-y-1.5">
                <label htmlFor="organizer-regex" className="text-xs font-medium">The regular expression (JavaScript syntax, case-insensitive; the first capture group is the folder)</label>
                <Input id="organizer-regex" value={regex} onChange={(event) => { setRegex(event.target.value); setPlan(null); setPhase("idle"); }} className="h-9 font-mono text-sm" placeholder="^IMG_(\d{4})" disabled={busy} />
              </div>
            )}

            {/* The rule-set picker (the rules technique only). */}
            {technique === "rules" && (
              <div className="space-y-1.5">
                <label htmlFor="organizer-rules" className="text-xs font-medium">The rule set</label>
                <select id="organizer-rules" value={ruleSetId} onChange={(event) => { setRuleSetId(event.target.value); setPlan(null); setPhase("idle"); }} onFocus={() => setRuleSets(LoadRuleSets())} className="h-9 w-full rounded-md border bg-[var(--surface)] px-2 text-sm" disabled={busy}>
                  <option value="">Pick a saved rule set…</option>
                  {ruleSets.map((set) => <option key={set.Id} value={set.Id}>{set.Label} ({set.Rules.length} rules)</option>)}
                </select>
                <p className="text-[11px] text-[var(--text-muted)]">{ruleSets.length === 0 ? "No rule sets saved yet — open The rule builder card on the right (or Organize ▸ Rule builder…) and compose one." : "The rules evaluate top-down; the first match wins, then the catch-all folder."}</p>
                {/* The share/backup pair (export one set as JSON — the same shape the import reads back; a wrong-shape file refuses at the parse boundary, never at the plan builder). */}
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" disabled={!ruleSetId} title="Export the selected rule set as a shareable JSON file — back it up or hand it to another user" onClick={() => {
                    const set = ruleSets.find((entry) => entry.Id === ruleSetId);
                    if (!set) {
                      return;
                    }
                    DownloadText(`dupexam-rules-${set.Label.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.json`, ExportRuleSetJson(set), "application/json");
                    ide.Toast(`The rule set "${set.Label}" exported — ${set.Rules.length} rules as shareable JSON.`, "success", "Rule set exported");
                  }}>Export set…</Button>
                  <Button variant="outline" size="sm" className="h-7 px-2 text-[11px]" title="Load a rule-set JSON export — it lands as a new saved set (never overwriting an existing one)" onClick={() => {
                    const input = document.createElement("input");
                    input.type = "file";
                    input.accept = ".json,application/json";
                    input.onchange = () => {
                      const file = input.files?.[0];
                      if (!file) {
                        return;
                      }
                      void file.text().then((text) => {
                        const outcome = ImportRuleSetJson(text);
                        if (!outcome.Ok) {
                          ide.Toast(outcome.Reason, "danger", "Import refused");
                          return;
                        }
                        const merged = [...LoadRuleSets().filter((entry) => entry.Id !== outcome.Set.Id), outcome.Set];
                        SaveRuleSets(merged);
                        setRuleSets(merged);
                        setRuleSetId(outcome.Set.Id);
                        ide.Toast(`The rule set "${outcome.Set.Label}" imported — ${outcome.Set.Rules.length} rules, now the active set.`, "success", "Rule set imported");
                      });
                    };
                    input.click();
                  }}>Import set…</Button>
                </div>
              </div>
            )}

            {/* The destination + policy row. */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="organizer-destination" className="text-xs font-medium text-[var(--text-muted)]">The destination folder (inside the root)</label>
                <Input id="organizer-destination" value={destination} onChange={(event) => setDestination(event.target.value)} className="h-9 font-mono text-sm" disabled={busy} placeholder="_Organized" />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="organizer-conflict" className="text-xs font-medium text-[var(--text-muted)]">The name-conflict policy</label>
                <select id="organizer-conflict" value={conflict} onChange={(event) => setConflict(event.target.value as "suffix" | "skip" | "overwrite")} className="h-9 w-full rounded-md border bg-[var(--surface)] px-2 text-sm" disabled={busy}>
                  <option value="suffix">Suffix — name (1).ext</option>
                  <option value="skip">Skip — the conflicting file stays put</option>
                  <option value="overwrite">Overwrite — the destination name wins</option>
                </select>
              </div>
            </div>

            {/* The dry-run + analyze row. */}
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => void analyze()} disabled={busy || !root} title={scanning ? "Locked while a scan runs" : root ? `Enumerate ${root.Name} and build the ${descriptor.Label} plan — nothing moves until you press Organize` : "Grant a folder root first"}>
                <ScanSearch className="size-4" /> {analyzeLabel}
              </Button>
              {/* The live-analysis controls (the scan's own mirror — one uniform contract across both engines): Pause parks the analysis between files (an in-flight head-sample read finishes in under a second; nothing new starts), Resume re-pumps the queue, Cancel settles honestly at the next checkpoint. Visible ONLY while the analysis runs. */}
              {(phase === "enumerating" || phase === "fingerprinting" || phase === "planning") && (
                <>
                  {analyzePaused ? (
                    <Button variant="outline" size="sm" className="h-7 text-xs" title="Resume the paused analysis — the tree is re-verified first (a root or folder that vanished while paused stops the analysis instead of resuming onto a stale world), then the fingerprint lanes continue exactly where they parked" onClick={() => void resumeAnalysis()}>
                      <Play className="size-3.5" /> Resume
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" className="h-7 text-xs" title="Pause the analysis at the next file — the finished samples keep their fingerprints" onClick={() => { pauseAnalyzeRef.current = true; setAnalyzePaused(true); SetLiveOrganizerStats({ Paused: true }); }}>
                      <Pause className="size-3.5" /> Pause
                    </Button>
                  )}
                  <Button variant="destructive" size="sm" className="h-7 text-xs" title="Stop the analysis at the next file — the finished samples keep their fingerprints; nothing moved" onClick={() => { cancelAnalyzeRef.current = true; pauseAnalyzeRef.current = false; WakeOrganizerWaiters(); poolRef.current?.Cancel(); }}>
                    Cancel
                  </Button>
                </>
              )}
              <label className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <input type="checkbox" checked={dryRun} onChange={(event) => setDryRun(event.target.checked)} className="size-3.5 accent-[var(--primary)]" disabled={busy} />
                Dry run by default (list the destinations, move nothing)
              </label>
              {files.length > 0 && <span className="text-xs text-[var(--text-muted)]">{files.length.toLocaleString()} files enumerated · {FormatBytes(files.reduce((acc, file) => acc + file.Size, 0))}</span>}
            </div>

            {/* The re-run note (MAJOR 3): pressing Analyze or Re-analyze RESETS the shared analysis and CLOSES the cluster preview — the user knows what the click costs BEFORE pressing it. */}
            {(phase === "ready" || (ide.organizerSession && (phase === "enumerating" || phase === "fingerprinting" || phase === "planning"))) && (
              <p className="flex items-start gap-1.5 rounded border border-dashed px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                {phase === "ready"
                  ? "Re-analyze closes the cluster preview and replaces the current plan — the fresh analysis reopens the preview itself the moment it lands."
                  : "The analysis you started closed the previous cluster preview — this fresh one reopens it automatically when it lands."}
              </p>
            )}

            {/* The live analysis statistics window (the scan's own statistics card mirrored onto the organizer): the phase chips, the enumerated counts, the sample-read done/total pair with a real progress bar, the failure board, the lane figure and the stage clock — every figure from the same external store the runner ticks, so only this card re-renders while the analysis works. */}
            {(phase === "enumerating" || phase === "fingerprinting" || phase === "planning") && <OrganizerAnalysisStatsCard />}

            {/* The live status strip (the enumeration / fingerprint / planning phases). */}
            {status && (
              <div className="flex items-center gap-2 rounded-md border bg-[var(--surface-hover)] px-3 py-2 text-xs">
                <span className="size-2 animate-pulse rounded-full bg-[var(--primary)]" aria-hidden="true" />
                <span className="truncate font-mono">{status}</span>
              </div>
            )}

            {/* The plan summary (the cluster table + the notes) — the full preview lives in the fourth tab. */}
            {plan && (phase === "ready" || run.Running) && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-sm font-semibold"><Layers className="size-4" /> {plan.Clusters.length.toLocaleString()} cluster{plan.Clusters.length === 1 ? "" : "s"} · {plan.Entries.length.toLocaleString()} matched · {plan.Unmatched.toLocaleString()} stay in place</h4>
                  <Button variant="outline" size="sm" onClick={() => ide.OpenOrganizerPreview()} title="The cluster preview tab — every cluster's files listed like the Results tab, before anything moves">
                    <FolderTree className="size-3.5" /> Open the cluster preview
                  </Button>
                </div>
                {/* The plan's stat strip — the matched share, the organized bytes and the top three destinations (the preview tab carries the full stats). */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-md border bg-[var(--surface)] px-2.5 py-1.5">
                    <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Matched</div>
                    <div className="tabular text-sm font-semibold">{Math.round((plan.Entries.length / Math.max(1, files.length)) * 100)}% <span className="text-[10px] font-normal text-[var(--text-muted)]">of {files.length.toLocaleString()}</span></div>
                  </div>
                  <div className="rounded-md border bg-[var(--surface)] px-2.5 py-1.5">
                    <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Bytes</div>
                    <div className="tabular text-sm font-semibold">{FormatBytes(plan.Clusters.reduce((acc, cluster) => acc + cluster.Bytes, 0))}</div>
                  </div>
                  <div className="rounded-md border bg-[var(--surface)] px-2.5 py-1.5">
                    <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Top destination</div>
                    <div className="truncate font-mono text-xs font-semibold" title={topClusterKey ? `The largest cluster by bytes: ${topClusterKey}` : "No clusters"}>{topClusterKey ?? "—"}</div>
                  </div>
                </div>
                {/* The shared run panel (the dry-run + the organize + the live progress). */}
                {ide.organizerSession && <OrganizeRunPanel session={ide.organizerSession} />}
                {/* The cluster table. */}
                <div className="max-h-64 overflow-auto rounded-md border">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-[var(--surface)]">
                      <tr className="border-b text-left text-[var(--text-muted)]">
                        <th className="px-2 py-1.5 font-medium">The destination folder</th>
                        <th className="px-2 py-1.5 text-right font-medium">Files</th>
                        <th className="px-2 py-1.5 text-right font-medium">Bytes</th>
                        <th className="px-2 py-1.5 font-medium">Samples</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.Clusters.map((cluster) => (
                        <tr key={cluster.Key} className="border-b last:border-b-0">
                          <td className="break-all px-2 py-1.5 font-mono">{destination}/{cluster.Key}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{cluster.Count.toLocaleString()}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{FormatBytes(cluster.Bytes)}</td>
                          <td className="max-w-56 truncate px-2 py-1.5 text-[var(--text-muted)]" title={cluster.Samples.join(", ")}>{cluster.Samples.join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* The honest notes (the platform limits + the fallbacks + the technique's own summary). */}
                {plan.Notes.length > 0 && (
                  <ul className="space-y-1 rounded-md border bg-[var(--surface-hover)] p-2.5">
                    {plan.Notes.map((note) => <li key={note} className="flex items-start gap-1.5 text-[11px] text-[var(--text-muted)]"><Info className="mt-0.5 size-3 shrink-0" />{note}</li>)}
                  </ul>
                )}
              </div>
            )}

            {/* The empty state (no plan yet). */}
            {!plan && phase === "idle" && (
              <div className="flex flex-col items-center gap-2 rounded-md border border-dashed px-4 py-8 text-center">
                <Boxes className="size-8 text-[var(--text-muted)]" aria-hidden="true" />
                <p className="max-w-md text-xs text-[var(--text-muted)]">
                  Pick a folder and a technique, then press Analyze. The content techniques read a small head sample of every file in worker lanes (the same 1-32 lane governance the scan uses) — everything stays on your machine, and nothing moves until you press Organize. The analysis opens the cluster preview tab automatically: see exactly what lands together before you proceed.
                </p>
              </div>
            )}
          </div>

          {/* The detail column — the technique's explanation opens ON DEMAND (the saved space goes to the controls): a compact "?" affordance beside the technique's name opens the full HOW / WHAT / OUTPUT explanation as a modal (the same detail panel body, sized to the dialog, closable with Escape / the X / a backdrop click), and the rule builder moves up to fill the column. */}
          <div className="space-y-3">
            {/* The technique card — the name, the family badge and the "?" affordance (MAJOR 5: the explanation is one click away instead of permanently occupying the column; the picker's own hint line below stays as the one-line summary). */}
            <div className="rounded-md border bg-[var(--surface)] p-3">
              <div className="flex flex-wrap items-center gap-2">
                {FAMILY_META[descriptor.Family]?.Icon ? <>{(() => { const FamilyIcon = FAMILY_META[descriptor.Family].Icon; return <FamilyIcon className="size-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />; })()}</> : null}
                <span className="min-w-0 flex-1 truncate text-xs font-semibold" title={descriptor.Label}>{descriptor.Label}</span>
                {descriptor.NeedsContent && <span className="rounded-full border border-[var(--primary)]/50 px-1.5 py-0.5 text-[9px] font-medium text-[var(--primary)]" title="The technique reads a small head sample of every file in the worker lanes before the plan builds">reads bytes</span>}
                <button type="button" onClick={() => setTechniqueModalOpen(true)} aria-label={`How the ${descriptor.Label} technique works`} title="The technique's full explanation — how it works, what it detects, the output" className="ml-auto inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-[var(--primary)]/50 text-[10px] font-bold text-[var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--primary)]">?</button>
              </div>
              <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--text-muted)]" title={descriptor.Desc}>{descriptor.Desc}</p>
            </div>
            {/* The technique modal (the detail panel's own body — HOW / WHAT / OUTPUT + the live threshold line — rendered as a themed dialog; the picker below keeps its one-line hint). */}
            {techniqueModalOpen && (
              <div ref={techniqueModalTrap} className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={`The ${descriptor.Label} technique explained`} onClick={() => setTechniqueModalOpen(false)} onKeyDown={(event) => { if (event.key === "Escape") { setTechniqueModalOpen(false); } }}>
                <div className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-lg border bg-[var(--surface)] p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold"><Info className="size-4 text-[var(--primary)]" aria-hidden="true" /> The {descriptor.Label} technique</h3>
                    <button type="button" onClick={() => setTechniqueModalOpen(false)} aria-label="Close the technique explanation" className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"><X className="size-4" /></button>
                  </div>
                  <div className="mt-3">
                    <TechniqueDetailPanel descriptor={descriptor} threshold={threshold} />
                  </div>
                  <p className="mt-3 text-right text-[10px] text-[var(--text-muted)]">Escape or the ✕ closes this explanation.</p>
                </div>
              </div>
            )}
            {/* The embedded rule builder (collapsible): compose a rule set beside the technique picker, save it, use it now — the standalone dialog under Organize stays available too. */}
            <div className="rounded-md border bg-[var(--surface)]">
              <button type="button" onClick={() => setBuilderOpen((prev) => !prev)} aria-expanded={builderOpen} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[var(--surface-hover)]">
                <Wand2 className="size-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                <span className="text-xs font-semibold">The rule builder</span>
                <span className="min-w-0 truncate text-[10px] text-[var(--text-muted)]">compose the sets the Rule Builder technique runs</span>
                <ChevronRight className={`ml-auto size-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${builderOpen ? "rotate-90" : ""}`} aria-hidden="true" />
              </button>
              {builderOpen && (
                <div className="border-t px-3 py-3">
                  <RuleBuilderCore embedded onSaved={ApplySavedSet} />
                </div>
              )}
            </div>
            {/* The family blurb. */}
            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]"><Info className="mt-0.5 size-3 shrink-0" />{FAMILY_META[descriptor.Family]?.Blurb}</p>
            {/* The undo pointer (every organized run names its own undo). */}
            <p className="flex items-start gap-1.5 rounded-md border border-dashed p-2.5 text-[11px] leading-relaxed text-[var(--text-muted)]"><Undo2 className="mt-0.5 size-3.5 shrink-0" /> Every organized run writes its ORG-….recovery manifest first — Undo last organization (top right) loads the newest unrestored one into the recovery dialog, where every entry returns to its exact original path. A fully restored organization never replays.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── THE CLUSTER PREVIEW TAB (the results-style review before anything moves) ───────────── */

/** The cluster preview tab body: the analyzed plan rendered like the Results tab — every cluster a card with its destination folder, its counts and its expandable file list — so what is collected together is reviewable BEFORE the organize runs. The run panel rides here too (the fourth tab is where the analysis lands). */
export function OrganizerPreviewTabBody() {
  // The IDE context.
  const ide = useIde();
  // The shared session (the preview renders it; the empty state directs to the organizer tab when it is absent).
  const session = ide.organizerSession;
  // The expanded cluster keys (the FIRST cluster starts open — a landed analysis opens onto its biggest visible review surface, not an all-collapsed list).
  const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set());
  // The file-list cap per cluster (the "show all" button lifts it per key).
  const [caps, setCaps] = React.useState<Map<string, number>>(() => new Map());
  // The cluster search (a name/path substring — the matched clusters stay, the rest hide).
  const [clusterQuery, setClusterQuery] = React.useState("");
  // The settled search (the sibling results filter's 150ms cadence — the full derivation chain rebuilds per keystroke otherwise).
  const settledClusterQuery = useDebouncedValue(clusterQuery, 150);
  // The cluster sort (size desc / count desc / name A→Z / plan order).
  const [clusterSort, setClusterSort] = React.useState<"plan" | "size" | "count" | "name">("plan");
  // The preview view mode — the results tab's view-switcher rhythm mirrored onto the cluster preview: the List view (one row per file, the inline media chip) and the Gallery view (thumbnail tiles per cluster — images render real thumbnails, videos their first frame, everything else its typed glyph). Persisted under the same layout-keys family the results view mode uses.
  const [previewView, setPreviewView] = React.useState<"list" | "gallery">(() => (typeof window !== "undefined" && window.localStorage.getItem(LAYOUT_KEYS.organizerView) === "gallery" ? "gallery" : "list"));
  // The view-mode picker (persisted; a failed localStorage write never blocks the switch).
  const pickPreviewView = (mode: "list" | "gallery") => {
    setPreviewView(mode);
    try {
      window.localStorage.setItem(LAYOUT_KEYS.organizerView, mode);
    } catch {
      /* a private-mode write failure never blocks the switch */
    }
  };
  // The file-preview drawer (the Results tab's group-detail rhythm, on the cluster preview: a file click opens the side card — the metadata, the head bytes as an image thumb / decoded text / a hex dump, and the same-cluster pair diff — so "what am I dealing with" answers BEFORE anything moves; entirely read-only).
  const [previewIdx, setPreviewIdx] = React.useState<number | null>(null);
  // The compare partner (the second file of the same cluster the diff strip renders against — the results' diff-pick flow: pick one, pick another, the pair comparison appears).
  const [compareIdx, setCompareIdx] = React.useState<number | null>(null);
  // The tree-epoch verdicts: STALE (a restore/disposition/other organization moved files since this analysis) and SETTLED (this plan already organized — the run panel locks).
  const stale = session !== null && session.TreeVersion !== ide.treeVersion;
  const settled = session?.Settled === true;
  // The per-cluster file rows (MEMOIZED on the session identity — the derivation walks every plan entry and every file; the preview tab re-renders at ~10 Hz during an organize run, and the unmemoized rebuild burned that whole walk on every tick. The Idx space indexes the session's files; the File handle rides along so the media previews resolve without a second lookup). A null session renders empty maps (the empty-state return below owns that screen).
  const { rowsByCluster, matchedIdx } = React.useMemo(() => {
    const rowsByCluster = new Map<string, { Idx: number; Name: string; RelPath: string; Size: number; File: File | null; Ext: string }[]>();
    const matchedIdx = new Set<number>();
    for (const entry of session?.Plan.Entries ?? []) {
      const file = session?.Files[entry.Idx];
      if (!file) {
        continue;
      }
      matchedIdx.add(entry.Idx);
      const rows = rowsByCluster.get(entry.ClusterKey) ?? [];
      rows.push({ Idx: file.Idx, Name: file.Name, RelPath: file.RelPath, Size: file.Size, File: file.File ?? null, Ext: file.Ext });
      rowsByCluster.set(entry.ClusterKey, rows);
    }
    return { rowsByCluster, matchedIdx };
  }, [session]);
  // The unmatched files (the entries the technique left in place — the Set probe, never the O(files × entries) walk).
  const unmatched = (session?.Files ?? []).filter((file) => !matchedIdx.has(file.Idx));
  // The per-cluster extension chips (MEMOIZED with the rows — the top 3 extensions by file count, a cluster's composition at a glance; rebuilt only when the session changes).
  const extChipsByCluster = React.useMemo(() => {
    const extChipsByCluster = new Map<string, { Ext: string; Count: number }[]>();
    for (const [key, rows] of rowsByCluster) {
      // The extension tally.
      const tally = new Map<string, number>();
      for (const row of rows) {
        const dot = row.Name.lastIndexOf(".");
        const ext = dot > 0 ? row.Name.slice(dot).toLowerCase() : "(none)";
        tally.set(ext, (tally.get(ext) ?? 0) + 1);
      }
      extChipsByCluster.set(key, [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([Ext, Count]) => ({ Ext, Count })));
    }
    return extChipsByCluster;
  }, [rowsByCluster]);
  // The search + the sort applied to the cluster list (the biggest cluster surfaces first under "size"; "plan" keeps the build order).
  const needle = settledClusterQuery.trim().toLowerCase();
  const visibleClusters = (session?.Plan.Clusters ?? [])
    .filter((cluster) => !needle || cluster.Key.toLowerCase().includes(needle) || (rowsByCluster.get(cluster.Key) ?? []).some((row) => row.Name.toLowerCase().includes(needle) || row.RelPath.toLowerCase().includes(needle)))
    .slice()
    .sort((a, b) => clusterSort === "size" ? b.Bytes - a.Bytes : clusterSort === "count" ? b.Count - a.Count : clusterSort === "name" ? a.Key.localeCompare(b.Key) : 0);
  // The largest cluster's byte figure (the per-cluster share bars scale against it).
  const maxClusterBytes = Math.max(1, ...(session?.Plan.Clusters ?? []).map((cluster) => cluster.Bytes));
  // The stats header figures (the analyzed total, the matched share, the destination footprint).
  const analyzedTotal = session?.Files.length ?? 0;
  const matchedTotal = session?.Plan.Entries.length ?? 0;
  const matchedBytes = session?.Plan.Clusters.reduce((acc, cluster) => acc + cluster.Bytes, 0) ?? 0;
  // The expand toggle.
  const toggle = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };
  // The cap lift (the "Show all" button LIFTS the cap to the full row count — a quadrupling lift once left a 500-file cluster still truncated at 100 rows behind a label that said "all").
  const lift = (key: string, total: number) => {
    setCaps((prev) => new Map(prev).set(key, total));
  };
  // The landed-session auto-open (the FIRST cluster of a fresh analysis opens once — the "landed onto a collapsed board" gap: a new session rendered an all-collapsed list and the user clicked before anything was reviewable). A NEW session also resets the preview/compare drawer — a stale previewIdx survived into the new session's file array and opened the drawer on a DIFFERENT file (a re-analysis reindexes everything). Hoisted ABOVE the empty-state return so the hook order never varies.
  React.useEffect(() => {
    setPreviewIdx(null);
    setCompareIdx(null);
    if (session?.Plan.Clusters.length && session.Plan.Clusters.length > 0) {
      const firstKey = session.Plan.Clusters[0].Key;
      setExpanded((prev) => (prev.size === 0 ? new Set([firstKey]) : prev));
    }
  }, [session]);
  // The keyboard cluster walker (ArrowDown/ArrowUp move the focused cluster card, Enter/Space toggle it — the cards are buttons so the roving walk stays native, but a keydown on the CARD row still beats a mouse-only review at every cluster count).
  const onClusterCardKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      // The sibling cards walk (the browser moves the focus; the walker just prevents the page scroll the arrow would otherwise cause).
      event.preventDefault();
      const cards = Array.from(event.currentTarget.closest("div[data-cluster-list]")?.querySelectorAll<HTMLButtonElement>("button[data-cluster-header]") ?? []);
      const at = cards.indexOf(event.currentTarget);
      const to = event.key === "ArrowDown" ? at + 1 : at - 1;
      if (to >= 0 && to < cards.length) {
        cards[to].focus();
      }
    }
  };
  // The empty state (no analysis yet — the organizer tab is one click away).
  if (!session) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <Boxes className="size-10 text-[var(--text-muted)]" aria-hidden="true" />
        <p className="text-sm font-medium">No cluster preview yet.</p>
        <p className="max-w-md text-xs text-[var(--text-muted)]">Run an analysis in the Smart Organizer tab — the clusters it finds open here, listed like the Results tab, before anything moves.</p>
        <Button variant="outline" size="sm" onClick={() => ide.OpenOrganizer()}>Open the Smart Organizer</Button>
      </div>
    );
  }
  return (
    <div className="dupexam-scroll h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[110rem] p-6">
        {/* The preview header — the technique, the root, the counts, the build stamp. */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold"><FolderTree className="size-4 text-[var(--primary)]" aria-hidden="true" /> Cluster preview — {session.Descriptor.Label}</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {session.RootName} · {session.Plan.Entries.length.toLocaleString()} files into {session.Plan.Clusters.length.toLocaleString()} clusters · {session.Plan.Unmatched.toLocaleString()} stay in place{session.Threshold ? ` · gate ${session.Threshold}` : ""} · analyzed {new Date(session.BuiltAt).toLocaleTimeString()}
            </p>
          </div>
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => ide.OpenOrganizer()} title="Back to the Smart Organizer tab — the pickers, the threshold and the technique detail panel">
            <Boxes className="size-3.5" /> The Smart Organizer
          </Button>
        </div>

        {/* The staleness banner — a restore, a disposition or another organization moved files since this analysis enumerated them; the plan's paths no longer match the disk. */}
        {stale && (
          <div className="mt-3 flex items-start gap-2 rounded-md border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-3 py-2 text-xs">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
            <span>The tree changed since this analysis ran — a restore, a disposition or another organization moved files, so the plan's file list no longer matches the disk. <strong>Re-analyze in the Smart Organizer</strong> for a trustworthy plan. Organizing now asks first: you can proceed (every file is still verified before it moves — a moved file simply fails its check and lands in the report) or go back and re-analyze.</span>
          </div>
        )}
        {/* The settled banner — this plan already organized its files; a second run would double-move. */}
        {settled && !stale && (
          <div className="mt-3 flex items-start gap-2 rounded-md border border-[var(--success)] bg-[color-mix(in_srgb,var(--success)_10%,transparent)] px-3 py-2 text-xs">
            <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-[var(--success)]" aria-hidden="true" />
            <span>This plan organized its files — they now live under <span className="font-mono">{session.DestinationFolder}/</span>. Undo it from Organize ▸ Undo last organization, or run a fresh analysis to organize again.</span>
          </div>
        )}

        {/* The stats strip — the analysis figures at a glance (matched share, bytes, clusters, biggest cluster). */}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-md border bg-[var(--surface)] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Matched</div>
            <div className="tabular text-sm font-semibold">{matchedTotal.toLocaleString()} / {analyzedTotal.toLocaleString()} <span className="text-[10px] font-normal text-[var(--text-muted)]">({Math.round((matchedTotal / Math.max(1, analyzedTotal)) * 100)}%)</span></div>
          </div>
          <div className="rounded-md border bg-[var(--surface)] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Bytes organized</div>
            <div className="tabular text-sm font-semibold">{FormatBytes(matchedBytes)}</div>
          </div>
          <div className="rounded-md border bg-[var(--surface)] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Clusters</div>
            <div className="tabular text-sm font-semibold">{session.Plan.Clusters.length.toLocaleString()}</div>
          </div>
          <div className="rounded-md border bg-[var(--surface)] px-3 py-2">
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Biggest cluster</div>
            <div className="tabular text-sm font-semibold">{FormatBytes(maxClusterBytes)}</div>
          </div>
        </div>

        {/* The cluster toolbar — the search box + the sort picker + the view switcher (the results-table affordances, on the cluster list). */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input value={clusterQuery} onChange={(event) => setClusterQuery(event.target.value)} placeholder="Search clusters or files…" aria-label="Search the cluster preview" className="h-8 w-full rounded-md border bg-[var(--surface)] pl-7 pr-2 text-xs outline-none focus:border-[var(--primary)]" />
          </div>
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <ArrowDownUp className="size-3.5" aria-hidden="true" />
            <select value={clusterSort} onChange={(event) => setClusterSort(event.target.value as typeof clusterSort)} aria-label="Sort the clusters" className="h-8 rounded-md border bg-[var(--surface)] px-1.5 text-xs">
              <option value="plan">Plan order</option>
              <option value="size">Largest first</option>
              <option value="count">Most files first</option>
              <option value="name">Name A→Z</option>
            </select>
          </label>
          {/* The view switcher (the results ribbon's radio-group rhythm — List rows or Gallery tiles). */}
          <div role="radiogroup" aria-label="The cluster preview view" className="flex h-8 items-center rounded-md border bg-[var(--surface)] p-0.5">
            <button type="button" role="radio" aria-checked={previewView === "list"} onClick={() => pickPreviewView("list")} title="One row per file — the name, the inline media chip, the size" className={`flex h-7 items-center gap-1.5 px-2.5 text-xs ${previewView === "list" ? "rounded bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] font-medium text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`}>
              <Rows3 className="size-3.5" aria-hidden="true" /> List
            </button>
            <button type="button" role="radio" aria-checked={previewView === "gallery"} onClick={() => pickPreviewView("gallery")} title="Thumbnail tiles per cluster — images render real thumbnails, videos their first frame, every other file its typed glyph" className={`flex h-7 items-center gap-1.5 px-2.5 text-xs ${previewView === "gallery" ? "rounded bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] font-medium text-[var(--text)]" : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)]"}`}>
              <Images className="size-3.5" aria-hidden="true" /> Gallery
            </button>
          </div>
          <span className="ml-auto text-[11px] text-[var(--text-muted)]">{visibleClusters.length.toLocaleString()} of {session.Plan.Clusters.length.toLocaleString()} clusters shown</span>
        </div>

        {/* The detail panel (the same auto-explanation the organizer tab shows — the preview reader needs no tab switch to know what the clustering means). No width cap: the panel stretches with the workspace so long descriptions use the screen's width instead of wrapping hard inside a 768px column. */}
        <div className="mt-3">
          <TechniqueDetailPanel descriptor={session.Descriptor} threshold={Number(session.Threshold) || session.Descriptor.DefaultThreshold} />
        </div>

        {/* The run panel (the fourth tab is where the analysis lands — the organize runs from here). */}
        <div className="mt-3 rounded-md border bg-[var(--surface)] p-3">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <CircleCheck className="size-3.5 text-[var(--success)]" aria-hidden="true" />
            <span className="text-xs font-medium">The plan is ready — review the clusters below, then organize.</span>
            <span className="min-w-0 break-all font-mono text-[10px] text-[var(--text-muted)]" title="The destination every cluster folder nests under">into {session.RootName}/{session.DestinationFolder}/</span>
          </div>
          <OrganizeRunPanel session={session} />
        </div>

        {/* The cluster cards (the results-style review: one card per cluster, expandable file lists — searched, sorted, with a share bar and composition chips). */}
        <div className="mt-4 space-y-2" data-tutorial="organizer-preview" data-cluster-list="1">
          {/* The expand-all / collapse-all row (a many-cluster board walked one click at a time was the reviewer's loudest complaint — one chord opens or closes the whole review). */}
          {visibleClusters.length > 1 && (
            <div className="flex items-center justify-end gap-1.5">
              <button type="button" onClick={() => setExpanded(new Set(visibleClusters.map((cluster) => cluster.Key)))} className="rounded border px-2 py-0.5 text-[10px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]" title="Open every visible cluster's file list">Expand all</button>
              <button type="button" onClick={() => setExpanded(new Set())} className="rounded border px-2 py-0.5 text-[10px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]" title="Close every cluster's file list">Collapse all</button>
            </div>
          )}
          {visibleClusters.length === 0 && (
            <div className="rounded-md border border-dashed px-4 py-6 text-center text-xs text-[var(--text-muted)]">No cluster matches “{clusterQuery}” — clear the search to see all {session.Plan.Clusters.length.toLocaleString()} clusters.</div>
          )}
          {visibleClusters.map((cluster) => {
            // The card's rows + the visible cap.
            const rows = rowsByCluster.get(cluster.Key) ?? [];
            const cap = caps.get(cluster.Key) ?? 25;
            const open = expanded.has(cluster.Key);
            // The share bar's width (the cluster's bytes against the biggest cluster).
            const sharePct = Math.max(2, Math.round((cluster.Bytes / maxClusterBytes) * 100));
            return (
              <div key={cluster.Key} className="rounded-md border bg-[var(--surface)]">
                {/* The card header — the click expands (the chevron mirrors the open state); the byte-share bar + the extension chips carry the composition. The ArrowUp/ArrowDown keys walk the cluster cards (the results table's row-walk rhythm). */}
                <button type="button" data-cluster-header="1" onClick={() => toggle(cluster.Key)} onKeyDown={onClusterCardKeyDown} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[var(--surface-hover)]">
                  <ChevronRight className={`size-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
                  <span className="min-w-0 break-all font-mono text-xs font-medium">{session.DestinationFolder}/{cluster.Key}</span>
                  <span className="hidden shrink-0 gap-1 sm:flex" aria-hidden="true">
                    {(extChipsByCluster.get(cluster.Key) ?? []).map((chip) => (
                      <span key={chip.Ext} className="rounded-full bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--primary)]" title={`${chip.Count} file${chip.Count === 1 ? "" : "s"} with the ${chip.Ext} extension`}>{chip.Ext} ×{chip.Count}</span>
                    ))}
                  </span>
                  <span className="ml-auto shrink-0 rounded-full bg-[var(--surface-hover)] px-2 py-0.5 text-[10px] tabular-nums">{cluster.Count.toLocaleString()} file{cluster.Count === 1 ? "" : "s"}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-[var(--text-muted)]">{FormatBytes(cluster.Bytes)}</span>
                  <span className="hidden h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[var(--surface-hover)] md:block" aria-hidden="true" title={`${sharePct}% of the biggest cluster's bytes`}>
                    <span className="block h-full rounded-full bg-[var(--primary)]" style={{ width: `${sharePct}%` }} />
                  </span>
                </button>
                {/* The file board — the LIST view (one row per file: the inline media chip, the name, the diff-pick, the size) or the GALLERY view (thumbnail tiles per cluster, the results gallery's tile contract: images render real thumbnails, videos their first frame, everything else its typed glyph — nothing fetched for a glyph). Both cap their rows and lift on demand. */}
                {open && (
                  <div className="border-t px-3 py-2">
                    {previewView === "gallery" ? (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6" role="list" aria-label={`${cluster.Key} — the files as thumbnail tiles`}>
                        {rows.slice(0, cap).map((row) => (
                          <div key={`${row.RelPath}`} className="flex flex-col items-center" role="listitem">
                            {/* The tile carries the results gallery's own right-click layer (Open file, Reveal, Copy the path, Preview) — the preview drawer is one click away on every surface. */}
                            <OrganizerTileMenu session={session} row={row} onPreview={() => { setPreviewIdx(row.Idx); setCompareIdx(null); }}>
                              <MediaThumb file={row.File} ext={row.Ext} name={row.Name} className="h-24 w-full" onOpen={() => { setPreviewIdx(row.Idx); setCompareIdx(null); }} />
                            </OrganizerTileMenu>
                            <div className="mt-1 flex w-full items-center gap-1">
                              <span className="min-w-0 flex-1 truncate text-center font-mono text-[9px] text-[var(--text-muted)]" title={row.Name}>{row.Name}</span>
                              <span className="shrink-0 tabular-nums text-[9px] text-[var(--text-muted)]">{FormatBytes(row.Size)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <ul className="space-y-1">
                        {rows.slice(0, cap).map((row) => (
                          <li key={`${row.RelPath}`} className="flex min-w-0 items-center gap-1 text-[11px]">
                            {/* The inline media chip (the results gallery's tile contract in miniature — a real thumbnail for an image or a video, the typed glyph otherwise). */}
                            <span className="h-6 w-6 shrink-0" aria-hidden="true">
                              <MediaThumb file={row.File} ext={row.Ext} name={row.Name} className="h-6 w-6" label={false} rounded="rounded" />
                            </span>
                            {/* The file preview open (the name is the button — the results tab's detail-card rhythm; the drawer shows the metadata + the head bytes + the pair diff). */}
                            <button type="button" onClick={(event) => { event.stopPropagation(); setPreviewIdx(row.Idx); setCompareIdx(null); }} className="min-w-0 flex-1 truncate text-left font-mono leading-relaxed hover:text-[var(--primary)] hover:underline" title={`Preview ${row.RelPath} — the metadata, the head bytes, and the same-cluster pair diff (read-only)`} aria-label={`Preview ${row.Name}`}>{row.Name}</button>
                            {/* The diff-pick (the results' flow: pick one file, pick another, the pair comparison appears; when the drawer is closed this opens it on the picked file first). */}
                            <button type="button" onClick={(event) => { event.stopPropagation(); if (previewIdx === null) { setPreviewIdx(row.Idx); } else { setCompareIdx((prev) => (prev === row.Idx ? null : row.Idx)); } }} className={`shrink-0 rounded p-0.5 ${compareIdx === row.Idx ? "text-[var(--primary)]" : "text-[var(--text-muted)] opacity-50 hover:opacity-100"}`} title="Pick two files for the pair diff" aria-label={`Diff-pick ${row.Name}`}><Columns2 className="size-3" aria-hidden="true" /></button>
                            <span className="shrink-0 tabular-nums text-[var(--text-muted)]">{FormatBytes(row.Size)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {rows.length > cap && (
                      <button type="button" onClick={() => lift(cluster.Key, rows.length)} className="mt-1.5 rounded border px-2 py-0.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--text)]">
                        Show all {rows.length.toLocaleString()} file{rows.length === 1 ? "" : "s"}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {/* The unmatched card (the files the technique left in place — they never move). */}
          {unmatched.length > 0 && (
            <div className="rounded-md border border-dashed bg-[var(--surface)]">
              <div className="flex items-center gap-2 px-3 py-2">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Stay in place</span>
                <span className="ml-auto text-[10px] tabular-nums text-[var(--text-muted)]">{unmatched.length.toLocaleString()} file{unmatched.length === 1 ? "" : "s"} the technique did not claim</span>
              </div>
            </div>
          )}
        </div>

        {/* The honest notes (the same list the organizer tab shows). */}
        {session.Plan.Notes.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-md border bg-[var(--surface-hover)] p-2.5">
            {session.Plan.Notes.map((note) => <li key={note} className="flex items-start gap-1.5 text-[11px] text-[var(--text-muted)]"><Info className="mt-0.5 size-3 shrink-0" />{note}</li>)}
          </ul>
        )}

        {/* The file-preview drawer (the results tab's group-detail rhythm — the picked file's metadata + head bytes + the same-cluster pair diff, read-only). */}
        {previewIdx !== null && (
          <OrganizerFileDrawer
            session={session}
            idx={previewIdx}
            clusterRows={rowsByCluster.get(session.Plan.Entries.find((entry) => entry.Idx === previewIdx)?.ClusterKey ?? "") ?? []}
            compareIdx={compareIdx}
            onPickCompare={(idx) => setCompareIdx(idx)}
            onClose={() => { setPreviewIdx(null); setCompareIdx(null); }}
          />
        )}
      </div>
    </div>
  );
}

/* ── THE FILE-PREVIEW DRAWER ────────────────────────────────────────────────── */

/** One cluster row as the preview surfaces pass it around. */
interface OrganizerRow { Idx: number; Name: string; RelPath: string; Size: number; File: File | null; Ext: string }

/** The tile's right-click layer — the results gallery's own contract mirrored onto the cluster preview: Open file (the OS default application, or the bytes in a new tab), Open containing folder (the file manager, or the folder path on the clipboard), Copy the full path, Compare with… (the same-cluster pair diff) and the Preview drawer. Every action resolves through the granted roots with the same grant guards and toasts the results tab carries. */
function OrganizerTileMenu({ session, row, onPreview, children }: { session: OrganizerSession; row: OrganizerRow; onPreview: () => void; children: React.ReactNode }) {
  // The IDE context (the clipboard + the toast contract).
  const ide = useIde();
  // The granted root the session analyzed (case-insensitive name match — the run panel's own resolver).
  const grantedRoot = ide.roots.find((entry) => entry.Name.toLowerCase() === session.RootName.toLowerCase()) ?? null;
  // The open helper (the results gallery's own contract).
  const OpenTileFile = async () => {
    if (!grantedRoot?.Granted) {
      ide.Toast(`The folder “${session.RootName}” is no longer granted — re-grant it in the Sources sidebar to open its files.`, "warning", "Cannot open");
      return;
    }
    const outcome = await OpenFileWithDefaultApp(grantedRoot.Granted, row.RelPath);
    if (outcome.Kind === "opened") {
      ide.Toast(`Opened “${row.Name}” with its default application.`, "success", "File opened");
    } else {
      ide.Toast(`The file “${row.Name}” could not be opened — the OS refused it or the popup blocker stopped the tab.`, "danger", "Open failed");
    }
  };
  // The reveal helper.
  const RevealTileFile = async () => {
    if (!grantedRoot?.Granted) {
      ide.Toast(`The folder “${session.RootName}” is no longer granted — re-grant it in the Sources sidebar to reveal its files.`, "warning", "Cannot reveal");
      return;
    }
    const outcome = await RevealFileInFolder(grantedRoot.Granted, row.RelPath);
    if (outcome.Kind === "revealed") {
      ide.Toast(`Revealed “${row.Name}” in your file manager.`, "success", "Revealed");
    } else if (outcome.Kind === "copied") {
      ide.Toast(`A web page cannot open your OS file manager — the containing folder “${outcome.FolderPath}” is on your clipboard instead (the desktop build reveals the file directly).`, "info", "Folder path copied");
    } else {
      ide.Toast(`The folder path for “${row.Name}” could not be opened or copied — the clipboard denied access.`, "danger", "Reveal failed");
    }
  };
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuLabel className="max-w-56 truncate font-mono normal-case" title={row.RelPath}>{row.Name}</ContextMenuLabel>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={onPreview} title="The metadata, the head bytes and the same-cluster pair diff (read-only)">
          <FileText className="size-4" /> Preview…
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void OpenTileFile()} title="Opens the file with its OS default application (the plain browser opens the file's own bytes in a new tab)">
          <FileGlyph className="size-4" /> Open file…
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => void RevealTileFile()} title="Opens your file manager on the folder holding this file (the plain browser copies the folder path instead)">
          <FolderOpen className="size-4" /> Open containing folder…
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => { void ide.CopyToClipboard(`${session.RootName}/${row.RelPath}`, "path").then((wrote) => { if (wrote) { ide.Toast("The full path is on the clipboard.", "info", "Path copied"); } }); }} title={`${session.RootName}/${row.RelPath}`}>
          <Copy className="size-4" /> Copy the full path
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The text-ish extensions (the head preview decodes these as text; everything else renders a hex dump). */
const TEXT_PREVIEW_EXTS = new Set([".txt", ".md", ".markdown", ".json", ".csv", ".tsv", ".log", ".xml", ".yml", ".yaml", ".ini", ".cfg", ".conf", ".html", ".htm", ".css", ".js", ".mjs", ".ts", ".tsx", ".jsx", ".py", ".rb", ".rs", ".go", ".c", ".h", ".cpp", ".cs", ".java", ".sh", ".bat", ".ps1", ".sql", ".srt", ".vtt", ".tex", ".svg"]);

/** The preview's head budget (the same 16 KB the content techniques sample — the preview shows exactly the bytes the clustering judged). */
const PREVIEW_HEAD_BYTES = 16 * 1024;

/** The pair-diff chunk (1 KB per block — a 16 KB head renders as 16 honest blocks). */
const PREVIEW_DIFF_CHUNK = 1024;

/** The file-preview drawer: the Results tab's group-detail rhythm on the cluster preview — the picked file's metadata, its media preview (an image thumbnail, a VIDEO with play controls, an AUDIO strip with play controls, decoded text or a hex dump) and the same-cluster pair diff (a REAL byte comparison over the head samples: 1 KB blocks, green where the pair matches, red where it differs — a stronger claim than the results tab's digest-summary strip, because here the bytes are actually re-read). Read-only, always: nothing in this drawer is a modification path — the Open and Reveal actions are the SAME read-only helpers the results detail card carries (the OS default application / the file manager, or the browser's new-tab bytes / clipboard fallbacks). */
function OrganizerFileDrawer({ session, idx, clusterRows, compareIdx, onPickCompare, onClose }: { session: OrganizerSession; idx: number; clusterRows: OrganizerRow[]; compareIdx: number | null; onPickCompare: (idx: number | null) => void; onClose: () => void }) {
  // The IDE context (the open/reveal helpers resolve through the granted roots, exactly like the results detail card).
  const ide = useIde();
  // The picked file + its pair partner (both resolve through the session's own Idx space).
  const file = session.Files[idx] ?? null;
  const partner = compareIdx !== null ? (session.Files[compareIdx] ?? null) : null;
  // The picked file's head sample (the async read) + its image object URL.
  const [head, setHead] = React.useState<Uint8Array | null>(null);
  const [imageUrl, setImageUrl] = React.useState<string | null>(null);
  // The playable media object URL (a video or an audio file — the element with controls reads the whole file through the object URL, never a head slice).
  const [mediaUrl, setMediaUrl] = React.useState<string | null>(null);
  // The partner's head sample (the diff strip reads both).
  const [partnerHead, setPartnerHead] = React.useState<Uint8Array | null>(null);
  // The read-failure note (a vanished or locked file names it — never a silent empty panel).
  const [readError, setReadError] = React.useState<string | null>(null);
  // The image lightbox (click the drawer's thumbnail to enlarge — the full-viewport picture with the name, Escape or a click closes).
  const [lightbox, setLightbox] = React.useState(false);
  // The lightbox's focus trap (the shared primitive — the Tab cycle stays inside the picture view, and the closing restores the thumbnail's focus).
  const lightboxTrap = useFocusTrap(lightbox);
  // The lightbox's Escape close (a WINDOW listener — the overlay div never owns the keyboard focus).
  React.useEffect(() => {
    if (!lightbox) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setLightbox(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [lightbox]);
  const isImage = file ? (EXTENSION_CATEGORIES.Images.split(" ").includes(file.Ext)) : false;
  const isVideo = file ? (EXTENSION_CATEGORIES.Videos.split(" ").includes(file.Ext)) : false;
  const isAudio = file ? (EXTENSION_CATEGORIES.Audio.split(" ").includes(file.Ext)) : false;
  const isPlayable = isVideo || isAudio;
  const isText = file ? TEXT_PREVIEW_EXTS.has(file.Ext) : false;
  // The head read (the picked file): an image or a playable medium creates the object URL (revoked on change/unmount); text and binary read the 16 KB head slice. A new pick resets the state first so a stale head never renders under a new name.
  React.useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setHead(null);
    setImageUrl(null);
    setMediaUrl(null);
    setReadError(null);
    const source = file?.File ?? null;
    if (source) {
      if (isImage || isPlayable) {
        url = URL.createObjectURL(source);
        if (isImage) {
          setImageUrl(url);
        } else {
          setMediaUrl(url);
        }
      } else {
        source.slice(0, PREVIEW_HEAD_BYTES).arrayBuffer().then((buffer) => {
          if (!cancelled) {
            setHead(new Uint8Array(buffer));
          }
        }).catch((error: unknown) => {
          if (!cancelled) {
            setReadError(String((error as Error)?.message ?? error));
          }
        });
      }
    }
    return () => {
      cancelled = true;
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the effect re-runs on the picked FILE (name+size identify it; the object identity changes every enumeration).
  }, [file?.Name, file?.Size, isImage, isPlayable]);
  // The partner's head read (the same slice, only while a partner is picked).
  React.useEffect(() => {
    let cancelled = false;
    setPartnerHead(null);
    const source = partner?.File ?? null;
    if (!source) {
      return () => { cancelled = true; };
    }
    source.slice(0, PREVIEW_HEAD_BYTES).arrayBuffer().then((buffer) => {
      if (!cancelled) {
        setPartnerHead(new Uint8Array(buffer));
      }
    }).catch(() => {
      // The diff strip reads only — a partner read failure renders the strip's honest "could not be read" note below.
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the effect re-runs on the partner FILE (name+size identify it).
  }, [partner?.Name, partner?.Size]);
  if (!file) {
    return null;
  }
  // The pair-diff blocks (1 KB chunks of BOTH heads — green where the bytes match, red where they differ; the shorter head's tail counts as differing against the longer one, so a size mismatch shows honestly).
  const diffBlocks: boolean[] = [];
  if (head && partnerHead) {
    const longest = Math.max(head.length, partnerHead.length);
    for (let offset = 0; offset < longest; offset += PREVIEW_DIFF_CHUNK) {
      const end = Math.min(offset + PREVIEW_DIFF_CHUNK, longest);
      let equal = head.length === partnerHead.length || (head.length >= end && partnerHead.length >= end);
      if (equal) {
        for (let i = offset; i < end; i += 1) {
          if (head[i] !== partnerHead[i]) {
            equal = false;
            break;
          }
        }
      }
      diffBlocks.push(equal);
    }
  }
  // The equal-block count (the summary line's figure).
  const equalBlocks = diffBlocks.filter(Boolean).length;
  // The hex dump rows (the first 128 bytes as 8×16 — offset, hex, the printable gutter).
  const hexRows: string[][] = [];
  if (head && !isImage && !isText) {
    for (let row = 0; row < Math.min(8, Math.ceil(head.length / 16)); row += 1) {
      const slice = head.slice(row * 16, row * 16 + 16);
      hexRows.push([
        (row * 16).toString(16).padStart(8, "0"),
        [...slice].map((byte) => byte.toString(16).padStart(2, "0")).join(" ").padEnd(47, " "),
        [...slice].map((byte) => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : ".")).join(""),
      ]);
    }
  }
  // The decoded text head (the first 800 characters; the decoder never throws).
  const textHead = head && isText ? new TextDecoder("utf-8", { fatal: false }).decode(head.slice(0, 800)) : null;
  // The same-cluster comparison candidates (the partner picks among these — the drawer never compares across clusters).
  const candidates = clusterRows.filter((row) => row.Idx !== idx).slice(0, 12);
  // The granted root the session analyzed (case-insensitive name match — the run panel's own resolver; null when the root was removed since the analysis).
  const grantedRoot = ide.roots.find((entry) => entry.Name.toLowerCase() === session.RootName.toLowerCase()) ?? null;
  // The open helper (the results detail card's own contract: the OS default application on the desktop, the file's bytes in a new tab in the browser).
  const OpenDrawerFile = async () => {
    // The grant guard.
    if (!grantedRoot?.Granted) {
      ide.Toast(`The folder “${session.RootName}” is no longer granted — re-grant it in the Sources sidebar to open its files.`, "warning", "Cannot open");
      return;
    }
    const outcome = await OpenFileWithDefaultApp(grantedRoot.Granted, file.RelPath);
    if (outcome.Kind === "opened") {
      ide.Toast(`Opened “${file.Name}” with its default application.`, "success", "File opened");
    } else {
      ide.Toast(`The file “${file.Name}” could not be opened — the OS refused it or the popup blocker stopped the tab.`, "danger", "Open failed");
    }
  };
  // The reveal helper (the file manager on the desktop; the containing folder path on the clipboard in the browser).
  const RevealDrawerFile = async () => {
    // The grant guard.
    if (!grantedRoot?.Granted) {
      ide.Toast(`The folder “${session.RootName}” is no longer granted — re-grant it in the Sources sidebar to reveal its files.`, "warning", "Cannot reveal");
      return;
    }
    const outcome = await RevealFileInFolder(grantedRoot.Granted, file.RelPath);
    if (outcome.Kind === "revealed") {
      ide.Toast(`Revealed “${file.Name}” in your file manager.`, "success", "Revealed");
    } else if (outcome.Kind === "copied") {
      ide.Toast(`A web page cannot open your OS file manager — the containing folder “${outcome.FolderPath}” is on your clipboard instead (the desktop build reveals the file directly).`, "info", "Folder path copied");
    } else {
      ide.Toast(`The folder path for “${file.Name}” could not be opened or copied — the clipboard denied access.`, "danger", "Reveal failed");
    }
  };
  return (
    <aside className="fixed bottom-3 right-3 top-14 z-40 flex w-[min(22rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border bg-[var(--bg)] shadow-xl" aria-label="The file preview" role="complementary">
      {/* The header — the name + the open/reveal actions (the results detail card's pair, read-only) + the close. */}
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <FileText className="size-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-xs font-semibold" title={file.RelPath}>{file.Name}</span>
        {/* The open button (the OS default application on the desktop; the file's own bytes in a new tab in the browser — the same OpenFileWithDefaultApp helper the results detail card uses). */}
        <button type="button" onClick={() => void OpenDrawerFile()} className="shrink-0 rounded p-0.5 text-[var(--text-muted)] opacity-60 hover:opacity-100 hover:text-[var(--primary)]" title="Open this file with its default application (the browser opens the bytes in a new tab)" aria-label={`Open ${file.Name}`}>
          <FileGlyph className="size-3.5" aria-hidden="true" />
        </button>
        {/* The reveal button (the OS file manager on the desktop; the containing folder path on the clipboard in the browser). */}
        <button type="button" onClick={() => void RevealDrawerFile()} className="shrink-0 rounded p-0.5 text-[var(--text-muted)] opacity-60 hover:opacity-100 hover:text-[var(--primary)]" title="Open the folder holding this file (the browser copies the folder path)" aria-label={`Open the containing folder of ${file.Name}`}>
          <FolderOpen className="size-3.5" aria-hidden="true" />
        </button>
        <button type="button" onClick={onClose} className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text)]" aria-label="Close the file preview" title="Close the file preview"><X className="size-3.5" aria-hidden="true" /></button>
      </div>
      <div className="dupexam-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2">
        {/* The metadata grid (the results detail card's shape). */}
        <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[10px] leading-relaxed">
          <span className="text-[var(--text-muted)]">Path</span>
          <span className="break-all font-mono" title={file.RelPath}>{session.RootName}/{file.RelPath}</span>
          <span className="text-[var(--text-muted)]">Size</span>
          <span className="tabular-nums">{FormatBytes(file.Size)}</span>
          <span className="text-[var(--text-muted)]">Modified</span>
          <span className="tabular-nums">{FormatDate(file.Mtime)}</span>
          <span className="text-[var(--text-muted)]">Extension</span>
          <span className="font-mono">{file.Ext || "(none)"}</span>
          <span className="text-[var(--text-muted)]">Lands under</span>
          <span className="break-all font-mono">{session.DestinationFolder}/{session.Plan.Entries.find((entry) => entry.Idx === idx)?.ClusterKey ?? ""}/</span>
        </div>
        {/* The head preview — the image thumbnail / the playable video or audio / the decoded text / the hex dump (the exact bytes the content techniques judged). */}
        <div className="mt-2">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Head preview (read-only — the first {isImage ? "frame" : isPlayable ? "playthrough" : `up to ${PREVIEW_HEAD_BYTES / 1024} KB`})</div>
          {readError && <p className="text-[10px] text-[var(--danger)]">The head could not be read: {readError}</p>}
          {!readError && !file.File && <p className="text-[10px] text-[var(--text-muted)]">The file object is not held by this session — re-analyze the root to preview its bytes.</p>}
          {!readError && file.File && imageUrl && (
            <button type="button" onClick={() => setLightbox(true)} className="group relative block w-full" title="Click to enlarge the picture" aria-label={`Enlarge ${file.Name}`}>
              <img src={imageUrl} alt={`The head of ${file.Name}`} className="max-h-40 w-full rounded border object-contain" />
              <span className="absolute bottom-1 right-1 rounded bg-[color-mix(in_srgb,var(--bg)_65%,transparent)] p-1 text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true"><ZoomIn className="size-3" /></span>
            </button>
          )}
          {!readError && file.File && mediaUrl && isVideo && <video src={mediaUrl} controls preload="metadata" className="max-h-48 w-full rounded border" aria-label={`Play ${file.Name}`} />}
          {!readError && file.File && mediaUrl && isAudio && <audio src={mediaUrl} controls preload="metadata" className="w-full" aria-label={`Play ${file.Name}`} />}
          {!readError && file.File && !imageUrl && !mediaUrl && textHead !== null && <pre className="max-h-40 overflow-auto rounded border bg-[var(--surface)] p-1.5 font-mono text-[10px] leading-relaxed whitespace-pre-wrap break-all">{textHead}{head && head.length > 800 ? "\n…" : ""}</pre>}
          {!readError && file.File && !imageUrl && !mediaUrl && textHead === null && (
            head === null ? <p className="text-[10px] text-[var(--text-muted)]">Reading the head…</p> : (
              <pre className="overflow-auto rounded border bg-[var(--surface)] p-1.5 font-mono text-[9px] leading-relaxed">{hexRows.map((row) => `${row[0]}  ${row[1]}  |${row[2]}|`).join("\n")}{head.length > 128 ? `\n… (${head.length.toLocaleString()} bytes sampled)` : ""}</pre>
            )
          )}
        </div>
        {/* The pair diff (the results' diff-pick flow: pick a partner from the same cluster — the strip re-reads BOTH heads and compares 1 KB blocks). */}
        <div className="mt-2">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Pair diff (read-only)</div>
          {candidates.length === 0 ? (
            <p className="text-[10px] text-[var(--text-muted)]">This file's cluster has no other member to compare against.</p>
          ) : !partner ? (
            <div className="flex flex-wrap gap-1">
              {candidates.map((row) => (
                <button key={row.Idx} type="button" onClick={() => onPickCompare(row.Idx)} className="max-w-full truncate rounded border px-1.5 py-0.5 text-[10px] hover:bg-[var(--surface-hover)]" title={`Compare with ${row.RelPath}`}>{row.Name}</button>
              ))}
            </div>
          ) : (
            <div className="rounded border bg-[var(--surface)] p-2 text-[10px] leading-relaxed">
              <div className="mb-1 break-all font-mono text-[var(--text-muted)]" title={partner.RelPath}>vs {partner.Name}</div>
              {head && partnerHead ? (
                <>
                  <div className="flex gap-0.5" role="img" aria-label={`${equalBlocks} of ${diffBlocks.length} head blocks identical`} title={`${equalBlocks} of ${diffBlocks.length} head blocks identical`}>
                    {diffBlocks.map((equal, position) => (
                      <span key={position} className={`h-2 flex-1 rounded-sm ${equal ? "bg-[var(--success)]" : "bg-[var(--danger)]"}`} />
                    ))}
                  </div>
                  <div className="mt-1 grid grid-cols-[auto_1fr] gap-x-2">
                    <span className="text-[var(--text-muted)]">Heads</span>
                    <span>{equalBlocks === diffBlocks.length ? `identical — all ${diffBlocks.length} KB block${diffBlocks.length === 1 ? "" : "s"} match` : `${equalBlocks} of ${diffBlocks.length} KB blocks match`}</span>
                    <span className="text-[var(--text-muted)]">Size</span>
                    <span>{file.Size === partner.Size ? "identical" : `${FormatBytes(file.Size)} vs ${FormatBytes(partner.Size)}`}</span>
                    <span className="text-[var(--text-muted)]">Modified</span>
                    <span>{(() => { const days = Math.round(Math.abs(new Date(file.Mtime).setHours(0, 0, 0, 0) - new Date(partner.Mtime).setHours(0, 0, 0, 0)) / 86400000); return days === 0 ? "same day" : `${days} day${days === 1 ? "" : "s"} apart`; })()}</span>
                  </div>
                </>
              ) : (
                <p className="text-[var(--text-muted)]">Reading both heads…</p>
              )}
              <button type="button" onClick={() => onPickCompare(null)} className="mt-1 rounded border px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--text)]">Pick a different partner</button>
            </div>
          )}
        </div>
      </div>
      {/* The image lightbox (the results board's enlarge rhythm — click the thumbnail, see the picture full-viewport with its name; Escape, the X or a backdrop click closes). */}
      {lightbox && imageUrl && (
        <div ref={lightboxTrap} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[color-mix(in_srgb,var(--bg)_88%,black)] p-4" role="dialog" aria-modal="true" aria-label={`The enlarged ${file.Name}`} onClick={() => setLightbox(false)} onKeyDown={(event) => { if (event.key === "Escape") { setLightbox(false); } }}>
          <img src={imageUrl} alt={`The enlarged ${file.Name}`} className="max-h-[80vh] max-w-full rounded border object-contain" onClick={(event) => event.stopPropagation()} />
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]" onClick={(event) => event.stopPropagation()}>
            <span className="max-w-[60vw] truncate font-mono" title={file.Name}>{file.Name}</span>
            <span className="tabular-nums">{FormatBytes(file.Size)}</span>
            <button type="button" onClick={() => setLightbox(false)} className="rounded border p-1 hover:bg-[var(--surface-hover)]" aria-label="Close the enlarged picture"><X className="size-3.5" /></button>
          </div>
        </div>
      )}
    </aside>
  );
}

/** The per-family technique order (the picker's option groups DERIVE from the registry's own families — a hand-maintained id list once lagged the registry and four techniques (the visual, audio and keyframe media techniques plus the versioned-name grouping) were unreachable from the picker entirely; the registry is now the single source, every technique selectable). */
const ORGANIZE_TECHNIQUE_IDS_FOR_SELECT: Record<"type" | "date" | "content" | "pattern", OrganizeTechniqueId[]> = Object.fromEntries(
  (["type", "date", "content", "pattern"] as const).map((family) => [family, ORGANIZE_TECHNIQUES.filter((technique) => technique.Family === family).map((technique) => technique.Id)]),
) as Record<"type" | "date" | "content" | "pattern", OrganizeTechniqueId[]>;
