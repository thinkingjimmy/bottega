/**
 * [INPUT]: Host and peer PeerLink summaries, authoritative AuthAccessSnapshots per receiver, same-account Connect membership, capabilities, and Connect direction state.
 * [OUTPUT]: Pure unified row models and revocation orchestration for cross-computer agent handoff & delegation inside Bottega Connect.
 * [POS]: Shared domain logic for Web/Desktop ConnectDeviceDetailPanel and ConnectSettingsPage delegation controls.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  extractIncomingPeerLinkSessionsFromSnapshot,
  isReceiverRevocationConfirmed,
  isSameAccountConnectEnvironment,
  revokePeerLinkSessionsWithFallback,
  type ConnectPeerUnlinkOutcome,
  type SameAccountConnectScope,
} from "@t3tools/client-runtime/bottega/connect-delegation";
import { peerLinkHealth } from "@t3tools/client-runtime/state/peerLinks";
import type { AuthMcpClientAccess } from "@t3tools/contracts/auth";
import type { AuthSessionId, EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PeerLinkSummary } from "@t3tools/contracts/peerLink";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import type { ConnectDeviceRole, ConnectDirection } from "@t3tools/shared/bottega/connect";
import * as DateTime from "effect/DateTime";

export { extractIncomingPeerLinkSessionsFromSnapshot };

/** Safe default when turning on cross-computer agent delegation in Connect. */
export const DEFAULT_CONNECT_DELEGATION_ACCESS: AuthMcpClientAccess = "approval-required";

export type ConnectDelegationHealthKind =
  | "off"
  | "ready"
  | "expiring"
  | "unreachable"
  | "failing"
  | "expired"
  | "revoked"
  | "linked-offline";

export type ConnectDelegationRowRelation = "host-to-peer" | "peer-to-host" | "peer-to-peer";

export interface ConnectDelegationDirectionState {
  readonly enabled: boolean;
  readonly health: ConnectDelegationHealthKind;
  readonly access: AuthMcpClientAccess | null;
  readonly expiresInDays: number | null;
  readonly detail: string | null;
  /** Whether this client can turn this direction on or renew it with zero pairing codes. */
  readonly canEnable: boolean;
  /** Whether this client can turn this direction off or revoke its active session. */
  readonly canDisable: boolean;
  /** Whether this client can change the granted access level right now. */
  readonly canChangeAccess: boolean;
  /** Active incoming peer-link bot sessions on the receiver that can be revoked even when the source is offline. */
  readonly revocableSessionIds: ReadonlyArray<AuthSessionId>;
}

export interface ConnectDelegationRow {
  readonly id: string;
  readonly relation: ConnectDelegationRowRelation;
  readonly sourceEnvironmentId: EnvironmentId;
  readonly sourceName: string;
  readonly targetEnvironmentId: EnvironmentId;
  readonly targetName: string;
  readonly targetOnline: boolean;
  readonly directionAllowed: boolean;
  readonly state: ConnectDelegationDirectionState;
}

export interface ConnectDelegationMachineInfo {
  readonly environmentId: EnvironmentId;
  readonly name: string;
  readonly role: ConnectDeviceRole;
  readonly online: boolean;
  readonly connected: boolean;
  readonly compatible: boolean;
  readonly pendingApproval: boolean;
  readonly direction: ConnectDirection;
  readonly offersLinks: boolean;
  readonly canWriteAccess: boolean;
  readonly hasReachableUrls: boolean;
}

/** Map of receiver environmentId -> (source environmentId -> active incoming peer-link bot sessionIds). */
export type IncomingPeerLinkSessionsByHost = ReadonlyMap<
  EnvironmentId,
  ReadonlyMap<EnvironmentId, ReadonlyArray<AuthSessionId>>
>;

