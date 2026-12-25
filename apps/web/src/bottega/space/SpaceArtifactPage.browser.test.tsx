/**
 * [INPUT]: SpaceArtifactPage, chat links and settled-thread artifact notice with mocked RPC, preview, and embedded ChatView.
 * [OUTPUT]: Browser tests for Space Ask agent routing (active/none/settled/archived), single anchored 2-item popover, live tab revisits, multi-tab anti-nesting, fromSpace back link, and settled-thread toast.
 * [POS]: Covers Space × Open Artifact workbench collaboration interactions in real Chromium.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId, ProjectId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  OpenArtifactId,
  SpaceFolderId,
  type OpenArtifactChanged,
  type OpenArtifactSummary,
} from "@t3tools/contracts/bottega";
import { PreviewTabId } from "@t3tools/contracts/preview";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useEffect, useEffectEvent } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { useComposerDraftStore } from "~/composerDraftStore";
import { applyPreviewServerSnapshot, resetPreviewStateForTests } from "~/previewStateStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { act, render } from "../../../test/render";
import { SidebarProvider } from "../../components/ui/sidebar";
import { ToastProvider } from "../../components/ui/toast";
import { useThreadArtifactSettledNotice } from "../artifacts/artifactWebviewBridge";
import { ArtifactCard } from "../artifacts/ArtifactCard";
import { MarkdownArtifactLink } from "../artifacts/MarkdownArtifactLink";
import { BaseTableCard } from "../base/BaseToolAction";
import { composerSkillRecords } from "../skills/composerSkills";
import {
  consumePendingSpaceDesignOptions,
  savePendingSpaceDesignOptions,
} from "./spaceDesignDefaults";
import {
  clearCachedOpenArtifactSeeds,
  rememberOpenArtifactSeed,
} from "./spaceArtifactSummaryCache.logic";
import type { SpaceStreamLifecycleState } from "./spaceStreamReadiness.logic";
import { buildSpaceFolderIndex } from "./spaceFolders.logic";
import { SpaceArtifactPage } from "./SpaceArtifactPage";

const envId = EnvironmentId.make("env-1");
const remoteEnvId = EnvironmentId.make("env-remote");
const projId = ProjectId.make("proj-1");
const primaryArtifactId = OpenArtifactId.make("art_primary123456");
const secondaryArtifactId = OpenArtifactId.make("art_second1234567");
const activeThreadId = ThreadId.make("thread-active");
const secondThreadId = ThreadId.make("thread-second");
const settledThreadId = ThreadId.make("thread-settled");
const adoptedThreadId = ThreadId.make("thread-adopted");

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  runAppCommand: vi.fn(),
  runAtomCommand: vi.fn(async () => ({ _tag: "Success" as "Success" | "Failure" })),
  canOperatePreview: true,
  canMutateArtifact: true,
  autoReadyPreview: true,
  directoryFailed: false,
  onSpaceStreamState: null as ((state: SpaceStreamLifecycleState) => void) | null,
  changeAtom: null as Atom.Writable<
    AsyncResult.AsyncResult<OpenArtifactChanged, never>,
    AsyncResult.AsyncResult<OpenArtifactChanged, never>
  > | null,
  shells: {} as Record<
    string,
    {
      id: string;
      title: string;
      projectId: string;
      archivedAt: string | null;
      settledAt: string | null;
      settledOverride: "settled" | "unsettled" | null;
      deletedAt: string | null;
    }
  >,
}));

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    useNavigate: () => mocks.navigate,
    Link: ({
      children,
      to,
      search,
      className,
    }: {
      children: React.ReactNode;
      to: string;
      search?: Record<string, unknown>;
      className?: string;
    }) => (
      <a href={to} data-search={search ? JSON.stringify(search) : undefined} className={className}>
        {children}
      </a>
    ),
  };
});

vi.mock("~/env", () => ({ isElectron: true }));

vi.mock("../../state/environments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/environments")>()),
  useEnvironmentConnected: () => true,
}));

vi.mock("../../state/primaryEnvironment", async () => {
  const actual = await vi.importActual<typeof import("../../state/primaryEnvironment")>(
    "../../state/primaryEnvironment",
  );
  const { Atom: EffectAtom } = await import("effect/reactivity");
  return {
    ...actual,
    primaryEnvironmentIdAtom: EffectAtom.make("env-1"),
  };
});

vi.mock("../../browser/previewRuntime", async () => {
  const actual = await vi.importActual<typeof import("../../browser/previewRuntime")>(
    "../../browser/previewRuntime",
  );
  return {
    ...actual,
    usePreviewAvailable: () => true,
    canOpenDesignOverTunnel: () => false,
  };
});

vi.mock("@t3tools/client-runtime/state/runtime", async () => {
  const actual = await vi.importActual<typeof import("@t3tools/client-runtime/state/runtime")>(
    "@t3tools/client-runtime/state/runtime",
  );
  return {
    ...actual,
    runAtomCommand: mocks.runAtomCommand,
  };
});

vi.mock("../../state/session", async () => {
  const actual = await vi.importActual<typeof import("../../state/session")>("../../state/session");
  return {
    ...actual,
    useEnvironmentScope: (_environmentId: unknown, scope: string) =>
      scope === AuthOrchestrationOperateScope ? mocks.canMutateArtifact : mocks.canOperatePreview,
    useEnvironmentScopeDenied: (_environmentId: unknown, scope: string) =>
      !(scope === AuthOrchestrationOperateScope
        ? mocks.canMutateArtifact
        : mocks.canOperatePreview),
  };
});

vi.mock("../../state/entities", async () => {
  const actual =
    await vi.importActual<typeof import("../../state/entities")>("../../state/entities");
  return {
    ...actual,
    useTimelineVisibleTurnItems: () => [
      {
        item: {
          type: "system_notice",
          id: "item-second",
          threadId: activeThreadId,
          title: "Secondary Deck",
          openArtifactId: secondaryArtifactId,
          openArtifactType: "slides",
        },
      },
    ],
    useQuietThreadShell: (ref: { threadId: string } | null) =>
      ref ? (mocks.shells[ref.threadId] ?? null) : null,
    useThreadShell: (ref: { threadId: string } | null) =>
      ref ? (mocks.shells[ref.threadId] ?? null) : null,
  };
});

vi.mock("../../components/preview/PreviewView", () => ({
  PreviewView: ({
    threadRef,
    tabId,
    onSpaceStreamState,
  }: {
    threadRef: { readonly threadId: string };
    tabId: string;
    onSpaceStreamState?: (state: SpaceStreamLifecycleState) => void;
  }) => {
    const notifyStream = useEffectEvent((state: SpaceStreamLifecycleState) => {
      onSpaceStreamState?.(state);
    });
    useEffect(() => {
      mocks.onSpaceStreamState = (state) => notifyStream(state);
      if (mocks.autoReadyPreview) {
        notifyStream("ready");
        const artifactId = threadRef.threadId.startsWith("space-artifact-")
          ? threadRef.threadId.slice("space-artifact-".length)
          : null;
        if (artifactId) {
          window.dispatchEvent(
            new CustomEvent("bottega:space-toolbar-ready", {
              detail: { artifactId, tabId },
            }),
          );
        }
      }
      return () => {
        mocks.onSpaceStreamState = null;
      };
    }, [tabId, threadRef.threadId]);
    return <div data-testid={`preview-${tabId}`}>Preview {tabId}</div>;
  },
}));

vi.mock("../apps/AppPage", () => ({
  AppView: ({ route, onRoute }: { route?: string; onRoute?: (next: string) => void }) => (
    <div data-testid={`base-view-${route ?? ""}`}>
      Base {route}
      <button type="button" onClick={() => onRoute?.("table/milestones")}>
        Switch Base Table
      </button>
    </div>
  ),
}));

vi.mock("../directory/AppDirectory", () => ({
  useDirectoryCatalog: () => ({
    groups: [
      {
        environmentId: EnvironmentId.make("env-1"),
        pending: false,
        failed: mocks.directoryFailed,
        publishedApps: [],
        baseProjects: mocks.directoryFailed
          ? []
          : [
              {
                app: {
                  projectId: ProjectId.make("proj-1"),
                  projectName: "Bottega",
                  appId: BOTTEGA_BASE_APP_ID,
                  name: "Base",
                  description: "",
                  icon: "database",
                  pinned: false,
                  builtIn: true,
                },
                tables: [
                  { name: "roadmap", tableId: "tbl_roadmap01", description: "", pinned: false },
                  {
                    name: "milestones",
                    tableId: "tbl_milestones02",
                    description: "",
                    pinned: false,
                  },
                ],
              },
            ],
      },
    ],
  }),
}));

vi.mock("../../components/ChatView", () => ({
  default: ({ threadId }: { threadId: ThreadId }) => {
    const ref = scopeThreadRef(envId, threadId);
    return (
      <div data-testid={`embedded-chat-${threadId}`}>
        <MarkdownArtifactLink
          threadRef={ref}
          artifactId={secondaryArtifactId}
          label="Secondary Deck"
        />
        <ArtifactCard
          threadRef={ref}
          item={{
            id: TurnItemId.make("item-primary"),
            title: "Primary Mockup",
            message: "Primary Mockup",
            openArtifactId: primaryArtifactId,
            openArtifactType: "design",
          }}
        />
        <ArtifactCard
          threadRef={ref}
          item={{
            id: TurnItemId.make("item-second"),
            title: "Secondary Deck",
            message: "Secondary Deck",
            openArtifactId: secondaryArtifactId,
            openArtifactType: "slides",
          }}
        />
        <BaseTableCard threadRef={ref} table={{ projectId: projId, name: "roadmap" }} />
      </div>
    );
  },
}));

vi.mock("./spaceFolderRpc", async () => {
  const { Atom: EffectAtom } = await import("effect/reactivity");
  const cmd = (id: string) => ({ id, permissionAtom: () => EffectAtom.make(true) });
  const targetFolderId = SpaceFolderId.make("sfld_topbar001");
  return {
    createSpaceFolder: cmd("createSpaceFolder"),
    updateSpaceFolder: cmd("updateSpaceFolder"),
    deleteSpaceFolder: cmd("deleteSpaceFolder"),
    moveSpaceFolderItems: cmd("moveSpaceFolderItems"),
    useSpaceFolderCatalog: () => ({
      index: buildSpaceFolderIndex([
        {
          environmentId: EnvironmentId.make("env-1"),
          snapshot: {
            folders: [
              {
                id: targetFolderId,
                projectId: ProjectId.make("proj-1"),
                name: "Launch Deck Folder",
                description: null,
                parentId: null,
                defaultDesignSystemId: null,
                createdAt: "2026-12-01T10:00:00.000Z",
                updatedAt: "2026-12-10T10:00:00.000Z",
              },
            ],
            memberships: [],
          },
        },
      ]),
      readableEnvironmentIds: [EnvironmentId.make("env-1")],
      writableEnvironmentIds: new Set([EnvironmentId.make("env-1")]),
      environmentStatusById: new Map([[EnvironmentId.make("env-1"), "ready" as const]]),
      waitingEnvironmentIds: new Set<EnvironmentId>(),
      pending: false,
      failed: false,
    }),
  };
});

vi.mock("../apps/appRpc", async () => {
  const { Atom: EffectAtom } = await import("effect/reactivity");
  const EffectAsyncResult = await import("effect/reactivity/AsyncResult");
  const cmd = (id: string) => ({ id, permissionAtom: () => EffectAtom.make(true) });
  const changeAtom = EffectAtom.make<AsyncResult.AsyncResult<OpenArtifactChanged, never>>(
    EffectAsyncResult.success<OpenArtifactChanged>({ reason: "library" }),
  );
  mocks.changeAtom = changeAtom;
  return {
    runAppCommand: mocks.runAppCommand,
    openOpenArtifact: cmd("openOpenArtifact"),
    activateOpenArtifact: cmd("activateOpenArtifact"),
    setOpenArtifactToolbar: cmd("setOpenArtifactToolbar"),
    resolveOpenArtifactChat: cmd("resolveOpenArtifactChat"),
    updateOpenArtifact: cmd("updateOpenArtifact"),
    deleteOpenArtifact: cmd("deleteOpenArtifact"),
    restoreOpenArtifact: cmd("restoreOpenArtifact"),
    openArtifactChanges: (_target: {
      readonly environmentId: EnvironmentId;
      readonly input: Record<string, never>;
    }) => changeAtom,
  };
});

function makeSummary(overrides: Partial<OpenArtifactSummary> = {}): OpenArtifactSummary {
  return {
    id: primaryArtifactId,
    title: "Primary Mockup",
    type: "design",
    projectId: projId,
    projectName: "Bottega",
    root: "/work/bottega/.bottega/artifacts/primary",
    threadId: activeThreadId,
    threadState: "active",
    threadTitle: "Active design chat",
    pinned: false,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
    openedAt: "2026-12-11T09:00:00.000Z",
    thumbnailUrl: null,
    ...overrides,
  };
}

function makePreview(tabId: string) {
  return {
    threadId: ThreadId.make(`space-artifact-${primaryArtifactId}`),
    tabId,
    runtime: "server" as const,
    artifactItemId: TurnItemId.make(`space-artifact-${primaryArtifactId}`),
    navStatus: {
      _tag: "Success" as const,
      url: `http://127.0.0.1:9100/a/${primaryArtifactId}`,
      title: "Primary Mockup",
    },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-12-11T09:00:00.000Z",
  };
}

function resetMocks() {
  mocks.navigate.mockReset();
  mocks.runAppCommand.mockReset();
  mocks.runAtomCommand.mockClear();
  mocks.canOperatePreview = true;
  mocks.canMutateArtifact = true;
  mocks.autoReadyPreview = true;
  mocks.directoryFailed = false;
  mocks.onSpaceStreamState = null;
  clearCachedOpenArtifactSeeds();
  mocks.shells = {
    [activeThreadId]: {
      id: activeThreadId,
      title: "Active design chat",
      projectId: projId,
      archivedAt: null,
      settledAt: null,
      settledOverride: null,
      deletedAt: null,
    },
    [secondThreadId]: {
      id: secondThreadId,
      title: "Slides review chat",
      projectId: projId,
      archivedAt: null,
      settledAt: null,
      settledOverride: null,
      deletedAt: null,
    },
    [settledThreadId]: {
      id: settledThreadId,
      title: "Settled mockup chat",
      projectId: projId,
      archivedAt: null,
      settledAt: "2026-12-10T10:00:00.000Z",
      settledOverride: "settled",
      deletedAt: null,
    },
    [adoptedThreadId]: {
      id: adoptedThreadId,
      title: "Primary Mockup",
      projectId: projId,
      archivedAt: null,
      settledAt: null,
      settledOverride: null,
      deletedAt: null,
    },
  };
}

it("expands 3rd-column Chat via canvas Ask agent without header duplication, supports multi-tab anti-nesting, and keeps Chat stable", async () => {
  resetMocks();
  const registry = AtomRegistry.make();
  mocks.runAppCommand.mockImplementation(
    async (_registry, command: { id: string }, args: { input: { id?: string } }) => {
      if (command.id === "openOpenArtifact") {
        if (args.input.id === secondaryArtifactId) {
          return {
            artifact: makeSummary({
              id: secondaryArtifactId,
              title: "Secondary Deck",
              type: "slides",
              threadId: secondThreadId,
              threadState: "active",
              threadTitle: "Slides review chat",
            }),
            preview: makePreview("tab-second"),
          };
        }
        return {
          artifact: makeSummary(),
          preview: makePreview("tab-primary"),
        };
      }
      if (command.id === "moveSpaceFolderItems") {
        return { folderId: SpaceFolderId.make("sfld_topbar001"), movedCount: 1 };
      }
      return undefined;
    },
  );

  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage artifactId={primaryArtifactId} environmentId={envId} fromSpace />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByTestId("preview-tab-primary")).toBeVisible();
  // Single-tab loaded view hides the outer Space header (Back and More merge into the Shell toolbar), omits duplicate Ask agent / Back to chat controls, and passes showBack/showMore via toolbar sync.
  expect(document.querySelector("header")).toBeNull();
  expect(document.querySelector("[data-space-workbench-tabs]")).toBeNull();
  expect(document.body.textContent).not.toContain("Back to chat");
  expect(document.body.textContent).not.toContain("Ask agent");
  expect(mocks.runAppCommand).toHaveBeenCalledWith(
    registry,
    expect.objectContaining({ id: "setOpenArtifactToolbar" }),
    expect.objectContaining({
      environmentId: envId,
      input: expect.objectContaining({
        id: primaryArtifactId,
        tabId: "tab-primary",
        spaceToolbar: expect.objectContaining({
          showBack: true,
          showMore: true,
          pinned: false,
        }),
      }),
    }),
  );

  // Triggering canvas Ask agent on an active thread synchronously opens the 3rd-column Chat pane without an "Open full conversation" link.
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-ask-primary",
      id: primaryArtifactId,
      reason: "ask_agent",
      threadId: activeThreadId,
      threadState: "active",
      threadTitle: "Active design chat",
    }),
  );
  await expect.element(page.getByTestId(`embedded-chat-${activeThreadId}`)).toBeVisible();
  const chatPane = document.querySelector(`[data-space-chat-pane="${activeThreadId}"]`);
  expect(chatPane).not.toBeNull();
  expect(chatPane?.querySelector('a:not([href^="open-artifact:"])')).toBeNull();

  // Clicking the already-open artifact card focuses it without adding a duplicate tab.
  await userEvent.click(page.getByRole("button", { name: "Open artifact Primary Mockup" }));
  expect(document.querySelector("[data-space-workbench-tabs]")).toBeNull();

  // Seeing a card in history is not proof of current access.
  mocks.runAtomCommand.mockResolvedValueOnce({ _tag: "Failure" });
  await userEvent.click(page.getByRole("link", { name: "Secondary Deck" }));
  expect(document.querySelector("[data-space-workbench-tabs]")).toBeNull();
  await userEvent.click(page.getByRole("link", { name: "Secondary Deck" }));
  await expect
    .element(page.getByRole("tab", { name: "Secondary Deck" }))
    .toHaveAttribute("aria-selected", "true");
  // The corresponding card selects the same middle tab.
  await userEvent.click(page.getByRole("button", { name: "Open artifact Secondary Deck" }));
  await expect.element(page.getByRole("tablist", { name: "Open creations" })).toBeVisible();
  await expect.element(page.getByRole("link", { name: "Space" })).toBeVisible();
  await expect
    .element(page.getByRole("tab", { name: "Secondary Deck" }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(page.getByTestId(`embedded-chat-${activeThreadId}`)).toBeVisible();
  expect(mocks.runAppCommand).toHaveBeenCalledWith(
    registry,
    expect.objectContaining({ id: "setOpenArtifactToolbar" }),
    expect.objectContaining({
      environmentId: envId,
      input: {
        id: primaryArtifactId,
        tabId: "tab-primary",
        spaceToolbar: null,
      },
    }),
  );

  // Opening More in the multi-tab artifact topbar exposes Move to folder… and dispatches moveSpaceFolderItems.
  await userEvent.click(page.getByRole("button", { name: "More options for Secondary Deck" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Move to folder…" }));
  const moveDialog = page.getByRole("dialog");
  await expect.element(moveDialog.getByRole("heading", { name: "Move to folder" })).toBeVisible();
  await userEvent.click(moveDialog.getByRole("option", { name: /Launch Deck Folder/ }));
  await userEvent.click(moveDialog.getByRole("button", { name: "Move here" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      registry,
      expect.objectContaining({ id: "moveSpaceFolderItems" }),
      {
        environmentId: envId,
        input: {
          items: [{ kind: "artifact", artifactId: secondaryArtifactId }],
          folderId: SpaceFolderId.make("sfld_topbar001"),
        },
      },
    );
  });

  // Clicking a Base table card opens a Base tab in the middle area without disturbing the right Chat.
  await userEvent.click(page.getByRole("button", { name: "Open roadmap" }));
  await expect
    .element(page.getByRole("tab", { name: "roadmap" }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(page.getByTestId("base-view-table/roadmap")).toBeVisible();
  await expect.element(page.getByTestId(`embedded-chat-${activeThreadId}`)).toBeVisible();

  // Switching to Secondary Deck keeps Chat stable; triggering Ask agent on Secondary Deck switches Chat to thread-second.
  mocks.runAppCommand.mockClear();
  await userEvent.click(page.getByRole("tab", { name: "Secondary Deck" }));
  await expect.element(page.getByTestId(`embedded-chat-${activeThreadId}`)).toBeVisible();
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      registry,
      expect.objectContaining({ id: "activateOpenArtifact" }),
      { environmentId: envId, input: { id: secondaryArtifactId, tabId: "tab-second" } },
    );
  });
  expect(mocks.runAppCommand).not.toHaveBeenCalledWith(
    registry,
    expect.objectContaining({ id: "openOpenArtifact" }),
    expect.anything(),
  );
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-ask-second",
      id: secondaryArtifactId,
      reason: "ask_agent",
      threadId: secondThreadId,
      threadState: "active",
      threadTitle: "Slides review chat",
    }),
  );
  await expect.element(page.getByTestId(`embedded-chat-${secondThreadId}`)).toBeVisible();

  // Closing the extra tabs closes the server preview session and collapses back to single-tab mode.
  await userEvent.click(page.getByRole("button", { name: "Close roadmap" }));
  await userEvent.click(page.getByRole("button", { name: "Close Secondary Deck" }));
  expect(document.querySelector("[data-space-workbench-tabs]")).toBeNull();
  expect(mocks.runAtomCommand).toHaveBeenCalledWith(
    registry,
    expect.anything(),
    expect.objectContaining({
      environmentId: envId,
      input: {
        threadId: ThreadId.make(`space-artifact-${secondaryArtifactId}`),
        tabId: "tab-second",
      },
    }),
    expect.anything(),
  );

  // Re-open Secondary Deck and close the URL's Primary Mockup tab: URL syncs to Secondary Deck via replace:true.
  await userEvent.click(page.getByRole("button", { name: "Open artifact Secondary Deck" }));
  await expect.element(page.getByRole("tab", { name: "Secondary Deck" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Close Primary Mockup" }));
  expect(mocks.navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      to: "/apps/space/artifact/$artifactId",
      params: { artifactId: secondaryArtifactId },
      replace: true,
    }),
  );
  expect(mocks.runAtomCommand).toHaveBeenCalledWith(
    registry,
    expect.anything(),
    expect.objectContaining({
      environmentId: envId,
      input: {
        threadId: ThreadId.make(`space-artifact-${primaryArtifactId}`),
        tabId: "tab-primary",
      },
    }),
    expect.anything(),
  );
});

it("renders exactly one Popover without console errors when pinned, omits < Space when not fromSpace, and uses live threadState for Desktop Ask events", async () => {
  resetMocks();
  const consoleErrorSpy = vi.spyOn(console, "error");
  const registry = AtomRegistry.make();
  mocks.runAppCommand.mockImplementation(
    async (
      _registry,
      command: { id: string },
      args: { input: { id?: string; mode?: "new" | "reopen"; pendingRequestId?: string } },
    ) => {
      if (command.id === "openOpenArtifact") {
        return {
          artifact: makeSummary({
            pinned: true,
            threadId: settledThreadId,
            threadState: "active", // Stale initial summary; live shell is settled!
            threadTitle: "Settled mockup chat",
          }),
          preview: makePreview("tab-settled"),
        };
      }
      if (command.id === "resolveOpenArtifactChat") {
        const nextThreadId = args.input.mode === "new" ? adoptedThreadId : settledThreadId;
        return {
          artifact: makeSummary({
            pinned: true,
            threadId: nextThreadId,
            threadState: "active",
            threadTitle: args.input.mode === "new" ? "Primary Mockup" : "Settled mockup chat",
          }),
          threadId: nextThreadId,
          projectId: projId,
        };
      }
      if (command.id === "moveSpaceFolderItems") {
        return { folderId: SpaceFolderId.make("sfld_topbar001"), movedCount: 1 };
      }
      return undefined;
    },
  );

  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage
            artifactId={primaryArtifactId}
            environmentId={envId}
            fromSpace={false}
          />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByTestId("preview-tab-settled")).toBeVisible();
  // Opened from pinned sidebar (fromSpace=false): outer header is hidden and Shell toolbar omits Back while keeping More.
  expect(document.querySelector('a[href="/apps/space"]')).toBeNull();
  expect(document.querySelector("header")).toBeNull();
  expect(mocks.runAppCommand).toHaveBeenCalledWith(
    registry,
    expect.objectContaining({ id: "setOpenArtifactToolbar" }),
    expect.objectContaining({
      environmentId: envId,
      input: expect.objectContaining({
        id: primaryArtifactId,
        tabId: "tab-settled",
        spaceToolbar: expect.objectContaining({
          showBack: false,
          showMore: true,
          pinned: true,
        }),
      }),
    }),
  );

  // Desktop custom Ask event must read liveThreadState ("settled") rather than stale summary ("active") and open exactly ONE popover.
  window.dispatchEvent(
    new CustomEvent("bottega:space-ask-agent", { detail: { artifactId: primaryArtifactId } }),
  );
  await expect
    .element(page.getByRole("button", { name: "New conversation to continue" }))
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: 'Reopen "Settled mockup chat"' }))
    .toBeVisible();
  expect(document.querySelectorAll("[data-space-ask-popover]")).toHaveLength(1);
  const nativeButtonErrors = consoleErrorSpy.mock.calls.filter((call) =>
    call.some((arg) => typeof arg === "string" && arg.includes("nativeButton")),
  );
  expect(nativeButtonErrors).toHaveLength(0);
  consoleErrorSpy.mockRestore();

  // Trigger comment_needs_chat with pendingRequestId and pick "New conversation to continue".
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-comment-1",
      id: primaryArtifactId,
      reason: "comment_needs_chat",
      threadId: settledThreadId,
      threadState: "settled",
      threadTitle: "Settled mockup chat",
      pendingRequestId: "held-req-123",
    }),
  );
  await userEvent.click(page.getByRole("button", { name: "New conversation to continue" }));
  await expect.element(page.getByTestId(`embedded-chat-${adoptedThreadId}`)).toBeVisible();
  expect(mocks.runAppCommand).toHaveBeenCalledWith(
    registry,
    expect.objectContaining({ id: "resolveOpenArtifactChat" }),
    expect.objectContaining({
      environmentId: envId,
      input: {
        id: primaryArtifactId,
        mode: "new",
        pendingRequestId: "held-req-123",
      },
    }),
  );
});

it("gates openOpenArtifact on preview:operate and renders the unavailable state directly when denied", async () => {
  resetMocks();
  mocks.canOperatePreview = false;
  const registry = AtomRegistry.make();

  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage artifactId={primaryArtifactId} environmentId={envId} fromSpace />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect
    .element(page.getByText("This preview is not available in this session."))
    .toBeVisible();
  await expect.element(page.getByRole("link", { name: "Space" })).toBeVisible();
  expect(mocks.runAppCommand).not.toHaveBeenCalled();
});

it("routes merged Shell toolbar Back, Pin, Rename, and Delete actions from desktop and server events", async () => {
  await page.viewport(1280, 800);
  resetMocks();
  const registry = AtomRegistry.make();
  let pinned = false;
  mocks.runAppCommand.mockImplementation(
    async (
      _registry,
      command: { id: string },
      args: { input: { id?: string; pinned?: boolean; title?: string } },
    ) => {
      if (command.id === "openOpenArtifact") {
        return {
          artifact: makeSummary({ pinned }),
          preview: makePreview("tab-toolbar"),
        };
      }
      if (command.id === "updateOpenArtifact") {
        if (args.input.pinned !== undefined) pinned = args.input.pinned;
        return makeSummary({
          pinned,
          title: args.input.title ?? "Primary Mockup",
        });
      }
      if (command.id === "deleteOpenArtifact") {
        return { deleted: primaryArtifactId };
      }
      if (command.id === "moveSpaceFolderItems") {
        return { folderId: SpaceFolderId.make("sfld_topbar001"), movedCount: 1 };
      }
      return undefined;
    },
  );

  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage artifactId={primaryArtifactId} environmentId={envId} fromSpace />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByTestId("preview-tab-toolbar")).toBeVisible();

  // Desktop toolbar Back event navigates to Space only when tabId matches.
  window.dispatchEvent(
    new CustomEvent("bottega:space-toolbar-action", {
      detail: { artifactId: primaryArtifactId, tabId: "tab-stale", action: "space_back" },
    }),
  );
  expect(mocks.navigate).not.toHaveBeenCalled();
  window.dispatchEvent(
    new CustomEvent("bottega:space-toolbar-action", {
      detail: { artifactId: primaryArtifactId, tabId: "tab-toolbar", action: "space_back" },
    }),
  );
  expect(mocks.navigate).toHaveBeenCalledWith({ to: "/apps/space", search: {} });

  // Server toolbar Pin event toggles pin and syncs updated pinned=true + Move to folder label to the Shell toolbar.
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-toolbar-pin",
      id: primaryArtifactId,
      tabId: PreviewTabId.make("tab-toolbar"),
      reason: "space_toggle_pin",
    }),
  );
  await expect
    .poll(() =>
      mocks.runAppCommand.mock.calls.some(
        ([, cmd, args]) =>
          (cmd as { id: string }).id === "setOpenArtifactToolbar" &&
          (
            args as {
              input: {
                spaceToolbar?: { pinned?: boolean; labels?: { moveToFolder?: string } } | null;
              };
            }
          ).input.spaceToolbar?.pinned === true &&
          (
            args as {
              input: {
                spaceToolbar?: { labels?: { moveToFolder?: string } } | null;
              };
            }
          ).input.spaceToolbar?.labels?.moveToFolder === "Move to folder…",
      ),
    )
    .toBe(true);

  // Desktop toolbar Move to folder event opens SpaceMoveToFolderDialog.
  window.dispatchEvent(
    new CustomEvent("bottega:space-toolbar-action", {
      detail: {
        artifactId: primaryArtifactId,
        tabId: "tab-toolbar",
        action: "space_move_to_folder",
      },
    }),
  );
  await expect.element(page.getByRole("heading", { name: "Move to folder" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await expect
    .element(page.getByRole("heading", { name: "Move to folder" }))
    .not.toBeInTheDocument();

  // Server toolbar Move to folder event also opens SpaceMoveToFolderDialog.
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-toolbar-move",
      id: primaryArtifactId,
      tabId: PreviewTabId.make("tab-toolbar"),
      reason: "space_move_to_folder",
    }),
  );
  await expect.element(page.getByRole("heading", { name: "Move to folder" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));

  // Desktop toolbar Rename event opens RenameItemDialog.
  window.dispatchEvent(
    new CustomEvent("bottega:space-toolbar-action", {
      detail: { artifactId: primaryArtifactId, tabId: "tab-toolbar", action: "space_rename" },
    }),
  );
  await expect.element(page.getByRole("heading", { name: "Rename" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));

  // Server toolbar Delete event deletes the artifact and navigates back to Space.
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-toolbar-delete",
      id: primaryArtifactId,
      tabId: PreviewTabId.make("tab-toolbar"),
      reason: "space_delete",
    }),
  );
  await expect
    .poll(() =>
      mocks.runAppCommand.mock.calls.some(
        ([, cmd]) => (cmd as { id: string }).id === "deleteOpenArtifact",
      ),
    )
    .toBe(true);
  expect(mocks.navigate).toHaveBeenCalledWith({ to: "/apps/space", search: {}, replace: true });
});

it("tracks embedded Base tab route changes and exposes Move to folder with stable tableId in the multi-tab header", async () => {
  resetMocks();
  const registry = AtomRegistry.make();
  mocks.runAppCommand.mockImplementation(async (_registry, command: { id: string }) => {
    if (command.id === "openOpenArtifact") {
      return {
        artifact: makeSummary(),
        preview: makePreview("tab-base-move"),
      };
    }
    if (command.id === "moveSpaceFolderItems") {
      return { folderId: SpaceFolderId.make("sfld_topbar001"), movedCount: 1 };
    }
    return undefined;
  });

  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage artifactId={primaryArtifactId} environmentId={envId} fromSpace />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByTestId("preview-tab-base-move")).toBeVisible();
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-ask-base-move",
      id: primaryArtifactId,
      reason: "ask_agent",
      threadId: activeThreadId,
      threadState: "active",
      threadTitle: "Active design chat",
    }),
  );
  await expect.element(page.getByTestId(`embedded-chat-${activeThreadId}`)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "Open roadmap" }));
  await expect
    .element(page.getByRole("tab", { name: "roadmap" }))
    .toHaveAttribute("aria-selected", "true");

  await userEvent.click(page.getByRole("button", { name: "Switch Base Table" }));
  await expect
    .element(page.getByRole("tab", { name: "milestones" }))
    .toHaveAttribute("aria-selected", "true");

  // Re-opening roadmap after switching the first Base tab to milestones opens a distinct roadmap tab rather than focusing milestones.
  await userEvent.click(page.getByRole("button", { name: "Open roadmap" }));
  await expect
    .element(page.getByRole("tab", { name: "roadmap" }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(page.getByRole("tab", { name: "milestones" })).toBeVisible();
  await userEvent.click(page.getByRole("tab", { name: "milestones" }));

  await userEvent.click(page.getByRole("button", { name: "More options for milestones" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Move to folder…" }));
  const baseMoveDialog = page.getByRole("dialog");
  await userEvent.click(baseMoveDialog.getByRole("option", { name: /Launch Deck Folder/ }));
  await userEvent.click(baseMoveDialog.getByRole("button", { name: "Move here" }));
  await vi.waitFor(() => {
    expect(mocks.runAppCommand).toHaveBeenCalledWith(
      registry,
      expect.objectContaining({ id: "moveSpaceFolderItems" }),
      {
        environmentId: envId,
        input: {
          items: [{ kind: "base", projectId: projId, tableId: "tbl_milestones02" }],
          folderId: SpaceFolderId.make("sfld_topbar001"),
        },
      },
    );
  });

  // When the directory catalog failed and tableId cannot be resolved, Move propagates the failure and disables Move here.
  mocks.directoryFailed = true;
  await userEvent.click(page.getByRole("button", { name: "More options for milestones" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Move to folder…" }));
  const failedMoveDialog = page.getByRole("dialog");
  await expect.element(failedMoveDialog.getByRole("alert")).toBeVisible();
  await expect.element(failedMoveDialog.getByRole("button", { name: "Move here" })).toBeDisabled();
  await userEvent.click(failedMoveDialog.getByRole("button", { name: "Cancel" }));
});

it("ignores stale space_back from a shared subscription on reopen and restores fallback header when Shell fails or leaves", async () => {
  resetMocks();
  using _cleanup = {
    [Symbol.dispose]() {
      mocks.canMutateArtifact = true;
      resetPreviewStateForTests();
    },
  };
  let openCount = 0;
  mocks.runAppCommand.mockImplementation(async (_registry, command: { id: string }) => {
    if (command.id === "openOpenArtifact") {
      openCount += 1;
      return {
        artifact: makeSummary(),
        preview: makePreview(`tab-reopen-${openCount}`),
      };
    }
    return undefined;
  });

  // Keep the shared openArtifactChanges atom mounted with the previous tab's space_back event.
  {
    await using _firstScreen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <ToastProvider>
          <SidebarProvider>
            <SpaceArtifactPage artifactId={primaryArtifactId} environmentId={envId} fromSpace />
          </SidebarProvider>
        </ToastProvider>
      </RegistryContext.Provider>,
    );
    await expect.element(page.getByTestId("preview-tab-reopen-1")).toBeVisible();
    appAtomRegistry.set(
      mocks.changeAtom!,
      AsyncResult.success<OpenArtifactChanged>({
        eventId: "evt-stale-back",
        id: primaryArtifactId,
        tabId: PreviewTabId.make("tab-reopen-1"),
        reason: "space_back",
      }),
    );
    await expect.poll(() => mocks.navigate.mock.calls.length).toBe(1);
  }
  mocks.navigate.mockClear();

  // Reopen the same artifact while the shared atom still holds evt-stale-back: must NOT bounce back.
  await using _reopened = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage artifactId={primaryArtifactId} environmentId={envId} fromSpace />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );
  await expect.element(page.getByTestId("preview-tab-reopen-2")).toBeVisible();
  expect(mocks.navigate).not.toHaveBeenCalled();
  expect(document.querySelector("header")).toBeNull();

  // If the preview fails to load or leaves the Shell, the fallback header with Back & More reappears.
  const spaceRef = scopeThreadRef(envId, ThreadId.make(`space-artifact-${primaryArtifactId}`));
  applyPreviewServerSnapshot(spaceRef, {
    ...makePreview("tab-reopen-2"),
    navStatus: {
      _tag: "LoadFailed",
      url: `http://127.0.0.1:9100/a/${primaryArtifactId}`,
      title: "",
      code: -102,
      description: "ERR_CONNECTION_REFUSED",
    },
  });
  await expect.element(page.getByRole("link", { name: "Space" })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "More options for Primary Mockup" }))
    .toBeVisible();
});

it("hides mutation More actions for read-only preview viewers without orchestration operate scope", async () => {
  resetMocks();
  mocks.canMutateArtifact = false;
  using _cleanup = {
    [Symbol.dispose]() {
      mocks.canMutateArtifact = true;
      resetPreviewStateForTests();
    },
  };
  const registry = AtomRegistry.make();
  mocks.runAppCommand.mockImplementation(async (_registry, command: { id: string }) => {
    if (command.id === "openOpenArtifact") {
      return {
        artifact: makeSummary(),
        preview: makePreview("tab-readonly"),
      };
    }
    return undefined;
  });

  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage artifactId={primaryArtifactId} environmentId={envId} fromSpace />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByTestId("preview-tab-readonly")).toBeVisible();
  expect(mocks.runAppCommand).toHaveBeenCalledWith(
    registry,
    expect.objectContaining({ id: "setOpenArtifactToolbar" }),
    expect.objectContaining({
      input: expect.objectContaining({
        tabId: "tab-readonly",
        spaceToolbar: expect.objectContaining({
          showBack: true,
          showMore: false,
        }),
      }),
    }),
  );
});

it("auto-creates a conversation when canvas Ask agent is triggered on an unowned blank Space artifact", async () => {
  resetMocks();
  const adoptedThreadRef = scopeThreadRef(envId, adoptedThreadId);
  const staleLocalDesignSystemId = OpenArtifactId.make("art_dsstale00001");
  const verifiedServerDesignSystemId = OpenArtifactId.make("art_dsbrand00001");
  useComposerDraftStore.getState().clearComposerContent(adoptedThreadRef);
  savePendingSpaceDesignOptions(envId, primaryArtifactId, {
    designSystemId: staleLocalDesignSystemId,
  });
  using _cleanup = {
    [Symbol.dispose]() {
      useComposerDraftStore.getState().clearComposerContent(adoptedThreadRef);
      consumePendingSpaceDesignOptions(envId, primaryArtifactId);
    },
  };
  const registry = AtomRegistry.make();
  mocks.runAppCommand.mockImplementation(async (_registry, command: { id: string }) => {
    if (command.id === "openOpenArtifact") {
      return {
        artifact: makeSummary({
          threadId: null,
          threadState: "none",
          threadTitle: null,
        }),
        preview: makePreview("tab-blank"),
      };
    }
    if (command.id === "resolveOpenArtifactChat") {
      return {
        artifact: makeSummary({
          threadId: adoptedThreadId,
          threadState: "active",
          threadTitle: "Primary Mockup",
        }),
        threadId: adoptedThreadId,
        projectId: projId,
        pendingDesignOptions: {
          artifactId: primaryArtifactId,
          designSystemId: verifiedServerDesignSystemId,
        },
      };
    }
    return undefined;
  });

  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage
            artifactId={primaryArtifactId}
            environmentId={envId}
            fromSpace
            spaceReturnSearch={{
              projectId: projId,
              folderId: SpaceFolderId.make("sfld_topbar001"),
            }}
          />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByTestId("preview-tab-blank")).toBeVisible();
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-ask-blank",
      id: primaryArtifactId,
      reason: "ask_agent",
      threadId: null,
      threadState: "none",
      threadTitle: null,
    }),
  );
  await expect.element(page.getByTestId(`embedded-chat-${adoptedThreadId}`)).toBeVisible();
  expect(mocks.runAppCommand).toHaveBeenCalledWith(
    registry,
    expect.objectContaining({ id: "resolveOpenArtifactChat" }),
    expect.objectContaining({
      environmentId: envId,
      input: { id: primaryArtifactId, mode: "new" },
    }),
  );
  const seededDraft = useComposerDraftStore.getState().getComposerDraft(adoptedThreadRef);
  expect(seededDraft?.prompt).toContain("t3-context://v1/bottega-skill/");
  expect(seededDraft?.designOptions).toEqual({
    artifactId: primaryArtifactId,
    designSystemId: verifiedServerDesignSystemId,
  });
  expect(
    composerSkillRecords(seededDraft?.prompt ?? "", undefined, [], seededDraft?.designOptions),
  ).toMatchObject([
    {
      kind: "bottega-skill",
      skillId: "design-options",
      designOptions: {
        artifactId: primaryArtifactId,
        designSystemId: verifiedServerDesignSystemId,
      },
    },
  ]);
  expect(consumePendingSpaceDesignOptions(envId, primaryArtifactId)).toBeNull();

  // Triggering space_back restores the originating Space folder route saved before opening.
  window.dispatchEvent(
    new CustomEvent("bottega:space-toolbar-action", {
      detail: {
        artifactId: primaryArtifactId,
        tabId: "tab-blank",
        action: "space_back",
      },
    }),
  );
  expect(mocks.navigate).toHaveBeenCalledWith({
    to: "/apps/space",
    search: { projectId: projId, folderId: SpaceFolderId.make("sfld_topbar001") },
  });

  // Desktop comment_sent consumes pending Space Design options so they cannot seed another conversation later.
  savePendingSpaceDesignOptions(envId, primaryArtifactId, {
    style: "apple",
    artifactId: primaryArtifactId,
  });
  window.dispatchEvent(
    new CustomEvent("bottega:space-comment-sent", {
      detail: { artifactId: primaryArtifactId },
    }),
  );
  expect(consumePendingSpaceDesignOptions(envId, primaryArtifactId)).toBeNull();
});

it("seeds Slides first Ask Agent draft with open-artifact-create-slides skill and preserves designSystemId on outgoing skill records", async () => {
  resetMocks();
  const slidesThreadRef = scopeThreadRef(envId, adoptedThreadId);
  const designSystemId = OpenArtifactId.make("art_dsbrand00001");
  useComposerDraftStore.getState().clearComposerContent(slidesThreadRef);
  savePendingSpaceDesignOptions(envId, secondaryArtifactId, { designSystemId });
  using _cleanup = {
    [Symbol.dispose]() {
      useComposerDraftStore.getState().clearComposerContent(slidesThreadRef);
      consumePendingSpaceDesignOptions(envId, secondaryArtifactId);
    },
  };
  const registry = AtomRegistry.make();
  mocks.runAppCommand.mockImplementation(async (_registry, command: { id: string }) => {
    if (command.id === "openOpenArtifact") {
      return {
        artifact: makeSummary({
          id: secondaryArtifactId,
          title: "Launch Slides",
          type: "slides",
          threadId: null,
          threadState: "none",
          threadTitle: null,
        }),
        preview: makePreview("tab-slides-blank"),
      };
    }
    if (command.id === "resolveOpenArtifactChat") {
      return {
        artifact: makeSummary({
          id: secondaryArtifactId,
          title: "Launch Slides",
          type: "slides",
          threadId: adoptedThreadId,
          threadState: "active",
          threadTitle: "Launch Slides",
        }),
        threadId: adoptedThreadId,
        projectId: projId,
      };
    }
    return undefined;
  });

  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage artifactId={secondaryArtifactId} environmentId={envId} fromSpace />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByTestId("preview-tab-slides-blank")).toBeVisible();
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-ask-slides",
      id: secondaryArtifactId,
      reason: "ask_agent",
      threadId: null,
      threadState: "none",
      threadTitle: null,
    }),
  );
  await expect.element(page.getByTestId(`embedded-chat-${adoptedThreadId}`)).toBeVisible();
  const seededDraft = useComposerDraftStore.getState().getComposerDraft(slidesThreadRef);
  expect(seededDraft?.designOptions).toEqual({
    artifactId: secondaryArtifactId,
    designSystemId,
  });
  expect(
    composerSkillRecords(seededDraft?.prompt ?? "", undefined, [], seededDraft?.designOptions),
  ).toMatchObject([
    {
      kind: "bottega-skill",
      skillId: "open-artifact-create-slides",
      designOptions: { artifactId: secondaryArtifactId, designSystemId },
    },
  ]);
});

function SettledNoticeHarness({
  viewingThreadId = settledThreadId,
  artifactThreadId = viewingThreadId,
  tabId = "tab-thread",
}: {
  readonly viewingThreadId?: ThreadId;
  readonly artifactThreadId?: ThreadId;
  readonly tabId?: string;
}) {
  const threadRef = scopeThreadRef(envId, viewingThreadId);
  useThreadArtifactSettledNotice({
    threadRef,
    snapshot: {
      threadId: viewingThreadId,
      tabId,
      runtime: "server",
      artifactItemId: TurnItemId.make("artifact-item"),
      artifactThreadId,
      navStatus: {
        _tag: "Success",
        url: `http://127.0.0.1:9100/a/${primaryArtifactId}`,
        title: "Primary Mockup",
      },
      canGoBack: false,
      canGoForward: false,
      updatedAt: "2026-12-11T09:00:00.000Z",
    },
  });
  return <div>Thread Preview</div>;
}

it("shows a settled-thread toast when a Thread preview blocks Send to agent", async () => {
  resetMocks();
  const registry = AtomRegistry.make();
  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SettledNoticeHarness />
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-settled-block-1",
      id: primaryArtifactId,
      reason: "settled_send_blocked",
      threadId: settledThreadId,
      threadState: "settled",
      threadTitle: "Settled mockup chat",
    }),
  );

  await expect
    .element(page.getByText("This conversation is settled. Unsettle it to send to agent."))
    .toBeVisible();
});

it("shows a linked-conversation settled toast for a cross-thread viewer matched by tabId even when snapshot.artifactThreadId is the settled owner", async () => {
  resetMocks();
  const registry = AtomRegistry.make();
  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SettledNoticeHarness
          viewingThreadId={activeThreadId}
          artifactThreadId={settledThreadId}
          tabId="tab-viewer"
        />
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  // Events for a different preview tab are ignored.
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-settled-other-tab",
      id: primaryArtifactId,
      tabId: PreviewTabId.make("tab-other"),
      reason: "settled_send_blocked",
      threadId: settledThreadId,
      threadState: "settled",
      threadTitle: "Settled owner chat",
    }),
  );
  await expect
    .element(
      page.getByText(
        "The linked conversation for this artifact is settled. Unsettle it to send to agent.",
      ),
    )
    .not.toBeInTheDocument();

  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-settled-matching-tab",
      id: primaryArtifactId,
      tabId: PreviewTabId.make("tab-viewer"),
      reason: "settled_send_blocked",
      threadId: settledThreadId,
      threadState: "settled",
      threadTitle: "Settled owner chat",
    }),
  );

  await expect
    .element(
      page.getByText(
        "The linked conversation for this artifact is settled. Unsettle it to send to agent.",
      ),
    )
    .toBeVisible();
  await expect
    .element(page.getByText("This conversation is settled. Unsettle it to send to agent."))
    .not.toBeInTheDocument();
});

it("renders a blank-area Electron drag-region overlay for the merged Shell toolbar even when sidebar insets are zero", async () => {
  resetMocks();
  using _cleanup = {
    [Symbol.dispose]() {
      resetPreviewStateForTests();
    },
  };
  mocks.runAppCommand.mockImplementation(async (_registry, command: { id: string }) => {
    if (command.id === "openOpenArtifact") {
      return {
        artifact: makeSummary(),
        preview: makePreview("tab-drag"),
      };
    }
    return undefined;
  });

  await using _screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage artifactId={primaryArtifactId} environmentId={envId} fromSpace />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  await expect.element(page.getByTestId("preview-tab-drag")).toBeVisible();
  expect(document.querySelector("[data-space-toolbar-drag-region]")).toBeNull();

  // Mismatched tabId events are ignored.
  window.dispatchEvent(
    new CustomEvent("bottega:space-toolbar-drag-region", {
      detail: {
        artifactId: primaryArtifactId,
        tabId: "tab-stale",
        dragRegion: { leftRatio: 0.25, widthRatio: 0.5 },
      },
    }),
  );
  expect(document.querySelector("[data-space-toolbar-drag-region]")).toBeNull();

  // Matching tabId renders the drag-region overlay sized to the reported blank toolbar gap.
  window.dispatchEvent(
    new CustomEvent("bottega:space-toolbar-drag-region", {
      detail: {
        artifactId: primaryArtifactId,
        tabId: "tab-drag",
        dragRegion: { leftRatio: 0.28, widthRatio: 0.44 },
      },
    }),
  );
  await expect
    .poll(() => document.querySelector<HTMLElement>("[data-space-toolbar-drag-region]"))
    .not.toBeNull();
  const dragEl = document.querySelector<HTMLElement>("[data-space-toolbar-drag-region]")!;
  expect(dragEl.classList.contains("drag-region")).toBe(true);
  expect(dragEl.style.left).toBe("28%");
  expect(dragEl.style.width).toBe("44%");

  // Null dragRegion removes the overlay (e.g., narrow toolbar with no safe blank gap).
  window.dispatchEvent(
    new CustomEvent("bottega:space-toolbar-drag-region", {
      detail: {
        artifactId: primaryArtifactId,
        tabId: "tab-drag",
        dragRegion: null,
      },
    }),
  );
  await expect.poll(() => document.querySelector("[data-space-toolbar-drag-region]")).toBeNull();

  // Re-establish drag region, then verify Shell load failure immediately removes the overlay and restores WorkspacePageHeader.
  window.dispatchEvent(
    new CustomEvent("bottega:space-toolbar-drag-region", {
      detail: {
        artifactId: primaryArtifactId,
        tabId: "tab-drag",
        dragRegion: { leftRatio: 0.28, widthRatio: 0.44 },
      },
    }),
  );
  await expect
    .poll(() => document.querySelector("[data-space-toolbar-drag-region]"))
    .not.toBeNull();

  const spaceRef = scopeThreadRef(envId, ThreadId.make(`space-artifact-${primaryArtifactId}`));
  applyPreviewServerSnapshot(spaceRef, {
    ...makePreview("tab-drag"),
    navStatus: {
      _tag: "LoadFailed",
      url: `http://127.0.0.1:9100/a/${primaryArtifactId}`,
      title: "",
      code: -102,
      description: "ERR_CONNECTION_REFUSED",
    },
  });
  await expect.poll(() => document.querySelector("[data-space-toolbar-drag-region]")).toBeNull();
  await expect.element(page.getByRole("link", { name: "Space" })).toBeVisible();
});

it("shows the Space header and loading cover on Frame 0 until a remote Electron stream paints its post-toolbar frame, and restores the outer header on stall or error", async () => {
  resetMocks();
  mocks.autoReadyPreview = false;
  using _cleanup = {
    [Symbol.dispose]() {
      mocks.autoReadyPreview = true;
      clearCachedOpenArtifactSeeds();
      resetPreviewStateForTests();
    },
  };
  rememberOpenArtifactSeed(remoteEnvId, {
    id: primaryArtifactId,
    title: "Primary Mockup",
    type: "design",
    pinned: false,
  });

  let resolveOpen!: (value: {
    artifact: OpenArtifactSummary;
    preview: ReturnType<typeof makePreview>;
  }) => void;
  const pendingToolbarSyncs: Array<{
    spaceToolbar: unknown;
    resolve: () => void;
    promise: Promise<void>;
  }> = [];
  mocks.runAppCommand.mockImplementation(
    async (_registry, command: { id: string }, args?: { input?: { spaceToolbar?: unknown } }) => {
      if (command.id === "openOpenArtifact") {
        return await new Promise((resolve) => {
          resolveOpen = resolve;
        });
      }
      if (command.id === "setOpenArtifactToolbar") {
        let resolve!: () => void;
        const promise = new Promise<void>((res) => {
          resolve = res;
        });
        pendingToolbarSyncs.push({
          spaceToolbar: args?.input?.spaceToolbar ?? null,
          resolve,
          promise,
        });
        return await promise;
      }
      if (command.id === "moveSpaceFolderItems") {
        return { folderId: SpaceFolderId.make("sfld_topbar001"), movedCount: 1 };
      }
      return undefined;
    },
  );

  const registry = AtomRegistry.make();
  await using _screen = await render(
    <RegistryContext.Provider value={registry}>
      <ToastProvider>
        <SidebarProvider>
          <SpaceArtifactPage artifactId={primaryArtifactId} environmentId={remoteEnvId} fromSpace />
        </SidebarProvider>
      </ToastProvider>
    </RegistryContext.Provider>,
  );

  // Frame 0: cached title, < Space link, and loading cover appear immediately while openOpenArtifact is still pending.
  expect(document.querySelector("[data-space-artifact-loading]")).not.toBeNull();
  await expect.element(page.getByRole("link", { name: "Space" })).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Primary Mockup" })).toBeVisible();
  expect(document.querySelector('[data-testid="preview-tab-seamless"]')).toBeNull();

  // Resolving openOpenArtifact on a remote Electron environment mounts a streamed preview underneath while keeping the cover up.
  resolveOpen({
    artifact: makeSummary(),
    preview: makePreview("tab-seamless"),
  });
  await expect.element(page.getByTestId("preview-tab-seamless")).toBeVisible();
  await vi.waitFor(() => {
    expect(mocks.onSpaceStreamState).not.toBeNull();
  });
  expect(document.querySelector("[data-space-artifact-loading]")).not.toBeNull();

  // Separate WS space_toolbar_ready alone must NOT uncover a streamed remote Electron canvas before the post-toolbar frame paints.
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-ready-before-frame",
      id: primaryArtifactId,
      tabId: PreviewTabId.make("tab-seamless"),
      reason: "space_toolbar_ready",
    }),
  );
  await expect.element(page.getByRole("heading", { name: "Primary Mockup" })).toBeVisible();
  expect(document.querySelector("[data-space-artifact-loading]")).not.toBeNull();

  // A stalled stream lifts the loading cover AND restores the outer Space header so the user always has a way back.
  mocks.onSpaceStreamState!("stalled");
  await expect.poll(() => document.querySelector("[data-space-artifact-loading]")).toBeNull();
  await expect.element(page.getByRole("link", { name: "Space" })).toBeVisible();

  // Retrying resets the stream to pending and restores the loading cover until a post-toolbar frame actually paints.
  mocks.onSpaceStreamState!("pending");
  await expect.poll(() => document.querySelector("[data-space-artifact-loading]")).not.toBeNull();

  mocks.onSpaceStreamState!("ready");
  await expect.poll(() => document.querySelector("[data-space-artifact-loading]")).toBeNull();
  expect(document.querySelector("header")).toBeNull();

  // An explicit Shell preboot error restores the outer header with < Space, and a late toolbar sync resolution cannot clear it.
  const nonNullToolbarSyncs = pendingToolbarSyncs.filter((sync) => sync.spaceToolbar !== null);
  expect(nonNullToolbarSyncs.length).toBeGreaterThan(0);
  registry.set(
    mocks.changeAtom!,
    AsyncResult.success<OpenArtifactChanged>({
      eventId: "evt-shell-error",
      id: primaryArtifactId,
      tabId: PreviewTabId.make("tab-seamless"),
      reason: "space_toolbar_error",
    }),
  );
  await expect.element(page.getByRole("link", { name: "Space" })).toBeVisible();
  await act(async () => {
    for (const sync of nonNullToolbarSyncs) {
      sync.resolve();
    }
    await Promise.all(nonNullToolbarSyncs.map((sync) => sync.promise));
    await Promise.resolve();
  });
  await expect.element(page.getByRole("link", { name: "Space" })).toBeVisible();
  expect(document.querySelector("[data-space-artifact-loading]")).toBeNull();
});
