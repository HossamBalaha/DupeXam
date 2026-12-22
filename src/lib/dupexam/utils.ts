/** Formatting and small algorithm helpers shared across the engine and the UI. */

/** Format a byte count as a human string (e.g. 1.4 MB). */
export function FormatBytes(value: number, digits = 1): string {
  // Guard the degenerate cases first.
  if (value < 0 || Number.isNaN(value)) {
    return "0 B";
  }
  // The unit ladder.
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  // The working value and unit index.
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  // Integral bytes never show decimals.
  if (unit === 0) {
    return `${Math.round(size)} B`;
  }
  return `${size.toFixed(digits)} ${units[unit]}`;
}

/** Parse a size string ("1.4 MB", "512KB", "0.5 GB" or a bare byte count) to bytes. */
export function ParseSize(text: string): number {
  // Normalize whitespace and bail on empty input.
  const raw = (text || "").trim().toLowerCase();
  if (!raw) {
    return 0;
  }
  // A bare number is already bytes (the finite gate: "Infinity" / "1e999" parse to a non-finite magnitude that would silently floor every file out of the scan).
  const bare = Number(raw);
  if (!Number.isNaN(bare) && Number.isFinite(bare)) {
    return Math.max(0, Math.round(bare));
  }
  // Split the numeric head from the unit tail (the "bytes"/KiB/MiB/GiB/TiB spellings parse too — they always collapsed to 0 before). A comma decimal ("1,5 MB" — the common EU input in the organizer's rule builder) normalizes to the dot form first; it used to parse to 0 and make the rule silently match nothing.
  const match = raw.replace(",", ".").match(/^([\d.]+)\s*([kmgt]?i?b?|bytes)$/);
  if (!match) {
    return 0;
  }
  // The unit multipliers (b == bytes, k == KB, m == MB, g == GB, t == TB; the i-forms are the binary siblings).
  const multipliers: Record<string, number> = { b: 1, bytes: 1, kb: 1024, kib: 1024, k: 1024, mb: 1024 * 1024, mib: 1024 * 1024, m: 1024 * 1024, gb: 1024 * 1024 * 1024, gib: 1024 * 1024 * 1024, g: 1024 * 1024 * 1024, tb: 1024 ** 4, tib: 1024 ** 4, t: 1024 ** 4 };
  // The parsed magnitude.
  const magnitude = parseFloat(match[1]);
  if (Number.isNaN(magnitude)) {
    return 0;
  }
  const unit = (match[2] || "b") || "b";
  return Math.max(0, Math.round(magnitude * (multipliers[unit] ?? 1)));
}

/** Escape a string for safe HTML interpolation. */
export function EscapeHtml(text: string): string {
  // Replace the five significant characters.
  return String(text).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] as string));
}

/** Format a timestamp as a short date+time string. */
export function FormatDate(ts: number): string {
  // Guard the degenerate timestamp.
  if (!ts) {
    return "—";
  }
  // The locale-independent compact form.
  const date = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Format a timestamp as an operation-stamp string (YYYYMMDD-HHMMSS). */
export function FormatStamp(ts: number): string {
  // The compact digits form.
  const date = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** Make an operation id: OP-YYYYMMDD-HHMMSS-XXXXXX. */
export function MakeOpId(): string {
  // The stamp plus six random hex characters (crypto-strong when available — no reload-collision window).
  let tail: string;
  const globalCrypto = globalThis.crypto;
  if (globalCrypto && typeof globalCrypto.getRandomValues === "function") {
    // The 24 random bits from the CSPRNG.
    const bytes = new Uint8Array(3);
    globalCrypto.getRandomValues(bytes);
    tail = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } else {
    tail = Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0");
  }
  return `OP-${FormatStamp(Date.now())}-${tail}`;
}

/** The next animation frame as a promise. */
export function NextFrame(): Promise<void> {
  // The rAF promise raced against a timeout — Chromium SUSPENDS rAF entirely in a hidden tab or an occluded window, so a pure rAF await parked the enumeration's batch yield (and its cancel check) until the window became visible again: a scan on a backgrounded window looked frozen and its Cancel click did nothing until the user focused the app. The race keeps the 60fps yield when the frame fires and caps the stall at 50ms when it never does.
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      let settled = false;
      const settle = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      requestAnimationFrame(settle);
      setTimeout(settle, 50);
    } else {
      setTimeout(resolve, 16);
    }
  });
}

