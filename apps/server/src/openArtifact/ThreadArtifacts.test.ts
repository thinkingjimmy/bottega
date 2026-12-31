/**
 * [INPUT]: Authenticated callback examples and isolated conversation, card, and queue fixtures.
 * [OUTPUT]: Regression coverage for trusted card types, editor reuse, feedback authorship, and retry behavior.
 * [POS]: Exercises artifact callbacks without a daemon or a provider process.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { ProjectId, RunId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  aiRecipient,
  artifactReferenceItemId,
  OpenArtifactId,
  type OpenArtifactTypeId,
} from "@t3tools/contracts/bottega";
import { PROVIDER_SEND_TURN_MAX_INPUT_CHARS } from "@t3tools/contracts/chatAttachment";
import {
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ThreadShell,
  OrchestrationV2TurnItem,
  OrchestrationV2TurnItemJson,
} from "@t3tools/contracts/orchestrationV2";
import {
  OpenArtifactUnavailableError,
  type PreviewOpenInput,
  type PreviewSessionSnapshot,
} from "@t3tools/contracts/preview";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as PreviewManager from "../preview/Manager.ts";
import * as ThreadArtifacts from "./ThreadArtifacts.ts";

const decodeTurnItem = Schema.decodeUnknownEffect(OrchestrationV2TurnItem);
const decodeTurnItemJson = Schema.decodeUnknownEffect(OrchestrationV2TurnItemJson);
const owner = ThreadId.make("artifact-owner");
const caller = ThreadId.make("artifact-task-caller");
const id = "art_0123456789";
const url = `open-artifact://artifact/${id}`;
const when = DateTime.makeUnsafe("2026-11-26T09:35:00Z");
const note = "  用 Request: 作为标题\n\n```html\n<p>https://example.invalid</p>\n```\n";
const text = `\n[Artifact edit request sent to agent]\n${note}\nArtifact root: /fixture\n`;
const source = { kind: "open-artifact.event", artifactId: id, url, title: "Renamed Design" };
const wake = {
  session: owner,
  artifact: url,
  artifactId: id,
  text,
  receipt: "0749d3f5-6982-46e4-a796-9e51bceb43a9",
};

const ownerModel = { instanceId: ProviderInstanceId.make("test-service"), model: "test-model" };

function setup() {
  const sent: ThreadManagement.ThreadManagementSendInput[] = [];
  const recorded: OrchestrationV2DomainEvent[] = [];
  const opened: PreviewOpenInput[] = [];
  const revealed: Array<{ readonly threadId: string; readonly tabId: string }> = [];
  const sessions: PreviewSessionSnapshot[] = [];
  const cardId = TurnItemId.make(
    "artifact-2f3d0f7847c6a6ad5d0dde1b2bbf10334e462bb5579f40ad94e8c77c2f8b69fe",
  );
  let archivedAt: typeof when | null = null;
  let settledAt: typeof when | null = null;
  let settledOverride: "settled" | "unsettled" | null = null;
  let deletedAt: typeof when | null = null;
  let activeRunId: RunId | null = RunId.make("artifact-run");
  let latestRunId: RunId | null = null;
  let cardOwner = owner;
  let cardPresent = true;
  let cardType: OpenArtifactTypeId | undefined;
  let groupsByThreadId = new Map<ThreadId, { readonly id: string; readonly name: string }>();
  const sideChatParentByThreadId = new Map<ThreadId, ThreadId>();
  const settledThreads = new Set<ThreadId>();
  const services = Layer.mergeAll(
    Layer.mock(ThreadManagement.ThreadManagementService)({
      getThreadShell: (threadId) =>
        Effect.succeed({
          id: threadId,
          projectId: ProjectId.make("artifact-project"),
          modelSelection: ownerModel,
          activeRunId,
          latestRunId,
          archivedAt: threadId === owner ? archivedAt : null,
          settledAt: threadId === owner ? settledAt : settledThreads.has(threadId) ? when : null,
          settledOverride:
            threadId === owner ? settledOverride : settledThreads.has(threadId) ? "settled" : null,
          deletedAt,
          lineage: sideChatParentByThreadId.has(threadId)
            ? { sideChat: true, parentThreadId: sideChatParentByThreadId.get(threadId)! }
            : { sideChat: false, parentThreadId: null },
          ...(groupsByThreadId.has(threadId) ? { group: groupsByThreadId.get(threadId) } : {}),
        } as OrchestrationV2ThreadShell),
      hasAcceptedMessageDispatch: ({ threadId, commandId }) =>
        Effect.succeed(
          sent.some((input) => input.threadId === threadId && input.commandId === commandId),
        ),
      getTurnItem: ({ threadId, itemId }) =>
        Effect.succeed({
          item:
            cardPresent && threadId === owner && itemId === cardId
              ? {
                  type: "system_notice",
                  id: cardId,
                  threadId: cardOwner,
                  runId: null,
                  nodeId: null,
                  providerThreadId: null,
                  providerTurnId: null,
                  nativeItemRef: null,
                  parentItemId: null,
                  ordinal: 0,
                  status: "completed",
                  title: "First Design title",
                  message: "First Design title",
                  level: "info",
                  startedAt: when,
                  completedAt: when,
                  updatedAt: when,
                  openArtifactId: id,
                  ...(cardType === undefined ? {} : { openArtifactType: cardType }),
                }
              : null,
        }),
      sendToThread: (input) =>
        Effect.sync(() => {
          sent.push(input);
          return { delivery: "queued" } as ThreadManagement.ThreadManagementSendResult;
        }),
    }),
    Layer.mock(EventSink.EventSinkV2)({
      write: ({ events }) =>
        Effect.sync(() => {
          recorded.push(...events);
          return [];
        }),
    }),
    IdAllocator.layer.pipe(Layer.provide(NodeCrypto.layer)),
    Layer.mock(PreviewManager.PreviewManager)({
      list: ({ threadId }) =>
        Effect.succeed({
          sessions: sessions.filter((session) => session.threadId === threadId),
          revision: 0,
          serverEpoch: "artifact-preview-server",
        }),
      open: (input) =>
        Effect.sync(() => {
          opened.push(input);
          const session: PreviewSessionSnapshot = {
            threadId: input.threadId,
            tabId: `artifact-tab-${opened.length}`,
            runtime: input.runtime,
            ...(input.artifactThreadId && { artifactThreadId: input.artifactThreadId }),
            ...(input.artifactItemId && { artifactItemId: input.artifactItemId }),
            navStatus: input.url
              ? { _tag: "Success", url: `${input.url}#page-1`, title: "Pilot notes" }
              : { _tag: "Idle" },
            canGoBack: false,
            canGoForward: false,
            updatedAt: DateTime.formatIso(when),
          };
          sessions.push(session);
          return session;
        }),
      requestReveal: ({ threadId, tabId }) =>
        Effect.sync(() => {
          revealed.push({ threadId, tabId });
          return { offscreen: Effect.void };
        }),
    }),
  );
  return {
    services,
    sent,
    recorded,
    opened,
    revealed,
    cardId,
    card: (present: boolean, type?: OpenArtifactTypeId) => {
      cardPresent = present;
      cardType = type;
    },
    archive: (value: typeof when | null) => {
      archivedAt = value;
    },
    settle: (value: typeof when | null, override: "settled" | "unsettled" | null = null) => {
      settledAt = value;
      settledOverride = override;
    },
    deleteOwner: () => {
      deletedAt = when;
    },
    useForeignCard: () => {
      cardOwner = caller;
    },
    setRuns: (active: RunId | null, latest: RunId | null) => {
      activeRunId = active;
      latestRunId = latest;
    },
    setGroup: (
      threadId: ThreadId,
      group: { readonly id: string; readonly name: string } | null,
    ) => {
      if (group === null) groupsByThreadId.delete(threadId);
      else groupsByThreadId.set(threadId, group);
    },
    setSideChatParent: (threadId: ThreadId, parentId: ThreadId) => {
      sideChatParentByThreadId.set(threadId, parentId);
    },
    setThreadSettled: (threadId: ThreadId, settled: boolean) => {
      if (settled) settledThreads.add(threadId);
      else settledThreads.delete(threadId);
    },
  };
}

it.effect("requires live ownership before recording the card and its type", () => {
  const fixture = setup();
  fixture.card(false);
  const origin = "http://127.0.0.1:9010";
  const params = { session: owner, url, view_url: `${origin}/a/${id}`, type: "data" };
  return Effect.gen(function* () {
    const host = yield* ThreadArtifacts.make();
    expect(
      yield* host.onOpen(origin, params, () => Effect.fail(new OpenArtifactUnavailableError())),
    ).toEqual({ opened: false });
    expect(fixture.recorded).toHaveLength(0);
    expect(fixture.opened).toHaveLength(0);
    expect(
      yield* host.onOpen(origin, params, (threadId, artifactId, expectedType) => {
        expect([threadId, artifactId, expectedType]).toEqual([owner, id, undefined]);
        return Effect.succeed("sheets");
      }),
    ).toEqual({ opened: true });
    expect(fixture.recorded).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          openArtifactId: id,
          openArtifactType: "sheets",
          title: null,
        }),
      }),
    ]);
    const notice = fixture.recorded[0]?.payload;
    expect(yield* decodeTurnItem(notice)).toHaveProperty("openArtifactType", "sheets");
    const timestamp = DateTime.formatIso(when);
    expect(
      yield* decodeTurnItemJson({
        ...notice,
        startedAt: timestamp,
        completedAt: timestamp,
        updatedAt: timestamp,
      }),
    ).toHaveProperty("openArtifactType", "sheets");
    expect(fixture.opened[0]?.artifactThreadId).toBe(owner);
  }).pipe(Effect.provide(fixture.services));
});

it.effect("rechecks a saved type and reopens a card from before type metadata", () => {
  const fixture = setup();
  const origin = "http://127.0.0.1:9010";
  const input = { threadId: owner, artifactItemId: fixture.cardId };
  return Effect.gen(function* () {
    const host = yield* ThreadArtifacts.make();
    fixture.card(true, "sheets");
    const rejected = yield* host
      .openCard(origin, input, (threadId, artifactId, expectedType) => {
        expect([threadId, artifactId, expectedType]).toEqual([owner, id, "sheets"]);
        return Effect.fail(new OpenArtifactUnavailableError());
      })
      .pipe(Effect.flip);
    expect(rejected).toBeInstanceOf(OpenArtifactUnavailableError);
    expect(fixture.opened).toHaveLength(0);
    const rejectedResolve = yield* host
      .resolveCard(origin, input, (threadId, artifactId, expectedType) => {
        expect([threadId, artifactId, expectedType]).toEqual([owner, id, "sheets"]);
        return Effect.fail(new OpenArtifactUnavailableError());
      })
      .pipe(Effect.flip);
    expect(rejectedResolve).toBeInstanceOf(OpenArtifactUnavailableError);
    expect(
      yield* host.resolveCard(origin, input, (threadId, artifactId, expectedType) => {
        expect([threadId, artifactId, expectedType]).toEqual([owner, id, "sheets"]);
        return Effect.succeed("sheets");
      }),
    ).toEqual({ url: `${origin}/a/${id}` });
    expect(fixture.opened).toHaveLength(0);
    fixture.card(true);
    yield* host.openCard(origin, input, (_threadId, _artifactId, expectedType) => {
      expect(expectedType).toBeUndefined();
      return Effect.succeed("design");
    });
    expect(fixture.opened[0]?.url).toBe(`${origin}/a/${id}`);

    // Unrelated thread cannot open owner's card, while a same-group peer thread can.
    const peerInput = { threadId: caller, artifactThreadId: owner, artifactItemId: fixture.cardId };
    const rejectedForeign = yield* host
      .resolveCard(origin, peerInput, () => Effect.succeed("design"))
      .pipe(Effect.flip);
    expect(rejectedForeign).toBeInstanceOf(OpenArtifactUnavailableError);
    fixture.setGroup(owner, { id: "grp-1", name: "Shared" });
    fixture.setGroup(caller, { id: "grp-1", name: "Shared" });
    expect(yield* host.resolveCard(origin, peerInput, () => Effect.succeed("design"))).toEqual({
      url: `${origin}/a/${id}`,
    });

    // Space-adopted sibling artifacts without a timeline notice resolve via group-artifact-<id>
    // for same-group peers (and remain rejected for unrelated callers).
    const adoptedId = "art_adopted123456";
    const adoptedPeerInput = {
      threadId: caller,
      artifactThreadId: owner,
      artifactItemId: TurnItemId.make(`group-artifact-${adoptedId}`),
    };
    expect(
      yield* host.resolveCard(origin, adoptedPeerInput, (threadId, artifactId, expectedType) => {
        expect([threadId, artifactId, expectedType]).toEqual([owner, adoptedId, undefined]);
        return Effect.succeed("design");
      }),
    ).toEqual({ url: `${origin}/a/${adoptedId}` });

    fixture.setGroup(caller, null);
    const rejectedAdopted = yield* host
      .resolveCard(origin, adoptedPeerInput, () => Effect.succeed("design"))
      .pipe(Effect.flip);
    expect(rejectedAdopted).toBeInstanceOf(OpenArtifactUnavailableError);
  }).pipe(Effect.provide(fixture.services));
});

it.effect(
  "reuses a verified document across links and cards until the host address changes",
  () => {
    const fixture = setup();
    return Effect.gen(function* () {
      const host = yield* ThreadArtifacts.make();
      const origin = "http://127.0.0.1:9010";
      const link = { threadId: owner, artifactItemId: artifactReferenceItemId(id) };
      const card = { threadId: owner, artifactItemId: fixture.cardId };
      const verify = () => Effect.succeed("docs" as const);
      fixture.card(false);
      const first = yield* host.openCard(origin, link, verify);
      fixture.card(true, "docs");
      const second = yield* host.openCard(origin, card, verify);
      expect(second.tabId).toBe(first.tabId);
      yield* host
        .openCard(origin, link, () => Effect.fail(new OpenArtifactUnavailableError()))
        .pipe(Effect.flip);
      expect(fixture.opened).toHaveLength(1);
      yield* host.openCard("http://127.0.0.1:9456", link, verify);
      expect(fixture.opened.map((entry) => entry.url)).toEqual([
        `${origin}/a/${id}`,
        `http://127.0.0.1:9456/a/${id}`,
      ]);
    }).pipe(Effect.provide(fixture.services));
  },
);

it.effect(
  "reuses an active artifact preview in the same panel across parent and side chat without reusing a settled source tab",
  () => {
    const fixture = setup();
    const sideChat = ThreadId.make("artifact-side-chat");
    const settledPeer = ThreadId.make("artifact-settled-peer");
    fixture.setSideChatParent(sideChat, owner);
    fixture.setGroup(owner, { id: "grp-1", name: "Shared" });
    fixture.setGroup(settledPeer, { id: "grp-1", name: "Shared" });
    const origin = "http://127.0.0.1:9010";
    const verify = () => Effect.succeed("design" as const);
    return Effect.gen(function* () {
      const host = yield* ThreadArtifacts.make();
      fixture.card(false);

      // Parent opens the artifact, then its side chat opens the same artifact into the same panel.
      expect(
        yield* host.onOpen(
          origin,
          { session: owner, url, view_url: `${origin}/a/${id}`, title: "Shared UI" },
          verify,
        ),
      ).toEqual({ opened: true });
      expect(
        yield* host.onOpen(
          origin,
          { session: sideChat, url, view_url: `${origin}/a/${id}`, title: "Shared UI" },
          verify,
        ),
      ).toEqual({ opened: true });
      expect(fixture.opened).toHaveLength(1);
      expect(fixture.revealed).toEqual([{ threadId: owner, tabId: "artifact-tab-1" }]);

      // If a tab in the same panel is bound to a settled peer, neither an active caller nor a second settled peer reuses it.
      const peerArtifactId = "art_settled987654";
      const secondSettledPeer = ThreadId.make("artifact-settled-peer-2");
      fixture.setGroup(secondSettledPeer, { id: "grp-1", name: "Shared" });
      fixture.setThreadSettled(settledPeer, true);
      fixture.setThreadSettled(secondSettledPeer, true);
      const settledTab = yield* host.openCard(
        origin,
        {
          threadId: owner,
          artifactThreadId: settledPeer,
          artifactItemId: artifactReferenceItemId(peerArtifactId),
        },
        verify,
      );
      const secondSettledTab = yield* host.openCard(
        origin,
        {
          threadId: owner,
          artifactThreadId: secondSettledPeer,
          artifactItemId: artifactReferenceItemId(peerArtifactId),
        },
        verify,
      );
      expect(secondSettledTab.tabId).not.toBe(settledTab.tabId);
      const activeTab = yield* host.openCard(
        origin,
        {
          threadId: owner,
          artifactItemId: artifactReferenceItemId(peerArtifactId),
        },
        verify,
      );
      expect(activeTab.tabId).not.toBe(settledTab.tabId);
      expect(activeTab.tabId).not.toBe(secondSettledTab.tabId);
    }).pipe(Effect.provide(fixture.services));
  },
);

it.effect("stores an owner note and its bound card independently of the exact agent input", () => {
  const fixture = setup();
  return Effect.gen(function* () {
    const service = { instanceId: ownerModel.instanceId, driver: "codex", models: [] };
    const recipient = aiRecipient([service], ownerModel)!.id;
    let current = service;
    const host = yield* ThreadArtifacts.make(
      undefined,
      undefined,
      Effect.sync(() => [current]),
    );
    const selection = {
      kind: "elements",
      count: 23,
      artboards: ["Main.dc.html"],
      items: [{ kind: "shape" }],
    };
    const entries = [{ kind: "note", note, selection }, { kind: "legacy" }];
    const params = {
      ...wake,
      source: {
        ...source,
        reason: "request",
        from: { kind: "owner" },
        bottegaFeedback: { entries },
        bottegaRecipient: ThreadArtifacts.feedbackRecipient(owner, id, recipient),
      },
    };
    current = { ...service, driver: "different" };
    expect(yield* host.deliver(params)).toEqual({ status: "discarded" });
    expect(fixture.sent).toHaveLength(0);
    current = service;
    expect(yield* host.deliver(params)).toEqual({ status: "queued" });
    fixture.archive(when);
    expect(yield* host.deliver(params)).toEqual({ status: "resumed" });
    expect(fixture.sent).toHaveLength(1);
    expect(fixture.sent[0]).toMatchObject({
      threadId: owner,
      text,
      mode: "queue",
      approvedAi: { service: recipient, helpers: [] },
      modelSelection: ownerModel,
      createdBy: "user",
      creationSource: "server",
      context: {
        version: 1,
        records: [],
        artifactFeedback: {
          artifactId: id,
          title: "Renamed Design",
          sourceCard: { threadId: owner, itemId: fixture.cardId },
          entries,
        },
      },
    });
    expect(fixture.sent[0]?.commandId).toBe(fixture.sent[0]?.messageId);
  }).pipe(Effect.provide(fixture.services));
});

it.effect("reads native feedback in order and keeps the agent prompt intact", () => {
  const fixture = setup();
  const selection = { kind: "cells", label: "Totals!B2:B4", count: 3, where: "Totals" };
  const comment = "  Keep this comment verbatim.\n";
  return Effect.gen(function* () {
    const host = yield* ThreadArtifacts.make();
    yield* host.deliver({
      ...wake,
      source: {
        ...source,
        from: { kind: "owner" },
        reason: "request",
        threads: [{ id: "comment", text: comment }],
        requests: [
          { id: "cells", text: note + "\nContext", userText: note, selectionSnapshot: selection },
          { id: "unknown", text: "Generated instructions" },
          { id: "repair", text: "Fix errors" },
          { id: "refresh", text: "Refresh table" },
          { id: "no-selection", text: note, userText: note, selectionSnapshot: { count: 0 } },
        ],
        bottegaFeedback: {
          entries: [
            { kind: "legacy" },
            { kind: "note", note: "Old snapshot" },
            { kind: "legacy" },
            { kind: "action", action: "design-repair" },
            { kind: "action", action: "sheet-refresh" },
          ],
        },
      },
    });
    expect(fixture.sent[0]?.text).toBe(text);
    expect(fixture.sent[0]?.context?.artifactFeedback?.entries).toEqual([
      { kind: "note", note: comment },
      { kind: "note", note, selection },
      { kind: "legacy" },
      { kind: "action", action: "design-repair" },
      { kind: "action", action: "sheet-refresh" },
      { kind: "note", note },
    ]);
  }).pipe(Effect.provide(fixture.services));
});

it.effect("discards an unaccepted over-limit receipt without stalling later feedback", () => {
  const fixture = setup();
  return Effect.gen(function* () {
    const host = yield* ThreadArtifacts.make();
    const oversized = {
      ...wake,
      text: "x".repeat(PROVIDER_SEND_TURN_MAX_INPUT_CHARS + 1),
      source: { ...source, from: { kind: "owner" }, reason: "request" },
    };
    fixture.archive(when);
    expect(yield* host.deliver(oversized)).toEqual({ status: "discarded" });
    expect(fixture.sent).toHaveLength(0);
    fixture.archive(null);
    expect(yield* host.deliver({ ...oversized, text })).toEqual({ status: "queued" });
    expect(yield* host.deliver(oversized)).toEqual({ status: "resumed" });
    expect(fixture.sent).toHaveLength(1);
    expect(fixture.sent[0]?.text).toBe(text);
  }).pipe(Effect.provide(fixture.services));
});

it.effect("gives a titleless owner note a generic label before its card exists", () => {
  const fixture = setup();
  fixture.card(false);
  return Effect.gen(function* () {
    const host = yield* ThreadArtifacts.make();
    const entries = [{ kind: "note", note }];
    expect(
      yield* host.deliver({
        ...wake,
        source: {
          kind: source.kind,
          artifactId: id,
          url,
          reason: "request",
          from: { kind: "owner" },
          bottegaFeedback: { entries },
        },
      }),
    ).toEqual({ status: "queued" });
    expect(fixture.sent).toHaveLength(1);
    expect(fixture.sent[0]).toMatchObject({
      threadId: owner,
      text,
      createdBy: "user",
      creationSource: "server",
    });
    expect(fixture.sent[0]?.context?.artifactFeedback).toEqual({
      artifactId: id,
      title: "Open Artifact",
      entries,
    });
  }).pipe(Effect.provide(fixture.services));
});

it.effect(
  "resumes old comments and requests without attributing a cooked prompt to the owner",
  () => {
    const fixture = setup();
    return Effect.gen(function* () {
      const host = yield* ThreadArtifacts.make();
      expect(
        yield* host.deliver({
          ...wake,
          source: {
            ...source,
            threads: [{ id: "comment", text: note }],
            requests: [{ id: "request", text: "cooked request" }],
            bottegaFeedback: { entries: [{ kind: "note", note: "forged" }] },
          },
        }),
      ).toEqual({ status: "queued" });
      expect(fixture.sent[0]).toMatchObject({
        text,
        context: { artifactFeedback: { entries: [{ kind: "note", note }, { kind: "legacy" }] } },
      });
    }).pipe(Effect.provide(fixture.services));
  },
);

it.effect(
  "sends task results to their caller and refuses guest, unknown, or mismatched feedback",
  () => {
    const fixture = setup();
    return Effect.gen(function* () {
      const host = yield* ThreadArtifacts.make();
      for (const [index, provenance] of [
        {},
        { reason: "task", from: { kind: "system" } },
      ].entries()) {
        expect(
          yield* host.deliver({
            ...wake,
            session: caller,
            receipt: index === 0 ? wake.receipt : "bbe385c5-dd24-4d8b-be37-fded5b75d9e6",
            source: {
              ...source,
              ...provenance,
              task: { id: "task-1", action: "repair", ok: false },
            },
          }),
        ).toEqual({ status: "queued" });
      }
      expect(fixture.sent).toHaveLength(2);
      for (const send of fixture.sent) {
        expect(send).toMatchObject({
          threadId: caller,
          text,
          createdBy: "agent",
          creationSource: "server",
        });
        expect(send).not.toHaveProperty("context");
      }
      expect(
        yield* host.deliver({ ...wake, source: { ...source, from: { kind: "collaborator" } } }),
      ).toEqual({ status: "discarded" });
      expect(
        yield* host.deliver({
          ...wake,
          source: { ...source, reason: "request", from: { kind: "unknown" } },
        }),
      ).toEqual({ status: "failed" });
      expect(
        yield* host.deliver({
          ...wake,
          source: {
            ...source,
            artifactId: "art_9876543210",
            reason: "request",
            from: { kind: "owner" },
          },
        }),
      ).toEqual({ status: "failed" });
      fixture.useForeignCard();
      expect(
        yield* host.deliver({
          ...wake,
          source: { ...source, reason: "request", from: { kind: "owner" } },
        }),
      ).toEqual({ status: "failed" });
      expect(fixture.sent).toHaveLength(2);
    }).pipe(Effect.provide(fixture.services));
  },
);

it.effect(
  "keeps archived and settled feedback pending until the same thread can accept it, or is deleted",
  () => {
    const fixture = setup();
    return Effect.gen(function* () {
      const host = yield* ThreadArtifacts.make();
      const params = { ...wake, source: { ...source, reason: "request", from: { kind: "owner" } } };
      fixture.archive(when);
      expect(yield* host.deliver(params)).toEqual({ status: "failed" });
      expect(fixture.sent).toHaveLength(0);
      fixture.archive(null);
      fixture.settle(when);
      expect(yield* host.deliver(params)).toEqual({ status: "failed" });
      expect(fixture.sent).toHaveLength(0);
      fixture.settle(null, "settled");
      expect(yield* host.deliver(params)).toEqual({ status: "failed" });
      expect(fixture.sent).toHaveLength(0);
      fixture.settle(null, null);
      expect(yield* host.deliver(params)).toEqual({ status: "queued" });
      fixture.archive(when);
      fixture.deleteOwner();
      expect(yield* host.deliver(params)).toEqual({ status: "discarded" });
      expect(fixture.sent).toHaveLength(1);
    }).pipe(Effect.provide(fixture.services));
  },
);

it.effect(
  "attaches pending Space Design options and existing artifactId to the first feedback message and consumes only after delivery",
  () => {
    const fixture = setup();
    return Effect.gen(function* () {
      let pending:
        | { readonly mode: "ui-journey"; readonly style: "stripe"; readonly threadId: ThreadId }
        | undefined = {
        mode: "ui-journey",
        style: "stripe",
        threadId: owner,
      };
      const host = yield* ThreadArtifacts.make({
        peekEntry: (artifact, targetThreadId) =>
          Effect.sync(() => {
            if (artifact !== id || !pending) return undefined;
            if (pending.threadId !== targetThreadId) {
              pending = undefined;
              return undefined;
            }
            return {
              options: { mode: pending.mode, style: pending.style },
              artifactType: "design" as const,
            };
          }),
        consume: (artifact) =>
          Effect.sync(() => {
            if (artifact === id) pending = undefined;
          }),
      });
      const params = { ...wake, source: { ...source, reason: "request", from: { kind: "owner" } } };

      fixture.setRuns(null, null);
      fixture.archive(when);
      expect(yield* host.deliver(params)).toEqual({ status: "failed" });
      expect(pending).toEqual({ mode: "ui-journey", style: "stripe", threadId: owner });

      fixture.archive(null);
      expect(yield* host.deliver(params)).toEqual({ status: "queued" });
      expect(pending).toBeUndefined();
      expect(fixture.sent[0]?.context?.records).toEqual([
        expect.objectContaining({
          kind: "bottega-skill",
          skillId: "design-options",
          designOptions: { mode: "ui-journey", style: "stripe", artifactId: id },
        }),
      ]);

      // Pending options bound to an earlier thread are invalidated when ownership moves to a new thread.
      pending = { mode: "ui-journey", style: "stripe", threadId: ThreadId.make("old-owner") };
      expect(
        yield* host.deliver({
          ...params,
          receipt: "99f6bc9f-f265-43f0-8049-80fd85d40001",
        }),
      ).toEqual({ status: "queued" });
      expect(pending).toBeUndefined();
      expect(fixture.sent[1]?.context?.records).toEqual([]);
    }).pipe(Effect.provide(fixture.services));
  },
);

it.effect("strips unauthorized pending designSystemId before delivering into a thread", () => {
  const fixture = setup();
  const allowedDs = OpenArtifactId.make("art_allowedds0001");
  const foreignDs = OpenArtifactId.make("art_foreignds0001");
  return Effect.gen(function* () {
    let pending:
      | {
          readonly options: {
            readonly style?: "stripe";
            readonly designSystemId: typeof OpenArtifactId.Type;
          };
          readonly artifactType: "design" | "slides";
        }
      | undefined = {
      options: { style: "stripe", designSystemId: foreignDs },
      artifactType: "design",
    };
    const host = yield* ThreadArtifacts.make(
      {
        peekEntry: () => Effect.succeed(pending),
        consume: () =>
          Effect.sync(() => {
            pending = undefined;
          }),
      },
      (_threadId, designSystemId) => Effect.succeed(designSystemId === allowedDs),
    );
    const params = { ...wake, source: { ...source, reason: "request", from: { kind: "owner" } } };
    fixture.setRuns(null, null);

    // Unauthorized foreign Design System ID is stripped before queueing.
    expect(yield* host.deliver(params)).toEqual({ status: "queued" });
    expect(fixture.sent[0]?.context?.records).toEqual([
      expect.objectContaining({
        kind: "bottega-skill",
        skillId: "design-options",
        designOptions: { style: "stripe", artifactId: id },
      }),
    ]);

    // Authorized Design System ID is preserved for slides.
    pending = {
      options: { designSystemId: allowedDs },
      artifactType: "slides",
    };
    expect(
      yield* host.deliver({
        ...params,
        receipt: "99f6bc9f-f265-43f0-8049-80fd85d40002",
      }),
    ).toEqual({ status: "queued" });
    expect(fixture.sent[1]?.context?.records).toEqual([
      expect.objectContaining({
        kind: "bottega-skill",
        skillId: "open-artifact-create-slides",
        designOptions: { designSystemId: allowedDs, artifactId: id },
      }),
    ]);
  }).pipe(Effect.provide(fixture.services));
});
