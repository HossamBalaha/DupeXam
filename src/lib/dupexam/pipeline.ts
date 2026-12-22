/** The multi-stage duplicate detection pipeline (size → quick → fast → full → verify → similar) over one shared worker pool. */
import type { FileRecord, DuplicateGroup, ScanRoot } from "./types";
import { CreateHashWorker, CreateGpuWorker, IsHashPing, ReleaseGpuWorker, type QuickAlgo, type HashJob, type HashResult, type HashWorkerMessage, type HashOutcome, type GpuReadyMessage } from "./hash-worker";
import { JaccardNames, Levenshtein, NormalizeName, PerceptualSimilarity } from "./utils";
import { Logger } from "./logger";

/** The worker lane ceiling — the maximum any setting or the auto governor may allocate (the 32-lane top of the explicit ladder). */
export const MAX_WORKER_LANES = 32;

/** The worker pool sizing. The explicit ladder runs 1-32; the auto mode resolves cores − 1 (one lane stays free for the UI) clamped to the same 1-32 band, and the governor in StageContext then ramps the live lane count inside that band while the scan works. */
export function WorkerCountFor(setting: string): number {
  // The explicit counts (1-32).
  const explicit = parseInt(setting, 10);
  if (!Number.isNaN(explicit) && explicit > 0) {
    return Math.min(MAX_WORKER_LANES, Math.max(1, explicit));
  }
  // The auto sizing (leave a core for the UI).
  const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
  return Math.max(1, Math.min(MAX_WORKER_LANES, cores - 1));
}

/** The lane liveness idle window (2 minutes): a STARTED job whose lane reports no progress for this long is genuinely wedged (a stalled network share, a silently hung read) — not merely slow — and is the ONLY thing that abandons a job. A lane that keeps completing chunks NEVER times out, no matter how many gigabytes it reads or how slow the disk is. */
const LANE_IDLE_MS = 120000;

/** The whole-lane silence floor (8 minutes): a QUEUED job (dispatched but never started) expires only when its lane goes WHOLLY silent — every message from the lane re-arms the floor, so a job waiting behind a multi-GB digest can never out-wait it while the lane stays alive; only a worker that died without firing onerror leaves the floor to fire. */
const LANE_SILENCE_MS = 480000;

/** The per-job requeue cap: a job displaced by a crashed or wedged lane is retried ONCE on a fresh lane; a second displacement settles it as a failure (the file is reported in the stage's failure report instead of looping poison jobs through the pool forever). */
const JOB_MAX_REQUEUES = 1;

/** The enumeration-overlap quick scheduler — the streaming pre-hash. While the directory walk still enumerates, every file whose SIZE class already holds another file dispatches its quick checksum to the shared pool immediately (the GPU lane serves the SHA-256 jobs the same way the ordinary quick stage does), so the quick stage no longer starts from zero when the walk finishes — on a large tree most quick digests are already computed by then. The scheduler owns ONLY the overlap: records whose size class never collides never hash (the ordinary StageQuick sweep after the walk covers everything the overlap missed, including failures and late collisions). */
export class QuickStreamScheduler {
  // The streamed files array (the records land here as the walk pushes them).
  private files: FileRecord[];
  // The granted roots (the File resolution + the cross-root memo).
  private roots: ScanRoot[];
  // The shared stage context (the pool + the cache + the live lane count).
  private ctx: StageContext;
  // The quick-hash algorithm (the GPU lane serves SHA-256 only — LaneForJob makes the routing call).
  private algo: QuickAlgo;
  // The abort probe (the enumeration's own contract).
  private shouldAbort: () => boolean;
  // The pause probe (the pump parks between dispatches while the scan is paused).
  private isPaused: () => boolean;
  // The resume waiter (resolves instantly on resume or cancel).
  private onWait: () => Promise<void>;
  // The streamed-progress reporter (the scan runner throttles it into the live store).
  private onProgress: (done: number, bytes: number) => void;
  // The size buckets (the streaming twin of StageSize — a record becomes a candidate the moment its size class gains a second member).
  private sizeBuckets = new Map<number, number[]>();
  // The dispatch queue (the not-yet-hashed candidates, in enumeration order).
  private queued: number[] = [];
  // The in-flight hash promises (the dispatch width bounds this set).
  private hashing = new Set<Promise<void>>();
  // The single-pump guard (one pump loop serves every Add call).
  private pumping = false;
  // The live pump turn (the promise the Finish drain rides — a running turn's queue must be DRAINED, not abandoned to race the ordinary quick stage).
  private turn: Promise<void> | null = null;
  // The completion counters (hashes completed + the sampled windows they read).
  Done = 0;
  BytesDone = 0;
  // The memo hits the overlap served (the honest pre-hash accounting — a memo hit never dispatches a job).
  MemoHits = 0;

  constructor(files: FileRecord[], roots: ScanRoot[], ctx: StageContext, options: { Algo: QuickAlgo; ShouldAbort: () => boolean; IsPaused: () => boolean; OnWait: () => Promise<void>; OnProgress: (done: number, bytes: number) => void }) {
    this.files = files;
    this.roots = roots;
    this.ctx = ctx;
    this.algo = options.Algo;
    this.shouldAbort = options.ShouldAbort;
    this.isPaused = options.IsPaused;
    this.onWait = options.OnWait;
    this.onProgress = options.OnProgress;
  }

  /** Feed one enumeration batch (the records already pushed into the files array; the seed — the persistent-digest memo stamp — must happen BEFORE this call so the pump's memo check sees it). */
  Add(start: number, count: number): void {
    for (let idx = start; idx < start + count && idx < this.files.length; idx += 1) {
      // The record (the index rides its array position — no indexOf scan, the O(n²) walk is banned).
      const record = this.files[idx];
      const list = this.sizeBuckets.get(record.Size);
      if (list) {
        list.push(idx);
        // A second (or later) member: the record just became a candidate.
        this.queued.push(idx);
        // The FIRST collision also queues the earlier member (it was waiting for a size twin).
        if (list.length === 2) {
          this.queued.push(list[0]);
        }
      } else {
        this.sizeBuckets.set(record.Size, [idx]);
      }
    }
    void this.Pump();
  }

  /** The dispatch loop: bounded-width dispatch from the queue, pause-aware between waves, one waiter race per wave. The turn slot is claimed as a gate BEFORE the loop starts — a fully-synchronous empty-queue turn would otherwise null the slot inside its own body before this method pins its settled promise onto it, and the stale turn would read "running" forever (the Finish drain would microtask-spin against it). */
  private async Pump(): Promise<void> {
    if (this.pumping) {
      return;
    }
    this.pumping = true;
    // The gate: settles when the WHOLE turn ends (loop body included), carrying the rejection guard at the source so neither the fire-and-forget Add path nor Finish's await ever sees a lane failure escape.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.turn = gate;
    try {
      await this.TurnLoop();
    } catch {
      // The rejection guard (see the gate comment).
    } finally {
      this.pumping = false;
      release();
      // Only the slot's OWNER releases it — a successor turn (a late Add that started its own Pump) keeps the slot.
      if (this.turn === gate) {
        this.turn = null;
      }
    }
  }

  /** The pump's actual loop (owned by the gate): bounded dispatch, pause checkpoints, one waiter race per wave. A late batch arriving after the loop exits is served by its own Add — that call sees pumping released and starts a fresh turn. */
  private async TurnLoop(): Promise<void> {
    while (this.queued.length > 0 && !this.shouldAbort()) {
      // The pause checkpoint (the same contract the enumeration walk carries).
      while (this.isPaused() && !this.shouldAbort()) {
        await this.onWait();
      }
      if (this.shouldAbort()) {
        this.queued = [];
        return;
      }
      // The dispatch width (twice the live lanes — the pool's own queue absorbs the bursts; bounded so an unbounded queue never piles onto one message channel).
      const width = Math.max(2, Math.min(MAX_WORKER_LANES, (this.ctx.AutoGovernor ? this.ctx.LiveLanes : this.ctx.Size) * 2));
      while (this.hashing.size < width && this.queued.length > 0) {
        const idx = this.queued.shift() ?? -1;
        if (idx < 0) {
          continue;
        }
        const task = this.HashOne(idx);
        this.hashing.add(task);
        task.finally(() => this.hashing.delete(task)).catch(() => undefined);
      }
      if (this.queued.length === 0 && this.hashing.size === 0) {
        break;
      }
      // Wait for the wave to make room (a completed job frees a dispatch slot) — the race runs over rejection-guarded twins so one lane's failure never tears the pump down.
      if (this.hashing.size > 0) {
        await Promise.race([...this.hashing].map((task) => task.then(() => undefined, () => undefined)));
      }
    }
  }

  /** Hash one queued candidate (the memo check first — a seeded record never dispatches a job; a failure leaves the null hash for the ordinary quick sweep to retry). */
  private async HashOne(idx: number): Promise<void> {
    const record = this.files[idx];
    if (!record || record.QuickHash !== null) {
      return;
    }
    // The memo hit: this exact record, then the same relative path under another granted root name.
    const memoHit = this.ctx.Cache.RecallMemo(record, "Quick") ?? this.ctx.Cache.RecallCrossRootMemo(record, this.roots, "Quick");
    if (memoHit) {
      record.QuickHash = memoHit;
      this.MemoHits += 1;
      this.Done += 1;
      this.onProgress(this.Done, this.BytesDone);
      return;
    }
    // The real file resolution (a vanished file stays null — the ordinary sweep reports it).
    const file = await this.ctx.Cache.Get(record, this.roots);
    if (!file) {
      return;
    }
    const outcome = await this.ctx.Pool.Run({ Mode: "Quick", File: file, Algo: this.algo });
    if (this.shouldAbort()) {
      return;
    }
    record.QuickHash = outcome.Ok ? String(outcome.Result) : null;
    this.ctx.Cache.StoreMemo(record, "Quick", record.QuickHash);
    if (outcome.Ok) {
      this.Done += 1;
      // The sampled-window byte count (the same windows the ordinary quick stage reads).
      this.BytesDone += QuickSampleBytes(record.Size);
      this.onProgress(this.Done, this.BytesDone);
    }
  }

  /** Drain: wait until the queue is empty, every in-flight hash settled, and no pump turn left running (the scan runner calls this after the walk finishes). The walk-outpaces-hash case is the NORMAL overlap outcome — the last onBatch's pump turn is still mid-flight here, so Finish RIDES that turn and loops until quiet; a plain one-shot Pump call would no-op against the live turn and strand the queued tail to double-hash against the ordinary quick stage (the same file dispatched by both, its bytes counted twice). */
  async Finish(): Promise<void> {
    while (!this.shouldAbort()) {
      // The pause checkpoint (the same contract the walk and the pump carry — a parked drain must not microtask-spin against a paused pump).
      if (this.isPaused()) {
        await this.onWait();
        continue;
      }
      // Ride the live turn to its end, or start one (a fresh quiet queue returns immediately).
      const live = this.turn;
      if (live) {
        await live;
      } else {
        await this.Pump();
      }
      await Promise.all([...this.hashing].map((pending) => pending.then(() => undefined, () => undefined)));
      // Quiet only when nothing is queued, nothing is in flight, and no turn is running.
      if (this.queued.length === 0 && this.hashing.size === 0 && this.turn === null) {
        return;
      }
    }
    // The abort path drops the queue in concert with the pump.
    this.queued = [];
  }

  /** The overlap's live throughput (items per second since the first dispatch — the auto governor's probe during enumeration). */
  Rate(): number {
    return this.Done / Math.max(0.001, (Date.now() - this.StartedAt) / 1000);
  }

  // The first dispatch timestamp (the rate denominator).
  private StartedAt = Date.now();
}

