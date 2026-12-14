/**
 * [INPUT]: Thread and Settings search items, active category tab, scope labels, and keyboard/inset state.
 * [OUTPUT]: Pure helpers for filtering, combining, scoping, spacing, and mapping thread, pending-task, and Settings search rows.
 * [POS]: Shared logic for iOS and Android full-screen Home and Settings search.
 * [PROTOCOL]: Update this header when making changes.
 */

import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentThreadSearchMatch } from "@t3tools/client-runtime/state/thread-search";
import { foldSearchQuery, rankSearchItems, scoreSearchTerms } from "@t3tools/shared/paletteSearch";
import type { AppSymbolName } from "../../../components/ui/AppSymbol";
import { mSource } from "gt-react-native";
import type { MessageResolver } from "../../../i18n/messages";
import { scopedProjectKey, scopedThreadKey } from "../../../lib/scopedEntities";
import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import {
  filterSettingsSections,
  type SettingsSearchRow,
  type SettingsSearchSection,
} from "../../settings/settings-search";
import type { ThreadListListItem } from "../../threads/threadList";

export type ThreadSearchCategory = "all" | "titles" | "messages" | "settings";

export interface SettingsSearchResultItem extends SettingsSearchRow {
  readonly key: string;
  readonly icon: AppSymbolName;
  readonly sectionTitle?: string | undefined;
  readonly value?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
}

export type UnifiedSearchListItem =
  | ThreadSearchResultItem
  | {
      readonly kind: "setting";
      readonly key: string;
      readonly setting: SettingsSearchResultItem;
    };

export type ThreadSearchResultItem =
  | {
      readonly kind: "thread";
      readonly key: string;
      readonly title: string;
      readonly thread: EnvironmentThreadShell;
      readonly project: EnvironmentProject | null;
      readonly projectIconFallbacks?: ReadonlyArray<EnvironmentProject> | undefined;
      readonly timeLabel: string;
      readonly message?: EnvironmentThreadSearchMatch | undefined;
      readonly messageOnly: boolean;
    }
  | {
      readonly kind: "pending";
      readonly key: string;
      readonly title: string;
      readonly pendingTask: PendingNewTask;
      readonly project: EnvironmentProject | null;
      readonly projectIconFallbacks?: ReadonlyArray<EnvironmentProject> | undefined;
      readonly timeLabel: string;
      readonly message?: undefined;
      readonly messageOnly: false;
    };

export function filterThreadSearchResults(
  results: ReadonlyArray<ThreadSearchResultItem>,
  query: string,
  category: ThreadSearchCategory,
): ReadonlyArray<ThreadSearchResultItem> {
  if (query.trim().length === 0 || category === "settings") return [];
  if (category === "all") return results;
  if (category === "messages") {
    return results.filter((result) => result.message !== undefined);
  }
  const folded = foldSearchQuery(query);
  if (folded.length === 0) return [];
  return rankSearchItems(results, (result, options) =>
    scoreSearchTerms(folded, [result.title], options),
  ).map(({ item }) => item);
}

export function filterSettingsSearchResults(
  sections: ReadonlyArray<SettingsSearchSection<SettingsSearchResultItem>>,
  query: string,
  resolve: MessageResolver = mSource,
): ReadonlyArray<SettingsSearchResultItem> {
  if (query.trim().length === 0 || sections.length === 0) return [];
  return filterSettingsSections(sections, query, resolve).flatMap((section) =>
    section.rows.map((row) => ({
      ...row,
      sectionTitle: section.title,
    })),
  );
}

export function buildUnifiedSearchResults(input: {
  readonly threads: ReadonlyArray<ThreadSearchResultItem>;
  readonly settingsSections: ReadonlyArray<SettingsSearchSection<SettingsSearchResultItem>>;
  readonly query: string;
  readonly category: ThreadSearchCategory;
  readonly resolve?: MessageResolver;
}): ReadonlyArray<UnifiedSearchListItem> {
  const settings =
    input.category === "all" || input.category === "settings"
      ? filterSettingsSearchResults(input.settingsSections, input.query, input.resolve)
      : [];
  const settingItems: UnifiedSearchListItem[] = settings.map((setting) => ({
    kind: "setting",
    key: setting.key,
    setting,
  }));
  if (input.category === "settings") return settingItems;
  const threadItems = filterThreadSearchResults(input.threads, input.query, input.category);
  // Surface matching Settings entries first in "All" since there are at most a handful of rows.
  return [...settingItems, ...threadItems];
}

export function formatThreadSearchScope(
  environmentLabel: string | null | undefined,
  projectTitle: string | null | undefined,
  fallbacks: {
    readonly allEnvironments: string;
    readonly allProjects: string;
  },
): string {
  return `${environmentLabel || fallbacks.allEnvironments} · ${projectTitle || fallbacks.allProjects}`;
}

export function threadSearchBottomOffset(input: {
  readonly bottomInset: number;
  readonly keyboardVisible: boolean;
  readonly floatingInset: number;
}): number {
  return (input.keyboardVisible ? 0 : input.bottomInset) + input.floatingInset;
}

export function buildThreadSearchResults(input: {
  readonly items: ReadonlyArray<ThreadListListItem>;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly projectIconFallbacksByKey?: ReadonlyMap<string, ReadonlyArray<EnvironmentProject>>;
  readonly threadSearchMatchByKey: ReadonlyMap<string, EnvironmentThreadSearchMatch>;
  readonly contentOnlyThreadKeys: ReadonlySet<string>;
}): ReadonlyArray<ThreadSearchResultItem> {
  return input.items.flatMap((item): ReadonlyArray<ThreadSearchResultItem> => {
    if (item.type === "pending") {
      const { pendingTask } = item;
      const projectKey = scopedProjectKey(pendingTask.environmentId, pendingTask.projectId);
      return [
        {
          kind: "pending",
          key: item.key,
          title: pendingTask.title,
          pendingTask,
          project: input.projectByKey.get(projectKey) ?? null,
          projectIconFallbacks: input.projectIconFallbacksByKey?.get(projectKey),
          timeLabel: "",
          messageOnly: false,
        },
      ];
    }
    if (item.type !== "thread") return [];
    const { thread } = item.item;
    const key = scopedThreadKey(thread.environmentId, thread.id);
    const projectKey = scopedProjectKey(thread.environmentId, thread.projectId);
    return [
      {
        kind: "thread",
        key,
        title: thread.title,
        thread,
        project: input.projectByKey.get(projectKey) ?? null,
        projectIconFallbacks: input.projectIconFallbacksByKey?.get(projectKey),
        timeLabel: item.timeLabel,
        message: input.threadSearchMatchByKey.get(key),
        messageOnly: input.contentOnlyThreadKeys.has(key),
      },
    ];
  });
}
