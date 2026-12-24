/**
 * [INPUT]: The environment connection runtime and Bottega In-Place Action Cards WS RPC contracts.
 * [OUTPUT]: Typed Effect Atom RPC commands (`actionsListForScope`, `actionsExecute`) and stream-reduced live subscription (`actionsSubscribe`).
 * [POS]: Shared Web/Desktop RPC layer for `apps/web/src/bottega/actions/*`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import * as Stream from "effect/Stream";

import { connectionAtomRuntime } from "~/connection/runtime";

import { EMPTY_REDUCED_THREAD_ACTION_STATE, reduceBottegaActionStreamEvent } from "./actions.logic";

export const actionsExecute = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:actions:execute",
  tag: WS_METHODS.actionsExecute,
});

/**
 * Reduces every WS action event inside the Effect stream (`Stream.scan`) before React reads
 * the atom so rapid state transitions (`executing` -> `done`) never lose intermediate updates.
 */
export const actionsSubscribe = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "bottega:actions:subscribe",
  tag: WS_METHODS.actionsSubscribe,
  idleTtlMs: 2_000,
  transform: (stream) =>
    stream.pipe(
      Stream.scan(() => EMPTY_REDUCED_THREAD_ACTION_STATE, reduceBottegaActionStreamEvent),
      Stream.drop(1),
    ),
});
