/**
 * [INPUT]: ThemeToolkit, ThemeHandlers, EnvironmentThemeService, and McpToolkitSupport test base layer.
 * [OUTPUT]: Focused backend handler tests for layout-only t3_theme_set mutations and t3_theme_read readback.
 * [POS]: Verifies t3_theme_set accepts and persists sidebarRowLayout without requiring themeId or appearance.
 * [PROTOCOL]: Update this header when making changes.
 */

import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  EventId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_STORED_SIDEBAR_ROW_LAYOUT } from "@t3tools/shared/sidebarRowLayout";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as McpToolkitSupport from "../../../../testkit/McpToolkitSupport.ts";
import * as EnvironmentTheme from "../../../environmentTheme.ts";
import * as EventSink from "../../../orchestration-v2/EventSink.ts";
import * as ProjectStore from "../../../orchestration-v2/ProjectStore.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { idleThreadProjection, liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as ThemeHandlers from "./handlers.ts";
import { ThemeToolkit } from "./tools.ts";

const environmentId = EnvironmentId.make("environment:theme");
const threadId = ThreadId.make("thread:theme");
const projectId = ProjectId.make("project:theme");
const runId = RunId.make("run:theme");

const seedState = Layer.effectDiscard(
  Effect.gen(function* () {
    const projectStore = yield* ProjectStore.ProjectStoreV2;
    yield* projectStore.apply({
      sequence: 1,
      eventId: EventId.make("seed:project:theme"),
      aggregateKind: "project",
      aggregateId: projectId,
      occurredAt: "2026-10-18T00:00:00.000Z",
      commandId: null,
      causationEventId: null,
      correlationId: null,
      metadata: {},
      type: "project.created",
      payload: {
        projectId,
        title: "Theme",
        workspaceRoot: "/workspace/theme",
        defaultModelSelection: null,
        scripts: [],
        createdAt: "2026-10-18T00:00:00.000Z",
        updatedAt: "2026-10-18T00:00:00.000Z",
      },
    });
    const eventSink = yield* EventSink.EventSinkV2;
    const shell = { ...liveThreadShell(threadId), projectId };
    const events: ReadonlyArray<OrchestrationV2DomainEvent> = [
      {
        id: EventId.make("seed:thread:theme"),
        type: "thread.created",
        threadId,
        occurredAt: DateTime.makeUnsafe(0),
        payload: idleThreadProjection(shell).thread,
      },
      {
        id: EventId.make("seed:run:theme"),
        type: "run.created",
        threadId,
        runId,
        occurredAt: DateTime.makeUnsafe(0),
        payload: {
          id: runId,
          threadId,
          ordinal: 1,
          providerInstanceId: ProviderInstanceId.make("codex"),
          modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5" },
          providerThreadId: null,
          userMessageId: MessageId.make("msg:theme:1"),
          rootNodeId: null,
          activeAttemptId: null,
          status: "running",
          requestedAt: DateTime.makeUnsafe(0),
          startedAt: null,
          completedAt: null,
          checkpointId: null,
          contextHandoffId: null,
        },
      },
    ];
    yield* eventSink.write({ events });
  }),
);

const layerTheme = () => {
  const layerBase = McpToolkitSupport.makeMcpTestBaseLayer({
    prefix: "t3-mcp-theme-",
    name: "mcp-theme",
    environmentDescriptor: {
      environmentId,
      label: "Test",
      platform: { os: "linux", arch: "x64" },
      serverVersion: "0.0.0",
      capabilities: { repositoryIdentity: false },
    },
  });
  const layerSupport = seedState.pipe(Layer.provideMerge(layerBase));
  const layerEnvironmentTheme = EnvironmentTheme.layer.pipe(Layer.provide(layerSupport));

  return McpToolAccess.HandlersLayer.layer(ThemeHandlers.layer).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        layerSupport,
        layerEnvironmentTheme,
        Layer.succeed(McpInvocationContext.McpInvocationContext, {
          environmentId,
          requestNamespace: "provider:theme",
          thread: {
            threadId,
            providerSessionId: "provider:theme",
            providerInstanceId: ProviderInstanceId.make("codex"),
          },
          client: undefined,
          capabilities: new Set(["orchestration" as const]),
          issuedAt: 0,
        }),
      ),
    ),
  );
};

it.effect("t3_theme_set saves a layout-only sidebarRowLayout and t3_theme_read returns it", () =>
  Effect.gen(function* () {
    const toolkit = yield* ThemeToolkit;
    const customLayout = {
      top: ["title:wrap", "spacer", "time"],
      middle: ["projectIcon", "projectName", "branch:compact"],
      bottom: ["environment:compact", "spacer", "devices", "pullRequest", "issues", "agents"],
      hidden: ["terminals", "subagents"],
      keep: ["middle", "bottom"],
    };

    const setResult = yield* toolkit
      .handle("t3_theme_set", { sidebarRowLayout: customLayout })
      .pipe(Stream.unwrap, Stream.runCollect);
    expect(setResult.at(-1)?.isFailure).toBe(false);
    expect(setResult.at(-1)?.result).toEqual({ published: false });

    const readResult = yield* toolkit
      .handle("t3_theme_read", {})
      .pipe(Stream.unwrap, Stream.runCollect);
    expect(readResult.at(-1)?.isFailure).toBe(false);
    const readPayload = readResult.at(-1)?.result as {
      readonly sidebarRowLayout: Record<string, ReadonlyArray<string>>;
    };
    expect(readPayload.sidebarRowLayout).toEqual(customLayout);

    const resetResult = yield* toolkit
      .handle("t3_theme_set", { sidebarRowLayout: {} })
      .pipe(Stream.unwrap, Stream.runCollect);
    expect(resetResult.at(-1)?.isFailure).toBe(false);

    const resetRead = yield* toolkit
      .handle("t3_theme_read", {})
      .pipe(Stream.unwrap, Stream.runCollect);
    const resetPayload = resetRead.at(-1)?.result as
      | { readonly sidebarRowLayout?: unknown }
      | undefined;
    expect(resetPayload?.sidebarRowLayout).toEqual(DEFAULT_STORED_SIDEBAR_ROW_LAYOUT);
  }).pipe(Effect.provide(layerTheme())),
);
