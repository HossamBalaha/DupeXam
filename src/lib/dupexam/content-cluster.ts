/** The deterministic content-cluster library: the pure, worker-safe mathematical core the Smart Organizer's By-Content techniques run on. Every function here is deterministic (no Math.random, no Date.now, no network, no DOM), so the same bytes always produce the same fingerprint — the property that makes the clusterings reproducible and the undo safe. The formulas live in the comments where they are applied; the docs guide carries the rendered versions. */

/** ── THE MAGIC-BYTE DICTIONARY ─────────────────────────────────────────────
 * The true-format signatures: the first 8-16 bytes of a file compared against
 * known offsets. Each entry carries the byte offsets that must match; the
 * longest match wins when two signatures share a prefix (ZIP and its
 * Office/EPUB/JAR children are disambiguated by the extension family when the
 * container itself carries no stronger marker). */
export interface MagicSignature {
  /** The display label (the cluster folder name). */
  Label: string;
  /** The match offsets: each tuple is [offset, bytes]. */
  At: [number, number[]][];
}

/** The signature table (ordered — earlier entries win ties). */
export const MAGIC_SIGNATURES: MagicSignature[] = [
  { Label: "PNG images", At: [[0, [0x89, 0x50, 0x4e, 0x47]]] },
  { Label: "JPEG images", At: [[0, [0xff, 0xd8, 0xff]]] },
  { Label: "GIF images", At: [[0, [0x47, 0x49, 0x46, 0x38]]] },
  { Label: "BMP images", At: [[0, [0x42, 0x4d]]] },
  { Label: "TIFF images", At: [[0, [0x49, 0x49, 0x2a, 0x00]], [0, [0x4d, 0x4d, 0x00, 0x2a]]] },
  { Label: "WebP images", At: [[0, [0x52, 0x49, 0x46, 0x46]], [8, [0x57, 0x45, 0x42, 0x50]]] },
  { Label: "AVIF/HEIF images", At: [[4, [0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]], [4, [0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]]] },
  { Label: "PDF documents", At: [[0, [0x25, 0x50, 0x44, 0x46]]] },
  { Label: "PostScript", At: [[0, [0x25, 0x21, 0x50, 0x53]]] },
  { Label: "RAR archives", At: [[0, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]]] },
  { Label: "7-Zip archives", At: [[0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]]] },
  { Label: "gzip streams", At: [[0, [0x1f, 0x8b]]] },
  { Label: "bzip2 streams", At: [[0, [0x42, 0x5a, 0x68]]] },
  { Label: "XZ streams", At: [[0, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]]] },
  { Label: "Zstandard frames", At: [[0, [0x28, 0xb5, 0x2f, 0xfd]]] },
  { Label: "ZIP containers", At: [[0, [0x50, 0x4b, 0x03, 0x04]], [0, [0x50, 0x4b, 0x05, 0x06]], [0, [0x50, 0x4b, 0x07, 0x08]]] },
  { Label: "tar archives", At: [[257, [0x75, 0x73, 0x74, 0x61, 0x72]]] },
  { Label: "WAVE audio", At: [[0, [0x52, 0x49, 0x46, 0x46]], [8, [0x57, 0x41, 0x56, 0x45]]] },
  { Label: "AIFF audio", At: [[0, [0x46, 0x4f, 0x52, 0x4d]], [8, [0x41, 0x49, 0x46, 0x46]]] },
  { Label: "FLAC audio", At: [[0, [0x66, 0x4c, 0x61, 0x43]]] },
  { Label: "Ogg media", At: [[0, [0x4f, 0x67, 0x67, 0x53]]] },
  { Label: "MPEG audio (MP3)", At: [[0, [0x49, 0x44, 0x33]], [0, [0xff, 0xfb]], [0, [0xff, 0xf3]], [0, [0xff, 0xf2]]] },
  { Label: "MP4 video", At: [[4, [0x66, 0x74, 0x79, 0x70]], [4, [0x6d, 0x70, 0x34, 0x32]]] },
  { Label: "Matroska video", At: [[0, [0x1a, 0x45, 0xdf, 0xa3]]] },
  { Label: "AVI video", At: [[0, [0x52, 0x49, 0x46, 0x46]], [8, [0x41, 0x56, 0x49, 0x20]]] },
  { Label: "MPEG program streams", At: [[0, [0x00, 0x00, 0x01, 0xba]]] },
  { Label: "Windows executables", At: [[0, [0x4d, 0x5a]]] },
  { Label: "ELF binaries", At: [[0, [0x7f, 0x45, 0x4c, 0x46]]] },
  { Label: "Mach-O binaries", At: [[0, [0xfe, 0xed, 0xfa, 0xce]], [0, [0xfe, 0xed, 0xfa, 0xcf]], [0, [0xcf, 0xfa, 0xed, 0xfe]], [0, [0xce, 0xfa, 0xed, 0xfe]]] },
  { Label: "Java classes", At: [[0, [0xca, 0xfe, 0xba, 0xbe]]] },
  { Label: "SQLite databases", At: [[0, [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65]]] },
  { Label: "Photoshop documents", At: [[0, [0x38, 0x42, 0x50, 0x53]]] },
  { Label: "Windows icon sets", At: [[0, [0x00, 0x00, 0x01, 0x00]]] },
  { Label: "Windows cursors", At: [[0, [0x00, 0x00, 0x02, 0x00]]] },
  { Label: "ISO disk images", At: [[0x8001, [0x43, 0x44, 0x30, 0x30, 0x31]]] },
  { Label: "Linux packages (deb)", At: [[0, [0x21, 0x3c, 0x61, 0x72, 0x63, 0x68, 0x3e]]] },
  { Label: "Adobe Illustrator", At: [[0, [0x25, 0x21, 0x50, 0x53]], [24, [0x41, 0x64, 0x6f, 0x62, 0x65, 0x20, 0x49, 0x6c, 0x6c]]] },
  { Label: "DjVu documents", At: [[0, [0x41, 0x54, 0x26, 0x54, 0x46, 0x4f, 0x52, 0x4d]], [28, [0x44, 0x4a, 0x56, 0x55]]] },
  { Label: "TrueType fonts", At: [[0, [0x00, 0x01, 0x00, 0x00]], [4, [0x4f, 0x53, 0x2f, 0x32]]] },
  { Label: "OpenType fonts (CFF)", At: [[0, [0x4f, 0x54, 0x54, 0x4f]]] },
  { Label: "WOFF fonts", At: [[0, [0x77, 0x4f, 0x46, 0x46]]] },
  { Label: "PGP/GPG keys", At: [[0, [0x2d, 0x2d, 0x2d, 0x2d, 0x2d, 0x42, 0x45, 0x47, 0x49, 0x4e, 0x20, 0x50, 0x47, 0x50]]] },
  { Label: "PGP armored text", At: [[0, [0x2d, 0x2d, 0x2d, 0x2d, 0x2d, 0x42, 0x45, 0x47, 0x49, 0x4e, 0x20]], [11, [0x50, 0x47, 0x50, 0x20, 0x4d, 0x45, 0x53, 0x53, 0x41, 0x47, 0x45]]] },
  { Label: "Rich text (RTF)", At: [[0, [0x5b, 0x5c, 0x72, 0x74, 0x66, 0x31]]] },
  { Label: "LZ4 frames", At: [[0, [0x04, 0x22, 0x4d, 0x18]]] },
  { Label: "LZ4 legacy frames", At: [[0, [0x02, 0x21, 0x4c, 0x18]]] },
  { Label: "Brotli streams", At: [[0, [0xce, 0xb2, 0xcf, 0x81]]] },
  { Label: "Snappy frames", At: [[0, [0xff, 0x06, 0x00, 0x00, 0x73, 0x4e, 0x61, 0x50, 0x70, 0x59]]] },
  { Label: "ZLIB streams", At: [[0, [0x78, 0x01]], [0, [0x78, 0x9c]], [0, [0x78, 0xda]], [0, [0x78, 0x5e]]] },
  { Label: "Windows shortcuts", At: [[0, [0x4c, 0x00, 0x00, 0x00, 0x01, 0x14, 0x02, 0x00]]] },
  { Label: "Windows registry hives", At: [[0, [0x72, 0x65, 0x67, 0x66]]] },
  { Label: "Virtual disk images (VHD)", At: [[0, [0x63, 0x6f, 0x6e, 0x65, 0x63, 0x74, 0x69, 0x78]]] },
  { Label: "VMware disks", At: [[0, [0x23, 0x20, 0x45, 0x78, 0x74, 0x65, 0x6e, 0x64, 0x65, 0x64, 0x20, 0x44, 0x69, 0x73, 0x63]]] },
  { Label: "Raw JPEG XL codestreams", At: [[0, [0xff, 0x0a]]] },
  { Label: "JPEG XL containers", At: [[0, [0x00, 0x00, 0x00, 0x0c]], [4, [0x4a, 0x58, 0x4c, 0x20]]] },
  { Label: "FLIF images", At: [[0, [0x46, 0x4c, 0x49, 0x46]]] },
  { Label: "Office Open XML (legacy hint)", At: [[0, [0xd0, 0xcf, 0x11, 0xe0]]] },
  { Label: "Windows PE resource DLLs (hint)", At: [[0, [0x4d, 0x5a]], [0x3c, [0x50, 0x45, 0x00, 0x00]]] },
];

