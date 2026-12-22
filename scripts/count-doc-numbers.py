#!/usr/bin/env python3
"""Count the tree's real numbers and render the docs' coverage chart.

The counts are produced from the repository itself — never typed by hand:
the test-suite chart (docs/developer/testing.md) draws one bar per unit
suite with the number of `it(`/`test(` cases parsed from each file, and the
console output cross-checks the totals the documentation claims (the suites,
the test cases, the docs pages, the mermaid diagrams). A chart of hand-typed
numbers is a defect; this generator is the single source of every figure it
draws.
"""

import os
import re

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.font_manager as fm

# The font registration (the sandbox's Chinese-capable face + DejaVu — the same pair the charts rule names).
for candidate in ("/usr/share/fonts/truetype/chinese/NotoSansSC-Regular.ttf",):
    if os.path.isfile(candidate):
        fm.fontManager.addfont(candidate)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
DOCS_STATIC = os.path.join(PROJECT_ROOT, "docs", "_static")
TESTS_DIR = os.path.join(PROJECT_ROOT, "tests")
DOCS_DIR = os.path.join(PROJECT_ROOT, "docs")

if not os.path.isdir(TESTS_DIR):
    raise SystemExit(f"tests directory not found at {TESTS_DIR}")

# ── The counted inputs ──────────────────────────────────────────────
CASE_RE = re.compile(r"^\s*(?:it|test)\s*[(\"']", re.MULTILINE)
# The `it.each(<table>)` expansion: a table-driven case line runs once per ELEMENT at
# runtime (the suite's total would silently under-report otherwise — 366 parsed vs 369
# run when the three worker-asset cases ride one .each line). The table arrives inline
# (`it.each([...])`) or by identifier (`it.each(WORKER_ASSETS)` over a same-file const).
EACH_RE = re.compile(r"^\s*(?:it|test)\.each\s*\(\s*([A-Za-z_$][\w$]*|[\[{])", re.MULTILINE)
IDENT_ARRAY_RE_CACHE = {}


def CountArrayElements(body):
    """Count the elements of an array-literal body (commas at bracket depth 0)."""
    if not body.strip():
        return 0
    depth = 0
    commas = 0
    in_string = None
    for char in body:
        if in_string:
            if char == in_string:
                in_string = None
        elif char in "\"'`":
            in_string = char
        elif char in "[{(":
            depth += 1
        elif char in "]})":
            depth -= 1
        elif char == "," and depth == 0:
            commas += 1
    # A trailing comma after the last element is style, not an element.
    return commas if body.rstrip().endswith(",") else commas + 1


def CountCases(path):
    """Count the `it(` / `test(` declarations in one suite file, expanding `.each` tables."""
    text = open(path, encoding="utf-8").read()
    total = len(CASE_RE.findall(text))
    for match in EACH_RE.finditer(text):
        argument = match.group(1)
        if argument.startswith("[") or argument.startswith("{"):
            # The inline form: bracket-match the table, then count its elements/keys.
            closer = "]" if argument.startswith("[") else "}"
            depth = 1
            index = match.end()
            while index < len(text) and depth > 0:
                if text[index] == argument[0]:
                    depth += 1
                elif text[index] == closer:
                    depth -= 1
                index += 1
            table = text[match.end():index - 1]
            if argument.startswith("["):
                total += CountArrayElements(table)
            else:
                # The object form: each top-level key is one case.
                total += len(re.findall(r"^\s{2,}[\w$]+\s*:", table, re.MULTILINE)) or 1
        else:
            # The identifier form: resolve `const <ID> = [...]` in the same file.
            if path not in IDENT_ARRAY_RE_CACHE:
                IDENT_ARRAY_RE_CACHE[path] = {
                    name: body for name, body in re.findall(
                        r"const\s+([A-Za-z_$][\w$]*)\s*=\s*\[(.*?)\n\]", text, re.DOTALL
                    )
                }
            table = IDENT_ARRAY_RE_CACHE[path].get(argument)
            total += CountArrayElements(table) if table is not None else 1
    return total


