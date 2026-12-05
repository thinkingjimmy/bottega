/**
 * [INPUT]: The mobile draft and caret, available providers, and local composer actions.
 * [OUTPUT]: Filtered composer suggestions and selection handlers.
 * [POS]: Connects the native popover to the editor, draft store, and host searches.
 * [PROTOCOL]: Update this header when making changes.
 */
import { threadPullRequestKeyOf } from "@t3tools/client-runtime/thread-pull-requests";
// bottega: Native slash actions and bare-@ browsing share the unified trigger menu runtime.
import { buildComposerSlashActions } from "@t3tools/client-runtime/bottega/composer-slash-menu";
import {
  browseComposerEnvironmentItems,
  browseComposerProjectItems,
  browseComposerThreadItems,
  isBtwSlashAliasQuery,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { recordMobileComposerTriggerMru } from "./slashMenu/composerTriggerMru";
import * as Dialog from "../../components/ui/Dialog";
import type {
  EnvironmentId,
  ProjectId,
  ScopedProjectRef,
  ServerProvider,
  ThreadId,
  ThreadPullRequestLink,
} from "@t3tools/contracts";
import {
  type ComposerEnvironmentCandidate,
  type ComposerProjectCandidate,
  matchComposerEnvironmentItems,
  matchComposerProjectItems,
  matchComposerThreadItems,
} from "@t3tools/client-runtime/composerThreadItems";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

const EMPTY_THREAD_SHELLS: ReadonlyArray<EnvironmentThreadShell> = [];
const EMPTY_ENVIRONMENTS: ReadonlyArray<ComposerEnvironmentCandidate> = [];
const EMPTY_PROJECTS: ReadonlyArray<ComposerProjectCandidate> = [];
const NO_LINKED_ENVIRONMENTS: ReadonlyMap<EnvironmentId, string> = new Map();
import { COMPOSER_CONTEXT_MAX_RECORDS } from "@t3tools/contracts";
import {
  bottegaComposerSkillLabels,
  formatComposerContextReference,
  isInsideMarkdownCode,
  threadContextRecord,
} from "@t3tools/shared/composerContextReferences";
import { environmentComposerContext, pullRequestComposerContext } from "../../lib/composerContext";
import { uuidv4 } from "../../lib/uuid";
import {
  getComposerDraftSnapshot,
  setComposerDraftContext,
  useComposerDraftSelection,
} from "../../state/use-composer-drafts";
import { USAGE_LIMITS_COMMAND } from "@t3tools/shared/usageLimits";
import {
  detectComposerTrigger,
  replaceTextRange,
  serializeComposerFileLink,
  type ComposerTrigger,
} from "@t3tools/shared/composerTrigger";
import { insertRankedSearchResult, normalizeSearchQuery } from "@t3tools/shared/searchRanking";
import {
  dedupeProviderSkillsByName,
  getProviderSkillsForSlashMenu,
  getProviderSlashCommandsForSlashMenu,
  isProviderSkillUserInvocable,
  resolveProviderSkillsForCwd,
  resolveProviderSlashCommandsForCwd,
} from "@t3tools/client-runtime/providerSkills";
import {
  formatComposerModelMention,
  rankComposerModelMentions,
} from "@t3tools/client-runtime/composer-model-mentions";
import { useAtomRefresh } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { msg, useGT, useMessages } from "gt-react-native";
import { useEffect, useState } from "react";

import type { ComposerEditorSelection } from "../../components/ComposerEditor";
import { providerWorkspaceSnapshotRefresh } from "../../state/provider-workspace-snapshot-refresh";
import {
  useComposerPathSearch,
  useComposerPullRequestSearch,
  useThreadSearch,
} from "../../state/queries";
import type { ModelOption } from "../../lib/modelOptions";
import { m, type MessageResolver } from "../../i18n/messages";
import type { ComposerCommandItem } from "./composerCommandItem";
import { scoreSkillReferenceQuery, scoreSlashSkillQuery } from "./composerSlashSkillSearch";
import { insertAppSkill } from "../apps/composerSkills";

const idleWorkspaceSnapshotRefreshAtom: Atom.Atom<unknown> = Atom.make<void>(undefined).pipe(
  Atom.withLabel("mobile:provider-workspace-snapshot-refresh:idle"),
);

function composerSelectionAtEnd(draftMessage: string): ComposerEditorSelection {
  return { start: draftMessage.length, end: draftMessage.length };
}

/**
 * A caret placed by an insertion (chips, pasted context) wins while the draft
 * still has the text it was placed in. Otherwise the composer's own caret is
 * clamped to the draft, and a caret from another owner starts at the end.
 */
export function detectComposerMenuTrigger(text: string, cursor: number) {
  const trigger = detectComposerTrigger(text, cursor);
  return trigger && !isInsideMarkdownCode(text, cursor) ? trigger : null;
}

export function resolveComposerMenuSelection(input: {
  readonly draftMessage: string;
  readonly ownerKey: string | null;
  readonly inserted: ComposerEditorSelection | null;
  readonly local: {
    readonly ownerKey: string | null;
    readonly start: number;
    readonly end: number;
  };
}): ComposerEditorSelection {
  if (input.inserted) return input.inserted;
  if (input.local.ownerKey !== input.ownerKey) return composerSelectionAtEnd(input.draftMessage);
  const length = input.draftMessage.length;
  return { start: Math.min(input.local.start, length), end: Math.min(input.local.end, length) };
}

const PULL_REQUEST_STATE_LABELS = {
  open: msg({ context: "pull request state" })`open`,
  closed: msg({ context: "pull request state" })`closed`,
  merged: msg({ context: "pull request state" })`merged`,
} as const;

export function buildComposerSlashCommandItems(
  input: {
    readonly query: string;
    readonly atMessageStart: boolean;
    readonly hasThread: boolean;
    readonly hasCompactableConversation?: boolean;
    readonly offersUsageLimits?: boolean;
    /** T3's `/clear` replaces the provider's, which would clear a session T3 still treats as live. */
    readonly offersFreshSession?: boolean;
    readonly offersSideChat?: boolean;
    readonly groupSideChatAliases?: boolean;
    readonly selectedProviderStatus: Pick<ServerProvider, "driver" | "slashCommands"> | null;
  },
  resolve: MessageResolver = m,
): ComposerCommandItem[] {
  const query = input.query.toLowerCase();
  const items: ComposerCommandItem[] = "model".includes(query)
    ? [
        {
          id: "cmd:model",
          type: "slash-command",
          command: "model",
          label: "/model",
          description: resolve(msg("Switch model")),
        },
      ]
    : [];

  // Providers expand commands only at the start of a message. T3 commands
  // change local state and do not have this restriction, except `/clear`.
  if (!input.atMessageStart) return items;
  if (input.offersSideChat) {
    for (const [command, description] of [
      ["side", resolve(msg("Ask a side question in a new side chat"))],
      ["btw", resolve(msg("Same as /side"))],
    ] as const) {
      // bottega: Android groups the /btw alias under /side in its command directory.
      if (input.groupSideChatAliases && command === "btw") continue;
      if (!command.includes(query) && !(input.groupSideChatAliases && isBtwSlashAliasQuery(query)))
        continue;
      items.push({
        id: `cmd:${command}`,
        type: "slash-command",
        command,
        label: `/${command}`,
        description,
      });
    }
  }
  if (input.offersFreshSession && "clear".includes(query)) {
    items.push({
      id: "cmd:clear",
      type: "slash-command",
      command: "clear",
      label: "/clear",
      description: resolve(msg("Start a fresh session")),
    });
  }
  for (const command of input.selectedProviderStatus?.slashCommands ?? []) {
    if (!command.name.toLowerCase().includes(query)) continue;
    if (command.name === "clear" && input.offersFreshSession) continue;
    if (command.name === "compact" && !input.hasCompactableConversation) continue;
    if (command.name === USAGE_LIMITS_COMMAND.name && input.offersUsageLimits && !input.hasThread) {
      continue;
    }
    if (
      !input.hasThread &&
      input.selectedProviderStatus?.driver === "codex" &&
      command.name === "feedback"
    ) {
      continue;
    }
    items.push({
      id: `pcmd:${command.name}`,
      type: "provider-slash-command",
      command,
      label: `/${command.name}`,
      description: command.description ?? "",
    });
  }
  return items;
}

export function buildComposerModelItems(
  modelOptions: ReadonlyArray<ModelOption>,
  query: string,
  providers: ReadonlyArray<ServerProvider>,
  browse = false,
): ComposerCommandItem[] {
  // The picker retains saved selections even when their provider is no longer usable.
  const readyProviderIds = new Set(
    providers
      .filter(
        (provider) =>
          provider.installed &&
          provider.status === "ready" &&
          provider.auth.status !== "unauthenticated" &&
          provider.availability !== "unavailable",
      )
      .map((provider) => provider.instanceId),
  );
  const readyVisibleOptions = modelOptions.filter(
    (option) =>
      readyProviderIds.has(option.selection.instanceId) &&
      !option.isUnavailable &&
      !option.isHidden &&
      !option.isLegacy,
  );
  // bottega: Bare `@` browses ready visible models so `@` → Models is populated before typing.
  const orderedOptions =
    browse && query.trim().length === 0
      ? [...readyVisibleOptions]
          .sort(
            (left, right) =>
              left.providerLabel.localeCompare(right.providerLabel) ||
              left.label.localeCompare(right.label),
          )
          .slice(0, 24)
      : rankComposerModelMentions(readyVisibleOptions, query, (option) => ({
          name: option.label,
          ...(option.subtitle ? { subProvider: option.subtitle } : {}),
          driverKind: option.providerDriver,
          providerDisplayName: option.providerLabel,
        }));
  return orderedOptions.map((option) => ({
    id: `model:${option.key}`,
    type: "model",
    option,
    label: option.label,
    description: option.subtitle
      ? `${option.providerLabel} · ${option.subtitle}`
      : option.providerLabel,
  }));
}

// bottega: Android also offers these skill references in its @ directory.
function buildComposerSkillItems(
  skills: ReadonlyArray<ServerProvider["skills"][number]>,
  query: string,
  browse: boolean,
): ComposerCommandItem[] {
  const enabledSkills = dedupeProviderSkillsByName(skills.filter(isProviderSkillUserInvocable));
  const normalizedQuery = normalizeSearchQuery(query, {
    trimLeadingPattern: /^\p{Sc}+/u,
  });

  if (!normalizedQuery) {
    return enabledSkills.slice(0, 20).map((skill) => ({
      id: `skill:${skill.name}`,
      type: "skill" as const,
      skill,
      label: skill.displayName ?? skill.name,
      description: skill.shortDescription ?? skill.description ?? "",
    }));
  }

  const ranked: Array<{
    item: (typeof enabledSkills)[number];
    score: number;
    tieBreaker: string;
  }> = [];
  for (const skill of enabledSkills) {
    const displayLabel = (skill.displayName ?? skill.name).toLowerCase();
    const directScore = browse ? scoreSlashSkillQuery(skill, normalizedQuery) : null;
    const score = directScore ?? scoreSkillReferenceQuery(skill, normalizedQuery);
    if (score !== null) {
      insertRankedSearchResult(
        ranked,
        {
          item: skill,
          score,
          tieBreaker: `${displayLabel}\u0000${skill.name}`,
        },
        20,
      );
    }
  }

  return ranked.map(({ item: skill }) => ({
    id: `skill:${skill.name}`,
    type: "skill" as const,
    skill,
    label: skill.displayName ?? skill.name,
    description: skill.shortDescription ?? skill.description ?? "",
  }));
}

export function resolveComposerCommandSelection(input: {
  readonly draftMessage: string;
  readonly trigger: Pick<ComposerTrigger, "rangeStart" | "rangeEnd">;
  readonly item: ComposerCommandItem;
}): { readonly text: string; readonly cursor: number } {
  const { draftMessage, trigger, item } = input;
  let replacement = "";
  if (item.type === "path") {
    replacement = `${serializeComposerFileLink(item.path)} `;
  } else if (item.type === "skill") {
    replacement = `$${item.skill.name} `;
  } else if (item.type === "slash-command") {
    replacement = `/${item.command} `;
  } else if (item.type === "provider-slash-command") {
    replacement = `/${item.command.name} `;
  } else if (item.type === "model") {
    replacement = `${formatComposerModelMention(item.option.selection.instanceId, item.option.selection.model)} `;
  }
  return replaceTextRange(draftMessage, trigger.rangeStart, trigger.rangeEnd, replacement);
}

export function useComposerCommandMenu({
  draftMessage,
  ownerKey,
  environmentId,
  threadShells = EMPTY_THREAD_SHELLS,
  projects = EMPTY_PROJECTS,
  environments = EMPTY_ENVIRONMENTS,
  linkedEnvironments = NO_LINKED_ENVIRONMENTS,
  currentThreadId = null,
  projectCwd,
  pullRequestProjectId = null,
  pullRequestRepository = null,
  threadPullRequests,
  selectedProviderStatus,
  hasThread,
  hasCompactableConversation,
  offersUsageLimits = false,
  enabled = true,
  onChangeDraftMessage,
  onUsageLimits,
  onOpenModelPicker,
  modelOptions,
  modelProviders,
  onFreshSession,
  offersSideChat = false,
  slashActions,
}: {
  readonly draftMessage: string;
  readonly ownerKey: string | null;
  readonly environmentId: EnvironmentId | null;
  readonly threadShells?: ReadonlyArray<EnvironmentThreadShell>;
  readonly projects?: ReadonlyArray<ComposerProjectCandidate>;
  readonly environments?: ReadonlyArray<ComposerEnvironmentCandidate>;
  /** The machines `environmentId` links to, by name, whose threads the picker also offers. */
  readonly linkedEnvironments?: ReadonlyMap<EnvironmentId, string>;
  readonly currentThreadId?: ThreadId | null;
  readonly projectCwd: string | null;
  readonly pullRequestProjectId?: ProjectId | null;
  readonly pullRequestRepository?: string | null;
  readonly threadPullRequests?: ReadonlyArray<ThreadPullRequestLink>;
  readonly selectedProviderStatus: ServerProvider | null;
  readonly hasThread: boolean;
  readonly hasCompactableConversation: boolean;
  readonly offersUsageLimits?: boolean;
  readonly enabled?: boolean;
  readonly onChangeDraftMessage: (value: string) => void;
  readonly onUsageLimits?: () => void;
  /** `/model` opens this picker instead of inserting text. */
  readonly onOpenModelPicker: () => void;
  readonly modelOptions?: ReadonlyArray<ModelOption>;
  readonly modelProviders?: ReadonlyArray<ServerProvider>;
  /** Arms a fresh session for the next message; absent where `/clear` is unavailable. */
  readonly onFreshSession?: () => void;
  readonly offersSideChat?: boolean;
  readonly slashActions?: {
    readonly project: ScopedProjectRef;
    readonly canSketch: boolean;
  };
}) {
  const gt = useGT();
  const messages = useMessages();
  const [localSelection, setLocalSelection] = useState(() => ({
    ownerKey,
    ...composerSelectionAtEnd(draftMessage),
  }));
  // Thread mentions rank by recency as of when the composer mounted.
  const [now] = useState(() => Date.now());
  const insertedSelection = useComposerDraftSelection(ownerKey, draftMessage);
  const selection = resolveComposerMenuSelection({
    draftMessage,
    ownerKey,
    inserted: insertedSelection,
    local: localSelection,
  });
  const setSelection = (next: ComposerEditorSelection) =>
    setLocalSelection({ ownerKey, start: next.start, end: next.end });

  const skills = selectedProviderStatus
    ? resolveProviderSkillsForCwd(selectedProviderStatus, projectCwd)
    : [];
  const selectedProviderInstanceId = selectedProviderStatus?.instanceId;
  const refreshWorkspaceSnapshot = useAtomRefresh(
    environmentId && projectCwd && selectedProviderInstanceId
      ? providerWorkspaceSnapshotRefresh({
          environmentId,
          instanceId: selectedProviderInstanceId,
          cwd: projectCwd,
        })
      : idleWorkspaceSnapshotRefreshAtom,
  );
  // Every draft change rechecks a stale snapshot, including drafts written by
  // another surface (a prompt link) that never move the editor selection.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes the provider workspace snapshot atom whenever the draft text changes from any surface
  useEffect(() => {
    refreshWorkspaceSnapshot();
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Draft changes are the recheck signal.
    draftMessage,
    refreshWorkspaceSnapshot,
  ]);
  const onSelectionChange = (nextSelection: ComposerEditorSelection) => {
    setSelection(nextSelection);
  };

  const trigger = (() => {
    if (!enabled || selection.start !== selection.end) {
      return null;
    }
    return detectComposerMenuTrigger(draftMessage, selection.end);
  })();
  const pathSearch = useComposerPathSearch({
    environmentId,
    cwd: trigger?.kind === "path" ? projectCwd : null,
    query: trigger?.kind === "path" ? trigger.query : null,
  });
  // Mounts older settled threads matching the mention, here and on linked machines, which shells
  // may leave out.
  useThreadSearch(
    trigger?.kind === "path" && environmentId ? [environmentId, ...linkedEnvironments.keys()] : [],
    trigger?.kind === "path" ? trigger.query : "",
    { titlesOnly: true },
  );
  const pullRequestSearch = useComposerPullRequestSearch({
    environmentId,
    projectId: pullRequestProjectId,
    repository: pullRequestRepository,
    threadPullRequests,
    query: trigger?.kind === "pull-request" ? trigger.query : null,
  });

  const items = ((): ComposerCommandItem[] => {
    if (!trigger) return [];

    if (trigger.kind === "pull-request") {
      return pullRequestSearch.entries.map((entry) => ({
        id: `pr:${entry.projectId}:${threadPullRequestKeyOf(entry)}`,
        type: "pull-request",
        pullRequest: {
          number: entry.number,
          title: entry.title,
          url: entry.url,
          headBranch: entry.headBranch,
          baseBranch: entry.baseBranch,
          state: entry.state,
          isDraft: entry.isDraft,
        },
        label: `#${entry.number}`,
        description: `${entry.isDraft ? gt({ context: "pull request state" })`Draft` : messages(PULL_REQUEST_STATE_LABELS[entry.state])} · ${
          entry.repository.toLowerCase() === pullRequestRepository?.toLowerCase()
            ? ""
            : `${entry.repository} · `
        }${entry.title}`,
      }));
    }

    if (trigger.kind === "slash-command") {
      const q = trigger.query.toLowerCase();
      const visibleSkills = getProviderSkillsForSlashMenu(skills, true);
      const commandItems = buildComposerSlashCommandItems(
        {
          query: q,
          atMessageStart: trigger.rangeStart === 0,
          hasThread,
          hasCompactableConversation,
          offersUsageLimits,
          offersFreshSession: onFreshSession !== undefined,
          offersSideChat,
          groupSideChatAliases: !!slashActions,
          selectedProviderStatus: selectedProviderStatus
            ? {
                ...selectedProviderStatus,
                slashCommands: getProviderSlashCommandsForSlashMenu(
                  resolveProviderSlashCommandsForCwd(selectedProviderStatus, projectCwd),
                  visibleSkills,
                ),
              }
            : null,
        },
        messages,
      );

      // bottega: Android puts skills under @ and adds creation actions under /.
      if (slashActions) {
        const actionItems = buildComposerSlashActions(
          {
            prompt: draftMessage,
            canAttach: true,
            canSketch: slashActions.canSketch,
            canCreate: true,
          },
          messages,
        ).filter((item) => item.command.includes(q) || item.description.toLowerCase().includes(q));
        return [...actionItems, ...commandItems];
      }

      const skillItems = visibleSkills
        .flatMap((skill) => {
          const score = scoreSlashSkillQuery(skill, q);
          return score === null ? [] : [{ skill, score }];
        })
        .sort((left, right) => left.score - right.score)
        .map(({ skill }) => ({
          id: `skill:${skill.name}`,
          type: "skill" as const,
          skill,
          label: `skill:${skill.name}`,
          description: skill.shortDescription ?? skill.description ?? "",
        }));

      return [...commandItems, ...skillItems];
    }

    if (trigger.kind === "skill") {
      return buildComposerSkillItems(skills, trigger.query, !!slashActions);
    }

    if (trigger.kind === "path") {
      // bottega: Bare `@` populates browse lists for threads, skills, models, machines, and projects.
      const isBrowse = !!slashActions && trigger.query.trim().length === 0;
      const threadItems = environmentId
        ? isBrowse
          ? browseComposerThreadItems(
              {
                shells: threadShells,
                environmentId,
                linkedEnvironments,
                excludeThreadId: currentThreadId,
              },
              messages,
            )
          : matchComposerThreadItems(
              {
                shells: threadShells,
                environmentId,
                linkedEnvironments,
                excludeThreadId: currentThreadId,
                query: trigger.query,
                now,
              },
              messages,
            )
        : [];
      const environmentItems = environmentId
        ? isBrowse
          ? browseComposerEnvironmentItems(
              { environments, linkedEnvironments, environmentId },
              messages,
            )
          : matchComposerEnvironmentItems(
              { environments, linkedEnvironments, environmentId, query: trigger.query },
              messages,
            )
        : [];
      const modelItems =
        modelOptions && modelProviders
          ? buildComposerModelItems(modelOptions, trigger.query, modelProviders, isBrowse)
          : [];
      const skillItems = slashActions ? buildComposerSkillItems(skills, trigger.query, true) : [];
      const projectItems = environmentId
        ? (isBrowse
            ? browseComposerProjectItems({ projects, environmentId })
            : matchComposerProjectItems({ projects, environmentId, query: trigger.query })
          ).map((item) => ({ ...item, kind: "directory" as const }))
        : [];
      return [
        ...threadItems,
        ...environmentItems,
        ...modelItems,
        ...skillItems,
        ...projectItems,
        ...pathSearch.entries.map((entry) => {
          const parts = entry.path.normalize("NFC").split("/");
          return {
            id: `path:${entry.path}`,
            type: "path" as const,
            path: entry.path,
            kind: entry.kind,
            label: parts[parts.length - 1] ?? entry.path,
            description: parts.length > 1 ? parts.slice(0, -1).join("/") : "",
          };
        }),
      ];
    }

    return [];
  })();

  // bottega: Project-scoped key for local `@` recents.
  const scopeKey =
    pullRequestProjectId ??
    slashActions?.project.projectId ??
    projectCwd ??
    environmentId ??
    "global";
  const recordMruForTrigger = (item: ComposerCommandItem) => {
    if (!slashActions || !trigger) return;
    if (trigger.kind === "slash-command") {
      recordMobileComposerTriggerMru("slash", scopeKey, item.id);
    } else if (trigger.kind === "path" || trigger.kind === "skill") {
      recordMobileComposerTriggerMru("mention", scopeKey, item.id);
    }
  };

  const onSelect = (
    item: ComposerCommandItem,
    onAttachmentAction?: (action: "attach" | "sketch") => void,
  ) => {
    if (!trigger) return;
    if (item.type === "environment") {
      if (!ownerKey || trigger.kind !== "path") return;
      const record = environmentComposerContext(item.environmentId, item.label);
      const existing = getComposerDraftSnapshot(ownerKey).context?.records ?? [];
      const alreadyAttached = existing.some((entry) => entry.contextId === record.contextId);
      if (!alreadyAttached && existing.length >= COMPOSER_CONTEXT_MAX_RECORDS) {
        Dialog.alert(
          gt`Too many context items`,
          gt`Remove some context from the draft and try again.`,
        );
        return;
      }
      const result = replaceTextRange(
        draftMessage,
        trigger.rangeStart,
        trigger.rangeEnd,
        `${formatComposerContextReference(record)} `,
      );
      onChangeDraftMessage(result.text);
      if (!alreadyAttached) {
        const draft = getComposerDraftSnapshot(ownerKey);
        setComposerDraftContext(ownerKey, {
          version: 1,
          records: [...(draft.context?.records ?? []), record],
        });
      }
      setSelection({ start: result.cursor, end: result.cursor });
      recordMruForTrigger(item);
      return;
    }
    if (item.type === "thread") {
      if (!ownerKey || trigger.kind !== "path") return;
      const shell = threadShells.find(
        (candidate) =>
          candidate.environmentId === item.thread.environmentId &&
          candidate.id === item.thread.threadId,
      );
      if (!shell) return;
      const record = threadContextRecord(item.thread, shell.title);
      const existing = getComposerDraftSnapshot(ownerKey).context?.records ?? [];
      const alreadyAttached = existing.some((entry) => entry.contextId === record.contextId);
      if (!alreadyAttached && existing.length >= COMPOSER_CONTEXT_MAX_RECORDS) {
        Dialog.alert(
          gt`Too many context items`,
          gt`Remove some context from the draft and try again.`,
        );
        return;
      }
      const result = replaceTextRange(
        draftMessage,
        trigger.rangeStart,
        trigger.rangeEnd,
        `${formatComposerContextReference(record)} `,
      );
      onChangeDraftMessage(result.text);
      if (!alreadyAttached) {
        const draft = getComposerDraftSnapshot(ownerKey);
        setComposerDraftContext(ownerKey, {
          version: 1,
          records: [...(draft.context?.records ?? []), record],
        });
      }
      setSelection({ start: result.cursor, end: result.cursor });
      recordMruForTrigger(item);
      return;
    }
    if (item.type === "pull-request") {
      if (
        !ownerKey ||
        trigger.kind !== "pull-request" ||
        !items.some((candidate) => candidate.id === item.id)
      )
        return;
      const record = pullRequestComposerContext(item.pullRequest, uuidv4());
      if (
        (getComposerDraftSnapshot(ownerKey).context?.records.length ?? 0) >=
        COMPOSER_CONTEXT_MAX_RECORDS
      ) {
        Dialog.alert(
          gt`Too many context items`,
          gt`Remove some context from the draft and try again.`,
        );
        return;
      }
      const result = replaceTextRange(
        draftMessage,
        trigger.rangeStart,
        trigger.rangeEnd,
        `${formatComposerContextReference(record)} `,
      );
      onChangeDraftMessage(result.text);
      const draft = getComposerDraftSnapshot(ownerKey);
      setComposerDraftContext(ownerKey, {
        version: 1,
        records: [...(draft.context?.records ?? []), record],
      });
      setSelection({ start: result.cursor, end: result.cursor });
      return;
    }

    const clearTriggerThen = (action: () => void) => {
      const cleared = replaceTextRange(draftMessage, trigger.rangeStart, trigger.rangeEnd, "");
      setSelection({ start: cleared.cursor, end: cleared.cursor });
      onChangeDraftMessage(cleared.text);
      action();
    };
    if (item.type === "bottega-action") {
      if (
        !slashActions ||
        !ownerKey ||
        trigger.kind !== "slash-command" ||
        getComposerDraftSnapshot(ownerKey).text !== draftMessage
      )
        return;
      const action = item.action;
      if (action.kind === "create") {
        insertAppSkill(
          ownerKey,
          action.skillId,
          messages(bottegaComposerSkillLabels[action.skillId]),
          {
            project: slashActions.project,
            selection: { start: trigger.rangeStart, end: trigger.rangeEnd },
          },
        );
        recordMruForTrigger(item);
      } else if (onAttachmentAction && (action.kind === "attach" || slashActions.canSketch)) {
        clearTriggerThen(() => onAttachmentAction(action.kind));
        recordMruForTrigger(item);
      }
      return;
    }
    if (item.type === "slash-command" && item.command === "model") {
      clearTriggerThen(onOpenModelPicker);
      recordMruForTrigger(item);
      return;
    }
    if (item.type === "slash-command" && item.command === "clear" && onFreshSession) {
      clearTriggerThen(onFreshSession);
      recordMruForTrigger(item);
      return;
    }
    if (
      item.type === "provider-slash-command" &&
      item.command.name === USAGE_LIMITS_COMMAND.name &&
      onUsageLimits
    ) {
      clearTriggerThen(onUsageLimits);
      recordMruForTrigger(item);
      return;
    }

    const result = resolveComposerCommandSelection({ draftMessage, trigger, item });
    setSelection({ start: result.cursor, end: result.cursor });
    onChangeDraftMessage(result.text);
    recordMruForTrigger(item);
  };

  return {
    selection,
    onSelectionChange,
    trigger,
    scopeKey,
    items,
    skills,
    isLoading:
      trigger?.kind === "pull-request" ? pullRequestSearch.isPending : pathSearch.isPending,
    error:
      trigger?.kind === "pull-request"
        ? pullRequestProjectId === null || pullRequestRepository === null
          ? gt`Pull requests are unavailable for this project.`
          : pullRequestSearch.error
        : null,
    onSelect,
  };
}
