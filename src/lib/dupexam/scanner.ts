/** The scanner: real directory enumeration over the unified root abstraction — FS-API handles on Chromium, directory-input grants on Firefox/Safari. */
import type { FileRecord, ScanCriteria, ScanRoot } from "./types";
import { Logger } from "./logger";
import { ExtensionOf, GlobToRegex, NextFrame, ParseSize } from "./utils";

/** The compiled size bounds returned alongside the filters. */
export interface CompiledFilters {
  /** The lower size bound in bytes (0 when unset/invalid). */
  MinSize: number;
  /** The upper size bound in bytes (Infinity when unset). */
  MaxSize: number;
  /** The normalized extension allow-list (empty = all). */
  Exts: string[];
  /** The compiled exclude pattern (null when unset). */
  Exclude: RegExp | null;
  /** The compiled include patterns: global plus per-root (empty = everything passes — includes complete the exclude feature). */
  Includes: { Global: RegExp | null; Root: { Root: string; Pattern: RegExp }[] };
  /** The size-parse diagnostics for the scan view (invalid input surfaces instead of silently becoming 1024). */
  SizeDiagnostics: { Min: string; Max: string };
  /** True when the extension allow-list dropped every token as invalid. */
  ExtsDropped: boolean;
  /** The per-root exclusion patterns (`root:pattern` targets one root). */
  RootExcludes: { Root: string; Pattern: RegExp }[];
  /** Directory-level tests. */
  ExcludeDir(path: string, rootName: string): boolean;
  /** File-level tests. */
  Accepts(path: string, rel: string, name: string, size: number, rootName: string): boolean;
}

