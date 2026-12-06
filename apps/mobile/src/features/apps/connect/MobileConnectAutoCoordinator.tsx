/**
 * [INPUT]: Clerk auth state, relay discovery, saved connections, and remembered mobile disconnects.
 * [OUTPUT]: Root mobile coordinator that automatically connects every online computer on the signed-in account.
 * [POS]: Mounted beside ConnectDeviceApprovalCoordinator in apps/mobile/src/App.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth } from "@clerk/expo";
import { useAtomValue } from "@effect/atom-react";
import {
  RelayConnectionRegistration,
  RelayConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_PROTOCOL_VERSION, type EnvironmentId } from "@t3tools/contracts";
import { selectAutoConnectRelayEnvironments } from "@t3tools/shared/bottega/connect";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useRef } from "react";

import { environmentCatalog } from "../../../connection/catalog";
import { appAtomRegistry } from "../../../state/atom-registry";
import { mobilePreferencesAtom } from "../../../state/preferences";
import { relayEnvironmentDiscovery } from "../../../state/relay";
import { hasCloudPublicConfig } from "../../cloud/publicConfig";

export function MobileConnectAutoCoordinator() {
  if (!hasCloudPublicConfig() || !isHidden("environments-page")) return null;
  return <ConfiguredMobileConnectAutoCoordinator />;
}

function ConfiguredMobileConnectAutoCoordinator() {
  const { isSignedIn, userId } = useAuth({ treatPendingAsSignedOut: false });
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  const catalog = useAtomValue(environmentCatalog.catalogValueAtom);
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const attemptedRef = useRef<Set<EnvironmentId>>(new Set());
  const previousUserRef = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers newly discovered online account computers in the external environmentCatalog store
  useEffect(() => {
    const nextUser = isSignedIn ? (userId ?? null) : null;
    if (previousUserRef.current !== nextUser) {
      previousUserRef.current = nextUser;
      attemptedRef.current.clear();
    }
    if (!isSignedIn || !catalog.isReady) return;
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
      attemptedEnvironmentIds: attemptedRef.current,
    });
    if (toConnect.length === 0) return;

    for (const candidate of toConnect) {
      attemptedRef.current.add(candidate.environmentId);
      void runAtomCommand(
        appAtomRegistry,
        environmentCatalog.register,
        new RelayConnectionRegistration({
          target: new RelayConnectionTarget({
            environmentId: candidate.environmentId,
            label: candidate.label,
          }),
        }),
      );
    }
  }, [
    catalog.entries,
    catalog.isReady,
    discovery.environments,
    isSignedIn,
    preferencesResult,
    userId,
  ]);

  return null;
}
