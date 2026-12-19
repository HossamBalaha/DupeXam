#!/usr/bin/env node
/**
 * The production launcher — the standalone-server start script.
 * The app-wide port rule: the DEFAULT port is 3458; when busy, the
 * next port wins by INCREMENTING +1 until one is free (3459, 3460, …) — a
 * second DupeXam instance, a leftover dev server or any other squatter never
 * blocks the launch. An explicit PORT environment variable pins the port (no
 * probing), which keeps the scripted paths (the CI checks, the desktop
 * shell's PORT handoff) working unchanged.
 *
 * The standalone server (`.next/standalone/server.js`) is spawned as a child
 * with the resolved PORT pinned — the same contract the desktop shell uses —
 * because `next({ dev: false })` warns "does not work with output: standalone"
 * and the standalone tree is the build the desktop app actually ships.
 *
 * Usage:
 *   bun run start / node scripts/server.mjs   # 3458, then +1 while busy
 *   PORT=3458 node scripts/server.mjs         # pin the port (no probing)
 */
import { spawn } from "node:child_process";
import net from "node:net";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The default port.
const DEFAULT_PORT = 3458;
// The pinned override (an explicit PORT pins; anything else probes).
const pinned = Number(process.env.PORT) || NaN;
// The project root + the standalone server entry.
const root = fileURLToPath(new URL("..", import.meta.url));
const serverEntry = join(root, ".next", "standalone", "server.js");

// The build guard (a missing standalone tree names the fix instead of a stack trace).
if (!existsSync(serverEntry)) {
  console.error("[dupexam] .next/standalone/server.js not found — run `bun run build` first.");
  process.exit(1);
}

/** True when nothing is listening on the port (probe binds + releases — the same contract the dev and desktop launchers carry). */
function isFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer().once("error", () => resolve(false)).once("listening", () => probe.close(() => resolve(true)));
    probe.listen(port, "127.0.0.1");
  });
}

/** The default port, then +1 until a port is free (capped at 100 attempts — the EADDRINUSE surfaces itself past the cap). */
async function findPort() {
  for (let candidate = DEFAULT_PORT; candidate < DEFAULT_PORT + 100; candidate += 1) {
    if (await isFree(candidate)) {
      return candidate;
    }
  }
  // The loud failure (the old fallback RETURNED the default port the probe just proved busy — the child then died on EADDRINUSE with a raw stack instead of a clean message; the desktop shell's own contract throws here too).
  throw new Error(`No free port between ${DEFAULT_PORT} and ${DEFAULT_PORT + 99} — free one (or pin PORT=<port>) and relaunch.`);
}

// The resolved port (pinned when PORT names one, else the probe walk).
const port = Number.isFinite(pinned) ? pinned : await findPort();
if (!Number.isFinite(pinned) && port !== DEFAULT_PORT) {
  console.log(`[dupexam] port ${DEFAULT_PORT} is busy — using ${port} (+${port - DEFAULT_PORT}) instead.`);
}

// The standalone server child (loopback-bound by the standalone build; NODE_ENV + PORT pinned).
const child = spawn(process.execPath, [serverEntry], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production", PORT: String(port), HOSTNAME: "127.0.0.1" },
});
// The spawn failure (ENOENT surfaces as an async error event — without the listener this launcher just hangs).
child.once("error", (error) => {
  console.error(`[dupexam] failed to start the standalone server: ${error.message}`);
  process.exit(1);
});
// The clean shutdown (SIGINT/SIGTERM forward to the child; a stuck child is SIGKILLed after 5s and the launcher exits at 6s — the same escalation the desktop shell carries).
const shutdown = (code) => {
  try {
    child.kill("SIGTERM");
  } catch {
    // Already gone.
  }
  if (process.platform !== "win32") {
    setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Already gone.
      }
    }, 5000);
  }
  setTimeout(() => process.exit(code), 6000);
};
process.once("SIGINT", () => shutdown(0));
process.once("SIGTERM", () => shutdown(0));
// The server child is the primary process: propagate its exit code.
child.on("exit", (code) => {
  process.exit(code ?? 0);
});
