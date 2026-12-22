/** The resume-time tree-drift probe — the pause/resume safety gate both long-running engines share. A run that parks (the scan's stages, the organizer's analysis) holds root handles and file lists captured BEFORE the pause; the user can delete folders on disk or remove roots from the Sources sidebar while the run sits parked. Resuming such a run used to continue as if nothing happened — the walk enumerated vanished trees and the fingerprints read dead handles — so the probe re-verifies the world BEFORE the resume pulse re-pumps anything: every captured root must still sit in the live sidebar list, every granted root must still be reachable, and a spread sample of the already-known file paths must still exist on disk. Any drift settles the run as stopped-with-reason instead of continuing on a stale world. The probe is deliberately CHEAP (one permission query per root plus at most MAX_DRIFT_SAMPLE_PROBES existence checks) — it is a gate, not a re-scan. */
import type { ScanRoot } from "./types";
import { GetDesktopBridge } from "./fs-compat";

/** The probe's file-sample ceiling (a spread sample over the known tree — enough to catch a real deletion, never a re-walk). */
const MAX_DRIFT_SAMPLE_PROBES = 24;

/** The probe's outcome. */
export interface TreeDriftOutcome {
  /** True when the world under the run changed while it was parked — the caller settles the run as stopped. */
  Drifted: boolean;
  /** The human reason (empty when nothing drifted). */
  Reason: string;
  /** True when at least one root carried a probeable provider (desktop paths or FS-API handles) — an input-mode root in a plain browser cannot probe disk state, and the outcome honestly says so instead of pretending the world was verified. */
  Probed: boolean;
}

/** One known file the caller wants verified (the root it lives under plus its relative path). */
export interface DriftSamplePath {
  /** The root's display name (the run's own captured root list supplies it). */
  RootName: string;
  /** The file's path relative to its root. */
  RelPath: string;
}

/** Spread-sample a path list down to the ceiling (an even stride over the tree — the head, the middle and the tail all get probed, never only the first N). */
export function BuildDriftSample(paths: DriftSamplePath[], max = MAX_DRIFT_SAMPLE_PROBES): DriftSamplePath[] {
  // The short list is its own sample.
  if (paths.length <= max) {
    return paths;
  }
  // The even stride (both endpoints land exactly — the head, the middle and the tail all probed).
  const stride = (paths.length - 1) / (max - 1);
  const sample: DriftSamplePath[] = [];
  for (let i = 0; i < max; i += 1) {
    sample.push(paths[Math.round(i * stride)]);
  }
  return sample;
}

/** Resolve one relative path through an FS-API root handle (the existence probe the organizer's own move loop carries — a missing link anywhere in the chain proves the file is gone). */
async function FsApiPathExists(handle: FileSystemDirectoryHandle, relPath: string): Promise<boolean> {
  // The guard (an empty relPath probes the root itself).
  const parts = relPath.split("/").filter((part) => part.length > 0);
  let dir = handle;
  for (let i = 0; i < parts.length - 1; i += 1) {
    dir = await dir.getDirectoryHandle(parts[i]);
  }
  if (parts.length > 0) {
    await dir.getFileHandle(parts[parts.length - 1]);
  }
  return true;
}

