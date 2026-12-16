# Sphinx configuration for the DupeXam documentation build.
import os
import sys

# The project identity.
project = "DupeXam"
project_copyright = "2026, Hossam Magdy Balaha"
author = "Hossam Magdy Balaha"

# Version handling.
version = "0.1.0"
release = "0.1.0"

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
html_theme_options = {
    "source_repository": "https://github.com/HossamBalaha/DupeXam",
    "source_directory": "docs/",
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

# GitHub pages hints.
html_baseurl = "https://hossambalaha.github.io/DupeXam/"

# Options for the linkcheck builder.
linkcheck_ignore = []

# Keep the glossary of every guide page one click away.
myst_heading_anchors = 3

# Suppress warnings for the intentionally simple layout.
exclude_patterns = ["_build", "Thumbs.db", ".DS_Store"]
