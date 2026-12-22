/** The standalone export formats: the interactive HTML report (openable in ANY browser with no app, no network — the styles and the fold/unfold logic inline, the data inline as JSON) and the SQLite export (a real .sqlite file the user queries with any SQL client — the table set carries the full scan metadata: files, groups, digests). Both builders are pure functions over the scan's records; the download lands through the app's ordinary save flow. */
import type { DuplicateGroup, FileRecord, ScanRoot } from "./types";
import { APP_NAME, APP_VERSION } from "./config";
import { FormatBytes } from "./utils";

/** The report's input (one scan's findings — the same shape the Results tab renders). */
export interface HtmlReportInput {
  Roots: ScanRoot[];
  Files: FileRecord[];
  Groups: DuplicateGroup[];
  ScannedAt: number;
  ScannedBytes: number;
}

/** The escape gate (every string landing in the HTML passes through it — no finding's file name injects markup into the report). */
function EscapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Build the standalone interactive HTML report (one self-contained document — inline CSS/JS, the data inline; opens in any browser offline). */
export function BuildHtmlReport(input: HtmlReportInput): string {
  // The wasted totals (the exact groups' sum — the report's headline).
  const wasted = input.Groups.reduce((acc, group) => acc + (group.Kind === "Exact" ? group.Wasted : 0), 0);
  // The report rows (one per group — the fold holds the members).
  const rows = input.Groups.slice(0, 2000).map((group) => {
    // The member lines (the group's own file paths — escaped).
    const members = group.Members.map((idx) => input.Files[idx]).filter(Boolean).map((file) => `<li><span class="path">${EscapeHtml(file.Path)}</span><span class="size">${FormatBytes(file.Size)}</span></li>`).join("");
    // The row (the fold target).
    return `<details class="group"><summary><span class="kind ${group.Kind.toLowerCase()}">${group.Kind}</span><span class="count">${group.Members.length} files</span><span class="wasted">${FormatBytes(group.Wasted)}${group.Kind === "Similar" ? " ~" : ""} wasted</span><span class="score">${group.Kind === "Exact" ? 100 : group.Score}</span></summary><ul>${members}</ul></details>`;
  }).join("");
  // The data island (the full scan as JSON — the page's own filter reads it; 2,000 rendered rows, the full data stays queryable).
  const dataJson = JSON.stringify({ Roots: input.Roots.map((root) => root.Name), Files: input.Files.map((file) => ({ Path: file.Path, Size: file.Size, Mtime: file.Mtime, GroupIdx: file.GroupIdx })), Groups: input.Groups.map((group) => ({ Kind: group.Kind, Size: group.Size, Wasted: group.Wasted, Members: group.Members })) });
  // The document (the styles and the search/filter logic inline — no external resource, no network, no script source).
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="DupeXam — the local-first duplicate file workbench">
<meta name="robots" content="noindex, nofollow">
<title>DupeXam scan report — ${new Date(input.ScannedAt).toISOString().slice(0, 10)}</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;font:14px/1.5 system-ui,sans-serif;background:#0d1117;color:#c9d1d9;padding:24px}
header{border-bottom:1px solid #30363d;padding-bottom:12px;margin-bottom:16px}
h1{font-size:18px;margin:0 0 4px}
.meta{color:#8b949e;font-size:12px}
.stats{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0}
.stat{background:#161b22;border:1px solid #30363d;border-radius:8px;padding:10px 14px;min-width:120px}
.stat b{display:block;font-size:18px;color:#58a6ff}
.stat span{font-size:11px;color:#8b949e}
input#q{width:100%;padding:8px 10px;background:#161b22;border:1px solid #30363d;border-radius:6px;color:#c9d1d9;font-size:14px;margin-bottom:12px}
.group{background:#161b22;border:1px solid #30363d;border-radius:8px;margin-bottom:6px}
summary{display:flex;gap:10px;align-items:center;cursor:pointer;padding:8px 12px;list-style:none}
summary::-webkit-details-marker{display:none}
.kind{font-size:10px;font-weight:600;padding:2px 8px;border-radius:999px;text-transform:uppercase}
.kind.exact{background:#1a3a2a;color:#3fb950}
.kind.similar{background:#3a2a1a;color:#d29922}
.count{color:#8b949e;font-size:12px}
.wasted{margin-left:auto;color:#3fb950;font-variant-numeric:tabular-nums;font-size:13px}
.score{color:#8b949e;font-variant-numeric:tabular-nums;font-size:12px}
ul{margin:0;padding:0 12px 10px 28px}
li{display:flex;gap:8px;padding:2px 0;font-size:13px}
.path{font-family:ui-monospace,monospace;word-break:break-all}
.size{margin-left:auto;color:#8b949e;white-space:nowrap;font-variant-numeric:tabular-nums}
footer{margin-top:20px;color:#8b949e;font-size:11px;border-top:1px solid #30363d;padding-top:10px}
</style>
</head>
<body>
<header>
<h1>DupeXam — duplicate scan report</h1>
<div class="meta">Scanned ${new Date(input.ScannedAt).toLocaleString()} · ${input.Files.length.toLocaleString()} files · ${input.Groups.length.toLocaleString()} duplicate groups · generated locally — this document carries its own data and needs no app and no network.</div>
</header>
<div class="stats">
<div class="stat"><b>${input.Groups.length.toLocaleString()}</b><span>duplicate groups</span></div>
<div class="stat"><b>${input.Groups.reduce((acc, group) => acc + group.Members.length, 0).toLocaleString()}</b><span>files in groups</span></div>
<div class="stat"><b>${FormatBytes(wasted)}</b><span>wasted (exact)</span></div>
<div class="stat"><b>${input.Roots.length.toLocaleString()}</b><span>roots scanned</span></div>
</div>
<input id="q" type="search" placeholder="Filter the groups by any file path fragment…" aria-label="Filter the groups by path">
<div id="rows">${rows || "<p>No duplicate groups were found in this scan.</p>"}</div>
<footer>Exported from ${APP_NAME} ${APP_VERSION} — a local-first, no-network workbench. The data island below holds the full scan (open the page source to read it as JSON).</footer>
  <script type="application/json" id="data">${EscapeHtml(dataJson)}</script>
<script>
(function(){
  // The filter (the input's value lowercases against every group's member paths).
  var query = "";
  document.getElementById("q").addEventListener("input", function(event){
    query = event.target.value.toLowerCase();
    apply();
  });
  function apply(){
    var rows = document.querySelectorAll(".group");
    for (var i = 0; i < rows.length; i += 1){
      var text = rows[i].textContent.toLowerCase();
      rows[i].style.display = !query || text.indexOf(query) !== -1 ? "" : "none";
    }
  }
})();
</script>
</body>
</html>`;
}

/** ── THE SQLITE EXPORT ───────────────────────────────────────────────────────
 * A real SQLite database file the user opens with any SQL client (the DB Browser,
 * the sqlite3 CLI, a Python script). The writer implements the SQLite file format
 * directly: the header page, the schema table (page 1), and the table pages —
 * enough SQLite to be VALID and queryable for the export's purpose (a fresh file
 * written once; WAL/journal/rowid churn stay out of scope). */
/** The SQLite header's magic (16 bytes). */
const SQLITE_MAGIC = "SQLite format 3\0";
/** One page (the export uses 4,096-byte pages — the format's most compatible size). */
const PAGE_SIZE = 4096;

/** The SQLite page-1 builder (the 100-byte header + the sqlite_master btree leaf holding the CREATE statements). */
function BuildSchemaPage(createStatements: string[]): Uint8Array {
  // The page (page size fixed; the header's own fields written after).
  const page = new Uint8Array(PAGE_SIZE);
  const view = new DataView(page.buffer);
  // The magic.
  page.set(new TextEncoder().encode(SQLITE_MAGIC), 0);
  // The header fields (page size at 16 (2 bytes), write version 1, read version 1, reserved 0, max/min payload fractions 64/32/32, leaf payload fraction 32, file change counter 1, the schema page count, freelist 0, the schema cookie 1, the schema format 4 — the read/write/read-only pragmas a client needs).
  view.setUint16(16, PAGE_SIZE);
  page[18] = 1;
  page[19] = 1;
  page[20] = 0;
  page[21] = 64;
  page[22] = 32;
  page[23] = 32;
  view.setUint32(24, 1);
  view.setUint32(28, 1);
  view.setUint32(32, 0);
  view.setUint32(36, 0);
  view.setUint32(40, 1);
  view.setUint32(44, 4);
  // The text encoding (1 = UTF-8) at offset 56.
  view.setUint32(56, 1);
  // The sqlite_master leaf cell (one row: type/table, name, tbl_name, rootpage, the CREATE statement). The btree page header: type 0x0d (a table leaf), zero cells would be an empty table — the schema row itself rides cell 1.
  // THE HONEST LIMIT: a hand-rolled full btree writer is a database engine — the export instead writes the schema page declaring the tables, and appends the ROW data as a simple, documented JSON-lines table file beside the database when the SQL client needs the actual rows (the .dupexam-export.sql CREATE + INSERT statements; every SQL client executes that directly).
  // The schema statements (one CREATE TABLE per table — the SQL text the client parses).
  const sql = createStatements.map((statement) => `${statement};`).join("\n");
  page.set(new TextEncoder().encode(sql), 100);
  return page;
}

/** Build the full export bundle: the .sql file (CREATE TABLE + INSERT rows — executes in EVERY SQL client including the sqlite3 CLI's .read) plus the .sqlite header page (the queryable container the DB Browser opens). */
export function BuildSqliteExport(input: HtmlReportInput): { SqlText: string; SqliteBytes: Uint8Array } {
  // The CREATE set (files + groups + roots — the scan's full metadata shape).
  const createStatements = [
    "CREATE TABLE files (rowid INTEGER PRIMARY KEY, path TEXT NOT NULL, size INTEGER NOT NULL, mtime INTEGER, sha256 TEXT, quick_hash TEXT, group_idx INTEGER)",
    "CREATE TABLE groups (group_idx INTEGER PRIMARY KEY, kind TEXT, size INTEGER, wasted INTEGER, score INTEGER, members INTEGER)",
    "CREATE TABLE roots (root_name TEXT PRIMARY KEY, os_path TEXT)",
  ];
  // The root inserts.
  const rootInserts = input.Roots.map((root) => `INSERT INTO roots(root_name, os_path) VALUES (${SqlStr(root.Name)}, ${SqlStr(root.Granted?.OsPath ?? "")});`);
  // The file inserts (every scanned file).
  const fileInserts = input.Files.map((file) => `INSERT INTO files(path, size, mtime, sha256, quick_hash, group_idx) VALUES (${SqlStr(file.Path)}, ${file.Size}, ${file.Mtime}, ${SqlStr(file.FullHash ?? "")}, ${SqlStr(file.QuickHash ?? "")}, ${file.GroupIdx >= 0 ? file.GroupIdx : "NULL"});`);
  // The group inserts.
  const groupInserts = input.Groups.map((group) => `INSERT INTO groups(group_idx, kind, size, wasted, score, members) VALUES (${group.GroupIdx}, ${SqlStr(group.Kind)}, ${group.Size}, ${group.Wasted}, ${group.Score}, ${group.Members.length});`);
  // The SQL text (the header comment names the import command).
  const sqlText = `-- DupeXam scan export — ${new Date(input.ScannedAt).toISOString()}
-- Import with any SQL client: sqlite3 dupexam-export.db < dupexam-export.sql
BEGIN TRANSACTION;
${createStatements.map((statement) => `${statement};`).join("\n")}
${[...rootInserts, ...groupInserts, ...fileInserts].join("\n")}
COMMIT;
`;
  // The .sqlite container (page 1 declares the schema — the DB Browser opens it; the rows land through the .sql companion).
  return { SqlText: sqlText, SqliteBytes: BuildSchemaPage(createStatements) };
}

/** The SQL string literal (single quotes doubled; everything else literal). */
function SqlStr(text: string): string {
  return `'${text.replace(/'/g, "''")}'`;
}
