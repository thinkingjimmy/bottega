/**
 * [INPUT]: OfficialAppAllowlistEntry, optional exact version, and fetch implementation (defaults to global fetch against api.github.com).
 * [OUTPUT]: Verified GitHub immutable release metadata and bounded binary asset downloads; enforces repository numeric ID, immutable flag, and SHA-256 checksums.
 * [POS]: Direct Phase 1 release client triggered only by explicit user install or manual update check (never background polled).
 * [PROTOCOL]: Update this header when making changes.
 */

import { InstalledAppError } from "@t3tools/contracts/bottega";
import type { OfficialAppAllowlistEntry } from "./OfficialAppAllowlist.ts";

const DEFAULT_GITHUB_API_BASE = "https://api.github.com";
const ALLOWED_GITHUB_DOWNLOAD_HOSTS = new Set([
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);
const SHA256_RE = /^(?:sha256:)?([a-f0-9]{64})$/i;
const VERSION_TAG_RE = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]{1,32})?)$/;

export interface ResolvedOfficialRelease {
  readonly repoId: number;
  readonly repo: string;
  readonly repoUrl: string;
  readonly version: string;
  readonly releaseTag: string;
  readonly releaseUrl: string;
  readonly releaseNotes: string;
  readonly immutable: boolean;
  readonly assetId: number;
  readonly assetName: string;
  readonly assetSize: number;
  readonly assetApiUrl: string;
  readonly sha256: string;
  readonly minClientVersion: string;
  readonly schemaVersion: number;
  readonly browserOrigin: string | null;
  readonly observePaths: readonly string[];
  readonly observeFingerprint: string | null;
}

export interface OfficialReleaseFetcher {
  readonly fetchRelease: (
    entry: OfficialAppAllowlistEntry,
    version?: string | undefined,
  ) => Promise<ResolvedOfficialRelease>;
  readonly downloadAsset: (release: ResolvedOfficialRelease, maxBytes: number) => Promise<Buffer>;
}

interface GitHubRepoResponse {
  readonly id?: number;
  readonly name?: string;
  readonly full_name?: string;
  readonly html_url?: string;
  readonly owner?: { readonly login?: string };
}

interface GitHubAssetResponse {
  readonly id?: number;
  readonly name?: string;
  readonly size?: number;
  readonly url?: string;
  readonly browser_download_url?: string;
  readonly digest?: string | null;
}

interface GitHubReleaseResponse {
  readonly tag_name?: string;
  readonly html_url?: string;
  readonly body?: string | null;
  readonly draft?: boolean;
  readonly prerelease?: boolean;
  readonly immutable?: boolean;
  readonly assets?: readonly GitHubAssetResponse[];
}

interface ReleaseChecksumsManifest {
  readonly sha256?: string;
  readonly assetName?: string;
  readonly minClientVersion?: string;
  readonly schemaVersion?: number;
  readonly browserOrigin?: string | null;
  readonly observePaths?: readonly string[];
  readonly observeFingerprint?: string | null;
}

function isLoopbackHttpOrigin(rawBaseUrl: string): boolean {
  try {
    const parsed = new URL(rawBaseUrl);
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

function validateDownloadUrl(rawUrl: string, allowLoopbackBase: string | null): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new InstalledAppError({
      code: "network_error",
      message: "Release asset download URL is invalid.",
    });
  }
  if (allowLoopbackBase) {
    const allowedOrigin = new URL(allowLoopbackBase).origin;
    if (parsed.origin === allowedOrigin) return parsed;
  }
  if (
    parsed.protocol !== "https:" ||
    !ALLOWED_GITHUB_DOWNLOAD_HOSTS.has(parsed.hostname.toLowerCase())
  ) {
    throw new InstalledAppError({
      code: "network_error",
      message: `Disallowed release asset host: ${parsed.hostname}`,
    });
  }
  return parsed;
}

