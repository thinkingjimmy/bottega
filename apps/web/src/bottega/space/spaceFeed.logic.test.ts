/**
 * [INPUT]: Synthetic Base tables and Open Artifact items with varied timestamps, projects, and pin flags.
 * [OUTPUT]: Unit tests for Space's filtering, sorting, project options, and active-filter counting logic.
 * [POS]: Covers Space's pure logic without rendering React components.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { AppDataId, BOTTEGA_BASE_APP_ID, type AppSummary } from "@t3tools/contracts/bottega";
import { expect, it } from "vite-plus/test";
import {
  collectSpaceProjectOptions,
  countActiveSpaceFilters,
  DEFAULT_SPACE_FILTERS,
  filterAndSortSpaceItems,
  spaceProjectFilterKey,
  type SpaceItem,
} from "./spaceFeed.logic";

const envLocal = EnvironmentId.make("env-local");
const projBottega = ProjectId.make("proj-bottega");
const projRocket = ProjectId.make("proj-rocket");
const baseApp: AppSummary = {
  projectId: projBottega,
  projectName: "bottega",
  appId: BOTTEGA_BASE_APP_ID,
  name: "Base",
  description: "Tables",
  icon: "table-2",
  pinned: false,
  builtIn: true,
};

const NOW = Date.parse("2026-06-15T15:00:00.000Z");

const items: ReadonlyArray<SpaceItem> = [
  {
    kind: "base",
    id: "base:1",
    environmentId: envLocal,
    projectId: projBottega,
    projectName: "bottega",
    projectKey: spaceProjectFilterKey(envLocal, projBottega),
    app: baseApp,
    tableName: "Roadmap",
    title: "Roadmap",
    description: "Release tracker",
    route: "table/Roadmap",
    pinned: true,
    createdAt: "2026-05-01T10:00:00.000Z",
    updatedAt: "2026-06-15T12:00:00.000Z",
    openedAt: "2026-06-15T14:30:00.000Z",
  },
  {
    kind: "artifact",
    id: "artifact:1",
    environmentId: envLocal,
    artifactId: "art_0123456789abcd",
    type: "design",
    title: "Space layout",
    projectId: projBottega,
    projectName: "bottega",
    projectKey: spaceProjectFilterKey(envLocal, projBottega),
    threadId: null,
    pinned: true,
    createdAt: "2026-06-10T10:00:00.000Z",
    updatedAt: "2026-06-15T14:00:00.000Z",
    openedAt: "2026-06-12T08:00:00.000Z",
    thumbnailUrl: null,
  },
  {
    kind: "artifact",
    id: "artifact:2",
    environmentId: envLocal,
    artifactId: "art_9999999999abcd",
    type: "docs",
    title: "Alpha spec",
    projectId: projRocket,
    projectName: "project-rocket",
    projectKey: spaceProjectFilterKey(envLocal, projRocket),
    threadId: null,
    pinned: false,
    createdAt: "2026-06-14T10:00:00.000Z",
    updatedAt: "2026-06-14T10:00:00.000Z",
    openedAt: "2026-05-01T10:00:00.000Z",
    thumbnailUrl: null,
  },
  {
    kind: "artifact",
    id: "artifact:3",
    environmentId: envLocal,
    artifactId: "art_5555555555abcd",
    type: "whiteboard",
    title: "Personal sketch",
    projectId: null,
    projectName: null,
    projectKey: "personal",
    threadId: null,
    pinned: false,
    createdAt: "2026-06-01T10:00:00.000Z",
    updatedAt: "2026-06-02T10:00:00.000Z",
    openedAt: null,
    thumbnailUrl: null,
  },
];

it("sorts creations by opened, updated, created, and name", () => {
  expect(
    filterAndSortSpaceItems(items, { ...DEFAULT_SPACE_FILTERS, sort: "opened" }, NOW).map(
      (i) => i.title,
    ),
  ).toEqual(["Roadmap", "Space layout", "Personal sketch", "Alpha spec"]);

  expect(
    filterAndSortSpaceItems(items, { ...DEFAULT_SPACE_FILTERS, sort: "updated" }, NOW).map(
      (i) => i.title,
    ),
  ).toEqual(["Space layout", "Roadmap", "Alpha spec", "Personal sketch"]);

  expect(
    filterAndSortSpaceItems(items, { ...DEFAULT_SPACE_FILTERS, sort: "created" }, NOW).map(
      (i) => i.title,
    ),
  ).toEqual(["Alpha spec", "Space layout", "Personal sketch", "Roadmap"]);

  expect(
    filterAndSortSpaceItems(items, { ...DEFAULT_SPACE_FILTERS, sort: "name" }, NOW).map(
      (i) => i.title,
    ),
  ).toEqual(["Alpha spec", "Personal sketch", "Roadmap", "Space layout"]);
});

it("filters by search query, project, type, opened window, and pinned status", () => {
  expect(
    filterAndSortSpaceItems(items, { ...DEFAULT_SPACE_FILTERS, query: "release" }, NOW).map(
      (i) => i.title,
    ),
  ).toEqual(["Roadmap"]);

  expect(
    filterAndSortSpaceItems(items, { ...DEFAULT_SPACE_FILTERS, projectKey: "personal" }, NOW).map(
      (i) => i.title,
    ),
  ).toEqual(["Personal sketch"]);

  expect(
    filterAndSortSpaceItems(items, { ...DEFAULT_SPACE_FILTERS, type: "base" }, NOW).map(
      (i) => i.title,
    ),
  ).toEqual(["Roadmap"]);

  expect(
    filterAndSortSpaceItems(items, { ...DEFAULT_SPACE_FILTERS, openedWindow: "7d" }, NOW).map(
      (i) => i.title,
    ),
  ).toEqual(["Roadmap", "Space layout"]);

  expect(
    filterAndSortSpaceItems(
      items,
      { ...DEFAULT_SPACE_FILTERS, pinnedOnly: true, type: "design" },
      NOW,
    ).map((i) => i.title),
  ).toEqual(["Space layout"]);
});

it("collects unique project filter options and counts active filters", () => {
  expect(collectSpaceProjectOptions(items, false).map((o) => o.key)).toEqual([
    spaceProjectFilterKey(envLocal, projBottega),
    spaceProjectFilterKey(envLocal, projRocket),
    "personal",
  ]);
  expect(
    collectSpaceProjectOptions(
      items.map((item) => ({ ...item, environmentLabel: "MacBook Pro" })),
      true,
    )[0],
  ).toEqual({
    key: spaceProjectFilterKey(envLocal, projBottega),
    label: "bottega · MacBook Pro",
    name: "bottega",
    environmentLabel: "MacBook Pro",
  });
  expect(countActiveSpaceFilters(DEFAULT_SPACE_FILTERS)).toBe(0);
  expect(
    countActiveSpaceFilters({
      ...DEFAULT_SPACE_FILTERS,
      projectKey: "personal",
      type: "base",
      openedWindow: "7d",
      pinnedOnly: true,
    }),
  ).toBe(4);
});

it("includes isolated projectless appData datasets in Space feed, Base filter, and search without hidden table names", () => {
  const datasetItem: SpaceItem = {
    kind: "appData",
    id: "appData:env-local:data-reader-1",
    environmentId: envLocal,
    dataId: AppDataId.make("data-reader-1"),
    appId: "reader-app",
    title: "Reading Archive",
    description: "Saved reading timeline",
    projectId: null,
    projectName: null,
    projectKey: "personal",
    pinned: false,
    createdAt: "2026-06-14T10:00:00.000Z",
    updatedAt: "2026-06-15T14:45:00.000Z",
    openedAt: null,
    timeZone: "UTC",
    sizeBytes: 8192,
    quotaBytes: 268_435_456,
    dataVersion: 3,
    retentionPolicy: null,
    tables: [
      { name: "reading_history", description: "Main", hidden: false, rowCount: 5 },
      { name: "internal_tombstones", description: "Hidden", hidden: true, rowCount: 2 },
    ],
    visibleTables: [{ name: "reading_history", description: "Main", hidden: false, rowCount: 5 }],
    totalVisibleRows: 5,
    authorizedProjectCount: 1,
  };
  const combined = [...items, datasetItem];

  expect(
    filterAndSortSpaceItems(
      combined,
      { ...DEFAULT_SPACE_FILTERS, projectKey: "personal" },
      NOW,
    ).map((i) => i.title),
  ).toEqual(["Reading Archive", "Personal sketch"]);

  expect(
    filterAndSortSpaceItems(combined, { ...DEFAULT_SPACE_FILTERS, type: "base" }, NOW).map(
      (i) => i.title,
    ),
  ).toEqual(["Reading Archive", "Roadmap"]);

  expect(
    filterAndSortSpaceItems(
      combined,
      { ...DEFAULT_SPACE_FILTERS, query: "reading_history" },
      NOW,
    ).map((i) => i.title),
  ).toEqual(["Reading Archive"]);

  expect(
    filterAndSortSpaceItems(
      combined,
      { ...DEFAULT_SPACE_FILTERS, query: "internal_tombstones" },
      NOW,
    ),
  ).toEqual([]);
});
