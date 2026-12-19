/** The GPU handshake watchdog suites: the pool-side backstop for a worker that never posts its GpuReady handshake. A silent wedge (a worker that stalled before arming its own 12-second boot deadline — a driver call that never yields the event loop) is retired at 15 seconds and the honest reason publishes through OnGpuStatus; an answered handshake (either outcome) stands the watchdog down; and a crashed GPU lane's respawn re-arms the watchdog AND re-bases the probing row's counter through OnGpuProbeRestart (the "23s of 12s" report — two consecutive boots' budgets displayed as one overrun). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HashPool } from "@/lib/dupexam/pipeline";

/** The fake lane kit (hoisted for the vi.mock factory). */
const LaneKit = vi.hoisted(() => {
  /** One fake GPU lane: the pool-facing Worker surface over a scriptable reply log. */
  class FakeGpuLane {
    onmessage: ((event: { data: never }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    /** The messages this lane received (the shutdown + probe records). */
    received: { Kind?: string }[] = [];
    terminated = false;
    postMessage(data: { Kind?: string }): void {
      this.received.push(data);
    }
    terminate(): void {
      this.terminated = true;
    }
    /** Reply with the GPU Ready handshake. */
    ReplyGpuReady(ok: boolean, label: string): void {
      this.onmessage?.({ data: { Kind: "GpuReady", Ok: ok, Label: label } as never });
    }
  }
  /** The GPU lanes handed to CreateGpuWorker (the respawn path). */
  const gpuSpawned: FakeGpuLane[] = [];
  return { FakeGpuLane, gpuSpawned };
});

/** The hash-worker module mock: real contracts, a fake GPU factory (the CPU factory is never called — the pool carries one adopted GPU lane only). */
vi.mock("@/lib/dupexam/hash-worker", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dupexam/hash-worker")>();
  return {
    ...actual,
    CreateHashWorker: (): Worker => {
      const lane = new LaneKit.FakeGpuLane();
      LaneKit.gpuSpawned.push(lane);
      return lane as unknown as Worker;
    },
    CreateGpuWorker: (): Worker => {
      const lane = new LaneKit.FakeGpuLane();
      LaneKit.gpuSpawned.push(lane);
      return lane as unknown as Worker;
    },
  };
});

/** The status recorder (the OnGpuStatus calls in order) + the probe-restart counter. */
function RecordedPool() {
  const statuses: { label: string; engaged: boolean }[] = [];
  const restarts = { count: 0 };
  const candidate = new LaneKit.FakeGpuLane();
  const pool = new HashPool(1, candidate as unknown as Worker);
  pool.OnGpuStatus = (label, engaged) => statuses.push({ label, engaged });
  pool.OnGpuProbeRestart = () => { restarts.count += 1; };
  return { pool, statuses, restarts, lane: candidate };
}

describe("the GPU handshake watchdog", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    LaneKit.gpuSpawned.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("retires a silent wedge at 15 seconds and publishes the honest reason", () => {
    const { pool, statuses } = RecordedPool();
    // Nothing answers — the worker wedged before arming its own boot deadline.
    vi.advanceTimersByTime(14999);
    expect(statuses, "one millisecond before the budget the lane is still probing").toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(statuses, "the backstop fires at 15 seconds").toHaveLength(1);
    expect(statuses[0].engaged).toBe(false);
    expect(statuses[0].label).toContain("never answered within 15 seconds");
    pool.Shutdown();
  });

  it("stands down the moment the handshake answers (the engaged outcome)", () => {
    const { pool, statuses, lane } = RecordedPool();
    lane.ReplyGpuReady(true, "The Adapter");
    vi.advanceTimersByTime(60000);
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toEqual({ label: "The Adapter", engaged: true });
    pool.Shutdown();
  });

  it("stands down on the refused outcome too (no second, late retirement)", () => {
    const { pool, statuses, lane } = RecordedPool();
    lane.ReplyGpuReady(false, "no usable adapter");
    vi.advanceTimersByTime(60000);
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toEqual({ label: "no usable adapter", engaged: false });
    pool.Shutdown();
  });

  it("re-arms on a crashed lane's respawn and re-bases the probing row's counter", () => {
    const { pool, statuses, restarts, lane } = RecordedPool();
    // The first boot engages.
    lane.ReplyGpuReady(true, "The Adapter");
    expect(restarts.count).toBe(0);
    // The lane dies mid-scan (the crash drain) — the respawn adopts a FRESH GPU worker (the tail of the spawn list) that must re-run its own handshake.
    lane.onerror?.();
    const replacement = LaneKit.gpuSpawned[LaneKit.gpuSpawned.length - 1] as unknown as InstanceType<typeof LaneKit.FakeGpuLane>;
    expect(replacement, "the respawn created a fresh GPU lane").not.toBe(lane);
    expect(restarts.count, "the probe-restart callback fired — the probing row's counter re-bases so 'Ns of 12s' measures THIS boot's budget").toBe(1);
    expect(statuses.some((status) => status.label.includes("never answered")), "no retirement fired for the still-probing replacement").toBe(false);
    // The replacement stays silent — its OWN watchdog fires at its OWN 15 seconds (a second budget, not a doubled one).
    vi.advanceTimersByTime(14999);
    expect(statuses.filter((status) => !status.engaged)).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(statuses.filter((status) => !status.engaged)).toHaveLength(1);
    expect(statuses[statuses.length - 1].label).toContain("never answered within 15 seconds");
    pool.Shutdown();
  });

  it("never fires after shutdown (the backstop stands down with the pool)", () => {
    const { pool, statuses } = RecordedPool();
    pool.Shutdown();
    vi.advanceTimersByTime(60000);
    expect(statuses).toHaveLength(0);
  });
});