/** Escape a string for embedding in a RegExp. */
export function EscapeRegex(text: string): string {
  // Escape the regex metacharacters.
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Translate a glob (*, ?, {a,b}) into a RegExp source string. */
export function GlobToRegex(glob: string): string {
  // The accumulated pattern.
  let out = "";
  // The walker index.
  let i = 0;
  while (i < glob.length) {
    // The current character.
    const ch = glob[i];
    if (ch === "*") {
      out += ".*";
    } else if (ch === "?") {
      out += ".";
    } else if (ch === "{") {
      // The alternation body up to the closing brace.
      const end = glob.indexOf("}", i);
      if (end === -1) {
        out += EscapeRegex(ch);
      } else {
        // The alternatives split on commas, each translated RECURSIVELY (a plain escape used to turn the inner wildcards into literals — "{*.bak,*.old}" matched nothing).
        const body = glob.slice(i + 1, end).split(",").map(GlobToRegex).join("|");
        out += `(?:${body})`;
        i = end;
      }
    } else {
      out += EscapeRegex(ch);
    }
    i += 1;
  }
  return out;
}

/** The lowercase extension (with dot) of a file name. */
/** Format a duration in milliseconds as a compact human span (e.g. "1m 20s", "3m 05s", "42s"). */
export function FormatDurationMs(ms: number): string {
  // The clamped seconds.
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function ExtensionOf(name: string): string {
  // The last dot segment (empty when none; a trailing dot — "file." — is not an extension either, it used to return a bare "." that polluted the extension filter and the similar-analyzer bucket keys).
  const idx = name.lastIndexOf(".");
  if (idx <= 0 || idx === name.length - 1) {
    return "";
  }
  return name.slice(idx).toLowerCase();
}

/** Levenshtein edit distance with an early cap. */
export function Levenshtein(a: string, b: string, cap = 12): number {
  // Degenerate lengths short-circuit.
  if (a === b) {
    return 0;
  }
  if (!a.length || !b.length) {
    return Math.max(a.length, b.length);
  }
  // Bail when the length gap alone exceeds the cap.
  if (Math.abs(a.length - b.length) > cap) {
    return cap + 1;
  }
  // The working rows.
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    // Seed the row head.
    curr[0] = i;
    // The running best for the cap check.
    let best = curr[0];
    for (let j = 1; j <= b.length; j += 1) {
      // The substitution cost.
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < best) {
        best = curr[j];
      }
    }
    // Swap the rows.
    const swap = prev;
    prev = curr;
    curr = swap;
    // The cap abort.
    if (best > cap) {
      return cap + 1;
    }
  }
  return prev[b.length];
}

/** Normalize a name for fuzzy comparison: lowercase, Unicode letters kept (every script), digits and punctuation stripped — numbered series ("IMG_0001…IMG_0100") collapse to one prefix so the similar-stage split keeps them together. */
export function NormalizeName(name: string): string {
  // The normalized token stream (the Unicode letter class covers CJK/Cyrillic/Arabic names, which the ASCII-only form collapsed to empty strings).
  return (name || "").toLowerCase().replace(/[^\p{L}]/gu, "");
}

/** The Jaccard similarity of two names' token sets (0-1). */
export function JaccardNames(a: string, b: string): number {
  // Degenerate cases short-circuit.
  if (a === b) {
    return a ? 1 : 0;
  }
  // The token sets (split on non-alphanumerics, lowercased, Unicode-aware).
  const tokens = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const setA = tokens(a);
  const setB = tokens(b);
  if (!setA.size || !setB.size) {
    return 0;
  }
  // The intersection and union counts.
  let shared = 0;
  setA.forEach((token) => {
    if (setB.has(token)) {
      shared += 1;
    }
  });
  const union = setA.size + setB.size - shared;
  return union ? shared / union : 0;
}

