/**
 * [INPUT]: Saved environment routes and the latest sharing device snapshot.
 * [OUTPUT]: Computers available to control and the new device that can finish the guide.
 * [POS]: Device direction and completion rules for Sharing & access.
 * [PROTOCOL]: Update this header when making changes.
 */

import { connectionRoutes, type ConnectionCatalogEntry } from "@t3tools/client-runtime/connection";
import { isDesktopLocalConnectionTarget } from "~/connection/desktopLocal";
import type { AccessGoal, AccessMethod, IncomingDevice } from "./accessState";

export function controlledComputers<T extends { readonly entry: ConnectionCatalogEntry }>(
  environments: ReadonlyArray<T>,
  signedIn: boolean,
): ReadonlyArray<T> {
  return environments.filter(
    ({ entry }) =>
      entry.target._tag !== "PrimaryConnectionTarget" &&
      !isDesktopLocalConnectionTarget(entry.target) &&
      (signedIn ||
        connectionRoutes(entry).some(({ target }) => target._tag !== "RelayConnectionTarget")),
  );
}

export function findNewIncomingDevice(
  devices: ReadonlyArray<IncomingDevice>,
  previous: ReadonlySet<string> | null,
  showGuide: boolean,
  goal: AccessGoal,
  method: AccessMethod,
): IncomingDevice | undefined {
  if (!previous || !showGuide || goal === "control-computer") return;
  return devices.find(
    (device) =>
      device.method === method &&
      !previous.has(device.key) &&
      (device.connected || device.kind === "account"),
  );
}
