/**
 * [INPUT]: Active thread ref, thread group metadata, group members, right-panel surfaces, sidebar visibility, and localStorage persistence.
 * [OUTPUT]: Group-level stable multi-column layout persistence, pure reconciliation/action planners (manual-merge initial state, 4-column agent auto-open rule, peer main-chat reorder/hide, safety floor, settle/dissolve cleanup), checkout target deduplication, and Track 2-compatible group context types.
 * [POS]: Core state engine for Labs Multi-column × Thread Groups workspace integration.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  parseScopedThreadKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId, type ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import type { RightPanelSurface, ThreadSurface } from "~/rightPanelStore";

import type {
  MultiColumnGroupCheckoutTarget,
  MultiColumnGroupChipBucket,
  MultiColumnGroupContext,
} from "./multiColumnGroupTypes";
import { MULTI_COLUMN_CHAT_COLUMN_ID } from "./multiColumnResize.logic";
import { checkoutFilesSurfaceId, checkoutFileSurfaceId } from "./multiColumnStore.logic";

export type {
  MultiColumnGroupCheckoutTarget,
  MultiColumnGroupChipBucket,
  MultiColumnGroupContext as MultiColumnGroupWorkspaceContext,
};

const GROUP_THREAD_COLUMN_PREFIX = "group-thread:";
/** Maximum total visible columns (including expanded Sidebar = 1) for Agent live auto-open. */
const MAX_AUTO_OPEN_GROUP_TOTAL_COLUMNS = 4;

const STORAGE_KEY = "bottega.multiColumnGroupLayouts";
const MAX_STORED_GROUPS = 60;
const MAX_STORED_WEIGHT_COLUMNS = 32;

export interface MultiColumnGroupLayoutRecord {
  /** Ordered visible canonical column keys (group-thread:<scopedKey> and tool card IDs). */
  readonly visibleColumnKeys: readonly string[];
  /** Portable non-group-peer tool surfaces shared across members of this group. */
  readonly toolSurfaces: readonly RightPanelSurface[];
  /** Minimized IDs corresponding to `toolSurfaces`. */
  readonly minimizedToolSurfaceIds: readonly string[];
  /** Column width weights keyed by canonical column key so widths survive switching members. */
  readonly weightsByColumnKey: Readonly<Record<string, number>>;
  /** Scoped thread keys already seen in this group so existing/hidden members never auto-reopen. */
  readonly knownMemberKeys: readonly string[];
  /** Scoped thread keys that were unsettled when last observed, to detect external settle transitions. */
  readonly activeMemberKeys: readonly string[];
  readonly updatedAt: number;
}

const PersistedGroupLayoutSchema = Schema.Struct({
  visibleColumnKeys: Schema.Array(Schema.String),
  toolSurfaces: Schema.optional(Schema.Array(Schema.Unknown)),
  minimizedToolSurfaceIds: Schema.optional(Schema.Array(Schema.String)),
  weightsByColumnKey: Schema.Record(Schema.String, Schema.Finite),
  knownMemberKeys: Schema.Array(Schema.String),
  activeMemberKeys: Schema.optional(Schema.Array(Schema.String)),
  updatedAt: Schema.Finite,
});

const PersistedGroupLayoutsMapSchema = Schema.Record(Schema.String, PersistedGroupLayoutSchema);

type PersistedGroupLayout = typeof PersistedGroupLayoutSchema.Type;
type LayoutsByGroupId = Record<string, MultiColumnGroupLayoutRecord>;

let loaded = false;
let layoutsByGroupId: LayoutsByGroupId = {};
const listeners = new Set<() => void>();

export function groupThreadColumnKey(ref: ScopedThreadRef): string {
  return `${GROUP_THREAD_COLUMN_PREFIX}${scopedThreadKey(ref)}`;
}

function isGroupThreadColumnKey(columnKey: string): boolean {
  return columnKey.startsWith(GROUP_THREAD_COLUMN_PREFIX);
}

export function parseGroupThreadColumnKey(columnKey: string): ScopedThreadRef | null {
  if (!columnKey.startsWith(GROUP_THREAD_COLUMN_PREFIX)) return null;
  return parseScopedThreadKey(columnKey.slice(GROUP_THREAD_COLUMN_PREFIX.length));
}

function scopedKeyFromGroupThreadColumnKey(columnKey: string): string | null {
  if (!columnKey.startsWith(GROUP_THREAD_COLUMN_PREFIX)) return null;
  const scoped = columnKey.slice(GROUP_THREAD_COLUMN_PREFIX.length);
  return scoped.length > 0 ? scoped : null;
}

export function groupPeerThreadSurface(
  peerRef: ScopedThreadRef,
  hostEnvironmentId: EnvironmentId,
): ThreadSurface {
  if (peerRef.environmentId === hostEnvironmentId) {
    return {
      id: `thread:${peerRef.threadId}`,
      kind: "thread",
      threadId: peerRef.threadId,
      groupPeer: true,
    };
  }
  return {
    id: `thread:${peerRef.environmentId}:${peerRef.threadId}`,
    kind: "thread",
    threadId: peerRef.threadId,
    environmentId: peerRef.environmentId,
    groupPeer: true,
  };
}

export function scopedRefForThreadSurface(
  surface: Pick<ThreadSurface, "threadId" | "environmentId">,
  hostEnvironmentId: EnvironmentId,
): ScopedThreadRef {
  return scopeThreadRef(surface.environmentId ?? hostEnvironmentId, surface.threadId);
}

export function canonicalKeyToLocalColumnId(
  canonicalKey: string,
  activeThreadRef: ScopedThreadRef,
): string {
  const peerRef = parseGroupThreadColumnKey(canonicalKey);
  if (!peerRef) return canonicalKey;
  if (
    peerRef.environmentId === activeThreadRef.environmentId &&
    peerRef.threadId === activeThreadRef.threadId
  ) {
    return MULTI_COLUMN_CHAT_COLUMN_ID;
  }
  return groupPeerThreadSurface(peerRef, activeThreadRef.environmentId).id;
}

export function localColumnIdToCanonicalKey(
  localColumnId: string,
  activeThreadRef: ScopedThreadRef,
  groupThreadRefByCardId: ReadonlyMap<string, ScopedThreadRef>,
): string {
  if (localColumnId === MULTI_COLUMN_CHAT_COLUMN_ID) {
    return groupThreadColumnKey(activeThreadRef);
  }
  const peerRef = groupThreadRefByCardId.get(localColumnId);
  if (peerRef) return groupThreadColumnKey(peerRef);
  return localColumnId;
}

