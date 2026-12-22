/** The desktop GPU-failure reproduction: the WebGPU quick-hash lane that engages (GpuReady Ok) and then fails every batch — the exact "no duplicates found on a copied folder" field report. The suite pins the CURRENT behavior so the fix can be proven against it. */
import { describe, expect, it, vi } from "vitest";
import { HashQuick, HashFast, HashFull, VerifyIdentical } from "@/lib/dupexam/worker-core";
import type { HashJob, GpuReadyMessage } from "@/lib/dupexam/hash-worker";
import { CreateScanRunner } from "@/components/dupexam/ide-scan";
import { DefaultSettings } from "@/lib/dupexam/settings";
import { EmptyFilter } from "@/lib/dupexam/results";
import { GrantedRoot, ToScanRootRecord } from "@/lib/dupexam/fs-compat";
import type { IdeState, Toast } from "@/components/dupexam/ide-types";

/** The lane kit: CPU lanes run the REAL cores; the GPU lane replies a successful handshake and then fails every job (the field-failure shape: the adapter handshakes, the dispatches die). */
const LaneKit = vi.hoisted(() => {
  class FakeCpuLane {
    onmessage: ((event: { data: never }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    private tail: Promise<void> = Promise.resolve();
    postMessage(data: HashJob): void {
      this.tail = this.tail.then(() => this.Process(data)).catch(() => undefined);
    }
    terminate(): void {
      this.tail = Promise.resolve();
    }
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
  /** The failing GPU lane: handshakes OK (so the pool routes every SHA-256 quick job to it), then every job settles as a failure. */
  class FakeGpuLane {
    onmessage: ((event: { data: never }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    /** The jobs received (the assertions read them). */
    received: HashJob[] = [];
    constructor() {
      setTimeout(() => {
        const ready: GpuReadyMessage = { Kind: "GpuReady", Ok: true, Label: "Fake ANGLE adapter" };
        this.onmessage?.({ data: ready as never });
      }, 0);
    }
    postMessage(data: HashJob & { Kind?: string }): void {
      if (data && data.Kind === "GpuProbe") {
        const ready: GpuReadyMessage = { Kind: "GpuReady", Ok: true, Label: "Fake ANGLE adapter" };
        this.onmessage?.({ data: ready as never });
        return;
      }
      this.received.push(data as HashJob);
      const id = data.Id;
      setTimeout(() => {
        this.onmessage?.({ data: { Kind: "Start", Id: id } as never });
        this.onmessage?.({ data: { Id: id, Ok: false, Result: "the GPU batch failed: a device error (simulated)" } as never });
      }, 0);
    }
    terminate(): void {
      // No-op.
    }
  }
  const gpuLanes: FakeGpuLane[] = [];
  return { FakeCpuLane, FakeGpuLane, gpuLanes };
});

vi.mock("@/lib/dupexam/hash-worker", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dupexam/hash-worker")>();
  return {
    ...actual,
    CreateHashWorker: (): Worker => new LaneKit.FakeCpuLane() as unknown as Worker,
    CreateGpuWorker: (): Worker => {
      const lane = new LaneKit.FakeGpuLane();
      LaneKit.gpuLanes.push(lane);
      return lane as unknown as Worker;
    },
    HasWebGpu: (): boolean => true,
    AcquireGpuWorker: (): Worker | null => {
      const lane = new LaneKit.FakeGpuLane();
      LaneKit.gpuLanes.push(lane);
      return lane as unknown as Worker;
    },
  };
});

vi.mock("@/lib/dupexam/storage", () => ({
  PutRecord: vi.fn(async () => undefined),
  PutRecordBatch: vi.fn(async () => undefined),
  GetRecord: vi.fn(async () => null),
  AllRecords: vi.fn(async () => []),
  DeleteRecord: vi.fn(async () => undefined),
  ClearStore: vi.fn(async () => undefined),
  CountRecords: vi.fn(async () => 0),
  DeleteOldestByIndex: vi.fn(async () => 0),
  RecordOperation: vi.fn(async () => undefined),
}));

function MemFile(name: string, bytes: Uint8Array, lastModified: number): File {
  return new File([bytes as unknown as BlobPart], name, { lastModified, type: "application/octet-stream" });
}

function InputRoot(name: string, image: { rel: string; bytes: Uint8Array; mtime: number }[]): ReturnType<typeof ToScanRootRecord> {
  const granted = new GrantedRoot(name, null, "input");
  granted.LoadFiles(image.map((entry) => ({ file: MemFile(entry.rel.split("/").pop() ?? entry.rel, entry.bytes, entry.mtime), relPath: entry.rel })));
  return ToScanRootRecord(granted, granted.Files.size);
}

function MakeState(patch: Record<string, unknown> = {}): IdeState {
  const settings = DefaultSettings();
  return {
    tab: "scan", roots: [], files: [], groups: [], selected: new Set<number>(), keepers: new Set<number>(),
    scan: { Phase: "idle", Paused: false, Cancelled: false, FilesSeen: 0, FilesFiltered: 0, BytesSeen: 0, Rate: 0, StartedAt: 0, Mode: "real", BytesHashed: 0, QuickDone: 0, QuickTotal: 0, FastDone: 0, FastTotal: 0, FullDone: 0, FullTotal: 0, VerifyDone: 0, VerifyTotal: 0, Candidates: 0, PreMatches: 0, GroupsFound: 0, DuplicateFiles: 0, WastedLive: 0, CacheHits: 0, CacheFiles: 0, CacheBytes: 0, StageStartedAt: 0 },
    progress: null,
    criteria: { MinSize: settings.scan.minSize, MaxSize: "", Exts: "", Exclude: settings.scan.defaultExclude, Includes: settings.scan.defaultIncludes, SkipHidden: settings.scan.skipHidden, SkipZero: settings.scan.skipZero, Similar: settings.scan.similar, ScoreMin: settings.scan.scoreMin, TimeHorizon: settings.scan.timeHorizonDays, VerifyBytes: settings.scan.verifyBytes },
    lastScanCriteria: null, filterOnlyDiff: false, filter: EmptyFilter(), grouped: true, viewMode: "table", expanded: new Set<number>(), settings, toasts: [], paletteOpen: false, settingsOpen: false, settingsTarget: null, aux: null, wizard: null, recoveryManifest: null, restoreReport: null, recoveryRestored: false, operations: [], bottomOpen: false, sidebarOpen: true, hasFsAccess: false, canGrantFolders: true, booting: false, appWizardOpen: false, tourOpen: false, logCount: 0, scanLocked: false, presets: [], sessionRootNames: [], clipboard: [], pinned: new Set<number>(), undoStack: [], groupDetail: null, suggestedStrategy: null, scoreFloor: 0, rangeAnchor: null, checkpoint: null, rootLoading: null, organizerTechnique: null, organizerTabOpen: false, organizerPreviewOpen: false, organizerSession: null, treeVersion: 0, resultsVersion: null, ...patch,
  } as IdeState;
}

async function RunToCompletion(state: IdeState, toasts: Toast[]): Promise<IdeState> {
  const write = (updater: (prev: IdeState) => IdeState) => {
    Object.assign(state, updater(state));
  };
  const runner = CreateScanRunner({ ReadState: () => state, WriteState: write, scanAbort: { current: false }, scanPaused: { current: false }, RegisterPauseWaiter: () => Promise.resolve(), Toast: (message, level = "info", title) => { toasts.push({ Id: toasts.length + 1, Message: message, Level: level, Title: title ?? "" }); }, SetSuggestion: () => undefined });
  runner.RunScan();
  const deadline = Date.now() + 120000;
  while (["enumerate", "quick", "full", "grouping", "verify", "similar"].includes(state.scan.Phase) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
  return state;
}

function FolderImage(): { rel: string; bytes: Uint8Array; mtime: number }[] {
  const files: { rel: string; bytes: Uint8Array; mtime: number }[] = [];
  const payloads = [
    { name: "shot-001.png", size: 300000, seed: 1 },
    { name: "shot-002.png", size: 420000, seed: 2 },
    { name: "shot-003.png", size: 150000, seed: 3 },
  ];
  payloads.forEach((payload, idx) => {
    const bytes = new Uint8Array(payload.size);
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = (i * 31 + payload.seed * 17 + idx) % 251;
    }
    files.push({ rel: payload.name, bytes, mtime: 1734000000000 + idx * 1000 });
  });
  return files;
}

describe("the GPU quick-lane failure (the desktop 'no duplicates found' report)", () => {
  it("falls back to the CPU lanes when the GPU lane fails its quick jobs, so the duplicates still surface", async () => {
    const image = FolderImage();
    const state = MakeState({ roots: [InputRoot("Screenshots", image), InputRoot("Screenshots - Copy", image)] });
    const toasts: Toast[] = [];
    await RunToCompletion(state, toasts);
    // The GPU lane received the routed quick jobs (the handshake engaged it).
    expect(LaneKit.gpuLanes.length).toBeGreaterThan(0);
    expect(LaneKit.gpuLanes.some((lane) => lane.received.length > 0)).toBe(true);
    // THE FIX: the failed GPU jobs retried on the CPU lanes, the digests exist, and the identical folders produce their exact groups — never the silent zero-group "no duplicates found".
    expect(state.scan.Phase).toBe("done");
    expect(state.groups.length).toBe(3);
    expect(state.files.every((file) => file.GroupIdx >= 0)).toBe(true);
    // The success toast names the groups (the calm "no duplicates found" toast is gone).
    const noDup = toasts.find((toast) => toast.Message.includes("no duplicates"));
    expect(noDup).toBeUndefined();
    expect(toasts.some((toast) => toast.Title === "Scan finished" && toast.Level === "success")).toBe(true);
  }, 180000);
});
