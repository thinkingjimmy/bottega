/**
 * [INPUT]: Composer trigger items across mention (@ / $) and slash (/) modes, plus local MRU history.
 * [OUTPUT]: Drill-down menu view model, empty-query mention browse helpers, category labels, and local MRU helpers.
 * [POS]: Shared dual-trigger drill-down composer menu model for web, desktop, and mobile clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";
import { mSource, msg, type M, type Msg } from "gt-i18n";

import { composerSlashGroupLabel, type ComposerSlashGroupId } from "./composerSlashMenu.ts";
import type {
  ComposerEnvironmentCandidate,
  ComposerEnvironmentItem,
  ComposerProjectCandidate,
  ComposerThreadCandidate,
  ComposerThreadItem,
} from "../composerThreadItems.ts";

const COMPOSER_MENTION_CATEGORIES = ["files", "threads", "skills", "models", "machines"] as const;

const COMPOSER_SLASH_CATEGORIES = ["create", "add", "conversation", "provider"] as const;

export type ComposerMentionCategoryId = (typeof COMPOSER_MENTION_CATEGORIES)[number];
export type ComposerSlashDrillCategoryId = (typeof COMPOSER_SLASH_CATEGORIES)[number];
export type ComposerTriggerCategoryId = ComposerMentionCategoryId | ComposerSlashDrillCategoryId;
export type ComposerTriggerMenuMode = "mention" | "slash";

export interface ComposerTriggerMenuItemLike {
  readonly id: string;
  readonly type: string;
  readonly action?: { readonly kind: string };
  readonly pathKind?: "file" | "directory";
  readonly kind?: "file" | "directory";
  readonly command?: string | { readonly name: string };
}

export type ComposerTriggerMenuEntry<Item extends ComposerTriggerMenuItemLike> =
  | { readonly kind: "item"; readonly id: string; readonly item: Item }
  | {
      readonly kind: "category";
      readonly id: string;
      readonly categoryId: ComposerTriggerCategoryId;
      readonly count: number;
    };

export interface ComposerTriggerCategoryGroup<Item extends ComposerTriggerMenuItemLike> {
  readonly id: ComposerTriggerCategoryId;
  readonly items: ReadonlyArray<Item>;
}

export interface ComposerTriggerMenuView<Item extends ComposerTriggerMenuItemLike> {
  readonly mode: ComposerTriggerMenuMode;
  readonly viewKind: "root" | "category" | "search";
  readonly drilledCategory: ComposerTriggerCategoryId | null;
  readonly lockedFromDollar: boolean;
  readonly groups: ReadonlyArray<ComposerTriggerCategoryGroup<Item>>;
  readonly recent: ReadonlyArray<Item>;
  readonly categories: ReadonlyArray<ComposerTriggerCategoryGroup<Item>>;
  readonly activeCategory: {
    readonly id: ComposerTriggerCategoryId;
    readonly items: ReadonlyArray<Item>;
    readonly fallbackAllCount: number;
  } | null;
  readonly searchGroups: ReadonlyArray<ComposerTriggerCategoryGroup<Item>>;
  readonly entries: ReadonlyArray<ComposerTriggerMenuEntry<Item>>;
}

export interface ComposerTriggerMruState {
  readonly atByScope: Readonly<Record<string, ReadonlyArray<string>>>;
  readonly slash: ReadonlyArray<string>;
}

export const EMPTY_COMPOSER_TRIGGER_MRU: ComposerTriggerMruState = {
  atByScope: {},
  slash: [],
};

const CATEGORY_ROW_PREFIX = "bottega-category:";

export function composerTriggerCategoryRowId(categoryId: ComposerTriggerCategoryId): string {
  return `${CATEGORY_ROW_PREFIX}${categoryId}`;
}

const MENTION_ONLY_CATEGORY_LABELS: Record<
  Exclude<ComposerTriggerCategoryId, ComposerSlashGroupId>,
  string | Msg
> = {
  files: msg("Files and folders"),
  threads: msg("Threads"),
  models: msg("Models"),
  machines: msg("Machines & projects"),
};

export function composerTriggerCategoryLabel(
  category: ComposerTriggerCategoryId,
  providerName: string | undefined,
  resolve: M = mSource,
): string {
  switch (category) {
    case "create":
    case "add":
    case "conversation":
    case "provider":
    case "skills":
      return composerSlashGroupLabel(category, providerName, resolve);
    default:
      return resolve(MENTION_ONLY_CATEGORY_LABELS[category]);
  }
}

const MENTION_KIND_LABELS = {
  file: msg({ context: "noun, composer mention item kind" })`File`,
  folder: msg({ context: "noun, composer mention item kind" })`Folder`,
  thread: msg({ context: "noun, composer mention item kind" })`Thread`,
  skill: msg({ context: "noun, composer mention item kind" })`Skill`,
  model: msg({ context: "noun, composer mention item kind" })`Model`,
  machine: msg({ context: "noun, composer mention item kind" })`Machine`,
  project: msg({ context: "noun, composer mention item kind" })`Project`,
  pullRequest: msg({ context: "noun, composer mention item kind" })`PR`,
} as const;

export function composerMentionItemKindLabel(
  item: ComposerTriggerMenuItemLike,
  resolve: M = mSource,
): string {
  if (item.type === "path") {
    if (item.id.startsWith("project:")) return resolve(MENTION_KIND_LABELS.project);
    const kind = item.pathKind ?? item.kind;
    return resolve(kind === "directory" ? MENTION_KIND_LABELS.folder : MENTION_KIND_LABELS.file);
  }
  if (item.type === "thread") return resolve(MENTION_KIND_LABELS.thread);
  if (item.type === "skill") return resolve(MENTION_KIND_LABELS.skill);
  if (item.type === "model") return resolve(MENTION_KIND_LABELS.model);
  if (item.type === "environment") return resolve(MENTION_KIND_LABELS.machine);
  if (item.type === "pull-request") return resolve(MENTION_KIND_LABELS.pullRequest);
  return "";
}

function classifyComposerTriggerItem(
  mode: ComposerTriggerMenuMode,
  item: ComposerTriggerMenuItemLike,
): ComposerTriggerCategoryId | null {
  if (mode === "mention") {
    switch (item.type) {
      case "path":
        return item.id.startsWith("project:") ? "machines" : "files";
      case "thread":
        return "threads";
      case "skill":
        return "skills";
      case "model":
        return "models";
      case "environment":
      case "pull-request":
        return "machines";
      default:
        return null;
    }
  }
  switch (item.type) {
    case "bottega-action":
      return item.action?.kind === "create" ? "create" : "add";
    case "slash-command":
      return "conversation";
    case "provider-slash-command":
      return "provider";
    default:
      return null;
  }
}

export function groupComposerTriggerItems<Item extends ComposerTriggerMenuItemLike>(
  mode: ComposerTriggerMenuMode,
  items: ReadonlyArray<Item>,
): ComposerTriggerCategoryGroup<Item>[] {
  const order: ReadonlyArray<ComposerTriggerCategoryId> =
    mode === "mention" ? COMPOSER_MENTION_CATEGORIES : COMPOSER_SLASH_CATEGORIES;
  const buckets = new Map<ComposerTriggerCategoryId, Item[]>(order.map((id) => [id, []]));
  for (const item of items) {
    const category = classifyComposerTriggerItem(mode, item);
    if (!category) continue;
    buckets.get(category)?.push(item);
  }
  return order.flatMap((id) => {
    const list = buckets.get(id) ?? [];
    return list.length > 0 ? [{ id, items: list }] : [];
  });
}

export function recordComposerTriggerMru(
  state: ComposerTriggerMruState,
  mode: ComposerTriggerMenuMode,
  scopeKey: string,
  itemId: string,
  maxEntries = 12,
): ComposerTriggerMruState {
  if (!itemId) return state;
  if (mode === "slash") {
    const next = [itemId, ...state.slash.filter((id) => id !== itemId)].slice(0, maxEntries);
    return { ...state, slash: next };
  }
  const existing = state.atByScope[scopeKey] ?? [];
  const next = [itemId, ...existing.filter((id) => id !== itemId)].slice(0, maxEntries);
  return {
    ...state,
    atByScope: {
      ...state.atByScope,
      [scopeKey]: next,
    },
  };
}

export function resolveComposerTriggerRecent<Item extends ComposerTriggerMenuItemLike>(input: {
  readonly mode: ComposerTriggerMenuMode;
  readonly items: ReadonlyArray<Item>;
  readonly mruIds: ReadonlyArray<string>;
  readonly fallbackIds: ReadonlyArray<string>;
  readonly maxCount?: number;
  readonly maxPerKind?: number;
}): Item[] {
  const maxCount = input.maxCount ?? 3;
  const maxPerKind = input.maxPerKind ?? 2;
  const byId = new Map(input.items.map((item) => [item.id, item]));
  const picked: Item[] = [];
  const seen = new Set<string>();
  const kindCounts = new Map<string, number>();

  for (const id of [...input.mruIds, ...input.fallbackIds]) {
    if (picked.length >= maxCount) break;
    if (seen.has(id)) continue;
    const item = byId.get(id);
    if (!item) continue;
    if (input.mode === "mention") {
      const kindKey =
        item.type === "path" && item.id.startsWith("project:") ? "project" : item.type;
      const count = kindCounts.get(kindKey) ?? 0;
      if (count >= maxPerKind) continue;
      kindCounts.set(kindKey, count + 1);
    }
    seen.add(id);
    picked.push(item);
  }
  return picked;
}

export function defaultSlashFallbackRecentIds(atMessageStart: boolean): ReadonlyArray<string> {
  return atMessageStart
    ? [
        "bottega-action:app",
        "bottega-action:doc",
        "slash:clear",
        "cmd:clear",
        "bottega-action:attach",
        "slash:model",
        "cmd:model",
      ]
    : [
        "bottega-action:app",
        "bottega-action:attach",
        "slash:model",
        "cmd:model",
        "bottega-action:doc",
      ];
}

export function defaultMentionFallbackRecentIds<Item extends ComposerTriggerMenuItemLike>(
  groups: ReadonlyArray<ComposerTriggerCategoryGroup<Item>>,
): string[] {
  const byCategory = new Map(groups.map((group) => [group.id, group.items]));
  const ids: string[] = [];
  for (const category of ["files", "threads", "skills"] as const) {
    const first = byCategory.get(category)?.[0];
    if (first) ids.push(first.id);
  }
  return ids;
}

export function isBtwSlashAliasQuery(query: string): boolean {
  const normalized = query.trim().toLowerCase().replace(/^\/+/, "");
  return normalized.length >= 2 && "btw".startsWith(normalized);
}

export function buildComposerTriggerMenuView<Item extends ComposerTriggerMenuItemLike>(input: {
  readonly mode: ComposerTriggerMenuMode;
  readonly query: string;
  readonly items: ReadonlyArray<Item>;
  readonly drilledCategory: ComposerTriggerCategoryId | null;
  readonly lockedFromDollar?: boolean;
  readonly mruIds: ReadonlyArray<string>;
  readonly fallbackRecentIds: ReadonlyArray<string>;
}): ComposerTriggerMenuView<Item> {
  const query = input.query.trim();
  const lockedFromDollar = input.lockedFromDollar === true;
  const groups = groupComposerTriggerItems(input.mode, input.items);
  const effectiveDrilled: ComposerTriggerCategoryId | null = lockedFromDollar
    ? "skills"
    : input.drilledCategory;

  if (effectiveDrilled !== null) {
    const activeGroup = groups.find((group) => group.id === effectiveDrilled);
    const items = activeGroup?.items ?? [];
    const fallbackAllCount =
      !lockedFromDollar && query.length > 0 && items.length === 0
        ? groups.reduce((total, group) => total + group.items.length, 0)
        : 0;
    return {
      mode: input.mode,
      viewKind: "category",
      drilledCategory: effectiveDrilled,
      lockedFromDollar,
      groups,
      recent: [],
      categories: [],
      activeCategory: {
        id: effectiveDrilled,
        items,
        fallbackAllCount,
      },
      searchGroups: [],
      entries: items.map((item) => ({ kind: "item", id: item.id, item })),
    };
  }

  if (query.length > 0) {
    return {
      mode: input.mode,
      viewKind: "search",
      drilledCategory: null,
      lockedFromDollar: false,
      groups,
      recent: [],
      categories: [],
      activeCategory: null,
      searchGroups: groups,
      entries: groups.flatMap((group) =>
        group.items.map((item) => ({ kind: "item" as const, id: item.id, item })),
      ),
    };
  }

  const recent = resolveComposerTriggerRecent({
    mode: input.mode,
    items: input.items,
    mruIds: input.mruIds,
    fallbackIds: input.fallbackRecentIds,
  });

  const entries: ComposerTriggerMenuEntry<Item>[] = [
    ...recent.map((item) => ({ kind: "item" as const, id: item.id, item })),
    ...groups.map((group) => ({
      kind: "category" as const,
      id: composerTriggerCategoryRowId(group.id),
      categoryId: group.id,
      count: group.items.length,
    })),
  ];

  return {
    mode: input.mode,
    viewKind: "root",
    drilledCategory: null,
    lockedFromDollar: false,
    groups,
    recent,
    categories: groups,
    activeCategory: null,
    searchGroups: [],
    entries,
  };
}

/** Recent threads for bare `@` browsing (non-empty queries still use upstream's ranked search). */
export function browseComposerThreadItems(
  input: {
    readonly shells: ReadonlyArray<ComposerThreadCandidate>;
    readonly environmentId: EnvironmentId;
    readonly linkedEnvironments: ReadonlyMap<EnvironmentId, string>;
    readonly excludeThreadId: ThreadId | null;
    readonly limit?: number;
  },
  resolve: M = mSource,
): ComposerThreadItem[] {
  const limit = input.limit ?? 15;
  const isOwnSideChat = (shell: ComposerThreadCandidate) =>
    shell.lineage.sideChat === true &&
    shell.environmentId === input.environmentId &&
    shell.lineage.parentThreadId === input.excludeThreadId &&
    shell.latestUserMessageAt !== null;

  const timestampOf = (shell: ComposerThreadCandidate): number => {
    const raw = shell.latestUserMessageAt ?? shell.updatedAt ?? shell.createdAt;
    const parsed = raw ? Date.parse(raw) : Number.NaN;
    return Number.isFinite(parsed) ? parsed : 0;
  };

  return input.shells
    .filter(
      (shell) =>
        (shell.environmentId === input.environmentId ||
          input.linkedEnvironments.has(shell.environmentId)) &&
        !(shell.environmentId === input.environmentId && shell.id === input.excludeThreadId) &&
        shell.archivedAt === null &&
        (isListedThreadLineage(shell.lineage) || isOwnSideChat(shell)),
    )
    .sort((left, right) => timestampOf(right) - timestampOf(left))
    .slice(0, limit)
    .map((shell) => {
      const machine =
        shell.environmentId === input.environmentId
          ? undefined
          : input.linkedEnvironments.get(shell.environmentId);
      return {
        id: `thread:${shell.environmentId}:${shell.id}`,
        type: "thread",
        thread: { environmentId: shell.environmentId, threadId: shell.id },
        label: shell.title,
        description: isOwnSideChat(shell)
          ? resolve(msg("Side chat"))
          : machine === undefined
            ? resolve(msg({ context: "noun, search result type" })`Thread`)
            : resolve(msg`Thread on ${{ machine }}`),
        matchedByTypo: false,
      };
    });
}

