/**
 * [INPUT]: Effect Schema, shared base identifiers, model selection, and runtime mode schemas.
 * [OUTPUT]: Shared contracts, MCP tool constants, WS RPC payloads/results, live view shapes, and typed errors for Bottega In-Place Action Cards.
 * [POS]: Bottega Action Cards wire and domain contracts exported via packages/contracts/src/bottega.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import * as Schema from "effect/Schema";
import {
  IsoDateTime,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";
import { RuntimeMode } from "./providerPolicy.ts";

/** Built-in MCP tool name for registering in-place action cards. */
export const BOTTEGA_ACTION_TOOLS = {
  register: "bottega_register_actions",
} as const;

const BOTTEGA_ACTION_ID_PATTERN = /^act_[a-z0-9]{12,32}$/;

export const BottegaActionId = Schema.String.check(Schema.isPattern(BOTTEGA_ACTION_ID_PATTERN));
export type BottegaActionId = typeof BottegaActionId.Type;

// Match OpenArtifactId pattern from bottega.ts without introducing a circular import.
const ActionOpenArtifactId = Schema.String.check(Schema.isPattern(/^art_[0-9a-z]{10,40}$/));

export const BottegaActionKind = Schema.Literals([
  "open_target",
  "followup_prompt",
  "send_to_thread",
  "launch_thread",
]);
export type BottegaActionKind = typeof BottegaActionKind.Type;

export const BottegaActionSideEffect = Schema.Literals(["none", "workspace", "external"]);
export type BottegaActionSideEffect = typeof BottegaActionSideEffect.Type;

export const BottegaActionStatus = Schema.Literals(["idle", "executing", "done", "failed"]);
export type BottegaActionStatus = typeof BottegaActionStatus.Type;

export const BottegaActionSurface = Schema.Literals([
  "chat",
  "open_artifact_docs",
  "workspace_html_preview",
]);
export type BottegaActionSurface = typeof BottegaActionSurface.Type;

export const BottegaActionExecutionIntent = Schema.Literals(["direct", "preview_confirmed"]);
export type BottegaActionExecutionIntent = typeof BottegaActionExecutionIntent.Type;

export const BottegaOpenTargetSpec = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("thread"),
    threadId: ThreadId,
  }),
  Schema.Struct({
    type: Schema.Literal("open_artifact"),
    artifactId: ActionOpenArtifactId,
  }),
  Schema.Struct({
    type: Schema.Literal("base_table"),
    projectId: ProjectId,
    table: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  }),
]);
export type BottegaOpenTargetSpec = typeof BottegaOpenTargetSpec.Type;

/**
 * Agent-declared action spec. Notice `launch_thread` intentionally omits `runtimeMode` so an
 * agent can never request `full-access` (or elevate privileges) on a newly created thread.
 */
export const RegisteredActionSpec = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("open_target"),
    target: BottegaOpenTargetSpec,
  }),
  Schema.Struct({
    kind: Schema.Literal("followup_prompt"),
    prompt: TrimmedNonEmptyString.check(Schema.isMaxLength(4_000)),
    sideEffect: Schema.optionalKey(BottegaActionSideEffect),
  }),
  Schema.Struct({
    kind: Schema.Literal("send_to_thread"),
    threadId: ThreadId,
    message: TrimmedNonEmptyString.check(Schema.isMaxLength(8_000)),
    mode: Schema.optionalKey(Schema.Literals(["auto", "queue"])),
  }),
  Schema.Struct({
    kind: Schema.Literal("launch_thread"),
    projectId: ProjectId,
    title: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
    message: TrimmedNonEmptyString.check(Schema.isMaxLength(8_000)),
  }),
]);
export type RegisteredActionSpec = typeof RegisteredActionSpec.Type;

export const RegisterActionItemInput = Schema.Struct({
  key: TrimmedNonEmptyString.check(Schema.isMaxLength(40)),
  label: TrimmedNonEmptyString.check(Schema.isMaxLength(48)),
  action: RegisteredActionSpec,
});
export type RegisterActionItemInput = typeof RegisterActionItemInput.Type;

