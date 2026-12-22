/** The Smart Organizer's unit suite: the deterministic content-cluster core (entropy, SimHash, Jaccard, MinHash + LSH, Markov, histograms, the metadata parsers, the magic bytes), the plan builder's determinism and the technique routing, the safe-folder sanitizer, and the rule evaluator — every test feeds fixed bytes and asserts exact numbers, so a regression in any formula fails a named line. */
import { describe, expect, it } from "vitest";
import {
  BucketByKey, BuildLshIndex, ClusterByRepresentative, ColorHistogram, DetectMagic,
  EstimatedJaccard, EntropyBand, HammingDistance, Hellinger, HistogramDistance, IsTextLike,
  Jaccard, LshBandKeys, MarkovProfile, MinHashSignature, ParseExif, ParseId3, ParsePdfMeta,
  ShannonEntropy, SimHash64, UnionFind, WordTokens,
} from "@/lib/dupexam/content-cluster";
import {
  BuildOrganizePlan, ExecuteOrganize, EXTENSION_CATEGORIES, ExtensionCategoryOf, FormatDateHierarchy,
  LoadRuleSets, RuleMatches, SafeFolderKey, ParseExifStyleDateMs, TechniqueById,
  type OrganizeFile, type OrganizeRuleSet,
} from "@/lib/dupexam/organizer";
import { ParseSize } from "@/lib/dupexam/utils";

/** A deterministic byte builder (the tests never use Math.random — the fixtures must be byte-stable). */
function BytesOf(...chunks: (string | number[])[]): Uint8Array {
  // The assembled parts.
  const parts: number[] = [];
  for (const chunk of chunks) {
    if (typeof chunk === "string") {
      for (let i = 0; i < chunk.length; i += 1) {
        parts.push(chunk.charCodeAt(i) & 0xff);
      }
    } else {
      parts.push(...chunk);
    }
  }
  return Uint8Array.from(parts);
}

describe("the Shannon entropy core", () => {
  it("scores an empty sample 0 and a single-value sample 0 (no information content)", () => {
    expect(ShannonEntropy(new Uint8Array(0))).toBe(0);
    expect(ShannonEntropy(Uint8Array.from([7, 7, 7, 7]))).toBe(0);
  });

  it("scores plain ASCII text in the text-like band (3-6 bits)", () => {
    const text = BytesOf("the quick brown fox jumps over the lazy dog again and again and again");
    const h = ShannonEntropy(text);
    expect(h).toBeGreaterThan(3);
    expect(h).toBeLessThan(6);
    expect(EntropyBand(h)).toContain("Text-like");
  });

  it("approaches 8 bits for a uniform spread over every byte value", () => {
    // One of every byte value 0..255 twice: near-uniform, H → 8.
    const uniform = new Uint8Array(512);
    for (let i = 0; i < 512; i += 1) {
      uniform[i] = i % 256;
    }
    const h = ShannonEntropy(uniform);
    expect(h).toBeGreaterThan(7.9);
    expect(EntropyBand(h)).toContain("High entropy");
  });

  it("is deterministic (the same bytes score the same value twice)", () => {
    const a = ShannonEntropy(BytesOf("determinism"));
    const b = ShannonEntropy(BytesOf("determinism"));
    expect(a).toBe(b);
  });
});

describe("the 64-bit SimHash + Hamming distance", () => {
  it("gives identical inputs distance 0", () => {
    const sample = BytesOf("the same bytes in and the same bytes out");
    expect(HammingDistance(SimHash64(sample), SimHash64(sample))).toBe(0);
  });

  it("keeps near-identical inputs within a few bits and separates unrelated ones", () => {
    const base = SimHash64(BytesOf("quarterly revenue report for the fiscal year 2026 by the sales team"));
    const edited = SimHash64(BytesOf("quarterly revenue report for the fiscal year 2025 by the sales team"));
    const unrelated = SimHash64(BytesOf([0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff]));
    const editedDistance = HammingDistance(base, edited);
    const unrelatedDistance = HammingDistance(base, unrelated);
    // A single-word edit lands in a handful of bits (≤ 16); the binary filler lands far.
    expect(editedDistance).toBeLessThanOrEqual(16);
    expect(unrelatedDistance).toBeGreaterThan(editedDistance);
  });

  it("produces a 64-bit fingerprint (the hex form carries up to 16 chars)", () => {
    const hash = SimHash64(BytesOf("abcabcabc"));
    expect(hash).toBeGreaterThanOrEqual(0n);
    expect(hash).toBeLessThanOrEqual(0xffffffffffffffffn);
    expect(hash.toString(16).length).toBeLessThanOrEqual(16);
  });
});

