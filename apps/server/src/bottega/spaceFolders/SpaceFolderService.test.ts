/**
 * [INPUT]: In-memory SQLite with Bottega migration 005, SpaceFolderService, SpaceFolderStore key parsing, and makeSpaceWsHandlers.
 * [OUTPUT]: Tests for project-scoped folder CRUD, cross-project boundaries, cycle rejection, atomic non-destructive delete, folder-chain Design System resolution, Base rename & soft-trash sync, PubSub events, and RPC scopes.
 * [POS]: Unit and handler-integration test suite for project-first Space Folders & optional folder Default Design Systems.
 * [PROTOCOL]: Update this header when making changes.
 */

import { describe, expect, it } from "@effect/vitest";
import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  SPACE_FOLDER_DESCRIPTION_MAX_LENGTH,
  SPACE_FOLDER_NAME_MAX_LENGTH,
  SpaceFolderId,
  formatBaseSpaceFolderItemKey,
  parseBaseSpaceFolderItemKey,
  type OpenArtifactSummary,
  type SpaceFolderChanged,
} from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";

import type { AppRegistry } from "../../apps/AppRegistry.ts";
import { requiredScopeForRpcMethod } from "../../auth/RpcAuthorization.ts";
import type { OpenArtifact } from "../../openArtifact/Adapter.ts";
import Migration0005 from "../../persistence/bottega/005_SpaceFolders.ts";
import type { ProjectDb } from "../../projectDb/ProjectDb.ts";
import { makeSpaceWsHandlers } from "../spaceWsHandlers.ts";
import {
  SpaceFolderService,
  make as makeSpaceFolderService,
  type SpaceBaseTableInfo,
  type SpaceDesignSystemInfo,
} from "./SpaceFolderService.ts";

const makeTestLayer = (
  catalog: Map<string, SpaceDesignSystemInfo>,
  baseTables?: ReadonlyMap<string, ReadonlyArray<SpaceBaseTableInfo>>,
) =>
  Layer.effect(
    SpaceFolderService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`PRAGMA foreign_keys = ON`;
      yield* Migration0005;
      return yield* makeSpaceFolderService({
        lookupDesignSystem: (id) => Effect.succeed(catalog.get(id) ?? null),
        lookupBaseTableCatalog: (projectId) => Effect.succeed(baseTables?.get(projectId) ?? []),
      });
    }),
  ).pipe(Layer.provide(NodeSqliteClient.layer({ filename: ":memory:" })));

const makeArtifactInfo = (
  id: string,
  title: string,
  overrides: Partial<SpaceDesignSystemInfo> = {},
): SpaceDesignSystemInfo => {
  const projectId = overrides.projectId ?? null;
  const isPersonalSpaceDraft = overrides.isPersonalSpaceDraft ?? projectId === null;
  return {
    id: OpenArtifactId.make(id),
    title,
    type: "design-system",
    root: projectId === null ? `/work/space-artifacts/${id}` : `/work/${projectId}/${id}`,
    ownerThreadId: null,
    ownerWorkspace: projectId === null ? null : `/work/${projectId}`,
    projectId,
    isPersonalSpaceDraft,
    ...overrides,
  };
};

