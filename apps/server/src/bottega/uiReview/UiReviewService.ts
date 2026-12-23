/**
 * [INPUT]: Workspace paths, journey spec/document files, AssetSigner, ServerConfig, and signed grant tokens.
 * [OUTPUT]: Workspace-contained static UI Journey builds and verified asset resolution for Bottega's HTTP server.
 * [POS]: Owns security boundaries, grant signing, and build orchestration for Bottega's built-in UI Review viewer.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- UI review builds read and write local workspace files and verify realpath containment.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  UI_REVIEW_GRANT_TTL_MS,
  UI_REVIEW_ROUTE_PREFIX,
  type UiReviewBuildInput,
  type UiReviewBuildResult,
} from "@t3tools/contracts/bottega";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AssetSigner } from "../../assets/AssetSigner.ts";
import { makeIsServerInternalPath } from "../../auth/serverInternalPaths.ts";
import { base64UrlDecodeUtf8, base64UrlEncode } from "../../auth/utils.ts";
import { ServerConfig } from "../../config.ts";
import { buildOrLayoutJourney, computeBuildId } from "./builder.ts";

const ALLOWED_ASSET_EXTENSIONS = new Set([
  ".html",
  ".js",
  ".css",
  ".woff2",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".json",
  ".md",
]);

const UiReviewGrantSchema = Schema.Struct({
  version: Schema.Literal(1),
  kind: Schema.Literal("ui-review"),
  rootDir: Schema.String,
  buildId: Schema.String,
  expiresAt: Schema.Number,
});
type UiReviewGrant = typeof UiReviewGrantSchema.Type;

const BuildManifestSchema = Schema.Struct({
  journey: Schema.String,
  buildId: Schema.String,
  files: Schema.Record(Schema.String, Schema.String),
});
const decodeManifest = Schema.decodeUnknownOption(Schema.fromJsonString(BuildManifestSchema));

const UiReviewGrantJson = Schema.fromJsonString(UiReviewGrantSchema);
const encodeGrant = Schema.encodeSync(UiReviewGrantJson);
const decodeGrant = Schema.decodeUnknownOption(UiReviewGrantJson);

function decodeBase64UrlPayload(encodedPayload: string): string | null {
  try {
    return base64UrlDecodeUtf8(encodedPayload);
  } catch {
    return null;
  }
}

export class UiReviewError extends Schema.TaggedError<UiReviewError>()("UiReviewError", {
  code: Schema.Literals(["invalid_request", "build_failed"]),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export interface UiReviewResolvedAsset {
  readonly filePath: string;
  readonly body: Uint8Array;
  readonly isHtml: boolean;
}

export interface UiReviewBuildWorkspaceInput extends UiReviewBuildInput {
  readonly workspaceRoot: string;
  readonly origin?: string | undefined;
}

function isSubPath(child: string, parent: string): boolean {
  const rel = NodePath.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !NodePath.isAbsolute(rel));
}

function isStrictSubPath(child: string, parent: string): boolean {
  const rel = NodePath.relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !NodePath.isAbsolute(rel);
}

const isGitMetadataName = (segment: string) => {
  const name = (segment.split(":")[0] ?? "").replace(/[. ]+$/, "").toUpperCase();
  return name === ".GIT" || name === "GIT~1";
};

async function isInGitFolder(absolutePath: string): Promise<boolean> {
  if (absolutePath.split(NodePath.sep).some(isGitMetadataName)) return true;
  for (let folder = absolutePath; ; folder = NodePath.dirname(folder)) {
    const [head, commondir, objects, refs, dotGit] = await Promise.all(
      ["HEAD", "commondir", "objects", "refs", ".git"].map((name) =>
        NodeFSP.lstat(NodePath.join(folder, name)).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
          throw error;
        }),
      ),
    );
    if (head && (commondir || (objects && refs))) return true;
    if (dotGit?.isFile() || NodePath.dirname(folder) === folder) return false;
  }
}

function sha256Hex(bytes: Uint8Array): string {
  return NodeCrypto.createHash("sha256").update(bytes).digest("hex");
}

/**
 * Resolves a possibly non-existent target path through the canonical realpath of its deepest existing ancestor,
 * preventing symlink escapes before directories or files are created.
 */
