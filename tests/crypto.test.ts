/** The SHA-256/CRC32/FNV-1a known-answer tests (FIPS 180-4 vectors). */
import { describe, expect, it } from "vitest";
import { Crc32, Fnv1a, Sha256 } from "@/lib/dupexam/crypto";

describe("Sha256", () => {
  it("matches the FIPS 180-4 known-answer vectors", () => {
    // The empty string.
    expect(new Sha256().Digest()).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    // The "abc" classic.
    expect(new Sha256().Update("abc").Digest()).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    // The quick brown fox pangram.
    expect(new Sha256().Update("The quick brown fox jumps over the lazy dog").Digest()).toBe("d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592");
  });

  it("streams a million 'a' characters in chunks", () => {
    // The chunked feed.
    const sha = new Sha256();
    for (let i = 0; i < 1000; i += 1) {
      sha.Update("a".repeat(1000));
    }
    expect(sha.Digest()).toBe("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
  });

  it("keeps boundary consistency across chunk splits", () => {
    // The 125-byte payload split two ways.
    const payload = "a".repeat(55) + "b".repeat(70);
    const whole = new Sha256().Update(payload).Digest();
    const split = new Sha256().Update(payload.slice(0, 55)).Update(payload.slice(55)).Digest();
    expect(split).toBe(whole);
  });
});

describe("Crc32", () => {
  it("matches the check-value vector", () => {
    // The "123456789" check value.
    expect(Crc32(new TextEncoder().encode("123456789"))).toBe("cbf43926");
  });
});

describe("Fnv1a", () => {
  it("matches the single-'a' vector", () => {
    // The FNV-1a 32-bit vector.
    expect(Fnv1a(new TextEncoder().encode("a"))).toBe("e40c292c");
  });
});
