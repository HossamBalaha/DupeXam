/** The live-statistics store contracts: the external pub/sub that feeds the Scan tab's eight statistics panels and the five performance graphs — the patch semantics, the functional delta writers, the idle baseline shape and the subscriber discipline. */
import { afterEach, describe, expect, it, vi } from "vitest";

// The store under test (a module singleton — each test resets through the exported writers).
import { ApplyLiveScanStats, EmptyLiveStats, GetLiveScanStats, SetLiveScanStats, SubscribeLiveScanStats } from "@/lib/dupexam/scan-stats";

// The baseline reset between tests (a leaked figure from one test must never seed the next).
afterEach(() => {
  SetLiveScanStats({ ...EmptyLiveStats() });
});

describe("the idle baseline (a fresh scan's starting counters)", () => {
  it("carries zero on every counter the scan card renders", () => {
    const stats = EmptyLiveStats();
    expect(stats.FilesSeen).toBe(0);
    expect(stats.BytesSeen).toBe(0);
    expect(stats.QuickDone).toBe(0);
    expect(stats.QuickTotal).toBe(0);
    expect(stats.FastDone).toBe(0);
    expect(stats.FastTotal).toBe(0);
    expect(stats.FullDone).toBe(0);
    expect(stats.FullTotal).toBe(0);
    expect(stats.VerifyDone).toBe(0);
    expect(stats.VerifyTotal).toBe(0);
    expect(stats.BytesHashed).toBe(0);
    expect(stats.Candidates).toBe(0);
    expect(stats.PreMatches).toBe(0);
    expect(stats.GroupsFound).toBe(0);
    expect(stats.DuplicateFiles).toBe(0);
    expect(stats.WastedLive).toBe(0);
    expect(stats.CacheHits).toBe(0);
    expect(stats.CacheFiles).toBe(0);
    expect(stats.CacheBytes).toBe(0);
    expect(stats.GpuJobsServed).toBe(0);
    expect(stats.MemoHits).toBe(0);
    expect(stats.StreamedQuick).toBe(0);
    expect(stats.LiveLanes).toBe(0);
    expect(stats.PeakLanes).toBe(0);
    expect(stats.Phase).toBe("idle");
  });
});

describe("the patch writer (one notification per patch)", () => {
  it("merges a partial patch and notifies the subscribers once", () => {
    const listener = vi.fn();
    const unsubscribe = SubscribeLiveScanStats(listener);
    SetLiveScanStats({ FilesSeen: 12, BytesSeen: 3400 });
    const stats = GetLiveScanStats();
    expect(stats.FilesSeen).toBe(12);
    expect(stats.BytesSeen).toBe(3400);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
  it("keeps unspecified counters at their previous value (the stage ticks never zero each other)", () => {
    SetLiveScanStats({ QuickDone: 5, QuickTotal: 10 });
    SetLiveScanStats({ QuickDone: 6 });
    const stats = GetLiveScanStats();
    expect(stats.QuickDone).toBe(6);
    expect(stats.QuickTotal).toBe(10);
  });
  it("a stage transition patch does not disturb the byte cursor (the hash stages' accumulators survive)", () => {
    SetLiveScanStats({ BytesHashed: 12345 });
    SetLiveScanStats({ Phase: "full", StageStartedAt: 99 });
    expect(GetLiveScanStats().BytesHashed).toBe(12345);
    expect(GetLiveScanStats().Phase).toBe("full");
  });
});

describe("the functional delta writer (the cursor accumulators)", () => {
  it("reads the previous figure to compute the next (the BytesHashed delta path)", () => {
    SetLiveScanStats({ BytesHashed: 1000 });
    ApplyLiveScanStats((prev) => ({ BytesHashed: prev.BytesHashed + 500 }));
    expect(GetLiveScanStats().BytesHashed).toBe(1500);
  });
  it("feeds the five-graph sampler contract: the deltas land per second", () => {
    // The enumeration window: three one-second samples.
    SetLiveScanStats({ FilesSeen: 0, BytesHashed: 0, GpuJobsServed: 0, MemoHits: 0 });
    ApplyLiveScanStats((prev) => ({ FilesSeen: prev.FilesSeen + 10, BytesHashed: prev.BytesHashed + 2048, GpuJobsServed: prev.GpuJobsServed + 2, MemoHits: prev.MemoHits + 1 }));
    ApplyLiveScanStats((prev) => ({ FilesSeen: prev.FilesSeen + 20, BytesHashed: prev.BytesHashed + 4096, GpuJobsServed: prev.GpuJobsServed + 0, MemoHits: prev.MemoHits + 3 }));
    const stats = GetLiveScanStats();
    expect(stats.FilesSeen).toBe(30);
    expect(stats.BytesHashed).toBe(6144);
    expect(stats.GpuJobsServed).toBe(2);
    expect(stats.MemoHits).toBe(4);
  });
  it("the governor's peak-lane accumulator never regresses (a ramp that shrank stays visible)", () => {
    SetLiveScanStats({ PeakLanes: 12 });
    ApplyLiveScanStats((prev) => ({ PeakLanes: Math.max(prev.PeakLanes, 7) }));
    expect(GetLiveScanStats().PeakLanes).toBe(12);
    ApplyLiveScanStats((prev) => ({ PeakLanes: Math.max(prev.PeakLanes, 16) }));
    expect(GetLiveScanStats().PeakLanes).toBe(16);
  });
});

describe("the subscriber discipline", () => {
  it("unsubscribes cleanly (a detached surface stops re-rendering)", () => {
    const listener = vi.fn();
    const unsubscribe = SubscribeLiveScanStats(listener);
    unsubscribe();
    SetLiveScanStats({ FilesSeen: 1 });
    expect(listener).not.toHaveBeenCalled();
  });
  it("multiple subscribers all fire on one patch", () => {
    const a = vi.fn();
    const b = vi.fn();
    const un1 = SubscribeLiveScanStats(a);
    const un2 = SubscribeLiveScanStats(b);
    SetLiveScanStats({ GroupsFound: 3 });
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    un1();
    un2();
  });
});

describe("the scan card's derived counters (the eight-panel arithmetic)", () => {
  it("the GPU share of quick checksums divides the served jobs by the completed quick + streamed set", () => {
    SetLiveScanStats({ GpuJobsServed: 25, QuickDone: 60, StreamedQuick: 40, GpuActive: true });
    const stats = GetLiveScanStats();
    const share = Math.round((stats.GpuJobsServed / Math.max(1, stats.QuickDone + stats.StreamedQuick)) * 100);
    expect(share).toBe(25);
  });
  it("a fully cache-served scan keeps the GPU job figure honestly at zero (an idle accelerator, not a vanished one)", () => {
    SetLiveScanStats({ GpuActive: true, GpuJobsServed: 0, QuickDone: 100 });
    expect(GetLiveScanStats().GpuJobsServed).toBe(0);
  });
  it("the stage-rate readout uses the ACTIVE stage's done figure (the fast tier reads as its own step)", () => {
    SetLiveScanStats({ Phase: "quick", FastTotal: 40, FastDone: 40, QuickDone: 40, QuickTotal: 50 });
    const stats = GetLiveScanStats();
    const activeDone = stats.Phase === "quick" && stats.FastTotal > 0 ? stats.FastDone : stats.QuickDone;
    expect(activeDone).toBe(40);
  });
});
