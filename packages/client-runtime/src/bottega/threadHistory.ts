/**
 * [INPUT]: The active connection, thread context, and errors from a thread history page request.
 * [OUTPUT]: A unified history download deadline, localized retry copy, and privacy-safe failure logging.
 * [POS]: Shared history loading policy for the web, desktop and mobile clients.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import { EnvironmentHttpCommonError } from "@t3tools/contracts/environmentHttp";
import * as Effect from "effect/Effect";
import * as HttpClientError from "effect/http/HttpClientError";
import * as Schema from "effect/Schema";
import { msg } from "gt-i18n";

import type { PreparedConnection } from "../connection/model.ts";
import { safeErrorLogAttributes } from "../errors/safeLog.ts";

const THREAD_HISTORY_TIMEOUT_MS = 30_000;

// Covers DPoP auth, CORS preflight, busy SQLite queues, and the full page body on every route.
// Unlike the opening snapshot, history has no socket fallback, and private IPs can sit behind VPNs.
export function threadHistoryTimeoutMs(upstreamDefaultMs: number): number {
  return Math.max(upstreamDefaultMs, THREAD_HISTORY_TIMEOUT_MS);
}

export const HISTORY_RETRY_MESSAGE = msg("Could not load earlier turns. Try again.");
const isServerError = Schema.is(EnvironmentHttpCommonError);

// Only declared server errors have displayable messages. Client errors include transport details.
export function historyPageError(error: Error): string {
  return isServerError(error) ? error.message : HISTORY_RETRY_MESSAGE;
}

export interface ThreadHistoryFailureLogInput {
  readonly prepared: Pick<PreparedConnection, "target">;
  readonly threadId: ThreadId;
  readonly view: "history" | "work";
  readonly error: unknown;
}

export function historyFailureLogAttributes(
  input: ThreadHistoryFailureLogInput,
): Record<string, unknown> {
  const { error } = input;
  const details: Record<string, unknown> = {
    threadId: input.threadId,
    targetKind: input.prepared.target._tag,
    view: input.view,
    ...safeErrorLogAttributes(error),
  };
  if (typeof error === "object" && error !== null) {
    if ("timeoutMs" in error && typeof error.timeoutMs === "number") {
      details.timeoutMs = error.timeoutMs;
    }
    if ("status" in error && typeof error.status === "number") {
      details.httpStatus = error.status;
    }
    if (isServerError(error)) {
      details.errorCode = error.code;
      if ("reason" in error && typeof error.reason === "string") {
        details.errorReason = error.reason;
      }
    }
    if ("cause" in error && HttpClientError.isHttpClientError(error.cause)) {
      details.httpClientReason = error.cause.reason._tag;
    }
  }
  return details;
}

export const logThreadHistoryPageFailure = (input: ThreadHistoryFailureLogInput) =>
  Effect.logWarning("Could not load earlier thread history page.").pipe(
    Effect.annotateLogs(historyFailureLogAttributes(input)),
  );