/** The scanner module — a stateless service over the caller-owned arrays. */
export const Scanner = {
  /** Enumerate every root's files into the target array (depth-first, batched, provider-agnostic; the root index is computed ONCE per root — no per-file indexOf O(n²) walk). The optional onWait hook receives the pause-park promise — the caller resolves it early on resume/cancel so a paused scan wakes immediately, not on the next 66ms tick). The optional onBatch hook fires at every batch yield with the batch's index range (start, count) — the enumeration-overlap quick scheduler feeds on it, so quick hashing runs WHILE the walk still enumerates. */
  async Run(roots: ScanRoot[], files: FileRecord[], criteria: ScanCriteria, onProgress: (seen: number, bytes: number, filtered: number) => void, shouldAbort: () => boolean, isPaused: () => boolean, batchSize = 2000, onWait?: () => Promise<void>, onBatch?: (start: number, count: number) => void): Promise<boolean> {
    // The compiled filters.
    const filters = Scanner.BuildFilters(criteria);
    // The running byte total (recomputing per file is O(n^2) on large trees).
    let bytesSeen = 0;
    // The FILTERED-OUT counter — every entry the walk SAW but the criteria rejected (hidden, zero-byte, size, extension, include/exclude patterns). The scan's "Files seen" line reports the KEPT files, so a tree that stages 69,828 files and keeps 69,500 after the default hidden/.git/node_modules skips needs the 328 named, not silent — the count difference otherwise reads as lost files.
    let filteredOut = 0;
    // The per-root enumeration (the unified generator: FS-API walk or the input-root staged map).
    for (let rootIdx = 0; rootIdx < roots.length; rootIdx += 1) {
      const root = roots[rootIdx];
      // The grant guard (no provider, no files).
      const grant = root.Granted;
      if (!grant) {
        continue;
      }
      // The root-level exclusion gate (an exclude token naming the granted folder skips the WHOLE
      // root — "Exclude this root next scan" now excludes the root itself, not only same-named
      // subfolders under other roots; the root's own name is tested against the same compiled set
      // the directory filter reads).
      if (filters.ExcludeDir(root.Name, root.Name)) {
        continue;
      }
      // The directory filter (the compiled ExcludeDir reaches the FS-API walk — excluded DIRECTORIES are pruned before enumeration; hidden dirs prune whole under SkipHidden).
      const dirFilter = (rel: string) => {
        // The hidden-directory pruning (dot-prefixed segments).
        if (criteria.SkipHidden && rel.split("/").some((part) => part.startsWith("."))) {
          return false;
        }
        // The exclude-pattern pruning.
        return !filters.ExcludeDir(`${root.Name}/${rel}`, root.Name);
      };
      // The enumeration stream (the fs-compat generator pauses at the caller's checkpoints; input roots prune hidden paths per entry below). The onDirError callback names every directory the walk SKIPPED — a folder deleted, renamed or locked mid-scan used to reject the iterator and abort the WHOLE scan with a raw "A requested file or directory could not be found…"; the subtree is skipped with the reason logged and recorded as a ScanIssue operation instead, and the scan keeps the rest of the tree.
      const skippedDirs: { rel: string; reason: string }[] = [];
      const onDirError = (rel: string, reason: string) => {
        const display = rel ? `${root.Name}/${rel}` : root.Name;
        skippedDirs.push({ rel: display, reason });
      };
      for await (const entry of grant.Enumerate((criteria.SkipHidden || filters.Exclude || filters.RootExcludes.length > 0) ? dirFilter : undefined, onDirError)) {
        // Abort checkpoint.
        if (shouldAbort()) {
          return false;
        }
        // Pause checkpoint (throttle to ~15fps instead of a busy frame loop; the onWait hook resolves early on resume — ).
        let pausedSpin = 0;
        while (isPaused()) {
          if (shouldAbort()) {
            return false;
          }
          pausedSpin += 1;
          // The early wake hook (resolves instantly on resume/cancel) or the 66ms tick fallback.
          if (onWait) {
            await onWait();
          } else {
            await new Promise((resolve) => setTimeout(resolve, pausedSpin < 3 ? 0 : 66));
          }
        }
        // The hidden-path pruning for input roots (FS-API roots prune at the dir filter; input roots stage every file up front — one check guarded by the flag itself, never run when SkipHidden is off).
        if (criteria.SkipHidden && grant.Mode === "input" && entry.RelPath.split("/").some((part) => part.startsWith("."))) {
          filteredOut += 1;
          continue;
        }
        // The file-level filter (size/exts/exclude — the unified Accepts contract).
        if (!filters.Accepts(`${root.Name}/${entry.RelPath}`, entry.RelPath, entry.File.name, entry.File.size, root.Name)) {
          filteredOut += 1;
          continue;
        }
        // The record push.
        files.push({ Path: `${root.Name}/${entry.RelPath}`, Name: entry.File.name, Ext: ExtensionOf(entry.File.name), Size: entry.File.size, Mtime: entry.File.lastModified, RootIdx: rootIdx, QuickHash: null, FastHash: null, FullHash: null, Phash: null, Score: 0, GroupIdx: -1, Synthetic: false, Seed: 0 });
        // The running byte total.
        bytesSeen += entry.File.size;
        // The progress tick (batched per yield, not per file).
        if (files.length % 500 === 0) {
          onProgress(files.length, bytesSeen, filteredOut);
        }
        // The batch yield (the onBatch hook rides the same checkpoint — the streaming scheduler receives the batch's index range BEFORE the frame yields, so the overlap hashes while the walk breathes).
        if (files.length % batchSize === 0) {
          onProgress(files.length, bytesSeen, filteredOut);
          if (onBatch) {
            onBatch(files.length - batchSize, batchSize);
          }
          await NextFrame();
        }
      }
      // The skipped-directory report (the same audit contract the hash stages carry): every subtree the walk could not read logs and records as a ScanIssue operation — named paths and reasons, never a silent hole in the tree and never a whole-scan abort.
      if (skippedDirs.length > 0) {
        Logger.Warn(`The enumeration skipped ${skippedDirs.length} folder${skippedDirs.length === 1 ? "" : "s"} on ${root.Name}`, `${skippedDirs.slice(0, 5).map((dir) => `${dir.rel} — ${dir.reason}`).join(" | ")}${skippedDirs.length > 5 ? " …" : ""}`);
        // The import + the record write are BOTH inside the catch's reach (the old `void` inside the callback let a failed IndexedDB write escape as an unhandled rejection).
        import("./storage").then(({ RecordOperation }) => RecordOperation({ OpId: `SCAN-ENUM-${rootIdx}-${Date.now()}`, Kind: "ScanIssue", CreatedAt: Date.now(), TotalFiles: skippedDirs.length, TotalBytes: 0, Succeeded: 0, Failed: skippedDirs.length, Destination: `the enumeration of ${root.Name} (${skippedDirs[0].rel} — ${skippedDirs[0].reason}${skippedDirs.length > 1 ? " …" : ""})` })).catch(() => undefined);
      }
    }
    // The final progress flush (the trailing partial batch feeds the scheduler too — a tree under one batchSize still overlaps).
    if (onBatch) {
      const counted = files.length % batchSize;
      if (counted > 0) {
        onBatch(files.length - counted, counted);
      }
    }
    onProgress(files.length, bytesSeen, filteredOut);
    return true;
  },

  /** Split an exclude field on commas OUTSIDE brace groups ({a,b} is one token whose alternation contains commas). */
  BuildFilters(criteria: ScanCriteria): CompiledFilters {
    // The size bounds (the shared ParseSize rejects "kb1"-style garbage instead of parseFloat-grabbing it; an unparseable non-empty MaxSize falls back to NO maximum — a 0 from a garbage string used to reject every non-empty file while the diagnostic claimed "treated as no maximum").
    const MinSize = ParseSize(criteria.MinSize || "0");
    // A LEGITIMATE zero MaxSize ("0", "0 KB") must bound at zero bytes (empty files only) — the old `0 || Infinity` coercion silently turned the user's zero into NO maximum, scanning every file while the empty diagnostic claimed nothing was wrong.
    // The size diagnostics for the scan view (the shared unit grammar — "0 KB" is a legitimate zero; "10 GM" is unparseable garbage and BLOCKS the run instead of silently zeroing the bound into an empty scan).
    const LooksLikeSize = (text: string) => /^[\d.]+\s*([kmgt]?i?b?|bytes)$/i.test(text.trim());
    // The unparseable-garbage gate comes FIRST: an unparseable non-empty MaxSize genuinely falls back to NO maximum (ParseSize returns 0 for garbage, and the old guard only caught an ABSENT field — a garbage string compiled to a 0-byte bound that rejected every non-empty file while the diagnostic claimed "treated as no maximum"). The UI blocks the run on the diagnostic anyway; direct BuildFilters callers now get the behavior the diagnostic always promised.
    const maxIsGarbage = Boolean(criteria.MaxSize && criteria.MaxSize.trim() && !LooksLikeSize(criteria.MaxSize));
    const parsedMax = criteria.MaxSize ? ParseSize(criteria.MaxSize) : null;
    const MaxSize = maxIsGarbage || parsedMax === null || parsedMax === undefined ? Number.POSITIVE_INFINITY : parsedMax;
    const SizeDiagnostics = {
      Min: MinSize ? "" : criteria.MinSize && criteria.MinSize.trim() && !LooksLikeSize(criteria.MinSize) ? "Unrecognized size — treated as no minimum" : "",
      Max: criteria.MaxSize && criteria.MaxSize.trim() && !LooksLikeSize(criteria.MaxSize) ? "Unrecognized size — treated as no maximum" : "",
    };
    // The extension list (tokens without a letter are dropped as invalid, never turned into garbage extensions).
    const rawExts = (criteria.Exts || "").split(",");
    const Exts: string[] = [];
    let dropped = 0;
    for (const token of rawExts) {
      // The token cleanup.
      const clean = token.trim().toLowerCase().replace(/^\.+/, "");
      if (!clean) {
        continue;
      }
      // The validity gate: an extension is letters/digits (pdf, tar.gz stays one token with its dot).
      if (!/^[a-z0-9]+(\.[a-z0-9]+)*$/.test(clean)) {
        dropped += 1;
        continue;
      }
      Exts.push(`.${clean}`);
    }
    // The global + per-root exclusion patterns.
    const RootExcludes: { Root: string; Pattern: RegExp }[] = [];
    let globalSource = "";
    for (const token of SplitExcludeTokens(criteria.Exclude || "")) {
      // The token cleanup.
      const clean = token.trim();
      if (!clean) {
        continue;
      }
      // The `root:pattern` form targets one root.
      const splitAt = clean.indexOf(":");
      if (splitAt > 0 && !clean.slice(0, splitAt).includes("/")) {
        const rootName = clean.slice(0, splitAt);
        const pattern = CompilePattern(clean.slice(splitAt + 1).trim());
        if (pattern) {
          RootExcludes.push({ Root: rootName, Pattern: pattern });
        }
        continue;
      }
      // The global form accumulates.
      if (globalSource) {
        globalSource += "|";
      }
      globalSource += `(?:${CompileSource(clean)})`;
    }
    const Exclude = globalSource ? new RegExp(globalSource, "i") : null;
    // The include patterns: the same token syntax as Exclude (root:pattern targets one root); an empty field keeps everything.
    const RootIncludes: { Root: string; Pattern: RegExp }[] = [];
    let includeSource = "";
    for (const token of SplitExcludeTokens(criteria.Includes || "")) {
      // The token cleanup.
      const clean = token.trim();
      if (!clean) {
        continue;
      }
      // The `root:pattern` form targets one root.
      const splitAt = clean.indexOf(":");
      if (splitAt > 0 && !clean.slice(0, splitAt).includes("/")) {
        const rootName = clean.slice(0, splitAt);
        const pattern = CompilePattern(clean.slice(splitAt + 1).trim());
        if (pattern) {
          RootIncludes.push({ Root: rootName, Pattern: pattern });
        }
        continue;
      }
      // The global form accumulates.
      if (includeSource) {
        includeSource += "|";
      }
      includeSource += `(?:${CompileSource(clean)})`;
    }
    const IncludeGlobal = includeSource ? new RegExp(includeSource, "i") : null;
    // The include gate: a path passes when NO include rule exists for its root, or one matches.
    const PassesIncludes = (path: string, rootName: string): boolean => {
      // The per-root rules first (a root rule replaces the global pattern for that root).
      const rootRules = RootIncludes.filter((rule) => rule.Root === rootName);
      if (rootRules.length) {
        return rootRules.some((rule) => rule.Pattern.test(path));
      }
      if (RootIncludes.length && !IncludeGlobal) {
        // Only per-root rules exist and none names this root — nothing is force-excluded; the root scans freely.
        return true;
      }
      return !IncludeGlobal || IncludeGlobal.test(path);
    };
    // The filter contract.
    return {
      MinSize,
      MaxSize,
      Exts,
      Exclude,
      Includes: { Global: IncludeGlobal, Root: RootIncludes },
      SizeDiagnostics,
      ExtsDropped: dropped > 0,
      RootExcludes,
      ExcludeDir(path: string, rootName: string): boolean {
        // The include gate NEVER prunes a directory (an include pattern narrower than the tree still lets the walk find its files).
        // The per-root patterns first.
        for (const rule of RootExcludes) {
          if (rule.Root === rootName && rule.Pattern.test(path)) {
            return true;
          }
        }
        // The global pattern.
        return Exclude ? Exclude.test(path) : false;
      },
      Accepts(path: string, rel: string, name: string, size: number, rootName: string): boolean {
        // The include gate (empty includes keep everything; a per-root rule wins for its root).
        if (!PassesIncludes(path, rootName)) {
          return false;
        }
        // Size bounds.
        if (size < MinSize || size > MaxSize) {
          return false;
        }
        // Zero-byte skip.
        if (criteria.SkipZero && size === 0) {
          return false;
        }
        // Hidden skip (dot-prefixed file name).
        if (criteria.SkipHidden && name.startsWith(".")) {
          return false;
        }
        // Extension allow-list (suffix match — a multi-dot token like ".tar.gz" matches "archive.tar.gz" AND a bare ".gz" still matches it; the old last-segment comparison made the tar.gz token match nothing).
        const lowered = name.toLowerCase();
        if (Exts.length && !Exts.some((ext) => lowered.endsWith(ext))) {
          return false;
        }
        // The per-root exclusion patterns.
        for (const rule of RootExcludes) {
          if (rule.Root === rootName && rule.Pattern.test(path)) {
            return false;
          }
        }
        // The global exclude pattern.
        if (Exclude && Exclude.test(path)) {
          return false;
        }
        return true;
      },
    };
  },
};

