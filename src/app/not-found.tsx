import Link from "next/link";
import { SiteShell, SITE_LINKS } from "@/components/site/site-shell";

/**
 * The themed 404 page — every deep link that no longer exists (a renamed docs anchor, an old release asset path) lands here instead of the host's default error screen: the site shell stays (the header nav, the theme, the footer with the support QR work), the visitor gets the three working paths home (the landing page, the workbench, the download hub), and the plain-language note names the two usual causes (a mistyped URL, a page that moved in a release).
 */
export default function NotFoundPage() {
  return (
    <SiteShell active="">
      <section aria-label="Page not found" className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
        <div className="mx-auto flex w-full max-w-3xl flex-col items-start gap-6 px-4 py-20">
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[12px] font-medium text-amber-700 dark:text-amber-400">404 — nothing lives at this address</span>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">This page is not on this site</h1>
          <p className="max-w-xl text-[15px] leading-relaxed text-muted-foreground">
            The address is either mistyped or it pointed at a page that moved in a release. The workbench itself never moves — it lives at <span className="font-mono text-foreground">/ide/</span> — and everything public starts from one of the three doors below.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700">Back to the landing page</Link>
            <Link href="/ide/" className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent">Open the workbench</Link>
            <Link href="/download/" className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent">Downloads</Link>
          </div>
          <p className="text-[12px] text-muted-foreground">
            Looking for the manual? It lives on <a href="https://dupexam.readthedocs.io/" target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">ReadTheDocs</a> — and the repository is at <a href={SITE_LINKS.Repo} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">GitHub</a>.
          </p>
        </div>
      </section>
    </SiteShell>
  );
}
