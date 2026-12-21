/** The client ZIP writer — a store-only or DEFLATE ZIP stream builder used by the copy-export degradation and export bundling, so multi-file downloads land as ONE archive instead of a browser-throttled anchor.click() burst. CRC-32 + local/central headers per entry; the DEFLATE path rides the browser's CompressionStream (no external dependency; a store-only fallback when the API is missing). */
import { Crc32 } from "./crypto";
import { Logger } from "./logger";

/** The numeric CRC-32 for the ZIP headers (the crypto module returns hex; parse it once). */
function Crc32Num(bytes: Uint8Array): number {
  // The hex digest → unsigned 32-bit integer.
  return Number.parseInt(Crc32(bytes), 16) >>> 0;
}

/** The DEFLATE availability probe (the browser exposes CompressionStream deflate-raw — the ZIP-compatible raw stream). */
export function HasDeflate(): boolean {
  // The stream probe (SSR-safe).
  return typeof CompressionStream === "function";
}

/** DEFLATE one entry through the browser's CompressionStream (the raw method — the ZIP container's payload format). Falls back to the store bytes when the stream fails or the API is missing. */
async function DeflateBytes(bytes: Uint8Array): Promise<{ Data: Uint8Array; Method: number }> {
  // The availability gate.
  if (!HasDeflate()) {
    return { Data: bytes, Method: 0 };
  }
  try {
    const stream = new Blob([bytes as unknown as BlobPart]).stream() as ReadableStream<Uint8Array>;
    const deflated = stream.pipeThrough(new CompressionStream("deflate-raw") as unknown as TransformStream<Uint8Array, Uint8Array>);
    const chunks: Uint8Array[] = [];
    const reader = deflated.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value);
    }
    const total = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
    const out = new Uint8Array(total);
    let cursor = 0;
    chunks.forEach((chunk) => {
      out.set(chunk, cursor);
      cursor += chunk.length;
    });
    return { Data: out, Method: 8 };
  } catch {
    // The compression failed (an empty stream, a quota) — the store method keeps the archive valid.
    return { Data: bytes, Method: 0 };
  }
}

/** One archive entry. */
export interface ZipEntry {
  /** The entry path inside the archive (forward slashes, no leading /). */
  Path: string;
  /** The entry bytes. */
  Data: Uint8Array;
  /** Optional: compress this entry with DEFLATE when the browser exposes CompressionStream (store-only when false or missing). */
  Deflate?: boolean;
}

/** Encode a string as UTF-8 bytes. */
function EncodeUtf8(text: string): Uint8Array {
  // The TextEncoder path (universal in every target browser).
  return new TextEncoder().encode(text);
}

/** Build the ZIP archive bytes from the entries (store method by default; an entry carrying Deflate:true compresses through the browser's CompressionStream — the ~50% size win on text-heavy exports, computed per entry, async). */
export async function BuildZipAsync(entries: ZipEntry[]): Promise<Uint8Array> {
  // The bounds guard (fail loudly BEFORE the compression pass — never a silent truncation).
  AssertZipBounds(entries);
  // The per-entry compression pass (the method + the payload per entry; the CRC stays over the UNCOMPRESSED bytes per the ZIP spec).
  const prepared = await Promise.all(entries.map(async (entry) => ({ ...entry, Compressed: entry.Deflate ? await DeflateBytes(entry.Data) : { Data: entry.Data, Method: 0 } })));
  return BuildZipFromPrepared(prepared);
}

/** Build the ZIP archive bytes synchronously (store method, no compression — the test and utility path). */
export function BuildZip(entries: ZipEntry[]): Uint8Array {
  // The synchronous store-only path (bounds-guarded like the async one).
  AssertZipBounds(entries);
  return BuildZipFromPrepared(entries.map((entry) => ({ ...entry, Compressed: { Data: entry.Data, Method: 0 } })));
}

/** The ZIP format tier for a build: the classic ZIP32 layout, or the ZIP64 extension records when any count/size/offset crosses the 16/32-bit field limits. ZIP64 lifts the entry ceiling to 4,294,967,295 and the size/offset ceiling to 8 EiB (the practical limit stays the caller's memory budget — the writer is still one in-memory buffer). */
export type ZipTier = "zip32" | "zip64";

