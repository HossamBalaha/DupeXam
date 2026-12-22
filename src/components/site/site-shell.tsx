"use client";

/** SiteShell — the shared chrome for every PUBLIC marketing page (the landing page and the download hub), carrying the full site architecture: a sticky responsive header (inline links on desktop, a hamburger overlay on mobile — no horizontal scrolling at any width, keyboard reachable, closes on outside click and Escape), a light/dark theme toggle persisted to the SAME settings key the IDE reads (the visitor's choice carries into the workbench), a three-column footer (Product / Resources / Project) with the coffee QR and the version line, and a scroll-to-top affordance that only appears after the main page passes 300px. */
import * as React from "react";
import Link from "next/link";
import { Coffee, ExternalLink, GitBranch, Menu, Moon, Sun, X } from "lucide-react";
import { APP_VERSION } from "@/lib/dupexam/config";
import { ConsentGate } from "@/components/site/consent-gate";
import { StyledTooltips } from "@/components/dupexam/styled-tooltips";

/** The repository + author links (one definition for the nav, the footer and the CTAs). */
export const SITE_LINKS = {
  Repo: "https://github.com/HossamBalaha/DupeXam",
  Releases: "https://github.com/HossamBalaha/DupeXam/releases",
  Author: "https://hossambalaha.github.io/",
  Fund: "https://www.buymeacoffee.com/hossammbalaha",
};

/** Resolve a public asset for the DEPLOYED origin (the GitHub Pages build serves under /DupeXam/ — a raw root-absolute src 404s one level above the deployed root; the build-time NEXT_PUBLIC_BASE_PATH prefixes exactly that). */
export function SiteAssetUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  return `${base}${path}`;
}

/** The shared inline logo mark (public/logo.svg's exact geometry — zero extra network requests, pixel-crisp at any size). */
export function SiteLogo({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role="img" aria-label="The DupeXam logo: a white document with a magnifying check badge, on an emerald rounded square">
      <rect width="64" height="64" rx="14" fill="#059669" />
      <path d="M20 18h18l8 8v20a4 4 0 0 1-4 4H20a4 4 0 0 1-4-4V22a4 4 0 0 1 4-4z" fill="#ffffff" />
      <path d="M38 18l8 8h-8z" fill="#a7f3d0" />
      <path d="M24 30h16M24 36h16M24 42h10" stroke="#059669" strokeWidth="3" strokeLinecap="round" />
      <circle cx="45" cy="45" r="10" fill="#f59e0b" stroke="#ffffff" strokeWidth="3" />
      <path d="M41.5 45l2.5 2.5 4.5-5" stroke="#ffffff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The theme toggle: flips the SAME persisted settings the IDE reads (dupexam.settings.v1 → themeMode + the palette pair), so a visitor's choice carries into the workbench. */
function ThemeToggle() {
  // The mounted guard (the server render cannot know the stored mode; the boot script already applied it before paint).
  const [dark, setDark] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);
  const flip = () => {
    // The next mode.
    const nextDark = !(dark ?? false);
    setDark(nextDark);
    // The DOM application (the palette pair the boot script uses — dupexam-dark carries its own tokens).
    document.documentElement.classList.toggle("dark", nextDark);
    document.documentElement.dataset.theme = nextDark ? "dupexam-dark" : "dupexam-light";
    // The persistence through the SAME settings document the IDE reads.
    try {
      const raw = localStorage.getItem("dupexam.settings.v1");
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      parsed.themeMode = nextDark ? "dark" : "light";
      parsed.themeId = nextDark ? "dupexam-dark" : "dupexam-light";
      localStorage.setItem("dupexam.settings.v1", JSON.stringify(parsed));
    } catch {
      // Storage unavailable — the toggle stays session-only.
    }
  };
  return (
    <button type="button" onClick={flip} aria-label={dark === null ? "Toggle the theme" : dark ? "Switch to the light theme" : "Switch to the dark theme"} title={dark === null ? "Toggle the theme" : dark ? "Switch to the light theme" : "Switch to the dark theme"} className="flex size-11 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
      {dark === null ? <span className="size-4" aria-hidden="true" /> : dark ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
    </button>
  );
}

/** The scroll-to-top affordance (appears only after the MAIN page passes 300px — a passive window listener with a trailing debounce; inner-pane scrolls never fire it). */
function ScrollToTop() {
  // The visibility flag.
  const [visible, setVisible] = React.useState(false);
  // The debounce timer.
  const timer = React.useRef<number | null>(null);
  React.useEffect(() => {
    // The depth read (window scroll only).
    const readDepth = () => setVisible((window.scrollY || document.documentElement.scrollTop) > 300);
    const onScroll = () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
      }
      timer.current = window.setTimeout(readDepth, 150);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    readDepth();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
      }
    };
  }, []);
  if (!visible) {
    return null;
  }
  return (
    <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth" })} aria-label="Back to the top" className="fixed bottom-6 right-6 z-40 flex size-11 items-center justify-center rounded-full border border-border bg-background shadow-md transition-colors hover:bg-accent">
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></svg>
    </button>
  );
}

