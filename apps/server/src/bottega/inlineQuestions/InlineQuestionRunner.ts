/**
 * [INPUT]: `InlineQuestionStore`, `InlineQuestionSnapshot`, `InlineQuestionBudget`, `driverReadiness`, `ProjectionStoreV2`, `ProjectService`, `ProviderAdapterRegistryV2`, `ProviderSessionManagerV2`, `CommandPolicyV2`, `CodexAdapter.resolveCodexForkBoundary`, `ClaudeAdapter.hasExplicitClaudeForkCursor`, and `removeAntigravitySessionFiles`.
 * [OUTPUT]: Effect service `InlineQuestionRunner` executing one frozen inline-question entry per isolated read-only run (`first_turn_direct`, strictly locked `native_fork` for Codex/Claude, or `portable_context`) with zero cross-entry branch reuse, per-entry MCP credential isolation, streaming `textOffset` delta callbacks, deterministic `detach({ revokeMcpCredential: true })` teardown, and Antigravity temporary session file cleanup.
 * [POS]: Core execution engine invoked by `InlineQuestionQueue` for each queued or retried inline question entry.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  CommandId,
  IsoDateTime,
  MessageId,
  NodeId,
  ProviderSessionId,
  type ProviderTurnId,
  RunAttemptId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_INLINE_QUESTION_TOOLS,
  type InlineQuestionEntryId,
  type InlineQuestionEntryStatus,
  type InlineQuestionExecutionPath,
  type InlineQuestionId,
} from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2ProviderCapabilities,
  OrchestrationV2ProviderThread,
  OrchestrationV2ProviderTurn,
  OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { renderHistory } from "@t3tools/provider-core/server/handoffBudget";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../../config.ts";
import * as ClaudeAdapter from "../../orchestration-v2/Adapters/ClaudeAdapter.ts";
import * as CodexAdapter from "../../orchestration-v2/Adapters/CodexAdapter.ts";
import * as CommandPolicy from "../../orchestration-v2/CommandPolicy.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ProviderSessionManager from "../../orchestration-v2/ProviderSessionManager.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import { removeAntigravitySessionFiles } from "../../provider/acp/AntigravitySessionFiles.ts";
import {
  applyInlineQuestionModelOptions,
  buildInlineQuestionRuntimePolicy,
  type InlineQuestionRuntimeEnv,
  resolveAntigravityProfileDirectoryForInstance,
  resolveInlineQuestionDriverReadinessEffect,
} from "./driverReadiness.ts";
import {
  buildFirstTurnDirectPrompt,
  buildNativeForkPrompt,
  buildPortableContext,
} from "./InlineQuestionBudget.ts";
import * as InlineQuestionSnapshot from "./InlineQuestionSnapshot.ts";
import * as InlineQuestionStore from "./InlineQuestionStore.ts";

export interface InlineQuestionRunnerCallbacks {
  readonly onStatus: (event: {
    readonly mainThreadId: ThreadId;
    readonly questionId: InlineQuestionId;
    readonly entryId: InlineQuestionEntryId;
    readonly status: InlineQuestionEntryStatus;
    readonly errorCode?: string | undefined;
    readonly errorMessage?: string | undefined;
    readonly omittedContextNotice?: string | undefined;
  }) => Effect.Effect<void>;
  readonly onDelta: (event: {
    readonly mainThreadId: ThreadId;
    readonly questionId: InlineQuestionId;
    readonly entryId: InlineQuestionEntryId;
    readonly textOffset: number;
    readonly delta: string;
    readonly fullText: string;
  }) => Effect.Effect<void>;
}

export interface InlineQuestionExecutionDecision {
  readonly path: InlineQuestionExecutionPath;
  readonly nativeForkTarget?: {
    readonly sourceProviderThread: OrchestrationV2ProviderThread;
    readonly sourceProviderTurns: ReadonlyArray<OrchestrationV2ProviderTurn>;
    readonly boundaryTurnId: ProviderTurnId;
    readonly boundaryRunId: RunId;
  };
}

const ALLOWED_INLINE_QUESTION_TOOLS: ReadonlySet<string> = new Set([
  BOTTEGA_INLINE_QUESTION_TOOLS.history,
]);

function nowIso(): Effect.Effect<IsoDateTime> {
  return DateTime.now.pipe(Effect.map((now) => IsoDateTime.make(DateTime.formatIso(now))));
}

function summarizeCause(cause: Cause.Cause<unknown>): {
  readonly code: string;
  readonly message: string;
} {
  const squashed = Cause.squash(cause);
  if (squashed !== null && typeof squashed === "object") {
    const record = squashed as { readonly _tag?: unknown; readonly message?: unknown };
    const code = typeof record._tag === "string" ? record._tag : "runner_error";
    const message =
      typeof record.message === "string" && record.message.trim().length > 0
        ? record.message
        : "Inline question execution failed.";
    return { code, message };
  }
  return {
    code: "runner_error",
    message:
      typeof squashed === "string" && squashed.length > 0
        ? squashed
        : "Inline question execution failed.",
  };
}

function commonPrefixLength(left: string, right: string): number {
  const max = Math.min(left.length, right.length);
  let i = 0;
  while (i < max && left.charCodeAt(i) === right.charCodeAt(i)) {
    i += 1;
  }
  return i;
}

/**
 * Pure + Effect path decision executed at dequeue time.
 * Enforces Round 3 P1-2: `native_fork` is permitted ONLY when the driver can explicitly lock the
 * fork boundary to `snapshotMainRunId` (never falling back to an unlocked tail fork).
 */
