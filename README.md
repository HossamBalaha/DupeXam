<div align="center">

<img src="./public/android-chrome-512x512.png" alt="DupeXam logo" width="128" height="128" />

# DupeXam

> **Why the name?** *DupeXam* fuses **dupe** — the duplicate files the workbench exists to find — with **X** — the removal it exists to perform — and **am** — from **Hossam**, its author: the name keeps the find-then-remove contract front and center.

### The local-first duplicate-file workbench — scan, verify, select, and clean up duplicate files entirely on your machine.

[![Live site](https://img.shields.io/badge/live_site-hossambalaha.github.io%2FDupeXam-0f6cbd?logo=github)](https://hossambalaha.github.io/DupeXam/) [![Version](https://img.shields.io/badge/version-0.3.0-green.svg)](./CHANGELOG.md) [![Next.js 16](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/) [![React 19](https://img.shields.io/badge/React-19-61dafb?logo=react)](https://react.dev/) [![TypeScript 5](https://img.shields.io/badge/TypeScript-5_strict-3178c6?logo=typescript)](https://www.typescriptlang.org/) [![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwindcss)](https://tailwindcss.com/) [![Electron 45](https://img.shields.io/badge/Electron-45-47848f?logo=electron)](https://www.electronjs.org/) [![Bun 1.3](https://img.shields.io/badge/Bun-1.3-f9f1e5?logo=bun)](https://bun.sh/) [![Vitest 3](https://img.shields.io/badge/Vitest-3-6e9f18?logo=vitest)](https://vitest.dev/) [![Tests](https://img.shields.io/badge/tests-383-brightgreen)](#testing) [![PWA](https://img.shields.io/badge/PWA-offline--ready-a040fa?logo=pwa--dot--tech)](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps) [![A11y](https://img.shields.io/badge/a11y-11_switches-blueviolet)](https://dupexam.readthedocs.io/en/latest/accessibility/) [![Docs](https://img.shields.io/badge/docs-ReadTheDocs-8ca1af?logo=readthedocs)](https://dupexam.readthedocs.io/en/latest/) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?logo=opensourceinitiative)](./LICENSE) [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?logo=github)](./CONTRIBUTING.md) [![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-say_thanks-FFDD00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/hossammbalaha)

No uploads · No accounts · No telemetry from the workbench — everything runs in your browser or as a desktop app.

</div>

---

## 📖 Table of contents

- [What & why](#what--why) · [Quick start](#quick-start-5-minutes) · [Build for production](#build-for-production-no-dev-server) · [Desktop & installable app](#desktop--installable-app) · [First-time user guide](#first-time-user-guide) · [Features](#features) · [Keyboard shortcuts](#keyboard-shortcuts) · [Themes](#themes) · [Settings reference](#settings-reference) · [Integration contracts](#integration-contracts) · [Logo](#logo) · [Project layout](#project-layout) · [Security](#security) · [Testing](#testing) · [Contributing](#contributing) · [License & citation](#license--citation) · [Author](#author)

### The documentation set

| Surface | Link |
| --- | --- |
| The manual (ReadTheDocs) | [dupexam.readthedocs.io](https://dupexam.readthedocs.io/en/latest/) — the getting-started guide, every user-guide page, the reference catalogs, the developer pages |
| The live workbench | [hossambalaha.github.io/DupeXam](https://hossambalaha.github.io/DupeXam/) — the landing page, the download hub, the in-browser IDE |
| The counted inventory | [FEATURE-MATRIX.md](./FEATURE-MATRIX.md) — every feature mapped to its implementation file |

## 🤔 What & why

DupeXam finds and clears duplicate files entirely on your machine. The engine runs in a local worker pool over the folders you grant, reads bytes through the File System Access API (Chromium) or the directory input (Firefox, Safari 17+), and writes back only through the dispositions you confirm. The same workbench ships as a desktop app for Windows, macOS and Linux, and the Smart Organizer reorganizes a chaotic folder through eighteen deterministic techniques — no AI, no network.

| Promise | How it is kept |
| --- | --- |
| Verification over trust | A five-stage pipeline — size grouping, a size-salted sampled quick checksum, an optional xxHash64 tier, the confirming full SHA-256, and optional byte-by-byte comparison. |
| Destructive is recoverable | Every move writes a checksum-validated `.recovery` manifest before the first byte moves; the same app replays it idempotently. |
| Deterministic, not "AI" | The organizer's eighteen techniques are fixed mathematics (Jaccard, MinHash-LSH, SimHash, entropy, color histograms, Markov profiles, visual dHash, …). |
| Full control | 21 keeper strategies with live previews, dry runs everywhere, typed confirmations for the irreversible actions, and an audit history of every operation. |

The deeper walkthroughs live in the manual: [what a scan actually reads](https://dupexam.readthedocs.io/en/latest/guide/scanning/), the [safety model](https://dupexam.readthedocs.io/en/latest/safety/), and the [recovery contract](https://dupexam.readthedocs.io/en/latest/guide/recovery/).

## 🚀 Quick start (5 minutes)

```bash
git clone https://github.com/HossamBalaha/DupeXam.git
cd DupeXam
bun install          # Bun 1.3.14 is the canonical manager (bun.lock is the lockfile)
bun run build        # worker bundles + next build + the standalone tree
bun run start        # http://localhost:3458 — a busy port auto-increments
```

Open the workbench, drop a folder onto the Sources sidebar (or pick one), press **Scan**, and the staged pipeline (size → quick checksum → full SHA-256 → optional byte verify) reports every duplicate group with its reclaimable bytes. Tick the keeper, cross the copies, and Move / Trash / Delete — each disposition previews its exact plan first. The [onboarding guide](https://dupexam.readthedocs.io/en/latest/guide/onboarding/) walks the whole first session with screenshots.

## 📦 Build for production (no dev server)

```bash
bun run build        # the static worker bundles, then next build, then the standalone tree
bun run start        # serves the standalone build (port 3458, auto-incrementing)
```

`bun run dev` starts the dev server (the same port rule). The [developer pages](https://dupexam.readthedocs.io/en/latest/developer/extending/) describe the build chain, the test corpus generator, and the release workflow.

## 🖥️ Desktop & installable app

Pre-built installers are on the [GitHub Releases](https://github.com/HossamBalaha/DupeXam/releases) page — every artifact carries a SHA-256 checksum sidecar, and the [download hub](https://hossambalaha.github.io/DupeXam/download/) lists them with in-browser verification:

| OS | Installer | Portable |
| --- | --- | --- |
| Windows | `DupeXam-<version>-win-x64-Setup.exe` | `DupeXam-<version>-win-x64-Portable.exe` |
| macOS (arm64/x64) | `…-mac-<arch>-Setup.dmg` | `…-mac-<arch>-Portable.zip` |
| Linux | `…-linux-x64-Setup.deb` | `…-linux-x64-Portable.AppImage` |

The desktop build adds a native file layer (real disk paths, reveal-in-file-manager, the OS trash, verified moves, one-click recovery restores, the `dupexam://scan?path=…` deep link). **The binaries are not code-signed** — verify against the release checksums, then open past the unsigned-build prompt. The full install story (the icon-phase table, the checksum commands, the upgrade contract) lives on the [desktop guide](https://dupexam.readthedocs.io/en/latest/guide/desktop/). To build it yourself:

```bash
python scripts/gen-favicons.py    # regenerate the favicon/ICO suite (only when the logo changes)
bun run build                     # worker bundles + next build + copy-standalone
bun scripts/dereference-standalone.js
bunx electron-builder --win --publish never   # or --mac / --linux
```

The app also installs as a PWA from any Chromium browser; the shell and the workbench function offline.

## 🧭 First-time user guide

The first run walks the same contract the manual carries: the app wizard (the real-scan promise, the criteria, a theme, the safety reminders) finishes into an eight-step spotlight tour of the workbench — also reachable any time at `/ide/?tour=1`. The full walkthrough lives in the [onboarding guide](https://dupexam.readthedocs.io/en/latest/guide/onboarding/).

## ✨ Features

The complete counted inventory lives in the [features overview](https://dupexam.readthedocs.io/en/latest/features-overview/) and [FEATURE-MATRIX.md](./FEATURE-MATRIX.md):

| Area | Highlights |
| --- | --- |
| Verification | The staged pipeline in a shared worker pool (self-contained lane assets), optional GPU-accelerated quick checksums, interrupted-scan mid-stage resumption, digest caching |
| Selection | 21 keeper strategies in 7 submenus, keeper-safe set operations, undo toasts on every bulk selection, dry runs before every disposition |
| Smart Organizer | 18 deterministic techniques over one fingerprint pass, the cluster preview tab, rule sets, versioned-name grouping, undo in one click |
| Recovery | Checksum-validated manifests, verify-only loading, per-entry restore reports, idempotent restores, the remembered-folders flow |
| Workbench | 8 export formats, 21 themes, an 11-switch accessibility suite, a command palette, styled tooltips everywhere, the first-run wizard + guided tour |

## ⌨️ Keyboard shortcuts

The complete chord map lives in the [shortcuts reference](https://dupexam.readthedocs.io/en/latest/shortcuts/) — `Ctrl+Enter` runs the scan, `Ctrl+K` opens the command palette, `Ctrl+,` opens Settings, `Ctrl+3` / `Ctrl+4` switch to the Smart Organizer and its cluster preview, `Ctrl+J` toggles the output panel, and `M` / `T` / `D` / `K` are the quick dispositions over the Results tab.

## 🎨 Themes

Twenty-one themes ship built-in — light, dark, OLED true-black, high-contrast, and palette families (Solarized, Monokai, Cyberpunk, Retro, …) — each carrying its own full token set, switchable live from View ▸ Theme (hover previews a palette before you commit). The theme registry and its storage-migration story are documented in the [themes guide](https://dupexam.readthedocs.io/en/latest/guide/themes/).

## ⚙️ Settings reference

Every tab, every row, its shape and its default — 68 keys across the ten tabs plus the desktop-shell rows that persist to `dupexam-desktop.json` — documented in the [settings reference](https://dupexam.readthedocs.io/en/latest/settings/). The menus reference catalogs [every menu, item and toggle](https://dupexam.readthedocs.io/en/latest/reference/menus-reference/) the same way.

## 🔌 Integration contracts

| Contract | What it does |
| --- | --- |
| The `dupexam://scan?path=…` deep link | Opens the desktop workbench pointed at a folder (the grant stays the user's click) |
| The loopback-only webhook | `POST`s the scan summary to a home-lab dashboard URL — any non-loopback target is refused |
| The CLI zip builder | `bun run zip` builds the deterministic source archive (byte-identical between runs) |

## 🎨 Logo

The one source is `public/logo.svg` (an emerald rounded tile, the document glyph, the amber check badge). `python scripts/gen-favicons.py` generates every derivative from it: the web favicon suite, the desktop `icon.ico` (16–256 px), the transparent splash logo, and the maskable PWA pair. See the [brand and icon chain](https://dupexam.readthedocs.io/en/latest/guide/desktop/) page for the full table.

## 📁 Project layout

| Path | What lives there |
| --- | --- |
| `src/app/` | The Next.js routes — the landing page, the download hub, the `/ide/` workbench |
| `src/components/dupexam/` | The workbench surfaces — views, dialogs, the menu bar, the settings dialog |
| `src/lib/dupexam/` | The engine — scanner, pipeline, selector, executor, recovery, organizer, workers |
| `src/components/site/` | The marketing shell — navbar, footer, the consent gate |
| `public/` | The generated favicon suite, the worker lane assets, the PWA kit, the OG image, the support QR |
| `docs/` | The Sphinx/MyST manual that builds on ReadTheDocs |
| `scripts/` | The dev/build/release tooling — launchers, icon + worker generation, the zip builder, the doctor |
| `tests/` | The vitest suites — engine, workers, contracts, regressions |
| `build/` | The desktop packaging extras — the NSIS installer script, the deb postinst |

## 🔒 Security

The workbench engine makes no network requests and collects no data: files are read from the handles you grant and written back only through the dispositions you confirm. The desktop shell scopes its IPC bridge to the exact local origin and routes external links through an http(s)-only opener. The hosted GitHub Pages site carries a consent-gated measurement tag (decline loads nothing). Policies and the reporting channel: [SECURITY.md](./SECURITY.md) · [docs/privacy.md](docs/privacy.md) · [DISCLAIMER.md](./DISCLAIMER.md).

## 🧪 Testing

```bash
bun run check   # lint + typecheck + the unit suites + the changelog gate, in one command
```

383 unit tests across the vitest files cover the digest cores (FIPS 180-4 SHA-256 vectors, CRC-32, FNV-1a), the WGSL GPU mirror, the scanner and criteria compiler, the engine stages, the worker-registration and lane contracts, the ZIP writer, the selector and settings contracts, and the regression gates. CI runs on Bun and adds a production-server smoke test that probes the served worker assets.

## 🤝 Contributing

Read [CONTRIBUTING.md](./CONTRIBUTING.md) first — the quick start, the layer rules, the coding standards, and the PR checklist. Community standards: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## 📄 License & citation

The code is [MIT](./LICENSE); the name and logo are reserved ([IP_NOTICE.md](./IP_NOTICE.md)). If DupeXam helps your work, cite it — the citation lives in [CITATION.cff](./CITATION.cff):

```bibtex
@software{Balaha_DupeXam,
  author = {Balaha, Hossam Magdy},
  title = {DupeXam — the local-first duplicate file workbench},
  year = {2026},
  url = {https://github.com/HossamBalaha/DupeXam}
}
```

## 👤 Author

**Hossam Magdy Balaha** — Ph.D. candidate, Bioengineering Department, University of Louisville · Assistant Lecturer, Mansoura University · Senior Full Stack Developer and AI Engineer. Portfolio and contact: [hossambalaha.github.io](https://hossambalaha.github.io/).

---

<div align="center">

### ☕ Support the project

DupeXam is free, open source, and built in personal time. If it saved you a weekend of cleanup, an optional coffee says thanks.

<a href="https://www.buymeacoffee.com/hossammbalaha" title="Support the project — an optional coffee on Buy Me A Coffee">
  <img src="./public/support/qr-code.png" alt="The DupeXam support QR — scan it with a phone camera to open the Buy Me A Coffee page" width="140" height="140"/>
</a>

[Buy Me A Coffee](https://www.buymeacoffee.com/hossammbalaha) · [GitHub Sponsors](https://github.com/sponsors/HossamBalaha) · [PayPal](https://www.paypal.com/paypalme/HossamMBalaha)

</div>
