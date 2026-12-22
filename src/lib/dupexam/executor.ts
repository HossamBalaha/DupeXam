/** The dispositions: move (recoverable), trash and delete — plus recovery and audit logs. On browsers without the File System Access API (Firefox/Safari), the write dispositions degrade to a bundled ZIP export plus a recovery manifest, never touching the source folder. */
import type { FileRecord, ScanRoot } from "./types";
import { MakeOpId, DownloadText } from "./utils";
import { Sha256 } from "./crypto";
import { RecordOperation, RememberHandle, RecallHandle, PutRecord } from "./storage";
import { DownloadZipAsync, type ZipEntry } from "./zip";
import { APP_NAME, APP_VERSION } from "./config";
import { Logger } from "./logger";
import { GetDesktopBridge } from "./fs-compat";
import { RedactPii } from "./compliance";

/** The move wizard options. */
/** The streamed chunk default (Settings ▸ Performance ▸ Hash chunk owns the live value — this constant is only the fallback when an options object carries none). */
const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;
/** The native-crypto digest cap default (Settings ▸ Performance ▸ Native hash limit owns the live value). */
const DEFAULT_NATIVE_LIMIT_BYTES = 32 * 1024 * 1024;

/** True when a native bridge refusal is a RATE LIMIT refusal — the ONE transient class the renderer can wait out (the limiter's sliding window closes after one second, so a paced retry answers a momentary burst instead of failing the file permanently). */
export function IsRateLimitedRefusal(reason: string | null | undefined): boolean {
  return typeof reason === "string" && reason.toLowerCase().includes("rate limited");
}

/** Run one native bridge call with a SINGLE rate-limit retry: a refusal carrying "rate limited" waits out the limiter's one-second sliding window and tries ONCE more (the second refusal settles as a named failure — a permanent backoff loop never lives inside a bulk disposition). Every mutating native call site (move, trash, delete, organize, restore) routes through this, so an over-budget second can no longer mark hundreds of files failed. */
export async function CallNativeWithRetry<T extends { Ok: boolean; Reason?: string; Skipped?: boolean }>(call: () => Promise<T>): Promise<T> {
  const first = await call();
  if (first.Ok || !IsRateLimitedRefusal(first.Reason)) {
    return first;
  }
  await new Promise((resolve) => setTimeout(resolve, 1100));
  return call();
}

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
  /** Optional: the SECURE erase (the shred disposition — the bytes are overwritten with crypto-random passes before the unlink on the desktop build; a plain-browser run refuses the shred honestly instead of pretending). */
  Secure?: boolean;
}

/** The recovery manifest (the OP-….recovery / ORG-….recovery file). */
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
  /** Optional: the restore-completed timestamp — set ONCE a fully successful restore settles every entry. A manifest carrying this flag is FINISHED: loading it locks the restore buttons (the app refuses a second restore), and the one-click organizer undo skips it (no recovery executes twice). The stamp rides OUTSIDE the four checksummed blocks, so a stamped manifest still verifies under its original ManifestSha256. */
  RestoredAt?: number;
  /** The restore flag — 0 the moment the manifest is written (the operation's files are still moved/organized), flipped to 1 exactly once when a restore settles every entry. A loaded manifest carrying 1 is FINISHED: the app refuses the restore and names WHEN it settled (the multi-recovery guard — a second replay would only hunt for files that are already back). Like RestoredAt, the flag rides OUTSIDE the four checksummed blocks, so a stamped manifest still verifies under its original ManifestSha256. */
  Restored?: 0 | 1;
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
  Summary: { TotalFiles: number; TotalBytes: number; Succeeded: number; Failed: number; /** Optional: the conflict/cancel skipped count (the organizer records it so Succeeded + Failed + Skipped sums to TotalFiles). */ Skipped?: number };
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

/** A move/organize disposition's outcome. SkipReasons tallies the deliberate non-actions BY CATEGORY — "vanished" (the source file is already gone from the tree: an earlier move/organize/restore beat this disposition to it), "changed" (the file's bytes changed since the scan), "conflict" (the destination name is taken under the skip policy / the suffix cap) and "readonly" (an input-mode browser root cannot move) — so the caller's toast names WHY nothing moved instead of a bare count. */
export interface MoveOutcome {
  /** The operation id. */
  OpId: string;
  /** The files moved. */
  Succeeded: number;
  /** The files that failed (named reasons in the manifest). */
  Failed: number;
  /** The deliberate non-actions (all categories). */
  Skipped: number;
  /** The per-category skip tally (the toast's honest breakdown). */
  SkipReasons?: { Vanished: number; Changed: number; Conflict: number; ReadOnly: number };
  /** The files whose bytes CHANGED since the scan and still moved — their CURRENT bytes landed, with a fresh size + SHA-256 in the manifest (the toast names this board so it never reads as a silent mismatch). */
  MovedChanged?: number;
  /** The recovery manifest's landing (false names a refusal before any move). */
  ManifestOk: boolean;
  /** True when the cancel gate stopped the run partway. */
  Cancelled: boolean;
  /** The moved files' paths (the results prune set). */
  SucceededPaths: string[];
  /** The records skipped because their source no longer exists (stale results rows — the caller prunes them so the vanished files cannot be re-selected and re-disposed; the repeat-click loop this closes: every retry reported "0 moved, N skipped" with no hint the rows were dead). */
  VanishedPaths: string[];
  /** The dry-run's rendered destination lines. */
  DryRunLines?: string[];
  /** The refusal reason (a refusal runs nothing). */
  Reason?: string;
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

