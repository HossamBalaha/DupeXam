"use client";

/** The IDE state store provider — one React context holding the whole workspace. The store is split into slices: the types (ide-types), the scan orchestration (ide-scan), the pure mutations (ide-mutations), the actions map (ide-actions); this provider only boots the state, wires the runner and the actions, and applies the appearance effects. Real scans only: every file comes from a granted File System Access root; there is no synthetic path. */
import * as React from "react";
import { WorkerCountFor } from "@/lib/dupexam/pipeline";
import { Logger } from "@/lib/dupexam/logger";
import { HasFsApi } from "@/lib/dupexam/fs-compat";
import { ApplySettings, DefaultSettings, LoadSettings, SaveSettings, type Settings } from "@/lib/dupexam/settings";
import { FindTheme, THEMES, ThemeToCssVars, ThemeFamilyOf, DefaultThemeForFamily } from "@/lib/dupexam/themes";
import { EmptyFilter } from "@/lib/dupexam/results";
import { APP_VERSION, LAYOUT_KEYS, TOUR_SEEN_KEY } from "@/lib/dupexam/config";
import { ModalHost, useModals } from "@/components/dupexam/dialog-host";
import { CheckpointRootsAccessible, ClearCheckpoint, CreateScanRunner, GetLiveScanRoots, IsScanning, LoadCheckpoint, LoadPresets, LoadSessionRootNames } from "./ide-scan";
import { ProbeTreeDrift, BuildDriftSample } from "@/lib/dupexam/tree-drift";
import { SetLiveScanStats } from "@/lib/dupexam/scan-stats";
import { CreateActions } from "./ide-actions";
import type { IdeState, IdeContextValue } from "./ide-types";

/** The modal host re-exports (the one provider serves both hooks). */
export { ModalHost, useModals };

/** The type layer re-exports (every importer keeps its path against the split store). */
export type { AuxDialog, WorkspaceTab, WizardKind, Toast, IdeState, IdeActions, IdeContextValue, DispositionOptions, ScanCheckpoint, OrganizerSession } from "./ide-types";
export type { StrategyPreview } from "./ide-scan";

/** The one context. */
const IdeContext = React.createContext<IdeContextValue | null>(null);

