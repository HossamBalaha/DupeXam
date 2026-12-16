/** The engine regression suites: the worker core's SHA-256 (standard digests for every padding
 * class, including the 56-63 mod 64 boundary), the scanner filter grammar, the export escaping
 * and the mark column, the selector's per-group strategy scoping and the multi-keeper pin
 * semantics, the ProtectFolder semantics, the copy-ish word boundaries, the exact-grouping
 * guard that keeps failed (null-digest) files out of duplicate groups, the match-kind filter
 * dimension, the cached /regex probe, the parser unit spellings, the logger ring and the
 * duration formatter. */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { Scanner } from "@/lib/dupexam/scanner";
import { ToMarkdown, ToTsv, ToCsv, ToHtml, ToJson, ToXml, EmptyFilter, FILTER_PRESETS, FilteredGroups, PassesFilter, IsValidRegexQuery } from "@/lib/dupexam/results";
import { Selector, SelectionOps, STRATEGIES } from "@/lib/dupexam/selector";
import { ParseSize, FormatDurationMs } from "@/lib/dupexam/utils";
import { Logger } from "@/lib/dupexam/logger";
import { WORKER_CONSTANTS } from "@/lib/dupexam/hash-worker";
import { Sha256 as Sha256W } from "@/lib/dupexam/worker-core";
import { HashPipeline } from "@/lib/dupexam/pipeline";
import type { FileRecord, DuplicateGroup } from "@/lib/dupexam/types";

