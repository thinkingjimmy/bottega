/**
 * [INPUT]: Real `ActionService` + `ActionStore` backed by real in-memory SQLite (`SqlitePersistence.layerMemory`), real `ProjectMoveFence`, real `ServerSettingsService`, and stateful in-memory thread/project/launch/artifact adapters.
 * [OUTPUT]: Exhaustive server security and behavior test suite covering registration idempotency, subagent/artifact checks, live `requiresPreview`, TOCTOU `PREVIEW_REQUIRED`, `payloadDigest` check, human-only & `canOperateThread` enforcement, P0 boundaries, hard-stale `fallbackLaunch`, live `ProjectMoveFence`, execution idempotency, concurrency locking, cascade invalidation, and scoped subscriptions.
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
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as GitWorkflow from "../../git/GitWorkflowService.ts";
import type { McpInvocationScope } from "../../mcp/McpInvocationContext.ts";
import { liveThreadShell } from "../../mcp/McpToolAccess.testkit.ts";
import { OpenArtifact } from "../../openArtifact/Adapter.ts";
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
  invalidateBottegaActionsForRuns,
  invalidateBottegaActionsForThread,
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
  sendDelayEffect: (() => Effect.Effect<void>) | null;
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
  };
  customize?.(state);

  const sqlite = SqlitePersistence.layerMemory;
  const fence = projectMoveFenceLayer.pipe(Layer.provide(sqlite));
  const settings = ServerSettings.layerTest({});

  const threadMgmtFake = {
    getThreadShell: (id: ThreadId) => Effect.succeed(state.threads.get(id) ?? null),
    getThreadProjection: (id: ThreadId) => {
      const shell = state.threads.get(id);
      if (!shell) return Effect.succeed(null as never);
      return Effect.succeed({
        thread: { ...shell, activeProviderThreadId: "pt-1" },
        providerThreads: [
          {
            id: "pt-1",
            contextUsage: {
              usedTokens: 45_000,
              maxTokens: 100_000,
            },
          },
        ],
      } as never);
    },
    sendToThread: (input: { readonly threadId: ThreadId; readonly text: string }) =>
      Effect.gen(function* () {
        if (state.sendDelayEffect) {
          yield* state.sendDelayEffect();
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
    currentBranch: () => Effect.succeed("main"),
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
    Layer.succeed(ThreadManagementService.ThreadManagementService, threadMgmtFake),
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
  "registers idempotently by (sourceThreadId, sourceRunId, declaredKey) and blocks subagents / foreign artifacts",
  () => {
    const { layer } = makeHarness();
    return Effect.gen(function* () {
      const actions = yield* ActionService;

      // Subagent caller is refused
      const subagentExit = yield* Effect.exit(
        actions.registerActions(subagentScope, {
          actions: [
            {
              key: "k1",
              label: "Run checks",
              action: {
                kind: "followup_prompt",
                prompt: "Run unit tests",
              },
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
              action: {
                kind: "followup_prompt",
                prompt: "Run unit tests",
              },
            },
          ],
        }),
      );
      expectActionFailure(foreignArtifactExit, "FORBIDDEN");

      // Valid registration returns canonical http://bottega.localhost/action/<id> markdown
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
      assert.strictEqual(first.registered.length, 1);
      const firstItem = first.registered[0]!;
      assert.isTrue(firstItem.anchorUrl.startsWith("http://bottega.localhost/action/act_"));
      assert.isTrue(firstItem.markdown.includes(firstItem.anchorUrl));

      // Re-registering same key in the same run preserves the exact actionId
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
      assert.strictEqual(second.registered[0]!.actionId, firstItem.actionId);

      const listed = yield* actions.listForScope({ threadId: THREAD_SRC });
      assert.strictEqual(listed.length, 1);
      assert.strictEqual(listed[0]!.label, "Forward alert (updated)");
      assert.strictEqual(listed[0]!.requiresPreview, false);
      assert.strictEqual(listed[0]!.targetContextUsage?.percent, 45);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "enforces TOCTOU PREVIEW_REQUIRED when target upgrades to full-access and verifies payloadDigest",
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

      // Target thread upgrades to full-access AFTER the card was rendered
      state.threads.set(
        THREAD_TGT,
        makeThread(THREAD_TGT, { projectId: PROJ_OPS, runtimeMode: "full-access" }),
      );

      // Direct execution MUST be rejected with PREVIEW_REQUIRED + fresh authoritative metadata
      const directExit = yield* Effect.exit(
        actions.execute(HUMAN_OPERATOR, {
          actionId,
          executionIntent: "direct",
          payloadDigest: initial.payloadDigest,
          clientRequestId: "req-toctou-1",
          surface: "chat",
        }),
      );
      const previewErr = expectActionFailure(directExit, "PREVIEW_REQUIRED");
      assert.strictEqual(previewErr.action?.requiresPreview, true);
      assert.strictEqual(previewErr.action?.targetRuntimeMode, "full-access");
      assert.strictEqual(state.sentMessages.length, 0);

      // Wrong payloadDigest on preview_confirmed is rejected
      const badDigestExit = yield* Effect.exit(
        actions.execute(HUMAN_OPERATOR, {
          actionId,
          executionIntent: "preview_confirmed",
          payloadDigest: "stale-digest",
          clientRequestId: "req-toctou-2",
          surface: "chat",
          editedMessage: "Edited diagnostic",
        }),
      );
      expectActionFailure(badDigestExit, "PAYLOAD_DIGEST_MISMATCH");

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

      // Human preview_confirmed with matching digest succeeds with edited message
      const confirmed = yield* actions.execute(HUMAN_OPERATOR, {
        actionId,
        executionIntent: "preview_confirmed",
        payloadDigest: initial.payloadDigest,
        clientRequestId: "req-toctou-3",
        surface: "chat",
        editedMessage: "Approved diagnostic command",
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
      });
      assert.strictEqual(replay.action.status, "done");
      assert.strictEqual(state.sentMessages.length, 1);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "enforces human-only and canOperateThread checks while keeping L0 open_target repeatable",
  () => {
    const { layer } = makeHarness();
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
            key: "follow",
            label: "Run tests",
            action: {
              kind: "followup_prompt",
              prompt: "Run tests",
            },
          },
        ],
      });
      const openId = reg.registered[0]!.actionId;
      const followId = reg.registered[1]!.actionId;
      const views = yield* actions.listForScope({ threadId: THREAD_SRC });
      const openView = views.find((v) => v.actionId === openId)!;
      const followView = views.find((v) => v.actionId === followId)!;

      // MCP caller cannot execute even L0 open_target
      const mcpExit = yield* Effect.exit(
        actions.execute(MCP_CALLER, {
          actionId: openId,
          executionIntent: "direct",
          payloadDigest: openView.payloadDigest,
          clientRequestId: "req-mcp-1",
          surface: "chat",
        }),
      );
      expectActionFailure(mcpExit, "FORBIDDEN");

      // Read-only guest cannot execute mutating followup_prompt
      const guestMutateExit = yield* Effect.exit(
        actions.execute(HUMAN_READONLY, {
          actionId: followId,
          executionIntent: "direct",
          payloadDigest: followView.payloadDigest,
          clientRequestId: "req-guest-1",
          surface: "chat",
        }),
      );
      expectActionFailure(guestMutateExit, "FORBIDDEN");

      // Authenticated human operator CAN execute L0 open_target repeatedly, and it stays idle
      const firstOpen = yield* actions.execute(HUMAN_OPERATOR, {
        actionId: openId,
        executionIntent: "direct",
        payloadDigest: openView.payloadDigest,
        clientRequestId: "req-open-1",
        surface: "chat",
      });
      assert.strictEqual(firstOpen.action.status, "idle");
      assert.strictEqual(firstOpen.result.targetArtifactId, ARTIFACT_OWN);

      const secondOpen = yield* actions.execute(HUMAN_OPERATOR, {
        actionId: openId,
        executionIntent: "direct",
        payloadDigest: openView.payloadDigest,
        clientRequestId: "req-open-2",
        surface: "chat",
      });
      assert.strictEqual(secondOpen.action.status, "idle");
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "supports hard-stale send_to_thread fallbackLaunch into original project and respects live ProjectMoveFence",
  () => {
    const { state, layer } = makeHarness();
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

      // Archive target thread after registration
      state.threads.set(
        THREAD_TGT,
        makeThread(THREAD_TGT, {
          projectId: PROJ_OPS,
          archivedAt: DateTime.makeUnsafe("2026-12-24T08:30:00.000Z"),
        }),
      );

      const staleView = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;
      assert.strictEqual(staleView.staleness.kind, "hard");
      assert.strictEqual(staleView.staleness.fallbackProjectId, PROJ_OPS);
      assert.strictEqual(staleView.requiresPreview, true);

      // While target project is fenced (moving), fallbackLaunch is blocked with TARGET_FENCED
      yield* fence.setMoving({
        projectId: PROJ_OPS,
        workspaceRoot: "/tmp/payments-api",
        moveId: ProjectMoveId.make("pm_test_1"),
        targetEnvironmentId: EnvironmentId.make("env-remote"),
        targetLabel: "Office Mac",
      });

      const fencedExit = yield* Effect.exit(
        actions.execute(HUMAN_OPERATOR, {
          actionId,
          executionIntent: "preview_confirmed",
          payloadDigest: staleView.payloadDigest,
          clientRequestId: "req-fb-fenced",
          surface: "chat",
          fallbackLaunch: true,
          editedTitle: "Checkout 502 triage",
          editedMessage: "Inspect checkout 502s",
        }),
      );
      expectActionFailure(fencedExit, "TARGET_FENCED");

      // Clear fence -> human confirms fallbackLaunch -> launches new thread in PROJ_OPS
      yield* fence.clearMoving(PROJ_OPS);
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
      assert.strictEqual(state.launchedThreads.length, 1);
      assert.strictEqual(state.launchedThreads[0]!.projectId, PROJ_OPS);
      assert.strictEqual(state.launchedThreads[0]!.title, "Checkout 502 triage");
      assert.strictEqual(state.launchedThreads[0]!.runtimeMode, "auto-accept-edits");
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "invalidates actions on checkpoint rollback and thread deletion and streams scoped updates",
  () => {
    const { layer } = makeHarness();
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
      if (initialSnapshot.kind === "snapshot") {
        assert.strictEqual(initialSnapshot.actions.length, 0);
      }

      const reg = yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "follow_1",
            label: "Step 1",
            action: {
              kind: "followup_prompt",
              prompt: "Do step 1",
            },
          },
        ],
      });
      const upsertEvent = yield* Queue.take(eventsQueue);
      assert.strictEqual(upsertEvent.kind, "upsert");
      if (upsertEvent.kind === "upsert") {
        assert.strictEqual(upsertEvent.action.actionId, reg.registered[0]!.actionId);
      }

      // Direct SQL helper used by CheckpointRollbackService invalidates rolled-back runs
      yield* invalidateBottegaActionsForRuns(sql, THREAD_SRC, [RUN_1], "2026-12-24T10:00:00.000Z");
      assert.strictEqual((yield* actions.listForScope({ threadId: THREAD_SRC })).length, 0);

      // Re-register in a new run and test thread deletion SQL cascade helper
      yield* actions.registerActions(mainThreadScope, {
        actions: [
          {
            key: "follow_2",
            label: "Step 2",
            action: {
              kind: "followup_prompt",
              prompt: "Do step 2",
            },
          },
        ],
      });
      assert.strictEqual((yield* actions.listForScope({ threadId: THREAD_SRC })).length, 1);

      yield* invalidateBottegaActionsForThread(sql, THREAD_SRC, "2026-12-24T10:05:00.000Z");
      assert.strictEqual((yield* actions.listForScope({ threadId: THREAD_SRC })).length, 0);

      yield* Fiber.interrupt(streamFiber);
    }).pipe(Effect.provide(layer));
  },
);

it.effect(
  "prevents concurrent double execution with ALREADY_EXECUTING while one request is in flight",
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
      const action = (yield* actions.listForScope({ threadId: THREAD_SRC }))[0]!;

      const entered = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();
      state.sendDelayEffect = () =>
        Deferred.succeed(entered, undefined).pipe(Effect.andThen(Deferred.await(release)));

      const firstFiber = yield* actions
        .execute(HUMAN_OPERATOR, {
          actionId: reg.registered[0]!.actionId,
          executionIntent: "direct",
          payloadDigest: action.payloadDigest,
          clientRequestId: "req-conc-1",
          surface: "chat",
        })
        .pipe(Effect.forkChild);

      yield* Deferred.await(entered);

      const secondExit = yield* Effect.exit(
        actions.execute(HUMAN_OPERATOR, {
          actionId: reg.registered[0]!.actionId,
          executionIntent: "direct",
          payloadDigest: action.payloadDigest,
          clientRequestId: "req-conc-2",
          surface: "chat",
        }),
      );
      expectActionFailure(secondExit, "ALREADY_EXECUTING");

      yield* Deferred.succeed(release, undefined);
      const firstResult = yield* Fiber.join(firstFiber);
      assert.strictEqual(firstResult.action.status, "done");
      assert.strictEqual(state.sentMessages.length, 1);
    }).pipe(Effect.provide(layer));
  },
);
