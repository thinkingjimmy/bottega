/**
 * [INPUT]: Open Artifact daemon HTTP responses, Bottega projects and threads, and optional AssetSigner.
 * [OUTPUT]: Typed daemon library calls, project/thread resolution, workspace and personal draft path checks, signed revision-specific thumbnail URLs, and Space summary mapping.
 * [POS]: Bridges the private Open Artifact daemon's library API with Bottega's Space and sidebar contracts.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Local artifact paths are matched against project workspace roots.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { ThreadId, type ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  APP_ASSET_GRANT_TTL_MS,
  OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX,
  OpenArtifactId,
  OpenArtifactLibraryError,
  isOpenArtifactTypeId,
  type OpenArtifactSummary,
  type OpenArtifactThreadState,
} from "@t3tools/contracts/bottega";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import type * as AssetSigner from "../assets/AssetSigner.ts";
import { base64UrlDecodeUtf8, base64UrlEncode } from "../auth/utils.ts";
import type { ProjectRow } from "../orchestration-v2/ProjectStore.ts";

const isThreadId = Schema.is(ThreadId);
const isLibraryError = Schema.is(OpenArtifactLibraryError);
const decodeDaemonErrorBody = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ message: Schema.optionalKey(Schema.String) })),
);

export const DaemonArtifactView = Schema.Struct({
  id: OpenArtifactId,
  title: Schema.String,
  type: Schema.String,
  root: Schema.String,
  folderMissing: Schema.optionalKey(Schema.Boolean),
  project: Schema.optionalKey(Schema.NullOr(Schema.String)),
  bottegaBoundaryWorkspace: Schema.optionalKey(Schema.NullOr(Schema.String)),
  owner: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        harness: Schema.String,
        session: Schema.NullOr(Schema.String),
        workspace: Schema.optionalKey(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
  pinned: Schema.optionalKey(Schema.Boolean),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  openedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  contentAt: Schema.optionalKey(Schema.String),
  thumbnail: Schema.optionalKey(Schema.NullOr(Schema.String)),
  thumbnailPicked: Schema.optionalKey(Schema.Boolean),
});
export type DaemonArtifactView = typeof DaemonArtifactView.Type;

export const DaemonArtifactListResponse = Schema.Struct({
  artifacts: Schema.Array(DaemonArtifactView),
});

export const DaemonArtifactDeleteResponse = Schema.Struct({
  deleted: OpenArtifactId,
});

export const DaemonArtifactOpenResponse = Schema.Struct({
  view_url: Schema.String,
  artifact: Schema.optionalKey(DaemonArtifactView),
});

export interface OpenArtifactThreadInfo {
  readonly projectId: ProjectId;
  readonly state: OpenArtifactThreadState;
  readonly title: string;
}

export function deriveArtifactThreadState(
  shell:
    | {
        readonly deletedAt?: unknown;
        readonly archivedAt?: unknown;
        readonly settledAt?: unknown;
        readonly settledOverride?: string | null;
      }
    | null
    | undefined,
): OpenArtifactThreadState {
  if (!shell || shell.deletedAt != null) return "none";
  if (shell.archivedAt != null) return "archived";
  if (shell.settledAt != null || shell.settledOverride === "settled") return "settled";
  return "active";
}

const ThumbnailGrant = Schema.Struct({
  id: OpenArtifactId,
  expiresAt: Schema.Number,
});
const ThumbnailGrantJson = Schema.fromJsonString(ThumbnailGrant);
const encodeThumbnailGrant = Schema.encodeEffect(ThumbnailGrantJson);
const decodeThumbnailGrant = Schema.decodeUnknownOption(ThumbnailGrantJson);
const thumbnailPayload = (encoded: string) => `bottega-open-artifact-thumb.v1.${encoded}`;

const THUMBNAIL_GRANT_BUCKET_MS = 30 * 60 * 1_000;

const THUMBNAIL_CAPTURE_REVISION: Readonly<Partial<Record<string, string>>> = {
  design: "f2",
  sheets: "f2",
};

/**
 * Quantizes thumbnail grant expiry into fixed buckets while guaranteeing at least
 * `APP_ASSET_GRANT_TTL_MS` of remaining validity, so repeated Space catalog refreshes reuse
 * identical signed URLs and hit the browser's immutable HTTP cache.
 */