export function resolveConnectDelegationDirection(input: {
  readonly link: PeerLinkSummary | null;
  readonly now: DateTime.Utc;
  readonly canCreateLink: boolean;
  readonly canUnlinkSource: boolean;
  readonly receiverSessionsLoaded: boolean;
  readonly receiverSessionIds: ReadonlyArray<AuthSessionId>;
  readonly canRevokeAtReceiver: boolean;
}): ConnectDelegationDirectionState {
  const {
    link,
    now,
    canCreateLink,
    canUnlinkSource,
    receiverSessionsLoaded,
    receiverSessionIds,
    canRevokeAtReceiver,
  } = input;
  const canDisableViaReceiver = canRevokeAtReceiver && receiverSessionIds.length > 0;

  if (link === null) {
    if (receiverSessionIds.length > 0) {
      return {
        enabled: true,
        health: "linked-offline",
        access: null,
        expiresInDays: null,
        detail: null,
        canEnable: canCreateLink,
        canDisable: canDisableViaReceiver,
        canChangeAccess: false,
        revocableSessionIds: receiverSessionIds,
      };
    }
    return {
      enabled: false,
      health: "off",
      access: null,
      expiresInDays: null,
      detail: null,
      canEnable: canCreateLink,
      canDisable: false,
      canChangeAccess: false,
      revocableSessionIds: [],
    };
  }

  const health = peerLinkHealth(link, now);
  const canDisable = canUnlinkSource || canDisableViaReceiver;
  if (health.kind === "expired") {
    return {
      enabled: true,
      health: "expired",
      access: link.access,
      expiresInDays: null,
      detail: null,
      canEnable: canCreateLink,
      canDisable,
      canChangeAccess: canCreateLink,
      revocableSessionIds: receiverSessionIds,
    };
  }
  if (health.kind === "unreachable") {
    return {
      enabled: true,
      health: "unreachable",
      access: link.access,
      expiresInDays: null,
      detail: health.detail,
      canEnable: canCreateLink,
      canDisable,
      canChangeAccess: canCreateLink,
      revocableSessionIds: receiverSessionIds,
    };
  }
  if (health.kind === "failing") {
    return {
      enabled: true,
      health: "failing",
      access: link.access,
      expiresInDays: null,
      detail: health.detail,
      canEnable: canCreateLink,
      canDisable,
      canChangeAccess: canCreateLink,
      revocableSessionIds: receiverSessionIds,
    };
  }
  if (receiverSessionsLoaded && receiverSessionIds.length === 0) {
    return {
      enabled: true,
      health: "revoked",
      access: link.access,
      expiresInDays: null,
      detail: null,
      canEnable: canCreateLink,
      canDisable,
      canChangeAccess: canCreateLink,
      revocableSessionIds: [],
    };
  }
  return {
    enabled: true,
    health: health.expiresInDays === null ? "ready" : "expiring",
    access: link.access,
    expiresInDays: health.expiresInDays,
    detail: null,
    canEnable: canCreateLink,
    canDisable,
    canChangeAccess: canCreateLink,
    revocableSessionIds: receiverSessionIds,
  };
}

/**
 * Builds unified Agent handoff & delegation rows for the selected Connect device across Desktop,
 * controller-only Desktop, and Hosted Web. Creation enforces same-account Connect membership while
 * existing links and incoming bot sessions stay visible and revocable regardless of role or account.
 */
