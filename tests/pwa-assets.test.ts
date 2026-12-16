import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/** The PWA + SEO asset contracts — the files the build ships verbatim from public/: the service worker's cache stamp must track the package version (a stale cache name is the classic "old shell never invalidated" trap), the precache list must carry the manifest's own icons and both public routes, and the sitemap must list every real route. */

// The repository root (this file lives under tests/).
const ROOT = path.resolve(path.dirname(__filename), "..");

// The package manifest (the one editable version — every surface derives from it).
const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version: string };

// The service worker source (a plain static asset — read it as text and assert on its constants).
const sw = readFileSync(path.join(ROOT, "public", "sw.js"), "utf8");

// The sitemap and the robots file.
const sitemap = readFileSync(path.join(ROOT, "public", "sitemap.xml"), "utf8");
const robots = readFileSync(path.join(ROOT, "public", "robots.txt"), "utf8");

describe("the PWA cache stamp", () => {
  it("the service worker's cache name carries the package version", () => {
    // A release bump that forgets sw.js ships the old cache name — the previous shell stays cached forever. The gate fails the build the moment the two disagree.
    expect(sw).toContain(`const CACHE_NAME = "dupexam-v${pkg.version}";`);
  });

  it("the precache list carries the manifest icons and both public routes", () => {
    // The manifest declares android-chrome-192/512 as its only icons — an offline PWA launch without them loses the install icons; the workbench and the download hub are real routes the shell links from every page, and the footer QR renders on both.
    expect(sw).toContain("./ide/");
    expect(sw).toContain("./android-chrome-192x192.png");
    expect(sw).toContain("./android-chrome-512x512.png");
    expect(sw).toContain("./download/");
    expect(sw).toContain("./support/qr-code.png");
    expect(sw).toContain("./site.webmanifest");
  });
});

describe("the SEO files", () => {
  it("the sitemap lists every real public route", () => {
    // The three deployable surfaces: the landing page, the download hub and the workbench.
    expect(sitemap).toContain("https://hossambalaha.github.io/DupeXam/</loc>");
    expect(sitemap).toContain("https://hossambalaha.github.io/DupeXam/download/</loc>");
    expect(sitemap).toContain("https://hossambalaha.github.io/DupeXam/ide/</loc>");
  });

  it("the robots file allows crawling and points at the sitemap", () => {
    expect(robots).toContain("Allow: /");
    expect(robots).toContain("Sitemap: https://hossambalaha.github.io/DupeXam/sitemap.xml");
  });
});
