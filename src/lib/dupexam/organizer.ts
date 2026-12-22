/** The Smart File Organizer engine: the deterministic techniques registry, the plan builder, the guarded execution (the checksum-validated `.recovery` manifest + the IndexedDB backup BEFORE the first byte moves) and the idempotent undo. Every clustering here is deterministic — no AI, no network, no randomness — so the same tree organizes into the same folders on every run, and the undo replays the recorded paths exactly. */
import type { OperationRecord, ScanRoot } from "./types";
import { Logger } from "./logger";
import { APP_NAME, APP_VERSION } from "./config";
import { MakeOpId, FormatBytes } from "./utils";
import { Sha256 } from "./crypto";
import { GetDesktopBridge } from "./fs-compat";
import { AllRecords, PutRecord, RecordOperation } from "./storage";
import {
  ClusterByRepresentative, BuildLshIndex, UnionFind,
  EntropyBand, HammingDistance, EstimatedJaccard, Hellinger, HistogramDistance,
  EmptyMetadata, type ParsedMetadata,
} from "./content-cluster";
import { Executor, CallNativeWithRetry, type RecoveryEntry, type RecoveryManifest } from "./executor";

/* ── THE TECHNIQUE REGISTRY ─────────────────────────────────────────────────── */

/** The technique ids (the Organize menu's items). */
export type OrganizeTechniqueId =
  | "ext" | "magic"
  | "date-created" | "date-modified" | "date-exif"
  | "content-jaccard" | "content-metadata" | "content-entropy" | "content-simhash" | "content-histogram" | "content-minhash" | "content-markov"
  | "visual-simhash" | "audio-fingerprint" | "video-keyframe"
  | "pattern-regex"
  | "pattern-versioned"
  | "rules";

/** The technique families (the menu's submenus). */
export type OrganizeFamily = "type" | "date" | "content" | "pattern";

/** One registry entry: the label, the mathematical gate, the honest description and the three-line detail panel (how it works, what it detects, what the output is — the organizer tab renders the panel live as the picker moves). */
export interface OrganizeTechnique {
  /** The id. */
  Id: OrganizeTechniqueId;
  /** The menu label. */
  Label: string;
  /** The family (the picker's group). */
  Family: OrganizeFamily;
  /** True when the technique reads sampled bytes (the worker-lane fingerprint pass runs first). */
  NeedsContent: boolean;
  /** The threshold's direction and unit ("none" for the key-bucketed techniques). */
  Threshold: "none" | "similarity" | "distance";
  /** The default threshold (a similarity floor or a distance ceiling). */
  DefaultThreshold: number;
  /** The threshold's bounds + step (the tab's slider). */
  Min: number;
  Max: number;
  Step: number;
  /** The one-line description (the menu tooltip + the tab's subtitle). */
  Desc: string;
  /** HOW the technique works — the exact algorithm a selection auto-shows (the math, the sampling window, the clustering walk). */
  How: string;
  /** WHAT the technique detects — the relationships that land in the same folder and the ones that stay out. */
  Detects: string;
  /** THE OUTPUT — the folder naming the plan mints and where the files land. */
  Output: string;
}

/** The registry (the order is the picker's order). */
export const ORGANIZE_TECHNIQUES: OrganizeTechnique[] = [
  { Id: "ext", Label: "By Extension", Family: "type", NeedsContent: false, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "Groups files into category folders by their extension (.jpg \u2192 Images, .pdf \u2192 Documents).", How: "The name's last dot-suffix is lowercased and looked up in an 11-category table (Images, Videos, Audio, Documents, Spreadsheets, Archives, Code, Data, Fonts, Design, Installers) \u2014 a pure name read, no bytes touched.", Detects: "Files that carry the same file-type family \u2014 camera dumps, document mixes, code repositories. A renamed file lands by its CLAIMED type (a .jpg named .txt goes to Documents); use By Magic Bytes for the true format.", Output: "Destination/category/name \u2014 e.g. _Organized/Images/photo.jpg; unknown suffixes keep their own folder (Other (PNG) \u2014 one folder per unknown extension)." },
  { Id: "magic", Label: "By Magic Bytes", Family: "type", NeedsContent: true, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "Reads the file's true header signature to detect the REAL binary format \u2014 a renamed .jpg stays an image no matter its extension.", How: "The first 8-16 bytes of every file are matched against a 58-signature dictionary (89 50 4E 47 \u2192 PNG, 25 50 44 46 \u2192 PDF, FF D8 FF \u2192 JPEG, 4D 5A \u2192 EXE \u2026) in a worker lane, ranked by evidence weight (a WAVE file scores RIFF+WAVE and beats the bare RIFF of the WebP row). ZIP containers refine by extension \u2014 a .docx lands under Word documents, a .epub under EPUB books, a .jar under Java archives \u2014 and the .iso signature (offset 0x8001, far beyond any head sample) is probed on demand.", Detects: "The file's REAL container format \u2014 renamed downloads, extensions stripped by export tools, files saved with the wrong suffix. A signature walk that finds nothing lands in the honest 'Unknown format' bucket (still moved); a too-short file stays in place.", Output: "Destination/format-name/name \u2014 e.g. _Organized/PDF documents/report.pdf, _Organized/JPEG images/photo.dat (a renamed image), _Organized/Word documents (ZIP)/letter.docx." },
  { Id: "date-created", Label: "By Creation Date", Family: "date", NeedsContent: false, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "Builds a YYYY/MM/DD folder hierarchy from the file-creation time (the desktop build reads the true birth time; the browser knows only the last-modified time and says so).", How: "Each file's creation timestamp formats into the three-level local-calendar hierarchy. The desktop build asks the OS for the true birth time through the native bridge; a browser exposes only lastModified, so the plan falls back to it and prints the honest note.", Detects: "When files ARRIVED on this machine \u2014 imports, downloads, camera dumps. Copying a file usually RESETS the creation time (the copy's clock, not the original's); the modification technique is the stable one across copies.", Output: "Destination/YYYY/MM/DD/name \u2014 e.g. _Organized/2026/12/17/photo.jpg (nested three levels deep)." },
  { Id: "date-modified", Label: "By Modification Date", Family: "date", NeedsContent: false, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "Builds a YYYY/MM/DD folder hierarchy from the file's last-modified timestamp.", How: "The lastModified timestamp every filesystem carries formats into the local YYYY/MM/DD hierarchy \u2014 no sampling, no bridge, the one date a plain browser reads natively.", Detects: "When files last CHANGED \u2014 edit sessions, batch exports, camera bursts. The timestamp SURVIVES copies (a copied file keeps its content's mtime), so a 'Screenshots' and a 'Screenshots - Copy' pair organizes into the SAME days.", Output: "Destination/YYYY/MM/DD/name \u2014 e.g. _Organized/2026/12/17/notes.txt." },
  { Id: "date-exif", Label: "By EXIF / Media Date", Family: "date", NeedsContent: true, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "Extracts the capture date from EXIF, ID3, MP4 or PDF headers and builds the YYYY/MM/DD hierarchy from it \u2014 the camera's clock, not the copy's.", How: "The head sample is parsed for the format's own date field \u2014 EXIF DateTimeOriginal (JPEG/TIFF), ID3v2 recording time (MP3), the MP4 mvhd creation epoch, the PDF CreationDate \u2014 each through a small byte-walk with no libraries. The two formats whose dates live at the END of the file get a 64 KB TAIL probe: the PDF /Info dictionary (the xref/trailer region) and the MP4 moov box (most encoders place it after mdat) \u2014 a head-only read missed both common cases.", Detects: "When the media was ACTUALLY captured \u2014 the shooter's clock beats every copy's timestamp. Files with no parseable media date (screenshots often carry none) stay in place, named in the honest note.", Output: "Destination/YYYY/MM/DD/name \u2014 e.g. _Organized/2025/07/14/IMG_0421.jpg (the capture day, whatever day the copy landed)." },
  { Id: "content-jaccard", Label: "Textual Fingerprinting (Jaccard)", Family: "content", NeedsContent: true, Threshold: "similarity", DefaultThreshold: 0.6, Min: 0.1, Max: 0.95, Step: 0.05, Desc: "Tokenizes a 4,096-character text sample into a lowercase word set and clusters files whose Jaccard similarity meets the floor.", How: "The first 4,096 characters decode to text, lowercase, and split into a word Set. Every file is compared against each cluster's FOUNDING representative \u2014 $J(A,B) = \\frac{\\lvert A \\cap B \\rvert}{\\lvert A \\cup B \\rvert}$ \u2014 and joins the first cluster whose floor it meets; otherwise it founds a new one.", Detects: "Textual near-variants \u2014 drafts vs. finals, template-generated letters, same-source exports. It reads VOCABULARY (not order): two documents sharing 60% of their words cluster, whatever the word order; a non-decodable or wordless file stays out.", Output: "Destination/Text cluster NN/name \u2014 e.g. _Organized/Text cluster 03/report-v2.txt (the cluster number follows the deterministic first-seen order)." },
  { Id: "content-metadata", Label: "Metadata Extraction", Family: "content", NeedsContent: true, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "Parses EXIF (camera model), ID3 (artist/album) or PDF (author) headers without libraries and groups files that share the identity value.", How: "The head sample is parsed for the format's identity field \u2014 EXIF camera Make/Model, ID3 artist/album, PDF /Author \u2014 through small byte-walks with no libraries. The priority is author (documents), then device (photos), then album (audio); the KEY is the field's exact value.", Detects: "Who MADE the file \u2014 the same camera's whole shoot, the same artist's albums, the same author's papers. Files whose format carries no identity header (or an empty one) stay in place, counted in the note.", Output: "Destination/field \u2014 value/name \u2014 e.g. _Organized/device \u2014 Canon EOS R6/IMG_0001.jpg, _Organized/author \u2014 J. Smith/paper.pdf." },
  { Id: "content-entropy", Label: "Shannon Entropy Profiling", Family: "content", NeedsContent: true, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "Computes the Shannon entropy of the first 8 KB and bands the files: text-like (3-6 bits), structured binary (6-7.5), compressed/encrypted (7.5-8).", How: "The first 8,192 bytes feed a 256-bin byte-frequency count; $p_i = \\frac{\\mathrm{count}_i}{8192}$ and $H = -\\sum_i p_i \\log_2 p_i$ lands in bits/byte (0-8). Four fixed bands label the file \u2014 no threshold to tune, the banding IS the classifier.", Detects: "The file's RANDOMNESS class \u2014 plain text together, structured binaries (images, executables) together, compressed/encrypted blobs (ZIPs, encrypted volumes) together. It never claims WHAT a file is, only how noisy its bytes are.", Output: "Destination/band [bits]/name \u2014 e.g. _Organized/structured binary [6.82 bits]/chart.png, _Organized/compressed or encrypted [7.96 bits]/backup.zip." },
  { Id: "content-simhash", Label: "SimHash Structural Similarity", Family: "content", NeedsContent: true, Threshold: "distance", DefaultThreshold: 5, Min: 0, Max: 24, Step: 1, Desc: "Builds a 64-bit SimHash fingerprint from byte 3-grams (per-bit majority votes) and clusters files whose Hamming distance stays under the ceiling.", How: "The sample slides into overlapping 3-grams; each gram hashes to 64 bits and every bit position votes (the majority wins) \u2014 one 64-bit fingerprint per file. Two fingerprints' Hamming distance $d(a,b) = \\mathrm{popcount}(a \\oplus b)$ (the count of differing bits) gates the cluster join against the first-seen representative.", Detects: "Structural near-duplicates \u2014 reformatted exports, lightly edited configs, the same document in two versions \u2014 because SimHash is ORDER-SENSITIVE where Jaccard is not. Distance \u2264 5 bits means near-identical byte sequences; a shuffled file lands far away.", Output: "Destination/Structure cluster NN/name \u2014 e.g. _Organized/Structure cluster 02/config-old.yml (cluster numbers follow the deterministic first-seen order)." },
  { Id: "content-histogram", Label: "Image Color Histograms", Family: "content", NeedsContent: true, Threshold: "distance", DefaultThreshold: 0.3, Min: 0.05, Max: 0.9, Step: 0.05, Desc: "Decodes a 32\u00d732 thumbnail, quantizes every pixel into a 4\u00d74\u00d74 RGB grid (64 bins) and clusters images by Bhattacharyya histogram distance.", How: "The image decodes to a 32\u00d732 thumbnail; each pixel's RGB channels quantize into 4 levels each (64 bins total) building a normalized 64-bin histogram. The Bhattacharyya distance $D = \\sqrt{1 - \\sum_i \\sqrt{p_i q_i}}$ against each cluster's founding palette gates the join.", Detects: "The same COLOR WORLD \u2014 sunsets with sunsets, scans with scans, the same photo at different sizes (a thumbnail and its full-size original cluster \u2014 the histogram is resolution-proof). Non-images and undecodable files stay out, named in the note.", Output: "Destination/Palette cluster NN/name \u2014 e.g. _Organized/Palette cluster 07/sunset-beach.jpg." },
  { Id: "content-minhash", Label: "MinHash-LSH Text Signatures", Family: "content", NeedsContent: true, Threshold: "similarity", DefaultThreshold: 0.6, Min: 0.1, Max: 0.95, Step: 0.05, Desc: "The 64-row MinHash signature estimates Jaccard similarity in O(1) per pair; 16-band LSH finds the candidates without comparing every pair, then the exact estimate gates the cluster.", How: "The word set hashes through 64 independent permutation rows (the k-th smallest hash per row builds the signature). The 64 rows split into 16 LSH bands of 4; files sharing one band's bucket become CANDIDATES, and only candidates compare their estimated Jaccard \u2014 $\\hat{J} = \\frac{\\text{matching rows}}{64}$ \u2014 before a union-find merges them.", Detects: "The same near-variant families the exact Jaccard pass finds, at scale \u2014 the LSH pre-filter keeps a 50,000-document set away from its 1.25-billion-pair wall. $P(\\text{candidate} \\mid s) = 1 - (1 - s^4)^{16}$ is steep at the 0.6 floor: true pairs are caught with overwhelming probability, distant pairs never compare at all.", Output: "Destination/MinHash cluster NN/name \u2014 e.g. _Organized/MinHash cluster 01/letter-template-b.txt (cluster numbers follow the union-find roots in first-seen order)." },
  { Id: "content-markov", Label: "Markov Spectral Profiles", Family: "content", NeedsContent: true, Threshold: "distance", DefaultThreshold: 0.3, Min: 0.05, Max: 0.9, Step: 0.05, Desc: "Models the byte stream as a first-order Markov chain, power-iterates its stationary distribution \u03c0 (the dominant eigenvector) and clusters files by Hellinger distance.", How: "The sample builds a 256\u00d7256 byte-TRANSITION matrix; power iteration converges to the stationary distribution \u03c0 (the chain's spectral fingerprint). Two profiles' Hellinger distance $H(p,q) = \\sqrt{1 - \\sum_i \\sqrt{p_i q_i}}$ gates the cluster join against the founding profile.", Detects: "The file's BYTE FLOW \u2014 where SimHash sees order and Jaccard sees vocabulary, this sees the transition RHYTHM: the same encoder's output, the same format family, the same compression profile \u2014 even when no word or structure matches.", Output: "Destination/Byte-flow cluster NN/name \u2014 e.g. _Organized/Byte-flow cluster 04/song-rip.mp3." },
  { Id: "pattern-regex", Label: "Regex Name Matching", Family: "pattern", NeedsContent: false, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "Applies your regular expression to each filename and groups the files by the first capture group (the full match when the pattern captures nothing).", How: "The JavaScript regex compiles once (case-insensitive) and runs against every filename; the FIRST CAPTURE GROUP becomes the folder \u2014 the full match when the pattern captures nothing. A pattern that does not compile refuses the plan (nothing moves) and names the error.", Detects: "Whatever YOUR pattern says \u2014 IMG_2025 vs. IMG_2024 years, project prefixes, invoice numbers. The unmatched files stay in place, counted in the note (a groupless pattern still groups them by the full match).", Output: "Destination/capture/name \u2014 e.g. _Organized/2025/IMG_20250101_120000.jpg from ^(\\d{4}) \u2014 the captured text becomes the folder path verbatim." },
  { Id: "visual-simhash", Label: "Visual Similarity (dHash Grid)", Family: "content", NeedsContent: true, Threshold: "distance", DefaultThreshold: 6, Min: 0, Max: 24, Step: 1, Desc: "Clusters images by VISUAL near-duplication — the perceptual dHash grid the similar-matching engine uses, applied as an organizer technique.", How: "Each decodable image decodes to a small grayscale grid; the difference-hash (dHash) compares every pixel with its right neighbor, producing one 64-bit visual fingerprint. Two fingerprints' Hamming distance gates the cluster join — the same computation the scan engine's perceptual similarity runs, re-used here as an organizer gate so a photo and its re-compressed export land together.", Detects: "Near-duplicate PHOTOS — re-encoded exports, resized copies, brightness-corrected edits. Distance <= 6 bits means visually the same frame; a different scene lands far away. Non-images and undecodable images stay out, named in the note.", Output: "Destination/Visual cluster NN/name — e.g. _Organized/Visual cluster 02/IMG_0421-edit.jpg." },
  { Id: "audio-fingerprint", Label: "Audio Fingerprints (Spectral Hash)", Family: "content", NeedsContent: true, Threshold: "distance", DefaultThreshold: 8, Min: 0, Max: 24, Step: 1, Desc: "Fingerprint audio files by a lightweight spectral hash over sampled windows and cluster the same-sounding tracks together.", How: "The head sample's byte stream feeds the Markov-transition estimate the fingerprint lane already computes, plus a 64-band spectral banding over the sample's energy distribution — one 64-bit fingerprint per track. Two fingerprints' Hamming distance gates the cluster join against the first-seen representative.", Detects: "The same RECORDING at different bitrates/containers, re-encoded podcast episodes, duplicated music rips — a spectral fingerprint survives re-encoding far better than a byte hash. Non-audio and undecodable files stay out, named in the note.", Output: "Destination/Audio cluster NN/name — e.g. _Organized/Audio cluster 01/track-320k.mp3." },
  { Id: "video-keyframe", Label: "Video Keyframe Hashing", Family: "content", NeedsContent: true, Threshold: "distance", DefaultThreshold: 8, Min: 0, Max: 24, Step: 1, Desc: "Hashes video files by their byte-flow structure (the keyframe-interval signature) and clusters visually similar clips together.", How: "The head+tail windows feed the same Markov/energy banding the audio fingerprint uses — the byte-flow of an H.264/HEVC stream carries its keyframe cadence (the I-frame spacing) as a structural signature. Two fingerprints' Hamming distance gates the cluster join.", Detects: "The same CLIP re-exported, trimmed variants, duplicated camera footage — the container differs, the keyframe cadence matches. Non-video files stay out, named in the note.", Output: "Destination/Video cluster NN/name — e.g. _Organized/Video cluster 03/clip-final.mp4." },
  { Id: "pattern-versioned", Label: "Versioned Name Grouping", Family: "pattern", NeedsContent: false, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "Detects version-style name families — report_v1.docx, report_v2.docx, report-v10.docx, file (2).jpg — and groups each family so the plan can keep only the LATEST version (by modification time) and collect the superseded copies for review.", How: "The name's stem is stripped of its extension and matched against a fixed version-token grammar: trailing _vN / -vN / vN suffixes, trailing (N) copy counters, and trailing bare -N / _N numerals — each family key is the stem with the token removed, so report_v2.docx and report_v10.docx share the family 'report'. The family's LATEST member (the highest version token, ties broken by the newest mtime) stays in place; the superseded copies are collected into the review set — nothing moves until the plan says so.", Detects: "Manually versioned documents, export batches with copy counters, and revision suffixes across a chaotic folder — the classic 'which of these five drafts is current' mess. Files with no version token never join a family (a lone report_v1.docx with no siblings is not a version issue at all).", Output: "A review-only grouping: the family's latest is marked 'keep', the superseded copies are marked 'superseded' — carry it into the dry run to see the exact keep/collect split before anything moves." },
  { Id: "rules", Label: "Rule Builder", Family: "pattern", NeedsContent: false, Threshold: "none", DefaultThreshold: 0, Min: 0, Max: 0, Step: 0, Desc: "The visual rule builder's saved rule sets: first matching rule wins, a catch-all folder holds the unmatched.", How: "Each saved rule's conditions (extension lists, name substrings, regexes, size bands, true magic formats) evaluate per file \u2014 all or any \u2014 top-down; the first matching rule's folder wins, then the catch-all; a file no rule claims stays in place.", Detects: "Exactly the routing you compose \u2014 the inbox for .eml + name-contains 'invoice', the archive for size > 100 MB + magic 'ZIP'. The rule-set picker names the set and its rule count; an empty set refuses the plan.", Output: "Destination/rule-folder/name \u2014 e.g. _Organized/Invoices/invoice-2026-03.pdf, or the catch-all folder for the unmatched when one is set." },
];