/** The bytes the quick stage actually READS from one file: the 64 KB head window, plus the 64 KB tail window when the file exceeds one window, plus the 64 KB middle band when it exceeds three (worker-core.ts owns the sampling — this mirrors its windows so the statistics counter stays honest). Exported for the test suite. */
export function QuickSampleBytes(size: number): number {
  // The quick window (64 KB, the same constant worker-core.ts reads).
  const window = 65536;
  // The head window always reads.
  let total = Math.min(size, window);
  // The tail window reads only past one window.
  if (size > window) {
    total += window;
  }
  // The middle band reads only past three windows.
  if (size > window * 3) {
    total += window;
  }
  return total;
}

/** The resolved-File cache shared across stages — one File resolution per identity, plus the cross-root digest memo (the same file granted under two roots hashes once). */
export class FileCache {
  // The identity (root index + relative path) → resolved File map (a null value is a cached MISS — the ONLY key; a 32-bit
  // path hash can collide and would serve the wrong file's bytes: the wrong digest).
  private map = new Map<string, File | null>();
  // The null-since timestamps (a cached MISS retries after 30s — one transient resolution failure used to poison every later stage for the whole scan).
  private nullAt = new Map<string, number>();
  // The digest memo: root-relative path + size + mtime → { Quick, Fast, Full } — the memo serves
  // the SAME tree granted under two root names (a cross-root re-grant). The path rides the key:
  // a name+size+mtime-only key would hand one folder's digest to a DIFFERENT file that happens
  // to share the name, size and timestamp (a camera burst, an export pair) and report false
  // duplicate groups without ever hashing the second file.
  private memo = new Map<string, { Quick: string | null; Fast: string | null; Full: string | null }>();

  /** The persistent-digest sink (the cross-session cache): when attached, every digest stored into the memo ALSO lands here — the scan runner binds the IndexedDB-backed capture after the cache is seeded, so the two layers never feed each other in a loop. */
  PersistentSink: ((record: FileRecord, kind: "Quick" | "Fast" | "Full", digest: string | null) => void) | null = null;

  /** The memo hits this cache SERVED (the in-scan + cross-session digest reuse counter — the scan runner publishes it per tick so the live graphs can chart the cache-served rate alongside the GPU dispatch rate). */
  MemoHitsServed = 0;

  /** The memo key for one record's content identity (the root-relative path + the size + the mtime). */
  MemoKey(record: FileRecord): string {
    return `${record.RootIdx}::${record.Path}:${record.Size}:${record.Mtime}`;
  }

  /** The memo hit for one digest kind (null when this content was not hashed yet). A served hit increments the cache's honest reuse counter. */
  RecallMemo(record: FileRecord, kind: "Quick" | "Fast" | "Full"): string | null {
    const hit = this.memo.get(this.MemoKey(record))?.[kind] ?? null;
    if (hit !== null) {
      this.MemoHitsServed += 1;
    }
    return hit;
  }

  /** Store one digest kind under the record's content identity. */
  StoreMemo(record: FileRecord, kind: "Quick" | "Fast" | "Full", digest: string | null): void {
    const key = this.MemoKey(record);
    const entry = this.memo.get(key) ?? { Quick: null, Fast: null, Full: null };
    entry[kind] = digest;
    this.memo.set(key, entry);
    // The persistent capture (a successful digest with a sink attached lands in the cross-session dictionary; null digests — hash failures — never persist).
    if (digest !== null && this.PersistentSink) {
      this.PersistentSink(record, kind, digest);
    }
  }

  /** Get or resolve a record's File through the root's unified grant (FS-API handle walk or the input-root staged map). NEGATIVE results are cached too — a vanished deep path used to re-walk the whole directory chain in every one of the four hash stages. */
  async Get(record: FileRecord, roots: ScanRoot[]): Promise<File | null> {
    // The root lookup.
    const root = roots[record.RootIdx];
    if (!root || !root.Granted) {
      return null;
    }
    // The relative path decomposition.
    const rel = record.Path.slice(root.Name.length + 1);
    // The identity memo key (root index + relative path — collision-free by construction).
    const identity = `${record.RootIdx}::${rel}`;
    if (this.map.has(identity)) {
      const cached = this.map.get(identity) ?? null;
      if (cached !== null) {
        return cached;
      }
      // The negative-TTL gate (a miss older than 30s retries — the resolution may succeed seconds later; a fresh miss stands).
      if (Date.now() - (this.nullAt.get(identity) ?? 0) < 30000) {
        return null;
      }
      this.map.delete(identity);
      this.nullAt.delete(identity);
    }
    try {
      const file = await root.Granted.GetFile(rel);
      if (!file) {
        // The null-miss stamp on the RESOLUTION path (GetFile never throws — it catches internally and returns null, so the catch below never fires and the negative TTL was dead code; a vanished candidate stops re-walking its directory chain in every stage).
        this.map.set(identity, null);
        this.nullAt.set(identity, Date.now());
        return null;
      }
      // The resolution memo (a hit clears the null stamp).
      this.map.set(identity, file);
      this.nullAt.delete(identity);
      return file;
    } catch {
      this.map.set(identity, null);
      this.nullAt.set(identity, Date.now());
      return null;
    }
  }

  /** The cross-root digest probe: the SAME relative path re-granted under a different root name (a re-grant of one tree) reuses the QUICK digest — and only the quick one. The confirming fast/full digests are always derived from the file's own bytes: a same-path+size+mtime twin under a different tree could hold different content, and a memo-adopted full digest would fabricate a SHA-256 the file never earned (exactly the false-duplicate class the within-tree memo guards against). */
  RecallCrossRootMemo(record: FileRecord, roots: ScanRoot[], kind: "Quick" | "Fast" | "Full"): string | null {
    // The kind gate (quick only — the sampled checksum; every later stage reads the real bytes).
    if (kind !== "Quick") {
      return null;
    }
    // The record's root + relative path.
    const ownRoot = roots[record.RootIdx];
    if (!ownRoot) {
      return null;
    }
    const rel = record.Path.slice(ownRoot.Name.length + 1);
    // The other roots carrying the same relative path AND the same size + mtime.
    for (let i = 0; i < roots.length; i += 1) {
      if (i === record.RootIdx) {
        continue;
      }
      const twin = roots[i];
      const twinKey = `${i}::${twin.Name}/${rel}:${record.Size}:${record.Mtime}`;
      const hit = this.memo.get(twinKey);
      if (hit && hit[kind]) {
        // A cross-root served hit counts toward the honest reuse counter too (the scan graphs chart it alongside the within-tree memo hits).
        this.MemoHitsServed += 1;
        return hit[kind];
      }
    }
    return null;
  }
}

/** One pending job's bookkeeping (the watchdog state the liveness protocol drives). */
interface PendingJob {
  /** The resolve-as-outcome callback (exactly-once semantics — every settle path deletes the entry first). */
  resolve: (value: HashOutcome) => void;
  /** The armed watchdog (null only after a clear). */
  timer: ReturnType<typeof setTimeout> | null;
  /** The owning lane index (moves on a requeue). */
  lane: number;
  /** True once the lane posted the job's Start ping. */
  started: boolean;
  /** The requeue count (a displaced job retries once). */
  requeues: number;
  /** The GPU-fallback requeue count (a quick job that FAILED on the GPU lane gets one CPU retry — a separate budget from the displacement requeue, so a failing accelerator never consumes the poison-job cap). */
  gpuFallbacks: number;
  /** The serialized payload (a requeue re-posts the SAME job; the File handles survive the lane's death — only the lane's partial digest dies with it). */
  payload: Omit<HashJob, "Id">;
}

/** The pool that fans jobs out to workers — persistent across the whole scan (one spin-up, not one per stage). The liveness contract replaces the old byte-guessing leash: a job is abandoned ONLY when its lane stops reporting progress (Start/Progress pings per chunk), never merely because it is big — the old dispatch-time "45s + 60s per GB" wall clock expired QUEUED jobs waiting behind a large digest, killed the HEALTHY lane mid-hash and destroyed its in-flight multi-GB work, cascading across every lane on large corpora; the watchdog now watches liveness, not the calendar. The pool is also RESIZABLE: the auto governor grows and shrinks the live lane count mid-scan (Resize fills empty slots to grow and reclaims only IDLE lanes to shrink — a busy lane is never killed, so no in-flight digest is ever lost to a resize; the slots themselves are STABLE, a retired lane's index is only ever nulled, so every pending job's lane reference stays valid through any resize). */
export class HashPool {
  // The lane slots (a STABLE array: null marks a retired lane; indices never shift, so pending jobs' lane references survive every resize).
  private lanes: (Worker | null)[] = [];
  private nextJobId = 1;
  private pending = new Map<number, PendingJob>();
  // The parked resize target (a shrink below the busy-lane count retries as lanes free up — see ReconcileLanes).
  private resizeTarget: number | null = null;
  // The GPU candidate's slot (-1 when none was attached): the batch-quick worker occupies the slot from construction.
  private gpuSlot = -1;
  // The GPU status callback (the runner wires it to the live-stats store so the footer chip names the accelerator the moment the handshake lands; the second argument is false when the probe FAILED — the chip then names the fallback reason instead of a card).
  OnGpuStatus: ((label: string, engaged: boolean) => void) | null = null;
  // The probe-restart callback (a GPU-lane crash respawn re-arms the Ready handshake — the runner re-bases the probing row's elapsed counter so "Ns of 12s" measures THIS boot's own budget. Without the re-base, a respawned lane read "23s of 12s": two consecutive boots' budgets displayed as one overrun — the row looked broken while the lane was honestly on its second attempt).
  OnGpuProbeRestart: (() => void) | null = null;
  // The GPU handshake watchdog (the pool-side backstop for a worker that wedges BEFORE arming its own 12-second boot deadline — a synchronous stall at import, a driver call that never yields the event loop. The worker posts nothing at all in that state, so the pool fires at 15s, retires the slot and publishes the fallback reason; the probing row can never outlive the budget it names).
  private gpuHandshakeTimer: ReturnType<typeof setTimeout> | null = null;
  // The GPU lane's CONSECUTIVE quick-job failures (a dispatch that handshakes and then dies on every batch — a broken driver, a device reset): three in a row retires the lane for the rest of the scan and the CPU lanes carry everything. A success resets the run, so one transient batch failure only costs its own jobs.
  private gpuConsecutiveFailures = 0;
  // The GPU-ready flag: quick jobs route to the GPU lane ONLY after its Ready handshake (a dead adapter never receives work; the CPU lanes carry everything until then).
  private gpuReady = false;
  // The count of jobs actually dispatched to the GPU lane this pool's lifetime (a pool lives one scan): the scan runner reads it after the quick stage to publish the HONEST accelerator state — an engaged adapter that served zero jobs because the persistent digest cache answered every quick checksum names that, instead of the row silently reading as "the accelerator vanished after the first scan".
  private gpuJobsServed = 0;

  /** Spin up the worker lanes. The optional gpuCandidate worker (when provided) takes slot 0 and — once its Ready handshake arrives — receives the SHA-256 quick jobs; every other job dispatches to the CPU lanes exactly as before. The candidate is normally the SESSION SINGLETON (AcquireGpuWorker): the adoption immediately sends the GpuProbe control message, so a warm worker replays its CACHED handshake instead of re-probing the adapter — the second and every later scan starts hashing on the GPU with zero probe latency. */
  constructor(size: number, gpuCandidate?: Worker) {
    // The GPU lane is a worker with the same message contract (per-job Start/Progress pings and Done results) plus the one-time GpuReady control message that flips the routing on.
    if (gpuCandidate) {
      this.lanes.push(this.AdoptLane(0, gpuCandidate));
      this.gpuSlot = 0;
      // The re-adoption handshake (a fresh worker's own Boot post answers it; a warm singleton replays its cached result).
      try {
        gpuCandidate.postMessage({ Kind: "GpuProbe" });
      } catch {
        // The worker died between creation and adoption — the ordinary crash drain carries it.
      }
      // The pool-side handshake backstop (cleared the moment GpuReady answers — see the watchdog comment on the field).
      this.ArmGpuHandshakeWatchdog();
    }
    for (let i = this.lanes.length; i < Math.max(1, size); i += 1) {
      this.lanes.push(this.SpawnLane(i));
    }
  }

