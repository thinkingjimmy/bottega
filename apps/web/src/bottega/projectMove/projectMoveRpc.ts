/**
 * [INPUT]: The environment connection runtime, project catalog atoms, and Bottega project move WS RPC contracts.
 * [OUTPUT]: Typed Effect Atom RPC commands, project-change-triggered origin query, and stream-reduced live subscription for `bottega.projectMove.*` methods.
 * [POS]: Shared Web/Desktop RPC layer for `apps/web/src/bottega/projectMove/*`.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import * as Atom from "effect/reactivity/Atom";
import * as Stream from "effect/Stream";

import { connectionAtomRuntime } from "~/connection/runtime";
import { environmentProjects } from "~/state/projects";

import {
  EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE,
  reduceProjectMoveStreamEvent,
} from "./projectMove.logic";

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

/**
 * Reduces every WS stream event inside the Effect stream before React reads the atom so
 * synchronous multi-event batches (`status(completed)` + `moved_out`) never drop the earlier event.
 */
export const projectMoveSubscribe = createEnvironmentRpcSubscriptionAtomFamily(
  connectionAtomRuntime,
  {
    label: "bottega:project-move:subscribe",
    tag: WS_METHODS.projectMoveSubscribe,
    idleTtlMs: 0,
    transform: (stream) =>
      stream.pipe(
        Stream.scan(() => EMPTY_REDUCED_ENV_PROJECT_MOVE_STATE, reduceProjectMoveStreamEvent),
        Stream.drop(1),
      ),
  },
);

const projectMoveOriginsTrigger = Atom.family((environmentId: EnvironmentId) =>
  Atom.make((get) =>
    get(environmentProjects.projectsAtom)
      .filter((project) => project.environmentId === environmentId)
      .map((project) => project.id)
      .toSorted()
      .join(","),
  ),
);

export const projectMoveListOrigins = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "bottega:project-move:list-origins",
  tag: WS_METHODS.projectMoveListOrigins,
  staleTimeMs: 10_000,
  refreshTrigger: ({ environmentId }) => projectMoveOriginsTrigger(environmentId),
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
