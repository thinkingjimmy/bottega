/**
 * [INPUT]: Saved environment routes, relay-discovered account computers, and the latest sharing device snapshot.
 * [OUTPUT]: Computers available to control, page setup-vs-management gating, and the new device that can finish the guide.
 * [POS]: Device direction, discovery filtering, and completion rules for Sharing & access.
 * [PROTOCOL]: Update this header when making changes.
 */

import { connectionRoutes, type ConnectionCatalogEntry } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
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

/**
 * Show the management surface once this computer has joined an account, has any connected device
 * or controlled computer, or sees another computer available on the signed-in account.
 */
export function hasSharingSetup(input: {
  readonly incomingCount: number;
  readonly outboundCount: number;
  readonly remote: boolean;
  readonly hostAccountJoined: boolean;
  readonly accountComputerCount: number;
}): boolean {
  return (
    input.incomingCount > 0 ||
    (!input.remote && input.outboundCount > 0) ||
    input.hostAccountJoined ||
    (!input.remote && input.accountComputerCount > 0)
  );
}

export function availableAccountComputers<
  T extends { readonly environment: { readonly environmentId: EnvironmentId } },
>(
  discovered: ReadonlyArray<T>,
  localId: EnvironmentId | null,
  outbound: ReadonlyArray<{ readonly environmentId: EnvironmentId }>,
): ReadonlyArray<T> {
  const outboundIds = new Set(outbound.map(({ environmentId }) => environmentId));
  return discovered.filter(
    ({ environment }) =>
      environment.environmentId !== localId && !outboundIds.has(environment.environmentId),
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
