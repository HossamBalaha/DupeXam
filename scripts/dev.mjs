#!/usr/bin/env node
/**
 * The dev launcher — `next dev`. The app-wide port rule (the Praxam
 * contract): the DEFAULT port is 3458; when busy, the next port wins by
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
  return DEFAULT_PORT;
}

// The resolved port (pinned when a flag or PORT names one, else the probe walk).
const port = Number.isFinite(pinned) ? pinned : await findPort();
if (!Number.isFinite(pinned) && port !== DEFAULT_PORT) {
  console.log(`[dupexam] port ${DEFAULT_PORT} is busy — using ${port} (+${port - DEFAULT_PORT}) instead.`);
}

// Launch the Next dev server on the chosen port.
const dev = spawn("node", ["node_modules/next/dist/bin/next", "dev", "-p", String(port)], { stdio: "inherit" });
// The spawn failure (ENOENT surfaces as an async error event — without the listener this launcher just hangs).
dev.once("error", (error) => {
  console.error(`[dupexam] failed to start the dev server: ${error.message}`);
  process.exit(1);
});

// CLEAN SHUTDOWN: forward SIGINT/SIGTERM so a bare kill does not orphan the dev server.
const shutdown = () => {
  dev.kill();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// The dev server is the primary process: propagate its exit code.
dev.on("exit", (code) => {
  process.exit(code ?? 0);
});