export const RegisterActionsInput = Schema.Struct({
  artifactId: Schema.optionalKey(ActionOpenArtifactId),
  expiresAt: Schema.optionalKey(IsoDateTime),
  actions: Schema.Array(RegisterActionItemInput).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(10),
  ),
});
export type RegisterActionsInput = typeof RegisterActionsInput.Type;

export const RegisteredActionReceipt = Schema.Struct({
  key: Schema.String,
  actionId: BottegaActionId,
  anchorUrl: Schema.String,
  markdown: Schema.String,
});
export type RegisteredActionReceipt = typeof RegisteredActionReceipt.Type;

export const RegisterActionsResult = Schema.Struct({
  registered: Schema.Array(RegisteredActionReceipt),
  instruction: Schema.String,
});
export type RegisterActionsResult = typeof RegisterActionsResult.Type;

export const BottegaActionStalenessReason = Schema.Literals([
  "thread_archived",
  "thread_deleted",
  "thread_not_found",
  "thread_not_sendable",
  "project_moved_out",
  "project_moving",
  "project_not_found",
  "artifact_missing",
  "expired",
]);
export type BottegaActionStalenessReason = typeof BottegaActionStalenessReason.Type;

export const BottegaActionStaleness = Schema.Struct({
  kind: Schema.Literals(["none", "soft", "hard"]),
  reason: Schema.optionalKey(BottegaActionStalenessReason),
  /** Original target project for a hard-stale `send_to_thread` when fallback launch is available. */
  fallbackProjectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
});
export type BottegaActionStaleness = typeof BottegaActionStaleness.Type;

export const BottegaActionResolvedTarget = Schema.Struct({
  projectId: Schema.NullOr(ProjectId),
  projectName: Schema.NullOr(Schema.String),
  threadId: Schema.optionalKey(Schema.NullOr(ThreadId)),
  threadTitle: Schema.optionalKey(Schema.NullOr(Schema.String)),
  artifactId: Schema.optionalKey(Schema.NullOr(ActionOpenArtifactId)),
  artifactTitle: Schema.optionalKey(Schema.NullOr(Schema.String)),
  tableName: Schema.optionalKey(Schema.NullOr(Schema.String)),
  workspaceBranch: Schema.optionalKey(Schema.NullOr(Schema.String)),
  isGitRepo: Schema.optionalKey(Schema.Boolean),
});
export type BottegaActionResolvedTarget = typeof BottegaActionResolvedTarget.Type;

export const BottegaActionContextUsage = Schema.Struct({
  usedTokens: NonNegativeInt,
  maxTokens: PositiveInt,
  percent: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
});
export type BottegaActionContextUsage = typeof BottegaActionContextUsage.Type;

export const BottegaActionExecutionResult = Schema.Struct({
  targetThreadId: Schema.optionalKey(ThreadId),
  targetRunId: Schema.optionalKey(RunId),
  targetProjectId: Schema.optionalKey(ProjectId),
  targetArtifactId: Schema.optionalKey(ActionOpenArtifactId),
  targetTableName: Schema.optionalKey(Schema.String),
  delivery: Schema.optionalKey(Schema.Literals(["started", "queued", "steered", "restarted"])),
  fallbackLaunched: Schema.optionalKey(Schema.Boolean),
  link: Schema.optionalKey(Schema.String),
});
export type BottegaActionExecutionResult = typeof BottegaActionExecutionResult.Type;

export const BottegaActionView = Schema.Struct({
  actionId: BottegaActionId,
  sourceThreadId: ThreadId,
  sourceRunId: Schema.String,
  sourceProjectId: ProjectId,
  artifactId: Schema.NullOr(ActionOpenArtifactId),
  declaredKey: Schema.String,
  kind: BottegaActionKind,
  label: Schema.String,
  payload: RegisteredActionSpec,
  payloadDigest: Schema.String,
  declaredSideFx: BottegaActionSideEffect,
  expiresAt: Schema.NullOr(IsoDateTime),
  status: BottegaActionStatus,
  result: Schema.NullOr(BottegaActionExecutionResult),
  errorMessage: Schema.NullOr(Schema.String),
  executedAt: Schema.NullOr(IsoDateTime),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  resolvedTarget: BottegaActionResolvedTarget,
  staleness: BottegaActionStaleness,
  targetRuntimeMode: Schema.NullOr(RuntimeMode),
  targetModelSelection: Schema.NullOr(ModelSelection),
  targetContextUsage: Schema.NullOr(BottegaActionContextUsage),
  requiresPreview: Schema.Boolean,
});
export type BottegaActionView = typeof BottegaActionView.Type;

