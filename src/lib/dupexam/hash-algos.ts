/** The quick-hash algorithm registry — ONE source for the setting's list, the in-app pros/cons subheader, the Byte-verification help card and the performance guide's comparison table. Seven algorithms run through the hash-wasm WASM path in the worker; SHA-256 deliberately uses the plain in-worker implementation so the no-WASM fallback records identical digests; the confirming full digest stays SHA-256 regardless of the quick choice (the recovery-manifest integrity contract never changes). */

/** The quick-hash algorithm ids (the worker's QuickAlgo — one definition, re-exported by worker-core so the worker imports only its own module). */
export type QuickHashAlgoId = "xxhash64" | "xxhash32" | "xxhash3" | "crc32" | "md5" | "sha1" | "sha256" | "blake3";

/** One algorithm's card: the facts the subheader, the help card and the docs table all render. */
export interface HashAlgorithmInfo {
  /** The setting's id. */
  Id: QuickHashAlgoId;
  /** The human label (the picker's option text). */
  Label: string;
  /** The digest width in bits. */
  Bits: number;
  /** The speed class (one short phrase). */
  SpeedClass: string;
  /** The runtime class — what it costs per byte on a typical machine. */
  TimeClass: string;
  /** How common the algorithm is in the wild. */
  Commonality: string;
  /** The recommendation line (who should pick it). */
  Recommendation: string;
  /** The honest pros (each one rendered as a subheader chip). */
  Pros: string[];
  /** The honest cons. */
  Cons: string[];
}

