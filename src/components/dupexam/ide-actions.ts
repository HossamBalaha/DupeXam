/** The actions slice: one factory building the full actions map over the shared state writer — every side-effectful IDE action (roots, selection, dispositions, dialogs, presets, clipboard, recovery) lives here, kept out of the provider. */
import type { DuplicateGroup, FileRecord, OperationRecord, ScanCriteria, ScanPreset, ClipEntry } from "@/lib/dupexam/types";
import { IsScanning } from "./ide-scan";
import { IsOrganizerAnalyzing } from "@/lib/dupexam/organizer-analyzing";
import { Selector, SelectionOps, STRATEGIES } from "@/lib/dupexam/selector";
import { Executor, RecoveryEngine, type RecoveryManifest } from "@/lib/dupexam/executor";
import { AllRecords } from "@/lib/dupexam/storage";
import { Logger } from "@/lib/dupexam/logger";
import { HasFsApi, ToScanRootRecord } from "@/lib/dupexam/fs-compat";
import { ExportSettings, ImportSettingsChecked, ResetSettings, SaveSettings, ToastDurationMs, type Settings } from "@/lib/dupexam/settings";
import { ThemeToCssVars, FindTheme, ClearCustomTheme, ThemeFamilyOf, DefaultThemeForFamily } from "@/lib/dupexam/themes";
import { EmptyFilter, FilteredFiles } from "@/lib/dupexam/results";
import { FormatBytes, ClipboardRing, MakePresetId, DownloadText, DownloadBinary, CopyToClipboard as WriteSystemClipboard } from "@/lib/dupexam/utils";
import { BuildSignedAudit } from "@/lib/dupexam/compliance";
import { BuildHtmlReport, BuildSqliteExport } from "@/lib/dupexam/reporting";
import { Scanner } from "@/lib/dupexam/scanner";
import { LAYOUT_KEYS, WIZARD_DONE_KEY, APP_NAME, APP_VERSION } from "@/lib/dupexam/config";
import { GetModalApi } from "@/components/dupexam/dialog-host";
import { PruneDisposedRecords, RerunWithCriteria } from "./ide-mutations";
import { SnapshotInputRootForSession, LoadSessionRootNames, LoadSessionRoot, DropSessionRoot, SavePresets, PlayChime, Speak, PreviewStrategy, IsFilterOnlyDiff, ClearCheckpoint, type StrategyPreview } from "./ide-scan";
import type { IdeActions, IdeState, Toast } from "./ide-types";

/** The toast id sequence (a pure counter — Date.now in the render-assigned actions map trips the purity lint). */
let toastSeq = 0;
// The in-flight root-refresh counter (the Refresh-all path races N concurrent walks over ONE shared rootLoading flag — the first walk's finally must not unlock the surface while the others still walk; only the LAST walk out clears the label).
let rootRefreshInFlight = 0;
function NextToastId(): number {
  // The monotonically increasing id.
  toastSeq += 1;
  return toastSeq;
}

/** The recently-applied strategies (the Selection menu floats them at the top — the five most-used picks surface without walking the category submenus). */
export const RECENT_STRATEGIES_KEY = "dupexam.strategy.recent";

/** Read the recently-applied strategy ids (most-recent first, unknown ids dropped). */
export function LoadRecentStrategies(): string[] {
  // The guarded read.
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_STRATEGIES_KEY) ?? "[]") as string[];
    return Array.isArray(raw) ? raw.filter((id) => STRATEGIES.some((strategy) => strategy.Id === id)).slice(0, 5) : [];
  } catch {
    return [];
  }
}

