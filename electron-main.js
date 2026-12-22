/* eslint-disable @typescript-eslint/no-require-imports */
const { clipboard,app, BrowserWindow, dialog, ipcMain, nativeTheme, Notification, screen: screenModule, shell} = require("electron");
const PathModule = require("node:path");
const FileSystemModule = require("node:fs");
const CryptoModule = require("node:crypto");
const NetModule = require("node:net");

/* ── PORT SELECTION — default 3458 (the web app's own port), auto-incrementing
 * by 1 until a free port is found. The first free port wins (probed
 * synchronously with a net server before the Next.js server boots), the
 * resolved port rides process.env.PORT to the server and the window loads it.
 * The preferred-port chain for the desktop shell: the DUPEXAM_PORT env
 * override first, then the USER-DATA config (the Settings ▸ Desktop pick),
 * then the installer's config next to the exe, then the default. */
const DEFAULT_PORT_NUMBER = 3458;
/** Maximum ports to try after the default before giving up. */
const MAX_PORT_ATTEMPTS = 100;
/** How long the boot waits for the local server before the fatal dialog. */
const SERVER_WAIT_LIMIT_MS = 120000;

/* ── THE DESKTOP CONFIG (dupexam-desktop.json) — the desktop-shell settings the
 * Settings ▸ Desktop tab reads and writes — the desktop rows:
 * the serving port, the update channel (stable / beta) and the GPU / ANGLE
 * fallback for broken-driver machines. The USER-DATA candidate is the
 * post-install, no-elevation pick (the settings dialog writes it); the
 * next-to-the-exe and resources candidates cover the portable layouts. */
const DESKTOP_CONFIG_NAME = "dupexam-desktop.json";

/* ── EARLY LOG STATE — LogMessage is called DURING module init (the GPU
 * fallback config read, the portable-data redirect) BEFORE the debug log
 * path can be finalized: the portable redirect may still change userData,
 * so the path cannot be computed up front either. Messages produced in that
 * window are QUEUED here (resolvedLogFilePath === null) and flushed by the
 * whenReady handler below — a module-init call above a later const hits the
 * TDZ and crashes the main process, taking the portable target down on
 * every launch. */
const deferredLogMessages = [];
let resolvedLogFilePath = null;
// MODULE-LEVEL TRAY ROOT — a Tray created inside a callback scope is
// garbage-collectable once that scope ends (the icon silently disappears);
// the reference keeps it alive for the session.
let trayInstance = null;
// The deferred update check — the auto-update wiring sets it; the server-ready callback fires it once the main window exists (an early check whose only prompt needs a window could fire before CreateMainWindow and be dropped forever).
let deferredUpdateCheck = () => {};

/** The window every user-facing surface should target — the MAIN window when it exists (the getAllWindows()[0] fallback used to hand the SPLASH to the tray, the second-instance handler and the update dialogs during boot: the splash is created first and destroyed ~320 ms later, so a click in that window targeted a dying window). */
function MainWindowForUi() {
  if (mainWindowInstance !== null && !mainWindowInstance.isDestroyed()) {
    return mainWindowInstance;
  }
  // The fallback skips the splash explicitly.
  return BrowserWindow.getAllWindows().find((win) => win !== splashWindowInstance && !win.isDestroyed()) ?? null;
}

/** The config file candidates in precedence order (userData first — writable without elevation; then next-to-the-exe and the resources dir for portable layouts). */
function DesktopConfigCandidates() {
  const candidates = [PathModule.join(app.getPath("userData"), DESKTOP_CONFIG_NAME), PathModule.join(PathModule.dirname(app.getPath("exe")), DESKTOP_CONFIG_NAME)];
  // The resources candidate only exists when resourcesPath is defined — a bare join("", name) would yield a CWD-RELATIVE path whose meaning changes after the boot's process.chdir (the update-channel reads and the config IPC then probed a different directory than boot time).
  if (process.resourcesPath) {
    candidates.push(PathModule.join(process.resourcesPath, DESKTOP_CONFIG_NAME));
  }
  return candidates;
}

