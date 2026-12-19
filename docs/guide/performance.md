# Performance

```{admonition} TL;DR
:class: tip
How the app stays responsive at a million rows. The page documents the nine Performance settings (auto worker count ramped 1–32, WebGPU-accelerated SHA-256 quick checksums at up to 256 files per dispatch, the optional fast xxHash64 tier, the enumeration-overlap streaming quick-hash scheduler, the persistent digest cache bounded at 250,000 paths, the native hash limit, the chunk and batch sizes), the governor that samples throughput every 1.5 seconds, and the liveness watchdog that abandons a job only after two minutes of zero progress. The digest table compares all eight quick-hash algorithms while the confirming digest stays SHA-256, and the page quantifies the rest: about 30 live DOM nodes in the virtualized table, a 192 KB quick sample per 1 MB file, and roughly 300 MB of memory per million files.
```

{guilabel} How the app stays responsive at a million rows: virtualization, batching, workers, and yields.

## The scan data flow

One shared worker pool and one File-resolution cache span every stage — one spin-up per scan, not one per stage — and the digest memo means a file granted under two roots hashes once:

```{mermaid}
flowchart TD
  R[Granted roots] --> E[Enumerate<br/>filters · batched yields to the event loop]
  E --> POOL
  subgraph SHARED[One shared worker pool + one File-resolution cache — every stage]
    POOL[The worker pool<br/>module workers, CPU-sized] --> SG[Size grouping<br/>metadata only]
    SG --> QC[Quick checksums<br/>head + middle + tail 64 KB, size-salted]
    QC -- collision --> FT{Fast tier on?}
    FT -- yes --> XX[Full xxHash64<br/>only identical sets continue]
    FT -- no --> SHA[Full SHA-256<br/>native at or below the limit,<br/>streamed 8 MB chunks beyond]
    XX --> SHA
    SHA --> GRP[Grouping — full-digest collisions]
    GRP --> BV[Byte verification<br/>optional, literal]
    GRP -. similar matching on .-> SA[SimilarAnalyzer<br/>transitive clusters + image dHash]
  end
  POOL -. every job: Start + Progress pings .-> TO[Liveness watchdog<br/>2 min of ZERO progress before a job is<br/>abandoned — slow-but-alive lanes never die;<br/>wedged lanes are respawned, queued jobs requeued]
  POOL -. mirrored files .-> MEMO[The cross-root digest memo<br/>keyed on name + size + mtime — hash once, not twice]
  style GRP fill:#059669,color:#fff
```

The throughput-relevant knobs all live in **Settings ▸ Performance**:

