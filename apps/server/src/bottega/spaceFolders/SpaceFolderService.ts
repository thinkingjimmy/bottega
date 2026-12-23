/**
 * [INPUT]: SpaceFolderStore, optional Open Artifact and ProjectDb Base catalog lookups, and Space folder RPC/MCP inputs.
 * [OUTPUT]: Project-scoped folder CRUD, cycle-safe reparenting, atomic non-destructive deletion, folder-chain default Design System resolution, stable Base table_id memberships, artifact ownership reconciliation, and live PubSub events.
 * [POS]: Owns Bottega's project-first Space Folders & optional folder Default Design System domain logic shared by WebSocket RPC, ProjectDb, OpenArtifact Adapter, ComposerSkills, and Agent MCP.
 * [PROTOCOL]: Update this header when making changes.
 */

// oxlint-disable effecttsgo/node-builtin-import -- Generates stable sfld_ folder IDs and PubSub event IDs.
import * as NodeCrypto from "node:crypto";
import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  SPACE_FOLDER_DESCRIPTION_MAX_LENGTH,
  SPACE_FOLDER_NAME_MAX_LENGTH,
  SpaceFolderError,
  SpaceFolderId,
  formatBaseSpaceFolderItemKey,
  type OpenArtifactId,
  type OpenArtifactTypeId,
  type ResolvedDefaultDesignSystem,
  type SpaceFolderCatalogSnapshot,
  type SpaceFolderChanged,
  type SpaceFolderCreateInput,
  type SpaceFolderDeleteInput,
  type SpaceFolderDeleteResult,
  type SpaceFolderMoveItemsInput,
  type SpaceFolderMoveItemsResult,
  type SpaceFolderResolveDefaultDesignSystemInput,
  type SpaceFolderSummary,
  type SpaceFolderUpdateInput,
} from "@t3tools/contracts/bottega";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import { nameKey } from "../../projectDb/worker/SqlPolicy.ts";
import { makeSpaceFolderStore, type SpaceFolderStorageItem } from "./SpaceFolderStore.ts";

export interface SpaceDesignSystemInfo {
  readonly id: typeof OpenArtifactId.Type;
  readonly title: string;
  readonly type: OpenArtifactTypeId;
  readonly root: string;
  readonly ownerThreadId: ThreadId | null;
  readonly ownerWorkspace: string | null;
  readonly boundaryWorkspace?: string | null | undefined;
  readonly projectId: ProjectId | null;
  readonly isPersonalSpaceDraft: boolean;
}

export type DesignSystemLookup = (
  artifactId: typeof OpenArtifactId.Type,
) => Effect.Effect<SpaceDesignSystemInfo | null, SpaceFolderError>;

export interface SpaceBaseTableInfo {
  readonly tableId: string;
  readonly name: string;
}

export type BaseTableCatalogLookup = (
  projectId: ProjectId,
) => Effect.Effect<ReadonlyArray<SpaceBaseTableInfo>, SpaceFolderError>;

export interface ResolvedDefaultDesignSystemDetail {
  readonly artifactId: typeof OpenArtifactId.Type;
  readonly title: string;
  readonly root: string;
  readonly ownerThreadId: ThreadId | null;
  readonly ownerWorkspace: string | null;
  readonly boundaryWorkspace?: string | null | undefined;
  readonly projectId: ProjectId | null;
  readonly isPersonalSpaceDraft: boolean;
  readonly source: "folder" | "inherited";
  readonly sourceFolderId: SpaceFolderId;
}

export interface SpaceFolderServiceOptions {
  readonly lookupDesignSystem?: DesignSystemLookup | undefined;
  readonly lookupBaseTableCatalog?: BaseTableCatalogLookup | undefined;
}

export function isDesignSystemCompatibleWithProject(
  info: Pick<SpaceDesignSystemInfo, "type" | "projectId" | "isPersonalSpaceDraft">,
  targetProjectId: ProjectId | null,
): boolean {
  if (info.type !== "design-system") return false;
  if (info.isPersonalSpaceDraft) return true;
  return targetProjectId !== null && info.projectId === targetProjectId;
}

function validateFolderName(raw: string): Effect.Effect<string, SpaceFolderError> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return Effect.fail(
      new SpaceFolderError({
        code: "invalid_request",
        message: "Folder name cannot be empty.",
      }),
    );
  }
  if (trimmed.length > SPACE_FOLDER_NAME_MAX_LENGTH) {
    return Effect.fail(
      new SpaceFolderError({
        code: "invalid_request",
        message: `Folder name must be at most ${SPACE_FOLDER_NAME_MAX_LENGTH} characters.`,
      }),
    );
  }
  return Effect.succeed(trimmed);
}