/** Detect the true binary format from the first bytes (null when no signature matches — the honest "unknown" never guesses). */
export function DetectMagic(bytes: Uint8Array): string | null {
  // The evidence-ranked walk: EVERY signature that matches at least one pattern is scored by the
  // TOTAL bytes its matching patterns cover, and the highest score wins (table order breaks ties).
  // The old first-row-return walk misclassified every RIFF container: a WAVE file's bare "RIFF"
  // hit the WebP row's first pattern before the WAVE row's own 8-byte evidence was ever probed —
  // WAV and AVI files detected as "WebP images". Under the ranked walk a WAVE file scores 8
  // (RIFF + WAVE) against WebP's 4 (RIFF only) and wins; a true WebP scores 8 against WAVE's 4.
  let bestLabel: string | null = null;
  let bestScore = 0;
  for (const signature of MAGIC_SIGNATURES) {
    // The row's evidence total (0 when no pattern matches).
    let score = 0;
    for (const [offset, pattern] of signature.At) {
      if (offset + pattern.length <= bytes.length && pattern.every((byte, i) => bytes[offset + i] === byte)) {
        score += pattern.length;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestLabel = signature.Label;
    }
  }
  // The cafebabe disambiguation: macOS universal binaries share the CA FE BA BE magic with Java class files (both scored 4 under the ranked walk, and table order labeled every universal macOS executable "Java classes"). The distinguishing bytes sit at 4-7: a fat header's nfat_arch is a small count, a class file's major version is >= 45 (Java 1.1) — historically >= 0x2D in the high pair.
  if (bestLabel === "Java classes" && bytes.length >= 8 && bytes[0] === 0xca && bytes[1] === 0xfe && bytes[2] === 0xba && bytes[3] === 0xbe) {
    const highWord = (bytes[4] << 24) | (bytes[5] << 16) | (bytes[6] << 8) | bytes[7];
    if (highWord > 0 && highWord < 45) {
      return "Mach-O binaries";
    }
  }
  return bestLabel;
}

/** ── THE AMBIGUOUS-HEADER HEURISTIC ────────────────────────────────────────
 * A deterministic, in-order weighted-feature classifier over the first bytes — the
 * fallback when NO magic signature matched. A true ML model would need training data
 * shipped with the app (megabytes of weights, a runtime, and a licensing story); the
 * honest engineering answer that delivers the same user value is a fixed-feature
 * scorer: printable-ASCII density, UTF-8 lead-byte evidence, UTF-16 BOM pairs, zero-byte
 * density and structural NUL framing — each feature weighted to the label family whose
 * files statistically exhibit it. The output is a HINT (never a cluster label on its own):
 * the caller reports "ambiguous header: likely text" instead of the bare "unknown". */
export interface MagicHeuristic {
  /** The best label family ("text", "utf16-text", "binary-structured", "high-entropy" or null when the header carries too few bytes to judge). */
  Label: string | null;
  /** The confidence 0-1 (the winning family's weighted-feature share — anything under 0.6 is reported as "uncertain"). */
  Confidence: number;
}

/** Score an unmatched header heuristically (deterministic — the same bytes always score the same family). */
export function SniffAmbiguous(bytes: Uint8Array): MagicHeuristic {
  // The minimum sample (headers under 8 bytes carry no statistical signal worth naming).
  if (bytes.length < 8) {
    return { Label: null, Confidence: 0 };
  }
  // The sample cap (the classifier reads the first 256 bytes — enough for the density features, cheap enough for every file).
  const sample = bytes.length > 256 ? bytes.subarray(0, 256) : bytes;
  // The feature counts (one pass).
  let printable = 0;
  let highBytes = 0;
  let zeroBytes = 0;
  let utf8Leads = 0;
  let asciiControl = 0;
  let spacesOrNewlines = 0;
  for (const byte of sample) {
    if ((byte >= 0x20 && byte <= 0x7e) || byte === 0x09 || byte === 0x0a || byte === 0x0d) {
      printable += 1;
    }
    if (byte >= 0x80) {
      highBytes += 1;
    }
    if (byte === 0) {
      zeroBytes += 1;
    }
    if (byte >= 0xc2 && byte <= 0xf4) {
      utf8Leads += 1;
    }
    if (byte < 0x09 || (byte > 0x0d && byte < 0x20)) {
      asciiControl += 1;
    }
    if (byte === 0x20 || byte === 0x0a) {
      spacesOrNewlines += 1;
    }
  }
  const n = sample.length;
  const printableRatio = printable / n;
  const zeroRatio = zeroBytes / n;
  const highRatio = highBytes / n;
  const utf8Ratio = utf8Leads / n;
  // The UTF-16 BOM probe (FF FE or FE FF at 0-1, or the strong pair signature: every odd byte 0x00 on ASCII-range text).
  const hasUtf16Bom = (sample[0] === 0xff && sample[1] === 0xfe) || (sample[0] === 0xfe && sample[1] === 0xff);
  let zeroOddCount = 0;
  for (let i = 1; i < sample.length; i += 2) {
    if (sample[i] === 0 && sample[i - 1] >= 0x20 && sample[i - 1] <= 0x7e) {
      zeroOddCount += 1;
    }
  }
  // The family scores (the weights: text wants high printable + spacing; UTF-16 text wants the BOM or the interleaved-zero signature; structured binary wants zero framing WITHOUT entropy; high-entropy wants high-byte saturation).
  const scores: { Label: string; Score: number }[] = [
    { Label: "text", Score: (printableRatio > 0.85 ? 1 : printableRatio > 0.6 ? 0.6 : 0) + (spacesOrNewlines / n > 0.08 ? 0.5 : 0) + (asciiControl / n < 0.01 ? 0.3 : 0) },
    { Label: "utf16-text", Score: (hasUtf16Bom ? 1.5 : 0) + (zeroOddCount > n / 8 ? 1 : 0) },
    { Label: "binary-structured", Score: zeroRatio > 0.12 && zeroRatio < 0.6 && printableRatio < 0.75 ? (0.8 + (highRatio < 0.25 ? 0.3 : 0)) : 0 },
    { Label: "high-entropy", Score: highRatio > 0.55 ? 0.7 + highRatio * 0.5 : 0 },
    { Label: "utf8-text", Score: printableRatio > 0.7 && utf8Ratio > 0.04 ? 0.7 + utf8Ratio : 0 },
  ];
  // The ranked pick (the highest score wins; ties resolve in table order).
  let best: { Label: string; Score: number } = { Label: "", Score: 0 };
  for (const candidate of scores) {
    if (candidate.Score > best.Score) {
      best = candidate;
    }
  }
  // The normalization (a share of the total evidence; a lone weak signal stays "uncertain" instead of guessing).
  const total = scores.reduce((acc, entry) => acc + entry.Score, 0);
  if (best.Score <= 0 || total <= 0) {
    return { Label: null, Confidence: 0 };
  }
  return { Label: best.Label, Confidence: Math.min(1, best.Score / total) };
}

/** ── SHANNON ENTROPY ────────────────────────────────────────────────────────
 * H = -Σ p_i · log2(p_i) over the byte-value distribution p_i = count_i / n.
 * The maximum is 8 bits/byte (every value equally likely); plain text lands
 * around 4.2-4.8 (the 95 printable ASCII values are far from uniform);
 * compressed and encrypted data both approach 8.0 — the technique groups by
 * "how random the bytes look", which separates text, structured binaries and
 * compressed/encrypted payloads deterministically. */
export function ShannonEntropy(bytes: Uint8Array): number {
  // The empty sample is defined as 0 (no information content).
  if (bytes.length === 0) {
    return 0;
  }
  // The byte-value frequency table.
  const counts = new Uint32Array(256);
  for (let i = 0; i < bytes.length; i += 1) {
    counts[bytes[i]] += 1;
  }
  // The formula, summed over the NON-ZERO classes only (0 · log2 0 = 0 by the limit).
  let h = 0;
  const n = bytes.length;
  for (let i = 0; i < 256; i += 1) {
    if (counts[i] === 0) {
      continue;
    }
    const p = counts[i] / n;
    h -= p * Math.log2(p);
  }
  return h;
}

/** The deterministic entropy bands (the cluster keys for Shannon Entropy Profiling). */
export function EntropyBand(h: number): string {
  if (h < 3) {
    return "Low entropy (0 - 3 bits) — sparse or padded data";
  }
  if (h < 6) {
    return "Text-like (3 - 6 bits) — plain text, source code, CSV";
  }
  if (h < 7.5) {
    return "Structured binary (6 - 7.5 bits) — media, databases, executables";
  }
  return "High entropy (7.5 - 8 bits) — compressed or encrypted";
}

/** ── SIMHASH (64-BIT STRUCTURAL FINGERPRINT) ────────────────────────────────
 * For each n-gram g: h = FNV-1a-64(g); every bit position i of h votes +1
 * where the bit is set and -1 where it is not. The final fingerprint sets
 * bit i iff the votes for i are positive:
 *   simhash(X) = Σ_i [ v_i(X) > 0 ] · 2^i,  v_i(X) = Σ_{g ∈ ngrams(X)} sign(bit_i(F(g)))
 * Two inputs sharing most n-grams share most vote signs, so their
 * fingerprints differ in few bits. The Hamming distance
 *   d(a, b) = popcount(a XOR b)
 * bounds the structural difference: |d| ≤ 5 (say) reads as "structurally
 * similar" — near-identical text with small edits, or two files of the same
 * binary format with similar byte patterns. */
export function SimHash64(bytes: Uint8Array, gramSize = 3): bigint {
  // The per-bit vote vector (64 lanes, signed).
  const votes = new Int32Array(64);
  // The n-gram walk over a sampled window (the caller samples; here every byte of the input votes).
  for (let i = 0; i + gramSize <= bytes.length; i += 1) {
    // The n-gram's 64-bit FNV-1a hash (the same prime constants the FNV spec defines).
    let hash = 0xcbf29ce484222325n;
    for (let j = 0; j < gramSize; j += 1) {
      hash ^= BigInt(bytes[i + j]);
      hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
    }
    // The vote: every set bit adds +1, every clear bit adds -1.
    for (let bit = 0; bit < 64; bit += 1) {
      votes[bit] += (hash >> BigInt(bit)) & 1n ? 1 : -1;
    }
  }
  // The fingerprint assembly.
  let fingerprint = 0n;
  for (let bit = 0; bit < 64; bit += 1) {
    if (votes[bit] > 0) {
      fingerprint |= 1n << BigInt(bit);
    }
  }
  return fingerprint;
}

/** The Hamming distance between two 64-bit fingerprints (popcount of the XOR). */
export function HammingDistance(a: bigint, b: bigint): number {
  // The XOR's popcount (the bitwise SWAR loop over the 64 bits).
  let diff = a ^ b;
  let count = 0;
  while (diff !== 0n) {
    count += Number(diff & 1n);
    diff >>= 1n;
  }
  return count;
}

/** ── TEXT TOKENS + JACCARD ──────────────────────────────────────────────────
 * The token set T(x): the lowercase word tokens of the sampled text. The
 * Jaccard similarity of two sets:
 *   J(A, B) = |A ∩ B| / |A ∪ B|
 * estimates the shared vocabulary fraction; J = 1 is identical word use,
 * J = 0 is disjoint. The pair clusters when J ≥ the threshold (0.6 default). */
export function WordTokens(text: string): Set<string> {
  // The lowercase word split — the Unicode LETTER/NUMBER property classes (\p{L}\p{N}), so every script tokenizes: the old rune list covered Latin, Arabic and CJK but treated Cyrillic, Greek, Hebrew and Hangul as SEPARATORS, and an entire Russian/Greek/Hebrew/Korean document collection returned an empty token set and silently dropped out of both text techniques.
  const splitter = typeof RegExp.prototype.unicode !== "undefined" ? /[^\p{L}\p{N}]+/u : /[^a-z0-9\u00c0-\u024f\u0370-\u04ff\u0590-\u05ff\u0600-\u06ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/i;
  const tokens = new Set<string>();
  for (const token of text.toLowerCase().split(splitter)) {
    if (token.length > 0) {
      tokens.add(token);
    }
  }
  return tokens;
}

/** The exact Jaccard similarity of two token sets (the cluster gate for Textual Fingerprinting). */
export function Jaccard(a: Set<string>, b: Set<string>): number {
  // The empty-pair convention: two empty sets are identical (J = 1); one empty set against a non-empty one is disjoint (J = 0).
  if (a.size === 0 && b.size === 0) {
    return 1;
  }
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  // The intersection walk over the smaller set.
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const token of small) {
    if (large.has(token)) {
      shared += 1;
    }
  }
  return shared / (a.size + b.size - shared);
}

/** ── MINHASH SIGNATURES + LSH BANDING (the first agent-invented technique) ──
 * MATHEMATICAL FOUNDATION. For a uniformly random permutation π over the
 * token universe:
 *   Pr[ min_π(A) = min_π(B) ] = J(A, B)
 * — the probability the two sets share the same minimum under π equals their
 * Jaccard similarity exactly. A k-permutation signature
 *   sig_k(X) = ( min_π1(X), min_π2(X), …, min_πk(X) )
 * therefore estimates J by the fraction of matching components:
 *   Ĵ(A, B) = (1/k) · |{ i : sig_i(A) = sig_i(B) }|
 * with standard error O(1/√k) — k = 64 gives σ ≈ 0.062, tight enough to gate
 * at 0.6 honestly.
 *
 * THE LSH BANDING TRICK. Splitting the k-row signature into b bands of r
 * consecutive rows (b·r = k), two files become a CANDIDATE pair when ANY band
 * matches exactly. The collision probability at true similarity s is
 *   P(candidate | s) = 1 - (1 - s^r)^b
 * an S-curve centered at s ≈ (1/b)^(1/r) — the threshold the organizer
 * thresholds against. With b = 16, r = 4: P(0.6) ≈ 0.78, P(0.3) ≈ 0.05 and
 * P(0.8) ≈ 0.999 — the curve separates similar from dissimilar sharply while
 * never comparing all pairs: candidate generation is O(n) bucket lookups, not
 * O(n²) Jaccard evaluations. The exact Ĵ still gates the final cluster, so a
 * band collision alone never joins two files.
 *
 * The "permutations" are seeded FNV-1a re-hashes (deterministic across
 * runs, machines and workers — a real Math.random permutation would make the
 * whole clustering irreproducible). */

/** The MinHash signature length (k = 64 rows; 16 bands × 4 rows). */
export const MINHASH_ROWS = 64;
/** The LSH band count. */
export const MINHASH_BANDS = 16;

/** The FNV-1a-32 hash of a token under a seed (the seeded "permutation"). */
function HashTokenSeed(token: string, seed: number): number {
  let hash = 0x811c9dc5 ^ (seed * 0x01000193);
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** The k-row MinHash signature of a token set (component i is the minimum seeded hash over the set). */
export function MinHashSignature(tokens: Set<string>, rows = MINHASH_ROWS): Uint32Array {
  // The signature (2^32-1 is the neutral minimum — an empty set signs all-max).
  const signature = new Uint32Array(rows).fill(0xffffffff);
  for (const token of tokens) {
    for (let row = 0; row < rows; row += 1) {
      const hashed = HashTokenSeed(token, row);
      if (hashed < signature[row]) {
        signature[row] = hashed;
      }
    }
  }
  return signature;
}

/** The estimated Jaccard similarity between two signatures (the matching-row fraction). */
export function EstimatedJaccard(a: Uint32Array, b: Uint32Array): number {
  // The row-agreement count over the shared length.
  const rows = Math.min(a.length, b.length);
  if (rows === 0) {
    return 0;
  }
  let agree = 0;
  for (let row = 0; row < rows; row += 1) {
    if (a[row] === b[row]) {
      agree += 1;
    }
  }
  return agree / rows;
}

/** The LSH band keys of a signature (one string key per band — files sharing ANY key are candidate pairs). */
export function LshBandKeys(signature: Uint32Array, bands = MINHASH_BANDS): string[] {
  // The band split (b bands of r = k/b consecutive rows; a remainder band absorbs the leftover rows).
  const rows = Math.floor(signature.length / bands);
  const keys: string[] = [];
  for (let band = 0; band < bands; band += 1) {
    const start = band * rows;
    const end = band === bands - 1 ? signature.length : start + rows;
    keys.push(signature.slice(start, end).join(","));
  }
  return keys;
}

/** ── THE MARKOV SPECTRAL PROFILE (the second agent-invented technique) ──────
 * MATHEMATICAL FOUNDATION. Model the sampled byte stream as a first-order
 * Markov chain over the state space {0..255}: from the transition counts
 *   C[i][j] = #{ positions t : x_t = i, x_{t+1} = j }
 * estimate the row-stochastic transition matrix P with P[i][j] = C[i][j] / Σ_j C[i][j].
 * The chain's stationary distribution π — the dominant left eigenvector,
 * P^T π = π, normalized Σ π_i = 1 — is a canonical, deterministic summary of
 * "which byte values the file's structure keeps returning to": two files with
 * the same encoding/packing style (two SQL dumps, two PNGs, two MPEG frames
 * of the same encoder) share π even when their exact bytes differ completely.
 *
 * π is computed by POWER ITERATION: π_{t+1} = P^T π_t starting from the
 * uniform vector — the Perron-Frobenius theorem guarantees convergence for
 * the (pruned) stochastic matrix, and a fixed 512-iteration cap plus the
 * L1 residual ||π_{t+1} - π_t||_1 < 1e-12 stop makes the result identical
 * on every machine (floating-point determinism holds because the iteration
 * order is fixed).
 *
 * THE DISTANCE. Two profiles cluster by the Hellinger distance:
 *   H(p, q) = (1/√2) · || √p - √q ||_2 = (1/√2) · sqrt( Σ_i (√p_i - √q_i)² )
 * H ∈ [0, 1]: 0 for identical profiles, 1 for disjoint supports. The
 * Bhattacharyya coefficient BC(p, q) = Σ √(p_i q_i) gives the closed form
 * H = sqrt(1 - BC). H ≤ 0.3 (the default threshold) reads as "same
 * structural family" — the organizer gates clusters on it. */
export const MARKOV_ITERATIONS = 512;

/** The Markov stationary profile of a byte sample: the power-iterated dominant left eigenvector of the first-order transition matrix (a 256-vector, L1-normalized). */
export function MarkovProfile(bytes: Uint8Array): Float64Array {
  // The transition count matrix (row-major; 256 × 256 = 64 Ki entries — the flat array keeps it allocation-cheap).
  const counts = new Float64Array(256 * 256);
  for (let i = 0; i + 1 < bytes.length; i += 1) {
    counts[bytes[i] * 256 + bytes[i + 1]] += 1;
  }
  // The row sums (the row-stochastic normalization denominators).
  const rowSums = new Float64Array(256);
  for (let state = 0; state < 256; state += 1) {
    let sum = 0;
    for (let next = 0; next < 256; next += 1) {
      sum += counts[state * 256 + next];
    }
    rowSums[state] = sum;
  }
  // The power iteration: π starts uniform, then π ← P^T π until the L1 residual drops under 1e-12 (or the 512-iteration cap — a fully-deterministic stop either way).
  const pi = new Float64Array(256).fill(1 / 256);
  const next = new Float64Array(256);
  for (let step = 0; step < MARKOV_ITERATIONS; step += 1) {
    // next_j = Σ_i π_i · P[i][j] (the transpose multiply).
    next.fill(0);
    let residual = 0;
    for (let i = 0; i < 256; i += 1) {
      const weight = pi[i];
      if (weight === 0 || rowSums[i] === 0) {
        continue;
      }
      for (let j = 0; j < 256; j += 1) {
        const transition = counts[i * 256 + j];
        if (transition > 0) {
          next[j] += weight * (transition / rowSums[i]);
        }
      }
    }
    // The renormalization (the numerical-drift guard — the iterates are probabilities).
    let total = 0;
    for (let j = 0; j < 256; j += 1) {
      total += next[j];
    }
    if (total > 0) {
      for (let j = 0; j < 256; j += 1) {
        next[j] /= total;
      }
    }
    // The residual probe.
    for (let j = 0; j < 256; j += 1) {
      residual += Math.abs(next[j] - pi[j]);
    }
    pi.set(next);
    if (residual < 1e-12) {
      break;
    }
  }
  return pi;
}

/** The Hellinger distance between two L1-normalized profiles (0 identical, 1 disjoint). */
export function Hellinger(p: Float64Array, q: Float64Array): number {
  // The Bhattacharyya coefficient over the shared support.
  let bc = 0;
  const n = Math.min(p.length, q.length);
  for (let i = 0; i < n; i += 1) {
    bc += Math.sqrt(p[i] * q[i]);
  }
  // The floating-point clamp (a BC of 1.0000000000000002 under a sqrt is a NaN risk).
  const clamped = Math.min(1, Math.max(0, bc));
  return Math.sqrt(1 - clamped);
}

/** ── THE 4×4×4 RGB COLOR HISTOGRAM ─────────────────────────────────────────
 * Each channel quantizes to 4 uniform bins (64 R·G·B cells); every sampled
 * pixel votes for its cell, the vector is L1-normalized, and two images
 * cluster by the Bhattacharyya distance
 *   BC(h, g) = Σ_i √(h_i · g_i),  D(h, g) = sqrt(1 - BC) ∈ [0, 1]
 * — the same measure the Markov technique uses, over the color-composition
 * distribution. Two photos of the same scene/lighting land close; a night
 * shot against a daylight shot lands far. */
export const HISTOGRAM_BINS = 64;

/** The 4×4×4 histogram of an RGBA buffer (the alpha channel is ignored — transparent PNGs would otherwise all cluster by their emptiness). Returns the L1-normalized 64-bin vector. */
export function ColorHistogram(rgba: Uint8ClampedArray, pixelCount: number): Float64Array {
  // The 64-cell accumulator.
  const histogram = new Float64Array(HISTOGRAM_BINS);
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const offset = pixel * 4;
    // The per-channel 2-bit quantization (values 0-63 / 64-127 / 128-191 / 192-255 → bins 0-3).
    const r = rgba[offset] >> 6;
    const g = rgba[offset + 1] >> 6;
    const b = rgba[offset + 2] >> 6;
    histogram[r * 16 + g * 4 + b] += 1;
  }
  // The L1 normalization (the distance is distributional — the image's size must not matter).
  const total = pixelCount > 0 ? pixelCount : 1;
  for (let i = 0; i < HISTOGRAM_BINS; i += 1) {
    histogram[i] /= total;
  }
  return histogram;
}

/** The Bhattacharyya distance between two normalized histograms (0 identical, 1 disjoint). */
export function HistogramDistance(h: Float64Array, g: Float64Array): number {
  // The same closed form as Hellinger (both are distributions on a finite support).
  return Hellinger(h, g);
}

/** ── THE METADATA PARSERS (EXIF / ID3 / PDF) ────────────────────────────────
 * Header-only parsers, no libraries: they read the SAMPLE the worker already
 * fetched, extract the identity fields (author, camera, album, the capture
 * date) and feed both the Metadata-Extraction clustering (group by value) and
 * the EXIF/Media-Date hierarchy (group by the date itself). */

/** The fields one parsed metadata header yields (empty strings when absent). */
export interface ParsedMetadata {
  /** The author/artist/creator (PDF Author, ID3 TPE1, EXIF Artist). */
  Author: string;
  /** The device/camera model (EXIF Model; ID3 TENC encoder as the fallback identity). */
  Device: string;
  /** The album/collection (ID3 TALB; PDF Title as the document's collection). */
  Album: string;
  /** The capture/creation date as "YYYY:MM:DD HH:MM:SS" (EXIF DateTimeOriginal / CreateDate, ID3 TDRC/TDTG, PDF CreationDate) — "" when none parsed. */
  Date: string;
}

/** The empty metadata record. */
export function EmptyMetadata(): ParsedMetadata {
  return { Author: "", Device: "", Album: "", Date: "" };
}

/** True when a date string parses as the EXIF-style "YYYY:MM:DD HH:MM:SS" (the parsers emit only this shape). */
function IsExifStyleDate(value: string): boolean {
  return /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(value);
}

/** Parse the EXIF header (the JPEG APP1/TIFF block and the TIFF carriers): the 0th IFD tags 0x0132 (ModifyDate), 0x0110 (Model), 0x013b (Artist) and the Exif IFD tags 0x9003 (DateTimeOriginal), 0x9004 (CreateDate), 0x8298 (Copyright→Author when no Artist). */
export function ParseExif(bytes: Uint8Array): ParsedMetadata {
  const meta = EmptyMetadata();
  // The JPEG APP1 walk — the marker SEGMENTS are walked from SOI, because the EXIF APP1 is not always the FIRST segment (a JFIF APP0 leads in files many editors re-export, and the old offset-4 gate made their EXIF — the date, the device — silently vanish). Each segment's 16-bit length skips to the next marker; the walk stops at SOS (the image data starts) or a malformed length.
  if (bytes.length > 12 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let position = 2;
    while (position + 4 <= bytes.length) {
      // The marker fill + id.
      if (bytes[position] !== 0xff) {
        break;
      }
      const marker = bytes[position + 1];
      // The standalone markers carry no length (SOS 0xDA ends the header walk; the APP/COM segments below carry one).
      if (marker === 0xda) {
        break;
      }
      const length = (bytes[position + 2] << 8) | bytes[position + 3];
      if (length < 2 || position + 2 + length > bytes.length) {
        break;
      }
      // The EXIF APP1 (the "Exif\0\0" TIFF header follows the 2-byte length).
      if (marker === 0xe1 && length > 8) {
        const exifAt = position + 4;
        if (exifAt + 5 < position + 2 + length && bytes[exifAt] === 0x45 && bytes[exifAt + 1] === 0x78 && bytes[exifAt + 2] === 0x69 && bytes[exifAt + 3] === 0x66 && bytes[exifAt + 4] === 0x00 && bytes[exifAt + 5] === 0x00) {
          ParseTiffInto(bytes.subarray(exifAt + 6), meta);
          return meta;
        }
      }
      position += 2 + length;
    }
    return meta;
  }
  // The bare TIFF carrier (the little- and big-endian twins).
  if (bytes.length > 8 && ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))) {
    ParseTiffInto(bytes, meta);
  }
  return meta;
}

