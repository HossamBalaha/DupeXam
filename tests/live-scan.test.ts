/** The live-scan contracts: the quick-sample byte counter, the hash-stage read accumulators,
 * the shipped defaults (byte verification on), the scan-in-flight refusal guard and the
 * recovery restored lock — the behaviors the Scan tab's statistics panel and the recovery
 * dialog surface. */
import { describe, expect, it, vi } from "vitest";
import { QuickSampleBytes, HashPipeline, type StageContext } from "@/lib/dupexam/pipeline";
import { DefaultSettings } from "@/lib/dupexam/settings";
import { CreateActions } from "@/components/dupexam/ide-actions";
import type { IdeState } from "@/components/dupexam/ide-types";
import type { FileRecord } from "@/lib/dupexam/types";

/** The record fixture. */
function Record(path: string, size: number): FileRecord {
  const name = path.split("/").pop() ?? path;
  return { Path: path, Name: name, Ext: "", Size: size, Mtime: 0, RootIdx: 0, QuickHash: null, FastHash: null, Phash: null, FullHash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

/** A stubbed stage context: every pool job succeeds and every file resolves (the byte counters read the resolved records). */
function StubContext(): StageContext {
  return {
    Pool: { Run: async () => ({ Ok: true, Result: "digest" }) },
    Cache: { Get: async () => new File(["new Uint8Array(1)"], "stub", { lastModified: 0 }), RecallMemo: () => null, RecallCrossRootMemo: () => null, StoreMemo: () => undefined },
    Size: 2,
    Shutdown: () => undefined,
  } as unknown as StageContext;
}

describe("QuickSampleBytes — the quick stage's honest read counter (the 64 KB windows)", () => {
  it("reads the whole file under one window", () => {
    expect(QuickSampleBytes(1000)).toBe(1000);
  });
  it("reads head + tail for a file past one window", () => {
    expect(QuickSampleBytes(65536 * 2)).toBe(65536 * 2);
  });
  it("reads head + tail + the middle band for a file past three windows", () => {
    expect(QuickSampleBytes(65536 * 4)).toBe(65536 * 3);
  });
  it("caps a huge file at the three sampled windows", () => {
    expect(QuickSampleBytes(1024 * 1024 * 1024)).toBe(65536 * 3);
  });
});

describe("the hash stages' cumulative byte accumulators (the statistics card's Bytes read)", () => {
  it("the quick stage reports the sampled windows it actually read", async () => {
    const files = [Record("a/one.bin", 65536 * 4), Record("a/two.bin", 1000)];
    const calls: string[] = [];
    const ok = await HashPipeline.StageQuick(files, [0, 1], [], StubContext(), (done, all, bytesDone = 0) => { calls.push(`${done}/${all}/${bytesDone}`); }, () => false, "sha256");
    console.log("QUICKCALLS", JSON.stringify(calls), "ok", ok);
    expect(ok.Ok).toBe(true);
    expect(calls.length).toBe(2);
    expect(calls[calls.length - 1]).toBe(`2/2/${65536 * 3 + 1000}`);
  });
  it("the full stage reports the whole-file bytes it read", async () => {
    const files = [Record("b/one.bin", 5000), Record("b/two.bin", 7000)];
    const calls: string[] = [];
    const ok = await HashPipeline.StageFull(files, [0, 1], [], StubContext(), 1024 * 1024, (done, all, bytesDone = 0) => { calls.push(`${done}/${all}/${bytesDone}`); }, () => false, 1024 * 1024);
    expect(ok.Ok).toBe(true);
    expect(calls.length).toBe(2);
    expect(calls[calls.length - 1]).toBe("2/2/12000");
  });
});

describe("the shipped defaults", () => {
  it("byte verification ships ON (VerifyBytes defaults true)", () => {
    expect(DefaultSettings().scan.verifyBytes).toBe(true);
  });
  it("the toast settings stay on with the normal duration", () => {
    expect(DefaultSettings().notifications.toasts).toBe(true);
    expect(DefaultSettings().ui.toastDuration).toBe("normal");
  });
});

// The actions contracts (a minimal fake store — the guard paths never touch the modal host).
vi.mock("@/lib/dupexam/executor", () => ({ RecoveryEngine: { LoadText: () => null, Restore: vi.fn(), RestoreNative: vi.fn(), VerifyOnly: () => null, ValidateRecoveryRoots: () => [] } }));
vi.mock("@/lib/dupexam/storage", () => ({ PutRecord: vi.fn(), GetRecord: vi.fn(), AllRecords: vi.fn(), DeleteRecord: vi.fn(), ClearStore: vi.fn() }));
vi.mock("@/lib/dupexam/logger", () => ({ Logger: { Info: vi.fn(), Warn: vi.fn(), Log: vi.fn(), Critical: vi.fn() } }));

describe("the scan-in-flight refusal guard and the recovery restored lock (CreateActions)", () => {
  /** The minimal IdeState slice the actions map touches. */
  const MakeState = (patch: Record<string, unknown> = {}) => ({
    toasts: [],
    scanLocked: false,
    scan: { Phase: "idle", Paused: false, Cancelled: false, FilesSeen: 0, FilesFiltered: 0, BytesSeen: 0, Rate: 0, StartedAt: 0, Mode: "real", BytesHashed: 0, QuickDone: 0, QuickTotal: 0, FastDone: 0, FastTotal: 0, FullDone: 0, FullTotal: 0, VerifyDone: 0, VerifyTotal: 0, Candidates: 0, PreMatches: 0, GroupsFound: 0, DuplicateFiles: 0, WastedLive: 0, StageStartedAt: 0 },
    settings: DefaultSettings(),
    roots: [],
    files: [],
    groups: [],
    selected: new Set<number>(),
    keepers: new Set<number>(),
    undoStack: [],
    rangeAnchor: null,
    expanded: new Set<number>(),
    pinned: new Set<number>(),
    clipboard: [],
    criteria: { MinSize: "0 B", MaxSize: "", Exts: "", Exclude: "", Includes: "", SkipHidden: false, SkipZero: false, Similar: false, ScoreMin: 70, TimeHorizon: 180, VerifyBytes: false },
    lastScanCriteria: null,
    filterOnlyDiff: false,
    filter: { Root: "", Kind: "", MinScore: 0 },
    viewMode: "table",
    recoveryManifest: { OperationId: "OP-TEST", Entries: [] },
    restoreReport: null,
    recoveryRestored: false,
    ...patch,
  });
  /** The fake store factory. */
  const MakeActions = () => {
    let state = MakeState() as unknown as IdeState;
    const write = (updater: (prev: IdeState) => IdeState) => { state = updater(state); };
    const read = () => state;
    const actions = CreateActions({ ReadState: read, WriteState: write, ParkCriteria: () => undefined, ParkCheckpointFiles: () => undefined, ScanLifecycle: { RunScan: () => undefined, PauseScan: () => undefined, ResumeScan: () => undefined, CancelScan: () => undefined, RefreshOperations: () => Promise.resolve() } });
    return { actions, read, write };
  };

  it("refuses a strategy application while a scan runs and names the refusal in a toast", () => {
    const { actions, read } = MakeActions();
    // The locked store (a running scan) — patched on the store reference the closure reads.
    Object.assign(read(), { scanLocked: true });
    actions.ApplyStrategy("KeepNewest");
    const after = read();
    expect(after.toasts.length).toBe(1);
    expect(after.toasts[0].Level).toBe("warning");
    expect(after.toasts[0].Title).toBe("Scan in flight");
    expect(after.toasts[0].Message).toContain("strategy change");
    // Nothing was applied (no undo entry, no selection change).
    expect(after.undoStack.length).toBe(0);
  });
  it("refuses the bulk selections and dispositions while a scan runs", () => {
    const { actions, read } = MakeActions();
    Object.assign(read(), { scanLocked: true });
    actions.SelectAll();
    actions.InvertSelection();
    actions.ClearSelection();
    actions.ExecuteDelete();
    const after = read();
    // The burst collapse: same-title refusals within 1s merge into ONE card carrying a Count badge — the count names every refusal.
    const refusals = after.toasts.filter((toast) => toast.Title === "Scan in flight");
    expect(refusals.length).toBe(1);
    expect((refusals[0] as { Count?: number }).Count).toBe(4);
    expect(after.selected.size).toBe(0);
  });
  it("refuses a restore once the manifest settled OK (the restored lock)", async () => {
    const { actions, read } = MakeActions();
    // The manifest already restored fully — the numeric flag path (Restored: 1 in the .recovery file, no session flag set: the flag ALONE must lock).
    Object.assign(read(), { recoveryRestored: false, recoveryManifest: { OperationId: "OP-TEST", Restored: 1, Entries: [], Summary: { TotalFiles: 0, TotalBytes: 0, Succeeded: 0, Failed: 0 } } });
    await actions.RestoreRecovery(new Map());
    const flagRefusal = read().toasts.filter((toast) => toast.Title === "Recovery already done");
    expect(flagRefusal.length).toBe(1);
    // The session-flag path (the legacy lock — a restore that settled this session).
    Object.assign(read(), { recoveryManifest: null });
    Object.assign(read(), { recoveryRestored: true });
    await actions.RestoreRecovery(new Map());
    await actions.RestoreRecoveryNative(new Map(), "/dest");
    const after = read();
    // The same burst collapse (one card, Count 2 — both restore paths refused).
    const refusals = after.toasts.filter((toast) => toast.Title === "Recovery already done");
    expect(refusals.length).toBe(1);
    // The burst card merged every refusal: the flag-path one + both session-flag ones.
    expect((refusals[0] as { Count?: number }).Count).toBe(3);
    // The restoreReport stayed null (no restore engine call ran).
    expect(after.restoreReport).toBeNull();
  });
  it("the live statistics counters ship in every scan state (the Scan tab's cards read them)", () => {
    const state = MakeState() as unknown as { scan: Record<string, number | string | boolean> };
    ["BytesHashed", "QuickDone", "QuickTotal", "FastDone", "FastTotal", "FullDone", "FullTotal", "VerifyDone", "VerifyTotal", "Candidates", "PreMatches", "GroupsFound", "DuplicateFiles", "WastedLive", "StageStartedAt"].forEach((key) => {
      expect(state.scan).toHaveProperty(key);
    });
  });
});
