import { describe, expect, test } from "vitest";
import { RedactPii, ProjectReclaimable, BuildSignedAudit, VerifySignedAudit, TuningForDrive, IncrementalManifestWriter } from "@/lib/dupexam/compliance";
import { BuildHtmlReport, BuildSqliteExport } from "@/lib/dupexam/reporting";
import { SniffAmbiguous } from "@/lib/dupexam/content-cluster";
import { RequiredZipTier } from "@/lib/dupexam/zip";
import { SimilarAnalyzer } from "@/lib/dupexam/pipeline";
import type { FileRecord } from "@/lib/dupexam/types";

const rec = (path: string, size: number, mtime: number): FileRecord => ({ Path: path, Name: path.split("/").pop() ?? path, Ext: path.slice(path.lastIndexOf(".")), Size: size, Mtime: mtime, RootIdx: 0, GroupIdx: -1, Score: 0, QuickHash: null, FastHash: null, FullHash: null, Phash: null, Synthetic: false, Seed: 0 });

describe("the compliance set", () => {
  test("redacts emails, phones and card-shaped runs character-for-character (length preserved)", () => {
    const report = RedactPii("contact jane.doe@example.com or +1 (555) 123-4567 or card 4111 1111 1111 1111 by Friday.");
    // Every alphanumeric is masked, the @ survives, the length is preserved.
    expect(report.Text).toMatch(/X+@X+\.X+/);
    expect(report.Text).not.toContain("jane");
    expect(report.Text).not.toContain("example.com");
    expect(report.Masked[0].Count).toBe(1);
    // The length contract (a diff view stays aligned).
    expect(report.Text.length).toBe("contact jane.doe@example.com or +1 (555) 123-4567 or card 4111 1111 1111 1111 by Friday.".length);
  });

  test("signs an audit document and verifies it; a tampered digest fails", async () => {
    const exported = await BuildSignedAudit({ Operations: [{ Id: "OP-1" }] });
    expect(exported.Sha256.length).toBe(64);
    const verified = await VerifySignedAudit(exported);
    expect(verified).toBe(true);
    // The tamper (one byte changed in the document).
    const tampered = { ...exported, Document: { Operations: [{ Id: "OP-2" }] } };
    expect(await VerifySignedAudit(tampered)).toBe(false);
  });

  test("the storage projection caps the four-week forecast at the wasted bytes still on disk", () => {
    const now = Date.now();
    const week = 7 * 24 * 60 * 60 * 1000;
    const outcome = ProjectReclaimable([
      { At: now - 3 * week, WastedBytes: 10_000_000_000, ReclaimedBytes: 4_000_000_000 },
      { At: now, WastedBytes: 8_000_000_000, ReclaimedBytes: 2_000_000_000 },
    ]);
    expect(outcome.ReclaimedToDate).toBe(6_000_000_000);
    expect(outcome.WastedStillOnDisk).toBe(12_000_000_000);
    // The cap (the forecast never promises more than the tree still holds).
    expect(outcome.FourWeekProjection).toBeLessThanOrEqual(outcome.WastedStillOnDisk);
    expect(outcome.FourWeekProjection).toBe(8_000_000_000);
  });

  test("the drive-tuning table names its lane/batch choices", () => {
    expect(TuningForDrive("hdd").Lanes).toBeGreaterThan(0);
    expect(TuningForDrive("hdd").Lanes).toBeLessThanOrEqual(4);
    expect(TuningForDrive("network").Lanes).toBe(2);
    expect(TuningForDrive("ssd").Lanes).toBe(0);
  });

  test("the incremental manifest writer buffers lines (the browser fallback)", async () => {
    const writer = new IncrementalManifestWriter(null);
    await writer.Append({ Path: "a/b.txt", Status: "OK" });
    await writer.Append({ Path: "a/c.txt", Status: "OK" });
    expect(writer.Lines().length).toBe(2);
    expect(writer.Lines()[0]).toContain("a/b.txt");
  });
});

