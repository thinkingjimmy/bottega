/**
 * [INPUT]: Host SqlClient (`ActionStore`), ThreadManagementService, ThreadLaunchService, ProjectService, ServerSettingsService, ProviderRegistry, optional ProjectMoveFence, GitWorkflowService, and OpenArtifact.
 * [OUTPUT]: `ActionService` Effect service and `layer` implementing unified action registration, cached real-time target & `requiresPreview` resolution, 5-layer human-only execution with digest & `DispatchModeLimit` TOCTOU enforcement, interruption/receipt reconciliation, hard-stale fallback launch, and live lifecycle/expiry subscriptions.
 * [POS]: Core server domain service shared by WebSocket RPC (`wsHandlers.ts`) and MCP (`bottega_register_actions`).
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Computes deterministic SHA-256 digests of registered action specs.
import * as NodeCrypto from "node:crypto";
import {
  CommandId,
  IsoDateTime,
  MessageId,
  ProjectId,
  RunId,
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
import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import type { Project } from "@t3tools/contracts/project";
import { isRuntimeModeAbove, type RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { formatBottegaActionHref } from "@t3tools/shared/bottega/actionLinks";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { formatThreadLink } from "@t3tools/shared/threadLinks";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import * as ServerEnvironment from "../../environment/ServerEnvironment.ts";
import * as GitWorkflow from "../../git/GitWorkflowService.ts";
import type { McpInvocationScope } from "../../mcp/McpInvocationContext.ts";
import { assertSendableThread, isLiveCallerShell } from "../../mcp/threadAccess.ts";
import { OpenArtifact } from "../../openArtifact/Adapter.ts";
import {
  DispatchModeLimit,
  type DispatchModeRefusal,
} from "../../orchestration-v2/DispatchModeLimit.ts";
import * as ThreadLaunchService from "../../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../project/ProjectService.ts";
import * as ProviderRegistry from "../../provider/ProviderRegistry.ts";
import * as ServerSettings from "../../serverSettings.ts";
import { ProjectMoveFence } from "../projectMove/ProjectMoveFence.ts";
import {
  makeActionStore,
  type BottegaActionExecutionRow,
  type BottegaActionRow,
} from "./ActionStore.ts";

export interface ActionCaller {
  readonly kind: "human_client" | "mcp";
  readonly sessionId: string;
  readonly subject: string;
  readonly canOperateThread: boolean;
}

interface StoredActionPayloadEnvelope {
  readonly spec: RegisteredActionSpec;
  readonly fallbackTargetProjectId?: ProjectId | null | undefined;
  readonly targetProjectId?: ProjectId | null | undefined;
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
      readonly sourceThreadId: ThreadId | null;
      readonly artifactIds: ReadonlyArray<typeof OpenArtifactId.Type>;
      readonly actionIds: ReadonlyArray<string>;
    };

type DispatchFailure =
  | {
      readonly kind: "dispatch_mode_refused";
      readonly refusal: DispatchModeRefusal;
      readonly message: string;
    }
  | {
      readonly kind: "invalidated";
      readonly message: string;
    }
  | {
      readonly kind: "failed";
      readonly message: string;
    };

interface ResolutionCache {
  readonly threads: Map<ThreadId, OrchestrationV2ThreadShell | null>;
  readonly projects: Map<ProjectId, Project | undefined>;
  readonly contextUsage: Map<string, BottegaActionContextUsage | null>;
  readonly branches: Map<string, string | null>;
  readonly isNonGit: Map<ProjectId, boolean>;
  readonly launchDefaults: Map<
    ProjectId,
    { readonly runtimeMode: RuntimeMode; readonly modelSelection: ModelSelection | null }
  >;
}

function makeResolutionCache(): ResolutionCache {
  return {
    threads: new Map(),
    projects: new Map(),
    contextUsage: new Map(),
    branches: new Map(),
    isNonGit: new Map(),
    launchDefaults: new Map(),
  };
}

function isActionRowCurrent(expected: BottegaActionRow, latest: BottegaActionRow | null): boolean {
  return (
    latest !== null &&
    latest.invalidated_at === null &&
    latest.status === expected.status &&
    latest.updated_at === expected.updated_at &&
    latest.payload_digest === expected.payload_digest &&
    latest.artifact_id === expected.artifact_id &&
    latest.label === expected.label &&
    latest.expires_at === expected.expires_at &&
    latest.result_json === expected.result_json &&
    latest.error_message === expected.error_message &&
    latest.executed_at === expected.executed_at
  );
}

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
      typeof (parsed as { spec?: unknown }).spec === "object" &&
      (parsed as { spec?: unknown }).spec !== null
    ) {
      return parsed as StoredActionPayloadEnvelope;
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

  // Per-action serialization gate so delayed async metadata refreshes cannot publish stale
  // status snapshots after a newer execution transition has committed and published.
  const publishGates = new Map<string, { readonly gate: Semaphore.Semaphore; pending: number }>();
  const withActionPublishLock = <A, E, R>(
    actionId: string,
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> =>
    Effect.suspend(() => {
      let entry = publishGates.get(actionId);
      if (!entry) {
        entry = { gate: Semaphore.makeUnsafe(1), pending: 0 };
        publishGates.set(actionId, entry);
      }
      entry.pending += 1;
      const held = entry;
      return held.gate
        .withPermits(1)(effect)
        .pipe(
          Effect.ensuring(
            Effect.sync(() => {
              held.pending -= 1;
              if (held.pending <= 0 && publishGates.get(actionId) === held) {
                publishGates.delete(actionId);
              }
            }),
          ),
        );
    });

  const withActionPublishLocks = <A, E, R>(
    actionIds: ReadonlyArray<string>,
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> => {
    const uniqueSorted = Array.from(new Set(actionIds)).toSorted();
    return uniqueSorted.reduceRight<Effect.Effect<A, E, R>>(
      (acc, id) => withActionPublishLock(id, acc),
      effect,
    );
  };

  // Tracks live in-process executions per actionId so orphaned persisted `executing` rows from
  // a prior server process or an indeterminate receipt lookup can be safely reconciled without
  // interfering with an active in-process execution fiber.
  const activeActionCount = new Map<string, number>();

  const reconcileGates = new Map<string, { readonly gate: Semaphore.Semaphore; pending: number }>();
  const withActionReconcileLock = <A, E, R>(
    actionId: string,
    effect: Effect.Effect<A, E, R>,
  ): Effect.Effect<A, E, R> =>
    Effect.suspend(() => {
      let entry = reconcileGates.get(actionId);
      if (!entry) {
        entry = { gate: Semaphore.makeUnsafe(1), pending: 0 };
        reconcileGates.set(actionId, entry);
      }
      entry.pending += 1;
      const held = entry;
      return held.gate
        .withPermits(1)(effect)
        .pipe(
          Effect.ensuring(
            Effect.sync(() => {
              held.pending -= 1;
              if (held.pending <= 0 && reconcileGates.get(actionId) === held) {
                reconcileGates.delete(actionId);
              }
            }),
          ),
        );
    });

  const storageFailure = (cause: unknown) =>
    new BottegaActionError({
      code: "INTERNAL_ERROR",
      message:
        cause instanceof Error && cause.message.trim().length > 0
          ? cause.message
          : "Action registry storage operation failed.",
    });

  /** Distinguishes storage failures from genuine thread absence (returns null only when absent). */
  const readThreadShell = (
    threadId: ThreadId,
    cache?: ResolutionCache,
  ): Effect.Effect<OrchestrationV2ThreadShell | null, BottegaActionError> => {
    if (cache?.threads.has(threadId)) {
      return Effect.succeed(cache.threads.get(threadId) ?? null);
    }
    return threads.getThreadShell(threadId).pipe(
      Effect.mapError(storageFailure),
      Effect.tap((shell) =>
        Effect.sync(() => {
          cache?.threads.set(threadId, shell);
        }),
      ),
    );
  };

  const readThreadContextUsage = (
    threadId: ThreadId,
    activeProviderThreadId: string | null,
    cache?: ResolutionCache,
  ): Effect.Effect<BottegaActionContextUsage | null> => {
    const cacheKey = `${threadId}:${activeProviderThreadId ?? ""}`;
    if (cache?.contextUsage.has(cacheKey)) {
      return Effect.succeed(cache.contextUsage.get(cacheKey) ?? null);
    }
    return store.readProviderThreadContextUsage(threadId, activeProviderThreadId).pipe(
      Effect.orElseSucceed(() => null),
      Effect.tap((usage) =>
        Effect.sync(() => {
          cache?.contextUsage.set(cacheKey, usage);
        }),
      ),
    );
  };

  const readProject = (
    projectId: ProjectId,
    cache?: ResolutionCache,
  ): Effect.Effect<Project | undefined> => {
    if (cache?.projects.has(projectId)) {
      return Effect.succeed(cache.projects.get(projectId));
    }
    return projects.getById(projectId).pipe(
      Effect.map((opt) => Option.getOrUndefined(opt)),
      Effect.orElseSucceed(() => undefined),
      Effect.tap((project) =>
        Effect.sync(() => {
          cache?.projects.set(projectId, project);
        }),
      ),
    );
  };

  const readProjectBranch = (workspaceRoot: string | undefined, cache?: ResolutionCache) => {
    if (!workspaceRoot || !gitWorkflow) return Effect.succeed<string | null>(null);
    if (cache?.branches.has(workspaceRoot)) {
      return Effect.succeed(cache.branches.get(workspaceRoot) ?? null);
    }
    return gitWorkflow.currentBranch(workspaceRoot).pipe(
      Effect.orElseSucceed(() => null),
      Effect.tap((branch) =>
        Effect.sync(() => {
          cache?.branches.set(workspaceRoot, branch);
        }),
      ),
    );
  };

  const readIsNonGitProject = (projectId: ProjectId, cache?: ResolutionCache) => {
    if (cache?.isNonGit.has(projectId)) {
      return Effect.succeed(cache.isNonGit.get(projectId) ?? true);
    }
    return threadLaunch.isNonGitProject(projectId).pipe(
      Effect.orElseSucceed(() => true),
      Effect.tap((nonGit) =>
        Effect.sync(() => {
          cache?.isNonGit.set(projectId, nonGit);
        }),
      ),
    );
  };

  const resolveDefaultLaunchConfig = Effect.fn("ActionService.resolveDefaultLaunchConfig")(
    function* (projectId: ProjectId, cache?: ResolutionCache) {
      if (cache?.launchDefaults.has(projectId)) {
        return cache.launchDefaults.get(projectId)!;
      }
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

      const result = {
        runtimeMode: safeRuntimeMode,
        modelSelection: defaultModelSelection,
      };
      cache?.launchDefaults.set(projectId, result);
      return result;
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
    cache?: ResolutionCache,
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
      const targetShell = yield* readThreadShell(spec.threadId, cache);
      const fallbackProjectCandidate =
        targetShell?.projectId ?? envelope.fallbackTargetProjectId ?? null;
      const targetProject = fallbackProjectCandidate
        ? yield* readProject(fallbackProjectCandidate, cache)
        : undefined;
      const projectFenced = fallbackProjectCandidate
        ? checkProjectFenceStaleness(fallbackProjectCandidate)
        : null;
      const fallbackProjectId = targetProject && !projectFenced ? targetProject.id : null;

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

      const needsFallbackLaunchControls = staleness.kind === "hard" && fallbackProjectId !== null;
      resolvedTarget = {
        projectId: targetProject?.id ?? fallbackProjectCandidate,
        projectName: targetProject?.title ?? null,
        threadId: spec.threadId,
        threadTitle: targetShell?.title ?? null,
        ...(needsFallbackLaunchControls && targetProject
          ? {
              workspaceBranch: yield* readProjectBranch(targetProject.workspaceRoot, cache),
              isGitRepo: !(yield* readIsNonGitProject(targetProject.id, cache)),
            }
          : {}),
      };

      if (needsFallbackLaunchControls) {
        const defaults = yield* resolveDefaultLaunchConfig(fallbackProjectId, cache);
        targetRuntimeMode = defaults.runtimeMode;
        targetModelSelection = defaults.modelSelection;
      } else if (targetShell !== null) {
        targetRuntimeMode = targetShell.runtimeMode;
        targetModelSelection = targetShell.modelSelection;
        targetContextUsage = yield* readThreadContextUsage(
          spec.threadId,
          targetShell.activeProviderThreadId,
          cache,
        );
      }
    } else if (spec.kind === "followup_prompt") {
      const sourceThreadId = ThreadId.make(row.source_thread_id);
      const sourceShell = yield* readThreadShell(sourceThreadId, cache);
      const projectId = sourceShell?.projectId ?? ProjectId.make(row.source_project_id);
      const project = yield* readProject(projectId, cache);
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
        targetContextUsage = yield* readThreadContextUsage(
          sourceThreadId,
          sourceShell.activeProviderThreadId,
          cache,
        );
      }
    } else if (spec.kind === "launch_thread") {
      const project = yield* readProject(spec.projectId, cache);
      const projectFenced = checkProjectFenceStaleness(spec.projectId);
      const workspaceBranch = project
        ? yield* readProjectBranch(project.workspaceRoot, cache)
        : null;
      const isGitRepo = project ? !(yield* readIsNonGitProject(project.id, cache)) : false;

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

      const defaults = yield* resolveDefaultLaunchConfig(spec.projectId, cache);
      targetRuntimeMode = defaults.runtimeMode;
      targetModelSelection = defaults.modelSelection;
    } else {
      // open_target
      const target = spec.target;
      if (target.type === "thread") {
        const targetShell = yield* readThreadShell(target.threadId, cache);
        const targetProject = targetShell
          ? yield* readProject(targetShell.projectId, cache)
          : undefined;
        const resolvedProjectId = targetProject?.id ?? targetShell?.projectId ?? null;
        const projectFenced = resolvedProjectId
          ? checkProjectFenceStaleness(resolvedProjectId)
          : null;
        resolvedTarget = {
          projectId: resolvedProjectId,
          projectName: targetProject?.title ?? null,
          threadId: target.threadId,
          threadTitle: targetShell?.title ?? null,
        };
        if (targetShell === null || targetShell.deletedAt !== null) {
          staleness = { kind: "hard", reason: "thread_deleted" };
        } else if (projectFenced !== null) {
          staleness = projectFenced;
        }
      } else if (target.type === "open_artifact") {
        const info = openArtifact
          ? yield* openArtifact
              .inspectArtifact(target.artifactId)
              .pipe(Effect.orElseSucceed(() => null))
          : null;
        const project = info?.projectId ? yield* readProject(info.projectId, cache) : undefined;
        const resolvedProjectId = project?.id ?? info?.projectId ?? null;
        const projectFenced = resolvedProjectId
          ? checkProjectFenceStaleness(resolvedProjectId)
          : null;
        resolvedTarget = {
          projectId: resolvedProjectId,
          projectName: project?.title ?? null,
          artifactId: target.artifactId,
          artifactTitle: info?.title ?? null,
        };
        if (openArtifact && info === null) {
          staleness = { kind: "hard", reason: "artifact_missing" };
        } else if (projectFenced !== null) {
          staleness = projectFenced;
        }
      } else {
        const project = yield* readProject(target.projectId, cache);
        const projectFenced = checkProjectFenceStaleness(target.projectId);
        resolvedTarget = {
          projectId: project?.id ?? target.projectId,
          projectName: project?.title ?? null,
          tableName: target.table,
        };
        if (projectFenced !== null) {
          staleness = projectFenced;
        } else if (!project) {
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

  const publishUpsertIfCurrent = (
    expectedRow: BottegaActionRow,
    view: BottegaActionView,
  ): Effect.Effect<boolean> =>
    withActionPublishLock(
      expectedRow.id,
      Effect.gen(function* () {
        const latest = yield* store.getById(expectedRow.id).pipe(Effect.orElseSucceed(() => null));
        if (!isActionRowCurrent(expectedRow, latest)) {
          return false;
        }
        yield* publishUpsert(view).pipe(Effect.ignore);
        return true;
      }),
    );

  const publishRemovedRows = (sourceThreadId: ThreadId, rows: ReadonlyArray<BottegaActionRow>) => {
    if (rows.length === 0) return Effect.void;
    const artifactIds = Array.from(
      new Set(rows.flatMap((row) => (row.artifact_id ? [row.artifact_id] : []))),
    );
    const actionIds = rows.map((row) => row.id);
    return withActionPublishLocks(
      actionIds,
      PubSub.publish(pubSub, {
        kind: "removed",
        sourceThreadId,
        artifactIds,
        actionIds,
      }).pipe(Effect.asVoid, Effect.ignore),
    );
  };

  const publishRemovedFromArtifact = (artifactId: string, actionId: string) =>
    PubSub.publish(pubSub, {
      kind: "removed",
      sourceThreadId: null,
      artifactIds: [artifactId],
      actionIds: [actionId],
    }).pipe(Effect.asVoid, Effect.ignore);

  const refreshActiveRows = Effect.fn("ActionService.refreshActiveRows")(function* (
    rows: ReadonlyArray<BottegaActionRow>,
  ) {
    if (rows.length === 0) return;
    const cache = makeResolutionCache();
    for (const row of rows) {
      const sourceShell = yield* readThreadShell(ThreadId.make(row.source_thread_id), cache).pipe(
        Effect.orElseSucceed(() => null),
      );
      if (sourceShell === null || sourceShell.deletedAt !== null) continue;
      const view = yield* resolveActionView(row, cache).pipe(Effect.orElseSucceed(() => null));
      if (view === null) continue;
      // Revalidate under the per-action publish lock so delayed refreshes never overwrite
      // newer execution states (e.g. `executing -> done -> idle`) or invalidated rows.
      yield* publishUpsertIfCurrent(row, view);
    }
  });

  // React to orchestration domain events so mounted cards stay fresh on permission, model,
  // archive, deletion, and rollback (including provider-native rewind) changes.
  const handleDomainEvent = Effect.fn("ActionService.handleDomainEvent")(function* (
    event: OrchestrationV2DomainEvent,
  ) {
    switch (event.type) {
      case "thread.deleted": {
        const removed = yield* store
          .listInvalidatedByThread(event.threadId)
          .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<BottegaActionRow>));
        yield* publishRemovedRows(event.threadId, removed);
        const referencing = yield* store
          .listActiveReferencingThread(event.threadId)
          .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<BottegaActionRow>));
        yield* refreshActiveRows(
          referencing.filter((row) => row.source_thread_id !== event.threadId),
        );
        return;
      }
      case "run.updated": {
        if (event.payload.status !== "rolled_back") return;
        const removed = yield* store
          .listInvalidatedByRun(event.payload.threadId, event.payload.id)
          .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<BottegaActionRow>));
        yield* publishRemovedRows(event.payload.threadId, removed);
        return;
      }
      case "thread.archived":
      case "thread.unarchived":
      case "thread.runtime-mode-updated":
      case "thread.model-selection-updated":
      case "thread.metadata-updated":
      case "thread.provider-switched": {
        const referencing = yield* store
          .listActiveReferencingThread(event.threadId)
          .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<BottegaActionRow>));
        yield* refreshActiveRows(referencing);
        return;
      }
      case "provider-thread.updated": {
        if (event.payload.appThreadId === null) return;
        const referencing = yield* store
          .listActiveReferencingThread(event.payload.appThreadId)
          .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<BottegaActionRow>));
        yield* refreshActiveRows(referencing);
        return;
      }
      default:
        return;
    }
  });

  // Reconciles a persisted `executing` claim that has no live in-process execution fiber
  // (e.g. after server restart or an earlier indeterminate receipt-lookup failure).
  const reconcileOrphanedExecutingAction = Effect.fn(
    "ActionService.reconcileOrphanedExecutingAction",
  )(function* (
    actionId: string,
    maxExpectedActiveCount: number,
    fallbackBaseView?: BottegaActionView,
  ): Effect.fn.Return<
    | { readonly status: "still_active" }
    | { readonly status: "invalidated" }
    | { readonly status: "indeterminate" }
    | { readonly status: "already_done"; readonly row: BottegaActionRow }
    | { readonly status: "released"; readonly row: BottegaActionRow | null }
    | {
        readonly status: "reconciled_done";
        readonly execution: BottegaActionExecutionRow;
        readonly row: BottegaActionRow;
        readonly view: BottegaActionView | null;
        readonly result: BottegaActionExecutionResult;
      }
  > {
    return yield* withActionReconcileLock(
      actionId,
      Effect.gen(function* () {
        if ((activeActionCount.get(actionId) ?? 0) > maxExpectedActiveCount) {
          return { status: "still_active" } as const;
        }
        const currentRowExit = yield* Effect.exit(store.getById(actionId));
        if (Exit.isFailure(currentRowExit)) {
          return { status: "indeterminate" } as const;
        }
        const currentRow = currentRowExit.value;
        if (!currentRow || currentRow.invalidated_at !== null) {
          return { status: "invalidated" } as const;
        }
        if (currentRow.status === "done") {
          return { status: "already_done", row: currentRow } as const;
        }
        if (currentRow.status !== "executing") {
          return { status: "released", row: currentRow } as const;
        }

        const execExit = yield* Effect.exit(store.findExecutingExecution(actionId));
        if (Exit.isFailure(execExit)) {
          return { status: "indeterminate" } as const;
        }
        const exec = execExit.value;
        const nowIso = DateTime.formatIso(yield* DateTime.now);
        const stored = parseStoredPayload(currentRow.payload_json);

        if (exec !== null && currentRow.kind !== "open_target") {
          const orphanCommandId = CommandId.make(`act:${exec.id}`);
          const orphanMessageId = MessageId.make(`actmsg:${exec.id}`);
          const receiptExit = yield* Effect.exit(store.findCommandReceipt(orphanCommandId));
          if (Exit.isFailure(receiptExit)) {
            return { status: "indeterminate" } as const;
          }
          const receipt = receiptExit.value;
          if (receipt !== null && receipt.status === "accepted") {
            const environmentId = serverEnvironment
              ? yield* serverEnvironment.getEnvironmentId.pipe(
                  Effect.orElseSucceed(() => undefined),
                )
              : undefined;
            const targetThreadId = ThreadId.make(receipt.thread_id);
            const targetRunId = yield* store
              .findRunByUserMessageId(receipt.thread_id, orphanMessageId)
              .pipe(Effect.orElseSucceed(() => null));
            const targetShell = yield* readThreadShell(targetThreadId).pipe(
              Effect.orElseSucceed(() => null),
            );
            const targetProjectId =
              targetShell?.projectId ??
              fallbackBaseView?.resolvedTarget.projectId ??
              (stored?.fallbackTargetProjectId
                ? ProjectId.make(stored.fallbackTargetProjectId)
                : undefined) ??
              (stored?.spec.kind === "launch_thread" ? stored.spec.projectId : undefined);
            const fallbackLaunched =
              stored?.spec.kind === "send_to_thread" && targetThreadId !== stored.spec.threadId;
            const link = environmentId
              ? formatThreadLink({ environmentId, threadId: targetThreadId })
              : undefined;
            const reconciledResult: BottegaActionExecutionResult = {
              targetThreadId,
              ...(targetProjectId ? { targetProjectId } : {}),
              ...(targetRunId ? { targetRunId: RunId.make(targetRunId) } : {}),
              ...(fallbackLaunched ? { fallbackLaunched: true } : {}),
              ...(link ? { link } : {}),
            };
            const completeExit = yield* Effect.exit(
              store.completeExecution({
                executionId: exec.id,
                actionId,
                resultJson: encodeJsonString(reconciledResult),
                keepIdle: false,
                now: nowIso,
              }),
            );
            if (Exit.isFailure(completeExit)) {
              return { status: "indeterminate" } as const;
            }
            const completedRow = completeExit.value;
            if (completedRow === null) {
              return { status: "invalidated" } as const;
            }
            const resolvedView = yield* resolveActionView(completedRow).pipe(
              Effect.orElseSucceed(() => null),
            );
            const completedView =
              resolvedView ??
              (fallbackBaseView
                ? {
                    ...fallbackBaseView,
                    status: completedRow.status,
                    result: reconciledResult,
                    errorMessage: null,
                    executedAt: completedRow.executed_at
                      ? IsoDateTime.make(completedRow.executed_at)
                      : null,
                    updatedAt: IsoDateTime.make(completedRow.updated_at),
                  }
                : null);
            if (completedView !== null) {
              yield* publishUpsertIfCurrent(completedRow, completedView);
            }
            return {
              status: "reconciled_done",
              execution: exec,
              row: completedRow,
              view: completedView,
              result: reconciledResult,
            } as const;
          }
        }

        const releaseExit = yield* Effect.exit(
          store.releaseClaim({
            executionId: exec?.id ?? "",
            actionId,
            restoreStatus: "idle",
            now: nowIso,
          }),
        );
        if (Exit.isFailure(releaseExit)) {
          return { status: "indeterminate" } as const;
        }
        const releasedRow = releaseExit.value;
        if (releasedRow !== null) {
          const releasedView = yield* resolveActionView(releasedRow).pipe(
            Effect.orElseSucceed(() => null),
          );
          if (releasedView !== null) {
            yield* publishUpsertIfCurrent(releasedRow, releasedView);
          }
        }
        return { status: "released", row: releasedRow } as const;
      }),
    );
  });

  // Recover any orphaned `executing` claims left behind by a previous server process on boot.
  const startupExecutingRows = yield* store
    .listExecutingActions()
    .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<BottegaActionRow>));
  for (const orphanRow of startupExecutingRows) {
    yield* reconcileOrphanedExecutingAction(orphanRow.id, 0).pipe(Effect.ignore);
  }

  yield* threads.streamDomainEvents.pipe(
    Stream.runForEach((event) => handleDomainEvent(event).pipe(Effect.ignore)),
    Effect.ignore,
    Effect.forkScoped,
  );

  if (projectMoveFence) {
    yield* projectMoveFence.changes.pipe(
      Stream.runForEach((projectId) =>
        store.listActiveReferencingProject(projectId).pipe(
          Effect.orElseSucceed(() => [] as ReadonlyArray<BottegaActionRow>),
          Effect.flatMap(refreshActiveRows),
          Effect.ignore,
        ),
      ),
      Effect.ignore,
      Effect.forkScoped,
    );
  }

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
    const callerShell = yield* readThreadShell(callerThreadId);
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
    const cache = makeResolutionCache();
    cache.threads.set(callerThreadId, callerShell);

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
      let targetProjectId: ProjectId | null = null;
      if (spec.kind === "send_to_thread") {
        const targetShell = yield* readThreadShell(spec.threadId, cache);
        fallbackTargetProjectId = targetShell?.projectId ?? null;
      } else if (
        spec.kind === "open_target" &&
        spec.target.type === "open_artifact" &&
        openArtifact
      ) {
        const info = yield* openArtifact
          .inspectArtifact(spec.target.artifactId)
          .pipe(Effect.orElseSucceed(() => null));
        targetProjectId = info?.projectId ?? null;
      }

      const envelope: StoredActionPayloadEnvelope = {
        spec,
        ...(fallbackTargetProjectId !== null ? { fallbackTargetProjectId } : {}),
        ...(targetProjectId !== null ? { targetProjectId } : {}),
      };
      const payloadJson = encodeJsonString(envelope);
      const payloadDigest = computeActionPayloadDigest(spec);
      const declaredSideFx = declaredSideEffectOf(spec);

      const upsertOutcome = yield* store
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

      if (upsertOutcome.kind === "source_invalidated") {
        return yield* new BottegaActionError({
          code: "FORBIDDEN",
          message:
            "The source thread or run was deleted or rolled back before registration completed.",
        });
      }

      const { row, previousArtifactId } = upsertOutcome;
      const view = yield* resolveActionView(row, cache);
      yield* withActionPublishLock(
        row.id,
        Effect.gen(function* () {
          const latest = yield* store.getById(row.id).pipe(Effect.orElseSucceed(() => null));
          if (
            previousArtifactId !== null &&
            previousArtifactId !== row.artifact_id &&
            (latest === null ||
              latest.invalidated_at !== null ||
              latest.artifact_id !== previousArtifactId)
          ) {
            yield* publishRemovedFromArtifact(previousArtifactId, row.id);
          }
          if (isActionRowCurrent(row, latest)) {
            yield* publishUpsert(view).pipe(Effect.ignore);
          }
        }),
      );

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
    const cache = makeResolutionCache();
    if (input.threadId !== undefined) {
      const threadShell = yield* readThreadShell(input.threadId, cache);
      if (threadShell === null || threadShell.deletedAt !== null) {
        return [];
      }
    }
    const rows = yield* store.listForScope(input).pipe(Effect.mapError(storageFailure));
    const views: BottegaActionView[] = [];
    for (const row of rows) {
      const sourceShell = yield* readThreadShell(ThreadId.make(row.source_thread_id), cache);
      if (sourceShell === null || sourceShell.deletedAt !== null) {
        continue;
      }
      views.push(yield* resolveActionView(row, cache));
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
    const sourceShell = yield* readThreadShell(ThreadId.make(row.source_thread_id));
    if (sourceShell === null || sourceShell.deletedAt !== null) {
      return yield* new BottegaActionError({
        code: "NOT_FOUND",
        message: `Action ${input.actionId} belongs to a deleted or unavailable thread.`,
      });
    }

    const freshView = yield* resolveActionView(row);
    const spec = freshView.payload;

    // Defense Layer 2: Verify payload digest for BOTH direct and preview_confirmed intents.
    if (input.payloadDigest !== row.payload_digest) {
      return yield* new BottegaActionError({
        code: "PAYLOAD_DIGEST_MISMATCH",
        message: "The action payload changed before execution. Please review and try again.",
        action: freshView,
      });
    }

    // Defense Layer 1: Live server-authoritative TOCTOU check for requiresPreview.
    if (freshView.requiresPreview && input.executionIntent === "direct") {
      return yield* new BottegaActionError({
        code: "PREVIEW_REQUIRED",
        message:
          "This action targets an elevated or external destination and requires preview confirmation.",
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

    // Bind preview confirmation strictly to the effective permissions the human reviewed in H1.
    const isConfirmedSend =
      input.executionIntent === "preview_confirmed" &&
      (row.kind === "send_to_thread" || row.kind === "followup_prompt") &&
      !isFallbackLaunch;
    if (isConfirmedSend) {
      if (
        input.expectedTargetRuntimeMode === undefined ||
        input.expectedTargetRuntimeMode === null
      ) {
        return yield* new BottegaActionError({
          code: "PREVIEW_REQUIRED",
          message:
            "Confirmed sends must include the target thread permissions reviewed in preview.",
          action: freshView,
        });
      }
      if (
        freshView.targetRuntimeMode !== null &&
        isRuntimeModeAbove(freshView.targetRuntimeMode, input.expectedTargetRuntimeMode)
      ) {
        return yield* new BottegaActionError({
          code: "PREVIEW_REQUIRED",
          message:
            "Target thread permissions increased since you opened preview. Please confirm the updated permissions.",
          action: freshView,
        });
      }
    }

    // Defense Layer 4: Target reachability and ProjectMoveFence enforcement (including open_target).
    if (freshView.staleness.kind === "hard" && !isFallbackLaunch) {
      if (
        row.kind === "send_to_thread" &&
        input.executionIntent === "preview_confirmed" &&
        freshView.staleness.fallbackProjectId !== null &&
        freshView.staleness.fallbackProjectId !== undefined
      ) {
        return yield* new BottegaActionError({
          code: "PREVIEW_REQUIRED",
          message:
            "The original target thread is archived or deleted. Review the fallback new-thread settings to continue.",
          action: freshView,
        });
      }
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
            : "The target thread, artifact, or project is no longer available.",
        action: freshView,
      });
    }

    // Verify ProjectMoveFence directly before claiming execution (including open_target).
    if (projectMoveFence) {
      const targetProjectToCheck = isFallbackLaunch
        ? (freshView.staleness.fallbackProjectId ?? null)
        : spec.kind === "launch_thread"
          ? spec.projectId
          : spec.kind === "send_to_thread" || spec.kind === "open_target"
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

    // Defense Layer 5: Acquire claim and protect the entire claimed interval inside an
    // uninterruptible mask so any post-claim interruption or ambiguous failure reconciles
    // against command receipts instead of leaving `executing` stuck or allowing duplicate sends.
    const dispatchCeiling: RuntimeMode =
      input.executionIntent === "direct"
        ? "auto-accept-edits"
        : (input.expectedTargetRuntimeMode ?? "auto-accept-edits");

    return yield* Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        activeActionCount.set(input.actionId, (activeActionCount.get(input.actionId) ?? 0) + 1);
        const nowIso = DateTime.formatIso(yield* DateTime.now);
        const claimInput = {
          actionId: input.actionId,
          expectedPayloadDigest: input.payloadDigest,
          clientRequestId: input.clientRequestId,
          callerSessionId: caller.sessionId,
          surface: input.surface,
          executionIntent: input.executionIntent,
          editedTitle: input.editedTitle ?? null,
          editedText: input.editedMessage ?? null,
          allowRepeatWhenDone: row.kind === "open_target",
          now: nowIso,
        };
        let claim = yield* store.claimExecution(claimInput).pipe(Effect.mapError(storageFailure));

        // If the persisted row is `executing` with no other live fiber in this process, reconcile
        // the orphaned claim against command receipts before rejecting or retrying.
        if (
          claim.kind === "already_executing" &&
          (activeActionCount.get(input.actionId) ?? 0) <= 1
        ) {
          const recovery = yield* reconcileOrphanedExecutingAction(input.actionId, 1, freshView);
          if (recovery.status === "reconciled_done") {
            const view = recovery.view ?? (yield* restore(resolveActionView(recovery.row)));
            if (recovery.execution.client_request_id === input.clientRequestId) {
              return {
                action: view,
                result: recovery.result,
                idempotentReplay: true,
              };
            }
            return yield* new BottegaActionError({
              code: "ALREADY_DONE",
              message: "This action has already completed.",
              action: view,
            });
          }
          if (recovery.status === "already_done") {
            return yield* new BottegaActionError({
              code: "ALREADY_DONE",
              message: "This action has already completed.",
              action: yield* restore(resolveActionView(recovery.row)),
            });
          }
          if (recovery.status === "invalidated") {
            return yield* new BottegaActionError({
              code: "NOT_FOUND",
              message: `Action ${input.actionId} was invalidated while executing.`,
            });
          }
          if (recovery.status === "released") {
            claim = yield* store
              .claimExecution({
                ...claimInput,
                now: DateTime.formatIso(yield* DateTime.now),
              })
              .pipe(Effect.mapError(storageFailure));
          }
        }

        if (claim.kind === "not_found") {
          return yield* new BottegaActionError({
            code: "NOT_FOUND",
            message: `Action ${input.actionId} was not found.`,
          });
        }
        if (claim.kind === "digest_mismatch") {
          return yield* new BottegaActionError({
            code: "PAYLOAD_DIGEST_MISMATCH",
            message: "The action payload changed before execution. Please review and try again.",
            action: yield* restore(resolveActionView(claim.row)),
          });
        }
        if (claim.kind === "idempotent_done") {
          const replayResult = parseResultJson(claim.execution.result_json) ?? {};
          const replayView = yield* restore(resolveActionView(claim.row));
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
            action: yield* restore(resolveActionView(claim.row)),
          });
        }
        if (claim.kind === "already_done") {
          return yield* new BottegaActionError({
            code: "ALREADY_DONE",
            message: "This action has already completed.",
            action: yield* restore(resolveActionView(claim.row)),
          });
        }

        const commandId = CommandId.make(`act:${claim.executionId}`);
        const messageId = MessageId.make(`actmsg:${claim.executionId}`);

        const assertClaimStillCurrent = Effect.fn("ActionService.assertClaimStillCurrent")(
          function* (): Effect.fn.Return<void, DispatchFailure> {
            const latest = yield* store.getById(claim.row.id).pipe(
              Effect.mapError((err): DispatchFailure => ({
                kind: "failed",
                message: err instanceof Error ? err.message : String(err),
              })),
            );
            if (!isActionRowCurrent(claim.row, latest)) {
              return yield* Effect.fail<DispatchFailure>({
                kind: "invalidated",
                message: `Action ${input.actionId} was invalidated before dispatch.`,
              });
            }
          },
        );

        const runClaimedEffect: Effect.Effect<BottegaActionExecutionResult, DispatchFailure> =
          Effect.gen(function* () {
            const executingView = yield* resolveActionView(claim.row).pipe(
              Effect.mapError((err): DispatchFailure => ({ kind: "failed", message: err.message })),
            );
            const publishedExecuting = yield* publishUpsertIfCurrent(claim.row, executingView);
            if (!publishedExecuting) {
              return yield* Effect.fail<DispatchFailure>({
                kind: "invalidated",
                message: `Action ${input.actionId} was invalidated before dispatch.`,
              });
            }

            const environmentId = serverEnvironment
              ? yield* serverEnvironment.getEnvironmentId
              : undefined;
            const threadLinkForResult = (threadId: ThreadId, title?: string) =>
              environmentId ? formatThreadLink({ environmentId, threadId }, title) : undefined;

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

            if (spec.kind === "send_to_thread" && !isFallbackLaunch) {
              const targetShell = yield* readThreadShell(spec.threadId).pipe(
                Effect.mapError((err): DispatchFailure => ({
                  kind: "failed",
                  message: err.message,
                })),
              );
              if (
                !targetShell ||
                targetShell.deletedAt !== null ||
                targetShell.archivedAt !== null
              ) {
                return yield* Effect.fail<DispatchFailure>({
                  kind: "failed",
                  message: "The target thread is archived or no longer exists.",
                });
              }
              const sendable = yield* assertSendableThread(
                targetShell,
                ThreadId.make(row.source_thread_id),
              ).pipe(
                Effect.as(null),
                Effect.catch((err) => Effect.succeed(err.message)),
              );
              if (sendable !== null) {
                return yield* Effect.fail<DispatchFailure>({ kind: "failed", message: sendable });
              }
              yield* assertClaimStillCurrent();

              const refused = yield* Ref.make<DispatchModeRefusal | undefined>(undefined);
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
                  Effect.provideService(DispatchModeLimit, {
                    runtimeMode: dispatchCeiling,
                    interactionMode: "default",
                    refused,
                  }),
                  Effect.catch((err) =>
                    Effect.flatMap(Ref.get(refused), (refusal) =>
                      refusal !== undefined
                        ? Effect.fail<DispatchFailure>({
                            kind: "dispatch_mode_refused",
                            refusal,
                            message:
                              "Target thread permissions exceed what was reviewed. Please review and confirm.",
                          })
                        : Effect.fail<DispatchFailure>({
                            kind: "failed",
                            message:
                              err instanceof Error
                                ? err.message
                                : "Could not deliver message to target thread.",
                          }),
                    ),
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
              const freshSourceShell = yield* readThreadShell(sourceThreadId).pipe(
                Effect.mapError((err): DispatchFailure => ({
                  kind: "failed",
                  message: err.message,
                })),
              );
              if (
                !freshSourceShell ||
                freshSourceShell.deletedAt !== null ||
                freshSourceShell.archivedAt !== null
              ) {
                return yield* Effect.fail<DispatchFailure>({
                  kind: "failed",
                  message: "This conversation is archived or no longer available.",
                });
              }
              yield* assertClaimStillCurrent();
              const refused = yield* Ref.make<DispatchModeRefusal | undefined>(undefined);
              const sent = yield* threads
                .sendToThread({
                  projectId: freshSourceShell.projectId,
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
                  Effect.provideService(DispatchModeLimit, {
                    runtimeMode: dispatchCeiling,
                    interactionMode: "default",
                    refused,
                  }),
                  Effect.catch((err) =>
                    Effect.flatMap(Ref.get(refused), (refusal) =>
                      refusal !== undefined
                        ? Effect.fail<DispatchFailure>({
                            kind: "dispatch_mode_refused",
                            refusal,
                            message:
                              "Conversation permissions exceed what was reviewed. Please review and confirm.",
                          })
                        : Effect.fail<DispatchFailure>({
                            kind: "failed",
                            message:
                              err instanceof Error
                                ? err.message
                                : "Could not send follow-up prompt.",
                          }),
                    ),
                  ),
                );
              const link = threadLinkForResult(sourceThreadId, freshSourceShell.title);
              return {
                targetThreadId: sourceThreadId,
                targetProjectId: freshSourceShell.projectId,
                targetRunId: sent.run.id,
                delivery: sent.delivery,
                ...(link ? { link } : {}),
              };
            }

            // launch_thread OR hard-stale send_to_thread fallbackLaunch
            const targetProjectId =
              spec.kind === "launch_thread"
                ? spec.projectId
                : freshView.staleness.fallbackProjectId!;
            const defaults = yield* resolveDefaultLaunchConfig(targetProjectId);
            const modelSelection = input.launchOptions?.modelSelection ?? defaults.modelSelection;
            if (!modelSelection) {
              return yield* Effect.fail<DispatchFailure>({
                kind: "failed",
                message: "No model is configured to launch a new thread.",
              });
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
                  Effect.mapError((err): DispatchFailure => ({
                    kind: "failed",
                    message:
                      err instanceof Error ? err.message : "Could not resolve worktree workspace.",
                  })),
                );
            }

            const defaultTitle = spec.kind === "launch_thread" ? spec.title : row.label;
            const defaultMessage = spec.message;
            const finalTitle = input.editedTitle ?? defaultTitle;
            const finalMessage = input.editedMessage ?? defaultMessage;
            yield* assertClaimStillCurrent();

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
                Effect.mapError((err): DispatchFailure => ({
                  kind: "failed",
                  message: err instanceof Error ? err.message : "Could not launch the new thread.",
                })),
              );

            const link = threadLinkForResult(launched.threadId, finalTitle);
            return {
              targetThreadId: launched.threadId,
              targetProjectId,
              ...(isFallbackLaunch ? { fallbackLaunched: true } : {}),
              ...(link ? { link } : {}),
            };
          });

        const buildFallbackCompletedView = (
          completedRow: BottegaActionRow,
          result: BottegaActionExecutionResult,
        ): BottegaActionView => ({
          ...freshView,
          status: completedRow.status,
          result,
          errorMessage: null,
          executedAt: completedRow.executed_at ? IsoDateTime.make(completedRow.executed_at) : null,
          updatedAt: IsoDateTime.make(completedRow.updated_at),
        });

        // Reconciles against orchestration_v2_command_receipts whenever post-claim execution
        // is interrupted, defects, or fails ambiguously after a command may have committed.
        const tryReconcileAcceptedReceipt = Effect.fn("ActionService.reconcileAcceptedReceipt")(
          function* (finishedAt: string): Effect.fn.Return<
            | {
                readonly status: "reconciled";
                readonly completedView: BottegaActionView;
                readonly result: BottegaActionExecutionResult;
              }
            | {
                readonly status: "invalidated";
                readonly result: BottegaActionExecutionResult;
              }
            | { readonly status: "not_accepted" }
            | { readonly status: "indeterminate"; readonly message: string }
          > {
            if (spec.kind === "open_target") {
              return { status: "not_accepted" } as const;
            }
            const receiptExit = yield* Effect.exit(store.findCommandReceipt(commandId));
            if (Exit.isFailure(receiptExit)) {
              const cause = Cause.squash(receiptExit.cause);
              return {
                status: "indeterminate",
                message:
                  cause instanceof Error
                    ? cause.message
                    : "Could not verify command receipt; keeping action locked to prevent duplicate dispatch.",
              } as const;
            }
            const receipt = receiptExit.value;
            if (!receipt || receipt.status !== "accepted") {
              return { status: "not_accepted" } as const;
            }
            const environmentId = serverEnvironment
              ? yield* serverEnvironment.getEnvironmentId.pipe(
                  Effect.orElseSucceed(() => undefined),
                )
              : undefined;
            const targetThreadId = ThreadId.make(receipt.thread_id);
            const targetRunId = yield* store
              .findRunByUserMessageId(receipt.thread_id, messageId)
              .pipe(Effect.orElseSucceed(() => null));
            const link = environmentId
              ? formatThreadLink({ environmentId, threadId: targetThreadId })
              : undefined;
            const reconciledResult: BottegaActionExecutionResult = {
              targetThreadId,
              ...(freshView.resolvedTarget.projectId
                ? { targetProjectId: freshView.resolvedTarget.projectId }
                : {}),
              ...(targetRunId ? { targetRunId: RunId.make(targetRunId) } : {}),
              ...(isFallbackLaunch ? { fallbackLaunched: true } : {}),
              ...(link ? { link } : {}),
            };
            const completeExit = yield* Effect.exit(
              store.completeExecution({
                executionId: claim.executionId,
                actionId: input.actionId,
                resultJson: encodeJsonString(reconciledResult),
                keepIdle: false,
                now: finishedAt,
              }),
            );
            if (Exit.isFailure(completeExit)) {
              const cause = Cause.squash(completeExit.cause);
              return {
                status: "indeterminate",
                message:
                  cause instanceof Error
                    ? cause.message
                    : "Accepted command could not be recorded as completed; keeping action locked.",
              } as const;
            }
            const completedRow = completeExit.value;
            if (completedRow === null) {
              return {
                status: "invalidated",
                result: reconciledResult,
              } as const;
            }
            const resolvedView = yield* resolveActionView(completedRow).pipe(
              Effect.orElseSucceed(() => null),
            );
            const completedView =
              resolvedView ?? buildFallbackCompletedView(completedRow, reconciledResult);
            yield* publishUpsertIfCurrent(completedRow, completedView);
            return {
              status: "reconciled",
              completedView,
              result: reconciledResult,
            } as const;
          },
        );

        const exit = yield* Effect.exit(restore(runClaimedEffect));
        const finishedAt = DateTime.formatIso(yield* DateTime.now);

        if (Exit.isSuccess(exit)) {
          const result = exit.value;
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
          if (completedRow === null) {
            return yield* new BottegaActionError({
              code: "NOT_FOUND",
              message: `Action ${input.actionId} was invalidated while executing.`,
            });
          }
          const resolvedView = yield* resolveActionView(completedRow).pipe(
            Effect.orElseSucceed(() => null),
          );
          const completedView = resolvedView ?? buildFallbackCompletedView(completedRow, result);
          yield* publishUpsertIfCurrent(completedRow, completedView);
          return {
            action: completedView,
            result,
          };
        }

        const failureOption = Cause.findErrorOption(exit.cause);
        if (Option.isNone(failureOption)) {
          // Interruption or unexpected defect: reconcile against command receipts or release claim
          // only when receipt lookup conclusively shows the command was NOT accepted.
          const reconciled = yield* tryReconcileAcceptedReceipt(finishedAt);
          if (reconciled.status === "not_accepted") {
            const releasedRow = yield* store
              .releaseClaim({
                executionId: claim.executionId,
                actionId: input.actionId,
                restoreStatus: claim.previousStatus,
                now: finishedAt,
              })
              .pipe(Effect.orElseSucceed(() => null));
            if (releasedRow !== null) {
              const releasedView = yield* resolveActionView(releasedRow).pipe(
                Effect.orElseSucceed(() => null),
              );
              if (releasedView !== null) {
                yield* publishUpsertIfCurrent(releasedRow, releasedView);
              }
            }
          }
          if (Cause.hasInterruptsOnly(exit.cause)) {
            return yield* Effect.interrupt;
          }
          return yield* Effect.die(Cause.squash(exit.cause));
        }

        const dispatchFailure = failureOption.value;
        if (dispatchFailure.kind === "invalidated") {
          return yield* new BottegaActionError({
            code: "NOT_FOUND",
            message: dispatchFailure.message,
          });
        }
        if (dispatchFailure.kind === "dispatch_mode_refused") {
          const releasedRow = yield* store
            .releaseClaim({
              executionId: claim.executionId,
              actionId: input.actionId,
              restoreStatus: claim.previousStatus,
              now: finishedAt,
            })
            .pipe(Effect.mapError(storageFailure));
          if (releasedRow === null) {
            return yield* new BottegaActionError({
              code: "NOT_FOUND",
              message: `Action ${input.actionId} was invalidated while executing.`,
            });
          }
          const baseView = yield* resolveActionView(releasedRow);
          const effectiveMode =
            baseView.targetRuntimeMode === null ||
            isRuntimeModeAbove(dispatchFailure.refusal.runtimeMode, baseView.targetRuntimeMode)
              ? dispatchFailure.refusal.runtimeMode
              : baseView.targetRuntimeMode;
          const escalatedView: BottegaActionView = {
            ...baseView,
            targetRuntimeMode: effectiveMode,
            requiresPreview: true,
          };
          yield* publishUpsertIfCurrent(releasedRow, escalatedView);
          return yield* new BottegaActionError({
            code: "PREVIEW_REQUIRED",
            message: dispatchFailure.message,
            action: escalatedView,
          });
        }

        // Before marking a typed failure as `failed`, check if the underlying orchestration
        // command was already accepted (preventing duplicate sends after a post-commit failure).
        const reconciled = yield* tryReconcileAcceptedReceipt(finishedAt);
        if (reconciled.status === "reconciled") {
          return {
            action: reconciled.completedView,
            result: reconciled.result,
          };
        }
        if (reconciled.status === "invalidated") {
          return yield* new BottegaActionError({
            code: "NOT_FOUND",
            message: `Action ${input.actionId} was invalidated while executing.`,
          });
        }
        if (reconciled.status === "indeterminate") {
          return yield* new BottegaActionError({
            code: "INTERNAL_ERROR",
            message: reconciled.message,
          });
        }

        const failedRow = yield* store
          .failExecution({
            executionId: claim.executionId,
            actionId: input.actionId,
            errorMessage: dispatchFailure.message,
            now: finishedAt,
          })
          .pipe(Effect.mapError(storageFailure));
        if (failedRow === null) {
          return yield* new BottegaActionError({
            code: "NOT_FOUND",
            message: `Action ${input.actionId} was invalidated while executing.`,
          });
        }
        const failedView = yield* resolveActionView(failedRow);
        yield* publishUpsertIfCurrent(failedRow, failedView);
        return yield* new BottegaActionError({
          code: "TARGET_UNAVAILABLE",
          message: dispatchFailure.message,
          action: failedView,
        });
      }).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            const nextCount = (activeActionCount.get(input.actionId) ?? 1) - 1;
            if (nextCount <= 0) {
              activeActionCount.delete(input.actionId);
            } else {
              activeActionCount.set(input.actionId, nextCount);
            }
          }),
        ),
      ),
    );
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

        // Schedule targeted refreshes when any action in this scope reaches its `expiresAt`.
        const outQueue = yield* Queue.unbounded<BottegaActionStreamEvent>();
        const expirations = new Map<string, number>();
        const trackExpiry = (action: BottegaActionView, nowMs: number) => {
          if (action.expiresAt === null || action.staleness.reason === "expired") {
            expirations.delete(action.actionId);
            return;
          }
          const ms = Date.parse(action.expiresAt);
          // Exclude already-elapsed deadlines regardless of displayed staleness reason
          // (e.g. `thread_deleted`) so expired hard-stale cards never cause a tight reschedule loop.
          if (Number.isNaN(ms) || ms <= nowMs) {
            expirations.delete(action.actionId);
            return;
          }
          expirations.set(action.actionId, ms);
        };
        const initialNowMs = DateTime.toEpochMillis(yield* DateTime.now);
        for (const action of initial) {
          trackExpiry(action, initialNowMs);
        }

        const viewMatchesScope = (view: BottegaActionView): boolean =>
          (input.threadId !== undefined && view.sourceThreadId === input.threadId) ||
          (input.artifactId !== undefined && view.artifactId === input.artifactId);

        const timerFiberRef = yield* Ref.make<Fiber.Fiber<void, never> | null>(null);
        let timerGeneration = 0;

        const rescheduleExpiry: Effect.Effect<void, never, Scope.Scope> = Effect.gen(function* () {
          timerGeneration += 1;
          const myGeneration = timerGeneration;
          const prev = yield* Ref.getAndSet(timerFiberRef, null);
          if (prev !== null) {
            yield* Fiber.interrupt(prev).pipe(Effect.ignore);
          }
          if (expirations.size === 0) return;
          let nextId: string | null = null;
          let nextMs = Number.POSITIVE_INFINITY;
          for (const [id, ms] of expirations) {
            if (ms < nextMs) {
              nextMs = ms;
              nextId = id;
            }
          }
          if (nextId === null || !Number.isFinite(nextMs)) return;
          const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
          const delayMs = Math.max(0, nextMs - nowMs + 5);
          const targetActionId = nextId;
          const waitUntilDue =
            delayMs > 0
              ? Effect.interruptible(Effect.sleep(Duration.millis(delayMs)))
              : Effect.void;
          const fiber = yield* waitUntilDue.pipe(
            Effect.andThen(
              // Once due, complete emitting expiry updates atomically so an unrelated upsert
              // rescheduling the timer cannot drop a due card mid-refresh.
              Effect.uninterruptible(
                Effect.gen(function* () {
                  const currentNowMs = DateTime.toEpochMillis(yield* DateTime.now);
                  const dueIds: Array<string> = [];
                  for (const [id, ms] of expirations) {
                    if (ms <= currentNowMs) {
                      dueIds.push(id);
                    }
                  }
                  if (dueIds.length === 0) {
                    dueIds.push(targetActionId);
                  }
                  for (const dueId of dueIds) {
                    const freshRow = yield* store
                      .getById(dueId)
                      .pipe(Effect.orElseSucceed(() => null));
                    if (freshRow && freshRow.invalidated_at === null) {
                      const view = yield* resolveActionView(freshRow).pipe(
                        Effect.orElseSucceed(() => null),
                      );
                      if (view !== null) {
                        expirations.delete(dueId);
                        if (viewMatchesScope(view)) {
                          trackExpiry(view, currentNowMs);
                          yield* Queue.offer(outQueue, { kind: "upsert", action: view });
                        } else {
                          yield* Queue.offer(outQueue, { kind: "removed", actionIds: [dueId] });
                        }
                      } else {
                        expirations.delete(dueId);
                      }
                    } else {
                      expirations.delete(dueId);
                      yield* Queue.offer(outQueue, { kind: "removed", actionIds: [dueId] });
                    }
                  }
                }),
              ),
            ),
            Effect.andThen(
              Effect.gen(function* () {
                // Clear our own fiber reference before rescheduling so we never self-interrupt.
                if (timerGeneration === myGeneration) {
                  yield* Ref.set(timerFiberRef, null);
                  yield* rescheduleExpiry;
                }
              }),
            ),
            Effect.ignore,
            Effect.forkScoped,
          );
          if (timerGeneration === myGeneration) {
            yield* Ref.set(timerFiberRef, fiber);
          } else {
            yield* Fiber.interrupt(fiber).pipe(Effect.ignore);
          }
        });

        yield* rescheduleExpiry;
        yield* Queue.offer(outQueue, { kind: "snapshot", actions: initial });

        yield* Stream.fromSubscription(subscription).pipe(
          Stream.filter(matchesScope),
          Stream.runForEach((event) =>
            Effect.gen(function* () {
              if (event.kind === "upsert") {
                const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
                trackExpiry(event.action, nowMs);
                yield* rescheduleExpiry;
                yield* Queue.offer(outQueue, { kind: "upsert", action: event.action });
              } else {
                for (const id of event.actionIds) {
                  expirations.delete(id);
                }
                yield* rescheduleExpiry;
                yield* Queue.offer(outQueue, { kind: "removed", actionIds: event.actionIds });
              }
            }),
          ),
          Effect.ignore,
          Effect.forkScoped,
        );

        return Stream.fromQueue(outQueue);
      }),
    );

  return ActionService.of({
    registerActions,
    listForScope,
    execute,
    subscribe,
  });
});

export const layer = Layer.effect(ActionService, makeActionService);
