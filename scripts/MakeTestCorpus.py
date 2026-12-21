#!/usr/bin/env python3
'''Build the DupeXam test corpus: 1,000 files (images, PDFs, text, CSV, JSON, Markdown, HTML, JS, binaries) scattered through a deliberately messy folder tree, with exactly 200 duplicate files (byte-identical copies of 130 of the originals — some originals have 1 extra copy, some have 2 or 3) sized from a few bytes to a few megabytes. A ground-truth manifest (CSV + JSON) lists every duplicate group so a scan can be verified against reality.'''
import csv
import io
import json
import os
import random
import shutil
import sys
import zipfile
import zlib

# The deterministic seed (the corpus is reproducible run for run).
random.seed(20261213)

# The output root.
OUT_ROOT = os.environ.get("DUPEXAM_CORPUS_OUT", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "build-out", "DupeXam-TestCorpus"))
# The corpus folder name (what the user grants to the app).
CORPUS_DIR = "SampleLibrary"

# The messy folder tree (depths 0-4, overlapping names, copy-suffix clutter — the structure a real decade-old backup drive has).
FOLDERS = [
  "",
  "Photos", "Photos/2023", "Photos/2023/Summer", "Photos/2023/Winter", "Photos/2024", "Photos/2024/Raw", "Photos/Exports", "Photos/old", "Photos/old/backup",
  "Documents", "Documents/Reports", "Documents/Reports/Q1", "Documents/Reports/Q2", "Documents/Invoices", "Documents/Notes", "Documents/Archive", "Documents/Archive/2019", "Documents/Archive/2020", "Documents/Archive/2021",
  "Projects", "Projects/Website", "Projects/Website/src", "Projects/Website/assets", "Projects/MobileApp", "Projects/MobileApp/builds", "Projects/Data", "Projects/Data/raw", "Projects/Data/processed",
  "Music", "Music/Playlists", "Videos", "Videos/Rendered", "Videos/Source",
  "Downloads", "Downloads/Installers", "Downloads/PDFs", "Downloads/Misc",
  "Backup", "Backup/old-laptop", "Backup/old-laptop/Users", "Backup/old-laptop/Users/me", "Backup/old-laptop/Users/me/Desktop", "Backup/old-laptop/Users/me/Documents", "Backup/old-laptop/Users/me/Pictures",
  "copy of stuff", "copy of stuff/photos", "final", "final/final v2", "final FINAL",
]

# The file-type profiles (extension, size range, generator).
def MakeText(seed: int, size: int) -> bytes:
  # Deterministic printable text (a running length — the naive per-iteration sum was quadratic).
  rng = random.Random(seed)
  words = ["report", "invoice", "draft", "final", "notes", "data", "value", "sample", "test", "record", "total", "item", "entry", "summary", "audit", "backup", "copy", "version", "export", "raw"]
  parts = []
  total = 0
  while total < size:
    word = rng.choice(words) + (str(rng.randrange(1000)) if rng.random() < 0.6 else "")
    parts.append(word)
    total += len(word) + 1
  return (" ".join(parts) + "\n").encode("utf-8")[:size]

def MakeCsv(seed: int, rows: int) -> bytes:
  # A deterministic CSV table.
  rng = random.Random(seed)
  buf = io.StringIO()
  buf.write("id,name,category,amount,updated\n")
  for i in range(rows):
    buf.write(f"{i},item-{rng.randrange(10000)},{rng.choice(['alpha','beta','gamma'])},{rng.randrange(100000)/100:.2f},202{rng.randrange(6)}-0{1+rng.randrange(9)}-1{rng.randrange(9)}\n")
  return buf.getvalue().encode("utf-8")

def MakeJson(seed: int, entries: int) -> bytes:
  # A deterministic JSON document.
  rng = random.Random(seed)
  doc = {"meta": {"seed": seed, "generated": "corpus"}, "entries": [{"idx": i, "key": f"k{rng.randrange(1_000_000)}", "flags": rng.getrandbits(8), "label": f"entry-{i}"} for i in range(entries)]}
  return json.dumps(doc, indent=2).encode("utf-8")