/** Probe the world under a parked run: the captured roots against the live sidebar list, the grants against the disk, and the sample paths against the filesystem. A drift names itself (which root left the sidebar, which path vanished) so the auto-stop toast tells the user exactly WHY the run refused to continue. */
export async function ProbeTreeDrift(capturedRoots: ScanRoot[], liveRootNames: string[], samplePaths: DriftSamplePath[]): Promise<TreeDriftOutcome> {
  // The sidebar-list gate FIRST (the cheapest and the most decisive: a root removed from the Sources sidebar while the run was parked can never be re-reached by the parked stages).
  const removedRoots = capturedRoots.filter((root) => !liveRootNames.some((name) => name.toLowerCase() === root.Name.toLowerCase()));
  if (removedRoots.length > 0) {
    const names = removedRoots.slice(0, 3).map((root) => `“${root.Name}”`).join(", ");
    return { Drifted: true, Reason: `the root${removedRoots.length === 1 ? ` ${names} was` : `s ${names} were`} removed from the Sources sidebar while the run was paused`, Probed: true };
  }
  // The per-root reachability + the file-sample probes (one provider pass over the captured roots).
  const bridge = GetDesktopBridge() as { pathExists?(path: string): Promise<{ Ok: boolean; Exists?: boolean }> } | null;
  const vanished: string[] = [];
  let probedAnything = false;
  for (const root of capturedRoots) {
    // The desktop path probe (the absolute disk path — one IPC call for the root itself; only a DEFINITIVE refusal drifts, a failed IPC probe defers to the file samples below).
    if (bridge?.pathExists && root.Granted?.OsPath) {
      probedAnything = true;
      try {
        const probe = await bridge.pathExists(root.Granted.OsPath);
        if (probe?.Ok === true && probe?.Exists === false) {
          return { Drifted: true, Reason: `the granted folder “${root.Name}” no longer exists on disk (${root.Granted.OsPath}) — it was deleted, renamed or moved while the run was paused`, Probed: true };
        }
      } catch {
        // A refused probe is not a verdict — the file samples below still carry the truth.
      }
    }
    // The FS-API permission probe (a revoked grant reads "denied"; queryPermission is a Chromium extension the TS DOM library does not carry, so the guarded cast reaches it).
    if (root.Handle) {
      probedAnything = true;
      try {
        const permission = await (root.Handle as FileSystemDirectoryHandle & { queryPermission?: (options: { mode: string }) => Promise<PermissionState> }).queryPermission?.({ mode: "read" });
        if (permission === "denied") {
          return { Drifted: true, Reason: `the browser permission for “${root.Name}” was revoked while the run was paused — re-grant the folder in the Sources sidebar`, Probed: true };
        }
      } catch {
        // An unsupported queryPermission is not a verdict.
      }
    }
  }
  // The file-sample probes (only paths whose root carries a probeable provider — input-mode roots in a plain browser hold in-memory snapshots whose disk state cannot be verified).
  for (const sample of samplePaths) {
    const root = capturedRoots.find((entry) => entry.Name.toLowerCase() === sample.RootName.toLowerCase());
    if (!root) {
      // The path's root is not among the captured roots (a stale sample) — the sidebar gate above already settled the naming cases.
      continue;
    }
    // The desktop absolute-path probe.
    if (bridge?.pathExists && root.Granted?.OsPath) {
      probedAnything = true;
      try {
        const probe = await bridge.pathExists(`${root.Granted.OsPath}/${sample.RelPath}`);
        if (probe?.Ok === true && probe?.Exists === false) {
          vanished.push(sample.RelPath);
        }
      } catch {
        // A refused probe defers to the next sample — never a false drift.
      }
      continue;
    }
    // The FS-API handle-chain probe.
    if (root.Handle) {
      probedAnything = true;
      try {
        const exists = await FsApiPathExists(root.Handle, sample.RelPath);
        if (!exists) {
          vanished.push(sample.RelPath);
        }
      } catch {
        // A broken chain IS the proof the file is gone (the resolution throws for a vanished segment).
        vanished.push(sample.RelPath);
      }
    }
  }
  // The verdict.
  if (vanished.length > 0) {
    const named = vanished.slice(0, 3).map((path) => `“${path}”`).join(", ");
    const more = vanished.length > 3 ? ` and ${vanished.length - 3} more` : "";
    return { Drifted: true, Reason: `${vanished.length.toLocaleString()} sampled file${vanished.length === 1 ? "" : "s"} vanished while the run was paused (${named}${more}) — the tree changed under the pause`, Probed: true };
  }
  return { Drifted: false, Reason: "", Probed: probedAnything };
}
