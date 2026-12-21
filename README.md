<div align="center">

<img src="./public/android-chrome-512x512.png" alt="DupeXam logo" width="128" height="128" />

# DupeXam

> **Why the name?** *DupeXam* fuses **dupe** — the duplicate files the workbench exists to find — with **X** — the removal it exists to perform — and **am** — from **Hossam**, its author: the name keeps the find-then-remove contract front and center.

**The local-first duplicate-file workbench — scan, verify, select, and clean up duplicate files entirely on your machine.**

[![Live site](https://img.shields.io/badge/live_site-hossambalaha.github.io%2FDupeXam-0f6cbd?logo=github)](https://hossambalaha.github.io/DupeXam/) [![Version](https://img.shields.io/badge/version-0.3.0-green.svg)](./CHANGELOG.md) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE) [![Docs](https://img.shields.io/badge/docs-ReadTheDocs-8ca1af?logo=readthedocs)](https://dupexam.readthedocs.io/en/latest/) [![Tests](https://img.shields.io/badge/tests-351%2B-brightgreen)](#testing) [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?logo=github)](./CONTRIBUTING.md)

No uploads · No accounts · No telemetry from the workbench — everything runs in your browser or as a desktop app.

</div>

---

## Table of contents

- [What is DupeXam](#what-is-dupexam) · [Why DupeXam](#why-dupexam) · [Quick start](#quick-start) · [Desktop app](#desktop-app) · [Testing](#testing) · [Documentation](#documentation) · [Security and privacy](#security-and-privacy) · [Contributing](#contributing) · [Support the project](#support-the-project) · [License and citation](#license-and-citation) · [Author](#author)

## What is DupeXam

DupeXam finds and clears duplicate files entirely on your machine. The engine runs in a local worker pool over the folders you grant, reads bytes through the File System Access API (Chromium) or the directory input (Firefox, Safari 17+), and writes back only through the dispositions you confirm. The same workbench ships as a desktop app for Windows, macOS and Linux, and the Smart Organizer reorganizes a chaotic folder through eighteen deterministic techniques — no AI, no network.

## Why DupeXam

| Promise | How it is kept |
| --- | --- |
| Verification over trust | A five-stage pipeline — size grouping, a size-salted sampled quick checksum, an optional xxHash64 tier, the confirming full SHA-256, and optional byte-by-byte comparison. A false pair never reaches the results. |
| Destructive is recoverable | Every move writes a checksum-validated `.recovery` manifest (plus an IndexedDB copy) before the first byte moves; the same app replays it idempotently. |
| Deterministic, not "AI" | The organizer's eighteen techniques are fixed mathematics (Jaccard, MinHash-LSH, SimHash, entropy, color histograms, Markov profiles, visual dHash, audio fingerprints, keyframe cadence, …) running in the same worker pool, undoable in one click. |
| Full control | 21 keeper strategies with live previews, dry runs everywhere, typed confirmations for the irreversible actions, and an audit history of every operation. |
| The extras that matter | ZIP64 archives past 4 GiB and 65,535 entries, interrupted scans that resume at the exact stage offset, a secure-erase shred disposition, signed audit exports, standalone HTML/SQLite reports, and session snapshots — all local. |

The complete counted inventory lives in the [features overview](https://dupexam.readthedocs.io/en/latest/features-overview/) and [FEATURE-MATRIX.md](./FEATURE-MATRIX.md).

## Quick start

```bash
git clone https://github.com/HossamBalaha/DupeXam.git
cd DupeXam
bun install          # Bun 1.3.14 is the canonical manager (bun.lock is the lockfile)
bun run build
bun run start        # http://localhost:3458 — a busy port auto-increments
```

Open the workbench at `/ide/`, click **+ Add** in the Sources sidebar (or drop a folder over the workspace), then press **Scan** (`Ctrl+Enter`). For development: `bun run dev` (same port contract).

To rehearse safely, run `python3 scripts/MakeTestCorpus.py` and grant the generated `SampleLibrary/` folder: a deterministic 1,000-file corpus with 200 planted byte-identical duplicates and a ground-truth manifest to check the results against.

## Desktop app

Pre-built installers are on the [GitHub Releases](https://github.com/HossamBalaha/DupeXam/releases) page:

| OS | Installer | Portable |
| --- | --- | --- |
| Windows | `DupeXam-<version>-win-x64-Setup.exe` | `DupeXam-<version>-win-x64-Portable.exe` |
| macOS (arm64/x64) | `…-mac-<arch>-Setup.dmg` | `…-mac-<arch>-Portable.zip` |
| Linux | `…-linux-x64-Setup.deb` | `…-linux-x64-Portable.AppImage` |

The desktop build adds a native file layer on top of the browser engine: real disk paths, reveal-in-file-manager, the OS trash, verified moves, one-click recovery restores, a `dupexam://scan?path=…` deep link for automation, tray quick-scans, an optional Downloads watchdog, and a loopback-only webhook for home-lab dashboards. The [download hub](https://hossambalaha.github.io/DupeXam/download/) lists every artifact with SHA-256 verification commands.

**The binaries are not code-signed.** Windows SmartScreen and macOS Gatekeeper will show their standard caution prompt on first launch; verify the artifact against the release's `checksums-<platform>.txt`, then use *More info → Run anyway* / right-click → *Open*. Upgrades replace the old build in place and keep your settings, recovery manifests, and audit history.

To build it yourself:

```bash
bun run icons              # regenerate the favicon/ICO suite (only needed when the logo changes)
bun run build              # next build + copy-standalone
bun scripts/dereference-standalone.js
bunx electron-builder --win --publish never   # or --mac / --linux
```

The app also installs as a PWA from any Chromium browser (manifest and service worker ship in `public/`); the shell and the workbench function offline.

## Testing

```bash
bun run check   # lint + typecheck + the unit suites + the changelog gate, in one command
```

351 unit tests across 35 vitest files cover the digest cores (FIPS 180-4 SHA-256 vectors including the million-'a' stream, CRC-32, FNV-1a), the WGSL GPU mirror, the scanner and criteria compiler, the engine stages, the streaming quick-hash scheduler, the digest cache, the ZIP writer, the selector and settings contracts, the pickers, the grants machinery, and regression gates. CI runs on Bun and adds a production-server smoke test.

## Documentation

The full documentation lives on [ReadTheDocs](https://dupexam.readthedocs.io/en/latest/): the getting-started and onboarding guides, the scan/disposition/recovery walkthroughs, the organizer guide, the menus and settings reference catalogs, the architecture document, and the developer pages (testing, releasing, extending).

| Page | Contents |
| --- | --- |
| [Getting started](https://dupexam.readthedocs.io/en/latest/getting-started/) | Install, first scan, the first-time tour |
| [Organizer guide](https://dupexam.readthedocs.io/en/latest/guide/organizer/) | The eighteen techniques, thresholds, the preview tab |
| [Menus reference](https://dupexam.readthedocs.io/en/latest/reference/menus-reference/) | Every menu, item, submenu and toggle |
| [Settings reference](https://dupexam.readthedocs.io/en/latest/settings/) | Every tab and row, with defaults |
| [Keyboard shortcuts](https://dupexam.readthedocs.io/en/latest/shortcuts/) | The complete chord map |
| [Architecture](https://dupexam.readthedocs.io/en/latest/ARCHITECTURE-DOCUMENT/) | The engine, the state model, the deployment surfaces |

## Security and privacy

The workbench engine makes no network requests and collects no data: files are read from the handles you grant and written back only through the dispositions you confirm; settings live in `localStorage`, sessions and manifests in IndexedDB. The desktop shell scopes its IPC bridge to the exact local origin and routes external links through an http(s)-only opener.

The hosted GitHub Pages site (landing and download pages) is a separate surface: it carries a consent-gated Google Tag Manager measurement tag for page-visit counting and queries the GitHub Releases API to list downloads — see [docs/privacy.md](docs/privacy.md). Self-built artifacts (desktop or `bun run build`) ship no third-party scripts by construction.

Policies and reporting channel: [SECURITY.md](./SECURITY.md) · [docs/security.md](docs/security.md) · [docs/privacy.md](docs/privacy.md) · [DISCLAIMER.md](./DISCLAIMER.md).

## Contributing

Read [CONTRIBUTING.md](./CONTRIBUTING.md) first — the quick start, the layer rules, the coding standards, and the PR checklist. Community standards: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## Support the project

DupeXam is free and stays free (MIT). If you want to say thanks, buy the author a coffee — entirely optional, a voluntary tip processed by Buy Me A Coffee, not a purchase of anything, and non-refundable by the project.

<div align="center">

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-support%20the%20author-FFDD00?style=flat-square&logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/hossammbalaha)

<img src="./public/support/qr-code.png" alt="A QR code that opens the Buy Me A Coffee support page — scan it with a phone camera" width="160" height="160" />

*Scan the QR with a phone camera — it opens the support page directly.*

</div>

## License and citation

**License:** [MIT](./LICENSE) — © 2026 Hossam Magdy Balaha. The license grants the code; the DupeXam name and logo are project trademarks used to identify this software, and are not licensed for derivative branding. See [IP_NOTICE.md](./IP_NOTICE.md).

**Credits:** every open-source component DupeXam builds on is credited by name, role, and license in [ATTRIBUTION.md](./ATTRIBUTION.md).

Citation metadata lives in [CITATION.cff](./CITATION.cff):

```bibtex
@software{Balaha_DupeXam,
  author = {Balaha, Hossam Magdy},
  title = {DupeXam — the local-first duplicate file workbench},
  year = {2026},
  url = {https://github.com/HossamBalaha/DupeXam}
}
```

## Author

**Hossam Magdy Balaha** — AI researcher and senior full-stack / cross-platform engineer. Ph.D. candidate and Graduate Teaching Assistant (Bioengineering, University of Louisville); Assistant Lecturer (Mansoura University). Up-to-date CV: [hossambalaha.github.io](https://hossambalaha.github.io/).

| | |
| --- | --- |
| Website / CV | [hossambalaha.github.io](https://hossambalaha.github.io/) |
| Email | [h3ossam@gmail.com](mailto:h3ossam@gmail.com) |
| GitHub | [github.com/HossamBalaha](https://github.com/HossamBalaha) |
| Google Scholar | [scholar.google.com/…/S_EDE0QAAAAJ](https://scholar.google.com/citations?user=S_EDE0QAAAAJ&hl=en) |
| ORCID | [orcid.org/0000-0002-0686-4411](https://orcid.org/0000-0002-0686-4411) |
| LinkedIn | [linkedin.com/in/hossam-magdy-balaha](https://www.linkedin.com/in/hossam-magdy-balaha) |

If DupeXam helps you, please star the repository — it helps others find it. Made by [Hossam Magdy Balaha](https://hossambalaha.github.io/).
