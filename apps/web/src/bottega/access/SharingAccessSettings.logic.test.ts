/**
 * [INPUT]: Saved routes and device additions from access snapshots.
 * [OUTPUT]: Checks device direction and which event can finish incoming setup.
 * [POS]: Unit tests for the Sharing & access page decisions.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BearerConnectionTarget,
  PrimaryConnectionTarget,
  RelayConnectionTarget,
  type ConnectionCatalogEntry,
} from "@t3tools/client-runtime/connection";
import { AuthStandardClientScopes, type AuthClientSession } from "@t3tools/contracts/auth";
import { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { expect, it } from "vite-plus/test";
import { incomingDevices } from "./accessState";
import {
  availableAccountComputers,
  controlledComputers,
  findNewIncomingDevice,
  hasSharingSetup,
} from "./SharingAccessSettings.logic";

function environment(
  target: ConnectionCatalogEntry["target"],
  alternateRoutes: ConnectionCatalogEntry["alternateRoutes"] = [],
) {
  return { entry: { target, profile: Option.none(), enabled: true, alternateRoutes } };
}

it("keeps local backends out and keeps a direct route after account sign-out", () => {
  const local = environment(
    new PrimaryConnectionTarget({
      environmentId: EnvironmentId.make("local"),
      label: "This computer",
      httpBaseUrl: "http://127.0.0.1:3773",
      wsBaseUrl: "ws://127.0.0.1:3773",
    }),
  );
  const localBackend = environment(
    new BearerConnectionTarget({
      environmentId: EnvironmentId.make("local-backend"),
      label: "Local backend",
      connectionId: "local:secondary",
    }),
  );
  const relayOnly = environment(
    new RelayConnectionTarget({
      environmentId: EnvironmentId.make("relay-only"),
      label: "Remote computer",
    }),
  );
  const dualTarget = { environmentId: EnvironmentId.make("dual"), label: "Home computer" };
  const dual = environment(new RelayConnectionTarget(dualTarget), [
    {
      target: new BearerConnectionTarget({ ...dualTarget, connectionId: "wifi-route" }),
      profile: Option.none(),
    },
  ]);
  const saved = [local, localBackend, relayOnly, dual];

  expect(controlledComputers(saved, true)).toEqual([relayOnly, dual]);
  expect(controlledComputers(saved, false)).toEqual([dual]);
});

const issuedAt = DateTime.makeUnsafe("2026-01-01T00:00:00Z");
function session(
  id: string,
  options: Partial<Pick<AuthClientSession, "subject" | "connected">> = {},
): AuthClientSession {
  return {
    sessionId: AuthSessionId.make(id),
    subject: "browser",
    method: "browser-session-cookie",
    client: { deviceType: "desktop" },
    scopes: AuthStandardClientScopes,
    issuedAt,
    expiresAt: DateTime.add(issuedAt, { hours: 1 }),
    lastConnectedAt: issuedAt,
    connected: true,
    current: false,
    ...options,
  };
}

it("finishes only for a new incoming device connected by the selected method", () => {
  const known = session("already-connected");
  const snapshot = { clientSessions: [known], connectDevices: [], pairingLinks: [] };
  const previous = new Set(incomingDevices(snapshot, false).map(({ key }) => key));
  const unrelated = [
    known,
    session("relay-client", { subject: "cloud-connect" }),
    session("wifi-offline", { connected: false }),
  ];
  const waiting = incomingDevices({ ...snapshot, clientSessions: unrelated }, false);
  expect(findNewIncomingDevice(waiting, previous, true, "phone", "wifi")).toBeUndefined();

  const paired = incomingDevices(
    { ...snapshot, clientSessions: [...unrelated, session("wifi-connected")] },
    false,
  );
  expect(findNewIncomingDevice(paired, null, true, "phone", "wifi")).toBeUndefined();
  expect(findNewIncomingDevice(paired, previous, true, "control-computer", "wifi")).toBeUndefined();
  expect(findNewIncomingDevice(paired, previous, true, "phone", "wifi")?.key).toBe(
    "wifi-connected",
  );
});

it("finishes Connect setup for newly approved trust before a socket is online", () => {
  const devices = incomingDevices(
    {
      clientSessions: [],
      pairingLinks: [],
      connectDevices: [
        { proofKeyThumbprint: "new-trust", verificationCode: "ABCD", approvedAt: issuedAt },
      ],
    },
    false,
  );
  expect(findNewIncomingDevice(devices, new Set(), true, "phone", "connect")?.key).toBe(
    "new-trust",
  );
});

it("treats a joined host or discovered account computer as set up so management opens instead of onboarding", () => {
  expect(
    hasSharingSetup({
      incomingCount: 0,
      outboundCount: 0,
      remote: false,
      hostAccountJoined: false,
      accountComputerCount: 0,
    }),
  ).toBe(false);

  expect(
    hasSharingSetup({
      incomingCount: 0,
      outboundCount: 0,
      remote: false,
      hostAccountJoined: true,
      accountComputerCount: 0,
    }),
  ).toBe(true);

  expect(
    hasSharingSetup({
      incomingCount: 0,
      outboundCount: 0,
      remote: false,
      hostAccountJoined: false,
      accountComputerCount: 1,
    }),
  ).toBe(true);

  expect(
    hasSharingSetup({
      incomingCount: 0,
      outboundCount: 1,
      remote: true,
      hostAccountJoined: false,
      accountComputerCount: 2,
    }),
  ).toBe(false);
});

it("lists other computers discovered on the account while excluding this computer and already-connected ones", () => {
  const localId = EnvironmentId.make("local-mac");
  const connectedId = EnvironmentId.make("connected-mac");
  const availableId = EnvironmentId.make("office-mac");
  const discovered = [
    { environment: { environmentId: localId, label: "This Mac" }, availability: "online" as const },
    {
      environment: { environmentId: connectedId, label: "Studio Mac" },
      availability: "online" as const,
    },
    {
      environment: { environmentId: availableId, label: "Office MacBook" },
      availability: "online" as const,
    },
  ];

  expect(availableAccountComputers(discovered, localId, [{ environmentId: connectedId }])).toEqual([
    discovered[2],
  ]);
  expect(availableAccountComputers(discovered, null, [])).toEqual(discovered);
});
