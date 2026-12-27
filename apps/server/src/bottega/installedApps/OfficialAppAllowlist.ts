/**
 * [INPUT]: Audited Phase 1 official installable App definitions.
 * [OUTPUT]: OfficialAppAllowlistEntry lookup by packageId, capability bounds, and numeric GitHub repository ID binding.
 * [POS]: Phase 1 direct-verification trust root for installable external Apps (arbitrary third-party GitHub repos are rejected).
 * [PROTOCOL]: Update this header when making changes.
 */

export interface OfficialAppAllowlistEntry {
  readonly packageId: string;
  readonly displayName: string;
  readonly description: string;
  readonly icon: string;
  readonly publisher: string;
  readonly owner: string;
  readonly repoName: string;
  readonly repo: string;
  /**
   * Pinned numeric GitHub repository ID.
   * When null (before the repository is created and pinned), remote production fetches fail closed
   * with `repo_mismatch` so an unpinned repository can never be trusted implicitly.
   */
  readonly expectedRepoId: number | null;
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
    packageId: "x-reader",
    displayName: "X",
    description: "Browse X with searchable local reading history.",
    icon: "globe",
    publisher: "Bottega Official (thinkingjimmy)",
    owner: "thinkingjimmy",
    repoName: "bottega-x",
    repo: "thinkingjimmy/bottega-x",
    // Pin to the real numeric GitHub repository ID once thinkingjimmy/bottega-x is published.
    expectedRepoId: null,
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