suites = []
for name in sorted(os.listdir(TESTS_DIR)):
    if name.endswith((".test.ts", ".test.tsx")):
        path = os.path.join(TESTS_DIR, name)
        suites.append((name.replace(".test.ts", "").replace(".test.tsx", ""), CountCases(path)))
total_cases = sum(count for _, count in suites)

# The docs counts (the same numbers index.md's quick-facts table claims) — the walk is RECURSIVE
# over docs/ (the top-level pages, guide/, reference/ and developer/), so the console totals match
# the 27-page claim the testing page carries (the old flat listdir counted the 11 top-level pages
# only and silently under-reported both totals the docs claimed).
docs_pages = 0
mermaid_blocks = 0
for base, _dirs, names in os.walk(DOCS_DIR):
    for name in names:
        if name.endswith(".md"):
            docs_pages += 1
            text = open(os.path.join(base, name), encoding="utf-8").read()
            mermaid_blocks += text.count("```{mermaid}") + text.count("```mermaid")

print(f"suites: {len(suites)} · test cases: {total_cases} · docs pages: {docs_pages} · mermaid diagrams: {mermaid_blocks}")

# ── The counted picker registries ───────────────────────────────────
# The Extensions/Exclude picker chart (docs/guide/scanning.md) draws one bar per
# extension GROUP with the number of tokens the group writes — counted from the
# EXTENSION_ITEMS registry in src/components/dupexam/scan-view.tsx, never typed
# by hand (the same single-source rule the suite chart follows).
SCAN_VIEW_PATH = os.path.join(PROJECT_ROOT, "src", "components", "dupexam", "scan-view.tsx")
extension_groups = []
exclude_item_count = 0
if os.path.isfile(SCAN_VIEW_PATH):
  scan_view = open(SCAN_VIEW_PATH, encoding="utf-8").read()
  # The EXTENSION_ITEMS block (from its declaration to the closing bracket line).
  block_match = re.search(r"const EXTENSION_ITEMS: PickItem\[\] = \[(.*?)\n\]", scan_view, re.DOTALL)
  if block_match:
    for item_match in re.finditer(r'\{ Id: "([^"]+)", Label: "([^"]+)", Hint: "([^"]*)", Tokens: \[(.*?)\] \}', block_match.group(1)):
      group_id, group_label, group_hint, tokens_raw = item_match.groups()
      token_count = len(re.findall(r'"[^"]+"', tokens_raw))
      extension_groups.append((group_label, token_count, group_hint))
  # The EXCLUDE_ITEMS registry size (the one number the scanning guide's table claims).
  exclude_match = re.search(r"const EXCLUDE_ITEMS: PickItem\[\] = \[(.*?)\n\]", scan_view, re.DOTALL)
  if exclude_match:
    exclude_item_count = len(re.findall(r'\{ Id: "', exclude_match.group(1)))
print(f"extension groups: {len(extension_groups)} · exclude items: {exclude_item_count}")

# ── The charts ──────────────────────────────────────────────────────
plt.rcParams["font.sans-serif"] = ["Noto Sans SC", "DejaVu Sans"]
plt.rcParams["axes.unicode_minus"] = False

fig, ax = plt.subplots(figsize=(9.5, 5.2), constrained_layout=True)
labels = [label for label, _ in suites]
values = [count for _, count in suites]
bars = ax.bar(labels, values, color="#059669", edgecolor="#047857", linewidth=0.6)
ax.set_title(f"Test cases per suite — {len(suites)} suites, {total_cases} cases, counted from tests/", fontsize=13, pad=12)
ax.set_ylabel("Test cases")
ax.set_ylim(0, max(values) * 1.18)
ax.grid(axis="y", linestyle="--", alpha=0.25)
ax.tick_params(axis="x", rotation=38)
for bar, value in zip(bars, values):
    ax.annotate(str(value), xy=(bar.get_x() + bar.get_width() / 2, value), xytext=(0, 3), textcoords="offset points", ha="center", fontsize=9, color="#374151")
for spine in ("top", "right"):
    ax.spines[spine].set_visible(False)

