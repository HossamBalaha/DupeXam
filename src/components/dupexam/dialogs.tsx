"use client";

/** The shell dialogs: the merged auxiliary modals (Strategies, Recovery, Operations history, Log), disposition wizards, shortcuts, about and the toast stack. The four former workspace views live here as proper modals — one at a time, sized to content, with no dead space. */
import * as React from "react";
import { UseString } from "@/lib/dupexam/strings";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Check, X } from "lucide-react";
import { useIde, useModals, IsScanning, type AuxDialog, type Toast as ToastShape } from "@/components/dupexam/ide-state";
import { HasFsApi, GetDesktopBridge } from "@/lib/dupexam/fs-compat";
import { ValidateRecoveryRoots, Executor, RecoveryEngine } from "@/lib/dupexam/executor";
import { RecallHandle } from "@/lib/dupexam/storage";
import { FormatBytes, FormatDate } from "@/lib/dupexam/utils";
import { APP_NAME, APP_VERSION, PublicAsset } from "@/lib/dupexam/config";
import { Selector, STRATEGIES, STRATEGY_CATEGORIES } from "@/lib/dupexam/selector";
import { LogModalBody } from "@/components/dupexam/panels";
import { RuleBuilderDialogBody } from "@/components/dupexam/rule-builder";

/** The strategy mechanism texts (the "?" help modal — one plain-language explanation per strategy, phrased around the signal the code actually reads). */
const STRATEGY_HELP: Record<string, string> = {
  KeepOldest: "Reads the modification time of every member and keeps the one with the EARLIEST stamp. The copy that has been on your disk the longest is treated as the original; every later copy joins the selection.",
  KeepNewest: "Reads the modification time of every member and keeps the one with the LATEST stamp. The most recently touched copy survives — useful when an application rewrites the file and the stale copies are the clutter.",
  KeepNewestPerFolder: "Groups the members by their folder, then keeps the NEWEST copy inside EACH folder. Use it when every folder deserves one current copy and only the redundant siblings inside the same folder should go.",
  KeepOldestPerFolder: "Groups the members by their folder, then keeps the OLDEST copy inside EACH folder — one proven original per location, the newer re-saves inside that same folder are selected.",
  KeepFirstScanned: "Keeps the member the enumeration met FIRST (the walk order of the granted roots, top to bottom). Deterministic and stable: re-running the scan on the same grants picks the same file.",
  KeepLastScanned: "Keeps the member the enumeration met LAST — the deepest, final file of the walk order survives.",
  KeepPriorityFolder: "Reads the root index of every member and keeps the copy inside the HIGHEST-PRIORITY root — the first folder you granted. Reorder the roots (right-click a root ▸ Raise/Lower priority) to change which root wins.",
  KeepShortestPath: "Measures the full path length of every member and keeps the shortest — the copy sitting closest to a root name, typically the tidier location.",
  KeepLongestPath: "Measures the full path length of every member and keeps the longest — the copy buried deepest, useful when the deeply archived copy is the one to preserve.",
  KeepAlphabeticalFirst: "Sorts the full paths as plain text and keeps the alphabetically first — a stable, human-predictable tiebreak that ignores times and sizes entirely.",
  KeepDensestRoot: "Counts how many of this group's members live in each granted root and keeps a copy from the root holding the MOST — the folder that already concentrates this content stays intact.",
  KeepSmallest: "Compares the byte sizes and keeps the smallest member (exact duplicates share a size, so this matters for near-match groups where a smaller variant is preferred).",
  KeepLargest: "Compares the byte sizes and keeps the largest member — for near-match groups the highest-resolution or least-trimmed variant survives.",
  KeepCanonicalName: "Tests every file name against the copy-ish pattern (copy, backup, old, bak, draft, tmp, a “(2)” suffix or a vNN version marker) and keeps the first name that reads like the ORIGINAL. report.pdf survives report - Copy.pdf.",
  KeepShortestName: "Keeps the member with the shortest file name — the copy without the suffixes, parentheses or annotations bolted on.",
  KeepFirstInFolder: "Groups the members by their folder and, inside EACH folder, keeps the alphabetically first copy — one clean name per location.",
  KeepLeastNested: "Counts the path segments and keeps the copy with the FEWEST — the file sitting nearest its root, not buried in year/month/day subfolders.",
  KeepMostNested: "Counts the path segments and keeps the copy with the MOST — the deeply filed copy survives while the loose copies at shallow levels are selected.",
  KeepOnePerRoot: "Groups the members by their granted root and keeps exactly ONE copy per root the group spans — every root keeps its local original, only the extra copies inside a root join the selection.",
  KeepOneInEach: "Walks the members in scan order and keeps the FIRST copy seen in every distinct folder — a fan-out keeper: many folders survive with one copy each, the redundant siblings go.",
  ProtectFolder: "Asks for a folder path, then keeps EVERY copy inside that folder (a whole-folder shield — nothing under it is ever selected) and selects every copy outside it. Use it to make an archive folder untouchable while clearing the same files from everywhere else.",
};

/** The worked-example sample group (the "?" help modal computes the keeper LIVE with the same KeepersFor the app uses — the illustration can never drift from the real behavior). */
const HELP_SAMPLE_FILES: import("@/lib/dupexam/types").FileRecord[] = [
  { Path: "Archive/report.pdf", Name: "report.pdf", Ext: ".pdf", Size: 20480, Mtime: Date.UTC(2024, 0, 15, 9, 0), RootIdx: 0, QuickHash: "", FastHash: null, FullHash: "aa", GroupIdx: 0, Score: 100, Synthetic: false, Seed: 0, Phash: null },
  { Path: "Archive/backup/report - Copy.pdf", Name: "report - Copy.pdf", Ext: ".pdf", Size: 20480, Mtime: Date.UTC(2025, 5, 2, 14, 30), RootIdx: 0, QuickHash: "", FastHash: null, FullHash: "aa", GroupIdx: 0, Score: 100, Synthetic: false, Seed: 0, Phash: null },
  { Path: "Work/report.pdf", Name: "report.pdf", Ext: ".pdf", Size: 20480, Mtime: Date.UTC(2026, 2, 8, 11, 15), RootIdx: 1, QuickHash: "", FastHash: null, FullHash: "aa", GroupIdx: 0, Score: 100, Synthetic: false, Seed: 0, Phash: null },
  { Path: "Work/report v2.pdf", Name: "report v2.pdf", Ext: ".pdf", Size: 20480, Mtime: Date.UTC(2026, 7, 20, 16, 45), RootIdx: 1, QuickHash: "", FastHash: null, FullHash: "aa", GroupIdx: 0, Score: 100, Synthetic: false, Seed: 0, Phash: null },
];