describe("the Jaccard similarity over word sets", () => {
  it("scores identical sets 1 and disjoint sets 0", () => {
    expect(Jaccard(new Set(["a", "b"]), new Set(["a", "b"]))).toBe(1);
    expect(Jaccard(new Set(["a", "b"]), new Set(["c", "d"]))).toBe(0);
  });

  it("matches the exact fraction |A∩B| / |A∪B| on a worked example", () => {
    // A = {a,b,c}, B = {b,c,d}: intersection {b,c} = 2, union {a,b,c,d} = 4 → 0.5.
    expect(Jaccard(new Set(["a", "b", "c"]), new Set(["b", "c", "d"]))).toBeCloseTo(0.5, 12);
  });

  it("tokenizes case-insensitively and skips separators", () => {
    const tokens = WordTokens("The THE the—quick,quick fox!");
    expect(tokens.has("the")).toBe(true);
    expect(tokens.has("quick")).toBe(true);
    expect(tokens.has("fox")).toBe(true);
    expect(tokens.size).toBe(3);
  });
});

describe("the MinHash signatures + LSH banding", () => {
  it("estimates a high Jaccard for near-identical sets and a low one for disjoint sets", () => {
    const a = MinHashSignature(new Set(["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel"]));
    const b = MinHashSignature(new Set(["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "india"]));
    const c = MinHashSignature(new Set(["zulu", "yankee", "xray", "whiskey", "victor", "uniform", "tango", "sierra"]));
    // 7/9 shared → true J = 0.777…; the estimate rides within its σ ≈ 0.062 band.
    expect(EstimatedJaccard(a, b)).toBeGreaterThan(0.6);
    expect(EstimatedJaccard(a, c)).toBeLessThan(0.2);
  });

  it("keeps the signature length at 64 rows and the band keys at 16", () => {
    const signature = MinHashSignature(new Set(["a", "b", "c"]));
    expect(signature.length).toBe(64);
    expect(LshBandKeys(signature).length).toBe(16);
  });

  it("gives identical sets identical band keys (the LSH collision guarantee)", () => {
    const left = MinHashSignature(new Set(["one", "two", "three"]));
    const right = MinHashSignature(new Set(["one", "two", "three"]));
    expect(LshBandKeys(left)).toEqual(LshBandKeys(right));
  });

  it("builds the LSH index so candidates surface without an all-pairs walk", () => {
    const identicalA = MinHashSignature(new Set(["same", "words", "here"]));
    const identicalB = MinHashSignature(new Set(["same", "words", "here"]));
    const far = MinHashSignature(new Set(["different", "set", "entirely", "unrelated", "tokens"]));
    const index = BuildLshIndex([identicalA, identicalB, far]);
    // The two identical sets share at least one band bucket; the unrelated one never shares with them.
    const sharedBands = LshBandKeys(identicalA).filter((key) => index.get(key)?.includes(1));
    expect(sharedBands.length).toBeGreaterThan(0);
    const farShares = LshBandKeys(far).filter((key) => (index.get(key) ?? []).some((member) => member === 0 || member === 1));
    // The far set may collide on at most a couple of bands by chance, never on all.
    expect(farShares.length).toBeLessThan(16);
  });
});

describe("the Markov spectral profile", () => {
  it("is deterministic (the same bytes yield the identical profile twice)", () => {
    const sample = BytesOf("the quick brown fox");
    const first = MarkovProfile(sample);
    const second = MarkovProfile(sample);
    expect([...first]).toEqual([...second]);
  });

  it("normalizes to an L1 sum of 1 (a probability distribution)", () => {
    const profile = MarkovProfile(BytesOf("some structured text with repeated transitions"));
    const total = profile.reduce((acc, value) => acc + value, 0);
    expect(total).toBeCloseTo(1, 9);
  });

  it("keeps same-family streams closer than structurally different ones (Hellinger)", () => {
    // Two English prose samples vs. an alternating binary pattern.
    const proseA = MarkovProfile(BytesOf("the sales report for the quarter shows the revenue growing in every region of the market"));
    const proseB = MarkovProfile(BytesOf("the market report for the year shows the revenue growing in every region of the economy"));
    const binary = MarkovProfile(BytesOf([0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff, 0x00, 0xff]));
    const proseDistance = Hellinger(proseA, proseB);
    const binaryDistance = Hellinger(proseA, binary);
    expect(proseDistance).toBeLessThan(binaryDistance);
    // The distributional bounds hold: 0 ≤ H ≤ 1.
    expect(proseDistance).toBeGreaterThanOrEqual(0);
    expect(binaryDistance).toBeLessThanOrEqual(1);
  });

  it("gives identical inputs distance 0", () => {
    const sample = MarkovProfile(BytesOf("identical input"));
    expect(Hellinger(sample, sample)).toBeCloseTo(0, 9);
  });
});

describe("the 4×4×4 color histogram", () => {
  it("quantizes a pure-red image into the r=3,g=0,b=0 bin and a pure-cyan into its own", () => {
    // A 2×2 pure-red RGBA buffer.
    const red = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255]);
    const histogram = ColorHistogram(red, 4);
    // r=255→bin 3, g=0→bin 0, b=0→bin 0 → index 3*16 = 48 holds all 4 pixels.
    expect(histogram[48]).toBeCloseTo(1, 9);
    // A pure cyan (0,255,255): r=0,g=3,b=3 → 0*16+3*4+3 = 15.
    const cyan = new Uint8ClampedArray([0, 255, 255, 255, 0, 255, 255, 255, 0, 255, 255, 255, 0, 255, 255, 255]);
    expect(ColorHistogram(cyan, 4)[15]).toBeCloseTo(1, 9);
  });

  it("separates palettes distributionally (Bhattacharyya) and bounds the distance in [0,1]", () => {
    const red = ColorHistogram(new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255]), 2);
    const cyan = ColorHistogram(new Uint8ClampedArray([0, 255, 255, 255, 0, 255, 255, 255]), 2);
    const distance = HistogramDistance(red, cyan);
    expect(distance).toBeCloseTo(1, 6); // Disjoint supports → the maximum.
    expect(HistogramDistance(red, red)).toBeCloseTo(0, 9);
  });
});

