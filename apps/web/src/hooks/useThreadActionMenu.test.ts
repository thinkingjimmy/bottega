import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ThreadActionMenuId } from "../components/threadActionMenu.logic";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

const state = vi.hoisted(() => ({
  granted: new Set<string>(),
  effects: [] as string[],
  latestRun: null as { readonly status: string; readonly completedAt: string | null } | null,
  threadPopoutWindowsEnabled: false,
  threadPopoutsSupported: false,
  isPoppedOut: false,
  completed: deferred<void>(),
  show: vi.fn<
    (
      items: ReadonlyArray<ContextMenuItem<ThreadActionMenuId>>,
      position: { x: number; y: number },
    ) => Promise<ThreadActionMenuId | null>
  >(),
}));

function recordEffect(action: string) {
  state.effects.push(action);
  state.completed.resolve();
}

// bottega: Use a tagged sentinel resolver so formatted thread context menu localization is verified.
vi.mock("gt-react", async (importOriginal) => {
  const gt = await importOriginal<typeof import("gt-react")>();
  return {
    ...gt,
    useMessages: () =>
      ((message: Parameters<typeof gt.mSource>[0], values?: Parameters<typeof gt.mSource>[1]) =>
        `localized:${gt.mSource(message, values)}`) as typeof gt.mSource,
  };
});
vi.mock("../components/customSnoozeDialogStore", () => ({
  // bottega: A confirmed postcard adds a note to the time chosen in the menu.
  requestCustomSnooze: async (letter?: { snoozedUntil?: string }) => ({
    snoozedUntil: letter?.snoozedUntil ?? "2099-01-02T00:00:00Z",
    ...(letter ? { snoozeNote: "Try one-handed use" } : {}),
  }),
}));
vi.mock("../components/ThreadGroupDialog", () => ({
  joinableGroups: () => [],
  openThreadGroupDialog: vi.fn(),
  ungrouped: vi.fn(),
  useSetThreadGroups: () => vi.fn(),
}));
vi.mock("react", () => ({
  useCallback: (callback: unknown) => callback,
  useMemo: (factory: () => unknown) => factory(),
}));
// bottega: Record pop-out actions for the shared thread menu test.
vi.mock("../threadPopoutActions", () => ({ popOutThread: () => recordEffect("popout:open") }));
// bottega: Distinguish thread return navigation from project settings navigation in menu tests.
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({
    navigate: async (options?: { readonly to?: string }) =>
      recordEffect(
        options?.to === "/$environmentId/$threadId" ? "navigate:thread" : "project-settings",
      ),
  }),
}));
vi.mock("../state/session", () => ({
  readEnvironmentScope: (environmentId: string, scope: string) =>
    scope === AuthOrchestrationOperateScope && state.granted.has(environmentId),
  readEnvironmentScopeDenied: (environmentId: string) => !state.granted.has(environmentId),
}));
vi.mock("../state/entities", () => ({
  readEnvironmentServerConfigLoaded: () => true,
  readEnvironmentSupportsAutoSettleOptOut: () => true,
  readThreadShell: () => ({
    id: "thread",
    environmentId: "secondary",
    projectId: "project",
    title: "Thread",
    branch: "main",
    worktreePath: null,
    lineage: { relationshipToParent: null },
    runtime: null,
    latestRun: state.latestRun,
  }),
  readProjects: () => [{ id: "project", environmentId: "secondary" }],
}));
vi.mock("../state/threadWorkspace", () => ({
  openThreadWorkspaceDialog: () => recordEffect("move-workspace"),
  canMoveThreadWorkspace: ({ environmentId }: { environmentId: string }) =>
    state.granted.has(environmentId),
}));
vi.mock("../state/threadHandoff", () => ({
  openThreadHandoffDialog: () => {},
  readCanMoveThreads: () => false,
}));
vi.mock("../state/environments", () => ({ usePrimaryEnvironmentId: () => "primary" }));
vi.mock("../state/threads", () => ({ threadEnvironment: { updateMetadata: "metadata" } }));
vi.mock("../state/use-atom-command", () => ({
  useAtomCommand: () => async () => {
    recordEffect("metadata");
    return AsyncResult.success(undefined);
  },
}));
vi.mock("../localApi", () => ({
  readLocalApi: () => ({
    contextMenu: { show: state.show, close: () => {} },
    dialogs: {
      confirm: async () => {
        recordEffect("confirm");
        return false;
      },
    },
  }),
}));
vi.mock("@t3tools/client-runtime/state/project-grouping", () => ({
  deriveLogicalProjectKeyFromSettings: () => "project",
  derivePhysicalProjectKey: () => "project",
  selectProjectGroupingSettings: () => ({}),
}));
vi.mock("../sidebarProjectGrouping", () => ({
  buildPhysicalToLogicalProjectKeyMap: () => new Map(),
}));
vi.mock("../uiStateStore", () => ({
  useUiStateStore: (select: (store: unknown) => unknown) =>
    select({
      markThreadUnread: () => recordEffect("mark-unread"),
    }),
}));
vi.mock("../components/ui/toast", () => ({
  stackedThreadToast: (toast: unknown) => toast,
  toastManager: { add: () => state.completed.resolve() },
}));
vi.mock("../components/Sidebar.snooze", () => ({
  resolveSnoozePresets: () => [
    { id: "hour", label: "In 1 hour", whenLabel: "3 PM", snoozedUntil: "2099-01-01T00:00:00Z" },
  ],
  pickSnoozePreset: (presets: ReadonlyArray<{ readonly id: string }>, id: string) =>
    presets.find((preset) => preset.id === id),
  snoozeWakeDescription: () => "later",
}));
vi.mock("./useCopyToClipboard", () => ({
  useCopyToClipboard: () => ({ copyToClipboard: () => recordEffect("copy") }),
}));
vi.mock("./useHandleNewThread", () => ({
  useNewThreadHandler: () => async () => recordEffect("draft"),
}));
vi.mock("./useSettings", () => ({
  useClientSettings: (select: (settings: unknown) => unknown) =>
    select({
      confirmThreadDelete: true,
      confirmThreadArchive: true,
      timestampFormat: "12-hour",
      threadPopoutWindowsEnabled: state.threadPopoutWindowsEnabled,
    }),
}));
vi.mock("~/threadPopoutStore", () => ({
  get threadPopoutsSupported() {
    return state.threadPopoutsSupported;
  },
  isThreadPoppedOut: () => state.isPoppedOut,
  openThreadPopout: async () => recordEffect("popout:open"),
  closeThreadPopout: () => recordEffect("popout:close"),
}));
vi.mock("./useThreadActions", () => ({
  canTurnThreadIntoProject: () => false,
  useThreadActions: () =>
    Object.fromEntries(
      [
        "markThreadUnread",
        "settleThread",
        "unsettleThread",
        "snoozeThread",
        "unsnoozeThread",
        "pinThread",
        "confirmAndUnpinThread",
        "archiveThread",
        "deleteThread",
      ].map((action) => [
        action,
        async () => {
          recordEffect(action === "markThreadUnread" ? "mark-unread" : action);
          return AsyncResult.success(undefined);
        },
      ]),
    ),
}));

