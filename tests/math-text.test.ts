/** The math-rendering contract: every technique registry row carrying $LaTeX$ segments renders through the REAL MathText component (KaTeX via react-dom/server — no DOM needed), with no unrendered dollar fence, no form-feed corruption (the \\f-in-a-JS-string escape bug class), and no KaTeX error markup. This is the component-level guarantee behind the technique panel's rendered equations. */
import { describe, expect, it } from "vitest";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MathText } from "@/components/dupexam/math-text";
import { ORGANIZE_TECHNIQUES } from "@/lib/dupexam/organizer";

/** Render one string through the real component. */
function RenderMath(text: string): string {
  return renderToStaticMarkup(React.createElement(MathText, null, text));
}

describe("the technique panels' equation rendering", () => {
  it("renders every registry How/Detects row through KaTeX without a single failure", () => {
    // Every row that carries a $...$ fence must produce KaTeX markup; every row without one renders as plain text.
    let withMath = 0;
    for (const technique of ORGANIZE_TECHNIQUES) {
      for (const text of [technique.How, technique.Detects]) {
        const html = RenderMath(text);
        const carriesFence = /\$[^$]+\$/.test(text);
        if (carriesFence) {
          withMath += 1;
          expect(html, `the row must render KaTeX markup: ${technique.Id}`).toContain("katex");
          // The prose BEFORE the first fence survives (the old walk dropped everything in front of an equation).
          const prefix = text.slice(0, text.indexOf("$"));
          if (prefix) {
            expect(html, `the prose before the fence must survive: ${technique.Id}`).toContain(prefix.slice(0, Math.min(prefix.length, 30)));
          }
          // No form-feed corruption (a \f in a JS string literal silently becomes U+000C — the escape-bug class this suite guards).
          expect(html, `the row must stay form-feed free: ${technique.Id}`).not.toContain("\f");
          // No KaTeX error markup (throwOnError:false emits a colored error span instead of failing — the suite refuses it).
          expect(html, `the row must not carry a KaTeX error span: ${technique.Id}`).not.toContain("katex-error");
        }
        // A rendered row never leaks a bare $...$ fence back into the text.
        expect(html, `the fence must not leak literally: ${technique.Id}`).not.toMatch(/>[^<]*\$[^$]+\$/);
      }
    }
    // The seven By-Content techniques' rows all carry fences today — the suite names the floor so a regression cannot hide behind an empty loop.
    expect(withMath).toBeGreaterThanOrEqual(7);
  });

  it("renders the exact equations the docs and the panel promise", () => {
    // The Jaccard fraction.
    expect(RenderMath("$J(A,B) = \\frac{\\lvert A \\cap B \\rvert}{\\lvert A \\cup B \\rvert}$")).toContain("katex");
    // The Shannon sum.
    expect(RenderMath("$H = -\\sum_i p_i \\log_2 p_i$")).toContain("katex");
    // The Hamming popcount.
    expect(RenderMath("$d(a,b) = \\mathrm{popcount}(a \\oplus b)$")).toContain("katex");
    // The Bhattacharyya root.
    expect(RenderMath("$D = \\sqrt{1 - \\sum_i \\sqrt{p_i q_i}}$")).toContain("katex");
    // The MinHash band probability.
    expect(RenderMath("$P(\\text{candidate} \\mid s) = 1 - (1 - s^4)^{16}$")).toContain("katex");
    // The Hellinger form.
    expect(RenderMath("$H(p,q) = \\sqrt{1 - \\sum_i \\sqrt{p_i q_i}}$")).toContain("katex");
  });

  it("leaves plain prose untouched and survives lone dollars", () => {
    // Plain prose passes through as text.
    expect(RenderMath("No math here.")).toBe("No math here.");
    // A lone dollar never swallows the rest of the line.
    expect(RenderMath("Costs $5 and $10 today")).toContain("Costs ");
    expect(RenderMath("Costs $5 and $10 today")).not.toContain("katex");
    // A malformed segment falls back to its literal source, never a crash.
    expect(RenderMath("broken $\\frac{$ math")).toContain("broken");
  });
});
