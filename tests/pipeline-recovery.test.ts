/** The pipeline and recovery contracts: the worker-crash drain, the RunBounded abort drain, the
 * deferred verify splice, the strategy categories, the recovery-manifest status gate and the
 * checksum hardening. */
import { describe, expect, it } from "vitest";
import { SimilarAnalyzer, WorkerCountFor, HashPipeline, type StageContext } from "@/lib/dupexam/pipeline";
import { STRATEGIES, STRATEGY_CATEGORIES, Selector } from "@/lib/dupexam/selector";
import { RecoveryEngine } from "@/lib/dupexam/executor";
import { Sha256 } from "@/lib/dupexam/crypto";
import type { DuplicateGroup, FileRecord } from "@/lib/dupexam/types";

/** The record fixture. */
function Record(path: string, size: number, hash: string | null): FileRecord {
  const name = path.split("/").pop() ?? path;
  return { Path: path, Name: name, Ext: "", Size: size, Mtime: 0, RootIdx: 0, QuickHash: null, FastHash: null, Phash: null, FullHash: hash, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

describe("the strategy categories (the submenu grouping)", () => {
  it("every strategy carries a known category and every category has members", () => {
    const known = new Set(STRATEGY_CATEGORIES.map((category) => category.Id));
    STRATEGIES.forEach((strategy) => {
      expect(known.has(strategy.Category)).toBe(true);
    });
    STRATEGY_CATEGORIES.forEach((category) => {
      expect(STRATEGIES.some((strategy) => strategy.Category === category.Id)).toBe(true);
    });
    expect(STRATEGIES.length).toBe(21);
    expect(STRATEGY_CATEGORIES.length).toBe(7);
  });
});

describe("the byte-verification waves (the survivor pass)", () => {
  it("an odd anchor no longer deletes the real subgroup — B and C survive as their own group", async () => {
    // The files: A differs; B and C identical. The OLD fixed-anchor pass spliced BOTH B and C out (they mismatch A) and the whole group died.
    // The content proxy rides QuickHash: A differs; B and C share the "same" content.
    const files = [
      { Path: "r/a.txt", Name: "a.txt", Ext: ".txt", Size: 10, Mtime: 1, RootIdx: 0, QuickHash: "diff", FastHash: null, FullHash: "h1", Phash: null, Score: 0, GroupIdx: 0, Synthetic: false, Seed: 0 },
      { Path: "r/b.txt", Name: "b.txt", Ext: ".txt", Size: 10, Mtime: 1, RootIdx: 0, QuickHash: "same", FastHash: null, FullHash: "h1", Phash: null, Score: 0, GroupIdx: 0, Synthetic: false, Seed: 0 },
      { Path: "r/c.txt", Name: "c.txt", Ext: ".txt", Size: 10, Mtime: 1, RootIdx: 0, QuickHash: "same", FastHash: null, FullHash: "h1", Phash: null, Score: 0, GroupIdx: 0, Synthetic: false, Seed: 0 },
    ];
    const groups: DuplicateGroup[] = [{ GroupIdx: 0, Kind: "Exact", Hash: "h1", Size: 10, Members: [0, 1, 2], Score: 100, Wasted: 20 }];
    // The stubbed context: the pool's Verify compares the quick-hash payloads as the content proxy.
    const fakeFile = (content: string) => ({ Content: content }) as unknown as File;
    const contentOf = (file: File) => (file as unknown as { Content: string }).Content;
    const ctx = {
      Pool: { Run: async ({ FileA, FileB }: { FileA: File; FileB: File }) => ({ Ok: true, Result: contentOf(FileA) === contentOf(FileB) }) },
      Cache: { Get: async (record: { QuickHash: string }) => fakeFile(record.QuickHash) },
    } as unknown as StageContext;
    const ok = await HashPipeline.StageVerify(files, groups, [], ctx, () => undefined, () => false);
    expect(ok).toBe(true);
    // The odd anchor A dropped; B and C survived as a REAL group.
    expect(groups.length).toBe(1);
    expect(groups[0].Members).toEqual([1, 2]);
    expect(files[0].GroupIdx).toBe(-1);
    expect(files[1].GroupIdx).toBe(0);
    expect(files[2].GroupIdx).toBe(0);
  });

  it("a clean group passes unchanged and keeps its member marks", async () => {
    const files = [
      { Path: "r/a.txt", Name: "a.txt", Ext: ".txt", Size: 10, Mtime: 1, RootIdx: 0, QuickHash: "qa", FastHash: null, FullHash: "h1", Phash: null, Score: 0, GroupIdx: 0, Synthetic: false, Seed: 0 },
      { Path: "r/b.txt", Name: "b.txt", Ext: ".txt", Size: 10, Mtime: 1, RootIdx: 0, QuickHash: "qb", FastHash: null, FullHash: "h1", Phash: null, Score: 0, GroupIdx: 0, Synthetic: false, Seed: 0 },
    ];
    const groups: DuplicateGroup[] = [{ GroupIdx: 0, Kind: "Exact", Hash: "h1", Size: 10, Members: [0, 1], Score: 100, Wasted: 10 }];
    const fakeFile = (name: string) => ({ Name: name }) as unknown as File;
    const ctx = {
      Pool: { Run: async () => ({ Ok: true, Result: true }) },
      Cache: { Get: async (record: { Name: string }) => fakeFile(record.Name) },
    } as unknown as StageContext;
    await HashPipeline.StageVerify(files, groups, [], ctx, () => undefined, () => false);
    expect(groups.length).toBe(1);
    expect(groups[0].Members).toEqual([0, 1]);
  });
});

describe("the recovery-manifest validation gates", () => {
  it("rejects a bogus entry status; accepts the four-block checksum", () => {
    // The manifest builder (the same four blocks the writer hashes).
    const build = (entries: unknown[], status = "OK") => {
      const summary = { TotalFiles: entries.length, TotalBytes: 0, Succeeded: entries.length, Failed: 0 };
      const sha = new Sha256();
      sha.Update(JSON.stringify(entries));
      sha.Update(JSON.stringify(summary));
      sha.Update(JSON.stringify("dest"));
      sha.Update(JSON.stringify(["root"]));
      return {
        FormatVersion: 1,
        Application: "DupeXam",
        ApplicationVersion: "0.1.0",
        OperationId: "OP-TEST-000000",
        CreatedAt: 0,
        Mode: "MoveToFolder",
        Destination: { Name: "dest", StructureMode: "preserve" },
        SourceRoots: [{ Idx: 0, Name: "root" }],
        Summary: summary,
        ManifestSha256: sha.Digest(),
        Entries: entries,
 ...({ status } as Record<string, unknown>),
      };
    };
    // The valid manifest.
    const entry = { OriginalPath: "root/f.txt", OriginalRootName: "root", OriginalRelPath: "f.txt", NewRelPath: "f.txt", Size: 1, Sha256: "", Mtime: 0, Status: "OK", Error: "", NewPath: "dest/f.txt" };
    expect(RecoveryEngine.LoadText(JSON.stringify(build([entry])))).not.toBeNull();
    // The bogus status.
    const bogus = { ...entry, Status: "MAYBE" };
    expect(RecoveryEngine.LoadText(JSON.stringify(build([bogus])))).toBeNull();
  });
});

describe("WorkerCountFor — the explicit-count gate", () => {
  it("garbage strings fall to auto sizing without throwing", () => {
    expect(WorkerCountFor("0")).toBeGreaterThanOrEqual(1);
    expect(WorkerCountFor("abc")).toBeGreaterThanOrEqual(1);
    expect(WorkerCountFor("4")).toBe(4);
    expect(WorkerCountFor("99")).toBeLessThanOrEqual(32);
  });
});

describe("SimilarAnalyzer — the bucket split cap", () => {
  it("a bucket over 60 members splits by normalized-name prefix without skipping", () => {
    const files: FileRecord[] = [];
    for (let i = 0; i < 80; i += 1) {
      files.push(Record(`folder/file${i}.txt`, 1000 + i, null));
    }
    const pairs = SimilarAnalyzer.Run(files, 70);
    // The split bounds the pair count; the budget never trips on 80 members.
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs.length).toBeLessThan(80 * 80);
  });
});

describe("Selector — the keeper pick never returns a dangling member", () => {
  it("the per-group strategies resolve a real member index", () => {
    const files = [Record("r/a.txt", 1, "h"), Record("r/b.txt", 1, "h")];
    const group: DuplicateGroup = { GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 1, Members: [0, 1], Score: 100, Wasted: 1 };
    const applied = Selector.ApplyStrategy("KeepNewest", files, [group]);
    expect(applied.Kept.size).toBe(1);
    expect(applied.Selected.size).toBe(1);
    // The protect-folder strategy with no match keeps nobody (the -1 path selects the first).
    const protectedRun = Selector.ApplyStrategy("ProtectFolder", files, [group], "nonexistent");
    expect(protectedRun.Kept.size + protectedRun.Selected.size).toBe(2);
  });
});
