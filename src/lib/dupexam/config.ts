/** The app-wide identity block — one source for the version every surface reads. */
import pkg from "../../../package.json";

export const APP_NAME = "DupeXam";

/** The app version — read from package.json (the ONE editable place; the exports, the manifests, the about dialog and the site footer all derive from it, so a release bump never leaves a stale hand-typed string behind). */
export const APP_VERSION: string = pkg.version;

/** The project's public links (one source for the repo and the releases feed the surfaces that name them). */
export const APP_LINKS = {
  Repo: "https://github.com/HossamBalaha/DupeXam",
  Releases: "https://github.com/HossamBalaha/DupeXam/releases",
} as const;

/** The localStorage keys (v1 settings schema). */
export const SETTINGS_KEY = "dupexam.settings.v1";

/** The layout persistence keys (IDE geometry, the IDE style — the shell reads these, never bare literals). */
export const LAYOUT_KEYS = {
  sidebarWidth: "dupexam.layout.sidebar.width",
  bottomHeight: "dupexam.layout.bottom.height",
  bottomOpen: "dupexam.layout.bottom",
  tab: "dupexam.layout.tab",
  resultsView: "dupexam.results.viewMode",
  organizerView: "dupexam.organizer.viewMode",
} as const;

/** The quick-hash window: head + tail 64 KB each, salted with the exact size (one source of truth — the worker reads this). */
export const QUICK_HASH_WINDOW = 64 * 1024;

/** Files at or below this size use native crypto.subtle for the full hash (one source of truth). */
export const LARGE_FILE_NATIVE_LIMIT = 32 * 1024 * 1024;

/** The streaming full-hash chunk size (one source of truth — the worker reads this). */
export const FULL_HASH_CHUNK = 8 * 1024 * 1024;

/** The byte-verification chunk size (one source of truth — the worker reads this). */
export const VERIFY_CHUNK = 1024 * 1024;

/** The scan defaults applied to a fresh criteria state. */
/** The wizard's persisted done flag (the wizard is BUTTON-ONLY — this flag marks "the reader finished or skipped the setup wizard", not first-run detection; the tour's seen flag below is the first-run marker). */
export const WIZARD_DONE_KEY = "dupexam.wizard.done.v1";

/** The guided tour's persisted seen flag (the FIRST-RUN marker: the tour starts by itself exactly once on the first launch — the shell's first-run effect reads this flag — and after that the tour is an on-demand affordance: Help, Tools, the welcome card, the palette, the ?tour=1 link). */
export const TOUR_SEEN_KEY = "dupexam.tour.seen.v1";

/** The guided tour's persisted progress ({ furthest, completed } — a re-open offers to resume at the furthest step instead of always restarting at step one). */
export const TOUR_PROGRESS_KEY = "dupexam.tour.progress.v1";

/** Resolve a public-asset URL under the deployment base path (a raw relative src breaks under the GitHub-Pages /DupeXam/ subtree — every <img> surface reads its logo through this). */
export function PublicAsset(path: string): string {
  // The build-time base prefix (empty for the desktop/server builds).
  return `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${path}`;
}
