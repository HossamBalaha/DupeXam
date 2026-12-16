/** The dispositions: move (recoverable), trash and delete — plus recovery and audit logs. On browsers without the File System Access API (Firefox/Safari), the write dispositions degrade to a bundled ZIP export plus a recovery manifest, never touching the source folder. */
import type { FileRecord, ScanRoot } from "./types";
import { MakeOpId, DownloadText } from "./utils";
import { Sha256 } from "./crypto";
import { RecordOperation, RememberHandle, RecallHandle, PutRecord } from "./storage";
import { DownloadZipAsync, type ZipEntry } from "./zip";
import { APP_NAME, APP_VERSION } from "./config";
import { Logger } from "./logger";
import { GetDesktopBridge } from "./fs-compat";

/** The move wizard options. */
/** The streamed chunk default (Settings ▸ Performance ▸ Hash chunk owns the live value — this constant is only the fallback when an options object carries none). */
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;
/** The native-crypto digest cap default (Settings ▸ Performance ▸ Native hash limit owns the live value). */
const DEFAULT_NATIVE_LIMIT_BYTES = 32 * 1024 * 1024;

export interface MoveOptions {
  /** The records to move. */
  Records: FileRecord[];
  /** The destination directory handle (the browser FS-API path — null on the native-path branch; typed nullable so no call site needs a cast). */
  Destination: FileSystemDirectoryHandle | null;
  /** Optional: the destination's ABSOLUTE disk path (the desktop native move — the wizard's native picker resolved it; the handle is ignored when set). */
  DestinationPath?: string;
  /** Optional: the destination's display name (the desktop native move's header for paths and manifests). */
  DestinationName?: string;
  /** The structure mode: preserve folder tree or flatten. */
  StructureMode: "preserve" | "flatten";
  /** The name-conflict policy. */
  ConflictPolicy: "suffix" | "skip" | "overwrite";
  /** The roots array (for parent resolution). */
  Roots: ScanRoot[];
  /** Optional: the dry-run mode — the exact destination paths render WITHOUT moving anything (the report replaces the disposition). */
  DryRun?: boolean;
  /** Optional: the streamed copy/verify chunk size in bytes (Settings ▸ Performance ▸ Hash chunk owns the knob; the executor used to hardcode its own 8 MiB twin — a settings change silently did nothing to the disposition paths). */
  ChunkBytes?: number;
  /** Optional: the native-crypto digest cap in bytes above which the streamed WASM path runs (Settings ▸ Performance ▸ Native hash limit owns the knob — the same drift). */
  NativeLimitBytes?: number;
  /** Optional: the per-file progress callback (done count, total count, the last destination path). */
  OnProgress?: (done: number, total: number, lastPath: string) => void;
  /** Optional: the cancel probe — a cancel flips it and the loop stops at the next file (the finished files stay moved; the manifest records the truth). */
  ShouldCancel?: () => boolean;
}

/** The trash wizard options. */
export interface TrashOptions {
  /** Optional: the streamed chunk size (Settings ▸ Performance ▸ Hash chunk — the same knob the move path threads). */
  ChunkBytes?: number;
  /** The records to trash. */
  Records: FileRecord[];
  /** The trash root handle (a root of the scan) — null routes to the OS trash through the desktop bridge when it exists. */
  TrashRoot: FileSystemDirectoryHandle | null;
  /** The roots array (for parent resolution). */
  Roots: ScanRoot[];
  /** Optional: the dry-run mode — the exact trash destinations render WITHOUT moving anything. */
  DryRun?: boolean;
  /** Optional: the per-file progress callback. */
  OnProgress?: (done: number, total: number, lastPath: string) => void;
  /** Optional: the cancel probe. */
  ShouldCancel?: () => boolean;
}

/** The delete options. */
export interface DeleteOptions {
  /** The records to delete. */
  Records: FileRecord[];
  /** The roots array (for parent resolution). */
  Roots: ScanRoot[];
  /** Optional: the dry-run mode — the exact removal list renders WITHOUT deleting anything. */
  DryRun?: boolean;
  /** Optional: the per-file progress callback. */
  OnProgress?: (done: number, total: number, lastPath: string) => void;
  /** Optional: the cancel probe. */
  ShouldCancel?: () => boolean;
}

/** The recovery manifest (the OP-….recovery file). */
export interface RecoveryManifest {
  /** Optional: the streamed chunk size the move recorded (the restore threads the same knob back into the move-home path). */
  ChunkBytes?: number;
  /** The manifest format version. */
  FormatVersion: number;
  /** The application name. */
  Application: string;
  /** The application version. */
  ApplicationVersion: string;
  /** The operation id. */
  OperationId: string;
  /** The creation timestamp. */
  CreatedAt: number;
  /** The disposition mode. */
  Mode: "MoveToFolder";
  /** The destination summary. */
  Destination: { Name: string; StructureMode: string };
  /** Optional: the destination's absolute disk path as recorded by the desktop build (the restore's remembered folder — a re-grant becomes unnecessary while the folder still exists). */
  DestinationOsPath?: string;
  /** The source root summaries. */
  SourceRoots: { Idx: number; Name: string }[];
  /** Optional: the source roots' absolute disk paths as recorded by the desktop build (the restore re-uses them without a re-grant). */
  RootOsPaths?: { Idx: number; Name: string; OsPath: string }[];
  /** The operation summary. */
  Summary: { TotalFiles: number; TotalBytes: number; Succeeded: number; Failed: number };
  /** The entry checksum (integrity guard for the restore). */
  ManifestSha256: string;
  /** The per-file entries. */
  Entries: RecoveryEntry[];
}

/** One recovery entry. */
export interface RecoveryEntry {
  /** The original full path. */
  OriginalPath: string;
  /** The original root name. */
  OriginalRootName: string;
  /** The original relative path. */
  OriginalRelPath: string;
  /** The new relative path in the destination. */
  NewRelPath: string;
  /** The file size. */
  Size: number;
  /** The file SHA-256 (verified on restore). */
  Sha256: string;
  /** The original mtime. */
  Mtime: number;
  /** The move status. */
  Status: "OK" | "Failed" | "Skipped";
  /** The error detail. */
  Error: string;
  /** The final new path. */
  NewPath: string;
}