/** The record fixture (the full-field form the selector and pipeline cases read). */
function Record(path: string, size: number, mtime = 0, rootIdx = 0): FileRecord {
  const name = path.split("/").pop() ?? path;
  return { Path: path, Name: name, Ext: name.slice(name.lastIndexOf(".")), Size: size, Mtime: mtime, RootIdx: rootIdx, QuickHash: null, FastHash: null, Phash: null, FullHash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

/** The export fixture (the name-forward form the exporter and filter cases read). */
function File(path: string, size: number, name = path.split("/").pop() ?? path): FileRecord {
  return { Path: path, Name: name, Ext: "", Size: size, Mtime: 0, RootIdx: 0, QuickHash: null, FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

/** The group fixture. */
function Group(idx: number, members: number[]): DuplicateGroup {
  return { GroupIdx: idx, Kind: "Exact", Size: 10, Wasted: 10 * (members.length - 1), Score: 100, Hash: "h", Members: members };
}

describe("the worker core's Sha256 (every padding class)", () => {
  // The class comes from the real module now (the worker entry imports the same code TypeScript checks).

  it("digests every padding class (lengths 0-200) identically to node's SHA-256", () => {
    const bad: number[] = [];
    for (let len = 0; len <= 200; len += 1) {
      const data = Buffer.alloc(len, 0x61 + (len % 26));
      const worker = new Sha256W();
      worker.Update(new Uint8Array(data));
      if (worker.Digest() !== createHash("sha256").update(data).digest("hex")) {
        bad.push(len);
      }
    }
    expect(bad).toEqual([]);
  });

  it("digests the 56-63 mod 64 boundary lengths (the old broken class) exactly", () => {
    // The lengths the OLD implementation got wrong: fill >= 56 forces the second padding block.
    for (const len of [56, 57, 58, 59, 60, 61, 62, 63, 120, 121, 122, 123, 124, 125, 126, 127, 184, 191, 200]) {
      const data = Buffer.alloc(len, 7);
      const worker = new Sha256W();
      worker.Update(new Uint8Array(data));
      expect(worker.Digest()).toBe(createHash("sha256").update(data).digest("hex"));
    }
  });

  it("digests streamed (multi-chunk) updates identically", () => {
    const data = Buffer.alloc(1000, 0x33);
    const worker = new Sha256W();
    for (let offset = 0; offset < data.length; offset += 7) {
      worker.Update(new Uint8Array(data.subarray(offset, Math.min(offset + 7, data.length))));
    }
    expect(worker.Digest()).toBe(createHash("sha256").update(data).digest("hex"));
  });

  it("keeps the constants parity (the table still parses back)", () => {
    const table = WORKER_CONSTANTS;
    expect(table.QuickWindow).toBeGreaterThan(0);
    expect(table.FullChunk).toBeGreaterThan(0);
  });
});

describe("Selector.ApplyStrategy — per-group scoping", () => {
  // Two groups: group 0 spans two folders AND two roots (same-folder pairs inside), group 1
  // has a same-folder pair in A/x plus one in A/z.
  const files: FileRecord[] = [
    Record("A/x/a.txt", 10, 100, 0), // Folder A/x.
    Record("A/x/c.txt", 10, 150, 0), // Folder A/x too — the same-folder competitor.
    Record("B/a.txt", 10, 300, 1), // Folder B (root 1).
    Record("A/x/b.txt", 20, 50, 0), // Folder A/x (group 1).
    Record("A/z/b.txt", 20, 60, 0), // Folder A/z (group 1).
  ];
  const groups: DuplicateGroup[] = [
    { GroupIdx: 0, Kind: "Exact", Hash: "h1", Size: 10, Members: [0, 1, 2], Score: 100, Wasted: 20 },
    { GroupIdx: 1, Kind: "Exact", Hash: "h2", Size: 20, Members: [3, 4], Score: 100, Wasted: 20 },
  ];

  it("KeepOnePerRoot keeps one member PER GROUP per root (never wipes a single-root group)", () => {
    const { Kept, Selected } = Selector.ApplyStrategy("KeepOnePerRoot", files, groups);
    // Group 0 keeps one member per root (root 0 + root 1 = 2 keepers); group 1 (root 0 only) keeps 1.
    expect(Kept.size).toBe(3);
    expect(Selected.size).toBe(2);
    // Every group still has a keeper (the old global map could orphan a whole group).
    groups.forEach((group) => {
      const keeperInGroup = group.Members.some((idx) => Kept.has(idx));
      expect(keeperInGroup).toBe(true);
    });
  });

  it("KeepNewestPerFolder keeps the newest member per folder per group", () => {
    const { Kept, Selected } = Selector.ApplyStrategy("KeepNewestPerFolder", files, groups);
    // Group 0, folder A/x: a.txt@100 vs c.txt@150 — c.txt wins (the newest); folder B keeps its only member.
    expect(Kept.has(1)).toBe(true); // A/x/c.txt — the folder's newest in group 0.
    expect(Kept.has(2)).toBe(true); // B/a.txt — B's only member in group 0.
    expect(Kept.has(0)).toBe(false); // A/x/a.txt — the older same-folder member.
    // Group 1: A/x/b.txt and A/z/b.txt are distinct folders — both kept; nothing selected from group 1.
    expect(Kept.has(3)).toBe(true);
    expect(Kept.has(4)).toBe(true);
    expect(Selected.size).toBe(1); // Only A/x/a.txt.
  });

  it("ProtectFolder keeps the member INSIDE the protected folder (the 2026 inversion fix)", () => {
    // With the corrected fixture: A/x holds a.txt (idx 0) and c.txt (idx 1); B holds a.txt (idx 2).
    const keeper = Selector.PickKeeper(groups[0], files, "ProtectFolder", "B");
    expect(keeper).toBe(2); // B/a.txt — the protected member.
    const noneProtected = Selector.PickKeeper(groups[1], files, "ProtectFolder", "B");
    expect(noneProtected).toBe(-1); // No member of group 1 sits under B.
  });

  it("KeepDensestRoot keeps a member from the root holding most of the group", () => {
    const keeper = Selector.PickKeeper(groups[0], files, "KeepDensestRoot", "");
    expect([0, 1]).toContain(keeper); // Root 0 holds two of the three members.
  });

  it("KeepOneInEach keeps the FIRST member per distinct folder per group", () => {
    const { Kept, Selected } = Selector.ApplyStrategy("KeepOneInEach", files, groups);
    // Group 0: A/x keeps its first (a.txt), B keeps its only member — the second A/x member is selected.
    expect(Kept.has(0)).toBe(true);
    expect(Kept.has(2)).toBe(true);
    expect(Selected.has(1)).toBe(true); // A/x/c.txt — the second member in an already-seen folder.
    // Group 1: two distinct folders — both kept.
    expect(Kept.has(3)).toBe(true);
    expect(Kept.has(4)).toBe(true);
    expect(Selected.size).toBe(1);
  });

  it("every one of the 21 registered strategies returns a coherent partition", () => {
    STRATEGIES.forEach((strategy) => {
      const { Kept, Selected } = Selector.ApplyStrategy(strategy.Id, files, groups, "A/y");
      // No overlap between the sets, and every group member is in exactly one.
      groups.forEach((group) => {
        group.Members.forEach((idx) => {
          expect(Kept.has(idx) || Selected.has(idx)).toBe(true);
          expect(Kept.has(idx) && Selected.has(idx)).toBe(false);
        });
      });
    });
  });
});

describe("StageGroup — the null-digest guard", () => {
  it("never groups files whose full hash failed (vanished mid-scan)", () => {
    const files = [
      { ...Record("A/a.txt", 10), FullHash: "aa" },
      { ...Record("A/b.txt", 10), FullHash: null }, // The vanished file.
      { ...Record("A/c.txt", 10), FullHash: "aa" },
    ];
    const buckets = new Map<string, number[]>([["aa", [0, 2]], ["", [1]]]);
    const groups = HashPipeline.StageGroup(files, buckets);
    expect(groups.length).toBe(1);
    expect(groups[0].Members).toEqual([0, 2]);
    // The failed file stays ungrouped.
    expect(files[1].GroupIdx).toBe(-1);
  });
});
describe("the scanner filter grammar", () => {
  it("a multi-dot extension token (.tar.gz) matches archive.tar.gz", () => {
    const filters = Scanner.BuildFilters({ MinSize: "0 B", MaxSize: "", Exts: "tar.gz", Exclude: "", Includes: "", SkipHidden: false, SkipZero: false, Similar: false, ScoreMin: 70, TimeHorizon: 180, VerifyBytes: false });
    expect(filters.Accepts("r/archive.tar.gz", "archive.tar.gz", "archive.tar.gz", 10, "r")).toBe(true);
    expect(filters.Accepts("r/archive.zip", "archive.zip", "archive.zip", 10, "r")).toBe(false);
  });
  it("a brace-alternation exclude prunes the walk-time directories", () => {
    const filters = Scanner.BuildFilters({ MinSize: "0 B", MaxSize: "", Exts: "", Exclude: "{node_modules,.git}", Includes: "", SkipHidden: false, SkipZero: false, Similar: false, ScoreMin: 70, TimeHorizon: 180, VerifyBytes: false });
    expect(filters.ExcludeDir("r/node_modules/pkg", "r")).toBe(true);
    expect(filters.ExcludeDir("r/src/app", "r")).toBe(false);
  });
  it("unparseable size bounds surface as diagnostics; legitimate zero units do not", () => {
    const garbage = Scanner.BuildFilters({ MinSize: "10 GM", MaxSize: "", Exts: "", Exclude: "", Includes: "", SkipHidden: false, SkipZero: false, Similar: false, ScoreMin: 70, TimeHorizon: 180, VerifyBytes: false });
    expect(garbage.SizeDiagnostics.Min).not.toBe("");
    const legit = Scanner.BuildFilters({ MinSize: "0 KB", MaxSize: "", Exts: "", Exclude: "", Includes: "", SkipHidden: false, SkipZero: false, Similar: false, ScoreMin: 70, TimeHorizon: 180, VerifyBytes: false });
    expect(legit.SizeDiagnostics.Min).toBe("");
    const garbageMax = Scanner.BuildFilters({ MinSize: "0 B", MaxSize: "5 TB?", Exts: "", Exclude: "", Includes: "", SkipHidden: false, SkipZero: false, Similar: false, ScoreMin: 70, TimeHorizon: 180, VerifyBytes: false });
    expect(garbageMax.SizeDiagnostics.Max).not.toBe("");
  });
});

describe("the export escaping", () => {
  it("markdown escapes pipes, never HTML entities", () => {
    const files = [File("r/a&b|c.txt", 10, "a&b|c.txt")];
    const md = ToMarkdown(files, [0]);
    expect(md).toContain("a&b\\|c.txt");
    expect(md).not.toContain("&amp;");
  });
  it("TSV strips tabs and newlines inside names (the metadata comment lines never break the column count; the mark column makes nine)", () => {
    const files = [File("r/a\tb.txt", 10, "a\tb.txt")];
    const tsv = ToTsv(files, [0], { Criteria: { Exts: "txt" } } as never);
    const header = tsv.split("\n").find((line) => line.startsWith("path\t"));
    expect(header).toBeDefined();
    expect(header?.split("\t").length).toBe(9);
  });
});

describe("the protect-root pass-through", () => {
  it("Select-all under ProtectFolder keeps the copies inside the protected folder", () => {
    const files = [File("r/keep/x.txt", 10), File("r/other/x.txt", 10)];
    const groups: DuplicateGroup[] = [{ GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 10, Members: [0, 1], Score: 100, Wasted: 10 }];
    const selected = SelectionOps.AllButKeepers(files, groups, "ProtectFolder::r/keep", new Set());
    expect(selected.has(1)).toBe(true);
    expect(selected.has(0)).toBe(false);
  });
  it("the plain strategies still keep exactly one member", () => {
    const files = [File("r/a.txt", 10), File("r/b.txt", 10)];
    const groups: DuplicateGroup[] = [{ GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 10, Members: [0, 1], Score: 100, Wasted: 10 }];
    const selected = SelectionOps.AllButKeepers(files, groups, "KeepNewest", new Set());
    expect(selected.size).toBe(1);
  });
});

describe("the parser unit spellings", () => {
  it("bytes and the binary KiB family parse to their exact magnitudes", () => {
    expect(ParseSize("1024 bytes")).toBe(1024);
    expect(ParseSize("2 KiB")).toBe(2048);
    expect(ParseSize("1 MiB")).toBe(1024 * 1024);
    expect(ParseSize("1 GiB")).toBe(1024 * 1024 * 1024);
    expect(ParseSize("10 GM")).toBe(0);
  });
});

describe("the logger ring", () => {
  it("the live window stays bounded and chronological across the wrap", () => {
    const saved = Logger.MaxEntries;
    Logger.SetMaxEntries(500);
    for (let i = 0; i < 503; i += 1) {
      Logger.Info("ring-entry-" + i, "detail");
    }
    expect(Logger.Entries.length).toBe(500);
    expect(Logger.Entries[0].Message).toBe("ring-entry-3");
    expect(Logger.Entries[499].Message).toBe("ring-entry-502");
    expect(Logger.Dropped()).toBe(3);
    Logger.Clear();
    expect(Logger.Entries.length).toBe(0);
    Logger.SetMaxEntries(saved);
  });
});

describe("the duration formatter", () => {
  it("formats seconds, minutes and hours", () => {
    expect(FormatDurationMs(42_000)).toBe("42s");
    expect(FormatDurationMs(80_000)).toBe("1m 20s");
    expect(FormatDurationMs(3_600_000 + 120_000)).toBe("1h 02m");
  });
});

describe("the strategy registry shape", () => {
  it("every non-prompt strategy keeps a member from a single-member group", () => {
    STRATEGIES.filter((strategy) => strategy.Id !== "ProtectFolder").forEach((strategy) => {
      expect(Selector.PickKeeper({ GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 1, Members: [0], Score: 100, Wasted: 0 }, [File(strategy.Id, 1)], strategy.Id, "")).toBe(0);
    });
  });
  it("ProtectFolder without a root keeps nothing (the prompt contract)", () => {
    expect(Selector.PickKeeper({ GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 1, Members: [0], Score: 100, Wasted: 0 }, [File("x", 1)], "ProtectFolder", "")).toBe(-1);
  });
});
describe("the match-kind filter dimension", () => {
  it("the Similar-only recipe now filters exact groups OUT (the old ScoreMin:1 patch matched everything)", () => {
    const similarPreset = FILTER_PRESETS.find((preset) => preset.Id === "similar-only");
    expect(similarPreset?.Patch).toEqual({ Kind: "similar" });
    const exactFile = { ...File("r/a.txt", 10), Score: 100 };
    const similarFile = { ...File("r/b.txt", 10), Score: 72 };
    expect(PassesFilter(exactFile, { ...EmptyFilter(), Kind: "similar" })).toBe(false);
    expect(PassesFilter(similarFile, { ...EmptyFilter(), Kind: "similar" })).toBe(true);
  });
  it("the Exact-only recipe keeps byte-identical members and drops the near-matches", () => {
    const exactFile = { ...File("r/a.txt", 10), Score: 100 };
    const similarFile = { ...File("r/b.txt", 10), Score: 72 };
    expect(PassesFilter(exactFile, { ...EmptyFilter(), Kind: "exact" })).toBe(true);
    expect(PassesFilter(similarFile, { ...EmptyFilter(), Kind: "exact" })).toBe(false);
  });
  it("the All kind passes both member kinds", () => {
    expect(PassesFilter({ ...File("r/a.txt", 10), Score: 100 }, EmptyFilter())).toBe(true);
    expect(PassesFilter({ ...File("r/b.txt", 10), Score: 72 }, EmptyFilter())).toBe(true);
  });
  it("FilteredGroups drops an all-exact group under the Similar-only recipe", () => {
    const files = [{ ...File("r/a.txt", 10), Score: 100 }, { ...File("r/b.txt", 10), Score: 100 }];
    const groups = [Group(0, [0, 1])];
    const similarOnly = { ...EmptyFilter(), Kind: "similar" as const };
    expect(FilteredGroups(files, groups, similarOnly)).toHaveLength(0);
    expect(FilteredGroups(files, groups, EmptyFilter())).toHaveLength(1);
  });
});

describe("the cached /regex probe", () => {
  it("a /regex query matches paths and a malformed pattern degrades to substring", () => {
    expect(PassesFilter(File("r/photo-01.jpg", 10), { ...EmptyFilter(), Query: "/photo-\\d+" })).toBe(true);
    expect(PassesFilter(File("r/notes.txt", 10), { ...EmptyFilter(), Query: "/photo-\\d+" })).toBe(false);
    // The malformed probe (an unclosed class) falls back to the substring contract.
    expect(PassesFilter(File("r/abc[x.txt", 10), { ...EmptyFilter(), Query: "/abc[x" })).toBe(true);
    expect(IsValidRegexQuery("/abc[x")).toBe(false);
  });
  it("repeated identical queries hit the cache without side effects", () => {
    const filter = { ...EmptyFilter(), Query: "/photo" };
    for (let i = 0; i < 5; i += 1) {
      expect(PassesFilter(File("r/photo.jpg", 10), filter)).toBe(true);
    }
  });
});

describe("the export mark column", () => {
  it("the CSV carries the keeper/selected mark per row", () => {
    const files = [File("r/keep.txt", 10, "keep.txt"), File("r/go.txt", 10, "go.txt"), File("r/neutral.txt", 10, "neutral.txt")];
    const csv = ToCsv(files, [0, 1, 2], { Marks: { Keepers: new Set([0]), Selected: new Set([1]) } });
    const lines = csv.split("\n");
    expect(lines[1]).toBe("path,name,extension,size,modified,score,sha256,group,mark");
    expect(lines[2]).toContain("\"keeper\"");
    expect(lines[3]).toContain("\"selected\"");
    expect(lines[4].endsWith(",\"\"")).toBe(true);
  });
  it("the JSON marks ride only on marked rows", () => {
    const files = [File("r/keep.txt", 10, "keep.txt"), File("r/neutral.txt", 10, "neutral.txt")];
    const json = JSON.parse(ToJson(files, [0, 1], { Marks: { Keepers: new Set([0]), Selected: new Set() } })) as { files: { mark?: string }[] };
    expect(json.files[0].mark).toBe("keeper");
    expect(json.files[1].mark).toBeUndefined();
  });
  it("the XML mark attribute lands on every file element", () => {
    const files = [File("r/go.txt", 10, "go.txt")];
    const xml = ToXml(files, [0], { Marks: { Keepers: new Set(), Selected: new Set([0]) } });
    expect(xml).toContain('mark="selected"');
  });
});

describe("the export header escaping", () => {
  it("the XML criteria attribute escapes quote characters", () => {
    const files = [File("r/a.txt", 10)];
    const xml = ToXml(files, [0], { Criteria: { Exclude: 'a"b' } });
    expect(xml).toContain('criteria="Exclude=a&quot;b"');
    expect(xml).not.toContain('Exclude=a"b"');
  });
  it("the HTML criteria comment cannot be terminated early", () => {
    const files = [File("r/a.txt", 10)];
    const html = ToHtml(files, [0], { Criteria: { Exclude: "a-->b<script>x" } });
    // The dash-run collapse makes an early `-->` impossible: the ONLY `-->` in the document is the comment's own terminator.
    expect(html).not.toContain("a-->b");
    expect(html.startsWith("<!-- DupeXam")).toBe(true);
    expect(html.indexOf("-->")).toBe(html.lastIndexOf("-->"));
    // The injected markup stays INSIDE the comment (unparsed), never in the document body.
    expect(html.indexOf("<script>")).toBeLessThan(html.indexOf("-->"));
  });
});

describe("the multi-keeper pin semantics", () => {
  it("KeepOnePerRoot keeps one member per root (a multi-keeper set, not Members[0])", () => {
    const files = [File("r1/a.txt", 10), File("r2/a.txt", 10), File("r1/b.txt", 10)];
    files[1].RootIdx = 1;
    const group = Group(0, [0, 1, 2]);
    const keepers = Selector.KeepersFor(group, files, "KeepOnePerRoot", "");
    expect(keepers.size).toBe(2);
    expect(keepers.has(0)).toBe(true);
    expect(keepers.has(1)).toBe(true);
  });
  it("ProtectFolder with a segment-boundary root protects only that folder", () => {
    const files = [File("Photos/a.jpg", 10), File("Photos2024/a.jpg", 10), File("Elsewhere/a.jpg", 10)];
    const group = Group(0, [0, 1, 2]);
    const keepers = Selector.KeepersFor(group, files, "ProtectFolder", "Photos");
    expect(keepers.has(0)).toBe(true);
    expect(keepers.has(1)).toBe(false);
    expect(keepers.has(2)).toBe(false);
  });
  it("the dead Invert/All selection ops are gone (the dangerous no-keeper-guard inversion)", () => {
    expect((SelectionOps as Record<string, unknown>).Invert).toBeUndefined();
    expect((SelectionOps as Record<string, unknown>).All).toBeUndefined();
    expect(typeof SelectionOps.AllButKeepers).toBe("function");
  });
});

describe("SelectionOps.Copyish — the word-boundary contract", () => {
  const files = [
    Record("A/report.pdf", 1),
    Record("A/report (1).pdf", 1),
    Record("A/innovator.txt", 1), // Contains "v…"? no copy/backup word — must NOT match.
    Record("A/chevron2.png", 1), // v-digit run inside a word — must NOT match.
    Record("A/backup-old.txt", 1),
  ];
  const groups: DuplicateGroup[] = [{ GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 1, Members: [0, 1, 2, 3, 4], Score: 100, Wasted: 4 }];
  it("matches copy-ish artifacts only, never inside ordinary words", () => {
    const matched = SelectionOps.Copyish(files, groups);
    expect(matched.has(1)).toBe(true); // (1) numbering.
    expect(matched.has(4)).toBe(true); // backup-old.
    expect(matched.has(0)).toBe(false); // plain report.pdf.
    expect(matched.has(2)).toBe(false); // innovator.
    expect(matched.has(3)).toBe(false); // chevron2.
  });
});
