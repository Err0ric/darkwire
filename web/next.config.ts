import type { NextConfig } from "next";

import OG from "./lib/og-images.json";

// Security headers on every response. The Content-Security-Policy is set per request in
// proxy.ts (it carries a nonce).
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  // Old browsers that ignore CSP frame-ancestors.
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  // The deployed commit, for auto-reload on a new deploy (components/AutoUpdate.tsx).
  env: {
    NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA ?? "dev",
    // Hover card (components/HoverPreview.tsx): off by default, on for production builds while it
    // is tried out. The variable, when set, always wins.
    NEXT_PUBLIC_HOVER_PREVIEW: process.env.NEXT_PUBLIC_HOVER_PREVIEW ?? (process.env.VERCEL_ENV === "production" ? "1" : "0"),
  },
  poweredByHeader: false,
  // /outages was renamed /services; keep old links working.
  async redirects() {
    return [
      { source: "/outages", destination: "/services", permanent: true },
      // Old link-preview URLs point at the current content-hashed images (not permanent: they move).
      { source: "/og.png", destination: OG.png, permanent: false },
      { source: "/og.gif", destination: OG.gif, permanent: false },
    ]
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // The email banner: a fixed name (public/brief-banner.gif, the current og GIF, written by
      // scripts/make-og.py), cached for 30 days. Not "immutable": the name never changes, so a new
      // banner has to be able to replace it.
      { source: "/brief-banner.gif", headers: [{ key: "Cache-Control", value: "public, max-age=2592000" }] },
      // The email's tiled background: one #0b0b0c pixel (public/px-dark.png). The color is in the
      // name's promise, so it can be cached for good; a different color would be a different file.
      { source: "/px-dark.png", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
};

export default nextConfig;
