#!/usr/bin/env node
/** Copy the public assets next to the standalone server (the Next.js
 * standalone output does not carry public/ or .next/static — the desktop
 * shell needs both for the IDE to render with its icons and fonts). */
import {cpSync, existsSync, mkdirSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STANDALONE = path.join(ROOT, ".next", "standalone");

if (!existsSync(STANDALONE)) {
  console.error("[dupexam] No standalone build found (.next/standalone).");
  process.exit(1);
}

// The public assets (favicons, logo, manifest, sw).
cpSync(path.join(ROOT, "public"), path.join(STANDALONE, "public"), {recursive: true});
// The static chunks (the client bundle).
const staticSrc = path.join(ROOT, ".next", "static");
if (existsSync(staticSrc)) {
  mkdirSync(path.join(STANDALONE, ".next"), {recursive: true});
  cpSync(staticSrc, path.join(STANDALONE, ".next", "static"), {recursive: true});
}
console.log("[dupexam] standalone tree readied for the desktop shell");
