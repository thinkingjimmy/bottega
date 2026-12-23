/**
 * [INPUT]: Synthetic thread-associated Artifacts, Base tables, Subagents, and active Devices in wide and narrow panels.
 * [OUTPUT]: Browser tests covering responsive 2-col/1-col grid adaptation, Base catalog RPC loading, and keyboard scroll-into-view / focus ownership.
 * [POS]: Verifies layout, Base catalog wiring, and keyboard scrolling behavior of RightPanelThreadLauncher in a real browser.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadSubagentOverviewRow } from "@t3tools/client-runtime/state/thread-subagents";
import {
  EnvironmentId,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  BOTTEGA_BASE_TOOLS,
  OpenArtifactId,
  type AppSummary,
} from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2ThreadShell,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { RightPanelTabs, type RightPanelTabsProps } from "~/components/RightPanelTabs";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { useThreadPopoutStore } from "~/threadPopoutStore";
import { render } from "../../../test/render";
import {
  RightPanelThreadLauncherSections,
  RightPanelThreadLauncherShell,
  type ThreadLauncherResourcesData,
} from "./RightPanelThreadLauncher";

const mockedCatalogAppList = vi.hoisted(() => {
  const atoms = new Map<string, Atom.Atom<AsyncResult.AsyncResult<readonly AppSummary[]>>>();
  return vi.fn(
    (params: {
      readonly input: { readonly projectId?: ProjectId; readonly baseCatalog?: boolean };
    }) => {
      const key = `${params.input.projectId ?? ""}:${params.input.baseCatalog === true}`;
      const existing = atoms.get(key);
      if (existing) return existing;
      const list: AppSummary[] = params.input.projectId
        ? [
            {
              projectId: params.input.projectId,
              appId: BOTTEGA_BASE_APP_ID,
              projectName: "Demo",
              name: "Base",
              description: "",
              icon: "table",
              pinned: false,
              builtIn: true,
              ...(params.input.baseCatalog
                ? {
                    baseTables: [{ name: "Tasks", description: "", pinned: false }],
                  }
                : {}),
            },
          ]
        : [];
      const atom = Atom.make(AsyncResult.success<readonly AppSummary[]>(list));
      atoms.set(key, atom);
      return atom;
    },
  );
});

const mockedTurnItems = vi.hoisted(() => ({
  current: [] as ReadonlyArray<{ readonly item: OrchestrationV2TurnItem }>,
}));

const mockedArchivedSnapshots = vi.hoisted(() => ({
  current: [] as ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly snapshot: { readonly threads: ReadonlyArray<OrchestrationV2ThreadShell> };
  }>,
}));

vi.mock("~/lib/archivedThreadsState", async (importOriginal) => {
  const original = await importOriginal<typeof import("~/lib/archivedThreadsState")>();
  return {
    ...original,
    useArchivedThreadSnapshots: (environmentIds: ReadonlyArray<EnvironmentId>) => ({
      snapshots: mockedArchivedSnapshots.current.filter((entry) =>
        environmentIds.includes(entry.environmentId),
      ),
      error: null,
      isLoading: false,
      refresh: () => {},
    }),
  };
});

vi.mock("../apps/appRpc", () => ({
  appList: mockedCatalogAppList,
  pinApp: { permissionAtom: () => Atom.make(false) },
  runAppCommand: vi.fn(),
  appDetail: vi.fn(),
  getAppAccess: vi.fn(),
  appErrors: vi.fn(),
  clearAppErrors: vi.fn(),
  appVersions: vi.fn(),
  restoreApp: vi.fn(),
  appAiSettings: vi.fn(),
  saveAppAiSettings: vi.fn(),
  appAiLog: vi.fn(),
  bridgeRpc: {},
}));

vi.mock("~/state/entities", async (importOriginal) => {
  const original = await importOriginal<typeof import("~/state/entities")>();
  return {
    ...original,
    useTimelineVisibleTurnItems: () => mockedTurnItems.current,
  };
});

const ENV_ID = EnvironmentId.make("environment-local");
const THREAD_ID = ThreadId.make("thread-launcher-1");
const CHILD_THREAD_ID = ThreadId.make("thread-subagent-1");
const PROJECT_ID = ProjectId.make("project-1");
const TARGET = {
  threadRef: scopeThreadRef(ENV_ID, THREAD_ID),
  projectId: PROJECT_ID,
};

function makeData(): ThreadLauncherResourcesData {
  const subagentRow = {
    key: "sub-1",
    depth: 0,
    parentThreadId: THREAD_ID,
    childThreadId: CHILD_THREAD_ID,
    subagent: null,
    rawSubagent: null,
    childShell: {
      id: CHILD_THREAD_ID,
      title: "Competitor Analysis",
      status: "running",
      activityRunStatus: "running",
      lineage: { relationshipToParent: "subagent", parentThreadId: THREAD_ID },
      creationSource: "web",
      providerInstanceId: "claude-default",
      modelSelection: {
        instanceId: "claude-default",
        provider: "claudeAgent",
        model: "claude-opus-4-6",
      },
      pendingRuntimeRequest: null,
      pendingBackgroundTasks: [],
    },
    workflowGroup: null,
    status: "running",
    active: true,
    subtreeActive: true,
    childCount: 0,
    startedAt: null,
    completedAt: null,
    updatedAt: null,
  } as unknown as ThreadSubagentOverviewRow;

  return {
    artifacts: [
      {
        key: "art_design000001",
        itemId: TurnItemId.make("item-art-1"),
        artifactId: OpenArtifactId.make("art_design000001"),
        artifactType: "design",
        title: "Third-column Layout",
      },
      {
        key: "art_doc000000001",
        itemId: TurnItemId.make("item-art-2"),
        artifactId: OpenArtifactId.make("art_doc000000001"),
        artifactType: "docs",
        title: "Q2 Feedback Summary",
      },
    ],
    baseTables: [
      {
        key: `${PROJECT_ID}:customer_feedback`,
        tableName: "customer_feedback",
        route: "table/customer_feedback",
        projectId: PROJECT_ID,
      },
      {
        key: `${PROJECT_ID}:release_roadmap`,
        tableName: "release_roadmap",
        route: "table/release_roadmap",
        projectId: PROJECT_ID,
      },
    ],
    subagentRows: [subagentRow],
    subagentsTotalCount: 3,
    sideChats: [],
    devices: [
      {
        key: JSON.stringify(["local", "sim-1"]),
        hostId: "local",
        deviceId: "sim-1",
        platform: "ios",
        name: "iPhone 16 Pro",
        version: "iOS 18.2",
        hostLabel: "Local",
      },
    ],
    providers: [],
    providersByEnvironment: new Map(),
    hasAny: true,
  };
}

describe("RightPanelThreadLauncherSections", () => {
  it("switches between 2 columns when wide and 1 column when narrow, and omits All on Base", async () => {
    const data = makeData();
    const noop = () => {};

    await using wideScreen = await render(
      <div className="@container/launcher w-[440px]">
        <RightPanelThreadLauncherSections
          target={TARGET}
          data={data}
          onAddSubagents={noop}
          subagentsAvailable
          onAddDevice={noop}
          deviceAvailable
        />
      </div>,
    );

    const firstTable = wideScreen.getByRole("button", { name: "customer_feedback" }).element();
    const secondTable = wideScreen.getByRole("button", { name: "release_roadmap" }).element();
    expect(
      Math.abs(firstTable.getBoundingClientRect().top - secondTable.getBoundingClientRect().top),
    ).toBeLessThanOrEqual(2);

    const baseSection = wideScreen.container.querySelector('section[aria-label="Base"]')!;
    expect(baseSection.textContent).not.toContain("All");
    await expect.element(wideScreen.getByRole("button", { name: /All \(3\)/ })).toBeVisible();
    await expect.element(wideScreen.getByRole("button", { name: /^All$/ })).toBeVisible();

    await using narrowScreen = await render(
      <div className="@container/launcher w-[280px]">
        <RightPanelThreadLauncherSections
          target={TARGET}
          data={data}
          onAddSubagents={noop}
          subagentsAvailable
          onAddDevice={noop}
          deviceAvailable
        />
      </div>,
    );

    const narrowFirst = narrowScreen.getByRole("button", { name: "customer_feedback" }).element();
    const narrowSecond = narrowScreen.getByRole("button", { name: "release_roadmap" }).element();
    expect(narrowSecond.getBoundingClientRect().top).toBeGreaterThan(
      narrowFirst.getBoundingClientRect().bottom - 1,
    );
  });

  it("requests appList with baseCatalog: true so verified Base tables render with catalog spelling", async () => {
    const now = DateTime.makeUnsafe("2026-12-11T00:00:00Z");
    mockedCatalogAppList.mockClear();
    mockedTurnItems.current = [
      {
        item: {
          id: TurnItemId.make("tool-tasks"),
          threadId: THREAD_ID,
          runId: RunId.make("run-1"),
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 0,
          status: "completed",
          title: null,
          startedAt: now,
          completedAt: now,
          updatedAt: now,
          type: "dynamic_tool",
          toolName: BOTTEGA_BASE_TOOLS.query,
          input: { sql: "SELECT * FROM tasks" },
          output: null,
        },
      },
    ];
    using _cleanup = {
      [Symbol.dispose]() {
        mockedTurnItems.current = [];
      },
    };

    await using screen = await render(
      <RightPanelThreadLauncherShell
        target={TARGET}
        onAddSubagents={() => {}}
        subagentsAvailable
        onAddDevice={() => {}}
        deviceAvailable
      >
        <div />
      </RightPanelThreadLauncherShell>,
    );

    expect(mockedCatalogAppList).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({ projectId: PROJECT_ID, baseCatalog: true }),
      }),
    );
    await expect.element(screen.getByRole("button", { name: "Tasks", exact: true })).toBeVisible();
  });

  it("scrolls offscreen highlighted rows only when the launcher owns focus, leaving focused resource cards alone", async () => {
    const now = DateTime.makeUnsafe("2026-12-11T00:00:00Z");
    mockedTurnItems.current = [
      {
        item: {
          id: TurnItemId.make("tool-tasks-scroll"),
          threadId: THREAD_ID,
          runId: RunId.make("run-1"),
          nodeId: null,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 0,
          status: "completed",
          title: null,
          startedAt: now,
          completedAt: now,
          updatedAt: now,
          type: "dynamic_tool",
          toolName: BOTTEGA_BASE_TOOLS.query,
          input: { sql: "SELECT * FROM Tasks" },
          output: null,
        },
      },
    ];
    using _cleanup = {
      [Symbol.dispose]() {
        mockedTurnItems.current = [];
      },
    };

    const noop = () => {};
    const props: RightPanelTabsProps = {
      mode: "inline",
      keybindings: [],
      getShortcutContext: () => ({
        terminalFocus: false,
        terminalOpen: false,
        previewFocus: false,
        previewOpen: true,
        isWeb: true,
        isDesktop: false,
      }),
      surfaces: [],
      environmentId: ENV_ID,
      activeSurfaceId: null,
      pendingSurfaceIds: new Set(),
      previewSessions: {},
      desktopByTabId: {},
      terminalLabelsById: new Map(),
      onActivate: noop,
      onCloseSurface: noop,
      onCloseSelectedSurfaces: noop,
      onCloseOtherSurfaces: noop,
      onCloseSurfacesToRight: noop,
      onCloseAllSurfaces: noop,
      onCopyFilePath: noop,
      onAddBrowser: noop,
      onAddBrowserInProfile: noop,
      onAddTerminal: noop,
      onAddDiff: noop,
      onAddFiles: noop,
      onAddPullRequest: noop,
      onAddPullRequests: noop,
      onAddDevice: noop,
      onAddSubagents: noop,
      onAddSideChat: noop,
      appTarget: TARGET,
      browserAvailable: true,
      terminalAvailable: true,
      diffAvailable: true,
      filesAvailable: true,
      pullRequestAvailable: true,
      pullRequestsAvailable: true,
      deviceAvailable: true,
      subagentsAvailable: true,
      sideChatAvailable: true,
      children: null,
    };

    await using screen = await render(
      <div className="flex h-[200px] w-[360px] flex-col overflow-hidden">
        <RightPanelTabs {...props} />
      </div>,
    );

    const launcher = screen
      .getByLabelText("Open a surface", { exact: true })
      .element() as HTMLElement;
    const baseCard = screen
      .getByRole("button", { name: "Tasks", exact: true })
      .element() as HTMLElement;
    const sideChatButton = screen.getByRole("button", { name: /^Side chat/ }).element();

    // When a resource card holds focus, arrow keys must not scroll it away.
    baseCard.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(launcher.scrollTop).toBe(0);

    // When the launcher itself owns focus, ArrowUp scrolls the offscreen bottom row into view.
    expect(sideChatButton.getBoundingClientRect().bottom).toBeGreaterThan(
      launcher.getBoundingClientRect().bottom,
    );
    launcher.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(sideChatButton.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      launcher.getBoundingClientRect().bottom + 1,
    );
  });

  it("navigates instead of opening a hidden conversation tab when clicking a subagent in a popped-out thread", async () => {
    const data = makeData();
    const noop = () => {};
    useRightPanelStore.setState({ byThreadKey: {} });
    const previousPopouts = useThreadPopoutStore.getState().popouts;
    useThreadPopoutStore.setState({
      popouts: [
        {
          key: scopedThreadKey(TARGET.threadRef),
          name: "t3-thread-popout:test",
          threadRef: TARGET.threadRef,
          window,
          chat: document.createElement("div"),
          popups: document.createElement("div"),
          ChatView: (() => null) as never,
          stopMirroringStyles: noop,
        },
      ],
    });
    using _cleanup = {
      [Symbol.dispose]() {
        useThreadPopoutStore.setState({ popouts: previousPopouts });
        useRightPanelStore.setState({ byThreadKey: {} });
      },
    };

    await using screen = await render(
      <RightPanelThreadLauncherSections
        target={TARGET}
        data={data}
        onAddSubagents={noop}
        subagentsAvailable
        onAddDevice={noop}
        deviceAvailable
      />,
    );
    const navigateSpy = vi.spyOn(screen.router!, "navigate");

    await screen.getByRole("button", { name: /Competitor Analysis/ }).click();

    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, TARGET.threadRef)
        .surfaces,
    ).toEqual([]);
    expect(navigateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/$environmentId/$threadId",
        params: expect.objectContaining({
          environmentId: ENV_ID,
          threadId: CHILD_THREAD_ID,
        }),
      }),
    );
  });

  it("renders historical side chats, opens a clicked card in the right panel, and expands inline beyond four", async () => {
    const sideChats = Array.from({ length: 5 }, (_, index) => ({
      threadId: ThreadId.make(`side-chat-${index + 1}`),
      title: `Side chat ${index + 1}`,
      status: index === 0 ? "running" : "completed",
      active: index === 0,
      attention: null,
    }));
    const data: ThreadLauncherResourcesData = {
      ...makeData(),
      artifacts: [],
      baseTables: [],
      subagentRows: [],
      subagentsTotalCount: 0,
      sideChats,
      devices: [],
    };
    const noop = () => {};
    useRightPanelStore.setState({ byThreadKey: {} });
    using _cleanup = {
      [Symbol.dispose]() {
        useRightPanelStore.setState({ byThreadKey: {} });
      },
    };

    await using screen = await render(
      <div className="@container/launcher w-[440px]">
        <RightPanelThreadLauncherSections
          target={TARGET}
          data={data}
          onAddSubagents={noop}
          subagentsAvailable
          onAddDevice={noop}
          deviceAvailable
        />
      </div>,
    );

    const section = screen.container.querySelector('section[aria-label="Side chats"]')!;
    expect(section).not.toBeNull();
    await expect.element(screen.getByRole("button", { name: /Side chat 1/ })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: /Side chat 4/ })).toBeVisible();
    expect(screen.container.textContent).not.toContain("Side chat 5");

    const expandButton = screen.getByRole("button", { name: /All \(5\)/ });
    await expandButton.click();
    await expect.element(screen.getByRole("button", { name: /Side chat 5/ })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: /Show less/ })).toBeVisible();

    await screen.getByRole("button", { name: /Side chat 5/ }).click();
    const surfaces = selectThreadRightPanelState(
      useRightPanelStore.getState().byThreadKey,
      TARGET.threadRef,
    ).surfaces;
    expect(surfaces).toContainEqual(
      expect.objectContaining({
        kind: "thread",
        threadId: ThreadId.make("side-chat-5"),
      }),
    );
  });

  it("loads archived side chats in RightPanelThreadLauncherShell even when the parent thread stays active", async () => {
    const now = DateTime.makeUnsafe("2026-12-11T00:00:00Z");
    const archivedSideChatId = ThreadId.make("side-chat-archived-1");
    mockedArchivedSnapshots.current = [
      {
        environmentId: ENV_ID,
        snapshot: {
          threads: [
            {
              id: archivedSideChatId,
              title: "Archived font discussion",
              status: "completed",
              latestRunId: RunId.make("run-sc-1"),
              activeRunId: null,
              activityRunStatus: null,
              createdAt: now,
              updatedAt: now,
              archivedAt: now,
              lineage: {
                sideChat: true,
                parentThreadId: THREAD_ID,
                relationshipToParent: "fork",
                rootThreadId: THREAD_ID,
              },
              forkedFrom: null,
              pendingRuntimeRequest: null,
              pendingBackgroundTasks: [],
            } as unknown as OrchestrationV2ThreadShell,
          ],
        },
      },
    ];
    using _cleanup = {
      [Symbol.dispose]() {
        mockedArchivedSnapshots.current = [];
      },
    };

    await using screen = await render(
      <RightPanelThreadLauncherShell
        target={TARGET}
        onAddSubagents={() => {}}
        subagentsAvailable
        onAddDevice={() => {}}
        deviceAvailable
      >
        <div />
      </RightPanelThreadLauncherShell>,
    );

    await expect
      .element(screen.getByRole("button", { name: /Archived font discussion/ }))
      .toBeVisible();
  });
});
