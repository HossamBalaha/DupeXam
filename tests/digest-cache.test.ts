/** The persistent digest cache suites: the dictionary contract (a remembered digest serves a path only while its size, mtime and — when both sides know one — the root's disk path still match), the seed (the memo accepts a cached digest set only under the same quick algorithm; a changed file serves nothing), the capture merge (a fresh digest keeps the baseline's same-identity siblings and drops them when the file changed; a null digest never lands), and the round-trip (what one scan captured seeds the next scan's memo without a hash). The IndexedDB-bound paths (the baseline getAll, the batched puts, the eviction sweep) are browser-only — the node suite exercises the pure half and the flush's graceful degradation. */
import { describe, expect, it } from "vitest";
import { BuildDigestKey, DigestEntryMatches, RootPathOf, SeedFileCacheFromEntries, CreateDigestCapture, type DigestCacheEntry } from "@/lib/dupexam/digest-cache";
import { FileCache, QuickSampleBytes } from "@/lib/dupexam/pipeline";
import type { FileRecord, ScanRoot } from "@/lib/dupexam/types";
import type { GrantedRoot } from "@/lib/dupexam/fs-compat";

/** One minimal record (the identity fields the dictionary keys and validates on). */
function MakeRecord(path: string, size: number, mtime: number, rootIdx = 0): FileRecord {
  return { Path: path, Name: path.slice(path.lastIndexOf("/") + 1), Ext: "", Size: size, Mtime: mtime, RootIdx: rootIdx, QuickHash: null, FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

/** One minimal root carrying only the disk path the hardening reads. */
function MakeRoot(osPath: string | null): ScanRoot {
  return { Name: "root", Handle: null, Mode: "fsapi", Granted: { OsPath: osPath } as unknown as GrantedRoot, FileCount: -1, Synthetic: false, Seed: 0 };
}

/** One dictionary entry. */
function MakeEntry(path: string, size: number, mtime: number, over: Partial<DigestCacheEntry> = {}): DigestCacheEntry {
  return { Key: path, Size: size, Mtime: mtime, RootPath: null, Quick: "quick-old", QuickAlgo: "sha256", Fast: null, Full: null, WrittenAt: 1, ...over };
}

describe("The digest dictionary key", () => {
  it("keys on the display path alone", () => {
    const record = MakeRecord("photos/2024/a.jpg", 100, 200);
    expect(BuildDigestKey(record)).toBe("photos/2024/a.jpg");
  });
});

describe("The digest validation contract", () => {
  it("serves a same size, mtime and disk path", () => {
    const record = MakeRecord("photos/a.jpg", 100, 200);
    const entry = MakeEntry("photos/a.jpg", 100, 200, { RootPath: "/data/photos" });
    expect(DigestEntryMatches(entry, record, "/data/photos")).toBe(true);
  });
  it("refuses a changed size", () => {
    const record = MakeRecord("photos/a.jpg", 101, 200);
    const entry = MakeEntry("photos/a.jpg", 100, 200);
    expect(DigestEntryMatches(entry, record, null)).toBe(false);
  });
  it("refuses a changed mtime", () => {
    const record = MakeRecord("photos/a.jpg", 100, 201);
    const entry = MakeEntry("photos/a.jpg", 100, 200);
    expect(DigestEntryMatches(entry, record, null)).toBe(false);
  });
  it("refuses a different disk path when both sides know one", () => {
    const record = MakeRecord("photos/a.jpg", 100, 200);
    const entry = MakeEntry("photos/a.jpg", 100, 200, { RootPath: "/old/photos" });
    expect(DigestEntryMatches(entry, record, "/new/photos")).toBe(false);
  });
  it("serves a browser grant (one side without a disk path) on the name + size + mtime contract alone", () => {
    const record = MakeRecord("photos/a.jpg", 100, 200);
    const entry = MakeEntry("photos/a.jpg", 100, 200, { RootPath: "/old/photos" });
    expect(DigestEntryMatches(entry, record, null)).toBe(true);
    expect(DigestEntryMatches(MakeEntry("photos/a.jpg", 100, 200), record, "/new/photos")).toBe(true);
  });
  it("reads the root's disk path through the grant", () => {
    const roots = [MakeRoot("/data/photos")];
    expect(RootPathOf(roots, MakeRecord("photos/a.jpg", 1, 2, 0))).toBe("/data/photos");
    expect(RootPathOf(roots, MakeRecord("photos/a.jpg", 1, 2, 1))).toBe(null);
  });
});

describe("The seed", () => {
  it("serves every cached kind to the in-scan memo and accounts the saved bytes", () => {
    const cache = new FileCache();
    const record = MakeRecord("photos/a.jpg", 1024 * 1024, 500);
    const roots = [MakeRoot(null)];
    const baseline = new Map([[BuildDigestKey(record), MakeEntry(BuildDigestKey(record), record.Size, record.Mtime, { Quick: "q", QuickAlgo: "sha256", Fast: "f", Full: "s" })]]);
    const stats = SeedFileCacheFromEntries(cache, [record], roots, baseline, "sha256");
    expect(cache.RecallMemo(record, "Quick")).toBe("q");
    expect(cache.RecallMemo(record, "Fast")).toBe("f");
    expect(cache.RecallMemo(record, "Full")).toBe("s");
    expect(stats.Files).toBe(1);
    expect(stats.Quick).toBe(1);
    expect(stats.Fast).toBe(1);
    expect(stats.Full).toBe(1);
    expect(stats.SavedBytes).toBe(QuickSampleBytes(record.Size) + record.Size + record.Size);
  });
  it("serves the cached quick checksum only under the same algorithm", () => {
    const cache = new FileCache();
    const record = MakeRecord("photos/a.jpg", 10, 50);
    const roots = [MakeRoot(null)];
    const baseline = new Map([[BuildDigestKey(record), MakeEntry(BuildDigestKey(record), record.Size, record.Mtime, { Quick: "q", QuickAlgo: "sha256", Fast: null, Full: "s" })]]);
    const stats = SeedFileCacheFromEntries(cache, [record], roots, baseline, "xxhash64");
    expect(cache.RecallMemo(record, "Quick")).toBe(null);
    expect(cache.RecallMemo(record, "Full")).toBe("s");
    expect(stats.Quick).toBe(0);
    expect(stats.Full).toBe(1);
  });
  it("serves nothing to a changed file", () => {
    const cache = new FileCache();
    const record = MakeRecord("photos/a.jpg", 100, 200);
    const roots = [MakeRoot(null)];
    const stale = new Map([[BuildDigestKey(record), MakeEntry(BuildDigestKey(record), 100, 199)]]);
    expect(SeedFileCacheFromEntries(cache, [record], roots, stale, "sha256").Files).toBe(0);
    expect(cache.RecallMemo(record, "Quick")).toBe(null);
  });
  it("seeds the memo across root indices of the same key (the dictionary ignores the scan's root numbering)", () => {
    const cache = new FileCache();
    const record = MakeRecord("photos/a.jpg", 100, 200, 3);
    const roots = [MakeRoot(null), MakeRoot(null), MakeRoot(null), MakeRoot(null)];
    const baseline = new Map([[BuildDigestKey(record), MakeEntry(BuildDigestKey(record), record.Size, record.Mtime, { Quick: "q", QuickAlgo: "sha256" })]]);
    SeedFileCacheFromEntries(cache, [record], roots, baseline, "sha256");
    expect(cache.RecallMemo(record, "Quick")).toBe("q");
  });
});

describe("The capture merge", () => {
  it("stamps the fresh digest and keeps the baseline's same-identity siblings", () => {
    const record = MakeRecord("photos/a.jpg", 100, 200);
    const roots = [MakeRoot("/data/photos")];
    const baseline = new Map([[BuildDigestKey(record), MakeEntry(BuildDigestKey(record), 100, 200, { Quick: "q-old", QuickAlgo: "sha256", Fast: "f-old", Full: "s-old" })]]);
    const capture = CreateDigestCapture(baseline, roots, "sha256");
    capture.Sink(record, "Quick", "q-new");
    const snapshot = capture.Snapshot();
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0].Quick).toBe("q-new");
    expect(snapshot[0].QuickAlgo).toBe("sha256");
    expect(snapshot[0].Fast).toBe("f-old");
    expect(snapshot[0].Full).toBe("s-old");
    expect(snapshot[0].RootPath).toBe("/data/photos");
  });
  it("drops the baseline siblings when the file changed", () => {
    const record = MakeRecord("photos/a.jpg", 101, 200);
    const roots = [MakeRoot(null)];
    const baseline = new Map([[BuildDigestKey(record), MakeEntry(BuildDigestKey(record), 100, 200, { Quick: "q-old", Fast: "f-old", Full: "s-old" })]]);
    const capture = CreateDigestCapture(baseline, roots, "sha256");
    capture.Sink(record, "Quick", "q-new");
    const snapshot = capture.Snapshot();
    expect(snapshot[0].Quick).toBe("q-new");
    expect(snapshot[0].Fast).toBe(null);
    expect(snapshot[0].Full).toBe(null);
  });
  it("restamps the quick algorithm on a fresh quick digest", () => {
    const record = MakeRecord("photos/a.jpg", 100, 200);
    const roots = [MakeRoot(null)];
    const baseline = new Map([[BuildDigestKey(record), MakeEntry(BuildDigestKey(record), 100, 200, { Quick: "q-old", QuickAlgo: "sha256" })]]);
    const capture = CreateDigestCapture(baseline, roots, "xxhash64");
    capture.Sink(record, "Quick", "q-new");
    expect(capture.Snapshot()[0].QuickAlgo).toBe("xxhash64");
  });
  it("never lands a null digest (a hash failure is not remembered)", () => {
    const record = MakeRecord("photos/a.jpg", 100, 200);
    const capture = CreateDigestCapture(new Map(), [MakeRoot(null)], "sha256");
    capture.Sink(record, "Quick", null);
    expect(capture.Snapshot()).toHaveLength(0);
  });
  it("merges a second kind into the same pending entry", () => {
    const record = MakeRecord("photos/a.jpg", 100, 200);
    const capture = CreateDigestCapture(new Map(), [MakeRoot(null)], "sha256");
    capture.Sink(record, "Quick", "q");
    capture.Sink(record, "Full", "s");
    const snapshot = capture.Snapshot();
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0].Quick).toBe("q");
    expect(snapshot[0].Full).toBe("s");
  });
});