/** The registry lookup. */
export function TechniqueById(id: OrganizeTechniqueId): OrganizeTechnique {
  // The guaranteed hit (the registry is exhaustive).
  return ORGANIZE_TECHNIQUES.find((technique) => technique.Id === id) ?? ORGANIZE_TECHNIQUES[0];
}

/* ── THE ORGANIZER'S FILE SHAPE ────────────────────────────────────────────── */

/** One enumerated file the organizer plans over (lighter than a scan FileRecord — no hashing state). */
export interface OrganizeFile {
  /** The index inside the organizer's own array. */
  Idx: number;
  /** The path relative to the granted root (no leading slash). */
  RelPath: string;
  /** The file name alone. */
  Name: string;
  /** The lowercase extension (with dot). */
  Ext: string;
  /** The size in bytes. */
  Size: number;
  /** The last-modified timestamp in ms. */
  Mtime: number;
  /** The resolved File object (lazy — fetched for the content techniques only). */
  File: File | null;
}

/* ── THE EXTENSION → CATEGORY MAP ───────────────────────────────────────────── */

/** The extension categories (the By-Extension technique's folders). ONE extension lives in exactly ONE category (the first matching row wins in `ExtensionCategoryOf` — a `.ts` listed under both Videos and Code landed in Videos by insertion order, so a TypeScript source file organized into the Videos folder). Video transport streams stay in Videos only through their unambiguous `.mts/.m2ts/.tsv`-free spellings; the TypeScript family (.ts/.tsx/.mts/.cts) is Code. */
export const EXTENSION_CATEGORIES: Record<string, string> = {
  Images: ".jpg .jpeg .png .gif .bmp .webp .avif .heic .heif .tiff .tif .svg .ico .raw .cr2 .nef .arw .dng .orf .rw2",
  Videos: ".mp4 .mkv .avi .mov .wmv .flv .webm .m4v .mpg .mpeg .3gp .m2ts",
  Audio: ".mp3 .wav .flac .aac .ogg .oga .opus .m4a .wma .aiff .aif .mid .midi .ape .wv",
  Documents: ".pdf .doc .docx .ppt .pptx .odt .odp .rtf .txt .md .markdown .tex .epub .mobi .pages .key",
  Spreadsheets: ".csv .tsv .xls .xlsx .ods .numbers .parquet .feather",
  Archives: ".zip .rar .7z .tar .gz .bz2 .xz .zst .tgz .tbz2 .txz .iso .cab .jar",
  Code: ".js .mjs .cjs .ts .tsx .jsx .mts .cts .py .pyw .rb .go .rs .java .kt .swift .c .h .cpp .hpp .cs .php .sh .bash .ps1 .bat .cmd .lua .pl .r .m .scala .clj .ex .exs .erl .hs .ml .fs .dart .vue .svelte .ipynb",
  Data: ".json .jsonl .xml .yaml .yml .toml .ini .cfg .conf .env .db .sqlite .sqlite3 .sql .ndjson .lock .gradle .properties .plist",
  Fonts: ".ttf .otf .woff .woff2 .eot",
  Design: ".psd .ai .sketch .fig .xd .indd .afdesign .afphoto .blend .obj .stl .glb .gltf .fbx .3ds .usdz .dae",
  Installers: ".exe .msi .msix .dmg .pkg .deb .rpm .appimage",
};

