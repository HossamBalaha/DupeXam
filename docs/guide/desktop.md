# Desktop app

```{admonition} TL;DR
:class: tip
The desktop guide for the Electron shell on Windows, macOS and Linux: how electron-main.js boots the standalone server on the first free port from 3458 and wraps the identical /ide/ workbench, the twenty-two origin-gated IPC bridges (OS trash, reveal, open-file, native picker, verified move, delete, text-file writes, empty-dir cleanup, config get/set, the path probe — the exit prompt rides window.dupexamDesktopClosePrompt through executeJavaScript, not IPC), and how directory-input grants carry real absolute disk paths. It also documents the four-stage build pipeline, the portable-plus-installer artifact table for all three platforms, the four dupexam-desktop.json settings rows, the dupexam:// deep links, the portable build's data/ folder, and the release workflow that attaches a SHA-256 sidecar to every artifact.
```

{guilabel} The same workbench as a native window on Windows, macOS and Linux — the Electron shell, the OS-trash bridge, and the release artifacts.

## The desktop shell

The desktop build wraps the identical application: `electron-main.js` boots the standalone Next.js server in-process (a `require` after `chdir`) on the first free port from 3458 upward (the resolved port rides `process.env.PORT`, and `DUPEXAM_PORT` overrides the default), opens an Electron window on it, and quits the app and the server when the window closes. The renderer is the same workbench that runs at `/ide/` — every scan, disposition, recovery and export surface behaves identically, because it is the same code.

```{mermaid}
flowchart TD
  M[electron-main.js] --> C[Read dupexam-desktop.json<br/>the port + GPU fallback switches apply now]
  C --> P[Resolve a free port<br/>3458 upward — DUPEXAM_PORT overrides]
  P --> S["Boot the standalone Next server in-process<br/>process.chdir + require(server.js) in the main<br/>process — no second runtime is spawned"]
  S --> W[Open the Electron window on /ide/<br/>the same workbench as the web build]
  W --> R[The renderer]
  R --> B{window.dupexamDesktop<br/>bridge present?}
  B -- yes --> T[preload.js — the contextBridge:<br/>webUtils.getPathForFile, shell.trashItem,<br/>shell.showItemInFolder, the desktop config]
  T --> OS[The OS trash + the file-manager reveal + the shell config<br/>Finder / the Recycle Bin / the Linux trash]
  B -- no --> F[The browser fallback<br/>.dupexam-trash/&lt;OpId&gt;/ inside a root you pick]
  style W fill:#059669,color:#fff
```

The desktop build carries these OS bridges (each one an IPC channel gated to the exact local app origin — a page from any other server can never reach them):

