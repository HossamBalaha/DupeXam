/** The hash worker core — a real TypeScript module the worker entry imports (TypeScript checks every line; the old source-string worker is gone). Quick (size-salted head+middle+tail, any of the eight registered algorithms), fast (full-file xxHash64 intermediate), full (native, WASM-streamed or plain SHA-256) and byte-verify jobs. */
import { createSHA256 as createSha256Wasm, createXXHash64, createXXHash32, createXXHash3, createCRC32, createMD5, createSHA1, createBLAKE3 } from "hash-wasm";
import { QUICK_HASH_WINDOW, FULL_HASH_CHUNK, VERIFY_CHUNK } from "./config";
import type { QuickHashAlgoId } from "./hash-algos";

/** The quick-hash algorithm choices — the eight-algorithm registry's id union (hash-algos.ts is the single source; the settings picker, the in-app help card and the docs table read the same list). */
export type QuickAlgo = QuickHashAlgoId;

/** The worker's constant table (one source of truth with config.ts — no string parsing). */
export const WORKER_CONSTANTS = { QuickWindow: QUICK_HASH_WINDOW, FullChunk: FULL_HASH_CHUNK, VerifyChunk: VERIFY_CHUNK };

/** The shared hasher instances (hash-wasm hashers are built for reuse — one lazy WASM instantiation per worker instead of one per file; init() resets between jobs). */
type SharedHasher = Awaited<ReturnType<typeof createXXHash64>> | Awaited<ReturnType<typeof createXXHash32>> | Awaited<ReturnType<typeof createXXHash3>> | Awaited<ReturnType<typeof createCRC32>> | Awaited<ReturnType<typeof createMD5>> | Awaited<ReturnType<typeof createSHA1>> | Awaited<ReturnType<typeof createBLAKE3>> | Awaited<ReturnType<typeof createSha256Wasm>>;
const sharedHashers = new Map<QuickAlgo, SharedHasher>();

/** Resolve (and lazily create) the shared hasher for one algorithm. */
async function SharedHasherFor(algo: QuickAlgo): Promise<SharedHasher> {
  const existing = sharedHashers.get(algo);
  if (existing) {
    return existing;
  }
  let hasher: SharedHasher;
  if (algo === "xxhash64") {
    hasher = await createXXHash64();
  } else if (algo === "xxhash32") {
    hasher = await createXXHash32();
  } else if (algo === "xxhash3") {
    hasher = await createXXHash3();
  } else if (algo === "crc32") {
    hasher = await createCRC32();
  } else if (algo === "md5") {
    hasher = await createMD5();
  } else if (algo === "sha1") {
    hasher = await createSHA1();
  } else if (algo === "blake3") {
    hasher = await createBLAKE3();
  } else {
    hasher = await createSha256Wasm();
  }
  sharedHashers.set(algo, hasher);
  return hasher;
}

/** The reused scratch message schedule (the per-block Uint32Array allocation is gone — 67 million allocations on a 4 GB fallback hash). */
const scheduleScratch = new Uint32Array(64);

/** The SHA-256 round-constant table — hoisted to MODULE level (the class built this 64-element array literal inside Compress, once per 64-byte block: on a multi-GB full hash that is tens of millions of array allocations — the single biggest CPU cost on the plain SHA-256 path; the constants never change, so the module owns one frozen instance). */
const SHA256_K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];

/** The in-worker SHA-256 (a plain typed-array implementation — the last-resort fallback when native subtle is unavailable and WASM fails). */
export class Sha256 {
  private state = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  private buffer = new Uint8Array(64);
  private bufferFill = 0;
  private lengthBytes = 0;

  Update(data: string | Uint8Array | ArrayBuffer): this {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    this.lengthBytes += bytes.length;
    let offset = 0;
    while (offset < bytes.length) {
      const take = Math.min(64 - this.bufferFill, bytes.length - offset);
      this.buffer.set(bytes.subarray(offset, offset + take), this.bufferFill);
      this.bufferFill += take;
      offset += take;
      if (this.bufferFill === 64) {
        this.Compress(this.buffer, 0);
        this.bufferFill = 0;
      }
    }
    return this;
  }