async function resolveCanonicalTargetPath(targetPath: string): Promise<string> {
  const absolute = NodePath.resolve(targetPath);
  const trailing: string[] = [];
  let cursor = absolute;
  while (true) {
    try {
      const realAncestor = await NodeFSP.realpath(cursor);
      return trailing.length === 0
        ? realAncestor
        : NodePath.join(realAncestor, ...trailing.toReversed());
    } catch {
      const parent = NodePath.dirname(cursor);
      if (parent === cursor) {
        return absolute;
      }
      trailing.push(NodePath.basename(cursor));
      cursor = parent;
    }
  }
}

function isValidRelativeAssetPath(relativePath: string): boolean {
  if (relativePath.length === 0 || relativePath.length > 512) return false;
  if (relativePath.includes("\0") || relativePath.includes("\\")) return false;
  if (NodePath.isAbsolute(relativePath)) return false;
  const segments = relativePath.split("/");
  if (segments.some((segment) => segment.length === 0 || segment.startsWith("."))) {
    return false;
  }
  const ext = NodePath.extname(relativePath).toLowerCase();
  return ALLOWED_ASSET_EXTENSIONS.has(ext);
}

export class UiReviewService extends Context.Service<
  UiReviewService,
  {
    readonly buildForWorkspace: (
      input: UiReviewBuildWorkspaceInput,
    ) => Effect.Effect<UiReviewBuildResult, UiReviewError>;
    readonly resolveAsset: (
      token: string,
      relativePath: string,
    ) => Effect.Effect<UiReviewResolvedAsset | null>;
  }
>()("bottega/bottega/uiReview/UiReviewService") {}

