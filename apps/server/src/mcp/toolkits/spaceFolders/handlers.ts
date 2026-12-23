/**
 * [INPUT]: SpaceFoldersToolkit, SpaceFolderService, OpenArtifact adapter, and the calling thread context.
 * [OUTPUT]: Project-scoped, workspace-isolated MCP tool handler for bottega_space_folders across all 7 actions.
 * [POS]: Enforces strict project/workspace isolation so agents never see or mutate foreign projects' folders, artifacts, Base tables, or Design Systems.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_SPACE_FOLDERS_TOOLS,
  parseBaseSpaceFolderItemKey,
  type OpenArtifactId,
  type SpaceFolderError,
  type SpaceFolderId,
  type SpaceFolderSummary,
} from "@t3tools/contracts/bottega";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import { SpaceFolderService } from "../../../bottega/spaceFolders/SpaceFolderService.ts";
import { OpenArtifact } from "../../../openArtifact/Adapter.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { loadCaller } from "../../threadAccess.ts";
import { SpaceFoldersToolkit } from "./tools.ts";

const mapFolderError = (error: SpaceFolderError) =>
  new OrchestratorMcpFailure({
    code: error.code === "invalid_request" ? "invalid_request" : "orchestration_error",
    message: error.message,
  });

const requireCallerThread = Effect.fn("SpaceFoldersToolkit.requireCallerThread")(function* (
  write: boolean,
) {
  const { caller } = yield* loadCaller();
  if (caller === undefined) {
    return yield* new OrchestratorMcpFailure({
      code: "thread_not_found",
      message: "Open a Bottega conversation to manage Space folders.",
    });
  }
  if (write && caller.interactionMode === "plan") {
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "Space folders are read-only while the thread is in plan mode.",
    });
  }
  return caller;
});

const requireOwnedFolder = Effect.fn("SpaceFoldersToolkit.requireOwnedFolder")(function* (
  spaceFolders: SpaceFolderService["Service"],
  folderId: SpaceFolderId,
  callerProjectId: ProjectId,
) {
  const folder = yield* spaceFolders.getFolder(folderId).pipe(Effect.mapError(mapFolderError));
  if (folder === null || folder.projectId !== callerProjectId) {
    return yield* new OrchestratorMcpFailure({
      code: "capability_denied",
      message: "Folder not found or not accessible in this project.",
    });
  }
  return folder;
});

const assertDesignSystemAccessible = Effect.fn("SpaceFoldersToolkit.assertDesignSystemAccessible")(
  function* (
    openArtifact: OpenArtifact["Service"],
    threadId: ThreadId,
    designSystemId: typeof OpenArtifactId.Type,
  ) {
    const allowed = yield* openArtifact.isArtifactAuthorizedForThread({
      threadId,
      artifactId: designSystemId,
      allowPersonalSpaceDraft: true,
      requireDesignSystem: true,
    });
    if (!allowed) {
      return yield* new OrchestratorMcpFailure({
        code: "invalid_request",
        message: "Design System artifact not found or not accessible in this workspace.",
      });
    }
  },
);

const redactFolderForCaller = Effect.fn("SpaceFoldersToolkit.redactFolderForCaller")(function* (
  openArtifact: OpenArtifact["Service"],
  threadId: ThreadId,
  folder: SpaceFolderSummary,
): Effect.fn.Return<SpaceFolderSummary> {
  if (folder.defaultDesignSystemId === null) return folder;
  const allowed = yield* openArtifact
    .isArtifactAuthorizedForThread({
      threadId,
      artifactId: folder.defaultDesignSystemId,
      allowPersonalSpaceDraft: true,
      requireDesignSystem: true,
    })
    .pipe(Effect.orElseSucceed(() => false));
  return allowed ? folder : { ...folder, defaultDesignSystemId: null };
});

const handleRead = Effect.fn("SpaceFoldersToolkit.handleRead")(function* (
  input: Parameters<
    typeof SpaceFoldersToolkit.tools.bottega_space_folders.parametersSchema.make
  >[0],
) {
  const caller = yield* requireCallerThread(false);
  const spaceFolders = yield* SpaceFolderService;
  const openArtifact = yield* OpenArtifact;

  if (input.action === "resolve_default_design_system") {
    if (input.folder_id == null) {
      return { default_design_system: null };
    }
    yield* requireOwnedFolder(spaceFolders, input.folder_id, caller.projectId);
    const resolved = yield* spaceFolders
      .resolveDefaultDesignSystemDetailed({
        folderId: input.folder_id,
        expectedProjectId: caller.projectId,
        isAllowed: (info) => openArtifact.isDesignSystemInfoAuthorizedForThread(caller.id, info),
      })
      .pipe(Effect.mapError(mapFolderError));
    return {
      default_design_system:
        resolved === null
          ? null
          : {
              artifact_id: resolved.artifactId,
              url: `open-artifact://artifact/${resolved.artifactId}`,
              title: resolved.title,
              source: resolved.source,
              source_folder_id: resolved.sourceFolderId,
            },
    };
  }

  // action === "list"
  if (input.folder_id != null) {
    yield* requireOwnedFolder(spaceFolders, input.folder_id, caller.projectId);
  }
  const [snapshot, authorizedArtifacts, personalDraftDesignSystems, liveBaseTables] =
    yield* Effect.all([
      spaceFolders.list().pipe(Effect.mapError(mapFolderError)),
      openArtifact.listAuthorizedArtifactsForThread(caller.id).pipe(Effect.orElseSucceed(() => [])),
      openArtifact.listReadablePersonalDraftDesignSystems().pipe(Effect.orElseSucceed(() => [])),
      spaceFolders.listProjectBaseTables(caller.projectId).pipe(Effect.orElseSucceed(() => [])),
    ]);

  const projectFolders = snapshot.folders.filter((folder) => folder.projectId === caller.projectId);
  const projectFolderIds = new Set(projectFolders.map((folder) => folder.id));
  const authorizedArtifactById = new Map(authorizedArtifacts.map((item) => [item.id, item]));
  const liveBaseById = new Map(liveBaseTables.map((table) => [table.tableId, table]));

  const referencedDesignSystemIds = new Set<typeof OpenArtifactId.Type>();
  for (const folder of projectFolders) {
    if (folder.defaultDesignSystemId !== null) {
      referencedDesignSystemIds.add(folder.defaultDesignSystemId);
    }
  }

  const authorizedDesignSystemIds = new Set<typeof OpenArtifactId.Type>();
  yield* Effect.forEach(
    [...referencedDesignSystemIds],
    (artifactId) =>
      openArtifact
        .isArtifactAuthorizedForThread({
          threadId: caller.id,
          artifactId,
          allowPersonalSpaceDraft: true,
          requireDesignSystem: true,
        })
        .pipe(
          Effect.tap((allowed) =>
            Effect.sync(() => {
              if (allowed) authorizedDesignSystemIds.add(artifactId);
            }),
          ),
        ),
    { concurrency: 8, discard: true },
  );

  const folders = projectFolders.map((folder) => ({
    ...folder,
    defaultDesignSystemId:
      folder.defaultDesignSystemId !== null &&
      authorizedDesignSystemIds.has(folder.defaultDesignSystemId)
        ? folder.defaultDesignSystemId
        : null,
  }));

  const memberships = snapshot.memberships.filter((membership) => {
    if (!projectFolderIds.has(membership.folderId)) {
      return false;
    }
    if (input.folder_id != null && membership.folderId !== input.folder_id) {
      return false;
    }
    if (membership.kind === "artifact") {
      return authorizedArtifactById.has(membership.itemKey);
    }
    const parsed = parseBaseSpaceFolderItemKey(membership.itemKey);
    return (
      parsed !== null && parsed.projectId === caller.projectId && liveBaseById.has(parsed.tableId)
    );
  });

  const authorizedArtifactDetails = memberships
    .filter((membership) => membership.kind === "artifact")
    .flatMap((membership) => {
      const artifact = authorizedArtifactById.get(membership.itemKey);
      return artifact
        ? [
            {
              id: artifact.id,
              title: artifact.title,
              type: artifact.type,
              folderId: membership.folderId,
            },
          ]
        : [];
    });

  const baseTableDetails = memberships
    .filter((membership) => membership.kind === "base")
    .flatMap((membership) => {
      const parsed = parseBaseSpaceFolderItemKey(membership.itemKey);
      const table = parsed ? liveBaseById.get(parsed.tableId) : undefined;
      return table
        ? [
            {
              tableId: table.tableId,
              name: table.name,
              folderId: membership.folderId,
            },
          ]
        : [];
    });

  const availableDesignSystemsById = new Map<
    string,
    {
      readonly id: typeof OpenArtifactId.Type;
      readonly title: string;
      readonly url: string;
      readonly scope: "workspace" | "personal_draft";
    }
  >();
  for (const artifact of authorizedArtifacts) {
    if (artifact.type === "design-system") {
      availableDesignSystemsById.set(artifact.id, {
        id: artifact.id,
        title: artifact.title,
        url: `open-artifact://artifact/${artifact.id}`,
        scope: "workspace",
      });
    }
  }
  for (const draft of personalDraftDesignSystems) {
    if (!availableDesignSystemsById.has(draft.id)) {
      availableDesignSystemsById.set(draft.id, {
        id: draft.id,
        title: draft.title,
        url: `open-artifact://artifact/${draft.id}`,
        scope: "personal_draft",
      });
    }
  }

  return {
    folders,
    memberships,
    artifacts: authorizedArtifactDetails,
    baseTables: baseTableDetails,
    availableDesignSystems: [...availableDesignSystemsById.values()],
  };
});

const handleWrite = Effect.fn("SpaceFoldersToolkit.handleWrite")(function* (
  input: Parameters<
    typeof SpaceFoldersToolkit.tools.bottega_space_folders.parametersSchema.make
  >[0],
) {
  const caller = yield* requireCallerThread(true);
  const spaceFolders = yield* SpaceFolderService;
  const openArtifact = yield* OpenArtifact;

  switch (input.action) {
    case "create": {
      if (input.name === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "name is required to create a folder.",
        });
      }
      if (input.parent_id != null) {
        yield* requireOwnedFolder(spaceFolders, input.parent_id, caller.projectId);
      }
      if (input.design_system_id != null) {
        yield* assertDesignSystemAccessible(openArtifact, caller.id, input.design_system_id);
      }
      const created = yield* spaceFolders
        .createFolder({
          projectId: caller.projectId,
          name: input.name,
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.parent_id !== undefined ? { parentId: input.parent_id } : {}),
          ...(input.design_system_id !== undefined
            ? { defaultDesignSystemId: input.design_system_id }
            : {}),
        })
        .pipe(Effect.mapError(mapFolderError));
      const folder = yield* redactFolderForCaller(openArtifact, caller.id, created);
      return { folder };
    }

    case "update": {
      if (input.folder_id == null) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "folder_id is required to update a folder.",
        });
      }
      yield* requireOwnedFolder(spaceFolders, input.folder_id, caller.projectId);
      if (input.parent_id != null) {
        yield* requireOwnedFolder(spaceFolders, input.parent_id, caller.projectId);
      }
      if (input.design_system_id != null) {
        yield* assertDesignSystemAccessible(openArtifact, caller.id, input.design_system_id);
      }
      const updated = yield* spaceFolders
        .updateFolder({
          id: input.folder_id,
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.parent_id !== undefined ? { parentId: input.parent_id } : {}),
          ...(input.design_system_id !== undefined
            ? { defaultDesignSystemId: input.design_system_id }
            : {}),
        })
        .pipe(Effect.mapError(mapFolderError));
      const folder = yield* redactFolderForCaller(openArtifact, caller.id, updated);
      return { folder };
    }

    case "delete": {
      if (input.folder_id == null) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "folder_id is required to delete a folder.",
        });
      }
      yield* requireOwnedFolder(spaceFolders, input.folder_id, caller.projectId);
      return yield* spaceFolders
        .deleteFolder({ id: input.folder_id })
        .pipe(Effect.mapError(mapFolderError));
    }

    case "move_item": {
      if (input.item_kind === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: 'item_kind ("artifact" or "base") is required for move_item.',
        });
      }
      const targetFolderId = input.folder_id ?? null;
      if (targetFolderId !== null) {
        yield* requireOwnedFolder(spaceFolders, targetFolderId, caller.projectId);
      }
      if (input.item_kind === "artifact") {
        if (input.artifact_id === undefined) {
          return yield* new OrchestratorMcpFailure({
            code: "invalid_request",
            message: 'artifact_id is required when item_kind is "artifact".',
          });
        }
        const authorized = yield* openArtifact.isArtifactAuthorizedForThread({
          threadId: caller.id,
          artifactId: input.artifact_id,
          allowPersonalSpaceDraft: false,
        });
        if (!authorized) {
          return yield* new OrchestratorMcpFailure({
            code: "capability_denied",
            message: "This artifact is not accessible from the current workspace.",
          });
        }
        return yield* spaceFolders
          .moveItems({
            items: [{ kind: "artifact", artifactId: input.artifact_id }],
            folderId: targetFolderId,
          })
          .pipe(Effect.mapError(mapFolderError));
      }

      const tableName = input.table_name?.trim() ?? "";
      if (tableName.length === 0) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: 'table_name is required when item_kind is "base".',
        });
      }
      const targetProjectId = input.project_id ?? caller.projectId;
      if (targetProjectId !== caller.projectId) {
        return yield* new OrchestratorMcpFailure({
          code: "capability_denied",
          message: "Cannot move Base tables belonging to another project.",
        });
      }
      return yield* spaceFolders
        .moveItems({
          items: [{ kind: "base", projectId: targetProjectId, tableName }],
          folderId: targetFolderId,
        })
        .pipe(Effect.mapError(mapFolderError));
    }

    case "set_default_design_system": {
      if (input.folder_id == null) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "folder_id is required to set a folder's default Design System.",
        });
      }
      if (input.design_system_id === undefined) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "design_system_id (an artifact ID or null) is required.",
        });
      }
      yield* requireOwnedFolder(spaceFolders, input.folder_id, caller.projectId);
      const designSystemId = input.design_system_id;
      if (designSystemId !== null) {
        yield* assertDesignSystemAccessible(openArtifact, caller.id, designSystemId);
      }
      const updated = yield* spaceFolders
        .updateFolder({
          id: input.folder_id,
          defaultDesignSystemId: designSystemId,
        })
        .pipe(Effect.mapError(mapFolderError));
      const folder = yield* redactFolderForCaller(openArtifact, caller.id, updated);
      return {
        folderId: folder.id,
        defaultDesignSystemId: folder.defaultDesignSystemId,
      };
    }

    default:
      return yield* new OrchestratorMcpFailure({
        code: "invalid_request",
        message: "Unsupported space folders action.",
      });
  }
});

export const layer = McpToolAccess.toLayer(SpaceFoldersToolkit, {
  [BOTTEGA_SPACE_FOLDERS_TOOLS.folders]: McpToolAccess.either(
    (input) => input.action === "list" || input.action === "resolve_default_design_system",
    McpToolAccess.readsAsCaller(handleRead),
    McpToolAccess.actsAsCaller((input) => handleWrite(input)),
  ),
});
