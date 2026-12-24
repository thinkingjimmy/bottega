/**
 * [INPUT]: Accepted history, project scopes, selected artifact types, and shipped skills.
 * [OUTPUT]: Scoped skill instructions with the latest artifact selection on provider switches.
 * [POS]: Resolves built-in instructions at the provider boundary.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- A bounded file read prevents loading oversized skill bodies.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import type { MessageId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  BottegaSkillContextRecord,
  isBottegaSkillForProject,
  openArtifactTypeForComposerSkill,
  type ComposerContextId,
} from "@t3tools/contracts/composerContext";
import {
  isDeliveredProviderTurn,
  isCompactionCommandMessage,
  parseGoalCommand,
  type OrchestrationV2AppThread,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadProjection,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import {
  projectComposerContextForProvider,
  type ProjectedBottegaSkill,
} from "@t3tools/shared/composerContextReferences";
import { unsentManualContinuationSource } from "@t3tools/shared/orchestrationV2ManualContinuation";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import * as ServerConfig from "../config.ts";
import { ServerEnvironmentIdentity } from "../environment/ServerEnvironment.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
// bottega: On-demand design mode & style preset injection for design-options and Design System workspace authorization.
import {
  renderDesignSkillBody,
  renderSlidesDesignOptionsBody,
} from "../bottega/designSkillInjection.ts";
import { sanitizeDesignOptionsForThreadWorkspace } from "../bottega/designSystemAccess.ts";
import { resolveProjectDesignWorkspaceRoot } from "../bottega/projectDesignFile.ts";

const bodyLimit = 16 * 1024;
const storedSkill = Schema.decodeUnknownOption(Schema.fromJsonString(BottegaSkillContextRecord));

const serverEnvironmentId = Effect.serviceOption(ServerEnvironmentIdentity).pipe(
  Effect.flatMap(
    Option.match({
      onNone: () => Effect.undefined,
      onSome: (identity) => identity.getEnvironmentId,
    }),
  ),
);

export function supportsNativeGoalPrompt(driver: ProviderDriverKind, capability?: boolean) {
  return driver === "codex" || driver === "claudeAgent" || capability === true;
}

export function needsThreadForProjection(
  message: Pick<OrchestrationV2ConversationMessage, "context">,
): boolean {
  return (
    message.context?.records.some(
      (record) =>
        record.kind === "bottega-skill" &&
        (("target" in record && record.target !== undefined) ||
          ("skillId" in record && record.skillId === "design-options") ||
          ("designOptions" in record && record.designOptions?.designSystemId !== undefined)),
    ) ?? false
  );
}

const readUsedSkills = Effect.fn("ComposerSkills.readUsedSkills")(function* (
  sql: SqlClient.SqlClient,
  threadId: ThreadId,
  projectId: ProjectId,
  beforeRunOrdinal: number,
  accepted: ReadonlyArray<OrchestrationV2Run>,
  replayed: ReadonlyMap<RunId, MessageId>,
) {
  const rows = yield* sql<{ record: string; run_id: RunId; message_id: MessageId }>`
    SELECT context.value AS record, run.run_id, message.message_id
    FROM orchestration_v2_projection_messages AS message
    JOIN orchestration_v2_projection_runs AS run ON run.run_id = message.run_id
    JOIN json_each(message.payload_json, '$.context.records') AS context
    WHERE message.thread_id = ${threadId} AND message.role = 'user'
      AND run.ordinal < ${beforeRunOrdinal}
      AND json_extract(context.value, '$.kind') = 'bottega-skill'
    ORDER BY run.ordinal, message.updated_at, message.rowid, context.key
  `;
  if (rows.length === 0) return [];
  const byRun = Map.groupBy(rows, (row) => row.run_id);
  const byMessage = replayed.size > 0 ? Map.groupBy(rows, (row) => row.message_id) : undefined;
  const delivered = accepted.flatMap((run) => {
    const records = byRun.get(run.id) ?? [];
    const replay = replayed.get(run.id);
    if (replay === undefined) return records;
    return [
      ...(byMessage?.get(replay) ?? []),
      ...records.filter((row) => row.message_id !== run.userMessageId),
    ];
  });
  const environmentId = yield* serverEnvironmentId;
  const project = environmentId === undefined ? undefined : { environmentId, projectId };
  const used = new Map<string, { skill: BottegaSkillContextRecord; messageId: MessageId }>();
  let artifactSelectionMessageId: MessageId | undefined;
  for (const { record, message_id } of delivered) {
    const skill = storedSkill(record);
    if (Option.isNone(skill) || !isBottegaSkillForProject(skill.value, project)) continue;
    if (
      artifactSelectionMessageId !== message_id &&
      openArtifactTypeForComposerSkill(skill.value.skillId) !== undefined
    ) {
      for (const skillId of used.keys()) {
        if (openArtifactTypeForComposerSkill(skillId) !== undefined) used.delete(skillId);
      }
      artifactSelectionMessageId = message_id;
    }
    const previous = used.get(skill.value.skillId);
    if (previous?.messageId === message_id && previous.skill.target && !skill.value.target)
      continue;
    if (
      previous?.messageId === message_id &&
      previous.skill.designOptions &&
      !skill.value.designOptions
    )
      continue;
    used.set(skill.value.skillId, { skill: skill.value, messageId: message_id });
  }
  return [...used.values()].map(({ skill }) => skill);
});

export const readRestoredSkills = Effect.fn("ComposerSkills.readRestoredSkills")(function* (
  sql: SqlClient.SqlClient,
  current: OrchestrationV2Run,
  projectId: ProjectId,
  history: Pick<
    OrchestrationV2ThreadProjection,
    "runs" | "attempts" | "messages" | "providerTurns" | "providerThreads" | "providerSessions"
  >,
) {
  // ACP can publish a running provider turn before the prompt reaches the agent.
  const completedAttempts = new Set(
    history.providerTurns
      .filter((turn) => turn.status === "completed" && isDeliveredProviderTurn(turn))
      .map((turn) => turn.runAttemptId),
  );
  const completedRuns = new Set<RunId>();
  const completedStarts = new Set<RunId>();
  for (const attempt of history.attempts) {
    if (!completedAttempts.has(attempt.id)) continue;
    completedRuns.add(attempt.runId);
    if (attempt.reason !== "steering_restart") completedStarts.add(attempt.runId);
  }
  const sessions = new Map(history.providerSessions.map((session) => [session.id, session]));
  const goalThreads = new Set(
    history.providerThreads
      .filter((thread) =>
        supportsNativeGoalPrompt(
          thread.driver,
          thread.providerSessionId === null
            ? undefined
            : sessions.get(thread.providerSessionId)?.capabilities.turns.supportsNativeGoals,
        ),
      )
      .map((thread) => thread.id),
  );
  const messages = new Map(history.messages.map((message) => [message.id, message]));
  const replayed = new Map<RunId, MessageId>();
  const accepted = history.runs.filter((run) => {
    if (
      run.ordinal >= current.ordinal ||
      !completedRuns.has(run.id) ||
      run.status === "rolled_back" ||
      run.status === "cancelled"
    )
      return false;
    // Resume stores its completion on the new run even when the original message supplied the prompt.
    const source =
      run.manualContinuationOfRunId !== undefined && completedStarts.has(run.id)
        ? unsentManualContinuationSource(run, history)
        : undefined;
    const message = messages.get(source?.userMessageId ?? run.userMessageId);
    if (
      message &&
      (isCompactionCommandMessage(message) ||
        (run.providerThreadId !== null &&
          goalThreads.has(run.providerThreadId) &&
          parseGoalCommand(message)))
    )
      return false;
    if (source !== undefined) replayed.set(run.id, source.userMessageId);
    return true;
  });
  const previous = accepted.at(-1);
  if (previous === undefined || previous.providerInstanceId === current.providerInstanceId)
    return undefined;
  return yield* readUsedSkills(
    sql,
    current.threadId,
    projectId,
    current.ordinal,
    accepted,
    replayed,
  );
});

async function readBody(roots: ReadonlyArray<string>, skillId: string) {
  for (const root of roots) {
    const path = NodePath.join(root, skillId);
    const file = await NodeFSP.open(NodePath.join(path, "SKILL.md"), "r").catch(() => undefined);
    if (file === undefined) continue;
    try {
      const buffer = Buffer.alloc(bodyLimit + 1);
      const { bytesRead } = await file.read({ buffer, length: buffer.length });
      if (bytesRead > bodyLimit) return undefined;
      const body = buffer
        .toString("utf8", 0, bytesRead)
        .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
        .replace(/<!--\s*\[INPUT\][\s\S]*?-->/, "")
        .trim();
      return { path, body };
    } finally {
      await file.close();
    }
  }
}

export const projectMessage = Effect.fn("ComposerSkills.projectMessage")(function* (
  message: Pick<OrchestrationV2ConversationMessage, "text" | "context">,
  thread:
    | (Pick<OrchestrationV2AppThread, "projectId" | "worktreePath"> & {
        readonly id?: OrchestrationV2AppThread["id"] | undefined;
      })
    | undefined,
  restored: ReadonlyArray<BottegaSkillContextRecord> = [],
) {
  const records = message.context?.records ?? [];
  const hasEditTargets = [...records, ...restored].some(
    (record) =>
      record.kind === "bottega-skill" && "target" in record && record.target !== undefined,
  );
  const environmentId = thread && hasEditTargets ? yield* serverEnvironmentId : undefined;
  const scope =
    thread && environmentId !== undefined
      ? { environmentId, projectId: thread.projectId }
      : undefined;
  const current = new Map<string, BottegaSkillContextRecord>();
  for (const record of records) {
    if (
      record.kind !== "bottega-skill" ||
      !("skillId" in record) ||
      !isBottegaSkillForProject(record, scope)
    )
      continue;
    if (!record.target && current.get(record.skillId)?.target) continue;
    if (!record.designOptions && current.get(record.skillId)?.designOptions) continue;
    current.set(record.skillId, record);
  }
  const hasCurrentArtifactSelection = [...current.keys()].some(
    (skillId) => openArtifactTypeForComposerSkill(skillId) !== undefined,
  );
  const selected = new Map<string, BottegaSkillContextRecord>();
  for (const record of restored) {
    if (
      isBottegaSkillForProject(record, scope) &&
      (!hasCurrentArtifactSelection ||
        openArtifactTypeForComposerSkill(record.skillId) === undefined)
    ) {
      selected.set(record.skillId, record);
    }
  }
  for (const [skillId, record] of current) selected.set(skillId, record);
  if (selected.size === 0)
    return projectComposerContextForProvider({ text: message.text, records });

  const configOption = yield* Effect.serviceOption(ServerConfig.ServerConfig);
  const serverConfig = Option.getOrUndefined(configOption);
  const staticDir = serverConfig?.staticDir;
  const projectStore = Option.getOrUndefined(
    yield* Effect.serviceOption(ProjectStore.ProjectStoreV2),
  );
  const roots = [
    ...(staticDir === undefined ? [] : [NodePath.join(NodePath.dirname(staticDir), "skills")]),
    NodePath.join(import.meta.dirname, "skills"),
    NodePath.join(import.meta.dirname, "../../skills"),
  ];
  const bottegaSkills = new Map<ComposerContextId, ProjectedBottegaSkill>();
  for (const record of selected.values()) {
    const artifactType = openArtifactTypeForComposerSkill(record.skillId);
    const typeUrl =
      artifactType !== undefined && artifactType !== "design"
        ? `open-artifact://type/${artifactType}`
        : undefined;
    const contents = yield* Effect.tryPromise({
      try: () => readBody(roots, typeUrl ? "open-artifact-create" : record.skillId),
      catch: () => undefined,
    }).pipe(Effect.orElseSucceed(() => undefined));
    if (contents === undefined) {
      yield* Effect.logWarning("Built-in skill could not be read", { skillId: record.skillId });
      continue;
    }
    // bottega: Strip unauthorized Design Systems before injecting Design or Slides options.
    const verifiedDesignOptions = yield* sanitizeDesignOptionsForThreadWorkspace(
      record.designOptions,
      thread,
      projectStore,
      serverConfig,
    );
    let body = typeUrl ? contents.body.replaceAll("{{typeUrl}}", typeUrl) : contents.body;
    // bottega: Apply target artifact and Design System prefixes for Slides skills.
    if (record.skillId === "open-artifact-create-slides") {
      body = renderSlidesDesignOptionsBody(body, verifiedDesignOptions);
    }
    if (record.skillId === "design-options") {
      let workspaceRoot: string | undefined;
      if (thread) {
        const knownWorkspaces = Option.getOrUndefined(
          yield* Effect.serviceOption(KnownWorkspaces.KnownWorkspaces),
        );
        const git = Option.getOrUndefined(yield* Effect.serviceOption(GitVcsDriver.GitVcsDriver));
        workspaceRoot = yield* resolveProjectDesignWorkspaceRoot(
          { projectId: thread.projectId, worktreePath: thread.worktreePath },
          {
            projectStore,
            knownWorkspaces,
            listProjectWorktrees: git
              ? (cwd) =>
                  git
                    .listWorktreePaths(cwd)
                    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
              : undefined,
          },
        );
      }
      body = yield* Effect.tryPromise({
        try: () =>
          renderDesignSkillBody({
            body,
            skillDir: contents.path,
            designOptions: verifiedDesignOptions,
            workspaceRoot,
          }),
        catch: () => body,
      }).pipe(Effect.orElseSucceed(() => body));
    }
    if (record.target) {
      if (!thread) continue;
      const { appId } = record.target;
      const projects = yield* Effect.serviceOption(ProjectStore.ProjectStoreV2);
      const project = yield* Option.match(projects, {
        onNone: () => Effect.succeedNone,
        onSome: (store) =>
          store.get(thread.projectId).pipe(Effect.option, Effect.map(Option.flatten)),
      });
      const root = Option.getOrUndefined(project)?.workspaceRoot;
      if (!root) continue;
      body = `You are changing the existing App \`${appId}\` at \`${NodePath.join(root, ".bottega", "apps", appId)}\`.\n\n${body}`;
    }
    bottegaSkills.set(record.contextId, { ...contents, body, record });
  }
  return projectComposerContextForProvider({ text: message.text, records, bottegaSkills });
});
