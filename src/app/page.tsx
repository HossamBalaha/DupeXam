import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Copy, Download, FileSearch, FolderSearch, HardDriveDownload, Lock, MonitorSmartphone, Recycle, Scale, ShieldCheck, Sparkles, Star } from "lucide-react";
import { SiteShell, SITE_LINKS } from "@/components/site/site-shell";
import packageJson from "../../package.json";

/**
 * The PUBLIC LANDING PAGE — the marketing front door of DupeXam: the hero with the three CTAs (open the workbench, take the tour,
 * download the desktop build — the download path leads to /download/), the three-step "how a scan runs" strip with miniature visuals, the six
 * feature pillars, the pipeline strip, the paths into the product, and the closing CTA.
 * The workbench itself lives at /ide/; the desktop builds land on GitHub Releases with
 * SHA-256 checksums.
 */

export const metadata: Metadata = {
  // ABSOLUTE: the root layout's %s · DupeXam template appends to a plain child title — the fully-branded landing title rendered as "…workbench · DupeXam" (the brand twice) in tabs and SERPs.
  title: { absolute: "DupeXam — the local-first duplicate file workbench" },
  description: "DupeXam finds duplicate files with a five-stage SHA-256 pipeline, marks one keeper per group with 21 selection strategies, and moves, trashes or deletes the rest with recovery manifests and a full audit log — entirely in your browser or as a desktop app. No uploads, no accounts.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "DupeXam — the local-first duplicate file workbench",
    description: "Five-stage checksum verification, 21 keeper strategies, recoverable dispositions and audit logging — entirely on your machine.",
    type: "website",
    // The explicit images (a page-level openGraph object REPLACES the root layout's — the hero page, the most-shared URL, was the only public page with no og:image card while /download/ inherited the layout's). The url + siteName ride along for the same reason: a replaced object drops every field it does not re-declare.
    url: "/",
    siteName: "DupeXam",
    images: [{ url: "./og-image.png", width: 1200, height: 630, alt: "DupeXam — the local-first duplicate file workbench" }],
  },
  // The Twitter card rides the same fields the OpenGraph object carries — the hero page is the most-shared URL, so it names the product (not the generic root card the client routes inherit).
  twitter: {
    card: "summary_large_image",
    title: "DupeXam — the local-first duplicate file workbench",
    description: "Five-stage checksum verification, 21 keeper strategies, recoverable dispositions and audit logging — entirely on your machine.",
    images: ["./og-image.png"],
  },
};

/** The six pillars — the feature grid under the hero. */
const PILLARS = [
  { icon: Copy, title: "Five-stage detection", body: "Size grouping, a size-salted head+middle+tail quick checksum, an optional full-file xxHash64 fast tier, full SHA-256 and optional byte-by-byte verification — a pipeline built to never report a false pair." },
  { icon: Scale, title: "21 keeper strategies", body: "Keep the oldest, the newest, the canonical name, one per folder, one per root, the least nested — preview the exact selection per group, pin a keeper, then act. Every strategy carries a one-click illustrated explanation." },
  { icon: Recycle, title: "Recoverable dispositions", body: "Move writes a checksum-validated recovery manifest next to the files (and a second copy to IndexedDB); restore re-grants the trees and puts every entry back at its exact original path. Trash and delete carry dry-run previews and typed confirmations." },
  { icon: Lock, title: "Local-first privacy", body: "Your folders are read through the browser's File System Access API or directory input — nothing is uploaded, no server component, no database, no telemetry." },
  { icon: HardDriveDownload, title: "Audit everything", body: "Every operation lands in an IndexedDB audit trail with counts, destinations and timestamps; the log panel exports TXT, CSV and JSON; every move writes a human and a machine manifest." },
  { icon: MonitorSmartphone, title: "Browser or desktop", body: "The same workbench in a tab — or as a desktop window for Windows, macOS and Linux through the Electron builds, with the OS trash on the desktop path and SHA-256 checksums on every release." },
] as const;