/** Read the first parseable desktop config (null when none exists — the defaults apply). */
function ReadDesktopConfig() {
  for (const candidate of DesktopConfigCandidates()) {
    try {
      const raw = FileSystemModule.readFileSync(candidate, "utf-8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {Config: parsed, Source: candidate};
      }
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

/** The GPU / ANGLE fallback switches — appended BEFORE app-ready so the very first BrowserWindow inherits them ("gpuDisabled": true disables hardware acceleration entirely — the most compatible fallback; "angleBackend" picks a specific ANGLE backend for broken-driver machines). */
function ApplyGpuFallbackSwitches() {
  try {
    const read = ReadDesktopConfig();
    if (!read) {
      return;
    }
    if (read.Config.gpuDisabled === true) {
      app.commandLine.appendSwitch("disable-gpu");
      app.commandLine.appendSwitch("disable-gpu-compositing");
      app.disableHardwareAcceleration();
      LogMessage("GPU fallback: hardware acceleration disabled (config).");
    } else if (typeof read.Config.angleBackend === "string" && read.Config.angleBackend.length > 0) {
      app.commandLine.appendSwitch("use-angle", read.Config.angleBackend);
      LogMessage(`GPU fallback: ANGLE backend set to "${read.Config.angleBackend}" (config).`);
    }
  } catch (gpuError) {
    LogMessage(`GPU fallback config read failed: ${gpuError}`);
  }
}

// Determine if the app is running in a packaged state or development environment.
const isPackaged = app.isPackaged;

/* ── THE WINDOWS APP ID — app.setAppUserModelId pins the taskbar grouping, the notification
 * identity and the icon Windows resolves for shortcuts to com.dupexam.desktop (the appId
 * electron-builder already writes into the NSIS shortcuts). Without it, a portable launch or
 * a shortcut created outside the installer can fall back to the generic Electron icon in the
 * taskbar even though the exe itself carries the embedded DupeXam icon. The call is a no-op
 * on macOS and Linux. */
if (process.platform === "win32") {
  app.setAppUserModelId("com.dupexam.desktop");
}

/* ── PORTABLE-DATA ISOLATION — the Windows "portable" target used to write
 * settings, logs and markers to %APPDATA% exactly like the installed build
 * (a "portable" app that leaves data on the host). electron-builder sets
 * PORTABLE_EXECUTABLE_DIR for the portable exe; when present, EVERYTHING the
 * app writes (userData) moves into a data/ folder next to the executable —
 * the install leaves zero traces outside its own directory. Runs before any
 * app.getPath("userData") consumer (the port config chain, the log file). */
if (process.env.PORTABLE_EXECUTABLE_DIR) {
  try {
    const portableDataDir = PathModule.join(process.env.PORTABLE_EXECUTABLE_DIR, "data");
    if (!FileSystemModule.existsSync(portableDataDir)) {
      FileSystemModule.mkdirSync(portableDataDir, {recursive: true});
    }
    app.setPath("userData", portableDataDir);
    LogMessage(`Portable data directory: ${portableDataDir}`);
  } catch (portableError) {
    // A read-only launch directory keeps the standard userData path.
    LogMessage(`Portable data redirect failed: ${portableError}`);
  }
}
// The GPU/ANGLE fallback switches read the desktop config AFTER the portable-data redirect above — a portable build's config lives in the redirected userData, and the read must never touch the installed build's %APPDATA% copy.
ApplyGpuFallbackSwitches();

/* ─── Sudo / elevated-launch sandbox handling (Linux) ───────────────
 * Launching the desktop app with `sudo` (or as root) is common on Ubuntu,
 * but Chromium's SUID sandbox refuses to start for root — the app dies with
 * "The SUID sandbox helper binary was found, but is not configured
 * correctly" / "Running as root without --no-sandbox is not supported". The
 * HARDENED detection below covers every elevated path (euid 0, uid 0,
 * SUDO_USER set — launcher chains included). When elevated, the switches are
 * appended BEFORE the app is ready and ELECTRON_DISABLE_SANDBOX=1 is
 * exported so the zygote/gpu child processes inherit the same policy. */

// Collect every reason this launch counts as elevated (empty = normal user).
const elevationReasons = [];
// Detect effective-uid root — the classic `sudo AppImage` / deb launch.
if (process.platform === "linux" && typeof process.geteuid === "function" && process.geteuid() === 0) {
  elevationReasons.push("euid 0");
}
// Detect real-uid root — covers launchers that drop the effective uid.
if (process.platform === "linux" && typeof process.getuid === "function" && process.getuid() === 0) {
  elevationReasons.push("uid 0");
}
// Detect the sudo environment marker — sudo sets it for the elevated child.
if (process.platform === "linux" && typeof process.env.SUDO_USER === "string" && process.env.SUDO_USER.length > 0) {
  elevationReasons.push(`SUDO_USER=${process.env.SUDO_USER}`);
}
// True when ANY elevation signal fired — belt-and-braces by design.
const isElevatedExecution = elevationReasons.length > 0;
if (isElevatedExecution) {
  // Disable the Chromium SUID sandbox for root — the only supported mode.
  app.commandLine.appendSwitch("no-sandbox");
  // Move /dev/shm usage to /tmp — root-shared /dev/shm is often tiny.
  app.commandLine.appendSwitch("disable-dev-shm-usage");
  // Export the sandbox-off policy so zygote/gpu children inherit it too.
  process.env.ELECTRON_DISABLE_SANDBOX = "1";
  // Report the exact detection reason once the debug log is writable.
  deferredLogMessages.push(`Elevated launch detected (${elevationReasons.join(", ")}) — appended --no-sandbox and --disable-dev-shm-usage, exported ELECTRON_DISABLE_SANDBOX=1 before app ready.`);
}

// Resolve the public directory path dynamically based on the current environment (the packaged layout keeps the assets beside the unpacked standalone tree; the dev tree carries public/ at the repository root).
const publicDir = isPackaged
  ? PathModule.join(process.resourcesPath, "app.asar.unpacked", ".next", "standalone", "public")
  : PathModule.join(__dirname, "public");

// Request a single-instance lock to prevent duplicate launches and port conflicts.
const hasInstanceLock = app.requestSingleInstanceLock();

// The resolved port (assigned before the server boots — see the app-whenReady handler below).
let portNumber = DEFAULT_PORT_NUMBER;
// Declare the variable for the main browser window instance.
let mainWindowInstance = null;
// The held cold-start deep link (a macOS open-url or a duplicate-launch link that arrived while NO window existed — parked here and delivered once the first window paints; discarding it would silently drop the requested command).
let pendingDeepLinks = [];
// Declare the variable for the splash browser window instance.
let splashWindowInstance = null;
// The last splash stage-report timestamp — throttles the wait label.
let splashWaitStageAt = null;
// True once the user CONFIRMED exiting (the close interceptor asks "are you sure?" — see the window close handler below).
let isExitConfirmed = false;

// Terminate immediately when another instance already holds the lock (the second-instance handler focuses the FIRST instance's window and forwards any deep link it carried).
if (!hasInstanceLock) {
  app.quit();
  // The early exit marker — whenReady checks it so a quit that is still being processed can never boot a SECOND server + window alongside the first instance (the Electron docs pattern: the second instance exits, it does not also initialize).
  process.env.DUPEXAM_EXITING_DUPLICATE = "1";
}

// ── THE DEEP-LINK PROTOCOL — dupexam:// links (registered at every launch; the .deb postinst registers the install-time desktop association). A link carries no origin, so EVERY link asks its Allow/Deny confirmation before the app opens it — the same contract as the reference application.
/** The custom URL scheme the desktop app owns. */
const APP_PROTOCOL = "dupexam";

/** One parsed deep link: the command plus its (currently unused) target fields. */
function ParseDupexamDeepLink(rawUrl) {
  // Only dupexam:// URLs parse; anything else is refused.
  if (typeof rawUrl !== "string" || !rawUrl.startsWith(`${APP_PROTOCOL}://`)) {
    return null;
  }
  // Normalize through the URL parser (the raw dupexam:// form keeps the command in the HOST field — the old https://dupexam.invalid/ rewrite put it in the PATHNAME while the reader still read the hostname, so every valid link was refused as malformed).
  try {
    const parsed = new URL(rawUrl);
    // The command the link asks for ("open" the workbench, "tour" the guided tour walk, "scan" a folder path the query names).
    const command = (parsed.hostname || "open").toLowerCase();
    if (command !== "open" && command !== "tour" && command !== "scan") {
      return null;
    }
    // The scan target (dupexam://scan?path=C%3A%5CUsers%5Cme — an absolute folder path; the automation script and the browser extension both feed it).
    if (command === "scan") {
      const target = parsed.searchParams.get("path") ?? "";
      if (typeof target !== "string" || target.length === 0) {
        return null;
      }
      return { command, path: target };
    }
    return { command };
  } catch {
    return null;
  }
}

/** The human description of one parsed link (the confirmation dialog's detail line). */
function DescribeDupexamDeepLink(link) {
  if (link.command === "tour") {
    return "Start the guided tour in the workbench";
  }
  if (link.command === "scan") {
    return `Open the workbench pointed at the folder to scan: ${link.path}`;
  }
  return "Open the DupeXam workbench";
}

/** Ask the user before a link opens the app (a custom-protocol link can be clicked anywhere — the explicit gate is the honest contract). */
async function ConfirmDeepLink(link) {
  // Focus the MAIN window first (the MainWindowForUi semantics skip the splash — a cold-start link confirmed against the splash painted the dialog on a frameless 360x360 window that died 320 ms later).
  const win = MainWindowForUi();
  if (!win) {
    return false;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  const choice = await dialog.showMessageBox(win, {
    type: "question",
    buttons: ["Allow", "Deny"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
    title: "Open this link in DupeXam?",
    message: "A webpage or the system asked DupeXam to open:",
    detail: `${DescribeDupexamDeepLink(link)} (dupexam://${link.command})\n\nOnly allow links you clicked deliberately.`
  });
  return choice.response === 0;
}

/** Deliver one confirmed link: a NAVIGATION to the local workbench route the link names (the app serves no preload-free IPC bridge — the workbench's own query handling does the rest). */
function DeliverDeepLink(link) {
  // The workbench route the command names ("tour" rides the ?tour=1 deep link; "scan" rides the ?scan=<encoded path> the workbench reads to stage the root offer).
  const target = link.command === "tour" ? `http://127.0.0.1:${portNumber}/ide/?tour=1` : link.command === "scan" ? `http://127.0.0.1:${portNumber}/ide/?scan=${encodeURIComponent(link.path)}` : `http://127.0.0.1:${portNumber}/ide/`;
  // The MAIN window owns the link (the MainWindowForUi semantics skip the splash — the old getAllWindows fallback delivered cold-start links to the SPLASH, which was destroyed ~320 ms later, and its .loadURL could never fire on a destroyed window).
  const win = MainWindowForUi();
  if (win) {
    win.loadURL(target).catch(() => LogMessage(`The deep-link navigation failed (the window closed): dupexam://${link.command}`));
    LogMessage(`Deep link delivered: dupexam://${link.command}`);
  }
}

/** Handle one raw link string from any entry point (argv, open-url, second-instance): parse, confirm, deliver. A link that arrives while NO MAIN window exists is HELD (not discarded) — the first-paint callback delivers it. The held links form a QUEUE (a single-slot holder silently replaced the first link when a second arrived during a slow boot). */
async function HandleDupexamDeepLink(rawUrl) {
  // The parse gate (a foreign URL never reaches the dialog).
  const link = ParseDupexamDeepLink(rawUrl);
  if (!link) {
    LogMessage(`Refused a malformed deep link: ${rawUrl}`);
    return;
  }
  // No MAIN window yet (a macOS cold-start open-url lands before whenReady's window creation, and the boot splash alone must never own a link — it is destroyed the moment the window paints): park the link; the first-paint callback delivers it once the real window exists.
  if (!MainWindowForUi()) {
    pendingDeepLinks.push(link);
    LogMessage(`Held a cold-start deep link for the first window: dupexam://${link.command} (queue depth ${pendingDeepLinks.length})`);
    return;
  }
  // The user's explicit Allow (a Deny leaves the app exactly where it was).
  if (await ConfirmDeepLink(link)) {
    DeliverDeepLink(link);
  }
}

// Finalize the debug log path in the user data directory for debugging packaged apps (the assignment — not a const — is what un-blocks LogMessage: every call before this line has been queuing into deferredLogMessages).
resolvedLogFilePath = PathModule.join(app.getPath("userData"), "DupeXamDebugLog.log");

/** Append a message to the debug log file with a timestamp (pre-init callers queue into deferredLogMessages instead — flushed once the whenReady handler runs). */
function LogMessage(message) {
  // Generate the current ISO timestamp.
  const timestamp = new Date().toISOString();
  // Format the log entry string with the timestamp and message.
  const logEntry = `[${timestamp}] ${message}\n`;
  if (resolvedLogFilePath === null) {
    // Too early — queue and let the whenReady flush persist it.
    deferredLogMessages.push(logEntry);
    return;
  }
  // Append the formatted log entry to the log file synchronously.
  FileSystemModule.appendFileSync(resolvedLogFilePath, logEntry);
}

// Log any unhandled promise rejection to the debug file.
process.on("unhandledRejection", (reason) => {
  // The write itself is guarded — an exception thrown inside the uncaughtException/unhandledRejection handler is FATAL for the main process (a full disk or a removed userData dir must never take the shell down while it is only trying to log).
  try {
    // Convert the rejection reason into a printable string.
    const reasonText = reason instanceof Error ? `${reason.message}\n${reason.stack}` : String(reason);
    // Append the unhandled rejection details to the debug log.
    LogMessage(`Unhandled rejection: ${reasonText}`);
  } catch {
    // Logging is best-effort inside the fatal handlers.
  }
});

// Log any uncaught synchronous exception to the debug file, then EXIT — a swallow-everything handler left the process limping in an undefined state (the in-process server's late EADDRINUSE once rode this handler into a two-minute silent splash instead of the honest fatal dialog).
process.on("uncaughtException", (error) => {
  // The same guard as above (an exception inside THIS handler kills the process outright).
  try {
    // Append the uncaught exception details to the debug log.
    LogMessage(`Uncaught exception: ${error.message}\n${error.stack}`);
  } catch {
    // Logging is best-effort inside the fatal handlers.
  }
  // An uncaught exception in the MAIN process is fatal by contract: the app quits (isExitConfirmed bypasses the renderer's close prompt, which may itself be wedged).
  isExitConfirmed = true;
  app.exit(1);
});

/** The preferred port override (DUPEXAM_PORT env first, then the desktop config chain — the user-data pick the settings dialog writes, the installer's copy next to the exe, the resources copy). */
function ReadPreferredPortFromEnv() {
  const envPort = Number(process.env.DUPEXAM_PORT);
  if (Number.isInteger(envPort) && envPort >= 1024 && envPort <= 65535) {
    return envPort;
  }
  const read = ReadDesktopConfig();
  if (read) {
    const configPort = Number(read.Config.port);
    if (Number.isInteger(configPort) && configPort >= 1024 && configPort <= 65535) {
      return configPort;
    }
  }
  return null;
}

/** Probe ONE port synchronously — true when nothing is listening on it. */
function IsPortAvailable(candidatePort) {
  return new Promise((resolve) => {
    const probeServer = NetModule.createServer();
    probeServer.once("error", () => {
      resolve(false);
    });
    probeServer.once("listening", () => {
      probeServer.close(() => resolve(true));
    });
    probeServer.listen(candidatePort, "127.0.0.1");
  });
}

/** Resolve the first free port starting at the given one (a fully busy range FAILS loudly instead of returning a port the probe just confirmed busy). */
async function ResolveAvailablePort(basePort) {
  for (let attempt = 0; attempt < MAX_PORT_ATTEMPTS; attempt += 1) {
    const candidate = basePort + attempt;
    const free = await IsPortAvailable(candidate);
    if (free) {
      return candidate;
    }
  }
  throw new Error(`[DupeXam] no free port found between ${basePort} and ${basePort + MAX_PORT_ATTEMPTS - 1}.`);
}

/* ── THE SENDER GATE — every IPC bridge below accepts calls ONLY from the EXACT local app origin.
 * The comparison runs on the sender URL's ORIGIN (scheme + host + port), never on the full URL:
 * the app page lives at http://127.0.0.1:<port>/ide/ while the origin root is http://127.0.0.1:<port>/
 * — a full-string comparison rejected EVERY bridge call from the workbench (the desktop build fell
 * back to its browser degradations: the clipboard reveal instead of the file manager), and the
 * localhost alias stays accepted for environments that resolve 127.0.0.1 to the loopback name. */
function IsAllowedSender(event) {
  // The sender frame's URL (an empty string when the frame is gone).
  const senderUrl = event.senderFrame ? event.senderFrame.url : "";
  // The origin extraction (a URL that fails to parse can never match the local app origin).
  let senderOrigin = "";
  try {
    senderOrigin = new URL(senderUrl).origin;
  } catch {
    senderOrigin = "";
  }
  // The exact-origin contract (the resolved port, read at call time — the boot path may have moved past the default).
  return senderOrigin === `http://127.0.0.1:${portNumber}` || senderOrigin === `http://localhost:${portNumber}`;
}

/* ── THE NATIVE-BRIDGE RATE LIMITER — the move/delete/trash bridges answer a
 * bounded call budget (MAX_NATIVE_CALLS_PER_SECOND, sliding window): a runaway
 * UI loop, a duplicated gesture storm or a scripting mistake can otherwise
 * hammer the OS file system with thousands of back-to-back rename/unlink calls
 * per second — melting sync clients and confusing antivirus watchers. The
 * budget sits ABOVE every legitimate bulk operation by design (a 100,000-file
 * organize move runs at the disk's own pace, never above it) while still
 * capping a true runaway loop; the renderer's native loops additionally RETRY
 * one rate-limited call after the 1-second window closes, so an incidental
 * burst no longer fails files permanently. The limiter applies ONLY to the
 * mutating channels (move-file, delete-file, trash-file); reads and stat
 * probes stay unthrottled. An over-budget call answers the SAME typed refusal
 * shape the bridges already return ({Ok:false, Reason:"rate limited"}) so the
 * executor settles it as a named failure with a retry, never a hang. The
 * window holds [timestampMs] entries and sweeps lazily — no timers. */
const MAX_NATIVE_CALLS_PER_SECOND = 1000;
const nativeCallTimestamps = [];
function NativeBridgeRateLimited() {
  const now = Date.now();
  while (nativeCallTimestamps.length > 0 && now - nativeCallTimestamps[0] > 1000) {
    nativeCallTimestamps.shift();
  }
  if (nativeCallTimestamps.length >= MAX_NATIVE_CALLS_PER_SECOND) {
    console.warn(`[DupeXam] the native-bridge rate limit engaged (${MAX_NATIVE_CALLS_PER_SECOND}/s) — a runaway call loop is being refused.`);
    return true;
  }
  nativeCallTimestamps.push(now);
  return false;
}

/* ── THE OS-TRASH BRIDGE — the renderer calls window.dupexamDesktop.trashFile(path)
 * through the preload's contextBridge; the main process routes it to the platform
 * trash (Finder/Explorer/Trash). The browser app without the bridge falls back to
 * the .dupexam-trash folder inside a granted root. The answer is the SAME typed
 * shape every mutating bridge carries ({Ok, Reason}) — the old bare `false`
 * rendered as a fixed, misleading "the disk location could not be resolved"
 * line in the executor no matter what actually refused (a rate limit, a locked
 * file, a vanished path all read identically). */
ipcMain.handle("dupexam:trash-file", async (event, rawPath) => {
  // The normalized path (the renderer joins OS paths with "/"; Node normalize folds the mixed separators into the platform form).
  const path = typeof rawPath === "string" && rawPath.length > 0 ? PathModule.normalize(rawPath) : rawPath;
  // The sender gate (only the EXACT local app origin may call the bridge — see IsAllowedSender above).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the OS trash bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return { Ok: false, Reason: "the OS trash bridge rejected the call (a foreign sender)" };
  }
  // The path gate (an absolute, real file path only — no empty string, no URL, no traversal games).
  if (typeof path !== "string" || path.length === 0 || PathModule.isAbsolute(path) === false) {
    console.warn("[DupeXam] the OS trash bridge rejected a non-absolute path.");
    return { Ok: false, Reason: "the OS trash needs an existing absolute path" };
  }
  // The rate-limit gate (the mutating channels carry the bounded call budget).
  if (NativeBridgeRateLimited()) {
    return { Ok: false, Reason: "rate limited — too many native file operations per second; slow down or batch smaller" };
  }
  try {
    await shell.trashItem(path);
    return { Ok: true, Reason: "" };
  } catch (error) {
    console.warn("[DupeXam] the OS trash rejected the file:", error && error.message);
    return { Ok: false, Reason: `the OS trash rejected the file (${(error && error.message) || "the platform trash refused the item"})` };
  }
});

/* ── THE REVEAL BRIDGE — the renderer calls window.dupexamDesktop.showInFolder(path)
 * through the preload's contextBridge; the main process routes it to the OS file
 * manager with the entry preselected (shell.showItemInFolder). The browser app
 * without the bridge degrades to copying the containing folder path. */
ipcMain.handle("dupexam:show-in-folder", async (event, rawPath) => {
  // The normalized path (the same mixed-separator fold).
  const path = typeof rawPath === "string" && rawPath.length > 0 ? PathModule.normalize(rawPath) : rawPath;
  // The sender gate (the exact-origin contract — IsAllowedSender above).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the reveal bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return false;
  }
  // The path gate (an absolute, real file path only — no empty string, no URL, no traversal games).
  if (typeof path !== "string" || path.length === 0 || PathModule.isAbsolute(path) === false) {
    console.warn("[DupeXam] the reveal bridge rejected a non-absolute path.");
    return false;
  }
  try {
    shell.showItemInFolder(path);
    return true;
  } catch (error) {
    console.warn("[DupeXam] the OS reveal rejected the file:", error && error.message);
    return false;
  }
});

/* ── THE OPEN-FILE BRIDGE — the renderer calls window.dupexamDesktop.openFile(path)
 * through the preload's contextBridge; the main process routes it to the OS default
 * application for the type (shell.openPath — the image viewer, the PDF reader, the
 * media player the OS maps to the extension). The browser app without the bridge
 * degrades to opening the file's own bytes in a new tab through a blob URL. */
ipcMain.handle("dupexam:open-file", async (event, rawPath) => {
  // The normalized path (the same mixed-separator fold).
  const path = typeof rawPath === "string" && rawPath.length > 0 ? PathModule.normalize(rawPath) : rawPath;
  // The sender gate (the exact-origin contract — IsAllowedSender above).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the open-file bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return false;
  }
  // The path gate (an absolute, real file path only — no empty string, no URL, no traversal games).
  if (typeof path !== "string" || path.length === 0 || PathModule.isAbsolute(path) === false) {
    console.warn("[DupeXam] the open-file bridge rejected a non-absolute path.");
    return false;
  }
  try {
    // The default application (an empty string resolves success; a message names the OS refusal).
    const openError = await shell.openPath(path);
    if (openError) {
      console.warn("[DupeXam] the OS default application refused the file:", openError);
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[DupeXam] the OS default application rejected the file:", error && error.message);
    return false;
  }
});

/* ── THE NATIVE-FS BRIDGE — the desktop build's file operations over ABSOLUTE
 * OS paths. The browser grants read folders through the File System Access API
 * whose File objects carry NO on-disk path (webUtils cannot resolve them), so a
 * desktop grant instead stages the folder's real files (the directory input —
 * every File keeps its OS path) and the dispositions route through THIS bridge:
 * a native directory picker, verified moves, permanent deletes, empty-folder
 * cleanup, text-file writes and reveals — each gated to the exact local origin
 * and to absolute paths only. */
ipcMain.handle("dupexam:pick-directory", async (event) => {
  // The sender gate (only the EXACT local app origin may call the bridge).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the pick-directory bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false};
  }
  // The native directory picker (the OS dialog the platform users know).
  const picked = await dialog.showOpenDialog(mainWindowInstance ?? undefined, {properties: ["openDirectory", "createDirectory"]});
  if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
    return {Ok: false, Cancelled: true};
  }
  const chosen = picked.filePaths[0];
  return {Ok: true, Path: chosen, Name: PathModule.basename(chosen)};
});

/** The shared path gate for every native-fs bridge call — an absolute path only, existing when required. */
function NativeFsPathGate(value, mustExist) {
  if (typeof value !== "string" || value.length === 0 || PathModule.isAbsolute(value) === false) {
    return false;
  }
  if (mustExist && !FileSystemModule.existsSync(value)) {
    return false;
  }
  return true;
}

ipcMain.handle("dupexam:move-file", async (event, rawSrcPath, rawDestRootPath, rawRelName, conflictPolicy) => {
  // The normalized paths (every probe, rename and copy then addresses the SAME path string the renderer built).
  const srcPath = typeof rawSrcPath === "string" && rawSrcPath.length > 0 ? PathModule.normalize(rawSrcPath) : rawSrcPath;
  const destRootPath = typeof rawDestRootPath === "string" && rawDestRootPath.length > 0 ? PathModule.normalize(rawDestRootPath) : rawDestRootPath;
  const relName = typeof rawRelName === "string" && rawRelName.length > 0 ? PathModule.normalize(rawRelName) : rawRelName;
  // The sender gate (the exact-origin contract every bridge carries).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the move-file bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false, Reason: "rejected sender"};
  }
  // The path gates (a real absolute source; the destination root must exist). A VANISHED source is a named skip, never a bare refusal — the organizer's stale-row contract (the file was deleted or moved after the plan; the caller records the skip, the toast names it).
  if (typeof srcPath !== "string" || srcPath.length === 0 || PathModule.isAbsolute(srcPath) === false) {
    return {Ok: false, Reason: "the move needs an existing absolute source and destination folder"};
  }
  if (!FileSystemModule.existsSync(srcPath)) {
    return {Ok: false, Reason: "the source file is no longer on disk (it was deleted or moved after the plan was built)", Skipped: true};
  }
  if (!NativeFsPathGate(destRootPath, true)) {
    return {Ok: false, Reason: "the move needs an existing absolute source and destination folder"};
  }
  // The sanitized relative name (no traversal — the name joins under the destination root only).
  const cleanRel = PathModule.normalize(String(relName ?? "")).replace(/^(\.\.([\\/]|$))+/, "");
  if (!cleanRel || cleanRel === "." || cleanRel === ".." || PathModule.win32.isAbsolute(cleanRel) || cleanRel.startsWith("\\") || cleanRel.startsWith("/")) {
    return {Ok: false, Reason: "the destination name was rejected"};
  }
  const finalPath = PathModule.join(destRootPath, cleanRel);
  // The rate-limit gate (the mutating channels carry the bounded call budget — a runaway loop is refused as a named failure, never a filesystem hammering).
  if (NativeBridgeRateLimited()) {
    return {Ok: false, Reason: "rate limited — too many native file operations per second; slow down or batch smaller"};
  }
  try {
    // The conflict resolution under the requested policy (the renderer-side suffix/skip/overwrite contract).
    let target = finalPath;
    if (conflictPolicy !== "overwrite" && FileSystemModule.existsSync(finalPath)) {
      if (conflictPolicy === "skip") {
        return {Ok: false, Reason: "skipped — the destination already has a same-name file (skip policy)", Skipped: true};
      }
      // The suffix walk: name (1).ext, name (2).ext … (the cap is INCLUSIVE: 99 existing collisions still leaves "name (100).ext" usable — the old `suffix >= 100` guard rejected the 100th name it never tested).
      const directory = PathModule.dirname(finalPath);
      const base = PathModule.basename(finalPath);
      const dot = base.lastIndexOf(".");
      const stem = dot > 0 ? base.slice(0, dot) : base;
      const ext = dot > 0 ? base.slice(dot) : "";
      let suffix = 1;
      while (suffix <= 100 && FileSystemModule.existsSync(PathModule.join(directory, `${stem} (${suffix})${ext}`))) {
        suffix += 1;
      }
      if (suffix > 100) {
        return {Ok: false, Reason: "the destination has 100 same-name collisions (the suffix cap)", Skipped: true};
      }
      target = PathModule.join(directory, `${stem} (${suffix})${ext}`);
    }
    // The destination subdirectory chain (a preserve-mode relative path may name nested folders).
    FileSystemModule.mkdirSync(PathModule.dirname(target), {recursive: true});
    // The size note before the move (the EXDEV fallback's copy verification reads it).
    const sourceSize = FileSystemModule.statSync(srcPath).size;
    // The native rename first; a cross-device move (EXDEV) falls back to a streamed copy + unlink.
    try {
      FileSystemModule.renameSync(srcPath, target);
    } catch (renameError) {
      if ((renameError && renameError.code) !== "EXDEV") {
        return {Ok: false, Reason: `the move was refused (${renameError && renameError.code ? renameError.code : renameError && renameError.message})`};
      }
      // The streamed copy (chunk-by-chunk — constant memory). A stream error mid-copy removes the PARTIAL target before failing — the size-mismatch branch below cleans up, and the error path now matches it (a half-written file left behind read as a mysterious "already exists" conflict on the next attempt).
      const readable = FileSystemModule.createReadStream(srcPath);
      const writable = FileSystemModule.createWriteStream(target);
      try {
        await new Promise((resolve, reject) => {
          readable.on("error", reject);
          writable.on("error", reject);
          writable.on("finish", resolve);
          readable.pipe(writable);
        });
      } catch (streamError) {
        // Tear the streams down first — a leaked source fd blocks later operations on the file (Windows especially).
        try {
          readable.destroy();
          writable.destroy();
        } catch {
          // The stream teardown is best-effort — the original error is the one that matters.
        }
        // Remove the partial target, then surface the reason.
        try {
          FileSystemModule.rmSync(target, {force: true});
        } catch {
          // The cleanup is best-effort — the original error is the one that matters.
        }
        return {Ok: false, Reason: `the copy stream failed (${streamError && streamError.message ? streamError.message : streamError})`};
      }
      // The size verification before the source is removed.
      const copiedSize = FileSystemModule.statSync(target).size;
      if (copiedSize !== sourceSize) {
        FileSystemModule.rmSync(target, {force: true});
        return {Ok: false, Reason: "checksum safety — the copied size mismatched, the source is untouched"};
      }
      // The source removal — a busy source (an antivirus or indexer holding it on Windows) fails WITHOUT stranding the verified copy: the failed unlink keeps the copy as the next attempt's conflict (the caller's suffix policy mints a fresh name), so the source never duplicates silently — report exactly what happened instead.
      try {
        FileSystemModule.rmSync(srcPath, {force: true});
      } catch (unlinkError) {
        return {Ok: false, Reason: `the copy landed but the source could not be removed (${unlinkError && unlinkError.code ? unlinkError.code : unlinkError && unlinkError.message ? unlinkError.message : "refused"}) — the verified copy stays at ${PathModule.basename(target)} and the source is untouched`, FinalName: PathModule.basename(target), FinalPath: target};
      }
    }
    return {Ok: true, FinalName: PathModule.basename(target), FinalPath: target};
  } catch (error) {
    return {Ok: false, Reason: error && error.message ? error.message : "the move failed"};
  }
});

