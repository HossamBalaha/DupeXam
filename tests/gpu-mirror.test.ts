import { describe, expect, it } from "vitest";
import { MirrorSha256Stream, StageQuickStream, GPU_BATCH_LIMITS, GPU_SHA256_WGSL } from "@/lib/dupexam/gpu-core";
import { Sha256, QuickSlices } from "@/lib/dupexam/worker-core";

/** A deterministic pseudo-random byte filler (no seed library — a tiny xorshift over the stream length keeps the vectors reproducible). */
function FilledBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length);
  let state = 0x9e3779b9 ^ length;
  for (let i = 0; i < length; i += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    bytes[i] = state & 0xff;
  }
  return bytes;
}

/** The CPU quick digest for a synthetic file's sampled windows (the exact HashQuick byte sequence — the salt then the head/middle/tail windows). */
function CpuQuickDigest(size: number, head: Uint8Array, middle: Uint8Array, tail: Uint8Array): string {
  const sha = new Sha256();
  sha.Update(`${size}:`);
  sha.Update(head);
  sha.Update(middle);
  sha.Update(tail);
  return sha.Digest();
}

describe("GPU hashing — the algorithm mirror", () => {
  it("the WGSL shader exists with the FIPS 180-4 constants and the per-file dispatch shape", () => {
    // The shader carries the standard IV and the full K table (a compile check happens on real hardware; the structural presence is the static half of the contract).
    expect(GPU_SHA256_WGSL).toContain("0x6a09e667u");
    expect(GPU_SHA256_WGSL).toContain("0xc67178f2u");
    expect(GPU_SHA256_WGSL).toContain("@compute @workgroup_size(1)");
  });

  it("the staged quick stream equals the CPU quick byte sequence (the salt + the sampled windows)", () => {
    const head = FilledBytes(64);
    const middle = FilledBytes(64);
    const tail = FilledBytes(64);
    const staged = StageQuickStream(123456789, head, middle, tail);
    const expected = new TextEncoder().encode(`123456789:`);
    expect([...staged.slice(0, expected.length)]).toEqual([...expected]);
    expect([...staged.slice(expected.length)]).toEqual([...head, ...middle, ...tail]);
  });

  it("the mirror digest equals the CPU Sha256 over the identical staged stream (the WGSL port's algorithm proof)", () => {
    // The empty stream (the padding-only case) — the well-known SHA-256("") digest as an external vector.
    expect(MirrorSha256Stream(new Uint8Array(0))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    // The classic length classes around the padding boundary (55/56/63/64/120 bytes).
    for (const length of [1, 31, 55, 56, 57, 63, 64, 65, 120, 128, 200, 1000, 65536]) {
      const stream = FilledBytes(length);
      const cpu = new Sha256();
      cpu.Update(stream);
      expect(MirrorSha256Stream(stream)).toBe(cpu.Digest());
    }
  });

  it("the full sampled-window shape (salt + 3×64 KB) digests identically on both paths", () => {
    // The realistic quick stream: the windows QuickSlices takes from a 10 MB file (head + middle + tail + the size salt).
    const window = 64 * 1024;
    const head = FilledBytes(window);
    const middle = FilledBytes(window);
    const tail = FilledBytes(window);
    const size = 10 * 1024 * 1024 + 7;
    const staged = StageQuickStream(size, head, middle, tail);
    expect(MirrorSha256Stream(staged)).toBe(CpuQuickDigest(size, head, middle, tail));
  });

  it("the batch caps bound one dispatch (256 files, 16 MiB, the 12 ms hold)", () => {
    expect(GPU_BATCH_LIMITS.MaxFiles).toBe(256);
    expect(GPU_BATCH_LIMITS.MaxBytes).toBe(16 * 1024 * 1024);
    expect(GPU_BATCH_LIMITS.FlushDelayMs).toBe(12);
  });
});

describe("GPU hashing — the sampled windows parity", () => {
  it("QuickSlices yields head-only below one window, head+tail between one and three, and all three past three", () => {
    // The same windows the GPU worker stages (the shared QuickSlices — one source for both paths), over REAL File objects.
    const small = new File([FilledBytes(100)], "small.bin");
    const tiny = QuickSlices(small);
    expect(tiny.Head.size).toBe(100);
    expect(tiny.Middle).toBeNull();
    expect(tiny.Tail).toBeNull();
    const medium = new File([FilledBytes(64 * 1024 + 10)], "medium.bin");
    const mid = QuickSlices(medium);
    expect(mid.Head.size).toBe(64 * 1024);
    expect(mid.Middle).toBeNull();
    expect(mid.Tail?.size).toBe(64 * 1024);
    const large = new File([FilledBytes(64 * 1024 * 4)], "large.bin");
    const big = QuickSlices(large);
    expect(big.Head.size).toBe(64 * 1024);
    expect(big.Middle?.size).toBe(64 * 1024);
    expect(big.Tail?.size).toBe(64 * 1024);
  });
});
