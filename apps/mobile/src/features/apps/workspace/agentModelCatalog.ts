/**
 * [INPUT]: The model directory, one selected scope, favorites and the search text.
 * [OUTPUT]: Visible model rows for the iOS Agent sheet.
 * [POS]: Shares the thread picker's search and legacy-model rules.
 * [PROTOCOL]: Update this header when making changes.
 */
import { formatProviderUpdateRequiredNotice } from "@t3tools/client-runtime/providerUpdateRequiredModels";
import type { MessageResolver } from "../../../i18n/messages";
import type { ModelOption, ProviderGroup } from "../../../lib/modelOptions";
import { visibleCatalogModels } from "../../threads/thread-settings-sheet-state";

interface AgentCatalogFilters {
  readonly providerGroups: ReadonlyArray<ProviderGroup>;
  readonly providerFilter: string | null;
  readonly favoritesOnly: boolean;
  readonly favoriteKeys: ReadonlySet<string>;
  readonly searchQuery: string;
  readonly showLegacy: boolean;
  readonly manageHidden?: boolean;
  readonly isDisplayed: (model: ModelOption) => boolean;
}

export function agentCatalogModels(filters: AgentCatalogFilters) {
  return filters.providerGroups.flatMap((group) => {
    if (filters.providerFilter !== null && filters.providerFilter !== group.providerKey) return [];
    const unavailable = new Set(
      group.subProviders
        ?.filter((source) => source.unavailableReason !== undefined)
        .map((source) => source.name),
    );
    return visibleCatalogModels({
      ...filters,
      models: group.models.filter((model) => !unavailable.has(model.subtitle)),
      providerLabel: group.providerLabel,
      query: filters.searchQuery,
      showLegacy: filters.showLegacy || filters.manageHidden === true,
    });
  });
}

export function agentCatalogNotices(
  filters: AgentCatalogFilters,
  resolve: MessageResolver,
  locale: string,
) {
  if (filters.favoritesOnly) return [];
  const notices: { kind: "notice"; key: string; text: string }[] = [];
  const query = filters.searchQuery.trim().toLocaleLowerCase();
  for (const group of filters.providerGroups) {
    if (filters.providerFilter !== null && group.providerKey !== filters.providerFilter) continue;
    if (group.updateRequired) {
      const text = formatProviderUpdateRequiredNotice(
        group.updateRequired,
        filters.searchQuery,
        resolve,
        locale,
      );
      if (text) notices.push({ kind: "notice", key: `update:${group.providerKey}`, text });
    }
    for (const sub of group.subProviders ?? []) {
      if (sub.unavailableReason && sub.name.toLocaleLowerCase().includes(query)) {
        notices.push({
          kind: "notice",
          key: `notice:${group.providerKey}:${sub.name}`,
          text: `${sub.name} · ${sub.unavailableReason}`,
        });
      }
    }
  }
  return notices;
}
