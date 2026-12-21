/** The persistent digest cache — the cross-session checksum/SHA dictionary. Every digest a scan computes (the sampled quick checksum, the fast xxHash64 tier, the confirming full SHA-256) lands in the IndexedDB "Digests" store keyed by the file's display path, and the NEXT scan over the same tree reuses any digest whose file still validates — the same path, the same size AND the same mtime (plus the root's absolute disk path whenever the desktop shell knows it). A path whose size or timestamp moved re-hashes as if never cached, and the fresh digest overwrites the stale entry; the byte-verification stage never consumes the cache, so the anti-false-positive stage still reads real bytes. The store is bounded (an oldest-first eviction sweep runs when it crosses the entry cap) and one switch in Settings ▸ Performance turns the whole dictionary off. */
import type { FileRecord, ScanRoot } from "./types";
import type { FileCache } from "./pipeline";
import { QuickSampleBytes } from "./pipeline";
import { AllRecords, PutRecordBatch, CountRecords, DeleteOldestByIndex, ClearStore } from "./storage";
import { Logger } from "./logger";

/** One remembered digest set for one path (the dictionary entry — the Key IS the file's display path, rootName/relative/name.ext). */
export interface DigestCacheEntry {
  /** The dictionary key: the file's display path (rootName/relative/name.ext) — stable across sessions for the same granted folder name. */
  Key: string;
  /** The size the digests were computed over (the validation half — a replaced file with a different size never reuses them). */
  Size: number;
  /** The mtime the digests were computed over (the other validation half — same path + same size + same mtime = the same bytes for every practical purpose). */
  Mtime: number;
  /** The root's absolute disk path when the shell knows it (the desktop hardening — two same-named folders from different locations never share digests); null in the plain browser. */
  RootPath: string | null;
  /** The sampled quick checksum (head/middle/tail 64 KB, size-salted) under the recorded QuickAlgo — null when this path never earned one. */
  Quick: string | null;
  /** The quick algorithm that produced the Quick digest (one of the eight registered ids — a cached checksum never serves a scan running a different algorithm). */
  QuickAlgo: string;
  /** The full-file xxHash64 fast-tier digest — null when the tier never ran. */
  Fast: string | null;
  /** The confirming full SHA-256 — null until the full stage hashed this path. */
  Full: string | null;
  /** The last write timestamp (the oldest-first eviction sweep walks this index). */
  WrittenAt: number;
}

/** The entry cap: the store never holds more remembered paths than this (a 250,000-path working set — one entry per remembered file path); crossing it fires the oldest-first sweep. */
export const DIGEST_CACHE_MAX_ENTRIES = 250000;

/** The mid-scan flush threshold: a buffered digest batch this size persists mid-scan, so a crash on a huge tree keeps everything hashed before it. */
const DIGEST_FLUSH_EVERY = 4000;

/** The dictionary key for one record — the display path alone (the root's NAME rides it; two granted roots never share a name, and the RootPath hardening covers the cross-session same-name case when the shell knows paths). */
export function BuildDigestKey(record: FileRecord): string {
  return record.Path;
}

/** The root's absolute disk path for one record when the shell knows it (null in the plain browser — the FS-API handle is opaque by design). */
export function RootPathOf(roots: ScanRoot[], record: FileRecord): string | null {
  return roots[record.RootIdx]?.Granted?.OsPath ?? null;
}

/** The validation contract: a cached digest set serves a record ONLY when the path still names the same bytes — the size and the mtime must match exactly, and when BOTH the entry and the current root carry an absolute disk path those must match too (two same-named folders from different locations are different trees). A miss re-hashes the file and overwrites the stale entry. */
export function DigestEntryMatches(entry: DigestCacheEntry, record: FileRecord, rootPath: string | null): boolean {
  // The size gate.
  if (entry.Size !== record.Size) {
    return false;
  }
  // The mtime gate.
  if (entry.Mtime !== record.Mtime) {
    return false;
  }
  // The disk-path hardening (only when both sides know one — the browser grant falls back to the name+size+mtime contract above).
  if (entry.RootPath !== null && rootPath !== null && entry.RootPath !== rootPath) {
    return false;
  }
  return true;
}

/** The seed statistics (what the scan skipped — the statistics card and the completion toast narrate them). */
export interface DigestSeedStats {
  /** The files that reused at least one cached digest. */
  Files: number;
  /** The quick checksums served from the cache. */
  Quick: number;
  /** The fast digests served from the cache. */
  Fast: number;
  /** The full SHA-256 digests served from the cache. */
  Full: number;
  /** The estimated bytes never read (a quick hit saves the sampled windows; a fast or full hit saves the whole file). */
  SavedBytes: number;
}