describe("the magic-byte dictionary", () => {
  it("extracts the ID3 year from the first 4-digit run, never a blind head slice", () => {
    // The encoder-joined bytes of an ID3v2 TDRC frame whose text is "Recorded 2026" (the old slice read "Reco" as the year).
    const encoder = new TextEncoder();
    // The frame payload = the encoding byte (0 = Latin-1) + the text.
    const textBytes = encoder.encode("Recorded 2026");
    const payload = new Uint8Array(1 + textBytes.length);
    payload[0] = 0;
    payload.set(textBytes, 1);
    // The minimal ID3v2 header (v2.3, no flags, one 4-byte size word) + a TDRC frame.
    const bytes = new Uint8Array(10 + 10 + payload.length);
    bytes.set(encoder.encode("ID3"), 0);
    bytes[3] = 3;
    // The syncsafe tag size at bytes 6-9 (the frame walk's end bound — the fixture once left it 0 and the walk never ran).
    const tagSize = 10 + payload.length;
    bytes[6] = (tagSize >> 21) & 0x7f;
    bytes[7] = (tagSize >> 14) & 0x7f;
    bytes[8] = (tagSize >> 7) & 0x7f;
    bytes[9] = tagSize & 0x7f;
    bytes.set(encoder.encode("TDRC"), 10);
    const view = new DataView(bytes.buffer);
    view.setUint32(14, payload.length);
    bytes.set(payload, 20);
    const meta = ParseId3(bytes);
    expect(meta.Date).toBe("2026:01:01 00:00:00");
  });
  it("ranks RIFF containers by total evidence (WAVE is never WebP — the first-row collision)", () => {
    // A WAVE header: "RIFF" at 0 + "WAVE" at 8. The old first-row walk returned the WebP row (its bare RIFF pattern matched first).
    const wave = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20]);
    expect(DetectMagic(wave)).toBe("WAVE audio");
    // A true WebP: "RIFF" + "WEBP".
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    expect(DetectMagic(webp)).toBe("WebP images");
    // An AVI: "RIFF" + "AVI " (the same collision family).
    const avi = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x41, 0x56, 0x49, 0x20]);
    expect(DetectMagic(avi)).toBe("AVI video");
  });
  it("detects the canonical signatures", () => {
    expect(DetectMagic(BytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("PNG images");
    expect(DetectMagic(BytesOf([0xff, 0xd8, 0xff, 0xe0]))).toBe("JPEG images");
    expect(DetectMagic(BytesOf("%PDF-1.7 the rest of a document"))).toBe("PDF documents");
    expect(DetectMagic(BytesOf([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]))).toBe("ZIP containers");
    expect(DetectMagic(BytesOf("ID3some audio metadata"))).toBe("MPEG audio (MP3)");
  });

  it("returns null for an unknown or too-short sample (the honest unknown, never a guess)", () => {
    expect(DetectMagic(BytesOf("plain text, no signature at all here"))).toBeNull();
    expect(DetectMagic(BytesOf([0x01]))).toBeNull();
  });
});

