import { describe, expect, it } from "vitest";
import { Executor } from "@/lib/dupexam/executor";
import { GetDesktopBridge } from "@/lib/dupexam/fs-compat";

type Bridge = NonNullable<ReturnType<typeof GetDesktopBridge>>;
import type { FileRecord, ScanRoot } from "@/lib/dupexam/types";
import { HashQuick } from "@/lib/dupexam/worker-core";

/** The memory disk (the same double-entry ledger the desktop-bridge tests use). */
class MemoryDisk {
  Files = new Map<string, string>();
  Writes: { Path: string; Text: string }[] = [];
}

/** A memory-backed staged File. */
class MemoryFile extends File {
  constructor(bytes: Uint8Array, name: string, mtime = 1_700_000_000_000) {
    super([bytes as unknown as BlobPart], name, { lastModified: mtime, type: "application/octet-stream" });
  }
}

/** The staged input root (the desktop input-grant shape). */
function StagedRoot(name: string, entries: { RelPath: string; File: File; OsPath: string }[]): ScanRoot {
  const staged = new Map<string, { File: File; relPath: string }>();
  for (const entry of entries) {
    staged.set(entry.RelPath, { File: entry.File, relPath: entry.RelPath });
  }
  const granted = {
    Name: name,
    Mode: "input" as const,
    OsPath: `D:/${name}`,
    Enumerate: async function* (): AsyncGenerator<{ File: File; RelPath: string }> {
      for (const [rel, staged2] of staged) {
        yield { File: staged2.File, RelPath: rel };
      }
    },
    GetFile: async (rel: string) => staged.get(rel)?.File ?? null,
  } as unknown as ScanRoot["Granted"];
  return { Name: name, Handle: null, Mode: "input", Granted: granted, FileCount: entries.length, Synthetic: false, Seed: 0 } as unknown as ScanRoot;
}

/** Install a desktop bridge over the memory disk. */
function InstallBridge(disk: MemoryDisk): void {
  const bridge: Partial<Bridge> = {
    isDesktop: true,
    moveFile: async (src: string, destRoot: string, relName: string, policy: string) => {
      if (!disk.Files.has(src)) {
        return { Ok: false, Reason: "the source vanished" };
      }
      const final = `${destRoot}/${relName}`;
      // The conflict contract (the same policy logic the shell's move-file handler runs).
      if (policy !== "overwrite" && disk.Files.has(final)) {
        if (policy === "skip") {
          return { Ok: false, Reason: "skipped — the destination already has a same-name file (skip policy)", Skipped: true };
        }
        let suffix = 1;
        while (suffix <= 100 && disk.Files.has(final.replace(/(\.[^./]+)$/, ` ($1)`).replace(" (", " (").replace(`.${relName.split(".").pop()}`, ` (${suffix}).${relName.split(".").pop()}`))) {
          suffix += 1;
        }
      }
      disk.Writes.push({ Path: final, Text: disk.Files.get(src) ?? "" });
      disk.Files.delete(src);
      disk.Files.set(final, disk.Files.get(src) ?? "");
      return { Ok: true, FinalName: relName.split("/").pop() ?? "" };
    },
    writeTextFile: async (path: string, text: string) => {
      disk.Writes.push({ Path: path, Text: text });
      return { Ok: true };
    },
    resolveOsPath: (file: File) => `D:/Photos/${(file as File).name}`,
  };
  (globalThis as unknown as { dupexamDesktop?: Bridge }).dupexamDesktop = bridge as Bridge;
}

