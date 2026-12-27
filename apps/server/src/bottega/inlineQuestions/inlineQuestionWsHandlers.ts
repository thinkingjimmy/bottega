/**
 * [INPUT]: Optional `InlineQuestionService` instance and Bottega Inline Questions RPC contracts.
 * [OUTPUT]: WS RPC handler bindings for all 11 `bottega.inlineQuestion.*` methods (including streaming `subscribe`).
 * [POS]: Keeps Inline Questions WebSocket dispatch logic out of inherited `apps/server/src/ws.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  type InlineQuestionAskInput,
  type InlineQuestionCancelInput,
  type InlineQuestionDeleteInput,
  type InlineQuestionGetDetailInput,
  type InlineQuestionGetDriverReadinessInput,
  type InlineQuestionListSummaryInput,
  type InlineQuestionMarkReadInput,
  type InlineQuestionPromoteToSideChatInput,
  type InlineQuestionRetryInput,
  InlineQuestionRpcError,
  type InlineQuestionSetResolvedInput,
  type InlineQuestionSubscribeInput,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import type { InlineQuestionService } from "./InlineQuestionService.ts";

const unavailable = () =>
  Effect.fail(
    new InlineQuestionRpcError({
      code: "internal_error",
      message: "Inline questions service is unavailable on this host.",
    }),
  );

export function makeInlineQuestionWsHandlers(deps: {
  readonly inlineQuestionService: InlineQuestionService["Service"] | undefined;
}) {
  const { inlineQuestionService } = deps;

  return {
    [WS_METHODS.inlineQuestionGetDriverReadiness]: (input: InlineQuestionGetDriverReadinessInput) =>
      inlineQuestionService?.getDriverReadiness(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionListSummary]: (input: InlineQuestionListSummaryInput) =>
      inlineQuestionService?.listSummary(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionGetDetail]: (input: InlineQuestionGetDetailInput) =>
      inlineQuestionService?.getDetail(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionAsk]: (input: InlineQuestionAskInput) =>
      inlineQuestionService?.ask(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionCancel]: (input: InlineQuestionCancelInput) =>
      inlineQuestionService?.cancel(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionRetry]: (input: InlineQuestionRetryInput) =>
      inlineQuestionService?.retry(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionMarkRead]: (input: InlineQuestionMarkReadInput) =>
      inlineQuestionService?.markRead(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionSetResolved]: (input: InlineQuestionSetResolvedInput) =>
      inlineQuestionService?.setResolved(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionDelete]: (input: InlineQuestionDeleteInput) =>
      inlineQuestionService?.delete(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionPromoteToSideChat]: (input: InlineQuestionPromoteToSideChatInput) =>
      inlineQuestionService?.promoteToSideChat(input) ?? unavailable(),
    [WS_METHODS.inlineQuestionSubscribe]: (input: InlineQuestionSubscribeInput) =>
      inlineQuestionService?.subscribe(input) ?? Stream.empty,
  } as const;
}