/** The registry (the display order: the non-cryptographic family first, then the legacy cryptographic pair, then the two modern cryptographic ends). */
export const HASH_ALGORITHMS: HashAlgorithmInfo[] = [
  {
    Id: "xxhash64",
    Label: "xxHash64",
    Bits: 64,
    SpeedClass: "Fastest common",
    TimeClass: "Sub-microsecond per block — several GB/s in the WASM build",
    Commonality: "Very common (LZ4, zstd, databases) — a de-facto standard for non-cryptographic hashing",
    Recommendation: "Recommended for huge trees (100k+ files) where the conservative pass is too slow",
    Pros: ["The fastest widely-deployed option", "64-bit digests keep quick-stage collisions rare", "The fast intermediate tier uses it too (one algorithm to reason about)"],
    Cons: ["Non-cryptographic — a crafted file could collide (irrelevant for personal dedup)", "Not the confirming digest — every candidate still reaches SHA-256"],
  },
  {
    Id: "xxhash32",
    Label: "xxHash32",
    Bits: 32,
    SpeedClass: "Fastest small digest",
    TimeClass: "The cheapest per-block cost of the family — a hair under xxHash64",
    Commonality: "Common (older LZ4-era checksums)",
    Recommendation: "For maximum throughput on enormous trees of small files",
    Pros: ["The lowest CPU cost per file", "Still several GB/s in the WASM build"],
    Cons: ["32-bit digests collide noticeably more on very large sets", "Non-cryptographic"],
  },
  {
    Id: "xxhash3",
    Label: "xxHash3 (XXH3-64)",
    Bits: 64,
    SpeedClass: "Fastest modern",
    TimeClass: "Beats xxHash64 on most inputs in the WASM build",
    Commonality: "Growing (xxHash's successor) — newer than the 64-bit classic",
    Recommendation: "For huge trees that want the newest non-cryptographic engine",
    Pros: ["The xxHash successor — faster on most inputs", "64-bit digests", "Vectorized in the WASM build"],
    Cons: ["Newer — less universally deployed than xxHash64", "Non-cryptographic"],
  },
  {
    Id: "crc32",
    Label: "CRC-32",
    Bits: 32,
    SpeedClass: "Fastest checksum",
    TimeClass: "The cheapest of all — a table-driven pass",
    Commonality: "Ubiquitous (ZIP, Ethernet, PNG)",
    Recommendation: "Only as a coarse prefilter over enormous trees — every candidate still confirms under SHA-256",
    Pros: ["The lowest cost of the whole list", "The most recognized checksum in computing"],
    Cons: ["32-bit digests collide often on large sets", "Not a hash function — a transmission checksum"],
  },
  {
    Id: "md5",
    Label: "MD5",
    Bits: 128,
    SpeedClass: "Fast legacy crypto",
    TimeClass: "Fast — but every modern CPU does SHA-256 natively, which usually wins",
    Commonality: "Extremely common (file checksums, artifact mirrors)",
    Recommendation: "For compatibility with existing MD5 checksum lists",
    Pros: ["128-bit digests — collisions are rare in personal dedup", "The most familiar checksum name"],
    Cons: ["Cryptographically broken (chosen collisions exist)", "Often SLOWER than native SHA-256 on modern CPUs"],
  },
  {
    Id: "sha1",
    Label: "SHA-1",
    Bits: 160,
    SpeedClass: "Legacy crypto",
    TimeClass: "Slower than MD5; slower than native SHA-256",
    Commonality: "Very common (Git, older certificates — both migrating away)",
    Recommendation: "For compatibility with existing SHA-1 checksum lists",
    Pros: ["160-bit digests", "Recognized everywhere"],
    Cons: ["Cryptographically broken (the SHAttered collision)", "No native browser acceleration"],
  },
  {
    Id: "sha256",
    Label: "SHA-256",
    Bits: 256,
    SpeedClass: "Conservative",
    TimeClass: "Native crypto.subtle under the limit, WASM-streamed beyond — GB/s on modern CPUs",
    Commonality: "The most common cryptographic hash today",
    Recommendation: "Recommended (the default) — and the confirming full digest NEVER changes with this setting",
    Pros: ["Cryptographically sound", "Native hardware acceleration under the native limit", "The recovery-manifest integrity contract uses it regardless"],
    Cons: ["Slower than the xxHash family on huge trees", "More than a prefilter needs (the verdict stage carries the security)"],
  },
  {
    Id: "blake3",
    Label: "BLAKE3",
    Bits: 256,
    SpeedClass: "Fastest modern crypto",
    TimeClass: "The fastest cryptographic option — parallelizable tree hashing",
    Commonality: "Newer (the 2020 generation) — growing fast in modern toolchains",
    Recommendation: "For cryptographic confidence at non-cryptographic speed",
    Pros: ["Cryptographically sound", "Fastest of the cryptographic list", "Tree-parallelizable"],
    Cons: ["Newer — less universal than SHA-256", "The WASM build carries its own runtime (a heavier first-hash spin-up)"],
  },
];

/** The algorithm lookup (the picker's label reader). */
export function FindHashAlgo(id: string): HashAlgorithmInfo | null {
  return HASH_ALGORITHMS.find((algo) => algo.Id === id) ?? null;
}

/** The pros/cons subheader for one algorithm — the line the Settings ▸ Performance row renders under the picker (speed · time · commonality · recommendation, then the pros and cons in one honest sentence each). */
export function HashAlgoHint(id: string): string {
  const algo = FindHashAlgo(id);
  if (!algo) {
    return "";
  }
  return `${algo.Label} — ${algo.Bits}-bit · ${algo.SpeedClass} · ${algo.TimeClass} · ${algo.Commonality}. ${algo.Recommendation}. Pros: ${algo.Pros.join("; ")}. Cons: ${algo.Cons.join("; ")}.`;
}

/** The subheader chip line (the compact strip the row shows above the full hint). */
export function HashAlgoChips(id: string): { Bits: string; Speed: string; Common: string; Recommended: string } {
  const algo = FindHashAlgo(id);
  if (!algo) {
    return { Bits: "—", Speed: "—", Common: "—", Recommended: "—" };
  }
  return { Bits: `${algo.Bits}-bit`, Speed: algo.SpeedClass, Common: algo.Commonality.split(" (")[0], Recommended: algo.Recommendation.startsWith("Recommended") ? "Yes (the default)" : algo.Recommendation.split(" — ")[0] };
}
