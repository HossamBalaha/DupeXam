/** The parallel-hashing capability probe: the environment's support for multi-threaded WASM hashing. WebAssembly threads need SharedArrayBuffer + crossOriginIsolated (COOP/COEP headers); when the browser environment permits, hash-wasm's threaded builders CAN engage worker-threaded SIMD hashing. DupeXam's pool ALREADY parallelizes over files (one lane per worker), so the threaded-WASM path matters only for the single-lane degenerate case — the probe reports the capability, the pool log names it, and the hash-wasm instantiations stay single-threaded UNLESS the environment is fully capable AND the lane count is 1 (the one configuration where the second thread buys throughput). The probe is deliberately read-only and side-effect free: no WASM is compiled here. */
import { Logger } from "./logger";

/** The capability snapshot (reported once per session). */
export interface ParallelCapability {
  /** SharedArrayBuffer is available (the primitive WASM threads share memory through). */
  SharedArrayBuffer: boolean;
  /** The context is cross-origin isolated (COOP/COEP — the security precondition browsers demand before exposing SAB to workers). */
  CrossOriginIsolated: boolean;
  /** Multi-threaded WASM is viable: SAB + isolation + the hardware threads to use them. */
  ThreadsViable: boolean;
  /** The logical core count (the ceiling any thread pool honors). */
  Cores: number;
  /** The reason string when not viable (the log line + the docs table read it). */
  Reason: string;
}

/** The cached probe (the capability cannot change mid-session — the page would need a reload with new headers). */
let cached: ParallelCapability | null = null;

/** Probe the environment's multi-threaded WASM capability (deterministic per session; safe in every context — the globals are typeof-guarded). */
export function ProbeParallelCapability(): ParallelCapability {
  if (cached) {
    return cached;
  }
  // The primitive (typeof guards keep SSR and non-browser contexts honest).
  const hasSab = typeof SharedArrayBuffer !== "undefined";
  const isolated = typeof crossOriginIsolated !== "undefined" ? crossOriginIsolated === true : false;
  // The core count (the fallback of 1 keeps the math conservative).
  const cores = typeof navigator !== "undefined" && typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency > 0 ? Math.floor(navigator.hardwareConcurrency) : 1;
  // The verdict (both primitives AND a second thread to give the work to).
  const viable = hasSab && isolated && cores >= 2;
  const reason = viable ? "" : !hasSab ? "SharedArrayBuffer is unavailable" : !isolated ? "the context is not cross-origin isolated (COOP/COEP headers absent)" : cores < 2 ? "the machine reports a single logical core" : "";
  cached = { SharedArrayBuffer: hasSab, CrossOriginIsolated: isolated, ThreadsViable: viable, Cores: cores, Reason: reason };
  return cached;
}

/** Report the capability once at scan start (the log line the Performance docs reference — the "why no threaded WASM" answer names the exact missing primitive, never a silent absence). */
export function LogParallelCapability(): void {
  const cap = ProbeParallelCapability();
  if (cap.ThreadsViable) {
    Logger.Info("Multi-threaded WASM hashing is viable", `SharedArrayBuffer + cross-origin isolation present over ${cap.Cores} logical cores — the pool parallelizes over lanes by default; a single-lane run engages the threaded builder`);
  } else if (cap.Cores >= 2) {
    Logger.Info("Multi-threaded WASM hashing stays off", `${cap.Reason} — the worker pool parallelizes over lanes instead, so throughput is unaffected`);
  }
}