export const decideInlineQuestionExecutionPath = Effect.fn(
  "InlineQuestionRunner.decideExecutionPath",
)(function* (input: {
  readonly entry: InlineQuestionStore.InlineQuestionEntryRecord;
  readonly question: InlineQuestionStore.InlineQuestionRecord;
  readonly mainProjection: OrchestrationV2ThreadProjection;
  readonly driver: ProviderDriverKind;
  readonly capabilities: OrchestrationV2ProviderCapabilities;
  readonly ephemeralThreadId: ThreadId;
  readonly commandPolicy: CommandPolicy.CommandPolicyV2["Service"];
}): Effect.fn.Return<InlineQuestionExecutionDecision> {
  const {
    entry,
    question,
    mainProjection,
    driver,
    capabilities,
    ephemeralThreadId,
    commandPolicy,
  } = input;

  const stableRunsUpToSnapshot = mainProjection.runs.filter(
    (run) =>
      run.status !== "rolled_back" &&
      run.ordinal <= entry.snapshotMainRunOrdinal &&
      (run.status === "completed" || run.status === "waiting"),
  );
  if (stableRunsUpToSnapshot.length === 0) {
    return { path: "first_turn_direct" };
  }

  // Streaming truncations or mid-stream items cannot be reproduced by native turn forks.
  if (entry.snapshotSourceText !== null || entry.snapshotStreamingItems !== null) {
    return { path: "portable_context" };
  }

  if (entry.snapshotMainRunId === null || entry.snapshotNativeForkTurnId === null) {
    return { path: "portable_context" };
  }

  const boundaryRun = stableRunsUpToSnapshot.find((run) => run.id === entry.snapshotMainRunId);
  if (boundaryRun === undefined) {
    return { path: "portable_context" };
  }

  // F2: Require the exact provider turn captured when the question was sent; never upgrade an
  // unfinished send-time run to a later completed turn at dequeue time.
  const matchingAttemptIds = new Set(
    mainProjection.attempts
      .filter(
        (attempt) =>
          attempt.runId === boundaryRun.id &&
          attempt.providerInstanceId === question.providerInstanceId,
      )
      .map((attempt) => attempt.id),
  );
  const boundaryTurn = mainProjection.providerTurns.find(
    (turn) =>
      turn.id === entry.snapshotNativeForkTurnId &&
      turn.runAttemptId !== null &&
      matchingAttemptIds.has(turn.runAttemptId) &&
      turn.nativeTurnRef?.nativeId != null,
  );

  if (boundaryTurn === undefined) {
    return { path: "portable_context" };
  }

  const sourceProviderThread = mainProjection.providerThreads.find(
    (thread) =>
      thread.id === boundaryTurn.providerThreadId &&
      thread.providerInstanceId === question.providerInstanceId &&
      thread.nativeThreadRef !== null,
  );
  if (sourceProviderThread === undefined) {
    return { path: "portable_context" };
  }

  const mainThreadBusy = mainProjection.runs.some(
    (run) => run.status === "queued" || run.status === "starting" || run.status === "running",
  );

  const forkPolicy = yield* commandPolicy
    .decideForkExecution({
      commandId: CommandId.make(`inline-question-fork-check:${entry.id}`),
      threadId: entry.mainThreadId,
      providerInstanceId: question.providerInstanceId,
      capabilities,
      sameProvider: true,
      hasStrongNativeSource: capabilities.identity.nativeThreadIds === "strong",
      hasNativeTurnBoundary: true,
      sourceRunStatus: boundaryRun.status,
      fromSpecificTurn: true,
      sourceBusy: mainThreadBusy,
    })
    .pipe(Effect.orElseSucceed(() => "portable_context" as const));

  if (forkPolicy !== "native_fork" || !capabilities.threads.canForkFromTurn) {
    return { path: "portable_context" };
  }

  // Strict driver-specific boundary lock proof: never allow tail fallback (`lastTurnId === undefined`).
  if (driver === "codex") {
    const codexBoundary = yield* CodexAdapter.resolveCodexForkBoundary({
      sourceProviderThread,
      sourceProviderTurns: mainProjection.providerTurns,
      providerTurnId: boundaryTurn.id,
      targetThreadId: ephemeralThreadId,
    }).pipe(Effect.orElseSucceed(() => ({ lastTurnId: undefined, rollbackTurnCount: 1 })));

    if (codexBoundary.lastTurnId === undefined || codexBoundary.rollbackTurnCount !== 0) {
      return { path: "portable_context" };
    }

    return {
      path: "native_fork",
      nativeForkTarget: {
        sourceProviderThread,
        sourceProviderTurns: mainProjection.providerTurns,
        boundaryTurnId: boundaryTurn.id,
        boundaryRunId: boundaryRun.id,
      },
    };
  }

  if (driver === "claudeAgent") {
    if (!ClaudeAdapter.hasExplicitClaudeForkCursor(boundaryTurn)) {
      return { path: "portable_context" };
    }

    return {
      path: "native_fork",
      nativeForkTarget: {
        sourceProviderThread,
        sourceProviderTurns: mainProjection.providerTurns,
        boundaryTurnId: boundaryTurn.id,
        boundaryRunId: boundaryRun.id,
      },
    };
  }

  // Other drivers (including Antigravity, which only forks the live head) stay on frozen `portable_context`.
  return { path: "portable_context" };
});

