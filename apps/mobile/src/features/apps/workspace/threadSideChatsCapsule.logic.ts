/**
 * [INPUT]: Live side-chat thread shells, FloatingWorkingControl layout widths, composer eligibility flags, and draft text.
 * [OUTPUT]: Mobile side-chat status projection, width-aware FloatingWorkingControl layout metrics, capsule presentation, and /side prefill helper.
 * [POS]: Pure presentation and layout logic for Bottega's unified floating side-chat capsule on mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  deriveThreadSideChats,
  type ThreadSideChatResource,
} from "@t3tools/client-runtime/bottega/thread-panel-resources";
import {
  resolveThreadConnectionStatus,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";

export type MobileSideChatStatus =
  | "approval"
  | "input"
  | "running"
  | "preparing"
  | "queued"
  | "waiting"
  | "connecting"
  | "reconnecting"
  | "failed"
  | "offline"
  | "idle";

export interface MobileSideChatItem {
  readonly id: ThreadId;
  readonly title: string;
  readonly status: MobileSideChatStatus;
  readonly updatedAt: string;
  readonly shell: EnvironmentThreadShell;
}

export type SideChatsCapsulePresentation =
  | {
      readonly mode: "single";
      readonly action: "open-thread";
      readonly count: 1;
      readonly priorityStatus: MobileSideChatStatus;
      readonly singleSideChat: MobileSideChatItem;
      readonly titleMaxWidth: number;
    }
  | {
      readonly mode: "count";
      readonly action: "open-sheet";
      readonly count: number;
      readonly priorityStatus: MobileSideChatStatus;
      readonly singleSideChat: null;
      readonly labelMaxWidth: number;
    }
  | {
      readonly mode: "compact";
      readonly action: "open-thread" | "open-sheet";
      readonly count: number;
      readonly priorityStatus: MobileSideChatStatus;
      readonly singleSideChat: MobileSideChatItem | null;
    };

export interface FloatingSideChatsLayoutMetrics {
  readonly hasSideChats: boolean;
  readonly crowded: boolean;
  readonly availableWidth: number;
  readonly previewCompact: boolean;
  readonly dividerBeforeSideChats: boolean;
  readonly dividerBeforePreview: boolean;
  readonly dividerBeforeQueue: boolean;
}

const MIN_SINGLE_TITLE_MAX_WIDTH = 72;
const MAX_SINGLE_TITLE_MAX_WIDTH = 184;
// px-3.5 (28) + icon/dot (14) + two gap-2 gutters (16) + chevron (10).
const SEGMENT_CHROME_OVERHEAD = 68;
// Base text width at 1x font scale for the widest localized count label (e.g. French "N discussions annexes").
const COUNT_LABEL_MIN_WIDTH_BASE = 144;
const SIDE_CHAT_COMMAND_PREFIX = "/side ";
const EXISTING_SIDE_COMMAND_RE = /^\/(?:side|btw)(?:\s|$)/i;

function resolveSideChatStatus(
  resource: ThreadSideChatResource,
  shell: EnvironmentThreadShell,
): MobileSideChatStatus {
  if (resource.attention === "approval") return "approval";
  if (resource.attention === "user_input") return "input";
  const connectionStatus = resolveThreadConnectionStatus(shell);
  if (connectionStatus !== null) return connectionStatus;
  if (
    shell.runtime?.status === "failed" ||
    resource.status === "failed" ||
    resource.status === "error"
  ) {
    return "failed";
  }
  const runStatus = shell.runtime?.status ?? (resource.active ? resource.status : null);
  if (runStatus === "queued") return "queued";
  if (
    runStatus === "waiting" ||
    runStatus === "idle" ||
    (runStatus === "running" && shell.blockedOnThreadWait === true)
  ) {
    return "waiting";
  }
  if (runStatus === "preparing" || runStatus === "starting") return "preparing";
  if (runStatus === "running" || resource.active || shell.remoteWorking === true) return "running";
  return "idle";
}

function statusPriorityRank(status: MobileSideChatStatus): number {
  switch (status) {
    case "approval":
      return 0;
    case "input":
      return 1;
    case "running":
      return 2;
    case "preparing":
      return 3;
    case "queued":
      return 4;
    case "waiting":
      return 5;
    case "reconnecting":
      return 6;
    case "connecting":
      return 7;
    case "failed":
      return 8;
    case "offline":
      return 9;
    case "idle":
      return 10;
  }
}

/**
 * Projects live side-chat shells into mobile display rows, preserving the shared launcher order
 * while separating connection state and actual run states for accurate row subtitles.
 */
