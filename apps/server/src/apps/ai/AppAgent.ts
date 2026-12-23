/**
 * [INPUT]: An installed App, project provider permissions, model preferences, the project's thread shells, the conversation launch service, and AppAi's per-App key.
 * [OUTPUT]: App task conversations with durable App origin, supervised runtime settings, and a per-App limit on running tasks.
 * [POS]: Implements the tool-using counterpart to AppAi.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CommandId } from "@t3tools/contracts/baseSchemas";
import { AppAgentRun, type AppRef } from "@t3tools/contracts/bottega";
import { isProviderAvailable } from "@t3tools/contracts/server";
import { resolveProjectProviderInstanceEnabled } from "@t3tools/contracts/settings";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import * as KeyedLock from "@t3tools/shared/KeyedLock";
import { resolveProjectDefaultProviderModelSelection } from "@t3tools/shared/model";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { ThreadLaunchService } from "../../orchestration-v2/ThreadLaunchService.ts";
import {
  isTerminalRunStatus,
  ThreadManagementService,
} from "../../orchestration-v2/ThreadManagementService.ts";
import { ProviderRegistry } from "../../provider/ProviderRegistry.ts";
import { ServerSettingsService } from "../../serverSettings.ts";
import { keyFor } from "./AppAi.ts";
import { AppRegistry } from "../AppRegistry.ts";
import { appError } from "../AppPaths.ts";

const MAX_RUNNING_TASKS = 2;

const make = Effect.gen(function* () {
  const apps = yield* AppRegistry;
  const settings = yield* ServerSettingsService;
  const providerRegistry = yield* ProviderRegistry;
  const threads = yield* ThreadLaunchService;
  const management = yield* ThreadManagementService;
  const launches = yield* KeyedLock.make<string>();

  const runningTasks = Effect.fn("AppAgent.runningTasks")(function* ({ projectId, appId }: AppRef) {
    const shells = yield* management
      .getShellSnapshot({ projectId })
      .pipe(
        Effect.mapError(() =>
          appError("Could not check this App's running tasks.", "host_unavailable"),
        ),
      );
    return [...shells.threads, ...shells.archivedThreads].filter(
      (thread) =>
        thread.origin?.appId === appId &&
        ((thread.activityRunStatus ?? null) !== null ||
          (thread.status !== "idle" && !isTerminalRunStatus(thread.status))),
    ).length;
  });

  const run = Effect.fn("AppAgent.run")(function* (input: typeof AppAgentRun.Type) {
    const { app, project } = yield* apps.requirePublished(input);
    const host = yield* settings.getSettings.pipe(
      Effect.mapError(() => appError("Could not read the default agent.", "host_unavailable")),
    );
    const providers = yield* providerRegistry.getProviders;
    const projectId = project.projectId;
    const preferred = resolveProjectSettings(host, projectId, project).settings
      .defaultModelSelection;
    const enabledDefault =
      preferred &&
      resolveProjectProviderInstanceEnabled(host, projectId, preferred.instanceId) &&
      providers.some(
        (provider) => provider.instanceId === preferred.instanceId && isProviderAvailable(provider),
      )
        ? preferred
        : null;
    const { selection: modelSelection } = resolveNewThreadModelSelection({
      defaultSelection:
        enabledDefault ?? resolveProjectDefaultProviderModelSelection(providers, host, projectId),
      fallbackSelection: host.fallbackModelSelection,
      providers,
      settings: host,
      projectId,
      now: yield* Clock.currentTimeMillis,
    });
    if (!modelSelection)
      return yield* appError("No agent is available to start this App task.", "agent_unavailable");
    const title = input.title ?? app.manifest.name + ": " + [...input.prompt].slice(0, 40).join("");
    const commandId = CommandId.make(yield* randomUuidV4);
    // A launch commits its run before it returns, so the next caller's count includes it.
    return yield* launches.withLock(
      keyFor(input),
      Effect.gen(function* () {
        if ((yield* runningTasks(input)) >= MAX_RUNNING_TASKS)
          return yield* appError(
            `This App already has ${MAX_RUNNING_TASKS} tasks running. Wait for one to finish, then try again.`,
            "agent_unavailable",
          );
        const result = yield* threads
          .launch({
            commandId,
            projectId: input.projectId,
            title,
            modelSelection,
            runtimeMode:
              app.manifest.agent?.permissionMode === "auto-accept-edits"
                ? "auto-accept-edits"
                : "approval-required",
            interactionMode: "default",
            workspaceStrategy: { type: "root" },
            initialMessage: { text: input.prompt, attachments: [] },
            origin: { kind: "app", appId: input.appId },
            createdBy: "user",
            creationSource: "server",
          })
          .pipe(
            Effect.mapError(() =>
              appError("Could not start a conversation for this App.", "agent_unavailable"),
            ),
          );
        return { threadId: result.threadId };
      }),
    );
  });

  return { run };
});

export class AppAgent extends Context.Service<AppAgent, Effect.Success<typeof make>>()(
  "bottega/apps/ai/AppAgent",
) {}

export const layer = Layer.effect(AppAgent, make);
