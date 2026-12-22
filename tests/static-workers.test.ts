/** The shipped-worker contract suite — the static self-contained lane assets the workbench loads at runtime, pinned at the source level AND at the asset level.
 *
 * The backstory this suite exists to prevent: the bundler's `new Worker(new URL("./x.worker.ts", import.meta.url), { type: "module" })` rewrite boots a CLASSIC worker whose chunk-registration runtime walks a document.createElement path that does not exist inside a worker — every lane booted MUTE in the shipped build (zero answers, zero errors, proven live against the built app): the GPU handshake burned its 15 s timeout, the hash quick stage wedged for minutes, and the organizer's 20-second silence watchdog carried every content pass on the main thread. The fix serves each worker as ONE pre-built self-contained ES module under public/workers/ (built by scripts/build-workers.mjs), constructed directly by URL.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

// The repository root (this file lives under tests/).
const ROOT = path.resolve(path.dirname(__filename), "..");

// The three worker assets the app loads at runtime.
const WORKER_ASSETS = [
  { File: "hash.worker.js", Source: "src/lib/dupexam/hash-worker.worker.ts" },
  { File: "gpu.worker.js", Source: "src/lib/dupexam/gpu-worker.worker.ts" },
  { File: "organizer.worker.js", Source: "src/lib/dupexam/organizer.worker.ts" },
] as const;

describe("the static worker assets", () => {
  it.each(WORKER_ASSETS)("public/workers/$File exists, is non-trivial, and carries its message pump", (asset) => {
    const assetPath = path.join(ROOT, "public", "workers", asset.File);
    expect(existsSync(assetPath), `the asset ${asset.File} must exist — run node scripts/build-workers.mjs`).toBe(true);
    const text = readFileSync(assetPath, "utf8");
    // Non-trivial (a real bundle, not a stub).
    expect(text.length).toBeGreaterThan(1000);
    // The message pump — the mute-lane defect is exactly a bundle without it.
    expect(text).toContain("onmessage");
    // Self-contained: no unresolved imports (a module worker cannot resolve them).
    expect(text).not.toMatch(/(?:^|[\n;])\s*import\s/);
    // The generated-file marker (the banner names the source of truth).
    expect(text).toContain("build-workers.mjs");
  });

  it("the build script gates its own output (the self-containment proof must run in the build, not only here)", () => {
    const script = readFileSync(path.join(ROOT, "scripts", "build-workers.mjs"), "utf8");
    // The gate must check the registration and the unresolved imports.
    expect(script).toContain("onmessage");
    expect(script).toContain("import");
    // The gate must be able to FAIL the build.
    expect(script).toContain("process.exit(1)");
  });

  it("the worker constructors load the static assets (never the bundler-rewritten URL)", () => {
    // The comment-stripped sources (the headers DOCUMENT the abandoned pattern in prose — the assertions target CODE, not the story).
    const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const factory = stripComments(readFileSync(path.join(ROOT, "src/lib/dupexam/hash-worker.ts"), "utf8"));
    expect(factory).toContain("/workers/hash.worker.js");
    expect(factory).toContain("/workers/gpu.worker.js");
    // The mute-lane trap: the bundler-rewrite form must NOT come back.
    expect(factory).not.toContain("new Worker(new URL(");
    const pool = stripComments(readFileSync(path.join(ROOT, "src/lib/dupexam/organizer-pool.ts"), "utf8"));
    expect(pool).toContain("/workers/organizer.worker.js");
    expect(pool).not.toContain("new Worker(new URL(");
  });

  it("the build chain builds the workers before every next build", () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
    expect(pkg.scripts.build).toContain("build-workers.mjs");
    expect(pkg.scripts.build.indexOf("build-workers.mjs")).toBeLessThan(pkg.scripts.build.indexOf("next build"));
    // The Pages export path (the static site serves public/ verbatim — a lane that skips the worker build ships missing lanes).
    const pages = readFileSync(path.join(ROOT, ".github", "workflows", "pages.yml"), "utf8");
    expect(pages).toContain("build-workers.mjs");
  });
});

describe("the styled tooltip layer", () => {
  it("is mounted in both shells (the workbench and the public site)", () => {
    const ide = readFileSync(path.join(ROOT, "src", "app", "ide", "page.tsx"), "utf8");
    expect(ide).toContain("StyledTooltips");
    const shell = readFileSync(path.join(ROOT, "src", "components", "site", "site-shell.tsx"), "utf8");
    expect(shell).toContain("StyledTooltips");
  });

  it("honors the hint-tooltips setting from one place and is click-inert", () => {
    const layer = readFileSync(path.join(ROOT, "src", "components", "dupexam", "styled-tooltips.tsx"), "utf8");
    // The setting gate (the same dataset flag the menubar Hint wrapper reads).
    expect(layer).toContain('dataset.hints !== "off"');
    // The click-inert card (a tooltip may never eat the outside click that should dismiss a dialog).
    expect(layer).toContain("pointer-events-none");
    // The dismissal paths (Escape + scroll + leave).
    expect(layer).toContain("Escape");
    expect(layer).toContain("scroll");
    expect(layer).toContain("pointerout");
  });
});

describe("the honest read-failure reasons", () => {
  it("a DOMException with an empty message names its class instead of the no-reason placeholder", async () => {
    const { DescribeReadError } = await import("@/lib/dupexam/organizer-fingerprint");
    // The empty-message DOMException (the exact class that produced "(no reason was reported for this failure)" boards).
    const bare = new DOMException("", "NotReadableError");
    expect(DescribeReadError(bare)).toContain("NotReadableError");
    expect(DescribeReadError(bare).trim().length).toBeGreaterThan("NotReadableError".length);
    // A named + messaged exception composes both.
    expect(DescribeReadError(new Error("locked file"))).toContain("locked file");
    // A bare string still lands as text, never empty.
    expect(DescribeReadError("raw refusal").length).toBeGreaterThan(0);
  });
});