  /** The pool-side GPU handshake watchdog: armed at adoption (and at every crash respawn), cleared the moment GpuReady answers from either outcome. A silent wedge — the worker never posts — retires the lane at 15 seconds and publishes the honest reason, so the probing row and the scan can never wait on a handshake that will never arrive. */
  private ArmGpuHandshakeWatchdog(): void {
    if (this.gpuHandshakeTimer) {
      clearTimeout(this.gpuHandshakeTimer);
    }
    this.gpuHandshakeTimer = setTimeout(() => {
      this.gpuHandshakeTimer = null;
      if (this.gpuSlot < 0) {
        return;
      }
      this.RetireGpuLane("the GPU lane's Ready handshake never answered within 15 seconds — a wedged driver; the CPU lanes carry the scan");
    }, 15000);
  }

  /** Adopt an externally created worker into one lane slot (the GPU lane path — the crash/timeout drains are wired exactly like a spawned lane). */
  private AdoptLane(lane: number, worker: Worker): Worker {
    worker.onerror = () => this.OnLaneCrash(lane);
    worker.onmessageerror = () => this.OnLaneCrash(lane);
    worker.onmessage = (event: MessageEvent<HashWorkerMessage>) => this.OnWorkerMessage(lane, event.data);
    return worker;
  }

  /** Respawn a crashed GPU lane (a fresh GPU worker re-enters the same slot and re-runs the Ready handshake; when creation is refused — the adapter vanished mid-scan — the slot RETIRES and its jobs requeue onto the CPU lanes through the ordinary crash path). */
  private AdoptGpuLane(lane: number): Worker | null {
    try {
      const worker = CreateGpuWorker();
      return this.AdoptLane(lane, worker);
    } catch {
      // The GPU worker could not be recreated — retire the slot (PickLane skips nulls; the requeue path settles its jobs elsewhere).
      this.gpuSlot = -1;
      return null;
    }
  }

  /** The live lane count (the auto governor and the status chips read it). */
  get LiveSize(): number {
    return this.lanes.filter((lane) => lane !== null).length;
  }

  /** The jobs dispatched to the GPU lane so far (the honest accelerator accounting — zero after a fully cache-served quick stage). */
  get GpuJobsServed(): number {
    return this.gpuJobsServed;
  }

  /** True while a GPU candidate lane is attached (the scan runner's baseline flags the probing state from the first tick — before the Ready handshake answers). */
  get GpuAttached(): boolean {
    return this.gpuSlot >= 0;
  }

  /** The lane a job of one kind dispatches to: the GPU lane serves SHA-256 quick jobs once its Ready handshake arrived; every other kind (and every non-SHA-256 quick algorithm, which the GPU batch does not implement) rides the CPU lanes. A respawned GPU lane re-arms its Ready handshake before routing resumes — a booting replacement must not swallow quick jobs it cannot serve. */
  private LaneForJob(payload: Omit<HashJob, "Id">): number {
    if (this.gpuReady && this.gpuSlot >= 0 && payload.Mode === "Quick" && (payload.Algo ?? "sha256") === "sha256" && this.lanes[this.gpuSlot]) {
      return this.gpuSlot;
    }
    return this.PickLane();
  }

  /** True when the lane slot currently holds a live worker carrying no pending job (a shrink candidate). */
  private LaneIsIdle(lane: number): boolean {
    if (!this.lanes[lane]) {
      return false;
    }
    let idle = true;
    this.pending.forEach((entry) => {
      if (entry.lane === lane) {
        idle = false;
      }
    });
    return idle;
  }

  /** The live CPU lane count (the governor's own figure — the GPU accelerator lane NEVER counts toward it: a target of 1 CPU lane plus an attached accelerator must keep the CPU lane, not reclaim it because "LiveSize already equals the target". The accelerator lane is a routing SPECIALIST for one job kind, never a substitute for the ordinary lanes — counting it toward the CPU target armed the pool to GPU-only, and a later accelerator retirement left ZERO live lanes and deadlocked the scan). */
  get CpuLiveSize(): number {
    return this.lanes.filter((lane, laneIndex) => lane !== null && laneIndex !== this.gpuSlot).length;
  }

  /** Resize the live CPU lane count (the auto governor's lever). Growing fills retired slots (and appends new ones when none are retired); shrinking reclaims only IDLE CPU lanes — a lane chewing a digest is left alone, and the unmet remainder parks in resizeTarget so the reclaim retries as lanes free up. Slot indices are stable, so no pending reference ever moves. */
  Resize(target: number): void {
    this.resizeTarget = Math.max(1, Math.min(MAX_WORKER_LANES, Math.floor(target)));
    this.ReconcileLanes();
  }

  /** Apply the parked resizeTarget against the current busy/idle lane state (called by Resize and again after every job completion, where a busy lane may have just gone idle). The GPU accelerator lane is exempt from both directions: it never counts toward the CPU target and it is never reclaimed by the governor. */
  private ReconcileLanes(): void {
    const target = this.resizeTarget;
    if (target === null) {
      return;
    }
    // The live CPU-lane roster (the accelerator lane excluded).
    const cpuLive = this.CpuLiveSize;
    if (cpuLive < target) {
      // The grow: refill retired slots first (cheap — no array growth), then append.
      // The guarded grow (a refused worker construction once threw out through the governor's interval callback as an uncaught exception — the sibling spawn sites guard the same failure).
      for (let lane = 0; lane < this.lanes.length && this.CpuLiveSize < target; lane += 1) {
        if (this.lanes[lane] === null && lane !== this.gpuSlot) {
          try {
            this.lanes[lane] = this.SpawnLane(lane);
          } catch {
            break;
          }
        }
      }
      while (this.CpuLiveSize < target) {
        try {
          this.lanes.push(this.SpawnLane(this.lanes.length));
        } catch {
          break;
        }
      }
      return;
    }
    if (cpuLive > target) {
      // The shrink: reclaim IDLE CPU lanes only (busy lanes keep their jobs; the deferred target retries as they finish). The GPU lane is never reclaimed — it is the whole accelerator path.
      // The sweep aggregates its log line (a bulk reclaim fired one log entry per lane — 18 lines inside one millisecond read as an error cascade while it was one idle sweep).
      let reclaimedThisSweep = 0;
      for (let lane = this.lanes.length - 1; lane >= 0 && this.CpuLiveSize > target; lane -= 1) {
        if (lane === this.gpuSlot || !this.LaneIsIdle(lane)) {
          continue;
        }
        const worker = this.lanes[lane];
        if (worker) {
          worker.onerror = null;
          worker.onmessageerror = null;
          worker.onmessage = null;
          try {
            worker.terminate();
          } catch {
            // The lane is already dead — the slot retirement below is all that matters.
          }
        }
        this.lanes[lane] = null;
        reclaimedThisSweep += 1;
      }
      if (reclaimedThisSweep === 1) {
        Logger.Info("The auto governor reclaimed an idle hash lane", `${this.CpuLiveSize} CPU lanes live`);
      } else if (reclaimedThisSweep > 1) {
        Logger.Info(`The auto governor reclaimed ${reclaimedThisSweep} idle hash lanes in one sweep`, `${this.CpuLiveSize} CPU lanes live`);
      }
    }
  }

  /** Spawn one lane with its crash/timeout drains wired (the lane index rides the closures — the least-loaded dispatch below means a job's lane can no longer be derived from its id). */
  private SpawnLane(lane: number): Worker {
    const worker = CreateHashWorker();
    // The crash drain: a lane that throws or fails in-flight settles its pending jobs as failures
    // instead of leaving never-resolving promises — a single bad worker otherwise hangs a scan
    // at "2/15" forever with no cancel path short of a page reload.
    worker.onerror = () => this.OnLaneCrash(lane);
    worker.onmessageerror = () => this.OnLaneCrash(lane);
    worker.onmessage = (event: MessageEvent<HashWorkerMessage>) => this.OnWorkerMessage(lane, event.data);
    return worker;
  }

  /** Spawn one fresh CPU lane into the first retired slot (or append one) — the zero-lane self-heal a Run() with no dispatchable lane triggers, so an armed-governor shrink followed by an accelerator retirement can never leave the pool with work and no lanes. Returns the new lane's index, or -1 when even a fresh spawn fails. */
  private SelfHealLane(): number {
    // The first retired slot (a mid-scan crash may have left nulls early in the array).
    const slot = this.lanes.findIndex((lane) => lane === null);
    try {
      const spawned = this.SpawnLane(slot >= 0 ? slot : this.lanes.length);
      if (slot >= 0) {
        this.lanes[slot] = spawned;
        return slot;
      }
      this.lanes.push(spawned);
      return this.lanes.length - 1;
    } catch {
      return -1;
    }
  }

  /** The least-loaded lane: fewest pending jobs, ties broken by the fewest queued bytes (a giant digest parked on one lane must not keep attracting work) and then by a rotating cursor (fair spread of small jobs across otherwise-equal lanes). Retired (null) slots are skipped, and one lane may be EXCLUDED (the GPU-failure fallback refuses to re-dispatch onto the same accelerator that just failed the job). The GPU lane is NEVER a candidate here: LaneForJob routes ONLY Quick+SHA-256 jobs onto it, so a Fast/Full/Verify job landing on the accelerator lane was rejected by the GPU worker outright ("the GPU lane only serves SHA-256 quick jobs"), burned its one-shot CPU retry, counted toward the accelerator's consecutive-failure budget and — three mis-routed jobs deep — retired the accelerator for the whole scan under the false reason "the GPU accelerator failed 3 quick jobs in a row". */
  private PickLane(excludeLane: number | null = null): number {
    // The best lane so far.
    let best = -1;
    // The best lane's load (job count, then queued bytes, then cursor distance).
    let bestJobs = Number.POSITIVE_INFINITY;
    let bestBytes = Number.POSITIVE_INFINITY;
    let bestCursor = Number.POSITIVE_INFINITY;
    // The live rotation length (the cursor wraps over candidate CPU lanes only — the GPU lane is never a PickLane candidate, so counting it stretched the rotation and the cursor could park on a slot no pick ever reads).
    const liveCount = Math.max(1, this.CpuLiveSize);
    // The rotating cursor (fairness among idle lanes).
    this.cursor = (this.cursor + 1) % Math.max(1, liveCount);
    // The live-position counter (the cursor distance is measured over live lanes, not raw slots).
    let livePosition = -1;
    for (let lane = 0; lane < this.lanes.length; lane += 1) {
      if (!this.lanes[lane]) {
        continue;
      }
      // The accelerator exclusion (the GPU lane serves Quick+SHA-256 jobs ONLY — LaneForJob's own routing; every other job must stay on a CPU lane or the GPU worker rejects it and the accelerator's failure budget burns on a mis-route).
      if (lane === this.gpuSlot) {
        continue;
      }
      // The exclusion gate (the GPU-failure fallback never re-dispatches onto the lane that just failed the job).
      if (excludeLane !== null && lane === excludeLane) {
        continue;
      }
      livePosition += 1;
      // The lane's pending job count + queued byte total.
      let jobs = 0;
      let bytes = 0;
      this.pending.forEach((entry) => {
        if (entry.lane === lane) {
          jobs += 1;
          bytes += entry.payload.File?.size ?? Math.max(entry.payload.FileA?.size ?? 0, entry.payload.FileB?.size ?? 0);
        }
      });
      // The cursor distance (the lanes after the cursor come first among equals).
      const cursor = (livePosition - this.cursor + liveCount) % liveCount;
      if (jobs < bestJobs || (jobs === bestJobs && (bytes < bestBytes || (bytes === bestBytes && cursor < bestCursor)))) {
        best = lane;
        bestJobs = jobs;
        bestBytes = bytes;
        bestCursor = cursor;
      }
    }
    return best;
  }

