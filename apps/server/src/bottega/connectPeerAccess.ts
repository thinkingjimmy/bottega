/**
 * [INPUT]: Server settings and the identity a Connect peer presents on the token exchange.
 * [OUTPUT]: The identifiers the exchange must refuse, and the settings with an adopted sign-in id applied.
 * [POS]: Bottega's Connect peer access decision, kept out of the inherited auth http handler.
 * [PROTOCOL]: Update this header when making changes.
 */

import { adoptSignedOutSignInId, resolveConnectPeerAccess } from "@t3tools/shared/bottega/connect";
import * as Effect from "effect/Effect";

import type { ServerSettingsService } from "../serverSettings.ts";
import type { ServerSettings } from "@t3tools/contracts";

/** The settings after an id-less signed-out entry adopts the presented sign-in id; identity when nothing changes. */
export function withAdoptedConnectSignInId(
  current: ServerSettings,
  peer: {
    readonly proofKeyThumbprint: string;
    readonly signInId: string;
    readonly environmentId?: string | undefined;
  },
): ServerSettings {
  const adopted = adoptSignedOutSignInId(
    {
      blockedConnectPeers: current.blockedConnectPeers,
      disconnectedConnectDevices: current.disconnectedConnectDevices,
      signedOutConnectDevices: current.signedOutConnectDevices,
    },
    peer,
  );
  if (adopted === null) return current;
  return { ...current, signedOutConnectDevices: [...adopted] } as ServerSettings;
}

/** Identifiers the token exchange must refuse for this peer; records an adopted sign-in id first. */
export const connectPeersToRefuse = Effect.fn("connectPeerAccess.connectPeersToRefuse")(function* (
  serverSettings: ServerSettingsService["Service"],
  peer: {
    readonly proofKeyThumbprint: string | undefined;
    readonly environmentId: string | undefined;
    readonly signInId: string | undefined;
  },
) {
  let settings = yield* serverSettings.getSettings;
  // An id-less signed-out entry adopts the first sign-in id the device presents, so
  // the sign-in the user signed out stays refused instead of walking back in. The
  // adoption lands on the latest settings under the settings write lock.
  const rules = {
    blockedConnectPeers: settings.blockedConnectPeers,
    disconnectedConnectDevices: settings.disconnectedConnectDevices,
    signedOutConnectDevices: settings.signedOutConnectDevices,
  };
  if (
    adoptSignedOutSignInId(rules, peer) !== null &&
    peer.proofKeyThumbprint !== undefined &&
    peer.signInId !== undefined
  ) {
    settings = yield* serverSettings.adoptSignedOutConnectSignIn({
      proofKeyThumbprint: peer.proofKeyThumbprint,
      signInId: peer.signInId,
      environmentId: peer.environmentId,
    });
  }
  const access = resolveConnectPeerAccess(
    {
      blockedConnectPeers: settings.blockedConnectPeers,
      disconnectedConnectDevices: settings.disconnectedConnectDevices,
      signedOutConnectDevices: settings.signedOutConnectDevices,
    },
    peer,
  );
  if (access === "allowed") return [];
  return [peer.proofKeyThumbprint, peer.environmentId].filter(
    (identifier): identifier is string => identifier !== undefined,
  );
});
