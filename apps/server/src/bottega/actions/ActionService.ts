/**
 * [INPUT]: Host SqlClient (`ActionStore`), ThreadManagementService, ThreadLaunchService, ProjectService, ServerSettingsService, ProviderRegistry, optional ProjectMoveFence, GitWorkflowService, and OpenArtifact.
 * [OUTPUT]: `ActionService` Effect service and `layer` implementing unified action registration, real-time target & `requiresPreview` resolution, 5-layer human-only execution with TOCTOU enforcement, hard-stale fallback launch, cascade invalidation, and scoped live subscriptions.
 * [POS]: Core server domain service shared by WebSocket RPC (`wsHandlers.ts`), MCP (`bottega_register_actions`), and thread deletion/rollback hooks.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Computes deterministic SHA-256 digests of registered action specs.
import * as NodeCrypto from "node:crypto";
import {
  CommandId,
  IsoDateTime,
  MessageId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  BottegaActionError,
  type BottegaActionContextUsage,
  type BottegaActionExecuteInput,
  type BottegaActionExecuteResponse,
  type BottegaActionExecutionResult,
  type BottegaActionResolvedTarget,
  type BottegaActionScopeInput,
  type BottegaActionSideEffect,
  type BottegaActionStaleness,
  type BottegaActionStreamEvent,
  type BottegaActionView,
  type OpenArtifactId,
  type RegisterActionsInput,
  type RegisterActionsResult,
  type RegisteredActionSpec,
} from "@t3tools/contracts/bottega";
import { clampManagedRuntimeMode } from "@t3tools/contracts/managedPolicy";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { formatBottegaActionHref } from "@t3tools/shared/bottega/actionLinks";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { formatThreadLink } from "@t3tools/shared/threadLinks";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as GitWorkflow from "../../git/GitWorkflowService.ts";
import type { McpInvocationScope } from "../../mcp/McpInvocationContext.ts";
import { assertSendableThread, isLiveCallerShell } from "../../mcp/threadAccess.ts";
import { OpenArtifact } from "../../openArtifact/Adapter.ts";
import * as ThreadLaunchService from "../../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as ProviderRegistry from "../../provider/ProviderRegistry.ts";
import * as ServerSettings from "../../serverSettings.ts";
import { ProjectMoveFence } from "../projectMove/ProjectMoveFence.ts";
import { makeActionStore, type BottegaActionRow } from "./ActionStore.ts";

export interface ActionCaller {
  readonly kind: "human_client" | "mcp";
  readonly sessionId: string;
  readonly subject: string;
  readonly canOperateThread: boolean;
}

interface StoredActionPayloadEnvelope {
  readonly spec: RegisteredActionSpec;
  readonly fallbackTargetProjectId?: ProjectId | null | undefined;
}

type InternalActionBroadcast =
  | {
      readonly kind: "upsert";
      readonly sourceThreadId: ThreadId;
      readonly artifactId: typeof OpenArtifactId.Type | null;
      readonly action: BottegaActionView;
    }
  | {
      readonly kind: "removed";
      readonly sourceThreadId: ThreadId;
      readonly artifactIds: ReadonlyArray<typeof OpenArtifactId.Type>;
      readonly actionIds: ReadonlyArray<string>;
    };

const RUNTIME_MODE_ORDER: Record<RuntimeMode, number> = {
  "approval-required": 0,
  "auto-accept-edits": 1,
  auto: 2,
  "full-access": 3,
};

function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalizeJson).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalizeJson(v)}`).join(",")}}`;
}

function computeActionPayloadDigest(spec: RegisteredActionSpec): string {
  return NodeCrypto.createHash("sha256").update(canonicalizeJson(spec)).digest("hex");
}

/**
 * Authoritative preview-gate calculation (Defense Layer 1).
 * `launch_thread`, hard-stale fallback, high-privilege targets (`auto` / `full-access`), and
 * `external` side-effect actions ALWAYS require human preview confirmation via H1.
 */
function computeActionRequiresPreview(input: {
  readonly kind: RegisteredActionSpec["kind"];
  readonly staleness: BottegaActionStaleness;
  readonly targetRuntimeMode: RuntimeMode | null;
  readonly declaredSideFx: BottegaActionSideEffect;
}): boolean {
  if (input.kind === "open_target") return false;
  if (input.kind === "launch_thread") return true;
  if (input.staleness.kind === "hard") return true;
  if (input.targetRuntimeMode === "auto" || input.targetRuntimeMode === "full-access") {
    return true;
  }
  if (input.declaredSideFx === "external") return true;
  return false;
}

function capDefaultLaunchRuntimeMode(
  mode: RuntimeMode,
  maxManagedMode: RuntimeMode | undefined,
): RuntimeMode {
  // Never default a newly launched thread to `auto` or `full-access` unless the human explicitly
  // chooses it in the H1 permission slider.
  const safeDefault: RuntimeMode =
    RUNTIME_MODE_ORDER[mode] > RUNTIME_MODE_ORDER["auto-accept-edits"] ? "auto-accept-edits" : mode;
  if (maxManagedMode === undefined) return safeDefault;
  return RUNTIME_MODE_ORDER[safeDefault] > RUNTIME_MODE_ORDER[maxManagedMode]
    ? maxManagedMode
    : safeDefault;
}

function declaredSideEffectOf(spec: RegisteredActionSpec): BottegaActionSideEffect {
  switch (spec.kind) {
    case "open_target":
      return "none";
    case "followup_prompt":
      return spec.sideEffect ?? "none";
    case "send_to_thread":
    case "launch_thread":
      return "workspace";
  }
}

