/**
 * [INPUT]: Group members' right-panel states, active preview snapshots, thread activity predicate, and existing group layout keys.
 * [OUTPUT]: Canonical per-artifact selection, duplicate peer lists, surface-to-canonical lookup, and per-member suppressed surface sets for Multi-column Thread Groups.
 * [POS]: Pure projection layer preventing duplicate Open Artifact cards/chips when multiple threads in a group work on the same artifact.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";

import type { ThreadPreviewState } from "~/previewStateStore";
import type { RightPanelSurface, ThreadRightPanelState } from "~/rightPanelStore";

import { closedArtifactIdentityKey } from "./multiColumnClosed.logic";
import { groupToolColumnKey } from "./multiColumnGroupWorkspace.logic";

type PreviewSurface = Extract<
  RightPanelSurface,
  { readonly kind: "preview"; readonly resourceId: string }
>;
type ThreadPreviewSessionsHolder = Pick<ThreadPreviewState, "sessions">;

export interface MultiColumnGroupArtifactMemberInput {
  readonly ref: ScopedThreadRef;
  readonly memberKey: string;
  readonly panel: ThreadRightPanelState;
  /** Visible tool surfaces for this member (already empty when popped out into its own window). */
  readonly surfaces: readonly RightPanelSurface[];
}

export type MultiColumnGroupArtifactSourceActivity = "active" | "unknown" | "inactive";

export interface MultiColumnGroupArtifactPeer {
  readonly artifactKey: string;
  readonly memberRef: ScopedThreadRef;
  readonly memberKey: string;
  readonly surface: PreviewSurface;
  readonly columnKey: string;
  readonly panelOpen: boolean;
  readonly surfaceMinimized: boolean;
  readonly visible: boolean;
  readonly minimized: boolean;
  readonly sourceActivity: MultiColumnGroupArtifactSourceActivity;
  readonly updatedAtMs: number;
  readonly memberOrder: number;
  readonly surfaceOrder: number;
}

export interface MultiColumnGroupCanonicalArtifact {
  readonly artifactKey: string;
  readonly canonical: MultiColumnGroupArtifactPeer;
  readonly peers: readonly MultiColumnGroupArtifactPeer[];
}

export interface MultiColumnGroupArtifactsPlan {
  readonly canonicalByArtifactKey: ReadonlyMap<string, MultiColumnGroupCanonicalArtifact>;
  readonly canonicalByColumnKey: ReadonlyMap<string, MultiColumnGroupCanonicalArtifact>;
  readonly canonicalBySurfaceKey: ReadonlyMap<string, MultiColumnGroupCanonicalArtifact>;
  readonly suppressedSurfaceIdsByMemberKey: ReadonlyMap<string, ReadonlySet<string>>;
}

export function groupArtifactSurfaceKey(memberKey: string, surfaceId: string): string {
  return `${memberKey}\0${surfaceId}`;
}

export function resolveMemberPreviewSessions(
  memberRef: ScopedThreadRef,
  surfaces: readonly RightPanelSurface[],
  activePreviewSessionsByThreadKey: Readonly<
    Record<string, ThreadPreviewSessionsHolder | undefined>
  >,
): Readonly<Record<string, PreviewSessionSnapshot>> {
  const memberKey = scopedThreadKey(memberRef);
  const ownSessions = activePreviewSessionsByThreadKey[memberKey]?.sessions;
  let merged: Record<string, PreviewSessionSnapshot> | null = null;

  for (const surface of surfaces) {
    if (surface.kind !== "preview" || !surface.resourceId || !surface.targetThreadRef) continue;
    const targetKey = scopedThreadKey(surface.targetThreadRef);
    if (targetKey === memberKey) continue;
    const snapshot = activePreviewSessionsByThreadKey[targetKey]?.sessions[surface.resourceId];
    if (!snapshot) continue;
    merged ??= ownSessions ? { ...ownSessions } : {};
    merged[surface.resourceId] = snapshot;
  }

  return merged ?? ownSessions ?? {};
}

