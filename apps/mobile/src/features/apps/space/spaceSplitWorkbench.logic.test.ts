/**
 * [INPUT]: Pure split Space workbench selection, trash advancement, filter reveal, Base route sync, and stale open-guard helpers.
 * [OUTPUT]: Unit test coverage for Option-C iPad and foldable split Space behavior.
 * [POS]: Regression guard for split Space master-detail state, Base table route synchronization, and async open races.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { SpaceFolderId } from "@t3tools/contracts/bottega";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  ALL_PROJECTS_KEY,
  DEFAULT_SPACE_FILTER_STATE,
  PERSONAL_PROJECT_KEY,
  createSpaceOpenGuard,
  spaceArtifactItemKey,
  spaceBaseItemKey,
  spaceProjectKey,
} from "./spaceScreen.logic";
import { moveTargetFromSpaceItem, toSpaceFolderItemRef } from "./spaceFolders.logic";
import {
  resolveCreatedBaseSidebarLocation,
  resolveNextSpaceSelectionAfterTrash,
  resolveSelectedSpaceSplitItem,
  resolveSpaceBaseRouteSync,
  resolveSpaceSplitHeaderItem,
  revealCreatedSpaceItemFilters,
  settleSpaceSplitPreviewOpen,
} from "./spaceSplitWorkbench.logic";
import type { SpaceArtifactItem, SpaceBaseItem, SpaceItem } from "./spaceTypes";

const ENV = EnvironmentId.make("env-1");
const PROJ = ProjectId.make("proj-1");

function makeBaseItem(tableName: string, overrides?: Partial<SpaceBaseItem>): SpaceBaseItem {
  return {
    key: spaceBaseItemKey(ENV, PROJ, tableName),
    kind: "base",
    creationKind: "base",
    environmentId: ENV,
    projectId: PROJ,
    projectKey: `${ENV}:${PROJ}`,
    projectName: "bottega",
    tableName,
    title: tableName,
    pinned: false,
    createdAt: 1000,
    updatedAt: 2000,
    openedAt: 2000,
    ...overrides,
  };
}

function makeArtifactItem(
  artifactId: string,
  overrides?: Partial<SpaceArtifactItem>,
): SpaceArtifactItem {
  return {
    key: spaceArtifactItemKey(ENV, artifactId),
    kind: "artifact",
    creationKind: "docs",
    artifactType: "docs",
    environmentId: ENV,
    projectId: PROJ,
    projectKey: `${ENV}:${PROJ}`,
    projectName: "bottega",
    artifactId,
    title: `Artifact ${artifactId}`,
    pinned: false,
    createdAt: 1000,
    updatedAt: 2500,
    openedAt: 2500,
    ...overrides,
  };
}

describe("spaceSplitWorkbench.logic", () => {
  it("preserves explicit selection when visible and falls back to first visible item otherwise", () => {
    const first = makeBaseItem("roadmap");
    const second = makeArtifactItem("art_2");
    const items: readonly SpaceItem[] = [first, second];

    expect(resolveSelectedSpaceSplitItem(items, second.key)).toBe(second);
    expect(resolveSelectedSpaceSplitItem(items, null)).toBe(first);
    expect(resolveSelectedSpaceSplitItem(items, "missing-key")).toBe(first);
    expect(resolveSelectedSpaceSplitItem([], second.key)).toBeNull();
  });

  it("advances selection cleanly when the active item is moved to trash", () => {
    const a = makeBaseItem("alpha");
    const b = makeArtifactItem("beta");
    const c = makeBaseItem("gamma");
    const items: readonly SpaceItem[] = [a, b, c];

    expect(resolveNextSpaceSelectionAfterTrash(items, c.key, a.key)).toBe(a.key);
    expect(resolveNextSpaceSelectionAfterTrash(items, b.key, b.key)).toBe(c.key);
    expect(resolveNextSpaceSelectionAfterTrash(items, c.key, c.key)).toBe(b.key);
    expect(resolveNextSpaceSelectionAfterTrash([a], a.key, a.key)).toBeNull();
  });

  it("clears only conflicting filters and search so a newly created item is revealed", () => {
    const conflicting = revealCreatedSpaceItemFilters(
      {
        ...DEFAULT_SPACE_FILTER_STATE,
        pinnedOnly: true,
        typeFilter: "docs",
        projectKey: "env-1:other-proj",
      },
      "roadmap",
      { kind: "base", projectKey: "env-1:proj-1", pinned: false },
      new Map(),
    );
    expect(conflicting.filterChanged).toBe(true);
    expect(conflicting.clearSearch).toBe(true);
    expect(conflicting.nextFilter).toMatchObject({
      pinnedOnly: false,
      typeFilter: "all",
      projectKey: ALL_PROJECTS_KEY,
    });

    const compatible = revealCreatedSpaceItemFilters(
      {
        ...DEFAULT_SPACE_FILTER_STATE,
        pinnedOnly: true,
        typeFilter: "base",
        projectKey: "group:shared",
      },
      "   ",
      { kind: "base", projectKey: "env-1:proj-1", pinned: true },
      new Map([["env-1:proj-1", { key: "group:shared" }]]),
    );
    expect(compatible.filterChanged).toBe(false);
    expect(compatible.clearSearch).toBe(false);

    // Creating a real-project Base table while viewing Personal drafts or one of its folders
    // navigates the split sidebar to that project's top level so the created table is visible.
    const targetProject = {
      key: spaceProjectKey(ENV, PROJ),
      environmentId: ENV,
      projectId: PROJ,
    };
    const expectedProjectRoot = {
      kind: "project" as const,
      projectKey: targetProject.key,
      environmentId: ENV,
      projectId: PROJ,
    };
    expect(
      resolveCreatedBaseSidebarLocation({
        location: { kind: "project", projectKey: PERSONAL_PROJECT_KEY, projectId: null },
        targetProject,
        filedInTargetFolder: false,
      }),
    ).toEqual(expectedProjectRoot);
    expect(
      resolveCreatedBaseSidebarLocation({
        location: {
          kind: "folder",
          environmentId: ENV,
          projectId: null,
          projectKey: PERSONAL_PROJECT_KEY,
          folderId: SpaceFolderId.make("sfld_personal_1"),
        },
        targetProject,
        filedInTargetFolder: false,
      }),
    ).toEqual(expectedProjectRoot);
    expect(
      resolveCreatedBaseSidebarLocation({
        location: {
          ...expectedProjectRoot,
          projectKey: "env-2:proj-2",
          projectGroup: "group:shared",
        },
        projectScope: new Set([targetProject.key, "env-2:proj-2"]),
        targetProject,
        filedInTargetFolder: false,
      }),
    ).toBeNull();
    expect(
      resolveCreatedBaseSidebarLocation({
        location: expectedProjectRoot,
        targetProject,
        filedInTargetFolder: false,
      }),
    ).toBeNull();
    expect(
      resolveCreatedBaseSidebarLocation({
        location: {
          kind: "folder",
          environmentId: ENV,
          projectId: PROJ,
          projectKey: targetProject.key,
          folderId: SpaceFolderId.make("sfld_proj_1"),
        },
        targetProject,
        filedInTargetFolder: true,
      }),
    ).toBeNull();
    expect(
      resolveCreatedBaseSidebarLocation({
        location: { kind: "home" },
        targetProject,
        filedInTargetFolder: false,
      }),
    ).toBeNull();
  });

  it("syncs Base WebView table route switches to sidebar selection and preserves hidden-table overrides", () => {
    const roadmap = makeBaseItem("roadmap");
    const issues = makeBaseItem("issues");
    const hidden = makeBaseItem("archive");
    const visibleKeys = new Set([roadmap.key, issues.key]);

    expect(
      resolveSpaceBaseRouteSync({
        currentItem: roadmap,
        nextRoute: "table/issues/view/board",
        visibleKeys,
      }),
    ).toEqual({
      routeOwnerKey: issues.key,
      selectSidebarKey: issues.key,
      tableName: "issues",
    });

    expect(
      resolveSpaceBaseRouteSync({
        currentItem: roadmap,
        nextRoute: `table/${hidden.tableName}`,
        visibleKeys,
      }),
    ).toEqual({
      routeOwnerKey: roadmap.key,
      selectSidebarKey: null,
      tableName: "archive",
    });

    // Switching from a table with a durable tableId to an uncatalogued table clears
    // the fallback tableId so Move targets the routed table by name instead of moving the old table.
    const roadmapWithId: SpaceBaseItem = { ...roadmap, tableId: "tbl_roadmap_01" };
    const fallbackHeader = resolveSpaceSplitHeaderItem({
      item: roadmapWithId,
      routedBaseTable: "uncatalogued_budget",
      allItemsByKey: new Map<string, SpaceItem>([[roadmapWithId.key, roadmapWithId]]),
    });
    expect(fallbackHeader.kind).toBe("base");
    if (fallbackHeader.kind === "base") {
      expect(fallbackHeader.tableName).toBe("uncatalogued_budget");
      expect(fallbackHeader.tableId).toBeUndefined();
      expect(moveTargetFromSpaceItem(fallbackHeader)).toMatchObject({
        kind: "base",
        tableName: "uncatalogued_budget",
      });
      expect(toSpaceFolderItemRef(fallbackHeader)).toEqual({
        kind: "base",
        projectId: roadmap.projectId,
        tableName: "uncatalogued_budget",
      });
    }

    expect(
      resolveSpaceBaseRouteSync({
        currentItem: roadmap,
        nextRoute: "",
        visibleKeys,
      }),
    ).toEqual({
      routeOwnerKey: roadmap.key,
      selectSidebarKey: null,
      tableName: undefined,
    });
  });

  it("suppresses stale async preview opens and cleans up orphaned streamed tabs after selection or focus changes", () => {
    const guard = createSpaceOpenGuard(true);
    const token = guard.begin("streamed:artifact:env-1:art_1");
    expect(token).not.toBeNull();

    // User switches away or selects another item before openSpaceArtifactStreamed resolves.
    guard.setActive(false);

    const onCommit = vi.fn();
    const onStaleCleanup = vi.fn();
    const committed = settleSpaceSplitPreviewOpen({
      guard,
      token: token!,
      value: { threadId: "t1", tabId: "tab1" },
      onCommit,
      onStaleCleanup,
    });
    expect(committed).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
    expect(onStaleCleanup).toHaveBeenCalledWith({ threadId: "t1", tabId: "tab1" });

    // An active, un-superseded open commits normally without running cleanup.
    guard.setActive(true);
    const activeToken = guard.begin("fullscreen:artifact:env-1:art_2");
    expect(activeToken).not.toBeNull();
    const onActiveCommit = vi.fn();
    const onActiveCleanup = vi.fn();
    expect(
      settleSpaceSplitPreviewOpen({
        guard,
        token: activeToken!,
        value: "http://127.0.0.1:41234",
        onCommit: onActiveCommit,
        onStaleCleanup: onActiveCleanup,
      }),
    ).toBe(true);
    expect(onActiveCommit).toHaveBeenCalledWith("http://127.0.0.1:41234");
    expect(onActiveCleanup).not.toHaveBeenCalled();
  });
});
