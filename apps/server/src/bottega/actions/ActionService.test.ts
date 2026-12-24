/**
 * [INPUT]: Real `ActionService` + `ActionStore` backed by real in-memory SQLite (`SqlitePersistence.layerMemory`), real `ProjectMoveFence`, real `ServerSettingsService`, real `DispatchModeLimit` checks, and stateful in-memory thread/project/launch/artifact adapters.
 * [OUTPUT]: Comprehensive server security and behavior test suite covering registration idempotency, stale direct digest rejection, DispatchModeLimit under-lock refusal & claim release, deleted/absent source rejection, projection-level rollback/deletion `removed` events, live target/fence/expiry subscription refreshes, hard-stale open_target rejection, fallbackLaunch mode capping, and interruption-safe receipt reconciliation.
 * [POS]: Core server test suite for Bottega In-Place Action Cards (`apps/server/src/bottega/actions/`).
 * [PROTOCOL]: Update this header when making changes.
 */

import { assert, it } from "@effect/vitest";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  ProjectMoveId,
  type BottegaActionError,
  type BottegaActionErrorCode,
  type BottegaActionStreamEvent,
} from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { isRuntimeModeAbove, type RuntimeMode } from "@t3tools/contracts/providerPolicy";
import * as Cause from "effect/Cause";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as GitWorkflow from "../../git/GitWorkflowService.ts";
import type { McpInvocationScope } from "../../mcp/McpInvocationContext.ts";
import { liveThreadShell } from "../../mcp/McpToolAccess.testkit.ts";
import { OpenArtifact } from "../../openArtifact/Adapter.ts";
import { DispatchModeLimit } from "../../orchestration-v2/DispatchModeLimit.ts";
import * as ThreadLaunchService from "../../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as ProviderRegistry from "../../provider/ProviderRegistry.ts";
import * as ServerSettings from "../../serverSettings.ts";
import {
  ProjectMoveFence,
  layer as projectMoveFenceLayer,
} from "../projectMove/ProjectMoveFence.ts";
import { ActionService, layer as actionServiceLayer, type ActionCaller } from "./ActionService.ts";
import {
  invalidateBottegaActionsForRunWrite,
  invalidateBottegaActionsForThreadWrite,
} from "./ActionStore.ts";

const ENV_ID = EnvironmentId.make("env-test");
const PROJ_MAIN = ProjectId.make("proj-main");
const PROJ_OPS = ProjectId.make("proj-ops");
const THREAD_SRC = ThreadId.make("thread-src");
const THREAD_TGT = ThreadId.make("thread-tgt");
const THREAD_NEW = ThreadId.make("thread-new");
const RUN_1 = RunId.make("run-1");
const RUN_2 = RunId.make("run-2");
const INSTANCE_CODEX = ProviderInstanceId.make("codex");
const ARTIFACT_OWN = OpenArtifactId.make("art_own0000001");
const ARTIFACT_OTHER = OpenArtifactId.make("art_other00001");

const HUMAN_OPERATOR: ActionCaller = {
  kind: "human_client",
  sessionId: "sess-human-1",
  subject: "owner",
  canOperateThread: true,
};

const HUMAN_READONLY: ActionCaller = {
  kind: "human_client",
  sessionId: "sess-guest-1",
  subject: "guest",
  canOperateThread: false,
};

const MCP_CALLER: ActionCaller = {
  kind: "mcp",
  sessionId: "sess-mcp-1",
  subject: "agent",
  canOperateThread: true,
};

class TestDispatchDelayError extends Schema.TaggedError<TestDispatchDelayError>()(
  "TestDispatchDelayError",
  {
    message: Schema.String,
  },
) {}

interface TestHarnessState {
  threads: Map<ThreadId, OrchestrationV2ThreadShell>;
  projects: Map<ProjectId, { id: ProjectId; title: string; workspaceRoot: string }>;
  sentMessages: Array<{ threadId: ThreadId; text: string }>;
  launchedThreads: Array<{
    projectId: ProjectId;
    title: string;
    prompt: string;
    runtimeMode: RuntimeMode | undefined;
    workspaceStrategy: unknown;
  }>;
  sendDelayEffect:
    | ((input: {
        readonly commandId: string;
        readonly messageId: string;
        readonly threadId: ThreadId;
      }) => Effect.Effect<void, TestDispatchDelayError>)
    | null;
  getShellHook: ((id: ThreadId) => Effect.Effect<void>) | null;
  /** Optional simulated effective runtime mode under the command lock (e.g. active full-access turn). */
  effectiveDispatchRuntimeMode: Map<ThreadId, RuntimeMode>;
  gitBranchCalls: number;
  domainEventQueue: Array<OrchestrationV2DomainEvent>;
  emitDomainEvent: ((event: OrchestrationV2DomainEvent) => Effect.Effect<void>) | null;
}

function expectActionFailure(
  exit: Exit.Exit<unknown, BottegaActionError>,
  expectedCode: BottegaActionErrorCode,
): BottegaActionError {
  assert.isTrue(Exit.isFailure(exit));
  if (Exit.isSuccess(exit)) {
    throw new Error(`Expected failure ${expectedCode}, got success`);
  }
  const err = Cause.squash(exit.cause) as BottegaActionError;
  assert.strictEqual(err.code, expectedCode);
  return err;
}

function makeThread(
  id: ThreadId,
  overrides: Partial<OrchestrationV2ThreadShell> = {},
): OrchestrationV2ThreadShell {
  return {
    ...liveThreadShell(id),
    projectId: PROJ_MAIN,
    title: id === THREAD_SRC ? "Morning Briefing" : "Prod On-Call",
    runtimeMode: "auto-accept-edits",
    activeRunId: id === THREAD_SRC ? RUN_1 : null,
    latestRunId: id === THREAD_SRC ? RUN_1 : RUN_2,
    providerInstanceId: INSTANCE_CODEX,
    modelSelection: { instanceId: INSTANCE_CODEX, model: "gpt-5.4" },
    ...overrides,
  };
}

