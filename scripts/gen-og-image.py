#!/usr/bin/env python3
"""Design the Open Graph social image (og-image.png, 1200x630).

The share-card look mirrors the TeXam Studio card contract: a deep ink canvas
with an emerald brand glow, the canonical logo mark at large scale, the
product wordmark, the one-line promise, and a chip row of the four pillars.
Everything renders from the same brand geometry as the favicon (logo.svg), so
the card and the tab icon always agree.

THE LAYOUT CONTRACT (the "og-image.png needs a good design" ask): every
element is placed from MEASURED widths, never hardcoded guesses — the logo box
and the text column are mutually exclusive regions, the wordmark is drawn as
one measured run, and the pillar chips WRAP to a new row the moment the next
pill would pass the canvas edge, so nothing can overlap or clip at any
platform crop (1200x630 plus the safe-area inset for social crop previews).

THE FONT CONTRACT: the generator runs on Linux CI, macOS and Windows — the
DejaVu path is a Linux convention, so the font loader walks a candidate list
per weight (DejaVu, Noto Sans, Arial on Windows, Helvetica on macOS) and falls
back to the bitmap default only when nothing loads.
"""

import cairosvg
import io
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
PUBLIC = os.path.join(PROJECT_ROOT, "public")
OUT = os.path.join(PUBLIC, "og-image.png")
SVG = os.path.join(PUBLIC, "logo.svg")

WIDTH, HEIGHT = 1200, 630
EMERALD = (16, 185, 129)
EMERALD_DEEP = (5, 150, 105)
AMBER = (245, 158, 11)
INK = (10, 12, 18)
PAPER = (241, 245, 249)
MUTED = (148, 163, 178)

# The text column starts right of the logo box — the two regions can never collide.
LOGO_SIZE = 300
LOGO_X, LOGO_Y = 88, 96
TEXT_X = 440


def LoadFont(size, bold=False):
  """Resolve a TTF for the current platform from the candidate list."""
  candidates = []
  if (bold):
    candidates = [
      "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
      "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf",
      "C:/Windows/Fonts/arialbd.ttf",
      "/System/Library/Fonts/Helvetica.ttc",
      "/System/Library/Fonts/SFNS.ttf",
    ]
  else:
    candidates = [
      "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
      "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
      "C:/Windows/Fonts/arial.ttf",
      "/System/Library/Fonts/Helvetica.ttc",
      "/System/Library/Fonts/SFNS.ttf",
    ]
  for candidate in candidates:
    if (os.path.isfile(candidate)):
      try:
        return ImageFont.truetype(candidate, size)
      except Exception:
        # A candidate that exists but cannot load — try the next one.
        continue
  # Nothing loadable — the bitmap default still renders (metrics differ but never crash).
  return ImageFont.load_default()


