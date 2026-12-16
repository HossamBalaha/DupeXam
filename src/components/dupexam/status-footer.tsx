"use client";

/** The status footer — an IDE-style bar with live clickable chips: scan phase, counts, reclaimable bytes, selection, workers, roots, the FS API grant and the version. Every chip is an affordance (a click opens its surface), never dead text. */
import * as React from "react";
import { useIde, DisplayWorkerCount, IsScanning } from "@/components/dupexam/ide-state";
import { useLiveScanStats } from "@/lib/dupexam/scan-stats";
import { FormatBytes } from "@/lib/dupexam/utils";
import { APP_VERSION } from "@/lib/dupexam/config";

/** One status chip — a clickable affordance with a hover hint. */
function Chip({ children, title, tone, onClick }: { children: React.ReactNode; title?: string; tone?: "idle" | "running" | "success" | "error" | "warning"; onClick?(): void }) {
  // The tone classes.
  const tones: Record<string, string> = { idle: "", running: "text-[var(--primary)]", success: "text-[var(--success)]", error: "text-[var(--danger)]", warning: "text-[var(--warning)]" };
  // The shared chip classes (a button when clickable, a status otherwise).
  const classes = `flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] leading-tight transition-colors ${onClick ? "cursor-pointer hover:bg-[var(--surface-hover)]" : ""} ${tones[tone ?? "idle"]}`;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} title={title} className={classes}>
        {children}
      </button>
 );
  }
  return (
    // No role="status" here: an implicit aria-live="polite" on the rate chip announced every ~125ms during a scan — screen-reader chatter. The footer's live figures surface through the phase chip's text and the toast system.
    <span className={classes} title={title} aria-live="off">
      {children}
    </span>
 );
}

/** The phase label mapping (one export — the sidebar, menubar and footer all read THIS, never their own copies). */
export function PhaseLabel(phase: string): string {
  // The label table.
  const labels: Record<string, string> = { idle: "Ready", enumerate: "Enumerating", quick: "Quick hashes", full: "Full hashes", grouping: "Grouping", verify: "Verifying bytes", similar: "Similar matching", done: "Done", cancelled: "Cancelled", error: "Error" };
  return labels[phase] ?? phase;
}

/** The secondary chips rendered on wide viewports — the overflow chip's count derives from THIS array (a hardcoded 3 drifted the moment a chip was added). */
const SECONDARY_CHIP_TITLES = ["Bytes seen this scan", "Hash workers", "Granted roots", "The GPU accelerator"];

