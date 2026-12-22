/** The resume-time tree-drift gate's regression suite: the pause may last minutes, and the world under the grants can change while a run sits parked — roots leave the Sources sidebar, folders get deleted on disk, the browser grant gets revoked. The probe (the shared gate BOTH engines resume through) must name every drift class, never false-drift on a refused probe, and honestly report an unverifiable provider. The source-contract half pins the wiring: the organizer's Resume button and the scan's Resume action must both route through the gate, and the organizer's enumeration walk must honor the Cancel and Pause buttons (the walk is the one phase that used to outlive both clicks). */

import { describe, expect, it, afterEach } from "vitest";
import { ProbeTreeDrift, BuildDriftSample } from "@/lib/dupexam/tree-drift";
import { GetDesktopBridge } from "@/lib/dupexam/fs-compat";
import type { ScanRoot } from "@/lib/dupexam/types";
import { readFileSync } from "node:fs";

/** One minimal ScanRoot fixture (the probe reads Name, Handle and Granted.OsPath only). */
function RootFixture(name: string, handle: FileSystemDirectoryHandle | null, osPath: string | null): ScanRoot {
  return { Name: name, Handle: handle, Mode: handle ? "fsapi" : "input", Granted: { Name: name, Mode: handle ? "fsapi" : "input", Handle: handle, OsPath: osPath } as unknown as ScanRoot["Granted"], FileCount: -1, Synthetic: false, Seed: 0 };
}

/** Install the minimal desktop bridge (the pathExists member is the probe's only IPC surface). */
function InstallBridge(pathExists: (path: string) => { Ok: boolean; Exists?: boolean }): void {
  (globalThis as unknown as { dupexamDesktop?: unknown }).dupexamDesktop = { isDesktop: true, pathExists };
}

/** Uninstall the desktop bridge. */
function UninstallBridge(): void {
  delete (globalThis as unknown as { dupexamDesktop?: unknown }).dupexamDesktop;
}

/** One fake FS-API directory tree (the chain probe walks getDirectoryHandle/getFileHandle; a vanished segment rejects). */
function FsApiTreeFixture(existing: Set<string>): FileSystemDirectoryHandle {
  const resolve = (rel: string): unknown => {
    if (existing.has(rel)) {
      return { kind: rel.endsWith("/") ? "directory" : "file" };
    }
    throw new Error("NotFoundError");
  };
  return { queryPermission: async () => "granted" as PermissionState, getDirectoryHandle: async (part: string) => resolve(part), getFileHandle: async (name: string) => resolve(name) } as unknown as FileSystemDirectoryHandle;
}