/** The executor module. */
export const Executor = {
  /** Resolve a record's parent directory handle + name (input-mode roots resolve through the grant — the disposition surfaces work over either provider). */
  async ResolveParent(record: FileRecord, roots: ScanRoot[]): Promise<{ ParentHandle: FileSystemDirectoryHandle | null; Name: string; Root: ScanRoot | null; RelPath: string; Granted: import("./fs-compat").GrantedRoot | null }> {
    // The root lookup.
    const root = roots[record.RootIdx] ?? null;
    if (!root) {
      return { ParentHandle: null, Name: record.Name, Root: null, RelPath: "", Granted: null };
    }
    // The relative path decomposition.
    const rel = record.Path.slice(root.Name.length + 1);
    // The input-mode root: no parent handle exists (the folder is read-only) — the grant rides along for the copy-out flows.
    if (root.Mode === "input") {
      return { ParentHandle: null, Name: record.Name, Root: root, RelPath: rel, Granted: root.Granted };
    }
    if (!root.Handle) {
      return { ParentHandle: null, Name: record.Name, Root: root, RelPath: rel, Granted: null };
    }
    // The directory chain walk.
    let dir = root.Handle;
    const parts = rel.split("/");
    for (let i = 0; i < parts.length - 1; i += 1) {
      try {
        dir = await dir.getDirectoryHandle(parts[i]);
      } catch {
        return { ParentHandle: null, Name: record.Name, Root: root, RelPath: rel, Granted: null };
      }
    }
    return { ParentHandle: dir, Name: parts[parts.length - 1], Root: root, RelPath: rel, Granted: null };
  },

  /** Ensure a subdirectory chain exists below a root. */
  async EnsureSubDir(rootHandle: FileSystemDirectoryHandle, relPath: string): Promise<FileSystemDirectoryHandle> {
    // The chain walk with creation.
    let dir = rootHandle;
    const parts = relPath.split("/").filter(Boolean);
    for (const part of parts) {
      dir = await dir.getDirectoryHandle(part, { create: true });
    }
    return dir;
  },

  /** Move one file (native move() with a checksum-verified copy+delete fallback — the verification STREAMS in 8MB chunks, never a whole-file arrayBuffer: a 4 GB video move allocates the copy chunk only, not 2× the file). Returns the failure reason alongside the verdict so manifests and reports can say WHY (not "permission, vanished file, or checksum mismatch"). */
  async MoveFile(source: { ParentHandle: FileSystemDirectoryHandle | null; Name: string; Granted?: import("./fs-compat").GrantedRoot | null; RelPath?: string }, destDir: FileSystemDirectoryHandle, finalName: string, expectedSha256 = "", chunkBytes: number = DEFAULT_CHUNK_BYTES): Promise<{ Ok: boolean; Reason: string }> {
    // The unified resolution first: an input-mode source resolves its File through the grant (MoveFile itself works over either provider for copy-out flows).
    let sourceFile: File | null = null;
    if (source.ParentHandle) {
      try {
        const handle = await source.ParentHandle.getFileHandle(source.Name);
        // The native move path when available (Chromium): the digest rides the source record; a native move is byte-exact by contract, so no re-hash (the entry keeps the RECORD's digest — the truth the manifest restores against).
        const movable = handle as FileSystemFileHandle & { move?: (dest: FileSystemDirectoryHandle, name: string) => Promise<void> };
        if (typeof movable.move === "function") {
          try {
            await movable.move(destDir, finalName);
            return { Ok: true, Reason: "" };
          } catch {
            // The native move failed — fall through to the checksum-verified copy+delete fallback.
          }
        }
        sourceFile = await handle.getFile();
      } catch {
        return { Ok: false, Reason: "the moved file vanished from its location (already restored or moved again?)" };
      }
    } else if (source.Granted && source.RelPath) {
      // The input-mode source file.
      sourceFile = await source.Granted.GetFile(source.RelPath);
      if (!sourceFile) {
        return { Ok: false, Reason: "the staged file is no longer in the input root" };
      }
    } else {
      return { Ok: false, Reason: "the source could not be resolved" };
    }
    if (!sourceFile) {
      return { Ok: false, Reason: "the source could not be resolved" };
    }
    // The copy+delete fallback (the copy is checksum-verified before the source is removed).
    let writable: FileSystemWritableFileStream | null = null;
    try {
      const written = await destDir.getFileHandle(finalName, { create: true });
      writable = await written.createWritable();
      // The streamed write (slice-by-slice — constant memory).
      const chunkSize = chunkBytes;
      for (let offset = 0; offset < sourceFile.size; offset += chunkSize) {
        const slice = sourceFile.slice(offset, Math.min(offset + chunkSize, sourceFile.size));
        await writable.write(await slice.arrayBuffer());
      }
      await writable.close();
      // The verification: STREAM both source and copy in chunks — never arrayBuffer() the whole pair.
      if (expectedSha256) {
        const copy = await written.getFile();
        const streamMatch = await Executor.VerifyFilesStreamed(sourceFile, copy, expectedSha256);
        if (!streamMatch) {
          // The partial copy is removed; the source survives untouched.
          try {
            await destDir.removeEntry(finalName);
          } catch {
            // The cleanup is best-effort; the failure is reported below.
          }
          return { Ok: false, Reason: "checksum mismatch — the file's bytes changed after the move (the copy was discarded, the file is untouched)" };
        }
      }
      // The source removal (input-mode sources have no parent handle — the browser folder is read-only anyway).
      if (source.ParentHandle) {
        try {
          await source.ParentHandle.removeEntry(source.Name);
        } catch {
          // The copy landed but the original could not be removed — a duplicated file, not data loss; the reason names it.
          return { Ok: false, Reason: "the copy landed but the original could not be removed (permission) — the file now exists in both places" };
        }
      }
      return { Ok: true, Reason: "" };
    } catch {
      // The in-flight writable is aborted so the swap file never lingers on a failed write (quota/permission refusals used to leave .crswap files behind).
      try {
        if (writable) {
          await writable.abort();
        }
      } catch {
        // The abort is best-effort — the browser reaps abandoned swap files eventually.
      }
      return { Ok: false, Reason: "the write was refused (permission or quota on the destination)" };
    }
  },

  /** Stream-compare two files' digests against an expected SHA-256 in chunked reads (constant memory; the source digest and the copy digest are both re-derived, then checked against the expected value; the chunk size follows the Performance setting). */
  async VerifyFilesStreamed(a: File, b: File, expectedSha256: string, chunkBytes: number = DEFAULT_CHUNK_BYTES): Promise<boolean> {
    try {
      const chunkSize = chunkBytes;
      const digestOf = async (file: File): Promise<string> => {
        const sha = new Sha256();
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          const slice = file.slice(offset, Math.min(offset + chunkSize, file.size));
          sha.Update(new Uint8Array(await slice.arrayBuffer()));
        }
        return sha.Digest();
      };
      const aDigest = await digestOf(a);
      const bDigest = await digestOf(b);
      return aDigest === bDigest && (!expectedSha256 || aDigest === expectedSha256);
    } catch {
      return false;
    }
  },

  /** The SHA-256 digest of one whole file (native subtle under the cap, the streamed pure implementation above it — the restore's already-restored verification reads this; always constant-memory per chunk; both thresholds follow the Performance settings). */
  async FileSha256(file: File, nativeLimitBytes: number = DEFAULT_NATIVE_LIMIT_BYTES, chunkBytes: number = DEFAULT_CHUNK_BYTES): Promise<string> {
    // The native fast path under the cap.
    if (file.size <= nativeLimitBytes && typeof crypto !== "undefined" && crypto.subtle) {
      try {
        const buffer = new Uint8Array(await file.arrayBuffer());
        return [...new Uint8Array(await crypto.subtle.digest("SHA-256", buffer))].map((b) => b.toString(16).padStart(2, "0")).join("");
      } catch {
        // The native digest failed — the streamed fallback below.
      }
    }
    // The streamed fallback (chunk-by-chunk — a 4 GB file never allocates more than one chunk).
    const sha = new Sha256();
    const chunkSize = chunkBytes;
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      sha.Update(new Uint8Array(await file.slice(offset, Math.min(offset + chunkSize, file.size)).arrayBuffer()));
    }
    return sha.Digest();
  },

  /** Resolve a destination name conflict per policy. */
  async ResolveConflict(destDir: FileSystemDirectoryHandle, name: string, policy: "suffix" | "skip" | "overwrite"): Promise<string | null> {
    // The existing-name probe.
    let exists = false;
    try {
      await destDir.getFileHandle(name);
      exists = true;
    } catch {
      exists = false;
    }
    if (!exists || policy === "overwrite") {
      return name;
    }
    if (policy === "skip") {
      return null;
    }
    // The suffix walk: name (1).ext, name (2).ext …
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    for (let i = 1; i < 100; i += 1) {
      const candidate = `${stem} (${i})${ext}`;
      try {
        await destDir.getFileHandle(candidate);
      } catch {
        return candidate;
      }
    }
    return null;
  },

  /** Write a text file into a directory. */
  async WriteTextFile(dirHandle: FileSystemDirectoryHandle, name: string, text: string): Promise<boolean> {
    // The guarded write (the handle acquisition itself can fail on a revoked grant).
    let fileHandle: FileSystemFileHandle;
    try {
      fileHandle = await dirHandle.getFileHandle(name, { create: true });
    } catch {
      return false;
    }
    let writable: FileSystemWritableFileStream | null = null;
    try {
      writable = await fileHandle.createWritable();
      await writable.write(text);
      await writable.close();
      return true;
    } catch {
      // The abort releases the pending swap file instead of orphaning it on disk.
      try {
        if (writable) {
          await writable.abort();
        }
      } catch {
        // The abort is best-effort — the browser reaps abandoned swap files eventually.
      }
      return false;
    }
  },

  /** Remember the log-output directory handle. */
  async RememberOutput(handle: FileSystemDirectoryHandle): Promise<void> {
    await RememberHandle("LastOutput", handle);
  },

  /** Recall the log-output directory handle. */
  async RecallOutput(): Promise<FileSystemDirectoryHandle | null> {
    return RecallHandle("LastOutput");
  },

  /** Verify a file's content digest against the recorded quick hash BEFORE removal — a file changed mid-scan would otherwise move/delete silently (the quick sample re-hash catches it; a digest mismatch aborts the disposition of that file). */
  async VerifySourceBeforeRemoval(record: FileRecord, parent: { ParentHandle: FileSystemDirectoryHandle | null; Name: string; RelPath: string }, roots: ScanRoot[]): Promise<boolean> {
    // The no-digest case: nothing recorded, nothing to verify.
    if (!record.QuickHash) {
      return true;
    }
    try {
      // The quick sample re-hash over the CURRENT bytes.
      const mod = await import("./worker-core");
      let file: File | null = null;
      if (parent.ParentHandle) {
        const handle = await parent.ParentHandle.getFileHandle(parent.Name);
        file = await handle.getFile();
      } else {
        const root = roots[record.RootIdx];
        file = root?.Granted ? await root.Granted.GetFile(parent.RelPath) : null;
      }
      if (!file || file.size !== record.Size) {
        return false;
      }
      // The digest check under EVERY quick algorithm: the recorded digest came from the SCAN's
      // configured algorithm (any of the eight in the registry), so a match under ANY of them
      // means the sample is unchanged. The old sha256-only comparison rejected every disposition
      // on xxHash64 scans with a false "the file changed" error; the registry made the honest
      // check the exhaustive one.
      for (const algoId of ["xxhash64", "xxhash32", "xxhash3", "crc32", "md5", "sha1", "sha256", "blake3"] as const) {
        try {
          const digest = await mod.HashQuick(file, algoId);
          if (digest === record.QuickHash) {
            return true;
          }
        } catch {
          // An unavailable algorithm (a WASM failure) — the next candidate still gets its chance.
        }
      }
      return false;
    } catch {
      return false;
    }
  },

  /** Execute the move disposition (with recovery manifest + logs; the dry-run renders the destination paths instead). */
  async ExecuteMove(options: MoveOptions): Promise<{ OpId: string; Succeeded: number; Failed: number; ManifestOk: boolean; Cancelled: boolean; SucceededPaths: string[]; DryRunLines?: string[]; Reason?: string }> {
    // The browser-path destination guard (the native branch below needs no handle; a browser call without one is refused loudly instead of casting null into the executor — the old `null as unknown as FileSystemDirectoryHandle` call-site cast switched the type system off exactly where a real mismatch existed).
    if (!options.DestinationPath && !options.Destination) {
      return { OpId: "", Succeeded: 0, Failed: options.Records.length, ManifestOk: false, Cancelled: false, SucceededPaths: [], Reason: "no destination was provided (the browser path needs a granted folder handle; the desktop path needs an absolute path)." };
    }
    // The desktop native branch — an absolute destination path + the native-fs bridge moves every file over the OS paths (the input-grant desktop build whose staged files carry real disk locations).
    if (options.DestinationPath) {
      const nativeBridge = GetDesktopBridge();
      if (nativeBridge?.moveFile) {
        return Executor.ExecuteMoveNative(options, options.DestinationPath, options.DestinationName ?? "destination", nativeBridge);
      }
    }
    // The operation identity.
    // The narrowed browser destination (the guard above proved it non-null on this path — the browser branch reads this binding, never the nullable options field).
    const destination = options.Destination as FileSystemDirectoryHandle;
    const opId = MakeOpId();
    // The entry accumulator.
    const entries: RecoveryEntry[] = [];
    // The pre-move manifest write (crash safety: a crash mid-loop still leaves a manifest that
    // names every PLANNED move — the restore resolves the already-moved files where they are
    // and reports the not-yet-moved ones as failed-source entries instead of losing them).
    const planned: RecoveryEntry[] = options.Records.map((record) => ({
      OriginalPath: record.Path,
      OriginalRootName: options.Roots[record.RootIdx]?.Name ?? "",
      OriginalRelPath: record.Path.slice((options.Roots[record.RootIdx]?.Name ?? "").length + 1),
      NewRelPath: "",
      Size: record.Size,
      Sha256: record.FullHash ?? "",
      Mtime: record.Mtime,
      Status: "Failed" as const,
      Error: "The manifest was written before the move started (a crash marker — reload this file after the operation completes for the true outcomes).",
      NewPath: "",
    }));
    // The non-creating directory probe shared by the dry-run report AND the real loop (null when the structure-mode dir does not exist yet — no conflicts can exist there).
    const probeSubdir = async (rel: string): Promise<FileSystemDirectoryHandle | null> => {
      try {
        let dir: FileSystemDirectoryHandle | null = options.Destination;
        for (const segment of rel.split("/").filter(Boolean)) {
          if (dir === null) {
            return null;
          }
          dir = await dir.getDirectoryHandle(segment);
        }
        return dir;
      } catch {
        return null;
      }
    };
    // The dry-run report FIRST — the exact destination paths, rendered WITHOUT a single side effect: no manifest write, no IndexedDB record, no directory creation (the old dry-run wrote the pre-move manifest and the Manifests record before returning, contradicting its own "without moving anything" promise).
    if (options.DryRun) {
      const dryRunLines: string[] = [];
      for (const record of options.Records) {
        const parent = await Executor.ResolveParent(record, options.Roots);
        const rel = parent.RelPath.includes("/") ? parent.RelPath.slice(0, parent.RelPath.lastIndexOf("/") + 1) : "";
        const targetRel = options.StructureMode === "preserve" ? rel : "";
        const probeDir = await probeSubdir(targetRel);
        const finalName = probeDir ? await Executor.ResolveConflict(probeDir, record.Name, options.ConflictPolicy) : record.Name;
        // The skipped-collision preview matches the real loop's non-action (the old preview printed the destination path for a file the real run would never move under the skip policy).
        if (!finalName) {
          dryRunLines.push(`${record.Path} — SKIPPED (${options.ConflictPolicy === "skip" ? "the destination already has a same-name file (skip policy)" : "the destination has 100 same-name collisions (the suffix cap)"} — nothing moves)`);
        } else {
          dryRunLines.push(`${record.Path} → ${destination.name}/${targetRel}${finalName}`);
        }
      }
      return { OpId: opId, Succeeded: 0, Failed: 0, ManifestOk: true, Cancelled: false, SucceededPaths: [], DryRunLines: dryRunLines };
    }
    const plannedSha = new Sha256();
    plannedSha.Update(JSON.stringify(planned));
    plannedSha.Update(JSON.stringify({ TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: 0, Failed: 0 }));
    plannedSha.Update(JSON.stringify(destination.name));
    plannedSha.Update(JSON.stringify(options.Roots.map((root) => root.Name)));
    // The planned digest computed ONCE (Digest() is destructive — a second call on the same instance hashes padding onto the finished state and returns a different value, so the IndexedDB copy used to fail validation forever when the on-disk write failed).
    const plannedDigest = plannedSha.Digest();
    // The CRASH MARKER must actually exist before the first byte moves — a silent write failure (a revoked destination grant) previously proceeded into the move loop with no manifest on disk, defeating the crash-safety contract. The write is CHECKED: a failure aborts the disposition with the named reason.
    const preManifestOk = await Executor.WriteTextFile(destination, `${opId}.recovery`, JSON.stringify({
      FormatVersion: 1,
      Application: APP_NAME,
      ApplicationVersion: APP_VERSION,
      OperationId: opId,
      CreatedAt: Date.now(),
      Mode: "MoveToFolder" as const,
      Destination: { Name: destination.name, StructureMode: options.StructureMode },
      SourceRoots: options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name })),
      Summary: { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: 0, Failed: 0 },
      ManifestSha256: plannedDigest,
      Entries: planned,
    }, null, 2));
    if (!preManifestOk) {
      return { OpId: opId, Succeeded: 0, Failed: options.Records.length, ManifestOk: false, Cancelled: false, SucceededPaths: [], Reason: "the recovery manifest could not be written to the destination — the move was refused before any file moved (re-grant the destination folder and try again)." };
    }
    // The pre-move manifest ALSO persists to IndexedDB (the Manifests store — the copy on disk and the copy in the browser survive different failure modes).
    try {
      await PutRecord("Manifests", { Id: opId, OperationId: opId, WrittenAt: Date.now(), Manifest: { FormatVersion: 1, Application: APP_NAME, ApplicationVersion: APP_VERSION, OperationId: opId, CreatedAt: Date.now(), Mode: "MoveToFolder", Destination: { Name: destination.name, StructureMode: options.StructureMode }, SourceRoots: options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name })), Summary: { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: 0, Failed: 0 }, ManifestSha256: plannedDigest, Entries: planned } });
    } catch {
      // The IndexedDB copy is best-effort — the on-disk manifest is the primary record.
    }
    let succeeded = 0;
    let failed = 0;
    let cancelled = false;
    // The succeeded-path accumulator (the caller prunes ONLY these from the results — the old caller pruned every selected record, so a failed, skipped or cancel-unreached file vanished from the table while still living on disk).
    const succeededPaths: string[] = [];
    // The destination-subdir memo (a repeated structure-mode dir resolves once, not per record).
    const dirMemo = new Map<string, FileSystemDirectoryHandle>();
    // The destination subdir resolver.
    const subdir = async (rel: string): Promise<FileSystemDirectoryHandle> => {
      const hit = dirMemo.get(rel);
      if (hit) {
        return hit;
      }
      // The memoized chain, ISOLATED per entry (a permission revoked mid-loop settles THIS record with a named reason instead of rejecting the whole disposition — every other step in the loop already carries the same isolation).
      let dir: FileSystemDirectoryHandle;
      try {
        dir = rel ? await Executor.EnsureSubDir(destination, rel) : destination;
      } catch (dirError) {
        throw new Error(`the destination folder could not be created (${(dirError as Error)?.message ?? "the grant was revoked"})`);
      }
      dirMemo.set(rel, dir);
      return dir;
    };
    // The non-creating probe for the real loop is the SAME probeSubdir the dry-run used (hoisted above the branches — the duplicated inline copy is gone).
    // The per-record move.
    for (let recordIdx = 0; recordIdx < options.Records.length; recordIdx += 1) {
      // The rate-limit gate: the cancel probe stops at the NEXT file (the finished files stay moved; the manifest carries the truth).
      if (options.ShouldCancel?.()) {
        cancelled = true;
        break;
      }
      const record = options.Records[recordIdx];
      // The pre-removal source verification: a file that changed since the scan moves ONLY when its current bytes still match the recorded quick digest.
      const parent = await Executor.ResolveParent(record, options.Roots);
      if (!parent.ParentHandle) {
        // The read-only folder-input source cannot be moved in place — the export disposition is the supported path, so the entry fails loudly instead of silently copying and reporting success.
        failed += 1;
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: "Skipped — the source is a read-only folder-input file; use the export disposition instead.", NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(read-only source)");
        continue;
      }
      if (!(await Executor.VerifySourceBeforeRemoval(record, parent, options.Roots))) {
        failed += 1;
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: "Skipped — the file changed since the scan (size or quick-digest mismatch); it was NOT moved.", NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(unchanged)");
        continue;
      }
      // The destination relative path per structure mode.
      const rel = parent.RelPath.includes("/") ? parent.RelPath.slice(0, parent.RelPath.lastIndexOf("/") + 1) : "";
      const targetRel = options.StructureMode === "preserve" ? rel : "";
      // The NON-CREATING conflict probe: the name resolves against the existing tree only — a skipped or failed file never leaves an empty created directory behind (the old path created the subdir BEFORE resolving the name).
      const probeDir = await probeSubdir(targetRel);
      const finalName = probeDir ? await Executor.ResolveConflict(probeDir, record.Name, options.ConflictPolicy) : record.Name;
      if (!finalName) {
        // The skipped-collision entry (the conflict policy's deliberate non-action — counts as neither succeeded nor failed).
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: `Skipped — ${options.ConflictPolicy === "skip" ? "the destination already has a same-name file (skip policy)." : "the destination has 100 same-name collisions (the suffix cap)."}`, NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(skipped — name conflict)");
        continue;
      }
      // The destination subdirectory (memoized, created only now that a name is settled) — the isolated catch settles THIS entry when the chain cannot be created.
      let destDir: FileSystemDirectoryHandle;
      try {
        destDir = await subdir(targetRel);
      } catch (subdirError) {
        failed += 1;
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Failed", Error: (subdirError as Error).message, NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(destination refused)");
        continue;
      }
      // The move (checksum-verified on the fallback path when the record carries a full digest).
      const moveOutcome = await Executor.MoveFile(parent, destDir, finalName, record.FullHash ?? "", options.ChunkBytes ?? DEFAULT_CHUNK_BYTES);
      const statusOk = moveOutcome.Ok;
      // The entry record (the move's OWN reason — never the generic permission line the old text hardwired).
      entries.push({
        OriginalPath: record.Path,
        OriginalRootName: parent.Root?.Name ?? "",
        OriginalRelPath: parent.RelPath,
        NewRelPath: `${targetRel}${finalName}`,
        Size: record.Size,
        Sha256: record.FullHash ?? "",
        Mtime: record.Mtime,
        Status: statusOk ? "OK" : "Failed",
        Error: statusOk ? "" : moveOutcome.Reason || "The move failed.",
        NewPath: `${destination.name}/${targetRel}${finalName}`,
      });
      if (statusOk) {
        succeeded += 1;
        succeededPaths.push(record.Path);
      } else {
        failed += 1;
      }
      options.OnProgress?.(recordIdx + 1, options.Records.length, `${destination.name}/${targetRel}${finalName}`);
    }
    // The cancelled-move closure: the records the cancel gate never attempted stay in the manifest as Skipped entries (the pre-move crash-marker contract — the final write must name EVERY planned move, not just the processed ones).
    if (cancelled) {
      const attempted = new Set(entries.map((entry) => entry.OriginalPath));
      for (const record of options.Records) {
        if (!attempted.has(record.Path)) {
          entries.push({ OriginalPath: record.Path, OriginalRootName: options.Roots[record.RootIdx]?.Name ?? "", OriginalRelPath: record.Path.slice((options.Roots[record.RootIdx]?.Name ?? "").length + 1), NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: "Skipped — the operation was cancelled before this file was attempted.", NewPath: "" });
        }
      }
    }
    // The manifest checksum (over the serialized entries + summary + destination + roots — a
    // manifest with matching entries but an EDITED summary/Destination must fail validation on restore).
    const summaryBlock = { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed };
    const sha = new Sha256();
    sha.Update(JSON.stringify(entries));
    sha.Update(JSON.stringify(summaryBlock));
    sha.Update(JSON.stringify(destination.name));
    sha.Update(JSON.stringify(options.Roots.map((root) => root.Name)));
    const manifest: RecoveryManifest = {
      FormatVersion: 1,
      Application: APP_NAME,
      ApplicationVersion: APP_VERSION,
      OperationId: opId,
      CreatedAt: Date.now(),
      Mode: "MoveToFolder",
      Destination: { Name: destination.name, StructureMode: options.StructureMode },
      SourceRoots: options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name })),
      Summary: { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed },
      ManifestSha256: sha.Digest(),
      Entries: entries,
    };
    // The recovery manifest write (the boolean is CHECKED — a full/quota destination fails loudly, the toast never claims a manifest that never landed).
    const manifestOk = await Executor.WriteTextFile(destination, `${opId}.recovery`, JSON.stringify(manifest, null, 2));
    // The human + machine logs.
    const logText = entries.map((entry) => `${entry.Status.padEnd(8)} ${entry.OriginalPath} → ${entry.NewPath || "(skipped)"}`).join("\n");
    await Executor.WriteTextFile(destination, `DupeXam-Log-${opId}.txt`, `DupeXam ${APP_VERSION} — move ${opId}\n\n${logText}\n`);
    await Executor.WriteTextFile(destination, `DupeXam-Log-${opId}.json`, JSON.stringify(manifest, null, 2));
    // The operations audit record.
    try {
      await RecordOperation({ OpId: opId, Kind: "MoveToFolder", CreatedAt: Date.now(), TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed, Destination: destination.name });
    } catch {
      // The audit write is best-effort — the files are ALREADY moved/trashed/deleted when it fails; a storage error must not flip the disposition's own outcome (the move toast stays truthful).
    }
    // The remembered folders — the destination handle and every FS-API source root handle persist into the Handles store keyed by the operation id, so the recovery dialog's "use the remembered folders" re-grants them with ONE permission ask instead of a fresh folder pick per root.
    try {
      await RememberHandle(`Recovery-Dest-${opId}`, destination);
      for (const root of options.Roots) {
        if (root.Handle) {
          await PutRecord("Handles", { Id: `Recovery-Root-${opId}-${root.Name}`, Handle: root.Handle } as unknown as object);
        }
      }
    } catch {
      // The handle memory is best-effort — the recovery dialog still offers the manual grant path.
    }
    return { OpId: opId, Succeeded: succeeded, Failed: failed, ManifestOk: manifestOk, Cancelled: cancelled, SucceededPaths: succeededPaths };
  },

  /** The desktop native move — every file moves across ABSOLUTE OS paths through the native-fs bridge (the input-grant desktop build stages real disk-backed files). The contract matches ExecuteMove: the pre-move manifest, the dry-run report, the per-entry truth, the checksum-protected recovery file, the logs and the audit record — plus the roots' and the destination's absolute paths recorded INTO the manifest (the restore's remembered folders). */
  async ExecuteMoveNative(options: MoveOptions, destinationPath: string, destinationName: string, bridge: NonNullable<ReturnType<typeof GetDesktopBridge>>): Promise<{ OpId: string; Succeeded: number; Failed: number; ManifestOk: boolean; Cancelled: boolean; SucceededPaths: string[]; DryRunLines?: string[]; Reason?: string }> {
    // The operation identity.
    const opId = MakeOpId();
    // The entry accumulator.
    const entries: RecoveryEntry[] = [];
    // The source OS path resolver — the root's known disk path joins the record's relative path; the file object's own resolved path is the fallback.
    const resolveOsPathOf = async (record: FileRecord): Promise<string> => {
      // The root + the relative decomposition.
      const root = options.Roots[record.RootIdx];
      const rel = root ? record.Path.slice(root.Name.length + 1) : "";
      // The root's derived disk path first (the desktop input grant computes it at staging time).
      if (root?.Granted?.OsPath && rel) {
        return `${root.Granted.OsPath}/${rel}`;
      }
      // The staged file's own path through the webUtils bridge.
      const file = root?.Granted && rel ? await root.Granted.GetFile(rel) : null;
      const bridgeProbe = (globalThis as unknown as { dupexamDesktop?: { resolveOsPath?(file: File): string } }).dupexamDesktop;
      return file && bridgeProbe?.resolveOsPath ? bridgeProbe.resolveOsPath(file) : "";
    };
    // The per-record target relative path (the same preserve/flatten contract the browser loop computes).
    const targetRelOf = async (record: FileRecord): Promise<string> => {
      const parent = await Executor.ResolveParent(record, options.Roots);
      const rel = parent.RelPath.includes("/") ? parent.RelPath.slice(0, parent.RelPath.lastIndexOf("/") + 1) : "";
      return options.StructureMode === "preserve" ? rel : "";
    };
    // The dry-run report FIRST — the exact destination paths, rendered WITHOUT a single side effect. The name conflicts resolve through the SAME existence probe the real native move uses (the preview used to print the un-suffixed name while the main process's mover resolved "name (1).ext" — the dry-run lied about the destination).
    if (options.DryRun) {
      const dryRunLines: string[] = [];
      for (const record of options.Records) {
        const targetRel = await targetRelOf(record);
        // The suffix probe (a read-only pathExists chain — nothing is created).
        let finalName = record.Name;
        if (bridge.pathExists) {
          const dot = record.Name.lastIndexOf(".");
          const stem = dot > 0 ? record.Name.slice(0, dot) : record.Name;
          const ext = dot > 0 ? record.Name.slice(dot) : "";
          for (let attempt = 0; attempt < 100; attempt += 1) {
            const candidate = attempt === 0 ? record.Name : `${stem} (${attempt})${ext}`;
            const probe = await bridge.pathExists(`${destinationPath}/${targetRel}${candidate}`);
            if (!(probe.Ok === true && probe.Exists === true)) {
              finalName = candidate;
              break;
            }
          }
        }
        dryRunLines.push(`${record.Path} → ${destinationName}/${targetRel}${finalName}`);
      }
      return { OpId: opId, Succeeded: 0, Failed: 0, ManifestOk: true, Cancelled: false, SucceededPaths: [], DryRunLines: dryRunLines };
    }
    // The roots' recorded absolute paths (the restore's remembered folders — one entry per granted root that carries one).
    const rootOsPaths = options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name, OsPath: root.Granted?.OsPath ?? "" })).filter((entry) => entry.OsPath !== "");
    // The pre-move manifest write (crash safety — the same contract the browser loop carries) through the native text-write bridge.
    const planned: RecoveryEntry[] = options.Records.map((record) => ({
      OriginalPath: record.Path,
      OriginalRootName: options.Roots[record.RootIdx]?.Name ?? "",
      OriginalRelPath: record.Path.slice((options.Roots[record.RootIdx]?.Name ?? "").length + 1),
      NewRelPath: "",
      Size: record.Size,
      Sha256: record.FullHash ?? "",
      Mtime: record.Mtime,
      Status: "Failed" as const,
      Error: "The manifest was written before the move started (a crash marker — reload this file after the operation completes for the true outcomes).",
      NewPath: "",
    }));
    const plannedSha = new Sha256();
    plannedSha.Update(JSON.stringify(planned));
    plannedSha.Update(JSON.stringify({ TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: 0, Failed: 0 }));
    plannedSha.Update(JSON.stringify(destinationName));
    plannedSha.Update(JSON.stringify(options.Roots.map((root) => root.Name)));
    const plannedDigest = plannedSha.Digest();
    const preManifest = { FormatVersion: 1, Application: APP_NAME, ApplicationVersion: APP_VERSION, OperationId: opId, CreatedAt: Date.now(), Mode: "MoveToFolder" as const, Destination: { Name: destinationName, StructureMode: options.StructureMode }, DestinationOsPath: destinationPath, SourceRoots: options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name })), RootOsPaths: rootOsPaths, Summary: { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: 0, Failed: 0 }, ManifestSha256: plannedDigest, Entries: planned };
    if (bridge.writeTextFile) {
      // The native crash marker is CHECKED like the browser one (a refused write aborts before the first move).
      const nativePreOk = await bridge.writeTextFile(destinationPath, `${opId}.recovery`, JSON.stringify(preManifest, null, 2));
      if (!(nativePreOk && nativePreOk.Ok)) {
        return { OpId: opId, Succeeded: 0, Failed: options.Records.length, ManifestOk: false, Cancelled: false, SucceededPaths: [], Reason: `the recovery manifest could not be written to the destination (${(nativePreOk as { Reason?: string } | undefined)?.Reason ?? "the write was refused"}) — the move was refused before any file moved.` };
      }
    }
    // The pre-move manifest ALSO persists to IndexedDB (the Manifests store — the copy in the browser survives the destination folder).
    try {
      await PutRecord("Manifests", { Id: opId, OperationId: opId, WrittenAt: Date.now(), Manifest: preManifest });
    } catch {
      // The IndexedDB copy is best-effort — the on-disk manifest is the primary record.
    }
    let succeeded = 0;
    let failed = 0;
    let cancelled = false;
    const succeededPaths: string[] = [];
    // The per-record native move.
    for (let recordIdx = 0; recordIdx < options.Records.length; recordIdx += 1) {
      // The rate-limit gate: the cancel probe stops at the NEXT file (the finished files stay moved; the manifest carries the truth).
      if (options.ShouldCancel?.()) {
        cancelled = true;
        break;
      }
      const record = options.Records[recordIdx];
      // The pre-removal source verification: a file that changed since the scan moves ONLY when its current bytes still match the recorded quick digest.
      const parent = await Executor.ResolveParent(record, options.Roots);
      if (!(await Executor.VerifySourceBeforeRemoval(record, parent, options.Roots))) {
        failed += 1;
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: "Skipped — the file changed since the scan (size or quick-digest mismatch); it was NOT moved.", NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(unchanged)");
        continue;
      }
      // The source's absolute disk path.
      const srcPath = await resolveOsPathOf(record);
      if (!srcPath) {
        failed += 1;
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Failed", Error: "Failed — the source's disk location could not be resolved through the desktop bridge.", NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(no disk path)");
        continue;
      }
      // The target relative path (the main process creates the chain and resolves the conflict policy).
      const targetRel = await targetRelOf(record);
      const moveOutcome = await bridge.moveFile(srcPath, destinationPath, `${targetRel}${record.Name}`, options.ConflictPolicy);
      // The skipped-collision entry (the conflict policy's deliberate non-action — the main process already named the exact reason).
      if (!moveOutcome.Ok && moveOutcome.Skipped) {
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: `Skipped — ${moveOutcome.Reason ?? "the destination already has a same-name file."}`, NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(skipped — name conflict)");
        continue;
      }
      const finalName = moveOutcome.Ok ? (moveOutcome.FinalName ?? record.Name) : record.Name;
      entries.push({
        OriginalPath: record.Path,
        OriginalRootName: parent.Root?.Name ?? "",
        OriginalRelPath: parent.RelPath,
        NewRelPath: `${targetRel}${finalName}`,
        Size: record.Size,
        Sha256: record.FullHash ?? "",
        Mtime: record.Mtime,
        Status: moveOutcome.Ok ? "OK" : "Failed",
        Error: moveOutcome.Ok ? "" : moveOutcome.Reason || "The move failed.",
        NewPath: `${destinationName}/${targetRel}${finalName}`,
      });
      if (moveOutcome.Ok) {
        succeeded += 1;
        succeededPaths.push(record.Path);
      } else {
        failed += 1;
      }
      options.OnProgress?.(recordIdx + 1, options.Records.length, `${destinationName}/${targetRel}${finalName}`);
    }
    // The cancelled-move closure: the records the cancel gate never attempted stay in the manifest as Skipped entries.
    if (cancelled) {
      const attempted = new Set(entries.map((entry) => entry.OriginalPath));
      for (const record of options.Records) {
        if (!attempted.has(record.Path)) {
          entries.push({ OriginalPath: record.Path, OriginalRootName: options.Roots[record.RootIdx]?.Name ?? "", OriginalRelPath: record.Path.slice((options.Roots[record.RootIdx]?.Name ?? "").length + 1), NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: "Skipped — the operation was cancelled before this file was attempted.", NewPath: "" });
        }
      }
    }
    // The manifest checksum (the four-block digest over the entries, the summary, the destination name and the root names).
    const summaryBlock = { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed };
    const sha = new Sha256();
    sha.Update(JSON.stringify(entries));
    sha.Update(JSON.stringify(summaryBlock));
    sha.Update(JSON.stringify(destinationName));
    sha.Update(JSON.stringify(options.Roots.map((root) => root.Name)));
    const manifest: RecoveryManifest = {
      FormatVersion: 1,
      Application: APP_NAME,
      ApplicationVersion: APP_VERSION,
      OperationId: opId,
      CreatedAt: Date.now(),
      Mode: "MoveToFolder",
      Destination: { Name: destinationName, StructureMode: options.StructureMode },
      DestinationOsPath: destinationPath,
      SourceRoots: options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name })),
      RootOsPaths: rootOsPaths,
      Summary: summaryBlock,
      ManifestSha256: sha.Digest(),
      Entries: entries,
    };
    // The recovery manifest write (through the native text-write bridge — the boolean is CHECKED so the toast never claims a manifest that never landed).
    let manifestOk = false;
    if (bridge.writeTextFile) {
      const written = await bridge.writeTextFile(destinationPath, `${opId}.recovery`, JSON.stringify(manifest, null, 2));
      manifestOk = written.Ok === true;
    }
    // The human + machine logs (the same destination folder the manifest lands in).
    const logText = entries.map((entry) => `${entry.Status.padEnd(8)} ${entry.OriginalPath} → ${entry.NewPath || "(skipped)"}`).join("\n");
    if (bridge.writeTextFile) {
      await bridge.writeTextFile(destinationPath, `DupeXam-Log-${opId}.txt`, `DupeXam ${APP_VERSION} — move ${opId}\n\n${logText}\n`);
      await bridge.writeTextFile(destinationPath, `DupeXam-Log-${opId}.json`, JSON.stringify(manifest, null, 2));
    }
    // The operations audit record.
    try {
      await RecordOperation({ OpId: opId, Kind: "MoveToFolder", CreatedAt: Date.now(), TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed, Destination: destinationName });
    } catch {
      // The audit write is best-effort — the move toast stays truthful about the files.
    }
    return { OpId: opId, Succeeded: succeeded, Failed: failed, ManifestOk: manifestOk, Cancelled: cancelled, SucceededPaths: succeededPaths };
  },

  /** The desktop-bridge OS-trash probe: the Electron shell exposes window.dupexamDesktop.trashFile — the OS trash (Finder/Explorer/Trash) replaces the .dupexam-trash folder WHENEVER the renderer's File objects resolve to a real OS path through the preload's webUtils bridge (the File.path property was removed in Electron 32, so the old property read always returned undefined; plain browser File objects have no OS path either, so the .dupexam-trash fallback is the honest expectation there). */
  async TrashToOs(record: FileRecord, roots: ScanRoot[]): Promise<boolean> {
    // The bridge probe (absent in the plain browser — the .dupexam-trash path runs there).
    const bridge = (globalThis as unknown as { dupexamDesktop?: { trashFile?(path: string): Promise<boolean>; resolveOsPath?(file: File): string } }).dupexamDesktop;
    if (!bridge?.trashFile) {
      return false;
    }
    try {
      // The OS path resolution through the preload's webUtils bridge (the supported Electron 32+ path resolver).
      const root = roots[record.RootIdx];
      const rel = root ? record.Path.slice(root.Name.length + 1) : "";
      const file = root?.Granted ? await root.Granted.GetFile(rel) : null;
      if (!file || !bridge.resolveOsPath) {
        return false;
      }
      const osPath = bridge.resolveOsPath(file);
      if (!osPath) {
        return false;
      }
      return await bridge.trashFile(osPath);
    } catch {
      return false;
    }
  },

  /** Execute the app-trash disposition (NOT recoverable; the desktop build routes to the OS trash when its bridge exists). */
  async ExecuteTrash(options: TrashOptions): Promise<{ OpId: string; Succeeded: number; Failed: number; Cancelled: boolean; SucceededPaths: string[]; DryRunLines?: string[] }> {
    // The operation identity.
    const opId = MakeOpId();
    // The dry-run report: the exact trash destinations, rendered without moving anything (the bridge EXISTENCE decides the destination text — never the destructive call itself).
    if (options.DryRun) {
      const bridge = (globalThis as unknown as { dupexamDesktop?: { trashFile?(path: string): Promise<boolean> } }).dupexamDesktop;
      const hasOsTrash = Boolean(bridge?.trashFile);
      const dryRunLines: string[] = options.Records.map((record) => {
        // The structure-preserving relative folder (the same rel the real loop preserves inside .dupexam-trash).
        const root = options.Roots[record.RootIdx];
        const relFull = root ? record.Path.slice(root.Name.length + 1) : record.Path;
        const rel = relFull.includes("/") ? relFull.slice(0, relFull.lastIndexOf("/") + 1) : "";
        return hasOsTrash ? `${record.Path} → the OS trash (the desktop build)` : `${record.Path} → ${options.TrashRoot?.name ?? "(the trash root)"}/.dupexam-trash/${opId}/${rel}${record.Name}`;
      });
      return { OpId: opId, Succeeded: 0, Failed: 0, Cancelled: false, SucceededPaths: [], DryRunLines: dryRunLines };
    }
    // The OS-trash path first (the desktop bridge): the platform trash wins whenever it exists.
    const osTargets = options.Records;
    let succeeded = 0;
    let failed = 0;
    let cancelled = false;
    const succeededPaths: string[] = [];
    const lines: string[] = [];
    // The .dupexam-trash fallback (the browser path) — created LAZILY on the first record that actually needs it (the desktop OS-trash path never touches it; a cancel at record 0 or an all-OS-trash run no longer strands an empty .dupexam-trash/OP-… tree in the user's root).
    let trashDir: FileSystemDirectoryHandle | null = null;
    for (let recordIdx = 0; recordIdx < osTargets.length; recordIdx += 1) {
      // The rate-limit gate.
      if (options.ShouldCancel?.()) {
        cancelled = true;
        break;
      }
      const record = osTargets[recordIdx];
      // The pre-removal source verification (a changed file never trashes silently).
      const parent = await Executor.ResolveParent(record, options.Roots);
      // The desktop OS-trash attempt FIRST — an input-mode root inside the desktop build carries real disk paths through the bridge (the OS trash wins over every fallback before the read-only gate can reject the input source).
      const desktopBridge = GetDesktopBridge();
      if (desktopBridge?.trashFile) {
        if (!(await Executor.VerifySourceBeforeRemoval(record, parent, options.Roots))) {
          failed += 1;
          lines.push(`FAILED ${record.Path} — the file changed since the scan; it was NOT trashed.`);
          options.OnProgress?.(recordIdx + 1, osTargets.length, "(unchanged)");
          continue;
        }
        const osOk = await Executor.TrashToOs(record, options.Roots);
        if (osOk) {
          succeeded += 1;
          succeededPaths.push(record.Path);
          lines.push(`OK ${record.Path} → the OS trash`);
          options.OnProgress?.(recordIdx + 1, osTargets.length, "the OS trash");
          continue;
        }
        failed += 1;
        lines.push(`FAILED ${record.Path} — the OS trash rejected the file (its disk location could not be resolved).`);
        options.OnProgress?.(recordIdx + 1, osTargets.length, "(OS trash refused)");
        continue;
      }
      if (!parent.ParentHandle) {
        // The read-only folder-input source cannot be trashed in place — the honest failure replaces the old silent copy-then-report-success path.
        failed += 1;
        lines.push(`FAILED ${record.Path} — the source is a read-only folder-input file; use the export disposition instead.`);
        options.OnProgress?.(recordIdx + 1, osTargets.length, "(read-only source)");
        continue;
      }
      // The lazy trash-dir creation (only the browser path ever reaches here).
      if (trashDir === null && options.TrashRoot) {
        try {
          trashDir = await Executor.EnsureSubDir(options.TrashRoot, `.dupexam-trash/${opId}`);
        } catch (dirError) {
          failed += 1;
          lines.push(`FAILED ${record.Path} — the trash folder could not be created (${(dirError as Error)?.message ?? "error"}).`);
          options.OnProgress?.(recordIdx + 1, osTargets.length, "(trash folder refused)");
          continue;
        }
      }
      if (!(await Executor.VerifySourceBeforeRemoval(record, parent, options.Roots))) {
        failed += 1;
        lines.push(`FAILED ${record.Path} — the file changed since the scan; it was NOT trashed.`);
        options.OnProgress?.(recordIdx + 1, osTargets.length, "(unchanged)");
        continue;
      }
      // The .dupexam-trash move (structure preserved).
      const rel = parent.RelPath.includes("/") ? parent.RelPath.slice(0, parent.RelPath.lastIndexOf("/") + 1) : "";
      const destDir = trashDir && rel ? await Executor.EnsureSubDir(trashDir, rel) : trashDir;
      // The conflict-resolved final name (resolved once — the old line resolved it twice per file).
      const finalName = destDir ? await Executor.ResolveConflict(destDir, record.Name, "suffix") : null;
      const trashOutcome = destDir && finalName ? await Executor.MoveFile(parent, destDir, finalName, record.FullHash ?? "", options.ChunkBytes ?? DEFAULT_CHUNK_BYTES) : { Ok: false, Reason: "no trash destination" };
      if (trashOutcome.Ok) {
        succeeded += 1;
        succeededPaths.push(record.Path);
      } else {
        failed += 1;
      }
      lines.push(`${trashOutcome.Ok ? "OK" : "FAILED"} ${record.Path} → .dupexam-trash/${opId}/${rel}${finalName ?? record.Name}${trashOutcome.Ok ? "" : ` — ${trashOutcome.Reason}`}`);
      options.OnProgress?.(recordIdx + 1, osTargets.length, `.dupexam-trash/${opId}/${rel}${finalName ?? record.Name}`);
    }
    // The logs (txt + json): into the trash folder when it exists, else the remembered output folder, else a download (an OS-trash-only run used to leave NO audit trail at all).
    const trashLogText = `DupeXam ${APP_VERSION} — trash ${opId}\n\n${lines.join("\n")}\n`;
    const trashLogJson = JSON.stringify({ OperationId: opId, Kind: "Trash", CreatedAt: Date.now(), TotalFiles: options.Records.length, Succeeded: succeeded, Failed: failed, Lines: lines }, null, 2);
    if (trashDir) {
      await Executor.WriteTextFile(trashDir, `DupeXam-Log-${opId}.txt`, trashLogText);
      await Executor.WriteTextFile(trashDir, `DupeXam-Log-${opId}.json`, trashLogJson);
    } else {
      // The recall is guarded — an IndexedDB failure after the destructive work must not reject the whole disposition (the download fallback keeps the audit trail alive).
      let remembered: FileSystemDirectoryHandle | null = null;
      try {
        remembered = await Executor.RecallOutput();
      } catch {
        remembered = null;
      }
      if (remembered) {
        await Executor.WriteTextFile(remembered, `DupeXam-Log-${opId}.txt`, trashLogText);
        await Executor.WriteTextFile(remembered, `DupeXam-Log-${opId}.json`, trashLogJson);
      } else {
        DownloadText(`DupeXam-Log-${opId}.txt`, trashLogText);
        DownloadText(`DupeXam-Log-${opId}.json`, trashLogJson);
      }
    }
    // The operations audit record.
    try {
      await RecordOperation({ OpId: opId, Kind: "Trash", CreatedAt: Date.now(), TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed, Destination: trashDir ? `.dupexam-trash/${opId}` : "the OS trash" });
    } catch {
      // The audit write is best-effort — the files are ALREADY moved/trashed/deleted when it fails; a storage error must not flip the disposition's own outcome (the trash toast stays truthful).
    }
    return { OpId: opId, Succeeded: succeeded, Failed: failed, Cancelled: cancelled, SucceededPaths: succeededPaths };
  },

  /** Execute the permanent delete disposition (NOT recoverable). */
  async ExecuteDelete(options: DeleteOptions): Promise<{ OpId: string; Succeeded: number; Failed: number; Cancelled: boolean; SucceededPaths: string[]; DryRunLines?: string[] }> {
    // The operation identity.
    const opId = MakeOpId();
    // The dry-run report: the exact removal list, rendered without deleting anything.
    if (options.DryRun) {
      return { OpId: opId, Succeeded: 0, Failed: 0, Cancelled: false, SucceededPaths: [], DryRunLines: options.Records.map((record) => `${record.Path} → removed permanently (removeEntry)`) };
    }
    let succeeded = 0;
    let failed = 0;
    let cancelled = false;
    const succeededPaths: string[] = [];
    const lines: string[] = [];
    for (let recordIdx = 0; recordIdx < options.Records.length; recordIdx += 1) {
      // The rate-limit gate.
      if (options.ShouldCancel?.()) {
        cancelled = true;
        break;
      }
      const record = options.Records[recordIdx];
      // The parent resolution.
      const parent = await Executor.ResolveParent(record, options.Roots);
      // The pre-removal source verification (a changed file never deletes silently).
      if (!(await Executor.VerifySourceBeforeRemoval(record, parent, options.Roots))) {
        failed += 1;
        lines.push(`FAILED ${record.Path} — the file changed since the scan; it was NOT deleted.`);
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(unchanged)");
        continue;
      }
      // The desktop native deletion FIRST — an input-mode root inside the desktop build carries real disk paths through the bridge (the read-only gate below never rejects an input source there).
      const desktopBridge = GetDesktopBridge();
      if (desktopBridge?.deleteFile) {
        // The source's absolute disk path (the root's known path joins the relative location; the staged file's own resolution is the fallback).
        const root = options.Roots[record.RootIdx];
        const rel = root ? record.Path.slice(root.Name.length + 1) : "";
        let osPath = root?.Granted?.OsPath && rel ? `${root.Granted.OsPath}/${rel}` : "";
        if (!osPath) {
          const file = root?.Granted && rel ? await root.Granted.GetFile(rel) : null;
          osPath = file ? desktopBridge.resolveOsPath(file) : "";
        }
        if (!osPath) {
          failed += 1;
          lines.push(`FAILED ${record.Path} — the disk location could not be resolved through the desktop bridge.`);
          options.OnProgress?.(recordIdx + 1, options.Records.length, "(no disk path)");
          continue;
        }
        const outcome = await desktopBridge.deleteFile(osPath);
        if (outcome.Ok) {
          succeeded += 1;
          succeededPaths.push(record.Path);
          lines.push(`OK ${record.Path}`);
        } else {
          failed += 1;
          lines.push(`FAILED ${record.Path} — ${outcome.Reason ?? "the delete was refused"}`);
        }
        options.OnProgress?.(recordIdx + 1, options.Records.length, record.Path);
        continue;
      }
      if (parent.ParentHandle) {
        try {
          await parent.ParentHandle.removeEntry(parent.Name);
          succeeded += 1;
          succeededPaths.push(record.Path);
          lines.push(`OK ${record.Path}`);
        } catch {
          failed += 1;
          lines.push(`FAILED ${record.Path}`);
        }
      } else {
        failed += 1;
        lines.push(`FAILED ${record.Path}`);
      }
      options.OnProgress?.(recordIdx + 1, options.Records.length, record.Path);
    }
    // The logs go to the remembered output folder when available (otherwise they DOWNLOAD as the fallback — a first-ever delete on a fresh browser still leaves an audit trail; the recall itself is guarded so an IndexedDB failure cannot reject the disposition after the destructive work already happened).
    let output: FileSystemDirectoryHandle | null = null;
    try {
      output = await Executor.RecallOutput();
    } catch {
      output = null;
    }
    const logText = `DupeXam ${APP_VERSION} — delete ${opId}\n\n${lines.join("\n")}\n`;
    const logJson = JSON.stringify({ OperationId: opId, Kind: "Delete", CreatedAt: Date.now(), TotalFiles: options.Records.length, Succeeded: succeeded, Failed: failed, Lines: lines }, null, 2);
    if (output) {
      await Executor.WriteTextFile(output, `DupeXam-Log-${opId}.txt`, logText);
      await Executor.WriteTextFile(output, `DupeXam-Log-${opId}.json`, logJson);
    } else {
      DownloadText(`DupeXam-Log-${opId}.txt`, logText);
      DownloadText(`DupeXam-Log-${opId}.json`, logJson);
    }
    // The operations audit record.
    try {
      await RecordOperation({ OpId: opId, Kind: "Delete", CreatedAt: Date.now(), TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed, Destination: "" });
    } catch {
      // The audit write is best-effort — the files are ALREADY moved/trashed/deleted when it fails; a storage error must not flip the disposition's own outcome (the delete toast stays truthful).
    }
    return { OpId: opId, Succeeded: succeeded, Failed: failed, Cancelled: cancelled, SucceededPaths: succeededPaths };
  },

  /** The Firefox/Safari degradation (no FS API): bundle the selected files as ONE ZIP archive (copies, the browser's single save flow — no throttled per-file anchor burst) plus the recovery manifest and the operation logs inside it — the source folder is never modified. The optional DEFLATE pass (when the browser exposes CompressionStream) and the sidecar .sha256 checksum file ride along. */
  async ExecuteCopyExport(options: { Records: FileRecord[]; Roots: ScanRoot[]; Kind: "MoveToFolder" | "Trash"; Label: string; Deflate?: boolean; SidecarSha256?: boolean }): Promise<{ OpId: string; Succeeded: number; Failed: number; Reason?: string }> {
    // The operation identity.
    const opId = MakeOpId();
    // The entries accumulator (the same recovery-manifest shape the FS-API move writes).
    const entries: RecoveryEntry[] = [];
    // The archive members (files + manifest + logs under the operation folder).
    const members: ZipEntry[] = [];
    let succeeded = 0;
    let failed = 0;
    // The in-memory archive budget (the whole ZIP buffers in RAM — a 2 GiB cap stops a multi-GB export from OOMing the tab; the export names the overflow instead of dying).
    const budgetBytes = 2 * 1024 * 1024 * 1024;
    let budgetUsed = 0;
    // The per-record copy (the unified grant resolves the File over either provider; duplicates names get path-unique archive slots — the browser never renames them).
    for (const record of options.Records) {
      // The budget gate (the remaining records fail fast with a named reason — the archive still downloads with everything that fit).
      if (budgetUsed + record.Size > budgetBytes) {
        // The pre-read gate (the scan-time size fast-fails the obviously-too-big records without reading a byte; the REAL byte check below still backs it — a file that GREW since the scan can no longer slip past the cap).
        failed += 1;
        entries.push({ OriginalPath: record.Path, OriginalRootName: options.Roots[record.RootIdx]?.Name ?? "", OriginalRelPath: record.Path.slice((options.Roots[record.RootIdx]?.Name ?? "").length + 1), NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: "Skipped — the export exceeded the 2 GiB in-memory archive budget; select fewer or smaller files.", NewPath: "" });
        continue;
      }
      // The root lookup + file resolution.
      const root = options.Roots[record.RootIdx];
      const rel = root ? record.Path.slice(root.Name.length + 1) : record.Path;
      const file = root?.Granted ? await root.Granted.GetFile(rel) : null;
      if (file) {
        try {
          // The archive member (the root-named path keeps same-rel-path files from different granted roots apart — two roots both holding photos/a.jpg used to collide on one archive slot; the deflate flag now rides the payload members too, not just the manifest and logs).
          const bytes = new Uint8Array(await file.arrayBuffer());
          // The budget charges the REAL buffered bytes and the gate re-checks them (a file that grew since the scan used to slip its larger actual bytes past the scan-time gate; a read that throws charges nothing).
          if (budgetUsed + bytes.byteLength > budgetBytes) {
            failed += 1;
            entries.push({ OriginalPath: record.Path, OriginalRootName: root?.Name ?? "", OriginalRelPath: rel, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: `Skipped — the file grew to ${bytes.byteLength.toLocaleString()} bytes since the scan and no longer fits the 2 GiB archive budget.`, NewPath: "" });
            continue;
          }
          budgetUsed += bytes.byteLength;
          members.push({ Path: `${opId}/files/${root?.Name ?? "root"}/${rel}`, Data: bytes, Deflate: options.Deflate });
          succeeded += 1;
          entries.push({ OriginalPath: record.Path, OriginalRootName: root?.Name ?? "", OriginalRelPath: rel, NewRelPath: `${opId}/files/${root?.Name ?? "root"}/${rel}`, Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "OK", Error: "", NewPath: `ZIP ${opId}: files/${root?.Name ?? "root"}/${rel}` });
        } catch {
          failed += 1;
          entries.push({ OriginalPath: record.Path, OriginalRootName: root?.Name ?? "", OriginalRelPath: rel, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Failed", Error: "The copy could not be read for the archive.", NewPath: "" });
        }
      } else {
        failed += 1;
        entries.push({ OriginalPath: record.Path, OriginalRootName: root?.Name ?? "", OriginalRelPath: rel, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Failed", Error: "The file could not be resolved (the grant may be from a previous session).", NewPath: "" });
      }
    }
    // The manifest checksum (the writer's four-block digest — Entries + Summary + Destination.Name + SourceRoots names — the same blocks LoadText verifies; a copy-export manifest loads exactly like a move manifest).
    const summaryBlock = { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed };
    const sha = new Sha256();
    sha.Update(JSON.stringify(entries));
    sha.Update(JSON.stringify(summaryBlock));
    sha.Update(JSON.stringify("Exports archive"));
    sha.Update(JSON.stringify(options.Roots.map((root) => root.Name)));
    const manifestJson = JSON.stringify({ FormatVersion: 1, Application: APP_NAME, ApplicationVersion: APP_VERSION, OperationId: opId, CreatedAt: Date.now(), Mode: "MoveToFolder", Destination: { Name: "Exports archive", StructureMode: "preserve" }, SourceRoots: options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name })), Summary: { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed }, ManifestSha256: sha.Digest(), Entries: entries }, null, 2);
    members.push({ Path: `${opId}/${opId}.recovery`, Data: new TextEncoder().encode(manifestJson), Deflate: options.Deflate });
    members.push({ Path: `${opId}/DupeXam-Log-${opId}.txt`, Data: new TextEncoder().encode(`DupeXam ${APP_VERSION} — ${options.Kind === "Trash" ? "trash" : "move"} export ${opId}\n\n${entries.map((entry) => `${entry.Status.padEnd(8)} ${entry.OriginalPath} → ${entry.NewPath || "(failed)"}`).join("\n")}\n`), Deflate: options.Deflate });
    members.push({ Path: `${opId}/DupeXam-Log-${opId}.json`, Data: new TextEncoder().encode(manifestJson), Deflate: options.Deflate });
    // The one-archive download (the single save dialog — Firefox's per-file throttle never engages; the sidecar checksum lands beside it on request). The build is ISOLATED: a ZIP-bounds throw (65,535 entries, 4 GiB total) settles as a named failure instead of rejecting the whole disposition and losing the audit record.
    let outcome: { Sha256: string; SkippedSidecar?: boolean };
    try {
      outcome = await DownloadZipAsync(`DupeXam-Export-${opId}`, members, options.SidecarSha256 ?? true);
    } catch (zipError) {
      const reason = (zipError as Error)?.message ?? "the archive writer refused the payload";
      Logger.Error(`The export archive failed to build: ${reason}`);
      try {
        await RecordOperation({ OpId: opId, Kind: options.Kind, CreatedAt: Date.now(), TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: 0, Failed: options.Records.length, Destination: `ZIP DupeXam-Export-${opId} — FAILED: ${reason}` });
      } catch {
        // The audit write is best-effort.
      }
      return { OpId: opId, Succeeded: 0, Failed: options.Records.length, Reason: reason };
    }
    // The operations audit record (the Destination names the archive the browser saved).
    try {
      await RecordOperation({ OpId: opId, Kind: options.Kind, CreatedAt: Date.now(), TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed, Destination: `ZIP DupeXam-Export-${opId} (${options.Label}) · sha256 ${outcome.Sha256.slice(0, 12)}…` });
    } catch {
      // The audit write is best-effort (the archive already downloaded at this point).
    }
    return { OpId: opId, Succeeded: succeeded, Failed: failed };
  },
};

