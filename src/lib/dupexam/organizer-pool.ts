/** The organizer's worker pool: the auto-governed lanes (1-32) the fingerprint pass fans out over, sized by the SAME governance the scan pool uses (WorkerCountFor + MAX_WORKER_LANES from the pipeline module — one sizing rule for the whole app). The pool is fire-and-forget per analysis run: every lane spins up at run start, the jobs stream through, and the lanes retire at the end — no lane ever touches the UI thread, so a 100,000-file analysis never blocks the workbench. THE INLINE FALLBACK: when no lane can be created (a worker-restricted embed) or every lane dies mid-run (a packaging quirk, a CSP), the remaining jobs run ComputeFingerprint on the MAIN THREAD with a cooperative yield — the By-Content techniques produce their clusters instead of an unexplained empty board. */
import { MAX_WORKER_LANES, WorkerCountFor } from "./pipeline";
import { ComputeFingerprint } from "./organizer-fingerprint";
import type { OrganizeFingerprint } from "./organizer";
import type { OrganizerJob, OrganizerResult } from "./organizer-fingerprint";

/** One lane slot (the in-flight job id rides on the slot — the result's job id resolves the RIGHT lane, never "the first busy one"). */
interface Lane {
  /** The worker. */
  Worker: Worker;
  /** True while a job is in flight. */
  Busy: boolean;
  /** The in-flight job's id (−1 when idle) — the onmessage closure matches it against the result. */
  CurrentJob: number;
}

/** The run's progress callback (done, total, the last file's name). */
export type PoolProgress = (done: number, total: number, lastName: string) => void;

/** The lane-silence watchdog budget: any lane ANSWERING (a result or a progress tick) re-arms the timer; this many ms of total silence across every live lane means the lane class wedged (a bootstrap that never finished, a worker stuck mid-read) — the lanes retire and the queue transfers to the inline fallback instead of an analysis that hangs forever with a spinner. */
const LANE_SILENCE_MS = 20000;

/** The pool's run outcome. */
export interface PoolOutcome {
  /** The fingerprints by file index (nulls for the failed reads). */
  Fingerprints: Map<number, OrganizeFingerprint>;
  /** The failed file count (read failures — named in the dialog). */
  Failed: number;
  /** True when the run was cancelled. */
  Cancelled: boolean;
  /** The first failure reasons (the dialog renders them — a silent failure board reads as "the techniques do not work"). */
  FailureReasons: string[];
  /** True when the jobs ran on the main thread (no lane existed or every lane died) — the dialog names the slower path honestly. */
  InlineFallback: boolean;
}

/** The auto-governed organizer pool. */
export class OrganizerPool {
  /** The lane slots (stable; a crashed lane's jobs re-dispatch onto the live ones). */
  private lanes: Lane[] = [];
  /** The pending queue (the jobs not yet dispatched). */
  private queue: OrganizerJob[] = [];
  /** The job id → file-name index (the progress line). */
  private names = new Map<number, string>();
  /** The settled fingerprints. */
  private fingerprints = new Map<number, OrganizeFingerprint>();
  /** The failure count. */
  private failed = 0;
  /** The done + total counters. */
  private done = 0;
  private total = 0;
  /** The cancel flag. */
  private cancelled = false;
  /** The run's resolver (set by Run). */
  private resolve: ((outcome: PoolOutcome) => void) | null = null;
  /** The progress callback. */
  private progress: PoolProgress | null = null;
  /** The cancel probe (the dialog's button). */
  private shouldCancel: (() => boolean) | null = null;

  /** The failure-reason ring (the first 5 DISTINCT — the outcome's FailureReasons board). */
  private failureReasons: string[] = [];
  /** True when this run served (or will serve) jobs on the main thread. */
  private inlineFallback = false;
  /** The lane-silence watchdog timer (re-armed on every result; retires a wedged lane class). */
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  /** The in-flight registry — job id → the job a lane is CURRENTLY working (the watchdog and the lane-death path recover or settle the exact job, instead of guessing at the queue that no longer holds it). */
  private inFlight = new Map<number, OrganizerJob>();
  /** True once the run settled (guards the double-Finish: the Pump settle probe and the inline tail could both settle, and the lost-job accounting ran twice — one run reported 743 failures for 372 files). */
  private settled = false;
  /** The pause probe + its wake hook (the SCAN's own pause contract mirrored: the pool dispatches NOTHING further while paused — an in-flight lane finishes its current file (a fingerprint read is a sub-second head-sample, so the park is near-instant), and Pump re-checks on every resume). */
  private isPaused: () => boolean = () => false;
  private onWait: () => Promise<void> = () => Promise.resolve();