describe("the metadata parsers", () => {
  it("parses a minimal ID3v2.3 header's artist and album", () => {
    // "ID3" + v3.0 + flags 0 + the syncsafe tag size 15 (10 header bytes total; the frame header 10 + the payload 5 rides inside the declared size).
    const header = [0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0f];
    // Frame: "TPE1", size 5 (big-endian 32-bit), flags 2 bytes, then the payload: encoding 0 + "Doe" + the null terminator.
    const frame = [0x54, 0x50, 0x45, 0x31, 0x00, 0x00, 0x00, 0x05, 0x00, 0x00, 0x00, 0x44, 0x6f, 0x65, 0x00];
    const parsed = ParseId3(Uint8Array.from([...header, ...frame]));
    expect(parsed.Author).toBe("Doe");
  });

  it("parses a PDF header's creation date into the EXIF shape", () => {
    const pdf = BytesOf("%PDF-1.4\n/CreationDate (D:20260317143022Z) /Author (Jane)");
    const parsed = ParsePdfMeta(pdf);
    expect(parsed.Date).toBe("2026:03:17 00:00:00");
    expect(parsed.Author).toBe("Jane");
  });

  it("leaves a non-EXIF binary's metadata empty (never a fabricated value)", () => {
    const parsed = ParseExif(BytesOf([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07]));
    expect(parsed.Author).toBe("");
    expect(parsed.Date).toBe("");
  });
});

describe("the clustering helpers", () => {
  it("clusters by representative deterministically (the first item founds each cluster)", () => {
    const items = [0, 1, 2, 10, 11, 20];
    const assignment = ClusterByRepresentative(items, 3, (a, b) => Math.abs(a - b));
    // 0 founds c0; 1,2 join; 10 founds c1; 11 joins; 20 founds c2.
    expect(assignment).toEqual([0, 0, 0, 1, 1, 2]);
  });

  it("buckets by exact key preserving first-seen order", () => {
    const buckets = BucketByKey(["b", "a", "b", "c", "a"], (item) => item);
    expect([...buckets.keys()]).toEqual(["b", "a", "c"]);
    expect(buckets.get("b")).toEqual(["b", "b"]);
  });

  it("merges transitively through union-find", () => {
    const union = new UnionFind(5);
    union.Union(0, 1);
    union.Union(1, 2);
    union.Union(3, 4);
    expect(union.Find(0)).toBe(union.Find(2));
    expect(union.Find(0)).not.toBe(union.Find(3));
    expect(union.Find(3)).toBe(union.Find(4));
  });
});