/** The exported footer. */
export function StatusFooter() {
  // The state + actions.
  const ide = useIde();
  // The live scan figures (the external store — the 8-10 Hz scan ticks re-render the footer chips, never the whole IDE).
  const live = useLiveScanStats();
  // The live derived figures.
  const fileCount = ide.files.length;
  const groupCount = ide.groups.length;
  // The wasted split (exact reclaimable vs similar-matched ESTIMATES, marked with ~).
  const exactWasted = ide.groups.filter((group) => group.Kind === "Exact").reduce((acc, group) => acc + group.Wasted, 0);
  const similarWasted = ide.groups.filter((group) => group.Kind === "Similar").reduce((acc, group) => acc + group.Wasted, 0);
  const wastedBytes = exactWasted + similarWasted;
  // The keeper count (EVERY mark — the chip names its own truth now; the old "visible" label counted unfiltered marks under a filter-aware name).
  const keeperCount = ide.keepers.size;
  const scanning = IsScanning(ide.scan);
  return (
    <div className="flex h-7 shrink-0 items-center gap-2 border-t bg-[var(--surface)] px-3 text-[11px] text-[var(--text-muted)]" data-testid="status-bar" data-tutorial="status">
      {/* The scan phase chip (click: the Scan tab). */}
      <Chip title={live.ProgressDetail || "The live scan phase"} tone={scanning ? "running" : ide.scan.Phase === "error" ? "error" : "idle"} onClick={() => ide.SetTab("scan")}>
        <span className={`inline-block size-2 rounded-full ${scanning ? "animate-pulse bg-[var(--primary)]" : ide.scan.Phase === "done" ? "bg-[var(--success)]" : "bg-[var(--text-muted)]"}`} />
        {PhaseLabel(ide.scan.Phase)}
      </Chip>
      {/* The file count chip (click: the Scan tab). */}
      <Chip title="Files enumerated" onClick={() => ide.SetTab("scan")}>
        <strong className="tabular font-semibold text-[var(--text)]">{fileCount.toLocaleString()}</strong> files
      </Chip>
      {/* The group/wasted chips (click: the Results tab). */}
      <Chip title="Duplicate groups" onClick={() => ide.SetTab("results")}>
        <strong className="tabular font-semibold text-[var(--text)]">{groupCount.toLocaleString()}</strong> groups
      </Chip>
      <Chip title={`Reclaimable bytes — exact ${FormatBytes(exactWasted)}${similarWasted ? `, similar-matched estimates ~${FormatBytes(similarWasted)} (not guaranteed)` : ""}`} tone={wastedBytes > 0 ? "warning" : "idle"} onClick={() => ide.SetTab("results")}>
        {FormatBytes(exactWasted)}{similarWasted ? " +~" + FormatBytes(similarWasted) : ""} wasted
      </Chip>
      {/* The selection chip (click: the strategies dialog). */}
      <Chip title="Selected members" onClick={() => ide.OpenAux("strategies")}>
        <strong className="tabular font-semibold text-[var(--text)]">{ide.selected.size}</strong> selected
      </Chip>
      <Chip title={`Keeper marks (${keeperCount} total)`} onClick={() => ide.OpenAux("strategies")}>
        {keeperCount} keepers
      </Chip>
      {/* The right-side cluster (secondary chips fold away on narrow viewports; the primary trio stays). */}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <span className="hidden items-center gap-2 lg:flex" title="More status chips — widen the window or open the command palette">
          <Chip title={scanning ? "Bytes seen this scan (the rate is live) — click for the log tail" : "Bytes seen this scan — click for the log tail"} onClick={() => { ide.SetTab("scan"); ide.OpenAux("log"); }}>
            {scanning ? `${FormatBytes(live.BytesSeen)} @ ${Math.round(live.Rate).toLocaleString()} files/s` : FormatBytes(ide.scan.BytesSeen)}
          </Chip>
          <Chip title={live.Governor && scanning ? `The auto governor's live allocation — it ramps between 1 and 32 lanes following the stage's throughput (${live.PinnedLanes} was the starting point)` : "Hash workers — click to jump to the performance setting"} onClick={() => ide.OpenSettings("workers")}>
            {live.Governor && scanning ? `${live.LiveLanes.toLocaleString()} / 32 live` : `${DisplayWorkerCount(ide.settings)} workers`}
          </Chip>
          <Chip title="Granted roots" tone={ide.roots.length > 0 ? "success" : "warning"} onClick={() => ide.SetTab("scan")}>
            {ide.roots.length} roots
          </Chip>
          {/* The accelerator chip (the GPU's honest state — engaged, probing, refused, or off; click opens the Scan tab's GPU accelerator panel). */}
          <Chip title={live.GpuActive ? `The WebGPU accelerator is serving the SHA-256 quick checksums (${live.GpuJobsServed.toLocaleString()} jobs this scan) — click for the GPU accelerator panel` : live.GpuProbe ? "The WebGPU adapter probe is in flight — click for the GPU accelerator panel" : live.GpuLabel ? `${live.GpuLabel} — the CPU lanes carry the scan — click for the GPU accelerator panel` : "GPU acceleration off or unavailable — the CPU lanes carry the scan"} tone={live.GpuActive ? "success" : live.GpuProbe ? "running" : "idle"} onClick={() => ide.SetTab("scan")}>
            {live.GpuActive ? "GPU on" : live.GpuProbe ? "GPU…" : "CPU"}
          </Chip>
        </span>
        {/* The overflow indicator (below lg, the hidden secondary chips surface as one "+N"
        affordance — the count names the folded set). */}
        <span className="lg:hidden">
          <Chip title={`Rate, workers, roots and accelerator chips are hidden on this width — the command palette reaches every surface (${SECONDARY_CHIP_TITLES.length} chips folded)`} onClick={() => ide.TogglePalette()}>
            +{SECONDARY_CHIP_TITLES.length}
          </Chip>
        </span>
        <Chip title={ide.hasFsAccess ? "The File System Access API is available (full read/write) — click for the privacy note" : "No File System Access API — folder grants use the directory input (read-only; dispositions export copies) — click for the privacy note"} tone={ide.hasFsAccess ? "success" : "warning"} onClick={() => ide.OpenAux("about")}>
          {ide.hasFsAccess ? "FS API" : "Input mode"}
        </Chip>
        <Chip title="The app version" onClick={() => ide.OpenAux("about")}>
          v{APP_VERSION}
        </Chip>
      </div>
    </div>
 );
}