/** The TIFF IFD walker (the byte-order-aware entry read; ASCII values only — the four fields the organizer clusters on are all ASCII). */
function ParseTiffInto(tiff: Uint8Array, meta: ParsedMetadata): void {
  // The byte order.
  const little = tiff[0] === 0x49;
  // The 16/32-bit readers.
  const u16 = (offset: number) => (little ? tiff[offset] | (tiff[offset + 1] << 8) : (tiff[offset] << 8) | tiff[offset + 1]);
  const u32 = (offset: number) => (little ? (tiff[offset] | (tiff[offset + 1] << 8) | (tiff[offset + 2] << 16) | (tiff[offset + 3] << 24)) >>> 0 : ((tiff[offset] << 24) | (tiff[offset + 1] << 16) | (tiff[offset + 2] << 8) | tiff[offset + 3]) >>> 0);
  // The 0th IFD offset + entry count.
  let ifdOffset = u32(4);
  let visited = 0;
  const seenIfds = new Set<number>();
  let exifIfdOffset = 0;
  while (ifdOffset > 0 && ifdOffset + 2 <= tiff.length && visited < 8 && !seenIfds.has(ifdOffset)) {
    seenIfds.add(ifdOffset);
    const entries = u16(ifdOffset);
    for (let entry = 0; entry < entries && ifdOffset + 2 + entry * 12 + 12 <= tiff.length; entry += 1) {
      // The entry fields (tag, type, count, value/offset).
      const base = ifdOffset + 2 + entry * 12;
      const tag = u16(base);
      const count = u32(base + 4);
      // The ASCII read (type 2): the value rides inline when ≤ 4 bytes, else at the u32 offset.
      const readAscii = (): string => {
        if (count === 0 || count > 128) {
          return "";
        }
        const inline = count <= 4;
        const start = inline ? base + 8 : u32(base + 8);
        let text = "";
        for (let i = 0; i < count && start + i < tiff.length; i += 1) {
          const code = tiff[start + i];
          if (code === 0) {
            break;
          }
          text += String.fromCharCode(code);
        }
        return text.trim();
      };
      if (tag === 0x9003 || tag === 0x9004 || tag === 0x0132) {
        // The date tags (DateTimeOriginal wins, then CreateDate, then ModifyDate).
        const value = readAscii();
        if (IsExifStyleDate(value) && !meta.Date) {
          meta.Date = value;
        }
      } else if (tag === 0x8769) {
        // The Exif sub-IFD pointer.
        exifIfdOffset = u32(base + 8);
      } else if (tag === 0x0110 && !meta.Device) {
        meta.Device = readAscii();
      } else if (tag === 0x013b && !meta.Author) {
        meta.Author = readAscii();
      }
    }
    // The next-IFD chain (the thumbnail IFD follows; the walk continues).
    ifdOffset = u32(ifdOffset + 2 + entries * 12);
    visited += 1;
  }
  // The Exif sub-IFD (the DateTimeOriginal tag lives here — the 0th IFD names only the pointer).
  if (exifIfdOffset > 0 && exifIfdOffset + 2 <= tiff.length) {
    const entries = u16(exifIfdOffset);
    for (let entry = 0; entry < entries && exifIfdOffset + 2 + entry * 12 + 12 <= tiff.length; entry += 1) {
      const base = exifIfdOffset + 2 + entry * 12;
      const tag = u16(base);
      const count = u32(base + 4);
      if ((tag === 0x9003 || tag === 0x9004) && count > 0 && count <= 32 && !meta.Date) {
        const inline = count <= 4;
        const start = inline ? base + 8 : u32(base + 8);
        let text = "";
        for (let i = 0; i < count && start + i < tiff.length; i += 1) {
          const code = tiff[start + i];
          if (code === 0) {
            break;
          }
          text += String.fromCharCode(code);
        }
        const trimmed = text.trim();
        if (IsExifStyleDate(trimmed)) {
          meta.Date = trimmed;
        }
      }
    }
  }
}

