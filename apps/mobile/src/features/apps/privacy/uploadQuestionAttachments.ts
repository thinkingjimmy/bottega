/**
 * [INPUT]: The submitted answer draft and the permission granted for this response.
 * [OUTPUT]: A single reply with verified upload IDs and a live permission check.
 * [POS]: Serialize answers and dismissals across screens until the response finishes.
 * [PROTOCOL]: Update this header when making changes.
 */
import * as Effect from "effect/Effect";
import { msg, type M } from "gt-react-native";
import * as Dialog from "../../../components/ui/Dialog";
import { appAtomRegistry } from "../../../state/atom-registry";
import { uploadComposerAttachmentShared } from "../../../state/composer-attachment-uploads";
import { composerDraftsAtom } from "../../../state/use-composer-drafts";
import { aiSharing, type AiRequest } from "./aiSharing";
import { sharingGuard } from "./requestDraftSharing";
import * as Atom from "effect/reactivity/Atom";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { RespondToThreadUserInputInput } from "@t3tools/client-runtime/operations";
import {
  questionAnswerModel,
  type PendingThreadRequests,
} from "@t3tools/client-runtime/state/thread-requests";
import { environmentThreadDetails } from "../../../state/threads";
import {
  questionAttachmentDraftKey,
  questionAttachmentPreparationAtom,
} from "../../../state/question-attachments";
import { scopedThreadKey } from "../../../lib/scopedEntities";

// A thread can be reopened before its upload or response finishes.
export const questionResponsesAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(
  Atom.keepAlive,
);

export async function withQuestionLock<T>(key: string, submit: () => Promise<T>) {
  const pending = appAtomRegistry.get(questionResponsesAtom);
  if (pending.has(key)) return;
  appAtomRegistry.set(questionResponsesAtom, new Set(pending).add(key));
  try {
    return await submit();
  } finally {
    const rest = new Set(appAtomRegistry.get(questionResponsesAtom));
    rest.delete(key);
    appAtomRegistry.set(questionResponsesAtom, rest);
  }
}

export async function sendQuestionResponse<T>(
  thread: EnvironmentThreadShell,
  questionRequest: PendingThreadRequests["userInputs"][number],
  answers: RespondToThreadUserInputInput["answers"],
  m: M,
  send: (target: {
    environmentId: EnvironmentThreadShell["environmentId"];
    input: RespondToThreadUserInputInput;
  }) => Promise<T>,
) {
  const threadKey = scopedThreadKey(thread.environmentId, thread.id);
  const pick = appAtomRegistry.get(composerDraftsAtom)[threadKey]?.modelSelection;
  const answerModel = questionAnswerModel(questionRequest, thread.modelSelection, pick);
  const recipient = {
    environmentId: thread.environmentId,
    projectId: thread.projectId,
    modelSelection: answerModel.modelSelection ?? thread.modelSelection,
  };
  const { requestId } = questionRequest;
  const target = { environmentId: recipient.environmentId, threadId: thread.id };
  const isCurrent = () =>
    appAtomRegistry.get(environmentThreadDetails.pendingRequestsAtom(target))?.userInputs[0]
      ?.requestId === requestId;
  if (!(await aiSharing.request(recipient)) || !isCurrent()) return;
  const denied = sharingGuard(recipient, m);
  const privacyDenial = () =>
    isCurrent()
      ? denied()
      : m(msg("AI sharing needs your permission. Review the draft and send it again."));
  const attachmentsByQuestionId = new Map<
    string,
    import("@t3tools/contracts/providerPolicy").UserInputAttachments[string]
  >();
  for (const question of questionRequest.questions) {
    const key = questionAttachmentDraftKey(
      thread.environmentId,
      thread.id,
      questionRequest.requestId,
      question.id,
    );
    if ((appAtomRegistry.get(questionAttachmentPreparationAtom)[key] ?? 0) > 0) return;

    let attachments = appAtomRegistry.get(composerDraftsAtom)[key]?.attachments ?? [];
    if (attachments.length === 0) continue;
    if (aiSharing.deferUploads) {
      const uploaded = await uploadQuestionAttachments({
        key,
        recipient,
        privacyDenial,
        m,
      });
      if (!uploaded) return;
      attachments = uploaded;
    }
    if (
      attachments.some(
        (attachment) =>
          !attachment.uploadedAttachmentId ||
          attachment.uploadEnvironmentId !== thread.environmentId,
      )
    ) {
      Dialog.alert(
        m(msg("Attachments are not ready")),
        m(msg("Wait for uploads to finish, or retry failed uploads.")),
      );
      return;
    }
    attachmentsByQuestionId.set(
      question.id,
      attachments.map((attachment) => ({
        type: attachment.type,
        id: attachment.uploadedAttachmentId!,
        name: attachment.name,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
      })),
    );
  }

  if (privacyDenial()) return;

  return send({
    environmentId: thread.environmentId,
    input: {
      threadId: thread.id,
      requestId,
      answers,
      ...answerModel,
      ...(attachmentsByQuestionId.size > 0
        ? { attachmentsByQuestionId: Object.fromEntries(attachmentsByQuestionId) }
        : {}),
    },
  });
}

async function uploadQuestionAttachments(input: {
  key: string;
  recipient: AiRequest;
  privacyDenial: () => string | null;
  m: M;
}) {
  const { key, recipient, privacyDenial, m } = input;
  const attachments = () => appAtomRegistry.get(composerDraftsAtom)[key]?.attachments ?? [];
  try {
    for (const attachment of attachments()) {
      const denial = privacyDenial();
      if (denial) {
        Dialog.alert(denial);
        return null;
      }
      await Effect.runPromise(
        uploadComposerAttachmentShared(recipient.environmentId, attachment, privacyDenial),
      );
    }
    return attachments();
  } catch {
    Dialog.alert(
      m(msg("Attachments are not ready")),
      m(msg("Wait for uploads to finish, or retry failed uploads.")),
    );
    return null;
  }
}