/** The ZIP64 decision (the format tier a set of entries requires — computed BEFORE any header is laid out; the classic layout stays the default so small exports keep byte-identical output with earlier releases). */
export function RequiredZipTier(entries: { Data: { length: number }; Path: string }[]): ZipTier {
  // The entry-count check (the classic EOCD carries 16-bit counts).
  if (entries.length > 0xffff) {
    return "zip64";
  }
  // The per-member and projected-total checks (32-bit size/offset fields).
  let total = 0;
  for (const entry of entries) {
    if (entry.Data.length > 0xffffffff) {
      return "zip64";
    }
    total += entry.Data.length + 76 + 2 * EncodeUtf8(entry.Path).length;
    if (total + 22 > 0xffffffff) {
      return "zip64";
    }
  }
  return "zip32";
}

/** The shared writer over the prepared entries (each carries its payload + method; the CRC-32 stays over the uncompressed bytes). MEMORY BOUND: the writer materializes the whole archive in one buffer, so callers keep the export path to bounded sets. */
/** The bounds guard: the writer upgrades to the ZIP64 tier when counts/sizes cross the classic limits instead of failing — the true hard ceiling (members past 4,294,967,295 or a projected total past Number.MAX_SAFE_INTEGER bytes) still fails LOUDLY (never a silent truncation). */
function AssertZipBounds(entries: { Data: { length: number }; Path: string }[]): void {
  // The absolute count ceiling (the ZIP64 EOCD count field is still 32-bit).
  if (entries.length > 0xffffffff) {
    throw new Error(`The archive holds ${entries.length} entries — even the ZIP64 format carries at most 4,294,967,295. Split the export.`);
  }
  // The absolute size ceiling (safe-integer offsets keep every DataView write exact).
  let total = 0;
  for (const entry of entries) {
    total += entry.Data.length + 76 + 2 * EncodeUtf8(entry.Path).length;
    if (total > Number.MAX_SAFE_INTEGER) {
      throw new Error("The archive exceeds the addressable in-memory size limit — export fewer or smaller files.");
    }
  }
}

/** The fixed valid MS-DOS timestamp written into every entry (1980-01-01 00:00 — the earliest date the ZIP spec allows; a raw 0 encodes month 0/day 0, which strict extractors reject). */
const DOS_DATE_1980_01_01 = 0x0021;

