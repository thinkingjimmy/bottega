/**
 * [INPUT]: Thread and pending-task search results, category filters, and keyboard visibility state.
 * [OUTPUT]: Unit tests for shared iOS and Android thread search modal logic.
 * [POS]: Covers category filtering, pending draft/unsent task mapping, and bottom bar keyboard spacing.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import type { PendingDraftTask } from "../../../state/use-pending-new-tasks";
import type { ThreadListV2ListItem } from "../../threads/threadListV2";
import type { SettingsSearchSection } from "../../settings/settings-search";
import {
  buildThreadSearchResults,
  buildUnifiedSearchResults,
  filterSettingsSearchResults,
  filterThreadSearchResults,
  formatThreadSearchScope,
  threadSearchBottomOffset,
  type SettingsSearchResultItem,
  type ThreadSearchResultItem,
} from "./threadSearchModal.logic";

function makeResult(
  id: string,
  title: string,
  options?: { readonly messageMatch?: boolean; readonly messageOnly?: boolean },
): ThreadSearchResultItem {
  return {
    kind: "thread",
    key: `env-1:${id}`,
    title,
    thread: {
      id,
      environmentId: "env-1",
      projectId: "proj-1",
      title,
    } as never,
    project: null,
    timeLabel: "1h",
    message: options?.messageMatch
      ? ({
          messageId: `msg-${id}`,
          role: "user",
          snippet: `matched ${title}`,
        } as never)
      : undefined,
    messageOnly: options?.messageOnly ?? false,
  };
}

function makePendingResult(key: string, title: string): ThreadSearchResultItem {
  const pendingTask = {
    kind: "draft",
    key,
    environmentId: "env-1" as EnvironmentId,
    projectId: "proj-1" as ProjectId,
    projectTitle: undefined,
    projectCwd: undefined,
    title,
    createdAt: "2026-01-01T00:00:00.000Z",
    draftKey: key,
    draft: { text: title, attachments: [] },
  } as unknown as PendingDraftTask;
  return {
    kind: "pending",
    key,
    title,
    pendingTask,
    project: null,
    timeLabel: "",
    messageOnly: false,
  };
}

describe("filterThreadSearchResults", () => {
  const results: ReadonlyArray<ThreadSearchResultItem> = [
    makeResult("t1", "Build ledger view"),
    makeResult("t2", "Sidebar border layout", { messageMatch: true, messageOnly: true }),
    makeResult("t3", "Create a ledger table", { messageMatch: true }),
    makePendingResult("draft:1", "Ledger draft"),
  ];

  it("returns empty results for blank queries", () => {
    expect(filterThreadSearchResults(results, "   ", "all")).toEqual([]);
  });

  it("filters by all, title matches (including pending tasks), and message content matches", () => {
    expect(filterThreadSearchResults(results, "ledger", "all").map((item) => item.key)).toEqual([
      "env-1:t1",
      "env-1:t2",
      "env-1:t3",
      "draft:1",
    ]);
    expect(filterThreadSearchResults(results, "ledger", "titles").map((item) => item.key)).toEqual([
      "env-1:t1",
      "env-1:t3",
      "draft:1",
    ]);
    expect(
      filterThreadSearchResults(results, "ledger", "messages").map((item) => item.key),
    ).toEqual(["env-1:t2", "env-1:t3"]);
    expect(filterThreadSearchResults(results, "ledger", "settings")).toEqual([]);
  });
});

describe("buildUnifiedSearchResults", () => {
  const noop = () => {};
  const threads: ReadonlyArray<ThreadSearchResultItem> = [
    makeResult("t1", "Theme contrast audit"),
    makeResult("t2", "Sidebar polish", { messageMatch: true, messageOnly: true }),
  ];
  const settingsSections: ReadonlyArray<SettingsSearchSection<SettingsSearchResultItem>> = [
    {
      rows: [
        {
          key: "setting:SettingsAppearance",
          id: "SettingsAppearance",
          icon: { ios: "paintbrush", android: "brush" },
          label: "Appearance",
          onPress: noop,
        },
      ],
    },
    {
      title: "Agents",
      rows: [
        {
          key: "setting:SettingsThreads",
          id: "SettingsThreads",
          icon: "text.bubble",
          label: "Threads",
          onPress: noop,
        },
      ],
    },
  ];
  it("matches Settings by label, section title, and page keywords", () => {
    expect(
      filterSettingsSearchResults(settingsSections, "appearance").map((item) => item.id),
    ).toEqual(["SettingsAppearance"]);
    expect(
      filterSettingsSearchResults(settingsSections, "agents").map((item) => ({
        id: item.id,
        sectionTitle: item.sectionTitle,
      })),
    ).toEqual([{ id: "SettingsThreads", sectionTitle: "Agents" }]);
    expect(filterSettingsSearchResults(settingsSections, "   ")).toEqual([]);
  });

  it("combines Settings and threads in All and isolates Settings in the settings category", () => {
    const allItems = buildUnifiedSearchResults({
      threads,
      settingsSections,
      query: "theme",
      category: "all",
    });
    expect(allItems.map((item) => item.key)).toEqual([
      "setting:SettingsAppearance",
      "env-1:t1",
      "env-1:t2",
    ]);

    const settingsOnly = buildUnifiedSearchResults({
      threads,
      settingsSections,
      query: "theme",
      category: "settings",
    });
    expect(settingsOnly.map((item) => item.key)).toEqual(["setting:SettingsAppearance"]);

    const titlesOnly = buildUnifiedSearchResults({
      threads,
      settingsSections,
      query: "theme",
      category: "titles",
    });
    expect(titlesOnly.map((item) => item.key)).toEqual(["env-1:t1"]);
  });
});

describe("buildThreadSearchResults", () => {
  it("carries pending drafts and threads while ignoring shelf/header items", () => {
    const draft = makePendingResult("draft:1", "Unsent ledger task");
    if (draft.kind !== "pending") throw new Error("expected pending result");
    const items: ReadonlyArray<ThreadListV2ListItem> = [
      {
        type: "v2-pending",
        key: draft.key,
        pendingTask: draft.pendingTask,
        showPendingDivider: false,
        showTrailingDivider: false,
      },
      {
        type: "v2-working-shelf",
        key: "v2-working-shelf",
        count: 1,
        expanded: false,
        disabled: false,
      },
    ];
    const built = buildThreadSearchResults({
      items,
      projectByKey: new Map(),
      threadSearchMatchByKey: new Map(),
      contentOnlyThreadKeys: new Set(),
    });
    expect(built).toHaveLength(1);
    expect(built[0]).toMatchObject({
      kind: "pending",
      key: "draft:1",
      title: "Unsent ledger task",
      pendingTask: draft.pendingTask,
    });
  });
});

describe("formatThreadSearchScope", () => {
  it("combines active environment and project labels with fallbacks", () => {
    expect(
      formatThreadSearchScope(null, null, {
        allEnvironments: "All environments",
        allProjects: "All projects",
      }),
    ).toBe("All environments · All projects");
    expect(
      formatThreadSearchScope("MacBook Pro", "bottega", {
        allEnvironments: "All environments",
        allProjects: "All projects",
      }),
    ).toBe("MacBook Pro · bottega");
  });
});

describe("threadSearchBottomOffset", () => {
  it("drops bottom safe-area inset once the soft keyboard is visible", () => {
    expect(
      threadSearchBottomOffset({ bottomInset: 34, keyboardVisible: false, floatingInset: 10 }),
    ).toBe(44);
    expect(
      threadSearchBottomOffset({ bottomInset: 34, keyboardVisible: true, floatingInset: 10 }),
    ).toBe(10);
  });
});