function parseStoredPayload(payloadJson: string): StoredActionPayloadEnvelope | null {
  try {
    const parsed = JSON.parse(payloadJson) as unknown;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "spec" in parsed &&
      typeof (parsed as { spec?: unknown }).spec === "object"
    ) {
      return parsed as StoredActionPayloadEnvelope;
    }
    if (typeof parsed === "object" && parsed !== null && "kind" in parsed) {
      return { spec: parsed as RegisteredActionSpec };
    }
    return null;
  } catch {
    return null;
  }
}

function parseResultJson(resultJson: string | null): BottegaActionExecutionResult | null {
  if (!resultJson) return null;
  try {
    return JSON.parse(resultJson) as BottegaActionExecutionResult;
  } catch {
    return null;
  }
}

const encodeJsonString = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

function formatRegistrationMarkdown(input: {
  readonly label: string;
  readonly actionId: string;
  readonly projectName: string | null;
  readonly targetTitle: string | null;
}): string {
  const safeLabel = input.label.replace(/[[\]\r\n]/g, " ").trim();
  const suffixParts = [input.projectName, input.targetTitle].filter(
    (part): part is string => typeof part === "string" && part.trim().length > 0,
  );
  const safeSuffix = suffixParts.map((part) => part.replace(/[[\]\r\n]/g, " ").trim()).join(" / ");
  const text = safeSuffix.length > 0 ? `${safeLabel} · ${safeSuffix}` : safeLabel;
  return `[${text}](${formatBottegaActionHref(input.actionId)})`;
}

export class ActionService extends Context.Service<
  ActionService,
  {
    readonly registerActions: (
      scope: McpInvocationScope,
      input: RegisterActionsInput,
    ) => Effect.Effect<RegisterActionsResult, BottegaActionError>;
    readonly listForScope: (
      input: BottegaActionScopeInput,
    ) => Effect.Effect<ReadonlyArray<BottegaActionView>, BottegaActionError>;
    readonly execute: (
      caller: ActionCaller,
      input: BottegaActionExecuteInput,
    ) => Effect.Effect<BottegaActionExecuteResponse, BottegaActionError>;
    readonly subscribe: (
      input: BottegaActionScopeInput,
    ) => Stream.Stream<BottegaActionStreamEvent, BottegaActionError>;
    readonly invalidateThread: (threadId: ThreadId) => Effect.Effect<void>;
    readonly invalidateRuns: (
      threadId: ThreadId,
      runIds: ReadonlyArray<string>,
    ) => Effect.Effect<void>;
  }
>()("bottega/bottega/actions/ActionService") {}

