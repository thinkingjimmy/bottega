/** Vite's proxy and the server's dev 404 handler must share prefixes to avoid index.html responses or redirect loops. */
// bottega: App response policies need the public origin when Vite proxies local requests.
const appPrefixes = ["/api/apps", "/api/app-runtime", "/api/app-files"] as const;
export const DEV_PROXIED_PATH_PREFIXES = [
  ...appPrefixes,
  "/api",
  "/oauth",
  "/.well-known",
  "/ws",
  "/mcp",
] as const;

export function isDevProxiedPath(pathname: string): boolean {
  return DEV_PROXIED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
