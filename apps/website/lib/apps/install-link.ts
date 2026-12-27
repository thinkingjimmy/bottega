/**
 * [INPUT]: Official installable package slug and optional browser query string (`?version=...`).
 * [OUTPUT]: Validated `bottega://apps/install/<pkg>` handoff URL and canonical HTTPS install link (dropping all non-version parameters).
 * [POS]: Website half of the one-click App install handoff; never forwards arbitrary URLs, commands, or permissions.
 * [PROTOCOL]: Update this header when making changes.
 */

export const INSTALLABLE_APP_PACKAGES = ["x-reader"] as const;
export type InstallableAppPackageId = (typeof INSTALLABLE_APP_PACKAGES)[number];

const VERSION_RE = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?)$/u;

export function isInstallableAppPackageId(value: string): value is InstallableAppPackageId {
  return (INSTALLABLE_APP_PACKAGES as readonly string[]).includes(value);
}

/** Extract only a validated exact semver `version` parameter; ignore every other query param. */
export function readInstallVersionParam(search: string): string | null {
  const params = new URLSearchParams(search);
  const raw = params.get("version");
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 48) return null;
  return VERSION_RE.exec(trimmed)?.[1] ?? null;
}

/** Build the `bottega://apps/install/<packageId>` deep link forwarded to the desktop app. */
export function buildWebsiteAppInstallDeepLink(
  packageId: InstallableAppPackageId,
  search: string,
): string {
  const version = readInstallVersionParam(search);
  const base = `bottega://apps/install/${packageId}`;
  return version ? `${base}?version=${encodeURIComponent(version)}` : base;
}

/** Build the canonical shareable/pasteable HTTPS install link (carrying only validated `version`). */
export function buildCanonicalInstallLink(
  packageId: InstallableAppPackageId,
  search: string,
): string {
  const version = readInstallVersionParam(search);
  const base = `https://www.getbottega.app/apps/install/${packageId}/`;
  return version ? `${base}?version=${encodeURIComponent(version)}` : base;
}
