/**
 * [INPUT]: The active environment ID and optional workspace scan target.
 * [OUTPUT]: Pull-to-refresh state and an automatic mount catalog check for iOS Agent sheets.
 * [POS]: Shares provider catalog refresh across the iOS Agent root and All models screens.
 * [PROTOCOL]: Update this header when making changes.
 */
import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useGT, useMessages } from "gt-react-native";
import { use, useEffect, useEffectEvent, useState } from "react";
import * as Dialog from "../../../components/ui/Dialog";
import { environmentServerConfigsAtom, serverEnvironment } from "../../../state/server";
import { useAtomCommand } from "../../../state/use-atom-command";
import {
  createProviderCatalogRefreshRunner,
  providerCatalogRefreshError,
} from "../../threads/provider-catalog-refresh";

export function useAgentCatalogRefresh(input: {
  readonly environmentId: EnvironmentId | null;
  readonly workspaceScan: { readonly instanceId: ProviderInstanceId; readonly cwd: string } | null;
  readonly refreshOnMount?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const registry = use(RegistryContext);
  const refreshProvidersCommand = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const refreshProviderCatalog = createProviderCatalogRefreshRunner(refreshProvidersCommand);
  const refreshModelCatalog = useEffectEvent(() => {
    const environmentId = input.environmentId;
    if (!environmentId) return;
    const config = registry.get(environmentServerConfigsAtom).get(environmentId);
    if (config?.environment.capabilities.modelCatalogRefresh !== true) return;
    void refreshProvidersCommand({ environmentId, input: { modelCatalogOnly: true } });
  });
  const refreshOnMount = input.refreshOnMount === true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the server for newly released models when the root agent sheet opens
  useEffect(() => {
    if (refreshOnMount) refreshModelCatalog();
  }, [refreshOnMount]);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const onRefresh = () => {
    if (!input.environmentId || isRefreshing) return;
    setIsRefreshing(true);
    const environmentId = input.environmentId;
    const workspaceScan = input.workspaceScan;
    void refreshProviderCatalog(environmentId)
      .then(async (result) => {
        if (result._tag === "Success" && workspaceScan) {
          await refreshProvidersCommand({
            environmentId,
            input: { ...workspaceScan, fresh: true },
          });
        }
        return result;
      })
      .then((result) => {
        setIsRefreshing(false);
        const error = providerCatalogRefreshError(result, m);
        if (error) Dialog.alert(gt`Could not refresh models`, error);
      });
  };

  return {
    canRefresh: input.environmentId !== null,
    isRefreshing,
    onRefresh,
  };
}
