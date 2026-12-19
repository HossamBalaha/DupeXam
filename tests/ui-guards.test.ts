/** The workspace-guard suites: the Results tab stays LOCKED while a scan runs (every entry point routes through SetTab — a click, Ctrl+2, a menu pick all get the honest "wait for the settle" answer), and a disposition on a STALE board (the tree changed since the scan) refuses to open the wizard until the proceed-or-re-scan modal answers — with no modal host mounted, the Confirm stub resolves FALSE (the safe direction), so the wizard stays closed and the honest "re-scan first" toast lands. */
import { describe, expect, it } from "vitest";
import { CreateActions } from "@/components/dupexam/ide-actions";
import { DefaultSettings } from "@/lib/dupexam/settings";
import type { IdeState } from "@/components/dupexam/ide-types";

/** The minimal state fixture (the guards read scan/resultsVersion/treeVersion/groups/selected/tab/wizard/toasts — the toast helper reads settings.notifications; the rest is inert). */
function MakeState(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tab: "scan",
    wizard: null,
    toasts: [],
    groups: [],
    files: [],
    selected: new Set<number>(),
    expanded: new Set<number>(),
    pinned: new Set<number>(),
    clipboard: [],
    undoStack: [],
    settings: DefaultSettings(),
    scan: { Phase: "idle" },
    resultsVersion: null,
    treeVersion: 0,
    organizerTabOpen: false,
    organizerPreviewOpen: false,
    organizerSession: null,
    ...patch,
  };
}

/** The fake store + the actions factory (the same shape the live-scan suite uses). */
function MakeActions(patch: Record<string, unknown> = {}) {
  let state = MakeState(patch) as unknown as IdeState;
  const write = (updater: (prev: IdeState) => IdeState) => { state = updater(state); };
  const read = () => state;
  const actions = CreateActions({ ReadState: read, WriteState: write, ParkCriteria: () => undefined, ParkCheckpointFiles: () => undefined, ScanLifecycle: { RunScan: () => undefined, PauseScan: () => undefined, ResumeScan: () => undefined, CancelScan: () => undefined, RefreshOperations: () => Promise.resolve() } });
  return { actions, read };
}

describe("the in-flight scan lock on the Results tab", () => {
  it("refuses the switch on every in-flight phase and names the wait in a toast", () => {
    for (const phase of ["enumerate", "quick", "fast", "full", "verify", "paused"]) {
      const { actions, read } = MakeActions({ scan: { Phase: phase } });
      actions.SetTab("results");
      const after = read();
      expect(after.tab, `phase ${phase} keeps the workspace on Scan`).toBe("scan");
      expect(after.toasts.length, `phase ${phase} explains the lock`).toBe(1);
      expect(after.toasts[0].Message).toContain("stays locked while a scan runs");
    }
  });
  it("lets the switch through once the scan settles", () => {
    for (const phase of ["done", "cancelled", "error", "idle"]) {
      const { actions, read } = MakeActions({ scan: { Phase: phase } });
      actions.SetTab("results");
      expect(read().tab, `phase ${phase} opens the Results tab`).toBe("results");
      expect(read().toasts.length).toBe(0);
    }
  });
  it("never touches the Scan tab or the organizer surfaces", () => {
    const { actions, read } = MakeActions({ scan: { Phase: "quick" } });
    actions.SetTab("scan");
    expect(read().tab).toBe("scan");
    expect(read().toasts.length).toBe(0);
    actions.OpenOrganizer();
    expect(read().organizerTabOpen).toBe(true);
    expect(read().toasts.length).toBe(0);
  });
});

describe("the stale-tree gate on the dispositions", () => {
  // The stale board: the scan settled, the results carry their tree epoch, the tree moved on, and a selection exists.
  const staleBoard = { scan: { Phase: "done" }, resultsVersion: 3, treeVersion: 4, groups: [{ GroupIdx: 0 }], selected: new Set([1]) };

  it("does not open the wizard while the board is stale (no modal host → the safe refusal)", async () => {
    const { actions, read } = MakeActions(staleBoard);
    actions.OpenWizard("move");
    // The gate's confirm is async (the dynamic modal import + its promise) — poll until the refusal lands, bounded.
    for (let tick = 0; tick < 40 && read().toasts.length === 0; tick += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
    }
    const after = read();
    expect(after.wizard, "the wizard never opens before the modal answers").toBe(null);
    expect(after.tab, "the safe refusal points back at the scan surface").toBe("scan");
    expect(after.toasts.some((toast) => toast.Message.includes("Re-scan the roots first"))).toBe(true);
  });
  it("opens the wizard directly on a fresh board", () => {
    const { actions, read } = MakeActions({ scan: { Phase: "done" }, resultsVersion: 3, treeVersion: 3, groups: [{ GroupIdx: 0 }], selected: new Set([1]) });
    actions.OpenWizard("trash");
    expect(read().wizard).toBe("trash");
    expect(read().toasts.length).toBe(0);
  });
  it("opens the wizard directly with no selection (nothing to warn about — the wizard carries its own empty guard)", () => {
    const { actions, read } = MakeActions({ ...staleBoard, selected: new Set<number>() });
    actions.OpenWizard("move");
    expect(read().wizard).toBe("move");
  });
});
