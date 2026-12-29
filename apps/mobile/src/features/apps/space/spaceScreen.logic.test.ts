/**
 * [INPUT]: Multi-host Base catalogs, Open Artifact items, Space filter states, and table name inputs.
 * [OUTPUT]: Unit tests covering Space aggregation, filtering/sorting, Base table validation/SQL, and Apps Directory logic.
 * [POS]: Guards core pure logic for mobile Space and mobile Apps Directory screens.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  EnvironmentId,
  ProjectId,
  type IsoDateTime,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  OpenArtifactId,
  type AppSummary,
  type OpenArtifactSummary,
} from "@t3tools/contracts/bottega";
import { describe, expect, it } from "vite-plus/test";

import {
  collectPublishedDirectoryApps,
  resolveVisibleDeveloperApps,
} from "./mobileAppsDirectory.logic";
import {
  DEFAULT_SPACE_FILTER_STATE,
  PERSONAL_PROJECT_KEY,
  buildBaseSpaceItems,
  clearSpaceFilters,
  collectSpaceProjectOptions,
  countActiveSpaceFilters,
  createSpaceOpenGuard,
  filterAndSortSpaceItems,
  isValidBaseTableName,
  mapOpenArtifactSummary,
  mergeSpaceItems,
  resolveArtifactThreadState,
  spaceBaseItemKey,
  spaceProjectKey,
  spaceThumbnailImageFit,
  spaceTilePalette,
} from "./spaceScreen.logic";
import type { SpaceArtifactItem } from "./spaceTypes";

const ENV_1 = EnvironmentId.make("env-1");
const ENV_2 = EnvironmentId.make("env-2");
const PROJ_BOTTEGA = ProjectId.make("proj-bottega");
const PROJ_ROCKET = ProjectId.make("proj-rocket");

const BASE_BOTTEGA: AppSummary = {
  projectId: PROJ_BOTTEGA,
  appId: BOTTEGA_BASE_APP_ID,
  projectName: "bottega",
  name: "Base",
  description: "",
  icon: "table-2",
  pinned: false,
  builtIn: true,
  baseTablePins: ["Roadmap"],
  baseTables: [
    { name: "Roadmap", description: "Release schedule", pinned: true },
    { name: "Feedback", description: "User notes", pinned: false },
  ],
};

const PUBLISHED_APP: AppSummary = {
  projectId: PROJ_BOTTEGA,
  appId: "expense-tracker",
  projectName: "bottega",
  name: "Expense Tracker",
  description: "Track project spend",
  icon: "wallet",
  pinned: true,
  builtIn: false,
};

const ARTIFACT_DESIGN: SpaceArtifactItem = {
  key: `artifact:${ENV_1}:art_design00001`,
  kind: "artifact",
  creationKind: "design",
  environmentId: ENV_1,
  projectId: PROJ_BOTTEGA,
  projectKey: spaceProjectKey(ENV_1, PROJ_BOTTEGA),
  projectName: "bottega",
  artifactId: "art_design00001",
  artifactType: "design",
  title: "Space UX",
  previewSummary: "3 canvases",
  pinned: true,
  openedAt: 1_700_000_000_000,
  updatedAt: 1_700_000_100_000,
  createdAt: 1_699_900_000_000,
};

const ARTIFACT_DOCS: SpaceArtifactItem = {
  key: `artifact:${ENV_2}:art_docs000002`,
  kind: "artifact",
  creationKind: "docs",
  environmentId: ENV_2,
  projectId: PROJ_ROCKET,
  projectKey: spaceProjectKey(ENV_2, PROJ_ROCKET),
  projectName: "project-rocket",
  artifactId: "art_docs000002",
  artifactType: "docs",
  title: "Release spec",
  pinned: false,
  threadState: "archived",
  threadTitle: "Archived release notes",
  openedAt: 1_699_000_000_000,
  updatedAt: 1_699_500_000_000,
  createdAt: 1_699_000_000_000,
};

const ARTIFACT_SETTLED: SpaceArtifactItem = {
  key: `artifact:${ENV_1}:art_slides0003`,
  kind: "artifact",
  creationKind: "slides",
  environmentId: ENV_1,
  projectId: PROJ_BOTTEGA,
  projectKey: spaceProjectKey(ENV_1, PROJ_BOTTEGA),
  projectName: "bottega",
  artifactId: "art_slides0003",
  artifactType: "slides",
  title: "Q4 Review",
  pinned: false,
  threadState: "settled",
  threadTitle: "Quarterly review",
  openedAt: 1_699_800_000_000,
  updatedAt: 1_699_800_000_000,
  createdAt: 1_699_800_000_000,
};

describe("spaceScreen.logic", () => {
  it("builds Base items from baseCatalog summaries and falls back to baseTablePins when baseTables is absent", () => {
    const pinOnlyBase: AppSummary = {
      ...BASE_BOTTEGA,
      projectId: PROJ_ROCKET,
      projectName: "project-rocket",
      baseTables: undefined,
      baseTablePins: ["Milestones"],
    };
    const openedMap = new Map<string, number>([
      [spaceBaseItemKey(ENV_1, PROJ_BOTTEGA, "Roadmap"), 1_700_000_500_000],
    ]);

    const items = buildBaseSpaceItems(
      [
        { environmentId: ENV_1, apps: [BASE_BOTTEGA, PUBLISHED_APP] },
        { environmentId: ENV_2, apps: [pinOnlyBase] },
      ],
      openedMap,
    );

    expect(
      items.map((item) => ({
        title: item.title,
        project: item.projectName,
        pinned: item.pinned,
        openedAt: item.openedAt,
      })),
    ).toEqual([
      { title: "Roadmap", project: "bottega", pinned: true, openedAt: 1_700_000_500_000 },
      { title: "Feedback", project: "bottega", pinned: false, openedAt: 0 },
      { title: "Milestones", project: "project-rocket", pinned: true, openedAt: 0 },
    ]);
  });

  it("merges Base and Open Artifact items, excludes trashed keys, and applies filters/sorting", () => {
    const now = 1_700_000_600_000;
    const baseItems = buildBaseSpaceItems(
      [{ environmentId: ENV_1, apps: [BASE_BOTTEGA] }],
      new Map([[spaceBaseItemKey(ENV_1, PROJ_BOTTEGA, "Roadmap"), now - 60_000]]),
    );
    const merged = mergeSpaceItems(baseItems, [ARTIFACT_DESIGN, ARTIFACT_DOCS, ARTIFACT_SETTLED]);
    expect(merged).toHaveLength(5);
    // Settled and archived artifacts stay visible in Space listings.
    expect(merged.map((item) => item.title)).toContain("Release spec");
    expect(merged.map((item) => item.title)).toContain("Q4 Review");

    // Trash filtering hides soft-deleted item without mutating source lists.
    const withoutFeedback = mergeSpaceItems(
      baseItems,
      [ARTIFACT_DESIGN, ARTIFACT_DOCS],
      new Set([spaceBaseItemKey(ENV_1, PROJ_BOTTEGA, "Feedback")]),
    );
    expect(withoutFeedback.map((item) => item.title)).not.toContain("Feedback");

    // Project + type + pinned filters.
    const byProject = filterAndSortSpaceItems(
      merged,
      { ...DEFAULT_SPACE_FILTER_STATE, projectKey: spaceProjectKey(ENV_2, PROJ_ROCKET) },
      now,
    );
    expect(byProject.map((item) => item.title)).toEqual(["Release spec"]);

    const pinnedOnly = filterAndSortSpaceItems(
      merged,
      { ...DEFAULT_SPACE_FILTER_STATE, pinnedOnly: true },
      now,
    );
    expect(pinnedOnly.map((item) => item.title)).toEqual(["Roadmap", "Space UX"]);

    const openedToday = filterAndSortSpaceItems(
      merged,
      { ...DEFAULT_SPACE_FILTER_STATE, openedWindow: "today" },
      now,
    );
    expect(openedToday.map((item) => item.title)).toEqual(["Roadmap", "Space UX"]);

    const byName = filterAndSortSpaceItems(
      merged,
      { ...DEFAULT_SPACE_FILTER_STATE, sortId: "name" },
      now,
    );
    expect(byName.map((item) => item.title)).toEqual([
      "Feedback",
      "Q4 Review",
      "Release spec",
      "Roadmap",
      "Space UX",
    ]);

    const searched = filterAndSortSpaceItems(
      merged,
      { ...DEFAULT_SPACE_FILTER_STATE, query: "schedule" },
      now,
    );
    expect(searched.map((item) => item.title)).toEqual(["Roadmap"]);

    const activeFilter = {
      ...DEFAULT_SPACE_FILTER_STATE,
      projectKey: spaceProjectKey(ENV_1, PROJ_BOTTEGA),
      typeFilter: "design" as const,
      openedWindow: "week" as const,
      pinnedOnly: true,
    };
    expect(countActiveSpaceFilters(activeFilter)).toBe(4);
    expect(countActiveSpaceFilters(clearSpaceFilters(activeFilter))).toBe(0);

    const projectOptions = collectSpaceProjectOptions(
      [
        {
          environmentId: ENV_1,
          id: PROJ_BOTTEGA,
          title: "bottega",
          workspaceRoot: "/work/bottega",
          faviconPath: "favicon.png",
        },
      ],
      merged,
    );
    expect(projectOptions.map((option) => option.title)).toEqual(["bottega", "project-rocket"]);
    expect(projectOptions[0]).toMatchObject({
      workspaceRoot: "/work/bottega",
      faviconPath: "favicon.png",
    });
  });

  it("validates Base table names, maps OpenArtifactSummary, and resolves thread states", () => {
    expect(isValidBaseTableName("Release Checklist")).toBe(true);
    expect(isValidBaseTableName("   ")).toBe(false);
    expect(isValidBaseTableName("sqlite_master")).toBe(false);
    expect(isValidBaseTableName("_bottega_internal")).toBe(false);
    expect(isValidBaseTableName("_base_fields")).toBe(false);

    const summary: OpenArtifactSummary = {
      id: OpenArtifactId.make("art_doc0000001"),
      title: "Launch Plan",
      type: "docs",
      projectId: null,
      projectName: null,
      root: "/tmp/art_doc0000001",
      threadId: "thread-1" as ThreadId,
      threadState: "settled",
      threadTitle: "Planning chat",
      pinned: true,
      createdAt: "2026-12-10T00:00:00.000Z" as IsoDateTime,
      updatedAt: "2026-12-11T00:00:00.000Z" as IsoDateTime,
      openedAt: "2026-12-12T00:00:00.000Z" as IsoDateTime,
      thumbnailUrl: "/api/open-artifacts/thumbnail/art_doc0000001?sig=1",
    };
    const mapped = mapOpenArtifactSummary(ENV_1, summary);
    expect(mapped).toMatchObject({
      key: `artifact:${ENV_1}:art_doc0000001`,
      projectKey: PERSONAL_PROJECT_KEY,
      projectName: "",
      artifactId: "art_doc0000001",
      artifactType: "docs",
      title: "Launch Plan",
      thumbnailUrl: "/api/open-artifacts/thumbnail/art_doc0000001?sig=1",
      pinned: true,
      threadId: "thread-1",
      threadState: "settled",
      threadTitle: "Planning chat",
    });
    expect(mapped.openedAt).toBe(Date.parse("2026-12-12T00:00:00.000Z"));

    expect(spaceTilePalette("base", false).wash).toBe("#d8e5ff");
    expect(spaceTilePalette("base", true).wash).toBe("#1f2e4f");

    expect(spaceThumbnailImageFit("design")).toEqual({
      contentFit: "contain",
      contentPosition: "center",
    });
    expect(spaceThumbnailImageFit("slides")).toEqual({
      contentFit: "contain",
      contentPosition: "center",
    });
    expect(spaceThumbnailImageFit("motion")).toEqual({
      contentFit: "contain",
      contentPosition: "center",
    });
    expect(spaceThumbnailImageFit("whiteboard")).toEqual({
      contentFit: "cover",
      contentPosition: "center",
    });
    expect(spaceThumbnailImageFit("sheets")).toEqual({
      contentFit: "cover",
      contentPosition: "top left",
    });
    expect(spaceThumbnailImageFit("docs")).toEqual({
      contentFit: "cover",
      contentPosition: "top",
    });
    expect(spaceThumbnailImageFit("data")).toEqual({
      contentFit: "cover",
      contentPosition: "top",
    });
    expect(spaceThumbnailImageFit("design-system")).toEqual({
      contentFit: "cover",
      contentPosition: "top",
    });

    expect(resolveArtifactThreadState({ threadId: "t1", settledOverride: "settled" })).toBe(
      "settled",
    );
    expect(
      resolveArtifactThreadState({
        threadId: "t1",
        settledAt: "2026-12-10T00:00:00.000Z",
        settledOverride: "active",
      }),
    ).toBe("active");
    expect(
      resolveArtifactThreadState({
        threadId: "t1",
        archivedAt: "2026-12-11T00:00:00.000Z",
        settledOverride: "settled",
      }),
    ).toBe("archived");
  });

  it("ignores stale async Space opens after leaving Space or tapping a different artifact", () => {
    const guard = createSpaceOpenGuard(false);

    // Inactive/blurred screens refuse new opens.
    expect(guard.begin("artifact:a")).toBeNull();

    guard.setActive(true);
    const first = guard.begin("artifact:a");
    expect(first).not.toBeNull();

    // Tapping the same artifact while it is already opening is deduplicated.
    expect(guard.begin("artifact:a")).toBeNull();
    expect(guard.isCurrent(first!)).toBe(true);

    // Tapping a different artifact invalidates the earlier request so the older response cannot win.
    const second = guard.begin("artifact:b");
    expect(second).not.toBeNull();
    expect(guard.isCurrent(first!)).toBe(false);
    expect(guard.finish(first!)).toBe(false);
    expect(guard.isCurrent(second!)).toBe(true);

    // Leaving Space (blur/unmount) invalidates the pending request too.
    guard.setActive(false);
    expect(guard.isCurrent(second!)).toBe(false);
    expect(guard.finish(second!)).toBe(false);

    // Returning to Space allows opening again cleanly.
    guard.setActive(true);
    const third = guard.begin("artifact:b");
    expect(third).not.toBeNull();
    expect(guard.finish(third!)).toBe(true);
    expect(guard.begin("artifact:b")).not.toBeNull();
  });
});

describe("mobileAppsDirectory.logic", () => {
  it("lists only real published project apps (excluding built-in Base) and filters hidden dev tools", () => {
    const published = collectPublishedDirectoryApps([
      { environmentId: ENV_1, apps: [BASE_BOTTEGA, PUBLISHED_APP] },
    ]);
    expect(published).toEqual([
      {
        key: `${ENV_1}:${PROJ_BOTTEGA}:expense-tracker`,
        environmentId: ENV_1,
        projectId: PROJ_BOTTEGA,
        appId: "expense-tracker",
        name: "Expense Tracker",
        icon: PUBLISHED_APP.icon,
        description: "Track project spend",
        projectName: "bottega",
        pinned: true,
      },
    ]);

    expect(resolveVisibleDeveloperApps(() => false)).toEqual(["pullRequests", "issues"]);
    expect(resolveVisibleDeveloperApps((feature) => feature === "issues")).toEqual([
      "pullRequests",
    ]);
  });
});
