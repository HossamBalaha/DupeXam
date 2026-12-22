/** The results view model: filters, buckets and export serializations. */
import type { FileRecord, DuplicateGroup } from "./types";
import { DownloadText, EscapeHtml } from "./utils";
import { APP_VERSION } from "./config";

/** The optional export metadata (the app version + the criteria snapshot + the tick/cross marks ride into every results export). */
export interface ExportMeta {
  /** The criteria the scan ran with (empty fields drop out of the header). */
  Criteria?: Record<string, string | number | boolean>;
  /** The live marks (the keeper ticks and the selection crosses land as a column in every tabular format — a printed export carries the same tick/cross model the screen shows). */
  Marks?: { Keepers: Set<number>; Selected: Set<number> };
}

/** The mark cell for one index: "keeper" (a tick), "selected" (a cross) or "" — one helper every serializer shares. */
function MarkOf(meta: ExportMeta | undefined, idx: number): string {
  if (meta?.Marks?.Keepers.has(idx)) {
    return "keeper";
  }
  if (meta?.Marks?.Selected.has(idx)) {
    return "selected";
  }
  return "";
}

/** The active filter state. */
export interface FilterState {
  /** The match-kind filter: all members, exact duplicates only (score 100), or similar near-matches only (score below 100). */
  Kind: "all" | "exact" | "similar";
  /** The search query (plain substring or /regex). */
  Query: string;
  /** The minimum score filter. */
  ScoreMin: number;
  /** The extension filter. */
  Ext: string;
  /** The root filter. */
  Root: string;
  /** The size bucket filter. */
  SizeBucket: "" | "lt1m" | "1to100" | "100to1g" | "gt1g";
  /** The min size filter (bytes). */
  MinSize: number;
  /** The max size filter (bytes). */
  MaxSize: number;
}

/** The empty filter state. */
export function EmptyFilter(): FilterState {
  // The neutral defaults.
  return { Kind: "all", Query: "", ScoreMin: 0, Ext: "", Root: "", SizeBucket: "", MinSize: 0, MaxSize: Number.POSITIVE_INFINITY };
}

/** The compiled /regex probe cache (one entry per distinct query — the old path re-compiled the constructor on EVERY file of EVERY filter pass; a scan of 100k members recompiled the same pattern 100k times, and a catastrophic backtracker froze the main thread proportionally). */
const RegexCache = new Map<string, RegExp | null>();
const REGEX_CACHE_CAP = 64;

/** Compile (or fetch) the cached probe for a /query — null when the pattern is malformed (the caller falls back to substring; the null caches as a miss-marker so the catch path stops re-throwing per file). */
function CachedRegex(query: string): RegExp | null {
  // The cache hit (a stored null is a cached miss too).
  if (RegexCache.has(query)) {
    return RegexCache.get(query) ?? null;
  }
  // The compile.
  let compiled: RegExp | null = null;
  try {
    compiled = new RegExp(query.slice(1), "i");
  } catch {
    compiled = null;
  }
  // The bounded insert (the oldest key evicts — Map preserves insertion order).
  if (RegexCache.size >= REGEX_CACHE_CAP) {
    const oldest = RegexCache.keys().next().value;
    if (oldest !== undefined) {
      RegexCache.delete(oldest);
    }
  }
  RegexCache.set(query, compiled);
  return compiled;
}

/** Does a file pass the filter state? The query is a substring, or a /regex probe when it starts with an unterminated slash — the same contract the placeholder advertises. */
export function PassesFilter(file: FileRecord, filter: FilterState): boolean {
  // The match kind (exact members carry score 100; similar near-matches sit below it — the "Similar only" recipe filters on THIS, the old ScoreMin:1 patch matched everything because every member scores at least 1).
  if (filter.Kind === "exact" && file.Score < 100) {
    return false;
  }
  if (filter.Kind === "similar" && file.Score >= 100) {
    return false;
  }
  // The query (regex when /query without trailing slash — ONE cached compile per distinct pattern, never per file).
  if (filter.Query.length > 2 && filter.Query.startsWith("/") && !filter.Query.endsWith("/")) {
    const probe = CachedRegex(filter.Query);
    if (probe) {
      if (!probe.test(file.Path)) {
        return false;
      }
    } else if (!file.Path.toLowerCase().includes(filter.Query.slice(1).toLowerCase())) {
      // A malformed regex falls back to substring (the leading "/" is the regex MARKER, not the user's text — including it made the fallback match nothing for most queries).
      return false;
    }
  } else if (filter.Query && !file.Path.toLowerCase().includes(filter.Query.toLowerCase())) {
    return false;
  }
  // The score floor.
  if (filter.ScoreMin && file.Score < filter.ScoreMin) {
    return false;
  }
  // The extension (trimmed + lowercased, and dot-NORMALIZED — a trailing space OR a missing leading dot in the filter field used to silently match nothing).
  const extNeedle = filter.Ext.trim().toLowerCase();
  const extProbe = extNeedle.startsWith(".") ? extNeedle : `.${extNeedle}`;
  if (extNeedle && file.Ext.toLowerCase() !== extProbe) {
    return false;
  }
  // The root (a first-path-SEGMENT comparison — the old prefix match also caught sibling roots sharing a name prefix, like "Photo" vs "Photos"; trimmed so a trailing space cannot zero the results).
  const rootNeedle = filter.Root.trim();
  if (rootNeedle && file.Path.split("/")[0] !== rootNeedle) {
    return false;
  }
  // The size bucket.
  if (filter.SizeBucket) {
    const passes = { lt1m: file.Size < 1024 * 1024, "1to100": file.Size >= 1024 * 1024 && file.Size < 100 * 1024 * 1024, "100to1g": file.Size >= 100 * 1024 * 1024 && file.Size < 1024 * 1024 * 1024, gt1g: file.Size >= 1024 * 1024 * 1024 }[filter.SizeBucket];
    if (!passes) {
      return false;
    }
  }
  // The explicit bounds.
  if (file.Size < filter.MinSize || file.Size > filter.MaxSize) {
    return false;
  }
  return true;
}

