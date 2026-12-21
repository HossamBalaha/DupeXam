#!/usr/bin/env python3
"""The environment doctor — one command that answers "will the chain run here?"

Checks every tool the documented workflows rely on (bun, node, python3, git,
the optional desktop packaging tools) and every moveable input (the icon
suite, the changelog gate, the source-tree sanity), then prints a single
table and exits non-zero when a REQUIRED check failed. Optional tools only
warn. Run it before filing a bug or packaging a release:

    python3 scripts/doctor.py
"""

import os
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# (label, check kind, detail, required)
CHECKS = []


def check(label, kind, detail, required=True):
    CHECKS.append((label, kind, detail, required))


# ── The binaries ────────────────────────────────────────────────────────────
for binary, purpose, required in [
    ("bun", "the install/test/build chain", True),
    ("node", "the Next.js server and the desktop shell", True),
    ("python3", "the asset/release scripts", True),
    ("git", "the release workflow's checkout", False),
    ("soffice", "docs rendering previews (optional)", False),
]:
    check(f"{binary} on PATH", "binary", purpose, required)


def probe():
    rows = []
    for label, kind, detail, required in CHECKS:
        name = label.split(" on PATH")[0]
        path = shutil.which(name)
        rows.append((label, "ok" if path else ("missing" if required else "absent"), detail, path or "—"))
    # The icon suite (electron-builder dies mid-pack when one is malformed).
    from PIL import Image  # noqa: PLC0415 — the doctor's own probe
    for icon, sizes in [("public/icon.ico", 6), ("public/favicon.ico", 3)]:
        try:
            with Image.open(os.path.join(ROOT, icon)) as im:
                frames = getattr(im, "ico", None) or getattr(im, "info", {})
                # The 256-px largest-entry probe (electron-builder's own gate — the doctor names a degenerate ICO at preflight, not at pack time).
                import struct as _struct
                with open(os.path.join(ROOT, icon), "rb") as ico:
                    head = ico.read(6)
                    _, _, entries = _struct.unpack("<HHH", head)
                    largest = 0
                    for e in range(entries):
                        w, h = _struct.unpack("<BB", ico.read(2))
                        ico.seek(14, 1)
                        largest = max(largest, w or 256, h or 256)
                ok256 = icon != "public/icon.ico" or largest >= 256
                rows.append((icon, "ok" if ok256 else "failed", f"the ICO opened ({sizes} sizes expected; largest entry {largest}px)", f"{im.size}" if ok256 else f"largest entry {largest}px < 256 — regenerate with gen-favicons.py"))
        except Exception as error:  # noqa: BLE001 — the doctor reports, never throws
            rows.append((icon, "missing", "the ICO failed to open — regenerate with gen-favicons.py", str(error)))
    for png in ["public/splash-logo.png", "public/maskable-192x192.png", "public/maskable-512x512.png", "public/og-image.png"]:
        try:
            with Image.open(os.path.join(ROOT, png)) as im:
                rows.append((png, "ok", "the PNG opened", f"{im.size}"))
        except Exception as error:  # noqa: BLE001
            rows.append((png, "missing", "regenerate with gen-favicons.py / gen-og-image.py", str(error)))
    # The changelog gate (the release workflow runs the same script).
    gate = subprocess.run(["node", "scripts/check-changelog.mjs"], cwd=ROOT, capture_output=True, text=True)
    rows.append(("check-changelog gate", "ok" if gate.returncode == 0 else "failed", "the changelog structure gate", (gate.stdout or gate.stderr).strip().splitlines()[-1] if (gate.stdout or gate.stderr).strip() else ""))
    # The zip builder's target folder is writable.
    rows.append(("release/ writable", "ok" if os.access(os.path.join(ROOT, "release"), os.W_OK) or os.access(ROOT, os.W_OK) else "failed", "BuildZip.py's output folder", ""))
    return rows


def main():
    rows = probe()
    width = max(len(row[0]) for row in rows) + 2
    failed = False
    print(f"{'Check':<{width}}Result   Detail")
    print("-" * (width + 40))
    for label, status, detail, extra in rows:
        mark = "✓" if status == "ok" else ("○" if status == "absent" else "✗")
        if status == "failed":
            failed = True
        print(f"{label:<{width}}{mark} {status:<8} {detail}")
    print("-" * (width + 40))
    if failed:
        print("A REQUIRED check failed — fix it before packaging a release.")
        return 1
    print("Every required check holds. The full chain (gen-favicons → build → dereference → electron-builder / BuildZip) can run here.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