ipcMain.handle("dupexam:delete-file", async (event, rawPath) => {
  // The normalized path (the same mixed-separator fold).
  const targetPath = typeof rawPath === "string" && rawPath.length > 0 ? PathModule.normalize(rawPath) : rawPath;
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the delete-file bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false, Reason: "rejected sender"};
  }
  // The path gate (a real absolute file only). A vanished target is a named skip, never a bare refusal (the delete loop's stale-row contract).
  if (typeof targetPath !== "string" || targetPath.length === 0 || PathModule.isAbsolute(targetPath) === false) {
    return {Ok: false, Reason: "the delete needs an existing absolute path"};
  }
  if (!FileSystemModule.existsSync(targetPath)) {
    return {Ok: false, Reason: "the file is already gone from disk (the results row was stale)", Skipped: true};
  }
  // The rate-limit gate (the mutating channels carry the bounded call budget).
  if (NativeBridgeRateLimited()) {
    return {Ok: false, Reason: "rate limited — too many native file operations per second; slow down or batch smaller"};
  }
  try {
    FileSystemModule.rmSync(targetPath, {force: false});
    return {Ok: true};
  } catch (error) {
    return {Ok: false, Reason: error && error.message ? error.message : "the delete failed"};
  }
});

ipcMain.handle("dupexam:write-text-file", async (event, rawDirPath, fileName, text) => {
  // The normalized directory path (the same mixed-separator fold).
  const dirPath = typeof rawDirPath === "string" && rawDirPath.length > 0 ? PathModule.normalize(rawDirPath) : rawDirPath;
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the write-text-file bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false};
  }
  // The path gate (the destination folder must exist).
  if (!NativeFsPathGate(dirPath, true)) {
    return {Ok: false};
  }
  // The sanitized file name (no traversal — a bare name only).
  const cleanName = PathModule.basename(String(fileName ?? ""));
  if (!cleanName || cleanName === "." || cleanName === "..") {
    return {Ok: false};
  }
  try {
    FileSystemModule.writeFileSync(PathModule.join(dirPath, cleanName), String(text ?? ""), "utf-8");
    return {Ok: true};
  } catch {
    return {Ok: false};
  }
});

ipcMain.handle("dupexam:remove-empty-dir", async (event, rawDirPath) => {
  // The normalized directory path (the same mixed-separator fold).
  const dirPath = typeof rawDirPath === "string" && rawDirPath.length > 0 ? PathModule.normalize(rawDirPath) : rawDirPath;
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the remove-empty-dir bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false};
  }
  // The path gate (the folder must exist — an already-gone folder is a success for the cleanup contract).
  if (typeof dirPath !== "string" || dirPath.length === 0 || PathModule.isAbsolute(dirPath) === false) {
    return {Ok: false};
  }
  if (!FileSystemModule.existsSync(dirPath)) {
    return {Ok: true};
  }
  try {
    // The empty-only removal — rmdir REFUSES a non-empty folder, so the operation can never lose a file.
    FileSystemModule.rmdirSync(dirPath);
    return {Ok: true};
  } catch {
    // A non-empty (or refused) folder stays — the cleanup is best-effort by design.
    return {Ok: false};
  }
});

ipcMain.handle("dupexam:path-exists", async (event, targetPath) => {
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the path-exists bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false};
  }
  if (typeof targetPath !== "string" || targetPath.length === 0 || PathModule.isAbsolute(targetPath) === false) {
    return {Ok: false};
  }
  // The probe is TOCTOU-safe: a file vanishing between the exists check and the stat must never throw inside the IPC handler (the renderer's invoke would reject and an un-guarded restore would die mid-loop). The path is NORMALIZED on entry — the renderer joins OS paths with "/" (a Windows root yields "C:\\Users\\a/sub/f.txt"), and Node's normalize folds the mixed separators into the platform's own form so every probe, move and write addresses the SAME path string.
  const normalizedTarget = PathModule.normalize(targetPath);
  try {
    return {Ok: true, Exists: FileSystemModule.existsSync(normalizedTarget), IsDir: FileSystemModule.existsSync(normalizedTarget) && FileSystemModule.statSync(normalizedTarget).isDirectory()};
  } catch {
    return {Ok: true, Exists: false, IsDir: false};
  }
});

// The taskbar-progress probe — the renderer reports the live scan ratio so the window's taskbar button carries the progress bar (Windows taskbar, macOS dock, Linux docks that support it); -1 clears it.
ipcMain.handle("dupexam:set-progress", (event, ratio) => {
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    return {Ok: false};
  }
  const win = MainWindowForUi();
  if (!win) {
    return {Ok: false};
  }
  try {
    // The clamp: anything outside [0, 1] — NaN, a negative fraction, an over-count — reads as the CLEAR value (-1): Electron removes the bar for ANY value < 0, so a -0.3 slipping through Math.max(-1, …) silently cleared it, NaN cleared it with a silent Ok, and > 1 painted a false "complete". Only a genuine 0-1 ratio paints.
    const clamped = typeof ratio === "number" && Number.isFinite(ratio) && ratio >= 0 ? Math.min(1, ratio) : -1;
    win.setProgressBar(clamped);
    return {Ok: true};
  } catch {
    return {Ok: false};
  }
});

// The byte-size probe — the native restore's already-restored check compares the size against the manifest entry (an existence-only probe accepted ANY file at the original path as restored).
ipcMain.handle("dupexam:file-size", async (event, targetPath) => {
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the file-size bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false};
  }
  if (typeof targetPath !== "string" || targetPath.length === 0 || PathModule.isAbsolute(targetPath) === false) {
    return {Ok: false};
  }
  try {
    const stat = FileSystemModule.statSync(PathModule.normalize(targetPath));
    return {Ok: true, Size: stat.isFile() ? stat.size : -1};
  } catch {
    return {Ok: true, Size: -1};
  }
});

/* ── THE FILE-TIMES BRIDGE — the Smart Organizer's By-Creation-Date technique reads the TRUE
 * birth time the filesystem carries (Windows and macOS keep one; Linux ext4 often does not),
 * with the mtime always riding along as the honest fallback (a 0 birth time reads as
 * "unknown" in the renderer, never as 1970). */
ipcMain.handle("dupexam:file-times", async (event, rawPath) => {
  // The normalized path (the same mixed-separator fold every bridge carries).
  const targetPath = typeof rawPath === "string" && rawPath.length > 0 ? PathModule.normalize(rawPath) : rawPath;
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the file-times bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false};
  }
  if (typeof targetPath !== "string" || targetPath.length === 0 || PathModule.isAbsolute(targetPath) === false) {
    return {Ok: false};
  }
  try {
    // The stat (birthtimeMs is the filesystem's own creation record; 0 means the platform keeps none).
    const stat = FileSystemModule.statSync(targetPath);
    return {
      Ok: true,
      BirthMs: stat.isFile() && Number.isFinite(stat.birthtimeMs) && stat.birthtimeMs > 0 ? Math.round(stat.birthtimeMs) : 0,
      MtimeMs: Number.isFinite(stat.mtimeMs) ? Math.round(stat.mtimeMs) : 0,
    };
  } catch {
    return {Ok: false};
  }
});


/* ── THE LINK-INFO BRIDGE (the hard-link / symlink detector) — the renderer calls
 * window.dupexamDesktop.linkInfo(path); the main process answers whether the
 * path is a SYMBOLIC LINK (lstat's isSymbolicLink) and whether it is a HARD
 * LINK to other data (stat's nlink > 1 — the inode has more than one name on
 * disk). The scan flags such files: two granted roots that alias the same
 * inode are NOT duplicates (the bytes exist once on the disk), and "deduping"
 * them would remove a link and reclaim NOTHING. The browser build (no bridge)
 * simply gets no link information — the plain-browser scans answer {Ok:false}
 * and the engine treats them as ordinary files (the platform's own limit). */
ipcMain.handle("dupexam:link-info", async (event, rawPath) => {
  // The normalized path (the same mixed-separator fold every bridge carries).
  const targetPath = typeof rawPath === "string" && rawPath.length > 0 ? PathModule.normalize(rawPath) : rawPath;
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the link-info bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false};
  }
  if (typeof targetPath !== "string" || targetPath.length === 0 || PathModule.isAbsolute(targetPath) === false) {
    return {Ok: false};
  }
  try {
    // The lstat (answers the symlink question without following the link).
    const lstat = FileSystemModule.lstatSync(targetPath);
    if (lstat.isSymbolicLink()) {
      let target = "";
      try {
        target = FileSystemModule.realpathSync(targetPath);
      } catch {
        target = "";
      }
      return {Ok: true, IsSymlink: true, IsHardLink: false, LinkCount: 1, Target: target};
    }
    // The stat (answers the hard-link question through the inode's link count).
    const stat = FileSystemModule.statSync(targetPath);
    return {Ok: true, IsSymlink: false, IsHardLink: stat.nlink > 1, LinkCount: stat.nlink, Target: ""};
  } catch {
    return {Ok: false};
  }
});

