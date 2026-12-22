"use client";

/** The output panel surfaces: the live log tail (with search, export and per-line right-click context menus) — the operations history moved to the shared dialog body in dialogs.tsx. */
import * as React from "react";
import { useIde } from "@/components/dupexam/ide-state";
import { Logger, LOG_LEVELS, type LogEntry } from "@/lib/dupexam/logger";
import { Download, ClipboardCopy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";

/** One log line rendered with its right-click context menu (copy line / copy message / filter to this message) — text WRAPS (no horizontal scroll on long paths). The line is FOCUSABLE: Enter copies it whole (keyboard users reach the same copy the context menu carries — the old trigger div was unfocusable, so the per-line copy had no keyboard path at all). */
function LogLine({ entry }: { entry: LogEntry }) {
  // The state + actions (the copy rides the ring-recording helper).
  const ide = useIde();
  // The clipboard helper.
  const lineText = `${new Date(entry.Ts).toISOString().slice(11, 23)} ${entry.Level.toUpperCase()} ${entry.Message}${entry.Detail ? ` — ${entry.Detail}` : ""}`;
  // The double-click copy (the line is no tab stop — 500 focusable nodes buried every real control; the context menu stays the keyboard path).
  const copyLine = () => {
    void ide.CopyToClipboard(lineText, "line");
    ide.Toast("The log line is on the clipboard.", "info", "Line copied");
  };
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className={`log-${entry.Level} rounded-xs break-words whitespace-pre-wrap`} onDoubleClick={copyLine} title="Double-click copies this line — or right-click for the menu">
          <span className="mr-2 shrink-0 text-[var(--text-muted)]">{new Date(entry.Ts).toISOString().slice(11, 23)}</span>
          <span className="mr-2 inline-block w-16 shrink-0 font-semibold uppercase">{entry.Level}</span>
          <span className="break-all">{entry.Message}</span>
          {entry.Detail && <span className="ml-2 break-all text-[var(--text-muted)]">— {entry.Detail}</span>}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuLabel>{entry.Level.toUpperCase()} · {new Date(entry.Ts).toISOString().slice(11, 23)}</ContextMenuLabel>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => { void ide.CopyToClipboard(lineText, "line").then((wrote) => { if (wrote) { ide.Toast("The log line is on the clipboard.", "info", "Line copied"); } }); }}>
          <ClipboardCopy className="size-4" /> Copy the whole line
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => { void ide.CopyToClipboard(`${entry.Message}${entry.Detail ? ` — ${entry.Detail}` : ""}`, "line").then((wrote) => { if (wrote) { ide.Toast("The log message is on the clipboard.", "info", "Message copied"); } }); }}>
          <ClipboardCopy className="size-4" /> Copy the message only
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
 );
}