/** Copy text to the clipboard (best-effort). */
export async function CopyToClipboard(text: string): Promise<boolean> {
  // The guarded clipboard attempt.
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Trigger a plain text download. */
/** Download one binary file through the ordinary save flow (the same blob-URL anchor dance — the SQLite container and other binary exports land through it). */
export function DownloadBinary(filename: string, bytes: Uint8Array, mime = "application/octet-stream"): void {
  // The blob URL lifecycle (a copy of the bytes — the caller's buffer is free after the click).
  const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function DownloadText(filename: string, text: string, mime = "text/plain"): void {
  // The blob URL lifecycle.
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

/** The clipboard-history ring: a 10-entry stack of copied texts, session-scoped, with the copy-time kind tag. */
export const ClipboardRing = {
  /** The ring capacity. */
  Capacity: 10,
  /** The live entries (newest first). */
  Entries: [] as { Id: number; Text: string; Kind: string; Ts: number }[],
  /** The id sequence. */
  Seq: 0,

  /** Push one copied text (dedupes the immediately-prior identical copy). */
  Push(text: string, kind: string): void {
    // The empty guard.
    if (!text) {
      return;
    }
    // The consecutive-dedupe.
    if (this.Entries[0] && this.Entries[0].Text === text) {
      this.Entries[0].Ts = Date.now();
      return;
    }
    this.Seq += 1;
    this.Entries.unshift({ Id: this.Seq, Text: text, Kind: kind, Ts: Date.now() });
    if (this.Entries.length > this.Capacity) {
      this.Entries.length = this.Capacity;
    }
  },

  /** Copy to the system clipboard AND record in the ring. */
  async Copy(text: string, kind = "other"): Promise<void> {
    // The ring push first (works even without clipboard permission).
    this.Push(text, kind);
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // The clipboard permission was denied — the ring still holds the text.
    }
  },

  /** Clear the ring. */
  Clear(): void {
    this.Entries.length = 0;
  },
};

/** Make a preset id from a label (a filesystem-safe slug + a millisecond stamp for uniqueness). */
export function MakePresetId(label: string): string {
  // The slug base.
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "preset";
  return `${slug}-${Date.now().toString(36)}`;
}

/** The perceptual dHash (8x8 difference hash, 16 hex chars): decode the image, downscale to 9x8 gray, compare horizontal neighbors — visually similar images land within a few bits of each other. */
export async function PerceptualHash(file: File): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const width = 9;
    const height = 8;
    const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    bitmap.close();
    // The 8 rows x 8 comparisons: bit = left pixel is brighter than its right neighbor.
    let bits = "";
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const left = (data[(y * width + x) * 4] + data[(y * width + x) * 4 + 1] + data[(y * width + x) * 4 + 2]) / 3;
        const right = (data[(y * width + x + 1) * 4] + data[(y * width + x + 1) * 4 + 1] + data[(y * width + x + 1) * 4 + 2]) / 3;
        bits += left > right ? "1" : "0";
      }
    }
    // The 64 bits as 16 hex chars.
    let out = "";
    for (let i = 0; i < 64; i += 4) {
      out += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    return out;
  } catch {
    return null;
  }
}

/** The perceptual similarity of two dHash strings (1 - normalized hamming distance; null when either hash is missing). */
export function PerceptualSimilarity(a: string | null, b: string | null): number | null {
  if (!a || !b || a.length !== b.length) {
    return null;
  }
  let distance = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    for (let bit = 0; bit < 4; bit += 1) {
      if ((diff >> bit) & 1) {
        distance += 1;
      }
    }
  }
  return Math.max(0, 1 - distance / 64);
}
