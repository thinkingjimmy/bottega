/**
 * [INPUT]: Mobile relay discovery state and linkable machines for a source environment.
 * [OUTPUT]: Mobile Connect same-account scope hook and Connect-filtered linkable machines hook.
 * [POS]: Leaf Bottega Connect scope helpers shared by Mobile Connect and thread link surfaces without circular imports.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import {
  filterLinkableMachinesForConnect,
  type SameAccountConnectScope,
} from "@t3tools/client-runtime/bottega/connect-delegation";
import type { LinkableMachine } from "@t3tools/client-runtime/link-request";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { useLinkableMachines } from "../../../state/peerLinks";
import { relayEnvironmentDiscovery } from "../../../state/relay";

/**
 * Resolves the signed-in Bottega Connect account membership scope on Mobile.
 */
export function useMobileConnectSameAccountScope(): SameAccountConnectScope {
  const discovery = useAtomValue(relayEnvironmentDiscovery.stateValueAtom);
  return { connect: discovery.environments };
}

/**
 * Linkable machines filtered by same-account Connect eligibility when non-account pairing is hidden,
 * while always preserving existing links.
 */
export function useMobileConnectLinkableMachines(
  sourceEnvironmentId: EnvironmentId,
  enabled: boolean,
): ReadonlyArray<LinkableMachine> {
  const machines = useLinkableMachines(sourceEnvironmentId, enabled);
  const scope = useMobileConnectSameAccountScope();
  return filterLinkableMachinesForConnect({
    sourceEnvironmentId,
    machines,
    scope,
  });
}