export function isAgentCreatedGroupThread(thread: Pick<EnvironmentThreadShell, "source">): boolean {
  const source = thread.source;
  if (!source) return false;
  return (
    source.createdBy === "agent" ||
    source.creationSource === "mcp" ||
    source.creationSource === "provider" ||
    source.creationSource === "server"
  );
}

/**
 * Tool surfaces that can safely travel between different route threads in the same group
 * (thread-local browser sessions and side chats stay on their owning thread).
 */
export function isPortableGroupToolSurface(surface: RightPanelSurface): boolean {
  switch (surface.kind) {
    case "diff":
    case "files":
    case "file":
    case "app":
    case "pull-request":
    case "pull-requests":
    case "issue":
    case "device":
    case "terminal":
      return true;
    case "preview":
    case "subagents":
    case "thread":
    case "linked-thread":
    case "workflow-run":
      return false;
  }
}

/**
 * Stamps the explicit owning `targetThreadRef` onto every checkout-bound portable surface so
 * switching the route thread inside a group never silently retargets or drops a host-owned card.
 */
function stampGroupCheckoutOwner(
  surface: RightPanelSurface,
  activeThreadRef: ScopedThreadRef,
): RightPanelSurface {
  switch (surface.kind) {
    case "diff":
      return surface.targetThreadRef ? surface : { ...surface, targetThreadRef: activeThreadRef };
    case "files": {
      const owner = surface.targetThreadRef ?? activeThreadRef;
      return {
        ...surface,
        id: checkoutFilesSurfaceId(owner),
        targetThreadRef: owner,
      };
    }
    case "file": {
      if (surface.attachment !== undefined) return surface;
      const owner = surface.targetThreadRef ?? activeThreadRef;
      return {
        ...surface,
        id: checkoutFileSurfaceId(surface.relativePath, owner),
        targetThreadRef: owner,
      };
    }
    case "terminal":
      return surface.targetThreadRef ? surface : { ...surface, targetThreadRef: activeThreadRef };
    default:
      return surface;
  }
}

function capturePortableToolSurfaces(
  surfaces: readonly RightPanelSurface[],
  minimizedIds: readonly string[],
  activeThreadRef: ScopedThreadRef,
): {
  readonly toolSurfaces: readonly RightPanelSurface[];
  readonly minimizedToolSurfaceIds: readonly string[];
} {
  const stamped: RightPanelSurface[] = [];
  const idMap = new Map<string, string>();
  const seen = new Set<string>();
  for (const surface of surfaces) {
    if (!isPortableGroupToolSurface(surface)) continue;
    const next = stampGroupCheckoutOwner(surface, activeThreadRef);
    idMap.set(surface.id, next.id);
    if (seen.has(next.id)) continue;
    seen.add(next.id);
    stamped.push(next);
  }
  const minimizedToolSurfaceIds = [
    ...new Set(minimizedIds.map((id) => idMap.get(id) ?? id).filter((id) => seen.has(id))),
  ];
  return { toolSurfaces: stamped, minimizedToolSurfaceIds };
}

function sanitizeOptionalTargetThreadRef(raw: unknown): ScopedThreadRef | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const candidate = raw as { environmentId?: unknown; threadId?: unknown };
  if (
    typeof candidate.environmentId !== "string" ||
    candidate.environmentId.length === 0 ||
    typeof candidate.threadId !== "string" ||
    candidate.threadId.length === 0
  ) {
    return undefined;
  }
  return scopeThreadRef(
    EnvironmentId.make(candidate.environmentId),
    ThreadId.make(candidate.threadId),
  );
}

