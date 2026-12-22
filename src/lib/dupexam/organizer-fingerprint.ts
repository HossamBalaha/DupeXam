/** The organizer's fingerprint computation — ONE pure module with no side effects and no worker-context probes. The lane samples the head of the file (16 KB max — the entropy, SimHash, Markov, magic-byte and metadata techniques read the same sample the pipeline's quick checksum reads), decodes a 4,096-character text window for the token techniques, and decodes a 32×32 thumbnail for the color histogram. Everything here is pure and deterministic — the same bytes produce the same fingerprint on every machine — so the clustering that runs on the main thread over these fingerprints is reproducible. THE MODULE SPLIT: this body used to live inside organizer.worker.ts behind a `typeof window === "undefined"` registration guard, and because the pool ALSO imported ComputeFingerprint from that same file for its inline fallback, the bundler compiled the module once for the main-thread target and dead-code-eliminated the guarded `self.onmessage` block from the WORKER bundle too — every production lane booted mute, no job was ever answered, and every content technique reported "no samples could be read". The compute now lives in THIS module (imported by both sides), while organizer.worker.ts registers its handler UNCONDITIONALLY the way hash-worker.worker.ts always has. */
import {
  ColorHistogram, DecodeTextSample, DetectMagic, EmptyMetadata, IsTextLike, SniffAmbiguous,
  MarkovProfile, MinHashSignature, ParseExif, ParseId3, ParseMp4Date, ParsePdfMeta,
  ShannonEntropy, SimHash64, WordTokens,
  MINHASH_ROWS,
} from "./content-cluster";
import type { OrganizeFingerprint } from "./organizer";

/** The inbound job: one file to fingerprint. */
export interface OrganizerJob {
  /** The control discriminator. */
  Kind: "Fingerprint";
  /** The job id (matched on completion). */
  Id: number;
  /** The file's index (rides back on the fingerprint). */
  Idx: number;
  /** The file to sample. */
  File: File;
  /** The byte-sample ceiling (the head window). */
  ByteSampleBytes: number;
  /** The text-sample ceiling in characters. */
  TextSampleChars: number;
}

/** The job result. */
export interface OrganizerResult {
  /** The control discriminator. */
  Kind: "Done";
  /** The job id. */
  Id: number;
  /** The fingerprint (null on a read failure — the honest absence). */
  Fingerprint: OrganizeFingerprint | null;
  /** The failure reason (set when the fingerprint is null). */
  Reason: string;
}

/** The image extensions the thumbnail decode attempts (the browser-decodable set — the same family the scan's perceptual pass covers). */
const IMAGE_EXTS = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

/** The audio extensions whose headers the ID3 parser reads (the MP3 family). */
const ID3_EXTS = /\.mp3$/i;

/** Describe one read/compute failure HONESTLY — a DOMException whose message is empty used to land as a blank "the sample read failed ()" reason, and a blank reason renders as the generic "(no reason was reported)" placeholder that names NOTHING and sends the investigation after the wrong suspects. The name (NotReadableError, SecurityError, AbortError, QuotaExceededError …) and the code carry the class even when the message is empty; only when BOTH are empty does the String() fallback run. */
export function DescribeReadError(error: unknown): string {
  // The named-fields extraction (a DOMException carries name + message; a plain Error carries message; a string carries itself).
  const name = (error as { name?: unknown })?.name;
  const message = (error as { message?: unknown })?.message;
  const code = (error as { code?: unknown })?.code;
  // The class line (the name names the failure class even when the message is empty).
  const classText = typeof name === "string" && name.length > 0 ? name : "";
  // The detail line (the browser's own message when it has one).
  const detailText = typeof message === "string" && message.trim().length > 0 ? message.trim() : "";
  // The legacy code some DOMExceptions still carry.
  const codeText = typeof code === "number" && code !== 0 ? ` (code ${code})` : "";
  // The composed reason — never an empty pair of parentheses.
  if (classText && detailText) {
    return `${classText}: ${detailText}${codeText}`;
  }
  if (classText) {
    return `${classText}${codeText} (the browser reported no further detail)`;
  }
  if (detailText) {
    return `${detailText}${codeText}`;
  }
  // The last resort (a thrown non-object — a string or a number).
  return `${String(error ?? "the read threw nothing describable")}${codeText}`;
}