/** Parse the ID3v2 header (the audio identity: TDRC/TDTG recording dates, TPE1 artist, TALB album, TENC encoder). */
export function ParseId3(bytes: Uint8Array): ParsedMetadata {
  const meta = EmptyMetadata();
  // The ID3v2 gate ("ID3", version, flags, the syncsafe size).
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
    return meta;
  }
  const version = bytes[3];
  if (version > 4) {
    return meta;
  }
  // The syncsafe 28-bit size (v4) or the plain 28-bit read (v2/v3 — the parsers tolerate both by masking to 28 bits).
  const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
  const end = Math.min(bytes.length, 10 + size);
  // The frame walk (v2.2: 3-byte ids + 3-byte sizes; v2.3+: 4-byte ids + 4-byte sizes).
  const idLength = version === 2 ? 3 : 4;
  const frameHeader = version === 2 ? 6 : 10;
  let offset = 10;
  while (offset + frameHeader <= end) {
    const id = Array.from(bytes.subarray(offset, offset + idLength)).map((code) => String.fromCharCode(code)).join("");
    if (!/^[A-Z0-9]+$/.test(id)) {
      break; // The padding region — the walk stops.
    }
    let frameSize: number;
    if (version === 2) {
      frameSize = (bytes[offset + 3] << 16) | (bytes[offset + 4] << 8) | bytes[offset + 5];
    } else if (version === 4) {
      frameSize = ((bytes[offset + 4] & 0x7f) << 21) | ((bytes[offset + 5] & 0x7f) << 14) | ((bytes[offset + 6] & 0x7f) << 7) | (bytes[offset + 7] & 0x7f);
    } else {
      frameSize = ((bytes[offset + 4] << 24) | (bytes[offset + 5] << 16) | (bytes[offset + 6] << 8) | bytes[offset + 7]) >>> 0;
    }
    if (frameSize <= 0 || offset + frameHeader + frameSize > end) {
      break;
    }
    // The text payload (the first byte is the encoding; Latin-1 (0) and UTF-16 (1) are the common ones).
    const payload = bytes.subarray(offset + frameHeader, offset + frameHeader + frameSize);
    let text = "";
    if (payload.length > 1) {
      const encoding = payload[0];
      if (encoding === 0 || encoding === 3) {
        for (let i = 1; i < payload.length; i += 1) {
          if (payload[i] === 0) {
            break;
          }
          text += String.fromCharCode(payload[i]);
        }
      } else {
        // The UTF-16 strip (the BOM decides the endianness; the null terminator ends the field). A BOM-ABSENT frame (encoding 2 forbids the BOM by spec; many v2.3 writers omit it too) starts at the FIRST code unit — the old unconditional i = 3 ate the first character ("ABBA" read as "BBA").
        const hasBom = payload.length > 3 && ((payload[1] === 0xfe && payload[2] === 0xff) || (payload[1] === 0xff && payload[2] === 0xfe));
        const bigEndian = payload.length > 3 && payload[1] === 0xfe && payload[2] === 0xff;
        for (let i = hasBom ? 3 : 1; i + 1 < payload.length; i += 2) {
          const code = bigEndian ? (payload[i] << 8) | payload[i + 1] : payload[i] | (payload[i + 1] << 8);
          if (code === 0) {
            break;
          }
          text += String.fromCharCode(code);
        }
      }
    }
    text = text.trim();
    // The field mapping (TDRC/TYER the date, TPE1 the artist, TALB the album, TENC the encoder-as-device). The v2.2 3-char ids grow to 4 through the T-prefix rule — TYE becomes TDRC-shaped "TYE"→"TYE"? No: the v2.2 date frame is TYE, its 4-char sibling is TYER for v2.3 and TDRC for v2.4; the v2.2 TDA maps to TDAT. BOTH spellings match now (a v2.3-tagged MP3 — the dominant tagging version — carried TYER, which matched nothing and lost its date; a v2.2 TDA likewise).
    const id4 = id.length === 3 ? `T${id.slice(1)}` : id;
    if ((id4 === "TDRC" || id4 === "TYER" || id === "TYE" || id === "TDA" || id4 === "TDAT" || id4 === "TDTG") && !meta.Date && /\d{4}/.test(text)) {
      // The date normalization toward the EXIF shape ("YYYY:MM:DD HH:MM:SS") — TDRC already carries it; a bare year pads honestly. The YEAR is the first 4-digit RUN, never a blind head slice (a TDRC like "Recorded 2026" used to become "Reco:01:01").
      const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        meta.Date = `${match[1]}:${match[2]}:${match[3]} 00:00:00`;
      } else {
        const year = text.match(/\d{4}/);
        meta.Date = year ? `${year[0]}:01:01 00:00:00` : "";
      }
    } else if ((id4 === "TPE1" || id === "TP1") && !meta.Author) {
      meta.Author = text;
    } else if ((id4 === "TALB" || id === "TAL") && !meta.Album) {
      meta.Album = text;
    } else if ((id4 === "TENC" || id === "TEN") && !meta.Device) {
      meta.Device = text;
    }
    offset += frameHeader + frameSize;
  }
  return meta;
}

