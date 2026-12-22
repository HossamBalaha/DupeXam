# Terms of use

```{admonition} TL;DR
:class: tip
DupeXam is free software under MIT, provided as is, with no warranty. The hosted pages and the desktop builds are usable without an account and without payment. The donation link is a voluntary tip, not a purchase — tips buy nothing and are non-refundable by the project. Destructive dispositions act on YOUR folders at YOUR confirmation; the recovery manifest makes moves reversible and the delete gate is typed — but your own backups remain your responsibility.
```

{guilabel} Short, plain terms — the project is an individual, non-commercial open-source effort.

## Acceptance

Using the hosted site (the landing, download, and workbench pages at hossambalaha.github.io/DupeXam/), or downloading and running a DupeXam build, means you accept these terms. If you do not accept them, do not use the software.

## The license

The code is licensed under the MIT license — the full grant and its conditions are in the `LICENSE` file. These terms do not narrow the license: the license governs the code, and these terms govern the use of the hosted service and the distributed binaries.

The grant and its edges in one table — what MIT gives you over the code, and what stays outside the grant:

| What the MIT license grants | What it does not grant |
| --- | --- |
| Use, copy, modify, and distribute the code | The DupeXam name, branding, and logo — those belong to the project's IP notice |
| Sublicense and sell copies, including under other terms | Any warranty — the software is provided "as is" |
| Private use and commercial use alike, without royalty | Any liability of the maintainer for claims or damages |

The reservation layer above is stated in the IP notice (see the read-more table at the bottom of this page); the warranty and liability edges are stated in the `LICENSE` file and the disclaimer it points to.

## No warranty

The software is provided "as is", without warranty of any kind, express or implied — including merchantability, fitness for a particular purpose, and noninfringement. The limitation of liability is stated in [DISCLAIMER.md](https://github.com/HossamBalaha/DupeXam/blob/main/DISCLAIMER.md) and applies to these terms.

## Your responsibilities

| You | DupeXam |
| --- | --- |
| Grant only folders you own or are authorized to act on | Processes only the folders you grant |
| Review selection strategies and the dry-run preview before confirming a disposition | Offers dry runs, previews, and confirmations everywhere |
| Keep your own backups of data you cannot afford to lose | Writes checksummed `.recovery` manifests before every move and supports idempotent restore |
| Verify downloaded artifacts against the release checksums | Publishes SHA-256 sidecars and in-browser verification on the download hub |

Destructive operations (move, trash, permanent delete) act on your folders at your explicit confirmation. The manifest-first contract makes moves recoverable and the typed `DELETE` gate makes deletion deliberate — but the tool is an assistant, not a backup strategy.

The same split as a chain — each link keeps its side of the contract, and the chain never leaves the last node:

```{mermaid}
flowchart LR
    YOU["You — grant folders, review previews, keep backups"] --> APP["DupeXam — verifies before touching, writes recovery manifests, keeps audit records"] --> OS["Your machine — the only place data lives"]
    style OS fill:#059669,color:#fff
```

The grant order matters as much as the checks: nothing in the chain reaches your files until you hand over a folder, and every destructive step in the middle link writes its manifest before the first byte moves.

## The donation link

DupeXam is free and stays free under MIT. The Buy Me A Coffee link is a voluntary tip to the author — it is not a purchase of anything: no goods, no services, no priority support, and no feature commitments are exchanged for it. Tips are processed by Buy Me A Coffee and are non-refundable by the project; a refund request goes through Buy Me A Coffee's own buyer-protection process.

## Measurement consent

The hosted marketing pages may load a Google Tag Manager measurement container only after an explicit Allow on the consent banner (see [cookies](./cookies.md)); a Decline loads nothing. The workbench never loads third-party scripts.

## Changes to these terms

These terms may change with a release; the dated version always lives in the repository's `docs/terms.md`. Continued use after a change means acceptance of the updated terms; the changelog names every change.

## Governing frame

The project is operated by an individual maintainer (see [ATTRIBUTION.md](https://github.com/HossamBalaha/DupeXam/blob/main/ATTRIBUTION.md) for the operator identity and contact). The software is offered in the hope that it is useful, and nothing here creates a business relationship, a support contract, or an agency of any kind.

## Where to read more

| Document | What it covers |
| --- | --- |
| [DISCLAIMER.md](https://github.com/HossamBalaha/DupeXam/blob/main/DISCLAIMER.md) | The no-warranty statement and the liability limitation these terms lean on |
| [IP_NOTICE.md](https://github.com/HossamBalaha/DupeXam/blob/main/IP_NOTICE.md) | The name, branding, and trademark reservations beyond the code license (the in-docs copy is [the IP notice](./ip-notice.md)) |
| [docs/privacy.md](./privacy.md) | The local-first data map — what never leaves your machine |
| [docs/cookies.md](./cookies.md) | The consent banner and the measurement cookies |
