/**
 * [INPUT]: The composer trigger, active provider, workspace search results, and available actions.
 * [OUTPUT]: Ranked slash commands, skills, models, and workspace mentions.
 * [POS]: Builds iOS composer suggestions and the Android command directory for the mobile editor.
 * [PROTOCOL]: Update this header when making changes.
 */
import { buildComposerSlashActions } from "@t3tools/client-runtime/bottega/composer-slash-menu";
import type { ThreadOpenLedger } from "@t3tools/client-runtime/state/thread-search";
import {
  browseComposerEnvironmentItems,
  browseComposerProjectItems,
  browseComposerThreadItems,
  isBtwSlashAliasQuery,
} from "@t3tools/client-runtime/bottega/composer-trigger-menu";
import { rankComposerModelMentions } from "@t3tools/client-runtime/composer-model-mentions";
import {
  type ComposerEnvironmentCandidate,
  type ComposerProjectCandidate,
  matchComposerEnvironmentItems,
  matchComposerProjectItems,
  matchComposerThreadItems,
} from "@t3tools/client-runtime/composerThreadItems";
import {
  dedupeProviderSkillsByName,
  dedupeSlashMenuItems,
  getProviderSkillsForSlashMenu,
  getProviderSlashCommandsForSlashMenu,
  isProviderSkillUserInvocable,
  providerSkillSearchText,
  resolveProviderSlashCommandsForCwd,
} from "@t3tools/client-runtime/providerSkills";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProjectEntry } from "@t3tools/contracts/project";
import type { ServerProvider, ServerProviderSkill } from "@t3tools/contracts/server";
import { isTriggerAtPromptStart, type ComposerTrigger } from "@t3tools/shared/composerTrigger";
import { foldSearchText } from "@t3tools/shared/path";
import { insertRankedSearchResult, normalizeSearchQuery } from "@t3tools/shared/searchRanking";
import { USAGE_LIMITS_COMMAND } from "@t3tools/shared/usageLimits";
import { mSource, msg } from "gt-react-native";

import type { MessageResolver } from "../../i18n/messages";
import type { ModelOption } from "../../lib/modelOptions";
import type { ComposerCommandItem } from "../threads/composerCommandItem";
import {
  scoreSkillReferenceQuery,
  scoreSlashSkillQuery,
} from "../threads/composerSlashSkillSearch";

