/** The session-fix regression suite — the contracts behind the checkpoint reachability gate, the changed-source move and the ZIP-child magic refinement. */
import { describe, expect, it } from "vitest";
import { CheckpointRootsAccessible } from "@/components/dupexam/ide-scan";
import { Executor } from "@/lib/dupexam/executor";
import { ComputeFingerprint } from "@/lib/dupexam/organizer-fingerprint";
import { HashQuick } from "@/lib/dupexam/worker-core";
import type { FileRecord, ScanRoot } from "@/lib/dupexam/types";

/** The staged input root (the desktop input-grant shape). */
function StagedRoot(name: string, entries: { RelPath: string; File: File }[]): ScanRoot {
  const staged = new Map(entries.map((entry) => [entry.RelPath, { File: entry.File, relPath: entry.RelPath }]));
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

describe("the checkpoint reachability gate", () => {
  it("offers the checkpoint only while every root is granted or restorable from a saved session snapshot", () => {
    expect(CheckpointRootsAccessible(["Photos"], [{ Name: "Photos" }], [])).toBe(true);
    expect(CheckpointRootsAccessible(["photos"], [{ Name: "PHOTOS" }], [])).toBe(true);
    expect(CheckpointRootsAccessible(["Helpers for Z.ai"], [], ["Helpers for Z.ai"])).toBe(true);
    expect(CheckpointRootsAccessible(["Helpers for Z.ai"], [], [])).toBe(false);
    expect(CheckpointRootsAccessible(["A", "B"], [{ Name: "A" }], ["B"])).toBe(true);
    expect(CheckpointRootsAccessible(["A", "B", "C"], [{ Name: "A" }], ["B"])).toBe(false);
  });
});

describe("the changed-source move (the fresh-bytes contract)", () => {
  it("moves a file whose bytes changed since the scan — the manifest entry carries the CURRENT size and a fresh SHA-256, never a skip", async () => {
    const root = StagedRoot("Photos", [{ RelPath: "a.txt", File: new File([new Uint8Array([1, 2, 3, 4, 5])], "a.txt", { lastModified: 1_700_000_000_000 }) }]);
    // The scan-time digest was computed over DIFFERENT bytes (the file has since changed: new content, same path).
    const staleRecord: FileRecord = { Path: "Photos/a.txt", Name: "a.txt", Ext: ".txt", Size: 5, Mtime: 1_700_000_000_000, RootIdx: 0, QuickHash: await HashQuick(new File([new Uint8Array([9, 9, 9, 9, 9])], "a.txt"), "sha256"), FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
    const manifestWrites: string[] = [];
    const bridge = {
      isDesktop: true,
      moveFile: async (src: string, destRoot: string, relName: string) => ({ Ok: true, FinalName: relName.split("/").pop() ?? "" }),
      writeTextFile: async (_dir: string, name: string, text: string) => { manifestWrites.push(name); manifestWrites.push(text); return { Ok: true }; },
      resolveOsPath: (file: File) => `D:/Photos/${(file as File).name}`,
    };
    (globalThis as unknown as { dupexamDesktop?: unknown }).dupexamDesktop = bridge;
    const outcome = await Executor.ExecuteMove({ Records: [staleRecord], Destination: null, DestinationPath: "D:/Moves", DestinationName: "Moves", StructureMode: "flatten", ConflictPolicy: "suffix", Roots: [root] });
    delete (globalThis as unknown as { dupexamDesktop?: unknown }).dupexamDesktop;
    expect(outcome.Succeeded).toBe(1);
    expect(outcome.Skipped).toBe(0);
    expect(outcome.MovedChanged).toBe(1);
    const manifest = JSON.parse(manifestWrites[manifestWrites.length - 1]);
    expect(manifest.Entries[0].Status).toBe("OK");
    expect(manifest.Entries[0].Size).toBe(5);
    expect(manifest.Entries[0].Error).toContain("CURRENT bytes");
  });
  it("still skips a vanished source as a stale row (never a failure)", async () => {
    const goneRoot = StagedRoot("Photos", []);
    const record: FileRecord = { Path: "Photos/gone.txt", Name: "gone.txt", Ext: ".txt", Size: 5, Mtime: 1_700_000_000_000, RootIdx: 0, QuickHash: "abc", FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
    const bridge = { isDesktop: true, moveFile: async () => ({ Ok: true }), writeTextFile: async () => ({ Ok: true }), resolveOsPath: () => "" };
    (globalThis as unknown as { dupexamDesktop?: unknown }).dupexamDesktop = bridge;
    const outcome = await Executor.ExecuteMove({ Records: [record], Destination: null, DestinationPath: "D:/Moves", DestinationName: "Moves", StructureMode: "flatten", ConflictPolicy: "suffix", Roots: [goneRoot] });
    delete (globalThis as unknown as { dupexamDesktop?: unknown }).dupexamDesktop;
    expect(outcome.Succeeded).toBe(0);
    expect(outcome.Skipped).toBe(1);
    expect(outcome.VanishedPaths).toEqual(["Photos/gone.txt"]);
  });
});

describe("the magic-byte refinement", () => {
  it("a ZIP child refines by extension — a .docx detects as Word documents, an .iso probes its offset-0x8001 signature on demand", async () => {
    const zipHead = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array(28).fill(0)]);
    const docxFingerprint = await ComputeFingerprint({ Kind: "Fingerprint", Id: 0, Idx: 0, File: new File([zipHead], "letter.docx"), ByteSampleBytes: 8192, TextSampleChars: 4096 });
    expect(docxFingerprint.Fingerprint?.Magic).toBe("Word documents (ZIP)");
    // The ISO signature lives at 0x8001 — a head sample can never reach it; the on-demand probe reads it.
    const isoBytes = new Uint8Array(0x8010).fill(0);
    isoBytes.set([0x43, 0x44, 0x30, 0x30, 0x31], 0x8001);
    const isoFingerprint = await ComputeFingerprint({ Kind: "Fingerprint", Id: 1, Idx: 1, File: new File([isoBytes], "disk.iso"), ByteSampleBytes: 8192, TextSampleChars: 4096 });
    expect(isoFingerprint.Fingerprint?.Magic).toBe("ISO disk images");
  });
});
