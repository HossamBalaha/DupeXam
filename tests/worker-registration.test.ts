import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/** The worker-registration contract suite — the regression guard for the MUTE LANE class. The organizer's fingerprint worker once registered `self.onmessage` behind a `typeof window === "undefined"` probe inside a module the pool ALSO imported on the main thread; the production bundler compiled the module once for the main-thread target and dead-code-eliminated the guarded registration from the worker bundle, so every lane booted mute — no job was ever answered and every content technique reported "no samples could be read" while the files themselves were perfectly readable. The split (a pure organizer-fingerprint.ts compute module + a thin organizer.worker.ts that registers unconditionally) is now asserted at the source level: a bundler cannot eliminate what the tests pin. */

// The repository root (this file lives under tests/).
const ROOT = path.resolve(path.dirname(__filename), "..");

// The worker entry source.
const workerSource = readFileSync(path.join(ROOT, "src/lib/dupexam/organizer.worker.ts"), "utf8");

// The pure compute module's source.
const computeSource = readFileSync(path.join(ROOT, "src/lib/dupexam/organizer-fingerprint.ts"), "utf8");

// The pool's import surface.
const poolSource = readFileSync(path.join(ROOT, "src/lib/dupexam/organizer-pool.ts"), "utf8");

// The compute module's source, comment-stripped (the header DOCUMENTS the mute-lane history in prose — the assertions target CODE, not the story).
const computeSourceStripped = computeSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("the organizer fingerprint worker registration", () => {
  it("the worker entry registers self.onmessage UNCONDITIONALLY", () => {
    // The registration must exist at all.
    expect(workerSource).toContain("self.onmessage");
    // And it must carry NO context probe guarding it — the guard is the dead-code-elimination vector this suite exists to prevent.
    expect(workerSource).not.toContain("insideDedicatedWorker");
    expect(workerSource).not.toContain('typeof window === "undefined"');
    expect(workerSource).not.toContain("importScripts");
  });

  it("the compute module is side-effect free (no onmessage anywhere)", () => {
    // The pure module must never install a handler — its job is to be importable by BOTH the worker and the main thread.
    expect(computeSourceStripped).not.toContain("onmessage");
    expect(computeSourceStripped).not.toContain("postMessage");
  });

  it("the pool imports the compute from the pure module, not the worker entry", () => {
    // A pool that reaches back into organizer.worker.ts for ComputeFingerprint re-creates the shared-module DCE trap.
    expect(poolSource).toContain('from "./organizer-fingerprint"');
    expect(poolSource).not.toContain('from "./organizer.worker"');
  });

  it("the pool binds onmessageerror on every lane it spins up", () => {
    // A lane that cannot STRUCTURALLY read a job must die its one death with the job re-queued — never stall to the silence watchdog.
    expect(poolSource).toContain("worker.onmessageerror");
  });
});