function BuildZipFromPrepared(prepared: (ZipEntry & { Compressed: { Data: Uint8Array; Method: number } })[]): Uint8Array {
  // The format-tier decision (ZIP64 extension records when any field crosses the classic limits — the layout below branches once on it).
  const tier = RequiredZipTier(prepared);
  // The per-entry local blobs and the central-directory records.
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  // The running offsets: the local header start of each entry (the central record points at it).
  const localOffsets: number[] = [];
  let localTotal = 0;
  prepared.forEach((entry) => {
    // The normalized path (directories get a trailing-slash signature; files never do here).
    const pathBytes = EncodeUtf8(entry.Path);
    const nameLen = pathBytes.length;
    const payload = entry.Compressed.Data;
    const dataLen = payload.length;
    const method = entry.Compressed.Method;
    const crc = Crc32Num(entry.Data);
    // The ZIP64 need per entry: the sizes need widening when either crosses 4 GiB; the local-header offset needs widening when the running total (this entry's start) crosses 4 GiB.
    const sizesNeedZip64 = dataLen > 0xffffffff || entry.Data.length > 0xffffffff;
    const offsetNeedsZip64 = tier === "zip64" && localTotal > 0xffffffff;
    const entryNeedsZip64 = tier === "zip64" && sizesNeedZip64;
    const localExtraLen = entryNeedsZip64 ? 28 : 0;
    localOffsets.push(localTotal);
    localTotal += 30 + nameLen + localExtraLen + dataLen;
    // The local header (30 bytes + name + optional ZIP64 extra).
    const local = new Uint8Array(30 + nameLen + localExtraLen);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, entryNeedsZip64 ? 45 : 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, method, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, DOS_DATE_1980_01_01, true);
    localView.setUint32(14, crc, true);
    // The size fields: the ZIP64 entry writes the placeholder 0xFFFFFFFF into the classic fields and the real value into the extra record (the spec's upgrade path); the classic entry writes both inline.
    localView.setUint32(18, sizesNeedZip64 ? 0xffffffff : dataLen, true);
    localView.setUint32(22, sizesNeedZip64 ? 0xffffffff : entry.Data.length, true);
    localView.setUint16(26, nameLen, true);
    localView.setUint16(28, localExtraLen, true);
    local.set(pathBytes, 30);
    if (entryNeedsZip64) {
      // The ZIP64 extended-information extra field in the local header (header id 0x0001): the uncompressed and compressed sizes as 64-bit values (the local header never carries the offset — that rides the central record).
      const extraView = new DataView(local.buffer, 30 + nameLen);
      extraView.setUint16(0, 0x0001, true);
      extraView.setUint16(2, 16, true);
      extraView.setBigUint64(4, BigInt(entry.Data.length), true);
      extraView.setBigUint64(12, BigInt(dataLen), true);
    }
    locals.push(local, payload);
    // The central record (46 bytes + name + the ZIP64 extra when the sizes or this entry's local offset cross 4 GiB).
    const centralExtraLen = entryNeedsZip64 ? 28 : offsetNeedsZip64 ? 12 : 0;
    const central = new Uint8Array(46 + nameLen + centralExtraLen);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, entryNeedsZip64 ? 45 : 20, true);
    centralView.setUint16(6, 45, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, method, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, DOS_DATE_1980_01_01, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, sizesNeedZip64 ? 0xffffffff : dataLen, true);
    centralView.setUint32(24, sizesNeedZip64 ? 0xffffffff : entry.Data.length, true);
    centralView.setUint16(28, nameLen, true);
    centralView.setUint16(30, centralExtraLen, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint16(38, 0, true);
    // The local-header offset (bytes 42-45 — the last fixed field before the name; the old write at byte 40 collided with the 2-byte "internal attributes" pair and left every extractor reading offset 0 for every entry).
    centralView.setUint32(42, offsetNeedsZip64 ? 0xffffffff : localOffsets[localOffsets.length - 1], true);
    central.set(pathBytes, 46);
    if (centralExtraLen > 0) {
      // The central-directory ZIP64 extra field (header id 0x0001): the sizes AND offset (data size 24) when the entry needed the size widening; the offset alone (data size 8) when only the offset crossed 4 GiB.
      const centralExtraView = new DataView(central.buffer, 46 + nameLen);
      centralExtraView.setUint16(0, 0x0001, true);
      centralExtraView.setUint16(2, centralExtraLen - 4, true);
      if (entryNeedsZip64) {
        centralExtraView.setBigUint64(4, BigInt(entry.Data.length), true);
        centralExtraView.setBigUint64(12, BigInt(dataLen), true);
      }
      centralExtraView.setBigUint64(centralExtraLen - 8, BigInt(localOffsets[localOffsets.length - 1]), true);
    }
    centrals.push(central);
  });
  // The central directory size.
  const centralSize = centrals.reduce((acc, part) => acc + part.length, 0);
  // The ZIP64 end records (needed only on the zip64 tier: the EOCD64 record + the EOCD64 locator ahead of the classic EOCD).
  const eocd64Len = tier === "zip64" ? 56 : 0;
  const eocd64LocatorLen = tier === "zip64" ? 20 : 0;
  // The output buffer: locals + centrals + the optional ZIP64 end records + the end record.
  const out = new Uint8Array(localTotal + centralSize + eocd64Len + eocd64LocatorLen + 22);
  // The local records first.
  let cursor = 0;
  locals.forEach((part) => {
    out.set(part, cursor);
    cursor += part.length;
  });
  // The central directory records (each one's local offset patched in).
  const centralStart = cursor;
  centrals.forEach((central) => {
    out.set(central, cursor);
    cursor += central.length;
  });
  // The EOCD64 record + locator (the ZIP64 tier only — the 64-bit counts/sizes the classic EOCD cannot carry).
  if (tier === "zip64") {
    const eocd64View = new DataView(out.buffer);
    eocd64View.setUint32(cursor, 0x06064b50, true);
    eocd64View.setBigUint64(cursor + 4, BigInt(44), true);
    eocd64View.setUint16(cursor + 12, 45, true);
    eocd64View.setUint16(cursor + 14, 45, true);
    eocd64View.setUint32(cursor + 16, 0, true);
    eocd64View.setUint32(cursor + 20, 0, true);
    eocd64View.setBigUint64(cursor + 24, BigInt(prepared.length), true);
    eocd64View.setBigUint64(cursor + 32, BigInt(prepared.length), true);
    eocd64View.setBigUint64(cursor + 40, BigInt(centralSize), true);
    eocd64View.setBigUint64(cursor + 48, BigInt(centralStart), true);
    cursor += 56;
    const locatorView = new DataView(out.buffer);
    locatorView.setUint32(cursor, 0x07064b50, true);
    locatorView.setUint32(cursor + 4, 0, true);
    locatorView.setBigUint64(cursor + 8, BigInt(centralStart + centralSize), true);
    locatorView.setUint32(cursor + 16, 1, true);
    cursor += 20;
  }
  // The end-of-central-directory record (22 bytes — on the ZIP64 tier the count fields cap at 0xFFFF and the size/offset fields at 0xFFFFFFFF; every extractor reads the EOCD64 record first).
  const eocd = new DataView(out.buffer);
  eocd.setUint32(cursor, 0x06054b50, true);
  eocd.setUint16(cursor + 4, 0, true);
  eocd.setUint16(cursor + 6, 0, true);
  eocd.setUint16(cursor + 8, Math.min(prepared.length, 0xffff), true);
  eocd.setUint16(cursor + 10, Math.min(prepared.length, 0xffff), true);
  eocd.setUint32(cursor + 12, Math.min(centralSize, 0xffffffff), true);
  eocd.setUint32(cursor + 16, Math.min(localTotal, 0xffffffff), true);
  eocd.setUint16(cursor + 20, 0, true);
  return out;
}