  /** Construct with the SAME lane sizing the scan pool uses (the settings' workerCount ladder, auto = cores − 1, clamped 1-32). */
  constructor(private setting: string = "auto") {}

  /** Wire the pause probe (the dialog's Pause button mirrors the scan's — the pool parks its QUEUE; in-flight lanes finish their current sub-second head-sample read). */
  SetPauseProbe(isPaused: () => boolean, onWait: () => Promise<void>): void {
    this.isPaused = isPaused;
    this.onWait = onWait;
  }

  /** The live lane count this run sized to (the dialog reports it). */
  LaneCount(): number {
    return this.lanes.length;
  }

  /** Run the jobs through the pool (one await per analysis; the lanes retire after the settle). */
  Run(files: { Idx: number; File: File; Name: string }[], byteSampleBytes: number, textSampleChars: number, progress: PoolProgress, shouldCancel: () => boolean): Promise<PoolOutcome> {
    // The single-run guard.
    if (this.resolve) {
      return Promise.resolve({ Fingerprints: new Map(), Failed: files.length, Cancelled: true, FailureReasons: ["a second analysis started while one was still running"], InlineFallback: false });
    }
    // The state reset.
    this.fingerprints = new Map();
    this.names = new Map();
    this.queue = [];
    this.failed = 0;
    this.done = 0;
    this.cancelled = false;
    this.failureReasons = [];
    this.inlineFallback = false;
    this.progress = progress;
    this.shouldCancel = shouldCancel;
    this.total = files.length;
    this.inFlight = new Map();
    this.settled = false;

    // The spin-up (the governed lane count — never more lanes than jobs, never more than the ceiling).
    const laneCount = Math.max(1, Math.min(WorkerCountFor(this.setting), MAX_WORKER_LANES, files.length || 1));
    for (let lane = 0; lane < laneCount; lane += 1) {
      try {
        // The static self-contained worker asset (the bundler's `new Worker(new URL(...))` rewrite boots a classic worker whose chunk registration dies inside the worker — every lane booted MUTE in the shipped build; the static asset under public/workers/ is evaluated natively, so the lane actually answers).
        const worker = new Worker(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/workers/organizer.worker.js`, { type: "module" });
        // The lane slot (the closure binds the slot, so a result always frees the lane that carried it).
        const slot: Lane = { Worker: worker, Busy: false, CurrentJob: -1 };
        worker.onmessage = (event: MessageEvent<OrganizerResult>) => this.OnResult(slot, event.data);
        worker.onerror = () => this.OnLaneDead(slot);
        // The deserialization path (a job the lane cannot STRUCTURALLY read — a hostile transfer, a structured-clone failure — used to stall the lane until the silence watchdog retired the whole class; the lane now dies its ONE death with the job re-queued onto a sibling).
        worker.onmessageerror = () => {
          console.warn("[DupeXam organizer] a lane failed to deserialize a job — retiring that lane and re-queueing its work.");
          this.OnLaneDead(slot);
        };
        this.lanes.push(slot);
      } catch {
        // A failed spin-up leaves the lane out — the remaining lanes carry the queue (a single-lane pool still completes).
        break;
      }
    }

    // The zero-lane INLINE path (a worker-restricted embed, or every worker construction refused): the whole job list runs ComputeFingerprint on the MAIN THREAD with a cooperative yield — the honest slower path instead of an unexplained empty board.
    if (files.length > 0 && this.lanes.length === 0) {
      this.inlineFallback = true;
      const inlineJobs: OrganizerJob[] = files.map((file, position) => ({ Kind: "Fingerprint", Id: position, Idx: file.Idx, File: file.File, ByteSampleBytes: byteSampleBytes, TextSampleChars: textSampleChars }));
      inlineJobs.forEach((job) => this.names.set(job.Id, files[job.Id].Name));
      const promise = new Promise<PoolOutcome>((resolve) => {
        this.resolve = resolve;
      });
      void this.RunInline(inlineJobs, byteSampleBytes, textSampleChars);
      return promise;
    }

    // The empty-jobs short-circuit (a run with nothing to do settles immediately).
    if (files.length === 0) {
      this.Finish();
      this.resolve = null;
      return Promise.resolve({ Fingerprints: this.fingerprints, Failed: this.failed, Cancelled: this.cancelled, FailureReasons: this.failureReasons, InlineFallback: this.inlineFallback });
    }

    // The queue fill (the job ids are the array positions — stable for the whole run).
    files.forEach((file, position) => {
      const job: OrganizerJob = { Kind: "Fingerprint", Id: position, Idx: file.Idx, File: file.File, ByteSampleBytes: byteSampleBytes, TextSampleChars: textSampleChars };
      this.queue.push(job);
      this.names.set(position, file.Name);
    });

    // The promise + the dispatch.
    const promise = new Promise<PoolOutcome>((resolve) => {
      this.resolve = resolve;
    });
    this.ArmSilenceWatchdog();
    this.Pump();
    return promise;
  }

  /** Record one failure honestly: a reason that resolves to empty text lands as the named "no reason reported" placeholder, never as an empty/undefined string — the failure board joins reasons with " | " and a blank entry read as "the reads failed:  | " (two nothings separated by a bar), which named nothing and pointed the user at the wrong suspects. The ring keeps the FIRST FIVE DISTINCT reasons (a placeholder that already landed is never repeated five times — the board carried "(no reason was reported for this failure) | (no reason was reported for this failure)" and the real class never showed). */
  private RecordFailure(reason: string | null | undefined): void {
    // The text guard (undefined/empty/whitespace → the honest placeholder).
    const text = typeof reason === "string" ? reason.trim() : "";
    const entry = text || "(no reason was reported for this failure)";
    // The distinct-reason ring (capped at 5 — the board renders the first classes, not one class five times).
    if (this.failureReasons.length < 5 && !this.failureReasons.includes(entry)) {
      this.failureReasons.push(entry);
    }
  }

  /** (Re)arm the lane-silence watchdog: total silence across every live lane for LANE_SILENCE_MS retires the lane class and transfers the queue to the inline fallback — a worker bootstrap that wedged (a blocked chunk fetch, a frozen renderer) otherwise left the analysis spinner running forever with zero feedback. */
  private ArmSilenceWatchdog(): void {
    // The clear + re-arm (any lane answering proves the class is alive).
    if (this.silenceTimer !== null) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    // Only armed while lanes exist and jobs remain — the settle path clears it. A PAUSED run never arms it either (the parked queue is legitimately silent by design; the watchdog re-arms on the first post-resume result).
    if (this.isPaused() || this.lanes.length === 0 || (this.queue.length === 0 && this.lanes.every((lane) => !lane.Busy))) {
      return;
    }
    this.silenceTimer = setTimeout(() => {
      // The timer fired — every lane went silent mid-run. Retire them all; the inline fallback carries the remaining queue.
      this.silenceTimer = null;
      if (this.settled) {
        return;
      }
      LoggerLite(`every lane went silent for ${LANE_SILENCE_MS / 1000}s mid-run — retiring the lanes and transferring the queue to the main thread`);
      // The pending board: the queued jobs PLUS every in-flight job pulled from the registry (the OLD lookup probed the queue for the in-flight id, but the job was shift()-ed OUT of the queue at dispatch — every in-flight job read as "lost", counted as a failure, and never re-ran).
      const pending: OrganizerJob[] = [...this.queue];
      for (const lane of this.lanes) {
        const job = lane.CurrentJob >= 0 ? this.inFlight.get(lane.CurrentJob) ?? null : null;
        if (job) {
          pending.push(job);
        }
        this.inFlight.delete(lane.CurrentJob);
        try {
          lane.Worker.terminate();
        } catch {
          // Already dead.
        }
        lane.Busy = false;
        lane.CurrentJob = -1;
      }
      this.lanes = [];
      this.queue = [];
      if (pending.length > 0) {
        this.inlineFallback = true;
        const byteSampleBytes = pending[0]?.ByteSampleBytes ?? 16 * 1024;
        const textSampleChars = pending[0]?.TextSampleChars ?? 4096;
        void this.RunInline(pending, byteSampleBytes, textSampleChars);
        return;
      }
      this.Finish();
    }, LANE_SILENCE_MS);
  }
  /** The INLINE runner: the remaining jobs run ComputeFingerprint on the MAIN THREAD, sequentially, with a cooperative yield every ~40 files (the UI never freezes) and the cancel probe honored between files. Used when no lane could be created OR every lane died mid-run — the By-Content techniques still produce their clusters instead of an empty board. The jobs keep their ORIGINAL ids (the progress line names the right file; the old re-queue minted fresh array-position ids, so a re-queued subset reported the wrong names). */
  private async RunInline(jobs: OrganizerJob[], _byteSampleBytes: number, _textSampleChars: number): Promise<void> {
    for (const job of jobs) {
      // The cancel probe (the finished files keep their fingerprints; the settle reports the truth).
      if (this.cancelled || (this.shouldCancel?.() ?? false)) {
        this.cancelled = true;
        break;
      }
      // The pause park (the scan's registered-waiter contract: the inline loop parks on ONE promise per pause episode — the resume/cancel pulse settles it; the loop re-checks the probe between episodes and never spins).
      while (this.isPaused() && !this.cancelled && !(this.shouldCancel?.() ?? false)) {
        await this.onWait();
      }
      if (this.cancelled || (this.shouldCancel?.() ?? false)) {
        this.cancelled = true;
        break;
      }
      let result: OrganizerResult;
      try {
        result = await ComputeFingerprint(job);
      } catch (error) {
        result = { Kind: "Done", Id: job.Id, Fingerprint: null, Reason: `the inline fingerprint computation failed (${String((error as Error)?.message ?? error)})` };
      }
      this.done += 1;
      if (result.Fingerprint) {
        this.fingerprints.set(result.Fingerprint.Idx, result.Fingerprint);
      } else {
        this.failed += 1;
        this.RecordFailure(result.Reason);
      }
      this.progress?.(this.done, this.total, this.names.get(job.Id) ?? "");
      // The cooperative yield (a 40-file batch between frames — the main thread breathes).
      if (this.done % 40 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }
    this.Finish();
  }

  /** Dispatch every dispatchable job onto a free lane. */
  private Pump(): void {
    // The cancel short-circuit (the queue drains without dispatch).
    if (this.cancelled || (this.shouldCancel?.() ?? false)) {
      this.cancelled = true;
      this.queue = [];
      this.Finish();
      return;
    }
    // The pause park (the scan's own contract: NOTHING further dispatches while paused — the in-flight lanes finish their current head-sample and the queue waits; the parked pump re-arms on the next OnResult/resume pulse, and the silence watchdog must NOT fire over a legitimate park).
    if (this.isPaused()) {
      return;
    }
    // The lane walk.
    for (const lane of this.lanes) {
      if (lane.Busy) {
        continue;
      }
      const job = this.queue.shift();
      if (!job) {
        break;
      }
      lane.Busy = true;
      lane.CurrentJob = job.Id;
      // The in-flight registry (the watchdog and the lane-death path recover the EXACT job — the queue no longer holds it).
      this.inFlight.set(job.Id, job);
      try {
        lane.Worker.postMessage(job);
      } catch {
        // The post refused (a dead worker) — the lane dies and the job re-queues.
        lane.Busy = false;
        this.inFlight.delete(job.Id);
        this.Requeue(job);
        this.OnLaneDead(lane);
      }
    }
    // The settle probe (every job settled and every lane idle).
    if (this.queue.length === 0 && this.lanes.every((lane) => !lane.Busy)) {
      this.Finish();
    }
  }

  /** Re-queue a displaced job (a dead lane's in-flight work rides the remaining lanes). */
  private Requeue(job: OrganizerJob): void {
    // The head-of-queue re-insert (the order stays roughly stable).
    this.queue.unshift(job);
  }

  /** One result lands (the CARRYING lane frees — the closure bound it at spin-up, so concurrent lanes can never cross their results). */
  private OnResult(lane: Lane, result: OrganizerResult): void {
    // The straggler guard: a result from a lane the watchdog already retired (or a duplicate id) must never count twice — the old handler counted EVERY arrival, and a retire-then-answer race double-counted the same job (the 743-of-372 arithmetic: more failures than files).
    if (this.settled || !this.lanes.includes(lane) || this.inFlight.get(result.Id) === undefined) {
      return;
    }
    // The done counters + the fingerprint.
    this.done += 1;
    this.inFlight.delete(result.Id);
    if (result.Fingerprint) {
      this.fingerprints.set(result.Fingerprint.Idx, result.Fingerprint);
    } else {
      this.failed += 1;
      this.RecordFailure(result.Reason);
      LoggerLite(`the fingerprint read failed: ${result.Reason || "(no reason was reported)"}`);
    }
    // The lane frees.
    if (lane.CurrentJob === result.Id) {
      lane.Busy = false;
      lane.CurrentJob = -1;
    }
    // The progress tick.
    this.progress?.(this.done, this.total, this.names.get(result.Id) ?? "");
    // The silence watchdog re-arm (a lane just answered — the class is alive; a paused run skips the arm and re-arms on the first post-resume result).
    this.ArmSilenceWatchdog();
    // The next dispatch (a paused run parks here — the resume pulse's ResumePump carries the queue).
    this.Pump();
  }

  /** The resume pulse (the dialog's Resume button): the parked queue dispatches again. Idempotent — a resume with nothing parked, or on a settled run, changes nothing. */
  ResumePump(): void {
    if (!this.settled && !this.cancelled && this.queue.length > 0) {
      this.Pump();
    }
  }

  /** A lane died (a worker error): retire it, settle its in-flight job as a failure (the read never completes — the honest count, never a hang). A module-load or CSP failure kills the WHOLE class — re-dispatching the job onto a sibling lane would only kill the sibling, so the job settles with the file named and the zero-lane path carries the rest inline. */
  private OnLaneDead(lane: Lane): void {
    // The dead lane's slot.
    const index = this.lanes.indexOf(lane);
    if (index < 0 || this.settled) {
      return;
    }
    // The in-flight job is lost — count the failure honestly (WITH a reason: a lane that dies mid-job leaves a hole the board must name, never a reasonless failure count that rendered as an empty " | " bar in the dialog). */
    if (lane.Busy && lane.CurrentJob >= 0) {
      this.inFlight.delete(lane.CurrentJob);
      this.done += 1;
      this.failed += 1;
      this.RecordFailure(`the lane for “${this.names.get(lane.CurrentJob) ?? "a file"}” died mid-read (a worker error) — that file's sample never reported back`);
      lane.Busy = false;
      lane.CurrentJob = -1;
    }
    // The retirement.
    try {
      lane.Worker.terminate();
    } catch {
      // Already dead.
    }
    this.lanes.splice(index, 1);
    // The zero-lane dead end: every REMAINING job transfers to the INLINE fallback (the main thread carries the rest — a dead worker class must never end the analysis with an unexplained empty board); with nothing queued the run settles outright.
    if (this.lanes.length === 0) {
      if (this.queue.length > 0) {
        this.inlineFallback = true;
        const pending = [...this.queue];
        const byteSampleBytes = pending[0]?.ByteSampleBytes ?? 16 * 1024;
        const textSampleChars = pending[0]?.TextSampleChars ?? 4096;
        this.queue = [];
        // The silence watchdog must not fire over the inline pass (a >20s main-thread run was Finish()ed early while RunInline kept working underneath).
        if (this.silenceTimer !== null) {
          clearTimeout(this.silenceTimer);
          this.silenceTimer = null;
        }
        void this.RunInline(pending, byteSampleBytes, textSampleChars);
        return;
      }
      this.Finish();
      return;
    }
    this.Pump();
  }

  /** Settle the run (terminate the lanes, resolve the promise) — idempotent: the Pump settle probe, the inline tail and the cancel path can all race the settle, and a second pass double-resolved the promise AND double-counted the lost jobs (the 743-of-372 arithmetic). */
  private Finish(): void {
    // The settle guard (exactly one settle per run).
    if (this.settled) {
      return;
    }
    this.settled = true;
    // The silence watchdog teardown (a settled run has nothing left to watch).
    if (this.silenceTimer !== null) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    // The lost-job accounting (the belt-and-braces truth: a settle with unaccounted jobs — a lane class that died without reporting, a re-queue that never re-dispatched — counts them as FAILED with a reason, so an all-empty outcome can never read as a reasonless zero the dialog cannot explain). A CANCEL's un-run jobs are intentionally un-run — they stay uncounted, the "cancelled" verdict carries them.
    if (!this.cancelled && this.done < this.total) {
      const lost = this.total - this.done;
      this.failed += lost;
      this.RecordFailure(`${lost} job${lost === 1 ? "" : "s"} never reported back — the sampling run settled early`);
    }
    // The lane teardown.
    for (const lane of this.lanes) {
      try {
        lane.Worker.terminate();
      } catch {
        // Already dead.
      }
    }
    this.lanes = [];
    // The resolve.
    this.resolve?.({ Fingerprints: this.fingerprints, Failed: this.failed, Cancelled: this.cancelled, FailureReasons: this.failureReasons, InlineFallback: this.inlineFallback });
    this.resolve = null;
  }

  /** The hard cancel (a dialog close mid-run — the lanes die, the settle reports the truth). */
  Cancel(): void {
    this.cancelled = true;
    this.queue = [];
    this.Finish();
  }
}

/** The pool's own log line (the ring logger import stays off the pool module — the worker layer keeps no React/UI imports). */
function LoggerLite(detail: string): void {
  // The console-only line (the organizer's dialog carries the user-visible report).
  console.warn(`[DupeXam organizer] ${detail}`);
}