function sanitizePortableToolSurfaces(raw: unknown): readonly RightPanelSurface[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const result: RightPanelSurface[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const candidate = entry as Record<string, unknown>;
    const id = candidate.id;
    const kind = candidate.kind;
    if (typeof id !== "string" || typeof kind !== "string" || seen.has(id)) continue;
    const targetThreadRef = sanitizeOptionalTargetThreadRef(candidate.targetThreadRef);
    const targetField = targetThreadRef ? { targetThreadRef } : {};
    switch (kind) {
      case "diff":
        if (id === "diff") {
          seen.add(id);
          result.push({ id: "diff", kind: "diff", ...targetField });
        }
        break;
      case "files":
        if (id === "files" || id.startsWith("files:")) {
          const normalizedId = checkoutFilesSurfaceId(targetThreadRef);
          if (!seen.has(normalizedId)) {
            seen.add(normalizedId);
            result.push({
              id: normalizedId,
              kind: "files",
              ...(typeof candidate.folderTrail === "string"
                ? { folderTrail: candidate.folderTrail }
                : {}),
              ...targetField,
            });
          }
        }
        break;
      case "file":
        if (
          (id.startsWith("file:") || id.startsWith("attachment:")) &&
          typeof candidate.relativePath === "string" &&
          candidate.attachment === undefined
        ) {
          const normalizedId = checkoutFileSurfaceId(candidate.relativePath, targetThreadRef);
          if (!seen.has(normalizedId)) {
            seen.add(normalizedId);
            result.push({
              id: normalizedId,
              kind: "file",
              relativePath: candidate.relativePath,
              revealLine:
                typeof candidate.revealLine === "number" && Number.isFinite(candidate.revealLine)
                  ? Math.max(1, Math.trunc(candidate.revealLine))
                  : null,
              revealRequestId:
                typeof candidate.revealRequestId === "number" &&
                Number.isSafeInteger(candidate.revealRequestId) &&
                candidate.revealRequestId >= 0
                  ? candidate.revealRequestId
                  : 0,
              ...(candidate.tabMode === "preview" ? { tabMode: "preview" as const } : {}),
              ...(typeof candidate.folderTrail === "string"
                ? { folderTrail: candidate.folderTrail }
                : {}),
              ...targetField,
            });
          }
        }
        break;
      case "app":
        if (
          id.startsWith("app:") &&
          typeof candidate.projectId === "string" &&
          typeof candidate.appId === "string" &&
          typeof candidate.name === "string"
        ) {
          seen.add(id);
          result.push({
            id: id as `app:${string}`,
            kind: "app",
            projectId: ProjectId.make(candidate.projectId),
            appId: candidate.appId,
            name: candidate.name,
            ...(typeof candidate.route === "string" ? { route: candidate.route } : {}),
            ...(typeof candidate.routeRevision === "number" &&
            Number.isSafeInteger(candidate.routeRevision)
              ? { routeRevision: candidate.routeRevision }
              : {}),
          });
        }
        break;
      case "pull-requests":
        if (id === "pull-requests") {
          seen.add(id);
          result.push({ id: "pull-requests", kind: "pull-requests" });
        }
        break;
      case "pull-request":
        if (
          id.startsWith("pull-request:") &&
          typeof candidate.projectId === "string" &&
          typeof candidate.repository === "string" &&
          typeof candidate.number === "number" &&
          Number.isSafeInteger(candidate.number) &&
          candidate.number >= 1
        ) {
          seen.add(id);
          result.push({
            id: id as `pull-request:${string}`,
            kind: "pull-request",
            ...(typeof candidate.environmentId === "string"
              ? { environmentId: candidate.environmentId }
              : {}),
            projectId: candidate.projectId,
            ...(typeof candidate.host === "string" ? { host: candidate.host } : {}),
            repository: candidate.repository,
            number: candidate.number,
            ...(typeof candidate.url === "string" ? { url: candidate.url } : {}),
          });
        }
        break;
      case "issue":
        if (
          id.startsWith("issue:") &&
          typeof candidate.projectId === "string" &&
          typeof candidate.tracker === "string" &&
          typeof candidate.scope === "string" &&
          typeof candidate.key === "string"
        ) {
          seen.add(id);
          result.push({
            id: id as `issue:${string}`,
            kind: "issue",
            ...(typeof candidate.environmentId === "string"
              ? { environmentId: candidate.environmentId }
              : {}),
            projectId: candidate.projectId,
            tracker: candidate.tracker,
            ...(typeof candidate.host === "string" ? { host: candidate.host } : {}),
            scope: candidate.scope,
            key: candidate.key,
            ...(typeof candidate.url === "string" ? { url: candidate.url } : {}),
          });
        }
        break;
      case "device":
        if (id === "device" || id.startsWith("device:")) {
          seen.add(id);
          result.push({
            id: id as "device" | `device:${string}`,
            kind: "device",
            ...(candidate.target && typeof candidate.target === "object"
              ? {
                  target: candidate.target as NonNullable<
                    Extract<RightPanelSurface, { kind: "device" }>["target"]
                  >,
                }
              : {}),
            ...(typeof candidate.title === "string" ? { title: candidate.title } : {}),
          });
        }
        break;
      case "terminal":
        if (
          targetThreadRef !== undefined &&
          id.startsWith("terminal:") &&
          typeof candidate.resourceId === "string" &&
          id === `terminal:${candidate.resourceId}`
        ) {
          const terminalIds = Array.isArray(candidate.terminalIds)
            ? [
                ...new Set(
                  candidate.terminalIds.filter((tid): tid is string => typeof tid === "string"),
                ),
              ]
            : [candidate.resourceId];
          const activeTerminalId =
            typeof candidate.activeTerminalId === "string" &&
            terminalIds.includes(candidate.activeTerminalId)
              ? candidate.activeTerminalId
              : (terminalIds[0] ?? candidate.resourceId);
          seen.add(id);
          result.push({
            id: id as `terminal:${string}`,
            kind: "terminal",
            resourceId: candidate.resourceId,
            terminalIds: terminalIds.length > 0 ? terminalIds : [candidate.resourceId],
            activeTerminalId,
            ...(candidate.splitDirection === "vertical"
              ? { splitDirection: "vertical" as const }
              : {}),
            targetThreadRef,
          });
        }
        break;
      default:
        break;
    }
  }
  return result;
}

function sanitizeWeights(
  raw: Readonly<Record<string, number>> | undefined,
): Readonly<Record<string, number>> {
  if (!raw) return {};
  const next: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "number" && Number.isFinite(value) && value > 0) {
      next[key] = Number(value.toFixed(6));
    }
  }
  const keys = Object.keys(next);
  while (keys.length > MAX_STORED_WEIGHT_COLUMNS) {
    const oldest = keys.shift();
    if (oldest !== undefined) delete next[oldest];
  }
  return next;
}

function decodeLayoutRecord(raw: PersistedGroupLayout): MultiColumnGroupLayoutRecord {
  const toolSurfaces = sanitizePortableToolSurfaces(raw.toolSurfaces);
  const validToolIds = new Set<string>(toolSurfaces.map((surface) => surface.id));
  const minimizedToolSurfaceIds = [
    ...new Set((raw.minimizedToolSurfaceIds ?? []).filter((id) => validToolIds.has(id))),
  ];
  return {
    visibleColumnKeys: [...new Set(raw.visibleColumnKeys)],
    toolSurfaces,
    minimizedToolSurfaceIds,
    weightsByColumnKey: sanitizeWeights(raw.weightsByColumnKey),
    knownMemberKeys: [...new Set(raw.knownMemberKeys)],
    activeMemberKeys: [...new Set(raw.activeMemberKeys ?? [])],
    updatedAt: raw.updatedAt,
  };
}

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  if (typeof window === "undefined") return;
  try {
    const stored = getLocalStorageItem(STORAGE_KEY, PersistedGroupLayoutsMapSchema);
    if (stored) {
      const next: LayoutsByGroupId = {};
      for (const [groupId, entry] of Object.entries(stored)) {
        next[groupId] = decodeLayoutRecord(entry);
      }
      layoutsByGroupId = next;
    }
  } catch {
    layoutsByGroupId = {};
  }
}

function persistLayouts(): void {
  if (typeof window === "undefined") return;
  try {
    setLocalStorageItem(
      STORAGE_KEY,
      layoutsByGroupId as Record<string, PersistedGroupLayout>,
      PersistedGroupLayoutsMapSchema,
    );
  } catch {
    // Keep in-memory group layouts working when browser storage is unavailable.
  }
}

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

export function subscribeMultiColumnGroupLayouts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMultiColumnGroupLayoutSnapshot(
  groupId: string | null,
): MultiColumnGroupLayoutRecord | null {
  if (groupId === null) return null;
  ensureLoaded();
  return layoutsByGroupId[groupId] ?? null;
}

