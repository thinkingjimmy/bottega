/**
 * [INPUT]: Audited Phase 1 official installable App definitions.
 * [OUTPUT]: Official App repository paths, stored repository IDs, and capability bounds by package.
 * [POS]: Defines where the host can download an App and the access its bundle can request.
 * [PROTOCOL]: Update this header when making changes.
 */

import { X_APP_SOURCE } from "@t3tools/shared/bottega/appInstallLinks";

export interface OfficialAppAllowlistEntry {
  readonly packageId: string;
  readonly displayName: string;
  readonly description: string;
  readonly icon: string;
  readonly publisher: string;
  readonly repo: string;
  /** Local metadata for installation records. Public downloads do not report repository IDs. */
  readonly repoId: number;
  readonly allowedBrowserOrigin: string | null;
  readonly allowedObservePaths: readonly string[];
  readonly maxArchiveBytes: number;
  readonly maxUncompressedBytes: number;
  readonly maxFiles: number;
  readonly minClientVersionFallback: string;
  readonly defaultDatasetName: string;
  readonly defaultDatasetDescription: string;
}

export const DEFAULT_OFFICIAL_APP_ALLOWLIST: readonly OfficialAppAllowlistEntry[] = [
  {
    ...X_APP_SOURCE,
    displayName: "X",
    description: "Browse X with searchable local reading history.",
    icon: "globe",
    publisher: "Bottega Official (thinkingjimmy)",
    repoId: 1513544478,
    allowedBrowserOrigin: "https://x.com",
    allowedObservePaths: ["/home"],
    maxArchiveBytes: 5 * 1024 * 1024,
    maxUncompressedBytes: 16 * 1024 * 1024,
    maxFiles: 128,
    minClientVersionFallback: "0.1.0",
    defaultDatasetName: "X Reading History",
    defaultDatasetDescription: "Locally recorded X posts and reading history.",
  },
];

export function findOfficialAppAllowlistEntry(
  packageId: string,
  allowlist: readonly OfficialAppAllowlistEntry[] = DEFAULT_OFFICIAL_APP_ALLOWLIST,
): OfficialAppAllowlistEntry | undefined {
  return allowlist.find((entry) => entry.packageId === packageId);
}
