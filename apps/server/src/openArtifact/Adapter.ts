/**
 * [INPUT]: Server configuration, thread state, and the Open Artifact Harness and metadata APIs.
 * [OUTPUT]: The private artifact daemon, authenticated tool calls, verified card reopening and URL resolution, Space thumbnails, and live service port verification.
 * [POS]: Owns the harness connection across provider and browser sessions.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- The artifact tool boundary validates real local asset paths.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  CommandId,
  DEFAULT_RUNTIME_MODE,
  OpenArtifactId,
  OpenArtifactLibraryError,
  OpenArtifactTypeIdSchema,
  OpenArtifactUnavailableError,
  PreviewTabId,
  ProviderInstanceId,
  ThreadId,
  TurnItemId,
  isProviderAvailable,
  resolveProjectProviderInstanceEnabled,
  type BottegaDesignOptions,
  type ModelSelection,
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
  type OpenArtifactSetToolbarInput,
  type OpenArtifactSummary,
  type OpenArtifactTypeId,
  type OpenArtifactUpdateInput,
  type PreviewOpenInput,
  type PreviewResolveArtifactInput,
  type PreviewResolveArtifactResult,
  type PreviewSessionSnapshot,
  type RuntimeMode,
} from "@t3tools/contracts";
import { resolveProjectDefaultProviderModelSelection } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SynchronizedRef from "effect/SynchronizedRef";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import * as AssetSigner from "../assets/AssetSigner.ts";
import * as ServerConfig from "../config.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as PreviewManager from "../preview/Manager.ts";
import { ensureProjectFolder } from "../projectDb/ProjectFolder.ts";
import { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import { ServerSettingsService } from "../serverSettings.ts";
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
  signThumbnailUrl,
  toOpenArtifactSummary,
  type OpenArtifactThreadInfo,
} from "./Library.ts";
import * as ThreadArtifacts from "./ThreadArtifacts.ts";
import { makeThumbnailReader, type Thumbnail } from "./ThumbnailReader.ts";

type ToolName = "Artifact" | "ArtifactData" | "ArtifactComments";
const decodeToolList = Schema.decodeUnknownSync(
  Schema.Struct({ tools: Schema.Array(Schema.Struct({ name: Schema.String })) }),
);
const decodeToolResult = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown));
const decodeAttach = Schema.decodeUnknownSync(Schema.Struct({ key: Schema.String }));
const ArtifactRecord = Schema.Struct({
  id: OpenArtifactId,
  type: OpenArtifactTypeIdSchema,
  root: Schema.optionalKey(Schema.String),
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
  reason: Schema.Literals(["unavailable", "outside_thread", "outside_workspace"]),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message() {
    switch (this.reason) {
      case "outside_thread":
        return "This artifact does not belong to the current conversation.";
      case "outside_workspace":
        return "The asset must be inside the conversation workspace.";
      case "unavailable":
        return "Open Artifact is unavailable on this host.";
    }
  }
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
    ) => Effect.Effect<OpenArtifactOpenResult, OpenArtifactLibraryError>;
    readonly setToolbar: (
      input: OpenArtifactSetToolbarInput,
    ) => Effect.Effect<Record<string, never>, OpenArtifactLibraryError>;
    readonly resolveChat: (
      input: OpenArtifactResolveChatInput,
      callerSessionId?: string,
    ) => Effect.Effect<OpenArtifactResolveChatResult, OpenArtifactLibraryError>;
    readonly getThumbnail: (id: typeof OpenArtifactId.Type) => Effect.Effect<Thumbnail | undefined>;
    readonly subscribeLibrary: (sessionId?: string) => Stream.Stream<OpenArtifactChanged>;
  }
>()("bottega/openArtifact/Adapter/OpenArtifact") {}

const unavailable = (cause: unknown) => new ArtifactToolError({ reason: "unavailable", cause });
const outsideThread = () => new ArtifactToolError({ reason: "outside_thread" });
type AttachedSession = {
  readonly session: ThreadId;
  readonly workspace: string;
  readonly key: string;
};

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const http = yield* HttpClient.HttpClient;
  const events = yield* EventSink.EventSinkV2;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const preview = yield* PreviewManager.PreviewManager;
  const signer = Option.getOrUndefined(yield* Effect.serviceOption(AssetSigner.AssetSigner));
  const settingsService = Option.getOrUndefined(yield* Effect.serviceOption(ServerSettingsService));
  const providerRegistry = Option.getOrUndefined(yield* Effect.serviceOption(ProviderRegistry));
  const authorization = yield* FeedbackAuthorization;
  const pendingDesignOptions = new Map<
    typeof OpenArtifactId.Type,
    { readonly options: BottegaDesignOptions; readonly threadId: ThreadId | null }
  >();
  const savePendingDesignOptions = (
    id: typeof OpenArtifactId.Type,
    options: BottegaDesignOptions,
  ) => {
    if (pendingDesignOptions.size >= 500 && !pendingDesignOptions.has(id)) {
      const oldest = pendingDesignOptions.keys().next().value;
      if (oldest !== undefined) pendingDesignOptions.delete(oldest);
    }
    pendingDesignOptions.set(id, { options, threadId: null });
  };
  const bindOrInvalidatePendingDesignOptions = (
    id: typeof OpenArtifactId.Type,
    threadId: ThreadId,
  ) => {
    const entry = pendingDesignOptions.get(id);
    if (!entry) return;
    if (entry.threadId === null) {
      pendingDesignOptions.set(id, { options: entry.options, threadId });
    } else if (entry.threadId !== threadId) {
      pendingDesignOptions.delete(id);
    }
  };
  const host = yield* ThreadArtifacts.make({
    peek: (id, threadId) => {
      const entry = pendingDesignOptions.get(id);
      if (!entry) return undefined;
      if (entry.threadId !== null && entry.threadId !== threadId) {
        pendingDesignOptions.delete(id);
        return undefined;
      }
      return entry.options;
    },
    consume: (id) => {
      pendingDesignOptions.delete(id);
    },
  });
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
  const home = NodePath.join(config.baseDir, "open-artifact");
  const attachGate = yield* Semaphore.make(1);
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
        return {
          daemon,
          harness,
          tools,
          sessions,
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
    if (existing?.workspace === workspace) return existing;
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
    const attached = { session: threadId, workspace, key };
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
    return yield* Effect.tryPromise({
      try: (signal) =>
        current.harness
          .call(
            "tools.call",
            { name: tool, arguments: args, caller: { session, workspace } },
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
      if (
        tool === "Artifact" &&
        args.action === "quickstart" &&
        typeof args.type_url === "string"
      ) {
        args = { ...args, type: args.type_url };
      }
      if (typeof args.url === "string") {
        const id = ThreadArtifacts.artifactId(args.url);
        if (!id) return yield* outsideThread();
        // A tool read would mark the artifact as seen before its conversation is verified.
        yield* verifyCard(current.daemon.origin, threadId, id).pipe(Effect.mapError(outsideThread));
      }
      if (tool === "Artifact" && args.action === "call" && args.name === "upload") {
        const uploadArgs =
          args.args && typeof args.args === "object" && "file" in args.args ? args.args : undefined;
        const file = uploadArgs?.file;
        if (typeof file !== "string" || !NodePath.isAbsolute(file))
          return yield* new ArtifactToolError({ reason: "outside_workspace" });
        const [workspace, target] = yield* Effect.tryPromise({
          try: () => Promise.all([NodeFSP.realpath(caller.workspace), NodeFSP.realpath(file)]),
          catch: () => new ArtifactToolError({ reason: "outside_workspace" }),
        });
        const relative = NodePath.relative(workspace, target);
        if (
          relative === ".." ||
          relative.startsWith(".." + NodePath.sep) ||
          NodePath.isAbsolute(relative)
        )
          return yield* new ArtifactToolError({ reason: "outside_workspace" });
        args = { ...args, args: { ...uploadArgs, file: target } };
      }
      const action = typeof args.action === "string" ? args.action : "";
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
      const result =
        isMutating && targetArtifactId !== undefined
          ? yield* withArtifactLock(targetArtifactId, callDaemon(current, caller, tool, args))
          : yield* callDaemon(current, caller, tool, args);
      // Invalidate Space's catalog when an agent mutates an artifact even with open: "never".
      if (
        isMutating &&
        typeof result === "object" &&
        result !== null &&
        !("error" in result && result.error)
      ) {
        const resultUrl =
          "url" in result && typeof result.url === "string"
            ? result.url
            : typeof args.url === "string"
              ? args.url
              : undefined;
        const workedId = resultUrl ? ThreadArtifacts.artifactId(resultUrl) : targetArtifactId;
        notifyLibrary(workedId);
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
      const projectList = yield* projects.list().pipe(Effect.orElseSucceed(() => []));
      const authorized = yield* Effect.promise(() =>
        isArtifactPathAuthorized({
          artifactRoot: record.root!,
          artifactOwnerWorkspace: record.owner?.workspace,
          threadWorkspace,
          allProjectRoots: projectList.map((project) => project.workspaceRoot),
        }),
      );
      if (!authorized) return yield* new OpenArtifactUnavailableError();
      return record.type;
    },
    (effect) =>
      effect.pipe(
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
        Effect.timeout("5 seconds"),
        Effect.tapError((cause) => Effect.logDebug("Artifact card verification failed", { cause })),
        Effect.mapError(() => new OpenArtifactUnavailableError()),
      ),
  );

  const openCard: OpenArtifact["Service"]["openCard"] = Effect.fn("OpenArtifact.openCard")(
    function* (input) {
      const current = yield* getConnection();
      const origin = current.daemon.origin;
      const preview = yield* host.openCard(origin, input, (sourceThreadId, artifactId, type) =>
        verifyCard(origin, sourceThreadId, artifactId, type),
      );
      yield* attach(current, input.artifactThreadId ?? input.threadId).pipe(Effect.ignore);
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
  ]);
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

  const listArtifacts: OpenArtifact["Service"]["listArtifacts"] = Effect.fn(
    "OpenArtifact.listArtifacts",
  )(function* (input) {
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
    return {
      artifacts: mapped.filter((item): item is OpenArtifactSummary => item !== null),
    };
  });

  const createArtifact: OpenArtifact["Service"]["createArtifact"] = Effect.fn(
    "OpenArtifact.createArtifact",
  )(function* (input) {
    const current = yield* getLibraryConnection();
    let folder: string;
    if (input.projectId !== undefined) {
      const project = yield* projects
        .get(input.projectId)
        .pipe(Effect.mapError(() => libraryUnavailable()));
      if (Option.isNone(project)) {
        return yield* new OpenArtifactLibraryError({
          code: "invalid_request",
          message: "Project not found.",
        });
      }
      yield* Effect.tryPromise({
        try: () => ensureProjectFolder(project.value),
        catch: () => libraryUnavailable("Could not prepare the project folder."),
      });
      folder = NodePath.join(
        project.value.workspaceRoot,
        ".bottega",
        "artifacts",
        `${input.type}-${NodeCrypto.randomBytes(6).toString("hex")}`,
      );
    } else {
      // Personal Space drafts live beside (never inside) OPEN_ARTIFACTS_HOME so the daemon
      // accepts the folder and keeps settings/keys isolated.
      const draftsRoot = NodePath.join(config.baseDir, "space-artifacts");
      yield* Effect.tryPromise({
        try: () => NodeFSP.mkdir(draftsRoot, { recursive: true }),
        catch: () => libraryUnavailable("Could not prepare the Space drafts folder."),
      });
      folder = NodePath.join(
        draftsRoot,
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
    if (input.type === "design" && input.designOptions !== undefined) {
      savePendingDesignOptions(summary.id, input.designOptions);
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
        pendingDesignOptions.delete(result.deleted);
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
        const projectList = yield* projects.list().pipe(Effect.orElseSucceed(() => []));
        const summary = yield* mapDaemonView(restored, projectList);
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

  const openArtifact: OpenArtifact["Service"]["openArtifact"] = Effect.fn(
    "OpenArtifact.openArtifact",
  )(function* (input) {
    const current = yield* getLibraryConnection();
    const opened = yield* daemonRequestJson(
      http,
      current.daemon.origin,
      current.daemon.token,
      "artifacts.open",
      DaemonArtifactOpenResponse,
      {
        method: "POST",
        body: { id: input.id, host: false },
      },
    );
    const viewUrl = URL.parse(opened.view_url);
    if (
      !viewUrl ||
      viewUrl.origin !== current.daemon.origin ||
      viewUrl.pathname !== `/a/${input.id}`
    ) {
      return yield* libraryUnavailable("Open Artifact returned an invalid view URL.");
    }
    const detail = yield* daemonRequestJson(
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
    const projectList = yield* projects.list().pipe(Effect.orElseSucceed(() => []));
    const artifact = yield* mapDaemonView(detail, projectList);
    if (!artifact) {
      return yield* new OpenArtifactLibraryError({
        code: "invalid_request",
        message: "Unsupported Open Artifact type.",
      });
    }
    if (artifact.threadId !== null) {
      yield* attach(current, artifact.threadId).pipe(Effect.ignore);
    }
    const spaceThreadId = ThreadId.make(`space-artifact-${input.id}`);
    const artifactItemId = TurnItemId.make(`space-artifact-${input.id}`);
    const runtime = input.runtime ?? "server";
    const initialSpaceToolbar =
      runtime === "server" && input.spaceToolbar !== undefined
        ? { ...input.spaceToolbar, pinned: artifact.pinned }
        : null;
    // Allocate a dedicated preview session per Space pane so closing one client's tab never closes another client's preview.
    const session = yield* preview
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
                }),
            }
          : {}),
      })
      .pipe(Effect.mapError(() => libraryUnavailable("Could not open the artifact preview.")));
    yield* warmLocalhostShell(viewUrl.href);
    notifyLibrary(artifact.id);
    return { artifact, preview: session };
  });

  const setToolbar: OpenArtifact["Service"]["setToolbar"] = Effect.fn("OpenArtifact.setToolbar")(
    function* (input) {
      yield* authorization.setSpaceToolbar({
        artifactId: input.id,
        tabId: input.tabId,
        spaceToolbar: input.spaceToolbar,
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
    const updatedAt = DateTime.formatIso(yield* DateTime.now);
    const encoded = yield* encodeArtifactRecordFile({
      ...parsed,
      owner,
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
            bindOrInvalidatePendingDesignOptions(input.id, shell.id);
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
              bindOrInvalidatePendingDesignOptions(input.id, activeShell.id);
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
          bindOrInvalidatePendingDesignOptions(input.id, threadId);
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
    inspectSend({ artifactId, mode, sourceThreadId, sessionId, holdPendingRequest }) {
      return run(
        Effect.gen(function* () {
          if (mode === "thread") {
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
            return { action: "forward" as const };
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
    setToolbar,
    resolveChat,
    getThumbnail,
    subscribeLibrary,
  });
});

export const layer = Layer.effect(OpenArtifact, make);