def MakeMarkdown(seed: int, sections: int) -> bytes:
  # A deterministic Markdown document.
  rng = random.Random(seed)
  lines = ["# The corpus document", ""]
  for s in range(sections):
    lines.append(f"## Section {s + 1}")
    lines.append("")
    lines.append(" ".join(rng.choice(["Some", "text", "with", "words", "about", f"topic{s}", "and", "details", rng.randrange(1000).__str__()]) for _ in range(18)))
    lines.append("")
    lines.append(f"- point one ({rng.randrange(99)})")
    lines.append(f"- point two ({rng.randrange(99)})")
    lines.append("")
  return "\n".join(lines).encode("utf-8")

def MakeHtml(seed: int, size: int) -> bytes:
  # A deterministic HTML page.
  rng = random.Random(seed)
  body = " ".join(f"<p>Paragraph {i} with {rng.randrange(1000)} units.</p>" for i in range(max(3, size // 60)))
  return f"<!doctype html><html><head><meta charset=\"utf-8\"><title>Page {seed}</title></head><body><h1>Page {seed}</h1>{body}</body></html>".encode("utf-8")

def MakeJs(seed: int, lines: int) -> bytes:
  # A deterministic JavaScript module.
  rng = random.Random(seed)
  out = ["// Generated corpus module.", f"const seed = {seed};", ""]
  for i in range(lines):
    out.append(f"export function fn{i}(x) {{ return x * {rng.randrange(1, 999)} + {rng.randrange(100)}; }}")
  return "\n".join(out).encode("utf-8")

def MakeBinary(seed: int, size: int) -> bytes:
  # Deterministic pseudo-random bytes (the seeded randbytes — C-speed, reproducible run for run).
  rng = random.Random(seed)
  if size <= 0:
    return b"\x00"
  return rng.randbytes(size)

def MakePng(seed: int, w: int, h: int) -> bytes:
  # A minimal deterministic PNG (a raw-color image written through the stdlib — no external dependency).
  import struct
  # The scanlines: a seeded gradient pattern (RGB, no alpha).
  rng = random.Random(seed)
  rows = []
  for y in range(h):
    row = bytearray()
    row.append(0)  # The filter byte (None).
    for x in range(w):
      row += bytes([(x * 3 + seed) & 255, (y * 5 + seed * 2) & 255, ((x + y) * 7 + seed) & 255])
    rows.append(bytes(row))
  # The PNG assembly.
  def chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
  ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
  return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")

def MakePdf(seed: int, pages: int) -> bytes:
  # A minimal deterministic PDF (a valid single-font text document built by hand — every PDF reader opens it).
  rng = random.Random(seed)
  objects = []
  # The catalog + pages tree.
  objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
  kids = " ".join(f"{3 + p * 2} 0 R" for p in range(pages))
  objects.append(f"<< /Type /Pages /Kids [{kids}] /Count {pages} >>".encode("utf-8"))
  for p in range(pages):
    # The page object.
    objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {4 + p * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>".encode("utf-8"))
    # The content stream (the text body).
    lines = [f"BT /F1 12 Tf 72 720 Td (DupeXam corpus document {seed} - page {p + 1} of {pages}) Tj ET"]
    for i in range(28):
      lines.append(f"BT /F1 10 Tf 72 {690 - i * 22} Td (Line {i + 1}: {rng.choice(['alpha','beta','gamma','delta','omega'])} {rng.randrange(10000)} sample text for the corpus.) Tj ET")
    content = "\n".join(lines).encode("utf-8")
    objects.append(b"<< /Length " + str(len(content)).encode("utf-8") + b" >>\nstream\n" + content + b"\nendstream")
  # The font object (a bare standard Helvetica).
  font_obj = b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  # The xref assembly (object 1 is the catalog; the font rides the last id).
  font_id = len(objects) + 1
  all_objects = objects + [font_obj]
  # Re-point the /F1 font reference (the placeholder 3 0 R above becomes the real font id).
  rebuilt = []
  for idx, obj in enumerate(all_objects, start = 1):
    if idx <= len(objects) and b"/Font << /F1 3 0 R >>" in obj:
      obj = obj.replace(b"/Font << /F1 3 0 R >>", f"/Font << /F1 {font_id} 0 R >>".encode("utf-8"))
    rebuilt.append(obj)
  out = io.BytesIO()
  out.write(b"%PDF-1.4\n")
  offsets = [0]
  for idx, obj in enumerate(rebuilt, start = 1):
    offsets.append(out.tell())
    out.write(f"{idx} 0 obj\n".encode("utf-8") + obj + b"\nendobj\n")
  xref_at = out.tell()
  out.write(f"xref\n0 {len(rebuilt) + 1}\n".encode("utf-8"))
  out.write(b"0000000000 65535 f \n")
  for off in offsets[1:]:
    out.write(f"{off:010d} 00000 n \n".encode("utf-8"))
  out.write(f"trailer\n<< /Size {len(rebuilt) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF".encode("utf-8"))
  return out.getvalue()

# The extension profiles: (extension, weight, size tier, generator).
PROFILES = [
  (".txt", 16, "text", lambda seed, size: MakeText(seed, size)),
  (".csv", 8, "csv", lambda seed, size: MakeCsv(seed, max(4, size // 45))),
  (".json", 7, "json", lambda seed, size: MakeJson(seed, max(2, size // 90))),
  (".md", 8, "md", lambda seed, size: MakeMarkdown(seed, max(2, size // 300))),
  (".html", 5, "html", lambda seed, size: MakeHtml(seed, size)),
  (".js", 5, "js", lambda seed, size: MakeJs(seed, max(3, size // 60))),
  (".log", 4, "text", lambda seed, size: MakeText(seed, size)),
  (".png", 14, "png", lambda seed, size: MakePng(seed, 40 + seed % 121, 30 + seed % 91)),
  (".pdf", 12, "pdf", lambda seed, size: MakePdf(seed, 1 + seed % 4)),
  (".bin", 8, "binary", lambda seed, size: MakeBinary(seed, size)),
  (".dat", 5, "binary", lambda seed, size: MakeBinary(seed, size)),
]

# The size tiers (bytes): from a handful of bytes to low megabytes (weighted so the corpus stays a deliverable size — a few MB-class payloads, plenty of KB-class documents).
SIZE_TIERS = [
  (random.randrange(8, 900), 0.15),           # A few bytes to sub-KB notes.
  (random.randrange(900, 9_000), 0.40),       # KB-class text and tables.
  (random.randrange(9_000, 90_000), 0.33),    # Tens of KB — documents and images.
  (random.randrange(90_000, 400_000), 0.10),  # Hundreds of KB — PDFs and binaries.
  (random.randrange(900_000, 2_200_000), 0.02), # A few MB-class payloads.
]

def PickSize() -> int:
  # The weighted tier draw.
  roll = random.random()
  acc = 0.0
  for size, weight in SIZE_TIERS:
    acc += weight
    if (roll <= acc):
      return size
  return SIZE_TIERS[0][0]

def BuildCorpus():
  # The clean start.
  corpusRoot = os.path.join(OUT_ROOT, CORPUS_DIR)
  if os.path.exists(OUT_ROOT):
    shutil.rmtree(OUT_ROOT)
  os.makedirs(corpusRoot)
  # The name pools (real-looking file names per profile).
  stems = ["report", "invoice", "notes", "summary", "draft", "data", "export", "backup", "photo", "img", "scan", "capture", "log", "output", "result", "budget", "plan", "readme", "changelog", "todo", "archive", "final", "master", "record", "entry"]
  # The originals: 800 unique files.
  originals = []
  for i in range(800):
    ext, _, tier, gen = random.choices(PROFILES, weights = [p[1] for p in PROFILES])[0]
    stem = f"{random.choice(stems)}_{i:04d}"
    name = f"{stem}{ext}"
    folder = random.choice(FOLDERS)
    size = PickSize() if tier in ("text", "binary", "html") else 0
    seed = random.randrange(1, 2 ** 30)
    if tier == "csv":
      data = gen(seed, max(4, size // 45))
    elif tier == "json":
      data = gen(seed, max(2, size // 90))
    elif tier == "md":
      data = gen(seed, max(2, size // 300))
    elif tier == "js":
      data = gen(seed, max(3, size // 60))
    else:
      data = gen(seed, size)
    rel = os.path.join(folder, name) if folder else name
    # The collision guard (a same-rel-path rewrite would break the uniqueness count).
    if any(o["Rel"] == rel for o in originals):
      rel = os.path.join(folder, f"{stem}_x{len(originals)}{ext}") if folder else f"{stem}_x{len(originals)}{ext}"
    originals.append({"Rel": rel, "Data": data, "Seed": seed})
  # The duplicates: exactly 200 byte-identical copies spread over the tree.
  # 130 originals gain copies — the first pass adds one copy each (130), the second adds another to 60 of them (60), the third to 10 (10): exactly 200 duplicate files.
  dupTargets = random.sample(originals, 130)
  # The near-duplicate set (the fuzzy-matching corpus): resized-image variants, one-word-changed text files and a bumped JSON field — a perceptual/technique run must SURFACE these as "similar", never as byte-identical duplicates (they differ from every original).
  nearTargets = random.sample([o for o in originals if o not in dupTargets], 12)
  for idx, target in enumerate(nearTargets):
    variantPath = os.path.join(DUPEXAM_OUT, "NearDuplicates", f"near-{idx:02d}-{os.path.basename(target.Path)}")
    os.makedirs(os.path.dirname(variantPath), exist_ok=True)
    if target.Path.endswith(".png") and target.Size <= 256 * 1024:
      with open(target.Path, "rb") as fh: raw = fh.read()
      import zlib as _zlib, struct as _struct
      (w, h) = _struct.unpack(">II", raw[16:24])
      scaled = bytearray()
      for y in range(0, h, 2):
        row = bytearray()
        for x in range(0, w, 2):
          off = y * ((w * 3 + 3) & ~3) + x * 3
          row += raw[24 + off:24 + off + 3]
        scaled += bytes(row)
      with open(variantPath, "wb") as fh: fh.write(raw[:24] + _struct.pack(">II", w // 2, h // 2) + bytes(scaled))
    elif target.Size < 64 * 1024:
      with open(target.Path, "rb") as fh: body = fh.read()
      with open(variantPath, "wb") as fh: fh.write(body.replace(b"the ", b"THE ", 1))
  copiesPlan = []
  for idx, original in enumerate(dupTargets):
    copiesPlan.append(original)
    if len(copiesPlan) >= 200:
      break
  # The plan fills one copy per target first (130), then a second pass (60), then a third (10) — 200 total.
  secondPass = dupTargets[:60]
  thirdPass = dupTargets[:10]
  for original in secondPass:
    copiesPlan.append(original)
    if len(copiesPlan) >= 200:
      break
  for original in thirdPass:
    if len(copiesPlan) >= 200:
      break
    copiesPlan.append(original)
  copiesPlan = copiesPlan[:200]
  # The duplicate naming styles (the real-world clutter shapes).
  copySuffixes = [" - Copy", " (1)", " (2)", " - backup", "_old", "_v2", "_final", " copy", "-2"]
  usedRels = {o["Rel"] for o in originals}
  duplicates = []
  perTarget = {}
  for original in copiesPlan:
    perTarget[original["Rel"]] = perTarget.get(original["Rel"], 0) + 1
    base, ext = os.path.splitext(os.path.basename(original["Rel"]))
    folder = random.choice(FOLDERS)
    style = random.random()
    if style < 0.55:
      # The suffixed twin in a random folder.
      name = f"{base}{random.choice(copySuffixes)}{ext}"
    elif style < 0.8:
      # The same name, DIFFERENT folder (the classic backup-drift shape).
      name = f"{base}{ext}"
    else:
      # A renamed copy (the edited-somewhere shape).
      name = f"{base}_{random.choice(['final','edit','new','keep','use-this'])}{ext}"
    rel = os.path.join(folder, name) if folder else name
    # The uniqueness guard.
    guard = 1
    while rel in usedRels:
      guard += 1
      rel = os.path.join(folder, f"{name[:-len(ext)]} ({guard}){ext}") if folder else f"{name[:-len(ext)]} ({guard}){ext}"
    usedRels.add(rel)
    duplicates.append({"Rel": rel, "Data": original["Data"], "Source": original["Rel"]})
  # The write pass (all 1,000 files).
  for entry in originals + duplicates:
    full = os.path.join(corpusRoot, entry["Rel"])
    os.makedirs(os.path.dirname(full), exist_ok = True)
    with open(full, "wb") as fh:
      fh.write(entry["Data"])
  # The ground truth: group the copies by their SOURCE original (a group = the original + its copies).
  groups = []
  bySource = {}
  for entry in duplicates:
    bySource.setdefault(entry["Source"], []).append(entry["Rel"])
  for source, copies in sorted(bySource.items()):
    groups.append({"Members": [source] + sorted(copies), "Count": 1 + len(copies)})
  # The manifest files (CSV + JSON inside the corpus, plus a README).
  manifestRows = []
  for groupIdx, group in enumerate(groups):
    for member in group["Members"]:
      manifestRows.append({"Group": groupIdx, "Path": member.replace(os.sep, "/"), "IsOriginal": member == group["Members"][0], "Bytes": len(next(e["Data"] for e in originals if e["Rel"] == group["Members"][0]))})
  with open(os.path.join(corpusRoot, "ground-truth.csv"), "w", newline = "", encoding = "utf-8") as fh:
    writer = csv.DictWriter(fh, fieldnames = ["Group", "Path", "IsOriginal", "Bytes"])
    writer.writeheader()
    writer.writerows(manifestRows)
  manifest = {
    "Corpus": "DupeXam test corpus",
    "TotalFiles": len(originals) + len(duplicates),
    "UniqueFiles": len(originals),
    "DuplicateFiles": len(duplicates),
    "DuplicateGroups": len(groups),
    "Note": "Scan the SampleLibrary folder with DupeXam (min size 0 B, default criteria). The app must report every byte-identical pair: 200 duplicate files across the listed groups. The similar-match tier may additionally surface near-name variants — those are not errors.",
    "Groups": groups,
  }
  with open(os.path.join(corpusRoot, "ground-truth.json"), "w", encoding = "utf-8") as fh:
    json.dump(manifest, fh, indent = 2)
  readme = """# The DupeXam test corpus

This folder holds exactly **1,000 files** spread through a deliberately messy tree (nested year folders, an old-laptop backup, "copy of stuff", "final FINAL" …) with mixed types — TXT, CSV, JSON, Markdown, HTML, JS, PNG, PDF, BIN and DAT — sized from a few bytes to a few megabytes.

**200 of them are byte-identical duplicates** of 130 of the originals (some originals have one copy, some two or three, under suffixed names, the same name in a different folder, or "final/edit/keep" renames).

## How to verify a scan

1. Grant the `SampleLibrary` folder to DupeXam (the + Add button in the Sources sidebar).
2. Set the criteria **Min size** to `0 B` so the smallest duplicates are not filtered.
3. Run the scan — the Results tab must report the duplicate groups.
4. Compare against `ground-truth.csv` / `ground-truth.json` in this folder: every byte-identical group listed there must appear in the results (the exact count of DUPLICATE files is 200; the total rows in the results equal the sum of the group members).

The corpus was generated by `scripts/MakeTestCorpus.py` (deterministic — the same seed rebuilds the same bytes).
"""
  with open(os.path.join(corpusRoot, "README.md"), "w", encoding = "utf-8") as fh:
    fh.write(readme)
  # The corpus zip (the deliverable).
  zipPath = os.path.join(OUT_ROOT, f"DupeXam_TestCorpus_1000files_200dupes.zip")
  with zipfile.ZipFile(zipPath, "w", zipfile.ZIP_DEFLATED, compresslevel = 6) as zf:
    for base, _, files in os.walk(corpusRoot):
      for name in sorted(files):
        full = os.path.join(base, name)
        zf.write(full, os.path.relpath(full, OUT_ROOT).replace(os.sep, "/"))
  print(f"Corpus: {len(originals)} unique + {len(duplicates)} duplicates = {len(originals) + len(duplicates)} files")
  print(f"Groups: {len(groups)} | Sizes: {min(len(e['Data']) for e in originals):,} B … {max(len(e['Data']) for e in originals):,} B")
  print(f"Zip: {zipPath} ({os.path.getsize(zipPath):,} bytes)")

if __name__ == "__main__":
  BuildCorpus()