/** The ZIP-container child labels: the signature says ZIP, the extension names the ACTUAL product inside (the registry's documented disambiguation, implemented — a .docx organizes under "Word documents", not "ZIP containers"). */
const ZIP_CHILD_LABELS: Record<string, string> = {
  ".docx": "Word documents (ZIP)",
  ".xlsx": "Excel workbooks (ZIP)",
  ".pptx": "PowerPoint decks (ZIP)",
  ".docm": "Word macro documents (ZIP)",
  ".xlsm": "Excel macro workbooks (ZIP)",
  ".pptm": "PowerPoint macro decks (ZIP)",
  ".odt": "OpenDocument text (ZIP)",
  ".ods": "OpenDocument spreadsheets (ZIP)",
  ".odp": "OpenDocument presentations (ZIP)",
  ".epub": "EPUB books (ZIP)",
  ".jar": "Java archives (ZIP)",
  ".apk": "Android packages (ZIP)",
  ".whl": "Python wheels (ZIP)",
  ".nupkg": "NuGet packages (ZIP)",
  ".vsix": "VS extensions (ZIP)",
  ".xpi": "Firefox extensions (ZIP)",
  ".crx": "Chrome extensions (ZIP)",
  ".kmz": "Google Earth maps (ZIP)",
  ".3mf": "3D models (ZIP)",
};