| Bridge | Channel | What it does |
| --- | --- | --- |
| `trashFile` | `dupexam:trash-file` | Moves one absolute path to the OS trash (Finder / the Recycle Bin / the Linux trash). |
| `showInFolder` | `dupexam:show-in-folder` | Reveals one absolute path in the OS file manager with the entry preselected. |
| `openFile` | `dupexam:open-file` | Opens one file with the OS default application (`shell.openPath`) — the right-click **Open file…** action. |
| `getDesktopConfig` / `setDesktopConfig` | `dupexam:get-desktop-config` / `dupexam:set-desktop-config` | Reads and writes `dupexam-desktop.json` (the port, the update channel, the GPU fallback). |
| `pickDirectory` | `dupexam:pick-directory` | Opens the NATIVE OS folder picker — the move destination and the recovery folders resolve through it. |
| `moveFile` | `dupexam:move-file` | A verified move across absolute paths (the conflict policy resolved in the main process; a cross-device move streams a copy and verifies its size). |
| `deleteFile` | `dupexam:delete-file` | The permanent delete over an absolute path (behind the same typed-DELETE gate). |
| `writeTextFile` | `dupexam:write-text-file` | Writes one text file (the recovery manifest, the operation logs) into an absolute folder. |
| `removeEmptyDir` | `dupexam:remove-empty-dir` | Removes one folder ONLY when it is empty — the artifacts cleanup after a restore. |
| `pathExists` | `dupexam:path-exists` | Probes one absolute path (the remembered-folders existence check at recovery load). |
| `fileSize` | `dupexam:file-size` | Reads one absolute path's byte size (the restore's idempotency check — a different file squatting under a recorded path is not the moved copy). |
| `fileTimes` | `dupexam:file-times` | Reads the true creation/birth time (the organizer's By Creation Date technique on the desktop). |
| `linkInfo` | `dupexam:link-info` | lstat + the hard-link count — flags size-colliding scan candidates whose inode carries more than one name (the link badge; excluded from reclaimable math). |
| `mmapVerify` | `dupexam:mmap-verify` | The memory-bounded windowed byte-equality verify for multi-GB pairs (a memory map with a sliding window — never a whole-file buffer). |
| `secureErase` | `dupexam:secure-erase` | The shred path behind the delete wizard's toggle: two crypto-random overwrite passes, truncate, unlink. |
| `stripMetadata` | `dupexam:strip-metadata` | Zeroes the EXIF/ID3 header region in place (the organizer's privacy scrub when moving). |
| `postWebhook` | `dupexam:post-webhook` | The loopback-only scan-summary POST for home-lab dashboards (any non-loopback URL is refused). |
| `powerState` | `dupexam:power-state` | The battery/power probe (the scan pipeline reads it to skip GPU dispatches on battery saver). |
| `driveInfo` | `dupexam:drive-info` | The SSD/HDD/network-drive classification (the tuning table the pipeline reads). |
| `setProgress` | `dupexam:set-progress` | The taskbar-button progress ratio (the live scan percent). |
| `appendManifestLine` | `dupexam:append-manifest-line` | The crash-resilient incremental manifest writer (every completed move appends an fsynced line). |

## The desktop file layer — real disk paths everywhere

A browser grant through the File System Access API yields handles and `File` objects with **no on-disk path** — `webUtils.getPathForFile` cannot resolve them, so a desktop build that granted roots the browser way could never reveal, move, delete or restore them by location. The desktop build therefore grants roots through the **directory input** instead (the OS file dialog): every staged `File` carries its real absolute path, the root's own disk location is derived once at staging time, and every file operation routes through the native-fs bridges above. **A dropped folder carries the same location guarantees**: the drop resolves the directory's handle for the reads, while the parallel dropped-directory `File` (the zero-byte entry Electron stages for a dropped directory) resolves — through `webUtils.getPathForFile` — to the FOLDER's own absolute location, stamped on the grant at the same moment:

```{mermaid}
flowchart TD
  G[Grant a root in the desktop build] --> W{How was it granted?}
  W -- "The + Add picker<br/>(the directory input)" --> I[The OS dialog stages<br/>the folder's real files]
  I --> O[Every File carries its<br/>absolute OS path]
  W -- "A dropped folder" --> H[The directory's handle<br/>resolves for the reads]
  H --> O2[The parallel dropped-directory File<br/>resolves the FOLDER's own path<br/>through webUtils]
  O --> R[The root's disk path derives<br/>at staging time]
  O2 --> R
  R --> V[Reveal in the file manager<br/>the file directly]
  R --> M[Move / trash / delete<br/>over the real paths]
  R --> S[Restore from the recovery manifest<br/>over the remembered folders]
  style R fill:#059669,color:#fff
```

The right-click "Open containing folder" opens your file manager with the file preselected on the desktop build — the reveal resolves the absolute location from the root's known disk path (the staged file's own resolved path is the fallback), where the plain browser copies the folder path to the clipboard instead. The Trash disposition detects the bridge and moves files to the operating system's trash — Finder on macOS, the Recycle Bin on Windows, the Linux trash — instead of the `.dupexam-trash/<OpId>/` folder a plain browser uses; the dry-run report names the actual destination before anything moves.

## Running it from the repository

```bash
bun run desktop          # app-mode browser window over the production build
bun run desktop:native   # a real native OS webview window (needs webview-bun)
bun run desktop:build    # the full chain: build → dereference → electron-builder
```

`bun run desktop` boots the production standalone server and opens an app-mode browser window (its own window and taskbar entry, no address bar) when a Chromium-family browser is present, falling back to the system browser as a plain tab. `bun run desktop:native` opens a real native OS window through webview-bun — the OS's built-in webview (WebKit on macOS, Edge WebView2 on Windows, WebKitGTK on Linux); install it with `bun add webview-bun` first. The launcher (either mode) accepts `--port N` (or the `DUPEXAM_DESKTOP_PORT` variable) and picks a free port automatically when the default is busy. `bun run build` must have produced the standalone tree before either mode runs.

## The desktop build pipeline

The release chain runs stage for stage — four commands, each one's output feeding the next, all rerunnable independently:

```bash
bun run desktop:build   # = bun run build && bun scripts/dereference-standalone.js && bunx electron-builder --win --publish never
```

```{mermaid}
flowchart LR
  F["scripts/gen-favicons.py<br/>cairosvg + Pillow"] -- "favicon.ico · icon.ico · splash-logo.png<br/>+ the favicon PNG suite" --> B["bun run build<br/>next build + copy-standalone.mjs"]
  B -- ".next/standalone/" --> D["scripts/dereference-standalone.js<br/>every symlink → its real target"]
  D -- "a self-contained tree" --> E["bunx electron-builder --win"]
  E -- dist-desktop/ --> P["DupeXam-0.3.0-win-x64-Portable.exe"]
  E -- dist-desktop/ --> S["DupeXam-0.3.0-win-x64-Setup.exe"]
  style E fill:#059669,color:#fff
```

| Stage | What it does | What breaks without it |
| --- | --- | --- |
| `python scripts/gen-favicons.py` | Renders `public/logo.svg` to the favicon PNG suite, the web `favicon.ico` (16/32/48), the desktop `icon.ico` (16–256) and the splash `splash-logo.png` (the rounded-tile mark on a transparent canvas — its corners are alpha, so it floats on any splash background with no bounding box; a solid-rect logo source would get its background stripped to alpha by the same generator) — assembling every ICO container byte-by-byte and self-verifying its directory (a degenerate file fails the script here, not the packaging six steps later) | No stamped icon on the executable, the installer, the window or the taskbar; no splash logo |
| `bun run build` | Production Next.js build + the standalone server tree the shell boots | Nothing for the shell to serve |
| `bun scripts/dereference-standalone.js` | Replaces every symlink inside `.next/standalone/` with a recursive copy of its target | The asar packager follows symlinks out of the archive — the installer ships broken paths |
| `bunx electron-builder --win --publish never` | Packages the NSIS installer and the portable executable for Windows x64 | — (the packaging step itself) |

One platform note for local runs: **the NSIS Setup step needs `wine` when it runs on Linux** (electron-builder drives the Windows resource tooling for the assisted installer through it — the plain `spawn wine ENOENT` failure names itself, and a partial `Setup.exe` stub may sit in `dist-desktop/` after it). Install it once (`sudo apt install wine64` on Debian/Ubuntu) or build the Windows target on Windows itself; the CI workflow is unaffected — the matrix builds the win target on the `windows-latest` runner, where NSIS runs natively and no wine exists. The **portable** `.exe` target needs no wine anywhere: it exported and stamped its embedded icons on a bare Linux host in verification.

The icon stage needs the Python side (`cairosvg`, `Pillow` — `pip install cairosvg pillow`); `bun run gen:favicons` is the same script through the package manager. The Windows target reads the purpose-built desktop **`icon.ico`** (16–256 px, assembled and self-verified by the generator — an actual ICO stamps the executable's resources exactly as produced, with no build-time conversion left to fail); the macOS and Linux targets read the **512×512 PNG** (`public/android-chrome-512x512.png` — the at-least-256-px source the packager embeds into the bundle and the AppImage). The icons are COMMITTED, so a plain `bun run desktop:build` never regenerates them and never needs the Python side — the packaging chain is pure `bun`. Run `bun run icons` only when the logo changes (the favicon suite, both ICO containers and the splash logo regenerate from `public/logo.svg`), and commit the result.

| Platform | Portable | Installer |
| --- | --- | --- |
| Windows x64 | `DupeXam-0.3.0-win-x64-Portable.exe` | `DupeXam-0.3.0-win-x64-Setup.exe` (NSIS, assisted) |
| macOS x64 + arm64 | `DupeXam-0.3.0-mac-<arch>-Portable.zip` | `DupeXam-0.3.0-mac-<arch>-Setup.dmg` |
| Linux x64 | `DupeXam-0.3.0-linux-x64-Portable.AppImage` | `DupeXam-0.3.0-linux-x64-Setup.deb` |

## The desktop shell settings

Settings ▸ Desktop (the shell rows) configures the shell inside the app: in the desktop build the rows write a user-writable `dupexam-desktop.json` (under the OS user-data directory — no elevation needed, nothing under Program Files) through the desktop-config bridge; in the web build the same rows honestly say "Desktop app only" instead of a dead control. Every pick applies at the next launch:

| Row | What it does | Applies |
| --- | --- | --- |
| Desktop server port | The port the shell serves on (default 3458, auto-incremented when busy) — the same pick an env override (`DUPEXAM_PORT`) wins over; the toast says to restart the app | After an app restart |
| Update channel | Stable tracks the published releases; Beta turns on pre-release visibility — both channels read the same `latest.yml` feed (beta is `allowPrerelease`, never a separate feed file), read in-app at boot by the updater | Next launch |
| GPU fallback | Disables hardware acceleration entirely (software rendering) for machines with broken graphics drivers | Next launch |
| ANGLE backend | Picks a specific ANGLE backend (GL, D3D11, Vulkan, SwiftShader) instead of the driver's own choice; ignored while software rendering is on | Next launch |

The config file is read at boot in a fixed candidate order — the user-data copy first, then a copy next to the executable, then the resources directory — so a portable build can carry its own config. `electron-main.js` applies the GPU switches before the first window opens (a `gpuDisabled` config appends `disable-gpu` + `disable-gpu-compositing` and disables hardware acceleration; an `angleBackend` config appends `use-angle`), and the saved port participates in the port resolution exactly like `DUPEXAM_PORT`.

## The installers

`bun run desktop:build` (or the four-stage pipeline above) builds the application and runs electron-builder over the targets configured in `package.json`:

| Platform | Targets | Architectures |
| --- | --- | --- |
| Windows | NSIS installer + portable executable | x64 |
| macOS | zip (portable) + dmg | x64 + arm64 |
| Linux | AppImage + deb | x64 |

The artifacts land in `dist-desktop/`. The build bundles `electron-main.js`, `preload.js`, the `.next/standalone/` tree and the `public/` assets (asar-packed), so the installer carries the whole application — no network fetch at first run. The Windows executable, the installer, the macOS bundle and the Linux AppImage carry the Windows icon embedded from the purpose-built `icon.ico` (16–256 px) and the macOS/Linux icons from the 512 px PNG.icon` / `mac.icon` / `linux.icon` point at — never a small ICO); the generated desktop `icon.ico` (a six-entry 16–256 px ICO the favicon script writes and self-verifies) stays available for hand-tuned tooling.

### Why the Setup.exe starts reliably

The NSIS installer's custom logic (`build/installer.nsh`) deliberately carries **no installer-page code at all** — only an upgrade notice (`MessageBox`, which owns its own window and is legal inside `customInit`). The historical lesson it documents: `nsDialogs` panes are children of the wizard window's inner 1018 control, which **does not exist yet** at `.onInit` (where electron-builder expands `customInit`) — `nsDialogs::Create 1018` returns `error` there, and the error branch (`Abort`) killed the installer **before any UI appeared**: the downloaded Setup.exe double-clicked, UAC cleared, then nothing — the "installation app is downloaded but is not starting" report (the portable target never runs NSIS code, which is why it kept working). The port question that an old advanced page tried to ask at install time lives **in Settings, at app time** — nothing interrupts a first launch.

### The port choice — silent by design

A first launch never asks anything: the shell serves on the default 3458 (auto-incremented when busy) and opens the workbench. The port belongs to **Settings ▸ Desktop ▸ Desktop server port** — a pick validates 1024–65535, writes the user-writable `dupexam-desktop.json` through the desktop-config bridge, and the toast tells you to **restart the app** for the new port to take effect (the running server keeps its resolved port; `DUPEXAM_PORT` still overrides everything at boot). No modal interrupts the first launch on any target — NSIS, portable, dmg, AppImage or deb.

```{mermaid}
flowchart LR
  A[First launch] --> B[Serve on 3458<br/>auto-incremented when busy]
  B --> C[Open the workbench<br/>no questions asked]
  C --> D[Settings ▸ Desktop ▸ Desktop server port]
  D -- "a valid pick writes dupexam-desktop.json" --> E[Toast: restart the app<br/>to apply the new port]
  E --> F[Next boot resolves the saved port first<br/>DUPEXAM_PORT still wins]
  style B fill:#059669,color:#fff
```

### The icon you see while it downloads

| Phase | What the download shows | Why it looks that way |
| --- | --- | --- |
| While it downloads | The browser's own placeholder — a generic file/download glyph in Firefox, Chrome, Edge and Safari alike; not the DupeXam icon | The in-flight file is an incomplete temp file (`.part` in Firefox, `.crdownload` in Chrome/Edge) — it carries no embedded icon yet, and no browser reads inside an unfinished executable |
| The moment it completes | The real DupeXam mark — the same icon as the installed app, its window, the taskbar entry and the shortcuts | The finished `.exe` / `.dmg` / `.AppImage` is a complete file, so the operating system's icon service reads the resources the build stamped |
| If it stays generic after | An icon-association quirk of that machine's file explorer — the file itself is still the artifact | How the OS *paints* a file says nothing about its *contents*: the SHA-256 checksum beside every release proves the file is the one CI built |

No in-progress download can show the app icon — the icon is embedded inside the file the browser has not finished writing yet. Windows Explorer also caches icons aggressively by path: move or rename a rebuilt `.exe` to see a refreshed one.

### The `dupexam://` deep-link protocol

The desktop shell owns the `dupexam://` URL scheme. A link carries the command in its host — `dupexam://open` opens the workbench, `dupexam://tour` opens it with the guided tour already running — and every link asks its confirmation before the app opens it, because a custom-protocol link carries no origin and can be clicked anywhere:

Links that arrive before the workbench window exists are **queued, not dropped**: the splash alone never owns a link (it is destroyed the moment the window paints), and two quick clicks both survive — the queue drains in arrival order once the first window is up. The OS protocol registration runs on **packaged builds only** — a development launch never rewrites the machine's `dupexam://` association to the dev binary. The shell also watches the first paint: if the workbench has not painted within 45 seconds (a wedged server), the window shows anyway and the splash closes, so the app is never an unclosable frameless square. The hand-off takes the focus explicitly too: the splash owns the keyboard focus until it dies, so the moment the workbench paints, the shell calls `focus()` on it — the boot ends with the IDE itself focused and ready for input, not with the OS holding the focus on a window that is about to close. The taskbar progress follows the same honesty: the live scan ratio paints the Windows taskbar (and the macOS dock), a finished scan flashes the full bar for a moment, and every terminal state — done, cancelled, error — clears it, never lodging at the last stage's ratio.

```{mermaid}
flowchart TD
  A[A dupexam:// link<br/>open or tour] --> B{App already running?}
  B -- "no (Windows cold start)" --> C[argv carries the link<br/>the app boots first]
  B -- "yes (a second launch)" --> D[The single-instance lock<br/>forwards the link<br/>and focuses the window]
  C --> E[Parse: open or tour only<br/>anything else is refused]
  D --> E
  E --> F["Allow / Deny dialog<br/>(a link carries no origin)"]
  F -- Allow --> G[open → /ide/ &nbsp;·&nbsp; tour → /ide/?tour=1]
  F -- Deny --> H[The app stays<br/>exactly where it was]
  style G fill:#059669,color:#fff
```

| Surface | What handles it |
| --- | --- |
| Windows (a running app) | The duplicate launch carries the link in `argv`; the single-instance lock's `second-instance` handler forwards it to the first window |
| Windows (a cold start) | The link rides the boot `argv` and is delivered once the workbench window paints |
| macOS | The `open-url` event delivers the link while the app runs |
| The `.deb` install | `build/postinst-deb.sh` (wired as `deb.afterInstall`) registers the `x-scheme-handler/dupexam` association at **install time** — a desktop file + `xdg-mime` + `update-desktop-database` — so file managers, browsers and `xdg-open` answer the scheme from the very first click, before the app has ever run |
| Every launch | `app.setAsDefaultProtocolClient("dupexam")` re-answers the runtime registration as well |

### The portable build's `data/` folder — expected, by design

A first run of the **portable** `.exe` creates a `data/` folder **next to the executable**, and that folder is the point of the target, not a side effect:

| What lands there | Why it lives there |
| --- | --- |
| `dupexam-window-state.json` (the persisted window bounds + maximized flag) | The geometry follows the exe — the same stick carries the same window size to the next machine |
| `dupexam-desktop.json` (the shell config: the port pick, the update channel, the GPU / ANGLE fallback) | A portable build carries its own config beside it — the boot's candidate order reads the user-data copy FIRST, and for the portable target user-data IS the `data/` folder |
| `DupeXamDebugLog.log` | Diagnostics travel with the app — nothing is written into the machine's profile at all |

electron-builder exports `PORTABLE_EXECUTABLE_DIR` for the portable target; the shell moves `userData` into `<exe folder>/data/` before any consumer reads the path. Delete the folder and nothing of DupeXam remains on the machine; run it from removable media and its settings follow the media. The **installer** builds write the same files into the standard OS user-data directory instead (`%APPDATA%\DupeXam` on Windows) — so an uninstall with `deleteAppDataOnUninstall: false` (the build's contract) keeps them. A read-only launch directory — running straight from a mounted ISO — keeps the standard user-profile path; the shell detects the write failure and falls back with a log line.

### The exit confirmation — the themed modal

Closing the window asks "Exit DupeXam?" through the same themed dialog family (`window.dupexamDesktopClosePrompt()`): Cancel keeps the app, Exit confirms — the OS-styled native dialog only runs when the renderer cannot show the themed one.

## The release workflow

```{mermaid}
flowchart TD
  T[The version tag<br/>pushed] --> V[release.yml ▸ verify<br/>lint · typecheck · tests · the changelog gate]
  V --> B[release.yml ▸ build<br/>the production bundle + the delivery archive]
  B --> D[release.yml ▸ draft<br/>a DRAFT release — the changelog section<br/>+ the archive + CHANGELOG.md]
  D -- "the draft EXISTS,<br/>so the dispatch" --> E[release-desktop.yml<br/>dispatched on the SAME tag ref]
  E --> W[windows runner<br/>Portable.exe + Setup.exe]
  E --> L[ubuntu runner<br/>Portable.AppImage + Setup.deb]
  E --> M[macos runner<br/>Portable.zip + Setup.dmg]
  W & L & M --> F[Every artifact attaches<br/>with its SHA-256 checksum sidecar]
  F --> P[publish-release flips the draft<br/>publishing is the pipeline's LAST act]
  style P fill:#059669,color:#fff
```

The desktop matrix never races the release draft: `release.yml` fires on the tag push, runs its verify and build jobs, creates the DRAFT release, and only then **dispatches** `release-desktop.yml` on the same tag ref. The desktop workflow itself has no tag trigger at all — it starts either from that dispatch or from a manual run in the Actions tab (on a branch ref the run only uploads workflow artifacts; the attach steps are tag-conditional). The matrix installs with bun 1.3.14 on an `--frozen-lockfile`, builds the standalone server, packages with `electron-builder --publish never` on the ubuntu, windows and macos runners, attaches the binaries, the `latest*.yml` update feed and the `.blockmap` delta files, writes a `checksums-<platform>.txt` with the SHA-256 of every artifact (`*.exe`, `*.AppImage`, `*.deb`, `*.dmg`, `*.zip`), and after every platform attached, a final `publish-release` job flips the draft to published. Verify a downloaded installer by checking its checksum file against the artifact in the same release:

```bash
sha256sum -c checksums-macos.txt
```

The download hub at https://hossambalaha.github.io/DupeXam/download/ lists the current artifacts per platform with the checksums and the verification commands.

## The desktop integration set

| Surface | What it does | The guard |
| --- | --- | --- |
| `dupexam://scan?path=…` | The deep link for automation: a script or a browser extension opens the workbench pointed at a folder | Every link asks its Allow/Deny confirmation; the grant and the scan stay the user's clicks |
| Tray quick-scans | *Scan the clipboard path…* (reads the OS clipboard for a readable folder) and *Scan Downloads…* | The staging contract above — nothing auto-grants |
| The watchdog | A 30-second settled-then-grown poll over the configured folders (`watchdogFolders` in `dupexam-desktop.json`); an arrival opens the workbench pointed at it with a notification | A poll, not `fs.watch` (an SMB share's watcher storms); disabled by default |
| The folder context menu | Windows Explorer's "Scan with DupeXam" (the user-scope registry write) | The entry targets the deep link — the same confirmation gate |
| The battery probe | The scan-start log names an on-battery run (`powerState`) | A log line; the throughput governor owns the throttle |
| The drive classification | SSD / HDD / network from the volume the root sits on; the tuning table logs its lane/batch recommendation | A log line; the governor owns the lanes |
| The memory-bounded verify | The `mmap-verify` bridge: multi-GB pairs compare through two 8 MiB windows in the main process | The in-page verify stays the default path |
| The watchdog silent mode | `watchdogSilent`: the notification and the window raise are suppressed; the detection only logs | The log line names the silent mode — nothing pops up |
| The webhook | The loopback-ONLY POST of a scan summary (127.0.0.1 / localhost) to a home-lab dashboard | A remote host is refused in the main process — the data cannot leak to the internet |
| The secure erase | The shred disposition: two crypto-random overwrite passes, a truncate, then the unlink | The plain browser refuses the shred honestly |
| The incremental manifest | Every completed move appends an fsynced JSON line to the `.recovery` file | The full manifest still lands at the end |
