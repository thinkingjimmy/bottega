/**
 * [INPUT]: An error from a queue command and the current language.
 * [OUTPUT]: A localized recovery instruction for a stale queue or changed service.
 * [POS]: Shared by the queue sheet and the thread resume action.
 * [PROTOCOL]: Update this header when making changes.
 */
import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { mobileGenerationFailure } from "@t3tools/contracts/bottega";
import { msg, type M } from "gt-react-native";

export function queueErrorMessage(error: unknown, m: M) {
  const message = errorDisplayMessage(error, m);
  return message === mobileGenerationFailure.queue
    ? m(msg("The queue or its AI service changed. Review the messages before sending again."))
    : message;
}
