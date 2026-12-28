/**
 * [INPUT]: Group members, visible and retained tools, and the saved layout for this group.
 * [OUTPUT]: Reversible column positions, a fallback conversation when the last tool leaves, and group checkout targets.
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
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";

import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";

import { reorderMultiColumnColumnIds } from "./multiColumnDeck.logic";
import { shouldAutoSurfaceClosedGroupMember } from "./multiColumnGroupChips.logic";
import type {
  MultiColumnGroupCheckoutTarget,
  MultiColumnGroupChipBucket,
  MultiColumnGroupContext,
} from "./multiColumnGroupTypes";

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
  /** Indices include other shelved columns, so restore order does not matter. */
  readonly shelvedColumns?: readonly { readonly key: string; readonly index: number }[];
  /** Column width weights keyed by canonical column key so widths survive switching members. */
  readonly weightsByColumnKey: Readonly<Record<string, number>>;
  /** Scoped thread keys already seen in this group so existing/hidden members never auto-reopen. */
  readonly knownMemberKeys: readonly string[];
  /** Scoped thread keys that were unsettled when last observed, to detect external settle transitions. */
  readonly activeMemberKeys: readonly string[];
  /** Scoped thread keys explicitly closed from the group workspace without settling (MRU first). */
  readonly closedMemberKeys?: readonly string[];
  readonly updatedAt: number;
}