/** The log body — the shared line renderer (the panel and the modal both use it; ONE subscription per mount, re-rendering from the change payload). The level chips live OUTSIDE this body — the caller's toolbar renders LevelChips, because a sticky row inside the scrolling viewport let the log lines slide underneath the chips' own padding and clip mid-glyph against them. */
export function LogBody({ needle = "", chipFloor = null }: { needle?: string; chipFloor?: number | null }) {
  // The state + actions.
  const ide = useIde();
  // The live entries window (subscribed once; the listener mutates state from the change payload, never re-reads the store per surface).
  const [entries, setEntries] = React.useState<LogEntry[]>(() => [...Logger.Entries]);
  // The settled search needle (the raw input re-renders instantly; the FILTER pass runs at typing cadence — the old path re-walked the whole 20k ring on every keystroke).
  const [settledNeedle, setSettledNeedle] = React.useState(needle);
  React.useEffect(() => {
    const timer = setTimeout(() => setSettledNeedle(needle), 150);
    return () => clearTimeout(timer);
  }, [needle]);
  // The subscription effect.
  React.useEffect(() => {
    // The initial load.
    setEntries([...Logger.Entries]);
    const unsubscribe = Logger.OnEntry((change) => {
      if (change.Kind === "Clear") {
        setEntries([]);
      } else {
        // The append: a copy-on-write window (the ring shifts at most one entry).
        setEntries((prev) => {
          const next = prev.length >= Logger.MaxEntries ? prev.slice(1) : prev.slice();
          next.push(change.Entry);
          return next;
        });
      }
    });
    return unsubscribe;
  }, []);
  // The auto-scroll anchor.
  const tail = React.useRef<HTMLDivElement>(null);
  // The autoscroll effect — gated on an EMPTY search needle too: while a needle filters the log, the follow yanked the container back to the tail on every append, making the older matches the user was reading effectively unreachable.
  React.useEffect(() => {
    if (ide.settings.logs.autoscroll && !settledNeedle.trim()) {
      tail.current?.scrollIntoView({ block: "end" });
    }
  }, [entries, ide.settings.logs.autoscroll, settledNeedle]);
  // The level floor (the settings floor is the DEFAULT; the quick chips override per view — the chip state lives with the CALLER so the chips render outside the scrolling region and never overlap the lines).
  const floor = chipFloor ?? { debug: 10, info: 20, warn: 30, error: 40 }[ide.settings.logs.level] ?? 10;
  // The needle (raw for the empty-state echo; lowered once for the filter itself — reads the SETTLED value).
  const needleLower = settledNeedle.trim().toLowerCase();
  // The visible entries (level floor + the search needle when set) — MEMOIZED (the old inline filter re-ran over the whole 20k ring on every render, including every append's re-render).
  const visible = React.useMemo(() => entries.filter((entry) => ({ debug: 10, info: 20, warn: 30, error: 40, critical: 50 }[entry.Level] ?? 20) >= floor && (!needleLower || `${entry.Message} ${entry.Detail}`.toLowerCase().includes(needleLower))), [entries, floor, needleLower]);
  // The RENDER CAP (the panel mounts at most 500 line nodes — each wrapped in its own context
  // menu; the old body mounted every filtered line, up to the 20,000-entry ring, in one pass).
  const RENDER_CAP = 500;
  const shown = visible.length > RENDER_CAP ? visible.slice(-RENDER_CAP) : visible;
  return (
    <>
      {visible.length > RENDER_CAP && (
        <div className="mb-1 rounded border border-dashed px-2 py-1 text-[10px] text-[var(--text-muted)]" title="The exports (TXT/CSV/JSON) carry the FULL filtered window — the cap only bounds the mounted DOM nodes.">
          Rendering the newest {RENDER_CAP.toLocaleString()} of {visible.length.toLocaleString()} matching lines — the exports carry the full window.
        </div>
      )}
      {shown.map((entry) => (
        <LogLine key={entry.Seq} entry={entry} />
 ))}
      {visible.length === 0 && (
        <div className="py-6 text-center text-[var(--text-muted)]">
          {needle ? `No log lines match “${needle.trim()}”.` : `No log lines at this level — the ${ide.settings.logs.level} floor and the quick chips hide everything in the live window.`}
        </div>
      )}
      {/* The tail anchor. */}
      <div ref={tail} />
    </>
 );
}

/** The quick level chips — the narrow-without-a-settings-trip affordance (a click floors the view at that level; the active chip reverts to the settings floor). Rendered in the caller's toolbar, OUTSIDE the scrolling region, so the log lines can never pass underneath the buttons. */
export function LevelChips({ chipFloor, onChipFloorChange }: { chipFloor: number | null; onChipFloorChange(next: number | null): void }) {
  return (
    <span className="flex shrink-0 flex-wrap items-center gap-1">
      {([["debug", 10], ["info", 20], ["warn", 30], ["error", 40]] as const).map(([level, value]) => (
        <button key={level} type="button" onClick={() => onChipFloorChange(chipFloor === value ? null : value)} aria-pressed={chipFloor === value} className={`rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${chipFloor === value ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--text)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`} title={`Show ${level} and above`}>
          {level}
        </button>
      ))}
      {chipFloor !== null && (
        <button type="button" onClick={() => onChipFloorChange(null)} className="text-[10px] text-[var(--text-muted)] underline hover:text-[var(--text)]">
          back to the settings floor
        </button>
      )}
    </span>
  );
}

