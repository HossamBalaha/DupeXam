/** A focused probe: the enumeration-overlap scheduler over a pool whose GPU lane fails everything — does Finish() return? */
import { describe, expect, it, vi } from "vitest";
import type { HashJob, GpuReadyMessage } from "@/lib/dupexam/hash-worker";

const Kit = vi.hoisted(() => {
  class FakeCpuLane {
    onmessage: ((event: { data: never }) => void) | null = null;
    onerror: (() => void) | null = null;
    onmessageerror: (() => void) | null = null;
    private tail: Promise<void> = Promise.resolve();
    postMessage(data: HashJob & { Kind?: string }): void {
      if (data && data.Kind === "GpuProbe") return;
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

import { QuickStreamScheduler, StageContext } from "@/lib/dupexam/pipeline";
import { GrantedRoot, ToScanRootRecord } from "@/lib/dupexam/fs-compat";
import type { FileRecord } from "@/lib/dupexam/types";

function Record(path: string, size: number, rootIdx: number): FileRecord {
  const name = path.split("/").pop() ?? path;
  return { Path: path, Name: name, Ext: "", Size: size, Mtime: 0, RootIdx: rootIdx, QuickHash: null, FastHash: null, Phash: null, FullHash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

describe("the overlap scheduler over a failing GPU lane", () => {
  it("drains through the CPU fallback (Finish returns, every colliding record carries a digest)", async () => {
    const ctx = new StageContext(2, { GpuWorker: new Kit.FakeGpuLane() as unknown as Worker });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // A real input root staging three colliding pairs.
    const granted = new GrantedRoot("Screenshots", null, "input");
    const entries = [0, 1, 2].flatMap((pair) => [pair, pair]).map((pair, idx) => ({ file: new File([new Uint8Array(1000 + pair).fill(idx)], `a-${pair}-${idx}.bin`, { lastModified: 0, type: "application/octet-stream" }), relPath: `a-${pair}-${idx}.bin` }));
    granted.LoadFiles(entries);
    const roots = [ToScanRootRecord(granted, granted.Files.size)];
    const files: FileRecord[] = entries.map((entry) => Record(`Screenshots/${entry.relPath}`, entry.file.size, 0));
    files.forEach((file) => { file.Path = `Screenshots/${file.Name}`; });
    const scheduler = new QuickStreamScheduler(files, roots, ctx, { Algo: "sha256", ShouldAbort: () => false, IsPaused: () => false, OnWait: () => Promise.resolve(), OnProgress: () => undefined });
    scheduler.Add(0, files.length);
    const settle = await Promise.race([scheduler.Finish().then(() => "finished"), new Promise<string>((resolve) => setTimeout(() => resolve("timeout"), 8000))]);
    console.log("SETTLE", settle, "done:", scheduler.Done, "hashes:", files.filter((file) => file.QuickHash !== null).length);
    expect(settle).toBe("finished");
    expect(files.filter((file) => file.QuickHash !== null).length).toBe(6);
    ctx.Shutdown();
  }, 20000);
});
