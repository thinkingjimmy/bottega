/**
 * [INPUT]: A raw HTTP request path (without query string).
 * [OUTPUT]: Whether the normalized path targets a grant-mounted App asset, runtime, or attachment route.
 * [POS]: Lets dev-mode browser CORS middleware serve non-credentialed wildcard CORS to sandboxed App iframes (Origin: null) without loosening cookie-authenticated routes.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  APP_ASSET_ROUTE_PREFIX,
  APP_FILE_ROUTE_PREFIX,
  APP_RUNTIME_VERSION,
} from "@t3tools/contracts/bottega";

const APP_RUNTIME_PREFIX = `/api/app-runtime/${APP_RUNTIME_VERSION}`;

function normalizePathname(path: string | undefined): string | undefined {
  if (!path || path.startsWith("//")) return undefined;
  if (!path.startsWith("/") && !/^https?:\/\//i.test(path)) return undefined;
  try {
    return new URL(path, "http://localhost").pathname;
  } catch {
    return undefined;
  }
}

function decodePathSegments(pathname: string, prefix: string): ReadonlyArray<string> | undefined {
  if (!pathname.startsWith(`${prefix}/`)) return undefined;
  try {
    return pathname
      .slice(prefix.length + 1)
      .split("/")
      .map(decodeURIComponent);
  } catch {
    return undefined;
  }
}

export function isGrantMountedAppAssetPath(path: string | undefined): boolean {
  const pathname = normalizePathname(path);
  if (!pathname) return false;

  const fileSegments = decodePathSegments(pathname, APP_FILE_ROUTE_PREFIX);
  if (fileSegments !== undefined) {
    return (
      fileSegments.length === 3 &&
      fileSegments[0] !== "" &&
      fileSegments[1]?.startsWith("~") === true &&
      fileSegments[2] !== ""
    );
  }

  const appSegments = decodePathSegments(pathname, APP_ASSET_ROUTE_PREFIX);
  if (appSegments !== undefined) {
    return (
      appSegments.length >= 4 &&
      appSegments[0] !== "" &&
      appSegments[1] !== "" &&
      appSegments[2]?.startsWith("~") === true
    );
  }

  const runtimeSegments = decodePathSegments(pathname, APP_RUNTIME_PREFIX);
  if (runtimeSegments !== undefined) {
    return runtimeSegments.length >= 2 && runtimeSegments[0]?.startsWith("~") === true;
  }

  return false;
}