export default function LandingPage() {
  // The version badge reads package.json (the one editable place — the footer and the about dialog derive from the same source).
  const version: string = packageJson.version;
  return (
    <SiteShell active="/">
      {/* ── Hero ──────────────────────────────────────────── */}
      <section className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-14 lg:py-20">
          <div className="flex max-w-2xl flex-col gap-5">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
              <Sparkles className="size-3.5" aria-hidden="true" />
              v{version} — free and open source
            </span>
            <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
              The duplicate file workbench that runs
              <span className="text-emerald-700 dark:text-emerald-400"> entirely on your machine</span>
            </h1>
            <p className="max-w-xl text-[15px] leading-relaxed text-muted-foreground">
              DupeXam scans real folders, verifies duplicates with a multi-stage SHA-256 pipeline, scores fuzzy
              near-matches — perceptually for images — and moves, trashes, or deletes the copies with a
              checksum-validated recovery manifest and a full audit log. No uploads. No accounts. Nothing leaves the machine.
            </p>
            {/* The three hero CTAs (the front-door contract: open the app, take the tour, reach the download hub). */}
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/ide/" className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700">
                <FolderSearch className="size-4" aria-hidden="true" />
                Open the workbench — free, in your browser
              </Link>
              <Link href="/ide/?tour=1" className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent">
                <Star className="size-4" aria-hidden="true" />
                Take the 2-minute tour
              </Link>
              <Link href="/download/" className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent">
                <Download className="size-4" aria-hidden="true" />
                Download the desktop build
                <span className="hidden text-[11px] font-normal text-muted-foreground lg:inline">Windows · macOS · Linux, checksums included</span>
              </Link>
            </div>
            <p className="text-[12px] text-muted-foreground">
              Prefer a window?{" "}
              <Link href="/download/" className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
                The download hub
              </Link>{" "}
              carries the installers, the per-platform install steps and every SHA-256 checksum.
            </p>
            <p className="text-[12px] text-muted-foreground">
              Runs in Chromium browsers with full folder grants; Firefox and Safari scan through the directory
              input with export-based dispositions.
            </p>
          </div>
        </div>
      </section>

      {/* ── The three-step "how it works" strip (each step shows the surface it describes). ── */}
      <section aria-label="How DupeXam works" className="border-b border-border/60">
        <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-12 md:grid-cols-3">
          {[
            {
              step: "1",
              title: "Grant a folder",
              body: "Point the workbench at a real folder — a photo library, a project tree, a backup drive. Nothing is uploaded; the browser hands DupeXam a read handle and the sidebar lists the root.",
              visual: (
                <div className="flex flex-col gap-1 rounded-lg border border-border/50 bg-muted/30 p-2 font-mono text-[9.5px] text-muted-foreground" aria-hidden="true">
                  <span className="text-foreground">▾ Photo Library</span>
                  <span className="pl-3">2024/IMG_0001.jpg</span>
                  <span className="pl-3">2024/IMG_0001 (1).jpg</span>
                  <span className="pl-3">Exports/final.png</span>
                  <span>▸ Project backups</span>
                </div>
              ),
            },
            {
              step: "2",
              title: "Scan and verify",
              body: "The five-stage pipeline buckets by size, samples head/middle/tail, then confirms with full SHA-256 — and optionally byte-compares every pair. Similar files score 0-100 with a perceptual pass for images.",
              visual: (
                <div className="flex flex-col gap-1.5 rounded-lg border border-border/50 bg-muted/30 p-2" aria-hidden="true">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-semibold text-white">Scan</span>
                    <span className="ml-auto rounded-full border border-border/50 bg-background px-1.5 py-0.5 text-[9px] tabular-nums">1,204 files</span>
                  </div>
                  <div className="flex flex-col gap-0.5 font-mono text-[9.5px] text-muted-foreground">
                    <span>quick hash ······ 96 colliding</span>
                    <span className="text-emerald-700 dark:text-emerald-400">SHA-256 ✓ 61 exact groups</span>
                  </div>
                </div>
              ),
            },
            {
              step: "3",
              title: "Pick, act, recover",
              body: "Choose one of the 21 keeper strategies, preview the keeper per group, then move (recoverable through the manifest), trash, or delete with a typed confirmation — everything lands in the audit log.",
              visual: (
                <div className="flex flex-col gap-1.5 rounded-lg border border-border/50 bg-muted/30 p-2" aria-hidden="true">
                  <span className="w-fit rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-medium text-emerald-700 dark:text-emerald-400">★ keep newest — 58 would go</span>
                  <span className="w-fit rounded-full border border-border/50 bg-background px-2 py-0.5 text-[9px] text-muted-foreground">move → OP-….recovery manifest</span>
                  <span className="w-fit rounded-full border border-border/50 bg-background px-2 py-0.5 text-[9px] text-muted-foreground">audit: IndexedDB + TXT/CSV/JSON</span>
                </div>
              ),
            },
          ].map((s) => (
            <div key={s.step} className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
              <span className="flex size-8 items-center justify-center rounded-full bg-emerald-600/10 text-sm font-bold text-emerald-700 dark:text-emerald-400" aria-hidden="true">
                {s.step}
              </span>
              <h3 className="text-[15px] font-semibold">{s.title}</h3>
              <p className="text-[13px] leading-relaxed text-muted-foreground">{s.body}</p>
              {s.visual}
            </div>
          ))}
        </div>
      </section>

      {/* ── The feature pillars ───────────────────────────── */}
      <section aria-label="What DupeXam does" className="border-b border-border/60 bg-muted/20">
        <div className="mx-auto w-full max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-bold tracking-tight">One workbench, the whole cleanup</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Everything a duplicate cleanup needs between <em>find</em> and <em>done</em>, without sending your
            files to someone else&apos;s computer.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PILLARS.map((pillar) => (
              <div key={pillar.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                <pillar.icon className="size-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <h3 className="text-[15px] font-semibold">{pillar.title}</h3>
                <p className="text-[13px] leading-relaxed text-muted-foreground">{pillar.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── The pipeline strip ─────────────────────────────── */}
      <section aria-label="How the detection pipeline works" className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-bold tracking-tight">How a scan runs</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">Five stages, one shared worker pool — each stage narrows the next one&apos;s work.</p>
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {[
              { step: "1", title: "Enumerate", body: "The granted trees walk with size, extension, include/exclude and hidden filters applied at the directory level — the enumerated tree persists as a resumable checkpoint." },
              { step: "2", title: "Quick hash", body: "A size-salted head+middle+tail 64 KB checksum (SHA-256 or xxHash64) buckets the candidates in one worker pool — largest files first." },
              { step: "3", title: "Full SHA-256", body: "Only colliding candidates hash fully — the optional xxHash64 fast tier filters them again first; native crypto under the cap, WASM-streamed above it." },
              { step: "4", title: "Group", body: "Identical digests form exact groups; optional byte verification splices any mismatch out; similar variants cluster transitively." },
              { step: "5", title: "Act", body: "Pick a strategy, preview the keepers, then move with a recovery manifest (dry-run first if you like), trash to the OS trash, or delete with a typed confirmation." },
            ].map((entry) => (
              <div key={entry.step} className="flex flex-col gap-2">
                <span className="inline-flex size-7 items-center justify-center rounded-full bg-emerald-600/10 text-[12px] font-bold text-emerald-700 dark:text-emerald-400">{entry.step}</span>
                <h3 className="text-sm font-semibold">{entry.title}</h3>
                <p className="text-[12px] leading-relaxed text-muted-foreground">{entry.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── The paths into the product ────────────────────── */}
      <section aria-label="Explore DupeXam" className="border-b border-border/60">
        <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-14 md:grid-cols-2 lg:grid-cols-4">
          {[
            { href: "/download/", icon: Download, title: "Desktop downloads", body: "The installers for Windows, macOS and Linux, with install steps and SHA-256 checksums." },
            { href: "/ide/?tour=1", icon: Star, title: "The guided tour", body: "The two-minute walkthrough of the menubar, the scan sidebar and the results table." },
            { href: "https://dupexam.readthedocs.io/", icon: FileSearch, title: "Documentation", body: "The guides: onboarding, scanning, results, strategies, dispositions and recovery.", external: true },
            { href: `${SITE_LINKS.Repo}/security/policy`, icon: ShieldCheck, title: "Local-first privacy", body: "Exactly what stays on the machine and what the desktop build can touch.", external: true },
          ].map((card) => (
            card.external ? (
              <a key={card.href} href={card.href} target="_blank" rel="noopener noreferrer" className="group flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/[0.04]">
                <card.icon className="size-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <h3 className="text-[15px] font-semibold group-hover:text-emerald-700 dark:group-hover:text-emerald-400">{card.title}</h3>
                <p className="text-[13px] leading-relaxed text-muted-foreground">{card.body}</p>
              </a>
            ) : (
              <Link key={card.href} href={card.href} className="group flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/[0.04]">
                <card.icon className="size-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <h3 className="text-[15px] font-semibold group-hover:text-emerald-700 dark:group-hover:text-emerald-400">{card.title}</h3>
                <p className="text-[13px] leading-relaxed text-muted-foreground">{card.body}</p>
              </Link>
            )
          ))}
        </div>
      </section>

      {/* ── The closing strip ──────────────────────────────── */}
      <section aria-label="Get started" className="bg-muted/30">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-4 px-4 py-16 text-center">
          <h2 className="text-2xl font-bold tracking-tight">Start with one folder</h2>
          <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
            Grant a folder, press Scan, review the duplicate groups, and pick a keeper strategy. The workbench
            stays on your machine the whole time — the same engine runs in the browser tab and in the desktop
            window.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/ide/" className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700">
              Open the workbench <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            <Link href="/download/" className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent">
              <Download className="size-4" aria-hidden="true" />
              Desktop downloads
            </Link>
          </div>
        </div>
    </section>
      {/* The author + site structured-data pair (E-E-A-T: the Person card names the author's sameAs profiles; the WebSite card carries the in-SERP search action pointing at the docs site's search). */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "Person", name: "Hossam Magdy Balaha", url: "https://hossambalaha.github.io/", email: "mailto:h3ossam@gmail.com", jobTitle: "AI researcher and senior full-stack / cross-platform engineer", sameAs: ["https://github.com/HossamBalaha", "https://scholar.google.com/citations?user=S_EDE0QAAAAJ", "https://orcid.org/0000-0002-0686-4411", "https://www.linkedin.com/in/hossam-magdy-balaha"] }) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "WebSite", name: "DupeXam", url: "https://hossambalaha.github.io/DupeXam/", inLanguage: "en", publisher: { "@type": "Person", name: "Hossam Magdy Balaha", url: "https://hossambalaha.github.io/" }, potentialAction: { "@type": "SearchAction", target: { "@type": "EntryPoint", urlTemplate: "https://dupexam.readthedocs.io/en/latest/search.html?q={search_term_string}" }, "query-input": "required name=search_term_string" } }) }} />
  </SiteShell>
  );
}
