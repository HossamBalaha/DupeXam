/** The feature tests for this release: the middle-sampled quick hash, the xxHash64 quick option, the transitive similar clustering, the content-weighted score with the configurable time horizon, the per-root includes, the filter-only re-run gate, the perceptual-similarity helper and the squarified treemap layout. */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { HashQuick, QuickSlices } from "@/lib/dupexam/worker-core";
import { SimilarAnalyzer, IsImageRecord } from "@/lib/dupexam/pipeline";
import { Scanner } from "@/lib/dupexam/scanner";
import { PerceptualSimilarity } from "@/lib/dupexam/utils";
import type { FileRecord, ScanCriteria } from "@/lib/dupexam/types";
import { IsFilterOnlyDiff } from "@/components/dupexam/ide-scan";
import { ToCsv } from "@/lib/dupexam/results";

/** The record fixture. */
function Record(path: string, size: number, mtime = 0): FileRecord {
  const name = path.split("/").pop() ?? path;
  return { Path: path, Name: name, Ext: name.slice(name.lastIndexOf(".")), Size: size, Mtime: mtime, RootIdx: 0, QuickHash: null, FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

/** The criteria fixture. */
function Criteria(patch: Partial<ScanCriteria> = {}): ScanCriteria {
  return { MinSize: "0 B", MaxSize: "", Exts: "", Exclude: "", Includes: "", SkipHidden: false, SkipZero: false, Similar: false, ScoreMin: 70, TimeHorizon: 180, VerifyBytes: false, ...patch };
}

/** A synthetic File over in-memory bytes (the worker core only reads .size/.slice). */
class MemoryFile extends File {
  private readonly data: Uint8Array;
  constructor(bytes: Uint8Array, name = "mem.bin", mtime = 0) {
    super([bytes as unknown as BlobPart], name, { lastModified: mtime, type: "application/octet-stream" });
    this.data = bytes;
  }
  get size(): number {
    return this.data.length;
  }
  slice(start?: number, end?: number): Blob {
    const from = start ?? 0;
    const to = Math.min(end ?? this.data.length, this.data.length);
    return new Blob([this.data.subarray(from, to) as unknown as BlobPart]);
  }
}

describe("the middle-sampled quick hash", () => {
  it("samples the middle 64 KB band for files over three windows (head+tail collisions with different middles now differ)", async () => {
    // Two 256 KB files: identical head + identical tail, DIFFERENT middle band.
    const a = new Uint8Array(256 * 1024).fill(0x41);
    const b = new Uint8Array(256 * 1024).fill(0x41);
    b.fill(0x42, 128 * 1024, 128 * 1024 + 64 * 1024);
    const digestA = await HashQuick(new MemoryFile(a), "sha256");
    const digestB = await HashQuick(new MemoryFile(b), "sha256");
    expect(digestA).not.toBe(digestB);
  });
  it("keeps head+tail-only sampling under three windows (a 100 KB file has no middle slice)", () => {
    const small = new MemoryFile(new Uint8Array(100 * 1024));
    const slices = QuickSlices(small as unknown as File);
    expect(slices.Middle).toBeNull();
    expect(slices.Tail).not.toBeNull();
  });
  it("salts the digest with the exact size (a different size never collides)", async () => {
    const a = await HashQuick(new MemoryFile(new Uint8Array(1000).fill(7)), "sha256");
    const b = await HashQuick(new MemoryFile(new Uint8Array(2000).fill(7)), "sha256");
    expect(a).not.toBe(b);
  });
  it("produces the plain SHA-256 of the sampled stream under the default algorithm", async () => {
    // The 10-byte file: salt + all bytes hashed once.
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const digest = await HashQuick(new MemoryFile(bytes), "sha256");
    const expected = createHash("sha256").update("10:").update(bytes).digest("hex");
    expect(digest).toBe(expected);
  });
  it("supports the xxHash64 quick option (a distinct, stable digest family)", async () => {
    const bytes = new Uint8Array(256 * 1024).fill(0x33);
    const a = await HashQuick(new MemoryFile(bytes), "xxhash64");
    const b = await HashQuick(new MemoryFile(bytes), "xxhash64");
    const c = await HashQuick(new MemoryFile(new Uint8Array(256 * 1024).fill(0x34)), "xxhash64");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toBe(await HashQuick(new MemoryFile(bytes), "sha256"));
  });
});

describe("the transitive similar clustering", () => {
  it("merges an A~B, B~C variant chain into ONE three-member group (not two separate pairs)", () => {
    const files = [Record("r/photo-final.jpg", 1000, 100), Record("r/photo-final-edited.jpg", 1000, 200), Record("r/photo-final-v2.jpg", 1000, 300)];
    // ScoreMin 0 pulls every pair; the names share the photo-final prefix.
    const groups = SimilarAnalyzer.Run(files, 0, 180);
    expect(groups.length).toBe(1);
    expect(groups[0].Members.length).toBe(3);
    expect(groups[0].Kind).toBe("Similar");
  });
  it("keeps disjoint pairs separate (no chain, two groups)", () => {
    const files = [Record("r/a.txt", 1000, 100), Record("r/a2.txt", 1000, 100), Record("r/z.doc", 2000, 100), Record("r/z2.doc", 2000, 100)];
    const groups = SimilarAnalyzer.Run(files, 0, 180);
    expect(groups.length).toBe(2);
    expect(groups.every((group) => group.Members.length === 2)).toBe(true);
  });
  it("estimates the wasted bytes as (members-1) × the smallest size", () => {
    const files = [Record("r/one.png", 500, 100), Record("r/one-copy.png", 600, 100), Record("r/one-old.png", 700, 100)];
    const groups = SimilarAnalyzer.Run(files, 0, 180);
    expect(groups.length).toBe(1);
    expect(groups[0].Wasted).toBe(1000);
  });
});

describe("the content-weighted score and the time horizon", () => {
  it("weights content-derived signals (size + extension) higher than name identity", () => {
    // Same size + same extension, DIFFERENT names vs same names, different sizes: the content-heavy pair wins.
    const base = Record("r/x.png", 1000, 1000);
    const contentPair = Record("r/completely-different.png", 1000, 1000);
    const namePair = Record("r/x.png", 10000, 1000);
    const contentScore = SimilarAnalyzer.ScorePair(base, contentPair, 180);
    const nameScore = SimilarAnalyzer.ScorePair(base, namePair, 180);
    expect(contentScore).toBeGreaterThan(nameScore);
  });
  it("honors the configurable time-similarity horizon (a tighter horizon drops the same pair's score)", () => {
    const a = Record("r/x.png", 1000, 0);
    const b = Record("r/x.png", 1000, 1000 * 60 * 60 * 24 * 100);
    const wide = SimilarAnalyzer.ScorePair(a, b, 365);
    const tight = SimilarAnalyzer.ScorePair(a, b, 7);
    expect(tight).toBeLessThan(wide);
  });
  it("decomposes the score for the why-did-these-match tooltip (the components sum to the total within the 2-decimal rounding)", () => {
    const a = Record("r/report.pdf", 1000, 0);
    const b = Record("r/report-final.pdf", 1100, 500);
    const breakdown = SimilarAnalyzer.ExplainPair(a, b, 180, 0.5);
    const sum = breakdown.Name.Weighted + breakdown.Size.Weighted + breakdown.Time.Weighted + breakdown.Ext.Weighted + breakdown.Image.Weighted;
    expect(Math.abs(sum - breakdown.Total / 100)).toBeLessThan(0.03);
    expect(breakdown.Image.Raw).toBe(0.5);
  });
  it("flags image records for the perceptual pass and rejects non-images", () => {
    expect(IsImageRecord(Record("r/a.png", 1))).toBe(true);
    expect(IsImageRecord(Record("r/a.jpg", 1))).toBe(true);
    expect(IsImageRecord(Record("r/a.pdf", 1))).toBe(false);
  });
});

describe("the perceptual similarity helper", () => {
  it("scores identical hashes 1 and distant hashes below the near-duplicate floor", () => {
    expect(PerceptualSimilarity("0000000000000000", "0000000000000000")).toBe(1);
    expect(PerceptualSimilarity("0000000000000000", "ffffffffffffffff")).toBe(0);
    expect(PerceptualSimilarity("0000000000000000", "000f000000000000")).toBeCloseTo(1 - 4 / 64, 5);
    expect(PerceptualSimilarity(null, "0000000000000000")).toBeNull();
  });
});

describe("the per-root include patterns", () => {
  it("keeps everything when the field is empty", () => {
    const filters = Scanner.BuildFilters(Criteria());
    expect(filters.Accepts("r/sub/file.txt", "sub/file.txt", "file.txt", 10, "r")).toBe(true);
  });
  it("restricts to the matching global include pattern", () => {
    const filters = Scanner.BuildFilters(Criteria({ Includes: "*.jpg, *.png" }));
    expect(filters.Accepts("r/photos/a.jpg", "photos/a.jpg", "a.jpg", 10, "r")).toBe(true);
    expect(filters.Accepts("r/docs/a.txt", "docs/a.txt", "a.txt", 10, "r")).toBe(false);
  });
  it("targets one root with root:pattern (the other root scans freely)", () => {
    const filters = Scanner.BuildFilters(Criteria({ Includes: "photos:*.jpg" }));
    expect(filters.Accepts("photos/a.jpg", "a.jpg", "a.jpg", 10, "photos")).toBe(true);
    expect(filters.Accepts("photos/a.txt", "a.txt", "a.txt", 10, "photos")).toBe(false);
    expect(filters.Accepts("other/a.txt", "a.txt", "a.txt", 10, "other")).toBe(true);
  });
  it("never prunes directories on includes (the walk finds deeper files)", () => {
    const filters = Scanner.BuildFilters(Criteria({ Includes: "*.jpg" }));
    expect(filters.ExcludeDir("r/photos", "r")).toBe(false);
  });
});

describe("the filter-only re-run gate", () => {
  it("flags pure filter-field diffs as re-runnable", () => {
    const previous = Criteria();
    expect(IsFilterOnlyDiff(previous, Criteria({ MinSize: "1 MB", Exts: ".jpg", Includes: "src:*.png" }))).toBe(true);
  });
  it("rejects diffs beyond the filter fields (a full rescan is required)", () => {
    const previous = Criteria();
    expect(IsFilterOnlyDiff(previous, Criteria({ Similar: true }))).toBe(false);
    expect(IsFilterOnlyDiff(previous, Criteria({ ScoreMin: 90 }))).toBe(false);
    expect(IsFilterOnlyDiff(null, Criteria())).toBe(false);
  });
});

describe("the CSV export's formula-injection guard", () => {
  it("neutralizes a cell whose text starts with a formula character and keeps plain cells untouched", () => {
    const files = [Record("Root/=cmd|'x'.png", 10)];
    const csv = ToCsv(files, [0]);
    // The formula-leading cell gains the apostrophe neutralizer inside the quotes (a spreadsheet renders it as text, never evaluates it).
    expect(csv).toContain(`"'=cmd`);
    // A plain path stays byte-identical between the doubled quotes.
    const plain = [Record("Root/photo.png", 10)];
    expect(ToCsv(plain, [0])).toContain(`"Root/photo.png"`);
  });
  it("doubles embedded quotes in every cell (the RFC 4180 escape)", () => {
    const files = [Record('Root/say "hi".png', 10)];
    expect(ToCsv(files, [0])).toContain(`"Root/say ""hi"".png"`);
  });
});
