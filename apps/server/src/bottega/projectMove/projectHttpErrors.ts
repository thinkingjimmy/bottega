/**
 * [INPUT]: Tagged errors from `ProjectService` and `EnvironmentRequestInvalidError` causes on `ProjectLiveServerDeclaredResponseError`.
 * [OUTPUT]: `projectMoveInvalidRequestReason` and `formatProjectMoveServerAnswerMessage`.
 * [POS]: Bridges Bottega project-move fence errors across inherited HTTP project mutation handlers and the project CLI.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentRequestInvalidError } from "@t3tools/contracts/environmentHttp";
import * as Schema from "effect/Schema";

const isEnvironmentRequestInvalidError = Schema.is(EnvironmentRequestInvalidError);

export type ProjectMoveInvalidRequestReason = "project_moved_out" | "project_move_in_progress";

export function projectMoveInvalidRequestReason(cause: {
  readonly _tag: string;
}): ProjectMoveInvalidRequestReason | null {
  if (cause._tag === "ProjectMovedOutError") {
    return "project_moved_out";
  }
  if (cause._tag === "ProjectMoveInProgressError") {
    return "project_move_in_progress";
  }
  return null;
}

export function formatProjectMoveServerAnswerMessage(cause: unknown): string | null {
  if (!isEnvironmentRequestInvalidError(cause)) {
    return null;
  }
  if (cause.reason === "project_moved_out") {
    return "This project has already moved to another computer and cannot be modified or re-added here.";
  }
  if (cause.reason === "project_move_in_progress") {
    return "A project move is in progress. Wait for it to finish before retrying.";
  }
  return null;
}
