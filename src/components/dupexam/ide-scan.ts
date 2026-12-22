/** The scan orchestration slice: the multi-stage run (size → prefilter → quick → fast → full → verify → similar) over one shared worker pool, the resumable checkpoint, the diff-criteria re-run and the strategy suggestion helpers. */
import type { DuplicateGroup, FileRecord, ScanCriteria, ScanPreset, ScanRoot, ScanState } from "@/lib/dupexam/types";
import { Scanner } from "@/lib/dupexam/scanner";
import { HashPipeline, SimilarAnalyzer, StageContext, IsImageRecord, WorkerCountFor, QuickStreamScheduler } from "@/lib/dupexam/pipeline";
import { SetLiveScanStats, ApplyLiveScanStats, EmptyLiveStats, GetLiveScanStats } from "@/lib/dupexam/scan-stats";
import { HasWebGpu, AcquireGpuWorker } from "@/lib/dupexam/hash-worker";
import { FindHashAlgo } from "@/lib/dupexam/hash-algos";
import { GetDesktopBridge } from "@/lib/dupexam/fs-compat";
import { IsOrganizerAnalyzing } from "@/lib/dupexam/organizer-analyzing";
import { Selector, STRATEGIES } from "@/lib/dupexam/selector";
import { GetRecord, PutRecord, DeleteRecord } from "@/lib/dupexam/storage";
import { LoadDigestCacheBaseline, SeedFileCacheFromEntries, CreateDigestCapture, type DigestCapture, type DigestCacheEntry, type DigestSeedStats } from "@/lib/dupexam/digest-cache";
import { LogParallelCapability } from "@/lib/dupexam/parallel";
import { ProbePower, ProbeDriveKind, TuningForDrive } from "@/lib/dupexam/compliance";
import { Logger } from "@/lib/dupexam/logger";
import { SnapshotInputRoot, RestoreInputRoot, type GrantedRoot, type InputRootSnapshot } from "@/lib/dupexam/fs-compat";
import { FormatBytes, PerceptualHash } from "@/lib/dupexam/utils";
import { APP_NAME, APP_VERSION } from "@/lib/dupexam/config";
import type { IdeState, ScanCheckpoint } from "./ide-types";

/** ── The session-persistence layer (input roots survive reloads through IndexedDB; FS-API handles ride the Handles store) ─────────── */

/** The input-root session snapshot writer (one slot per root name — the newest grant of a name wins). */
export async function SnapshotInputRootForSession(grant: GrantedRoot): Promise<void> {
  // The snapshot + store.
  const snapshot = SnapshotInputRoot(grant);
  if (!snapshot) {
    return;
  }
  try {
    await PutRecord("Sessions", { Id: `input-root:${snapshot.Name}`, Name: snapshot.Name, Entries: snapshot.Entries, OsPath: snapshot.OsPath ?? null, SavedAt: Date.now() });
    Logger.Info("Input root snapshotted for the session", snapshot.Name);
  } catch {
    // Persistence unavailable — the session keeps the in-memory grant.
  }
}

/** The saved input-root snapshot names (the boot restore offer — filtered to the input-root id prefix, never the handles-store entries). */
export async function LoadSessionRootNames(): Promise<string[]> {
  // The snapshot id list.
  try {
    const records = await GetRecordsSafe<{ Id: string; Name: string }>("Sessions");
    return records.filter((record) => record.Id?.startsWith("input-root:")).map((record) => record.Name).filter(Boolean);
  } catch {
    return [];
  }
}

/** The guarded all-records read (the import indirection keeps the storage module out of the hot path). */
async function GetRecordsSafe<T>(store: "Operations" | "Handles" | "Sessions" | "Manifests"): Promise<T[]> {
  const mod = await import("@/lib/dupexam/storage");
  return mod.AllRecords<T>(store);
}

/** The saved input-root snapshot fetch by name. */
export async function LoadSessionRoot(name: string): Promise<GrantedRoot | null> {
  // The snapshot read + rehydrate.
  try {
    const record = await GetRecord<InputRootSnapshot & { Id: string }>("Sessions", `input-root:${name}`);
    if (!record) {
      return null;
    }
    return RestoreInputRoot({ Name: record.Name, Entries: record.Entries, OsPath: record.OsPath ?? null });
  } catch {
    return null;
  }
}

/** The saved input-root snapshot drop. */
export async function DropSessionRoot(name: string): Promise<void> {
  // The snapshot delete.
  try {
    await DeleteRecord("Sessions", `input-root:${name}`);
  } catch {
    // Best-effort.
  }
}

/** ── The scan-preset store (named criteria + root-name sets in localStorage) ─────────── */

/** The preset storage key. */
export const PRESETS_KEY = "dupexam.presets.v1";

/** Load the saved presets. */
export function LoadPresets(): ScanPreset[] {
  // The guarded read.
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as ScanPreset[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Persist the preset list. */
export function SavePresets(presets: ScanPreset[]): boolean {
  // The guarded write (quota failures surface — the caller toasts).
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
    return true;
  } catch {
    return false;
  }
}

/** ── The sound + speech helpers ─────────── */

/** The one shared chime context (created on the first chime, reused for the session — the per-call contexts hit the browser's live-AudioContext cap). */
let chimeContext: AudioContext | null = null;

/** Play a short completion/error chime through WebAudio (no audio asset; silent when the API is missing). The chime set follows the soundTheme setting — classic (the two-tone), gentle (soft triad), alert (brisk pulse). */

export function PlayChime(isError: boolean, theme: "classic" | "gentle" | "alert" = "classic"): void {
  try {
    const Ctor = (window as unknown as { AudioContext?: new () => AudioContext }).AudioContext;
    if (!Ctor) {
      return;
    }
    // The ONE shared context (a fresh AudioContext per chime burned through the browser's ~6-context cap; the shared one also resumes past the autoplay policy instead of silently suppressing every chime).
    chimeContext = chimeContext ?? new Ctor();
    const ctx = chimeContext;
    void ctx.resume();
    // The per-theme note sets (error and completion variants).
    const sets: Record<string, { notes: number[]; spacing: number; wave: OscillatorType; volume: number }> = {
      classic: { notes: isError ? [660, 440] : [523, 784], spacing: 0.12, wave: "sine", volume: 0.08 },
      gentle: { notes: isError ? [392, 330] : [440, 554, 659], spacing: 0.16, wave: "triangle", volume: 0.05 },
      alert: { notes: isError ? [880, 660, 880] : [784, 988, 784], spacing: 0.09, wave: "square", volume: 0.045 },
    };
    const set = sets[theme] ?? sets.classic;
    set.notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      osc.type = set.wave;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * set.spacing);
      gain.gain.exponentialRampToValueAtTime(set.volume, ctx.currentTime + i * set.spacing + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * set.spacing + 0.1);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * set.spacing);
      osc.stop(ctx.currentTime + i * set.spacing + 0.12);
    });
  } catch {
    // No audio available — the setting stays a no-op for this environment.
  }
}

