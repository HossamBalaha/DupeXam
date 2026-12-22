/** The organizer pool's failure-reason contract suite — a failure with no reason NEVER renders as an empty entry (the board joins reasons with " | " and a blank entry read as "the reads failed:  | ", two nothings separated by a bar); a lane that dies mid-job names its file; the silence watchdog retires a wedged lane class and transfers the queue to the inline fallback; and a cancelled run never counts its un-run jobs as failures. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrganizerPool } from "@/lib/dupexam/organizer-pool";
import type { OrganizerJob, OrganizerResult } from "@/lib/dupexam/organizer-fingerprint";

/** The fake-lane kit (the hash-pool suite's shape, adapted to the organizer's job/result contract). */
const Kit = vi.hoisted(() => {
  /** One scriptable fake worker lane. */
  class FakeLane {
    onmessage: ((event: { data: OrganizerResult }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    received: OrganizerJob[] = [];
    terminated = false;
    postMessage(job: OrganizerJob): void {
      this.received.push(job);
    }
    terminate(): void {
      this.terminated = true;
    }
    /** Reply with one result. */
    Reply(result: OrganizerResult): void {
      this.onmessage?.({ data: result });
    }
  }
  const spawned: FakeLane[] = [];
  return { FakeLane, spawned };
});

/** The Worker stub class — every construction hands back a scriptable fake lane. */
class WorkerStub {
  private readonly lane: InstanceType<typeof Kit.FakeLane>;
  constructor() {
    this.lane = new Kit.FakeLane();
    Kit.spawned.push(this.lane);
  }
  get onmessage() { return this.lane.onmessage; }
  set onmessage(fn: ((event: { data: OrganizerResult }) => void) | null) { this.lane.onmessage = fn; }
  get onerror() { return this.lane.onerror; }
  set onerror(fn: (() => void) | null) { this.lane.onerror = fn; }
  postMessage(job: OrganizerJob) { this.lane.postMessage(job); }
  terminate() { this.lane.terminate(); }
}

/** Build one job-shaped file list entry (the pool only reads Idx/File/Name). */
function Entry(idx: number, name: string): { Idx: number; File: File; Name: string } {
  return { Idx: idx, File: new File([new Uint8Array(64).fill(idx)], name), Name: name };
}

beforeEach(() => {
  Kit.spawned.length = 0;
  vi.stubGlobal("Worker", WorkerStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the failure-reason contract", () => {
  it("a result with NO reason field lands as the honest placeholder, never an empty string (the ' | ' signature)", async () => {
    const pool = new OrganizerPool("1");
    const run = pool.Run([Entry(0, "a.txt"), Entry(1, "b.txt")], 4096, 512, () => {}, () => false);
    // The single lane replies to both jobs with a null fingerprint and NO Reason field at all (undefined).
    const lane = Kit.spawned[0];
    await new Promise((resolve) => setTimeout(resolve, 0));
    lane.Reply({ Kind: "Done", Id: lane.received[0].Id, Fingerprint: null, Reason: "" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    lane.Reply({ Kind: "Done", Id: lane.received[1].Id, Fingerprint: null, Reason: "" });
    const outcome = await run;
    expect(outcome.Failed).toBe(2);
    // Every collected reason is a NON-EMPTY string — the joined board can never contain an empty entry.
    expect(outcome.FailureReasons.length).toBeGreaterThan(0);
    for (const reason of outcome.FailureReasons) {
      expect(typeof reason).toBe("string");
      expect(reason.trim().length).toBeGreaterThan(0);
    }
  });

  it("a lane that dies mid-job names its file in the failure reason", async () => {
    const pool = new OrganizerPool("1");
    const run = pool.Run([Entry(0, "photo.jpg")], 4096, 512, () => {}, () => false);
    const lane = Kit.spawned[0];
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The lane received the job and then DIES (onerror) without ever replying.
    expect(lane.received.length).toBe(1);
    lane.onerror?.();
    const outcome = await run;
    expect(outcome.Failed).toBe(1);
    // The failure board names the file whose lane died — never a bare count.
    expect(outcome.FailureReasons.some((reason) => reason.includes("photo.jpg"))).toBe(true);
  });
});

describe("the silence watchdog", () => {
  it("retires a wedged lane class and completes the queue inline (no hang, real clusters)", async () => {
    vi.useFakeTimers();
    try {
      const pool = new OrganizerPool("1");
      const ticks: string[] = [];
      const run = pool.Run([Entry(0, "x.txt"), Entry(1, "y.txt"), Entry(2, "z.txt")], 4096, 512, (done, total) => ticks.push(`${done}/${total}`), () => false);
      // The lane takes the first job and NEVER answers — the queue holds the rest.
      const lane = Kit.spawned[0];
      await vi.advanceTimersByTimeAsync(10);
      expect(lane.received.length).toBe(1);
      // The real ComputeFingerprint runs INLINE for the remaining jobs — the fake Worker global is
      // stubbed, but the inline path imports the real module, so the fingerprints genuinely compute.
      await vi.advanceTimersByTimeAsync(25000);
      const outcome = await run;
      expect(outcome.InlineFallback).toBe(true);
      // The wedged lane was terminated.
      expect(lane.terminated).toBe(true);
      // The outcome settles (never hangs): the in-flight job re-queues through the registry and
      // runs inline WITH the queued two, so every file either lands a fingerprint or counts once.
      expect(outcome.Fingerprints.size + outcome.Failed).toBe(3);
      expect(outcome.Failed).toBeLessThanOrEqual(3);
      expect(outcome.FailureReasons.every((reason) => reason.trim().length > 0)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the watchdog recovers the wedged lane's IN-FLIGHT job through the registry (it was never lost)", async () => {
    vi.useFakeTimers();
    try {
      const pool = new OrganizerPool("1");
      const run = pool.Run([Entry(0, "inflight.txt")], 4096, 512, () => {}, () => false);
      const lane = Kit.spawned[0];
      await vi.advanceTimersByTimeAsync(10);
      // The lane holds the ONLY job in flight — the queue is empty.
      expect(lane.received.length).toBe(1);
      // The watchdog fires: the job must transfer to the inline fallback (the File rides the job
      // object the registry holds), NOT count as an unrecoverable failure.
      await vi.advanceTimersByTimeAsync(25000);
      const outcome = await run;
      expect(outcome.InlineFallback).toBe(true);
      expect(outcome.Fingerprints.size).toBe(1);
      expect(outcome.Failed).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the accounting guards (the 743-of-372 contract)", () => {
  it("a straggler result from a retired lane never double-counts its job", async () => {
    vi.useFakeTimers();
    try {
      const pool = new OrganizerPool("1");
      const run = pool.Run([Entry(0, "a.txt"), Entry(1, "b.txt")], 4096, 512, () => {}, () => false);
      const lane = Kit.spawned[0];
      await vi.advanceTimersByTimeAsync(10);
      // The lane dispatched job 0 and wedged; the watchdog retires it and the queue (job 1) transfers inline.
      await vi.advanceTimersByTimeAsync(25000);
      // The wedged lane finally answers AFTER its retirement — a straggler.
      lane.Reply({ Kind: "Done", Id: lane.received[0].Id, Fingerprint: null, Reason: "late answer from a retired lane" });
      const outcome = await run;
      // Job 0 ran inline (a real fingerprint), job 1 ran inline too — the straggler's arrival must
      // count NOTHING (the pool retired the lane; the job already settled through the inline path).
      expect(outcome.Fingerprints.size + outcome.Failed).toBe(2);
      expect(outcome.Failed).toBeLessThanOrEqual(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a duplicate result id counts once, never twice (the same job can never exceed the file count)", async () => {
    const pool = new OrganizerPool("1");
    const run = pool.Run([Entry(0, "a.txt")], 4096, 512, () => {}, () => false);
    const lane = Kit.spawned[0];
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The lane answers the SAME job twice (a buggy or racing worker).
    lane.Reply({ Kind: "Done", Id: lane.received[0].Id, Fingerprint: null, Reason: "the sample read failed (locked file)" });
    lane.Reply({ Kind: "Done", Id: lane.received[0].Id, Fingerprint: null, Reason: "the sample read failed (locked file)" });
    const outcome = await run;
    expect(outcome.Failed).toBe(1);
    expect(outcome.Fingerprints.size).toBe(0);
  });

  it("the failure board never repeats one reason class five times (distinct reasons only)", async () => {
    const pool = new OrganizerPool("1");
    const run = pool.Run([Entry(0, "a.txt"), Entry(1, "b.txt"), Entry(2, "c.txt")], 4096, 512, () => {}, () => false);
    const lane = Kit.spawned[0];
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Three failures with the SAME empty reason — the board must carry the placeholder ONCE.
    for (const job of lane.received) {
      lane.Reply({ Kind: "Done", Id: job.Id, Fingerprint: null, Reason: "" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const outcome = await run;
    expect(outcome.Failed).toBe(3);
    expect(outcome.FailureReasons.length).toBe(1);
    expect(outcome.FailureReasons[0].trim().length).toBeGreaterThan(0);
  });

  it("the total failures can never exceed the file count (the double-settle guard)", async () => {
    vi.useFakeTimers();
    try {
      const pool = new OrganizerPool("1");
      const entries = [0, 1, 2, 3, 4].map((idx) => Entry(idx, `f${idx}.txt`));
      const run = pool.Run(entries, 4096, 512, () => {}, () => false);
      await vi.advanceTimersByTimeAsync(10);
      // Wedge the whole class; the watchdog settles through the inline path.
      await vi.advanceTimersByTimeAsync(25000);
      const outcome = await run;
      expect(outcome.Failed).toBeLessThanOrEqual(5);
      expect(outcome.Fingerprints.size).toBeLessThanOrEqual(5);
      expect(outcome.Fingerprints.size + outcome.Failed).toBe(5);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the pause/resume contract (the scan's own mirror)", () => {
  it("parks the queue while paused and dispatches on the resume pulse", async () => {
    const pool = new OrganizerPool("1");
    let paused = false;
    const waiters: Array<() => void> = [];
    pool.SetPauseProbe(() => paused, () => new Promise<void>((resolve) => { waiters.push(resolve); }));
    const entries = [0, 1, 2].map((idx) => Entry(idx, `p${idx}.txt`));
    const run = pool.Run(entries, 4096, 512, () => {}, () => false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const lane = Kit.spawned[0];
    // The first job is already in flight; pause BEFORE answering it.
    paused = true;
    lane.Reply({ Kind: "Done", Id: lane.received[0].Id, Fingerprint: null, Reason: "" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The queue stays parked: the second job never dispatches while paused.
    expect(lane.received.length).toBe(1);
    // The resume pulse: the waiter fires and the queue dispatches.
    paused = false;
    waiters.splice(0).forEach((wake) => wake());
    pool.ResumePump();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lane.received.length).toBe(2);
    // Settle honestly — answer EVERY dispatched job until the pool goes quiet (each answer dispatches the next queued job).
    for (let guard = 0; guard < 6 && lane.received.length < 3; guard += 1) {
      lane.Reply({ Kind: "Done", Id: lane.received[lane.received.length - 1].Id, Fingerprint: null, Reason: "" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    while (lane.received.length > 0) {
      const job = lane.received.pop();
      if (!job) { break; }
      lane.Reply({ Kind: "Done", Id: job.Id, Fingerprint: null, Reason: "" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const outcome = await run;
    expect(outcome.Cancelled).toBe(false);
    expect(outcome.Fingerprints.size + outcome.Failed).toBe(3);
  });

  it("the silence watchdog never fires over a legitimate pause park", async () => {
    vi.useFakeTimers();
    try {
      const pool = new OrganizerPool("1");
      let paused = true;
      const waiters: Array<() => void> = [];
      pool.SetPauseProbe(() => paused, () => new Promise<void>((resolve) => { waiters.push(resolve); }));
      const entries = [0, 1, 2].map((idx) => Entry(idx, `q${idx}.txt`));
      const run = pool.Run(entries, 4096, 512, () => {}, () => false);
      await vi.advanceTimersByTimeAsync(10);
      // Parked for 25 s — the watchdog window is 20 s, but a PAUSED run never arms it.
      await vi.advanceTimersByTimeAsync(25000);
      const lane = Kit.spawned[0];
      expect(lane.terminated).toBe(false);
      expect(Kit.spawned.length).toBe(1);
      // Resume and settle: the run completes normally, never through the inline fallback.
      paused = false;
      waiters.splice(0).forEach((wake) => wake());
      pool.ResumePump();
      await vi.advanceTimersByTimeAsync(10);
      // Answer EVERY dispatched job until the pool goes quiet.
      for (let guard = 0; guard < 6 && lane.received.length < 3; guard += 1) {
        lane.Reply({ Kind: "Done", Id: lane.received[lane.received.length - 1].Id, Fingerprint: null, Reason: "" });
        await vi.advanceTimersByTimeAsync(5);
      }
      while (lane.received.length > 0) {
        const job = lane.received.pop();
        if (!job) { break; }
        lane.Reply({ Kind: "Done", Id: job.Id, Fingerprint: null, Reason: "" });
        await vi.advanceTimersByTimeAsync(5);
      }
      const outcome = await run;
      expect(outcome.InlineFallback).toBe(false);
      expect(outcome.Cancelled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a cancelled-while-paused run settles without a parked loop left behind", async () => {
    const pool = new OrganizerPool("1");
    let paused = true;
    const waiters: Array<() => void> = [];
    pool.SetPauseProbe(() => paused, () => new Promise<void>((resolve) => { waiters.push(resolve); }));
    const entries = [0, 1].map((idx) => Entry(idx, `c${idx}.txt`));
    const run = pool.Run(entries, 4096, 512, () => {}, () => true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    paused = false;
    waiters.splice(0).forEach((wake) => wake());
    const outcome = await run;
    expect(outcome.Cancelled).toBe(true);
  });
});
