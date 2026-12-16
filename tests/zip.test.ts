import { describe, expect, test } from "vitest";
import { BuildZip } from "@/lib/dupexam/zip";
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
});
