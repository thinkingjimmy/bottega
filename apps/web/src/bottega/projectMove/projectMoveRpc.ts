/**
 * [INPUT]: The environment connection runtime and Bottega project move WS RPC contracts.
 * [OUTPUT]: Typed Effect Atom RPC commands, origin query, and live stream subscription for `bottega.projectMove.*` methods.
 * [POS]: Shared Web/Desktop RPC layer for `apps/web/src/bottega/projectMove/*`.
 * [PROTOCOL]: Update this header when making changes.
 */

import { WS_METHODS } from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "~/connection/runtime";

export const projectMovePreflight = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:project-move:preflight",
  tag: WS_METHODS.projectMovePreflight,
});

export const projectMoveStart = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:project-move:start",
  tag: WS_METHODS.projectMoveStart,
});

export const projectMoveCancel = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:project-move:cancel",
  tag: WS_METHODS.projectMoveCancel,
});

export const projectMoveRecheck = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:project-move:recheck",
  tag: WS_METHODS.projectMoveRecheck,
});

export const projectMoveSubscribe = createEnvironmentRpcSubscriptionAtomFamily(
  connectionAtomRuntime,
  {
    label: "bottega:project-move:subscribe",
    tag: WS_METHODS.projectMoveSubscribe,
    idleTtlMs: 0,
  },
);

export const projectMoveListOrigins = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "bottega:project-move:list-origins",
  tag: WS_METHODS.projectMoveListOrigins,
  staleTimeMs: 10_000,
});

export const projectMoveExportReadOnlyArchive = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:project-move:export-read-only-archive",
  tag: WS_METHODS.projectMoveExportReadOnlyArchive,
});

export const projectMoveAcceptProposal = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:project-move:accept-proposal",
  tag: WS_METHODS.projectMoveAcceptProposal,
});

export const projectMoveDeclineProposal = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "bottega:project-move:decline-proposal",
  tag: WS_METHODS.projectMoveDeclineProposal,
});
