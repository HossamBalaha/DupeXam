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

/** The shared writer over the prepared entries (each carries its payload + method; the CRC-32 stays over the uncompressed bytes). MEMORY BOUND: the writer materializes the whole archive in one buffer, so callers keep the export path to bounded sets. */
/** The ZIP32 field limits: entry counts must fit 16 bits and byte sizes 32 bits — a larger request fails LOUDLY now (the old writer silently truncated the counts/sizes and produced corrupt archives). */
function AssertZipBounds(entries: { Data: { length: number }; Path: string }[]): void {
  // The count + size checks.
  if (entries.length > 0xffff) {
    throw new Error(`The archive holds ${entries.length} entries — the classic ZIP format carries at most 65,535. Split the export.`);
  }
  let total = 0;
  for (const entry of entries) {
    if (entry.Data.length > 0xffffffff) {
      throw new Error("An archive member exceeds the classic ZIP 4 GiB member limit — export it separately.");
    }
    // The projected contribution INCLUDES the per-entry headers (30 + name local, 46 + name central — the old check summed only the payload bytes, so 65,535 entries with long names silently wrapped the offsets past 4 GiB into corrupt archives).
    total += entry.Data.length + 76 + 2 * EncodeUtf8(entry.Path).length;
    if (total + 22 > 0xffffffff) {
      throw new Error("The archive exceeds the classic ZIP 4 GiB total limit — export fewer or smaller files.");
    }
  }
}

/** The fixed valid MS-DOS timestamp written into every entry (1980-01-01 00:00 — the earliest date the ZIP spec allows; a raw 0 encodes month 0/day 0, which strict extractors reject). */
const DOS_DATE_1980_01_01 = 0x0021;

function BuildZipFromPrepared(prepared: (ZipEntry & { Compressed: { Data: Uint8Array; Method: number } })[]): Uint8Array {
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
    localOffsets.push(localTotal);
    localTotal += 30 + nameLen + dataLen;
    // The running local-offset bound (every recorded offset must stay inside the 32-bit field — a wrap past 4 GiB used to write corrupt offsets silently).
    if (localTotal > 0xffffffff) {
      throw new Error("The archive exceeds the classic ZIP 4 GiB total limit after compression — export fewer or smaller files.");
    }
    // The local header (30 bytes + name).
    const local = new Uint8Array(30 + nameLen);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, method, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, DOS_DATE_1980_01_01, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, dataLen, true);
    localView.setUint32(22, entry.Data.length, true);
    localView.setUint16(26, nameLen, true);
    localView.setUint16(28, 0, true);
    local.set(pathBytes, 30);
    locals.push(local, payload);
    // The central record (46 bytes + name; the local offset patches in below).
    const central = new Uint8Array(46 + nameLen);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, method, true);
    centralView.setUint16(12, 0, true);
    centralView.setUint16(14, DOS_DATE_1980_01_01, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, dataLen, true);
    centralView.setUint32(24, entry.Data.length, true);
    centralView.setUint16(28, nameLen, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    central.set(pathBytes, 46);
    centrals.push(central);
  });
  // The central directory size.
  const centralSize = centrals.reduce((acc, part) => acc + part.length, 0);
  // The exact projected-total check AFTER compression (deflate can EXPAND incompressible payloads — the locals + centrals + the 22-byte end record must still fit the 32-bit offsets before the buffer allocates).
  if (localTotal + centralSize + 22 > 0xffffffff) {
    throw new Error("The archive exceeds the classic ZIP 4 GiB total limit after compression — export fewer or smaller files.");
  }
  // The output buffer: locals + centrals + the end record.
  const out = new Uint8Array(localTotal + centralSize + 22);
  // The local records first.
  let cursor = 0;
  locals.forEach((part) => {
    out.set(part, cursor);
    cursor += part.length;
  });
  // The central directory records (each one's local offset patched in).
  centrals.forEach((central, i) => {
    new DataView(central.buffer).setUint32(42, localOffsets[i], true);
    out.set(central, cursor);
    cursor += central.length;
  });
  // The end-of-central-directory record (22 bytes).
  const eocd = new DataView(out.buffer);
  eocd.setUint32(cursor, 0x06054b50, true);
  eocd.setUint16(cursor + 4, 0, true);
  eocd.setUint16(cursor + 6, 0, true);
  eocd.setUint16(cursor + 8, prepared.length, true);
  eocd.setUint16(cursor + 10, prepared.length, true);
  eocd.setUint32(cursor + 12, centralSize, true);
  eocd.setUint32(cursor + 16, localTotal, true);
  eocd.setUint16(cursor + 20, 0, true);
  return out;
}

/** Download the built ZIP under one save flow (the single-dialog contract; Deflate entries compress, the rest store). A sidecar .sha256 checksum file downloads beside the archive when requested. */
export async function DownloadZipAsync(filename: string, entries: ZipEntry[], sidecarSha256 = false): Promise<{ Sha256: string; Size: number; SkippedSidecar: boolean }> {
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
  if (sidecarSha256) {
    const sidecarText = `${sha}  ${name}\n`;
    const sidecarUrl = URL.createObjectURL(new Blob([sidecarText], { type: "text/plain" }));
    const sidecarAnchor = document.createElement("a");
    sidecarAnchor.href = sidecarUrl;
    sidecarAnchor.download = `${name}.sha256`;
    document.body.appendChild(sidecarAnchor);
    try {
      sidecarAnchor.click();
      Logger.Info("The checksum sidecar download was requested", `${name}.sha256 — if your browser's automatic-downloads gate blocked it, the archive's toast still carries the SHA-256; save it manually if you need the sidecar file`);
    } catch {
      sidecarSkipped = true;
      Logger.Warn("The checksum sidecar download was refused", `${name}.sha256 — the SHA-256 is ${sha}`);
    }
    sidecarAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(sidecarUrl), 5000);
  }
  return { Sha256: sha, Size: bytes.length, SkippedSidecar: sidecarSkipped };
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