function sourceActivityRank(activity: MultiColumnGroupArtifactSourceActivity): number {
  switch (activity) {
    case "active":
      return 2;
    case "unknown":
      return 1;
    case "inactive":
      return 0;
  }
}

function resolveArtifactPreviewIdentity(
  memberRef: ScopedThreadRef,
  surface: PreviewSurface,
  activePreviewSessionsByThreadKey: Readonly<
    Record<string, ThreadPreviewSessionsHolder | undefined>
  >,
  getSourceThreadActivity:
    | ((ref: ScopedThreadRef) => MultiColumnGroupArtifactSourceActivity)
    | undefined,
): {
  readonly artifactKey: string;
  readonly sourceActivity: MultiColumnGroupArtifactSourceActivity;
  readonly updatedAtMs: number;
} | null {
  if (!surface.resourceId) return null;
  const previewOwnerRef = surface.targetThreadRef ?? memberRef;
  const previewOwnerKey = scopedThreadKey(previewOwnerRef);
  const snapshot = activePreviewSessionsByThreadKey[previewOwnerKey]?.sessions[surface.resourceId];
  if (!snapshot || snapshot.artifactItemId === undefined || !("url" in snapshot.navStatus)) {
    return null;
  }
  const sourceThreadRef = scopeThreadRef(
    previewOwnerRef.environmentId,
    snapshot.artifactThreadId ?? ThreadId.make(snapshot.threadId),
  );
  const parsedTime = Date.parse(snapshot.updatedAt);
  return {
    artifactKey: closedArtifactIdentityKey(previewOwnerRef.environmentId, snapshot.navStatus.url),
    sourceActivity: getSourceThreadActivity ? getSourceThreadActivity(sourceThreadRef) : "active",
    updatedAtMs: Number.isNaN(parsedTime) ? 0 : parsedTime,
  };
}

function compareCanonicalPeers(
  left: MultiColumnGroupArtifactPeer,
  right: MultiColumnGroupArtifactPeer,
  existingVisibleColumnKeys: ReadonlySet<string>,
  existingShelvedColumnKeys: ReadonlySet<string>,
): number {
  const activityDelta =
    sourceActivityRank(right.sourceActivity) - sourceActivityRank(left.sourceActivity);
  // 1. Visible cards beat minimized or collapsed cards so an active open reveals the artifact.
  if (left.visible !== right.visible) return left.visible ? -1 : 1;
  // 2. When visible, prefer confirmed active > unknown/missing > settled/archived before keeping a mounted column.
  if (left.visible && right.visible) {
    if (activityDelta !== 0) return activityDelta;
    const leftExisting = existingVisibleColumnKeys.has(left.columnKey);
    const rightExisting = existingVisibleColumnKeys.has(right.columnKey);
    if (leftExisting !== rightExisting) return leftExisting ? -1 : 1;
  }
  // 3. Minimized cards beat collapsed-panel cards; preserve the previous canonical key across visible->minimized transitions.
  if (left.minimized !== right.minimized) return left.minimized ? -1 : 1;
  if (left.minimized && right.minimized) {
    if (activityDelta !== 0) return activityDelta;
    const leftInLayout =
      existingVisibleColumnKeys.has(left.columnKey) ||
      existingShelvedColumnKeys.has(left.columnKey);
    const rightInLayout =
      existingVisibleColumnKeys.has(right.columnKey) ||
      existingShelvedColumnKeys.has(right.columnKey);
    if (leftInLayout !== rightInLayout) return leftInLayout ? -1 : 1;
  }
  // 4. For collapsed-panel peers, prefer confirmed active sources before timestamp/order fallbacks.
  if (activityDelta !== 0) return activityDelta;
  // 5. Prefer the most recently updated preview snapshot.
  if (left.updatedAtMs !== right.updatedAtMs) return right.updatedAtMs - left.updatedAtMs;
  // 6. Deterministic member and surface order fallback.
  if (left.memberOrder !== right.memberOrder) return left.memberOrder - right.memberOrder;
  return left.surfaceOrder - right.surfaceOrder;
}

