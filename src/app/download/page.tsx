import type { Metadata } from "next";
import Link from "next/link";
import { Apple, ChevronDown, Download, ExternalLink, Laptop, Monitor, RefreshCw, ShieldCheck, Terminal } from "lucide-react";
import packageJson from "../../../package.json";
import { SiteShell, SITE_LINKS } from "@/components/site/site-shell";

/**
 * The DESKTOP DOWNLOAD HUB — the public page for the Electron builds of DupeXam,
 * surface by surface: DYNAMIC RELEASE RESOLUTION
 * (the version this page serves is asked of the repository's latest published
 * release at render time, cached an hour through fetch revalidation — a newly
 * published release shows up here automatically, and when GitHub cannot be reached
 * the page falls back to the version of the app that rendered it and SAYS so —
 * never a wrong artifact name), the LIVE SHA-256 digests of the release's assets
 * rendered into the checksum table with an in-browser Verify button per artifact,
 * the per-OS install cards (artifacts + steps + commands + requirements), the
 * icon-phase table (the browser's generic download placeholder is browser
 * behavior, stated plainly), and the FAQ as native details/summary plus FAQPage
 * JSON-LD.
 */

export const metadata: Metadata = {
  title: "Download — desktop builds for Windows, macOS and Linux",
  description: "Portable executables and installers for Windows, macOS and Linux — the same DupeXam workbench as the browser, wrapped in an Electron window, with SHA-256 checksums published with every release.",
  // The basePath rides EVERY URL this page stamps (metadataBase resolves relative URLs against the site root — without the prefix the canonical read https://…/download/ while sitemap.xml declares …/DupeXam/download/, and the og:image 404ed for every share scraper).
  alternates: { canonical: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/download/` },
  // The page-level social card (without one, this page inherits the root layout's generic card whose url points at the landing page — a shared link to the download hub would preview the wrong surface).
  openGraph: { title: "Download DupeXam — desktop builds", description: "Portable executables and installers for Windows, macOS and Linux, with per-release SHA-256 checksums and an in-browser Verify button.", type: "website", siteName: "DupeXam", url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/download/`, images: [{ url: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/og-image.png`, width: 1200, height: 630, alt: "DupeXam — the local-first duplicate file workbench" }] },
  twitter: { card: "summary_large_image", title: "Download DupeXam — desktop builds", description: "Portable executables and installers for Windows, macOS and Linux, with per-release SHA-256 checksums.", images: [`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/og-image.png`] },
};

/** Revalidate the whole page hourly — the release lookup cadence. */
export const revalidate = 3600;

/** Where the artifacts and their checksum files are published. */
const RELEASES_URL = SITE_LINKS.Releases;

/** The GitHub API endpoint that answers the latest published release. */
const LATEST_RELEASE_API = "https://api.github.com/repos/HossamBalaha/DupeXam/releases/latest";

/** The version of the app that rendered this page — the OFFLINE fallback when GitHub cannot be reached (never a stale guess). */
const BUNDLED_VERSION: string = packageJson.version;

/** The resolved release: the version, the tag, where the answer came from (the honest source line) and the LIVE sha256 digests of the release's assets (GitHub computes and serves them per asset — the checksum table pins the actual verification values instead of pointing at prose). */
interface ResolvedRelease {
  /** Plain version number ("0.1.0") — builds every artifact name. */
  Version: string;
  /** The git tag the artifacts are attached to ("v0.1.0"). */
  Tag: string;
  /** True when the version came from the GitHub latest-release API; false when it is the bundled fallback. */
  FromGitHub: boolean;
  /** When the resolved release was published (ISO string, or null for the bundled fallback). */
  PublishedAt: string | null;
  /** Live sha256 digests per artifact NAME (GitHub's own asset.digest values). Empty for the bundled fallback. */
  Digests: Record<string, string>;
}

/** A loose semver-ish shape: 1..4 dot-separated numeric groups. */
const VERSION_RE = /^\d+(?:\.\d+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/;

/** Ask GitHub for the latest published release; null on any failure (offline, rate-limited, malformed) so the caller falls back. */
async function ResolveLatestRelease(): Promise<ResolvedRelease | null> {
  try {
    const response = await fetch(LATEST_RELEASE_API, { headers: { Accept: "application/vnd.github+json" }, next: { revalidate: 3600 }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as { tag_name?: unknown; published_at?: unknown; assets?: unknown };
    const tag = typeof data.tag_name === "string" ? data.tag_name.trim() : "";
    if (!tag) {
      return null;
    }
    const version = tag.startsWith("v") ? tag.slice(1) : tag;
    if (!VERSION_RE.test(version)) {
      return null;
    }
    const publishedAt = typeof data.published_at === "string" && data.published_at.length > 0 ? data.published_at : null;
    // The assets' OWN sha256 digests (GitHub computes and serves them per asset) — the table renders them directly so the page pins what a user should compare a download against.
    const digests: Record<string, string> = {};
    if (Array.isArray(data.assets)) {
      for (const asset of data.assets as { name?: unknown; digest?: unknown }[]) {
        const name = typeof asset.name === "string" ? asset.name : "";
        const digest = typeof asset.digest === "string" ? asset.digest : "";
        if (name && digest.startsWith("sha256:")) {
          digests[name] = digest.slice("sha256:".length);
        }
      }
    }
    return { Version: version, Tag: `v${version}`, FromGitHub: true, PublishedAt: publishedAt, Digests: digests };
  } catch {
    return null;
  }
}

/** One downloadable artifact: the exact file name plus a plain-language note. */
interface DownloadArtifact {
  /** The artifact file name. */
  File: string;
  /** The plain-language note. */
  Note: string;
}

/** One OS card: icon, subtitle, artifacts, install steps, shell commands and requirements. */
interface OsCard {
  /** The card id. */
  Id: string;
  /** The card icon. */
  Icon: typeof Monitor;
  /** The OS title. */
  Title: string;
  /** The arch subtitle. */
  Subtitle: string;
  /** The downloadable artifacts. */
  Artifacts: DownloadArtifact[];
  /** The install steps. */
  Steps: string[];
  /** The shell commands the platform needs. */
  Commands: string[];
  /** The system requirements. */
  Requirements: string[];
}

/** The three platform cards — artifact names follow the electron-builder templates in package.json exactly, templated on the RESOLVED release version. */
function BuildOsCards(version: string): OsCard[] {
  return [
    {
      Id: "windows",
      Icon: Monitor,
      Title: "Windows",
      Subtitle: "x64",
      Artifacts: [
        { File: `DupeXam-${version}-win-x64-Portable.exe`, Note: "Portable — a single file, no install; it keeps its settings in a data/ folder next to the exe" },
        { File: `DupeXam-${version}-win-x64-Setup.exe`, Note: "Setup — the assisted NSIS installer with a choose-your-directory advanced mode" },
      ],
      Steps: [
        "Setup: run the Setup exe. The assisted installer installs per-user, lets you choose the installation directory, and creates desktop and Start-menu shortcuts plus a run-after-install checkbox.",
        "Portable: launch the Portable exe directly. One file, nothing is installed — replace the file to upgrade; your settings stay in the data/ folder beside it.",
        "First launch: the build is unsigned, so SmartScreen shows its caution prompt. Choose More info, then Run anyway (portable) or Yes (installer) — after the checksum check below.",
      ],
      Commands: [],
      Requirements: ["Windows 10 or newer", "64-bit (x64)"],
    },
    {
      Id: "linux",
      Icon: Terminal,
      Title: "Linux",
      Subtitle: "x64",
      Artifacts: [
        { File: `DupeXam-${version}-linux-x64-Portable.AppImage`, Note: "Portable — the single-file AppImage" },
        { File: `DupeXam-${version}-linux-x64-Setup.deb`, Note: "Setup — the Debian/Ubuntu package" },
      ],
      Steps: [
        "AppImage: make the file executable, then run it (the commands below). Replace the file to upgrade.",
        "Debian/Ubuntu: install the Setup deb with apt — a newer Setup upgrades the installed package in place.",
        "First launch: Linux shows no OS prompt, but the AppImage and the deb are unsigned like every other artifact.",
      ],
      Commands: [`chmod +x DupeXam-${version}-linux-x64-Portable.AppImage\n./DupeXam-${version}-linux-x64-Portable.AppImage`, `sudo apt install ./DupeXam-${version}-linux-x64-Setup.deb`],
      Requirements: ["x64 with glibc 2.31 or newer", "Ubuntu 20.04 or newer (or an equivalent distribution)", "FUSE for the AppImage on older distributions (sudo apt install libfuse2)"],
    },
    {
      Id: "macos",
      Icon: Apple,
      Title: "macOS",
      Subtitle: "arm64 and x64",
      Artifacts: [
        { File: `DupeXam-${version}-mac-arm64-Portable.zip`, Note: "Portable — Apple Silicon — unzips a ready-to-run app" },
        { File: `DupeXam-${version}-mac-arm64-Setup.dmg`, Note: "Setup — Apple Silicon — the disk image with drag-to-Applications" },
        { File: `DupeXam-${version}-mac-x64-Portable.zip`, Note: "Portable — Intel — unzips a ready-to-run app" },
        { File: `DupeXam-${version}-mac-x64-Setup.dmg`, Note: "Setup — Intel — the disk image with drag-to-Applications" },
      ],
      Steps: [
        "Setup: open the Setup dmg and drag DupeXam into Applications. During an upgrade, Finder asks to Replace the older copy.",
        "Portable: unzip the Portable zip wherever you want and launch the app from there.",
        "First launch: the app is unsigned, so Gatekeeper blocks it. Right-click the app, choose Open, then Open again — or use System Settings ▸ Privacy & Security ▸ Open Anyway.",
      ],
      Commands: [],
      Requirements: ["macOS 11 Big Sur or newer", "Apple Silicon (arm64) or Intel (x64) — a build for each"],
    },
  ];
}

/** Every artifact of the release, in workflow order — the checksums table body. */
function BuildChecksumArtifacts(version: string): string[] {
  return [
    `DupeXam-${version}-win-x64-Portable.exe`,
    `DupeXam-${version}-win-x64-Setup.exe`,
    `DupeXam-${version}-linux-x64-Portable.AppImage`,
    `DupeXam-${version}-linux-x64-Setup.deb`,
    `DupeXam-${version}-mac-arm64-Portable.zip`,
    `DupeXam-${version}-mac-arm64-Setup.dmg`,
    `DupeXam-${version}-mac-x64-Portable.zip`,
    `DupeXam-${version}-mac-x64-Setup.dmg`,
  ];
}

/** The three verification commands, one per platform. */
function BuildVerifyCommands(version: string) {
  return [
    { Label: "Windows (PowerShell)", Command: `Get-FileHash DupeXam-${version}-win-x64-Setup.exe -Algorithm SHA256` },
    { Label: "macOS (Terminal)", Command: `shasum -a 256 DupeXam-${version}-mac-arm64-Setup.dmg` },
    { Label: "Linux", Command: `sha256sum DupeXam-${version}-linux-x64-Portable.AppImage` },
  ];
}

/** In-browser digest verification — the page is a SERVER component, so the Verify buttons ride this tiny vanilla script instead of a client component: one delegated click listener wires every row. Clicking streams the artifact with fetch + body getReader(), shows live progress (bytes vs Content-Length when the server sends one), hashes the accumulated bytes with crypto.subtle.digest("SHA-256", …), and compares the lowercase hex against the published digest. Results render inline next to the button: "Verified ✓" (green) / "Digest mismatch ✗" (red, computed hash on hover) / "Verification failed (network)" for fetch errors — the table itself never breaks. */
const VERIFY_WIRING_SNIPPET = `
(function () {
    if (window.__dupexamVerifyWired) return;
    window.__dupexamVerifyWired = true;

    function bytesLabel(n) {
        if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
        if (n >= 1024) return Math.round(n / 1024) + " KB";
        return n + " B";
    }

    function paint(slot, text, classes, title) {
        slot.textContent = text;
        slot.className = classes;
        if (title) slot.setAttribute("title", title);
        else slot.removeAttribute("title");
    }

    async function verifyArtifact(button) {
        var slot = document.getElementById(button.getAttribute("data-verify-out") || "");
        if (!slot) return;
        var expected = (button.getAttribute("data-verify-digest") || "").replace(/^sha256:/, "").toLowerCase();
        if (!expected) return;
        button.disabled = true;
        var idle = "font-mono text-[11px] text-muted-foreground";
        var good = "font-mono text-[11px] text-emerald-700 dark:text-emerald-400";
        var bad = "font-mono text-[11px] text-red-600 dark:text-red-400";
        paint(slot, "Verifying…", idle);
        try {
            var response = await fetch(button.getAttribute("data-verify-url") || "");
            if (!response.ok || !response.body) throw new Error("HTTP " + response.status);
            var total = parseInt(response.headers.get("Content-Length") || "0", 10) || 0;
            var reader = response.body.getReader();
            var chunks = [];
            var received = 0;
            for (;;) {
                var step = await reader.read();
                if (step.done) break;
                chunks.push(step.value);
                received += step.value.byteLength;
                paint(
                    slot,
                    total > 0
                        ? "Verifying… " + Math.min(99, Math.round((received * 100) / total)) + "%"
                        : "Verifying… " + bytesLabel(received),
                    idle
                );
            }
            var bytes = new Uint8Array(received);
            var offset = 0;
            for (var i = 0; i < chunks.length; i++) {
                bytes.set(chunks[i], offset);
                offset += chunks[i].byteLength;
            }
            var digest = await crypto.subtle.digest("SHA-256", bytes);
            var hex = Array.prototype.map.call(
                new Uint8Array(digest),
                function (byte) { return byte.toString(16).padStart(2, "0"); }
            ).join("");
            if (hex === expected) {
                paint(slot, "Verified ✓", good, "Computed SHA-256: " + hex);
            } else {
                paint(slot, "Digest mismatch ✗", bad, "Computed SHA-256: " + hex + " — published: " + expected);
            }
        } catch (error) {
            paint(slot, "Verification failed (network)", bad, String((error && error.message) || error));
        } finally {
            button.disabled = false;
        }
    }

    document.addEventListener("click", function (event) {
        var target = event.target;
        var button = target && target.closest ? target.closest("[data-verify-url]") : null;
        if (!button) return;
        event.preventDefault();
        verifyArtifact(button);
    });
})();
`;

/** The FAQ — rendered as native details/summary items AND as FAQPage JSON-LD below. */
const FAQ_ITEMS = [
  {
    "@type": "Question",
    name: "Is there a portable version?",
    acceptedAnswer: {
      "@type": "Answer",
      text: "Yes. Every platform ships a portable artifact next to its installer: a single-file .exe on Windows (its settings live in a data/ folder beside it), an AppImage on Linux, and a .zip with a ready-to-run app on macOS. Nothing is installed and nothing outside the folder you launch it from is touched — replace the file to upgrade.",
    },
  },
  {
    "@type": "Question",
    name: "Why does the download show a generic icon while it downloads?",
    acceptedAnswer: {
      "@type": "Answer",
      text: "Every browser paints its OWN placeholder for a file still in flight (a .part in Firefox, a .crdownload in Chrome/Edge) — an incomplete temp file carries no embedded icon, and no browser reads inside an unfinished executable. The moment the download completes, the operating system reads the DupeXam icon embedded at build time and the placeholder swaps for the real one. The icon-phase table on this page walks through every phase.",
    },
  },
  {
    "@type": "Question",
    name: "Are the builds signed?",
    acceptedAnswer: {
      "@type": "Answer",
      text: "No. The release binaries are not code-signed, so Windows SmartScreen and macOS Gatekeeper show their standard caution prompt on first launch — expected for unsigned builds, not a sign of corruption. Verify your download against the SHA-256 checksums published with each release, then open past the prompt: on Windows choose More info, then Run anyway; on macOS right-click the app and choose Open; on Linux make the AppImage executable with chmod +x.",
    },
  },
  {
    "@type": "Question",
    name: "How does this page know which version is latest?",
    acceptedAnswer: {
      "@type": "Answer",
      text: "The page asks the GitHub Releases API for the repository's latest published release when it renders, so the version badge, every artifact name, the checksum table and the verification commands follow the published release. On the statically exported GitHub Pages site the answer is captured at build time and refreshes with the site's next deploy (the self-hosted server build re-asks at most once an hour). If GitHub cannot be reached, the page falls back to the version of the build that served it and labels that clearly, so it never lists artifact names that do not exist.",
    },
  },
];

/** Human "released <…>" note for the hero badge (null → no note). */
function ReleasedLabel(release: ResolvedRelease): string | null {
  if (!release.PublishedAt) {
    return null;
  }
  try {
    return new Date(release.PublishedAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return null;
  }
}

/** The icon-phase table rows (the browser-placeholder story, phase by phase). */
const ICON_PHASE_ROWS = [
  { Phase: "While it downloads", Shows: "The browser's own placeholder — a generic file/download glyph in Firefox, Chrome, Edge and Safari alike; not the DupeXam icon", Why: "The in-flight file is an incomplete temp file (.part in Firefox, .crdownload in Chrome/Edge) — it carries no embedded icon yet, and no browser reads inside an unfinished executable to look for one" },
  { Phase: "The moment it completes", Shows: "The real DupeXam icon — the same mark as the installed app, its window, the taskbar entry and the shortcuts", Why: "The finished .exe / .dmg / .AppImage is a complete file, so the operating system's icon service reads the icon electron-builder embedded at build time — the placeholder is swapped for the real one automatically" },
  { Phase: "If it stays generic after", Shows: "An icon-association quirk of that machine's file explorer — the file itself is still the artifact", Why: "How the OS paints a file says nothing about its contents: the SHA-256 checksum below proves the file is the one CI built, regardless of what the icon looks like" },
];

export default async function DownloadPage() {
  // The resolved release — GitHub's latest, or the bundled fallback.
  const release = await ResolveLatestRelease();
  const resolved: ResolvedRelease = release ?? { Version: BUNDLED_VERSION, Tag: `v${BUNDLED_VERSION}`, FromGitHub: false, PublishedAt: null, Digests: {} };
  const osCards = BuildOsCards(resolved.Version);
  const checksumArtifacts = BuildChecksumArtifacts(resolved.Version);
  const verifyCommands = BuildVerifyCommands(resolved.Version);
  const released = ReleasedLabel(resolved);
  // The direct-download URL of one release artifact.
  // The direct artifact URL — but only when the release is LIVE. The bundled fallback (GitHub unreachable) must never fabricate per-artifact download URLs: they 404 until a release exists, so the buttons carry the user to the releases page, where the real list answers.
  const artifactHref = (file: string) => (resolved.FromGitHub ? `${RELEASES_URL}/download/${resolved.Tag}/${file}` : RELEASES_URL);
  return (
    <SiteShell active="/download/">
      {/* ── Hero: the promise + the releases button ─────────── */}
      <section aria-label="DupeXam desktop download" className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
            <Download className="size-3.5" aria-hidden="true" />
            v{resolved.Version} — Windows, macOS and Linux{released ? ` · released ${released}` : ""}
          </span>
          {/* The honest source line: where this version number came from — the live GitHub answer, or this build's own version because GitHub was unreachable. */}
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] text-muted-foreground">
            <RefreshCw className="size-3" aria-hidden="true" />
            {resolved.FromGitHub ? (
              <>This is the latest published release as resolved from GitHub (the static site captures it at build time and re-resolves on every deploy; the self-hosted server build re-asks hourly). A newer release appears here automatically.</>
            ) : (
              <>
                GitHub could not be reached from this server, so this page lists the version it was built with — the{" "}
                <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
                  Releases page
                </a>{" "}
                always carries the true latest.
              </>
            )}
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">DupeXam on your desktop</h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
            The same workbench as the browser tab, wrapped in an Electron window: full folder grants through the native
            file dialogs, recoverable move dispositions, the OS trash on the desktop path, and the audit log — with no
            browser needed. Every release publishes portable executables and system installers built from the release
            tag by GitHub Actions, with SHA-256 checksums alongside.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer" aria-label="Get the latest release on the GitHub Releases page" className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700">
              <Download className="size-4" aria-hidden="true" />
              Get the latest release
            </a>
            <Link href="/ide/" aria-label="Open the workbench in your browser instead" className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent">
              Open the workbench in the browser
            </Link>
          </div>
        </div>
      </section>

      {/* ── The three OS cards ───────────────────────────────── */}
      <section aria-label="Downloads by operating system" className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
          <h2 className="text-2xl font-bold tracking-tight">Pick your platform</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            The desktop app wraps the same workbench in an Electron window, so the requirements below follow the runtime.
            Every download button links straight to the matching artifact on the {resolved.Tag} release — a portable build
            you just run, and a setup one that installs (macOS ships both for Apple Silicon and Intel).
          </p>
          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
            {osCards.map((os) => (
              <div key={os.Id} className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5">
                {/* Card header: icon, OS name, arch badge. */}
                <div className="flex items-center gap-2.5">
                  <os.Icon className="size-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <h3 className="text-[15px] font-semibold">{os.Title}</h3>
                  <span className="ml-auto rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{os.Subtitle}</span>
                </div>
                {/* The download buttons — one per artifact, linking straight to the release asset. */}
                <ul className="flex flex-col gap-2">
                  {os.Artifacts.map((artifact, index) => (
                    <li key={artifact.File}>
                      <a href={artifactHref(artifact.File)} aria-label={`Download ${artifact.File} from the ${resolved.Tag} release`} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${index === 0 ? "border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20" : "border-border/60 bg-muted/30 hover:bg-muted/60"}`}>
                        <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${index === 0 ? "bg-emerald-600 text-white" : "border border-border/60 bg-background text-muted-foreground"}`} aria-hidden="true">
                          <Download className="size-3.5" />
                        </span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className={`break-all font-mono text-[12px] font-semibold ${index === 0 ? "text-emerald-700 dark:text-emerald-400" : ""}`}>{artifact.File}</span>
                          <span className="text-[11px] text-muted-foreground">{artifact.Note}</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
                {/* Installation steps as an ordered list. */}
                <div className="flex flex-col gap-2">
                  <h4 className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Installation</h4>
                  <ol className="list-outside list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-muted-foreground">
                    {os.Steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
                {/* Shell commands where the platform needs them (Linux). */}
                {os.Commands.length > 0 && (
                  <div className="flex flex-col gap-2" aria-label={`Terminal commands for ${os.Title}`}>
                    {os.Commands.map((command) => (
                      <pre key={command} className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed">
                        {command}
                      </pre>
                    ))}
                  </div>
                )}
                {/* System requirements. */}
                <div className="flex flex-col gap-2 border-t border-border/40 pt-3">
                  <h4 className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">System requirements</h4>
                  <ul className="list-outside list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-muted-foreground">
                    {os.Requirements.map((requirement) => (
                      <li key={requirement}>{requirement}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Checksums: what ships, how to verify ────────────── */}
      <section aria-label="SHA-256 checksums and verification" className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            Verify what you downloaded
          </span>
          <h2 className="mt-3 text-2xl font-bold tracking-tight">Checksums with every release</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Every release ships a <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">checksums-&lt;platform&gt;.txt</code> file
            published alongside the artifacts on the{" "}
            <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer" aria-label="DupeXam releases on GitHub" className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
              GitHub Releases page <ExternalLink className="inline size-3 align-baseline" aria-hidden="true" />
            </a>{" "}
            — the SHA-256 hash of each artifact exactly as CI produced it. Hash your download, compare it to the matching
            line, and a match proves your copy is bit-identical to the build.
          </p>
          {/* The artifact table — every name wraps, so it never overflows; the container scrolls sideways on narrow screens instead of stretching the page. */}
          <div className="mt-6 overflow-x-auto rounded-2xl border border-border/60 bg-card">
            <table className="w-full min-w-[36rem] border-collapse text-left">
              <caption className="sr-only">Desktop artifacts and where their SHA-256 checksums are published</caption>
              <thead>
                <tr className="border-b border-border/60 bg-muted/40">
                  <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Artifact</th>
                  <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">SHA-256</th>
                  <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Verify</th>
                </tr>
              </thead>
              <tbody>
                {checksumArtifacts.map((artifact, index) => {
                  // The published digest for this artifact — empty for the bundled fallback (no digests at all) or an asset GitHub has not stamped yet.
                  const digest = resolved.Digests[artifact] ?? "";
                  return (
                    <tr key={artifact} className="border-b border-border/40 last:border-b-0">
                      <td className="break-all px-4 py-2 font-mono text-[12px]">{artifact}</td>
                      <td className="break-all px-4 py-2 font-mono text-[12px] text-muted-foreground">{digest || "published with each release"}</td>
                      <td className="whitespace-nowrap px-4 py-2">
                        {/* In-browser digest check — the button is plain HTML; the wiring script below the table owns the click. No digest → disabled with the explanatory title. */}
                        <span className="inline-flex items-center gap-2">
                          <button type="button" data-verify-url={artifactHref(artifact)} data-verify-digest={digest} data-verify-out={`verify-result-${index}`} disabled={!digest} title={digest ? "Stream this artifact and compare its SHA-256 against the published digest, right here in the browser" : "No digest published for this asset"} className="min-h-11 rounded-lg border border-border/60 bg-muted/40 px-4 py-2 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50">
                            Verify
                          </button>
                          {/* The inline result slot the wiring script fills in (Verified ✓ / Digest mismatch ✗ / live progress). */}
                          <span id={`verify-result-${index}`} aria-live="polite" className="font-mono text-[11px] text-muted-foreground" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {/* The verification wiring — a plain script element so the page stays a server component. */}
          <script dangerouslySetInnerHTML={{ __html: VERIFY_WIRING_SNIPPET }} />
          {/* The verification command per platform. */}
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {verifyCommands.map((item) => (
              <div key={item.Label} className="flex flex-col gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">{item.Label}</span>
                <pre className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed">{item.Command}</pre>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── The icon you see while it downloads ─────────────── */}
      <section aria-label="The download icon, phase by phase" className="border-b border-border/60">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
          <h2 className="text-2xl font-bold tracking-tight">The icon you see while it downloads</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Every desktop artifact carries the DupeXam mark — electron-builder embeds the converted icon in both the app
            <code className="mx-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">exe</code> and the NSIS installer (and the macOS app bundle and the Linux AppImage carry their platform equivalents) —
            but the browser paints its OWN icon for a download while the file is still in flight. That placeholder is a
            browser behavior every download from every site shares, not a packaging defect. What to expect, phase by phase:
          </p>
          <div className="mt-6 overflow-x-auto rounded-2xl border border-border/60 bg-card">
            <table className="w-full min-w-[36rem] border-collapse text-left">
              <caption className="sr-only">The icon the download shows, phase by phase, and why it looks that way</caption>
              <thead>
                <tr className="border-b border-border/60 bg-muted/40">
                  <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Phase</th>
                  <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">What the download shows</th>
                  <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Why it looks that way</th>
                </tr>
              </thead>
              <tbody>
                {ICON_PHASE_ROWS.map((row) => (
                  <tr key={row.Phase} className="border-b border-border/40 last:border-b-0">
                    <td className="px-4 py-2.5 text-[13px] font-semibold">{row.Phase}</td>
                    <td className="px-4 py-2.5 text-[13px] leading-relaxed text-muted-foreground">{row.Shows}</td>
                    <td className="px-4 py-2.5 text-[13px] leading-relaxed text-muted-foreground">{row.Why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-[13px] leading-relaxed text-emerald-800 dark:text-emerald-300">
            <strong>The generic icon while downloading is expected.</strong> No in-progress download can show the DupeXam
            icon — the icon is embedded inside the file the browser has not finished writing yet. Let the download finish
            and the DupeXam icon appears, exactly as it does on the installed application. Verify against the release
            checksum before the first run either way — the checksum, never the icon, is the proof.
          </p>
        </div>
      </section>

      {/* ── FAQ + closing CTA ───────────────────────────────── */}
      <section aria-label="Download FAQ and next steps" className="bg-muted/30">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
          <h2 className="text-2xl font-bold tracking-tight">Before you download</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">The four questions every desktop visitor asks — answered honestly.</p>
          {/* Native details/summary accordions — no client JS needed. */}
          <div className="mt-6 flex flex-col gap-3">
            {FAQ_ITEMS.map((faq) => (
              <details key={faq.name} className="group rounded-2xl border border-border/60 bg-card p-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[14px] font-semibold [&::-webkit-details-marker]:hidden" aria-label={`Frequently asked question: ${faq.name}`}>
                  {faq.name}
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">{faq.acceptedAnswer.text}</p>
              </details>
            ))}
          </div>
          {/* The closing CTA. */}
          <div className="mt-10 flex flex-col items-center gap-4 text-center">
            <h3 className="text-xl font-bold tracking-tight">Same workbench, one window</h3>
            <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
              Grab the build for your machine — or keep reading what DupeXam does with the duplicates it finds, from
              multi-stage checksums to recoverable dispositions.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer" aria-label="Get the latest release on the GitHub Releases page" className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700">
                <Download className="size-4" aria-hidden="true" />
                Get the latest release
              </a>
              <Link href="/ide/" aria-label="Open the workbench in the browser" className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent">
                Open the workbench
              </Link>
            </div>
          </div>
          {/* The closing strip. */}
          <div className="mt-8 flex flex-wrap justify-center gap-3 text-[12px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Laptop className="size-3.5 shrink-0" aria-hidden="true" />
              The desktop build needs no install prerequisites — the installer bundles everything it runs.
            </span>
            <span>DupeXam v{resolved.Version} · MIT License</span>
            <a href={SITE_LINKS.Author} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">The author</a>
          </div>
        </div>
      </section>

      {/* ── Structured data: the download FAQ + the breadcrumb trail ───────────────── */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ_ITEMS }) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "DupeXam", item: "https://hossambalaha.github.io/DupeXam/" }, { "@type": "ListItem", position: 2, name: "Download", item: "https://hossambalaha.github.io/DupeXam/download/" }] }) }} />
    </SiteShell>
  );
}
