/**
 * [INPUT]: Stored messages, attribution, and verified artifact notes and selection snapshots.
 * [OUTPUT]: User message text, attachment cards, and artifact titles and feedback.
 * [POS]: Shared display rules for web and mobile chat and queue rows.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ScheduledTaskId } from "@t3tools/contracts/baseSchemas";
import type { OpenArtifactTypeId } from "@t3tools/contracts/bottega";
import type { ChatAttachment, ChatFileAttachment } from "@t3tools/contracts/chatAttachment";
import type {
  ComposerContextRecord,
  GuestMessageAttribution,
  OrchestrationMessageContext,
  ReviewCommentContextRecord,
} from "@t3tools/contracts/composerContext";
import type {
  OrchestrationV2Actor,
  OrchestrationV2CreationSource,
  OrchestrationV2IdleCompaction,
  OrchestrationV2TurnItem,
  OrchestrationV2UserMessageInputIntent,
} from "@t3tools/contracts/orchestrationV2";
import {
  collectComposerContextReferences,
  isAttachmentOnlyBootstrapPrompt,
  replaceComposerContextReferences,
} from "@t3tools/shared/composerContextReferences";
import { filePreviewKind } from "@t3tools/shared/filePreview";
import { imageMimeType } from "@t3tools/shared/image";
import { isFileQuoteReviewComment } from "@t3tools/shared/reviewCommentFormat";
import { voiceMessageDuration } from "@t3tools/shared/speech";
import { videoMimeType } from "@t3tools/shared/video";
import { mSource, msg, plural, part, select } from "gt-i18n";
import type { M } from "gt-i18n";

/** The working row while T3 Code's own compaction runs. */
export const IDLE_COMPACTING_LABELS = {
  beforeCacheExpires: msg("Compacting before the cache expires…"),
  onReturn: msg("Compacting…"),
} satisfies Record<OrchestrationV2IdleCompaction, string>;

/** Leads the finished compaction's token counts, in place of "Context compacted". */
export const IDLE_COMPACTION_TITLES = {
  beforeCacheExpires: msg("Auto-compacted before cache expiry"),
  onReturn: msg("Context compacted before sending"),
} satisfies Record<OrchestrationV2IdleCompaction, string>;

const LEGACY_AUTOMATION_PREFIX = /^\[Triggered by schedule task: [^\r\n]+\]\r?\n\r?\n/;
/** A message that moved here with its thread; see `importedMessageEvents` on the server. */
const MOVED_MESSAGE_ID = /^thread:import:[0-9a-f]+:\d+$/;
const LEGACY_AUTOMATION_MESSAGE_ID = /^scheduled-task-message:(.+):\d+:(?:scheduled|manual)$/;

// bottega: Untitled cards still identify which type the preview opens.
const untitledArtifact = {
  design: msg("Untitled design"),
  slides: msg("Untitled presentation"),
  docs: msg("Untitled document"),
  whiteboard: msg("Untitled whiteboard"),
  sheets: msg("Untitled spreadsheet"),
  data: msg("Untitled data report"),
  "design-system": msg("Untitled design system"),
  motion: msg("Untitled animation"),
} satisfies Record<OpenArtifactTypeId, string>;

export function artifactCardTitle(
  item: {
    readonly title?: string | null | undefined;
    readonly message: string;
    readonly openArtifactType?: OpenArtifactTypeId | undefined;
  },
  resolve: M,
): string {
  return (
    item.title ??
    (item.openArtifactType ? resolve(untitledArtifact[item.openArtifactType]) : item.message)
  );
}

// bottega: A verified receipt holds the original notes independently of the agent prompt.
type ArtifactFeedback = NonNullable<OrchestrationMessageContext["artifactFeedback"]>;
type ArtifactFeedbackEntry = ArtifactFeedback["entries"][number];
type ArtifactFeedbackSelection = NonNullable<
  Extract<ArtifactFeedbackEntry, { kind: "note" }>["selection"]
>;

export type ArtifactFeedbackPresentation = ArtifactFeedback & {
  readonly copyText: string;
  readonly legacyText: string | undefined;
};