/** Paired and linked machines for bare `@` browsing. */
export function browseComposerEnvironmentItems(
  input: {
    readonly environments: ReadonlyArray<ComposerEnvironmentCandidate>;
    readonly linkedEnvironments: ReadonlyMap<EnvironmentId, string>;
    readonly environmentId: EnvironmentId;
  },
  resolve: M = mSource,
): ComposerEnvironmentItem[] {
  const paired = new Set(input.environments.map((environment) => environment.environmentId));
  const linkedOnly = Array.from(input.linkedEnvironments, ([environmentId, label]) => ({
    environmentId,
    label,
    machine: "server" as const,
  })).filter((environment) => !paired.has(environment.environmentId));

  return [...input.environments, ...linkedOnly]
    .filter((environment) => environment.environmentId !== input.environmentId)
    .map((environment) => ({
      id: `environment:${environment.environmentId}`,
      type: "environment",
      environmentId: environment.environmentId,
      machine: environment.machine,
      label: environment.label,
      description: resolve(msg({ context: "noun, search result type" })`Machine`),
    }));
}

/** Active non-scratch projects in the current environment for bare `@` browsing. */
export function browseComposerProjectItems(input: {
  readonly projects: ReadonlyArray<ComposerProjectCandidate>;
  readonly environmentId: EnvironmentId;
  readonly limit?: number;
}) {
  const limit = input.limit ?? 10;
  return input.projects
    .filter(
      (project) =>
        project.environmentId === input.environmentId && !project.archivedAt && !project.isScratch,
    )
    .slice(0, limit)
    .map((project) => ({
      id: `project:${project.environmentId}:${project.id}`,
      type: "path" as const,
      path: project.workspaceRoot,
      label: project.title,
      description: project.workspaceRoot,
    }));
}
