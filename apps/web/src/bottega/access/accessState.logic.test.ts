/**
 * [INPUT]: Account trust and active session snapshots from one environment.
 * [OUTPUT]: Checks device identity, permission attribution, and available guide routes.
 * [POS]: Unit tests for sharing device identity.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AuthOrchestrationReadScope,
  AuthStandardClientScopes,
  type AuthClientSession,
} from "@t3tools/contracts/auth";
import { AuthSessionId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";
import { incomingDevices, resolveGuideSelection } from "./accessState";

it("merges a uniquely matched Connect session and keeps ambiguous and current sessions visible as requested", () => {
  const approvedAt = DateTime.makeUnsafe("2026-12-02T00:00:00Z");
  const lastConnectedAt = DateTime.makeUnsafe("2026-12-02T01:00:00Z");
  const client = { label: "Phone", deviceType: "mobile" } as const;
  const device = {
    proofKeyThumbprint: "phone-key",
    verificationCode: "phone-code",
    client,
    approvedAt,
  };
  const session: AuthClientSession = {
    sessionId: AuthSessionId.make("phone-session"),
    subject: "cloud-connect",
    method: "dpop-access-token",
    client,
    scopes: AuthStandardClientScopes,
    permissions: [AuthOrchestrationReadScope],
    issuedAt: approvedAt,
    expiresAt: lastConnectedAt,
    lastConnectedAt,
    connected: true,
    current: false,
  };
  const snapshot = { connectDevices: [device], clientSessions: [session], pairingLinks: [] };
  expect(incomingDevices(snapshot, false)).toMatchObject([
    { key: "phone-key", kind: "account", connected: true, permission: "read-only" },
  ]);
  const another = { ...session, sessionId: AuthSessionId.make("other-session"), current: true };
  expect(incomingDevices({ ...snapshot, clientSessions: [session, another] }, false)).toHaveLength(
    1,
  );
  expect(incomingDevices({ ...snapshot, clientSessions: [session, another] }, true)).toMatchObject([
    { key: "phone-session", kind: "session", permission: "read-only" },
    { key: "other-session", kind: "session", current: true },
    { key: "phone-key", kind: "account", connected: false },
  ]);

  const connect = {
    ...session,
    proofKeyThumbprint: device.proofKeyThumbprint,
    client: { ...client, label: "Bottega Connect" },
  };
  const renewed = {
    ...connect,
    sessionId: another.sessionId,
    connected: false,
    current: true,
    lastConnectedAt: approvedAt,
  };
  const secondPhone = { ...device, proofKeyThumbprint: "second-phone" };
  const phones = {
    ...snapshot,
    connectDevices: [device, secondPhone],
    clientSessions: [renewed, connect],
  };
  expect(incomingDevices(phones, true)).toMatchObject([
    {
      key: device.proofKeyThumbprint,
      kind: "account",
      metadata: client,
      current: true,
      connected: true,
      lastActivity: lastConnectedAt.epochMilliseconds,
      permission: "read-only",
    },
    { key: secondPhone.proofKeyThumbprint, connected: false, current: false },
  ]);
  expect(incomingDevices(phones, false).map(({ key }) => key)).toEqual([
    secondPhone.proofKeyThumbprint,
  ]);
});

it("keeps the guide on a route usable by the selected environment", () => {
  const local = {
    goal: "phone",
    route: "wifi",
    hosted: false,
    remote: false,
    incomingBlocked: false,
    accountAvailable: true,
    canChangeWifi: false,
    wifiEnabled: false,
  } as const;
  expect(resolveGuideSelection(local)).toMatchObject({
    activeGoal: "phone",
    activeMethod: "connect",
  });
  expect(resolveGuideSelection({ ...local, wifiEnabled: true }).activeMethod).toBe("wifi");
  expect(resolveGuideSelection({ ...local, hosted: true }).activeGoal).toBe("control-computer");
  expect(resolveGuideSelection({ ...local, incomingBlocked: true }).activeGoal).toBe(
    "control-computer",
  );
  expect(
    resolveGuideSelection({
      ...local,
      goal: "control-computer",
      route: "connect",
      remote: true,
      accountAvailable: false,
    }),
  ).toMatchObject({ activeGoal: "phone", activeMethod: "wifi" });
});