export function resolveConnectDelegationRows(input: {
  readonly selected: ConnectDelegationMachineInfo | null;
  readonly primary: ConnectDelegationMachineInfo | null;
  readonly peers: ReadonlyArray<ConnectDelegationMachineInfo>;
  readonly hostControllerOnly: boolean;
  readonly now: DateTime.Utc;
  readonly sameAccountScope: SameAccountConnectScope;
  /** Outgoing links held by the local primary host (`primary.environmentId`). */
  readonly primaryLinks: ReadonlyArray<PeerLinkSummary>;
  /** Outgoing links held by `selected.environmentId` (when different from primary). */
  readonly selectedLinks: ReadonlyArray<PeerLinkSummary>;
  /** Loaded receiver session maps keyed by receiver environmentId. */
  readonly incomingSessionsByHost: IncomingPeerLinkSessionsByHost;
}): ReadonlyArray<ConnectDelegationRow> {
  const { selected, primary, peers, hostControllerOnly, now, sameAccountScope } = input;
  if (selected === null) return [];

  const enforceSameAccount = isHidden("non-account-pairing");
  const isSameAccountPair = (sourceId: EnvironmentId, targetId: EnvironmentId): boolean =>
    !enforceSameAccount ||
    (isSameAccountConnectEnvironment(sourceId, sameAccountScope) &&
      isSameAccountConnectEnvironment(targetId, sameAccountScope));

  const receiverSessionsFor = (
    receiverId: EnvironmentId,
    sourceId: EnvironmentId,
  ): {
    readonly loaded: boolean;
    readonly sessionIds: ReadonlyArray<AuthSessionId>;
  } => {
    const bySource = input.incomingSessionsByHost.get(receiverId);
    if (bySource === undefined) return { loaded: false, sessionIds: [] };
    return { loaded: true, sessionIds: bySource.get(sourceId) ?? [] };
  };

  const peerById = new Map<EnvironmentId, ConnectDelegationMachineInfo>(
    peers.map((peer) => [peer.environmentId, peer]),
  );
  const primaryLinkById = new Map(input.primaryLinks.map((link) => [link.environmentId, link]));
  const selectedLinkById = new Map(input.selectedLinks.map((link) => [link.environmentId, link]));

  const rows: ConnectDelegationRow[] = [];
  const seenRowIds = new Set<string>();
  const pushRow = (row: ConnectDelegationRow) => {
    if (seenRowIds.has(row.id)) return;
    seenRowIds.add(row.id);
    rows.push(row);
  };

  const isSelectedPrimary = primary !== null && selected.environmentId === primary.environmentId;
  const isPeerMachineRole = (role: ConnectDeviceRole) => role === "computer" || role === "server";

  // 1. Selecting the local primary host ("This computer") manages primary -> every peer computer
  // plus any incoming revocable sessions on primary.
  if (isSelectedPrimary && primary !== null) {
    if (!hostControllerOnly) {
      for (const peer of peers) {
        if (!isPeerMachineRole(peer.role) || peer.environmentId === primary.environmentId) continue;
        const link = primaryLinkById.get(peer.environmentId) ?? null;
        const receiver = receiverSessionsFor(peer.environmentId, primary.environmentId);
        const outgoingAllowed = peer.direction === "both" || peer.direction === "outgoing";
        const canCreate =
          peer.compatible &&
          !peer.pendingApproval &&
          outgoingAllowed &&
          primary.offersLinks &&
          primary.canWriteAccess &&
          peer.connected &&
          peer.canWriteAccess &&
          peer.hasReachableUrls &&
          isSameAccountPair(primary.environmentId, peer.environmentId);
        const state = resolveConnectDelegationDirection({
          link,
          now,
          canCreateLink: canCreate,
          canUnlinkSource: primary.canWriteAccess,
          receiverSessionsLoaded: receiver.loaded,
          receiverSessionIds: receiver.sessionIds,
          canRevokeAtReceiver: peer.connected && peer.canWriteAccess,
        });
        const configurable =
          peer.compatible &&
          !peer.pendingApproval &&
          peer.direction !== "disconnected" &&
          primary.offersLinks &&
          isSameAccountPair(primary.environmentId, peer.environmentId);
        if (state.enabled || configurable) {
          pushRow({
            id: `${primary.environmentId}->${peer.environmentId}`,
            relation: "host-to-peer",
            sourceEnvironmentId: primary.environmentId,
            sourceName: primary.name,
            targetEnvironmentId: peer.environmentId,
            targetName: peer.name,
            targetOnline: peer.online,
            directionAllowed: outgoingAllowed,
            state,
          });
        }
      }
    }
    for (const link of input.primaryLinks) {
      const id = `${primary.environmentId}->${link.environmentId}`;
      if (seenRowIds.has(id)) continue;
      const peer = peerById.get(link.environmentId);
      const receiver = receiverSessionsFor(link.environmentId, primary.environmentId);
      const state = resolveConnectDelegationDirection({
        link,
        now,
        canCreateLink: false,
        canUnlinkSource: primary.canWriteAccess,
        receiverSessionsLoaded: receiver.loaded,
        receiverSessionIds: receiver.sessionIds,
        canRevokeAtReceiver: peer !== undefined && peer.connected && peer.canWriteAccess,
      });
      pushRow({
        id,
        relation: "host-to-peer",
        sourceEnvironmentId: primary.environmentId,
        sourceName: primary.name,
        targetEnvironmentId: link.environmentId,
        targetName: peer?.name ?? link.label,
        targetOnline: peer?.online ?? false,
        directionAllowed: true,
        state,
      });
    }
    const primaryIncoming = input.incomingSessionsByHost.get(primary.environmentId);
    if (primaryIncoming !== undefined) {
      for (const [sourceEnvId, sessionIds] of primaryIncoming) {
        if (sessionIds.length === 0 || sourceEnvId === primary.environmentId) continue;
        const id = `${sourceEnvId}->${primary.environmentId}`;
        if (seenRowIds.has(id)) continue;
        const sourcePeer = peerById.get(sourceEnvId);
        const state = resolveConnectDelegationDirection({
          link: null,
          now,
          canCreateLink: false,
          canUnlinkSource:
            sourcePeer !== undefined && sourcePeer.connected && sourcePeer.canWriteAccess,
          receiverSessionsLoaded: true,
          receiverSessionIds: sessionIds,
          canRevokeAtReceiver: primary.canWriteAccess,
        });
        pushRow({
          id,
          relation: "peer-to-host",
          sourceEnvironmentId: sourceEnvId,
          sourceName: sourcePeer?.name ?? sourceEnvId,
          targetEnvironmentId: primary.environmentId,
          targetName: primary.name,
          targetOnline: primary.online,
          directionAllowed: true,
          state,
        });
      }
    }
    return rows;
  }

  // 2. Selecting a peer device on Desktop with a local primary host: primary <-> selected.
  if (primary !== null && selected.environmentId !== primary.environmentId) {
    const outgoingLink = primaryLinkById.get(selected.environmentId) ?? null;
    const outgoingReceiver = receiverSessionsFor(selected.environmentId, primary.environmentId);
    const outgoingAllowed = selected.direction === "both" || selected.direction === "outgoing";
    const outgoingCanCreate =
      isPeerMachineRole(selected.role) &&
      selected.compatible &&
      !selected.pendingApproval &&
      !hostControllerOnly &&
      outgoingAllowed &&
      primary.offersLinks &&
      primary.canWriteAccess &&
      selected.connected &&
      selected.canWriteAccess &&
      selected.hasReachableUrls &&
      isSameAccountPair(primary.environmentId, selected.environmentId);
    const outgoingState = resolveConnectDelegationDirection({
      link: outgoingLink,
      now,
      canCreateLink: outgoingCanCreate,
      canUnlinkSource: primary.canWriteAccess,
      receiverSessionsLoaded: outgoingReceiver.loaded,
      receiverSessionIds: outgoingReceiver.sessionIds,
      canRevokeAtReceiver: selected.connected && selected.canWriteAccess,
    });
    const outgoingConfigurable =
      isPeerMachineRole(selected.role) &&
      selected.compatible &&
      !selected.pendingApproval &&
      !hostControllerOnly &&
      selected.direction !== "disconnected" &&
      primary.offersLinks &&
      isSameAccountPair(primary.environmentId, selected.environmentId);
    if (outgoingState.enabled || outgoingConfigurable) {
      pushRow({
        id: `${primary.environmentId}->${selected.environmentId}`,
        relation: "host-to-peer",
        sourceEnvironmentId: primary.environmentId,
        sourceName: primary.name,
        targetEnvironmentId: selected.environmentId,
        targetName: selected.name,
        targetOnline: selected.online,
        directionAllowed: outgoingAllowed,
        state: outgoingState,
      });
    }

    const incomingLink = selectedLinkById.get(primary.environmentId) ?? null;
    const incomingReceiver = receiverSessionsFor(primary.environmentId, selected.environmentId);
    const incomingAllowed =
      !hostControllerOnly &&
      (selected.direction === "both" ||
        selected.direction === "incoming" ||
        (selected.role === "server" && selected.direction === "outgoing"));
    const incomingCanCreate =
      isPeerMachineRole(selected.role) &&
      selected.compatible &&
      !selected.pendingApproval &&
      incomingAllowed &&
      selected.offersLinks &&
      selected.connected &&
      selected.canWriteAccess &&
      primary.canWriteAccess &&
      primary.hasReachableUrls &&
      isSameAccountPair(selected.environmentId, primary.environmentId);
    const incomingState = resolveConnectDelegationDirection({
      link: incomingLink,
      now,
      canCreateLink: incomingCanCreate,
      canUnlinkSource: selected.connected && selected.canWriteAccess,
      receiverSessionsLoaded: incomingReceiver.loaded,
      receiverSessionIds: incomingReceiver.sessionIds,
      canRevokeAtReceiver: primary.canWriteAccess,
    });
    const incomingConfigurable =
      isPeerMachineRole(selected.role) &&
      selected.compatible &&
      !selected.pendingApproval &&
      !hostControllerOnly &&
      selected.direction !== "disconnected" &&
      selected.offersLinks &&
      isSameAccountPair(selected.environmentId, primary.environmentId);
    if (incomingState.enabled || incomingConfigurable) {
      pushRow({
        id: `${selected.environmentId}->${primary.environmentId}`,
        relation: "peer-to-host",
        sourceEnvironmentId: selected.environmentId,
        sourceName: selected.name,
        targetEnvironmentId: primary.environmentId,
        targetName: primary.name,
        targetOnline: primary.online,
        directionAllowed: incomingAllowed,
        state: incomingState,
      });
    }
  }

  // 3. Remote-to-remote management (Hosted Web, controller-only Desktop, and 3+ machine setups).
  if (isPeerMachineRole(selected.role) && selected.connected) {
    for (const target of peers) {
      if (
        !isPeerMachineRole(target.role) ||
        target.environmentId === selected.environmentId ||
        target.environmentId === primary?.environmentId
      ) {
        continue;
      }
      const link = selectedLinkById.get(target.environmentId) ?? null;
      const receiver = receiverSessionsFor(target.environmentId, selected.environmentId);
      const canCreate =
        selected.compatible &&
        !selected.pendingApproval &&
        target.compatible &&
        !target.pendingApproval &&
        selected.direction !== "disconnected" &&
        target.direction !== "disconnected" &&
        selected.offersLinks &&
        selected.canWriteAccess &&
        target.connected &&
        target.canWriteAccess &&
        target.hasReachableUrls &&
        isSameAccountPair(selected.environmentId, target.environmentId);
      const state = resolveConnectDelegationDirection({
        link,
        now,
        canCreateLink: canCreate,
        canUnlinkSource: selected.canWriteAccess,
        receiverSessionsLoaded: receiver.loaded,
        receiverSessionIds: receiver.sessionIds,
        canRevokeAtReceiver: target.connected && target.canWriteAccess,
      });
      const configurable =
        selected.compatible &&
        !selected.pendingApproval &&
        target.compatible &&
        !target.pendingApproval &&
        selected.direction !== "disconnected" &&
        target.direction !== "disconnected" &&
        selected.offersLinks &&
        isSameAccountPair(selected.environmentId, target.environmentId);
      if (state.enabled || configurable) {
        pushRow({
          id: `${selected.environmentId}->${target.environmentId}`,
          relation: "peer-to-peer",
          sourceEnvironmentId: selected.environmentId,
          sourceName: selected.name,
          targetEnvironmentId: target.environmentId,
          targetName: target.name,
          targetOnline: target.online,
          directionAllowed: target.direction !== "disconnected",
          state,
        });
      }
    }
  }

  // Preserve revocation for any remaining outgoing links held by `selected`.
  for (const link of input.selectedLinks) {
    const id = `${selected.environmentId}->${link.environmentId}`;
    if (seenRowIds.has(id)) continue;
    const target = peerById.get(link.environmentId);
    const receiver = receiverSessionsFor(link.environmentId, selected.environmentId);
    const state = resolveConnectDelegationDirection({
      link,
      now,
      canCreateLink: false,
      canUnlinkSource: selected.connected && selected.canWriteAccess,
      receiverSessionsLoaded: receiver.loaded,
      receiverSessionIds: receiver.sessionIds,
      canRevokeAtReceiver: target !== undefined && target.connected && target.canWriteAccess,
    });
    pushRow({
      id,
      relation:
        primary !== null && link.environmentId === primary.environmentId
          ? "peer-to-host"
          : "peer-to-peer",
      sourceEnvironmentId: selected.environmentId,
      sourceName: selected.name,
      targetEnvironmentId: link.environmentId,
      targetName: target?.name ?? link.label,
      targetOnline: target?.online ?? false,
      directionAllowed: true,
      state,
    });
  }

  // Surface any active incoming bot sessions on `selected` (including remote-to-remote grants from
  // offline peers on Desktop with a primary as well as Hosted Web) and deduplicate via `seenRowIds`.
  const selectedIncoming = input.incomingSessionsByHost.get(selected.environmentId);
  if (selectedIncoming !== undefined) {
    for (const [sourceEnvId, sessionIds] of selectedIncoming) {
      if (sessionIds.length === 0 || sourceEnvId === selected.environmentId) continue;
      const id = `${sourceEnvId}->${selected.environmentId}`;
      if (seenRowIds.has(id)) continue;
      const sourcePeer =
        primary !== null && sourceEnvId === primary.environmentId
          ? primary
          : peerById.get(sourceEnvId);
      const state = resolveConnectDelegationDirection({
        link: null,
        now,
        canCreateLink: false,
        canUnlinkSource:
          sourcePeer !== undefined && sourcePeer.connected && sourcePeer.canWriteAccess,
        receiverSessionsLoaded: true,
        receiverSessionIds: sessionIds,
        canRevokeAtReceiver: selected.connected && selected.canWriteAccess,
      });
      pushRow({
        id,
        relation:
          primary !== null && sourceEnvId === primary.environmentId
            ? "host-to-peer"
            : "peer-to-peer",
        sourceEnvironmentId: sourceEnvId,
        sourceName: sourcePeer?.name ?? sourceEnvId,
        targetEnvironmentId: selected.environmentId,
        targetName: selected.name,
        targetOnline: selected.online,
        directionAllowed: true,
        state,
      });
    }
  }

  return rows;
}

