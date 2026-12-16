import type { NextConfig } from "next";

/** Security headers for DupeXam — static per-response hardening. */
const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
];

// The GitHub Pages base path (set by the pages workflow; empty for the desktop/server builds — the deployed site lives under /DupeXam/ and every asset, icon and manifest link resolves through it). An explicitly-set NEXT_PUBLIC_BASE_PATH feeds the same value when NEXT_PAGES_BASE is unset, so a local override is honored instead of silently clobbered.
const pagesBase = process.env.NEXT_PAGES_BASE ?? process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The agent-rules generation stays off — the build never writes agent rule files into the repository tree.
  agentRules: false,
  // The standalone server build (the desktop shell boots .next/standalone/server.js as its child); the Pages build flips it to export through NEXT_OUTPUT.
  output: (process.env.NEXT_OUTPUT as "standalone" | "export" | undefined) ?? "standalone",
  // The Pages deployment: the base path + trailing slashes make the /DupeXam/ subtree self-contained.
  ...(pagesBase ? { basePath: pagesBase, trailingSlash: true } : {}),
  // The client-visible base path (the raw <img src="logo.svg"> surfaces resolve their public assets through it — a relative src breaks under /DupeXam/ide/ on the deployed Pages site).
  env: { NEXT_PUBLIC_BASE_PATH: pagesBase },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
