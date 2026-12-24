/**
 * [INPUT]: Visible built-in skills, draft references, and client attachment capabilities.
 * [OUTPUT]: Localized slash actions, ordered command groups, and category filtering.
 * [POS]: Shares slash menu content between the web and native composers.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_COMPOSER_SKILLS,
  type BottegaComposerSkillId,
} from "@t3tools/contracts/composerContext";
import type { ServerProvider } from "@t3tools/contracts/server";
import { isComposerSkillVisible } from "@t3tools/shared/bottegaFeatures";
import {
  appIdFromComposerAppEditContextId,
  collectComposerContextReferences,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { msg, type M, type Msg } from "gt-i18n";

export const composerCreationCommands = {
  "create-app": { command: "app", label: msg({ context: "composer creation menu" })`App` },
  "design-options": { command: "design", label: msg("Design") },
  "open-artifact-create-slides": { command: "slides", label: msg("Slides") },
  "open-artifact-create-docs": { command: "doc", label: msg("Document") },
  "open-artifact-create-whiteboard": { command: "whiteboard", label: msg("Whiteboard") },
  "open-artifact-create-sheets": { command: "sheet", label: msg("Spreadsheet") },
  "open-artifact-create-data": { command: "data", label: msg("Data report") },
  "open-artifact-create-design-system": { command: "design-system", label: msg("Design system") },
  "open-artifact-create-motion": {
    command: "motion",
    label: msg({ context: "animated artifact type" })`Motion`,
  },
  "use-base": { command: "base", label: msg("Base record") },
  "ui-review": { command: "review-ui", label: msg("UI review") },
} satisfies Record<BottegaComposerSkillId, { command: string; label: string | Msg }>;

type ComposerSlashAction =
  | { readonly kind: "attach" }
  | { readonly kind: "sketch" }
  | { readonly kind: "create"; readonly skillId: BottegaComposerSkillId };

export interface ComposerSlashActionItem {
  readonly id: string;
  readonly type: "bottega-action";
  readonly command: string;
  readonly label: string;
  readonly description: string;
  readonly action: ComposerSlashAction;
}

function slashActionItem(
  command: string,
  description: string,
  action: ComposerSlashAction,
): ComposerSlashActionItem {
  return {
    id: `bottega-action:${command}`,
    type: "bottega-action",
    command,
    description,
    action,
    label: `/${command}`,
  };
}

export function buildComposerSlashActions(
  draft: { prompt: string; canAttach: boolean; canSketch: boolean; canCreate: boolean },
  resolve: M,
): ComposerSlashActionItem[] {
  const actions: ComposerSlashActionItem[] = [];
  if (draft.canAttach) {
    actions.push(slashActionItem("attach", resolve(msg("Attach files")), { kind: "attach" }));
  }
  if (draft.canSketch) {
    actions.push(slashActionItem("sketch", resolve(msg("Open sketch board")), { kind: "sketch" }));
  }
  if (draft.canCreate) {
    const selected = new Set(
      collectComposerContextReferences(draft.prompt)
        .filter(({ kind }) => kind === "bottega-skill")
        .map(({ contextId }) =>
          appIdFromComposerAppEditContextId(contextId)
            ? toKindScopedComposerContextId("bottega-skill", "create-app")
            : contextId,
        ),
    );
    for (const skillId of BOTTEGA_COMPOSER_SKILLS) {
      if (!isComposerSkillVisible(skillId)) continue;
      if (selected.has(toKindScopedComposerContextId("bottega-skill", skillId))) continue;
      const { command, label } = composerCreationCommands[skillId];
      actions.push(slashActionItem(command, resolve(label), { kind: "create", skillId }));
    }
  }
  return actions;
}

const groupLabels = {
  add: msg("Add"),
  create: msg("Create"),
  conversation: msg("Conversation"),
  provider: msg("Provider commands"),
  skills: msg("Skills"),
};

const groupOrder = ["add", "create", "conversation", "provider", "skills"] as const;
export type ComposerSlashGroupId = (typeof groupOrder)[number];

export function composerSlashProviderName(
  provider: Pick<ServerProvider, "driver" | "displayName"> | null,
): string | undefined {
  if (
    provider?.driver === "claudeAgent" &&
    (!provider.displayName || provider.displayName === "Claude")
  ) {
    return "Claude Code";
  }
  return provider?.displayName;
}

export function composerSlashGroupLabel(
  group: ComposerSlashGroupId,
  providerName: string | undefined,
  resolve: (message: string) => string,
): string {
  return group === "provider" && providerName ? providerName : resolve(groupLabels[group]);
}

type SlashItem =
  | ComposerSlashActionItem
  | { readonly type: "slash-command" | "provider-slash-command" | "skill" };

function isSlashItem(item: { readonly type: string }): item is SlashItem {
  return (
    item.type === "bottega-action" ||
    item.type === "slash-command" ||
    item.type === "provider-slash-command" ||
    item.type === "skill"
  );
}

function groupComposerSlashItems<Item extends { readonly type: string }>(items: readonly Item[]) {
  const groups: Record<ComposerSlashGroupId, Item[]> = {
    add: [],
    create: [],
    conversation: [],
    provider: [],
    skills: [],
  };
  for (const item of items) {
    if (!isSlashItem(item)) continue;
    switch (item.type) {
      case "bottega-action":
        groups[item.action.kind === "create" ? "create" : "add"].push(item);
        break;
      case "slash-command":
        groups.conversation.push(item);
        break;
      case "provider-slash-command":
        groups.provider.push(item);
        break;
      case "skill":
        groups.skills.push(item);
        break;
    }
  }
  return groupOrder.flatMap((id) => (groups[id].length > 0 ? [{ id, items: groups[id] }] : []));
}

export type ComposerSlashCategory = "all" | ComposerSlashGroupId;

/** Narrows the slash menu to one category, falling back to all when a filter empties it. */
export function composerSlashMenuView<Item extends { readonly type: string }>(
  items: readonly Item[],
  requested: ComposerSlashCategory,
) {
  const groups = groupComposerSlashItems(items);
  const category: ComposerSlashCategory = groups.some(({ id }) => id === requested)
    ? requested
    : "all";
  const shownGroups = category === "all" ? groups : groups.filter(({ id }) => id === category);
  return {
    category,
    groups,
    shownGroups,
    items: shownGroups.flatMap((group) => group.items),
  };
}

export function stepComposerSlashCategory(
  groups: ReadonlyArray<{ readonly id: ComposerSlashGroupId }>,
  current: ComposerSlashCategory,
  step: 1 | -1,
): ComposerSlashCategory {
  const categories: ComposerSlashCategory[] = ["all", ...groups.map(({ id }) => id)];
  const index = Math.max(0, categories.indexOf(current));
  return categories[(index + step + categories.length) % categories.length] ?? "all";
}

export type ComposerSlashMenuView<Item extends { readonly type: string }> = ReturnType<
  typeof composerSlashMenuView<Item>
>;
