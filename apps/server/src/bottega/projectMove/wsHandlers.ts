/**
 * [INPUT]: ProjectMoveCoordinator, ProjectMoveReceiver, and the authenticated WebSocket session metadata.
 * [OUTPUT]: WS RPC handler bindings for all `bottega.projectMove.*` methods with explicit caller identity enforcement.
 * [POS]: Keeps project move WebSocket dispatch logic out of inherited `apps/server/src/ws.ts`.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  ProjectMoveError,
  type ProjectMoveAcceptProposalInput,
  type ProjectMoveCancelInput,
  type ProjectMoveDeclineProposalInput,
  type ProjectMoveExportReadOnlyArchiveInput,
  type ProjectMoveGetStatusInput,
  type ProjectMovePreflightInput,
  type ProjectMoveRecheckInput,
  type ProjectMoveStartInput,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import type { ProjectMoveCaller, ProjectMoveCoordinator } from "./ProjectMoveCoordinator.ts";
import type { ProjectMoveReceiver } from "./ProjectMoveReceiver.ts";

const projectMoveUnavailable = () =>
  Effect.fail(
    new ProjectMoveError({
      code: "internal_error",
      message: "Project move service is unavailable on this host.",
    }),
  );

export function makeProjectMoveWsHandlers(deps: {
  readonly coordinator: ProjectMoveCoordinator["Service"] | undefined;
  readonly receiver: ProjectMoveReceiver["Service"] | undefined;
  readonly session: {
    readonly sessionId: string;
    readonly subject: string;
  };
}) {
  const { coordinator, receiver, session } = deps;
  const caller: ProjectMoveCaller = {
    kind:
      session.subject === "mcp-client" || session.subject.toLowerCase().startsWith("mcp")
        ? "mcp"
        : "human_client",
    sessionId: session.sessionId,
    subject: session.subject,
  };

  return {
    [WS_METHODS.projectMovePreflight]: (input: ProjectMovePreflightInput) =>
      coordinator?.preflight(input) ?? projectMoveUnavailable(),
    [WS_METHODS.projectMoveStart]: (input: ProjectMoveStartInput) =>
      coordinator?.start(input, caller) ?? projectMoveUnavailable(),
    [WS_METHODS.projectMoveCancel]: (input: ProjectMoveCancelInput) =>
      coordinator?.cancel(input) ?? projectMoveUnavailable(),
    [WS_METHODS.projectMoveRecheck]: (input: ProjectMoveRecheckInput) =>
      coordinator?.recheck(input) ?? projectMoveUnavailable(),
    [WS_METHODS.projectMoveGetStatus]: (input: ProjectMoveGetStatusInput) =>
      coordinator?.getStatus(input) ?? projectMoveUnavailable(),
    [WS_METHODS.projectMoveSubscribe]: () => coordinator?.subscribe() ?? Stream.empty,
    [WS_METHODS.projectMoveListMovedOut]: () =>
      coordinator?.listMovedOut.pipe(Effect.map((projects) => ({ projects }))) ??
      projectMoveUnavailable(),
    [WS_METHODS.projectMoveListOrigins]: () =>
      receiver?.listOrigins.pipe(Effect.map((origins) => ({ origins }))) ??
      projectMoveUnavailable(),
    [WS_METHODS.projectMoveExportReadOnlyArchive]: (input: ProjectMoveExportReadOnlyArchiveInput) =>
      coordinator?.exportReadOnlyArchive(input) ?? projectMoveUnavailable(),
    [WS_METHODS.projectMoveAcceptProposal]: (input: ProjectMoveAcceptProposalInput) =>
      coordinator?.acceptProposal(input, caller) ?? projectMoveUnavailable(),
    [WS_METHODS.projectMoveDeclineProposal]: (input: ProjectMoveDeclineProposalInput) =>
      coordinator?.declineProposal(input).pipe(Effect.as({})) ?? projectMoveUnavailable(),
  } as const;
}