  /** The fairness cursor for the least-loaded pick. */
  private cursor = 0;

  /** Arm (or re-arm) one job's watchdog. */
  private ArmTimer(id: number, ms: number): void {
    // The pending entry.
    const entry = this.pending.get(id);
    if (!entry) {
      return;
    }
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    entry.timer = setTimeout(() => this.OnJobTimeout(id), ms);
  }

  /** Re-arm every QUEUED (not started) job's silence floor on one lane — the lane just proved itself alive with any message, so the jobs waiting behind its current digest can never out-wait it. */
  private RearmLaneQueue(lane: number): void {
    this.pending.forEach((entry, id) => {
      if (entry.lane === lane && !entry.started) {
        this.ArmTimer(id, LANE_SILENCE_MS);
      }
    });
  }

  /** The worker message router: the GPU Ready handshake flips the accelerator routing; Start/Progress pings re-arm the watchdog; everything else is a Done result. A completion also re-runs the parked shrink (a lane that just went idle may now be reclaimable). */
  private OnWorkerMessage(lane: number, message: HashWorkerMessage): void {
    // The GPU handshake branch (the one-time control message the GPU worker posts after its adapter probe).
    if ((message as GpuReadyMessage).Kind === "GpuReady") {
      const ready = message as GpuReadyMessage;
      if (lane !== this.gpuSlot) {
        return;
      }
      // The handshake answered — the pool-side backstop stands down (whichever way the boot settled).
      if (this.gpuHandshakeTimer) {
        clearTimeout(this.gpuHandshakeTimer);
        this.gpuHandshakeTimer = null;
      }
      if (ready.Ok) {
        this.gpuReady = true;
        this.OnGpuStatus?.(ready.Label, true);
        Logger.Info("GPU acceleration engaged", ready.Label ? `${ready.Label} — SHA-256 quick checksums hash in GPU batches` : "SHA-256 quick checksums hash in GPU batches");
      } else {
        // The adapter refused — the lane retires and the CPU lanes carry everything (the fallback names its reason in the scan card and the log). The worker is released through the GPU release path: its device is destroyed FIRST and a refused SINGLETON retires the accelerator for the WHOLE session (no later scan re-probes a machine that already said no).
        const worker = this.lanes[this.gpuSlot];
        if (worker) {
          worker.onerror = null;
          worker.onmessageerror = null;
          worker.onmessage = null;
          ReleaseGpuWorker(worker, "refused");
        }
        this.lanes[this.gpuSlot] = null;
        this.gpuSlot = -1;
        // The honest fallback line (the scanner's "GPU acceleration unavailable" message names WHY the adapter refused — navigator.gpu missing, the requestAdapter null, a device error — instead of the generic "adapter was not usable" the user could not act on; the scan card's Accelerator row renders the same reason).
        const reason = ready.Label || (typeof navigator !== "undefined" && !("gpu" in navigator) ? "navigator.gpu is not exposed by this browser or shell — no WebGPU support" : "the WebGPU adapter probe returned no usable adapter/device");
        Logger.Info("GPU acceleration unavailable", `${reason} — the CPU worker lanes carry the scan`);
        this.OnGpuStatus?.(reason, false);
      }
      return;
    }
    // The liveness ping branch.
    if (IsHashPing(message)) {
      const entry = this.pending.get(message.Id);
      if (entry && entry.lane === lane) {
        if (message.Kind === "Start") {
          entry.started = true;
        }
        this.ArmTimer(message.Id, LANE_IDLE_MS);
      }
      // Every ping from the lane also re-arms its QUEUED jobs' silence floors (the lane is alive).
      this.RearmLaneQueue(lane);
      return;
    }
    // The Done result branch (the GpuReady branch above already consumed the handshake message, so only results and pings remain).
    const done = message as HashResult;
    const entry = this.pending.get(done.Id);
    if (entry) {
      // The GPU-lane failure fallback: a quick job that settled as a FAILURE on the accelerator lane re-dispatches onto a CPU lane (one retry per job) — a broken driver used to kill EVERY quick checksum it touched, the digest landed as null, the quick buckets keyed those files under their unique per-path fallback, and the scan finished "successfully" with ZERO duplicate groups (the "no duplicates found on a copied folder" report). The CPU lanes carry the retried digest; three consecutive GPU failures retire the lane outright (the failed job moves off the accelerator slot FIRST so the retire path's displaced-job requeue never double-dispatches it).
      if (entry.lane === this.gpuSlot && !done.Ok) {
        this.gpuConsecutiveFailures += 1;
        this.RedispatchFailedGpuJob(done.Id, entry);
        if (this.gpuConsecutiveFailures >= 3) {
          this.RetireGpuLane("the GPU accelerator failed 3 quick jobs in a row — the CPU lanes carry the rest of the scan");
        }
        return;
      }
      // A GPU-lane success resets the consecutive-failure run (a transient batch failure only costs its own jobs).
      if (entry.lane === this.gpuSlot && done.Ok) {
        this.gpuConsecutiveFailures = 0;
      }
      this.pending.delete(done.Id);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.resolve({ Ok: done.Ok, Result: done.Result });
    }
    // A finished job also proves the lane alive — re-arm its queued jobs' floors.
    this.RearmLaneQueue(lane);
    // The parked shrink retries (the lane may have just gone idle).
    this.ReconcileLanes();
  }

  /** The watchdog fire: a job stopped reporting progress. A STARTED job whose lane went idle 2 minutes is genuinely wedged (it is settled, the lane is terminated and respawned, and its OTHER queued jobs are requeued on fresh lanes); a QUEUED job whose lane went wholly silent 8 minutes means the worker died without an error event (the lane is respawned and EVERY displaced job — this one included — is requeued). */
  private OnJobTimeout(id: number): void {
    // The pending entry (a racing settle already cleaned it up).
    const entry = this.pending.get(id);
    if (!entry) {
      return;
    }
    // The lane bookkeeping BEFORE any settle: the whole lane's jobs are about to move.
    const lane = entry.lane;
    const started = entry.started;
    if (started) {
      // A wedged in-flight job settles as a failure (its partial digest died with the lane — this is the ONE abandonment the liveness design still allows, and it takes a full 2 minutes of ZERO progress to reach it).
      this.pending.delete(id);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.resolve({ Ok: false, Result: null });
      Logger.Warn("A hash job stalled with no progress and was abandoned", `job ${id} (lane ${lane}, ${Math.round(LANE_IDLE_MS / 1000)}s idle)`);
    } else {
      Logger.Warn("A hash lane went silent before starting its job — the lane will be respawned", `job ${id} (lane ${lane}, ${Math.round(LANE_SILENCE_MS / 60000)}min silent)`);
    }
    // The lane replacement (the same recovery a crash gets — never leave a wedged or dead worker in the rotation).
    this.RespawnLane(lane);
  }

  /** Terminate one lane, respawn a fresh worker into its slot, and requeue every job it was holding (once per job; a job over the requeue cap settles as a failure). The GPU lane respawns as a GPU lane (the same worker kind keeps the accelerator alive; the broken worker is released with its device destroyed first, and the singleton slot is freed WITHOUT poisoning the session — a fresh probe may still succeed); a CPU lane respawns as a CPU lane. */
  private RespawnLane(lane: number): void {
    // The old worker (a wedged lane's handlers detach first — the terminate-fired error event must not double-handle).
    const worker = this.lanes[lane];
    if (worker) {
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.onmessage = null;
      // The GPU lane's broken worker goes through the GPU release path (the device destroy precedes the terminate — a leaked adapter is what wedges the machine's NEXT requestAdapter).
      if (lane === this.gpuSlot) {
        ReleaseGpuWorker(worker, "discard");
      } else {
        try {
          worker.terminate();
        } catch {
          // The lane is already dead — the replacement below is all that matters.
        }
      }
      // The guarded respawn: a spawn failure (a script fetch refusal, a worker-count limit) must retire the slot and still run the displaced-jobs requeue below — an UNGUARDED throw here skipped the requeue, so every pending job on the lane never settled and the stage hung forever (SelfHealLane carries the same guard).
      try {
        this.lanes[lane] = lane === this.gpuSlot ? this.AdoptGpuLane(lane) : this.SpawnLane(lane);
      } catch (spawnError) {
        this.lanes[lane] = null;
        Logger.Warn("The hash lane could not be respawned; its jobs were requeued onto the other lanes", `lane ${lane}: ${String((spawnError as Error)?.message ?? spawnError)}`);
      }
      // A respawned GPU lane re-arms its Ready handshake before it can serve jobs: the replacement's adapter probe is async, and a booting worker's Flush fails every staged job wholesale. The CPU lanes carry the quick jobs until the fresh GpuReady handshake lands (the router above reads gpuReady, which the handshake re-sets). The fresh boot also re-arms the pool-side handshake watchdog and re-bases the probing row's counter — the replacement gets its OWN budget, honestly displayed.
      if (lane === this.gpuSlot) {
        this.gpuReady = false;
        this.ArmGpuHandshakeWatchdog();
        this.OnGpuProbeRestart?.();
      }
      Logger.Warn("The hash lane was terminated and respawned; its jobs were requeued", `lane ${lane}`);
    }
    // The displaced jobs: collected first (the requeue's own dispatch must not mutate the map mid-iteration).
    const displaced: number[] = [];
    this.pending.forEach((held, heldId) => {
      if (held.lane === lane) {
        displaced.push(heldId);
      }
    });
    // The requeue (or the over-cap settle).
    displaced.forEach((heldId) => this.RequeueJob(heldId));
  }

  /** Requeue one displaced job onto a fresh lane (once — a second displacement settles it as a failure so a poison job can never loop through the pool). */
  private RequeueJob(id: number): void {
    // The pending entry.
    const entry = this.pending.get(id);
    if (!entry) {
      return;
    }
    // The requeue cap.
    entry.requeues += 1;
    if (entry.requeues > JOB_MAX_REQUEUES) {
      this.pending.delete(id);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.resolve({ Ok: false, Result: null });
      Logger.Warn("A hash job could not be requeued and was abandoned", `job ${id} (displaced ${entry.requeues} times)`);
      return;
    }
    // The fresh dispatch (the least-loaded pick naturally prefers the just-respawned empty lane).
    const lane = this.PickLane();
    if (lane < 0 || !this.lanes[lane]) {
      this.pending.delete(id);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.resolve({ Ok: false, Result: null });
      return;
    }
    entry.lane = lane;
    entry.started = false;
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    entry.timer = setTimeout(() => this.OnJobTimeout(id), LANE_SILENCE_MS);
    try {
      this.lanes[lane].postMessage({ Id: id, ...entry.payload });
    } catch {
      // The structured-clone failure (a detached File) settles the job as failed.
      this.pending.delete(id);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.resolve({ Ok: false, Result: null });
    }
  }

  /** Fail-and-requeue every job one crashed lane was holding (the crash path — the wedge path shares it through RespawnLane). */
  private OnLaneCrash(lane: number): void {
    // The crash recovery (identical to the wedge: respawn + requeue).
    this.RespawnLane(lane);
  }