export interface ConnectDisconnectDelegationResult {
  readonly partialFailure: boolean;
}

/**
 * Runs idempotent peer-link unlinking and host-side incoming bot session revocation during a
 * Connect direction change without gating on pending client snapshots, reporting partial failure
 * whenever receiver-side revocation is not confirmed.
 */
export async function runConnectDisconnectDelegationCleanup(input: {
  readonly primaryId: EnvironmentId | null;
  readonly hostOffersLinks: boolean;
  readonly canWritePrimaryAccess: boolean;
  readonly device: {
    readonly environmentId: EnvironmentId | null;
    readonly role: ConnectDeviceRole;
    readonly connected: boolean;
    readonly hasEnvironmentEntry: boolean;
    readonly offersLinks: boolean;
    readonly canWriteAccess: boolean;
  };
  readonly wantOutgoing: boolean;
  readonly wantIncoming: boolean;
  readonly hostSessionsLoaded: boolean;
  readonly fallbackHostIncomingSessionIds: ReadonlyArray<AuthSessionId>;
  readonly hostUnattributedBotSessionCount?: number;
  readonly deviceSessionsLoaded: boolean;
  readonly fallbackDeviceIncomingSessionIds: ReadonlyArray<AuthSessionId>;
  readonly deviceUnattributedBotSessionCount?: number;
  readonly peerUnlink: (
    environmentId: EnvironmentId,
    targetEnvironmentId: EnvironmentId,
  ) => Promise<ConnectPeerUnlinkOutcome>;
  readonly revokePeerLinkSessionsOnHost: (
    hostEnvironmentId: EnvironmentId,
    sourceEnvironmentId: EnvironmentId,
  ) => Promise<
    | { readonly ok: true; readonly unattributedRemaining?: number }
    | { readonly ok: false; readonly failure: unknown }
  >;
  readonly revokeClientSession: (
    hostEnvironmentId: EnvironmentId,
    sessionId: AuthSessionId,
  ) => Promise<boolean>;
  readonly disableOutgoingEntry: (environmentId: EnvironmentId) => Promise<void>;
}): Promise<ConnectDisconnectDelegationResult> {
  const { primaryId, device } = input;
  let partialFailure = false;

  // 1. Reverse unlink (device -> primary) while we still have an active connection to device.
  let reverseRemoved = false;
  let reverseEndedAtHost = false;
  if (
    !input.wantIncoming &&
    primaryId !== null &&
    device.environmentId !== null &&
    (device.role === "computer" || device.role === "server") &&
    device.connected &&
    device.offersLinks &&
    device.canWriteAccess
  ) {
    const reverse = await input.peerUnlink(device.environmentId, primaryId);
    if (!reverse.ok) {
      if (!reverse.interrupted) partialFailure = true;
    } else {
      reverseRemoved = reverse.removed;
      reverseEndedAtHost = reverse.endedThere;
    }
  }

  // 2. Outgoing disconnect (primary -> device). Always revoke by environmentId on a writable
  //    receiver even when the local link was already removed or only its latest token ended there.
  if (
    !input.wantOutgoing &&
    device.environmentId !== null &&
    (device.role === "computer" || device.role === "server") &&
    device.hasEnvironmentEntry
  ) {
    let outgoingRemoved = false;
    let outgoingEndedThere = false;
    if (primaryId !== null && input.hostOffersLinks && input.canWritePrimaryAccess) {
      const outgoing = await input.peerUnlink(primaryId, device.environmentId);
      if (!outgoing.ok) {
        if (!outgoing.interrupted) partialFailure = true;
      } else {
        outgoingRemoved = outgoing.removed;
        outgoingEndedThere = outgoing.endedThere;
      }
    }
    if (primaryId !== null && device.connected && device.canWriteAccess) {
      const outgoingStatus = await revokePeerLinkSessionsWithFallback({
        receiverEnvironmentId: device.environmentId,
        sourceEnvironmentId: primaryId,
        receiverSessionsLoaded: input.deviceSessionsLoaded,
        fallbackSessionIds: input.fallbackDeviceIncomingSessionIds,
        ...(input.deviceUnattributedBotSessionCount !== undefined
          ? { unattributedBotSessionCount: input.deviceUnattributedBotSessionCount }
          : {}),
        revokePeerLinkSessionsOnHost: input.revokePeerLinkSessionsOnHost,
        revokeClientSession: input.revokeClientSession,
      });
      if (
        !isReceiverRevocationConfirmed({
          status: outgoingStatus,
          sourceEndedThere: outgoingEndedThere,
          sourceRemoved: outgoingRemoved,
          receiverSessionsLoaded: input.deviceSessionsLoaded,
          fallbackSessionCount: input.fallbackDeviceIncomingSessionIds.length,
          ...(input.deviceUnattributedBotSessionCount !== undefined
            ? { unattributedBotSessionCount: input.deviceUnattributedBotSessionCount }
            : {}),
        })
      ) {
        partialFailure = true;
      }
    } else if (
      (outgoingRemoved && !outgoingEndedThere) ||
      input.fallbackDeviceIncomingSessionIds.length > 1 ||
      (!outgoingEndedThere && input.fallbackDeviceIncomingSessionIds.length > 0)
    ) {
      partialFailure = true;
    }
    await input.disableOutgoingEntry(device.environmentId);
  }

  // 3. Incoming revocation on primary by environmentId regardless of client snapshot state.
  if (
    !input.wantIncoming &&
    primaryId !== null &&
    device.environmentId !== null &&
    input.canWritePrimaryAccess
  ) {
    const incomingStatus = await revokePeerLinkSessionsWithFallback({
      receiverEnvironmentId: primaryId,
      sourceEnvironmentId: device.environmentId,
      receiverSessionsLoaded: input.hostSessionsLoaded,
      fallbackSessionIds: input.fallbackHostIncomingSessionIds,
      ...(input.hostUnattributedBotSessionCount !== undefined
        ? { unattributedBotSessionCount: input.hostUnattributedBotSessionCount }
        : {}),
      revokePeerLinkSessionsOnHost: input.revokePeerLinkSessionsOnHost,
      revokeClientSession: input.revokeClientSession,
    });
    if (
      !isReceiverRevocationConfirmed({
        status: incomingStatus,
        sourceEndedThere: reverseEndedAtHost,
        sourceRemoved: reverseRemoved,
        receiverSessionsLoaded: input.hostSessionsLoaded,
        fallbackSessionCount: input.fallbackHostIncomingSessionIds.length,
        ...(input.hostUnattributedBotSessionCount !== undefined
          ? { unattributedBotSessionCount: input.hostUnattributedBotSessionCount }
          : {}),
      })
    ) {
      partialFailure = true;
    }
  }

  return { partialFailure };
}

