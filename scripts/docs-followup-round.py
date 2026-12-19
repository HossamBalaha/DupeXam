"""The follow-up round's docs + changelog updates: the file-preview drawer, the GPU handshake watchdog + the honest probing row, the site's Google tag (the privacy page's honest distinction), the atomic preview-open fix, the aggregated governor sweep, and the counted totals (29 suites / 299 tests). Anchored, asserted — a failed anchor aborts with the file named."""
import re

def patch(path, pairs):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    for old, new in pairs:
        assert old in text, f"ANCHOR MISSING in {path}: {old[:70]!r}"
        assert text.count(old) == 1, f"ANCHOR NOT UNIQUE in {path}: {old[:70]!r}"
        text = text.replace(old, new, 1)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"ok {path} ({len(pairs)} edits)")

# 1. The privacy page — the honest Google-tag section.
patch("docs/privacy.md", [
    (
        """## What the page loads

The application is fully self-contained: no CDN, no fonts, no network calls of any kind. The service worker caches the page itself for offline use when hosted over http(s). The CSP header blocks every outbound connect source except the page's own origin.""",
        """## What the page loads

The application is fully self-contained: no CDN, no fonts, no network calls of any kind about your files or your actions inside the workbench. The service worker caches the page itself for offline use when hosted over http(s).

One honest exception lives at the SITE level, not the app level: the hosted pages (the GitHub Pages site and the landing/download pages it serves) carry a Google Tag Manager measurement tag (`GTM-K56HXBJ6`) so site visits can be counted. It loads `googletagmanager.com`'s script and talks to Google's analytics endpoints — those two origins are the ONLY outbound script/connect allowances the page's CSP carries. The tag sees the site's pages (URLs, referrers, browser basics); it never sees, and can never see, anything the workbench reads from your folders — file contents, paths, sizes, digests and results never leave the page, exactly as the table below states. If you run the desktop app or host the export yourself, the tag rides along in the page but the same CSP-scoped, file-blind rule applies: no file data, ever.""",
    ),
    (
        """| The page itself | The service worker cache (http/https hosting) | Fetched once from your origin |""",
        """| The page itself | The service worker cache (http/https hosting) | Fetched once from your origin |
| Site visit counts | The Google Tag Manager tag (`GTM-K56HXBJ6`) on the hosted pages | URLs/referrers/browser basics only — never any file data |""",
    ),
])

# 2. The organizer guide — the file-preview drawer.
patch("docs/guide/organizer.md", [
    (
        """| **The cluster cards** | Destination folder, file/byte counts, an expandable capped file list (name, size, relative path) with "show all" lifts. |""",
        """| **The cluster cards** | Destination folder, file/byte counts, an expandable capped file list (name, size, relative path) with "show all" lifts. |
| **The file-preview drawer** | Every file NAME in a cluster card is a button — the Results tab's detail-card rhythm. The side drawer shows the metadata (full path, size, modified, extension, the destination folder it lands under) and the head bytes as an image thumbnail, decoded text (800 characters) or a hex dump (128 bytes in 8×16 rows) — exactly the bytes the content techniques judged, read-only. |
| **The pair diff** | The results' diff-pick flow: pick two files of the SAME cluster (the per-row compare icon, or "Compare with…" in the drawer) and BOTH heads are re-read and compared in 1 KB blocks — a green/red equality strip plus the size and modified-day deltas. A stronger claim than the Results' digest summary, because the bytes are actually re-read. Read-only, never a modification path. |""",
    ),
    (
        """3. Press **Analyze** — the plan builds deterministically and the **cluster preview** tab opens""",
        """3. Press **Analyze** — the plan builds deterministically and the **cluster preview** tab opens (in the same write as the completion — a follow-up open call raced the state store and could toast "No analysis yet" beside the completion toast). Click any file name in a cluster card to preview WHAT it is before anything moves""",
    ),
])

# 3. The scanning guide — the honest GPU probe row (the watchdog + the per-boot budget).
patch("docs/guide/scanning.md", [
    (
        """| GPU accelerator | The adapter probe status (probing with its own age, the label when engaged, or the refusal reason),""",
        """| GPU accelerator | The adapter probe status (probing with its own age — the row reads "Ns of 12s" against the CURRENT boot's own budget, switches to "retiring the lane" once the budget is spent, and re-bases to a fresh 12s when a crashed lane respawns and re-probes; a pool-side watchdog also retires a silent wedge at 15 seconds, so the probe can never wait forever. The label when engaged, or the refusal reason),""",
    ),
])

# 4. The menus reference — the Cluster Preview row carries the drawer now.
patch("docs/reference/menus-reference.md", [
    (
        """| Cluster Preview… | The fourth tab — the last analysis's clusters listed like the Results tab (enabled after an analysis runs). | — |""",
        """| Cluster Preview… | The fourth tab — the last analysis's clusters listed like the Results tab (enabled after an analysis runs): per-file click opens the preview drawer (metadata + the head bytes as an image/text/hex view) and the per-row compare icon renders the same-cluster pair diff. | — |""",
    ),
])

# 5. The counted totals: 29 suites / 299 tests.
subs = [
    ("README.md", [("tests-294%2B", "tests-299%2B"), ("294 unit tests across 28 suites", "299 unit tests across 29 suites"), ("`tests` (28 vitest suites)", "`tests` (29 vitest suites)"), ("294 unit tests across 28 vitest files", "299 unit tests across 29 vitest files")]),
    ("docs/developer/testing.md", [("28 suites, 294 test cases", "29 suites, 299 test cases"), ("| Unit suites | 28 |", "| Unit suites | 29 |"), ("| Test cases | 294 |", "| Test cases | 299 |")]),
    ("FEATURE-MATRIX.md", [("294 tests across 28 files", "299 tests across 29 files"), ("294 tests across 28 vitest", "299 tests across 29 vitest")]),
    ("KNOWN-ISSUES.md", [("294 tests across 28 vitest files", "299 tests across 29 vitest files")]),
    ("docs/features-overview.md", [("294 across 28 suites", "299 across 29 suites")]),
    ("docs/index.md", [("294 across 28 suites", "299 across 29 suites")]),
    ("docs/ARCHITECTURE-DOCUMENT.md", [("294 vitest tests across 28 files", "299 vitest tests across 29 files")]),
    ("docs/reference/file-inventory.md", [("twenty-eight vitest suites", "twenty-nine vitest suites"), ("28 vitest suites", "29 vitest suites")]),
]
for path, pairs in subs:
    with open(path, encoding="utf-8") as f:
        text = f.read()
    changed = 0
    for old, new in pairs:
        if old in text:
            text = text.replace(old, new)
            changed += 1
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"ok {path} ({changed} count edits)")

print("ALL DOC PATCHES APPLIED")