function thumbnailGrantExpiresAt(nowMs: number): number {
  return (
    (Math.floor(nowMs / THUMBNAIL_GRANT_BUCKET_MS) + 1) * THUMBNAIL_GRANT_BUCKET_MS +
    APP_ASSET_GRANT_TTL_MS
  );
}

export function thumbnailVersions(view: DaemonArtifactView) {
  const saved = view.thumbnail
    ? URL.parse(view.thumbnail, "http://127.0.0.1")?.searchParams.get("v")
    : null;
  // A chosen cover stays in place across edits. A capture belongs to a content revision.
  if (view.thumbnailPicked && saved) return { saved, current: saved };
  const base = view.contentAt ?? saved ?? view.updatedAt;
  const revision = THUMBNAIL_CAPTURE_REVISION[view.type];
  const suffix = revision ? `~${revision}` : "";
  const current = suffix && !base.endsWith(suffix) ? `${base}${suffix}` : base;
  return { saved, current };
}

export const signThumbnailUrl = Effect.fn("OpenArtifactLibrary.signThumbnailUrl")(
  function* (signer: AssetSigner.AssetSigner["Service"] | undefined, view: DaemonArtifactView) {
    const { id } = view;
    const query = `?v=${encodeURIComponent(thumbnailVersions(view).current)}`;
    if (!signer) {
      return `${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/${encodeURIComponent(id)}${query}`;
    }
    const expiresAt = thumbnailGrantExpiresAt(yield* Clock.currentTimeMillis);
    const encoded = yield* encodeThumbnailGrant({ id, expiresAt }).pipe(
      Effect.tapError((cause) =>
        Effect.logDebug("Failed to encode artifact thumbnail grant", { cause }),
      ),
      Effect.mapError(
        () =>
          new OpenArtifactLibraryError({
            code: "unavailable",
            message: "Could not sign artifact thumbnail access.",
          }),
      ),
    );
    const payload = base64UrlEncode(encoded);
    const signature = yield* signer.sign(thumbnailPayload(payload)).pipe(
      Effect.tapError((cause) =>
        Effect.logDebug("Failed to sign artifact thumbnail grant", { cause }),
      ),
      Effect.mapError(
        () =>
          new OpenArtifactLibraryError({
            code: "unavailable",
            message: "Could not sign artifact thumbnail access.",
          }),
      ),
    );
    return `${OPEN_ARTIFACT_THUMBNAIL_ROUTE_PREFIX}/~${payload}.${signature}/${encodeURIComponent(id)}${query}`;
  },
  Effect.orElseSucceed(() => null),
);

export const verifyThumbnailGrant = Effect.fn("OpenArtifactLibrary.verifyThumbnailGrant")(
  function* (
    signer: AssetSigner.AssetSigner["Service"],
    mount: string,
    expectedId: typeof OpenArtifactId.Type,
  ) {
    if (mount.length > 2_000) return false;
    const parts = /^~([\w-]+)\.([\w-]+)$/.exec(mount);
    if (!parts) return false;
    const [, payload, signature] = parts;
    const valid = yield* signer
      .verify(thumbnailPayload(payload!), signature!)
      .pipe(Effect.orElseSucceed(() => false));
    if (!valid) return false;
    const grant = Option.getOrUndefined(decodeThumbnailGrant(base64UrlDecodeUtf8(payload!)));
    if (!grant || grant.id !== expectedId) return false;
    return grant.expiresAt > (yield* Clock.currentTimeMillis);
  },
);