export function buildComposerSlashCommandItems(
  input: {
    readonly query: string;
    readonly atMessageStart: boolean;
    readonly hasThread: boolean;
    readonly hasCompactableConversation?: boolean;
    readonly offersUsageLimits?: boolean;
    /** T3's `/clear` replaces the provider's, which would clear a session T3 still treats as live. */
    readonly offersFreshSession?: boolean;
    readonly offersFork?: boolean;
    readonly offersSideChat?: boolean;
    readonly offersSecret?: boolean;
    readonly groupSideChatAliases?: boolean;
    readonly selectedProviderStatus: Pick<ServerProvider, "driver" | "slashCommands"> | null;
  },
  resolve: MessageResolver = mSource,
): ComposerCommandItem[] {
  const query = foldSearchText(input.query);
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

  if (input.offersSecret && "secret".includes(query)) {
    items.push({
      id: "cmd:secret",
      type: "slash-command",
      command: "secret",
      label: "/secret",
      description: resolve(msg("Add a key or password, kept out of chat")),
    });
  }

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
  if (input.offersFork && "fork".includes(query)) {
    items.push({
      id: "cmd:fork",
      type: "slash-command",
      command: "fork",
      label: "/fork",
      description: resolve(msg("Fork from the last response")),
    });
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
    if (!foldSearchText(command.name).includes(query)) continue;
    if (command.name.toLowerCase() === "fork") continue;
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
          .map((candidate) => ({ candidate, searchText: undefined as string | undefined }))
      : rankComposerModelMentions(readyVisibleOptions, query, (option) => ({
          name: option.label,
          slug: option.slug,
          ...(option.subtitle ? { subProvider: option.subtitle } : {}),
          driverKind: option.providerDriver,
          providerDisplayName: option.providerLabel,
        }));
  return orderedOptions.map(({ candidate: option, searchText }) => ({
    id: `model:${option.key}`,
    type: "model",
    option,
    label: option.label,
    description: option.subtitle
      ? `${option.providerLabel} · ${option.subtitle}`
      : option.providerLabel,
    ...(searchText === undefined ? {} : { modelSearchText: searchText }),
  }));
}

// bottega: Android also offers these skill references in its @ directory.
function buildComposerSkillItems(
  skills: ReadonlyArray<ServerProvider["skills"][number]>,
  query: string,
  browse: boolean,
): ComposerCommandItem[] {
  const enabledSkills = dedupeProviderSkillsByName(skills.filter(isProviderSkillUserInvocable));
  const normalizedQuery = providerSkillSearchText(
    normalizeSearchQuery(query, {
      trimLeadingPattern: /^\p{Sc}+/u,
    }),
  );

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
    const displayLabel = providerSkillSearchText(skill.displayName ?? skill.name);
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

export function buildComposerMenuItems(
  {
    trigger,
    draftMessage,
    slashActions,
    skills,
    selectedProviderStatus,
    projectCwd,
    hasThread,
    hasCompactableConversation,
    offersUsageLimits,
    offersFreshSession,
    offersFork,
    offersSideChat,
    offersSecret,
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
    paths,
  }: {
    readonly trigger: ComposerTrigger;
    readonly draftMessage: string;
    readonly slashActions: { readonly canSketch: boolean } | undefined;
    readonly skills: ReadonlyArray<ServerProviderSkill>;
    readonly selectedProviderStatus: ServerProvider | null;
    readonly projectCwd: string | null;
    readonly hasThread: boolean;
    readonly hasCompactableConversation: boolean;
    readonly offersUsageLimits: boolean;
    readonly offersFreshSession: boolean;
    readonly offersFork?: boolean;
    readonly offersSideChat: boolean;
    readonly offersSecret?: boolean;
    readonly environmentId: EnvironmentId | null;
    readonly currentThreadId: ThreadId | null;
    readonly threadShells: ReadonlyArray<EnvironmentThreadShell>;
    readonly linkedEnvironments: ReadonlyMap<EnvironmentId, string>;
    readonly environments: ReadonlyArray<ComposerEnvironmentCandidate>;
    readonly projects: ReadonlyArray<ComposerProjectCandidate>;
    readonly modelOptions: ReadonlyArray<ModelOption> | undefined;
    readonly modelProviders: ReadonlyArray<ServerProvider> | undefined;
    readonly now: number;
    readonly threadOpens: ThreadOpenLedger;
    readonly paths: ReadonlyArray<ProjectEntry>;
  },
  messages: MessageResolver,
): ComposerCommandItem[] {
  if (trigger.kind === "slash-command") {
    const q = trigger.query.toLowerCase();
    const visibleSkills = getProviderSkillsForSlashMenu(skills, true);
    const commandItems = buildComposerSlashCommandItems(
      {
        query: q,
        atMessageStart: isTriggerAtPromptStart(draftMessage, trigger),
        hasThread,
        hasCompactableConversation,
        offersUsageLimits,
        offersFreshSession,
        ...(offersFork === undefined ? {} : { offersFork }),
        offersSideChat,
        ...(offersSecret === undefined ? {} : { offersSecret }),
        groupSideChatAliases: !!slashActions,
        selectedProviderStatus: selectedProviderStatus
          ? {
              ...selectedProviderStatus,
              slashCommands: getProviderSlashCommandsForSlashMenu(
                resolveProviderSlashCommandsForCwd(selectedProviderStatus, projectCwd),
                visibleSkills,
                selectedProviderStatus.driver,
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
      return dedupeSlashMenuItems([...actionItems, ...commandItems]);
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

    return dedupeSlashMenuItems([...commandItems, ...skillItems]);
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
              threadOpens,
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
      ...paths.map((entry) => {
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
}
