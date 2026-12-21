# Intellectual property notice

DupeXam — a local-first duplicate file workbench. Copyright (c) 2026 Hossam Magdy Balaha.

The application source, its documentation, and the repository tooling are licensed under the MIT license; the full license text is in the `LICENSE` file accompanying this distribution.

## What the license grants and what it does not

The MIT license grants everyone the right to use, copy, modify, merge, publish, distribute, sublicense, and sell the code, subject to including the copyright and permission notice. Consistent with that license and with standard copyright law:

- **No patent license is granted.** The MIT license is silent on patents; no patent claim is made for or against the work, and no patent rights are conveyed.
- **The name and the logo are reserved.** "DupeXam," the wordmark, and the brand mark (the checked document with the verification badge) identify this project and are not licensed for use in derivative works that could be confused with it. Nominative fair use — naming the tool when describing compatibility or provenance — is of course fine.

## Scope of copyright

The copyright covers the source code and documentation as written (the expression), not the ideas behind them. Techniques implemented here — multi-stage duplicate detection, sampled quick hashing, content clustering, recovery-manifest transactional moves — are long-standing approaches in open-source file management, and anyone remains free to implement them independently. What is protected is this repository's particular code and text.

No claim is made over any file, folder, or data a user processes with DupeXam. The software operates on user-granted folders entirely within the user's own browser or desktop session; all data, logs, and recovery manifests produced by operations belong to the user.

## Trademarks

Product names, brand names, and trademarks referenced in the documentation (for example, browser names, operating-system names, or other applications cited for selection-strategy conventions) are the property of their respective owners and are used for identification purposes only. DupeXam is not affiliated with, endorsed by, or sponsored by any of them.

## Prior art

The multi-stage duplicate-detection strategy (size grouping followed by partial then full hashing) is a long-standing technique documented across open-source duplicate finders for decades; DupeXam implements its own independent version of the approach in TypeScript. All code in this repository is original to the project; no third-party source code is bundled, vendored, or required at runtime. Third-party assets and libraries are credited with their licenses in [ATTRIBUTION.md](./ATTRIBUTION.md).
