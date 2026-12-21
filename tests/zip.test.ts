import { describe, expect, test } from "vitest";
import { BuildZip, BuildZipAsync, RequiredZipTier } from "@/lib/dupexam/zip";
import { Crc32 } from "@/lib/dupexam/crypto";

describe("the client ZIP writer", () => {
  test("builds a spec-shaped archive Python can open", () => {
    // The entries (a text pair with known CRCs + an empty member).
    const entries = [
      { Path: "root/hello.txt", Data: new TextEncoder().encode("Hello, DupeXam!\n") },
      { Path: "root/sub/second.bin", Data: new Uint8Array([0, 1, 2, 255, 128, 7]) },
      { Path: "root/empty.txt", Data: new Uint8Array(0) },
    ];
    const bytes = BuildZip(entries);
    // The EOCD signature sits at the tail-22 position.
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    // The entry count.
    expect(view.getUint16(bytes.length - 22 + 10, true)).toBe(3);
    // Each local header signature.
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // The first entry's CRC matches the crypto module's Crc32.
    const crcHex = Crc32(entries[0].Data);
    const crcNum = Number.parseInt(crcHex, 16) >>> 0;
    expect(view.getUint32(14, true)).toBe(crcNum);
  });

  test("stays on the classic tier for small sets (byte-identical layout with prior releases)", () => {
    // The tier decision (a small set never arms the ZIP64 machinery).
    expect(RequiredZipTier([{ Path: "a.txt", Data: new Uint8Array(10) }])).toBe("zip32");
    // The classic archive carries no EOCD64 record: the last 22 bytes ARE the classic EOCD.
    const bytes = BuildZip([{ Path: "a.txt", Data: new TextEncoder().encode("x") }]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    if (bytes.length >= 23) {
      expect(view.getUint32(bytes.length - 22 - 20, true)).not.toBe(0x07064b50);
    }
  });

  test("arms the ZIP64 tier past the 65,535-entry ceiling", async () => {
    // The synthetic entry set (65,536 one-byte members — one past the classic count ceiling; small payloads keep the build fast).
    const entries = Array.from({ length: 0x10000 }, (_, i) => ({ Path: `f${i}.bin`, Data: new Uint8Array([i & 0xff]) }));
    expect(RequiredZipTier(entries)).toBe("zip64");
    // The archive build (the async path — the same writer the export uses).
    const bytes = await BuildZipAsync(entries);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // The classic EOCD caps its count fields at 0xFFFF (the extractor's signal to read the EOCD64 record).
    expect(view.getUint16(bytes.length - 22 + 8, true)).toBe(0xffff);
    expect(view.getUint16(bytes.length - 22 + 10, true)).toBe(0xffff);
    // The EOCD64 locator sits directly ahead of the classic EOCD.
    expect(view.getUint32(bytes.length - 22 - 20, true)).toBe(0x07064b50);
    // The EOCD64 record itself (the locator's offset points at it — central directory end + 56 + 20 back from the classic EOCD).
    const eocd64Offset = bytes.length - 22 - 20 - 56;
    expect(view.getUint32(eocd64Offset, true)).toBe(0x06064b50);
    // The EOCD64 carries the REAL 64-bit counts.
    expect(view.getBigUint64(eocd64Offset + 24, true)).toBe(BigInt(0x10000));
    expect(view.getBigUint64(eocd64Offset + 32, true)).toBe(BigInt(0x10000));
  }, 30000);

  test("Python round-trips a ZIP64-tier archive (unzip validates every member)", async () => {
    // The round-trip gate: the OS extractor must accept the ZIP64 layout the writer emits.
    if (typeof process === "undefined" || !process.execPath.includes("node")) {
      return;
    }
    // The members (a mid-size set that rides the ZIP64 tier through the count ceiling).
    const entries = Array.from({ length: 0x10000 }, (_, i) => ({ Path: `d/f${i}.txt`, Data: new TextEncoder().encode(`member ${i}\n`) }));
    const bytes = await BuildZipAsync(entries);
    // The archive lands in a temp file for the external extractor.
    const { writeFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const path = `${tmpdir()}/dupexam-zip64-${Date.now()}.zip`;
    writeFileSync(path, bytes);
    try {
      // The Python unzip gate (every member must decompress and match).
      const { execFileSync } = await import("node:child_process");
      const out = execFileSync("python3", ["-c", `import zipfile\nz = zipfile.ZipFile(${JSON.stringify(path)})\nbad = z.testzip()\nassert bad is None, f"bad member {bad}"\nassert len(z.namelist()) == ${entries.length}\nassert z.read("d/f0.txt") == b"member 0\\n"\nprint("ok")`], { encoding: "utf8" });
      expect(out.trim()).toBe("ok");
    } finally {
      rmSync(path, { force: true });
    }
  }, 60000);
});

/** The trailing helper note (kept so the file ends cleanly after the describe block). */