/** Seed one scan's FileCache memo from the persistent dictionary BEFORE the hashing stages run: every record whose entry validates gets its cached digests stamped into the in-scan memo, so the stages consult their memo FIRST and skip the read+hash entirely. The quick checksum serves only a scan running the SAME algorithm the entry recorded. Returns what the scan reused. */
export function SeedFileCacheFromEntries(cache: FileCache, files: FileRecord[], roots: ScanRoot[], baseline: Map<string, DigestCacheEntry>, quickAlgo: string): DigestSeedStats {
  // The running statistics.
  const stats: DigestSeedStats = { Files: 0, Quick: 0, Fast: 0, Full: 0, SavedBytes: 0 };
  files.forEach((record) => {
    // The entry lookup (the display-path dictionary).
    const entry = baseline.get(BuildDigestKey(record));
    if (!entry) {
      return;
    }
    // The validation gate (the path must still name the same bytes).
    if (!DigestEntryMatches(entry, record, RootPathOf(roots, record))) {
      return;
    }
    // The kinds served (the quick one only under the same algorithm).
    let served = false;
    if (entry.Quick !== null && entry.QuickAlgo === quickAlgo) {
      cache.StoreMemo(record, "Quick", entry.Quick);
      stats.Quick += 1;
      stats.SavedBytes += QuickSampleBytes(record.Size);
      served = true;
    }
    if (entry.Fast !== null) {
      cache.StoreMemo(record, "Fast", entry.Fast);
      stats.Fast += 1;
      stats.SavedBytes += record.Size;
      served = true;
    }
    if (entry.Full !== null) {
      cache.StoreMemo(record, "Full", entry.Full);
      stats.Full += 1;
      stats.SavedBytes += record.Size;
      served = true;
    }
    if (served) {
      stats.Files += 1;
    }
  });
  return stats;
}

/** The capture handle (attached to the FileCache sink): every digest the scan computes merges into the pending dictionary (a same-path re-hash overwrites the stale entry) and persists in bounded batches — mid-scan at the flush threshold, then once at the end. */
export interface DigestCapture {
  /** The sink the FileCache calls for every stored digest (null digests — hash failures — never persist). */
  Sink(record: FileRecord, kind: "Quick" | "Fast" | "Full", digest: string | null): void;
  /** The final flush (persists everything still buffered and runs the eviction sweep). */
  Flush(): Promise<void>;
  /** The pending-batch view (the test suite asserts the merge contract; the scan runner never calls it). */
  Snapshot(): DigestCacheEntry[];
}

