"use client";

/** The download hub's release-source line — the refresh affordance made HONEST. The old render was a server-side paragraph with a decorative RefreshCw icon: it LOOKED like a button (users clicked it, nothing happened) and its flex layout stranded the icon alone on its own line whenever the sentence wrapped. This client component keeps the icon INLINE with the text and makes it a real button: a click re-asks GitHub's latest-release API from the browser and prints the answer beside the line (the newest version, or the confirmation that this page already serves it, or the honest offline/rate-limited note). The page itself still renders with the build-time answer; the button only refreshes the SOURCE LINE, never the artifact tables. */
import * as React from "react";
import { RefreshCw } from "lucide-react";

/** The GitHub API endpoint (the same one the server render asks, with the browser's own rate-limit budget). */
const LATEST_RELEASE_API = "https://api.github.com/repos/HossamBalaha/DupeXam/releases/latest";

/** The loose semver-ish shape the server render also accepts (1..4 dot-separated numeric groups). */
const VERSION_RE = /^\d+(?:\.\d+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/;

/** The re-check outcome states. */
type RecheckState =
  | { Kind: "idle" }
  | { Kind: "checking" }
  | { Kind: "answered"; Version: string; Tag: string; PublishedAt: string | null }
  | { Kind: "unreachable"; Reason: string };

/** The line's props: what the server render already resolved. */
export function ReleaseSourceLine({ pageVersion, pageTag, fromGitHub }: { pageVersion: string; pageTag: string; fromGitHub: boolean }) {
  // The re-check state (idle until the button is pressed).
  const [state, setState] = React.useState<RecheckState>({ Kind: "idle" });
  // The re-check itself: GitHub's latest published release, asked from THIS browser.
  const recheck = async () => {
    setState({ Kind: "checking" });
    try {
      const response = await fetch(LATEST_RELEASE_API, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(10000) });
      if (!response.ok) {
        setState({ Kind: "unreachable", Reason: response.status === 403 || response.status === 429 ? "GitHub rate-limited this browser's anonymous request — try again in a minute" : `GitHub answered HTTP ${response.status}` });
        return;
      }
      const data = (await response.json()) as { tag_name?: unknown; published_at?: unknown };
      const tag = typeof data.tag_name === "string" ? data.tag_name.trim() : "";
      const version = tag.startsWith("v") ? tag.slice(1) : tag;
      if (!tag || !VERSION_RE.test(version)) {
        setState({ Kind: "unreachable", Reason: "the answer carried no recognizable version tag" });
        return;
      }
      setState({ Kind: "answered", Version: version, Tag: `v${version}`, PublishedAt: typeof data.published_at === "string" && data.published_at.length > 0 ? data.published_at : null });
    } catch (error) {
      setState({ Kind: "unreachable", Reason: String((error as Error)?.message ?? error) });
    }
  };
  // The published-date formatter (the same short US form the hero badge uses).
  const published = (iso: string | null) => {
    if (!iso) {
      return "";
    }
    try {
      return ` · released ${new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}`;
    } catch {
      return "";
    }
  };
  return (
    <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
      <button
        type="button"
        onClick={() => void recheck()}
        disabled={state.Kind === "checking"}
        aria-label="Re-check GitHub for the latest published release now"
        title="Ask GitHub for the latest published release from this browser"
        className="mr-1 inline-flex translate-y-[2px] items-center rounded p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-wait disabled:opacity-60"
      >
        <RefreshCw className={`size-3${state.Kind === "checking" ? " animate-spin" : ""}`} aria-hidden="true" />
      </button>
      {fromGitHub ? (
        <>
          This page was built with the latest published release GitHub answered ({pageTag}) — the static site captures it at build time and re-resolves on every deploy; the self-hosted server build re-asks hourly. Press the refresh icon to ask GitHub again from this browser.
        </>
      ) : (
        <>
          GitHub could not be reached when this page was built, so it lists the version it was bundled with ({pageVersion}) — the Releases page always carries the true latest. Press the refresh icon to ask GitHub from this browser.
        </>
      )}
      {state.Kind === "checking" && <span className="ml-1 text-muted-foreground">Checking GitHub…</span>}
      {state.Kind === "answered" && (
        <span className={`ml-1 ${state.Version !== pageVersion ? "font-medium text-emerald-700 dark:text-emerald-400" : "text-muted-foreground"}`}>
          {state.Version !== pageVersion
            ? `GitHub now answers ${state.Tag}${published(state.PublishedAt)} — NEWER than this page's ${pageTag}: the download buttons below still target the ${pageTag} assets, so take the newer ones from the Releases page.`
            : `GitHub still answers ${state.Tag} — this page already serves the latest published release.`}
        </span>
      )}
      {state.Kind === "unreachable" && <span className="ml-1 text-amber-700 dark:text-amber-500">GitHub could not answer right now ({state.Reason}) — the Releases page always carries the true latest.</span>}
    </p>
  );
}
