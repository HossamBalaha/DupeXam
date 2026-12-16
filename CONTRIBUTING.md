# Contributing to DupeXam

Thank you for your interest in improving DupeXam. This document describes the layout, the code style, and the verification expectations for contributions.

## Repository layout

```
index.html        The application source is maintained as ordered parts under scripts/dupexam/parts/
                  and assembled by scripts/dupexam/BuildApp.py into this single self-contained page.
docs/             Sphinx documentation (ReadTheDocs build).
scripts/          Part sources, the assembler, digest tests, the asset generator, and the ZIP packager.
agents/           Working area for automation agents (kept empty via .gitkeep).
.github/          Pages deploy, CI, and issue templates.
```

**Never edit `index.html` directly.** It is a generated artifact. Edit the part files in `scripts/dupexam/parts/`, run `python3 scripts/dupexam/BuildApp.py` (which gates assembly on a JavaScript syntax check and a structural landmark check), and commit the regenerated `index.html` together with the changed parts so the artifact always matches its sources.

## Code style (strict)

- Indentation is exactly two spaces; tabs are forbidden.
- Variables are `camelCase`; functions, classes, and dictionary fixed-string keys are `PascalCase`.
- All conditions are wrapped in parentheses, e.g. `if (ready) { … }`.
- Strings use double quotes.
- A descriptive comment ending with a period sits directly above every statement or logical block.
- Do not hard-wrap code or configuration strings; a logical line stays one line.
- CSS custom properties keep the kebab-case convention used by the existing token system.

## Verification expectations

Before opening a pull request:

1. `python3 scripts/dupexam/BuildApp.py` passes its syntax and landmark gates.
2. `node scripts/dupexam/TestSha256.js` reports all digest tests passed.
3. `python3 scripts/dupexam/GenerateAssets.py` regenerates assets without diffs when the brand is unchanged.
4. The application was opened in a Chromium browser and exercised end-to-end: demo scan, a selection strategy, at least one tool, one export, and one settings toggle.
5. For behavior changes, say what you clicked and what you observed in the pull request description; screenshots help for interface changes.

## Bugs and issues

Use the bug report or feature request templates. For bugs, include the browser and version, the console output from the Log view, and the smallest folder layout that reproduces the problem.

## Licensing

By contributing you agree that your contribution is licensed under the MIT license, exactly as the rest of the project.
