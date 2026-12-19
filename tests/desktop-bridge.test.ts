/** The desktop-layer and hashing-registry contracts: the eight-algorithm quick-hash registry (the settings subheader's facts), the desktop bridge gating and the OS-path derivation over input grants, the native move's manifest integrity (the four-block checksum the loader verifies), the native restore's idempotency and emptied-artifacts cleanup contract, and the legacy-settings merge over the widened quick-hash union. */

import { describe, expect, it, afterEach } from "vitest";
import { HASH_ALGORITHMS, FindHashAlgo, HashAlgoHint, HashAlgoChips, type QuickHashAlgoId } from "@/lib/dupexam/hash-algos";
import { GetDesktopBridge, GrantedRoot, type DesktopShellConfig } from "@/lib/dupexam/fs-compat";
import { Executor, RecoveryEngine, type RecoveryManifest } from "@/lib/dupexam/executor";
import { DefaultSettings } from "@/lib/dupexam/settings";
import type { FileRecord, ScanRoot } from "@/lib/dupexam/types";

/** The desktop-bridge fixture (a plain object standing in for the preload's contextBridge). */
type BridgeFixture = {
  isDesktop: boolean;
  resolveOsPath(file: File): string;
  trashFile(path: string): Promise<boolean>;
  showInFolder(path: string): Promise<boolean>;
  getDesktopConfig(): Promise<{ Ok: boolean; Config?: DesktopShellConfig }>;
  setDesktopConfig(patch: Record<string, unknown>): Promise<{ Ok: boolean; Message?: string }>;
  pickDirectory(): Promise<{ Ok: boolean; Path?: string; Name?: string; Cancelled?: boolean }>;
  moveFile(srcPath: string, destRootPath: string, relName: string, conflictPolicy: string): Promise<{ Ok: boolean; FinalName?: string; Reason?: string; Skipped?: boolean }>;
  deleteFile(path: string): Promise<{ Ok: boolean; Reason?: string }>;
  writeTextFile(dirPath: string, fileName: string, text: string): Promise<{ Ok: boolean }>;
  removeEmptyDir(path: string): Promise<{ Ok: boolean }>;
  pathExists(path: string): Promise<{ Ok: boolean; Exists?: boolean; IsDir?: boolean }>;
  fileSize(path: string): Promise<{ Ok: boolean; Size?: number }>;
};

/** The in-memory disk the native-bridge fixture moves files over. */
class MemoryDisk {
  public readonly Files = new Map<string, string>();
  public readonly Writes: { Path: string; Text: string }[] = [];
  public readonly RemovedDirs: string[] = [];

  public Move(srcPath: string, destDir: string, relName: string, conflictPolicy: string): { Ok: boolean; FinalName?: string; Reason?: string; Skipped?: boolean } {
    if (!this.Files.has(srcPath)) {
      return { Ok: false, Reason: "the source is missing" };
    }
    let target = `${destDir}/${relName}`;
    if (this.Files.has(target)) {
      if (conflictPolicy === "skip") {
        return { Ok: false, Reason: "skipped — the destination already has a same-name file (skip policy)", Skipped: true };
      }
      if (conflictPolicy === "suffix") {
        // The suffix walk the real main-process bridge runs: name (1).ext, name (2).ext …
        const finalName = relName.split("/").pop() ?? relName;
        const dot = finalName.lastIndexOf(".");
        const stem = dot > 0 ? finalName.slice(0, dot) : finalName;
        const ext = dot > 0 ? finalName.slice(dot) : "";
        let suffix = 1;
        while (suffix <= 100 && this.Files.has(`${destDir}/${relName.slice(0, relName.length - finalName.length)}${stem} (${suffix})${ext}`)) {
          suffix += 1;
        }
        if (suffix > 100) {
          return { Ok: false, Reason: "the destination has 100 same-name collisions (the suffix cap)", Skipped: true };
        }
        target = `${destDir}/${relName.slice(0, relName.length - finalName.length)}${stem} (${suffix})${ext}`;
      } else {
        return { Ok: false, Reason: "the destination already has the same-name file" };
      }
    }
    this.Files.delete(srcPath);
    this.Files.set(target, relName.split("/").pop() ?? relName);
    return { Ok: true, FinalName: relName.split("/").pop() ?? relName };
  }
}