/* ── THE METADATA-STRIP BRIDGE (privacy scrubbing) — the renderer calls
 * window.dupexamDesktop.stripMetadata(path) through the preload's contextBridge;
 * the main process rewrites the file's header region in place: a JPEG's APPn/COM
 * metadata segments and an MP3's ID3v2 tag block are zeroed (the pixel and audio
 * payloads stay byte-identical — this strips the identifying fields, it never
 * re-encodes content). Returns {Ok, BytesStripped}. */
ipcMain.handle("dupexam:strip-metadata", async (event, rawPath) => {
  // The normalized path (the same mixed-separator fold every bridge carries).
  const targetPath = typeof rawPath === "string" && rawPath.length > 0 ? PathModule.normalize(rawPath) : rawPath;
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    return {Ok: false, BytesStripped: 0};
  }
  if (typeof targetPath !== "string" || targetPath.length === 0 || PathModule.isAbsolute(targetPath) === false) {
    return {Ok: false, BytesStripped: 0};
  }
  try {
    // The file descriptor + the head window (the strip decisions read the first 64 KiB).
    const fd = FileSystemModule.openSync(targetPath, "r+");
    try {
      const head = Buffer.alloc(Math.min(65536, FileSystemModule.fstatSync(fd).size));
      FileSystemModule.readSync(fd, head, 0, head.length, 0);
      let stripped = 0;
      // The JPEG APP-segment walk (FF D8 FF starts the scan; every APPn/COM segment the marker walk names is zeroed; the scan stops at SOS/DA).
      if (head.length > 4 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
        let cursor = 2;
        while (cursor + 4 <= head.length) {
          if (head[cursor] !== 0xff) {
            break;
          }
          const marker = head[cursor + 1];
          const segmentLength = head.readUInt16BE(cursor + 2);
          // The start-of-scan and the entropy-coded tail markers end the walk.
          if (marker === 0xda || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            break;
          }
          // The metadata segments: APP0 carries JFIF, APP1 carries EXIF/XMP, APP2+ carry ICC/profiles, COM carries free text. Only APP1/APP2+ and COM are stripped (APP0 JFIF is structural); the length field must be sane (>= 2 and inside the head window) — a corrupt length ends the walk instead of scribbling.
          if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) {
            if (segmentLength >= 2 && cursor + 2 + segmentLength <= head.length) {
              FileSystemModule.writeSync(fd, Buffer.alloc(segmentLength + 2, 0), 0, segmentLength + 2, cursor);
              stripped += segmentLength + 2;
            }
          }
          cursor += 2 + segmentLength;
        }
      }
      // The ID3v2 strip (a leading "ID3" tag; the 10-byte header's size is the syncsafe integer).
      if (head.length > 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
        const tagSize = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
        const total = 10 + tagSize;
        if (total > 10 && total <= head.length) {
          FileSystemModule.writeSync(fd, Buffer.alloc(total, 0), 0, total, 0);
          stripped += total;
        }
      }
      return {Ok: true, BytesStripped: stripped};
    } finally {
      FileSystemModule.closeSync(fd);
    }
  } catch (error) {
    console.warn("[DupeXam] the metadata-strip bridge failed:", error && error.message);
    return {Ok: false, BytesStripped: 0};
  }
});

/* ── THE SECURE-ERASE BRIDGE (the shred disposition) — the renderer calls
 * window.dupexamDesktop.secureErase(path); the main process overwrites the file's
 * bytes with crypto-random data across two passes, then unlinks it, so the content
 * is not recoverable from the freed blocks by casual forensic tooling. */
ipcMain.handle("dupexam:secure-erase", async (event, rawPath) => {
  // The normalized path.
  const targetPath = typeof rawPath === "string" && rawPath.length > 0 ? PathModule.normalize(rawPath) : rawPath;
  // The sender gate.
  if (!IsAllowedSender(event)) {
    return {Ok: false, Reason: "the sender was rejected"};
  }
  if (typeof targetPath !== "string" || targetPath.length === 0 || PathModule.isAbsolute(targetPath) === false) {
    return {Ok: false, Reason: "the path was not an absolute file path"};
  }
  try {
    // The size gate (the stat first — a vanished file is an honest failure).
    const size = FileSystemModule.statSync(targetPath).size;
    // The two random passes (4 MiB chunks — a multi-GB shred never materializes one full-length buffer).
    const fd = FileSystemModule.openSync(targetPath, "r+");
    try {
      const chunk = 4 * 1024 * 1024;
      for (let pass = 0; pass < 2; pass += 1) {
        for (let offset = 0; offset < size; offset += chunk) {
          const length = Math.min(chunk, size - offset);
          FileSystemModule.writeSync(fd, CryptoModule.randomBytes(length), 0, length, offset);
        }
      }
      // The metadata wash (truncate to zero — the directory entry's recorded length stops naming the old size).
      FileSystemModule.ftruncateSync(fd, 0);
    } finally {
      FileSystemModule.closeSync(fd);
    }
    FileSystemModule.unlinkSync(targetPath);
    return {Ok: true};
  } catch (error) {
    return {Ok: false, Reason: String(error && error.message ? error.message : error)};
  }
});

/* ── THE DRIVE-INFO BRIDGE (the SSD/HDD/network auto-tuning) — the renderer calls
 * window.dupexamDesktop.driveInfo(path); the main process classifies the volume a
 * path sits on (Windows drive letter / UNC share => network; POSIX mount under
 * /mnt, /media, or a cifs/nfs/sshfs type => network; otherwise the rotational flag
 * decides HDD vs SSD). Returns {Ok, Kind, Rotational, Label}. */
ipcMain.handle("dupexam:drive-info", async (event, rawPath) => {
  // The sender gate.
  if (!IsAllowedSender(event)) {
    return {Ok: false, Kind: "unknown"};
  }
  const targetPath = typeof rawPath === "string" && rawPath.length > 0 ? PathModule.normalize(rawPath) : "";
  if (!targetPath || PathModule.isAbsolute(targetPath) === false) {
    return {Ok: false, Kind: "unknown"};
  }
  try {
    // The Windows/UNC network share probe (a "\\\\name\\share" or a drive-letter map the OS reports).
    if (/^\\\\[^\\]+\\/.test(targetPath) || /^\/\/\//.test(targetPath)) {
      return {Ok: true, Kind: "network", Rotational: null, Label: "network share"};
    }
    // The POSIX mount table probe (cifs/nfs/sshfs/smb mounts and the /mnt, /media roots read as network).
    try {
      const mounts = FileSystemModule.readFileSync("/proc/self/mounts", "utf8");
      const prefix = targetPath.split("/").slice(0, 3).join("/");
      for (const line of mounts.split("\n")) {
        const mountPoint = line.split(" ")[1];
        if (mountPoint && (mountPoint === prefix || (mountPoint.length > 1 && prefix.startsWith(mountPoint + "/")))) {
          const type = line.split(" ")[2] || "";
          if (/cifs|nfs|sshfs|smb|webdav/i.test(type)) {
            return {Ok: true, Kind: "network", Rotational: null, Label: type};
          }
        }
      }
    } catch {
      // No /proc mount table (a non-Linux shell) — the rotational probe below still runs.
    }
    // The rotational probe (the SysFS/udev queue flag; true = a spinning disk).
    try {
      // Resolve the device backing the path's deepest mount and read its queue/rotational flag.
      const mounts = FileSystemModule.readFileSync("/proc/self/mounts", "utf8");
      let best = "";
      for (const line of mounts.split("\n")) {
        const mountPoint = line.split(" ")[1];
        if (mountPoint && targetPath.startsWith(mountPoint) && mountPoint.length > best.length) {
          best = mountPoint;
        }
      }
      if (best) {
        const source = mounts.split("\n").find((line) => line.split(" ")[1] === best)?.split(" ")[0] ?? "";
        const device = source.split("/").pop();
        const rotational = FileSystemModule.readFileSync(`/sys/class/block/${device.replace(/\d+$/, "")}/queue/rotational`, "utf8").trim();
        return {Ok: true, Kind: rotational === "1" ? "hdd" : "ssd", Rotational: rotational === "1", Label: device};
      }
    } catch {
      // The sysfs probe missed (a non-Linux shell or a virtual device) — unknown, the app tunes by its own throughput governor anyway.
    }
    return {Ok: true, Kind: "unknown", Rotational: null, Label: ""};
  } catch {
    return {Ok: false, Kind: "unknown"};
  }
});

/* ── THE POWER-STATE BRIDGE (the battery-saver throttle) — the renderer calls
 * window.dupexamDesktop.powerState(); the main process reads the OS battery state
 * (Windows AC status / Linux /sys/class/power_supply / macOS pmset when present).
 * Returns {Ok, OnBattery, ChargePercent}. */
ipcMain.handle("dupexam:power-state", async (event) => {
  // The sender gate.
  if (!IsAllowedSender(event)) {
    return {Ok: false, OnBattery: false, ChargePercent: null};
  }
  try {
    // The Linux supply walk (the first battery the sysfs exposes).
    if (process.platform === "linux") {
      try {
        const supplies = FileSystemModule.readdirSync("/sys/class/power_supply");
        for (const name of supplies) {
          const type = FileSystemModule.readFileSync(`/sys/class/power_supply/${name}/type`, "utf8").trim();
          if (type !== "Battery") {
            continue;
          }
          const status = FileSystemModule.readFileSync(`/sys/class/power_supply/${name}/status`, "utf8").trim();
          const chargeNow = Number(FileSystemModule.readFileSync(`/sys/class/power_supply/${name}/charge_now`, "utf8").trim());
          const chargeFull = Number(FileSystemModule.readFileSync(`/sys/class/power_supply/${name}/charge_full`, "utf8").trim());
          const percent = Number.isFinite(chargeNow) && Number.isFinite(chargeFull) && chargeFull > 0 ? Math.round(100 * chargeNow / chargeFull) : null;
          return {Ok: true, OnBattery: status !== "Charging" && status !== "Full", ChargePercent: percent};
        }
      } catch {
        // No battery (a desktop machine) — not on battery, the throttle never engages.
      }
      return {Ok: true, OnBattery: false, ChargePercent: null};
    }
    // The Windows AC status (the WM_POWERBRODCAST-independent file probe).
    if (process.platform === "win32") {
      const status = require("node:child_process").execFileSync("powershell.exe", ["-NoProfile", "-Command", "(Get-CimInstance Win32_Battery).BatteryStatus; [Console]::Write((Get-CimInstance Win32_Battery).EstimatedChargeRemaining)"], {encoding: "utf8"}).trim();
      const lines = status.split(/\r?\n/).filter(Boolean);
      const batteryStatus = lines.length > 0 ? Number(lines[0]) : 0;
      const percent = lines.length > 1 ? Number(lines[1]) : null;
      // 2 = on AC power, 1 = discharging, 0/no battery = a desktop.
      return {Ok: true, OnBattery: batteryStatus === 1, ChargePercent: Number.isFinite(percent) ? percent : null};
    }
    // The macOS battery (pmset).
    if (process.platform === "darwin") {
      const raw = require("node:child_process").execFileSync("pmset", ["-g", "batt"], {encoding: "utf8"});
      const percent = Number((raw.match(/(\d+)%/) || [])[1] ?? NaN);
      const charging = /charged|charging|AC Power/i.test(raw);
      return {Ok: true, OnBattery: !charging, ChargePercent: Number.isFinite(percent) ? percent : null};
    }
    return {Ok: true, OnBattery: false, ChargePercent: null};
  } catch {
    return {Ok: false, OnBattery: false, ChargePercent: null};
  }
});

/* ── THE MMAP-VERIFY BRIDGE (the multi-GB byte verification) — the renderer calls
 * window.dupexamDesktop.mmapVerify(pathA, pathB); the main process maps both files
 * read-only through fs.read over 8 MiB windows (the honest mmap substitute: Node's
 * fs keeps no portable mmap, so the windowed compare keeps the RAM bound at two
 * 8 MiB buffers regardless of the files' size) and compares every window. Returns
 * {Ok, Identical}. */
ipcMain.handle("dupexam:mmap-verify", async (event, rawPathA, rawPathB) => {
  // The sender gate.
  if (!IsAllowedSender(event)) {
    return {Ok: false, Identical: false};
  }
  const pathA = typeof rawPathA === "string" ? PathModule.normalize(rawPathA) : "";
  const pathB = typeof rawPathB === "string" ? PathModule.normalize(rawPathB) : "";
  if (!pathA || !pathB || !PathModule.isAbsolute(pathA) || !PathModule.isAbsolute(pathB)) {
    return {Ok: false, Identical: false};
  }
  try {
    const sizeA = FileSystemModule.statSync(pathA).size;
    const sizeB = FileSystemModule.statSync(pathB).size;
    // The size short-circuit (the same contract the in-page verify carries).
    if (sizeA !== sizeB) {
      return {Ok: true, Identical: false};
    }
    const window = 8 * 1024 * 1024;
    const fdA = FileSystemModule.openSync(pathA, "r");
    const fdB = FileSystemModule.openSync(pathB, "r");
    try {
      const bufA = Buffer.alloc(window);
      const bufB = Buffer.alloc(window);
      for (let offset = 0; offset < sizeA; offset += window) {
        const readA = FileSystemModule.readSync(fdA, bufA, 0, Math.min(window, sizeA - offset), offset);
        const readB = FileSystemModule.readSync(fdB, bufB, 0, Math.min(window, sizeA - offset), offset);
        if (readA !== readB || bufA.compare(bufB, 0, readA, 0, readB) !== 0) {
          return {Ok: true, Identical: false};
        }
      }
      return {Ok: true, Identical: true};
    } finally {
      FileSystemModule.closeSync(fdA);
      FileSystemModule.closeSync(fdB);
    }
  } catch (error) {
    console.warn("[DupeXam] the mmap-verify bridge failed:", error && error.message);
    return {Ok: false, Identical: false};
  }
});

/* ── THE WEBHOOK BRIDGE (the home-lab integration) — the renderer calls
 * window.dupexamDesktop.postWebhook(url, body); the main process POSTs the JSON
 * body to the URL ONLY when it names the loopback (127.0.0.1 or localhost) — a
 * remote endpoint is refused, so a scan summary can never leak to the internet
 * through this bridge. Returns {Ok, Status, Reason}. */