const PersistedGroupLayoutSchema = Schema.Struct({
  visibleColumnKeys: Schema.Array(Schema.String),
  shelvedColumns: Schema.optional(
    Schema.Array(Schema.Struct({ key: Schema.String, index: Schema.Int })),
  ),
  weightsByColumnKey: Schema.Record(Schema.String, Schema.Finite),
  knownMemberKeys: Schema.Array(Schema.String),
  activeMemberKeys: Schema.optional(Schema.Array(Schema.String)),
  closedMemberKeys: Schema.optional(Schema.Array(Schema.String)),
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

export function parseGroupThreadColumnKey(columnKey: string): ScopedThreadRef | null {
  if (!columnKey.startsWith(GROUP_THREAD_COLUMN_PREFIX)) return null;
  return parseScopedThreadKey(columnKey.slice(GROUP_THREAD_COLUMN_PREFIX.length));
}

function scopedKeyFromGroupThreadColumnKey(columnKey: string): string | null {
  if (!columnKey.startsWith(GROUP_THREAD_COLUMN_PREFIX)) return null;
  const scoped = columnKey.slice(GROUP_THREAD_COLUMN_PREFIX.length);
  return scoped.length > 0 ? scoped : null;
}

function isAgentCreatedGroupThread(thread: Pick<EnvironmentThreadShell, "source">): boolean {
  const source = thread.source;
  if (!source) return false;
  return (
    source.createdBy === "agent" ||
    source.creationSource === "mcp" ||
    source.creationSource === "provider" ||
    source.creationSource === "server"
  );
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
  return {
    visibleColumnKeys: [...new Set(raw.visibleColumnKeys)],
    shelvedColumns: raw.shelvedColumns ?? [],
    weightsByColumnKey: sanitizeWeights(raw.weightsByColumnKey),
    knownMemberKeys: [...new Set(raw.knownMemberKeys)],
    activeMemberKeys: [...new Set(raw.activeMemberKeys ?? [])],
    closedMemberKeys: [...new Set(raw.closedMemberKeys ?? [])],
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
    closedMemberKeys: [...new Set(record.closedMemberKeys ?? [])],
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

function groupToolPrefix(ownerKey: string) {
  return `group-tool:${encodeURIComponent(ownerKey)}:`;
}

export function groupToolColumnKeyForThreadKey(threadKey: string, cardId: string): string {
  return groupToolPrefix(threadKey) + cardId;
}

/** Tool operations stay in their real thread's panel store. Only their positions belong to the group. */
export function groupToolColumnKey(ref: ScopedThreadRef, cardId: string): string {
  return groupToolColumnKeyForThreadKey(scopedThreadKey(ref), cardId);
}

function memberCreatedAtMs(member: EnvironmentThreadShell) {
  return Date.parse(member.createdAt) || 0;
}

export function groupMemberKey(member: Pick<EnvironmentThreadShell, "environmentId" | "id">) {
  return scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
}

// Keep hidden slots out of drag and resize calculations. Only a new card goes at the end.
function projectGroupColumns(
  previous: MultiColumnGroupLayoutRecord | null,
  visible: ReadonlySet<string>,
  retain: (key: string) => boolean = () => true,
) {
  const order = [...(previous?.visibleColumnKeys ?? [])];
  for (const { key, index } of previous?.shelvedColumns ?? []) order.splice(index, 0, key);
  const visibleColumnKeys: string[] = [];
  const shelvedColumns: { key: string; index: number }[] = [];
  for (const key of new Set([...order, ...visible])) {
    if (visible.has(key)) visibleColumnKeys.push(key);
    else if (retain(key))
      shelvedColumns.push({ key, index: visibleColumnKeys.length + shelvedColumns.length });
  }
  return { visibleColumnKeys, shelvedColumns };
}

export function reconcileMultiColumnGroupLayout(input: {
  readonly existingLayout: MultiColumnGroupLayoutRecord | null;
  readonly members: readonly EnvironmentThreadShell[];
  readonly visibleToolKeys: readonly string[];
  readonly retainedToolKeys?: readonly string[];
  readonly localLastVisitedAtById?: Readonly<Record<string, string>> | undefined;
  readonly sidebarExpanded: boolean;
  readonly live: boolean;
  /** A direct link can reveal a specific conversation once, without changing its role. */
  readonly reveal?: string | null;
  readonly fromUngrouped?: boolean | undefined;
  readonly now?: number;
}): MultiColumnGroupLayoutRecord {
  const { existingLayout: previous, visibleToolKeys, sidebarExpanded, reveal } = input;
  const members = input.members
    .filter((m) => m.archivedAt === null)
    .toSorted(
      (a, b) =>
        memberCreatedAtMs(a) - memberCreatedAtMs(b) ||
        groupMemberKey(a).localeCompare(groupMemberKey(b)),
    );
  const byKey = new Map(members.map((m) => [groupMemberKey(m), m]));
  const knownMemberKeys = [...byKey.keys()];
  const activeMemberKeys = members
    .filter((m) => m.settledOverride !== "settled")
    .map(groupMemberKey);
  const active = new Set(activeMemberKeys);
  const before = new Set(previous?.activeMemberKeys);
  const known = new Set(previous?.knownMemberKeys);
  const tools = new Set(visibleToolKeys);
  const retainedTools = new Set(input.retainedToolKeys ?? visibleToolKeys);
  const retain = (id: string) => {
    const key = scopedKeyFromGroupThreadColumnKey(id);
    return key === null ? retainedTools.has(id) : byKey.has(key);
  };
  const visible = new Set<string>();
  const weights: Record<string, number> = {};
  const column = (key: string) => GROUP_THREAD_COLUMN_PREFIX + key;
  for (const [id, weight] of Object.entries(previous?.weightsByColumnKey ?? {})) {
    if (retain(id)) weights[id] = weight;
  }
  for (const id of previous?.visibleColumnKeys ?? []) {
    const key = scopedKeyFromGroupThreadColumnKey(id);
    if (key === null ? tools.has(id) : byKey.has(key) && (!before.has(key) || active.has(key)))
      visible.add(id);
  }
  const candidates = activeMemberKeys.length ? activeMemberKeys : knownMemberKeys;
  const limit = MAX_AUTO_OPEN_GROUP_TOTAL_COLUMNS - Number(sidebarExpanded);
  // Direct links preserve a manual merge's starting conversation. A fresh group URL has no such preference.
  if (reveal && byKey.has(reveal)) visible.add(column(reveal));
  if (!previous && !visible.size) {
    for (const key of candidates.slice(0, Math.max(1, limit - tools.size)))
      visible.add(column(key));
  }
  for (const id of tools) visible.add(id);
  if (input.live && (previous || input.fromUngrouped)) {
    for (const member of members) {
      if (visible.size >= limit) break;
      const key = groupMemberKey(member);
      if (!known.has(key) && active.has(key) && isAgentCreatedGroupThread(member))
        visible.add(column(key));
    }
  }
  if (!visible.size && candidates[0]) {
    // Return to the last tool's conversation even if it was not the first thread in the group.
    const last = previous?.visibleColumnKeys[0];
    const owner = knownMemberKeys.find((key) => last?.startsWith(groupToolPrefix(key)));
    visible.add(column(owner ?? candidates[0]));
  }
  const { visibleColumnKeys, shelvedColumns } = projectGroupColumns(previous, visible, retain);
  // Closed-but-unsettled threads auto-resurface to the top shelf when they need attention or start running.
  const closedMemberKeys = (previous?.closedMemberKeys ?? []).filter((key) => {
    if (!active.has(key)) return false;
    if (visible.has(column(key))) return false;
    const member = byKey.get(key);
    if (!member) return false;
    return !shouldAutoSurfaceClosedGroupMember(member, input.localLastVisitedAtById?.[key]);
  });
  if (
    previous &&
    sameStringArray(previous.visibleColumnKeys, visibleColumnKeys) &&
    (previous.shelvedColumns?.length ?? 0) === shelvedColumns.length &&
    shelvedColumns.every(
      ({ key, index }, i) =>
        previous.shelvedColumns?.[i]?.key === key && previous.shelvedColumns[i]?.index === index,
    ) &&
    sameStringArray(previous.knownMemberKeys, knownMemberKeys) &&
    sameStringArray(previous.activeMemberKeys, activeMemberKeys) &&
    sameStringArray(previous.closedMemberKeys ?? [], closedMemberKeys) &&
    sameWeights(previous.weightsByColumnKey, weights)
  )
    return previous;
  return {
    visibleColumnKeys,
    shelvedColumns,
    weightsByColumnKey: weights,
    knownMemberKeys,
    activeMemberKeys,
    closedMemberKeys,
    updatedAt: input.now ?? Date.now(),
  };
}

/** Keep unloaded columns in their saved positions when editing a partially restored group. */
export function groupLayoutForEdit(
  saved: MultiColumnGroupLayoutRecord | null,
  current: MultiColumnGroupLayoutRecord,
): MultiColumnGroupLayoutRecord {
  if (!saved) return current;
  return {
    ...current,
    ...projectGroupColumns(
      saved,
      new Set([...saved.visibleColumnKeys, ...current.visibleColumnKeys]),
    ),
    knownMemberKeys: [...new Set([...saved.knownMemberKeys, ...current.knownMemberKeys])],
    activeMemberKeys: [...new Set([...saved.activeMemberKeys, ...current.activeMemberKeys])],
    closedMemberKeys: [
      ...new Set([...(saved.closedMemberKeys ?? []), ...(current.closedMemberKeys ?? [])]),
    ],
    weightsByColumnKey: { ...saved.weightsByColumnKey, ...current.weightsByColumnKey },
  };
}

export function focusedGroupColumn(rendered: readonly string[], focusedId: string | null) {
  return focusedId && rendered.includes(focusedId) ? focusedId : (rendered[0] ?? null);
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
      ...projectGroupColumns(layout, new Set([...layout.visibleColumnKeys, canonicalKey])),
      knownMemberKeys: layout.knownMemberKeys.includes(scopedKey)
        ? layout.knownMemberKeys
        : [...layout.knownMemberKeys, scopedKey],
      closedMemberKeys: (layout.closedMemberKeys ?? []).filter((key) => key !== scopedKey),
      updatedAt: now,
    },
    alreadyVisible: false,
  };
}

/**
 * Hides a visible column (conversation or tool) to the top shelf without closing or settling it.
 * Enforces the safety floor: refuses hiding when only 1 card remains visible.
 */
export function planHideColumnFromGroupLayout(
  layout: MultiColumnGroupLayoutRecord,
  canonicalKey: string,
  now = Date.now(),
): MultiColumnGroupLayoutRecord | null {
  if (layout.visibleColumnKeys.length <= 1) return null;
  if (!layout.visibleColumnKeys.includes(canonicalKey)) return null;
  const nextVisible = new Set(layout.visibleColumnKeys);
  nextVisible.delete(canonicalKey);
  const scopedKey = scopedKeyFromGroupThreadColumnKey(canonicalKey);
  return {
    ...layout,
    ...projectGroupColumns(layout, nextVisible),
    closedMemberKeys: scopedKey
      ? (layout.closedMemberKeys ?? []).filter((key) => key !== scopedKey)
      : (layout.closedMemberKeys ?? []),
    updatedAt: now,
  };
}

/**
 * Closes a visible group conversation card from the workspace into the Closed dropdown without
 * settling the underlying thread. Enforces the safety floor when only 1 card remains visible.
 */
export function planCloseColumnFromGroupLayout(
  layout: MultiColumnGroupLayoutRecord,
  canonicalKey: string,
  now = Date.now(),
): MultiColumnGroupLayoutRecord | null {
  if (layout.visibleColumnKeys.length <= 1) return null;
  if (!layout.visibleColumnKeys.includes(canonicalKey)) return null;
  const nextVisible = new Set(layout.visibleColumnKeys);
  nextVisible.delete(canonicalKey);
  const scopedKey = scopedKeyFromGroupThreadColumnKey(canonicalKey);
  const existingClosed = layout.closedMemberKeys ?? [];
  const nextClosed = scopedKey
    ? [scopedKey, ...existingClosed.filter((key) => key !== scopedKey)]
    : existingClosed;
  return {
    ...layout,
    ...projectGroupColumns(layout, nextVisible),
    closedMemberKeys: nextClosed,
    updatedAt: now,
  };
}

/**
 * Closes a group conversation (either on-canvas when >= 2 columns are visible, or already minimized
 * on the top shelf) into the Closed dropdown without settling the thread.
 */
export function planCloseGroupThreadInLayout(
  layout: MultiColumnGroupLayoutRecord,
  threadRef: ScopedThreadRef,
  now = Date.now(),
): MultiColumnGroupLayoutRecord | null {
  const canonicalKey = groupThreadColumnKey(threadRef);
  if (layout.visibleColumnKeys.includes(canonicalKey)) {
    return planCloseColumnFromGroupLayout(layout, canonicalKey, now);
  }
  const scopedKey = scopedThreadKey(threadRef);
  const existingClosed = layout.closedMemberKeys ?? [];
  return {
    ...layout,
    closedMemberKeys: [scopedKey, ...existingClosed.filter((key) => key !== scopedKey)],
    updatedAt: now,
  };
}

/**
 * Reorders columns within the group layout.
 */
export function planReorderGroupLayoutColumns(
  layout: MultiColumnGroupLayoutRecord,
  sourceCanonicalKey: string,
  targetCanonicalKey: string,
  now = Date.now(),
): MultiColumnGroupLayoutRecord | null {
  const nextVisible = reorderMultiColumnColumnIds(
    layout.visibleColumnKeys,
    sourceCanonicalKey,
    targetCanonicalKey,
  );
  if (!nextVisible) return null;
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
  readonly now?: number | undefined;
}): {
  readonly nextLayout: MultiColumnGroupLayoutRecord;
  readonly isLastActiveThread: boolean;
  readonly revealedFallbackRef: ScopedThreadRef | null;
} {
  const { layout, settledThreadRef, members } = input;
  const now = input.now ?? Date.now();
  const settledScopedKey = scopedThreadKey(settledThreadRef);
  const settledCanonicalKey = groupThreadColumnKey(settledThreadRef);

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
      const preferred = remainingActiveMembers[0]!;
      revealedFallbackRef = scopeThreadRef(preferred.environmentId, preferred.id);
      nextVisible.push(groupThreadColumnKey(revealedFallbackRef));
    } else {
      // Safety floor in case the user does not navigate away after the whole group settles.
      nextVisible.push(settledCanonicalKey);
    }
  }

  return {
    nextLayout: {
      ...layout,
      ...projectGroupColumns(layout, new Set(nextVisible)),
      activeMemberKeys: layout.activeMemberKeys.filter((key) => key !== settledScopedKey),
      closedMemberKeys: (layout.closedMemberKeys ?? []).filter((key) => key !== settledScopedKey),
      updatedAt: now,
    },
    isLastActiveThread,
    revealedFallbackRef,
  };
}

export function buildMultiColumnGroupCheckoutTargets(input: {
  readonly members: readonly EnvironmentThreadShell[];
  readonly focusedThreadRef: ScopedThreadRef;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly terminalHidden: boolean;
  readonly canOperateTerminal: (environmentId: EnvironmentId) => boolean;
  readonly isCheckoutGitRepo?: (environmentId: EnvironmentId, cwd: string) => boolean | undefined;
}): readonly MultiColumnGroupCheckoutTarget[] {
  const nonArchived = input.members.filter((member) => member.archivedAt === null);
  const unsettled = nonArchived.filter((member) => member.settledOverride !== "settled");
  const pool = unsettled.length > 0 ? unsettled : nonArchived;
  const activeKey = scopedThreadKey(input.focusedThreadRef);

  // Place the focused conversation's checkout first when present for predictable menu ordering.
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