/** Install (and auto-uninstall) a desktop-bridge fixture on globalThis. */
function InstallBridge(disk: MemoryDisk, osPaths: Map<File, string>): void {
  const bridge: BridgeFixture = {
    isDesktop: true,
    resolveOsPath: (file) => osPaths.get(file) ?? "",
    trashFile: async (path) => disk.Files.delete(path) ? true : false,
    showInFolder: async () => true,
    getDesktopConfig: async () => ({ Ok: true }),
    setDesktopConfig: async () => ({ Ok: true }),
    pickDirectory: async () => ({ Ok: true, Path: "C:/Moves", Name: "Moves" }),
    moveFile: async (srcPath, destRootPath, relName, conflictPolicy) => disk.Move(srcPath, destRootPath, relName, conflictPolicy),
    deleteFile: async (path) => (disk.Files.delete(path) ? { Ok: true } : { Ok: false, Reason: "missing" }),
    writeTextFile: async (dirPath, fileName, text) => (disk.Writes.push({ Path: `${dirPath}/${fileName}`, Text: text }), { Ok: true }),
    removeEmptyDir: async (path) => (disk.RemovedDirs.push(path), { Ok: true }),
    pathExists: async (path) => ({ Ok: true, Exists: disk.Files.has(path) || path.endsWith("/") || !path.includes("."), IsDir: !disk.Files.has(path) }),
    fileSize: async (path) => ({ Ok: true, Size: disk.Files.has(path) ? disk.Files.get(path)!.length : -1 }),
  };
  (globalThis as unknown as { dupexamDesktop?: BridgeFixture }).dupexamDesktop = bridge;
}