export function resolveMultiColumnGroupArtifacts(input: {
  readonly members: readonly MultiColumnGroupArtifactMemberInput[];
  readonly activePreviewSessionsByThreadKey: Readonly<
    Record<string, ThreadPreviewSessionsHolder | undefined>
  >;
  readonly existingVisibleColumnKeys: ReadonlySet<string>;
  readonly existingShelvedColumnKeys?: ReadonlySet<string> | undefined;
  readonly getSourceThreadActivity?:
    | ((ref: ScopedThreadRef) => MultiColumnGroupArtifactSourceActivity)
    | undefined;
}): MultiColumnGroupArtifactsPlan {
  const {
    members,
    activePreviewSessionsByThreadKey,
    existingVisibleColumnKeys,
    existingShelvedColumnKeys = new Set<string>(),
    getSourceThreadActivity,
  } = input;
  const peersByArtifactKey = new Map<string, MultiColumnGroupArtifactPeer[]>();

  for (const [memberOrder, member] of members.entries()) {
    if (member.surfaces.length === 0) continue;
    const minimizedSet = new Set(member.panel.minimizedSurfaceIds ?? []);
    for (const [surfaceOrder, surface] of member.surfaces.entries()) {
      if (surface.kind !== "preview" || !surface.resourceId) continue;
      const identity = resolveArtifactPreviewIdentity(
        member.ref,
        surface,
        activePreviewSessionsByThreadKey,
        getSourceThreadActivity,
      );
      if (!identity) continue;
      const surfaceMinimized = minimizedSet.has(surface.id);
      const peer: MultiColumnGroupArtifactPeer = {
        artifactKey: identity.artifactKey,
        memberRef: member.ref,
        memberKey: member.memberKey,
        surface,
        columnKey: groupToolColumnKey(member.ref, surface.id),
        panelOpen: member.panel.isOpen,
        surfaceMinimized,
        visible: member.panel.isOpen && !surfaceMinimized,
        minimized: member.panel.isOpen && surfaceMinimized,
        sourceActivity: identity.sourceActivity,
        updatedAtMs: identity.updatedAtMs,
        memberOrder,
        surfaceOrder,
      };
      const list = peersByArtifactKey.get(identity.artifactKey);
      if (list) list.push(peer);
      else peersByArtifactKey.set(identity.artifactKey, [peer]);
    }
  }

  const canonicalByArtifactKey = new Map<string, MultiColumnGroupCanonicalArtifact>();
  const canonicalByColumnKey = new Map<string, MultiColumnGroupCanonicalArtifact>();
  const canonicalBySurfaceKey = new Map<string, MultiColumnGroupCanonicalArtifact>();
  const suppressedSurfaceIdsByMemberKey = new Map<string, Set<string>>();

  for (const [artifactKey, peers] of peersByArtifactKey) {
    const sorted = peers.toSorted((left, right) =>
      compareCanonicalPeers(left, right, existingVisibleColumnKeys, existingShelvedColumnKeys),
    );
    const canonical = sorted[0]!;
    const entry: MultiColumnGroupCanonicalArtifact = {
      artifactKey,
      canonical,
      peers: sorted,
    };
    canonicalByArtifactKey.set(artifactKey, entry);
    canonicalByColumnKey.set(canonical.columnKey, entry);
    for (const peer of sorted) {
      canonicalBySurfaceKey.set(groupArtifactSurfaceKey(peer.memberKey, peer.surface.id), entry);
    }

    for (const peer of sorted.slice(1)) {
      let suppressed = suppressedSurfaceIdsByMemberKey.get(peer.memberKey);
      if (!suppressed) {
        suppressed = new Set<string>();
        suppressedSurfaceIdsByMemberKey.set(peer.memberKey, suppressed);
      }
      suppressed.add(peer.surface.id);
    }
  }

  return {
    canonicalByArtifactKey,
    canonicalByColumnKey,
    canonicalBySurfaceKey,
    suppressedSurfaceIdsByMemberKey,
  };
}
