# Sphinx configuration for the DupeXam documentation build.
import os
import sys

# The project identity.
project = "DupeXam"
project_copyright = "2026, Hossam Magdy Balaha"
author = "Hossam Magdy Balaha"

# Version handling. The version is NOT typed by hand — it is read from the
# repository's package.json (the same single source of truth the app, the
# update check and CITATION.cff follow), so the docs always ship the version
# the code carries and a stale hand-typed number can never drift from the
# shipped release again.
import json
import pathlib

try:
    _package = json.loads(
        (pathlib.Path(__file__).resolve().parent.parent / "package.json")
        .read_text(encoding="utf-8")
    )
    _package_version = str(_package.get("version", "")).strip()
except Exception:
    _package_version = ""

# The short X.Y version and the full version, including alpha/beta/rc tags.
version = _package_version or "0.2.0"
release = _package_version or "0.2.0"

# The version surfaced to every page as {{ dupeXamVersion }} through the
# MyST substitution extension (single source of truth: package.json).
myst_enable_extensions = ["substitution"]
myst_substitutions = {
    "dupeXamVersion": _package_version or "0.2.0",
}

# The extensions that power cross-references and navigation.
extensions = [
    "myst_parser",
    "sphinx.ext.githubpages",
    # Mermaid diagrams: the pipeline, disposition and recovery flows render as figures (sphinxcontrib-mermaid ships the mermaid runtime through the docs build).
    "sphinxcontrib.mermaid",
]

# MyST markdown settings so docs pages can be written as markdown.
source_suffix = {
    ".md": "markdown",
    ".rst": "restructuredtext",
}

# The mermaid fence directive: ```mermaid blocks render as DIAGRAMS through
# sphinxcontrib-mermaid instead of falling back to code blocks with an unknown lexer
# (the build used to warn "Pygments lexer name 'mermaid' is not known" and ship
# plain code fences). A page that must SHOW a fence inside a code sample uses a
# four-backtick outer fence.
myst_fence_as_directive = ["mermaid"]

# The mermaid runtime version (pinned for reproducible docs builds — the default
# "latest" would silently change the rendered diagrams between builds).
mermaid_version = "10.9.3"
mermaid_init_js = "mermaid.initialize({ securityLevel: 'loose', startOnLoad: true });"

# The theme: Furo, matching the sibling projects' documentation.
html_theme = "furo"
html_title = "DupeXam"

# The app icon (the DupeXam mark) — the browser TAB icon and the SIDEBAR LOGO
# above the project name, copied from public/ into docs/_static (96px favicon,
# 192px sidebar logo) so the docs ship the exact app icon assets.
html_favicon = "_static/favicon.png"
html_logo = "_static/logo.png"

html_theme_options = {
    "source_repository": "https://github.com/HossamBalaha/DupeXam",
    "source_branch": "main",
    "source_directory": "docs/",
    "top_of_page_buttons": ["view", "edit"],
    "light_css_variables": {
        "color-brand-primary": "#059669",
        "color-brand-content": "#047857",
    },
    "dark_css_variables": {
        "color-brand-primary": "#10b981",
        "color-brand-content": "#34d399",
    },
}

# Extra files copied to the output.
html_static_path = ["_static"]
html_css_files = ["extra.css"]
html_extra_path = []

# Canonical URL of the published docs (ReadTheDocs).
html_baseurl = "https://dupexam.readthedocs.io/"

# Options for the linkcheck builder.
linkcheck_ignore = []

# Keep the glossary of every guide page one click away.
myst_heading_anchors = 3

# Suppress warnings for the intentionally simple layout.
exclude_patterns = ["_build", "Thumbs.db", ".DS_Store"]