describe("SpaceFolderService", () => {
  it("encodes and parses Base item keys unambiguously even when both ProjectId and tableId contain colons or percent signs", () => {
    const key1 = formatBaseSpaceFolderItemKey(ProjectId.make("proj"), "a:b");
    const key2 = formatBaseSpaceFolderItemKey(ProjectId.make("proj:a"), "b");
    expect(key1).not.toBe(key2);
    expect(parseBaseSpaceFolderItemKey(key1)).toEqual({
      projectId: ProjectId.make("proj"),
      tableId: "a:b",
    });
    expect(parseBaseSpaceFolderItemKey(key2)).toEqual({
      projectId: ProjectId.make("proj:a"),
      tableId: "b",
    });

    const key3 = formatBaseSpaceFolderItemKey(ProjectId.make("project:mcp-test"), "v1:tbl%20");
    expect(parseBaseSpaceFolderItemKey(key3)).toEqual({
      projectId: ProjectId.make("project:mcp-test"),
      tableId: "v1:tbl%20",
    });
    expect(parseBaseSpaceFolderItemKey("proj-1:tbl-tasks")).toEqual({
      projectId: ProjectId.make("proj-1"),
      tableId: "tbl-tasks",
    });
    expect(parseBaseSpaceFolderItemKey("no-colon")).toBeNull();
    expect(parseBaseSpaceFolderItemKey(":table")).toBeNull();
    expect(parseBaseSpaceFolderItemKey("proj:")).toBeNull();
    expect(parseBaseSpaceFolderItemKey("a:b:c")).toBeNull();
    expect(parseBaseSpaceFolderItemKey("proj:%E0%A4%A")).toBeNull();
  });

  it.effect("validates folder names, descriptions, project scoping, and DS compatibility", () => {
    const projA = ProjectId.make("proj-a");
    const projB = ProjectId.make("proj-b");
    const dsProjA = OpenArtifactId.make("art_dsproja00001");
    const dsProjB = OpenArtifactId.make("art_dsprojb00001");
    const dsPersonal = OpenArtifactId.make("art_dsperson0001");
    const docId = OpenArtifactId.make("art_docnotes0001");
    const catalog = new Map<string, SpaceDesignSystemInfo>([
      [dsProjA, makeArtifactInfo(dsProjA, "Project A Kit", { projectId: projA })],
      [dsProjB, makeArtifactInfo(dsProjB, "Project B Kit", { projectId: projB })],
      [
        dsPersonal,
        makeArtifactInfo(dsPersonal, "Personal Kit", {
          projectId: null,
          isPersonalSpaceDraft: true,
        }),
      ],
      [docId, makeArtifactInfo(docId, "Notes", { type: "docs", projectId: projA })],
    ]);

    return Effect.gen(function* () {
      const service = yield* SpaceFolderService;

      // Empty or overly long names/descriptions fail with invalid_request.
      expect(yield* service.createFolder({ name: "   " }).pipe(Effect.flip)).toMatchObject({
        code: "invalid_request",
      });
      expect(
        yield* service
          .createFolder({ name: "a".repeat(SPACE_FOLDER_NAME_MAX_LENGTH + 1) })
          .pipe(Effect.flip),
      ).toMatchObject({ code: "invalid_request" });
      expect(
        yield* service
          .createFolder({
            name: "Valid",
            description: "d".repeat(SPACE_FOLDER_DESCRIPTION_MAX_LENGTH + 1),
          })
          .pipe(Effect.flip),
      ).toMatchObject({ code: "invalid_request" });

      // Non-DS, missing DS, and cross-project DS rejected.
      expect(
        yield* service
          .createFolder({ projectId: projA, name: "Invalid DS", defaultDesignSystemId: docId })
          .pipe(Effect.flip),
      ).toMatchObject({ code: "invalid_request" });
      expect(
        yield* service
          .createFolder({
            projectId: projA,
            name: "Missing DS",
            defaultDesignSystemId: OpenArtifactId.make("art_missing0001"),
          })
          .pipe(Effect.flip),
      ).toMatchObject({ code: "not_found" });
      expect(
        yield* service
          .createFolder({ projectId: projA, name: "Foreign DS", defaultDesignSystemId: dsProjB })
          .pipe(Effect.flip),
      ).toMatchObject({ code: "invalid_request" });
      expect(
        yield* service
          .createFolder({
            projectId: null,
            name: "Personal Folder With Project DS",
            defaultDesignSystemId: dsProjA,
          })
          .pipe(Effect.flip),
      ).toMatchObject({ code: "invalid_request" });

      // Missing parent rejected.
      expect(
        yield* service
          .createFolder({
            projectId: projA,
            name: "Orphan",
            parentId: SpaceFolderId.make("sfld_missing001"),
          })
          .pipe(Effect.flip),
      ).toMatchObject({ code: "not_found" });

      // Create trims name, converts whitespace-only description to null, and preserves projectId.
      const created = yield* service.createFolder({
        projectId: projA,
        name: "  Brand Assets  ",
        description: "   ",
        defaultDesignSystemId: dsProjA,
      });
      expect(created.id).toMatch(/^sfld_[0-9a-f]{24}$/);
      expect(created.projectId).toBe(projA);
      expect(created.name).toBe("Brand Assets");
      expect(created.description).toBeNull();
      expect(created.parentId).toBeNull();
      expect(created.defaultDesignSystemId).toBe(dsProjA);

      // Personal Space draft DS is allowed on a project folder AND on a personal drafts folder.
      const personalFolder = yield* service.createFolder({
        name: "Personal Drafts",
        defaultDesignSystemId: dsPersonal,
      });
      expect(personalFolder.projectId).toBeNull();
      expect(personalFolder.defaultDesignSystemId).toBe(dsPersonal);

      const updated = yield* service.updateFolder({
        id: created.id,
        name: "  Brand Core  ",
        description: "  Logos and tokens  ",
        defaultDesignSystemId: dsPersonal,
      });
      expect(updated.name).toBe("Brand Core");
      expect(updated.description).toBe("Logos and tokens");
      expect(updated.defaultDesignSystemId).toBe(dsPersonal);

      // Reject updating folder default to foreign project DS.
      expect(
        yield* service
          .updateFolder({ id: created.id, defaultDesignSystemId: dsProjB })
          .pipe(Effect.flip),
      ).toMatchObject({ code: "invalid_request" });

      const cleared = yield* service.updateFolder({
        id: created.id,
        description: "   ",
        defaultDesignSystemId: null,
      });
      expect(cleared.description).toBeNull();
      expect(cleared.defaultDesignSystemId).toBeNull();

      const snapshot = yield* service.list();
      expect(snapshot.folders).toHaveLength(2);
    }).pipe(Effect.provide(makeTestLayer(catalog)));
  });

  it.effect(
    "rejects self-parenting, cycles, and cross-project parent assignments on create and update",
    () => {
      const projA = ProjectId.make("proj-a");
      const projB = ProjectId.make("proj-b");
      const catalog = new Map<string, SpaceDesignSystemInfo>();

      return Effect.gen(function* () {
        const service = yield* SpaceFolderService;
        const rootA = yield* service.createFolder({ projectId: projA, name: "Root A" });
        const childA = yield* service.createFolder({
          projectId: projA,
          name: "Child A",
          parentId: rootA.id,
        });
        const grandchildA = yield* service.createFolder({
          projectId: projA,
          name: "Grandchild A",
          parentId: childA.id,
        });
        const siblingA = yield* service.createFolder({ projectId: projA, name: "Sibling A" });
        const rootB = yield* service.createFolder({ projectId: projB, name: "Root B" });
        const personalRoot = yield* service.createFolder({ projectId: null, name: "Personal" });

        // Cross-project parent rejected on createFolder.
        expect(
          yield* service
            .createFolder({ projectId: projB, name: "Bad Child", parentId: rootA.id })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service
            .createFolder({ projectId: null, name: "Bad Personal Child", parentId: rootA.id })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });

        // Cross-project reparenting rejected on updateFolder.
        expect(
          yield* service.updateFolder({ id: childA.id, parentId: rootB.id }).pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service
            .updateFolder({ id: childA.id, parentId: personalRoot.id })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });

        // Self-parenting, direct cycle, deep cycle, missing parent.
        expect(
          yield* service.updateFolder({ id: rootA.id, parentId: rootA.id }).pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service.updateFolder({ id: rootA.id, parentId: childA.id }).pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service.updateFolder({ id: rootA.id, parentId: grandchildA.id }).pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service
            .updateFolder({ id: childA.id, parentId: SpaceFolderId.make("sfld_unknown001") })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "not_found" });

        // Valid same-project reparenting succeeds.
        const reparented = yield* service.updateFolder({ id: childA.id, parentId: siblingA.id });
        expect(reparented.parentId).toBe(siblingA.id);
        expect((yield* service.getFolder(grandchildA.id))?.parentId).toBe(childA.id);
        expect((yield* service.getFolder(rootA.id))?.parentId).toBeNull();
      }).pipe(Effect.provide(makeTestLayer(catalog)));
    },
  );

  it.effect(
    "deletes folders atomically and non-destructively, lifting child folders and items to parent or project top level",
    () => {
      const projectId = ProjectId.make("proj-space-1");
      const artA = OpenArtifactId.make("art_design000001");
      const artB = OpenArtifactId.make("art_slides000002");
      const artC = OpenArtifactId.make("art_docs00000003");
      const catalog = new Map<string, SpaceDesignSystemInfo>([
        [artA, makeArtifactInfo(artA, "Design A", { type: "design", projectId })],
        [artB, makeArtifactInfo(artB, "Slides B", { type: "slides", projectId })],
        [artC, makeArtifactInfo(artC, "Docs C", { type: "docs", projectId })],
      ]);
      const baseTables = new Map<string, ReadonlyArray<SpaceBaseTableInfo>>([
        [projectId, [{ tableId: "tbl-campaigns", name: "campaigns" }]],
      ]);

      return Effect.gen(function* () {
        const service = yield* SpaceFolderService;
        const root = yield* service.createFolder({ projectId, name: "Marketing" });
        const mid = yield* service.createFolder({
          projectId,
          name: "Q4 Launch",
          parentId: root.id,
        });
        const leaf = yield* service.createFolder({
          projectId,
          name: "Landing Pages",
          parentId: mid.id,
        });

        yield* service.moveItems({
          folderId: mid.id,
          items: [
            { kind: "artifact", artifactId: artA },
            { kind: "base", projectId, tableName: "campaigns" },
          ],
        });
        yield* service.moveItems({
          folderId: leaf.id,
          items: [{ kind: "artifact", artifactId: artB }],
        });
        yield* service.moveItems({
          folderId: root.id,
          items: [{ kind: "artifact", artifactId: artC }],
        });

        // Delete nested folder `mid`: direct child folder `leaf` and direct items move to `root`.
        const deleteMid = yield* service.deleteFolder({ id: mid.id });
        expect(deleteMid).toEqual({
          deletedId: mid.id,
          targetParentId: root.id,
          movedFolderCount: 1,
          movedItemCount: 2,
        });

        const afterMid = yield* service.list();
        expect(afterMid.folders.map((folder) => [folder.id, folder.parentId]).sort()).toEqual(
          [
            [root.id, null],
            [leaf.id, root.id],
          ].sort(),
        );
        expect(afterMid.memberships.map((m) => [m.kind, m.itemKey, m.folderId]).sort()).toEqual(
          [
            ["artifact", artA, root.id],
            ["artifact", artB, leaf.id],
            ["artifact", artC, root.id],
            ["base", formatBaseSpaceFolderItemKey(projectId, "tbl-campaigns"), root.id],
          ].sort(),
        );

        // Delete root folder `root`: `leaf` becomes a root folder and direct items return to project top level.
        const deleteRoot = yield* service.deleteFolder({ id: root.id });
        expect(deleteRoot).toEqual({
          deletedId: root.id,
          targetParentId: null,
          movedFolderCount: 1,
          movedItemCount: 3,
        });

        const afterRoot = yield* service.list();
        expect(afterRoot.folders.map((folder) => [folder.id, folder.parentId])).toEqual([
          [leaf.id, null],
        ]);
        expect(afterRoot.memberships.map((m) => [m.kind, m.itemKey, m.folderId])).toEqual([
          ["artifact", artB, leaf.id],
        ]);

        // Deleting a missing folder fails with not_found.
        expect(yield* service.deleteFolder({ id: mid.id }).pipe(Effect.flip)).toMatchObject({
          code: "not_found",
        });
      }).pipe(Effect.provide(makeTestLayer(catalog, baseTables)));
    },
  );

  it.effect(
    "enforces same-project moveItems boundaries, deduplicates batches, handles no-ops, and moves items back to root",
    () => {
      const projA = ProjectId.make("project:alpha");
      const projB = ProjectId.make("project:beta");
      const projColonA = ProjectId.make("proj");
      const projColonB = ProjectId.make("proj:a");
      const artA = OpenArtifactId.make("art_batcha000001");
      const artB = OpenArtifactId.make("art_batchb000001");
      const artPersonal = OpenArtifactId.make("art_batchp000001");
      const catalog = new Map<string, SpaceDesignSystemInfo>([
        [artA, makeArtifactInfo(artA, "Art A", { type: "design", projectId: projA })],
        [artB, makeArtifactInfo(artB, "Art B", { type: "design", projectId: projB })],
        [
          artPersonal,
          makeArtifactInfo(artPersonal, "Personal Art", {
            type: "docs",
            projectId: null,
            isPersonalSpaceDraft: true,
          }),
        ],
      ]);
      const baseTables = new Map<string, ReadonlyArray<SpaceBaseTableInfo>>([
        [
          projA,
          [
            { tableId: "tbl-tasks", name: "tasks" },
            { tableId: "tbl-umlaut-upper", name: "Ä" },
            { tableId: "tbl-umlaut-lower", name: "ä" },
          ],
        ],
        [projColonA, [{ tableId: "a:b", name: "a:b" }]],
        [projColonB, [{ tableId: "b", name: "b" }]],
      ]);

      return Effect.gen(function* () {
        const service = yield* SpaceFolderService;
        const folderA1 = yield* service.createFolder({ projectId: projA, name: "Folder A1" });
        const folderA2 = yield* service.createFolder({ projectId: projA, name: "Folder A2" });
        const folderB = yield* service.createFolder({ projectId: projB, name: "Folder B" });
        const folderColonA = yield* service.createFolder({
          projectId: projColonA,
          name: "Colon Project A",
        });
        const folderColonB = yield* service.createFolder({
          projectId: projColonB,
          name: "Colon Project B",
        });
        const personalFolder = yield* service.createFolder({
          projectId: null,
          name: "Personal Folder",
        });

        expect(
          yield* service.moveItems({ folderId: folderA1.id, items: [] }).pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service
            .moveItems({
              folderId: folderA1.id,
              items: [{ kind: "base", projectId: projA, tableName: "   " }],
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service
            .moveItems({
              folderId: SpaceFolderId.make("sfld_missing001"),
              items: [{ kind: "artifact", artifactId: artA }],
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "not_found" });

        // Cross-project Base and Artifact moves are rejected.
        expect(
          yield* service
            .moveItems({
              folderId: folderB.id,
              items: [{ kind: "base", projectId: projA, tableName: "tasks" }],
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service
            .moveItems({
              folderId: personalFolder.id,
              items: [{ kind: "base", projectId: projA, tableName: "tasks" }],
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service
            .moveItems({
              folderId: folderB.id,
              items: [{ kind: "artifact", artifactId: artA }],
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service
            .moveItems({
              folderId: personalFolder.id,
              items: [{ kind: "artifact", artifactId: artA }],
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });
        expect(
          yield* service
            .moveItems({
              folderId: folderA1.id,
              items: [{ kind: "artifact", artifactId: artPersonal }],
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "invalid_request" });

        // Personal draft artifact moves cleanly into a Personal drafts folder.
        expect(
          yield* service.moveItems({
            folderId: personalFolder.id,
            items: [{ kind: "artifact", artifactId: artPersonal }],
          }),
        ).toEqual({ folderId: personalFolder.id, movedCount: 1 });

        // Nonexistent Base tables are rejected (F7).
        expect(
          yield* service
            .moveItems({
              folderId: folderA1.id,
              items: [{ kind: "base", projectId: projA, tableName: "phantom_table" }],
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "not_found" });

        // Duplicate refs in one batch count once, and Base table names resolve to stable tableId via ASCII nameKey (F7).
        const firstMove = yield* service.moveItems({
          folderId: folderA1.id,
          items: [
            { kind: "artifact", artifactId: artA },
            { kind: "artifact", artifactId: artA },
            { kind: "base", projectId: projA, tableName: " TASKS " },
          ],
        });
        expect(firstMove).toEqual({ folderId: folderA1.id, movedCount: 2 });
        expect((yield* service.list()).memberships.find((m) => m.kind === "base")?.itemKey).toBe(
          formatBaseSpaceFolderItemKey(projA, "tbl-tasks"),
        );

        // SQLite-compatible ASCII nameKey keeps distinct non-ASCII cases ("Ä" vs "ä") separate (F7).
        const umlautMove = yield* service.moveItems({
          folderId: folderA2.id,
          items: [
            { kind: "base", projectId: projA, tableName: "Ä" },
            { kind: "base", projectId: projA, tableName: "ä" },
          ],
        });
        expect(umlautMove).toEqual({ folderId: folderA2.id, movedCount: 2 });
        yield* service.moveItems({
          folderId: null,
          items: [
            { kind: "base", projectId: projA, tableId: "tbl-umlaut-upper" },
            { kind: "base", projectId: projA, tableId: "tbl-umlaut-lower" },
          ],
        });

        // Colon-bearing project/tableId pairs ("proj", "a:b") and ("proj:a", "b") never collide in SQLite (F3).
        yield* service.moveItems({
          folderId: folderColonA.id,
          items: [{ kind: "base", projectId: projColonA, tableName: "a:b" }],
        });
        yield* service.moveItems({
          folderId: folderColonB.id,
          items: [{ kind: "base", projectId: projColonB, tableName: "b" }],
        });
        const colonMemberships = (yield* service.list()).memberships.filter(
          (m) => m.folderId === folderColonA.id || m.folderId === folderColonB.id,
        );
        expect(colonMemberships.map((m) => [m.itemKey, m.folderId]).sort()).toEqual(
          [
            [formatBaseSpaceFolderItemKey(projColonA, "a:b"), folderColonA.id],
            [formatBaseSpaceFolderItemKey(projColonB, "b"), folderColonB.id],
          ].sort(),
        );
        yield* service.moveItems({
          folderId: null,
          items: [
            { kind: "base", projectId: projColonA, tableName: "a:b" },
            { kind: "base", projectId: projColonB, tableName: "b" },
          ],
        });

        // Re-moving to the same folder is a no-op.
        const noopMove = yield* service.moveItems({
          folderId: folderA1.id,
          items: [{ kind: "artifact", artifactId: artA }],
        });
        expect(noopMove).toEqual({ folderId: folderA1.id, movedCount: 0 });

        // Moving to another same-project folder updates membership.
        const moveToA2 = yield* service.moveItems({
          folderId: folderA2.id,
          items: [{ kind: "artifact", artifactId: artA }],
        });
        expect(moveToA2).toEqual({ folderId: folderA2.id, movedCount: 1 });

        // Mixed batch to root must fail atomically without committing artifact unfiling if Base catalog lookup fails (F16).
        yield* service.registerBaseTableCatalogLookup(null);
        expect(
          yield* service
            .moveItems({
              folderId: null,
              items: [
                { kind: "artifact", artifactId: artA },
                { kind: "base", projectId: projA, tableName: "tasks" },
              ],
            })
            .pipe(Effect.flip),
        ).toMatchObject({ code: "unavailable" });
        expect((yield* service.list()).memberships.find((m) => m.itemKey === artA)?.folderId).toBe(
          folderA2.id,
        );
        yield* service.registerBaseTableCatalogLookup((projectId) =>
          Effect.succeed(baseTables.get(projectId) ?? []),
        );

        // Moving to null removes membership rows (returns to project/personal top level).
        const moveToRoot = yield* service.moveItems({
          folderId: null,
          items: [
            { kind: "artifact", artifactId: artA },
            { kind: "artifact", artifactId: artPersonal },
            { kind: "base", projectId: projA, tableName: "tasks" },
          ],
        });
        expect(moveToRoot).toEqual({ folderId: null, movedCount: 3 });
        expect((yield* service.list()).memberships).toEqual([]);
      }).pipe(Effect.provide(makeTestLayer(catalog, baseTables)));
    },
  );

  it.effect(
    "resolves default Design System strictly along folder -> ancestor inheritance with no global fallback, skipping deleted or disallowed systems",
    () => {
      const projA = ProjectId.make("proj-a");
      const projB = ProjectId.make("proj-b");
      const dsRoot = OpenArtifactId.make("art_dsroot000001");
      const dsParent = OpenArtifactId.make("art_dsparent0001");
      const dsLeaf = OpenArtifactId.make("art_dsleaf000001");
      const catalog = new Map<string, SpaceDesignSystemInfo>([
        [
          dsRoot,
          makeArtifactInfo(dsRoot, "Root Personal Kit", {
            projectId: null,
            isPersonalSpaceDraft: true,
          }),
        ],
        [dsParent, makeArtifactInfo(dsParent, "Parent Kit", { projectId: projA })],
        [
          dsLeaf,
          makeArtifactInfo(dsLeaf, "Leaf Worktree Kit", {
            projectId: projA,
            ownerWorkspace: "/work/proj-a-wt",
          }),
        ],
      ]);

      return Effect.gen(function* () {
        const service = yield* SpaceFolderService;
        const root = yield* service.createFolder({
          projectId: projA,
          name: "Root",
          defaultDesignSystemId: dsRoot,
        });
        const parent = yield* service.createFolder({
          projectId: projA,
          name: "Parent",
          parentId: root.id,
          defaultDesignSystemId: dsParent,
        });
        const leaf = yield* service.createFolder({
          projectId: projA,
          name: "Leaf",
          parentId: parent.id,
          defaultDesignSystemId: dsLeaf,
        });
        const emptyFolder = yield* service.createFolder({ projectId: projA, name: "Empty" });

        // 1. Folder own default wins.
        expect(yield* service.resolveDefaultDesignSystem({ folderId: leaf.id })).toEqual({
          artifactId: dsLeaf,
          source: "folder",
          sourceFolderId: leaf.id,
        });

        // 2. expectedProjectId mismatch returns null (hard cross-project guard).
        expect(
          yield* service.resolveDefaultDesignSystemDetailed({
            folderId: leaf.id,
            expectedProjectId: projB,
          }),
        ).toBeNull();

        // 3. Workspace filter skips disallowed worktree DS and falls back to authorized ancestor.
        const filtered = yield* service.resolveDefaultDesignSystemDetailed({
          folderId: leaf.id,
          expectedProjectId: projA,
          isAllowed: (info) => Effect.succeed(info.ownerWorkspace !== "/work/proj-a-wt"),
        });
        expect(filtered).toMatchObject({
          artifactId: dsParent,
          source: "inherited",
          sourceFolderId: parent.id,
        });

        // 4. Clearing leaf default inherits from parent.
        yield* service.updateFolder({ id: leaf.id, defaultDesignSystemId: null });
        expect(yield* service.resolveDefaultDesignSystem({ folderId: leaf.id })).toEqual({
          artifactId: dsParent,
          source: "inherited",
          sourceFolderId: parent.id,
        });

        // 5. Deleting parent's DS artifact gracefully skips to grandparent (personal Space draft DS).
        catalog.delete(dsParent);
        expect(yield* service.resolveDefaultDesignSystem({ folderId: leaf.id })).toEqual({
          artifactId: dsRoot,
          source: "inherited",
          sourceFolderId: root.id,
        });

        // 6. Deleting root's DS artifact resolves cleanly to null (no global fallback).
        catalog.delete(dsRoot);
        expect(yield* service.resolveDefaultDesignSystem({ folderId: leaf.id })).toBeNull();

        // 7. Folder without defaults and omitted folderId resolve to null.
        expect(yield* service.resolveDefaultDesignSystem({ folderId: emptyFolder.id })).toBeNull();
        expect(yield* service.resolveDefaultDesignSystem({})).toBeNull();
      }).pipe(Effect.provide(makeTestLayer(catalog)));
    },
  );

  it.effect(
    "preserves stable table_id and artifact memberships across soft-trash/Undo and clears mismatched artifact folders on project changes",
    () => {
      const projectId = ProjectId.make("project:sync:1");
      const otherProjectId = ProjectId.make("project:sync:2");
      const artId = OpenArtifactId.make("art_trash0000001");
      const personalArtId = OpenArtifactId.make("art_person000001");
      const catalog = new Map<string, SpaceDesignSystemInfo>([
        [artId, makeArtifactInfo(artId, "Budget Doc", { type: "docs", projectId })],
        [
          personalArtId,
          makeArtifactInfo(personalArtId, "Personal Note", {
            type: "docs",
            projectId: null,
            isPersonalSpaceDraft: true,
          }),
        ],
      ]);
      let currentTableName = "expenses";
      const stableTableId = "tbl-expenses-001";
      const baseTables = new Map<string, ReadonlyArray<SpaceBaseTableInfo>>([
        [projectId, [{ tableId: stableTableId, name: currentTableName }]],
      ]);
      const registryNotifications: Array<{ projectId: ProjectId; appId: string }> = [];
      let trashedId: string | null = null;
      let artifactTrashed = false;

      return Effect.gen(function* () {
        const spaceFolders = yield* SpaceFolderService;
        const folder = yield* spaceFolders.createFolder({ projectId, name: "Finance" });
        const personalFolder = yield* spaceFolders.createFolder({
          projectId: null,
          name: "Personal",
        });

        yield* spaceFolders.moveItems({
          folderId: folder.id,
          items: [
            { kind: "base", projectId, tableName: "Expenses" },
            { kind: "artifact", artifactId: artId },
          ],
        });
        yield* spaceFolders.moveItems({
          folderId: personalFolder.id,
          items: [{ kind: "artifact", artifactId: personalArtId }],
        });

        const fakeProjectDb = {
          renameTable: (input: { projectId: ProjectId; from: string; to: string }) =>
            Effect.sync(() => {
              currentTableName = input.to.trim();
              baseTables.set(projectId, [{ tableId: stableTableId, name: currentTableName }]);
              return { name: currentTableName };
            }),
          trashTable: (input: { projectId: ProjectId; name: string }) =>
            Effect.sync(() => {
              trashedId = `trash-${input.name}`;
              return { trashId: trashedId, name: input.name, wasPinned: false };
            }),
          restoreTable: () =>
            Effect.sync(() => {
              trashedId = null;
              return { name: currentTableName };
            }),
        } as unknown as ProjectDb["Service"];

        const fakeApps = {
          notifyRegistryChanged: (pid: ProjectId, appId: string) =>
            Effect.sync(() => {
              registryNotifications.push({ projectId: pid, appId });
            }),
        } as unknown as AppRegistry["Service"];

        const fakeArtifacts = {
          deleteArtifact: () =>
            Effect.sync(() => {
              artifactTrashed = true;
              return { deleted: artId };
            }),
          restoreArtifact: () =>
            Effect.sync(() => {
              artifactTrashed = false;
              return { id: artId } as OpenArtifactSummary;
            }),
        } as unknown as OpenArtifact["Service"];

        const handlers = makeSpaceWsHandlers({
          projectDb: fakeProjectDb,
          apps: fakeApps,
          artifacts: fakeArtifacts,
          spaceFolders,
          currentSessionId: "session-test",
        });

        // 1. Base table rename keeps the exact same stable table_id membership automatically.
        const tableKey = formatBaseSpaceFolderItemKey(projectId, stableTableId);
        const renamed = yield* handlers[WS_METHODS.projectDbRenameTable]({
          projectId,
          from: "expenses",
          to: "ledger",
        });
        expect(renamed).toEqual({ name: "ledger" });
        expect(
          (yield* spaceFolders.list()).memberships.find(
            (m) => m.kind === "base" && m.itemKey === tableKey,
          )?.folderId,
        ).toBe(folder.id);

        // 2. Soft-trash and Undo on Base table preserves stable table_id membership.
        const trashedBase = yield* handlers[WS_METHODS.projectDbTrashTable]({
          projectId,
          name: "ledger",
        });
        expect(trashedBase.trashId).toBe("trash-ledger");
        expect(
          (yield* spaceFolders.list()).memberships.find(
            (m) => m.kind === "base" && m.itemKey === tableKey,
          )?.folderId,
        ).toBe(folder.id);

        yield* handlers[WS_METHODS.projectDbRestoreTable]({
          projectId,
          trashId: trashedBase.trashId,
        });
        expect(
          (yield* spaceFolders.list()).memberships.find(
            (m) => m.kind === "base" && m.itemKey === tableKey,
          )?.folderId,
        ).toBe(folder.id);

        // 3. Soft-trash and Undo on Open Artifact preserves folder membership.
        yield* handlers[WS_METHODS.openArtifactsDelete]({ id: artId });
        expect(artifactTrashed).toBe(true);
        expect(
          (yield* spaceFolders.list()).memberships.find(
            (m) => m.kind === "artifact" && m.itemKey === artId,
          )?.folderId,
        ).toBe(folder.id);

        yield* handlers[WS_METHODS.openArtifactsRestore]({ id: artId });
        expect(artifactTrashed).toBe(false);
        expect(
          (yield* spaceFolders.list()).memberships.find(
            (m) => m.kind === "artifact" && m.itemKey === artId,
          )?.folderId,
        ).toBe(folder.id);

        // 4. Artifact ownership/project reconciliation preserves same-project membership and clears mismatched folders (F11).
        expect(yield* spaceFolders.reconcileArtifactProject({ artifactId: artId, projectId })).toBe(
          false,
        );
        expect(
          yield* spaceFolders.reconcileArtifactProject({
            artifactId: personalArtId,
            projectId,
          }),
        ).toBe(true);
        expect(
          yield* spaceFolders.reconcileArtifactProject({
            artifactId: artId,
            projectId: otherProjectId,
          }),
        ).toBe(true);
        expect(
          (yield* spaceFolders.list()).memberships.filter((m) => m.kind === "artifact"),
        ).toEqual([]);

        expect(registryNotifications.length).toBeGreaterThanOrEqual(3);
      }).pipe(Effect.provide(makeTestLayer(catalog, baseTables)));
    },
  );

  it.effect(
    "publishes live PubSub change events across folder, membership, and folder default DS mutations",
    () => {
      const projectId = ProjectId.make("proj-events");
      const dsId = OpenArtifactId.make("art_dsevents0001");
      const artId = OpenArtifactId.make("art_itemev000001");
      const catalog = new Map<string, SpaceDesignSystemInfo>([
        [dsId, makeArtifactInfo(dsId, "Events Kit", { projectId })],
        [artId, makeArtifactInfo(artId, "Event Doc", { type: "docs", projectId })],
      ]);

      return Effect.scoped(
        Effect.gen(function* () {
          const service = yield* SpaceFolderService;
          const queue = yield* Queue.unbounded<SpaceFolderChanged>();
          const initialReceived = yield* Deferred.make<void>();

          yield* service.subscribe().pipe(
            Stream.runForEach((event) =>
              Effect.gen(function* () {
                yield* Queue.offer(queue, event);
                yield* Deferred.succeed(initialReceived, undefined);
              }),
            ),
            Effect.forkScoped,
          );

          yield* Deferred.await(initialReceived);
          const initial = yield* Queue.take(queue);
          expect(initial.reason).toBe("folders");

          const folder = yield* service.createFolder({ projectId, name: "Live Folder" });
          const onCreate = yield* Queue.take(queue);
          expect(onCreate).toMatchObject({ reason: "folders", folderId: folder.id });

          yield* service.moveItems({
            folderId: folder.id,
            items: [{ kind: "artifact", artifactId: artId }],
          });
          const onMove = yield* Queue.take(queue);
          expect(onMove).toMatchObject({ reason: "memberships", folderId: folder.id });

          // Changing only defaultDesignSystemId emits "default_design_system".
          yield* service.updateFolder({ id: folder.id, defaultDesignSystemId: dsId });
          const onFolderDefault = yield* Queue.take(queue);
          expect(onFolderDefault).toMatchObject({
            reason: "default_design_system",
            folderId: folder.id,
          });

          yield* service.deleteFolder({ id: folder.id });
          const onDelete = yield* Queue.take(queue);
          expect(onDelete).toMatchObject({ reason: "folders", folderId: folder.id });
        }),
      ).pipe(Effect.provide(makeTestLayer(catalog)));
    },
  );

  it("enforces read vs operate RPC authorization scopes for all 7 spaceFolders methods", () => {
    for (const readMethod of [
      WS_METHODS.spaceFoldersList,
      WS_METHODS.spaceFoldersResolveDefaultDesignSystem,
      WS_METHODS.spaceFoldersSubscribe,
    ]) {
      expect(requiredScopeForRpcMethod(readMethod)).toBe(AuthOrchestrationReadScope);
    }
    for (const writeMethod of [
      WS_METHODS.spaceFoldersCreate,
      WS_METHODS.spaceFoldersUpdate,
      WS_METHODS.spaceFoldersDelete,
      WS_METHODS.spaceFoldersMoveItems,
    ]) {
      expect(requiredScopeForRpcMethod(writeMethod)).toBe(AuthOrchestrationOperateScope);
    }
  });

  it.effect(
    "serializes multi-item artifact move validation with concurrent project transfer reconciliation",
    () => {
      const projA = ProjectId.make("proj-race-a");
      const projB = ProjectId.make("proj-race-b");
      const art1 = OpenArtifactId.make("art_raceitem0001");
      const art2 = OpenArtifactId.make("art_raceitem0002");
      const catalog = new Map<string, SpaceDesignSystemInfo>([
        [art1, makeArtifactInfo(art1, "Transferring Doc", { type: "docs", projectId: projA })],
        [art2, makeArtifactInfo(art2, "Staying Doc", { type: "docs", projectId: projA })],
      ]);

      return Effect.gen(function* () {
        const service = yield* SpaceFolderService;
        const folderA = yield* service.createFolder({ projectId: projA, name: "Project A Docs" });

        const art1Validated = yield* Deferred.make<void>();
        const releaseArt2Lookup = yield* Deferred.make<void>();

        yield* service.registerDesignSystemLookup((id) =>
          Effect.gen(function* () {
            if (id === art2) {
              yield* Deferred.succeed(art1Validated, undefined);
              yield* Deferred.await(releaseArt2Lookup);
            }
            return catalog.get(id) ?? null;
          }),
        );

        const moveFiber = yield* Effect.forkChild(
          service.moveItems({
            folderId: folderA.id,
            items: [
              { kind: "artifact", artifactId: art1 },
              { kind: "artifact", artifactId: art2 },
            ],
          }),
        );

        // Wait until art1 has been validated as projA and moveItems is mid-batch before writing.
        yield* Deferred.await(art1Validated);

        // Simulate the owning thread transferring art1 to projB and firing reconciliation.
        catalog.set(
          art1,
          makeArtifactInfo(art1, "Transferring Doc", { type: "docs", projectId: projB }),
        );
        const reconcileFiber = yield* Effect.forkChild(
          Effect.gen(function* () {
            const snapshot = yield* service.list();
            if (!snapshot.memberships.some((m) => m.kind === "artifact" && m.itemKey === art1)) {
              return false;
            }
            return yield* service.reconcileArtifactProject({
              artifactId: art1,
              projectId: projB,
            });
          }),
        );

        // Give the forked reconciliation fiber a scheduling turn before unblocking art2 validation.
        yield* Effect.yieldNow;
        yield* Deferred.succeed(releaseArt2Lookup, undefined);

        const [moveResult, reconciled] = yield* Effect.all([
          Fiber.join(moveFiber),
          Fiber.join(reconcileFiber),
        ]);
        expect(moveResult.movedCount).toBe(2);
        expect(reconciled).toBe(true);

        const finalSnapshot = yield* service.list();
        expect(finalSnapshot.memberships.find((m) => m.itemKey === art1)).toBeUndefined();
        expect(finalSnapshot.memberships.find((m) => m.itemKey === art2)?.folderId).toBe(
          folderA.id,
        );
      }).pipe(Effect.provide(makeTestLayer(catalog)));
    },
  );
});
