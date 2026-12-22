/** The organizer's fingerprint WORKER LANE — a thin entry that registers `self.onmessage` UNCONDITIONALLY (the same shape hash-worker.worker.ts carries) and delegates every computation to the pure organizer-fingerprint.ts module. The registration carries NO worker-context probe and NO guard: a guarded side effect does not survive the production bundler (the pool also imports the compute module on the main thread for its inline fallback, and the bundler compiled the previously-shared module once for the main-thread target — the guarded handler was dead-code-eliminated from the worker bundle, every lane booted mute, and every content technique reported "no samples could be read" although the files themselves were perfectly readable). The compute lives in its own side-effect-free module; this file exists only to be a worker. */
import { ComputeFingerprint } from "./organizer-fingerprint";
import type { OrganizerJob, OrganizerResult } from "./organizer-fingerprint";

// The message pump (bound at module load — this module is ONLY ever loaded inside a worker; the main thread imports organizer-fingerprint.ts instead, so an unconditional registration here can never install a handler on the window).
self.onmessage = async (event: MessageEvent<OrganizerJob>) => {
  // The job gate.
  const job = event.data;
  if (!job || job.Kind !== "Fingerprint") {
    return;
  }
  // The lane body — a failure is ALWAYS a Done with a null fingerprint (the pool counts it, the UI reports it). A bare throw here would reject the async handler with NO reply: the lane waits forever and the whole analysis hangs — the catch converts every crash (a malformed header, a hostile size field, an OOM in a parser) into the honest null result instead.
  try {
    const result = await ComputeFingerprint(job);
    (self as unknown as Worker).postMessage(result);
  } catch (error) {
    (self as unknown as Worker).postMessage({ Kind: "Done", Id: job.Id, Fingerprint: null, Reason: `the fingerprint computation failed (${String((error as Error)?.message ?? error)})` } satisfies OrganizerResult);
  }
};