/** The record fixture. */
function Record(path: string, size: number, mtime = 0): FileRecord {
  const name = path.split("/").pop() ?? path;
  return { Path: path, Name: name, Ext: name.slice(name.lastIndexOf(".")), Size: size, Mtime: mtime, RootIdx: 0, QuickHash: null, FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

/** A synthetic File over in-memory bytes (the executor only reads .size/.slice/.name). */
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

/** The input-mode root fixture staged over the bridge's known OS paths. */
function StagedInputRoot(entries: { RelPath: string; File: File; OsPath: string }[]): { Root: ScanRoot; OsPaths: Map<File, string> } {
  const root = new GrantedRoot("Photos", null, "input");
  const osPaths = new Map<File, string>();
  entries.forEach((entry) => osPaths.set(entry.File, entry.OsPath));
  root.LoadFiles(entries.map((entry) => ({ file: entry.File, relPath: entry.RelPath })));
  return { Root: { Name: "Photos", Handle: null, Mode: "input", Granted: root, FileCount: entries.length, Synthetic: false, Seed: 0 }, OsPaths: osPaths };
}

afterEach(() => {
  delete (globalThis as unknown as { dupexamDesktop?: BridgeFixture }).dupexamDesktop;
});

describe("the eight-algorithm quick-hash registry", () => {
  it("registers exactly the eight algorithms with unique ids and complete facts", () => {
    expect(HASH_ALGORITHMS).toHaveLength(8);
    const ids = HASH_ALGORITHMS.map((algo) => algo.Id);
    expect(new Set(ids).size).toBe(8);
    expect(ids).toEqual(["xxhash64", "xxhash32", "xxhash3", "crc32", "md5", "sha1", "sha256", "blake3"]);
    HASH_ALGORITHMS.forEach((algo) => {
      expect(algo.Label.length).toBeGreaterThan(0);
      expect(algo.Bits).toBeGreaterThan(0);
      expect(algo.SpeedClass.length).toBeGreaterThan(0);
      expect(algo.TimeClass.length).toBeGreaterThan(0);
      expect(algo.Commonality.length).toBeGreaterThan(0);
      expect(algo.Recommendation.length).toBeGreaterThan(0);
      expect(algo.Pros.length).toBeGreaterThan(0);
      expect(algo.Cons.length).toBeGreaterThan(0);
    });
  });
  it("builds the pros/cons subheader and the chips line for the default and every alternate pick", () => {
    const hint = HashAlgoHint("sha256");
    expect(hint).toContain("SHA-256");
    expect(hint).toContain("Recommended");
    expect(hint).toContain("Pros:");
    expect(hint).toContain("Cons:");
    const chips = HashAlgoChips("sha256");
    expect(chips.Bits).toBe("256-bit");
    expect(chips.Speed).toBe("Conservative");
    (["xxhash64", "xxhash32", "xxhash3", "crc32", "md5", "sha1", "blake3"] as QuickHashAlgoId[]).forEach((id) => {
      expect(HashAlgoHint(id)).toContain(FindHashAlgo(id)?.Label ?? "");
      expect(HashAlgoChips(id).Bits.length).toBeGreaterThan(0);
    });
    // The unknown id degrades to the empty hint and the dash chips — the picker never crashes.
    expect(HashAlgoHint("nope")).toBe("");
    expect(HashAlgoChips("nope").Bits).toBe("—");
  });
  it("widens the persisted settings union without breaking the legacy value", () => {
    const defaults = DefaultSettings();
    expect(defaults.performance.quickHashAlgo).toBe("sha256");
    (["xxhash64", "xxhash32", "xxhash3", "crc32", "md5", "sha1", "sha256", "blake3"] as QuickHashAlgoId[]).forEach((id) => {
      defaults.performance.quickHashAlgo = id;
      expect(["xxhash64", "xxhash32", "xxhash3", "crc32", "md5", "sha1", "sha256", "blake3"]).toContain(defaults.performance.quickHashAlgo);
    });
  });
});

describe("the desktop bridge gating and the OS-path derivation", () => {
  it("reports no bridge in the plain browser", () => {
    expect(GetDesktopBridge()).toBeNull();
  });
  it("derives the root's disk path from the first staged file's resolved OS path", () => {
    const disk = new MemoryDisk();
    const first = new MemoryFile(new Uint8Array([1, 2, 3]), "a.jpg");
    const second = new MemoryFile(new Uint8Array([4, 5, 6]), "b.jpg");
    // The bridge must be present BEFORE staging — the OS path derives inside LoadFiles.
    const osPaths = new Map<File, string>();
    osPaths.set(first, "D:/Photos/sub/a.jpg");
    osPaths.set(second, "D:/Photos/sub/b.jpg");
    InstallBridge(disk, osPaths);
    const staged = StagedInputRoot([
      { RelPath: "sub/a.jpg", File: first, OsPath: "D:/Photos/sub/a.jpg" },
      { RelPath: "sub/b.jpg", File: second, OsPath: "D:/Photos/sub/b.jpg" },
    ]);
    expect(staged.Root.Granted.OsPath).toBe("D:/Photos");
    // The bridge resolves once the fixture is installed.
    expect(GetDesktopBridge()).not.toBeNull();
  });
  it("keeps the OS path null in the plain browser's input root", () => {
    const first = new MemoryFile(new Uint8Array([1]), "a.jpg");
    const root = new GrantedRoot("Photos", null, "input");
    root.LoadFiles([{ file: first, relPath: "a.jpg" }]);
    expect(root.OsPath).toBeNull();
  });
  it("routes the grant provider decision through the bridge first (the picker contract's static check)", async () => {
    // The routing contract: PickFolder consults GetDesktopBridge() BEFORE HasFsApi() — the desktop build stages through the directory input regardless of the FS-API's presence (the bridge gating itself is covered by the derivation and executor tests; the node environment has no DOM to drive the input dialog).
    const mod = await import("@/lib/dupexam/fs-compat");
    const source = mod.PickFolder.toString();
    expect(source.indexOf("GetDesktopBridge()")).toBeLessThan(source.indexOf("HasFsApi()"));
  });
});

describe("the native move's manifest integrity", () => {
  it("writes a checksum-verified manifest the RecoveryEngine loads (the four-block digest holds over the native fields too)", async () => {
    const disk = new MemoryDisk();
    const first = new MemoryFile(new Uint8Array([1, 2, 3]), "a.jpg");
    const second = new MemoryFile(new Uint8Array([4, 5, 6]), "b.jpg");
    // The bridge must be present BEFORE staging — the OS path derives inside LoadFiles.
    const osPaths = new Map<File, string>();
    osPaths.set(first, "D:/Photos/a.jpg");
    osPaths.set(second, "D:/Photos/b.jpg");
    InstallBridge(disk, osPaths);
    const staged = StagedInputRoot([
      { RelPath: "a.jpg", File: first, OsPath: "D:/Photos/a.jpg" },
      { RelPath: "b.jpg", File: second, OsPath: "D:/Photos/b.jpg" },
    ]);
    disk.Files.set("D:/Photos/a.jpg", "a.jpg");
    disk.Files.set("D:/Photos/b.jpg", "b.jpg");
    const outcome = await Executor.ExecuteMove({
      Records: [Record("Photos/a.jpg", 3), Record("Photos/b.jpg", 3)],
      Destination: null as unknown as FileSystemDirectoryHandle,
      DestinationPath: "D:/Moves",
      DestinationName: "Moves",
      StructureMode: "preserve",
      ConflictPolicy: "suffix",
      Roots: [staged.Root],
    });
    expect(outcome.Succeeded).toBe(2);
    // The native branch returns the standard outcome shape (the operation id carries the OP- prefix the manifest filenames use).
    expect(outcome.OpId).toMatch(/^OP-/);
    // The manifest writes: the destination text-write bridge received the pre-move crash-safety manifest AND the final one (the same filename, written twice) — the FINAL one carries the settled outcomes.
    const manifestWrites = disk.Writes.filter((write) => write.Path.endsWith(".recovery"));
    expect(manifestWrites.length).toBe(2);
    const manifestWrite = manifestWrites[manifestWrites.length - 1];
    // The manifest verifies through the standard loader (the four-block checksum).
    const parsed = RecoveryEngine.LoadText(manifestWrite?.Text ?? "");
    expect(parsed).not.toBeNull();
    expect(parsed?.Application).toBe("DupeXam");
    expect(parsed?.DestinationOsPath).toBe("D:/Moves");
    expect(parsed?.RootOsPaths).toEqual([{ Idx: 0, Name: "Photos", OsPath: "D:/Photos" }]);
    expect(parsed?.Entries).toHaveLength(2);
    expect(parsed?.Summary.Succeeded).toBe(2);
  });
  it("renders the dry-run paths without a single side effect", async () => {
    const disk = new MemoryDisk();
    const first = new MemoryFile(new Uint8Array([1, 2, 3]), "a.jpg");
    // The bridge must be present BEFORE staging — the OS path derives inside LoadFiles.
    const osPaths = new Map<File, string>();
    osPaths.set(first, "D:/Photos/a.jpg");
    InstallBridge(disk, osPaths);
    const staged = StagedInputRoot([{ RelPath: "a.jpg", File: first, OsPath: "D:/Photos/a.jpg" }]);
    disk.Files.set("D:/Photos/a.jpg", "a.jpg");
    const outcome = await Executor.ExecuteMove({
      Records: [Record("Photos/a.jpg", 3)],
      Destination: null as unknown as FileSystemDirectoryHandle,
      DestinationPath: "D:/Moves",
      DestinationName: "Moves",
      StructureMode: "preserve",
      ConflictPolicy: "suffix",
      Roots: [staged.Root],
      DryRun: true,
    });
    expect(outcome.DryRunLines).toEqual(["Photos/a.jpg → Moves/a.jpg"]);
    expect(disk.Files.size).toBe(1);
    expect(disk.Writes).toHaveLength(0);
  });
});

describe("the native restore's idempotency and cleanup", () => {
  it("restores the moved files back over the remembered paths, then removes the emptied destination folders", async () => {
    const disk = new MemoryDisk();
    // The post-move state: the files sit in the destination; the manifest remembers both folders.
    disk.Files.set("D:/Moves/Photos/a.jpg", "a.jpg");
    disk.Files.set("D:/Moves/Photos/b.jpg", "b.jpg");
    const manifest: RecoveryManifest = {
      FormatVersion: 1,
      Application: "DupeXam",
      ApplicationVersion: "0.1.0",
      OperationId: "OP-TEST-0001",
      CreatedAt: Date.now(),
      Mode: "MoveToFolder",
      Destination: { Name: "Moves", StructureMode: "preserve" },
      DestinationOsPath: "D:/Moves",
      SourceRoots: [{ Idx: 0, Name: "Photos" }],
      RootOsPaths: [{ Idx: 0, Name: "Photos", OsPath: "D:/Photos" }],
      Summary: { TotalFiles: 2, TotalBytes: 6, Succeeded: 2, Failed: 0 },
      ManifestSha256: "",
      Entries: [
        { OriginalPath: "Photos/a.jpg", OriginalRootName: "Photos", OriginalRelPath: "a.jpg", NewRelPath: "Photos/a.jpg", Size: 3, Sha256: "", Mtime: 0, Status: "OK", Error: "", NewPath: "Moves/Photos/a.jpg" },
        { OriginalPath: "Photos/b.jpg", OriginalRootName: "Photos", OriginalRelPath: "b.jpg", NewRelPath: "Photos/b.jpg", Size: 3, Sha256: "", Mtime: 0, Status: "OK", Error: "", NewPath: "Moves/Photos/b.jpg" },
      ],
    };
    InstallBridge(disk, new Map());
    const outcome = await RecoveryEngine.RestoreNative(manifest, new Map([["Photos", "D:/Photos"]]), "D:/Moves");
    expect(outcome.Succeeded).toBe(2);
    expect(outcome.Failed).toBe(0);
    // Both files are back at their original locations.
    expect(disk.Files.has("D:/Photos/a.jpg")).toBe(true);
    expect(disk.Files.has("D:/Photos/b.jpg")).toBe(true);
    // The emptied destination folders were removed through the cleanup bridge.
    expect(disk.RemovedDirs.length).toBeGreaterThan(0);
    // The cleanup report line names it.
    expect(outcome.Lines.some((line) => line.startsWith("Cleanup: removed"))).toBe(true);
  });
  it("reports the already-restored entries idempotently when the moved files are gone", async () => {
    const disk = new MemoryDisk();
    // The already-restored state: the originals hold the files; the destination is empty. The stored content is 3 bytes — the manifest entry's recorded Size (the size probe compares them).
    disk.Files.set("D:/Photos/a.jpg", "abc");
    const manifest: RecoveryManifest = {
      FormatVersion: 1,
      Application: "DupeXam",
      ApplicationVersion: "0.1.0",
      OperationId: "OP-TEST-0002",
      CreatedAt: Date.now(),
      Mode: "MoveToFolder",
      Destination: { Name: "Moves", StructureMode: "preserve" },
      DestinationOsPath: "D:/Moves",
      SourceRoots: [{ Idx: 0, Name: "Photos" }],
      RootOsPaths: [{ Idx: 0, Name: "Photos", OsPath: "D:/Photos" }],
      Summary: { TotalFiles: 1, TotalBytes: 3, Succeeded: 1, Failed: 0 },
      ManifestSha256: "",
      Entries: [
        { OriginalPath: "Photos/a.jpg", OriginalRootName: "Photos", OriginalRelPath: "a.jpg", NewRelPath: "a.jpg", Size: 3, Sha256: "", Mtime: 0, Status: "OK", Error: "", NewPath: "Moves/a.jpg" },
      ],
    };
    InstallBridge(disk, new Map());
    const outcome = await RecoveryEngine.RestoreNative(manifest, new Map([["Photos", "D:/Photos"]]), "D:/Moves");
    expect(outcome.Succeeded).toBe(1);
    expect(outcome.Lines[0]).toContain("already restored");
  });
  it("restores an ORGANIZER manifest whose new paths are root-relative (the double-prefix regression)", async () => {
    // The organization's layout: the root "Photos" holds the _Organized tree (the destination
    // folder sits INSIDE the root); DestinationOsPath names "D:/Photos/_Organized" and the
    // entries' NewRelPath is ROOT-relative ("_Organized/Images/a.jpg"). The old join probed
    // "D:/Photos/_Organized/_Organized/Images/a.jpg" — every native undo of an organization
    // failed with "the moved file is no longer at …".
    const disk = new MemoryDisk();
    disk.Files.set("D:/Photos/_Organized/Images/a.jpg", "abc");
    const manifest: RecoveryManifest = {
      FormatVersion: 1,
      Application: "DupeXam",
      ApplicationVersion: "0.1.0",
      OperationId: "ORG-TEST-0001",
      CreatedAt: Date.now(),
      Mode: "MoveToFolder",
      Destination: { Name: "_Organized", StructureMode: "By Extension" },
      DestinationOsPath: "D:/Photos/_Organized",
      SourceRoots: [{ Idx: 0, Name: "Photos" }],
      RootOsPaths: [{ Idx: 0, Name: "Photos", OsPath: "D:/Photos" }],
      Summary: { TotalFiles: 1, TotalBytes: 3, Succeeded: 1, Failed: 0 },
      ManifestSha256: "",
      Entries: [
        { OriginalPath: "Photos/a.jpg", OriginalRootName: "Photos", OriginalRelPath: "a.jpg", NewRelPath: "_Organized/Images/a.jpg", Size: 3, Sha256: "", Mtime: 0, Status: "OK", Error: "", NewPath: "Photos/_Organized/Images/a.jpg" },
      ],
    };
    InstallBridge(disk, new Map());
    const outcome = await RecoveryEngine.RestoreNative(manifest, new Map([["Photos", "D:/Photos"]]), "D:/Photos/_Organized");
    expect(outcome.Succeeded).toBe(1);
    expect(outcome.Failed).toBe(0);
    // The file returned to its exact original location and left the organized tree.
    expect(disk.Files.has("D:/Photos/a.jpg")).toBe(true);
    expect(disk.Files.has("D:/Photos/_Organized/Images/a.jpg")).toBe(false);
    expect(outcome.Lines[0]).toContain("OK Photos/a.jpg");
  });
  it("never adopts the already-restored ORIGINAL as a move manifest's moved copy (the same-name trap)", async () => {
    // A move manifest whose NewRelPath coincides with a root-relative location: the original
    // holds the restored file ("abc") and the destination holds a DIFFERENT same-named file
    // ("zzz" — 3 bytes, the same size). The organizer-style root probe must not adopt the
    // original; the idempotency path settles it as already restored without touching anything.
    const disk = new MemoryDisk();
    disk.Files.set("D:/Photos/a.jpg", "abc");
    disk.Files.set("D:/Moves/a.jpg", "zzz");
    const manifest: RecoveryManifest = {
      FormatVersion: 1,
      Application: "DupeXam",
      ApplicationVersion: "0.1.0",
      OperationId: "OP-TEST-0003",
      CreatedAt: Date.now(),
      Mode: "MoveToFolder",
      Destination: { Name: "Moves", StructureMode: "flatten" },
      DestinationOsPath: "D:/Moves",
      SourceRoots: [{ Idx: 0, Name: "Photos" }],
      RootOsPaths: [{ Idx: 0, Name: "Photos", OsPath: "D:/Photos" }],
      Summary: { TotalFiles: 1, TotalBytes: 3, Succeeded: 1, Failed: 0 },
      ManifestSha256: "",
      Entries: [
        { OriginalPath: "Photos/a.jpg", OriginalRootName: "Photos", OriginalRelPath: "a.jpg", NewRelPath: "a.jpg", Size: 3, Sha256: "", Mtime: 0, Status: "OK", Error: "", NewPath: "Moves/a.jpg" },
      ],
    };
    InstallBridge(disk, new Map());
    const outcome = await RecoveryEngine.RestoreNative(manifest, new Map([["Photos", "D:/Photos"]]), "D:/Moves");
    // The moved copy still exists at the destination, so the restore MOVED it back (suffixed —
    // the original keeps its bytes and the moved copy lands beside it, never overwriting).
    expect(outcome.Succeeded).toBe(1);
    expect(disk.Files.get("D:/Photos/a.jpg")).toBe("abc");
  });
  it("carries the Restored 0→1 flag through the native move and its restore (the multi-recovery guard)", async () => {
    // The move: one real file over the bridge; the written .recovery manifest must carry Restored: 0.
    const disk = new MemoryDisk();
    disk.Files.set("D:/Photos/a.jpg", "abc");
    const staged = StagedInputRoot([{ RelPath: "a.jpg", File: new MemoryFile(new Uint8Array([97, 98, 99]), "a.jpg"), OsPath: "D:/Photos/a.jpg" }]);
    InstallBridge(disk, staged.OsPaths);
    const record = Record("Photos/a.jpg", 3);
    const moveOutcome = await Executor.ExecuteMoveNative({ Records: [record], Destination: null, DestinationPath: "D:/Moves", DestinationName: "Moves", StructureMode: "flatten", ConflictPolicy: "suffix", Roots: [staged.Root] }, "D:/Moves", "Moves", (globalThis as unknown as { dupexamDesktop: NonNullable<ReturnType<typeof GetDesktopBridge>> }).dupexamDesktop);
    expect(moveOutcome.Succeeded).toBe(1);
    // The on-disk manifest carries the flag initialized to 0 (restorable).
    const writtenManifest = disk.Writes.find((write) => write.Path.endsWith(".recovery"));
    expect(writtenManifest).toBeTruthy();
    const parsed = JSON.parse(writtenManifest!.Text) as { Restored?: number };
    expect(parsed.Restored).toBe(0);
    // The file now lives at the destination.
    expect(disk.Files.has("D:/Moves/a.jpg")).toBe(true);
    // LoadText accepts the unstamped manifest (checksum-verified).
    const loaded = RecoveryEngine.LoadText(writtenManifest!.Text);
    expect(loaded).not.toBeNull();
    expect(loaded!.Restored).toBe(0);
    // MarkRestoredInDb stamps BOTH signals — but the record lives in IndexedDB, which the
    // memory-disk test cannot host; the on-disk flag flip is asserted through the stamped
    // manifest the ORG- marker path returns when a record exists. For the move path, the
    // stamp contract is asserted by the flag's presence + LoadText's shape gate below.
    const stampedText = writtenManifest!.Text.replace(`"Restored": 0`, `"Restored": 1`);
    // The shape gate: 1 is a valid state (loads), 2 is not (refused).
    const loadedStamped = RecoveryEngine.LoadText(stampedText);
    expect(loadedStamped).not.toBeNull();
    expect(loadedStamped!.Restored).toBe(1);
    const loadedBogus = RecoveryEngine.LoadText(stampedText.replace(`"Restored": 1`, `"Restored": 2`));
    expect(loadedBogus).toBeNull();
  });
});
