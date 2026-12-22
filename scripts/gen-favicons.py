#!/usr/bin/env python3
"""Generate favicon PNGs, web favicon.ico, desktop icon.ico, and a
transparent splash logo from logo.svg using cairosvg + Pillow.

Usage:
    python scripts/gen-favicons.py        (or: bun run gen:favicons)

Resolves `public/` relative to this script's location, so it runs
from any clone / checkout / sandbox — the same contract the desktop
build pipeline carries (python scripts/gen-favicons.py && bun run
build && bun scripts/dereference-standalone.js && bunx electron-builder).

The OS/desktop icons (android-chrome-*, icon.ico, mstile-*) are kept
OPAQUE on purpose — Windows/macOS require solid-square app icons. The
splash screen instead uses `splash-logo.png`, a transparent-background
variant generated here so the logo "floats" with no gray box or black
letterbox gutters. The Windows target reads the desktop icon.ico
(16-256) that this script generates — an actual ICO stamps the exe
resources exactly as produced, with no build-time conversion left to
fail — while the macOS and Linux targets read the high-resolution
512 PNG.

The ICO containers are assembled MANUALLY from the per-size PNG
payloads (the 6-byte icon directory, one 16-byte entry per size, then
the payloads). Pillow's own ICO writer couples `sizes=` with
`append_images` in a way that changed across Pillow versions — under
current Pillow the combination degenerated into a single 16x16-entry
ICO, and electron-builder refuses an icon whose largest entry is under
256x256 ("Icon must be at least 256x256 pixels, provided: 16x16"),
which killed the whole Windows packaging run before any artifact
exported. Writing the directory bytes directly keeps the output
identical across Pillow versions, and the built-in self-verification
re-reads every written ICO and fails loudly when its directory does
not name exactly the requested sizes.
"""
import cairosvg
import io
import os
import struct
from PIL import Image

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
PUBLIC = os.path.join(PROJECT_ROOT, "public")
SVG = os.path.join(PUBLIC, "logo.svg")

if not os.path.isfile(SVG):
  raise SystemExit(f"logo.svg not found at {SVG}")


def make_background_transparent(img, tolerance=40):
  """Strip a uniform opaque background rect to alpha, sampled from the corner.

  This exists for logo sources that carry a solid background rectangle: every
  pixel within `tolerance` of the corner color becomes fully transparent,
  leaving the mark floating on alpha. The CURRENT logo.svg needs none of it —
  its rounded emerald tile already renders with transparent corners (the
  corner alpha reads 0), so the probe returns the image untouched and the
  splash keeps the full rounded-tile mark. The strip stays armed for a future
  logo that switches to a solid-rect source; the honest report below says
  which path ran.
  """
  img = img.convert("RGBA")
  px = img.load()
  width, height = img.size
  bg = px[0, 0]
  # Already transparent at the corner -> the rounded-tile logo: nothing to strip.
  if bg[3] != 255:
    return img, False
  for y in range(height):
    for x in range(width):
      r, g, b, a = px[x, y]
      if abs(r - bg[0]) <= tolerance and abs(g - bg[1]) <= tolerance and abs(b - bg[2]) <= tolerance:
        px[x, y] = (r, g, b, 0)
  return img, True


def RenderPngBytes(size):
  """Render the SVG once at the requested square size and return PNG bytes (one encoder for every ICO payload — the entries stay uniform)."""
  pngBytes = cairosvg.svg2png(url=SVG, output_width=size, output_height=size)
  # Re-encode through Pillow so every payload carries the same PNG settings.
  img = Image.open(io.BytesIO(pngBytes)).convert("RGBA")
  buffer = io.BytesIO()
  img.save(buffer, format="PNG")
  return buffer.getvalue()


def WriteIco(path, sizes):
  """Assemble one ICO file manually: the 6-byte ICONDIR, one 16-byte
  directory entry per size, then the per-size PNG payloads. PNG-compressed
  entries are the form every OS since Vista reads and exactly what
  electron-builder stamps into the executable's resources; the manual
  assembly keeps the directory identical across Pillow versions (Pillow's
  own ICO writer degenerated the `sizes=` + `append_images=` combination
  into a single 16x16 entry, which electron-builder rejects with "Icon
  must be at least 256x256 pixels")."""
  payloads = {size: RenderPngBytes(size) for size in sizes}
  ordered = sorted(payloads)
  directory = struct.pack("<HHH", 0, 1, len(ordered))
  entries = b""
  payload = b""
  offset = 6 + 16 * len(ordered)
  for size in ordered:
    data = payloads[size]
    # The width/height bytes cap at 255 — a 256-pixel entry encodes as 0.
    dimension = 0 if size >= 256 else size
    entries += struct.pack("<BBBBHHII", dimension, dimension, 0, 0, 1, 32, len(data), offset)
    payload += data
    offset += len(data)
  with open(path, "wb") as handle:
    handle.write(directory + entries + payload)
  print(f"  {os.path.basename(path)} (ICO, {len(ordered)} sizes: {'/'.join(str(size) for size in ordered)})")