import { registerSettleAndAdvance, registerSnoozeAndAdvance } from "../settleAndAdvance";
import { useThreadActionMenu } from "./useThreadActionMenu";

const target = {
  environmentId: EnvironmentId.make("secondary"),
  threadId: ThreadId.make("thread"),
};
const position = { x: 10, y: 20 };
const createMenu = (options: { readonly onFind?: (threadRef: typeof target) => void } = {}) =>
  useThreadActionMenu({
    threadRef: target,
    projectCwd: "/project",
    onStartRename: () => recordEffect("rename"),
    onFind: options.onFind,
    canShareWithGuest: false,
  });

beforeEach(() => {
  state.granted = new Set(["primary"]);
  state.effects = [];
  state.latestRun = null;
  state.threadPopoutWindowsEnabled = false;
  state.threadPopoutsSupported = false;
  state.isPoppedOut = false;
  state.completed = deferred<void>();
  state.show.mockReset().mockResolvedValue(null);
});

describe("thread menu permissions", () => {
  it.each(["delete"] as const)("%s rechecks after the native menu closes", async (action) => {
    state.granted.add("secondary");
    const choice = deferred<ThreadActionMenuId | null>();
    state.show.mockReturnValue(choice.promise);
    createMenu().openMenu(position);
    state.granted.delete("secondary");
    choice.resolve(action);
    await state.completed.promise;
    expect(state.effects).toEqual([]);
  });

  // bottega: Shared thread menus (Top tab bar, chat header, command palette) expose desktop pop-out actions.
  it("exposes pop-out and return actions only when desktop pop-out windows are enabled", async () => {
    for (const [supported, enabled] of [
      [false, false],
      [true, false],
      [false, true],
    ] as const) {
      state.threadPopoutsSupported = supported;
      state.threadPopoutWindowsEnabled = enabled;
      expect(
        createMenu()
          .readMenu()
          ?.items.some((item) => item.id === "popout"),
      ).toBe(false);
    }

    state.threadPopoutsSupported = true;
    state.threadPopoutWindowsEnabled = true;

    const openMenu = createMenu().readMenu()!;
    expect(openMenu.items.some((item) => item.id === "popout")).toBe(true);
    await openMenu.run("popout");
    expect(state.effects).toEqual(["popout:open"]);

    state.effects = [];
    state.isPoppedOut = true;
    const returnMenu = createMenu().readMenu()!;
    await returnMenu.run("popout");
    expect(state.effects).toEqual(["popout:close", "navigate:thread"]);

    // With Labs off, an open pop-out window still offers Return to main window.
    state.threadPopoutWindowsEnabled = false;
    expect(
      createMenu()
        .readMenu()
        ?.items.some((item) => item.id === "popout"),
    ).toBe(true);
  });

  // bottega: Formatted thread context menu labels must use the active message resolver instead of mSource.
  it("localizes formatted thread context menu labels with the active message resolver", async () => {
    state.granted.add("secondary");
    const shown = deferred<ReadonlyArray<ContextMenuItem<ThreadActionMenuId>>>();
    state.show.mockImplementation(async (items) => {
      shown.resolve(items);
      return null;
    });

    createMenu().openMenu(position);
    const items = await shown.promise;

    expect(items.find((item) => item.id === "pin")?.shortLabel).toBe("localized:Pin");
    expect(items.find((item) => item.id === "organize")?.label).toBe("localized:Organize");
  });
});