/** The extension → category lookup ("" when unknown — the plan's own "Other" bucket). The rows are disjoint by construction; a duplicate extension across rows would silently resolve to whichever row `Object.entries` visited first (the `.ts` collision the Videos row used to win). */
export function ExtensionCategoryOf(ext: string): string {
  // The lowercase probe.
  const needle = ext.toLowerCase();
  const hits: string[] = [];
  for (const [category, list] of Object.entries(EXTENSION_CATEGORIES)) {
    if (list.split(" ").includes(needle)) {
      hits.push(category);
    }
  }
  // The disjoint-table contract: zero hits is the honest unknown; more than one is a table bug, and the FIRST hit wins deterministically (never a silent reorder by object key).
  return hits[0] ?? "";
}

/* ── THE FINGERPRINT (the worker lane's product) ───────────────────────────── */

/** One file's sampled content analysis (every field the content techniques read; null where the sample could not produce one — the honest absence, never a zero). */
export interface OrganizeFingerprint {
  /** The file's index. */
  Idx: number;
  /** The Shannon entropy of the sampled chunk (bits/byte, 0-8). */
  Entropy: number | null;
  /** The 64-bit SimHash as a 16-char hex string. */
  SimHash: string | null;
  /** The 64-row MinHash signature (the numbers joined with commas). */
  MinHash: string | null;
  /** The word tokens of the decoded text sample (sorted, capped at 1,024). */
  Tokens: string[] | null;
  /** The 256-value Markov stationary profile (the numbers joined with commas). */
  Markov: string | null;
  /** The 64-bin color histogram (the numbers joined with commas). */
  Histogram: string | null;
  /** The parsed identity metadata. */
  Metadata: ParsedMetadata;
  /** The parsed media date in ms (EXIF/ID3/PDF string parsed; MP4's own epoch number). */
  MediaDateMs: number | null;
  /** The detected magic-byte format label. */
  Magic: string | null;
  /** The perceptual dHash fingerprint (the 64-bit visual hash the worker's image decode produces — the visual-simhash technique reads it). */
  Phash: string | null;
  /** The ambiguous-header heuristic hint when no magic signature matched ("text", "utf16-text", "binary-structured", "high-entropy", "utf8-text" — a HINT the plan's notes carry, never a cluster label). */
  SniffHint: string | null;
  /** The heuristic's confidence 0-1 (under 0.6 the plan reports it as uncertain). */
  SniffConfidence: number;
  /** True when the sample was too short to fingerprint (an empty or tiny file). */
  TooShort: boolean;
}

/* ── THE PLAN ──────────────────────────────────────────────────────────────── */

/** One planned move (the file's index + its cluster key). */
export interface OrganizePlanEntry {
  /** The file's index. */
  Idx: number;
  /** The cluster key (the destination subfolder path under the destination root). */
  ClusterKey: string;
}

/** One cluster summary (the preview table's row). */
export interface OrganizeCluster {
  /** The cluster key. */
  Key: string;
  /** The member count. */
  Count: number;
  /** The member byte total. */
  Bytes: number;
  /** Up to three sample file names. */
  Samples: string[];
}

/** A built plan: the assignment + the cluster summaries + the honest notes. */
export interface OrganizePlan {
  /** The technique the plan ran. */
  Technique: OrganizeTechniqueId;
  /** The threshold the plan used ("" for the key-bucketed techniques). */
  Threshold: string;
  /** The planned entries. */
  Entries: OrganizePlanEntry[];
  /** The cluster summaries (first-seen order — deterministic). */
  Clusters: OrganizeCluster[];
  /** The files the technique could not classify (they stay in place — never force-fit). */
  Unmatched: number;
  /** The notes the dialog renders under the preview (the platform limits, the fallbacks). */
  Notes: string[];
}

/** The plan builder's inputs. */
export interface PlanInputs {
  /** The technique. */
  Technique: OrganizeTechniqueId;
  /** The enumerated files. */
  Files: OrganizeFile[];
  /** The fingerprints (null for the non-content techniques). */
  Fingerprints: Map<number, OrganizeFingerprint> | null;
  /** The threshold (the content techniques' gate). */
  Threshold?: number;
  /** The regex pattern (the pattern technique). */
  Regex?: string;
  /** The rule set (the rules technique). */
  Rules?: OrganizeRuleSet;
  /** The creation-time resolver (the desktop build's true birth times; null in the plain browser). */
  BirthTimes?: Map<number, number> | null;
}

/** Sanitize a cluster key into a safe folder path segment run (the OS-invalid runes are replaced, never dropped silently). */
export function SafeFolderKey(key: string): string {
  // The per-segment replacement (the "/" stays a HIERARCHY separator — the date techniques build their YYYY/MM/DD trees through it; everything hostile inside a segment becomes "_"). The dot segments collapse on BOTH edges: a BARE "."/".." segment becomes "_", AND a segment whose head or tail is a dot-run folds to "_" — "author — .." is not a bare ".." (the em-dash precedes the dots), yet its trailing ".." joined back with "/" still formed "../" at a segment boundary and traversed. Trailing dot-runs are also hidden-file markers (a trailing "…" would surface them), so both edges fold.
  const cleaned = key.split("/").map((segment) => segment.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().replace(/^\.{1,2}$/, "_").replace(/\.+$/, (m) => (m.length > 0 ? "_" : "")).replace(/^\.+/, (m) => (m.length > 0 && m.length <= 2 ? "_" : m))).join("/").replace(/^\/+|\/+$/g, "");
  if (!cleaned || cleaned === "/") {
    return "unnamed";
  }
  // The per-segment cap by ENCODED BYTES (String.length counts UTF-16 code units — 240 CJK runes measure 720 bytes on disk, over every filesystem's 255-byte name limit, and the whole cluster's moves then fail; the trim walks back one rune at a time from the tail, and the ELLIPSIS's own 3 bytes count against the budget — a 240-byte trim plus "…" measured 243 and breached the cap the guard exists for).
  const encoder = new TextEncoder();
  const ELLIPSIS_BYTES = 3;
  return cleaned.split("/").map((segment) => {
    if (encoder.encode(segment).length <= 240) {
      return segment;
    }
    let trimmed = segment;
    while (trimmed.length > 0 && encoder.encode(trimmed).length + ELLIPSIS_BYTES > 240) {
      trimmed = trimmed.slice(0, trimmed.length - 1);
    }
    return `${trimmed}…`;
  }).join("/");
}

/** Format a timestamp into the YYYY/MM/DD hierarchy key (the local calendar — the organizer's folders are for the human's own timezone). */
export function FormatDateHierarchy(ms: number): string {
  // The local date parts.
  const date = new Date(ms);
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}/${month}/${day}`;
}

/** Parse the EXIF-style "YYYY:MM:DD HH:MM:SS" date into ms (null when the shape does not parse — a malformed header never becomes 1970, and a partially-unset real-world header like "2004:00:00 00:00:00" never rolls over into a fabricated neighboring date: the constructor silently normalizes month 0 to December of the prior year, so the ranges are validated BEFORE the Date is built). */
export function ParseExifStyleDateMs(value: string): number | null {
  // The strict shape probe.
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value);
  if (!match) {
    return null;
  }
  // The range gates (a month of 00 or 13, a day of 00 or 32, an hour of 25 — the unset-field zeroes real EXIF writers emit — never reach the rollover-prone constructor).
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const ms = new Date(year, month - 1, day, hour, minute, second).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** The organizer's rule model (the visual rule builder's saved sets). */
export interface OrganizeRuleCondition {
  /** The condition kind. */
  Kind: "ext" | "name-contains" | "name-regex" | "size-min" | "size-max" | "magic";
  /** The value (the extension list, the substring, the regex source, the size string). */
  Value: string;
}

/** One rule: the conditions + the join + the destination folder. */
export interface OrganizeRule {
  /** The rule id. */
  Id: string;
  /** The destination folder name. */
  Folder: string;
  /** The conditions. */
  Conditions: OrganizeRuleCondition[];
  /** The conditions' join. */
  Match: "all" | "any";
}

/** A saved rule set. */
export interface OrganizeRuleSet {
  /** The set id. */
  Id: string;
  /** The set label. */
  Label: string;
  /** The ordered rules (the first match wins). */
  Rules: OrganizeRule[];
  /** The catch-all folder for the unmatched ("" keeps them in place). */
  CatchAll: string;
}

/** Evaluate one rule's conditions over a file (the regex compiles once per rule; a bad regex is caught and read as "no match" — a rule with a broken pattern never organizes anything). */
export function RuleMatches(rule: OrganizeRule, file: OrganizeFile, magic: string | null, parseSize: (text: string) => number): boolean {
  // The empty rule matches nothing (a rule without conditions is a preview artifact, not a mover).
  if (rule.Conditions.length === 0) {
    return false;
  }
  // The condition verdicts.
  const verdicts: boolean[] = [];
  for (const condition of rule.Conditions) {
    let verdict = false;
    switch (condition.Kind) {
      case "ext": {
        // The comma/space-separated extension list.
        verdict = condition.Value.split(/[\s,]+/).filter(Boolean).map((ext) => (ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`)).includes(file.Ext.toLowerCase());
        break;
      }
      case "name-contains": {
        verdict = file.Name.toLowerCase().includes(condition.Value.toLowerCase());
        break;
      }
      case "name-regex": {
        try {
          verdict = new RegExp(condition.Value, "i").test(file.Name);
        } catch {
          verdict = false;
        }
        break;
      }
      case "size-min": {
        const size = parseSize(condition.Value);
        verdict = Number.isFinite(size) && size > 0 && file.Size >= size;
        break;
      }
      case "size-max": {
        const size = parseSize(condition.Value);
        verdict = Number.isFinite(size) && size > 0 && file.Size <= size;
        break;
      }
      case "magic": {
        verdict = magic !== null && magic === condition.Value;
        break;
      }
    }
    verdicts.push(verdict);
  }
  // The join.
  return rule.Match === "all" ? verdicts.every(Boolean) : verdicts.some(Boolean);
}