ipcMain.handle("dupexam:post-webhook", async (event, rawUrl, body) => {
  // The sender gate.
  if (!IsAllowedSender(event)) {
    return {Ok: false, Status: 0, Reason: "the sender was rejected"};
  }
  // The loopback-only contract (the URL must parse and name the local host).
  let parsed;
  try {
    parsed = new URL(typeof rawUrl === "string" ? rawUrl : "");
  } catch {
    return {Ok: false, Status: 0, Reason: "the URL does not parse"};
  }
  if (parsed.protocol !== "http:" || (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost" && parsed.hostname !== "[::1]")) {
    return {Ok: false, Status: 0, Reason: "only loopback http endpoints are accepted (127.0.0.1 / localhost / [::1])"};
  }
  try {
    const response = await fetch(parsed.toString(), {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(5000),
    });
    return {Ok: response.ok, Status: response.status, Reason: response.ok ? "" : `the endpoint answered ${response.status}`};
  } catch (error) {
    return {Ok: false, Status: 0, Reason: String(error && error.message ? error.message : error)};
  }
});

/* ── THE APPEND-MANIFEST-LINE BRIDGE (the crash-resilient incremental manifest)
 * — the renderer calls window.dupexamDesktop.appendManifestLine(dirPath, fileName, line)
 * after EVERY completed move; the main process appends the line and fsyncs, so a
 * crash mid-batch leaves the manifest naming every move that already happened.
 * Returns {Ok}. */
ipcMain.handle("dupexam:append-manifest-line", async (event, rawDirPath, rawFileName, line) => {
  // The sender gate.
  if (!IsAllowedSender(event)) {
    return {Ok: false};
  }
  const dirPath = typeof rawDirPath === "string" && rawDirPath.length > 0 ? PathModule.normalize(rawDirPath) : "";
  const fileName = typeof rawFileName === "string" && /^[^\\/]+$/.test(rawFileName) ? rawFileName : "";
  if (!dirPath || !fileName || PathModule.isAbsolute(dirPath) === false || typeof line !== "string") {
    return {Ok: false};
  }
  try {
    // The append + the durability sync (the fsync carries the line past an OS crash too).
    const fd = FileSystemModule.openSync(PathModule.join(dirPath, fileName), "a");
    try {
      FileSystemModule.writeSync(fd, line.endsWith("\n") ? line : line + "\n");
      FileSystemModule.fsyncSync(fd);
    } finally {
      FileSystemModule.closeSync(fd);
    }
    return {Ok: true};
  } catch (error) {
    console.warn("[DupeXam] the manifest-append bridge failed:", error && error.message);
    return {Ok: false};
  }
});

/* ── THE DESKTOP-CONFIG BRIDGE — the renderer calls window.dupexamDesktop
 * .getDesktopConfig() / .setDesktopConfig(patch) through the preload's
 * contextBridge; the main process reads dupexam-desktop.json (the same
 * candidates the boot path reads) and writes the user-data copy so a pick
 * applies at the next launch without elevation. The exact-origin gate the
 * OS bridges carry protects this channel too. */
ipcMain.handle("dupexam:get-desktop-config", (event) => {
  // The sender gate (only the EXACT local app origin may call the bridge).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the desktop-config bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false};
  }
  const read = ReadDesktopConfig();
  return {
    Ok: true,
    Config: {
      Port: read && Number.isInteger(Number(read.Config.port)) && Number(read.Config.port) >= 1024 && Number(read.Config.port) <= 65535 ? Number(read.Config.port) : DEFAULT_PORT_NUMBER,
      UpdateChannel: read && read.Config.updateChannel === "beta" ? "beta" : "stable",
      WatchdogEnabled: read ? read.Config.watchdogEnabled === true : false,
      WatchdogSilent: read ? read.Config.watchdogSilent === true : false,
      WatchdogFolders: read && Array.isArray(read.Config.watchdogFolders) ? read.Config.watchdogFolders.filter((entry) => typeof entry === "string") : [],
      BatterySaver: read ? read.Config.batterySaver === true : false,
      GpuDisabled: read ? read.Config.gpuDisabled === true : false,
      AngleBackend: read && typeof read.Config.angleBackend === "string" ? read.Config.angleBackend : "",
      Source: read ? read.Source : "",
    },
  };
});

ipcMain.handle("dupexam:set-desktop-config", (event, patch) => {
  // The sender gate (the exact-origin contract).
  if (!IsAllowedSender(event)) {
    console.warn("[DupeXam] the desktop-config bridge rejected a foreign sender:", event.senderFrame ? event.senderFrame.url : "");
    return {Ok: false, Message: "rejected sender"};
  }
  // The patch gate (only the known keys, each validated — nothing else rides into the config file).
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return {Ok: false, Message: "the patch must be an object"};
  }
  const merged = {};
  const read = ReadDesktopConfig();
  if (read) {
    Object.assign(merged, read.Config);
  }
  if ("Port" in patch) {
    const port = Number(patch.Port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      return {Ok: false, Message: "pick a port between 1024 and 65535"};
    }
    merged.port = port;
  }
  if ("UpdateChannel" in patch) {
    merged.updateChannel = patch.UpdateChannel === "beta" ? "beta" : "stable";
  }
  if ("GpuDisabled" in patch) {
    merged.gpuDisabled = patch.GpuDisabled === true;
  }
  if ("AngleBackend" in patch) {
    const allowed = ["", "gl", "d3d11", "vulkan", "swiftshader"];
    if (typeof patch.AngleBackend !== "string" || !allowed.includes(patch.AngleBackend)) {
      return {Ok: false, Message: "the ANGLE backend must be one of gl, d3d11, vulkan, swiftshader or the default"};
    }
    merged.angleBackend = patch.AngleBackend;
  }
  if ("WatchdogEnabled" in patch) {
    merged.watchdogEnabled = patch.WatchdogEnabled === true;
  }
  if ("WatchdogSilent" in patch) {
    merged.watchdogSilent = patch.WatchdogSilent === true;
  }
  if ("WatchdogFolders" in patch) {
    merged.watchdogFolders = Array.isArray(patch.WatchdogFolders) ? patch.WatchdogFolders.filter((entry) => typeof entry === "string") : [];
  }
  if ("BatterySaver" in patch) {
    merged.batterySaver = patch.BatterySaver === true;
  }
  // The write to the USER-DATA copy (writable without elevation; applied at the next launch).
  const target = PathModule.join(app.getPath("userData"), DESKTOP_CONFIG_NAME);
  try {
    FileSystemModule.writeFileSync(target, JSON.stringify(merged, null, 2) + "\n", "utf-8");
    return {Ok: true, Message: `saved to ${target} — applied at the next launch`, Config: merged};
  } catch (error) {
    return {Ok: false, Message: error && error.message ? error.message : "the write failed"};
  }
});

// Resolve the MIME type for an image file based on its extension.
function GetImageMimeType(filePath) {
  // Extract the lowercase file extension.
  const fileExtension = PathModule.extname(filePath).toLowerCase();
  // Return the PNG MIME type when the extension matches PNG.
  if (fileExtension === ".png") {
    return "image/png";
  }
  // Return the SVG MIME type when the extension matches SVG.
  if (fileExtension === ".svg") {
    return "image/svg+xml";
  }
  // Default to the PNG MIME type for any unknown extension.
  return "image/png";
}

// Resolve the first existing splash image across all candidate locations.
function ResolveSplashImageSource() {
  // Build the list of candidate base directories in priority order.
  const candidateDirs = [
    publicDir,
    PathModule.join(__dirname, "public"),
    PathModule.join(process.resourcesPath ?? "", "public"),
  ];
  // Build the list of candidate filenames, transparent first then opaque fallback.
  const candidateFiles = ["splash-logo.png", "android-chrome-512x512.png"];
  // Iterate over each candidate filename.
  for (const fileName of candidateFiles) {
    // Iterate over each candidate directory for the current filename.
    for (const dir of candidateDirs) {
      // Compose the absolute path for this directory and filename.
      const candidatePath = PathModule.join(dir, fileName);
      // Return the candidate path if the file actually exists on disk.
      if (FileSystemModule.existsSync(candidatePath)) {
        return candidatePath;
      }
    }
  }
  // Return null when no splash image could be located.
  return null;
}

