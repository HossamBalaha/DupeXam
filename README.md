<div align="center">

<img src="./public/android-chrome-512x512.png" alt="DupeXam logo" width="128" height="128" />

# DupeXam

> **Why the name?** *DupeXam* takes the **Dupe** from *duplicate*, the **X** from *removal*, and the **-am** ending from *Hossam*.

### The local-first duplicate file workbench — five-stage checksum verification, 21 keeper strategies, recoverable dispositions and audit logging, restyled as an IDE, entirely in your browser or as a desktop app.

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/) [![React 19](https://img.shields.io/badge/React-19-61dafb?logo=react)](https://react.dev/) [![TypeScript](https://img.shields.io/badge/TypeScript-5_strict-3178c6?logo=typescript)](https://www.typescriptlang.org/) [![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwind-css)](https://tailwindcss.com/) [![Electron](https://img.shields.io/badge/Electron-45-9FEAF9?logo=electron&logoColor=white)](#%EF%B8%8F-desktop--installable-app) [![Bun](https://img.shields.io/badge/Bun-1.3-f9f1e5?logo=bun)](https://bun.sh/) [![Vitest](https://img.shields.io/badge/Vitest-3-6e9f18?logo=vitest)](https://vitest.dev/) [![Tests](https://img.shields.io/badge/tests-224%2B-brightgreen)](#-testing) [![WebGPU](https://img.shields.io/badge/Quick_hash-GPU_lane-8b5cf6)](#-the-detection-pipeline) [![File System Access API](https://img.shields.io/badge/Local--first-FSAAPI-059669)](#-what--why) [![PWA](https://img.shields.io/badge/PWA-installable-purple?logo=pwa)](./public/site.webmanifest) [![Version](https://img.shields.io/badge/version-0.1.0-green.svg)](./CHANGELOG.md) [![Docs](https://img.shields.io/badge/docs-ReadTheDocs-8ca1af?logo=readthedocs)](https://dupexam.readthedocs.io/en/latest/) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE) [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?logo=github)](./CONTRIBUTING.md) [![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-say_thanks-FFDD00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/hossammbalaha)

</div>

---

## 📖 Table of contents

- [What & why](#-what--why) · [Quick start](#-quick-start-5-minutes) · [Build](#-build-for-production-no-dev-server) · [Desktop & installable app](#%EF%B8%8F-desktop--installable-app) · [First-time user guide](#-first-time-user-guide)
- [Features](#-features) · [The detection pipeline](#-the-detection-pipeline) · [Keyboard shortcuts](#%EF%B8%8F-keyboard-shortcuts) · [Themes](#-themes) · [Settings reference](#%EF%B8%8F-settings-reference) · [Logo](#-logo) · [Project layout](#-project-layout) · [Security](#-security) · [Testing](#-testing) · [Contributing](#-contributing) · [Changelog](./CHANGELOG.md) · [License & citation](#-license--citation) · [Author](#-author)

### The documentation set

The full user + developer documentation is published from [`docs/`](./docs/) as a ReadTheDocs site built with **Sphinx** and the **Furo** theme ([`.readthedocs.yaml`](./.readthedocs.yaml) + [`docs/conf.py`](./docs/conf.py), plain-Markdown pages parsed by MyST — build locally with `pip install -r docs/requirements.txt && sphinx-build docs docs/_build/html`): getting started, the feature tour, per-workflow guides, settings, shortcuts, the developer guide and the reference set. The root holds `README.md` (orientation) and `CHANGELOG.md` (the release log); every detailed reference lives in ONE home — [`docs/`](./docs/):

| Document | Scope |
| --- | --- |
| [GETTING-STARTED](https://dupexam.readthedocs.io/en/latest/getting-started/) · [FEATURES-OVERVIEW](https://dupexam.readthedocs.io/en/latest/features-overview/) | The five-minute quickstart, and every feature the app ships, counted and grouped by area |
| [USER GUIDE](https://dupexam.readthedocs.io/en/latest/guide/scanning/) (scanning · results · strategies · dispositions · recovery · desktop · themes · performance · keyboard) | A focused page per workflow, from granting the first folder to restoring a move |
| [ARCHITECTURE](https://dupexam.readthedocs.io/en/latest/ARCHITECTURE-DOCUMENT/) | The load-bearing rules — the layer map, the store slices, the worker pool, the quality gates |
| [MENUS-REFERENCE](https://dupexam.readthedocs.io/en/latest/reference/menus-reference/) · [SHORTCUTS](https://dupexam.readthedocs.io/en/latest/shortcuts/) | Every menu, submenu and item in tables; every keyboard shortcut and gesture |
| [Settings reference](https://dupexam.readthedocs.io/en/latest/settings/) | Every setting, default, option and effect — the one-page catalog |
| [PROJECT-LAYOUT](https://dupexam.readthedocs.io/en/latest/reference/project-layout/) · [FILE-INVENTORY](https://dupexam.readthedocs.io/en/latest/reference/file-inventory/) | The annotated repository tree and the per-file responsibility map |
| [SAFETY](https://dupexam.readthedocs.io/en/latest/safety/) · [PRIVACY](https://dupexam.readthedocs.io/en/latest/privacy/) · [SECURITY](https://dupexam.readthedocs.io/en/latest/security/) · [ACCESSIBILITY](https://dupexam.readthedocs.io/en/latest/accessibility/) · [IP-NOTICE](https://dupexam.readthedocs.io/en/latest/ip-notice/) | The data-safety model, the local-first privacy statement, the security policy, the a11y suite, the IP notice |
| [CONTRIBUTING.md](./CONTRIBUTING.md) · [SECURITY.md](./SECURITY.md) · [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) · [DISCLAIMER.md](./DISCLAIMER.md) · [IP_NOTICE.md](./IP_NOTICE.md) | Contribution, security, conduct, warranty and IP policies |
| [FEATURE-MATRIX.md](./FEATURE-MATRIX.md) · [KNOWN-ISSUES.md](./KNOWN-ISSUES.md) | The code-first feature inventory (feature → implementation file) and the honest-limits list (deliberate decisions, platform constraints, workarounds) |

---

## 🤔 What & why

DupeXam is a **local-first duplicate file workbench that lives in the browser** (or on your desktop). There is no account, no cloud and no telemetry — the engine runs in a local worker pool over the folders you grant, reads real bytes through the File System Access API (Chromium) or the browser's directory input (Firefox, Safari 17+), and writes back only through the dispositions you explicitly confirm.

### What makes it different

- **Nothing is reported on trust.** Duplicate candidates survive a five-stage pipeline — size grouping, a size-salted sampled quick checksum (any of 8 algorithms, GPU-accelerated on WebGPU when available), an optional xxHash64 fast tier, the confirming full SHA-256, and an optional literal byte-by-byte comparison — so a false pair never reaches your results.
- **Every destructive step is recoverable by construction.** A move writes a checksum-validated `.recovery` manifest (plus an IndexedDB copy) BEFORE the first byte moves; the same app replays it to return every file to its exact original path, idempotently, with re-verification.
- **21 keeper strategies with a live preview.** Keep oldest / newest / canonical path / one-per-folder / protect-a-folder and 16 more — each with a worked example computed by the same code the app runs, applied only after a preview you confirm.
- **An IDE, not a form.** A seven-menu menubar, a resizable sources sidebar, a tabbed Scan / Results workspace, five results view modes (a virtualized table, group cards, a thumbnail gallery, biggest-wins, a beginner overview), a resizable output panel, a command palette and a first-run tour.
- **Engineered like infrastructure.** Strict-mode TypeScript, 224 unit tests across 20 suites, an enumeration checkpoint that resumes an interrupted scan, a cross-session digest cache, a live statistics grid with eight panels and five performance graphs, and 21 themes with an 11-switch accessibility suite.

## 🚀 Quick start (5 minutes)

### 1. Clone & install

```bash
git clone https://github.com/HossamBalaha/DupeXam.git
cd DupeXam
bun install # Bun 1.3.14 is the canonical manager (bun.lock is the lockfile).
```

`npm install` works too, but Bun is what the scripts assume.

### 2. Start the server

```bash
bun run build
bun run start
# → http://localhost:3458 — a busy port auto-increments (+1) until a free one is found.
```

For development:

```bash
bun run dev # the Turbopack dev server on the same port contract.
```

### 3. Grant a folder and scan

Open the workbench at `/ide/`, click **+ Add** in the Sources sidebar (or drop a folder anywhere over the workspace), pick a folder, then press **Scan** (`Ctrl+Enter`). The live progress card shows the pipeline stage, the eight statistics panels and the five performance graphs while it works; results land in the Results tab.

### 4. (Optional) Rehearse on a test corpus

Help ▸ **Rehearse safely with the test corpus…** walks the whole safe-first path: `python3 scripts/MakeTestCorpus.py` builds a deterministic 1,000-file corpus (200 planted byte-identical duplicates, ~171 B to ~1.9 MB) inside `SampleLibrary/` with a `ground-truth.csv` / `ground-truth.json` manifest — grant that folder with Min size 0 B and verify the Results tab against the planted truth without touching a real file.

### 5. (Optional) Run it as a desktop app

```bash
bun run desktop # an app-mode window over the production server.
```

Or grab a pre-built installer from the [Desktop & installable app](#%EF%B8%8F-desktop--installable-app) section below.

## 📦 Build for production (no dev server)

```bash
bun run build # next build + copy-standalone (public/ + .next/static into .next/standalone/).
bun run start # scripts/server.mjs — the standalone server on the port launcher
#               (default 3458, +1 while busy; PORT=… or --port pins it).
# → http://localhost:3458
```

The GitHub Pages site (the landing page, the download hub and the workbench at `/ide/`) is exported statically by the Pages workflow — `NEXT_OUTPUT=export NEXT_PAGES_BASE=/DupeXam/` — and deploys to `https://hossambalaha.github.io/DupeXam/`.

## 🖥️ Desktop & installable app

DupeXam ships as native desktop builds — a portable executable and an assisted installer for every OS — with a native file layer on top of the browser engine: real disk paths, reveal-in-file-manager, the OS trash, verified moves and one-click recovery restores. The full packaging walkthrough lives in the [Desktop guide](https://dupexam.readthedocs.io/en/latest/guide/desktop/).

1. **Pre-built Desktop Releases (Recommended)** — download from the **GitHub Releases** page (see [CHANGELOG.md](./CHANGELOG.md) for release notes):

- **Windows**: `DupeXam-<version>-win-x64-Setup.exe` (installer) or `DupeXam-<version>-win-x64-Portable.exe` (portable)
- **macOS**: `DupeXam-<version>-mac-<arch>-Setup.dmg` (installer) or `DupeXam-<version>-mac-<arch>-Portable.zip` (portable `.app`, arm64 + x64)
- **Linux**: `DupeXam-<version>-linux-x64-Setup.deb` (Debian/Ubuntu installer) or `DupeXam-<version>-linux-x64-Portable.AppImage` (portable)
- The website's download hub (`/download/`) lists every artifact with its SHA-256 verification commands, the install steps and the system requirements.

> **⚠️ "Unknown source" / "unidentified developer" warning on first launch?** The release binaries are built by GitHub Actions but are **not code-signed** (no purchased signing certificate), so Windows SmartScreen and macOS Gatekeeper show their standard caution prompt — expected for unsigned builds, not a corrupted download. Every release ships `checksums-<platform>.txt` with the SHA-256 hashes: verify with `Get-FileHash` (PowerShell), `shasum -a 256` (macOS) or `sha256sum` (Linux), then open past the prompt — Windows: *More info → Run anyway*; macOS: right-click the app → *Open*. The icon the download shows **while it is still in flight** is the browser's own placeholder (a `.part` / `.crdownload` file carries no embedded icon) — the real DupeXam icon appears the moment the download completes; the download hub's icon-phase table walks through every phase.

> **⬆️ Upgrading — what happens to older versions?** Installing a newer build **replaces** the old one: the **Windows Setup** (assisted NSIS installer) detects the existing installation, announces the replacement, and preserves your settings, recovery manifests and audit history (they live under your user profile — an uninstall never deletes them; `deleteAppDataOnUninstall: false`). The **portable** builds are standalone files (replace the old one; the Windows portable keeps its settings in a `data/` folder next to the executable). The macOS **DMG** drag-to-`/Applications` asks Finder to **Replace**; the Linux **`.deb`** upgrades in place with `sudo apt install ./DupeXam-…-Setup.deb`.

2. **Build it yourself** — the four-stage chain (each stage feeds the next, every stage independently rerunnable):

```bash
python scripts/gen-favicons.py && bun run build && bun scripts/dereference-standalone.js && bunx electron-builder --win --publish never
# swap --win for --mac / --linux, or use the bundled alias: bun run desktop:build
```

| Stage | Command | What it produces |
| --- | --- | --- |
| 1 — Icons | `python scripts/gen-favicons.py` | The favicon suite, the web `favicon.ico`, the desktop `icon.ico` (16–256 px, self-verified) and the transparent `splash-logo.png`, all from `public/logo.svg` |
| 2 — Web build | `bun run build` | The production Next.js build + the `.next/standalone/` tree the shell boots |
| 3 — Dereference | `bun scripts/dereference-standalone.js` | A standalone tree with every symlink replaced by its real target (asar cannot follow symlinks out of the archive) |
| 4 — Package | `bunx electron-builder --win --publish never` | `dist-desktop/` portable + installer artifacts for the chosen OS |

3. **PWA** — install as an application from any Chromium browser (the manifest and service worker ship in `public/`); the offline shell and the workbench keep functioning without a network connection.

## 🧭 First-time user guide

> **New to DupeXam?** An eight-step spotlight tour starts on the very first launch; reopen it any time from Help ▸ Guided tour or the `/ide/?tour=1` link.

1. **Grant a folder** — click **+ Add** in the Sources sidebar, or drop a folder anywhere over the workspace. On Chromium the grant is a full read/write handle (File System Access API); on Firefox and Safari the folder stages read-only and write dispositions degrade to verified ZIP exports (Delete is refused with the reason, never silently).
2. **Set the criteria** — size bounds, an extension allow-list, exclude patterns (tick `node_modules`, `.git`, caches… from the menu), hidden-file and zero-byte skips, and the optional similar-matching pass. Every criterion's **?** help card pins open on click and explains the mechanism.
3. **Scan** (`Ctrl+Enter`) — the live card tracks each stage; the CPU &amp; lanes panel names the CPU cores, the auto governor and the live worker allocation; the GPU accelerator panel names the adapter, the jobs served and the dispatch batching; the graphs row charts the last minute (items/s, read rate, lanes, GPU dispatches, cache-served digests).
4. **Pick a strategy** — Selection ▸ Strategies (or the ribbon's strategy cluster): 21 keeper strategies in seven categories, each with a preview and a worked example. The tick (keeper) and cross (next disposition) marks agree across every view mode.
5. **Act** — Move (recoverable), Trash (the OS trash on desktop) or Delete (a typed `DELETE` confirmation), each with a dry-run toggle, a progress bar with "Cancel the rest", and an audit-history entry.

<details> <summary><b>💡 Tips for beginners</b></summary>

- **Want a safe rehearsal?** Help ▸ **Rehearse safely with the test corpus…** — the deterministic 1,000-file SampleLibrary with its ground-truth manifest (or `python3 scripts/MakeTestCorpus.py` from the repo root).
- **Interrupted by a reboot?** The enumeration checkpoint persists — the Sources sidebar offers to resume instead of re-walking the tree.
- **Re-scanning an unchanged tree?** The persistent digest cache reuses every digest it can validate (path + size + mtime) — the Cache panel names the bytes never read.
- **On Firefox or Safari?** Scans work fully; only write dispositions degrade (verified ZIP exports + the recovery manifest).
- **Lost the Results tab?** `Ctrl+2` returns to it; `Ctrl+K` opens the command palette; `?` shows every shortcut.

</details>

---

## ✨ Features

The counted inventory — every feature by area, with where it lives — ships as the [features overview](https://dupexam.readthedocs.io/en/latest/features-overview/); the highlights:

| Area | What you get |
| --- | --- |
| 🔍 Detection | 5 pipeline stages, 8 quick-hash algorithms, GPU quick hashing (WebGPU), a fast xxHash64 tier, optional literal byte verification |
| ⚡ Performance | Enumeration checkpoints, a cross-session digest cache, enumeration-overlap hashing (the quick stage starts part-done), an auto worker governor (1–32 lanes), a liveness watchdog, read-ahead IO |
| 🗂 Results | 5 view modes (virtualized table, group cards, thumbnail gallery, biggest-wins, beginner overview), one filter pipeline, the tick/cross mark model, a wasted-by-folder treemap |
| 🎯 Selection | 21 keeper strategies in 7 categories, live previews, worked examples, per-group pins, selection set operations with one-click undo |
| ♻️ Dispositions | Move (checksum-validated `.recovery` manifests), Trash (the OS trash on desktop), Delete (typed confirmation) — dry run everywhere, audit history in IndexedDB |
| 📤 Export | 8 formats (CSV, JSON, HTML, Markdown, SQL, TSV, XML, log), the criteria stamp and the keeper/selected mark column embedded |
| 🧭 Chrome | 7-menu menubar, resizable sidebar + output panel, command palette (`Ctrl+K`), settings dialog with flat search, guided tour + app wizard, 21 themes |
| ♿ Accessibility | 11 switches including color-vision simulation, text scaling 90–130%, dyslexia-friendly font, large click targets |
| 🖥️ Desktop | Windows portable + NSIS, macOS DMG + zip (arm64/x64), Linux AppImage + deb, `dupexam://` deep links, OS trash, real disk paths |

## 🔍 The detection pipeline

Every pair that reaches the Results tab survived all five stages — the full contract lives in the [architecture document](https://dupexam.readthedocs.io/en/latest/ARCHITECTURE-DOCUMENT/) and the [performance guide](https://dupexam.readthedocs.io/en/latest/guide/performance/):

```mermaid
flowchart TB
  subgraph Row1[" "]
    direction LR
    R[Granted roots] --> E[Enumerate<br/>walk + filters + checkpoint]
    E --> S[1 · Size grouping]
    S --> Q[2 · Quick checksum<br/>head/middle/tail 64 KB · 8 algos · GPU lane]
  end
  subgraph Row2[" "]
    direction LR
    F[2b · Fast tier<br/>xxHash64, optional] --> H[3 · Full SHA-256<br/>the confirming digest]
    H --> G[4 · Grouping<br/>exact groups]
  end
  subgraph Row3[" "]
    direction LR
    V[5 · Byte verification<br/>optional, literal compare] --> SIM[Similar matching<br/>optional, scored 0–100]
    SIM --> OUT[The Results tab]
  end
  Q --> F
  G --> V
  style Q fill:#0f7b6c,color:#fff
  style H fill:#059669,color:#fff
```

| Stage | Reads | Eliminates | Survives to |
| --- | --- | --- | --- |
| Size grouping | nothing (metadata) | every file with a unique size | the quick checksum |
| Quick checksum | head + middle + tail 64 KB windows | different-size-salt or different-window files | the fast tier / full hash |
| Fast tier (optional) | the whole file (xxHash64) | quick-colliding files with different bytes | the full hash |
| Full SHA-256 | the whole file | everything not byte-identical | grouping |
| Byte verification (optional) | the whole file, literally | astronomically unlikely digest collisions | the results |
| Similar matching (optional) | perceptual image hashes + metadata | nothing — it *adds* scored near-match groups | the results (marked `~`) |

## ⌨️ Keyboard shortcuts

The headliners (the full map lives in the [shortcuts reference](https://dupexam.readthedocs.io/en/latest/shortcuts/) and the `?` dialog):

| Shortcut | Action |
| --- | --- |
| `Ctrl+Enter` | Run the scan |
| `Ctrl+K` | Command palette |
| `Ctrl+,` | Settings |
| `Ctrl+1` / `Ctrl+2` | Scan / Results tab |
| `Ctrl+B` / `Ctrl+J` | Sidebar / output panel |
| `Ctrl+A` | Select all but each group's keeper |
| `Ctrl+Z` | Undo a bulk selection change |
| `/` or `F3` | Focus the results filter |
| `Alt+T` / `Shift+Alt+T` | Flip light/dark / cycle the 21 themes |
| `Alt+F` | Focus mode (hide every panel) |
| `?` | The shortcuts dialog |

## 🎨 Themes

21 themes serialized to CSS variables — the DupeXam light/dark pair, GitHub, Dracula, Nord, Gruvbox, Solarized, Monokai, Cyberpunk, Matrix, the High-Contrast pair and more — plus a custom-theme creator, four font families (the self-hosted JetBrains Mono included), text scaling 90–130% and three density modes. `Alt+T` flips light/dark instantly; `Shift+Alt+T` cycles the whole set. The [themes guide](https://dupexam.readthedocs.io/en/latest/guide/themes/) catalogs every palette.

## ⚙️ Settings reference

Every setting, default, option and effect ships as the one-page [settings catalog](https://dupexam.readthedocs.io/en/latest/settings/) — nine tabs (Appearance, Accessibility, Interface, Behavior, Performance, Scan, Notifications, Data, Desktop), export/import/reset, a flat search that jumps and ring-highlights the row, and a "Stored locally" badge. The Desktop tab (port, update channel, GPU/ANGLE fallback) drives the Electron shell through the desktop bridge.

## 🎨 Logo

One source — [`public/logo.svg`](./public/logo.svg) — generates every derivative through [`scripts/gen-favicons.py`](./scripts/gen-favicons.py): the favicon suite (16/32/96/192/512 + apple-touch + mstile), the web `favicon.ico`, the desktop `icon.ico` (16–256 px, assembled and verified byte-by-byte so a degenerate icon can never kill packaging) and the transparent `splash-logo.png`. The packager embeds the 512 px PNG as the executable/installer/bundle icon (the at-least-256 px source the packager requires). The [logo story and usage terms](https://dupexam.readthedocs.io/en/latest/ip-notice/) live in the docs.

## 📁 Project layout

The annotated tree with a note on every file ships as the [project-layout reference](https://dupexam.readthedocs.io/en/latest/reference/project-layout/); the shape:

```text
DupeXam/
├── src/app/            The routes — the landing page, the /download hub, the /ide workbench.
├── src/components/     dupexam/ (the IDE chrome, 19 modules) · site/ (the public shell) · ui/ (9 primitives).
├── src/lib/dupexam/    The engine — 24 modules: scanner, pipeline, selector, executor, results, …
├── tests/              The vitest suites (20 files, 224 tests).
├── scripts/            dev, server, desktop, the icon generator, the corpus builder, the zip builder.
├── public/             The generated icon suite, the support QR, the PWA kit, robots, sitemap.
├── docs/               The Sphinx documentation set (guide/ · reference/ · developer/).
├── .github/            The bun-based CI / Pages / Release / Desktop workflows + funding + templates.
└── (root meta)         electron-main.js + preload.js (the desktop shell), LICENSE, CITATION.cff, …
```

## 🔒 Security

No network calls, no telemetry, no accounts: files are read from the handles you grant and written back only through the dispositions you confirm; settings live in `localStorage`, sessions and manifests in IndexedDB. The web app ships a restrictive CSP, a frame-buster and per-response hardening headers; the desktop shell scopes its bridge to the exact local origin and routes external links through an http(s)-only opener. The policy and the reporting channel: [SECURITY.md](./SECURITY.md) · [docs/security.md](docs/security.md) · [docs/privacy.md](docs/privacy.md).

## 🧪 Testing

```bash
bun run check # lint + typecheck + the unit suites + the changelog gate, in one command.
```

224 unit tests across 20 vitest files cover the digest cores (FIPS 180-4 SHA-256 vectors including the million-'a' stream, CRC-32, FNV-1a), the WGSL GPU mirror, the scanner and criteria compiler, the engine stages, the streaming quick-hash scheduler, the live-scan contracts, the digest cache, the ZIP writer, the selector and settings contracts, the pickers, the grants machinery, and the regression gates. The gates run on bun in CI (`bun install --frozen-lockfile` → test → build → lint → typecheck, plus the production-server smoke on port 3458).

### 🚦 How a tag becomes a release

The five workflow files in `.github/workflows/` — what starts each one and what it does:

| Workflow | Starts on | What it does |
| --- | --- | --- |
| **CI** (`ci.yml`) | every push / pull request / manual run | install on the frozen lockfile → test → build → lint → typecheck, plus the HTTP-200 smoke on the production server at port 3458 |
| **Release** (`release.yml`) | a `v*` tag push (or a manual run) | re-runs the full verification gate → builds the web bundle + the delivery archive → creates the **draft** release with the changelog section → dispatches the desktop matrix on the same tag ref |
| **Release desktop** (`release-desktop.yml`) | dispatched by Release (or a manual run — it deliberately carries no tag trigger, so the two never race) | builds the Electron app on the windows/ubuntu/macos runners → **uploads every Portable/Setup pair as workflow artifacts on the Actions run** → attaches the binaries, the update feeds and `checksums-<platform>.txt` to the release → a final **Publish** job flips the draft only after every platform attached |
| **Pages** (`pages.yml`) | a `main` push touching the site / a published release / manual | statically exports the landing page, the download hub and the `/ide/` workbench to GitHub Pages (the download hub re-bakes the latest-release data, so it advertises the new version) |
| **CodeQL** (`codeql.yml`) | push / pull request / a weekly schedule / manual | the javascript + python security analysis over the browser sources |

```mermaid
flowchart LR
  T[🏷️ Tag push vX.Y.Z] --> V[Release · verify<br/>lint · typecheck · tests · changelog gate]
  V --> B[Release · build<br/>web bundle + delivery archive]
  B --> D[Release · draft<br/>the draft release exists]
  D --> M[🖥️ Desktop matrix<br/>win · linux · macos]
  M --> U[📦 Workflow artifacts<br/>on the Actions run]
  M --> A[🔗 Attach binaries + feeds<br/>+ checksums to the release]
  A --> P[✅ Publish<br/>the draft flips after<br/>every platform attached]
  P --> W[🌐 Pages rebuild<br/>the download hub refreshes]
  style T fill:#1f6feb,color:#fff
  style P fill:#059669,color:#fff
```

## 🤝 Contributing

Read [CONTRIBUTING.md](./CONTRIBUTING.md) first — the quick start, the layer rules, the coding standards and the PR checklist. Community standards: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## 📄 License & citation

**License:** [MIT](./LICENSE) — © 2026 Hossam Magdy Balaha.

**Intellectual property:** the code is open, the **ideas are not** — the concepts, architectures, interaction designs, workflows and trade dress behind DupeXam remain the author's exclusive intellectual property, and **no patent license is granted**. Read [IP_NOTICE.md](./IP_NOTICE.md) for the full plain-language statement of what is open, what is reserved, and what needs written permission.

**Credits:** every open-source component DupeXam builds on is credited by name, role and license in [ATTRIBUTION.md](./ATTRIBUTION.md).

**Citation:** the machine-readable metadata lives in [CITATION.cff](./CITATION.cff) — cite via your tooling's "Citation" dialog or:

```bibtex
@software{Balaha_DupeXam,
  author = {Balaha, Hossam Magdy},
  title = {DupeXam — the local-first duplicate file workbench},
  year = {2026},
  url = {https://github.com/HossamBalaha/DupeXam}
}
```

## 👤 Author

<div align="center">

### Hossam Magdy Balaha

AI researcher & senior full-stack / cross-platform engineer · Ph.D. candidate & Graduate Teaching Assistant (Bioengineering, University of Louisville) · Assistant Lecturer (Mansoura University) · medical image analysis, deep learning & explainable-AI researcher, engineer, and educator — h-index 30 with 3,000+ citations (Google Scholar, Dec 2026), Top 2% Scientists Globally (2025 & 2026), Top-1000 Scholar 2026, UofL Student Champion 2025–2026, ICPR 2024 Best Student Paper, author of "The AI Starter Kit: From Data to Models with Python, Vol. 1" (KDP, 2025) and "Statistical Inference for Artificial Intelligence Experiments, Vol. 1" (KDP, 2026).

**Degrees, appointments, publications, and citation metrics change over time — the up-to-date CV is always at [hossambalaha.github.io](https://hossambalaha.github.io/).**

|                     |                                                                                                   |
|---------------------|---------------------------------------------------------------------------------------------------|
| 🌐 **Website / CV** | [hossambalaha.github.io](https://hossambalaha.github.io/)                                         |
| 📧 **Email**        | [h3ossam@gmail.com](mailto:h3ossam@gmail.com)                                                     |
| 🐙 **GitHub**       | [github.com/HossamBalaha](https://github.com/HossamBalaha)                                        |
| 🎓 **Google Scholar** | [scholar.google.com/…/S_EDE0QAAAAJ](https://scholar.google.com/citations?user=S_EDE0QAAAAJ&hl=en) |
| 🆔 **ORCiD**       | [orcid.org/0000-0002-0686-4411](https://orcid.org/0000-0002-0686-4411)                            |
| 💼 **LinkedIn**     | [linkedin.com/in/hossam-magdy-balaha](https://www.linkedin.com/in/hossam-magdy-balaha)            |

</div>

---

<div align="center">

**⭐ If DupeXam helps you, please star the repo — it helps others find it.**

DupeXam is free and stays free (MIT). If it saves you disk space and you want to say
thanks: [☕ buy me a coffee](https://www.buymeacoffee.com/hossammbalaha) — entirely optional, never required. The Help
menu's **Support The Project ☕** item opens the in-app coffee-QR dialog, and the site footer carries
the same QR — click the footer's small QR to open an enlarged, phone-scannable viewer.

<div align="center">
  <a href="https://www.buymeacoffee.com/hossammbalaha" title="Support the project — an optional coffee on Buy Me A Coffee">
    <img src="./public/support/qr-code.png" alt="The DupeXam support QR — scan it with a phone camera to open the Buy Me A Coffee page" width="140" height="140"/>
  </a>
</div>

Made with ❤️ by [Hossam Magdy Balaha](https://hossambalaha.github.io/)

</div>