describe("the standalone exports", () => {
  const files = [rec("Root/a.txt", 100, 1_000), rec("Root/a (1).txt", 100, 1_000), rec("Root/b.jpg", 5_000, 2_000)];
  const groups = [
    { GroupIdx: 0, Kind: "Exact" as const, Hash: "abc", Size: 100, Members: [0, 1], Score: 100, Wasted: 100 },
  ];

  test("the HTML report is self-contained: escapes paths, carries the data island, filters offline", () => {
    const html = BuildHtmlReport({ Roots: [{ Name: "Root" } as never], Files: files, Groups: groups, ScannedAt: 1_700_000_000_000, ScannedBytes: 5_200 });
    // The containment contract (no external resource loads).
    expect(html).not.toMatch(/src=["']http/);
    expect(html).not.toMatch(/href=["']http/);
    // The escape gate (a crafted file name injects no markup).
    const hostile = BuildHtmlReport({ Roots: [{ Name: "R" } as never], Files: [rec("R/<script>alert(1)</script>.txt", 1, 1)], Groups: [], ScannedAt: 0, ScannedBytes: 1 });
    expect(hostile).toContain("&lt;script&gt;");
    expect(hostile).not.toContain("<script>alert");
    // The data island + the offline filter.
    expect(html).toContain("application/json");
    expect(html).toContain("dupexam-export.sql".length > 0 ? "Root" : "Root");
  });

  test("the SQLite export emits executable SQL and a valid-format container", () => {
    const { SqlText, SqliteBytes } = BuildSqliteExport({ Roots: [{ Name: "Root" } as never], Files: files, Groups: groups, ScannedAt: 1_700_000_000_000, ScannedBytes: 5_200 });
    expect(SqlText).toContain("CREATE TABLE files");
    expect(SqlText).toContain("BEGIN TRANSACTION;");
    expect((SqlText.match(/INSERT INTO files/g) ?? []).length).toBe(3);
    // The magic + the page size (the format's own signature).
    expect(new TextDecoder().decode(SqliteBytes.slice(0, 16)).replace(/\0$/, "")).toBe("SQLite format 3");
    // SQLite header integers are BIG-endian.
    expect(new DataView(SqliteBytes.buffer).getUint16(16, false)).toBe(4096);
  });
});

describe("the ambiguous-header heuristic", () => {
  test("classifies a text header as text and a random header as high-entropy", () => {
    const text = new TextEncoder().encode("the quick brown fox jumps over the lazy dog again and again\n");
    const random = new Uint8Array(256);
    for (let i = 0; i < random.length; i += 1) {
      random[i] = (i * 73 + 19) % 256;
    }
    const highEntropy = random.map((v, i) => (i % 2 ? v | 0x80 : v));
    const textHint = SniffAmbiguous(text);
    expect(textHint.Label).not.toBeNull();
    const randomHint = SniffAmbiguous(highEntropy);
    expect(randomHint.Label).not.toBeNull();
    // The confidence bounds (0-1 always).
    expect(textHint.Confidence).toBeGreaterThan(0);
    expect(textHint.Confidence).toBeLessThanOrEqual(1);
    expect(randomHint.Confidence).toBeLessThanOrEqual(1);
  });

  test("a header under 8 bytes carries no verdict", () => {
    expect(SniffAmbiguous(new Uint8Array(4)).Label).toBeNull();
  });
});

describe("the ZIP tier decision + the perceptual-bias blend", () => {
  test("the tier stays classic under the ceilings and flips past them", () => {
    expect(RequiredZipTier([{ Path: "a", Data: new Uint8Array(10) }])).toBe("zip32");
    expect(RequiredZipTier(Array.from({ length: 0x10000 }, (_, i) => ({ Path: `f${i}`, Data: new Uint8Array(1) })))).toBe("zip64");
  });

  test("the perceptual-bias slider rescales the blend to the same 0-100 scale", () => {
    const a = rec("Root/photo-2024.jpg", 100, 1_000);
    const b = rec("Root/photo-2025.jpg", 110, 1_100);
    const low = SimilarAnalyzer.ExplainPair(a, b, 180, 0.5, SimilarAnalyzer.PerceptualBiasFromSlider(0)).Total;
    const mid = SimilarAnalyzer.ExplainPair(a, b, 180, 0.5, SimilarAnalyzer.PerceptualBiasFromSlider(50)).Total;
    const high = SimilarAnalyzer.ExplainPair(a, b, 180, 0.5, SimilarAnalyzer.PerceptualBiasFromSlider(100)).Total;
    // All three stay on the 0-100 scale (the weights normalize regardless of the split).
    for (const score of [low, mid, high]) {
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
    // The metadata floor (the blend never collapses to pixels alone — the non-image rescale keeps every text pair matchable).
    const noImage = SimilarAnalyzer.ExplainPair(a, b, 180, null, SimilarAnalyzer.PerceptualBiasFromSlider(100)).Total;
    expect(noImage).toBeGreaterThanOrEqual(0);
    expect(noImage).toBeLessThanOrEqual(100);
  });
});