/** Speak a phrase through the Web Speech API (best-effort; kind/speed honored where voices exist). */
export function Speak(phrase: string, config: { voiceKind: "browser" | "female" | "male"; voiceSpeed: "slow" | "normal" | "fast" }): void {
  try {
    const synth = (window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
    if (!synth) {
      return;
    }
    const utter = new SpeechSynthesisUtterance(phrase);
    // The rate mapping.
    utter.rate = config.voiceSpeed === "slow" ? 0.8 : config.voiceSpeed === "fast" ? 1.3 : 1;
    // The voice-kind pick: prefer a matching name when voices are enumerated.
    const voices = synth.getVoices();
    if (config.voiceKind !== "browser" && voices.length) {
      const wantFemale = config.voiceKind === "female";
      const picked = voices.find((voice) => (wantFemale ? /female|zira|samantha|victoria|karen/i : /male|david|mark|daniel|fred/i).test(voice.name));
      if (picked) {
        utter.voice = picked;
      }
    }
    synth.speak(utter);
  } catch {
    // No speech available — the setting stays a no-op for this environment.
  }
}

/** True while a scan is in flight. */
export function IsScanning(scan: ScanState): boolean {
  // The flight phases.
  return scan.Phase !== "idle" && scan.Phase !== "done" && scan.Phase !== "cancelled" && scan.Phase !== "error";
}

/** The strategy suggestion: the age spread picks the strongest default when the user has NOT chosen one; the CONFIGURED default is honored silently (a suggestion bar parroting the user's own setting is noise, not an offer). */
export function SuggestStrategy(files: FileRecord[], groups: DuplicateGroup[], defaultStrategy: string, hasExplicitChoice: boolean): { Id: string; Label: string } | null {
  // The configured default wins when it names a real strategy AND the user actually chose it (a fresh browser carries the shipped default — the heuristic still offers).
  const configured = STRATEGIES.find((entry) => entry.Id === defaultStrategy);
  if (configured && hasExplicitChoice) {
    return null;
  }
  // The first member mtime spread across exact groups.
  const times = groups.filter((group) => group.Kind === "Exact").slice(0, 200).map((group) => files[group.Members[0]]?.Mtime ?? 0);
  if (times.length < 4) {
    return null;
  }
  // The spread + the density (a wide spread with distinct times → KeepNewest; else KeepFirst).
  const min = Math.min(...times);
  const max = Math.max(...times);
  const spreadDays = (max - min) / (1000 * 60 * 60 * 24);
  const strategyId = spreadDays > 30 ? "KeepNewest" : "KeepFirst";
  const strategy = STRATEGIES.find((entry) => entry.Id === strategyId);
  return strategy ? { Id: strategy.Id, Label: strategy.Label } : null;
}

/** The strategy preview payload (the preview counts the would-be selection AND the manual keeper marks it would overwrite). */
export interface StrategyPreview {
  /** The strategy id. */
  Id: string;
  /** The strategy label. */
  Label: string;
  /** The files the strategy would select. */
  SelectedCount: number;
  /** The reclaimable bytes the selection covers. */
  SelectedBytes: number;
  /** The manual keeper marks the application would overwrite. */
  OverwrittenKeepers: number;
}

/** Compute a strategy preview (pure — the strategy application stays gated behind the confirm). */
export function PreviewStrategy(strategyId: string, files: FileRecord[], groups: DuplicateGroup[], keepers: Set<number>, protectRoot = ""): StrategyPreview | null {
  // The strategy application.
  const strategy = STRATEGIES.find((entry) => entry.Id === strategyId);
  if (!strategy) {
    return null;
  }
  const { Kept, Selected } = Selector.ApplyStrategy(strategyId, files, groups, protectRoot);
  return { Id: strategyId, Label: strategy.Label, SelectedCount: Selected.size, SelectedBytes: [...Selected].reduce((acc, idx) => acc + (files[idx]?.Size ?? 0), 0), OverwrittenKeepers: [...Kept].filter((idx) => keepers.has(idx)).length };
}

/** The progress throttle factory: coalesces a burst of stage callbacks into one trailing write; the returned flush() drains the pending trailing tick synchronously so the FINAL progress of a stage always lands before the next stage's label overwrites it. */
export function MakeThrottle(ms: number) {
  // The pending timer + the last flush.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = 0;
  let pendingEmit: (() => void) | null = null;
  const throttled = (emit: () => void) => {
    const now = Date.now();
    if (now - last >= ms) {
      last = now;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      // The leading branch drops the pending payload too — the old flush could replay an OLDER emission after a newer one had already landed.
      pendingEmit = null;
      emit();
      return;
    }
    pendingEmit = emit;
    if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        const flush = pendingEmit;
        pendingEmit = null;
        flush?.();
      }, ms - (now - last));
    }
  };
  // The synchronous drain: the stage-completion call.
  throttled.flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const flush = pendingEmit;
    pendingEmit = null;
    flush?.();
  };
  return throttled;
}

/** The scan-runner dependencies (the provider wires these). */
export interface ScanRunnerDeps {
  /** The live state read (always the current render's state). */
  ReadState(): IdeState;
  /** The state writer. */
  WriteState(updater: (prev: IdeState) => IdeState): void;
  /** The abort flag ref (the pipeline reads it synchronously). */
  scanAbort: { current: boolean };
  /** The pause flag ref. */
  scanPaused: { current: boolean };
  /** The pause waiter registration (resume wakes it instantly). */
  RegisterPauseWaiter(): Promise<void>;
  /** The toast callback (the actions map's Toast — the optional action chip rides the fourth argument). */
  Toast(message: string, level?: "info" | "success" | "warning" | "danger", title?: string, action?: { Label: string; Run(): void }): void;
  /** The strategy suggestion applier (sets suggestedStrategy after the scan). */
  SetSuggestion(id: string | null): void;
}

/** The filter-only criteria fields — a diff inside this set re-runs WITHOUT re-hashing (the digest set carries over). */
const FILTER_FIELDS: (keyof ScanCriteria)[] = ["MinSize", "MaxSize", "Exts", "Exclude", "Includes", "SkipHidden", "SkipZero"];

/** True when the criteria diff from the last scan touches only filter fields (the re-run path skips every hash stage). */
export function IsFilterOnlyDiff(previous: ScanCriteria | null, next: ScanCriteria): boolean {
  if (!previous) {
    return false;
  }
  const keys = new Set([...(Object.keys(previous) as (keyof ScanCriteria)[]), ...(Object.keys(next) as (keyof ScanCriteria)[])]);
  for (const key of keys) {
    if (previous[key] !== next[key] && !FILTER_FIELDS.includes(key)) {
      return false;
    }
  }
  return true;
}

/** The scan checkpoint persistence (IndexedDB "Sessions" store, one "scan-checkpoint" slot). */
const CHECKPOINT_ID = "scan-checkpoint";

/** Persist the enumerated tree as the resumable checkpoint. */
async function SaveCheckpoint(roots: ScanRoot[], criteria: ScanCriteria, files: FileRecord[], stage: string): Promise<void> {
  try {
    const checkpoint: ScanCheckpoint = { Id: CHECKPOINT_ID, RootNames: roots.map((root) => root.Name), Criteria: { ...criteria }, Files: files, Stage: stage, SavedAt: Date.now() };
    await PutRecord("Sessions", checkpoint);
  } catch {
    // Persistence unavailable — the resume offer simply never appears.
  }
}

/** The throttled mid-stage checkpoint writer (the incremental resumption contract: the exact per-stage progress cursor persists to IndexedDB every few seconds — an interrupted scan (crash, reload, force-quit) resumes from the persisted stage offset instead of restarting the stage). The writer never blocks the stage: a rejected write is silently dropped and the next tick re-attempts. */
function MakeStageCheckpointWriter(roots: ScanRoot[], criteria: ScanCriteria, filesRef: () => FileRecord[], stage: string, intervalMs = 4000): (completedCount: number) => void {
  // The throttle state (the last persisted tick — the first completion persists immediately so even a 2-second scan carries a resume point).
  let lastTick = 0;
  // The in-flight guard (a slow write never stacks behind itself).
  let writing = false;
  return (completedCount: number) => {
    const now = Date.now();
    if (now - lastTick < intervalMs || writing) {
      return;
    }
    lastTick = now;
    // The async fire-and-forget write (the caller's stage loop never awaits it).
    void (async () => {
      writing = true;
      try {
        const checkpoint: ScanCheckpoint = { Id: CHECKPOINT_ID, RootNames: roots.map((root) => root.Name), Criteria: { ...criteria }, Files: filesRef().map((file) => ({ ...file })), Stage: `${stage}@${completedCount}`, SavedAt: Date.now() };
        await PutRecord("Sessions", checkpoint);
      } catch {
        // Persistence unavailable — the resume offer simply never appears for this tick.
      } finally {
        writing = false;
      }
    })();
  };
}

/** Drop the checkpoint slot. */
export async function ClearCheckpoint(): Promise<void> {
  try {
    await DeleteRecord("Sessions", CHECKPOINT_ID);
  } catch {
    // Best-effort.
  }
}

/** Load the checkpoint slot (null when absent). */
export async function LoadCheckpoint(): Promise<ScanCheckpoint | null> {
  try {
    return (await GetRecord<ScanCheckpoint>("Sessions", CHECKPOINT_ID)) ?? null;
  } catch {
    return null;
  }
}

/** The checkpoint's grant accessibility: every root the checkpoint was saved over must be reachable NOW — either currently granted in this session, or restorable from a saved session snapshot (an input root's one-click restore). A checkpoint whose roots exist under NEITHER path can never resume (its files' bytes are unreachable), so the offer never surfaces for it — detected internally, no "grant these roots first" dead end. */
export function CheckpointRootsAccessible(rootNames: string[], roots: { Name: string }[], sessionRootNames: string[]): boolean {
  // The currently-granted names (case-insensitive — the same PHOTOS/Photos contract the recovery flow carries).
  const grantedLower = new Set(roots.map((root) => root.Name.toLowerCase()));
  // The saved-session snapshots (the input roots the restore chips bring back with one click).
  const sessionLower = new Set(sessionRootNames.map((name) => name.toLowerCase()));
  return rootNames.every((name) => grantedLower.has(name.toLowerCase()) || sessionLower.has(name.toLowerCase()));
}

/** The live scan's captured roots (the resume-time drift gate reads them — the runner's own closure is unreachable from the actions slice, so this module-level registry carries the scan's root list for the one place that needs it: the Resume action's world re-verification before the pause lifts). */
let liveScanRoots: ScanRoot[] = [];

/** Read the live scan's captured roots (empty when no scan is running — a no-scan resume is a plain toggle). */
export function GetLiveScanRoots(): ScanRoot[] {
  return liveScanRoots;
}