def VerifyIco(path, expectedSizes):
  """Re-read the written ICO directory and assert it names EXACTLY the
  requested sizes with non-empty payloads — a degenerate single-entry
  file fails the script here, at the source, instead of six steps later
  inside electron-builder where it reads as "no artifacts exported"."""
  with open(path, "rb") as handle:
    data = handle.read()
  reserved, iconType, count = struct.unpack_from("<HHH", data, 0)
  if (reserved != 0) or (iconType != 1) or (count != len(expectedSizes)):
    raise SystemExit(f"ICO verification failed for {path}: expected {len(expectedSizes)} directory entries, the file names {count}.")
  # The 256-px entry assertion (electron-builder rejects a DESKTOP icon whose largest entry is under 256 — "Icon must be at least 256x256 pixels"; a degenerate directory with the right COUNT but no 256-px entry would die at pack time). Only the desktop icon.ico carries the requirement — the lightweight web favicon.ico legitimately stops at 48.
  if os.path.basename(path) == "icon.ico" and 256 not in expectedSizes:
    raise SystemExit(f"ICO verification failed for {path}: the requested sizes omit the 256-px entry the Windows packager requires.")
  found = []
  for i in range(count):
    widthByte, _, _, _, _, _, payloadSize, _ = struct.unpack_from("<BBBBHHII", data, 6 + i * 16)
    found.append(256 if widthByte == 0 else widthByte)
    if payloadSize == 0:
      raise SystemExit(f"ICO verification failed for {path}: entry {i} carries an empty payload.")
  if sorted(found) != sorted(expectedSizes):
    raise SystemExit(f"ICO verification failed for {path}: the directory names {sorted(found)}, expected {sorted(expectedSizes)}.")
  print(f"  verified {os.path.basename(path)}: {sorted(found)}")


SIZES = {
  "favicon-16x16.png"         : 16,
  "favicon-32x32.png"         : 32,
  "favicon-96x96.png"         : 96,
  "apple-touch-icon.png"      : 180,
  "android-chrome-192x192.png": 192,
  "android-chrome-512x512.png": 512,
  "mstile-150x150.png"        : 150,
}

# Capture the 512px RGBA render so the transparent splash reuses it.
logo_512_rgba = None

for name, size in SIZES.items():
  png_bytes = cairosvg.svg2png(url=SVG, output_width=size, output_height=size)
  img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
  # Keep a copy of the largest render for the transparent splash variant.
  if size == 512:
    logo_512_rgba = img
  img.save(os.path.join(PUBLIC, name))
  print(f"  {name} ({size}x{size})")

# favicon.ico — the lightweight web ICO (16/32/48), assembled and verified.
WriteIco(os.path.join(PUBLIC, "favicon.ico"), [16, 32, 48])

# icon.ico — the high-DPI desktop ICO (16/32/48/64/128/256) the Windows
# target stamps into the executable's resources as-is.
WriteIco(os.path.join(PUBLIC, "icon.ico"), [16, 32, 48, 64, 128, 256])

# The self-verification (a degenerate ICO dies HERE, not in electron-builder).
VerifyIco(os.path.join(PUBLIC, "favicon.ico"), [16, 32, 48])
VerifyIco(os.path.join(PUBLIC, "icon.ico"), [16, 32, 48, 64, 128, 256])

# splash-logo.png — the Electron splash variant. The OS icons above stay
# opaque; this render keeps its alpha channel. The CURRENT rounded-tile logo
# already floats on any splash background (the tile's corners are alpha), so
# the strip reports which path ran instead of silently producing a
# byte-identical twin of android-chrome-512x512.png.
if logo_512_rgba is not None:
  splash_img, stripped = make_background_transparent(logo_512_rgba)
  splash_img.save(os.path.join(PUBLIC, "splash-logo.png"))
  if stripped:
    print("  splash-logo.png (512x512, background rect stripped to alpha)")
  else:
    print("  splash-logo.png (512x512, rounded-tile mark — corners already transparent, nothing stripped)")

# maskable-192x192.png / maskable-512x512.png — the DEDICATED adaptive-icon art.
# The site.webmanifest previously declared the FULL-BLEED "any" icons as maskable
# too: Android launchers clip a maskable icon to a shape whose safe zone is the
# central ~80%, and the badge mark (which reaches the canvas edge region) got
# chopped. The maskable renders the logo scaled to 80% on a solid emerald canvas
# so the whole mark sits inside the safe zone whatever the launcher's mask.
if logo_512_rgba is not None:
  for maskable_size in (192, 512):
    canvas = Image.new("RGBA", (maskable_size, maskable_size), (5, 150, 105, 255))
    mark = logo_512_rgba.resize((int(maskable_size * 0.8), int(maskable_size * 0.8)), Image.LANCZOS)
    offset = ((maskable_size - mark.width) // 2, (maskable_size - mark.height) // 2)
    canvas.paste(mark, offset, mark)
    canvas.save(os.path.join(PUBLIC, f"maskable-{maskable_size}x{maskable_size}.png"))
    print(f"  maskable-{maskable_size}x{maskable_size}.png (the 80% safe-zone adaptive art)")

print("Done.")
