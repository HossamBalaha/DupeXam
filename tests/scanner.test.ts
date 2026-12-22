/** The scanner criteria-compilation tests — the engine surface this suite covers. */
import { describe, expect, it } from "vitest";
import { GrantedRoot } from "@/lib/dupexam/fs-compat";
import { Scanner } from "@/lib/dupexam/scanner";
import type { ScanCriteria } from "@/lib/dupexam/types";

/** The criteria fixture. */
function Criteria(patch: Partial<ScanCriteria> = {}): ScanCriteria {
  return { MinSize: "0 B", MaxSize: "", Exts: "", Exclude: "", Includes: "", SkipHidden: false, SkipZero: false, Similar: false, ScoreMin: 70, TimeHorizon: 180, VerifyBytes: false, ...patch };
}

describe("Scanner.BuildFilters — size parsing", () => {
  it("rejects garbage instead of parseFloat-grabbing it", () => {
    // "kb1" used to become a 1024-byte floor via parseFloat("kb1"→NaN→0 path grabbing the 1); ParseSize returns 0 for unparseable text.
    const filters = Scanner.BuildFilters(Criteria({ MinSize: "kb1" }));
    expect(filters.MinSize).toBe(0);
    expect(filters.SizeDiagnostics.Min).toBeTruthy();
  });
  it("accepts the spaced and unitless forms", () => {
    expect(Scanner.BuildFilters(Criteria({ MinSize: "1 KB" })).MinSize).toBe(1024);
    expect(Scanner.BuildFilters(Criteria({ MinSize: "4096" })).MinSize).toBe(4096);
    expect(Scanner.BuildFilters(Criteria({ MinSize: "1.5 MB" })).MinSize).toBe(Math.round(1.5 * 1024 * 1024));
  });
});

describe("Scanner.BuildFilters — extension normalization", () => {
  it("drops invalid tokens instead of fabricating garbage extensions", () => {
    const filters = Scanner.BuildFilters(Criteria({ Exts: "pdf, PNG, @#, tar.gz, , docx" }));
    expect(filters.Exts).toEqual([".pdf", ".png", ".tar.gz", ".docx"]);
    expect(filters.ExtsDropped).toBe(true);
  });
});

describe("Scanner.BuildFilters — per-root exclusion", () => {
  it("root:pattern targets one root only", () => {
    const filters = Scanner.BuildFilters(Criteria({ Exclude: "Scratch:*.tmp, {node_modules,.git}" }));
    // The Scratch rule matches its root only.
    expect(filters.ExcludeDir("Scratch/cache/junk.tmp", "Scratch")).toBe(true);
    expect(filters.ExcludeDir("Library/cache/tmp", "Library")).toBe(false);
    // The global brace group still applies everywhere.
    expect(filters.ExcludeDir("Library/node_modules/x", "Library")).toBe(true);
    expect(filters.Accepts("Library/keep.txt", "keep.txt", "keep.txt", 10, "Library")).toBe(true);
  });
  it("globs with {a,b} alternation translate", () => {
    const filters = Scanner.BuildFilters(Criteria({ Exclude: "{node_modules,.git,.dupexam-trash}" }));
    expect(filters.ExcludeDir("Root/node_modules/anything", "Root")).toBe(true);
    expect(filters.ExcludeDir("Root/src/app.ts", "Root")).toBe(false);
  });
});

describe("Scanner.BuildFilters — hidden names", () => {
  it("dot-files are skipped under SkipHidden; normal files pass", () => {
    const filters = Scanner.BuildFilters(Criteria({ SkipHidden: true }));
    expect(filters.Accepts("R/.gitignore", ".gitignore", ".gitignore", 10, "R")).toBe(false);
    expect(filters.Accepts("R/notes.txt", "notes.txt", "notes.txt", 10, "R")).toBe(true);
  });
});