type UserMessagePresentationSource = {
  readonly id?: string;
  readonly role: string;
  readonly text: string;
  readonly createdBy?: OrchestrationV2Actor;
  readonly creationSource?: OrchestrationV2CreationSource;
  readonly scheduledTaskId?: ScheduledTaskId | undefined;
  readonly context?:
    | {
        readonly guest?: GuestMessageAttribution | undefined;
        readonly artifactFeedback?: ArtifactFeedback | undefined;
      }
    | undefined;
};

export function readUserArtifactFeedback(message: UserMessagePresentationSource) {
  return message.role === "user" &&
    message.createdBy === "user" &&
    message.creationSource === "server" &&
    message.context?.guest === undefined &&
    message.scheduledTaskId === undefined
    ? message.context?.artifactFeedback
    : undefined;
}

export function artifactFeedbackEntryText(entry: ArtifactFeedbackEntry, resolve: M) {
  switch (entry.kind) {
    case "note":
      return entry.note;
    case "action":
      switch (entry.action) {
        case "design-repair":
          return resolve(msg("Requested a fix for artboard errors"));
        case "sheet-import":
          return resolve(msg("Requested an Excel import"));
        case "sheet-refresh":
          return resolve(msg("Requested a table refresh"));
      }
    case "legacy":
      return resolve(msg("Sent artifact feedback"));
  }
}

export function artifactFeedbackSelectionLabel(selection: ArtifactFeedbackSelection, resolve: M) {
  const { kind, count } = selection;
  if ("label" in selection && kind !== "elements" && kind !== "artboards") return selection.label;
  return kind === "artboards"
    ? resolve(
        msg`${plural({ count }, { one: part`${{ count }} selected artboard`, other: part`${{ count }} selected artboards` })}`,
      )
    : resolve(
        msg`${plural({ count }, { one: part`${{ count }} selected element`, other: part`${{ count }} selected elements` })}`,
      );
}

export function artifactFeedbackSelectionDetails(selection: ArtifactFeedbackSelection, resolve: M) {
  const listedLabel = (listed: number) =>
    listed > 0 && listed < selection.count
      ? resolve(msg`Showing ${{ listed }} of ${{ total: selection.count }}`)
      : undefined;
  if ("label" in selection && selection.kind !== "elements" && selection.kind !== "artboards") {
    const labels = (selection.items ?? []).slice(0, 5).map((item) => item.label ?? item.id);
    const context = [selection.where, selection.text].filter(Boolean).join(" · ");
    return {
      description: context || labels.join(" · "),
      itemLabels: context ? labels.join(" · ") : "",
      shown: listedLabel(labels.length),
    };
  }
  const items = selection.items?.slice(0, 5) ?? [];
  let boardNames =
    "artboards" in selection ? selection.artboards : selection.where ? [selection.where] : [];
  if (selection.kind === "artboards" && boardNames.length === 0) {
    boardNames = items.flatMap((item) => (item.label ? [item.label] : []));
  }
  const description = boardNames.map((name) => resolve(msg`Artboard ${{ name }}`));
  const labels: string[] = [];
  if (selection.kind === "elements") {
    const counts = new Map<string, number>();
    for (const item of items) {
      const kind = item.kind ?? "other";
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      if (item.label) labels.push(item.label);
    }
    for (const [kind, count] of counts) {
      description.push(
        resolve(
          msg`${select({ kind }, { image: part`${plural({ count }, { one: part`${{ count }} image`, other: part`${{ count }} images` })}`, line: part`${plural({ count }, { one: part`${{ count }} line`, other: part`${{ count }} lines` })}`, shape: part`${plural({ count }, { one: part`${{ count }} shape`, other: part`${{ count }} shapes` })}`, text: part`${plural({ count }, { one: part`${{ count }} text element`, other: part`${{ count }} text elements` })}`, other: part`${plural({ count }, { one: part`${{ count }} element`, other: part`${{ count }} elements` })}` })}`,
        ),
      );
    }
  }
  const listed = selection.kind === "artboards" ? boardNames.length : items.length;
  return {
    description: description.join(" · "),
    itemLabels: labels.join(" · "),
    shown: listedLabel(listed),
  };
}

export function artifactFeedbackMoreLabel(count: number, resolve: M) {
  return resolve(
    msg`${plural({ count }, { one: part`${{ count }} more feedback entry`, other: part`${{ count }} more feedback entries` })}`,
  );
}

