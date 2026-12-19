"use client";

/** The inline-equation renderer: a text string carrying $LaTeX$ segments splits on the dollar fences and every segment renders through KaTeX (client-side, no network) — the organizer technique panels and any prose surface share one component. Plain text renders unchanged; a malformed segment falls back to its literal source (never a thrown page). */
import * as React from "react";
import katex from "katex";

/** Render one LaTeX source to HTML (null when KaTeX refuses it — the literal text renders instead). A malformed segment never paints the red katex-error span: the throwOnError:false output is checked for the error class and rejected to the literal fallback. */
function RenderLatex(source: string): string | null {
  try {
    const html = katex.renderToString(source, { throwOnError: false, output: "html", strict: "ignore", trust: false, displayMode: false });
    // The honest absence: a parse failure surfaces as the error class — the caller renders the literal source.
    return html.includes("katex-error") ? null : html;
  } catch {
    return null;
  }
}

/** One rendered segment: either literal prose or a KaTeX span. */
function MathSegment({ source, math }: { source: string; math: boolean }) {
  if (!math) {
    return <>{source}</>;
  }
  const html = RenderLatex(source);
  if (html === null) {
    return <>{`$${source}$`}</>;
  }
  // The KaTeX output (aria + MathML + the visual spans) injected verbatim — katex.renderToString is the library's own safe HTML contract.
  return <span className="dupexam-math" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** The shared math-aware text renderer: splits on $...$ fences under Pandoc's inline-math rule — the opening $ must hug its content (no whitespace right after it), and the closing $ must hug its content (no whitespace right before it) AND not be followed by a digit. A currency pair like "Costs $5 and $10 today" never pairs into bogus math under that rule; an unmatched or loosely-spaced $ stays literal prose. */
export function MathText({ children }: { children: string }) {
  // The segment walk (a leading/trailing/unpaired/loose $ stays literal — a lone dollar in prose never swallows the rest of the line).
  const segments: { source: string; math: boolean }[] = [];
  let plain = "";
  let index = 0;
  while (index < children.length) {
    const open = children.indexOf("$", index);
    if (open < 0) {
      plain += children.slice(index);
      break;
    }
    // The Pandoc opener rule: a $ followed by whitespace (or end-of-string) is prose currency, not a fence.
    if (open + 1 >= children.length || /\s/.test(children[open + 1])) {
      plain += children.slice(index, open + 1);
      index = open + 1;
      continue;
    }
    // The closer search: the next $ that hugs its content from the left AND is not followed by a digit ("$5 and $10" stays prose — the second $ is followed by 1).
    let close = -1;
    for (let probe = open + 1; probe < children.length; probe += 1) {
      if (children[probe] !== "$") {
        continue;
      }
      const hugsLeft = !/\s/.test(children[probe - 1]);
      const followedByDigit = probe + 1 < children.length && /\d/.test(children[probe + 1]);
      if (hugsLeft && !followedByDigit) {
        close = probe;
        break;
      }
    }
    if (close < 0 || close === open + 1) {
      // No honest closer (or an empty $$ fence) — the dollar stays literal prose.
      plain += children.slice(index, open + 1);
      index = open + 1;
      continue;
    }
    // The text BEFORE the fence joins the plain run (the old walk dropped everything between index and the opener — the prose in front of every equation vanished).
    plain += children.slice(index, open);
    if (plain) {
      segments.push({ source: plain, math: false });
      plain = "";
    }
    segments.push({ source: children.slice(open + 1, close), math: true });
    index = close + 1;
  }
  if (plain) {
    segments.push({ source: plain, math: false });
  }
  return (
    <>
      {segments.map((segment, position) => (
        <MathSegment key={position} source={segment.source} math={segment.math} />
      ))}
    </>
  );
}
