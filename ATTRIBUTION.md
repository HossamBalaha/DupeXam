# Attribution

## Author and maintainer

**Hossam Magdy Balaha** — AI researcher and full-stack engineer. Ph.D. candidate and Graduate Teaching Assistant, Bioengineering Department, J.B. Speed School of Engineering, University of Louisville; Assistant Lecturer, Computer Engineering and Control Systems Department, Faculty of Engineering, Mansoura University.

- Portfolio and online CV: https://hossambalaha.github.io/
- GitHub: https://github.com/HossamBalaha
- LinkedIn: https://www.linkedin.com/in/hossam-magdy-balaha/
- ORCID: https://orcid.org/0000-0002-0686-4411

The operator of this project and its hosted pages is Hossam Magdy Balaha, an individual non-commercial open-source maintainer (contact: h3ossam@gmail.com). The project is not registered as a business and sells nothing; the only payment surface is the voluntary donation link below.

## Third-party assets shipped in this repository

| Asset | Files | License | Notice |
| --- | --- | --- | --- |
| JetBrains Mono (variable + italic) | `src/fonts/JetBrainsMono-Variable.woff2`, `src/fonts/JetBrainsMono-Italic-Variable.woff2` | SIL Open Font License 1.1 | © JetBrains s.r.o. "JetBrains Mono" is a reserved font name; the OFL text accompanies redistribution (`src/fonts/OFL.txt`). |

The KaTeX npm package ships its own fonts under the SIL OFL as part of its MIT distribution; they load through the package, not from this repository.

All other visual assets — the logo, the favicon suite, the desktop icon set, the splash image, and the Open Graph card — are generated from the project's own `public/logo.svg` by committed scripts (`scripts/gen-favicons.py`, `scripts/gen-og-image.py`). No stock imagery, no downloaded fonts beyond the entry above, and no scraped assets are used.

## Runtime dependencies

All runtime dependencies are permissive-licensed (MIT, ISC, or Apache-2.0) and are consumed through the npm/Bun package manager with their upstream license files intact: Next.js, React, Radix UI (the interface primitives), class-variance-authority (Apache-2.0), clsx, tailwind-merge, hash-wasm (the WASM digest implementations), js-sha256, KaTeX (the equation renderer), lucide-react (ISC, the icon set), and electron-updater (the desktop update feed client). The complete list with versions is in `package.json`.

## Design influences

The interface conventions follow patterns long established across open-source file-management tools the author has studied and used: the reference-folder concept informs the priority-folder selection strategy; ordering-by-encounter behaviors inform the first-instance strategies; the first-encountered rule and results-file workflow inform the scan-order strategies and the operation logs; the multi-stage hashing approach follows the size-then-hash pattern documented across open-source duplicate finders. No code from any other project is included.

## Sibling projects

DupeXam follows the same engineering standards as the author's other local-first browser workbench, TeXam Studio (a collaborative web-based LaTeX IDE): local-first data handling, strict code style, an accessibility suite, and a full governance document set. The repository architecture (docs/guide + reference + developer, the .github automation set, the script gates) mirrors the reference workbench deliberately, so contributors moving between the two projects find the same layout.

## License

MIT — see `LICENSE`. The brand mark (the checked document with the verification badge) was drawn specifically for this project.
