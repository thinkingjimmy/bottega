/**
 * [INPUT]: TopTabBar, AppSidebarLayout, client settings test helpers, and mock entity stores.
 * [OUTPUT]: Focused browser tests covering desktop/mobile layout geometry, fixed control alignment, inbox/project tabs, and settled popover.
 * [POS]: Browser verification suite for apps/web/src/bottega/topTabs.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentListIssue } from "@t3tools/client-runtime/bottega/environment-availability";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { baseTableDraftLogicalKey } from "../base/baseChatStore.logic";
import { workspaceFrameProps } from "../sidebar/workspaceFrame";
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
const projC = ProjectId.make("proj-c");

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
    branch: null,
    worktreePath: null,
    modelSelection: {
      provider: "codex",
      instanceId: "codex",
      model: "gpt-5.4",
    },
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
    settledAt: null,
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
  environmentAvailabilityById: new Map<EnvironmentId, EnvironmentListIssue>(),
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
    { key: "mod+shift+p", command: "thread.pin" },
    { key: "mod+shift+s", command: "thread.settle" },
  ]);
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(keybindings) };
});

vi.mock(import("../../components/Sidebar"), async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    default: (() => null) as never,
    sidebarProviderEntriesAtom: Atom.make(new Map()) as never,
  };
});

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
    readEnvironmentServerConfigLoaded: () => true,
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

vi.mock(import("../../state/environments"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useEnvironmentAvailabilityById: () => mockState.environmentAvailabilityById,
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
  useOlderSettledShelfGrowth: () => false,
}));

vi.mock(import("./TopTabAppsMenu"), () => ({
  TopTabAppsMenu: () => (
    <button type="button" data-top-tab-apps="">
      Apps
    </button>
  ),
}));

vi.mock(import("../../components/sidebar/SidebarUpdatePill"), () => ({
  SidebarUpdatePill: (() => (
    <li className="shrink-0">
      <button type="button" data-top-tab-update-btn="" className="size-7">
        Update
      </button>
    </li>
  )) as never,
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
  mockState.environmentAvailabilityById = new Map();
  mockState.threads = [
    makeThread("pin-1", projA, "Design System", {
      pinnedAt: "2026-12-01T00:00:00.000Z",
      pinOrderKey: "a",
    }),
    makeThread("act-1", projA, "Landing Hero", {
      branch: "feat/top-tabs",
      updatedAt: "2026-12-05T10:00:00.000Z",
    }),
    makeThread("act-2", projA, "Sidebar Polish", { updatedAt: "2026-12-05T09:00:00.000Z" }),
    makeThread("act-3", projA, "Artifact Preview", { updatedAt: "2026-12-05T08:00:00.000Z" }),
    makeThread("act-4", projA, "Settings Audit", { updatedAt: "2026-12-05T07:00:00.000Z" }),
    makeThread("act-5", projB, "Docs Refresh", { updatedAt: "2026-12-05T06:00:00.000Z" }),
    makeThread("set-1", projA, "Old Release", {
      settledOverride: "settled",
      settledAt: "2026-12-04T06:00:00.000Z",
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

    // macOS desktop traffic lights sit centered on --workspace-window-topbar-height / 2 (26px).
    const frame = screen.container.querySelector<HTMLElement>('[data-workspace-top-tabs="true"]')!;
    const macFrame = workspaceFrameProps(
      { active: false, durationMs: 0 },
      { active: true, isElectron: true, isMacosDesktop: true, settingsOpen: false },
    );
    const macTopTabsHeight = (macFrame.style as Record<string, string>)[
      "--workspace-top-tabs-height"
    ]!;
    frame.style.setProperty("--workspace-top-tabs-height", macTopTabsHeight);

    const projectsBtn = screen.container.querySelector("[data-top-tab-projects]")!;
    const firstTab = screen.container.querySelector('[data-top-tab-item="tab"]')!;
    expect(Math.abs(centerY(projectsBtn) - 26)).toBeLessThanOrEqual(1);
    expect(Math.abs(centerY(firstTab) - 26)).toBeLessThanOrEqual(1);
    expect(Math.abs(centerY(headerTitle) - centerY(rightControl))).toBeLessThanOrEqual(2);
    expect(rightControl.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      bar.getBoundingClientRect().bottom,
    );
  });

  it("renders controls in the horizontal sidebar order and lists settled threads in the right popover", async () => {
    setupFixture({ topTabBarEnabled: true, boringSidebarEnabled: false });
    mockState.threads.push(
      makeThread("work-1", projA, "Background Build", {
        runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
        updatedAt: "2026-12-05T11:00:00.000Z",
      }),
      makeThread("snz-1", projB, "Deferred Follow-up", {
        snoozedAt: "2026-12-04T06:00:00.000Z",
        snoozedUntil: "2099-01-01T00:00:00.000Z",
        updatedAt: "2026-12-04T06:00:00.000Z",
      }),
      ...Array.from({ length: 14 }, (_, index) =>
        makeThread(`set-extra-${index + 2}`, projA, `Archived Thread ${index + 2}`, {
          settledOverride: "settled",
          settledAt: `2026-12-03T${String(index).padStart(2, "0")}:00:00.000Z`,
          updatedAt: `2026-12-03T${String(index).padStart(2, "0")}:00:00.000Z`,
        }),
      ),
    );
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
    const settingsBtn = screen.container.querySelector("[data-top-tab-settings]")!;
    const updateBtn = screen.container.querySelector("[data-top-tab-update-btn]")!;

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
    expect(settledBtn.getBoundingClientRect().right).toBeLessThan(
      settingsBtn.getBoundingClientRect().left,
    );
    expect(settingsBtn.getBoundingClientRect().right).toBeLessThan(
      updateBtn.getBoundingClientRect().left,
    );
    expect(screen.container.querySelectorAll("[data-top-tab-strip] .w-px")).toHaveLength(0);

    await userEvent.click(page.elementLocator(settledBtn));
    await expect.element(page.getByText("Deferred Follow-up")).toBeVisible();
    await expect.element(page.getByText("Old Release")).toBeVisible();

    const popup = document.querySelector('[data-slot="popover-popup"]')!;
    const scrollbar = popup.querySelector(
      '[data-slot="scroll-area-scrollbar"][data-orientation="vertical"]',
    );
    expect(scrollbar).not.toBeNull();
    const row = popup.querySelector("[data-top-tab-settled-list] li")!;
    const popupRect = popup.getBoundingClientRect();
    const scrollbarRect = scrollbar!.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    expect(popupRect.right - scrollbarRect.right).toBeLessThanOrEqual(4);
    expect(scrollbarRect.left - rowRect.right).toBeGreaterThanOrEqual(3);

    const snoozedRowEl = page
      .getByText("Deferred Follow-up", { exact: true })
      .element()
      .closest("li")!;
    const settledRowEl = page.getByText("Old Release", { exact: true }).element().closest("li")!;
    const settledTimeEl = settledRowEl.querySelector("[data-top-tab-settled-time]")!;
    const unsettleBtn = settledRowEl.querySelector<HTMLButtonElement>(
      "[data-top-tab-settled-action]",
    )!;
    const wakeBtn = snoozedRowEl.querySelector<HTMLButtonElement>("[data-top-tab-settled-action]")!;
    expect(settledTimeEl).not.toBeNull();
    expect(unsettleBtn).not.toBeNull();
    expect(wakeBtn).not.toBeNull();
    await vi.waitFor(() => {
      expect(settledTimeEl.checkVisibility({ opacityProperty: true })).toBe(true);
      expect(unsettleBtn.checkVisibility({ opacityProperty: true })).toBe(false);
    });
    await userEvent.hover(page.elementLocator(settledRowEl));
    await vi.waitFor(() => {
      expect(unsettleBtn.checkVisibility({ opacityProperty: true })).toBe(true);
      expect(settledTimeEl.checkVisibility({ opacityProperty: true })).toBe(false);
    });
    await userEvent.click(page.elementLocator(unsettleBtn));
    expect(mockState.unsettleThread).toHaveBeenCalledWith({
      environmentId: envId,
      threadId: ThreadId.make("set-1"),
    });
    await userEvent.hover(page.elementLocator(snoozedRowEl));
    await vi.waitFor(() => {
      expect(wakeBtn.checkVisibility({ opacityProperty: true })).toBe(true);
    });
    await userEvent.click(page.elementLocator(wakeBtn));
    expect(mockState.unsnoozeThread).toHaveBeenCalledWith({
      environmentId: envId,
      threadId: ThreadId.make("snz-1"),
    });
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
    expect(screen.container.querySelectorAll("[data-top-tab-strip] .w-px")).toHaveLength(0);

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
    const baseDraftId = DraftId.make("draft-base-table-1");
    useComposerDraftStore
      .getState()
      .setLogicalProjectDraftThreadId(
        baseTableDraftLogicalKey(envId, projA, { tableId: "tbl-ledger" }),
        scopeProjectRef(envId, projA),
        baseDraftId,
      );
    useComposerDraftStore.getState().setPrompt(baseDraftId, "Base-only draft prompt");

    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset />
      </AppSidebarLayout>,
    );

    const draftBtn = screen.container.querySelector(`[data-top-tab-draft="${draftId}"]`);
    expect(draftBtn).not.toBeNull();
    expect(draftBtn?.textContent).toContain("Refine artifact canvas toolbar");
    expect(screen.container.querySelector(`[data-top-tab-draft="${baseDraftId}"]`)).toBeNull();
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

  it("keeps tab positions, widths, and labels stationary when switching active tabs", async () => {
    setupFixture({ topTabBarEnabled: true, boringSidebarEnabled: false });
    await page.viewport(1280, 800);

    const rootRoute = createRootRoute({
      component: () => (
        <AppSidebarLayout>
          <SidebarInset>
            <Outlet />
          </SidebarInset>
        </AppSidebarLayout>
      ),
    });
    const threadRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/$environmentId/$threadId",
      component: () => null,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([threadRoute]),
      history: createMemoryHistory({ initialEntries: [`/${envId}/act-1`] }),
      disableGlobalCatchBoundary: true,
    });

    // Uses a custom route tree with /$environmentId/$threadId so clicking tabs switches active route params.
    await using screen = await render(<RouterProvider router={router} />, { router: false });

    const measure = () => {
      const tabs = [...screen.container.querySelectorAll('[data-top-tab-item="tab"]')];
      const [tab1, tab2, tab3] = tabs;
      const tab2Label = screen.getByText("Sidebar Polish").element();
      const plusBtn = screen.container.querySelector("[data-top-tab-new-thread]")!;
      const rect = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, width: r.width, centerY: r.top + r.height / 2 };
      };
      return {
        tab1: rect(tab1!),
        tab2: rect(tab2!),
        tab2Label: rect(tab2Label),
        tab3: rect(tab3!),
        plus: rect(plusBtn),
      };
    };

    await vi.waitFor(() => {
      const tabs = screen.container.querySelectorAll('[data-top-tab-item="tab"]');
      expect(tabs[0]?.getAttribute("data-top-tab-active")).toBe("true");
    });

    const initialTabs = screen.container.querySelectorAll('[data-top-tab-item="tab"]');
    expect(initialTabs[0]?.querySelector('[data-top-tab-action="settle"]')).not.toBeNull();
    expect(initialTabs[1]?.querySelector('[data-top-tab-action="settle"]')).toBeNull();

    const before = measure();
    await userEvent.click(screen.getByText("Sidebar Polish"));
    await vi.waitFor(() => {
      const tabs = screen.container.querySelectorAll('[data-top-tab-item="tab"]');
      expect(tabs[1]?.getAttribute("data-top-tab-active")).toBe("true");
    });

    const switchedTabs = screen.container.querySelectorAll('[data-top-tab-item="tab"]');
    expect(switchedTabs[0]?.querySelector('[data-top-tab-action="settle"]')).toBeNull();
    expect(switchedTabs[1]?.querySelector('[data-top-tab-action="settle"]')).not.toBeNull();

    const after = measure();
    expect(Math.abs(after.tab1.left - before.tab1.left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.tab1.width - before.tab1.width)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.tab2.left - before.tab2.left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.tab2.width - before.tab2.width)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.tab2Label.left - before.tab2Label.left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.tab2Label.centerY - before.tab2Label.centerY)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.tab3.left - before.tab3.left)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.plus.left - before.plus.left)).toBeLessThanOrEqual(0.5);

    // Hovering a top tab opens the same rich glass ThreadHoverCard used in the sidebar (showing branch & project rows).
    await userEvent.hover(screen.getByText("Landing Hero"));
    await expect.element(page.getByText("feat/top-tabs")).toBeVisible();
  });

  it("shows compact host indicators and accessible labels on offline and connecting tabs while suppressing stale working dots", async () => {
    setupFixture({ topTabBarEnabled: true, boringSidebarEnabled: false });
    const offlineEnvId = EnvironmentId.make("env-offline");
    const connectingEnvId = EnvironmentId.make("env-connecting");
    const offEnvId = EnvironmentId.make("env-remote-off");
    const offlineProject = { ...makeProject(projA, "Offline App"), environmentId: offlineEnvId };
    const connectingProject = {
      ...makeProject(projB, "Connecting App"),
      environmentId: connectingEnvId,
    };
    const offProject = { ...makeProject(projC, "Off App"), environmentId: offEnvId };
    mockState.projects = [offlineProject, connectingProject, offProject];
    mockState.projectGroups = [
      makeProjectGroup(offlineProject),
      makeProjectGroup(connectingProject),
      makeProjectGroup(offProject),
    ];
    mockState.environmentAvailabilityById = new Map<EnvironmentId, EnvironmentListIssue>([
      [offlineEnvId, "offline"],
      [connectingEnvId, "connecting"],
      [offEnvId, "remoteControlOff"],
    ]);
    mockState.threads = [
      makeThread("tab-offline-idle", projA, "Idle Offline Tab", {
        environmentId: offlineEnvId,
        connectionPhase: "reconnecting",
      }),
      makeThread("tab-offline-working", projA, "Stale Working Offline Tab", {
        environmentId: offlineEnvId,
        connectionPhase: "reconnecting",
        runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      }),
      makeThread("tab-offline-approval", projA, "Approval Offline Tab", {
        environmentId: offlineEnvId,
        connectionPhase: "reconnecting",
        hasPendingApprovals: true,
        runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      }),
      makeThread("tab-connecting", projB, "Connecting Tab", {
        environmentId: connectingEnvId,
        connectionPhase: "connecting",
      }),
      makeThread("tab-remote-off-running", projC, "Running Off Tab", {
        environmentId: offEnvId,
        connectionPhase: "reconnecting",
        runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
      }),
    ];

    await page.viewport(1280, 800);
    await using screen = await render(
      <AppSidebarLayout>
        <SidebarInset>
          <WorkspacePageHeader title="Test" />
        </SidebarInset>
      </AppSidebarLayout>,
    );

    const idleOfflineBtn = screen.getByRole("button", { name: /Idle Offline Tab.*Offline/ });
    const staleWorkingBtn = screen.getByRole("button", {
      name: /Stale Working Offline Tab.*Offline/,
    });
    const approvalOfflineBtn = screen.getByRole("button", {
      name: /Approval Offline Tab.*Pending Approval.*Offline/,
    });
    const connectingBtn = screen.getByRole("button", { name: /Connecting Tab.*Connecting/ });

    await expect.element(idleOfflineBtn).toBeVisible();
    await expect.element(staleWorkingBtn).toBeVisible();
    await expect.element(approvalOfflineBtn).toBeVisible();
    await expect.element(connectingBtn).toBeVisible();

    expect(
      idleOfflineBtn.element().querySelector('[data-top-tab-host-status="offline"]'),
    ).not.toBeNull();
    expect(
      staleWorkingBtn.element().querySelector('[data-top-tab-host-status="offline"]'),
    ).not.toBeNull();
    expect(staleWorkingBtn.element().querySelector(".animate-status-pulse")).toBeNull();
    expect(
      approvalOfflineBtn.element().querySelector('[data-top-tab-host-status="offline"]'),
    ).not.toBeNull();
    expect(
      connectingBtn.element().querySelector('[data-top-tab-host-status="connecting"]'),
    ).not.toBeNull();

    // A running thread on a computer whose remote control is off names the reason exactly
    // once — the live status is gone and the duplicate-label guard does not eat the reason.
    const runningOffBtn = screen.getByRole("button", {
      name: /^Running Off Tab.*Remote control off/,
    });
    await expect.element(runningOffBtn).toBeVisible();
    const accessibleName = runningOffBtn.element().getAttribute("aria-label") ?? "";
    expect(accessibleName.match(/Remote control off/g)).toHaveLength(1);
    expect(accessibleName).not.toMatch(/Working/);
    expect(runningOffBtn.element().querySelector("[data-top-tab-host-status]")).toBeNull();
  });

  it("shows keyboard shortcuts in a top tab menu only when that exact thread is open, not when highlighted for a child thread", async () => {
    setupFixture({ topTabBarEnabled: true });
    const projectA = makeProject(projA, "Alpha");
    const parentThread = makeThread("parent-1", projA, "Parent Tab");
    const childThread = makeThread("child-1", projA, "Child Thread", {
      lineage: {
        parentThreadId: parentThread.id,
        relationshipToParent: "subagent",
        sideChat: false,
        workflowStep: false,
      } as EnvironmentThreadShell["lineage"],
    });
    mockState.projects = [projectA];
    mockState.projectGroups = [makeProjectGroup(projectA)];
    mockState.threads = [parentThread, childThread];

    const rootRoute = createRootRoute({
      component: () => (
        <AppSidebarLayout>
          <SidebarInset>
            <WorkspacePageHeader title="Test" />
            <Outlet />
          </SidebarInset>
        </AppSidebarLayout>
      ),
    });
    const threadRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/$environmentId/$threadId",
      component: () => null,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([threadRoute]),
      history: createMemoryHistory({ initialEntries: [`/${envId}/${childThread.id}`] }),
      disableGlobalCatchBoundary: true,
    });

    await page.viewport(1280, 800);
    // Uses a custom route tree with /$environmentId/$threadId so child and parent routes resolve against TopTabBar.
    await using screen = await render(<RouterProvider router={router} />, { router: false });

    const parentTab = screen.getByRole("button", { name: /^Parent Tab,/ });
    await expect.element(parentTab).toBeVisible();
    await expect.element(parentTab).toHaveAttribute("aria-current", "page");

    // Highlighted parent tab while child thread is open: menu must omit shortcuts.
    parentTab.element().dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 200,
        clientY: 36,
      }),
    );
    await expect.element(page.getByRole("menu")).toBeVisible();
    const childOpenQuickTile = document.querySelector<HTMLButtonElement>(
      "[data-context-menu-quick-action]:not(:disabled)",
    );
    expect(childOpenQuickTile).not.toBeNull();
    await userEvent.hover(childOpenQuickTile!);
    expect(document.querySelectorAll("[data-context-menu-quick-shortcut]")).toHaveLength(0);
    await userEvent.keyboard("{Escape}");

    // Exact route match on parent thread: menu advertises shortcuts for the open thread.
    await router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: envId, threadId: parentThread.id },
    });
    await expect.element(parentTab).toHaveAttribute("aria-current", "page");
    parentTab.element().dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        clientX: 200,
        clientY: 36,
      }),
    );
    await expect.element(page.getByRole("menu")).toBeVisible();
    const exactOpenQuickTile = document.querySelector<HTMLButtonElement>(
      "[data-context-menu-quick-action]:not(:disabled)",
    );
    expect(exactOpenQuickTile).not.toBeNull();
    await userEvent.hover(exactOpenQuickTile!);
    const shortcuts = [...document.querySelectorAll("[data-context-menu-quick-shortcut]")]
      .map((node) => node.textContent?.trim())
      .filter(Boolean);
    expect(shortcuts.length).toBeGreaterThan(0);
    await userEvent.keyboard("{Escape}");
  });
});
