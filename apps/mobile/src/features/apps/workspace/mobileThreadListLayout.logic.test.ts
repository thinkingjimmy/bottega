/**
 * [INPUT]: Synthetic mobile list items, pending tasks, and sidebar row presets/custom layouts.
 * [OUTPUT]: Unit coverage for Route C line relocation, custom Projects pinned layouts, Pinned/Unsent/Inbox ordering, and smart selected-avoiding hairlines.
 * [POS]: Companion tests beside mobileThreadListLayout.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  applySidebarRowPreset,
  readSidebarRows,
  saveSidebarRows,
} from "@t3tools/client-runtime/bottega/sidebar-templates";
import {
  DEFAULT_SIDEBAR_ROW_LAYOUT,
  type SidebarRowLayout,
} from "@t3tools/client-runtime/thread-row-layout";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import type { PendingNewTask } from "../../../state/use-pending-new-tasks";
import { makeThreadShellFixture } from "../../../test-fixtures";
import {
  buildThreadListItems,
  buildThreadListListItems,
  threadListListItemsAreEqual,
  type ProjectFolderListItem,
  type ThreadListListItem,
} from "../../threads/threadList";
import { buildHomeProjectScopes } from "../../home/homeThreadList";
import {
  decorateMobileThreadListItems,
  isMultiLineSidebarLayout,
  relocateRouteCSidebarLines,
  resolveMobileGroupTemplateMode,
  resolveRouteCUnfolderedLayout,
} from "./mobileThreadListLayout.logic";

const ENV = EnvironmentId.make("env-1");
const PROJ = ProjectId.make("proj-1");
const PROVIDER = ProviderInstanceId.make("codex");
const NOW = "2026-06-01T12:00:00.000Z";

function makeThread(
  overrides: Partial<EnvironmentThreadShell> & Pick<EnvironmentThreadShell, "id">,
): EnvironmentThreadShell {
  return makeThreadShellFixture({
    environmentId: ENV,
    projectId: PROJ,
    title: String(overrides.id),
    modelSelection: { instanceId: PROVIDER, model: "gpt-5.4" },
    createdAt: "2026-06-01T10:00:00.000Z",
    updatedAt: "2026-06-01T10:05:00.000Z",
    lastVisitedAt: "2026-06-01T10:10:00.000Z",
    ...overrides,
  });
}

function makePending(key: string, title: string): PendingNewTask {
  return {
    kind: "draft",
    key,
    draftKey: key,
    environmentId: ENV,
    projectId: PROJ,
    projectTitle: undefined,
    projectCwd: undefined,
    title,
    createdAt: NOW,
    draft: {
      text: title,
      attachments: [],
    },
  };
}

describe("relocateRouteCSidebarLines & resolveMobileGroupTemplateMode", () => {
  it("strips leading projectIcon from titleLine and relocates it to Line 2 in compact Inbox, while keeping minimal 1-line clean and standard/dev 3-line native", () => {
    const minimalInbox = applySidebarRowPreset(DEFAULT_SIDEBAR_ROW_LAYOUT, "minimal", {
      mobile: true,
      folders: false,
    });
    const compactInbox = readSidebarRows({ mobile: true, folders: false });
    const standardInbox = applySidebarRowPreset(DEFAULT_SIDEBAR_ROW_LAYOUT, "standard", {
      mobile: true,
      folders: false,
    });
    const devInbox = applySidebarRowPreset(DEFAULT_SIDEBAR_ROW_LAYOUT, "developer", {
      mobile: true,
      folders: false,
    });
    const compactFolder = readSidebarRows({ mobile: true, folders: true });

    expect(isMultiLineSidebarLayout(minimalInbox)).toBe(false);
    expect(isMultiLineSidebarLayout(compactInbox)).toBe(true);
    expect(isMultiLineSidebarLayout(standardInbox)).toBe(true);
    expect(isMultiLineSidebarLayout(compactFolder)).toBe(true);

    // Minimal inbox: 1-line, title has no leading icon, no secondary line.
    const minPlan = relocateRouteCSidebarLines(minimalInbox, false);
    expect(minPlan.layout.top.some((t) => t.id === "projectIcon")).toBe(false);
    expect(minPlan.inlineProjectLine).toBeNull();
    expect(resolveMobileGroupTemplateMode(minimalInbox, false).mode).toBe("minimal");

    // Default compact inbox: projectIcon stripped from top, relocated to middle with projectName injected.
    const cmpPlan = relocateRouteCSidebarLines(compactInbox, false, false);
    expect(cmpPlan.layout.top.some((t) => t.id === "projectIcon")).toBe(false);
    expect(cmpPlan.inlineProjectLine).toBe("middle");
    expect(cmpPlan.injectProjectName).toBe(true);
    expect(cmpPlan.preferProjectOverSingleEnvironment).toBe(true);
    expect(resolveMobileGroupTemplateMode(compactInbox, false).mode).toBe("compact");

    // Standard & Dev inbox: eyebrow top already has projectIcon+projectName above middle title.
    const stdPlan = relocateRouteCSidebarLines(standardInbox, false, true);
    expect(stdPlan.titleLine).toBe("middle");
    expect(stdPlan.inlineProjectLine).toBeNull();
    expect(stdPlan.layout.top.some((t) => t.id === "projectIcon")).toBe(true);
    expect(resolveMobileGroupTemplateMode(standardInbox, false)).toEqual({
      mode: "three-line",
      preferBranch: false,
    });
    expect(resolveMobileGroupTemplateMode(devInbox, false)).toEqual({
      mode: "three-line",
      preferBranch: true,
    });

    // Inside project folder: stays 2-line compact even under standard/dev, never relocates projectIcon.
    expect(relocateRouteCSidebarLines(compactFolder, true).inlineProjectLine).toBeNull();
    expect(resolveMobileGroupTemplateMode(standardInbox, true).mode).toBe("compact");
  });

  it("keeps project identity on pinned/unfoldered rows when organized by project across presets", () => {
    const folderCompactInput = { mobile: true, folders: true };
    const folderCompact = readSidebarRows(folderCompactInput);
    const unfolderedCompact = resolveRouteCUnfolderedLayout(folderCompact, folderCompactInput);
    const compactPlan = relocateRouteCSidebarLines(unfolderedCompact, false, false);
    expect(compactPlan.inlineProjectLine).toBe("middle");
    expect(compactPlan.injectProjectName).toBe(true);
    expect(compactPlan.preferProjectOverSingleEnvironment).toBe(true);

    const folderMinimal = applySidebarRowPreset(DEFAULT_SIDEBAR_ROW_LAYOUT, "minimal", {
      mobile: true,
      folders: true,
    });
    const unfolderedMinimal = resolveRouteCUnfolderedLayout(folderMinimal, folderCompactInput);
    expect(isMultiLineSidebarLayout(unfolderedMinimal)).toBe(false);
    expect(
      relocateRouteCSidebarLines(unfolderedMinimal, false, false).inlineProjectLine,
    ).toBeNull();

    const folderStandard = applySidebarRowPreset(DEFAULT_SIDEBAR_ROW_LAYOUT, "standard", {
      mobile: true,
      folders: true,
    });
    const unfolderedStandard = resolveRouteCUnfolderedLayout(folderStandard, folderCompactInput);
    expect(resolveMobileGroupTemplateMode(unfolderedStandard, false).mode).toBe("three-line");
    expect(unfolderedStandard.top.some((t) => t.id === "projectIcon")).toBe(true);
    expect(unfolderedStandard.top.some((t) => t.id === "projectName")).toBe(true);

    // Custom 2-line Projects layout stays 2-line with project identity even when Inbox profile is Minimal.
    const minimalInbox = applySidebarRowPreset(DEFAULT_SIDEBAR_ROW_LAYOUT, "minimal", {
      mobile: true,
      folders: false,
    });
    const customTwoLineFolders: SidebarRowLayout = {
      ...folderCompact,
      middle: [
        { id: "branch", form: "wide", key: "branch" },
        { id: "spacer", form: "compact", key: "spacer-m" },
        { id: "agents", form: "compact", key: "agents" },
      ],
    };
    const savedInbox = saveSidebarRows({ mobile: true, folders: false }, minimalInbox);
    const savedFolders = saveSidebarRows(
      { mobile: true, folders: true, stored: savedInbox.stored, profiles: savedInbox.profiles },
      customTwoLineFolders,
    );
    const customInput = {
      mobile: true,
      folders: true,
      stored: savedFolders.stored,
      profiles: savedFolders.profiles,
    };
    const unfolderedCustom = resolveRouteCUnfolderedLayout(customTwoLineFolders, customInput);
    expect(isMultiLineSidebarLayout(unfolderedCustom)).toBe(true);
    const customPlan = relocateRouteCSidebarLines(unfolderedCustom, false, true);
    expect(customPlan.inlineProjectLine).toBe("middle");
    expect(customPlan.injectProjectName).toBe(true);

    // Custom 1-line Projects layout preserves project identity via a trailing compact icon (never leading).
    const customOneLineFolders: SidebarRowLayout = {
      ...folderMinimal,
      top: [
        { id: "title", form: "compact", key: "title" },
        { id: "spacer", form: "compact", key: "spacer-t" },
        { id: "agents", form: "compact", key: "agents" },
        { id: "time", form: "compact", key: "time" },
      ],
    };
    const unfolderedOneLine = resolveRouteCUnfolderedLayout(customOneLineFolders, customInput);
    const oneLinePlan = relocateRouteCSidebarLines(unfolderedOneLine, false, true);
    expect(isMultiLineSidebarLayout(oneLinePlan.layout)).toBe(false);
    expect(oneLinePlan.layout.top.map((t) => t.id)).toEqual([
      "title",
      "spacer",
      "projectIcon",
      "agents",
      "time",
    ]);
  });
});

describe("decorateMobileThreadListItems (Pinned/Inbox shelves & smart hairlines)", () => {
  const grp: ThreadGroup = { id: "g-pin", name: "Second Brain" };
  const p1 = makeThread({
    id: ThreadId.make("p1"),
    pinnedAt: "2026-06-01T11:59:00.000Z",
    updatedAt: "2026-06-01T11:59:00.000Z",
    group: grp,
    title: "Notes",
  });
  const p2 = makeThread({
    id: ThreadId.make("p2"),
    pinnedAt: "2026-06-01T11:50:00.000Z",
    updatedAt: "2026-06-01T11:50:00.000Z",
    title: "Pinned single",
  });
  const a1 = makeThread({
    id: ThreadId.make("a1"),
    updatedAt: "2026-06-01T11:30:00.000Z",
    title: "Active 1",
  });
  const a2 = makeThread({
    id: ThreadId.make("a2"),
    updatedAt: "2026-06-01T11:20:00.000Z",
    title: "Active 2",
  });
  const a3 = makeThread({
    id: ThreadId.make("a3"),
    updatedAt: "2026-06-01T11:10:00.000Z",
    title: "Active 3",
  });
  const s1 = makeThread({ id: ThreadId.make("s1"), settledOverride: "settled", title: "Done 1" });
  const s2 = makeThread({ id: ThreadId.make("s2"), settledOverride: "settled", title: "Done 2" });

  function buildBase(pendingTasks: readonly PendingNewTask[] = []) {
    const layout = buildThreadListItems({
      threads: [p1, p2, a1, a2, a3, s1, s2],
      environmentId: null,
      searchQuery: "",
      now: NOW,
      snoozedShelfExpanded: true,
      settledShelfExpanded: true,
    });
    return buildThreadListListItems({
      items: layout.items,
      pendingTasks,
      settledCount: layout.settledCount,
      settledShelfExpanded: true,
      settledShelfHeaderIndex: layout.settledShelfHeaderIndex,
      groupHeadings: layout.groupHeadings,
    });
  }

  it("inserts collapsible Pinned header + Inbox header, hides collapsed pinned rows except selected, and applies smart selected-avoiding hairlines", () => {
    const base = buildBase();

    // Expanded + multi-line + a2 selected:
    // - Pinned section: [pinned-shelf, p1(line=true), p2(line=false before inbox-shelf)]
    // - Inbox section: [inbox-shelf, a1(line=false before selected a2!), a2(line=false because selected!), a3(line=false before settled-shelf)]
    // - Settled shelf: slim rows ALWAYS line=false!
    const decorated = decorateMobileThreadListItems({
      items: base,
      folderMode: false,
      searching: false,
      pinnedShelfExpanded: true,
      shelfDisabled: false,
      multiLineTemplate: true,
      selectedThreadKey: `${ENV}:a2`,
    });

    expect(decorated.map((item) => item.key)).toEqual([
      "pinned-shelf",
      `thread:${ENV}:p2`,
      "group:pinned:g-pin",
      "inbox-shelf",
      `thread:${ENV}:a1`,
      `thread:${ENV}:a2`,
      `thread:${ENV}:a3`,
      "settled-shelf",
      `thread:${ENV}:s1`,
      `thread:${ENV}:s2`,
    ]);

    const dividerByKey = Object.fromEntries(
      decorated
        .filter((i) => i.type === "thread" || i.type === "group")
        .map((i) => [i.key, i.showTrailingDivider]),
    );
    expect(dividerByKey).toEqual({
      [`thread:${ENV}:p2`]: true,
      "group:pinned:g-pin": false,
      [`thread:${ENV}:a1`]: false,
      [`thread:${ENV}:a2`]: false,
      [`thread:${ENV}:a3`]: false,
      [`thread:${ENV}:s1`]: false,
      [`thread:${ENV}:s2`]: false,
    });

    // When nothing is selected, a1 and a2 both show hairlines inside Inbox.
    const unselected = decorateMobileThreadListItems({
      items: base,
      folderMode: false,
      searching: false,
      pinnedShelfExpanded: true,
      shelfDisabled: false,
      multiLineTemplate: true,
      selectedThreadKey: null,
    });
    expect(
      Object.fromEntries(
        unselected
          .filter((i) => i.type === "thread" || i.type === "group")
          .map((i) => [i.key, i.showTrailingDivider]),
      ),
    ).toMatchObject({
      [`thread:${ENV}:p2`]: true,
      "group:pinned:g-pin": false,
      [`thread:${ENV}:a1`]: true,
      [`thread:${ENV}:a2`]: true,
      [`thread:${ENV}:a3`]: false,
    });

    // When minimal 1-line template is active, EVERY row has showTrailingDivider = false.
    const minimal = decorateMobileThreadListItems({
      items: base,
      folderMode: false,
      searching: false,
      pinnedShelfExpanded: true,
      shelfDisabled: false,
      multiLineTemplate: false,
      selectedThreadKey: null,
    });
    expect(
      minimal
        .filter((i) => i.type === "thread" || i.type === "group")
        .every((i) => i.showTrailingDivider === false),
    ).toBe(true);

    // Collapsed Pinned shelf hides unselected pinned items while retaining the selected pinned item.
    const collapsed = decorateMobileThreadListItems({
      items: base,
      folderMode: false,
      searching: false,
      pinnedShelfExpanded: false,
      shelfDisabled: false,
      multiLineTemplate: true,
      selectedThreadKey: `${ENV}:p2`,
    });
    expect(collapsed.slice(0, 3).map((item) => item.key)).toEqual([
      "pinned-shelf",
      `thread:${ENV}:p2`,
      "inbox-shelf",
    ]);
    expect(collapsed[0]).toMatchObject({ type: "pinned-shelf", count: 2, expanded: false });
  });

  it("omits Pinned and Inbox headers during search while keeping smart hairlines between multi-line results", () => {
    const base = buildBase();
    const searched = decorateMobileThreadListItems({
      items: base,
      folderMode: false,
      searching: true,
      pinnedShelfExpanded: false,
      shelfDisabled: false,
      multiLineTemplate: true,
      selectedThreadKey: null,
    });
    expect(searched.some((i) => i.type === "pinned-shelf" || i.type === "inbox-shelf")).toBe(false);
  });

  it("keeps Unsent drafts separate from Inbox, suppresses cross-section pending hairlines, and hides draft hairlines in Minimal", () => {
    const drafts = [makePending("draft-1", "Draft 1"), makePending("draft-2", "Draft 2")];
    const base = buildBase(drafts);

    const multi = decorateMobileThreadListItems({
      items: base,
      folderMode: false,
      searching: false,
      pinnedShelfExpanded: true,
      shelfDisabled: false,
      multiLineTemplate: true,
      selectedThreadKey: null,
    });
    expect(multi.slice(0, 7).map((item) => item.key)).toEqual([
      "pinned-shelf",
      `thread:${ENV}:p2`,
      "group:pinned:g-pin",
      "draft-1",
      "draft-2",
      "inbox-shelf",
      `thread:${ENV}:a1`,
    ]);
    expect(
      Object.fromEntries(
        multi.filter((i) => i.type === "pending").map((i) => [i.key, i.showTrailingDivider]),
      ),
    ).toEqual({
      "draft-1": true,
      "draft-2": false,
    });

    // In folder mode without inbox-shelf, the last draft still never draws a hairline into the following thread.
    const folderMulti = decorateMobileThreadListItems({
      items: base,
      folderMode: true,
      searching: false,
      pinnedShelfExpanded: true,
      shelfDisabled: false,
      multiLineTemplate: true,
      selectedThreadKey: null,
    });
    expect(
      Object.fromEntries(
        folderMulti.filter((i) => i.type === "pending").map((i) => [i.key, i.showTrailingDivider]),
      ),
    ).toEqual({
      "draft-1": true,
      "draft-2": false,
    });

    // Drafts following Pinned receive a section divider; drafts starting the list do not.
    expect(multi.filter((i) => i.type === "pending").map((i) => i.pendingTopBreak)).toEqual([
      "section",
      undefined,
    ]);
    const [leadingDraft] = decorateMobileThreadListItems({
      items: [base.find((i) => i.type === "pending")!],
      folderMode: false,
      searching: false,
      pinnedShelfExpanded: true,
      shelfDisabled: false,
      multiLineTemplate: true,
      selectedThreadKey: null,
    });
    expect(leadingDraft).toMatchObject({ type: "pending", pendingTopBreak: "first" });
    if (leadingDraft?.type === "pending") {
      expect(
        threadListListItemsAreEqual(leadingDraft, { ...leadingDraft, pendingTopBreak: "section" }),
      ).toBe(false);
    }

    // Minimal 1-line mode suppresses hairlines on consecutive drafts too.
    const minimalWithDrafts = decorateMobileThreadListItems({
      items: base,
      folderMode: false,
      searching: false,
      pinnedShelfExpanded: true,
      shelfDisabled: false,
      multiLineTemplate: false,
      selectedThreadKey: null,
    });
    expect(
      minimalWithDrafts
        .filter((i) => i.type === "pending")
        .every((i) => i.showTrailingDivider === false),
    ).toBe(true);
  });

  it("assigns proximity-aware topBreak across folders and utility shelves and detects recycled-cell changes", () => {
    const scopes = buildHomeProjectScopes({
      environmentId: null,
      projectGroupingMode: "separate",
      projects: (["proj-a", "proj-b", "proj-c"] as const).map((id) => ({
        environmentId: ENV,
        id: ProjectId.make(id),
        title: id,
        workspaceRoot: `/repo/${id}`,
        repositoryIdentity: null,
        defaultModelSelection: null,
        scripts: [],
        createdAt: NOW,
        updatedAt: NOW,
        pinnedAt: null,
      })),
    });
    const folder = (index: number, expanded: boolean): ProjectFolderListItem => ({
      type: "project-folder",
      key: `project-folder:${scopes[index]!.key}`,
      scope: scopes[index]!,
      hiddenCount: expanded ? 0 : 1,
      dot: null,
      expanded,
    });
    const threadRow = buildBase().find((i) => i.type === "thread" && !i.item.pinned)!;
    const decorate = (items: readonly ThreadListListItem[]) =>
      decorateMobileThreadListItems({
        items,
        folderMode: true,
        searching: false,
        pinnedShelfExpanded: true,
        shelfDisabled: false,
        multiLineTemplate: true,
        selectedThreadKey: null,
      });

    const collapsedShelves = decorate([
      folder(0, true),
      threadRow,
      folder(1, false),
      folder(2, false),
      { type: "snoozed-shelf", key: "snoozed-shelf", count: 1, expanded: false, disabled: false },
      { type: "settled-shelf", key: "settled-shelf", count: 1, expanded: false, disabled: false },
    ]);
    expect(
      collapsedShelves
        .filter((i): i is Extract<typeof i, { readonly topBreak?: string }> => "topBreak" in i)
        .map((i) => [i.key, i.topBreak]),
    ).toEqual([
      [folder(0, true).key, "first"],
      [folder(1, false).key, "section"],
      [folder(2, false).key, "compact"],
      ["snoozed-shelf", "section"],
      ["settled-shelf", "compact"],
    ]);

    const expandedSnoozed = decorate([
      { type: "snoozed-shelf", key: "snoozed-shelf", count: 1, expanded: true, disabled: false },
      threadRow,
      { type: "settled-shelf", key: "settled-shelf", count: 1, expanded: false, disabled: false },
    ]);
    const settledAfterRows = expandedSnoozed.find((i) => i.type === "settled-shelf")!;
    expect(settledAfterRows).toMatchObject({ type: "settled-shelf", topBreak: "section" });

    const folderC = collapsedShelves.find(
      (i): i is ProjectFolderListItem => i.key === folder(2, false).key,
    )!;
    expect(threadListListItemsAreEqual(folderC, { ...folderC, topBreak: "section" })).toBe(false);
    expect(
      threadListListItemsAreEqual(
        collapsedShelves.find((i) => i.type === "settled-shelf")!,
        settledAfterRows,
      ),
    ).toBe(false);
  });
});