export const layer = Layer.effect(
  UiReviewService,
  Effect.gen(function* () {
    const signer = yield* AssetSigner;
    const config = yield* ServerConfig;
    const isServerInternalPath = yield* makeIsServerInternalPath;

    const mintToken = Effect.fn("UiReviewService.mintToken")(function* (grant: UiReviewGrant) {
      const encodedPayload = base64UrlEncode(encodeGrant(grant));
      const signature = yield* signer.sign(encodedPayload).pipe(
        Effect.mapError(
          (cause) =>
            new UiReviewError({
              code: "build_failed",
              message: "Could not sign UI review preview grant.",
              cause,
            }),
        ),
      );
      return `~${encodedPayload}.${signature}`;
    });

    const verifyToken = Effect.fn("UiReviewService.verifyToken")(function* (token: string) {
      if (!token.startsWith("~")) return null;
      const raw = token.slice(1);
      const dot = raw.indexOf(".");
      if (dot <= 0 || dot !== raw.lastIndexOf(".")) return null;
      const encodedPayload = raw.slice(0, dot);
      const signature = raw.slice(dot + 1);
      if (!encodedPayload || !signature) return null;
      const valid = yield* signer
        .verify(encodedPayload, signature)
        .pipe(Effect.orElseSucceed(() => false));
      if (!valid) return null;
      const decodedJson = decodeBase64UrlPayload(encodedPayload);
      if (decodedJson === null) return null;
      const grant = Option.getOrNull(decodeGrant(decodedJson));
      if (!grant) return null;
      const now = yield* Clock.currentTimeMillis;
      if (grant.expiresAt <= now) return null;
      return grant;
    });

    const buildForWorkspace = Effect.fn("UiReviewService.buildForWorkspace")(function* (
      input: UiReviewBuildWorkspaceInput,
    ) {
      if (input.inputPath.includes("\0") || input.outputDir?.includes("\0")) {
        return yield* new UiReviewError({
          code: "invalid_request",
          message: "Paths must not contain null bytes.",
        });
      }

      const canonicalWorkspaceRoot = yield* Effect.tryPromise({
        try: () => NodeFSP.realpath(NodePath.resolve(input.workspaceRoot)),
        catch: (cause) =>
          new UiReviewError({
            code: "invalid_request",
            message: "Workspace root does not exist.",
            cause,
          }),
      });

      const assertSafeWorkspacePath = Effect.fn("UiReviewService.assertSafeWorkspacePath")(
        function* (targetPath: string, label: string) {
          if (!isStrictSubPath(targetPath, canonicalWorkspaceRoot)) {
            return yield* new UiReviewError({
              code: "invalid_request",
              message: `${label} must stay inside the workspace.`,
            });
          }
          if (yield* isServerInternalPath(targetPath)) {
            return yield* new UiReviewError({
              code: "invalid_request",
              message: `${label} cannot target Bottega internal state.`,
            });
          }
          const inGit = yield* Effect.tryPromise({
            try: () => isInGitFolder(targetPath),
            catch: (cause) =>
              new UiReviewError({
                code: "invalid_request",
                message: `Could not verify Git safety for ${label}.`,
                cause,
              }),
          });
          if (inGit) {
            return yield* new UiReviewError({
              code: "invalid_request",
              message: `${label} cannot target Git metadata.`,
            });
          }
        },
      );

      const requestedInput = NodePath.isAbsolute(input.inputPath)
        ? NodePath.resolve(input.inputPath)
        : NodePath.resolve(canonicalWorkspaceRoot, input.inputPath);
      yield* assertSafeWorkspacePath(requestedInput, "inputPath");

      const realInputPath = yield* Effect.tryPromise({
        try: async () => {
          const resolved = await NodeFSP.realpath(requestedInput);
          const info = await NodeFSP.stat(resolved);
          if (!info.isFile()) {
            throw new Error("inputPath must point to a JSON file.");
          }
          return resolved;
        },
        catch: (cause) =>
          new UiReviewError({
            code: "invalid_request",
            message:
              cause instanceof Error ? cause.message : "inputPath does not exist or is not a file.",
            cause,
          }),
      });
      yield* assertSafeWorkspacePath(realInputPath, "inputPath");

      // Check the default journey.json destination beside inputPath before building.
      const defaultJourneyTarget = NodePath.join(NodePath.dirname(realInputPath), "journey.json");
      const canonicalJourneyTarget = yield* Effect.tryPromise({
        try: () => resolveCanonicalTargetPath(defaultJourneyTarget),
        catch: (cause) =>
          new UiReviewError({
            code: "invalid_request",
            message: "Could not resolve journey.json destination.",
            cause,
          }),
      });
      yield* assertSafeWorkspacePath(canonicalJourneyTarget, "journey.json");

      const requestedOutputDir = input.outputDir
        ? NodePath.isAbsolute(input.outputDir)
          ? NodePath.resolve(input.outputDir)
          : NodePath.resolve(canonicalWorkspaceRoot, input.outputDir)
        : NodePath.join(NodePath.dirname(realInputPath), "site");

      const outputIsSymlink = yield* Effect.tryPromise({
        try: async () => {
          try {
            return (await NodeFSP.lstat(requestedOutputDir)).isSymbolicLink();
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
            throw error;
          }
        },
        catch: (cause) =>
          new UiReviewError({
            code: "invalid_request",
            message: "Could not inspect outputDir.",
            cause,
          }),
      });
      if (outputIsSymlink) {
        return yield* new UiReviewError({
          code: "invalid_request",
          message: "outputDir cannot be a symbolic link.",
        });
      }

      const canonicalOutputTarget = yield* Effect.tryPromise({
        try: () => resolveCanonicalTargetPath(requestedOutputDir),
        catch: (cause) =>
          new UiReviewError({
            code: "invalid_request",
            message: "Could not resolve outputDir.",
            cause,
          }),
      });
      yield* assertSafeWorkspacePath(canonicalOutputTarget, "outputDir");

      const built = yield* Effect.tryPromise({
        try: () =>
          buildOrLayoutJourney({
            inputPath: realInputPath,
            outputDir: canonicalOutputTarget,
            spineGap: input.spineGap,
            maxBranchCols: input.maxBranchCols,
            staticDir: config.staticDir,
          }),
        catch: (cause) =>
          new UiReviewError({
            code: "build_failed",
            message: cause instanceof Error ? cause.message : String(cause),
            cause,
          }),
      });

      const realOutputDir = yield* Effect.tryPromise({
        try: () => NodeFSP.realpath(built.outputDir),
        catch: (cause) =>
          new UiReviewError({
            code: "build_failed",
            message: "Built review output directory is unavailable.",
            cause,
          }),
      });
      yield* assertSafeWorkspacePath(realOutputDir, "outputDir");

      const expiresAt = (yield* Clock.currentTimeMillis) + UI_REVIEW_GRANT_TTL_MS;
      const token = yield* mintToken({
        version: 1,
        kind: "ui-review",
        rootDir: realOutputDir,
        buildId: built.manifest.buildId,
        expiresAt,
      });
      const relativeUrl = `${UI_REVIEW_ROUTE_PREFIX}/${token}/index.html`;
      const origin = input.origin?.replace(/\/+$/, "");

      return {
        id: built.id,
        outputDir: realOutputDir,
        indexPath: built.indexPath,
        ...(built.journeyPath !== undefined ? { journeyPath: built.journeyPath } : {}),
        relativeUrl,
        ...(origin ? { previewUrl: `${origin}${relativeUrl}` } : {}),
        screenshots: built.screenshots,
        themes: [...built.themes],
        defaultTheme: built.defaultTheme,
        expiresAt,
      } satisfies UiReviewBuildResult;
    });

    const resolveAsset = Effect.fn("UiReviewService.resolveAsset")(function* (
      token: string,
      relativePath: string,
    ) {
      if (!isValidRelativeAssetPath(relativePath)) return null;
      const grant = yield* verifyToken(token);
      if (!grant) return null;

      const resolvedManifest = yield* Effect.tryPromise({
        try: async () => {
          const rootLstat = await NodeFSP.lstat(grant.rootDir);
          if (rootLstat.isSymbolicLink() || !rootLstat.isDirectory()) return null;
          const resolved = await NodeFSP.realpath(grant.rootDir);
          if (await isInGitFolder(resolved)) return null;
          const manifestCandidate = NodePath.join(resolved, "build-manifest.json");
          const manifestLstat = await NodeFSP.lstat(manifestCandidate);
          if (manifestLstat.isSymbolicLink() || !manifestLstat.isFile()) return null;
          const manifestPath = await NodeFSP.realpath(manifestCandidate);
          if (!isSubPath(manifestPath, resolved)) return null;
          const raw = await NodeFSP.readFile(manifestPath, "utf-8");
          const parsed = Option.getOrNull(decodeManifest(raw));
          if (
            !parsed ||
            parsed.buildId !== grant.buildId ||
            computeBuildId(parsed.files) !== grant.buildId
          ) {
            return null;
          }
          return { realRootDir: resolved, manifest: parsed };
        },
        catch: () => null,
      }).pipe(Effect.orElseSucceed(() => null));
      if (!resolvedManifest) return null;
      const { realRootDir, manifest } = resolvedManifest;
      if (yield* isServerInternalPath(realRootDir)) return null;

      if (!Object.hasOwn(manifest.files, relativePath)) return null;
      const expectedSha256 = manifest.files[relativePath];
      if (!expectedSha256) return null;

      const candidate = NodePath.resolve(realRootDir, relativePath);
      if (!isSubPath(candidate, realRootDir)) return null;

      const verifiedFile = yield* Effect.tryPromise({
        try: async () => {
          const candidateLstat = await NodeFSP.lstat(candidate);
          if (candidateLstat.isSymbolicLink() || !candidateLstat.isFile()) return null;
          const resolved = await NodeFSP.realpath(candidate);
          if (!isSubPath(resolved, realRootDir)) return null;
          if (await isInGitFolder(resolved)) return null;
          const bytes = await NodeFSP.readFile(resolved);
          if (sha256Hex(bytes) !== expectedSha256) return null;
          return { filePath: resolved, body: new Uint8Array(bytes) };
        },
        catch: () => null,
      }).pipe(Effect.orElseSucceed(() => null));
      if (!verifiedFile) return null;
      if (yield* isServerInternalPath(verifiedFile.filePath)) return null;

      return {
        filePath: verifiedFile.filePath,
        body: verifiedFile.body,
        isHtml: NodePath.extname(verifiedFile.filePath).toLowerCase() === ".html",
      } satisfies UiReviewResolvedAsset;
    });

    return UiReviewService.of({
      buildForWorkspace,
      resolveAsset,
    });
  }),
);