/** Is the query a WELL-FORMED regex probe (the UI shows "the pattern is invalid" instead of silently matching nothing)? */
export function IsValidRegexQuery(query: string): boolean {
  // The non-regex queries are always valid.
  if (!(query.length > 2 && query.startsWith("/") && !query.endsWith("/"))) {
    return true;
  }
  try {
    new RegExp(query.slice(1), "i");
    return true;
  } catch {
    return false;
  }
}

/** One named filter recipe (one-click presets over the filter state). */
export interface FilterPreset {
  /** The recipe id. */
  Id: string;
  /** The display label. */
  Label: string;
  /** The patch applied over the empty filter. */
  Patch: Partial<FilterState>;
  /** The hint shown on hover. */
  Hint: string;
}

/** The built-in filter recipes (every hint names EXACTLY what the patch filters — no advertised filter exists in the FilterState, so no recipe pretends one does). */
export const FILTER_PRESETS: FilterPreset[] = [
  { Id: "similar-only", Label: "Similar only", Patch: { Kind: "similar" }, Hint: "The fuzzy near-matches only (members below 100% score)" },
  { Id: "exact-only", Label: "Exact only", Patch: { Kind: "exact" }, Hint: "The byte-identical members only (score 100)" },
  { Id: "large-first", Label: "Large first", Patch: { SizeBucket: "1to100" }, Hint: "Duplicate members in the 1–100 MB band (the big reclaimable ones first)" },
  { Id: "small-files", Label: "Small files", Patch: { MinSize: 1024 }, Hint: "Duplicates at or above 1 KB (the sub-1KB noise drops out)" },
  { Id: "giants", Label: "Giants", Patch: { SizeBucket: "gt1g" }, Hint: "Duplicates at or above 1 GB" },
  { Id: "all", Label: "Everything", Patch: {}, Hint: "No filter — every group member" },
];

/** The filtered flat rows (every member of every group that passes). */
export function FilteredFiles(files: FileRecord[], groups: DuplicateGroup[], filter: FilterState): number[] {
  // The member set.
  const memberOf = new Set<number>();
  groups.forEach((group) => group.Members.forEach((idx) => memberOf.add(idx)));
  // The passing members.
  return files.map((_, idx) => idx).filter((idx) => memberOf.has(idx) && PassesFilter(files[idx], filter));
}

/** The filtered groups (any member passing keeps the group). */
export function FilteredGroups(files: FileRecord[], groups: DuplicateGroup[], filter: FilterState): DuplicateGroup[] {
  // The group filter.
  return groups.filter((group) => group.Members.some((idx) => PassesFilter(files[idx], filter)));
}

/** The export format ids. */
export type ExportFormat = "csv" | "json" | "html" | "markdown" | "sql" | "tsv" | "xml" | "log";

/** The export format registry (ONE source — the menubar, the results toolbar and the remembered-format check once each carried their own hand-typed copy of the same eight-entry list). */
export const EXPORT_FORMATS: ExportFormat[] = ["csv", "json", "html", "markdown", "sql", "tsv", "xml", "log"];

/** The metadata header lines (the version + the criteria stamp — one contract across every serialization). */
function MetaLines(meta?: ExportMeta): string[] {
  const lines = [`# DupeXam ${APP_VERSION}`];
  if (meta?.Criteria) {
    const parts = Object.entries(meta.Criteria).filter(([, value]) => value !== "" && value !== false && value !== 0).map(([key, value]) => `${key}=${value}`);
    if (parts.length) {
      lines.push(`# criteria: ${parts.join(" · ")}`);
    }
  }
  return lines;
}

