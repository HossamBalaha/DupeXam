/** The hash worker factory + job contracts. The worker source is a REAL module (hash-worker.worker.ts — TypeScript checks every line of it; the digest cores live in worker-core.ts beside it), served as ONE pre-built self-contained ES module under public/workers/ (scripts/build-workers.mjs builds it). */
import type { QuickAlgo } from "./worker-core";

/** The quick-hash algorithm choice (the re-export keeps the pipeline's import path). */
export type { QuickAlgo } from "./worker-core";

/** The inbound job payload. */
export interface HashJob {
  /** The job id (matched on completion). */
  Id: number;
  /** The job mode: Quick (the salted sample), Fast (the full-file xxHash64 intermediate), Full (the confirming SHA-256) or Verify (byte equality). */
  Mode: "Quick" | "Fast" | "Full" | "Verify";
  /** The file for Quick/Fast/Full jobs. */
  File?: File;
  /** The first file for Verify jobs. */
  FileA?: File;
  /** The second file for Verify jobs. */
  FileB?: File;
  /** The quick-hash algorithm (SHA-256 default, xxHash64 the fast option). */
  Algo?: QuickAlgo;
  /** The native subtle.digest threshold for Full jobs. */
  NativeLimit?: number;
  /** The streamed full-hash chunk size for Full jobs (the performance setting). */
  FullChunk?: number;
}

/** The job outcome (the payload the pool resolves its promises with). */
export interface HashOutcome {
  /** True when the job succeeded. */
  Ok: boolean;
  /** The digest (Quick/Fast/Full), the equality verdict (Verify) or the failure detail. */
  Result: string | boolean | null;
}

/** The outbound job result (the worker reply — the outcome plus the matched job id). */
export interface HashResult extends HashOutcome {
  /** The job id. */
  Id: number;
}

/** The liveness ping kinds the worker posts alongside results: Start (the lane began the job) and Progress (another chunk completed — the pool resets the job's watchdog on each). */
export type HashPingKind = "Start" | "Progress";

/** The liveness ping (Start/Progress carry the Kind discriminator; Done keeps the bare HashResult shape the pool has always resolved). */
export interface HashPing {
  /** The ping kind. */
  Kind: HashPingKind;
  /** The job id. */
  Id: number;
}

/** The union the pool's onmessage accepts (a result, a liveness ping or the GPU worker's one-time Ready handshake). */
export type HashWorkerMessage = HashResult | HashPing | GpuReadyMessage;

/** The GPU worker's one-time handshake: posted right after its adapter probe, before any job is ever routed to the lane (and REPLAYED as the reply to every later GpuProbe when the warm singleton is re-adopted by a new scan's pool). */
export interface GpuReadyMessage {
  /** The control discriminator (never collides with the ping kinds or a Done result — those carry no Kind field). */
  Kind: "GpuReady";
  /** True when a usable WebGPU adapter + device were initialized. */
  Ok: boolean;
  /** The adapter's label (the settings row and the log line name the card; empty when unknown). */
  Label: string;
}

/** The GPU lane probe request (the pool sends it when it ADOPTS a GPU worker: a warm singleton replies with its CACHED Ready state without re-probing the adapter — the re-adoption handshake that keeps the second, third and every later scan off the requestAdapter path entirely). */
export interface GpuProbeMessage {
  /** The control discriminator. */
  Kind: "GpuProbe";
}

/** The GPU device shutdown request (the pool sends it before terminating a GPU lane so the WebGPU device is DESTROYED cleanly first — an abrupt terminate with a live device is the adapter leak that wedges the machine's next requestAdapter, the "stuck probing the WebGPU adapter on the second run" defect). */
export interface GpuShutdownMessage {
  /** The control discriminator. */
  Kind: "GpuShutdown";
}

/** True when the message is a liveness ping (the Kind discriminator — a Done result never carries one). */
export function IsHashPing(message: HashWorkerMessage): message is HashPing {
  return (message as HashPing).Kind === "Start" || (message as HashPing).Kind === "Progress";
}

/** The worker's constant table — imported from worker-core (one source of truth with config.ts; the old string-parse parity shim is gone). */
export { WORKER_CONSTANTS } from "./worker-core";