/** The "?" help modal body for one strategy (the mechanism text + the live worked example). */
function StrategyHelpBody({ strategyId }: { strategyId: string }) {
  // The strategy record.
  const strategy = STRATEGIES.find((entry) => entry.Id === strategyId);
  // The keepers computed LIVE over the sample group (the ProtectFolder example shields the Archive folder).
  const sampleGroup: import("@/lib/dupexam/types").DuplicateGroup = { GroupIdx: 0, Kind: "Exact", Hash: "aa", Size: 20480, Members: [0, 1, 2, 3], Score: 100, Wasted: 61440 };
  const keepers = Selector.KeepersFor(sampleGroup, HELP_SAMPLE_FILES, strategyId, strategyId === "ProtectFolder" ? "Archive" : "");
  return (
    <div className="space-y-3 text-sm">
      <p className="leading-relaxed">{STRATEGY_HELP[strategyId] ?? strategy?.Desc}</p>
      <div>
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">How it plays out — a live worked example</p>
        <p className="mb-2 text-xs text-[var(--text-muted)]">One duplicate group of four PDFs across two granted roots (Archive, then Work). The keeper tick and the “kept” row come from the same code the app runs on your data.</p>
        <div className="overflow-hidden rounded border">
          <table className="w-full text-xs">
            <thead className="bg-[var(--surface-hover)] text-left text-[10px] uppercase text-[var(--text-muted)]">
              <tr>
                <th className="p-1.5">Path</th>
                <th className="p-1.5 text-right">Modified</th>
                <th className="p-1.5 text-right">Root</th>
                <th className="p-1.5 text-right">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {HELP_SAMPLE_FILES.map((file, idx) => {
                // The keeper flag.
                const isKeeper = keepers.has(idx);
                return (
                  <tr key={file.Path} className={`border-t ${isKeeper ? "bg-[color-mix(in_srgb,var(--success)_10%,transparent)] font-medium" : ""}`}>
                    <td className="p-1.5 font-mono">{file.Path}</td>
                    <td className="tabular p-1.5 text-right text-[var(--text-muted)]">{new Date(file.Mtime).toISOString().slice(0, 10)}</td>
                    <td className="p-1.5 text-right text-[var(--text-muted)]">{file.RootIdx === 0 ? "Archive (#1)" : "Work (#2)"}</td>
                    <td className="p-1.5 text-right">
                      {isKeeper ? (
                        <span className="inline-flex items-center gap-1 text-[var(--success)]"><Check className="size-3" aria-hidden="true" /> kept</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[var(--danger)]"><X className="size-3" aria-hidden="true" /> selected</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-[var(--text-muted)]">{keepers.size} of 4 members kept · {4 - keepers.size} would join the selection{strategyId === "ProtectFolder" ? " (the example shields the Archive folder)" : ""}.</p>
      </div>
    </div>
  );
}

/** ─── The Strategies modal body (the former Strategies view) ────────── */
function StrategiesDialogBody() {
  // The state + actions.
  const ide = useIde();
  // The modal host (the ProtectFolder strategy prompts for its folder through the themed prompt).
  const modals = useModals();
  // The running-scan lock (the strategies apply over the group set — the same lock the Selection menu carries, so the dialog never offers an apply the action layer will refuse).
  const scanning = IsScanning(ide.scan);
  // The previewed strategy id (the per-group breakdown with the pin affordance).
  const [previewedId, setPreviewedId] = React.useState<string | null>(null);
  // The live strategy filter (label + description + category match — the 21 cards narrow without walking the category blocks).
  const [strategyNeedle, setStrategyNeedle] = React.useState("");
  // The open help-modal strategy id (the "?" affordance on every card).
  const [helpId, setHelpId] = React.useState<string | null>(null);
  // The pinned preview strip ref (activating a preview scrolls the card grid under the pinned stack).
  const previewRef = React.useRef<HTMLDivElement>(null);
  // The one matcher every surface shares (the card gate AND the empty-state predicate read the SAME predicate — a needle matching only a category label used to render cards AND the “no strategy matches” paragraph at once).
  const matchesNeedle = React.useCallback((strategy: (typeof STRATEGIES)[number], categoryLabel: string, needle: string) => {
    return !needle || strategy.Label.toLowerCase().includes(needle) || strategy.Desc.toLowerCase().includes(needle) || categoryLabel.toLowerCase().includes(needle);
  }, []);
  // The previewed strategy's per-group keeper list (the group, the keeper records, the selection count — the full KeepersFor set, so folder-aware strategies preview ALL their keepers).
  const previewGroups = React.useMemo(() => {
    if (!previewedId) {
      return [];
    }
    const previewedIdSepAt = previewedId.indexOf("::");
    const [plainId, protectRoot] = previewedIdSepAt >= 0 ? [previewedId.slice(0, previewedIdSepAt), previewedId.slice(previewedIdSepAt + 2)] : [previewedId, ""];
    return ide.groups.slice(0, 30).map((group) => {
      const keepers = Selector.KeepersFor(group, ide.files, plainId, protectRoot ?? "");
      const keeperPaths = [...keepers].map((idx) => ide.files[idx]?.Path ?? "—");
      return { group, keepers, keeperPaths, wouldSelect: group.Members.filter((idx) => !keepers.has(idx)).length };
    });
  }, [previewedId, ide.groups, ide.files]);
  // The preview activation: set the strategy + scroll the card grid under the pinned stack (the preview itself stays pinned — a click deep in the grid must never leave the preview above the fold). An un-rooted ProtectFolder PROMPTS for its folder first — the old preview ran it with an empty root and showed "—" for every group (the strategy keeps nothing without its folder).
  const openPreview = (strategyId: string) => {
    if (strategyId === "ProtectFolder") {
      void modals.Prompt("Protect a folder", "Preview the strategy over a folder — keep every copy inside it. Type the folder path as it appears in the results (e.g. MyDrive/Photos):", { placeholder: "MyDrive/Photos", confirmLabel: "Preview" }).then((folder) => {
        if (folder && folder.trim()) {
          setPreviewedId(`ProtectFolder::${folder.trim()}`);
          requestAnimationFrame(() => {
            previewRef.current?.scrollIntoView({ block: "start", behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth" });
          });
        }
      });
      return;
    }
    setPreviewedId(strategyId);
    requestAnimationFrame(() => {
      previewRef.current?.scrollIntoView({ block: "start", behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth" });
    });
  };
  // The strategy application with the ProtectFolder prompt (the folder rides the strategy call — the strategy never runs with an empty protected root).
  const applyStrategy = (strategyId: string) => {
    if (strategyId === "ProtectFolder") {
      void modals.Prompt("Protect a folder", "Keep every copy inside this folder; select the copies outside it. Type the folder path as it appears in the results (e.g. MyDrive/Photos):", { placeholder: "MyDrive/Photos", confirmLabel: "Protect" }).then((folder) => {
        if (folder && folder.trim()) {
          ide.ApplyStrategy(`ProtectFolder::${folder.trim()}`);
        }
      });
      return;
    }
    ide.ApplyStrategy(strategyId);
  };
  // The settled needle (lowercased once per render pass).
  const needle = strategyNeedle.trim().toLowerCase();
  return (
    <>
      {/* The ONE pinned stack: the search box rides the top and the preview strip rides DIRECTLY beneath it inside the same sticky container — the old two sibling sticky blocks both pinned at the same -top-4 coordinate and the later-in-DOM search box painted OVER the preview, hiding its controls mid-scroll. */}
      <div className="sticky -top-4 z-10 -mx-2 -mt-4 mb-3 space-y-2 rounded border bg-[var(--bg)] p-2.5 pt-3 shadow-sm">
        <div className="flex items-center gap-2">
          <input type="search" value={strategyNeedle} onChange={(event) => setStrategyNeedle(event.target.value)} placeholder="Filter the 21 strategies — name, description or category…" aria-label="Filter the strategies" className="h-8 w-full rounded border bg-transparent px-2.5 text-sm outline-none focus:border-[var(--primary)]" onKeyDown={(event) => { if (event.key === "Escape" && strategyNeedle) { event.stopPropagation(); setStrategyNeedle(""); } }} />
          {strategyNeedle && (
            <button type="button" onClick={() => setStrategyNeedle("")} className="shrink-0 rounded border px-2 py-0.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--text)]">
              Clear
            </button>
          )}
        </div>
        {previewedId && (
          <div ref={previewRef} className="rounded border bg-[var(--surface)] p-2">
            <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px]">
              <Check className="size-3.5 shrink-0 text-[var(--success)]" aria-hidden="true" />
              <span className="font-semibold">Preview: {STRATEGIES.find((strategy) => strategy.Id === (previewedId.indexOf("::") >= 0 ? previewedId.slice(0, previewedId.indexOf("::")) : previewedId))?.Label}</span>
              <span className="text-[var(--text-muted)]">— the first {previewGroups.length} of {ide.groups.length.toLocaleString()} group{ide.groups.length === 1 ? "" : "s"} with the keeper{previewGroups.some((entry) => entry.keepers.size > 1) ? "s" : ""} each would keep; pin one to mark it without applying the whole strategy.</span>
              <button type="button" onClick={() => setPreviewedId(null)} className="ml-auto shrink-0 rounded border px-2 py-0.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--text)]">
                Close the preview
              </button>
            </div>
            <div className="dupexam-scroll max-h-36 overflow-y-auto rounded border">
              {previewGroups.map(({ group, keepers, keeperPaths, wouldSelect }) => (
                <div key={group.GroupIdx} className="flex items-center gap-2 border-b px-2 py-0.5 text-[10px] last:border-b-0">
                  <span className="w-14 shrink-0 font-mono text-[10px] text-[var(--text-muted)]">#{group.GroupIdx}</span>
                  <span className="min-w-0 flex-1 truncate font-mono" title={keeperPaths.join("  ·  ")}>{keeperPaths.join("  ·  ") || "—"}</span>
                  <span className="shrink-0 text-[10px] text-[var(--text-muted)]">{wouldSelect} would go</span>
                  <button type="button" onClick={() => keepers.size > 0 && ide.PinGroupKeeper(group.GroupIdx, previewedId)} disabled={scanning} aria-label={`Tick the keeper for group ${group.GroupIdx}`} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : "Tick this group's keeper (the strategy is NOT applied — just this group's mark)"} className={`shrink-0 rounded p-0.5 disabled:cursor-not-allowed disabled:opacity-50 ${[...keepers].some((idx) => ide.keepers.has(idx)) ? "text-[var(--success)]" : "text-[var(--text-muted)] hover:text-[var(--success)]"}`}>
                    <Check className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      {STRATEGY_CATEGORIES.map((category) => {
        // The needle gate (a category with no matching strategies hides entirely).
        const matching = STRATEGIES.filter((strategy) => strategy.Category === category.Id && matchesNeedle(strategy, category.Label, needle));
        if (matching.length === 0) {
          return null;
        }
        return (
        <div key={category.Id} className="mb-4">
          <div className="mb-1.5 flex items-baseline gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">{category.Label} <span className="font-normal">({matching.length})</span></h3>
            <span className="text-[11px] text-[var(--text-muted)]">{category.Blurb}</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {matching.map((strategy) => (
              <div key={strategy.Id} className="rounded border bg-[var(--surface)] p-3 hover:border-[var(--primary)] hover:bg-[var(--surface-hover)]" title={strategy.Desc}>
                <div className="flex items-start gap-1.5">
                  <button type="button" onClick={() => { applyStrategy(strategy.Id); }} disabled={scanning} title={scanning ? "Locked while a scan runs — cancel or pause the scan first" : strategy.Desc} className="min-w-0 flex-1 text-left disabled:cursor-not-allowed disabled:opacity-50">
                    <div className="text-sm font-medium">{strategy.Label}</div>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">{strategy.Desc}</div>
                  </button>
                  {/* The "?" affordance (opens the mechanism modal — the worked example runs the real KeepersFor). */}
                  <button type="button" onClick={() => setHelpId(strategy.Id)} aria-label={`How ${strategy.Label} works`} title="How this strategy works — the mechanism and a worked example" className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-[var(--border)] text-[10px] font-bold text-[var(--text-muted)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)]">
                    ?
                  </button>
                </div>
                <div className="mt-1.5">
                  <button type="button" onClick={() => openPreview(strategy.Id)} className="rounded border px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]" title="Preview the keeper each group would keep — pin one without applying the whole strategy">
                    Preview keepers
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
        );
      })}
      {needle && STRATEGIES.every((strategy) => !matchesNeedle(strategy, STRATEGY_CATEGORIES.find((category) => category.Id === strategy.Category)?.Label ?? "", needle)) && (
        <p className="rounded border border-dashed p-3 text-sm text-[var(--text-muted)]">No strategy matches “{strategyNeedle}” — clear the filter to see all 21.</p>
      )}
      {/* The strategy help modal (a second-layer dialog — Escape/outside-click closes back to the strategies list). */}
      <Dialog open={helpId !== null} onOpenChange={(next) => !next && setHelpId(null)}>
        <DialogContent className="sm:max-w-2xl" aria-label={helpId ? `How ${STRATEGIES.find((strategy) => strategy.Id === helpId)?.Label} works` : undefined}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-5 items-center justify-center rounded-full border border-[var(--border)] text-[10px] font-bold text-[var(--text-muted)]" aria-hidden="true">?</span>
              How “{STRATEGIES.find((strategy) => strategy.Id === helpId)?.Label}” works
            </DialogTitle>
            <DialogDescription>The mechanism this strategy uses to pick its keeper, then the same rule applied to a four-file example group.</DialogDescription>
          </DialogHeader>
          {helpId && <StrategyHelpBody strategyId={helpId} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
/** ─── The Recovery modal body (the former Recovery view) ────────────── */
function RecoveryDialogBody() {
  // The state + actions.
  const ide = useIde();
  // The root map (the destination + original roots re-granted for restore — the browser path).
  const [rootMap, setRootMap] = React.useState(new Map<string, FileSystemDirectoryHandle>());
  // The remembered-folders state — the desktop native path map (name → absolute path) recovered from the manifest's own recorded locations.
  const [nativeRootPaths, setNativeRootPaths] = React.useState<Map<string, string> | null>(null);
  // The remembered destination's absolute path (the desktop restore's source tree).
  const [nativeDestinationPath, setNativeDestinationPath] = React.useState<string | null>(null);
  // The remembered-folder verdict per root (which of the manifest's recorded folders still exist on disk).
  const [rememberedState, setRememberedState] = React.useState<{ Ready: boolean; Missing: string[] } | null>(null);
  // The restore-in-flight flag (a double-click cannot race two restores).
  const [restoring, setRestoring] = React.useState(false);
  // The verify-only report (the --verify contract: counts + required roots without a single grant).
  const [verifyReport, setVerifyReport] = React.useState<{ Lines: string[]; OkCount: number; FailedCount: number; SkippedCount: number } | null>(null);
  // The manifest picker.
  const pickManifest = async (file: File) => {
    // The file read (a deleted/unreadable pick surfaces as a toast — the old unguarded rejection left the dialog exactly as it was with zero feedback; the loaded manifest's identity fields render through the store, the raw JSON never paints the dialog).
    let content = "";
    try {
      content = await file.text();
    } catch (error) {
      ide.Toast(`The recovery file could not be read: ${String((error as Error)?.message ?? error)}`, "danger", "Load failed");
      return;
    }
    const loaded = ide.LoadRecoveryText(content);
    // The verify-only report rides along: the loaded manifest's counts + required roots, without a single grant.
    const manifest = RecoveryEngine.LoadText(content);
    setVerifyReport(loaded && manifest ? RecoveryEngine.VerifyOnly(manifest) : null);
    // The remembered-folders recovery (the desktop build): the manifest's own recorded absolute paths replace every re-grant when they still exist.
    const bridge = GetDesktopBridge();
    if (manifest && bridge?.pathExists) {
      // The remembered root paths (the move recorded each granted root's disk location).
      const rootPaths = new Map<string, string>();
      for (const entry of manifest.RootOsPaths ?? []) {
        if (entry.OsPath) {
          rootPaths.set(entry.Name, entry.OsPath);
        }
      }
      // The remembered destination (the move recorded the receiving folder's disk location).
      const destinationPath = manifest.DestinationOsPath ?? null;
      setNativeRootPaths(rootPaths);
      setNativeDestinationPath(destinationPath);
      // The existence probe per remembered folder (a folder that moved on disk falls back to the re-pick path).
      const missing: string[] = [];
      for (const [name, osPath] of rootPaths) {
        // The guarded probe (a rejected IPC call read as a missing folder — never an unhandled rejection that strands the dialog half-initialized).
        const probe = await bridge.pathExists(osPath).catch(() => ({ Ok: false, Exists: false, IsDir: false }));
        if (probe.Ok !== true || probe.Exists !== true || probe.IsDir !== true) {
          missing.push(name);
        }
      }
      if (destinationPath) {
        const probe = await bridge.pathExists(destinationPath).catch(() => ({ Ok: false, Exists: false, IsDir: false }));
        if (probe.Ok !== true || probe.Exists !== true || probe.IsDir !== true) {
          missing.push(manifest.Destination?.Name ?? "destination");
        }
      }
      const usable = rootPaths.size > 0 || destinationPath !== null;
      setRememberedState({ Ready: usable && missing.length === 0, Missing: missing });
    } else {
      setNativeRootPaths(null);
      setNativeDestinationPath(null);
      setRememberedState(null);
    }
  };
  // The root grant (the Firefox guard: no FS API means no picker — the dialog says so instead of throwing).
  const grantRoot = async () => {
    // The provider gate.
    if (!HasFsApi()) {
      ide.Toast("Recovery needs the File System Access API (a Chromium browser) — this Firefox/Safari session cannot re-grant roots for a restore.", "warning", "Recovery unavailable");
      return;
    }
    // The original root picker.
    try {
      const handle = await (window as unknown as { showDirectoryPicker(options?: unknown): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: "readwrite" });
      setRootMap((prev) => new Map(prev).set(handle.name, handle));
    } catch {
      // The user cancelled the picker.
    }
  };
  // The remembered browser handles — the recovery dialog resolves the destination + root handles the move remembered in IndexedDB (keyed by the operation id), re-asking permission through the single gesture click instead of a fresh folder pick per root.
  const resolveRememberedFolders = async () => {
    // The loaded manifest.
    const manifest = ide.recoveryManifest;
    if (!manifest) {
      return;
    }
    // The remembered destination handle.
    try {
      const destination = await RecallHandle(`Recovery-Dest-${manifest.OperationId}`);
      if (destination) {
        setRootMap((prev) => new Map(prev).set(destination.name, destination));
      }
    } catch {
      // The recall failed — the manual grant path stays available.
    }
    // The remembered source-root handles (one per root the move recorded).
    for (const root of manifest.SourceRoots) {
      try {
        const handle = await RecallHandle(`Recovery-Root-${manifest.OperationId}-${root.Name}`);
        if (handle) {
          setRootMap((prev) => new Map(prev).set(root.Name, handle));
        }
      } catch {
        // The recall failed for this root — the manual grant path stays available.
      }
    }
    ide.Toast(`Resolved the remembered folders for ${manifest.OperationId} — the permission prompt (if any) confirms the access the move already had.`, "info", "Remembered folders");
  };
  // The desktop native restore — the remembered paths drive the native-fs bridge (no handle grants at all).
  const restoreNative = async () => {
    // The guard.
    if (!nativeRootPaths || !nativeDestinationPath) {
      return;
    }
    setRestoring(true);
    try {
      await ide.RestoreRecoveryNative(nativeRootPaths, nativeDestinationPath);
    } finally {
      setRestoring(false);
    }
  };
  // The loaded manifest.
  const manifest = ide.recoveryManifest;
  // The grant-name validation (/: the missing names show BEFORE the restore runs — ValidateRecoveryRoots lists the manifest's required root names that are not yet granted).
  const grantedNames = [...rootMap.keys()];
  const missingRoots = manifest ? ValidateRecoveryRoots(manifest, grantedNames) : [];
  // The organizer-structure flag (an ORG- prefixed manifest is an organization's undo record — the badge names the technique, and the "move" phrasing becomes "organization" throughout).
  const isOrganize = Boolean(manifest?.OperationId.startsWith("ORG-"));
  // The restored lock (a fully successful restore settles the manifest — the restore triggers disable so a second click cannot re-risk the files; the DURABLE RestoredAt stamp extends the lock across sessions and reloads, not just this dialog's lifetime).
  const restored = ide.recoveryRestored || manifest?.Restored === 1 || Boolean(manifest?.RestoredAt);
  return (
    <>
      {/* The load row — the friendly one-line summary replaces the raw JSON snippet (the manifest card below already carries every identity field; a leading "{ FormatVersion": 1 …" fragment read as a broken field, not a summary). */}
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-8 cursor-pointer items-center rounded border bg-[var(--surface)] px-3 text-sm hover:bg-[var(--surface-hover)]">
          Load recovery file…
          <input type="file" accept=".recovery,.json,application/json" className="hidden" onChange={(event) => {
            // The picked file handling.
            const file = event.target.files?.[0];
            if (file) {
              void pickManifest(file);
            }
            // The value reset (re-selecting the same .recovery file must re-fire onChange — the
            // old input kept its value and silently did nothing on the second pick).
            event.target.value = "";
          }} />
        </label>
        {manifest ? (
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--text-muted)]" role="status">
            {isOrganize ? "An organization's undo record" : "A move's undo record"} <span className="font-mono">{manifest.OperationId}</span> is loaded — {manifest.Entries.length.toLocaleString()} entries · {FormatBytes(manifest.Summary.TotalBytes)} · {manifest.Summary.Succeeded.toLocaleString()} moved · {restored ? <span className="font-medium text-[var(--warning)]">already used — fully restored{manifest.RestoredAt ? ` on ${new Date(manifest.RestoredAt).toLocaleDateString()}` : ""}, nothing left to recover</span> : <span>ready to restore</span>}. {restored ? "The restore buttons stay locked — this recovery already ran." : "Grant the folders below (or let the remembered ones resolve), then restore."}
          </p>
        ) : (
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--text-muted)]">Pick a <span className="font-mono">.recovery</span> manifest written by a move or an organization — its entries, sizes and restore options appear here.</p>
        )}
      </div>
      {manifest ? (
        <div className="mt-3 rounded border bg-[var(--surface)] p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold">{manifest.OperationId}</span>
            <span className="flex items-center gap-1.5">
              {/* The organization badge (an organizer manifest's structure — the destination card names the technique it recorded). */}
              {isOrganize && <span className="rounded border border-[var(--primary)]/50 bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--primary)]" title="This manifest came from the Smart Organizer — its destination card names the technique; restoring returns every file to its exact pre-organization path">Organization</span>}
              <span className="rounded bg-[var(--surface-hover)] px-2 py-0.5 text-[10px] uppercase">{manifest.Mode}</span>
            </span>
          </div>
          {/* The application identity line — the manifest's own FormatVersion / Application / ApplicationVersion stamps, surfaced at load exactly as they are recorded (a recovery file from another tool or a future format version is visible BEFORE any restore runs). */}
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
            <span title="The manifest's recorded application">{manifest.Application} <span className="font-mono">{manifest.ApplicationVersion}</span></span>
            <span aria-hidden="true">·</span>
            <span title="The manifest format's version">format v{manifest.FormatVersion}</span>
            <span aria-hidden="true">·</span>
            <span title="The manifest's creation timestamp">created {new Date(manifest.CreatedAt).toISOString().slice(0, 16).replace("T", " ")}</span>
            <span aria-hidden="true">·</span>
            <span title="The destination that received the move">destination “{manifest.Destination?.Name ?? "unknown"}” ({manifest.Destination?.StructureMode ?? "?"})</span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-[var(--text-muted)] sm:grid-cols-4">
            <span>{manifest.Entries.length.toLocaleString()} entries</span>
            <span>{FormatBytes(manifest.Summary.TotalBytes)}</span>
            <span>{manifest.Summary.Succeeded.toLocaleString()} moved</span>
            <span>{manifest.Summary.Failed} failed</span>
          </div>
          {/* The remembered-folders card (the desktop build) — the manifest's recorded absolute paths replace the re-grant flow when they still exist; a folder that moved on disk is named for the re-pick. */}
          {rememberedState && nativeRootPaths && nativeDestinationPath && (
            <div className={`mt-2 rounded border px-2 py-1.5 text-xs ${rememberedState.Ready ? "border-[var(--success)] bg-[color-mix(in_srgb,var(--success)_8%,transparent)]" : "border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)]"}`}>
              {rememberedState.Ready ? (
                <>The folders this move used are remembered in the manifest — <span className="font-mono">{[...nativeRootPaths.keys(), manifest.Destination?.Name ?? "destination"].join(", ")}</span> — and every one still exists on disk. Restore directly, no re-grant needed. The emptied destination folders are removed once the files are back.</>
              ) : (
                <>Remembered folders that no longer exist on disk: <span className="font-mono">{rememberedState.Missing.join(", ")}</span> — re-pick them below (the restore runs over the re-picked folders).</>
              )}
            </div>
 )}
          {/* The grant-name validation card: the required-but-missing root names, before the restore runs. */}
          {missingRoots.length > 0 && !nativeRootPaths && (
            <div className="mt-2 rounded border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] px-2 py-1.5 text-xs">
              Missing root grants: {missingRoots.map((name) => <code key={name} className="mr-1 font-mono">{name}</code>)} — grant the destination tree under those exact names to restore those entries.
            </div>
 )}
          {/* The entries preview in its OWN bounded scroll box — the sticky header pins flush to the top of this box (a sticky thead with no bounded ancestor scrollport floated loose against the dialog's own scroll edge, detached from the table it heads). The table carries border-separate + border-spacing-0 because the preflight's collapsed borders break a pinned thead's offset in Chromium — the cells take over the row borders the <tr> can no longer paint in the separated model. */}
          <div className="mt-3 rounded border">
            <div className="dupexam-scroll max-h-[30rem] overflow-y-auto">
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead className="sticky top-0 z-10 bg-[var(--surface-hover)] text-left text-[10px] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="border-b p-1.5">Original path</th>
                  <th className="border-b p-1.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {manifest.Entries.slice(0, 200).map((entry) => (
                  <tr key={entry.OriginalPath}>
                    <td className="break-all border-b p-1.5 font-mono" title={entry.OriginalPath}>{entry.OriginalPath}</td>
                    <td className={`border-b p-1.5 ${entry.Status === "OK" ? "text-[var(--success)]" : entry.Status === "Skipped" ? "text-[var(--warning)]" : "text-[var(--danger)]"}`}>{entry.Status}</td>
                  </tr>
 ))}
              </tbody>
            </table>
            </div>
            {/* The cap notice (a manifest over 200 entries truncates the preview, not the restore). */}
            {manifest.Entries.length > 200 && (
              <div className="px-1.5 py-1 text-[10px] text-[var(--text-muted)]">Showing the first 200 of {manifest.Entries.length.toLocaleString()} entries — the restore processes every entry.</div>
 )}
          </div>
          {/* The verify-only card (the --verify contract: counts + required roots + the checksum verdict, no grants needed). */}
          {verifyReport && (
            <div className="mt-2 rounded border bg-[var(--bg)] p-2 font-mono text-[10px] leading-5">
              {verifyReport.Lines.map((line) => (
                <div key={line} className="break-words">{line}</div>
 ))}
            </div>
 )}
          {/* The per-entry restore report (the last restore's outcome lines — every entry with its reason). */}
          {ide.restoreReport && ide.restoreReport.length > 0 && (
            <div className="mt-2 rounded border">
              <div className="border-b bg-[var(--surface-hover)] px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">The last restore — {ide.restoreReport.filter((entry) => entry.Ok).length} OK · {ide.restoreReport.filter((entry) => !entry.Ok).length} failed</div>
              <div className="dupexam-scroll max-h-56 p-2 font-mono text-[10px] leading-5">
                {ide.restoreReport.slice(0, 200).map((entry, i) => (
                  <div key={`${entry.Path}-${i}`} className={`break-words ${entry.Ok ? "" : "text-[var(--danger)]"}`}>{entry.Line}</div>
 ))}
                {ide.restoreReport.length > 200 && <div className="pt-1 text-[var(--text-muted)]">Showing the first 200 of {ide.restoreReport.length.toLocaleString()} report lines.</div>}
              </div>
            </div>
 )}
          {/* The restored notices — TWO moments, two tones, plain language (the old text said "This manifest's restore flag reads 1" — a technical internal nobody should have to know). AFTER a restore this session completes (a report is on screen): the green completion line. At LOAD of a file that was already fully restored in an earlier session: the calm amber notice explaining WHY the buttons stay locked — not a red alarm, nothing is wrong. */}
          {restored && (
            <div className={`mt-2 rounded border px-2 py-1.5 text-xs ${ide.restoreReport && ide.restoreReport.length > 0 ? "border-[var(--success)] bg-[color-mix(in_srgb,var(--success)_10%,transparent)] text-[var(--success)]" : "border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] text-[var(--warning)]"}`} role={ide.restoreReport && ide.restoreReport.length > 0 ? "status" : "note"}>
              {ide.restoreReport && ide.restoreReport.length > 0
                ? "This recovery is complete — every file is back in place. There is nothing left to recover from this file; load a different recovery file if you need to restore again (the restore buttons stay locked for this one)."
                : manifest.RestoredAt
                  ? `This recovery file was already used — its files were put back on ${new Date(manifest.RestoredAt).toLocaleString()}. There is nothing left to recover here, so the restore buttons stay locked. Load a different recovery file to restore again.`
                  : "This recovery file was already used — its files were put back earlier. There is nothing left to recover here, so the restore buttons stay locked. Load a different recovery file to restore again."}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {/* The desktop native restore FIRST — the remembered paths drive the native-fs bridge (no grants, no re-picks). The button DISABLES while the dialog's own existence probe found the remembered folders missing (a doomed restore was once the offered primary action). */}
            {nativeRootPaths && nativeDestinationPath && (
              <Button size="sm" onClick={() => void restoreNative()} disabled={restoring || restored || rememberedState?.Ready === false} title={restored ? "This manifest was already restored — load a different recovery file to restore again." : rememberedState?.Ready === false ? "The remembered folders no longer exist on disk — re-pick the folders below and use the restore-all path" : "Restores every entry from the remembered destination folder back into the remembered original roots — the emptied destination folders are removed once the files are back"}>
                {restoring ? "Restoring…" : `Restore with the remembered folders (${nativeRootPaths.size + 1})`}
              </Button>
            )}
            {/* The remembered browser handles — the move's own handle memory (one permission ask per folder instead of a fresh pick). Locked with the restore flag (a finished manifest never needs a folder again). */}
            {!nativeRootPaths && (
              <Button variant="outline" size="sm" onClick={() => void resolveRememberedFolders()} disabled={restored} title={restored ? "This manifest was already restored — load a different recovery file to restore again." : "Resolves the destination + root handles this move remembered in this browser (IndexedDB) — one permission prompt each instead of re-picking the folders"}>
                Use the remembered folders…
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => void grantRoot()} disabled={restored} title={restored ? "This manifest was already restored — load a different recovery file to restore again." : "Grant a folder to restore into (the destination tree that received the move, and/or an original root)"}>
              + Grant a folder ({rootMap.size})
            </Button>
            <Button size="sm" disabled={rootMap.size === 0 || restoring || restored} onClick={() => { setRestoring(true); void ide.RestoreRecovery(rootMap).finally(() => setRestoring(false)); }} title={restored ? "This manifest was already restored — load a different recovery file to restore again." : missingRoots.length ? `Restore runs now, but entries under ${missingRoots.join(", ")} fail until those roots are granted under those names.` : "Grant the destination folder (the moved files) and the original root, then restore."}>
              {restoring ? "Restoring…" : restored ? "Already restored" : `Restore entries${missingRoots.length ? " (partial)" : ""}`}
            </Button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-muted)]">{nativeRootPaths && nativeDestinationPath ? "The desktop build restores over the remembered folder paths (the manifest recorded them at move time) and removes the emptied destination folders once every file is back — nothing to re-grant while those folders exist." : "Grant the destination folder that received the move first — the restore reads the moved files from there and writes them back into the original root. A single grant that holds both trees (the destination nested inside the original root) is enough. After a successful restore the emptied destination folders are removed."}</p>
        </div>
        ) : (
          <p className="rounded border border-dashed p-2.5 text-sm text-[var(--text-muted)]">Load an <code className="font-mono text-xs">OP-….recovery</code> manifest written by a move — or an <code className="font-mono text-xs">ORG-….recovery</code> manifest written by the Smart Organizer (Organize ▸ Undo last organization loads the newest one for you) — re-grant the original roots (or let the remembered folders resolve), and restore every entry to its exact original path.</p>
        )}
    </>
  );
}

/** ─── The Operations body (the modal AND the output panel share it; the timeline view — a vertical operation rail with the manifest link chip) ── */
export function OperationsDialogBody({ historyLimit = 500 }: { historyLimit?: number }) {
  // The state + actions.
  const ide = useIde();
  // The capped history (the panel never renders an unbounded table).
  const history = ide.operations.slice(0, historyLimit);
  return (
    <div className="overflow-auto rounded border" style={{ maxHeight: "min(38dvh, 420px)" }}>
      {/* The history table in its OWN bounded scroll box — the sticky header pins flush to the top of this box (the same contract the Recovery entries preview carries: a sticky thead without a bounded ancestor scrollport never pins where the table lives, and the preflight's collapsed borders skew a pinned thead's offset in Chromium — border-separate + border-spacing-0 restore it, with the cells carrying the row borders the <tr> cannot paint in the separated model). */}
      <div className="flex flex-wrap items-center gap-2 border-b bg-[var(--surface-hover)] px-2 py-1.5">
        <span className="text-[11px] font-medium">{ide.operations.length.toLocaleString()} operation{ide.operations.length === 1 ? "" : "s"} recorded in this browser (IndexedDB)</span>
        <button type="button" onClick={() => ide.ExportOperationsCsv()} className="ml-auto rounded border bg-[var(--surface)] px-2 py-0.5 text-[10px] hover:border-[var(--primary)] hover:text-[var(--primary)]" title="Export the full operation history as CSV (the audit trail leaves the browser on demand)">
          Export CSV
        </button>
      </div>
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10 bg-[var(--surface-hover)] text-left text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
          <tr>
            <th className="border-b p-2">Operation</th>
            <th className="border-b p-2">Kind</th>
            <th className="border-b p-2 text-right">Files</th>
            <th className="border-b p-2 text-right">Bytes</th>
            <th className="border-b p-2 text-right">Succeeded</th>
            <th className="border-b p-2 text-right">Failed</th>
            <th className="border-b p-2">Destination</th>
            <th className="border-b p-2 text-right">Created</th>
            <th className="border-b p-2">Manifest</th>
          </tr>
        </thead>
        <tbody>
          {history.map((operation) => (
            <tr key={operation.OpId}>
              <td className="border-b p-2 font-mono text-xs">{operation.OpId}</td>
              <td className="border-b p-2">
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${operation.Kind === "Delete" ? "bg-[color-mix(in_srgb,var(--danger)_15%,transparent)] text-[var(--danger)]" : operation.Kind === "Restore" ? "bg-[color-mix(in_srgb,var(--success)_15%,transparent)] text-[var(--success)]" : "bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[var(--primary)]"}`}>{operation.Kind}</span>
              </td>
              <td className="border-b tabular p-2 text-right">{operation.TotalFiles.toLocaleString()}</td>
              <td className="border-b tabular p-2 text-right">{FormatBytes(operation.TotalBytes)}</td>
              <td className="border-b tabular p-2 text-right text-[var(--success)]">{operation.Succeeded.toLocaleString()}</td>
              <td className="border-b tabular p-2 text-right text-[var(--danger)]">{operation.Failed.toLocaleString()}</td>
              <td className="border-b p-2 text-xs text-[var(--text-muted)]">{operation.Destination || "—"}</td>
              <td className="border-b p-2 text-right text-xs text-[var(--text-muted)]">{FormatDate(operation.CreatedAt)}</td>
              {/* The manifest link chip (the recovery entry-point per operation — reads the .recovery text directly when the destination folder is granted as a root; otherwise it opens the recovery dialog with the exact path to look for). */}
              <td className="border-b p-2">
                {operation.Kind === "MoveToFolder" ? (
                  <button type="button" title={`Load ${operation.OpId}.recovery into the recovery dialog — works directly when the destination folder “${operation.Destination}” is granted as a root`} onClick={async () => {
                    // The direct load attempt: a granted root whose name matches the recorded destination may hold the manifest at its top level.
                    const destinationRoot = ide.roots.find((root) => root.Name === operation.Destination);
                    if (destinationRoot?.Granted) {
                      try {
                        const text = await destinationRoot.Granted.GetFile(`${operation.OpId}.recovery`);
                        if (text) {
                          const read = await text.text();
                          if (ide.LoadRecoveryText(read)) {
                            return;
                          }
                        }
                      } catch {
                        // The manifest is not there — the guided path below takes over.
                      }
                    }
                    ide.Toast(`Open the Recovery dialog and load “${operation.OpId}.recovery” from “${operation.Destination}” — grant that folder as a root first and this chip loads it directly.`, "info", "Recovery");
                    ide.OpenAux("recovery");
                  }} className="rounded border px-1.5 py-0.5 text-[10px] text-[var(--primary)] hover:bg-[var(--surface-hover)]">
 .recovery
                  </button>
 ) : (
                  <span className="text-[10px] text-[var(--text-muted)]">—</span>
 )}
              </td>
            </tr>
 ))}
          {history.length === 0 && (
            <tr>
              <td colSpan={9} className="p-4 text-center text-sm text-[var(--text-muted)]">
                No operations recorded yet — run a disposition to populate the audit.
              </td>
            </tr>
 )}
          {ide.operations.length > historyLimit && (
            <tr>
              <td colSpan={9} className="p-2 text-center text-[10px] text-[var(--text-muted)]">
                Showing the latest {historyLimit.toLocaleString()} of {ide.operations.length.toLocaleString()} operations.
              </td>
            </tr>
 )}
        </tbody>
      </table>
    </div>
 );
}

/** ─── The wasted-by-folder tree map body ────────────────────────── */

/** One treemap node (a folder with its wasted share). */
interface TreemapNode {
  /** The folder label. */
  Label: string;
  /** The wasted bytes (the ORIGINAL value — tooltips and color mixes read it; the layout reads the normalized area). */
  Value: number;
  /** The computed rectangle (fractions of the container). */
  Rect: { X: number; Y: number; W: number; H: number };
}

/** The squarified treemap layout: the classic worst-aspect-ratio row packing over a fixed canvas (pure geometry — no dependency). The VALUES are normalized to the canvas area first (width × height) — the caller used to feed raw byte sums into a 100×100 canvas, so only a total of exactly 10,000 bytes ever laid out correctly. */
function Squarify(items: { Label: string; Value: number }[], width: number, height: number): TreemapNode[] {
  // The area normalization (every value becomes a share of width × height) with the ORIGINAL bytes carried alongside.
  const rawTotal = items.reduce((acc, item) => acc + Math.max(0, item.Value), 0);
  const scale = rawTotal > 0 ? (width * height) / rawTotal : 0;
  // The sorted input (largest first; Area drives the geometry, Value keeps the bytes).
  const sorted = [...items].sort((a, b) => b.Value - a.Value).map((item) => ({ Label: item.Label, Value: item.Value, Area: Math.max(0, item.Value) * scale }));
  const nodes: TreemapNode[] = [];
  let x = 0;
  let y = 0;
  let w = width;
  let h = height;
  let i = 0;
  while (i < sorted.length) {
    // The shorter canvas side drives the row.
    const horizontal = w >= h;
    const side = horizontal ? h : w;
    // The row accumulator.
    const row: { Label: string; Value: number; Area: number }[] = [];
    let rowSum = 0;
    let worst = Number.POSITIVE_INFINITY;
    while (i < sorted.length) {
      const candidateSum = rowSum + sorted[i].Area;
      if (candidateSum <= 0) {
        i += 1;
        continue;
      }
      const rowThickness = candidateSum / side;
      // The worst aspect ratio of the row with the candidate appended.
      let candidateWorst = 0;
      for (const item of [...row, sorted[i]]) {
        const itemThickness = item.Area / rowThickness;
        const ratio = Math.max(rowThickness / Math.max(itemThickness, 0.0001), itemThickness / Math.max(rowThickness, 0.0001));
        candidateWorst = Math.max(candidateWorst, ratio);
      }
      if (row.length > 0 && candidateWorst > worst) {
        break;
      }
      worst = candidateWorst;
      rowSum = candidateSum;
      row.push(sorted[i]);
      i += 1;
    }
    // The row placement.
    const thickness = rowSum / side;
    let cursor = 0;
    for (const item of row) {
      const itemSpan = item.Area / Math.max(rowSum, 0.0001) * side;
      if (horizontal) {
        nodes.push({ Label: item.Label, Value: item.Value, Rect: { X: x, Y: y + cursor, W: thickness, H: itemSpan } });
      } else {
        nodes.push({ Label: item.Label, Value: item.Value, Rect: { X: x + cursor, Y: y, W: itemSpan, H: thickness } });
      }
      cursor += itemSpan;
    }
    // The canvas shrink.
    if (horizontal) {
      x += thickness;
      w -= thickness;
    } else {
      y += thickness;
      h -= thickness;
    }
    if (w <= 0.5 || h <= 0.5) {
      break;
    }
  }
  return nodes;
}

/** The treemap node cap (a scan covering tens of thousands of folders must not mount that many absolutely-positioned DOM nodes — the top 79 + ONE aggregate "everything else" node carry the whole picture). */
const TREEMAP_NODE_CAP = 80;

/** The treemap body (shared by the Tools dialog AND the inline Treemap results view; the inline view passes its FILTERED groups so the treemap matches the surface it sits in). */
export function TreemapDialogBody({ groups }: { groups?: import("@/lib/dupexam/types").DuplicateGroup[] }) {
  // The state + actions.
  const ide = useIde();
  // The wasted-by-folder aggregation (a group's wasted bytes attribute to the folder of its first member — the scan-order original).
  const folders = React.useMemo(() => {
    const map = new Map<string, number>();
    (groups ?? ide.groups).forEach((group) => {
      const file = ide.files[group.Members[0]];
      if (!file) {
        return;
      }
      const folder = file.Path.slice(0, file.Path.lastIndexOf("/"));
      map.set(folder, (map.get(folder) ?? 0) + group.Wasted);
    });
    return [...map.entries()].map(([Label, Value]) => ({ Label, Value })).sort((a, b) => b.Value - a.Value);
  }, [ide.files, ide.groups, groups]);
  // The total (the share denominators — over EVERY folder, capped nodes included).
  const total = folders.reduce((acc, folder) => acc + folder.Value, 0);
  // The capped folder set (the top cap-1 folders + the aggregate "everything else" node — the
  // canvas mounts at most TREEMAP_NODE_CAP nodes at any scan size, and the small-folder tail stays accounted).
  const capped = React.useMemo(() => {
    if (folders.length <= TREEMAP_NODE_CAP) {
      return folders;
    }
    const head = folders.slice(0, TREEMAP_NODE_CAP - 1);
    const tailValue = folders.slice(TREEMAP_NODE_CAP - 1).reduce((acc, folder) => acc + folder.Value, 0);
    return [...head, { Label: `(${folders.length - TREEMAP_NODE_CAP + 1} smaller folders)`, Value: tailValue }];
  }, [folders]);
  // The layout (a 100x100 unit canvas scaled by CSS).
  const nodes = React.useMemo(() => (total > 0 ? Squarify(capped, 100, 100) : []), [capped, total]);
  // The per-node hue (a stable hash of the label → the 160-200 teal band).
  const hueOf = (label: string) => 155 + (Math.abs([...label].reduce((acc, ch) => acc + ch.charCodeAt(0), 0)) % 45);
  if ((groups ?? ide.groups).length === 0) {
    return <p className="rounded border border-dashed p-4 text-center text-sm text-[var(--text-muted)]">No results yet — run a scan, then the folder breakdown lands here.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {/* The total line. */}
      <p className="text-xs text-[var(--text-muted)]">{folders.length.toLocaleString()} folders hold the {FormatBytes(total)} reclaimable — hover a box for the exact share.</p>
      {/* The tree map canvas. */}
      <div className="relative h-[46dvh] w-full overflow-hidden rounded border bg-[var(--bg)]">
        {nodes.map((node) => (
          <button type="button" key={node.Label} className="group absolute overflow-hidden border border-[var(--border)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--primary)]" style={{ left: `${node.Rect.X}%`, top: `${node.Rect.Y}%`, width: `${node.Rect.W}%`, height: `${node.Rect.H}%`, background: `color-mix(in srgb, hsl(${hueOf(node.Label)} 45% 45%) ${Math.max(18, Math.min(72, Math.round((node.Value / Math.max(total, 1)) * 220)))}%, var(--surface))` }} title={`${node.Label} — ${FormatBytes(node.Value)} (${Math.round((node.Value / Math.max(total, 1)) * 100)}%) — click to filter the results to this folder`} aria-label={`Filter the results to ${node.Label} — ${FormatBytes(node.Value)} wasted, ${Math.round((node.Value / Math.max(total, 1)) * 100)} percent of the reclaimable bytes`} onClick={() => { ide.UpdateFilter({ ...ide.filter, Query: node.Label.endsWith(")") && !node.Label.includes("/") ? ide.filter.Query : `${node.Label}/` }); ide.SetTab("results"); ide.Toast(`The results now filter to ${node.Label} — clear the query box to see every folder again.`, "info", "Folder filter"); }}>
            <span className="pointer-events-none absolute inset-x-1 bottom-1 block truncate text-[10px] font-medium leading-tight" style={{ textShadow: "0 1px 2px rgba(0,0,0,0.25)" }}>{node.Label.split("/").pop()}</span>
          </button>
 ))}
      </div>
      {/* The top-10 table. */}
      <div className="overflow-x-auto rounded border">
        <table className="w-full text-xs">
          <thead className="bg-[var(--surface-hover)] text-left text-[10px] uppercase text-[var(--text-muted)]">
            <tr>
              <th className="p-1.5">Folder</th>
              <th className="p-1.5 text-right">Wasted</th>
              <th className="p-1.5 text-right">Share</th>
            </tr>
          </thead>
          <tbody>
            {folders.slice(0, 10).map((folder) => (
              <tr key={folder.Label} className="border-t">
                <td className="p-1.5 font-mono" title={folder.Label}>{folder.Label}</td>
                <td className="tabular p-1.5 text-right">{FormatBytes(folder.Value)}</td>
                <td className="tabular p-1.5 text-right text-[var(--text-muted)]">{Math.round((folder.Value / Math.max(total, 1)) * 100)}%</td>
              </tr>
 ))}
          </tbody>
        </table>
      </div>
    </div>
 );
}

/** The test-corpus rehearsal dialog (Help ▸ Rehearse safely with the test corpus…) — the MakeTestCorpus walkthrough: the command, the copy button, the folder-to-grant, the criteria to set and the verification steps. The command renders as a copyable code block; every step links the app surfaces it names. */
function TestCorpusDialogBody() {
  // The state + actions (the copy rides the clipboard helper).
  const ide = useIde();
  // The command text (one source — the script invocation the docs and the README name).
  const command = "python3 scripts/MakeTestCorpus.py";
  // The copy feedback (a transient tick label).
  const [copied, setCopied] = React.useState(false);
  // The copy handler (the clipboard write + the feedback reset after a beat).
  const copyCommand = () => {
    void ide.CopyToClipboard(command, "other").then((wrote) => {
      if (wrote) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    });
  };
  return (
    <div className="space-y-3">
      {/* Step 1 — build the corpus. */}
      <div>
        <div className="text-xs font-semibold">1 · Build the corpus</div>
        <div className="mt-1 flex items-center gap-2 rounded border bg-[var(--surface-hover)] p-2">
          <code className="min-w-0 flex-1 break-all font-mono text-[11px]">{command}</code>
          <Button variant="outline" size="sm" className="h-7 shrink-0 text-[10px]" onClick={copyCommand} title="Copy the command to the clipboard">
            {copied ? <Check className="size-3" aria-hidden="true" /> : null} {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">Run it from the repository root. The script writes into <code className="rounded bg-[var(--surface-hover)] px-1 py-0.5 font-mono text-[10px]">build-out/DupeXam-TestCorpus/SampleLibrary</code> (set <code className="rounded bg-[var(--surface-hover)] px-1 py-0.5 font-mono text-[10px]">DUPEXAM_CORPUS_OUT</code> to relocate it) — a deterministic tree: the same seed rebuilds the same bytes every run.</p>
      </div>
      {/* Step 2 — grant it. */}
      <div>
        <div className="text-xs font-semibold">2 · Grant the SampleLibrary folder</div>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">In the Scan tab's Sources sidebar, click <strong>+ Add</strong> (or drop the folder over the workspace) and pick <code className="rounded bg-[var(--surface-hover)] px-1 py-0.5 font-mono text-[10px]">SampleLibrary</code>. The corpus deliberately contains hidden files and zero-byte files, so the criteria below matter.</p>
      </div>
      {/* Step 3 — the criteria. */}
      <div>
        <div className="text-xs font-semibold">3 · Set the criteria to see every planted duplicate</div>
        <ul className="mt-1 list-disc pl-5 text-[11px] leading-relaxed text-[var(--text-muted)]">
          <li><strong>Min size</strong> — <code className="rounded bg-[var(--surface-hover)] px-1 py-0.5 font-mono text-[10px]">0 B</code> (the smallest planted originals are a few hundred bytes; the default 1 MB floor hides them).</li>
          <li><strong>Extensions</strong> — leave empty (the corpus mixes images, PDFs, text, CSV, JSON, Markdown, HTML, JS and binaries).</li>
          <li><strong>Exclude</strong> — keep the defaults; the corpus has no node_modules to worry about.</li>
        </ul>
      </div>
      {/* Step 4 — scan and verify. */}
      <div>
        <div className="text-xs font-semibold">4 · Scan and verify against the ground truth</div>
        <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">Press <strong>Scan</strong> (<code className="rounded bg-[var(--surface-hover)] px-1 py-0.5 font-mono text-[10px]">Ctrl+Enter</code>). The Results tab should report the 200 planted byte-identical copies (130 duplicate groups); the manifest — <code className="rounded bg-[var(--surface-hover)] px-1 py-0.5 font-mono text-[10px]">ground-truth.csv</code> / <code className="rounded bg-[var(--surface-hover)] px-1 py-0.5 font-mono text-[10px]">ground-truth.json</code> beside the folder — lists every planted group so a mismatch is a defect, not a mystery. Rehearse the strategies, the dry-run dispositions and a move-and-restore cycle here before touching a real drive.</p>
      </div>
    </div>
  );
}

/** The modal-backed auxiliary dialog ids (shortcuts/about/support/corpus render their own components or simple bodies). */
type AuxBodyId = Exclude<AuxDialog, null | "shortcuts" | "about" | "support">;

/** The per-dialog copy — Record over the union, so adding an id without a meta entry fails the build. */
const AUX_META: Record<AuxBodyId, { title: string; description: string; render(): React.ReactNode }> = {
  strategies: {
    title: UseString("dialog.strategies"),
    description: "Each strategy marks its keeper set per duplicate group — one keeper for most, one per folder or root for the folder-aware ones — and selects the rest. The default strategy lives in Settings → Behavior.",
    render: () => <StrategiesDialogBody />,
  },
  recovery: {
    title: UseString("dialog.recovery"),
    description: "Restore a move from its recovery manifest: load the .recovery file, grant the DESTINATION folder (where the moved files live) and the ORIGINAL root (where they return), then restore every entry to its exact original path.",
    render: () => <RecoveryDialogBody />,
  },
  operations: {
    title: UseString("dialog.operations"),
    description: "Every move, trash, delete and restore is audited in IndexedDB with its id, counts and destination.",
    render: () => <OperationsDialogBody />,
  },
  log: {
    title: UseString("dialog.log"),
    description: "The live logger tail — search it, copy it, download it as TXT, CSV or JSON; long paths wrap instead of scrolling sideways.",
    render: () => <LogModalBody />,
  },
  treemap: {
    title: UseString("dialog.treemap"),
    description: "The folder-level wasted-space breakdown: every duplicate group's reclaimable bytes attributed to the folder holding the group's first member — the tree map sizes each box by its share.",
    render: () => <TreemapDialogBody />,
  },
  corpus: {
    title: UseString("dialog.corpus"),
    description: "A deterministic 1,000-file tree with 200 planted duplicates and a ground-truth manifest — build it, grant it, scan it, and check the results against the planted truth without touching a real file.",
    render: () => <TestCorpusDialogBody />,
  },
  rulebuilder: {
    title: "The rule builder",
    description: "Compose ordered rules — extensions, name substrings, regular expressions, size bands, true formats — each routing its matches into a folder; the organizer's Rule Builder technique runs the saved sets.",
    render: () => <RuleBuilderDialogBody />,
  },
};

/** The auxiliary dialog host: renders the active aux modal. */
export function AuxDialogs() {
  // The state + actions.
  const ide = useIde();
  // The open gate (shortcuts/about/support have their own components; the corpus is a plain aux body).
  const active = ide.aux;
  if (active === null || active === "shortcuts" || active === "about" || active === "support") {
    return null;
  }
  const current = AUX_META[active];
  // The per-dialog width (strategies needs the two-column card grid; the treemap needs the wide canvas; the LOG and the OPERATION HISTORY run wider than the rest — both render timestamped rows whose detail text otherwise wraps hard, and the log's three-column table (time, level, message) reads best at 3xl).
  const width = active === "strategies" ? "sm:max-w-4xl" : active === "recovery" || active === "treemap" || active === "log" || active === "operations" ? "sm:max-w-3xl" : "sm:max-w-2xl";
  // The log dialog owns its scroll story: the toolbar pins under the header and ONLY the log lines scroll (the generic body wrapper would add a SECOND scrollbar around the log's own — the one scroll the user sees and controls).
  const logLayout = active === "log";
  return (
    <Dialog open onOpenChange={(next) => !next && ide.CloseAux()}>
      <DialogContent className={`overflow-hidden p-0 ${width} ${logLayout ? "flex h-[80dvh] max-h-[86dvh] flex-col" : "max-h-[86dvh]"}`} aria-label={current.title}>
        <DialogHeader className="border-b px-5 pb-2.5 pt-3.5 pr-12">
          <DialogTitle>{current.title}</DialogTitle>
          <DialogDescription>{current.description}</DialogDescription>
        </DialogHeader>
        {/* The body area — the generic scroll box for every aux dialog EXCEPT the log (strategies runs taller — the card grid plus the pinned preview strip). The recovery body tightens its top edge: the header's own padding already separates the two, and a full py-4 above the Load button read as a dead band (the "extra margin above Load" report). */}
        {logLayout ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {current.render()}
          </div>
        ) : (
          <div className={`dupexam-scroll min-h-0 px-5 pb-4 pt-2 ${active === "strategies" ? "max-h-[66dvh]" : "max-h-[58dvh]"}`}>
            {current.render()}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The disposition wizard dialog (move / trash / delete). */
export function WizardDialog() {
  // The state + actions.
  const ide = useIde();
  // The running-scan lock (the wizard's execute buttons check it BEFORE arming the progress strip — the resolved known issue: a click during a running scan used to setProgress first, the executor's refusal then left the armed strip glowing on a locked dialog until it closed; the strip now arms ONLY for a real execution phase).
  const wizardScanLocked = IsScanning(ide.scan);
  // The structure mode (move only).
  const [structureMode, setStructureMode] = React.useState<"preserve" | "flatten">("preserve");
  // The conflict policy (move only) — all three executor policies, one labeled control.
  const [conflictPolicy, setConflictPolicy] = React.useState<"suffix" | "skip" | "overwrite">("suffix");
  // The typed DELETE confirmation (delete only).
  const [confirmText, setConfirmText] = React.useState("");
  // The shred toggle (the secure-erase disposition: crypto-random overwrite passes before the unlink — the desktop build's bridge; an honest refusal in the plain browser).
  const [secureErase, setSecureErase] = React.useState(false);
  // The chosen trash root (trash only) — picked BEFORE confirming, shown as the preview path.
  const [trashRoot, setTrashRoot] = React.useState<FileSystemDirectoryHandle | null>(null);
  // The dry-run mode (the safety default can ride the settings; the wizard toggle wins per open).
  const [dryRun, setDryRun] = React.useState(false);
  // The list-the-files-first expansion (the typed DELETE gate shows every path before the confirmation).
  const [listFiles, setListFiles] = React.useState(false);
  // The live disposition progress (done / total / the last destination path).
  const [progress, setProgress] = React.useState<{ Done: number; Total: number; Last: string } | null>(null);
  // The cancel probe (the executor stops at the next file once it flips).
  const cancelRef = React.useRef(false);
  // The native destination (desktop only) — the wizard's OS picker resolved an absolute path (the FS-API picker is bypassed entirely in the desktop build).
  const [nativeDestination, setNativeDestination] = React.useState<{ NativePath: string; NativeName: string } | null>(null);
  // The draft reset on wizard OPEN only (a close never rewrites the drafts mid-confirmation).
  React.useEffect(() => {
    if (ide.wizard) {
      setStructureMode("preserve");
      setConflictPolicy("suffix");
      setConfirmText("");
      setTrashRoot(null);
      setNativeDestination(null);
      setDryRun(ide.settings.scan.dryRunDefault);
      setListFiles(false);
      setProgress(null);
      cancelRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the drafts reset once per open; the settings default reads through the live ide at open time only.
  }, [ide.wizard]);
  // The selected records (MEMOIZED — the old inline filter re-ran over the whole files array on EVERY progress tick, O(files × selected) per processed file).
  const records = React.useMemo(() => ide.files.filter((_, idx) => ide.selected.has(idx)), [ide.files, ide.selected]);
  // The selected byte total.
  const totalBytes = records.reduce((acc, record) => acc + record.Size, 0);
  // The destination picker (move only) — the Firefox guard (no FS API means NO picker crash; the
  // export degradation runs its own dedicated copy-export path — never a null handle cast).
  const pickDestination = async () => {
    // The desktop native picker first — the OS dialog resolves an absolute destination path the native-fs bridge moves over (no FS-API handle needed at all).
    const bridge = GetDesktopBridge();
    if (bridge?.pickDirectory) {
      const picked = await bridge.pickDirectory();
      if (picked.Ok && picked.Path && picked.Name) {
        setNativeDestination({ NativePath: picked.Path, NativeName: picked.Name });
        return;
      }
      // A user cancel keeps the wizard open (a cancel is not a failure).
      return;
    }
    // The provider gate (Chromium-only step on a picker-less browser).
    if (!HasFsApi()) {
      // The dry-run gate (a dry run touches NOTHING — not even a downloads export; the report replaces the disposition exactly like the Chromium path).
      if (dryRun) {
        ide.Toast(`The dry run would export ${records.length.toLocaleString()} file copies + the recovery manifest to your downloads on this browser — nothing was exported. Uncheck Dry run to run the real export.`, "info", "Dry run complete");
        return;
      }
      // The degradation: the same copy-export the ide-state ExecuteMove runs for a null provider.
      const outcome = await Executor.ExecuteCopyExport({ Records: records, Roots: ide.roots, Kind: "MoveToFolder", Label: "move export", Deflate: ide.settings.scan.zipDeflate, SidecarSha256: true });
      ide.Toast(`No File System Access API in this browser — exported ${outcome.Succeeded.toLocaleString()} file copies + the ${outcome.OpId}.recovery manifest to your downloads. The source folder was NOT modified.`, outcome.Failed ? "warning" : "info", "Move exported (not executed)", outcome.RetrySidecar ? { Label: "Retry sidecar download", Run: () => { outcome.RetrySidecar?.(); ide.Toast("The checksum sidecar download was re-requested — the SHA-256 is also in the operation record.", "info", "Sidecar retried"); } } : undefined);
      await ide.RefreshOperations();
      ide.CloseWizard();
      return;
    }
    // The in-flight gate (the picker await leaves the window for a second click — the dialog's buttons only disable once progress arms, which happens AFTER the picker resolves; a second click raced a second picker + a second move over the same records).
    if (progress !== null) {
      return;
    }
    // The destination grant.
    try {
      const handle = await (window as unknown as { showDirectoryPicker(options?: unknown): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: "readwrite" });
      // The dry-run never arms the progress strip (the report toast is the outcome; a frozen 0/N bar behind it read as a stuck run).
      if (!dryRun) {
        setProgress({ Done: 0, Total: records.length, Last: "" });
      }
      try {
        await ide.ExecuteMove(handle, structureMode, conflictPolicy, { DryRun: dryRun, OnProgress: (done, total, last) => setProgress({ Done: done, Total: total, Last: last }), ShouldCancel: () => cancelRef.current });
      } catch (error) {
        setProgress(null);
        ide.Toast(`The move failed: ${String((error as Error)?.message ?? error)}`, "danger", "Move failed");
      }
    } catch {
      // The user cancelled the picker — the wizard STAYS open (a cancel is not a failure; only a settled outcome closes it).
    }
  };
  // The trash root picker (trash only — an explicit reviewed step) with the same provider gate.
  const pickTrashRoot = async () => {
    // The provider gate.
    if (!HasFsApi()) {
      return;
    }
    // The trash root grant.
    try {
      const handle = await (window as unknown as { showDirectoryPicker(options?: unknown): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: "readwrite" });
      setTrashRoot(handle);
    } catch {
      // The user cancelled the picker.
    }
  };
  // The operation id preview for the trash path (stable per open — derived from the wizard open
  // flag, never recomputed on an unrelated render).
  const [wizardOpenCount, setWizardOpenCount] = React.useState(0);
  React.useEffect(() => {
    if (ide.wizard) {
      setWizardOpenCount((prev) => prev + 1);
    }
  }, [ide.wizard]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the open-count dep re-derives the preview once per open (the date stamp is otherwise render-stable).
  const trashPreview = React.useMemo(() => `OP-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-…`, [wizardOpenCount]);
  // The in-flight close probe: a Cancel/Escape/outside click while the operation runs must NOT
  // orphan it — the run continues in the background with the footer's Cancel — the one stop path —
  // unreachable. The close request instead asks the user through the themed confirm
  // modal: "cancel the rest" (arm the probe — the executor settles and closes the wizard itself)
  // or "keep it running" (the dialog stays exactly as it was). A click outside the modal is
  // PREVENTED while an operation runs (the accidental dismissal that cancelled the rest of a
  // long move with no confirmation), and the destructive arm names the exact count still queued.
  const requestClose = () => {
    if (progress !== null) {
      void import("@/components/dupexam/dialog-host").then(({ GetModalApi }) => GetModalApi().Confirm("Cancel the rest of the operation?", `The operation is still running — ${progress.Done.toLocaleString()} of ${progress.Total.toLocaleString()} files are done. Cancelling the rest stops at the next file (the already-moved files stay moved; the recovery manifest records every skipped file). Keep it running to let it finish.`, { destructive: true, confirmLabel: "Cancel the rest", cancelLabel: "Keep it running" })).then((confirmed) => {
        if (confirmed) {
          cancelRef.current = true;
          ide.Toast("Cancelling the rest of the operation — the wizard stays open until it settles.", "info", "Cancel armed");
        }
      });
      return;
    }
    ide.CloseWizard();
  };
  return (
    <Dialog open={ide.wizard !== null} onOpenChange={(open) => !open && requestClose()}>
      <DialogContent className="sm:max-w-3xl" onInteractOutside={(event) => { if (progress !== null) { event.preventDefault(); } }} onEscapeKeyDown={(event) => { if (progress !== null) { event.preventDefault(); } }} onPointerDownOutside={(event) => { if (progress !== null) { event.preventDefault(); } }}>
        <DialogHeader>
          <DialogTitle>
            {ide.wizard === "move" ? UseString("dialog.move") : ide.wizard === "trash" ? UseString("dialog.trash") : UseString("dialog.delete")}
          </DialogTitle>
          <DialogDescription>
            {records.length.toLocaleString()} files · {FormatBytes(totalBytes)}
            {ide.wizard === "move" && " — a recovery manifest is written to the destination, so the move is reversible."}
            {ide.wizard === "trash" && " — files move into a .dupexam-trash folder; recovery from trash is NOT possible."}
            {ide.wizard === "delete" && " — files are permanently removed with removeEntry; NOT recoverable."}
          </DialogDescription>
        </DialogHeader>
        {/* The dry-run toggle + the live progress strip (every disposition: render the exact destination paths first; a running operation carries the progress bar, and the footer's Cancel — the button beside the action — is the ONE stop path). While an operation runs, EVERY configuration input in this wizard is disabled (the folder structure, the conflict policy, the dry-run toggle and every picker) — the running operation already consumed those choices, and a mid-run flip reads as if it could still apply. */}
        <div className="space-y-2 rounded border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_6%,transparent)] p-3 text-xs">
          <label className={`flex items-center gap-2 ${progress !== null ? "pointer-events-none opacity-50" : ""}`}>
            <input type="checkbox" checked={dryRun} onChange={(event) => setDryRun(event.target.checked)} className="size-3.5 accent-[var(--warning)]" aria-label="Dry run — render the exact destination paths without moving anything" disabled={progress !== null} />
            <span className="font-medium">Dry run</span>
            <span className="text-[var(--text-muted)]">— render the exact destination paths without touching a single file</span>
          </label>
          {progress && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="tabular">{progress.Done.toLocaleString()} / {progress.Total.toLocaleString()}</span>
                <span className="text-[10px] text-[var(--text-muted)]" title="The Cancel button beside the action below stops the operation at the next file">Cancel stops it — the button below</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded bg-[var(--surface-hover)]" role="progressbar" aria-label={`${ide.wizard === "move" ? "Move" : ide.wizard === "trash" ? "Trash" : "Delete"} progress`} aria-valuenow={Math.round((progress.Done / Math.max(1, progress.Total)) * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-[var(--primary)] transition-[width]" style={{ width: `${Math.round((progress.Done / Math.max(1, progress.Total)) * 100)}%` }} />
              </div>
              {progress.Last && <div className="truncate font-mono text-[10px] text-[var(--text-muted)]" title={progress.Last}>{progress.Last}</div>}
            </div>
 )}
        </div>
        {/* The move options — every control disabled while the operation runs (the choices were consumed when it started). */}
        {ide.wizard === "move" && (
          <div className={`space-y-1 text-sm ${progress !== null ? "pointer-events-none opacity-50" : ""}`}>
            {/* The picked-destination preview — a long absolute path WRAPS (break-all) instead of forcing a horizontal scrollbar over the modal (the "bad modal" on deep trees); the browser-path pick runs the move immediately after the pick, so only the native pick shows this block. */}
            {nativeDestination && (
              <div className="mb-1 rounded border bg-[var(--surface-hover)] px-2.5 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">The destination</div>
                <p className="mt-0.5 break-all font-mono text-[11px] leading-relaxed" title={nativeDestination.NativePath}>{nativeDestination.NativePath}</p>
                <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">The recovery manifest lands beside the moved files and remembers this folder — the restore needs no re-grant while it exists.</p>
              </div>
            )}
            <label className="flex items-center gap-3 py-1.5">
              <span className="w-40 text-[var(--text-muted)]">Folder structure</span>
              <Switch checked={structureMode === "preserve"} onCheckedChange={(checked) => setStructureMode(checked ? "preserve" : "flatten")} disabled={progress !== null} />
              <span className="text-xs">{structureMode === "preserve" ? "Preserve the source tree" : "Flatten into the destination"}</span>
            </label>
            <div className="flex items-center gap-3 py-1.5">
              <span className="w-40 text-[var(--text-muted)]">Name conflicts</span>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Name conflict policy">
                {(["suffix", "skip", "overwrite"] as const).map((policy) => (
                  <button key={policy} type="button" role="radio" aria-checked={conflictPolicy === policy} onClick={() => setConflictPolicy(policy)} disabled={progress !== null} className={`rounded border px-2.5 py-1 text-xs ${conflictPolicy === policy ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] font-medium" : "hover:bg-[var(--surface-hover)]"}`}>
                    {policy === "suffix" ? "Suffix (1)" : policy === "skip" ? "Skip existing" : "Overwrite"}
                  </button>
 ))}
              </div>
              <span className="text-xs text-[var(--text-muted)]">{conflictPolicy === "suffix" ? "copies get (1), (2)…" : conflictPolicy === "skip" ? "existing names stay untouched" : "replaces the existing file"}</span>
            </div>
          </div>
 )}
        {/* The trash destination: reviewed before confirming (a picker-less browser never needs a root — the export path runs there) — the picker and every control sit behind the running-operation disable too. */}
        {ide.wizard === "trash" && (
          <div className={`space-y-2 text-sm ${progress !== null ? "pointer-events-none opacity-50" : ""}`}>
            {!HasFsApi() ? (
              <p className="rounded border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] p-3 text-xs">This browser has no File System Access API, so the trash disposition runs as the bundled export: copies + the recovery manifest land in your downloads and the source folder is never touched. No trash root is needed.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => void pickTrashRoot()} disabled={progress !== null}>
                    {trashRoot ? "Change the trash root…" : "Pick the trash root…"}
                  </Button>
                  {trashRoot ? (
                    <span className="min-w-0 flex-1 truncate rounded border bg-[var(--surface)] px-2 py-1 font-mono text-xs" title={`${trashRoot.name}/.dupexam-trash/${trashPreview}/ — the full destination path`}>
                      {trashRoot.name}/.dupexam-trash/{trashPreview}/
                    </span>
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">Files will move into <code className="font-mono">‹root›/.dupexam-trash/‹operation id›/</code> — pick the root to see the exact path.</span>
                  )}
                </div>
                <p className="rounded border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] p-3 text-xs">Trash moves files out of your tree; nothing is deleted from disk. But there is NO recovery flow from trash — the .recovery manifest is not written for trash.</p>
              </>
            )}
          </div>
        )}
        {/* The delete confirmation: the list-first expansion rides BEFORE the typed gate (every removal target renders on demand) — the expansion and the typed gate disable while an operation runs. */}
        {ide.wizard === "delete" && (
          <div className={`space-y-2 text-sm ${progress !== null ? "pointer-events-none opacity-50" : ""}`}>
            <p className="rounded border border-[var(--danger)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] p-3 text-xs">
              This permanently removes {records.length.toLocaleString()} files ({FormatBytes(totalBytes)}). There is no recovery path for a delete. Type <strong>DELETE</strong> to confirm.
            </p>
            <div>
              <button type="button" onClick={() => setListFiles((prev) => !prev)} className="rounded border px-2 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text)]" aria-expanded={listFiles} disabled={progress !== null}>
                {listFiles ? "Hide" : "List"} the {records.length.toLocaleString()} file{records.length === 1 ? "" : "s"} first
              </button>
              {listFiles && (
                <div className="dupexam-scroll mt-1.5 max-h-40 rounded border p-2 font-mono text-[10px] leading-5">
                  {records.map((record) => (
                    <div key={record.Path} className="truncate" title={record.Path}>{record.Path} <span className="text-[var(--text-muted)]">· {FormatBytes(record.Size)}</span></div>
 ))}
                </div>
 )}
            </div>
            <Input value={confirmText} onChange={(event) => setConfirmText(event.target.value)} placeholder="Type DELETE" className="h-9 w-48 font-mono" aria-label="Type DELETE to confirm" disabled={progress !== null} />
            <p className="text-[10px] text-[var(--text-muted)]">Case-insensitive — “delete” or “DELETE” both confirm.</p>
            {/* The shred toggle (the secure-erase disposition): the bytes are overwritten with crypto-random passes BEFORE the unlink on the desktop build — the forensic-recovery guard; the plain browser refuses the shred honestly (its file API cannot overwrite bytes in place). */}
            <label className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <input type="checkbox" checked={secureErase} onChange={(event) => setSecureErase(event.target.checked)} className="size-3.5 accent-[var(--danger)]" disabled={progress !== null} />
              Secure erase (shred): overwrite the bytes with random data before deleting — needs the desktop build
            </label>
          </div>
 )}
        <DialogFooter>
          <Button variant="outline" onClick={requestClose}>
            {progress !== null ? "Cancel the rest…" : "Cancel"}
          </Button>
          {ide.wizard === "move" && (
            nativeDestination ? (
              <Button onClick={() => { if (progress !== null) { return; } if (wizardScanLocked) { ide.Toast("Locked while a scan runs — cancel or wait for the scan to settle first.", "warning", "Scan in progress"); return; } setProgress({ Done: 0, Total: records.length, Last: "" }); void ide.ExecuteMove(nativeDestination, structureMode, conflictPolicy, { DryRun: dryRun, OnProgress: (done, total, last) => setProgress({ Done: done, Total: total, Last: last }), ShouldCancel: () => cancelRef.current }).then(() => setProgress(null)).catch((error: unknown) => { setProgress(null); ide.Toast(`The move failed: ${String((error as Error)?.message ?? error)}`, "danger", "Move failed"); }); }} disabled={!records.length || progress !== null || wizardScanLocked} title={`Moves the ${records.length.toLocaleString()} files into ${nativeDestination.NativePath} — a checksum-protected recovery manifest lands beside them, and the restore remembers the folder paths`}>
                <span className="min-w-0 max-w-56 truncate">Move {records.length.toLocaleString()} files to {nativeDestination.NativeName}</span>
              </Button>
            ) : (
              <Button onClick={() => void pickDestination()} disabled={!records.length || progress !== null}>
                Pick destination &amp; move
              </Button>
            )
 )}
          {ide.wizard === "trash" && (
            <Button onClick={() => { if (progress !== null) { return; } if (wizardScanLocked) { ide.Toast("Locked while a scan runs — cancel or wait for the scan to settle first.", "warning", "Scan in progress"); return; } if (!HasFsApi()) { ide.Toast("No File System Access API in this browser — the trash runs as the bundled export (copies + the recovery manifest to your downloads; the export reports no per-file progress and cannot be cancelled mid-archive).", "info", "Export path"); } if (HasFsApi()) { setProgress({ Done: 0, Total: records.length, Last: "" }); } void ide.ExecuteTrash(HasFsApi() ? trashRoot : null, { DryRun: dryRun, OnProgress: (done, total, last) => setProgress({ Done: done, Total: total, Last: last }), ShouldCancel: () => cancelRef.current }).then(() => setProgress(null)).catch((error: unknown) => { setProgress(null); ide.Toast(`The trash failed: ${String((error as Error)?.message ?? error)}`, "danger", "Trash failed"); }); }} disabled={!records.length || (HasFsApi() && !trashRoot) || progress !== null || wizardScanLocked} title={HasFsApi() ? "Moves the selection into the .dupexam-trash folder under the picked root (the OS trash on the desktop build)" : "Exports copies + the recovery manifest — the source folder stays untouched (the archive download cannot report per-file progress)"}>
              {HasFsApi() ? `Move ${records.length.toLocaleString()} files to trash` : `Export ${records.length.toLocaleString()} file copies`}
            </Button>
          )}
          {ide.wizard === "delete" && (
            <Button variant="destructive" onClick={() => { if (progress !== null) { return; } if (wizardScanLocked) { ide.Toast("Locked while a scan runs — cancel or wait for the scan to settle first.", "warning", "Scan in progress"); return; } setProgress({ Done: 0, Total: records.length, Last: "" }); void ide.ExecuteDelete({ DryRun: dryRun, Secure: secureErase, OnProgress: (done, total, last) => setProgress({ Done: done, Total: total, Last: last }), ShouldCancel: () => cancelRef.current }).then(() => setProgress(null)).catch((error: unknown) => { setProgress(null); ide.Toast(`The delete failed: ${String((error as Error)?.message ?? error)}`, "danger", "Delete failed"); }); }} disabled={(confirmText.trim().toUpperCase() !== "DELETE" && !dryRun) || progress !== null || wizardScanLocked} title={dryRun ? "The dry run renders the removal list without the typed gate — nothing is deleted" : "Type DELETE first — the permanent removal needs the typed confirmation"}>
              {dryRun ? `Dry-run the ${records.length.toLocaleString()} removals` : "Delete permanently"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
 );
}

/** The keyboard shortcuts dialog. */
export function ShortcutsDialog() {
  // The state + actions.
  const ide = useIde();
  // The shortcut table.
  const shortcuts: [string, string][] = [
    ["Ctrl/⌘ + K", "Open the command palette"],
    ["Ctrl/⌘ + ,", "Open settings"],
    ["Ctrl/⌘ + 1/2", "Go to the Scan / Results tab"],
    ["Ctrl/⌘ + 3/4", "The Smart Organizer / the cluster preview tab"],
    ["Ctrl/⌘ + ↵", "Run the scan (the File menu's chord)"],
    ["Ctrl/⌘ + Z", "Undo the last selection change"],
    ["Ctrl/⌘ + B", "Toggle the sources sidebar"],
    ["Ctrl/⌘ + J", "Toggle the output panel"],
    ["Alt + F", "Focus mode (hide the sidebar, the output panel and the footer)"],
    ["Alt + G", "Toggle grouped / flat results"],
    ["Alt + T", "Toggle light / dark mode (Shift+Alt+T cycles the themes)"],

    ["Ctrl/⌘ + Shift + F", "Select by pattern (switches to the Results tab first)"],
    ["Ctrl/⌘ + Shift + A", "Select all visible rows"],
    ["Ctrl/⌘ + Shift + I", "Invert the selection"],
    ["Ctrl/⌘ + A", "Select all visible rows (the app owns the chord — the browser select-all is disabled outside text fields)"],
    ["Shift + ↑ / ↓", "Extend the selection from the last-clicked row (keyboard range select)"],
    ["/ or F3 or Ctrl/⌘ + F", "Focus the results filter"],
    ["?", "Show this dialog (outside a text field)"],
    ["Escape", "Close overlays"],
  ];
  return (
    <Dialog open={ide.aux === "shortcuts"} onOpenChange={(open) => !open && ide.CloseAux()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>The keyboard-first navigation map.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1 text-sm">
          {shortcuts.map(([key, label]) => (
            <div key={key} className="flex items-center justify-between py-1">
              <span className="text-[var(--text-muted)]">{label}</span>
              <kbd className="rounded border bg-[var(--surface-hover)] px-2 py-0.5 font-mono text-xs">{key}</kbd>
            </div>
 ))}
        </div>
      </DialogContent>
    </Dialog>
 );
}

/** The about dialog. */
export function AboutDialog() {
  // The state + actions.
  const ide = useIde();
  return (
    <Dialog open={ide.aux === "about"} onOpenChange={(open) => !open && ide.CloseAux()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>About {APP_NAME}</DialogTitle>
          <DialogDescription>The local-first duplicate file workbench, restyled as an IDE.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 text-sm">
          <div className="flex items-center gap-3">
            <img src={PublicAsset("/logo.svg")} alt="" className="h-10 w-10" />
            <div>
              <div className="font-semibold">
                {APP_NAME} <span className="text-xs font-normal text-[var(--text-muted)]">version {APP_VERSION}</span>
              </div>
              <div className="text-xs text-[var(--text-muted)]">MIT License · Hossam Magdy Balaha</div>
            </div>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            The workbench: an eight-menu menubar over a resizable Sources sidebar (roots, criteria, run controls), a tabbed Scan / Results workspace, a resizable output panel, the Strategies / Recovery / Operations / Log / Wasted-by-folder modals under Tools, and the Smart Organizer's eighteen deterministic techniques under Organize. Detection runs the staged pipeline — enumeration and size grouping, the sampled quick checksums, the confirming full SHA-256, exact grouping, optional byte verification, optional similar matching with 21 selection strategies, recoverable dispositions and audit logging — entirely in the browser, no uploads. Scans read real folders through the File System Access API (Chromium) or the browser's directory input (Firefox/Safari); there is no synthetic data path. Write dispositions need the API — on Firefox/Safari, Move and Trash export a bundled ZIP of copies plus the recovery manifest (the source folder is never touched), while Delete is refused with the reason.
          </p>
        </div>
      </DialogContent>
    </Dialog>
 );
}

/** The support dialog (Help ▸ Support The Project ☕): the coffee-QR card. DupeXam is free and stays free (MIT) — the QR (scanned straight from the dialog on a phone) makes an optional coffee a two-second act, never a requirement. The same asset the site footer and the README carry. */
export function SupportDialog() {
  // The state + actions.
  const ide = useIde();
  // The external-link opener (the desktop shell's window-open handler routes http(s) links to the system browser).
  const openFund = () => window.open("https://www.buymeacoffee.com/hossammbalaha", "_blank", "noopener,noreferrer");
  return (
    <Dialog open={ide.aux === "support"} onOpenChange={(open) => !open && ide.CloseAux()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Support the project ☕</DialogTitle>
          <DialogDescription>{APP_NAME} is free and stays free (MIT License). If it saves you disk space and you want to say thanks, an optional coffee is the two-second way — never required, always appreciated.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-4 rounded-lg border bg-[var(--surface)] p-3">
          {/* The author-supplied coffee QR — scan it with a phone camera (base-path aware through PublicAsset). */}
          <img src={PublicAsset("/support/qr-code.png")} alt="A QR code that opens the Buy Me A Coffee page for the author" width={112} height={112} className="size-28 shrink-0 rounded-md bg-white object-contain p-1" draggable={false} />
          <div className="grid min-w-0 flex-1 gap-2">
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">Point a phone camera at the QR — it opens the support page directly.</p>
            <code className="block truncate rounded bg-[var(--surface-hover)] px-1.5 py-0.5 text-[10.5px]">buymeacoffee.com/hossammbalaha</code>
            <Button type="button" size="sm" variant="outline" className="w-fit gap-1.5" onClick={openFund}>Open the support page</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
 );
}

/** The toast stack (the fixed corner): expiry-swept cards that PAUSE on hover, an inline action chip (e.g. Undo) and a Clear-all affordance when more than one card is up. */
export function ToastStack() {
  // The state + actions.
  const ide = useIde();
  // The hovered card id (a hovered card never expires — the sweep extends it).
  const [hoveredId, setHoveredId] = React.useState<number | null>(null);
  // The expiry sweep (one interval for the whole stack: every 300ms the expired, non-hovered cards dismiss).
  React.useEffect(() => {
    const sweep = window.setInterval(() => {
      const now = Date.now();
      ide.toasts.forEach((toast) => {
        if (toast.Id === hoveredId) {
          return;
        }
        if (toast.ExpiresAt !== undefined && toast.ExpiresAt <= now) {
          ide.DismissToast(toast.Id);
        }
      });
    }, 300);
    return () => window.clearInterval(sweep);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the sweep reads the live toasts through ide each tick; re-arming on every toast change only wastes intervals.
  }, [ide.toasts, hoveredId]);
  // The tone classes.
  const tones: Record<string, string> = {
    info: "border-[var(--border)]",
    success: "border-[var(--success)]",
    warning: "border-[var(--warning)]",
    danger: "border-[var(--danger)]",
  };
  return (
    <div role={ide.settings.notifications.voice ? undefined : "status"} aria-live={ide.settings.notifications.voice ? "off" : "polite"} className="pointer-events-none fixed bottom-10 right-4 z-50 flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-2">
      {ide.toasts.length > 1 && (
        <div className="pointer-events-auto flex justify-end">
          <button type="button" onClick={() => ide.toasts.forEach((toast) => ide.DismissToast(toast.Id))} className="rounded border bg-[var(--surface)] px-2 py-0.5 text-[10px] text-[var(--text-muted)] hover:text-[var(--text)]" aria-label="Clear every notification">
            Clear all ({ide.toasts.length})
          </button>
        </div>
      )}
      {ide.toasts.map((toast) => (
        <div key={toast.Id} onMouseEnter={() => setHoveredId(toast.Id)} onMouseLeave={() => { setHoveredId(null); ide.ExtendToast(toast.Id); }} className={`pointer-events-auto flex items-start gap-2 rounded border bg-[var(--surface)] p-3 text-sm shadow-lg ${tones[toast.Level]}`}>
          {/* The card is a PLAIN child of the stack's live region — a per-card role="status" made every dismissal remount the subtree and screen readers re-announced every surviving card (the stack container above carries the ONE live region). */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              {toast.Title}
              {/* The burst badge: same-title toasts within a second collapse into ONE card — the count finally shows. */}
              {(toast as ToastShape & { Count?: number }).Count! > 1 && (
                <span className="rounded-full bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] px-1.5 text-[10px] font-medium leading-4 text-[var(--primary)]" aria-label={`${(toast as ToastShape & { Count?: number }).Count} notifications collapsed`}>×{(toast as ToastShape & { Count?: number }).Count}</span>
 )}
            </div>
            <div className="mt-0.5 text-xs text-[var(--text-muted)]">{toast.Message}</div>
            {/* The inline action chip (one click runs it and dismisses the card — the undo stack and the strategy surfaces offer it). */}
            {toast.Action && (
              <button type="button" onClick={() => { toast.Action?.Run(); ide.DismissToast(toast.Id); }} className="mt-1.5 rounded border border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)] hover:bg-[color-mix(in_srgb,var(--primary)_18%,transparent)]">
                {toast.Action.Label}
              </button>
 )}
          </div>
          <button type="button" onClick={() => ide.DismissToast(toast.Id)} aria-label="Dismiss notification" className="text-[var(--text-muted)] hover:text-[var(--text)]">
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