| Setting | Default | What it trades |
| --- | --- | --- |
| Worker count | `auto` (1–32, ramped live) | More lanes hash in parallel. `auto` starts modest and ramps the live count between 1 and 32 following the stage's throughput; an explicit number (1 / 2 / 4 / 8 / 16 / 32) pins the pool for the whole scan. |
| GPU acceleration | `auto` | Probes WebGPU **once per session** (one 12-second OVERALL budget races a wedged driver across requestAdapter + requestDevice + the pipeline compile together, and every later scan reuses the warm worker's cached handshake); SHA-256 quick checksums hash in batched GPU dispatches when an adapter answers. `off` never spawns the probe. |
| Quick-hash algorithm | SHA-256 | Any of the eight registered algorithms — each one's speed, time cost, commonality and recommendation are compared in the [digest-algorithms table](#the-digest-algorithms) below. |
| Fast intermediate tier | Off | On: quick-colliding candidates hash fully under xxHash64 first, so huge trees skip most of the full-SHA-256 pass. |
| Persistent digest cache | On | A re-scan of an unchanged tree reuses the digests the last scan computed — see [the persistent digest cache](#the-persistent-digest-cache) below. |
| Native hash limit | 32 MB | At or below the limit the digest runs through native `crypto.subtle`; beyond it the file streams in chunks. |
| Hash chunk size | 8 MB | The streaming chunk for large files — multi-gigabyte files never buffer whole in memory. |
| Batch size | 2,000 records | Records per enumeration frame — the yield cadence that keeps the UI responsive during the walk. |
| Overlap hashing with enumeration | On | The enumeration-overlap streaming quick-hash scheduler (see [the enumeration-overlap scheduler](#the-enumeration-overlap-scheduler) below): size-colliding candidates hash WHILE the walk still enumerates, on the same worker pool. |

## The auto worker governor

The `auto` worker setting no longer resolves to one fixed count — it resolves to a **governor**. The pool starts modest (a few lanes) and a sampler watches the active stage's throughput every 1.5 seconds:

| Governor input | Decision |
| --- | --- |
| Throughput rising (≥ 2 % over the last window) | Grow — the next lane step (an eighth of the ceiling) spawns, up to min(32, 2 × CPU cores). |
| Throughput flat (within ±2 %) | Hold — the current lane count keeps working. |
| Throughput regressing two windows in a row | Shrink by one lane (a single dip may be a big-file blip). |
| A lane is busy when the pool shrinks | The shrink defers — only IDLE lanes are ever reclaimed, so no in-flight digest is lost to a resize. |

The status bar's worker chip shows the live figure while a scan runs (`7 / 32 live`), and the scan card's **CPU &amp; lanes** panel carries a **Worker lanes** row with the same numbers (plus the lane mode and the items in flight) — the allocation is visible while it happens, never a mystery. The GPU accelerator's own panel (the jobs served, the share of quick checksums, the dispatch batching) lives beside it. A pinned number (1 / 2 / 4 / 8 / 16 / 32) skips the governor entirely and holds its lane count for the whole scan.

## GPU acceleration

When **Settings ▸ Performance ▸ GPU acceleration** reads `auto` (the default) and the browser exposes WebGPU, the scan attaches one extra lane — a GPU worker that batches the SHA-256 quick checksums:

| Stage | Runs on |
| --- | --- |
| Quick checksums (SHA-256) | **GPU batches** — up to 256 files per dispatch, one workgroup per file, when the adapter's Ready handshake succeeds |
| Quick checksums (any other algorithm) | The CPU lanes — the GPU batch implements the SHA-256 stream only |
| Fast digests (xxHash64) | The CPU lanes |
| Full SHA-256 | The CPU lanes (native `crypto.subtle` / WASM) |
| Byte verification | The CPU lanes |

The staged bytes are EXACTLY the CPU quick stream (the decimal size salt plus the head/middle/tail 64 KB windows), so a GPU digest and a CPU digest for the same file are the same value — the memo, the persistent digest cache and the pre-removal verification compare them directly. The WGSL shader implements FIPS 180-4 SHA-256; the test suite cross-checks the algorithm's pure-JS mirror against the CPU implementation over the standard vectors, and a machine without a usable adapter (or a refused handshake) falls back to the CPU lanes — the scan just runs, and the scan card names the reason in its GPU accelerator panel row.

A refused handshake is never a mystery: the row names which of the three probes failed.

| The accelerator row reads | The probe that failed |
| --- | --- |
| `this browser or desktop shell exposes no navigator.gpu — WebGPU is not available` | `navigator.gpu` is absent (an old browser, or a shell with WebGPU unavailable) |
| `requestAdapter returned no adapter (the shell may have hardware acceleration disabled, or the drivers refused the WebGPU backend)` | The adapter probe returned null — commonly a desktop shell booted with **Settings ▸ Desktop ▸ GPU fallback** on (software rendering), or a machine whose drivers refuse the backend |
| `the WebGPU probe failed: <the exact error>` | `requestAdapter`, the device request or the pipeline compile threw — the exact error text rides the row |
| `the WebGPU probe failed: the WebGPU boot exceeded its 12-second overall budget (adapter + device + pipeline compile)` | A step hung — `requestAdapter`/`requestDevice` carry **no spec timeout**, so the WHOLE boot races ONE 12-second clock (a per-step race summed past 30 seconds on slow drivers; the overall budget cannot) and retires the lane honestly instead of reading "probing…" forever |

One historical member of that third row is gone for good: Firefox enforced the WebGPU pipeline descriptor's REQUIRED `layout` member while the probe built its compute pipeline without one, so every Firefox session retired the GPU lane with `Failed to read the 'layout' property from 'GPUPipelineDescriptorBase': Required member is undefined` and silently ran CPU-only. The probe now passes `layout: "auto"` explicitly — the bind-group layout derives from the shader's own `@group`/`@binding` declarations, and the handshake succeeds wherever the adapter does.

### The session singleton — the second-run fix

The GPU worker is created **once per page session** and reused by every scan's pool. The first scan's worker probes the adapter, compiles the pipeline and posts its Ready handshake; the pool then keeps the worker warm when the scan ends, and every later scan **adopts the same worker** — its `GpuProbe` control message replays the cached handshake instantly, so no second `requestAdapter` call runs at all. That reuse is the structural fix for the **"stuck at Accelerator probing the WebGPU adapter from the second run"** defect: terminating a worker whose GPU device is still live leaks the adapter, and the machine's *next* `requestAdapter` can wedge forever — the row then read "probing…" for eternity because nothing awaited the handshake. The singleton design removes the second probe entirely, the single 12-second OVERALL budget bounds the first one (adapter + device + compile together — the probing row retires within 12 seconds total, never the old per-step sum that reached 30 seconds on slow drivers), and every teardown path destroys the device explicitly (a `GpuShutdown` control message precedes any terminate) so no adapter is ever leaked through an abrupt kill:

```{mermaid}
sequenceDiagram
  participant S1 as Scan 1's pool
  participant W as The GPU worker (session singleton)
  participant S2 as Scan 2's pool
  S1->>W: adopt (the worker boots)
  W->>W: requestAdapter + requestDevice + compile<br/>(raced against a 12 s clock)
  W-->>S1: GpuReady — the adapter's name
  Note over W: the scan ends — the pool detaches<br/>and PARKS the worker (no terminate)
  S2->>W: adopt + GpuProbe
  W-->>S2: the cached GpuReady — zero probe latency<br/>(no requestAdapter runs)
```

A GPU lane that handshakes and then **fails its dispatched quick jobs** no longer poisons the scan: every failed GPU job re-dispatches onto a CPU lane (one retry per job), and three consecutive GPU failures retire the accelerator lane for the rest of the scan with the fallback reason named on the scan card and in the log — the CPU lanes carry the remainder, so a broken driver reads as a slower scan, never as the silent "no duplicates found" a dead quick stage once produced. The auto governor also counts only CPU lanes toward its target (the accelerator is a routing specialist, not a substitute worker), and a pool that ever finds itself with zero dispatchable lanes spawns one on the spot — a scan can no longer deadlock behind an empty pool.

A refused or timed-out probe retires the accelerator **for the whole session** — no later scan re-probes a machine that already answered no; the CPU lanes carry every scan and the row names the reason once. A worker that wedges *mid-scan* (a live device that stops answering) is discarded with its device destroyed and a **fresh** worker probes again on the next scan — the session is never poisoned by a transient wedge.

Inside the desktop shell, a scan started while **Settings ▸ Desktop ▸ GPU fallback** disables hardware acceleration skips the GPU lane outright (the log line names the setting) — no adapter exists to probe under `--disable-gpu`, so the pre-check answers before the lane is ever created.

### The accelerator row, on every scan

The scan card's **Accelerator** row is present on **every** scan where the lane attaches — it no longer appears only on scans slow enough for the handshake to beat the quick stage. The row carries an honest state machine:

| The row reads | The state |
| --- | --- |
| `probing the WebGPU adapter… Ns of 12s` | The lane attached; the adapter probe (requestAdapter + requestDevice + the compute-pipeline compile) is in flight against the one overall budget — visible from the scan's first tick, and the row names its own age against the 12-second ceiling so a slow driver reads as "probing… 8s of 12s", never as a hang (the budget retires the probe on the worst machines; a warm session answers this state in milliseconds) |
| The adapter's name (e.g. `ANGLE (NVIDIA, …)`) | The handshake succeeded — the SHA-256 quick checksums hash in GPU batches |
| `<adapter> — idle — the persistent digest cache served every quick checksum (nothing to hash)` | The handshake succeeded but served **zero** jobs this scan: an unchanged tree under a re-scan answers every quick digest from the [persistent digest cache](#the-persistent-digest-cache), so nothing was left for the GPU to hash — the accelerator is not gone, it is done |
| `<adapter> — idle — the GPU batch hashes SHA-256 quick checksums only, and the quick algorithm is not SHA-256` | The same honest accounting for a non-SHA-256 quick algorithm — the routing gate never sends those jobs to the GPU lane |
| The refusal reason ` — CPU lanes` | The probe failed; the row names which of the four probes refused (the table above) |

This answers the "the accelerator only ran the first time" report directly: on the *first* scan of a tree the quick stage has real work, so the GPU hashes it; on a re-scan of an unchanged tree the digest cache serves every quick checksum and the GPU has nothing to do — the row now says so instead of reading as if the accelerator had vanished. Turn **Settings ▸ Performance ▸ Persistent digest cache** off (or clear it) to force the quick stage to re-hash — the GPU lane picks the work right back up.

```{mermaid}
stateDiagram-v2
  [*] --> Probing: the lane attaches at scan start<br/>(a warm session replays instantly)
  Probing --> Engaged: the Ready handshake lands
  Probing --> Refused: the probe names its reason<br/>(the 12 s timeout included)
  Engaged --> EngagedIdle: the quick stage closes with zero GPU jobs<br/>(the digest cache served everything)
  Engaged --> [*]: the scan completes — the worker parks warm
  EngagedIdle --> [*]: the scan completes — the worker parks warm
  Refused --> [*]: the CPU lanes carry the scan —<br/>the session retires the accelerator
```

(the-enumeration-overlap-scheduler)=
## The enumeration-overlap scheduler — hashing while the walk enumerates

The largest single idle window in a scan is the one nobody sees: the **enumeration itself**. While the walk breathes (it yields every batch so the UI keeps painting), the quick stage has not started yet — so the worker pool sits idle for the whole walk of a big tree. The enumeration-overlap streaming quick-hash scheduler (`QuickStreamScheduler` in `src/lib/dupexam/pipeline.ts`, the **Overlap hashing with enumeration** setting, on by default) closes that window:

```{mermaid}
flowchart LR
  E[The enumeration walk<br/>batched yields] -- "every batch (start, count)" --> QS[The streaming scheduler<br/>size buckets + a dispatch queue]
  QS -- "size-colliding candidates only" --> POOL[The same worker pool<br/>the ordinary quick stage uses]
  POOL -- "GPU lane serves the SHA-256<br/>quick jobs in batches" --> QH[QuickHash written<br/>before the quick stage starts]
  E -. walk continues .-> MORE[More files enqueue<br/>as their size twins appear]
```

| Contract | What it guarantees |
| --- | --- |
| Only size-colliding candidates hash | A file becomes a candidate the moment its size class gains a second member — singleton sizes never dispatch (the same gate the ordinary quick stage uses). |
| The same pool, the same GPU lane | The streamed jobs ride the worker pool the ordinary stages use; the GPU lane serves the SHA-256 quick jobs exactly as the quick stage would. |
| Pause and cancel ride the walk | A paused scan parks the pump with the walk (the same pause-park contract); a cancel drops the queue with the lanes. |
| The digest cache seeds it | The persistent cache memo-checks every streamed candidate — a re-scan of an unchanged tree serves the overlap from cache and dispatches almost nothing. |
| The honest accounting | The scan card's **Pre-hashed in walk** row, the Digest-cache panel's **Streamed pre-hits**, and the completion log line name exactly how many landed during the walk — the counters never double count. |

The practical shape: on a cold cache the quick stage starts with most of its work already done; on a warm cache the cache answered everything before the walk finished (the accelerator row says so honestly).

## The IO/CPU overlap — reading and hashing at the same time

A hash lane's job has two halves: the **read** (the disk wait) and the **hash** (the CPU work). The old worker ran them strictly in turn — read a chunk, wait, hash the chunk, read the next, wait — so every lane alternated between "waiting on the disk" and "chewing bytes", and each wait was dead time for the CPU. Three mechanisms overlap the two halves now:

| Mechanism | Where it applies | What overlaps what |
| --- | --- | --- |
| The one-chunk read-ahead loop | The full SHA-256 (native, WASM and plain paths) and the fast xxHash64 tier | While the hasher chews the CURRENT chunk, the NEXT chunk's read is already in flight — the lane's disk wait hides inside its hash work. The memory cost is exactly one extra chunk per lane (constant, never proportional to the file size). |
| The parallel window reads | The quick checksum's head/middle/tail windows (the CPU lanes and the GPU staging) | The three sampled windows read **concurrently** — one IO wait instead of three sequential ones. |
| The parallel pair reads | The byte-verification stage | Both members of a compared pair read **concurrently** — the pair's two IO waits overlap. |
| The enumeration-overlap scheduler | The whole walk | The quick checksums of size-colliding candidates run WHILE the walk still enumerates — see [the enumeration-overlap scheduler](#the-enumeration-overlap-scheduler) above. |

With the auto governor ramping several lanes and each lane reading ahead, a scan's disk and CPU utilization stop alternating and start stacking — the practical win on a cold cache is a faster wall clock, and on a warm cache the digest cache already answered everything (the row says so). The scan card measures the result live: the **Read rate** row names the bytes the hash and verify stages read in the last second, and the **performance graphs row** draws five one-minute sparklines — the **Item rate** chart (the active stage's items per second), the **Read rate** chart (the bytes read per second), the **Lane allocation** chart (the live worker-lane count), the **GPU dispatches** chart (the accelerator's served jobs per second) and the **Cache served** chart (the digest-memo hits served per second) — one bar per second; the warm-up ramp, the steady plateau and the big-file dips are visible as a shape, not as numbers to subtract in your head.

## Why scans stay fast while counters tick

The live figures a scan produces (files seen, the stage done/total pairs, the byte counters, the throughput rate) update **8–10 times a second** — but they never touch React state. The scan runner writes them to an external store, and only the surfaces that display live numbers subscribe to it: the scan card, the status-bar chips and the output-panel phase label re-render on every tick, while the menu bar, the sidebar, the results view and every dialog stand completely still for the whole run. Stage *transitions* (the phase flips and the group counts) still ride the application state — they are rare, and they gate UI locks. The same discipline keeps the log window cheap: the ring buffer's count reads an O(1) accessor, never the materialized window.

## The digest algorithms

The quick-hash algorithm is a **prefilter** choice — the confirming full digest stays SHA-256 regardless of the pick (the recovery-manifest integrity contract never changes), so every option is legitimate for dedup work: what differs is the cost per byte and how often the quick stage lets a false pair through to the (always correct) confirming stage. Eight algorithms ship in the picker (Settings ▸ Performance ▸ Quick-hash algorithm); selecting one immediately renders its pros and cons in the row's subheader — the same facts this table carries:

| Algorithm | Bits | Speed class | Time cost | Commonality | Pros | Cons | Recommendation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **xxHash64** | 64 | Fastest common | Sub-microsecond per block — several GB/s in the WASM build | Very common (LZ4, zstd, databases) | The fastest widely-deployed option; 64-bit digests keep quick-stage collisions rare; the fast intermediate tier uses it too | Non-cryptographic; not the confirming digest | For huge trees (100k+ files) where the conservative pass is too slow |
| **xxHash32** | 32 | Fastest small digest | The cheapest per-block cost of the family — a hair under xxHash64 | Common (older LZ4-era checksums) | The lowest CPU cost per file; still several GB/s | 32-bit digests collide noticeably more on very large sets; non-cryptographic | For maximum throughput on enormous trees of small files |
| **xxHash3 (XXH3-64)** | 64 | Fastest modern | Beats xxHash64 on most inputs in the WASM build | Growing (xxHash's successor) | The xxHash successor — faster on most inputs; vectorized in the WASM build | Newer — less universally deployed than xxHash64; non-cryptographic | For huge trees that want the newest non-cryptographic engine |
| **CRC-32** | 32 | Fastest checksum | The cheapest of all — a table-driven pass | Ubiquitous (ZIP, Ethernet, PNG) | The lowest cost of the whole list; the most recognized checksum in computing | 32-bit digests collide often on large sets; a transmission checksum, not a hash | Only as a coarse prefilter over enormous trees — every candidate still confirms under SHA-256 |
| **MD5** | 128 | Fast legacy crypto | Fast — but modern CPUs do SHA-256 natively, which usually wins | Extremely common (file checksums, artifact mirrors) | 128-bit digests — collisions rare in personal dedup; the most familiar checksum name | Cryptographically broken (chosen collisions exist); often slower than native SHA-256 | For compatibility with existing MD5 checksum lists |
| **SHA-1** | 160 | Legacy crypto | Slower than MD5; slower than native SHA-256 | Very common (Git, older certificates — both migrating away) | 160-bit digests; recognized everywhere | Cryptographically broken (the SHAttered collision); no native browser acceleration | For compatibility with existing SHA-1 checksum lists |
| **SHA-256** | 256 | Conservative | Native `crypto.subtle` under the limit, WASM-streamed beyond — GB/s on modern CPUs | The most common cryptographic hash today | Cryptographically sound; native hardware acceleration; the recovery-manifest contract uses it regardless | Slower than the xxHash family on huge trees; more than a prefilter needs | **Recommended (the default)** — and the verdict digest never changes with the setting |
| **BLAKE3** | 256 | Fastest modern crypto | The fastest cryptographic option — parallelizable tree hashing | Newer (the 2020 generation) — growing fast in modern toolchains | Cryptographically sound; fastest of the cryptographic list; tree-parallelizable | Newer — less universal than SHA-256; a heavier first-hash WASM spin-up | For cryptographic confidence at non-cryptographic speed |

```{mermaid}
flowchart LR
  A[The eight quick algorithms] --> B{Quick-stage collision?}
  B -- no --> D[Not a duplicate — the pipeline ends here]
  B -- yes --> C[The confirming SHA-256 full digest]
  C --> E{Digest collision?}
  E -- no --> D
  E -- yes --> F[An exact duplicate — regardless of the quick pick]
  style F fill:#059669,color:#fff
  style C fill:#10b981,color:#fff
```

Whichever algorithm the quick stage runs, the same three-window sample applies — the read volume per stage makes the trade concrete. For a 1 MB file the quick stage samples at most 192 KB (three 64 KB windows), the full digest reads all 1 MB, and the optional byte verification reads every member fully once more:

```{mermaid}
xychart-beta
    title "Bytes read per stage for one 1 MB file (KB)"
    x-axis ["Quick sample", "Full SHA-256", "Byte verification"]
    y-axis "KB read" 0 --> 1100
    bar [192, 1024, 1024]
```

## Virtualized table

The results table is a custom windowed renderer: rows are absolutely positioned inside a spacer whose height equals `rowCount × rowHeight`, and only the visible window plus overscan exists in the DOM. Scrolling re-renders through `requestAnimationFrame` and recycles row elements; unchanged rows skip repainting via a stable row key. Roughly thirty DOM nodes stay alive regardless of the result count. The results filter settles at typing cadence — the query refilters 150 ms after the last keystroke instead of on every key — so fast typing never thrashes the windowed renderer.

## Chunked scanning

Enumeration walks directory handles with an explicit stack (no recursion limits), collects metadata with bounded concurrency (never more than a few dozen in-flight reads), and yields to the browser between batches. The batch size is configurable in Settings → Performance (500–10,000 records per frame).

## The shared worker pool

One worker pool and one File-resolution cache span every scan stage — one spin-up per scan, not one per stage. Hashing runs in a fixed pool of module workers (auto-sized to your CPU, or set explicitly): the worker is a real ES module (`new Worker(new URL("./hash-worker.worker.ts", import.meta.url), { type: "module" })`), so TypeScript checks the whole worker source and the digest cores live once in `worker-core.ts`. Jobs dispatch to the **least-loaded lane** (fewest pending jobs, then fewest queued bytes), so one giant digest never attracts the whole stage's queue behind it. Large files stream in 8 MB chunks, so multi-gigabyte files never buffer whole in memory.

## The staged digests

The quick checksum samples the head 64 KB, the middle 64 KB band and the tail 64 KB (files over three windows) under whichever of the eight registered algorithms Settings ▸ Performance names — enough of the file that head-and-tail collisions with different middles drop out before the expensive pass, at a fraction of the read cost. Quick candidates hash largest-first, so the heavy items surface progress sooner. With the fast intermediate tier on (Settings → Performance), quick-colliding candidates hash fully under xxHash64 (WASM) and only xxHash64-identical sets reach the confirming SHA-256 — huge trees skip most of the full-hash pass while the SHA-256 stays the verdict digest.

## The liveness watchdog and the digest memo

Every job reports **liveness**, not elapsed time: the worker posts a `Start` ping the moment it begins a job and a `Progress` ping per completed 8 MB chunk, and the pool's watchdog resets on every ping. A job is abandoned **only** after a full two minutes of **zero** progress — a multi-gigabyte digest on a slow disk keeps its lane alive for as long as it keeps reading and can never time out for being big or slow, while a genuinely wedged lane (a silently hung network share) settles its in-flight job as a logged failure, gets respawned, and its queued jobs are requeued onto fresh lanes once. Jobs waiting in a lane's queue carry no wall clock at all: they expire only when their whole lane goes silent for eight minutes, so a small file queued behind a giant digest survives the entire wait. The shared FileCache also carries a cross-root digest memo keyed on name + size + mtime — the same file granted under two roots (a mirrored library scanned once over both roots) hashes once, not twice.

## The persistent digest cache

The checksums and SHA-256 digests a scan computes are worth remembering: a re-scan of an unchanged tree should not re-read the bytes it already proved. Every digest the pipeline stores — the sampled quick checksum, the fast xxHash64 tier, the confirming full SHA-256 — also lands in a persistent dictionary in IndexedDB, keyed by the file's display path. The next scan loads the dictionary while the tree enumerates, and before the first hashing stage runs, every enumerated file whose dictionary entry still validates gets its cached digests stamped into the scan's memo — the stage consults the memo first, skips the read and the hash, and the statistics card reports what it served.

```{mermaid}
flowchart TD
  S[Scan start] --> E[Enumerate the tree<br/>walk + filters]
  S -. in parallel .-> L[Load the digest dictionary<br/>one getAll, bounded at 250,000 paths]
  E --> V{Each file validates<br/>against its entry?}
  L --> V
  V -->|same path, size and mtime| M[Seed the in-scan memo<br/>the stage skips the read]
  V -- changed or absent --> H[Hash the real bytes]
  M --> CAP
  H --> CAP[The capture sink<br/>merges every computed digest<br/>into the pending batch]
  CAP -. every 4,000 entries .-> FLUSH[Mid-scan batched persist<br/>a crash keeps what already hashed]
  CAP -. scan end .-> FLUSH
  FLUSH --> SWEEP{Over 250,000 paths?}
  SWEEP -- yes --> EV[Evict the oldest first<br/>the WrittenAt index walk]
  SWEEP -- no --> D[The dictionary serves the next scan]
  style M fill:#059669,color:#fff
  style FLUSH fill:#2563eb,color:#fff
```

The validation contract — the dictionary never serves a digest to a file that was replaced:

| Field | Serves only when | Why |
| --- | --- | --- |
| Path | The display path matches the entry's key (the root's name rides the path; two granted roots never share a name). | The dictionary is keyed the way a user thinks about a file: *the same file in the same place*. |
| Size | The entry's recorded size equals the current size. | A replaced file with a different length never reuses the old digests. |
| Mtime | The entry's recorded mtime equals the current mtime (millisecond timestamps). | An edit, a re-save or a copy-with-new-timestamp invalidates the entry. |
| Disk path | When **both** the entry and the current root know an absolute path, they must match. | Inside the desktop shell two same-named folders from different locations are different trees; a plain browser grant knows no disk path and falls back to path + size + mtime. |
| Quick algorithm | A cached quick checksum serves only a scan running the **same** algorithm it was computed under. | Switching quick algorithms never mixes digests; the confirming SHA-256 is algorithm-independent. |

The contract's honest limit: a file **replaced by another file with the same path, the same size AND the same millisecond timestamp** would still validate — the same pathological case that fools any size-and-timestamp quick check (rsync's `--size-only` cousin). The byte-verification stage never consumes the dictionary, so a verification run always reads real bytes; clearing the dictionary from **Settings ▸ Performance ▸ Persistent digest cache** makes the next scan prove everything from disk again. The dictionary is bounded at 250,000 remembered paths and evicts the oldest first; a store that refuses writes (private browsing, a blocked upgrade) degrades to the in-scan memo with a logged warning and never breaks the scan.

## Measuring on your hardware

There is no synthetic mode in this release; scale behaves like the real disk it reads. Memory is the practical ceiling: at roughly 300 bytes per indexed file, a million files need on the order of 300 MB — scan defaults (size bounds, excludes, includes, skip hidden) trim what is indexed at all, and the enumeration yields to the event loop in batches so the UI stays responsive. An interrupted scan does not waste the walk: the enumerated tree checkpoints to IndexedDB and resumes from the sidebar offer (while its roots stay reachable) without re-reading the folders.
