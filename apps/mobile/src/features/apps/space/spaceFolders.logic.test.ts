/**
 * [INPUT]: Multi-environment Space folder snapshots, Space items, projects, locations, and filter states.
 * [OUTPUT]: Unit tests covering folder indexing, full Project rows, drill-down filtering, Design System inheritance, Move tree cycle guards, and Option-A delete planning.
 * [POS]: Guards core pure domain logic for mobile Space Folders and Design System selection.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId, type IsoDateTime } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  OpenArtifactId,
  SPACE_FOLDER_DESCRIPTION_MAX_LENGTH,
  SPACE_FOLDER_NAME_MAX_LENGTH,
  SpaceFolderId,
  formatBaseSpaceFolderItemKey,
  type AppSummary,
  type SpaceFolderSummary,
} from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";

import {
  buildFolderDeletePlan,
  buildMobileSpaceFoldersIndex,
  buildMoveFolderTree,
  countFolderContents,
  filterSpaceItemsForLocation,
  getBackLocation,
  getCompatibleDesignSystems,
  isFolderDescendantOrSelf,
  isValidSpaceFolderDescription,
  isValidSpaceFolderName,
  listChildFoldersForLocation,
  mapSpaceFolderSummary,
  mergeInlineCreatedFolders,
  moveTargetCurrentParentId,
  moveTargetFromSpaceItem,
  resolveEffectiveSpaceLocation,
  resolveFolderDefaultDesignSystem,
  resolveHomeCreationProjectKey,
  resolveSpaceCreationProject,
  resolveSpaceCreationTarget,
  resolveMoveSheetCatalogStatus,
  spaceFolderKey,
  toSpaceFolderItemRef,
} from "./spaceFolders.logic";
import {
  ALL_PROJECTS_KEY,
  DEFAULT_SPACE_FILTER_STATE,
  PERSONAL_PROJECT_KEY,
  spaceArtifactItemKey,
  spaceBaseItemKey,
  spaceProjectKey,
} from "./spaceScreen.logic";
import type { SpaceArtifactItem, SpaceBaseItem, SpaceItem, SpaceProjectOption } from "./spaceTypes";

const ENV_1 = EnvironmentId.make("env-1");
const ENV_2 = EnvironmentId.make("env-2");
const PROJ_WEB = ProjectId.make("proj-web");
const PROJ_OPS = ProjectId.make("proj-ops");

const FLD_WEB = SpaceFolderId.make("sfld_web00001");
const FLD_WEB_Q3 = SpaceFolderId.make("sfld_webq3002");
const FLD_WEB_Q3_DECKS = SpaceFolderId.make("sfld_webdecks");
const FLD_WEB_EMPTY = SpaceFolderId.make("sfld_webempty");
const FLD_OPS = SpaceFolderId.make("sfld_ops00001");
const FLD_PERSONAL = SpaceFolderId.make("sfld_pers0001");
const FLD_ENV2_PERSONAL = SpaceFolderId.make("sfld_pers0001");

const DS_WEB_BRAND_ID = OpenArtifactId.make("art_dswebbrand01");
const DS_WEB_MOBILE_ID = OpenArtifactId.make("art_dswebmobil02");
const DS_OPS_ID = OpenArtifactId.make("art_dsops0000003");
const DS_PERSONAL_ID = OpenArtifactId.make("art_dspersonal04");
const DS_ENV2_PERSONAL_ID = OpenArtifactId.make("art_dsenv2pers05");

const ISO = "2026-12-20T10:00:00.000Z" as IsoDateTime;

function makeFolderSummary(
  partial: Partial<SpaceFolderSummary> & Pick<SpaceFolderSummary, "id" | "projectId" | "name">,
): SpaceFolderSummary {
  return {
    description: null,
    parentId: null,
    defaultDesignSystemId: null,
    createdAt: ISO,
    updatedAt: ISO,
    ...partial,
  };
}

function makeArtifact(input: {
  readonly env?: EnvironmentId;
  readonly projectId?: ProjectId;
  readonly projectName?: string;
  readonly artifactId: string;
  readonly type: SpaceArtifactItem["artifactType"];
  readonly title: string;
  readonly updatedAt?: number;
  readonly pinned?: boolean;
}): SpaceArtifactItem {
  const env = input.env ?? ENV_1;
  return {
    key: spaceArtifactItemKey(env, input.artifactId),
    kind: "artifact",
    creationKind: input.type,
    environmentId: env,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    projectKey: input.projectId ? spaceProjectKey(env, input.projectId) : PERSONAL_PROJECT_KEY,
    projectName: input.projectName ?? "",
    artifactId: input.artifactId,
    artifactType: input.type,
    title: input.title,
    pinned: input.pinned ?? false,
    openedAt: input.updatedAt ?? 1_700_000_000_000,
    updatedAt: input.updatedAt ?? 1_700_000_000_000,
    createdAt: 1_699_000_000_000,
  };
}

function makeBase(input: {
  readonly env?: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly tableName: string;
}): SpaceBaseItem {
  const env = input.env ?? ENV_1;
  return {
    key: spaceBaseItemKey(env, input.projectId, input.tableName),
    kind: "base",
    creationKind: "base",
    environmentId: env,
    projectId: input.projectId,
    projectKey: spaceProjectKey(env, input.projectId),
    projectName: input.projectName,
    tableName: input.tableName,
    title: input.tableName,
    pinned: false,
    openedAt: 1_700_000_100_000,
    updatedAt: 1_700_000_100_000,
    createdAt: 1_699_000_000_000,
  };
}

const PROJECTS: readonly SpaceProjectOption[] = [
  {
    key: spaceProjectKey(ENV_1, PROJ_WEB),
    environmentId: ENV_1,
    projectId: PROJ_WEB,
    title: "bottega-web",
  },
  {
    key: spaceProjectKey(ENV_1, PROJ_OPS),
    environmentId: ENV_1,
    projectId: PROJ_OPS,
    title: "product-ops",
  },
];

const ITEMS: readonly SpaceItem[] = [
  makeArtifact({
    projectId: PROJ_WEB,
    projectName: "bottega-web",
    artifactId: DS_WEB_BRAND_ID,
    type: "design-system",
    title: "Marketing Brand DS",
    updatedAt: 1_700_000_500_000,
  }),
  makeArtifact({
    projectId: PROJ_WEB,
    projectName: "bottega-web",
    artifactId: DS_WEB_MOBILE_ID,
    type: "design-system",
    title: "Mobile Native DS",
    updatedAt: 1_700_000_400_000,
  }),
  makeArtifact({
    projectId: PROJ_WEB,
    projectName: "bottega-web",
    artifactId: "art_hero000001",
    type: "design",
    title: "Homepage Hero",
    updatedAt: 1_700_000_300_000,
  }),
  makeArtifact({
    projectId: PROJ_WEB,
    projectName: "bottega-web",
    artifactId: "art_pricing002",
    type: "design",
    title: "Pricing Concept",
    updatedAt: 1_700_000_250_000,
  }),
  makeArtifact({
    projectId: PROJ_WEB,
    projectName: "bottega-web",
    artifactId: "art_keynote003",
    type: "slides",
    title: "Q3 Keynote Deck",
    updatedAt: 1_700_000_200_000,
  }),
  makeBase({
    projectId: PROJ_WEB,
    projectName: "bottega-web",
    tableName: "Launch: Checklist",
  }),
  makeArtifact({
    projectId: PROJ_OPS,
    projectName: "product-ops",
    artifactId: DS_OPS_ID,
    type: "design-system",
    title: "Ops Dashboard DS",
  }),
  makeArtifact({
    artifactId: DS_PERSONAL_ID,
    type: "design-system",
    title: "Personal Pitch Kit",
  }),
  makeArtifact({
    env: ENV_2,
    artifactId: DS_ENV2_PERSONAL_ID,
    type: "design-system",
    title: "Remote Host Personal DS",
  }),
  makeArtifact({
    artifactId: "art_wb00000001",
    type: "whiteboard",
    title: "Annual Map",
  }),
];

const INDEX = buildMobileSpaceFoldersIndex([
  {
    environmentId: ENV_1,
    snapshot: {
      folders: [
        makeFolderSummary({
          id: FLD_WEB,
          projectId: PROJ_WEB,
          name: "Website Redesign",
          description: "Landing pages & decks",
          defaultDesignSystemId: DS_WEB_BRAND_ID,
        }),
        makeFolderSummary({
          id: FLD_WEB_Q3,
          projectId: PROJ_WEB,
          parentId: FLD_WEB,
          name: "Q3 Launch",
        }),
        makeFolderSummary({
          id: FLD_WEB_Q3_DECKS,
          projectId: PROJ_WEB,
          parentId: FLD_WEB_Q3,
          name: "Decks",
          defaultDesignSystemId: DS_WEB_MOBILE_ID,
        }),
        makeFolderSummary({
          id: FLD_WEB_EMPTY,
          projectId: PROJ_WEB,
          name: "Archive Ideas",
        }),
        makeFolderSummary({
          id: FLD_OPS,
          projectId: PROJ_OPS,
          name: "Weekly Reviews",
        }),
        makeFolderSummary({
          id: FLD_PERSONAL,
          projectId: null,
          name: "Personal Sketches",
        }),
      ],
      memberships: [
        { kind: "artifact", itemKey: DS_WEB_BRAND_ID, folderId: FLD_WEB, movedAt: ISO },
        { kind: "artifact", itemKey: "art_hero000001", folderId: FLD_WEB, movedAt: ISO },
        { kind: "artifact", itemKey: "art_keynote003", folderId: FLD_WEB_Q3, movedAt: ISO },
        {
          kind: "base",
          itemKey: formatBaseSpaceFolderItemKey(PROJ_WEB, "Launch: Checklist"),
          folderId: FLD_WEB_Q3,
          movedAt: ISO,
        },
        { kind: "artifact", itemKey: "art_wb00000001", folderId: FLD_PERSONAL, movedAt: ISO },
        // Orphan membership pointing to a missing folder should be dropped cleanly.
        {
          kind: "artifact",
          itemKey: "art_pricing002",
          folderId: SpaceFolderId.make("sfld_deleted99"),
          movedAt: ISO,
        },
      ],
    },
  },
  {
    environmentId: ENV_2,
    snapshot: {
      folders: [
        // Same folder ID on a second host must stay isolated by environmentId.
        makeFolderSummary({
          id: FLD_ENV2_PERSONAL,
          projectId: null,
          name: "Remote Sketches",
        }),
      ],
      memberships: [
        {
          kind: "artifact",
          itemKey: DS_ENV2_PERSONAL_ID,
          folderId: FLD_ENV2_PERSONAL,
          movedAt: ISO,
        },
      ],
    },
  },
]);

describe("spaceFolders.logic", () => {
  it("indexes multi-environment folders, decodes Base keys with colons, and drops orphan memberships", () => {
    expect(INDEX.folders).toHaveLength(7);
    expect(INDEX.foldersByKey.get(spaceFolderKey(ENV_1, FLD_PERSONAL))?.name).toBe(
      "Personal Sketches",
    );
    expect(INDEX.foldersByKey.get(spaceFolderKey(ENV_2, FLD_ENV2_PERSONAL))?.name).toBe(
      "Remote Sketches",
    );

    // Base membership key with colon decoded back to mobile SpaceBaseItem.key.
    expect(
      INDEX.folderKeyByItemKey.get(spaceBaseItemKey(ENV_1, PROJ_WEB, "Launch: Checklist")),
    ).toBe(spaceFolderKey(ENV_1, FLD_WEB_Q3));

    // Orphan membership ignored so Pricing Concept remains unfiled.
    expect(INDEX.folderKeyByItemKey.has(spaceArtifactItemKey(ENV_1, "art_pricing002"))).toBe(false);

    // Durable Base tableId memberships map onto live table names and survive table renames.
    const renamedIndex = buildMobileSpaceFoldersIndex(
      [
        {
          environmentId: ENV_1,
          snapshot: {
            folders: [
              makeFolderSummary({ id: FLD_WEB_Q3, projectId: PROJ_WEB, name: "Q3 Launch" }),
            ],
            memberships: [
              {
                kind: "base",
                itemKey: formatBaseSpaceFolderItemKey(PROJ_WEB, "tbl_launch_01"),
                folderId: FLD_WEB_Q3,
                movedAt: ISO,
              },
            ],
          },
        },
      ],
      [
        {
          environmentId: ENV_1,
          apps: [
            {
              projectId: PROJ_WEB,
              projectName: "Website",
              appId: BOTTEGA_BASE_APP_ID,
              name: "Base",
              description: "",
              icon: "database",
              pinned: false,
              builtIn: true,
              baseTables: [
                {
                  tableId: "tbl_launch_01",
                  name: "Release: Checklist v2",
                  description: "",
                  pinned: false,
                },
              ],
            } as unknown as AppSummary,
          ],
        },
      ],
    );
    expect(
      renamedIndex.folderKeyByItemKey.get(
        spaceBaseItemKey(ENV_1, PROJ_WEB, "Release: Checklist v2"),
      ),
    ).toBe(spaceFolderKey(ENV_1, FLD_WEB_Q3));
  });

  it("keeps chat and table creation on the chosen device even when only a different host has scratch", () => {
    const scratch = PROJECTS[1]!;
    const writable = new Map(PROJECTS.map((project) => [project.key, project]));
    const personal = [{ environmentId: ENV_1, projectId: scratch.projectId }];
    const home = {
      homeProjectKey: PERSONAL_PROJECT_KEY,
      writable,
      personalEnvironmentId: ENV_2,
    };
    const target = resolveSpaceCreationTarget({ kind: "home" }, null, home);
    expect(target).toEqual({ environmentId: ENV_2, projectId: null });
    const all = {
      kind: "project" as const,
      projectKey: scratch.key,
      projectGroup: "group:shared",
      ...personal[0]!,
    };
    const other = { environmentId: ENV_2, projectId: PROJ_WEB };
    expect(resolveSpaceCreationTarget(all, other, home)).toEqual(other);
    expect(resolveSpaceCreationTarget(all, null, home)).toBeUndefined();
    expect(resolveSpaceCreationProject(writable, personal, ENV_2, null)).toBeUndefined();
    expect(resolveSpaceCreationProject(writable, personal, ENV_1, null)?.key).toBe(scratch.key);
    expect(resolveSpaceCreationProject(writable, personal, ENV_1, PROJ_WEB)?.key).toBe(
      PROJECTS[0]!.key,
    );
  });

  it("does not show another device's personal folders or creations without a matching catalog", () => {
    const location = {
      kind: "project" as const,
      projectId: null,
      environmentId: EnvironmentId.make("env-offline"),
      projectKey: PERSONAL_PROJECT_KEY,
    };
    expect(listChildFoldersForLocation(location, INDEX.folders)).toEqual([]);
    expect(
      filterSpaceItemsForLocation({
        ...INDEX,
        location,
        items: ITEMS,
        filter: { ...DEFAULT_SPACE_FILTER_STATE, query: "Personal" },
      }),
    ).toEqual([]);
  });

  it("scopes personal folders and items to the selected device", () => {
    const location = {
      kind: "project" as const,
      projectId: null,
      environmentId: ENV_2,
      projectKey: PERSONAL_PROJECT_KEY,
    };
    const projectScope = new Set([`personal:${ENV_2}`]);
    expect(
      listChildFoldersForLocation(location, INDEX.folders, projectScope).map(
        (folder) => folder.environmentId,
      ),
    ).toEqual([ENV_2]);
    const visible = filterSpaceItemsForLocation({
      ...INDEX,
      location,
      projectScope,
      items: ITEMS,
      filter: { ...DEFAULT_SPACE_FILTER_STATE, query: "Personal" },
    });
    expect(visible.map((item) => item.title)).toEqual(["Remote Host Personal DS"]);
  });

  it("scopes items across Home, Project root (unfiled vs search), and Subfolder (direct vs descendants vs whole project)", () => {
    const webProjectLoc = {
      kind: "project" as const,
      projectKey: spaceProjectKey(ENV_1, PROJ_WEB),
      environmentId: ENV_1,
      projectId: PROJ_WEB,
    };
    const webFolderLoc = {
      kind: "folder" as const,
      environmentId: ENV_1,
      projectId: PROJ_WEB,
      projectKey: spaceProjectKey(ENV_1, PROJ_WEB),
      folderId: FLD_WEB,
    };

    // Project root without search: unfiled items only (Mobile Native DS + Pricing Concept).
    const projectUnfiled = filterSpaceItemsForLocation({
      items: ITEMS,
      location: webProjectLoc,
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
      filter: { ...DEFAULT_SPACE_FILTER_STATE, projectKey: spaceProjectKey(ENV_1, PROJ_OPS) },
    });
    expect(projectUnfiled.map((item) => item.title).sort()).toEqual([
      "Mobile Native DS",
      "Pricing Concept",
    ]);

    // Project root with search: searches filed + unfiled items inside the project.
    const projectSearch = filterSpaceItemsForLocation({
      items: ITEMS,
      location: webProjectLoc,
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
      filter: { ...DEFAULT_SPACE_FILTER_STATE, query: "keynote" },
    });
    expect(projectSearch.map((item) => item.title)).toEqual(["Q3 Keynote Deck"]);

    // Folder without search: direct items only (excludes Q3 Launch subfolder items).
    const folderDirect = filterSpaceItemsForLocation({
      items: ITEMS,
      location: webFolderLoc,
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
      filter: DEFAULT_SPACE_FILTER_STATE,
    });
    expect(folderDirect.map((item) => item.title).sort()).toEqual([
      "Homepage Hero",
      "Marketing Brand DS",
    ]);

    // Folder with search (default scope): searches folder + descendants, excludes unfiled project items.
    const folderSearchSubtree = filterSpaceItemsForLocation({
      items: ITEMS,
      location: webFolderLoc,
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
      filter: { ...DEFAULT_SPACE_FILTER_STATE, query: "checklist" },
      searchWholeProject: false,
    });
    expect(folderSearchSubtree.map((item) => item.title)).toEqual(["Launch: Checklist"]);

    const folderSearchMissesUnfiled = filterSpaceItemsForLocation({
      items: ITEMS,
      location: webFolderLoc,
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
      filter: { ...DEFAULT_SPACE_FILTER_STATE, query: "pricing" },
      searchWholeProject: false,
    });
    expect(folderSearchMissesUnfiled).toEqual([]);

    // Folder with search + searchWholeProject = true: finds unfiled items in the same project.
    const folderSearchWholeProject = filterSpaceItemsForLocation({
      items: ITEMS,
      location: webFolderLoc,
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
      filter: { ...DEFAULT_SPACE_FILTER_STATE, query: "pricing" },
      searchWholeProject: true,
    });
    expect(folderSearchWholeProject.map((item) => item.title)).toEqual(["Pricing Concept"]);

    // Searching by folder name matches items inside that folder.
    const homeFolderNameSearch = filterSpaceItemsForLocation({
      items: ITEMS,
      location: { kind: "home" },
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
      filter: { ...DEFAULT_SPACE_FILTER_STATE, query: "Q3 Launch" },
    });
    expect(homeFolderNameSearch.map((item) => item.title).sort()).toEqual([
      "Launch: Checklist",
      "Q3 Keynote Deck",
    ]);
  });

  it("filters compatible Design Systems per host/project and resolves direct vs inherited folder defaults", () => {
    // bottega-web on ENV_1 gets its 2 own DSs first, then ENV_1 Personal Pitch Kit; excludes Ops DS and ENV_2 DS.
    const webCompatible = getCompatibleDesignSystems({
      items: ITEMS,
      environmentId: ENV_1,
      projectId: PROJ_WEB,
    });
    expect(webCompatible.map((ds) => ds.title)).toEqual([
      "Marketing Brand DS",
      "Mobile Native DS",
      "Personal Pitch Kit",
    ]);

    // Personal drafts on ENV_1 only sees ENV_1 personal DS.
    const personalCompatible = getCompatibleDesignSystems({
      items: ITEMS,
      environmentId: ENV_1,
      projectId: null,
    });
    expect(personalCompatible.map((ds) => ds.title)).toEqual(["Personal Pitch Kit"]);

    // Direct folder default.
    const direct = resolveFolderDefaultDesignSystem({
      folderKey: spaceFolderKey(ENV_1, FLD_WEB),
      foldersByKey: INDEX.foldersByKey,
      items: ITEMS,
    });
    expect(direct?.source).toBe("folder");
    expect(direct?.designSystem.artifactId).toBe(DS_WEB_BRAND_ID);
    expect(direct?.sourceFolder.id).toBe(FLD_WEB);

    // Inherited from parent folder.
    const inherited = resolveFolderDefaultDesignSystem({
      folderKey: spaceFolderKey(ENV_1, FLD_WEB_Q3),
      foldersByKey: INDEX.foldersByKey,
      items: ITEMS,
    });
    expect(inherited?.source).toBe("inherited");
    expect(inherited?.designSystem.artifactId).toBe(DS_WEB_BRAND_ID);
    expect(inherited?.sourceFolder.id).toBe(FLD_WEB);

    // Nested child overriding ancestor default.
    const overridden = resolveFolderDefaultDesignSystem({
      folderKey: spaceFolderKey(ENV_1, FLD_WEB_Q3_DECKS),
      foldersByKey: INDEX.foldersByKey,
      items: ITEMS,
    });
    expect(overridden?.source).toBe("folder");
    expect(overridden?.designSystem.artifactId).toBe(DS_WEB_MOBILE_ID);

    // Folder with no default on itself or ancestors resolves to null.
    const none = resolveFolderDefaultDesignSystem({
      folderKey: spaceFolderKey(ENV_1, FLD_WEB_EMPTY),
      foldersByKey: INDEX.foldersByKey,
      items: ITEMS,
    });
    expect(none).toBeNull();
  });

  it("builds project-scoped Move to Folder trees and disables self and descendants to prevent cycles", () => {
    const movingWebFolder = buildMoveFolderTree({
      environmentId: ENV_1,
      projectId: PROJ_WEB,
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      currentParentId: null,
      movingFolderId: FLD_WEB,
    });

    expect(
      movingWebFolder.map((entry) => ({
        name: entry.folder.name,
        depth: entry.depth,
        disabled: entry.disabled,
      })),
    ).toEqual([
      { name: "Website Redesign", depth: 0, disabled: true },
      { name: "Q3 Launch", depth: 1, disabled: true },
      { name: "Decks", depth: 2, disabled: true },
      { name: "Archive Ideas", depth: 0, disabled: false },
    ]);

    // Filter query narrows tree cleanly while keeping project isolation.
    const filtered = buildMoveFolderTree({
      environmentId: ENV_1,
      projectId: PROJ_WEB,
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      currentParentId: FLD_WEB,
      filterQuery: "launch",
    });
    expect(filtered.map((entry) => entry.folder.name)).toEqual(["Q3 Launch"]);

    // Personal move tree on ENV_2 only shows ENV_2 personal folders.
    const env2Personal = buildMoveFolderTree({
      environmentId: ENV_2,
      projectId: null,
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      currentParentId: FLD_ENV2_PERSONAL,
    });
    expect(
      env2Personal.map((entry) => ({ name: entry.folder.name, cur: entry.isCurrent })),
    ).toEqual([{ name: "Remote Sketches", cur: true }]);

    expect(
      isFolderDescendantOrSelf(
        spaceFolderKey(ENV_1, FLD_WEB_Q3_DECKS),
        spaceFolderKey(ENV_1, FLD_WEB),
        INDEX.foldersByKey,
      ),
    ).toBe(true);
    expect(
      isFolderDescendantOrSelf(
        spaceFolderKey(ENV_1, FLD_WEB_EMPTY),
        spaceFolderKey(ENV_1, FLD_WEB),
        INDEX.foldersByKey,
      ),
    ).toBe(false);
  });

  it("plans non-destructive Option A folder deletes and drill-down back navigation accurately", () => {
    const webFolder = INDEX.foldersByKey.get(spaceFolderKey(ENV_1, FLD_WEB))!;
    const q3Folder = INDEX.foldersByKey.get(spaceFolderKey(ENV_1, FLD_WEB_Q3))!;
    const emptyFolder = INDEX.foldersByKey.get(spaceFolderKey(ENV_1, FLD_WEB_EMPTY))!;

    const counts = countFolderContents({
      folder: webFolder,
      folders: INDEX.folders,
      items: ITEMS,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
    });
    expect(counts).toEqual({
      directItemCount: 2,
      directSubfolderCount: 1,
      recursiveItemCount: 4,
    });

    const topPlan = buildFolderDeletePlan({
      folder: webFolder,
      folders: INDEX.folders,
      items: ITEMS,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
    });
    expect(topPlan).toEqual({
      isEmpty: false,
      directItemCount: 2,
      directSubfolderCount: 1,
      targetParentFolder: null,
    });

    const nestedPlan = buildFolderDeletePlan({
      folder: q3Folder,
      folders: INDEX.folders,
      items: ITEMS,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
    });
    expect(nestedPlan.isEmpty).toBe(false);
    expect(nestedPlan.targetParentFolder?.id).toBe(FLD_WEB);

    const emptyPlan = buildFolderDeletePlan({
      folder: emptyFolder,
      folders: INDEX.folders,
      items: ITEMS,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
    });
    expect(emptyPlan.isEmpty).toBe(true);

    // Trashed/missing items preserved in folderKeyByItemKey for Undo must not inflate folder counts or delete plans.
    const itemsWithoutQ3Contents = ITEMS.filter(
      (item) =>
        !(item.kind === "artifact" && item.artifactId === "art_keynote003") &&
        !(item.kind === "base" && item.tableName === "Launch: Checklist"),
    );
    expect(
      countFolderContents({
        folder: webFolder,
        folders: INDEX.folders,
        items: itemsWithoutQ3Contents,
        folderKeyByItemKey: INDEX.folderKeyByItemKey,
      }),
    ).toEqual({
      directItemCount: 2,
      directSubfolderCount: 1,
      recursiveItemCount: 2,
    });
    const q3AfterTrashPlan = buildFolderDeletePlan({
      folder: q3Folder,
      folders: INDEX.folders,
      items: itemsWithoutQ3Contents,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
    });
    expect(q3AfterTrashPlan.directItemCount).toBe(0);
    expect(q3AfterTrashPlan.directSubfolderCount).toBe(1);
    expect(q3AfterTrashPlan.isEmpty).toBe(false);

    const personalFolder = INDEX.foldersByKey.get(spaceFolderKey(ENV_1, FLD_PERSONAL))!;
    const itemsWithoutPersonalWb = ITEMS.filter(
      (item) => !(item.kind === "artifact" && item.artifactId === "art_wb00000001"),
    );
    const personalAfterTrashPlan = buildFolderDeletePlan({
      folder: personalFolder,
      folders: INDEX.folders,
      items: itemsWithoutPersonalWb,
      foldersByKey: INDEX.foldersByKey,
      folderKeyByItemKey: INDEX.folderKeyByItemKey,
    });
    expect(personalAfterTrashPlan.directItemCount).toBe(0);
    expect(personalAfterTrashPlan.isEmpty).toBe(true);

    // Back navigation from deeply nested subfolder -> parent -> project -> home.
    const decksLoc = {
      kind: "folder" as const,
      environmentId: ENV_1,
      projectId: PROJ_WEB,
      projectKey: spaceProjectKey(ENV_1, PROJ_WEB),
      folderId: FLD_WEB_Q3_DECKS,
    };
    expect(getBackLocation(decksLoc, INDEX.foldersByKey)).toMatchObject({
      kind: "folder",
      folderId: FLD_WEB_Q3,
    });
    expect(
      getBackLocation(
        {
          kind: "folder",
          projectGroup: "group:web",
          environmentId: ENV_1,
          projectId: PROJ_WEB,
          projectKey: spaceProjectKey(ENV_1, PROJ_WEB),
          folderId: FLD_WEB,
        },
        INDEX.foldersByKey,
      ),
    ).toMatchObject({ kind: "project", projectId: PROJ_WEB, projectGroup: "group:web" });

    // Stale deleted folder falls back gracefully to its project root.
    expect(
      resolveEffectiveSpaceLocation(
        {
          kind: "folder",
          environmentId: ENV_1,
          projectId: PROJ_WEB,
          projectKey: spaceProjectKey(ENV_1, PROJ_WEB),
          folderId: SpaceFolderId.make("sfld_removed99"),
        },
        INDEX.foldersByKey,
      ),
    ).toMatchObject({ kind: "project", projectId: PROJ_WEB });

    expect(
      listChildFoldersForLocation(
        {
          kind: "project",
          projectKey: spaceProjectKey(ENV_1, PROJ_WEB),
          environmentId: ENV_1,
          projectId: PROJ_WEB,
        },
        INDEX.folders,
      ).map((f) => f.name),
    ).toEqual(["Website Redesign", "Archive Ideas"]);
  });

  it("validates folder input bounds, resolves Home creation project defaults, and maps move refs", () => {
    expect(isValidSpaceFolderName("Website Redesign")).toBe(true);
    expect(isValidSpaceFolderName("   ")).toBe(false);
    expect(isValidSpaceFolderName("a".repeat(SPACE_FOLDER_NAME_MAX_LENGTH + 1))).toBe(false);
    expect(isValidSpaceFolderDescription("a".repeat(SPACE_FOLDER_DESCRIPTION_MAX_LENGTH))).toBe(
      true,
    );
    expect(isValidSpaceFolderDescription("a".repeat(SPACE_FOLDER_DESCRIPTION_MAX_LENGTH + 1))).toBe(
      false,
    );

    expect(
      resolveHomeCreationProjectKey({
        lastUsedProjectKey: PERSONAL_PROJECT_KEY,
        filterProjectKey: spaceProjectKey(ENV_1, PROJ_WEB),
        projects: PROJECTS,
        operableEnvironmentIds: new Set([ENV_1]),
      }),
    ).toBe(PERSONAL_PROJECT_KEY);

    expect(
      resolveHomeCreationProjectKey({
        lastUsedProjectKey: "stale:missing",
        filterProjectKey: spaceProjectKey(ENV_1, PROJ_OPS),
        projects: PROJECTS,
        operableEnvironmentIds: new Set([ENV_1]),
      }),
    ).toBe(spaceProjectKey(ENV_1, PROJ_OPS));

    // Read-only last-used or filtered project is skipped in favor of a writable project.
    const remoteProjectId = ProjectId.make("proj-remote");
    const remoteProjectKey = spaceProjectKey(ENV_2, remoteProjectId);
    const multiHostProjects: readonly SpaceProjectOption[] = [
      ...PROJECTS,
      {
        key: remoteProjectKey,
        environmentId: ENV_2,
        projectId: remoteProjectId,
        title: "remote-studio",
      },
    ];
    expect(
      resolveHomeCreationProjectKey({
        lastUsedProjectKey: remoteProjectKey,
        filterProjectKey: remoteProjectKey,
        projects: multiHostProjects,
        operableEnvironmentIds: new Set([ENV_1]),
      }),
    ).toBe(spaceProjectKey(ENV_1, PROJ_WEB));

    expect(
      resolveHomeCreationProjectKey({
        lastUsedProjectKey: PERSONAL_PROJECT_KEY,
        filterProjectKey: ALL_PROJECTS_KEY,
        projects: PROJECTS,
        operableEnvironmentIds: new Set([ENV_1]),
        allowPersonal: false,
      }),
    ).toBe(spaceProjectKey(ENV_1, PROJ_WEB));

    const baseItem = ITEMS.find((item) => item.kind === "base")!;
    const artItem = ITEMS.find(
      (item) => item.kind === "artifact" && item.artifactId === "art_hero000001",
    )!;
    expect(toSpaceFolderItemRef(baseItem)).toEqual({
      kind: "base",
      projectId: PROJ_WEB,
      tableName: "Launch: Checklist",
    });
    expect(toSpaceFolderItemRef(artItem)).toEqual({
      kind: "artifact",
      artifactId: OpenArtifactId.make("art_hero000001"),
    });
    expect(
      moveTargetCurrentParentId(
        moveTargetFromSpaceItem(baseItem),
        INDEX.foldersByKey,
        INDEX.folderKeyByItemKey,
      ),
    ).toBe(FLD_WEB_Q3);
  });

  it("merges optimistically created inline folders and distinguishes failed vs cached Move sheet catalogs", () => {
    const inlineId = SpaceFolderId.make("sfld_inline01");
    const inlineFolder = mapSpaceFolderSummary(
      ENV_1,
      makeFolderSummary({
        id: inlineId,
        projectId: PROJ_WEB,
        parentId: FLD_WEB,
        name: "Brand Assets",
      }),
    );

    // Before server refresh completes, merged catalog exposes the newly created folder for tree rendering and toast labels.
    const merged = mergeInlineCreatedFolders({
      folders: INDEX.folders,
      foldersByKey: INDEX.foldersByKey,
      createdInlineFolders: [inlineFolder],
    });
    expect(merged.foldersByKey.get(spaceFolderKey(ENV_1, inlineId))?.name).toBe("Brand Assets");
    const treeWithInline = buildMoveFolderTree({
      environmentId: ENV_1,
      projectId: PROJ_WEB,
      folders: merged.folders,
      foldersByKey: merged.foldersByKey,
      currentParentId: null,
    });
    expect(treeWithInline.some((entry) => entry.folder.id === inlineId && entry.depth === 1)).toBe(
      true,
    );

    // Once the server snapshot catches up with the same folder key, merging does not duplicate it.
    const deduped = mergeInlineCreatedFolders({
      folders: merged.folders,
      foldersByKey: merged.foldersByKey,
      createdInlineFolders: [inlineFolder],
    });
    expect(deduped.folders.filter((folder) => folder.id === inlineId)).toHaveLength(1);

    // Failed environment without a cached snapshot reports "failed" even while another host is loading,
    // an environment with no snapshot and no status also reports "failed", and cached snapshots stay "ready".
    expect(
      resolveMoveSheetCatalogStatus({
        environmentId: ENV_1,
        byEnvironment: new Map(),
        pendingEnvironmentIds: new Set([ENV_2]),
        failedEnvironmentIds: new Set([ENV_1]),
      }),
    ).toBe("failed");
    expect(
      resolveMoveSheetCatalogStatus({
        environmentId: ENV_2,
        byEnvironment: new Map(),
        pendingEnvironmentIds: new Set([ENV_2]),
        failedEnvironmentIds: new Set([ENV_1]),
      }),
    ).toBe("loading");
    expect(
      resolveMoveSheetCatalogStatus({
        environmentId: EnvironmentId.make("env-unknown"),
        byEnvironment: new Map(),
        pendingEnvironmentIds: new Set([ENV_2]),
        failedEnvironmentIds: new Set([ENV_1]),
      }),
    ).toBe("failed");
    expect(
      resolveMoveSheetCatalogStatus({
        environmentId: ENV_1,
        byEnvironment: new Map([[ENV_1, { folders: [], memberships: [] }]]),
        pendingEnvironmentIds: new Set(),
        failedEnvironmentIds: new Set([ENV_1]),
      }),
    ).toBe("ready");
  });
});
