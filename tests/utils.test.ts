/** The utils and strategy-registry tests (ported from the classic TestUtils.js). */
import { describe, expect, it } from "vitest";
import { ExtensionOf, FormatBytes, GlobToRegex, JaccardNames, Levenshtein, MakeOpId, NormalizeName, ParseSize } from "@/lib/dupexam/utils";
import { STRATEGIES } from "@/lib/dupexam/selector";

describe("FormatBytes", () => {
  it("formats the unit ladder", () => {
    // The small sizes.
    expect(FormatBytes(0)).toBe("0 B");
    expect(FormatBytes(512)).toBe("512 B");
    // The larger units.
    expect(FormatBytes(1024)).toBe("1.0 KB");
    expect(FormatBytes(1024 * 1024)).toBe("1.0 MB");
    expect(FormatBytes(1.5 * 1024 * 1024 * 1024)).toBe("1.5 GB");
  });
});

describe("ParseSize", () => {
  it("parses the unit forms", () => {
    // The spaced unit forms.
    expect(ParseSize("1 KB")).toBe(1024);
    expect(ParseSize("1.5 MB")).toBe(Math.round(1.5 * 1024 * 1024));
    expect(ParseSize("2GB")).toBe(2 * 1024 ** 3);
    // The bare number.
    expect(ParseSize("4096")).toBe(4096);
    // The invalid form.
    expect(ParseSize("abc")).toBe(0);
    expect(ParseSize("")).toBe(0);
  });
});

describe("GlobToRegex", () => {
  it("translates the glob metacharacters", () => {
    // The star wildcard.
    expect(new RegExp(`^${GlobToRegex("*.pdf")}$`).test("report.pdf")).toBe(true);
    // The question mark.
    expect(new RegExp(`^${GlobToRegex("file?.txt")}$`).test("file1.txt")).toBe(true);
    expect(new RegExp(`^${GlobToRegex("file?.txt")}$`).test("file12.txt")).toBe(false);
    // The alternation.
    expect(new RegExp(`^${GlobToRegex("image.{png,jpg}")}$`).test("image.png")).toBe(true);
    expect(new RegExp(`^${GlobToRegex("image.{png,jpg}")}$`).test("image.gif")).toBe(false);
  });
});

describe("ExtensionOf", () => {
  it("extracts the lowercase extension", () => {
    // The dot suffix.
    expect(ExtensionOf("Report.PDF")).toBe(".pdf");
    // The extensionless name.
    expect(ExtensionOf("Makefile")).toBe("");
    // The dotfile.
    expect(ExtensionOf(".gitignore")).toBe("");
  });
});

describe("Levenshtein", () => {
  it("computes the classic distances", () => {
    // The kitten/sitting pair.
    expect(Levenshtein("kitten", "sitting")).toBe(3);
    // The equal strings.
    expect(Levenshtein("same", "same")).toBe(0);
    // The cap saturation.
    expect(Levenshtein("aaaaaaaaaaaaaaaaaaaa", "b")).toBeGreaterThan(12);
  });
});

describe("JaccardNames and NormalizeName", () => {
  it("scores the token overlap", () => {
    // The shared-token pair.
    expect(JaccardNames("vacation photo (1).jpg", "vacation photo.jpg")).toBeGreaterThan(0.5);
    // The disjoint pair (no shared tokens).
    expect(JaccardNames("cat picture", "dog photo")).toBe(0);
  });
  it("normalizes to lowercase letters only", () => {
    // The stripped form.
    expect(NormalizeName("Photo (2)!!")).toBe("photo");
  });
});

describe("MakeOpId", () => {
  it("builds the OP-YYYYMMDD-HHMMSS-XXXXXX shape", () => {
    // The shape probe.
    expect(MakeOpId()).toMatch(/^OP-\d{8}-\d{6}-[0-9a-f]{6}$/);
  });
});

describe("STRATEGIES", () => {
  it("registers the 21 strategies with unique ids", () => {
    // The count.
    expect(STRATEGIES.length).toBe(21);
    // The unique ids.
    expect(new Set(STRATEGIES.map((s) => s.Id)).size).toBe(21);
    // The label/desc presence.
    STRATEGIES.forEach((strategy) => {
      expect(strategy.Label.length).toBeGreaterThan(0);
      expect(strategy.Desc.length).toBeGreaterThan(0);
    });
  });
});