export const BottegaActionScopeInput = Schema.Struct({
  threadId: Schema.optionalKey(ThreadId),
  artifactId: Schema.optionalKey(ActionOpenArtifactId),
}).check(
  Schema.makeFilter((input) => input.threadId !== undefined || input.artifactId !== undefined, {
    expected: "either threadId or artifactId must be provided",
  }),
);
export type BottegaActionScopeInput = typeof BottegaActionScopeInput.Type;

export const BottegaActionListResult = Schema.Struct({
  actions: Schema.Array(BottegaActionView),
});
export type BottegaActionListResult = typeof BottegaActionListResult.Type;

export const BottegaActionLaunchWorkspaceStrategy = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("root"),
    branch: Schema.optionalKey(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    type: Schema.Literal("worktree"),
    baseRef: Schema.optionalKey(TrimmedNonEmptyString),
    branch: Schema.optionalKey(TrimmedNonEmptyString),
  }),
]);
export type BottegaActionLaunchWorkspaceStrategy = typeof BottegaActionLaunchWorkspaceStrategy.Type;

export const BottegaActionLaunchOptions = Schema.Struct({
  modelSelection: Schema.optionalKey(ModelSelection),
  runtimeMode: Schema.optionalKey(RuntimeMode),
  workspaceStrategy: Schema.optionalKey(BottegaActionLaunchWorkspaceStrategy),
});
export type BottegaActionLaunchOptions = typeof BottegaActionLaunchOptions.Type;

export const BottegaActionExecuteInput = Schema.Struct({
  actionId: BottegaActionId,
  executionIntent: BottegaActionExecutionIntent,
  payloadDigest: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  clientRequestId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  surface: BottegaActionSurface,
  editedMessage: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(8_000))),
  editedTitle: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(120))),
  fallbackLaunch: Schema.optionalKey(Schema.Boolean),
  launchOptions: Schema.optionalKey(BottegaActionLaunchOptions),
  /** Effective target runtime mode reviewed by the human in H1; enforced under dispatch lock. */
  expectedTargetRuntimeMode: Schema.optionalKey(Schema.NullOr(RuntimeMode)),
});
export type BottegaActionExecuteInput = typeof BottegaActionExecuteInput.Type;

export const BottegaActionExecuteResponse = Schema.Struct({
  action: BottegaActionView,
  result: BottegaActionExecutionResult,
  idempotentReplay: Schema.optionalKey(Schema.Boolean),
});
export type BottegaActionExecuteResponse = typeof BottegaActionExecuteResponse.Type;

export const BottegaActionStreamEvent = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("snapshot"),
    actions: Schema.Array(BottegaActionView),
  }),
  Schema.Struct({
    kind: Schema.Literal("upsert"),
    action: BottegaActionView,
  }),
  Schema.Struct({
    kind: Schema.Literal("removed"),
    actionIds: Schema.Array(BottegaActionId),
  }),
]);
export type BottegaActionStreamEvent = typeof BottegaActionStreamEvent.Type;

export const BottegaActionErrorCode = Schema.Literals([
  "PREVIEW_REQUIRED",
  "NOT_FOUND",
  "FORBIDDEN",
  "INVALID_REQUEST",
  "PAYLOAD_DIGEST_MISMATCH",
  "ALREADY_EXECUTING",
  "ALREADY_DONE",
  "TARGET_UNAVAILABLE",
  "TARGET_FENCED",
  "INTERNAL_ERROR",
]);
export type BottegaActionErrorCode = typeof BottegaActionErrorCode.Type;

export class BottegaActionError extends Schema.TaggedError<BottegaActionError>()(
  "BottegaActionError",
  {
    code: BottegaActionErrorCode,
    message: Schema.String,
    /** Latest authoritative action view (e.g. returned with PREVIEW_REQUIRED to prevent TOCTOU). */
    action: Schema.optionalKey(BottegaActionView),
  },
) {}
