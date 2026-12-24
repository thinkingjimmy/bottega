/**
 * [INPUT]: Access snapshots and client permission scopes.
 * [OUTPUT]: Device rows, permission presets, and the guide goal and method types.
 * [POS]: Shared access data for the onboarding and management views.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AuthDiagnosticsReadScope,
  AuthFilesystemReadScope,
  AuthOrchestrationReadScope,
  AuthStandardClientScopes,
  AuthTerminalReadScope,
  CLOUD_CONNECT_SUBJECT,
  type AuthAccessSnapshot,
  type AuthClientMetadata,
  type AuthClientSession,
  type AuthConnectDevice,
  type AuthGrantScope,
} from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

export type AccessGoal = "phone" | "allow-computer" | "control-computer";
export type AccessMethod = "connect" | "wifi";
export type PermissionPreset = "standard" | "read-only" | "custom";

export interface GuideDraft {
  readonly adding: boolean;
  readonly goal: AccessGoal;
  readonly route: AccessMethod;
}

export function resolveGuideSelection(input: {
  readonly goal: AccessGoal;
  readonly route: AccessMethod;
  readonly hosted: boolean;
  readonly remote: boolean;
  readonly incomingBlocked: boolean;
  readonly accountAvailable: boolean;
  readonly incomingAccountActive?: boolean;
  readonly canChangeWifi: boolean;
  readonly wifiEnabled: boolean;
}): {
  readonly activeGoal: AccessGoal;
  readonly accountAvailable: boolean;
  readonly wifiPossible: boolean;
  readonly activeMethod: AccessMethod;
} {
  const activeGoal: AccessGoal =
    input.hosted || (input.incomingBlocked && input.goal !== "control-computer")
      ? "control-computer"
      : input.remote && input.goal === "control-computer"
        ? "phone"
        : input.goal;
  const wifiPossible =
    activeGoal === "control-computer" || input.canChangeWifi || input.wifiEnabled;
  const accountAvailable =
    input.accountAvailable ||
    (activeGoal !== "control-computer" && input.incomingAccountActive === true);
  const activeMethod: AccessMethod = !accountAvailable
    ? "wifi"
    : !wifiPossible
      ? "connect"
      : input.route;
  return { activeGoal, accountAvailable, wifiPossible, activeMethod };
}

export const SHARING_OAUTH_CALLBACK = "sharingOAuth";

export function sharingConnectIntentKey(environmentId: EnvironmentId): string {
  return `bottega.sharing.connect.${environmentId}`;
}

const guideKey = (environmentId: EnvironmentId | null) =>
  `bottega.sharing.guide.${environmentId ?? "client"}`;

export function hasPendingSharingAuth(environmentId: EnvironmentId | null): boolean {
  try {
    if (new URLSearchParams(window.location.search).get(SHARING_OAUTH_CALLBACK) === "1") {
      return true;
    }
    return (
      environmentId !== null &&
      sessionStorage.getItem(sharingConnectIntentKey(environmentId)) === "1"
    );
  } catch {
    return false;
  }
}

export function readGuideDraft(environmentId: EnvironmentId | null): GuideDraft | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(guideKey(environmentId)) ?? "null");
    if (!raw || typeof raw !== "object") return null;
    const goal = raw.goal;
    const route = raw.route;
    if (
      (goal !== "phone" && goal !== "allow-computer" && goal !== "control-computer") ||
      (route !== "connect" && route !== "wifi")
    ) {
      return null;
    }
    return { adding: raw.adding === true, goal, route };
  } catch {
    return null;
  }
}

export function saveGuideDraft(
  environmentId: EnvironmentId | null,
  draft: GuideDraft | null,
): void {
  try {
    if (!draft) sessionStorage.removeItem(guideKey(environmentId));
    else sessionStorage.setItem(guideKey(environmentId), JSON.stringify(draft));
  } catch {
    // Session storage can be disabled in private web contexts.
  }
}

export interface WifiGrant {
  readonly preset: PermissionPreset;
  readonly label: string;
  readonly scopes: ReadonlyArray<AuthGrantScope>;
}

export const READ_ONLY_SCOPES = [
  AuthOrchestrationReadScope,
  AuthFilesystemReadScope,
  AuthDiagnosticsReadScope,
  AuthTerminalReadScope,
] as const;

function permissionPreset(scopes: ReadonlyArray<string>): PermissionPreset {
  const granted = new Set(scopes);
  if (
    granted.size === AuthStandardClientScopes.length &&
    AuthStandardClientScopes.every((scope) => granted.has(scope))
  )
    return "standard";
  if (
    granted.size > 0 &&
    [...granted].every((scope) => READ_ONLY_SCOPES.some((value) => value === scope))
  ) {
    return "read-only";
  }
  return "custom";
}

export type IncomingDevice = {
  readonly key: string;
  readonly method: AccessMethod | "app";
  readonly metadata: AuthClientMetadata | undefined;
  readonly permission: PermissionPreset;
  readonly lastActivity: number | null;
  readonly connected: boolean;
  readonly current: boolean;
} & (
  | { readonly kind: "session"; readonly session: AuthClientSession }
  | { readonly kind: "account"; readonly device: AuthConnectDevice }
);

export function sharingClientMetadata(value?: {
  readonly client?: AuthClientMetadata | undefined;
}): AuthClientMetadata | undefined {
  // oxlint-disable-next-line t3code/no-rpc-permission-bypass -- The access snapshot field contains device metadata.
  return value?.client;
}

function sameClient(a: AuthClientMetadata | undefined, b: AuthClientMetadata | undefined) {
  return (
    a !== undefined &&
    b !== undefined &&
    a.label === b.label &&
    a.os === b.os &&
    a.browser === b.browser &&
    a.deviceType === b.deviceType &&
    a.ipAddress === b.ipAddress
  );
}

function deviceActivity(sessions: ReadonlyArray<AuthClientSession>, fallback: number | null) {
  let lastActivity = fallback;
  for (const session of sessions) {
    if (session.lastConnectedAt !== null) {
      lastActivity = Math.max(lastActivity ?? 0, session.lastConnectedAt.epochMilliseconds);
    }
  }
  return {
    connected: sessions.some((session) => session.connected),
    current: sessions.some((session) => session.current),
    lastActivity,
    permission: sessions.length
      ? permissionPreset(sessions.flatMap((session) => session.permissions ?? session.scopes))
      : ("standard" as const),
  };
}

export function incomingDevices(
  snapshot: AuthAccessSnapshot | null,
  includeCurrent: boolean,
): ReadonlyArray<IncomingDevice> {
  // Keep the current device's keyed sessions together until the whole device can be filtered.
  const sessions =
    snapshot?.clientSessions.filter(
      (row) =>
        includeCurrent ||
        !row.current ||
        (row.subject === CLOUD_CONNECT_SUBJECT && row.proofKeyThumbprint !== undefined),
    ) ?? [];
  const trusted = snapshot?.connectDevices ?? [];
  const relaySessions = sessions.filter(({ subject }) => subject === CLOUD_CONNECT_SUBJECT);
  const sessionsByKey = new Map<string, AuthClientSession[]>();
  for (const session of relaySessions) {
    if (!session.proofKeyThumbprint) continue;
    const group = sessionsByKey.get(session.proofKeyThumbprint);
    if (group) group.push(session);
    else sessionsByKey.set(session.proofKeyThumbprint, [session]);
  }
  const legacySessions = relaySessions.filter((session) => !session.proofKeyThumbprint);
  const represented = new Set<AuthClientSession>();
  const devices: IncomingDevice[] = trusted.map((device) => {
    const metadata = sharingClientMetadata(device);
    let matching = sessionsByKey.get(device.proofKeyThumbprint);
    if (!matching) {
      // Older hosts omit the session key. Only use a description that has one match on both sides.
      const candidates = legacySessions.filter((row) =>
        sameClient(sharingClientMetadata(row), metadata),
      );
      matching =
        candidates.length === 1 &&
        trusted.filter((row) => sameClient(sharingClientMetadata(row), metadata)).length === 1
          ? candidates
          : [];
    }
    for (const session of matching) represented.add(session);
    return {
      key: device.proofKeyThumbprint,
      kind: "account",
      device,
      metadata: metadata ?? sharingClientMetadata(matching[0]),
      method: "connect",
      ...deviceActivity(matching, device.approvedAt.epochMilliseconds),
    };
  });
  for (const session of sessions) {
    if (represented.has(session)) continue;
    const metadata = sharingClientMetadata(session);
    const connectKey =
      session.subject === CLOUD_CONNECT_SUBJECT ? session.proofKeyThumbprint : undefined;
    const group = (connectKey && sessionsByKey.get(connectKey)) || [session];
    for (const member of group) represented.add(member);
    const method =
      session.subject === CLOUD_CONNECT_SUBJECT
        ? "connect"
        : metadata?.deviceType === "bot"
          ? "app"
          : "wifi";
    devices.push({
      key: connectKey ?? session.sessionId,
      kind: "session",
      session,
      metadata,
      method,
      ...deviceActivity(group, null),
    });
  }
  return devices
    .filter((device) => includeCurrent || !device.current)
    .sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0));
}
