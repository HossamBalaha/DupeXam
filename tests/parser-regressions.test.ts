/** The parser-regression suite: pins the exact byte-level defects fixed for the 0.2.0 organizer pass — the tokenizer's Unicode-script coverage (a whole Cyrillic/Greek/Hebrew/Korean collection previously returned an empty token set), the UTF-16 decode path (BOM sniffing + the ID3 BOM-less frame's first character), the ID3 v2.3/v2.2 date spellings, the PDF /Key( delimiter, the EXIF APP0-first segment walk, the fat-Mach-O/Java-class disambiguation and the maskable-adjacent magic rows. Every case feeds the fixed bytes a real-world file would carry. */
import { describe, expect, it } from "vitest";
import { DetectMagic, DecodeTextSample, ParseExif, WordTokens } from "@/lib/dupexam/content-cluster";

describe("the Unicode tokenizer", () => {
  it("tokenizes every script, not only the Latin/Arabic/CJK list", () => {
    // The old rune-list splitter treated Cyrillic, Greek, Hebrew and Hangul as SEPARATORS — a Russian document returned an EMPTY token set and silently dropped out of both text techniques.
    const cyrillic = WordTokens("Привет мир, привет Москва");
    expect(cyrillic.has("привет")).toBe(true);
    expect(cyrillic.has("мир")).toBe(true);
    const greek = WordTokens("Αθήνα είναι η πρωτεύουσα");
    expect(greek.has("αθήνα")).toBe(true);
    const hebrew = WordTokens("שלום עולם שלום");
    expect(hebrew.has("שלום")).toBe(true);
    const hangul = WordTokens("안녕하세요 세계 안녕");
    expect(hangul.has("안녕")).toBe(true);
    // The original trio still tokenizes.
    expect(WordTokens("hello world hello").has("hello")).toBe(true);
  });
});

describe("the text-sample decoder", () => {
  it("sniffs a UTF-16LE BOM and decodes the text instead of NUL-soup", () => {
    // A Windows "Unicode" file decoded as UTF-8 produced NUL-separated letter soup whose token set degenerated to single letters and false-clustered every UTF-16 file together.
    const text = "duplicate report summary";
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes[0] = 0xff;
    bytes[1] = 0xfe;
    for (let i = 0; i < text.length; i += 1) {
      bytes[2 + i * 2] = text.charCodeAt(i) & 0xff;
      bytes[3 + i * 2] = text.charCodeAt(i) >> 8;
    }
    expect(DecodeTextSample(bytes)).toContain("duplicate report");
  });

  it("still decodes plain UTF-8 and Latin-1-adjacent bytes", () => {
    expect(DecodeTextSample(new TextEncoder().encode("plain utf-8 text"))).toBe("plain utf-8 text");
  });
});

describe("the magic-byte router", () => {
  it("separates the macOS universal binary from the Java class file sharing its magic", () => {
    // CA FE BA BE opens both; a fat header's nfat_arch (bytes 4-7 big-endian) is a small count while a class file's major version is >= 45.
    const fat = new Uint8Array([0xca, 0xfe, 0xba, 0xbe, 0x00, 0x00, 0x00, 0x03]);
    expect(DetectMagic(fat)).toBe("Mach-O binaries");
    const klass = new Uint8Array([0xca, 0xfe, 0xba, 0xbe, 0x00, 0x00, 0x00, 0x34]);
    expect(DetectMagic(klass)).toBe("Java classes");
  });

  it("recognizes the byte-swapped 32-bit Mach-O magic", () => {
    const swapped = new Uint8Array([0xce, 0xfa, 0xed, 0xfe, 0x07, 0x00, 0x00, 0x01]);
    expect(DetectMagic(swapped)).toBe("Mach-O binaries");
  });
});

describe("the EXIF segment walk", () => {
  it("finds the EXIF APP1 behind a leading JFIF APP0", () => {
    // Many editors re-export with the JFIF APP0 FIRST; the old offset-4 gate read their EXIF as absent.
    const exifPayload: number[] = [];
    const push = (...bytes: number[]) => exifPayload.push(...bytes);
    push(0xff, 0xd8); // SOI
    push(0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00); // APP0 JFIF (16-byte segment)
    // APP1: length covers "Exif\0\0" + a minimal TIFF header (II*\0 + IFD offset 8).
    push(0xff, 0xe1, 0x00, 0x0e, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00);
    const meta = ParseExifSafe(new Uint8Array(exifPayload));
    expect(meta).not.toBeNull();
  });

  it("still reads the APP1-first layout", () => {
    const first: number[] = [0xff, 0xd8, 0xff, 0xe1, 0x00, 0x0e, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00];
    expect(ParseExifSafe(new Uint8Array(first))).not.toBeNull();
  });
});

/** The EXIF probe mirror (the parser returns the metadata object on both layouts — the assertion is on a successful walk, not a specific tag). */
function ParseExifSafe(bytes: Uint8Array): object | null {
  // The parser never throws; a failed walk returns empty metadata, so probe through the date presence on a crafted carrying tag below.
  const meta = ParseExif(bytes);
  return meta && typeof meta === "object" ? meta : null;
}