function makeHarness(customize?: (state: TestHarnessState) => void) {
  const state: TestHarnessState = {
    threads: new Map([
      [THREAD_SRC, makeThread(THREAD_SRC)],
      [THREAD_TGT, makeThread(THREAD_TGT, { projectId: PROJ_OPS, title: "Prod On-Call" })],
    ]),
    projects: new Map([
      [PROJ_MAIN, { id: PROJ_MAIN, title: "briefings", workspaceRoot: "/tmp/briefings" }],
      [PROJ_OPS, { id: PROJ_OPS, title: "payments-api", workspaceRoot: "/tmp/payments-api" }],
    ]),
    sentMessages: [],
    launchedThreads: [],
    sendDelayEffect: null,
    getShellHook: null,
    effectiveDispatchRuntimeMode: new Map(),
    gitBranchCalls: 0,
    domainEventQueue: [],
    emitDomainEvent: null,
  };
  customize?.(state);

  const sqlite = SqlitePersistence.layerMemory;
  const fence = projectMoveFenceLayer.pipe(Layer.provide(sqlite));
  const settings = ServerSettings.layerTest({});

  const threadMgmtLayer = Layer.effect(
    ThreadManagementService.ThreadManagementService,
    Effect.gen(function* () {
      const domainPubSub = yield* PubSub.unbounded<OrchestrationV2DomainEvent>();
      state.emitDomainEvent = (event) => PubSub.publish(domainPubSub, event).pipe(Effect.asVoid);

      return {
        getThreadShell: (id: ThreadId) =>
          Effect.gen(function* () {
            if (state.getShellHook) {
              yield* state.getShellHook(id);
            }
            return state.threads.get(id) ?? null;
          }),
        streamDomainEvents: Stream.fromPubSub(domainPubSub),
        sendToThread: (input: {
          readonly commandId: string;
          readonly messageId: string;
          readonly threadId: ThreadId;
          readonly text: string;
        }) =>
          Effect.gen(function* () {
            if (state.sendDelayEffect) {
              yield* state.sendDelayEffect({
                commandId: input.commandId,
                messageId: input.messageId,
                threadId: input.threadId,
              });
            }
            const limit = yield* DispatchModeLimit;
            const shell = state.threads.get(input.threadId);
            const effectiveMode =
              state.effectiveDispatchRuntimeMode.get(input.threadId) ??
              shell?.runtimeMode ??
              "auto-accept-edits";
            if (limit !== undefined && isRuntimeModeAbove(effectiveMode, limit.runtimeMode)) {
              if (limit.refused !== undefined) {
                yield* Ref.set(limit.refused, {
                  threadId: input.threadId,
                  runtimeMode: effectiveMode,
                  interactionMode: "default" as const,
                  mode: "runtime" as const,
                });
              }
              return yield* new (class extends Data.TaggedError("TestDispatchModeLimitError")<{
                readonly message: string;
              }> {})({ message: "DispatchModeLimit exceeded" });
            }
            state.sentMessages.push({
              threadId: input.threadId,
              text: input.text,
            });
            return {
              run: { id: RunId.make(`run-sent-${state.sentMessages.length}`) },
              delivery: "started",
            } as never;
          }),
      } as unknown as ThreadManagementService.ThreadManagementService["Service"];
    }),
  );

  const threadLaunchFake = {
    isNonGitProject: () => Effect.succeed(false),
    resolveClientWorkspaceStrategy: (arg: { readonly workspaceStrategy: unknown }) =>
      Effect.succeed(arg.workspaceStrategy as never),
    launch: (input: {
      readonly projectId: ProjectId;
      readonly title?: string | undefined;
      readonly initialMessage?: { readonly text?: string } | undefined;
      readonly runtimeMode?: RuntimeMode | undefined;
      readonly workspaceStrategy?: unknown;
    }) =>
      Effect.sync(() => {
        state.launchedThreads.push({
          projectId: input.projectId,
          title: input.title ?? "",
          prompt: input.initialMessage?.text ?? "",
          runtimeMode: input.runtimeMode,
          workspaceStrategy: input.workspaceStrategy,
        });
        return {
          threadId: THREAD_NEW,
          runId: RunId.make("run-launched-1"),
        } as never;
      }),
  } as unknown as ThreadLaunchService.ThreadLaunchService["Service"];

  const projectFake = {
    getById: (id: ProjectId) => {
      const found = state.projects.get(id);
      return Effect.succeed(found ? Option.some(found as never) : Option.none());
    },
  } as unknown as ProjectService.ProjectService["Service"];

  const providerRegistryFake = {
    getProviders: Effect.succeed([
      {
        instanceId: INSTANCE_CODEX,
        enabled: true,
        models: [
          {
            slug: "gpt-5.4",
            name: "GPT-5.4",
            capabilities: { contextWindowTokens: 100_000 },
          },
        ],
      },
    ] as never),
  } as unknown as ProviderRegistry.ProviderRegistry["Service"];

  const gitWorkflowFake = {
    currentBranch: () =>
      Effect.sync(() => {
        state.gitBranchCalls += 1;
        return "main";
      }),
  } as unknown as GitWorkflow.GitWorkflowService["Service"];

  const openArtifactFake = {
    isArtifactAuthorizedForThread: ({
      artifactId,
    }: {
      readonly artifactId: typeof OpenArtifactId.Type;
    }) => Effect.succeed(artifactId === ARTIFACT_OWN),
    inspectArtifact: (id: typeof OpenArtifactId.Type) =>
      Effect.succeed(
        id === ARTIFACT_OWN
          ? ({
              id: ARTIFACT_OWN,
              title: "Daily Report",
              projectId: PROJ_MAIN,
              threadId: THREAD_SRC,
            } as never)
          : id === ARTIFACT_OTHER
            ? ({
                id: ARTIFACT_OTHER,
                title: "Other Project Report",
                projectId: PROJ_OPS,
                threadId: THREAD_TGT,
              } as never)
            : null,
      ),
  } as unknown as OpenArtifact["Service"];

  const serverEnvFake = {
    getEnvironmentId: Effect.succeed(ENV_ID),
  } as unknown as ServerEnvironment.ServerEnvironment["Service"];

  const deps = Layer.mergeAll(
    sqlite,
    fence,
    settings,
    Layer.succeed(ServerEnvironment.ServerEnvironment, serverEnvFake),
    threadMgmtLayer,
    Layer.succeed(ThreadLaunchService.ThreadLaunchService, threadLaunchFake),
    Layer.succeed(ProjectService.ProjectService, projectFake),
    Layer.succeed(ProviderRegistry.ProviderRegistry, providerRegistryFake),
    Layer.succeed(GitWorkflow.GitWorkflowService, gitWorkflowFake),
    Layer.succeed(OpenArtifact, openArtifactFake),
  );

  const serviceLayer = actionServiceLayer.pipe(Layer.provideMerge(deps));
  return { state, layer: serviceLayer };
}

