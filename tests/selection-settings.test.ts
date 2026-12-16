/** The selection and settings contracts: the strategy-aware Select-all contract, the
 * KeepPriorityFolder root priority, the ProtectFolder empty-root guard, the interface settings
 * schema and the toast-duration table. */
import { describe, expect, it } from "vitest";
import { Selector, SelectionOps } from "@/lib/dupexam/selector";
import { DefaultSettings, ImportSettingsChecked, ToastDurationMs } from "@/lib/dupexam/settings";
import { BuildZip, HasDeflate, type ZipEntry } from "@/lib/dupexam/zip";
import { Crc32 } from "@/lib/dupexam/crypto";
import type { DuplicateGroup, FileRecord } from "@/lib/dupexam/types";

/** The record fixture. */
function Record(path: string, size: number, mtime: number, rootIdx: number): FileRecord {
  const name = path.split("/").pop() ?? path;
  return { Path: path, Name: name, Ext: name.slice(name.lastIndexOf(".")), Size: size, Mtime: mtime, RootIdx: rootIdx, QuickHash: null, FastHash: null, Phash: null, FullHash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

describe("the strategy-aware Select all (Select all but the keepers)", () => {
  // Two groups over three roots; KeepNewest keeps the newest member per group.
  const files = [
    Record("r1/old-a.txt", 10, 1000, 0),
    Record("r2/new-a.txt", 10, 2000, 1),
    Record("r1/old-b.txt", 20, 3000, 0),
    Record("r2/new-b.txt", 20, 4000, 1),
    Record("r3/new-c.txt", 30, 5000, 2),
  ];
  const groups: DuplicateGroup[] = [
    { GroupIdx: 0, Kind: "Exact", Hash: "h1", Size: 10, Members: [0, 1], Score: 100, Wasted: 10 },
    { GroupIdx: 1, Kind: "Exact", Hash: "h2", Size: 20, Members: [2, 3], Score: 100, Wasted: 20 },
  ];

  it("selects every member EXCEPT the strategy keeper per group", () => {
    const selected = SelectionOps.AllButKeepers(files, groups, "KeepNewest", new Set<number>());
    expect([...selected].sort((a, b) => a - b)).toEqual([0, 2]);
  });

  it("never selects a hand-marked keeper, and a manual mark releases the strategy pick", () => {
    // The user hand-marked file 0 (the old one): the strategy keeper 1 rejoins the selection.
    const selected = SelectionOps.AllButKeepers(files, groups, "KeepNewest", new Set<number>([0]));
    expect([...selected].sort((a, b) => a - b)).toEqual([1, 2]);
  });

  it("ProtectFolder with no protected root selects every member (no silent first-member keeper)", () => {
    const selected = SelectionOps.AllButKeepers(files, groups, "ProtectFolder", new Set<number>());
    expect(selected.size).toBe(4);
  });
});

describe("KeepPriorityFolder (the root-priority contract)", () => {
  it("keeps the copy inside the highest-priority root (the lowest RootIdx), not the alphabetically-first path", () => {
    // The z-labeled copy sits in root 0; the a-labeled copy sits in root 1 — the OLD alphabetical pick kept the wrong one.
    const files = [Record("z-root/photo.jpg", 10, 0, 0), Record("a-root/photo.jpg", 10, 0, 1)];
    const groups: DuplicateGroup[] = [{ GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 10, Members: [0, 1], Score: 100, Wasted: 10 }];
    const keeper = Selector.PickKeeper(groups[0], files, "KeepPriorityFolder", "");
    expect(keeper).toBe(0);
  });

  it("ProtectFolder with an empty protectRoot returns -1 (the empty-string prefix matched EVERY path before)", () => {
    const files = [Record("r/a.txt", 10, 0, 0), Record("r/b.txt", 10, 0, 0)];
    const groups: DuplicateGroup[] = [{ GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 10, Members: [0, 1], Score: 100, Wasted: 10 }];
    expect(Selector.PickKeeper(groups[0], files, "ProtectFolder", "")).toBe(-1);
  });

  it("ProtectFolder keeps the first member inside the protected folder", () => {
    const files = [Record("r/keep/x.txt", 10, 0, 0), Record("r/other/y.txt", 10, 0, 0)];
    const groups: DuplicateGroup[] = [{ GroupIdx: 0, Kind: "Exact", Hash: "h", Size: 10, Members: [0, 1], Score: 100, Wasted: 10 }];
    expect(Selector.PickKeeper(groups[0], files, "ProtectFolder", "r/keep")).toBe(0);
  });
});

describe("the interface settings schema (v5)", () => {
  it("ships the ui section with every configurable chrome switch", () => {
    const defaults = DefaultSettings();
    expect(defaults.settingsSchemaVersion).toBe(5);
    expect(defaults.ui.menuTooltips).toBe(false);
    expect(defaults.ui.hintTooltips).toBe(true);
    expect(defaults.ui.toastDuration).toBe("normal");
    expect(defaults.ui.clipboardCapacity).toBe(10);
    expect(defaults.ui.confirmLogClear).toBe(true);
    expect(defaults.ui.jumpToResults).toBe(true);
  });

  it("imports an older schema document with the version warning (the missing ui section fills from defaults)", () => {
    const older = JSON.stringify({ ...DefaultSettings(), settingsSchemaVersion: 3, ui: undefined });
    const outcome = ImportSettingsChecked(older);
    expect(outcome.Settings).not.toBeNull();
    expect(outcome.Settings?.ui.menuTooltips).toBe(false);
    expect(outcome.Warning).toContain("v3");
  });

  it("maps the toast duration values to milliseconds", () => {
    expect(ToastDurationMs("short")).toBe(2600);
    expect(ToastDurationMs("normal")).toBe(5200);
    expect(ToastDurationMs("long")).toBe(9000);
  });
});

describe("the archive writer stays integral", () => {
  it("builds a store-only ZIP with a valid end-of-central-directory record", () => {
    const entries: ZipEntry[] = [
      { Path: "a.txt", Data: new TextEncoder().encode("hello") },
      { Path: "dir/b.txt", Data: new TextEncoder().encode("world") },
    ];
    const bytes = BuildZip(entries);
    // The EOCD signature appears exactly once, 22 bytes from the end.
    const tail = bytes.subarray(bytes.length - 22);
    expect(tail[0]).toBe(0x50);
    expect(tail[1]).toBe(0x4b);
    expect(tail[2]).toBe(0x05);
    expect(tail[3]).toBe(0x06);
    expect(new DataView(tail.buffer, tail.byteOffset, tail.byteLength).getUint16(8, true)).toBe(2);
    expect(typeof HasDeflate()).toBe("boolean");
    expect(Crc32(new TextEncoder().encode("hello")).length).toBe(8);
  });
});