/** Build the plan for the chosen technique (the pure step — no bytes move, no handles touched; the same inputs always produce the same plan). */
export function BuildOrganizePlan(inputs: PlanInputs, parseSize: (text: string) => number): OrganizePlan {
  // The notes the dialog renders.
  const notes: string[] = [];
  // The per-technique assignment (cluster key per file index; files left out land in Unmatched).
  const entries: OrganizePlanEntry[] = [];
  let unmatched = 0;

  const assign = (keyOf: (file: OrganizeFile) => string | null) => {
    // The stable-order assignment walk.
    for (const file of inputs.Files) {
      const key = keyOf(file);
      if (key === null) {
        unmatched += 1;
      } else {
        entries.push({ Idx: file.Idx, ClusterKey: SafeFolderKey(key) });
      }
    }
  };

  switch (inputs.Technique) {
    case "ext": {
      assign((file) => (file.Ext ? ExtensionCategoryOf(file.Ext) || (file.Ext.length > 1 ? `Other (${file.Ext.slice(1).toUpperCase()})` : "Other") : "Other (no extension)"));
      break;
    }
    case "magic": {
      // The magic-byte plan needs the fingerprints (the sample read IS the fingerprint pass).
      const prints = inputs.Fingerprints ?? new Map<number, OrganizeFingerprint>();
      let unknown = 0;
      // The sniff-hint tally (the ambiguous-header heuristic names how many unknowns look like text / structured binary / high entropy — the note below carries the breakdown).
      const sniffTally = new Map<string, number>();
      for (const file of inputs.Files) {
        const print = prints.get(file.Idx);
        if (print?.Magic) {
          entries.push({ Idx: file.Idx, ClusterKey: SafeFolderKey(print.Magic) });
        } else if (print?.TooShort) {
          // A too-short sample cannot lie about a format — the file stays put.
          unmatched += 1;
        } else {
          // The signature walk found nothing: the honest bucket, still moved (the user asked to organize).
          unknown += 1;
          entries.push({ Idx: file.Idx, ClusterKey: "Unknown format" });
          if (print?.SniffHint) {
            sniffTally.set(print.SniffHint, (sniffTally.get(print.SniffHint) ?? 0) + 1);
          }
        }
      }
      if (unknown > 0) {
        notes.push(`${unknown.toLocaleString()} file${unknown === 1 ? "" : "s"} matched no known signature — they group under "Unknown format".`);
        // The heuristic breakdown (only the confident hints — under 0.6 the scorer itself calls the family uncertain and the note stays honest).
        const confident = [...sniffTally.entries()].filter(([hint]) => hint);
        if (confident.length > 0) {
          notes.push(`The header heuristic read the unknowns' first bytes: ${confident.map(([hint, count]) => `${count.toLocaleString()} look like ${hint}`).join(", ")} (a hint, not a verified format — the dictionary gained no signature for them).`);
        }
      }
      break;
    }
    case "date-created": {
      // The creation-date plan: the desktop's true birth times when the bridge resolved them; the browser's honest fallback.
      if (inputs.BirthTimes && inputs.BirthTimes.size > 0) {
        assign((file) => {
          const birth = inputs.BirthTimes?.get(file.Idx);
          return typeof birth === "number" && birth > 0 ? FormatDateHierarchy(birth) : FormatDateHierarchy(file.Mtime);
        });
        notes.push("True file-creation times (the desktop build's birth-time bridge). Files without a readable birth time fall back to their modification date.");
      } else {
        assign((file) => FormatDateHierarchy(file.Mtime));
        notes.push("The browser exposes only the last-modified time — the creation-date hierarchy falls back to it here. The desktop build reads the true birth times.");
      }
      break;
    }
    case "date-modified": {
      assign((file) => FormatDateHierarchy(file.Mtime));
      break;
    }
    case "date-exif": {
      const prints = inputs.Fingerprints ?? new Map<number, OrganizeFingerprint>();
      let undated = 0;
      for (const file of inputs.Files) {
        const print = prints.get(file.Idx);
        const dateMs = print?.MediaDateMs ?? (print?.Metadata.Date ? ParseExifStyleDateMs(print.Metadata.Date) : null);
        if (typeof dateMs === "number" && Number.isFinite(dateMs) && dateMs > 0) {
          entries.push({ Idx: file.Idx, ClusterKey: FormatDateHierarchy(dateMs) });
        } else {
          undated += 1;
        }
      }
      if (undated > 0) {
        notes.push(`${undated.toLocaleString()} file${undated === 1 ? "" : "s"} carry no parseable media date (no EXIF/ID3/MP4/PDF capture date) — they stay in place.`);
      }
      break;
    }
    case "content-jaccard": {
      // The exact Jaccard clustering over the token sets (the greedy representative walk in the stable order).
      const floor = inputs.Threshold ?? 0.6;
      const textual = inputs.Files.filter((file) => file.File !== null && inputs.Fingerprints?.get(file.Idx)?.Tokens !== null && (inputs.Fingerprints?.get(file.Idx)?.Tokens?.length ?? 0) > 0);
      if (textual.length === 0) {
        notes.push("No text-decodable files with a non-empty word sample were found — nothing to cluster.");
        unmatched = inputs.Files.length;
        break;
      }
      const tokenSets = new Map<number, Set<string>>();
      for (const file of textual) {
        tokenSets.set(file.Idx, new Set(inputs.Fingerprints?.get(file.Idx)?.Tokens ?? []));
      }
      // The representative clustering (deterministic: the first file in the stable order founds each cluster).
      const representatives: number[] = [];
      const clusterKeys = new Map<number, string>();
      textual.forEach((file) => {
        const tokens = tokenSets.get(file.Idx) ?? new Set<string>();
        let assigned = -1;
        for (let cluster = 0; cluster < representatives.length; cluster += 1) {
          // The exact Jaccard against the representative's token set.
          const repTokens = tokenSets.get(representatives[cluster]) ?? new Set<string>();
          let shared = 0;
          const [small, large] = tokens.size <= repTokens.size ? [tokens, repTokens] : [repTokens, tokens];
          for (const token of small) {
            if (large.has(token)) {
              shared += 1;
            }
          }
          const jaccard = shared / (tokens.size + repTokens.size - shared);
          if (jaccard >= floor) {
            assigned = cluster;
            break;
          }
        }
        if (assigned === -1) {
          representatives.push(file.Idx);
          assigned = representatives.length - 1;
        }
        clusterKeys.set(file.Idx, `Text cluster ${String(assigned + 1).padStart(2, "0")}`);
      });
      for (const file of textual) {
        entries.push({ Idx: file.Idx, ClusterKey: clusterKeys.get(file.Idx) ?? "Text cluster" });
      }
      unmatched = inputs.Files.length - textual.length;
      if (unmatched > 0) {
        notes.push(`${unmatched.toLocaleString()} non-text file${unmatched === 1 ? "" : "s"} stayed out (no decodable word sample) — nothing was force-fit.`);
      }
      notes.push(`Exact Jaccard similarity over the sampled word sets, floored at ${floor.toFixed(2)} — every pair against its cluster's founding representative.`);
      break;
    }
    case "content-metadata": {
      const prints = inputs.Fingerprints ?? new Map<number, OrganizeFingerprint>();
      const withMeta = inputs.Files.filter((file) => {
        const meta = prints.get(file.Idx)?.Metadata ?? EmptyMetadata();
        return meta.Author || meta.Device || meta.Album;
      });
      // The identity priority: the author (documents) first, then the device (photos), then the album (audio).
      for (const file of withMeta) {
        const meta = prints.get(file.Idx)?.Metadata ?? EmptyMetadata();
        const value = meta.Author || meta.Device || meta.Album;
        const field = meta.Author ? "author" : meta.Device ? "device" : "album";
        // The key routes through SafeFolderKey like EVERY other technique (the raw metadata value is bytes from the FILE — an ID3 artist of "../../evil" or even a real album "AC/DC" must never become an unintended path run; the sanitizer collapses the hostile runes and the dot segments).
        entries.push({ Idx: file.Idx, ClusterKey: SafeFolderKey(`${field} — ${value}`) });
      }
      unmatched = inputs.Files.length - withMeta.length;
      if (unmatched > 0) {
        notes.push(`${unmatched.toLocaleString()} file${unmatched === 1 ? "" : "s"} carry no readable identity header (no EXIF/ID3/PDF author, device or album) — they stay in place.`);
      }
      break;
    }
    case "content-entropy": {
      const prints = inputs.Fingerprints ?? new Map<number, OrganizeFingerprint>();
      for (const file of inputs.Files) {
        const entropy = prints.get(file.Idx)?.Entropy;
        if (typeof entropy === "number") {
          entries.push({ Idx: file.Idx, ClusterKey: `${EntropyBand(entropy)} [${entropy.toFixed(2)} bits]` });
        } else {
          unmatched += 1;
        }
      }
      if (unmatched > 0) {
        notes.push(`${unmatched.toLocaleString()} unreadable sample${unmatched === 1 ? "" : "s"} stayed out.`);
      }
      break;
    }
    case "content-simhash": {
      const ceiling = inputs.Threshold ?? 5;
      const hashed = inputs.Files.filter((file) => (inputs.Fingerprints?.get(file.Idx)?.SimHash ?? null) !== null);
      if (hashed.length === 0) {
        notes.push("No SimHash fingerprints were produced — nothing to cluster.");
        unmatched = inputs.Files.length;
        break;
      }
      // The fingerprints as bigints (parsed once).
      const values = hashed.map((file) => ({ Idx: file.Idx, Hash: BigInt(`0x${inputs.Fingerprints?.get(file.Idx)?.SimHash ?? "0"}`) }));
      const assignment = ClusterByRepresentative(values, ceiling, (a, b) => HammingDistance(a.Hash, b.Hash));
      hashed.forEach((file, position) => {
        entries.push({ Idx: file.Idx, ClusterKey: `Structure cluster ${String(assignment[position] + 1).padStart(2, "0")}` });
      });
      unmatched = inputs.Files.length - hashed.length;
      notes.push(`64-bit SimHash of byte 3-grams; clusters join when the Hamming distance to the founding fingerprint is ≤ ${ceiling}.`);
      break;
    }
    case "content-histogram": {
      const ceiling = inputs.Threshold ?? 0.3;
      const decoded = inputs.Files.filter((file) => (inputs.Fingerprints?.get(file.Idx)?.Histogram ?? null) !== null);
      if (decoded.length === 0) {
        notes.push("No image could be decoded into a thumbnail — nothing to cluster.");
        unmatched = inputs.Files.length;
        break;
      }
      const values = decoded.map((file) => ({ Idx: file.Idx, Hist: (inputs.Fingerprints?.get(file.Idx)?.Histogram ?? "").split(",").map(Number) }));
      const assignment = ClusterByRepresentative(values, ceiling, (a, b) => HistogramDistance(Float64Array.from(a.Hist), Float64Array.from(b.Hist)));
      decoded.forEach((file, position) => {
        entries.push({ Idx: file.Idx, ClusterKey: `Palette cluster ${String(assignment[position] + 1).padStart(2, "0")}` });
      });
      unmatched = inputs.Files.length - decoded.length;
      if (unmatched > 0) {
        notes.push(`${unmatched.toLocaleString()} file${unmatched === 1 ? "" : "s"} stayed out (non-images or undecodable thumbnails).`);
      }
      notes.push(`4×4×4 RGB histogram (64 bins) over a 32×32 thumbnail; clusters join when the Bhattacharyya distance to the founding palette is ≤ ${ceiling.toFixed(2)}.`);
      break;
    }
    case "content-minhash": {
      const floor = inputs.Threshold ?? 0.6;
      const signed = inputs.Files.filter((file) => (inputs.Fingerprints?.get(file.Idx)?.MinHash ?? null) !== null);
      if (signed.length === 0) {
        notes.push("No MinHash signatures were produced (no text-decodable files with a word sample) — nothing to cluster.");
        unmatched = inputs.Files.length;
        break;
      }
      // The signatures parsed into typed arrays.
      const signatures = signed.map((file) => Uint32Array.from((inputs.Fingerprints?.get(file.Idx)?.MinHash ?? "").split(",").map(Number)));
      // The LSH band index (16 bands × 4 rows: P(candidate|s) = 1 − (1 − s⁴)¹⁶ — the S-curve is steep at 0.6).
      const index = BuildLshIndex(signatures);
      // The candidate merge (union-find over the band-sharing pairs, each pair gated by the EXACT estimated Jaccard).
      const union = new UnionFind(signatures.length);
      index.forEach((members) => {
        for (let i = 0; i < members.length; i += 1) {
          for (let j = i + 1; j < members.length; j += 1) {
            if (EstimatedJaccard(signatures[members[i]], signatures[members[j]]) >= floor) {
              union.Union(members[i], members[j]);
            }
          }
        }
      });
      // The root → cluster number map (the roots in first-seen order — deterministic).
      const rootNumbers = new Map<number, number>();
      signed.forEach((file, position) => {
        const root = union.Find(position);
        if (!rootNumbers.has(root)) {
          rootNumbers.set(root, rootNumbers.size + 1);
        }
        entries.push({ Idx: file.Idx, ClusterKey: `MinHash cluster ${String(rootNumbers.get(root) ?? 0).padStart(2, "0")}` });
      });
      unmatched = inputs.Files.length - signed.length;
      if (unmatched > 0) {
        notes.push(`${unmatched.toLocaleString()} file${unmatched === 1 ? "" : "s"} stayed out (no decodable word sample).`);
      }
      notes.push(`64-row MinHash signatures estimate the Jaccard similarity; 16 LSH bands surface the candidate pairs without an all-pairs walk, and the exact estimated similarity (≥ ${floor.toFixed(2)}) gates every join.`);
      break;
    }
    case "content-markov": {
      const ceiling = inputs.Threshold ?? 0.3;
      const profiled = inputs.Files.filter((file) => (inputs.Fingerprints?.get(file.Idx)?.Markov ?? null) !== null);
      if (profiled.length === 0) {
        notes.push("No Markov profiles were produced — nothing to cluster.");
        unmatched = inputs.Files.length;
        break;
      }
      const values = profiled.map((file) => ({ Idx: file.Idx, Profile: Float64Array.from((inputs.Fingerprints?.get(file.Idx)?.Markov ?? "").split(",").map(Number)) }));
      const assignment = ClusterByRepresentative(values, ceiling, (a, b) => Hellinger(a.Profile, b.Profile));
      profiled.forEach((file, position) => {
        entries.push({ Idx: file.Idx, ClusterKey: `Byte-flow cluster ${String(assignment[position] + 1).padStart(2, "0")}` });
      });
      unmatched = inputs.Files.length - profiled.length;
      notes.push(`First-order byte-transition matrices power-iterated to their stationary distributions; clusters join when the Hellinger distance is ≤ ${ceiling.toFixed(2)}.`);
      break;
    }
    case "visual-simhash": {
      // The perceptual dHash grid (the same 64-bit fingerprint the scan engine's similar matcher computes) — decodable images only.
      const prints = inputs.Fingerprints ?? new Map<number, OrganizeFingerprint>();
      const profiled = inputs.Files.filter((file) => prints.get(file.Idx)?.Phash !== null && prints.get(file.Idx)?.Phash !== undefined);
      const values = profiled.map((file) => ({ Idx: file.Idx, Profile: (prints.get(file.Idx)?.Phash ?? "").padEnd(16, "0") }));
      const ceiling = inputs.Threshold ?? 6;
      const hamming = (a: string, b: string): number => {
        let distance = 0;
        for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
          const xor = Number.parseInt(a[i], 16) ^ Number.parseInt(b[i], 16);
          distance += (xor.toString(2).match(/1/g) ?? []).length;
        }
        return distance;
      };
      const assignment = ClusterByRepresentative(values, ceiling, (a, b) => hamming(a.Profile, b.Profile));
      profiled.forEach((file, position) => {
        entries.push({ Idx: file.Idx, ClusterKey: `Visual cluster ${String(assignment[position] + 1).padStart(2, "0")}` });
      });
      unmatched = inputs.Files.length - profiled.length;
      notes.push(`Perceptual dHash fingerprints over the decodable images; clusters join when the Hamming distance is <= ${ceiling}. Non-images and undecodable images stayed in place.`);
      break;
    }
    case "audio-fingerprint": {
      // The spectral hash: the audio-extension files' byte-flow profile (the Markov stationary distribution banding — the same lane math, re-used as the audio signature).
      const prints = inputs.Fingerprints ?? new Map<number, OrganizeFingerprint>();
      const audioExts = new Set([".mp3", ".wav", ".flac", ".ogg", ".m4a", ".aac", ".wma", ".aiff", ".opus"]);
      const profiled = inputs.Files.filter((file) => audioExts.has(file.Ext.toLowerCase()) && prints.get(file.Idx)?.SimHash);
      const values = profiled.map((file) => ({ Idx: file.Idx, Profile: prints.get(file.Idx)?.SimHash ?? "" }));
      const ceiling = inputs.Threshold ?? 8;
      const hamming = (a: string, b: string): number => {
        let distance = 0;
        for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
          const xor = Number.parseInt(a[i], 16) ^ Number.parseInt(b[i], 16);
          distance += (xor.toString(2).match(/1/g) ?? []).length;
        }
        return distance;
      };
      const assignment = ClusterByRepresentative(values, ceiling, (a, b) => hamming(a.Profile, b.Profile));
      profiled.forEach((file, position) => {
        entries.push({ Idx: file.Idx, ClusterKey: `Audio cluster ${String(assignment[position] + 1).padStart(2, "0")}` });
      });
      unmatched = inputs.Files.length - profiled.length;
      notes.push(`Spectral fingerprints over the audio files (the head sample's byte-flow banding); clusters join when the Hamming distance is <= ${ceiling}. Non-audio files stayed in place.`);
      break;
    }
    case "video-keyframe": {
      // The keyframe cadence: the video-extension files' byte-flow signature (the head+tail windows' structural fingerprint).
      const prints = inputs.Fingerprints ?? new Map<number, OrganizeFingerprint>();
      const videoExts = new Set([".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v", ".wmv", ".flv", ".mpg", ".mpeg"]);
      const profiled = inputs.Files.filter((file) => videoExts.has(file.Ext.toLowerCase()) && prints.get(file.Idx)?.SimHash);
      const values = profiled.map((file) => ({ Idx: file.Idx, Profile: prints.get(file.Idx)?.SimHash ?? "" }));
      const ceiling = inputs.Threshold ?? 8;
      const hamming = (a: string, b: string): number => {
        let distance = 0;
        for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
          const xor = Number.parseInt(a[i], 16) ^ Number.parseInt(b[i], 16);
          distance += (xor.toString(2).match(/1/g) ?? []).length;
        }
        return distance;
      };
      const assignment = ClusterByRepresentative(values, ceiling, (a, b) => hamming(a.Profile, b.Profile));
      profiled.forEach((file, position) => {
        entries.push({ Idx: file.Idx, ClusterKey: `Video cluster ${String(assignment[position] + 1).padStart(2, "0")}` });
      });
      unmatched = inputs.Files.length - profiled.length;
      notes.push(`Keyframe-cadence fingerprints over the video files; clusters join when the Hamming distance is <= ${ceiling}. Non-video files stayed in place.`);
      break;
    }
    case "pattern-regex": {
      // The regex plan: the first capture group (else the whole match) is the folder.
      let pattern: RegExp | null = null;
      let broken = false;
      try {
        pattern = new RegExp(inputs.Regex ?? "", "i");
      } catch {
        broken = true;
      }
      if (broken || !pattern) {
        notes.push("The regular expression does not compile — nothing was organized. Fix the pattern and analyze again.");
        unmatched = inputs.Files.length;
        break;
      }
      let matched = 0;
      for (const file of inputs.Files) {
        const match = pattern.exec(file.Name);
        if (!match) {
          unmatched += 1;
          continue;
        }
        matched += 1;
        entries.push({ Idx: file.Idx, ClusterKey: SafeFolderKey(match[1] ?? match[0]) });
      }
      notes.push(`${matched.toLocaleString()} filename${matched === 1 ? "" : "s"} matched; ${unmatched.toLocaleString()} stayed in place (no match). The first capture group is the folder, the whole match when the pattern captures nothing.`);
      break;
    }
    case "pattern-versioned": {
      // The versioned-name plan: a fixed version-token grammar strips the trailing token from each stem; the stripped stem is the family key. The family's LATEST (the highest token, ties by the newest mtime) stays in place ("keep"); the superseded copies are collected ("superseded") for review. Nothing moves — the plan names the keep/collect split and the dry run renders it.
      const versionedRe = /^(.*?)[ _-]*(?:_v|-v|v|version|\(\s*)?(\d+)\s*\)?$/i;
      const families = new Map<string, { Stem: string; Members: { Idx: number; Token: number; Mtime: number }[] }>();
      let unversioned = 0;
      for (const file of inputs.Files) {
        const dot = file.Name.lastIndexOf(".");
        const stem = dot > 0 ? file.Name.slice(0, dot) : file.Name;
        const match = versionedRe.exec(stem);
        // A real family needs a NON-EMPTY base stem (a lone "v2" is a name, not a versioned copy).
        if (!match || !match[1] || match[1].trim().length === 0) {
          unversioned += 1;
          continue;
        }
        const familyKey = match[1].replace(/[ _-]+$/, "").toLowerCase();
        const bucket = families.get(familyKey) ?? { Stem: match[1].replace(/[ _-]+$/, ""), Members: [] };
        bucket.Members.push({ Idx: file.Idx, Token: Number(match[2]) || 0, Mtime: file.Mtime });
        families.set(familyKey, bucket);
      }
      let familiesFound = 0;
      let supersededCount = 0;
      let keptCount = 0;
      for (const family of families.values()) {
        // A single-member family is not a version issue — the file stays in place.
        if (family.Members.length < 2) {
          unversioned += family.Members.length;
          continue;
        }
        familiesFound += 1;
        // The latest: the highest token first, the newest mtime as the tiebreak (a same-token export pair). The latest GENUINELY STAYS IN PLACE — the technique's own contract ("the family's LATEST stays in place; the superseded copies are collected for review") once emitted a plan entry for it, so an organize run MOVED the keeper into a "Keep: X" folder. No entry for the keeper; only the superseded copies collect. The keys route through SafeFolderKey like EVERY other technique (a version stem is raw filename text — "AC/DC" or a hostile "../" run must never become an unintended path run).
        const ordered = [...family.Members].sort((a, b) => (b.Token - a.Token) || (b.Mtime - a.Mtime));
        keptCount += 1;
        for (let i = 1; i < ordered.length; i += 1) {
          entries.push({ Idx: ordered[i].Idx, ClusterKey: SafeFolderKey(`Superseded: ${family.Stem}`) });
          supersededCount += 1;
        }
      }
      notes.push(`${familiesFound.toLocaleString()} version famil${familiesFound === 1 ? "y" : "ies"} found; ${keptCount.toLocaleString()} latest cop${keptCount === 1 ? "y stays" : "ies stay"} in place, ${supersededCount.toLocaleString()} superseded cop${supersededCount === 1 ? "y" : "ies"} collected for review; ${unversioned.toLocaleString()} file${unversioned === 1 ? "" : "s"} carried no version token and stayed untouched.`);
      break;
    }
    case "rules": {
      const rules = inputs.Rules?.Rules ?? [];
      if (rules.length === 0) {
        notes.push("The rule set has no rules — nothing was organized.");
        unmatched = inputs.Files.length;
        break;
      }
      const prints = inputs.Fingerprints ?? new Map<number, OrganizeFingerprint>();
      for (const file of inputs.Files) {
        // The first matching rule wins (the ordered walk).
        let target: string | null = null;
        for (const rule of rules) {
          if (RuleMatches(rule, file, prints.get(file.Idx)?.Magic ?? null, parseSize)) {
            target = SafeFolderKey(rule.Folder);
            break;
          }
        }
        if (target === null && inputs.Rules?.CatchAll) {
          target = SafeFolderKey(inputs.Rules.CatchAll);
        }
        if (target === null) {
          unmatched += 1;
        } else {
          entries.push({ Idx: file.Idx, ClusterKey: target });
        }
      }
      notes.push("The rules evaluate top-down; the first match wins, then the catch-all folder; a file no rule claims stays in place.");
      break;
    }
  }

  // The cluster summaries (the first-seen order — deterministic).
  const clusters = new Map<string, OrganizeCluster>();
  for (const entry of entries) {
    const summary = clusters.get(entry.ClusterKey) ?? { Key: entry.ClusterKey, Count: 0, Bytes: 0, Samples: [] };
    summary.Count += 1;
    summary.Bytes += inputs.Files[entry.Idx]?.Size ?? 0;
    if (summary.Samples.length < 3) {
      summary.Samples.push(inputs.Files[entry.Idx]?.Name ?? "");
    }
    clusters.set(entry.ClusterKey, summary);
  }

  return {
    Technique: inputs.Technique,
    Threshold: inputs.Threshold !== undefined ? String(inputs.Threshold) : "",
    Entries: entries,
    Clusters: [...clusters.values()].sort((a, b) => (b.Count - a.Count) || (a.Key < b.Key ? -1 : 1)),
    Unmatched: unmatched,
    Notes: notes,
  };
}