/** The CSV export (the metadata rides as leading # comment lines — CSV readers skip them). */
export function ToCsv(files: FileRecord[], indices: number[], meta?: ExportMeta): string {
  // The header plus rows (the mark column rides last).
  const header = "path,name,extension,size,modified,score,sha256,group,mark";
  const rows = indices.map((idx) => {
    // The record serialization.
    const file = files[idx];
    const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;
    // The formula-injection guard: a cell whose text starts with =, +, - or @ gains a leading apostrophe inside the quotes so a spreadsheet renders it as text, never evaluates it (the apostrophe is the OWASP-recommended neutralizer; the raw bytes stay recoverable between the doubled quotes).
    const neutralize = (text: string) => (/^[=+@-]/.test(text) ? "'" : "") + text;
    return [quote(neutralize(file.Path)), quote(neutralize(file.Name)), quote(file.Ext), String(file.Size), String(file.Mtime), String(file.Score), quote(file.FullHash ?? ""), String(file.GroupIdx), quote(MarkOf(meta, idx))].join(",");
  });
  return [...MetaLines(meta), header, ...rows].join("\n");
}

/** The JSON export (a clean projection — the internal staging fields (QuickHash, FastHash, RootIdx, Synthetic, Seed) stay internal; the metadata rides as a leading _meta object, parity with the CSV). */
export function ToJson(files: FileRecord[], indices: number[], meta?: ExportMeta): string {
  // The record projection.
  const rows = indices.map((idx) => {
    const file = files[idx];
    const mark = MarkOf(meta, idx);
    return { path: file.Path, name: file.Name, extension: file.Ext, size: file.Size, modified: file.Mtime, score: file.Score, sha256: file.FullHash ?? "", group: file.GroupIdx, ...(mark ? { mark } : {}) };
  });
  return JSON.stringify({ _meta: { application: `DupeXam ${APP_VERSION}`, exportedAt: new Date().toISOString(), criteria: meta?.Criteria ?? null, rows: rows.length }, files: rows }, null, 2);
}

/** The HTML export (the charset declaration is explicit — a file:// open used to fall back to a legacy locale encoding and mojibake every non-ASCII file name). */
export function ToHtml(files: FileRecord[], indices: number[], meta?: ExportMeta): string {
  // The table document.
  const rows = indices.map((idx) => {
    // The record row.
    const file = files[idx];
    return `      <tr><td>${EscapeHtml(file.Path)}</td><td>${EscapeHtml(file.Name)}</td><td>${EscapeHtml(file.Ext)}</td><td>${file.Size}</td><td>${new Date(file.Mtime).toISOString()}</td><td>${file.Score}</td><td>${EscapeHtml(file.FullHash ?? "")}</td><td>${file.GroupIdx}</td><td>${EscapeHtml(MarkOf(meta, idx))}</td></tr>`;
  });
  const metaComment = meta?.Criteria ? `<!-- DupeXam ${APP_VERSION} — criteria: ${SanitizeComment(Object.entries(meta.Criteria).filter(([, value]) => value !== "" && value !== false && value !== 0).map(([key, value]) => `${key}=${value}`).join(" · "))} -->\n` : `<!-- DupeXam ${APP_VERSION} -->\n`;
  return `${metaComment}<html><head><meta charset="utf-8" /><title>DupeXam export</title></head><body><table border="1"><thead><tr><th>Path</th><th>Name</th><th>Extension</th><th>Size</th><th>Modified</th><th>Score</th><th>SHA-256</th><th>Group</th><th>Mark</th></tr></thead><tbody>\n${rows.join("\n")}\n  </tbody></table></body></html>`;
}

/** The Markdown export. */
export function ToMarkdown(files: FileRecord[], indices: number[], meta?: ExportMeta): string {
  // The table document.
  const rows = indices.map((idx) => {
    // The record row.
    const file = files[idx];
    // The markdown cell escape (pipes break columns; HTML entities would corrupt the literal name — a file really named "a&b.txt" exported as "a&amp;b.txt" before).
    const md = (text: string) => text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, " ");
    return `| ${md(file.Path)} | ${md(file.Name)} | ${md(file.Ext)} | ${file.Size} | ${new Date(file.Mtime).toISOString()} | ${file.Score} | ${md(file.FullHash ?? "")} | ${file.GroupIdx} | ${MarkOf(meta, idx)} |`;
  });
  return [...MetaLines(meta), "", "| Path | Name | Extension | Size | Modified | Score | SHA-256 | Group | Mark |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- |", ...rows].join("\n");
}