async function readBoundedResponseBytes(response: Response, maxBytes: number): Promise<Buffer> {
  const lengthHeader = response.headers.get("content-length");
  if (lengthHeader !== null) {
    const declared = Number(lengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new InstalledAppError({
        code: "bundle_invalid",
        message: `Release asset exceeds size limit (${maxBytes} bytes).`,
      });
    }
  }
  if (!response.body) {
    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > maxBytes) {
      throw new InstalledAppError({
        code: "bundle_invalid",
        message: `Release asset exceeds size limit (${maxBytes} bytes).`,
      });
    }
    return Buffer.from(arrayBuffer);
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new InstalledAppError({
          code: "bundle_invalid",
          message: `Release asset exceeded size limit (${maxBytes} bytes) during download.`,
        });
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function parseSha256(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = SHA256_RE.exec(raw.trim());
  return match?.[1]?.toLowerCase() ?? null;
}

export interface GitHubReleaseFetcherOptions {
  readonly fetchImpl?: typeof fetch | undefined;
  /** Override API base strictly for loopback tests or local development fixture servers. */
  readonly apiBaseUrl?: string | undefined;
  /** Optional loopback-only repo ID override used exclusively with a loopback test API base. */
  readonly loopbackExpectedRepoId?: number | undefined;
}

/**
 * Resolve optional loopback test overrides from environment (strictly restricted to http://127.0.0.1
 * or http://localhost so production builds can never be redirected to an external server).
 */
export function resolveLoopbackReleaseFetcherOptions(): GitHubReleaseFetcherOptions {
  const rawBase = process.env.BOTTEGA_INSTALLED_APPS_TEST_API_BASE?.trim();
  if (!rawBase || !isLoopbackHttpOrigin(rawBase)) return {};
  const rawRepoId = process.env.BOTTEGA_INSTALLED_APPS_TEST_REPO_ID?.trim();
  const parsedRepoId = rawRepoId ? Number(rawRepoId) : undefined;
  return {
    apiBaseUrl: rawBase.replace(/\/+$/, ""),
    ...(parsedRepoId && Number.isSafeInteger(parsedRepoId) && parsedRepoId > 0
      ? { loopbackExpectedRepoId: parsedRepoId }
      : {}),
  };
}

export function createGitHubReleaseFetcher(
  options: GitHubReleaseFetcherOptions = {},
): OfficialReleaseFetcher {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const apiBase = (options.apiBaseUrl ?? DEFAULT_GITHUB_API_BASE).replace(/\/+$/, "");
  const loopbackBase = isLoopbackHttpOrigin(apiBase) ? apiBase : null;

  const githubHeaders: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Bottega",
  };

  async function fetchJson<T>(url: string): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "GET",
        headers: githubHeaders,
        redirect: "follow",
      });
    } catch {
      throw new InstalledAppError({
        code: "network_error",
        message: "Could not reach GitHub Releases. Check your network connection and retry.",
      });
    }
    if (response.status === 404) {
      throw new InstalledAppError({
        code: "release_not_found",
        message: "The requested official release could not be found.",
      });
    }
    if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") {
      throw new InstalledAppError({
        code: "network_error",
        message: "GitHub API rate limit reached for this network. Try again in a few minutes.",
      });
    }
    if (!response.ok) {
      throw new InstalledAppError({
        code: "network_error",
        message: `GitHub Releases returned HTTP ${response.status}.`,
      });
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new InstalledAppError({
        code: "network_error",
        message: "GitHub Releases returned an invalid JSON response.",
      });
    }
  }

  return {
    async fetchRelease(entry, requestedVersion) {
      const effectiveExpectedRepoId = loopbackBase
        ? (options.loopbackExpectedRepoId ?? entry.expectedRepoId)
        : entry.expectedRepoId;
      if (effectiveExpectedRepoId === null) {
        throw new InstalledAppError({
          code: "repo_mismatch",
          message: `Official package "${entry.packageId}" does not yet have a pinned repository ID.`,
        });
      }

      const repoUrl = `${apiBase}/repos/${encodeURIComponent(entry.owner)}/${encodeURIComponent(entry.repoName)}`;
      const repoData = await fetchJson<GitHubRepoResponse>(repoUrl);
      if (
        typeof repoData.id !== "number" ||
        repoData.id !== effectiveExpectedRepoId ||
        repoData.owner?.login?.toLowerCase() !== entry.owner.toLowerCase() ||
        repoData.name?.toLowerCase() !== entry.repoName.toLowerCase()
      ) {
        throw new InstalledAppError({
          code: "repo_mismatch",
          message: `Repository identity mismatch for "${entry.repo}". Expected numeric ID ${effectiveExpectedRepoId}.`,
        });
      }

      const releaseEndpoint = requestedVersion
        ? `${repoUrl}/releases/tags/${encodeURIComponent(`v${requestedVersion}`)}`
        : `${repoUrl}/releases/latest`;
      const release = await fetchJson<GitHubReleaseResponse>(releaseEndpoint);

      if (release.draft || release.prerelease || release.immutable !== true) {
        throw new InstalledAppError({
          code: "release_not_immutable",
          message: "Only published, non-prerelease immutable GitHub Releases can be installed.",
        });
      }

      const tagMatch = release.tag_name ? VERSION_TAG_RE.exec(release.tag_name.trim()) : null;
      if (!tagMatch?.[1]) {
        throw new InstalledAppError({
          code: "release_not_found",
          message: "Official release tag is not a valid semver version.",
        });
      }
      const version = tagMatch[1];
      if (requestedVersion && version !== requestedVersion) {
        throw new InstalledAppError({
          code: "release_not_found",
          message: `Release version "${version}" did not match requested version "${requestedVersion}".`,
        });
      }

      const assets = Array.isArray(release.assets) ? release.assets : [];
      const expectedZipName = `${entry.packageId}-v${version}.zip`;
      const zipAsset =
        assets.find((asset) => asset.name === expectedZipName) ??
        assets.find(
          (asset) =>
            typeof asset.name === "string" &&
            asset.name.startsWith(`${entry.packageId}-`) &&
            asset.name.endsWith(".zip"),
        );

      if (
        !zipAsset ||
        typeof zipAsset.id !== "number" ||
        typeof zipAsset.name !== "string" ||
        typeof zipAsset.size !== "number" ||
        typeof zipAsset.url !== "string"
      ) {
        throw new InstalledAppError({
          code: "asset_not_found",
          message: `Official release ${release.tag_name} does not contain a valid ${expectedZipName} package.`,
        });
      }
      if (zipAsset.size <= 0 || zipAsset.size > entry.maxArchiveBytes) {
        throw new InstalledAppError({
          code: "bundle_invalid",
          message: `Release package size (${zipAsset.size} bytes) exceeds limit (${entry.maxArchiveBytes} bytes).`,
        });
      }

      const assetApiUrl = validateDownloadUrl(zipAsset.url, loopbackBase).toString();
      const nativeDigest = parseSha256(zipAsset.digest);

      let checksumMeta: ReleaseChecksumsManifest | null = null;
      const checksumAsset = assets.find((asset) => asset.name === "checksums.json");
      if (checksumAsset && typeof checksumAsset.url === "string") {
        const checksumUrl = validateDownloadUrl(checksumAsset.url, loopbackBase).toString();
        let checksumResp: Response;
        try {
          checksumResp = await fetchImpl(checksumUrl, {
            method: "GET",
            headers: {
              Accept: "application/octet-stream",
              "X-GitHub-Api-Version": "2022-11-28",
              "User-Agent": "Bottega",
            },
            redirect: "follow",
          });
        } catch {
          throw new InstalledAppError({
            code: "network_error",
            message: "Could not fetch release checksums metadata.",
          });
        }
        if (checksumResp.ok) {
          const bytes = await readBoundedResponseBytes(checksumResp, 64 * 1024);
          try {
            checksumMeta = JSON.parse(bytes.toString("utf8")) as ReleaseChecksumsManifest;
          } catch {
            throw new InstalledAppError({
              code: "bundle_invalid",
              message: "Release checksums.json is not valid JSON.",
            });
          }
        }
      }

      const manifestDigest = parseSha256(checksumMeta?.sha256);
      if (nativeDigest && manifestDigest && nativeDigest !== manifestDigest) {
        throw new InstalledAppError({
          code: "checksum_mismatch",
          message: "GitHub asset digest disagrees with checksums.json.",
        });
      }
      const sha256 = nativeDigest ?? manifestDigest;
      if (!sha256) {
        throw new InstalledAppError({
          code: "asset_not_found",
          message: "Release does not provide a verified SHA-256 digest.",
        });
      }

      return {
        repoId: repoData.id,
        repo: entry.repo,
        repoUrl: repoData.html_url ?? `https://github.com/${entry.repo}`,
        version,
        releaseTag: release.tag_name!,
        releaseUrl:
          release.html_url ?? `https://github.com/${entry.repo}/releases/tag/${release.tag_name}`,
        releaseNotes: (release.body ?? "").trim(),
        immutable: true,
        assetId: zipAsset.id,
        assetName: zipAsset.name,
        assetSize: zipAsset.size,
        assetApiUrl,
        sha256,
        minClientVersion:
          typeof checksumMeta?.minClientVersion === "string" &&
          VERSION_TAG_RE.test(checksumMeta.minClientVersion)
            ? checksumMeta.minClientVersion
            : entry.minClientVersionFallback,
        schemaVersion:
          typeof checksumMeta?.schemaVersion === "number" &&
          Number.isInteger(checksumMeta.schemaVersion) &&
          checksumMeta.schemaVersion >= 1
            ? checksumMeta.schemaVersion
            : 1,
        browserOrigin:
          checksumMeta?.browserOrigin !== undefined
            ? checksumMeta.browserOrigin
            : entry.allowedBrowserOrigin,
        observePaths: Array.isArray(checksumMeta?.observePaths)
          ? checksumMeta.observePaths.filter((item): item is string => typeof item === "string")
          : entry.allowedObservePaths,
        observeFingerprint:
          typeof checksumMeta?.observeFingerprint === "string"
            ? checksumMeta.observeFingerprint
            : null,
      };
    },

    async downloadAsset(release, maxBytes) {
      const targetUrl = validateDownloadUrl(release.assetApiUrl, loopbackBase).toString();
      let response: Response;
      try {
        response = await fetchImpl(targetUrl, {
          method: "GET",
          headers: {
            Accept: "application/octet-stream",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "Bottega",
          },
          redirect: "follow",
        });
      } catch {
        throw new InstalledAppError({
          code: "network_error",
          message: "Could not download the official App release archive.",
        });
      }
      if (!response.ok) {
        throw new InstalledAppError({
          code: "network_error",
          message: `Release asset download failed with HTTP ${response.status}.`,
        });
      }
      const bytes = await readBoundedResponseBytes(response, maxBytes);
      if (bytes.byteLength !== release.assetSize) {
        throw new InstalledAppError({
          code: "checksum_mismatch",
          message: `Downloaded asset length (${bytes.byteLength}) does not match release metadata (${release.assetSize}).`,
        });
      }
      return bytes;
    },
  };
}