/** A recording shown as a player already has a visible attachment. Hide its inline file reference. */
export function withoutVoiceReferences(
  text: string,
  context: OrchestrationMessageContext | undefined,
  attachments: readonly { readonly id: string }[],
): string {
  const ids = context?.records.flatMap((record) =>
    record.kind === "file" &&
    "attachmentId" in record &&
    voiceMessageDuration(record) !== null &&
    attachments.some((attachment) => attachment.id === record.attachmentId)
      ? [record.contextId]
      : [],
  );
  if (!ids?.length) return text;
  let result = "";
  let cursor = 0;
  for (const ref of collectComposerContextReferences(text)) {
    if (!ids.includes(ref.contextId)) continue;
    result += text.slice(cursor, ref.start);
    cursor = ref.end;
    if (text[cursor] === " " && (!result || result.endsWith(" "))) cursor++;
    if (cursor === text.length && result.endsWith(" ")) result = result.slice(0, -1);
  }
  return result + text.slice(cursor);
}

export function fileQuotePreview(record: ReviewCommentContextRecord) {
  // A selection within an excerpt can have a zero-based index relative to that excerpt.
  const firstLine = Number(/^L(\d+)/u.exec(record.rangeLabel)?.[1]) || record.startIndex + 1;
  const lines = record.diff.split(/\r?\n/, 2).map((text, offset) => ({
    number: firstLine + offset,
    text,
  }));
  return {
    lines,
    code: lines.some((line) => line.text.length > 1_000)
      ? null
      : lines.map((line) => line.text).join("\n"),
  };
}

export function splitUserMessageFileQuotes(
  source: string,
  records?: readonly ComposerContextRecord[],
) {
  const quotes: { record: ReviewCommentContextRecord; start: number }[] = [];
  if (!records?.some((record) => record.kind === "review-comment")) {
    return { text: source, quotes };
  }
  let text = "";
  let cursor = 0;
  for (const ref of collectComposerContextReferences(source)) {
    if (ref.kind !== "review-comment") continue;
    const record = records.find((item) => item.contextId === ref.contextId);
    if (
      record?.kind !== "review-comment" ||
      !("sectionId" in record) ||
      record.pullRequest ||
      !isFileQuoteReviewComment(record)
    ) {
      continue;
    }
    quotes.push({ record, start: ref.start });
    text += source.slice(cursor, ref.start);
    cursor = ref.end;
    if (source[cursor] === " " && (!text || text.endsWith(" "))) cursor++;
  }
  return { text: text + source.slice(cursor), quotes };
}

export function resolveUserMessageFileCards(message: {
  readonly text: string;
  readonly attachments: ReadonlyArray<ChatAttachment>;
  readonly context?: OrchestrationMessageContext | undefined;
}): ReadonlyArray<ChatFileAttachment> | null {
  const files = message.attachments.filter(
    (attachment): attachment is ChatFileAttachment =>
      attachment.type === "file" &&
      imageMimeType(attachment) === null &&
      videoMimeType(attachment) === null &&
      filePreviewKind(attachment) !== "audio",
  );
  if (files.length === 0 || files.length !== message.attachments.length) return null;
  const fileIds = new Set(files.map((file) => file.id));
  const remaining = replaceComposerContextReferences(message.text, (reference) => {
    const record = message.context?.records.find((item) => item.contextId === reference.contextId);
    return reference.kind === "file" &&
      record?.kind === "file" &&
      "attachmentId" in record &&
      fileIds.has(record.attachmentId)
      ? ""
      : reference.label || reference.kind;
  });
  return remaining.trim() === "" ? files : null;
}

