/** The state-mutation slice: pure transforms over the IdeState — the post-disposition prune (moved/trashed/deleted files leave the table with the groups re-spliced) and the filter-only re-run (the diff-criteria regroup without re-hashing). */
import type { DuplicateGroup, FileRecord, ScanCriteria } from "@/lib/dupexam/types";
import { HashPipeline, SimilarAnalyzer } from "@/lib/dupexam/pipeline";
import { Scanner } from "@/lib/dupexam/scanner";
import type { IdeState } from "./ide-types";

/** The post-disposition results refresh: the gone files leave the table (their groups re-splice and the wasted totals recompute), the selection/keeper/pin marks on the gone records clear, and the footer counts stay true without a rescan. */
export function PruneDisposedRecords(prev: IdeState, gonePaths: Set<string>): Partial<IdeState> | null {
  // Nothing to prune.
  if (!gonePaths.size) {
    return null;
  }
  // The surviving records keep their ORIGINAL indices when their group membership is gone —
  // the arrays are rebuilt through the compact pass below.
  const keepIdx = new Set<number>();
  prev.files.forEach((file, idx) => {
    if (!gonePaths.has(file.Path)) {
      keepIdx.add(idx);
    }
  });
  // The groups re-splice: members that left the results drop out; a group under two members
  // dissolves (its hash no longer has a duplicate pair in the tree).
  const groups = prev.groups
 .map((group) => ({ ...group, Members: group.Members.filter((idx) => keepIdx.has(idx)) }))
 .map((group) => ({ ...group, Wasted: (group.Members.length - 1) * group.Size }))
 .filter((group) => group.Members.length >= 2);
  // The compacted files array (the members' group indices re-map through the surviving groups). The survivors are CLONES — the previous state's records stay untouched (mutating shared objects rewrote history under React's feet; the sibling RerunWithCriteria already documented this hazard).
  const survivors = prev.files.filter((_, idx) => keepIdx.has(idx)).map((file) => ({ ...file }));
  // The old-index → new-index translation for every surviving record.
  const remap = new Map<number, number>();
  keepIdx.forEach((oldIdx) => {
    remap.set(oldIdx, remap.size);
  });
  // The groups' member arrays + the records' GroupIdx ride the remap.
  const remappedGroups = groups.map((group) => ({ ...group, Members: group.Members.map((idx) => remap.get(idx) ?? -1).filter((idx) => idx >= 0) })).filter((group) => group.Members.length >= 2);
  remappedGroups.forEach((group, groupIdx) => {
    group.GroupIdx = groupIdx;
    group.Members.forEach((idx) => {
      survivors[idx].GroupIdx = groupIdx;
    });
  });
  // The selection/keepers/pins/expanded keep only surviving indices (translated).
  const translate = (set: Set<number>) => new Set([...set].map((idx) => remap.get(idx)).filter((idx): idx is number => idx !== undefined && idx >= 0));
  const selected = translate(prev.selected);
  const keepers = translate(prev.keepers);
  const pinned = translate(prev.pinned);
  const expanded = new Set<number>();
  const groupOfOld = new Map<number, number>();
  prev.groups.forEach((group) => group.Members.forEach((idx) => groupOfOld.set(idx, group.GroupIdx)));
  remap.forEach((newIdx, oldIdx) => {
    const oldGroup = groupOfOld.get(oldIdx);
    if (oldGroup !== undefined && prev.expanded.has(oldGroup)) {
      // The old group index → the new one through any surviving member.
      const target = remappedGroups.find((g) => g.Members.includes(newIdx));
      if (target) {
        expanded.add(target.GroupIdx);
      }
    }
  });
  // The detail card's target group rides the SAME old-member translation the expanded set uses (a numeric index that survives compaction can point at a DIFFERENT group after a splice — the card used to silently retarget).
  let groupDetail: number | null = null;
  if (prev.groupDetail !== null) {
    // groupDetail stores a GROUPIDX, not an array position (similar groups carry GroupIdx >= 1,000,000 — the array probe read a DIFFERENT group's record, or none, so the detail card silently retargeted after a disposition pruned a similar group).
    const oldTarget = prev.groups.find((group) => group.GroupIdx === prev.groupDetail) ?? null;
    if (oldTarget) {
      const survivingMember = oldTarget.Members.find((idx) => remap.has(idx));
      if (survivingMember !== undefined) {
        const target = remappedGroups.find((g) => g.Members.includes(remap.get(survivingMember) as number));
        if (target) {
          groupDetail = target.GroupIdx;
        }
      }
    }
  }
  return { files: survivors, groups: remappedGroups, selected, keepers, pinned, expanded, groupDetail, undoStack: [] };
}

/** The filter-only re-run: re-apply the criteria's filter fields over the ALREADY-HASHED tree and regroup — no byte is re-read (the digest set carries over). The matching stage re-runs over the filtered records too. */
export function RerunWithCriteria(prev: IdeState, criteria: ScanCriteria): { Files: FileRecord[]; Groups: DuplicateGroup[] } {
  // The filter re-application: the REAL scanner filters — the hand-rolled copy diverged (a brace-alternation exclude matched nothing, root:pattern tokens were tested literally, and multi-dot extensions broke), so a "Re-run changed filters" silently re-included the excluded trees.
  const filters = Scanner.BuildFilters(criteria);
  const rootNameOf = (path: string): string => path.split("/")[0] ?? "";
  // The hidden-DIRECTORY guard the walk-time dirFilter owns (a re-run after toggling SkipHidden ON over an already-enumerated tree still prunes .git/.cache subtrees). The ROOT NAME segment is EXCLUDED — the walk-time filter tests only the path BELOW the granted root, so a granted folder literally named ".staging" or ".backup" must survive the re-run exactly as it survived the scan (the old check once dissolved an entire dot-named root on a filter-only re-run).
  const files = prev.files.filter((file) => filters.Accepts(file.Path, file.Path.slice(rootNameOf(file.Path).length + 1), file.Name, file.Size, rootNameOf(file.Path)) && (!criteria.SkipHidden || !file.Path.split("/").slice(1).some((segment) => segment.startsWith("."))));
  // The record reset over CLONES (the previous state's records are shared objects — mutating them mid-flight rewrote history under React's feet).
  const cloned = files.map((file) => ({ ...file, GroupIdx: -1, Score: 0 }));
  // The exact regroup over the carried digests (null digests never group — the vanished files).
  const hashBuckets = new Map<string, number[]>();
  cloned.forEach((_, idx) => {
    const hash = cloned[idx].FullHash;
    if (!hash) {
      return;
    }
    const list = hashBuckets.get(hash);
    if (list) {
      list.push(idx);
    } else {
      hashBuckets.set(hash, [idx]);
    }
  });
  const groups = HashPipeline.StageGroup(cloned, hashBuckets);
  // The optional similar pass over the regrouped tree (the perceptual-bias blend from the CURRENT settings — the re-run honors the slider exactly like a fresh scan).
  if (criteria.Similar) {
    const similar = SimilarAnalyzer.Run(cloned, Number.isFinite(criteria.ScoreMin) ? criteria.ScoreMin : 70, Number.isFinite(criteria.TimeHorizon) ? criteria.TimeHorizon : 180, SimilarAnalyzer.PerceptualBiasFromSlider(prev.settings.scan.perceptualBias));
    return { Files: cloned, Groups: [...groups, ...similar] };
  }
  return { Files: cloned, Groups: groups };
}