/** Parse the PDF header (the first 2 KB carry the /Info dictionary in the common linearized layout: /Author, /CreationDate, /Producer as the device, /Title as the album). */
export function ParsePdfMeta(bytes: Uint8Array): ParsedMetadata {
  const meta = EmptyMetadata();
  // The PDF gate.
  if (bytes.length < 8 || bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46) {
    return meta;
  }
  // The ASCII projection of the sample (the dictionary is text).
  let text = "";
  const limit = Math.min(bytes.length, 4096);
  for (let i = 0; i < limit; i += 1) {
    const code = bytes[i];
    text += code >= 32 && code < 127 ? String.fromCharCode(code) : " ";
  }
  // The /Key (value) extractor (the escaped PDF strings are unwrapped; the trailing operand tail is trimmed).
  const readKey = (key: string): string => {
    // The key probe WITHOUT the forced trailing space (a PDF name token may sit directly against the "(" delimiter — "/Author(Jane)" is legal and common; the old "/key " probe missed every such file).
    const at = text.indexOf(`/${key}`);
    if (at < 0) {
      return "";
    }
    // Skip the key's own runes, then any whitespace, then demand the string's opening delimiter.
    let cursor = at + 1 + key.length;
    while (cursor < text.length && (text[cursor] === " " || text[cursor] === "\n" || text[cursor] === "\r" || text[cursor] === "\t")) {
      cursor += 1;
    }
    const rest = text.slice(cursor);
    if (!rest.startsWith("(")) {
      return "";
    }
    let value = "";
    let depth = 0;
    for (let i = 0; i < rest.length && i < 200; i += 1) {
      const ch = rest[i];
      if (ch === "(") {
        depth += 1;
        if (depth === 1) {
          continue;
        }
      }
      if (ch === ")") {
        depth -= 1;
        if (depth === 0) {
          break;
        }
      }
      value += ch;
    }
    return value.trim();
  };
  meta.Author = readKey("Author");
  meta.Album = readKey("Title");
  meta.Device = readKey("Producer");
  // The creation date (D:YYYYMMDDHHmmSS… → the EXIF shape).
  const raw = readKey("CreationDate");
  const match = raw.match(/D:(\d{4})(\d{2})?(\d{2})?/);
  if (match) {
    meta.Date = `${match[1]}:${match[2] ?? "01"}:${match[3] ?? "01"} 00:00:00`;
  }
  return meta;
}

