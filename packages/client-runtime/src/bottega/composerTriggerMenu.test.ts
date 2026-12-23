/**
 * [INPUT]: Synthetic mention/slash menu items, thread shells, environments, projects, and MRU state.
 * [OUTPUT]: Unit tests for dual-trigger grouping, drill-down views, fallback counts, MRU ranking, and bare-@ browsing.
 * [POS]: Guards the shared composer trigger menu model used by web, desktop, and mobile.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  browseComposerEnvironmentItems,
  browseComposerProjectItems,
  browseComposerThreadItems,
  buildComposerTriggerMenuView,
  composerTriggerCategoryRowId,
  defaultMentionFallbackRecentIds,
  defaultSlashFallbackRecentIds,
  EMPTY_COMPOSER_TRIGGER_MRU,
  isBtwSlashAliasQuery,
  recordComposerTriggerMru,
  resolveComposerTriggerRecent,
  type ComposerTriggerMenuItemLike,
} from "./composerTriggerMenu.ts";

const mentionItems = [
  { id: "path:file:src/a.ts", type: "path", pathKind: "file" as const },
  { id: "path:file:src/b.ts", type: "path", pathKind: "file" as const },
  { id: "path:file:src/c.ts", type: "path", pathKind: "file" as const },
  { id: "thread:env:t1", type: "thread" },
  { id: "skill:claude:design", type: "skill" },
  { id: "model:claude:opus", type: "model" },
  { id: "environment:mac", type: "environment" },
  { id: "project:env:rocket", type: "path", pathKind: "directory" as const },
] as const;

const slashItems = [
  { id: "bottega-action:app", type: "bottega-action", action: { kind: "create" } },
  { id: "bottega-action:doc", type: "bottega-action", action: { kind: "create" } },
  { id: "bottega-action:attach", type: "bottega-action", action: { kind: "attach" } },
  { id: "slash:model", type: "slash-command" },
  { id: "slash:clear", type: "slash-command" },
  { id: "provider-slash-command:claude:compact", type: "provider-slash-command" },
  { id: "skill:claude:design", type: "skill" },
] as const;

describe("buildComposerTriggerMenuView", () => {
  it("groups bare @ into recent + five mention categories without duplicating categories", () => {
    const view = buildComposerTriggerMenuView({
      mode: "mention",
      query: "",
      items: mentionItems,
      drilledCategory: null,
      mruIds: [],
      fallbackRecentIds: ["path:file:src/a.ts", "thread:env:t1", "skill:claude:design"],
    });

    expect(view.viewKind).toBe("root");
    expect(view.recent.map((item) => item.id)).toEqual([
      "path:file:src/a.ts",
      "thread:env:t1",
      "skill:claude:design",
    ]);
    expect(view.categories.map((group) => [group.id, group.items.length])).toEqual([
      ["files", 3],
      ["threads", 1],
      ["skills", 1],
      ["models", 1],
      ["machines", 2],
    ]);
    expect(view.entries.map((entry) => entry.id)).toEqual([
      "path:file:src/a.ts",
      "thread:env:t1",
      "skill:claude:design",
      composerTriggerCategoryRowId("files"),
      composerTriggerCategoryRowId("threads"),
      composerTriggerCategoryRowId("skills"),
      composerTriggerCategoryRowId("models"),
      composerTriggerCategoryRowId("machines"),
    ]);
  });

  it("excludes skills from / and groups actions in create, add, conversation, provider order", () => {
    const view = buildComposerTriggerMenuView({
      mode: "slash",
      query: "",
      items: slashItems,
      drilledCategory: null,
      mruIds: [],
      fallbackRecentIds: defaultSlashFallbackRecentIds(true),
    });

    expect(view.viewKind).toBe("root");
    expect(view.categories.map((group) => group.id)).toEqual([
      "create",
      "add",
      "conversation",
      "provider",
    ]);
    expect(view.recent.map((item) => item.id)).toEqual([
      "bottega-action:app",
      "bottega-action:doc",
      "slash:clear",
    ]);
  });

  it("switches to grouped cross-category search when typing at root", () => {
    const view = buildComposerTriggerMenuView({
      mode: "mention",
      query: "design",
      items: [mentionItems[0], mentionItems[4]],
      drilledCategory: null,
      mruIds: [],
      fallbackRecentIds: [],
    });

    expect(view.viewKind).toBe("search");
    expect(view.searchGroups.map((group) => group.id)).toEqual(["files", "skills"]);
    expect(view.entries.map((entry) => entry.id)).toEqual([
      "path:file:src/a.ts",
      "skill:claude:design",
    ]);
  });

  it("reports fallbackAllCount when drilled category search returns empty but other categories match", () => {
    const view = buildComposerTriggerMenuView({
      mode: "mention",
      query: "a.ts",
      items: [mentionItems[0]],
      drilledCategory: "threads",
      mruIds: [],
      fallbackRecentIds: [],
    });

    expect(view.viewKind).toBe("category");
    expect(view.activeCategory?.id).toBe("threads");
    expect(view.activeCategory?.items).toEqual([]);
    expect(view.activeCategory?.fallbackAllCount).toBe(1);
  });

  it("locks silent $ trigger directly onto skills with no cross-category fallback", () => {
    const view = buildComposerTriggerMenuView({
      mode: "mention",
      query: "",
      items: mentionItems,
      drilledCategory: null,
      lockedFromDollar: true,
      mruIds: [],
      fallbackRecentIds: [],
    });

    expect(view.viewKind).toBe("category");
    expect(view.lockedFromDollar).toBe(true);
    expect(view.activeCategory?.id).toBe("skills");
    expect(view.activeCategory?.items.map((item) => item.id)).toEqual(["skill:claude:design"]);
    expect(view.activeCategory?.fallbackAllCount).toBe(0);
  });
});

describe("composer trigger MRU & fallback helpers", () => {
  it("caps mention recents at 2 items per kind so files never crowd out threads or skills", () => {
    const recent = resolveComposerTriggerRecent({
      mode: "mention",
      items: mentionItems,
      mruIds: ["path:file:src/c.ts", "path:file:src/b.ts", "path:file:src/a.ts"],
      fallbackIds: defaultMentionFallbackRecentIds<ComposerTriggerMenuItemLike>([
        { id: "files", items: [mentionItems[0]] },
        { id: "threads", items: [mentionItems[3]] },
        { id: "skills", items: [mentionItems[4]] },
      ]),
    });

    expect(recent.map((item) => item.id)).toEqual([
      "path:file:src/c.ts",
      "path:file:src/b.ts",
      "thread:env:t1",
    ]);
  });

  it("records per-project @ MRU separately from global / MRU and deduplicates", () => {
    let mru = EMPTY_COMPOSER_TRIGGER_MRU;
    mru = recordComposerTriggerMru(mru, "mention", "proj-a", "file:1");
    mru = recordComposerTriggerMru(mru, "mention", "proj-a", "thread:1");
    mru = recordComposerTriggerMru(mru, "mention", "proj-a", "file:1");
    mru = recordComposerTriggerMru(mru, "mention", "proj-b", "file:9");
    mru = recordComposerTriggerMru(mru, "slash", "global", "bottega-action:whiteboard");

    expect(mru.atByScope["proj-a"]).toEqual(["file:1", "thread:1"]);
    expect(mru.atByScope["proj-b"]).toEqual(["file:9"]);
    expect(mru.slash).toEqual(["bottega-action:whiteboard"]);
  });

  it("detects /btw alias queries cleanly", () => {
    expect(isBtwSlashAliasQuery("bt")).toBe(true);
    expect(isBtwSlashAliasQuery("btw")).toBe(true);
    expect(isBtwSlashAliasQuery("b")).toBe(false);
    expect(isBtwSlashAliasQuery("side")).toBe(false);
  });
});

describe("bare-@ browse helpers", () => {
  const localEnv = EnvironmentId.make("env-local");
  const remoteEnv = EnvironmentId.make("env-remote");

  it("lists recent non-archived threads sorted by latest activity, excluding current thread", () => {
    const items = browseComposerThreadItems({
      environmentId: localEnv,
      linkedEnvironments: new Map([[remoteEnv, "Mac Studio"]]),
      excludeThreadId: ThreadId.make("t-current"),
      shells: [
        {
          id: ThreadId.make("t-current"),
          environmentId: localEnv,
          title: "Current",
          branch: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-05T00:00:00.000Z",
          latestUserMessageAt: "2026-01-05T00:00:00.000Z",
          latestUserAuthoredMessageAt: "2026-01-05T00:00:00.000Z",
          opens: null,
          archivedAt: null,
          lineage: {
            parentThreadId: null,
            relationshipToParent: null,
            rootThreadId: ThreadId.make("t-current"),
          },
        },
        {
          id: ThreadId.make("t-old"),
          environmentId: localEnv,
          title: "Older",
          branch: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-02T00:00:00.000Z",
          latestUserMessageAt: "2026-01-02T00:00:00.000Z",
          latestUserAuthoredMessageAt: "2026-01-02T00:00:00.000Z",
          opens: null,
          archivedAt: null,
          lineage: {
            parentThreadId: null,
            relationshipToParent: null,
            rootThreadId: ThreadId.make("t-old"),
          },
        },
        {
          id: ThreadId.make("t-remote"),
          environmentId: remoteEnv,
          title: "Remote recent",
          branch: null,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-04T00:00:00.000Z",
          latestUserMessageAt: "2026-01-04T00:00:00.000Z",
          latestUserAuthoredMessageAt: "2026-01-04T00:00:00.000Z",
          opens: null,
          archivedAt: null,
          lineage: {
            parentThreadId: null,
            relationshipToParent: null,
            rootThreadId: ThreadId.make("t-remote"),
          },
        },
      ],
    });

    expect(items.map((item) => [item.label, item.description])).toEqual([
      ["Remote recent", "Thread on Mac Studio"],
      ["Older", "Thread"],
    ]);
  });

  it("lists paired/linked machines and active projects for bare @", () => {
    const envs = browseComposerEnvironmentItems({
      environmentId: localEnv,
      linkedEnvironments: new Map([[remoteEnv, "Mac Studio"]]),
      environments: [{ environmentId: localEnv, label: "Local", machine: "desktop" }],
    });
    expect(envs.map((item) => item.label)).toEqual(["Mac Studio"]);

    const projects = browseComposerProjectItems({
      environmentId: localEnv,
      projects: [
        {
          id: ProjectId.make("p1"),
          environmentId: localEnv,
          title: "Bottega",
          workspaceRoot: "/work/bottega",
          archivedAt: null,
        },
        {
          id: ProjectId.make("p2"),
          environmentId: localEnv,
          title: "Scratch",
          workspaceRoot: "/tmp/scratch",
          archivedAt: null,
          isScratch: true,
        },
      ],
    });
    expect(projects.map((item) => item.id)).toEqual([
      `project:${localEnv}:${ProjectId.make("p1")}`,
    ]);
  });
});