export function setMultiColumnGroupLayout(
  groupId: string,
  record: MultiColumnGroupLayoutRecord,
): void {
  ensureLoaded();
  const next: LayoutsByGroupId = { ...layoutsByGroupId };
  delete next[groupId];
  next[groupId] = {
    ...record,
    visibleColumnKeys: [...new Set(record.visibleColumnKeys)],
    weightsByColumnKey: sanitizeWeights(record.weightsByColumnKey),
    knownMemberKeys: [...new Set(record.knownMemberKeys)],
    activeMemberKeys: [...new Set(record.activeMemberKeys)],
  };
  const groupIds = Object.keys(next);
  while (groupIds.length > MAX_STORED_GROUPS) {
    const oldest = groupIds.shift();
    if (oldest !== undefined) delete next[oldest];
  }
  layoutsByGroupId = next;
  persistLayouts();
  notifyListeners();
}

export function updateMultiColumnGroupWeights(
  groupId: string,
  nextCanonicalWeights: Readonly<Record<string, number>>,
  retainColumnKeys?: readonly string[],
): void {
  ensureLoaded();
  const existing = layoutsByGroupId[groupId];
  if (!existing) return;
  const retainSet = retainColumnKeys ? new Set(retainColumnKeys) : null;
  const merged: Record<string, number> = {};
  for (const [key, value] of Object.entries(existing.weightsByColumnKey)) {
    if (retainSet === null || retainSet.has(key)) {
      merged[key] = value;
    }
  }
  for (const [key, value] of Object.entries(nextCanonicalWeights)) {
    if (Number.isFinite(value) && value > 0 && (retainSet === null || retainSet.has(key))) {
      delete merged[key];
      merged[key] = Number(value.toFixed(6));
    }
  }
  setMultiColumnGroupLayout(groupId, {
    ...existing,
    weightsByColumnKey: merged,
    updatedAt: Date.now(),
  });
}

export function resetMultiColumnGroupWeights(
  groupId: string,
  columnKeys?: readonly string[],
): void {
  ensureLoaded();
  const existing = layoutsByGroupId[groupId];
  if (!existing) return;
  if (!columnKeys) {
    setMultiColumnGroupLayout(groupId, {
      ...existing,
      weightsByColumnKey: {},
      updatedAt: Date.now(),
    });
    return;
  }
  const remaining: Record<string, number> = { ...existing.weightsByColumnKey };
  for (const key of columnKeys) delete remaining[key];
  setMultiColumnGroupLayout(groupId, {
    ...existing,
    weightsByColumnKey: remaining,
    updatedAt: Date.now(),
  });
}

export function __resetMultiColumnGroupLayoutsForTests(): void {
  loaded = true;
  layoutsByGroupId = {};
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {}
  }
  notifyListeners();
}

function sameStringArray(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((entry, index) => entry === right[index]);
}

function sameWeights(
  left: Readonly<Record<string, number>>,
  right: Readonly<Record<string, number>>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => left[key] === right[key]);
}

function samePortableSurfaces(
  left: readonly RightPanelSurface[],
  right: readonly RightPanelSurface[],
): boolean {
  if (left.length !== right.length) return false;
  return left.every((surface, index) => {
    const other = right[index];
    if (!other || surface.id !== other.id || surface.kind !== other.kind) return false;
    return JSON.stringify(surface) === JSON.stringify(other);
  });
}

function sameMultiColumnGroupLayout(
  left: MultiColumnGroupLayoutRecord | null,
  right: MultiColumnGroupLayoutRecord,
): boolean {
  if (left === null) return false;
  return (
    sameStringArray(left.visibleColumnKeys, right.visibleColumnKeys) &&
    sameStringArray(left.minimizedToolSurfaceIds, right.minimizedToolSurfaceIds) &&
    sameStringArray(left.knownMemberKeys, right.knownMemberKeys) &&
    sameStringArray(left.activeMemberKeys, right.activeMemberKeys) &&
    sameWeights(left.weightsByColumnKey, right.weightsByColumnKey) &&
    samePortableSurfaces(left.toolSurfaces, right.toolSurfaces)
  );
}

/**
 * Seeds a brand-new group layout for a newly created (or first-visited) group.
 * Manual merge initial state rule: only the current anchor thread (plus any already-visible
 * non-group tool cards on that thread) starts on canvas; all other existing group members start
 * off-canvas for the top shelf status chips.
 */
export function createInitialMultiColumnGroupLayout(input: {
  readonly activeThreadRef: ScopedThreadRef;
  readonly members: readonly EnvironmentThreadShell[];
  readonly visibleToolCardIds?: readonly string[] | undefined;
  readonly toolSurfaces?: readonly RightPanelSurface[] | undefined;
  readonly minimizedToolSurfaceIds?: readonly string[] | undefined;
  readonly seedWeightsByLocalId?: Readonly<Record<string, number>> | undefined;
  readonly now?: number | undefined;
}): MultiColumnGroupLayoutRecord {
  const anchorCanonicalKey = groupThreadColumnKey(input.activeThreadRef);
  const activeScopedKey = scopedThreadKey(input.activeThreadRef);
  const visibleColumnKeys = [
    anchorCanonicalKey,
    ...(input.visibleToolCardIds ?? []).filter(
      (id) => id !== MULTI_COLUMN_CHAT_COLUMN_ID && !isGroupThreadColumnKey(id),
    ),
  ];

  const weightsByColumnKey: Record<string, number> = {};
  if (input.seedWeightsByLocalId) {
    for (const [localId, weight] of Object.entries(input.seedWeightsByLocalId)) {
      if (!Number.isFinite(weight) || weight <= 0) continue;
      const canonical = localId === MULTI_COLUMN_CHAT_COLUMN_ID ? anchorCanonicalKey : localId;
      weightsByColumnKey[canonical] = Number(weight.toFixed(6));
    }
  }

  const knownMemberKeys = new Set<string>([activeScopedKey]);
  const activeMemberKeys = new Set<string>();
  for (const member of input.members) {
    if (member.archivedAt !== null) continue;
    const key = scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
    knownMemberKeys.add(key);
    if (member.settledOverride !== "settled") {
      activeMemberKeys.add(key);
    }
  }

  const capturedTools = capturePortableToolSurfaces(
    input.toolSurfaces ?? [],
    input.minimizedToolSurfaceIds ?? [],
    input.activeThreadRef,
  );

  return {
    visibleColumnKeys: [...new Set(visibleColumnKeys)],
    toolSurfaces: capturedTools.toolSurfaces,
    minimizedToolSurfaceIds: capturedTools.minimizedToolSurfaceIds,
    weightsByColumnKey,
    knownMemberKeys: [...knownMemberKeys],
    activeMemberKeys: [...activeMemberKeys],
    updatedAt: input.now ?? Date.now(),
  };
}

