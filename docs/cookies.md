# Cookies

```{admonition} TL;DR
:class: tip
The workbench sets no cookies at all. The hosted marketing pages can set Google measurement cookies, and only after you press Allow on the consent banner — a Decline loads no third-party script and sets no cookie for the whole visit. Your choice is remembered on this device; the banner never re-asks mid-session. The one table below lists every cookie category, its purpose, its lifetime, and its controller.
```

{guilabel} The workbench (`/ide/`) and the desktop app set no cookies, ever.

## The consent choice

The hosted site's consent banner appears once on your first visit to a marketing page (the landing page or the download hub). The two answers:

| Answer | What happens | What is stored |
| --- | --- | --- |
| **Allow measurement** | The Google Tag Manager container loads and counts page visits | One measurement cookie set (below); your Allow, with its timestamp, in `localStorage` |
| **Decline** | No third-party script loads; no measurement cookie is ever set | Your Decline, with its timestamp, in `localStorage` |

The stored choice is a `localStorage` key (`dupexam.consent.v1`), which is not a cookie and carries nothing but your own answer. Pressing Escape on the banner answers Decline. The banner itself sets zero cookies before your answer — nothing is loaded or written pre-consent.

The whole flow in one diagram — the visitor, the banner, the container, and the browser, with the two branches an answer can take:

```{mermaid}
sequenceDiagram
    participant V as Visitor
    participant B as The consent banner
    participant T as The GTM container
    participant W as The browser
    V->>B: First visit to a marketing page
    B->>V: Allow / Decline (Escape = Decline)
    alt Allow
        V->>T: Load the container
        T->>W: Set the _ga cookies
    else Decline
        Note over V: No third-party script, no cookie
    end
```

## Where each storage item lives

| Item | Kind | Where it lives | Lifetime |
| --- | --- | --- | --- |
| `dupexam.consent.v1` | Your Allow/Decline and its timestamp | `localStorage` on this device, per site | Until you clear the site's data — the banner asks again after |
| `_ga`, `_ga_<container-id>`, `__gid` | Google measurement cookies | The browser's cookie jar | Up to 2 years (24 hours for `__gid`) |
| Session storage | None — the site keeps no session storage of any kind | Not applicable | Not applicable |

The consent key and the measurement cookies never travel between devices and never leave the site they belong to. For the byte-level counterpart — where the workbench keeps its settings, sessions and manifests, all local and none of it cookies — see [privacy](./privacy.md).

## Every cookie the site can set

| Cookie | Set by | Purpose | Lifetime | Controller |
| --- | --- | --- | --- | --- |
| `_ga` | Google Analytics (via the GTM container) | Distinguishes unique visitors (a random client id) | Up to 2 years | Google Ireland Ltd (the site operator configures the container) |
| `_ga_<container-id>` | Google Analytics 4 | Persists session state for the measurement session | Up to 2 years | Google Ireland Ltd |
| `__gid` | Google Analytics (some configurations) | Distinguishes users for the visit | 24 hours | Google Ireland Ltd |

No other cookies exist: the site has no login, no shopping cart, no advertising pixels, no social embeds, and no session storage beyond the table above. No cookie is set before consent; Decline leaves the table empty.

## Withdrawing consent

| Surface | How |
| --- | --- |
| This device, this site | Clear the site's data in your browser (the same "cookies and site data" control that empties the app's local stores), then reload — the banner asks again |
| All devices, all Google services | Google's Ads Settings and analytics opt-out tools (linked from Google's own cookie disclosure) |
| The measurement itself | The tag ships only in the official GitHub Pages build — the desktop app and any self-built artifact carry no measurement script at all |

## Where the cookie disclosure lives

The consent banner links here; the privacy page ([docs/privacy.md](./privacy.md)) links here from its measurement paragraph; the site footer's privacy link reaches the same place. The cookie list above is the complete inventory — anything not in the table does not exist.