  /** Re-dispatch one FAILED GPU-lane quick job onto a CPU lane (one retry per job — the digest the accelerator could not produce must still exist or the file can never group). A second failure settles honestly as a failed digest (the stage's failure report names the path). */
  private RedispatchFailedGpuJob(id: number, entry: PendingJob): void {
    // The retry budget (one CPU fallback per job — a poison job settles as a failure instead of looping between lanes).
    if (entry.gpuFallbacks >= 1 || entry.requeues > JOB_MAX_REQUEUES) {
      this.pending.delete(id);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.resolve({ Ok: false, Result: entry.payload ? "the GPU lane failed the job and the CPU retry budget was spent" : null });
      return;
    }
    // The CPU lane pick (the failed accelerator lane is excluded — never re-dispatch onto the lane that just failed).
    const lane = this.PickLane(entry.lane);
    if (lane < 0 || !this.lanes[lane]) {
      this.pending.delete(id);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.resolve({ Ok: false, Result: null });
      return;
    }
    // The re-dispatch bookkeeping (the same job id, a fresh lane, the silence floor re-armed).
    entry.gpuFallbacks += 1;
    entry.lane = lane;
    entry.started = false;
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    entry.timer = setTimeout(() => this.OnJobTimeout(id), LANE_SILENCE_MS);
    try {
      this.lanes[lane].postMessage({ Id: id, ...entry.payload });
    } catch {
      // The structured-clone failure (a detached File) settles the job as failed.
      this.pending.delete(id);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.resolve({ Ok: false, Result: null });
    }
  }

  /** Retire the GPU lane mid-scan (a consecutive run of failed quick dispatches — the accelerator handshook but its batches die): the lane releases through the discard path (the device is destroyed first; a later scan may probe fresh), the routing flips off, and the honest fallback reason publishes so the scan card and the log name WHY the CPU lanes carry the scan. */
  private RetireGpuLane(reason: string): void {
    // The idempotence guard (a second failure on an already-retired slot does nothing).
    if (this.gpuSlot < 0) {
      return;
    }
    // The backstop stands down — the lane it was watching is retiring now.
    if (this.gpuHandshakeTimer) {
      clearTimeout(this.gpuHandshakeTimer);
      this.gpuHandshakeTimer = null;
    }
    const worker = this.lanes[this.gpuSlot];
    const slot = this.gpuSlot;
    if (worker) {
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.onmessage = null;
      ReleaseGpuWorker(worker, "discard");
    }
    this.lanes[slot] = null;
    this.gpuSlot = -1;
    this.gpuReady = false;
    this.gpuConsecutiveFailures = 0;
    // The displaced jobs: anything still queued or staged on the retired lane re-dispatches onto the CPU lanes NOW (the worker's delayed terminate strands its staged batch — waiting out the 8-minute silence floor for jobs whose lane is provably gone would be the slow path).
    const displaced: number[] = [];
    this.pending.forEach((held, heldId) => {
      if (held.lane === slot) {
        displaced.push(heldId);
      }
    });
    displaced.forEach((heldId) => this.RequeueJob(heldId));
    Logger.Warn("The GPU accelerator was retired mid-scan", `${reason} — the CPU worker lanes carry the rest of the scan`);
    this.OnGpuStatus?.(reason, false);
  }

  /** Run one job (the least-loaded lane — or the GPU lane for SHA-256 quick jobs when one is attached). */
  Run(payload: Omit<HashJob, "Id">): Promise<HashOutcome> {
    // The job id.
    const id = this.nextJobId++;
    // The promise wiring (resolve-as-failure on a dead lane — never a hang, never a reject).
    return new Promise((resolve) => {
      // The lane pick (the GPU lane for its job kind, else least-loaded — the old id % size round-robin piled every job onto one lane regardless of what it was still chewing, so one giant digest attracted the whole stage's queue behind it).
      const lane = this.LaneForJob(payload);
      // The GPU accounting (a job routed to the accelerator lane counts toward the honest served figure the scan runner reports).
      if (lane >= 0 && lane === this.gpuSlot) {
        this.gpuJobsServed += 1;
      }
      // The worker lanes die on shutdown — a Run after Shutdown resolves as failure.
      if (lane < 0 || !this.lanes[lane]) {
        // The shutdown guard (an emptied lanes array means the pool is dead — resolve as failure).
        if (this.lanes.length === 0) {
          resolve({ Ok: false, Result: null });
          return;
        }
        // The zero-lane self-heal: a live pool with NO dispatchable lane (an armed-governor shrink that met its target inside the accelerator lane, then the accelerator retired) spawns one fresh lane instead of resolving every job as a failure — the pool must never deadlock with work waiting.
        const healed = this.SelfHealLane();
        if (healed < 0) {
          resolve({ Ok: false, Result: null });
          return;
        }
        const entry: PendingJob = { resolve, timer: null, lane: healed, started: false, requeues: 0, gpuFallbacks: 0, payload };
        this.pending.set(id, entry);
        entry.timer = setTimeout(() => this.OnJobTimeout(id), LANE_SILENCE_MS);
        try {
          const healedLane = this.lanes[healed];
          if (!healedLane) {
            throw new Error("the self-healed lane vanished before its dispatch");
          }
          healedLane.postMessage({ Id: id, ...payload });
        } catch {
          if (entry.timer) {
            clearTimeout(entry.timer);
          }
          this.pending.delete(id);
          resolve({ Ok: false, Result: null });
        }
        return;
      }
      // The pending entry (NO dispatch-time wall clock: a queued job's watchdog is the whole-lane silence floor, re-armed by every message the lane posts — a job can wait behind a multi-GB digest for as long as that digest keeps making progress).
      const entry: PendingJob = { resolve, timer: null, lane, started: false, requeues: 0, gpuFallbacks: 0, payload };
      this.pending.set(id, entry);
      entry.timer = setTimeout(() => this.OnJobTimeout(id), LANE_SILENCE_MS);
      try {
        this.lanes[lane].postMessage({ Id: id, ...payload });
      } catch {
        // The structured-clone failure (a detached File) settles the job as failed.
        if (entry.timer) {
          clearTimeout(entry.timer);
        }
        this.pending.delete(id);
        resolve({ Ok: false, Result: null });
      }
    });
  }

  /** Terminate every lane. The GPU lane goes through the GPU release path: the healthy SINGLETON is PARKED (its handlers detach, the worker stays warm) so the next scan's pool re-adopts it and replays the cached handshake with zero probe latency — the CPU lanes and any non-singleton GPU worker terminate outright, their devices destroyed first. */
  Shutdown(): void {
    // The pool is going away — the handshake backstop stands down with it.
    if (this.gpuHandshakeTimer) {
      clearTimeout(this.gpuHandshakeTimer);
      this.gpuHandshakeTimer = null;
    }
    // The worker teardown (retired slots are already null — only live lanes tear down).
    this.lanes.forEach((lane, laneIndex) => {
      if (!lane) {
        return;
      }
      // The handler detach (a terminate-fired error event must not resolve cleared jobs).
      lane.onerror = null;
      lane.onmessageerror = null;
      lane.onmessage = null;
      // The GPU lane release (keep parks the singleton; a fresh respawned worker terminates with its device destroyed).
      if (laneIndex === this.gpuSlot) {
        ReleaseGpuWorker(lane, "keep");
        return;
      }
      lane.terminate();
    });
    this.lanes = [];
    // The parked resize dies with the pool.
    this.resizeTarget = null;
    // The pending failures (resolve-as-failure, not reject — the stage callers treat a failed
    // job as a null digest; a rejection would only add an unhandled rejection to the drain).
    this.pending.forEach(({ resolve, timer }) => {
      if (timer) {
        clearTimeout(timer);
      }
      resolve({ Ok: false, Result: null });
    });
    this.pending.clear();
  }
}

/** The shared per-scan context: one pool + one cache across every stage (three spin-ups collapsed into one). The AUTO GOVERNOR lives here: when the worker setting reads "auto", the pool starts modest (min(4, resolved)) and the governor samples the stage throughput every 1.5s — throughput rising or lanes saturated grows the pool (up to min(32, 2×cores)); throughput regressing two windows in a row shrinks it (never below 1, and never below the lanes still chewing jobs — Resize reclaims only idle lanes). Every other setting pins the lane count for the whole scan. */
export class StageContext {
  /** The shared worker pool. */
  readonly Pool: HashPool;
  /** The shared File resolution + digest memo cache. */
  readonly Cache: FileCache;
  /** The lane count (the stages clamp their RunBounded width to it — 32 dispatched lanes over a 2-worker pool used to pile every job onto one message queue with no backpressure). */
  readonly Size: number;
  /** True when the auto governor is ramping the live lane count (the footer chip reads the live figure through LiveSize — the stages and the overlap scheduler read the LIVE figure each wave so the governor's ramp actually steers the dispatch width). */
  AutoGovernor: boolean;
  /** The governor's sampling interval handle (null when pinned). */
  private governorTimer: ReturnType<typeof setInterval> | null = null;
  /** The governor's last throughput sample (items per second, -1 until the first sample lands). */
  private lastThroughput = -1;
  /** The governor's consecutive-regression counter (two in a row is the shrink trigger). */
  private regressions = 0;
  /** The throughput probe the governor samples (the scan runner re-points it per stage; null between stages — the governor idles). */
  ThroughputProbe: (() => number) | null = null;
  /** The lane-change publisher (the scan runner wires it to the live-stats store so the status chips track the governor's live allocation). */
  OnLanesChanged: ((lanes: number) => void) | null = null;

  constructor(workerCount: number, options?: { GpuWorker?: Worker | null }) {
    this.Pool = new HashPool(Math.max(1, workerCount), options?.GpuWorker ?? undefined);
    this.Cache = new FileCache();
    this.Size = Math.max(1, workerCount);
    this.AutoGovernor = false;
  }

  /** Arm the auto governor (the scan runner calls this when the setting reads "auto"): the pool sizes to the modest start and the sampler ramps it inside the 1-32 band while the scan works. Arming flips the AutoGovernor flag — the stages' dispatch widths and the overlap scheduler's waves then read the LIVE lane count every wave, so the governor's ramp actually widens the dispatch (a grow that never widened the dispatch was a dead ramp). */
  ArmAutoGovernor(): void {
    const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    // The modest start (a small tree never spins up the full ladder) and the ceiling (twice the cores — hashing lanes are IO- and CPU-bound mixtures that oversubscribe well — clamped to the 32-lane top).
    const startLanes = Math.max(1, Math.min(4, Math.floor(cores / 2) - 1 || 1));
    this.AutoGovernor = true;
    this.Pool.Resize(startLanes);
    this.OnLanesChanged?.(this.Pool.LiveSize);
    this.governorTimer = setInterval(() => this.SampleGovernor(), 1500);
  }

  /** One governor sample: read the live throughput probe, grow on rising throughput or saturation, shrink after two regressing windows. Between stages (no probe) the sample idles. */
  private SampleGovernor(): void {
    const probe = this.ThroughputProbe;
    if (!probe) {
      return;
    }
    const throughput = probe();
    if (throughput <= 0) {
      return;
    }
    // The governor sizes CPU LANES (the accelerator lane is a routing specialist, not a worker the ramp manages).
    const live = this.Pool.CpuLiveSize;
    const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    const ceiling = Math.min(MAX_WORKER_LANES, Math.max(2, cores * 2));
    if (this.lastThroughput < 0) {
      // The first sample only baselines.
      this.lastThroughput = throughput;
      return;
    }
    if (throughput > this.lastThroughput * 1.02) {
      // Rising or flat throughput with lanes to fill — grow one step (the lane count is cheap to hold while the work keeps pace).
      this.regressions = 0;
      if (live < ceiling) {
        this.Pool.Resize(Math.min(ceiling, live + Math.max(1, Math.floor(ceiling / 8))));
        this.OnLanesChanged?.(this.Pool.LiveSize);
        Logger.Debug("The auto governor grew the pool", `${live} → ${this.Pool.LiveSize} lanes (${Math.round(throughput)} items/s)`);
      }
    } else if (throughput < this.lastThroughput * 0.98) {
      // A regressing window — two in a row shrinks one lane (a single dip may be a big-file blip).
      this.regressions += 1;
      if (this.regressions >= 2 && live > 1) {
        this.Pool.Resize(live - 1);
        this.regressions = 0;
        this.OnLanesChanged?.(this.Pool.LiveSize);
        Logger.Debug("The auto governor shrank the pool", `${live} → ${this.Pool.LiveSize} lanes (${Math.round(throughput)} items/s)`);
      }
    } else {
      // Flat — the current size holds.
      this.regressions = 0;
    }
    this.lastThroughput = throughput;
  }