export function deriveMobileSideChatItems(input: {
  readonly currentThreadId: ThreadId;
  readonly liveShells: ReadonlyArray<EnvironmentThreadShell>;
}): ReadonlyArray<MobileSideChatItem> {
  if (input.liveShells.length === 0) return [];
  const shellById = new Map(input.liveShells.map((shell) => [shell.id, shell] as const));
  const resources = deriveThreadSideChats({
    currentThreadId: input.currentThreadId,
    liveShells: input.liveShells,
  });

  const items: MobileSideChatItem[] = [];
  for (const resource of resources) {
    const shell = shellById.get(resource.threadId);
    if (!shell) continue;
    items.push({
      id: resource.threadId,
      title: resource.title,
      status: resolveSideChatStatus(resource, shell),
      updatedAt: shell.updatedAt,
      shell,
    });
  }
  return items;
}

/** Picks the highest-urgency status across all side chats for the capsule indicator dot. */
export function resolveSideChatsPriorityStatus(
  sideChats: ReadonlyArray<Pick<MobileSideChatItem, "status">>,
): MobileSideChatStatus {
  let highest: MobileSideChatStatus = "idle";
  let highestRank = statusPriorityRank(highest);
  for (const item of sideChats) {
    const rank = statusPriorityRank(item.status);
    if (rank < highestRank) {
      highest = item.status;
      highestRank = rank;
      if (highestRank === 0) break;
    }
  }
  return highest;
}

/**
 * Resolves divider visibility, preview compaction, and remaining capsule width for side chats
 * inside FloatingWorkingControl so the inherited component stays minimal.
 */
export function resolveFloatingSideChatsMetrics(input: {
  readonly sideChatCount: number;
  readonly hasStatus: boolean;
  readonly hasExtensionStatus: boolean;
  readonly hasActions: boolean;
  readonly hasQueue: boolean;
  readonly hasDevicePreview: boolean;
  readonly hasBrowserPreview: boolean;
  readonly controlHeight: number;
  readonly rowWidth: number;
  readonly reservedWidth: number;
  readonly previewWidth: number;
  readonly queueWidth: number;
}): FloatingSideChatsLayoutMetrics {
  const hasSideChats = input.sideChatCount > 0;
  const hasPreview = input.hasDevicePreview || input.hasBrowserPreview;
  const hasLeadingStatus = input.hasStatus || input.hasExtensionStatus || input.hasActions;
  const effectivePreviewWidth = hasPreview
    ? input.previewWidth > 0
      ? input.previewWidth
      : (input.hasDevicePreview ? input.controlHeight : 0) +
        (input.hasBrowserPreview ? input.controlHeight : 0)
    : 0;
  const availableWidth = Math.max(
    0,
    input.rowWidth -
      input.reservedWidth -
      effectivePreviewWidth -
      (input.hasQueue ? input.queueWidth : 0),
  );
  return {
    hasSideChats,
    crowded: hasLeadingStatus || input.hasQueue,
    availableWidth,
    previewCompact:
      input.hasStatus ||
      input.hasQueue ||
      hasSideChats ||
      (input.hasDevicePreview && input.hasBrowserPreview),
    dividerBeforeSideChats: hasLeadingStatus,
    dividerBeforePreview: hasLeadingStatus || hasSideChats,
    dividerBeforeQueue: hasLeadingStatus || hasSideChats || hasPreview,
  };
}

/**
 * Resolves how the side-chat segment renders inside FloatingWorkingControl:
 * - 1 side chat with room -> inline title that opens the side chat in a single tap.
 * - 2+ side chats with room -> count trigger that opens the native side-chats sheet.
 * - Crowded capsule or narrow pane where the full segment cannot fit -> compact icon + count.
 */
