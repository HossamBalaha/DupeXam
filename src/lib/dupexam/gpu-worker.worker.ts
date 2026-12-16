/** The GPU hash worker — the accelerator lane for the QUICK stage. On boot it probes the WebGPU adapter, compiles the batch SHA-256 pipeline (gpu-core's WGSL) and posts its one-time GpuReady handshake: the pool routes SHA-256 quick jobs here ONLY after a successful handshake, and retires the lane otherwise (the CPU lanes then carry the whole scan — the fallback reason surfaces in the scan card and the log). The probe is TIMEOUT-RACED (requestAdapter and requestDevice carry no spec timeout — a wedged driver leaves the promise pending forever and the Accelerator row reads "probing" for eternity; the race retires the lane honestly instead) and the boot result is CACHED: the worker is a session-long singleton that later scans RE-ADOPT, and their GpuProbe control message replays the cached handshake with no second requestAdapter at all — the structural fix for the "stuck probing the WebGPU adapter from the second run" defect (a terminated worker's live device leaked the adapter, and the machine's next requestAdapter hung). Jobs arrive one File at a time and are BATCHED: the flush triggers on 256 staged files, 16 MiB of staged bytes or a 12 ms hold, whichever comes first; one dispatch then hashes every staged stream in parallel (one workgroup per file) and the per-job Done results ride back in the ordinary message contract (Start/Progress pings included, so the pool's liveness watchdog works unchanged). The staged byte stream per file is EXACTLY the CPU quick stream (the decimal size salt + the head/middle/tail windows — the same QuickSlices windows worker-core samples), so the GPU digest and the CPU digest for one file are the same value. */
import { GPU_SHA256_WGSL, GPU_BATCH_LIMITS, StageQuickStream } from "./gpu-core";
import { QuickSlices } from "./worker-core";
import type { HashJob, HashResult, HashPing, GpuProbeMessage, GpuShutdownMessage } from "./hash-worker";

/** The minimal WebGPU structural types (self-contained — the official @webgpu/types package is not a runtime dependency this build needs; these interfaces type exactly the surface the worker touches). */
interface GpuBufferLike {
  mapAsync(mode: number): Promise<void>;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}

interface GpuBindGroupLike {
  // The opaque bind-group handle.
  __brand: "bind-group";
}

interface GpuComputePipelineLike {
  getBindGroupLayout(index: number): unknown;
}

interface GpuQueueLike {
  writeBuffer(buffer: GpuBufferLike, offset: number, data: BufferSource): void;
  submit(commands: unknown[]): void;
  onSubmittedWorkDone(): Promise<void>;
}

interface GpuDeviceLike {
  createShaderModule(descriptor: { code: string }): unknown;
  createComputePipeline(descriptor: { layout: "auto" | unknown; compute: { module: unknown; entryPoint: string } }): GpuComputePipelineLike;
  createBuffer(descriptor: { size: number; usage: number; mappedAtCreation?: boolean }): GpuBufferLike;
  createBindGroup(descriptor: { layout: unknown; entries: { binding: number; resource: { buffer: GpuBufferLike } }[] }): GpuBindGroupLike;
  createCommandEncoder(): { beginComputePass(): { setPipeline(pipeline: GpuComputePipelineLike): void; setBindGroup(index: number, group: GpuBindGroupLike): void; dispatchWorkgroups(x: number): void; end(): void }; finish(): unknown };
  queue: GpuQueueLike;
  destroy(): void;
}

interface GpuAdapterLike {
  requestDevice(): Promise<GpuDeviceLike>;
  info?: { description?: string; vendor?: string };
}

interface GpuLike {
  requestAdapter(options?: { powerPreference?: "high-performance" | "low-power" }): Promise<GpuAdapterLike | null>;
}

/** The GPU buffer usage flags (the WebGPU spec constants — mappedAtCreation copies + STORAGE bindings + COPY_SRC for the readback). */
const GPUUsage = { MAP_READ: 0x0001, MAP_WRITE: 0x0002, COPY_SRC: 0x0004, COPY_DST: 0x0008, STORAGE: 0x0080 } as const;

