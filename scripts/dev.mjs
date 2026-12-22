#!/usr/bin/env node
/**
 * The dev launcher — `next dev`. The app-wide port rule:
 * the DEFAULT port is 3458; when busy, the next port wins by
 * INCREMENTING +1 until one is free — `next dev -p <port>` does NOT do this
 * by itself (an explicit -p flag fails hard with EADDRINUSE), so the probe
 * walks the ports here and hands the winner to Next. The chosen port is
 * printed so the shift is never a surprise. An explicit PORT environment
 * variable (or --port N) pins the port (no probing).
 *
 * Usage:
 *   bun run dev                        # 3458, then +1 while busy
 *   bun run dev -- --port 3459         # pin the port (no probing)
 *   PORT=3458 bun run dev              # the PORT env also pins
 */
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The default port.
const DEFAULT_PORT = 3458;
// The CLI args (--port N).
const args = process.argv.slice(2);
const portFlagIndex = args.indexOf("--port");
const portArg = args.find((arg) => arg.startsWith("--port=")) ?? (portFlagIndex >= 0 ? args[portFlagIndex + 1] : undefined);
// The pinned override (an explicit port pins; anything else probes).
const pinned = Number(portArg) || Number(process.env.PORT) || NaN;

/** True when nothing is listening on the port (probe binds + releases). */
function isFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer().once("error", () => resolve(false)).once("listening", () => probe.close(() => resolve(true)));
    probe.listen(port, "127.0.0.1");
  });
}

/** The default port, then +1 until a port is free (capped at 100 attempts). */
async function findPort() {
  for (let candidate = DEFAULT_PORT; candidate < DEFAULT_PORT + 100; candidate += 1) {
    if (await isFree(candidate)) {
      return candidate;
    }
  }
  throw new Error(`[DupeXam] no free port found between ${DEFAULT_PORT} and ${DEFAULT_PORT + 100}.`);
}

// The resolved port (pinned when a flag or PORT names one, else the probe walk).
const port = Number.isFinite(pinned) ? pinned : await findPort();
if (!Number.isFinite(pinned) && port !== DEFAULT_PORT) {
  console.log(`[dupexam] port ${DEFAULT_PORT} is busy — using ${port} (+${port - DEFAULT_PORT}) instead.`);
}

// Build the static worker assets BEFORE the dev server boots (the workbench loads its hash/GPU/organizer lanes from public/workers/*.worker.js — the bundler's `new Worker(new URL(...))` rewrite boots mute lanes in the built app, and the dev server must serve the SAME self-contained assets so a dev session exercises the real worker path).
import { build as buildWorkers } from "./build-workers.mjs";
const workerBuildFailures = await buildWorkers();
if (workerBuildFailures > 0) {
  console.error(`[dupexam] the worker assets failed to build (${workerBuildFailures} failure(s)) — the dev session cannot serve the real worker lanes; fix the build errors first.`);
  process.exit(1);
}

// Launch the Next dev server on the chosen port.
// The repo root resolved from THIS script (a CWD-relative bin path broke launches from outside the checkout).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dev = spawn("node", [path.join(ROOT, "node_modules", "next", "dist", "bin", "next"), "dev", "-p", String(port)], { stdio: "inherit" });
// The spawn failure (ENOENT surfaces as an async error event — without the listener this launcher just hangs).
dev.once("error", (error) => {
  console.error(`[dupexam] failed to start the dev server: ${error.message}`);
  process.exit(1);
});

// CLEAN SHUTDOWN with escalation: SIGTERM first, SIGKILL after 5 s, a hard launcher exit at 6 s — a wedged next dev (its render workers can trap SIGTERM) used to leave the launcher alive beside a half-dead process tree (server.mjs and desktop.mjs already carry the same ladder).
let shuttingDown = false;
const shutdown = () => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  dev.kill();
  setTimeout(() => {
    try {
      dev.kill("SIGKILL");
    } catch {
      // Already gone.
    }
  }, 5000).unref?.();
  setTimeout(() => process.exit(0), 6000).unref?.();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// The dev server is the primary process: propagate its exit code.
dev.on("exit", (code) => {
  process.exit(code ?? 0);
});