/**
 * Turns off a single delegation row (source -> target) and reports incomplete revocation unless
 * receiver-side cleanup is confirmed for all grants on the receiver.
 */
export async function runConnectDelegationTurnOff(input: {
  readonly sourceEnvironmentId: EnvironmentId;
  readonly targetEnvironmentId: EnvironmentId;
  readonly canUnlinkSource: boolean;
  readonly canRevokeAtReceiver: boolean;
  readonly receiverSessionsLoaded: boolean;
  readonly fallbackReceiverSessionIds: ReadonlyArray<AuthSessionId>;
  readonly receiverUnattributedBotSessionCount?: number;
  readonly peerUnlink: (
    environmentId: EnvironmentId,
    targetEnvironmentId: EnvironmentId,
  ) => Promise<ConnectPeerUnlinkOutcome>;
  readonly revokePeerLinkSessionsOnHost: (
    hostEnvironmentId: EnvironmentId,
    sourceEnvironmentId: EnvironmentId,
  ) => Promise<
    | { readonly ok: true; readonly unattributedRemaining?: number }
    | { readonly ok: false; readonly failure: unknown }
  >;
  readonly revokeClientSession: (
    hostEnvironmentId: EnvironmentId,
    sessionId: AuthSessionId,
  ) => Promise<boolean>;
}): Promise<ConnectDisconnectDelegationResult> {
  let partialFailure = false;
  let sourceRemoved = false;
  let sourceEndedThere = false;

  if (input.canUnlinkSource) {
    const res = await input.peerUnlink(input.sourceEnvironmentId, input.targetEnvironmentId);
    if (!res.ok) {
      if (!res.interrupted) partialFailure = true;
    } else {
      sourceRemoved = res.removed;
      sourceEndedThere = res.endedThere;
    }
  }

  if (input.canRevokeAtReceiver) {
    const receiverStatus = await revokePeerLinkSessionsWithFallback({
      receiverEnvironmentId: input.targetEnvironmentId,
      sourceEnvironmentId: input.sourceEnvironmentId,
      receiverSessionsLoaded: input.receiverSessionsLoaded,
      fallbackSessionIds: input.fallbackReceiverSessionIds,
      ...(input.receiverUnattributedBotSessionCount !== undefined
        ? { unattributedBotSessionCount: input.receiverUnattributedBotSessionCount }
        : {}),
      revokePeerLinkSessionsOnHost: input.revokePeerLinkSessionsOnHost,
      revokeClientSession: input.revokeClientSession,
    });
    if (
      !isReceiverRevocationConfirmed({
        status: receiverStatus,
        sourceEndedThere,
        sourceRemoved,
        receiverSessionsLoaded: input.receiverSessionsLoaded,
        fallbackSessionCount: input.fallbackReceiverSessionIds.length,
        ...(input.receiverUnattributedBotSessionCount !== undefined
          ? { unattributedBotSessionCount: input.receiverUnattributedBotSessionCount }
          : {}),
      })
    ) {
      partialFailure = true;
    }
  } else if (
    (sourceRemoved && !sourceEndedThere) ||
    input.fallbackReceiverSessionIds.length > 1 ||
    (!sourceEndedThere && input.fallbackReceiverSessionIds.length > 0)
  ) {
    partialFailure = true;
  }

  return { partialFailure };
}
