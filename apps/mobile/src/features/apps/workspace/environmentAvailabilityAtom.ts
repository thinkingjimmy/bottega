/**
 * [INPUT]: Mobile environment catalog, presentations, and relay discovery state.
 * [OUTPUT]: Referentially stable atom mapping non-online environment IDs to connecting/reconnecting/offline status.
 * [POS]: Isolated Bottega state module so inherited state/presentation.ts does not eagerly pull relay discovery.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createEnvironmentAvailabilityByIdAtom } from "@t3tools/client-runtime/bottega/environment-availability";

import { environmentCatalog } from "../../../connection/catalog";
import { environmentPresentations } from "../../../state/presentation";
import { relayEnvironmentDiscovery } from "../../../state/relay";

export const environmentAvailabilityByIdAtom = createEnvironmentAvailabilityByIdAtom({
  catalogValueAtom: environmentCatalog.catalogValueAtom,
  presentationAtom: environmentPresentations.presentationAtom,
  discoveryStateValueAtom: relayEnvironmentDiscovery.stateValueAtom,
});
