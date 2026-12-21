/** The structured-data regression suite: the JSON-LD cards the public surfaces ship (the landing page's Person + WebSite pair, the root layout's SoftwareApplication card, the download page's FAQPage + BreadcrumbList) are asserted against the SOURCE files — a removed or retitled card fails a named line, not a silent SERP drift. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..");

describe("the structured-data cards (JSON-LD)", () => {
  it("the root layout carries exactly one SoftwareApplication card with the product facts", () => {
    const text = readFileSync(join(ROOT, "src/app/layout.tsx"), "utf8");
    const cards = (text.match(/"@type": "SoftwareApplication"/g) ?? []).length;
    expect(cards).toBe(1);
    expect(text).toContain('"@type": "Offer"');
    expect(text).toContain("downloadUrl");
  });

  it("the landing page carries the Person + WebSite (SearchAction) pair", () => {
    const text = readFileSync(join(ROOT, "src/app/page.tsx"), "utf8");
    expect(text).toContain('"@type": "Person"');
    expect(text).toContain('"@type": "WebSite"');
    expect(text).toContain('"@type": "SearchAction"');
    // E-E-A-T: the Person card names the author's sameAs profiles.
    expect(text).toContain("sameAs");
  });

  it("the download page carries the FAQPage + BreadcrumbList pair", () => {
    const text = readFileSync(join(ROOT, "src/app/download/page.tsx"), "utf8");
    expect(text).toContain('"@type": "FAQPage"');
    expect(text).toContain('"@type": "BreadcrumbList"');
  });

  it("every JSON-LD block uses the schema.org context", () => {
    for (const file of ["src/app/layout.tsx", "src/app/page.tsx", "src/app/download/page.tsx"]) {
      const text = readFileSync(join(ROOT, file), "utf8");
      const blocks = text.match(/application\/ld\+json/g) ?? [];
      expect(blocks.length).toBeGreaterThan(0);
      expect(text).toContain('"@context": "https://schema.org"');
    }
  });
});
