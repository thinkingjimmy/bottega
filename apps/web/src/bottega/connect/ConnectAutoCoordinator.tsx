/**
 * [INPUT]: Clerk auth state, relay discovery, the environment catalog, and remembered disconnects.
 * [OUTPUT]: Root coordinator that auto-connects every online account computer not explicitly disconnected.
 * [POS]: Mounted beside ConnectDeviceApprovalCoordinator in __root.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAuth } from "@clerk/react";
import {
  RelayConnectionRegistration,
  RelayConnectionTarget,
} from "@t3tools/client-runtime/connection";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { ORCHESTRATION_PROTOCOL_VERSION, type EnvironmentId } from "@t3tools/contracts";
import { selectAutoConnectRelayEnvironments } from "@t3tools/shared/bottega/connect";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import * as Option from "effect/Option";
import { useEffect, useRef } from "react";

import { hasCloudPublicConfig } from "~/cloud/publicConfig";
import { environmentCatalog } from "~/connection/catalog";
import { useClientSettings } from "~/hooks/useSettings";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  useEnvironments,
  usePrimaryEnvironmentId,
  useRelayEnvironmentDiscovery,
} from "~/state/environments";

export function ConnectAutoCoordinator() {
  if (!hasCloudPublicConfig() || !isHidden("environments-page")) return null;
  return <ConfiguredConnectAutoCoordinator />;
}

function ConfiguredConnectAutoCoordinator() {
  const { isSignedIn, userId } = useAuth();
  const discovery = useRelayEnvironmentDiscovery();
  const { environments, isReady } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const disconnectedIds = useClientSettings((s) => s.disconnectedConnectEnvironmentIds);
  const attemptedRef = useRef<Set<EnvironmentId>>(new Set());
  const previousUserRef = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers newly discovered online account computers in the external environmentCatalog store
  useEffect(() => {
    const nextUser = isSignedIn ? (userId ?? null) : null;
    if (previousUserRef.current !== nextUser) {
      previousUserRef.current = nextUser;
      attemptedRef.current.clear();
    }
    if (!isSignedIn || !isReady) return;
    const registeredIds = new Set(environments.map((entry) => entry.environmentId));
    const rememberedDisconnected = new Set(disconnectedIds);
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
      localEnvironmentId: primaryEnvironmentId,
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
    discovery.environments,
    disconnectedIds,
    environments,
    isReady,
    isSignedIn,
    primaryEnvironmentId,
    userId,
  ]);

  return null;
}
