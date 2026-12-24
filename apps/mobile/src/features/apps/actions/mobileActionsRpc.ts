/**
 * [INPUT]: Mobile's environment connection runtime and Bottega In-Place Action Cards WS RPC contracts.
 * [OUTPUT]: Stream-reduced `bottega.actions.subscribe` atom family and imperative `bottega.actions.execute` command for mobile.
 * [POS]: Mobile RPC layer connecting In-Place Action Cards to the server's Action Registry and execution engine.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Stream from "effect/Stream";

import { connectionAtomRuntime } from "../../../connection/runtime";
import {
  EMPTY_REDUCED_MOBILE_THREAD_ACTION_STATE,
  reduceMobileBottegaActionStreamEvent,
} from "./mobileActions.logic";

export const mobileActionsSubscribe = createEnvironmentRpcSubscriptionAtomFamily(
  connectionAtomRuntime,
  {
    label: "mobile:bottega:actions:subscribe",
    tag: WS_METHODS.actionsSubscribe,
    idleTtlMs: 2_000,
    transform: (stream) =>
      stream.pipe(
        Stream.scan(
          () => EMPTY_REDUCED_MOBILE_THREAD_ACTION_STATE,
          reduceMobileBottegaActionStreamEvent,
        ),
        Stream.drop(1),
      ),
  },
);

export const mobileActionsExecute = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "mobile:bottega:actions:execute",
  tag: WS_METHODS.actionsExecute,
});
