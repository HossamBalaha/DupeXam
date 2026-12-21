# Release workflow

```{admonition} TL;DR
:class: tip
From version bump to tagged archive in five steps: update the version in its five carriers (package.json, src/lib/dupexam/config.ts, CITATION.cff, docs/conf.py, and the service-worker cache name in public/sw.js), write the changelog, run the bun run check gate, tag vX.Y.Z so the Release and Release-desktop workflows publish the delivery archive and the desktop installers with their per-platform checksums files, then verify the Pages deployment. The page also details the desktop chain (the committed icon suite, build, symlink dereference, electron-builder — `bun run desktop:build`, no Python needed), the local-vs-CI flag table, the self-verifying ICO generator (`bun run icons`, only when the logo changes), and the wine requirement for building the Windows NSIS target on Linux.
```

{guilabel} From version bump to tagged archive.

1. Decide the version (SemVer). Update it in every carrier: `package.json`, `src/lib/dupexam/config.ts` (`APP_VERSION`), `CITATION.cff`, `docs/conf.py`, and the service-worker cache name in `public/sw.js`.
2. Update `CHANGELOG.md` under the version heading with the release notes.
3. Run every gate: `bun run check` — lint, typecheck (`tsc --noEmit`), and the vitest suites in one command.
4. Commit, then tag `vX.Y.Z`. The **Release** workflow (`release.yml`) picks the tag up, runs the full verification gate, leaves the delivery archive to a manual `bun run zip`, drafts the release with the changelog section — and only once that draft exists, dispatches **Release desktop** (`release-desktop.yml`, which deliberately carries no tag trigger of its own) on the same tag ref. The desktop matrix builds the Electron installers on the ubuntu, windows and macos runners, uploads every Portable/Setup pair as workflow artifacts on the Actions run, and attaches the binaries, the `latest*.yml` update feeds, the `.blockmap` delta files and the per-platform `checksums-<platform>.txt` SHA-256 file to the GitHub Release (see [Desktop app](../guide/desktop.md)). A final publish job flips the draft only after every platform attached — publishing stays a reviewed, human-visible act.
5. Verify the Pages deployment of the new version — the Pages workflow builds the real application tree (the landing page, the download hub, the workbench at `/ide/`) with bun and deploys it.

The CI workflow (`ci.yml`) runs on every push and pull request with the same bun gate — install on the frozen lockfile, test, build, lint, typecheck, and an HTTP-200 smoke on the production server at port 3458 — so a broken gate stops the release before the tag.

```{mermaid}
sequenceDiagram
  participant Dev as The maintainer
  participant CI as CI (every push)
  participant R as Release (the tag)
  participant D as Release desktop (the matrix)
  Dev->>CI: push — the gates run
  CI->>CI: lint · typecheck · tests · build ·<br/>the HTTP-200 smoke on :3458
  Dev->>R: tag vX.Y.Z
  R->>R: verify → build → the delivery archive
  R->>R: create the DRAFT release
  R->>D: dispatch (the draft exists first)
  D->>D: build the matrix<br/>(win · linux · macos)
  D->>D: attach binaries + feeds +<br/>.sha256 checksums
  D->>R: publish — the draft flips only<br/>after every platform attached
```


```{mermaid}
sequenceDiagram
  participant Dev as The maintainer
  participant CI as CI (every push)
  participant R as Release (the tag)
  participant D as Release desktop (the matrix)
  Dev->>CI: push — the gates run
  CI->>CI: lint · typecheck · tests · build ·<br/>the HTTP-200 smoke on :3458
  Dev->>R: tag vX.Y.Z
  R->>R: verify → build → the delivery archive
  R->>R: create the DRAFT release
  R->>D: dispatch (the draft exists first)
  D->>D: build the matrix<br/>(win · linux · macos)
  D->>D: attach binaries + feeds +<br/>checksums-<platform>.txt
  D->>R: publish — the draft flips only<br/>after every platform attached
```


## The desktop pipeline behind the release

The desktop runners build through the same four-stage chain a local build uses — the icons are committed to `public/`, so the icon stage only reruns when the logo itself changes:

```bash
bun run desktop:build            # = the three stages below, in order (no Python needed)
#   bun run build                     → the production build + .next/standalone/
#   bun scripts/dereference-standalone.js → every standalone symlink → a real copy (asar-safe)
#   bunx electron-builder --win --publish never → dist-desktop/: the Portable.exe + Setup.exe pair
bun run icons                    # OPTIONAL — only when the logo changes: favicon.ico · icon.ico · splash-logo.png (from public/logo.svg); the committed suite is the packaging source of truth
```

| Local flag | CI flag | Meaning |
| --- | --- | --- |
| `--publish never` | `--publish never` (both) | Local keeps the artifacts in `dist-desktop/`; CI builds the same way and the release step attaches the binaries + update feeds + checksums to the GitHub Release — one publisher, no draft-release race, and manual runs export the artifacts without needing a tag |
| `--win` | `--win` / `--linux` / `--mac` per matrix runner | One platform locally, the whole matrix in CI |

The icon stage assembles the ICO containers byte-by-byte and self-verifies their directories (`scripts/gen-favicons.py` re-reads every written file and exits non-zero on a wrong entry set): under current Pillow its predecessor's Pillow-writer call degenerated `public/icon.ico` into a single 16×16 entry, electron-builder rejected the run with "Icon must be at least 256×256 pixels", and the chain exported nothing — the verification now fails at the source, before any packaging step spends minutes on a doomed run.

A **local** Windows build runs the chain as-is on Windows; building the Windows targets from Linux or macOS additionally needs `wine` for the NSIS step (electron-builder's documented requirement — the CI matrix avoids it by building each platform on its own runner, and the portable target itself needs no wine). Every release ships the per-platform `checksums-<platform>.txt` SHA-256 file; the release body explains the unsigned-build prompt and the per-platform verify commands (see [Desktop app](../guide/desktop.md)).
