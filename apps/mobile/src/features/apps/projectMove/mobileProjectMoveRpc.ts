/**
 * [INPUT]: Mobile's environment connection runtime and Bottega project move WS RPC contracts.
 * [OUTPUT]: Stream-reduced `bottega.projectMove.subscribe` atom family and imperative origin/app lookup commands for mobile.
 * [POS]: Mobile RPC layer for live move subscriptions and offline relocation queries.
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
  EMPTY_REDUCED_MOBILE_ENV_PROJECT_MOVE_STATE,
  reduceMobileProjectMoveStreamEvent,
} from "./mobileProjectMove.logic";

/**
 * Reduces every project move WS event inside the Effect stream (`Stream.scan`) before React
 * reads the atom so synchronous multi-event batches (`status(completed)` + `moved_out`) never drop.
 */
export const mobileProjectMoveSubscribe = createEnvironmentRpcSubscriptionAtomFamily(
  connectionAtomRuntime,
  {
    label: "mobile:bottega:project-move:subscribe",
    tag: WS_METHODS.projectMoveSubscribe,
    idleTtlMs: 0,
    transform: (stream) =>
      stream.pipe(
        Stream.scan(
          () => EMPTY_REDUCED_MOBILE_ENV_PROJECT_MOVE_STATE,
          reduceMobileProjectMoveStreamEvent,
        ),
        Stream.drop(1),
      ),
  },
);

export const mobileProjectMoveListOrigins = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "mobile:bottega:project-move:list-origins",
  tag: WS_METHODS.projectMoveListOrigins,
});

export const mobileProjectMoveListApps = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "mobile:bottega:project-move:list-apps",
  tag: WS_METHODS.appsList,
});