/** The device + pipeline (null until the boot probe finishes). */
let device: GpuDeviceLike | null = null;
let pipeline: GpuComputePipelineLike | null = null;
let bindGroupLayout: unknown = null;
let adapterLabel = "";

/** One staged job: its id, its stream bytes and the byte offset it lands at inside the staging buffer (4-byte aligned — the shader's word reads depend on it). */
interface StagedJob {
  Id: number;
  Bytes: Uint8Array;
  Offset: number;
}

/** The pending batch (flushed by cap, byte budget or the timer). */
const staged: StagedJob[] = [];
let stagedBytes = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** The byte-stream staging for one quick job (the same windows the CPU lanes sample — the three sampled windows are read in PARALLEL, so the head/middle/tail IO overlaps instead of queueing; failures resolve as failed jobs, never a wedged lane). */
async function StageJob(job: HashJob): Promise<Uint8Array | null> {
  if (!job.File) {
    return null;
  }
  // The sampled windows (the shared QuickSlices — head + middle + tail, read concurrently).
  const slices = QuickSlices(job.File);
  const [headBuffer, middleBuffer, tailBuffer] = await Promise.all([slices.Head.arrayBuffer(), slices.Middle ? slices.Middle.arrayBuffer() : Promise.resolve(new ArrayBuffer(0)), slices.Tail ? slices.Tail.arrayBuffer() : Promise.resolve(new ArrayBuffer(0))]);
  const head = new Uint8Array(headBuffer);
  const middle = new Uint8Array(middleBuffer);
  const tail = new Uint8Array(tailBuffer);
  // The salted stream (the exact CPU byte sequence).
  return StageQuickStream(job.File.size, head, middle, tail);
}

/** The batch flush: one dispatch hashes every staged stream (one workgroup per file), then the per-job Done results post back. */
async function Flush(): Promise<void> {
  // The timer teardown (the flush is happening now).
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  // The batch snapshot (a concurrent job must not stage into a flushing batch).
  const batch = staged.splice(0, staged.length);
  stagedBytes = 0;
  if (!batch.length || !device || !pipeline || !bindGroupLayout) {
    // No device — every job in the batch fails honestly (the pool's routing should have prevented this; the requeue cap settles poison batches).
    batch.forEach((job) => {
      const message: HashResult = { Id: job.Id, Ok: false, Result: "the GPU lane lost its device" };
      self.postMessage(message);
    });
    return;
  }
  // The Start ping per job (the watchdog arms the moment the batch begins).
  batch.forEach((job) => {
    const ping: HashPing = { Kind: "Start", Id: job.Id };
    self.postMessage(ping);
  });
  try {
    // The staging buffer: every stream concatenated, each at its 4-byte aligned offset (the alignment pads BETWEEN streams, never inside one).
    const totalBytes = batch.reduce((acc, job) => acc + job.Bytes.length, 0);
    const stagedBuffer = new Uint8Array(Math.ceil(totalBytes / 4) * 4);
    let runningOffset = 0;
    batch.forEach((job) => {
      // The aligned start (a stream never straddles a word boundary — the shader's word reads depend on it).
      const aligned = Math.ceil(runningOffset / 4) * 4;
      stagedBuffer.set(job.Bytes, aligned);
      job.Offset = aligned;
      runningOffset = aligned + job.Bytes.length;
    });
    // The descriptor buffer (byte offset + byte length per file — the shader's readByte indexes the data buffer by byte, addressing each word as data[abs >> 2]).
    const descriptors = new Uint32Array(batch.length * 2);
    batch.forEach((job, index) => {
      descriptors[index * 2] = job.Offset;
      descriptors[index * 2 + 1] = job.Bytes.length;
    });
    // The GPU buffers (data words, descriptors, the digest output).
    const dataBuffer = device.createBuffer({ size: stagedBuffer.byteLength, usage: GPUUsage.STORAGE | GPUUsage.COPY_DST });
    const descBuffer = device.createBuffer({ size: descriptors.byteLength, usage: GPUUsage.STORAGE | GPUUsage.COPY_DST });
    const outBuffer = device.createBuffer({ size: batch.length * 32, usage: GPUUsage.STORAGE | GPUUsage.COPY_SRC | GPUUsage.MAP_READ });
    device.queue.writeBuffer(dataBuffer, 0, stagedBuffer);
    device.queue.writeBuffer(descBuffer, 0, descriptors);
    // The bind group + dispatch.
    const bindGroup = device.createBindGroup({ layout: bindGroupLayout, entries: [{ binding: 0, resource: { buffer: dataBuffer } }, { binding: 1, resource: { buffer: descBuffer } }, { binding: 2, resource: { buffer: outBuffer } }] });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(batch.length);
    pass.end();
    device.queue.submit([encoder.finish()]);
    // The readback (the map waits for the dispatch to land).
    await device.queue.onSubmittedWorkDone();
    await outBuffer.mapAsync(GPUUsage.MAP_READ);
    const digests = new Uint32Array(outBuffer.getMappedRange().slice(0));
    outBuffer.unmap();
    dataBuffer.destroy();
    descBuffer.destroy();
    outBuffer.destroy();
    // The per-job hex digest (eight big-endian words).
    batch.forEach((job, index) => {
      let hex = "";
      for (let word = 0; word < 8; word += 1) {
        hex += (digests[index * 8 + word] >>> 0).toString(16).padStart(8, "0");
      }
      const message: HashResult = { Id: job.Id, Ok: true, Result: hex };
      self.postMessage(message);
    });
  } catch (error) {
    // The dispatch/readback failed — the batch's jobs fail honestly (the pool reports them in the stage failure report; a later batch retries on a fresh dispatch).
    const detail = String((error as Error)?.message ?? error);
    batch.forEach((job) => {
      const message: HashResult = { Id: job.Id, Ok: false, Result: `the GPU batch failed: ${detail}` };
      self.postMessage(message);
    });
  }
}

