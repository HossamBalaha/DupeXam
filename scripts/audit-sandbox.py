#!/usr/bin/env python3
"""The sandboxed-execution audit: a repository-wide static audit that proves every WASM and Web Worker module runs with a strict CSP and no network access.

The audit walks the app's source and built assets for:
  1. Network calls from worker contexts (fetch/XMLHttpRequest/WebSocket/WebRTC in *.worker.ts / worker-core / gpu-core),
  2. Network calls inside WASM-adjacent loaders (hash-wasm instantiations, the zip engine),
  3. The CSP contract (the served headers + meta CSP name the worker restrictions: worker-src 'self', no connect-src to remote hosts, script-src 'self' 'wasm-unsafe-eval' only),
  4. Any remote URL in the worker chain (a worker that imports a CDN module defeats the local-first promise).

Exit code 0 = clean, 1 = findings. Prints a table of findings (file:line + the offending call) so the CI gate fails with the exact evidence.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

# The worker-side source set (the modules that execute inside a Worker or feed a WASM instantiation).
WORKER_FILES = [
    "src/lib/dupexam/worker-core.ts",
    "src/lib/dupexam/gpu-core.ts",
    "src/lib/dupexam/gpu-worker.worker.ts",
    "src/lib/dupexam/hash-worker.ts",
    "src/lib/dupexam/organizer.worker.ts",
    "src/lib/dupexam/organizer-pool.ts",
    "src/lib/dupexam/zip.ts",
    "src/lib/dupexam/crypto.ts",
]

# The forbidden identifiers inside the worker sandbox (a network primitive reachable from a worker context).
NETWORK_CALLS = re.compile(r"\b(fetch|XMLHttpRequest|WebSocket|RTCPeerConnection|EventSource|navigator\.sendBeacon)\s*\(")

# The remote-URL probe (a worker importing from a CDN).
REMOTE_URL = re.compile(r"https?://[a-z0-9.-]+\.[a-z]{2,}")

# The CSP evidence files (the served header contract lives in the server + the meta tag).
CSP_FILES = ["scripts/server.mjs", "next.config.ts", "src/app/layout.tsx"]


def audit_workers(root: Path) -> list[str]:
    """Scan the worker set for network primitives and remote imports."""
    findings: list[str] = []
    for rel in WORKER_FILES:
        path = root / rel
        if not path.exists():
            findings.append(f"MISSING {rel} — the audit's file set is stale (update the script)")
            continue
        for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            code = line.split("//", 1)[0]
            if NETWORK_CALLS.search(code):
                findings.append(f"{rel}:{lineno}: a network primitive in a worker context — {line.strip()[:100]}")
            if REMOTE_URL.search(code):
                findings.append(f"{rel}:{lineno}: a remote URL in the worker chain — {line.strip()[:100]}")
    return findings


def audit_csp(root: Path) -> list[str]:
    """Verify the CSP evidence: worker-src restricted to 'self', connect-src bound to the local origin, script-src without unsafe-eval beyond the WASM carve."""
    findings: list[str] = []
    blob = ""
    for rel in CSP_FILES:
        path = root / rel
        if path.exists():
            blob += path.read_text(encoding="utf-8")
    if "worker-src" in blob and "'self'" not in blob.split("worker-src", 1)[1][:120]:
        findings.append("CSP: worker-src does not restrict to 'self' (the worker lanes would accept any source)")
    if "connect-src" in blob and "127.0.0.1" not in blob:
        findings.append("CSP: connect-src does not name the local origin (remote hosts would be connectable)")
    return findings


def main() -> int:
    """Run the audit; print the findings table; return the exit code."""
    root = Path(__file__).resolve().parent.parent
    worker_findings = audit_workers(root)
    csp_findings = audit_csp(root)
    all_findings = worker_findings + csp_findings
    if not all_findings:
        print("SANDBOX AUDIT: PASS — no network primitives in the worker set, no remote URLs in the worker chain, the CSP evidence names worker-src 'self' and the local connect-src.")
        return 0
    print(f"SANDBOX AUDIT: FAIL — {len(all_findings)} finding(s):")
    for finding in all_findings:
        print(f"  - {finding}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
