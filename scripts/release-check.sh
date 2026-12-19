#!/usr/bin/env bash
# The pre-flight for the documented desktop chain:
#   python scripts/gen-favicons.py && bun run build && bun scripts/dereference-standalone.js && bunx electron-builder --win --publish never
# Runs every cheap gate FIRST (doctor, tests, typecheck, lint, the changelog
# structure, the production build) so a broken tree never reaches the slow
# electron-builder step. Any failure stops the chain with the failed gate named.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n==> %s\n' "$*"; }

say "Environment doctor"
python3 scripts/doctor.py

say "Unit tests"
bun run test

say "Typecheck"
bun run typecheck

say "Lint"
bun run lint

say "Changelog structure gate"
node scripts/check-changelog.mjs

say "Favicons + icons + splash + maskable art"
python3 scripts/gen-favicons.py

say "Production build (with the standalone copy)"
bun run build

say "Dereference the standalone symlinks"
bun scripts/dereference-standalone.js

say "All pre-flight gates hold — run the packager next:"
echo "    bunx electron-builder --win --publish never   (or --linux / --mac)"
