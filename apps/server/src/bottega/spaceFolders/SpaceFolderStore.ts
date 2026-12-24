/**
 * [INPUT]: Host SqlClient and Space folder contract types.
 * [OUTPUT]: Transactional SQLite persistence operations for project-scoped bottega_space_folders and bottega_space_folder_items.
 * [POS]: Data access layer for SpaceFolderService; owns SQL queries, atomic non-destructive folder deletion, and project-mismatch cleanup.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  SpaceFolderError,
  SpaceFolderId,
  type SpaceFolderCatalogSnapshot,
  type SpaceFolderDeleteResult,
  type SpaceFolderItemKind,
  type SpaceFolderItemMembership,
  type SpaceFolderSummary,
} from "@t3tools/contracts/bottega";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

const decodeArtifactId = Schema.decodeUnknownOption(OpenArtifactId);
const decodeFolderId = Schema.decodeUnknownOption(SpaceFolderId);
const decodeProjectId = Schema.decodeUnknownOption(ProjectId);

interface FolderRow {
  readonly id: string;
  readonly project_id: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly parent_id: string | null;
  readonly default_design_system_id: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface MembershipRow {
  readonly item_kind: SpaceFolderItemKind;
  readonly item_key: string;
  readonly folder_id: string;
  readonly moved_at: string;
}

export interface SpaceFolderStorageItem {
  readonly kind: SpaceFolderItemKind;
  readonly key: string;
}

const storageError = (message = "Could not access Space folders storage.") =>
  new SpaceFolderError({ code: "unavailable", message });

function toFolderSummary(row: FolderRow): SpaceFolderSummary {
  const projectId =
    row.project_id === null ? null : Option.getOrNull(decodeProjectId(row.project_id));
  const parentId = row.parent_id === null ? null : Option.getOrNull(decodeFolderId(row.parent_id));
  const defaultDesignSystemId =
    row.default_design_system_id === null
      ? null
      : Option.getOrNull(decodeArtifactId(row.default_design_system_id));
  return {
    id: SpaceFolderId.make(row.id),
    projectId,
    name: row.name,
    description: row.description,
    parentId,
    defaultDesignSystemId,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toMembership(row: MembershipRow): SpaceFolderItemMembership {
  return {
    kind: row.item_kind,
    itemKey: row.item_key,
    folderId: SpaceFolderId.make(row.folder_id),
    movedAt: row.moved_at,
  };
}

export const makeSpaceFolderStore = Effect.fn("SpaceFolderStore.make")(function* () {
  const sql = yield* SqlClient.SqlClient;

  const listFolders = Effect.fn("SpaceFolderStore.listFolders")(
    function* () {
      const rows = yield* sql<FolderRow>`
        SELECT id, project_id, name, description, parent_id, default_design_system_id, created_at, updated_at
        FROM bottega_space_folders
        ORDER BY created_at ASC, name COLLATE NOCASE ASC, id ASC
      `;
      return rows.map(toFolderSummary);
    },
    Effect.mapError(() => storageError()),
  );

  const getFolder = Effect.fn("SpaceFolderStore.getFolder")(
    function* (id: SpaceFolderId) {
      const [row] = yield* sql<FolderRow>`
        SELECT id, project_id, name, description, parent_id, default_design_system_id, created_at, updated_at
        FROM bottega_space_folders
        WHERE id = ${id}
      `;
      return row ? toFolderSummary(row) : null;
    },
    Effect.mapError(() => storageError()),
  );

  const listMemberships = Effect.fn("SpaceFolderStore.listMemberships")(
    function* () {
      const rows = yield* sql<MembershipRow>`
        SELECT item_kind, item_key, folder_id, moved_at
        FROM bottega_space_folder_items
        ORDER BY moved_at DESC, item_kind ASC, item_key ASC
      `;
      return rows.map(toMembership);
    },
    Effect.mapError(() => storageError()),
  );

  const getSnapshot = Effect.fn("SpaceFolderStore.getSnapshot")(function* (): Effect.fn.Return<
    SpaceFolderCatalogSnapshot,
    SpaceFolderError
  > {
    const [folders, memberships] = yield* Effect.all([listFolders(), listMemberships()]);
    return {
      folders,
      memberships,
    };
  });

  const insertFolder = Effect.fn("SpaceFolderStore.insertFolder")(
    function* (folder: SpaceFolderSummary) {
      yield* sql`
        INSERT INTO bottega_space_folders (
          id,
          project_id,
          name,
          description,
          parent_id,
          default_design_system_id,
          created_at,
          updated_at
        )
        VALUES (
          ${folder.id},
          ${folder.projectId},
          ${folder.name},
          ${folder.description},
          ${folder.parentId},
          ${folder.defaultDesignSystemId},
          ${folder.createdAt},
          ${folder.updatedAt}
        )
      `;
      return folder;
    },
    sql.withTransaction,
    Effect.mapError(() => storageError()),
  );

  const updateFolder = Effect.fn("SpaceFolderStore.updateFolder")(
    function* (folder: SpaceFolderSummary) {
      const updated = yield* sql<FolderRow>`
        UPDATE bottega_space_folders
        SET
          name = ${folder.name},
          description = ${folder.description},
          parent_id = ${folder.parentId},
          default_design_system_id = ${folder.defaultDesignSystemId},
          updated_at = ${folder.updatedAt}
        WHERE id = ${folder.id}
        RETURNING id, project_id, name, description, parent_id, default_design_system_id, created_at, updated_at
      `;
      const row = updated[0];
      return row ? toFolderSummary(row) : null;
    },
    sql.withTransaction,
    Effect.mapError(() => storageError()),
  );

  const deleteFolderAtomic = Effect.fn("SpaceFolderStore.deleteFolderAtomic")(
    function* (
      id: SpaceFolderId,
      now: string,
    ): Effect.fn.Return<SpaceFolderDeleteResult | null, unknown> {
      const [existing] = yield* sql<{
        readonly id: string;
        readonly project_id: string | null;
        readonly parent_id: string | null;
      }>`
        SELECT id, project_id, parent_id FROM bottega_space_folders WHERE id = ${id}
      `;
      if (!existing) return null;
      const targetParentId =
        existing.parent_id === null ? null : Option.getOrNull(decodeFolderId(existing.parent_id));

      const movedFolders = yield* sql<{ readonly id: string }>`
        UPDATE bottega_space_folders
        SET parent_id = ${targetParentId}, updated_at = ${now}
        WHERE project_id IS ${existing.project_id} AND parent_id = ${id}
        RETURNING id
      `;

      const movedItems =
        targetParentId !== null
          ? yield* sql<{ readonly item_key: string }>`
              UPDATE bottega_space_folder_items
              SET folder_id = ${targetParentId}, moved_at = ${now}
              WHERE folder_id = ${id}
              RETURNING item_key
            `
          : yield* sql<{ readonly item_key: string }>`
              DELETE FROM bottega_space_folder_items
              WHERE folder_id = ${id}
              RETURNING item_key
            `;

      yield* sql`DELETE FROM bottega_space_folders WHERE id = ${id}`;

      return {
        deletedId: id,
        targetParentId,
        movedFolderCount: movedFolders.length,
        movedItemCount: movedItems.length,
      };
    },
    sql.withTransaction,
    Effect.mapError(() => storageError()),
  );

  const moveItemsAtomic = Effect.fn("SpaceFolderStore.moveItemsAtomic")(
    function* (
      items: ReadonlyArray<SpaceFolderStorageItem>,
      folderId: SpaceFolderId | null,
      movedAt: string,
    ) {
      if (folderId !== null) {
        const [folder] = yield* sql<{ readonly id: string }>`
          SELECT id FROM bottega_space_folders WHERE id = ${folderId}
        `;
        if (!folder) return { status: "folder_not_found" as const, movedCount: 0 };
      }

      const unique = new Map<string, SpaceFolderStorageItem>();
      for (const entry of items) {
        unique.set(`${entry.kind}\0${entry.key}`, entry);
      }

      let movedCount = 0;
      if (folderId === null) {
        for (const entry of unique.values()) {
          const removed = yield* sql<{ readonly item_key: string }>`
            DELETE FROM bottega_space_folder_items
            WHERE item_kind = ${entry.kind} AND item_key = ${entry.key}
            RETURNING item_key
          `;
          movedCount += removed.length;
        }
      } else {
        for (const entry of unique.values()) {
          const affected = yield* sql<{ readonly item_key: string }>`
            INSERT INTO bottega_space_folder_items (item_kind, item_key, folder_id, moved_at)
            VALUES (${entry.kind}, ${entry.key}, ${folderId}, ${movedAt})
            ON CONFLICT (item_kind, item_key) DO UPDATE
              SET folder_id = excluded.folder_id, moved_at = excluded.moved_at
              WHERE bottega_space_folder_items.folder_id != excluded.folder_id
            RETURNING item_key
          `;
          movedCount += affected.length;
        }
      }

      return { status: "ok" as const, movedCount };
    },
    sql.withTransaction,
    Effect.mapError(() => storageError()),
  );

  const removeArtifactMembershipIfProjectMismatch = Effect.fn(
    "SpaceFolderStore.removeArtifactMembershipIfProjectMismatch",
  )(
    function* (
      artifactId: typeof OpenArtifactId.Type,
      projectId: ProjectId | null,
    ): Effect.fn.Return<
      { readonly removed: boolean; readonly folderId: SpaceFolderId | null },
      unknown
    > {
      const removed = yield* sql<{ readonly folder_id: string }>`
        DELETE FROM bottega_space_folder_items
        WHERE item_kind = 'artifact'
          AND item_key = ${artifactId}
          AND folder_id IN (
            SELECT id FROM bottega_space_folders
            WHERE project_id IS NOT ${projectId}
          )
        RETURNING folder_id
      `;
      const row = removed[0];
      return {
        removed: row !== undefined,
        folderId: row ? Option.getOrNull(decodeFolderId(row.folder_id)) : null,
      };
    },
    sql.withTransaction,
    Effect.mapError(() => storageError()),
  );

  return {
    listFolders,
    getFolder,
    listMemberships,
    getSnapshot,
    insertFolder,
    updateFolder,
    deleteFolderAtomic,
    moveItemsAtomic,
    removeArtifactMembershipIfProjectMismatch,
  };
});