  /** Move one file (native move() with a checksum-verified copy+delete fallback — the verification STREAMS in 8MB chunks, never a whole-file arrayBuffer: a 4 GB video move allocates the copy chunk only, not 2× the file). Returns the failure reason alongside the verdict so manifests and reports can say WHY (not "permission, vanished file, or checksum mismatch"). The conflict policy only rides the copy-fallback's re-probe (the caller resolved the name once; a concurrent writer taking the name between the plan and the write is re-resolved under the SAME policy instead of overwriting). */
  async MoveFile(source: { ParentHandle: FileSystemDirectoryHandle | null; Name: string; Granted?: import("./fs-compat").GrantedRoot | null; RelPath?: string }, destDir: FileSystemDirectoryHandle, finalName: string, expectedSha256 = "", chunkBytes: number = DEFAULT_CHUNK_BYTES, conflictPolicy: "suffix" | "skip" | "overwrite" = "suffix"): Promise<{ Ok: boolean; Reason: string; Skipped?: boolean; FinalName?: string }> {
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
            return { Ok: true, Reason: "", FinalName: finalName };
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
    // The copy+delete fallback (the copy is ALWAYS checksum-verified against the source before the source is removed — the old gate skipped even the copy-vs-source comparison when the record carried no full digest, so every un-full-hashed file (similar-group members, fast-tier skippers) was copied blind and then deleted).
    let writable: FileSystemWritableFileStream | null = null;
    try {
      // The write-name re-probe (the probe that minted finalName and the write below are two steps — a concurrent writer landing the SAME name in between was silently truncated by createWritable; the re-check re-resolves once under the policy instead of overwriting).
      let writeName = finalName;
      if (conflictPolicy !== "overwrite") {
        const reResolved = await Executor.ResolveConflict(destDir, finalName, conflictPolicy);
        if (reResolved === null) {
          return { Ok: false, Reason: "skipped — the destination name was taken between the plan and the write (skip policy)", Skipped: true };
        }
        writeName = reResolved;
      }
      const written = await destDir.getFileHandle(writeName, { create: true });
      writable = await written.createWritable();
      // The streamed write (slice-by-slice — constant memory).
      const chunkSize = chunkBytes;
      for (let offset = 0; offset < sourceFile.size; offset += chunkSize) {
        const slice = sourceFile.slice(offset, Math.min(offset + chunkSize, sourceFile.size));
        await writable.write(await slice.arrayBuffer());
      }
      await writable.close();
      // The verification: STREAM both source and copy in chunks — never arrayBuffer() the whole pair. The expected SHA-256 is enforced whenever the record carries one; without one the copy-vs-source comparison still runs (an unverified copy followed by a source removal is data loss, not a move).
      const copy = await written.getFile();
      const streamMatch = await Executor.VerifyFilesStreamed(sourceFile, copy, expectedSha256);
      if (!streamMatch) {
        // The partial copy is removed; the source survives untouched.
        try {
          await destDir.removeEntry(writeName);
        } catch {
          // The cleanup is best-effort; the failure is reported below.
        }
        return { Ok: false, Reason: expectedSha256 ? "checksum mismatch — the file's bytes changed after the move (the copy was discarded, the file is untouched)" : "the copy's bytes did not match the source (the copy was discarded, the file is untouched)" };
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
      return { Ok: true, Reason: "", FinalName: writeName };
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
  async VerifySourceBeforeRemoval(record: FileRecord, parent: { ParentHandle: FileSystemDirectoryHandle | null; Name: string; RelPath: string }, roots: ScanRoot[]): Promise<"ok" | "changed" | "vanished"> {
    // The inspection delegate (the verdict rides along).
    return (await Executor.InspectSourceBeforeRemoval(record, parent, roots)).Verdict;
  },

  /** The full pre-disposition inspection: the verdict PLUS the resolved current File, so the MOVE path — which moves a changed file's CURRENT bytes instead of skipping it — can stamp the fresh size and digest into the recovery manifest without resolving the file twice. */
  async InspectSourceBeforeRemoval(record: FileRecord, parent: { ParentHandle: FileSystemDirectoryHandle | null; Name: string; RelPath: string }, roots: ScanRoot[]): Promise<{ Verdict: "ok" | "changed" | "vanished"; File: File | null }> {
    // The no-digest case: nothing recorded, nothing to verify.
    if (!record.QuickHash) {
      // The file must still EXIST though — a vanished source with no recorded digest would
      // otherwise sail into the move and fail mid-flight with a bridge error; the probe below
      // is skipped for digest-less records, so the existence check runs here.
      try {
        const file = parent.ParentHandle ? await (await parent.ParentHandle.getFileHandle(parent.Name)).getFile() : roots[record.RootIdx]?.Granted ? await roots[record.RootIdx].Granted!.GetFile(parent.RelPath) : null;
        return { Verdict: file ? "ok" : "vanished", File: file };
      } catch {
        return { Verdict: "vanished", File: null };
      }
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
      if (!file) {
        return { Verdict: "vanished", File: null };
      }
      if (file.size !== record.Size) {
        return { Verdict: "changed", File: file };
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
            return { Verdict: "ok", File: file };
          }
        } catch {
          // An unavailable algorithm (a WASM failure) — the next candidate still gets its chance.
        }
      }
      return { Verdict: "changed", File: file };
    } catch {
      return { Verdict: "vanished", File: null };
    }
  },

  /** Execute the move disposition (with recovery manifest + logs; the dry-run renders the destination paths instead). */
  async ExecuteMove(options: MoveOptions): Promise<MoveOutcome> {
    // The browser-path destination guard (the native branch below needs no handle; a browser call without one is refused loudly instead of casting null into the executor — the old `null as unknown as FileSystemDirectoryHandle` call-site cast switched the type system off exactly where a real mismatch existed).
    if (!options.DestinationPath && !options.Destination) {
      return { OpId: "", Succeeded: 0, Failed: options.Records.length, Skipped: 0, ManifestOk: false, Cancelled: false, SucceededPaths: [], Reason: "no destination was provided (the browser path needs a granted folder handle; the desktop path needs an absolute path).", VanishedPaths: [] };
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
      for (let recordIdx = 0; recordIdx < options.Records.length; recordIdx += 1) {
        // The cancel probe rides the dry run too (a huge tree's dry run was once an unstoppable block).
        if (options.ShouldCancel?.()) {
          break;
        }
        const record = options.Records[recordIdx];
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
        options.OnProgress?.(recordIdx + 1, options.Records.length, `${destination.name}/${targetRel}${finalName}`);
      }
      return { OpId: opId, Succeeded: 0, Failed: 0, Skipped: 0, ManifestOk: true, Cancelled: options.Records.length > 0 && dryRunLines.length < options.Records.length, SucceededPaths: [], DryRunLines: dryRunLines, VanishedPaths: [] };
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
      Restored: 0,
      Mode: "MoveToFolder" as const,
      Destination: { Name: destination.name, StructureMode: options.StructureMode },
      SourceRoots: options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name })),
      Summary: { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: 0, Failed: 0 },
      ManifestSha256: plannedDigest,
      Entries: planned,
    }, null, 2));
    if (!preManifestOk) {
      return { OpId: opId, Succeeded: 0, Failed: options.Records.length, Skipped: 0, ManifestOk: false, Cancelled: false, SucceededPaths: [], Reason: "the recovery manifest could not be written to the destination — the move was refused before any file moved (re-grant the destination folder and try again).", VanishedPaths: [] };
    }
    // The pre-move manifest ALSO persists to IndexedDB (the Manifests store — the copy on disk and the copy in the browser survive different failure modes).
    try {
      await PutRecord("Manifests", { Id: opId, OperationId: opId, WrittenAt: Date.now(), Manifest: { FormatVersion: 1, Application: APP_NAME, ApplicationVersion: APP_VERSION, OperationId: opId, CreatedAt: Date.now(), Restored: 0, Mode: "MoveToFolder", Destination: { Name: destination.name, StructureMode: options.StructureMode }, SourceRoots: options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name })), Summary: { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: 0, Failed: 0 }, ManifestSha256: plannedDigest, Entries: planned } });
    } catch {
      // The IndexedDB copy is best-effort — the on-disk manifest is the primary record.
    }
    let succeeded = 0;
    let failed = 0;
    let skippedCount = 0;
    const skipReasons = { Vanished: 0, Changed: 0, Conflict: 0, ReadOnly: 0 };
    let cancelled = false;
    // The changed-source moves (the files that moved their CURRENT bytes — the toast names them so a "moved with fresh bytes" board never reads as a silent mismatch).
    let movedChanged = 0;
    // The vanished-source accumulator (stale rows — the caller prunes these too: they cannot be re-disposed, only re-scanned).
    const vanishedPaths: string[] = [];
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
      // The pre-removal source inspection: a VANISHED source is a deliberate skip (a stale row); a CHANGED source still moves — its CURRENT bytes carry a fresh size and a fresh full SHA-256 in the manifest, so the recovery contract stays verifiable and the user's explicit move intent is honored (the recorded scan-time bytes are never what lands).
      const parent = await Executor.ResolveParent(record, options.Roots);
      if (!parent.ParentHandle) {
        // The two faces of a null parent handle: a genuine INPUT-mode root (read-only by design — the export disposition is the supported path, a deliberate skip NOT a failure) vs an FS-API root whose directory chain vanished since the scan (the parent walk's catch returns the same null — the record is STALE, not read-only, and its row prunes like any vanished source).
        const isInputRoot = parent.Root?.Mode === "input";
        skippedCount += 1;
        if (isInputRoot) {
          skipReasons.ReadOnly += 1;
        } else {
          skipReasons.Vanished += 1;
          vanishedPaths.push(record.Path);
        }
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: isInputRoot ? "Skipped — the source is a read-only folder-input file; use the export disposition instead." : "Skipped — the source's folder no longer exists (deleted or renamed since the scan); the results row was stale.", NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, isInputRoot ? "(read-only source)" : "(folder gone)");
        continue;
      }
      const inspect = await Executor.InspectSourceBeforeRemoval(record, parent, options.Roots);
      if (inspect.Verdict === "vanished") {
        // A vanished file is a deliberate skip, never a failure (the VANISHED category names the stale-results story: an earlier disposition already took the file).
        skippedCount += 1;
        skipReasons.Vanished += 1;
        vanishedPaths.push(record.Path);
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: `Skipped — the source file is no longer in its folder (an earlier move, organization or restore already took it); the results row was stale. [observed at ${new Date().toISOString()}; suspected cause: deleted or moved by an external process, an earlier disposition in this session, or a synchronized folder replacing the tree]`, NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(already gone)");
        continue;
      }
      // The changed-source verdict: the file MOVED anyway — its current bytes ride the move, with a fresh full SHA-256 and the CURRENT size in the entry (the scan-time digest describes bytes that no longer exist). MoveFile's copy-vs-source verification still guards a mid-write mutation.
      let effectiveSha = record.FullHash ?? "";
      let effectiveSize = record.Size;
      let changedNote = "";
      if (inspect.Verdict === "changed") {
        movedChanged += 1;
        if (inspect.File) {
          effectiveSize = inspect.File.size;
          try {
            effectiveSha = await Executor.FileSha256(inspect.File, options.NativeLimitBytes ?? DEFAULT_NATIVE_LIMIT_BYTES, options.ChunkBytes ?? DEFAULT_CHUNK_BYTES);
          } catch {
            // The fresh digest failed — an empty digest still restores on the size check.
            effectiveSha = "";
          }
        }
        changedNote = "Moved the file's CURRENT bytes — it changed since the scan (size or quick-digest mismatch), so the entry carries the fresh size and a fresh SHA-256.";
      }
      // The destination relative path per structure mode.
      const rel = parent.RelPath.includes("/") ? parent.RelPath.slice(0, parent.RelPath.lastIndexOf("/") + 1) : "";
      const targetRel = options.StructureMode === "preserve" ? rel : "";
      // The NON-CREATING conflict probe: the name resolves against the existing tree only — a skipped or failed file never leaves an empty created directory behind (the old path created the subdir BEFORE resolving the name).
      const probeDir = await probeSubdir(targetRel);
      const finalName = probeDir ? await Executor.ResolveConflict(probeDir, record.Name, options.ConflictPolicy) : record.Name;
      if (!finalName) {
        // The skipped-collision entry (the conflict policy's deliberate non-action — counts as neither succeeded nor failed; the tally feeds the toast's reason breakdown).
        skippedCount += 1;
        skipReasons.Conflict += 1;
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
      // The move (checksum-verified on the fallback path when the record carries a full digest — a changed source verifies against its FRESH digest, never the stale scan-time one; the conflict policy rides the fallback's re-probe).
      const moveOutcome = await Executor.MoveFile(parent, destDir, finalName, effectiveSha, options.ChunkBytes ?? DEFAULT_CHUNK_BYTES, options.ConflictPolicy);
      const statusOk = moveOutcome.Ok;
      // The FINAL name the write used (a conflict re-resolved between the plan and the write lands as "name (1).ext" — the manifest must record where the file REALLY went, or the restore hunts the planned name in vain; the native branch's FinalName contract, now shared).
      const recordedName = statusOk ? (moveOutcome.FinalName ?? finalName) : finalName;
      // The entry record (the move's OWN reason — never the generic permission line the old text hardwired). A changed-source move carries the fresh size, the fresh digest and the honest note.
      entries.push({
        OriginalPath: record.Path,
        OriginalRootName: parent.Root?.Name ?? "",
        OriginalRelPath: parent.RelPath,
        NewRelPath: `${targetRel}${recordedName}`,
        Size: effectiveSize,
        Sha256: effectiveSha,
        Mtime: record.Mtime,
        Status: statusOk ? "OK" : "Failed",
        Error: statusOk ? changedNote : moveOutcome.Reason || "The move failed.",
        NewPath: `${destination.name}/${targetRel}${recordedName}`,
      });
      if (statusOk) {
        succeeded += 1;
        succeededPaths.push(record.Path);
      } else {
        failed += 1;
      }
      options.OnProgress?.(recordIdx + 1, options.Records.length, `${destination.name}/${targetRel}${finalName}`);
    }
    // The cancelled-move closure: the records the cancel gate never attempted stay in the manifest as Skipped entries (the pre-move crash-marker contract — the final write must name EVERY planned move, not just the processed ones). The attempted set keys by ROOT + PATH — two granted roots sharing a display name (two dropped "backup" folders) produce identical `record.Path` strings, and a path-only key made an un-attempted record in the second root read as attempted, leaving its manifest entry as the pre-move crash marker forever.
    if (cancelled) {
      const attempted = new Set(entries.map((entry) => `${entry.OriginalRootName}::${entry.OriginalPath}`));
      for (const record of options.Records) {
        if (!attempted.has(`${options.Roots[record.RootIdx]?.Name ?? ""}::${record.Path}`)) {
          skippedCount += 1;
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
      Restored: 0,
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
    return { OpId: opId, Succeeded: succeeded, Failed: failed, Skipped: skippedCount, SkipReasons: skipReasons, MovedChanged: movedChanged, ManifestOk: manifestOk, Cancelled: cancelled, SucceededPaths: succeededPaths, VanishedPaths: vanishedPaths };
  },

  /** The desktop native move — every file moves across ABSOLUTE OS paths through the native-fs bridge (the input-grant desktop build stages real disk-backed files). The contract matches ExecuteMove: the pre-move manifest, the dry-run report, the per-entry truth, the checksum-protected recovery file, the logs and the audit record — plus the roots' and the destination's absolute paths recorded INTO the manifest (the restore's remembered folders). */
  async ExecuteMoveNative(options: MoveOptions, destinationPath: string, destinationName: string, bridge: NonNullable<ReturnType<typeof GetDesktopBridge>>): Promise<MoveOutcome> {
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
    // The dry-run report FIRST — the exact destination paths, rendered WITHOUT a single side effect, under the REQUESTED conflict policy (the old preview always walked suffix candidates: a "skip" run previewed a move the real run never performed, and an "overwrite" run previewed a suffix the real run never minted). The cancel probe and the progress callback ride the same loop as the real run (a 100k-record dry run was once an unstoppable, progress-free block).
    if (options.DryRun) {
      const dryRunLines: string[] = [];
      for (let recordIdx = 0; recordIdx < options.Records.length; recordIdx += 1) {
        if (options.ShouldCancel?.()) {
          break;
        }
        const record = options.Records[recordIdx];
        const targetRel = await targetRelOf(record);
        // The policy-resolved name (a read-only pathExists probe — nothing is created).
        let finalName = record.Name;
        let skippedLine = false;
        let nameFound = false;
        if (options.ConflictPolicy === "overwrite" || !bridge.pathExists) {
          finalName = record.Name;
        } else {
          const dot = record.Name.lastIndexOf(".");
          const stem = dot > 0 ? record.Name.slice(0, dot) : record.Name;
          const ext = dot > 0 ? record.Name.slice(dot) : "";
          for (let attempt = 0; attempt <= 100; attempt += 1) {
            const candidate = attempt === 0 ? record.Name : `${stem} (${attempt})${ext}`;
            let probe: { Ok: boolean; Exists?: boolean } | null = null;
            try {
              probe = await bridge.pathExists(`${destinationPath}/${targetRel}${candidate}`);
            } catch {
              probe = null;
            }
            if (!(probe && probe.Ok === true && probe.Exists === true)) {
              finalName = candidate;
              nameFound = true;
              break;
            }
            if (options.ConflictPolicy === "skip" && attempt === 0) {
              skippedLine = true;
              break;
            }
          }
        }
        // The suffix-cap exhaustion (every candidate name taken): the real move answers Skipped — the dry run must not print a move into an occupied name.
        if (!nameFound && options.ConflictPolicy === "suffix") {
          skippedLine = true;
        }
        if (skippedLine) {
          dryRunLines.push(`${record.Path} — SKIPPED (the destination already has a same-name file under the skip policy — nothing moves)`);
        } else {
          dryRunLines.push(`${record.Path} → ${destinationName}/${targetRel}${finalName}`);
        }
        options.OnProgress?.(recordIdx + 1, options.Records.length, `${destinationName}/${targetRel}${finalName}`);
      }
      return { OpId: opId, Succeeded: 0, Failed: 0, Skipped: 0, ManifestOk: true, Cancelled: options.Records.length > 0 && dryRunLines.length < options.Records.length, SucceededPaths: [], DryRunLines: dryRunLines, VanishedPaths: [] };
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
    const preManifest = { FormatVersion: 1, Application: APP_NAME, ApplicationVersion: APP_VERSION, OperationId: opId, CreatedAt: Date.now(), Restored: 0 as 0 | 1, Mode: "MoveToFolder" as const, Destination: { Name: destinationName, StructureMode: options.StructureMode }, DestinationOsPath: destinationPath, SourceRoots: options.Roots.map((root, idx) => ({ Idx: idx, Name: root.Name })), RootOsPaths: rootOsPaths, Summary: { TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: 0, Failed: 0 }, ManifestSha256: plannedDigest, Entries: planned };
    // The manifest-writer gate: a bridge that CANNOT write the recovery manifest refuses the move before any file moves (the same contract the browser branch carries — the old optional check silently proceeded with zero manifests anywhere when an older preload lacked the method).
    if (!bridge.writeTextFile) {
      return { OpId: opId, Succeeded: 0, Failed: options.Records.length, Skipped: 0, ManifestOk: false, Cancelled: false, SucceededPaths: [], Reason: "the desktop bridge cannot write the recovery manifest (writeTextFile is missing — update the app) — the move was refused before any file moved.", VanishedPaths: [] };
    }
    // The native crash marker is CHECKED like the browser one (a refused write aborts before the first move).
    const nativePreOk = await bridge.writeTextFile(destinationPath, `${opId}.recovery`, JSON.stringify(preManifest, null, 2));
    if (!(nativePreOk && nativePreOk.Ok)) {
      return { OpId: opId, Succeeded: 0, Failed: options.Records.length, Skipped: 0, ManifestOk: false, Cancelled: false, SucceededPaths: [], Reason: `the recovery manifest could not be written to the destination (${(nativePreOk as { Reason?: string } | undefined)?.Reason ?? "the write was refused"}) — the move was refused before any file moved.`, VanishedPaths: [] };
    }
    // The pre-move manifest ALSO persists to IndexedDB (the Manifests store — the copy in the browser survives the destination folder).
    try {
      await PutRecord("Manifests", { Id: opId, OperationId: opId, WrittenAt: Date.now(), Manifest: preManifest });
    } catch {
      // The IndexedDB copy is best-effort — the on-disk manifest is the primary record.
    }
    let succeeded = 0;
    let failed = 0;
    let skippedCount = 0;
    const skipReasons = { Vanished: 0, Changed: 0, Conflict: 0, ReadOnly: 0 };
    let cancelled = false;
    // The changed-source moves (the same fresh-bytes board the browser path carries).
    let movedChanged = 0;
    const succeededPaths: string[] = [];
    const vanishedPaths: string[] = [];
    // The per-record native move.
    for (let recordIdx = 0; recordIdx < options.Records.length; recordIdx += 1) {
      // The rate-limit gate: the cancel probe stops at the NEXT file (the finished files stay moved; the manifest carries the truth).
      if (options.ShouldCancel?.()) {
        cancelled = true;
        break;
      }
      const record = options.Records[recordIdx];
      // The pre-removal source inspection: a VANISHED source is a deliberate skip (the stale-row contract); a CHANGED source still moves — the manifest entry records the CURRENT size and a fresh SHA-256 instead of the scan-time lie.
      const parent = await Executor.ResolveParent(record, options.Roots);
      const inspect = await Executor.InspectSourceBeforeRemoval(record, parent, options.Roots);
      if (inspect.Verdict === "vanished") {
        // A vanished file is a deliberate SKIP, never a failure (the browser branch carries the
        // same contract — the native branch used to inflate Failed with every skip, so the toast
        // reported "57 failed" for an operation where nothing failed: the files had already been
        // moved by the organizer between the scan and the disposition). The VANISHED category
        // (the source no longer resolves at all) names the real story: an earlier move, organize
        // or restore already took the file — the results row under it is stale.
        skippedCount += 1;
        skipReasons.Vanished += 1;
        vanishedPaths.push(record.Path);
        entries.push({ OriginalPath: record.Path, OriginalRootName: parent.Root?.Name ?? "", OriginalRelPath: parent.RelPath, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: `Skipped — the source file is no longer in its folder (an earlier move, organization or restore already took it); the results row was stale. [observed at ${new Date().toISOString()}; suspected cause: deleted or moved by an external process, an earlier disposition in this session, or a synchronized folder replacing the tree]`, NewPath: "" });
        options.OnProgress?.(recordIdx + 1, options.Records.length, "(already gone)");
        continue;
      }
      // The changed-source stamps: the CURRENT size + a fresh full SHA-256 (the recorded digest describes bytes that no longer exist).
      let effectiveSha = record.FullHash ?? "";
      let effectiveSize = record.Size;
      let changedNote = "";
      if (inspect.Verdict === "changed") {
        movedChanged += 1;
        if (inspect.File) {
          effectiveSize = inspect.File.size;
          try {
            effectiveSha = await Executor.FileSha256(inspect.File, options.NativeLimitBytes ?? DEFAULT_NATIVE_LIMIT_BYTES, options.ChunkBytes ?? DEFAULT_CHUNK_BYTES);
          } catch {
            // The fresh digest failed — an empty digest still restores on the size check.
            effectiveSha = "";
          }
        }
        changedNote = "Moved the file's CURRENT bytes — it changed since the scan (size or quick-digest mismatch), so the entry carries the fresh size and a fresh SHA-256.";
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
      // The per-record bridge isolation: an IPC rejection (a dead shell process, a dropped channel) settles THIS record as a failure instead of rejecting the whole loop mid-flight — the browser loop carries the same per-step isolation, and 200 already-moved files once ended with no manifest, no audit and a rejected promise.
      let moveOutcome: { Ok: boolean; FinalName?: string; Reason?: string; Skipped?: boolean };
      try {
        moveOutcome = await CallNativeWithRetry(() => bridge.moveFile(srcPath, destinationPath, `${targetRel}${record.Name}`, options.ConflictPolicy));
      } catch (bridgeError) {
        moveOutcome = { Ok: false, Reason: `the desktop bridge call failed (${String((bridgeError as Error)?.message ?? bridgeError)})` };
      }
      // The skipped-collision entry (the conflict policy's deliberate non-action — the main process already named the exact reason).
      if (!moveOutcome.Ok && moveOutcome.Skipped) {
        skippedCount += 1;
        skipReasons.Conflict += 1;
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
        Size: effectiveSize,
        Sha256: effectiveSha,
        Mtime: record.Mtime,
        Status: moveOutcome.Ok ? "OK" : "Failed",
        Error: moveOutcome.Ok ? changedNote : moveOutcome.Reason || "The move failed.",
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
          skippedCount += 1;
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
      Restored: 0,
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
    // The FINAL manifest also persists to IndexedDB (the Manifests store — the on-disk copy and the browser copy survive different failure modes; the store once held only the stale pre-move crash marker forever).
    try {
      await PutRecord("Manifests", { Id: opId, OperationId: opId, WrittenAt: Date.now(), Manifest: manifest });
    } catch (manifestStoreError) {
      Logger.Warn("The final recovery manifest could not be persisted to the browser store", String((manifestStoreError as Error)?.message ?? manifestStoreError));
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
    } catch (auditError) {
      // The audit write failure is NAMED, never silent (a destructive operation with no audit record is a contract break — the quota exhaustion that causes it stays visible in the log).
      Logger.Warn("The operations audit record could not be written (the move itself succeeded)", String((auditError as Error)?.message ?? auditError));
    }
    return { OpId: opId, Succeeded: succeeded, Failed: failed, Skipped: skippedCount, SkipReasons: skipReasons, MovedChanged: movedChanged, ManifestOk: manifestOk, Cancelled: cancelled, SucceededPaths: succeededPaths, VanishedPaths: vanishedPaths };
  },

  /** The desktop-bridge OS-trash probe: the Electron shell exposes window.dupexamDesktop.trashFile — the OS trash (Finder/Explorer/Trash) replaces the .dupexam-trash folder WHENEVER the renderer's File objects resolve to a real OS path through the preload's webUtils bridge (the File.path property was removed in Electron 32, so the old property read always returned undefined; plain browser File objects have no OS path either, so the .dupexam-trash fallback is the honest expectation there). The outcome carries the typed refusal reason — null means "the bridge itself could not be reached for this file" (the loop renders its own line for that case). */
  async TrashToOs(record: FileRecord, roots: ScanRoot[]): Promise<{ Ok: boolean; Reason?: string } | null> {
    // The bridge probe (absent in the plain browser — the .dupexam-trash path runs there).
    const bridge = (globalThis as unknown as { dupexamDesktop?: { trashFile?(path: string): Promise<{ Ok: boolean; Reason?: string }>; resolveOsPath?(file: File): string } }).dupexamDesktop;
    if (!bridge?.trashFile) {
      return null;
    }
    try {
      // The OS path resolution through the preload's webUtils bridge (the supported Electron 32+ path resolver). The ROOT's own stamped OsPath resolves FIRST — a drag-granted FS-API root carries an OsPath but its File objects resolve no OS path through webUtils, so the File-only resolution made every OS trash on such a root fail with "the disk location could not be resolved" while Move and Delete (which try OsPath first) succeeded over the same root.
      const root = roots[record.RootIdx];
      const rel = root ? record.Path.slice(root.Name.length + 1) : "";
      let osPath: string | null = null;
      if (root?.Granted?.OsPath) {
        osPath = `${root.Granted.OsPath}/${rel}`;
      }
      if (!osPath) {
        const file = root?.Granted ? await root.Granted.GetFile(rel) : null;
        if (file && bridge.resolveOsPath) {
          osPath = bridge.resolveOsPath(file);
        }
      }
      if (!osPath) {
        return null;
      }
      // The narrowed capture (the retry closure loses the optional-chain narrowing).
      const trashFileNative = bridge.trashFile;
      return await CallNativeWithRetry(() => trashFileNative(osPath));
    } catch (error) {
      return { Ok: false, Reason: `the OS trash call failed (${String((error as Error)?.message ?? error)})` };
    }
  },

  /** Execute the app-trash disposition (NOT recoverable; the desktop build routes to the OS trash when its bridge exists). */
  async ExecuteTrash(options: TrashOptions): Promise<{ OpId: string; Succeeded: number; Failed: number; Skipped: number; Cancelled: boolean; SucceededPaths: string[]; VanishedPaths?: string[]; DryRunLines?: string[]; Reason?: string }> {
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
      return { OpId: opId, Succeeded: 0, Failed: 0, Skipped: 0, Cancelled: false, SucceededPaths: [], DryRunLines: dryRunLines };
    }
    // The upfront refusal (the same guard ExecuteMove carries): a run with NO OS-trash bridge and NO granted trash root can never trash a single file — failing every record one-by-one with "no trash destination" wasted a full loop and a misleading error list. The refusal names the fix before anything is attempted.
    if (!GetDesktopBridge()?.trashFile && !options.TrashRoot) {
      return { OpId: opId, Succeeded: 0, Failed: options.Records.length, Skipped: 0, Cancelled: false, SucceededPaths: [], VanishedPaths: [], DryRunLines: [], Reason: "the trash needs either the desktop build's OS-trash bridge or a granted trash root — grant a trash folder (or run the desktop build) and retry." };
    }
    // The OS-trash path first (the desktop bridge): the platform trash wins whenever it exists.
    const osTargets = options.Records;
    let succeeded = 0;
    let skipped = 0;
    let failed = 0;
    let cancelled = false;
    const succeededPaths: string[] = [];
    const vanishedPaths: string[] = [];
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
        const osVerify = await Executor.VerifySourceBeforeRemoval(record, parent, options.Roots);
        if (osVerify !== "ok") {
          // A changed or vanished file is a deliberate SKIP, never a failure (the same contract the move branches carry — the count must not read as an error when the file simply changed on disk). A VANISHED source means an earlier disposition already took the file — the line names the stale row and the prune set carries it.
          lines.push(`SKIPPED ${record.Path} — ${osVerify === "vanished" ? "the file is already gone from the tree (an earlier move, organization or restore took it); the results row was stale" : "the file changed since the scan"}; it was NOT trashed.`);
          skipped += 1;
          if (osVerify === "vanished") {
            vanishedPaths.push(record.Path);
          }
          options.OnProgress?.(recordIdx + 1, osTargets.length, osVerify === "vanished" ? "(already gone)" : "(changed)");
          continue;
        }
        const osOutcome = await Executor.TrashToOs(record, options.Roots);
        if (osOutcome?.Ok) {
          succeeded += 1;
          succeededPaths.push(record.Path);
          lines.push(`OK ${record.Path} → the OS trash`);
          options.OnProgress?.(recordIdx + 1, osTargets.length, "the OS trash");
          continue;
        }
        failed += 1;
        // The typed refusal carries the ACTUAL cause (a locked file, a vanished path, a rate limit the retry did not outwait) — the old fixed line claimed "its disk location could not be resolved" for every refusal class at once, which named the wrong suspect whenever the location resolved fine.
        lines.push(`FAILED ${record.Path} — ${osOutcome?.Reason ?? "the file's disk location could not be resolved through the desktop bridge (no OS path for this record)."}`);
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
      const browserTrashVerify = await Executor.VerifySourceBeforeRemoval(record, parent, options.Roots);
      if (browserTrashVerify !== "ok") {
        // A changed or vanished file is a deliberate SKIP, never a failure (the same contract every other disposition branch carries). A VANISHED source names the stale row and joins the prune set.
        lines.push(`SKIPPED ${record.Path} — ${browserTrashVerify === "vanished" ? "the file is already gone from the tree (an earlier disposition took it); the results row was stale" : "the file changed since the scan"}; it was NOT trashed.`);
        skipped += 1;
        if (browserTrashVerify === "vanished") {
          vanishedPaths.push(record.Path);
        }
        options.OnProgress?.(recordIdx + 1, osTargets.length, browserTrashVerify === "vanished" ? "(already gone)" : "(changed)");
        continue;
      }
      // The .dupexam-trash move (structure preserved). The nested subdir chain carries the SAME per-record isolation the trash-root creation carries (an unguarded EnsureSubDir once rejected the whole loop mid-run, leaving records 1-2 in the trash with no audit record).
      const rel = parent.RelPath.includes("/") ? parent.RelPath.slice(0, parent.RelPath.lastIndexOf("/") + 1) : "";
      let destDir: FileSystemDirectoryHandle | null = null;
      if (trashDir && rel) {
        try {
          destDir = await Executor.EnsureSubDir(trashDir, rel);
        } catch (subdirError) {
          failed += 1;
          lines.push(`FAILED ${record.Path} — the trash folder could not be created (${(subdirError as Error)?.message ?? "error"}).`);
          options.OnProgress?.(recordIdx + 1, osTargets.length, "(trash folder refused)");
          continue;
        }
      } else {
        destDir = trashDir;
      }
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
    return { OpId: opId, Succeeded: succeeded, Failed: failed, Skipped: skipped, Cancelled: cancelled, SucceededPaths: succeededPaths, VanishedPaths: vanishedPaths };
  },

  /** Execute the permanent delete disposition (NOT recoverable). */
  async ExecuteDelete(options: DeleteOptions): Promise<{ OpId: string; Succeeded: number; Failed: number; Cancelled: boolean; SucceededPaths: string[]; VanishedPaths?: string[]; DryRunLines?: string[] }> {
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
    const vanishedPaths: string[] = [];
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
      const delVerify = await Executor.VerifySourceBeforeRemoval(record, parent, options.Roots);
      if (delVerify !== "ok") {
        // A changed or vanished file is a deliberate SKIP, never a failure (the same contract every other disposition branch carries). A VANISHED source names the stale row and joins the prune set.
        lines.push(`SKIPPED ${record.Path} — ${delVerify === "vanished" ? "the file is already gone from the tree (an earlier disposition took it); the results row was stale" : "the file changed since the scan"}; it was NOT deleted.`);
        if (delVerify === "vanished") {
          vanishedPaths.push(record.Path);
        }
        options.OnProgress?.(recordIdx + 1, options.Records.length, delVerify === "vanished" ? "(already gone)" : "(changed)");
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
          osPath = file && typeof desktopBridge.resolveOsPath === "function" ? desktopBridge.resolveOsPath(file) : "";
        }
        if (!osPath) {
          failed += 1;
          lines.push(`FAILED ${record.Path} — the disk location could not be resolved through the desktop bridge.`);
          options.OnProgress?.(recordIdx + 1, options.Records.length, "(no disk path)");
          continue;
        }
        // The per-record bridge isolation (a rejected IPC once aborted the delete loop mid-flight with no audit record). The SECURE flag routes to the shred bridge first (the overwrite passes, then the unlink); the plain delete stays the default.
        let outcome: { Ok: boolean; Reason?: string };
        try {
          // The narrowed captures (the retry closures lose the optional-chain narrowing).
          const secureEraseNative = desktopBridge.secureErase;
          const deleteFileNative = desktopBridge.deleteFile;
          if (options.Secure && typeof secureEraseNative === "function") {
            outcome = await CallNativeWithRetry(() => secureEraseNative(osPath));
          } else if (options.Secure) {
            // The shred was requested but the preload lacks the bridge (an older desktop build) — the honest refusal, never a plain delete masquerading as a shred.
            outcome = { Ok: false, Reason: "the secure-erase bridge is unavailable in this build — update the desktop app, or run the plain delete" };
          } else {
            outcome = await CallNativeWithRetry(() => deleteFileNative(osPath));
          }
        } catch (bridgeError) {
          outcome = { Ok: false, Reason: `the desktop bridge call failed (${String((bridgeError as Error)?.message ?? bridgeError)})` };
        }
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
        // The shred contract in the plain browser: the FS API cannot overwrite bytes in place — the shred degrades to an HONEST FAILURE naming the limitation, never a plain removeEntry dressed as a secure erase.
        if (options.Secure) {
          failed += 1;
          lines.push(`FAILED ${record.Path} — the secure erase needs the desktop build (the browser's file API cannot overwrite bytes in place).`);
          options.OnProgress?.(recordIdx + 1, options.Records.length, "(shred unavailable)");
          continue;
        }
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
    return { OpId: opId, Succeeded: succeeded, Failed: failed, Cancelled: cancelled, SucceededPaths: succeededPaths, VanishedPaths: vanishedPaths };
  },

  /** The Firefox/Safari degradation (no FS API): bundle the selected files as ONE ZIP archive (copies, the browser's single save flow — no throttled per-file anchor burst) plus the recovery manifest and the operation logs inside it — the source folder is never modified. The optional DEFLATE pass (when the browser exposes CompressionStream) and the sidecar .sha256 checksum file ride along. */
  async ExecuteCopyExport(options: { Records: FileRecord[]; Roots: ScanRoot[]; Kind: "MoveToFolder" | "Trash"; Label: string; Deflate?: boolean; SidecarSha256?: boolean; RedactPii?: boolean }): Promise<{ OpId: string; Succeeded: number; Failed: number; Reason?: string; RetrySidecar?: () => void }> {
    // The operation identity.
    const opId = MakeOpId();
    // The entries accumulator (the same recovery-manifest shape the FS-API move writes).
    const entries: RecoveryEntry[] = [];
    // The archive members (files + manifest + logs under the operation folder).
    const members: ZipEntry[] = [];
    let succeeded = 0;
    let failed = 0;
    // The in-memory archive budget (the whole ZIP buffers in RAM — a 2 GiB cap stops a multi-GB export from OOMing the tab; the export names the overflow instead of dying). ZIP64 removed the FORMAT ceiling (65,535 entries / 4 GiB), not the MEMORY one — the budget stays the honest limit and its message names it as such.
    const budgetBytes = 2 * 1024 * 1024 * 1024;
    let budgetUsed = 0;
    // The 65,535-entry soft guard: the ZIP64 tier ACCEPTS larger sets, but an export that large is almost always an accidental select-all — warn in the audit record instead of silently shipping a 4 GiB+ members table.
    const ZIP64_SOFT_ENTRY_CEILING = 0xffff;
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
          // The PII redaction (the privacy contract: text-like members' emails/phones/card-shaped runs are masked IN THE ARCHIVE COPY — the source file on disk is never touched; a redacted member's sidecar digest names the REDACTED bytes so the archive is self-consistent).
          let archiveBytes = bytes;
          if (options.RedactPii && /\.(txt|md|csv|json|xml|yml|yaml|log|ini|cfg|conf|ts|js|py|html|css)$/i.test(record.Ext) && bytes.byteLength <= 4 * 1024 * 1024) {
            try {
              const text = new TextDecoder().decode(bytes);
              const redacted = RedactPii(text);
              archiveBytes = new TextEncoder().encode(redacted.Text);
              if (redacted.Masked.some((family) => family.Count > 0)) {
                const total = redacted.Masked.reduce((acc, family) => acc + family.Count, 0);
                Logger.Info("PII redacted in the export copy", `${record.Path}: ${total.toLocaleString()} potential identifier${total === 1 ? "" : "s"} masked (${redacted.Masked.filter((f) => f.Count > 0).map((f) => `${f.Count} ${f.Label.toLowerCase()}`).join(", ")}) — the source file is untouched`);
              }
            } catch {
              // The decode failed (binary content under a text extension) — the member rides unredacted.
            }
          }
          // The budget charges the REAL buffered bytes and the gate re-checks them (a file that grew since the scan used to slip its larger actual bytes past the scan-time gate; a read that throws charges nothing).
          if (budgetUsed + bytes.byteLength > budgetBytes) {
            failed += 1;
            entries.push({ OriginalPath: record.Path, OriginalRootName: root?.Name ?? "", OriginalRelPath: rel, NewRelPath: "", Size: record.Size, Sha256: record.FullHash ?? "", Mtime: record.Mtime, Status: "Skipped", Error: `Skipped — the file grew to ${bytes.byteLength.toLocaleString()} bytes since the scan and no longer fits the 2 GiB archive budget.`, NewPath: "" });
            continue;
          }
          // The ACTUAL-bytes digest (the manifest once stamped the scan-time SHA-256 over whatever bytes landed in the archive — a file edited after the scan shipped a manifest that lied about its own contents). The digest derives from the bytes that are actually zipped; a known FullHash that disagrees marks the entry Failed instead.
          // THE CHANGE-DETECTION DIGEST READS THE PRE-REDACTION BYTES: the redaction rewrites the member in the archive, so hashing `archiveBytes` (the redacted copy) compared a scan-time hash of the ORIGINAL bytes against a digest of the MASKED bytes — every redacted member that carried a FullHash failed as "the file changed since the scan" although nothing changed. The manifest's Sha256 field keeps carrying the ARCHIVED (possibly redacted) digest so the archive stays self-consistent.
          const actualSha = new Sha256();
          actualSha.Update(bytes);
          const digestHex = actualSha.Digest();
          const archivedSha = archiveBytes === bytes ? digestHex : (() => { const archivedHasher = new Sha256(); archivedHasher.Update(archiveBytes); return archivedHasher.Digest(); })();
          const recordedSha = record.FullHash ?? "";
          if (recordedSha && recordedSha !== digestHex) {
            failed += 1;
            entries.push({ OriginalPath: record.Path, OriginalRootName: root?.Name ?? "", OriginalRelPath: rel, NewRelPath: "", Size: record.Size, Sha256: recordedSha, Mtime: record.Mtime, Status: "Failed", Error: "The file changed since the scan (its bytes no longer match the recorded SHA-256) — it was NOT archived.", NewPath: "" });
            continue;
          }
          budgetUsed += bytes.byteLength;
          members.push({ Path: `${opId}/files/${root?.Name ?? "root"}/${rel}`, Data: archiveBytes, Deflate: options.Deflate });
          succeeded += 1;
          entries.push({ OriginalPath: record.Path, OriginalRootName: root?.Name ?? "", OriginalRelPath: rel, NewRelPath: `${opId}/files/${root?.Name ?? "root"}/${rel}`, Size: bytes.byteLength, Sha256: archivedSha, Mtime: record.Mtime, Status: "OK", Error: "", NewPath: `ZIP ${opId}: files/${root?.Name ?? "root"}/${rel}` });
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
    // The one-archive download (the single save dialog — Firefox's per-file throttle never engages; the sidecar checksum lands beside it on request). The build is ISOLATED: a bounds throw settles as a named failure instead of rejecting the whole disposition and losing the audit record.
    let outcome: { Sha256: string; SkippedSidecar?: boolean; RetrySidecar?: () => void };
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
    // The ZIP64-tier audit note (a members table past the classic 65,535-entry ceiling rode the ZIP64 extension — the audit record names the tier so a support triage never mistakes it for a writer defect).
    if (members.length > ZIP64_SOFT_ENTRY_CEILING) {
      Logger.Warn("The export archive used the ZIP64 extension", `${members.length.toLocaleString()} members crossed the classic 65,535-entry ceiling; the archive is valid — verify it opens in an extractor built this decade`);
    }
    // The operations audit record (the Destination names the archive the browser saved).
    try {
      await RecordOperation({ OpId: opId, Kind: options.Kind, CreatedAt: Date.now(), TotalFiles: options.Records.length, TotalBytes: options.Records.reduce((acc, r) => acc + r.Size, 0), Succeeded: succeeded, Failed: failed, Destination: `ZIP DupeXam-Export-${opId} (${options.Label}) · sha256 ${outcome.Sha256.slice(0, 12)}…` });
    } catch {
      // The audit write is best-effort (the archive already downloaded at this point).
    }
    return { OpId: opId, Succeeded: succeeded, Failed: failed, RetrySidecar: outcome.RetrySidecar };
  },
};

/** The recovery engine + the grant validation re-exported from their own module (recovery.ts) — the restore path split out of the dispositions executor; every existing import keeps working through this line. */
export { RecoveryEngine, ValidateRecoveryRoots } from "./recovery";