/** The header nav entries (the marketing-site map). */
const NAV = [
  { href: "/ide/", label: "The workbench" },
  { href: "/download/", label: "Download" },
  { href: "https://dupexam.readthedocs.io/", label: "Documentation", external: true },
  { href: SITE_LINKS.Repo, label: "GitHub", external: true, icon: GitBranch },
];

/** The footer's enlarged coffee-QR viewer — the same asset the footer chip and the IDE's Help ▸ Support dialog show, raised in a themed modal that closes on Escape, outside click, the visible close button, and restores focus to its trigger (the three-way close contract). */
function SupportQrModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  // The trigger to restore focus to on close (captured when the modal opens).
  const restoreRef = React.useRef<HTMLElement | null>(null);
  // The panel ref (the initial focus target).
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!open) {
      return;
    }
    // Capture the trigger BEFORE focus moves into the modal.
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Move focus into the panel once it mounts.
    requestAnimationFrame(() => panelRef.current?.focus());
    // The body scroll lock while the viewer is open.
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      // The focus restore (the invoker gets the cursor back — never stranded on the body).
      restoreRef.current?.focus();
    };
  }, [open, onClose]);
  if (!open) {
    return null;
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) { onClose(); } }}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label="The enlarged support QR" tabIndex={-1} className="w-full max-w-sm rounded-xl border border-border bg-background p-5 shadow-xl outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Coffee className="size-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              Support the project ☕
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">DupeXam is free and stays free (MIT). Point a phone camera at the QR — it opens the support page directly; never required, always appreciated.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close the enlarged QR" className="rounded-md border border-border p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-4 flex flex-col items-center gap-3">
          {/* The enlarged QR — the same asset the footer chip and the IDE's Help ▸ Support dialog show (base-path aware so the GitHub Pages deployment under /DupeXam/ finds the file). */}
          <img src={SiteAssetUrl("/support/qr-code.png")} alt="A QR code that opens the Buy Me A Coffee support page — scan it with a phone camera" width={288} height={288} className="size-72 rounded-lg bg-white p-3" draggable={false} />
          <code className="block break-all rounded bg-muted/60 px-2 py-1 text-[11px]">buymeacoffee.com/hossammbalaha</code>
          <a href={SITE_LINKS.Fund} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300">
            <ExternalLink className="size-3.5" aria-hidden="true" />
            Open the support page
          </a>
        </div>
      </div>
    </div>
  );
}

