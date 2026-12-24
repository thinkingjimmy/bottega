/**
 * [INPUT]: The environment catalog, access subscription, and desktop exposure bridge.
 * [OUTPUT]: Live sharing state and the confirmed LAN exposure mutation.
 * [POS]: Selected-machine data for the sharing settings page.
 * [PROTOCOL]: Update this header when making changes.
 */

import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { managedCapabilityDenial } from "@t3tools/client-runtime/contract-labels";
import {
  AuthAccessReadScope,
  AuthAccessWriteScope,
  AuthEnvironmentMaintainScope,
  AuthSettingsWriteScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { isLocalEnvironmentDisabled } from "~/localEnvironment";
import { authEnvironment } from "~/state/auth";
import {
  desktopNetworkAccessStateAtom,
  refreshDesktopNetworkAccessState,
} from "~/state/desktopNetworkAccess";
import { useEnvironment, usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import {
  readEnvironmentScope,
  useEnvironmentScope,
  useEnvironmentSessionState,
} from "~/state/session";
import { incomingDevices } from "./accessState";
import { useLinkedSharingAccount } from "./useLinkedSharingAccount";

export function useSharingAccess(environmentId: EnvironmentId | null, remote: boolean) {
  const gt = useGT();
  const account = useLinkedSharingAccount(environmentId);
  const m = useMessages();
  const environment = useEnvironment(environmentId);
  const primaryId = usePrimaryEnvironmentId();
  const bridge = window.desktopBridge;
  const canRead = useEnvironmentScope(environmentId, AuthAccessReadScope);
  const canWrite = useEnvironmentScope(environmentId, AuthAccessWriteScope);
  const canWriteSettings = useEnvironmentScope(environmentId, AuthSettingsWriteScope) && canWrite;
  const canMaintain = useEnvironmentScope(environmentId, AuthEnvironmentMaintainScope);
  const session = useEnvironmentSessionState(environmentId).data;
  const desktopHost = Boolean(
    !remote &&
    bridge &&
    environmentId &&
    primaryId === environmentId &&
    !isLocalEnvironmentDisabled(),
  );
  const network = useEnvironmentQuery(desktopHost ? desktopNetworkAccessStateAtom : null, m);
  const access = useEnvironmentQuery(
    environmentId && canRead ? authEnvironment.accessChanges({ environmentId, input: null }) : null,
    m,
  );
  const snapshot = access.data?.type === "snapshot" ? access.data.payload : null;
  const devices = incomingDevices(snapshot, remote);
  const requests = snapshot?.pairingLinks.filter((link) => link.connectDeviceRequest) ?? [];
  const [updatingWifi, setUpdatingWifi] = useState(false);
  const [wifiError, setWifiError] = useState<string | null>(null);
  const configuration = environment?.serverConfig;
  const pairingDenial = managedCapabilityDenial(configuration?.managedPolicy, "remoteClients", m);
  const lanEndpoint = (
    desktopHost
      ? network.data?.advertisedEndpoints.find(
          (endpoint) => endpoint.reachability === "lan" && endpoint.status !== "unavailable",
        )?.httpBaseUrl
      : configuration?.directEndpoints?.find(({ kind }) => kind === "lan")?.httpBaseUrl
  )?.replace(/\/$/u, "");
  const wifiEnabled = desktopHost
    ? network.data?.serverExposureState.mode === "network-accessible"
    : lanEndpoint !== undefined;

  async function setWifiEnabled(enabled: boolean): Promise<boolean> {
    if (
      updatingWifi ||
      !desktopHost ||
      !bridge ||
      !environmentId ||
      !readEnvironmentScope(environmentId, AuthEnvironmentMaintainScope) ||
      (enabled && pairingDenial !== undefined)
    )
      return false;
    setWifiError(null);
    setUpdatingWifi(true);
    let updated = false;
    try {
      await bridge.setServerExposureMode(enabled ? "network-accessible" : "local-only");
      updated = true;
    } catch (error) {
      setWifiError(thrownErrorMessage(error, m) ?? gt`Failed to update network exposure.`);
    }
    refreshDesktopNetworkAccessState();
    setUpdatingWifi(false);
    return updated;
  }

  return {
    account,
    environmentId,
    environment,
    configuration,
    canRead,
    canWrite,
    canWriteSettings,
    scopes: session?.permissions ?? session?.scopes ?? [],
    access,
    snapshot,
    devices,
    requests,
    pairingDenial,
    lanEndpoint,
    wifiEnabled,
    updatingWifi,
    setWifiEnabled,
    canChangeWifi: desktopHost && canMaintain && network.data !== null,
    networkPending: desktopHost && network.isPending && network.data === null,
    wifiError: wifiError ?? network.error,
  };
}

export type SharingHost = ReturnType<typeof useSharingAccess>;