describe("The resume-time tree-drift probe", () => {
  afterEach(() => {
    UninstallBridge();
  });

  it("spreads the sample over the whole tree (the head, the middle and the tail all probed — never only the first N)", () => {
    const paths = Array.from({ length: 1000 }, (_, i) => ({ RootName: "Photos", RelPath: `file-${i}.jpg` }));
    const sample = BuildDriftSample(paths);
    expect(sample.length).toBe(24);
    expect(sample[0].RelPath).toBe("file-0.jpg");
    expect(sample[sample.length - 1].RelPath).toBe("file-999.jpg");
    expect(sample.some((entry) => entry.RelPath.startsWith("file-") && Number(entry.RelPath.slice(5, -4)) >= 400 && Number(entry.RelPath.slice(5, -4)) <= 600)).toBe(true);
  });

  it("keeps a short list whole (a tree smaller than the ceiling probes every path)", () => {
    const paths = [{ RootName: "Photos", RelPath: "a.jpg" }, { RootName: "Photos", RelPath: "b.jpg" }];
    expect(BuildDriftSample(paths)).toEqual(paths);
  });

  it("drifts when a captured root left the Sources sidebar while the run was paused (the reason names the root)", async () => {
    const root = RootFixture("Photos", null, null);
    const outcome = await ProbeTreeDrift([root], ["Documents"], [{ RootName: "Photos", RelPath: "a.jpg" }]);
    expect(outcome.Drifted).toBe(true);
    expect(outcome.Reason).toContain("Photos");
    expect(outcome.Reason).toContain("Sources sidebar");
  });

  it("drifts when the granted folder itself vanished on disk (the desktop bridge names the OS path)", async () => {
    InstallBridge(() => ({ Ok: true, Exists: false }));
    const root = RootFixture("Photos", null, "D:/Photos");
    const outcome = await ProbeTreeDrift([root], ["Photos"], [{ RootName: "Photos", RelPath: "a.jpg" }]);
    expect(outcome.Drifted).toBe(true);
    expect(outcome.Reason).toContain("D:/Photos");
    expect(outcome.Reason).toContain("no longer exists");
  });

  it("drifts when sampled files vanished under a live root (the reason names the vanished paths)", async () => {
    const disk = new Set(["D:/Photos", "D:/Photos/a.jpg", "D:/Photos/b.jpg", "D:/Photos/z.jpg"]);
    InstallBridge((path) => ({ Ok: true, Exists: disk.has(path) }));
    const root = RootFixture("Photos", null, "D:/Photos");
    const outcome = await ProbeTreeDrift([root], ["Photos"], [{ RootName: "Photos", RelPath: "a.jpg" }, { RootName: "Photos", RelPath: "missing.jpg" }]);
    expect(outcome.Drifted).toBe(true);
    expect(outcome.Reason).toContain("missing.jpg");
    expect(outcome.Reason).toContain("vanished");
  });

  it("never false-drifts on a refused IPC probe (the refused probe defers, not a verdict)", async () => {
    InstallBridge(() => ({ Ok: false }));
    const root = RootFixture("Photos", null, "D:/Photos");
    const outcome = await ProbeTreeDrift([root], ["Photos"], [{ RootName: "Photos", RelPath: "a.jpg" }]);
    expect(outcome.Drifted).toBe(false);
  });

  it("drifts when the FS-API handle chain breaks on a vanished file (the resolution rejects for a gone segment)", async () => {
    const tree = FsApiTreeFixture(new Set(["a.jpg"]));
    const root = RootFixture("Photos", tree, null);
    const outcome = await ProbeTreeDrift([root], ["Photos"], [{ RootName: "Photos", RelPath: "gone.jpg" }]);
    expect(outcome.Drifted).toBe(true);
    expect(outcome.Reason).toContain("gone.jpg");
  });

  it("drifts when the FS-API permission was revoked (the denied state)", async () => {
    const handle = { queryPermission: async () => "denied" as PermissionState } as unknown as FileSystemDirectoryHandle;
    const root = RootFixture("Photos", handle, null);
    const outcome = await ProbeTreeDrift([root], ["Photos"], []);
    expect(outcome.Drifted).toBe(true);
    expect(outcome.Reason).toContain("revoked");
  });

  it("honestly reports an unverifiable provider (an input-mode root in a plain browser probes nothing)", async () => {
    const root = RootFixture("Photos", null, null);
    const outcome = await ProbeTreeDrift([root], ["Photos"], [{ RootName: "Photos", RelPath: "a.jpg" }]);
    expect(outcome.Drifted).toBe(false);
    expect(outcome.Probed).toBe(false);
  });

  it("the desktop bridge stays the probe's IPC surface (the fixture installs the same global the production bridge reads)", () => {
    InstallBridge(() => ({ Ok: true, Exists: true }));
    expect(GetDesktopBridge()).not.toBeNull();
  });
});

describe("The pause/resume wiring source contracts", () => {
  it("the organizer's enumeration walk honors the Cancel button (a partial list settles as cancelled, never a plan over half a folder)", () => {
    const source = readFileSync("src/components/dupexam/organizer-dialog.tsx", "utf8");
    const walkStart = source.indexOf("async (): Promise<OrganizeFile[]>");
    const walkEnd = source.indexOf("return enumerated;", walkStart);
    const walk = source.slice(walkStart, walkEnd);
    expect(walk).toContain("cancelAnalyzeRef.current");
    expect(walk).toContain("WaitForOrganizerResume");
    // The post-walk gate (the cancelled enumeration settles the analysis instead of planning over the partial list).
    expect(source).toContain("The cancelled-enumeration gate");
  });

  it("the organizer's Resume button routes through the drift gate (never a bare unpause)", () => {
    const source = readFileSync("src/components/dupexam/organizer-dialog.tsx", "utf8");
    expect(source).toContain("resumeAnalysis");
    expect(source).toContain("ProbeTreeDrift");
  });

  it("the scan's Resume action routes through the drift gate (the auto-stop writes the cancelled state and names the reason)", () => {
    const source = readFileSync("src/components/dupexam/ide-state.tsx", "utf8");
    expect(source).toContain("ProbeTreeDrift");
    expect(source).toContain("The scan stopped itself");
    expect(source).toContain("Scan auto-stopped");
  });

  it("the scan runner publishes its captured roots for the gate (the registry fills at start and clears in the finally)", () => {
    const source = readFileSync("src/components/dupexam/ide-scan.ts", "utf8");
    expect(source).toContain("liveScanRoots = roots");
    expect(source).toContain("GetLiveScanRoots");
  });
});
