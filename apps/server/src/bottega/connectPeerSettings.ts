/**
 * [INPUT]: Current server settings and an incoming Connect access change.
 * [OUTPUT]: Pure settings transformer `withAdoptedConnectSignInId` and `ConnectPeerSettingsMutation`.
 * [POS]: Leaf Bottega settings helper imported by serverSettings without cycling through EnvironmentAuth.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DisconnectedConnectDevice, ServerSettings } from "@t3tools/contracts/settings";
import {
  addRememberedId,
  upsertDisconnectedDevice,
  adoptSignedOutConnectRules,
  clearSignedOutConnectPeer,
  resolveSignOutHostSettingsPatch,
  type SupersededSignedOutRule,
} from "@t3tools/shared/bottega/connect";

export type ConnectPeerSettingsMutation =
  | { readonly disconnect: DisconnectedConnectDevice }
  | {
      readonly proofKeyThumbprint: string;
      readonly signInId: string;
      readonly environmentId?: string | undefined;
      readonly superseded?: SupersededSignedOutRule | undefined;
    }
  | {
      readonly signOut: {
        readonly key?: string | undefined;
        readonly proofKeyThumbprint?: string | undefined;
        readonly environmentId?: EnvironmentId | undefined;
        readonly signInId?: string | undefined;
      };
    };

/**
 * Applies a Connect peer sign-out or adoption/cleanup mutation against the latest settings inside
 * the settings write lock. Returns `current` unchanged when nothing applies.
 */
export function withAdoptedConnectSignInId(
  current: ServerSettings,
  mutation: ConnectPeerSettingsMutation,
): ServerSettings {
  if ("disconnect" in mutation) {
    const device = mutation.disconnect;
    const blocked = addRememberedId(current.blockedConnectPeers, device.key);
    return {
      ...current,
      blockedConnectPeers: [
        ...(device.environmentId ? addRememberedId(blocked, device.environmentId) : blocked),
      ],
      disconnectedConnectDevices: [
        ...upsertDisconnectedDevice(current.disconnectedConnectDevices, device),
      ],
    };
  }
  if ("signOut" in mutation) {
    const patch = resolveSignOutHostSettingsPatch(current, mutation.signOut);
    const nextCustomizations = { ...current.connectDeviceCustomizations };
    if (patch.connectDeviceCustomizations) {
      for (const key of Object.keys(patch.connectDeviceCustomizations)) {
        delete nextCustomizations[key];
      }
    }
    return {
      ...current,
      blockedConnectPeers: patch.blockedConnectPeers,
      disconnectedConnectDevices: patch.disconnectedConnectDevices,
      signedOutConnectDevices: patch.signedOutConnectDevices,
      connectDeviceCustomizations: nextCustomizations,
    } as ServerSettings;
  }

  const rules = {
    blockedConnectPeers: current.blockedConnectPeers,
    disconnectedConnectDevices: current.disconnectedConnectDevices,
    signedOutConnectDevices: current.signedOutConnectDevices,
  };
  const updated =
    mutation.superseded !== undefined
      ? clearSignedOutConnectPeer(rules, mutation, mutation.superseded)
      : adoptSignedOutConnectRules(rules, mutation);
  if (updated === null) return current;
  return {
    ...current,
    blockedConnectPeers: [...updated.blockedConnectPeers],
    signedOutConnectDevices: [...updated.signedOutConnectDevices],
  } as ServerSettings;
}
