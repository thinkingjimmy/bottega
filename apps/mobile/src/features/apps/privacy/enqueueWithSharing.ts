/**
 * [INPUT]: A message accepted by the foreground composer or embedded app.
 * [OUTPUT]: An outbox entry tied to the original device permission.
 * [POS]: Keep live server configuration out of the low-level outbox and its startup path.
 * [PROTOCOL]: Update this header when making changes.
 */
import { enqueueThreadOutboxMessage, type QueuedThreadMessage } from "../../../state/thread-outbox";
import { aiSharing } from "./aiSharing";

export function enqueueWithSharing(message: QueuedThreadMessage) {
  const { environmentId, threadId, modelSelection, creation } = message;
  const sharingReceipt = aiSharing.receipt({
    environmentId,
    threadId,
    modelSelection,
    projectId: creation?.projectId,
  });
  return enqueueThreadOutboxMessage(sharingReceipt ? { ...message, sharingReceipt } : message);
}