// Create and display a frameless, fully transparent splash window.
function CreateSplashWindow() {
  // Log the initiation of the splash window creation.
  LogMessage("Creating splash window.");
  // Guard the entire splash so a missing asset never aborts startup.
  try {
    // Resolve the best available splash image path.
    const splashImagePath = ResolveSplashImageSource();
    // Log the resolved splash image path for diagnostics.
    LogMessage(`Splash image resolved: ${splashImagePath === null ? "NONE" : splashImagePath}`);
    // Abort the splash gracefully when no image asset is available.
    if (splashImagePath === null) {
      // Log that the splash was skipped due to a missing image.
      LogMessage("Splash skipped: no image asset found.");
      // Return early without throwing so the server still starts.
      return;
    }
    // Read the logo bytes from disk synchronously.
    const imageBuffer = FileSystemModule.readFileSync(splashImagePath);
    // Encode the logo bytes into a base64 string.
    const imageBase64 = imageBuffer.toString("base64");
    // Resolve the MIME type for the logo asset.
    const imageMimeType = GetImageMimeType(splashImagePath);
    // Build a data URI for the embedded logo image.
    const imageDataUri = `data:${imageMimeType};base64,${imageBase64}`;
    // Build a transparent HTML document that centers the logo with no gutters — the logo ANIMATES IN (opacity 0→1 + a gentle 0.94→1 scale over ~280 ms) so splash → boot screen → shell plays as ONE continuous crossfade, and the BOOT-PROGRESS STAGE LINE under the logo names what the boot is doing right now ("Preparing the server…", "Waiting for the local server…"); prefers-reduced-motion turns the animation off.
    const splashHtml = `<html><head><style>html,body{margin:0;padding:0;width:100%;height:100%;background:transparent;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;}img{max-width:72%;max-height:72%;object-fit:contain;-webkit-user-select:none;user-select:none;pointer-events:none;opacity:0;transform:scale(0.94);animation:splashIn 280ms ease-out 40ms forwards;}@keyframes splashIn{to{opacity:1;transform:scale(1);}}#stage{color:#64748b;font-size:12px;letter-spacing:0.2px;opacity:0;transition:opacity 200ms ease;}#stage.on{opacity:1;}@media (prefers-reduced-motion:reduce){img{animation:none;opacity:1;transform:none;}}</style></head><body><img src="${imageDataUri}" alt="DupeXam"><div id="stage">Starting…</div></body></html>`;
    // Instantiate a new frameless and transparent BrowserWindow for the splash screen.
    splashWindowInstance = new BrowserWindow({
      width: 360,
      height: 360,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      resizable: false,
      movable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
    });
    // Load the in-memory transparent HTML document into the splash window.
    splashWindowInstance.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml)}`);
    // Reveal the splash window only after the first paint to avoid any flash.
    splashWindowInstance.once("ready-to-show", () => {
      // Display the splash window to the user.
      splashWindowInstance.show();
      // Log the successful display of the splash window.
      LogMessage("Splash window displayed.");
    });
  } catch (error) {
    // Log the splash error message so silent aborts become visible.
    LogMessage(`Splash error: ${error.message}`);
    // Log the splash error stack trace for debugging purposes.
    LogMessage(error.stack);
  }
}

// Read the persisted theme's page background from the app's userData partition (the same
// "dupexam.settings.v1" localStorage record the web app's boot script reads) — the native window
// background then matches the theme BEFORE any web content composites, so the splash → IDE
// handoff never flashes a foreign color. A missing/corrupt record, a missing file, or any error
// falls back to the default light background (#f7f8f9) — never the old hardcoded near-black.
function ReadPersistedThemeBackground() {
  try {
    const leveldbDir = PathModule.join(app.getPath("userData"), "Partitions", "dupexam", "Local Storage", "leveldb");
    const candidates = [leveldbDir, PathModule.join(app.getPath("userData"), "Local Storage", "leveldb")];
    for (const dir of candidates) {
      if (!FileSystemModule.existsSync(dir)) continue;
      // The .log/.ldb files carry the raw localStorage records; a _KEY prefix scan finds the settings JSON without a LevelDB parser (the value is stored as a UTF-8 JSON string inside the record).
      for (const file of FileSystemModule.readdirSync(dir)) {
        if (!file.endsWith(".log") && !file.endsWith(".ldb")) continue;
        try {
          const raw = FileSystemModule.readFileSync(PathModule.join(dir, file)).toString("latin1");
          const marker = "dupexam.settings.v1";
          const at = raw.indexOf(marker);
          if (at === -1) continue;
          // The JSON payload follows the key: scan forward for the first "{" and parse to the matching close (a tolerant read — a malformed record falls back).
          const start = raw.indexOf("{", at);
          if (start === -1) continue;
          let depth = 0;
          for (let i = start; i < raw.length && i - start < 200000; i += 1) {
            const ch = raw[i];
            if (ch === "{") depth += 1;
            if (ch === "}") {
              depth -= 1;
              if (depth === 0) {
                const parsed = JSON.parse(raw.slice(start, i + 1));
                // The system mode resolves through the OS (nativeTheme) — the same prefers-color-scheme the web app's boot script consults.
                const dark = parsed.themeMode === "dark" || (parsed.themeMode === "system" && nativeTheme.shouldUseDarkColors);
                const themeId = typeof parsed.themeId === "string" ? parsed.themeId : "dupexam-light";
                // The theme's --bg value (kept in step with the palette table; unknown ids fall back to the default pair).
                const bgByTheme = {
                  "dupexam-light": "#f7f8f9", "dupexam-dark": "#0e1116",
                  "github-light": "#ffffff", "github-dark": "#0d1117",
                  "catppuccin-latte": "#eff1f5", "catppuccin-mocha": "#1e1e2e",
                  "dracula": "#282a36", "nord": "#2e3440", "nord-light": "#f2f4f8",
                  "paper-sepia": "#f6f0e4", "gruvbox-light": "#fbf1c7",
                };
                const fallback = dark ? "#0e1116" : "#f7f8f9";
                return bgByTheme[themeId] ?? fallback;
              }
            }
          }
        } catch (_fileError) {
          // One unreadable leveldb file — try the next.
        }
      }
    }
  } catch (themeError) {
    LogMessage(`The persisted theme read fell back to the default background: ${themeError.message}`);
  }
  return "#f7f8f9";
}

// Update the splash's BOOT-PROGRESS stage line — best-effort: a missing/destroyed splash simply swallows the update. Stages are short, human labels; the transitions fade in the label itself.
function UpdateSplashStage(stageLabel) {
  if (splashWindowInstance === null) return;
  try {
    splashWindowInstance.webContents.executeJavaScript(
      `var s=document.getElementById('stage');if(s){s.textContent=${JSON.stringify(String(stageLabel))};s.classList.add('on');}`,
      true
    ).catch(() => { /* an already-closed splash rejects silently */ });
  } catch (stageError) {
    LogMessage(`Splash stage update failed: ${stageError.message}`);
  }
}

// Force the MAIN window to the foreground after the splash dies — the Windows-safe raise. A plain focus() after the splash's destruction is a SetForegroundWindow from a process that just LOST the foreground (the OS hands activation to the previously-focused app when the splash closes), and Windows denies that with a taskbar flash instead of a raise — the "I have to click the app in the taskbar" experience. The brief alwaysOnTop raise on Windows forces the Z-order past the denial, then releases it; a delayed re-check focuses once more when the first attempt was beaten by the handoff, and macOS resolves through app.focus() first.
function FocusMainWindowAfterSplash() {
  // The window must exist and be alive.
  if (mainWindowInstance === null || mainWindowInstance.isDestroyed()) {
    return;
  }
  try {
    // A minimized window must restore before it can focus.
    if (mainWindowInstance.isMinimized()) {
      mainWindowInstance.restore();
    }
    // macOS resolves the app activation first (the dock-level focus), then the window raise.
    if (process.platform === "darwin") {
      app.focus();
    }
    // The Windows foreground denial workaround: a one-beat alwaysOnTop raise lifts the window above the denial, then releases.
    if (process.platform === "win32") {
      mainWindowInstance.setAlwaysOnTop(true, "screen-saver");
    }
    mainWindowInstance.show();
    mainWindowInstance.focus();
    mainWindowInstance.moveTop();
    if (process.platform === "win32") {
      mainWindowInstance.setAlwaysOnTop(false);
    }
    LogMessage("Focused the main window after the splash closed.");
    // The handoff retry: the OS can still hand activation to the previously-focused app a beat AFTER the raise above (the splash's destroy completes asynchronously on some shells); one delayed re-check recovers the focus so the boot never ends behind another window.
    setTimeout(() => {
      if (mainWindowInstance === null || mainWindowInstance.isDestroyed() || mainWindowInstance.isFocused()) {
        return;
      }
      try {
        if (process.platform === "win32") {
          mainWindowInstance.setAlwaysOnTop(true, "screen-saver");
        }
        mainWindowInstance.show();
        mainWindowInstance.focus();
        mainWindowInstance.moveTop();
        if (process.platform === "win32") {
          mainWindowInstance.setAlwaysOnTop(false);
        }
        LogMessage("Re-focused the main window (the first post-splash raise lost the activation race).");
      } catch (retryError) {
        LogMessage(`Post-splash focus retry failed: ${retryError.message}`);
      }
    }, 450);
  } catch (focusError) {
    // A failed focus never blocks the boot — the window is already visible.
    LogMessage(`Post-splash focus failed: ${focusError.message}`);
  }
}

// Close and destroy the splash window instance safely — with a FADE OUT first: the splash document's <img> gets a 300 ms opacity transition, then the window destroys, so the splash → app cut is a continuous crossfade.
function CloseSplashWindow() {
  // Check the splash window instance currently exists (and is alive — an app.quit during the fade once destroyed it under this function's feet).
  if (splashWindowInstance !== null && !splashWindowInstance.isDestroyed()) {
    // Guard the fade so a failing executeJavaScript never blocks the close.
    try {
      // Ask the splash document to fade its logo out over 300 ms.
      splashWindowInstance.webContents.executeJavaScript(
        "document.body.style.transition = 'opacity 300ms ease'; document.body.style.opacity = '0';",
        true
      ).catch(() => { /* an already-navigated window rejects — the close below still runs */ });
    } catch (error) {
      // Log the fade failure so silent aborts become visible.
      LogMessage(`Splash fade error: ${error.message}`);
    }
    // Destroy the splash after the fade has had its 300 ms.
    setTimeout(() => {
      // Check again — the window may already be gone (the closed handler below nulls the reference; isDestroyed covers the in-between beat where the reference survived a destroy).
      if (splashWindowInstance !== null && !splashWindowInstance.isDestroyed()) {
        // Close the splash window.
        splashWindowInstance.close();
        // Log the successful closure of the splash.
        LogMessage("Splash window closed.");
      }
      // Nullify the reference to allow garbage collection (safe even when the closed handler already did).
      splashWindowInstance = null;
      // THE POST-SPLASH FOCUS: the splash owned the OS activation until this exact moment — the Windows-safe raise in FocusMainWindowAfterSplash recovers the foreground the OS tries to hand back to the previously-focused app, so the boot ends with the IDE as the active window.
      FocusMainWindowAfterSplash();
    }, 320);
  } else {
    // No splash to close (the asset was missing, or it already died) — the focus contract still applies.
    FocusMainWindowAfterSplash();
  }
}

// Prepare the Next.js standalone directory and start the server IN-PROCESS (the packaged layout keeps the standalone tree beside app.asar.unpacked; the dev tree carries it at the repository root).
function PrepareAndStartServer() {
  // Log the initiation of the server preparation function.
  LogMessage("Starting PrepareAndStartServer function.");
  // BOOT-PROGRESS — the heavy steps each name their stage.
  UpdateSplashStage("Preparing the local server…");
  // The standalone candidates in precedence order (the unpacked asar layout first, the dev tree second).
  const standaloneCandidates = [
    PathModule.join(process.resourcesPath, "app.asar.unpacked", ".next", "standalone"),
    PathModule.join(__dirname, ".next", "standalone"),
  ];
  // The first existing candidate wins (a missing tree is a KNOWN-FATAL condition — the fatal dialog fires NOW instead of burning the full two-minute server wait on a message that misdiagnoses the problem).
  const standaloneDir = standaloneCandidates.find((candidate) => FileSystemModule.existsSync(candidate));
  if (!standaloneDir) {
    LogMessage("No standalone build found (.next/standalone) — run `bun run build` first.");
    dialog.showErrorBox("DupeXam could not start", `The application package is missing its server build (.next/standalone) — the workbench cannot boot.\n\nReinstall the app (or, in a development checkout, run \`bun run build\` first). The DupeXamDebugLog.log in your user data folder has the boot details.`);
    setTimeout(() => app.quit(), 250);
    return;
  }
  // Define the absolute path to the Next.js server entry point.
  const serverPath = PathModule.join(standaloneDir, "server.js");
  // Log the resolved standalone directory path.
  LogMessage(`Standalone directory: ${standaloneDir}`);
  // Log the resolved server entry point path.
  LogMessage(`Server path: ${serverPath}`);
  // The runtime asset verification (the build-time scripts/copy-standalone.mjs stages .next/static and public/ INTO the standalone tree — the old runtime "copy" branches read sources the packager never ships, so they were dead code that silently promised 404 protection that could never run; the honest replacement VERIFIES the staged assets and names a missing set loudly).
  const requiredRuntimeAssets = [PathModule.join(standaloneDir, ".next", "static"), PathModule.join(standaloneDir, "public")];
  requiredRuntimeAssets.forEach((assetDir) => {
    if (!FileSystemModule.existsSync(assetDir)) {
      LogMessage(`WARNING: the standalone tree is missing ${PathModule.basename(assetDir)} — the workbench may render without its static assets. Rebuild the package (bun run build) if the app appears unstyled.`);
    }
  });

  // Configure the environment variable for the server port.
  process.env.PORT = String(portNumber);
  // BOOT-PROGRESS — assets staged, the server boots next.
  UpdateSplashStage("Starting the local server…");
  // Configure the environment variable for the server hostname.
  process.env.HOSTNAME = "127.0.0.1";
  try {
    // Log the action of changing the working directory.
    LogMessage("Changing working directory to standalone directory.");
    // Change the current working directory to the standalone directory.
    process.chdir(standaloneDir);
    // Log the action of requiring the Next.js server module.
    LogMessage("Requiring the Next.js standalone server.");
    // Require the Next.js standalone server module to start it IN-PROCESS (the child-process spawn under ELECTRON_RUN_AS_NODE cannot resolve the asar-packed entry; the in-process require is the packaged layout's proven contract).
    require(serverPath);
    // Log the successful requirement of the Next.js server.
    LogMessage("Next.js server required successfully.");
  } catch (error) {
    // Log the error message if requiring the server fails.
    LogMessage(`Error starting Next.js server: ${error.message}`);
    // Log the full error stack trace for debugging purposes.
    LogMessage(error.stack);
  }
}

let WaitForServerSettled = false;

// Wait for the Next.js server to be ready to accept network connections — DEADLINE-BOUNDED: when the server module failed to boot (the require above catches and only logs), the app sat on the splash "Waiting for the local server…" indefinitely. After SERVER_WAIT_LIMIT_MS with zero successful contact, a fatal-startup dialog says so and the app quits instead of spinning forever.
function WaitForServer(callback, startedAt = Date.now()) {
  // Log the initiation of the server readiness check.
  LogMessage(`Waiting for server to be ready on port ${portNumber}.`);
  // Attempt to connect to the server port to verify readiness.
  const client = NetModule.connect({port: portNumber, host: "127.0.0.1"}, () => {
    // Terminate the test connection upon successful contact.
    client.end();
    // The once-guard arms ONLY here, on success (arming it on entry starved the 250 ms retry — a port still closed at the first probe then retried into the guard and hung the splash forever). The read below makes the variable a used guard, not a dead assignment: a late error event on this ended socket must not re-arm the retry and invoke the callback twice.
    if (WaitForServerSettled) { return; }
    WaitForServerSettled = true;
    // Log the successful verification of server readiness.
    LogMessage("Server is ready. Invoking callback.");
    // Execute the provided callback function to proceed with window creation.
    callback();
  });
  // Handle connection errors by retrying after a short delay.
  client.on("error", () => {
    // BOOT-PROGRESS — the wait loop reports at most once a second (the loop polls every 250 ms; the label must not flicker).
    const waitStage = `Waiting for the local server… (port ${portNumber})`;
    if (splashWaitStageAt === null || Date.now() - splashWaitStageAt > 1000) {
      splashWaitStageAt = Date.now();
      UpdateSplashStage(waitStage);
    }
    if (Date.now() - startedAt > SERVER_WAIT_LIMIT_MS) {
      // The deadline expired — the server never came up. Say so and quit (the debug log above carries the boot error's full stack).
      LogMessage(`Server did not answer within ${SERVER_WAIT_LIMIT_MS / 1000}s on port ${portNumber} — giving up.`);
      dialog.showMessageBox({
        type: "error",
        buttons: ["Quit"],
        defaultId: 0,
        noLink: true,
        title: "DupeXam could not start",
        message: "The local server did not start in time",
        detail: `Nothing answered on port ${portNumber} within ${SERVER_WAIT_LIMIT_MS / 1000} seconds. The DupeXamDebugLog.log in your user data folder has the boot error — free the port or relaunch and pick another in Settings ▸ Desktop.`
      }).finally(() => app.quit());
      return;
    }
    // Schedule a recursive call to check server readiness again after 250 milliseconds.
    setTimeout(() => WaitForServer(callback, startedAt), 250);
  });
}

// The persisted window-state file — bounds + maximized flag die with the window unless saved; the file lives in userData next to the other desktop state.
function ReadWindowState() {
  try {
    const statePath = PathModule.join(app.getPath("userData"), "dupexam-window-state.json");
    const parsed = JSON.parse(FileSystemModule.readFileSync(statePath, "utf-8"));
    if (parsed && typeof parsed === "object" && Number.isFinite(parsed.x) && Number.isFinite(parsed.y) && Number.isFinite(parsed.width) && Number.isFinite(parsed.height)) {
      // GEOMETRY SANITY — a corrupted state file (width:-5) produced a broken window that then PERSISTED via the close handler. Degenerate bounds fall back to defaults. The minimums MATCH the BrowserWindow's own minWidth/minHeight (960×600) — a state below them could never restore as saved (the window clamps on creation), so it reads as corrupt and defaults apply.
      const minW = 960, minH = 600, maxW = 16384, maxH = 16384;
      if (parsed.width < minW || parsed.height < minH || parsed.width > maxW || parsed.height > maxH) return null;
      return {x: parsed.x, y: parsed.y, width: parsed.width, height: parsed.height, maximized: parsed.maximized === true};
    }
  } catch { /* no state yet — defaults apply */
  }
  return null;
}

// Persist the window's bounds (a debounced write on move/resize + a final write on close — see the close interceptor).
function SaveWindowState() {
  try {
    if (mainWindowInstance === null || mainWindowInstance.isDestroyed()) return;
    const bounds = mainWindowInstance.getNormalBounds();
    const state = {x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, maximized: mainWindowInstance.isMaximized()};
    const userDataDir = app.getPath("userData");
    if (!FileSystemModule.existsSync(userDataDir)) FileSystemModule.mkdirSync(userDataDir, {recursive: true});
    FileSystemModule.writeFileSync(PathModule.join(userDataDir, "dupexam-window-state.json"), JSON.stringify(state, null, 2) + "\n", "utf-8");
  } catch (stateError) {
    LogMessage(`Window state save failed: ${stateError.message}`);
  }
}