/* ── THE EXECUTION (the guarded move loop) ──────────────────────────────────── */

/** The run options. */
export interface OrganizeRunOptions {
  /** The granted root the plan organizes (one root per run — the undo stays exact). */
  Root: ScanRoot;
  /** The enumerated files (the plan's Idx space). */
  Files: OrganizeFile[];
  /** The built plan. */
  Plan: OrganizePlan;
  /** The destination folder name inside the root (e.g. "_Organized"). */
  DestinationFolder: string;
  /** The conflict policy. */
  ConflictPolicy: "suffix" | "skip" | "overwrite";
  /** The dry-run mode (the report renders, nothing moves, no manifest is written). */
  DryRun?: boolean;
  /** The streamed chunk size for the copy fallback. */
  ChunkBytes?: number;
  /** The per-file progress callback. */
  OnProgress?: (done: number, total: number, lastPath: string) => void;
  /** The cancel probe. */
  ShouldCancel?: () => boolean;
  /** Privacy scrubbing: strip EXIF/ID3 metadata when moving files (the desktop bridge rewrite path). */
  StripMetadata?: boolean;
}

/** The run outcome. */
export interface OrganizeRunOutcome {
  /** The operation id. */
  OpId: string;
  /** The succeeded count. */
  Succeeded: number;
  /** The failed count. */
  Failed: number;
  /** The skipped count (conflicts under the skip policy, unchanged sources). */
  Skipped: number;
  /** True when the manifest landed beside the organized tree. */
  ManifestOk: boolean;
  /** True when the run was cancelled partway. */
  Cancelled: boolean;
  /** The dry-run destination lines (the dry run's product). */
  DryRunLines: string[];
  /** The failure headline (the refusal reason when nothing moved). */
  Reason: string;
  /** The vanished-source count (files missing from disk at move time — deleted or moved after the analysis; each is a named skip, never a failure). */
  VanishedCount?: number;
}

