# Contributing to DupeXam

Thank you for your interest in improving DupeXam. This document describes the repository layout, the code style, and the verification expectations for contributions.

## Repository layout

```
src/app/          Next.js App Router routes (the landing page, /download/, the /ide/ workbench).
src/components/    IDE chrome, site shell, and shadcn-style UI primitives.
src/lib/dupexam/   The engine: scanner, pipeline, worker cores, selector, executor,
                   recovery, storage, themes, settings, the organizer, and utilities.
src/fonts/         The self-hosted JetBrains Mono woff2 files (OFL 1.1 — keep the license file).
tests/             The 34 vitest suites (348 tests).
scripts/           Build, dev, packaging, and counting scripts (Bun/Node/Python).
public/            The PWA manifest, service worker, favicon suite, sitemap, robots.
docs/              The Sphinx documentation set (published on ReadTheDocs).
electron-main.js   The Electron desktop shell.
preload.js         The desktop native-fs bridge (origin-gated IPC).
.github/           Pages deploy, CI, release workflows, and templates.
```

The canonical manager is **Bun 1.3.14** (`bun.lock` is the lockfile); `npm install` works but the scripts assume Bun.

## Getting started

```bash
bun install
bun run dev        # Turbopack dev server (default port 3458, auto-increments when busy)
bun run check      # lint + typecheck + the unit suites + the changelog gate, in one command
```

## Code style

- TypeScript strict mode; two-space indentation; no tabs.
- `camelCase` for variables and functions; `PascalCase` for classes, components, and types.
- Strings use double quotes; conditions are wrapped in parentheses (`if (ready) { … }`).
- CSS custom properties keep the existing kebab-case token convention.
- User-facing strings belong in the central string table (`src/lib/dupexam/strings.ts`) when they name menus, the sidebar, or dialog titles — and user-facing copy states the user-visible outcome, never an internal field name or flag value.
- New settings, menus, strategies, or techniques update the corresponding reference page in `docs/` in the same pull request.

## Verification expectations

Before opening a pull request:

1. `bun run check` passes (lint, typecheck, the 348-test unit gate, and the changelog gate).
2. New behavior carries a test in the appropriate suite under `tests/`.
3. The application was opened in a Chromium browser and exercised end to end: a scan, a selection strategy, at least one tool, one export, and one settings toggle. For desktop changes, `bun run desktop` boots the shell and the bridge answers.
4. For behavior changes, the pull request description states what you clicked and what you observed; screenshots help for interface changes.
5. The changelog follows Keep a Changelog: one dated `## [version] - date` heading per version, entries under Added / Changed / Fixed, no iteration or round wording — `bun run check:changelog` enforces the format and the version/date agreement with `package.json` and CITATION.cff.

## Bugs and issues

Use the bug report or feature request templates. For bugs, include the browser and version, the console output from the Log view, and the smallest folder layout that reproduces the problem. `python3 scripts/MakeTestCorpus.py` builds a deterministic 1,000-file corpus with planted duplicates and a ground-truth manifest — a reproduction over it is ideal.

## Security issues

Do not open a public issue for security problems. Report privately through the repository's security advisory feature or to the maintainer directly — see [SECURITY.md](./SECURITY.md).

## Licensing

By contributing, you agree that your contribution is licensed under the MIT license, exactly as the rest of the project.