function buildEphemeralAppThread(input: {
  readonly mainThread: OrchestrationV2AppThread;
  readonly ephemeralThreadId: ThreadId;
  readonly providerInstanceId: ProviderInstanceId;
  readonly modelSelection: InlineQuestionStore.InlineQuestionRecord["modelSelection"];
  readonly now: DateTime.Utc;
}): OrchestrationV2AppThread {
  return {
    ...input.mainThread,
    id: input.ephemeralThreadId,
    title: "Inline question",
    providerInstanceId: input.providerInstanceId,
    modelSelection: input.modelSelection,
    runtimeMode: "approval-required",
    interactionMode: "default",
    activeProviderThreadId: null,
    lineage: {
      parentThreadId: input.mainThread.id,
      rootThreadId: input.mainThread.lineage.rootThreadId,
      relationshipToParent: "fork",
      inlineQuestion: true,
    },
    forkedFrom: null,
    createdAt: input.now,
    updatedAt: input.now,
    archivedAt: null,
    deletedAt: null,
  };
}

export class InlineQuestionRunner extends Context.Service<
  InlineQuestionRunner,
  {
    readonly runEntry: (input: {
      readonly mainThreadId: ThreadId;
      readonly entryId: InlineQuestionEntryId;
      readonly callbacks: InlineQuestionRunnerCallbacks;
    }) => Effect.Effect<void>;
  }
>()("bottega/bottega/inlineQuestions/InlineQuestionRunner") {}