  /** The live lane count (the pinned setting reports Size; the auto governor's current figure rides here for the status chips). */
  get LiveLanes(): number {
    return this.Pool.LiveSize;
  }

  /** The teardown (the scan's finally clause — the governor timer dies with the pool). */
  Shutdown(): void {
    if (this.governorTimer) {
      clearInterval(this.governorTimer);
      this.governorTimer = null;
    }
    this.AutoGovernor = false;
    this.ThroughputProbe = null;
    this.Pool.Shutdown();
  }
}

/** The five-stage pipeline over the files array. */
export const HashPipeline = {
  /** Stage 1: bucket by size — the content-agnostic prefilter: identical size classes surface instantly, before any byte is hashed. */
  StageSize(files: FileRecord[]): Map<number, number[]> {
    // The size bucket map.
    const buckets = new Map<number, number[]>();
    files.forEach((file, idx) => {
      const list = buckets.get(file.Size);
      if (list) {
        list.push(idx);
      } else {
        buckets.set(file.Size, [idx]);
      }
    });
    return buckets;
  },

  /** Stage 2: quick-hash every candidate (largest first — progress on the heavy items sooner), with the cross-root digest memo and the optional pause hook. Returns the settle (Ok false only on a catastrophic abort) and the FAILED digest count — the runner's completion contract reads it so a scan whose digests died never reports a calm "no duplicates found". */
  async StageQuick(files: FileRecord[], candidates: number[], roots: ScanRoot[], ctx: StageContext, progress: (done: number, total: number, bytesDone?: number) => void, shouldAbort: () => boolean, algo: QuickAlgo = "sha256", isPaused: () => boolean = () => false, onWait: () => Promise<void> = () => Promise.resolve(), onItemDone?: (completedCount: number) => void): Promise<{ Ok: boolean; Failed: number }> {
    try {
      // The largest-first ordering (the heavy hashes surface progress sooner; the memo dedupes same-content candidates).
      const ordered = [...candidates].sort((a, b) => files[b].Size - files[a].Size || a - b);
      const failedPaths: string[] = [];
      // The cumulative bytes READ by the quick stage (the statistics card's honest read counter — a memo hit reads nothing).
      let bytesDone = 0;
      // The bounded concurrency runner.
      let done = 0;
      const run = async (idx: number) => {
        // The record.
        const record = files[idx];
        // The memo hit: this exact record, then the same relative path under another granted root name (a re-grant of one tree).
        const memoHit = ctx.Cache.RecallMemo(record, "Quick") ?? ctx.Cache.RecallCrossRootMemo(record, roots, "Quick");
        if (memoHit) {
          record.QuickHash = memoHit;
        } else {
          // The real file resolution.
          const file = await ctx.Cache.Get(record, roots);
          if (file) {
            const outcome = await ctx.Pool.Run({ Mode: "Quick", File: file, Algo: algo });
            record.QuickHash = outcome.Ok ? String(outcome.Result) : null;
            ctx.Cache.StoreMemo(record, "Quick", record.QuickHash);
            // The sampled-window byte count (the head + the tail + the middle band the worker actually reads).
            bytesDone += QuickSampleBytes(record.Size);
            if (!outcome.Ok) {
              failedPaths.push(record.Path);
            }
          } else {
            // The vanished/unreadable file (moved or deleted between stages) lands in the failure report too — the "resolution failures log into the operations record" contract finally holds for every path.
            failedPaths.push(record.Path);
          }
        }
        done += 1;
        progress(done, candidates.length, bytesDone);
      };
      // The lane pool (pause-aware between lanes; clamped to the worker count — no queue pile-up on small pools).
      // The dynamic width (the auto governor ramps the live lane count mid-stage — the runner reads the CURRENT figure each launch; the floor of 1 keeps a degenerate live figure from zeroing the width and deadlocking the stage).
      await RunBounded(ordered, () => Math.max(1, Math.min(MAX_WORKER_LANES, ctx.AutoGovernor ? ctx.LiveLanes : ctx.Size)), run, shouldAbort, isPaused, onWait, onItemDone);
      // The failure report (NEVER after an abort — the cancel's hard pool kill settles the in-flight lanes as failures by design; reporting them as scan issues floods the operations log with paths the user cancelled on purpose).
      if (!shouldAbort()) {
        HashPipeline.ReportHashFailures("quick", failedPaths);
      }
      return { Ok: true, Failed: failedPaths.length };
    } catch (error) {
      HashPipeline.ReportHashFailures("quick", [`the stage aborted: ${String((error as Error)?.message ?? error)}`]);
      return { Ok: false, Failed: 0 };
    }
  },

  /** Stage 3: the fast intermediate — the full-file xxHash64 over every quick-colliding candidate; only xxHash64-identical sets reach the confirming SHA-256 (huge trees skip most of the expensive pass). Returns the settle + the failed digest count (the same contract StageQuick carries). */
  async StageFast(files: FileRecord[], candidates: number[], roots: ScanRoot[], ctx: StageContext, progress: (done: number, total: number, bytesDone?: number) => void, shouldAbort: () => boolean, isPaused: () => boolean = () => false, onWait: () => Promise<void> = () => Promise.resolve(), onItemDone?: (completedCount: number) => void): Promise<{ Ok: boolean; Failed: number }> {
    try {
      let done = 0;
      const failedPaths: string[] = [];
      // The cumulative bytes READ by the fast stage (a full-file pass; a memo hit reads nothing).
      let bytesDone = 0;
      const run = async (idx: number) => {
        // The record.
        const record = files[idx];
        // The memo hit: this exact record, then the cross-root twin.
        const memoHit = ctx.Cache.RecallMemo(record, "Fast") ?? ctx.Cache.RecallCrossRootMemo(record, roots, "Fast");
        if (memoHit) {
          record.FastHash = memoHit;
        } else {
          // The real file resolution.
          const file = await ctx.Cache.Get(record, roots);
          if (file) {
            const outcome = await ctx.Pool.Run({ Mode: "Fast", File: file });
            record.FastHash = outcome.Ok ? String(outcome.Result) : null;
            ctx.Cache.StoreMemo(record, "Fast", record.FastHash);
            // The fast pass reads the whole file.
            bytesDone += record.Size;
            if (!outcome.Ok) {
              failedPaths.push(record.Path);
            }
          } else {
            // The vanished/unreadable file (moved or deleted between stages) lands in the failure report too — the "resolution failures log into the operations record" contract finally holds for every path.
            failedPaths.push(record.Path);
          }
        }
        done += 1;
        progress(done, candidates.length, bytesDone);
      };
      // The lane pool (clamped to the worker count; the same width floor of 1 the quick stage carries).
      await RunBounded(candidates, () => Math.max(1, Math.min(MAX_WORKER_LANES, ctx.AutoGovernor ? ctx.LiveLanes : ctx.Size)), run, shouldAbort, isPaused, onWait, onItemDone);
      // The failure report (never after an abort — the same cancel contract the quick stage carries).
      if (!shouldAbort()) {
        HashPipeline.ReportHashFailures("fast", failedPaths);
      }
      return { Ok: true, Failed: failedPaths.length };
    } catch (error) {
      HashPipeline.ReportHashFailures("fast", [`the stage aborted: ${String((error as Error)?.message ?? error)}`]);
      return { Ok: false, Failed: 0 };
    }
  },

  /** Stage 4: full-hash the quick-colliding candidates. The unique-size-class skip: a candidate whose size class holds exactly one quick-hash bucket with a differing digest never full-hashes — it cannot have a duplicate. Returns the settle + the failed digest count (the same contract the earlier stages carry). */
  async StageFull(files: FileRecord[], candidates: number[], roots: ScanRoot[], ctx: StageContext, nativeLimit: number, progress: (done: number, total: number, bytesDone?: number) => void, shouldAbort: () => boolean, fullChunk = 8 * 1024 * 1024, isPaused: () => boolean = () => false, onWait: () => Promise<void> = () => Promise.resolve(), onItemDone?: (completedCount: number) => void): Promise<{ Ok: boolean; Failed: number }> {
    try {
      let done = 0;
      const failedPaths: string[] = [];
      // The cumulative bytes READ by the full stage (the whole file; a memo hit reads nothing).
      let bytesDone = 0;
      const run = async (idx: number) => {
        // The record.
        const record = files[idx];
        // The memo hit: this exact record, then the cross-root twin.
        const memoHit = ctx.Cache.RecallMemo(record, "Full") ?? ctx.Cache.RecallCrossRootMemo(record, roots, "Full");
        if (memoHit) {
          record.FullHash = memoHit;
        } else {
          // The real file resolution.
          const file = await ctx.Cache.Get(record, roots);
          if (file) {
            const outcome = await ctx.Pool.Run({ Mode: "Full", File: file, NativeLimit: nativeLimit, FullChunk: fullChunk });
            record.FullHash = outcome.Ok ? String(outcome.Result) : null;
            ctx.Cache.StoreMemo(record, "Full", record.FullHash);
            // The full pass reads the whole file.
            bytesDone += record.Size;
            if (!outcome.Ok) {
              failedPaths.push(record.Path);
            }
          } else {
            // The vanished/unreadable file (moved or deleted between stages) lands in the failure report too — the "resolution failures log into the operations record" contract finally holds for every path.
            failedPaths.push(record.Path);
          }
        }
        done += 1;
        progress(done, candidates.length, bytesDone);
      };
      // The lane pool (clamped to the worker count — full reads are heavier; pause-aware between lanes; the same width floor of 1).
      await RunBounded(candidates, () => Math.max(1, Math.min(MAX_WORKER_LANES, ctx.AutoGovernor ? ctx.LiveLanes : ctx.Size)), run, shouldAbort, isPaused, onWait, onItemDone);
      // The failure report (never after an abort — the cancel's hard pool kill settles the in-flight digests as failures by design; a multi-GB lane the user cancelled mid-hash is not a scan issue).
      if (!shouldAbort()) {
        HashPipeline.ReportHashFailures("full", failedPaths);
      }
      return { Ok: true, Failed: failedPaths.length };
    } catch (error) {
      HashPipeline.ReportHashFailures("full", [`the stage aborted: ${String((error as Error)?.message ?? error)}`]);
      return { Ok: false, Failed: 0 };
    }
  },

  /** The per-file hash-failure report: the vanished/unreadable files log into the operations record (Kind "ScanIssue") so the audit names them. */
  ReportHashFailures(stage: string, paths: string[]): void {
    if (!paths.length) {
      return;
    }
    Logger.Warn(`The ${stage} hash stage failed on ${paths.length} file${paths.length === 1 ? "" : "s"}`, paths.slice(0, 5).join(" | ") + (paths.length > 5 ? " …" : ""));
    // The audit write is fire-and-forget (a full IndexedDB must never fail the scan stage) — but its OWN rejection is caught too: a bare `void` inside the then() escaped the outer .catch, and a quota error surfaced as an unhandled rejection on the console.
    import("./storage").then(({ RecordOperation }) => {
      RecordOperation({ OpId: `SCAN-${stage.toUpperCase()}-${Date.now()}`, Kind: "ScanIssue", CreatedAt: Date.now(), TotalFiles: paths.length, TotalBytes: 0, Succeeded: 0, Failed: paths.length, Destination: `the ${stage} stage (${paths[0]}${paths.length > 1 ? " …" : ""})` }).catch(() => undefined);
    }).catch(() => undefined);
  },

  /** Stage 5: group the full-hash collisions. */
  StageGroup(files: FileRecord[], hashBuckets: Map<string, number[]>): DuplicateGroup[] {
    // The group construction.
    const groups: DuplicateGroup[] = [];
    let groupIdx = 0;
    hashBuckets.forEach((members, hash) => {
      // Groups need at least two members.
      if (members.length < 2) {
        return;
      }
      // The group record (the size guard defaults when the first member is dangling).
      const size = files[members[0]]?.Size ?? members.map((idx) => files[idx]?.Size ?? 0).reduce((acc, s) => Math.max(acc, s), 0);
      const group: DuplicateGroup = { GroupIdx: groupIdx, Kind: "Exact", Hash: hash, Size: size, Members: members, Score: 100, Wasted: (members.length - 1) * size };
      groups.push(group);
      // The member marking.
      members.forEach((idx) => {
        files[idx].GroupIdx = groupIdx;
        files[idx].Score = 100;
      });
      groupIdx += 1;
    });
    return groups;
  },

  /** Stage 6: byte-verify exact groups. The FIXED-ANCHOR pass used to delete REAL duplicate subgroups when the anchor itself was the odd one out (A differs, B≡C → both B and C were spliced and the group died). The wave structure fixes it: members disagreeing with the anchor are re-verified AMONG THEMSELVES (a new anchor per wave), so B≡C survives as a real group. Byte equality is transitive, so per-wave agreement is sound. */
  async StageVerify(files: FileRecord[], groups: DuplicateGroup[], roots: ScanRoot[], ctx: StageContext, progress: (done: number, total: number, bytesDone?: number) => void, shouldAbort: () => boolean, isPaused: () => boolean = () => false, onWait: () => Promise<void> = () => Promise.resolve()): Promise<boolean> {
    try {
      // The global pair counters (waves add pairs beyond the initial estimate; the total grows monotonically so the progress bar never regresses).
      let done = 0;
      let totalPairs = 0;
      // The cumulative bytes READ by the verify stage (each pair compares both members' bytes).
      let bytesDone = 0;
      groups.forEach((group) => {
        totalPairs += Math.max(0, group.Members.length - 1);
      });
      // One verification wave: verify every member of memberSet against its first member; return the agreeing subset (anchor first) and the disagreeing remainder.
      const wave = async (memberSet: number[]): Promise<{ agrees: number[]; disagrees: number[] }> => {
        const [anchor, ...others] = memberSet;
        const mismatches = new Set<number>();
        const run = async (other: number) => {
          // The two records.
          const recordA = files[anchor];
          const recordB = files[other];
          // The real pair resolution (a vanished member counts as a mismatch — it can no longer prove equality).
          const fileA = await ctx.Cache.Get(recordA, roots);
          const fileB = await ctx.Cache.Get(recordB, roots);
          if (!(fileA && fileB)) {
            mismatches.add(other);
          } else {
            // The pair verify with the infrastructure/mismatch distinction: Ok=false is a LANE failure (crash/timeout — retried once, then the pair stays UNVERIFIED), Result=false is a true byte mismatch. The old `!Result` splice tore real duplicate groups apart on every transient worker failure.
            let outcome = await ctx.Pool.Run({ Mode: "Verify", FileA: fileA, FileB: fileB });
            if (!outcome.Ok) {
              outcome = await ctx.Pool.Run({ Mode: "Verify", FileA: fileA, FileB: fileB });
            }
            if (outcome.Ok === true && outcome.Result === false) {
              mismatches.add(other);
            } else if (outcome.Ok === false) {
              // The unverified pair stays in the group (the full SHA-256 equality already vouched for it; a transient lane failure must not destroy real data) and the incident is logged.
              Logger.Warn("A byte-verification pair could not be verified and stays grouped", `${recordA.Path} vs ${recordB.Path}`);
            }
          }
          // The pair's read bytes (both members stream through the compare — a VANISHED member read nothing, so its size is not counted; the old unconditional add inflated the "bytes read" statistic with phantom reads).
          bytesDone += (fileA ? recordA.Size : 0) + (fileB ? recordB.Size : 0);
          done += 1;
          progress(done, Math.max(totalPairs, done), bytesDone);
        };
        // The lane pool (pause-aware between lanes).
        // The width clamp (4 lanes over a SMALLER pool queued the extra jobs behind one worker — their leashes expired mid-queue before this fix's serialized-lane leash landed). A stubbed context without a Size falls back to the historical 4.
        const width = Number.isFinite(ctx.Size) ? () => Math.min(4, ctx.AutoGovernor ? ctx.LiveLanes : ctx.Size) : 4;
        await RunBounded(others, width, run, shouldAbort, isPaused, onWait);
        return { agrees: [anchor, ...others.filter((idx) => !mismatches.has(idx))], disagrees: others.filter((idx) => mismatches.has(idx)) };
      };
      // The real subgroups every group's waves surface (collected per group; appended after the loop).
      const spawned: DuplicateGroup[] = [];
      for (let i = groups.length - 1; i >= 0; i -= 1) {
        const group = groups[i];
        if (group.Members.length < 2) {
          groups.splice(i, 1);
          continue;
        }
        const first = await wave(group.Members);
        const survivors = first.agrees;
        let rejects = first.disagrees;
        // The reject waves (bounded): a reject set with ≥2 members may itself hold a real duplicate group.
        let waveCount = 0;
        const groupSpawned: DuplicateGroup[] = [];
        while (rejects.length >= 2 && waveCount < 8 && !shouldAbort()) {
          const next = await wave(rejects);
          if (next.agrees.length >= 2) {
            const size = files[next.agrees[0]]?.Size ?? 0;
            groupSpawned.push({ GroupIdx: -1, Kind: "Exact", Hash: group.Hash, Size: size, Members: next.agrees, Score: 100, Wasted: (next.agrees.length - 1) * size });
          }
          rejects = next.disagrees;
          waveCount += 1;
        }
        if (survivors.length >= 2) {
          group.Members = survivors;
          group.Wasted = (group.Members.length - 1) * group.Size;
          group.Members.forEach((idx) => {
            files[idx].GroupIdx = group.GroupIdx;
            files[idx].Score = 100;
          });
          rejects.forEach((idx) => {
            files[idx].GroupIdx = -1;
            files[idx].Score = 0;
          });
        } else {
          // The anchor was the odd one out — its group slot transfers to the largest agreeing reject subset when one exists.
          const replacement = groupSpawned.shift();
          if (replacement) {
            group.Members = replacement.Members;
            group.Size = replacement.Size;
            group.Wasted = replacement.Wasted;
            group.Members.forEach((idx) => {
              files[idx].GroupIdx = group.GroupIdx;
              files[idx].Score = 100;
            });
          } else {
            group.Members.forEach((idx) => {
              files[idx].GroupIdx = -1;
              files[idx].Score = 0;
            });
            groups.splice(i, 1);
          }
        }
        // The subgroups this group surfaced (minus any one that replaced the group slot) append as their own groups.
        spawned.push(...groupSpawned);
      }
      // The spawned append + the full renumber (the groups array is re-keyed 0..n once, after every splice, so the member GroupIdx marks and the group identities agree; files that ended in NO group reset to -1; exact-group members always carry Score 100 — the verify-spawned subgroups used to keep the reject pass's Score 0 and vanish from every ScoreMin-filtered view).
      groups.push(...spawned);
      const memberOfAny = new Set<number>();
      groups.forEach((group, position) => {
        group.GroupIdx = position;
        group.Members.forEach((idx) => {
          memberOfAny.add(idx);
          files[idx].GroupIdx = position;
          if (group.Kind === "Exact") {
            files[idx].Score = 100;
          }
        });
      });
      files.forEach((file, idx) => {
        if (!memberOfAny.has(idx)) {
          file.GroupIdx = -1;
          // The stale exact score dies with the group membership (a file that left every group must never keep a phantom Score 100 feeding the similar pass and the ScoreMin-filtered views).
          file.Score = 0;
        }
      });
      return true;
    } catch {
      return false;
    }
  },
};

