/**
 * [INPUT]: The thread settings session, Agent sheet presentation, catalog items, and navigation callbacks.
 * [OUTPUT]: The iOS composer Agent sheet root and pushed All models routes.
 * [POS]: Bottega route adapters between the inherited thread settings navigator and the iOS Agent sheet screens.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { getPromptControlledTraits } from "@t3tools/client-runtime/model-traits";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderOptionDescriptor } from "@t3tools/contracts/model";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useAtomValue } from "@effect/atom-react";
import type { ModelOption, ProviderGroup } from "../../../lib/modelOptions";
import { environmentServerConfigsAtom } from "../../../state/server";
import type { RuntimeModeChoice } from "../../threads/thread-settings-options";
import type { AgentSheetPresentation } from "./agentSheetSession";
import { IosAgentAllModelsScreen, type IosAgentDirectoryItem } from "./IosAgentAllModelsScreen";
import { IosAgentModelsRoot } from "./IosAgentModelsRoot";
import { IosAgentSheet } from "./IosAgentSheet";
import { useAgentCatalogRefresh } from "./useAgentCatalogRefresh";

/** The part of the thread settings session that the Agent sheet screens read. */
export interface IosAgentSheetSession {
  readonly environmentId: EnvironmentId | null;
  readonly providerInstanceId?: ProviderInstanceId;
  readonly workspaceScan: { readonly instanceId: ProviderInstanceId; readonly cwd: string } | null;
  readonly providerGroups: ReadonlyArray<ProviderGroup>;
  readonly favoriteKeys: ReadonlySet<string>;
  readonly favoritesLoaded: boolean;
  readonly favoritesOnly: boolean;
  readonly providerFilter: string | null;
  readonly searchQuery: string;
  readonly showLegacy: boolean;
  readonly hasLegacyModels: boolean;
  readonly manageHidden: boolean;
  readonly pendingHiddenKeys: ReadonlySet<string>;
  readonly displayedDescriptors: ReadonlyArray<ProviderOptionDescriptor>;
  readonly displayedModelSelection: ModelSelection | null;
  readonly reportedModelSelection: ModelSelection | null;
  readonly promptTraits: ReturnType<typeof getPromptControlledTraits>;
  readonly runtimeMode: RuntimeMode;
  readonly runtimeModeChoices: ReadonlyArray<RuntimeModeChoice>;
  readonly isDisplayed: (option: ModelOption) => boolean;
  readonly pressModel: (option: ModelOption) => void;
  readonly applyOptionChange: (id: string, value: string | boolean) => void;
  readonly onUpdateRuntimeMode: (mode: RuntimeMode) => void;
  readonly toggleFavorite: (option: ModelOption) => void;
  readonly toggleHidden: (option: ModelOption) => void;
  readonly toggleProvider: (providerKey: string) => void;
  readonly setFavoritesOnly: (favoritesOnly: boolean) => void;
  readonly setProviderFilter: (providerKey: string | null) => void;
  readonly setSearchQuery: (query: string) => void;
  readonly setShowLegacy: (showLegacy: boolean) => void;
  readonly setManageHidden: (value: boolean) => void;
}

export function IosAgentModelsRoute(props: {
  readonly session: IosAgentSheetSession;
  readonly presentation: AgentSheetPresentation;
  readonly runtimeLabel: string;
  readonly onClose: () => void;
  readonly onOpenAllModels: () => void;
}) {
  const session = props.session;
  const configs = useAtomValue(environmentServerConfigsAtom);
  const activeInstanceId =
    session.displayedModelSelection?.instanceId ?? session.providerInstanceId;
  const selectedProvider = session.environmentId
    ? (configs
        .get(session.environmentId)
        ?.providers.find((provider) => provider.instanceId === activeInstanceId) ?? null)
    : null;
  useAgentCatalogRefresh({
    environmentId: session.environmentId,
    workspaceScan: session.workspaceScan,
    refreshOnMount: true,
  });

  return (
    <IosAgentSheet
      presentation={props.presentation}
      environmentId={session.environmentId}
      selection={session.displayedModelSelection}
      onClose={props.onClose}
    >
      <IosAgentModelsRoot
        providerGroups={session.providerGroups}
        favoriteKeys={session.favoriteKeys}
        isDisplayed={session.isDisplayed}
        onSelectModel={session.pressModel}
        onOpenAllModels={props.onOpenAllModels}
        displayedDescriptors={session.displayedDescriptors}
        displayedModelSelection={session.displayedModelSelection}
        reportedModelSelection={session.reportedModelSelection}
        promptTraits={session.promptTraits}
        onApplyOptionChange={session.applyOptionChange}
        runtimeLabel={props.runtimeLabel}
        runtimeMode={session.runtimeMode}
        runtimeModeChoices={session.runtimeModeChoices}
        onUpdateRuntimeMode={session.onUpdateRuntimeMode}
        selectedProvider={selectedProvider}
      />
    </IosAgentSheet>
  );
}

export function IosAgentAllModelsRoute(props: {
  readonly session: IosAgentSheetSession;
  readonly catalogItems: ReadonlyArray<
    IosAgentDirectoryItem | { readonly kind: "options"; readonly key: "options" }
  >;
  readonly onBack: () => void;
}) {
  const session = props.session;
  const refresh = useAgentCatalogRefresh({
    environmentId: session.environmentId,
    workspaceScan: session.workspaceScan,
  });
  const items = props.catalogItems.filter(
    (item): item is IosAgentDirectoryItem => item.kind !== "options",
  );

  return (
    <IosAgentAllModelsScreen
      items={items}
      providerGroups={session.providerGroups}
      favoriteKeys={session.favoriteKeys}
      favoritesLoaded={session.favoritesLoaded}
      favoritesOnly={session.favoritesOnly}
      providerFilter={session.providerFilter}
      searchQuery={session.searchQuery}
      showLegacy={session.showLegacy}
      hasLegacyModels={session.hasLegacyModels}
      manageHidden={session.manageHidden}
      pendingHiddenKeys={session.pendingHiddenKeys}
      isDisplayed={session.isDisplayed}
      onSelectModel={session.pressModel}
      onToggleFavorite={session.toggleFavorite}
      onToggleHidden={session.toggleHidden}
      onToggleSection={session.toggleProvider}
      onSetFavoritesOnly={session.setFavoritesOnly}
      onSetProviderFilter={session.setProviderFilter}
      onSetSearchQuery={session.setSearchQuery}
      onSetShowLegacy={session.setShowLegacy}
      onSetManageHidden={session.setManageHidden}
      onBack={props.onBack}
      canRefresh={refresh.canRefresh}
      isRefreshing={refresh.isRefreshing}
      onRefresh={refresh.onRefresh}
    />
  );
}