/** The shared log export toolbar trio (TXT / CSV / JSON) — ONE definition for the panel and the modal (the old pair duplicated the whole block). */
function LogExportButtons({ onExported }: { onExported(kind: "txt" | "csv" | "json"): void }) {
  // The export trigger (the shared download helper).
  // The export trigger (the shared download helper). An optional level floor exports ONLY that severity and above — the diagnostics slice, without the debug noise (the level floor uses the logger's own numeric ordering).
  const exportAs = (kind: "txt" | "csv" | "json", minLevel?: "debug" | "info" | "warn" | "error") => () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const clipped = minLevel ? Logger.Entries.filter((entry) => (LOG_LEVELS[entry.Level] ?? 0) >= LOG_LEVELS[minLevel]) : undefined;
    const text = kind === "txt" ? Logger.ToText(clipped) : kind === "csv" ? Logger.ToCsv(clipped) : kind === "json" ? Logger.ToJson(clipped) : "";
    const blob = new Blob([text], { type: kind === "json" ? "application/json" : "text/plain" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `dupexam-log-${stamp}.${kind}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // The deferred revoke (the synchronous revoke kills Firefox downloads).
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    onExported(kind);
  };
  return (
    <>
      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={exportAs("txt")} title="Export the live window as text">
        <Download className="size-3.5" /> TXT
      </Button>
      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={exportAs("csv")} title="Export the live window as CSV">
        <Download className="size-3.5" /> CSV
      </Button>
      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={exportAs("json")} title="Export the live window as JSON">
        <Download className="size-3.5" /> JSON
      </Button>
      <Button variant="outline" size="sm" className="h-7 text-xs" onClick={exportAs("txt", "warn")} title="Export only warn/error/critical entries as text — the diagnostics slice, without the debug noise">
        <Download className="size-3.5" /> WARN+
      </Button>
    </>
 );
}

/** The clear-with-confirmation helper (the Interface setting gates the confirmation; a destructive one-click clear never runs unguarded by default). */
function useLogClear() {
  // The state + the modal host.
  const ide = useIde();
  return () => {
    if (!ide.settings.ui.confirmLogClear) {
      Logger.Clear();
      ide.Toast("The log window was cleared.", "info", "Log cleared");
      return;
    }
    void import("@/components/dupexam/dialog-host").then(({ GetModalApi }) => GetModalApi().Confirm("Clear the log", `Empty the ${Logger.Entries.length.toLocaleString()} live log lines? The export below still carries the full window until then.`, { destructive: true, confirmLabel: "Clear" })).then((confirmed) => {
      if (confirmed) {
        Logger.Clear();
        ide.Toast("The log window was cleared.", "info", "Log cleared");
      }
    });
  };
}

/** The log view — the output panel tab: search + level floor + export buttons + clear (the clipboard strip reads the ring through the store). */

/** The logger's pub/sub subscription helper (the header-count chip's useSyncExternalStore subscribe — one listener per mounted chip). */
function SubscribeLogCounts(listener: () => void): () => void {
  return Logger.OnEntry(() => listener());
}

/** The live header-count chip — subscribed to the logger itself (the surrounding toolbar re-renders only on its OWN state, so a bare inline read of Logger.Count went stale between unrelated re-renders — the header chip now re-renders on every append/clear, exactly when its number changes). */
export function LogCountChip({ modal = false }: { modal?: boolean }) {
  // The snapshot: the live pair as one comparable string (unchanged values never re-render). The SERVER snapshot answers the static prerender with the empty pair (the chip hydrates to the live ring on the client — useSyncExternalStore demands the third argument whenever a page prerenders).
  const counts = React.useSyncExternalStore(SubscribeLogCounts, () => (modal ? `${Logger.Count} entries` : `${Logger.Count}/${Logger.Dropped() + Logger.Count}`), () => (modal ? "0 entries" : "0/0"));
  const [live, appended] = counts.split("/").map(Number);
  return modal ? (
    <span className="tabular text-xs text-[var(--text-muted)]">{live.toLocaleString()} entries</span>
  ) : (
    <span className="tabular text-xs text-[var(--text-muted)]" title={`Live window: ${live.toLocaleString()} of ${appended.toLocaleString()} appended`}>
      {live.toLocaleString()} / {appended.toLocaleString()}
    </span>
  );
}

export function LogView() {
  // The state + actions (the clipboard strip reads the ring through the store).
  const ide = useIde();
  // The search query (the panel owns it; the modal renders the plain body).
  const [query, setQuery] = React.useState("");
  // The quick level-floor override (the chips sit in the toolbar, above the scrolling lines).
  const [chipFloor, setChipFloor] = React.useState<number | null>(null);
  // The clear-with-confirmation trigger.
  const clearLog = useLogClear();
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* The clipboard-history strip (the last copies — click to re-copy, ✕ to clear). */}
      {ide.clipboard.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b bg-[var(--surface)] px-3 py-1.5">
          <ClipboardCopy className="size-3 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          {ide.clipboard.slice(0, ide.settings.ui.clipboardCapacity).map((entry) => (
            <button key={entry.Id} type="button" title={`${entry.Text.slice(0, 120)} — copied ${entry.Kind}, click to copy again`} onClick={() => void ide.CopyToClipboard(entry.Text, entry.Kind)} className="max-w-40 truncate rounded border px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]">
              {entry.Text.slice(0, 24)}
            </button>
 ))}
          <button type="button" onClick={() => ide.ClearClipboard()} aria-label="Clear the clipboard history" className="ml-auto shrink-0 rounded p-0.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--danger)]">
            ✕
          </button>
        </div>
 )}
      {/* The toolbar. */}
      <div className="flex flex-wrap items-center gap-2 border-b bg-[var(--surface)] px-3 py-2">
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the log…" className="h-7 w-48 text-xs" aria-label="Search the log" />
        <LevelChips chipFloor={chipFloor} onChipFloorChange={setChipFloor} />
        <LogCountChip />
        <div className="ml-auto flex items-center gap-1.5">
          <LogExportButtons onExported={(kind) => ide.Toast(`The log window exported as ${kind.toUpperCase()}.`, "success", "Log exported")} />
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={clearLog} title={ide.settings.ui.confirmLogClear ? "A confirmation opens first (Interface settings)" : "Clears immediately (the confirmation is off in Interface settings)"}>
            Clear
          </Button>
        </div>
      </div>
      {/* The log lines (filtered by the query when set). */}
      <div className="dupexam-scroll min-h-0 flex-1 px-3 py-1 font-mono text-xs leading-6">
        <FilteredLogBody query={query} chipFloor={chipFloor} />
      </div>
    </div>
 );
}

/** The LOG MODAL body — the same log with its own toolbar: download buttons (TXT/CSV/JSON), a copy-all button, the search box, and the wrapped lines. */
export function LogModalBody() {
  // The state + actions.
  const ide = useIde();
  // The search query.
  const [query, setQuery] = React.useState("");
  // The quick level-floor override (the chips sit in the modal toolbar, above the scrolling lines).
  const [chipFloor, setChipFloor] = React.useState<number | null>(null);
  // The clear-with-confirmation trigger.
  const clearLog = useLogClear();
  // The copy-all trigger (the whole live window as text).
  const copyAll = () => {
    void ide.CopyToClipboard(Logger.ToText(), "line");
    ide.Toast(`Copied ${Logger.Entries.length.toLocaleString()} log lines to the clipboard.`, "info", "Log copied");
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* The modal toolbar: search + copy-all + the export trio + clear — PINNED under the header (the host gives this body a non-scrolling flex column, so the toolbar never rides away with the lines). */}
      <div className="flex flex-wrap items-center gap-2 border-b px-5 py-2">
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search the log…" className="h-7 w-48 text-xs" aria-label="Search the log (modal)" />
        <LevelChips chipFloor={chipFloor} onChipFloorChange={setChipFloor} />
        <LogCountChip modal />
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={copyAll} title="Copy the whole live window to the clipboard">
            <ClipboardCopy className="size-3.5" /> Copy all
          </Button>
          <LogExportButtons onExported={(kind) => ide.Toast(`The log window exported as ${kind.toUpperCase()}.`, "success", "Log exported")} />
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={clearLog} title={ide.settings.ui.confirmLogClear ? "A confirmation opens first (Settings ▸ Interface owns the switch)" : "Clears immediately — the confirmation is off in Settings ▸ Interface"}>
            Clear
          </Button>
        </div>
      </div>
      {/* The wrapped log lines (no horizontal scroll — long paths fold) — the ONE scroll region in the modal. */}
      <div className="dupexam-scroll min-h-0 flex-1 px-5 py-2 font-mono text-xs leading-6">
        <LogBody needle={query} chipFloor={chipFloor} />
      </div>
    </div>
  );
}

/** The query-filtered log body wrapper (ONE subscription: LogBody receives the RAW needle and lowercases it internally — the empty state echoes what the user typed). */
function FilteredLogBody({ query, chipFloor }: { query: string; chipFloor: number | null }) {
  return <LogBody needle={query} chipFloor={chipFloor} />;
}
