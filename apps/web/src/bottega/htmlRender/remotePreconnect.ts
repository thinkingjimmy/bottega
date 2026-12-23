/**
 * [INPUT]: Remote environment HTTP base URLs and the browser document head.
 * [OUTPUT]: Deduplicated, bounded `<link rel="preconnect">` hints for remote environments.
 * [POS]: Eliminates cold TCP/TLS handshake latency before remote HTML renders or MCP apps load over HTTP.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { readPreparedConnection } from "~/state/session";

const MAX_PRECONNECT_ORIGINS = 8;
const PRECONNECT_ATTR = "data-bottega-preconnect";

const preconnectedOrigins = new Map<string, HTMLLinkElement>();

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]" ||
    normalized.endsWith(".localhost")
  );
}

/** Extracts a remote non-loopback HTTP(S) origin distinct from the current page origin. */
export function resolveRemotePreconnectOrigin(
  httpBaseUrl: string | null | undefined,
  currentOrigin?: string | null,
): string | null {
  if (!httpBaseUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(httpBaseUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (isLoopbackHostname(parsed.hostname)) return null;
  const pageOrigin =
    currentOrigin !== undefined
      ? currentOrigin
      : typeof window !== "undefined"
        ? window.location.origin
        : null;
  if (pageOrigin && parsed.origin === pageOrigin) return null;
  return parsed.origin;
}

/** Inserts a deduplicated `<link rel="preconnect">` for a remote environment's HTTP origin. */
export function preconnectRemoteOrigin(httpBaseUrl: string | null | undefined): void {
  if (typeof document === "undefined" || !document.head) return;
  const origin = resolveRemotePreconnectOrigin(httpBaseUrl);
  if (origin === null) return;

  const existing = preconnectedOrigins.get(origin);
  if (existing !== undefined && existing.isConnected) {
    // Refresh recency in LRU order.
    preconnectedOrigins.delete(origin);
    preconnectedOrigins.set(origin, existing);
    return;
  }

  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = origin;
  link.setAttribute(PRECONNECT_ATTR, origin);
  document.head.append(link);
  preconnectedOrigins.set(origin, link);

  while (preconnectedOrigins.size > MAX_PRECONNECT_ORIGINS) {
    const oldest = preconnectedOrigins.entries().next().value;
    if (oldest === undefined) break;
    const [oldestOrigin, oldestLink] = oldest;
    preconnectedOrigins.delete(oldestOrigin);
    oldestLink.remove();
  }
}

/** Warms TCP/TLS for an environment's prepared HTTP base URL when it is a remote origin. */
export function preconnectEnvironment(environmentId: EnvironmentId): void {
  const prepared = readPreparedConnection(environmentId);
  if (prepared === null) return;
  preconnectRemoteOrigin(prepared.httpBaseUrl);
}
