/** The end-to-end scan regression suite — the REAL scan runner (CreateScanRunner) over REAL input-mode roots with in-process digest lanes that run the REAL worker cores. This is the suite that reproduces the field report: two byte-identical folders ("Screenshots" and "Screenshots - Copy") granted as roots must produce exact duplicate groups through the full stage chain (size → quick → full → group → verify). */
import { describe, expect, it, vi } from "vitest";
import { HashQuick, HashFast, HashFull, VerifyIdentical } from "@/lib/dupexam/worker-core";
import type { HashJob } from "@/lib/dupexam/hash-worker";
import { CreateScanRunner } from "@/components/dupexam/ide-scan";
import { DefaultSettings } from "@/lib/dupexam/settings";
import { EmptyFilter } from "@/lib/dupexam/results";
import { GrantedRoot, ToScanRootRecord } from "@/lib/dupexam/fs-compat";
import type { IdeState } from "@/components/dupexam/ide-types";
import type { Toast } from "@/components/dupexam/ide-types";

/** The in-process lane kit (hoisted so the vi.mock factory can build lanes at import time). */
const LaneKit = vi.hoisted(() => {
  /** One fake lane: the pool-facing Worker surface over the REAL digest cores, serialized per lane exactly like the real worker's queue tail. */
  class FakeLane {
    /** The pool's handlers (assigned by SpawnLane). */
    onmessage: ((event: { data: never }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    /** The serial queue tail (one job at a time per lane — the shared hasher state must never interleave). */
    private tail: Promise<void> = Promise.resolve();
    /** Record one inbound job and run it on the lane's serial queue. */
    postMessage(data: HashJob): void {
      this.tail = this.tail.then(() => this.Process(data)).catch(() => undefined);
    }
    /** Die. */
    terminate(): void {
      this.tail = Promise.resolve();
    }
    /** Run one job with the REAL digest cores and post the result. */
    private async Process(job: HashJob): Promise<void> {
      this.onmessage?.({ data: { Kind: "Start", Id: job.Id } as never });
      try {
        let result: string | boolean | null = null;
        if (job.Mode === "Quick") {
          result = await HashQuick(job.File as File, job.Algo ?? "sha256");
        } else if (job.Mode === "Fast") {
          result = await HashFast(job.File as File);
        } else if (job.Mode === "Full") {
          result = await HashFull(job.File as File, job.NativeLimit ?? 32 * 1024 * 1024, job.FullChunk ?? 8 * 1024 * 1024);
        } else if (job.Mode === "Verify") {
          result = await VerifyIdentical(job.FileA as File, job.FileB as File);
        }
        this.onmessage?.({ data: { Id: job.Id, Ok: true, Result: result } as never });
      } catch (error) {
        this.onmessage?.({ data: { Id: job.Id, Ok: false, Result: String((error as Error)?.message ?? error) } as never });
      }
    }
  }
  return { FakeLane };
});

/** The hash-worker module mock: real contracts + the real IsHashPing, in-process lanes, no GPU. */
vi.mock("@/lib/dupexam/hash-worker", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dupexam/hash-worker")>();
  return {
    ...actual,
    CreateHashWorker: (): Worker => new LaneKit.FakeLane() as unknown as Worker,
    CreateGpuWorker: (): Worker => new LaneKit.FakeLane() as unknown as Worker,
    HasWebGpu: (): boolean => false,
    AcquireGpuWorker: (): Worker | null => null,
  };
});

/** The storage mock: an in-memory IndexedDB stand-in (the checkpoint writes and the digest-cache baseline reads land here). */
const StoreKit = vi.hoisted(() => {
  const stores = new Map<string, Map<string, unknown>>();
  const Store = (name: string) => {
    const existing = stores.get(name);
    if (existing) {
      return existing;
    }
    const fresh = new Map<string, unknown>();
    stores.set(name, fresh);
    return fresh;
  };
  return { Store, stores };
});
vi.mock("@/lib/dupexam/storage", () => ({
  PutRecord: vi.fn(async (store: string, record: { Id: string }) => {
    StoreKit.Store(store).set(record.Id, record);
  }),
  PutRecordBatch: vi.fn(async (store: string, records: { Id: string }[]) => {
    records.forEach((record) => StoreKit.Store(store).set(record.Id, record));
  }),
  GetRecord: vi.fn(async (store: string, id: string) => StoreKit.Store(store).get(id) ?? null),
  AllRecords: vi.fn(async (store: string) => [...StoreKit.Store(store).values()]),
  DeleteRecord: vi.fn(async (store: string, id: string) => {
    StoreKit.Store(store).delete(id);
  }),
  ClearStore: vi.fn(async (store: string) => {
    StoreKit.Store(store).clear();
  }),
  CountRecords: vi.fn(async (store: string) => StoreKit.Store(store).size),
  DeleteOldestByIndex: vi.fn(async () => 0),
  RecordOperation: vi.fn(async () => undefined),
}));

/** One deterministic in-memory file. */
function MemFile(name: string, bytes: Uint8Array, lastModified: number): File {
  return new File([bytes as unknown as BlobPart], name, { lastModified, type: "application/octet-stream" });
}

/** Build one input-mode root over a folder image (name → bytes). */
function InputRoot(name: string, image: { rel: string; bytes: Uint8Array; mtime: number }[]): { Root: ReturnType<typeof ToScanRootRecord>; Granted: GrantedRoot } {
  const granted = new GrantedRoot(name, null, "input");
  granted.LoadFiles(image.map((entry) => ({ file: MemFile(entry.rel.split("/").pop() ?? entry.rel, entry.bytes, entry.mtime), relPath: entry.rel })));
  return { Root: ToScanRootRecord(granted, granted.Files.size), Granted: granted };
}

/** Build the full IdeState fixture. */
function MakeState(patch: Record<string, unknown> = {}): IdeState {
  const settings = DefaultSettings();
  return {
    tab: "scan",
    roots: [],
    files: [],
    groups: [],
    selected: new Set<number>(),
    keepers: new Set<number>(),
    scan: { Phase: "idle", Paused: false, Cancelled: false, FilesSeen: 0, FilesFiltered: 0, BytesSeen: 0, Rate: 0, StartedAt: 0, Mode: "real", BytesHashed: 0, QuickDone: 0, QuickTotal: 0, FastDone: 0, FastTotal: 0, FullDone: 0, FullTotal: 0, VerifyDone: 0, VerifyTotal: 0, Candidates: 0, PreMatches: 0, GroupsFound: 0, DuplicateFiles: 0, WastedLive: 0, CacheHits: 0, CacheFiles: 0, CacheBytes: 0, StageStartedAt: 0 },
    progress: null,
    criteria: { MinSize: settings.scan.minSize, MaxSize: "", Exts: "", Exclude: settings.scan.defaultExclude, Includes: settings.scan.defaultIncludes, SkipHidden: settings.scan.skipHidden, SkipZero: settings.scan.skipZero, Similar: settings.scan.similar, ScoreMin: settings.scan.scoreMin, TimeHorizon: settings.scan.timeHorizonDays, VerifyBytes: settings.scan.verifyBytes },
    lastScanCriteria: null,
    filterOnlyDiff: false,
    filter: EmptyFilter(),
    grouped: true,
    viewMode: "table",
    expanded: new Set<number>(),
    settings,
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
    bottomOpen: false,
    sidebarOpen: true,
    hasFsAccess: false,
    canGrantFolders: true,
    booting: false,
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
    rootLoading: null, organizerTechnique: null, organizerTabOpen: false, organizerPreviewOpen: false, organizerSession: null,
    treeVersion: 0,
    resultsVersion: null,
    ...patch,
  } as IdeState;
}

/** Run the real scan runner over a state and wait for the terminal phase. */
async function RunToCompletion(state: IdeState, toasts: Toast[]): Promise<IdeState> {
  const write = (updater: (prev: IdeState) => IdeState) => {
    const next = updater(state);
    Object.assign(state, next);
  };
  const runner = CreateScanRunner({
    ReadState: () => state,
    WriteState: write,
    scanAbort: { current: false },
    scanPaused: { current: false },
    RegisterPauseWaiter: () => Promise.resolve(),
    Toast: (message, level = "info", title) => {
      toasts.push({ Id: toasts.length + 1, Message: message, Level: level, Title: title ?? "" });
    },
    SetSuggestion: () => undefined,
  });
  runner.RunScan();
  const deadline = Date.now() + 120000;
  while ((state.scan.Phase === "enumerate" || state.scan.Phase === "quick" || state.scan.Phase === "full" || state.scan.Phase === "grouping" || state.scan.Phase === "verify" || state.scan.Phase === "similar") && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
  return state;
}

/** The shared folder image — six screenshots with distinct sizes, one byte-identical pair inside the folder itself. */
function FolderImage(): { rel: string; bytes: Uint8Array; mtime: number }[] {
  const files: { rel: string; bytes: Uint8Array; mtime: number }[] = [];
  const payloads = [
    { name: "shot-001.png", size: 300000, seed: 1 },
    { name: "shot-002.png", size: 420000, seed: 2 },
    { name: "shot-003.png", size: 150000, seed: 3 },
    { name: "shot-004.png", size: 640000, seed: 4 },
    { name: "shot-005.png", size: 260000, seed: 5 },
  ];
  payloads.forEach((payload, idx) => {
    // A deterministic pseudo-random body per file (distinct per name and size).
    const bytes = new Uint8Array(payload.size);
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = (i * 31 + payload.seed * 17 + idx) % 251;
    }
    files.push({ rel: payload.name, bytes, mtime: 1734000000000 + idx * 1000 });
  });
  // The byte-identical pair inside one folder (the classic "copied the file inside the same folder" case).
  files.push({ rel: "shot-006.png", bytes: files[1].bytes, mtime: 1734000000000 });
  return files;
}

describe("the end-to-end scan over two identical folders", () => {
  it("finds every duplicate when a folder and its copy are granted as two roots (Screenshots + Screenshots - Copy)", async () => {
    const image = FolderImage();
    const first = InputRoot("Screenshots", image);
    const second = InputRoot("Screenshots - Copy", image);
    const state = MakeState({ roots: [first.Root, second.Root] });
    const toasts: Toast[] = [];
    await RunToCompletion(state, toasts);
    // The scan must finish cleanly.
    expect(state.scan.Phase).toBe("done");
    // Six distinct files per folder + one internal duplicate pair = the internal pair groups once per folder plus every file pairs with its copy: 6 exact groups (each file × 2 roots) + 1 internal pair group... the internal pair (shot-002/shot-006) actually merges with the cross-folder copies into one 4-member group.
    const exact = state.groups.filter((group) => group.Kind === "Exact");
    expect(exact.length).toBe(5);
    // Every file appears in a group.
    expect(state.files.every((file) => file.GroupIdx >= 0)).toBe(true);
    // The 4-member group (shot-002 in both folders + shot-006 in both folders).
    const quad = exact.find((group) => group.Members.length === 4);
    expect(quad).toBeDefined();
    // No failure toast.
    expect(toasts.filter((toast) => toast.Level === "danger").length).toBe(0);
  }, 180000);

  it("finds the duplicates when the PARENT folder (containing the folder and its copy) is the single granted root", async () => {
    const image = FolderImage();
    // The parent tree: Screenshots/* and Screenshots - Copy/* with identical bytes.
    const parentImage = [
      ...image.map((entry) => ({ rel: `Screenshots/${entry.rel}`, bytes: entry.bytes, mtime: entry.mtime })),
      ...image.map((entry) => ({ rel: `Screenshots - Copy/${entry.rel}`, bytes: entry.bytes, mtime: entry.mtime })),
    ];
    const parent = InputRoot("Pictures", parentImage);
    const state = MakeState({ roots: [parent.Root] });
    const toasts: Toast[] = [];
    await RunToCompletion(state, toasts);
    expect(state.scan.Phase).toBe("done");
    const exact = state.groups.filter((group) => group.Kind === "Exact");
    expect(exact.length).toBe(5);
    expect(state.files.every((file) => file.GroupIdx >= 0)).toBe(true);
  }, 180000);
});
