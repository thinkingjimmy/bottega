/**
 * [INPUT]: MultiColumnWorkspaceShell, MultiColumnMainChatColumn/Header components, real useRightPanelStore, and zero-mock AtomRegistry snapshots.
 * [OUTPUT]: Browser tests covering group-level stable layout persistence, always-on TopShelf, main Chat peer drag/hide keep-alive and 1-card safety floor, single-card maximize/restore, Agent <4 vs >=4 column rule, simplified group thread card headers, single-thread settle + whole-group auto-close, and group dissolution cleanup.
 * [POS]: Zero-mock browser test coverage for Multi-column × Thread Groups workspace engine.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  AuthStandardClientScopes,
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type AuthSessionState,
  type ThreadGroup,
} from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { WorkspaceTitlebarControls } from "~/components/chat/PanelLayoutControls";
import { SidebarProvider } from "~/components/ui/sidebar";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { registerSettleAndAdvance } from "~/settleAndAdvance";
import { environmentCatalog } from "~/connection/catalog";
import { environmentSummaries } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { environmentServerConfigsAtom, serverEnvironment } from "~/state/server";
import { environmentSession, environmentSessionStatesAtom } from "~/state/session";
import { environmentThreadShells, threadEnvironment } from "~/state/threads";
import { render } from "../../../test/render";

import { __resetMultiColumnGroupLayoutsForTests } from "./multiColumnGroupWorkspace.logic";
import { __resetMultiColumnWeightsStoreForTests } from "./multiColumnResize.logic";
import {
  MULTI_COLUMN_CHAT_COLUMN_CLASS,
  MULTI_COLUMN_CHAT_HEADER_CLASS,
  MultiColumnHeaderAddTrigger,
  MultiColumnMainChatColumn,
  MultiColumnMainChatHeader,
  MultiColumnMainChatHeaderLeading,
  MultiColumnMainChatHeaderTrailing,
  MultiColumnWorkspaceShell,
  useMultiColumnWorkspace,
  type MultiColumnAddActionProps,
  type MultiColumnWorkspaceState,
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

function createGroupTestRegistry(threads: readonly EnvironmentThreadShell[]) {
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
      seed(serverEnvironment.threadGroupsEnabledAtom(ENV_ID), true),
      seed(environmentThreadShells.threadShellsAtom, threads),
      seed(environmentThreadShells.visibleThreadShellsAtom, threads),
      seed(environmentThreadShells.delegatedUnderParentAtom, new Set<string>()),
      ...threads.flatMap((thread) => {
        const ref = scopeThreadRef(thread.environmentId, thread.id);
        return [
          seed(environmentThreadShells.quietThreadShellAtom(ref), thread),
          seed(environmentThreadShells.sideChatsAtom(ref), []),
        ];
      }),
      seed(environmentProjects.projectsAtom, [PROJECT]),
      seed(environmentSummaries.connectedEnvironmentIdsAtom, [ENV_ID]),
      seed(environmentSummaries.identitiesAtom, [
        { environmentId: ENV_ID, label: "Local Machine" },
      ]),
      seed(environmentSessionStatesAtom(ENV_ID), [AsyncResult.success(AUTH_SESSION)]),
    ],
  });
  for (const atom of atoms) registry.mount(atom);
  return registry;
}

function resetStores() {
  __resetMultiColumnGroupLayoutsForTests();
  __resetMultiColumnWeightsStoreForTests();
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
  mainThreadTitle,
  onWorkspace,
}: {
  readonly threadId: ThreadId;
  readonly mainThreadTitle: string;
  readonly onWorkspace?: ((workspace: MultiColumnWorkspaceState) => void) | undefined;
}) {
  const threadRef = scopeThreadRef(ENV_ID, threadId);
  const rightPanelState = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, threadRef),
  );
  const workspace = useMultiColumnWorkspace({
    embedded: false,
    poppedOut: false,
    compactSheet: false,
    threadRef,
    rightPanelState,
    previewSessions: {},
  });
  onWorkspace?.(workspace);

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
    <div className="flex h-dvh w-screen overflow-hidden">
      <MultiColumnWorkspaceShell
        workspace={workspace}
        mainThreadTitle={mainThreadTitle}
        activeSurfaceId={rightPanelState.activeSurfaceId}
        rightPanelOpen={rightPanelState.isOpen}
        previewSessions={{}}
        desktopByTabId={{}}
        terminalLabelsById={new Map()}
        addActions={addActions}
        onCloseSheet={() => useRightPanelStore.getState().close(threadRef)}
        onCloseSurface={(surface: RightPanelSurface) =>
          useRightPanelStore.getState().closeSurface(threadRef, surface.id)
        }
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
          const inner = (
            <div data-rendered-surface={surface.id} className="flex flex-col gap-2 p-3 text-sm">
              <span>Surface: {surface.id}</span>
              <input
                data-testid={`card-input-${surface.id}`}
                aria-label={`Draft for ${surface.id}`}
                className="border px-2 py-1"
              />
            </div>
          );
          // Mirror real embedded ChatView rendering MultiColumnMainChatColumn inside peer thread cards.
          return surface.kind === "thread" ? (
            <MultiColumnMainChatColumn
              data-embedded-chat-column={surface.id}
              className="flex flex-1 flex-col"
            >
              {inner}
            </MultiColumnMainChatColumn>
          ) : (
            inner
          );
        }}
      >
        <WorkspaceTitlebarControls
          showMaximizeControl={false}
          rightPanelOpen={rightPanelState.isOpen}
          animationsActive={false}
          maximized={false}
          onToggleMaximized={() => {}}
          maximizeShortcutLabel={null}
        >
          <MultiColumnHeaderAddTrigger
            workspace={workspace}
            previewSessions={{}}
            addActions={addActions}
          />
        </WorkspaceTitlebarControls>
        <MultiColumnMainChatColumn
          data-chat-column=""
          className={`flex flex-1 flex-col ${MULTI_COLUMN_CHAT_COLUMN_CLASS}`}
        >
          <MultiColumnMainChatHeader
            data-chat-header=""
            className={`flex h-10 items-center justify-between border-b px-3 ${MULTI_COLUMN_CHAT_HEADER_CLASS}`}
          >
            <div className="flex items-center gap-1.5">
              <MultiColumnMainChatHeaderLeading />
              <span>{mainThreadTitle}</span>
            </div>
            <MultiColumnMainChatHeaderTrailing />
          </MultiColumnMainChatHeader>
          <div className="flex flex-1 flex-col gap-2 p-3">
            <input
              data-testid="main-chat-draft"
              aria-label="Main chat draft"
              className="border px-2 py-1"
            />
          </div>
        </MultiColumnMainChatColumn>
      </MultiColumnWorkspaceShell>
    </div>
  );
}

function MountedGroupWorkspace(props: {
  readonly registry: AtomRegistry.AtomRegistry;
  readonly threadId: ThreadId;
  readonly mainThreadTitle: string;
  readonly sidebarOpen?: boolean;
  readonly onWorkspace?: (workspace: MultiColumnWorkspaceState) => void;
}) {
  return (
    <RegistryContext value={props.registry}>
      <SidebarProvider defaultOpen={props.sidebarOpen ?? true}>
        <GroupWorkspaceHarness
          threadId={props.threadId}
          mainThreadTitle={props.mainThreadTitle}
          onWorkspace={props.onWorkspace}
        />
      </SidebarProvider>
    </RegistryContext>
  );
}

describe("MultiColumnGroupWorkspace", () => {
  it("keeps TopShelf always active in group mode, starts manual-merge groups with anchor only, and restores stable layout across member switches and background updates", async () => {
    await page.viewport(1440, 900);
    resetStores();

    const tA = makeThreadShell({ id: "grp-a", title: "Lead Task", group: GROUP_ONE });
    const tB = makeThreadShell({ id: "grp-b", title: "Frontend Task", group: GROUP_ONE });
    const tC = makeThreadShell({ id: "grp-c", title: "Backend Task", group: GROUP_ONE });
    const solo = makeThreadShell({ id: "solo-other", title: "Solo Task", group: null });

    const registries: AtomRegistry.AtomRegistry[] = [];
    const makeReg = (list: readonly EnvironmentThreadShell[]) => {
      const reg = createGroupTestRegistry(list);
      registries.push(reg);
      return reg;
    };

    try {
      const wsRef = { current: null as MultiColumnWorkspaceState | null };
      const initialReg = makeReg([tA, tB, tC, solo]);
      await using screen = await render(
        <MountedGroupWorkspace
          registry={initialReg}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );

      // Manual-merge initial state: only anchor thread on canvas, yet TopShelf stays active.
      await vi.waitFor(() => {
        expect(wsRef.current?.groupMode).toBe(true);
        expect(document.querySelector("[data-multi-column-top-shelf]")).not.toBeNull();
        expect(document.querySelectorAll("[data-multi-column-card]").length).toBe(0);
      });
      expect(wsRef.current!.groupContext?.visibleThreadKeys).toEqual(
        new Set([scopedThreadKey(scopeThreadRef(ENV_ID, tA.id))]),
      );

      // Open peer thread B and Diff card, then customize column order.
      wsRef.current!.groupContext!.onOpenGroupThread(tB);
      useRightPanelStore.getState().open(scopeThreadRef(ENV_ID, tA.id), "diff");

      await vi.waitFor(() => {
        expect(document.querySelector('[data-multi-column-card="thread:grp-b"]')).not.toBeNull();
        expect(document.querySelector('[data-multi-column-card="diff"]')).not.toBeNull();
      });

      // Move main chat after peer B -> visual order becomes [thread:grp-b, chat, diff].
      wsRef.current!.reorderColumns("chat", "thread:grp-b");
      await vi.waitFor(() => {
        expect(wsRef.current?.orderedColumnIds).toEqual(["thread:grp-b", "chat", "diff"]);
      });

      // Switch to ungrouped thread, then return to member B -> exact group layout [chat(tB), thread:grp-a, diff] restores.
      await screen.rerender(
        <MountedGroupWorkspace
          registry={initialReg}
          threadId={solo.id}
          mainThreadTitle={solo.title}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );
      await vi.waitFor(() => {
        expect(wsRef.current?.groupMode).toBe(false);
      });

      await screen.rerender(
        <MountedGroupWorkspace
          registry={initialReg}
          threadId={tB.id}
          mainThreadTitle={tB.title}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );
      await vi.waitFor(() => {
        expect(wsRef.current?.groupMode).toBe(true);
        expect(wsRef.current?.orderedColumnIds).toEqual(["chat", "thread:grp-a", "diff"]);
        expect(document.querySelector('[data-multi-column-card="thread:grp-a"]')).not.toBeNull();
        expect(document.querySelector('[data-multi-column-card="diff"]')).not.toBeNull();
      });

      // Background update on off-canvas member C never reorders columns or opens C.
      const updatedReg = makeReg([
        tA,
        tB,
        makeThreadShell({
          id: "grp-c",
          title: "Backend Task",
          group: GROUP_ONE,
          updatedAt: "2026-03-17T21:00:00.000Z",
        }),
        solo,
      ]);
      await screen.rerender(
        <MountedGroupWorkspace
          registry={updatedReg}
          threadId={tB.id}
          mainThreadTitle={tB.title}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );
      await vi.waitFor(() => {
        expect(wsRef.current?.orderedColumnIds).toEqual(["chat", "thread:grp-a", "diff"]);
        expect(document.querySelector('[data-multi-column-card="thread:grp-c"]')).toBeNull();
      });
    } finally {
      for (const reg of registries) reg.dispose();
    }
  });

  it("treats main Chat as a peer column with visual reorder, DOM keep-alive hide, and 1-card safety floor", async () => {
    await page.viewport(1440, 900);
    resetStores();

    const tA = makeThreadShell({ id: "peer-a", title: "Primary Thread", group: GROUP_ONE });
    const tB = makeThreadShell({ id: "peer-b", title: "Secondary Thread", group: GROUP_ONE });
    const registry = createGroupTestRegistry([tA, tB]);

    try {
      const wsRef = { current: null as MultiColumnWorkspaceState | null };
      await using screen = await render(
        <MountedGroupWorkspace
          registry={registry}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );

      await vi.waitFor(() => {
        expect(wsRef.current?.groupMode).toBe(true);
      });

      // Single visible card: main chat Hide button must be disabled (safety floor).
      const hideMainBtn = document.querySelector<HTMLButtonElement>(
        '[data-multi-column-hide-card="chat"]',
      );
      expect(hideMainBtn?.disabled).toBe(true);
      expect(document.querySelector('[data-multi-column-drag-handle="chat"]')).not.toBeNull();

      // Type a draft into the main chat input before reordering and hiding.
      const draftInput = screen.getByTestId("main-chat-draft");
      await userEvent.type(draftInput, "Keep my unsent draft");
      await expect.element(draftInput).toHaveValue("Keep my unsent draft");

      // Open peer B -> main chat Hide button enables.
      wsRef.current!.groupContext!.onOpenGroupThread(tB);
      await vi.waitFor(() => {
        expect(document.querySelector('[data-multi-column-card="thread:peer-b"]')).not.toBeNull();
        expect(
          document.querySelector<HTMLButtonElement>('[data-multi-column-hide-card="chat"]')
            ?.disabled,
        ).toBe(false);
      });

      // Reorder main chat to the right of peer B and verify actual painted CSS Grid positions.
      wsRef.current!.reorderColumns("chat", "thread:peer-b");
      await vi.waitFor(() => {
        const mainRect = document
          .querySelector<HTMLElement>("[data-chat-column]")!
          .getBoundingClientRect();
        const peerRect = document
          .querySelector<HTMLElement>('[data-multi-column-card="thread:peer-b"]')!
          .getBoundingClientRect();
        expect(peerRect.left).toBeLessThan(mainRect.left);
      });

      // Hide main chat -> main chat stays mounted in DOM (hidden), peer B becomes sole card with disabled Hide.
      await userEvent.click(
        document.querySelector<HTMLButtonElement>('[data-multi-column-hide-card="chat"]')!,
      );
      await vi.waitFor(() => {
        expect(
          document
            .querySelector<HTMLElement>("[data-multi-column-workspace]")
            ?.getAttribute("data-multi-column-chat-hidden"),
        ).toBe("true");
        expect(
          document.querySelector<HTMLButtonElement>('[data-multi-column-hide-card="thread:peer-b"]')
            ?.disabled,
        ).toBe(true);
        // Embedded peer chat column must NOT inherit main chat's hidden visibility from MultiColumnChatColumnContext.
        const embeddedPeer = document.querySelector<HTMLElement>(
          '[data-embedded-chat-column="thread:peer-b"]',
        )!;
        expect(getComputedStyle(embeddedPeer).display).not.toBe("none");
      });

      // Reopen main chat -> DOM was kept alive and draft text survived untouched.
      wsRef.current!.groupContext!.onOpenGroupThread(tA);
      await vi.waitFor(() => {
        expect(
          document
            .querySelector<HTMLElement>("[data-multi-column-workspace]")
            ?.getAttribute("data-multi-column-chat-hidden"),
        ).toBeNull();
      });
      await expect
        .element(screen.getByTestId("main-chat-draft"))
        .toHaveValue("Keep my unsent draft");
    } finally {
      registry.dispose();
    }
  });

  it("maximizes and restores any visible card while keeping hidden cards mounted and auto-restores when a new card opens", async () => {
    await page.viewport(1440, 900);
    resetStores();

    const tA = makeThreadShell({ id: "max-a", title: "Spec Thread", group: GROUP_ONE });
    const tB = makeThreadShell({ id: "max-b", title: "Review Thread", group: GROUP_ONE });
    const registry = createGroupTestRegistry([tA, tB]);

    try {
      const wsRef = { current: null as MultiColumnWorkspaceState | null };
      await using screen = await render(
        <MountedGroupWorkspace
          registry={registry}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );

      await vi.waitFor(() => {
        expect(wsRef.current?.groupMode).toBe(true);
      });

      // Single card -> More menu has no Maximize item yet.
      await userEvent.click(
        document.querySelector<HTMLButtonElement>('[data-multi-column-card-more="chat"]')!,
      );
      expect(document.querySelector('[data-multi-column-maximize-card="chat"]')).toBeNull();
      await userEvent.keyboard("{Escape}");

      wsRef.current!.groupContext!.onOpenGroupThread(tB);
      await vi.waitFor(() => {
        expect(document.querySelector('[data-multi-column-card="thread:max-b"]')).not.toBeNull();
      });

      // Enter state into both cards so we prove DOM keep-alive during maximize & verify silent focus switching.
      await userEvent.type(screen.getByTestId("main-chat-draft"), "Main state");
      await vi.waitFor(() => {
        expect(
          document.querySelector("[data-chat-column]")?.getAttribute("data-multi-column-focused"),
        ).toBe("true");
        expect(
          document
            .querySelector('[data-multi-column-card="thread:max-b"]')
            ?.getAttribute("data-multi-column-focused"),
        ).toBe("false");
      });
      await userEvent.type(screen.getByTestId("card-input-thread:max-b"), "Peer state");
      await vi.waitFor(() => {
        expect(
          document.querySelector("[data-chat-column]")?.getAttribute("data-multi-column-focused"),
        ).toBe("false");
        expect(
          document
            .querySelector('[data-multi-column-card="thread:max-b"]')
            ?.getAttribute("data-multi-column-focused"),
        ).toBe("true");
      });

      const shell = document.querySelector<HTMLElement>("[data-multi-column-workspace]")!;
      for (const anim of shell.getAnimations()) anim.finish();
      const shellWidth = shell.getBoundingClientRect().width;
      const beforeMainWidth = document
        .querySelector<HTMLElement>("[data-chat-column]")!
        .getBoundingClientRect().width;

      // Maximize main Chat via its More menu -> fills full canvas width, peer B stays mounted & hidden, TopShelf remains mounted.
      await userEvent.click(
        document.querySelector<HTMLButtonElement>('[data-multi-column-card-more="chat"]')!,
      );
      await userEvent.click(
        document.querySelector<HTMLElement>('[data-multi-column-maximize-card="chat"]')!,
      );
      await vi.waitFor(() => {
        for (const anim of shell.getAnimations()) anim.finish();
        expect(wsRef.current?.maximizedColumnId).toBe("chat");
        expect(
          document.querySelector('[data-multi-column-maximized-hidden="thread:max-b"]'),
        ).not.toBeNull();
        expect(document.querySelector("[data-multi-column-top-shelf]")).not.toBeNull();
        const maxWidth = document
          .querySelector<HTMLElement>("[data-chat-column]")!
          .getBoundingClientRect().width;
        expect(maxWidth).toBeGreaterThan(shellWidth - 32);
      });

      // Restore main Chat via its More menu -> side-by-side layout returns and peer B preserved its input state.
      await userEvent.click(
        document.querySelector<HTMLButtonElement>('[data-multi-column-card-more="chat"]')!,
      );
      await userEvent.click(
        document.querySelector<HTMLElement>('[data-multi-column-maximize-card="chat"]')!,
      );
      await vi.waitFor(() => {
        for (const anim of shell.getAnimations()) anim.finish();
        expect(wsRef.current?.maximizedColumnId).toBeNull();
        const restoredWidth = document
          .querySelector<HTMLElement>("[data-chat-column]")!
          .getBoundingClientRect().width;
        expect(Math.abs(restoredWidth - beforeMainWidth)).toBeLessThanOrEqual(4);
      });
      await expect.element(screen.getByTestId("card-input-thread:max-b")).toHaveValue("Peer state");

      // Maximize peer B via header double-click, then open a new Diff card -> maximize automatically exits to show all 3 columns.
      const peerHeader = document.querySelector<HTMLElement>(
        '[data-multi-column-card-header="thread:max-b"]',
      )!;
      await userEvent.dblClick(peerHeader);
      await vi.waitFor(() => {
        expect(wsRef.current?.maximizedColumnId).toBe("thread:max-b");
        expect(
          document.querySelector('[data-multi-column-maximized-hidden="chat"]'),
        ).not.toBeNull();
        // Maximizing peer B hides main chat A without hiding peer B's own embedded chat column.
        const embeddedPeer = document.querySelector<HTMLElement>(
          '[data-embedded-chat-column="thread:max-b"]',
        )!;
        expect(getComputedStyle(embeddedPeer).display).not.toBe("none");
      });

      useRightPanelStore.getState().open(scopeThreadRef(ENV_ID, tA.id), "diff");
      await vi.waitFor(() => {
        expect(wsRef.current?.maximizedColumnId).toBeNull();
        expect(wsRef.current?.renderedColumnIds).toEqual(["chat", "thread:max-b", "diff"]);
      });
      await expect.element(screen.getByTestId("main-chat-draft")).toHaveValue("Main state");
    } finally {
      registry.dispose();
    }
  });

  it("auto-opens live Agent threads up to 4 total columns (incl. expanded Sidebar) and leaves existing columns untouched at >= 4", async () => {
    await page.viewport(1440, 900);
    resetStores();

    const tA = makeThreadShell({
      id: "ag-lead",
      title: "Orchestrator",
      group: GROUP_ONE,
      createdAt: "2026-03-17T19:00:00.000Z",
    });
    const ag1 = makeThreadShell({
      id: "ag-1",
      title: "Agent Worker 1",
      group: GROUP_ONE,
      createdBy: "agent",
      creationSource: "mcp",
      createdAt: "2026-03-17T19:01:00.000Z",
    });
    const ag2 = makeThreadShell({
      id: "ag-2",
      title: "Agent Worker 2",
      group: GROUP_ONE,
      createdBy: "agent",
      creationSource: "mcp",
      createdAt: "2026-03-17T19:02:00.000Z",
    });
    const ag3 = makeThreadShell({
      id: "ag-3",
      title: "Agent Worker 3",
      group: GROUP_ONE,
      createdBy: "agent",
      creationSource: "mcp",
      createdAt: "2026-03-17T19:03:00.000Z",
    });

    const registries: AtomRegistry.AtomRegistry[] = [];
    const makeReg = (list: readonly EnvironmentThreadShell[]) => {
      const reg = createGroupTestRegistry(list);
      registries.push(reg);
      return reg;
    };

    try {
      const wsRef = { current: null as MultiColumnWorkspaceState | null };
      await using screen = await render(
        <MountedGroupWorkspace
          registry={makeReg([tA])}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          sidebarOpen={true}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );

      await vi.waitFor(() => {
        expect(wsRef.current?.groupMode).toBe(true);
        expect(wsRef.current?.orderedColumnIds).toEqual(["chat"]);
      });

      // Sidebar(1) + 1 card = 2 < 4 -> ag1 auto-opens on the right.
      await screen.rerender(
        <MountedGroupWorkspace
          registry={makeReg([tA, ag1])}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          sidebarOpen={true}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );
      await vi.waitFor(() => {
        expect(wsRef.current?.orderedColumnIds).toEqual(["chat", "thread:ag-1"]);
      });

      // Sidebar(1) + 2 cards = 3 < 4 -> ag2 auto-opens on the right (reaching 4 total columns).
      await screen.rerender(
        <MountedGroupWorkspace
          registry={makeReg([tA, ag1, ag2])}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          sidebarOpen={true}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );
      await vi.waitFor(() => {
        expect(wsRef.current?.orderedColumnIds).toEqual(["chat", "thread:ag-1", "thread:ag-2"]);
      });

      // Sidebar(1) + 3 cards = 4 >= 4 -> ag3 stays off-canvas; existing 3 cards remain untouched.
      await screen.rerender(
        <MountedGroupWorkspace
          registry={makeReg([tA, ag1, ag2, ag3])}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          sidebarOpen={true}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );
      await vi.waitFor(() => {
        expect(wsRef.current?.groupContext?.members.some((m) => m.id === ag3.id)).toBe(true);
      });
      expect(wsRef.current?.orderedColumnIds).toEqual(["chat", "thread:ag-1", "thread:ag-2"]);
      expect(document.querySelector('[data-multi-column-card="thread:ag-3"]')).toBeNull();

      // Manual open from groupContext has no hard cap and keeps all existing columns intact.
      wsRef.current!.groupContext!.onOpenGroupThread(ag3);
      await vi.waitFor(() => {
        expect(wsRef.current?.orderedColumnIds).toEqual([
          "chat",
          "thread:ag-1",
          "thread:ag-2",
          "thread:ag-3",
        ]);
      });
    } finally {
      for (const reg of registries) reg.dispose();
    }
  });

  it("simplifies group thread headers, settles individual threads and triggers whole-group settle on last active thread, and cleans up peer cards on dissolution", async () => {
    await page.viewport(1440, 900);
    resetStores();

    const tA = makeThreadShell({ id: "settle-a", title: "Main Task", group: GROUP_ONE });
    const tB = makeThreadShell({ id: "settle-b", title: "Subtask B", group: GROUP_ONE });
    const settledB = makeThreadShell({
      id: "settle-b",
      title: "Subtask B",
      group: GROUP_ONE,
      settledOverride: "settled",
    });

    const settledCalls: Array<string> = [];
    const groupSetCalls: Array<{ readonly threadId: string; readonly group: ThreadGroup | null }> =
      [];
    const sessionAtom = environmentSession.sessionStateAtom(ENV_ID);
    const serverConfigsMap = new Map([[ENV_ID, {}]]);
    const originalRegistryGet = appAtomRegistry.get.bind(appAtomRegistry);
    using _sessionScopeSpy = vi.spyOn(appAtomRegistry, "get").mockImplementation((atom) => {
      if (atom === sessionAtom) return AsyncResult.success(AUTH_SESSION) as never;
      if (atom === environmentServerConfigsAtom) return serverConfigsMap as never;
      return originalRegistryGet(atom);
    });
    using _settleSpy = vi
      .spyOn(threadEnvironment.settle, "run")
      .mockImplementation((_registry, target) => {
        settledCalls.push(target.input.threadId);
        return Effect.succeed({ sequence: 1 });
      });
    using _setGroupSpy = vi
      .spyOn(threadEnvironment.setGroup, "run")
      .mockImplementation((_registry, target) => {
        groupSetCalls.push({ threadId: target.input.threadId, group: target.input.group });
        return Effect.succeed({ sequence: 2 });
      });

    const settleAdvanceSpy = vi.fn();
    const unregisterSettle = registerSettleAndAdvance(settleAdvanceSpy);
    const registries: AtomRegistry.AtomRegistry[] = [];
    const makeReg = (list: readonly EnvironmentThreadShell[]) => {
      const reg = createGroupTestRegistry(list);
      registries.push(reg);
      return reg;
    };

    try {
      const wsRef = { current: null as MultiColumnWorkspaceState | null };
      await using screen = await render(
        <MountedGroupWorkspace
          registry={makeReg([tA, tB])}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );

      await vi.waitFor(() => {
        expect(wsRef.current?.groupMode).toBe(true);
      });

      // Open peer B and a Diff tool card.
      wsRef.current!.groupContext!.onOpenGroupThread(tB);
      useRightPanelStore.getState().open(scopeThreadRef(ENV_ID, tA.id), "diff");

      await vi.waitFor(() => {
        expect(document.querySelector('[data-multi-column-card="thread:settle-b"]')).not.toBeNull();
        expect(document.querySelector('[data-multi-column-card="diff"]')).not.toBeNull();
      });

      // Peer thread card header has unified `[⋯] [×]` (More: Settle/Maximize/Remove from group, NO Snooze; inline Hide `×`) and NO separate Close/Minimize.
      const peerCard = document.querySelector('[data-multi-column-card="thread:settle-b"]')!;
      expect(
        peerCard.querySelector('[data-multi-column-card-more="thread:settle-b"]'),
      ).not.toBeNull();
      expect(
        peerCard.querySelector('[data-multi-column-hide-card="thread:settle-b"]'),
      ).not.toBeNull();
      expect(peerCard.querySelector('button[aria-label^="Minimize"]')).toBeNull();
      expect(peerCard.querySelector('button[aria-label^="Close"]')).toBeNull();

      // Open More menu on peer card: verify Settle & Remove from group exist, NO "Snooze", and Remove dispatches thread.group.set(null).
      await userEvent.click(
        peerCard.querySelector<HTMLButtonElement>(
          '[data-multi-column-card-more="thread:settle-b"]',
        )!,
      );
      expect(
        document.querySelector('[data-multi-column-settle-card="thread:settle-b"]'),
      ).not.toBeNull();
      const removeMenuItem = page.getByRole("menuitem", { name: "Remove from group" });
      await expect.element(removeMenuItem).toBeVisible();
      expect(document.body.textContent).not.toContain("Snooze");
      await userEvent.click(removeMenuItem);
      await vi.waitFor(() => {
        expect(groupSetCalls).toEqual([{ threadId: tB.id, group: null }]);
      });

      // Click Settle inside peer B's More menu -> immediately leaves canvas, dispatches settle for B, does NOT call settleAndAdvance yet.
      await userEvent.click(
        peerCard.querySelector<HTMLButtonElement>(
          '[data-multi-column-card-more="thread:settle-b"]',
        )!,
      );
      await userEvent.click(
        document.querySelector<HTMLElement>('[data-multi-column-settle-card="thread:settle-b"]')!,
      );
      await vi.waitFor(() => {
        expect(document.querySelector('[data-multi-column-card="thread:settle-b"]')).toBeNull();
        expect(settledCalls).toEqual([tB.id]);
      });
      expect(settleAdvanceSpy).not.toHaveBeenCalled();

      // Reflect B as settled in shell, then settle A (the LAST active thread in the group) -> triggers whole-group settleAndAdvance.
      const settledReg = makeReg([tA, settledB]);
      await screen.rerender(
        <MountedGroupWorkspace
          registry={settledReg}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );
      await vi.waitFor(() => {
        expect(
          wsRef.current?.groupContext?.members.find((m) => m.id === tB.id)?.settledOverride,
        ).toBe("settled");
      });

      await userEvent.click(
        document.querySelector<HTMLButtonElement>('[data-multi-column-card-more="chat"]')!,
      );
      await userEvent.click(
        document.querySelector<HTMLElement>('[data-multi-column-settle-card="chat"]')!,
      );
      expect(settleAdvanceSpy).toHaveBeenCalledTimes(1);
      expect(settleAdvanceSpy).toHaveBeenCalledWith(scopeThreadRef(ENV_ID, tA.id));

      // Reopen peer B on canvas, then dissolve the group -> peer B is removed while Diff stays intact.
      wsRef.current!.groupContext!.onOpenGroupThread(settledB);
      await vi.waitFor(() => {
        expect(document.querySelector('[data-multi-column-card="thread:settle-b"]')).not.toBeNull();
      });

      const ungroupedReg = makeReg([
        makeThreadShell({ id: "settle-a", title: "Main Task", group: null }),
        makeThreadShell({ id: "settle-b", title: "Subtask B", group: null }),
      ]);
      await screen.rerender(
        <MountedGroupWorkspace
          registry={ungroupedReg}
          threadId={tA.id}
          mainThreadTitle={tA.title}
          onWorkspace={(ws) => {
            wsRef.current = ws;
          }}
        />,
      );
      await vi.waitFor(() => {
        expect(wsRef.current?.groupMode).toBe(false);
        expect(document.querySelector('[data-multi-column-card="thread:settle-b"]')).toBeNull();
        expect(document.querySelector('[data-multi-column-card="diff"]')).not.toBeNull();
      });
    } finally {
      unregisterSettle();
      for (const reg of registries) reg.dispose();
    }
  });

  it("integrates TopShelf group pill, status-bucket chips popover, and group-aware + Add menu with the workspace engine", async () => {
    await page.viewport(1440, 900);
    resetStores();

    const tA = makeThreadShell({ id: "int-a", title: "Lead Task", group: GROUP_ONE });
    const tB = makeThreadShell({ id: "int-b", title: "Frontend Task", group: GROUP_ONE });
    const tC = makeThreadShell({ id: "int-c", title: "Backend Task", group: GROUP_ONE });
    const registry = createGroupTestRegistry([tA, tB, tC]);

    try {
      await using screen = await render(
        <MountedGroupWorkspace registry={registry} threadId={tA.id} mainThreadTitle={tA.title} />,
      );

      // TopShelf renders in group mode with group header pill + aggregate "other" chip for off-canvas peers B & C.
      await vi.waitFor(() => {
        expect(
          document
            .querySelector("[data-multi-column-top-shelf]")
            ?.getAttribute("data-multi-column-top-shelf-mode"),
        ).toBe("group");
        expect(
          document.querySelector("[data-multi-column-group-shelf-left]")?.textContent,
        ).toContain(GROUP_ONE.name);
        expect(
          document
            .querySelector('[data-multi-column-group-chip="other"]')
            ?.getAttribute("data-multi-column-group-chip-mode"),
        ).toBe("aggregate");
      });

      // Open the aggregate chip popover and click Frontend Task -> opens thread:int-b on canvas, leaving only C in the single chip.
      await userEvent.click(
        document.querySelector<HTMLButtonElement>('[data-multi-column-group-chip="other"]')!,
      );
      const peerRow = page.getByRole("button", { name: "Frontend Task", exact: true });
      await expect.element(peerRow).toBeVisible();
      await userEvent.click(peerRow);

      await vi.waitFor(() => {
        expect(document.querySelector('[data-multi-column-card="thread:int-b"]')).not.toBeNull();
        expect(
          document
            .querySelector('[data-multi-column-group-chip="other"]')
            ?.getAttribute("data-multi-column-group-chip-mode"),
        ).toBe("single");
      });

      // Click the single chip for Backend Task -> opens thread:int-c directly in one click.
      await userEvent.click(
        document.querySelector<HTMLButtonElement>('[data-multi-column-group-chip="other"]')!,
      );
      await vi.waitFor(() => {
        expect(document.querySelector('[data-multi-column-card="thread:int-c"]')).not.toBeNull();
        expect(document.querySelector('[data-multi-column-group-chip="other"]')).toBeNull();
      });

      // Open + Add menu -> shows explicit "Side chat" and keeps group threads out of + Add.
      await userEvent.click(
        document.querySelector<HTMLButtonElement>("[data-multi-column-add-button]")!,
      );
      await expect.element(page.getByRole("menuitem", { name: "Side chat" })).toBeVisible();
      expect(document.body.textContent).not.toContain("Group threads");
      void screen;
    } finally {
      registry.dispose();
    }
  });
});