/** Parse the MP4 mvhd creation time (the 1904-01-01 Apple epoch: seconds since 1904-01-01 UTC). */
export function ParseMp4Date(bytes: Uint8Array): number | null {
  // The mvhd box walk (a minimal box parser: size + type, recurse into "moov", read "mvhd").
  const walk = (offset: number, end: number, depth: number): number | null => {
    let cursor = offset;
    while (cursor + 8 <= end && depth < 6) {
      // The 32-bit size (1 signals the 64-bit extended size).
      const size = ((bytes[cursor] << 24) | (bytes[cursor + 1] << 16) | (bytes[cursor + 2] << 8) | bytes[cursor + 3]) >>> 0;
      const type = String.fromCharCode(bytes[cursor + 4], bytes[cursor + 5], bytes[cursor + 6], bytes[cursor + 7]);
      if (size < 8) {
        return null;
      }
      if (type === "moov") {
        const found = walk(cursor + 8, Math.min(cursor + size, end), depth + 1);
        if (found !== null) {
          return found;
        }
      } else if (type === "mvhd" && cursor + 8 + 20 <= end) {
        // The version byte decides the timestamp width (0: 32-bit creation at +4; 1: 64-bit at +8).
        const version = bytes[cursor + 8];
        let seconds = 0;
        if (version === 1 && cursor + 8 + 16 <= end) {
          for (let i = 0; i < 8; i += 1) {
            seconds = seconds * 256 + bytes[cursor + 12 + i];
          }
        } else if (version === 0) {
          for (let i = 0; i < 4; i += 1) {
            seconds = seconds * 256 + bytes[cursor + 12 + i];
          }
        } else {
          return null;
        }
        // The Apple-epoch conversion (seconds since 1904-01-01 → ms since 1970-01-01).
        return seconds > 0 ? (seconds - 2082844800) * 1000 : null;
      }
      cursor += size;
    }
    return null;
  };
  return walk(0, bytes.length, 0);
}

