#!/usr/bin/env node
/**
 * check-changelog.mjs — the release-time CHANGELOG + CITATION cross-check.
 *
 * The machine-checkable guard behind the changelog discipline (the structure
 * a release must hold BEFORE it ships — the same contract the release pipeline
 * carries):
 *   1. exactly ONE "## [version] - date" heading per version (no duplicate
 *      version sections, no round/iteration wording in ANY heading — the
 *      changes of one delivery land under their single dated release
 *      heading, never under "round N" sub-sections);
 *   2. within every version section, at most one umbrella of each kind
 *      (### Added / Changed / Fixed / Deprecated / Removed / Security /
 *      Housekeeping) — related fixes consolidate under one umbrella with
 *      sub-bullets instead of stacking duplicate umbrellas;
 *   3. the release heading's date matches CITATION.cff's "date-released" and
 *      package.json's "version" — a mismatch between any two of the three is
 *      the classic version-drift defect;
 *   4. no "round N" / "pass N" / "iteration N" phrasing anywhere in the file
 *      (the wording the changelog hygiene protocol bans outright).
 *
 * Exit 0 = the structure holds; exit 1 = a violation with file:line detail.
 * An optional argv[2] overrides the changelog path (defaults to the
 * repository's root CHANGELOG.md) so the checks run against fixtures too.
 */
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {dirname, join, resolve} from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const changelogPath = process.argv[2] ? resolve(process.argv[2]) : join(root, "CHANGELOG.md");
const citationPath = join(root, "CITATION.cff");
const packagePath = join(root, "package.json");
const text = readFileSync(changelogPath, "utf8");
const lines = text.split("\n");
const problems = [];

/** Split into version sections: {version, date, startLine, body}. */
const sections = [];
let current = null;
for (let i = 0; i < lines.length; i += 1) {
  // The dated release heading — "## [X.Y.Z] - YYYY-MM-DD".
  const versionMatch = lines[i].match(/^## \[([^\]]+)\](?:\s*-\s*(\d{4}-\d{2}-\d{2}))?/);
  if (versionMatch) {
    if (current) {
      current.endLine = i;
    }
    current = {version: versionMatch[1], date: versionMatch[2] ?? null, startLine: i, endLine: lines.length, body: []};
    sections.push(current);
  } else if (/^## /.test(lines[i])) {
    // Any other H2 (a pointer section such as "Previous releases") ends the current version section.
    if (current) {
      current.endLine = i;
    }
    current = null;
  } else if (current) {
    current.body.push({text: lines[i], line: i + 1});
  }
}

// 1. One dated heading per version.
const seen = new Map();
for (const section of sections) {
  if (seen.has(section.version)) {
    problems.push(`line ${section.startLine + 1}: duplicate version section "## [${section.version}]" (first at line ${seen.get(section.version) + 1})`);
  } else {
    seen.set(section.version, section.startLine);
  }
  if (!section.date) {
    problems.push(`line ${section.startLine + 1}: the "## [${section.version}]" heading carries no "- YYYY-MM-DD" date`);
  }
}

// 2. One umbrella of each kind per version section.
const UMBRELLAS = ["Added", "Changed", "Fixed", "Deprecated", "Removed", "Security", "Housekeeping"];
for (const section of sections) {
  const umbrellaCounts = new Map();
  for (const entry of section.body) {
    const umbrellaMatch = entry.text.match(/^### ([A-Za-z]+)/);
    if (umbrellaMatch) {
      const kind = umbrellaMatch[1];
      umbrellaCounts.set(kind, (umbrellaCounts.get(kind) ?? 0) + 1);
    }
  }
  for (const [kind, count] of umbrellaCounts) {
    if (UMBRELLAS.includes(kind) && count > 1) {
      problems.push(`version [${section.version}]: ${count} "### ${kind}" umbrellas — merge them into one (a version's related changes consolidate under a single umbrella)`);
    }
  }
}

// 3. The version + date sync against package.json and CITATION.cff.
try {
  const pkg = JSON.parse(readFileSync(packagePath, "utf8"));
  const citation = readFileSync(citationPath, "utf8");
  const releasedMatch = citation.match(/^date-released:\s*"([^"]+)"/m);
  const released = releasedMatch ? releasedMatch[1] : null;
  // The NEWEST release by heading order — the file lists releases newest-first (the Keep-a-Changelog convention); the previous tail pick read the OLDEST section once two releases exist and compared package.json's version against 0.1.0.
  const newest = sections[0];
  if (newest) {
    if (pkg.version && pkg.version !== newest.version) {
      problems.push(`package.json carries version ${pkg.version} while the changelog's newest release heading reads [${newest.version}]`);
    }
    if (released && newest.date && released !== newest.date) {
      problems.push(`CITATION.cff carries date-released "${released}" while the changelog's [${newest.version}] heading reads ${newest.date}`);
    }
    if (released && pkg.version && !citation.includes(`version: ${pkg.version}\n`) && !citation.includes(`version: ${pkg.version} `)) {
      problems.push(`CITATION.cff's version field does not carry package.json's ${pkg.version}`);
    }
  }
} catch (error) {
  problems.push(`the package.json / CITATION.cff cross-check could not run: ${String(error?.message ?? error)}`);
}

// 4. No round/iteration wording anywhere in the file.
for (let i = 0; i < lines.length; i += 1) {
  if (/\b(round|pass|iteration)\s*[#: ]?\s*\d+\b/i.test(lines[i])) {
    problems.push(`line ${i + 1}: round/iteration wording — the changes belong under the single dated release heading, never under "round N" sub-sections`);
  }
}

if (problems.length) {
  console.error(`check-changelog: ${problems.length} violation${problems.length === 1 ? "" : "s"} in ${changelogPath}`);
  for (const problem of problems) {
    console.error(`  - ${problem}`);
  }
  process.exit(1);
}
console.log(`check-changelog: the changelog structure holds (${sections.length} dated release heading${sections.length === 1 ? "" : "s"}, the version and the date agree with package.json and CITATION.cff)`);