/** Compile one exclude token to a regex (glob metacharacters or raw). */
function CompilePattern(token: string): RegExp | null {
  // The null guard.
  if (!token) {
    return null;
  }
  try {
    return new RegExp(`(?:${CompileSource(token)})`, "i");
  } catch {
    return null;
  }
}

/** Translate one token to a regex source — the ONE shared glob translator (utils.GlobToRegex);
 * the old private GlobSource had drifted from it (same syntax, two behaviors).
 * A raw literal matches a WHOLE path segment: "build" matches a folder/file named exactly build,
 * never "buildoutput/x" — the old substring match over-excluded every path merely containing the letters. */
function CompileSource(token: string): string {
  // The glob dispatch.
  if (/[*?{}]/.test(token)) {
    return GlobToRegex(token);
  }
  // The raw literal, anchored to whole segments at both ends.
  const literal = token.replace(/[.+^$()|[\]\\/]/g, "\\$&");
  return `(?:^|/)${literal}(?:$|/)`;
}

/** Split an exclude field on commas outside brace groups ({a,b} keeps its commas as alternation members). */
function SplitExcludeTokens(field: string): string[] {
  // The walker state.
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of field) {
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
    }
    if (ch === "," && depth === 0) {
      out.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  out.push(current);
  return out.filter((token) => token.trim().length > 0);
}