// Create and configure the main Electron BrowserWindow.
function CreateMainWindow() {
  // Log the initiation of the main browser window creation.
  LogMessage("Creating main browser window.");
  try {
    // RESTORED GEOMETRY — the last session's bounds come back when they exist (clamped to a visible display); a first launch keeps the 1400×900 default + maximize.
    const restoredState = ReadWindowState();
    // The title-bar test: a saved window counts as visible only when its DRAGGABLE region (the top 40 px band, at least 120 px wide) intersects a display's work area — the old strict rect-intersection accepted a 1-px sliver and restored a window whose title bar was permanently off-screen (undraggable with autoHideMenuBar).
    const stillVisible = restoredState !== null && screenModule.getAllDisplays().some((display) => {
      const wa = display.workArea;
      const titleLeft = Math.max(restoredState.x, wa.x);
      const titleRight = Math.min(restoredState.x + restoredState.width, wa.x + wa.width);
      const titleTop = Math.max(restoredState.y, wa.y);
      const titleBottom = Math.min(restoredState.y + 40, wa.y + wa.height);
      return titleRight - titleLeft >= 120 && titleBottom - titleTop >= 20;
    });
    // The persisted theme's background — read from the SAME localStorage shape the boot script reads (the settings JSON under the app's userData partition), so the NATIVE window background matches the theme the web app will paint before React renders a single element. The old hardcoded near-black (#0d1117) showed as a black flash behind the fading splash whenever the persisted theme was a LIGHT one (the default) — the window showed its own background during the beat between show() and the app's first composited frame.
    const windowBackground = ReadPersistedThemeBackground();
    // Instantiate the main BrowserWindow with specified dimensions and preferences.
    mainWindowInstance = new BrowserWindow({
      width: restoredState && stillVisible ? restoredState.width : 1400,
      height: restoredState && stillVisible ? restoredState.height : 900,
      ...(restoredState && stillVisible ? {x: restoredState.x, y: restoredState.y} : {}),
      minWidth: 960,
      minHeight: 600,
      show: false,
      title: "DupeXam",
      backgroundColor: windowBackground,
      // The window icon: the purpose-built multi-size ICO on Windows (the 16/24/32 px taskbar sizes render crisp instead of a downscaled 512 PNG), the high-resolution PNG on macOS and Linux.
      icon: PathModule.join(publicDir, process.platform === "win32" && FileSystemModule.existsSync(PathModule.join(publicDir, "icon.ico")) ? "icon.ico" : "android-chrome-512x512.png"),
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        // Sandboxed (the preload only uses contextBridge + ipcRenderer.invoke — both work sandboxed; the extra privilege was never needed).
        sandbox: true,
        preload: PathModule.join(__dirname, "preload.js"),
      },
    });

    // Maximize when the last session was maximized (or on first launch).
    if (!restoredState || !stillVisible || restoredState.maximized) {
      // Maximize the main window to fill the screen.
      mainWindowInstance.maximize();
    }
    // PERSIST the geometry while the user works (debounced) and at the end — resize/move writes are coalesced to one per 800 ms.
    let stateSaveTimer = null;
    const scheduleStateSave = () => {
      if (stateSaveTimer !== null) return;
      stateSaveTimer = setTimeout(() => {
        stateSaveTimer = null;
        SaveWindowState();
      }, 800);
    };
    mainWindowInstance.on("resize", scheduleStateSave);
    mainWindowInstance.on("move", scheduleStateSave);
    mainWindowInstance.on("close", () => {
      if (stateSaveTimer !== null) clearTimeout(stateSaveTimer);
      SaveWindowState();
    });
    // The production server URL (the workbench at /ide/ — the marketing landing page stays on the web).
    // The load failure path: the local server can die between the probe and the load — a dead error page with no affordance is not an answer. A retry reloads; a failure dialog offers the log location.
    mainWindowInstance.loadURL(`http://127.0.0.1:${portNumber}/ide/`).catch((loadError) => {
      LogMessage(`The workbench failed to load: ${loadError && loadError.message ? loadError.message : loadError}`);
      dialog.showErrorBox("DupeXam could not open the workbench", `The local server stopped answering while the window opened.\n\nRelaunch the app, and if it repeats, the debug log lives at:\n${resolvedLogFilePath ?? "(the user data folder)"}\n\n${loadError && loadError.message ? loadError.message : ""}`);
    });
    // The first-paint watchdog: the TCP probe can pass while the first HTTP request still deadlocks (a wedged middleware) — ready-to-show then never fires, the main window stays hidden, and the frameless skip-taskbar splash had NO close button and NO timeout. Past the deadline the window shows anyway and the splash dies, so the app is never unclosable.
    setTimeout(() => {
      if (mainWindowInstance !== null && !mainWindowInstance.isDestroyed() && !mainWindowInstance.isVisible()) {
        LogMessage("The workbench did not paint within the first-paint window — showing the window with the splash closed (the page may still be loading).");
        mainWindowInstance.show();
        mainWindowInstance.focus();
        CloseSplashWindow();
      }
    }, 45000);
    // Log the successful loading of the URL into the main window.
    LogMessage("Browser window created and URL loaded.");

    // Attach an event listener for when the window content is ready to be shown.
    mainWindowInstance.once("ready-to-show", () => {
      // Show the main window FIRST, then start the splash fade — the always-on-top splash keeps covering it while it fades, so the user sees one continuous crossfade into the boot logo instead of a hard cut.
      mainWindowInstance.show();
      // Take the focus explicitly — the splash OWNS the focus until it dies 320 ms later, and the OS may drop focus to nowhere instead of handing it to the now-visible workbench. The explicit call guarantees the boot ends with the IDE focused and ready for input.
      mainWindowInstance.focus();
      // Begin fading the splash out over the now-visible main window.
      CloseSplashWindow();
      // Warn once when the app was launched elevated (sudo/root): the Chromium sandbox is disabled for this session — a plain, human explanation instead of Chromium's cryptic refusal text.
      if (isElevatedExecution) {
        dialog
          .showMessageBox(mainWindowInstance, {
            type: "warning",
            buttons: ["Continue", "Exit"],
            defaultId: 0,
            noLink: true,
            title: "Running with elevated privileges",
            message: "DupeXam is running as root (sudo).",
            detail: "The Chromium sandbox is disabled for this elevated session (the only supported mode as root). For full sandboxing, close the app and run it as a regular user. Continue anyway?",
          })
          .then(({response}) => {
            // Quit the app when the user declines the elevated session.
            if (response !== 0) {
              isExitConfirmed = true;
              app.quit();
            }
          })
          .catch((error) => {
            // A failed dialog must never block startup — log and continue.
            LogMessage(`Elevation warning dialog error: ${error.message}`);
          });
      }
      // Log the successful display of the main window.
      LogMessage("Main window displayed.");
    });

    // The navigation guards (the shell must stay on the local app — a navigated page keeps the exposed bridge otherwise).
    mainWindowInstance.webContents.on("will-navigate", (event, url) => {
      if (!url.startsWith(`http://127.0.0.1:${portNumber}/`) && !url.startsWith(`http://localhost:${portNumber}/`)) {
        event.preventDefault();
      }
    });
    mainWindowInstance.webContents.setWindowOpenHandler(({url}) => {
      // External links open in the system browser, never in the privileged shell window — and only http(s) URLs reach openExternal (any other scheme stays denied; the old path handed file:/smb:/custom-protocol URLs straight to the OS).
      const isAppOrigin = (() => { try { const parsed = new URL(url); return parsed.origin === `http://127.0.0.1:${portNumber}` || parsed.origin === `http://localhost:${portNumber}`; } catch { return false; } })();
      if (url.startsWith(`http://127.0.0.1:${portNumber}/`) || url.startsWith(`http://localhost:${portNumber}/`) || isAppOrigin) {
        // A same-origin popup (the app's own blob/print windows) opens in a plain unprivileged window — the old deny-everything handler made the renderer's documented blob-URL fallback impossible inside the shell.
        return {action: "allow", overrideBrowserWindowOptions: {webPreferences: {contextIsolation: true, nodeIntegration: false, sandbox: true}}};
      }
      try {
        const parsed = new URL(url);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          void shell.openExternal(url);
        }
      } catch {
        // An unparseable URL is ignored (denied below either way).
      }
      return {action: "deny"};
    });

    // Attach an event listener for when the main window is closed.
    mainWindowInstance.on("closed", () => {
      // Log the closure of the main browser window.
      LogMessage("Browser window closed.");
      // Nullify the main window reference to allow garbage collection.
      mainWindowInstance = null;
    });

    /* ── EXIT CONFIRMATION — the IDE-STYLED modal first. The window's close
     * event is intercepted ONCE per exit attempt: the renderer is asked
     * through window.dupexamDesktopClosePrompt() (the page shows its own
     * confirmation — the same dialog family the app already uses, not an
     * OS-styled native dialog). Only when the page cannot show the modal
     * (a non-IDE surface, the DevTools, a crashed renderer) does the
     * native fallback below run. A confirmed answer sets the flag so
     * window-all-closed → app.quit() cannot re-prompt. */
    const askExitInRenderer = () => {
      // Phase 1 — the REGISTRATION PROBE, bounded: does the page register the IDE-styled prompt at all? A busy renderer (a blocked main thread never evaluates the probe), a dead one, or a non-IDE surface answers within the 2.5 s bound; anything else means the page CAN ask and the modal is on screen.
      const probe = Promise.race([
        mainWindowInstance.webContents.executeJavaScript("typeof window.dupexamDesktopClosePrompt === 'function'", true).catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      // Phase 2 — the ASK itself, UNBOUNDED: the user is looking at the IDE-styled modal, so the answer arrives when they click it. A timeout here is the double-dialog bug (the native fallback fired while the IDE modal was still open, and the user got TWO exit questions for one click); the only exits are the user's answer, a renderer crash (the executeJavaScript rejects) or a navigation (the same rejection), which fall back to the native dialog honestly.
      return probe.then((registered) => {
        if (registered !== true) {
          return null;
        }
        return mainWindowInstance.webContents
          .executeJavaScript(
            "window.dupexamDesktopClosePrompt().then((exitFlag) => exitFlag === true).catch(() => null)",
            true
          )
          .catch(() => null);
      });
    };
    const showNativeExitDialog = () => {
      dialog
        .showMessageBox(mainWindowInstance, {
          type: "question",
          buttons: ["Exit", "Cancel"],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
          title: "Exit DupeXam?",
          message: "Are you sure you want to exit DupeXam?",
          detail: "A running scan stops at the next file; enumeration checkpoints and the recovery manifests let you resume or restore later. The audit log keeps everything already written.",
        })
        .then(({response}) => {
          // Cancel (or the dialog's dismiss) keeps the app running.
          if (response !== 0) {
            return;
          }
          // Mark the exit confirmed and let the close proceed for real.
          isExitConfirmed = true;
          if (mainWindowInstance !== null) {
            mainWindowInstance.close();
          }
        })
        .catch((error) => {
          // A failed dialog must never trap the window — log and continue.
          LogMessage(`Exit confirmation dialog error: ${error.message}`);
        });
    };
    mainWindowInstance.on("close", (event) => {
      // Already confirmed (or a quit the app initiated after confirmation).
      if (isExitConfirmed) {
        return;
      }
      // Hold the window open until the user answers.
      event.preventDefault();
      // The IDE-styled renderer modal first — the native dialog only when the page cannot show one.
      askExitInRenderer().then((answer) => {
        if (answer === true) {
          // Mark the exit confirmed and let the close proceed for real.
          isExitConfirmed = true;
          if (mainWindowInstance !== null) {
            mainWindowInstance.close();
          }
          return;
        }
        if (answer === false) {
          // Cancelled in the IDE-styled modal — the app keeps running.
          return;
        }
        // The renderer could not show the modal — the native fallback.
        showNativeExitDialog();
      });
    });
  } catch (error) {
    // Log the error message if window creation fails.
    LogMessage(`Error creating browser window: ${error.message}`);
    // Log the full error stack trace for debugging purposes.
    LogMessage(error.stack);
  }
}

/* ── OPT-IN LOCAL CRASH REPORTS — Electron's crashReporter writes MINIDUMPS
 * of native crashes (the main process, renderers, GPU). DupeXam enables it
 * ONLY behind the explicit consent switch in dupexam-desktop.json
 * ("crashReports": true, default OFF), and ALWAYS with uploadToServer:
 * false — the dumps stay in the LOCAL userData folder, nothing ever leaves
 * the machine (telemetry-free by construction; there is no submit URL at
 * all). */
function ReadCrashReportConsent() {
  for (const candidate of DesktopConfigCandidates()) {
    try {
      const parsed = JSON.parse(FileSystemModule.readFileSync(candidate, "utf-8"));
      if (parsed && typeof parsed === "object" && parsed.crashReports === true) return true;
      if (parsed && typeof parsed === "object") return false;
    } catch { /* try the next candidate */
    }
  }
  return false;
}

function SetupCrashReporter() {
  try {
    if (!ReadCrashReportConsent()) {
      LogMessage("Crash reports: OFF (no consent — minidumps are not written).");
      return;
    }
    const {crashReporter} = require("electron");
    // The dumps land in <userData>/Crashpad (Electron's default local crash directory).
    crashReporter.start({
      uploadToServer: false,
      submitURL: "",
      compress: true
    });
    LogMessage(`Crash reports: ON (local minidumps in ${PathModule.join(app.getPath("userData"), "Crashpad")}).`);
  } catch (reporterError) {
    LogMessage(`Crash reporter setup failed: ${reporterError}`);
  }
}

/* ── THE APP BOOT — resolve the port, show the splash, boot the Next.js
 * standalone server in-process, wait for it, then open the window on it. */
