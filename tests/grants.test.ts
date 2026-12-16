/** The folder-grant regression suite: the dropped-directory resolution (the REAL folder name and the REAL relative structure on every provider), the legacy entry-tree walk's 100-batch drain contract, the file-kind alignment between the items and the files lists, the desktop OS-path stamp from the parallel dropped-directory File, and the scan runner's hard-cancel surface. */

import { describe, expect, it, afterEach } from "vitest";
import { ResolveDroppedDirectories } from "@/lib/dupexam/fs-compat";
import { CreateScanRunner } from "@/components/dupexam/ide-scan";
import type { IdeState } from "@/components/dupexam/ide-types";

/** The legacy file-entry fixture (the Firefox/Safari walk reads name, isFile and the file callback). */
function FileEntryFixture(name: string, bytes = new Uint8Array([1, 2, 3])): FileSystemFileEntry {
  // The minimal entry shape cast through unknown (the walk only touches name/isFile/file).
  return { name, isFile: true, isDirectory: false, file: (resolve: (file: File) => void) => resolve(new File([bytes as unknown as BlobPart], name)) } as unknown as FileSystemFileEntry;
}

/** The legacy directory-entry fixture (the reader returns the children in batches of the given size, ending with the empty read that signals the end). */
function DirectoryEntryFixture(name: string, children: FileSystemEntry[], batchSize = 100): FileSystemDirectoryEntry {
  // The read cursor (each readEntries call returns the NEXT batch — the real reader's 100-entry contract).
  let cursor = 0;
  const reader = {
    readEntries: (resolve: (entries: FileSystemEntry[]) => void) => {
      const batch = children.slice(cursor, cursor + batchSize);
      cursor += batchSize;
      resolve(batch);
    },
  } as unknown as FileSystemDirectoryReader;
  return { name, isFile: false, isDirectory: true, createReader: () => reader } as unknown as FileSystemDirectoryEntry;
}

/** The legacy directory tree (a root with two nested files and one subfolder file). */
function NestedDirectoryFixture(name: string): FileSystemDirectoryEntry {
  // The subfolder's child.
  const sub = DirectoryEntryFixture("sub", [FileEntryFixture("c.jpg")]);
  // The root: a.jpg, b.jpg at the top level plus the subfolder.
  return DirectoryEntryFixture(name, [FileEntryFixture("a.jpg"), FileEntryFixture("b.png"), sub]);
}

/** One fake DataTransfer over the given items and their parallel files. */
function DropFixture(items: DataTransferItem[], files: File[]): DataTransfer {
  return { items, files } as unknown as DataTransfer;
}

/** One legacy file-kind item whose webkitGetAsEntry resolves the entry (the Firefox/Safari path). */
function LegacyItem(entry: FileSystemEntry | null): DataTransferItem {
  return { kind: "file", webkitGetAsEntry: () => entry } as unknown as DataTransferItem;
}

/** One modern file-kind item whose getAsFileSystemHandle resolves the handle (the Chromium/Electron path). */
function HandleItem(handle: { kind: string; name: string } | null): DataTransferItem {
  return { kind: "file", getAsFileSystemHandle: () => Promise.resolve(handle as unknown as FileSystemHandle | null) } as unknown as DataTransferItem;
}

/** One string-kind item (a text/plain drop shares the items list — the alignment must skip it). */
function TextItem(): DataTransferItem {
  return { kind: "string" } as unknown as DataTransferItem;
}

/** The minimal desktop-bridge fixture (only the members the drop path reads). */
function InstallMinimalBridge(osPaths: Map<File, string>): void {
  (globalThis as unknown as { dupexamDesktop?: unknown }).dupexamDesktop = {
    isDesktop: true,
    resolveOsPath: (file: File) => osPaths.get(file) ?? "",
  };
}

afterEach(() => {
  // The bridge teardown (a leaking fixture would flip the NEXT test's provider probes).
  delete (globalThis as unknown as { dupexamDesktop?: unknown }).dupexamDesktop;
});