/** The scan orchestrator factory — one RunScan closure over the live state, the shared refs and the writer. */
export function CreateScanRunner(deps: ScanRunnerDeps) {
  // The one-shot criteria handoff (ApplyPreset → the next RunScan in the same tick).
  let pendingCriteria: ScanCriteria | null = null;
  /** Park one criteria payload for the next run (the preset apply path). */
  const ParkCriteria = (criteria: ScanCriteria | null) => {
    pendingCriteria = criteria;
  };

  // The parked checkpoint files (a ResumeCheckpoint load): the next RunScan skips the enumeration walk and hashes THIS tree directly.
  let parkedCheckpointFiles: FileRecord[] | null = null;
  /** Park a loaded checkpoint's enumerated tree for the next RunScan (a true resume — no re-walk). */
  const ParkCheckpointFiles = (files: FileRecord[] | null) => {
    parkedCheckpointFiles = files;
  };

  // The live stage-context slot (the cancel path's hard-kill handle — the lane runner's abort semantics only stop LAUNCHING lanes, so an in-flight full-hash of a multi-GB file kept hashing to completion for minutes after the cancel click; the pool shutdown terminates those lanes and settles their jobs as failures immediately, and the stage gate then writes the cancelled phase at once).
  let liveCtx: StageContext | null = null;
  /** Hard-cancel the IN-FLIGHT hashing lanes (the pool terminates now; every pending job settles as a failure; a Run after this resolves as a failure too — the scan is ending anyway). */
  const CancelInFlight = () => {
    // The guarded teardown (a cancel with no scan in flight is a no-op).
    if (liveCtx) {
      liveCtx.Pool.Shutdown();
    }
  };

  const RunScan = () => {
    // The guard: no double scan.
    const state = deps.ReadState();
    if (IsScanning(state.scan)) {
      return;
    }
    // The organizer-analysis interlock (the MIRROR of the organizer's own scan guard): an organizer analysis enumerating or fingerprinting over the SAME grants would race the scan's walk and its full-digest reads (two File-handle read storms over one tree — the mid-scan "Full SHA-256 stopped counting" report: the organizer's burst of head-sample reads starved the scan's in-flight full-digest lanes' IO, the lanes' liveness pings kept the pool alive, and the stage's done counter froze at the starved reads with nothing to resume it but a cancel). The scan waits its turn instead.
    if (IsOrganizerAnalyzing()) {
      deps.Toast("The Smart Organizer's analysis is still running over the roots — wait for it to settle or cancel it first (the scan's walk and the analysis's reads would race the same tree).", "warning", "Analysis in progress");
      return;
    }
    // The real-scan precondition: at least one granted root.
    if (state.roots.length === 0) {
      deps.Toast("Add at least one folder root before scanning.", "warning", "No roots");
      return;
    }
    // The invalid-bounds precondition (a degenerate size bound blocks the launch — the diagnostics gate the Run button, not just the label).
    const compiled = Scanner.BuildFilters(pendingCriteria ?? state.criteria);
    if (compiled.SizeDiagnostics.Min || compiled.SizeDiagnostics.Max || compiled.ExtsDropped) {
      deps.Toast("Fix the invalid size or extension criteria before scanning — the unrecognized values are treated as unbounded.", "warning", "Criteria invalid");
      return;
    }
    // The NaN score floor (an empty input yields NaN — clamp to the schema default instead of silently zero similar groups).
    const pending = pendingCriteria;
    pendingCriteria = null;
    const effective = pending ?? state.criteria;
    const scoreMin = Number.isFinite(effective.ScoreMin) ? Math.max(0, Math.min(100, Math.round(effective.ScoreMin))) : 70;
    const timeHorizon = Number.isFinite(effective.TimeHorizon) ? Math.max(1, Math.min(3650, Math.round(effective.TimeHorizon))) : 180;
    const criteria = { ...effective, ScoreMin: scoreMin, TimeHorizon: timeHorizon };
    // The reset.
    deps.scanAbort.current = false;
    deps.scanPaused.current = false;
    // The PRE-scan selection snapshot (the reset note at completion names what cleared — the sizes must be captured BEFORE the reset write below, or they read as zero forever).
    const priorSelection = deps.ReadState().selected.size;
    const priorKeepers = deps.ReadState().keepers.size;
    // The clamped score floor rides the state (the slider re-filters similar groups without a rescan).
    deps.WriteState((prev) => ({ ...prev, files: [], groups: [], selected: new Set(), keepers: new Set(), expanded: new Set(), pinned: new Set(), undoStack: [], groupDetail: null, suggestedStrategy: null, scoreFloor: 0, scan: { Phase: "enumerate", Paused: false, Cancelled: false, FilesSeen: 0, FilesFiltered: 0, BytesSeen: 0, Rate: 0, StartedAt: Date.now(), Mode: "real", BytesHashed: 0, QuickDone: 0, QuickTotal: 0, FastDone: 0, FastTotal: 0, FullDone: 0, FullTotal: 0, VerifyDone: 0, VerifyTotal: 0, Candidates: 0, PreMatches: 0, GroupsFound: 0, DuplicateFiles: 0, WastedLive: 0, CacheHits: 0, CacheFiles: 0, CacheBytes: 0, StageStartedAt: Date.now() }, progress: { Label: "Enumerating files", Ratio: 0, Detail: "" }, tab: "scan", scanLocked: true, lastScanCriteria: criteria, filterOnlyDiff: false, checkpoint: null }));
    // The async orchestration (IIFE — setState closures read the live arrays).
    void (async () => {
      // The start timestamp (captured in the async body — event handlers may call impure functions, the render path must stay pure).
      const startedAt = Date.now();
      // The pause-time accumulator (the completion rate divides the ACTIVE span — a paused hour no longer flattens files/s).
      let pausedMs = 0;
      let pauseStartedAt = 0;
      const waitForResume = async () => {
        // The registered-waiter loop: each paused episode parks on ONE promise the resume/cancel pulse settles — the old self-recursive await (waitForResume awaiting ITSELF, with the synchronous body building an unbounded promise chain) was a guaranteed "Maximum call stack size exceeded" on the first pause.
        while (deps.scanPaused.current) {
          if (deps.scanAbort.current) {
            return;
          }
          if (!pauseStartedAt) {
            pauseStartedAt = Date.now();
          }
          await deps.RegisterPauseWaiter();
          if (pauseStartedAt) {
            pausedMs += Date.now() - pauseStartedAt;
            pauseStartedAt = 0;
          }
        }
      };
      // The stage stopwatch (per-stage duration + throughput lines land in the log — the audit-friendly report).
      const stageMarks: { Label: string; StartedAt: number }[] = [];
      const markStage = (label: string) => {
        // The duplicate-label guard (the old forEach-return returned from its own callback only — it guarded nothing).
        if (stageMarks.some((mark) => mark.Label === label)) {
          return;
        }
        stageMarks.push({ Label: label, StartedAt: Date.now() });
      };
      const closeStage = (label: string, count: number) => {
        const mark = stageMarks.find((entry) => entry.Label === label);
        if (!mark) {
          return;
        }
        const seconds = (Date.now() - mark.StartedAt) / 1000;
        Logger.Info(`${label} stage complete`, `${count.toLocaleString()} items in ${seconds.toFixed(seconds < 10 ? 2 : 0)}s${seconds > 0 ? ` · ${Math.round(count / seconds).toLocaleString()} items/s` : ""}`);
      };
      // The files accumulator (local — the pipeline stages mutate records).
      const files: FileRecord[] = [];
      // The live root list snapshot ('s counterpart: the scan reads THIS list; roots added after the start are named in the toast at AddRoot time).
      const roots = state.roots;
      // The live-roots registry fill (the resume-time drift gate reads the scan's own captured roots — the sidebar list the scan STARTED over, not whatever it looks like now).
      liveScanRoots = roots;
      // The ONE shared stage context: one worker pool + one resolution cache across every stage (three spin-ups collapsed into one). The GPU lane is attached when the setting says auto AND this browser exposes WebGPU AND the desktop shell has not disabled hardware acceleration (the shell's gpuDisabled / ANGLE fallback config is the honest pre-check — a shell booted with --disable-gpu has no adapter to probe, and the scan names that instead of a generic "adapter was not usable"). The lane's own Ready handshake makes the final call (a refused adapter retires the lane before any job routes to it, and the CPU lanes carry the scan unchanged).
      const autoGovernor = state.settings.performance.workerCount === "auto";
      // The desktop-shell GPU pre-check (a promise — the shell's config read is async; the plain browser resolves immediately with no objection).
      const shellGpuAllowed = await (async (): Promise<{ Allowed: boolean; Reason: string }> => {
        const bridge = GetDesktopBridge();
        if (!bridge) {
          return { Allowed: true, Reason: "" };
        }
        try {
          const read = await bridge.getDesktopConfig();
          if (read?.Ok && read.Config) {
            if (read.Config.GpuDisabled) {
              return { Allowed: false, Reason: "hardware acceleration is disabled in the desktop shell (Settings ▸ Desktop ▸ GPU fallback)" };
            }
          }
        } catch {
          // The config read failed — the lane's own probe decides.
        }
        return { Allowed: true, Reason: "" };
      })();
      let gpuWorker: Worker | null = null;
      if (state.settings.performance.gpuHashing === "auto" && HasWebGpu() && shellGpuAllowed.Allowed) {
        // The accelerator is a SESSION SINGLETON: the first scan's worker probes the adapter and stays warm; this and every later scan ADOPT it and replay the cached handshake — no second requestAdapter ever runs (the structural fix for the "stuck probing the WebGPU adapter from the second run" defect). A session that already met a refusal gets null here and the CPU lanes carry the scan.
        gpuWorker = AcquireGpuWorker();
      } else if (state.settings.performance.gpuHashing === "auto" && !shellGpuAllowed.Allowed) {
        Logger.Info("GPU acceleration skipped", shellGpuAllowed.Reason);
      }
      const ctx = new StageContext(WorkerCountFor(state.settings.performance.workerCount), { GpuWorker: gpuWorker });
      // The parallel-WASM capability report (the one log line that answers "is multi-threaded hashing on?" — the probe names the missing primitive when it is not).
      LogParallelCapability();
      // The battery-saver probe (the desktop build's power state — an on-battery run logs the throttle the user enabled; the plain browser has no battery bridge and stays silent).
      try {
        const power = await ProbePower();
        if (power?.OnBattery) {
          Logger.Info("Battery saver engaged", `the machine is on battery power${power.ChargePercent !== null ? ` (${power.ChargePercent}% charge)` : ""} — the throughput governor stays the throttle's guard`);
        }
      } catch {
        // The probe is best-effort (a desktop without the new preload degrades silently).
      }
      // The drive-kind probe over the first root's disk path (the SSD/HDD/network auto-tuning table the Performance docs reference — the tuning LOGS its recommendation; the auto-governor owns the actual lane count).
      try {
        const firstOsPath = roots.find((root) => root.Granted?.OsPath)?.Granted?.OsPath;
        if (firstOsPath) {
          const kind = await ProbeDriveKind(firstOsPath);
          if (kind) {
            const tuning = TuningForDrive(kind);
            Logger.Info(`Drive class: ${kind.toUpperCase()}`, tuning.Note);
          }
        }
      } catch {
        // The probe is best-effort (the plain browser has no disk-path bridge).
      }
      gpuWorker = null;
      // The live-statistics store baseline (the hot 8-10 Hz progress ticks write HERE — only the scan card and the status chips re-render, never the whole IDE). The GPU probe flag rides the baseline: the worker's adapter probe answers asynchronously, and the old path only published a label when the handshake landed, so a fast (fully cache-served) scan finished before the row ever appeared — the accelerator "existed" on the first scan of a tree and vanished on every re-scan. The baseline write comes AFTER the worker attach so the EmptyLiveStats reset below cannot wipe the flag.
      SetLiveScanStats({ ...EmptyLiveStats(), Phase: "enumerate", StartedAt: Date.now(), StageStartedAt: Date.now(), ProgressLabel: "Enumerating files", ProgressRatio: 0, LiveLanes: autoGovernor ? ctx.Pool.LiveSize : ctx.Size, PeakLanes: autoGovernor ? ctx.Pool.LiveSize : ctx.Size, PinnedLanes: ctx.Size, Governor: autoGovernor, GpuProbe: ctx.Pool.GpuAttached, GpuProbeStartedAt: ctx.Pool.GpuAttached ? Date.now() : 0, CpuCores: typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 0, DeviceMemoryGb: typeof navigator !== "undefined" && (navigator as Navigator & { deviceMemory?: number }).deviceMemory ? Math.max(0, Math.round((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0)) : 0 });
      // The auto governor (the "auto" worker setting): the pool starts modest and ramps inside the 1-32 band while the scan works; every other setting pins the count.
      if (autoGovernor) {
        ctx.OnLanesChanged = (lanes) => ApplyLiveScanStats((prev) => ({ LiveLanes: lanes, PeakLanes: Math.max(prev.PeakLanes, lanes) }));
        ctx.ArmAutoGovernor();
      }
      // The GPU handshake publisher (the footer chip names the card the moment the accelerator engages; a REFUSED probe publishes the reason with GpuActive=false — the scan card's Accelerator row then names why the CPU lanes carry the scan instead of silently dropping the row).
      ctx.Pool.OnGpuStatus = (label, engaged) => SetLiveScanStats({ GpuLabel: label, GpuActive: engaged, GpuProbe: false });
      // A crashed GPU lane respawns and re-probes — the probing row's counter re-bases so "Ns of 12s" always measures THIS boot's own budget (a cumulative counter read "23s of 12s": two consecutive boots displayed as one budget overrun).
      ctx.Pool.OnGpuProbeRestart = () => SetLiveScanStats({ GpuProbe: true, GpuProbeStartedAt: Date.now() });
      // The performance settings slice (hoisted — the digest-capture plumbing and the scheduler both read it before the try body opens).
      const perf = state.settings.performance;
      // The persistent-digest dictionary (the cross-session cache): the baseline load starts BEFORE the enumeration walk so the one IndexedDB getAll hides under the tree walk; the seed + the capture attach right before the first hashing stage, and the finally clause flushes. In the OVERLAP mode the baseline resolves per batch instead (the first streamed digest still persists — the capture attaches before the first dispatch, not after the walk).
      const digestCacheOn = state.settings.performance.digestCache;
      // The ephemeral-scan gate (Settings ▸ Scan ▸ Ephemeral scan): ON skips EVERY persistent write this scan would cause — the digest-cache dictionary, the IndexedDB checkpoints, the session snapshots. The scan itself is identical; only the storage footprint is gone.
      const ephemeralScan = state.settings.scan.ephemeralScan === true;
      const digestBaselinePromise = digestCacheOn && !ephemeralScan ? LoadDigestCacheBaseline() : Promise.resolve(null);
      // The ephemeral-scan notice (the mode's own audit line — the log names why no resume banner and no cache hits appear).
      if (ephemeralScan) {
        Logger.Info("Ephemeral scan mode active", "No digest-cache writes, no scan checkpoints, no session snapshots — nothing about this scan persists after the app closes");
      }
      // The overlap state holder (a property bag — property reads defeat the closure-narrowing trap that turns captured `let` reassignments into `never` at the read sites): the scheduler, the resolved baseline and the digest capture.
      const overlap: { Scheduler: QuickStreamScheduler | null; Baseline: Map<string, DigestCacheEntry> | null; Capture: DigestCapture | null } = { Scheduler: null, Baseline: null, Capture: null };
      // The streamed-seed accumulator (the overlap mode seeds per batch; the full-tree sweep below stays OFF in that mode so the cache-hit statistics never double count).
      const streamedSeedStats: DigestSeedStats = { Files: 0, Quick: 0, Fast: 0, Full: 0, SavedBytes: 0 };
      // The one-time baseline resolver (the FIRST batch waits for the IndexedDB getAll; every later batch reads the memo). The capture attaches here so the first streamed digest persists.
      const ensureBaseline = async () => {
        if (overlap.Baseline !== null) {
          return;
        }
        if (!digestCacheOn) {
          overlap.Baseline = new Map();
          return;
        }
        const baseline = await digestBaselinePromise;
        overlap.Baseline = baseline ?? new Map();
        if (baseline) {
          overlap.Capture = CreateDigestCapture(baseline, roots, perf.quickHashAlgo);
          ctx.Cache.PersistentSink = overlap.Capture.Sink;
        }
      };
      // The per-batch seed + feed (runs at every enumeration batch boundary: the digest memo is stamped into the cache BEFORE the scheduler dispatches, so a cached record never re-hashes).
      const onEnumBatch = (start: number, count: number) => {
        if (!overlap.Scheduler) {
          return;
        }
        void (async () => {
          await ensureBaseline();
          if (overlap.Baseline && overlap.Baseline.size > 0) {
            // The per-batch seed (the records that landed in this batch — the memo stamp only, the statistics accumulate). The seed runs with the persistent sink DETACHED: a cache-served digest must never re-persist (the sink re-attaches right after — the seeded entry keeps its original WrittenAt and ages out of the eviction honestly).
            const batch = files.slice(start, start + count);
            const seedSink = ctx.Cache.PersistentSink;
            ctx.Cache.PersistentSink = null;
            const stats = SeedFileCacheFromEntries(ctx.Cache, batch, roots, overlap.Baseline, perf.quickHashAlgo);
            ctx.Cache.PersistentSink = seedSink;
            streamedSeedStats.Files += stats.Files;
            streamedSeedStats.Quick += stats.Quick;
            streamedSeedStats.Fast += stats.Fast;
            streamedSeedStats.Full += stats.Full;
            streamedSeedStats.SavedBytes += stats.SavedBytes;
          }
          if (overlap.Scheduler) {
            overlap.Scheduler.Add(start, count);
          }
        })();
      };
      // The cancel slot (the provider's CancelScan hard-terminates these lanes; the finally clause clears the slot with the pool itself).
      liveCtx = ctx;
      try {
        // The throttled enumerate progress (at most ~8 store writes per second — the external store, not the IDE context: the sidebar, the menubar and the results view never re-render for a live counter). The latest figures ride closure variables so the OVERLAP tick below can fold its own counters into the same multi-line detail (one writer per line, no races — both ticks are throttled on the main thread).
        let lastEnumTick = 0;
        let enumSeen = 0;
        let enumBytes = 0;
        let enumFiltered = 0;
        let enumRate = 0;
        const BuildEnumDetail = (streamed: number, gpuJobs: number, lanes: number) => {
          // Line 1 is always the walk itself; line 2 names the overlap's parallel hashing (the multi-processing the walk rides on) only once something actually hashed — the scan interface shows the mechanism, not a dead line.
          const walkLine = `${enumSeen.toLocaleString()} files · ${FormatBytes(enumBytes)} enumerated · ${Math.round(enumRate).toLocaleString()} files/s${enumFiltered > 0 ? ` · ${enumFiltered.toLocaleString()} filtered by the criteria` : ""}`;
          if (streamed <= 0) {
            return walkLine;
          }
          const gpuShare = gpuJobs > 0 ? ` · ${gpuJobs.toLocaleString()} on the GPU` : "";
          const laneWord = lanes > 0 ? ` across ${lanes.toLocaleString()} worker lane${lanes === 1 ? "" : "s"}` : "";
          return `${walkLine}\n${streamed.toLocaleString()} quick checksums pre-hashed during the walk${gpuShare}${laneWord} — hashing runs in parallel with the enumeration, so the quick stage starts part-way done`;
        };
        const enumTick = (seen: number, bytes: number, filtered: number) => {
          const now = Date.now();
          // The closure figures update on EVERY tick (the completion write below reads the final filtered count even when it lands inside the throttle window).
          enumSeen = seen;
          enumBytes = bytes;
          enumFiltered = filtered;
          if (now - lastEnumTick < 125) {
            return;
          }
          lastEnumTick = now;
          enumRate = seen / Math.max(0.001, (now - startedAt - pausedMs) / 1000);
          SetLiveScanStats({ FilesSeen: seen, FilesFiltered: filtered, BytesSeen: bytes, Rate: enumRate, ProgressDetail: BuildEnumDetail(streamedQuickSeen, ctx.Pool.GpuJobsServed, autoGovernor ? ctx.Pool.LiveSize : ctx.Size) });
        };
        // The throttled overlap progress (the streamed quick-hash counters — the same 8 Hz store discipline; the bytes are the sampled windows the streamed jobs READ, landed on the cumulative BytesHashed figure through the delta cursor below). The detail line re-renders through BuildEnumDetail so the walk figures and the overlap figures land on their OWN lines (the full text wraps, nothing truncates behind an ellipsis).
        let lastStreamTick = 0;
        let streamStageBytes = 0;
        let streamedQuickSeen = 0;
        const streamTick = (done: number, bytesDone: number) => {
          const now = Date.now();
          if (now - lastStreamTick < 125) {
            return;
          }
          lastStreamTick = now;
          streamedQuickSeen = done;
          const delta = Math.max(0, bytesDone - streamStageBytes);
          streamStageBytes = bytesDone;
          ApplyLiveScanStats((prev) => ({ StreamedQuick: done, BytesHashed: prev.BytesHashed + delta, GpuJobsServed: ctx.Pool.GpuJobsServed, MemoHits: ctx.Cache.MemoHitsServed, ProgressDetail: BuildEnumDetail(done, ctx.Pool.GpuJobsServed, autoGovernor ? ctx.Pool.LiveSize : ctx.Size) }));
        };
        // Stage 0: enumeration — OR the checkpoint resume (a loaded checkpoint's tree hashes directly; the granted roots carry the bytes, the walk is skipped).
        let ok = true;
        if (parkedCheckpointFiles && parkedCheckpointFiles.length > 0) {
          // The consumed checkpoint: the files array takes the loaded tree; the criteria ride the CURRENT bounds (the filter stages re-apply them).
          files.push(...parkedCheckpointFiles);
          parkedCheckpointFiles = null;
          Logger.Info("Enumeration skipped — resumed from the checkpoint", `${files.length} files`);
        } else {
          // The enumeration-overlap scheduler (the Performance setting gates it — ON by default): every batch the walk yields feeds the streaming quick-hash pump, so the size-colliding candidates hash WHILE the tree still enumerates (the GPU lane serves the SHA-256 jobs exactly as the ordinary quick stage would). A paused scan parks the pump with the walk; a cancel drops its queue with the lanes.
          if (state.settings.performance.overlapEnumeration) {
            overlap.Scheduler = new QuickStreamScheduler(files, roots, ctx, { Algo: perf.quickHashAlgo, ShouldAbort: () => deps.scanAbort.current, IsPaused: () => deps.scanPaused.current, OnWait: waitForResume, OnProgress: (done, bytesDone) => streamTick(done, bytesDone) });
            // The auto governor's probe during the walk (the overlap's own throughput — the pool ramps while the tree still enumerates instead of idling through the stage).
            if (autoGovernor) {
              ctx.ThroughputProbe = () => overlap.Scheduler ? overlap.Scheduler.Rate() : 0;
            }
          }
          ok = await Scanner.Run(roots, files, criteria, enumTick, () => deps.scanAbort.current, () => deps.scanPaused.current, perf.batchSize, waitForResume, onEnumBatch);
          // The overlap drain (the walk is done — every queued and in-flight streamed hash settles here before the ordinary sweep counts its own ground).
          if (overlap.Scheduler) {
            await overlap.Scheduler.Finish();
            ctx.ThroughputProbe = null;
            if (overlap.Scheduler.Done > 0) {
              Logger.Info("Enumeration overlap complete", `${overlap.Scheduler.Done.toLocaleString()} quick checksums hashed during the walk${overlap.Scheduler.MemoHits > 0 ? ` · ${overlap.Scheduler.MemoHits.toLocaleString()} served from the digest memo` : ""}`);
            }
          }
        }
        if (!ok) {
          deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "cancelled" }, progress: null, scanLocked: false }));
          SetLiveScanStats({ Phase: "cancelled", Paused: false, ProgressLabel: "", ProgressRatio: 0, ProgressDetail: "" });
          Logger.Warn("Scan cancelled", `${files.length} files seen`);
          return;
        }
        if (files.length === 0) {
          deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "done" }, progress: null, scanLocked: false }));
          deps.Toast("The scan finished but matched no files — check the criteria and the roots.", "warning", "Empty scan");
          Logger.Warn("Scan matched no files", "empty enumeration");
          return;
        }
        Logger.Info("Enumeration complete", `${files.length} files`);
        // The hard-link / symlink probe (desktop build only): size-colliding candidates — the exact set the duplicate math would later reclaim — are probed through the bridge's linkInfo, and any record proven to be a link (the inode holds more than one name, or the path is a symlink) carries IsLink. The probe runs ONLY over the size-colliding candidates (a lone file can never appear as a duplicate, so probing all N enumerated files would burn N IPC round-trips for nothing), capped at 2,000 probes a scan; the browser build (no bridge) skips the whole pass — the flag stays unknown there, never guessed.
        try {
          const linkBridge = GetDesktopBridge();
          if (linkBridge?.linkInfo) {
            const probeTargets = files.filter((file) => files.some((other) => other !== file && other.Size === file.Size)).slice(0, 2000);
            if (probeTargets.length > 0) {
              let linkCount = 0;
              for (const file of probeTargets) {
                const info = await linkBridge.linkInfo(file.Path);
                if (info?.Ok && (info.IsSymlink || info.IsHardLink)) {
                  file.IsLink = true;
                  linkCount += 1;
                }
              }
              if (linkCount > 0) {
                Logger.Info("Hard-link / symlink detection", `${linkCount.toLocaleString()} of ${probeTargets.length.toLocaleString()} size-colliding candidates are links (the bytes exist once on disk — the link rows are flagged and excluded from the reclaimable math)`);
              }
            }
          }
        } catch {
          // The probe is best-effort: a bridge refusal never blocks the scan (the flag stays unknown).
        }
        // The checkpoint write: the enumerated tree persists BEFORE the hashing stages (a 1M-file tree resumes here without re-walking).
        if (!ephemeralScan) {
          await SaveCheckpoint(roots, criteria, files, "enumerate");
        }
        deps.WriteState((prev) => ({ ...prev, checkpoint: { RootNames: roots.map((root) => root.Name), FileCount: files.length, Stage: "enumerate", SavedAt: Date.now() } }));
        // Stage 1: size grouping + the INSTANT prefilter feedback: the size-collision groups surface before any byte is hashed (same folder / same name / same size is a content-agnostic signal).
        const sizeBuckets = HashPipeline.StageSize(files);
        const collisionBuckets = [...sizeBuckets.values()].filter((list) => list.length > 1);
        const candidates = collisionBuckets.flat();
        // The same-folder+same-name+same-size instant pre-grouping (pure metadata: no hashing).
        const pregroupByPath = new Map<string, number[]>();
        candidates.forEach((idx) => {
          const file = files[idx];
          const folder = file.Path.slice(0, file.Path.lastIndexOf("/") + 1);
          const key = `${folder}|${file.Name}|${file.Size}`;
          const list = pregroupByPath.get(key);
          if (list) {
            list.push(idx);
          } else {
            pregroupByPath.set(key, [idx]);
          }
        });
        const instantGroups = [...pregroupByPath.values()].filter((list) => list.length > 1).length;
        // The prefilter detail now splits onto its own lines (the scan card renders the detail with wrapping — a long "N candidates · N groups · N pre-matches" line used to truncate behind an ellipsis; each fact gets a full readable line).
        const prefilterDetail = `${candidates.length.toLocaleString()} size candidates in ${collisionBuckets.length.toLocaleString()} groups\n${instantGroups.toLocaleString()} same-name-same-folder pre-matches`;
        deps.WriteState((prev) => ({ ...prev, files: [...files], scan: { ...prev.scan, Phase: "quick", Candidates: candidates.length, PreMatches: instantGroups, StageStartedAt: Date.now() }, progress: { Label: `Quick checksums (${FindHashAlgo(perf.quickHashAlgo)?.Label ?? "SHA-256"})`, Ratio: 0.05, Detail: prefilterDetail } }));
        SetLiveScanStats({ Phase: "quick", Candidates: candidates.length, PreMatches: instantGroups, QuickTotal: candidates.length, StageStartedAt: Date.now(), ProgressLabel: `Quick checksums (${FindHashAlgo(perf.quickHashAlgo)?.Label ?? "SHA-256"})`, ProgressRatio: 0.05, ProgressDetail: prefilterDetail });
        // The persistent-digest seed (the dictionary the last scan left): every record whose path still validates gets its cached digests stamped into the memo, and the stages skip the read+hash; the capture attaches AFTER the seed so a served digest never re-persists. The OVERLAP mode already seeded per batch — the full-tree sweep stays OFF there so the statistics never double count.
        const digestBaseline = await digestBaselinePromise;
        if (digestBaseline && !overlap.Scheduler) {
          const seedStats = SeedFileCacheFromEntries(ctx.Cache, files, roots, digestBaseline, perf.quickHashAlgo);
          overlap.Capture = CreateDigestCapture(digestBaseline, roots, perf.quickHashAlgo);
          ctx.Cache.PersistentSink = overlap.Capture.Sink;
          if (seedStats.Files > 0) {
            deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, CacheHits: seedStats.Quick + seedStats.Fast + seedStats.Full, CacheFiles: seedStats.Files, CacheBytes: seedStats.SavedBytes } }));
            Logger.Info("Digest cache seeded", `${seedStats.Files.toLocaleString()} files reuse ${(seedStats.Quick + seedStats.Fast + seedStats.Full).toLocaleString()} digests from the last scan`);
          }
        } else if (overlap.Scheduler && overlap.Baseline && overlap.Baseline.size > 0) {
          // The overlap mode's cache accounting (the per-batch accumulator — the capture already attached inside ensureBaseline).
          if (streamedSeedStats.Files > 0) {
            deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, CacheHits: streamedSeedStats.Quick + streamedSeedStats.Fast + streamedSeedStats.Full, CacheFiles: streamedSeedStats.Files, CacheBytes: streamedSeedStats.SavedBytes } }));
            Logger.Info("Digest cache seeded", `${streamedSeedStats.Files.toLocaleString()} files reuse ${(streamedSeedStats.Quick + streamedSeedStats.Fast + streamedSeedStats.Full).toLocaleString()} digests from the last scan`);
          }
        }
        // Stage 2: quick hashes (largest first, the configured algorithm, the shared pool — the GPU lane serves the SHA-256 quick jobs when its handshake succeeded).
        const quickTick = MakeThrottle(100);
        // The stage's byte cursor (the delta between ticks lands on the cumulative BytesHashed counter).
        let quickStageBytes = 0;
        // The governor's throughput counters for this stage (items per second, sampled every 1.5s).
        let quickDoneCount = 0;
        const quickStageStart = Date.now();
        ctx.ThroughputProbe = () => quickDoneCount / Math.max(0.001, (Date.now() - quickStageStart) / 1000);
        markStage("Quick hash");
        // The incremental resumption writer (the quick stage's exact progress cursor persists every 4 s — a reload mid-stage resumes at the persisted offset).
        const quickCheckpoint = ephemeralScan ? () => {} : MakeStageCheckpointWriter(roots, criteria, () => files, "quick");
        // The settle (the failure count rides it — the completion contract reads the honest failure figure).
        const quickSettle = await HashPipeline.StageQuick(files, candidates, roots, ctx, (done, total, bytesDone = 0) => quickTick(() => {
          const delta = bytesDone - quickStageBytes;
          quickStageBytes = bytesDone;
          quickDoneCount = done;
          ApplyLiveScanStats((prev) => ({ QuickDone: done, QuickTotal: total, BytesHashed: prev.BytesHashed + delta, GpuJobsServed: ctx.Pool.GpuJobsServed, MemoHits: ctx.Cache.MemoHitsServed, ProgressRatio: 0.05 + 0.15 * (done / Math.max(1, total)), ProgressDetail: `${done.toLocaleString()} / ${total.toLocaleString()}\n${prefilterDetail}` }));
        }), () => deps.scanAbort.current, perf.quickHashAlgo, () => deps.scanPaused.current, waitForResume, quickCheckpoint);
        quickTick.flush();
        ctx.ThroughputProbe = null;
        closeStage("Quick hash", candidates.length);
        // The quick-stage failure latch (a failed quick digest means the file can NEVER group — the completion contract names the count instead of reporting a calm "no duplicates found").
        const quickFailures = quickSettle.Failed;
        // The fast-tier failure latch (0 when the tier never ran — the optional stage's own failures fold into the same completion contract).
        let fastFailures = 0;
        if (deps.scanAbort.current) {
          deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "cancelled" }, progress: null, scanLocked: false }));
          SetLiveScanStats({ Phase: "cancelled", Paused: false, ProgressLabel: "", ProgressRatio: 0, ProgressDetail: "" });
          Logger.Warn("Scan cancelled", `${files.length} files seen`);
          return;
        }
        // The honest accelerator accounting — the "why is there no accelerator after the first scan" answer made visible: an ENGAGED GPU lane that served zero quick jobs names the reason on the scan card (the persistent digest cache answered every quick checksum of an unchanged tree — nothing was left to hash; or the quick algorithm is not SHA-256, the one digest the GPU batch implements), instead of the accelerator row reading as vanished.
        if (candidates.length > 0 && ctx.Pool.GpuJobsServed === 0) {
          const liveGpu = GetLiveScanStats();
          if (liveGpu.GpuActive) {
            const idleReason = (perf.quickHashAlgo ?? "sha256") === "sha256" ? "idle — the persistent digest cache served every quick checksum (nothing to hash)" : "idle — the GPU batch hashes SHA-256 quick checksums only, and the quick algorithm is not SHA-256";
            SetLiveScanStats({ GpuLabel: `${liveGpu.GpuLabel} — ${idleReason}` });
            Logger.Info("The GPU accelerator stayed idle", idleReason);
          }
        }
        // The quick-hash buckets.
        const quickBuckets = new Map<string, number[]>();
        candidates.forEach((idx) => {
          const hash = files[idx].QuickHash ?? `unresolved:${files[idx].Size}:${files[idx].RootIdx}:${files[idx].Path}`;
          const list = quickBuckets.get(hash);
          if (list) {
            list.push(idx);
          } else {
            quickBuckets.set(hash, [idx]);
          }
        });
        const quickCollisions = [...quickBuckets.values()].filter((list) => list.length > 1);
        // The unique-size-class skip: a size class whose quick hashes ALL differ (every bucket a singleton) full-hashes nothing — its candidates cannot have a duplicate.
        let fullCandidates = quickCollisions.flat();
        // Stage 3 (optional): the fast xxHash64 intermediate — only xxHash64-identical sets reach the confirming SHA-256 (huge trees skip most of the expensive pass).
        if (perf.fastIntermediate && quickCollisions.length > 0) {
          deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "quick", FastTotal: fullCandidates.length, StageStartedAt: Date.now() }, progress: { Label: "Fast digests", Ratio: 0.2, Detail: `${fullCandidates.length.toLocaleString()} quick-colliding candidates` } }));
          SetLiveScanStats({ FastTotal: fullCandidates.length, StageStartedAt: Date.now(), ProgressLabel: "Fast digests", ProgressRatio: 0.2, ProgressDetail: `${fullCandidates.length.toLocaleString()} quick-colliding candidates` });
          const fastTick = MakeThrottle(100);
          // The stage's byte cursor (the same delta contract the quick stage carries).
          let fastStageBytes = 0;
          // The governor's throughput counters for this stage.
          let fastDoneCount = 0;
          const fastStageStart = Date.now();
          ctx.ThroughputProbe = () => fastDoneCount / Math.max(0.001, (Date.now() - fastStageStart) / 1000);
          markStage("Fast digest");
          const fastSettle = await HashPipeline.StageFast(files, fullCandidates, roots, ctx, (done, total, bytesDone = 0) => fastTick(() => {
            const delta = bytesDone - fastStageBytes;
            fastStageBytes = bytesDone;
            fastDoneCount = done;
            ApplyLiveScanStats((prev) => ({ FastDone: done, FastTotal: total, BytesHashed: prev.BytesHashed + delta, MemoHits: ctx.Cache.MemoHitsServed, ProgressRatio: 0.2 + 0.1 * (done / Math.max(1, total)), ProgressDetail: `${done.toLocaleString()} / ${total.toLocaleString()} fast digests` }));
          }), () => deps.scanAbort.current, () => deps.scanPaused.current, waitForResume);
          fastTick.flush();
          ctx.ThroughputProbe = null;
          closeStage("Fast digest", fullCandidates.length);
          fastFailures = fastSettle.Failed;
          if (deps.scanAbort.current) {
            deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "cancelled" }, progress: null, scanLocked: false }));
          SetLiveScanStats({ Phase: "cancelled", Paused: false, ProgressLabel: "", ProgressRatio: 0, ProgressDetail: "" });
            Logger.Warn("Scan cancelled", `${files.length} files seen`);
            return;
          }
          // The fast-bucket filter: only fast-identical sets stay.
          const fastBuckets = new Map<string, number[]>();
          fullCandidates.forEach((idx) => {
            const hash = files[idx].FastHash ?? `unresolved:${files[idx].Size}:${files[idx].RootIdx}:${files[idx].Path}`;
            const list = fastBuckets.get(hash);
            if (list) {
              list.push(idx);
            } else {
              fastBuckets.set(hash, [idx]);
            }
          });
          fullCandidates = [...fastBuckets.values()].filter((list) => list.length > 1).flat();
        }
        // Stage 4: full SHA-256 (the confirming digest — the recovery manifest's integrity contract).
        deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "full", FullTotal: fullCandidates.length, StageStartedAt: Date.now() }, progress: { Label: "Full SHA-256 (the confirming tier)", Ratio: 0.3, Detail: `${fullCandidates.length.toLocaleString()} files to hash fully` } }));
        SetLiveScanStats({ Phase: "full", FullTotal: fullCandidates.length, StageStartedAt: Date.now(), ProgressLabel: "Full SHA-256 (the confirming tier)", ProgressRatio: 0.3, ProgressDetail: `${fullCandidates.length.toLocaleString()} files to hash fully` });
        const fullTick = MakeThrottle(100);
        // The stage's byte cursor (the same delta contract the quick stage carries).
        let fullStageBytes = 0;
        // The governor's throughput counters for this stage.
        let fullDoneCount = 0;
        const fullStageStart = Date.now();
        ctx.ThroughputProbe = () => fullDoneCount / Math.max(0.001, (Date.now() - fullStageStart) / 1000);
        markStage("Full hash");
        // The incremental resumption writer (the full stage's exact progress cursor persists every 4 s — the byte-offset of an interrupted full hash survives a crash).
        const fullCheckpoint = ephemeralScan ? () => {} : MakeStageCheckpointWriter(roots, criteria, () => files, "full");
        const fullSettle = await HashPipeline.StageFull(files, fullCandidates, roots, ctx, perf.largeFileNativeLimit, (done, total, bytesDone = 0) => fullTick(() => {
          const delta = bytesDone - fullStageBytes;
          fullStageBytes = bytesDone;
          fullDoneCount = done;
          ApplyLiveScanStats((prev) => ({ FullDone: done, FullTotal: total, BytesHashed: prev.BytesHashed + delta, MemoHits: ctx.Cache.MemoHitsServed, ProgressRatio: 0.3 + 0.4 * (done / Math.max(1, total)), ProgressDetail: `${done.toLocaleString()} / ${total.toLocaleString()} full SHA-256 digests` }));
        }), () => deps.scanAbort.current, perf.hashChunk, () => deps.scanPaused.current, waitForResume, fullCheckpoint);
        fullTick.flush();
        ctx.ThroughputProbe = null;
        closeStage("Full hash", fullCandidates.length);
        const fullFailures = fullSettle.Failed;
        if (deps.scanAbort.current) {
          deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "cancelled" }, progress: null, scanLocked: false }));
          SetLiveScanStats({ Phase: "cancelled", Paused: false, ProgressLabel: "", ProgressRatio: 0, ProgressDetail: "" });
          Logger.Warn("Scan cancelled", `${files.length} files seen`);
          return;
        }
        // The checkpoint refresh: the digest set survives a reload too.
        if (!ephemeralScan) {
          await SaveCheckpoint(roots, criteria, files, "full");
        }
        deps.WriteState((prev) => ({ ...prev, checkpoint: { RootNames: roots.map((root) => root.Name), FileCount: files.length, Stage: "full", SavedAt: Date.now() } }));
        // Stage 5: exact grouping (FAILED/vanished files carry null digests — they never group;
        // grouping them under a shared "" bucket would report FAKE duplicate groups).
        const hashBuckets = new Map<string, number[]>();
        fullCandidates.forEach((idx) => {
          const hash = files[idx].FullHash;
          if (!hash) {
            return;
          }
          const list = hashBuckets.get(hash);
          if (list) {
            list.push(idx);
          } else {
            hashBuckets.set(hash, [idx]);
          }
        });
        const groups = HashPipeline.StageGroup(files, hashBuckets);
        deps.WriteState((prev) => ({ ...prev, groups, files: [...files], scan: { ...prev.scan, Phase: "grouping", GroupsFound: groups.length, DuplicateFiles: groups.reduce((acc, group) => acc + group.Members.length, 0), WastedLive: groups.reduce((acc, group) => acc + group.Wasted, 0), StageStartedAt: Date.now() }, progress: { Label: "Grouping", Ratio: 0.75, Detail: `${groups.length.toLocaleString()} exact groups` } }));
        SetLiveScanStats({ Phase: "grouping", GroupsFound: groups.length, DuplicateFiles: groups.reduce((acc, group) => acc + group.Members.length, 0), WastedLive: groups.reduce((acc, group) => acc + group.Wasted, 0), StageStartedAt: Date.now(), ProgressLabel: "Grouping", ProgressRatio: 0.75, ProgressDetail: `${groups.length.toLocaleString()} exact groups` });
        Logger.Info("Exact grouping complete", `${groups.length} groups`);
        // Stage 6: byte verification (optional).
        if (criteria.VerifyBytes) {
          const pairTotal = groups.reduce((acc, group) => acc + Math.max(0, group.Members.length - 1), 0);
          deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "verify", VerifyTotal: pairTotal, StageStartedAt: Date.now() }, progress: { Label: "Byte verification", Ratio: 0.8, Detail: `${pairTotal.toLocaleString()} pairs to compare` } }));
          SetLiveScanStats({ Phase: "verify", VerifyTotal: pairTotal, StageStartedAt: Date.now(), ProgressLabel: "Byte verification", ProgressRatio: 0.8, ProgressDetail: `${pairTotal.toLocaleString()} pairs to compare` });
          const verifyTick = MakeThrottle(100);
          // The stage's byte cursor (the same delta contract the hash stages carry).
          let verifyStageBytes = 0;
          // The governor's throughput counters for this stage.
          let verifyDoneCount = 0;
          const verifyStageStart = Date.now();
          ctx.ThroughputProbe = () => verifyDoneCount / Math.max(0.001, (Date.now() - verifyStageStart) / 1000);
          markStage("Byte verify");
          await HashPipeline.StageVerify(files, groups, roots, ctx, (done, total, bytesDone = 0) => verifyTick(() => {
            const delta = bytesDone - verifyStageBytes;
            verifyStageBytes = bytesDone;
            verifyDoneCount = done;
            ApplyLiveScanStats((prev) => ({ VerifyDone: done, VerifyTotal: Math.max(total, done), BytesHashed: prev.BytesHashed + delta, ProgressRatio: 0.8 + 0.1 * (done / Math.max(1, total)), ProgressDetail: `${done.toLocaleString()} / ${total.toLocaleString()} verified pairs` }));
          }), () => deps.scanAbort.current, () => deps.scanPaused.current, waitForResume);
          verifyTick.flush();
          ctx.ThroughputProbe = null;
          closeStage("Byte verify", groups.length);
          if (deps.scanAbort.current) {
            deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "cancelled" }, progress: null, scanLocked: false }));
          SetLiveScanStats({ Phase: "cancelled", Paused: false, ProgressLabel: "", ProgressRatio: 0, ProgressDetail: "" });
            Logger.Warn("Scan cancelled", `${files.length} files seen`);
            return;
          }
          // The live duplicate counters follow the verify splice (mismatched members leave groups; real subgroups spawn).
          deps.WriteState((prev) => ({ ...prev, groups: [...groups], scan: { ...prev.scan, GroupsFound: groups.length, DuplicateFiles: groups.reduce((acc, group) => acc + group.Members.length, 0), WastedLive: groups.reduce((acc, group) => acc + group.Wasted, 0) } }));
          SetLiveScanStats({ GroupsFound: groups.length, DuplicateFiles: groups.reduce((acc, group) => acc + group.Members.length, 0), WastedLive: groups.reduce((acc, group) => acc + group.Wasted, 0) });
        }
        // Stage 7: similar pairs (optional) — computed AFTER the verify splice over the CURRENT arrays,
        // with the perceptual dHash pass over the ungrouped image records (the content signal). The
        // pass reports progress and honors pause checkpoints (a big photo tree no longer freezes the stage label).
        let allGroups = groups;
        if (criteria.Similar) {
          deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "similar", StageStartedAt: Date.now() }, progress: { Label: "Similar matching", Ratio: 0.9, Detail: "Perceptual image hashing" } }));
          SetLiveScanStats({ Phase: "similar", StageStartedAt: Date.now(), ProgressLabel: "Similar matching", ProgressRatio: 0.9, ProgressDetail: "Perceptual image hashing" });
          // The perceptual pass (bounded to the ungrouped image candidates; failures degrade to the name/size blend).
          const imageIdx = files.map((_, idx) => idx).filter((idx) => files[idx].GroupIdx === -1 && IsImageRecord(files[idx]));
          const hashTick = MakeThrottle(150);
          for (let i = 0; i < imageIdx.length; i += 1) {
            if (deps.scanAbort.current) {
              break;
            }
            while (deps.scanPaused.current) {
              if (deps.scanAbort.current) {
                break;
              }
              await waitForResume();
            }
            // The post-pause abort gate (a cancel issued DURING the pause used to hash one more file before the outer check caught it).
            if (deps.scanAbort.current) {
              break;
            }
            files[imageIdx[i]].Phash = await PerceptualHash(await ResolveFileSafe(files[imageIdx[i]], roots));
            hashTick(() => SetLiveScanStats({ ProgressLabel: "Similar matching", ProgressRatio: 0.9 + 0.05 * ((i + 1) / Math.max(1, imageIdx.length)), ProgressDetail: `Perceptual hashes ${(i + 1).toLocaleString()} / ${imageIdx.length.toLocaleString()}` }));
          }
          hashTick.flush();
          // The similar-stage cancel gate (the old path only broke out of the perceptual loop, then fell straight through the analyzer to the "done" write — a cancel issued during similar matching reported itself as a SUCCESSFUL scan; every other stage writes "cancelled").
          if (deps.scanAbort.current) {
            deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "cancelled" }, progress: null, scanLocked: false }));
          SetLiveScanStats({ Phase: "cancelled", Paused: false, ProgressLabel: "", ProgressRatio: 0, ProgressDetail: "" });
            Logger.Warn("Scan cancelled", `${files.length} files seen`);
            return;
          }
          const similar = SimilarAnalyzer.Run(files, scoreMin, timeHorizon, SimilarAnalyzer.PerceptualBiasFromSlider(state.settings.scan.perceptualBias));
          allGroups = [...groups, ...similar];
          Logger.Info("Similar matching complete", `${similar.length} similar groups`);
          // The live duplicate counters adopt the merged exact + similar set (the wasted figure counts EXACT groups only — the similar groups' estimates stay marked with ~ in the results).
          deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, GroupsFound: allGroups.length, DuplicateFiles: allGroups.reduce((acc, group) => acc + group.Members.length, 0), WastedLive: allGroups.reduce((acc, group) => acc + (group.Kind === "Exact" ? group.Wasted : 0), 0) } }));
          SetLiveScanStats({ GroupsFound: allGroups.length, DuplicateFiles: allGroups.reduce((acc, group) => acc + group.Members.length, 0), WastedLive: allGroups.reduce((acc, group) => acc + (group.Kind === "Exact" ? group.Wasted : 0), 0) });
        }
        // The completion state (the Interface setting gates the tab jump — a user reading the Scan tab stays put). The results adopt the CURRENT tree epoch — a later restore/disposition/organization bumps the epoch and the results table wakes its staleness banner.
        deps.WriteState((prev) => ({
 ...prev,
          files: [...files],
          groups: allGroups,
          // StageStartedAt carries the COMPLETION stamp now (the duration card's settled branch reads it as the end time — it used to hold the LAST STAGE's start, so a scan with a 5-minute similar pass reported a duration 5 minutes short).
          scan: { ...prev.scan, Phase: "done", FilesSeen: files.length, FilesFiltered: enumFiltered, BytesSeen: files.reduce((acc, f) => acc + f.Size, 0), Rate: files.length / Math.max(0.001, (Date.now() - startedAt - pausedMs) / 1000), StageStartedAt: Date.now() },
          progress: null,
          expanded: allGroups.length > 0 ? new Set([allGroups[0].GroupIdx]) : new Set(),
          tab: deps.ReadState().settings.ui.jumpToResults ? "results" : prev.tab,
          scanLocked: false,
          resultsVersion: prev.treeVersion,
        }));
        // The live store's completion snapshot (the chips keep the final figures after the last tick).
        SetLiveScanStats({ Phase: "done", Paused: false, FilesSeen: files.length, FilesFiltered: enumFiltered, BytesSeen: files.reduce((acc, f) => acc + f.Size, 0), Rate: files.length / Math.max(0.001, (Date.now() - startedAt - pausedMs) / 1000), StageStartedAt: Date.now(), ProgressLabel: "", ProgressRatio: 1, ProgressDetail: "", Governor: false, GpuJobsServed: ctx.Pool.GpuJobsServed });
        // The completion toast.
        const wasted = allGroups.reduce((acc, group) => acc + group.Wasted, 0);
        // The fresh-results reset note: a completed scan REPLACES the results, so the previous selection and the ticked keepers clear (their indices pointed into the old table). The note names it — a user whose 33 ticked keepers vanished used to read "0 members selected" as a bug.
        const hadSelection = priorSelection > 0 || priorKeepers > 0;
        const resetNote = hadSelection ? ` · the previous selection (${priorSelection.toLocaleString()} members) and keeper ticks (${priorKeepers.toLocaleString()}) cleared — the fresh results replaced the old table` : "";
        // The digest-cache close-out (the digests this scan never computed because the dictionary served them).
        const cacheHits = deps.ReadState().scan.CacheHits;
        const cacheNote = cacheHits > 0 ? ` · ${cacheHits.toLocaleString()} digests served from the cache` : "";
        // The honest-failure suffix (files whose digest could not be computed — a GPU lane that died mid-scan, a vanished or unreadable file: they can NEVER group, so the completion must name them instead of reading as a clean empty result).
        const failedDigests = quickFailures + fastFailures + fullFailures;
        if (failedDigests > 0) {
          const failedNote = `${failedDigests.toLocaleString()} file${failedDigests === 1 ? "" : "s"} could not be read or hashed and stayed ungrouped — see the operations log`;
          if (allGroups.length === 0) {
            deps.Toast(`No duplicate groups could be confirmed — ${failedNote}. The tree is INCOMPLETE, not empty: fix the failing reads (or retry after clearing the digest cache) and scan again.`, "warning", "Scan finished with failures");
          } else {
            deps.Toast(`Scan complete: ${allGroups.length.toLocaleString()} duplicate groups, ${FormatBytes(wasted)} reclaimable — ${failedNote}.${cacheNote}${resetNote}`, "success", "Scan finished");
          }
        } else if (allGroups.length === 0) {
          deps.Toast(`The scan finished: no duplicates found among ${files.length.toLocaleString()} files${cacheNote}.${resetNote}`, "info", "Scan finished");
        } else {
          deps.Toast(`Scan complete: ${allGroups.length.toLocaleString()} duplicate groups, ${FormatBytes(wasted)} reclaimable${resetNote}${cacheNote}.`, "success", "Scan finished", { Label: "View results", Run: () => deps.WriteState((prev) => (prev.tab === "results" ? prev : { ...prev, tab: "results" })) });
        }
        Logger.Info("Scan complete", `${allGroups.length} groups, ${FormatBytes(wasted)} wasted`);
        // The home-lab webhook: one loopback POST of the scan summary fires when a dashboard endpoint is configured (the setting ships empty — nothing posts unless the user opts in; the main process refuses any non-loopback URL, so the summary never leaves the machine).
        const webhookUrl = deps.ReadState().settings.integrations?.webhookUrl;
        if (webhookUrl) {
          void import("@/lib/dupexam/compliance").then(({ PostScanSummary }) => {
            PostScanSummary(webhookUrl, {
              App: `${APP_NAME} ${APP_VERSION}`,
              At: new Date().toISOString(),
              Files: files.length,
              Groups: allGroups.length,
              WastedBytes: wasted,
              FailedDigests: failedDigests,
              CacheHits: cacheHits,
            }).then((posted) => {
              if (!posted.Ok) { Logger.Warn("The scan-summary webhook did not post", posted.Reason); }
            });
          }).catch(() => undefined);
        }
        // The strategy suggestion (the newest-mtime spread picks the statistically strongest default — offered once, declined forever-for-this-scan).
        if (allGroups.length > 3) {
          let strategyChosen = false;
          try {
            strategyChosen = localStorage.getItem("dupexam.strategy.chosen") === "1";
          } catch {
            // Storage unavailable — the heuristic offer stays session-only.
          }
          const suggestion = SuggestStrategy(files, allGroups, state.settings.behavior.defaultStrategy, state.settings.behavior.defaultStrategy !== "KeepNewest" || strategyChosen);
          if (suggestion) {
            deps.SetSuggestion(suggestion.Id);
          }
        }
      } catch (error) {
        // The failure path (the state settles FIRST — scanLocked flips off and the sidebar unlocks — then the toast narrates).
        deps.WriteState((prev) => ({ ...prev, scan: { ...prev.scan, Phase: "error" }, progress: null, scanLocked: false }));
        SetLiveScanStats({ Phase: "error", Paused: false, ProgressLabel: "", ProgressRatio: 0, ProgressDetail: "" });
        const detail = String((error as Error)?.message ?? error);
        deps.Toast(`The scan failed: ${detail}`, "danger", "Scan error");
        Logger.Critical("Scan failed", detail);
      } finally {
        // The governor + GPU publisher release (a later scan owns its own context).
        ctx.ThroughputProbe = null;
        ctx.OnLanesChanged = null;
        ctx.Pool.OnGpuStatus = null;
        // The probe flag clear (a scan that finished BEFORE the adapter handshake landed left the row reading "probing the WebGPU adapter…" forever — the singleton keeps probing in the background, and its late answer would land on a detached handler; the idle store must not carry the stale flag).
        SetLiveScanStats({ Governor: false, GpuProbe: false });
        // The persistent-digest flush (everything this scan computed persists for the next one — a cancelled scan keeps the digests it finished hashing; the write failures already named themselves at capture time).
        if (overlap.Capture) {
          await overlap.Capture.Flush();
        }
        // The cancel slot release (a later scan owns its own context).
        liveCtx = null;
        // The live-roots registry release (a later scan re-fills it at its own start).
        liveScanRoots = [];
        // The one pool teardown (the scan's single spin-up/shutdown pair).
        ctx.Shutdown();
      }
    })();
  };

  return { RunScan, ParkCriteria, ParkCheckpointFiles, CancelInFlight };
}

/** The guarded File resolution for the perceptual pass (no FileCache here — a one-shot read). */
async function ResolveFileSafe(record: FileRecord, roots: ScanRoot[]): Promise<File> {
  const root = roots[record.RootIdx];
  if (!root?.Granted) {
    return new File([], "");
  }
  const rel = record.Path.slice(root.Name.length + 1);
  try {
    const file = await root.Granted.GetFile(rel);
    return file ?? new File([], "");
  } catch {
    return new File([], "");
  }
}