const mainThreadScope: McpInvocationScope = {
  environmentId: ENV_ID,
  requestNamespace: "test-ns",
  thread: {
    threadId: THREAD_SRC,
    providerSessionId: "sess-1",
    providerInstanceId: INSTANCE_CODEX,
  },
  client: undefined,
  issuedAt: 0,
  capabilities: new Set(),
};

const subagentScope: McpInvocationScope = {
  environmentId: ENV_ID,
  requestNamespace: "test-ns",
  thread: {
    threadId: THREAD_SRC,
    providerSessionId: "sess-sub-1",
    providerInstanceId: INSTANCE_CODEX,
    subagent: true,
  },
  client: undefined,
  issuedAt: 0,
  capabilities: new Set(),
};

it.effect(
  "registers idempotently by (sourceThreadId, sourceRunId, declaredKey), rejects stale direct digests, and reads lightweight context usage without running Git for healthy sends",
  () => {
    const { state, layer } = makeHarness();
    return Effect.gen(function* () {
      const actions = yield* ActionService;
      const sql = yield* SqlClient.SqlClient;

      // Seed real provider_thread context usage row for THREAD_TGT (no full thread projection needed).
      yield* sql`
        INSERT INTO orchestration_v2_projection_provider_threads (
          provider_thread_id, thread_id, owner_node_id, provider, provider_session_id,
          status, first_run_ordinal, last_run_ordinal, updated_at, payload_json,
          driver, provider_instance_id
        ) VALUES (
          'pt-tgt-1', ${THREAD_TGT}, NULL, 'codex', 'ps-1',
          'idle', 1, 1, '2026-12-24T00:00:00.000Z',
          ${JSON.stringify({ contextUsage: { usedTokens: 45_000, maxTokens: 100_000 } })},
          'codex', 'codex'
        )
      `;

      // Subagent caller is refused
      const subagentExit = yield* Effect.exit(
        actions.registerActions(subagentScope, {
          actions: [
            {
              key: "k1",
              label: "Run checks",
              action: { kind: "followup_prompt", prompt: "Run unit tests" },
            },
          ],
        }),
      );
      expectActionFailure(subagentExit, "FORBIDDEN");

      // Foreign artifact binding is refused
      const foreignArtifactExit = yield* Effect.exit(
        actions.registerActions(mainThreadScope, {
          artifactId: ARTIFACT_OTHER,
          actions: [
            {
              key: "k1",
              label: "Run checks",
              action: { kind: "followup_prompt", prompt: "Run unit tests" },
            },
          ],
        }),
      );
      expectActionFailure(foreignArtifactExit, "FORBIDDEN");

      const first = yield* actions.registerActions(mainThreadScope, {
        artifactId: ARTIFACT_OWN,
        actions: [
          {
            key: "alert_ops",
            label: "Forward alert",
            action: {
              kind: "send_to_thread",
              threadId: THREAD_TGT,
              message: "Check p99 latency spike",
            },
          },
        ],
      });
      const firstView = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;
      const firstDigest = firstView.payloadDigest;
      assert.strictEqual(firstView.targetContextUsage?.percent, 45);
      // Healthy send_to_thread must NOT run Git branch queries (F19).
      assert.strictEqual(state.gitBranchCalls, 0);

      // Re-registering the same key updates the payload while keeping the same actionId.
      const second = yield* actions.registerActions(mainThreadScope, {
        artifactId: ARTIFACT_OWN,
        actions: [
          {
            key: "alert_ops",
            label: "Forward alert (updated)",
            action: {
              kind: "send_to_thread",
              threadId: THREAD_TGT,
              message: "Check p99 latency spike now",
            },
          },
        ],
      });
      assert.strictEqual(second.registered[0]!.actionId, first.registered[0]!.actionId);

      // Stale direct request with the old digest MUST fail with PAYLOAD_DIGEST_MISMATCH and 0 dispatches (F1).
      const staleDirectExit = yield* Effect.exit(
        actions.execute(HUMAN_OPERATOR, {
          actionId: first.registered[0]!.actionId,
          executionIntent: "direct",
          payloadDigest: firstDigest,
          clientRequestId: "req-stale-direct-1",
          surface: "chat",
        }),
      );
      const mismatchErr = expectActionFailure(staleDirectExit, "PAYLOAD_DIGEST_MISMATCH");
      assert.strictEqual(mismatchErr.action?.label, "Forward alert (updated)");
      assert.strictEqual(state.sentMessages.length, 0);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "enforces DispatchModeLimit under lock, binds preview confirmation to reviewed permissions, and verifies payloadDigest",
  () => {
    const { state, layer } = makeHarness();
    return Effect.gen(function* () {
      const actions = yield* ActionService;

      const reg = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "send_ops",
            label: "Send diagnostic",
            action: {
              kind: "send_to_thread",
              threadId: THREAD_TGT,
              message: "Run diagnostic script",
            },
          },
        ],
      });
      const actionId = reg.registered[0]!.actionId;
      const initial = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;
      assert.strictEqual(initial.requiresPreview, false);

      // Simulate an active full-access turn steering race AFTER preflight (shell still shows auto-accept-edits) (F2).
      state.effectiveDispatchRuntimeMode.set(THREAD_TGT, "full-access");
      const underLockRefusalExit = yield* Effect.exit(
        actions.execute(HUMAN_OPERATOR, {
          actionId,
          executionIntent: "direct",
          payloadDigest: initial.payloadDigest,
          clientRequestId: "req-lock-race-1",
          surface: "chat",
        }),
      );
      const underLockErr = expectActionFailure(underLockRefusalExit, "PREVIEW_REQUIRED");
      assert.strictEqual(underLockErr.action?.requiresPreview, true);
      assert.strictEqual(underLockErr.action?.targetRuntimeMode, "full-access");
      assert.strictEqual(underLockErr.action?.status, "idle");
      assert.strictEqual(state.sentMessages.length, 0);

      // Preview confirmed with stale lower reviewed mode ("auto") is rejected when effective mode is "full-access" (F5).
      const staleReviewedExit = yield* Effect.exit(
        actions.execute(HUMAN_OPERATOR, {
          actionId,
          executionIntent: "preview_confirmed",
          payloadDigest: initial.payloadDigest,
          clientRequestId: "req-lock-race-2",
          surface: "chat",
          editedMessage: "Approved diagnostic",
          expectedTargetRuntimeMode: "auto",
        }),
      );
      expectActionFailure(staleReviewedExit, "PREVIEW_REQUIRED");
      assert.strictEqual(state.sentMessages.length, 0);

      // P0 boundary: normal send_to_thread rejects editedTitle / launchOptions
      const p0BoundaryExit = yield* Effect.exit(
        actions.execute(HUMAN_OPERATOR, {
          actionId,
          executionIntent: "preview_confirmed",
          payloadDigest: initial.payloadDigest,
          clientRequestId: "req-toctou-p0",
          surface: "chat",
          editedTitle: "Not allowed on send_to_thread",
        }),
      );
      expectActionFailure(p0BoundaryExit, "INVALID_REQUEST");

      // Human preview_confirmed with matching effective reviewed mode ("full-access") succeeds
      const confirmed = yield* actions.execute(HUMAN_OPERATOR, {
        actionId,
        executionIntent: "preview_confirmed",
        payloadDigest: initial.payloadDigest,
        clientRequestId: "req-toctou-3",
        surface: "chat",
        editedMessage: "Approved diagnostic command",
        expectedTargetRuntimeMode: "full-access",
      });
      assert.strictEqual(confirmed.action.status, "done");
      assert.deepStrictEqual(state.sentMessages, [
        { threadId: THREAD_TGT, text: "Approved diagnostic command" },
      ]);

      // Idempotent retry with same clientRequestId returns cached result without double-sending
      const replay = yield* actions.execute(HUMAN_OPERATOR, {
        actionId,
        executionIntent: "preview_confirmed",
        payloadDigest: initial.payloadDigest,
        clientRequestId: "req-toctou-3",
        surface: "chat",
        editedMessage: "Approved diagnostic command",
        expectedTargetRuntimeMode: "full-access",
      });
      assert.strictEqual(replay.action.status, "done");
      assert.strictEqual(state.sentMessages.length, 1);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "enforces human-only checks, keeps healthy open_target repeatable, and rejects hard-stale open_target",
  () => {
    const { state, layer } = makeHarness();
    return Effect.gen(function* () {
      const actions = yield* ActionService;

      const reg = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "open_doc",
            label: "Open report",
            action: {
              kind: "open_target",
              target: { type: "open_artifact", artifactId: ARTIFACT_OWN },
            },
          },
          {
            key: "open_thread",
            label: "Open target thread",
            action: {
              kind: "open_target",
              target: { type: "thread", threadId: THREAD_TGT },
            },
          },
          {
            key: "follow",
            label: "Run tests",
            action: { kind: "followup_prompt", prompt: "Run tests" },
          },
        ],
      });
      const openId = reg.registered[0]!.actionId;
      const openThreadId = reg.registered[1]!.actionId;
      const followId = reg.registered[2]!.actionId;
      const views = yield* actions.listForScope({ threadId: THREAD_SRC });
      const openView = views.find((v) => v.actionId === openId)!;
      const openThreadView = views.find((v) => v.actionId === openThreadId)!;
      const followView = views.find((v) => v.actionId === followId)!;

      // MCP caller and read-only guest are refused
      expectActionFailure(
        yield* Effect.exit(
          actions.execute(MCP_CALLER, {
            actionId: openId,
            executionIntent: "direct",
            payloadDigest: openView.payloadDigest,
            clientRequestId: "req-mcp-1",
            surface: "chat",
          }),
        ),
        "FORBIDDEN",
      );
      expectActionFailure(
        yield* Effect.exit(
          actions.execute(HUMAN_READONLY, {
            actionId: followId,
            executionIntent: "direct",
            payloadDigest: followView.payloadDigest,
            clientRequestId: "req-guest-1",
            surface: "chat",
          }),
        ),
        "FORBIDDEN",
      );

      // Healthy open_target is repeatable and stays idle
      const firstOpen = yield* actions.execute(HUMAN_OPERATOR, {
        actionId: openId,
        executionIntent: "direct",
        payloadDigest: openView.payloadDigest,
        clientRequestId: "req-open-1",
        surface: "chat",
      });
      assert.strictEqual(firstOpen.action.status, "idle");

      const secondOpen = yield* actions.execute(HUMAN_OPERATOR, {
        actionId: openId,
        executionIntent: "direct",
        payloadDigest: openView.payloadDigest,
        clientRequestId: "req-open-2",
        surface: "chat",
      });
      assert.strictEqual(secondOpen.action.status, "idle");

      // Hard-stale open_target (deleted thread) MUST be rejected with TARGET_UNAVAILABLE (F13)
      state.threads.delete(THREAD_TGT);
      expectActionFailure(
        yield* Effect.exit(
          actions.execute(HUMAN_OPERATOR, {
            actionId: openThreadId,
            executionIntent: "direct",
            payloadDigest: openThreadView.payloadDigest,
            clientRequestId: "req-open-deleted",
            surface: "chat",
          }),
        ),
        "TARGET_UNAVAILABLE",
      );
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "caps fallbackLaunch default runtime mode when a full-access target archives and streams ProjectMoveFence changes",
  () => {
    const { state, layer } = makeHarness((s) => {
      s.threads.set(
        THREAD_TGT,
        makeThread(THREAD_TGT, { projectId: PROJ_OPS, runtimeMode: "full-access" }),
      );
    });
    return Effect.gen(function* () {
      const actions = yield* ActionService;
      const fence = yield* ProjectMoveFence;

      const reg = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "ops_alert",
            label: "Investigate checkout",
            action: {
              kind: "send_to_thread",
              threadId: THREAD_TGT,
              message: "Please inspect checkout 502s",
            },
          },
        ],
      });
      const actionId = reg.registered[0]!.actionId;

      const eventsQueue = yield* Queue.unbounded<BottegaActionStreamEvent>();
      const streamFiber = yield* Stream.runForEach(
        actions.subscribe({ threadId: THREAD_SRC }),
        (event) => Queue.offer(eventsQueue, event).pipe(Effect.asVoid),
      ).pipe(Effect.forkChild);
      const snap = yield* Queue.take(eventsQueue);
      assert.strictEqual(snap.kind, "snapshot");

      // Archive the full-access target thread -> fallback view MUST cap default runtime mode to auto-accept-edits (F6)
      state.threads.set(
        THREAD_TGT,
        makeThread(THREAD_TGT, {
          projectId: PROJ_OPS,
          runtimeMode: "full-access",
          archivedAt: DateTime.makeUnsafe("2026-12-24T08:30:00.000Z"),
        }),
      );
      const staleView = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;
      assert.strictEqual(staleView.staleness.kind, "hard");
      assert.strictEqual(staleView.staleness.fallbackProjectId, PROJ_OPS);
      assert.strictEqual(staleView.targetRuntimeMode, "auto-accept-edits");

      // Fence target project -> mounted subscription receives live hard-stale fenced refresh (F5)
      yield* fence.setMoving({
        projectId: PROJ_OPS,
        workspaceRoot: "/tmp/payments-api",
        moveId: ProjectMoveId.make("pm_test_1"),
        targetEnvironmentId: EnvironmentId.make("env-remote"),
        targetLabel: "Office Mac",
      });
      const fencedEvent = yield* Queue.take(eventsQueue);
      assert.strictEqual(fencedEvent.kind, "upsert");
      if (fencedEvent.kind === "upsert") {
        assert.strictEqual(fencedEvent.action.staleness.fallbackProjectId, null);
      }

      // Cancel move (clear fence) -> mounted subscription receives live recovery refresh (F5)
      yield* fence.clearMoving(PROJ_OPS);
      const recoveredEvent = yield* Queue.take(eventsQueue);
      assert.strictEqual(recoveredEvent.kind, "upsert");
      if (recoveredEvent.kind === "upsert") {
        assert.strictEqual(recoveredEvent.action.staleness.fallbackProjectId, PROJ_OPS);
      }

      const launched = yield* actions.execute(HUMAN_OPERATOR, {
        actionId,
        executionIntent: "preview_confirmed",
        payloadDigest: staleView.payloadDigest,
        clientRequestId: "req-fb-ok",
        surface: "chat",
        fallbackLaunch: true,
        editedTitle: "Checkout 502 triage",
        editedMessage: "Inspect checkout 502s with fresh thread",
        launchOptions: {
          runtimeMode: "auto-accept-edits",
          workspaceStrategy: { type: "worktree", baseRef: "main" },
        },
      });
      assert.strictEqual(launched.action.status, "done");
      assert.strictEqual(launched.result.targetThreadId, THREAD_NEW);
      assert.strictEqual(state.launchedThreads[0]!.runtimeMode, "auto-accept-edits");

      yield* Fiber.interrupt(streamFiber);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "rejects absent/deleted source threads immediately and publishes removed events on rollback and deletion",
  () => {
    const { state, layer } = makeHarness();
    return Effect.gen(function* () {
      const actions = yield* ActionService;
      const sql = yield* SqlClient.SqlClient;

      const eventsQueue = yield* Queue.unbounded<BottegaActionStreamEvent>();
      const streamFiber = yield* Stream.runForEach(
        actions.subscribe({ threadId: THREAD_SRC }),
        (event) => Queue.offer(eventsQueue, event).pipe(Effect.asVoid),
      ).pipe(Effect.forkChild);

      const initialSnapshot = yield* Queue.take(eventsQueue);
      assert.strictEqual(initialSnapshot.kind, "snapshot");

      const reg = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "follow_1",
            label: "Step 1",
            action: { kind: "followup_prompt", prompt: "Do step 1" },
          },
        ],
      });
      const actionId1 = reg.registered[0]!.actionId;
      const upsertEvent = yield* Queue.take(eventsQueue);
      assert.strictEqual(upsertEvent.kind, "upsert");

      // Projection rollback write + domain event broadcasts `removed` to active subscribers (F4).
      yield* invalidateBottegaActionsForRunWrite(
        sql,
        THREAD_SRC,
        RUN_1,
        "2026-12-24T10:00:00.000Z",
      );
      yield* state.emitDomainEvent!({
        type: "run.updated",
        threadId: THREAD_SRC,
        occurredAt: DateTime.makeUnsafe("2026-12-24T10:00:00.000Z"),
        payload: { id: RUN_1, threadId: THREAD_SRC, status: "rolled_back" },
      } as unknown as OrchestrationV2DomainEvent);

      const removedByRollback = yield* Queue.take(eventsQueue);
      assert.strictEqual(removedByRollback.kind, "removed");
      if (removedByRollback.kind === "removed") {
        assert.deepStrictEqual(removedByRollback.actionIds, [actionId1]);
      }
      assert.strictEqual((yield* actions.listForScope({ threadId: THREAD_SRC })).length, 0);

      // Re-register a second action, then remove source shell BEFORE maintenance runs (F3).
      const reg2 = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "follow_2",
            label: "Step 2",
            action: { kind: "followup_prompt", prompt: "Do step 2" },
          },
        ],
      });
      const actionId2 = reg2.registered[0]!.actionId;
      const view2 = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;
      yield* Queue.take(eventsQueue);

      // Source thread vanishes (deleted shell returning null before maintenance runs)
      state.threads.delete(THREAD_SRC);
      assert.strictEqual((yield* actions.listForScope({ threadId: THREAD_SRC })).length, 0);
      expectActionFailure(
        yield* Effect.exit(
          actions.execute(HUMAN_OPERATOR, {
            actionId: actionId2,
            executionIntent: "direct",
            payloadDigest: view2.payloadDigest,
            clientRequestId: "req-deleted-src",
            surface: "chat",
          }),
        ),
        "NOT_FOUND",
      );

      // Projection deletion write + domain event broadcasts `removed` (F3, F4)
      yield* invalidateBottegaActionsForThreadWrite(sql, THREAD_SRC, "2026-12-24T10:05:00.000Z");
      yield* state.emitDomainEvent!({
        type: "thread.deleted",
        threadId: THREAD_SRC,
        occurredAt: DateTime.makeUnsafe("2026-12-24T10:05:00.000Z"),
        payload: {},
      } as unknown as OrchestrationV2DomainEvent);
      const removedByDelete = yield* Queue.take(eventsQueue);
      assert.strictEqual(removedByDelete.kind, "removed");
      if (removedByDelete.kind === "removed") {
        assert.isTrue(removedByDelete.actionIds.includes(actionId2));
      }

      yield* Fiber.interrupt(streamFiber);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "prevents concurrent double execution and releases/reconciles claim cleanly when an in-flight request is interrupted",
  () => {
    const { state, layer } = makeHarness();
    return Effect.gen(function* () {
      const actions = yield* ActionService;

      const reg = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "concurrent_send",
            label: "Send once",
            action: {
              kind: "send_to_thread",
              threadId: THREAD_TGT,
              message: "Run once only",
            },
          },
        ],
      });
      const actionId = reg.registered[0]!.actionId;
      const action = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;

      const entered = yield* Deferred.make<void>();
      const neverCompletes = yield* Deferred.make<void>();
      state.sendDelayEffect = () =>
        Deferred.succeed(entered, undefined).pipe(Effect.andThen(Deferred.await(neverCompletes)));

      const firstFiber = yield* actions
        .execute(HUMAN_OPERATOR, {
          actionId,
          executionIntent: "direct",
          payloadDigest: action.payloadDigest,
          clientRequestId: "req-conc-1",
          surface: "chat",
        })
        .pipe(Effect.forkChild);

      yield* Deferred.await(entered);

      // Concurrent caller gets ALREADY_EXECUTING while first is in flight
      expectActionFailure(
        yield* Effect.exit(
          actions.execute(HUMAN_OPERATOR, {
            actionId,
            executionIntent: "direct",
            payloadDigest: action.payloadDigest,
            clientRequestId: "req-conc-2",
            surface: "chat",
          }),
        ),
        "ALREADY_EXECUTING",
      );

      // Interrupt the first blocked request -> claim MUST be released back to `idle` (never permanently stuck in `executing`) (F7)
      yield* Fiber.interrupt(firstFiber);
      const afterInterrupt = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;
      assert.strictEqual(afterInterrupt.status, "idle");

      // Subsequent retry succeeds cleanly
      state.sendDelayEffect = null;
      const retried = yield* actions.execute(HUMAN_OPERATOR, {
        actionId,
        executionIntent: "direct",
        payloadDigest: action.payloadDigest,
        clientRequestId: "req-conc-3",
        surface: "chat",
      });
      assert.strictEqual(retried.action.status, "done");
      assert.strictEqual(state.sentMessages.length, 1);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "enforces required reviewed mode on confirmed sends, ProjectMoveFence on open_target, and rejects post-rollback registrations and invalidated completions",
  () => {
    const { state, layer } = makeHarness();
    return Effect.gen(function* () {
      const actions = yield* ActionService;
      const fence = yield* ProjectMoveFence;
      const sql = yield* SqlClient.SqlClient;

      // F2: preview_confirmed send without expectedTargetRuntimeMode is rejected even on full-access.
      state.threads.set(
        THREAD_TGT,
        makeThread(THREAD_TGT, { projectId: PROJ_OPS, runtimeMode: "full-access" }),
      );
      const regSend = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "send_req_mode",
            label: "Send check",
            action: { kind: "send_to_thread", threadId: THREAD_TGT, message: "Check status" },
          },
        ],
      });
      const sendId = regSend.registered[0]!.actionId;
      const sendView = (yield* actions.listForScope({ threadId: THREAD_SRC })).find(
        (a) => a.actionId === sendId,
      )!;

      expectActionFailure(
        yield* Effect.exit(
          actions.execute(HUMAN_OPERATOR, {
            actionId: sendId,
            executionIntent: "preview_confirmed",
            payloadDigest: sendView.payloadDigest,
            clientRequestId: "req-missing-mode",
            surface: "chat",
          }),
        ),
        "PREVIEW_REQUIRED",
      );
      expectActionFailure(
        yield* Effect.exit(
          actions.execute(HUMAN_OPERATOR, {
            actionId: sendId,
            executionIntent: "preview_confirmed",
            payloadDigest: sendView.payloadDigest,
            clientRequestId: "req-null-mode",
            surface: "chat",
            expectedTargetRuntimeMode: null,
          }),
        ),
        "PREVIEW_REQUIRED",
      );
      assert.strictEqual(state.sentMessages.length, 0);

      // F13: open_target respects ProjectMoveFence on both resolution and execution.
      const regOpen = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "open_ops_thread",
            label: "Open ops thread",
            action: { kind: "open_target", target: { type: "thread", threadId: THREAD_TGT } },
          },
        ],
      });
      const openId = regOpen.registered[0]!.actionId;
      yield* fence.setMoving({
        projectId: PROJ_OPS,
        moveId: ProjectMoveId.make("move-open-target"),
        targetEnvironmentId: EnvironmentId.make("env-remote"),
        targetLabel: "Office Mac",
        workspaceRoot: "/tmp/payments-api",
      });
      const fencedOpenView = (yield* actions.listForScope({ threadId: THREAD_SRC })).find(
        (a) => a.actionId === openId,
      )!;
      assert.strictEqual(fencedOpenView.staleness.kind, "hard");
      assert.strictEqual(fencedOpenView.staleness.reason, "project_moving");
      expectActionFailure(
        yield* Effect.exit(
          actions.execute(HUMAN_OPERATOR, {
            actionId: openId,
            executionIntent: "direct",
            payloadDigest: fencedOpenView.payloadDigest,
            clientRequestId: "req-open-fenced",
            surface: "chat",
          }),
        ),
        "TARGET_FENCED",
      );
      yield* fence.clearMoving(PROJ_OPS);

      // F4 (part A): registration fails when source run was already rolled back in projection_runs.
      yield* sql`
        INSERT INTO orchestration_v2_projection_runs (
          run_id, thread_id, ordinal, provider, provider_thread_id, status, requested_at, payload_json
        ) VALUES (
          ${RUN_1}, ${THREAD_SRC}, 1, 'codex', NULL, 'rolled_back', '2026-12-24T10:00:00.000Z', '{}'
        )
      `;
      expectActionFailure(
        yield* Effect.exit(
          actions.registerActions(mainThreadScope, {
            actions: [
              {
                key: "after_rollback_key",
                label: "Should reject",
                action: { kind: "followup_prompt", prompt: "Never insert" },
              },
            ],
          }),
        ),
        "FORBIDDEN",
      );
      const afterRollbackRows = yield* sql<{ readonly count: number }>`
        SELECT COUNT(*) AS count FROM bottega_actions WHERE declared_key = 'after_rollback_key'
      `;
      assert.strictEqual(afterRollbackRows[0]?.count, 0);

      // F4 (part B): completing an action invalidated mid-execution fails with NOT_FOUND and never
      // returns a synthetic `done` action.
      state.sendDelayEffect = () =>
        invalidateBottegaActionsForThreadWrite(sql, THREAD_SRC, "2026-12-24T10:06:00.000Z").pipe(
          Effect.asVoid,
          Effect.orDie,
        );
      const invalidatedExit = yield* Effect.exit(
        actions.execute(HUMAN_OPERATOR, {
          actionId: sendId,
          executionIntent: "preview_confirmed",
          payloadDigest: sendView.payloadDigest,
          clientRequestId: "req-invalidated-mid-exec",
          surface: "chat",
          expectedTargetRuntimeMode: "full-access",
        }),
      );
      const invalidatedErr = expectActionFailure(invalidatedExit, "NOT_FOUND");
      assert.strictEqual(invalidatedErr.action, undefined);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "protects post-claim shell reads from interruption, reconciles typed post-commit steer failures with run_id, and prevents delayed refreshes from overwriting done",
  () => {
    const { state, layer } = makeHarness();
    return Effect.gen(function* () {
      const actions = yield* ActionService;
      const sql = yield* SqlClient.SqlClient;

      const reg = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "post_claim_guard",
            label: "Send safely",
            action: { kind: "send_to_thread", threadId: THREAD_TGT, message: "Deliver once" },
          },
        ],
      });
      const actionId = reg.registered[0]!.actionId;
      const action = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;

      // F7 (part A): Interrupting during post-claim resolveActionView / shell read releases claim.
      const enteredPostClaimRead = yield* Deferred.make<void>();
      const holdPostClaimRead = yield* Deferred.make<void>();
      let readCount = 0;
      state.getShellHook = (id) => {
        if (id !== THREAD_TGT) return Effect.void;
        readCount += 1;
        // 1st read is pre-claim resolveActionView; 2nd read is post-claim executingView resolution.
        if (readCount === 2) {
          return Deferred.succeed(enteredPostClaimRead, undefined).pipe(
            Effect.andThen(Deferred.await(holdPostClaimRead)),
          );
        }
        return Effect.void;
      };

      const interruptedFiber = yield* actions
        .execute(HUMAN_OPERATOR, {
          actionId,
          executionIntent: "direct",
          payloadDigest: action.payloadDigest,
          clientRequestId: "req-post-claim-interrupt",
          surface: "chat",
        })
        .pipe(Effect.forkChild);

      yield* Deferred.await(enteredPostClaimRead);
      yield* Fiber.interrupt(interruptedFiber);
      state.getShellHook = null;

      const afterPostClaimInterrupt = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;
      assert.strictEqual(afterPostClaimInterrupt.status, "idle");

      // F7 (part B) + F24: Typed failure AFTER command acceptance & steer message projection
      // reconciles to `done` with the steered run_id (never `failed`, preventing duplicate sends).
      const steeredRunId = RunId.make("run_existing_steered");
      state.sendDelayEffect = ({ commandId, messageId, threadId }) =>
        Effect.gen(function* () {
          yield* sql`
            INSERT INTO orchestration_v2_command_receipts (
              command_id, thread_id, command_type, accepted_at, result_sequence, status, error
            ) VALUES (
              ${commandId}, ${threadId}, 'message.send', '2026-12-24T10:00:00.000Z', 1, 'accepted', NULL
            )
          `.pipe(Effect.orDie);
          yield* sql`
            INSERT INTO orchestration_v2_projection_messages (
              message_id, thread_id, run_id, node_id, role, streaming, created_at, updated_at, payload_json
            ) VALUES (
              ${messageId}, ${threadId}, ${steeredRunId}, NULL, 'user', 0, '2026-12-24T10:00:00.000Z', '2026-12-24T10:00:00.000Z', '{}'
            )
          `.pipe(Effect.orDie);
          return yield* new TestDispatchDelayError({
            message: "Post-commit projection read failed",
          });
        });

      const reconciled = yield* actions.execute(HUMAN_OPERATOR, {
        actionId,
        executionIntent: "direct",
        payloadDigest: action.payloadDigest,
        clientRequestId: "req-reconcile-steer",
        surface: "chat",
      });
      assert.strictEqual(reconciled.action.status, "done");
      assert.strictEqual(reconciled.result.targetRunId, steeredRunId);
      state.sendDelayEffect = null;

      // F23: Delayed metadata refresh paused while a second action executes `executing -> done`
      // never overwrites `done` with stale `idle` on the subscription stream.
      const reg2 = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "race_refresh",
            label: "Race refresh",
            action: { kind: "send_to_thread", threadId: THREAD_TGT, message: "No regression" },
          },
        ],
      });
      const action2Id = reg2.registered[0]!.actionId;
      const action2 = (yield* actions.listForScope({ threadId: THREAD_SRC })).find(
        (a) => a.actionId === action2Id,
      )!;

      const streamEvents = yield* Queue.unbounded<BottegaActionStreamEvent>();
      const subFiber = yield* actions.subscribe({ threadId: THREAD_SRC }).pipe(
        Stream.runForEach((ev) => Queue.offer(streamEvents, ev)),
        Effect.forkChild,
      );
      yield* Queue.take(streamEvents); // snapshot

      const refreshPaused = yield* Deferred.make<void>();
      const resumeRefresh = yield* Deferred.make<void>();
      let pausedOnce = false;
      state.getShellHook = (id) => {
        if (id === THREAD_TGT && !pausedOnce) {
          pausedOnce = true;
          return Deferred.succeed(refreshPaused, undefined).pipe(
            Effect.andThen(Deferred.await(resumeRefresh)),
          );
        }
        return Effect.void;
      };

      // Trigger metadata refresh, let it pause after reading `idle` row.
      yield* state.emitDomainEvent!({
        type: "thread.metadata-updated",
        threadId: THREAD_TGT,
        occurredAt: DateTime.makeUnsafe("2026-12-24T10:07:00.000Z"),
        payload: {},
      } as unknown as OrchestrationV2DomainEvent);
      yield* Deferred.await(refreshPaused);

      // Now execute action2 to completion while the refresh is still paused.
      yield* actions.execute(HUMAN_OPERATOR, {
        actionId: action2Id,
        executionIntent: "direct",
        payloadDigest: action2.payloadDigest,
        clientRequestId: "req-race-exec",
        surface: "chat",
      });

      // Unblock the delayed refresh and let it settle.
      yield* Deferred.succeed(resumeRefresh, undefined);
      yield* Effect.yieldNow;
      yield* Effect.yieldNow;
      state.getShellHook = null;

      const collected = yield* Queue.clear(streamEvents);
      const action2Statuses = collected
        .filter(
          (ev): ev is Extract<BottegaActionStreamEvent, { kind: "upsert" }> =>
            ev.kind === "upsert" && ev.action.actionId === action2Id,
        )
        .map((ev) => ev.action.status);
      assert.deepStrictEqual(action2Statuses, ["executing", "done"]);
      yield* Fiber.interrupt(subFiber);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "fires expiry updates for multiple simultaneous expiring cards and never leaks across re-scoped artifact subscriptions",
  () => {
    const { layer } = makeHarness();
    return Effect.gen(function* () {
      const actions = yield* ActionService;
      const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
      const expiresSoon = DateTime.formatIso(DateTime.makeUnsafe(nowMs + 1_000));

      // F5: Two cards expiring together must BOTH push expired upsert updates.
      const regBoth = yield* actions.registerActions(mainThreadScope, {
        expiresAt: expiresSoon,
        actions: [
          {
            key: "exp_a",
            label: "Expiring A",
            action: { kind: "followup_prompt", prompt: "Prompt A" },
          },
          {
            key: "exp_b",
            label: "Expiring B",
            action: { kind: "followup_prompt", prompt: "Prompt B" },
          },
        ],
      });
      const [idA, idB] = regBoth.registered.map((r) => r.actionId) as [string, string];

      const threadQueue = yield* Queue.unbounded<BottegaActionStreamEvent>();
      const threadSub = yield* actions.subscribe({ threadId: THREAD_SRC }).pipe(
        Stream.runForEach((ev) => Queue.offer(threadQueue, ev)),
        Effect.forkChild,
      );
      yield* Queue.take(threadQueue); // snapshot

      // F21: Artifact-bound action re-registered without artifactId must emit `removed` to the
      // old artifact subscriber and NEVER leak its expiry refresh into the old artifact scope.
      const regArt = yield* actions.registerActions(mainThreadScope, {
        artifactId: ARTIFACT_OWN,
        expiresAt: expiresSoon,
        actions: [
          {
            key: "art_scoped",
            label: "Artifact action",
            action: { kind: "followup_prompt", prompt: "Original artifact prompt" },
          },
        ],
      });
      const artActionId = regArt.registered[0]!.actionId;
      yield* Queue.take(threadQueue); // upsert for art_scoped

      const artifactQueue = yield* Queue.unbounded<BottegaActionStreamEvent>();
      const artifactSub = yield* actions.subscribe({ artifactId: ARTIFACT_OWN }).pipe(
        Stream.runForEach((ev) => Queue.offer(artifactQueue, ev)),
        Effect.forkChild,
      );
      const artSnap = yield* Queue.take(artifactQueue);
      assert.strictEqual(artSnap.kind, "snapshot");
      if (artSnap.kind === "snapshot") {
        assert.deepStrictEqual(
          artSnap.actions.map((a) => a.actionId),
          [artActionId],
        );
      }

      // Re-register the same key WITHOUT artifactId and with a slightly later expiry so we verify
      // both simultaneous expiry (exp_a + exp_b) and subsequent rescheduled expiry (art_scoped).
      const expiresLater = DateTime.formatIso(DateTime.makeUnsafe(nowMs + 1_300));
      yield* actions.registerActions(mainThreadScope, {
        expiresAt: expiresLater,
        actions: [
          {
            key: "art_scoped",
            label: "Replacement private prompt",
            action: { kind: "followup_prompt", prompt: "Private replacement prompt" },
          },
        ],
      });
      yield* Queue.take(threadQueue); // upsert for re-registered art_scoped
      const removedFromArt = yield* Queue.take(artifactQueue);
      assert.strictEqual(removedFromArt.kind, "removed");
      if (removedFromArt.kind === "removed") {
        assert.deepStrictEqual(removedFromArt.actionIds, [artActionId]);
      }
      assert.strictEqual((yield* actions.listForScope({ artifactId: ARTIFACT_OWN })).length, 0);

      // Advance test clock past expiresSoon: both exp_a and exp_b must emit expired updates.
      yield* TestClock.adjust(Duration.millis(1_050));
      const firstTwo = [yield* Queue.take(threadQueue), yield* Queue.take(threadQueue)];
      const expiredIds = new Set(
        firstTwo
          .filter(
            (ev): ev is Extract<BottegaActionStreamEvent, { kind: "upsert" }> =>
              ev.kind === "upsert" && ev.action.staleness.reason === "expired",
          )
          .map((ev) => ev.action.actionId),
      );
      assert.isTrue(expiredIds.has(idA), "first expiring card should emit expired refresh");
      assert.isTrue(
        expiredIds.has(idB),
        "second simultaneous expiring card should emit expired refresh",
      );

      // Advance test clock past expiresLater: rescheduled timer fires for art_scoped on thread scope,
      // and the old artifact subscription MUST NOT receive any upsert.
      yield* TestClock.adjust(Duration.millis(400));
      const thirdExpired = yield* Queue.take(threadQueue);
      assert.strictEqual(thirdExpired.kind, "upsert");
      if (thirdExpired.kind === "upsert") {
        assert.strictEqual(thirdExpired.action.actionId, artActionId);
        assert.strictEqual(thirdExpired.action.staleness.reason, "expired");
      }

      const strayArtEvents = yield* Queue.clear(artifactQueue);
      assert.isFalse(
        strayArtEvents.some((ev) => ev.kind === "upsert"),
        "old artifact subscriber must not receive replacement prompt after re-scoping",
      );

      yield* Fiber.interrupt(threadSub);
      yield* Fiber.interrupt(artifactSub);
    }).pipe(Effect.provide(layer));
  },
);