/** ── THE SAMPLED READERS ──────────────────────────────────────────────────── */

/** True when the extension marks a text-decodable file (the textual techniques skip binaries honestly instead of hashing mojibake). */
export function IsTextLike(ext: string): boolean {
  return /\.(txt|md|markdown|json|jsonl|csv|tsv|xml|yaml|yml|toml|ini|cfg|conf|log|sql|html?|css|scss|less|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|java|kt|swift|c|h|cpp|hpp|cs|php|sh|bash|zsh|ps1|bat|cmd|r|m|lua|pl|pm|scala|clj|ex|exs|erl|hs|ml|fs|fsx|dart|groovy|vb|asm|s|v|sv|vhdl|tex|bib|srt|vtt|sub|lrc|env|gitignore|editorconfig|properties|gradle|lock)$/i.test(ext);
}

/** Decode a byte sample as text (the BOM-sniffed UTF-16 twins first — a Windows "Unicode text" file (UTF-16LE, Notepad's historical default) decoded as UTF-8 turned into NUL-separated letter soup whose token set degenerated to single letters and false-clustered every UTF-16 file together — then UTF-8 with the Latin-1 fallback; a mojibake decode still tokenizes consistently, and both files of a pair decode the same way). */
export function DecodeTextSample(bytes: Uint8Array): string {
  // The UTF-16 BOM sniff (the two-byte BOM is the only reliable signal at the head-sample budget).
  if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
    try {
      return new TextDecoder(bytes[0] === 0xff ? "utf-16le" : "utf-16be", { fatal: false }).decode(bytes);
    } catch {
      // The decoder refusal falls through to the UTF-8 path (a BOM-looking byte pair over arbitrary binary stays honest).
    }
  }
  // The TextDecoder with the non-fatal flag (invalid sequences become U+FFFD, never a throw).
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    // The Latin-1 fallback (every byte maps to a code point — deterministic).
    let text = "";
    for (let i = 0; i < bytes.length; i += 1) {
      text += String.fromCharCode(bytes[i]);
    }
    return text;
  }
}