/** The provider component. */
export function IdeProvider({ children }: { children: React.ReactNode }) {
  // The single state object.
  const [state, setState] = React.useState<IdeState>(() => ({
    tab: "scan",
    roots: [],
    files: [],
    groups: [],
    selected: new Set<number>(),
    keepers: new Set<number>(),
    scan: { Phase: "idle", Paused: false, Cancelled: false, FilesSeen: 0, FilesFiltered: 0, BytesSeen: 0, Rate: 0, StartedAt: 0, Mode: "real", BytesHashed: 0, QuickDone: 0, QuickTotal: 0, FastDone: 0, FastTotal: 0, FullDone: 0, FullTotal: 0, VerifyDone: 0, VerifyTotal: 0, Candidates: 0, PreMatches: 0, GroupsFound: 0, DuplicateFiles: 0, WastedLive: 0, CacheHits: 0, CacheFiles: 0, CacheBytes: 0, StageStartedAt: 0 },
    progress: null,
    // The initial criteria read the SHIPPED defaults from the settings module (a duplicated literal here drifted the moment a default changed in settings.ts).
    criteria: { MinSize: DefaultSettings().scan.minSize, MaxSize: "", Exts: "", Exclude: DefaultSettings().scan.defaultExclude, Includes: DefaultSettings().scan.defaultIncludes, SkipHidden: DefaultSettings().scan.skipHidden, SkipZero: DefaultSettings().scan.skipZero, Similar: DefaultSettings().scan.similar, ScoreMin: DefaultSettings().scan.scoreMin, TimeHorizon: DefaultSettings().scan.timeHorizonDays, VerifyBytes: DefaultSettings().scan.verifyBytes },
    lastScanCriteria: null,
    filterOnlyDiff: false,
    filter: EmptyFilter(),
    grouped: true,
    viewMode: ((): import("./ide-types").ResultsViewMode => {
      try {
        const saved = localStorage.getItem(LAYOUT_KEYS.resultsView);
        // A stored mode from an older build ("timeline" / "treemap") no longer exists — it falls back to the table.
        return (["table", "cards", "gallery", "wins", "dashboard"] as const).includes(saved as import("./ide-types").ResultsViewMode) ? (saved as import("./ide-types").ResultsViewMode) : "table";
      } catch {
        return "table";
      }
    })(),
    expanded: new Set<number>(),
    settings: DefaultSettings(),
    toasts: [],
    paletteOpen: false,
    settingsOpen: false,
    settingsTarget: null,
    aux: null,
    wizard: null,
    recoveryManifest: null,
    restoreReport: null,
    recoveryRestored: false,
    operations: [],
    bottomOpen: true,
    sidebarOpen: true,
    hasFsAccess: false,
    canGrantFolders: false,
    booting: true,
    appWizardOpen: false,
    tourOpen: false,
    logCount: 0,
    scanLocked: false,
    presets: [],
    sessionRootNames: [],
    clipboard: [],
    pinned: new Set<number>(),
    undoStack: [],
    groupDetail: null,
    suggestedStrategy: null,
    scoreFloor: 0,
    rangeAnchor: null,
    checkpoint: null,
    rootLoading: null,
    organizerTechnique: null,
    organizerTabOpen: false,
    organizerPreviewOpen: false,
    organizerSession: null,
    treeVersion: 0,
    resultsVersion: null,
  }));

  // The state mirror (the runner + the actions read the LIVE state through it — never a stale render closure).
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const ReadState = React.useCallback(() => stateRef.current, []);
  const WriteState = React.useCallback((updater: (prev: IdeState) => IdeState) => setState(updater), []);

  // The scan abort flag (kept outside state — the pipeline reads it synchronously).
  const scanAbort = React.useRef(false);
  // The pause flag (same contract).
  const scanPaused = React.useRef(false);

  // The pause wake pulse (the scanner's pause loop re-checks every 66ms through setTimeout — the resume path pings the waiters immediately instead of idling up to a full timeout slice).
  const pauseWaiters = React.useRef<(() => void)[] | null>(null);
  const RegisterPauseWaiter = (): Promise<void> => {
    // The immediate resume short-circuit.
    if (!scanPaused.current) {
      return Promise.resolve();
    }
    // The waiter list (lazily built).
    if (!pauseWaiters.current) {
      pauseWaiters.current = [];
    }
    return new Promise((resolve) => {
      pauseWaiters.current?.push(resolve);
    });
  };
  const WakePauseWaiters = () => {
    // The pending resolvers fire and clear.
    const waiters = pauseWaiters.current;
    pauseWaiters.current = null;
    waiters?.forEach((resolve) => resolve());
  };

  // The scan runner (the orchestrator slice owns the stages).
  const runner = React.useMemo(() => CreateScanRunner({
    ReadState,
    WriteState,
    scanAbort,
    scanPaused,
    RegisterPauseWaiter,
    Toast: (message, level = "info", title = "DupeXam") => {
      // The toast runs through the actions map (built below) — the deferred call avoids the use-before-initialization cycle.
      queueMicrotask(() => Actions.current.Toast(message, level, title));
    },
    SetSuggestion: (id) => setState((prev) => ({ ...prev, suggestedStrategy: id })),
  }), [ReadState, WriteState]);

  // The actions map (the actions slice owns every side effect).
  const Actions = React.useRef<IdeContextValue>({} as IdeContextValue);
  const actionsMap = React.useMemo(() => CreateActions({
    ReadState,
    WriteState,
    ParkCriteria: runner.ParkCriteria,
    ParkCheckpointFiles: runner.ParkCheckpointFiles,
    ScanLifecycle: {
      RunScan: runner.RunScan,
      PauseScan: () => {
        scanPaused.current = true;
        SetLiveScanStats({ Paused: true });
        setState((prev) => ({ ...prev, scan: { ...prev.scan, Paused: true } }));
      },
      ResumeScan: () => {
        // The drift gate (the resume-time world re-verification): a pause can last minutes, and the world under the grants can change while the scan sits parked — roots leave the Sources sidebar, folders get deleted on disk, the browser grant gets revoked. Resuming such a scan used to continue as if nothing happened — the stages read vanished trees and hashed dead handles. The gate re-verifies the captured roots against the live sidebar list and probes a spread sample of the already-enumerated paths BEFORE the pause lifts; a drift settles the scan as auto-stopped with the reason named (the same contract the organizer's own Resume button carries — one uniform behavior across both engines).
        void (async () => {
          // The captured roots (empty when no scan is running — a no-scan resume is a plain toggle).
          const capturedRoots = GetLiveScanRoots();
          if (capturedRoots.length > 0) {
            const liveState = ReadState();
            const drift = await ProbeTreeDrift(capturedRoots, liveState.roots.map((root) => root.Name), BuildDriftSample(liveState.files.map((file) => ({ RootName: file.Path.split("/")[0], RelPath: file.Path.slice(file.Path.split("/")[0].length + 1) }))));
            if (drift.Drifted) {
              // The auto-stop (the Cancel semantics, self-triggered): the abort flag stops every lane launch and every stage gate, the in-flight lanes terminate now, the parked waiters wake, the state settles cancelled and the toast names WHY.
              scanAbort.current = true;
              runner.CancelInFlight();
              scanPaused.current = false;
              WakePauseWaiters();
              setState((prev) => ({ ...prev, scan: { ...prev.scan, Paused: false, Cancelled: true, Phase: "cancelled" }, progress: null, scanLocked: false }));
              SetLiveScanStats({ Phase: "cancelled", Paused: false, ProgressLabel: "", ProgressRatio: 0, ProgressDetail: "" });
              Logger.Warn("The scan auto-stopped on resume", drift.Reason);
              queueMicrotask(() => Actions.current.Toast(`The scan stopped itself: ${drift.Reason} — re-run it for a fresh enumeration of the tree as it stands now.`, "warning", "Scan auto-stopped"));
              return;
            }
          }
          // The resume pulse (the parked stages re-pump at their next checkpoint).
          scanPaused.current = false;
          WakePauseWaiters();
          SetLiveScanStats({ Paused: false });
          setState((prev) => ({ ...prev, scan: { ...prev.scan, Paused: false } }));
        })();
      },
      CancelScan: () => {
        // The abort flag (the flag stops every lane launch + every stage gate).
        scanAbort.current = true;
        // The hard kill (the in-flight hash lanes terminate NOW — a multi-GB full-hash lane would otherwise keep hashing for minutes after the cancel click while the UI showed a frozen stage).
        runner.CancelInFlight();
        scanPaused.current = false;
        WakePauseWaiters();
        setState((prev) => ({ ...prev, scan: { ...prev.scan, Cancelled: true } }));
      },
      RefreshOperations: async () => {
        // The operations reload (mirrors the actions slice's own action — the runner's toast path needs it without a cycle).
        try {
          const mod = await import("@/lib/dupexam/storage");
          const operations = await mod.AllRecords<IdeState["operations"][number]>("Operations");
          setState((prev) => ({ ...prev, operations: operations.sort((a, b) => (b.CreatedAt - a.CreatedAt) || (b.OpId < a.OpId ? 1 : b.OpId > a.OpId ? -1 : 0)) }));
        } catch {
          // The storage failure stays silent (the toast surfaces errors).
        }
      },
    },
  }), [ReadState, WriteState, runner]);
  // The context value = state + actions (re-bound each render so the actions read the live refs).
  Actions.current = { ...state, ...actionsMap };
  const value = Actions.current;

  // ── Boot effects ──────────────────────────────────────────────────────
  React.useEffect(() => {
    // The settings load + theme apply + fs probe (the two-level capability: FS API for Chromium, the directory input for every other browser).
    const settings = LoadSettings();
    const fsApi = HasFsApi();
    const dirInput = typeof document !== "undefined" && "webkitdirectory" in document.createElement("input");
    setState((prev) => ({ ...prev, settings, hasFsAccess: fsApi, canGrantFolders: fsApi || dirInput }));
    ApplySettings(settings);
    ThemeToCssVars(FindTheme(settings.themeId));
    Logger.Info("DupeXam IDE booted", `version ${APP_VERSION}`);
    // The operation history load.
    import("@/lib/dupexam/storage").then(({ AllRecords }) => {
      return AllRecords<IdeState["operations"][number]>("Operations").then((operations) => setState((prev) => ({ ...prev, operations: operations.sort((a, b) => (b.CreatedAt - a.CreatedAt) || (b.OpId < a.OpId ? 1 : b.OpId > a.OpId ? -1 : 0)) })));
    }).catch(() => undefined);
    // The bottom-panel geometry restore (persisted like the height).
    try {
      if (localStorage.getItem(LAYOUT_KEYS.bottomOpen) === "closed") {
        setState((prev) => ({ ...prev, bottomOpen: false }));
      }
      // The first-run guard: the VERY FIRST run (the guided tour's seen flag absent — the tour is the one surface that runs once on the first launch) always lands on the FIRST workspace tab — the Scan settings — so a stale persisted tab from an older session never hijacks the onboarding landing. Only the PERMANENT tabs persist: the organizer and preview tabs are closable surfaces, and a reload reopens neither (the persisted tab falls back to Scan when it names one).
      const firstRun = !localStorage.getItem(TOUR_SEEN_KEY);
      const storedTab = firstRun ? "scan" : localStorage.getItem(LAYOUT_KEYS.tab);
      const tab = storedTab === "results" || storedTab === "scan" ? storedTab : "scan";
      setState((prev) => ({ ...prev, tab }));
    } catch {
      // Storage unavailable — session defaults.
    }
    // The boot skeleton minimum (350 ms — the 300 ms skeleton-rule floor plus a 50 ms settle cushion so the first paint never flashes straight through).
    const timer = setTimeout(() => setState((prev) => ({ ...prev, booting: false })), 350);
    // The presets + session-root restore offer load: the boot effect fills both lists; the restore itself is an explicit user click.
    setState((prev) => ({ ...prev, presets: LoadPresets() }));
    LoadSessionRootNames().then((names) => {
      setState((prev) => ({ ...prev, sessionRootNames: names }));
      // The resumable-checkpoint offer — LOADED ONLY WHEN ITS ROOTS ARE STILL REACHABLE: every root name must be restorable from a saved session snapshot (no root survives a reload except the input snapshots the restore chips serve; a checkpoint over FS-API roots or a dropped folder is dead on arrival, so it is discarded instead of surfacing a "grant these roots first" dead end). Detected internally at load — the resume surface (the Scan tab's offer card) never appears for an unreachable checkpoint.
      LoadCheckpoint().then((checkpoint) => {
        if (!checkpoint) {
          return;
        }
        if (!CheckpointRootsAccessible(checkpoint.RootNames, [], names)) {
          ClearCheckpoint().catch(() => undefined);
          Logger.Info("The saved scan checkpoint was discarded", `its roots (${checkpoint.RootNames.join(", ")}) are not reachable this session — no grant and no saved snapshot carries their bytes`);
          return;
        }
        setState((prev) => ({ ...prev, checkpoint: { RootNames: checkpoint.RootNames, FileCount: checkpoint.Files.length, Stage: checkpoint.Stage, SavedAt: checkpoint.SavedAt } }));
      }).catch(() => undefined);
    }).catch(() => undefined);
    return () => clearTimeout(timer);
  }, []);

  // The live log-count subscription (the panel header reads one number, always current).
  React.useEffect(() => {
    // The initial count + the live tail.
    setState((prev) => ({ ...prev, logCount: Logger.Count }));
    const unsubscribe = Logger.OnEntry(() => setState((prev) => ({ ...prev, logCount: Logger.Count })));
    return unsubscribe;
  }, []);

  // The app wizard is BUTTON-ONLY (Help ▸ Run the app wizard, the welcome card, the command palette) — no boot-time auto-open exists. The FIRST-RUN onboarding surface is the guided tour instead: it starts exactly once on the first launch (the shell's first-run effect owns that gate), and every later open is the reader's own click.

  // The scan criteria persistence: mirrors the scan settings ONCE per scan-settings object change — but never while the user holds unsent sidebar edits (the mirror is gated to scans that have not started; a mid-session edit survives until the next scan finishes).
  const scanSettingsRef = React.useRef<Settings["scan"] | null>(null);
  React.useEffect(() => {
    // The first-run mirror (boot) only skips — the guard: no mirror while criteria carry user edits is handled by the scan-gated reset below.
    if (scanSettingsRef.current === null) {
      scanSettingsRef.current = state.settings.scan;
      return;
    }
    if (scanSettingsRef.current === state.settings.scan) {
      return;
    }
    scanSettingsRef.current = state.settings.scan;
    // The mirror (an explicit settings change re-arms the defaults — the sidebar shows them on the NEXT scan, not mid-flight).
    if (!IsScanning(state.scan) && !state.scanLocked) {
      setState((prev) => ({ ...prev, criteria: { ...prev.criteria, MinSize: prev.settings.scan.minSize, SkipHidden: prev.settings.scan.skipHidden, SkipZero: prev.settings.scan.skipZero, Similar: prev.settings.scan.similar, ScoreMin: prev.settings.scan.scoreMin, TimeHorizon: prev.settings.scan.timeHorizonDays, VerifyBytes: prev.settings.scan.verifyBytes, Exclude: prev.settings.scan.defaultExclude, Includes: prev.settings.scan.defaultIncludes } }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the mirror reads the scan-settings slice identity only.
  }, [state.settings.scan]);

  // The theme apply effect (themeId / themeMode changes — the dark-match media query subscribes ONCE,
  // the cached match feeds every apply instead of a fresh matchMedia query per settings change).
  const darkMatchRef = React.useRef<MediaQueryList | null>(null);
  React.useEffect(() => {
    // The one-time subscription.
    if (typeof window !== "undefined" && !darkMatchRef.current) {
      darkMatchRef.current = window.matchMedia("(prefers-color-scheme: dark)");
    }
    // The live theme serialization.
    ThemeToCssVars(FindTheme(state.settings.themeId));
    document.documentElement.dataset.theme = state.settings.themeId;
    const dark = state.settings.themeMode === "dark" || (state.settings.themeMode === "system" && (darkMatchRef.current?.matches ?? false));
    document.documentElement.classList.toggle("dark", dark);
  }, [state.settings.themeId, state.settings.themeMode]);

  // The system-mode OS listener: while "system" is active, an OS family flip re-points the palette to the family's default (the mode stays "system" — only the palette follows the OS).
  React.useEffect(() => {
    const media = darkMatchRef.current;
    if (!media) {
      return undefined;
    }
    const onChange = (event: MediaQueryListEvent) => {
      if (state.settings.themeMode !== "system" || ThemeFamilyOf(state.settings.themeId) === (event.matches ? "dark" : "light")) {
        return;
      }
      const settings = { ...state.settings, themeId: DefaultThemeForFamily(event.matches) };
      if (SaveSettings(settings)) {
        setState((prev) => ({ ...prev, settings }));
      }
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the listener reads the live theme slice; the effect only needs re-arming when it changes.
  }, [state.settings.themeMode, state.settings.themeId]);

  // The a11y attribute apply effect.
  React.useEffect(() => {
    // The full appearance apply.
    ApplySettings(state.settings);
  }, [state.settings]);

  // The ModalHost wraps the provider's children so useModals works inside every IDE surface.
  return (
    <IdeContext.Provider value={value}>
      <ModalHost>{children}</ModalHost>
    </IdeContext.Provider>
 );
}

/** The consumer hook (throws outside the provider). */
export function useIde(): IdeContextValue {
  // The context read.
  const context = React.useContext(IdeContext);
  if (!context) {
    throw new Error("useIde must be used inside IdeProvider");
  }
  return context;
}

/** True while a scan is in flight (the re-export keeps every importer's path). */
export { IsScanning };

/** The worker-count helper for status display. */
export function DisplayWorkerCount(settings: Settings): string {
  // The resolved count.
  return String(WorkerCountFor(settings.performance.workerCount));
}

/** The theme list re-export for the chrome. */
export { THEMES };