/** Create the capture over one baseline and one scan's roots (the hydrated dictionary — a fresh digest merges with the entry's older siblings, so a path that only quick-hashed last scan keeps its cached Full while gaining this scan's fresh digest; the quickAlgo stamps every Quick this scan writes). */
export function CreateDigestCapture(baseline: Map<string, DigestCacheEntry>, roots: ScanRoot[], quickAlgo: string): DigestCapture {
  // The pending batch (path → the merged entry awaiting the next flush).
  const pending = new Map<string, DigestCacheEntry>();
  // The in-flight flush guard (a mid-scan flush and the final flush never interleave their batches) — tracked as the PROMISE so Flush() can chain it instead of polling the boolean.
  let flushing = false;
  let inFlightFlush: Promise<void> | null = null;
  // The one-shot failure latch (a store that failed once this scan stops retrying every 4000 entries — the cache degrades to memo-only without a warning storm).
  let broken = false;
  // The buffered-batch write (one transaction; the sweep follows).
  const writeBatch = async (batch: DigestCacheEntry[]): Promise<void> => {
    try {
      await PutRecordBatch("Digests", batch);
      // The overflow sweep (the cap crossed — the oldest entries leave first; the amortized contract keeps the sweep rare on a working set under the cap).
      const total = await CountRecords("Digests");
      const overflow = total - DIGEST_CACHE_MAX_ENTRIES;
      if (overflow > 0) {
        const evicted = await DeleteOldestByIndex("Digests", "WrittenAt", overflow);
        if (evicted > 0) {
          Logger.Info("The digest cache was trimmed", `${evicted} oldest entries evicted (${DIGEST_CACHE_MAX_ENTRIES.toLocaleString()} kept)`);
        }
      }
    } catch (error) {
      // The store rejected the write (quota, a blocked upgrade, a private-browsing mode) — the scan continues memo-only and the failure names itself once.
      broken = true;
      Logger.Warn("The persistent digest cache refused a write — this scan keeps its digests in memory only", String((error as Error)?.message ?? error));
    }
  };
  // The tracked mid-scan flush (the promise lands on inFlightFlush so the final Flush chains it — the boolean alone forced the old polling loop).
  const trackedFlush = (batch: DigestCacheEntry[]): Promise<void> => {
    flushing = true;
    const promise = writeBatch(batch).finally(() => {
      flushing = false;
      inFlightFlush = null;
    });
    inFlightFlush = promise;
    return promise;
  };
  return {
    Sink(record: FileRecord, kind: "Quick" | "Fast" | "Full", digest: string | null): void {
      // The failure/null gates (a hash failure is never remembered — a vanished file's digests die with the entry's overwrite or the sweep).
      if (digest === null || broken) {
        return;
      }
      // The merge basis: this batch's own entry first, then the baseline sibling (the other kinds this path earned before — only when the identity still matches).
      const key = BuildDigestKey(record);
      const previous = pending.get(key) ?? baseline.get(key) ?? null;
      // The root-path hardening on the merge basis (a same path + size + mtime twin under a DIFFERENT granted root must never adopt this entry's digests; a legacy null path stays permissive).
      const rootPathNow = RootPathOf(roots, record);
      const sameFile = previous !== null && previous.Size === record.Size && previous.Mtime === record.Mtime && (previous.RootPath === null || rootPathNow === null || previous.RootPath === rootPathNow);
      const entry: DigestCacheEntry = {
        Key: key,
        Size: record.Size,
        Mtime: record.Mtime,
        RootPath: rootPathNow,
        Quick: kind === "Quick" ? digest : sameFile ? previous!.Quick : null,
        QuickAlgo: kind === "Quick" ? quickAlgo : sameFile ? previous!.QuickAlgo : "",
        Fast: kind === "Fast" ? digest : sameFile ? previous!.Fast : null,
        Full: kind === "Full" ? digest : sameFile ? previous!.Full : null,
        WrittenAt: Date.now(),
      };
      pending.set(entry.Key, entry);
      // The mid-scan flush (the threshold crossed and no flush in flight — the batch leaves in the background; the sink never awaits).
      if (pending.size >= DIGEST_FLUSH_EVERY && !flushing && !broken) {
        const batch = [...pending.values()];
        pending.clear();
        void trackedFlush(batch);
      }
    },
    Snapshot(): DigestCacheEntry[] {
      // The buffered-batch view (a copy — the caller never mutates the capture's state).
      return [...pending.values()];
    },
    async Flush(): Promise<void> {
      // The failure latch (nothing more to write).
      if (broken) {
        return;
      }
      // The drain (the in-flight mid-scan flush CHAINS its completion promise — the old 25 ms polling loop spun the microtask queue while a slow disk write held the flag, and a write that settled between polls doubled the final batch; the chained promise settles exactly when the in-flight write does).
      if (inFlightFlush) {
        await inFlightFlush.catch(() => undefined);
      }
      // The final batch.
      const batch = [...pending.values()];
      pending.clear();
      if (!batch.length) {
        return;
      }
      await writeBatch(batch);
    },
  };
}

/** Load the whole dictionary (one getAll — a single IndexedDB pass; the store is bounded, so the baseline never outgrows the cap). Null when the store is unavailable — the scan runs memo-only. */
export async function LoadDigestCacheBaseline(): Promise<Map<string, DigestCacheEntry> | null> {
  try {
    const entries = await AllRecords<DigestCacheEntry>("Digests");
    const baseline = new Map<string, DigestCacheEntry>();
    entries.forEach((entry) => {
      // The shape gate (a malformed record never enters the baseline). WrittenAt is REQUIRED: the oldest-first eviction sweep walks the WrittenAt index, so an entry without it would enter the baseline yet stay invisible to the sweep forever — an un-evictable record.
      if (entry && typeof entry.Key === "string" && typeof entry.Size === "number" && typeof entry.Mtime === "number" && typeof entry.WrittenAt === "number") {
        baseline.set(entry.Key, entry);
      }
    });
    return baseline;
  } catch {
    // Persistence unavailable (a blocked upgrade, a private-browsing mode) — the cache degrades to the in-scan memo only.
    return null;
  }
}

/** The digest-cache entry count (the settings dialog's stats line). Zero when the store is unavailable. */
export async function DigestCacheEntryCount(): Promise<number> {
  try {
    return await CountRecords("Digests");
  } catch {
    return 0;
  }
}

/** Clear the whole dictionary (the settings row's Clear button — a confirmation guards it because the next scan re-hashes everything it served). Returns the entry count that left (0 when the store was empty or unavailable). */
export async function ClearDigestCache(): Promise<number> {
  // The pre-clear count (the toast narrates what left).
  const before = await DigestCacheEntryCount();
  try {
    await ClearStore("Digests");
  } catch {
    return 0;
  }
  return before;
}