/** The bounded-concurrency runner (lane pool; pause-parks between lanes exactly like the enumerator — the early-wake hook resolves instantly on resume/cancel). */
async function RunBounded<T>(items: T[], limit: number | (() => number), run: (item: T) => Promise<void>, shouldAbort: () => boolean, isPaused: () => boolean = () => false, onWait: () => Promise<void> = () => Promise.resolve(), onItemDone?: (completedCount: number) => void): Promise<void> {
  // The walker index and the live lane count.
  let next = 0;
  let active = 0;
  // The completed count (the resumption cursor — every finished item reports the running total so the checkpoint hook persists the exact byte-offset/stage progress).
  let completed = 0;
  // The current width (a FIXED count, or the live figure the auto governor ramps mid-stage).
  const limitNow = () => (typeof limit === "function" ? limit() : limit);
  // The completion promise.
  return new Promise<void>((resolve) => {
    // The resolution gate: settle when no lanes are in flight AND no items remain OR the run was
    // aborted (the abort stops launching lanes; the in-flight lanes drain and settle the stage —
    // the old gate waited for ALL items even though the abort never launches them, hanging the
    // stage promise forever and leaking the worker pool).
    let settled = false;
    const settle = () => {
      if (!settled) {
        settled = true;
        if (pump) {
          clearInterval(pump);
          pump = null;
        }
        resolve();
      }
    };
    const maybeResolve = () => {
      if ((next >= items.length || shouldAbort()) && active === 0) {
        settle();
      }
    };
    // The growth pump: a dynamic limit can RAISE the width mid-stage (the auto governor spawning
    // lanes), but no completion event fires while every lane is busy — the pump re-checks the
    // width twice a second so a grown pool actually attracts new work.
    let pump: ReturnType<typeof setInterval> | null = null;
    const wirePump = () => {
      if (pump || typeof limit !== "function") {
        return;
      }
      pump = setInterval(() => {
        if (!shouldAbort() && !isPaused() && next < items.length && active < limitNow()) {
          void launch();
        }
      }, 500);
    };
    const launch = async () => {
      // The abort short-circuit: stop STARTING new lanes; the in-flight lanes drain themselves.
      if (shouldAbort()) {
        maybeResolve();
        return;
      }
      // The pause park between lanes (the early-wake hook resolves instantly on resume/cancel).
      while (isPaused() && next < items.length && !shouldAbort()) {
        await onWait();
      }
      // Fill the lanes.
      while (active < limitNow() && next < items.length && !shouldAbort()) {
        const idx = next;
        next += 1;
        active += 1;
        run(items[idx])
 .catch(() => undefined)
 .finally(() => {
            active -= 1;
            completed += 1;
            // The resumption-cursor report (the checkpoint hook persists the exact progress — throttled by the caller, never per item).
            if (onItemDone) {
              try {
                onItemDone(completed);
              } catch {
                // A checkpoint-persistence failure never kills the stage (the resume offer simply reflects the last persisted cursor).
              }
            }
            maybeResolve();
            if (!shouldAbort()) {
              void launch();
            }
          });
      }
      // The drain check (the last item launched with no lanes left to start).
      maybeResolve();
    };
    wirePump();
    void launch();
  });
}

/** The score decomposition for the "why did these match?" tooltip (the same blend ScorePair uses). */
export interface ScoreBreakdown {
  /** The name-similarity component (0-1 raw, weight applied). */
  Name: { Raw: number; Weighted: number };
  /** The size-similarity component. */
  Size: { Raw: number; Weighted: number };
  /** The time-similarity component. */
  Time: { Raw: number; Weighted: number };
  /** The extension-match component. */
  Ext: { Raw: number; Weighted: number };
  /** The perceptual image-hash component (equal when neither file is an image). */
  Image: { Raw: number; Weighted: number };
  /** The blended total (0-100). */
  Total: number;
}

/** The image extensions the perceptual hasher accepts. */
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".avif"]);

/** True when the record looks like an image the perceptual hasher can decode. */
export function IsImageRecord(record: FileRecord): boolean {
  return IMAGE_EXTS.has(record.Ext);
}

