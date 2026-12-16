# Security policy

```{admonition} TL;DR
:class: tip
The security policy for the supported 0.1.x line: report vulnerabilities through the private reporting channel on the repository or the maintainer's contact page, never a public issue. The threat model covers six risks with their mitigations — phishing pages (CSP default-src 'self'), malicious .recovery files (marker, format-version and SHA-256 checksum validation), stale permissions (re-prompts, re-queried stored handles), XSS (EscapeHtml on every interpolation), framing (a JS frame-buster), and the desktop shell (origin-checked IPC and a scheme-gated openExternal). Read it before filing a report or evaluating the local-only model.
```

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Reporting a vulnerability

Please do not open a public issue for security problems. Use the private reporting channel on this repository (Security → Report a vulnerability), or contact the maintainer through the portfolio contact page. Include the steps, the affected file, and a proof of concept when possible.

## Threat model

DupeXam runs entirely in your browser against folders you explicitly grant. The relevant risks and mitigations:

```{mermaid}
flowchart TD
    U[You — the only principal<br/>no server, no account, no upload] --> GR[An explicit folder grant<br/>File System Access API / directory input]
    GR --> APP[The app on the granted roots only]
    P[Phishing page] -- blocked by --> CSP[The CSP: default-src 'self'<br/>'unsafe-inline' only for the framework bootstrap]
    F[Framing] -- broken by --> FB[The JS frame-buster on the public pages]
    M[A malicious .recovery file] -- rejected by --> VAL[Marker + format-version + SHA-256<br/>manifest checksum validation]
    ST[Stale permissions] -- surfaced by --> RP[The browser re-prompt,<br/>stored handles are re-queried, never assumed]
    X[XSS payloads] -- neutralized by --> ESC[EscapeHtml on every interpolation<br/>+ the CSP origin blocks]
    DESK[The desktop shell] -- guarded by --> IPC[Origin-checked IPC, http(s)-gated<br/>openExternal, no external loads in-window]
    style U fill:#059669,color:#fff
    style APP fill:#059669,color:#fff
```

- **Phishing page**: always open the app from the official Pages URL or your own copy; the page's CSP blocks third-party script and connect origins (`default-src 'self'`), with `'unsafe-inline'` retained for the framework's inline bootstrap — the static export cannot carry a nonce.
- **Malicious recovery files**: the loader validates the application marker, format version, and SHA-256 manifest checksum; a tampered file is rejected.
- **Stale permissions**: the browser re-prompts before write actions; the app re-queries stored directory handles and never assumes a grant persists.
- **XSS**: every interpolated string in the interface passes through `EscapeHtml`; the CSP blocks third-party origins (`default-src 'self'`) — `'unsafe-inline'` stays for the framework's inline bootstrap (a static export cannot carry a nonce), so the escaping layer, not the CSP alone, is the inline defense.
- **Framing and the desktop shell**: the static export cannot deliver `X-Frame-Options` (GitHub Pages strips headers), so the public pages carry a JS frame-buster that breaks the page out of any embedding frame; the desktop shell adds origin-checked IPC guards (the OS-trash bridge rejects any sender that is not the exact local app origin), a scheme-gated `openExternal` (only http(s) URLs reach the system browser), and a window-open policy that never loads external links inside the privileged window.