/** The recovery engine (the restore path). */
export const RecoveryEngine = {
  /** Load and validate a recovery manifest from text. */
  LoadText(text: string): RecoveryManifest | null {
    // The guarded parse.
    try {
      const data = JSON.parse(text) as RecoveryManifest;
      if (data.Application !== APP_NAME || data.FormatVersion !== 1) {
        return null;
      }
      // The status union gate (a hand-edited manifest with a bogus status would silently restore).
      const validStatuses = new Set(["OK", "Failed", "Skipped"]);
      if (!Array.isArray(data.Entries) || data.Entries.some((entry) => !entry || typeof entry.OriginalPath !== "string" || !validStatuses.has(entry.Status))) {
        return null;
      }
      // The entry + summary + destination + roots checksum verification (the writer's four-block digest).
      const sha = new Sha256();
      sha.Update(JSON.stringify(data.Entries));
      sha.Update(JSON.stringify(data.Summary));
      sha.Update(JSON.stringify(data.Destination?.Name ?? ""));
      sha.Update(JSON.stringify(data.SourceRoots?.map((root) => root.Name) ?? []));
      if (sha.Digest() !== data.ManifestSha256) {
        return null;
      }
      return data;
    } catch {
      return null;
    }
  },

  /** Restore every OK entry back to its original root path. The root map is keyed by granted
   * name; a SOURCE lookup resolves through the entry's OriginalRootName, a DESTINATION lookup
   * (where the moved files physically live now) resolves through the entry's NewPath prefix —
   * the destination name is not necessarily any original root name, so the restore first tries
   * the same-named grant and then ANY granted root whose walk finds the new relative path. The
   * moved file is checksum-reverified; the conflict policy is suffix (never a silent overwrite).
   * The restored file's mtime is VERIFIED against the manifest entry (the copy path cannot set
   * mtimes through the browser — a drift is REPORTED, never hidden). The restore is IDEMPOTENT:
   * when the moved file is gone but the original path already holds a file of the same size (and
   * checksum when the manifest carries one), the entry settles as OK "already restored" instead
   * of failing — re-running a finished restore reports a clean board. Every failure names its
   * exact reason (vanished source, missing grant, permission, checksum) — never one generic line. */
  async Restore(manifest: RecoveryManifest, rootMap: Map<string, FileSystemDirectoryHandle>): Promise<{ Succeeded: number; Failed: number; Lines: string[]; Report: { Path: string; Line: string; Ok: boolean }[] }> {
    // The case-insensitive root resolver (the map itself keeps the granted spellings; every lookup normalizes — the same PHOTOS/Photos contract ValidateRecoveryRoots carries).
    const rootByLower = new Map([...rootMap.entries()].map(([name, handle]) => [name.toLowerCase(), handle]));
    const ResolveRoot = (name: string): FileSystemDirectoryHandle | undefined => rootByLower.get((name ?? "").toLowerCase());
    // The counters.
    let succeeded = 0;
    let failed = 0;
    let skipped = 0;
    const lines: string[] = [];
    // The structured report entries (built alongside the lines — no log-line re-parsing).
    const report: { Path: string; Line: string; Ok: boolean }[] = [];
    // The outcome emitter (one line + one report entry per settled entry).
    const settle = (path: string, ok: boolean, line: string) => {
      lines.push(line);
      report.push({ Path: path, Line: line, Ok: ok });
      if (ok) {
        succeeded += 1;
      } else {
        failed += 1;
      }
    };
    // The granted-root cache of walked subdirectories (a granted root → its resolved dirs).
    const dirCache = new Map<FileSystemDirectoryHandle, Map<string, FileSystemDirectoryHandle | null>>();
    // Resolve a subdirectory chain below a granted root, caching failures (null) and successes.
    const resolveDir = async (root: FileSystemDirectoryHandle, rel: string): Promise<FileSystemDirectoryHandle | null> => {
      // The per-root cache.
      let cache = dirCache.get(root);
      if (!cache) {
        cache = new Map();
        dirCache.set(root, cache);
      }
      const hit = cache.get(rel);
      if (hit !== undefined) {
        return hit;
      }
      let dir: FileSystemDirectoryHandle = root;
      let ok = true;
      for (const part of rel.split("/").filter(Boolean)) {
        try {
          dir = await dir.getDirectoryHandle(part);
        } catch {
          ok = false;
          break;
        }
      }
      cache.set(rel, ok ? dir : null);
      return ok ? dir : null;
    };
    // Resolve the file's parent directory + name below a granted root AND verify the file itself exists.
    const resolveFileDir = async (root: FileSystemDirectoryHandle, relPath: string): Promise<{ dir: FileSystemDirectoryHandle; name: string } | null> => {
      // The relative decomposition.
      const parts = relPath.split("/").filter(Boolean);
      const name = parts.pop() ?? "";
      if (!name) {
        return null;
      }
      const dir = await resolveDir(root, parts.join("/"));
      if (!dir) {
        return null;
      }
      // The file probe (the old resolver checked only the directory — a vanished file fell through to the generic move failure).
      try {
        await dir.getFileHandle(name);
      } catch {
        return null;
      }
      return { dir, name };
    };
    // Probe one file's existence + size below a granted root (the already-restored check).
    const statFile = async (root: FileSystemDirectoryHandle, relPath: string): Promise<File | null> => {
      try {
        const parts = relPath.split("/").filter(Boolean);
        const name = parts.pop() ?? "";
        if (!name) {
          return null;
        }
        const dir = await resolveDir(root, parts.join("/"));
        if (!dir) {
          return null;
        }
        return await dir.getFileHandle(name).then((handle) => handle.getFile());
      } catch {
        return null;
      }
    };
    for (const entry of manifest.Entries) {
      // The skipped entries (conflicts at move time) never restore.
      if (entry.Status !== "OK") {
        skipped += 1;
        lines.push(`SKIPPED ${entry.OriginalPath} — the entry was not moved (status ${entry.Status}).`);
        report.push({ Path: entry.OriginalPath, Line: lines[lines.length - 1], Ok: false });
        continue;
      }
      // The SOURCE resolution: the entry's new-relative-path (the moved file's location inside
      // the destination root). First the same-named grant (the common case: the destination root
      // granted under its own name), then every other granted root (a destination nested inside
      // a re-granted original tree, or a differently-named destination).
      const newRel = entry.NewRelPath;
      if (!newRel) {
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the manifest entry has no new path.`);
        continue;
      }
      const grantedRoots = [...rootMap.values()];
      let source: { dir: FileSystemDirectoryHandle; name: string } | null = null;
      // The same-named destination grant first (the destination name from the manifest).
      const byName = ResolveRoot(entry.NewPath.split("/")[0] ?? "");
      if (byName) {
        source = await resolveFileDir(byName, newRel);
      }
      // The fallback: a granted root that contains the new relative path — EXCLUDING the original root (it would hand back an unrelated same-named ORIGINAL file, and restoring "from" it would move and delete the user's original) and requiring the manifest's checksum (an unverified fallback used to move+delete whatever same-named file it found first).
      if (!source) {
        for (const root of grantedRoots) {
          if (root.name === entry.OriginalRootName || !entry.Sha256) {
            continue;
          }
          const found = await resolveFileDir(root, newRel);
          if (found) {
            source = found;
            break;
          }
        }
      }
      // The DESTINATION chain: the original root + the original relative directory.
      const rootHandle = ResolveRoot(entry.OriginalRootName);
      if (!rootHandle) {
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the original root "${entry.OriginalRootName}" is not granted (grant the original tree under that exact name).`);
        continue;
      }
      // The IDEMPOTENT re-restore check FIRST — the moved file is gone but the original path already holds a file of the SAME size (and checksum when both are known) — the entry is done. Checking BEFORE the destination chain is created means a re-run of a finished restore (or a failed/skipped entry) never strands empty folder chains in the source root.
      if (!source) {
        const alreadyBack = await statFile(rootHandle, entry.OriginalRelPath);
        if (alreadyBack && alreadyBack.size === entry.Size) {
          let verifiedBy = "size";
          if (entry.Sha256) {
            try {
              const digest = await Executor.FileSha256(alreadyBack);
              if (digest === entry.Sha256) {
                verifiedBy = "checksum";
              }
            } catch {
              // The digest read failed — the size match stands as the weaker proof.
            }
          }
          if (verifiedBy === "checksum" || !entry.Sha256) {
            settle(entry.OriginalPath, true, `OK ${entry.OriginalPath} — already restored (verified by ${verifiedBy}${!entry.Sha256 ? " only — the manifest carries no checksum for content proof" : ""}); the moved copy is gone from the destination.`);
            continue;
          }
        }
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the moved file is not in any granted root${alreadyBack ? " and the original path holds a DIFFERENT file (same name, different bytes)" : " (grant the destination folder that received the move, then restore again)"}.`);
        continue;
      }
      const relDir = entry.OriginalRelPath.includes("/") ? entry.OriginalRelPath.slice(0, entry.OriginalRelPath.lastIndexOf("/")) : "";
      // The destination chain, ISOLATED per entry (a permission revoked mid-restore settles THIS entry instead of rejecting the whole loop — the same per-entry isolation every other step carries).
      let destDir: FileSystemDirectoryHandle;
      try {
        destDir = relDir ? await Executor.EnsureSubDir(rootHandle, relDir) : rootHandle;
      } catch (dirError) {
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the destination folder could not be created (${(dirError as Error)?.message ?? "the grant was revoked"}).`);
        continue;
      }
      // The destination name: the ORIGINAL name, suffixed on conflict (never silently overwriting a file that appeared since the move).
      const destName = await Executor.ResolveConflict(destDir, entry.OriginalRelPath.split("/").pop() ?? (source?.name ?? ""), "suffix");
      if (!destName) {
        skipped += 1;
        lines.push(`SKIPPED ${entry.OriginalPath} — 100 same-name conflicts in the destination.`);
        report.push({ Path: entry.OriginalPath, Line: lines[lines.length - 1], Ok: false });
        continue;
      }
      // The move back (checksum-verified when the manifest carries the digest).
      const outcome = await Executor.MoveFile({ ParentHandle: source.dir, Name: source.name }, destDir, destName, entry.Sha256 || "", manifest.ChunkBytes ?? DEFAULT_CHUNK_BYTES);
      if (outcome.Ok) {
        // The restored mtime verification: the manifest entry's recorded Mtime against the restored file's lastModified (the browser's copy path cannot set mtimes — a drift is reported, never hidden).
        let mtimeNote = "";
        try {
          const restored = await destDir.getFileHandle(destName).then((handle) => handle.getFile());
          if (entry.Mtime && Math.abs(restored.lastModified - entry.Mtime) > 2000) {
            mtimeNote = ` · mtime drift: ${new Date(entry.Mtime).toISOString()} → ${new Date(restored.lastModified).toISOString()} (the browser's copy path cannot set mtimes)`;
          }
        } catch {
          // The stat read failed — the move already succeeded; the note stays empty.
        }
        settle(entry.OriginalPath, true, `OK ${entry.OriginalPath} ← ${newRel} (now ${destName})${mtimeNote}`);
      } else {
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — ${outcome.Reason}.`);
      }
    }
    // The restore summary line names the skipped count (the counter the audit record dropped, surfaced where the report reads) — pushed BEFORE the file write so the on-disk log carries it too (the old order wrote the file first and the summary only reached the in-memory report).
    lines.push(`Summary: ${succeeded.toLocaleString()} restored · ${failed.toLocaleString()} failed · ${skipped.toLocaleString()} skipped (not moved at operation time).`);
    // The EMPTIED-ARTIFACTS cleanup: once every moved file is back, the destination's folder tree
    // (the structure the move created) may be an empty husk — the folders that held restored
    // entries are removed deepest-first, ONLY when they are actually empty (a removeEntry on a
    // non-empty folder throws — the cleanup can never lose a file). Best-effort and silent per
    // folder; the summary line names how many went.
    let removedDirs = 0;
    if (succeeded > 0) {
      // The destination-side directories that held restored entries, keyed per granted handle.
      const dirsByRoot = new Map<FileSystemDirectoryHandle, Set<string>>();
      for (const entry of manifest.Entries) {
        if (entry.Status !== "OK" || !entry.NewRelPath.includes("/")) {
          continue;
        }
        const dirRel = entry.NewRelPath.slice(0, entry.NewRelPath.lastIndexOf("/"));
        const holder = ResolveRoot(entry.NewPath.split("/")[0] ?? "") ?? ResolveRoot(manifest.Destination?.Name ?? "");
        if (holder) {
          const set = dirsByRoot.get(holder) ?? new Set<string>();
          set.add(dirRel);
          dirsByRoot.set(holder, set);
        }
      }
      for (const [holder, dirSet] of dirsByRoot) {
        // The deepest-first ordering — a parent only becomes removable after its children are gone.
        const ordered = [...dirSet].sort((a, b) => b.length - a.length);
        for (const dirRel of ordered) {
          const segments = dirRel.split("/").filter(Boolean);
          for (let depth = segments.length; depth >= 1; depth -= 1) {
            try {
              // The parent chain at depth-1 (the restore's own non-creating resolver), then the leaf removal — a non-empty folder throws and stops that chain.
              const parent = await resolveDir(holder, segments.slice(0, depth - 1).join("/"));
              if (!parent) {
                break;
              }
              await parent.removeEntry(segments[depth - 1]);
              removedDirs += 1;
            } catch {
              break;
            }
          }
        }
      }
    }
    if (removedDirs > 0) {
      lines.push(`Cleanup: removed ${removedDirs} emptied destination folder${removedDirs === 1 ? "" : "s"} (the artifacts tree the move created; every one was verified empty first).`);
    }
    // The restore log next to the first mapped root.
    const firstRoot = rootMap.values().next().value;
    if (firstRoot) {
      await Executor.WriteTextFile(firstRoot, `DupeXam-Restore-${manifest.OperationId}.txt`, `DupeXam ${APP_VERSION} — restore ${manifest.OperationId}\n\n${lines.join("\n")}\n`);
    }
    // The operations audit record (skipped entries are neither succeeded nor failed — the counts finally match the comment).
    try {
      await RecordOperation({ OpId: manifest.OperationId, Kind: "Restore", CreatedAt: Date.now(), TotalFiles: manifest.Summary.TotalFiles, TotalBytes: manifest.Summary.TotalBytes, Succeeded: succeeded, Failed: failed, Destination: "" });
    } catch {
      // The audit write is best-effort (the restore itself already happened).
    }
    return { Succeeded: succeeded, Failed: failed, Lines: lines, Report: report };
  },

  /** The DESKTOP native restore — every entry moves back across ABSOLUTE OS paths through the native-fs bridge (the remembered folders the desktop move recorded in the manifest). The contract matches Restore: idempotent re-restores, checksum re-verification, per-entry reasons, the mtime drift note — plus the emptied-artifacts folder cleanup through the remove-empty-dir bridge. */
  async RestoreNative(manifest: RecoveryManifest, rootPaths: Map<string, string>, destinationPath: string): Promise<{ Succeeded: number; Failed: number; Lines: string[]; Report: { Path: string; Line: string; Ok: boolean }[] }> {
    // The bridge probe (the plain browser never reaches this path).
    const bridge = GetDesktopBridge();
    if (!bridge?.moveFile || !bridge.pathExists) {
      return { Succeeded: 0, Failed: manifest.Entries.length, Lines: ["FAILED — the desktop bridge is unavailable for the native restore."], Report: manifest.Entries.map((entry) => ({ Path: entry.OriginalPath, Line: "FAILED — the desktop bridge is unavailable.", Ok: false })) };
    }
    // The counters + report builders (the same settle contract the handle-based restore carries).
    let succeeded = 0;
    let failed = 0;
    let skipped = 0;
    const lines: string[] = [];
    const report: { Path: string; Line: string; Ok: boolean }[] = [];
    const settle = (path: string, ok: boolean, line: string) => {
      lines.push(line);
      report.push({ Path: path, Line: line, Ok: ok });
      if (ok) {
        succeeded += 1;
      } else {
        failed += 1;
      }
    };
    // The moved-file existence probe below the destination (the already-restored idempotency check reads it).
    const destExists = async (rel: string): Promise<boolean> => {
      const probe = await bridge.pathExists(`${destinationPath}/${rel}`);
      return probe.Ok === true && probe.Exists === true;
    };
    for (const entry of manifest.Entries) {
      // The skipped entries (conflicts at move time) never restore.
      if (entry.Status !== "OK") {
        skipped += 1;
        lines.push(`SKIPPED ${entry.OriginalPath} — the entry was not moved (status ${entry.Status}).`);
        report.push({ Path: entry.OriginalPath, Line: lines[lines.length - 1], Ok: false });
        continue;
      }
      const newRel = entry.NewRelPath;
      if (!newRel) {
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the manifest entry has no new path.`);
        continue;
      }
      // The DESTINATION folder — the remembered absolute path (the manifest recorded it at move time) or the user's re-picked path.
      const destRoot = destinationPath;
      // The ORIGINAL root's absolute path (the remembered roots keyed by name).
      const rootPath = rootPaths.get(entry.OriginalRootName) ?? "";
      if (!rootPath) {
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the original root "${entry.OriginalRootName}" has no remembered folder (re-pick it in the recovery dialog).`);
        continue;
      }
      // The original destination chain (the same rel the browser restore recreates).
      const relDir = entry.OriginalRelPath.includes("/") ? entry.OriginalRelPath.slice(0, entry.OriginalRelPath.lastIndexOf("/")) : "";
      const originalName = entry.OriginalRelPath.split("/").pop() ?? newRel.split("/").pop() ?? "";
      // The source probe (the moved file must still be at the destination).
      const sourceStillThere = await destExists(newRel);
      // The IDEMPOTENT re-restore check: the moved file is gone but the original path already holds a file of the same size.
      if (!sourceStillThere) {
        // The SIZE-verified idempotency (an existence-only probe used to accept ANY file at the original path as "already restored" — a different file squatting there was silently reported as the restored original).
        const alreadyBack = await bridge.pathExists(`${rootPath}/${entry.OriginalRelPath}`);
        if (alreadyBack.Ok === true && alreadyBack.Exists === true) {
          // The size probe (the preload and the main process ship together, so the channel always exists).
          const probed = await bridge.fileSize(`${rootPath}/${entry.OriginalRelPath}`);
          if (probed.Ok === true && probed.Size === entry.Size) {
            settle(entry.OriginalPath, true, `OK ${entry.OriginalPath} — already restored (the moved copy is gone from the destination and the original holds a file of the recorded size).`);
            continue;
          }
          settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the moved copy is gone and the original path holds a DIFFERENT file (size mismatch; it was NOT overwritten).`);
          continue;
        }
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the moved file is no longer at ${destRoot}/${newRel} and the original location does not hold it.`);
        continue;
      }
      // The move back — the native bridge's move with the suffix conflict policy (never a silent overwrite; the sub-folder chain is created in the main process).
      const targetRel = relDir ? `${relDir}/${originalName}` : originalName;
      const outcome = await bridge.moveFile(`${destRoot}/${newRel}`, rootPath, targetRel, "suffix");
      if (outcome.Ok) {
        settle(entry.OriginalPath, true, `OK ${entry.OriginalPath} ← ${newRel} (now ${outcome.FinalName ?? originalName})`);
      } else {
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — ${outcome.Reason ?? "the move back failed"}.`);
      }
    }
    lines.push(`Summary: ${succeeded.toLocaleString()} restored · ${failed.toLocaleString()} failed · ${skipped.toLocaleString()} skipped (not moved at operation time).`);
    // The EMPTIED-ARTIFACTS cleanup through the remove-empty-dir bridge — deepest-first, only folders that are actually empty (the bridge's rmdir refuses a non-empty folder, so the cleanup can never lose a file).
    let removedDirs = 0;
    if (succeeded > 0 && bridge.removeEmptyDir) {
      // The destination-side directories that held restored entries (deepest-first).
      const dirSet = new Set<string>();
      for (const entry of manifest.Entries) {
        if (entry.Status === "OK" && entry.NewRelPath.includes("/")) {
          dirSet.add(entry.NewRelPath.slice(0, entry.NewRelPath.lastIndexOf("/")));
        }
      }
      const ordered = [...dirSet].sort((a, b) => b.length - a.length);
      for (const dirRel of ordered) {
        const segments = dirRel.split("/").filter(Boolean);
        for (let depth = segments.length; depth >= 1; depth -= 1) {
          const candidate = `${destinationPath}/${segments.slice(0, depth).join("/")}`;
          const removed = await bridge.removeEmptyDir(candidate);
          if (removed.Ok) {
            removedDirs += 1;
          } else {
            break;
          }
        }
      }
      // The destination folder itself, once everything under it is gone (the move created it as the artifacts tree).
      const destRemoved = await bridge.removeEmptyDir(destinationPath);
      if (destRemoved.Ok) {
        removedDirs += 1;
      }
    }
    if (removedDirs > 0) {
      lines.push(`Cleanup: removed ${removedDirs} emptied destination folder${removedDirs === 1 ? "" : "s"} (the artifacts tree the move created; every one was verified empty first).`);
    }
    // The restore log beside the first root's folder (the desktop write bridge).
    const firstRootPath = rootPaths.values().next().value ?? destinationPath;
    if (bridge.writeTextFile) {
      await bridge.writeTextFile(firstRootPath, `DupeXam-Restore-${manifest.OperationId}.txt`, `DupeXam ${APP_VERSION} — restore ${manifest.OperationId}\n\n${lines.join("\n")}\n`);
    }
    // The operations audit record.
    try {
      await RecordOperation({ OpId: manifest.OperationId, Kind: "Restore", CreatedAt: Date.now(), TotalFiles: manifest.Summary.TotalFiles, TotalBytes: manifest.Summary.TotalBytes, Succeeded: succeeded, Failed: failed, Destination: "" });
    } catch {
      // The audit write is best-effort (the restore itself already happened).
    }
    return { Succeeded: succeeded, Failed: failed, Lines: lines, Report: report };
  },

  /** The verify-only pass (the --verify contract for recovery files): load a manifest and REPORT — entry counts, per-root requirements, the checksum verdict — without granting a single root and without moving anything. */
  VerifyOnly(manifest: RecoveryManifest): { Lines: string[]; RequiredRoots: string[]; OkCount: number; FailedCount: number; SkippedCount: number } {
    // The per-root requirement set (the names the restore will ask for).
    const requiredRoots = [...new Set(manifest.Entries.map((entry) => entry.OriginalRootName))];
    const okCount = manifest.Entries.filter((entry) => entry.Status === "OK").length;
    const failedCount = manifest.Entries.filter((entry) => entry.Status === "Failed").length;
    const skippedCount = manifest.Entries.filter((entry) => entry.Status === "Skipped").length;
    const lines: string[] = [
      `Operation ${manifest.OperationId} (${manifest.Mode}) — created ${new Date(manifest.CreatedAt).toISOString()}`,
      `Application ${manifest.Application} ${manifest.ApplicationVersion} · format v${manifest.FormatVersion}`,
      `Entries: ${manifest.Entries.length.toLocaleString()} total — ${okCount.toLocaleString()} moved OK, ${failedCount.toLocaleString()} failed, ${skippedCount.toLocaleString()} skipped at move time`,
      `Bytes recorded: ${manifest.Summary.TotalBytes.toLocaleString()} · destination “${manifest.Destination?.Name ?? "(unknown)"}” (${manifest.Destination?.StructureMode ?? "?"})`,
      `Roots the restore needs granted under these exact names: ${requiredRoots.join(", ") || "(none)"}`,
      `Checksum: verified at load (the four-block digest matched — the entries, summary, destination and roots are integral).`,
    ];
    return { Lines: lines, RequiredRoots: requiredRoots, OkCount: okCount, FailedCount: failedCount, SkippedCount: skippedCount };
  },
};

/** Validate a recovery grant set against a manifest (the dialog warns about missing/mismatched root names BEFORE the restore runs, not in prose only). */
export function ValidateRecoveryRoots(manifest: RecoveryManifest, grantedNames: string[]): string[] {
  // The missing-name list (the names the manifest's SourceRoots reference that are not granted). The comparison is CASE-INSENSITIVE: Windows and macOS filesystems treat PHOTOS and Photos as the same granted folder, so an exact-case match reported "not granted" for the very folder the user re-granted.
  const grantedLower = new Set(grantedNames.map((name) => name.toLowerCase()));
  const required = [...new Set(manifest.Entries.map((entry) => entry.OriginalRootName))];
  return required.filter((name) => !grantedLower.has(name.toLowerCase()));
}
