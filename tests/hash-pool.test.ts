/** The hash pool liveness suites: the heartbeat watchdog contract that replaced the byte-guessing wall clock. A job whose lane keeps posting Start/Progress pings is NEVER abandoned no matter how long it runs (the multi-GB-digest-on-a-slow-disk case), a QUEUED job never expires while its lane keeps answering, a genuinely wedged lane (2 minutes of zero progress) settles its in-flight job and requeues the rest, a silent lane (8 minutes, no start) is respawned with its jobs requeued once, and the requeue cap bounds poison jobs. The worker-core ping wiring (one ping per completed chunk) is proven directly against the real digest cores. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { HashQuick, HashFast, HashFull, VerifyIdentical } from "@/lib/dupexam/worker-core";
import { FULL_HASH_CHUNK, LARGE_FILE_NATIVE_LIMIT } from "@/lib/dupexam/config";
import { Logger } from "@/lib/dupexam/logger";
import { HashPool } from "@/lib/dupexam/pipeline";
import type { HashJob } from "@/lib/dupexam/hash-worker";

/** The fake worker kit (hoisted so the vi.mock factory can build lanes at import time). */
const LaneKit = vi.hoisted(() => {
  /** One fake lane: the pool-facing Worker surface over a scriptable reply log. */
  class FakeLane {
    /** The pool's handlers (assigned by SpawnLane). */
    onmessage: ((event: { data: never }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    /** The jobs this lane received (in order). */
    received: (HashJob & { Id: number })[] = [];
    /** The terminate flag (a respawned lane's predecessor must be dead). */
    terminated = false;
    /** Record one inbound job. */
    postMessage(data: HashJob & { Id: number }): void {
      this.received.push(data);
    }
    /** Die. */
    terminate(): void {
      this.terminated = true;
    }
    /** Reply with the GPU Ready handshake (the one-time control message — a warm singleton's cached replay posts the same shape). */
    ReplyGpuReady(ok: boolean, label: string): void {
      this.onmessage?.({ data: { Kind: "GpuReady", Ok: ok, Label: label } as never });
    }
    /** Reply with a liveness ping. */
    Reply(kind: "Start" | "Progress", id: number): void {
      this.onmessage?.({ data: { Kind: kind, Id: id } as never });
    }
    /** Reply with a done result. */
    ReplyDone(id: number, ok: boolean, result: string | boolean | null): void {
      this.onmessage?.({ data: { Id: id, Ok: ok, Result: result } as never });
    }
  }
  /** Every lane ever spawned (the respawn assertions read the tail). */
  const spawned: FakeLane[] = [];
  return { FakeLane, spawned };
});

/** The hash-worker module mock: real contracts + IsHashPing, fake lanes. */
vi.mock("@/lib/dupexam/hash-worker", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dupexam/hash-worker")>();
  return {
    ...actual,
    CreateHashWorker: (): Worker => {
      const lane = new LaneKit.FakeLane();
      LaneKit.spawned.push(lane);
      return lane as unknown as Worker;
    },
  };
});

/** A synthetic File over in-memory bytes (the pool only reads .size for the dispatch; the cores read .slice). */
class MemoryFile extends File {
  private readonly data: Uint8Array;
  constructor(bytes: Uint8Array, name = "mem.bin") {
    super([bytes as unknown as BlobPart], name, { type: "application/octet-stream" });
    this.data = bytes;
  }
  get size(): number {
    return this.data.length;
  }
  slice(start?: number, end?: number): Blob {
    const from = start ?? 0;
    const to = Math.min(end ?? this.data.length, this.data.length);
    return new Blob([this.data.subarray(from, to) as unknown as BlobPart]);
  }
}

/** The settled-outcome probe: a promise that records its resolution the instant it lands. */
function Probe(promise: Promise<{ Ok: boolean; Result: string | boolean | null }>): { Done: boolean; Ok: boolean | null; Result: string | boolean | null } {
  const probe = { Done: false, Ok: null as boolean | null, Result: null as string | boolean | null };
  void promise.then((outcome) => {
    probe.Done = true;
    probe.Ok = outcome.Ok;
    probe.Result = outcome.Result;
  });
  return probe;
}

/** A File whose reported size is decoupled from its (empty) backing bytes — the dispatch only reads .size, so a 50 GB job costs zero memory in the test. */
class SizedFile extends File {
  private readonly fakeSize: number;
  constructor(size: number, name = "f") {
    super([new Uint8Array(0)], name, { type: "application/octet-stream" });
    this.fakeSize = size;
  }
  get size(): number {
    return this.fakeSize;
  }
}

/** One tiny file handle per test need (only .size reaches the dispatch). */
function Payload(size: number): { Mode: "Full"; File: File } {
  return { Mode: "Full", File: new SizedFile(size) };
}

describe("the hash pool liveness watchdog", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    LaneKit.spawned.length = 0;
    Logger.Clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("dispatches to the least-loaded lane — a busy lane never attracts the next job", () => {
    // The pool of two lanes.
    const pool = new HashPool(2);
    const [laneA, laneB] = LaneKit.spawned;
    // The first two jobs spread one per lane (the cursor rotates across equal lanes).
    void pool.Run(Payload(1000));
    void pool.Run(Payload(1000));
    expect(laneA.received).toHaveLength(1);
    expect(laneB.received).toHaveLength(1);
    // The third job (queued while both lanes hold one) lands on the lane with the FEWER queued bytes.
    void pool.Run(Payload(100));
    expect(LaneKit.spawned.filter((lane) => lane.received.length === 2)).toHaveLength(1);
    pool.Shutdown();
  });

  it("NEVER abandons a job whose lane keeps reporting progress (the multi-GB slow-disk case)", async () => {
    // The pool of one lane.
    const pool = new HashPool(1);
    const lane = LaneKit.spawned[0];
    // The job starts.
    const probe = Probe(pool.Run(Payload(50 * 1024 * 1024 * 1024)));
    lane.Reply("Start", 1);
    // Twenty minutes of hashing, one progress ping per simulated minute — the OLD wall clock (45s + 60s/GB ≈ 50 min for a 50 GB file, times the queued-ahead multiplier) killed far younger jobs than this.
    for (let minute = 0; minute < 20; minute += 1) {
      vi.advanceTimersByTime(60_000);
      lane.Reply("Progress", 1);
    }
    expect(probe.Done).toBe(false);
    // The completion resolves normally afterwards.
    lane.ReplyDone(1, true, "digest");
    await vi.advanceTimersByTimeAsync(0);
    expect(probe.Done).toBe(true);
    expect(probe.Ok).toBe(true);
    expect(probe.Result).toBe("digest");
    pool.Shutdown();
  });

  it("never expires a QUEUED job while its lane keeps answering (the behind-a-giant-digest case)", async () => {
    // The pool of ONE lane — the second job MUST queue behind the first.
    const pool = new HashPool(1);
    const lane = LaneKit.spawned[0];
    // The first job hashes with pings for a simulated half hour.
    const first = Probe(pool.Run(Payload(1)));
    const second = Probe(pool.Run(Payload(1)));
    expect(lane.received).toHaveLength(2);
    lane.Reply("Start", 1);
    for (let minute = 0; minute < 30; minute += 1) {
      vi.advanceTimersByTime(60_000);
      lane.Reply("Progress", 1);
    }
    // The queued job survived the entire wait (the old count-based leash expired it at ~90s and killed the healthy lane mid-digest).
    expect(second.Done).toBe(false);
    // The lane drains both jobs.
    lane.ReplyDone(1, true, "a");
    lane.Reply("Start", 2);
    lane.ReplyDone(2, true, "b");
    await vi.advanceTimersByTimeAsync(0);
    expect(first.Ok).toBe(true);
    expect(second.Ok).toBe(true);
    // No abandonment warnings fired for a lane that kept reporting.
    expect(Logger.Entries.some((entry) => entry.Level === "warn" && entry.Message.includes("abandoned"))).toBe(false);
    pool.Shutdown();
  });

  it("settles a genuinely wedged job (2 minutes of zero progress), respawns the lane and requeues its queued job", async () => {
    // The pool of two lanes.
    const pool = new HashPool(2);
    // The 100-byte jobs land together on one lane (the least-loaded byte pick); the 1000-byte job on the other.
    const wedged = Probe(pool.Run(Payload(100)));
    const alive = Probe(pool.Run(Payload(1000)));
    const queued = Probe(pool.Run(Payload(100)));
    // The lane that will wedge (holds the started job 1 AND the queued job 3) and the healthy lane (job 2).
    const wedgedLane = LaneKit.spawned.find((lane) => lane.received.length === 2) ?? LaneKit.spawned[0];
    const holdingLane = LaneKit.spawned.find((lane) => lane.received.length === 1) ?? LaneKit.spawned[1];
    expect(wedgedLane).not.toBe(holdingLane);
    wedgedLane.Reply("Start", 1);
    holdingLane.Reply("Start", 2);
    // The wedged lane goes silent mid-digest while the healthy lane keeps reporting; the full idle window passes.
    for (let tick = 0; tick < 12; tick += 1) {
      await vi.advanceTimersByTimeAsync(10_000);
      holdingLane.Reply("Progress", 2);
    }
    // The wedged job settles as a failure and the lane is respawned.
    expect(wedged.Done).toBe(true);
    expect(wedged.Ok).toBe(false);
    expect(wedgedLane.terminated).toBe(true);
    expect(LaneKit.spawned.length).toBe(3);
    // The queued job (id 3) was requeued onto the fresh lane.
    const respawned = LaneKit.spawned[2];
    expect(respawned.received.map((job) => job.Id)).toEqual([3]);
    // The fresh lane runs it to completion; the healthy lane finishes its own job.
    respawned.Reply("Start", 3);
    respawned.ReplyDone(3, true, "ok");
    holdingLane.ReplyDone(2, true, "ok");
    await vi.advanceTimersByTimeAsync(0);
    expect(queued.Ok).toBe(true);
    expect(alive.Ok).toBe(true);
    // The silence-floor path never fires for the lanes that kept answering.
    expect(LaneKit.spawned.length).toBe(3);
    expect(wedgedLane.terminated).toBe(true);
    pool.Shutdown();
  });

  it("respawns a lane that dies silently before starting its job (the 8-minute silence floor)", async () => {
    // The pool of one lane.
    const pool = new HashPool(1);
    const lane = LaneKit.spawned[0];
    // The job is dispatched but the worker never posts Start (a worker killed without an error event).
    const probe = Probe(pool.Run(Payload(1)));
    vi.advanceTimersByTime(120_000);
    expect(probe.Done).toBe(false);
    vi.advanceTimersByTime(360_000);
    // The silence floor fired: the lane was respawned and the job requeued (not abandoned).
    expect(lane.terminated).toBe(true);
    expect(LaneKit.spawned.length).toBe(2);
    const respawned = LaneKit.spawned[1];
    expect(respawned.received.map((job) => job.Id)).toEqual([1]);
    respawned.Reply("Start", 1);
    respawned.ReplyDone(1, true, "fine");
    await vi.advanceTimersByTimeAsync(0);
    expect(probe.Ok).toBe(true);
    pool.Shutdown();
  });

  it("caps the requeue at ONE displacement — a poison job settles as a failure instead of looping", async () => {
    // The pool of one lane.
    const pool = new HashPool(1);
    // The job is dispatched; the lane never starts it.
    const probe = Probe(pool.Run(Payload(1)));
    // The first silence floor respawns and requeues.
    await vi.advanceTimersByTimeAsync(480_000);
    expect(LaneKit.spawned.length).toBe(2);
    // The second lane ALSO goes silent — the requeue cap settles the job.
    await vi.advanceTimersByTimeAsync(480_000);
    expect(probe.Done).toBe(true);
    expect(probe.Ok).toBe(false);
    pool.Shutdown();
  });

  it("requeues (not fails) the jobs a CRASHED lane was holding", async () => {
    // The pool of one lane.
    const pool = new HashPool(1);
    const lane = LaneKit.spawned[0];
    // Two jobs: one started, one queued.
    const started = Probe(pool.Run(Payload(1)));
    const queued = Probe(pool.Run(Payload(1)));
    lane.Reply("Start", 1);
    // The lane crashes (the worker error event fires).
    lane.onerror?.();
    // The crashed lane is replaced and BOTH jobs requeue onto the fresh lane.
    expect(lane.terminated).toBe(true);
    const respawned = LaneKit.spawned[1];
    expect(respawned.received.map((job) => job.Id)).toEqual([1, 2]);
    respawned.Reply("Start", 1);
    respawned.ReplyDone(1, true, "a");
    respawned.Reply("Start", 2);
    respawned.ReplyDone(2, true, "b");
    await vi.advanceTimersByTimeAsync(0);
    expect(started.Ok).toBe(true);
    expect(queued.Ok).toBe(true);
    pool.Shutdown();
  });
});

