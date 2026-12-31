/**
 * [INPUT]: MultiColumnWorkspaceShell, MultiColumnChatColumn/Header components, real useRightPanelStore, and zero-mock AtomRegistry snapshots.
 * [OUTPUT]: Tests mixed column reordering, draft retention, shelf motion, pinned controls, resize, per-thread tools and closed canvases.
 * [POS]: Zero-mock browser test coverage for Multi-column × Thread Groups workspace engine.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import {
  AVAILABLE_CONNECTION_STATE,
  BearerConnectionTarget,
  PrimaryConnectionTarget,
  type SupervisorConnectionState,
} from "@t3tools/client-runtime/connection";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  EMPTY_SHELL_STATE,
  type EnvironmentProject,
  type EnvironmentShellState,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { AuthStandardClientScopes, type AuthSessionState } from "@t3tools/contracts/auth";
import {
  EnvironmentId,
  ProjectId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId, type OpenArtifactSummary } from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2ThreadShell,
  ThreadGroup,
} from "@t3tools/contracts/orchestrationV2";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { WorkspaceTitlebarControls } from "~/components/chat/PanelLayoutControls";
import { useClosedViewStore } from "~/closedViewStore";
import { SidebarProvider } from "~/components/ui/sidebar";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import {
  previewStateAtom,
  resetPreviewStateForTests,
  useThreadPreviewState,
} from "~/previewStateStore";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { type ThreadPopout, useThreadPopoutStore } from "~/threadPopoutStore";
import { openArtifactList } from "~/bottega/apps/appRpc";
import { environmentCatalog } from "~/connection/catalog";
import { environmentSummaries } from "~/state/presentation";
import { previewEnvironment } from "~/state/preview";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { environmentProjects } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { environmentSession, environmentSessionStatesAtom } from "~/state/session";
import { environmentShell } from "~/state/shell";
import { environmentThreadDetails, environmentThreadShells } from "~/state/threads";
import { makeStreamingTimelineFixture } from "~/test-fixtures";
import { render } from "../../../test/render";

import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { startWorkspaceFocus } from "~/lib/workspaceFocus";
import { requestGroupMember, useGroupFocusTarget } from "./groupWorkspaceFocus";
import { GroupWorkspace } from "./GroupWorkspaceRoute";
import { useGroupDestination } from "./OpenGroupMember";
import {
  __resetMultiColumnGroupLayoutsForTests,
  groupToolColumnKey,
  groupThreadColumnKey,
  planReorderGroupLayoutColumns,
  setMultiColumnGroupLayout,
  getMultiColumnGroupLayoutSnapshot,
} from "./multiColumnGroupWorkspace.logic";
import { __resetMultiColumnWeightsStoreForTests } from "./multiColumnResize.logic";
import { __resetMultiColumnClosedTerminalStoreForTests } from "./multiColumnClosed.logic";
import {
  MULTI_COLUMN_CHAT_COLUMN_CLASS,
  MULTI_COLUMN_CHAT_HEADER_CLASS,
  MultiColumnHeaderAddTrigger,
  MultiColumnHeaderLeadingControls,
  MultiColumnChatColumn,
  MultiColumnChatHeader,
  MultiColumnChatHeaderLeading,
  MultiColumnChatHeaderTrailing,
  MultiColumnWorkspaceShell,
  useMultiColumnWorkspace,
  type MultiColumnAddActionProps,
} from "./MultiColumnWorkspaceShell";

const ENV_ID = EnvironmentId.make("env-group-test");
const PROJECT_ID = ProjectId.make("proj-group-test");
const GROUP_ONE: ThreadGroup = { id: "grp-checkout", name: "Checkout Redesign" };

const PROJECT: EnvironmentProject = {
  id: PROJECT_ID,
  environmentId: ENV_ID,
  title: "Bottega Web",
  workspaceRoot: "/workspace/bottega",
  defaultModelSelection: null,
  scripts: [],
  createdAt: "2026-03-17T18:00:00.000Z",
  updatedAt: "2026-03-17T18:00:00.000Z",
  archivedAt: null,
};

const AUTH_SESSION: AuthSessionState = {
  authenticated: true,
  scopes: AuthStandardClientScopes,
  auth: {
    policy: "loopback-browser",
    bootstrapMethods: ["one-time-token"],
    sessionMethods: ["browser-session-cookie"],
    sessionCookieName: "t3_session",
  },
  sessionMethod: "browser-session-cookie",
  expiresAt: DateTime.makeUnsafe("2099-01-01T00:00:00.000Z"),
};

interface TestThreadInput {
  readonly id: string;
  readonly title: string;
  readonly group?: ThreadGroup | null;
  readonly createdBy?: "user" | "agent" | "system";
  readonly creationSource?: "web" | "mcp" | "provider" | "server" | "mobile";
  readonly settledOverride?: "settled" | null;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

function makeThreadShell(input: TestThreadInput): EnvironmentThreadShell {
  const id = ThreadId.make(input.id);
  const createdAt = input.createdAt ?? "2026-03-17T19:00:00.000Z";
  const updatedAt = input.updatedAt ?? createdAt;
  const createdBy = input.createdBy ?? "user";
  const creationSource = input.creationSource ?? "web";
  return {
    id,
    environmentId: ENV_ID,
    projectId: PROJECT_ID,
    title: input.title,
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: "main",
    worktreePath: null,
    createdAt,
    updatedAt,
    archivedAt: null,
    deletedAt: null,
    settledOverride: input.settledOverride ?? null,
    settledAt: input.settledOverride === "settled" ? updatedAt : null,
    pinnedAt: null,
    snoozedAt: null,
    snoozedUntil: null,
    lastVisitedAt: null,
    runtime: null,
    latestRun: null,
    pullRequests: [],
    pendingApprovalCount: 0,
    pendingUserInputCount: 0,
    queuedTurnCount: 0,
    runningSubagentCount: 0,
    goal: null,
    lineage: {
      rootThreadId: id,
      parentThreadId: null,
      relationshipToParent: null,
    },
    ...(input.group ? { group: input.group } : {}),
    source: {
      id,
      projectId: PROJECT_ID,
      title: input.title,
      createdBy,
      creationSource,
      ...(input.group ? { group: input.group } : {}),
    },
  } as unknown as EnvironmentThreadShell;
}

function createGroupTestRegistry(
  threads: readonly EnvironmentThreadShell[],
  options?: {
    readonly openArtifacts?: readonly OpenArtifactSummary[] | undefined;
    readonly timeline?: readonly OrchestrationV2ProjectedTurnItem[];
  },
) {
  const atoms: Array<Atom.Atom<unknown>> = [];
  const seed = <A,>(atom: Atom.Atom<A>, value: A) => {
    atoms.push(atom);
    return Atom.initialValue(atom, value, { skipInitialRun: true });
  };
  const registry = AtomRegistry.make({
    initialValues: [
      seed(
        environmentCatalog.catalogAtom,
        AsyncResult.success({ isReady: true, entries: new Map() }),
      ),
      seed(environmentCatalog.catalogValueAtom, { isReady: true, entries: new Map() }),
      seed(primaryEnvironmentIdAtom, ENV_ID),
      seed(serverEnvironment.threadGroupsEnabledAtom(ENV_ID), true),
      seed(environmentThreadShells.threadShellsAtom, threads),
      seed(environmentThreadShells.visibleThreadShellsAtom, threads),
      seed(environmentThreadShells.delegatedUnderParentAtom, new Set<string>()),
      ...(options?.openArtifacts
        ? [
            seed(
              openArtifactList({ environmentId: ENV_ID, input: {} }),
              AsyncResult.success({ artifacts: options.openArtifacts }),
            ),
          ]
        : []),
      ...threads.flatMap((thread) => {
        const ref = scopeThreadRef(thread.environmentId, thread.id);
        return [
          seed(environmentThreadShells.quietThreadShellAtom(ref), thread),
          seed(environmentThreadShells.sideChatsAtom(ref), []),
          seed(
            environmentThreadDetails.timelineVisibleTurnItemsAtom(ref),
            options?.timeline?.filter((row) => row.item.threadId === thread.id) ?? [],
          ),
        ];
      }),
      seed(environmentProjects.projectsAtom, [PROJECT]),
      seed(environmentSummaries.connectedEnvironmentIdsAtom, [ENV_ID]),
      seed(environmentSummaries.identitiesAtom, [
        { environmentId: ENV_ID, label: "Local Machine" },
      ]),
      seed(environmentSession.sessionStateAtom(ENV_ID), AsyncResult.success(AUTH_SESSION)),
      seed(environmentSessionStatesAtom(ENV_ID), [AsyncResult.success(AUTH_SESSION)]),
    ],
  });
  for (const atom of atoms) registry.mount(atom);
  return registry;
}

function resetStores() {
  __resetMultiColumnGroupLayoutsForTests();
  __resetMultiColumnWeightsStoreForTests();
  __resetMultiColumnClosedTerminalStoreForTests();
  resetPreviewStateForTests();
  useClosedViewStore.setState({ entries: [] });
  useRightPanelStore.setState({
    byThreadKey: {},
    threadPanelVisibilityByThreadKey: {},
    terminalObservationsByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    language: "en",
    desktopWorkspaceLayout: "multi-column",
    topTabBarEnabled: false,
  });
}

function GroupWorkspaceHarness({
  threadId,
  threadTitle,
}: {
  readonly threadId: ThreadId;
  readonly threadTitle: string;
}) {
  const threadRef = scopeThreadRef(ENV_ID, threadId);
  const rightPanelState = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, threadRef),
  );
  const previewSessions = useThreadPreviewState(threadRef).sessions;
  const workspace = useMultiColumnWorkspace({
    embedded: false,
    poppedOut: false,
    compactSheet: false,
    threadRef,
    rightPanelState,
    previewSessions,
  });
  const activeRightPanelSurface =
    rightPanelState.activeSurfaceId !== null
      ? (rightPanelState.surfaces.find((s) => s.id === rightPanelState.activeSurfaceId) ?? null)
      : null;
  const closeSurface = (surface: RightPanelSurface) => {
    if (workspace.closeSurface(surface)) return;
    useRightPanelStore.getState().closeSurface(threadRef, surface.id);
  };

  const addActions: MultiColumnAddActionProps = {
    browserAvailable: false,
    terminalAvailable: false,
    diffAvailable: true,
    filesAvailable: true,
    pullRequestAvailable: false,
    pullRequestsAvailable: false,
    deviceAvailable: false,
    subagentsAvailable: false,
    sideChatAvailable: false,
    onAddBrowser: () => {},
    onAddBrowserInProfile: () => {},
    onAddTerminal: () => {},
    onAddDiff: () => useRightPanelStore.getState().open(threadRef, "diff"),
    onAddFiles: () => useRightPanelStore.getState().open(threadRef, "files"),
    onAddPullRequest: () => {},
    onAddPullRequests: () => {},
    onAddDevice: () => {},
    onAddSideChat: () => {},
  };

  return (
    <>
      <MultiColumnWorkspaceShell
        workspace={workspace}
        threadTitle={threadTitle}
        activeSurfaceId={rightPanelState.activeSurfaceId}
        rightPanelOpen={rightPanelState.isOpen}
        previewSessions={previewSessions}
        desktopByTabId={{}}
        terminalLabelsById={new Map()}
        addActions={addActions}
        onCloseSheet={() => useRightPanelStore.getState().close(threadRef)}
        onCloseSurface={closeSurface}
        onCloseSelectedSurfaces={(surfaces) =>
          useRightPanelStore.getState().closeSurfaces(
            threadRef,
            surfaces.map((surface) => surface.id),
          )
        }
        onReorderSurfaces={(orderedIds) =>
          useRightPanelStore.getState().reorderSurfaces(threadRef, orderedIds)
        }
        renderCardSurface={({ surface }) => {
          return (
            <div data-rendered-surface={surface.id} className="flex flex-col gap-2 p-3 text-sm">
              <span>Surface: {surface.id}</span>
              <input
                data-workspace-focus-default=""
                data-testid={`card-input-${surface.id}`}
                aria-label={`Draft for ${surface.id}`}
                className="border px-2 py-1"
              />
            </div>
          );
        }}
      >
        {workspace.ownsControls && (
          <WorkspaceTitlebarControls
            showMaximizeControl={false}
            rightPanelOpen={rightPanelState.isOpen}
            animationsActive={false}
            maximized={false}
            onToggleMaximized={() => {}}
            maximizeShortcutLabel={null}
          >
            <div className="flex h-full shrink-0 items-center gap-1.5" data-panel-layout-controls>
              <MultiColumnHeaderLeadingControls workspace={workspace} addActions={addActions} />
              <MultiColumnHeaderAddTrigger
                workspace={workspace}
                previewSessions={previewSessions}
                addActions={addActions}
              />
            </div>
          </WorkspaceTitlebarControls>
        )}
        <MultiColumnChatColumn
          data-chat-column=""
          className={`flex flex-1 flex-col ${MULTI_COLUMN_CHAT_COLUMN_CLASS}`}
        >
          <MultiColumnChatHeader
            data-chat-header=""
            className={`flex h-10 items-center justify-between border-b px-3 ${MULTI_COLUMN_CHAT_HEADER_CLASS}`}
          >
            <div className="flex items-center gap-1.5">
              <MultiColumnChatHeaderLeading />
              <span>{threadTitle}</span>
            </div>
            <MultiColumnChatHeaderTrailing />
          </MultiColumnChatHeader>
          <div className="flex flex-1 flex-col gap-2 p-3">
            <input data-testid="draft" aria-label={threadTitle} className="border px-2 py-1" />
            <button
              type="button"
              data-testid={`shortcut-close-${threadId}`}
              onClick={() =>
                workspace.closeActiveShortcut(activeRightPanelSurface, (surface) =>
                  useRightPanelStore.getState().closeSurface(threadRef, surface.id),
                )
              }
            >
              Shortcut close
            </button>
          </div>
        </MultiColumnChatColumn>
      </MultiColumnWorkspaceShell>
    </>
  );
}

const a = makeThreadShell({ id: "alpha", title: "Alpha", group: GROUP_ONE });
const b = makeThreadShell({ id: "bravo", title: "Bravo", group: GROUP_ONE });
const c = makeThreadShell({ id: "charlie", title: "Charlie", group: GROUP_ONE });
const runningAlpha: EnvironmentThreadShell = {
  ...a,
  runtime: {
    status: "running",
    activeRunId: RunId.make("run-alpha"),
    providerInstanceId: ProviderInstanceId.make("codex"),
    providerName: "codex",
    lastError: null,
    updatedAt: a.updatedAt,
  },
};
const ref = (thread: EnvironmentThreadShell) => scopeThreadRef(ENV_ID, thread.id);
const id = (thread: EnvironmentThreadShell) => groupThreadColumnKey(ref(thread));
const column = (thread: EnvironmentThreadShell) => page.getByTestId(id(thread));
const visible = () => getMultiColumnGroupLayoutSnapshot(GROUP_ONE.id)?.visibleColumnKeys;
function View({
  registry,
  members,
  ready = true,
}: {
  ready?: boolean;
  registry: AtomRegistry.AtomRegistry;
  members: readonly EnvironmentThreadShell[];
}) {
  return (
    <RegistryContext value={registry}>
      <SidebarProvider defaultOpen>
        <div className="flex h-dvh w-screen overflow-hidden">
          <GroupWorkspace
            group={GROUP_ONE}
            members={members}
            initialFocus={useGroupFocusTarget(GROUP_ONE.id)}
            background={false}
            ready={ready}
            live
          >
            {(thread) => <GroupWorkspaceHarness threadId={thread.id} threadTitle={thread.title} />}
          </GroupWorkspace>
        </div>
      </SidebarProvider>
    </RegistryContext>
  );
}

it("retains reordered drafts through hiding, maximizing, reopening and removing siblings", async () => {
  await page.viewport(1800, 900);
  resetStores();
  const registry = createGroupTestRegistry([a, b, c]);
  try {
    await using screen = await render(<View registry={registry} members={[a, b, c]} />);
    const handle = screen.getByRole("separator", { name: "Resize" }).first();
    handle.element().focus();
    await userEvent.keyboard("{ArrowRight}");
    const resized = getMultiColumnGroupLayoutSnapshot(GROUP_ONE.id)!.weightsByColumnKey;
    expect(resized[id(a)]).toBeGreaterThan(resized[id(b)]!);
    const draft = column(a).getByTestId("draft");
    await userEvent.fill(draft, "Review the launch");
    expect(document.querySelectorAll("[data-multi-column-add-button]")).toHaveLength(1);
    const layout = getMultiColumnGroupLayoutSnapshot(GROUP_ONE.id)!;
    setMultiColumnGroupLayout(GROUP_ONE.id, planReorderGroupLayoutColumns(layout, id(a), id(c))!);
    await vi.waitFor(() =>
      expect(column(b).element().getBoundingClientRect().x).toBeLessThan(
        column(a).element().getBoundingClientRect().x,
      ),
    );
    await userEvent.click(column(a).getByRole("button", { name: "Hide Alpha" }));
    await expect.element(column(a)).not.toBeVisible();
    await userEvent.click(column(b).getByRole("button", { name: "Maximize Bravo" }));
    await expect.element(column(c)).not.toBeVisible();
    // Background arrival on a group member keeps Bravo maximized.
    const store = useRightPanelStore.getState();
    store.openProactive(
      ref(b),
      { kind: "subagents", key: "sub-group-1" },
      store.getUserActionRevision(ref(b)),
    );
    await expect.element(column(c)).not.toBeVisible();
    // Explicit tool open outside + Add clears group maximization so the new card is visible.
    store.openFile(ref(b), "src/group.ts");
    await expect.element(column(c)).toBeVisible();
    await expect.element(screen.getByText("Surface: file:src/group.ts")).toBeVisible();
    store.closeSurface(ref(b), "subagents");
    store.closeSurface(ref(b), "file:src/group.ts");
    // Explicit sidebar selection of another group member clears maximization.
    await userEvent.click(column(b).getByRole("button", { name: "Maximize Bravo" }));
    await expect.element(column(c)).not.toBeVisible();
    requestGroupMember(GROUP_ONE.id, scopedThreadKey(ref(c)));
    await expect.element(column(c)).toBeVisible();
    // Re-maximize Bravo and restore shelved Alpha via top shelf.
    await userEvent.click(column(b).getByRole("button", { name: "Maximize Bravo" }));
    await expect.element(column(c)).not.toBeVisible();
    await userEvent.click(page.getByRole("button", { name: a.title, exact: true }));
    await expect.element(draft).toBeVisible();
    await expect.element(draft).toHaveValue("Review the launch");
    expect(getMultiColumnGroupLayoutSnapshot(GROUP_ONE.id)?.weightsByColumnKey).toEqual(resized);
    await expect.element(column(c)).toBeVisible();
    await screen.rerender(<View registry={registry} members={[a]} />);
    await expect.element(column(b)).not.toBeInTheDocument();
    await expect.element(column(a).getByRole("button", { name: "Hide Alpha" })).toBeDisabled();
    await expect.element(draft).toHaveValue("Review the launch");
  } finally {
    registry.dispose();
  }
});

it("keeps Running beside Closed when the focused thread has collapsed tools", async () => {
  await page.viewport(1440, 900);
  resetStores();
  const members = [runningAlpha, b];
  const registry = createGroupTestRegistry(members);
  try {
    await using screen = await render(<View registry={registry} members={members} />);
    await userEvent.click(column(a).getByRole("button", { name: "Hide Alpha" }));
    const store = useRightPanelStore.getState();
    store.open(ref(b), "files");
    await expect.element(screen.getByTestId("card-input-files")).toBeVisible();
    store.close(ref(b));
    const restore = screen.getByRole("button", { name: /Restore cards/ });
    await expect.element(restore).toBeVisible();
    const running = screen.getByRole("button", { name: /Running.*1/ });
    const closed = screen.getByRole("button", { name: /Closed cards/ });
    await vi.waitFor(() => {
      const runningBox = running.element().getBoundingClientRect();
      expect(runningBox.left).toBeGreaterThanOrEqual(
        restore.element().getBoundingClientRect().right,
      );
      expect(runningBox.right).toBeLessThanOrEqual(closed.element().getBoundingClientRect().left);
    });
    await userEvent.click(restore);
    await expect.element(screen.getByTestId("card-input-files")).toBeVisible();
  } finally {
    registry.dispose();
  }
});

it("moves the actual conversation to its chip and restores it without shifting the far edge", async () => {
  await page.viewport(1440, 900);
  resetStores();
  const registry = createGroupTestRegistry([a, b]);
  try {
    await using screen = await render(<View registry={registry} members={[a, b]} />);
    const left = column(a).element();
    const right = column(b).element();
    const canvas = left.closest<HTMLElement>("[data-multi-column-group]")!;
    const start = left.getBoundingClientRect();
    const sibling = right.getBoundingClientRect();
    const animations = () => [canvas, left, right].flatMap((node) => node.getAnimations());
    const seek = (fraction: number) => {
      for (const animation of animations()) {
        animation.pause();
        animation.currentTime = Number(animation.effect!.getComputedTiming().endTime) * fraction;
      }
      return left.getBoundingClientRect();
    };

    await userEvent.click(column(a).getByRole("button", { name: "Hide Alpha" }));
    expect(seek(0).width).toBeCloseTo(start.width, 0);
    const chip = screen.getByRole("button", { name: a.title, exact: true });
    const chipBox = chip.element().closest<HTMLElement>("[data-multi-column-group-chip]")!;
    const lifted = seek(0.12);
    expect(lifted.width).toBeLessThan(start.width);
    expect(lifted.top + lifted.height / 2).toBeCloseTo(start.top + start.height / 2, 0);
    expect(right.getBoundingClientRect().left).toBeCloseTo(sibling.left, 0);
    const mid = seek(0.55);
    expect(mid.width).toBeLessThan(lifted.width);
    expect(mid.width).toBeGreaterThan(chipBox.getBoundingClientRect().width);
    expect(mid.top + mid.height / 2).toBeLessThan(start.top + start.height / 2);
    expect(right.getBoundingClientRect().left).toBeLessThan(sibling.left);
    expect(Math.abs(right.getBoundingClientRect().right - sibling.right)).toBeLessThan(1);
    for (const animation of animations()) animation.finish();
    await expect.element(column(a)).not.toBeVisible();

    const origin = chipBox.getBoundingClientRect();
    await userEvent.click(chip);
    const restored = seek(0);
    expect(restored.left + restored.width / 2).toBeCloseTo(origin.left + origin.width / 2, 0);
    expect(restored.height).toBeCloseTo(origin.height, 0);
    expect(seek(0.4).width).toBeGreaterThan(origin.width);
    for (const animation of animations()) animation.finish();
    await vi.waitFor(() => expect(left.hasAttribute("data-shelf-flight")).toBe(false));
    expect(left.getBoundingClientRect().width).toBeCloseTo(start.width, 0);

    // Completion replaces the pinned trigger with a chip without changing the grid.
    await screen.rerender(<View registry={registry} members={[runningAlpha, b]} />);
    await userEvent.click(column(a).getByRole("button", { name: "Hide Alpha" }));
    for (const animation of animations()) animation.finish();
    await expect.element(column(a)).not.toBeVisible();
    await expect.element(screen.getByRole("button", { name: /Running.*1/ })).toBeVisible();
    await screen.rerender(<View registry={registry} members={[a, b]} />);
    const completed = chip
      .element()
      .closest<HTMLElement>("[data-multi-column-group-chip]")!
      .getBoundingClientRect();
    await userEvent.click(chip);
    const fromCompletion = seek(0);
    expect(fromCompletion.left + fromCompletion.width / 2).toBeCloseTo(
      completed.left + completed.width / 2,
      0,
    );
    for (const animation of animations()) animation.finish();
  } finally {
    registry.dispose();
  }
});

it("slides only crossed conversations and keeps a dragged tool's editor mounted", async () => {
  await page.viewport(1800, 900);
  resetStores();
  const registry = createGroupTestRegistry([a, b, c]);
  try {
    await using screen = await render(<View registry={registry} members={[a, b, c]} />);
    useRightPanelStore.getState().open(ref(a), "files");
    const files = groupToolColumnKey(ref(a), "container:files");
    await vi.waitFor(() => expect(visible()).toEqual([id(a), id(b), id(c), files]));
    const editor = screen.getByTestId("card-input-files");
    await userEvent.fill(editor, "Keep this draft");
    const input = editor.element();
    const card = input.closest<HTMLElement>("[data-multi-column-card]")!;
    const grip = card.querySelector<HTMLElement>("[data-multi-column-drag-handle]")!;
    await vi.waitFor(() => expect(card.closest("[data-multi-column-transitioning]")).toBeNull());
    const tracks = [column(a).element(), column(b).element(), column(c).element(), card];
    const initial = tracks.map((track) => track.getBoundingClientRect());
    const point = (type: string, rect: DOMRect) => {
      grip.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          isPrimary: true,
          pointerId: 1,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX: rect.x + rect.width / 2,
          clientY: rect.y + rect.height / 2,
        }),
      );
    };
    point("pointerdown", grip.getBoundingClientRect());
    point("pointermove", initial[1]!);
    await vi.waitFor(() => {
      for (const [index, dest] of [0, 2, 3].entries()) {
        const rect = tracks[index]!.getBoundingClientRect();
        expect(rect.x).toBeCloseTo(initial[dest]!.x, 0);
        expect(rect.height).toBe(initial[index]!.height);
        expect(rect.width).toBeCloseTo(initial[index]!.width, 0);
      }
      expect(card.getBoundingClientRect().height).toBeLessThan(initial[3]!.height / 2);
    });
    // Retreat one divider and release before the neighbors finish reversing.
    point("pointermove", initial[2]!);
    point("pointerup", initial[2]!);
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b), files, id(c)]);
      expect(card.hasAttribute("data-column-drag")).toBe(false);
      expect(card.getBoundingClientRect().x).toBeCloseTo(initial[2]!.x, 0);
      expect(column(b).element().getBoundingClientRect().x).toBeCloseTo(initial[1]!.x, 0);
    });
    expect(editor.element()).toBe(input);
    await expect.element(editor).toHaveValue("Keep this draft");
  } finally {
    registry.dispose();
  }
});

it("keeps identical tools in their own panels and exposes a single group dock", async () => {
  await page.viewport(1800, 900);
  resetStores();
  const registry = createGroupTestRegistry([a, b, c]);
  try {
    await using screen = await render(<View registry={registry} members={[a, b, c]} />);
    using _focus = { [Symbol.dispose]: startWorkspaceFocus(screen.router!) };
    const focusedOwner = () =>
      document.activeElement?.closest<HTMLElement>("[data-workspace-panel-owner]")?.dataset
        .workspacePanelOwner;
    const store = useRightPanelStore.getState();
    store.open(ref(a), "files");
    await vi.waitFor(() => expect(focusedOwner()).toBe(scopedThreadKey(ref(a))));
    store.open(ref(b), "files");
    await vi.waitFor(() => expect(focusedOwner()).toBe(scopedThreadKey(ref(b))));
    const files = (thread: EnvironmentThreadShell) =>
      groupToolColumnKey(ref(thread), "container:files");
    await vi.waitFor(() => expect(visible()).toEqual([id(a), id(b), id(c), files(a), files(b)]));
    store.minimizeSurfaces(ref(a), ["files"]);
    await vi.waitFor(() => expect(visible()).toEqual([id(a), id(b), id(c), files(b)]));
    await vi.waitFor(() =>
      expect(document.querySelector("[data-multi-column-minimized-dock]")?.children).toHaveLength(
        1,
      ),
    );
    await userEvent.click(column(c).getByTestId("draft"));
    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-add-button]")!,
    );
    await expect.element(page.getByRole("menuitem", { name: "Side chat" })).toBeVisible();
    await userEvent.keyboard("{Escape}");

    // With every conversation on the shelf, the final tool can still return to its owner.
    for (const thread of [b, a, c]) {
      await userEvent.click(column(thread).getByRole("button", { name: `Hide ${thread.title}` }));
    }
    await vi.waitFor(() => expect(visible()).toEqual([files(b)]));
    const hideFiles = screen.getByRole("button", { name: "Hide Files / Workspace" });
    expect(hideFiles.element()).toBeEnabled();
    await userEvent.click(hideFiles);
    await vi.waitFor(() => expect(visible()).toEqual([id(b)]));
    await expect.element(column(b).getByTestId("draft")).toBeVisible();
    expect(document.querySelectorAll("[data-multi-column-minimized-chip]")).toHaveLength(2);
    await screen.rerender(<View registry={registry} members={[c]} />);
    await vi.waitFor(() => expect(visible()).toEqual([id(c)]));
    for (const t of [a, b])
      expect(useRightPanelStore.getState().byThreadKey[scopedThreadKey(ref(t))]?.surfaces).toEqual([
        { id: "files", kind: "files" },
      ]);
  } finally {
    registry.dispose();
  }
});

it("routes guest interactions to the right browser when both previews are active", async () => {
  await page.viewport(2300, 900);
  resetStores();
  const registry = createGroupTestRegistry([a, b]);
  try {
    await using _screen = await render(<View registry={registry} members={[a, b]} />);
    const store = useRightPanelStore.getState();
    for (const thread of [a, b]) store.openBrowser(ref(thread), "local-tab");
    await vi.waitFor(() =>
      expect(document.querySelectorAll('[data-multi-column-card-active="true"]')).toHaveLength(2),
    );
    await userEvent.click(column(a).getByTestId("draft"));
    // Desktop guest events are delivered outside the owning card's DOM subtree.
    const guest = document.createElement("button");
    guest.dataset.previewTab = previewRuntimeTabId(ref(b), null, "local-tab");
    document.body.append(guest);
    try {
      guest.focus();
      await vi.waitFor(() =>
        expect(
          document.querySelector<HTMLElement>(
            '[data-multi-column-card-active="true"][data-multi-column-focused="true"]',
          )?.dataset.workspacePanelOwner,
        ).toBe(scopedThreadKey(ref(b))),
      );
    } finally {
      guest.remove();
    }
  } finally {
    registry.dispose();
  }
});

it("preserves saved columns while another environment is still loading", async () => {
  await page.viewport(1800, 900);
  resetStores();
  const registry = createGroupTestRegistry([a, b, c]);
  try {
    await using screen = await render(<View registry={registry} members={[a, b, c]} />);
    await screen.rerender(<View registry={registry} members={[a, c]} ready={false} />);
    expect(visible()).toEqual([id(a), id(b), id(c)]);
    await screen.rerender(<View registry={registry} members={[a, b, c]} />);
    await expect.element(column(b)).toBeVisible();
    expect(visible()).toEqual([id(a), id(b), id(c)]);
    const revealWhileLoading = async () => {
      await userEvent.click(column(c).getByRole("button", { name: "Hide Charlie" }));
      await screen.rerender(<View registry={registry} members={[a, c]} ready={false} />);
      requestGroupMember(GROUP_ONE.id, scopedThreadKey(ref(c)));
      await expect.element(column(c)).toBeVisible();
    };
    await revealWhileLoading();
    await screen.rerender(<View registry={registry} members={[a, b, c]} />);
    expect(visible()).toEqual([id(a), id(b), id(c)]);
    await revealWhileLoading();
    await userEvent.click(column(c).getByRole("button", { name: "Hide Charlie" }));
    await vi.waitFor(() => expect(visible()).toEqual([id(a), id(b)]));
    await expect.element(column(c)).not.toBeVisible();
    await screen.rerender(<View registry={registry} members={[a, b, c]} />);
    await expect.element(column(b)).toBeVisible();
    expect(visible()).toEqual([id(a), id(b)]);
  } finally {
    registry.dispose();
  }
});

it("keeps the group usable when a focused conversation is in a separate window", async () => {
  await page.viewport(1800, 900);
  resetStores();
  const registry = createGroupTestRegistry([a, b]);
  try {
    await using screen = await render(<View registry={registry} members={[a, b]} />);
    const popout = { key: scopedThreadKey(ref(a)), threadRef: ref(a) } as ThreadPopout;
    useThreadPopoutStore.setState({ popouts: [popout] });
    await expect.element(screen.getByRole("button", { name: "Bring back here" })).toBeVisible();
    await expect.element(column(a).getByTestId("draft")).not.toBeInTheDocument();
    await expect.element(column(b)).toBeVisible();
    expect(document.querySelectorAll("[data-multi-column-add-button]")).toHaveLength(1);
    useThreadPopoutStore.setState({ popouts: [] });
    await expect.element(column(a).getByTestId("draft")).toBeVisible();
    expect(visible()).toEqual([id(a), id(b)]);
  } finally {
    useThreadPopoutStore.setState({ popouts: [] });
    registry.dispose();
  }
});

it("closes a group conversation via header × into the Closed dropdown without settling and reopens it on click", async () => {
  await page.viewport(1800, 900);
  resetStores();
  const registry = createGroupTestRegistry([a, b]);
  try {
    await using _screen = await render(<View registry={registry} members={[a, b]} />);
    expect(visible()).toEqual([id(a), id(b)]);

    // Close Bravo via its header Close (×) button.
    await userEvent.click(column(b).getByRole("button", { name: "Close Bravo" }));
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a)]);
      expect(document.querySelector("[data-multi-column-closed-trigger]")).not.toBeNull();
    });
    // Bravo is NOT shown as a minimized top-shelf chip while idle and closed.
    expect(document.querySelector('[data-multi-column-group-chip="other"]')).toBeNull();

    // Sole remaining Alpha card disables Close (×) and Hide (−) as the safety floor.
    expect(
      document.querySelector<HTMLButtonElement>(`[data-multi-column-close-card="${id(a)}"]`)
        ?.disabled,
    ).toBe(true);
    expect(
      document.querySelector<HTMLButtonElement>(`[data-multi-column-hide-card="${id(a)}"]`)
        ?.disabled,
    ).toBe(true);

    // Reopen Bravo from the top-right Closed dropdown under Threads.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-closed-trigger]")!,
    );
    await expect.element(page.getByRole("button", { name: "Bravo" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Bravo" }));
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b)]);
      expect(
        document.querySelector<HTMLButtonElement>("[data-multi-column-closed-trigger]")?.disabled,
      ).toBe(true);
    });

    // Minimizing Bravo to the top shelf and closing its idle chip moves it from top shelf into Closed.
    await userEvent.click(column(b).getByRole("button", { name: "Hide Bravo" }));
    await vi.waitFor(() => {
      expect(document.querySelector('[data-multi-column-group-chip="other"]')).not.toBeNull();
    });
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(
        '[data-multi-column-group-chip="other"] [data-multi-column-chip-action="close"]',
      )!,
    );
    await vi.waitFor(() => {
      expect(document.querySelector('[data-multi-column-group-chip="other"]')).toBeNull();
      expect(document.querySelector("[data-multi-column-closed-trigger]")).not.toBeNull();
    });

    // Reopen Bravo, pop Alpha out, then close Bravo -> shelf still exposes Closed even with only GroupWindowColumn visible.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-closed-trigger]")!,
    );
    await userEvent.click(page.getByRole("button", { name: "Bravo" }));
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b)]);
    });
    const popout = { key: scopedThreadKey(ref(a)), threadRef: ref(a) } as ThreadPopout;
    useThreadPopoutStore.setState({ popouts: [popout] });
    await userEvent.click(column(b).getByRole("button", { name: "Close Bravo" }));
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a)]);
      expect(document.querySelector("[data-multi-column-closed-trigger]")).not.toBeNull();
    });
    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-closed-trigger]")!,
    );
    await userEvent.click(page.getByRole("button", { name: "Bravo" }));
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b)]);
    });
  } finally {
    useThreadPopoutStore.setState({ popouts: [] });
    registry.dispose();
  }
});

it("shows a canvas closed in a single thread by name when that thread joins a group", async () => {
  await page.viewport(1800, 900);
  resetStores();
  const { base, runId } = makeStreamingTimelineFixture();
  const notice = base("design", runId, 1);
  const artifactId = OpenArtifactId.make("art_timelinemock01");
  useClosedViewStore.getState().remember({
    kind: "browser",
    threadRef: ref(b),
    snapshot: {
      threadId: b.id,
      tabId: "design",
      artifactItemId: notice.id,
      navStatus: { _tag: "Loading", url: `http://127.0.0.1:4321/a/${artifactId}`, title: "" },
      canGoBack: false,
      canGoForward: false,
      updatedAt: "2026-12-28T00:00:00.000Z",
    },
  });
  const registry = createGroupTestRegistry([a, b], {
    timeline: [
      {
        position: 0,
        visibility: "local",
        sourceThreadId: b.id,
        sourceItemId: notice.id,
        item: {
          ...notice,
          threadId: b.id,
          type: "system_notice",
          title: "Timeline concepts",
          message: "",
          openArtifactType: "design",
          openArtifactId: artifactId,
        },
      },
    ],
  });
  try {
    await using screen = await render(<View registry={registry} members={[a, b]} />);
    await userEvent.click(screen.getByRole("button", { name: /Closed cards/ }));
    await expect.element(page.getByRole("button", { name: /Timeline concepts/ })).toBeVisible();
  } finally {
    registry.dispose();
  }
});

it("deduplicates the same Open Artifact across group members and links minimize, restore, quota, Add, and close", async () => {
  await page.viewport(2000, 900);
  resetStores();
  const sharedArtifactId = OpenArtifactId.make("art_sharedcanvas1");
  const sharedUrl = `http://127.0.0.1:4321/a/${sharedArtifactId}`;
  const otherUrl1 = "http://127.0.0.1:4321/a/art_bravocanvas01";
  const otherUrl2 = "http://127.0.0.1:4321/a/art_bravocanvas02";
  const registry = createGroupTestRegistry([a, b], {
    openArtifacts: [
      {
        id: sharedArtifactId,
        type: "design",
        title: "Shared Canvas",
        projectId: PROJECT_ID,
        projectName: PROJECT.title,
        root: "/workspace/bottega/.bottega/artifacts/shared",
        threadId: a.id,
        threadTitle: a.title,
        threadState: "active",
        pinned: false,
        createdAt: "2026-12-28T00:00:00.000Z",
        updatedAt: "2026-12-28T00:00:00.000Z",
        openedAt: "2026-12-28T00:00:00.000Z",
        thumbnailUrl: null,
      },
    ],
  });
  const snapA: PreviewSessionSnapshot = {
    threadId: a.id,
    tabId: "art-tab-a",
    runtime: "server",
    artifactItemId: TurnItemId.make("item-art-a"),
    navStatus: { _tag: "Success", url: sharedUrl, title: "Shared Canvas" },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-12-28T00:00:00.000Z",
  };
  const snapB: PreviewSessionSnapshot = {
    threadId: b.id,
    tabId: "art-tab-b",
    runtime: "server",
    artifactItemId: TurnItemId.make("item-art-b"),
    navStatus: { _tag: "Success", url: `${sharedUrl}#page-2`, title: "Shared Canvas" },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-12-28T00:05:00.000Z",
  };
  const snapBravoOther1: PreviewSessionSnapshot = {
    threadId: b.id,
    tabId: "art-tab-b-other-1",
    runtime: "server",
    artifactItemId: TurnItemId.make("item-art-b1"),
    navStatus: { _tag: "Success", url: otherUrl1, title: "Bravo One" },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-12-28T00:01:00.000Z",
  };
  const snapBravoOther2: PreviewSessionSnapshot = {
    threadId: b.id,
    tabId: "art-tab-b-other-2",
    runtime: "server",
    artifactItemId: TurnItemId.make("item-art-b2"),
    navStatus: { _tag: "Success", url: otherUrl2, title: "Bravo Two" },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-12-28T00:02:00.000Z",
  };
  const publishSnapshot = (thread: EnvironmentThreadShell, snapshot: PreviewSessionSnapshot) => {
    const key = scopedThreadKey(ref(thread));
    registry.update(previewStateAtom(key), (current) => ({
      ...current,
      snapshot,
      activeTabId: snapshot.tabId,
      sessions: { ...current.sessions, [snapshot.tabId]: snapshot },
      listLoaded: true,
    }));
  };
  const closeCalls: Array<{ readonly threadId: string; readonly tabId: string | undefined }> = [];
  const closeSpy = vi.spyOn(previewEnvironment.close, "run").mockImplementation((_reg, input) => {
    closeCalls.push({ threadId: input.input.threadId, tabId: input.input.tabId });
    return Effect.void as never;
  });
  const openSpy = vi.spyOn(previewEnvironment.open, "run");
  try {
    await using screen = await render(<View registry={registry} members={[a, b]} />);
    const store = useRightPanelStore.getState();

    // Alpha opens the artifact first, then Diff after it, then Bravo opens the same artifact.
    publishSnapshot(a, snapA);
    store.openBrowser(ref(a), snapA.tabId);
    store.open(ref(a), "diff");
    const colA = groupToolColumnKey(ref(a), `browser:${snapA.tabId}`);
    const colDiff = groupToolColumnKey(ref(a), "diff");
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b), colA, colDiff]);
    });

    publishSnapshot(b, snapB);
    store.openBrowser(ref(b), snapB.tabId);
    // Only Alpha's existing card stays mounted; Bravo's duplicate is suppressed without column jump.
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll(
          '[data-multi-column-card][data-multi-column-card-category="artifact"]',
        ),
      ).toHaveLength(1);
      expect(visible()).toEqual([id(a), id(b), colA, colDiff]);
    });

    // F3: Bravo's suppressed duplicate does not count against Bravo's 2-artifact quota when restoring another minimized artifact.
    publishSnapshot(b, snapBravoOther1);
    store.openBrowser(ref(b), snapBravoOther1.tabId);
    publishSnapshot(b, snapBravoOther2);
    store.openBrowser(ref(b), snapBravoOther2.tabId);
    store.minimizeSurfaces(ref(b), [`browser:${snapBravoOther2.tabId}`]);
    const colB1 = groupToolColumnKey(ref(b), `browser:${snapBravoOther1.tabId}`);
    const colB2 = groupToolColumnKey(ref(b), `browser:${snapBravoOther2.tabId}`);
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b), colA, colDiff, colB1]);
      expect(
        document.querySelector(`[data-multi-column-minimized-chip="${colB2}"]`),
      ).not.toBeNull();
    });
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(
        `[data-multi-column-minimized-chip="${colB2}"] button[aria-label^='Restore ']`,
      )!,
    );
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b), colA, colDiff, colB1, colB2]);
    });
    store.closeSurfaces(ref(b), [
      `browser:${snapBravoOther1.tabId}`,
      `browser:${snapBravoOther2.tabId}`,
    ]);
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b), colA, colDiff]);
    });

    // F9: Focused on Bravo, + Add -> Artifacts detects Alpha's open card, focuses colA, and opens no duplicate session.
    await userEvent.click(column(b).getByTestId("draft"));
    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-add-button]")!,
    );
    await userEvent.hover(page.getByRole("menuitem", { name: /Artifacts/ }));
    await expect.element(page.getByRole("menuitem", { name: /Shared Canvas.*Open/ })).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /Shared Canvas/ }));
    await vi.waitFor(() => {
      expect(
        document
          .querySelector(`[data-multi-column-card="${colA}"]`)
          ?.getAttribute("data-multi-column-focused"),
      ).toBe("true");
    });
    expect(openSpy).not.toHaveBeenCalled();

    // F1: Minimizing preserves colA as canonical (even though snapB is newer) and restores colA in its saved slot before Diff.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(`[data-multi-column-hide-card="${colA}"]`)!,
    );
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll(
          '[data-multi-column-card][data-multi-column-card-category="artifact"]',
        ),
      ).toHaveLength(0);
      expect(document.querySelectorAll("[data-multi-column-minimized-chip]")).toHaveLength(1);
      expect(document.querySelector(`[data-multi-column-minimized-chip="${colA}"]`)).not.toBeNull();
    });
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(a))
        .minimizedSurfaceIds,
    ).toContain(`browser:${snapA.tabId}`);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(b))
        .minimizedSurfaceIds,
    ).toContain(`browser:${snapB.tabId}`);

    // F9: From Bravo, + Add -> Artifacts shows Minimized and restores colA into its exact saved slot before Diff.
    await userEvent.click(column(b).getByTestId("draft"));
    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-add-button]")!,
    );
    await userEvent.hover(page.getByRole("menuitem", { name: /Artifacts/ }));
    await expect
      .element(page.getByRole("menuitem", { name: /Shared Canvas.*Minimized/ }))
      .toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /Shared Canvas/ }));
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b), colA, colDiff]);
      expect(document.querySelectorAll("[data-multi-column-minimized-chip]")).toHaveLength(0);
    });
    expect(openSpy).not.toHaveBeenCalled();

    // F2 + F6: Triggering Cmd+W on Bravo (whose raw activeSurfaceId is suppressed browser:tab-b) closes both colA and tab-b once, with only canonical remembered in Closed.
    store.openBrowser(ref(b), snapB.tabId);
    closeCalls.length = 0;
    useClosedViewStore.setState({ entries: [] });
    await userEvent.click(screen.getByTestId(`shortcut-close-${b.id}`));
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll(
          '[data-multi-column-card][data-multi-column-card-category="artifact"]',
        ),
      ).toHaveLength(0);
      expect(visible()).toEqual([id(a), id(b), colDiff]);
    });
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(a)).surfaces.map(
        (s) => s.id,
      ),
    ).toEqual(["diff"]);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(b)).surfaces,
    ).toEqual([]);
    expect(closeCalls).toEqual([
      { threadId: b.id, tabId: snapB.tabId },
      { threadId: a.id, tabId: snapA.tabId },
    ]);
    await vi.waitFor(() => {
      expect(useClosedViewStore.getState().entries).toHaveLength(1);
    });
    expect(useClosedViewStore.getState().entries[0]).toMatchObject({
      kind: "browser",
      threadRef: ref(a),
    });

    // F7: Preserves a collapsed sibling panel during linked minimize and restores a retained collapsed sibling via + Add.
    publishSnapshot(a, snapA);
    store.openBrowser(ref(a), snapA.tabId);
    store.open(ref(a), "files");
    store.close(ref(a));
    publishSnapshot(b, snapB);
    store.openBrowser(ref(b), snapB.tabId);
    const colB = groupToolColumnKey(ref(b), `browser:${snapB.tabId}`);
    await vi.waitFor(() => {
      expect(visible()).toEqual([id(a), id(b), colB]);
    });
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(`[data-multi-column-hide-card="${colB}"]`)!,
    );
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-multi-column-minimized-chip]")).toHaveLength(1);
    });
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(a)).isOpen,
    ).toBe(false);

    // Closing Bravo's minimized chip closes both Bravo's and Alpha's artifact surfaces cleanly.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(
        "[data-multi-column-minimized-chip] button[aria-label^='Close ']",
      )!,
    );
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-multi-column-minimized-chip]")).toHaveLength(0);
    });
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(a)).surfaces.some(
        (s) => s.id === `browser:${snapA.tabId}`,
      ),
    ).toBe(false);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(b)).surfaces,
    ).toEqual([]);

    // Re-add retained artifact only on collapsed Alpha -> + Add from Bravo restores Alpha's existing card without opening a new session.
    store.openBrowser(ref(a), snapA.tabId);
    store.close(ref(a));
    await userEvent.click(column(b).getByTestId("draft"));
    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-add-button]")!,
    );
    await userEvent.hover(page.getByRole("menuitem", { name: /Artifacts/ }));
    await userEvent.click(page.getByRole("menuitem", { name: /Shared Canvas/ }));
    await vi.waitFor(() => {
      expect(
        selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(a)).isOpen,
      ).toBe(true);
      expect(
        document.querySelectorAll(
          '[data-multi-column-card][data-multi-column-card-category="artifact"]',
        ),
      ).toHaveLength(1);
    });
    expect(openSpy).not.toHaveBeenCalled();

    // F12: When a fork (Bravo) and owner (Alpha) share one preview session (same owner + tabId),
    // closing the merged card removes both surfaces while sending only one close RPC.
    store.openBrowser(ref(b), snapA.tabId, ref(a));
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll(
          '[data-multi-column-card][data-multi-column-card-category="artifact"]',
        ),
      ).toHaveLength(1);
    });
    closeCalls.length = 0;
    useClosedViewStore.setState({ entries: [] });
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(`[data-multi-column-close-card="${colA}"]`)!,
    );
    await vi.waitFor(() => {
      expect(
        document.querySelectorAll(
          '[data-multi-column-card][data-multi-column-card-category="artifact"]',
        ),
      ).toHaveLength(0);
    });
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(a)).surfaces.some(
        (s) => s.id === `browser:${snapA.tabId}`,
      ),
    ).toBe(false);
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, ref(b)).surfaces,
    ).toEqual([]);
    expect(closeCalls).toEqual([{ threadId: a.id, tabId: snapA.tabId }]);
    await vi.waitFor(() => {
      expect(useClosedViewStore.getState().entries).toHaveLength(1);
    });

    // F11: When Alpha already holds 2/2 artifacts (one bound to an archived/missing source + one other),
    // opening an active replacement for that artifact supersedes the stale tab during quota enforcement instead of being minimized.
    const archivedThreadId = ThreadId.make("archived-source");
    const snapArchived: PreviewSessionSnapshot = {
      threadId: a.id,
      tabId: "art-tab-archived",
      runtime: "server",
      artifactThreadId: archivedThreadId,
      artifactItemId: TurnItemId.make("item-art-archived"),
      navStatus: { _tag: "Success", url: sharedUrl, title: "Shared Canvas" },
      canGoBack: false,
      canGoForward: false,
      updatedAt: "2026-12-28T00:00:00.000Z",
    };
    const snapAlphaOther: PreviewSessionSnapshot = {
      threadId: a.id,
      tabId: "art-tab-alpha-other",
      runtime: "server",
      artifactItemId: TurnItemId.make("item-art-alpha-other"),
      navStatus: { _tag: "Success", url: otherUrl1, title: "Alpha Other" },
      canGoBack: false,
      canGoForward: false,
      updatedAt: "2026-12-28T00:01:00.000Z",
    };
    const snapReplacement: PreviewSessionSnapshot = {
      threadId: a.id,
      tabId: "art-tab-replacement",
      runtime: "server",
      artifactItemId: TurnItemId.make("item-art-replacement"),
      navStatus: { _tag: "Success", url: sharedUrl, title: "Shared Canvas" },
      canGoBack: false,
      canGoForward: false,
      updatedAt: "2026-12-28T00:06:00.000Z",
    };
    publishSnapshot(a, snapArchived);
    store.openBrowser(ref(a), snapArchived.tabId);
    publishSnapshot(a, snapAlphaOther);
    store.openBrowser(ref(a), snapAlphaOther.tabId);
    const colArchived = groupToolColumnKey(ref(a), `browser:${snapArchived.tabId}`);
    const colAlphaOther = groupToolColumnKey(ref(a), `browser:${snapAlphaOther.tabId}`);
    const colReplacement = groupToolColumnKey(ref(a), `browser:${snapReplacement.tabId}`);
    await vi.waitFor(() => {
      expect(visible()).toContain(colArchived);
      expect(visible()).toContain(colAlphaOther);
    });
    publishSnapshot(a, snapReplacement);
    store.openBrowser(ref(a), snapReplacement.tabId);
    await vi.waitFor(() => {
      expect(visible()).toContain(colReplacement);
      expect(visible()).not.toContain(colArchived);
      expect(visible()).toContain(colAlphaOther);
      expect(document.querySelectorAll("[data-multi-column-minimized-chip]")).toHaveLength(0);
    });
  } finally {
    closeSpy.mockRestore();
    openSpy.mockRestore();
    registry.dispose();
  }
});

function GroupDestinationProbe({
  registry,
  thread,
}: {
  registry: AtomRegistry.AtomRegistry;
  thread: EnvironmentThreadShell;
}) {
  return (
    <RegistryContext value={registry}>
      <GroupDestinationOutput thread={thread} />
    </RegistryContext>
  );
}

function GroupDestinationOutput({ thread }: { thread: EnvironmentThreadShell }) {
  return (
    <output data-testid="group-destination">{JSON.stringify(useGroupDestination(thread))}</output>
  );
}

it("defers redirecting a delegated thread into a group until its parent environment loads", async () => {
  await page.viewport(1800, 900);
  resetStores();
  const parentEnv = EnvironmentId.make("env-parent-delegation");
  const parentId = ThreadId.make("delegating-parent");
  const delegatedFrom = { environmentId: parentEnv, threadId: parentId, title: "Parent" };
  const child: EnvironmentThreadShell = {
    ...makeThreadShell({ id: "delegated-child", title: "Delegated Child", group: GROUP_ONE }),
    delegatedFrom,
  };
  const childSource = {
    ...child.source,
    lineage: child.lineage,
    archivedAt: null,
    delegatedFrom,
  } as unknown as OrchestrationV2ThreadShell;
  const parentSource = (archivedAt: string | null) =>
    ({
      ...a.source,
      id: parentId,
      lineage: { rootThreadId: parentId, parentThreadId: null, relationshipToParent: null },
      archivedAt,
    }) as unknown as OrchestrationV2ThreadShell;
  const shellOf = (
    status: EnvironmentShellState["status"],
    threads: readonly OrchestrationV2ThreadShell[],
  ): EnvironmentShellState => ({
    ...EMPTY_SHELL_STATE,
    status,
    snapshot:
      status === "empty"
        ? Option.none()
        : Option.some({
            schemaVersion: 1,
            snapshotSequence: 1,
            projects: [],
            threads: [...threads],
            archivedThreads: [],
          }),
    error: Option.none(),
  });
  const connectionOf = (phase: SupervisorConnectionState["phase"]): SupervisorConnectionState => ({
    ...AVAILABLE_CONNECTION_STATE,
    desired: true,
    phase,
  });

  const registries: AtomRegistry.AtomRegistry[] = [];
  const nextRegistry = (options: {
    readonly parentInCatalog: boolean;
    readonly parentPhase?: SupervisorConnectionState["phase"];
    readonly parentStatus?: EnvironmentShellState["status"];
    readonly parentThreads?: readonly OrchestrationV2ThreadShell[];
  }) => {
    const entries = new Map([
      [
        ENV_ID,
        {
          target: new PrimaryConnectionTarget({
            environmentId: ENV_ID,
            label: "Child Env",
            httpBaseUrl: "http://127.0.0.1:4100",
            wsBaseUrl: "ws://127.0.0.1:4100",
          }),
          profile: Option.none(),
          enabled: true,
        },
      ],
      ...(options.parentInCatalog
        ? [
            [
              parentEnv,
              {
                target: new BearerConnectionTarget({
                  environmentId: parentEnv,
                  connectionId: "parent-conn",
                  label: "Parent Env",
                }),
                profile: Option.none(),
                enabled: true,
              },
            ] as const,
          ]
        : []),
    ]);
    const skip = { skipInitialRun: true } as const;
    const registry = AtomRegistry.make({
      initialValues: [
        Atom.initialValue(
          environmentCatalog.catalogAtom,
          AsyncResult.success({ isReady: true, entries }),
          skip,
        ),
        Atom.initialValue(serverEnvironment.threadGroupsEnabledAtom(ENV_ID), true, skip),
        Atom.initialValue(
          environmentCatalog.stateAtom(ENV_ID),
          AsyncResult.success(connectionOf("connected")),
          skip,
        ),
        Atom.initialValue(
          environmentShell.stateAtom(ENV_ID),
          AsyncResult.success(shellOf("live", [childSource])),
          skip,
        ),
        ...(options.parentInCatalog
          ? [
              Atom.initialValue(
                environmentCatalog.stateAtom(parentEnv),
                AsyncResult.success(connectionOf(options.parentPhase ?? "connecting")),
                skip,
              ),
              Atom.initialValue(
                environmentShell.stateAtom(parentEnv),
                AsyncResult.success(
                  shellOf(options.parentStatus ?? "empty", options.parentThreads ?? []),
                ),
                skip,
              ),
            ]
          : []),
      ],
    });
    registries.push(registry);
    return registry;
  };

  const grouped = JSON.stringify({ groupId: GROUP_ONE.id, fromUngrouped: false });
  const steps: ReadonlyArray<Parameters<typeof nextRegistry>[0] & { readonly expected: string }> = [
    { parentInCatalog: true, parentPhase: "connecting", parentStatus: "empty", expected: "null" },
    {
      parentInCatalog: true,
      parentPhase: "connecting",
      parentStatus: "cached",
      parentThreads: [],
      expected: "null",
    },
    {
      parentInCatalog: true,
      parentPhase: "connected",
      parentStatus: "live",
      parentThreads: [parentSource(null)],
      expected: "null",
    },
    {
      parentInCatalog: true,
      parentPhase: "connected",
      parentStatus: "live",
      parentThreads: [parentSource("2026-03-17T20:00:00.000Z")],
      expected: grouped,
    },
    { parentInCatalog: false, expected: grouped },
    { parentInCatalog: true, parentPhase: "offline", parentStatus: "empty", expected: grouped },
  ];

  try {
    await using screen = await render(
      <GroupDestinationProbe registry={nextRegistry(steps[0]!)} thread={child} />,
    );
    const output = screen.getByTestId("group-destination");
    await expect.element(output).toHaveTextContent(steps[0]!.expected);
    for (const step of steps.slice(1)) {
      await screen.rerender(<GroupDestinationProbe registry={nextRegistry(step)} thread={child} />);
      await expect.element(output).toHaveTextContent(step.expected);
    }
  } finally {
    for (const registry of registries) registry.dispose();
  }
});
