/** Build the REAL module workers as static assets under public/workers/.
 *
 * WHY THIS EXISTS: the bundler's `new Worker(new URL("./x.worker.ts", import.meta.url), { type: "module" })`
 * rewrite is broken for the shipped build in practice — the emitted bootstrap loads the worker as a
 * CLASSIC worker that importScripts() the chunk files, and the chunk-registration runtime then walks a
 * `document.createElement("script")` path that does not exist inside a worker, so the queue processing
 * dies before the worker's own module ever evaluates. Every lane boots MUTE: jobs postMessage in,
 * nothing answers, the GPU handshake burns its 15 s timeout, the hash lanes wedge the quick stage for
 * minutes, and the organizer's silence watchdog carries the whole pass on the main thread 20 s late.
 * The live proof ran against the shipped build: zero worker answers, zero worker errors — mute lanes.
 *
 * THE FIX: bundle each worker entry into ONE self-contained ES module served from public/workers/ and
 * construct it directly (`new Worker("/workers/x.worker.js", { type: "module" })`). No bundler rewrite,
 * no runtime chunk registration, no importScripts — the browser evaluates the module natively. The
 * pools' existing lane-death → inline-fallback contracts stay as the belt-and-braces for a missing
 * asset, and the source-level split contract (the pure compute module + the unconditional
 * self.onmessage registration) is preserved because these bundles are built FROM those exact files.
 *
 * The build is deterministic (no timestamps), and `next build` copies public/ verbatim — the workers
 * ride the standalone tree, the Pages export and the desktop package through the one public/ folder.
 */
import { build as esbuild } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The repository root (this script lives under scripts/).
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// The worker entries (the source-level contract: each file registers self.onmessage unconditionally).
const ENTRIES = [
  { Source: "src/lib/dupexam/hash-worker.worker.ts", Output: "hash.worker.js", Label: "the hash lane (quick/fast/full digests + byte verify)" },
  { Source: "src/lib/dupexam/gpu-worker.worker.ts", Output: "gpu.worker.js", Label: "the GPU accelerator lane (batched SHA-256 dispatches)" },
  { Source: "src/lib/dupexam/organizer.worker.ts", Output: "organizer.worker.js", Label: "the organizer fingerprint lane (head samples, magic, thumbnails)" },
];

// The output directory.
const OUT_DIR = path.join(ROOT, "public", "workers");

// The banner every generated worker carries (a generated-file marker: never edit by hand, the source of truth is the .ts entry).
const BANNER = "/* DupeXam generated worker bundle — built by scripts/build-workers.mjs from the typed source. Edit the .ts entry, never this file. */";

/** The shared build (imported by scripts/dev.mjs so a dev session serves the SAME self-contained assets the shipped app runs). Returns the failure count (0 = shippable). */
export async function build() {
  // Ensure the output directory exists.
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Bundle every entry as ONE self-contained ES module (no code-splitting, no imports left behind — a
  // module worker cannot resolve relative chunk imports, and the whole point is zero runtime dependency).
  let failures = 0;
  for (const entry of ENTRIES) {
    const sourcePath = path.join(ROOT, entry.Source);
    if (!fs.existsSync(sourcePath)) {
      console.error(`[build-workers] MISSING ENTRY: ${entry.Source}`);
      failures += 1;
      continue;
    }
    try {
      const result = await esbuild({
        entryPoints: [sourcePath],
        outfile: path.join(OUT_DIR, entry.Output),
        bundle: true,
        format: "esm",
        target: "es2022",
        platform: "browser",
        minify: true,
        legalComments: "none",
        banner: { js: BANNER },
        logLevel: "silent",
        write: true,
      });
      const warnings = result.warnings ?? [];
      if (warnings.length > 0) {
        for (const warning of warnings) {
          console.warn(`[build-workers] ${entry.Output}: ${warning.text}`);
        }
      }
      const size = fs.statSync(path.join(OUT_DIR, entry.Output)).size;
      console.log(`[build-workers] ${entry.Output} — ${size.toLocaleString()} bytes (${entry.Label})`);
    } catch (error) {
      console.error(`[build-workers] FAILED ${entry.Source}: ${error instanceof Error ? error.message : String(error)}`);
      failures += 1;
    }
  }

  // The self-containment proof gate: every output must exist, be non-trivial, and carry the worker's
  // message-pump registration — a bundle that dropped `self.onmessage` is exactly the mute-lane defect
  // this script exists to make impossible, so the gate fails the build instead of shipping silence.
  for (const entry of ENTRIES) {
    const outPath = path.join(OUT_DIR, entry.Output);
    if (!fs.existsSync(outPath)) {
      console.error(`[build-workers] GATE FAILED: ${entry.Output} was not produced`);
      failures += 1;
      continue;
    }
    const text = fs.readFileSync(outPath, "utf8");
    if (!text.includes("onmessage")) {
      console.error(`[build-workers] GATE FAILED: ${entry.Output} carries no message-pump registration (the mute-lane defect)`);
      failures += 1;
    }
    if (/(?:^|[\n;])\s*import\s/.test(text)) {
      console.error(`[build-workers] GATE FAILED: ${entry.Output} still carries unresolved imports (a module worker cannot resolve them)`);
      failures += 1;
    }
  }

  if (failures > 0) {
    console.error(`[build-workers] ${failures} failure(s) — the worker assets are NOT shippable`);
  } else {
    console.log(`[build-workers] all ${ENTRIES.length} worker assets verified (self-contained, registration present)`);
  }
  return failures;
}

// The CLI entry (the import.meta.url check keeps the shared build importable without side effects).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failures = await build();
  if (failures > 0) {
    process.exit(1);
  }
}
