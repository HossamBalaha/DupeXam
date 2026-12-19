/** A focused probe: the pool with a GPU lane that fails every quick job — do the CPU fallbacks settle? */
import { describe, expect, it, vi } from "vitest";
import type { HashJob, GpuReadyMessage } from "@/lib/dupexam/hash-worker";

const Kit = vi.hoisted(() => {
  class FakeCpuLane {
    onmessage: ((event: { data: never }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    private tail: Promise<void> = Promise.resolve();
    received: number = 0;
    postMessage(data: HashJob & { Kind?: string }): void {
      if (data && data.Kind === "GpuProbe") return;
      this.received += 1;
      this.tail = this.tail.then(() => {
        this.onmessage?.({ data: { Kind: "Start", Id: data.Id } as never });
        this.onmessage?.({ data: { Id: data.Id, Ok: true, Result: `cpu-${data.Id}` } as never });
      }).catch(() => undefined);
    }
    terminate(): void {
      this.tail = Promise.resolve();
    }
  }
  class FakeGpuLane {
    onmessage: ((event: { data: never }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    received = 0;
    constructor() {
      setTimeout(() => {
        const ready: GpuReadyMessage = { Kind: "GpuReady", Ok: true, Label: "Fake adapter" };
        this.onmessage?.({ data: ready as never });
      }, 0);
    }
    postMessage(data: HashJob & { Kind?: string }): void {
      if (data && data.Kind === "GpuProbe") {
        this.onmessage?.({ data: { Kind: "GpuReady", Ok: true, Label: "Fake adapter" } as never });
        return;
      }
      this.received += 1;
      const id = data.Id;
      setTimeout(() => {
        this.onmessage?.({ data: { Kind: "Start", Id: id } as never });
        this.onmessage?.({ data: { Id: id, Ok: false, Result: "simulated GPU failure" } as never });
      }, 0);
    }
    terminate(): void {
      // No-op.
    }
  }
  return { FakeCpuLane, FakeGpuLane };
});

vi.mock("@/lib/dupexam/hash-worker", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dupexam/hash-worker")>();
  return {
    ...actual,
    CreateHashWorker: (): Worker => new Kit.FakeCpuLane() as unknown as Worker,
    CreateGpuWorker: (): Worker => new Kit.FakeGpuLane() as unknown as Worker,
    HasWebGpu: (): boolean => true,
    AcquireGpuWorker: (): Worker | null => new Kit.FakeGpuLane() as unknown as Worker,
  };
});

import { HashPool } from "@/lib/dupexam/pipeline";

describe("the pool's GPU-failure fallback", () => {
  it("settles quick jobs through the CPU fallback when the GPU lane fails everything", async () => {
    const pool = new HashPool(2, new Kit.FakeGpuLane() as unknown as Worker);
    // Wait for the handshake to arm the routing.
    await new Promise((resolve) => setTimeout(resolve, 20));
    const outcomes: { Ok: boolean; Result: string | boolean | null }[] = [];
    const jobs = Array.from({ length: 10 }, (_, i) => pool.Run({ Mode: "Quick", File: new File([new Uint8Array([i])], `f${i}.bin`), Algo: "sha256" }));
    jobs.forEach((job) => job.then((outcome) => outcomes.push(outcome)));
    const deadline = Date.now() + 20000;
    while (outcomes.length < 10 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    console.log("OUTCOMES", JSON.stringify(outcomes));
    expect(outcomes.length).toBe(10);
    expect(outcomes.every((outcome) => outcome.Ok)).toBe(true);
    pool.Shutdown();
  }, 30000);
});