os.makedirs(DOCS_STATIC, exist_ok=True)
out = os.path.join(DOCS_STATIC, "test-suite-coverage.png")
fig.savefig(out, dpi=160)
print(f"chart written: {out}")

# The picker-coverage chart — one horizontal bar per extension group (the token
# count its tick writes into the Extensions field), with the exclude registry's
# size in the caption. Counted from scan-view.tsx on every run.
if extension_groups:
  fig2, ax2 = plt.subplots(figsize=(9.5, 5.0), constrained_layout=True)
  group_labels = [label for label, _, _ in extension_groups]
  group_values = [count for _, count, _ in extension_groups]
  group_hints = [hint for _, _, hint in extension_groups]
  bars2 = ax2.barh(group_labels[::-1], group_values[::-1], color="#059669", edgecolor="#047857", linewidth=0.6)
  ax2.set_title(f"Extensions the picker's groups write — {sum(group_values)} tokens across {len(extension_groups)} groups, counted from scan-view.tsx", fontsize=12, pad=12)
  ax2.set_xlabel("Extensions per group (the tokens one tick writes)")
  ax2.set_xlim(0, max(group_values) * 1.22)
  ax2.grid(axis="x", linestyle="--", alpha=0.25)
  for bar, value, hint in zip(bars2, group_values[::-1], group_hints[::-1]):
    ax2.annotate(f"{value} — {hint}", xy=(value, bar.get_y() + bar.get_height() / 2), xytext=(5, 0), textcoords="offset points", va="center", fontsize=8, color="#374151")
  for spine in ("top", "right"):
    ax2.spines[spine].set_visible(False)
  out2 = os.path.join(DOCS_STATIC, "picker-coverage.png")
  fig2.savefig(out2, dpi=160)
  print(f"chart written: {out2}")

# The docs-coverage chart — every page's counted visual aids (markdown table rows
# and mermaid diagrams), stacked per page, counted from the docs tree itself. The
# documentation's own design standard (tables for every enumeration, mermaid for
# every flow) is measurable, so the chart measures it: a page with a zero-height
# diagram bar names itself as the next page to diagram.
docs_coverage = []
for base, _dirs, names in os.walk(DOCS_DIR):
  for name in names:
    if not name.endswith(".md"):
      continue
    path = os.path.join(base, name)
    text = open(path, encoding="utf-8").read()
    page_mermaid = text.count("```{mermaid}") + text.count("```mermaid")
    # The table rows: lines that begin with "|" inside table fences — header, separator and body rows all count (the honest density signal).
    page_table_rows = len(re.findall(r"^\|", text, re.MULTILINE))
    docs_coverage.append((os.path.relpath(path, DOCS_DIR), page_mermaid, page_table_rows))
docs_coverage.sort(key=lambda entry: entry[1] * 1000 + entry[2])
fig3, ax3 = plt.subplots(figsize=(10.5, 6.4), constrained_layout=True)
page_labels = [entry[0] for entry in docs_coverage]
mermaid_values = [entry[1] for entry in docs_coverage]
table_values = [entry[2] for entry in docs_coverage]
table_bar = ax3.barh(page_labels, table_values, color="#a7f3d0", edgecolor="#6ee7b7", linewidth=0.5, label="Table rows")
mermaid_bar = ax3.barh(page_labels, mermaid_values, left=table_values, color="#059669", edgecolor="#047857", linewidth=0.5, label="Mermaid diagrams")
ax3.set_title(f"Visual aids per docs page — {sum(table_values)} table rows and {sum(mermaid_values)} mermaid diagrams across {len(docs_coverage)} pages, counted from docs/", fontsize=12, pad=12)
ax3.set_xlabel("Counted visual aids (the bars grow rightward: tables first, diagrams on top)")
ax3.legend(loc="lower right", frameon=False)
ax3.grid(axis="x", linestyle="--", alpha=0.25)
for spine in ("top", "right"):
  ax3.spines[spine].set_visible(False)
out3 = os.path.join(DOCS_STATIC, "docs-coverage.png")
fig3.savefig(out3, dpi=160)
print(f"chart written: {out3}")