export interface ReconcileGroupLayoutInput {
  readonly existingLayout: MultiColumnGroupLayoutRecord | null;
  readonly activeThreadRef: ScopedThreadRef;
  readonly members: readonly EnvironmentThreadShell[];
  /** Live visible non-group-peer tool card IDs currently shown on the active thread. */
  readonly liveToolCardIds: readonly string[];
  /** Live non-group-peer surfaces on the active thread (for mirroring portable tools while staying in group). */
  readonly liveToolSurfaces?: readonly RightPanelSurface[] | undefined;
  readonly liveMinimizedToolSurfaceIds?: readonly string[] | undefined;
  /** Initial per-thread column weights used only when seeding a brand-new group layout. */
  readonly seedWeightsByLocalId?: Readonly<Record<string, number>> | undefined;
  /** Whether the desktop Sidebar is currently expanded (counts as 1 column toward the 4-column cap). */
  readonly sidebarExpanded: boolean;
  /** True while actively viewing the same group (not on initial entry from another thread/group). */
  readonly isLiveSameGroup: boolean;
  /** True when the same active route thread just transitioned from ungrouped -> this group live. */
  readonly isLiveEntryFromUngrouped: boolean;
  /** True when mirroring live rightPanelStore tool changes back into the group layout (false during entry hydration). */
  readonly mirrorLiveTools: boolean;
  readonly now?: number | undefined;
}

export interface ReconcileGroupLayoutResult {
  readonly layout: MultiColumnGroupLayoutRecord;
  readonly changed: boolean;
  readonly autoOpenedThreadRefs: readonly ScopedThreadRef[];
  readonly removedPeerThreadKeys: readonly string[];
}

