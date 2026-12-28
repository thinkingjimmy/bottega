/**
 * [INPUT]: An official App repository, an optional version, and public GitHub release files.
 * [OUTPUT]: A versioned install preview and a size-bounded ZIP for BundleVerifier.
 * [POS]: Download path for explicit installs and manual update checks.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  InstalledAppError,
  InstalledAppPackageId,
  InstalledAppSha256,
  InstalledAppVersion,
} from "@t3tools/contracts/bottega";
import * as Schema from "effect/Schema";
import type { OfficialAppAllowlistEntry } from "./OfficialAppAllowlist.ts";

const GITHUB_ASSET_HOSTS = new Set([
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);

const isInstalledAppError = Schema.is(InstalledAppError);
const parseChecksums = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      packageId: InstalledAppPackageId,
      version: InstalledAppVersion,
      assetName: Schema.String,
      assetSize: Schema.Int.check(Schema.isGreaterThan(0)),
      sha256: InstalledAppSha256,
      minClientVersion: Schema.optionalKey(InstalledAppVersion),
      releaseNotes: Schema.optionalKey(Schema.String),
      observeFingerprint: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
);

export interface ResolvedOfficialRelease {
  readonly repoUrl: string;
  readonly version: string;
  readonly releaseTag: string;
  readonly releaseUrl: string;
  readonly releaseNotes: string;
  readonly assetName: string;
  readonly assetSize: number;
  readonly sha256: string;
  readonly minClientVersion: string;
  readonly observeFingerprint: string | null;
}

export interface OfficialReleaseFetcher {
  readonly fetchRelease: (
    entry: OfficialAppAllowlistEntry,
    version?: string | undefined,
  ) => Promise<ResolvedOfficialRelease>;
  readonly downloadAsset: (release: ResolvedOfficialRelease, maxBytes: number) => Promise<Buffer>;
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

export function createGitHubReleaseFetcher({
  fetchImpl = globalThis.fetch,
}: { readonly fetchImpl?: typeof fetch } = {}): OfficialReleaseFetcher {
  async function download(url: string, maxBytes: number): Promise<Buffer> {
    const signal = AbortSignal.timeout(30_000);
    const requested = new URL(url);
    let target = requested;
    try {
      for (let redirects = 0; redirects <= 4; redirects++) {
        const response = await fetchImpl(target.href, { redirect: "manual", signal });
        if (response.ok) return await readBoundedResponseBytes(response, maxBytes);
        await response.body?.cancel();
        if (response.status === 404) {
          throw new InstalledAppError({
            code: "release_not_found",
            message: "This App release is not available on GitHub.",
          });
        }
        const location = response.headers.get("location");
        if (!location || ![301, 302, 303, 307, 308].includes(response.status)) break;
        const next = new URL(location, target);
        // GitHub resolves latest to a tag in the same repository, then redirects to its asset CDN.
        const versionRedirect =
          next.origin === requested.origin &&
          requested.pathname.endsWith("/latest/download/checksums.json") &&
          next.pathname.startsWith(
            requested.pathname.replace("latest/download/checksums.json", "download/v"),
          ) &&
          next.pathname.endsWith("/checksums.json");
        if (
          next.protocol !== "https:" ||
          next.port ||
          next.username ||
          next.password ||
          !(versionRedirect || GITHUB_ASSET_HOSTS.has(next.hostname))
        )
          break;
        target = next;
      }
    } catch (cause) {
      if (isInstalledAppError(cause)) throw cause;
    }
    throw new InstalledAppError({
      code: "network_error",
      message: "Could not download the App from GitHub. Check your connection and try again.",
    });
  }

  return {
    async fetchRelease(entry, requestedVersion) {
      const repoUrl = `https://github.com/${entry.repo}`;
      const path = requestedVersion ? `download/v${requestedVersion}` : "latest/download";
      const bytes = await download(`${repoUrl}/releases/${path}/checksums.json`, 64 * 1024);
      let metadata: ReturnType<typeof parseChecksums>;
      try {
        metadata = parseChecksums(bytes.toString("utf8"));
      } catch {
        throw new InstalledAppError({
          code: "bundle_invalid",
          message: "The App release has invalid checksums.json metadata.",
        });
      }
      const releaseTag = `v${metadata.version}`;
      const assetName = `${entry.packageId}-${releaseTag}.zip`;
      if (
        metadata.packageId !== entry.packageId ||
        (requestedVersion !== undefined && metadata.version !== requestedVersion) ||
        metadata.assetName !== assetName ||
        metadata.assetSize > entry.maxArchiveBytes
      ) {
        throw new InstalledAppError({
          code: "bundle_invalid",
          message: "The release metadata does not match the requested App or version.",
        });
      }
      return {
        repoUrl,
        version: metadata.version,
        releaseTag,
        releaseUrl: `${repoUrl}/releases/tag/${releaseTag}`,
        releaseNotes: metadata.releaseNotes ?? "",
        assetName,
        assetSize: metadata.assetSize,
        sha256: metadata.sha256,
        minClientVersion: metadata.minClientVersion ?? entry.minClientVersionFallback,
        observeFingerprint: metadata.observeFingerprint ?? null,
      };
    },

    async downloadAsset(release, maxBytes) {
      const url = `${release.repoUrl}/releases/download/${release.releaseTag}/${release.assetName}`;
      const bytes = await download(url, maxBytes);
      if (bytes.byteLength !== release.assetSize) {
        throw new InstalledAppError({
          code: "checksum_mismatch",
          message: "The downloaded App size differs from the release metadata.",
        });
      }
      return bytes;
    },
  };
}