function validateFolderDescription(
  raw: string | null | undefined,
): Effect.Effect<string | null | undefined, SpaceFolderError> {
  if (raw === undefined) return Effect.undefined;
  if (raw === null) return Effect.succeed(null);
  const trimmed = raw.trim();
  if (trimmed.length === 0) return Effect.succeed(null);
  if (trimmed.length > SPACE_FOLDER_DESCRIPTION_MAX_LENGTH) {
    return Effect.fail(
      new SpaceFolderError({
        code: "invalid_request",
        message: `Folder description must be at most ${SPACE_FOLDER_DESCRIPTION_MAX_LENGTH} characters.`,
      }),
    );
  }
  return Effect.succeed(trimmed);
}

export class SpaceFolderService extends Context.Service<
  SpaceFolderService,
  {
    readonly list: () => Effect.Effect<SpaceFolderCatalogSnapshot, SpaceFolderError>;
    readonly getFolder: (
      id: SpaceFolderId,
    ) => Effect.Effect<SpaceFolderSummary | null, SpaceFolderError>;
    readonly createFolder: (
      input: SpaceFolderCreateInput,
    ) => Effect.Effect<SpaceFolderSummary, SpaceFolderError>;
    readonly updateFolder: (
      input: SpaceFolderUpdateInput,
    ) => Effect.Effect<SpaceFolderSummary, SpaceFolderError>;
    readonly deleteFolder: (
      input: SpaceFolderDeleteInput,
    ) => Effect.Effect<SpaceFolderDeleteResult, SpaceFolderError>;
    readonly moveItems: (
      input: SpaceFolderMoveItemsInput,
    ) => Effect.Effect<SpaceFolderMoveItemsResult, SpaceFolderError>;
    readonly resolveDefaultDesignSystem: (
      input: SpaceFolderResolveDefaultDesignSystemInput,
    ) => Effect.Effect<ResolvedDefaultDesignSystem, SpaceFolderError>;
    readonly resolveDefaultDesignSystemDetailed: (input: {
      readonly folderId?: SpaceFolderId | null | undefined;
      readonly expectedProjectId?: ProjectId | null | undefined;
      readonly isAllowed?: ((info: SpaceDesignSystemInfo) => Effect.Effect<boolean>) | undefined;
    }) => Effect.Effect<ResolvedDefaultDesignSystemDetail | null, SpaceFolderError>;
    readonly reconcileArtifactProject: (input: {
      readonly artifactId: typeof OpenArtifactId.Type;
      readonly projectId: ProjectId | null;
    }) => Effect.Effect<boolean, SpaceFolderError>;
    readonly listProjectBaseTables: (
      projectId: ProjectId,
    ) => Effect.Effect<ReadonlyArray<SpaceBaseTableInfo>, SpaceFolderError>;
    readonly inspectArtifact: (
      artifactId: typeof OpenArtifactId.Type,
    ) => Effect.Effect<SpaceDesignSystemInfo | null, SpaceFolderError>;
    readonly registerDesignSystemLookup: (lookup: DesignSystemLookup | null) => Effect.Effect<void>;
    readonly registerBaseTableCatalogLookup: (
      lookup: BaseTableCatalogLookup | null,
    ) => Effect.Effect<void>;
    readonly subscribe: () => Stream.Stream<SpaceFolderChanged>;
  }
>()("bottega/bottega/spaceFolders/SpaceFolderService") {}