def main():
  if (not os.path.isfile(SVG)):
    raise SystemExit(f"logo.svg not found at {SVG}")

  # The base canvas.
  image = Image.new("RGB", (WIDTH, HEIGHT), INK)
  draw = ImageDraw.Draw(image)

  # The background: a soft emerald radial glow in the upper-left, plus a
  # faint grid of dots (the workbench's scanned files) across the canvas.
  glow = Image.new("RGB", (WIDTH, HEIGHT), INK)
  glow_draw = ImageDraw.Draw(glow)
  for (radius) in range(520, 60, -40):
    alpha = max(0, min(1, (520 - radius) / 520)) ** 1.6
    shade = tuple(int(INK[i] + (EMERALD_DEEP[i] - INK[i]) * alpha * 0.55) for i in range(3))
    glow_draw.ellipse((180 - radius, 140 - radius, 180 + radius, 140 + radius), fill=shade)
  image = Image.composite(glow, image, Image.new("L", (WIDTH, HEIGHT), 255))
  draw = ImageDraw.Draw(image)

  # The dot grid.
  for (y) in range(40, HEIGHT, 44):
    for (x) in range(40, WIDTH, 44):
      fade = 1.0 - (x / WIDTH) * 0.35
      dot = tuple(int(EMERALD[i] * 0.22 * fade) + INK[i] * 0 for i in range(3))
      draw.ellipse((x - 1.5, y - 1.5, x + 1.5, y + 1.5), fill=dot)

  # A right-side vertical emerald hairline band (the "spine" of the workbench).
  spine = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
  spine_draw = ImageDraw.Draw(spine)
  for (band) in range(6):
    x = 1010 + band * 26
    alpha = int(26 * (1 - band / 6))
    spine_draw.rectangle((x, 0, x + 10, HEIGHT), fill=EMERALD + (alpha,))
  image = Image.alpha_composite(image.convert("RGBA"), spine).convert("RGB")
  draw = ImageDraw.Draw(image)

  # The brand mark: the canonical SVG at LOGO_SIZE, dropping a soft shadow.
  logo_bytes = cairosvg.svg2png(url=SVG, output_width=LOGO_SIZE, output_height=LOGO_SIZE)
  logo = Image.open(io.BytesIO(logo_bytes)).convert("RGBA")
  shadow = Image.new("RGBA", (LOGO_SIZE + 160, LOGO_SIZE + 160), (0, 0, 0, 0))
  shadow_draw = ImageDraw.Draw(shadow)
  shadow_draw.rounded_rectangle((80, 80, 80 + LOGO_SIZE, 80 + LOGO_SIZE), radius=62, fill=(0, 0, 0, 150))
  shadow = shadow.filter(ImageFilter.GaussianBlur(24))
  image.paste(shadow, (LOGO_X - 80, LOGO_Y - 80), shadow)
  image.paste(logo, (LOGO_X, LOGO_Y), logo)

  # The typography — every placement is measured, never guessed.
  font_title = LoadFont(84, bold=True)
  font_promise = LoadFont(29)
  font_chip = LoadFont(22, bold=True)
  font_late = LoadFont(21)

  # The wordmark: "Dupe" in paper, "Xam" in emerald — drawn as one
  # measured run so the two runs can never collide, and the whole run is
  # verified to fit the canvas before painting (it always does at 84px).
  dupe_text = "Dupe"
  xam_text = "Xam"
  dupe_width = draw.textlength(dupe_text, font=font_title)
  xam_width = draw.textlength(xam_text, font=font_title)
  gap = 20
  # The title baseline row.
  title_y = 108
  if (TEXT_X + dupe_width + gap + xam_width > WIDTH - 24):
    # The defensive clamp — a wider font family shrinks to fit instead of clipping.
    scale = (WIDTH - 24 - TEXT_X) / (dupe_width + gap + xam_width)
    font_title = LoadFont(max(48, int(84 * scale)), bold=True)
    dupe_width = draw.textlength(dupe_text, font=font_title)
    xam_width = draw.textlength(xam_text, font=font_title)
  draw.text((TEXT_X, title_y), dupe_text, font=font_title, fill=PAPER)
  draw.text((TEXT_X + dupe_width + gap, title_y), xam_text, font=font_title, fill=EMERALD)

  # The promise lines — each measured against the same right margin.
  promise_y = 236
  for (line, fill) in [("The local-first duplicate file workbench —", PAPER), ("scan, verify, select and act, all on your machine.", MUTED)]:
    if (draw.textlength(line, font=font_promise) < WIDTH - 24 - TEXT_X):
      draw.text((TEXT_X + 2, promise_y), line, font=font_promise, fill=fill)
    else:
      # A defensive shrink for the one locale that runs longer.
      font_fallback = LoadFont(24)
      draw.text((TEXT_X + 2, promise_y + 4), line, font=font_fallback, fill=fill)
    promise_y += 44

  # The pillar chips: rounded pills laid out from MEASURED label widths and
  # WRAPPED at the canvas edge — the four-chip row never overflows the card.
  chips = ["Multi-stage checksums", "21 selection strategies", "Recovery manifests", "Local-first"]
  chip_x = TEXT_X
  chip_y = 396
  chip_height = 44
  chip_gap = 14
  right_margin = WIDTH - 28
  for (label) in chips:
    label_width = draw.textlength(label, font=font_chip)
    pill_width = int(label_width) + 40
    if (chip_x + pill_width > right_margin):
      # Wrap to the next row — the canvas is the layout authority.
      chip_x = TEXT_X
      chip_y += chip_height + 12
    pill = Image.new("RGBA", (pill_width + 4, chip_height + 4), (0, 0, 0, 0))
    pill_draw = ImageDraw.Draw(pill)
    pill_draw.rounded_rectangle((0, 0, pill_width, chip_height), radius=chip_height // 2, fill=(255, 255, 255, 14), outline=EMERALD + (120,), width=2)
    pill_draw.text((20, (chip_height - 26) // 2), label, font=font_chip, fill=PAPER)
    image.paste(pill, (int(chip_x), chip_y), pill)
    chip_x += pill_width + chip_gap

  # The footer lines: the site + the license note (below the chip block, clear of it).
  footer_y = chip_y + chip_height + 34
  if (footer_y > HEIGHT - 70):
    footer_y = HEIGHT - 70
  draw.text((TEXT_X + 2, footer_y), "hossambalaha.github.io/DupeXam", font=font_late, fill=EMERALD)
  draw.text((TEXT_X + 2, footer_y + 34), "Free and open source · MIT · nothing leaves your machine", font=font_late, fill=MUTED)

  # A top hairline in emerald to frame the card (the same accent the logo square carries).
  draw.rectangle((0, 0, WIDTH, 6), fill=EMERALD)

  image.save(OUT, optimize=True)
  print(f"og-image.png written ({WIDTH}x{HEIGHT}, {os.path.getsize(OUT)} bytes) -> {OUT}")


if (__name__ == "__main__"):
  main()
