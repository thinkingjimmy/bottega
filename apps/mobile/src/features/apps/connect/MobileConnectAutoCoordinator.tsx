/**
 * [INPUT]: Clerk auth state, relay discovery, saved connections, and remembered mobile disconnects.
 * [OUTPUT]: Root mobile coordinator that automatically connects every online computer on the signed-in account.
 * [POS]: Mounted beside ConnectDeviceApprovalCoordinator in apps/mobile/src/App.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth } from "@clerk/expo";
import { useAtomValue } from "@effect/atom-react";
import {
  hasRelayRoute,
  RelayConnectionRegistration,
  RelayConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_PROTOCOL_VERSION, type EnvironmentId } from "@t3tools/contracts";
import { selectAutoConnectRelayEnvironments } from "@t3tools/shared/bottega/connect";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useMessages } from "gt-react-native";
import { useEffect, useEffectEvent } from "react";

import { environmentCatalog } from "../../../connection/catalog";
import { appAtomRegistry } from "../../../state/atom-registry";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../../state/preferences";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";
import {
  EMPTY_MOBILE_CONNECT_AUTO_STATE,
  mobileConnectAutoStateAtom,
} from "./mobileConnectAutoState";

export function MobileConnectAutoCoordinator() {
  if (!hasCloudPublicConfig() || !isHidden("environments-page")) return null;
  return <ConfiguredMobileConnectAutoCoordinator />;
}

function ConfiguredMobileConnectAutoCoordinator() {
  const messages = useMessages();
  const { isSignedIn, userId } = useAuth({ treatPendingAsSignedOut: false });
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const retryNonce = useAtomValue(mobileConnectAutoStateAtom, (state) => state.retryNonce);
  const formatError = useEffectEvent((cause: unknown) => errorDisplayMessage(cause, messages));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers newly discovered online account computers in the external environmentCatalog store
  useEffect(() => {
    const nextUser = isSignedIn ? (userId ?? null) : null;
    const current = appAtomRegistry.get(mobileConnectAutoStateAtom);
    const activeState =
      current.userId !== nextUser
        ? { ...EMPTY_MOBILE_CONNECT_AUTO_STATE, userId: nextUser, retryNonce }
        : current;
    if (activeState !== current) {
      appAtomRegistry.set(mobileConnectAutoStateAtom, activeState);
    }
    if (!isSignedIn || nextUser === null || !catalog.isReady) return;
    const disconnectedIds = AsyncResult.isSuccess(preferencesResult)
      ? (preferencesResult.value.disconnectedConnectEnvironmentIds ?? [])
      : [];
    const registeredIds = new Set<EnvironmentId>(catalog.entries.keys());
    const rememberedDisconnected = new Set<EnvironmentId>(disconnectedIds);

    const discovered = [...discovery.environments.values()].map((entry) => {
      const descriptor = Option.getOrUndefined(entry.status)?.descriptor;
      return {
        environmentId: entry.environment.environmentId,
        label: entry.environment.label,
        online: entry.availability === "online",
        compatible:
          descriptor === undefined ||
          descriptor.orchestrationProtocolVersion === ORCHESTRATION_PROTOCOL_VERSION,
      };
    });

    const toConnect = selectAutoConnectRelayEnvironments({
      discovered,
      localEnvironmentId: null,
      registeredEnvironmentIds: registeredIds,
      disconnectedEnvironmentIds: rememberedDisconnected,
      attemptedEnvironmentIds: activeState.attemptedIds,
    });
    if (toConnect.length === 0) return;

    const attemptNonce = retryNonce;
    const nextAttempted = new Set(activeState.attemptedIds);
    const nextConnecting = new Set(activeState.connectingIds);
    const nextFailed = new Set(activeState.failedIds);
    for (const candidate of toConnect) {
      nextAttempted.add(candidate.environmentId);
      nextConnecting.add(candidate.environmentId);
      nextFailed.delete(candidate.environmentId);
    }
    appAtomRegistry.set(mobileConnectAutoStateAtom, {
      ...activeState,
      attemptedIds: nextAttempted,
      connectingIds: nextConnecting,
      failedIds: nextFailed,
      lastError: null,
    });

    const hasExistingRelay = [...catalog.entries.values()].some((entry) => hasRelayRoute(entry));
    const prepareFirstSetup = !hasExistingRelay
      ? runAtomCommand(appAtomRegistry, saveMobilePreferences, {
          firstEnvironmentPending: true,
        }).then(() => undefined)
      : Promise.resolve();

    void prepareFirstSetup.then(() => {
      for (const candidate of toConnect) {
        void runAtomCommand(
          appAtomRegistry,
          environmentCatalog.register,
          new RelayConnectionRegistration({
            target: new RelayConnectionTarget({
              environmentId: candidate.environmentId,
              label: candidate.label,
            }),
          }),
        )
          .then((result) => {
            const latest = appAtomRegistry.get(mobileConnectAutoStateAtom);
            if (latest.userId !== nextUser || latest.retryNonce !== attemptNonce) return;
            const remaining = new Set(latest.connectingIds);
            remaining.delete(candidate.environmentId);
            const failed = new Set(latest.failedIds);
            let lastError = latest.lastError;
            if (result._tag === "Failure") {
              failed.add(candidate.environmentId);
              lastError = formatError(squashAtomCommandFailure(result)) ?? latest.lastError;
            } else {
              failed.delete(candidate.environmentId);
            }
            appAtomRegistry.set(mobileConnectAutoStateAtom, {
              ...latest,
              connectingIds: remaining,
              failedIds: failed,
              lastError,
            });
          })
          .catch((cause) => {
            const latest = appAtomRegistry.get(mobileConnectAutoStateAtom);
            if (latest.userId !== nextUser || latest.retryNonce !== attemptNonce) return;
            const remaining = new Set(latest.connectingIds);
            remaining.delete(candidate.environmentId);
            const failed = new Set(latest.failedIds);
            failed.add(candidate.environmentId);
            appAtomRegistry.set(mobileConnectAutoStateAtom, {
              ...latest,
              connectingIds: remaining,
              failedIds: failed,
              lastError: formatError(cause) ?? latest.lastError,
            });
          });
      }
    });
  }, [
    catalog.entries,
    catalog.isReady,
    discovery.environments,
    isSignedIn,
    preferencesResult,
    retryNonce,
    userId,
  ]);

  return null;
}
