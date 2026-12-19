/** The 21 keeper-selection strategies and the selection set operations. */
import type { DuplicateGroup, FileRecord } from "./types";
import { GlobToRegex } from "./utils";

/** A strategy definition. */
export interface Strategy {
  /** The stable id. */
  Id: string;
  /** The display label. */
  Label: string;
  /** The description. */
  Desc: string;
  /** The category id (the submenu grouping key). */
  Category: StrategyCategory;
}

/** The strategy category ids (one category per submenu). */
export type StrategyCategory = "time" | "order" | "location" | "size" | "name" | "structure" | "folders";

/** The category metadata (label + blurb — one definition every surface reads). */
export const STRATEGY_CATEGORIES: { Id: StrategyCategory; Label: string; Blurb: string }[] = [
  { Id: "time", Label: "By time", Blurb: "Keep the copy with the earliest or latest modification time." },
  { Id: "order", Label: "By scan order", Blurb: "Keep the first or last copy the scan walked." },
  { Id: "location", Label: "By location", Blurb: "Keep by root priority, path length or alphabetical position." },
  { Id: "size", Label: "By size", Blurb: "Keep the smallest or largest copy of the group." },
  { Id: "name", Label: "By name", Blurb: "Keep the cleanest or shortest file name." },
  { Id: "structure", Label: "By nesting", Blurb: "Keep the copy closest to or deepest in its tree." },
  { Id: "folders", Label: "Folder-aware", Blurb: "Keep one per folder or root, or protect a chosen folder." },
];

/** The copy-ish pattern (backup/copy/version artifacts — word-boundaried so ordinary names never match: "innovator" has no copy/backup word, and "chevron2.png" is not a v-suffixed version). */
const COPYISH = /\b(?:copy|backup|old|bak|draft|tmp)\b|[（(]\d+[)）]|(?:^|[\s_\-.])v\d+(?:$|[\s_\-.])/i;

/** The strategy registry (21 strategies, one category each). */
export const STRATEGIES: Strategy[] = [
  { Id: "KeepOldest", Label: "Keep oldest", Desc: "Keep the file with the earliest modified time.", Category: "time" },
  { Id: "KeepNewest", Label: "Keep newest", Desc: "Keep the file with the latest modified time.", Category: "time" },
  { Id: "KeepNewestPerFolder", Label: "Keep newest per folder", Desc: "Keep one newest copy in every folder.", Category: "time" },
  { Id: "KeepOldestPerFolder", Label: "Keep oldest per folder", Desc: "Keep one oldest copy in every folder.", Category: "time" },
  { Id: "KeepFirstScanned", Label: "Keep first scanned", Desc: "Keep the first file encountered in the scan order.", Category: "order" },
  { Id: "KeepLastScanned", Label: "Keep last scanned", Desc: "Keep the last file encountered in the scan order.", Category: "order" },
  { Id: "KeepPriorityFolder", Label: "Keep priority folder", Desc: "Keep the copy inside the highest-priority root.", Category: "location" },
  { Id: "KeepShortestPath", Label: "Keep shortest path", Desc: "Keep the copy with the shortest full path.", Category: "location" },
  { Id: "KeepLongestPath", Label: "Keep longest path", Desc: "Keep the copy with the longest full path.", Category: "location" },
  { Id: "KeepAlphabeticalFirst", Label: "Keep alphabetical first", Desc: "Keep the alphabetically first path.", Category: "location" },
  { Id: "KeepDensestRoot", Label: "Keep densest root", Desc: "Keep the copy from the root holding the most duplicates.", Category: "location" },
  { Id: "KeepSmallest", Label: "Keep smallest", Desc: "Keep the smallest file of the group.", Category: "size" },
  { Id: "KeepLargest", Label: "Keep largest", Desc: "Keep the largest file of the group.", Category: "size" },
  { Id: "KeepCanonicalName", Label: "Keep canonical name", Desc: "Keep the cleanest name (avoid copy/backup suffixes).", Category: "name" },
  { Id: "KeepShortestName", Label: "Keep shortest name", Desc: "Keep the copy with the shortest file name.", Category: "name" },
  { Id: "KeepFirstInFolder", Label: "Keep first in folder", Desc: "Keep the alphabetically first copy inside each folder.", Category: "name" },
  { Id: "KeepLeastNested", Label: "Keep least nested", Desc: "Keep the copy closest to its root.", Category: "structure" },
  { Id: "KeepMostNested", Label: "Keep most nested", Desc: "Keep the copy deepest in its tree.", Category: "structure" },
  { Id: "KeepOnePerRoot", Label: "Keep one per root", Desc: "Keep exactly one copy per scan root.", Category: "folders" },
  { Id: "KeepOneInEach", Label: "Keep one in each folder", Desc: "Keep the first copy seen in every distinct folder.", Category: "folders" },
  { Id: "ProtectFolder", Label: "Protect a folder", Desc: "Protect every copy inside a chosen folder; select the rest.", Category: "folders" },
];

