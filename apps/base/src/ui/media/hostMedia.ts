/**
 * [INPUT]: The host Bottega App SDK injected on window.bottega.
 * [OUTPUT]: Shared live SDK lookup, fileaccesschange/permissionschange subscriptions, and signed file URL / expiry readers.
 * [POS]: Single host-SDK boundary shared by Base's rich-media components and caches, safe in Node unit tests.
 * [PROTOCOL]: Update this header when making changes.
 */

export function hostSdk(): Window["bottega"] | undefined {
  return typeof window !== "undefined" ? window.bottega : undefined;
}

export function subscribeFileAccess(onChange: () => void): () => void {
  const host = hostSdk();
  return typeof host?.on === "function" ? host.on("fileaccesschange", onChange) : () => {};
}

export function subscribePermissions(onChange: (canWrite: boolean) => void): () => void {
  const host = hostSdk();
  return typeof host?.on === "function" ? host.on("permissionschange", onChange) : () => {};
}

export function resolveFileUrl(id: string): string {
  const files = hostSdk()?.files;
  return typeof files?.url === "function" ? files.url(id) : "";
}

export function readFileAccessExpiresAt(): number | undefined {
  return hostSdk()?.files?.accessExpiresAt;
}
