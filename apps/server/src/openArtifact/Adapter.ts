/**
 * [INPUT]: Server configuration, thread state, and the Open Artifact Harness and metadata APIs.
 * [OUTPUT]: Authenticated tools with durable artifact links, verified card reopening and URL resolution, Space thumbnails, and live service port verification.
 * [POS]: Owns the harness connection across provider and browser sessions.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The artifact tool boundary validates real local asset paths.
import { allowsAiService } from "@t3tools/contracts/bottega";
import { SessionStore } from "../auth/SessionStore.ts";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  CommandId,
  ThreadId,
  TurnItemId,
  type ProjectId,
  type RunId,
} from "@t3tools/contracts/baseSchemas";
import {
  OPEN_ARTIFACT_TYPE_IDS,
  OpenArtifactId,
  OpenArtifactLibraryError,
  OpenArtifactTypeIdSchema,
  SpaceFolderError,
  SpaceFolderId,
  isOpenArtifactTypeId,
  openArtifactHref,
  type BottegaDesignOptions,
  type OpenArtifactChanged,
  type OpenArtifactCreateInput,
  type OpenArtifactDeleteInput,
  type OpenArtifactDeleteResult,
  type OpenArtifactListInput,
  type OpenArtifactListResult,
  type OpenArtifactOpenInput,
  type OpenArtifactOpenResult,
  type OpenArtifactResolveChatInput,
  type OpenArtifactResolveChatResult,
  type OpenArtifactRestoreInput,
  type OpenArtifactActivateInput,
  type OpenArtifactSetToolbarInput,
  type OpenArtifactSummary,
  type OpenArtifactTypeId,
  type OpenArtifactUpdateInput,
  type PreviewResolveArtifactInput,
  type PreviewResolveArtifactResult,
} from "@t3tools/contracts/bottega";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import {
  OpenArtifactUnavailableError,
  PreviewTabId,
  type PreviewOpenInput,
  type PreviewSessionSnapshot,
} from "@t3tools/contracts/preview";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_RUNTIME_MODE, type RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { isProviderAvailable } from "@t3tools/contracts/server";
import { resolveProjectProviderInstanceEnabled } from "@t3tools/contracts/settings";
import { resolveProjectDefaultProviderModelSelection } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SynchronizedRef from "effect/SynchronizedRef";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as AssetSigner from "../assets/AssetSigner.ts";
import * as ServerConfig from "../config.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as OrchestrationEventStore from "../persistence/OrchestrationEventStore.ts";
import * as PreviewManager from "../preview/Manager.ts";
import { ensureProjectFolder } from "../projectDb/ProjectFolder.ts";
import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import { ServerSettingsService } from "../serverSettings.ts";
import {
  SpaceFolderService,
  isDesignSystemCompatibleWithProject,
  type SpaceDesignSystemInfo,
} from "../bottega/spaceFolders/SpaceFolderService.ts";
import { startDaemon } from "./Daemon.ts";
import { FeedbackAuthorization } from "./FeedbackAuthorization.ts";
import { connectHarness } from "./Harness.ts";
import {
  DaemonArtifactDeleteResponse,
  DaemonArtifactListResponse,
  DaemonArtifactOpenResponse,
  DaemonArtifactView,
  daemonRequestJson,
  deriveArtifactThreadState,
  isArtifactPathAuthorized,
  isPersonalSpaceDraftPath,
  matchProjectForArtifact,
  signThumbnailUrl,
  toOpenArtifactSummary,
  type OpenArtifactThreadInfo,
} from "./Library.ts";
import { makePendingDesignOptionsStore } from "./PendingDesignOptionsStore.ts";
import * as ThreadArtifacts from "./ThreadArtifacts.ts";
import { makeThumbnailReader, type Thumbnail } from "./ThumbnailReader.ts";

type ToolName = "Artifact" | "ArtifactData" | "ArtifactComments";
const decodeToolList = Schema.decodeUnknownSync(
  Schema.Struct({ tools: Schema.Array(Schema.Struct({ name: Schema.String })) }),
);
const decodeToolResult = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown));

// Only the tool response leaves the host. The daemon and preview transports still need the live URL.
function withArtifactLink(entry: Readonly<Record<string, unknown>>, fallbackId?: string) {
  if (typeof entry.view_url !== "string") return entry;
  const id =
    "url" in entry && typeof entry.url === "string"
      ? ThreadArtifacts.artifactId(entry.url)
      : fallbackId;
  return id ? { ...entry, view_url: openArtifactHref(id) } : entry;
}

const decodeAttach = Schema.decodeUnknownSync(Schema.Struct({ key: Schema.String }));
const decodeSpaceFolderId = Schema.decodeUnknownOption(SpaceFolderId);
const isThreadId = Schema.is(ThreadId);
const DESIGN_SYSTEM_QUICKSTART_TYPES = new Set([
  "open-artifact://type/design",
  "open-artifact://type/slides",
]);
const ArtifactRecord = Schema.Struct({
  id: OpenArtifactId,
  type: OpenArtifactTypeIdSchema,
  root: Schema.optionalKey(Schema.String),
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
});
const ArtifactRecordFileJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));
const decodeArtifactRecordFile = Schema.decodeUnknownEffect(ArtifactRecordFileJson);
const encodeArtifactRecordFile = Schema.encodeEffect(ArtifactRecordFileJson);

const SERVER_BACKED_ARTIFACT_TYPES = new Set<OpenArtifactTypeId>(OPEN_ARTIFACT_TYPE_IDS);
const TYPE_WARM_TTL_MS = 10 * 60_000;
const DaemonTypeWarmResponse = Schema.Struct({
  ok: Schema.optionalKey(Schema.Boolean),
  ready: Schema.optionalKey(Schema.Boolean),
});

function pickWarmArtifactType(
  artifacts: ReadonlyArray<OpenArtifactSummary>,
  requestedType?: OpenArtifactTypeId,
): OpenArtifactTypeId | null {
  if (
    requestedType !== undefined &&
    SERVER_BACKED_ARTIFACT_TYPES.has(requestedType) &&
    artifacts.length > 0
  ) {
    return requestedType;
  }
  let bestType: OpenArtifactTypeId | null = null;
  let bestTimestamp = "";
  for (const artifact of artifacts) {
    if (!SERVER_BACKED_ARTIFACT_TYPES.has(artifact.type)) continue;
    const timestamp = artifact.openedAt ?? artifact.updatedAt ?? artifact.createdAt;
    if (bestType === null || timestamp > bestTimestamp) {
      bestType = artifact.type;
      bestTimestamp = timestamp;
    }
  }
  return bestType;
}

const RunningTypeServers = Schema.Struct({
  servers: Schema.Array(
    Schema.Struct({
      state: Schema.String,
      url: Schema.optional(Schema.String),
    }),
  ),
});

function parseLoopbackPort(originOrUrl: string): number | null {
  const parsed = URL.parse(originOrUrl);
  if (
    !parsed ||
    parsed.protocol !== "http:" ||
    (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") ||
    !parsed.port
  ) {
    return null;
  }
  const port = Number(parsed.port);
  return Number.isInteger(port) && port >= 1 && port <= 65_535 ? port : null;
}

class ArtifactToolError extends Schema.TaggedError<ArtifactToolError>()("ArtifactToolError", {
  reason: Schema.Literals([
    "unavailable",
    "outside_thread",
    "outside_workspace",
    "invalid_folder",
    "folder_not_found",
    "folder_update_unsupported",
    "plan_mode_readonly",
    "template_not_allowed",
    "template_digest_changed",
    "template_uninstalled",
  ]),
  detail: Schema.optional(Schema.String),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message() {
    if (this.detail !== undefined && this.detail.length > 0) {
      return this.detail;
    }
    switch (this.reason) {
      case "outside_thread":
        return "This artifact is not accessible from the current workspace.";
      case "outside_workspace":
        return "The asset must be inside the conversation workspace.";
      case "invalid_folder":
        return "Invalid Space folder ID.";
      case "folder_not_found":
        return "The target Space folder could not be found.";
      case "folder_update_unsupported":
        return "folder_id can only be used when publishing a new artifact, not updating an existing artifact.";
      case "plan_mode_readonly":
        return "Space folders are read-only while the thread is in plan mode.";
      case "template_not_allowed":
        return "This template is not installed or is not allowed on this computer.";
      case "template_digest_changed":
        return "This template changed on this computer while the request was queued. Review the updated options before retrying.";
      case "template_uninstalled":
        return "This template was uninstalled before the artifact was created.";
      case "unavailable":
        return "Open Artifact is unavailable on this host.";
    }
  }
}

export interface OpenArtifactTemplatesBridge {
  readonly resolveInstalledTemplate: (typeId: string) => Effect.Effect<{
    readonly id: string;
    readonly uid: string;
    readonly version: string;
    readonly digest: string;
    readonly base: OpenArtifactTypeId;
  } | null>;
  readonly prepareSubmissionPublish: (input: {
    readonly threadId: ThreadId;
    readonly runId: RunId;
    readonly templateId?: string | undefined;
  }) => Effect.Effect<
    | { readonly kind: "none" }
    | {
        readonly kind: "attach";
        readonly submissionId: string;
        readonly existingArtifactId: typeof OpenArtifactId.Type | null;
      }
    | {
        readonly kind: "reject";
        readonly code: "template_digest_changed" | "template_uninstalled";
        readonly message: string;
      }
  >;
  readonly recordSubmissionArtifact: (input: {
    readonly submissionId: string;
    readonly artifactId: typeof OpenArtifactId.Type;
  }) => Effect.Effect<void>;
}

export class OpenArtifact extends Context.Service<
  OpenArtifact,
  {
    readonly call: (
      threadId: ThreadId,
      tool: ToolName,
      args: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<Readonly<Record<string, unknown>>, ArtifactToolError>;
    readonly openCard: (
      input: PreviewOpenInput & { readonly artifactItemId: TurnItemId },
    ) => Effect.Effect<PreviewSessionSnapshot, OpenArtifactUnavailableError>;
    readonly resolveCard: (
      input: PreviewResolveArtifactInput,
    ) => Effect.Effect<PreviewResolveArtifactResult, OpenArtifactUnavailableError>;
    readonly isLiveServicePort: (port: number) => Effect.Effect<boolean>;
    readonly listArtifacts: (
      input: OpenArtifactListInput,
      includePreview?: boolean,
    ) => Effect.Effect<OpenArtifactListResult, OpenArtifactLibraryError>;
    readonly createArtifact: (
      input: OpenArtifactCreateInput,
    ) => Effect.Effect<OpenArtifactSummary, OpenArtifactLibraryError>;
    readonly updateArtifact: (
      input: OpenArtifactUpdateInput,
    ) => Effect.Effect<OpenArtifactSummary, OpenArtifactLibraryError>;
    readonly deleteArtifact: (
      input: OpenArtifactDeleteInput,
    ) => Effect.Effect<OpenArtifactDeleteResult, OpenArtifactLibraryError>;
    readonly restoreArtifact: (
      input: OpenArtifactRestoreInput,
    ) => Effect.Effect<OpenArtifactSummary, OpenArtifactLibraryError>;
    readonly openArtifact: (
      input: OpenArtifactOpenInput,
      callerSessionId?: string,
    ) => Effect.Effect<OpenArtifactOpenResult, OpenArtifactLibraryError>;
    readonly activateArtifact: (
      input: OpenArtifactActivateInput,
    ) => Effect.Effect<Record<string, never>>;
    readonly setToolbar: (
      input: OpenArtifactSetToolbarInput,
      callerSessionId?: string,
    ) => Effect.Effect<Record<string, never>, OpenArtifactLibraryError>;
    readonly resolveChat: (
      input: OpenArtifactResolveChatInput,
      callerSessionId?: string,
    ) => Effect.Effect<OpenArtifactResolveChatResult, OpenArtifactLibraryError>;
    readonly getThumbnail: (id: typeof OpenArtifactId.Type) => Effect.Effect<Thumbnail | undefined>;
    readonly inspectArtifact: (
      id: typeof OpenArtifactId.Type,
    ) => Effect.Effect<SpaceDesignSystemInfo | null, OpenArtifactLibraryError>;
    readonly isArtifactAuthorizedForThread: (input: {
      readonly threadId: ThreadId;
      readonly artifactId: typeof OpenArtifactId.Type;
      readonly allowPersonalSpaceDraft?: boolean | undefined;
      readonly requireDesignSystem?: boolean | undefined;
    }) => Effect.Effect<boolean>;
    readonly isDesignSystemInfoAuthorizedForThread: (
      threadId: ThreadId,
      info: SpaceDesignSystemInfo,
    ) => Effect.Effect<boolean>;
    readonly listAuthorizedArtifactsForThread: (
      threadId: ThreadId,
    ) => Effect.Effect<ReadonlyArray<OpenArtifactSummary>, OpenArtifactLibraryError>;
    readonly listReadablePersonalDraftDesignSystems: () => Effect.Effect<
      ReadonlyArray<{
        readonly id: typeof OpenArtifactId.Type;
        readonly title: string;
      }>,
      OpenArtifactLibraryError
    >;
    readonly subscribeLibrary: (sessionId?: string) => Stream.Stream<OpenArtifactChanged>;
    readonly notifyLibrary: (id?: typeof OpenArtifactId.Type) => Effect.Effect<void>;
    readonly notifyTemplates: () => Effect.Effect<void>;
    readonly daemonConnection: () => Effect.Effect<
      { readonly origin: string; readonly token: string; readonly home: string },
      OpenArtifactLibraryError
    >;
    readonly registerTemplatesBridge: (
      bridge: OpenArtifactTemplatesBridge | null,
    ) => Effect.Effect<void>;
  }
>()("bottega/openArtifact/Adapter/OpenArtifact") {}

const unavailable = (cause: unknown) => new ArtifactToolError({ reason: "unavailable", cause });
const outsideThread = () => new ArtifactToolError({ reason: "outside_thread" });
type AttachedSession = {
  readonly session: ThreadId;
  readonly projectId: ProjectId;
  readonly workspace: string;
  readonly key: string;
};

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const http = yield* HttpClient.HttpClient;
  const events = yield* EventSink.EventSinkV2;
  const applicationEvents = Option.getOrUndefined(
    yield* Effect.serviceOption(OrchestrationEventStore.OrchestrationEventStore),
  );
  const projects = yield* ProjectStore.ProjectStoreV2;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const preview = yield* PreviewManager.PreviewManager;
  const signer = Option.getOrUndefined(yield* Effect.serviceOption(AssetSigner.AssetSigner));
  const settingsService = Option.getOrUndefined(yield* Effect.serviceOption(ServerSettingsService));
  const providerRegistry = Option.getOrUndefined(yield* Effect.serviceOption(ProviderRegistry));
  const spaceFolders = Option.getOrUndefined(yield* Effect.serviceOption(SpaceFolderService));
  const authorization = yield* FeedbackAuthorization;
  const sessions = Option.getOrUndefined(yield* Effect.serviceOption(SessionStore));
  const requiresFeedbackApproval = Effect.fnUntraced(function* (sessionId: string | null) {
    if (!sessions || !sessionId || sessionId === "local") return false;
    const active = yield* sessions.listActive().pipe(Effect.orElseSucceed(() => []));
    const session = active.find((s) => s.sessionId === sessionId);
    return !session || session.client.os?.toLowerCase() === "ios";
  });
  const home = NodePath.join(config.baseDir, "open-artifact");
  const spaceArtifactsDir = NodePath.join(config.baseDir, "space-artifacts");
  const pendingDesignOptions = yield* makePendingDesignOptionsStore(
    NodePath.join(home, "pending-design-options.json"),
  );
  const host = yield* ThreadArtifacts.make(
    pendingDesignOptions,
    (threadId, designSystemId) =>
      isArtifactAuthorizedForThread({
        threadId,
        artifactId: designSystemId,
        allowPersonalSpaceDraft: true,
        requireDesignSystem: true,
      }),
    providerRegistry?.getProviders,
  );
  const libraryChanges = yield* PubSub.sliding<{
    readonly scope: "broadcast" | "session";
    readonly event: OpenArtifactChanged;
    readonly targetSessionId?: string | null | undefined;
  }>(128);
  const publishChange = (event: OpenArtifactChanged, targetSessionId: string | null) => {
    // Session-scoped interaction events must never broadcast when no initiating session exists.
    if (!targetSessionId) return;
    PubSub.publishUnsafe(libraryChanges, {
      scope: "session",
      event: {
        eventId: NodeCrypto.randomUUID(),
        ...event,
      },
      targetSessionId,
    });
  };
  const notifyLibrary = (id?: typeof OpenArtifactId.Type) =>
    PubSub.publishUnsafe(libraryChanges, {
      scope: "broadcast",
      event: {
        eventId: NodeCrypto.randomUUID(),
        ...(id === undefined ? {} : { id }),
        reason: "library",
      },
    });
  const notifyTemplatesChange = () =>
    PubSub.publishUnsafe(libraryChanges, {
      scope: "broadcast",
      event: {
        eventId: NodeCrypto.randomUUID(),
        reason: "templates",
      },
    });
  let templatesBridge: OpenArtifactTemplatesBridge | null = null;
  const attachGate = yield* Semaphore.make(1);
  const projectRootsSyncGate = yield* Semaphore.make(1);
  let projectMutationCount = 0;
  const syncProjectRootsToHarness = (harness: {
    readonly call: (
      method: string,
      params: Record<string, unknown>,
      signal?: AbortSignal,
    ) => Promise<unknown>;
    readonly alive: () => boolean;
  }) =>
    projectRootsSyncGate.withPermit(
      Effect.gen(function* () {
        const failClosed = () =>
          Effect.tryPromise({
            try: () =>
              harness.call(
                "bottega.projectRoots",
                { projectRoots: null },
                AbortSignal.timeout(1_000),
              ),
            catch: () => undefined,
          }).pipe(
            Effect.as("invalidated" as const),
            Effect.orElseSucceed(() => "failed" as const),
          );
        for (let attempt = 0; attempt < 8; attempt += 1) {
          if (!harness.alive()) return "synced" as const;
          const observedBeforeList = projectMutationCount;
          const projectRoots = yield* projects.list().pipe(
            Effect.map((list) => list.map((project) => project.workspaceRoot)),
            Effect.orElseSucceed(() => null),
          );
          const synced = yield* Effect.tryPromise({
            try: (signal) => harness.call("bottega.projectRoots", { projectRoots }, signal),
            catch: () => undefined,
          }).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false),
          );
          if (!synced) {
            return yield* failClosed();
          }
          if (projectMutationCount === observedBeforeList) {
            return "synced" as const;
          }
        }
        return yield* failClosed();
      }),
    );
  const artifactMutationLocks = new Map<string, Semaphore.Semaphore>();
  const withArtifactLock = <A, E, R>(
    artifactId: typeof OpenArtifactId.Type,
    effect: Effect.Effect<A, E, R>,
  ) =>
    Effect.suspend(() => {
      let lock = artifactMutationLocks.get(artifactId);
      if (!lock) {
        lock = Semaphore.makeUnsafe(1);
        artifactMutationLocks.set(artifactId, lock);
      }
      return lock.withPermit(effect);
    });
  const adapterScope = yield* Effect.scope;
  const run = Effect.runPromiseWith(yield* Effect.context());

  async function connect() {
    const daemon = await startDaemon(home, authorization.daemonEnv);
    try {
      const harness = await connectHarness(daemon, (method, params, signal) => {
        switch (method) {
          case "host.open":
            return run(
              host
                .onOpen(daemon.origin, params, (threadId, id, type) =>
                  verifyCard(daemon.origin, threadId, id, type),
                )
                .pipe(
                  Effect.tap((result) =>
                    result.opened ? Effect.sync(() => notifyLibrary()) : Effect.void,
                  ),
                ),
              { signal },
            );
          case "wake.deliver":
            return run(host.deliver(params), { signal });
          default:
            return Promise.reject(new Error("Unknown Open Artifact callback."));
        }
      });
      try {
        const listed = decodeToolList(await harness.call("tools.list", {}));
        const tools = new Set(listed.tools.map(({ name }) => name));
        const sessions = new Map<ThreadId, AttachedSession>();
        const initialSync = await run(syncProjectRootsToHarness(harness));
        if (initialSync !== "synced") {
          throw new Error("Could not synchronize project boundaries with Open Artifact daemon.");
        }
        return {
          daemon,
          harness,
          tools,
          sessions,
          warmedUntil: new Map<OpenArtifactTypeId, number>(),
          warmingTypes: new Set<OpenArtifactTypeId>(),
          async close() {
            const signal = AbortSignal.timeout(1_000);
            await Promise.allSettled(
              [...sessions.values()].map(({ session, workspace }) =>
                harness.call("session.detach", { session, workspace }, signal),
              ),
            );
            harness.close();
            await daemon.close();
          },
        };
      } catch (error) {
        harness.close();
        throw error;
      }
    } catch (error) {
      await daemon.close();
      throw error;
    }
  }

  type Connection = Awaited<ReturnType<typeof connect>>;
  const connection = yield* SynchronizedRef.make<Connection | undefined>(undefined);
  yield* Effect.addFinalizer(() =>
    SynchronizedRef.get(connection).pipe(
      Effect.flatMap((current) => Effect.promise(() => current?.close() ?? Promise.resolve())),
    ),
  );

  const getConnection = Effect.fn("OpenArtifact.getConnection")(() =>
    SynchronizedRef.modifyEffect(connection, (previous) => {
      if (previous?.daemon.alive() && previous.harness.alive())
        return Effect.succeed([previous, previous] as const);
      return Effect.tryPromise({
        try: async () => {
          await previous?.close();
          const current = await connect();
          return [current, current] as const;
        },
        catch: unavailable,
      });
    }).pipe(Effect.uninterruptible),
  );

  const attach = Effect.fn("OpenArtifact.attach")(function* (
    current: Connection,
    threadId: ThreadId,
  ) {
    const thread = yield* threads.getThreadShell(threadId).pipe(Effect.mapError(unavailable));
    if (!thread || thread.archivedAt !== null || thread.deletedAt !== null)
      return yield* outsideThread();
    const workspace =
      thread.worktreePath ??
      (yield* projects.get(thread.projectId).pipe(
        Effect.map(Option.getOrUndefined),
        Effect.map((project) => project?.workspaceRoot),
        Effect.mapError(unavailable),
      ));
    if (workspace === undefined) return yield* outsideThread();
    const existing = current.sessions.get(threadId);
    if (existing?.workspace === workspace && existing.projectId === thread.projectId) {
      return existing;
    }
    const { key } = yield* Effect.tryPromise({
      try: (signal) =>
        current.harness
          .call(
            "session.attach",
            {
              session: threadId,
              workspace,
              title: thread.title,
            },
            signal,
          )
          .then(decodeAttach),
      catch: unavailable,
    });
    const attached = { session: threadId, projectId: thread.projectId, workspace, key };
    current.sessions.set(threadId, attached);
    return attached;
  }, attachGate.withPermit);

  const detach = Effect.fn("OpenArtifact.detach")(function* (threadId: ThreadId) {
    const current = yield* SynchronizedRef.get(connection);
    const caller = current?.sessions.get(threadId);
    if (!current || !caller) return;
    current.sessions.delete(threadId);
    yield* Effect.tryPromise({
      try: (signal) =>
        current.harness.call(
          "session.detach",
          { session: caller.session, workspace: caller.workspace },
          signal,
        ),
      catch: unavailable,
    });
  }, attachGate.withPermit);

  const callDaemon = Effect.fn("OpenArtifact.callDaemon")(function* (
    current: Connection,
    caller: AttachedSession,
    tool: ToolName,
    args: Readonly<Record<string, unknown>>,
  ) {
    const { session, workspace } = caller;
    const projectRoots = yield* projects.list().pipe(
      Effect.map((list) => list.map((project) => project.workspaceRoot)),
      Effect.mapError(unavailable),
    );
    return yield* Effect.tryPromise({
      try: (signal) =>
        current.harness
          .call(
            "tools.call",
            {
              name: tool,
              arguments: args,
              caller: { session, workspace },
              bottegaProjectRoots: projectRoots,
            },
            signal,
          )
          .then(decodeToolResult),
      catch: unavailable,
    });
  });

  const call: OpenArtifact["Service"]["call"] = Effect.fn("OpenArtifact.call")(
    function* (threadId, tool, args) {
      const current = yield* getConnection();
      if (!current.tools.has(tool)) return yield* unavailable("Missing daemon tool.");
      const caller = yield* attach(current, threadId);
      const action = typeof args.action === "string" ? args.action : "";
      let requestedFolderId: SpaceFolderId | undefined;
      if (tool === "Artifact" && (action === "publish" || action === "quickstart")) {
        if ("folder_id" in args) {
          const rawFolderId = args.folder_id;
          const { folder_id: _stripped, ...restArgs } = args;
          args = restArgs;
          if (rawFolderId !== undefined && rawFolderId !== null) {
            const decoded = decodeSpaceFolderId(rawFolderId);
            if (Option.isNone(decoded)) {
              return yield* new ArtifactToolError({ reason: "invalid_folder" });
            }
            requestedFolderId = decoded.value;
          }
        }
        if (action === "publish" && requestedFolderId !== undefined) {
          if (args.url !== undefined) {
            return yield* new ArtifactToolError({ reason: "folder_update_unsupported" });
          }
          const callerThread = yield* threads
            .getThreadShell(threadId)
            .pipe(Effect.mapError(unavailable));
          if (
            !callerThread ||
            callerThread.archivedAt !== null ||
            callerThread.deletedAt !== null
          ) {
            return yield* outsideThread();
          }
          if (callerThread.interactionMode === "plan") {
            return yield* new ArtifactToolError({ reason: "plan_mode_readonly" });
          }
          if (!spaceFolders) {
            return yield* unavailable("Space folders are unavailable on this host.");
          }
          const targetFolder = yield* spaceFolders
            .getFolder(requestedFolderId)
            .pipe(Effect.mapError(unavailable));
          if (targetFolder === null || targetFolder.projectId !== caller.projectId) {
            return yield* new ArtifactToolError({ reason: "folder_not_found" });
          }
        }
      }
      const quickstartTypeUrl =
        tool === "Artifact" && action === "quickstart"
          ? typeof args.type_url === "string"
            ? args.type_url
            : typeof args.type === "string"
              ? args.type
              : undefined
          : undefined;
      if (
        tool === "Artifact" &&
        args.action === "quickstart" &&
        typeof args.type_url === "string"
      ) {
        args = { ...args, type: args.type_url };
      }
      // Validate template type_url dynamically against installed compatible templates and
      // attach active submission dedup/digest guards on initial publish.
      let activeSubmissionId: string | undefined;
      if (
        tool === "Artifact" &&
        (action === "quickstart" || (action === "publish" && args.url === undefined))
      ) {
        const rawTypeUrl = typeof args.type_url === "string" ? args.type_url : undefined;
        const parsedTypeMatch = rawTypeUrl
          ? /^open-artifacts?:\/\/type\/([a-z0-9][a-z0-9-]{0,63})$/.exec(rawTypeUrl)
          : null;
        const requestedTypeId = parsedTypeMatch?.[1];
        if (requestedTypeId !== undefined && !isOpenArtifactTypeId(requestedTypeId)) {
          const verifiedTemplate =
            templatesBridge === null
              ? null
              : yield* templatesBridge.resolveInstalledTemplate(requestedTypeId);
          if (verifiedTemplate === null) {
            return yield* new ArtifactToolError({
              reason: "template_not_allowed",
              detail: `Template "${requestedTypeId}" is not installed or failed Bottega's pure-template check.`,
            });
          }
        }
        if (action === "publish" && args.url === undefined && templatesBridge !== null) {
          const callerShell = yield* threads
            .getThreadShell(threadId)
            .pipe(Effect.orElseSucceed(() => null));
          const activeRunId = callerShell?.activeRunId ?? null;
          if (activeRunId !== null) {
            const prep = yield* templatesBridge.prepareSubmissionPublish({
              threadId,
              runId: activeRunId,
              ...(requestedTypeId !== undefined && !isOpenArtifactTypeId(requestedTypeId)
                ? { templateId: requestedTypeId }
                : {}),
            });
            if (prep.kind === "reject") {
              return yield* new ArtifactToolError({
                reason: prep.code,
                detail: prep.message,
              });
            }
            if (prep.kind === "attach") {
              activeSubmissionId = prep.submissionId;
              args = { ...args, bottegaSubmissionId: prep.submissionId };
            }
          }
        }
      }
      const isReadOnlyArtifactCall =
        (tool === "Artifact" && action === "read") ||
        (tool === "ArtifactData" && (action === "get" || action === "list" || action === "query"));
      if (typeof args.url === "string") {
        const id = ThreadArtifacts.artifactId(args.url);
        if (!id) return yield* outsideThread();
        // A tool read would mark the artifact as seen before its conversation is verified.
        yield* verifyCard(current.daemon.origin, threadId, id, undefined, {
          allowPersonalSpaceDraftDesignSystem: isReadOnlyArtifactCall,
        }).pipe(Effect.mapError(outsideThread));
      }
      const isWithinWorkspace = (workspace: string, candidate: string) => {
        const relative = NodePath.relative(workspace, candidate);
        return !(
          relative === ".." ||
          relative.startsWith(".." + NodePath.sep) ||
          NodePath.isAbsolute(relative)
        );
      };
      const resolveWorkspaceInputPath = Effect.fn("OpenArtifact.resolveWorkspaceInputPath")(
        function* (rawPath: unknown) {
          if (typeof rawPath !== "string" || !NodePath.isAbsolute(rawPath)) {
            return yield* new ArtifactToolError({ reason: "outside_workspace" });
          }
          const [workspace, target] = yield* Effect.tryPromise({
            try: () => Promise.all([NodeFSP.realpath(caller.workspace), NodeFSP.realpath(rawPath)]),
            catch: () => new ArtifactToolError({ reason: "outside_workspace" }),
          });
          if (!isWithinWorkspace(workspace, target)) {
            return yield* new ArtifactToolError({ reason: "outside_workspace" });
          }
          return target;
        },
      );
      const resolveWorkspaceOutputPath = Effect.fn("OpenArtifact.resolveWorkspaceOutputPath")(
        function* (rawPath: unknown) {
          if (typeof rawPath !== "string" || !NodePath.isAbsolute(rawPath)) {
            return yield* new ArtifactToolError({ reason: "outside_workspace" });
          }
          const resolved = yield* Effect.tryPromise({
            try: async () => {
              const workspace = await NodeFSP.realpath(caller.workspace);
              const normalized = NodePath.resolve(rawPath);
              try {
                const stat = await NodeFSP.lstat(normalized);
                if (stat.isSymbolicLink() || stat.isDirectory()) return null;
                const target = await NodeFSP.realpath(normalized);
                return isWithinWorkspace(workspace, target) ? target : null;
              } catch (error) {
                if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") return null;
              }
              const trailingSegments: string[] = [];
              let cursor = normalized;
              while (true) {
                const parent = NodePath.dirname(cursor);
                if (parent === cursor) return null;
                trailingSegments.unshift(NodePath.basename(cursor));
                cursor = parent;
                try {
                  const realAncestor = await NodeFSP.realpath(cursor);
                  if (!isWithinWorkspace(workspace, realAncestor)) return null;
                  const finalTarget = NodePath.join(realAncestor, ...trailingSegments);
                  return isWithinWorkspace(workspace, finalTarget) ? finalTarget : null;
                } catch (error) {
                  if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") return null;
                }
              }
            },
            catch: () => new ArtifactToolError({ reason: "outside_workspace" }),
          });
          if (resolved === null) {
            return yield* new ArtifactToolError({ reason: "outside_workspace" });
          }
          return resolved;
        },
      );
      if (tool === "Artifact" && args.action === "call" && args.name === "upload") {
        const uploadArgs =
          args.args &&
          typeof args.args === "object" &&
          !Array.isArray(args.args) &&
          "file" in args.args
            ? (args.args as Record<string, unknown>)
            : undefined;
        const target = yield* resolveWorkspaceInputPath(uploadArgs?.file);
        args = { ...args, args: { ...uploadArgs, file: target } };
      }
      if (tool === "Artifact" && args.action === "call" && args.name === "read-captions") {
        const captionArgs =
          args.args && typeof args.args === "object" && !Array.isArray(args.args)
            ? { ...(args.args as Record<string, unknown>) }
            : null;
        if (captionArgs !== null) {
          if (captionArgs.file !== undefined) {
            captionArgs.file = yield* resolveWorkspaceInputPath(captionArgs.file);
          }
          if (captionArgs.meta !== undefined) {
            captionArgs.meta = yield* resolveWorkspaceInputPath(captionArgs.meta);
          }
          if (captionArgs.out !== undefined) {
            const callerThread = yield* threads
              .getThreadShell(threadId)
              .pipe(Effect.mapError(unavailable));
            if (
              !callerThread ||
              callerThread.archivedAt !== null ||
              callerThread.deletedAt !== null
            ) {
              return yield* outsideThread();
            }
            if (callerThread.interactionMode === "plan") {
              return yield* new ArtifactToolError({ reason: "plan_mode_readonly" });
            }
            captionArgs.out = yield* resolveWorkspaceOutputPath(captionArgs.out);
          }
          args = { ...args, args: captionArgs };
        }
      }
      if (tool === "Artifact" && args.action === "call" && args.name === "coverage") {
        const coverageArgs =
          args.args && typeof args.args === "object" && !Array.isArray(args.args)
            ? { ...(args.args as Record<string, unknown>) }
            : null;
        if (coverageArgs === null || coverageArgs.source === undefined) {
          return yield* new ArtifactToolError({ reason: "outside_workspace" });
        }
        coverageArgs.source = yield* resolveWorkspaceInputPath(coverageArgs.source);
        args = { ...args, args: coverageArgs };
      }
      const isMutating =
        (tool === "Artifact" &&
          (action === "" ||
            action === "publish" ||
            action === "delete" ||
            action === "import" ||
            action === "call")) ||
        (tool === "ArtifactData" && action !== "get" && action !== "list" && action !== "query") ||
        (tool === "ArtifactComments" && action !== "read");
      const targetArtifactId =
        typeof args.url === "string" ? ThreadArtifacts.artifactId(args.url) : undefined;
      // Serialize mutating agent tool calls on a specific artifact with Space mutations (rename/delete/resolveChat).
      let result =
        isMutating && targetArtifactId !== undefined
          ? yield* withArtifactLock(targetArtifactId, callDaemon(current, caller, tool, args))
          : yield* callDaemon(current, caller, tool, args);
      const isSuccessResult =
        typeof result === "object" && result !== null && !("error" in result && result.error);
      // Invalidate Space's catalog when an agent mutates an artifact even with open: "never".
      if (isMutating && isSuccessResult) {
        const resultUrl =
          "url" in result && typeof result.url === "string"
            ? result.url
            : typeof args.url === "string"
              ? args.url
              : undefined;
        const workedId = resultUrl ? ThreadArtifacts.artifactId(resultUrl) : targetArtifactId;
        if (
          tool === "Artifact" &&
          action === "publish" &&
          activeSubmissionId !== undefined &&
          workedId !== undefined &&
          templatesBridge !== null
        ) {
          yield* templatesBridge.recordSubmissionArtifact({
            submissionId: activeSubmissionId,
            artifactId: workedId,
          });
        }
        if (
          tool === "Artifact" &&
          action === "publish" &&
          requestedFolderId !== undefined &&
          workedId !== undefined &&
          spaceFolders !== undefined
        ) {
          const placement = yield* spaceFolders
            .moveItems({
              items: [{ kind: "artifact", artifactId: workedId }],
              folderId: requestedFolderId,
            })
            .pipe(
              Effect.as({ ok: true as const }),
              Effect.catch((error) =>
                Effect.logWarning(
                  "Artifact was published, but assigning it to the target Space folder failed; leaving it unfiled.",
                  {
                    artifactId: workedId,
                    folderId: requestedFolderId,
                    code: error.code,
                    message: error.message,
                  },
                ).pipe(Effect.as({ ok: false as const, message: error.message })),
              ),
            );
          result = placement.ok
            ? { ...result, folder_id: requestedFolderId }
            : {
                ...result,
                folder_assignment_warning: `Artifact was created, but could not be placed in folder ${requestedFolderId}: ${placement.message}`,
              };
        }
        notifyLibrary(workedId);
      }
      if (
        tool === "Artifact" &&
        action === "quickstart" &&
        isSuccessResult &&
        quickstartTypeUrl !== undefined &&
        DESIGN_SYSTEM_QUICKSTART_TYPES.has(quickstartTypeUrl) &&
        requestedFolderId !== undefined &&
        spaceFolders !== undefined
      ) {
        const resolvedDefault = yield* spaceFolders
          .resolveDefaultDesignSystemDetailed({
            folderId: requestedFolderId,
            expectedProjectId: caller.projectId,
            isAllowed: (info) => isDesignSystemInfoAuthorizedForThread(threadId, info),
          })
          .pipe(Effect.orElseSucceed(() => null));
        if (resolvedDefault !== null) {
          result = {
            ...result,
            default_design_system: {
              artifact_id: resolvedDefault.artifactId,
              url: `open-artifact://artifact/${resolvedDefault.artifactId}`,
              title: resolvedDefault.title,
              source: resolvedDefault.source,
              source_folder_id: resolvedDefault.sourceFolderId,
            },
          };
        }
      }
      if (tool === "Artifact" && isSuccessResult) {
        if (action === "list" && "artifacts" in result && Array.isArray(result.artifacts)) {
          return {
            ...result,
            artifacts: result.artifacts.map((entry: unknown) =>
              Predicate.isObject(entry) ? withArtifactLink(entry) : entry,
            ),
          };
        }
        if (action !== "call") return withArtifactLink(result, targetArtifactId);
      }
      return result;
    },
  );

  const resolveThreadWorkspace = Effect.fn("OpenArtifact.resolveThreadWorkspace")(function* (
    threadId: ThreadId,
  ) {
    const thread = yield* threads.getThreadShell(threadId).pipe(Effect.orElseSucceed(() => null));
    if (!thread || thread.deletedAt !== null) return null;
    if (thread.worktreePath !== null) return thread.worktreePath;
    return yield* projects.get(thread.projectId).pipe(
      Effect.map(Option.getOrUndefined),
      Effect.map((project) => project?.workspaceRoot ?? null),
      Effect.orElseSucceed(() => null),
    );
  });

  const verifyCard = Effect.fn("OpenArtifact.verifyCard")(
    function* (
      origin: string,
      threadId: ThreadId,
      id: typeof OpenArtifactId.Type,
      expectedType?: OpenArtifactTypeId,
      options?: { readonly allowPersonalSpaceDraftDesignSystem?: boolean },
    ) {
      const url = new URL("/api/open-artifact.artifact", origin);
      url.searchParams.set("id", id);
      const record = yield* http
        .get(url)
        .pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(ArtifactRecord)),
        );
      if (record.id !== id || (expectedType !== undefined && record.type !== expectedType))
        return yield* new OpenArtifactUnavailableError();
      if (record.owner && record.owner.harness !== "bottega")
        return yield* new OpenArtifactUnavailableError();
      if (record.owner?.harness === "bottega" && record.owner.session === threadId) {
        return record.type;
      }
      if (!record.root) return yield* new OpenArtifactUnavailableError();
      const threadWorkspace = yield* resolveThreadWorkspace(threadId);
      if (!threadWorkspace) return yield* new OpenArtifactUnavailableError();
      const projectList = yield* projects.list();
      const authorized = yield* Effect.promise(() =>
        isArtifactPathAuthorized({
          artifactRoot: record.root!,
          artifactOwnerWorkspace: record.owner?.workspace,
          artifactBoundaryWorkspace: record.bottegaBoundaryWorkspace,
          threadWorkspace,
          allProjectRoots: projectList.map((project) => project.workspaceRoot),
          spaceArtifactsDir,
        }),
      );
      if (authorized) return record.type;
      if (
        options?.allowPersonalSpaceDraftDesignSystem === true &&
        record.type === "design-system" &&
        record.owner == null
      ) {
        const isPersonalDraft = yield* Effect.promise(() =>
          isPersonalSpaceDraftPath({
            artifactRoot: record.root!,
            spaceArtifactsDir,
          }),
        );
        if (isPersonalDraft) return record.type;
      }
      return yield* new OpenArtifactUnavailableError();
    },
    (effect) =>
      effect.pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.timeout("5 seconds"),
        Effect.tapError((cause) => Effect.logDebug("Artifact card verification failed", { cause })),
        Effect.mapError(() => new OpenArtifactUnavailableError()),
      ),
  );

  // A phone reconnecting after a desktop open gets the same hint as a live subscriber.
  let desktop: NonNullable<OpenArtifactListResult["mobilePreview"]>["desktop"];
  const recordDesktopOpen = Effect.fn("OpenArtifact.recordDesktopOpen")(function* (
    id: typeof OpenArtifactId.Type,
  ) {
    desktop = { id, openedAt: DateTime.formatIso(yield* DateTime.now) };
  });

  const openCard: OpenArtifact["Service"]["openCard"] = Effect.fn("OpenArtifact.openCard")(
    function* (input) {
      const current = yield* getConnection();
      const origin = current.daemon.origin;
      let verifiedId: typeof OpenArtifactId.Type | undefined;
      const preview = yield* host.openCard(origin, input, (sourceThreadId, artifactId, type) => {
        verifiedId = artifactId;
        return verifyCard(origin, sourceThreadId, artifactId, type);
      });
      yield* attach(current, input.artifactThreadId ?? input.threadId).pipe(Effect.ignore);
      if (input.fromDesktop && verifiedId) {
        yield* recordDesktopOpen(verifiedId);
        notifyLibrary(verifiedId);
      }
      return preview;
    },
    (effect) =>
      effect.pipe(
        Effect.tapError((cause) => Effect.logDebug("Artifact card open failed", { cause })),
        Effect.mapError(() => new OpenArtifactUnavailableError()),
      ),
  );

  const warmLocalhostShell = (resolvedUrl: string) =>
    Effect.suspend(() => {
      const parsed = URL.parse(resolvedUrl);
      if (!parsed || !parsed.pathname.startsWith("/a/")) return Effect.void;
      const id = parsed.pathname.slice("/a/".length);
      if (!id) return Effect.void;
      const bootUrl = new URL(
        "/api/open-artifact.artifacts.boot",
        `http://localhost:${parsed.port}`,
      );
      bootUrl.searchParams.set("id", id);
      return http
        .get(bootUrl)
        .pipe(
          Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
          Effect.timeout("10 seconds"),
          Effect.asVoid,
        );
    }).pipe(Effect.ignore, Effect.forkIn(adapterScope), Effect.asVoid);

  const resolveCard: OpenArtifact["Service"]["resolveCard"] = Effect.fn("OpenArtifact.resolveCard")(
    function* (input) {
      const current = yield* getConnection();
      const origin = current.daemon.origin;
      const resolved = yield* host.resolveCard(origin, input, (sourceThreadId, artifactId, type) =>
        verifyCard(origin, sourceThreadId, artifactId, type),
      );
      yield* attach(current, input.artifactThreadId ?? input.threadId).pipe(Effect.ignore);
      yield* warmLocalhostShell(resolved.url);
      return resolved;
    },
    (effect) =>
      effect.pipe(
        Effect.tapError((cause) => Effect.logDebug("Artifact card resolve failed", { cause })),
        Effect.mapError(() => new OpenArtifactUnavailableError()),
      ),
  );

  const isLiveServicePort: OpenArtifact["Service"]["isLiveServicePort"] = Effect.fnUntraced(
    function* (port) {
      if (!Number.isInteger(port) || port < 1 || port > 65_535) return false;
      const current = yield* SynchronizedRef.get(connection);
      if (!current || !current.daemon.alive()) return false;
      if (parseLoopbackPort(current.daemon.origin) === port) return true;
      const url = new URL("/api/open-artifact.types.servers", current.daemon.origin);
      const response = yield* http
        .get(url)
        .pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap(HttpClientResponse.schemaBodyJson(RunningTypeServers)),
          Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
          Effect.timeout("500 millis"),
        );
      if (!current.daemon.alive()) return false;
      return response.servers.some(
        (server) =>
          server.state === "running" &&
          server.url !== undefined &&
          parseLoopbackPort(server.url) === port,
      );
    },
    Effect.orElseSucceed(() => false),
  );

  // Capture the application event cursor BEFORE initial daemon connection / project snapshot so
  // any project created or removed while connecting is replayed into syncDaemonProjectRoots (F3).
  const initialApplicationSequence =
    applicationEvents !== undefined
      ? yield* applicationEvents.latestApplicationSequence.pipe(Effect.orElseSucceed(() => 0))
      : undefined;
  yield* getConnection().pipe(
    Effect.catch(() => Effect.logWarning("Open Artifact could not start")),
  );
  const lifecycle = new Set([
    "thread.created",
    "thread.archived",
    "thread.deleted",
    "thread.unarchived",
    "thread.settled",
    "thread.unsettled",
    "thread.metadata-updated",
  ]);
  const dropStaleConnection = (stale: Connection) =>
    SynchronizedRef.modifyEffect(connection, (previous) =>
      previous === stale
        ? Effect.promise(() => stale.close()).pipe(
            Effect.ignore,
            Effect.as([undefined, undefined] as const),
          )
        : Effect.succeed([undefined, previous] as const),
    );
  const syncDaemonProjectRoots = Effect.fn("OpenArtifact.syncDaemonProjectRoots")(function* () {
    const current = yield* SynchronizedRef.get(connection);
    if (!current?.harness.alive()) return;
    const outcome = yield* syncProjectRootsToHarness(current.harness);
    if (outcome === "failed") {
      yield* dropStaleConnection(current);
    }
  });
  const invalidateDaemonProjectRoots = Effect.fn("OpenArtifact.invalidateDaemonProjectRoots")(
    function* () {
      const current = yield* SynchronizedRef.get(connection);
      if (!current?.harness.alive()) return;
      const invalidated = yield* projectRootsSyncGate.withPermit(
        Effect.tryPromise({
          try: () =>
            current.harness.call(
              "bottega.projectRoots",
              { projectRoots: null },
              AbortSignal.timeout(1_000),
            ),
          catch: () => undefined,
        }).pipe(
          Effect.as(true),
          Effect.orElseSucceed(() => false),
        ),
      );
      if (!invalidated) {
        yield* dropStaleConnection(current);
      }
    },
  );
  const reconcileArtifactsForThread = Effect.fn("OpenArtifact.reconcileArtifactsForThread")(
    function* (threadId: ThreadId) {
      if (spaceFolders === undefined) return;
      const snapshot = yield* spaceFolders.list();
      const filedArtifactIds = snapshot.memberships
        .filter((membership) => membership.kind === "artifact")
        .map((membership) => membership.itemKey);
      if (filedArtifactIds.length === 0) return;
      const current = yield* SynchronizedRef.get(connection);
      if (!current?.daemon.alive()) return;
      const [shell, { artifacts }, projectList] = yield* Effect.all([
        threads.getThreadShell(threadId),
        daemonRequestJson(
          http,
          current.daemon.origin,
          current.daemon.token,
          "artifacts",
          DaemonArtifactListResponse,
          { method: "GET" },
        ),
        projects.list(),
      ]);
      if (shell === null || shell.deletedAt !== null) return;
      const filedSet = new Set(filedArtifactIds);
      const ownedFiled = artifacts.filter(
        (view) =>
          filedSet.has(view.id) &&
          view.owner?.harness === "bottega" &&
          view.owner.session === threadId,
      );
      if (ownedFiled.length === 0) return;
      yield* Effect.forEach(
        ownedFiled,
        (view) =>
          Effect.gen(function* () {
            const info = yield* toSpaceDesignSystemInfo(view, projectList);
            if (info === null) return;
            yield* spaceFolders.reconcileArtifactProject({
              artifactId: info.id,
              projectId: info.projectId,
            });
          }),
        { concurrency: 4, discard: true },
      );
    },
    Effect.ignoreCause({ log: true }),
  );
  yield* events
    .stream({ afterSequence: yield* events.latestSequence().pipe(Effect.orElseSucceed(() => 0)) })
    .pipe(
      Stream.filter(({ event }) => lifecycle.has(event.type)),
      Stream.runForEach(({ event }) => {
        if (event.type === "thread.archived" || event.type === "thread.deleted") {
          return detach(event.threadId).pipe(
            Effect.ignore,
            Effect.tap(() => Effect.sync(() => notifyLibrary())),
          );
        }
        if (event.type === "thread.settled" || event.type === "thread.unsettled") {
          return Effect.sync(() => notifyLibrary());
        }
        if (event.type === "thread.metadata-updated") {
          return reconcileArtifactsForThread(event.threadId).pipe(
            Effect.tap(() =>
              SynchronizedRef.get(connection).pipe(
                Effect.flatMap((current) =>
                  current?.harness.alive() && current.sessions.has(event.threadId)
                    ? attach(current, event.threadId).pipe(Effect.ignore)
                    : Effect.void,
                ),
              ),
            ),
            Effect.tap(() => Effect.sync(() => notifyLibrary())),
          );
        }
        return SynchronizedRef.get(connection).pipe(
          Effect.flatMap((current) =>
            current?.harness.alive() ? attach(current, event.threadId) : Effect.void,
          ),
          Effect.ignore,
          Effect.tap(() => Effect.sync(() => notifyLibrary())),
        );
      }),
      Effect.catch(() =>
        Effect.logWarning("Open Artifact could not follow conversation lifecycle"),
      ),
      Effect.forkScoped,
    );
  if (applicationEvents !== undefined && initialApplicationSequence !== undefined) {
    yield* Effect.gen(function* () {
      let nextAfterSequence = initialApplicationSequence;
      let retryDelayMs = 250;
      while (true) {
        const outcome = yield* applicationEvents
          .streamApplicationEvents({
            afterSequence: nextAfterSequence,
          })
          .pipe(
            Stream.filter(
              (event) =>
                "type" in event &&
                (event.type === "project.created" ||
                  event.type === "project.meta-updated" ||
                  event.type === "project.deleted"),
            ),
            Stream.runForEach(() => {
              retryDelayMs = 250;
              projectMutationCount += 1;
              return syncDaemonProjectRoots().pipe(
                Effect.tap(() => Effect.sync(() => notifyLibrary())),
              );
            }),
            Effect.as("ended" as const),
            Effect.orElseSucceed(() => "failed" as const),
          );
        // Fail closed on stream error/termination, back off briefly, then capture a fresh cursor
        // BEFORE re-syncing project roots so no project change is missed during recovery (F3).
        yield* invalidateDaemonProjectRoots();
        if (outcome === "failed") {
          yield* Effect.logWarning("Open Artifact could not follow project lifecycle; retrying");
        }
        yield* Effect.sleep(`${retryDelayMs} millis`);
        retryDelayMs = Math.min(retryDelayMs * 2, 5_000);
        const refreshedCursor = yield* applicationEvents.latestApplicationSequence.pipe(
          Effect.asSome,
          Effect.orElseSucceed(() => Option.none<number>()),
        );
        if (Option.isNone(refreshedCursor)) {
          continue;
        }
        nextAfterSequence = refreshedCursor.value;
        yield* syncDaemonProjectRoots();
      }
    }).pipe(Effect.forkScoped);
  }
  const libraryUnavailable = (message = "Open Artifact is unavailable on this host.") =>
    new OpenArtifactLibraryError({ code: "unavailable", message });

  const getLibraryConnection = () =>
    getConnection().pipe(Effect.mapError(() => libraryUnavailable()));

  const mapDaemonView = Effect.fn("OpenArtifact.mapDaemonView")(function* (
    view: DaemonArtifactView,
    projectList: ReadonlyArray<ProjectStore.ProjectRow>,
    options?: { readonly excludeMissing?: boolean },
  ) {
    if (options?.excludeMissing && view.folderMissing === true) return null;
    let threadInfo: OpenArtifactThreadInfo | null = null;
    if (
      view.owner?.harness === "bottega" &&
      typeof view.owner.session === "string" &&
      view.owner.session.length > 0
    ) {
      const shell = yield* threads
        .getThreadShell(ThreadId.make(view.owner.session))
        .pipe(Effect.orElseSucceed(() => null));
      if (shell !== null) {
        if (options?.excludeMissing && shell.deletedAt !== null) return null;
        threadInfo = {
          projectId: shell.projectId,
          state: deriveArtifactThreadState(shell),
          title: shell.title,
        };
      }
    }
    const thumbnailUrl = yield* signThumbnailUrl(signer, view);
    return toOpenArtifactSummary(view, projectList, threadInfo, thumbnailUrl);
  });

  const toSpaceDesignSystemInfo = Effect.fn("OpenArtifact.toSpaceDesignSystemInfo")(function* (
    view: DaemonArtifactView,
    projectList: ReadonlyArray<ProjectStore.ProjectRow>,
  ): Effect.fn.Return<SpaceDesignSystemInfo | null> {
    if (view.folderMissing === true || !isOpenArtifactTypeId(view.type)) return null;
    if (view.owner && view.owner.harness !== "bottega") return null;
    let ownerThreadId: ThreadId | null = null;
    let threadProjectId: ProjectStore.ProjectRow["projectId"] | null = null;
    if (
      view.owner?.harness === "bottega" &&
      typeof view.owner.session === "string" &&
      isThreadId(view.owner.session)
    ) {
      const shell = yield* threads
        .getThreadShell(view.owner.session)
        .pipe(Effect.orElseSucceed(() => null));
      if (shell?.deletedAt != null) return null;
      ownerThreadId = view.owner.session;
      threadProjectId = shell?.projectId ?? null;
    }
    const ownerWorkspace =
      view.owner?.harness === "bottega" ? (view.owner.workspace ?? null) : null;
    const boundaryWorkspace = view.bottegaBoundaryWorkspace ?? null;
    const isPersonalSpaceDraft =
      view.owner == null &&
      ownerThreadId === null &&
      ownerWorkspace === null &&
      (yield* Effect.promise(() =>
        isPersonalSpaceDraftPath({
          artifactRoot: view.root,
          spaceArtifactsDir,
        }),
      ));
    const project = isPersonalSpaceDraft
      ? undefined
      : matchProjectForArtifact(view, projectList, threadProjectId);
    return {
      id: view.id,
      title: view.title,
      type: view.type,
      root: view.root,
      ownerThreadId,
      ownerWorkspace,
      boundaryWorkspace,
      projectId: project?.projectId ?? null,
      isPersonalSpaceDraft,
    };
  });

  const inspectArtifact: OpenArtifact["Service"]["inspectArtifact"] = Effect.fn(
    "OpenArtifact.inspectArtifact",
  )(function* (id) {
    const current = yield* getLibraryConnection();
    const fetchArtifactDetail = daemonRequestJson(
      http,
      current.daemon.origin,
      current.daemon.token,
      "artifact",
      DaemonArtifactView,
      {
        method: "GET",
        searchParams: { id },
      },
    ).pipe(
      Effect.catchIf(
        (error: OpenArtifactLibraryError) => error.code === "not_found",
        () => Effect.succeed(null),
      ),
    );
    const [detail, projectList] = yield* Effect.all([
      fetchArtifactDetail,
      projects.list().pipe(Effect.orElseSucceed(() => [])),
    ]);
    if (detail === null) return null;
    return yield* toSpaceDesignSystemInfo(detail, projectList);
  });

  const isArtifactInfoAuthorizedForThread = Effect.fn(
    "OpenArtifact.isArtifactInfoAuthorizedForThread",
  )(function* (
    threadId: ThreadId,
    info: SpaceDesignSystemInfo,
    options: { readonly allowPersonalSpaceDraft: boolean },
  ) {
    if (info.ownerThreadId === threadId) return true;
    const threadWorkspace = yield* resolveThreadWorkspace(threadId);
    if (!threadWorkspace) return false;
    const projectList = yield* projects.list().pipe(
      Effect.asSome,
      Effect.orElseSucceed(() => Option.none<ReadonlyArray<ProjectStore.ProjectRow>>()),
    );
    if (Option.isNone(projectList)) return false;
    const workspaceAllowed = yield* Effect.promise(() =>
      isArtifactPathAuthorized({
        artifactRoot: info.root,
        artifactOwnerWorkspace: info.ownerWorkspace,
        artifactBoundaryWorkspace: info.boundaryWorkspace,
        threadWorkspace,
        allProjectRoots: projectList.value.map((project) => project.workspaceRoot),
        spaceArtifactsDir,
      }),
    );
    if (workspaceAllowed) return true;
    if (options.allowPersonalSpaceDraft && info.isPersonalSpaceDraft) {
      return true;
    }
    return false;
  });

  const isDesignSystemInfoAuthorizedForThread: OpenArtifact["Service"]["isDesignSystemInfoAuthorizedForThread"] =
    Effect.fn("OpenArtifact.isDesignSystemInfoAuthorizedForThread")(function* (threadId, info) {
      if (info.type !== "design-system") return false;
      return yield* isArtifactInfoAuthorizedForThread(threadId, info, {
        allowPersonalSpaceDraft: true,
      });
    });

  const isArtifactAuthorizedForThread: OpenArtifact["Service"]["isArtifactAuthorizedForThread"] =
    Effect.fn("OpenArtifact.isArtifactAuthorizedForThread")(function* (input) {
      const info = yield* inspectArtifact(input.artifactId).pipe(Effect.orElseSucceed(() => null));
      if (info === null) return false;
      if (input.requireDesignSystem === true && info.type !== "design-system") return false;
      return yield* isArtifactInfoAuthorizedForThread(input.threadId, info, {
        allowPersonalSpaceDraft: input.allowPersonalSpaceDraft === true,
      });
    });

  const listAuthorizedArtifactsForThread: OpenArtifact["Service"]["listAuthorizedArtifactsForThread"] =
    Effect.fn("OpenArtifact.listAuthorizedArtifactsForThread")(function* (threadId) {
      const threadWorkspace = yield* resolveThreadWorkspace(threadId);
      if (!threadWorkspace) return [];
      const current = yield* getLibraryConnection();
      const [{ artifacts }, projectList] = yield* Effect.all([
        daemonRequestJson(
          http,
          current.daemon.origin,
          current.daemon.token,
          "artifacts",
          DaemonArtifactListResponse,
          { method: "GET" },
        ),
        projects.list().pipe(Effect.mapError(() => libraryUnavailable())),
      ]);
      const allProjectRoots = projectList.map((project) => project.workspaceRoot);
      const mapped = yield* Effect.forEach(
        artifacts,
        (view) =>
          Effect.gen(function* () {
            const info = yield* toSpaceDesignSystemInfo(view, projectList);
            if (info === null) return null;
            const allowed =
              info.ownerThreadId === threadId ||
              (yield* Effect.promise(() =>
                isArtifactPathAuthorized({
                  artifactRoot: info.root,
                  artifactOwnerWorkspace: info.ownerWorkspace,
                  artifactBoundaryWorkspace: info.boundaryWorkspace,
                  threadWorkspace,
                  allProjectRoots,
                  spaceArtifactsDir,
                }),
              ));
            if (!allowed) return null;
            return yield* mapDaemonView(view, projectList, { excludeMissing: true });
          }),
        { concurrency: 8 },
      );
      return mapped.filter((item): item is OpenArtifactSummary => item !== null);
    });

  const listReadablePersonalDraftDesignSystems: OpenArtifact["Service"]["listReadablePersonalDraftDesignSystems"] =
    Effect.fn("OpenArtifact.listReadablePersonalDraftDesignSystems")(function* () {
      const current = yield* getLibraryConnection();
      const [{ artifacts }, projectList] = yield* Effect.all([
        daemonRequestJson(
          http,
          current.daemon.origin,
          current.daemon.token,
          "artifacts",
          DaemonArtifactListResponse,
          { method: "GET", searchParams: { type: "design-system" } },
        ),
        projects.list().pipe(Effect.orElseSucceed(() => [])),
      ]);
      const mapped = yield* Effect.forEach(
        artifacts,
        (view) =>
          Effect.gen(function* () {
            const info = yield* toSpaceDesignSystemInfo(view, projectList);
            if (info === null || info.type !== "design-system" || !info.isPersonalSpaceDraft) {
              return null;
            }
            return { id: info.id, title: info.title };
          }),
        { concurrency: 8 },
      );
      return mapped.filter(
        (item): item is { readonly id: typeof OpenArtifactId.Type; readonly title: string } =>
          item !== null,
      );
    });

  if (spaceFolders !== undefined) {
    yield* spaceFolders.registerDesignSystemLookup((artifactId) =>
      inspectArtifact(artifactId).pipe(
        Effect.mapError(
          (error) =>
            new SpaceFolderError({
              code: error.code === "not_found" ? "not_found" : "unavailable",
              message: error.message,
            }),
        ),
      ),
    );
    yield* Effect.addFinalizer(() => spaceFolders.registerDesignSystemLookup(null));
  }

  const warmTypeServer = Effect.fn("OpenArtifact.warmTypeServer")(
    function* (current: Connection, type: OpenArtifactTypeId) {
      if (!current.daemon.alive()) return;
      const now = yield* Clock.currentTimeMillis;
      const validUntil = current.warmedUntil.get(type);
      if ((validUntil !== undefined && validUntil > now) || current.warmingTypes.has(type)) {
        return;
      }
      current.warmingTypes.add(type);
      yield* Effect.gen(function* () {
        const response = yield* http
          .post(new URL("/api/open-artifacts.types.warm", current.daemon.origin), {
            headers: { authorization: `Bearer ${current.daemon.token}` },
            body: HttpBody.jsonUnsafe({ type }),
          })
          .pipe(
            Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
            Effect.timeout("10 seconds"),
          );
        if (response.status < 200 || response.status >= 300) return;
        const payload = yield* HttpClientResponse.schemaBodyJson(DaemonTypeWarmResponse)(
          response,
        ).pipe(Effect.orElseSucceed(() => ({ ok: false, ready: false })));
        if (payload.ready === true) {
          const completedAt = yield* Clock.currentTimeMillis;
          current.warmedUntil.set(type, completedAt + TYPE_WARM_TTL_MS);
        }
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            current.warmingTypes.delete(type);
          }),
        ),
      );
    },
    (effect) => effect.pipe(Effect.ignore, Effect.forkIn(adapterScope), Effect.asVoid),
  );

  const listArtifacts: OpenArtifact["Service"]["listArtifacts"] = Effect.fn(
    "OpenArtifact.listArtifacts",
  )(function* (input, includePreview = false) {
    const current = yield* getLibraryConnection();
    const [{ artifacts }, projectList] = yield* Effect.all([
      daemonRequestJson(
        http,
        current.daemon.origin,
        current.daemon.token,
        "artifacts",
        DaemonArtifactListResponse,
        {
          method: "GET",
          ...(input.type === undefined ? {} : { searchParams: { type: input.type } }),
        },
      ),
      projects.list().pipe(Effect.orElseSucceed(() => [])),
    ]);
    const mapped = yield* Effect.forEach(
      artifacts,
      (view) => mapDaemonView(view, projectList, { excludeMissing: true }),
      {
        concurrency: 8,
      },
    );
    const visible = mapped.filter((item): item is OpenArtifactSummary => item !== null);
    const typeToWarm = pickWarmArtifactType(visible, input.type);
    if (typeToWarm !== null) {
      yield* warmTypeServer(current, typeToWarm);
    }
    if (!includePreview) return { artifacts: visible };
    const recent = desktop;
    return {
      artifacts: visible,
      mobilePreview: {
        origin: current.daemon.origin,
        ...(recent && visible.some((item) => item.id === recent.id) ? { desktop: recent } : {}),
      },
    };
  });

  const createArtifact: OpenArtifact["Service"]["createArtifact"] = Effect.fn(
    "OpenArtifact.createArtifact",
  )(function* (input) {
    const current = yield* getLibraryConnection();
    const targetProjectId = input.projectId ?? null;
    if (input.folderId != null) {
      if (spaceFolders === undefined) {
        return yield* libraryUnavailable("Space folders are unavailable on this host.");
      }
      const targetFolder = yield* spaceFolders.getFolder(input.folderId).pipe(
        Effect.mapError(
          (error) =>
            new OpenArtifactLibraryError({
              code: error.code,
              message: error.message,
            }),
        ),
      );
      if (targetFolder === null) {
        return yield* new OpenArtifactLibraryError({
          code: "not_found",
          message: "Folder not found.",
        });
      }
      if (targetFolder.projectId !== targetProjectId) {
        return yield* new OpenArtifactLibraryError({
          code: "invalid_request",
          message: "The selected folder belongs to a different project.",
        });
      }
    }
    const targetProject =
      input.projectId !== undefined
        ? Option.getOrUndefined(
            yield* projects.get(input.projectId).pipe(Effect.mapError(() => libraryUnavailable())),
          )
        : undefined;
    if (input.projectId !== undefined && targetProject === undefined) {
      return yield* new OpenArtifactLibraryError({
        code: "invalid_request",
        message: "Project not found.",
      });
    }
    const initialProjects = yield* projects.list().pipe(Effect.orElseSucceed(() => []));
    const initialProjectRoots = initialProjects.map((entry) => entry.workspaceRoot);
    const isDesignSystemAccessibleForCreation = (info: SpaceDesignSystemInfo) => {
      if (!isDesignSystemCompatibleWithProject(info, targetProjectId)) {
        return Effect.succeed(false);
      }
      if (info.isPersonalSpaceDraft) return Effect.succeed(true);
      if (targetProject === undefined) return Effect.succeed(false);
      return Effect.promise(() =>
        isArtifactPathAuthorized({
          artifactRoot: info.root,
          artifactOwnerWorkspace: info.ownerWorkspace,
          artifactBoundaryWorkspace: info.boundaryWorkspace,
          threadWorkspace: targetProject.workspaceRoot,
          allProjectRoots: initialProjectRoots,
          spaceArtifactsDir,
        }),
      );
    };
    const explicitDesignSystemId =
      input.designSystemId !== undefined
        ? input.designSystemId
        : input.designOptions?.designSystemId;
    if (explicitDesignSystemId != null) {
      const designSystem = yield* inspectArtifact(explicitDesignSystemId);
      if (designSystem === null || !(yield* isDesignSystemAccessibleForCreation(designSystem))) {
        return yield* new OpenArtifactLibraryError({
          code: "invalid_request",
          message: "The selected Design System was not found or cannot be used in this project.",
        });
      }
    }
    const optedOutDesignSystem =
      input.designSystemId === null || input.designOptions?.style === "none";
    let effectiveDesignSystemId: typeof OpenArtifactId.Type | undefined;
    if (optedOutDesignSystem) {
      effectiveDesignSystemId = undefined;
    } else if (explicitDesignSystemId != null) {
      effectiveDesignSystemId = explicitDesignSystemId;
    } else if (
      (input.type === "design" || input.type === "slides") &&
      input.folderId != null &&
      spaceFolders !== undefined
    ) {
      const resolved = yield* spaceFolders
        .resolveDefaultDesignSystemDetailed({
          folderId: input.folderId,
          expectedProjectId: targetProjectId,
          isAllowed: isDesignSystemAccessibleForCreation,
        })
        .pipe(Effect.orElseSucceed(() => null));
      effectiveDesignSystemId = resolved?.artifactId;
    }
    let folder: string;
    if (targetProject !== undefined) {
      yield* Effect.tryPromise({
        try: () => ensureProjectFolder(targetProject),
        catch: () => libraryUnavailable("Could not prepare the project folder."),
      });
      folder = NodePath.join(
        targetProject.workspaceRoot,
        ".bottega",
        "artifacts",
        `${input.type}-${NodeCrypto.randomBytes(6).toString("hex")}`,
      );
    } else {
      // Personal Space drafts live beside (never inside) OPEN_ARTIFACTS_HOME so the daemon
      // accepts the folder and keeps settings/keys isolated.
      yield* Effect.tryPromise({
        try: () => NodeFSP.mkdir(spaceArtifactsDir, { recursive: true }),
        catch: () => libraryUnavailable("Could not prepare the Space drafts folder."),
      });
      folder = NodePath.join(
        spaceArtifactsDir,
        `${input.type}-${NodeCrypto.randomBytes(6).toString("hex")}`,
      );
    }
    const created = yield* daemonRequestJson(
      http,
      current.daemon.origin,
      current.daemon.token,
      "artifacts.create",
      DaemonArtifactView,
      {
        method: "POST",
        body: {
          type: input.type,
          blank: true,
          ...(input.title === undefined ? {} : { title: input.title }),
          folder,
        },
      },
    );
    const projectList = yield* projects.list().pipe(Effect.orElseSucceed(() => []));
    const summary = yield* mapDaemonView(created, projectList);
    if (!summary) {
      return yield* new OpenArtifactLibraryError({
        code: "invalid_request",
        message: "Unsupported Open Artifact type.",
      });
    }
    if (input.folderId != null && spaceFolders !== undefined) {
      yield* spaceFolders
        .moveItems({
          items: [{ kind: "artifact", artifactId: summary.id }],
          folderId: input.folderId,
        })
        .pipe(
          Effect.catch((error) =>
            Effect.logWarning(
              "Artifact was created, but assigning it to the target Space folder failed; leaving it unfiled.",
              {
                artifactId: summary.id,
                folderId: input.folderId,
                code: error.code,
                message: error.message,
              },
            ),
          ),
        );
    }
    const { designSystemId: _ignoredNestedDesignSystemId, ...baseDesignOptions } =
      input.designOptions ?? {};
    const hasBaseDesignOptions = Object.keys(baseDesignOptions).length > 0;
    if (
      input.type === "design" &&
      (hasBaseDesignOptions || effectiveDesignSystemId !== undefined)
    ) {
      const nextDesignOptions: BottegaDesignOptions = {
        ...baseDesignOptions,
        ...(effectiveDesignSystemId !== undefined
          ? { designSystemId: effectiveDesignSystemId }
          : {}),
      };
      yield* pendingDesignOptions.save(summary.id, nextDesignOptions, "design");
    } else if (input.type === "slides" && effectiveDesignSystemId !== undefined) {
      yield* pendingDesignOptions.save(
        summary.id,
        { designSystemId: effectiveDesignSystemId },
        "slides",
      );
    }
    notifyLibrary(summary.id);
    return summary;
  });

  const updateArtifact: OpenArtifact["Service"]["updateArtifact"] = Effect.fn(
    "OpenArtifact.updateArtifact",
  )(function* (input) {
    return yield* withArtifactLock(
      input.id,
      Effect.gen(function* () {
        const current = yield* getLibraryConnection();
        const updated = yield* daemonRequestJson(
          http,
          current.daemon.origin,
          current.daemon.token,
          "artifacts.update",
          DaemonArtifactView,
          {
            method: "POST",
            body: {
              id: input.id,
              ...(input.title === undefined ? {} : { title: input.title }),
              ...(input.pinned === undefined ? {} : { pinned: input.pinned }),
            },
          },
        );
        const projectList = yield* projects.list().pipe(Effect.orElseSucceed(() => []));
        const summary = yield* mapDaemonView(updated, projectList);
        if (!summary) {
          return yield* new OpenArtifactLibraryError({
            code: "invalid_request",
            message: "Unsupported Open Artifact type.",
          });
        }
        notifyLibrary(summary.id);
        return summary;
      }),
    );
  });

  const deleteArtifact: OpenArtifact["Service"]["deleteArtifact"] = Effect.fn(
    "OpenArtifact.deleteArtifact",
  )(function* (input) {
    return yield* withArtifactLock(
      input.id,
      Effect.gen(function* () {
        const current = yield* getLibraryConnection();
        const result = yield* daemonRequestJson(
          http,
          current.daemon.origin,
          current.daemon.token,
          "artifacts.delete",
          DaemonArtifactDeleteResponse,
          {
            method: "POST",
            body: { id: input.id },
          },
        );
        yield* pendingDesignOptions.consume(result.deleted);
        notifyLibrary(result.deleted);
        return { deleted: result.deleted };
      }),
    );
  });

  const restoreArtifact: OpenArtifact["Service"]["restoreArtifact"] = Effect.fn(
    "OpenArtifact.restoreArtifact",
  )(function* (input) {
    return yield* withArtifactLock(
      input.id,
      Effect.gen(function* () {
        const current = yield* getLibraryConnection();
        const restored = yield* daemonRequestJson(
          http,
          current.daemon.origin,
          current.daemon.token,
          "artifacts.restore",
          DaemonArtifactView,
          {
            method: "POST",
            body: { id: input.id },
          },
        );
        const projectListResult = yield* projects.list().pipe(
          Effect.map((list) => ({ ok: true as const, list })),
          Effect.orElseSucceed(() => ({
            ok: false as const,
            list: [] as ReadonlyArray<ProjectStore.ProjectRow>,
          })),
        );
        const summary = yield* mapDaemonView(restored, projectListResult.list);
        if (!summary) {
          return yield* new OpenArtifactLibraryError({
            code: "invalid_request",
            message: "Unsupported Open Artifact type.",
          });
        }
        if (spaceFolders !== undefined && projectListResult.ok) {
          yield* spaceFolders
            .reconcileArtifactProject({
              artifactId: summary.id,
              projectId: summary.projectId,
            })
            .pipe(Effect.ignoreCause({ log: true }));
        }
        notifyLibrary(summary.id);
        return summary;
      }),
    );
  });

  const openArtifact: OpenArtifact["Service"]["openArtifact"] = Effect.fn(
    "OpenArtifact.openArtifact",
  )(function* (input, callerSessionId) {
    const current = yield* getLibraryConnection();
    const [opened, projectList] = yield* Effect.all(
      [
        daemonRequestJson(
          http,
          current.daemon.origin,
          current.daemon.token,
          "artifacts.open",
          DaemonArtifactOpenResponse,
          {
            method: "POST",
            body: { id: input.id, host: false },
          },
        ),
        projects.list().pipe(Effect.orElseSucceed(() => [])),
      ],
      { concurrency: "unbounded" },
    );
    const viewUrl = URL.parse(opened.view_url);
    if (
      !viewUrl ||
      viewUrl.origin !== current.daemon.origin ||
      viewUrl.pathname !== `/a/${input.id}`
    ) {
      return yield* libraryUnavailable("Open Artifact returned an invalid view URL.");
    }
    const detail =
      opened.artifact ??
      (yield* daemonRequestJson(
        http,
        current.daemon.origin,
        current.daemon.token,
        "artifact",
        DaemonArtifactView,
        {
          method: "GET",
          searchParams: { id: input.id },
        },
      ));
    const artifact = yield* mapDaemonView(detail, projectList);
    if (!artifact) {
      return yield* new OpenArtifactLibraryError({
        code: "invalid_request",
        message: "Unsupported Open Artifact type.",
      });
    }
    current.warmedUntil.set(artifact.type, (yield* Clock.currentTimeMillis) + TYPE_WARM_TTL_MS);
    const spaceThreadId = ThreadId.make(`space-artifact-${input.id}`);
    const artifactItemId = TurnItemId.make(`space-artifact-${input.id}`);
    const runtime = input.runtime ?? "server";
    const initialSpaceToolbar =
      runtime === "server" && input.spaceToolbar !== undefined
        ? { ...input.spaceToolbar, pinned: artifact.pinned }
        : null;
    // Allocate a dedicated preview session per Space pane so closing one client's tab never closes another client's preview.
    const [session] = yield* Effect.all(
      [
        preview
          .open({
            threadId: spaceThreadId,
            artifactItemId,
            url: viewUrl.href,
            runtime,
            reveal: false,
            ...(runtime === "server"
              ? {
                  beforePublish: (snapshot) =>
                    authorization.registerSpaceToolbar({
                      artifactId: input.id,
                      tabId: snapshot.tabId,
                      spaceToolbar: initialSpaceToolbar,
                      ...(callerSessionId !== undefined ? { ownerSessionId: callerSessionId } : {}),
                    }),
                }
              : {}),
          })
          .pipe(Effect.mapError(() => libraryUnavailable("Could not open the artifact preview."))),
        artifact.threadId !== null
          ? attach(current, artifact.threadId).pipe(Effect.ignore)
          : Effect.void,
      ],
      { concurrency: "unbounded" },
    );
    // Desktop opens on 127.0.0.1 which already matches the page opened above; avoid a redundant
    // localhost boot request for desktop previews.
    if (runtime !== "desktop") {
      yield* warmLocalhostShell(viewUrl.href);
    }
    notifyLibrary(artifact.id);
    return { artifact, preview: session };
  });

  const activateArtifact: OpenArtifact["Service"]["activateArtifact"] = Effect.fn(
    "OpenArtifact.activateArtifact",
  )(function* ({ id, tabId }) {
    const { sessions } = yield* preview.list({ threadId: ThreadId.make(`space-artifact-${id}`) });
    if (sessions.some((session) => session.tabId === tabId)) {
      yield* recordDesktopOpen(id);
      notifyLibrary(id);
    }
    return {};
  });

  const setToolbar: OpenArtifact["Service"]["setToolbar"] = Effect.fn("OpenArtifact.setToolbar")(
    function* (input, callerSessionId) {
      yield* authorization.setSpaceToolbar({
        artifactId: input.id,
        tabId: input.tabId,
        spaceToolbar: input.spaceToolbar,
        ...(callerSessionId !== undefined ? { callerSessionId } : {}),
        ...(input.controlGeneration !== undefined
          ? { controlGeneration: input.controlGeneration }
          : {}),
      });
      return {};
    },
  );

  const resolveNewThreadDefaults = Effect.fn("OpenArtifact.resolveNewThreadDefaults")(function* (
    project: ProjectStore.ProjectRow,
  ) {
    if (!settingsService || !providerRegistry) {
      return {
        modelSelection: {
          instanceId: ProviderInstanceId.make("codex"),
          model: "gpt-5.4",
        } satisfies ModelSelection,
        runtimeMode: DEFAULT_RUNTIME_MODE satisfies RuntimeMode,
      };
    }
    const hostSettings = yield* settingsService.getSettings.pipe(
      Effect.mapError(() => libraryUnavailable("Could not read default agent settings.")),
    );
    const providers = yield* providerRegistry.getProviders;
    const resolvedSettings = resolveProjectSettings(
      hostSettings,
      project.projectId,
      project,
    ).settings;
    const preferred = resolvedSettings.defaultModelSelection;
    const enabledDefault =
      preferred &&
      resolveProjectProviderInstanceEnabled(
        hostSettings,
        project.projectId,
        preferred.instanceId,
      ) &&
      providers.some(
        (provider) => provider.instanceId === preferred.instanceId && isProviderAvailable(provider),
      )
        ? preferred
        : null;
    const { selection: modelSelection } = resolveNewThreadModelSelection({
      defaultSelection:
        enabledDefault ??
        resolveProjectDefaultProviderModelSelection(providers, hostSettings, project.projectId),
      fallbackSelection: hostSettings.fallbackModelSelection,
      providers,
      settings: hostSettings,
      projectId: project.projectId,
      now: yield* Clock.currentTimeMillis,
    });
    if (!modelSelection) {
      return yield* libraryUnavailable("No agent is available to start a conversation.");
    }
    return {
      modelSelection,
      runtimeMode: resolvedSettings.defaultRuntimeMode ?? DEFAULT_RUNTIME_MODE,
    };
  });

  const assignArtifactOwnerOnDisk = Effect.fn("OpenArtifact.assignArtifactOwnerOnDisk")(function* (
    artifactId: typeof OpenArtifactId.Type,
    owner: {
      readonly harness: "bottega";
      readonly session: ThreadId;
      readonly workspace: string;
    },
  ) {
    const recordPath = NodePath.join(home, "artifacts", `${artifactId}.json`);
    const raw = yield* Effect.tryPromise({
      try: () => NodeFSP.readFile(recordPath, "utf8"),
      catch: (cause) =>
        cause && typeof cause === "object" && "code" in cause && cause.code === "ENOENT"
          ? new OpenArtifactLibraryError({
              code: "not_found",
              message: "This artifact could not be found.",
            })
          : libraryUnavailable("Could not assign this artifact to the new conversation."),
    });
    const parsed = yield* decodeArtifactRecordFile(raw).pipe(
      Effect.mapError(() =>
        libraryUnavailable("Could not assign this artifact to the new conversation."),
      ),
    );
    const existingBoundary =
      typeof parsed.bottegaBoundaryWorkspace === "string" &&
      parsed.bottegaBoundaryWorkspace.trim().length > 0
        ? parsed.bottegaBoundaryWorkspace
        : null;
    const previousOwnerWorkspace =
      typeof parsed.owner === "object" &&
      parsed.owner !== null &&
      "workspace" in parsed.owner &&
      typeof parsed.owner.workspace === "string" &&
      parsed.owner.workspace.trim().length > 0
        ? parsed.owner.workspace
        : null;
    // Preserve the original narrower workspace boundary (e.g. a nested git worktree) across Space
    // adoption so sibling main-workspace threads do not gain access to worktree artifacts.
    const boundaryWorkspace =
      existingBoundary ??
      (previousOwnerWorkspace !== null && previousOwnerWorkspace !== owner.workspace
        ? previousOwnerWorkspace
        : null);
    const updatedAt = DateTime.formatIso(yield* DateTime.now);
    const encoded = yield* encodeArtifactRecordFile({
      ...parsed,
      owner,
      ...(boundaryWorkspace !== null ? { bottegaBoundaryWorkspace: boundaryWorkspace } : {}),
      updatedAt,
    }).pipe(
      Effect.mapError(() =>
        libraryUnavailable("Could not assign this artifact to the new conversation."),
      ),
    );
    const tempPath = `${recordPath}.tmp-${NodeCrypto.randomBytes(6).toString("hex")}`;
    yield* Effect.tryPromise({
      try: async () => {
        await NodeFSP.writeFile(tempPath, `${encoded}\n`, "utf8");
        await NodeFSP.rename(tempPath, recordPath);
      },
      catch: () => libraryUnavailable("Could not assign this artifact to the new conversation."),
    });
  });

  const peekAuthorizedPendingDesignOptions = Effect.fn(
    "OpenArtifact.peekAuthorizedPendingDesignOptions",
  )(function* (artifactId: typeof OpenArtifactId.Type, threadId: ThreadId) {
    const saved = yield* pendingDesignOptions.peekEntry(artifactId, threadId);
    if (saved === undefined) return undefined;
    let verifiedOptions = saved.options;
    if (verifiedOptions.designSystemId !== undefined) {
      const allowed = yield* isArtifactAuthorizedForThread({
        threadId,
        artifactId: verifiedOptions.designSystemId,
        requireDesignSystem: true,
        allowPersonalSpaceDraft: true,
      }).pipe(Effect.orElseSucceed(() => false));
      if (!allowed) {
        const { designSystemId: _stripped, ...restOptions } = verifiedOptions;
        verifiedOptions = restOptions;
      }
    }
    if (saved.artifactType === "slides") {
      return verifiedOptions.designSystemId !== undefined
        ? ({
            designSystemId: verifiedOptions.designSystemId,
            artifactId,
          } satisfies BottegaDesignOptions)
        : undefined;
    }
    return { ...verifiedOptions, artifactId } satisfies BottegaDesignOptions;
  });

  const resolveChat: OpenArtifact["Service"]["resolveChat"] = Effect.fn("OpenArtifact.resolveChat")(
    function* (input, callerSessionId) {
      return yield* withArtifactLock(
        input.id,
        Effect.gen(function* () {
          const current = yield* getLibraryConnection();
          const [detail, projectList] = yield* Effect.all([
            daemonRequestJson(
              http,
              current.daemon.origin,
              current.daemon.token,
              "artifact",
              DaemonArtifactView,
              {
                method: "GET",
                searchParams: { id: input.id },
              },
            ),
            projects.list().pipe(Effect.orElseSucceed(() => [])),
          ]);
          const currentSummary = yield* mapDaemonView(detail, projectList);
          if (!currentSummary) {
            return yield* new OpenArtifactLibraryError({
              code: "invalid_request",
              message: "Unsupported Open Artifact type.",
            });
          }

          // Check the actual owner, even for a card displayed in another conversation.
          // A preflight has no body. A held POST can only replay under the same owner and service.
          if (input.mode === "feedback") {
            const shell =
              currentSummary.threadId && currentSummary.threadState === "active"
                ? yield* threads
                    .getThreadShell(currentSummary.threadId)
                    .pipe(Effect.orElseSucceed(() => null))
                : null;
            if (
              !shell ||
              shell.deletedAt ||
              shell.archivedAt ||
              shell.settledAt ||
              shell.settledOverride === "settled" ||
              (input.feedbackThreadId && input.feedbackThreadId !== shell.id) ||
              (input.pendingRequestId && (!callerSessionId || !input.approvedAi)) ||
              (input.approvedAi &&
                (!input.feedbackThreadId ||
                  !providerRegistry ||
                  !allowsAiService(
                    [input.approvedAi.service],
                    yield* providerRegistry.getProviders,
                    shell.modelSelection,
                  )))
            ) {
              return yield* new OpenArtifactLibraryError({
                code: "invalid_request",
                message: "The feedback destination changed. Try sending it again.",
              });
            }
            const feedbackRecipient = input.approvedAi
              ? ThreadArtifacts.feedbackRecipient(shell.id, input.id, input.approvedAi.service)
              : undefined;
            const delivered =
              input.pendingRequestId && callerSessionId
                ? yield* authorization.replayPendingRequest({
                    pendingRequestId: input.pendingRequestId,
                    artifactId: input.id,
                    sessionId: callerSessionId,
                    feedbackRecipient,
                  })
                : undefined;
            return {
              artifact: currentSummary,
              ...(feedbackRecipient && { feedbackRecipient }),
              threadId: shell.id,
              projectId: shell.projectId,
              feedbackModel: shell.modelSelection,
              ...(delivered === undefined ? {} : { pendingFeedbackDelivered: delivered }),
            };
          }
          if (
            input.pendingRequestId &&
            callerSessionId &&
            (yield* requiresFeedbackApproval(callerSessionId))
          ) {
            return yield* new OpenArtifactLibraryError({
              code: "invalid_request",
              message: "Approve feedback after opening the conversation.",
            });
          }

          if (input.mode === "reopen") {
            if (currentSummary.threadId === null) {
              return yield* new OpenArtifactLibraryError({
                code: "invalid_request",
                message: "This artifact has no previous conversation to reopen.",
              });
            }
            const shell = yield* threads
              .getThreadShell(currentSummary.threadId)
              .pipe(Effect.orElseSucceed(() => null));
            if (!shell || shell.deletedAt !== null) {
              return yield* new OpenArtifactLibraryError({
                code: "not_found",
                message: "The original conversation could not be found.",
              });
            }
            if (shell.archivedAt != null) {
              yield* threads
                .dispatch({
                  type: "thread.unarchive",
                  commandId: CommandId.make(`space-reopen-unarchive-${NodeCrypto.randomUUID()}`),
                  threadId: shell.id,
                })
                .pipe(
                  Effect.mapError(() =>
                    libraryUnavailable("Could not unarchive the conversation."),
                  ),
                );
            }
            if (shell.settledAt != null || shell.settledOverride === "settled") {
              yield* threads
                .dispatch({
                  type: "thread.unsettle",
                  commandId: CommandId.make(`space-reopen-unsettle-${NodeCrypto.randomUUID()}`),
                  threadId: shell.id,
                  reason: "user",
                })
                .pipe(
                  Effect.mapError(() =>
                    libraryUnavailable("Could not reopen the settled conversation."),
                  ),
                );
            }
            yield* attach(current, shell.id).pipe(
              Effect.mapError(() => libraryUnavailable("Could not reattach the conversation.")),
            );
            yield* pendingDesignOptions.bindOrInvalidate(input.id, shell.id);
            const updatedSummary = (yield* mapDaemonView(detail, projectList)) ?? {
              ...currentSummary,
              threadState: "active" as const,
            };
            const pendingFeedbackDelivered = input.pendingRequestId
              ? yield* authorization.replayPendingRequest({
                  pendingRequestId: input.pendingRequestId,
                  artifactId: input.id,
                  ...(callerSessionId !== undefined ? { sessionId: callerSessionId } : {}),
                })
              : undefined;
            notifyLibrary(updatedSummary.id);
            return {
              artifact: updatedSummary,
              threadId: shell.id,
              projectId: shell.projectId,
              ...(pendingFeedbackDelivered !== undefined ? { pendingFeedbackDelivered } : {}),
            };
          }

          // Deduplicate concurrent "new" requests: if an earlier caller just activated a thread
          // for this artifact while waiting on the lock, reuse it instead of creating a duplicate.
          if (currentSummary.threadState === "active" && currentSummary.threadId !== null) {
            const activeShell = yield* threads
              .getThreadShell(currentSummary.threadId)
              .pipe(Effect.orElseSucceed(() => null));
            if (activeShell && activeShell.deletedAt === null) {
              yield* attach(current, activeShell.id).pipe(Effect.ignore);
              yield* pendingDesignOptions.bindOrInvalidate(input.id, activeShell.id);
              const pendingDesign =
                !input.pendingRequestId &&
                activeShell.latestRunId === null &&
                activeShell.activeRunId === null
                  ? yield* peekAuthorizedPendingDesignOptions(input.id, activeShell.id)
                  : undefined;
              const pendingFeedbackDelivered = input.pendingRequestId
                ? yield* authorization.replayPendingRequest({
                    pendingRequestId: input.pendingRequestId,
                    artifactId: input.id,
                    ...(callerSessionId !== undefined ? { sessionId: callerSessionId } : {}),
                  })
                : undefined;
              return {
                artifact: currentSummary,
                threadId: activeShell.id,
                projectId: activeShell.projectId,
                ...(pendingFeedbackDelivered !== undefined ? { pendingFeedbackDelivered } : {}),
                ...(pendingDesign !== undefined ? { pendingDesignOptions: pendingDesign } : {}),
              };
            }
          }

          const targetProjectId = input.projectId ?? currentSummary.projectId;
          const project =
            targetProjectId !== null
              ? Option.getOrUndefined(
                  yield* projects
                    .get(targetProjectId)
                    .pipe(Effect.mapError(() => libraryUnavailable())),
                )
              : (projectList.find((item) => item.archivedAt == null) ?? projectList[0]);
          if (!project) {
            return yield* new OpenArtifactLibraryError({
              code: "invalid_request",
              message: "Create or open a project before starting a conversation.",
            });
          }
          const { modelSelection, runtimeMode } = yield* resolveNewThreadDefaults(project);
          const threadId = ThreadId.make(NodeCrypto.randomUUID());
          const threadTitle = currentSummary.title.trim().slice(0, 80) || "Open Artifact";
          yield* threads
            .dispatch({
              type: "thread.create",
              commandId: CommandId.make(`space-adopt-create-${NodeCrypto.randomUUID()}`),
              threadId,
              projectId: project.projectId,
              title: threadTitle,
              modelSelection,
              runtimeMode,
              interactionMode: "default",
              branch: null,
              worktreePath: null,
              createdBy: "user",
              creationSource: "server",
            })
            .pipe(Effect.mapError(() => libraryUnavailable("Could not start a new conversation.")));
          yield* attach(current, threadId).pipe(
            Effect.mapError(() => libraryUnavailable("Could not connect the new conversation.")),
          );
          yield* assignArtifactOwnerOnDisk(input.id, {
            harness: "bottega",
            session: threadId,
            workspace: project.workspaceRoot,
          });
          yield* pendingDesignOptions.bindOrInvalidate(input.id, threadId);
          const pendingDesign = !input.pendingRequestId
            ? yield* peekAuthorizedPendingDesignOptions(input.id, threadId)
            : undefined;
          const refreshed = yield* daemonRequestJson(
            http,
            current.daemon.origin,
            current.daemon.token,
            "artifact",
            DaemonArtifactView,
            {
              method: "GET",
              searchParams: { id: input.id },
            },
          );
          const updatedSummary = (yield* mapDaemonView(refreshed, projectList)) ?? {
            ...currentSummary,
            projectId: project.projectId,
            projectName: project.title,
            threadId,
            threadState: "active" as const,
            threadTitle,
          };
          if (spaceFolders !== undefined && updatedSummary.projectId !== currentSummary.projectId) {
            yield* spaceFolders
              .reconcileArtifactProject({
                artifactId: updatedSummary.id,
                projectId: updatedSummary.projectId,
              })
              .pipe(Effect.ignoreCause({ log: true }));
          }
          const pendingFeedbackDelivered = input.pendingRequestId
            ? yield* authorization.replayPendingRequest({
                pendingRequestId: input.pendingRequestId,
                artifactId: input.id,
                ...(callerSessionId !== undefined ? { sessionId: callerSessionId } : {}),
              })
            : undefined;
          notifyLibrary(updatedSummary.id);
          return {
            artifact: updatedSummary,
            threadId,
            projectId: project.projectId,
            ...(pendingFeedbackDelivered !== undefined ? { pendingFeedbackDelivered } : {}),
            ...(pendingDesign !== undefined ? { pendingDesignOptions: pendingDesign } : {}),
          };
        }),
      );
    },
  );

  const inspectArtifactSummary = Effect.fn("OpenArtifact.inspectArtifactSummary")(function* (
    artifactId: typeof OpenArtifactId.Type,
  ) {
    const current = yield* getLibraryConnection();
    const [detail, projectList] = yield* Effect.all([
      daemonRequestJson(
        http,
        current.daemon.origin,
        current.daemon.token,
        "artifact",
        DaemonArtifactView,
        {
          method: "GET",
          searchParams: { id: artifactId },
        },
      ),
      projects.list().pipe(Effect.orElseSucceed(() => [])),
    ]);
    const summary = yield* mapDaemonView(detail, projectList);
    return { current, summary };
  });

  const isArtifactId = Schema.is(OpenArtifactId);
  yield* preview.registerBeforeClose((snapshots) =>
    Effect.sync(() => {
      for (const snapshot of snapshots) {
        if (!snapshot.threadId.startsWith("space-artifact-")) continue;
        const id = snapshot.threadId.slice("space-artifact-".length);
        if (isArtifactId(id)) {
          authorization.clearSpaceToolbar({ artifactId: id, tabId: snapshot.tabId });
        }
      }
    }),
  );

  authorization.setBridge({
    onToolbarAction({ artifactId, tabId, action, sessionId }) {
      publishChange(
        {
          id: artifactId,
          reason: action,
          ...(tabId !== undefined ? { tabId: PreviewTabId.make(tabId) } : {}),
        },
        sessionId,
      );
    },
    onToolbarReady({ artifactId, tabId, sessionId }) {
      publishChange(
        {
          id: artifactId,
          reason: "space_toolbar_ready",
          ...(tabId !== undefined ? { tabId: PreviewTabId.make(tabId) } : {}),
        },
        sessionId,
      );
    },
    onToolbarError({ artifactId, tabId, sessionId }) {
      publishChange(
        {
          id: artifactId,
          reason: "space_toolbar_error",
          ...(tabId !== undefined ? { tabId: PreviewTabId.make(tabId) } : {}),
        },
        sessionId,
      );
    },
    onAskAgent({ artifactId, sessionId }) {
      void run(
        inspectArtifactSummary(artifactId).pipe(
          Effect.tap(({ summary }) =>
            Effect.sync(() =>
              publishChange(
                {
                  id: artifactId,
                  reason: "ask_agent",
                  ...(summary
                    ? {
                        threadId: summary.threadId,
                        threadState: summary.threadState,
                        threadTitle: summary.threadTitle,
                      }
                    : {}),
                },
                sessionId,
              ),
            ),
          ),
          Effect.catch(() =>
            Effect.sync(() =>
              publishChange(
                {
                  id: artifactId,
                  reason: "ask_agent",
                },
                sessionId,
              ),
            ),
          ),
        ),
      );
    },
    checkOwnerThread({ threadId }) {
      return run(
        Effect.gen(function* () {
          const shell = yield* threads
            .getThreadShell(threadId)
            .pipe(Effect.orElseSucceed(() => null));
          if (!shell || shell.deletedAt != null) {
            return {
              action: "block" as const,
              status: 409,
              body: {
                code: "no_owner_conversation",
                message:
                  "This artifact has no linked conversation to receive feedback. Open it in Space to start one.",
              },
            };
          }
          if (shell.archivedAt != null) {
            return {
              action: "block" as const,
              status: 409,
              body: {
                code: "thread_archived",
                message: "The artifact's linked conversation is archived.",
              },
            };
          }
          if (shell.settledAt != null || shell.settledOverride === "settled") {
            return {
              action: "block" as const,
              status: 409,
              body: {
                code: "thread_settled",
                message:
                  "The artifact's linked conversation is settled. Unsettle it to send to agent.",
              },
            };
          }
          return { action: "forward" as const };
        }),
      );
    },
    inspectSend({ artifactId, mode, tabId, sourceThreadId, sessionId, holdPendingRequest }) {
      return run(
        Effect.gen(function* () {
          const holdForApproval = yield* requiresFeedbackApproval(sessionId);
          const held = (threadId: ThreadId) => {
            publishChange(
              {
                id: artifactId,
                reason: "comment_needs_chat",
                threadId,
                threadState: "active",
                pendingRequestId: holdPendingRequest(),
                ...(tabId ? { tabId: PreviewTabId.make(tabId) } : {}),
              },
              sessionId,
            );
            return {
              action: "block" as const,
              status: 409,
              body: {
                code: "approval_required",
                message: "Confirm the AI service on your device.",
              },
            };
          };
          if (mode === "thread") {
            const eventTabId = tabId !== undefined ? PreviewTabId.make(tabId) : undefined;
            if (sourceThreadId !== undefined) {
              const shell = yield* threads
                .getThreadShell(sourceThreadId)
                .pipe(Effect.orElseSucceed(() => null));
              if (shell && shell.deletedAt == null) {
                if (shell.archivedAt != null) {
                  return {
                    action: "block" as const,
                    status: 409,
                    body: {
                      code: "thread_archived",
                      message: "This conversation is archived.",
                    },
                  };
                }
                if (shell.settledAt != null || shell.settledOverride === "settled") {
                  publishChange(
                    {
                      id: artifactId,
                      reason: "settled_send_blocked",
                      threadId: sourceThreadId,
                      threadState: "settled",
                      threadTitle: shell.title,
                      ...(eventTabId !== undefined ? { tabId: eventTabId } : {}),
                    },
                    sessionId,
                  );
                  return {
                    action: "block" as const,
                    status: 409,
                    body: {
                      code: "thread_settled",
                      message: "This conversation is settled. Unsettle it to send to agent.",
                    },
                  };
                }
              }
            }
            // Editor feedback currently delivers to the artifact's owning conversation.
            // Check the artifact's owner state too so opening another thread's archived,
            // settled, or unowned artifact in a 3rd column fails loudly instead of stalling.
            const { current, summary } = yield* inspectArtifactSummary(artifactId);
            if (!summary) {
              return {
                action: "block" as const,
                status: 404,
                body: { code: "not_found", message: "This artifact could not be found." },
              };
            }
            if (summary.threadState === "active" && summary.threadId !== null) {
              if (holdForApproval) return held(summary.threadId);
              yield* attach(current, summary.threadId).pipe(Effect.ignore);
              return { action: "forward" as const };
            }
            if (summary.threadState === "archived") {
              return {
                action: "block" as const,
                status: 409,
                body: {
                  code: "thread_archived",
                  message: "The artifact's linked conversation is archived.",
                },
              };
            }
            if (summary.threadState === "settled") {
              publishChange(
                {
                  id: artifactId,
                  reason: "settled_send_blocked",
                  threadId: summary.threadId,
                  threadState: "settled",
                  threadTitle: summary.threadTitle,
                  ...(eventTabId !== undefined ? { tabId: eventTabId } : {}),
                },
                sessionId,
              );
              return {
                action: "block" as const,
                status: 409,
                body: {
                  code: "thread_settled",
                  message:
                    "The artifact's linked conversation is settled. Unsettle it to send to agent.",
                },
              };
            }
            return {
              action: "block" as const,
              status: 409,
              body: {
                code: "no_owner_conversation",
                message:
                  "This artifact has no linked conversation to receive feedback. Open it in Space to start one.",
              },
            };
          }

          const { current, summary } = yield* inspectArtifactSummary(artifactId);
          if (!summary) {
            return {
              action: "block" as const,
              status: 404,
              body: { code: "not_found", message: "This artifact could not be found." },
            };
          }
          if (summary.threadState === "active" && summary.threadId !== null) {
            if (holdForApproval) return held(summary.threadId);
            yield* attach(current, summary.threadId).pipe(Effect.ignore);
            return {
              action: "forward" as const,
              onForwarded: () => {
                publishChange(
                  {
                    id: artifactId,
                    reason: "comment_sent",
                    threadId: summary.threadId,
                    threadState: "active",
                    threadTitle: summary.threadTitle,
                  },
                  sessionId,
                );
              },
            };
          }
          if (summary.threadState === "none") {
            const created = yield* resolveChat(
              { id: artifactId, mode: "new" },
              sessionId ?? undefined,
            );
            if (holdForApproval) return held(created.threadId);
            return {
              action: "forward" as const,
              onForwarded: () => {
                publishChange(
                  {
                    id: artifactId,
                    reason: "comment_sent",
                    threadId: created.threadId,
                    threadState: "active",
                    threadTitle: created.artifact.threadTitle,
                  },
                  sessionId,
                );
              },
            };
          }
          const pendingRequestId = holdPendingRequest();
          publishChange(
            {
              id: artifactId,
              reason: "comment_needs_chat",
              threadId: summary.threadId,
              threadState: summary.threadState,
              threadTitle: summary.threadTitle,
              pendingRequestId,
            },
            sessionId,
          );
          return {
            action: "block" as const,
            status: 409,
            body: {
              code: "needs_chat_resolution",
              message: "Choose a conversation in Bottega to continue.",
            },
          };
        }).pipe(
          Effect.catch((error) =>
            Effect.succeed({
              action: "block" as const,
              status: 409,
              body: {
                code: "unavailable",
                message:
                  error instanceof Error && error.message
                    ? error.message
                    : "Could not deliver feedback right now.",
              },
            }),
          ),
        ),
      );
    },
  });
  yield* Effect.addFinalizer(() => Effect.sync(() => authorization.setBridge(null)));

  const getThumbnail = yield* makeThumbnailReader(
    SynchronizedRef.get(connection).pipe(Effect.map((current) => current?.daemon)),
    isLiveServicePort,
  );

  const subscribeLibrary: OpenArtifact["Service"]["subscribeLibrary"] = (sessionId) =>
    Stream.fromPubSub(libraryChanges).pipe(
      Stream.filter(
        (entry) =>
          entry.scope === "broadcast" ||
          (entry.targetSessionId != null &&
            sessionId !== undefined &&
            entry.targetSessionId === sessionId),
      ),
      Stream.map((entry) => entry.event),
      Stream.prepend([{ reason: "library" } satisfies OpenArtifactChanged]),
    );

  return OpenArtifact.of({
    call,
    openCard,
    resolveCard,
    isLiveServicePort,
    listArtifacts,
    createArtifact,
    updateArtifact,
    deleteArtifact,
    restoreArtifact,
    openArtifact,
    activateArtifact,
    setToolbar,
    resolveChat,
    getThumbnail,
    inspectArtifact,
    isArtifactAuthorizedForThread,
    isDesignSystemInfoAuthorizedForThread,
    listAuthorizedArtifactsForThread,
    listReadablePersonalDraftDesignSystems,
    subscribeLibrary,
    notifyLibrary: Effect.fn("OpenArtifact.notifyLibrary")((id) =>
      Effect.sync(() => {
        notifyLibrary(id);
      }),
    ),
    notifyTemplates: Effect.fn("OpenArtifact.notifyTemplates")(() =>
      Effect.sync(() => {
        notifyTemplatesChange();
      }),
    ),
    daemonConnection: Effect.fn("OpenArtifact.daemonConnection")(() =>
      getLibraryConnection().pipe(
        Effect.map((current) => ({
          origin: current.daemon.origin,
          token: current.daemon.token,
          home,
        })),
      ),
    ),
    registerTemplatesBridge: Effect.fn("OpenArtifact.registerTemplatesBridge")(
      (bridge: OpenArtifactTemplatesBridge | null) =>
        Effect.sync(() => {
          templatesBridge = bridge;
        }),
    ),
  });
});

export const layer = Layer.effect(OpenArtifact, make);
