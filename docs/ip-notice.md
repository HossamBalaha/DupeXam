# Intellectual property notice

```{admonition} TL;DR
:class: tip
This notice states what the MIT license does not cover: the DupeXam name, brand, logo and visual identity; the documentation set as published; and the idea layer — the multi-stage verified pipeline with a matching score, the recovery-manifest undo system, the strategy registry, and the disposition/recovery wizard organization. You may use, study, modify and share the code under MIT, fork for personal or academic use with attribution, and quote short documentation passages with a link back. You may not remove the attribution, rebrand the application as your own, or commercialize the identity without written permission; issues are resolved through the repository's issue tracker first.
```

## Summary

DupeXam is open-source software under the MIT license. The code is free to use, study, and modify within the license terms. This notice protects the project's identity and ideas beyond what the code license grants. The layering below shows how the two regimes stack: the MIT grant on the code at the base, the identity and documentation reservations above it, and the workflow that resolves any question through the repository's issue tracker.

```{mermaid}
flowchart TB
  M["MIT license grant<br/>use · study · modify · share the code"] --> R["The reserved layers<br/>name & brand · docs set · idea layer"]
  R --> F{"A question or a<br/>suspected violation?"}
  F -->|documented| O["Open a repository issue<br/>the first-instance channel"]
  F -->|commercial or<br/>identity use| W["Written permission<br/>required first"]
  O --> N["This notice governs<br/>(the LICENSE governs the code)"]
  W --> N
  style M fill:#059669,color:#fff
  style R fill:#0f7b6c,color:#fff
  style F fill:#b45309,color:#fff
```

## What is reserved

| Reserved layer | What it covers |
| --- | --- |
| The name and brand | The DupeXam name, the logo, and the visual identity of the interface. |
| The documentation set | The pages as published (the ReadTheDocs and GitHub Pages renders). |
| The idea layer | The described workflow combinations — the multi-stage verified pipeline with a matching score, the recovery-manifest undo system, the strategy registry, and the disposition/recovery wizard organization — as documented across this repository, in the changelog, and in the README. "Open source" does not mean "open invention": copying the code with the identity and calling it a different product is not permitted. |

## What you may do

| Permission | The grant |
| --- | --- |
| Use, study, modify, share | The software, under the MIT license terms. |
| Fork | Personal or academic use, with attribution. |
| Quote | Short passages of documentation, with a link back. |

## What you may not do

| Prohibition | The line it draws |
| --- | --- |
| Attribution removal | Do not remove or alter the attribution. |
| Rebranding | Do not present the application as your own product. |
| Identity commercialization | Not without written permission. |

## Enforcement

Issues are resolved through the repository's issue tracker in the first instance. The escalation path is short and stays inside the project's own channels — the table names each step, who owns it, and what it settles.

| Step | Channel | What it settles |
| --- | --- | --- |
| 1 · Raise the question | The repository issue tracker | The first-instance channel for every question about the notice or the license scope. |
| 2 · Cite the layer | This notice (`docs/ip-notice.md`) + [`IP_NOTICE.md`](https://github.com/HossamBalaha/DupeXam/blob/main/IP_NOTICE.md) | Which regime a given use falls under — the MIT code grant or a reserved layer. |
| 3 · Seek permission | Written permission from the author | Any commercial or identity-layer use before it starts. |

```{mermaid}
flowchart LR
  A["A question arises<br/>(a use, a fork, a reuse)"] --> B{"Which layer does<br/>the use touch?"}
  B -->|the code| MIT["MIT grant<br/>proceed under the LICENSE"]
  B -->|the identity| ISS["Open an issue<br/>and cite this notice"]
  MIT --> DONE["Resolved"]
  ISS --> DONE
  style MIT fill:#059669,color:#fff
  style ISS fill:#0f7b6c,color:#fff
```