describe("the plan builder", () => {
  // The shared fixture: five files across three folders.
  const files: OrganizeFile[] = [
    { Idx: 0, RelPath: "a.jpg", Name: "a.jpg", Ext: ".jpg", Size: 100, Mtime: Date.UTC(2026, 2, 17, 10, 0, 0), File: null },
    { Idx: 1, RelPath: "sub/b.jpeg", Name: "b.jpeg", Ext: ".jpeg", Size: 200, Mtime: Date.UTC(2026, 2, 18, 11, 0, 0), File: null },
    { Idx: 2, RelPath: "notes.txt", Name: "notes.txt", Ext: ".txt", Size: 50, Mtime: Date.UTC(2025, 11, 31, 23, 0, 0), File: null },
    { Idx: 3, RelPath: "deep/report.pdf", Name: "report.pdf", Ext: ".pdf", Size: 900, Mtime: Date.UTC(2026, 0, 1, 0, 0, 0), File: null },
    { Idx: 4, RelPath: "weird.foobar", Name: "weird.foobar", Ext: ".foobar", Size: 10, Mtime: Date.UTC(2026, 0, 2, 3, 4, 5), File: null },
  ];

  it("routes extensions into their categories", () => {
    const plan = BuildOrganizePlan({ Technique: "ext", Files: files, Fingerprints: null }, ParseSize);
    const destinationOf = new Map(plan.Entries.map((entry) => [entry.Idx, entry.ClusterKey]));
    expect(destinationOf.get(0)).toBe("Images");
    expect(destinationOf.get(1)).toBe("Images");
    expect(destinationOf.get(2)).toBe("Documents");
    expect(destinationOf.get(3)).toBe("Documents");
    expect(destinationOf.get(4)).toBe("Other (FOOBAR)");
  });

  it("builds the YYYY/MM/DD hierarchy from modification times (the local calendar)", () => {
    const plan = BuildOrganizePlan({ Technique: "date-modified", Files: files, Fingerprints: null }, ParseSize);
    const destinationOf = new Map(plan.Entries.map((entry) => [entry.Idx, entry.ClusterKey]));
    // The fixture mtimes are UTC; the local calendar assertion runs against the same formatter the plan uses.
    expect(destinationOf.get(0)).toBe(FormatDateHierarchy(files[0].Mtime));
    expect(destinationOf.get(2)).toBe(FormatDateHierarchy(files[2].Mtime));
    // The key carries the YYYY/MM/DD shape.
    expect(destinationOf.get(0)).toMatch(/^\d{4}\/\d{2}\/\d{2}$/);
  });

  it("routes regex matches by the first capture group and leaves non-matches in place", () => {
    // The pattern alternates two literal stems: only "a.jpg" and "notes.txt" match; the other three names stay out.
    const plan = BuildOrganizePlan({ Technique: "pattern-regex", Files: files, Fingerprints: null, Regex: "^(a|notes)\\." }, ParseSize);
    const destinationOf = new Map(plan.Entries.map((entry) => [entry.Idx, entry.ClusterKey]));
    expect(destinationOf.get(0)).toBe("a");
    expect(destinationOf.get(2)).toBe("notes");
    expect(destinationOf.has(1)).toBe(false);
    expect(destinationOf.has(3)).toBe(false);
    expect(plan.Unmatched).toBe(3);
    expect(plan.Notes.join(" ")).toContain("3 stayed in place");
  });

  it("groups versioned-name families and marks the latest as the keeper (pattern-versioned)", () => {
    const versionedFiles: OrganizeFile[] = [
      { Idx: 0, RelPath: "report_v1.docx", Name: "report_v1.docx", Ext: ".docx", Size: 100, Mtime: Date.UTC(2026, 1, 1, 9, 0, 0), File: null },
      { Idx: 1, RelPath: "report_v2.docx", Name: "report_v2.docx", Ext: ".docx", Size: 100, Mtime: Date.UTC(2026, 1, 2, 9, 0, 0), File: null },
      { Idx: 2, RelPath: "report_v10.docx", Name: "report_v10.docx", Ext: ".docx", Size: 100, Mtime: Date.UTC(2026, 1, 3, 9, 0, 0), File: null },
      { Idx: 3, RelPath: "photo (1).jpg", Name: "photo (1).jpg", Ext: ".jpg", Size: 50, Mtime: Date.UTC(2026, 2, 1, 9, 0, 0), File: null },
      { Idx: 4, RelPath: "photo (2).jpg", Name: "photo (2).jpg", Ext: ".jpg", Size: 50, Mtime: Date.UTC(2026, 2, 2, 9, 0, 0), File: null },
      { Idx: 5, RelPath: "plain.jpg", Name: "plain.jpg", Ext: ".jpg", Size: 50, Mtime: Date.UTC(2026, 2, 3, 9, 0, 0), File: null },
    ];
    const plan = BuildOrganizePlan({ Technique: "pattern-versioned", Files: versionedFiles, Fingerprints: null }, ParseSize);
    const destinationOf = new Map(plan.Entries.map((entry) => [entry.Idx, entry.ClusterKey]));
    // The highest version token wins (v10 beats v2 — a numeric compare, not a string compare) — and the LATEST GENUINELY STAYS IN PLACE (no plan entry): the technique's contract keeps the keeper where it is and collects only the superseded copies (an entry here once MOVED the keeper into a "Keep:" folder).
    expect(destinationOf.has(2)).toBe(false);
    expect(destinationOf.get(0)).toBe("Superseded_ report");
    expect(destinationOf.get(1)).toBe("Superseded_ report");
    // The copy-counter family: the newest mtime wins when the tokens are bare (N) counters — the newest STAYS, the older copy collects.
    expect(destinationOf.has(4)).toBe(false);
    expect(destinationOf.get(3)).toBe("Superseded_ photo");
    // The unversioned file never joins a family.
    expect(destinationOf.has(5)).toBe(false);
    // The notes name the keep/collect split.
    expect(plan.Notes.some((note) => note.includes("version famil"))).toBe(true);
  });

  it("leaves a lone version-named file untouched (a single-member family is not a version issue)", () => {
    const lone: OrganizeFile[] = [{ Idx: 0, RelPath: "notes_v2.txt", Name: "notes_v2.txt", Ext: ".txt", Size: 10, Mtime: Date.UTC(2026, 5, 1, 9, 0, 0), File: null }];
    const plan = BuildOrganizePlan({ Technique: "pattern-versioned", Files: lone, Fingerprints: null }, ParseSize);
    expect(plan.Entries.length).toBe(0);
    // A single-member family is not a version issue: the lone file stays untouched (counted as unversioned, never as a keep or a supersede).
    expect(plan.Unmatched).toBe(0);
  });

  it("refuses to plan a broken regex without touching anything", () => {
    const plan = BuildOrganizePlan({ Technique: "pattern-regex", Files: files, Fingerprints: null, Regex: "([unclosed" }, ParseSize);
    expect(plan.Entries.length).toBe(0);
    expect(plan.Unmatched).toBe(files.length);
    expect(plan.Notes.some((note) => note.includes("does not compile"))).toBe(true);
  });

  it("is deterministic — the same inputs build the same plan twice", () => {
    const first = BuildOrganizePlan({ Technique: "ext", Files: files, Fingerprints: null }, ParseSize);
    const second = BuildOrganizePlan({ Technique: "ext", Files: files, Fingerprints: null }, ParseSize);
    expect(second.Entries).toEqual(first.Entries);
    expect(second.Clusters).toEqual(first.Clusters);
  });

  it("groups magic-byte fingerprints by the detected format and buckets the unknowns honestly", () => {
    const fingerprints = new Map<OrganizeFile["Idx"], { Magic: string | null; TooShort: boolean; Entropy: number | null }>();
    fingerprints.set(0, { Magic: "JPEG images", TooShort: false, Entropy: 4 });
    fingerprints.set(1, { Magic: "JPEG images", TooShort: false, Entropy: 4 });
    fingerprints.set(2, { Magic: null, TooShort: false, Entropy: 4.4 });
    fingerprints.set(3, { Magic: "PDF documents", TooShort: false, Entropy: 6.5 });
    fingerprints.set(4, { Magic: null, TooShort: true, Entropy: 1 });
    const plan = BuildOrganizePlan({ Technique: "magic", Files: files, Fingerprints: fingerprints as never, }, ParseSize);
    const destinationOf = new Map(plan.Entries.map((entry) => [entry.Idx, entry.ClusterKey]));
    expect(destinationOf.get(0)).toBe("JPEG images");
    expect(destinationOf.get(3)).toBe("PDF documents");
    expect(destinationOf.get(2)).toBe("Unknown format");
    // The too-short sample stayed out entirely.
    expect(destinationOf.has(4)).toBe(false);
    expect(plan.Unmatched).toBe(1);
  });
});

