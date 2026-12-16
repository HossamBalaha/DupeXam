/** The picker contracts: the multi-pick picker grammar (the stay-open tick lists), the size-field
 * unit decomposition (the input + unit-list design), and the picker registries the sidebar and the
 * settings dialog both render. */
import { describe, expect, it } from "vitest";
import { DecomposeSize, EXCLUDE_ITEMS, RemoveLeaf, SplitTokens, TokenLeaves } from "@/components/dupexam/scan-view";

describe("the multi-pick picker grammar", () => {
  it("splits a pattern field on commas outside brace groups ({a,b} keeps its commas)", () => {
    expect(SplitTokens("node_modules, .git, {build,dist}")).toEqual(["node_modules", ".git", "{build,dist}"]);
  });
  it("expands a brace token into its leaves and keeps a plain token whole", () => {
    expect(TokenLeaves("{node_modules,.git}")).toEqual(["node_modules", ".git"]);
    expect(TokenLeaves("node_modules")).toEqual(["node_modules"]);
  });
  it("unticks a leaf from a brace group and collapses a single survivor out of the braces", () => {
    expect(RemoveLeaf(["{node_modules,.git}"], "node_modules")).toEqual([".git"]);
  });
  it("unticks the last leaf of a brace group and leaves an empty list", () => {
    expect(RemoveLeaf(["{build,dist}"], "dist")).toEqual(["build"]);
    expect(RemoveLeaf(["build"], "build")).toEqual([]);
  });
  it("a plain token matching the leaf drops whole; other tokens survive", () => {
    expect(RemoveLeaf(["node_modules", ".git"], "node_modules")).toEqual([".git"]);
  });
  it("the tick round-trip: add every leaf then untick them one by one returns to the empty field", () => {
    const tokens: string[] = [];
    EXCLUDE_ITEMS.slice(0, 4).forEach((item) => {
      item.Tokens.forEach((token) => {
        if (!tokens.some((entry) => entry.toLowerCase() === token.toLowerCase())) {
          tokens.push(token);
        }
      });
    });
    expect(tokens.length).toBe(4);
    tokens.slice().forEach((token) => {
      RemoveLeaf(tokens, token).forEach((rebuilt) => {
        // The surviving list never carries the removed leaf again.
        expect(TokenLeaves(rebuilt).map((leaf) => leaf.toLowerCase())).not.toContain(token.toLowerCase());
      });
      const next = RemoveLeaf(tokens, token);
      tokens.length = 0;
      next.forEach((entry) => tokens.push(entry));
    });
    expect(tokens).toEqual([]);
  });
});

describe("the size-field unit decomposition (the input + unit list design)", () => {
  it("zero and non-finite amounts stay in bytes", () => {
    expect(DecomposeSize(0)).toEqual({ amount: "0", unit: "B" });
    expect(DecomposeSize(Number.NaN)).toEqual({ amount: "0", unit: "B" });
  });
  it("1536 bytes read as 1.5 KB (the largest fitting unit wins)", () => {
    expect(DecomposeSize(1536)).toEqual({ amount: "1.5", unit: "KB" });
  });
  it("whole amounts never carry decimals", () => {
    expect(DecomposeSize(1024)).toEqual({ amount: "1", unit: "KB" });
    expect(DecomposeSize(1024 * 1024)).toEqual({ amount: "1", unit: "MB" });
  });
  it("the ladder tops out at TB", () => {
    expect(DecomposeSize(3 * 1024 ** 4)).toEqual({ amount: "3", unit: "TB" });
  });
});

describe("the picker registries", () => {
  it("every exclude item carries an id, a label and at least one token", () => {
    EXCLUDE_ITEMS.forEach((item) => {
      expect(item.Id.length).toBeGreaterThan(0);
      expect(item.Label.length).toBeGreaterThan(0);
      expect(item.Tokens.length).toBeGreaterThan(0);
    });
  });
  it("no two exclude items write the same token (an untick never ambushes another item)", () => {
    const seen = new Set<string>();
    EXCLUDE_ITEMS.forEach((item) => {
      item.Tokens.forEach((token) => {
        const key = token.toLowerCase();
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      });
    });
  });
});