/** The similar-file analyzer (fuzzy pairs scored 0-100, transitively clustered into multi-member variant groups). */
export const SimilarAnalyzer = {
  /** The score weights: content-derived signals (size, extension, the perceptual hash when present) carry the majority of the blend — name identity never dominates. The perceptual weight is USER-ADJUSTABLE (the settings slider); the analyzer normalizes whatever split the user picks, so the blend always lands on the 0-100 scale. */
  Weights: { Name: 0.35, Size: 0.3, Time: 0.1, Ext: 0.15, Image: 0.1 },

  /** The user-facing perceptual-weight slider mapping: 0 = "Name & size lead" (metadata-driven matching), 50 = the historical default blend, 100 = "Pixels lead" (perceptual signals dominate). The blend never collapses to a single signal: the metadata half keeps a 10% floor so a text-file corpus stays matchable. */
  PerceptualBiasFromSlider(sliderValue: number): { Name: number; Size: number; Time: number; Ext: number; Image: number } {
    // The clamp (the settings importer can hand anything through; the engine never sees a value outside 0-100).
    const clamped = Math.max(0, Math.min(100, Number.isFinite(sliderValue) ? sliderValue : 50));
    // The perceptual share (0.10 → 0.70 as the slider climbs; the metadata share falls symmetrically).
    const imageShare = 0.10 + (clamped / 100) * 0.60;
    // The metadata share renormalized across its four signals (their internal ratios stay fixed — the slider shifts the two SIDES, never the metadata mix).
    const metaShare = 1 - imageShare;
    const metaTotal = this.Weights.Name + this.Weights.Size + this.Weights.Time + this.Weights.Ext;
    return { Name: this.Weights.Name / metaTotal * metaShare, Size: this.Weights.Size / metaTotal * metaShare, Time: this.Weights.Time / metaTotal * metaShare, Ext: this.Weights.Ext / metaTotal * metaShare, Image: imageShare };
  },

  /** Score a pair of files (0-100) — the image component stays 1 (equal) when neither file is an image so non-image pairs keep the historical scale. */
  ScorePair(a: FileRecord, b: FileRecord, timeHorizonDays = 180, imageSim: number | null = null): number {
    return SimilarAnalyzer.ExplainPair(a, b, timeHorizonDays, imageSim).Total;
  },

  /** Decompose a pair's score (the tooltip contract and the blend in one place). */
  ExplainPair(a: FileRecord, b: FileRecord, timeHorizonDays = 180, imageSim: number | null = null, weights?: { Name: number; Size: number; Time: number; Ext: number; Image: number }): ScoreBreakdown {
    // The name similarity (Jaccard or capped Levenshtein, whichever wins). The capped Levenshtein is a PERF bound, not a distance estimate: a capped result (distance > 12) must NOT masquerade as a known distance — the old arithmetic handed two completely different 40-char names a 67% name score. The capped case contributes ZERO Levenshtein similarity and Jaccard keeps the name signal alone.
    const levDistance = Levenshtein(a.Name, b.Name, 12);
    const levSim = levDistance <= 12 ? 1 - levDistance / Math.max(a.Name.length, b.Name.length, 1) : 0;
    const nameSim = Math.max(JaccardNames(a.Name, b.Name), levSim);
    // The size similarity.
    const sizeSim = 1 - Math.abs(a.Size - b.Size) / Math.max(a.Size, b.Size, 1);
    // The timestamp similarity over the configured horizon (the fixed 180-day window is a setting now).
    const horizonMs = Math.max(1, timeHorizonDays) * 1000 * 60 * 60 * 24;
    const timeSim = Math.max(0, 1 - Math.abs(a.Mtime - b.Mtime) / horizonMs);
    // The extension bonus.
    const extBonus = a.Ext === b.Ext ? 1 : 0;
    // The weights (the user's perceptual-bias slider blend when provided; the fixed historical default otherwise).
    const w = weights ?? SimilarAnalyzer.Weights;
    // The non-image rescale: without a perceptual component the remaining signals renormalize to the full 0-100 scale (no flat floor for text files).
    const others = w.Name + w.Size + w.Time + w.Ext;
    const scale = imageSim === null ? 1 / others : 1;
    const nameWeighted = w.Name * nameSim * scale;
    const sizeWeighted = w.Size * sizeSim * scale;
    const timeWeighted = w.Time * timeSim * scale;
    const extWeighted = w.Ext * extBonus * scale;
    const imageWeighted = imageSim === null ? 0 : w.Image * imageSim;
    const total = Math.round(100 * (nameWeighted + sizeWeighted + timeWeighted + extWeighted + imageWeighted));
    return {
      Name: { Raw: Math.round(nameSim * 100) / 100, Weighted: Math.round(nameWeighted * 100) / 100 },
      Size: { Raw: Math.round(sizeSim * 100) / 100, Weighted: Math.round(sizeWeighted * 100) / 100 },
      Time: { Raw: Math.round(timeSim * 100) / 100, Weighted: Math.round(timeWeighted * 100) / 100 },
      Ext: { Raw: extBonus, Weighted: Math.round(extWeighted * 100) / 100 },
      Image: { Raw: imageSim === null ? -1 : Math.round(imageSim * 100) / 100, Weighted: Math.round(imageWeighted * 100) / 100 },
      Total: total,
    };
  },

  /** Find similar pairs among ungrouped files — the pairs then CLUSTER TRANSITIVELY (3+ edited variants arrive as one group, not N separate 2-member pairs). The bucket cap guards the O(n²) pair scan — a bucket over 60 members SPLITS by normalized-name prefix instead of skipping, and the hard pair budget stops a pathological folder from freezing the tab. The weights option carries the user's perceptual-bias blend from the settings slider. */
  Run(files: FileRecord[], scoreMin: number, timeHorizonDays = 180, weights?: { Name: number; Size: number; Time: number; Ext: number; Image: number }): DuplicateGroup[] {
    // The effective blend (the slider-derived weights when the caller passes them; the fixed historical default otherwise).
    const blend = weights ?? SimilarAnalyzer.Weights;
    // The ungrouped records.
    const ungrouped = files.map((file, idx) => ({ file, idx })).filter(({ file }) => file.GroupIdx === -1);
    // The bucket key: extension + size class.
    const buckets = new Map<string, { file: FileRecord; idx: number }[]>();
    ungrouped.forEach((entry) => {
      const key = `${entry.file.Ext}|${Math.round(Math.log2(Math.max(1, entry.file.Size)))}`;
      const list = buckets.get(key);
      if (list) {
        list.push(entry);
      } else {
        buckets.set(key, [entry]);
      }
    });
    // The pair scan (buckets over 60 members split by normalized-name prefix into sub-buckets — every member still pairs within its name group; cross-group pairs of near-identical names resolve through the prefix split anyway). The perceptual component rides the pair score whenever BOTH members carry a dHash (the old call left imageSim null, so the score that BUILT the groups ignored the perceptual signal the results tooltip showed).
    const pairs: { A: number; B: number; Score: number }[] = [];
    let pairBudget = 2_000_000;
    // The one-shot budget-exhaustion flag (the remaining buckets were skipped — the user hears it instead of missing similar matches looking like "none found").
    let budgetWarned = false;
    const scanList = (list: { file: FileRecord; idx: number }[]) => {
      // The within-list pair scoring.
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          if (pairBudget <= 0) {
            if (!budgetWarned) {
              budgetWarned = true;
              Logger.Warn("The similar-pair budget was exhausted", "the remaining buckets were skipped — narrow the criteria (a tighter Min score or a smaller root) and re-run");
            }
            return;
          }
          pairBudget -= 1;
          const score = SimilarAnalyzer.ExplainPair(list[i].file, list[j].file, timeHorizonDays, PerceptualSimilarity(list[i].file.Phash, list[j].file.Phash), blend).Total;
          if (score >= scoreMin) {
            pairs.push({ A: list[i].idx, B: list[j].idx, Score: score });
          }
        }
      }
    };
    buckets.forEach((list) => {
      // The bucket bounds.
      if (list.length < 2) {
        return;
      }
      if (list.length > 60) {
        // The normalized-name sub-bucketing (the prefix keeps near-identical names together while bounding each sub-bucket's pair count).
        const subBuckets = new Map<string, { file: FileRecord; idx: number }[]>();
        list.forEach((entry) => {
          const norm = NormalizeName(entry.file.Name);
          const prefix = norm.slice(0, 6);
          const found = subBuckets.get(prefix);
          if (found) {
            found.push(entry);
          } else {
            subBuckets.set(prefix, [entry]);
          }
        });
        subBuckets.forEach(scanList);
        return;
      }
      scanList(list);
    });
    // The transitive clustering: a union-find over the scored pairs merges every connected
    // variant chain into ONE group (A~B, B~C → the three-member group A,B,C).
    const parent = new Map<number, number>();
    const find = (x: number): number => {
      let root = x;
      while (parent.get(root) !== root) {
        root = parent.get(root) as number;
      }
      let cur = x;
      while (parent.get(cur) !== cur) {
        const next = parent.get(cur) as number;
        parent.set(cur, root);
        cur = next;
      }
      return root;
    };
    const union = (a: number, b: number): void => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) {
        parent.set(ra, rb);
      }
    };
    pairs.forEach(({ A, B }) => {
      if (!parent.has(A)) {
        parent.set(A, A);
      }
      if (!parent.has(B)) {
        parent.set(B, B);
      }
      union(A, B);
    });
    // The cluster assembly (members + their best pairwise scores per cluster — a SET per cluster: the old `list.includes` probe made assembly O(pairs × members), up to ~4 billion comparisons against the 2,000,000-pair budget, the exact freeze class the adjacent comment claims was fixed).
    const clusters = new Map<number, { Members: number[]; Seen: Set<number> }>();
    pairs.forEach(({ A, B }) => {
      const root = find(A);
      const bucket = clusters.get(root) ?? { Members: [], Seen: new Set<number>() };
      if (!bucket.Seen.has(A)) {
        bucket.Seen.add(A);
        bucket.Members.push(A);
      }
      if (!bucket.Seen.has(B)) {
        bucket.Seen.add(B);
        bucket.Members.push(B);
      }
      clusters.set(root, bucket);
    });
    // The per-cluster best score, REUSED from the already-computed pair list (an O(pairs) lookup — the old O(m²) rescore pass could freeze the tab on a chain-linked giant cluster exactly where the pair budget was meant to prevent it).
    const bestByRoot = new Map<number, number>();
    pairs.forEach(({ A, B: _B, Score }) => {
      const root = find(A);
      bestByRoot.set(root, Math.max(bestByRoot.get(root) ?? 0, Score));
    });
    // The group records (each cluster's score = its best pairwise score; wasted = the smallest member).
    const groups: DuplicateGroup[] = [];
    let groupIdx = 1_000_000;
    clusters.forEach((bucket, root) => {
      // The cluster's member list (the set was the dedupe probe; the array is the member order).
      const members = bucket.Members;
      // The cluster's best pairwise score from the pair index (the perceptual component included, matching the pair-scan blend).
      const best = bestByRoot.get(root) ?? 0;
      // The smallest-member walk (a LOOP, never the spread — a union-find cluster above the engine's ~65k argument ceiling used to throw RangeError and kill the whole similar pass; the loop is O(n) regardless of the cluster's size).
      let size = Number.MAX_SAFE_INTEGER;
      for (const idx of members) {
        if (files[idx].Size < size) {
          size = files[idx].Size;
        }
      }
      if (size === Number.MAX_SAFE_INTEGER) {
        return;
      }
      groups.push({ GroupIdx: groupIdx, Kind: "Similar", Hash: null, Size: size, Members: members, Score: best, Wasted: (members.length - 1) * size });
      members.forEach((idx) => {
        files[idx].GroupIdx = groupIdx;
        files[idx].Score = Math.max(files[idx].Score, best);
      });
      groupIdx += 1;
    });
    return groups;
  },
};
