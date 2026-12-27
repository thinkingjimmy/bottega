/**
 * [INPUT]: In-memory Orchestration V2 runtime (SqlitePersistence, ThreadLaunchService, ThreadManagementService, AttachmentClaims), temp attachment uploads, and TemplateSubmissionStore.
 * [OUTPUT]: Unit & integration tests covering subtitle-only source attachment claims, 409 contentHash/projectId conflicts, all 3 crash-point restart recoveries, queued digest drift, bottegaSubmissionId dedup, ended_without_artifact, and same-thread second artifact creation.
 * [POS]: Focused behavioral tests beside `TemplateSubmissionStore.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Seeds and verifies uploaded attachment files and atomic submission ledger files directly on disk.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { CommandId, EventId, MessageId, ProjectId, RunId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  OpenArtifactTemplateError,
  type InstalledTemplateRecord,
  type OpenArtifactTemplateSubmitInput,
} from "@t3tools/contracts/bottega";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import { createPendingAttachmentId, resolveAttachmentPath } from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as DocumentText from "../provider/DocumentText.ts";
import {
  makeTemplateSubmissionStore,
  type TemplateSubmissionStore,
  type TemplateSubmissionTestHooks,
} from "./TemplateSubmissionStore.ts";

const instanceId = ProviderInstanceId.make("codex");
const driver = ProviderDriverKind.make("codex");
const modelSelection = { instanceId, model: "gpt-5.4" };

const stubAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
  instanceId,
  driver,
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
  openSession: () => Effect.die("TemplateSubmissionStore.test does not open provider sessions"),
};

function makePodcastTemplate(
  overrides?: Partial<InstalledTemplateRecord>,
): InstalledTemplateRecord {
  return {
    id: "podcast-digest",
    uid: "ecf4de6f-0000-4000-8000-000000000001",
    version: "2.7.0",
    digest: "digest-v1-aaaaaaaaaaaaaaaa",
    sha256: "a".repeat(64),
    base: "docs",
    name: "Podcast Digest",
    title: "Podcast Digest",
    summary: "Turn podcast transcripts into structured docs.",
    description: "Turn podcast transcripts into structured docs.",
    author: "Open Artifacts",
    category: "writing",
    tags: ["podcast"],
    related: [],
    inputs: [
      { id: "source", label: "Transcript or audio notes", type: "source", required: true },
      {
        id: "length",
        label: "Length",
        type: "select",
        options: ["short", "medium", "detailed"],
        default: "medium",
      },
      { id: "intro", label: "Include intro", type: "boolean", default: true },
    ],
    modes: [
      { id: "both", label: "Digest + Transcript", prompt: "Produce both." },
      { id: "transcript", label: "Transcript only", prompt: "Produce clean transcript." },
      { id: "digest", label: "Digest only", prompt: "Produce concise digest." },
    ],
    voiceoverCapability: "none",
    cachedIconDataUrl: null,
    marketplace: { name: "open-artifacts", slug: "podcast-digest" },
    installedFrom: "open-artifacts:podcast-digest@2.7.0",
    ...overrides,
  };
}

const withSubmissionHarness = <A, E>(
  body: (ctx: {
    readonly projectId: ProjectId;
    readonly otherProjectId: ProjectId;
    readonly ledgerPath: string;
    readonly attachmentsDir: string;
    readonly threads: ThreadManagementService.ThreadManagementService["Service"];
    readonly eventSink: EventSink.EventSinkV2["Service"];
    readonly openStore: (options?: {
      readonly getInstalled?: (id: string) => InstalledTemplateRecord | null;
      readonly resolveProjectRuntimeMode?:
        | ((
            projectId: ProjectId,
          ) => Effect.Effect<"approval-required" | "full-access", OpenArtifactTemplateError>)
        | null;
      readonly findArtifactIdBySubmissionId?: (
        submissionId: string,
      ) => Effect.Effect<typeof OpenArtifactId.Type | null, OpenArtifactTemplateError>;
      readonly testHooks?: TemplateSubmissionTestHooks;
    }) => Effect.Effect<TemplateSubmissionStore, never>;
  }) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const tempRoot = yield* fs.makeTempDirectoryScoped({ prefix: "oa-template-submission-" });
    const workspaceA = path.join(tempRoot, "project-a");
    const workspaceB = path.join(tempRoot, "project-b");
    yield* fs.makeDirectory(workspaceA, { recursive: true });
    yield* fs.makeDirectory(workspaceB, { recursive: true });
    const ledgerPath = path.join(tempRoot, "open-artifact", "template-submissions.json");

    const layerBase = McpToolkitSupport.makeMcpTestBaseLayer({
      prefix: "oa-sub-cfg-",
      name: "template-submission",
      baseDir: tempRoot,
      adapterRegistry: ProviderAdapterRegistry.layerFromAdapters([stubAdapter]),
      runEffectWorker: false,
    });
    const layerDocs = DocumentText.layer.pipe(Layer.provideMerge(NodeServices.layer));
    const layerAll = Layer.mergeAll(layerBase, layerDocs);

    return yield* Effect.gen(function* () {
      const projects = yield* ProjectService.ProjectService;
      const serverConfig = yield* ServerConfig.ServerConfig;
      const threads = yield* ThreadManagementService.ThreadManagementService;
      const eventSink = yield* EventSink.EventSinkV2;
      const fileSystem = yield* FileSystem.FileSystem;
      const documentText = yield* DocumentText.DocumentText;
      const threadLaunch = yield* ThreadLaunchService.ThreadLaunchService;

      const projectA = yield* projects
        .create({
          commandId: CommandId.make("create-project-a"),
          projectId: ProjectId.make("project-a"),
          title: "Project A",
          workspaceRoot: workspaceA,
          defaultModelSelection: modelSelection,
        })
        .pipe(Effect.orDie);
      const projectB = yield* projects
        .create({
          commandId: CommandId.make("create-project-b"),
          projectId: ProjectId.make("project-b"),
          title: "Project B",
          workspaceRoot: workspaceB,
          defaultModelSelection: modelSelection,
        })
        .pipe(Effect.orDie);

      let currentTemplate: InstalledTemplateRecord | null = makePodcastTemplate();

      const openStore = (options?: {
        readonly getInstalled?: (id: string) => InstalledTemplateRecord | null;
        readonly resolveProjectRuntimeMode?:
          | ((
              projectId: ProjectId,
            ) => Effect.Effect<"approval-required" | "full-access", OpenArtifactTemplateError>)
          | null;
        readonly findArtifactIdBySubmissionId?: (
          submissionId: string,
        ) => Effect.Effect<typeof OpenArtifactId.Type | null, OpenArtifactTemplateError>;
        readonly testHooks?: TemplateSubmissionTestHooks;
      }) =>
        makeTemplateSubmissionStore({
          filePath: ledgerPath,
          getInstalledTemplate: (id) =>
            Effect.sync(() =>
              options?.getInstalled
                ? options.getInstalled(id)
                : currentTemplate && currentTemplate.id === id
                  ? currentTemplate
                  : null,
            ),
          ...(options?.resolveProjectRuntimeMode === null
            ? {}
            : {
                resolveProjectRuntimeMode:
                  options?.resolveProjectRuntimeMode ?? (() => Effect.succeed("full-access")),
              }),
          ...(options?.findArtifactIdBySubmissionId
            ? { findArtifactIdBySubmissionId: options.findArtifactIdBySubmissionId }
            : {}),
          testHooks: options?.testHooks,
        }).pipe(
          Effect.provideService(ServerConfig.ServerConfig, serverConfig),
          Effect.provideService(FileSystem.FileSystem, fileSystem),
          Effect.provideService(DocumentText.DocumentText, documentText),
          Effect.provideService(ThreadLaunchService.ThreadLaunchService, threadLaunch),
          Effect.provideService(ThreadManagementService.ThreadManagementService, threads),
        );

      return yield* body({
        projectId: projectA.id,
        otherProjectId: projectB.id,
        ledgerPath,
        attachmentsDir: serverConfig.attachmentsDir,
        threads,
        eventSink,
        openStore,
      });
    }).pipe(Effect.provide(layerAll));
  }).pipe(Effect.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer)));

function makeSubmitInput(
  projectId: ProjectId,
  overrides?: Partial<OpenArtifactTemplateSubmitInput>,
): OpenArtifactTemplateSubmitInput {
  const tpl = makePodcastTemplate();
  return {
    submissionId: "sub-0001",
    projectId,
    modelSelection,
    templateId: tpl.id,
    templateUid: tpl.uid,
    templateVersion: tpl.version,
    templateDigest: tpl.digest,
    modeId: "transcript",
    inputs: { source: "Episode 104 transcript text" },
    userNotes: "Keep speaker names.",
    attachments: [],
    ...overrides,
  };
}

it.effect(
  "claims subtitle-only source attachment via AttachmentClaims, survives temp cleanup, and rejects missing pending uploads",
  () =>
    withSubmissionHarness(({ projectId, attachmentsDir, threads, openStore }) =>
      Effect.gen(function* () {
        const store = yield* openStore();
        const srtContent = "1\n00:00:01,000 --> 00:00:03,000\nHello Bottega.\n";
        const pendingId = createPendingAttachmentId("srt");
        const pendingAttachment = {
          type: "file" as const,
          id: pendingId,
          name: "ep104-interview.srt",
          mimeType: "text/plain",
          sizeBytes: Buffer.byteLength(srtContent, "utf8"),
        };
        const pendingPath = resolveAttachmentPath({
          attachmentsDir,
          attachment: pendingAttachment,
        });
        expect(pendingPath).not.toBeNull();
        NodeFS.mkdirSync(NodePath.dirname(pendingPath!), { recursive: true });
        NodeFS.writeFileSync(pendingPath!, srtContent, "utf8");

        // Submit with EMPTY text in `inputs.source` and only the `.srt` file bound to inputKey: "source".
        const submitted = yield* store.submit(
          makeSubmitInput(projectId, {
            submissionId: "sub-srt-only",
            inputs: { source: "" },
            attachments: [{ inputKey: "source", ...pendingAttachment }],
          }),
        );
        expect(submitted.phase).toBe("message_accepted");
        if (submitted.phase !== "message_accepted") return;

        // Clean up the temporary pending upload directory and verify the claimed copy still exists.
        NodeFS.rmSync(pendingPath!, { force: true });
        const projection = yield* threads
          .getThreadProjection(submitted.threadId)
          .pipe(Effect.orDie);
        const claimedAttachment = projection.messages[0]?.attachments[0];
        expect(claimedAttachment).toBeDefined();
        expect(claimedAttachment?.id).not.toBe(pendingId);
        const claimedPath = resolveAttachmentPath({
          attachmentsDir,
          attachment: claimedAttachment!,
        });
        expect(claimedPath).not.toBeNull();
        expect(NodeFS.readFileSync(claimedPath!, "utf8")).toBe(srtContent);

        // Missing pending upload file must fail cleanly as invalid_request and not leave a stuck ledger entry.
        const missingId = createPendingAttachmentId("srt");
        const missingErr = yield* store
          .submit(
            makeSubmitInput(projectId, {
              submissionId: "sub-missing-file",
              inputs: { source: "" },
              attachments: [
                {
                  inputKey: "source",
                  type: "file",
                  id: missingId,
                  name: "missing.srt",
                  mimeType: "text/plain",
                  sizeBytes: 42,
                },
              ],
            }),
          )
          .pipe(Effect.flip);
        expect(missingErr.code).toBe("invalid_request");
        expect(yield* store.getStatus("sub-missing-file")).toEqual({
          phase: "not_found",
          submissionId: "sub-missing-file",
        });
      }),
    ),
);

it.effect(
  "returns 409 conflict when reusing a submissionId with another projectId or payload",
  () =>
    withSubmissionHarness(({ projectId, otherProjectId, openStore }) =>
      Effect.gen(function* () {
        const store = yield* openStore();
        const firstInput = makeSubmitInput(projectId, { submissionId: "sub-conflict" });
        const first = yield* store.submit(firstInput);
        expect(first.phase).toBe("message_accepted");

        const wrongProjectErr = yield* store
          .submit({ ...firstInput, projectId: otherProjectId })
          .pipe(Effect.flip);
        expect(wrongProjectErr.code).toBe("conflict");

        const wrongPayloadErr = yield* store
          .submit({ ...firstInput, userNotes: "Tampered notes" })
          .pipe(Effect.flip);
        expect(wrongPayloadErr.code).toBe("conflict");
      }),
    ),
);

it.effect("recovers across all 3 crash points on restart without duplicating threads or runs", () =>
  withSubmissionHarness(({ projectId, threads, openStore }) =>
    Effect.gen(function* () {
      // Crash point 1: failure BEFORE writing ledger.
      const input1 = makeSubmitInput(projectId, { submissionId: "sub-crash-1" });
      const storeCrash1 = yield* openStore({
        testHooks: {
          onBeforeLedgerWrite: () =>
            Effect.fail(
              new OpenArtifactTemplateError({
                code: "unavailable",
                message: "crash before ledger",
              }),
            ),
        },
      });
      expect((yield* storeCrash1.submit(input1).pipe(Effect.flip)).code).toBe("unavailable");
      const storeRecover1 = yield* openStore();
      const recovered1 = yield* storeRecover1.submit(input1);
      expect(recovered1.phase).toBe("message_accepted");

      // Crash point 2: failure AFTER writing ledger, BEFORE orchestration accepts launchThread.
      const input2 = makeSubmitInput(projectId, { submissionId: "sub-crash-2" });
      const storeCrash2 = yield* openStore({
        testHooks: {
          onAfterLedgerBeforeLaunch: () =>
            Effect.fail(
              new OpenArtifactTemplateError({
                code: "unavailable",
                message: "crash after ledger before launch",
              }),
            ),
        },
      });
      expect((yield* storeCrash2.submit(input2).pipe(Effect.flip)).code).toBe("unavailable");
      // Restart: status reports not_found (since orchestration has no accepted receipt), retry succeeds with same threadId.
      const storeRecover2 = yield* openStore();
      expect(yield* storeRecover2.getStatus("sub-crash-2")).toEqual({
        phase: "not_found",
        submissionId: "sub-crash-2",
      });
      const recovered2 = yield* storeRecover2.submit(input2);
      expect(recovered2.phase).toBe("message_accepted");
      if (recovered2.phase !== "message_accepted") return;
      const proj2 = yield* threads.getThreadProjection(recovered2.threadId).pipe(Effect.orDie);
      expect(proj2.messages).toHaveLength(1);
      expect(proj2.runs).toHaveLength(1);

      // Crash point 3: failure AFTER orchestration accepted launchThread, BEFORE runId is written back to ledger.
      const input3 = makeSubmitInput(projectId, { submissionId: "sub-crash-3" });
      const storeCrash3 = yield* openStore({
        testHooks: {
          onAfterLaunchBeforeRunIdBackfill: () =>
            Effect.fail(
              new OpenArtifactTemplateError({
                code: "unavailable",
                message: "crash after launch before runId backfill",
              }),
            ),
        },
      });
      expect((yield* storeCrash3.submit(input3).pipe(Effect.flip)).code).toBe("unavailable");
      // Restart EVEN AFTER the template was upgraded to a brand new digest: authoritative command receipt recovers!
      const upgraded = makePodcastTemplate({ digest: "digest-v2-bbbbbbbbbbbbbbbb" });
      const storeRecover3 = yield* openStore({
        getInstalled: (id) => (id === upgraded.id ? upgraded : null),
      });
      const status3 = yield* storeRecover3.getStatus("sub-crash-3");
      expect(status3.phase).toBe("message_accepted");
      const retry3 = yield* storeRecover3.submit(input3);
      expect(retry3).toEqual(status3);
      if (retry3.phase !== "message_accepted") return;
      const proj3 = yield* threads.getThreadProjection(retry3.threadId).pipe(Effect.orDie);
      expect(proj3.messages).toHaveLength(1);
      expect(proj3.runs).toHaveLength(1);
    }),
  ),
);

it.effect(
  "enforces queued digest drift before first publish, deduplicates artifact creation, reports ended_without_artifact, and allows a second artifact on later turns",
  () =>
    withSubmissionHarness(({ projectId, threads, eventSink, openStore }) =>
      Effect.gen(function* () {
        let liveTemplate: InstalledTemplateRecord | null = makePodcastTemplate();
        const store = yield* openStore({
          getInstalled: (id) => (liveTemplate && liveTemplate.id === id ? liveTemplate : null),
        });

        const submitted = yield* store.submit(
          makeSubmitInput(projectId, { submissionId: "sub-publish-guard" }),
        );
        expect(submitted.phase).toBe("message_accepted");
        if (submitted.phase !== "message_accepted") return;

        // Same version, replaced content digest while queued -> rejected before first publish.
        liveTemplate = makePodcastTemplate({ digest: "digest-same-ver-replaced" });
        expect(
          yield* store.prepareSubmissionPublish({
            threadId: submitted.threadId,
            runId: submitted.runId,
            templateId: "podcast-digest",
          }),
        ).toMatchObject({ kind: "reject", code: "template_digest_changed" });

        // Template uninstalled while queued -> rejected before first publish.
        liveTemplate = null;
        expect(
          yield* store.prepareSubmissionPublish({
            threadId: submitted.threadId,
            runId: submitted.runId,
            templateId: "podcast-digest",
          }),
        ).toMatchObject({ kind: "reject", code: "template_uninstalled" });

        // Matching digest -> attach bottegaSubmissionId and record created artifact.
        liveTemplate = makePodcastTemplate();
        expect(
          yield* store.prepareSubmissionPublish({
            threadId: submitted.threadId,
            runId: submitted.runId,
            templateId: "podcast-digest",
          }),
        ).toEqual({
          kind: "attach",
          submissionId: "sub-publish-guard",
          existingArtifactId: null,
        });

        const createdId = OpenArtifactId.make("art_0123456789abcdef");
        yield* store.recordArtifactCreated({
          submissionId: "sub-publish-guard",
          artifactId: createdId,
        });
        expect(yield* store.getStatus("sub-publish-guard")).toEqual({
          phase: "artifact_created",
          submissionId: "sub-publish-guard",
          threadId: submitted.threadId,
          runId: submitted.runId,
          artifactId: createdId,
        });

        // Lost tool receipt retry on the SAME runId returns the existing artifactId for dedup.
        expect(
          yield* store.prepareSubmissionPublish({
            threadId: submitted.threadId,
            runId: submitted.runId,
            templateId: "podcast-digest",
          }),
        ).toEqual({
          kind: "attach",
          submissionId: "sub-publish-guard",
          existingArtifactId: createdId,
        });

        // Subsequent user turn in the SAME thread gets a new runId -> unbound so a 2nd artifact is allowed.
        const secondTurnRunId = RunId.make("run-second-turn-same-thread");
        expect(
          yield* store.prepareSubmissionPublish({
            threadId: submitted.threadId,
            runId: secondTurnRunId,
            templateId: "podcast-digest",
          }),
        ).toEqual({ kind: "none" });

        // Separate submission where run ends without creating an artifact -> ended_without_artifact.
        const endedSub = yield* store.submit(
          makeSubmitInput(projectId, { submissionId: "sub-ended-no-artifact" }),
        );
        expect(endedSub.phase).toBe("message_accepted");
        if (endedSub.phase !== "message_accepted") return;

        const { runs } = yield* threads
          .getThreadRecords(endedSub.threadId, ["runs"], { runIds: [endedSub.runId] })
          .pipe(Effect.orDie);
        const now = yield* DateTime.now;
        yield* eventSink
          .write({
            events: [
              {
                id: EventId.make("evt-run-completed-no-artifact"),
                type: "run.updated",
                threadId: endedSub.threadId,
                runId: endedSub.runId,
                occurredAt: now,
                payload: {
                  ...runs[0]!,
                  status: "completed",
                  completedAt: now,
                },
              },
            ],
          })
          .pipe(Effect.orDie);

        expect(yield* store.getStatus("sub-ended-no-artifact")).toMatchObject({
          phase: "ended_without_artifact",
          submissionId: "sub-ended-no-artifact",
          threadId: endedSub.threadId,
          runId: endedSub.runId,
        });
      }),
    ),
);

it.effect(
  "honors project approval-required runtimeMode, rolls back failed ledger writes, and recovers daemon-persisted artifacts before declaring ended_without_artifact",
  () =>
    withSubmissionHarness(({ projectId, ledgerPath, threads, eventSink, openStore }) =>
      Effect.gen(function* () {
        // F2: Omitting runtimeMode resolves project permission settings rather than defaulting to full-access.
        const approvalStore = yield* openStore({
          resolveProjectRuntimeMode: () => Effect.succeed("approval-required"),
        });
        const approvalSubmitted = yield* approvalStore.submit(
          makeSubmitInput(projectId, { submissionId: "sub-approval-project" }),
        );
        expect(approvalSubmitted.phase).toBe("message_accepted");
        if (approvalSubmitted.phase !== "message_accepted") return;
        const approvalProjection = yield* threads
          .getThreadProjection(approvalSubmitted.threadId)
          .pipe(Effect.orDie);
        expect(approvalProjection.thread.runtimeMode).toBe("approval-required");

        // F2: Without a permission resolver, submitting without runtimeMode fails closed as unavailable.
        const noSettingsStore = yield* openStore({ resolveProjectRuntimeMode: null });
        const noSettingsErr = yield* noSettingsStore
          .submit(makeSubmitInput(projectId, { submissionId: "sub-no-settings" }))
          .pipe(Effect.flip);
        expect(noSettingsErr.code).toBe("unavailable");

        // F11 + F23: A failure INSIDE atomic ledger write must not leave a phantom record in memory;
        // retrying the same submissionId with a changed payload succeeds with no conflict AND persists
        // the initial record before launchThread runs.
        let failFirstWrite = true;
        let persistedWrites = 0;
        let writesBeforeLaunch = 0;
        const writeFailStore = yield* openStore({
          testHooks: {
            onLedgerWrite: async (filePath, snapshot) => {
              if (failFirstWrite) {
                failFirstWrite = false;
                throw new Error("simulated ENOSPC during rename");
              }
              persistedWrites += 1;
              NodeFS.mkdirSync(NodePath.dirname(filePath), { recursive: true });
              NodeFS.writeFileSync(
                filePath,
                JSON.stringify({ version: 1, records: [...snapshot.values()] }, null, 2),
                "utf8",
              );
            },
            onAfterLedgerBeforeLaunch: () =>
              Effect.sync(() => {
                writesBeforeLaunch = persistedWrites;
              }),
          },
        });
        const writeFailInput = makeSubmitInput(projectId, {
          submissionId: "sub-write-fail",
          userNotes: "First payload before ENOSPC",
        });
        const writeErr = yield* writeFailStore.submit(writeFailInput).pipe(Effect.flip);
        expect(writeErr.code).toBe("unavailable");
        expect(yield* writeFailStore.getStatus("sub-write-fail")).toEqual({
          phase: "not_found",
          submissionId: "sub-write-fail",
        });
        const changedRetryInput = makeSubmitInput(projectId, {
          submissionId: "sub-write-fail",
          userNotes: "Changed payload proving no phantom in-memory record remained",
        });
        const afterRetry = yield* writeFailStore.submit(changedRetryInput);
        expect(afterRetry.phase).toBe("message_accepted");
        expect(writesBeforeLaunch).toBe(1);
        expect(NodeFS.readFileSync(ledgerPath, "utf8")).toContain("sub-write-fail");

        // F3 + F22: Normal launch does 0 artifact directory scans; status does at most 1 scan;
        // an inconclusive artifact lookup fails closed as unavailable instead of ended_without_artifact;
        // once the artifact is readable, status & retry recover artifact_created.
        const lostReplyArtifactId = OpenArtifactId.make("art_lostreply0001");
        let daemonPersistedArtifact: typeof OpenArtifactId.Type | null = null;
        let failArtifactLookup = false;
        let artifactScanCount = 0;
        const recoveryStore = yield* openStore({
          findArtifactIdBySubmissionId: (submissionId) => {
            artifactScanCount += 1;
            if (failArtifactLookup) {
              return Effect.fail(
                new OpenArtifactTemplateError({
                  code: "unavailable",
                  message: "Simulated unreadable artifact metadata.",
                }),
              );
            }
            return Effect.succeed(
              submissionId === "sub-lost-reply" ? daemonPersistedArtifact : null,
            );
          },
        });
        const lostReplyInput = makeSubmitInput(projectId, { submissionId: "sub-lost-reply" });
        const lostSub = yield* recoveryStore.submit(lostReplyInput);
        expect(lostSub.phase).toBe("message_accepted");
        expect(artifactScanCount).toBe(0);
        if (lostSub.phase !== "message_accepted") return;

        // Status check on an unpublished running submission scans at most once.
        const midStatus = yield* recoveryStore.getStatus("sub-lost-reply");
        expect(midStatus.phase).toBe("message_accepted");
        expect(artifactScanCount).toBe(1);

        // Simulate daemon creating artifact on disk and run finishing without recordArtifactCreated ever running.
        const { runs } = yield* threads
          .getThreadRecords(lostSub.threadId, ["runs"], { runIds: [lostSub.runId] })
          .pipe(Effect.orDie);
        const now = yield* DateTime.now;
        yield* eventSink
          .write({
            events: [
              {
                id: EventId.make("evt-lost-reply-run-completed"),
                type: "run.updated",
                threadId: lostSub.threadId,
                runId: lostSub.runId,
                occurredAt: now,
                payload: { ...runs[0]!, status: "completed", completedAt: now },
              },
            ],
          })
          .pipe(Effect.orDie);

        // F3: If inspecting persisted artifacts fails on a terminal run, report unavailable (not ended_without_artifact).
        failArtifactLookup = true;
        artifactScanCount = 0;
        const inconclusiveErr = yield* recoveryStore.getStatus("sub-lost-reply").pipe(Effect.flip);
        expect(inconclusiveErr.code).toBe("unavailable");
        expect(artifactScanCount).toBe(1);

        // Once readable, a single status scan recovers artifact_created and backfills the ledger.
        failArtifactLookup = false;
        daemonPersistedArtifact = lostReplyArtifactId;
        artifactScanCount = 0;
        expect(yield* recoveryStore.getStatus("sub-lost-reply")).toEqual({
          phase: "artifact_created",
          submissionId: "sub-lost-reply",
          threadId: lostSub.threadId,
          runId: lostSub.runId,
          artifactId: lostReplyArtifactId,
        });
        expect(artifactScanCount).toBe(1);
        // Re-submitting with same submissionId returns artifact_created from ledger with 0 scans.
        artifactScanCount = 0;
        expect(yield* recoveryStore.submit(lostReplyInput)).toEqual({
          phase: "artifact_created",
          submissionId: "sub-lost-reply",
          threadId: lostSub.threadId,
          runId: lostSub.runId,
          artifactId: lostReplyArtifactId,
        });
        expect(artifactScanCount).toBe(0);
      }),
    ),
);

it.effect(
  "never attaches or trusts an unrelated first projected run when no run matches the submission messageId (F10)",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "bottega-tpl-sub-f10-" });
        const ledgerPath = path.join(root, "open-artifact", "template-submissions.json");
        const projectId = ProjectId.make("project-f10");
        const unrelatedRunId = RunId.make("run:unrelated:1");
        const now = yield* DateTime.now;
        const unrelatedRun = {
          id: unrelatedRunId,
          threadId: "thread-f10",
          rootNodeId: "node:unrelated",
          userMessageId: MessageId.make("unrelated-msg-id"),
          providerInstanceId: instanceId,
          providerThreadId: null,
          status: "completed",
          createdAt: now,
          completedAt: now,
        };

        const stubThreads = {
          hasAcceptedReceipt: () => Effect.succeed(true),
          getThreadRecords: () =>
            Effect.succeed({
              runs: [unrelatedRun],
              messages: [],
              turnItems: [],
            }),
        } as unknown as ThreadManagementService.ThreadManagementService["Service"];

        const stubLaunch = {
          launch: () =>
            Effect.succeed({
              projection: {
                runs: [unrelatedRun],
              },
            }),
        } as unknown as ThreadLaunchService.ThreadLaunchService["Service"];

        const store = yield* makeTemplateSubmissionStore({
          filePath: ledgerPath,
          getInstalledTemplate: () => Effect.succeed(makePodcastTemplate()),
          resolveProjectRuntimeMode: () => Effect.succeed("approval-required"),
        }).pipe(
          Effect.provide(ServerConfig.ServerConfig.layerTest(root, root)),
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(
            DocumentText.DocumentText,
            {} as DocumentText.DocumentText["Service"],
          ),
          Effect.provideService(ThreadLaunchService.ThreadLaunchService, stubLaunch),
          Effect.provideService(ThreadManagementService.ThreadManagementService, stubThreads),
        );

        const submitErr = yield* store
          .submit(makeSubmitInput(projectId, { submissionId: "sub-unrelated-run" }))
          .pipe(Effect.flip);
        expect(submitErr.code).toBe("unavailable");
        expect(yield* store.findByRunId(unrelatedRunId)).toBeNull();

        const statusErr = yield* store.getStatus("sub-unrelated-run").pipe(Effect.flip);
        expect(statusErr.code).toBe("unavailable");
      }),
    ).pipe(Effect.provide(Layer.merge(NodeServices.layer, NodeCrypto.layer))),
);