/** Record an applied strategy at the head of the recents list. */
function PushRecentStrategy(id: string): void {
  // The guarded write.
  try {
    const next = [id, ...LoadRecentStrategies().filter((entry) => entry !== id)].slice(0, 5);
    localStorage.setItem(RECENT_STRATEGIES_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable — the recents stay session-only.
  }
}

/** The actions-factory dependencies (the provider wires these once). */
export interface ActionsDeps {
  /** The live state read. */
  ReadState(): IdeState;
  /** The state writer. */
  WriteState(updater: (prev: IdeState) => IdeState): void;
  /** The parked-criteria handoff from the preset path (the scan runner parks one payload for its next launch). */
  ParkCriteria(criteria: ScanCriteria | null): void;
  /** Park a loaded checkpoint's tree for the next scan (the true resume — no re-walk). */
  ParkCheckpointFiles(files: FileRecord[] | null): void;
  /** The scan lifecycle (the provider's runner closures — the actions map delegates through them). */
  ScanLifecycle: { RunScan(): void; PauseScan(): void; ResumeScan(): void; CancelScan(): void; RefreshOperations(): Promise<void> };
}

/** Build the actions map (the provider re-binds it every render through the returned factory — the map itself stays a stable-shape object). */
export function CreateActions(deps: ActionsDeps): IdeActions {
  // The local shorthand (the closure reads through ReadState, never a stale snapshot).
  const read = deps.ReadState;
  const write = deps.WriteState;

  /** The toast helper (the burst-collapse + the sound/voice mirror in one place). */
/** The skip-reason breakdown for a disposition toast — names WHICH kind of skip dominated (42 skipped reads as a mystery; "42 already gone from the tree" reads as the answer). */
function SkipReasonLine(reasons: { Vanished: number; Changed: number; Conflict: number; ReadOnly: number } | undefined, total: number): string {
  if (!reasons || total === 0) {
    return "";
  }
  const parts: string[] = [];
  if (reasons.Vanished > 0) {
    parts.push(`${reasons.Vanished.toLocaleString()} already gone from the tree (an earlier move, organization or restore took them — run a fresh scan)`);
  }
  if (reasons.Changed > 0) {
    parts.push(`${reasons.Changed.toLocaleString()} changed since the scan`);
  }
  if (reasons.Conflict > 0) {
    parts.push(`${reasons.Conflict.toLocaleString()} name conflicts in the destination`);
  }
  if (reasons.ReadOnly > 0) {
    parts.push(`${reasons.ReadOnly.toLocaleString()} read-only sources`);
  }
  return parts.length ? ` — ${parts.join(", ")}` : "";
}

/** The manifest's finished-restore verdict — TRUE when the restore flag reads 1 or a legacy manifest carries the RestoredAt timestamp (one lock predicate everywhere: the load path, the restore actions, the dialog). */
function ManifestRestoreLocked(manifest: { Restored?: 0 | 1; RestoredAt?: number } | null): boolean {
  return manifest?.Restored === 1 || Boolean(manifest?.RestoredAt);
}
  const toast: IdeActions["Toast"] = (message, level = "info", title = "DupeXam", action) => {
    // The toast push (auto-dismiss follows the toast-duration setting; the toasts setting gates non-critical cards).
    // A burst of same-title toasts within 1s collapses into ONE card with a count badge instead of a 20-card stack.
    const id = NextToastId();
    const settings = read().settings;
    if (settings.notifications.toasts || level === "danger") {
      // The expiry model: the card carries ExpiresAt and the stack's sweep interval removes it — the old setTimeout dismissal could not pause while the card was hovered and orphaned a timer per toast. DANGER cards carry a minimum 9-second floor so destructive-failure information never vanishes on a "short" (2.6s) setting.
      const duration = level === "danger" ? Math.max(ToastDurationMs(settings.ui.toastDuration), 9000) : ToastDurationMs(settings.ui.toastDuration);
      write((prev) => {
        const last = prev.toasts[prev.toasts.length - 1];
        const now = Date.now();
        if (last && last.Title === title && last.Level === level && !action && (now - (last.Ts ?? 0)) < 1000 && !(((last as Toast & { Count?: number }).Count ?? 1) >= 20)) {
          // The burst collapse: same title + level within a second — bump the count, keep the newest message, restart the expiry. The merged card KEEPS the original Id (a fresh id remounts the card under the cursor — the hover-pause state could never follow it and the merged card expired mid-hover).
          const merged: Toast & { Count?: number } = { ...last, Message: message, Count: ((last as Toast & { Count?: number }).Count ?? 1) + 1, Ts: now, ExpiresAt: now + duration };
          return { ...prev, toasts: [...prev.toasts.slice(0, -1), merged] };
        }
        const entry: Toast = { Id: id, Message: message, Level: level, Title: title, ...(action ? { Action: action } : {}), Ts: now, ExpiresAt: now + duration };
        return { ...prev, toasts: [...prev.toasts, entry] };
      });
    }
    // The sound chime (the theme set rides the notification settings).
    if (settings.notifications.sound && level !== "info") {
      PlayChime(level === "danger", settings.notifications.soundTheme);
    }
    // The voice announcement (Web Speech, best-effort).
    if (settings.notifications.voice && level !== "info") {
      Speak(`${title}. ${message}`, settings.notifications);
    }
    // The log mirror.
    Logger.Log(level === "danger" ? "error" : level === "warning" ? "warn" : "info", message, title);
  };

  /** The scan-in-flight guard: every critical mutation (strategy, selection, disposition, preset, checkpoint) is REFUSED while a scan runs — the toast tells the user to cancel or pause the scan first, and the operation is NOT performed (the runner's completion writes would otherwise clobber the mutation or race the pipeline). */
  const guardScanIdle = (label: string): boolean => {
    if (read().scanLocked || IsScanning(read().scan)) {
      toast(`A scan is in flight — cancel or pause it first; the ${label} was NOT made.`, "warning", "Scan in flight");
      return false;
    }
    return true;
  };

  // The remembered not-done disposition (the retry contract): after a settled move/trash/delete, the rows the disposition did NOT take (failures + conflict skips) STAY SELECTED in the results — this snapshot pins exactly those paths so the completion toast's Retry action re-runs the SAME disposition over the SAME rows even if the user changes the selection before clicking it. A clean run (0 failed) clears it.
  let lastFailedDisposition: { Kind: "move" | "trash" | "delete"; Destination: FileSystemDirectoryHandle | { NativePath: string; NativeName: string } | null; StructureMode: "preserve" | "flatten"; ConflictPolicy: "suffix" | "skip" | "overwrite"; TrashRoot: FileSystemDirectoryHandle | null; Secure: boolean; NotDonePaths: string[] } | null = null;

  /** Snapshot the not-done rows of a settled disposition and build the toast's Retry action (call AFTER the prune write — the still-selected rows are then exactly the failures and the deliberate skips). A zero-failure run clears the memory and returns no action. */
  const RememberFailedDisposition = (kind: "move" | "trash" | "delete", params: { Destination?: FileSystemDirectoryHandle | { NativePath: string; NativeName: string } | null; StructureMode?: "preserve" | "flatten"; ConflictPolicy?: "suffix" | "skip" | "overwrite"; TrashRoot?: FileSystemDirectoryHandle | null; Secure?: boolean }, failedCount: number): Toast["Action"] | undefined => {
    if (failedCount <= 0) {
      lastFailedDisposition = null;
      return undefined;
    }
    const state = read();
    const notDonePaths = state.files.filter((_, idx) => state.selected.has(idx)).map((file) => file.Path);
    if (notDonePaths.length === 0) {
      lastFailedDisposition = null;
      return undefined;
    }
    lastFailedDisposition = { Kind: kind, Destination: params.Destination ?? null, StructureMode: params.StructureMode ?? "preserve", ConflictPolicy: params.ConflictPolicy ?? "suffix", TrashRoot: params.TrashRoot ?? null, Secure: params.Secure === true, NotDonePaths: notDonePaths };
    return { Label: `Retry the ${notDonePaths.length.toLocaleString()} not-done file${notDonePaths.length === 1 ? "" : "s"}`, Run: () => { actions.RetryFailedDisposition(); } };
  };

  // The named actions map (a method can re-enter through this binding — `this` inside a method breaks the moment a consumer destructures the map, which the provider's spread invites).
  const actions: IdeActions = {
    SetTab(tab) {
      // The tab switch + persist (only the PERMANENT tabs persist — the closable organizer surfaces reopen on demand, never from a stale stored tab).
      // The in-flight scan lock: the Results tab stays LOCKED while a scan runs — the board it would show is a partial snapshot of a moving tree (the groups grow stage by stage), so a click, a Ctrl+2 or a menu pick mid-scan gets the honest "wait for the settle" answer instead of a misleading half-built results view. The lock covers every entry point at once because they all route through here; the scan's OWN completion switch runs after the phase settles, so the automatic landing still works.
      if (tab === "results" && IsScanning(read().scan)) {
        toast("The Results tab stays locked while a scan runs — the board would be a partial snapshot. It unlocks the moment the scan settles.", "info", "Results locked during the scan");
        return;
      }
      // The closable-tab guard: a switch to an organizer surface whose tab is closed (a stale chord or a raced close) OPENS the tab instead of painting an empty panel.
      if ((tab === "organizer" || tab === "organizer-preview") && !read().organizerTabOpen && !read().organizerPreviewOpen) {
        write((prev) => ({ ...prev, organizerTabOpen: tab === "organizer" ? true : prev.organizerTabOpen, organizerPreviewOpen: tab === "organizer-preview" ? true : prev.organizerPreviewOpen, tab }));
        return;
      }
      write((prev) => ({ ...prev, tab }));
      if (tab === "scan" || tab === "results") {
        try {
          localStorage.setItem(LAYOUT_KEYS.tab, tab);
        } catch {
          // Storage unavailable — session-only memory.
        }
      }
    },
    SetRootLoading(label) {
      // The folder-loading label (the sidebar's spinner row + the disabled grant controls read it; null clears).
      write((prev) => (prev.rootLoading === label ? prev : { ...prev, rootLoading: label }));
    },
    AddRoot(grant) {
      // The mid-scan guard (a root added mid-flight joins the list but is NOT scanned — mark it explicitly instead of silently skipping).
      if (read().scanLocked) {
        write((prev) => ({ ...prev, roots: [...prev.roots, ToScanRootRecord(grant, grant.Count)] }));
        toast(`Root “${grant.Name}” added, but the running scan will not include it — it joins on the next scan.`, "warning", "Root added mid-scan");
        Logger.Warn("Root added mid-scan (joins on the next scan)", grant.Name);
        return;
      }
      // The root registration (the single canonical record shape — one definition, no inline literals drifting from the type).
      write((prev) => ({ ...prev, roots: [...prev.roots, ToScanRootRecord(grant, grant.Count)] }));
      Logger.Info("Scan root added", `${grant.Name} (${grant.Mode === "fsapi" ? "File System Access" : "directory input"})`);
      // The input-root persistence offer (input grants survive reloads — snapshotted to IndexedDB).
      if (grant.Mode === "input") {
        void SnapshotInputRootForSession(grant);
      }
    },
    RemoveRoot(idx) {
      // The mid-scan guard (removing a root the scanner still holds corrupts later records' root resolution — locked while a scan runs).
      if (read().scanLocked) {
        toast("Roots are locked while a scan runs — remove it after the scan finishes.", "warning", "Roots locked");
        return;
      }
      // The target root guard.
      const state = read();
      const removed = state.roots[idx];
      if (!removed) {
        return;
      }
      // The confirm-first contract: removing a root also clears ITS scanned files (and every group they belong to) from the current results — the user is told before anything leaves.
      const ownedCount = state.files.filter((file) => file.RootIdx === idx).length;
      const hadResults = state.files.length > 0;
      void (async () => {
        const confirmed = hadResults
          ? await GetModalApi().Confirm("Remove this root", `Remove “${removed.Name}”? ${ownedCount > 0 ? `Its ${ownedCount.toLocaleString()} scanned file${ownedCount === 1 ? "" : "s"} leave the results too — every group they belong to re-splices, and the keeper/selection marks on them clear.` : "The current results stay untouched — no scanned file came from this root."}`, { destructive: true, confirmLabel: "Remove" })
          : true;
        if (!confirmed) {
          return;
        }
        // The root's records leave the results through the SAME prune the dispositions use (groups re-splice, the marks translate, the wasted totals recompute).
        const gonePaths = new Set(read().files.filter((file) => file.RootIdx === idx).map((file) => file.Path));
        const patch = gonePaths.size ? PruneDisposedRecords(read(), gonePaths) : null;
        write((prev) => {
          // The survivors' root indices shift down past the removed slot (the grant order is the priority-folder strategy's priority).
          const shiftedFiles = patch ? patch.files!.map((file) => ({ ...file, RootIdx: file.RootIdx > idx ? file.RootIdx - 1 : file.RootIdx })) : prev.files.map((file) => ({ ...file, RootIdx: file.RootIdx > idx ? file.RootIdx - 1 : file.RootIdx }));
          // The empty-results close-out: removing the LAST results-bearing root leaves no scan behind to describe — the scan-completed markers (lastScanCriteria, the results version, the diff flag) clear with the files, or the Results tab rendered the false "No duplicates found among 0 scanned files" card over the welcome the user just returned to.
          const emptied = shiftedFiles.length === 0;
          return {
            ...prev,
            roots: prev.roots.filter((_, i) => i !== idx),
            ...(patch ? { ...patch, files: shiftedFiles, scan: { ...prev.scan, FilesSeen: shiftedFiles.length, BytesSeen: shiftedFiles.reduce((acc, file) => acc + file.Size, 0), Phase: emptied ? "idle" : prev.scan.Phase }, ...(emptied ? { lastScanCriteria: null, resultsVersion: null, filterOnlyDiff: false } : {}) } : { files: shiftedFiles, ...(emptied ? { lastScanCriteria: null, resultsVersion: null, filterOnlyDiff: false } : {}) }),
          };
        });
        if (removed.Mode === "input") {
          void DropSessionRoot(removed.Name).then(() => LoadSessionRootNames().then((names) => write((prev) => ({ ...prev, sessionRootNames: names }))));
        }
        // The honest close-out toast (what left, what cleared).
        if (ownedCount > 0) {
          toast(`Removed “${removed.Name}” — its ${ownedCount.toLocaleString()} scanned file${ownedCount === 1 ? "" : "s"} and every group they belonged to left the results.`, "success", "Root removed");
        } else {
          toast(`Removed “${removed.Name}”.`, "success", "Root removed");
        }
        Logger.Info("Scan root removed", `${removed.Name}${ownedCount ? ` (${ownedCount} results cleared)` : ""}`);
      })();
    },
    ClearAllRoots() {
      // The mid-scan guard (removing roots the scanner still holds corrupts later records' root resolution — locked while a scan runs).
      if (read().scanLocked) {
        toast("Roots are locked while a scan runs — clear them after the scan finishes.", "warning", "Roots locked");
        return;
      }
      // The empty guard (nothing to clear — the button disables, but the palette can still reach this action).
      const state = read();
      if (state.roots.length === 0) {
        return;
      }
      // The counts for the confirm copy (roots + the scanned files that leave with them).
      const rootCount = state.roots.length;
      const fileCount = state.files.length;
      void (async () => {
        // The confirm-first contract: clearing every root also clears EVERY scanned file and group from the current results — the user is told before anything leaves.
        const confirmed = fileCount > 0
          ? await GetModalApi().Confirm("Clear every root", `Remove all ${rootCount.toLocaleString()} granted root${rootCount === 1 ? "" : "s"}? The ${fileCount.toLocaleString()} scanned file${fileCount === 1 ? "" : "s"} and every group they belong to leave the results too — the keeper and selection marks clear with them.`, { destructive: true, confirmLabel: "Clear all" })
          : true;
        if (!confirmed) {
          return;
        }
        // The session snapshots for input roots leave with their grants (the saved-grant chips disappear with the roots they backed).
        const inputNames = read().roots.filter((root) => root.Mode === "input").map((root) => root.Name);
        write((prev) => ({
          ...prev,
          roots: [],
          files: [],
          groups: [],
          keepers: new Set<number>(),
          selected: new Set<number>(),
          // The index-set hygiene RemoveRoot's sibling path carefully translates — the clear emptied the arrays these index into (a stale undo stack could "restore" selections into a dead tree).
          pinned: new Set<number>(),
          expanded: new Set<number>(),
          undoStack: [],
          groupDetail: null,
          suggestedStrategy: null,
          rangeAnchor: null,
          scan: { ...prev.scan, Phase: "idle", Paused: false, Cancelled: false, FilesSeen: 0, FilesFiltered: 0, BytesSeen: 0, Rate: 0, StartedAt: 0 },
          // The scan-completed markers clear with the results — the Results tab otherwise rendered the false "No duplicates found among 0 scanned files" card right after a deliberate clear, instead of the workspace welcome.
          lastScanCriteria: null,
          resultsVersion: null,
          filterOnlyDiff: false,
        }));
        inputNames.forEach((name) => {
          void DropSessionRoot(name).then(() => LoadSessionRootNames().then((names) => write((prev) => ({ ...prev, sessionRootNames: names }))));
        });
        // The honest close-out toast.
        toast(fileCount > 0
          ? `Removed ${rootCount.toLocaleString()} root${rootCount === 1 ? "" : "s"} — the ${fileCount.toLocaleString()} scanned file${fileCount === 1 ? "" : "s"} and every group left the results.`
          : `Removed ${rootCount.toLocaleString()} root${rootCount === 1 ? "" : "s"}.`, "success", "Roots cleared");
        Logger.Info("All scan roots cleared", `${rootCount} roots${fileCount ? ` (${fileCount} results cleared)` : ""}`);
      })();
    },
    ReorderRoots(from, to) {
      // The priority reorder (the grant order is the Keep-priority-folder strategy's priority — raise/lower from the root's context menu). The records' RootIdx values REMAP with the move: RootIdx indexes the roots array (ResolveParent, the results table, the priority strategies all read it positionally), so a reorder without a remap left every already-scanned record resolving under the WRONG root — the path was sliced by the wrong root name, dispositions misfired, and the priority strategy silently kept the wrong copies.
      write((prev) => {
        if (from === to || from < 0 || to < 0 || from >= prev.roots.length || to >= prev.roots.length) {
          return prev;
        }
        const roots = [...prev.roots];
        const [moved] = roots.splice(from, 1);
        roots.splice(to, 0, moved);
        // The old-index → new-index translation for every root slot between the two ends (a raise shifts the in-between slots DOWN by one, a lower shifts them UP).
        const remap = new Map<number, number>();
        const lo = Math.min(from, to);
        const hi = Math.max(from, to);
        for (let i = lo; i <= hi; i += 1) {
          remap.set(i, i === from ? to : from > to ? i + 1 : i - 1);
        }
        const files = prev.files.map((file) => (remap.has(file.RootIdx) ? { ...file, RootIdx: remap.get(file.RootIdx) as number } : file));
        return { ...prev, roots, files };
      });
    },
    async RefreshRoot(idx) {
      // The root refresh: re-enumerate the granted root WITHOUT re-granting (the file count + a fresh session snapshot).
      const root = read().roots[idx];
      if (!root?.Granted) {
        return;
      }
      // The loading window (the walk of a huge root previously showed nothing — the spinner row + the disabled grant controls cover it; the 300ms skeleton minimum holds fast walks too). The in-flight counter owns the clear (see the finally below).
      rootRefreshInFlight += 1;
      const startedAt = Date.now();
      write((prev) => ({ ...prev, rootLoading: `Re-enumerating “${root.Name}” — walking its tree…` }));
      const files: FileRecord[] = [];
      try {
        const ok = await Scanner.Run([root], files, { MinSize: "0 B", MaxSize: "", Exts: "", Exclude: "", Includes: "", SkipHidden: false, SkipZero: false, Similar: false, ScoreMin: 0, TimeHorizon: 180, VerifyBytes: false }, () => undefined, () => false, () => false, 4000);
        if (ok) {
          // The name-based write (the captured index went stale whenever a lower-indexed root was removed during the walk).
          write((prev) => ({ ...prev, roots: prev.roots.map((entry) => (entry.Name === root.Name ? { ...entry, FileCount: files.length } : entry)) }));
          toast(`Re-enumerated “${root.Name}” without re-granting: ${files.length.toLocaleString()} files.`, "success", "Root refreshed");
          Logger.Info("Root refreshed", `${root.Name}: ${files.length} files`);
        }
      } catch {
        toast(`The re-enumeration of “${root.Name}” failed — the root may have moved on disk.`, "warning", "Refresh failed");
      } finally {
        // The 300ms skeleton minimum (a fast walk still shows the spinner briefly — the flash-free contract the loading rule carries).
        const remaining = 300 - (Date.now() - startedAt);
        if (remaining > 0) {
          await new Promise((resolve) => setTimeout(resolve, remaining));
        }
        // The LAST walk out clears the label — a sibling walk still in flight keeps the loading window open (the refresh-all path launches one RefreshRoot per root; the first finisher used to unlock the surface under the others' feet).
        rootRefreshInFlight = Math.max(0, rootRefreshInFlight - 1);
        if (rootRefreshInFlight === 0) {
          write((prev) => ({ ...prev, rootLoading: null }));
        }
      }
    },
    RunScan() {
      // The provider's scan runner (wired in the provider — the actions map delegates).
      deps.ScanLifecycle.RunScan();
    },
    RerunFiltered() {
      // The mid-scan guard (the re-run rewrites files/groups the runner's completion write would clobber).
      if (!guardScanIdle("filter re-run")) {
        return;
      }
      // The diff-criteria re-run: only the FILTER fields changed — re-apply them over the hashed tree, regroup, never re-read a byte.
      const state = read();
      if (state.files.length === 0) {
        toast("Run a full scan first — the re-run reuses the hashed tree.", "info", "Nothing to re-run");
        return;
      }
      if (!IsFilterOnlyDiff(state.lastScanCriteria, state.criteria)) {
        toast("The criteria changed beyond the filter fields (similar/score/verify) — a full rescan is needed.", "warning", "Full rescan required");
        return;
      }
      const outcome = RerunWithCriteria(state, state.criteria);
      // The re-run consumes the criteria change: lastScanCriteria adopts the NEW criteria and the diff flag disarms (the old write left the stale baseline behind, so the sidebar's "Re-run changed filters" affordance stayed armed advertising a diff that no longer existed).
      write((prev) => ({ ...prev, files: [...outcome.Files], groups: outcome.Groups, selected: new Set(), keepers: new Set(), expanded: new Set(), pinned: new Set(), undoStack: [], groupDetail: null, suggestedStrategy: null, scan: { ...prev.scan, Phase: "done", FilesSeen: outcome.Files.length, FilesFiltered: 0, BytesSeen: outcome.Files.reduce((acc, f) => acc + f.Size, 0) }, progress: null, tab: "results", lastScanCriteria: state.criteria, filterOnlyDiff: false }));
      toast(`Re-ran the changed filter criteria over the hashed tree: ${outcome.Groups.length.toLocaleString()} groups (no re-hash).`, "success", "Re-run complete");
      Logger.Info("Filter-only re-run complete", `${outcome.Groups.length} groups without re-hashing`);
    },
    async ResumeCheckpoint() {
      // The mid-scan guard (the resume overwrites files and parks the tree the running scan hashes).
      if (!guardScanIdle("checkpoint resume")) {
        return;
      }
      // The checkpoint resume: the persisted enumerated tree reloads and the hashing stages continue (no re-walk).
      const mod = await import("./ide-scan");
      const checkpoint = await mod.LoadCheckpoint();
      if (!checkpoint) {
        toast("No saved scan checkpoint found.", "info", "Resume");
        return;
      }
      const state = read();
      // The case-insensitive root match (Windows and macOS treat PHOTOS and Photos as the same granted folder — the recovery flow's own contract; an exact-case match refused the resume over a spelling variant).
      const namesLower = new Set(state.roots.map((root) => root.Name.toLowerCase()));
      const allGranted = checkpoint.RootNames.every((name) => namesLower.has(name.toLowerCase()));
      if (!allGranted) {
        toast(`The checkpoint needs these roots granted first: ${checkpoint.RootNames.join(", ")}.`, "warning", "Resume blocked");
        return;
      }
      // The true-resume park: the next Scan hashes the loaded tree directly (no re-enumeration walk).
      deps.ParkCheckpointFiles([...checkpoint.Files]);
      // The idle phase (NOT "quick" — a scanning phase here locked the Scan button through the IsScanning guard and stranded the IDE in a phantom running scan that only a reload cleared; the files are LOADED, the hashing stages start on the next explicit Scan).
      write((prev) => ({ ...prev, files: [...checkpoint.Files], groups: [], selected: new Set(), keepers: new Set(), expanded: new Set(), pinned: new Set(), undoStack: [], groupDetail: null, suggestedStrategy: null, scan: { Phase: "idle", Paused: false, Cancelled: false, FilesSeen: checkpoint.Files.length, FilesFiltered: 0, BytesSeen: checkpoint.Files.reduce((acc, f) => acc + f.Size, 0), Rate: 0, StartedAt: 0, Mode: "real", BytesHashed: 0, QuickDone: 0, QuickTotal: 0, FastDone: 0, FastTotal: 0, FullDone: 0, FullTotal: 0, VerifyDone: 0, VerifyTotal: 0, Candidates: 0, PreMatches: 0, GroupsFound: 0, DuplicateFiles: 0, WastedLive: 0, CacheHits: 0, CacheFiles: 0, CacheBytes: 0, StageStartedAt: 0 }, progress: { Label: "Resumed from the checkpoint", Ratio: 0.05, Detail: `${checkpoint.Files.length.toLocaleString()} files reloaded — continue with the hashing stages` }, tab: "scan", scanLocked: false }));
      toast(`Checkpoint loaded: ${checkpoint.Files.length.toLocaleString()} enumerated files. Press Scan to run the hashing stages over them (the roots carry the bytes).`, "success", "Checkpoint resumed");
      Logger.Info("Scan checkpoint resumed", `${checkpoint.Files.length} files`);
    },
    async DiscardCheckpoint() {
      // The mid-scan guard (discarding the slot the running scan just wrote loses the resume record).
      if (!guardScanIdle("checkpoint discard")) {
        return;
      }
      await ClearCheckpoint();
      deps.ParkCheckpointFiles(null);
      write((prev) => ({ ...prev, checkpoint: null }));
      toast("The saved scan checkpoint was discarded.", "info", "Checkpoint cleared");
    },
    PauseScan() {
      // The pause flag (the provider's runner owns it).
      deps.ScanLifecycle.PauseScan();
    },
    ResumeScan() {
      // The resume flag + the immediate wake.
      deps.ScanLifecycle.ResumeScan();
    },
    CancelScan() {
      // The abort flag + the wake (a cancelled-from-paused scan unblocks its pause loop too).
      deps.ScanLifecycle.CancelScan();
    },
    UpdateCriteria(patch) {
      // The mid-scan guard: the sidebar is locked for the run and the app wizard's write-through path must respect the same lock (a criteria mutation mid-scan silently changed the active scan's contract).
      if (read().scanLocked || IsScanning(read().scan)) {
        toast("The criteria are locked while a scan runs — pause or cancel first.", "warning", "Criteria locked");
        return;
      }
      // The criteria patch + the filter-only diff flag (the re-run affordance follows it).
      write((prev) => ({ ...prev, criteria: { ...prev.criteria, ...patch }, filterOnlyDiff: IsFilterOnlyDiff(prev.lastScanCriteria, { ...prev.criteria, ...patch }) }));
    },
    ApplyStrategy(strategyId) {
      // The mid-scan guard (a strategy application over the partial groups a running scan reports would rewrite the selection the completion write then clobbers — the menus disable too, but the palette, the toolbar picker and the suggestion bar all land here).
      if (!guardScanIdle("strategy change")) {
        return;
      }
      // The ProtectFolder::folder form carries the protected root inline (the strategies dialog prompts for it); every other id runs plain.
      const strategyIdSepAt = strategyId.indexOf("::");
      const plainId = strategyIdSepAt >= 0 ? strategyId.slice(0, strategyIdSepAt) : strategyId;
      const protectRoot = strategyIdSepAt >= 0 ? strategyId.slice(strategyIdSepAt + 2) : "";
      // The un-rooted ProtectFolder guard: the menubar, the palette and the recent-strategy entries all land here without a folder — the old path ran the strategy anyway, kept NOTHING and selected EVERY member for disposal (the exact opposite of the intent). The same folder prompt the strategies dialog uses runs here instead.
      if (plainId === "ProtectFolder" && !protectRoot) {
        void GetModalApi().Prompt("Protect a folder", "Keep every copy inside this folder; select the copies outside it. Type the folder path as it appears in the results (e.g. MyDrive/Photos):", { placeholder: "MyDrive/Photos", confirmLabel: "Protect" }).then((folder) => {
          if (folder && folder.trim()) {
            // The named re-entry (a `this.ApplyStrategy` call breaks the moment any consumer destructures the actions map — the provider spreads it into the context value, so `this` is not guaranteed).
            actions.ApplyStrategy(`ProtectFolder::${folder.trim()}`);
          }
        });
        return;
      }
      // The preview-gated application: the confirm dialog shows what WILL be selected and what manual keeper marks WILL be overwritten BEFORE the mutation — strategies never destroy manual marks silently; the preview reads the CURRENT state through the functional form, never the call-time closure (and carries the SAME protect root the confirmed write uses — the old preview dropped it, so the Protect-folder confirm counted the protected copies as selected while the write kept them). 
      void (async () => {
        // The live snapshot through the reader (the old no-op write() resolved a promise from INSIDE a state updater — a side effect that double-fires under StrictMode and can run for a state that never commits).
        const liveState = read();
        const snapshot: { files: FileRecord[]; groups: ReturnType<typeof read>["groups"]; keepers: Set<number> } = { files: liveState.files, groups: liveState.groups, keepers: liveState.keepers };
        const preview: StrategyPreview | null = PreviewStrategy(plainId, snapshot.files, snapshot.groups, snapshot.keepers, protectRoot ?? "");
        if (!preview) {
          return;
        }
        // The empty-selection guard: a strategy that selects NOTHING has nothing to apply — the old path asked "will select 0 files (0 B). Apply it?" and a confirmed apply rewrote the keeper marks to the same values while wiping the undo stack. The informative toast names the honest reason instead (every group's keeper is already kept, or the tree holds no selectable duplicate).
        if (preview.SelectedCount === 0) {
          toast(`“${preview.Label}” selects 0 files — every duplicate is already a keeper, so there is nothing to apply. Pick another strategy or clear the keeper marks first.`, "info", "Nothing to select");
          Logger.Info("Strategy skipped — it selects nothing", preview.Label);
          return;
        }
        const overwriteWarn = preview.OverwrittenKeepers > 0 ? ` It OVERWRITES ${preview.OverwrittenKeepers.toLocaleString()} manual keeper marks you set.` : "";
        const confirmed = await GetModalApi().Confirm("Apply the strategy", `“${preview.Label}” will select ${preview.SelectedCount.toLocaleString()} files (${FormatBytes(preview.SelectedBytes)}).${overwriteWarn} Apply it?`, { confirmLabel: "Apply" });
        if (!confirmed) {
          return;
        }
        write((prev) => {
          const { Kept, Selected } = Selector.ApplyStrategy(plainId, prev.files, prev.groups, protectRoot ?? "");
          // The undo push (the prior selection is recoverable).
          return { ...prev, keepers: Kept, selected: Selected, undoStack: [...prev.undoStack.slice(-9), { Selected: prev.selected, Keepers: prev.keepers }] };
        });
        Logger.Info("Strategy applied", plainId);
        // The recent-strategy memory (the Selection menu and the palette float the most-used picks).
        PushRecentStrategy(plainId);
        // The default-strategy sync: an applied strategy becomes the Select-all technique everywhere (the toolbar picker, the menus and the settings row all read the same value — the strategy surfaces stay synchronized).
        write((prev) => {
          if (prev.settings.behavior.defaultStrategy === plainId) {
            return prev;
          }
          const settings = { ...prev.settings, behavior: { ...prev.settings.behavior, defaultStrategy: plainId } };
          SaveSettings(settings);
          return { ...prev, settings };
        });
        write((prev) => ({ ...prev, suggestedStrategy: null }));
      })();
    },
    InvertSelection() {
      // The mid-scan guard (a selection rewrite races the runner's completion write over the same sets).
      if (!guardScanIdle("selection change")) {
        return;
      }
      // The prior selection AND keeper marks (the undo chip reverts both) and the undo-stack depth BEFORE this action's push (the chip truncates to ITS OWN entry — clicking an older chip while newer operations sit on the stack restores this action's snapshot and discards the later entries, instead of blindly popping the top).
      const before = new Set(read().selected);
      const beforeKeepers = new Set(read().keepers);
      const undoDepth = read().undoStack.length;
      // The count computed from the same pure derivation the write uses (read() lags one render behind write() — the old toast printed the PRE-change count).
      let afterCount = 0;
      // The inversion over the VISIBLE universe (filtered-out members no longer join the inversion — the selection always stays a subset of what the table shows).
      write((prev) => {
        const visible = FilteredFiles(prev.files, prev.groups, prev.filter);
        const universe = new Set(visible);
        const inverted = new Set<number>();
        universe.forEach((idx) => {
          // A keeper-marked member stays OUT of the inversion (the keeper protection every bulk select carries — the old inversion re-selected every tick-marked row).
          if (!prev.selected.has(idx) && !prev.keepers.has(idx)) {
            inverted.add(idx);
          }
        });
        afterCount = inverted.size;
        return { ...prev, selected: inverted, undoStack: [...prev.undoStack.slice(-9), { Selected: prev.selected, Keepers: prev.keepers }] };
      });
      toast(`${afterCount.toLocaleString()} members selected by the inversion.`, "info", "Inverted", { Label: "Undo", Run: () => write((prev) => ({ ...prev, selected: before, keepers: beforeKeepers, undoStack: prev.undoStack.slice(0, undoDepth) })) });
    },
    ClearSelection() {
      // The mid-scan guard (the same race the inversion carries).
      if (!guardScanIdle("selection clear")) {
        return;
      }
      // The prior selection AND keeper marks (the clear is reversible from the toast — an accidental clear loses nothing; the keeper marks clear WITH the selection now, the old clear left every tick behind).
      const before = new Set(read().selected);
      const beforeKeepers = new Set(read().keepers);
      const undoDepth = read().undoStack.length;
      // Nothing to clear: no state changes and NO undo entry (the old path pushed a no-op snapshot the next Ctrl+Z silently consumed).
      if (before.size === 0 && beforeKeepers.size === 0) {
        return;
      }
      // The clear (selection + keeper marks + the range anchor).
      write((prev) => ({ ...prev, selected: new Set(), keepers: new Set(), rangeAnchor: null, undoStack: [...prev.undoStack.slice(-9), { Selected: prev.selected, Keepers: prev.keepers }] }));
      {
        const parts = [before.size > 0 ? `${before.size.toLocaleString()} selected member${before.size === 1 ? "" : "s"}` : "", beforeKeepers.size > 0 ? `${beforeKeepers.size.toLocaleString()} keeper mark${beforeKeepers.size === 1 ? "" : "s"}` : ""].filter(Boolean);
        toast(`Cleared ${parts.join(" and ")}.`, "info", "Cleared", { Label: "Undo", Run: () => write((prev) => ({ ...prev, selected: before, keepers: beforeKeepers, undoStack: prev.undoStack.slice(0, undoDepth) })) });
      }
    },
    SelectAll() {
      // The mid-scan guard (the same race the inversion carries).
      if (!guardScanIdle("select-all")) {
        return;
      }
      // The prior selection AND keeper marks (captured BEFORE the write — the undo toast reverts both) plus the undo-stack depth (the chip truncates to its own entry).
      const before = new Set(read().selected);
      const beforeKeepers = new Set(read().keepers);
      const undoDepth = read().undoStack.length;
      // The counts computed from the same pure derivations the write uses (read() lags one render behind write() — the old toast printed the PRE-change count).
      let afterCount = 0;
      let keptCount = 0;
      // The ProtectFolder guard: the strategy keeps NOTHING without its folder (an un-rooted select-all would select every member INCLUDING the copies the user means to shield).
      const defaultStrategy = read().settings.behavior.defaultStrategy;
      const defaultStrategySepAt = defaultStrategy.indexOf("::");
      const [plainId, protectRoot] = defaultStrategySepAt >= 0 ? [defaultStrategy.slice(0, defaultStrategySepAt), defaultStrategy.slice(defaultStrategySepAt + 2)] : [defaultStrategy, ""];
      if (plainId === "ProtectFolder" && !protectRoot) {
        toast("The Protect-folder strategy needs its folder first — open the strategies dialog and pick the folder to shield.", "warning", "Protect-folder unarmed");
        return;
      }
      // The strategy-aware full select: every VISIBLE member EXCEPT the active strategy's keeper
      // per group and every manual keeper mark ("select all but one") — filtered-out members
      // never join, and a keeper-marked file is never selected. The strategy's picks ALSO land as
      // keeper marks (the tick column shows them — the user expects the keep step to be visible,
      // not implied): the tick/cross model renders every group's outcome at once.
      write((prev) => {
        const visible = new Set(FilteredFiles(prev.files, prev.groups, prev.filter));
        const candidates = SelectionOps.AllButKeepers(prev.files, prev.groups, prev.settings.behavior.defaultStrategy, prev.keepers);
        const keepers = new Set(prev.keepers);
        prev.groups.forEach((group) => {
          // The strategy keepers for this group (the same KeepersFor the apply uses — folder-aware strategies keep several).
          Selector.KeepersFor(group, prev.files, plainId, protectRoot ?? "").forEach((idx) => {
            keepers.add(idx);
          });
        });
        const selected = new Set<number>();
        // A keeper tick NEVER overlaps a cross (the old filter missed the keepers set, so a
        // group with hand-marked keepers — where AllButKeepers deliberately re-selects the
        // strategy keeper — left that member in BOTH sets: the toast's "N keepers ticked
        // (protected)" was false and the disposition still moved a ticked file).
        candidates.forEach((idx) => {
          if (visible.has(idx) && !keepers.has(idx)) {
            selected.add(idx);
          }
        });
        afterCount = selected.size;
        keptCount = keepers.size;
        return { ...prev, keepers, selected, undoStack: [...prev.undoStack.slice(-9), { Selected: prev.selected, Keepers: prev.keepers }] };
      });
      toast(`${afterCount.toLocaleString()} members selected for disposal · ${keptCount.toLocaleString()} keepers ticked (protected).`, "info", "Select all but keepers", { Label: "Undo", Run: () => write((prev) => ({ ...prev, selected: before, keepers: beforeKeepers, undoStack: prev.undoStack.slice(0, undoDepth) })) });
    },
    SelectByPattern(pattern) {
      // The mid-scan guard (the same race the inversion carries).
      if (!guardScanIdle("pattern selection")) {
        return;
      }
      // The pattern select (the keeper-safe contract: pattern operations NEVER select a keeper-marked path — the marks win over every pattern). The skipped count is captured inside the updater and the toast fires AFTER the write (a side effect inside a state updater double-fires under StrictMode).
      let skippedCount = 0;
      let matchedCount = 0;
      write((prev) => {
        const matched = SelectionOps.ByPattern(prev.files, prev.groups, pattern);
        const keepers = prev.keepers;
        const selected = new Set([...matched].filter((idx) => !keepers.has(idx)));
        skippedCount = matched.size - selected.size;
        matchedCount = selected.size;
        return { ...prev, selected, undoStack: [...prev.undoStack.slice(-9), { Selected: prev.selected, Keepers: prev.keepers }] };
      });
      toast(`${matchedCount.toLocaleString()} member${matchedCount === 1 ? "" : "s"} matched the pattern.`, "info", "Pattern selected");
      if (skippedCount > 0) {
        toast(`The pattern matched ${skippedCount.toLocaleString()} keeper-marked file${skippedCount === 1 ? "" : "s"} — the keepers stay unselected.`, "info", "Keepers protected");
      }
    },
    SelectCopyish() {
      // The mid-scan guard (the same race the inversion carries).
      if (!guardScanIdle("copy-ish selection")) {
        return;
      }
      // The copy-ish select (the same keeper-safe contract — the toast fires AFTER the write, never inside the updater).
      let skippedCount = 0;
      let matchedCount = 0;
      write((prev) => {
        const matched = SelectionOps.Copyish(prev.files, prev.groups);
        const keepers = prev.keepers;
        const selected = new Set([...matched].filter((idx) => !keepers.has(idx)));
        skippedCount = matched.size - selected.size;
        matchedCount = selected.size;
        return { ...prev, selected, undoStack: [...prev.undoStack.slice(-9), { Selected: prev.selected, Keepers: prev.keepers }] };
      });
      toast(`${matchedCount.toLocaleString()} copy-ish member${matchedCount === 1 ? "" : "s"} selected.`, "info", "Copy-ish selected");
      if (skippedCount > 0) {
        toast(`Skipped ${skippedCount.toLocaleString()} keeper-marked file${skippedCount === 1 ? "" : "s"} (the keepers stay unselected).`, "info", "Keepers protected");
      }
    },
    SelectGroupMembers(groupIdx) {
      // The mid-scan guard (the same race every selection path carries).
      if (!guardScanIdle("group bulk select")) {
        return;
      }
      // The unified per-group bulk select — the SINGLE source every surface dispatches (the table's group-head context menu, the cards' header Select button and its context menu, the biggest-wins board, the gallery): every FILTER-VISIBLE member of the group except hand-marked keepers, in ONE state write. The shape differences the per-surface loops once carried (the cards ticked their visibleMembers, the table re-filtered group.Members through its own PassesFilter copy, the wins board walked a third loop) selected different sets per surface; this action is the one contract now. The RANGE ANCHOR is deliberately untouched (a bulk select is not a click — Shift+Arrow keeps extending from wherever the user's last click landed instead of an invisible last-looped member).
      let addedCount = 0;
      let keptCount = 0;
      write((prev) => {
        const group = prev.groups[groupIdx];
        if (!group) {
          return prev;
        }
        const visible = new Set(FilteredFiles(prev.files, prev.groups, prev.filter));
        const selected = new Set(prev.selected);
        group.Members.forEach((idx) => {
          if (visible.has(idx) && !selected.has(idx) && !prev.keepers.has(idx)) {
            selected.add(idx);
            addedCount += 1;
          }
        });
        keptCount = group.Members.filter((idx) => prev.keepers.has(idx)).length;
        if (addedCount === 0) {
          return prev;
        }
        return { ...prev, selected, undoStack: [...prev.undoStack.slice(-9), { Selected: prev.selected, Keepers: prev.keepers }] };
      });
      if (addedCount > 0) {
        toast(`${addedCount.toLocaleString()} member${addedCount === 1 ? "" : "s"} selected${keptCount > 0 ? ` · ${keptCount.toLocaleString()} keeper${keptCount === 1 ? "" : "s"} protected` : ""}.`, "info", "Group selected");
      } else {
        toast(`Every visible member of this group is already selected or keeper-marked.`, "info", "Nothing to select");
      }
    },
    ToggleMember(idx) {
      // The mid-scan guard (a mid-scan tick lands on files the completion write replaces).
      if (!guardScanIdle("selection tick")) {
        return;
      }
      // The member toggle (the undo stack records bulk operations only — single toggles stay cheap).
      write((prev) => {
        // The keeper guard (a manually-marked keeper is protected from EVERY selection path — the bulk selects all filter keepers; the single tick and the context menu's "Select this file" must not be the holes that let a keeper get disposed).
        if (prev.keepers.has(idx)) {
          return prev;
        }
        const selected = new Set(prev.selected);
        if (selected.has(idx)) {
          selected.delete(idx);
        } else {
          selected.add(idx);
        }
        return { ...prev, selected, rangeAnchor: idx };
      });
    },
    ExtendSelection(toIdx, anchor) {
      // The mid-scan guard (the same race the tick carries).
      if (!guardScanIdle("range selection")) {
        return;
      }
      // The Shift+Arrow / Shift+click range extend (the visible-universe gate keeps hidden rows out of the range).
      write((prev) => {
        const visible = FilteredFiles(prev.files, prev.groups, prev.filter);
        const ordered = [...visible].sort((a, b) => a - b);
        const from = anchor ?? prev.rangeAnchor ?? toIdx;
        const posFrom = ordered.indexOf(from);
        const posTo = ordered.indexOf(toIdx);
        if (posFrom === -1 || posTo === -1) {
          const selected = new Set(prev.selected);
          selected.add(toIdx);
          return { ...prev, selected, rangeAnchor: toIdx };
        }
        const [lo, hi] = posFrom < posTo ? [posFrom, posTo] : [posTo, posFrom];
        const selected = new Set(prev.selected);
        for (let i = lo; i <= hi; i += 1) {
          // The keeper guard (a range extend crosses every visible row between anchor and cursor — the keeper-marked ones stay protected, the same contract the bulk selects carry).
          if (!prev.keepers.has(ordered[i])) {
            selected.add(ordered[i]);
          }
        }
        return { ...prev, selected };
      });
    },
    SetRangeAnchor(idx) {
      write((prev) => ({ ...prev, rangeAnchor: idx }));
    },
    ToggleGroup(groupIdx) {
      // The group expand/collapse.
      write((prev) => {
        const expanded = new Set(prev.expanded);
        if (expanded.has(groupIdx)) {
          expanded.delete(groupIdx);
        } else {
          expanded.add(groupIdx);
        }
        return { ...prev, expanded };
      });
    },
    MarkKeeper(idx) {
      // The mid-scan guard (a keeper mark mid-scan is exactly the mutation the completion write silently drops).
      if (!guardScanIdle("keeper mark")) {
        return;
      }
      // The manual keeper mark.
      write((prev) => {
        const keepers = new Set(prev.keepers);
        if (keepers.has(idx)) {
          keepers.delete(idx);
        } else {
          keepers.add(idx);
          // A keeper is never selected: the mark wins over the row's checkbox.
          const selected = new Set(prev.selected);
          selected.delete(idx);
          return { ...prev, keepers, selected };
        }
        return { ...prev, keepers };
      });
    },
    PinGroupKeeper(groupIdx, strategyId) {
      // The mid-scan guard (the same race the manual keeper mark carries).
      if (!guardScanIdle("keeper pin")) {
        return;
      }
      // The preview pin: mark this group's strategy keepers WITHOUT applying the whole strategy (the preview card's one-click pin — the FULL KeepersFor set, so the folder-aware strategies pin every keeper they would keep, not just Members[0]).
      write((prev) => {
        const group = prev.groups.find((entry) => entry.GroupIdx === groupIdx);
        if (!group) {
          return prev;
        }
        // The protect-root split (the previewed "ProtectFolder::folder" form carries its root — the old pin ignored it and protected nothing).
        const strategyIdSepAt = strategyId.indexOf("::");
        const plainId = strategyIdSepAt >= 0 ? strategyId.slice(0, strategyIdSepAt) : strategyId;
        const protectRoot = strategyIdSepAt >= 0 ? strategyId.slice(strategyIdSepAt + 2) : "";
        const keepersForGroup = Selector.KeepersFor(group, prev.files, plainId, protectRoot ?? "");
        if (keepersForGroup.size === 0) {
          return prev;
        }
        const keepers = new Set(prev.keepers);
        const selected = new Set(prev.selected);
        // The toggle: a full pin un-pins (a repeat click clears the marks it made).
        const allPinned = [...keepersForGroup].every((idx) => keepers.has(idx));
        keepersForGroup.forEach((idx) => {
          if (allPinned) {
            keepers.delete(idx);
          } else {
            keepers.add(idx);
            // A keeper is never selected: the mark wins over the row's cross.
            selected.delete(idx);
          }
        });
        return { ...prev, keepers, selected };
      });
    },
    UpdateFilter(patch) {
      // The filter patch.
      write((prev) => ({ ...prev, filter: { ...prev.filter, ...patch } }));
    },
    ResetFilter() {
      // The filter reset.
      write((prev) => ({ ...prev, filter: EmptyFilter(), scoreFloor: 0 }));
    },
    ToggleGrouped() {
      // The view mode toggle.
      write((prev) => ({ ...prev, grouped: !prev.grouped }));
    },
    SetResultsView(mode) {
      // The results surface switch (persisted; the View menu, the command palette and the ribbon switcher all land here — the five surfaces stay one state, not a component-local memory the rest of the IDE cannot see).
      write((prev) => (prev.viewMode === mode ? prev : { ...prev, viewMode: mode }));
      try {
        localStorage.setItem(LAYOUT_KEYS.resultsView, mode);
      } catch {
        // Storage unavailable — the pick stays session-only.
      }
    },
    UpdateSettings(patch) {
      // The theme-coherence rule: a palette carries its own family (light or dark), so picking a theme ALSO switches the mode to its family, switching the mode re-points a mismatched palette to the family's default, and the system mode adopts the OS family. The two settings can never disagree again — a dark palette rendered without the dark class (or the reverse) was the half-styled theme state the pickers could produce.
      const coerced = { ...patch };
      if (coerced.themeId && !coerced.themeMode) {
        const family = ThemeFamilyOf(coerced.themeId);
        if (read().settings.themeMode !== family) {
          coerced.themeMode = family;
        }
      }
      if (coerced.themeMode === "light" || coerced.themeMode === "dark") {
        if (ThemeFamilyOf(coerced.themeId ?? read().settings.themeId) !== coerced.themeMode) {
          coerced.themeId = DefaultThemeForFamily(coerced.themeMode === "dark");
        }
      } else if (coerced.themeMode === "system") {
        const osDark = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
        if (ThemeFamilyOf(coerced.themeId ?? read().settings.themeId) !== (osDark ? "dark" : "light")) {
          coerced.themeId = DefaultThemeForFamily(osDark);
        }
      }
      patch = coerced;
      // The settings patch (live apply + instant persist — the write happens OUTSIDE the reducer:
      // React 18 StrictMode double-invokes reducers, and a write inside ran twice).
      const settings = { ...read().settings, ...patch } as Settings;
      if (!SaveSettings(settings)) {
        toast("The settings change could not be persisted (storage full or unavailable) — it applies for this session only.", "warning", "Settings not saved");
      }
      // The explicit-strategy mark: choosing a default strategy yourself silences the post-scan suggestion bar (the shipped default keeps the heuristic offer alive).
      if (patch.behavior && patch.behavior.defaultStrategy) {
        try {
          localStorage.setItem("dupexam.strategy.chosen", "1");
        } catch {
          // Storage unavailable — the heuristic offer stays session-only.
        }
      }
      write((prev) => ({ ...prev, settings }));
    },
    ResetSettingsAll() {
      // The full reset (the defaults re-apply through the settings effect — the document re-serializes immediately, no stale-theme flash; the write failure toasts). The custom theme drops with the rest: "Reset every setting" covers it.
      const settings = ResetSettings();
      ClearCustomTheme();
      try {
        localStorage.removeItem("dupexam.strategy.chosen");
      } catch {
        // Storage unavailable — the flag is session-only anyway.
      }
      if (!SaveSettings(settings)) {
        toast("The store key could not be cleared (storage unavailable) — the reset applies for this session only.", "warning", "Reset partial");
      }
      write((prev) => ({ ...prev, settings }));
    },
    ImportSettingsText(text) {
      // The import (validated + version-checked; the warning surfaces, ).
      const outcome = ImportSettingsChecked(text);
      if (outcome.Settings) {
        if (!SaveSettings(outcome.Settings)) {
          toast("Settings imported, but the persist failed (storage full) — they apply for this session only.", "warning", "Import partial");
        }
        if (outcome.Warning) {
          toast(outcome.Warning, "warning", "Import version");
        }
        const imported = outcome.Settings;
        write((prev) => ({ ...prev, settings: imported as Settings }));
        return true;
      }
      return false;
    },
    ExportSettingsText() {
      // The export.
      return ExportSettings(read().settings);
    },
    OpenPalette() {
      write((prev) => ({ ...prev, paletteOpen: true }));
    },
    ClosePalette() {
      write((prev) => ({ ...prev, paletteOpen: false }));
    },
    TogglePalette() {
      write((prev) => ({ ...prev, paletteOpen: !prev.paletteOpen }));
    },
    OpenSettings(rowKey) {
      write((prev) => ({ ...prev, settingsOpen: true, settingsTarget: rowKey ?? prev.settingsTarget }));
    },
    ClearSettingsTarget() {
      write((prev) => ({ ...prev, settingsTarget: null }));
    },
    CloseSettings() {
      write((prev) => ({ ...prev, settingsOpen: false }));
    },
    ToggleSettings() {
      write((prev) => ({ ...prev, settingsOpen: !prev.settingsOpen }));
    },
    OpenAux(dialog) {
      // One auxiliary dialog at a time (the merged-panel contract).
      write((prev) => ({ ...prev, aux: dialog }));
    },
    CloseAux() {
      write((prev) => ({ ...prev, aux: null }));
    },
    ToggleAux(dialog) {
      write((prev) => ({ ...prev, aux: prev.aux === dialog ? null : dialog }));
    },
    OpenWizard(kind) {
      // The stale-tree gate: a restore, an organization or an earlier disposition moved files since this scan completed, so the selected rows may point at files that no longer sit where the scan saw them. Every disposition path (toolbar, context menu, the overview) opens through here, so ONE modal guards them all: proceed anyway, or go re-scan first. A non-stale board, an in-flight scan (the results are the previous scan's, already locked away) or an empty selection passes straight through.
      const state = read();
      const stale = state.scan.Phase === "done" && state.resultsVersion !== null && state.resultsVersion !== state.treeVersion && state.groups.length > 0 && state.selected.size > 0;
      if (!stale) {
        write((prev) => ({ ...prev, wizard: kind }));
        return;
      }
      void import("@/components/dupexam/dialog-host").then(({ GetModalApi }) => GetModalApi().Confirm(
        "The results are out of date — proceed anyway?",
        "The tree changed after this scan: a restore, an organization or a disposition moved files, so some of the selected rows may point at files that already moved away. Acting on them can move, trash or delete the wrong files.\n\nRe-scan first for a trustworthy board, or proceed anyway (the wizard still checks each file before it acts).",
        { destructive: true, confirmLabel: "Proceed anyway", cancelLabel: "Re-scan first" },
      )).then((confirmed) => {
        if (confirmed) {
          write((prev) => ({ ...prev, wizard: kind }));
          toast("Proceeding on the stale board — each file is still checked before it moves.", "warning", "Acting on stale results");
        } else {
          actions.SetTab("scan");
          toast("Re-scan the roots first — the fresh board replaces the out-of-date rows.", "info", "Back to the scan");
        }
      });
    },
    CloseWizard() {
      write((prev) => ({ ...prev, wizard: null }));
    },
    ToggleBottom() {
      // The next value (computed OUTSIDE the updater — the localStorage write inside a state updater ran twice under StrictMode).
      const next = !read().bottomOpen;
      write((prev) => ({ ...prev, bottomOpen: next }));
      try {
        localStorage.setItem(LAYOUT_KEYS.bottomOpen, next ? "open" : "closed");
      } catch {
        // Storage unavailable — session-only state.
      }
    },
    SetBottomOpen(open) {
      // The explicit set + persist (the shell's mount restore).
      write((prev) => (prev.bottomOpen === open ? prev : { ...prev, bottomOpen: open }));
      try {
        localStorage.setItem(LAYOUT_KEYS.bottomOpen, open ? "open" : "closed");
      } catch {
        // Storage unavailable — session-only state.
      }
    },
    ToggleSidebar() {
      write((prev) => ({ ...prev, sidebarOpen: !prev.sidebarOpen }));
    },
    Toast: toast,
    DismissToast(id) {
      // The toast dismiss.
      write((prev) => ({ ...prev, toasts: prev.toasts.filter((entry) => entry.Id !== id) }));
    },
    ExtendToast(id) {
      // The pause-on-hover RESUME (the old sweep only skipped hovered cards — a card that expired while hovered dismissed the instant the cursor left, exactly the instant-disappearance the pause exists to avoid; leaving the card now restarts its full clock).
      write((prev) => ({ ...prev, toasts: prev.toasts.map((entry) => (entry.Id === id ? { ...entry, ExpiresAt: Date.now() + ToastDurationMs(prev.settings.ui.toastDuration) } : entry)) }));
    },
    async ExecuteMove(destination, structureMode, conflictPolicy, options) {
      // The mid-scan guard (a disposition races the runner's own files/groups writes — the post-run prune would splice a tree the scan is still building).
      if (!guardScanIdle("move")) {
        return;
      }
      // The selected records.
      const records = read().files.filter((_, idx) => read().selected.has(idx));
      // The desktop native destination — the wizard's native picker resolved an absolute path (the object form marks it; the executor's native branch reads the path pair).
      const nativeDestination = destination !== null && typeof destination === "object" && "NativePath" in (destination as Record<string, unknown>) ? (destination as unknown as { NativePath: string; NativeName: string }) : null;
      if (nativeDestination) {
        // The move disposition over the OS paths (the dry-run passes through: the executor renders the destination paths and moves nothing).
        // The destination handle is honestly null on the native branch (the double cast used to switch the type system off exactly where a real mismatch existed — the executor's Destination field is nullable now).
        const outcome = await Executor.ExecuteMove({ Records: records, Destination: null, DestinationPath: nativeDestination.NativePath, DestinationName: nativeDestination.NativeName, StructureMode: structureMode, ConflictPolicy: conflictPolicy, Roots: read().roots, ChunkBytes: read().settings.performance.hashChunk, DryRun: options?.DryRun, OnProgress: options?.OnProgress, ShouldCancel: options?.ShouldCancel });
        if (options?.DryRun) {
          const lines = outcome.DryRunLines ?? [];
          toast(`The dry run rendered ${lines.length.toLocaleString()} destination paths — nothing was moved.`, "info", "Dry run complete");
          Logger.Info("Move dry run complete", `${lines.length} paths`);
          return;
        }
        // The skip line (deliberate non-actions — changed-since-scan, name conflicts — never read as failures; the toast once reported "57 failed" for an operation where every non-move was a skip). The REASON BREAKDOWN names which kind dominated: an all-vanished board means the results were stale (an earlier disposition already took every file — the honest answer is "re-scan", not a silent zero).
        // A REFUSAL ran nothing (the manifest could not be written before the first byte moved) — the toast names the executor's own Reason instead of claiming failed files and log lines that do not exist.
        if (outcome.Reason) {
          toast(outcome.Reason, "danger", "Move refused");
        } else {
        write((prev) => {
          // The moved files AND the vanished-source skips leave the results (a vanished row can never be moved again — leaving it selected invites the repeat-click loop where every retry reports "0 moved, N skipped").
          const patch = PruneDisposedRecords(prev, new Set([...outcome.SucceededPaths, ...(outcome.VanishedPaths ?? [])]));
          // A settled native move changed the tree — the epoch bumps with the prune (the organizer session and any later results compare against it). A vanished-only board ALSO bumps it: the tree changed under the results (an earlier disposition took the files), the banner is the honest answer.
          return patch ? { ...prev, ...patch, treeVersion: prev.treeVersion + ((outcome.Succeeded > 0 || (outcome.VanishedPaths?.length ?? 0) > 0) ? 1 : 0) } : { ...prev, treeVersion: prev.treeVersion + ((outcome.Succeeded > 0 || (outcome.VanishedPaths?.length ?? 0) > 0) ? 1 : 0) };
        });
        // The retry snapshot lands AFTER the prune write (the still-selected rows are then exactly the not-done ones) and arms the toast's Retry action with the same destination, structure and policy.
        const retryAction = RememberFailedDisposition("move", { Destination: nativeDestination, StructureMode: structureMode, ConflictPolicy: conflictPolicy }, outcome.Failed);
        // The changed-source note: those files MOVED — their current bytes landed, with a fresh size + SHA-256 in the manifest (never a silent mismatch).
        const freshBytesNote = (outcome.MovedChanged ?? 0) > 0 ? ` — ${(outcome.MovedChanged ?? 0).toLocaleString()} moved with fresh bytes (changed since the scan, re-verified at move time)` : "";
        const skipNote = outcome.Skipped > 0 ? `, ${outcome.Skipped.toLocaleString()} skipped${SkipReasonLine(outcome.SkipReasons, outcome.Skipped)}` : "";
        if (!outcome.ManifestOk) {
          toast(`Moved ${outcome.Succeeded.toLocaleString()} files${skipNote} (${outcome.Failed.toLocaleString()} failed), but the recovery manifest could NOT be written into “${nativeDestination.NativeName}” (permission) — the per-file log lines are the only record of this move.`, "warning", "Manifest write failed", retryAction);
        } else {
          toast(`Moved ${outcome.Succeeded.toLocaleString()} files${skipNote} (${outcome.Failed.toLocaleString()} failed)${freshBytesNote}${outcome.Cancelled ? " — CANCELLED partway" : ""} — recovery manifest ${outcome.OpId}.recovery written into “${nativeDestination.NativeName}” (the folders are remembered in it). The not-done rows stay selected — the retry button re-runs them.`, outcome.Failed || outcome.Cancelled ? "warning" : "success", "Move complete", retryAction);
        }
        }
        await deps.ScanLifecycle.RefreshOperations();
        write((prev) => ({ ...prev, wizard: null }));
        return;
      }
      // The Firefox/Safari degradation: no FS API means no writable destination — export copies + the manifest instead. A DRY RUN never runs the export (a dry run touches NOTHING — not even a downloads file; the report below replaces the disposition).
      if (!HasFsApi()) {
        if (options?.DryRun) {
          toast(`The dry run would export ${records.length.toLocaleString()} file copies + the recovery manifest to your downloads on this browser — nothing was exported. Uncheck Dry run to run the real export.`, "info", "Dry run complete");
          return;
        }
        const outcome = await Executor.ExecuteCopyExport({ Records: records, Roots: read().roots, Kind: "MoveToFolder", Label: "move export", Deflate: read().settings.scan.zipDeflate, SidecarSha256: true });
        toast(`No File System Access API in this browser — exported ${outcome.Succeeded.toLocaleString()} file copies + the ${outcome.OpId}.recovery manifest to your downloads. The source folder was NOT modified.`, outcome.Failed ? "warning" : "info", "Move exported (not executed)", outcome.RetrySidecar ? { Label: "Retry sidecar download", Run: () => { outcome.RetrySidecar?.(); toast("The checksum sidecar download was re-requested — the SHA-256 is also in the operation record.", "info", "Sidecar retried"); } } : undefined);
        await deps.ScanLifecycle.RefreshOperations();
        write((prev) => ({ ...prev, wizard: null }));
        return;
      }
      // The move disposition (the dry-run passes through: the executor renders the destination paths and moves nothing) — the handle path (the native pair returned above).
      const handleDestination = destination as FileSystemDirectoryHandle;
      const outcome = await Executor.ExecuteMove({ Records: records, Destination: handleDestination, StructureMode: structureMode, ConflictPolicy: conflictPolicy, Roots: read().roots, ChunkBytes: read().settings.performance.hashChunk, DryRun: options?.DryRun, OnProgress: options?.OnProgress, ShouldCancel: options?.ShouldCancel });
      // The dry-run narration: the report, not a disposition.
      if (options?.DryRun) {
        const lines = outcome.DryRunLines ?? [];
        toast(`The dry run rendered ${lines.length.toLocaleString()} destination paths — nothing was moved.`, "info", "Dry run complete");
        Logger.Info("Move dry run complete", `${lines.length} paths`);
        return;
      }
      // The manifest-miss warning: a failed manifest write never hides behind a success toast — the destination is named either way.
      // A REFUSAL ran nothing — the executor's own Reason is the toast (a refused browser move must not read as "N failed").
      if (outcome.Reason) {
        toast(outcome.Reason, "danger", "Move refused");
        write((prev) => ({ ...prev, wizard: null }));
        return;
      }
      // The results refresh FIRST (the moved files AND the vanished-source skips leave the table — a stale row can never move again), the groups re-splice, the wasted totals recompute — and a settled move (or a vanished-only board) bumps the tree epoch (the organizer session compares against it).
      write((prev) => {
        const patch = PruneDisposedRecords(prev, new Set([...outcome.SucceededPaths, ...(outcome.VanishedPaths ?? [])]));
        return patch ? { ...prev, ...patch, treeVersion: prev.treeVersion + ((outcome.Succeeded > 0 || (outcome.VanishedPaths?.length ?? 0) > 0) ? 1 : 0) } : { ...prev, treeVersion: prev.treeVersion + ((outcome.Succeeded > 0 || (outcome.VanishedPaths?.length ?? 0) > 0) ? 1 : 0) };
      });
      // The retry snapshot (the still-selected rows are exactly the not-done ones — the toast's Retry re-runs them with the same destination, structure and policy).
      const retryAction = RememberFailedDisposition("move", { Destination: handleDestination, StructureMode: structureMode, ConflictPolicy: conflictPolicy }, outcome.Failed);
      // The skip line (the same honest counts the native toast carries, with the reason breakdown) + the changed-source note (those files MOVED their current bytes).
      const freshBytesNote = (outcome.MovedChanged ?? 0) > 0 ? ` — ${(outcome.MovedChanged ?? 0).toLocaleString()} moved with fresh bytes (changed since the scan, re-verified at move time)` : "";
      const skipNote = outcome.Skipped > 0 ? `, ${outcome.Skipped.toLocaleString()} skipped${SkipReasonLine(outcome.SkipReasons, outcome.Skipped)}` : "";
      if (!outcome.ManifestOk) {
        toast(`Moved ${outcome.Succeeded.toLocaleString()} files${skipNote} (${outcome.Failed.toLocaleString()} failed), but the recovery manifest could NOT be written into “${handleDestination.name}” (quota or permission) — the per-file log lines are the only record of this move.`, "warning", "Manifest write failed", retryAction);
      } else {
        toast(`Moved ${outcome.Succeeded.toLocaleString()} files${skipNote} (${outcome.Failed.toLocaleString()} failed)${freshBytesNote}${outcome.Cancelled ? " — CANCELLED partway" : ""} — recovery manifest ${outcome.OpId}.recovery written into “${handleDestination.name}”. The not-done rows stay selected — the retry button re-runs them.`, outcome.Failed || outcome.Cancelled ? "warning" : "success", "Move complete", retryAction);
      }
      await deps.ScanLifecycle.RefreshOperations();
      write((prev) => ({ ...prev, wizard: null }));
    },
    async ExecuteTrash(trashRoot, options) {
      // The mid-scan guard (the same race the move carries).
      if (!guardScanIdle("trash")) {
        return;
      }
      // The selected records.
      const records = read().files.filter((_, idx) => read().selected.has(idx));
      // The Firefox/Safari degradation: no FS API means no writable trash root — export copies + the manifest instead. A DRY RUN never runs the export (the same no-side-effects contract the move path carries).
      if (!HasFsApi()) {
        if (options?.DryRun) {
          toast(`The dry run would export ${records.length.toLocaleString()} file copies + the recovery manifest to your downloads on this browser — nothing was exported. Uncheck Dry run to run the real export.`, "info", "Dry run complete");
          return;
        }
        const outcome = await Executor.ExecuteCopyExport({ Records: records, Roots: read().roots, Kind: "Trash", Label: "trash export", Deflate: read().settings.scan.zipDeflate, SidecarSha256: true });
        toast(`No File System Access API in this browser — exported ${outcome.Succeeded.toLocaleString()} file copies + the ${outcome.OpId}.recovery manifest to your downloads. The source folder was NOT modified.`, outcome.Failed ? "warning" : "info", "Trash exported (not executed)", outcome.RetrySidecar ? { Label: "Retry sidecar download", Run: () => { outcome.RetrySidecar?.(); toast("The checksum sidecar download was re-requested — the SHA-256 is also in the operation record.", "info", "Sidecar retried"); } } : undefined);
        await deps.ScanLifecycle.RefreshOperations();
        write((prev) => ({ ...prev, wizard: null }));
        return;
      }
      // The trash disposition (the OS trash first when the desktop bridge exists; the .dupexam-trash folder otherwise).
      const outcome = await Executor.ExecuteTrash({ Records: records, TrashRoot: trashRoot, Roots: read().roots, ChunkBytes: read().settings.performance.hashChunk, DryRun: options?.DryRun, OnProgress: options?.OnProgress, ShouldCancel: options?.ShouldCancel });
      if (options?.DryRun) {
        const lines = outcome.DryRunLines ?? [];
        toast(`The dry run rendered ${lines.length.toLocaleString()} trash destinations — nothing was moved.`, "info", "Dry run complete");
        return;
      }
      // The results refresh FIRST: the trashed files leave the table — and a settled trash bumps the tree epoch. The vanished rows prune TOO (the executor's own contract: a vanished source is a stale row an earlier disposition already took — leaving it selectable re-disposes a dead path on every retry).
      write((prev) => {
        const patch = PruneDisposedRecords(prev, new Set([...outcome.SucceededPaths, ...(outcome.VanishedPaths ?? [])]));
        return patch ? { ...prev, ...patch, treeVersion: prev.treeVersion + ((outcome.Succeeded > 0 || (outcome.VanishedPaths?.length ?? 0) > 0) ? 1 : 0) } : { ...prev, treeVersion: prev.treeVersion + ((outcome.Succeeded > 0 || (outcome.VanishedPaths?.length ?? 0) > 0) ? 1 : 0) };
      });
      // The retry snapshot (the still-selected rows are exactly the not-done ones — the toast's Retry re-runs them over the same trash destination).
      const retryAction = RememberFailedDisposition("trash", { TrashRoot: trashRoot }, outcome.Failed);
      toast(`Trashed ${outcome.Succeeded.toLocaleString()} files (${outcome.Failed.toLocaleString()} failed${outcome.Skipped > 0 ? `, ${outcome.Skipped.toLocaleString()} skipped` : ""})${outcome.Cancelled ? " — CANCELLED partway" : ""} — recovery is NOT possible from trash. The not-done rows stay selected — the retry button re-runs them.`, outcome.Failed || outcome.Cancelled ? "warning" : "success", "Trash complete", retryAction);
      await deps.ScanLifecycle.RefreshOperations();
      write((prev) => ({ ...prev, wizard: null }));
    },
    async ExecuteDelete(options) {
      // The mid-scan guard (the same race the move carries).
      if (!guardScanIdle("delete")) {
        return;
      }
      // The Firefox/Safari degradation: deletion is impossible without writable handles — refuse with the reason (no silent no-op).
      if (!HasFsApi()) {
        toast("Delete needs the File System Access API (a Chromium browser) — this Firefox/Safari session cannot remove files from disk. Use Move instead: it exports copies + a manifest here.", "warning", "Delete unavailable");
        return;
      }
      // The delete disposition.
      const records = read().files.filter((_, idx) => read().selected.has(idx));
      const outcome = await Executor.ExecuteDelete({ Records: records, Roots: read().roots, DryRun: options?.DryRun, Secure: options?.Secure, OnProgress: options?.OnProgress, ShouldCancel: options?.ShouldCancel });
      if (options?.DryRun) {
        const lines = outcome.DryRunLines ?? [];
        toast(`The dry run rendered ${lines.length.toLocaleString()} permanent removals — nothing was deleted.`, "info", "Dry run complete");
        return;
      }
      // The results refresh FIRST: the deleted files leave the table — and a settled delete bumps the tree epoch. The vanished rows prune TOO (the same stale-row contract the move and trash carry).
      write((prev) => {
        const patch = PruneDisposedRecords(prev, new Set([...outcome.SucceededPaths, ...(outcome.VanishedPaths ?? [])]));
        return patch ? { ...prev, ...patch, treeVersion: prev.treeVersion + ((outcome.Succeeded > 0 || (outcome.VanishedPaths?.length ?? 0) > 0) ? 1 : 0) } : { ...prev, treeVersion: prev.treeVersion + ((outcome.Succeeded > 0 || (outcome.VanishedPaths?.length ?? 0) > 0) ? 1 : 0) };
      });
      // The retry snapshot (the still-selected rows are exactly the not-done ones — the toast's Retry re-runs the delete, with the secure flag preserved).
      const retryAction = RememberFailedDisposition("delete", { Secure: options?.Secure === true }, outcome.Failed);
      toast(`Deleted ${outcome.Succeeded.toLocaleString()} files (${outcome.Failed.toLocaleString()} failed)${outcome.Cancelled ? " — CANCELLED partway" : ""} — permanent, no recovery. The not-done rows stay selected — the retry button re-runs them.`, outcome.Failed || outcome.Cancelled ? "warning" : "success", "Delete complete", retryAction);
      await deps.ScanLifecycle.RefreshOperations();
      write((prev) => ({ ...prev, wizard: null }));
    },
    RetryFailedDisposition() {
      // The remembered disposition's snapshot (a clean run clears it — there is nothing to retry after a zero-failure disposition).
      const remembered = lastFailedDisposition;
      if (!remembered) {
        toast("No failed disposition to retry — run a move, trash or delete first (a clean one leaves nothing to retry).", "info", "Nothing to retry");
        return;
      }
      // The mid-scan guard (the same race every disposition carries — the retry is a disposition).
      if (!guardScanIdle("retry")) {
        return;
      }
      // The EXACT row set: only the remembered paths that still exist in the results (rows that left the table — restored, re-organized, pruned — can never be re-disposed through it). The selection is REWRITTEN to exactly this set so the retry never touches rows the user selected in the meantime.
      const state = read();
      const pathSet = new Set(remembered.NotDonePaths);
      const liveIdx = new Set<number>();
      state.files.forEach((file, idx) => {
        if (pathSet.has(file.Path)) {
          liveIdx.add(idx);
        }
      });
      if (liveIdx.size === 0) {
        lastFailedDisposition = null;
        toast("None of the not-done rows are still in the results — the table changed under them (a restore, an organization or a rescan). Re-select what you want disposed and run it again.", "warning", "Nothing left to retry");
        return;
      }
      // The selection rewrite + the dispatch (the destination handle, the structure, the policy, the trash root and the secure flag all ride the snapshot — the retry is the SAME disposition, not a fresh guess).
      write((prev) => ({ ...prev, selected: liveIdx, keepers: new Set(), undoStack: [...prev.undoStack.slice(-9), { Selected: prev.selected, Keepers: prev.keepers }] }));
      const missing = remembered.NotDonePaths.length - liveIdx.size;
      toast(`Re-running the ${remembered.Kind} over ${liveIdx.size.toLocaleString()} not-done file${liveIdx.size === 1 ? "" : "s"}${missing > 0 ? ` (${missing.toLocaleString()} left the results and stay out)` : ""} — the same destination and options as before.`, "info", "Retrying the not-done");
      if (remembered.Kind === "move") {
        void actions.ExecuteMove(remembered.Destination as FileSystemDirectoryHandle | { NativePath: string; NativeName: string }, remembered.StructureMode, remembered.ConflictPolicy);
        return;
      }
      if (remembered.Kind === "trash") {
        void actions.ExecuteTrash(remembered.TrashRoot);
        return;
      }
      void actions.ExecuteDelete({ Secure: remembered.Secure });
    },
    LoadRecoveryText(text) {
      // The recovery manifest load — the Restored flag is the primary lock (0 = restorable; 1 = finished forever), with the legacy RestoredAt timestamp honored for manifests written before the flag existed. A finished manifest loads LOCKED with the settle date named; a fresh one unlocks; a different file may legitimately restore again.
      const manifest = RecoveryEngine.LoadText(text);
      if (manifest) {
        const locked = ManifestRestoreLocked(manifest);
        write((prev) => ({ ...prev, recoveryManifest: manifest, aux: "recovery", restoreReport: null, recoveryRestored: locked }));
        toast(locked ? `Recovery file ${manifest.OperationId} loaded — it was already used${manifest.RestoredAt ? ` (its files were put back on ${new Date(manifest.RestoredAt).toLocaleString()})` : ""}, so there is nothing left to recover. The restore buttons stay locked — load a different recovery file to restore again.` : `Recovery file ${manifest.OperationId} loaded (${manifest.Entries.length.toLocaleString()} entries, ready to restore).`, locked ? "warning" : "success", locked ? "Already used" : "Recovery ready");
        return true;
      }
      toast("That file is not a valid DupeXam recovery manifest.", "danger", "Recovery failed");
      return false;
    },
    async RestoreRecovery(rootMap) {
      // The restored lock (the UI disables the buttons; the action refuses too so no path re-risks a finished manifest — the DURABLE RestoredAt stamp locks across sessions, the session flag covers the just-restored case).
      const lockState = read();
      if (lockState.recoveryRestored || ManifestRestoreLocked(lockState.recoveryManifest)) {
        toast("This manifest's restore flag reads 1 — its recovery already ran and every file is back. Load a different recovery file to restore again.", "info", "Recovery already done");
        return;
      }
      // The restore execution.
      const state = read();
      if (!state.recoveryManifest) {
        return;
      }
      // The narrowed manifest local (a const local keeps the non-null type through the write callback — a property access re-widens).
      const manifest = state.recoveryManifest;
      const outcome = await RecoveryEngine.Restore(manifest, rootMap);
      // The failure detail: the first failing lines name the exact reason the restore could not
      // run (a missing grant, a vanished file, a checksum mismatch) — the user sees WHY, not a bare count.
      const failedLines = outcome.Lines.filter((line) => line.startsWith("FAILED")).slice(0, 3);
      const detail = failedLines.length ? ` First failures: ${failedLines.join(" | ")}` : "";
      toast(`Restore queued ${outcome.Succeeded.toLocaleString()} entries (${outcome.Failed.toLocaleString()} failed).${detail}`, outcome.Failed ? "warning" : "success", "Restore");
      Logger.Info("Restore finished", `${outcome.Succeeded.toLocaleString()} succeeded, ${outcome.Failed.toLocaleString()} failed, ${outcome.Lines.length.toLocaleString()} lines`);
      // The per-entry report lands in the dialog (the toast narrates; the report table explains) and a FULLY successful restore LOCKS the buttons — re-restoring a finished manifest only re-risks the files (a partial failure keeps the buttons for the retry).
      const settled = outcome.Failed === 0 && outcome.Succeeded > 0;
      if (settled) {
        // The DURABLE stamp (the IndexedDB record carries RestoredAt forever — a reload or a fresh load of the same file keeps the lock; the in-state manifest object carries it too so the dialog renders the stamped notice immediately; an ORG- prefixed manifest — an organization — also gets its on-disk .recovery stamp through the organizer's own marker).
        let stamped: RecoveryManifest | null = null;
        if (manifest.OperationId.startsWith("ORG-")) {
          const { MarkOrganizeManifestRestored } = await import("@/lib/dupexam/organizer");
          stamped = await MarkOrganizeManifestRestored(manifest.OperationId);
        }
        stamped = stamped ?? (await RecoveryEngine.MarkRestoredInDb(manifest.OperationId));
        // The restore settled: the tree changed (files moved back) — the epoch bumps so the results table and any live organizer session wake their staleness banners.
        write((prev) => ({ ...prev, restoreReport: outcome.Report, recoveryRestored: true, recoveryManifest: stamped ?? { ...manifest, RestoredAt: Date.now(), Restored: 1 } }));
        write((prev) => ({ ...prev, treeVersion: prev.treeVersion + 1 }));
      } else {
        write((prev) => ({ ...prev, restoreReport: outcome.Report }));
      }
      await deps.ScanLifecycle.RefreshOperations();
    },
    async RestoreRecoveryNative(rootPaths, destinationPath) {
      // The restored lock (the same refusal the browser restore carries — the durable stamp included).
      const lockState = read();
      if (lockState.recoveryRestored || ManifestRestoreLocked(lockState.recoveryManifest)) {
        toast("This manifest's restore flag reads 1 — its recovery already ran and every file is back. Load a different recovery file to restore again.", "info", "Recovery already done");
        return;
      }
      // The desktop native restore execution — the remembered folders' absolute paths drive the native-fs bridge (no handle grants at all).
      const state = read();
      if (!state.recoveryManifest) {
        return;
      }
      // The narrowed manifest local (the same const-local contract the browser restore carries).
      const manifest = state.recoveryManifest;
      const outcome = await RecoveryEngine.RestoreNative(manifest, rootPaths, destinationPath);
      // The failure detail (the same first-failures contract the browser restore carries).
      const failedLines = outcome.Lines.filter((line) => line.startsWith("FAILED")).slice(0, 3);
      const detail = failedLines.length ? ` First failures: ${failedLines.join(" | ")}` : "";
      const cleanupLines = outcome.Lines.filter((line) => line.startsWith("Cleanup:"));
      const cleanupNote = cleanupLines.length ? ` ${cleanupLines[0]}` : "";
      toast(`Restore queued ${outcome.Succeeded.toLocaleString()} entries (${outcome.Failed.toLocaleString()} failed).${detail}${cleanupNote}`, outcome.Failed ? "warning" : "success", "Restore");
      Logger.Info("Native restore finished", `${outcome.Succeeded.toLocaleString()} succeeded, ${outcome.Failed.toLocaleString()} failed, ${outcome.Lines.length.toLocaleString()} lines`);
      // The per-entry report lands in the dialog (the toast narrates; the report table explains) and the same full-success DURABLE lock applies.
      const settled = outcome.Failed === 0 && outcome.Succeeded > 0;
      if (settled) {
        // The DURABLE stamp (the IndexedDB record + the in-state manifest object; an ORG- prefixed manifest — an organization — also gets its ON-DISK .recovery stamp through the organizer's own marker, which reloads the real record by id and preserves every organizer field).
        let stamped: RecoveryManifest | null = null;
        if (manifest.OperationId.startsWith("ORG-")) {
          const { MarkOrganizeManifestRestored } = await import("@/lib/dupexam/organizer");
          stamped = await MarkOrganizeManifestRestored(manifest.OperationId);
        }
        stamped = stamped ?? (await RecoveryEngine.MarkRestoredInDb(manifest.OperationId));
        // The native restore settled: the same epoch bump (the tree changed).
        write((prev) => ({ ...prev, restoreReport: outcome.Report, recoveryRestored: true, recoveryManifest: stamped ?? { ...manifest, RestoredAt: Date.now(), Restored: 1 } }));
        write((prev) => ({ ...prev, treeVersion: prev.treeVersion + 1 }));
      } else {
        write((prev) => ({ ...prev, restoreReport: outcome.Report }));
      }
      await deps.ScanLifecycle.RefreshOperations();
    },
    async RefreshOperations() {
      // The operations reload.
      try {
        const operations = await AllRecords<OperationRecord>("Operations");
        write((prev) => ({ ...prev, operations: operations.sort((a, b) => (b.CreatedAt - a.CreatedAt) || (b.OpId < a.OpId ? 1 : b.OpId > a.OpId ? -1 : 0)) }));
      } catch {
        // The storage failure stays silent (the toast surfaces errors).
      }
    },
    ExportOperationsCsv() {
      // The operation-history export (CSV — the audit trail leaves the browser on demand).
      const operations = read().operations;
      if (!operations.length) {
        toast("The operation history is empty — nothing to export.", "info", "Export");
        return;
      }
      const header = "operationId,kind,createdAt,createdAtIso,totalFiles,totalBytes,succeeded,failed,destination";
      const rows = operations.map((operation) => [operation.OpId, operation.Kind, String(operation.CreatedAt), new Date(operation.CreatedAt).toISOString(), String(operation.TotalFiles), String(operation.TotalBytes), String(operation.Succeeded), String(operation.Failed), `"${(operation.Destination || "").replace(/"/g, '""')}"`].join(","));
      DownloadText(`dupexam-operations-${new Date().toISOString().slice(0, 10)}.csv`, [header, ...rows].join("\n"), "text/csv");
      toast(`Exported ${operations.length} operation records as CSV.`, "success", "Operations exported");
    },
    ExportHtmlReport() {
      // The standalone interactive HTML report (self-contained — opens in any browser with no app and no network; the data rides inline).
      if (!read().files.length) {
        toast("Run a scan first — the report needs findings to render.", "info", "HTML report");
        return;
      }
      const state = read();
      const html = BuildHtmlReport({ Roots: state.roots, Files: state.files, Groups: state.groups, ScannedAt: Date.now(), ScannedBytes: state.scan.BytesSeen });
      DownloadText(`dupexam-report-${new Date().toISOString().slice(0, 10)}.html`, html, "text/html");
      toast(`The standalone HTML report landed (${state.groups.length.toLocaleString()} groups inline — open it in any browser, it needs no app and no network).`, "success", "HTML report exported");
    },
    ExportSqliteBundle() {
      // The SQLite export (the .sql companion with CREATE+INSERT for every client + the .sqlite container the DB Browser opens).
      if (!read().files.length) {
        toast("Run a scan first — the export needs scan metadata.", "info", "SQLite export");
        return;
      }
      const state = read();
      const { SqlText, SqliteBytes } = BuildSqliteExport({ Roots: state.roots, Files: state.files, Groups: state.groups, ScannedAt: Date.now(), ScannedBytes: state.scan.BytesSeen });
      const stamp = new Date().toISOString().slice(0, 10);
      DownloadText(`dupexam-export-${stamp}.sql`, SqlText, "application/sql");
      // The .sqlite container is the SECOND programmatic download in this flow — the browser's automatic-downloads gate can silently block it (a click() refusal does not throw), so the completion toast carries a Retry-the-.sqlite action chip (a fresh click carries fresh transient activation, the same retry-sidecar contract the ZIP exporter ships).
      const retrySqlite = () => DownloadBinary(`dupexam-export-${stamp}.sqlite`, SqliteBytes);
      retrySqlite();
      toast(`The SQL export landed as two files: the .sql (executes in any SQL client — the INSERTs carry every file, group and root) and the .sqlite container the DB Browser opens.`, "success", "SQLite export", { Label: "Retry the .sqlite", Run: retrySqlite });
    },
    ExportSignedAudit() {
      // The cryptographically signed audit export (the operations history + a digest + an ECDSA signature any verifier checks offline).
      const operations = read().operations;
      if (!operations.length) {
        toast("The operation history is empty — a signed audit of nothing is not a document.", "info", "Signed audit");
        return;
      }
      void (async () => {
        const exported = await BuildSignedAudit({ Application: APP_NAME, Version: APP_VERSION, ExportedFrom: "the operations history", Operations: operations });
        DownloadText(`dupexam-audit-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(exported, null, 2), "application/json");
        toast(`The signed audit export landed — ${operations.length.toLocaleString()} operation records, the SHA-256 digest and the ECDSA P-256 signature (the public key rides inside; any verifier checks it offline).`, "success", "Signed audit exported");
      })();
    },
    ExportSessionSnapshot() {
      // The session snapshot (.dupexam-session — the scan state, the filters, the selections and the keepers, loadable on another machine to REVIEW the findings without re-scanning).
      const state = read();
      if (!state.files.length) {
        toast("Run a scan first — a snapshot with no findings reviews nothing.", "info", "Session snapshot");
        return;
      }
      const snapshot = { FormatVersion: 1 as const, Application: "DupeXam", Kind: "dupexam-session", SavedAt: Date.now(), Criteria: state.criteria, Filter: { ...state.filter, Query: "" }, SelectedPaths: [...state.selected].map((idx) => state.files[idx]?.Path ?? "").filter(Boolean), KeeperPaths: [...state.keepers].map((idx) => state.files[idx]?.Path ?? "").filter(Boolean), PinnedPaths: [...state.pinned].map((idx) => state.files[idx]?.Path ?? "").filter(Boolean), Files: state.files, Groups: state.groups };
      DownloadText(`dupexam-session-${new Date().toISOString().slice(0, 10)}.dupexam-session`, JSON.stringify(snapshot), "application/json");
      toast(`The session snapshot landed (${state.groups.length.toLocaleString()} groups, ${state.selected.size.toLocaleString()} selected, ${state.keepers.size.toLocaleString()} keepers — load it from the File menu on any machine to review the findings without re-scanning).`, "success", "Session snapshot exported");
    },
    ImportSessionSnapshot() {
      // The session-snapshot loader (a .dupexam-session file — the findings, the filters and the marks restore onto a fresh boot for review).
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".dupexam-session,application/json";
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) {
          return;
        }
        void (async () => {
          try {
            const parsed = JSON.parse(await file.text()) as { FormatVersion?: number; Kind?: string; Criteria?: ScanCriteria; Filter?: Record<string, unknown>; SelectedPaths?: string[]; KeeperPaths?: string[]; PinnedPaths?: string[]; Files?: FileRecord[]; Groups?: DuplicateGroup[] };
            if (parsed.Kind !== "dupexam-session" || !Array.isArray(parsed.Files) || !Array.isArray(parsed.Groups)) {
              toast("That file is not a DupeXam session snapshot (the Kind marker or the Files/Groups arrays are absent).", "danger", "Snapshot refused");
              return;
            }
            const pathToIdx = new Map(parsed.Files.map((file, idx) => [file.Path, idx]));
            const selected = new Set((parsed.SelectedPaths ?? []).map((path) => pathToIdx.get(path)).filter((idx): idx is number => idx !== undefined));
            const keepers = new Set((parsed.KeeperPaths ?? []).map((path) => pathToIdx.get(path)).filter((idx): idx is number => idx !== undefined));
            const pinned = new Set((parsed.PinnedPaths ?? []).map((path) => pathToIdx.get(path)).filter((idx): idx is number => idx !== undefined));
            write((prev) => ({ ...prev, files: parsed.Files as FileRecord[], groups: parsed.Groups as DuplicateGroup[], selected, keepers, pinned, scan: { ...prev.scan, Phase: "done", FilesSeen: (parsed.Files as FileRecord[]).length, FilesFiltered: 0, BytesSeen: (parsed.Files as FileRecord[]).reduce((acc, file) => acc + file.Size, 0) }, tab: "results" }));
            toast(`The snapshot restored — ${(parsed.Files as FileRecord[]).length.toLocaleString()} files, ${(parsed.Groups as DuplicateGroup[]).length.toLocaleString()} groups, ${selected.size.toLocaleString()} selected. A review copy: dispositions stay disabled until you re-grant the roots (File ▸ Add root).`, "success", "Session snapshot loaded");
          } catch (error) {
            toast(`The snapshot file does not parse (${String((error as Error)?.message ?? error)}).`, "danger", "Snapshot refused");
          }
        })();
      };
      input.click();
    },
    ApplyThemeNow() {
      // The manual theme re-apply.
      ThemeToCssVars(FindTheme(read().settings.themeId));
    },
    OpenAppWizard() {
      // The app wizard open.
      write((prev) => ({ ...prev, appWizardOpen: true }));
    },
    CloseAppWizard() {
      // The app wizard close + the done flag (Escape-closing through the page's capture-phase handler never ran the wizard's own finish path — the wizard re-offered itself on every boot after an Escape).
      try {
        localStorage.setItem(WIZARD_DONE_KEY, String(Date.now()));
      } catch {
        // Storage unavailable — the wizard stays offerable next session.
      }
      write((prev) => ({ ...prev, appWizardOpen: false }));
    },
    StartTour() {
      // The guided tour start.
      write((prev) => ({ ...prev, tourOpen: true }));
    },
    EndTour() {
      // The guided tour end.
      write((prev) => ({ ...prev, tourOpen: false }));
    },
    SavePreset(label) {
      // The preset save (criteria + root names; the quota failure surfaces through the boolean).
      const state = read();
      const presetId = MakePresetId(label);
      const preset: ScanPreset = { Id: presetId, Label: label, Criteria: { ...state.criteria }, RootNames: state.roots.map((root) => root.Name), CreatedAt: Number.parseInt(presetId.split("-").pop() ?? "0", 36) };
      const evicted = state.presets.length >= 20 ? state.presets[state.presets.length - 1] : null;
      const next = [preset, ...state.presets].slice(0, 20);
      if (!SavePresets(next)) {
        toast("The preset could not be saved — localStorage is full or unavailable.", "danger", "Preset save failed");
        return false;
      }
      write((prev) => ({ ...prev, presets: next }));
      // The eviction notice (a full list drops the oldest preset — the user hears which one).
      if (evicted) {
        toast(`Preset “${label}” saved (${preset.RootNames.length} roots); the oldest preset “${evicted.Label}” dropped off the 20-slot list.`, "success", "Preset saved");
      } else {
        toast(`Preset “${label}” saved (${preset.RootNames.length} roots).`, "success", "Preset saved");
      }
      return true;
    },
    DeletePreset(id) {
      // The preset delete.
      const next = read().presets.filter((preset) => preset.Id !== id);
      if (!SavePresets(next)) {
        toast("The preset list update failed — localStorage is full or unavailable.", "danger", "Preset delete failed");
        return;
      }
      write((prev) => ({ ...prev, presets: next }));
    },
    ApplyPreset(id) {
      // The mid-scan guard (the preset writes the criteria the running scan still hashes under — the old path bypassed the UpdateCriteria lock through its direct write).
      if (!guardScanIdle("preset apply")) {
        return;
      }
      // The preset apply (criteria re-arms the sidebar; the roots keep their grants — the preset names them for provenance).
      const preset = read().presets.find((entry) => entry.Id === id);
      if (!preset) {
        return;
      }
      write((prev) => ({ ...prev, criteria: { ...preset.Criteria }, filterOnlyDiff: IsFilterOnlyDiff(prev.lastScanCriteria, preset.Criteria) }));
      // The one-shot handoff (a "run saved scan" chain in the same tick must see the preset's
      // criteria, not the pre-preset render closure — RunScan drains this on its next launch).
      deps.ParkCriteria({ ...preset.Criteria });
      toast(`Preset “${preset.Label}” applied to the scan criteria.`, "success", "Preset applied");
      Logger.Info("Preset applied", preset.Label);
    },
    async RestoreSessionRoot(name) {
      // The session-root restore (rehydrate an input root saved by a previous session).
      const grant = await LoadSessionRoot(name);
      if (!grant) {
        toast(`The saved grant for “${name}” could not be restored.`, "danger", "Restore failed");
        return false;
      }
      // The duplicate-name guard (every other grant path enforces it — a second grant of the same folder name double-reports every duplicate; the restored snapshot used to slip past the check).
      if (read().roots.some((root) => root.Name === grant.Name)) {
        toast(`A root named “${grant.Name}” is already granted — restoring the same name would report its duplicates twice. Remove the old root first.`, "warning", "Duplicate root");
        return false;
      }
      // The mid-scan guard (AddRoot carries it — a root added mid-run never joins the running scan's roots array; the toast names the contract instead of silently breaking it).
      if (read().scanLocked || IsScanning(read().scan)) {
        toast("A scan is in flight — the restored root joins on the next scan.", "warning", "Scan running");
        return false;
      }
      write((prev) => ({ ...prev, roots: [...prev.roots, ToScanRootRecord(grant, grant.Count)] }));
      Logger.Info("Session root restored", name);
      return true;
    },
    async ClearSessionRoot(name) {
      // The session-root drop.
      await DropSessionRoot(name);
      const names = await LoadSessionRootNames();
      write((prev) => ({ ...prev, sessionRootNames: names }));
    },
    async CopyToClipboard(text, kind = "other") {
      // The ring copy (records + writes; permission failures keep the ring entry). The capacity follows the Interface setting.
      const capacity = read().settings.ui.clipboardCapacity;
      if (ClipboardRing.Capacity !== capacity) {
        ClipboardRing.Capacity = capacity;
        if (ClipboardRing.Entries.length > capacity) {
          ClipboardRing.Entries.length = capacity;
        }
      }
      const wrote = await WriteSystemClipboard(text);
      ClipboardRing.Push(text, kind);
      if (!wrote) {
        toast("The browser refused the clipboard write — the text lives in the in-app clipboard strip only.", "warning", "Clipboard blocked");
      }
      write((prev) => ({ ...prev, clipboard: ClipboardRing.Entries.map((entry) => ({ Id: entry.Id, Text: entry.Text, Kind: (entry.Kind as ClipEntry["Kind"]) ?? "other", Ts: entry.Ts })) }));
      // The write's honest boolean (a caller narrating success rides this instead of toasting unconditionally).
      return wrote;
    },
    ClearClipboard() {
      // The ring clear.
      ClipboardRing.Clear();
      write((prev) => ({ ...prev, clipboard: [] }));
    },
    PinMember(idx) {
      // The row pin.
      write((prev) => {
        const pinned = new Set(prev.pinned);
        if (pinned.has(idx)) {
          pinned.delete(idx);
        } else {
          pinned.add(idx);
        }
        return { ...prev, pinned };
      });
    },
    UndoSelection() {
      // The selection undo (pops the last bulk operation).
      write((prev) => {
        if (!prev.undoStack.length) {
          return prev;
        }
        const stack = [...prev.undoStack];
        const restore = stack.pop() as { Selected: Set<number>; Keepers: Set<number> };
        return { ...prev, selected: restore.Selected, keepers: restore.Keepers, undoStack: stack };
      });
    },
    SetGroupDetail(groupIdx) {
      // The group-detail card target.
      write((prev) => ({ ...prev, groupDetail: groupIdx }));
    },
    SetScoreFloor(value) {
      // The live score floor (hides similar groups under the slider without a rescan).
      write((prev) => ({ ...prev, scoreFloor: Math.max(0, Math.min(100, Math.round(value))) }));
    },
    DeclineStrategySuggestion() {
      // The suggestion decline (dismissed for this scan).
      write((prev) => ({ ...prev, suggestedStrategy: null }));
    },
    SetSoundTheme(theme) {
      // The sound-theme pick (rides the notifications settings slice — the persist failure surfaces exactly like UpdateSettings does, never a silent session-only change).
      const settings = { ...read().settings, notifications: { ...read().settings.notifications, soundTheme: theme } } as Settings;
      if (!SaveSettings(settings)) {
        toast("The sound-theme change could not be persisted (storage full or unavailable) — it applies for this session only.", "warning", "Settings not saved");
      }
      write((prev) => ({ ...prev, settings }));
    },
    OpenOrganizer(technique) {
      // The Smart Organizer WORKSPACE TAB (the Organize menu's single entry — the technique pre-select rides the open; NO root requirement: the tab carries its own grant guidance when the root list is empty; the tab never persists across a reload — only the permanent tabs do).
      write((prev) => ({ ...prev, organizerTechnique: technique ?? null, organizerTabOpen: true, tab: "organizer" }));
    },
    ConsumeOrganizerTechnique() {
      // The pending hand-off clears (the tab's picker owns the technique from here).
      write((prev) => ({ ...prev, organizerTechnique: null }));
    },
    CloseOrganizerTab() {
      // The closable third tab (an in-flight run is the tab component's own guard — it asks before letting the close land; the state close falls the active tab back to Scan).
      write((prev) => ({ ...prev, organizerTabOpen: false, tab: prev.tab === "organizer" ? (prev.organizerPreviewOpen ? "organizer-preview" : "scan") : prev.tab }));
    },
    OpenOrganizerPreview() {
      // The cluster-preview tab (the closable fourth — requires a completed organizer session; the preview is the "see what is collected together before you proceed" surface).
      if (!read().organizerSession) {
        // The completion race: a click in the millisecond between the analysis finishing and the session landing used to read "Run an analysis first" — the honest answer for a run in flight is that the preview opens BY ITSELF when the analysis lands.
        if (IsOrganizerAnalyzing()) {
          toast("The analysis is still running — the cluster preview opens automatically the moment it lands.", "info", "Analysis running");
          return;
        }
        toast("Run an analysis in the Smart Organizer first — the preview renders the clusters it built.", "info", "No analysis yet");
        return;
      }
      write((prev) => ({ ...prev, organizerPreviewOpen: true, tab: "organizer-preview" }));
    },
    CloseOrganizerPreview() {
      // The closable fourth tab (the active tab falls back to the organizer tab when the preview was active, else stays).
      write((prev) => ({ ...prev, organizerPreviewOpen: false, tab: prev.tab === "organizer-preview" ? (prev.organizerTabOpen ? "organizer" : "scan") : prev.tab }));
    },
    SetOrganizerSession(session, openPreview) {
      // The shared analysis result (the organizer tab writes it; the preview tab reads it; null clears — the preview tab closes with it). The openPreview flag lands the preview tab in the SAME write — the atomic completion path (a follow-up OpenOrganizerPreview call read the pre-render state and raced the "No analysis yet" toast against its own completion toast).
      write((prev) => ({ ...prev, organizerSession: session, ...(session ? (openPreview ? { organizerPreviewOpen: true, tab: "organizer-preview" as const } : {}) : { organizerPreviewOpen: false, tab: prev.tab === "organizer-preview" ? (prev.organizerTabOpen ? "organizer" : "scan") : prev.tab }) }));
    },
    BumpTreeVersion() {
      // The tree epoch advances (the results table and any live organizer session compare their recorded epoch against it — a mismatch renders the staleness banners until a fresh scan/re-analysis replaces their data).
      write((prev) => ({ ...prev, treeVersion: prev.treeVersion + 1 }));
    },
    MarkOrganizerSessionSettled() {
      // The session's plan organized (the Organize button disables; a fresh analysis is the only path to another run).
      write((prev) => (prev.organizerSession ? { ...prev, organizerSession: { ...prev.organizerSession, Settled: true } } : prev));
    },
    OpenRuleBuilder() {
      // The visual rule builder (its own aux surface — the rule sets it saves feed the organizer's rules technique).
      write((prev) => ({ ...prev, aux: "rulebuilder" }));
    },
    async UndoLastOrganization() {
      // The one-click undo MIMICS THE RECOVERY MODAL: the newest UNRESTORED organizer manifest loads into the SAME recovery dialog a loaded .recovery file gets — the entries preview, the remembered-folders card, the restore buttons and the per-entry report all run the identical flow, so the undo is reviewed exactly like a restore before a single byte moves back (the old inline confirm-and-replay path had no preview, no report and no lock).
      const { LoadLastOrganizeManifest } = await import("@/lib/dupexam/organizer");
      const record = await LoadLastOrganizeManifest();
      if (!record) {
        toast("No organization has ever run in this browser profile — there is nothing to undo yet.", "info", "Nothing to undo");
        return;
      }
      // The all-restored case: organizations exist but every one already settled (the two cases the old single message conflated).
      if ("AllRestored" in record) {
        toast(`Every organization here was already fully restored — the newest (${record.LatestOperationId}) settled on ${new Date(record.LatestRestoredAt).toLocaleString()}. A finished restore never replays; run a new organization first if you want another undo.`, "info", "Nothing to undo");
        return;
      }
      // The organizer manifest loads into the recovery dialog (the ORG- prefix names the organization; the destination card shows the technique label the manifest recorded — the organization's structure handled by the same restore engine that handles every .recovery file).
      write((prev) => ({ ...prev, recoveryManifest: record.Manifest, aux: "recovery", restoreReport: null, recoveryRestored: ManifestRestoreLocked(record.Manifest) }));
      const rootName = record.Manifest.SourceRoots[0]?.Name ?? "";
      const okCount = record.Manifest.Entries.filter((entry) => entry.Status === "OK" || entry.Status === "Skipped").length;
      const granted = read().roots.some((entry) => entry.Name.toLowerCase() === rootName.toLowerCase());
      toast(`Organization ${record.OperationId} loaded into the recovery dialog — ${okCount.toLocaleString()} entries from “${record.Manifest.Destination?.Name ?? "the organized tree"}” (${record.Manifest.Destination?.StructureMode ?? "the technique"}) return to their exact original paths.${granted ? "" : ` Grant “${rootName}” there (or let the remembered folders resolve), then press Restore.`}`, "success", "The undo is ready — review it");
      Logger.Info("The organizer undo opened in the recovery dialog", `${record.OperationId} (${okCount.toLocaleString()} entries)`);
    },
  };
  return actions;
}