app.whenReady().then(async () => {
  // The duplicate-instance gate (app.quit above is asynchronous — without this guard a fast ready event booted the full server + window stack in the second instance before the quit landed).
  if (process.env.DUPEXAM_EXITING_DUPLICATE === "1") {
    return;
  }
  // The crash reporter boots FIRST — a crash during window creation is exactly the kind this switch exists to capture.
  SetupCrashReporter();
  // Log the successful initialization of the Electron app.
  LogMessage("Electron app is ready.");
  // The deep-link protocol registration (every launch re-answers the OS — a fresh install answers dupexam:// links from the first click; the .deb postinst carries the install-time desktop association for file managers and xdg-open). PACKAGED BUILDS ONLY: an unpackaged dev launch once hijacked the machine's dupexam:// association to the dev binary path, and every link then opened the dev instance.
  if (app.isPackaged) {
    app.setAsDefaultProtocolClient(APP_PROTOCOL);
  } else {
    LogMessage("Development build — the dupexam:// protocol registration is skipped (the installed app owns the association).");
  }
  // Resolve the serving port FIRST — the config chain's pick when one was made, else the default 3458, incrementing by 1 until a free port is found. Exhaustion THROWS — surfaced as a fatal dialog + quit instead of the old silent busy-port handoff.
  const preferredPort = ReadPreferredPortFromEnv();
  try {
    portNumber = await ResolveAvailablePort(preferredPort ?? DEFAULT_PORT_NUMBER);
  } catch (portError) {
    LogMessage(`Port resolution failed: ${portError.message}`);
    await dialog.showMessageBox({
      type: "error",
      buttons: ["Quit"],
      defaultId: 0,
      noLink: true,
      title: "DupeXam could not start",
      message: "No free local port was found",
      detail: `${portError.message}`
    });
    app.quit();
    return;
  }
  LogMessage(
    portNumber === (preferredPort ?? DEFAULT_PORT_NUMBER)
      ? `Serving on port ${portNumber}${preferredPort ? " (from the desktop config)" : " (default)"}.`
      : `Port ${preferredPort ?? DEFAULT_PORT_NUMBER} was busy — serving on ${portNumber} instead.`
  );
  // Flush messages queued before the debug log path existed — the elevated-launch report names the exact detection reason so the sandbox state is visible in the log.
  for (const queuedMessage of deferredLogMessages) {
    // Append one queued message to the debug log.
    LogMessage(queuedMessage);
  }
  // Display the splash window immediately to provide user feedback.
  CreateSplashWindow();
  // Prepare and start the Next.js standalone server.
  PrepareAndStartServer();
  // Wait for the server to be ready before creating the main window.
  WaitForServer(() => {
    // The window on the freshly served workbench (the port question never interrupts a first launch — the default 3458 serves every target and Settings ▸ Desktop ▸ Desktop server port owns the change, applied at the next launch).
    CreateMainWindow();
    // Fire the deferred update check AFTER the main window exists (both update handlers bail on a missing window — a fast GitHub answer that arrived before the window was created was silently dropped for the whole session; the check previously fired BEFORE CreateMainWindow, the exact inverted order its own comment claimed).
    deferredUpdateCheck();
    // The held cold-start deep links (macOS open-url / duplicate-launch links that arrived while no MAIN window existed) deliver once the window paints — the confirmation dialog needs a window to sit on. The queue drains in arrival order; the argv link below joins the same queue (a cold start's argv link and a fast second click both survive).
    const heldLinks = [...pendingDeepLinks];
    pendingDeepLinks = [];
    const coldStartLink = process.argv.find((arg) => arg.startsWith(`${APP_PROTOCOL}://`));
    if (coldStartLink) {
      const parsed = ParseDupexamDeepLink(coldStartLink);
      if (parsed) {
        heldLinks.push(parsed);
        LogMessage(`Cold start carried a deep link: ${coldStartLink}`);
      }
    }
    heldLinks.forEach((heldLink) => {
      LogMessage(`Delivering a held cold-start deep link: dupexam://${heldLink.command}`);
      void (async () => {
        if (await ConfirmDeepLink(heldLink)) {
          DeliverDeepLink(heldLink);
        }
      })();
    });
  });
  // ── TRAY — quick access to the running instance: show the window (from any state) and quit. The tray icon reuses the app icon; errors degrade silently (headless Linux without a tray keeps working).
  try {
    const electron = require("electron");
    const {Tray, Menu, nativeImage} = electron;
    const trayIconCandidates = [
      PathModule.join(publicDir, "android-chrome-512x512.png"),
      PathModule.join(__dirname, "public", "android-chrome-512x512.png")
    ];
    const trayIconPath = trayIconCandidates.find((p) => {
      try {
        return FileSystemModule.existsSync(p);
      } catch {
        return false;
      }
    });
    if (trayIconPath && Tray) {
      // The tray icon carries BOTH densities (a single 16x16 bitmap upscales blurry on retina macOS menu bars and undersized on 22 px Linux trays — the 32x32 representation answers the @2x pick).
      const traySource = nativeImage.createFromPath(trayIconPath);
      const trayIcon = traySource.resize({width: 16, height: 16});
      trayIcon.addRepresentation({scaleFactor: 2, image: traySource.resize({width: 32, height: 32})});
      // MODULE-LEVEL ROOT — the Tray is a native object with event routing; a block-scoped const would become garbage-collectable the moment whenReady's scope ended and the tray icon could silently vanish mid-session.
      trayInstance = new Tray(trayIcon);
      trayInstance.setToolTip("DupeXam — the duplicate file workbench");
      trayInstance.setContextMenu(Menu.buildFromTemplate([
        {label: "Show DupeXam", click: () => {
          const win = MainWindowForUi();
          if (win) {
            if (win.isMinimized()) win.restore();
            win.show();
            win.focus();
          }
        }},
        {type: "separator"},
        // The quick-scan pair (the tray's whole point on a headless dock): the clipboard path scan reads the OS clipboard for a folder path and opens the workbench pointed at it; the Downloads scan opens the workbench pointed at the user's Downloads folder. Both ride the SAME deep-link route (the ?scan= staging contract — the grant stays the user's click).
        {label: "Scan the clipboard path…", click: () => {
          const win = MainWindowForUi();
          if (!win) {
            return;
          }
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
          try {
            const clipboardText = String(clipboard.readText() || "").trim();
            const normalized = clipboardText.replace(/\r?\n/g, "");
            const looksLikePath = /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(normalized) && FileSystemModule.existsSync(normalized) && FileSystemModule.statSync(normalized).isDirectory();
            const target = looksLikePath ? normalized : "";
            const url = `http://127.0.0.1:${portNumber}/ide/${target ? `?scan=${encodeURIComponent(target)}` : ""}`;
            win.loadURL(url).catch(() => undefined);
            if (!target) {
              dialog.showMessageBox(win, {type: "info", title: "No folder in the clipboard", message: "The clipboard does not hold a readable folder path.", detail: `The clipboard held: ${clipboardText.slice(0, 200) || "(empty)"}\n\nCopy a folder's path first, then click this again.`}).catch(() => undefined);
            }
          } catch (error) {
            LogMessage(`The clipboard scan failed: ${error && error.message}`);
          }
        }},
        {label: "Scan Downloads…", click: () => {
          const win = MainWindowForUi();
          if (!win) {
            return;
          }
          if (win.isMinimized()) win.restore();
          win.show();
          win.focus();
          try {
            const downloads = PathModule.join(app.getPath("downloads"));
            const url = `http://127.0.0.1:${portNumber}/ide/?scan=${encodeURIComponent(downloads)}`;
            win.loadURL(url).catch(() => undefined);
          } catch (error) {
            LogMessage(`The Downloads scan failed: ${error && error.message}`);
          }
        }},
        {type: "separator"},
        {label: "Quit DupeXam", click: () => app.quit()}
      ]));
      LogMessage("Tray icon created.");
    }
  } catch (trayError) {
    LogMessage(`Tray unavailable: ${trayError}`);
  }
  // ── THE WATCHDOG (auto-scan mode) — a config-gated background watcher: every configured folder (typically Downloads) is polled every 30 s for NEW arrivals (a count+size fingerprint per folder; a stable fingerprint twice in a row is "settled"). A settled-then-grown transition opens the workbench pointed at the folder through the SAME deep-link staging contract the tray uses (the grant and the scan stay the user's clicks). Polling, not fs.watch: a network share's watcher storms on SMB chatter, while a 30 s poll costs one readdir.
  try {
    const config = ReadDesktopConfig();
    if (config && config.Config.watchdogEnabled === true && Array.isArray(config.Config.watchdogFolders) && config.Config.watchdogFolders.length > 0) {
      // The per-folder fingerprint (the entry count + the total size — a cheap "did anything land" probe that never reads file content).
      const fingerprintOf = (folderPath) => {
        try {
          const entries = FileSystemModule.readdirSync(folderPath, {withFileTypes: true});
          let size = 0;
          for (const entry of entries) {
            try {
              size += FileSystemModule.statSync(PathModule.join(folderPath, entry.name)).size;
            } catch {
              // A vanished entry between readdir and stat — skip it.
            }
          }
          return `${entries.length}:${size}`;
        } catch {
          return null;
        }
      };
      // The state map (the last TWO fingerprints per folder — the settled-then-grown transition needs both).
      const state = new Map();
      for (const folder of config.Config.watchdogFolders) {
        state.set(folder, {Prev: null, Curr: fingerprintOf(folder)});
      }
      let watchdogBusy = false;
      setInterval(() => {
        if (watchdogBusy) {
          return;
        }
        watchdogBusy = true;
        try {
          for (const [folder, snapshot] of state.entries()) {
            const now = fingerprintOf(folder);
            if (now === null || now === snapshot.Curr) {
              continue;
            }
            // The arrival pattern: settled (Curr === Prev, both non-null) THEN grown (now !== Curr).
            const settled = snapshot.Prev !== null && snapshot.Prev === snapshot.Curr;
            snapshot.Prev = snapshot.Curr;
            snapshot.Curr = now;
            if (!settled) {
              continue;
            }
            const win = MainWindowForUi();
            // The silent-mode gate: suppress the notification AND the window raise when the user asked for a quiet watchdog (the log line still lands — the detection stays auditable without the popup; win is kept alive for a future non-silent arrival).
            const silent = config.Config.watchdogSilent === true;
            if (win && !silent) {
              if (win.isMinimized()) win.restore();
              win.show();
              win.focus();
              win.loadURL(`http://127.0.0.1:${portNumber}/ide/?scan=${encodeURIComponent(folder)}`).catch(() => undefined);
              if (Notification.isSupported()) {
                new Notification({title: "DupeXam watched a new arrival", body: `New files landed in ${folder} — the workbench opened pointed at it.`}).show();
              }
            }
            LogMessage(`The watchdog saw new files in ${folder}${silent ? " (silent mode — no popup, workbench not raised)" : ""}`);
          }
        } finally {
          watchdogBusy = false;
        }
      }, 30000);
      LogMessage(`The watchdog is watching ${config.Config.watchdogFolders.length} folder(s).`);
    }
  } catch (watchdogError) {
    LogMessage(`The watchdog failed to start: ${watchdogError && watchdogError.message}`);
  }

  // ── THE NATIVE CONTEXT-MENU REGISTRATION (Windows Explorer's "Scan with DupeXam") — the installer-era choice: the NSIS installer's registry writes own it on Windows (the per-user software\\Classes keys), and the .deb postinst owns the file-manager action on Linux. A runtime fallback writes the user-scope registry keys directly on Windows when the installer's machine-scope keys are absent (a portable build still gets the menu entry). macOS has no folder context-menu extension path at all — the dock/tray quick-scans carry the equivalent there.
  try {
    if (process.platform === "win32" && isPackaged) {
      const registryBase = "HKCU\\Software\\Classes";
      const entries = [
        {key: `${registryBase}\\Directory\\shell\\DupeXam`, name: "", value: "Scan with DupeXam"},
        {key: `${registryBase}\\Directory\\shell\\DupeXam\\command`, name: "", value: `"${process.execPath}" --deep-link "dupexam://scan?path=%1"`},
      ];
      for (const entry of entries) {
        try {
          require("node:child_process").execFileSync("reg.exe", ["add", entry.key, "/ve", "/t", "REG_SZ", "/d", entry.value, "/f"], {stdio: "ignore"});
        } catch {
          // A refused reg write (a locked-down user profile) — the context menu simply stays absent.
        }
      }
      LogMessage("The Windows folder context menu entry was written (user scope).");
    }
  } catch (contextMenuError) {
    LogMessage(`The context-menu registration failed: ${contextMenuError && contextMenuError.message}`);
  }

  // ── AUTO-UPDATE — electron-updater against the GitHub Releases feed. Fully guarded: a dev run, a build without the dependency, or an offline machine logs and moves on. DELTA UPDATES are enabled (nsis.differentialPackage: true ships a .blockmap beside each installer so electron-updater downloads only the CHANGED blocks), and the feed's integrity stays pinned: electron-updater verifies each asset against the sha512 embedded in latest.yml. The user gets a notification + one-click install instead of hunting the website.
  try {
    // Only packaged builds check for updates (dev builds have no feed).
    if (isPackaged) {
      const {autoUpdater} = require("electron-updater");
      autoUpdater.autoDownload = false;
      // UPDATE CHANNEL — Settings ▸ Desktop ▸ Update channel writes "updateChannel": "stable"|"beta" into dupexam-desktop.json; beta turns on pre-release feeds (electron-updater honors the channel through latest-beta.yml + allowPrerelease).
      try {
        // The update channel honors the SAME candidate chain the port story documents (userData first, then the copy beside the executable, then the resources directory) — a portable build's channel pick is no longer silently ignored.
        let channel = "stable";
        for (const candidatePath of DesktopConfigCandidates()) {
          try {
            const channelParsed = JSON.parse(FileSystemModule.readFileSync(candidatePath, "utf-8"));
            if (channelParsed && typeof channelParsed.updateChannel === "string" && (channelParsed.updateChannel === "stable" || channelParsed.updateChannel === "beta")) {
              channel = channelParsed.updateChannel;
              break;
            }
          } catch { /* try the next candidate */ }
        }
        // The channel assignment NEVER sets the file-based channel name — a "beta" channel fetches beta.yml, a file this pipeline never publishes (electron-builder ships latest*.yml only), so the pick silently served the identical stable feed. allowPrerelease does the real work instead: prerelease-flagged GitHub releases surface as betas and stable releases stay invisible to the beta watcher — the same file the stable lane reads, no nonexistent feed requested.
        autoUpdater.allowPrerelease = channel === "beta";
        autoUpdater.allowDowngrade = false;
        LogMessage(`Update channel: ${channel}.`);
      } catch { /* no config — the stable default applies */ }
      autoUpdater.on("update-available", (info) => {
        const win = MainWindowForUi();
        if (!win) return;
        dialog.showMessageBox(win, {
          type: "info",
          title: "A DupeXam update is available",
          message: `Version ${info.version} is available.`,
          detail: "Download it from GitHub Releases?",
          buttons: ["Download", "Later"],
          defaultId: 0,
          cancelId: 1
        }).then((choice) => {
          if (choice.response === 0) {
            autoUpdater.downloadUpdate().catch((dlError) => {
              LogMessage(`Update download failed: ${dlError}`);
            });
          }
        }).catch(() => undefined);
      });
      autoUpdater.on("update-downloaded", () => {
        const win = MainWindowForUi();
        if (!win) return;
        dialog.showMessageBox(win, {
          type: "info",
          title: "Update downloaded",
          message: "The update is ready — restart to install it?",
          buttons: ["Restart now", "Later"],
          defaultId: 0,
          cancelId: 1
        }).then((choice) => {
          if (choice.response === 0) {
            isExitConfirmed = true;
            autoUpdater.quitAndInstall();
          }
        }).catch(() => undefined);
      });
      deferredUpdateCheck = () => {
        autoUpdater.checkForUpdates().catch((checkError) => {
          LogMessage(`Update check failed: ${checkError}`);
        });
      };
      LogMessage("Auto-update wired (electron-updater; the check defers until the window exists).");
    }
  } catch (updaterError) {
    LogMessage(`Auto-update unavailable: ${updaterError}`);
  }
});

// A SECOND LAUNCH while this instance runs — focus the window (the old bare quit meant the click did nothing when DupeXam was already open), then forward any dupexam:// deep link the duplicate launch carried (a cold-start link on Windows rides the argv).
app.on("second-instance", (event, argv) => {
  // Bring the running window forward.
  const win = MainWindowForUi();
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  // The deep-link forward (the first instance owns the window — the duplicate carries only the request).
  const linkArg = argv.find((arg) => arg.startsWith(`${APP_PROTOCOL}://`));
  if (linkArg) {
    LogMessage(`Duplicate launch carried a deep link: ${linkArg}`);
    void HandleDupexamDeepLink(linkArg);
  }
});

// The macOS deep-link entry point (a cold-start dupexam:// link arrives while the app boots — the whenReady registration below makes the OS deliver it here).
app.on("open-url", (event, rawUrl) => {
  // The event's default flow must not race the handler.
  event.preventDefault();
  void HandleDupexamDeepLink(String(rawUrl));
});

// Quit the application when all windows are closed (the desktop convention).
app.on("window-all-closed", () => {
  // Log the event of all windows being closed.
  LogMessage("All windows closed. Quitting app.");
  // Terminate the Electron application process.
  app.quit();
});