describe("the GPU accelerator lane (the session-singleton contract)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    LaneKit.spawned.length = 0;
    Logger.Clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends the GpuProbe re-adoption handshake the moment it adopts a GPU worker (a warm singleton replays its cached Ready — no second requestAdapter)", () => {
    const gpu = new LaneKit.FakeLane();
    const pool = new HashPool(2, gpu as unknown as Worker);
    // The adoption probe is the FIRST message the lane receives.
    expect(gpu.received[0]).toMatchObject({ Kind: "GpuProbe" });
    pool.Shutdown();
  });

  it("a warm worker's cached GpuReady flips the SHA-256 quick routing to the GPU lane and the status callback fires", async () => {
    const gpu = new LaneKit.FakeLane();
    const pool = new HashPool(2, gpu as unknown as Worker);
    const statuses: { Label: string; Engaged: boolean }[] = [];
    pool.OnGpuStatus = (label, engaged) => statuses.push({ Label: label, Engaged: engaged });
    // The cached replay (no probe latency — the handshake is an answer, not a question).
    gpu.ReplyGpuReady(true, "Test Adapter");
    expect(statuses).toEqual([{ Label: "Test Adapter", Engaged: true }]);
    // A SHA-256 quick job now routes to the GPU lane (slot 0), not the CPU lanes.
    const job = Probe(pool.Run({ Mode: "Quick", File: new SizedFile(1024), Algo: "sha256" }));
    expect(gpu.received.some((message) => (message as { Kind?: string; Mode?: string }).Mode === "Quick")).toBe(true);
    gpu.ReplyDone(1, true, "abc");
    await vi.advanceTimersByTimeAsync(0);
    expect(job.Ok).toBe(true);
    pool.Shutdown();
  });

  it("a refused handshake retires the GPU slot (its device destroyed first), poisons nothing else, and quick jobs ride the CPU lanes", async () => {
    const gpu = new LaneKit.FakeLane();
    const pool = new HashPool(2, gpu as unknown as Worker);
    const statuses: { Label: string; Engaged: boolean }[] = [];
    pool.OnGpuStatus = (label, engaged) => statuses.push({ Label: label, Engaged: engaged });
    gpu.ReplyGpuReady(false, "requestAdapter returned no adapter");
    expect(statuses).toEqual([{ Label: "requestAdapter returned no adapter", Engaged: false }]);
    // The refusal path released the worker: the device-destroy control message landed BEFORE the terminate (which fires on the delayed timer).
    expect(gpu.received.some((message) => (message as { Kind?: string }).Kind === "GpuShutdown")).toBe(true);
    vi.advanceTimersByTime(40);
    expect(gpu.terminated).toBe(true);
    // The quick job now rides a CPU lane.
    const job = Probe(pool.Run({ Mode: "Quick", File: new SizedFile(1024), Algo: "sha256" }));
    const cpuLane = LaneKit.spawned.find((lane) => lane !== gpu);
    expect(cpuLane?.received.some((message) => (message as { Mode?: string }).Mode === "Quick")).toBe(true);
    expect(gpu.received.some((message) => (message as { Mode?: string }).Mode === "Quick")).toBe(false);
    cpuLane?.ReplyDone(1, true, "abc");
    await vi.advanceTimersByTimeAsync(0);
    expect(job.Ok).toBe(true);
    pool.Shutdown();
  });
});