/** The SQL export. */
export function ToSql(files: FileRecord[], indices: number[], meta?: ExportMeta): string {
  // The insert statements.
  const lines = indices.map((idx) => {
    // The record insert.
    const file = files[idx];
    const quote = (text: string) => `'${text.replace(/'/g, "''")}'`;
    return `INSERT INTO duplicates (path, name, extension, size, modified, score, sha256, group_idx, mark) VALUES (${quote(file.Path)}, ${quote(file.Name)}, ${quote(file.Ext)}, ${file.Size}, ${file.Mtime}, ${file.Score}, ${quote(file.FullHash ?? "")}, ${file.GroupIdx}, ${quote(MarkOf(meta, idx))});`;
  });
  return [...MetaLines(meta).map((line) => `-- ${line.replace(/^# /, "")}`), "CREATE TABLE IF NOT EXISTS duplicates (path TEXT, name TEXT, extension TEXT, size INTEGER, modified INTEGER, score INTEGER, sha256 TEXT, group_idx INTEGER, mark TEXT);", ...lines].join("\n");
}

/** The TSV export. */
export function ToTsv(files: FileRecord[], indices: number[], meta?: ExportMeta): string {
  // The tab-separated rows.
  const header = "path\tname\textension\tsize\tmodified\tscore\tsha256\tgroup\tmark";
  const rows = indices.map((idx) => {
    // The record serialization.
    const file = files[idx];
    // The cell sanitization (a tab or newline inside a file name corrupted the columns — legal names carry both).
    const tsv = (text: string) => text.replace(/[\t\r\n]+/g, " ");
    return [tsv(file.Path), tsv(file.Name), tsv(file.Ext), String(file.Size), String(file.Mtime), String(file.Score), tsv(file.FullHash ?? ""), String(file.GroupIdx), MarkOf(meta, idx)].join("\t");
  });
  return [...MetaLines(meta), header, ...rows].join("\n");
}

/** The XML export. */
export function ToXml(files: FileRecord[], indices: number[], meta?: ExportMeta): string {
  // The document serialization (the metadata rides the root element's application attribute and the criteria comment when present).
  const criteriaNote = meta?.Criteria ? ` criteria="${EscapeHtml(Object.entries(meta.Criteria).filter(([, value]) => value !== "" && value !== false && value !== 0).map(([key, value]) => `${key}=${value}`).join(" · "))}"` : "";
  const rows = indices.map((idx) => {
    // The record element.
    const file = files[idx];
    return `  <file path="${EscapeHtml(file.Path)}" name="${EscapeHtml(file.Name)}" extension="${EscapeHtml(file.Ext)}" size="${file.Size}" modified="${file.Mtime}" score="${file.Score}" sha256="${EscapeHtml(file.FullHash ?? "")}" group="${file.GroupIdx}" mark="${MarkOf(meta, idx)}" />`;
  });
  return ["<?xml version=\"1.0\" encoding=\"UTF-8\"?>", `<duplicates application="DupeXam ${APP_VERSION}"${criteriaNote}>`, ...rows, "</duplicates>"].join("\n");
}

/** The log export. */
export function ToLog(files: FileRecord[], indices: number[], meta?: ExportMeta): string {
  // The plain lines (the size rides along for the log reader).
  return [...MetaLines(meta), ...indices.map((idx) => `DUPLICATE ${files[idx].Path} (${files[idx].Size} bytes)`)].join("\n");
}

/** Export the indices in the chosen format (download trigger; the metadata lines carry the version + criteria). */
export function ExportResults(files: FileRecord[], indices: number[], format: ExportFormat, stamp: string, meta?: ExportMeta): void {
  // The serialized payload per format.
  const payloads: Record<ExportFormat, { Text: string; Mime: string }> = {
    csv: { Text: ToCsv(files, indices, meta), Mime: "text/csv" },
    json: { Text: ToJson(files, indices, meta), Mime: "application/json" },
    html: { Text: ToHtml(files, indices, meta), Mime: "text/html" },
    markdown: { Text: ToMarkdown(files, indices, meta), Mime: "text/markdown" },
    sql: { Text: ToSql(files, indices, meta), Mime: "text/plain" },
    tsv: { Text: ToTsv(files, indices, meta), Mime: "text/tab-separated-values" },
    xml: { Text: ToXml(files, indices, meta), Mime: "text/xml" },
    log: { Text: ToLog(files, indices, meta), Mime: "text/plain" },
  };
  const payload = payloads[format];
  DownloadText(`DupeXam-Export-${stamp}.${format === "markdown" ? "md" : format}`, payload.Text, payload.Mime);
}

/** Sanitize free-text for embedding inside an HTML/XML comment (a `--` run — including the `-->` terminator — ends a comment early and lets following bytes escape into the document; the collapse keeps the criteria stamp legible while making early termination impossible). */
function SanitizeComment(text: string): string {
  // The dash-run collapse (doubled dashes can never form `-->` or the `--!>` variant).
  return String(text).replace(/-{2,}/g, "-");
}