/** Compute one file's fingerprint (the whole lane body — also unit-tested through the pool-less direct call, and the main-thread inline fallback the pool runs when no worker lane exists). */
export async function ComputeFingerprint(job: OrganizerJob): Promise<OrganizerResult> {
  // The head sample (the entropy, SimHash, Markov, magic and metadata all read it).
  const sampleCeiling = Math.max(16, job.ByteSampleBytes);
  let head: Uint8Array;
  try {
    const slice = job.File.slice(0, Math.min(job.File.size, sampleCeiling));
    head = new Uint8Array(await slice.arrayBuffer());
  } catch (error) {
    return { Kind: "Done", Id: job.Id, Fingerprint: null, Reason: `the sample read failed (${DescribeReadError(error)})` };
  }

  // The always-cheap analyses over the head sample.
  const entropy = head.length > 0 ? ShannonEntropy(head) : null;
  const simhash = head.length >= 3 ? SimHash64(head, 3).toString(16).padStart(16, "0") : null;
  const markov = head.length >= 2 ? MarkovProfile(head).join(",") : null;
  let magic = head.length >= 4 ? DetectMagic(head) : null;
  // The ambiguous-header heuristic (only when NO signature matched — the fixed-feature scorer names the likely family; the plan's notes carry it as a hint, never a cluster label).
  const sniff = magic === null && head.length >= 8 ? SniffAmbiguous(head) : { Label: null, Confidence: 0 };

  // The extension (the parser dispatch + the ZIP-child refinement below read it).
  const ext = job.File.name.includes(".") ? job.File.name.slice(job.File.name.lastIndexOf(".")).toLowerCase() : "";

  // The ZIP-child refinement: the ZIP container signature is honest but coarse — a .docx IS a ZIP, yet the user's mental folder is "Word documents". The extension refines the label (the registry's own documented contract, finally implemented); unknown ZIP children keep the honest container name.
  if (magic === "ZIP containers") {
    magic = ZIP_CHILD_LABELS[ext] ?? "ZIP containers";
  }

  // The ISO 9660 probe: the signature lives at offset 0x8001 (32,769) — FAR beyond any head sample, so it is read on demand: only when the extension says .iso and the file is large enough (the one targeted extra read, never a blanket window bump).
  if (magic === null && ext === ".iso" && job.File.size >= 0x8001 + 5) {
    try {
      const probe = new Uint8Array(await job.File.slice(0x8001, 0x8001 + 5).arrayBuffer());
      if (probe.length === 5 && probe[0] === 0x43 && probe[1] === 0x44 && probe[2] === 0x30 && probe[3] === 0x30 && probe[4] === 0x31) {
        magic = "ISO disk images";
      }
    } catch {
      // The ISO probe failed — the magic stays null (the honest unknown).
    }
  }

  // The metadata parse (the format the extension names picks the parser; the magic bytes override a lying extension).
  let metadata = EmptyMetadata();
  const effectiveFormat = magic ?? "";
  const looksExif = /\.(jpe?g|tiff?)$/i.test(ext) || /images/i.test(effectiveFormat);
  const looksPdf = ext === ".pdf" || /PDF/i.test(effectiveFormat);
  const looksId3 = ID3_EXTS.test(ext) || /MP3/i.test(effectiveFormat);
  if (looksExif) {
    metadata = ParseExif(head);
  } else if (looksId3) {
    metadata = ParseId3(head);
  } else if (looksPdf) {
    metadata = ParsePdfMeta(head);
  }

  // The PDF tail probe: the /Info dictionary (Author, CreationDate) sits at the END of most PDFs (the xref/trailer region), far beyond the head sample — a head-only parse found nothing for the common case. A 64 KB TAIL window is read when the head found neither an author nor a date, and only the still-empty fields merge.
  if (looksPdf && !metadata.Author && !metadata.Date && job.File.size > head.length) {
    try {
      const tailStart = Math.max(0, job.File.size - 64 * 1024);
      const tail = new Uint8Array(await job.File.slice(tailStart).arrayBuffer());
      const tailMeta = ParsePdfMeta(tail);
      metadata = { Author: metadata.Author || tailMeta.Author, Device: metadata.Device || tailMeta.Device, Album: metadata.Album || tailMeta.Album, Date: metadata.Date || tailMeta.Date };
    } catch {
      // The tail read failed — the head's parse stands.
    }
  }

  // The media date (the parsed string first; the MP4 epoch second).
  let mediaDateMs: number | null = null;
  if (metadata.Date) {
    const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(metadata.Date);
    if (match) {
      // The range gates (the unset-field zeroes real writers emit — "2004:00:00 00:00:00" — used to roll the constructor into a fabricated neighboring date).
      const month = Number(match[2]);
      const day = Number(match[3]);
      const hour = Number(match[4]);
      const minute = Number(match[5]);
      const second = Number(match[6]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && hour <= 23 && minute <= 59 && second <= 59) {
        const ms = new Date(Number(match[1]), month - 1, day, hour, minute, second).getTime();
        mediaDateMs = Number.isFinite(ms) ? ms : null;
      }
    }
  }
  // The MP4 family: the mvhd box rides inside moov, which most encoders place at the END of the file (after mdat) — the head probe alone missed the common case, so a 64 KB TAIL window is probed whenever the head found nothing.
  const looksMp4 = ext === ".mp4" || ext === ".m4v" || ext === ".mov" || /MP4|Matroska/i.test(effectiveFormat);
  if (mediaDateMs === null && looksMp4) {
    try {
      const mp4Ms = ParseMp4Date(head);
      if (mp4Ms !== null && Number.isFinite(mp4Ms) && mp4Ms > 0) {
        mediaDateMs = mp4Ms;
      }
    } catch {
      // The head box walk failed — the tail probe below still gets its chance.
    }
  }
  if (mediaDateMs === null && looksMp4 && job.File.size > head.length) {
    try {
      const tailStart = Math.max(0, job.File.size - 64 * 1024);
      const tail = new Uint8Array(await job.File.slice(tailStart).arrayBuffer());
      // The tail slice starts INSIDE a box payload (typically mdat), so a box walk from offset 0 read garbage as a size/type and jumped anywhere — the moov/mvhd this probe exists for was usually never parsed. Instead the tail is SCANNED for the ASCII "mvhd" type and the box is parsed from the 4 bytes before it (the size field precedes the type).
      let mp4Ms: number | null = null;
      for (let i = 0; i + 4 <= tail.length && mp4Ms === null; i += 1) {
        if (tail[i] === 0x6d && tail[i + 1] === 0x76 && tail[i + 2] === 0x68 && tail[i + 3] === 0x64) {
          const boxStart = Math.max(0, i - 4);
          try {
            const probed = ParseMp4Date(tail.subarray(boxStart));
            if (probed !== null && Number.isFinite(probed) && probed > 0) {
              mp4Ms = probed;
            }
          } catch {
            // This candidate box failed — keep scanning (the honest absence only after every candidate).
          }
        }
      }
      if (mp4Ms !== null) {
        mediaDateMs = mp4Ms;
      }
    } catch {
      // The tail read failed — no MP4 date (the honest absence).
    }
  }

  // The text techniques (only for text-like extensions with a decodable window).
  let tokens: string[] | null = null;
  let minhash: string | null = null;
  if (IsTextLike(ext) || (magic === null && head.length > 0 && entropy !== null && entropy < 5.2)) {
    // The text window (the decoded head, capped at the character budget).
    const text = DecodeTextSample(head).slice(0, Math.max(64, job.TextSampleChars));
    if (text.trim().length > 0) {
      const tokenSet = WordTokens(text);
      if (tokenSet.size > 0) {
        // The sorted, capped token list (the main thread rebuilds the Set; the cap keeps huge documents bounded).
        tokens = [...tokenSet].sort().slice(0, 1024);
        // The signature signs the SAME capped set the exact-Jaccard pass reads (the old full-vocabulary signature estimated a different Jaccard than the truncated set gated on — the two text techniques visibly disagreed on large documents).
        minhash = [...MinHashSignature(new Set(tokens), MINHASH_ROWS)].join(",");
      }
    }
  }

  // The color histogram (the 32×32 thumbnail decode — only for the decodable image extensions).
  let histogram: string | null = null;
  // The perceptual dHash (the 64-bit visual fingerprint the visual-simhash organizer technique reads — computed from the SAME thumbnail decode the histogram uses, zero extra reads).
  let phash: string | null = null;
  if (IMAGE_EXTS.test(ext)) {
    try {
      const bitmap = await createImageBitmap(job.File, { resizeWidth: 32, resizeHeight: 32, resizeQuality: "low" });
      try {
        // The OffscreenCanvas read (the worker context has no DOM canvas).
        const canvas = new OffscreenCanvas(32, 32);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context) {
          context.drawImage(bitmap, 0, 0, 32, 32);
          const imageData = context.getImageData(0, 0, 32, 32);
          histogram = [...ColorHistogram(imageData.data, 32 * 32)].join(",");
          // The dHash grid: 8x8 grayscale, each pixel compares with its RIGHT neighbor — one bit per pair, 64 bits total (the same construction utils.ts PerceptualHash uses, inlined for the worker lane).
          const gray = new Float64Array(64);
          for (let y = 0; y < 8; y += 1) {
            for (let x = 0; x < 8; x += 1) {
              const offset = (y * 32 + x) * 4;
              gray[y * 8 + x] = 0.299 * imageData.data[offset] + 0.587 * imageData.data[offset + 1] + 0.114 * imageData.data[offset + 2];
            }
          }
          let hashBig = 0n;
          let bit = 0;
          for (let y = 0; y < 8; y += 1) {
            for (let x = 0; x < 7; x += 1) {
              const left = gray[y * 8 + x];
              const right = gray[y * 8 + x + 1];
              const bitValue = left > right ? 1n : 0n;
              hashBig |= bitValue << BigInt(63 - bit);
              bit += 1;
            }
          }
          phash = hashBig.toString(16).padStart(16, "0");
        }
      } finally {
        // The release runs on EVERY path (a throw from drawImage/getImageData on a corrupt or oversized bitmap used to skip close() — a lane grinding hostile images leaked bitmap after bitmap until it OOMed and the pool misread the death as a dead lane class).
        bitmap.close();
      }
    } catch {
      // The decode failed (a corrupt image or an unsupported variant) — the histogram stays null and the file reads as undecodable, never as a zero-filled palette.
      histogram = null;
    }
  }

  // The fingerprint.
  const fingerprint: OrganizeFingerprint = {
    Idx: job.Idx,
    Entropy: entropy,
    SimHash: simhash,
    MinHash: minhash,
    Tokens: tokens,
    Markov: markov,
    Histogram: histogram,
    Phash: phash,
    Metadata: metadata,
    MediaDateMs: mediaDateMs,
    Magic: magic,
    SniffHint: sniff.Label,
    SniffConfidence: sniff.Confidence,
    TooShort: head.length < 3,
  };
  return { Kind: "Done", Id: job.Id, Fingerprint: fingerprint, Reason: "" };
}