describe("the worker-core progress pings (one ping per completed chunk)", () => {
  /** The counting pinger. */
  function Counter(): { Count(): number; Ping(): void } {
    let count = 0;
    return { Count: () => count, Ping: () => { count += 1; } };
  }

  it("HashQuick pings once when the three parallel window reads land", async () => {
    const counter = Counter();
    await HashQuick(new MemoryFile(new Uint8Array(256 * 1024).fill(1)), "sha256", counter.Ping);
    // The head/middle/tail windows read IN PARALLEL now — one liveness ping once they all land.
    expect(counter.Count()).toBe(1);
  });

  it("HashFast pings once per streamed chunk", async () => {
    const counter = Counter();
    // Exactly two chunks at the shipped 8 MB chunk size.
    const bytes = new Uint8Array(FULL_HASH_CHUNK * 2).fill(2);
    await HashFast(new MemoryFile(bytes), counter.Ping);
    expect(counter.Count()).toBe(2);
  });

  it("HashFull pings through the chunked native pre-read and still digests exactly", async () => {
    const counter = Counter();
    // A file under the native limit (32 MB) rides the chunked pre-read + subtle path.
    const bytes = new Uint8Array(4 * 1024 * 1024).fill(3);
    const digest = await HashFull(new MemoryFile(bytes), LARGE_FILE_NATIVE_LIMIT, FULL_HASH_CHUNK, counter.Ping);
    expect(digest).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(counter.Count()).toBe(1);
  });

  it("VerifyIdentical pings once per compared chunk", async () => {
    const counter = Counter();
    // Three 1 MB verify chunks.
    const bytes = new Uint8Array(3 * 1024 * 1024).fill(4);
    await VerifyIdentical(new MemoryFile(bytes), new MemoryFile(bytes), counter.Ping);
    expect(counter.Count()).toBe(3);
  });
});