export function resolveSideChatsCapsulePresentation(input: {
  readonly sideChats: ReadonlyArray<MobileSideChatItem>;
  readonly crowded: boolean;
  readonly availableWidth: number;
  readonly fontScale?: number;
}): SideChatsCapsulePresentation | null {
  const count = input.sideChats.length;
  if (count === 0) return null;

  const fontScale =
    typeof input.fontScale === "number" && Number.isFinite(input.fontScale)
      ? Math.max(1, input.fontScale)
      : 1;
  const minSingleTitleWidth = Math.ceil(MIN_SINGLE_TITLE_MAX_WIDTH * fontScale);
  const minSingleSegmentWidth = minSingleTitleWidth + SEGMENT_CHROME_OVERHEAD;
  const minCountSegmentWidth =
    Math.ceil(COUNT_LABEL_MIN_WIDTH_BASE * fontScale) + SEGMENT_CHROME_OVERHEAD;
  const priorityStatus = resolveSideChatsPriorityStatus(input.sideChats);
  const first = input.sideChats[0]!;

  if (count === 1) {
    if (input.crowded || input.availableWidth < minSingleSegmentWidth) {
      return {
        mode: "compact",
        action: "open-thread",
        count: 1,
        priorityStatus,
        singleSideChat: first,
      };
    }
    const rawMaxWidth = Math.floor(input.availableWidth - SEGMENT_CHROME_OVERHEAD);
    const titleMaxWidth = Math.min(MAX_SINGLE_TITLE_MAX_WIDTH, rawMaxWidth);
    return {
      mode: "single",
      action: "open-thread",
      count: 1,
      priorityStatus,
      singleSideChat: first,
      titleMaxWidth,
    };
  }

  if (input.crowded || input.availableWidth < minCountSegmentWidth) {
    return {
      mode: "compact",
      action: "open-sheet",
      count,
      priorityStatus,
      singleSideChat: null,
    };
  }

  return {
    mode: "count",
    action: "open-sheet",
    count,
    priorityStatus,
    singleSideChat: null,
    labelMaxWidth: Math.max(0, Math.floor(input.availableWidth - SEGMENT_CHROME_OVERHEAD)),
  };
}

/** Whether the side-chat sheet/menu may safely prefill `/side` into the live composer draft. */
export function canPrefillSideChatInComposer(input: {
  readonly offersSideChat: boolean;
  readonly isDraft: boolean;
  readonly canOperateThread: boolean;
  readonly hasQueuedRunEdit: boolean;
  readonly isSavingQueuedEdit: boolean;
  readonly hasPendingApproval: boolean;
  readonly hasPendingUserInput: boolean;
  readonly showSettledComposer: boolean;
  readonly isProviderSubagent: boolean;
  readonly composerSlotHidden: boolean;
  readonly composerDraftKey: string | null;
  readonly pendingSendOwnerKey: string | null;
}): boolean {
  return (
    input.offersSideChat &&
    !input.isDraft &&
    input.canOperateThread &&
    !input.hasQueuedRunEdit &&
    !input.isSavingQueuedEdit &&
    !input.hasPendingApproval &&
    !input.hasPendingUserInput &&
    !input.showSettledComposer &&
    !input.isProviderSubagent &&
    !input.composerSlotHidden &&
    input.composerDraftKey !== null &&
    input.pendingSendOwnerKey !== input.composerDraftKey
  );
}

/**
 * Prepares the composer draft for starting a new side chat while preserving multiline first-line
 * indentation (for pasted code or YAML) and avoiding duplicate `/side` or `/btw` prefixes.
 */
export function resolveSideChatDraftPrefill(currentDraft: string): string {
  const trimmedStart = currentDraft.trimStart();
  if (trimmedStart.length === 0) return SIDE_CHAT_COMMAND_PREFIX;
  if (EXISTING_SIDE_COMMAND_RE.test(trimmedStart)) {
    return /^\/(?:side|btw)$/i.test(trimmedStart.trimEnd())
      ? `${trimmedStart.trimEnd()} `
      : currentDraft;
  }
  const body = currentDraft.replace(/^\s*\n/u, "");
  if (body.trimEnd().includes("\n")) {
    return `/side\n${body}`;
  }
  return `${SIDE_CHAT_COMMAND_PREFIX}${trimmedStart}`;
}

/** Chooses a comfortable initial iOS sheet detent height for the side-chats list. */
export function resolveSideChatsSheetInitialDetent(
  sideChatCount: number,
  offersNewSideChat: boolean,
): number {
  const rows = sideChatCount + (offersNewSideChat ? 1 : 0);
  if (rows <= 2) return 0.36;
  if (rows <= 4) return 0.48;
  return 0.62;
}