describe("Scanner.BuildFilters — the size bounds", () => {
  it("bounds apply on both ends with zero-byte skipping", () => {
    const filters = Scanner.BuildFilters(Criteria({ MinSize: "1 KB", MaxSize: "1 MB", SkipZero: true }));
    expect(filters.Accepts("R/a", "a", "a", 512, "R")).toBe(false);
    expect(filters.Accepts("R/b", "b", "b", 2048, "R")).toBe(true);
    expect(filters.Accepts("R/c", "c", "c", 2 * 1024 * 1024, "R")).toBe(false);
    expect(filters.Accepts("R/z", "z", "z", 0, "R")).toBe(false);
  });
});

describe("Scanner.BuildFilters — segment-matched literal excludes", () => {
  it("a plain literal matches whole folder/file names, never substrings", () => {
    // "build" must prune a folder NAMED build but not "buildoutput" (the old substring match over-excluded).
    const filters = Scanner.BuildFilters(Criteria({ Exclude: "build" }));
    expect(filters.ExcludeDir("Root/build", "Root")).toBe(true);
    expect(filters.ExcludeDir("Root/buildoutput/x", "Root")).toBe(false);
    expect(filters.Accepts("Root/buildoutput/notes.txt", "notes.txt", "notes.txt", 10, "Root")).toBe(true);
    // A file named exactly like the token still matches (its own segment).
    expect(filters.Accepts("Root/build", "build", "build", 10, "Root")).toBe(false);
  });
  it("multi-segment literals match the whole path chain", () => {
    const filters = Scanner.BuildFilters(Criteria({ Exclude: "Photos/2024" }));
    expect(filters.ExcludeDir("Root/Photos/2024", "Root")).toBe(true);
    expect(filters.ExcludeDir("Root/Photos/2024old", "Root")).toBe(false);
    expect(filters.ExcludeDir("Root/Photos/2025", "Root")).toBe(false);
  });
  it("wildcard tokens keep their glob semantics (unanchored suffix matches)", () => {
    const filters = Scanner.BuildFilters(Criteria({ Exclude: "*.tmp" }));
    expect(filters.Accepts("Root/deep/cache.tmp", "cache.tmp", "cache.tmp", 10, "Root")).toBe(false);
    expect(filters.Accepts("Root/keep.txt", "keep.txt", "keep.txt", 10, "Root")).toBe(true);
  });
  it("the root-level gate: an exclude token naming a granted root excludes THAT root", () => {
    // ExcludeDir(bareRootName) is the gate Scanner.Run consults before walking a root.
    const filters = Scanner.BuildFilters(Criteria({ Exclude: "Backup" }));
    expect(filters.ExcludeDir("Backup", "Backup")).toBe(true);
    expect(filters.ExcludeDir("Library", "Library")).toBe(false);
  });
});

describe("Scanner.BuildFilters — includes keep the segment semantics", () => {
  it("a literal include matches whole segments", () => {
    const filters = Scanner.BuildFilters(Criteria({ Includes: "src" }));
    expect(filters.Accepts("Root/src/a.ts", "a.ts", "a.ts", 10, "Root")).toBe(true);
    expect(filters.Accepts("Root/srcarchive/b.ts", "b.ts", "b.ts", 10, "Root")).toBe(false);
    expect(filters.Accepts("Root/other/c.ts", "c.ts", "c.ts", 10, "Root")).toBe(false);
  });
});

