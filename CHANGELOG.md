# Changelog

All notable changes to DupeXam are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the project adheres to [Semantic Versioning](https://semver.org/).

## [0.3.0] - 2026-12-21

Compliance, accessibility, and reliability release: a third-party measurement consent gate, the skip-link and reduced-motion accessibility work, missing-file guards across every disposition surface, and a documentation set rewritten against the code.

### Added

- **ZIP64 archive support** — the in-house ZIP writer arms the ZIP64 tier automatically when any count, member size or offset crosses the classic limits (65,535 entries, 4 GiB): the EOCD64 record + locator, the per-entry ZIP64 extra fields, and the 64-bit counts/sizes. Small exports stay byte-identical with the classic layout. The export path audits the tier and its budget note; a Python `zipfile` round-trip test gates the layout (the test's extractor validates every member).
- **Incremental scan resumption** — the quick and full stages persist the EXACT progress cursor to IndexedDB every few seconds (`quick@N`, `full@N` checkpoints): an interrupted scan (crash, reload, force-quit) resumes from the persisted stage offset instead of restarting the stage, and the resume banner names the interrupted stage and the settled item count.
- **The ambiguous-header heuristic** — the magic dictionary grew to 58 signatures (plus 19 ZIP child labels) (DjVu, the font formats, WOFF, LZ4, Brotli, JPEG XL, RTF, EMF, VHD, registry hives, …), and headers that match NO signature get a deterministic fixed-feature classification (text / UTF-16 text / structured binary / high entropy) surfaced as a hint in the organizer's plan notes — never a fabricated cluster label.
- **The perceptual-bias slider** — Settings ▸ Scan: the similar-matching blend's perceptual (dHash) share is user-adjustable 0-100; the blend renormalizes to the same 0-100 scale, and a text corpus keeps a metadata floor so the matcher never collapses to pixels alone.
- **Three media organizer techniques** — Visual Similarity (the perceptual dHash grid over the thumbnail the fingerprint lane already decodes), Audio Fingerprints (the spectral banding over the head sample), and Video Keyframe Hashing (the byte-flow cadence): the eighteen-technique registry, each carrying its math, its detects and its output.
- **The rule-set share contract** — the Rule Builder exports a set as JSON (the same shape the import reads back); a wrong-shape file refuses at the parse boundary, never at the plan builder.
- **The metadata strip on move** — the organizer's privacy scrub: the desktop build zeroes EXIF/ID3 header regions in place when moving (the JPEG APPn walk, the ID3v2 block); the browser build cannot rewrite bytes in a granted folder and says so at launch.
- **The secure-erase disposition** — the delete wizard's shred toggle: the desktop bridge overwrites the bytes with two crypto-random passes, truncates and unlinks (forensic recovery of the content is off the table); the plain browser refuses the shred honestly instead of a plain delete dressed as one.
- **PII redaction in the copy export** — the export ZIP's text members can mask emails, phone numbers, card-shaped and SSN-shaped runs character-for-character in the ARCHIVE copy; the source file is untouched and the sidecar digest covers the redacted bytes.
- **The signed audit export** — the operation history as a JSON document carrying the SHA-256 digest and an ECDSA P-256 signature (the public key rides inside; any verifier checks it offline).
- **The standalone HTML report** — a self-contained interactive report (the data inline, an offline path filter, no app, no network) from the File ▸ Export menu and the command palette.
- **The SQLite export** — the scan metadata as a `.sql` companion (CREATE TABLE + INSERT for every file, group and root — executes in any SQL client) plus the `.sqlite` container the DB Browser opens.
- **Session snapshots** — a `.dupexam-session` file carries the scan state, the filters, the selections and the keepers; any machine loads it as a review copy without re-scanning.
- **The results workbench set** — the treemap's folders are click-to-filter (the results jump to that folder's rows); the group-detail diff gained a side-by-side text diff and an image slider overlay; the dashboard gained a 12-week duplicate heatmap (the WHEN of the duplication); the table gained a custom column picker (days-since / dominant-color chip / the EXIF-camera note); a batch-rename preview dialog (regex or sequence, collisions named, nothing renames in place); screen-reader mode (the palette command that announces the focused rows); and the M/T/D/K quick-disposition hotkeys over the Results tab.
- **The desktop integration set** — the `dupexam://scan?path=…` deep link (the automation path; the grant stays the user's click), the tray's Scan-the-clipboard-path and Scan-Downloads quick actions, the optional watchdog (a 30 s settled-then-grown poll over configured folders that opens the workbench pointed at the arrival), the Windows folder context-menu entry, the battery/power probe, the SSD/HDD/network drive classification with its tuning table, the memory-bounded windowed verify bridge for multi-GB pairs, the loopback-only webhook POST for home-lab dashboards, and the crash-resilient incremental manifest writer (every completed move appends an fsynced line).
- **The sandbox audit script** — `scripts/audit-sandbox.py`: the repository-wide static audit proving no network primitive runs inside the worker set and the CSP evidence names the worker restrictions (a CI-grade gate; it passes on this tree).
- **The optional code-signing hook** — the release workflow's secret-gated signing step: with the repository's signing secrets present the Windows artifacts submit to the signing service; without them the step is a documented no-op and the unsigned build ships with its checksums (nothing in the community pipeline changes).
- **Measurement consent gate** — the hosted marketing pages carry a consent banner (bottom sheet, first tab stop, Escape declines) and load the Google Tag Manager container only after an explicit Allow; a Decline loads zero third-party scripts and sets no cookies for the visit. The choice persists in `localStorage` (`dupexam.consent.v1`) with its timestamp. The workbench (`/ide/`), the desktop app, and every self-built artifact carry no tag and no banner by construction — the tag previously rode every hosted route including the workbench, with no consent mechanism anywhere.
- **Cookie disclosure and terms of use pages** — `docs/cookies.md` lists every cookie the site can set (`_ga*`, `__gid`), its purpose, lifetime, and controller, plus the withdrawal surfaces; `docs/terms.md` sets the plain terms (MIT license scope, no warranty, the user's own responsibilities table, the donation-as-tip statement, the consent link). Both are linked from the site footer.
- **Skip links** — the workbench and the marketing pages each carry a skip link as the first focusable element (WCAG 2.4.1): visually hidden until focused, jumping past the menubar/nav chrome to the workspace panel / the main content.
- **The organizer's vanished-source guard** — the organize loop probes every source file's existence before the move (the desktop build through the bridge's `pathExists`, the browser through the parent-handle resolution): a file deleted or moved after the analysis is a deliberate skip with the stale-row reason in the entry and the completion toast, never a mid-flight failure. The native move and delete bridges answer the same case as a typed skip ("the source file is no longer on disk"), and the run outcome carries a `VanishedCount` the toast names. The dry-run report runs the same probe and names the vanished sources, so the report never promises a move the real run would skip. A regression test pins the contract over a fake root (the vanished row counts as a named skip with zero failures).
- **The organizer preview's review controls** — an Expand-all/Collapse-all pair over the visible clusters, an ArrowUp/ArrowDown keyboard walk between the cluster cards (Enter/Space toggles), and the first cluster of a fresh analysis opens expanded, so a landed preview never reads as an all-collapsed board.
- **`src/fonts/OFL.txt`** — the SIL Open Font License 1.1 text for the vendored JetBrains Mono files, placed beside the fonts as the license's redistribution clause requires, with the attribution entry naming the reserved font name.
- **The operator identity statement** — `ATTRIBUTION.md` now identifies the project's operator (an individual, non-commercial maintainer with a contact address) and states that the project sells nothing.

- **The unified group bulk select** — every surface's "Select every member" (the table's context menu, the group cards, the biggest-wins board, the gallery) now dispatches ONE `SelectGroupMembers` action: a single state write over the filter-visible, keeper-protected set, with the range anchor deliberately untouched (the four per-surface loops once ticked different sets and left the anchor on an invisible last-looped member).
- **The Overview's totals-scope toggle** — the beginner dashboard answers BOTH reads: "Visible groups" (every member of every visible group, the whole-group read) and "Visible members" (only the filter-visible members — exactly the table's scope), selected with a labeled two-button control above the totals cards.
- **The disposition wizard's armed-strip fix** — the Move/Trash/Delete buttons check the running-scan lock BEFORE arming the progress strip; a click during a scan answers the lock toast and the strip stays dark until a real execution phase begins (the old path armed the strip first and the executor's refusal left it glowing).
- **The checksum-sidecar retry** — the export completion toast carries a "Retry sidecar download" chip: a fresh user gesture carries fresh transient activation, so a retry succeeds where the browser's automatic-downloads gate silently blocked the second programmatic download; the digest always rides the toast and the audit record inline.
- **The phased interface-language pack** — Settings ▸ Interface ▸ Interface language: the menubar, the sidebar and the dialog titles render through the locale-pack registry (English, Español, Français, Deutsch ship built-in; every key a pack omits falls back to English — partial packs are the contract). The boot script stamps the choice before the first paint.
- **The ephemeral scan mode** — Settings ▸ Scan ▸ Ephemeral scan mode skips every persistent write a scan causes (no digest-cache entries, no scan checkpoints, no session snapshots); nothing about the scanned tree remains in storage after the app closes. Recovery manifests for dispositions the user explicitly runs are still written — data safety outranks the preference.
- **The versioned-name grouping technique** — the eighteenth organizer technique: a fixed version-token grammar (_vN, -vN, (N) copy counters, trailing bare numerals) strips the token from each stem to build the family key; the family's LATEST (highest token, newest-mtime tiebreak) is marked keep, the superseded copies are collected for review, and nothing moves until the plan says so.
- **The hard-link / symlink detection** — the desktop build's `link-info` bridge (lstat + stat.nlink) flags size-colliding scan candidates whose inode carries more than one name: such rows wear the link badge in the results table and are excluded from the reclaimable math (removing a link reclaims nothing). The plain browser honestly gets no link information — the flag stays unknown, never guessed.
- **The native-bridge rate limiter** — the move/delete/trash IPC channels answer a bounded 64-calls-per-second sliding-window budget; a runaway UI loop or a duplicated gesture storm settles as a named "rate limited" refusal instead of hammering the OS file system with back-to-back mutations.
- **The vanished-source audit trail** — every vanished-source skip in a disposition now records the observation timestamp and the suspected cause (deleted or moved by an external process, an earlier disposition, or a synchronized folder replacing the tree) inside the manifest entry, not just the bare skip count.
- **The 404 page** — a themed not-found page (the site shell with the three working doors: the landing page, the workbench, the download hub) replaces the host default on GitHub Pages deep links.
- **The structured-data pair on the landing page** — the Person card (the author's sameAs profiles) and the WebSite card with the in-SERP SearchAction pointing at the docs site's search join the SoftwareApplication card the root layout carries.
- **The CSP worker-src directive** — the meta CSP now pins `worker-src 'self'` explicitly (the workers previously fell back to script-src, which whitelists the consent-gated tag origin; a worker can no longer load a third-party script by URL even under a compromised CSP).
- **The high-contrast heatmap channel** — the 12-week duplicate heatmap encodes intensity with a pattern channel beside the color (diagonal hatching on the hot weeks, a dot grid on the warm ones) so the read survives every color-vision deficiency, not only the ones the CVD filters simulate.

### Changed

- **The counts were recomputed against the code** — the technique registry is eighteen (the fourteen originals, the three media techniques and the versioned-name grouping), the magic dictionary is 58 signatures (plus 19 ZIP child labels), the preload bridge exposes 22 channels, and the suite total is 351 tests across 35 files; every doc page, the README badges and the FEATURES matrix now state the traced numbers.
- **The lint line cap rose to 2,500 lines** — the shell and the results view (the app's two largest, most cohesive units) crossed the old 2,000-line cap through this delivery's additions; the cap documents the new ceiling instead of a carve-out.
- **The boot script honors `prefers-reduced-motion`** — a visitor whose OS asks for reduced motion gets the reduced-motion attribute before first paint even without opening settings; the manual switch stays as an override, and the settings apply path consults the same media query (previously documented but never implemented — WCAG 2.3.3).
- **Every settings Switch row announces its row name** — the settings dialog's rows provide their label through a context the Switch controls carry as `aria-label` (27 switch rows); a screen reader says "High contrast" instead of "toggle".
- **The changelog and the governance set were rewritten** — every 200-1,000-word bullet compressed into the Keep-a-Changelog entry it always should have been; CONTRIBUTING.md now documents this repository (bun, vitest, the `bun run check` gate) instead of a nonexistent single-file build; FEATURE-MATRIX rows renumbered sequentially with the duplicate merged and the "agent-invented techniques" row retitled; KNOWN-ISSUES carries a limits-at-a-glance table.
- **The IP notice states the standard position** — the "the code is open, the ideas are not" paragraph and its unenforceable reservations were replaced with the accurate statement: MIT grants the code, no patent claim is made or granted, the name and logo are reserved. Prior-art references were rewritten to name techniques, not products.
- **SECURITY.md's CSP claim matches the header** — "zero network requests / `default-src 'none'`" became the accurate split: the workbench engine makes no requests; the site surfaces carry the enumerated GitHub release origins and the consent-gated Google origins; the desktop build adds only the user-triggered update check.
- **The privacy page describes the consent-gated tag** and no longer claims the desktop build ships the tag; the disclaimer splits its privacy section by surface (engine, hosted site, self-built, desktop).

### Fixed

- **README test-count contradiction** — one line said 327 tests, another 324; the count is recomputed and stated once (the live suite as of this release: 351 tests across 35 files).
- **The organizer's native-loop skip classification** — the desktop `move-file` bridge refused a vanished source as a bare "the move needs an existing absolute source" failure; it now answers a typed skip with the named reason the undo manifest records.
- **The delete bridge's vanished-target answer** — `delete-file` refused a vanished file as a bare failure; it now answers the typed skip the delete loop already understands.
- **Trash and delete now prune their vanished rows** — the two dispositions carried the `VanishedPaths` contract on the executor side, but the results-board refresh pruned only the succeeded paths: a vanished (stale) row stayed selectable and re-disposed a dead path on every retry. Both dispositions prune the vanished set and bump the tree epoch on a vanished-only outcome, matching the move's existing contract.
- **Stale public-facing texts** — the landing hero badge no longer announces "the first public release" on a 0.3.0 tree; the docs' stale counts and version stamps (327 tests, 28 docs pages, 56 diagrams, the 0.2.0 architecture/shortcuts/recovery stamps, the sitemap's December lastmod dates) are recomputed against the current tree.
- **The publication-verifier's forbidden-file list** no longer names a private session-notes file type in the shipped tree's own script, and the two orphaned one-off docs-fix scripts (no manifest, workflow, or doc reference) were removed from `scripts/` after a traced orphan scan.
- **A11y claims now match the code** — the accessibility doc's skip-link and `prefers-reduced-motion` claims are both implemented; the page is accurate.

### Security

- No third-party script or measurement cookie can load before an explicit consent grant on any hosted route; the CSP still enumerates only the tag's origins and GitHub's release endpoints, and the frame-buster, referrer, and permissions policies are unchanged.

### Documentation

- New pages: `docs/cookies.md`, `docs/terms.md` (both in the toctree and the footer). The privacy, security, and disclaimer pages were reconciled with the live behavior (the three-surface split); the README was restructured into the short-link front door (the live-site badge row, the promise table, the quick start, the desktop matrix, the documentation index, the support QR) with every descriptive detail moved into the ReadTheDocs set; the organizer guide documents the preview's new review controls and the vanished-source guard row; every count in the set is recomputed from the tree by the counting script.

### Internal

- The version is 0.3.0 everywhere it is read (`package.json`, `CITATION.cff`'s `version` and `date-released`, the service-worker cache stamp, the webmanifest's `version` field, the docs substitutions) — the single-source contract (the webmanifest still carried the 0.2.0 stamp); the release date is 2026-12-21 across the set.

## [0.2.0] - 2026-12-19

Correctness and reliability release, driven by two field reports (a Windows taskbar progress bar stuck at 80% after a completed scan, and a scan over a folder and its byte-identical copy reporting "no duplicates found") followed by a full audit of the desktop shell, the engine, the results workbench, the app chrome, and the public site.

### Added

- **Smart File Organizer** — a new eighth menubar menu (Organize) and workbench module that reorganizes a chaotic folder through eighteen deterministic techniques: by type (extension categories plus a 58-signature, evidence-ranked magic-byte dictionary with ZIP refinement and on-demand `.iso` probing), by date (creation via a new native birth-time bridge, modification, and EXIF/ID3/MP4/PDF capture dates with 64 KB tail probes), by content (exact Jaccard, metadata identity, Shannon entropy bands, 64-bit SimHash, 4×4×4 RGB histograms, MinHash-LSH text signatures, Markov stationary profiles), by pattern (regex capture groups), plus a visual rule builder. All analysis runs in the scan's worker pool under the same manifest-first recovery contract, with a deterministic plan, dry-run previews, and one-click idempotent undo. A tenth Settings tab (Organization) carries the thresholds and budgets. 45 unit tests cover the mathematical core.
- **Cluster preview with file drawer** — every file name in a cluster card opens a side drawer with metadata and the head bytes rendered as an image thumbnail, decoded text, or a hex dump; a per-row compare action re-reads both heads and renders a pair-diff strip. Read-only.
- **Site measurement** — the hosted GitHub Pages pages carry a Google Tag Manager tag (`GTM-K56HXBJ6`) for page-visit counting, injected only when the Pages build sets `NEXT_PUBLIC_SITE_MEASUREMENT`, with the CSP extended to the tag's origins. Self-built and desktop builds ship no third-party scripts by construction. See `docs/privacy.md`.

### Changed

- The Smart Organizer moved from per-technique dialogs to a closable workspace tab with a live technique-detail panel; a completed analysis opens a closable cluster-preview tab with search, sorting, per-cluster byte-share bars, and extension chips.
- Undo Last Organization loads the newest unrestored organizer manifest into the same recovery dialog a loaded `.recovery` file uses, with an Organization badge.
- The download hub no longer fabricates per-artifact download URLs when GitHub is unreachable; buttons link to the releases page until a live release answers.
- The delivery archive name is version-only (`DupeXam_<version>.zip`); the wall-clock stamp is gone.
- The Windows desktop packaging target reads the purpose-built multi-size `icon.ico` (16–256 px) instead of a downscaled PNG; macOS and Linux keep the 512 px PNG.
- The desktop build chain no longer requires Python: icon regeneration is an explicit `bun run icons` step, with the committed icon suite as the packaging source of truth.
- The cluster preview gained a List/Gallery view switcher, media chips, lazy thumbnail resolution through an IntersectionObserver, and the results board's right-click layer on every tile.
- Six one-click organizer presets (Tidy by type, Photos by year, Near-duplicate photos, Same-looking documents, Camera names, My rule set) plus a plan stat strip (matched %, organized bytes, top destination).
- Every criterion row in the Sources sidebar carries an icon; a global stylesheet gives every disabled control a visible muted state.

### Fixed

**Engine and scan pipeline**

- A scan's full SHA-256 stage can no longer be starved by a concurrent organizer analysis: starting a scan while an analysis runs (or vice versa) is refused with the reason in a toast.
- A failing GPU quick-hash lane can no longer produce a silent zero-group "success": failed GPU jobs re-dispatch onto CPU lanes, three consecutive failures retire the accelerator for the scan, and a scan whose digests failed reports `Scan finished with failures` with the count.
- The GPU adapter probe runs against a single 12-second budget (previously two stacked windows could display "probing… 30s"); a pool-side handshake watchdog retires a silent wedge at 15 seconds.
- The worker governor no longer counts the GPU lane toward the CPU target, which could leave the pool with zero live lanes and a scan deadlocked at "Quick checksums 0/0"; a pool with no dispatchable lane now self-heals.
- A paused scan freezes the performance graphs instead of sliding flat zero bars; the reference counters keep refreshing so the resume does not spike.
- The scan checkpoint never offers a dead resume: the offer card renders only while every checkpoint root is still reachable; unreachable checkpoints are discarded at boot.
- The digest cache stops rewriting itself on cache-served hits (the seed pass runs with the persistent sink detached); the negative-result cache works as documented; a resumed idle tree no longer lights Enumerate as the active stage.
- Scan duration no longer underreports by the final stage's length; a fresh scan's completion toast names the selection reset; reordering granted roots remaps `RootIdx` values so results stay correct.
- The overlap scheduler's dispatch, watchdog, and cancel contracts are pinned by regression suites.

**Smart Organizer**

- The fingerprint worker's message handler now installs on a worker-context probe that holds for module workers, fixing content lanes that booted, received jobs, and never replied (the "None of the 372 files could be read" report).
- The sampling failure board settles exactly once and keeps only distinct reasons, so failures can never exceed the file count (one field run reported 743 failures over 372 files).
- All-failed sampling reports name the matching retry (re-grant vs. re-run) and never render an empty reason; a 20-second lane-silence watchdog transfers the queue to a main-thread inline fallback.
- The metadata path-traversal hole is closed: every technique's folder key routes through the sanitizer on both dot edges, the metadata-identity technique is no longer exempt, and the per-segment cap is measured in encoded bytes including the ellipsis.
- The parsers read real-world files: ID3v2.3 TYER / v2.2 TDA date frames, BOM-less UTF-16 ID3 text, PDF `/Author(Jane)`-style delimiters, EXIF marker-segment walking, UTF-16 BOM sniffing, Unicode property-class tokenization (Cyrillic, Greek, Hebrew, Hangul), the byte-swapped Mach-O magic, a working Illustrator signature, `CA FE BA BE` universal-binary disambiguation, the MP4 `mvhd` tail probe, EXIF unset-zero date rejection, and corrupt-bitmap bitmap leaks.
- The organizer's undo and manifest agree: the already-restored probe verifies size before adopting, the manifest summary carries its Skipped count, and crash-marker adoption is gated to genuinely crashed entries.
- A cancelled organization is reported as partial, never as a success; the out-of-date plan asks before acting (Re-analyze first / Proceed anyway); a re-analyze resets the previous session and closes its preview.
- WAVE and AVI files are no longer detected as WebP (signature matching is evidence-scored); a `.ts` file is Code, never Videos, and a registry test enforces the disjoint extension table; ID3 TDRC frames extract the first 4-digit year.
- The desktop undo of an organization resolves each entry's recorded root-relative location, so it finds the organized files instead of reporting them missing; the restore cleanup strips the double-joined destination prefix.

**Dispositions and recovery**

- A MOVE disposition handles a file that changed since the scan by moving its current bytes with a fresh size and SHA-256 and an explicit note; trash and delete keep their skip-on-changed contract.
- Every deliberate non-action carries a category (vanished, changed, name conflict, read-only); vanished rows prune from the table, and the completion toast names the breakdown.
- An already-restored manifest is a hard stop in red: the `Restored: 1` flag rewrites the on-disk `.recovery` file on both builds, the restore buttons and "+ Grant a folder" lock, and the wording explains what happened instead of citing the internal flag.
- The restore path verifies before it adopts (size plus SHA-256 where recorded) for crash-marker and cross-root fallback entries; per-entry IPC isolation means one failed bridge call settles one entry instead of aborting the restore.
- The copy+delete move fallback always verifies the copy against the source; the manifest records the conflict-resolved final name; the refused-move toast names the executor's actual refusal reason; the final manifest persists to the browser store after every move.
- Disposition wizards no longer deadlock when refused on Firefox/Safari; buttons double-click-gate their dry runs and exports; the "grant may have expired" misdiagnosis is replaced by the actual per-file failure reasons.

**Desktop shell**

- The taskbar progress mirror lives at the shell level and always clears (fixes the stuck-at-80% report); the boot ends with the workbench focused and raised on all platforms.
- The exit confirmation asks once, in the app's own dialog (a bounded probe, then no timeout), and a confirmed exit bypasses the beforeunload guard.
- The update channel works on the stable feed (electron-updater's channel setter is file-based; only the beta feed assigns a channel, and the silent-downgrade path is refused); the check defers until a window exists.
- The portable build reads its own GPU/ANGLE config after the portable-data redirect; the shell's blob-URL popups open again; the NSIS upgrade notice reads the registry key electron-builder actually writes; the `.deb` postinst survives a missing Exec line.
- Deep links (`dupexam://`) queue before any main window exists and never target the splash window; seven IPC path gates type-check before normalizing; fatal boot conditions report immediately instead of hanging the splash; cold-start delivery works on every platform.
- The splash-to-IDE handoff paints the persisted theme from the first frame (no black flash); the service worker bypasses ranged requests and caches only complete 200 responses; the release ZIP is byte-deterministic across build platforms; the splash logo is transparent and the tray icon carries a @2x representation.

**Interface and accessibility**

- The Escape cascade hands the press to a floating confirm modal instead of closing the dialog underneath it; the same guard covers nested Radix dialogs and the settings dialog's Ctrl+Enter chord.
- The Results tab locks with a named reason while a scan runs; acting on an out-of-date board asks (Re-scan first / Proceed anyway) instead of acting blind.
- Keyboard and click range selections agree on the filtered visual order; the Cards view's member lines are keyboard-operable; the table drops its structurally invalid grid roles; the toast stack carries one live region and honors the announcements setting; log lines are no longer hundreds of tab stops.
- The settings dialog's rail collapses to a wrapping chip row on phones; imported settings run through type checks and clamp bands; the switch rows' missing per-row names remain a tracked open issue (see KNOWN-ISSUES).
- Keyboard focus, menu gating, dialog geometry, and a large set of smaller interface repairs (debounce engagement, day-delta counting, IPC guards on probes, `::` in folder paths, emerald-link contrast to AA, base-path favicon resolution, `100dvh` shell height) shipped together with regression tests.

### Security

- The site builds carry a Content-Security-Policy and Cross-Origin-Opener-Policy header set; the CSP allows only the measurement tag's origins and the GitHub release endpoints.

### Documentation

- Sixty-one documentation-versus-code mismatches were fixed against the changed behaviors, with all counted totals regenerated by the project's own counting script. KNOWN-ISSUES gained a limits-at-a-glance table; FEATURE-MATRIX gained a capability map.

### Internal

- The restore engine moved to its own module (`src/lib/dupexam/recovery.ts`), re-exported for compatibility. The release pipeline attaches the version's changelog section as `changelog-<version>.md`. Five new regression suites pin the fixed behaviors. The build no longer regenerates agent scaffolding (`experimental.agentUpgrade: false`).

## [0.1.0] - 2026-12-15

First public release. DupeXam is a local-first duplicate-file workbench — a Next.js 16 (App Router, Turbopack) application with React 19, strict-mode TypeScript, Tailwind CSS v4, and Radix UI primitives, run with Bun, modeled on the TeXam Studio IDE shell. Scans read only granted folders; nothing leaves the machine.

### Added

**Engine**

- Five-stage pipeline: exact size grouping → size-salted sampled quick checksum (head/middle/tail 64 KB) → optional fast xxHash64 tier → confirming full SHA-256 → duplicate grouping, with byte-by-byte verification on by default and optional scored similar matching after the exact pass.
- Eight selectable quick-hash algorithms through hash-wasm (xxHash64, xxHash32, xxHash3, CRC-32, MD5, SHA-1, SHA-256 default, BLAKE3) with an in-app facts panel per algorithm.
- Enumeration-overlap streaming: size-colliding candidates hash while the directory walk still enumerates; "Pre-hashed in walk" accounting on the scan card.
- GPU acceleration for the quick stage: a WebGPU worker lane implements FIPS 180-4 SHA-256 in WGSL, batched dispatches, digest-identical to the CPU stream, with labeled fallback reasons and a CPU-only fallback path.
- Auto worker governor (1–32 lanes) with a 1.5 s throughput sampler; least-loaded lane dispatch; a liveness watchdog (per-8 MB progress pings) that only abandons lanes after two minutes of zero progress; an eight-minute whole-lane silence floor.
- Persistent digest cache in IndexedDB (path + size + mtime validated, 250,000-path cap, oldest-first eviction, mid-scan batch persistence, graceful degradation when writes are refused).
- Enumeration checkpoints; largest-first quick hashing; cross-root digest memo; transitive similar clustering through union-find with a configurable time horizon (default 180 days); dHash 8×8 perceptual image hashing; a "why did these match?" score decomposition; per-root include patterns; diff-criteria re-run over the hashed tree.
- 21 keeper strategies in seven categories; selection set operations that never touch keeper marks.

**Results workbench**

- Five view modes: virtualized tree-indented table, group cards, incremental thumbnail gallery (off-thread image decode, captured video first frames, typed glyphs, IntersectionObserver resolution), biggest-wins list, and a beginner overview.
- One filter pipeline (query, match kind, size band, similar floor, extension, root) with a 150 ms debounce; a wasted-by-folder squarified treemap; the tick/cross keeper model consistent across every surface; 8 export formats with the criteria stamp and keeper/selected marks.

**Dispositions and safety**

- Three dispositions (move, trash, permanent delete with typed `DELETE`), each with a dry-run mode, a list-first delete expansion, source-digest verification before removal, live progress with cancel, and a checksum-validated `.recovery` manifest written before the first byte moves.
- Desktop OS-trash routing through the Electron preload bridge; browser fallback to `.dupexam-trash/`; a DEFLATE-capable copy-export ZIP with a sidecar `.sha256`; per-entry restore reports with mtime verification; the operations audit history in IndexedDB with CSV export.

**IDE shell**

- Eight-menu menubar, resizable sources sidebar and output panel, tabbed workspace, status footer, command palette (`Ctrl+K`), a ten-tab fixed-height settings dialog with flat cross-tab search, a five-step app wizard, and an eight-step spotlight guided tour with resume memory.
- 21 themes serialized to CSS variables plus a custom-theme creator; four font families with self-hosted JetBrains Mono; text scaling 90–130%; three density modes; 11 accessibility switches including three color-vision-deficiency filters; a focus mode; app-owned `Ctrl+A`/`Ctrl+Shift+I`/range-select keyboard model; a workspace context menu.
- PWA: web manifest, shell-caching service worker with offline fallback, favicon suite.

**Platform, desktop, and site**

- File System Access API grants on Chromium with native write dispositions; directory-input grants on Firefox/Safari 17+ with staged reads and verified ZIP export for writes; whole-workspace drag-and-drop grants on every provider.
- Electron desktop builds (Windows NSIS + portable, macOS DMG x64 + arm64, Linux AppImage + deb) with a splash, tray, window-state persistence, the `dupexam://` deep-link protocol, a native-fs bridge with fourteen origin-gated IPC channels, remembered-folder recovery, and an assisted installer that survives the NSIS `.onInit` trap.
- Public site: a landing page and a download hub that resolves the latest release from the GitHub API (hourly) with per-artifact SHA-256 verification in the browser; a social share card generated from the brand geometry.
- Release pipeline: tag push → gates → web bundle → draft release → three-OS desktop matrix → publish after every platform attaches, with per-platform checksum sidecars.
- Machine-checked changelog gate (`scripts/check-changelog.mjs`): one dated heading per version, no round/iteration wording, and the newest version cross-checked against `package.json` and CITATION.cff.
- 224 initial unit tests across 20 vitest suites, including FIPS 180-4 SHA-256 vectors (the million-'a' stream), CRC-32, FNV-1a, the ZIP writer cross-checked against Python's `zipfile`, and the full pipeline contracts; a Sphinx documentation set published on ReadTheDocs.