function normalizePath(value: string): string {
  const resolved = NodePath.resolve(value);
  return resolved.endsWith(NodePath.sep) && resolved.length > 1 ? resolved.slice(0, -1) : resolved;
}

function isInsideRoot(candidate: string, root: string): boolean {
  const normalizedCandidate = normalizePath(candidate);
  const normalizedRoot = normalizePath(root);
  return (
    normalizedCandidate === normalizedRoot ||
    normalizedCandidate.startsWith(`${normalizedRoot}${NodePath.sep}`)
  );
}

export async function isArtifactPathAuthorized(input: {
  readonly artifactRoot: string;
  readonly artifactOwnerWorkspace?: string | null | undefined;
  readonly artifactBoundaryWorkspace?: string | null | undefined;
  readonly threadWorkspace: string;
  readonly allProjectRoots: ReadonlyArray<string>;
  readonly spaceArtifactsDir?: string | null | undefined;
}): Promise<boolean> {
  let realRoot: string;
  let realWorkspace: string;
  try {
    [realRoot, realWorkspace] = await Promise.all([
      NodeFSP.realpath(input.artifactRoot),
      NodeFSP.realpath(input.threadWorkspace),
    ]);
  } catch {
    return false;
  }
  if (!isInsideRoot(realRoot, realWorkspace)) return false;

  // Exclude personal Space drafts even when a project's workspace root is an ancestor of
  // `<baseDir>/space-artifacts/`; read-only personal Design System access is granted separately.
  if (input.spaceArtifactsDir) {
    try {
      const realSpaceDir = await NodeFSP.realpath(input.spaceArtifactsDir);
      if (realRoot !== realSpaceDir && isInsideRoot(realRoot, realSpaceDir)) {
        return false;
      }
    } catch {
      // Ignore when the personal Space drafts directory has not been created yet.
    }
  }

  // If the artifact belongs (or originally belonged, before Space adoption) to a narrower nested
  // worktree inside threadWorkspace, keep that worktree boundary isolated from sibling threads.
  for (const boundaryWorkspace of [input.artifactOwnerWorkspace, input.artifactBoundaryWorkspace]) {
    if (!boundaryWorkspace) continue;
    try {
      const realBoundaryWorkspace = await NodeFSP.realpath(boundaryWorkspace);
      if (
        realBoundaryWorkspace !== realWorkspace &&
        isInsideRoot(realBoundaryWorkspace, realWorkspace) &&
        isInsideRoot(realRoot, realBoundaryWorkspace)
      ) {
        return false;
      }
    } catch {
      // Ignore missing legacy worktree path if the artifact root itself was resolved.
    }
  }

  // Keep nested projects strictly isolated: if a deeper project root inside threadWorkspace
  // owns this artifact, threads in the outer project may not access it.
  for (const projectRoot of input.allProjectRoots) {
    let realProjectRoot: string;
    try {
      realProjectRoot = await NodeFSP.realpath(projectRoot);
    } catch {
      continue;
    }
    if (
      realProjectRoot !== realWorkspace &&
      isInsideRoot(realProjectRoot, realWorkspace) &&
      isInsideRoot(realRoot, realProjectRoot)
    ) {
      return false;
    }
  }

  return true;
}

export async function isPersonalSpaceDraftPath(input: {
  readonly artifactRoot: string;
  readonly spaceArtifactsDir: string;
}): Promise<boolean> {
  let realRoot: string;
  let realDraftsDir: string;
  try {
    [realRoot, realDraftsDir] = await Promise.all([
      NodeFSP.realpath(input.artifactRoot),
      NodeFSP.realpath(input.spaceArtifactsDir),
    ]);
  } catch {
    return false;
  }
  return realRoot !== realDraftsDir && isInsideRoot(realRoot, realDraftsDir);
}