const makeActionService = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const threadLaunch = yield* ThreadLaunchService.ThreadLaunchService;
  const projects = yield* ProjectService.ProjectService;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const providerRegistry = Option.getOrUndefined(
    yield* Effect.serviceOption(ProviderRegistry.ProviderRegistry),
  );
  const serverEnvironment = Option.getOrUndefined(
    yield* Effect.serviceOption(ServerEnvironment.ServerEnvironment),
  );
  const projectMoveFence = Option.getOrUndefined(yield* Effect.serviceOption(ProjectMoveFence));
  const gitWorkflow = Option.getOrUndefined(
    yield* Effect.serviceOption(GitWorkflow.GitWorkflowService),
  );
  const openArtifact = Option.getOrUndefined(yield* Effect.serviceOption(OpenArtifact));

  const store = makeActionStore(sql);
  const pubSub = yield* PubSub.sliding<InternalActionBroadcast>(256);

  const storageFailure = (cause: unknown) =>
    new BottegaActionError({
      code: "INTERNAL_ERROR",
      message:
        cause instanceof Error && cause.message.trim().length > 0
          ? cause.message
          : "Action registry storage operation failed.",
    });

  const safeGetThreadShell = (
    threadId: ThreadId,
  ): Effect.Effect<OrchestrationV2ThreadShell | null> =>
    threads.getThreadShell(threadId).pipe(Effect.orElseSucceed(() => null));

  const safeGetThreadContextUsage = (
    threadId: ThreadId,
  ): Effect.Effect<BottegaActionContextUsage | null> =>
    threads.getThreadProjection(threadId).pipe(
      Effect.map((projection) => {
        if (!projection) return null;
        const activeProviderThread =
          projection.providerThreads.find(
            (pt) => pt.id === projection.thread.activeProviderThreadId,
          ) ?? projection.providerThreads[projection.providerThreads.length - 1];
        const usage = activeProviderThread?.contextUsage ?? null;
        if (!usage || !usage.maxTokens || usage.maxTokens <= 0) return null;
        const percent = Math.max(
          0,
          Math.min(100, Math.round((usage.usedTokens / usage.maxTokens) * 100)),
        );
        return {
          usedTokens: usage.usedTokens,
          maxTokens: usage.maxTokens,
          percent,
        } satisfies BottegaActionContextUsage;
      }),
      Effect.orElseSucceed(() => null),
    );

  const safeGetProject = (projectId: ProjectId) =>
    projects.getById(projectId).pipe(
      Effect.map((opt) => Option.getOrUndefined(opt)),
      Effect.orElseSucceed(() => undefined),
    );

  const safeProjectBranch = (workspaceRoot: string | undefined) =>
    workspaceRoot && gitWorkflow
      ? gitWorkflow.currentBranch(workspaceRoot).pipe(Effect.orElseSucceed(() => null))
      : Effect.succeed<string | null>(null);

  const resolveDefaultLaunchConfig = Effect.fn("ActionService.resolveDefaultLaunchConfig")(
    function* (projectId: ProjectId) {
      const settings = yield* serverSettings.getSettings.pipe(Effect.orElseSucceed(() => null));
      const resolved = settings ? resolveProjectSettings(settings, projectId).settings : null;
      const managedCeiling = serverSettings.managedPolicy?.limits?.maxRuntimeMode;
      const rawDefaultMode: RuntimeMode = resolved?.defaultRuntimeMode ?? "auto-accept-edits";
      const safeRuntimeMode = capDefaultLaunchRuntimeMode(rawDefaultMode, managedCeiling);

      let defaultModelSelection: ModelSelection | null = resolved?.defaultModelSelection ?? null;
      if (defaultModelSelection === null && providerRegistry) {
        const providers = yield* providerRegistry.getProviders.pipe(Effect.orElseSucceed(() => []));
        const readyProvider =
          providers.find((provider) => provider.enabled && provider.models.length > 0) ??
          providers.find((provider) => provider.models.length > 0);
        if (readyProvider && readyProvider.models[0]) {
          defaultModelSelection = {
            instanceId: readyProvider.instanceId,
            model: readyProvider.models[0].slug,
          };
        }
      }

      return {
        runtimeMode: safeRuntimeMode,
        modelSelection: defaultModelSelection,
      };
    },
  );

  const checkProjectFenceStaleness = (projectId: ProjectId): BottegaActionStaleness | null => {
    const entry = projectMoveFence?.get(projectId);
    if (!entry) return null;
    return {
      kind: "hard",
      reason: entry.kind === "moving" ? "project_moving" : "project_moved_out",
    };
  };

  const resolveActionView = Effect.fn("ActionService.resolveActionView")(function* (
    row: BottegaActionRow,
  ): Effect.fn.Return<BottegaActionView, BottegaActionError> {
    const envelope = parseStoredPayload(row.payload_json);
    if (!envelope) {
      return yield* new BottegaActionError({
        code: "INTERNAL_ERROR",
        message: `Stored action ${row.id} has an unreadable payload.`,
      });
    }
    const spec = envelope.spec;
    const now = yield* DateTime.now;
    const isExpired =
      row.expires_at !== null &&
      !Number.isNaN(Date.parse(row.expires_at)) &&
      DateTime.toEpochMillis(now) > Date.parse(row.expires_at);

    let resolvedTarget: BottegaActionResolvedTarget = {
      projectId: ProjectId.make(row.source_project_id),
      projectName: null,
    };
    let staleness: BottegaActionStaleness = isExpired
      ? { kind: "soft", reason: "expired" }
      : { kind: "none" };
    let targetRuntimeMode: RuntimeMode | null = null;
    let targetModelSelection: ModelSelection | null = null;
    let targetContextUsage: BottegaActionContextUsage | null = null;

    if (spec.kind === "send_to_thread") {
      const targetShell = yield* safeGetThreadShell(spec.threadId);
      const fallbackProjectCandidate =
        targetShell?.projectId ?? envelope.fallbackTargetProjectId ?? null;
      const targetProject = fallbackProjectCandidate
        ? yield* safeGetProject(fallbackProjectCandidate)
        : undefined;
      const projectFenced = fallbackProjectCandidate
        ? checkProjectFenceStaleness(fallbackProjectCandidate)
        : null;
      const fallbackProjectId = targetProject && !projectFenced ? targetProject.id : null;

      resolvedTarget = {
        projectId: targetProject?.id ?? fallbackProjectCandidate,
        projectName: targetProject?.title ?? null,
        threadId: spec.threadId,
        threadTitle: targetShell?.title ?? null,
        ...(targetProject
          ? {
              workspaceBranch: yield* safeProjectBranch(targetProject.workspaceRoot),
              isGitRepo: !(yield* threadLaunch
                .isNonGitProject(targetProject.id)
                .pipe(Effect.orElseSucceed(() => true))),
            }
          : {}),
      };

      if (targetShell === null) {
        staleness = {
          kind: "hard",
          reason: "thread_not_found",
          fallbackProjectId,
        };
      } else if (targetShell.deletedAt !== null) {
        staleness = {
          kind: "hard",
          reason: "thread_deleted",
          fallbackProjectId,
        };
      } else if (targetShell.archivedAt !== null) {
        staleness = {
          kind: "hard",
          reason: "thread_archived",
          fallbackProjectId,
        };
      } else {
        const sendableCheck = yield* assertSendableThread(
          targetShell,
          ThreadId.make(row.source_thread_id),
        ).pipe(
          Effect.as(true),
          Effect.orElseSucceed(() => false),
        );
        if (!sendableCheck) {
          staleness = {
            kind: "hard",
            reason: "thread_not_sendable",
            fallbackProjectId,
          };
        } else if (projectFenced !== null) {
          staleness = projectFenced;
        } else if (!targetProject) {
          staleness = {
            kind: "hard",
            reason: "project_not_found",
            fallbackProjectId: null,
          };
        }
      }

      if (staleness.kind === "hard" && fallbackProjectId !== null) {
        const defaults = yield* resolveDefaultLaunchConfig(fallbackProjectId);
        targetRuntimeMode = defaults.runtimeMode;
        targetModelSelection = defaults.modelSelection;
      } else if (targetShell !== null) {
        targetRuntimeMode = targetShell.runtimeMode;
        targetModelSelection = targetShell.modelSelection;
        targetContextUsage = yield* safeGetThreadContextUsage(spec.threadId);
      }
    } else if (spec.kind === "followup_prompt") {
      const sourceThreadId = ThreadId.make(row.source_thread_id);
      const sourceShell = yield* safeGetThreadShell(sourceThreadId);
      const projectId = sourceShell?.projectId ?? ProjectId.make(row.source_project_id);
      const project = yield* safeGetProject(projectId);
      const projectFenced = checkProjectFenceStaleness(projectId);

      resolvedTarget = {
        projectId: project?.id ?? projectId,
        projectName: project?.title ?? null,
        threadId: sourceThreadId,
        threadTitle: sourceShell?.title ?? null,
      };

      if (sourceShell === null) {
        staleness = { kind: "hard", reason: "thread_not_found" };
      } else if (sourceShell.deletedAt !== null) {
        staleness = { kind: "hard", reason: "thread_deleted" };
      } else if (sourceShell.archivedAt !== null) {
        staleness = { kind: "hard", reason: "thread_archived" };
      } else if (projectFenced !== null) {
        staleness = projectFenced;
      } else if (!project) {
        staleness = { kind: "hard", reason: "project_not_found" };
      }

      if (sourceShell !== null) {
        targetRuntimeMode = sourceShell.runtimeMode;
        targetModelSelection = sourceShell.modelSelection;
        targetContextUsage = yield* safeGetThreadContextUsage(sourceThreadId);
      }
    } else if (spec.kind === "launch_thread") {
      const project = yield* safeGetProject(spec.projectId);
      const projectFenced = checkProjectFenceStaleness(spec.projectId);
      const workspaceBranch = project ? yield* safeProjectBranch(project.workspaceRoot) : null;
      const isGitRepo = project
        ? !(yield* threadLaunch.isNonGitProject(project.id).pipe(Effect.orElseSucceed(() => true)))
        : false;

      resolvedTarget = {
        projectId: project?.id ?? spec.projectId,
        projectName: project?.title ?? null,
        threadTitle: spec.title,
        workspaceBranch,
        isGitRepo,
      };

      if (projectFenced !== null) {
        staleness = projectFenced;
      } else if (!project) {
        staleness = { kind: "hard", reason: "project_not_found" };
      }

      const defaults = yield* resolveDefaultLaunchConfig(spec.projectId);
      targetRuntimeMode = defaults.runtimeMode;
      targetModelSelection = defaults.modelSelection;
    } else {
      // open_target
      const target = spec.target;
      if (target.type === "thread") {
        const targetShell = yield* safeGetThreadShell(target.threadId);
        const targetProject = targetShell
          ? yield* safeGetProject(targetShell.projectId)
          : undefined;
        resolvedTarget = {
          projectId: targetProject?.id ?? targetShell?.projectId ?? null,
          projectName: targetProject?.title ?? null,
          threadId: target.threadId,
          threadTitle: targetShell?.title ?? null,
        };
        if (targetShell === null || targetShell.deletedAt !== null) {
          staleness = { kind: "hard", reason: "thread_deleted" };
        }
      } else if (target.type === "open_artifact") {
        const info = openArtifact
          ? yield* openArtifact
              .inspectArtifact(target.artifactId)
              .pipe(Effect.orElseSucceed(() => null))
          : null;
        const project = info?.projectId ? yield* safeGetProject(info.projectId) : undefined;
        resolvedTarget = {
          projectId: project?.id ?? info?.projectId ?? null,
          projectName: project?.title ?? null,
          artifactId: target.artifactId,
          artifactTitle: info?.title ?? null,
        };
        if (openArtifact && info === null) {
          staleness = { kind: "hard", reason: "artifact_missing" };
        }
      } else {
        const project = yield* safeGetProject(target.projectId);
        resolvedTarget = {
          projectId: project?.id ?? target.projectId,
          projectName: project?.title ?? null,
          tableName: target.table,
        };
        if (!project) {
          staleness = { kind: "hard", reason: "project_not_found" };
        }
      }
    }

    const requiresPreview = computeActionRequiresPreview({
      kind: spec.kind,
      staleness,
      targetRuntimeMode,
      declaredSideFx: row.declared_side_fx,
    });

    return {
      actionId: row.id,
      sourceThreadId: ThreadId.make(row.source_thread_id),
      sourceRunId: row.source_run_id,
      sourceProjectId: ProjectId.make(row.source_project_id),
      artifactId: row.artifact_id,
      declaredKey: row.declared_key,
      kind: row.kind,
      label: row.label,
      payload: spec,
      payloadDigest: row.payload_digest,
      declaredSideFx: row.declared_side_fx,
      expiresAt: row.expires_at ? IsoDateTime.make(row.expires_at) : null,
      status: row.status,
      result: parseResultJson(row.result_json),
      errorMessage: row.error_message,
      executedAt: row.executed_at ? IsoDateTime.make(row.executed_at) : null,
      createdAt: IsoDateTime.make(row.created_at),
      updatedAt: IsoDateTime.make(row.updated_at),
      resolvedTarget,
      staleness,
      targetRuntimeMode,
      targetModelSelection,
      targetContextUsage,
      requiresPreview,
    };
  });

  const publishUpsert = (view: BottegaActionView) =>
    PubSub.publish(pubSub, {
      kind: "upsert",
      sourceThreadId: view.sourceThreadId,
      artifactId: view.artifactId,
      action: view,
    }).pipe(Effect.asVoid);

  const registerActions = Effect.fn("ActionService.registerActions")(function* (
    scope: McpInvocationScope,
    input: RegisterActionsInput,
  ): Effect.fn.Return<RegisterActionsResult, BottegaActionError> {
    if (scope.thread === undefined) {
      return yield* new BottegaActionError({
        code: "FORBIDDEN",
        message: "bottega_register_actions can only be called by an agent inside a Bottega thread.",
      });
    }
    if (scope.thread.subagent === true) {
      return yield* new BottegaActionError({
        code: "FORBIDDEN",
        message: "Subagents cannot register user-facing in-place action cards directly.",
      });
    }

    const callerThreadId = scope.thread.threadId;
    const callerShell = yield* safeGetThreadShell(callerThreadId);
    if (!callerShell || callerShell.deletedAt !== null) {
      return yield* new BottegaActionError({
        code: "NOT_FOUND",
        message: `Calling thread ${callerThreadId} was not found.`,
      });
    }
    if (!isLiveCallerShell(callerShell, scope.thread.providerInstanceId)) {
      return yield* new BottegaActionError({
        code: "FORBIDDEN",
        message: "The calling provider no longer owns an active run on this thread.",
      });
    }

    if (input.artifactId !== undefined) {
      const authorized = openArtifact
        ? yield* openArtifact.isArtifactAuthorizedForThread({
            threadId: callerThreadId,
            artifactId: input.artifactId,
          })
        : false;
      if (!authorized) {
        return yield* new BottegaActionError({
          code: "FORBIDDEN",
          message: `Artifact ${input.artifactId} is not authorized for thread ${callerThreadId}.`,
        });
      }
    }

    const seenKeys = new Set<string>();
    for (const item of input.actions) {
      if (seenKeys.has(item.key)) {
        return yield* new BottegaActionError({
          code: "INVALID_REQUEST",
          message: `Duplicate action key "${item.key}" in a single registration call.`,
        });
      }
      seenKeys.add(item.key);
    }

    const sourceRunId = String(
      callerShell.activeRunId ?? callerShell.latestRunId ?? "run:unscoped",
    );
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    const receipts: Array<RegisterActionsResult["registered"][number]> = [];

    for (const item of input.actions) {
      const spec = item.action;
      // Defense Layer 3: ensure no undeclared runtimeMode ever passes into launch_thread.
      if (spec.kind === "launch_thread" && "runtimeMode" in (spec as Record<string, unknown>)) {
        return yield* new BottegaActionError({
          code: "INVALID_REQUEST",
          message: "launch_thread actions must not specify runtimeMode.",
        });
      }

      let fallbackTargetProjectId: ProjectId | null = null;
      if (spec.kind === "send_to_thread") {
        const targetShell = yield* safeGetThreadShell(spec.threadId);
        fallbackTargetProjectId = targetShell?.projectId ?? null;
      }

      const envelope: StoredActionPayloadEnvelope =
        fallbackTargetProjectId !== null ? { spec, fallbackTargetProjectId } : { spec };
      const payloadJson = encodeJsonString(envelope);
      const payloadDigest = computeActionPayloadDigest(spec);
      const declaredSideFx = declaredSideEffectOf(spec);

      const row = yield* store
        .upsertAction({
          sourceThreadId: callerThreadId,
          sourceRunId,
          sourceProjectId: callerShell.projectId,
          artifactId: input.artifactId ?? null,
          declaredKey: item.key,
          kind: spec.kind,
          label: item.label,
          payloadJson,
          payloadDigest,
          declaredSideFx,
          expiresAt: input.expiresAt ?? null,
          now: nowIso,
        })
        .pipe(Effect.mapError(storageFailure));

      const view = yield* resolveActionView(row);
      yield* publishUpsert(view);

      const targetTitle =
        view.resolvedTarget.threadTitle ??
        view.resolvedTarget.artifactTitle ??
        view.resolvedTarget.tableName ??
        null;
      receipts.push({
        key: item.key,
        actionId: row.id,
        anchorUrl: formatBottegaActionHref(row.id),
        markdown: formatRegistrationMarkdown({
          label: item.label,
          actionId: row.id,
          projectName: view.resolvedTarget.projectName,
          targetTitle,
        }),
      });
    }

    return {
      registered: receipts,
      instruction:
        "Embed each returned markdown link on its own line directly beneath the relevant section. Do not invent or edit action IDs.",
    };
  });

  const listForScope = Effect.fn("ActionService.listForScope")(function* (
    input: BottegaActionScopeInput,
  ): Effect.fn.Return<ReadonlyArray<BottegaActionView>, BottegaActionError> {
    if (input.threadId !== undefined) {
      const threadShell = yield* safeGetThreadShell(input.threadId);
      if (threadShell?.deletedAt !== null && threadShell !== null) {
        return [];
      }
    }
    const rows = yield* store.listForScope(input).pipe(Effect.mapError(storageFailure));
    const views: BottegaActionView[] = [];
    for (const row of rows) {
      const sourceShell = yield* safeGetThreadShell(ThreadId.make(row.source_thread_id));
      if (sourceShell?.deletedAt !== null && sourceShell !== null) {
        continue;
      }
      views.push(yield* resolveActionView(row));
    }
    return views;
  });

  const execute = Effect.fn("ActionService.execute")(function* (
    caller: ActionCaller,
    input: BottegaActionExecuteInput,
  ): Effect.fn.Return<BottegaActionExecuteResponse, BottegaActionError> {
    // Defense Layer 3: Human-only execution with operate permission.
    if (caller.kind !== "human_client" || !caller.canOperateThread) {
      return yield* new BottegaActionError({
        code: "FORBIDDEN",
        message: "Only an authenticated human operator can execute action cards.",
      });
    }

    const row = yield* store.getById(input.actionId).pipe(Effect.mapError(storageFailure));
    if (!row || row.invalidated_at !== null) {
      return yield* new BottegaActionError({
        code: "NOT_FOUND",
        message: `Action ${input.actionId} was not found or has been invalidated.`,
      });
    }
    const sourceShell = yield* safeGetThreadShell(ThreadId.make(row.source_thread_id));
    if (sourceShell !== null && sourceShell.deletedAt !== null) {
      return yield* new BottegaActionError({
        code: "NOT_FOUND",
        message: `Action ${input.actionId} belongs to a deleted thread.`,
      });
    }

    const freshView = yield* resolveActionView(row);
    const spec = freshView.payload;

    // Defense Layer 1: Live server-authoritative TOCTOU check for requiresPreview.
    if (freshView.requiresPreview && input.executionIntent === "direct") {
      return yield* new BottegaActionError({
        code: "PREVIEW_REQUIRED",
        message:
          "This action targets an elevated or external destination and requires preview confirmation.",
        action: freshView,
      });
    }

    // Verify payload digest when confirming from H1 preview.
    if (
      input.executionIntent === "preview_confirmed" &&
      input.payloadDigest !== row.payload_digest
    ) {
      return yield* new BottegaActionError({
        code: "PAYLOAD_DIGEST_MISMATCH",
        message: "The action payload changed before confirmation. Please review and try again.",
        action: freshView,
      });
    }

    // P0 boundary & fallbackLaunch rules.
    const isFallbackLaunch = row.kind === "send_to_thread" && input.fallbackLaunch === true;
    if (input.fallbackLaunch === true && row.kind !== "send_to_thread") {
      return yield* new BottegaActionError({
        code: "INVALID_REQUEST",
        message: "fallbackLaunch is only valid for hard-stale send_to_thread actions.",
      });
    }
    if (isFallbackLaunch) {
      if (input.executionIntent !== "preview_confirmed") {
        return yield* new BottegaActionError({
          code: "PREVIEW_REQUIRED",
          message: "Fallback thread creation requires preview confirmation.",
          action: freshView,
        });
      }
      if (freshView.staleness.kind !== "hard") {
        return yield* new BottegaActionError({
          code: "INVALID_REQUEST",
          message: "fallbackLaunch is only allowed when the target thread is archived or deleted.",
          action: freshView,
        });
      }
      if (!freshView.staleness.fallbackProjectId) {
        const fencedReason =
          freshView.resolvedTarget.projectId !== null
            ? checkProjectFenceStaleness(freshView.resolvedTarget.projectId)
            : null;
        return yield* new BottegaActionError({
          code: fencedReason !== null ? "TARGET_FENCED" : "TARGET_UNAVAILABLE",
          message:
            fencedReason !== null
              ? "The original target project is moving or has moved out and is read-only."
              : "The original target project is no longer available for a fallback thread.",
          action: freshView,
        });
      }
    }

    const allowsLaunchCustomization = row.kind === "launch_thread" || isFallbackLaunch;
    if (
      !allowsLaunchCustomization &&
      (input.editedTitle !== undefined || input.launchOptions !== undefined)
    ) {
      return yield* new BottegaActionError({
        code: "INVALID_REQUEST",
        message:
          "editedTitle and launchOptions are only permitted for launch_thread or hard-stale fallback launches.",
      });
    }

    // Defense Layer 4: Target reachability and ProjectMoveFence enforcement.
    if (row.kind !== "open_target" && freshView.staleness.kind === "hard" && !isFallbackLaunch) {
      const code =
        freshView.staleness.reason === "project_moving" ||
        freshView.staleness.reason === "project_moved_out"
          ? "TARGET_FENCED"
          : "TARGET_UNAVAILABLE";
      return yield* new BottegaActionError({
        code,
        message:
          code === "TARGET_FENCED"
            ? "The target project is moving or has moved out and is read-only."
            : "The target thread or project is no longer available.",
        action: freshView,
      });
    }

    // Verify ProjectMoveFence directly before claiming execution.
    if (projectMoveFence) {
      const targetProjectToCheck = isFallbackLaunch
        ? (freshView.staleness.fallbackProjectId ?? null)
        : spec.kind === "launch_thread"
          ? spec.projectId
          : spec.kind === "send_to_thread"
            ? freshView.resolvedTarget.projectId
            : spec.kind === "followup_prompt"
              ? freshView.sourceProjectId
              : null;
      if (targetProjectToCheck !== null) {
        const fenced = yield* projectMoveFence.assertWritable(targetProjectToCheck).pipe(
          Effect.as(null),
          Effect.catch((error) => Effect.succeed(error.message)),
        );
        if (fenced !== null) {
          return yield* new BottegaActionError({
            code: "TARGET_FENCED",
            message: fenced,
            action: freshView,
          });
        }
      }
    }

    // Defense Layer 5: Atomic SQLite claim + (action_id, client_request_id) idempotency.
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    const claim = yield* store
      .claimExecution({
        actionId: input.actionId,
        clientRequestId: input.clientRequestId,
        callerSessionId: caller.sessionId,
        surface: input.surface,
        executionIntent: input.executionIntent,
        editedTitle: input.editedTitle ?? null,
        editedText: input.editedMessage ?? null,
        allowRepeatWhenDone: row.kind === "open_target" || input.forceReplay === true,
        now: nowIso,
      })
      .pipe(Effect.mapError(storageFailure));

    if (claim.kind === "not_found") {
      return yield* new BottegaActionError({
        code: "NOT_FOUND",
        message: `Action ${input.actionId} was not found.`,
      });
    }
    if (claim.kind === "idempotent_done") {
      const replayResult = parseResultJson(claim.execution.result_json) ?? {};
      const replayView = yield* resolveActionView(claim.row);
      return {
        action: replayView,
        result: replayResult,
        idempotentReplay: true,
      };
    }
    if (claim.kind === "already_executing") {
      return yield* new BottegaActionError({
        code: "ALREADY_EXECUTING",
        message: "This action is already running.",
        action: yield* resolveActionView(claim.row),
      });
    }
    if (claim.kind === "already_done") {
      return yield* new BottegaActionError({
        code: "ALREADY_DONE",
        message: "This action has already completed.",
        action: yield* resolveActionView(claim.row),
      });
    }

    // Notify subscribers that the action entered `executing`.
    const executingView = yield* resolveActionView(claim.row);
    yield* publishUpsert(executingView);

    const environmentId = serverEnvironment ? yield* serverEnvironment.getEnvironmentId : undefined;
    const threadLinkForResult = (threadId: ThreadId, title?: string) =>
      environmentId ? formatThreadLink({ environmentId, threadId }, title) : undefined;

    const dispatchEffect: Effect.Effect<BottegaActionExecutionResult, string> = Effect.gen(
      function* () {
        if (spec.kind === "open_target") {
          const t = spec.target;
          if (t.type === "thread") {
            const link = threadLinkForResult(
              t.threadId,
              freshView.resolvedTarget.threadTitle ?? undefined,
            );
            return {
              targetThreadId: t.threadId,
              ...(freshView.resolvedTarget.projectId
                ? { targetProjectId: freshView.resolvedTarget.projectId }
                : {}),
              ...(link ? { link } : {}),
            };
          }
          if (t.type === "open_artifact") {
            return {
              targetArtifactId: t.artifactId,
              ...(freshView.resolvedTarget.projectId
                ? { targetProjectId: freshView.resolvedTarget.projectId }
                : {}),
            };
          }
          return {
            targetProjectId: t.projectId,
            targetTableName: t.table,
          };
        }

        const commandId = CommandId.make(`act:${claim.executionId}`);
        const messageId = MessageId.make(`actmsg:${claim.executionId}`);

        if (spec.kind === "send_to_thread" && !isFallbackLaunch) {
          const targetShell = yield* safeGetThreadShell(spec.threadId);
          if (!targetShell || targetShell.deletedAt !== null || targetShell.archivedAt !== null) {
            return yield* Effect.fail("The target thread is archived or no longer exists.");
          }
          const sendable = yield* assertSendableThread(
            targetShell,
            ThreadId.make(row.source_thread_id),
          ).pipe(
            Effect.as(null),
            Effect.catch((err) => Effect.succeed(err.message)),
          );
          if (sendable !== null) {
            return yield* Effect.fail(sendable);
          }

          const sent = yield* threads
            .sendToThread({
              projectId: targetShell.projectId,
              commandId,
              threadId: spec.threadId,
              messageId,
              senderThreadId: ThreadId.make(row.source_thread_id),
              text: input.editedMessage ?? spec.message,
              attachments: [],
              mode: spec.mode ?? "auto",
              createdBy: "user",
              creationSource: "server",
            })
            .pipe(
              Effect.mapError((err) =>
                err instanceof Error ? err.message : "Could not deliver message to target thread.",
              ),
            );

          const link = threadLinkForResult(spec.threadId, targetShell.title);
          return {
            targetThreadId: spec.threadId,
            targetProjectId: targetShell.projectId,
            targetRunId: sent.run.id,
            delivery: sent.delivery,
            ...(link ? { link } : {}),
          };
        }

        if (spec.kind === "followup_prompt") {
          const sourceThreadId = ThreadId.make(row.source_thread_id);
          const sourceShell = yield* safeGetThreadShell(sourceThreadId);
          if (!sourceShell || sourceShell.deletedAt !== null || sourceShell.archivedAt !== null) {
            return yield* Effect.fail("This conversation is archived or no longer available.");
          }
          const sent = yield* threads
            .sendToThread({
              projectId: sourceShell.projectId,
              commandId,
              threadId: sourceThreadId,
              messageId,
              text: input.editedMessage ?? spec.prompt,
              attachments: [],
              mode: "auto",
              createdBy: "user",
              creationSource: "server",
            })
            .pipe(
              Effect.mapError((err) =>
                err instanceof Error ? err.message : "Could not send follow-up prompt.",
              ),
            );
          const link = threadLinkForResult(sourceThreadId, sourceShell.title);
          return {
            targetThreadId: sourceThreadId,
            targetProjectId: sourceShell.projectId,
            targetRunId: sent.run.id,
            delivery: sent.delivery,
            ...(link ? { link } : {}),
          };
        }

        // launch_thread OR hard-stale send_to_thread fallbackLaunch
        const targetProjectId =
          spec.kind === "launch_thread" ? spec.projectId : freshView.staleness.fallbackProjectId!;
        const defaults = yield* resolveDefaultLaunchConfig(targetProjectId);
        const modelSelection = input.launchOptions?.modelSelection ?? defaults.modelSelection;
        if (!modelSelection) {
          return yield* Effect.fail("No model is configured to launch a new thread.");
        }
        const requestedMode = input.launchOptions?.runtimeMode;
        const runtimeMode: RuntimeMode =
          requestedMode !== undefined
            ? (clampManagedRuntimeMode(serverSettings.managedPolicy, requestedMode) ??
              requestedMode)
            : defaults.runtimeMode;

        const requestedWorkspace = input.launchOptions?.workspaceStrategy;
        let workspaceStrategy: ThreadLaunchService.ThreadLaunchWorkspaceStrategy = {
          type: "root",
          ...(requestedWorkspace?.type === "root" && requestedWorkspace.branch
            ? { branch: requestedWorkspace.branch }
            : {}),
        };
        if (requestedWorkspace?.type === "worktree") {
          const baseRef =
            requestedWorkspace.baseRef ?? freshView.resolvedTarget.workspaceBranch ?? "main";
          workspaceStrategy = yield* threadLaunch
            .resolveClientWorkspaceStrategy({
              projectId: targetProjectId,
              workspaceStrategy: {
                type: "worktree",
                baseRef,
                ...(requestedWorkspace.branch ? { branch: requestedWorkspace.branch } : {}),
              },
            })
            .pipe(
              Effect.mapError((err) =>
                err instanceof Error ? err.message : "Could not resolve worktree workspace.",
              ),
            );
        }

        const defaultTitle = spec.kind === "launch_thread" ? spec.title : row.label;
        const defaultMessage = spec.kind === "launch_thread" ? spec.message : spec.message;
        const finalTitle = input.editedTitle ?? defaultTitle;
        const finalMessage = input.editedMessage ?? defaultMessage;

        const launched = yield* threadLaunch
          .launch({
            commandId,
            projectId: targetProjectId,
            title: finalTitle,
            titleRenamed: true,
            modelSelection,
            runtimeMode,
            interactionMode: "default",
            workspaceStrategy,
            initialMessage: {
              messageId,
              senderThreadId: ThreadId.make(row.source_thread_id),
              text: finalMessage,
              attachments: [],
            },
            createdBy: "user",
            creationSource: "server",
            launchedFrom: { threadId: ThreadId.make(row.source_thread_id) },
          })
          .pipe(
            Effect.mapError((err) =>
              err instanceof Error ? err.message : "Could not launch the new thread.",
            ),
          );

        const link = threadLinkForResult(launched.threadId, finalTitle);
        return {
          targetThreadId: launched.threadId,
          targetProjectId,
          ...(isFallbackLaunch ? { fallbackLaunched: true } : {}),
          ...(link ? { link } : {}),
        };
      },
    );

    const outcome = yield* Effect.result(dispatchEffect);
    const finishedAt = DateTime.formatIso(yield* DateTime.now);
    if (outcome._tag === "Failure") {
      const errorMessage = outcome.failure;
      const failedRow = yield* store
        .failExecution({
          executionId: claim.executionId,
          actionId: input.actionId,
          errorMessage,
          now: finishedAt,
        })
        .pipe(Effect.mapError(storageFailure));
      const failedView = failedRow ? yield* resolveActionView(failedRow) : executingView;
      yield* publishUpsert(failedView);
      return yield* new BottegaActionError({
        code: "TARGET_UNAVAILABLE",
        message: errorMessage,
        action: failedView,
      });
    }

    const result = outcome.success;
    const completedRow = yield* store
      .completeExecution({
        executionId: claim.executionId,
        actionId: input.actionId,
        resultJson: encodeJsonString(result),
        // L0 read-only open_target stays repeatable instead of locking into permanent `done`.
        keepIdle: row.kind === "open_target",
        now: finishedAt,
      })
      .pipe(Effect.mapError(storageFailure));
    const completedView = completedRow ? yield* resolveActionView(completedRow) : executingView;
    yield* publishUpsert(completedView);
    return {
      action: completedView,
      result,
    };
  });

  const subscribe = (
    input: BottegaActionScopeInput,
  ): Stream.Stream<BottegaActionStreamEvent, BottegaActionError> =>
    Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(pubSub);
        const initial = yield* listForScope(input);
        const matchesScope = (event: InternalActionBroadcast): boolean => {
          if (event.kind === "upsert") {
            return (
              (input.threadId !== undefined && event.sourceThreadId === input.threadId) ||
              (input.artifactId !== undefined && event.artifactId === input.artifactId)
            );
          }
          return (
            (input.threadId !== undefined && event.sourceThreadId === input.threadId) ||
            (input.artifactId !== undefined && event.artifactIds.includes(input.artifactId))
          );
        };

        const snapshot: BottegaActionStreamEvent = { kind: "snapshot", actions: initial };
        const live: Stream.Stream<BottegaActionStreamEvent> = Stream.fromSubscription(
          subscription,
        ).pipe(
          Stream.filter(matchesScope),
          Stream.map((event): BottegaActionStreamEvent =>
            event.kind === "upsert"
              ? { kind: "upsert", action: event.action }
              : { kind: "removed", actionIds: event.actionIds },
          ),
        );

        return Stream.concat(Stream.make(snapshot), live);
      }),
    );

  const invalidateThread = Effect.fn("ActionService.invalidateThread")(function* (
    threadId: ThreadId,
  ) {
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    const removed = yield* store
      .invalidateByThread(threadId, nowIso)
      .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<BottegaActionRow>));
    if (removed.length === 0) return;
    const artifactIds = Array.from(
      new Set(removed.flatMap((row) => (row.artifact_id ? [row.artifact_id] : []))),
    );
    yield* PubSub.publish(pubSub, {
      kind: "removed",
      sourceThreadId: threadId,
      artifactIds,
      actionIds: removed.map((row) => row.id),
    }).pipe(Effect.ignore);
  });

  const invalidateRuns = Effect.fn("ActionService.invalidateRuns")(function* (
    threadId: ThreadId,
    runIds: ReadonlyArray<string>,
  ) {
    if (runIds.length === 0) return;
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    const removed = yield* store
      .invalidateByRuns(threadId, runIds, nowIso)
      .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<BottegaActionRow>));
    if (removed.length === 0) return;
    const artifactIds = Array.from(
      new Set(removed.flatMap((row) => (row.artifact_id ? [row.artifact_id] : []))),
    );
    yield* PubSub.publish(pubSub, {
      kind: "removed",
      sourceThreadId: threadId,
      artifactIds,
      actionIds: removed.map((row) => row.id),
    }).pipe(Effect.ignore);
  });

  return ActionService.of({
    registerActions,
    listForScope,
    execute,
    subscribe,
    invalidateThread,
    invalidateRuns,
  });
});

export const layer = Layer.effect(ActionService, makeActionService);