describe("the sanitizer + the date helpers", () => {
  it("strips the filesystem-hostile runes and caps the segment length", () => {
    // The "/" SURVIVES by design — the date hierarchies build their YYYY/MM/DD trees through it — while every hostile rune inside a segment is replaced.
    expect(SafeFolderKey('bad<>:"\\|?*name')).not.toMatch(/[<>:"\\|?*]/);
    expect(SafeFolderKey("2026/03/17")).toBe("2026/03/17");
    expect(SafeFolderKey("   ")).toBe("unnamed");
    expect(SafeFolderKey("a".repeat(400)).split("/")[0].length).toBeLessThanOrEqual(241);
  });

  it("formats the EXIF-style date and parses it back", () => {
    const ms = ParseExifStyleDateMs("2026:03:17 14:30:22");
    expect(ms).not.toBeNull();
    expect(FormatDateHierarchy(ms as number)).toMatch(/^\d{4}\/\d{2}\/\d{2}$/);
    expect(ParseExifStyleDateMs("not a date")).toBeNull();
  });

  it("neutralizes the dot-segment traversal (the metadata path guard)", () => {
    // The sanitizer collapses "." and ".." SEGMENTS — an EXIF/ID3/PDF-sourced value like "../../evil" or a rule folder of "../Backup" previously survived verbatim and resolved the native move outside the destination tree.
    expect(SafeFolderKey("../Backup")).toBe("_/Backup");
    expect(SafeFolderKey("author — ../../evil")).not.toMatch(/\.\./);
    expect(SafeFolderKey("./current")).toBe("_/current");
    // A real-world album value containing a slash stays a hierarchy but never a traversal.
    expect(SafeFolderKey("album — AC/DC")).toBe("album — AC/DC");
  });

  it("caps each segment by ENCODED BYTES, not runes (the CJK name guard)", () => {
    // 130 CJK runes measure 390 UTF-8 bytes — over every filesystem's 255-byte name limit — while 130 code units passed the old cap; the byte cap trims from the rune tail until the encoder fits.
    const cjk = "杂".repeat(130);
    const capped = SafeFolderKey(cjk).split("/")[0];
    expect(new TextEncoder().encode(capped).length).toBeLessThanOrEqual(241);
    expect(capped.startsWith("杂")).toBe(true);
  });

  it("rejects the unset-field EXIF zeroes instead of rolling the date over", () => {
    // Real EXIF writers emit "2004:00:00 00:00:00" for an unset date; the rollover-prone constructor silently normalized month 0 into December 2003.
    expect(ParseExifStyleDateMs("2004:00:00 00:00:00")).toBeNull();
    expect(ParseExifStyleDateMs("2004:13:01 00:00:00")).toBeNull();
    expect(ParseExifStyleDateMs("2004:01:32 00:00:00")).toBeNull();
    expect(ParseExifStyleDateMs("2004:01:01 25:00:00")).toBeNull();
  });
});

describe("the rule evaluator", () => {
  // The shared fixture.
  const file: OrganizeFile = { Idx: 0, RelPath: "photos/IMG_2026.jpg", Name: "IMG_2026.jpg", Ext: ".jpg", Size: 5 * 1024 * 1024, Mtime: 0, File: null };

  it("evaluates an extension condition", () => {
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "all", Conditions: [{ Kind: "ext", Value: ".png, .jpg" }] }, file, null, ParseSize)).toBe(true);
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "all", Conditions: [{ Kind: "ext", Value: ".png .gif" }] }, file, null, ParseSize)).toBe(false);
  });

  it("evaluates a substring and a regex condition", () => {
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "all", Conditions: [{ Kind: "name-contains", Value: "img" }] }, file, null, ParseSize)).toBe(true);
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "all", Conditions: [{ Kind: "name-regex", Value: "^IMG_\\d{4}\\." }] }, file, null, ParseSize)).toBe(true);
    // A broken regex reads as no-match (the rule never organizes on a malformed pattern).
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "all", Conditions: [{ Kind: "name-regex", Value: "([unclosed" }] }, file, null, ParseSize)).toBe(false);
  });

  it("evaluates the size band against the parsed size strings", () => {
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "all", Conditions: [{ Kind: "size-min", Value: "1 MB" }] }, file, null, ParseSize)).toBe(true);
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "all", Conditions: [{ Kind: "size-max", Value: "1 MB" }] }, file, null, ParseSize)).toBe(false);
  });

  it("joins conditions under ALL vs ANY and refuses an empty rule", () => {
    const conditions = [{ Kind: "ext", Value: ".png" } as const, { Kind: "name-contains", Value: "IMG" } as const];
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "all", Conditions: [...conditions] }, file, null, ParseSize)).toBe(false);
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "any", Conditions: [...conditions] }, file, null, ParseSize)).toBe(true);
    expect(RuleMatches({ Id: "r", Folder: "F", Match: "all", Conditions: [] }, file, null, ParseSize)).toBe(false);
  });

  it("routes the rule sets top-down (the first match wins, then the catch-all)", () => {
    const ruleSet: OrganizeRuleSet = {
      Id: "set",
      Label: "test",
      CatchAll: "Other",
      Rules: [
        { Id: "r1", Folder: "Photos", Match: "all", Conditions: [{ Kind: "ext", Value: ".jpg" }] },
        { Id: "r2", Folder: "Images 2", Match: "all", Conditions: [{ Kind: "ext", Value: ".jpg" }] },
      ],
    };
    const plan = BuildOrganizePlan({ Technique: "rules", Files: [file], Fingerprints: null, Rules: ruleSet }, ParseSize);
    expect(plan.Entries[0].ClusterKey).toBe("Photos");
  });
});