/** ── THE CLUSTERING HELPERS ───────────────────────────────────────────────── */

/** Cluster items by a representative-distance gate (the deterministic single-pass greedy: the FIRST item of a cluster in the stable input order is its representative; every later item joins the FIRST cluster whose representative is within the threshold, else founds a new one). Returns the cluster index per item. */
export function ClusterByRepresentative<T>(items: T[], threshold: number, distance: (a: T, b: T) => number): number[] {
  // The representatives (the first member of each cluster, in founding order).
  const representatives: T[] = [];
  // The assignment per item.
  const assignment: number[] = [];
  for (const item of items) {
    let assigned = -1;
    for (let cluster = 0; cluster < representatives.length; cluster += 1) {
      if (distance(representatives[cluster], item) <= threshold) {
        assigned = cluster;
        break;
      }
    }
    if (assigned === -1) {
      representatives.push(item);
      assigned = representatives.length - 1;
    }
    assignment.push(assigned);
  }
  return assignment;
}

/** Bucket items by an exact key (the hash-map cluster: every distinct key is one cluster; the returned map preserves the first-seen key order — deterministic). */
export function BucketByKey<K, V>(items: V[], keyOf: (item: V) => K): Map<K, V[]> {
  // The ordered bucket map.
  const buckets = new Map<K, V[]>();
  for (const item of items) {
    const key = keyOf(item);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(item);
    } else {
      buckets.set(key, [item]);
    }
  }
  return buckets;
}

/** The LSH banding index: band-key → the item indices sharing it (the O(n) candidate generation the MinHash technique clusters through — the exact EstimatedJaccard gate still runs inside the organizer before any join). */
export function BuildLshIndex(signatures: Uint32Array[], bands = MINHASH_BANDS): Map<string, number[]> {
  // The band-key map.
  const index = new Map<string, number[]>();
  signatures.forEach((signature, item) => {
    for (const key of LshBandKeys(signature, bands)) {
      const bucket = index.get(key);
      if (bucket) {
        bucket.push(item);
      } else {
        index.set(key, [item]);
      }
    }
  });
  return index;
}

/** Union-find over n items (the transitive closure the LSH candidate pairs merge through — a flat array with path compression, deterministic for a fixed input order). */
export class UnionFind {
  /** The parent slot per item. */
  private parent: number[];

  /** Construct over n singleton sets. */
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
  }

  /** The root of an item (path-compressed). */
  Find(item: number): number {
    let root = item;
    while (this.parent[root] !== root) {
      root = this.parent[root];
    }
    // The path compression (every walked slot points at the root).
    let cursor = item;
    while (this.parent[cursor] !== root) {
      const next = this.parent[cursor];
      this.parent[cursor] = root;
      cursor = next;
    }
    return root;
  }

  /** Merge two items' sets. */
  Union(a: number, b: number): void {
    const rootA = this.Find(a);
    const rootB = this.Find(b);
    // The smaller root wins (a fixed tiebreak — the forest shape stays deterministic).
    if (rootA !== rootB) {
      this.parent[Math.max(rootA, rootB)] = Math.min(rootA, rootB);
    }
  }
}
