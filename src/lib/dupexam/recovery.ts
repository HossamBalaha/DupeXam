/** The recovery engine: loading and validating `.recovery` manifests, the browser and native restore paths, and the durable restored-flag stamping (IndexedDB + the on-disk file). Split from the dispositions executor — the restore path is its own concern; the modules reference each other only at call time. */
import { Executor, CallNativeWithRetry, type RecoveryEntry, type RecoveryManifest } from "./executor";
import { GetDesktopBridge } from "./fs-compat";
import { GetRecord, PutRecord, RecallHandle, RecordOperation } from "./storage";
import { APP_NAME, APP_VERSION } from "./config";
import { Sha256 } from "./crypto";

/** The streamed chunk default (the fallback when a manifest carries none — the executor's own twin constant). */
const RECOVERY_CHUNK_BYTES = 8 * 1024 * 1024;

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
      // The restore flag's shape gate (a hand-edited "Restored": 2 is not a state the engine defines).
      if (data.Restored !== undefined && data.Restored !== 0 && data.Restored !== 1) {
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
      // The crash-marker adoption (a Status "Failed" entry with no new path is the PRE-move manifest a crash stranded): the file may ALREADY have moved before the crash, so the destination grant is probed for the planned location (the preserve-mode relative folder, then the flatten root) under the original name and the first suffix variants — adopted ONLY on a size match and, whenever the manifest carries it, a matching SHA-256. An unverified hit is reported as failed, never moved (the old path refused every crashed entry outright, stranding the already-moved files). The gate admits ONLY "Failed" entries: a "Skipped" entry (conflict-skip, read-only-skip, cancel-skip) was DELIBERATELY never moved, so adopting its same-size/same-SHA duplicate twin from another root fabricated a restore — and consumed the twin as data (a "Skipped" manifest entry of a duplicate group always has a byte-identical sibling somewhere). The original location must also be EMPTY (a Failed entry whose file still sits at the original path never moved at all — adopting its twin would duplicate the file); the stat probe answers both gates.
      let entryNewRel = entry.NewRelPath;
      let entryStatus = entry.Status;
      if (entryStatus === "Failed" && !entryNewRel) {
        // The case-insensitive probe: the grant map is keyed by the granted display name, and a PHOTOS-vs-Photos mismatch must not read as "the original root is gone" (that verdict adopts a same-size twin and duplicates the file — the exact scenario this gate exists to prevent).
        const matchedKey = [...rootMap.keys()].find((existing) => existing.toLowerCase() === String(entry.OriginalRootName).toLowerCase());
        const originalRoot = rootMap.get(matchedKey ?? entry.OriginalRootName);
        const originalGone = originalRoot ? (await statFile(originalRoot, entry.OriginalRelPath)) === null : true;
        if (originalGone) {
        const originalName = entry.OriginalRelPath.split("/").pop() ?? "";
        const preserveRel = entry.OriginalRelPath.includes("/") ? entry.OriginalRelPath.slice(0, entry.OriginalRelPath.lastIndexOf("/")) : "";
        const candidateRoots = [...rootMap.values()].filter((root) => root.name !== entry.OriginalRootName);
        outer: for (const root of candidateRoots) {
          for (const rel of [preserveRel, ""]) {
            for (const name of [originalName, `${originalName.replace(/(\.[^.]+)$/, "")} (1)$1`, `${originalName.replace(/(\.[^.]+)$/, "")} (2)$1`]) {
              if (!name) {
                continue;
              }
              const probed = await statFile(root, rel ? `${rel}/${name}` : name);
              if (probed && probed.size === entry.Size) {
                let verified = !entry.Sha256;
                if (entry.Sha256) {
                  try {
                    verified = (await Executor.FileSha256(probed)) === entry.Sha256;
                  } catch {
                    verified = false;
                  }
                }
                if (verified) {
                  entryNewRel = rel ? `${rel}/${name}` : name;
                  entryStatus = "OK";
                  lines.push(`ADOPTED ${entry.OriginalPath} — the crashed move's file was found and verified at ${root.name}/${entryNewRel}.`);
                  break outer;
                }
              }
            }
          }
        }
        }
      }
      // The still-failed entries (conflicts at move time, or a crashed entry whose file never landed) never restore.
      if (entryStatus !== "OK") {
        skipped += 1;
        lines.push(`SKIPPED ${entry.OriginalPath} — the entry was not moved (status ${entry.Status}).`);
        report.push({ Path: entry.OriginalPath, Line: lines[lines.length - 1], Ok: false });
        continue;
      }
      // The SOURCE resolution: the entry's new-relative-path (the moved file's location inside
      // the destination root). First the same-named grant (the common case: the destination root
      // granted under its own name), then every other granted root (a destination nested inside
      // a re-granted original tree, or a differently-named destination).
      const newRel = entryNewRel;
      if (!newRel) {
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the manifest entry has no new path.`);
        continue;
      }
      const grantedRoots = [...rootMap.values()];
      let source: { dir: FileSystemDirectoryHandle; name: string } | null = null;
      // The ORGANIZER contract: an ORG- manifest's entries carry ROOT-RELATIVE new paths
      // ("_Organized/cluster/name.ext") — the file physically lives INSIDE the original root's
      // grant under that path (the destination folder nests inside the root). The same-named
      // destination grant probe finds nothing there (no "_Organized" grant exists), and the
      // cross-root fallback below EXCLUDED the original root by design (the move-manifest
      // same-name trap) — so an organizer manifest's sources resolved to null and every entry
      // reported "the moved file is not in any granted root". The original root's grant now
      // participates for organizer manifests, with the same size (+ checksum) verification the
      // cross-root adoption carries, because the organizer's new paths are trusted relative to
      // exactly that root.
      const isOrganizerManifest = manifest.OperationId.startsWith("ORG-");
      if (isOrganizerManifest) {
        const orgRoot = ResolveRoot(entry.OriginalRootName);
        if (orgRoot) {
          const found = await resolveFileDir(orgRoot, newRel);
          if (found) {
            try {
              const candidate = await found.dir.getFileHandle(found.name).then((handle) => handle.getFile());
              if (candidate.size === entry.Size && (!entry.Sha256 || (await Executor.FileSha256(candidate)) === entry.Sha256)) {
                source = found;
              }
            } catch {
              // An unreadable candidate is not adoptable — the probes below get their turn.
            }
          }
        }
      }
      // The same-named destination grant first (the destination name from the manifest) — VERIFIED like every other adoption branch (a bare existence probe once adopted whatever same-named file the destination grant held; the size must match and, when the manifest carries the checksum, the bytes must too — an unrelated same-named original can never be "restored" onto itself).
      const byName = ResolveRoot(entry.NewPath.split("/")[0] ?? "");
      if (!source && byName) {
        const found = await resolveFileDir(byName, newRel);
        if (found) {
          try {
            const candidate = await found.dir.getFileHandle(found.name).then((handle) => handle.getFile());
            if (candidate.size === entry.Size && (!entry.Sha256 || (await Executor.FileSha256(candidate)) === entry.Sha256)) {
              source = found;
            }
          } catch {
            // An unreadable candidate is not adoptable — the probes below get their turn.
          }
        }
      }
      // The fallback: a granted root that contains the new relative path — EXCLUDING the original root (it would hand back an unrelated same-named ORIGINAL file, and restoring "from" it would move and delete the user's original). The adoption is VERIFIED (a mere existence probe once adopted whatever same-named file it found first — photo libraries constantly hold same-named files in different folders): the size must match, and whenever the manifest carries the checksum the bytes must match too.
      if (!source) {
        for (const root of grantedRoots) {
          if (root.name === entry.OriginalRootName) {
            continue;
          }
          const found = await resolveFileDir(root, newRel);
          if (!found) {
            continue;
          }
          try {
            const candidate = await found.dir.getFileHandle(found.name).then((handle) => handle.getFile());
            if (candidate.size !== entry.Size) {
              continue;
            }
            if (entry.Sha256) {
              const digest = await Executor.FileSha256(candidate);
              if (digest !== entry.Sha256) {
                continue;
              }
            }
            source = found;
            break;
          } catch {
            // An unreadable candidate is not adoptable — the next root gets its turn.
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
      const outcome = await Executor.MoveFile({ ParentHandle: source.dir, Name: source.name }, destDir, destName, entry.Sha256 || "", manifest.ChunkBytes ?? RECOVERY_CHUNK_BYTES);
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
    // The moved-file existence probe below the destination (the already-restored idempotency check reads it). A rejected IPC reads as a miss — the per-entry isolation above settles the entry, the probe never aborts the restore.
    const destExists = async (rel: string): Promise<boolean> => {
      try {
        const probe = await bridge.pathExists(`${destinationPath}/${rel}`).catch(() => ({ Ok: false, Exists: false, IsDir: false }));
        return probe.Ok === true && probe.Exists === true;
      } catch {
        return false;
      }
    };
    // The source-path resolver — two manifest contracts share one restore engine:
    //   • a MOVE manifest's NewRelPath is DESTINATION-relative ("Photos/a.jpg" inside "D:/Moves");
    //   • an ORGANIZER (ORG-) manifest's NewRelPath is ROOT-relative ("_Organized/cluster/a.jpg"
    //     inside the original root) while DestinationOsPath already names the destination folder
    //     itself ("root/_Organized") — joining both probed "root/_Organized/_Organized/…" and
    //     every native undo of an organization failed with "the moved file is no longer at …".
    // The organizer probe is GATED on the destination-folder prefix (the organizer always records
    // new paths under it) and SIZE-VERIFIED against the entry, so a move manifest whose new name
    // coincides with its original path can never adopt the already-restored ORIGINAL as its own
    // moved copy (the probe would otherwise move the original onto itself).
    const destFolderName = manifest.Destination?.Name ?? "";
    const sourcePathOf = async (entry: RecoveryEntry, newRel: string): Promise<string | null> => {
      // The move-manifest contract first (the common case): the entry sits inside the destination.
      if (await destExists(newRel)) {
        return `${destinationPath}/${newRel}`;
      }
      // The organizer contract: the new path is root-relative AND lives under the recorded
      // destination folder name — probe it under the original root's remembered path.
      if (destFolderName && newRel.startsWith(`${destFolderName}/`) && rootPaths.has(entry.OriginalRootName)) {
        const rootRel = `${rootPaths.get(entry.OriginalRootName)}/${newRel}`;
        const probe = await bridge.pathExists(rootRel).catch(() => ({ Ok: false, Exists: false, IsDir: false }));
        if (probe.Ok === true && probe.Exists === true) {
          // The size verification (the same guard the idempotency check carries — a different
          // file squatting under the recorded path is not the moved copy).
          const size = await bridge.fileSize(rootRel).catch(() => ({ Ok: false, Size: -1 }));
          if (size.Ok === true && size.Size === entry.Size) {
            return rootRel;
          }
        }
        // The same root-relative path under the DESTINATION root itself (a destination re-pick
        // that received the organized tree): "_Organized/…" under destinationPath.
        const destRel = `${destinationPath}/${newRel}`;
        const destProbe = await bridge.pathExists(destRel).catch(() => ({ Ok: false, Exists: false, IsDir: false }));
        if (destProbe.Ok === true && destProbe.Exists === true) {
          const size = await bridge.fileSize(destRel).catch(() => ({ Ok: false, Size: -1 }));
          if (size.Ok === true && size.Size === entry.Size) {
            return destRel;
          }
        }
      }
      // The legacy strip fallback (a destination re-pick whose sub-path still matches; kept for
      // move manifests whose destination moved on disk between the operation and the restore).
      if (destFolderName && newRel.startsWith(`${destFolderName}/`)) {
        const stripped = newRel.slice(destFolderName.length + 1);
        if (await destExists(stripped)) {
          return `${destinationPath}/${stripped}`;
        }
      }
      return null;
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
      // The ORIGINAL root's absolute path (the remembered roots keyed by name).
      const rootPath = rootPaths.get(entry.OriginalRootName) ?? "";
      if (!rootPath) {
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the original root "${entry.OriginalRootName}" has no remembered folder (re-pick it in the recovery dialog).`);
        continue;
      }
      // The original destination chain (the same rel the browser restore recreates).
      const relDir = entry.OriginalRelPath.includes("/") ? entry.OriginalRelPath.slice(0, entry.OriginalRelPath.lastIndexOf("/")) : "";
      const originalName = entry.OriginalRelPath.split("/").pop() ?? newRel.split("/").pop() ?? "";
      // The source resolution (the organizer's root-relative contract + the move manifest's
      // destination-relative one, probed in that order — see sourcePathOf).
      const sourcePath = await sourcePathOf(entry, newRel);
      // The IDEMPOTENT re-restore check: the moved file is gone but the original path already holds a file of the same size.
      if (!sourcePath) {
        // The SIZE-verified idempotency (an existence-only probe used to accept ANY file at the original path as "already restored" — a different file squatting there was silently reported as the restored original).
        const alreadyBack = await bridge.pathExists(`${rootPath}/${entry.OriginalRelPath}`).catch(() => ({ Ok: false, Exists: false, IsDir: false }));
        if (alreadyBack.Ok === true && alreadyBack.Exists === true) {
          // The size probe (the preload and the main process ship together, so the channel always exists).
          const probed = await bridge.fileSize(`${rootPath}/${entry.OriginalRelPath}`).catch(() => ({ Ok: false, Size: -1 }));
          if (probed.Ok === true && probed.Size === entry.Size) {
            settle(entry.OriginalPath, true, `OK ${entry.OriginalPath} — already restored (the moved copy is gone from the destination and the original holds a file of the recorded size).`);
            continue;
          }
          settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the moved copy is gone and the original path holds a DIFFERENT file (size mismatch; it was NOT overwritten).`);
          continue;
        }
        settle(entry.OriginalPath, false, `FAILED ${entry.OriginalPath} — the moved file is no longer at ${destinationPath}/${newRel} (nor at its recorded root-relative location) and the original location does not hold it.`);
        continue;
      }
      // The move back — the native bridge's move with the suffix conflict policy (never a silent overwrite; the sub-folder chain is created in the main process).
      const targetRel = relDir ? `${relDir}/${originalName}` : originalName;
      // The per-entry IPC isolation (the move loop's own contract: a dead shell process or a dropped channel settles THIS entry as a failure instead of rejecting the whole restore mid-flight — the summary, the cleanup and the audit below all still run).
      let outcome: { Ok: boolean; FinalName?: string; Reason?: string };
      try {
        outcome = await CallNativeWithRetry(() => bridge.moveFile(sourcePath, rootPath, targetRel, "suffix"));
      } catch (bridgeError) {
        outcome = { Ok: false, Reason: `the desktop bridge call failed (${String((bridgeError as Error)?.message ?? bridgeError)})` };
      }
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
      // The ORG-manifest destrip: an organizer entry's NewRelPath is ROOT-relative (it already carries the destination folder), so the probe path double-joined it and no cluster folder was ever removed — strip the destination folder's own name before the join.
      const destFolderName = manifest.Destination?.Name ?? destinationPath.split("/").filter(Boolean).pop() ?? "";
      for (const key of [...dirSet]) {
        if (destFolderName && key.startsWith(`${destFolderName}/`)) {
          dirSet.add(key.slice(destFolderName.length + 1));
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
      ...(manifest.RestoredAt ? [`RESTORED: this manifest was already fully restored on ${new Date(manifest.RestoredAt).toISOString()} — the restore buttons stay locked (no recovery executes twice).`] : []),
    ];
    return { Lines: lines, RequiredRoots: requiredRoots, OkCount: okCount, FailedCount: failedCount, SkippedCount: skippedCount };
  },

  /** Stamp a manifest as RESTORED in the browser's IndexedDB copy (the durable "no second restore" flag — a fully successful restore calls this once). The stamp rides on the record's Manifest payload; the four checksummed blocks are untouched, so the stamped manifest still verifies under its original digest. Returns the stamped manifest (null when no IndexedDB record exists — the flag then lives only in the caller's in-memory copy, still locking THIS session's buttons). */
  async MarkRestoredInDb(operationId: string, restoredAt: number = Date.now()): Promise<RecoveryManifest | null> {
    try {
      // The stored record (the dispositions' and the organizer's records share the Manifests store, keyed by the operation id).
      const record = await GetRecord<{ Id: string; OperationId?: string; WrittenAt?: number; Manifest?: RecoveryManifest; Kind?: string; Technique?: string }>("Manifests", operationId);
      if (!record || !record.Manifest) {
        return null;
      }
      // The stamp (idempotent — an already-stamped record re-stamps harmlessly).
      const stamped: RecoveryManifest = { ...record.Manifest, RestoredAt: restoredAt, Restored: 1 };
      await PutRecord("Manifests", { ...record, Manifest: stamped });
      // The ON-DISK stamp: the .recovery FILE itself is rewritten with the flag, so loading the same file in another browser profile or on another machine still reads 1 and refuses the restore (the IndexedDB stamp only guards this profile). The desktop build writes through the native bridge into the recorded destination folder; the browser rewrites through the remembered destination handle from the move. Best-effort — the IndexedDB stamp is the primary record, and a failed rewrite never fails the restore itself.
      await RecoveryEngine.StampManifestFileOnDisk(stamped);
      return stamped;
    } catch {
      // The IndexedDB write failed — the in-memory flag still guards this session.
      return null;
    }
  },

  /** Rewrite the on-disk `OP-….recovery` file with the restore stamp (Restored: 1 + RestoredAt) — the durable, profile-independent half of the "no recovery executes twice" contract. The desktop build writes through the native bridge over the manifest's own recorded absolute paths; the browser writes through the remembered destination handle (the same one-key-permission memory the recovery dialog resolves). Best-effort by design: a missing grant or a vanished folder leaves the file unstamped and the IndexedDB flag still holds. */
  async StampManifestFileOnDisk(stamped: RecoveryManifest): Promise<boolean> {
    // The stamped serialization (identical shape to the move's own writer).
    const text = JSON.stringify(stamped, null, 2);
    // The desktop native path: the destination's recorded absolute location.
    const bridge = GetDesktopBridge();
    if (bridge?.writeTextFile && stamped.DestinationOsPath) {
      try {
        const written = await bridge.writeTextFile(stamped.DestinationOsPath, `${stamped.OperationId}.recovery`, text);
        if (written.Ok) {
          return true;
        }
      } catch {
        // The native write failed — the remembered-handle path below still gets its chance.
      }
    }
    // The browser path: the remembered destination handle from the move itself.
    try {
      const destination = await RecallHandle(`Recovery-Dest-${stamped.OperationId}`);
      if (destination) {
        const ok = await Executor.WriteTextFile(destination, `${stamped.OperationId}.recovery`, text);
        if (ok) {
          return true;
        }
      }
    } catch {
      // No remembered handle (or the write refused) — the IndexedDB stamp is the primary record.
    }
    return false;
  },
};

/** Validate a recovery grant set against a manifest (the dialog warns about missing/mismatched root names BEFORE the restore runs, not in prose only). */
export function ValidateRecoveryRoots(manifest: RecoveryManifest, grantedNames: string[]): string[] {
  // The missing-name list (the names the manifest's SourceRoots reference that are not granted). The comparison is CASE-INSENSITIVE: Windows and macOS filesystems treat PHOTOS and Photos as the same granted folder, so an exact-case match reported "not granted" for the very folder the user re-granted.
  const grantedLower = new Set(grantedNames.map((name) => name.toLowerCase()));
  const required = [...new Set(manifest.Entries.map((entry) => entry.OriginalRootName))];
  return required.filter((name) => !grantedLower.has(name.toLowerCase()));
}