export const make = Effect.fn("SpaceFolderService.make")(function* (
  options?: SpaceFolderServiceOptions,
) {
  const store = yield* makeSpaceFolderStore();
  // Serializes hierarchy mutations so concurrent reparenting cannot race past cycle checks.
  const structureGate = yield* Semaphore.make(1);
  const changes = yield* PubSub.sliding<SpaceFolderChanged>(128);
  let artifactLookup: DesignSystemLookup | null = options?.lookupDesignSystem ?? null;
  let baseTableCatalogLookup: BaseTableCatalogLookup | null =
    options?.lookupBaseTableCatalog ?? null;

  const notify = (
    reason: SpaceFolderChanged["reason"],
    folderId?: SpaceFolderId | null | undefined,
  ) => {
    PubSub.publishUnsafe(changes, {
      eventId: NodeCrypto.randomUUID(),
      reason,
      ...(folderId !== undefined ? { folderId } : {}),
    });
  };

  const nowIso = () => Effect.map(DateTime.now, DateTime.formatIso);

  const inspectArtifact: SpaceFolderService["Service"]["inspectArtifact"] = Effect.fn(
    "SpaceFolderService.inspectArtifact",
  )(function* (artifactId) {
    if (artifactLookup === null) {
      return yield* new SpaceFolderError({
        code: "unavailable",
        message: "Open Artifact is unavailable on this host.",
      });
    }
    return yield* artifactLookup(artifactId);
  });

  const listProjectBaseTables: SpaceFolderService["Service"]["listProjectBaseTables"] = Effect.fn(
    "SpaceFolderService.listProjectBaseTables",
  )(function* (projectId) {
    if (baseTableCatalogLookup === null) {
      return yield* new SpaceFolderError({
        code: "unavailable",
        message: "Base is unavailable on this host.",
      });
    }
    return yield* baseTableCatalogLookup(projectId);
  });

  const matchBaseTable = (
    tables: ReadonlyArray<SpaceBaseTableInfo>,
    ref: { readonly tableId?: string | undefined; readonly tableName?: string | undefined },
  ): SpaceBaseTableInfo | null => {
    const trimmedId = ref.tableId?.trim();
    if (trimmedId) {
      return tables.find((entry) => entry.tableId === trimmedId) ?? null;
    }
    const trimmedName = ref.tableName?.trim();
    if (!trimmedName) return null;
    const exact = tables.find((entry) => entry.name === trimmedName);
    if (exact) return exact;
    // Match SQLite's ASCII-only COLLATE NOCASE so distinct Unicode letters (e.g. "Ä" vs "ä") never collide.
    const targetKey = nameKey(trimmedName);
    return tables.find((entry) => nameKey(entry.name) === targetKey) ?? null;
  };

  const validateDesignSystemId = Effect.fn("SpaceFolderService.validateDesignSystemId")(function* (
    artifactId: typeof OpenArtifactId.Type,
    targetProjectId: ProjectId | null,
  ) {
    const info = yield* inspectArtifact(artifactId);
    if (info === null) {
      return yield* new SpaceFolderError({
        code: "not_found",
        message: "Design System artifact not found.",
      });
    }
    if (info.type !== "design-system") {
      return yield* new SpaceFolderError({
        code: "invalid_request",
        message: "Default Design System must reference a Design System artifact.",
      });
    }
    if (!isDesignSystemCompatibleWithProject(info, targetProjectId)) {
      return yield* new SpaceFolderError({
        code: "invalid_request",
        message:
          "Default Design System must belong to the same project or be a personal Space draft.",
      });
    }
    return info;
  });

  const list: SpaceFolderService["Service"]["list"] = Effect.fn("SpaceFolderService.list")(() =>
    structureGate.withPermit(store.getSnapshot()),
  );

  const getFolder: SpaceFolderService["Service"]["getFolder"] = Effect.fn(
    "SpaceFolderService.getFolder",
  )((id) => store.getFolder(id));

  const createFolder: SpaceFolderService["Service"]["createFolder"] = Effect.fn(
    "SpaceFolderService.createFolder",
  )(function* (input) {
    const projectId = input.projectId ?? null;
    const name = yield* validateFolderName(input.name);
    const description = (yield* validateFolderDescription(input.description)) ?? null;
    const parentId = input.parentId ?? null;
    const defaultDesignSystemId = input.defaultDesignSystemId ?? null;
    if (defaultDesignSystemId !== null) {
      yield* validateDesignSystemId(defaultDesignSystemId, projectId);
    }

    const created = yield* structureGate.withPermit(
      Effect.gen(function* () {
        if (parentId !== null) {
          const parent = yield* store.getFolder(parentId);
          if (parent === null) {
            return yield* new SpaceFolderError({
              code: "not_found",
              message: "Parent folder not found.",
            });
          }
          if (parent.projectId !== projectId) {
            return yield* new SpaceFolderError({
              code: "invalid_request",
              message: "Parent folder belongs to a different project.",
            });
          }
        }
        const timestamp = yield* nowIso();
        const folder: SpaceFolderSummary = {
          id: SpaceFolderId.make(`sfld_${NodeCrypto.randomBytes(12).toString("hex")}`),
          projectId,
          name,
          description,
          parentId,
          defaultDesignSystemId,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        return yield* store.insertFolder(folder);
      }),
    );

    notify("folders", created.id);
    return created;
  });

  const updateFolder: SpaceFolderService["Service"]["updateFolder"] = Effect.fn(
    "SpaceFolderService.updateFolder",
  )(function* (input) {
    const nextName = input.name === undefined ? undefined : yield* validateFolderName(input.name);
    const nextDescription = yield* validateFolderDescription(input.description);
    if (input.defaultDesignSystemId !== undefined && input.defaultDesignSystemId !== null) {
      const currentFolder = yield* store.getFolder(input.id);
      if (currentFolder === null) {
        return yield* new SpaceFolderError({
          code: "not_found",
          message: "Folder not found.",
        });
      }
      yield* validateDesignSystemId(input.defaultDesignSystemId, currentFolder.projectId);
    }

    const { updated, reason } = yield* structureGate.withPermit(
      Effect.gen(function* () {
        const folders = yield* store.listFolders();
        const byId = new Map(folders.map((folder) => [folder.id, folder]));
        const existing = byId.get(input.id);
        if (!existing) {
          return yield* new SpaceFolderError({
            code: "not_found",
            message: "Folder not found.",
          });
        }

        if (input.parentId !== undefined && input.parentId !== null) {
          if (input.parentId === input.id) {
            return yield* new SpaceFolderError({
              code: "invalid_request",
              message: "Cannot move a folder inside itself.",
            });
          }
          const targetParent = byId.get(input.parentId);
          if (!targetParent) {
            return yield* new SpaceFolderError({
              code: "not_found",
              message: "Target parent folder not found.",
            });
          }
          if (targetParent.projectId !== existing.projectId) {
            return yield* new SpaceFolderError({
              code: "invalid_request",
              message: "Cannot move a folder into a different project.",
            });
          }
          const visited = new Set<SpaceFolderId>();
          let cursor: SpaceFolderId | null = input.parentId;
          while (cursor !== null && !visited.has(cursor)) {
            if (cursor === input.id) {
              return yield* new SpaceFolderError({
                code: "invalid_request",
                message: "Cannot move a folder inside itself or one of its subfolders.",
              });
            }
            visited.add(cursor);
            cursor = byId.get(cursor)?.parentId ?? null;
          }
        }

        const merged: SpaceFolderSummary = {
          ...existing,
          name: nextName ?? existing.name,
          description: nextDescription !== undefined ? nextDescription : existing.description,
          parentId: input.parentId !== undefined ? input.parentId : existing.parentId,
          defaultDesignSystemId:
            input.defaultDesignSystemId !== undefined
              ? input.defaultDesignSystemId
              : existing.defaultDesignSystemId,
          updatedAt: yield* nowIso(),
        };

        const saved = yield* store.updateFolder(merged);
        if (saved === null) {
          return yield* new SpaceFolderError({
            code: "not_found",
            message: "Folder not found.",
          });
        }

        const structureOrMetaChanged =
          saved.name !== existing.name ||
          saved.description !== existing.description ||
          saved.parentId !== existing.parentId;
        const defaultChanged = saved.defaultDesignSystemId !== existing.defaultDesignSystemId;
        const changeReason: SpaceFolderChanged["reason"] =
          !structureOrMetaChanged && defaultChanged ? "default_design_system" : "folders";

        return { updated: saved, reason: changeReason };
      }),
    );

    notify(reason, updated.id);
    return updated;
  });

  const deleteFolder: SpaceFolderService["Service"]["deleteFolder"] = Effect.fn(
    "SpaceFolderService.deleteFolder",
  )(function* (input) {
    const result = yield* structureGate.withPermit(
      Effect.gen(function* () {
        const timestamp = yield* nowIso();
        const deleted = yield* store.deleteFolderAtomic(input.id, timestamp);
        if (deleted === null) {
          return yield* new SpaceFolderError({
            code: "not_found",
            message: "Folder not found.",
          });
        }
        return deleted;
      }),
    );

    notify("folders", result.deletedId);
    return result;
  });

  const moveItems: SpaceFolderService["Service"]["moveItems"] = Effect.fn(
    "SpaceFolderService.moveItems",
  )(function* (input) {
    if (input.items.length === 0) {
      return yield* new SpaceFolderError({
        code: "invalid_request",
        message: "Select at least one item to move.",
      });
    }
    for (const item of input.items) {
      if (
        item.kind === "base" &&
        (item.tableId?.trim().length ?? 0) === 0 &&
        (item.tableName?.trim().length ?? 0) === 0
      ) {
        return yield* new SpaceFolderError({
          code: "invalid_request",
          message: "Base table ID or name cannot be empty.",
        });
      }
    }

    const result = yield* structureGate.withPermit(
      Effect.gen(function* () {
        const storageItems: Array<SpaceFolderStorageItem> = [];
        const baseCatalogCache = new Map<ProjectId, ReadonlyArray<SpaceBaseTableInfo>>();
        const loadBaseCatalog = (projectId: ProjectId) =>
          Effect.suspend(() => {
            const cached = baseCatalogCache.get(projectId);
            if (cached !== undefined) return Effect.succeed(cached);
            return listProjectBaseTables(projectId).pipe(
              Effect.tap((tables) =>
                Effect.sync(() => void baseCatalogCache.set(projectId, tables)),
              ),
            );
          });

        if (input.folderId !== null) {
          const targetFolder = yield* store.getFolder(input.folderId);
          if (targetFolder === null) {
            return yield* new SpaceFolderError({
              code: "not_found",
              message: "Target folder not found.",
            });
          }
          const checkedArtifacts = new Set<typeof OpenArtifactId.Type>();
          for (const item of input.items) {
            if (item.kind === "base") {
              if (targetFolder.projectId === null || item.projectId !== targetFolder.projectId) {
                return yield* new SpaceFolderError({
                  code: "invalid_request",
                  message:
                    "Base tables can only be moved into folders belonging to the same project.",
                });
              }
              const catalog = yield* loadBaseCatalog(item.projectId);
              const matched = matchBaseTable(catalog, item);
              if (matched === null) {
                const label = item.tableId?.trim() || item.tableName?.trim() || "";
                return yield* new SpaceFolderError({
                  code: "not_found",
                  message: `Base table "${label}" not found.`,
                });
              }
              storageItems.push({
                kind: "base",
                key: formatBaseSpaceFolderItemKey(item.projectId, matched.tableId),
              });
              continue;
            }
            if (!checkedArtifacts.has(item.artifactId)) {
              checkedArtifacts.add(item.artifactId);
              const info = yield* inspectArtifact(item.artifactId);
              if (info === null) {
                return yield* new SpaceFolderError({
                  code: "not_found",
                  message: "Artifact not found.",
                });
              }
              const artifactMatchesFolder =
                targetFolder.projectId === null
                  ? info.projectId === null && info.isPersonalSpaceDraft
                  : info.projectId === targetFolder.projectId;
              if (!artifactMatchesFolder) {
                return yield* new SpaceFolderError({
                  code: "invalid_request",
                  message:
                    "Artifacts can only be moved into folders belonging to the same project.",
                });
              }
            }
            storageItems.push({ kind: "artifact", key: item.artifactId });
          }
        } else {
          for (const item of input.items) {
            if (item.kind === "base") {
              const explicitTableId = item.tableId?.trim();
              if (explicitTableId) {
                storageItems.push({
                  kind: "base",
                  key: formatBaseSpaceFolderItemKey(item.projectId, explicitTableId),
                });
                continue;
              }
              const catalog = yield* loadBaseCatalog(item.projectId);
              const matched = matchBaseTable(catalog, item);
              if (matched !== null) {
                storageItems.push({
                  kind: "base",
                  key: formatBaseSpaceFolderItemKey(item.projectId, matched.tableId),
                });
              }
            } else {
              storageItems.push({ kind: "artifact", key: item.artifactId });
            }
          }
        }

        const movedAt = yield* nowIso();
        const outcome = yield* store.moveItemsAtomic(storageItems, input.folderId, movedAt);
        if (outcome.status === "folder_not_found") {
          return yield* new SpaceFolderError({
            code: "not_found",
            message: "Target folder not found.",
          });
        }
        return {
          folderId: input.folderId,
          movedCount: outcome.movedCount,
        };
      }),
    );

    if (result.movedCount > 0) {
      notify("memberships", input.folderId);
    }
    return result;
  });

  const resolveDefaultDesignSystemDetailed: SpaceFolderService["Service"]["resolveDefaultDesignSystemDetailed"] =
    Effect.fn("SpaceFolderService.resolveDefaultDesignSystemDetailed")(function* (input) {
      if (input.folderId == null) return null;

      const folders = yield* store.listFolders();
      const byId = new Map(folders.map((folder) => [folder.id, folder]));

      const verifyCandidate = Effect.fnUntraced(function* (
        artifactId: typeof OpenArtifactId.Type,
        folderProjectId: ProjectId | null,
      ) {
        if (artifactLookup === null) return null;
        const info = yield* artifactLookup(artifactId).pipe(Effect.orElseSucceed(() => null));
        if (info === null || !isDesignSystemCompatibleWithProject(info, folderProjectId)) {
          return null;
        }
        if (input.isAllowed !== undefined) {
          const allowed = yield* input.isAllowed(info).pipe(Effect.orElseSucceed(() => false));
          if (!allowed) return null;
        }
        return info;
      });

      const visited = new Set<SpaceFolderId>();
      let cursor: SpaceFolderId | null = input.folderId;
      let depth = 0;
      let rootProjectId: ProjectId | null | undefined;
      while (cursor !== null && !visited.has(cursor)) {
        visited.add(cursor);
        const folder = byId.get(cursor);
        if (!folder) break;
        if (depth === 0) {
          if (
            input.expectedProjectId !== undefined &&
            folder.projectId !== input.expectedProjectId
          ) {
            return null;
          }
          rootProjectId = folder.projectId;
        } else if (folder.projectId !== rootProjectId) {
          // Guard against corrupted cross-project ancestry in SQLite.
          break;
        }
        if (folder.defaultDesignSystemId !== null) {
          const info = yield* verifyCandidate(folder.defaultDesignSystemId, folder.projectId);
          if (info !== null) {
            return {
              artifactId: info.id,
              title: info.title,
              root: info.root,
              ownerThreadId: info.ownerThreadId,
              ownerWorkspace: info.ownerWorkspace,
              projectId: info.projectId,
              isPersonalSpaceDraft: info.isPersonalSpaceDraft,
              source: depth === 0 ? ("folder" as const) : ("inherited" as const),
              sourceFolderId: folder.id,
            };
          }
        }
        cursor = folder.parentId;
        depth += 1;
      }

      return null;
    });

  const resolveDefaultDesignSystem: SpaceFolderService["Service"]["resolveDefaultDesignSystem"] =
    Effect.fn("SpaceFolderService.resolveDefaultDesignSystem")(function* (input) {
      const resolved = yield* resolveDefaultDesignSystemDetailed({
        folderId: input.folderId ?? null,
      });
      if (resolved === null) return null;
      return {
        artifactId: resolved.artifactId,
        source: resolved.source,
        sourceFolderId: resolved.sourceFolderId,
      };
    });

  const reconcileArtifactProject: SpaceFolderService["Service"]["reconcileArtifactProject"] =
    Effect.fn("SpaceFolderService.reconcileArtifactProject")(function* (input) {
      const outcome = yield* structureGate.withPermit(
        store.removeArtifactMembershipIfProjectMismatch(input.artifactId, input.projectId),
      );
      if (outcome.removed) {
        notify("memberships", outcome.folderId);
      }
      return outcome.removed;
    });

  const registerDesignSystemLookup: SpaceFolderService["Service"]["registerDesignSystemLookup"] = (
    lookup,
  ) =>
    Effect.sync(() => {
      artifactLookup = lookup;
    });

  const registerBaseTableCatalogLookup: SpaceFolderService["Service"]["registerBaseTableCatalogLookup"] =
    (lookup) =>
      Effect.sync(() => {
        baseTableCatalogLookup = lookup;
      });

  const subscribe: SpaceFolderService["Service"]["subscribe"] = () =>
    Stream.unwrap(
      Effect.gen(function* () {
        // Subscribe before emitting the initial signal so changes published immediately after are never missed.
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(
          Stream.make({
            eventId: NodeCrypto.randomUUID(),
            reason: "folders",
          } satisfies SpaceFolderChanged),
          Stream.fromSubscription(subscription),
        );
      }),
    );

  return SpaceFolderService.of({
    list,
    getFolder,
    createFolder,
    updateFolder,
    deleteFolder,
    moveItems,
    resolveDefaultDesignSystem,
    resolveDefaultDesignSystemDetailed,
    reconcileArtifactProject,
    listProjectBaseTables,
    inspectArtifact,
    registerDesignSystemLookup,
    registerBaseTableCatalogLookup,
    subscribe,
  });
});

export const layer = Layer.effect(SpaceFolderService, make());