  private Compress(block: Uint8Array, offset: number): void {
    const K = SHA256_K;
    const W = scheduleScratch;
    for (let i = 0; i < 16; i += 1) {
      W[i] = (block[offset + i * 4] << 24) | (block[offset + i * 4 + 1] << 16) | (block[offset + i * 4 + 2] << 8) | block[offset + i * 4 + 3];
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = W[i - 15];
      const w2 = W[i - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let a = this.state[0], b = this.state[1], c = this.state[2], d = this.state[3], e = this.state[4], f = this.state[5], g = this.state[6], h = this.state[7];
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0; d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    this.state[0] = (this.state[0] + a) | 0; this.state[1] = (this.state[1] + b) | 0; this.state[2] = (this.state[2] + c) | 0; this.state[3] = (this.state[3] + d) | 0;
    this.state[4] = (this.state[4] + e) | 0; this.state[5] = (this.state[5] + f) | 0; this.state[6] = (this.state[6] + g) | 0; this.state[7] = (this.state[7] + h) | 0;
  }

  Digest(): string {
    const bits = this.lengthBytes * 8;
    const hi = Math.floor(bits / 4294967296);
    const lo = bits >>> 0;
    const blocks = this.bufferFill < 56 ? 1 : 2;
    for (let b = 0; b < blocks; b += 1) {
      const tail = new Uint8Array(64);
      if (b === 0) {
        tail.set(this.buffer.subarray(0, this.bufferFill), 0);
        tail[this.bufferFill] = 0x80;
      }
      if (b === blocks - 1) {
        const view = new DataView(tail.buffer);
        view.setUint32(56, hi, false);
        view.setUint32(60, lo, false);
      }
      this.Compress(tail, 0);
    }
    let out = "";
    for (let i = 0; i < 8; i += 1) {
      out += this.state[i].toString(16).padStart(8, "0");
    }
    return out;
  }
}

/** Buffer to lowercase hex. */
export function BufferToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/** The quick-sample windows: head 64 KB + tail 64 KB + the middle 64 KB band for files over three windows — head+tail-colliding files with different middles (media containers, archives) no longer survive the quick stage. */
export function QuickSlices(file: File): { Head: Blob; Middle: Blob | null; Tail: Blob | null } {
  const window = WORKER_CONSTANTS.QuickWindow;
  const head = file.slice(0, window);
  const tail = file.size > window ? file.slice(Math.max(0, file.size - window)) : null;
  const middle = file.size > window * 3 ? file.slice(Math.floor(file.size / 2) - Math.floor(window / 2), Math.floor(file.size / 2) + Math.ceil(window / 2)) : null;
  return { Head: head, Middle: middle, Tail: tail };
}

/** The quick digest: size-salted head+middle+tail under the configured algorithm (the eight-algorithm registry — every id hashes through its shared WASM instance; SHA-256 keeps its plain in-worker implementation so the last-resort fallback path never depends on WASM). The three sampled windows are READ IN PARALLEL (the head/middle/tail IO overlaps instead of queueing behind each other). The optional progress ping fires once the reads land — the pool's liveness watchdog resets while a lane keeps reading. */
export async function HashQuick(file: File, algo: QuickAlgo = "sha256", onProgress?: () => void): Promise<string> {
  const slices = QuickSlices(file);
  // The parallel window reads (Promise.all — one IO wait for all three windows instead of three sequential waits).
  const [headBuffer, middleBuffer, tailBuffer] = await Promise.all([slices.Head.arrayBuffer(), slices.Middle ? slices.Middle.arrayBuffer() : Promise.resolve(new ArrayBuffer(0)), slices.Tail ? slices.Tail.arrayBuffer() : Promise.resolve(new ArrayBuffer(0))]);
  const head = new Uint8Array(headBuffer);
  const middle = new Uint8Array(middleBuffer);
  const tail = new Uint8Array(tailBuffer);
  onProgress?.();
  if (algo === "sha256") {
    // The conservative default keeps the plain in-worker implementation (the WASM-free last resort must produce the SAME digest the browser build recorded — a WASM-vs-plain drift would break the pre-removal verification on machines without WASM).
    const sha = new Sha256();
    sha.Update(`${file.size}:`);
    sha.Update(head);
    sha.Update(middle);
    sha.Update(tail);
    return sha.Digest();
  }
  // The WASM family — the shared hasher (one instantiation per worker; init() resets the state between files).
  const hasher = await SharedHasherFor(algo);
  hasher.init();
  hasher.update(new TextEncoder().encode(`${file.size}:`));
  hasher.update(head);
  hasher.update(middle);
  hasher.update(tail);
  return hasher.digest();
}

/** The one-chunk READ-AHEAD loop (the IO/CPU overlap): while the hasher chews the CURRENT chunk, the NEXT chunk's read is already in flight — the lane's disk wait and its hash work stop alternating on the same thread. The memory cost is exactly one extra chunk per lane (constant, never proportional to the file size). The consumer receives each chunk TOGETHER WITH ITS OFFSET (the pre-read buffer path places pieces at their own offsets). */
async function ReadAheadLoop(file: File, chunk: number, onProgress: () => void, consume: (buffer: Uint8Array, offset: number) => void): Promise<void> {
  // The chunk reader.
  const readChunk = async (offset: number) => new Uint8Array(await file.slice(offset, Math.min(offset + chunk, file.size)).arrayBuffer());
  // The first chunk (the loop below prefetches each successor while the current one hashes).
  let current = await readChunk(0);
  let offset = 0;
  while (offset < file.size) {
    const nextOffset = offset + chunk;
    // The next chunk's read STARTS now — the IO overlaps the consume below.
    const next = nextOffset < file.size ? readChunk(nextOffset) : null;
    consume(current, offset);
    // The prefetched chunk lands (its read already ran during the consume).
    if (next) {
      current = await next;
    }
    offset = nextOffset;
    onProgress();
  }
}

/** The fast intermediate digest: the full-file xxHash64 (WASM) — the tier between the quick sample and the confirming SHA-256, streamed through the read-ahead loop (the next chunk reads while the current one hashes). The optional progress ping fires per completed chunk. */
export async function HashFast(file: File, onProgress?: () => void): Promise<string> {
  // The shared hasher (one WASM instantiation per worker — init() resets the state between files).
  const hasher = await SharedHasherFor("xxhash64");
  hasher.init();
  hasher.update(new TextEncoder().encode(`${file.size}:`));
  await ReadAheadLoop(file, WORKER_CONSTANTS.FullChunk, onProgress ?? (() => undefined), (buffer) => hasher.update(buffer));
  return hasher.digest();
}

/** The WASM SHA-256 streamed over a whole file (constant memory) through the read-ahead loop. The optional progress ping fires per completed chunk. */
export async function HashSha256Wasm(file: File, onProgress?: () => void): Promise<string> {
  // The shared hasher (one WASM instantiation per worker — init() resets the state between files).
  const hasher = await SharedHasherFor("sha256");
  hasher.init();
  await ReadAheadLoop(file, WORKER_CONSTANTS.FullChunk, onProgress ?? (() => undefined), (buffer) => hasher.update(buffer));
  return hasher.digest();
}

/** The full SHA-256 digest: native subtle under the cap (fastest), WASM-streamed above it (constant memory), the plain implementation as the last resort. Every path reads through the READ-AHEAD LOOP (the next chunk's IO overlaps the current chunk's hashing) and pings progress per completed chunk — a multi-GB read on a slow disk reports liveness for its whole run and is NEVER abandoned mid-digest; only a lane that stops reading altogether can time out. */
export async function HashFull(file: File, nativeLimit: number, fullChunk: number, onProgress?: () => void): Promise<string> {
  if (file.size <= nativeLimit && typeof crypto !== "undefined" && crypto.subtle) {
    try {
      // The chunked pre-read into one buffer through the read-ahead loop (the SAME single allocation arrayBuffer() would make — but each completed chunk proves the read is alive, and the next chunk's read overlaps the current copy; the previous one-shot read gave a slow disk NO chance to report liveness and the pool's byte-guessing watchdog killed it mid-read).
      const buffer = new Uint8Array(file.size);
      const chunk = fullChunk || WORKER_CONSTANTS.FullChunk;
      await ReadAheadLoop(file, chunk, onProgress ?? (() => undefined), (piece, offset) => buffer.set(piece, offset));
      return BufferToHex(await crypto.subtle.digest("SHA-256", buffer));
    } catch {
      // The native digest failed (a detached File) — the streamed fallbacks below.
    }
  }
  try {
    return await HashSha256Wasm(file, onProgress);
  } catch {
    // The WASM path is unavailable (an old browser) — the plain streamed implementation below.
  }
  const sha = new Sha256();
  await ReadAheadLoop(file, fullChunk || WORKER_CONSTANTS.FullChunk, onProgress ?? (() => undefined), (piece) => sha.Update(piece));
  return sha.Digest();
}

/** Byte-by-byte equality in chunks — both members' chunks are READ IN PARALLEL (the pair's two IO waits overlap instead of queueing). The optional progress ping fires per completed chunk. */
export async function VerifyIdentical(fileA: File, fileB: File, onProgress?: () => void): Promise<boolean> {
  if (fileA.size !== fileB.size) {
    return false;
  }
  const chunk = WORKER_CONSTANTS.VerifyChunk;
  let offset = 0;
  while (offset < fileA.size) {
    // The parallel pair read (one IO wait for both members).
    const [bufferA, bufferB] = await Promise.all([fileA.slice(offset, offset + chunk).arrayBuffer(), fileB.slice(offset, offset + chunk).arrayBuffer()]);
    const bufA = new Uint8Array(bufferA);
    const bufB = new Uint8Array(bufferB);
    for (let i = 0; i < bufA.length; i += 1) {
      if (bufA[i] !== bufB[i]) {
        return false;
      }
    }
    offset += chunk;
    onProgress?.();
  }
  return true;
}
