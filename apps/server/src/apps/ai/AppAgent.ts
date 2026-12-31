/**
 * [INPUT]: A self-published App, project provider permissions, model preferences, the project's thread shells, the conversation launch service, and AppAi's per-App key.
 * [OUTPUT]: App task conversations with durable App origin, supervised runtime settings, and a per-App limit on running tasks.
 * [POS]: Implements the tool-using counterpart to AppAi.
 * [PROTOCOL]: Update this header when making changes.
 */

import { allowsAiService, type ApprovedAi } from "@t3tools/contracts/bottegaAiSharing";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { CommandId } from "@t3tools/contracts/baseSchemas";
import {
  AppAgentRun,
  AppAgentTarget,
  type AppRef,
  type AppSource,
  type AppThreadOrigin,
} from "@t3tools/contracts/bottega";
import { agentChoices, configurationFor, eligibleAgent, validSelection } from "./AppModels.ts";
import { CurrentAppClient } from "../AppClients.ts";
import { sameVersion, describe } from "../WorkspacePermissions.ts";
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
import { keyFor } from "./AppAiSource.ts";
import { AppRegistry } from "../AppRegistry.ts";
import { appError } from "../AppPaths.ts";

const MAX_RUNNING_TASKS = 2;
function sameTaskSource(source: AppSource, origin: AppThreadOrigin | undefined | null) {
  if (
    !origin ||
    origin.appId !== source.appId ||
    origin.baseTable !== undefined ||
    origin.baseTableId !== undefined
  )
    return false;
  return origin.sourceKey !== undefined ? origin.sourceKey === keyFor(source) : !source.installed;
}

type TaskShell = Pick<
  OrchestrationV2ThreadShell,
  "origin" | "projectId" | "status" | "activityRunStatus"
>;

export function countRunningAppTasks(
  source: AppSource,
  shells: {
    readonly threads: readonly TaskShell[];
    readonly archivedThreads: readonly TaskShell[];
  },
) {
  return [...shells.threads, ...shells.archivedThreads].filter(
    (thread) =>
      thread.projectId === source.projectId &&
      sameTaskSource(source, thread.origin) &&
      ((thread.activityRunStatus ?? null) !== null ||
        (thread.status !== "idle" && !isTerminalRunStatus(thread.status))),
  ).length;
}

const make = Effect.gen(function* () {
  const apps = yield* AppRegistry;
  const settings = yield* ServerSettingsService;
  const providerRegistry = yield* ProviderRegistry;
  const threads = yield* ThreadLaunchService;
  const management = yield* ThreadManagementService;
  const launches = yield* KeyedLock.make<string>();

  const runningTasks = Effect.fn("AppAgent.runningTasks")(function* (
    source: AppSource & Pick<AppRef, "projectId">,
  ) {
    const { projectId } = source;
    const shells = yield* management
      .getShellSnapshot({ projectId })
      .pipe(
        Effect.mapError(() =>
          appError("Could not check this App's running tasks.", "host_unavailable"),
        ),
      );
    return countRunningAppTasks(source, shells);
  });

  const resolve = Effect.fn("AppAgent.resolve")(function* (
    input: typeof AppAgentTarget.Type & { readonly approvedAi?: ApprovedAi | undefined },
  ) {
    const doc = input.document;
    // Installed packages can never fall through to a same-named self-published task.
    if (
      doc &&
      (doc.ref.kind !== "project" ||
        doc.ref.projectId !== input.projectId ||
        doc.ref.appId !== input.appId)
    )
      return yield* appError("This App cannot launch a task.");
    const { app, project } = yield* apps.requirePublished(input);
    if (project.archivedAt || project.deletedAt || (!doc && app.manifest.projectFiles))
      return yield* appError("Reopen the App before starting a task.");
    if (doc) {
      const { version, state } = yield* apps.publication(input, project, app);
      const client = yield* CurrentAppClient;
      if (
        sameVersion(
          doc.version,
          state?.version ?? {
            snapshotId: app.snapshotId,
            activationId: version.activationId,
            grantRevision: null,
          },
        ) ||
        (app.manifest.projectFiles &&
          (!client?.canRead || !state || describe(state, client.canManage).prompt !== "none"))
      )
        return yield* appError("Reopen the App before starting a task.");
    }
    const host = yield* settings.getSettings.pipe(
      Effect.mapError(() => appError("Could not read the default agent.", "host_unavailable")),
    );
    const projectId = project.projectId;
    const providers = (yield* providerRegistry.getProviders).filter((p) =>
      eligibleAgent(host, projectId, p),
    );
    const choices = agentChoices(host, projectId, providers, !!app.manifest.ai?.functions.length);
    const explicit = host.appAiModelOverrides[keyFor(input)];
    const preferred = resolveProjectSettings(host, projectId, project).settings
      .defaultModelSelection;
    const projectDefault = preferred && validSelection(choices, preferred);
    const standard = resolveProjectDefaultProviderModelSelection(providers, host, projectId);
    const first = choices[0];
    const selected = explicit
      ? validSelection(choices, explicit)
      : resolveNewThreadModelSelection({
          defaultSelection:
            projectDefault ||
            (standard && validSelection(choices, standard)) ||
            (first ? { instanceId: first.instanceId, model: first.model } : null),
          fallbackSelection:
            (host.fallbackModelSelection && validSelection(choices, host.fallbackModelSelection)) ||
            null,
          providers,
          settings: host,
          projectId,
          now: yield* Clock.currentTimeMillis,
        }).selection;
    const provider = providers.find((p) => p.instanceId === selected?.instanceId);
    if (!provider || !selected)
      return yield* appError("Choose an available Agent in App settings.", "agent_unavailable");
    if (input.approvedAi && !allowsAiService([input.approvedAi.service], providers, selected))
      return yield* appError(
        "The App's AI service changed. Start the task again.",
        "agent_unavailable",
      );
    return {
      app,
      modelSelection: selected,
      revision: [
        app.snapshotId,
        explicit ? "explicit" : "auto",
        configurationFor(provider, selected),
      ].join(":"),
    };
  });
  const run = Effect.fn("AppAgent.run")(function* (input: typeof AppAgentRun.Type) {
    const { app, modelSelection, revision } = yield* resolve(input);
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
        if ((yield* resolve(input)).revision !== revision)
          return yield* appError(
            "The App model changed. Start the task again.",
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
            initialMessage: { text: input.prompt, attachments: [], approvedAi: input.approvedAi },
            origin: { kind: "app", appId: input.appId, sourceKey: keyFor(input) },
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

  const resolveTarget = (input: typeof AppAgentTarget.Type) =>
    resolve(input).pipe(Effect.map(({ modelSelection }) => modelSelection));
  return { resolveTarget, run };
});

export class AppAgent extends Context.Service<AppAgent, Effect.Success<typeof make>>()(
  "bottega/apps/ai/AppAgent",
) {}

export const layer = Layer.effect(AppAgent, make);
