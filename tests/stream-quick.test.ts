/** The enumeration-overlap quick scheduler's contracts: the streaming dispatch (only size-colliding records hash during the walk), the memo short-circuit, the failure pass-through and the abort drop. */
import { describe, expect, it } from "vitest";
import { QuickStreamScheduler, type StageContext } from "@/lib/dupexam/pipeline";
import type { FileRecord, ScanRoot } from "@/lib/dupexam/types";

/** The record fixture. */
function Record(path: string, size: number): FileRecord {
  const name = path.split("/").pop() ?? path;
  return { Path: path, Name: name, Ext: "", Size: size, Mtime: 0, RootIdx: 0, QuickHash: null, FastHash: null, Phash: null, FullHash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

/** The memo-aware stub context: records the pool dispatches and honors a seeded memo. */
function StubContext(memo?: Map<string, string>): { Context: StageContext; Runs: { Mode: string; File: File }[] } {
  const Runs: { Mode: string; File: File }[] = [];
  const memoStore = memo ?? new Map<string, string>();
  const context = {
    Pool: { Run: async (payload: { Mode: string; File: File }) => { Runs.push({ Mode: payload.Mode, File: payload.File }); return { Ok: true, Result: `digest-${Runs.length}` }; } },
    Cache: {
      Get: async () => new File([new Uint8Array(1)], "stub", { lastModified: 0 }),
      RecallMemo: (record: FileRecord) => memoStore.get(record.Path) ?? null,
      RecallCrossRootMemo: () => null,
      StoreMemo: (record: FileRecord, _kind: "Quick" | "Fast" | "Full", digest: string | null) => { if (digest !== null) { memoStore.set(record.Path, digest); } },
    },
    Size: 2,
    AutoGovernor: false,
    Shutdown: () => undefined,
  } as unknown as StageContext;
  return { Context: context, Runs };
}

/** The no-op roots fixture (the stub cache resolves every file without touching them). */
const Roots: ScanRoot[] = [];

describe("QuickStreamScheduler — the enumeration-overlap streaming pre-hash", () => {
  it("hashes only the size-colliding records while the walk feeds batches", async () => {
    const files = [Record("a/one.bin", 100), Record("a/two.bin", 100), Record("a/three.bin", 999)];
    const { Context, Runs } = StubContext();
    const scheduler = new QuickStreamScheduler(files, Roots, Context, { Algo: "sha256", ShouldAbort: () => false, IsPaused: () => false, OnWait: () => Promise.resolve(), OnProgress: () => undefined });
    // The first batch lands the colliding pair plus the singleton.
    scheduler.Add(0, 2);
    await scheduler.Finish();
    expect(Runs.length).toBe(2);
    expect(files[0].QuickHash).not.toBeNull();
    expect(files[1].QuickHash).not.toBeNull();
    // The singleton size class never dispatches.
    scheduler.Add(2, 1);
    await scheduler.Finish();
    expect(Runs.length).toBe(2);
    expect(files[2].QuickHash).toBeNull();
  });

  it("memo-seeded records never dispatch a job and count as served hits", async () => {
    const files = [Record("a/one.bin", 100), Record("a/two.bin", 100)];
    const memo = new Map<string, string>([["a/one.bin", "cached-digest"]]);
    const { Context, Runs } = StubContext(memo);
    const scheduler = new QuickStreamScheduler(files, Roots, Context, { Algo: "sha256", ShouldAbort: () => false, IsPaused: () => false, OnWait: () => Promise.resolve(), OnProgress: () => undefined });
    scheduler.Add(0, 2);
    await scheduler.Finish();
    // Only the unseeded twin dispatched.
    expect(Runs.length).toBe(1);
    expect(files[0].QuickHash).toBe("cached-digest");
    expect(scheduler.MemoHits).toBe(1);
    expect(scheduler.Done).toBe(2);
  });

  it("a failed streamed job leaves the null hash for the ordinary quick sweep to retry", async () => {
    const files = [Record("a/one.bin", 100), Record("a/two.bin", 100)];
    const Runs: { Mode: string }[] = [];
    const context = {
      Pool: { Run: async (payload: { Mode: string }) => { Runs.push({ Mode: payload.Mode }); return { Ok: false, Result: null }; } },
      Cache: { Get: async () => new File([new Uint8Array(1)], "stub", { lastModified: 0 }), RecallMemo: () => null, RecallCrossRootMemo: () => null, StoreMemo: () => undefined },
      Size: 2,
      AutoGovernor: false,
      Shutdown: () => undefined,
    } as unknown as StageContext;
    const scheduler = new QuickStreamScheduler(files, Roots, context, { Algo: "sha256", ShouldAbort: () => false, IsPaused: () => false, OnWait: () => Promise.resolve(), OnProgress: () => undefined });
    scheduler.Add(0, 2);
    await scheduler.Finish();
    expect(Runs.length).toBe(2);
    expect(files[0].QuickHash).toBeNull();
    expect(scheduler.Done).toBe(0);
  });

  it("an aborted walk drops the pending queue (the cancel contract)", async () => {
    const files = [Record("a/one.bin", 100), Record("a/two.bin", 100)];
    const { Context, Runs } = StubContext();
    let aborted = false;
    const scheduler = new QuickStreamScheduler(files, Roots, Context, { Algo: "sha256", ShouldAbort: () => aborted, IsPaused: () => false, OnWait: () => Promise.resolve(), OnProgress: () => undefined });
    aborted = true;
    scheduler.Add(0, 2);
    await scheduler.Finish();
    expect(Runs.length).toBe(0);
    expect(scheduler.Done).toBe(0);
  });

  it("the progress reporter receives the completion counters", async () => {
    const files = [Record("a/one.bin", 100), Record("a/two.bin", 100)];
    const { Context } = StubContext();
    const seen: { Done: number; Bytes: number }[] = [];
    const scheduler = new QuickStreamScheduler(files, Roots, Context, { Algo: "sha256", ShouldAbort: () => false, IsPaused: () => false, OnWait: () => Promise.resolve(), OnProgress: (done, bytes) => { seen.push({ Done: done, Bytes: bytes }); } });
    scheduler.Add(0, 2);
    await scheduler.Finish();
    expect(seen.length).toBe(2);
    expect(seen[seen.length - 1].Done).toBe(2);
  });
});
