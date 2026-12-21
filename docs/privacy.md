# Privacy

```{admonition} TL;DR
:class: tip
DupeXam is local-first: this page documents what never leaves your machine — file contents (hashed in Web Workers), paths and metadata (page memory, localStorage, IndexedDB), logs and recovery manifests (folders you picked), and crash details (the in-app log view, with no telemetry, analytics or crash reporter). The application is fully self-contained with no CDN, fonts, or network calls, and the CSP blocks every outbound connect source except the page's own origin. The six-row data table maps every byte to its location with an 'ever uploaded' column that reads No throughout, and the clearing section names the three real reset surfaces — the operation-history CSV export, the Settings footer Reset, and the browser's site-data clearing.
```

{guilabel} DupeXam is local-first: no file, hash, path, or log ever leaves your machine.

## What never leaves

- File contents — hashing happens in browser Web Workers over handles you granted.
- File paths and metadata — stored only in page memory and `localStorage`/IndexedDB per site.
- Operation logs and recovery manifests — written to folders you picked, readable only by you.
- Crash and error details — the in-app log view; there is no telemetry, no analytics, and no crash reporter.

## What the page loads

The application is fully self-contained: no CDN, no fonts, no network calls of any kind about your files or your actions inside the workbench. The service worker caches the page itself for offline use when hosted over http(s).

One honest exception lives at the SITE level, not the app level: the hosted pages (the GitHub Pages landing and download pages) can carry a Google Tag Manager measurement tag (`GTM-K56HXBJ6`) so site visits can be counted — but the tag loads ONLY after you answer the consent banner and choose Allow; a Decline (or no answer) loads zero third-party scripts and sets no measurement cookies for the whole visit. The tag then loads `googletagmanager.com`'s script and talks to Google's analytics endpoints — those two origins are the ONLY outbound script/connect allowances the page's CSP carries. The measurement runs on the lawful basis of the visitor's CONSENT (GDPR Art. 6(1)(a)) — granted through the banner, withdrawable any time through the same choice, and honored for a year on this device. The tag sees the site's pages (URLs, referrers, browser basics); it never sees, and can never see, anything the workbench reads from your folders — file contents, paths, sizes, digests and results never leave the page, exactly as the table below states. The tag ships ONLY in the official GitHub Pages build: the measurement flag is compile-time gated (`NEXT_PUBLIC_SITE_MEASUREMENT`), so the desktop app, every self-built artifact (`bun run build`), and the `/ide/` workbench route carry no third-party script by construction. The `/ide/` workbench page mounts no consent banner and no tag at all — the measurement surface is the marketing pages only.

## Where every byte lives

| Data | Location | Ever uploaded |
| --- | --- | --- |
| File contents | Read from granted roots into page memory, hashed in Web Workers | No |
| Paths, sizes, digests, scores | Page memory (the results) | No |
| Settings, theme, layout, presets | `localStorage` (`dupexam.*`) | No |
| Sessions, operation history, scan checkpoints, manifest copies | IndexedDB (`DupeXam`) | No |
| Recovery manifests, operation logs | Folders you picked on disk | No |
| The page itself | The service worker cache (http/https hosting) | Fetched once from your origin |
| Site visit counts | The Google Tag Manager tag (`GTM-K56HXBJ6`) on the hosted marketing pages, only after an explicit Allow | URLs/referrers/browser basics only — never any file data |

```mermaid
flowchart LR
    R[Your granted folders] -->|bytes read only| W[Web Workers<br/>hash + verify]
    W -->|digests| M[Page memory<br/>the results]
    M -->|settings, history, checkpoints| LS[localStorage + IndexedDB<br/>this machine only]
    M -.->|nothing| N((The network))
    style N fill:#cf222e,color:#fff
    style R fill:#059669,color:#fff
```

The red node is the point: no arrow reaches it. The CSP header blocks every outbound connect source except the page's own origin, so the diagram is enforced by the browser, not by promise.

## Clearing data

The real clearing surfaces: Tools ▸ Operation history (every audited move, trash, delete and restore, with the CSV export that takes the audit trail out of the browser), the Settings footer's Reset (every setting back to its defaults), and the browser's own site-data clearing — the "cookies and site data" control is what empties the local stores: settings in `localStorage`, and sessions, remembered folders, checkpoints and operation history in IndexedDB. Data lives per site: a different origin (or `file://`) is a fresh profile by browser design.
