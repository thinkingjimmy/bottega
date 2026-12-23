/**
 * [INPUT]: A thread, its sent message, and the composer's draft store.
 * [OUTPUT]: An isolated draft and the edit session for that message.
 * [POS]: Preserves the regular draft and tracks whether the edit still needs a rewind.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { MessageId } from "@t3tools/contracts/baseSchemas";
import type {
  EnvironmentContextRecord,
  ThreadContextRecord,
} from "@t3tools/contracts/composerContext";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { useAtomValue } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import {
  messageEditDraftId,
  useComposerDraftStore,
  type ComposerFileAttachment,
  type ComposerImageAttachment,
  type DraftId,
} from "~/composerDraftStore";
import { recallableComposerPrompt } from "~/components/chat/composerPromptHistory";
import {
  collectInlineContextIds,
  ensureInlineContextReferences,
  formatInlineContextReference,
  removeInlineContextReference,
  type ComposerContextReference,
} from "@t3tools/client-runtime/composer-editor/inline-context-references";
import {
  asKnownContextRecord,
  fileContextReference,
  imageContextReference,
  isResponseContextRecord,
  reviewCommentContextId,
  reviewCommentContextReference,
  reviewCommentFromRecord,
  terminalContextDraftFromRecord,
  terminalContextReference,
} from "~/lib/composerContextRecords";
import type { TerminalContextDraft } from "~/lib/terminalContext";
import type { ReviewCommentContext } from "~/reviewCommentContext";
import { releaseDraftAttachments } from "~/lib/attachmentUploadQueue";
import { randomUUID } from "~/lib/utils";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import type { ChatMessage } from "~/types";

export interface MessageEditTarget {
  readonly messageId: MessageId;
  readonly turnCount: number;
}

export interface MessageEdit extends MessageEditTarget {
  readonly draftId: DraftId;
  readonly restoreFiles: boolean;
  readonly rewound: boolean;
}

const messageEditAtom = Atom.family((_threadKey: string) =>
  Atom.make<MessageEdit | null>(null).pipe(Atom.keepAlive),
);

export function useMessageEdit(threadRef: ScopedThreadRef): MessageEdit | null {
  return useAtomValue(messageEditAtom(scopedThreadKey(threadRef)));
}

export function readMessageEdit(threadRef: ScopedThreadRef): MessageEdit | null {
  return appAtomRegistry.get(messageEditAtom(scopedThreadKey(threadRef)));
}

export function beginMessageEdit(
  threadRef: ScopedThreadRef,
  target: MessageEditTarget,
  message: ChatMessage,
  restoreFiles: boolean,
  attachments: readonly File[],
): void {
  if (readMessageEdit(threadRef) !== null) return;
  const draftId = messageEditDraftId(threadRef, randomUUID());
  const store = useComposerDraftStore.getState();
  const images: ComposerImageAttachment[] = [];
  const files: ComposerFileAttachment[] = [];
  const attachmentRefs = new Map<string, ComposerContextReference>();
  attachments.forEach((file, index) => {
    const original = message.attachments?.[index];
    if (!original) return;
    const attachment = {
      id: randomUUID(),
      name: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      file,
    };
    if (original.type === "image") {
      const image = {
        ...attachment,
        type: "image" as const,
        previewUrl: URL.createObjectURL(file),
      };
      images.push(image);
      attachmentRefs.set(original.id, imageContextReference(image));
    } else {
      const restoredFile = { ...attachment, type: "file" as const };
      files.push(restoredFile);
      attachmentRefs.set(original.id, fileContextReference(restoredFile));
    }
  });

  const sourceRecords = message.context?.records ?? [];
  const records = sourceRecords.filter(
    (record) =>
      record.kind === "thread" ||
      record.kind === "environment" ||
      record.kind === "response" ||
      record.kind === "skill" ||
      // bottega: Keep built-in skill options (e.g. design-options) when editing a sent message.
      record.kind === "bottega-skill",
  );
  const replacementRefs = new Map(
    sourceRecords.flatMap((record) => {
      const known = asKnownContextRecord(record);
      if (known?.kind !== "file" && known?.kind !== "image") return [];
      const replacement = attachmentRefs.get(known.attachmentId);
      return replacement ? [[known.contextId, replacement] as const] : [];
    }),
  );
  const terminalContexts: TerminalContextDraft[] = [];
  for (const candidate of sourceRecords) {
    const known = asKnownContextRecord(candidate);
    if (known?.kind !== "terminal") continue;
    const imported = terminalContextDraftFromRecord(known, threadRef.threadId);
    const restored = terminalContexts.some((entry) => entry.id === imported.id)
      ? { ...imported, id: randomUUID() }
      : imported;
    terminalContexts.push(restored);
    replacementRefs.set(known.contextId, terminalContextReference(restored));
  }
  const reviewComments: ReviewCommentContext[] = [];
  for (const candidate of sourceRecords) {
    const known = asKnownContextRecord(candidate);
    if (known?.kind !== "review-comment") continue;
    const imported = reviewCommentFromRecord(known);
    const restored = reviewComments.some((entry) => entry.id === imported.id)
      ? { ...imported, id: randomUUID() }
      : imported;
    reviewComments.push(restored);
    replacementRefs.set(known.contextId, reviewCommentContextReference(restored));
  }
  const recalled = recallableComposerPrompt(
    message.text,
    new Set([...records.map((record) => record.contextId), ...replacementRefs.keys()]),
  );
  // The composer removes files whose chips are deleted. Keep each restored file bound to its chip.
  const prompt = ensureInlineContextReferences(
    replaceComposerContextReferences(recalled, (occurrence) => {
      const replacement = replacementRefs.get(occurrence.contextId);
      return replacement ? formatInlineContextReference(replacement) : occurrence.source;
    }),
    [...attachmentRefs.values()],
  );
  const referenced = new Set(collectInlineContextIds(prompt));
  const context = records.filter((record) => referenced.has(record.contextId));
  const reply = context.find(isResponseContextRecord);
  store.setPrompt(
    draftId,
    reply ? removeInlineContextReference(prompt, reply.contextId).prompt : prompt,
  );
  store.setThreadContexts(
    draftId,
    context.filter((record): record is ThreadContextRecord => record.kind === "thread"),
  );
  store.setEnvironmentContexts(
    draftId,
    context.filter((record): record is EnvironmentContextRecord => record.kind === "environment"),
  );
  store.addTerminalContexts(
    draftId,
    terminalContexts.filter((entry) => referenced.has(terminalContextReference(entry).contextId)),
    { appendReference: false },
  );
  for (const comment of reviewComments) {
    if (referenced.has(reviewCommentContextId(comment.id))) {
      store.addReviewComment(draftId, comment, { appendReference: false });
    }
  }
  if (reply) store.setReplyTo(draftId, reply);
  // bottega: Restore design-options mode/style when editing a sent Design message.
  const designSkillRecord = context.find(
    (record) =>
      record.kind === "bottega-skill" &&
      "skillId" in record &&
      record.skillId === "design-options" &&
      record.designOptions !== undefined,
  );
  if (
    designSkillRecord &&
    designSkillRecord.kind === "bottega-skill" &&
    "designOptions" in designSkillRecord &&
    designSkillRecord.designOptions
  ) {
    store.setDesignOptions(draftId, designSkillRecord.designOptions);
  }
  store.addImages(draftId, images, { allowDuplicates: true });
  store.addFiles(draftId, files, { allowDuplicates: true });
  appAtomRegistry.set(messageEditAtom(scopedThreadKey(threadRef)), {
    ...target,
    draftId,
    restoreFiles,
    rewound: false,
  });
}

export function markMessageEditRewound(threadRef: ScopedThreadRef, draftId: DraftId): void {
  const edit = readMessageEdit(threadRef);
  if (edit?.draftId === draftId) {
    appAtomRegistry.set(messageEditAtom(scopedThreadKey(threadRef)), { ...edit, rewound: true });
  }
}

export function finishMessageEdit(threadRef: ScopedThreadRef, draftId: DraftId): void {
  if (readMessageEdit(threadRef)?.draftId !== draftId) return;
  const store = useComposerDraftStore.getState();
  const draft = store.getComposerDraft(draftId);
  if (draft) releaseDraftAttachments([...draft.images, ...draft.files]);
  store.clearDraftThread(draftId);
  appAtomRegistry.set(messageEditAtom(scopedThreadKey(threadRef)), null);
}