/** Download the built ZIP under one save flow (the single-dialog contract; Deflate entries compress, the rest store). A sidecar .sha256 checksum file downloads beside the archive when requested — and the returned RetrySidecar closure lets the completion toast offer a user-gesture retry when the browser's automatic-downloads gate blocked the second programmatic download (a fresh click carries fresh transient activation, which is exactly what the gate wants). */
export async function DownloadZipAsync(filename: string, entries: ZipEntry[], sidecarSha256 = false): Promise<{ Sha256: string; Size: number; SkippedSidecar: boolean; RetrySidecar(): void }> {
  // The one-anchor download (never a per-file burst).
  const bytes = await BuildZipAsync(entries);
  const name = filename.endsWith(".zip") ? filename : `${filename}.zip`;
  const blob = new Blob([bytes as unknown as BlobPart], { type: "application/zip" });
  // The archive's own SHA-256 (over the built bytes — the sidecar + the return contract).
  const sha = await DigestBytes(bytes);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // The deferred revoke (a synchronous revoke can beat Firefox's download start and produce a 0-byte file).
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  // The sidecar .sha256 download (the standard checksum-file format). A second programmatic download after awaits rides on EXPIRED user activation — Chrome and Firefox's "automatic downloads" gate blocks it SILENTLY (a click() refusal does not throw), so the skipped flag can only catch the throwing minority. The honest contract: the sidecar is ALWAYS reported as "possibly blocked — verify the file landed" through the Logger line, and the caller's toast names the checksum inline so the sidecar is a convenience, never the only copy of the hash.
  let sidecarSkipped = false;
  const sidecarText = `${sha}  ${name}\n`;
  // The retry path: a fresh anchor under the CALLER's user gesture (the completion toast's Retry chip) — the same sidecar bytes, a new transient-activation window.
  const retrySidecar = (): void => {
    const retryUrl = URL.createObjectURL(new Blob([sidecarText], { type: "text/plain" }));
    const retryAnchor = document.createElement("a");
    retryAnchor.href = retryUrl;
    retryAnchor.download = `${name}.sha256`;
    document.body.appendChild(retryAnchor);
    retryAnchor.click();
    retryAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(retryUrl), 5000);
  };
  if (sidecarSha256) {
    const sidecarUrl = URL.createObjectURL(new Blob([sidecarText], { type: "text/plain" }));
    const sidecarAnchor = document.createElement("a");
    sidecarAnchor.href = sidecarUrl;
    sidecarAnchor.download = `${name}.sha256`;
    document.body.appendChild(sidecarAnchor);
    try {
      sidecarAnchor.click();
      Logger.Info("The checksum sidecar download was requested", `${name}.sha256 — if your browser's automatic-downloads gate blocked it, the completion toast carries a Retry sidecar download chip and the SHA-256 inline`);
    } catch {
      sidecarSkipped = true;
      Logger.Warn("The checksum sidecar download was refused", `${name}.sha256 — use the Retry sidecar download chip in the completion toast; the SHA-256 is ${sha}`);
    }
    sidecarAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(sidecarUrl), 5000);
  }
  return { Sha256: sha, Size: bytes.length, SkippedSidecar: sidecarSkipped, RetrySidecar: retrySidecar };
}

/** The plain-text SHA-256 of a byte array (the sidecar path; native subtle first, the pure fallback second). */
async function DigestBytes(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  const mod = await import("./worker-core");
  const sha = new mod.Sha256();
  sha.Update(bytes);
  return sha.Digest();
}
