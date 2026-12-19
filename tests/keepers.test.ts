import { describe, expect, it } from "vitest";
import { Selector, SelectionOps, STRATEGIES } from "@/lib/dupexam/selector";
import { Logger } from "@/lib/dupexam/logger";
import { BuildZip } from "@/lib/dupexam/zip";
import type { DuplicateGroup, FileRecord } from "@/lib/dupexam/types";

/** One synthetic record (the helper every case builds on). */
function Record(path: string, mtime: number, name?: string, rootIdx = 0, size = 10): FileRecord {
  return { Path: path, Name: name ?? path.split("/").pop() ?? path, Ext: ".txt", Size: size, Mtime: mtime, RootIdx: rootIdx, QuickHash: "", FastHash: null, FullHash: "h", GroupIdx: 0, Score: 100, Synthetic: false, Seed: 0, Phash: null };
}

describe("KeepersFor — the one keeper-set implementation every surface reads", () => {
  // The sample group: two folders across two roots.
  const files = [Record("Archive/a.txt", 100, undefined, 0), Record("Archive/b.txt", 50, undefined, 0), Record("Work/a.txt", 200, undefined, 1), Record("Work/c.txt", 300, undefined, 1)];
  const group: DuplicateGroup = { GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 10, Members: [0, 1, 2, 3], Score: 100, Wasted: 30 };

  it("KeepFirstInFolder keeps the alphabetically first copy inside EACH folder (the per-folder contract)", () => {
    const keepers = Selector.KeepersFor(group, files, "KeepFirstInFolder", "");
    // Archive → a.txt; Work → a.txt.
    expect([...keepers].sort()).toEqual([0, 2]);
  });

  it("KeepOnePerRoot keeps exactly one member per root the group spans", () => {
    const keepers = Selector.KeepersFor(group, files, "KeepOnePerRoot", "");
    expect(keepers.size).toBe(2);
    expect(keepers.has(0)).toBe(true);
    expect(keepers.has(2)).toBe(true);
  });

  it("ProtectFolder keeps EVERY copy inside the protected folder (the whole-folder shield)", () => {
    const keepers = Selector.KeepersFor(group, files, "ProtectFolder", "Archive");
    expect([...keepers].sort()).toEqual([0, 1]);
  });

  it("ProtectFolder matches whole path segments — protecting Archive never protects Archive2024/…", () => {
    const siblingFiles = [Record("Archive/a.txt", 100), Record("Archive2024/a.txt", 100)];
    const siblingGroup: DuplicateGroup = { GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 10, Members: [0, 1], Score: 100, Wasted: 10 };
    const keepers = Selector.KeepersFor(siblingGroup, siblingFiles, "ProtectFolder", "Archive");
    expect([...keepers]).toEqual([0]);
  });

  it("ProtectFolder with an empty root keeps nothing (everything is selected)", () => {
    const keepers = Selector.KeepersFor(group, files, "ProtectFolder", "");
    expect(keepers.size).toBe(0);
  });

  it("the composite ProtectFolder:: form carries a folder path that itself contains :: (the guarded split)", () => {
    // A real folder path can contain the composite separator (a drive-ish "Disk::Two" label); the old split("::") truncated the root to "Disk" and the strategy shielded NOTHING.
    const oddFiles = [Record("Disk::Two/Archive/a.txt", 100), Record("Disk::Two/Archive/b.txt", 100), Record("Work/a.txt", 100)];
    const oddGroup: DuplicateGroup = { GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 10, Members: [0, 1, 2], Score: 100, Wasted: 20 };
    const selected = SelectionOps.AllButKeepers(oddFiles, [oddGroup], "ProtectFolder::Disk::Two/Archive", new Set());
    // Both Archive copies stay shielded; only the Work copy is selected.
    expect([...selected]).toEqual([2]);
  });

  it("ApplyStrategy and AllButKeepers agree with KeepersFor for every strategy (the surfaces can never disagree)", () => {
    STRATEGIES.forEach((strategy) => {
      const applied = Selector.ApplyStrategy(strategy.Id, files, [group], "Archive");
      const allBut = SelectionOps.AllButKeepers(files, [group], strategy.Id === "ProtectFolder" ? "ProtectFolder::Archive" : strategy.Id, new Set());
      // The applied Selected set and AllButKeepers' set are identical for every strategy id.
      expect([...applied.Selected].sort(), `strategy ${strategy.Id}`).toEqual([...allBut].sort());
      // Every member is either kept or selected — nothing is lost.
      expect(applied.Kept.size + applied.Selected.size).toBe(4);
    });
  });

  it("ByPattern supports brace alternation through the shared glob translator", () => {
    const patternFiles = [Record("r/report.bak", 1), Record("r/report.old", 1), Record("r/report.txt", 1)];
    const patternGroup: DuplicateGroup = { GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 1, Members: [0, 1, 2], Score: 100, Wasted: 2 };
    const matched = SelectionOps.ByPattern(patternFiles, [patternGroup], "{*.bak,*.old}");
    expect([...matched].sort()).toEqual([0, 1]);
  });
});

describe("The logger ring — the monotonic sequence", () => {
  it("every entry carries a strictly increasing Seq (stable keys, same-millisecond disambiguation)", () => {
    Logger.Clear();
    Logger.Log("info", "same");
    Logger.Log("info", "same");
    Logger.Log("info", "same");
    const entries = Logger.Entries;
    expect(entries.length).toBeGreaterThanOrEqual(3);
    expect(entries[0].Seq).toBeLessThan(entries[1].Seq);
    expect(entries[1].Seq).toBeLessThan(entries[2].Seq);
  });

  it("a bogus level falls back to info (the prototype-chain keys never pass)", () => {
    Logger.Clear();
    Logger.Log("constructor", "boom");
    expect(Logger.Entries[0].Level).toBe("info");
  });

  it("a capacity GROW keeps the window chronological (the wrapped order is unwrapped before the rebuild)", () => {
    Logger.Clear();
    for (let i = 0; i < 520; i += 1) {
      Logger.Log("info", `entry-${i}`);
    }
    const before = Logger.Entries.length;
    Logger.SetMaxEntries(2000);
    const window = Logger.Entries;
    expect(window.length).toBe(before);
    // The chronological check: every adjacent pair's message index increases.
    const indexes = window.map((entry) => Number(entry.Message.replace("entry-", "")));
    for (let i = 1; i < indexes.length; i += 1) {
      expect(indexes[i]).toBeGreaterThan(indexes[i - 1]);
    }
    Logger.SetMaxEntries(5000);
  });
});

describe("The ZIP writer — the fixed valid timestamp", () => {
  it("the local header carries a valid MS-DOS date (1980-01-01, not the out-of-spec zero)", () => {
    const bytes = BuildZip([{ Path: "a.txt", Data: new TextEncoder().encode("hello") }]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // The local header date field sits at offset 12 (little-endian).
    expect(view.getUint16(12, true)).toBe(0x0021);
    // The central record's date field sits at offset 14 of the central block (after the 30-byte local header + the 5-byte name + the 5-byte payload).
    const centralAt = 30 + 5 + 5;
    const centralView = new DataView(bytes.buffer, bytes.byteOffset + centralAt, bytes.byteLength - centralAt);
    expect(centralView.getUint32(0, true)).toBe(0x02014b50);
    expect(centralView.getUint16(14, true)).toBe(0x0021);
  });
});