function memberCreatedAtMs(member: EnvironmentThreadShell): number {
  const parsed = Date.parse(member.createdAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toolCardIdForSurface(surface: RightPanelSurface): string {
  switch (surface.kind) {
    case "files":
    case "file":
      return "container:files";
    case "diff":
      return "diff";
    case "terminal":
      return "container:terminal";
    case "subagents":
      return "subagents";
    case "pull-requests":
    case "pull-request":
      return "container:pull-requests";
    case "issue":
      return "container:issues";
    default:
      return surface.id;
  }
}

/**
 * Reconciles a group's stable layout across initial merge, live agent spawns (< 4 columns auto-open;
 * >= 4 columns stay off-canvas), member removal/settle cleanup, and the 1-visible-card safety floor.
 */
export function reconcileMultiColumnGroupLayout(
  input: ReconcileGroupLayoutInput,
): ReconcileGroupLayoutResult {
  const {
    existingLayout,
    activeThreadRef,
    members,
    liveToolCardIds,
    sidebarExpanded,
    isLiveSameGroup,
    isLiveEntryFromUngrouped,
    mirrorLiveTools,
  } = input;
  const now = input.now ?? Date.now();
  const activeScopedKey = scopedThreadKey(activeThreadRef);
  const anchorCanonicalKey = groupThreadColumnKey(activeThreadRef);

  const liveMembers = members.filter((member) => member.archivedAt === null);
  if (liveMembers.length === 0 && existingLayout !== null) {
    return {
      layout: existingLayout,
      changed: false,
      autoOpenedThreadRefs: [],
      removedPeerThreadKeys: [],
    };
  }
  const memberByScopedKey = new Map<string, EnvironmentThreadShell>();
  for (const member of liveMembers) {
    memberByScopedKey.set(scopedThreadKey(scopeThreadRef(member.environmentId, member.id)), member);
  }

  // Seed initial layout when no saved layout exists for this group yet.
  const seeded =
    existingLayout === null
      ? createInitialMultiColumnGroupLayout({
          activeThreadRef,
          members: liveMembers,
          visibleToolCardIds: liveToolCardIds,
          toolSurfaces: input.liveToolSurfaces,
          minimizedToolSurfaceIds: input.liveMinimizedToolSurfaceIds,
          seedWeightsByLocalId: input.seedWeightsByLocalId,
          now,
        })
      : existingLayout;

  // When transitioning live from ungrouped -> new group on the exact same route thread
  // (e.g. an Agent spawned a child thread in a single snapshot), treat other agent-created
  // members as newcomers rather than pre-known manual-merge members.
  const knownBeforeSet =
    existingLayout === null && isLiveEntryFromUngrouped
      ? new Set<string>([activeScopedKey])
      : new Set<string>(seeded.knownMemberKeys);
  const activeBeforeSet = new Set<string>(seeded.activeMemberKeys);

  const liveToolCardIdSet = new Set(
    liveToolCardIds.filter(
      (id) => id !== MULTI_COLUMN_CHAT_COLUMN_ID && !isGroupThreadColumnKey(id),
    ),
  );
  const savedPortableToolCardIds = new Set(
    seeded.toolSurfaces
      .filter((surface) => !seeded.minimizedToolSurfaceIds.includes(surface.id))
      .map(toolCardIdForSurface),
  );

  const nextVisible: string[] = [];
  const removedPeerThreadKeys: string[] = [];
  const nextWeights: Record<string, number> = { ...seeded.weightsByColumnKey };

  for (const columnKey of seeded.visibleColumnKeys) {
    const memberKey = scopedKeyFromGroupThreadColumnKey(columnKey);
    if (memberKey !== null) {
      const member = memberByScopedKey.get(memberKey);
      if (!member) {
        // Member was removed from the group, archived, or deleted.
        if (memberKey !== activeScopedKey) removedPeerThreadKeys.push(memberKey);
        delete nextWeights[columnKey];
        continue;
      }
      const transitionedToSettled =
        activeBeforeSet.has(memberKey) && member.settledOverride === "settled";
      if (transitionedToSettled) {
        if (memberKey !== activeScopedKey) removedPeerThreadKeys.push(memberKey);
        continue;
      }
      nextVisible.push(columnKey);
      continue;
    }

    // Tool card column: while mirroring live tools, keep only currently visible tool cards;
    // on entry hydration before rightPanelStore is synced, keep saved tool cards that are
    // either portable (about to be hydrated) or already present locally.
    if (mirrorLiveTools) {
      if (liveToolCardIdSet.has(columnKey)) {
        nextVisible.push(columnKey);
      }
    } else if (liveToolCardIdSet.has(columnKey) || savedPortableToolCardIds.has(columnKey)) {
      nextVisible.push(columnKey);
    }
  }

  if (mirrorLiveTools) {
    // Append newly revealed tool cards to the right without disturbing existing column order.
    const visibleSet = new Set(nextVisible);
    for (const toolCardId of liveToolCardIds) {
      if (
        toolCardId === MULTI_COLUMN_CHAT_COLUMN_ID ||
        isGroupThreadColumnKey(toolCardId) ||
        visibleSet.has(toolCardId)
      ) {
        continue;
      }
      nextVisible.push(toolCardId);
      visibleSet.add(toolCardId);
    }
  }

  // Agent live thread creation rule (< 4 total visible columns incl. expanded Sidebar -> auto-open on right;
  // >= 4 -> never disturb existing columns, keep newcomer off-canvas for top shelf status chips).
  const autoOpenedThreadRefs: ScopedThreadRef[] = [];
  if (isLiveSameGroup || isLiveEntryFromUngrouped) {
    const visibleSet = new Set(nextVisible);
    const newcomers = liveMembers
      .filter((member) => {
        const key = scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
        return (
          key !== activeScopedKey &&
          !knownBeforeSet.has(key) &&
          member.settledOverride !== "settled" &&
          isAgentCreatedGroupThread(member)
        );
      })
      .toSorted((left, right) => memberCreatedAtMs(left) - memberCreatedAtMs(right));

    const sidebarColumns = sidebarExpanded ? 1 : 0;
    let totalVisibleColumns = sidebarColumns + nextVisible.length;
    for (const newcomer of newcomers) {
      if (totalVisibleColumns >= MAX_AUTO_OPEN_GROUP_TOTAL_COLUMNS) break;
      const ref = scopeThreadRef(newcomer.environmentId, newcomer.id);
      const colKey = groupThreadColumnKey(ref);
      if (!visibleSet.has(colKey)) {
        nextVisible.push(colKey);
        visibleSet.add(colKey);
        autoOpenedThreadRefs.push(ref);
        totalVisibleColumns += 1;
      }
    }
  }

  // Safety floor: the canvas must always keep at least 1 visible card.
  if (nextVisible.length === 0) {
    const activeMember = memberByScopedKey.get(activeScopedKey);
    const firstUnsettled =
      activeMember && activeMember.settledOverride !== "settled"
        ? activeMember
        : liveMembers.find((member) => member.settledOverride !== "settled");
    const fallbackKey = firstUnsettled
      ? groupThreadColumnKey(scopeThreadRef(firstUnsettled.environmentId, firstUnsettled.id))
      : anchorCanonicalKey;
    nextVisible.push(fallbackKey);
  }

  const validMemberKeySet = new Set<string>([activeScopedKey, ...memberByScopedKey.keys()]);
  const nextKnownMemberKeys = [
    ...new Set([
      ...seeded.knownMemberKeys.filter((key) => validMemberKeySet.has(key)),
      activeScopedKey,
      ...memberByScopedKey.keys(),
    ]),
  ];
  const currentActiveMemberKeySet = new Set<string>(
    liveMembers
      .filter((member) => member.settledOverride !== "settled")
      .map((member) => scopedThreadKey(scopeThreadRef(member.environmentId, member.id))),
  );
  const nextActiveMemberKeys = [
    ...new Set([
      ...seeded.activeMemberKeys.filter((key) => currentActiveMemberKeySet.has(key)),
      ...currentActiveMemberKeySet,
    ]),
  ];

  const mirroredTools =
    mirrorLiveTools && input.liveToolSurfaces !== undefined
      ? capturePortableToolSurfaces(
          input.liveToolSurfaces,
          input.liveMinimizedToolSurfaceIds ?? [],
          activeThreadRef,
        )
      : null;
  const nextToolSurfaces = mirroredTools ? mirroredTools.toolSurfaces : seeded.toolSurfaces;
  const nextToolIds = new Set<string>(nextToolSurfaces.map((surface) => surface.id));
  const nextMinimizedToolIds = mirroredTools
    ? mirroredTools.minimizedToolSurfaceIds
    : seeded.minimizedToolSurfaceIds.filter((id) => nextToolIds.has(id));

  const nextLayout: MultiColumnGroupLayoutRecord = {
    visibleColumnKeys: [...new Set(nextVisible)],
    toolSurfaces: nextToolSurfaces,
    minimizedToolSurfaceIds: nextMinimizedToolIds,
    weightsByColumnKey: sanitizeWeights(nextWeights),
    knownMemberKeys: nextKnownMemberKeys,
    activeMemberKeys: nextActiveMemberKeys,
    updatedAt: existingLayout?.updatedAt ?? now,
  };

  const changed = !sameMultiColumnGroupLayout(existingLayout, nextLayout);
  return {
    layout: changed ? { ...nextLayout, updatedAt: now } : (existingLayout ?? nextLayout),
    changed,
    autoOpenedThreadRefs,
    removedPeerThreadKeys,
  };
}

/**
 * Manually opens (or focuses if already visible) a group member thread on canvas.
 * Never enforces a hard column cap or evicts existing cards.
 */
export function planOpenGroupThreadInLayout(
  layout: MultiColumnGroupLayoutRecord,
  threadRef: ScopedThreadRef,
  now = Date.now(),
): {
  readonly layout: MultiColumnGroupLayoutRecord;
  readonly alreadyVisible: boolean;
} {
  const canonicalKey = groupThreadColumnKey(threadRef);
  if (layout.visibleColumnKeys.includes(canonicalKey)) {
    return { layout, alreadyVisible: true };
  }
  const scopedKey = scopedThreadKey(threadRef);
  return {
    layout: {
      ...layout,
      visibleColumnKeys: [...layout.visibleColumnKeys, canonicalKey],
      knownMemberKeys: layout.knownMemberKeys.includes(scopedKey)
        ? layout.knownMemberKeys
        : [...layout.knownMemberKeys, scopedKey],
      updatedAt: now,
    },
    alreadyVisible: false,
  };
}

/**
 * Hides a visible column (main chat or peer thread) from the canvas without settling/deleting it.
 * Enforces the safety floor: refuses hiding when only 1 card remains visible.
 */
export function planHideColumnFromGroupLayout(
  layout: MultiColumnGroupLayoutRecord,
  canonicalKey: string,
  now = Date.now(),
): MultiColumnGroupLayoutRecord | null {
  if (layout.visibleColumnKeys.length <= 1) return null;
  if (!layout.visibleColumnKeys.includes(canonicalKey)) return null;
  const nextVisible = layout.visibleColumnKeys.filter((key) => key !== canonicalKey);
  if (nextVisible.length === 0) return null;
  return {
    ...layout,
    visibleColumnKeys: nextVisible,
    updatedAt: now,
  };
}

/**
 * Reorders columns within the group layout (treating main chat as a first-class peer column).
 */
export function planReorderGroupLayoutColumns(
  layout: MultiColumnGroupLayoutRecord,
  sourceCanonicalKey: string,
  targetCanonicalKey: string,
  now = Date.now(),
): MultiColumnGroupLayoutRecord | null {
  if (sourceCanonicalKey === targetCanonicalKey) return null;
  const fromIndex = layout.visibleColumnKeys.indexOf(sourceCanonicalKey);
  const toIndex = layout.visibleColumnKeys.indexOf(targetCanonicalKey);
  if (fromIndex < 0 || toIndex < 0) return null;
  const nextVisible = [...layout.visibleColumnKeys];
  const [moved] = nextVisible.splice(fromIndex, 1);
  if (!moved) return null;
  nextVisible.splice(toIndex, 0, moved);
  return {
    ...layout,
    visibleColumnKeys: nextVisible,
    updatedAt: now,
  };
}

/**
 * Plans settling a single thread in a group:
 * - Removes it from the visible canvas immediately;
 * - Reports whether it was the last active (unsettled) thread in the group (which settles the whole group);
 * - Picks a fallback active member to reveal if settling emptied the canvas while other active members remain.
 */
export function planSettleGroupThreadInLayout(input: {
  readonly layout: MultiColumnGroupLayoutRecord;
  readonly settledThreadRef: ScopedThreadRef;
  readonly members: readonly EnvironmentThreadShell[];
  readonly activeThreadRef: ScopedThreadRef;
  readonly now?: number | undefined;
}): {
  readonly nextLayout: MultiColumnGroupLayoutRecord;
  readonly isLastActiveThread: boolean;
  readonly revealedFallbackRef: ScopedThreadRef | null;
} {
  const { layout, settledThreadRef, members, activeThreadRef } = input;
  const now = input.now ?? Date.now();
  const settledScopedKey = scopedThreadKey(settledThreadRef);
  const settledCanonicalKey = groupThreadColumnKey(settledThreadRef);
  const activeScopedKey = scopedThreadKey(activeThreadRef);

  const remainingActiveMembers = members.filter((member) => {
    if (member.archivedAt !== null) return false;
    const key = scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
    return key !== settledScopedKey && member.settledOverride !== "settled";
  });
  const isLastActiveThread = remainingActiveMembers.length === 0;

  const nextVisible = layout.visibleColumnKeys.filter((key) => key !== settledCanonicalKey);
  let revealedFallbackRef: ScopedThreadRef | null = null;

  if (nextVisible.length === 0) {
    if (!isLastActiveThread) {
      const preferred =
        remainingActiveMembers.find(
          (member) =>
            scopedThreadKey(scopeThreadRef(member.environmentId, member.id)) === activeScopedKey,
        ) ?? remainingActiveMembers[0]!;
      revealedFallbackRef = scopeThreadRef(preferred.environmentId, preferred.id);
      nextVisible.push(groupThreadColumnKey(revealedFallbackRef));
    } else {
      // Safety floor in case the host does not navigate away after the whole group settles.
      nextVisible.push(groupThreadColumnKey(activeThreadRef));
    }
  }

  return {
    nextLayout: {
      ...layout,
      visibleColumnKeys: nextVisible,
      activeMemberKeys: layout.activeMemberKeys.filter((key) => key !== settledScopedKey),
      updatedAt: now,
    },
    isLastActiveThread,
    revealedFallbackRef,
  };
}

/**
 * Identifies peer group thread surfaces to strip from `rightPanelStore` when a group is
 * dissolved or the current thread leaves the group, preserving tool cards, side chats, and subagents.
 */
export function planGroupDissolutionSurfaceIds(input: {
  readonly surfaces: readonly RightPanelSurface[];
  readonly activeThreadRef: ScopedThreadRef;
  readonly sideChatThreadIds?: ReadonlySet<string> | undefined;
  readonly previousGroupMemberKeys?: ReadonlySet<string> | undefined;
  readonly isSubagentThread?: ((ref: ScopedThreadRef) => boolean) | undefined;
}): readonly string[] {
  const {
    surfaces,
    activeThreadRef,
    sideChatThreadIds,
    previousGroupMemberKeys,
    isSubagentThread,
  } = input;
  const toRemove: string[] = [];
  for (const surface of surfaces) {
    if (surface.kind !== "thread") continue;
    if (surface.groupPeer === true) {
      toRemove.push(surface.id);
      continue;
    }
    const targetRef = scopedRefForThreadSurface(surface, activeThreadRef.environmentId);
    const targetKey = scopedThreadKey(targetRef);
    const isSideChat =
      targetRef.environmentId === activeThreadRef.environmentId &&
      sideChatThreadIds?.has(surface.threadId) === true;
    const isSubagent = isSubagentThread?.(targetRef) === true;
    if (!isSideChat && !isSubagent && previousGroupMemberKeys?.has(targetKey)) {
      toRemove.push(surface.id);
    }
  }
  return toRemove;
}

/**
 * Resolves the ordered logical columns, main-chat visibility, maximized override, and
 * visible group-member thread keys from the group layout + live deck cards.
 */
export function resolveMultiColumnWorkspaceColumns(input: {
  readonly groupMode: boolean;
  readonly activeThreadRef: ScopedThreadRef | null;
  readonly groupLayout: MultiColumnGroupLayoutRecord | null;
  readonly visibleDeckCardIds: readonly string[];
  readonly groupThreadRefByCardId: ReadonlyMap<string, ScopedThreadRef>;
  readonly maximizedColumnId: string | null;
}): {
  readonly orderedColumnIds: readonly string[];
  readonly renderedColumnIds: readonly string[];
  readonly mainChatVisible: boolean;
  readonly effectiveMaximizedColumnId: string | null;
  readonly visibleThreadKeys: ReadonlySet<string>;
} {
  const {
    groupMode,
    activeThreadRef,
    groupLayout,
    visibleDeckCardIds,
    groupThreadRefByCardId,
    maximizedColumnId,
  } = input;

  let orderedColumnIds: string[];
  if (!groupMode || activeThreadRef === null || groupLayout === null) {
    orderedColumnIds = [MULTI_COLUMN_CHAT_COLUMN_ID, ...visibleDeckCardIds];
  } else {
    const visibleDeckSet = new Set(visibleDeckCardIds);
    const ordered: string[] = [];
    const seen = new Set<string>();
    for (const canonicalKey of groupLayout.visibleColumnKeys) {
      const localId = canonicalKeyToLocalColumnId(canonicalKey, activeThreadRef);
      if (localId === MULTI_COLUMN_CHAT_COLUMN_ID) {
        if (!seen.has(localId)) {
          ordered.push(localId);
          seen.add(localId);
        }
      } else if (visibleDeckSet.has(localId) && !seen.has(localId)) {
        ordered.push(localId);
        seen.add(localId);
      }
    }
    // Include any newly visible deck cards that have not been persisted into groupLayout yet.
    for (const cardId of visibleDeckCardIds) {
      if (!seen.has(cardId)) {
        ordered.push(cardId);
        seen.add(cardId);
      }
    }
    // Safety floor: guarantee at least one visible column.
    if (ordered.length === 0) {
      ordered.push(MULTI_COLUMN_CHAT_COLUMN_ID);
    }
    orderedColumnIds = ordered;
  }

  const mainChatVisible = orderedColumnIds.includes(MULTI_COLUMN_CHAT_COLUMN_ID);
  const effectiveMaximizedColumnId =
    maximizedColumnId !== null &&
    orderedColumnIds.length >= 2 &&
    orderedColumnIds.includes(maximizedColumnId)
      ? maximizedColumnId
      : null;
  const renderedColumnIds =
    effectiveMaximizedColumnId !== null ? [effectiveMaximizedColumnId] : orderedColumnIds;

  const visibleThreadKeys = new Set<string>();
  if (activeThreadRef !== null) {
    if (mainChatVisible) {
      visibleThreadKeys.add(scopedThreadKey(activeThreadRef));
    }
    for (const columnId of orderedColumnIds) {
      const peerRef = groupThreadRefByCardId.get(columnId);
      if (peerRef) visibleThreadKeys.add(scopedThreadKey(peerRef));
    }
  }

  return {
    orderedColumnIds,
    renderedColumnIds,
    mainChatVisible,
    effectiveMaximizedColumnId,
    visibleThreadKeys,
  };
}

/**
 * Deduplicates checkout/worktree targets across group members for Option B cross-worktree
 * Files / Diff / Terminal submenus in + Add.
 */
export function buildMultiColumnGroupCheckoutTargets(input: {
  readonly members: readonly EnvironmentThreadShell[];
  readonly activeThreadRef: ScopedThreadRef;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly terminalHidden: boolean;
  readonly canOperateTerminal: (environmentId: EnvironmentId) => boolean;
  readonly isCheckoutGitRepo?: (environmentId: EnvironmentId, cwd: string) => boolean | undefined;
}): readonly MultiColumnGroupCheckoutTarget[] {
  const nonArchived = input.members.filter((member) => member.archivedAt === null);
  const unsettled = nonArchived.filter((member) => member.settledOverride !== "settled");
  const pool = unsettled.length > 0 ? unsettled : nonArchived;
  const activeKey = scopedThreadKey(input.activeThreadRef);

  // Place the active thread's checkout first when present for predictable menu ordering.
  const ordered = [...pool].toSorted((left, right) => {
    const leftActive = scopedThreadKey(scopeThreadRef(left.environmentId, left.id)) === activeKey;
    const rightActive =
      scopedThreadKey(scopeThreadRef(right.environmentId, right.id)) === activeKey;
    if (leftActive !== rightActive) return leftActive ? -1 : 1;
    return memberCreatedAtMs(left) - memberCreatedAtMs(right);
  });

  const projectIds = new Set(
    ordered.map((member) => `${member.environmentId}:${member.projectId}`),
  );
  const multiProject = projectIds.size > 1;
  const seen = new Set<string>();
  const targets: MultiColumnGroupCheckoutTarget[] = [];

  for (const member of ordered) {
    const checkoutKey = `${member.environmentId}:${member.projectId}:${member.worktreePath ?? ""}`;
    if (seen.has(checkoutKey)) continue;
    seen.add(checkoutKey);

    const project = input.projectByKey.get(`${member.environmentId}:${member.projectId}`) ?? null;
    const cwd = member.worktreePath ?? project?.workspaceRoot ?? null;
    const knownGitRepo =
      cwd !== null ? input.isCheckoutGitRepo?.(member.environmentId, cwd) : undefined;
    const filesAvailable = project !== null;
    const diffAvailable =
      project !== null && ((knownGitRepo ?? true) || (project.trackedFolders?.length ?? 0) > 0);
    const terminalAvailable =
      !input.terminalHidden && project !== null && input.canOperateTerminal(member.environmentId);

    const projectTitle = project && !project.isScratch ? project.title : null;
    const branch = member.branch ?? null;
    const trimmedTitle = member.title.trim();
    const label = trimmedTitle || branch || projectTitle || member.id;
    const sublabelParts = [
      ...(multiProject && projectTitle && projectTitle !== label ? [projectTitle] : []),
      ...(branch && branch !== label ? [branch] : []),
    ];

    targets.push({
      key: checkoutKey,
      threadRef: scopeThreadRef(member.environmentId, member.id),
      label,
      ...(sublabelParts.length > 0 ? { sublabel: sublabelParts.join(" · ") } : {}),
      filesAvailable,
      diffAvailable,
      terminalAvailable,
    });
  }

  return targets;
}