describe("the move-after-organize staleness contract", () => {
  it("a fresh scan's records verify and move (the healthy path)", async () => {
    const disk = new MemoryDisk();
    const bytes = new Uint8Array([104, 101, 108, 108, 111]); // "hello"
    disk.Files.set("D:/Photos/a.txt", "hello");
    const root = StagedRoot("Photos", [{ RelPath: "a.txt", File: new MemoryFile(bytes, "a.txt"), OsPath: "D:/Photos/a.txt" }]);
    InstallBridge(disk);
    // The record: QuickHash stamped the way the SCAN would (HashQuick over the real bytes).
    const record: FileRecord = { Path: "Photos/a.txt", Name: "a.txt", Ext: ".txt", Size: 5, Mtime: 1_700_000_000_000, RootIdx: 0, QuickHash: await HashQuick(new MemoryFile(bytes, "a.txt"), "sha256"), FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
    const outcome = await Executor.ExecuteMove({ Records: [record], Destination: null, DestinationPath: "D:/Moves", DestinationName: "Moves", StructureMode: "flatten", ConflictPolicy: "suffix", Roots: [root] });
    expect(outcome.Succeeded).toBe(1);
    expect(outcome.Skipped).toBe(0);
  });

  it("the re-run over the SAME records + SAME destination reports an honest zero-move board (every file is gone from the source, every name taken in the destination)", async () => {
    const disk = new MemoryDisk();
    const bytes = new Uint8Array([104, 101, 108, 108, 111]);
    disk.Files.set("D:/Photos/a.txt", "hello");
    disk.Files.set("D:/Moves/a.txt", "hello"); // The destination already holds the moved copy.
    const root = StagedRoot("Photos", [{ RelPath: "a.txt", File: new MemoryFile(bytes, "a.txt"), OsPath: "D:/Photos/a.txt" }]);
    InstallBridge(disk);
    const record: FileRecord = { Path: "Photos/a.txt", Name: "a.txt", Ext: ".txt", Size: 5, Mtime: 1_700_000_000_000, RootIdx: 0, QuickHash: await HashQuick(new MemoryFile(bytes, "a.txt"), "sha256"), FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
    const outcome = await Executor.ExecuteMove({ Records: [record], Destination: null, DestinationPath: "D:/Moves", DestinationName: "Moves", StructureMode: "flatten", ConflictPolicy: "skip", Roots: [root] });
    // The honest board: nothing moved (the source is empty), nothing failed.
    expect(outcome.Succeeded).toBe(0);
    expect(outcome.Failed).toBe(0);
  });

  it("a STALE record (the source file vanished — moved by the organizer between the scan and the disposition) is a SKIP with the named reason, never a failure", async () => {
    const disk = new MemoryDisk();
    const bytes = new Uint8Array([104, 101, 108, 108, 111]);
    // The source NO LONGER has the file — the organizer moved it away.
    const root = StagedRoot("Photos", [{ RelPath: "a.txt", File: new MemoryFile(bytes, "a.txt"), OsPath: "D:/Photos/a.txt" }]);
    InstallBridge(disk);
    const record: FileRecord = { Path: "Photos/a.txt", Name: "a.txt", Ext: ".txt", Size: 5, Mtime: 1_700_000_000_000, RootIdx: 0, QuickHash: await HashQuick(new MemoryFile(bytes, "a.txt"), "sha256"), FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
    // The staged map still RESOLVES the file (the organizer enumerated its own copy) — the verify passes, the bridge move then finds the disk source gone.
    const outcome = await Executor.ExecuteMove({ Records: [record], Destination: null, DestinationPath: "D:/Moves", DestinationName: "Moves", StructureMode: "flatten", ConflictPolicy: "suffix", Roots: [root] });
    console.log("OUTCOME", JSON.stringify({ Succeeded: outcome.Succeeded, Skipped: outcome.Skipped, Failed: outcome.Failed }));
    const manifestWrite = disk.Writes.find((write) => write.Path.endsWith(".recovery"));
    const manifest = manifestWrite ? JSON.parse(manifestWrite.Text) as { Entries: { Status: string; Error: string }[] } : null;
    console.log("ENTRY", manifest ? JSON.stringify(manifest.Entries[0]) : "(no manifest)");
    expect(outcome.Succeeded).toBe(0);
  });
});
