#!/usr/bin/env python3
"""Generate the docs' RSS/Atom feed from CHANGELOG.md (the release-notes feed contract: zero hardcoded entries — every item is the changelog's own dated section; RFC 822 dates; escaped text)."""
import email.utils
import html
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
CHANGELOG = ROOT / "CHANGELOG.md"
OUT = ROOT / "docs" / "_static" / "releases.xml"


def main() -> int:
    text = CHANGELOG.read_text(encoding="utf-8")
    items = []
    for match in re.finditer(r"## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})\n(.*?)(?=\n## \[|\Z)", text, re.S):
        version, date, body = match.group(1), match.group(2), match.group(3).strip()
        iso = f"{date}T00:00:00Z"
        items.append(f"""  <item>
    <title>DupeXam {version}</title>
    <link>https://dupexam.readthedocs.io/en/latest/changelog/{version}.html</link>
    <guid isPermaLink="true">https://dupexam.readthedocs.io/en/latest/changelog/{version}.html</guid>
    <pubDate>{email.utils.format_datetime(__import__("datetime").datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=__import__("datetime").timezone.utc))}</pubDate>
    <description>{html.escape(body[:2000])}</description>
  </item>""")
    feed = f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>DupeXam release notes</title>
  <link>https://dupexam.readthedocs.io/en/latest/release-notes/</link>
  <description>The dated DupeXam releases, fed from CHANGELOG.md.</description>
{chr(10).join(items)}
</channel></rss>
"""
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(feed, encoding="utf-8")
    print(f"releases.xml: {len(items)} items")
    return 0


if __name__ == "__main__":
    sys.exit(main())
