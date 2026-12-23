/**
 * [INPUT]: Space folder contract schemas, SpaceFolderService, OpenArtifact adapter, and calling thread context.
 * [OUTPUT]: Deferred SpaceFoldersToolkit exposing the compact action-dispatched bottega_space_folders tool.
 * [POS]: Lets agents inspect and organize project-scoped Space folders and optional folder default Design Systems within their authorized workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_SPACE_FOLDERS_TOOLS,
  OpenArtifactId,
  SpaceFolderId,
  SpaceFolderItemKind,
} from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as Schema from "effect/Schema";
import { SpaceFolderService } from "../../../bottega/spaceFolders/SpaceFolderService.ts";
import { OpenArtifact } from "../../../openArtifact/Adapter.ts";
import { ThreadManagementService } from "../../../orchestration-v2/ThreadManagementService.ts";
import { hiddenFromOutsideClients, McpInvocationContext } from "../../McpInvocationContext.ts";

export const SpaceFoldersToolkit = Toolkit.make(
  Tool.make(BOTTEGA_SPACE_FOLDERS_TOOLS.folders, {
    description:
      "Organize Space folders, item memberships, and optional folder default Design Systems within this project.",
    parameters: Schema.Struct({
      action: Schema.Literals([
        "list",
        "create",
        "update",
        "delete",
        "move_item",
        "set_default_design_system",
        "resolve_default_design_system",
      ]),
      folder_id: Schema.optionalKey(Schema.NullOr(SpaceFolderId)),
      name: Schema.optionalKey(Schema.String),
      description: Schema.optionalKey(Schema.NullOr(Schema.String)),
      parent_id: Schema.optionalKey(Schema.NullOr(SpaceFolderId)),
      item_kind: Schema.optionalKey(SpaceFolderItemKind),
      artifact_id: Schema.optionalKey(OpenArtifactId),
      project_id: Schema.optionalKey(ProjectId),
      table_name: Schema.optionalKey(Schema.String),
      design_system_id: Schema.optionalKey(Schema.NullOr(OpenArtifactId)),
    }),
    success: Schema.Record(Schema.String, Schema.Unknown),
    failure: OrchestratorMcpFailure,
    failureMode: "return" as const,
    dependencies: [McpInvocationContext, ThreadManagementService, SpaceFolderService, OpenArtifact],
  })
    .annotate(Tool.Title, "Space Folders")
    .annotate(McpSchema.EnabledWhen, hiddenFromOutsideClients),
);