/** The site shell (header + mobile menu + footer + scroll-to-top). Pages pass their content and the ACTIVE path. */
export function SiteShell({ active, children }: { active: string; children: React.ReactNode }) {
  // The mobile menu state.
  const [menuOpen, setMenuOpen] = React.useState(false);
  // The footer coffee-QR viewer state.
  const [supportQrOpen, setSupportQrOpen] = React.useState(false);
  // The Escape close + the OUTSIDE-CLICK close + the body scroll lock while the mobile menu is open (the documented contract promised all three closers; the outside click was never wired, so tapping the page below left the menu — and its scroll lock — open).
  React.useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      // A pointer-down outside the header closes the overlay (the header owns the menu AND the hamburger, so clicks inside either stay open).
      if (event.target instanceof Node && headerRef.current && !headerRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
      document.body.style.overflow = "";
    };
  }, [menuOpen]);
  // The header ref (the outside-click boundary).
  const headerRef = React.useRef<HTMLElement | null>(null);
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* ── The skip link (the first focusable element — WCAG 2.4.1: jumps past the header chrome to the page content; visually hidden until focused). ── */}
      <a href="#site-main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-3 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-primary-foreground">Skip to the content</a>
      {/* ── The sticky header (responsive: inline links ≥md, a hamburger overlay below). ── */}
      <header ref={headerRef} className="sticky top-0 z-40 border-b border-border/60 bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4 px-4">
          <Link href="/" className="flex shrink-0 items-center gap-2 text-sm font-bold tracking-tight" aria-label="DupeXam home">
            <SiteLogo size={24} />
            <span>DupeXam</span>
          </Link>
          <nav className="hidden items-center gap-5 text-[13px] text-muted-foreground md:flex" aria-label="DupeXam site">
            {NAV.map((entry) => (
              <React.Fragment key={entry.href}>
                {entry.external ? (
                  <a href={entry.href} target="_blank" rel="noopener noreferrer" className={`flex items-center gap-1 transition-colors hover:text-foreground ${active === entry.href ? "text-foreground" : ""}`}>
                    {entry.icon ? <entry.icon className="size-3.5" aria-hidden="true" /> : null}
                    {entry.label}
                    <ExternalLink className="size-3 opacity-50" aria-hidden="true" />
                  </a>
                ) : (
                  <Link href={entry.href} className={`transition-colors hover:text-foreground ${active === entry.href ? "text-foreground" : ""}`}>
                    {entry.label}
                  </Link>
                )}
              </React.Fragment>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Link href="/ide/" className="hidden shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 sm:inline-flex">
              Open the workbench
            </Link>
            {/* The hamburger (mobile only — the disclosure button for the overlay menu). */}
            <button type="button" onClick={() => setMenuOpen((prev) => !prev)} aria-expanded={menuOpen} aria-controls="site-mobile-menu" aria-label={menuOpen ? "Close the menu" : "Open the menu"} className="flex size-11 items-center justify-center rounded-lg border border-border text-muted-foreground md:hidden">
              {menuOpen ? <X className="size-4" aria-hidden="true" /> : <Menu className="size-4" aria-hidden="true" />}
            </button>
          </div>
        </div>
        {/* The mobile overlay menu (a full-width panel under the header; every nav entry is a large tap target). */}
        {menuOpen && (
          <div id="site-mobile-menu" className="border-t border-border/60 bg-background md:hidden">
            <nav className="mx-auto flex w-full max-w-6xl flex-col px-4 py-3 text-sm" aria-label="DupeXam site (mobile)">
              {NAV.map((entry) => (
                <React.Fragment key={entry.href}>
                  {entry.external ? (
                    <a href={entry.href} target="_blank" rel="noopener noreferrer" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 border-b border-border/40 py-3 last:border-b-0">
                      {entry.icon ? <entry.icon className="size-4 text-muted-foreground" aria-hidden="true" /> : null}
                      {entry.label}
                      <ExternalLink className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />
                    </a>
                  ) : (
                    <Link href={entry.href} onClick={() => setMenuOpen(false)} className="border-b border-border/40 py-3 last:border-b-0">
                      {entry.label}
                    </Link>
                  )}
                </React.Fragment>
              ))}
              <Link href="/ide/" onClick={() => setMenuOpen(false)} className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2.5 font-semibold text-white">
                Open the workbench
              </Link>
            </nav>
          </div>
        )}
      </header>

      {/* ── The page content (the skip link's target landmark). ── */}
      <main id="site-main">{children}</main>
      {/* ── The measurement consent gate (the audit A-1 remediation — the GTM container runs only after an explicit grant; a denial is honored and remembered). ── */}
      <ConsentGate />

      {/* ── The footer (the three-column contract + the support link + the local-first promise). ── */}
      <footer className="border-t border-border/60">
        <div className="mx-auto w-full max-w-6xl px-4 py-12 text-[12px] text-muted-foreground">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-3">
            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-foreground">Product</span>
              <Link href="/ide/" className="hover:text-foreground">Open the workbench</Link>
              <Link href="/ide/?tour=1" className="hover:text-foreground">The guided tour</Link>
              <Link href="/download/" className="hover:text-foreground">Desktop downloads</Link>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-foreground">Resources</span>
              <a href="https://dupexam.readthedocs.io/" target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Documentation</a>
              <a href={`${SITE_LINKS.Repo}/releases`} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Release notes</a>
              <a href={`${SITE_LINKS.Repo}/security/policy`} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Security &amp; privacy</a>
              <a href="https://dupexam.readthedocs.io/en/latest/cookies/" target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Cookie disclosure</a>
              <a href="https://dupexam.readthedocs.io/en/latest/terms/" target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Terms of use</a>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-foreground">Project</span>
              <a href={SITE_LINKS.Repo} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">GitHub</a>
              <a href={SITE_LINKS.Author} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">The author</a>
              <span className="flex flex-wrap items-center gap-2">
                <a href={SITE_LINKS.Fund} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:text-emerald-700 dark:text-emerald-400">
                  <Coffee className="size-3.5" aria-hidden="true" /> Support the project
                </a>
                {/* The footer coffee QR — click it to open the enlarged, phone-scannable viewer (the same asset the IDE's Help ▸ Support dialog shows). */}
                <button type="button" onClick={() => setSupportQrOpen(true)} aria-label="Open the enlarged support QR — scan it with a phone camera" title="Click to enlarge — scan with a phone camera" className="rounded-md outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring">
                  <img src={SiteAssetUrl("/support/qr-code.png")} alt="A QR code that opens the Buy Me A Coffee support page — click to enlarge" width={40} height={40} className="size-10 rounded-md bg-white p-1" loading="lazy" />
                </button>
              </span>
            </div>
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-6">
            <span>DupeXam v{APP_VERSION} · MIT License · © Hossam Magdy Balaha</span>
            <span>Local-first by design: files are read from the handles you grant and written back only through the dispositions you confirm.</span>
          </div>
        </div>
      </footer>
      <ScrollToTop />
      {/* The styled-tooltip layer — every native title attribute on the public pages renders through the same themed card the workbench uses (the mobile-menu toggle, the QR chip, the version re-check, the badge rows). */}
      <StyledTooltips />
      {/* The footer QR's enlarged viewer — the site-themed modal. */}
      <SupportQrModal open={supportQrOpen} onClose={() => setSupportQrOpen(false)} />
    </div>
  );
}