const make = Effect.gen(function* () {
  const store = yield* InlineQuestionStore.InlineQuestionStore;
  const snapshot = yield* InlineQuestionSnapshot.InlineQuestionSnapshot;
  const projectionStore = yield* ProjectionStore.ProjectionStoreV2;
  const adapterRegistry = yield* ProviderAdapterRegistry.ProviderAdapterRegistryV2;
  const sessionManager = yield* ProviderSessionManager.ProviderSessionManagerV2;
  const commandPolicy = yield* CommandPolicy.CommandPolicyV2;
  const projectService = yield* Effect.serviceOption(ProjectService.ProjectService);
  const runtimeEnv: InlineQuestionRuntimeEnv = {
    serverConfig: yield* Effect.serviceOption(ServerConfig.ServerConfig),
    fileSystem: yield* Effect.serviceOption(FileSystem.FileSystem),
    path: yield* Effect.serviceOption(Path.Path),
    digest: yield* Effect.serviceOption(Digest.Digest),
  };

  const resolveMainCwd = Effect.fn("InlineQuestionRunner.resolveMainCwd")(function* (
    mainThread: OrchestrationV2AppThread,
  ) {
    if (mainThread.worktreePath !== null) return mainThread.worktreePath;
    if (Option.isNone(projectService)) return null;
    const project = yield* projectService.value
      .getById(mainThread.projectId)
      .pipe(Effect.orElseSucceed(() => Option.none()));
    return Option.isSome(project) ? project.value.workspaceRoot : null;
  });

  const runEntry: InlineQuestionRunner["Service"]["runEntry"] = Effect.fn(
    "InlineQuestionRunner.runEntry",
  )(function* ({ mainThreadId, entryId, callbacks }) {
    const entry = yield* store.getEntry({ mainThreadId, entryId }).pipe(Effect.option);
    if (Option.isNone(entry)) return;
    const currentEntry = entry.value;

    // Skip entries already cancelled, completed, or invalidated before dequeue.
    if (currentEntry.status !== "queued") return;
    if (currentEntry.snapshotInvalidatedAt !== null) {
      const ts = yield* nowIso();
      yield* store
        .updateEntryState({
          mainThreadId,
          entryId,
          status: "failed",
          errorCode: "snapshot_unavailable",
          errorMessage: "The main thread rolled back past this inline question's frozen snapshot.",
          now: ts,
        })
        .pipe(Effect.ignore);
      yield* callbacks.onStatus({
        mainThreadId,
        questionId: currentEntry.questionId,
        entryId,
        status: "failed",
        errorCode: "snapshot_unavailable",
        errorMessage: "The main thread rolled back past this inline question's frozen snapshot.",
      });
      return;
    }

    const questionOpt = yield* store
      .getQuestion({ mainThreadId, questionId: currentEntry.questionId })
      .pipe(Effect.option);
    if (
      Option.isNone(questionOpt) ||
      questionOpt.value.deletedAt !== null ||
      questionOpt.value.invalidatedByRollbackAt !== null
    ) {
      return;
    }
    const question = questionOpt.value;

    const failEntry = Effect.fn("InlineQuestionRunner.failEntry")(function* (
      code: string,
      message: string,
    ) {
      const ts = yield* nowIso();
      yield* store
        .updateEntryState({
          mainThreadId,
          entryId,
          status: "failed",
          errorCode: code,
          errorMessage: message,
          now: ts,
        })
        .pipe(Effect.ignore);
      yield* callbacks.onStatus({
        mainThreadId,
        questionId: question.id,
        entryId,
        status: "failed",
        errorCode: code,
        errorMessage: message,
      });
    });

    const adapterOpt = yield* adapterRegistry.get(question.providerInstanceId).pipe(Effect.option);
    if (Option.isNone(adapterOpt)) {
      yield* failEntry(
        "driver_unsupported",
        `Provider instance ${question.providerInstanceId} is unavailable.`,
      );
      return;
    }
    const adapter = adapterOpt.value;
    const readiness = yield* resolveInlineQuestionDriverReadinessEffect({
      driver: adapter.driver,
      providerInstanceId: question.providerInstanceId,
      env: runtimeEnv,
    });
    if (!readiness.supported) {
      yield* failEntry(
        "driver_unsupported",
        readiness.reason ?? "This provider does not support read-only inline questions.",
      );
      return;
    }

    const reconstructed = yield* snapshot
      .reconstructFrozenMessages({ mainThreadId, entryId })
      .pipe(Effect.option);
    if (Option.isNone(reconstructed) || reconstructed.value.status === "snapshot_unavailable") {
      const detail =
        Option.isSome(reconstructed) && reconstructed.value.status === "snapshot_unavailable"
          ? reconstructed.value.missingDescription
          : "Could not reconstruct the frozen main-thread snapshot.";
      yield* failEntry("snapshot_unavailable", detail);
      return;
    }
    const frozenMessages = reconstructed.value.messages;

    const mainProjectionOpt = yield* projectionStore
      .getThreadProjection(mainThreadId)
      .pipe(Effect.option);
    if (Option.isNone(mainProjectionOpt)) {
      yield* failEntry("thread_not_found", "The main thread is no longer available.");
      return;
    }
    const mainProjection = mainProjectionOpt.value;

    // Strictly load ONLY prior entries listed in `snapshotPriorEntryIds`.
    const frozenPriorEntries =
      currentEntry.snapshotPriorEntryIds.length === 0
        ? ([] as ReadonlyArray<InlineQuestionStore.InlineQuestionEntryRecord>)
        : yield* store
            .listEntriesForQuestion({
              mainThreadId,
              questionId: question.id,
              onlyEntryIds: currentEntry.snapshotPriorEntryIds,
            })
            .pipe(Effect.orElseSucceed(() => []));

    const ephemeralThreadId = ThreadId.make(`inline-question:${entryId}`);
    const providerSessionId = ProviderSessionId.make(`inline-question:${entryId}`);
    const runId = RunId.make(`inline-question-run:${entryId}`);
    const attemptId = RunAttemptId.make(`inline-question-attempt:${entryId}`);
    const rootNodeId = NodeId.make(`inline-question-node:${entryId}`);

    const capabilitiesOpt = yield* adapter.getCapabilities().pipe(Effect.option);
    const decision: InlineQuestionExecutionDecision = Option.isSome(capabilitiesOpt)
      ? yield* decideInlineQuestionExecutionPath({
          entry: currentEntry,
          question,
          mainProjection,
          driver: adapter.driver,
          capabilities: capabilitiesOpt.value,
          ephemeralThreadId,
          commandPolicy,
        })
      : { path: "portable_context" };

    const startTs = yield* nowIso();
    yield* store
      .updateEntryState({
        mainThreadId,
        entryId,
        status: "running",
        executionPath: decision.path,
        ephemeralThreadId,
        providerRunId: runId,
        now: startTs,
      })
      .pipe(Effect.ignore);
    yield* callbacks.onStatus({
      mainThreadId,
      questionId: question.id,
      entryId,
      status: "running",
    });

    const cwd = yield* resolveMainCwd(mainProjection.thread);
    const runtimePolicy = buildInlineQuestionRuntimePolicy(cwd);
    const modelSelection = applyInlineQuestionModelOptions(adapter.driver, question.modelSelection);

    const sessionScope = yield* Scope.make();
    const assistantTextRef = yield* Ref.make("");
    const streamingNotifiedRef = yield* Ref.make(false);
    const activeProviderThreadRef = yield* Ref.make<OrchestrationV2ProviderThread | undefined>(
      undefined,
    );
    const activeProviderTurnIdRef = yield* Ref.make<ProviderTurnId | undefined>(undefined);
    const omittedNoticeRef = yield* Ref.make<string | null>(null);
    const executionPathRef = yield* Ref.make<InlineQuestionExecutionPath>(decision.path);
    const openedRuntimeRef = yield* Ref.make<
      ProviderAdapter.ProviderAdapterSessionRuntime | undefined
    >(undefined);

    const executeRun = Effect.gen(function* () {
      const runtime = yield* sessionManager
        .open({
          threadId: ephemeralThreadId,
          providerSessionId,
          modelSelection,
          runtimePolicy,
          expectedDriver: adapter.driver,
          inlineQuestion: {
            mainThreadId,
            entryId,
            snapshotEventSequence: currentEntry.snapshotEventSequence,
            allowedToolNames: ALLOWED_INLINE_QUESTION_TOOLS,
          },
        })
        .pipe(Scope.provide(sessionScope));
      yield* Ref.set(openedRuntimeRef, runtime);

      const nowUtc = yield* DateTime.now;
      const ephemeralAppThread = buildEphemeralAppThread({
        mainThread: mainProjection.thread,
        ephemeralThreadId,
        providerInstanceId: question.providerInstanceId,
        modelSelection,
        now: nowUtc,
      });

      const preparePortableRun = Effect.fn("InlineQuestionRunner.preparePortableRun")(function* () {
        const portable = buildPortableContext({
          mainThreadId,
          frozenMessages,
          sourceMessageId: currentEntry.snapshotSourceMessageId,
          anchorText: question.anchorText,
          anchorPrefix: question.anchorPrefix,
          anchorSuffix: question.anchorSuffix,
          frozenPriorEntries,
          userText: currentEntry.userText,
        });
        yield* Ref.set(omittedNoticeRef, portable.omittedContextNotice);
        const ensuredThread = yield* runtime.ensureThread({
          threadId: ephemeralThreadId,
          title: "Inline question",
          modelSelection,
          runtimePolicy,
          providerSessionId,
          forceNewNativeThread: true,
        });
        const injected =
          runtime.injectHistory !== undefined
            ? yield* runtime
                .injectHistory({
                  providerThread: ensuredThread,
                  messages: portable.historicalMessages,
                  context: portable.context,
                })
                .pipe(Effect.orElseSucceed(() => false))
            : false;
        if (injected) {
          return {
            providerThread: ensuredThread,
            finalPromptText: portable.userPrompt,
            inlineContextLength: undefined as number | undefined,
          };
        }
        const rendered = renderHistory(portable.historicalMessages, portable.context);
        return {
          providerThread: ensuredThread,
          finalPromptText: `${rendered}\n\n${portable.userPrompt}`,
          inlineContextLength: rendered.length + 2,
        };
      });

      let providerThread: OrchestrationV2ProviderThread;
      let finalPromptText: string;
      let inlineContextLength: number | undefined;

      if (decision.path === "native_fork" && decision.nativeForkTarget !== undefined) {
        const forked = yield* Effect.result(
          runtime.forkThread({
            sourceProviderThread: decision.nativeForkTarget.sourceProviderThread,
            sourceProviderTurns: decision.nativeForkTarget.sourceProviderTurns,
            providerTurnId: decision.nativeForkTarget.boundaryTurnId,
            targetThreadId: ephemeralThreadId,
            modelSelection,
            runtimePolicy,
          }),
        );
        if (forked._tag === "Success") {
          providerThread = forked.success;
          finalPromptText = buildNativeForkPrompt({
            anchorText: question.anchorText,
            frozenPriorEntries,
            userText: currentEntry.userText,
          });
        } else {
          // Safe fallback to frozen `portable_context` if native session vanished or refused fork.
          yield* Ref.set(executionPathRef, "portable_context");
          const prepared = yield* preparePortableRun();
          providerThread = prepared.providerThread;
          finalPromptText = prepared.finalPromptText;
          inlineContextLength = prepared.inlineContextLength;
        }
      } else if (decision.path === "first_turn_direct") {
        const direct = buildFirstTurnDirectPrompt({
          frozenMessages,
          sourceMessageId: currentEntry.snapshotSourceMessageId,
          anchorText: question.anchorText,
          frozenPriorEntries,
          userText: currentEntry.userText,
        });
        providerThread = yield* runtime.ensureThread({
          threadId: ephemeralThreadId,
          title: "Inline question",
          modelSelection,
          runtimePolicy,
          providerSessionId,
          forceNewNativeThread: true,
        });
        finalPromptText = `${direct.context}\n\n${direct.userPrompt}`;
        inlineContextLength = direct.context.length + 2;
      } else {
        const prepared = yield* preparePortableRun();
        providerThread = prepared.providerThread;
        finalPromptText = prepared.finalPromptText;
        inlineContextLength = prepared.inlineContextLength;
      }

      yield* Ref.set(activeProviderThreadRef, providerThread);

      const terminalDeferred = yield* Deferred.make<
        Extract<ProviderAdapter.ProviderAdapterEvent, { readonly type: "turn.terminal" }>,
        ProviderAdapter.ProviderAdapterError
      >();

      const subscription =
        runtime.subscribeEvents !== undefined
          ? yield* runtime.subscribeEvents()
          : { events: runtime.events, close: Effect.void };

      const emitTextUpdate = Effect.fn("InlineQuestionRunner.emitTextUpdate")(function* (
        nextFullText: string,
      ) {
        const prevText = yield* Ref.get(assistantTextRef);
        if (nextFullText === prevText || nextFullText.length === 0) return;
        const prefixLen = commonPrefixLength(prevText, nextFullText);
        const delta = nextFullText.slice(prefixLen);
        yield* Ref.set(assistantTextRef, nextFullText);
        const wasStreaming = yield* Ref.get(streamingNotifiedRef);
        if (!wasStreaming) {
          yield* Ref.set(streamingNotifiedRef, true);
          const streamTs = yield* nowIso();
          const notice = yield* Ref.get(omittedNoticeRef);
          yield* store
            .updateEntryState({
              mainThreadId,
              entryId,
              status: "streaming",
              executionPath: yield* Ref.get(executionPathRef),
              assistantText: nextFullText,
              omittedContextNotice: notice,
              now: streamTs,
            })
            .pipe(Effect.ignore);
          yield* callbacks.onStatus({
            mainThreadId,
            questionId: question.id,
            entryId,
            status: "streaming",
            ...(notice === null ? {} : { omittedContextNotice: notice }),
          });
        }
        if (delta.length > 0 || prefixLen < prevText.length) {
          yield* callbacks.onDelta({
            mainThreadId,
            questionId: question.id,
            entryId,
            textOffset: prefixLen,
            delta,
            fullText: nextFullText,
          });
        }
      });

      const handleProviderEvent = Effect.fn("InlineQuestionRunner.handleProviderEvent")(function* (
        event: ProviderAdapter.ProviderAdapterEvent,
      ) {
        switch (event.type) {
          case "provider_turn.updated": {
            if (
              event.providerTurn.providerThreadId === providerThread.id &&
              event.providerTurn.runAttemptId === attemptId
            ) {
              yield* Ref.set(activeProviderTurnIdRef, event.providerTurn.id);
            }
            return;
          }
          case "turn_item.updated": {
            const item = event.turnItem;
            if (
              item.type === "assistant_message" &&
              (item.providerThreadId === providerThread.id || item.threadId === ephemeralThreadId)
            ) {
              yield* emitTextUpdate(item.text);
            }
            return;
          }
          case "message.updated": {
            const message = event.message;
            if (message.role === "assistant" && message.threadId === ephemeralThreadId) {
              yield* emitTextUpdate(message.text);
            }
            return;
          }
          case "runtime_request.updated": {
            // Defense-in-depth: inline questions must never block on human approvals or inputs.
            if (event.runtimeRequest.status === "pending" && event.threadId === ephemeralThreadId) {
              yield* runtime
                .respondToRuntimeRequest({
                  requestId: event.runtimeRequest.id,
                  decision: "decline",
                })
                .pipe(Effect.ignore);
            }
            return;
          }
          case "turn.terminal": {
            if (event.providerThreadId !== providerThread.id) return;
            const expectedTurnId = yield* Ref.get(activeProviderTurnIdRef);
            if (expectedTurnId === undefined || event.providerTurnId === expectedTurnId) {
              yield* Deferred.succeed(terminalDeferred, event);
            }
            return;
          }
          default:
            return;
        }
      });

      const pumpFiber = yield* subscription.events.pipe(
        Stream.runForEach(handleProviderEvent),
        Effect.catchCause((cause) =>
          Deferred.failCause(terminalDeferred, cause).pipe(Effect.ignore),
        ),
        Effect.forkChild,
      );

      yield* Effect.gen(function* () {
        yield* runtime.startTurn({
          appThread: ephemeralAppThread,
          threadId: ephemeralThreadId,
          runId,
          runOrdinal: 1,
          providerTurnOrdinal: 1,
          attemptId,
          rootNodeId,
          providerThread,
          message: {
            messageId: MessageId.make(`inline-question-msg:${entryId}`),
            text: finalPromptText,
            attachments: [],
            createdBy: "user",
            creationSource: "server",
          },
          ...(inlineContextLength === undefined ? {} : { inlineContextLength }),
          modelSelection,
          runtimePolicy,
        });

        const terminal = yield* Deferred.await(terminalDeferred);
        const finalText = yield* Ref.get(assistantTextRef);
        const finalPath = yield* Ref.get(executionPathRef);
        const omittedNotice = yield* Ref.get(omittedNoticeRef);
        const doneTs = yield* nowIso();

        if (terminal.status === "completed") {
          yield* store
            .updateEntryState({
              mainThreadId,
              entryId,
              status: "completed",
              executionPath: finalPath,
              assistantText: finalText,
              omittedContextNotice: omittedNotice,
              markUnreadOnComplete: true,
              now: doneTs,
            })
            .pipe(Effect.ignore);
          yield* callbacks.onStatus({
            mainThreadId,
            questionId: question.id,
            entryId,
            status: "completed",
            ...(omittedNotice === null ? {} : { omittedContextNotice: omittedNotice }),
          });
        } else if (terminal.status === "cancelled" || terminal.status === "interrupted") {
          const reason = terminal.status === "interrupted" ? { errorCode: "interrupted" } : {};
          yield* store
            .updateEntryState({
              mainThreadId,
              entryId,
              status: "cancelled",
              ...reason,
              executionPath: finalPath,
              assistantText: finalText,
              omittedContextNotice: omittedNotice,
              now: doneTs,
            })
            .pipe(Effect.ignore);
          yield* callbacks.onStatus({
            mainThreadId,
            questionId: question.id,
            entryId,
            status: "cancelled",
            ...reason,
          });
        } else {
          const failureMessage =
            terminal.failure?.message || "Provider failed to answer inline question.";
          const failureCode = terminal.failure?.code ?? "provider_failed";
          yield* store
            .updateEntryState({
              mainThreadId,
              entryId,
              status: "failed",
              executionPath: finalPath,
              assistantText: finalText,
              omittedContextNotice: omittedNotice,
              errorCode: failureCode,
              errorMessage: failureMessage,
              now: doneTs,
            })
            .pipe(Effect.ignore);
          yield* callbacks.onStatus({
            mainThreadId,
            questionId: question.id,
            entryId,
            status: "failed",
            errorCode: failureCode,
            errorMessage: failureMessage,
          });
        }
      }).pipe(
        Effect.ensuring(
          Effect.gen(function* () {
            yield* Fiber.interrupt(pumpFiber).pipe(Effect.ignore);
            yield* subscription.close.pipe(Effect.ignore);
          }),
        ),
      );
    });

    const cleanup = Effect.fn("InlineQuestionRunner.cleanup")(function* (
      exit: Exit.Exit<
        void,
        ProviderSessionManager.ProviderSessionManagerV2Error | ProviderAdapter.ProviderAdapterError
      >,
    ) {
      const runtime = yield* Ref.get(openedRuntimeRef);
      const providerThread = yield* Ref.get(activeProviderThreadRef);
      const providerTurnId = yield* Ref.get(activeProviderTurnIdRef);

      if (Exit.isFailure(exit)) {
        if (Cause.hasInterruptsOnly(exit.cause)) {
          if (
            runtime !== undefined &&
            providerThread !== undefined &&
            providerTurnId !== undefined
          ) {
            yield* runtime.interruptTurn({ providerThread, providerTurnId }).pipe(Effect.ignore);
          }
          // F8: Atomically transition to `cancelled` only when the entry is still active and has not
          // been invalidated by rollback; emit `cancelled` only after the SQLite write succeeds.
          const cancelTs = yield* nowIso();
          const transitioned = yield* store
            .cancelEntryIfActive({
              mainThreadId,
              entryId,
              assistantText: yield* Ref.get(assistantTextRef),
              now: cancelTs,
            })
            .pipe(Effect.orElseSucceed(() => false));
          if (transitioned) {
            yield* callbacks.onStatus({
              mainThreadId,
              questionId: question.id,
              entryId,
              status: "cancelled",
            });
          }
        } else {
          const { code, message } = summarizeCause(exit.cause);
          yield* failEntry(code, message);
        }
      }

      if (
        runtime !== undefined &&
        providerThread !== undefined &&
        runtime.unloadThread !== undefined
      ) {
        yield* runtime
          .unloadThread({ providerThread, awaitClosed: true, archive: true })
          .pipe(Effect.ignore);
      }

      // Deterministic teardown & per-entry MCP credential revocation (Round 3 P2).
      yield* sessionManager
        .detach({
          providerSessionId,
          threadId: ephemeralThreadId,
          detail: "Inline question completed",
          revokeMcpCredential: true,
        })
        .pipe(Effect.ignore);

      yield* Scope.close(sessionScope, exit).pipe(Effect.ignore);

      // Antigravity persists local conversation files per ephemeral session; sweep them after detach.
      if (
        adapter.driver === "antigravity" &&
        cwd !== null &&
        providerThread?.nativeThreadRef?.nativeId != null &&
        Option.isSome(runtimeEnv.fileSystem) &&
        Option.isSome(runtimeEnv.path)
      ) {
        const profileDirectory = yield* resolveAntigravityProfileDirectoryForInstance({
          providerInstanceId: question.providerInstanceId,
          env: runtimeEnv,
        });
        if (profileDirectory !== undefined) {
          yield* removeAntigravitySessionFiles({
            profileDirectory,
            sessionId: providerThread.nativeThreadRef.nativeId,
            cwd,
          }).pipe(
            Effect.provideService(FileSystem.FileSystem, runtimeEnv.fileSystem.value),
            Effect.provideService(Path.Path, runtimeEnv.path.value),
            Effect.ignore,
          );
        }
      }
    }, Effect.uninterruptible);

    yield* executeRun.pipe(Effect.onExit(cleanup), Effect.ignore);
  });

  return InlineQuestionRunner.of({ runEntry });
});

export const layer: Layer.Layer<
  InlineQuestionRunner,
  never,
  | InlineQuestionStore.InlineQuestionStore
  | InlineQuestionSnapshot.InlineQuestionSnapshot
  | ProjectionStore.ProjectionStoreV2
  | ProviderAdapterRegistry.ProviderAdapterRegistryV2
  | ProviderSessionManager.ProviderSessionManagerV2
  | CommandPolicy.CommandPolicyV2
> = Layer.effect(InlineQuestionRunner, make);
