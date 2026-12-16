/** The hash worker entry — a real module loaded through new Worker(new URL(…), { type: "module" }): TypeScript checks the whole worker source, and the pipeline shares one compiled artifact with the main thread. The liveness protocol: every job posts a Start ping the moment it begins, Progress pings while its chunked reads advance (throttled), and the Done result last — the pool's watchdog resets on pings, so a multi-GB digest on a slow disk keeps its lane alive for as long as it keeps reading and is never abandoned mid-hash. */
import { HashQuick, HashFast, HashFull, VerifyIdentical } from "./worker-core";
import { LARGE_FILE_NATIVE_LIMIT, FULL_HASH_CHUNK } from "./config";
import type { HashJob, HashResult, HashPing } from "./hash-worker";

/** The serial job queue (jobs run ONE AT A TIME per lane: the pool can push a second job while the first still awaits its file reads, and the shared hasher instances in worker-core would interleave their state — the queue makes every digest isolated). */
let queueTail: Promise<void> = Promise.resolve();

/** Build the throttled progress pinger for one job (one ping per 750ms — the pool's liveness watchdog needs a heartbeat, not a per-chunk message stream; a fast disk completing hundreds of chunks per second must not flood the lane's message queue). */
function MakeProgressPinger(jobId: number): () => void {
  // The last ping timestamp.
  let lastPing = 0;
  return () => {
    const now = Date.now();
    if (now - lastPing >= 750) {
      lastPing = now;
      const ping: HashPing = { Kind: "Progress", Id: jobId };
      self.postMessage(ping);
    }
  };
}

/** Run one job to completion and post its result (never throws — a lane NEVER hangs). */
async function ProcessJob(job: HashJob): Promise<void> {
  // The start ping (the pool arms the job's liveness watchdog the moment the lane actually begins it — a QUEUED job waiting behind a big digest can never time out while its lane keeps answering). The ping's own postMessage sits INSIDE the try (a throw from it used to reject the serial queue chain, silently dropping every later job on the lane until the watchdog respawned it).
  try {
    const startPing: HashPing = { Kind: "Start", Id: job.Id };
    self.postMessage(startPing);
  } catch {
    // A throwing Start ping settles the job as a failure instead of rejecting the queue chain (the catch posts the named result below through the shared path).
    const message: HashResult = { Id: job.Id, Ok: false, Result: "the lane could not report its start ping" };
    self.postMessage(message);
    return;
  }
  // The throttled progress pinger (every chunked read path reports liveness).
  const ping = MakeProgressPinger(job.Id);
  try {
    let result: string | boolean | null = null;
    if (job.Mode === "Quick") {
      result = await HashQuick(job.File as File, job.Algo ?? "sha256", ping);
    } else if (job.Mode === "Fast") {
      result = await HashFast(job.File as File, ping);
    } else if (job.Mode === "Full") {
      result = await HashFull(job.File as File, job.NativeLimit ?? LARGE_FILE_NATIVE_LIMIT, job.FullChunk ?? FULL_HASH_CHUNK, ping);
    } else if (job.Mode === "Verify") {
      result = await VerifyIdentical(job.FileA as File, job.FileB as File, ping);
    }
    const message: HashResult = { Id: job.Id, Ok: true, Result: result };
    self.postMessage(message);
  } catch (error) {
    const message: HashResult = { Id: job.Id, Ok: false, Result: String((error as Error)?.message ?? error) };
    self.postMessage(message);
  }
}

/** The message dispatcher (each arriving job chains onto the queue tail — start-to-finish isolation per job). The chain carries its own rejection guard: one rejected job must never poison the queue (every later job used to be silently skipped until the watchdog respawned the lane). */
self.onmessage = (event: MessageEvent<HashJob>): void => {
  queueTail = queueTail.then(() => ProcessJob(event.data)).catch(() => undefined);
};