describe("GrantedRoot.Enumerate — the vanished-directory skip", () => {
  /** A fake FS-API directory handle: values() yields the given handle-shaped children, or rejects for a folder that vanished mid-scan. */
  function FakeDir(name: string, children: unknown[], reject?: Error): FileSystemDirectoryHandle {
    // The rejecting or yielding async iterator values() hands the walk.
    const iterator = async function* () {
      if (reject) {
        throw reject;
      }
      for (const child of children) {
        yield child;
      }
    };
    return { kind: "directory", name, values: iterator } as unknown as FileSystemDirectoryHandle;
  }
  /** A fake file child (kind + name + the getFile() the walk stats). */
  function FakeFile(name: string): unknown {
    return { kind: "file", name, getFile: async () => new File([new Uint8Array([1])], name) };
  }
  it("skips a directory that rejects mid-scan — the reason is named, the rest of the tree survives", async () => {
    // The vanished subdirectory (its iterator rejects with the NotFoundError the File System Access API throws) beside a healthy sibling.
    const goneValues = async function* () {
      throw new Error("A requested file or directory could not be found at the time an operation was processed.");
    };
    const keptValues = async function* () {
      yield FakeFile("a.txt");
    };
    const rootHandle = FakeDir("root", [
      { kind: "directory", name: "gone", values: goneValues },
      { kind: "directory", name: "kept", values: keptValues },
    ]);
    const root = new GrantedRoot("Photos", rootHandle, "fsapi");
    const skipped: { rel: string; reason: string }[] = [];
    const seen: string[] = [];
    // The walk must COMPLETE (the old path let the iterator's rejection abort the whole scan with "Scan failed").
    for await (const entry of root.Enumerate(undefined, (rel, reason) => skipped.push({ rel, reason }))) {
      seen.push(entry.RelPath);
    }
    expect(seen).toEqual(["kept/a.txt"]);
    expect(skipped.length).toBe(1);
    expect(skipped[0].rel).toBe("gone");
    expect(skipped[0].reason).toContain("could not be found");
  });
  it("a root grant that refuses entirely ends that root gracefully — the callback names the root itself", async () => {
    const rootHandle = FakeDir("root", [], new Error("A requested file or directory could not be found at the time an operation was processed."));
    const root = new GrantedRoot("Photos", rootHandle, "fsapi");
    const skipped: { rel: string; reason: string }[] = [];
    const seen: string[] = [];
    for await (const entry of root.Enumerate(undefined, (rel, reason) => skipped.push({ rel, reason }))) {
      seen.push(entry.RelPath);
    }
    expect(seen).toEqual([]);
    expect(skipped.length).toBe(1);
    expect(skipped[0].rel).toBe("");
    expect(skipped[0].reason).toContain("could not be found");
  });
});

describe("Scanner.Run — the filtered-out counter", () => {
  /** A fake FS-API directory handle yielding the given handle-shaped children. */
  function FakeDir(name: string, children: unknown[]): FileSystemDirectoryHandle {
    const iterator = async function* () {
      for (const child of children) {
        yield child;
      }
    };
    return { kind: "directory", name, values: iterator } as unknown as FileSystemDirectoryHandle;
  }
  /** A fake file child with a chosen size. */
  function FakeFile(name: string, bytes: number): unknown {
    return { kind: "file", name, getFile: async () => new File([new Uint8Array(bytes)], name) };
  }
  it("reports every criteria rejection through the progress callback's filtered count", async () => {
    // One kept file, one hidden (dot-prefixed), one below the size floor, one wrong extension — the walker SEES all four, keeps one, filters three.
    const rootHandle = FakeDir("root", [
      FakeFile("kept.txt", 100),
      FakeFile(".hidden.txt", 100),
      FakeFile("tiny.txt", 1),
      FakeFile("photo.jpg", 100),
    ]);
    const root = new GrantedRoot("Photos", rootHandle, "fsapi");
    const scanRoot: import("@/lib/dupexam/types").ScanRoot = { Name: "Photos", Handle: rootHandle, Mode: "fsapi", Granted: root, FileCount: -1, Synthetic: false, Seed: 0 };
    const files: import("@/lib/dupexam/types").FileRecord[] = [];
    let lastFiltered = -1;
    const ok = await Scanner.Run(
      [scanRoot],
      files,
      { MinSize: "10 B", MaxSize: "", Exts: "txt", Exclude: "", Includes: "", SkipHidden: true, SkipZero: false, Similar: false, ScoreMin: 0, TimeHorizon: 180, VerifyBytes: false },
      (seen, bytes, filtered) => { lastFiltered = filtered; if (seen < 0 || bytes < 0) { throw new Error("negative progress"); } },
      () => false,
      () => false,
    );
    expect(ok).toBe(true);
    expect(files.length).toBe(1);
    expect(files[0].Name).toBe("kept.txt");
    // The final filtered count names every rejection (hidden + size + extension) — the count that explains "Files seen 69,500" against a staged "69,828".
    expect(lastFiltered).toBe(3);
  });
});