describe("the dropped-directory resolution", () => {
  it("grants a legacy-entry folder drop under its REAL name with the REAL relative structure", async () => {
    // The nested tree fixture (a.jpg, b.png, sub/c.jpg).
    const entry = NestedDirectoryFixture("Photos");
    const drop = DropFixture([LegacyItem(entry)], []);
    // The resolution.
    const roots = await ResolveDroppedDirectories(drop);
    // The contract: one input root, the real name, the nested relative paths preserved.
    expect(roots.length).toBe(1);
    expect(roots[0].Name).toBe("Photos");
    expect(roots[0].Mode).toBe("input");
    expect([...roots[0].Files.keys()].sort()).toEqual(["a.jpg", "b.png", "sub/c.jpg"]);
  });

  it("drains the reader's 100-batch contract (a 250-child folder stages every file, not just the first 100)", async () => {
    // The 250 children.
    const children: FileSystemEntry[] = [];
    for (let i = 0; i < 250; i += 1) {
      children.push(FileEntryFixture(`f${i}.dat`));
    }
    const entry = DirectoryEntryFixture("Big", children);
    const drop = DropFixture([LegacyItem(entry)], []);
    // The resolution.
    const roots = await ResolveDroppedDirectories(drop);
    // The contract: every child staged (100 + 100 + 50).
    expect(roots.length).toBe(1);
    expect(roots[0].Files.size).toBe(250);
  });

  it("stamps the desktop OS path from the parallel dropped-directory File on the handle path", async () => {
    // The parallel zero-byte directory File (the Electron drop payload).
    const dirFile = new File([new Uint8Array(0)], "Photos");
    // The bridge mapping: the directory File resolves to the FOLDER's own absolute location.
    InstallMinimalBridge(new Map([[dirFile, "C:/Users/demo/Photos"]]));
    const drop = DropFixture([HandleItem({ kind: "directory", name: "Photos" })], [dirFile]);
    // The resolution.
    const roots = await ResolveDroppedDirectories(drop);
    // The contract: an fsapi root carrying the real name AND the absolute disk path (the reveal, the move and the restore all resolve over it).
    expect(roots.length).toBe(1);
    expect(roots[0].Name).toBe("Photos");
    expect(roots[0].Mode).toBe("fsapi");
    expect(roots[0].OsPath).toBe("C:/Users/demo/Photos");
  });

  it("leaves the OS path null when no desktop bridge exists (the plain browser handle grant)", async () => {
    // The parallel File exists but no bridge is installed.
    const dirFile = new File([new Uint8Array(0)], "Photos");
    const drop = DropFixture([HandleItem({ kind: "directory", name: "Photos" })], [dirFile]);
    // The resolution.
    const roots = await ResolveDroppedDirectories(drop);
    // The contract: the grant still lands (the name and the reads work); the OS path stays null and the desktop-only operations degrade honestly.
    expect(roots.length).toBe(1);
    expect(roots[0].Name).toBe("Photos");
    expect(roots[0].OsPath).toBeNull();
  });

  it("aligns files[k] with the k-th FILE-KIND item when a string item shares the drop", async () => {
    // The bridge mapping keyed by the parallel File.
    const dirFile = new File([new Uint8Array(0)], "Photos");
    InstallMinimalBridge(new Map([[dirFile, "D:/Media/Photos"]]));
    // A text/plain item precedes the file item — the raw index would mispair the files list.
    const drop = DropFixture([TextItem(), HandleItem({ kind: "directory", name: "Photos" })], [dirFile]);
    // The resolution.
    const roots = await ResolveDroppedDirectories(drop);
    // The contract: the parallel File still resolves to the FOLDER's path (the ordinal alignment, not the raw index).
    expect(roots.length).toBe(1);
    expect(roots[0].OsPath).toBe("D:/Media/Photos");
  });

  it("grants NOTHING for a plain dropped file (the virtual staging stays FilesFromDrop's job)", async () => {
    // A file-kind item whose entry is a FILE (not a directory).
    const fileEntry = FileEntryFixture("loose.jpg");
    const drop = DropFixture([LegacyItem(fileEntry)], []);
    // The resolution.
    const roots = await ResolveDroppedDirectories(drop);
    // The contract: directories only — a loose file never produces a fake folder root here.
    expect(roots.length).toBe(0);
  });

  it("skips a directory whose walk fails without breaking the sibling grants", async () => {
    // The failing root (its reader rejects — a vanished tree).
    const failing = {
      name: "Gone",
      isFile: false,
      isDirectory: true,
      createReader: () => ({ readEntries: (_resolve: (entries: FileSystemEntry[]) => void, reject: (error: unknown) => void) => reject(new Error("vanished")) }),
    } as unknown as FileSystemDirectoryEntry;
    // The healthy sibling.
    const healthy = NestedDirectoryFixture("Healthy");
    const drop = DropFixture([LegacyItem(failing), LegacyItem(healthy)], []);
    // The resolution.
    const roots = await ResolveDroppedDirectories(drop);
    // The contract: the failing folder grants nothing; the sibling lands whole.
    expect(roots.length).toBe(1);
    expect(roots[0].Name).toBe("Healthy");
    expect(roots[0].Files.size).toBe(3);
  });
});

describe("the scan runner's hard-cancel surface", () => {
  it("exposes CancelInFlight (the provider's CancelScan terminates the in-flight hash lanes through it)", () => {
    // The runner deps (stubs — the surface test never starts a scan).
    const state = { scanLocked: true, roots: [], criteria: { ScoreMin: 70, TimeHorizon: 180 } } as unknown as IdeState;
    const runner = CreateScanRunner({
      ReadState: () => state,
      WriteState: () => undefined,
      scanAbort: { current: false },
      scanPaused: { current: false },
      RegisterPauseWaiter: () => Promise.resolve(),
      Toast: () => undefined,
      SetSuggestion: () => undefined,
    });
    // The contract: the hard-cancel handle exists as a callable member of the runner's surface.
    expect(typeof runner.CancelInFlight).toBe("function");
    // The no-op contract: a cancel with no scan in flight settles without throwing.
    expect(() => runner.CancelInFlight()).not.toThrow();
  });
});
