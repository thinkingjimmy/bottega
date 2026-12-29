/**
 * [INPUT]: Synthetic multi-environment Space folders, memberships, projects, and Space items.
 * [OUTPUT]: Unit tests for folder indexing, cycle safety, recursive counts, Design System inheritance, project roots, location-scoped filtering, and creation payloads.
 * [POS]: Unit test coverage for Web & Desktop Space folders pure logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  buildSpaceProjects,
  resolveSpaceProjectView,
  spaceDeviceLabels,
  spaceProjectScope,
} from "./spaceProjectCatalog";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  BOTTEGA_BASE_APP_ID,
  OpenArtifactId,
  SpaceFolderId,
  formatBaseSpaceFolderItemKey,
  type AppSummary,
  type SpaceFolderSummary,
} from "@t3tools/contracts/bottega";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { expect, it } from "vite-plus/test";
import { DEFAULT_SPACE_FILTERS, spaceProjectFilterKey, type SpaceItem } from "./spaceFeed.logic";
import {
  buildFlatProjectFolderTree,
  buildSpaceFolderIndex,
  classifySpaceFolderQueryResult,
  countFolderDirectContents,
  countFolderItemsRecursive,
  filterSpaceItemsForLocation,
  getChildFolders,
  getCompatibleDesignSystems,
  getDescendantFolderIds,
  getFolderAncestorChain,
  getFolderForItem,
  isFolderSelfOrDescendant,
  resolveCreateItemDesignPayload,
  resolveFolderDefaultDesignSystem,
} from "./spaceFolders.logic";

const env1 = EnvironmentId.make("env-local");
const env2 = EnvironmentId.make("env-remote");
const projWeb = ProjectId.make("proj-web");
const projOps = ProjectId.make("proj-ops");
const projEmpty = ProjectId.make("proj-empty");

const fWeb = SpaceFolderId.make("sfld_web00001");
const fQ3 = SpaceFolderId.make("sfld_q3000002");
const fDeep = SpaceFolderId.make("sfld_deep0003");
const fOther = SpaceFolderId.make("sfld_other004");
const fPersonal = SpaceFolderId.make("sfld_pers0005");

const dsBrand = OpenArtifactId.make("art_dsbrand00001");
const dsMobile = OpenArtifactId.make("art_dsmobile0002");
const dsPersonal = OpenArtifactId.make("art_dspers000003");
const dsOps = OpenArtifactId.make("art_dsops0000004");
const artHero = OpenArtifactId.make("art_hero00000005");
const artKeynote = OpenArtifactId.make("art_keynote00006");
const artPricing = OpenArtifactId.make("art_pricing00007");
const artSketch = OpenArtifactId.make("art_sketch000008");

const NOW = Date.parse("2026-12-21T12:00:00.000Z");

const baseApp: AppSummary = {
  projectId: projWeb,
  projectName: "bottega-web",
  appId: BOTTEGA_BASE_APP_ID,
  name: "Base",
  description: "",
  icon: "table-2",
  pinned: false,
  builtIn: true,
};

function makeFolder(
  id: SpaceFolderId,
  overrides: Partial<SpaceFolderSummary> = {},
): SpaceFolderSummary {
  return {
    id,
    projectId: projWeb,
    name: "Folder",
    description: null,
    parentId: null,
    defaultDesignSystemId: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
    ...overrides,
  };
}

const sampleItems: ReadonlyArray<SpaceItem> = [
  {
    kind: "artifact",
    id: `artifact:${env1}:${dsBrand}`,
    environmentId: env1,
    artifactId: dsBrand,
    type: "design-system",
    title: "Marketing Brand DS",
    projectId: projWeb,
    projectName: "bottega-web",
    projectKey: spaceProjectFilterKey(env1, projWeb),
    threadId: null,
    pinned: true,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-20T12:00:00.000Z",
    openedAt: "2026-12-21T11:50:00.000Z",
    thumbnailUrl: null,
  },
  {
    kind: "artifact",
    id: `artifact:${env1}:${dsMobile}`,
    environmentId: env1,
    artifactId: dsMobile,
    type: "design-system",
    title: "Mobile Native DS",
    projectId: projWeb,
    projectName: "bottega-web",
    projectKey: spaceProjectFilterKey(env1, projWeb),
    threadId: null,
    pinned: false,
    createdAt: "2026-12-02T10:00:00.000Z",
    updatedAt: "2026-12-19T12:00:00.000Z",
    openedAt: "2026-12-21T10:00:00.000Z",
    thumbnailUrl: null,
  },
  {
    kind: "artifact",
    id: `artifact:${env1}:${dsPersonal}`,
    environmentId: env1,
    artifactId: dsPersonal,
    type: "design-system",
    title: "Personal Pitch Kit",
    projectId: null,
    projectName: null,
    projectKey: "personal",
    threadId: null,
    pinned: false,
    createdAt: "2026-12-03T10:00:00.000Z",
    updatedAt: "2026-12-21T09:00:00.000Z",
    openedAt: "2026-12-21T09:00:00.000Z",
    thumbnailUrl: null,
  },
  {
    kind: "artifact",
    id: `artifact:${env1}:${dsOps}`,
    environmentId: env1,
    artifactId: dsOps,
    type: "design-system",
    title: "Ops Internal DS",
    projectId: projOps,
    projectName: "product-ops",
    projectKey: spaceProjectFilterKey(env1, projOps),
    threadId: null,
    pinned: false,
    createdAt: "2026-12-03T10:00:00.000Z",
    updatedAt: "2026-12-21T08:00:00.000Z",
    openedAt: null,
    thumbnailUrl: null,
  },
  {
    kind: "artifact",
    id: `artifact:${env1}:${artHero}`,
    environmentId: env1,
    artifactId: artHero,
    type: "design",
    title: "Homepage Hero",
    projectId: projWeb,
    projectName: "bottega-web",
    projectKey: spaceProjectFilterKey(env1, projWeb),
    threadId: null,
    pinned: true,
    createdAt: "2026-12-05T10:00:00.000Z",
    updatedAt: "2026-12-21T11:00:00.000Z",
    openedAt: "2026-12-21T11:00:00.000Z",
    thumbnailUrl: null,
  },
  {
    kind: "artifact",
    id: `artifact:${env1}:${artKeynote}`,
    environmentId: env1,
    artifactId: artKeynote,
    type: "slides",
    title: "Q3 Keynote Deck",
    projectId: projWeb,
    projectName: "bottega-web",
    projectKey: spaceProjectFilterKey(env1, projWeb),
    threadId: null,
    pinned: false,
    createdAt: "2026-12-06T10:00:00.000Z",
    updatedAt: "2026-12-20T10:00:00.000Z",
    openedAt: "2026-12-20T10:00:00.000Z",
    thumbnailUrl: null,
  },
  {
    kind: "artifact",
    id: `artifact:${env1}:${artPricing}`,
    environmentId: env1,
    artifactId: artPricing,
    type: "design",
    title: "Pricing Page Concept",
    projectId: projWeb,
    projectName: "bottega-web",
    projectKey: spaceProjectFilterKey(env1, projWeb),
    threadId: null,
    pinned: false,
    createdAt: "2026-12-07T10:00:00.000Z",
    updatedAt: "2026-12-21T11:30:00.000Z",
    openedAt: "2026-12-21T11:30:00.000Z",
    thumbnailUrl: null,
  },
  {
    kind: "base",
    id: `base:${env1}:${projWeb}:tbl_launch001`,
    environmentId: env1,
    projectId: projWeb,
    projectName: "bottega-web",
    projectKey: spaceProjectFilterKey(env1, projWeb),
    app: baseApp,
    tableId: "tbl_launch001",
    tableName: "launch_schedule",
    title: "launch_schedule",
    description: "Launch checklist",
    route: "table/launch_schedule",
    pinned: false,
    createdAt: "2026-12-08T10:00:00.000Z",
    updatedAt: "2026-12-18T10:00:00.000Z",
    openedAt: "2026-12-18T10:00:00.000Z",
  },
  {
    kind: "artifact",
    id: `artifact:${env1}:${artSketch}`,
    environmentId: env1,
    artifactId: artSketch,
    type: "whiteboard",
    title: "Personal Annual Map",
    projectId: null,
    projectName: null,
    projectKey: "personal",
    threadId: null,
    pinned: false,
    createdAt: "2026-12-09T10:00:00.000Z",
    updatedAt: "2026-12-19T10:00:00.000Z",
    openedAt: null,
    thumbnailUrl: null,
  },
];

const sampleIndex = buildSpaceFolderIndex([
  {
    environmentId: env1,
    snapshot: {
      folders: [
        makeFolder(fWeb, {
          name: "Website Redesign",
          defaultDesignSystemId: dsBrand,
        }),
        makeFolder(fQ3, {
          name: "Q3 Launch Event",
          parentId: fWeb,
        }),
        makeFolder(fDeep, {
          name: "Press Kit",
          parentId: fQ3,
        }),
        makeFolder(fOther, {
          name: "Ops Weekly",
          projectId: projOps,
        }),
        makeFolder(fPersonal, {
          name: "Personal Sketches",
          projectId: null,
        }),
      ],
      memberships: [
        { kind: "artifact", itemKey: dsBrand, folderId: fWeb, movedAt: "2026-12-10T10:00:00.000Z" },
        { kind: "artifact", itemKey: artHero, folderId: fWeb, movedAt: "2026-12-10T10:00:00.000Z" },
        {
          kind: "artifact",
          itemKey: artKeynote,
          folderId: fQ3,
          movedAt: "2026-12-10T10:00:00.000Z",
        },
        {
          kind: "base",
          itemKey: formatBaseSpaceFolderItemKey(projWeb, "tbl_launch001"),
          folderId: fDeep,
          movedAt: "2026-12-10T10:00:00.000Z",
        },
        {
          kind: "artifact",
          itemKey: artSketch,
          folderId: fPersonal,
          movedAt: "2026-12-10T10:00:00.000Z",
        },
      ],
    },
  },
  {
    environmentId: env2,
    snapshot: {
      folders: [
        makeFolder(fWeb, {
          name: "Remote Website",
          projectId: projWeb,
        }),
      ],
      memberships: [],
    },
  },
]);

it("isolates folders and memberships by environmentId, keys Base tables by stable tableId across renames, and validates project ownership", () => {
  expect(getFolderForItem(sampleIndex, sampleItems[4]!)?.name).toBe("Website Redesign");
  const baseTableItem = sampleItems[7] as Extract<SpaceItem, { kind: "base" }>;
  expect(getFolderForItem(sampleIndex, baseTableItem)?.name).toBe("Press Kit");

  // Renaming the Base table preserves folder membership and counts because membership uses tableId.
  const renamedBaseTable: SpaceItem = {
    ...baseTableItem,
    tableName: "launch_timeline_renamed",
    title: "launch_timeline_renamed",
    route: "table/launch_timeline_renamed",
  };
  expect(getFolderForItem(sampleIndex, renamedBaseTable)?.name).toBe("Press Kit");
  const itemsAfterRename = sampleItems.map((item, idx) => (idx === 7 ? renamedBaseTable : item));
  expect(countFolderItemsRecursive(sampleIndex, itemsAfterRename, env1, fWeb)).toBe(4);

  // Same artifact ID on another environment does not inherit env1's membership.
  const remoteCopy: SpaceItem = {
    ...sampleItems[4]!,
    id: `artifact:${env2}:${artHero}`,
    environmentId: env2,
  };
  expect(getFolderForItem(sampleIndex, remoteCopy)).toBeNull();

  // Corrupted cross-project membership is ignored.
  const crossProjectIndex = buildSpaceFolderIndex([
    {
      environmentId: env1,
      snapshot: {
        folders: [makeFolder(fOther, { projectId: projOps, name: "Ops" })],
        memberships: [
          {
            kind: "artifact",
            itemKey: artHero,
            folderId: fOther,
            movedAt: "2026-12-10T10:00:00.000Z",
          },
        ],
      },
    },
  ]);
  expect(getFolderForItem(crossProjectIndex, sampleItems[4]!)).toBeNull();
});

it("computes ancestor chains, flat project trees, cycle checks, and recursive/direct counts safely", () => {
  expect(getFolderAncestorChain(sampleIndex, env1, fDeep).map((f) => f.id)).toEqual([
    fWeb,
    fQ3,
    fDeep,
  ]);
  expect(getDescendantFolderIds(sampleIndex, env1, fWeb)).toEqual(new Set([fWeb, fQ3, fDeep]));

  expect(isFolderSelfOrDescendant(sampleIndex, env1, fWeb, fWeb)).toBe(true);
  expect(isFolderSelfOrDescendant(sampleIndex, env1, fDeep, fWeb)).toBe(true);
  expect(isFolderSelfOrDescendant(sampleIndex, env1, fWeb, fDeep)).toBe(false);
  expect(isFolderSelfOrDescendant(sampleIndex, env1, null, fWeb)).toBe(false);

  expect(
    buildFlatProjectFolderTree(sampleIndex, env1, projWeb).map(({ folder, depth }) => [
      folder.name,
      depth,
    ]),
  ).toEqual([
    ["Website Redesign", 0],
    ["Q3 Launch Event", 1],
    ["Press Kit", 2],
  ]);

  expect(getChildFolders(sampleIndex, env1, projWeb, null).map((f) => f.id)).toEqual([fWeb]);
  expect(countFolderItemsRecursive(sampleIndex, sampleItems, env1, fWeb)).toBe(4);
  expect(countFolderDirectContents(sampleIndex, sampleItems, env1, fWeb)).toEqual({
    itemCount: 2,
    subfolderCount: 1,
  });
  expect(countFolderDirectContents(sampleIndex, sampleItems, env1, fDeep)).toEqual({
    itemCount: 1,
    subfolderCount: 0,
  });

  // Guard against corrupted cyclic parent links.
  const cyclicA = SpaceFolderId.make("sfld_cyca0001");
  const cyclicB = SpaceFolderId.make("sfld_cycb0002");
  const cyclicIndex = buildSpaceFolderIndex([
    {
      environmentId: env1,
      snapshot: {
        folders: [
          makeFolder(cyclicA, { name: "A", parentId: cyclicB }),
          makeFolder(cyclicB, { name: "B", parentId: cyclicA }),
        ],
        memberships: [],
      },
    },
  ]);
  expect(getFolderAncestorChain(cyclicIndex, env1, cyclicA)).toHaveLength(2);
  expect(isFolderSelfOrDescendant(cyclicIndex, env1, cyclicB, cyclicA)).toBe(true);
});

it("resolves compatible Design Systems and folder-chain default Design System inheritance", () => {
  // Project web sees its own DSs first, then Personal drafts; never another project's DS.
  expect(getCompatibleDesignSystems(sampleItems, env1, projWeb).map((ds) => ds.artifactId)).toEqual(
    [dsBrand, dsMobile, dsPersonal],
  );

  // Personal drafts only sees Personal draft Design Systems.
  expect(getCompatibleDesignSystems(sampleItems, env1, null).map((ds) => ds.artifactId)).toEqual([
    dsPersonal,
  ]);

  expect(resolveFolderDefaultDesignSystem(sampleIndex, sampleItems, env1, fWeb)).toMatchObject({
    source: "folder",
    sourceFolder: { id: fWeb },
    artifact: { artifactId: dsBrand },
  });

  expect(resolveFolderDefaultDesignSystem(sampleIndex, sampleItems, env1, fDeep)).toMatchObject({
    source: "inherited",
    sourceFolder: { id: fWeb },
    artifact: { artifactId: dsBrand },
  });

  // Missing or deleted Design System falls through cleanly to ancestor.
  const deletedDsId = OpenArtifactId.make("art_deleted00001");
  const fallbackIndex = buildSpaceFolderIndex([
    {
      environmentId: env1,
      snapshot: {
        folders: [
          makeFolder(fWeb, { name: "Website Redesign", defaultDesignSystemId: dsBrand }),
          makeFolder(fQ3, {
            name: "Q3 Launch Event",
            parentId: fWeb,
            defaultDesignSystemId: deletedDsId,
          }),
        ],
        memberships: [],
      },
    },
  ]);
  expect(resolveFolderDefaultDesignSystem(fallbackIndex, sampleItems, env1, fQ3)).toMatchObject({
    source: "inherited",
    sourceFolder: { id: fWeb },
    artifact: { artifactId: dsBrand },
  });
});

it("does not retarget an unavailable device's personal view to another host", () => {
  const catalog = buildSpaceProjects({
    settings: { sidebarProjectGroupingMode: "repository", sidebarProjectGroupingOverrides: {} },
    projects: [],
    environmentIds: [env1],
    items: sampleItems,
    folders: sampleIndex.folders,
  });
  const view = resolveSpaceProjectView(
    catalog,
    {
      kind: "project",
      environmentId: env2,
      projectId: null,
    },
    "all",
  );
  expect(view.creationRoots).toEqual([]);
  expect(view.projectScope).toBeUndefined();
});

it("shortens default device names only when the model still identifies the host", () => {
  const local = { environmentId: env1, label: "Mina’s MacBook Pro" };
  const remote = { environmentId: env2, label: "Jo’s Mac mini" };
  expect([...spaceDeviceLabels([local, remote]).values()]).toEqual(["MacBook Pro", "Mac mini"]);
  expect([
    ...spaceDeviceLabels([local, { ...remote, label: "Jo’s MacBook Pro" }]).values(),
  ]).toEqual([local.label, "Jo’s MacBook Pro"]);
});

function project(id: ProjectId, title: string): EnvironmentProject {
  return {
    environmentId: env1,
    id,
    title,
    workspaceRoot: `/work/${id}`,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
  };
}

it("keeps All and home filters on the same repository when devices join and leave", () => {
  const local = {
    ...project(projWeb, "Web"),
    repositoryIdentity: {
      canonicalKey: "github.com/example/web",
      locator: {
        source: "git-remote" as const,
        remoteName: "origin",
        remoteUrl: "https://github.com/example/web.git",
      },
    },
  };
  const remote = { ...local, environmentId: env2, id: projOps };
  function catalog(environmentIds: EnvironmentId[]) {
    return buildSpaceProjects({
      settings: { sidebarProjectGroupingMode: "repository", sidebarProjectGroupingOverrides: {} },
      projects: [local, remote],
      environmentIds,
      preferredEnvironmentId: env2,
      items: [
        { environmentId: env1, projectId: projWeb },
        { environmentId: env2, projectId: projOps },
      ],
      folders: [],
    });
  }
  const localOnly = catalog([env1]);
  const selected = localOnly.populated[0]!;
  const all = {
    kind: "project" as const,
    environmentId: env1,
    projectId: projWeb,
    projectGroup: selected.key,
  };
  const both = catalog([env1, env2]);
  const view = resolveSpaceProjectView(both, all, "all");
  expect(view.projectScope?.size).toBe(2);
  expect(resolveSpaceProjectView(both, { kind: "home" }, selected.key).projectScope).toEqual(
    view.projectScope,
  );
  const remoteOnly = catalog([env2]);
  expect(resolveSpaceProjectView(remoteOnly, all, "all").creationRoots).toEqual([
    { environmentId: env2, projectId: projOps },
  ]);
  expect(
    resolveSpaceProjectView(
      remoteOnly,
      { kind: "project", environmentId: env1, projectId: projWeb },
      "all",
    ).creationRoots,
  ).toEqual([]);
});

it("keeps folder-only projects visible and combines scratch and direct creations per host", () => {
  const scratch = ProjectId.make("proj-scratch");
  const catalog = buildSpaceProjects({
    settings: { sidebarProjectGroupingMode: "repository", sidebarProjectGroupingOverrides: {} },
    projects: [
      project(projOps, "product-ops"),
      project(projWeb, "bottega-web"),
      project(projEmpty, "No project"),
      { ...project(scratch, "Scratch"), isScratch: true },
    ],
    environmentIds: [env1, env2],
    items: [
      ...sampleItems.filter((item) => item.projectId !== projOps),
      { environmentId: env1, projectId: scratch },
      { environmentId: env2, projectId: null },
    ],
    folders: sampleIndex.folders,
  });
  expect(catalog.projectCount).toBe(4);
  expect(catalog.empty.map((entry) => entry.projectId)).toEqual([projEmpty]);
  expect(
    catalog.populated.map(({ projectId, folderCount, itemCount }) => ({
      projectId,
      folderCount,
      itemCount,
    })),
  ).toEqual([
    { projectId: projWeb, folderCount: 1, itemCount: 6 },
    { projectId: projOps, folderCount: 1, itemCount: 0 },
    { projectId: projWeb, folderCount: 1, itemCount: 0 },
    { projectId: null, folderCount: 1, itemCount: 4 },
  ]);
  const personalLocation = { kind: "project" as const, projectId: null };
  expect(
    resolveSpaceProjectView(catalog, { ...personalLocation, environmentId: env2 }, "all")
      .personalBaseRoots,
  ).toEqual([]);
  expect(
    resolveSpaceProjectView(catalog, { ...personalLocation, environmentId: env1 }, "all")
      .personalBaseRoots,
  ).toEqual([{ environmentId: env1, projectId: scratch }]);
  expect(catalog.uncategorized?.devices).toEqual([
    { environmentId: env1, itemCount: 3 },
    { environmentId: env2, itemCount: 1 },
  ]);
  expect(spaceProjectScope(catalog.uncategorized!, env1)).toEqual(
    new Set([`personal:${env1}`, `${env1}:${scratch}`]),
  );
});

it("filters creations accurately across Home, Project root, Subfolder, and subfolder search scope override", () => {
  // Project root without query shows only unfiled items in that project.
  expect(
    filterSpaceItemsForLocation({
      items: sampleItems,
      folderIndex: sampleIndex,
      location: { kind: "project", environmentId: env1, projectId: projWeb },
      filters: DEFAULT_SPACE_FILTERS,
      searchProjectScope: false,
      nowMs: NOW,
    }).map((item) => item.title),
  ).toEqual(["Pricing Page Concept", "Mobile Native DS"]);

  // Project root WITH query searches across all subfolders of that project too.
  expect(
    filterSpaceItemsForLocation({
      items: sampleItems,
      folderIndex: sampleIndex,
      location: { kind: "project", environmentId: env1, projectId: projWeb },
      filters: { ...DEFAULT_SPACE_FILTERS, query: "keynote" },
      searchProjectScope: false,
      nowMs: NOW,
    }).map((item) => item.title),
  ).toEqual(["Q3 Keynote Deck"]);

  // Subfolder without query shows direct items only.
  expect(
    filterSpaceItemsForLocation({
      items: sampleItems,
      folderIndex: sampleIndex,
      location: { kind: "folder", environmentId: env1, projectId: projWeb, folderId: fWeb },
      filters: DEFAULT_SPACE_FILTERS,
      searchProjectScope: false,
      nowMs: NOW,
    }).map((item) => item.title),
  ).toEqual(["Marketing Brand DS", "Homepage Hero"]);

  // Subfolder WITH query searches folder + descendants by default (matching titles and folder names), excluding unfiled sibling items.
  expect(
    filterSpaceItemsForLocation({
      items: sampleItems,
      folderIndex: sampleIndex,
      location: { kind: "folder", environmentId: env1, projectId: projWeb, folderId: fWeb },
      filters: { ...DEFAULT_SPACE_FILTERS, query: "launch" },
      searchProjectScope: false,
      nowMs: NOW,
    }).map((item) => item.title),
  ).toEqual(["Q3 Keynote Deck", "launch_schedule"]);

  expect(
    filterSpaceItemsForLocation({
      items: sampleItems,
      folderIndex: sampleIndex,
      location: { kind: "folder", environmentId: env1, projectId: projWeb, folderId: fWeb },
      filters: { ...DEFAULT_SPACE_FILTERS, query: "schedule" },
      searchProjectScope: false,
      nowMs: NOW,
    }).map((item) => item.title),
  ).toEqual(["launch_schedule"]);

  expect(
    filterSpaceItemsForLocation({
      items: sampleItems,
      folderIndex: sampleIndex,
      location: { kind: "folder", environmentId: env1, projectId: projWeb, folderId: fWeb },
      filters: { ...DEFAULT_SPACE_FILTERS, query: "pricing" },
      searchProjectScope: false,
      nowMs: NOW,
    }),
  ).toEqual([]);

  // Toggling searchProjectScope expands search to the whole project.
  const firstArtifact = sampleItems[0] as Extract<SpaceItem, { kind: "artifact" }>;
  expect(
    filterSpaceItemsForLocation({
      items: [
        ...sampleItems,
        { ...firstArtifact, environmentId: env2, projectId: projOps, title: "Remote pricing" },
      ],
      projectScope: new Set([
        spaceProjectFilterKey(env1, projWeb),
        spaceProjectFilterKey(env2, projOps),
      ]),
      folderIndex: sampleIndex,
      location: { kind: "folder", environmentId: env1, projectId: projWeb, folderId: fWeb },
      filters: { ...DEFAULT_SPACE_FILTERS, query: "pricing" },
      searchProjectScope: true,
      nowMs: NOW,
    }).map((item) => item.title),
  ).toEqual(expect.arrayContaining(["Pricing Page Concept", "Remote pricing"]));
});

it("builds createOpenArtifact design/slides payloads for untouched defaults, explicit DS, and explicit None opt-out", () => {
  // Slides outside a folder with untouched selection stays minimal.
  expect(
    resolveCreateItemDesignPayload({
      type: "slides",
      projectId: null,
      folderId: null,
      designOptions: undefined,
      selection: { kind: "auto" },
      resolvedFolderDefaultDesignSystemId: null,
    }),
  ).toEqual({});

  // Slides inside a folder with untouched selection omits designSystemId so the server resolves accessible ancestors,
  // while seeding pendingDesignOptions for the first Ask Agent message.
  expect(
    resolveCreateItemDesignPayload({
      type: "slides",
      projectId: projWeb,
      folderId: fWeb,
      designOptions: undefined,
      selection: { kind: "auto" },
      resolvedFolderDefaultDesignSystemId: dsBrand,
    }),
  ).toEqual({
    pendingDesignOptions: { designSystemId: dsBrand },
  });

  // Slides with explicit DS sends designSystemId and seeds pendingDesignOptions.
  expect(
    resolveCreateItemDesignPayload({
      type: "slides",
      projectId: projWeb,
      folderId: fWeb,
      designOptions: undefined,
      selection: { kind: "explicit", artifactId: dsMobile },
      resolvedFolderDefaultDesignSystemId: dsBrand,
    }),
  ).toEqual({
    designSystemId: dsMobile,
    pendingDesignOptions: { designSystemId: dsMobile },
  });

  // Slides explicitly opting out to None inside a folder sends designSystemId: null even if default wasn't loaded yet.
  expect(
    resolveCreateItemDesignPayload({
      type: "slides",
      projectId: projWeb,
      folderId: fWeb,
      designOptions: undefined,
      selection: { kind: "none" },
      resolvedFolderDefaultDesignSystemId: null,
    }),
  ).toEqual({ designSystemId: null });

  // Design inside a folder with untouched selection omits designSystemId so server ancestor fallback runs,
  // and still seeds pendingDesignOptions with the resolved default.
  expect(
    resolveCreateItemDesignPayload({
      type: "design",
      projectId: projWeb,
      folderId: fWeb,
      designOptions: undefined,
      selection: { kind: "auto" },
      resolvedFolderDefaultDesignSystemId: dsBrand,
    }),
  ).toEqual({
    designOptions: {},
    pendingDesignOptions: { designSystemId: dsBrand },
  });

  // Design in Personal drafts with an explicit Personal DS omits style:"none" so the DS applies.
  expect(
    resolveCreateItemDesignPayload({
      type: "design",
      projectId: null,
      folderId: fPersonal,
      designOptions: undefined,
      selection: { kind: "explicit", artifactId: dsPersonal },
      resolvedFolderDefaultDesignSystemId: null,
    }),
  ).toEqual({
    designOptions: {},
    designSystemId: dsPersonal,
    pendingDesignOptions: { designSystemId: dsPersonal },
  });

  // Design explicitly opting out of a folder default in a real project sends designSystemId: null
  // without forcing style: "none", so the project's ./DESIGN.md preset remains usable.
  expect(
    resolveCreateItemDesignPayload({
      type: "design",
      projectId: projWeb,
      folderId: fWeb,
      designOptions: undefined,
      selection: { kind: "none" },
      resolvedFolderDefaultDesignSystemId: dsBrand,
    }),
  ).toEqual({
    designOptions: {},
    designSystemId: null,
    pendingDesignOptions: {},
  });

  // Design in a Personal folder with no default DS (or opting out to None) forces style: "none"
  // so adopting the draft into a project with ./DESIGN.md still matches the displayed Freeform style.
  expect(
    resolveCreateItemDesignPayload({
      type: "design",
      projectId: null,
      folderId: fPersonal,
      designOptions: undefined,
      selection: { kind: "auto" },
      resolvedFolderDefaultDesignSystemId: null,
    }),
  ).toEqual({
    designOptions: { style: "none" },
    pendingDesignOptions: { style: "none" },
  });
  expect(
    resolveCreateItemDesignPayload({
      type: "design",
      projectId: null,
      folderId: fPersonal,
      designOptions: undefined,
      selection: { kind: "none" },
      resolvedFolderDefaultDesignSystemId: dsPersonal,
    }),
  ).toEqual({
    designOptions: { style: "none" },
    designSystemId: null,
    pendingDesignOptions: { style: "none" },
  });

  // Design combining an explicit Project preset (./DESIGN.md) or built-in preset with a Design System preserves both.
  expect(
    resolveCreateItemDesignPayload({
      type: "design",
      projectId: projWeb,
      folderId: fWeb,
      designOptions: { style: "project" },
      selection: { kind: "auto" },
      resolvedFolderDefaultDesignSystemId: dsBrand,
    }),
  ).toEqual({
    designOptions: { style: "project" },
    pendingDesignOptions: { style: "project", designSystemId: dsBrand },
  });
  expect(
    resolveCreateItemDesignPayload({
      type: "design",
      projectId: projWeb,
      folderId: fWeb,
      designOptions: { mode: "ui-journey", style: "apple" },
      selection: { kind: "explicit", artifactId: dsBrand },
      resolvedFolderDefaultDesignSystemId: dsBrand,
    }),
  ).toEqual({
    designOptions: { mode: "ui-journey", style: "apple" },
    designSystemId: dsBrand,
    pendingDesignOptions: { mode: "ui-journey", style: "apple", designSystemId: dsBrand },
  });
});

it("marks cached successful folder queries as waiting during refresh until settled", () => {
  expect(classifySpaceFolderQueryResult(AsyncResult.initial(true))).toEqual({
    status: "pending",
    waiting: true,
  });
  expect(
    classifySpaceFolderQueryResult(
      AsyncResult.waiting(AsyncResult.success({ folders: [], memberships: [] })),
    ),
  ).toEqual({
    status: "ready",
    waiting: true,
  });
  expect(
    classifySpaceFolderQueryResult(AsyncResult.success({ folders: [], memberships: [] })),
  ).toEqual({
    status: "ready",
    waiting: false,
  });
  expect(classifySpaceFolderQueryResult(AsyncResult.fail("offline"))).toEqual({
    status: "failed",
    waiting: false,
  });
});