export function resolveUserMessagePresentation(
  message: UserMessagePresentationSource,
  resolve: M = mSource,
): {
  readonly text: string;
  readonly attribution: "automation" | "agent" | "t3code" | "guest" | null;
  readonly scheduledTaskId: ScheduledTaskId | undefined;
  /** Set when `attribution` is "guest". */
  readonly guestName?: string;
  readonly artifactFeedback?: ArtifactFeedbackPresentation;
} {
  if (message.role !== "user") {
    return { text: message.text, attribution: null, scheduledTaskId: undefined };
  }
  // The stored text names the guest for the agent; people see the guest's own words.
  const guest = message.context?.guest;
  if (guest !== undefined) {
    return {
      text: guest.text,
      attribution: "guest",
      scheduledTaskId: undefined,
      guestName: guest.name,
    };
  }
  if (message.scheduledTaskId !== undefined) {
    return {
      text: message.text,
      attribution: "automation",
      // The task stayed on the other machine, so there is none here to look up or open.
      scheduledTaskId: MOVED_MESSAGE_ID.test(message.id ?? "")
        ? undefined
        : message.scheduledTaskId,
    };
  }
  // bottega: Keep authored notes and clipboard text separate from the receipt's agent context.
  const feedback = readUserArtifactFeedback(message);
  const firstEntry = feedback?.entries[0];
  if (feedback !== undefined && firstEntry !== undefined) {
    return {
      text: artifactFeedbackEntryText(firstEntry, resolve),
      attribution: null,
      scheduledTaskId: undefined,
      artifactFeedback: {
        ...feedback,
        copyText: feedback.entries
          .flatMap((entry) => (entry.kind === "note" ? [entry.note] : []))
          .join("\n\n"),
        legacyText: feedback.entries.some((entry) => entry.kind === "legacy")
          ? message.text
          : undefined,
      },
    };
  }
  const legacyPrefix = LEGACY_AUTOMATION_PREFIX.exec(message.text);
  const legacyTaskId = legacyPrefix
    ? LEGACY_AUTOMATION_MESSAGE_ID.exec(message.id ?? "")?.[1]
    : undefined;
  if (legacyPrefix !== null && (legacyTaskId !== undefined || message.createdBy === "agent")) {
    return {
      text: message.text.slice(legacyPrefix[0].length),
      attribution: "automation",
      scheduledTaskId: legacyTaskId === undefined ? undefined : ScheduledTaskId.make(legacyTaskId),
    };
  }
  return {
    // The agent needs words to start a turn; people sent only the attachments.
    text: isAttachmentOnlyBootstrapPrompt(message.text) ? "" : message.text,
    attribution:
      message.createdBy !== "agent"
        ? null
        : message.creationSource === "server"
          ? "t3code"
          : "agent",
    scheduledTaskId: undefined,
  };
}

type GroupableUserMessage = Parameters<typeof resolveUserMessagePresentation>[0] & {
  readonly inputIntent?: OrchestrationV2UserMessageInputIntent;
};

function isSteerIntent(intent: OrchestrationV2UserMessageInputIntent | undefined) {
  return intent === "steer" || intent === "promoted_queued_to_steer";
}

/** What the label on a user message says about its delivery, or null for no label. */
export function resolveUserMessageDelivery(input: {
  readonly intent: OrchestrationV2UserMessageInputIntent | undefined;
  readonly status: OrchestrationV2TurnItem["status"] | undefined;
  readonly continuesSteer: boolean;
}): {
  readonly isSteer: boolean;
  readonly state: "unread" | "cancelled" | "failed" | "delivered";
} | null {
  const isSteer = isSteerIntent(input.intent);
  // A queued message whose turn could not start is failed.
  if (input.status === "failed") return { isSteer, state: "failed" };
  if (!isSteer) return null;
  if (input.status === "cancelled") return { isSteer, state: "cancelled" };
  if (input.continuesSteer) return null;
  return { isSteer, state: input.status === "pending" ? "unread" : "delivered" };
}

export function resolveUserMessageGrouping(
  message: GroupableUserMessage | undefined,
  previous: GroupableUserMessage | undefined,
  next: GroupableUserMessage | undefined,
) {
  const isOwnMessage = (value: GroupableUserMessage | undefined) =>
    value?.role === "user" && resolveUserMessagePresentation(value).attribution === null;
  const isSteer = (value: GroupableUserMessage | undefined) => isSteerIntent(value?.inputIntent);
  const groupedWithPrevious = isOwnMessage(message) && isOwnMessage(previous);
  return {
    groupedWithPrevious,
    groupedWithNext: isOwnMessage(message) && isOwnMessage(next),
    continuesSteer: groupedWithPrevious && isSteer(message) && isSteer(previous),
  };
}
