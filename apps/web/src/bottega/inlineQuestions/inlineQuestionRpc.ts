/**
 * [INPUT]: The environment connection runtime and Bottega Inline Questions WS RPC contracts.
 * [OUTPUT]: Typed Effect Atom RPC commands (`getDriverReadiness`, `listSummary`, `getDetail`, `ask`, `cancel`, `retry`, `markRead`, `setResolved`, `delete`, `promoteToSideChat`) and live event subscription (`inlineQuestionSubscribe`).
 * [POS]: Shared Web/Desktop RPC client layer for `apps/web/src/bottega/inlineQuestions/*`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "~/connection/runtime";

export const inlineQuestionGetDriverReadiness = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:getDriverReadiness",
  tag: WS_METHODS.inlineQuestionGetDriverReadiness,
});

export const inlineQuestionListSummary = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:listSummary",
  tag: WS_METHODS.inlineQuestionListSummary,
});

export const inlineQuestionGetDetail = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:getDetail",
  tag: WS_METHODS.inlineQuestionGetDetail,
});

export const inlineQuestionAsk = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:ask",
  tag: WS_METHODS.inlineQuestionAsk,
});

export const inlineQuestionCancel = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:cancel",
  tag: WS_METHODS.inlineQuestionCancel,
});

export const inlineQuestionRetry = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:retry",
  tag: WS_METHODS.inlineQuestionRetry,
});

export const inlineQuestionMarkRead = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:markRead",
  tag: WS_METHODS.inlineQuestionMarkRead,
});

export const inlineQuestionSetResolved = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:setResolved",
  tag: WS_METHODS.inlineQuestionSetResolved,
});

export const inlineQuestionDelete = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:delete",
  tag: WS_METHODS.inlineQuestionDelete,
});

export const inlineQuestionPromoteToSideChat = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:inlineQuestion:promoteToSideChat",
  tag: WS_METHODS.inlineQuestionPromoteToSideChat,
});

export const inlineQuestionSubscribe = createEnvironmentRpcSubscriptionAtomFamily(
  connectionAtomRuntime,
  {
    label: "bottega:inlineQuestion:subscribe",
    tag: WS_METHODS.inlineQuestionSubscribe,
    idleTtlMs: 2_000,
  },
);