/** The queueing dispatcher: one job at a time stages its bytes, the batch flushes on the caps or the timer. */
let stagingTail: Promise<void> = Promise.resolve();

/** The boot probe's timeout: requestAdapter and requestDevice carry NO spec timeout, and a wedged driver leaves the promise pending forever — the Accelerator row would read "probing the WebGPU adapter…" for eternity (the "stuck from the second run" report). The race retires the lane honestly inside this window instead. */
const GPU_PROBE_TIMEOUT_MS = 12000;

/** Whether the one-time boot has settled (a GpuProbe that arrives before the settle needs no reply of its own — the boot's own GpuReady post IS the reply). */
let bootSettled = false;

/** The cached boot result (every later adoption's GpuProbe replays it — a warm singleton never re-probes the adapter). */
let bootResult: { Kind: "GpuReady"; Ok: boolean; Label: string } | null = null;

/** Race one probe promise against the timeout (the timeout loses the race cleanly when the adapter answers in time). */
function WithTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s (the adapter never answered — a wedged driver or a blacklisted device)`)), ms);
    promise.then((value: T) => {
      clearTimeout(timer);
      resolve(value);
    }, (error: unknown) => {
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

/** The boot probe (the GpuReady handshake — cached and replayed for every later adoption). */
async function Boot(): Promise<void> {
  try {
    const gpu = (navigator as unknown as { gpu?: GpuLike }).gpu;
    if (!gpu) {
      bootResult = { Kind: "GpuReady", Ok: false, Label: "this browser or desktop shell exposes no navigator.gpu — WebGPU is not available" };
      self.postMessage(bootResult);
      return;
    }
    const adapter = await WithTimeout(gpu.requestAdapter({ powerPreference: "high-performance" }), GPU_PROBE_TIMEOUT_MS, "requestAdapter");
    if (!adapter) {
      bootResult = { Kind: "GpuReady", Ok: false, Label: "requestAdapter returned no adapter (the shell may have hardware acceleration disabled, or the drivers refused the WebGPU backend)" };
      self.postMessage(bootResult);
      return;
    }
    const acquired = await WithTimeout(adapter.requestDevice(), GPU_PROBE_TIMEOUT_MS, "requestDevice");
    const shaderModule = acquired.createShaderModule({ code: GPU_SHA256_WGSL });
    // The explicit "auto" layout — GPUPipelineDescriptorBase.layout is a REQUIRED member (Firefox rejects an undefined layout with "Required member is undefined", which silently retired the GPU lane on every Firefox build; "auto" derives the bind-group layout from the shader's own declarations).
    const built = acquired.createComputePipeline({ layout: "auto", compute: { module: shaderModule, entryPoint: "main" } });
    bindGroupLayout = built.getBindGroupLayout(0);
    device = acquired;
    pipeline = built;
    adapterLabel = adapter.info?.description || adapter.info?.vendor || "WebGPU adapter";
    bootResult = { Kind: "GpuReady", Ok: true, Label: adapterLabel };
    self.postMessage(bootResult);
  } catch (probeError) {
    // The probe, the timeout or the compile failed — the honest handshake retires the lane before any job is routed, and the Label names the exact failure (the pool surfaces it in the scan card's GPU fallback row instead of a generic "adapter was not usable").
    bootResult = { Kind: "GpuReady", Ok: false, Label: `the WebGPU probe failed: ${String((probeError as Error)?.message ?? probeError)}` };
    self.postMessage(bootResult);
  } finally {
    bootSettled = true;
  }
}

void Boot();

/** The message dispatcher: the two CONTROL kinds first (the adoption handshake replay and the device destroy), then the job queue — each arriving job chains onto the staging tail, start-to-finish isolation per job, exactly like the CPU worker's queue. */
self.onmessage = (event: MessageEvent<HashJob | GpuProbeMessage | GpuShutdownMessage>): void => {
  const inbound = event.data as HashJob & { Kind?: string };
  // The adoption handshake replay (a warm singleton answers its CACHED boot result — no second requestAdapter; a probe that arrives while the boot is still in flight needs no answer here, the boot's own post IS the reply).
  if (inbound && inbound.Kind === "GpuProbe") {
    if (bootSettled && bootResult) {
      self.postMessage(bootResult);
    }
    return;
  }
  // The device destroy (the pool's teardown path asks for it BEFORE terminating the lane — a destroyed device releases the adapter cleanly, so the machine's next requestAdapter cannot wedge).
  if (inbound && inbound.Kind === "GpuShutdown") {
    if (device) {
      try {
        device.destroy();
      } catch {
        // The device is already gone.
      }
      device = null;
      pipeline = null;
      bindGroupLayout = null;
    }
    return;
  }
  const job = event.data as HashJob;
  if (job.Mode !== "Quick" || (job.Algo ?? "sha256") !== "sha256") {
    // A mis-routed job fails honestly (the pool only routes Quick + SHA-256 here; anything else is a contract break the failure report names).
    const message: HashResult = { Id: job.Id, Ok: false, Result: "the GPU lane only serves SHA-256 quick jobs" };
    self.postMessage(message);
    return;
  }
  stagingTail = stagingTail.then(async () => {
    try {
      const bytes = await StageJob(job);
      if (!bytes) {
        const message: HashResult = { Id: job.Id, Ok: false, Result: "the GPU lane could not read the file" };
        self.postMessage(message);
        return;
      }
      staged.push({ Id: job.Id, Bytes: bytes, Offset: 0 });
      stagedBytes += bytes.length;
      // The flush triggers (the caps or the timer — whichever comes first).
      if (staged.length >= GPU_BATCH_LIMITS.MaxFiles || stagedBytes >= GPU_BATCH_LIMITS.MaxBytes) {
        await Flush();
      } else if (!flushTimer) {
        flushTimer = setTimeout(() => {
          void Flush();
        }, GPU_BATCH_LIMITS.FlushDelayMs);
      }
    } catch (error) {
      const message: HashResult = { Id: job.Id, Ok: false, Result: String((error as Error)?.message ?? error) };
      self.postMessage(message);
    }
  });
};