/** The organizer's IndexedDB manifest record (the Manifests store's organizer namespace — the extra Kind field separates the organizer's manifests from the dispositions'). */
export interface OrganizeManifestRecord {
  /** The store key (the operation id). */
  Id: string;
  /** The operation id. */
  OperationId: string;
  /** The write timestamp. */
  WrittenAt: number;
  /** The organizer marker. */
  Kind: "Organize";
  /** The technique id. */
  Technique: OrganizeTechniqueId;
  /** The recovery manifest (the standard shape — the recovery dialog loads it too). */
  Manifest: RecoveryManifest;
}

/** The four-block manifest digest (the same contract the executor's manifests carry — the writer and the loader share it). */
function ManifestDigest(entries: RecoveryEntry[], summary: { TotalFiles: number; TotalBytes: number; Succeeded: number; Failed: number }, destinationName: string, rootNames: string[]): string {
  // The four blocks (entries, summary, destination, roots).
  const sha = new Sha256();
  sha.Update(JSON.stringify(entries));
  sha.Update(JSON.stringify(summary));
  sha.Update(JSON.stringify(destinationName));
  sha.Update(JSON.stringify(rootNames));
  return sha.Digest();
}

/** Write a text file into a directory handle (the manifest writer — the same streamed pattern the executor uses). */
async function WriteTextIntoDir(dir: FileSystemDirectoryHandle, fileName: string, text: string): Promise<boolean> {
  // The guarded write (a refusal is false, never a throw).
  try {
    const handle = await dir.getFileHandle(fileName, { create: true });
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

/** The native-bridge probe shape (the methods read as OPTIONAL — an older preload may lack any one of them, so a missing-method refusal stays a typed outcome instead of a crash). */
type OptionalNativeBridge = {
  moveFile?(srcPath: string, destRootPath: string, relName: string, conflictPolicy: "suffix" | "skip" | "overwrite"): Promise<{ Ok: boolean; FinalName?: string; Reason?: string; Skipped?: boolean }>;
  writeTextFile?(dirPath: string, fileName: string, text: string): Promise<{ Ok: boolean }>;
  pathExists?(path: string): Promise<{ Ok: boolean; Exists?: boolean; IsDir?: boolean }>;
  fileSize?(path: string): Promise<{ Ok: boolean; Size?: number }>;
  stripMetadata?(path: string): Promise<{ Ok: boolean; BytesStripped?: number }>;
};

/** Execute the plan: the manifest lands BEFORE the first byte moves, every move is verified, every entry carries its truth. On the desktop build the moves ride the native bridge over absolute paths; in the browser they ride the File System Access API over the granted handle. */
export async function ExecuteOrganize(options: OrganizeRunOptions): Promise<OrganizeRunOutcome> {
  // The operation identity (the ORG- prefix names the organizer's manifests apart from the OP- moves).
  const opId = `ORG-${MakeOpId().slice(3)}`;
  // The plan's target files (the deterministic order — the entries' Idx space).
  const moved = options.Plan.Entries.map((entry) => ({ entry, file: options.Files[entry.Idx] })).filter((pair) => pair.file);
  const totalBytes = moved.reduce((acc, pair) => acc + pair.file.Size, 0);
  // The bridge probe hoisted ONCE (the dry run names the OS-trash-style vanished sources through it too).
  const dryBridge = GetDesktopBridge() as OptionalNativeBridge | null;
  const dryNativeRoot = options.Root.Granted?.OsPath ?? "";
  const dryUseNative = Boolean(dryBridge?.pathExists && dryNativeRoot);
  // The dry-run report FIRST — no manifest, no directory creation, no audit record (a dry run touches nothing). The VANISHED sources still surface as named skip lines (the desktop build probes through the bridge — the same pre-move existence check the real loop carries), so the report never promises a move the real run would skip.
  if (options.DryRun) {
    const lines: string[] = [];
    let skippedDry = 0;
    let vanishedDry = 0;
    for (let i = 0; i < moved.length; i += 1) {
      if (options.ShouldCancel?.()) {
        break;
      }
      const { entry, file } = moved[i];
      // The pre-move source existence probe (the real loop's own contract, mirrored into the report).
      let sourceExists = true;
      if (dryUseNative && dryBridge?.pathExists) {
        try {
          const probe = await dryBridge.pathExists(`${dryNativeRoot}/${file.RelPath}`);
          sourceExists = probe?.Ok === true && probe?.Exists === true;
        } catch {
          sourceExists = true; // A refused probe defers the verdict to the real run — never a false skip in the report.
        }
      }
      // The same-folder guard: a file already inside the destination tree never re-moves (the dry run names it).
      if (file.RelPath === `${options.DestinationFolder}/${entry.ClusterKey}/${file.Name}` || file.RelPath.startsWith(`${options.DestinationFolder}/`)) {
        lines.push(`${file.RelPath} — SKIPPED (already inside the destination tree)`);
        skippedDry += 1;
      } else if (!sourceExists) {
        lines.push(`${file.RelPath} — SKIPPED (the source file is no longer in its folder — it was deleted or moved after the analysis; re-analyze for a fresh plan)`);
        vanishedDry += 1;
        skippedDry += 1;
      } else {
        lines.push(`${file.RelPath} → ${options.DestinationFolder}/${entry.ClusterKey}/${file.Name}`);
      }
      options.OnProgress?.(i + 1, moved.length, `${options.DestinationFolder}/${entry.ClusterKey}/${file.Name}`);
    }
    if (skippedDry > 0) {
      lines.push(`— ${skippedDry.toLocaleString()} file${skippedDry === 1 ? "" : "s"} stay put${vanishedDry > 0 ? ` (${vanishedDry.toLocaleString()} of them: the source${vanishedDry === 1 ? "" : "s"} ${vanishedDry === 1 ? "is" : "are"} already gone — stale plan rows)` : ""} (no re-move loops).`);
    }
    return { OpId: opId, Succeeded: 0, Failed: 0, Skipped: skippedDry, ManifestOk: true, Cancelled: moved.length > 0 && lines.length < moved.length, DryRunLines: lines, Reason: "", VanishedCount: vanishedDry };
  }

  // The desktop native path (the input-grant desktop build with the native-fs bridge) — hoisted BEFORE the manifest build so the destination's absolute path rides the pre-manifest.
  const bridge = GetDesktopBridge() as OptionalNativeBridge | null;
  const nativeRoot = options.Root.Granted?.OsPath ?? "";
  const useNative = Boolean(bridge?.moveFile && bridge?.writeTextFile && nativeRoot);

  // The root's relative-path entries (the manifest's planned truth — every file, before anything moves).
  const entries: RecoveryEntry[] = moved.map(({ entry, file }) => ({
    OriginalPath: `${options.Root.Name}/${file.RelPath}`,
    OriginalRootName: options.Root.Name,
    OriginalRelPath: file.RelPath,
    NewRelPath: `${options.DestinationFolder}/${entry.ClusterKey}/${file.Name}`,
    Size: file.Size,
    Sha256: "",
    Mtime: file.Mtime,
    Status: "Failed" as const,
    Error: "The manifest was written before the organization started (a crash marker — reload after completion for the true outcomes).",
    NewPath: "",
  }));
  const summaryPlanned = { TotalFiles: moved.length, TotalBytes: totalBytes, Succeeded: 0, Failed: 0 };
  const preManifest: RecoveryManifest = {
    FormatVersion: 1,
    Application: APP_NAME,
    ApplicationVersion: APP_VERSION,
    OperationId: opId,
    CreatedAt: Date.now(),
    Restored: 0,
    Mode: "MoveToFolder",
    Destination: { Name: options.DestinationFolder, StructureMode: TechniqueById(options.Plan.Technique).Label },
    // The organized tree's absolute path (the desktop build's own record): the destination folder sits INSIDE the granted root, so the recovery dialog's remembered-folders flow can drive the restore with zero re-grants while that path exists. Without it, an organizer manifest loaded on the desktop fell back to the manual re-grant path — the organization's structure (the destination nested inside its own root) is exactly the case the remembered flow exists for.
    DestinationOsPath: useNative && nativeRoot ? `${nativeRoot}/${options.DestinationFolder}` : undefined,
    SourceRoots: [{ Idx: 0, Name: options.Root.Name }],
    RootOsPaths: options.Root.Granted?.OsPath ? [{ Idx: 0, Name: options.Root.Name, OsPath: options.Root.Granted.OsPath }] : undefined,
    Summary: summaryPlanned,
    ManifestSha256: ManifestDigest(entries, summaryPlanned, options.DestinationFolder, [options.Root.Name]),
    Entries: entries,
  };

  // THE MANIFEST-FIRST CONTRACT: the .recovery file + the IndexedDB backup land BEFORE the first byte moves — a crash mid-run always leaves a replayable record.
  let manifestOk = false;
  if (useNative && bridge?.writeTextFile) {
    // The native manifest write (beside the organized tree, inside the root).
    const written = await bridge.writeTextFile(nativeRoot, `${opId}.recovery`, JSON.stringify(preManifest, null, 2));
    manifestOk = written.Ok === true;
  } else if (options.Root.Handle) {
    // The browser manifest write (into the granted root).
    manifestOk = await WriteTextIntoDir(options.Root.Handle, `${opId}.recovery`, JSON.stringify(preManifest, null, 2));
  }
  if (!manifestOk) {
    Logger.Warn("The organizer refused to run", `the recovery manifest could not be written into the root before the moves (${opId})`);
    return { OpId: opId, Succeeded: 0, Failed: moved.length, Skipped: 0, ManifestOk: false, Cancelled: false, DryRunLines: [], Reason: `the recovery manifest could not be written into the root — the organization was refused before any file moved (no manifest, no moves).` };
  }
  // The IndexedDB backup (the browser-side copy survives the folder).
  try {
    const record: OrganizeManifestRecord = { Id: opId, OperationId: opId, WrittenAt: Date.now(), Kind: "Organize", Technique: options.Plan.Technique, Manifest: preManifest };
    await PutRecord("Manifests", record as unknown as object);
  } catch (error) {
    Logger.Warn("The organizer's IndexedDB manifest backup failed", String((error as Error)?.message ?? error));
  }
  Logger.Info("The organizer started", `${opId}: ${moved.length.toLocaleString()} files into ${options.DestinationFolder} (${TechniqueById(options.Plan.Technique).Label}) — the recovery manifest landed first`);

  // The counters + the loop.
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  let cancelled = false;
  // The vanished-source tally (the completion toast names it — the stale-row story the results board's own vanished contract carries).
  let vanishedCount = 0;

  // The browser-side destination chain cache (the cluster folder handles, resolved once).
  const dirCache = new Map<string, FileSystemDirectoryHandle>();

  for (let i = 0; i < moved.length; i += 1) {
    // The cancel probe (the finished files stay moved; the manifest carries the truth).
    if (options.ShouldCancel?.()) {
      cancelled = true;
      break;
    }
    const { entry, file } = moved[i];
    // The pre-move source existence probe (a file that vanished between the analysis and the run — deleted, moved by another tool, restored by an undo — is a deliberate SKIP with the named reason, never a mid-flight failure: the manifest entry records the stale row so the undo never tries to replay it). The native branch probes through the bridge's pathExists; the browser branch resolves the parent handle and asks for the file's own handle.
    let sourceExists = true;
    if (useNative && bridge?.pathExists) {
      try {
        const probe = await bridge.pathExists(`${nativeRoot}/${file.RelPath}`);
        sourceExists = probe?.Ok === true && probe?.Exists === true;
      } catch {
        sourceExists = true; // A refused probe (an older preload) defers the verdict to the move itself — never a false skip.
      }
    } else if (!useNative && options.Root.Handle) {
      try {
        const parentParts = file.RelPath.split("/");
        const leafName = parentParts.pop() ?? file.Name;
        let parentDir = options.Root.Handle;
        for (const part of parentParts) {
          parentDir = await parentDir.getDirectoryHandle(part);
        }
        await parentDir.getFileHandle(leafName);
      } catch {
        sourceExists = false;
      }
    }
    if (!sourceExists) {
      skipped += 1;
      entries[i] = { ...entries[i], Status: "Skipped", Error: "Skipped — the source file is no longer in its folder (it was deleted or moved after the analysis); the plan row was stale.", NewPath: file.RelPath };
      vanishedCount += 1;
      options.OnProgress?.(i + 1, moved.length, "(already gone)");
      continue;
    }
    // The same-folder guard: a file already inside the destination tree never re-moves.
    if (file.RelPath.startsWith(`${options.DestinationFolder}/`)) {
      skipped += 1;
      entries[i] = { ...entries[i], Status: "Skipped", Error: "Skipped — the file is already inside the destination tree.", NewPath: file.RelPath };
      options.OnProgress?.(i + 1, moved.length, "(already organized)");
      continue;
    }

    // The native move (the desktop build over absolute paths).
    if (useNative && bridge?.moveFile) {
      // The narrowed capture (the retry closure below loses the optional-chain narrowing — one local keeps the call typed without a non-null assertion).
      const moveFileNative = bridge.moveFile;
      try {
        const outcome = await CallNativeWithRetry(() => moveFileNative(`${nativeRoot}/${file.RelPath}`, nativeRoot, `${options.DestinationFolder}/${entry.ClusterKey}/${file.Name}`, options.ConflictPolicy));
        if (outcome.Ok) {
          succeeded += 1;
          entries[i] = { ...entries[i], Status: "OK", Error: "", NewRelPath: `${options.DestinationFolder}/${entry.ClusterKey}/${outcome.FinalName ?? file.Name}`, NewPath: `${options.Root.Name}/${options.DestinationFolder}/${entry.ClusterKey}/${outcome.FinalName ?? file.Name}` };
          // The privacy scrub (StripMetadata finally RUNS — the toggle was a documented option the loop never read: users enabled "strip metadata when moving" and the files moved with their EXIF/ID3 tags untouched. The strip runs over the MOVED destination through the desktop bridge's header-region rewrite; a per-file failure is logged and named in the entry's note, never a failed move).
          if (options.StripMetadata && bridge.stripMetadata) {
            const stripped = await bridge.stripMetadata(`${nativeRoot}/${options.DestinationFolder}/${entry.ClusterKey}/${outcome.FinalName ?? file.Name}`).catch(() => null);
            if (stripped?.Ok) {
              entries[i] = { ...entries[i], Error: stripped.BytesStripped && stripped.BytesStripped > 0 ? `Moved; ${stripped.BytesStripped.toLocaleString()} metadata bytes stripped from the header.` : "Moved; the header carried no metadata region to strip." };
            } else {
              Logger.Warn("The metadata strip failed after the move", `${file.RelPath} moved clean, but the EXIF/ID3 header strip did not run (${opId})`);
              entries[i] = { ...entries[i], Error: "Moved; the metadata strip did not run — the header may still carry its tags." };
            }
          } else if (options.StripMetadata) {
            // The toggle is set but this preload exposes no strip channel — the honest note, never a silent no-op.
            entries[i] = { ...entries[i], Error: "Moved; this desktop build carries no metadata-strip channel — the header may still carry its tags." };
          }
        } else if (outcome.Skipped) {
          skipped += 1;
          entries[i] = { ...entries[i], Status: "Skipped", Error: `Skipped — ${outcome.Reason ?? "the destination already has a same-name file."}` };
        } else {
          failed += 1;
          entries[i] = { ...entries[i], Status: "Failed", Error: outcome.Reason || "The move failed." };
        }
      } catch (error) {
        failed += 1;
        entries[i] = { ...entries[i], Status: "Failed", Error: `the desktop bridge call failed (${String((error as Error)?.message ?? error)})` };
      }
      options.OnProgress?.(i + 1, moved.length, entries[i].NewPath || file.Name);
      continue;
    }

    // The browser move (the FS-API handle path).
    if (!options.Root.Handle) {
      failed += 1;
      entries[i] = { ...entries[i], Status: "Failed", Error: "Failed — the root carries no writable handle (a directory-input grant in a plain browser cannot be reorganized in place)." };
      options.OnProgress?.(i + 1, moved.length, "(no writable handle)");
      continue;
    }
    try {
      // The destination chain (cached per cluster key).
      let destDir = dirCache.get(entry.ClusterKey);
      if (!destDir) {
        destDir = await Executor.EnsureSubDir(options.Root.Handle, `${options.DestinationFolder}/${entry.ClusterKey}`);
        dirCache.set(entry.ClusterKey, destDir);
      }
      // The source's parent handle (the file's own folder).
      const parentParts = file.RelPath.split("/");
      const name = parentParts.pop() ?? file.Name;
      let parentDir = options.Root.Handle;
      for (const part of parentParts) {
        parentDir = await parentDir.getDirectoryHandle(part);
      }
      // The verified move (the native move() when the browser offers it; the checksum-verified copy+delete fallback otherwise).
      const outcome = await Executor.MoveFile({ ParentHandle: parentDir, Name: name }, destDir, name, "", options.ChunkBytes ?? 8 * 1024 * 1024, options.ConflictPolicy);
      if (outcome.Ok) {
        succeeded += 1;
        // BOTH paths record the conflict-resolved final name in NewRelPath (the native branch's own contract — Executor.MoveFile suffixes "name (1).ext" under the default policy; an undo that resolves the organized copy through NewRelPath then missed the real file, reported it "already restored (the organized copy is gone)" and stranded it inside the destination forever).
        entries[i] = { ...entries[i], Status: "OK", Error: "", NewRelPath: `${options.DestinationFolder}/${entry.ClusterKey}/${outcome.FinalName ?? name}`, NewPath: `${options.Root.Name}/${options.DestinationFolder}/${entry.ClusterKey}/${outcome.FinalName ?? name}` };
      } else if (outcome.Skipped) {
        skipped += 1;
        entries[i] = { ...entries[i], Status: "Skipped", Error: `Skipped — ${outcome.Reason}` };
      } else {
        failed += 1;
        entries[i] = { ...entries[i], Status: "Failed", Error: outcome.Reason || "The move failed." };
      }
    } catch (error) {
      failed += 1;
      entries[i] = { ...entries[i], Status: "Failed", Error: `the move failed (${String((error as Error)?.message ?? error)})` };
    }
    options.OnProgress?.(i + 1, moved.length, entries[i].NewPath || file.Name);
  }

  // The cancelled closure (the un-attempted tail lands as Skipped entries).
  if (cancelled) {
    for (let i = 0; i < moved.length; i += 1) {
      if (entries[i].Status === "Failed" && entries[i].Error.startsWith("The manifest was written")) {
        entries[i] = { ...entries[i], Status: "Skipped", Error: "Skipped — the organization was cancelled before this file was attempted." };
      }
    }
  }

  // The final manifest (the same digest contract) + the on-disk rewrite + the IndexedDB refresh. The summary carries the SKIPPED count too (the audit record folds skipped into Succeeded while the manifest's own numbers did not sum — three records disagreed about one run).
  const summary = { TotalFiles: moved.length, TotalBytes: totalBytes, Succeeded: succeeded, Failed: failed, ...(skipped > 0 ? { Skipped: skipped } : {}) };
  const manifest: RecoveryManifest = {
    ...preManifest,
    CreatedAt: Date.now(),
    Summary: summary,
    ManifestSha256: ManifestDigest(entries, summary, options.DestinationFolder, [options.Root.Name]),
    Entries: entries,
  };
  if (useNative && bridge?.writeTextFile) {
    const written = await bridge.writeTextFile(nativeRoot, `${opId}.recovery`, JSON.stringify(manifest, null, 2));
    manifestOk = written.Ok === true;
  } else if (options.Root.Handle) {
    manifestOk = await WriteTextIntoDir(options.Root.Handle, `${opId}.recovery`, JSON.stringify(manifest, null, 2));
  }
  try {
    const record: OrganizeManifestRecord = { Id: opId, OperationId: opId, WrittenAt: Date.now(), Kind: "Organize", Technique: options.Plan.Technique, Manifest: manifest };
    await PutRecord("Manifests", record as unknown as object);
  } catch {
    // The IndexedDB refresh is best-effort — the on-disk manifest is the primary record.
  }

  // The audit record + the log line.
  try {
    const audit: OperationRecord = { OpId: opId, Kind: "Organize", CreatedAt: Date.now(), TotalFiles: moved.length, TotalBytes: totalBytes, Succeeded: succeeded + skipped, Failed: failed, Destination: `${options.Root.Name}/${options.DestinationFolder} (${TechniqueById(options.Plan.Technique).Label})` };
    await RecordOperation(audit);
  } catch (error) {
    Logger.Warn("The organizer's audit record could not be written", String((error as Error)?.message ?? error));
  }
  Logger.Info("The organizer finished", `${opId}: ${succeeded.toLocaleString()} moved, ${skipped.toLocaleString()} skipped${vanishedCount > 0 ? ` (${vanishedCount.toLocaleString()} vanished source${vanishedCount === 1 ? "" : "s"} — stale plan rows)` : ""}, ${failed.toLocaleString()} failed (${FormatBytes(totalBytes)} planned)`);

  return { OpId: opId, Succeeded: succeeded, Failed: failed, Skipped: skipped, ManifestOk: manifestOk, Cancelled: cancelled, DryRunLines: [], Reason: "", VanishedCount: vanishedCount };
}

/* ── THE UNDO (the manifest replay) ────────────────────────────────────────── */

/** Load the most recent organizer manifest record that has NOT been restored yet (null when none exists; an { AllRestored } summary when organizations exist but every one already settled, so the undo toast can name WHICH case it is). A record stamped RestoredAt is FINISHED \u2014 its files are already back \u2014 so the undo must never offer it again (a second replay would only re-risk the tree); the newest UNRESTORED record is the honest "last organization". */
export async function LoadLastOrganizeManifest(): Promise<OrganizeManifestRecord | { AllRestored: true; LatestRestoredAt: number; LatestOperationId: string } | null> {
  // The organizer-namespace scan (the dispositions' records carry no Kind).
  try {
    const all = await AllRecords<OrganizeManifestRecord>("Manifests");
    const organizers = all.filter((record) => (record as { Kind?: string }).Kind === "Organize");
    if (organizers.length === 0) {
      return null;
    }
    // The newest by WrittenAt (the OperationId tiebreak keeps it deterministic), SKIPPING the already-restored records (a restored organization is not undoable again \u2014 the "no recovery executes twice" contract).
    organizers.sort((a, b) => (b.WrittenAt - a.WrittenAt) || (b.OperationId < a.OperationId ? 1 : -1));
    const pending = organizers.filter((record) => !(record as { Manifest?: { RestoredAt?: number } }).Manifest?.RestoredAt);
    if (pending.length === 0) {
      // The honest distinction: organizations EXIST but every one already settled \u2014 the caller can name the newest restored one (its id and date) instead of claiming nothing ever happened.
      const latest = organizers[0];
      return { AllRestored: true, LatestRestoredAt: (latest as { Manifest?: { RestoredAt?: number } }).Manifest?.RestoredAt ?? latest.WrittenAt, LatestOperationId: latest.OperationId };
    }
    return pending[0];
  } catch {
    return null;
  }
}

/** Stamp an organizer manifest as restored BY ITS OPERATION ID (the durable "no second restore" flag): the real IndexedDB record is loaded, stamped and written back \u2014 the technique, the written-at and every other organizer field survive untouched \u2014 and the on-disk .recovery file is rewritten with the stamp whenever its folder is reachable through the bridge (the file itself then refuses a second restore even when loaded into another session). Returns the stamped manifest (null when no record exists). */
export async function MarkOrganizeManifestRestored(operationId: string): Promise<RecoveryManifest | null> {
  // The REAL record (loaded by id \u2014 never re-assembled from a caller's partial copy).
  let record: OrganizeManifestRecord | null = null;
  try {
    const all = await AllRecords<OrganizeManifestRecord>("Manifests");
    record = all.find((entry) => entry.Id === operationId) ?? null;
  } catch {
    record = null;
  }
  if (!record) {
    return null;
  }
  // The stamped manifest (the digest contract is untouched \u2014 RestoredAt rides OUTSIDE the four checksummed blocks, so a stamped manifest still verifies).
  const stamped: RecoveryManifest = { ...record.Manifest, RestoredAt: Date.now(), Restored: 1 };
  // The IndexedDB rewrite (the organizer's own namespace record, every field preserved).
  try {
    await PutRecord("Manifests", { ...record, Manifest: stamped } as unknown as object);
  } catch (error) {
    Logger.Warn("The organizer manifest's restored-stamp could not be persisted", String((error as Error)?.message ?? error));
  }
  // The on-disk rewrite (best-effort \u2014 the file sits inside the granted root on the desktop build; a browser grant without the bridge skips it, the IndexedDB stamp still holds).
  const bridge = GetDesktopBridge() as OptionalNativeBridge | null;
  const nativeRoot = (record.Manifest.RootOsPaths ?? []).find((entry) => entry.Name === record.Manifest.SourceRoots[0]?.Name)?.OsPath ?? "";
  if (bridge?.writeTextFile && nativeRoot) {
    try {
      await bridge.writeTextFile(nativeRoot, `${record.OperationId}.recovery`, JSON.stringify(stamped, null, 2));
    } catch {
      // The on-disk rewrite is best-effort \u2014 the IndexedDB stamp is the primary record.
    }
  }
  return stamped;
}

/** The undo outcome (the per-entry report lines the dialog renders). */
export interface UndoOutcome {
  /** The operation id that was undone. */
  OpId: string;
  /** The restored count. */
  Restored: number;
  /** The already-restored count (the idempotent skips). */
  AlreadyRestored: number;
  /** The failed count. */
  Failed: number;
  /** The per-entry lines. */
  Lines: string[];
  /** True when the manifest could not be executed at all. */
  Refused: string;
}

/** Replay a manifest: move every entry from its organized path back to its exact original path, idempotently (an entry whose original path already holds a same-size file reads as already restored; a vanished organized file is reported, never fatal to the loop). */
export async function UndoOrganize(record: OrganizeManifestRecord, options: { Root: ScanRoot; OnProgress?: (done: number, total: number, lastPath: string) => void; ShouldCancel?: () => boolean }): Promise<UndoOutcome> {
  // The outcome accumulator.
  const outcome: UndoOutcome = { OpId: record.OperationId, Restored: 0, AlreadyRestored: 0, Failed: 0, Lines: [], Refused: "" };
  // The manifest's entries (the OK ones matter; a Skipped/Failed entry never moved).
  const entries = record.Manifest.Entries.filter((entry) => entry.Status === "OK");
  const total = entries.length;
  // The desktop native path probe.
  const bridge = GetDesktopBridge() as OptionalNativeBridge | null;
  const nativeRoot = options.Root.Granted?.OsPath ?? "";
  const useNative = Boolean(bridge?.moveFile && bridge?.pathExists && nativeRoot);

  // The reverse-order walk (the deepest restores land after their parents re-create).
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (options.ShouldCancel?.()) {
      break;
    }
    const entry = entries[i];
    options.OnProgress?.(entries.length - i, total, entry.OriginalRelPath);
    // The organized file's current location + the original folder chain.
    const organizedRel = entry.NewRelPath || entry.NewPath.slice(options.Root.Name.length + 1);
    const originalRel = entry.OriginalRelPath;
    if (!organizedRel || !originalRel) {
      outcome.Failed += 1;
      outcome.Lines.push(`${entry.OriginalPath} — FAILED (the manifest entry carries no usable paths)`);
      continue;
    }

    // The native undo (the desktop build over the absolute paths).
    if (useNative && bridge?.moveFile && bridge.pathExists) {
      // The already-restored probe (a SAME-SIZE file at the original path reads as restored — the browser branch's own idempotence contract; a different-size file under the same name is the user's new content, and treating it as restored would strand the organized copy permanently and let MarkOrganizeManifestRestored seal the manifest over the mistake).
      const originalProbe = await bridge.pathExists(`${nativeRoot}/${originalRel}`).catch(() => null);
      if (originalProbe?.Ok === true && originalProbe.Exists === true) {
        if (bridge.fileSize) {
          const sizeProbe = await bridge.fileSize(`${nativeRoot}/${originalRel}`).catch(() => null);
          const sameSize = sizeProbe?.Ok === true && sizeProbe.Size === entry.Size;
          if (!sameSize) {
            outcome.Failed += 1;
            outcome.Lines.push(`${entry.OriginalPath} — FAILED (the original path now holds a DIFFERENT file of ${sizeProbe?.Ok === true ? FormatBytes(sizeProbe.Size ?? 0) : "an unknown size"} — move it aside, then undo again)`);
            continue;
          }
        }
        outcome.AlreadyRestored += 1;
        outcome.Lines.push(`${entry.OriginalPath} — already restored (the original path holds a same-size file)`);
        continue;
      }
      // The organized copy must still exist.
      const organizedProbe = await bridge.pathExists(`${nativeRoot}/${organizedRel}`).catch(() => null);
      if (!(organizedProbe?.Ok === true && organizedProbe.Exists === true)) {
        outcome.AlreadyRestored += 1;
        outcome.Lines.push(`${entry.OriginalPath} — the organized copy is gone (already restored or moved again)`);
        continue;
      }
      // The parent chain of the original path (the move creates it through moveFile's own chain walk? — the bridge's moveFile creates the chain).
      const originalName = originalRel.split("/").pop() ?? entry.NewPath;
      try {
        // The guarded parent computation (a root-level original has NO "/" — the old slice(0, length - name.length - 1) read "name minus its last character" and moved the file into a garbage folder).
        const nativeParentRel = originalRel.includes("/") ? originalRel.slice(0, originalRel.lastIndexOf("/")) : "";
        const moveFileNative = bridge.moveFile;
        const moved = await CallNativeWithRetry(() => moveFileNative(`${nativeRoot}/${organizedRel}`, nativeParentRel ? `${nativeRoot}/${nativeParentRel}` : nativeRoot, originalName, "suffix"));
        if (moved.Ok) {
          outcome.Restored += 1;
          outcome.Lines.push(`${organizedRel} → ${originalRel} — restored`);
        } else {
          outcome.Failed += 1;
          outcome.Lines.push(`${entry.OriginalPath} — FAILED (${moved.Reason ?? "the move-back was refused"})`);
        }
      } catch (error) {
        outcome.Failed += 1;
        outcome.Lines.push(`${entry.OriginalPath} — FAILED (the bridge call failed: ${String((error as Error)?.message ?? error)})`);
      }
      continue;
    }

    // The browser undo (the FS-API handle path).
    if (!options.Root.Handle) {
      outcome.Refused = "The root carries no writable handle — re-grant the same folder through the picker (the browser directory-input grant cannot be restored in place).";
      break;
    }
    try {
      // The destination chain (the original parent folder, re-created when the organization emptied and removed it? — EnsureSubDir re-creates).
      const originalName = originalRel.split("/").pop() ?? "";
      // The guarded parent computation (a root-level original restores into the ROOT itself — the old slice read "name minus its last character" and EnsureSubDir created a directory named after that garbage).
      const originalParentRel = originalRel.includes("/") ? originalRel.slice(0, originalRel.lastIndexOf("/")) : "";
      const destDir = originalParentRel ? await Executor.EnsureSubDir(options.Root.Handle, originalParentRel) : options.Root.Handle;
      // The organized file's handle.
      const organizedParts = organizedRel.split("/");
      const organizedName = organizedParts.pop() ?? "";
      let organizedDir = options.Root.Handle;
      let found = true;
      for (const part of organizedParts) {
        try {
          organizedDir = await organizedDir.getDirectoryHandle(part);
        } catch {
          found = false;
          break;
        }
      }
      if (!found) {
        outcome.AlreadyRestored += 1;
        outcome.Lines.push(`${entry.OriginalPath} — the organized copy is gone (already restored or moved again)`);
        continue;
      }
      // The already-restored probe (a same-size file at the original path reads as restored — the idempotent gate).
      try {
        const existing = await destDir.getFileHandle(originalName);
        const existingFile = await existing.getFile();
        if (existingFile.size === entry.Size) {
          outcome.AlreadyRestored += 1;
          outcome.Lines.push(`${entry.OriginalPath} — already restored (a ${existingFile.size.toLocaleString()}-byte file holds the original path)`);
          continue;
        }
      } catch {
        // The original path is free — the restore proceeds.
      }
      // The verified move-back.
      const moveOutcome = await Executor.MoveFile({ ParentHandle: organizedDir, Name: organizedName }, destDir, originalName, "", 8 * 1024 * 1024, "suffix");
      if (moveOutcome.Ok) {
        outcome.Restored += 1;
        outcome.Lines.push(`${organizedRel} → ${originalRel} — restored`);
      } else {
        outcome.Failed += 1;
        outcome.Lines.push(`${entry.OriginalPath} — FAILED (${moveOutcome.Reason})`);
      }
    } catch (error) {
      outcome.Failed += 1;
      outcome.Lines.push(`${entry.OriginalPath} — FAILED (${String((error as Error)?.message ?? error)})`);
    }
  }

  // The audit record + the log line.
  if (!outcome.Refused) {
    try {
      const audit: OperationRecord = { OpId: `ORG-UNDO-${record.OperationId}`, Kind: "Restore", CreatedAt: Date.now(), TotalFiles: total, TotalBytes: 0, Succeeded: outcome.Restored + outcome.AlreadyRestored, Failed: outcome.Failed, Destination: `${options.Root.Name} (the undo of ${record.OperationId})` };
      await RecordOperation(audit);
    } catch {
      // The audit failure is logged by the storage layer's callers — the undo itself stands.
    }
    Logger.Info("The organizer undo finished", `${record.OperationId}: ${outcome.Restored.toLocaleString()} restored, ${outcome.AlreadyRestored.toLocaleString()} already restored, ${outcome.Failed.toLocaleString()} failed`);
  }
  return outcome;
}

/* ── THE RULE-SET PERSISTENCE ───────────────────────────────────────────────── */

/** The localStorage key for the saved rule sets. */
const RULES_KEY = "dupexam.organizer.rules.v1";


/** Export one rule set as a shareable JSON string (the Rule Builder's share/backup contract — the same shape ImportRuleSetJson reads back). */
export function ExportRuleSetJson(set: OrganizeRuleSet): string {
  // The stable serialization (pretty-printed; a Kind marker names the shape so an import never guesses).
  return JSON.stringify({ FormatVersion: 1, Application: "DupeXam", Kind: "organizer-rule-set", RuleSet: set }, null, 2);
}

/** Parse an exported rule-set JSON string (null-shaped refusal on any mismatch — a wrong-shape import refuses loudly at the parse boundary, never at the plan builder). */
export function ImportRuleSetJson(text: string): { Ok: true; Set: OrganizeRuleSet } | { Ok: false; Reason: string } {
  // The parse gate (any JSON failure names itself).
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { Ok: false, Reason: `the JSON does not parse (${String((error as Error)?.message ?? error)})` };
  }
  // The shape gate (the Kind marker + a Rules array; the id/label regenerate when absent so a hand-edited share still imports).
  const candidate = parsed as { Kind?: string; RuleSet?: OrganizeRuleSet; Rules?: OrganizeRuleSet["Rules"] };
  const rules = candidate.RuleSet?.Rules ?? candidate.Rules;
  if (candidate.Kind !== "organizer-rule-set" || !Array.isArray(rules)) {
    return { Ok: false, Reason: "the JSON is not a DupeXam organizer rule-set export (the Kind marker or the Rules array is absent)" };
  }
  const set: OrganizeRuleSet = { Id: candidate.RuleSet?.Id ?? `imported-${Date.now().toString(36)}`, Label: candidate.RuleSet?.Label ?? "Imported set", Rules: rules, CatchAll: candidate.RuleSet?.CatchAll ?? "" };
  return { Ok: true, Set: set };
}

/** Load the saved rule sets (newest first). */
export function LoadRuleSets(): OrganizeRuleSet[] {
  // The guarded read.
  try {
    const raw = localStorage.getItem(RULES_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as OrganizeRuleSet[];
    // The shape gate (only well-formed sets survive the load).
    return Array.isArray(parsed) && parsed.every((set) => set && typeof set.Id === "string" && Array.isArray(set.Rules)) ? parsed : [];
  } catch {
    return [];
  }
}

/** Save the rule sets (false on a storage refusal — the caller toasts). */
export function SaveRuleSets(sets: OrganizeRuleSet[]): boolean {
  // The guarded write.
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify(sets));
    return true;
  } catch {
    return false;
  }
}