describe("The capture round-trip (one scan's digests seed the next scan)", () => {
  it("seeds a fresh memo from the captured entries without a re-hash", () => {
    const record = MakeRecord("photos/a.jpg", 4096, 700);
    const roots = [MakeRoot(null)];
    const capture = CreateDigestCapture(new Map(), roots, "sha256");
    capture.Sink(record, "Quick", "q");
    capture.Sink(record, "Full", "s");
    const persisted = new Map(capture.Snapshot().map((entry) => [entry.Key, entry]));
    const nextCache = new FileCache();
    const nextRecord = MakeRecord(record.Path, record.Size, record.Mtime);
    const stats = SeedFileCacheFromEntries(nextCache, [nextRecord], roots, persisted, "sha256");
    expect(stats.Quick).toBe(1);
    expect(stats.Full).toBe(1);
    expect(nextCache.RecallMemo(nextRecord, "Quick")).toBe("q");
    expect(nextCache.RecallMemo(nextRecord, "Full")).toBe("s");
  });
  it("serves the next scan nothing after the file changed", () => {
    const record = MakeRecord("photos/a.jpg", 4096, 700);
    const roots = [MakeRoot(null)];
    const capture = CreateDigestCapture(new Map(), roots, "sha256");
    capture.Sink(record, "Quick", "q");
    const persisted = new Map(capture.Snapshot().map((entry) => [entry.Key, entry]));
    const nextCache = new FileCache();
    const changedRecord = MakeRecord(record.Path, 5000, 800);
    expect(SeedFileCacheFromEntries(nextCache, [changedRecord], roots, persisted, "sha256").Files).toBe(0);
    expect(nextCache.RecallMemo(changedRecord, "Quick")).toBe(null);
  });
});

describe("The flush degradation (a store that refuses writes never breaks the scan)", () => {
  it("settles without throwing in an environment without IndexedDB and latches off", async () => {
    const record = MakeRecord("photos/a.jpg", 100, 200);
    const capture = CreateDigestCapture(new Map(), [MakeRoot(null)], "sha256");
    capture.Sink(record, "Quick", "q");
    await expect(capture.Flush()).resolves.toBeUndefined();
    const second = MakeRecord("photos/b.jpg", 100, 200);
    capture.Sink(second, "Quick", "q2");
    expect(capture.Snapshot()).toHaveLength(0);
  });
  it("flushes an empty buffer without touching the store", async () => {
    const capture = CreateDigestCapture(new Map(), [MakeRoot(null)], "sha256");
    await expect(capture.Flush()).resolves.toBeUndefined();
  });
});