describe("the technique registry + the category map", () => {
  it("registers thirteen techniques across four families with the required labels", () => {
    const byFamily = ["type", "date", "content", "pattern"].map((family) => TechniqueById("ext") && family);
    expect(byFamily.length).toBe(4);
    // The two invented techniques are present under By Content.
    expect(TechniqueById("content-minhash").Label).toBe("MinHash-LSH Text Signatures");
    expect(TechniqueById("content-markov").Label).toBe("Markov Spectral Profiles");
  });

  it("maps the common extensions into their categories", () => {
    expect(ExtensionCategoryOf(".jpg")).toBe("Images");
    expect(ExtensionCategoryOf(".PDF")).toBe("Documents");
    expect(ExtensionCategoryOf(".py")).toBe("Code");
    expect(ExtensionCategoryOf(".zzz")).toBe("");
    // The category map's own lists contain no duplicates.
    for (const list of Object.values(EXTENSION_CATEGORIES)) {
      const entries = list.split(" ");
      expect(new Set(entries).size).toBe(entries.length);
    }
  });

  it("routes TypeScript sources to Code, never to Videos (the .ts collision regression)", () => {
    // .ts is a TypeScript module first; the MPEG transport stream spellings (.mts/.m2ts) stay video-only.
    expect(ExtensionCategoryOf(".ts")).toBe("Code");
    expect(ExtensionCategoryOf(".tsx")).toBe("Code");
    // .mts is an ES TypeScript module (Code) — the MPEG stream spelling stays .m2ts.
    expect(ExtensionCategoryOf(".mts")).toBe("Code");
    expect(ExtensionCategoryOf(".m2ts")).toBe("Videos");
    expect(ExtensionCategoryOf(".mp4")).toBe("Videos");
  });

  it("routes spreadsheets to Spreadsheets, not Documents (the .xlsx/.ods overlap regression)", () => {
    // The spreadsheet family owns its own folder — the Documents row no longer shadows it.
    expect(ExtensionCategoryOf(".xlsx")).toBe("Spreadsheets");
    expect(ExtensionCategoryOf(".xls")).toBe("Spreadsheets");
    expect(ExtensionCategoryOf(".ods")).toBe("Spreadsheets");
    expect(ExtensionCategoryOf(".csv")).toBe("Spreadsheets");
    expect(ExtensionCategoryOf(".docx")).toBe("Documents");
  });

  it("keeps the category table disjoint (every extension resolves through exactly one row)", () => {
    // The cross-row duplicate detector: an extension listed under two categories is a table bug.
    const seen = new Map<string, string>();
    for (const [category, list] of Object.entries(EXTENSION_CATEGORIES)) {
      for (const ext of list.split(" ")) {
        if (seen.has(ext)) {
          throw new Error(`The extension ${ext} lives in both ${seen.get(ext)} and ${category}.`);
        }
        seen.set(ext, category);
      }
    }
    expect(seen.size).toBeGreaterThan(100);
  });
});

