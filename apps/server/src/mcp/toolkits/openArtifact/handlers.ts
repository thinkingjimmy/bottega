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
import { TemplateInstallRequests } from "../../../openArtifact/TemplateInstallRequests.ts";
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
  if (tool === "Artifact" && input.action === "install_template") {
    const entry = typeof input.entry === "string" ? input.entry.trim() : "";
    if (!entry) {
      return yield* new OrchestratorMcpFailure({
        code: "invalid_request",
        message: "entry (<slug>@open-artifacts) is required for install_template.",
      });
    }
    const installRequests = yield* TemplateInstallRequests;
    const outcome = yield* installRequests
      .requestInstall({
        threadId: caller.id,
        entryKey: entry,
        ...(typeof input.reason === "string" ? { reason: input.reason } : {}),
        ...(typeof input.client_request_id === "string"
          ? { clientRequestId: input.client_request_id }
          : {}),
      })
      .pipe(
        Effect.mapError(
          (error) =>
            new OrchestratorMcpFailure({
              code:
                error.code === "incompatible"
                  ? "capability_denied"
                  : error.code === "invalid_request"
                    ? "invalid_request"
                    : "orchestration_error",
              message: error.message,
            }),
        ),
      );
    return outcome as Readonly<Record<string, unknown>>;
  }
  const adapter = yield* OpenArtifact;
  return yield* adapter.call(caller.id, tool, input).pipe(
    Effect.mapError(
      (error) =>
        new OrchestratorMcpFailure({
          code:
            error.reason === "plan_mode_readonly" || error.reason === "template_not_allowed"
              ? "capability_denied"
              : error.reason === "invalid_folder" ||
                  error.reason === "folder_update_unsupported" ||
                  error.reason === "template_digest_changed" ||
                  error.reason === "template_uninstalled"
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