/** Build the module worker from its static asset — ONE self-contained ES module under public/workers/, built by scripts/build-workers.mjs from the typed source. The bundler's `new Worker(new URL(...))` rewrite proved broken in the shipped build: it boots a CLASSIC worker that importScripts() the chunk files, whose registration runtime then walks a document.createElement path that does not exist inside a worker — every lane booted MUTE (zero answers, zero errors, proven live against the built app), the GPU handshake burned its 15 s timeout, the hash quick stage wedged for minutes, and only the watchdog-driven main-thread fallbacks rescued anything. The static asset is evaluated natively by the browser: no bundler rewrite, no chunk registration, no importScripts. The base path (GitHub Pages serves under /DupeXam/) rides the same env the asset links read. */
export function CreateHashWorker(): Worker {
  return new Worker(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/workers/hash.worker.js`, { type: "module" });
}

/** Build the GPU batch worker (the accelerator lane — SHA-256 quick checksums in batched GPU dispatches; the worker itself posts GpuReady first and falls back silently when no adapter exists) — the static self-contained asset, same contract as CreateHashWorker. */
export function CreateGpuWorker(): Worker {
  return new Worker(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/workers/gpu.worker.js`, { type: "module" });
}

/** The main-thread GPU availability probe (SSR-safe, no worker spun up): true when this browser exposes navigator.gpu at all — the worker's adapter probe makes the final call. */
export function HasWebGpu(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator && typeof (navigator as unknown as { gpu?: unknown }).gpu === "object" && (navigator as unknown as { gpu?: unknown }).gpu !== null;
}

// ── The GPU worker singleton ────────────────────────────────────────────────
// The accelerator lane is created ONCE per page session and REUSED by every scan's pool: the first scan's worker probes the adapter, compiles the pipeline and stays warm; every later pool ADOPTS the same worker, asks it to REPLAY its cached Ready handshake (the GpuProbe control message) and starts hashing immediately — no second requestAdapter call at all. That reuse is the structural fix for the "stuck at probing the WebGPU adapter from the second run" defect (a terminated worker's live device leaked the adapter and the machine's next requestAdapter hung forever); the probe timeout in gpu-worker.worker.ts is the belt-and-braces backstop for a driver that wedges on the FIRST call.

/** The warm GPU worker (null before the first scan, after a refusal, or after the session retired it). */
let gpuWorkerSingleton: Worker | null = null;

/** The session-level refusal flag: once the adapter said NO (or the probe timed out), no later scan re-probes it this session — the CPU lanes carry every scan and the accelerator row names the reason once. */
let gpuSessionRefused = false;

/** Acquire the GPU worker for this scan's pool (null when this browser has no worker path or the session already retired the accelerator). The returned worker is the SHARED singleton: the pool must detach its handlers at shutdown and release it through ReleaseGpuWorker, never terminate it directly. */
export function AcquireGpuWorker(): Worker | null {
  // The refused session (a prior probe failed or timed out — stop re-probing).
  if (gpuSessionRefused) {
    return null;
  }
  // The lazy creation (a construction failure retires the session immediately).
  if (!gpuWorkerSingleton) {
    try {
      gpuWorkerSingleton = CreateGpuWorker();
    } catch {
      gpuSessionRefused = true;
      return null;
    }
  }
  return gpuWorkerSingleton;
}

/** True when the worker is the shared singleton (the pool's shutdown path parks it instead of terminating it). */
export function IsGpuWorkerSingleton(worker: Worker): boolean {
  return worker === gpuWorkerSingleton;
}

/** The GPU worker release modes: "keep" parks the healthy singleton for the next scan (a non-singleton worker still terminates); "refused" retires a dead adapter for the WHOLE session; "discard" terminates a broken worker (its device is destroyed first) without poisoning the session — a later scan may still probe fresh. */
export type GpuReleaseKind = "keep" | "refused" | "discard";

/** Release a GPU lane worker (the pool's teardown path). The device is destroyed BEFORE the terminate (the GpuShutdown message lands while the worker is still alive), so no adapter is ever leaked through an abrupt kill. */
export function ReleaseGpuWorker(worker: Worker, kind: GpuReleaseKind): void {
  // The keep path: the healthy singleton survives to the next scan — its handlers were already detached by the caller.
  if (kind === "keep" && worker === gpuWorkerSingleton) {
    return;
  }
  // The singleton bookkeeping (a refusal poisons the session; a discard only frees the slot).
  if (worker === gpuWorkerSingleton) {
    gpuWorkerSingleton = null;
    gpuSessionRefused = kind === "refused";
  }
  // The clean device destroy (best-effort — a worker that never booted simply ignores it).
  try {
    worker.postMessage({ Kind: "GpuShutdown" } satisfies GpuShutdownMessage);
  } catch {
    // The worker is already gone — the terminate below is all that matters.
  }
  // The delayed terminate (the shutdown message lands first; then the lane dies).
  setTimeout(() => {
    try {
      worker.terminate();
    } catch {
      // The lane is already dead.
    }
  }, 40);
}

