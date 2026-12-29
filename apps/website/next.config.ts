import type { NextConfig } from "next";

/**
 * [INPUT]: Uses the NextConfig type from Next.js
 * [OUTPUT]: Exports static pages and one 404 document shared by all root layouts.
 * [POS]: Bottega website build entry.
 * [PROTOCOL]: Update this header when making changes.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Every route is finalized at build time, so the entire site is pre-rendered.
  output: "export",
  experimental: { globalNotFound: true },
  images: { unoptimized: true },
  // Directory-style output works on any static host, not only Vercel.
  trailingSlash: true,
};

export default nextConfig;
