# Security Policy

## Supported versions

Only the latest tagged release receives security fixes.

## Reporting a vulnerability

Report vulnerabilities privately through the repository's security advisory feature or by contacting the maintainer directly. Please include a description of the issue, reproduction steps, and any proof of concept. Reports are reviewed promptly; please avoid public disclosure until a fix is published so users of the app are not put at risk in the interim.

## Security model

DupeXam is deliberately conservative by construction:

- **No network.** The application makes zero network requests at runtime (the head declares no external endpoints, and the CSP forbids them: `default-src 'none'`). Scanning, hashing, selection, and every disposition happen entirely in the browser.
- **No secrets.** No API keys, tokens, or passwords exist anywhere in the codebase; the `.env.example` file is included as a documented placeholder precisely to state that no environment variables are used.
- **Explicit grants only.** Folder access exists solely through the browser's permission prompts; DupeXam can never open a location the user did not grant, and stored directory handles re-request permission per browser policy.
- **Destructive actions are guarded.** Permanent deletion requires typing the word DELETE; trash and delete dialogs state their non-recoverability; the move path writes a checksum-protected recovery manifest before it is needed.
- **No `eval`.** The worker pool is built from a static source string (blob workers) and the page CSP disallows evaluation; the incremental SHA-256 implementation is ordinary code verified against the published FIPS 180-4 test vectors by `scripts/dupexam/TestSha256.js`.
- **Input handling.** All dynamic text is escaped before it is inserted into the interface, and recovery manifests are rejected unless their SHA-256 manifest checksum matches their contents.
- **Threats on local files.** Because the page can read granted folders, do not load DupeXam from an origin you do not trust; the canonical deployment is the project's own GitHub Pages site, and the local `index.html` works from disk.
