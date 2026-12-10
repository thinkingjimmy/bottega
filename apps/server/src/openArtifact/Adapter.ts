/**
 * [INPUT]: Server configuration, thread state, and the Open Artifact Harness and metadata APIs.
 * [OUTPUT]: The private artifact daemon, authenticated tool calls, verified card reopening and URL resolution, and live service port verification.
 * [POS]: Owns the harness connection across provider and browser sessions.
 * [PROTOCOL]: Update this header when making changes.
 */

// @effect-diagnostics nodeBuiltinImport:off -- The artifact tool boundary validates real local asset paths.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import {
  OpenArtifactId,
  OpenArtifactTypeIdSchema,
  OpenArtifactUnavailableError,
  ThreadId,
  type OpenArtifactTypeId,
  type PreviewOpenInput,
  type PreviewResolveArtifactInput,
  type PreviewResolveArtifactResult,
  type PreviewSessionSnapshot,
  type TurnItemId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SynchronizedRef from "effect/SynchronizedRef";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import * as ServerConfig from "../config.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import { startDaemon } from "./Daemon.ts";
import { FeedbackAuthorization } from "./FeedbackAuthorization.ts";
import { connectHarness } from "./Harness.ts";
import * as ThreadArtifacts from "./ThreadArtifacts.ts";

type ToolName = "Artifact" | "ArtifactData" | "ArtifactComments";
const decodeToolList = Schema.decodeUnknownSync(
  Schema.Struct({ tools: Schema.Array(Schema.Struct({ name: Schema.String })) }),
);
const decodeToolResult = Schema.decodeUnknownSync(Schema.Record(Schema.String, Schema.Unknown));
const decodeAttach = Schema.decodeUnknownSync(Schema.Struct({ key: Schema.String }));
const ArtifactRecord = Schema.Struct({
  id: OpenArtifactId,
  type: OpenArtifactTypeIdSchema,
  owner: Schema.Struct({ harness: Schema.Literal("bottega"), session: ThreadId }),
});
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
  }
>()("bottega/openArtifact/Adapter/OpenArtifact") {}

const unavailable = (cause: unknown) => new ArtifactToolError({ reason: "unavailable", cause });
const outsideThread = () => new ArtifactToolError({ reason: "outside_thread" });
type AttachedSession = {
  readonly session: ThreadId;
  readonly workspace: string;
};

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const http = yield* HttpClient.HttpClient;
  const events = yield* EventSink.EventSinkV2;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const authorization = yield* FeedbackAuthorization;
  const host = yield* ThreadArtifacts.make();
  const home = NodePath.join(config.baseDir, "open-artifact");
  const attachGate = yield* Semaphore.make(1);
  const adapterScope = yield* Effect.scope;
  const run = Effect.runPromiseWith(yield* Effect.context());

  async function connect() {
    const daemon = await startDaemon(home, authorization.daemonEnv);
    try {
      const harness = await connectHarness(daemon, (method, params, signal) => {
        switch (method) {
          case "host.open":
            return run(
              host.onOpen(daemon.origin, params, (threadId, id, type) =>
                verifyCard(daemon.origin, threadId, id, type),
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
    yield* Effect.tryPromise({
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
    const attached = { session: threadId, workspace };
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
      return yield* callDaemon(current, caller, tool, args);
    },
  );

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
      if (
        record.id !== id ||
        record.owner.session !== threadId ||
        (expectedType !== undefined && record.type !== expectedType)
      )
        return yield* new OpenArtifactUnavailableError();
      return record.type;
    },
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
    Effect.timeout("5 seconds"),
    Effect.mapError(() => new OpenArtifactUnavailableError()),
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
    Effect.mapError(() => new OpenArtifactUnavailableError()),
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
    Effect.mapError(() => new OpenArtifactUnavailableError()),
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
  ]);
  yield* events
    .stream({ afterSequence: yield* events.latestSequence().pipe(Effect.orElseSucceed(() => 0)) })
    .pipe(
      Stream.filter(({ event }) => lifecycle.has(event.type)),
      Stream.runForEach(({ event }) => {
        if (event.type === "thread.archived" || event.type === "thread.deleted")
          return detach(event.threadId).pipe(Effect.ignore);
        return SynchronizedRef.get(connection).pipe(
          Effect.flatMap((current) =>
            current?.harness.alive() ? attach(current, event.threadId) : Effect.void,
          ),
          Effect.ignore,
        );
      }),
      Effect.catch(() =>
        Effect.logWarning("Open Artifact could not follow conversation lifecycle"),
      ),
      Effect.forkScoped,
    );
  return OpenArtifact.of({ call, openCard, resolveCard, isLiveServicePort });
});

export const layer = Layer.effect(OpenArtifact, make);
