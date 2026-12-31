/**
 * [INPUT]: Authenticated Harness callbacks with upstream feedback parts, verified cards, orchestration, and the browser manager.
 * [OUTPUT]: Verified artifact cards and links, preview tabs, resolved loopback URLs, owner feedback, and agent task results.
 * [POS]: Maps Open Artifact callbacks to Bottega conversation behavior.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Deterministic IDs make callback retries idempotent.
import { aiRecipient, type AiService } from "@t3tools/contracts/bottega";
import * as NodeCrypto from "node:crypto";
import {
  CommandId,
  ForwardCompatibleOptional,
  MessageId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  ARTIFACT_REFERENCE_PREFIX,
  isOpenArtifactId,
  OpenArtifactId,
  parseOpenArtifactHref,
  type OpenArtifactTypeId,
  type PreviewResolveArtifactInput,
} from "@t3tools/contracts/bottega";
import {
  OpenArtifactFeedbackEntry,
  OpenArtifactSelectionSnapshot,
  type BottegaSkillContextRecord,
  type OpenArtifactFeedback,
} from "@t3tools/contracts/composerContext";
import { OpenArtifactUnavailableError, type PreviewOpenInput } from "@t3tools/contracts/preview";
import { toKindScopedComposerContextId } from "@t3tools/shared/composerContextReferences";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as PreviewManager from "../preview/Manager.ts";
import { isArtifactFeedbackOverBudget } from "./FeedbackAuthorization.ts";
import type { PendingDesignOptionsStore } from "./PendingDesignOptionsStore.ts";

const hostOpen = Schema.decodeUnknownOption(
  Schema.Struct({
    session: ThreadId,
    url: Schema.String,
    view_url: Schema.String,
    title: Schema.optional(Schema.String),
  }),
);
const wakeSource = Schema.Struct({
  kind: Schema.Literals(["open-artifact.event", "open-artifacts.event"]),
  artifactId: OpenArtifactId,
  url: Schema.String,
  title: Schema.optionalKey(Schema.String),
  reason: Schema.optionalKey(Schema.String),
  from: Schema.optionalKey(Schema.Struct({ kind: Schema.String.check(Schema.isMaxLength(40)) })),
  threads: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  requests: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  task: Schema.optionalKey(
    Schema.Struct({
      id: Schema.NonEmptyString,
      action: Schema.NonEmptyString,
      ok: Schema.Boolean,
    }),
  ),
  bottegaRecipient: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[a-f0-9]{64}$/))),
  bottegaFeedback: Schema.optionalKey(Schema.Unknown),
});
const wake = Schema.decodeUnknownOption(
  Schema.Struct({
    session: ThreadId,
    artifact: Schema.String,
    artifactId: OpenArtifactId,
    text: Schema.NonEmptyString,
    receipt: Schema.String.check(Schema.isUUID(4)),
    source: wakeSource,
  }),
);
const structuredEntries = Schema.decodeUnknownOption(
  Schema.Struct({ entries: Schema.Array(Schema.Unknown).check(Schema.isMinLength(1)) }),
);
const feedbackEntry = Schema.decodeUnknownOption(OpenArtifactFeedbackEntry);
const threadFeedback = Schema.decodeUnknownOption(Schema.Struct({ text: Schema.NonEmptyString }));
const requestFeedback = Schema.decodeUnknownOption(
  Schema.Struct({
    userText: Schema.NonEmptyString,
    selectionSnapshot: ForwardCompatibleOptional(OpenArtifactSelectionSnapshot),
  }),
);
const legacyFeedback = { kind: "legacy" } as const;
const digest = (...parts: ReadonlyArray<string>) =>
  NodeCrypto.createHash("sha256").update(JSON.stringify(parts)).digest("hex");
// The editor needs a comparison value, never the account, endpoint or provider settings.
export const feedbackRecipient = (threadId: ThreadId, artifactId: string, service: string) =>
  digest(threadId, artifactId, service);
const artifactCardId = (threadId: ThreadId, id: string) =>
  TurnItemId.make(`artifact-${digest(threadId, id)}`);

type VerifyCard = (
  threadId: ThreadId,
  id: typeof OpenArtifactId.Type,
  expectedType?: OpenArtifactTypeId,
) => Effect.Effect<OpenArtifactTypeId, OpenArtifactUnavailableError>;

export function artifactId(url: string) {
  return parseOpenArtifactHref(url) ?? undefined;
}

function artifactAddress(origin: string, id: string, candidate?: string) {
  const view = candidate === undefined ? new URL(`/a/${id}`, origin) : URL.parse(candidate);
  if (
    !view ||
    view.origin !== origin ||
    view.pathname !== `/a/${id}` ||
    view.username ||
    view.password
  )
    return;
  return view.href;
}

function feedbackEntries(source: typeof wakeSource.Type): ReadonlyArray<OpenArtifactFeedbackEntry> {
  const owner = source.from?.kind === "owner";
  const snapshot = structuredEntries(owner ? source.bottegaFeedback : undefined);
  const fallback =
    snapshot._tag === "Some"
      ? snapshot.value.entries.map((entry) => {
          const decoded = feedbackEntry(entry);
          return decoded._tag === "Some" ? decoded.value : legacyFeedback;
        })
      : [];
  const comments = source.threads ?? [];
  const entries = [
    ...comments.map((entry, index) => {
      const comment = threadFeedback(entry);
      return comment._tag === "Some"
        ? { kind: "note" as const, note: comment.value.text }
        : (fallback[index] ?? legacyFeedback);
    }),
    ...(source.requests ?? []).map((entry, index) => {
      const request = owner ? requestFeedback(entry) : undefined;
      if (request?._tag === "Some")
        return {
          kind: "note" as const,
          note: request.value.userText,
          ...(request.value.selectionSnapshot && { selection: request.value.selectionSnapshot }),
        };
      return fallback[comments.length + index] ?? legacyFeedback;
    }),
  ];
  if (entries.length > 0) return entries;
  return fallback.length > 0 ? fallback : [legacyFeedback];
}

export const make = Effect.fn("ThreadArtifacts.make")(function* (
  pendingDesign?: Pick<PendingDesignOptionsStore, "peekEntry" | "consume">,
  isDesignSystemAuthorized?: (
    threadId: ThreadId,
    designSystemId: typeof OpenArtifactId.Type,
  ) => Effect.Effect<boolean>,
  providers?: Effect.Effect<readonly AiService[]>,
) {
  const threads = yield* ThreadManagement.ThreadManagementService;
  const events = yield* EventSink.EventSinkV2;
  const ids = yield* IdAllocator.IdAllocatorV2;
  const preview = yield* PreviewManager.PreviewManager;
  const openGate = yield* Semaphore.make(1);

  const isThreadActive = Effect.fn("ThreadArtifacts.isThreadActive")(function* (
    threadId: ThreadId,
  ) {
    const shell = yield* threads.getThreadShell(threadId);
    return (
      shell !== null &&
      shell.deletedAt === null &&
      shell.archivedAt === null &&
      shell.settledAt === null &&
      shell.settledOverride !== "settled"
    );
  });

  const show = Effect.fn("ThreadArtifacts.show")(function* (
    input: PreviewOpenInput & { readonly artifactItemId: TurnItemId },
    url: string,
    reveal: boolean,
  ) {
    const { sessions } = yield* preview.list({ threadId: input.threadId });
    const runtime = input.runtime ?? "server";
    // A link can open before the card arrives. Both have already resolved to a verified address.
    const sourceThreadId = input.artifactThreadId ?? input.threadId;
    const baseUrl = url.split("#", 1)[0];
    const matchingSessions = sessions.filter(
      (session) =>
        session.runtime === runtime &&
        session.artifactItemId !== undefined &&
        "url" in session.navStatus &&
        // Editors use the hash for the user's current page. Preserve it when focusing the tab.
        session.navStatus.url.split("#", 1)[0] === baseUrl,
    );
    let existing = matchingSessions.find(
      (session) => (session.artifactThreadId ?? session.threadId) === sourceThreadId,
    );
    if (!existing && matchingSessions.length > 0) {
      // Reuse an existing tab for the same artifact across different sources in this panel
      // only when that tab's bound source thread is still active.
      for (const candidate of matchingSessions) {
        const candidateSourceId = ThreadId.make(candidate.artifactThreadId ?? candidate.threadId);
        if (yield* isThreadActive(candidateSourceId)) {
          existing = candidate;
          break;
        }
      }
    }
    if (existing) {
      if (reveal)
        yield* preview.requestReveal({
          threadId: input.threadId,
          tabId: existing.tabId,
          force: true,
        });
      return existing;
    }
    return yield* preview.open({
      ...input,
      url,
      runtime,
      reveal,
      revealInPanel: true,
    });
  });

  const onOpen = Effect.fn("ThreadArtifacts.onOpen")(function* (
    origin: string,
    params: unknown,
    verify: VerifyCard,
  ) {
    const payload = hostOpen(params);
    if (payload._tag === "None") return { opened: false };
    const { session: threadId, url, view_url, title } = payload.value;
    const id = artifactId(url);
    if (!id) return { opened: false };
    const address = artifactAddress(origin, id, view_url);
    if (!address) return { opened: false };
    const thread = yield* threads.getThreadShell(threadId);
    const runId = thread?.activeRunId ?? thread?.latestRunId;
    if (!thread || thread.deletedAt !== null || thread.archivedAt !== null || !runId)
      return { opened: false };
    const itemId = artifactCardId(threadId, id);
    const { item } = yield* threads.getTurnItem({ threadId, itemId });
    if (
      item !== null &&
      (item.type !== "system_notice" ||
        item.id !== itemId ||
        item.threadId !== threadId ||
        item.openArtifactId !== id)
    )
      return { opened: false };
    const verified = yield* Effect.option(verify(threadId, id, item?.openArtifactType));
    if (verified._tag === "None") return { opened: false };
    if (item === null) {
      const now = yield* DateTime.now;
      const name = title?.trim().slice(0, 200) || null;
      yield* events.write({
        events: [
          {
            id: yield* ids.allocate.event({ threadId }),
            type: "turn-item.updated",
            threadId,
            runId,
            occurredAt: now,
            payload: {
              type: "system_notice",
              openArtifactId: id,
              openArtifactType: verified.value,
              id: itemId,
              threadId,
              runId,
              nodeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              parentItemId: null,
              ordinal: 0,
              status: "completed",
              title: name,
              message: name ?? "Open Artifact",
              level: "info",
              startedAt: now,
              completedAt: now,
              updatedAt: now,
            },
          },
        ],
      });
    }
    const panelThreadId = thread.lineage.sideChat
      ? (thread.lineage.parentThreadId ?? threadId)
      : threadId;
    yield* show(
      { threadId: panelThreadId, artifactThreadId: threadId, artifactItemId: itemId },
      address,
      true,
    );
    return { opened: true };
  }, openGate.withPermit);

  const deliver = Effect.fn("ThreadArtifacts.deliver")(function* (params: unknown) {
    const payload = wake(params);
    if (payload._tag === "None") return { status: "failed" };
    const { session: threadId, artifact, artifactId: id, text, receipt, source } = payload.value;
    yield* Effect.annotateCurrentSpan({
      "open_artifact.feedback.from.kind": source.from?.kind ?? "legacy",
      "open_artifact.feedback.receipt": receipt,
    });
    if (source.from?.kind === "collaborator") return { status: "discarded" };
    if (artifactId(artifact) !== id || source.artifactId !== id || artifactId(source.url) !== id)
      return { status: "failed" };

    const legacy = source.from === undefined && source.reason === undefined;
    const task =
      source.task !== undefined &&
      (legacy || (source.from?.kind === "system" && source.reason === "task"));
    const ownerFeedback =
      source.task === undefined &&
      ((legacy && ((source.threads?.length ?? 0) > 0 || (source.requests?.length ?? 0) > 0)) ||
        (source.from?.kind === "owner" &&
          (source.reason === "comment" || source.reason === "request")));
    if (!task && !ownerFeedback) return { status: "failed" };

    const thread = yield* threads.getThreadShell(threadId);
    if (!thread || thread.deletedAt !== null) return { status: "discarded" };
    const messageKey = `artifact-feedback-${digest(threadId, id, receipt)}`;
    const commandId = CommandId.make(messageKey);
    if (yield* threads.hasAcceptedMessageDispatch({ threadId, commandId }))
      return { status: "resumed" };
    // Old outboxes can contain an over-limit receipt saved before the daemon checked its budget.
    if (ownerFeedback && isArtifactFeedbackOverBudget(text)) return { status: "discarded" };
    // Keep already-queued feedback and system task results paused in the durable outbox until
    // an archived or settled conversation is reopened or deleted; new sends are gated at the preview boundary.
    if (
      thread.archivedAt != null ||
      thread.settledAt != null ||
      thread.settledOverride === "settled"
    ) {
      return { status: "failed" };
    }
    let approvedAi;
    if (source.bottegaRecipient) {
      const service =
        ownerFeedback && providers
          ? aiRecipient(yield* providers, thread.modelSelection)?.id
          : undefined;
      if (!service || feedbackRecipient(threadId, id, service) !== source.bottegaRecipient) {
        return { status: "discarded" };
      }
      approvedAi = { service, helpers: [] };
    }
    let feedback: OpenArtifactFeedback | undefined;
    if (ownerFeedback) {
      const itemId = artifactCardId(threadId, id);
      const { item } = yield* threads.getTurnItem({ threadId, itemId });
      if (
        item !== null &&
        (item.type !== "system_notice" ||
          item.id !== itemId ||
          item.threadId !== threadId ||
          item.openArtifactId !== id)
      )
        return { status: "failed" };
      feedback = {
        artifactId: id,
        title:
          source.title?.trim().slice(0, 200) || item?.title || item?.message || "Open Artifact",
        ...(item === null ? {} : { sourceCard: { threadId, itemId } }),
        entries: feedbackEntries(source),
      };
    }
    let pendingDesignRecord: BottegaSkillContextRecord | undefined;
    if (ownerFeedback && pendingDesign !== undefined) {
      const savedEntry = yield* pendingDesign.peekEntry(id, threadId);
      if (savedEntry !== undefined) {
        if (thread.latestRunId != null || thread.activeRunId != null) {
          yield* pendingDesign.consume(id);
        } else {
          let verifiedOptions = savedEntry.options;
          if (
            verifiedOptions.designSystemId !== undefined &&
            isDesignSystemAuthorized !== undefined
          ) {
            const allowed = yield* isDesignSystemAuthorized(
              threadId,
              verifiedOptions.designSystemId,
            ).pipe(Effect.orElseSucceed(() => false));
            if (!allowed) {
              const { designSystemId: _stripped, ...restOptions } = verifiedOptions;
              verifiedOptions = restOptions;
            }
          }
          if (savedEntry.artifactType === "slides") {
            pendingDesignRecord = {
              version: 1,
              kind: "bottega-skill",
              contextId: toKindScopedComposerContextId(
                "bottega-skill",
                "open-artifact-create-slides",
              ),
              label: "Slides",
              skillId: "open-artifact-create-slides",
              designOptions: { ...verifiedOptions, artifactId: id },
            };
          } else {
            pendingDesignRecord = {
              version: 1,
              kind: "bottega-skill",
              contextId: toKindScopedComposerContextId("bottega-skill", "design-options"),
              label: "Design",
              skillId: "design-options",
              designOptions: { ...verifiedOptions, artifactId: id },
            };
          }
        }
      }
    }
    const { delivery } = yield* threads.sendToThread({
      threadId,
      projectId: thread.projectId,
      commandId,
      messageId: MessageId.make(messageKey),
      text,
      mode: "queue",
      // An approved note must not inherit the model of a later queued turn.
      ...(approvedAi ? { approvedAi, modelSelection: thread.modelSelection } : {}),
      attachments: [],
      ...(feedback === undefined
        ? {}
        : {
            context: {
              version: 1,
              records: pendingDesignRecord ? [pendingDesignRecord] : [],
              artifactFeedback: feedback,
            },
          }),
      createdBy: task ? "agent" : "user",
      creationSource: "server",
    });
    if (pendingDesignRecord !== undefined && pendingDesign !== undefined) {
      yield* pendingDesign.consume(id);
    }
    return { status: delivery === "queued" ? "queued" : "resumed" };
  });

  const resolveCardAddress = Effect.fn("ThreadArtifacts.resolveCardAddress")(function* (
    origin: string,
    input: PreviewResolveArtifactInput,
    verify: VerifyCard,
  ) {
    const sourceThreadId = input.artifactThreadId ?? input.threadId;
    if (sourceThreadId !== input.threadId) {
      const [source, host] = yield* Effect.all([
        threads.getThreadShell(sourceThreadId),
        threads.getThreadShell(input.threadId),
      ]);
      const isSideChat =
        source?.lineage.sideChat === true && source.lineage.parentThreadId === input.threadId;
      const isSameGroupPeer =
        source?.archivedAt === null &&
        source.group?.id !== undefined &&
        host?.group?.id === source.group.id;
      if (!isSideChat && !isSameGroupPeer) return yield* new OpenArtifactUnavailableError();
    }
    if (input.artifactItemId.startsWith(ARTIFACT_REFERENCE_PREFIX)) {
      const artifactId = input.artifactItemId.slice(ARTIFACT_REFERENCE_PREFIX.length);
      if (!isOpenArtifactId(artifactId)) return yield* new OpenArtifactUnavailableError();
      const address = artifactAddress(origin, artifactId);
      if (!address) return yield* new OpenArtifactUnavailableError();
      const { item } = yield* threads.getTurnItem({
        threadId: sourceThreadId,
        itemId: artifactCardId(sourceThreadId, artifactId),
      });
      const expectedType =
        item?.type === "system_notice" &&
        item.threadId === sourceThreadId &&
        item.openArtifactId === artifactId
          ? item.openArtifactType
          : undefined;
      yield* verify(sourceThreadId, artifactId, expectedType);
      return address;
    }
    const { item } = yield* threads.getTurnItem({
      threadId: sourceThreadId,
      itemId: input.artifactItemId,
    });
    if (
      item?.type !== "system_notice" ||
      item.threadId !== sourceThreadId ||
      !item.openArtifactId ||
      item.id !== artifactCardId(sourceThreadId, item.openArtifactId)
    )
      return yield* new OpenArtifactUnavailableError();
    const address = artifactAddress(origin, item.openArtifactId);
    if (!address) return yield* new OpenArtifactUnavailableError();
    yield* verify(sourceThreadId, item.openArtifactId, item.openArtifactType);
    return address;
  });

  const resolveCard = Effect.fn("ThreadArtifacts.resolveCard")(function* (
    origin: string,
    input: PreviewResolveArtifactInput,
    verify: VerifyCard,
  ) {
    const url = yield* resolveCardAddress(origin, input, verify);
    return { url };
  });

  const openCard = Effect.fn("ThreadArtifacts.openCard")(function* (
    origin: string,
    input: PreviewOpenInput & { readonly artifactItemId: TurnItemId },
    verify: VerifyCard,
  ) {
    const address = yield* resolveCardAddress(origin, input, verify);
    return yield* show(input, address, false);
  }, openGate.withPermit);

  return { onOpen, deliver, openCard, resolveCard };
});
