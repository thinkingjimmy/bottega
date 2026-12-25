/**
 * [INPUT]: The mobile draft and caret, available providers, and local composer actions.
 * [OUTPUT]: Filtered composer suggestions and selection handlers.
 * [POS]: Connects the native popover to the editor, draft store, and host searches.
 * [PROTOCOL]: Update this header when making changes.
 */
import { threadPullRequestKeyOf } from "@t3tools/client-runtime/thread-pull-requests";
// bottega: Keep platform-specific suggestion building and sheet search normalization outside the shared composer hook.
import { buildComposerMenuItems } from "../apps/composerMenuItems";
import {
  applyComposerSheetSearchOverride,
  resolveComposerSheetPathEntries,
} from "../apps/composer/composerTriggerSheetSearch.logic";
import { recordMobileComposerTriggerMru } from "./slashMenu/composerTriggerMru";
import {
  composerSearchQuery,
  type ComposerTriggerSnapshot,
  continueComposerTrigger,
  sameComposerTrigger,
  settleComposerSearch,
} from "@t3tools/client-runtime/composer-editor/trigger-continuation";
import * as Dialog from "../../components/ui/Dialog";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { ServerProvider } from "@t3tools/contracts/server";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import type {
  ComposerEnvironmentCandidate,
  ComposerProjectCandidate,
} from "@t3tools/client-runtime/composerThreadItems";
import type { ForkLatest } from "@t3tools/client-runtime/state/composer-dispatch";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

const EMPTY_THREAD_SHELLS: ReadonlyArray<EnvironmentThreadShell> = [];
const EMPTY_ENVIRONMENTS: ReadonlyArray<ComposerEnvironmentCandidate> = [];
const EMPTY_PROJECTS: ReadonlyArray<ComposerProjectCandidate> = [];
const NO_LINKED_ENVIRONMENTS: ReadonlyMap<EnvironmentId, string> = new Map();
import { COMPOSER_CONTEXT_MAX_RECORDS } from "@t3tools/contracts/composerContext";
import {
  bottegaComposerSkillLabels,
  formatComposerContextReference,
  isInsideMarkdownCode,
  threadContextRecord,
} from "@t3tools/shared/composerContextReferences";
import { pullRequestComposerContext } from "@t3tools/client-runtime/pull-request-agent-tasks";
import {
  assistantCitationDraftWithinLimit,
  environmentComposerContext,
} from "../../lib/composerContext";
import { uuidv4 } from "../../lib/uuid";
import {
  type ComposerDraftInsertion,
  getComposerDraftSnapshot,
  composerContextImportsAtom,
  setComposerContextImporting,
  setComposerDraftContext,
  useComposerDraftSelection,
} from "../../state/use-composer-drafts";
import { USAGE_LIMITS_COMMAND } from "@t3tools/shared/usageLimits";
import {
  detectComposerTrigger,
  isTriggerAtPromptStart,
  replaceTextRange,
  serializeComposerFileLink,
  type ComposerTrigger,
} from "@t3tools/shared/composerTrigger";
import {
  providerSkillHasFile,
  providerSkillInstructions,
  resolveProviderSkillsForCwd,
} from "@t3tools/client-runtime/providerSkills";
import { formatComposerModelMention } from "@t3tools/client-runtime/composer-model-mentions";
import { useAtomRefresh } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { msg, useGT, useMessages } from "gt-react-native";
import { useEffect, useState } from "react";