describe("thread menu settle", () => {
  it("settles through the sidebar so it can move to the next thread", async () => {
    state.granted.add("secondary");
    const settled: unknown[] = [];
    const unregister = registerSettleAndAdvance((threadRef) => {
      settled.push(threadRef);
      recordEffect("settle-and-advance");
    });
    state.show.mockResolvedValue("settle");
    createMenu().openMenu(position);
    await state.completed.promise;
    unregister();
    expect(state.effects).toEqual(["settle-and-advance"]);
    expect(settled).toEqual([target]);
  });

  it("settles in place when no sidebar is mounted", async () => {
    state.granted.add("secondary");
    state.show.mockResolvedValue("settle");
    createMenu().openMenu(position);
    await state.completed.promise;
    expect(state.effects).toEqual(["settleThread"]);
  });
});

describe("thread menu snooze", () => {
  // bottega: Presets and custom times must carry the whole choice to the sidebar.
  const hour = "2099-01-01T00:00:00Z";
  const custom = "2099-01-02T00:00:00Z";
  const snoozeNote = "Try one-handed use";
  it.each([
    ["snooze:hour", { id: "hour", label: "In 1 hour", whenLabel: "3 PM", snoozedUntil: hour }],
    ["snooze:custom", { snoozedUntil: custom }],
    ["snooze:letter:hour", { snoozedUntil: hour, snoozeNote }],
    ["snooze:letter:custom", { snoozedUntil: custom, snoozeNote }],
  ] as const)(
    "%s snoozes through the sidebar so it can move to the next thread",
    async (action, expected) => {
      state.granted.add("secondary");
      const snoozed: unknown[] = [];
      const unregister = registerSnoozeAndAdvance((threadRef, choice) => {
        snoozed.push([threadRef, choice]);
        recordEffect("snooze-and-advance");
      });
      state.show.mockResolvedValue(action);
      createMenu().openMenu(position);
      await state.completed.promise;
      unregister();
      expect(state.effects).toEqual(["snooze-and-advance"]);
      expect(snoozed).toEqual([[target, expected]]);
    },
  );

  it("snoozes in place when no sidebar is mounted", async () => {
    state.granted.add("secondary");
    state.show.mockResolvedValue("snooze:hour");
    createMenu().openMenu(position);
    await state.completed.promise;
    expect(state.effects).toEqual(["snoozeThread"]);
  });
});
