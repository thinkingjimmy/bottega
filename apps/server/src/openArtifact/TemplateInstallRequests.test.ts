/**
 * [INPUT]: In-memory Orchestration V2 runtime (Orchestrator, EventSink, ProjectionStore, ThreadManagementService) and TemplateInstallRequests.
 * [OUTPUT]: Unit & orchestration tests covering ask-mode approval/decline, steer/interrupt auto-dismiss, full-access YOLO auto-install, and hard policy rejection in all modes.
 * [POS]: Focused behavioral tests beside `TemplateInstallRequests.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  CommandId,
  EventId,
  MessageId,
  NodeId,
  ProjectId,
  ProviderSessionId,
  ProviderThreadId,
  ProviderTurnId,
  RunAttemptId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactTemplateError,
  type InstalledTemplateRecord,
  type OpenArtifactTemplatesPreviewInstallResult,
} from "@t3tools/contracts/bottega";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as CommandReceiptStore from "../orchestration-v2/CommandReceiptStore.ts";
import * as EffectOutbox from "../orchestration-v2/EffectOutbox.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as LegacyV1ThreadImporter from "../orchestration-v2/legacy/LegacyV1ThreadImporter.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TemplateInstallRequests from "./TemplateInstallRequests.ts";

const now = DateTime.makeUnsafe("2026-12-26T00:00:00.000Z");
const threadId = ThreadId.make("thread-template-install");
const projectId = ProjectId.make("project-1");
const instanceId = ProviderInstanceId.make("codex");
const driver = ProviderDriverKind.make("codex");
const modelSelection = { instanceId, model: "gpt-5.4" };
const providerSessionId = ProviderSessionId.make("session-1");
const providerThreadId = ProviderThreadId.make("provider-thread-1");
const runId = RunId.make("run-1");
const rootNodeId = NodeId.make("node-root");
const attemptId = RunAttemptId.make("attempt-1");
const providerTurnId = ProviderTurnId.make("provider-turn-1");
const VERIFIED_SHA256 = "5a9f52e8".repeat(8);

const stubAdapter = {
  instanceId,
  driver,
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: (input) =>
    Effect.succeed({
      instanceId,
      driver,
      providerSessionId: input.providerSessionId,
      providerSession: {
        id: input.providerSessionId,
        driver,
        providerInstanceId: instanceId,
        status: "ready",
        cwd: input.runtimePolicy.cwd,
        model: modelSelection.model,
        capabilities: CodexProviderCapabilities,
        createdAt: now,
        updatedAt: now,
        lastError: null,
      },
      events: Stream.never,
    } as unknown as ProviderAdapter.ProviderAdapterSessionRuntime),
} as ProviderAdapter.ProviderAdapter["Service"];

const installedPodcastRecord: InstalledTemplateRecord = {
  id: "podcast-digest",
  uid: "ecf4de6f-0000-4000-8000-000000000001",
  version: "2.7.0",
  digest: "0209b00f",
  sha256: VERIFIED_SHA256,
  base: "docs",
  name: "Podcast Digest",
  title: "Podcast Digest",
  summary: "Turn podcast transcripts into docs.",
  description: "Turn podcast transcripts into docs.",
  author: "Open Artifacts",
  category: "writing",
  tags: [],
  related: [],
  inputs: [],
  modes: [],
  voiceoverCapability: "none",
  cachedIconDataUrl: null,
  marketplace: { name: "open-artifacts", slug: "podcast-digest" },
  installedFrom: "open-artifacts:podcast-digest@2.7.0",
};

const compatiblePreview: OpenArtifactTemplatesPreviewInstallResult = {
  allowed: true,
  sha256: VERIFIED_SHA256,
  id: "podcast-digest",
  uid: installedPodcastRecord.uid,
  name: "Podcast Digest",
  version: "2.7.0",
  digest: "0209b00f",
  base: "docs",
  bases: ["docs"],
  source: "podcast-digest@open-artifacts",
  starterFiles: [],
  skillSummary: { path: "podcast-digest/SKILL.md", chars: 200, lines: 10 },
  warnings: [],
};

const incompatibleXhsPreview: OpenArtifactTemplatesPreviewInstallResult = {
  allowed: false,
  reasonCode: "starter_contains_script_or_external_resource",
  reasonMessage: "Starter canvas contains DCLogic script and fonts.googleapis.com link.",
  id: "xhs-book-cards",
  uid: "06b397de-0000-4000-8000-000000000003",
  name: "XHS Book Cards",
  version: "2.6.0",
  digest: "b84ca4d4",
  base: "design",
  bases: ["design"],
  source: "xhs-book-cards@open-artifacts",
  starterFiles: ["starter/project/01-cover.dc.html"],
  skillSummary: null,
  warnings: [],
};

const withInstallService = <A, E>(
  body: (ctx: {
    readonly service: TemplateInstallRequests.TemplateInstallRequests["Service"];
    readonly threads: ThreadManagementService.ThreadManagementService["Service"];
    readonly projections: ProjectionStore.ProjectionStoreV2["Service"];
    readonly eventSink: EventSink.EventSinkV2["Service"];
    readonly outbox: EffectOutbox.EffectOutboxV2["Service"];
    readonly installedShas: string[];
    readonly previewedEntries: string[];
  }) => Effect.Effect<A, E>,
  options: {
    readonly runtimeMode?: RuntimeMode;
    readonly previewResult?: OpenArtifactTemplatesPreviewInstallResult;
    readonly onPreviewInstall?: () => Effect.Effect<
      OpenArtifactTemplatesPreviewInstallResult,
      OpenArtifactTemplateError
    >;
    readonly openSession?: boolean;
  } = {},
) =>
  Effect.gen(function* () {
    const installedShas: string[] = [];
    const previewedEntries: string[] = [];
    let isInstalled = false;

    const layerDb = SqlitePersistence.layerMemory;
    const layerSettings = ServerSettings.layerTest();
    const layerCore = ProviderReplayHarness.layerWithRegistry(
      { name: "template-install-requests" },
      ProviderAdapterRegistry.layerFromAdapters([stubAdapter]),
      { databaseLayer: layerDb, runEffectWorker: false },
    );
    const layerThreads = ThreadManagementService.layer.pipe(
      Layer.provideMerge(layerCore),
      Layer.provide(
        LegacyV1ThreadImporter.layer.pipe(Layer.provide(layerCore), Layer.provide(layerDb)),
      ),
      Layer.provide(CommandReceiptStore.layer.pipe(Layer.provide(layerDb))),
      Layer.provideMerge(layerSettings),
    );
    const layerProjection = ProjectionStore.layer.pipe(
      Layer.provide(NodeCrypto.layerDigest),
      Layer.provide(layerDb),
    );
    const layerOutbox = EffectOutbox.layer.pipe(Layer.provide(layerDb));
    const layerDeps = Layer.mergeAll(
      NodeCrypto.layer,
      NodeServices.layer,
      layerCore,
      layerOutbox,
      layerProjection,
      layerThreads,
    );
    const layerAll = TemplateInstallRequests.layer.pipe(Layer.provideMerge(layerDeps));

    return yield* Effect.gen(function* () {
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const providerSessions = yield* ProviderSessionManager.ProviderSessionManagerV2;
      const outbox = yield* EffectOutbox.EffectOutboxV2;
      const service = yield* TemplateInstallRequests.TemplateInstallRequests;
      const threads = yield* ThreadManagementService.ThreadManagementService;
      const eventSink = yield* EventSink.EventSinkV2;

      yield* service.registerTemplates({
        getInstalledById: (id) =>
          Effect.succeed(
            isInstalled && id === installedPodcastRecord.id ? installedPodcastRecord : null,
          ),
        previewInstall: ({ entryKey }) =>
          Effect.gen(function* () {
            previewedEntries.push(entryKey);
            if (options.onPreviewInstall) {
              return yield* options.onPreviewInstall();
            }
            return options.previewResult ?? compatiblePreview;
          }),
        install: ({ sha256 }) =>
          Effect.sync(() => {
            installedShas.push(sha256);
            isInstalled = true;
            return { installed: installedPodcastRecord };
          }),
      });

      yield* projections.apply({
        id: EventId.make("seed:thread"),
        type: "thread.created",
        threadId,
        occurredAt: now,
        payload: {
          id: threadId,
          projectId,
          title: "Template install thread",
          providerInstanceId: instanceId,
          modelSelection,
          runtimeMode: options.runtimeMode ?? "approval-required",
          interactionMode: "default",
          branch: null,
          worktreePath: null,
          createdBy: "user",
          creationSource: "web",
          activeProviderThreadId: providerThreadId,
          lineage: {
            rootThreadId: threadId,
            parentThreadId: null,
            relationshipToParent: null,
          },
          forkedFrom: null,
          createdAt: now,
          updatedAt: now,
          archivedAt: null,
          settledOverride: null,
          settledAt: null,
          lastVisitedAt: null,
          deletedAt: null,
        },
      });
      if (options.openSession === true) {
        yield* providerSessions
          .open({
            threadId,
            providerSessionId,
            modelSelection,
            runtimePolicy: {
              cwd: process.cwd(),
              runtimeMode: options.runtimeMode ?? "approval-required",
              interactionMode: "default",
            },
          })
          .pipe(Effect.orDie);
      }
      yield* projections.apply({
        id: EventId.make("seed:provider-session"),
        type: "provider-session.attached",
        threadId,
        occurredAt: now,
        payload: {
          id: providerSessionId,
          driver,
          providerInstanceId: instanceId,
          status: "ready",
          cwd: "/repo",
          model: modelSelection.model,
          capabilities: CodexProviderCapabilities,
          createdAt: now,
          updatedAt: now,
          lastError: null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:provider-thread"),
        type: "provider-thread.updated",
        threadId,
        occurredAt: now,
        payload: {
          id: providerThreadId,
          driver,
          providerInstanceId: instanceId,
          providerSessionId,
          appThreadId: threadId,
          ownerNodeId: null,
          nativeThreadRef: { driver, nativeId: "native-1", strength: "strong" },
          nativeConversationHeadRef: null,
          status: "active",
          firstRunOrdinal: 1,
          lastRunOrdinal: 1,
          handoffIds: [],
          forkedFrom: null,
          createdAt: now,
          updatedAt: now,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:run"),
        type: "run.created",
        threadId,
        occurredAt: now,
        payload: {
          id: runId,
          threadId,
          ordinal: 1,
          providerInstanceId: instanceId,
          modelSelection,
          providerThreadId,
          userMessageId: MessageId.make("message-1"),
          rootNodeId,
          activeAttemptId: attemptId,
          status: "running",
          requestedAt: now,
          startedAt: now,
          completedAt: null,
          checkpointId: null,
          contextHandoffId: null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:node"),
        type: "node.updated",
        threadId,
        occurredAt: now,
        payload: {
          id: rootNodeId,
          threadId,
          runId,
          parentNodeId: null,
          rootNodeId,
          kind: "root_turn",
          status: "running",
          countsForRun: true,
          providerThreadId,
          providerTurnId,
          nativeItemRef: null,
          runtimeRequestId: null,
          checkpointScopeId: null,
          startedAt: now,
          completedAt: null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:attempt"),
        type: "run-attempt.created",
        threadId,
        occurredAt: now,
        payload: {
          id: attemptId,
          runId,
          attemptOrdinal: 1,
          rootNodeId,
          providerInstanceId: instanceId,
          providerThreadId,
          providerTurnId,
          reason: "initial",
          status: "running",
          startedAt: now,
          completedAt: null,
        },
      });
      yield* projections.apply({
        id: EventId.make("seed:turn"),
        type: "provider-turn.updated",
        threadId,
        occurredAt: now,
        payload: {
          id: providerTurnId,
          providerThreadId,
          nodeId: rootNodeId,
          runAttemptId: attemptId,
          nativeTurnRef: { driver, nativeId: "turn-1", strength: "strong" },
          ordinal: 1,
          status: "running",
          startedAt: now,
          completedAt: null,
        },
      });

      return yield* body({
        service,
        threads,
        projections,
        eventSink,
        outbox,
        installedShas,
        previewedEntries,
      });
    }).pipe(Effect.provide(layerAll));
  }).pipe(Effect.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)));

it.effect(
  "ask mode blocks on pending TurnItem, installs exact verified sha256 on approval, and resumes same turn",
  () =>
    withInstallService(({ service, threads, eventSink, installedShas, previewedEntries }) =>
      Effect.gen(function* () {
        const startSeq = yield* eventSink.latestSequence();
        const pendingCardFiber = yield* eventSink
          .stream({ threadId, afterSequence: startSeq })
          .pipe(
            Stream.filterMap(({ event }) =>
              event.type === "turn-item.updated" &&
              event.payload.type === "template_install_request" &&
              event.payload.installStatus === "pending"
                ? Result.succeed(event.payload)
                : Result.failVoid,
            ),
            Stream.runHead,
            Effect.forkChild({ startImmediately: true }),
          );

        const requestFiber = yield* service
          .requestInstall({
            threadId,
            entryKey: "podcast-digest@open-artifacts",
            reason: "Format this interview transcript as a structured digest.",
          })
          .pipe(Effect.forkChild);

        const pendingCard = Option.getOrThrow(yield* Fiber.join(pendingCardFiber));
        expect(pendingCard.sha256).toBe(VERIFIED_SHA256);
        expect(pendingCard.status).toBe("waiting");
        expect(installedShas).toEqual([]);

        const answered = yield* service.answer({
          threadId,
          turnItemId: pendingCard.id,
          decision: "install",
        });
        expect(answered).toEqual({ status: "installed", installedVersion: "2.7.0" });

        const outcome = yield* Fiber.join(requestFiber);
        expect(outcome).toEqual({
          status: "installed",
          id: "podcast-digest",
          version: "2.7.0",
          base: "docs",
          type_url: "open-artifact://type/podcast-digest",
        });
        expect(previewedEntries).toEqual(["podcast-digest@open-artifacts"]);
        expect(installedShas).toEqual([VERIFIED_SHA256]);

        const { turnItems } = yield* threads
          .getThreadRecords(threadId, ["turnItems"], {
            turnItemTypes: ["template_install_request"],
            messageRoles: [],
          })
          .pipe(Effect.orDie);
        const settled = turnItems.find((item) => item.id === pendingCard.id);
        expect(settled?.type === "template_install_request" && settled.installStatus).toBe(
          "installed",
        );
        expect(settled?.status).toBe("completed");
      }),
    ),
);

it.effect("ask mode records decline without installing and rejects duplicate answers", () =>
  withInstallService(({ service, eventSink, installedShas }) =>
    Effect.gen(function* () {
      const startSeq = yield* eventSink.latestSequence();
      const pendingCardFiber = yield* eventSink.stream({ threadId, afterSequence: startSeq }).pipe(
        Stream.filterMap(({ event }) =>
          event.type === "turn-item.updated" &&
          event.payload.type === "template_install_request" &&
          event.payload.installStatus === "pending"
            ? Result.succeed(event.payload)
            : Result.failVoid,
        ),
        Stream.runHead,
        Effect.forkChild({ startImmediately: true }),
      );

      const requestFiber = yield* service
        .requestInstall({ threadId, entryKey: "podcast-digest@open-artifacts" })
        .pipe(Effect.forkChild);

      const pendingCard = Option.getOrThrow(yield* Fiber.join(pendingCardFiber));
      const answered = yield* service.answer({
        threadId,
        turnItemId: pendingCard.id,
        decision: "decline",
      });
      expect(answered).toEqual({ status: "declined" });
      expect(installedShas).toEqual([]);

      const outcome = yield* Fiber.join(requestFiber);
      expect(outcome.status).toBe("declined");

      const secondAnswerErr = yield* service
        .answer({ threadId, turnItemId: pendingCard.id, decision: "install" })
        .pipe(Effect.flip);
      expect(secondAnswerErr.code).toBe("already_answered");
    }),
  ),
);

it.effect(
  "auto-dismisses pending template_install_request card when run is interrupted or user steers",
  () =>
    withInstallService(
      ({ service, threads, eventSink, outbox, installedShas }) =>
        Effect.gen(function* () {
          // 1. User steer auto-dismisses the pending card without installing.
          const steerStartSeq = yield* eventSink.latestSequence();
          const steerCardFiber = yield* eventSink
            .stream({ threadId, afterSequence: steerStartSeq })
            .pipe(
              Stream.filterMap(({ event }) =>
                event.type === "turn-item.updated" &&
                event.payload.type === "template_install_request" &&
                event.payload.installStatus === "pending"
                  ? Result.succeed(event.payload)
                  : Result.failVoid,
              ),
              Stream.runHead,
              Effect.forkChild({ startImmediately: true }),
            );

          const steerRequestFiber = yield* service
            .requestInstall({
              threadId,
              entryKey: "podcast-digest@open-artifacts",
              clientRequestId: "steer-dismiss-case",
            })
            .pipe(Effect.forkChild);

          const steerCard = Option.getOrThrow(yield* Fiber.join(steerCardFiber));
          yield* threads
            .dispatch({
              type: "message.dispatch",
              commandId: CommandId.make("steer-template-install"),
              threadId,
              messageId: MessageId.make("msg-steer-template"),
              text: "Never mind, just write a plain doc instead.",
              attachments: [],
              dispatchMode: { type: "steer_active", targetRunId: runId },
              createdBy: "user",
              creationSource: "web",
            })
            .pipe(Effect.orDie);

          // Settle the enqueued provider-turn.steer outbox entry deterministically without sleeping.
          const cancelledIds = yield* outbox
            .cancelUnsettled({
              threadId,
              effectTypes: ["provider-turn.steer"],
              reason: "settled in test",
            })
            .pipe(Effect.orDie);
          yield* outbox.signalCancellations(cancelledIds);

          const steerOutcome = yield* Fiber.join(steerRequestFiber);
          expect(steerOutcome.status).toBe("cancelled");
          expect(installedShas).toEqual([]);

          const { turnItems: afterSteerItems } = yield* threads
            .getThreadRecords(threadId, ["turnItems"], {
              turnItemTypes: ["template_install_request"],
              messageRoles: [],
            })
            .pipe(Effect.orDie);
          const steerDismissed = afterSteerItems.find((item) => item.id === steerCard.id);
          expect(
            steerDismissed?.type === "template_install_request" && steerDismissed.installStatus,
          ).toBe("cancelled");

          // 2. Run interrupt also auto-dismisses a pending card.
          const startSeq = yield* eventSink.latestSequence();
          const pendingCardFiber = yield* eventSink
            .stream({ threadId, afterSequence: startSeq })
            .pipe(
              Stream.filterMap(({ event }) =>
                event.type === "turn-item.updated" &&
                event.payload.type === "template_install_request" &&
                event.payload.installStatus === "pending"
                  ? Result.succeed(event.payload)
                  : Result.failVoid,
              ),
              Stream.runHead,
              Effect.forkChild({ startImmediately: true }),
            );

          const requestFiber = yield* service
            .requestInstall({
              threadId,
              entryKey: "podcast-digest@open-artifacts",
              clientRequestId: "interrupt-dismiss-case",
            })
            .pipe(Effect.forkChild);

          const pendingCard = Option.getOrThrow(yield* Fiber.join(pendingCardFiber));

          yield* threads
            .dispatch({
              type: "run.interrupt",
              commandId: CommandId.make("interrupt-template-install"),
              threadId,
              runId,
              reason: "Stopped by user",
            })
            .pipe(Effect.orDie);

          const outcome = yield* Fiber.join(requestFiber);
          expect(outcome.status).toBe("cancelled");
          expect(installedShas).toEqual([]);

          const { turnItems } = yield* threads
            .getThreadRecords(threadId, ["turnItems"], {
              turnItemTypes: ["template_install_request"],
              messageRoles: [],
            })
            .pipe(Effect.orDie);
          const dismissed = turnItems.find((item) => item.id === pendingCard.id);
          expect(dismissed?.type === "template_install_request" && dismissed.installStatus).toBe(
            "cancelled",
          );
        }),
      { openSession: true },
    ),
);

it.effect(
  "full-access (YOLO) mode skips human wait, still runs previewInstall scan, installs with sha256, and writes auto_installed TurnItem",
  () =>
    withInstallService(
      ({ service, threads, installedShas, previewedEntries }) =>
        Effect.gen(function* () {
          const outcome = yield* service.requestInstall({
            threadId,
            entryKey: "podcast-digest@open-artifacts",
          });
          expect(outcome).toEqual({
            status: "auto_installed",
            id: "podcast-digest",
            version: "2.7.0",
            base: "docs",
            type_url: "open-artifact://type/podcast-digest",
          });
          expect(previewedEntries).toEqual(["podcast-digest@open-artifacts"]);
          expect(installedShas).toEqual([VERIFIED_SHA256]);

          const { turnItems } = yield* threads
            .getThreadRecords(threadId, ["turnItems"], {
              turnItemTypes: ["template_install_request"],
              messageRoles: [],
            })
            .pipe(Effect.orDie);
          const item = turnItems.find((candidate) => candidate.type === "template_install_request");
          expect(item?.type === "template_install_request" && item.installStatus).toBe(
            "auto_installed",
          );
          expect(item?.status).toBe("completed");
        }),
      { runtimeMode: "full-access" },
    ),
);

it.effect(
  "hard-rejects incompatible packages (xhs-book-cards) and non-official sources even in full-access mode",
  () =>
    withInstallService(
      ({ service, threads, installedShas }) =>
        Effect.gen(function* () {
          const xhsErr = yield* service
            .requestInstall({
              threadId,
              entryKey: "xhs-book-cards@open-artifacts",
            })
            .pipe(Effect.flip);
          expect(xhsErr).toBeInstanceOf(OpenArtifactTemplateError);
          expect(xhsErr.code).toBe("incompatible");
          expect(xhsErr.reasonCode).toBe("starter_contains_script_or_external_resource");

          const nonOfficialErr = yield* service
            .requestInstall({
              threadId,
              entryKey: "podcast-digest@third-party",
            })
            .pipe(Effect.flip);
          expect(nonOfficialErr.code).toBe("incompatible");
          expect(nonOfficialErr.reasonCode).toBe("non_official_source");

          expect(installedShas).toEqual([]);
          const { turnItems } = yield* threads
            .getThreadRecords(threadId, ["turnItems"], {
              turnItemTypes: ["template_install_request"],
              messageRoles: [],
            })
            .pipe(Effect.orDie);
          expect(turnItems).toHaveLength(0);
        }),
      { runtimeMode: "full-access", previewResult: incompatibleXhsPreview },
    ),
);

it.effect(
  "rechecks permissions after previewInstall so narrowing from full-access to approval-required requires approval instead of auto-installing",
  () =>
    Effect.gen(function* () {
      const previewStarted = yield* Deferred.make<void>();
      const releasePreview = yield* Deferred.make<void>();

      yield* withInstallService(
        ({ service, threads, projections, eventSink, installedShas }) =>
          Effect.gen(function* () {
            const startSeq = yield* eventSink.latestSequence();
            const pendingCardFiber = yield* eventSink
              .stream({ threadId, afterSequence: startSeq })
              .pipe(
                Stream.filterMap(({ event }) =>
                  event.type === "turn-item.updated" &&
                  event.payload.type === "template_install_request" &&
                  event.payload.installStatus === "pending"
                    ? Result.succeed(event.payload)
                    : Result.failVoid,
                ),
                Stream.runHead,
                Effect.forkChild({ startImmediately: true }),
              );

            const requestFiber = yield* service
              .requestInstall({
                threadId,
                entryKey: "podcast-digest@open-artifacts",
              })
              .pipe(Effect.forkChild({ startImmediately: true }));

            yield* Deferred.await(previewStarted);
            // Narrow runtimeMode while network preview is in flight.
            const projection = yield* threads.getThreadProjection(threadId).pipe(Effect.orDie);
            yield* projections.apply({
              id: EventId.make("evt-narrow-runtime-mode"),
              type: "thread.runtime-mode-updated",
              threadId,
              occurredAt: now,
              payload: {
                ...projection.thread,
                runtimeMode: "approval-required",
                updatedAt: now,
              },
            });
            yield* Deferred.succeed(releasePreview, undefined);

            const pendingCard = Option.getOrThrow(yield* Fiber.join(pendingCardFiber));
            expect(pendingCard.installStatus).toBe("pending");
            expect(installedShas).toEqual([]);

            yield* service.answer({
              threadId,
              turnItemId: pendingCard.id,
              decision: "decline",
            });
            const outcome = yield* Fiber.join(requestFiber);
            expect(outcome.status).toBe("declined");
            expect(installedShas).toEqual([]);
          }),
        {
          runtimeMode: "full-access",
          onPreviewInstall: () =>
            Deferred.succeed(previewStarted, undefined).pipe(
              Effect.andThen(Deferred.await(releasePreview)),
              Effect.as(compatiblePreview),
            ),
        },
      );
    }),
);

it.effect(
  "persists cancelled card status when the run ends terminally without an explicit steer or interrupt",
  () =>
    withInstallService(({ service, threads, eventSink, installedShas }) =>
      Effect.gen(function* () {
        const startSeq = yield* eventSink.latestSequence();
        const pendingCardFiber = yield* eventSink
          .stream({ threadId, afterSequence: startSeq })
          .pipe(
            Stream.filterMap(({ event }) =>
              event.type === "turn-item.updated" &&
              event.payload.type === "template_install_request" &&
              event.payload.installStatus === "pending"
                ? Result.succeed(event.payload)
                : Result.failVoid,
            ),
            Stream.runHead,
            Effect.forkChild({ startImmediately: true }),
          );

        const requestFiber = yield* service
          .requestInstall({
            threadId,
            entryKey: "podcast-digest@open-artifacts",
          })
          .pipe(Effect.forkChild({ startImmediately: true }));

        const pendingCard = Option.getOrThrow(yield* Fiber.join(pendingCardFiber));

        const { runs } = yield* threads
          .getThreadRecords(threadId, ["runs"], { runIds: [runId] })
          .pipe(Effect.orDie);
        yield* eventSink
          .write({
            events: [
              {
                id: EventId.make("evt-provider-run-failed"),
                type: "run.updated",
                threadId,
                runId,
                occurredAt: now,
                payload: {
                  ...runs[0]!,
                  status: "failed",
                  completedAt: now,
                },
              },
            ],
          })
          .pipe(Effect.orDie);

        const outcome = yield* Fiber.join(requestFiber);
        expect(outcome.status).toBe("cancelled");
        expect(installedShas).toEqual([]);

        const { turnItems } = yield* threads
          .getThreadRecords(threadId, ["turnItems"], {
            turnItemTypes: ["template_install_request"],
            messageRoles: [],
          })
          .pipe(Effect.orDie);
        const closed = turnItems.find((item) => item.id === pendingCard.id);
        expect(closed?.type === "template_install_request" && closed.installStatus).toBe(
          "cancelled",
        );
      }),
    ),
);

it.effect("discloses HTTPS Google Fonts in safetySummary for Slides template install cards", () =>
  withInstallService(
    ({ service, eventSink }) =>
      Effect.gen(function* () {
        const startSeq = yield* eventSink.latestSequence();
        const pendingCardFiber = yield* eventSink
          .stream({ threadId, afterSequence: startSeq })
          .pipe(
            Stream.filterMap(({ event }) =>
              event.type === "turn-item.updated" &&
              event.payload.type === "template_install_request" &&
              event.payload.installStatus === "pending"
                ? Result.succeed(event.payload)
                : Result.failVoid,
            ),
            Stream.runHead,
            Effect.forkChild({ startImmediately: true }),
          );

        const requestFiber = yield* service
          .requestInstall({
            threadId,
            entryKey: "slides-editorial@open-artifacts",
          })
          .pipe(Effect.forkChild({ startImmediately: true }));

        const pendingCard = Option.getOrThrow(yield* Fiber.join(pendingCardFiber));
        expect(pendingCard.safetySummary).toContain("Google Fonts over HTTPS");

        yield* service.answer({
          threadId,
          turnItemId: pendingCard.id,
          decision: "decline",
        });
        const outcome = yield* Fiber.join(requestFiber);
        expect(outcome.status).toBe("declined");
      }),
    {
      previewResult: {
        ...compatiblePreview,
        id: "slides-editorial",
        uid: "ecf4de6f-0000-4000-8000-000000000009",
        name: "Editorial Slides",
        base: "slides",
        bases: ["slides"],
        source: "slides-editorial@open-artifacts",
      },
    },
  ),
);
