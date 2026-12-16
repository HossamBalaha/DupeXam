/** The results-filter, logger-ring, config-parity and pipeline-util tests — the engine surfaces this suite covers. */
import { describe, expect, it } from "vitest";
import { EmptyFilter, PassesFilter, type FilterState } from "@/lib/dupexam/results";
import type { FileRecord } from "@/lib/dupexam/types";
import { Logger } from "@/lib/dupexam/logger";
import { WORKER_CONSTANTS } from "@/lib/dupexam/hash-worker";
import { FULL_HASH_CHUNK, QUICK_HASH_WINDOW } from "@/lib/dupexam/config";
import { MakeOpId } from "@/lib/dupexam/utils";
import { WorkerCountFor } from "@/lib/dupexam/pipeline";

/** The record fixture. */
function Record(path: string, size: number, score = 0): FileRecord {
  const name = path.split("/").pop() ?? path;
  return { Path: path, Name: name, Ext: "", Size: size, Mtime: 0, RootIdx: 0, QuickHash: null, FastHash: null, Phash: null, FullHash: null, Score: score, GroupIdx: -1, Synthetic: false, Seed: 0 };
}

describe("PassesFilter — the regex query", () => {
  it("requires /pattern WITHOUT a trailing slash; a trailing slash falls back to substring", () => {
    const filter: FilterState = { ...EmptyFilter(), Query: "/report" };
    expect(PassesFilter(Record("Docs/report.pdf", 10), filter)).toBe(true);
    // The closing-slash form is treated as substring matching of the literal string.
    const closed: FilterState = { ...EmptyFilter(), Query: "/report/" };
    expect(PassesFilter(Record("Docs/report.pdf", 10), closed)).toBe(false);
  });
  it("substring matching is case-insensitive", () => {
    const filter: FilterState = { ...EmptyFilter(), Query: "PDF" };
    expect(PassesFilter(Record("Docs/report.pdf", 10), filter)).toBe(true);
  });
});

describe("Logger — the O(1) ring", () => {
  it("trims by shifting ONE entry, and Dropped() counts the tail", () => {
    const savedMax = Logger.MaxEntries;
    Logger.MaxEntries = 5;
    Logger.Clear();
    for (let i = 0; i < 12; i += 1) {
      Logger.Info(`entry-${i}`);
    }
    expect(Logger.Entries.length).toBe(5);
    expect(Logger.Entries[0].Message).toBe("entry-7");
    expect(Logger.Dropped()).toBe(7);
    Logger.MaxEntries = savedMax;
    Logger.Clear();
  });
});

describe("hash-worker constants parity", () => {
  it("the worker table matches config.ts", () => {
    const table = WORKER_CONSTANTS;
    expect(table.QuickWindow).toBe(QUICK_HASH_WINDOW);
    expect(table.FullChunk).toBe(FULL_HASH_CHUNK);
    expect(table.VerifyChunk).toBeGreaterThan(0);
  });
});

describe("MakeOpId — collision resistance", () => {
  it("produces unique ids across a tight loop", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      ids.add(MakeOpId());
    }
    expect(ids.size).toBe(200);
  });
});

describe("WorkerCountFor — the setting now drives the pools", () => {
  it("explicit values pass through (the 1-32 ladder, capped at 32) and auto sizes from cores inside the same band", () => {
    expect(WorkerCountFor("8")).toBe(8);
    expect(WorkerCountFor("1")).toBe(1);
    expect(WorkerCountFor("16")).toBe(16);
    expect(WorkerCountFor("32")).toBe(32);
    expect(WorkerCountFor("999")).toBe(32);
    const auto = WorkerCountFor("auto");
    expect(auto).toBeGreaterThanOrEqual(1);
    expect(auto).toBeLessThanOrEqual(32);
  });
});
