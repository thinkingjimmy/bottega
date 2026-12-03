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
  type AuthAccessSnapshot,
  type AuthClientMetadata,
  type AuthClientSession,
  type AuthConnectDevice,
  type AuthGrantScope,
  type EnvironmentId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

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
  readonly canChangeWifi: boolean;
  readonly wifiEnabled: boolean;
}): {
  readonly activeGoal: AccessGoal;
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
  const activeMethod: AccessMethod = !input.accountAvailable
    ? "wifi"
    : !wifiPossible
      ? "connect"
      : input.route;
  return { activeGoal, wifiPossible, activeMethod };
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

export function sharingClientMetadata(value: {
  readonly client?: AuthClientMetadata | undefined;
}): AuthClientMetadata | undefined {
  // oxlint-disable-next-line t3code/no-rpc-permission-bypass -- The access snapshot field contains device metadata.
  return value.client;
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

export function incomingDevices(
  snapshot: AuthAccessSnapshot | null,
  includeCurrent: boolean,
): ReadonlyArray<IncomingDevice> {
  const sessions =
    snapshot?.clientSessions.filter(({ current }) => includeCurrent || !current) ?? [];
  const trusted = snapshot?.connectDevices ?? [];
  const relaySessions = sessions.filter(({ subject }) => subject === "cloud-connect");
  const represented = new Set<AuthClientSession>();
  const devices: IncomingDevice[] = trusted.map((device) => {
    const metadata = sharingClientMetadata(device);
    const matching = relaySessions.filter((row) =>
      sameClient(sharingClientMetadata(row), metadata),
    );
    const [session] = matching;
    const uniqueSession =
      session !== undefined &&
      matching.length === 1 &&
      trusted.filter((row) => sameClient(sharingClientMetadata(row), metadata)).length === 1
        ? session
        : undefined;
    if (uniqueSession) represented.add(uniqueSession);
    return {
      key: device.proofKeyThumbprint,
      kind: "account",
      device,
      metadata,
      method: "connect",
      permission: uniqueSession
        ? permissionPreset(uniqueSession.permissions ?? uniqueSession.scopes)
        : "standard",
      lastActivity: DateTime.toEpochMillis(uniqueSession?.lastConnectedAt ?? device.approvedAt),
      connected: uniqueSession?.connected ?? false,
      current: uniqueSession?.current ?? false,
    };
  });
  for (const session of sessions) {
    if (represented.has(session)) continue;
    const metadata = sharingClientMetadata(session);
    const method =
      session.subject === "cloud-connect"
        ? "connect"
        : metadata?.deviceType === "bot"
          ? "app"
          : "wifi";
    devices.push({
      key: session.sessionId,
      kind: "session",
      session,
      metadata,
      method,
      permission: permissionPreset(session.permissions ?? session.scopes),
      lastActivity:
        session.lastConnectedAt === null ? null : DateTime.toEpochMillis(session.lastConnectedAt),
      connected: session.connected,
      current: session.current,
    });
  }
  return devices.sort((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0));
}
