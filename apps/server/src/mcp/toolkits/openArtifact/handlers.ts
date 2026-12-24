/**
 * [INPUT]: The open-artifact toolkit, the calling thread, and the host adapter.
 * [OUTPUT]: Authenticated Design, data, and feedback tool handlers.
 * [POS]: Delegates each MCP call to the harness session of the calling thread.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_OPEN_ARTIFACT_TOOLS } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import { OpenArtifact } from "../../../openArtifact/Adapter.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller } from "../../threadAccess.ts";
import { OpenArtifactToolkit } from "./tools.ts";

const invoke = Effect.fn("OpenArtifactToolkit.invoke")(function* (
  tool: Parameters<OpenArtifact["Service"]["call"]>[1],
  input: Readonly<Record<string, unknown>>,
) {
  const { caller } = yield* loadCaller();
  if (!caller)
    return yield* new OrchestratorMcpFailure({
      code: "thread_not_found",
      message: "Open a Bottega conversation to use Design artifacts.",
    });
  const adapter = yield* OpenArtifact;
  return yield* adapter.call(caller.id, tool, input).pipe(
    Effect.mapError(
      (error) =>
        new OrchestratorMcpFailure({
          code:
            error.reason === "plan_mode_readonly"
              ? "capability_denied"
              : error.reason === "invalid_folder" || error.reason === "folder_update_unsupported"
                ? "invalid_request"
                : "orchestration_error",
          message: error.message,
        }),
    ),
  );
});

export const layer = McpToolAccess.toLayer(OpenArtifactToolkit, {
  [BOTTEGA_OPEN_ARTIFACT_TOOLS.artifact]: McpToolAccess.actsAsCaller((input) =>
    invoke("Artifact", input),
  ),
  [BOTTEGA_OPEN_ARTIFACT_TOOLS.data]: McpToolAccess.actsAsCaller((input) =>
    invoke("ArtifactData", input),
  ),
  [BOTTEGA_OPEN_ARTIFACT_TOOLS.comments]: McpToolAccess.actsAsCaller((input) =>
    invoke("ArtifactComments", input),
  ),
});
