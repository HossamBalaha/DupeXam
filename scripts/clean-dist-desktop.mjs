#!/usr/bin/env bun
/* clean-dist-desktop.mjs — the pre-package sweep for the desktop output folder.
 *
 * The kit's paid-for lesson: NSIS dies with `Can't open output file` when the
 * previous run's `*-Setup.exe` is held open (the running installer, an
 * Explorer preview pane, an antivirus scan) — AFTER the whole slow build.
 * Sweeping `dist-desktop/` BEFORE electron-builder packages removes the
 * held-open failure mode; every entry that cannot be deleted is NAMED so the
 * operator sees exactly which file to close, instead of a dying build an hour
 * later.
 *
 * Usage: bun scripts/clean-dist-desktop.mjs [--dir dist-desktop]
 * Wired into the package's desktop:build scripts; safe on a missing folder
 * (a first build has nothing to sweep).
 */

import { existsSync } from "node:fs";
import { rmSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
// The --dir override (the default is the package.json build.directories.output value).
const dirFlagIndex = args.indexOf("--dir");
const dirArg = args.find((arg) => arg.startsWith("--dir=")) ?? (dirFlagIndex >= 0 ? args[dirFlagIndex + 1] : undefined);
const TARGET = path.join(ROOT, dirArg ?? "dist-desktop");

// The missing-folder pass (a first build has nothing to sweep — a clean exit, not an error).
if (!existsSync(TARGET)) {
  console.log(`clean-dist-desktop: ${path.relative(ROOT, TARGET)} does not exist yet — nothing to sweep.`);
  process.exit(0);
}

// The sweep: one attempt per entry, every survivor NAMED (the file the operator must close).
let swept = 0;
const survivors = [];
for (const name of readdirSync(TARGET)) {
  const entry = path.join(TARGET, name);
  try {
    const isDirectory = statSync(entry).isDirectory();
    if (isDirectory) {
      rmSync(entry, { recursive: true, force: true, maxRetries: 2, retryDelay: 200 });
    } else {
      rmSync(entry, { force: true, maxRetries: 2, retryDelay: 200 });
    }
    swept += 1;
  } catch (error) {
    survivors.push({ name, reason: String(error?.message ?? error) });
  }
}

console.log(`clean-dist-desktop: swept ${swept} entr${swept === 1 ? "y" : "ies"} from ${path.relative(ROOT, TARGET)}.`);
if (survivors.length > 0) {
  console.warn("clean-dist-desktop: WARNING — entries that could not be deleted (close the app, the installer, the Explorer preview or the antivirus scan that holds them, then re-run):");
  for (const survivor of survivors) {
    console.warn(`  - ${survivor.name} — ${survivor.reason}`);
  }
  // A named survivor fails the sweep loudly: electron-builder would otherwise die at the very END of the slow build on exactly these held-open files.
  process.exit(1);
}
