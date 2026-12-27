/**
 * [INPUT]: MCP schemas and the authenticated Open Artifact adapter.
 * [OUTPUT]: Artifact creation, editing, exports, and feedback tools.
 * [POS]: Exposes operations for all supported Open Artifact types in a Bottega thread.
 * [PROTOCOL]: Update this header when making changes.
 */

import { BOTTEGA_OPEN_ARTIFACT_TOOLS, SpaceFolderId } from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as Schema from "effect/Schema";
import { OpenArtifact } from "../../../openArtifact/Adapter.ts";
import { TemplateInstallRequests } from "../../../openArtifact/TemplateInstallRequests.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { hiddenFromOutsideClients, McpInvocationContext } from "../../McpInvocationContext.ts";

const jsonObject = Schema.Record(Schema.String, Schema.Unknown);
const text = Schema.optionalKey(Schema.String);
const flag = Schema.optionalKey(Schema.Boolean);
const count = Schema.optionalKey(Schema.Int);
// Accept both built-in types and installed pure templates; Adapter validates against the live allowlist.
const typeUrl = Schema.String.check(
  Schema.isPattern(/^open-artifact:\/\/type\/[a-z0-9][a-z0-9-]{0,63}$/),
);
const shared = {
  success: jsonObject,
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext,
    ThreadManagementService,
    OpenArtifact,
    TemplateInstallRequests,
  ],
};
const meta = { "anthropic/alwaysLoad": true };

export const OpenArtifactToolkit = Toolkit.make(
  Tool.make(BOTTEGA_OPEN_ARTIFACT_TOOLS.artifact, {
    ...shared,
    description:
      "Create, list, read, update, validate, or open private artifacts in this project. Use quickstart with the selected type_url for instructions.",
    parameters: Schema.Struct({
      action: Schema.Literals([
        "quickstart",
        "list",
        "publish",
        "read",
        "open",
        "call",
        "import",
        "delete",
        "install_template",
      ]),
      type_url: Schema.optionalKey(typeUrl),
      entry: text.annotate({
        description:
          "For install_template, official marketplace entry key (<slug>@open-artifacts).",
      }),
      reason: text,
      client_request_id: text,
      url: text.annotate({ description: "The open-artifact://artifact/ URL returned by publish." }),
      source: text.annotate({
        description: "For import, a local filesystem path to a Motion source .zip archive.",
      }),
      title: text,
      folder_id: Schema.optionalKey(SpaceFolderId).annotate({
        description:
          "For quickstart (design/slides), resolve that folder's default Design System. For publish, place the new artifact in that Space folder.",
      }),
      files: Schema.optionalKey(jsonObject).annotate({
        description: "Map each artifact-relative path to its file content.",
      }),
      if_match: Schema.optionalKey(Schema.Record(Schema.String, Schema.NullOr(Schema.String))),
      check: flag,
      open: Schema.optionalKey(Schema.Literals(["now", "after_first_write", "never"])).annotate({
        description:
          'For publish: "after_first_write" (default) or "now". For import: "now" (default) or "never".',
      }),
      name: text.annotate({ description: "For call, an action the artifact type provides." }),
      args: Schema.optionalKey(jsonObject).annotate({
        description:
          "For upload, pass file as an absolute path inside the workspace. On Whiteboard, use the returned upload.url as the image src.",
      }),
      panel: Schema.optionalKey(Schema.Literal("export")).annotate({
        description: "For open, show the local export panel.",
      }),
      intent: text,
      scope: Schema.optionalKey(Schema.Literals(["types", "mine"])),
      query: text,
      limit: count,
      cursor: text,
      path: text,
      paths: Schema.optionalKey(Schema.Array(Schema.String)),
    }).pipe(
      Schema.check(
        Schema.makeFilter((input) => {
          if (input.action === "import" && input.open === "after_first_write") {
            return 'For import, open must be "now" or "never".';
          }
          if (input.action === "publish" && input.open === "never") {
            return 'For publish, open must be "now" or "after_first_write".';
          }
          if (input.action === "install_template" && (!input.entry || !input.entry.trim())) {
            return "For install_template, entry (<slug>@open-artifacts) is required.";
          }
          return true;
        }),
      ),
    ),
  })
    .annotate(Tool.Meta, meta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_OPEN_ARTIFACT_TOOLS.data, {
    ...shared,
    description: "Read or update structured content in an artifact in this project.",
    parameters: Schema.Struct({
      action: Schema.Literals([
        "get",
        "list",
        "query",
        "set",
        "update",
        "delete",
        "str_replace",
        "batch",
      ]),
      url: Schema.String,
      collection: text,
      doc_id: text,
      path: text,
      data: Schema.optionalKey(jsonObject),
      if_match: Schema.optionalKey(Schema.NullOr(Schema.String)),
      where: Schema.optionalKey(Schema.Array(jsonObject)),
      order_by: Schema.optionalKey(jsonObject),
      limit: count,
      cursor: text,
      field: text,
      old: text,
      new: text,
      writes: Schema.optionalKey(
        Schema.Array(
          Schema.Struct({
            op: Schema.Literals(["set", "update", "delete", "str_replace"]),
            path: text,
            collection: text,
            doc_id: text,
            data: Schema.optionalKey(jsonObject),
            if_match: Schema.optionalKey(Schema.NullOr(Schema.String)),
            field: text,
            old: text,
            new: text,
          }),
        ).check(Schema.isMaxLength(500)),
      ),
    }),
  })
    .annotate(Tool.Meta, meta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
  Tool.make(BOTTEGA_OPEN_ARTIFACT_TOOLS.comments, {
    ...shared,
    description: "Read or reply to feedback on an artifact in this project.",
    parameters: Schema.Struct({
      action: Schema.Literals(["read", "reply", "resolve", "reopen"]),
      url: Schema.String,
      thread_id: text,
      text,
      resolve: flag,
      all: flag,
      since: Schema.optionalKey(Schema.Union([Schema.String, Schema.Number])),
      acknowledge_duplicate: flag,
    }),
  })
    .annotate(Tool.Meta, meta)
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
);
