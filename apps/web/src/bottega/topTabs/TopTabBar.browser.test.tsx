/**
 * [INPUT]: TopTabBar, AppSidebarLayout, client settings test helpers, and mock entity stores.
 * [OUTPUT]: Focused browser tests covering desktop/mobile layout geometry, fixed control alignment, inbox/project tabs, and settled popover.
 * [POS]: Browser verification suite for apps/web/src/bottega/topTabs.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { WorkspaceTitlebarControls } from "../../components/chat/PanelLayoutControls";
import { SidebarInset } from "../../components/ui/sidebar";
import { WorkspacePageHeader } from "../../components/WorkspacePageHeader";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
} from "../../hooks/useSettings";
import { useUiStateStore } from "../../uiStateStore";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";

const envId = EnvironmentId.make("env-1");
const projA = ProjectId.make("proj-a");
const projB = ProjectId.make("proj-b");

function makeProject(id: ProjectId, title: string): EnvironmentProject {
  return {
    environmentId: envId,
    id,
    title,
    workspaceRoot: `/workspace/${id}`,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    archivedAt: null,
    pinned: false,
    isScratch: false,
  } as unknown as EnvironmentProject;
}

function makeProjectGroup(project: EnvironmentProject): SidebarProjectSnapshot {
  return {
    ...project,
    projectKey: `${project.environmentId}:${project.id}`,
    displayName: project.title,
    memberProjects: [project],
    memberProjectRefs: [{ environmentId: project.environmentId, projectId: project.id }],
    archived: false,
    pinned: false,
  } as unknown as SidebarProjectSnapshot;
}

function makeThread(
  id: string,
  projectId: ProjectId,
  title: string,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return {
    environmentId: envId,
    id: ThreadId.make(id),
    projectId,
    title,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    latestTurnCompletedAt: null,
    lastVisitedAt: null,
    archivedAt: null,
    deletedAt: null,
    pinnedAt: null,
    pinOrderKey: null,
    activeOrderKey: null,
    settledOverride: null,
    snoozedAt: null,
    snoozedUntil: null,
    runtime: null,
    latestRun: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    pendingBackgroundTasks: [],
    pullRequests: [],
    providerInstanceHistory: [],
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      sideChat: false,
      workflowStep: false,
    },
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

const mockState = vi.hoisted(() => ({
  projects: [] as EnvironmentProject[],
  projectGroups: [] as SidebarProjectSnapshot[],
  threads: [] as EnvironmentThreadShell[],
  settleThread: vi.fn(),
  unsettleThread: vi.fn(),
  unsnoozeThread: vi.fn(),
}));

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const keybindings = compileResolvedKeybindingsConfig([
    { key: "mod+b", command: "sidebar.toggle", when: "!terminalFocus" },
    { key: "alt+arrowup", command: "thread.previous" },
    { key: "alt+arrowdown", command: "thread.next" },
    { key: "alt+2", command: "thread.jump.2" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});

vi.mock(import("../../components/Sidebar"), () => ({ default: (() => null) as never }));

vi.mock(import("../../state/entities"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useProjects: () => mockState.projects,
    useQuietThreadShells: () => mockState.threads,
    useThreadShell: (
      ref: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId } | null,
    ) =>
      ref === null
        ? null
        : (mockState.threads.find(
            (t) => t.environmentId === ref.environmentId && t.id === ref.threadId,
          ) ?? null),
    readThreadShell: (
      ref: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId } | null,
    ) =>
      ref === null
        ? null
        : (mockState.threads.find(
            (t) => t.environmentId === ref.environmentId && t.id === ref.threadId,
          ) ?? null),
    useServerConfigs: () => new Map([[envId, {} as never]]),
    useDelegatedUnderParent: () => new Set<string>(),
    useAllEnvironmentProjectSnapshotsReady: () => true,
  };
});

vi.mock(import("../../hooks/useSidebarProjectGroups"), () => ({
  useSidebarProjectGroups: () => mockState.projectGroups,
}));

vi.mock(import("../../hooks/useThreadActions"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useThreadActions: (() => ({
      settleThread: mockState.settleThread,
      unsettleThread: mockState.unsettleThread,
      snoozeThread: vi.fn(),
      unsnoozeThread: mockState.unsnoozeThread,
      pinThread: vi.fn(),
      unpinThread: vi.fn(),
      confirmAndUnpinThread: vi.fn(),
      setThreadAutoSettle: vi.fn(),
      turnThreadIntoProject: vi.fn(),
      reorderPinnedThread: vi.fn(),
      reorderActiveThread: vi.fn(),
      markThreadUnread: vi.fn(),
      archiveThread: vi.fn(),
      unarchiveThread: vi.fn(),
      deleteThread: vi.fn(),
      confirmAndDeleteThread: vi.fn(),
    })) as never,
  };
});

vi.mock(import("../../state/olderSettledShelf"), () => ({
  useOlderSettledShelf: () => ({
    environments: new Map(),
    visibleCount: 25,
    pages: new Map(),
    loading: false,
    failed: false,
    grow: () => {},
    isListed: () => true,
    unloadedCount: () => 0,
    retry: () => {},
  }),
  useOlderSettledShelfGrowth: () => {},
}));

vi.mock(import("./TopTabAppsMenu"), () => ({
  TopTabAppsMenu: () => (
    <button type="button" data-top-tab-apps="">
      Apps
    </button>
  ),
}));

vi.mock(import("../../components/sidebar/SidebarUpdatePill"), () => ({
  SidebarUpdatePill: (() => null) as never,
}));

import { AppSidebarLayout } from "../../components/AppSidebarLayout";

function setupFixture(options: { topTabBarEnabled: boolean; boringSidebarEnabled?: boolean }) {
  __resetClientSettingsPersistenceForTests();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    topTabBarEnabled: options.topTabBarEnabled,
    boringSidebarEnabled: options.boringSidebarEnabled ?? false,
  });
  const projectA = makeProject(projA, "Bottega");
  const projectB = makeProject(projB, "Website");
  mockState.projects = [projectA, projectB];
  mockState.projectGroups = [makeProjectGroup(projectA), makeProjectGroup(projectB)];
  mockState.threads = [
    makeThread("pin-1", projA, "Design System", {
      pinnedAt: "2026-12-01T00:00:00.000Z",
      pinOrderKey: "a",
    }),
    makeThread("act-1", projA, "Landing Hero", { updatedAt: "2026-12-05T10:00:00.000Z" }),
    makeThread("act-2", projA, "Sidebar Polish", { updatedAt: "2026-12-05T09:00:00.000Z" }),
    makeThread("act-3", projA, "Artifact Preview", { updatedAt: "2026-12-05T08:00:00.000Z" }),
    makeThread("act-4", projA, "Settings Audit", { updatedAt: "2026-12-05T07:00:00.000Z" }),
    makeThread("act-5", projB, "Docs Refresh", { updatedAt: "2026-12-05T06:00:00.000Z" }),
    makeThread("set-1", projA, "Old Release", {
      settledOverride: "settled",
      updatedAt: "2026-12-04T06:00:00.000Z",
    }),
  ];
  mockState.settleThread.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
  mockState.unsettleThread.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
  mockState.unsnoozeThread.mockReset().mockResolvedValue({ _tag: "Success", value: undefined });
  useUiStateStore.setState({
    sidebarProjectScopeKeys: [],
    projectExpandedById: {
      [`${envId}:${projA}`]: true,
      [`${envId}:${projB}`]: true,
    },
  });
  useComposerDraftStore.setState({
    draftsByThreadKey: {},
    draftThreadsByThreadKey: {},
    logicalProjectDraftThreadKeyByLogicalProjectKey: {},
  });
}

describe("TopTabBar", () => {
  it("replaces the desktop left sidebar, gives full width to the card, and aligns card controls", async () => {
    setupFixture({ topTabBarEnabled: true });
    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset>
          <WorkspaceTitlebarControls
            showMaximizeControl={false}
            rightPanelOpen={false}
            animationsActive={false}
            maximized={false}
            onToggleMaximized={() => {}}
            maximizeShortcutLabel={null}
          >
            <button type="button" className="size-7">
              Panel
            </button>
          </WorkspaceTitlebarControls>
          <WorkspacePageHeader>
            <span>Bottega / Landing Hero</span>
          </WorkspacePageHeader>
        </SidebarInset>
      </AppSidebarLayout>,
    );

    const bar = screen.container.querySelector('[data-slot="top-tab-bar"]')!;
    const card = screen.container.querySelector('[data-slot="sidebar-inset"]')!;
    expect(bar).not.toBeNull();
    expect(screen.container.querySelector('[data-slot="sidebar-gap"]')).toBeNull();
    expect(screen.container.querySelector("[data-sidebar-control] button")).toBeNull();

    const barRect = bar.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    expect(cardRect.width).toBeGreaterThanOrEqual(1270);
    expect(Math.abs(cardRect.top - barRect.bottom)).toBeLessThanOrEqual(1);

    const centerY = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return rect.top + rect.height / 2;
    };
    const headerTitle = screen.getByText("Bottega / Landing Hero").element();
    const rightControl = screen.getByRole("button", { name: "Panel" }).element();
    expect(Math.abs(centerY(headerTitle) - centerY(rightControl))).toBeLessThanOrEqual(2);
    expect(rightControl.getBoundingClientRect().top).toBeGreaterThanOrEqual(barRect.bottom);
  });

  it("renders controls in the horizontal sidebar order and lists settled threads in the right popover", async () => {
    setupFixture({ topTabBarEnabled: true, boringSidebarEnabled: false });
    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset />
      </AppSidebarLayout>,
    );

    const projectsBtn = screen.container.querySelector("[data-top-tab-projects]")!;
    const searchBtn = screen.container.querySelector("[data-top-tab-search]")!;
    const appsBtn = screen.container.querySelector("[data-top-tab-apps]")!;
    const pinnedGroup = screen.container.querySelector("[data-top-tab-pinned]")!;
    const newThreadBtn = screen.container.querySelector("[data-top-tab-new-thread]")!;
    const settledBtn = screen.container.querySelector("[data-top-tab-settled-trigger]")!;

    expect(projectsBtn.getBoundingClientRect().left).toBeLessThan(
      searchBtn.getBoundingClientRect().left,
    );
    expect(searchBtn.getBoundingClientRect().left).toBeLessThan(
      appsBtn.getBoundingClientRect().left,
    );
    expect(appsBtn.getBoundingClientRect().left).toBeLessThan(
      pinnedGroup.getBoundingClientRect().left,
    );
    expect(pinnedGroup.getBoundingClientRect().right).toBeLessThan(
      newThreadBtn.getBoundingClientRect().left,
    );
    expect(newThreadBtn.getBoundingClientRect().right).toBeLessThan(
      settledBtn.getBoundingClientRect().left,
    );

    await userEvent.click(page.elementLocator(settledBtn));
    await expect.element(page.getByText("Old Release")).toBeVisible();
  });

  it("groups threads into collapsible project capsules with +k overflow in project folders mode", async () => {
    setupFixture({ topTabBarEnabled: true, boringSidebarEnabled: true });
    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset />
      </AppSidebarLayout>,
    );

    const groupA = screen.container.querySelector(
      `[data-top-tab-project-group="${envId}:${projA}"]`,
    )!;
    expect(groupA.querySelectorAll('[data-top-tab-item="grouped"]')).toHaveLength(3);

    const overflowBtn = screen.container.querySelector(
      `[data-top-tab-project-overflow="${envId}:${projA}"]`,
    )!;
    expect(overflowBtn.textContent).toContain("+1");

    await userEvent.click(page.elementLocator(overflowBtn));
    await expect.element(page.getByText("Settings Audit")).toBeVisible();
    await userEvent.keyboard("{Escape}");

    const capsuleBtn = screen.container.querySelector(
      `[data-top-tab-project-capsule="${envId}:${projA}"]`,
    )!;
    await userEvent.click(page.elementLocator(capsuleBtn));
    await vi.waitFor(() =>
      expect(groupA.querySelectorAll('[data-top-tab-item="grouped"]')).toHaveLength(0),
    );
  });

  it("falls back to the mobile sidebar sheet on narrow viewports", async () => {
    setupFixture({ topTabBarEnabled: true });
    await page.viewport(390, 844);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset />
      </AppSidebarLayout>,
    );

    expect(screen.container.querySelector('[data-slot="top-tab-bar"]')).toBeNull();
    expect(screen.container.querySelector("[data-sidebar-control] button")).not.toBeNull();
  });

  it("renders unpromoted drafts with user content stably without re-render loops", async () => {
    setupFixture({ topTabBarEnabled: true, boringSidebarEnabled: false });
    const draftId = DraftId.make("draft-top-tab-1");
    useComposerDraftStore
      .getState()
      .setProjectDraftThreadId(scopeProjectRef(envId, projA), draftId);
    useComposerDraftStore.getState().setPrompt(draftId, "Refine artifact canvas toolbar");

    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset />
      </AppSidebarLayout>,
    );

    const draftBtn = screen.container.querySelector(`[data-top-tab-draft="${draftId}"]`);
    expect(draftBtn).not.toBeNull();
    expect(draftBtn?.textContent).toContain("Refine artifact canvas toolbar");
  });

  it("navigates across top tabs via thread.next, thread.previous, and thread.jump shortcuts", async () => {
    setupFixture({ topTabBarEnabled: true, boringSidebarEnabled: false });
    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset />
      </AppSidebarLayout>,
    );

    const navigateSpy = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined as never);

    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "2", altKey: true, bubbles: true, cancelable: true }),
    );
    expect(navigateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        to: "/$environmentId/$threadId",
        params: { environmentId: envId, threadId: "act-1" },
      }),
    );

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(navigateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        to: "/$environmentId/$threadId",
        params: { environmentId: envId, threadId: "pin-1" },
      }),
    );

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowUp",
        altKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(navigateSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        to: "/$environmentId/$threadId",
        params: { environmentId: envId, threadId: "act-5" },
      }),
    );
  });
});