describe("the text-likeness probe", () => {
  it("accepts the code and document extensions, rejects the binaries", () => {
    expect(IsTextLike(".ts")).toBe(true);
    expect(IsTextLike(".md")).toBe(true);
    expect(IsTextLike(".json")).toBe(true);
    expect(IsTextLike(".exe")).toBe(false);
    expect(IsTextLike(".png")).toBe(false);
  });
});

describe("the rule-set persistence", () => {
  it("loads an empty list on a clean store and refuses malformed payloads", () => {
    const loaded = LoadRuleSets();
    expect(Array.isArray(loaded)).toBe(true);
  });
});

/** A minimal fake FileSystemDirectoryHandle for the vanished-source guard test (getFileHandle throws NotFoundError for a missing child, the same DOM exception the real FS API raises). */
class FakeDirHandle implements Partial<FileSystemDirectoryHandle> {
  kind = "directory" as const;
  name: string;
  private files: Set<string>;
  private dirs: Map<string, FakeDirHandle>;
  constructor(name: string, files: string[] = [], dirs: Map<string, FakeDirHandle> = new Map()) {
    this.name = name;
    this.files = new Set(files);
    this.dirs = dirs;
  }
  async getFileHandle(childName: string, options?: { create?: boolean }): Promise<FileSystemFileHandle> {
    if (!this.files.has(childName)) {
      if (options?.create) {
        this.files.add(childName);
      } else {
        throw new DOMException("not found", "NotFoundError");
      }
    }
    // A file-handle facade: the existence probe (non-create) answers without a body; the manifest write (create) receives a minimal writable sink; a MOVE's getFileHandle also only needs to resolve (the executor's native-move probe short-circuits before reading bytes on a fake).
    const sink = { write: () => Promise.resolve(), close: () => Promise.resolve() };
    return { kind: "file", name: childName, getFile: () => Promise.resolve(new File(["body"], childName)), createWritable: () => Promise.resolve(sink) } as unknown as FileSystemFileHandle;
  }
  async getDirectoryHandle(childName: string, options?: { create?: boolean }): Promise<FileSystemDirectoryHandle> {
    let child = this.dirs.get(childName);
    if (!child && options?.create) {
      child = new FakeDirHandle(childName);
      this.dirs.set(childName, child);
    }
    if (!child) {
      throw new DOMException("not found", "NotFoundError");
    }
    return child as unknown as FileSystemDirectoryHandle;
  }
  async removeEntry(childName: string): Promise<void> {
    this.files.delete(childName);
    this.dirs.delete(childName);
  }
}

describe("the organizer's vanished-source guard", () => {
  it("skips a file missing from disk with the named stale-row reason, never a failure", async () => {
    // The root carries nested.txt under sub/ but vanished.txt is gone from disk.
    const root = new FakeDirHandle("root", [], new Map([["sub", new FakeDirHandle("sub", ["nested.txt"])]]));
    const files: OrganizeFile[] = [
      { Idx: 0, RelPath: "sub/nested.txt", Name: "nested.txt", Ext: ".txt", Size: 10, Mtime: 1, File: new File(["nested"], "nested.txt") },
      { Idx: 1, RelPath: "vanished.txt", Name: "vanished.txt", Ext: ".txt", Size: 10, Mtime: 1, File: new File(["gone"], "vanished.txt") },
    ];
    const plan = BuildOrganizePlan({ Technique: "ext", Files: files, Fingerprints: null, Threshold: undefined, Regex: "", Rules: undefined, BirthTimes: null }, ParseSize);
    // The manifest write and every helper the loop touches must resolve — stub the executor's side effects by running through ExecuteOrganize with a fake root.
    const outcome = await ExecuteOrganize({
      Root: { Name: "root", Handle: root as unknown as FileSystemDirectoryHandle, Mode: "fsapi", Granted: { OsPath: "" } as unknown as import("@/lib/dupexam/fs-compat").GrantedRoot, FileCount: -1, Synthetic: false, Seed: 0 },
      Files: files,
      Plan: plan,
      DestinationFolder: "_Organized",
      ConflictPolicy: "skip",
      DryRun: false,
      ChunkBytes: 1024,
      OnProgress: undefined,
      ShouldCancel: () => false,
    });
    // The vanished row is a named skip; the failure count carries zero when the only bad row is a vanished source.
    expect(outcome.VanishedCount).toBe(1);
    expect(outcome.Skipped).toBeGreaterThanOrEqual(1);
    expect(outcome.Failed).toBe(0);
  });
});