/** The selector module. */
export const Selector = {
  /** The FULL keeper set for one group (one index for the single-keeper strategies; one per folder/root for the folder-aware strategies — the preview, the apply and select-all all read this ONE function so the three surfaces can never disagree again). */
  KeepersFor(group: DuplicateGroup, files: FileRecord[], strategyId: string, protectRoot: string): Set<number> {
    // The keeper accumulator.
    const keepers = new Set<number>();
    // The folder-aware strategy dispatch (multi-keeper semantics live HERE, not behind a Members[0] fallback).
    switch (strategyId) {
      case "KeepNewestPerFolder":
      case "KeepOldestPerFolder": {
        // The per-folder newest/oldest keeper map.
        const keepPerFolder = new Map<string, number>();
        group.Members.forEach((idx) => {
          // The folder key (path minus file name).
          const folder = files[idx].Path.slice(0, files[idx].Path.lastIndexOf("/") + 1);
          const current = keepPerFolder.get(folder);
          const better = current === undefined || (strategyId === "KeepNewestPerFolder" ? files[idx].Mtime > files[current].Mtime : files[idx].Mtime < files[current].Mtime);
          if (better) {
            keepPerFolder.set(folder, idx);
          }
        });
        keepPerFolder.forEach((idx) => keepers.add(idx));
        return keepers;
      }
      case "KeepFirstInFolder": {
        // The per-folder alphabetically-first keeper map (the old whole-group alphabetical pick contradicted the strategy's own description).
        const firstInFolder = new Map<string, number>();
        group.Members.forEach((idx) => {
          const folder = files[idx].Path.slice(0, files[idx].Path.lastIndexOf("/") + 1);
          const current = firstInFolder.get(folder);
          if (current === undefined || files[idx].Name < files[current].Name) {
            firstInFolder.set(folder, idx);
          }
        });
        firstInFolder.forEach((idx) => keepers.add(idx));
        return keepers;
      }
      case "KeepOnePerRoot": {
        // The per-root keeper map (every root the group spans keeps exactly one copy).
        const keepPerRoot = new Map<number, number>();
        group.Members.forEach((idx) => {
          const root = files[idx].RootIdx;
          if (!keepPerRoot.has(root)) {
            keepPerRoot.set(root, idx);
          }
        });
        keepPerRoot.forEach((idx) => keepers.add(idx));
        return keepers;
      }
      case "KeepOneInEach": {
        // The first member seen in every distinct folder.
        const seenFolders = new Set<string>();
        group.Members.forEach((idx) => {
          const folder = files[idx].Path.slice(0, files[idx].Path.lastIndexOf("/") + 1);
          if (!seenFolders.has(folder)) {
            seenFolders.add(folder);
            keepers.add(idx);
          }
        });
        return keepers;
      }
      case "ProtectFolder": {
        // EVERY copy inside the protected folder stays (the description's contract — the old single-keeper pick selected the protected siblings away). An empty protectRoot protects NOTHING. The segment boundary keeps "Photo" from protecting "Photos2024/…" (the sibling-prefix leak the results Root filter already fixed for itself).
        if (!protectRoot) {
          return keepers;
        }
        const boundary = protectRoot.endsWith("/") ? protectRoot : `${protectRoot}/`;
        group.Members.forEach((idx) => {
          if (files[idx].Path === protectRoot || files[idx].Path.startsWith(boundary)) {
            keepers.add(idx);
          }
        });
        return keepers;
      }
      default: {
        // The single-keeper strategies (the classic dispatch — one index, or none when nothing qualifies).
        const keeper = Selector.PickKeeper(group, files, strategyId, protectRoot);
        if (keeper >= 0) {
          keepers.add(keeper);
        }
        return keepers;
      }
    }
  },

  /** Pick THE keeper member index for one group (single-keeper strategies; -1 when none qualifies). The folder-aware strategies use KeepersFor instead. */
  PickKeeper(group: DuplicateGroup, files: FileRecord[], strategyId: string, protectRoot: string): number {
    // The member records.
    const members = group.Members.map((idx) => files[idx]);
    // The strategy dispatch.
    switch (strategyId) {
      case "KeepOldest":
        return group.Members[members.reduce((best, cur, i) => (cur.Mtime < members[best].Mtime ? i : best), 0)];
      case "KeepNewest":
        return group.Members[members.reduce((best, cur, i) => (cur.Mtime > members[best].Mtime ? i : best), 0)];
      case "KeepFirstScanned":
        return group.Members[0];
      case "KeepLastScanned":
        return group.Members[group.Members.length - 1];
      case "KeepPriorityFolder":
        // The copy inside the highest-priority ROOT wins (root priority = the grant order; RootIdx 0 is first).
        return group.Members[members.reduce((best, cur, i) => (cur.RootIdx < members[best].RootIdx ? i : best), 0)];
      case "KeepShortestPath":
        return group.Members[members.reduce((best, cur, i) => (cur.Path.length < members[best].Path.length ? i : best), 0)];
      case "KeepLongestPath":
        return group.Members[members.reduce((best, cur, i) => (cur.Path.length > members[best].Path.length ? i : best), 0)];
      case "KeepSmallest":
        return group.Members[members.reduce((best, cur, i) => (cur.Size < members[best].Size ? i : best), 0)];
      case "KeepLargest":
        return group.Members[members.reduce((best, cur, i) => (cur.Size > members[best].Size ? i : best), 0)];
      case "KeepCanonicalName": {
        // The cleanest name (no copy-ish suffix).
        let best = 0;
        members.forEach((member, i) => {
          const bestScore = COPYISH.test(members[best].Name) ? 1 : 0;
          const thisScore = COPYISH.test(member.Name) ? 1 : 0;
          if (thisScore < bestScore) {
            best = i;
          }
        });
        return group.Members[best];
      }
      case "KeepLeastNested":
        return group.Members[members.reduce((best, cur, i) => (cur.Path.split("/").length < members[best].Path.split("/").length ? i : best), 0)];
      case "KeepMostNested":
        return group.Members[members.reduce((best, cur, i) => (cur.Path.split("/").length > members[best].Path.split("/").length ? i : best), 0)];
      case "KeepShortestName":
        return group.Members[members.reduce((best, cur, i) => (cur.Name.length < members[best].Name.length ? i : best), 0)];
      case "KeepAlphabeticalFirst":
        return group.Members[members.reduce((best, cur, i) => (cur.Path < members[best].Path ? i : best), 0)];
      case "ProtectFolder": {
        // The first keeper from the full protected set (the multi-keeper semantics live in KeepersFor — this keeps the single-index contract for the pin surfaces; -1 when nothing is protected).
        const keepers = Selector.KeepersFor(group, files, "ProtectFolder", protectRoot);
        if (keepers.size === 0) {
          return -1;
        }
        return group.Members.find((idx) => keepers.has(idx)) ?? -1;
      }
      case "KeepDensestRoot": {
        // The root holding the most of this group's members.
        const perRoot = new Map<number, number>();
        members.forEach((member) => {
          perRoot.set(member.RootIdx, (perRoot.get(member.RootIdx) ?? 0) + 1);
        });
        let bestRoot = -1;
        let bestCount = -1;
        perRoot.forEach((count, root) => {
          if (count > bestCount || (count === bestCount && root < bestRoot)) {
            bestRoot = root;
            bestCount = count;
          }
        });
        const found = members.findIndex((member) => member.RootIdx === bestRoot);
        return found >= 0 ? group.Members[found] : group.Members[0];
      }
      default:
        return group.Members[0];
    }
  },

  /** Apply a strategy across all groups: mark keepers, select the rest (every strategy — folder-aware included — flows through KeepersFor). */
  ApplyStrategy(strategyId: string, files: FileRecord[], groups: DuplicateGroup[], protectRoot = ""): { Kept: Set<number>; Selected: Set<number> } {
    // The result sets.
    const Kept = new Set<number>();
    const Selected = new Set<number>();
    // The one true loop (the strategy decides its OWN keeper set per group — multi-keeper folder-aware strategies and single-keeper strategies share the path).
    groups.forEach((group) => {
      const keepers = Selector.KeepersFor(group, files, strategyId, protectRoot);
      group.Members.forEach((idx) => {
        if (keepers.has(idx)) {
          Kept.add(idx);
        } else {
          Selected.add(idx);
        }
      });
    });
    return { Kept, Selected };
  },
};

