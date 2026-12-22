# Disclaimer

DupeXam is provided "as is", without warranty of any kind, express or implied, including but not limited to the warranties of merchantability, fitness for a particular purpose, and noninfringement. In no event shall the author or copyright holder be liable for any claim, damages, or other liability, whether in an action of contract, tort, or otherwise, arising from, out of, or in connection with the software or the use or other dealings in the software.

## File operations

DupeXam moves, trashes, and permanently deletes files in folders you explicitly grant through your browser's permission prompts. Batch file operations are inherently risky: an interrupted operation, a revoked permission mid-run, or a browser crash can leave an operation partially complete. The move disposition writes a `.recovery` manifest precisely so such situations are recoverable, but the trash and delete dispositions are explicitly not recoverable, and the interface states this before you confirm them. Always keep your own backups of data you cannot afford to lose; treat DupeXam as an assistant, not as a backup strategy.

## Platform limits

The File System Access API cannot restore a file's original modification timestamp after a move; the recovery manifest records the timestamp for your records, and the restore wizard states this limitation. Browser storage is not durable storage: clearing site data clears settings, sessions, and the operation history. The files themselves live on your disk and are untouched by browser storage changes.

## AI-assisted code

This application was produced with AI assistance under human direction. Review the code before running destructive dispositions on important data; the MIT license places the responsibility for that review on the user.

## Privacy

Privacy posture differs by surface, and each is documented in [docs/privacy.md](docs/privacy.md):

- **The workbench engine** (the `/ide/` application and the desktop app) performs no telemetry and makes no network requests of its own. All scanning, hashing, and reporting run locally; your file names, sizes, hashes, and logs never leave your machine through DupeXam.
- **The hosted GitHub Pages site** (the landing and download pages at hossambalaha.github.io/DupeXam/) carries a consent-gated Google Tag Manager measurement tag (the container loads ONLY after an explicit Allow on the consent banner; a Decline loads zero third-party scripts and sets no measurement cookies for the visit — the choice persists in localStorage) for page-visit counting and queries the GitHub Releases API to list downloads. It sets measurement cookies; see the privacy page and the cookie disclosure for details and controls.
- **Self-built artifacts** (`bun run build` or the desktop build) contain no third-party scripts by construction — the measurement tag is compile-time gated and only the official Pages deployment enables it.
- **The desktop app** checks for updates against the GitHub Releases feed only when you trigger a check, and its crash dumps are local-only and opt-in.

## No professional advice

DupeXam is a general-purpose file utility. It does not provide legal, forensic, or data-recovery advice, and its reports are not certified evidence of file system state.