import type { ComposerEditorSelection } from "../../components/ComposerEditor";
import { providerWorkspaceSnapshotRefresh } from "../../state/provider-workspace-snapshot-refresh";
import {
  useComposerPathSearch,
  useComposerPullRequestSearch,
  useThreadSearch,
} from "../../state/queries";
import { threadOpens } from "../../state/threadOpens";
import type { ModelOption } from "../../lib/modelOptions";
import type { ComposerCommandItem } from "./composerCommandItem";
import { insertAppSkill } from "../apps/composerSkills";
import { awaitAtomResult, settleAsyncResult } from "@t3tools/client-runtime/state/runtime";
import * as Effect from "effect/Effect";
import { appAtomRegistry } from "../../state/atom-registry";
import { projectEnvironment } from "../../state/projects";
import { useStableCallback } from "../../lib/useStableCallback";
import { startComposerDraftOperation } from "../../state/composerDraftOperations";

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
export function detectComposerMenuTrigger(
  text: string,
  cursor: number,
  previous?: ComposerTriggerSnapshot | null,
) {
  const trigger =
    previous === undefined
      ? detectComposerTrigger(text, cursor)
      : continueComposerTrigger({ previous, text, cursor });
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
  onForkLatest,
  offersSideChat = false,
  slashActions,
  // bottega: Allow the expanded trigger sheet's search bar to filter commands and mentions without editing the draft.
  searchQueryOverride = null,
  onAddSecret,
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
  readonly onForkLatest?: ForkLatest | undefined;
  readonly offersSideChat?: boolean;
  readonly slashActions?: {
    readonly project: ScopedProjectRef;
    readonly canSketch: boolean;
  };
  // bottega: Optional query override while the expanded trigger sheet's own search bar is active.
  readonly searchQueryOverride?: string | null;
  /** `/secret` opens the add-secret sheet, which inserts where the command was typed. */
  readonly onAddSecret?: (target: ComposerDraftInsertion) => void;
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

  // Held only while an `@` search is open, so other typing never renders again to store it.
  const [previousMenu, setPreviousMenu] = useState<{
    readonly ownerKey: string | null;
    readonly selectionEnd: number;
    readonly snapshot: ComposerTriggerSnapshot;
  } | null>(null);
  const previous = previousMenu?.ownerKey === ownerKey ? previousMenu : null;
  // React Native reports `onChangeText` before `onSelectionChange`; move the caret with edits made
  // at it and hold it until selection catches up, so a typed space keeps `@` open.
  const triggerCursor = (() => {
    if (previous === null || selection.end !== previous.selectionEnd) return selection.end;
    const { text, cursor, trigger: active } = previous.snapshot;
    if (text === draftMessage) return cursor;
    return text !== null && active !== null && draftMessage.endsWith(text.slice(cursor))
      ? cursor + draftMessage.length - text.length
      : selection.end;
  })();
  const detectedTrigger =
    !enabled || selection.start !== selection.end
      ? null
      : detectComposerMenuTrigger(draftMessage, triggerCursor, previous?.snapshot ?? null);
  const trigger =
    previous !== null && sameComposerTrigger(previous.snapshot.trigger, detectedTrigger)
      ? previous.snapshot.trigger
      : detectedTrigger;
  if (trigger?.kind !== "path") {
    if (previousMenu !== null) setPreviousMenu(null);
  } else if (
    previous === null ||
    previous.selectionEnd !== selection.end ||
    previous.snapshot.text !== draftMessage ||
    previous.snapshot.cursor !== triggerCursor ||
    previous.snapshot.trigger !== trigger
  ) {
    setPreviousMenu({
      ownerKey,
      selectionEnd: selection.end,
      snapshot: { text: draftMessage, cursor: triggerCursor, trigger },
    });
  }
  // bottega: Drive server and local suggestion filtering from the expanded sheet's search bar when present.
  const effectiveTrigger = applyComposerSheetSearchOverride(trigger, searchQueryOverride);
  const pathQuery = effectiveTrigger?.kind === "path" ? composerSearchQuery(effectiveTrigger) : "";
  const pathSearch = useComposerPathSearch({
    environmentId,
    cwd: effectiveTrigger?.kind === "path" ? projectCwd : null,
    query: effectiveTrigger?.kind === "path" ? pathQuery : null,
  });
  // Mounts older settled threads matching the mention, here and on linked machines, which shells
  // may leave out.
  const threadSearch = useThreadSearch(
    effectiveTrigger?.kind === "path" && environmentId
      ? [environmentId, ...linkedEnvironments.keys()]
      : [],
    pathQuery,
    { titlesOnly: true },
  );
  const pullRequestSearch = useComposerPullRequestSearch({
    environmentId,
    projectId: pullRequestProjectId,
    repository: pullRequestRepository,
    threadPullRequests,
    query: trigger?.kind === "pull-request" ? trigger.query : null,
  });

  const results = ((): ComposerCommandItem[] => {
    if (!effectiveTrigger) return [];

    if (effectiveTrigger.kind === "pull-request") {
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

    // bottega: The native menu and Android directory build their suggestions in one place.
    return buildComposerMenuItems(
      {
        trigger:
          effectiveTrigger.kind === "path"
            ? { ...effectiveTrigger, query: pathQuery }
            : effectiveTrigger,
        draftMessage,
        slashActions,
        skills:
          effectiveTrigger && draftMessage[effectiveTrigger.rangeStart] === ":"
            ? skills.filter(providerSkillHasFile)
            : skills,
        selectedProviderStatus,
        projectCwd,
        hasThread,
        hasCompactableConversation,
        offersUsageLimits,
        offersFreshSession: onFreshSession !== undefined,
        offersFork: onForkLatest !== undefined,
        offersSideChat,
        offersSecret: onAddSecret !== undefined,
        environmentId,
        currentThreadId,
        threadShells,
        linkedEnvironments,
        environments,
        projects,
        modelOptions,
        modelProviders,
        now,
        threadOpens,
        // bottega: Withhold stale previous-query path entries while an edited sheet search is pending.
        paths: resolveComposerSheetPathEntries(pathSearch.entries, {
          hasSheetSearchOverride: searchQueryOverride !== null,
          isPending: pathSearch.isPending,
        }),
      },
      messages,
    );
  })();
  // bottega: Keep the expanded sheet search open when its search bar overrides the trigger query.
  const { items, trigger: settledTrigger } =
    searchQueryOverride !== null
      ? { items: results, trigger }
      : settleComposerSearch({
          trigger,
          results,
          // Found threads reach `threadShells` only by the time their search has settled.
          isPending:
            pathSearch.isPending ||
            threadSearch.isPending ||
            (threadSearch.query !== "" && !threadSearch.isSettled),
        });
  if (settledTrigger !== trigger) {
    setPreviousMenu(
      settledTrigger && {
        ownerKey,
        selectionEnd: selection.end,
        snapshot: { text: draftMessage, cursor: triggerCursor, trigger: settledTrigger },
      },
    );
  }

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

  const insertSkillText = useStableCallback(
    (input: {
      ownerKey: string;
      workspaceKey: string;
      prompt: string;
      trigger: ComposerTrigger;
      instructions: string | null;
    }) => {
      if (
        ownerKey !== input.ownerKey ||
        input.workspaceKey !== `${environmentId}:${projectCwd}` ||
        draftMessage !== input.prompt ||
        getComposerDraftSnapshot(input.ownerKey).text !== input.prompt ||
        selection.start !== input.trigger.rangeEnd ||
        selection.end !== input.trigger.rangeEnd
      )
        return;
      if (input.instructions === null) {
        Dialog.alert(
          gt`Couldn't insert skill instructions. Choose a complete, readable local skill file.`,
        );
        return;
      }
      const next = replaceTextRange(
        input.prompt,
        input.trigger.rangeStart,
        input.trigger.rangeEnd,
        `${input.instructions}\n`,
      );
      if (!assistantCitationDraftWithinLimit(next.text)) {
        Dialog.alert(
          gt`These skill instructions would make the message too long to send. Shorten the draft or choose a shorter skill.`,
        );
        return;
      }
      setSelection({ start: next.cursor, end: next.cursor });
      onChangeDraftMessage(next.text);
    },
  );

  const onSelect = (
    item: ComposerCommandItem,
    live?: ComposerDraftInsertion,
    onAttachmentAction?: (action: "attach" | "sketch") => void,
  ) => {
    if (!trigger) return;
    const text = live?.text ?? draftMessage;
    let active = trigger;
    if (live && text !== draftMessage) {
      // A native flush can move the caret to another command. Follow the original token only.
      const { rangeStart, rangeEnd } = trigger;
      const prefix = text.startsWith(draftMessage.slice(0, rangeEnd));
      const suffix = text.endsWith(draftMessage.slice(rangeStart));
      // Repeated text can leave two plausible copies. Don't run a command on a guess.
      if (prefix === suffix) return;
      const offset = prefix ? 0 : text.length - draftMessage.length;
      const end = rangeEnd + offset;
      const extended = /\S/u.test(text[end] ?? "") && text[end] !== draftMessage[rangeEnd];
      if (extended && live.end <= end) return;
      const mapped = detectComposerMenuTrigger(text, extended ? live.end : end, {
        text: null,
        cursor: end,
        trigger: { ...trigger, rangeStart: rangeStart + offset, rangeEnd: end },
      });
      if (!mapped || mapped.kind !== trigger.kind || mapped.rangeStart !== rangeStart + offset)
        return;
      active = mapped;
      if (
        (item.type === "provider-slash-command" ||
          (item.type === "slash-command" &&
            item.command !== "model" &&
            item.command !== "secret")) &&
        !isTriggerAtPromptStart(text, active)
      )
        return;
    }
    if (item.type === "skill" && text[active.rangeStart] === ":") {
      if (!environmentId || !projectCwd || !ownerKey) return;
      if (appAtomRegistry.get(composerContextImportsAtom)[ownerKey]) return;
      const operation = startComposerDraftOperation(ownerKey);
      const skillTrigger = active;
      setComposerContextImporting(ownerKey, true);
      void settleAsyncResult(() =>
        Effect.runPromiseExit(
          awaitAtomResult(
            appAtomRegistry,
            projectEnvironment.readFile({
              environmentId,
              input: { cwd: projectCwd, relativePath: item.skill.path },
            }),
            { refresh: true },
          ).pipe(Effect.timeout("15 seconds")),
          { signal: operation.signal },
        ),
      )
        .then((result) => {
          if (operation.signal.aborted) return;
          insertSkillText({
            ownerKey,
            workspaceKey: `${environmentId}:${projectCwd}`,
            prompt: text,
            trigger: skillTrigger,
            instructions:
              result._tag === "Success" ? providerSkillInstructions(result.value) : null,
          });
        })
        .finally(() => {
          operation.finish();
          setComposerContextImporting(ownerKey, false);
        });
      return;
    }
    if (item.type === "environment") {
      if (!ownerKey || active.kind !== "path") return;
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
        text,
        active.rangeStart,
        active.rangeEnd,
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
      if (!ownerKey || active.kind !== "path") return;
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
        text,
        active.rangeStart,
        active.rangeEnd,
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
        active.kind !== "pull-request" ||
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
        text,
        active.rangeStart,
        active.rangeEnd,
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

    const clearTrigger = () => {
      const cleared = replaceTextRange(text, active.rangeStart, active.rangeEnd, "");
      setSelection({ start: cleared.cursor, end: cleared.cursor });
      onChangeDraftMessage(cleared.text);
      return true;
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
        clearTrigger();
        onAttachmentAction(action.kind);
        recordMruForTrigger(item);
      }
      return;
    }
    if (item.type === "slash-command" && item.command === "model") {
      clearTrigger();
      onOpenModelPicker();
      recordMruForTrigger(item);
      return;
    }
    if (item.type === "slash-command" && item.command === "secret" && onAddSecret) {
      const cleared = replaceTextRange(text, active.rangeStart, active.rangeEnd, "");
      setSelection({ start: cleared.cursor, end: cleared.cursor });
      onChangeDraftMessage(cleared.text);
      onAddSecret({ text: cleared.text, start: cleared.cursor, end: cleared.cursor });
      return;
    }
    if (item.type === "slash-command" && item.command === "fork" && onForkLatest) {
      // Sending /fork refuses a draft with attachments or context; the menu matches it.
      void onForkLatest(() => {
        if (!ownerKey) return false;
        const draft = getComposerDraftSnapshot(ownerKey);
        return (
          draft.text === text &&
          draft.attachments.length === 0 &&
          draft.context === undefined &&
          clearTrigger()
        );
      });
      recordMruForTrigger(item);
      return;
    }
    if (item.type === "slash-command" && item.command === "clear" && onFreshSession) {
      clearTrigger();
      onFreshSession();
      recordMruForTrigger(item);
      return;
    }
    if (
      item.type === "provider-slash-command" &&
      item.command.name === USAGE_LIMITS_COMMAND.name &&
      onUsageLimits
    ) {
      clearTrigger();
      onUsageLimits();
      recordMruForTrigger(item);
      return;
    }

    const result = resolveComposerCommandSelection({ draftMessage: text, trigger: active, item });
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