export function matchProjectForArtifact(
  view: DaemonArtifactView,
  projects: ReadonlyArray<ProjectRow>,
  threadProjectId: ProjectId | null,
): ProjectRow | undefined {
  if (threadProjectId !== null) {
    const byThread = projects.find((project) => project.projectId === threadProjectId);
    if (byThread) return byThread;
  }
  const candidates = [view.project, view.owner?.workspace, view.root].filter(
    (value): value is string => typeof value === "string" && value.trim().length > 0,
  );
  // Prefer the deepest matching project root when projects are nested.
  const sortedProjects = [...projects].sort(
    (left, right) => right.workspaceRoot.length - left.workspaceRoot.length,
  );
  for (const candidate of candidates) {
    const matched = sortedProjects.find((project) =>
      isInsideRoot(candidate, project.workspaceRoot),
    );
    if (matched) return matched;
  }
  return undefined;
}

export function toOpenArtifactSummary(
  view: DaemonArtifactView,
  projects: ReadonlyArray<ProjectRow>,
  threadInfo: OpenArtifactThreadInfo | null,
  thumbnailUrl: string | null,
): OpenArtifactSummary | null {
  if (!isOpenArtifactTypeId(view.type)) return null;
  const rawThreadId =
    view.owner?.harness === "bottega" &&
    typeof view.owner.session === "string" &&
    isThreadId(view.owner.session)
      ? view.owner.session
      : null;
  const threadState: OpenArtifactThreadState =
    rawThreadId !== null && threadInfo !== null ? threadInfo.state : "none";
  const threadId = threadState === "none" ? null : rawThreadId;
  const threadTitle = threadState === "none" ? null : (threadInfo?.title ?? null);
  const project = matchProjectForArtifact(view, projects, threadInfo?.projectId ?? null);
  return {
    id: view.id,
    title: view.title,
    type: view.type,
    projectId: project?.projectId ?? null,
    projectName: project?.title ?? null,
    root: view.root,
    threadId,
    threadState,
    threadTitle,
    pinned: view.pinned === true,
    createdAt: view.createdAt,
    updatedAt: view.updatedAt,
    openedAt: view.openedAt ?? null,
    ...(view.contentAt ? { contentAt: view.contentAt } : {}),
    thumbnailUrl,
  };
}

export function daemonRequestJson<S extends Schema.Top & { readonly DecodingServices: never }>(
  http: HttpClient.HttpClient,
  origin: string,
  token: string,
  route: string,
  schema: S,
  options?: {
    readonly method?: "GET" | "POST";
    readonly searchParams?: Readonly<Record<string, string | undefined>>;
    readonly body?: unknown;
  },
): Effect.Effect<S["Type"], OpenArtifactLibraryError> {
  const url = new URL(`/api/open-artifacts.${route}`, origin);
  for (const [key, value] of Object.entries(options?.searchParams ?? {})) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  const headers = {
    Authorization: `Bearer ${token}`,
  };
  return Effect.gen(function* () {
    const response =
      options?.method === "POST"
        ? yield* http.post(url, {
            headers,
            body: yield* HttpBody.json(options.body ?? {}),
          })
        : yield* http.get(url, { headers });
    if (response.status === 404) {
      return yield* new OpenArtifactLibraryError({
        code: "not_found",
        message: "This artifact could not be found.",
      });
    }
    if (response.status === 400 || response.status === 409) {
      const text = yield* response.text.pipe(Effect.orElseSucceed(() => ""));
      const parsed = Option.getOrUndefined(decodeDaemonErrorBody(text));
      const message = parsed?.message?.trim() || "Invalid artifact request.";
      return yield* new OpenArtifactLibraryError({
        code: "invalid_request",
        message,
      });
    }
    const ok = yield* HttpClientResponse.filterStatusOk(response);
    return yield* HttpClientResponse.schemaBodyJson(schema)(ok);
  }).pipe(
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
    Effect.timeout("15 seconds"),
    Effect.mapError((cause) =>
      isLibraryError(cause)
        ? cause
        : new OpenArtifactLibraryError({
            code: "unavailable",
            message: "Open Artifact is unavailable on this host.",
          }),
    ),
  );
}