/** The selection-set operations on plain index sets. */
export const SelectionOps = {
  /** Select every group member EXCEPT the strategy keepers per group and any manual keeper marks (the "select all but one" contract every Select-all surface uses). A manual mark OVERRIDES the strategy: when the user hand-marked a different file, the strategy's pick rejoins the selection. */
  AllButKeepers(files: FileRecord[], groups: DuplicateGroup[], strategyId: string, manualKeepers: Set<number>): Set<number> {
    // The protect-root split (the "ProtectFolder::folder" form carries its root inline — the old call dropped it, so the strategy kept NOTHING and Select-all selected every member INCLUDING the copies inside the protected folder).
    const strategyIdSepAt = strategyId.indexOf("::");
    const [plainId, protectRoot] = strategyIdSepAt >= 0 ? [strategyId.slice(0, strategyIdSepAt), strategyId.slice(strategyIdSepAt + 2)] : [strategyId, ""];
    // The selected set.
    const selected = new Set<number>();
    groups.forEach((group) => {
      // The strategy keepers for this group (the SAME KeepersFor the apply uses — the old PickKeeper fallback silently degraded the four folder-aware strategies to "keep Members[0]").
      const keepers = Selector.KeepersFor(group, files, plainId, protectRoot ?? "");
      // The manual marks inside THIS group (they always survive unselected).
      const manualInGroup = group.Members.filter((idx) => manualKeepers.has(idx));
      group.Members.forEach((idx) => {
        // A strategy keeper stays unselected only when no manual mark replaced it.
        if (keepers.has(idx) && manualInGroup.length === 0) {
          return;
        }
        // A hand-marked keeper is never selected.
        if (manualKeepers.has(idx)) {
          return;
        }
        selected.add(idx);
      });
    });
    return selected;
  },

  /** Select by a path/name pattern (glob or substring — the glob branch rides the ONE shared GlobToRegex translator, so {a,b} alternation works here exactly like the scanner's include/exclude fields). */
  ByPattern(files: FileRecord[], groups: DuplicateGroup[], pattern: string): Set<number> {
    // The match regex.
    const raw = pattern.trim();
    if (!raw) {
      return new Set();
    }
    const regex = raw.includes("*") || raw.includes("?") || raw.includes("{") ? new RegExp(GlobToRegex(raw), "i") : new RegExp(raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    // The matching members.
    const matched = new Set<number>();
    groups.forEach((group) => {
      group.Members.forEach((idx) => {
        if (regex.test(files[idx].Name) || regex.test(files[idx].Path)) {
          matched.add(idx);
        }
      });
    });
    return matched;
  },

  /** Select only copy-ish names (backup/copy/version artifacts). */
  Copyish(files: FileRecord[], groups: DuplicateGroup[]): Set<number> {
    // The copy-ish members.
    const matched = new Set<number>();
    groups.forEach((group) => {
      group.Members.forEach((idx) => {
        if (COPYISH.test(files[idx].Name)) {
          matched.add(idx);
        }
      });
    });
    return matched;
  },
};
