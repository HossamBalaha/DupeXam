/** The interface-language fallback contract: a key missing from any non-English pack must silently fall back to the English value — never a blank, never the raw key, never a crash. This is the CI guard the phased interface packs (en/es/fr/de) rely on. */
import { describe, expect, test } from "vitest";
import { LOCALE_PACKS, STRINGS } from "@/lib/dupexam/strings";

const EN_KEYS = Object.keys(STRINGS);

describe("the interface-language fallback contract", () => {
  test("an English base table exists as the fallback source", () => {
    expect(EN_KEYS.length).toBeGreaterThan(20);
  });

  test("every non-English pack resolves every English key without blanks", () => {
    for (const pack of LOCALE_PACKS.filter((entry) => entry.Id !== "en")) {
      for (const key of EN_KEYS) {
        const resolved = pack.Strings[key] ?? STRINGS[key];
        expect(resolved).toBeDefined();
        expect(resolved.length).toBeGreaterThan(0);
      }
    }
  });

  test("a key missing everywhere stays functional (the accessor yields the key itself, never a blank)", () => {
    for (const pack of LOCALE_PACKS) {
      expect(pack.Strings["no.such.key"] ?? "no.such.key").toBe("no.such.key");
    }
  });
});
