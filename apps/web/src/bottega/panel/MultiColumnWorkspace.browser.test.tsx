/**
 * [INPUT]: MultiColumnWorkspaceShell, MultiColumnHeaderAddTrigger, real useRightPanelStore, and vitest browser userEvent.
 * [OUTPUT]: Browser tests for card menus, inherited previews, quotas, focus, reordering and live content across shelf transitions.
 * [POS]: Browser coverage for apps/web/src/bottega/panel/MultiColumnWorkspaceShell.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryProvider } from "@effect/atom-react";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useContext, useEffect, useRef } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { MultiColumnArtifactCardContext } from "~/bottega/artifacts/artifactCardContext";
import { BrowserSurfaceSlot } from "~/browser/BrowserSurfaceSlot";
import { browserSurfaceElementId, useBrowserSurfaceStore } from "~/browser/browserSurfaceStore";
import { WorkspaceTitlebarControls } from "~/components/chat/PanelLayoutControls";
import { useClosedViewStore } from "~/closedViewStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { environmentSession } from "~/state/session";
import { render, stubGlobal } from "../../../test/render";

import {
  __resetMultiColumnWeightsStoreForTests,
  setMultiColumnWeights,
} from "./multiColumnResize.logic";
import { __resetMultiColumnClosedTerminalStoreForTests } from "./multiColumnClosed.logic";
import {
  MULTI_COLUMN_CHAT_COLUMN_CLASS,
  MultiColumnChatColumn,
  MultiColumnChatHeaderTrailing,
  MultiColumnHeaderAddTrigger,
  MultiColumnHeaderLeadingControls,
  MultiColumnWorkspaceShell,
  useMultiColumnWorkspace,
  type MultiColumnAddActionProps,
} from "./MultiColumnWorkspaceShell";
import { toggleMultiColumnDiff } from "./multiColumnActions.logic";

const ENV_ID = EnvironmentId.make("env-local");
const THREAD_ID = ThreadId.make("thread-main");
const THREAD_REF = scopeThreadRef(ENV_ID, THREAD_ID);

function makePreview(
  tabId: string,
  options: {
    readonly artifactItemId?: string;
    readonly title?: string;
    readonly url?: string;
  } = {},
): PreviewSessionSnapshot {
  return {
    threadId: THREAD_ID,
    tabId,
    runtime: "server",
    ...(options.artifactItemId ? { artifactItemId: TurnItemId.make(options.artifactItemId) } : {}),
    navStatus: {
      _tag: "Success",
      url: options.url ?? `https://example.com/${tabId}`,
      title: options.title ?? tabId,
    },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-12-16T00:00:00.000Z",
  };
}

function resetState() {
  __resetMultiColumnWeightsStoreForTests();
  __resetMultiColumnClosedTerminalStoreForTests();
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

function ArtifactCardContextProbe({ tabId }: { readonly tabId: string }) {
  const ctx = useContext(MultiColumnArtifactCardContext);
  const onServerControlChange = ctx?.onServerControlChange;
  useEffect(() => {
    onServerControlChange?.(tabId, true);
    return () => onServerControlChange?.(tabId, false);
  }, [onServerControlChange, tabId]);
  return (
    <div
      data-artifact-context-probe={tabId}
      data-card-focused={String(ctx?.focused ?? "")}
      data-card-header-hovered={String(ctx?.headerHovered ?? "")}
      data-card-host-hover-only={String(ctx?.hostHoverOnly ?? "")}
    />
  );
}

function TestMultiColumnHarness({
  previewSessions,
  compactSheet = false,
  threadRef = THREAD_REF,
  withChatControls = false,
}: {
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly compactSheet?: boolean;
  readonly threadRef?: typeof THREAD_REF;
  readonly withChatControls?: boolean;
}) {
  const rightPanelState = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, threadRef),
  );
  const workspace = useMultiColumnWorkspace({
    embedded: false,
    poppedOut: false,
    compactSheet,
    threadRef,
    rightPanelState,
    previewSessions,
  });

  const nextChatCountRef = useRef(0);
  const nextBrowserCountRef = useRef(0);
  const addActions: MultiColumnAddActionProps = {
    browserAvailable: true,
    terminalAvailable: true,
    diffAvailable: true,
    filesAvailable: true,
    pullRequestAvailable: false,
    pullRequestsAvailable: false,
    deviceAvailable: true,
    subagentsAvailable: false,
    sideChatAvailable: true,
    onAddBrowser: () => {
      nextBrowserCountRef.current += 1;
      useRightPanelStore.getState().openBrowser(threadRef, `web-${nextBrowserCountRef.current}`);
    },
    onAddBrowserInProfile: () => {},
    onAddTerminal: () => useRightPanelStore.getState().openTerminal(threadRef, "term-1"),
    onAddDiff: () => useRightPanelStore.getState().open(threadRef, "diff"),
    onAddFiles: () => useRightPanelStore.getState().open(threadRef, "files"),
    onAddPullRequest: () => {},
    onAddPullRequests: () => {},
    onAddDevice: () => useRightPanelStore.getState().open(threadRef, "device"),
    onAddSideChat: () => {
      nextChatCountRef.current += 1;
      useRightPanelStore
        .getState()
        .openThread(threadRef, ThreadId.make(`side-chat-${nextChatCountRef.current}`));
    },
  };

  return (
    <div className="flex h-dvh w-screen overflow-hidden">
      <MultiColumnWorkspaceShell
        workspace={workspace}
        threadTitle="Build multi-column layout"
        activeSurfaceId={rightPanelState.activeSurfaceId}
        rightPanelOpen={rightPanelState.isOpen}
        previewSessions={previewSessions}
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
        renderCardSurface={({ surface, hidden, layoutVersion }) => (
          <div data-rendered-surface={surface.id} className="p-3 text-sm">
            Surface: {surface.id}
            {surface.kind === "preview" &&
              surface.resourceId &&
              previewSessions[surface.resourceId]?.artifactItemId && (
                <>
                  <ArtifactCardContextProbe tabId={surface.resourceId} />
                  <BrowserSurfaceSlot
                    tabId={surface.resourceId}
                    visible={!hidden}
                    layoutVersion={layoutVersion}
                    className="h-60 w-full"
                  />
                </>
              )}
          </div>
        )}
      >
        {workspace.cardsActive ? (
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
        ) : null}
        {withChatControls ? (
          <MultiColumnChatColumn
            data-chat-column=""
            className={`flex flex-1 flex-col ${MULTI_COLUMN_CHAT_COLUMN_CLASS}`}
          >
            <header
              data-chat-header=""
              className="group/chat-header flex h-10 items-center justify-between border-b px-3"
            >
              <span>Main chat</span>
              <MultiColumnChatHeaderTrailing />
            </header>
            <div className="flex-1 p-3">Main conversation body</div>
          </MultiColumnChatColumn>
        ) : (
          <div
            data-chat-column
            className={`flex flex-1 flex-col ${MULTI_COLUMN_CHAT_COLUMN_CLASS}`}
          >
            <header className="flex h-10 items-center justify-between border-b px-3">
              <span>Main chat</span>
            </header>
            <div className="flex-1 p-3">Main conversation body</div>
          </div>
        )}
      </MultiColumnWorkspaceShell>
    </div>
  );
}

describe("MultiColumnWorkspaceShell", () => {
  it("keeps a fork's closed page visible when it inherits only a design from the page's owner", async () => {
    await page.viewport(1440, 900);
    resetState();
    const owner = scopeThreadRef(ENV_ID, ThreadId.make("parent"));
    const url = "https://example.com/docs";
    const previewSessions = {
      design: { ...makePreview("design", { artifactItemId: "canvas" }), threadId: owner.threadId },
      docs: { ...makePreview("docs", { url }), threadId: owner.threadId },
    };
    useRightPanelStore.getState().openBrowser(THREAD_REF, "design", owner);
    useClosedViewStore.getState().remember({
      kind: "browser",
      threadRef: THREAD_REF,
      snapshot: makePreview("closed", { url, title: "Fork notes" }),
    });
    await using screen = await render(<TestMultiColumnHarness previewSessions={previewSessions} />);
    await userEvent.click(screen.getByRole("button", { name: /Closed cards/ }));
    await expect.element(page.getByRole("button", { name: /Fork notes/ })).toBeVisible();
  });

  it("keeps hide and close separate and enforces quotas across add and restore", async () => {
    await page.viewport(1440, 900);
    resetState();

    const previewSessions = {
      "web-1": makePreview("web-1", { url: "https://getbottega.app", title: "Bottega" }),
      "web-2": makePreview("web-2", { url: "https://docs.getbottega.app", title: "Docs" }),
      "web-3": makePreview("web-3", { url: "https://blog.getbottega.app", title: "Blog" }),
    };

    await using screen = await render(<TestMultiColumnHarness previewSessions={previewSessions} />);

    // Idle single-column state: no top shelf, + Add is in header.
    expect(document.querySelector("[data-multi-column-top-shelf]")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Side chat" }));

    // Top shelf appears, card header has drag handle + workspace/preview boundaries.
    await expect.element(screen.getByText("Surface: thread:side-chat-1")).toBeVisible();
    expect(document.querySelector("[data-multi-column-top-shelf]")).not.toBeNull();
    const chatCard = document.querySelector('[data-multi-column-card="thread:side-chat-1"]');
    expect(chatCard?.getAttribute("data-workspace-area")).toBe("panel");
    expect(chatCard?.getAttribute("data-preview-panel-mode")).toBe("inline");
    expect(
      document.querySelector('[data-multi-column-drag-handle="thread:side-chat-1"]'),
    ).not.toBeNull();
    // Unified window controls: Hide (−), Maximize (□), and Close (×) sit directly on the card header.
    expect(document.querySelector('[data-multi-column-card-more="thread:side-chat-1"]')).toBeNull();
    expect(
      document.querySelector('[data-multi-column-card-title="thread:side-chat-1"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-multi-column-maximize-card="thread:side-chat-1"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-multi-column-hide-card="thread:side-chat-1"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-multi-column-close-card="thread:side-chat-1"]'),
    ).not.toBeNull();

    // Add 2 browsers -> all wide cards keep the unified `[−] [□] [×]` controls.
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(page.getByRole("menuitem", { name: /Browser/ }));
    await expect.element(screen.getByText("Surface: browser:web-1")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(page.getByRole("menuitem", { name: /Browser/ }));
    await expect.element(screen.getByText("Surface: browser:web-2")).toBeVisible();
    expect(
      document.querySelector('[data-multi-column-hide-card="thread:side-chat-1"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-multi-column-maximize-card="thread:side-chat-1"]'),
    ).not.toBeNull();
    expect(
      document.querySelector('[data-multi-column-close-card="thread:side-chat-1"]'),
    ).not.toBeNull();

    // Hide web-1 and refill the slot with web-3. The quota blocks restoring web-1.
    await userEvent.click(screen.getByRole("button", { name: /Hide Browser.*Bottega/ }));
    await vi.waitFor(() => {
      const chip = document.querySelector('[data-multi-column-minimized-chip="browser:web-1"]');
      expect(chip?.textContent).toContain("getbottega.app");
    });

    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(page.getByRole("menuitem", { name: /Browser/ }));
    await expect.element(screen.getByText("Surface: browser:web-3")).toBeVisible();

    const blockedRestoreWeb1 = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-minimized-chip="browser:web-1"] button[aria-label^="Restore"]',
    );
    expect(blockedRestoreWeb1?.disabled).toBe(true);
    expect(document.querySelectorAll('[data-multi-column-card^="browser:"]').length).toBe(2);

    // Closing web-3 directly via its header Close (×) frees a slot without creating another shelf chip.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>('[data-multi-column-close-card="browser:web-3"]')!,
    );
    expect(document.querySelector('[data-multi-column-minimized-chip="browser:web-3"]')).toBeNull();
    await vi.waitFor(() => {
      const restoreBtn = document.querySelector<HTMLButtonElement>(
        '[data-multi-column-minimized-chip="browser:web-1"] button[aria-label^="Restore"]',
      );
      expect(restoreBtn?.disabled).toBe(false);
    });
    const restoreWeb1 = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-minimized-chip="browser:web-1"] button[aria-label^="Restore"]',
    );
    await userEvent.click(restoreWeb1!);
    await expect.element(screen.getByText("Surface: browser:web-1")).toBeVisible();

    // A minimized surface can be closed directly from the shelf without bringing it back first.
    await userEvent.click(screen.getByRole("button", { name: /Hide Browser.*Bottega/ }));
    await expect
      .element(screen.getByRole("button", { name: /Restore Browser.*Bottega/ }))
      .toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: /Close Browser.*Bottega/ }));
    await expect
      .element(screen.getByRole("button", { name: /Restore Browser.*Bottega/ }))
      .not.toBeInTheDocument();
    expect(
      selectThreadRightPanelState(
        useRightPanelStore.getState().byThreadKey,
        THREAD_REF,
      ).surfaces.map(({ id }) => id),
    ).toEqual(["thread:side-chat-1", "browser:web-2"]);
  });

  it("preserves container child selection across focus and restores cleanly after collapse", async () => {
    await page.viewport(1440, 900);
    resetState();

    const previewSessions = {
      "web-1": makePreview("web-1", { url: "https://getbottega.app", title: "Bottega" }),
      "web-2": makePreview("web-2", { url: "https://docs.getbottega.app", title: "Docs" }),
    };

    useRightPanelStore.getState().openBrowser(THREAD_REF, "web-1");
    useRightPanelStore.getState().openBrowser(THREAD_REF, "web-2");

    await using screen = await render(<TestMultiColumnHarness previewSessions={previewSessions} />);

    // Container card child selection stays sticky when focus moves to Diff.
    useRightPanelStore.getState().openFile(THREAD_REF, "src/a.ts");
    useRightPanelStore.getState().openFile(THREAD_REF, "src/b.ts");
    useRightPanelStore.getState().open(THREAD_REF, "diff");
    await expect.element(screen.getByText("Surface: file:src/b.ts")).toBeVisible();
    const selectFileA = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-container-tab="file:src/a.ts"] button',
    );
    expect(selectFileA).not.toBeNull();
    await userEvent.click(selectFileA!);
    await expect.element(screen.getByText("Surface: file:src/a.ts")).toBeVisible();

    const diffCard = document.querySelector<HTMLElement>('[data-multi-column-card="diff"]');
    await userEvent.click(diffCard!);
    await expect.element(screen.getByText("Surface: file:src/a.ts")).toBeVisible();

    // A trip to the shelf preserves the selected file and its live editor.
    const file = screen.getByText("Surface: file:src/a.ts").element();
    await userEvent.click(screen.getByRole("button", { name: /Hide Files/ }));
    await vi.waitFor(() => expect(file.getBoundingClientRect().width).toBe(0));
    await userEvent.click(screen.getByRole("button", { name: /Restore Files/ }));
    await expect.element(screen.getByText("Surface: file:src/a.ts")).toBeVisible();
    expect(screen.getByText("Surface: file:src/a.ts").element()).toBe(file);

    // Collapsing the workspace exposes a visible Restore control in the header and keeps quota counts.
    useRightPanelStore.getState().close(THREAD_REF);
    await vi.waitFor(() => {
      expect(document.querySelector("[data-multi-column-top-shelf]")).toBeNull();
      expect(document.querySelector("[data-multi-column-restore-workspace]")).not.toBeNull();
    });
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await expect
      .element(page.getByRole("menuitem", { name: /Browser/ }))
      .toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");

    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-restore-workspace]")!,
    );
    await vi.waitFor(() => {
      expect(document.querySelector("[data-multi-column-top-shelf]")).not.toBeNull();
    });

    // Closing all surfaces hides the top shelf cleanly.
    useRightPanelStore.getState().closeAllSurfaces(THREAD_REF);
    await vi.waitFor(() => {
      expect(document.querySelector("[data-multi-column-top-shelf]")).toBeNull();
      expect(document.querySelectorAll("[data-multi-column-card]").length).toBe(0);
    });
  });

  it("bypasses card quotas in the narrow-screen sheet and trims excess browsers when widening back", async () => {
    await page.viewport(1440, 900);
    resetState();

    const previewSessions = {
      "web-1": makePreview("web-1", { url: "https://getbottega.app", title: "Bottega" }),
      "web-2": makePreview("web-2", { url: "https://docs.getbottega.app", title: "Docs" }),
      "web-3": makePreview("web-3", { url: "https://blog.getbottega.app", title: "Blog" }),
    };

    useRightPanelStore.getState().openBrowser(THREAD_REF, "web-1");
    useRightPanelStore.getState().openBrowser(THREAD_REF, "web-2");
    useRightPanelStore.getState().minimizeSurfaces(THREAD_REF, ["browser:web-1"]);
    useRightPanelStore.getState().openBrowser(THREAD_REF, "web-3");

    await using screen = await render(
      <TestMultiColumnHarness previewSessions={previewSessions} compactSheet={true} />,
    );

    // Narrow sheet shows all 3 retained browsers and lets the user activate web-1 without quota re-minimizing it.
    expect(document.querySelector('[data-multi-column-sheet-frame="open"]')).not.toBeNull();
    const web1Tab = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-sheet-tab="browser:web-1"] button',
    );
    expect(web1Tab).not.toBeNull();
    await userEvent.click(web1Tab!);
    await expect.element(screen.getByText("Surface: browser:web-1")).toBeVisible();
    expect(
      selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, THREAD_REF)
        .minimizedSurfaceIds,
    ).toBeUndefined();

    // Widening back to Multi-column card layout trims excess browsers down to 2 visible + 1 minimized chip,
    // keeping the active browser (web-1) visible.
    await screen.rerender(
      <TestMultiColumnHarness previewSessions={previewSessions} compactSheet={false} />,
    );
    await vi.waitFor(() => {
      expect(document.querySelectorAll('[data-multi-column-card^="browser:"]').length).toBe(2);
      expect(document.querySelector('[data-multi-column-card="browser:web-1"]')).not.toBeNull();
      expect(
        document.querySelector('[data-multi-column-minimized-chip="browser:web-2"]'),
      ).not.toBeNull();
    });
  });

  it("resizes adjacent columns by dragging the gap handle, supports keyboard resize, and resets to equal widths on double-click", async () => {
    await page.viewport(1440, 900);
    resetState();

    useRightPanelStore.getState().openThread(THREAD_REF, ThreadId.make("side-chat-1"));
    useRightPanelStore.getState().open(THREAD_REF, "diff");

    await using screen = await render(<TestMultiColumnHarness previewSessions={{}} />);

    const mainCol = screen.container.querySelector<HTMLElement>(
      '[data-multi-column-workspace="active"] > [data-chat-column]',
    )!;
    const sideCard = document.querySelector<HTMLElement>(
      '[data-multi-column-card="thread:side-chat-1"]',
    )!;
    const diffCard = document.querySelector<HTMLElement>('[data-multi-column-card="diff"]')!;
    const handle0 = document.querySelector<HTMLElement>('[data-multi-column-resize-handle="0"]')!;
    expect(handle0).not.toBeNull();

    const startMainWidth = mainCol.getBoundingClientRect().width;
    const startSideWidth = sideCard.getBoundingClientRect().width;
    const startDiffWidth = diffCard.getBoundingClientRect().width;
    expect(Math.abs(startMainWidth - startSideWidth)).toBeLessThanOrEqual(2);
    expect(Math.abs(startSideWidth - startDiffWidth)).toBeLessThanOrEqual(2);

    // Drag gap 0 right by 160px -> main grows, side chat shrinks, diff stays unchanged.
    using _capture = vi.spyOn(handle0, "setPointerCapture").mockImplementation(() => {});
    using _release = vi.spyOn(handle0, "releasePointerCapture").mockImplementation(() => {});
    const handleRect = handle0.getBoundingClientRect();
    const startX = handleRect.left + handleRect.width / 2;
    const startY = handleRect.top + handleRect.height / 2;
    handle0.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        buttons: 1,
        pointerId: 1,
        clientX: startX,
        clientY: startY,
      }),
    );
    handle0.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        buttons: 1,
        pointerId: 1,
        clientX: startX + 160,
        clientY: startY,
      }),
    );
    handle0.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        button: 0,
        pointerId: 1,
        clientX: startX + 160,
        clientY: startY,
      }),
    );

    await vi.waitFor(() => {
      expect(mainCol.getBoundingClientRect().width - startMainWidth).toBeGreaterThan(140);
      expect(startSideWidth - sideCard.getBoundingClientRect().width).toBeGreaterThan(140);
      expect(Math.abs(diffCard.getBoundingClientRect().width - startDiffWidth)).toBeLessThanOrEqual(
        2,
      );
    });

    // Double-click gap handle -> resets columns back to equal widths.
    await userEvent.dblClick(handle0);
    await vi.waitFor(() => {
      expect(Math.abs(mainCol.getBoundingClientRect().width - startMainWidth)).toBeLessThanOrEqual(
        2,
      );
      expect(Math.abs(sideCard.getBoundingClientRect().width - startSideWidth)).toBeLessThanOrEqual(
        2,
      );
    });

    // Keyboard ArrowRight resizes adjacent pair cleanly.
    handle0.focus();
    await userEvent.keyboard("{ArrowRight}");
    await vi.waitFor(() => {
      expect(mainCol.getBoundingClientRect().width - startMainWidth).toBeGreaterThan(20);
    });
  });

  it("lifts a live artifact across the conversation and keeps its page attached on cancel and drop", async () => {
    await page.viewport(1440, 900);
    resetState();
    const store = useRightPanelStore.getState();
    store.openBrowser(THREAD_REF, "document");
    const previewSessions = { document: makePreview("document", { artifactItemId: "page" }) };
    await using screen = await render(
      <>
        <TestMultiColumnHarness previewSessions={previewSessions} />
        <div className="fixed overflow-hidden" id={browserSurfaceElementId("document")}>
          <div className="h-full overflow-auto">
            <article className="h-[200%]">Reading list</article>
          </div>
        </div>
      </>,
    );
    const chat = screen.container.querySelector<HTMLElement>("[data-chat-column]")!;
    const card = screen.container.querySelector<HTMLElement>(
      '[data-multi-column-card-category="artifact"]',
    )!;
    const handle = card.querySelector<HTMLElement>("[data-multi-column-drag-handle]")!;
    const slot = card.querySelector<HTMLElement>("[data-browser-surface-slot]")!;
    const guest = document.getElementById(browserSurfaceElementId("document"))!;
    const initial = useBrowserSurfaceStore.getState().byTabId.document!.rect!;
    Object.assign(guest.style, {
      left: `${initial.x}px`,
      top: `${initial.y}px`,
      width: `${initial.width}px`,
      height: `${initial.height}px`,
    });
    const reader = guest.firstElementChild!;
    reader.scrollTop = 80;
    const left = chat.getBoundingClientRect();
    const right = card.getBoundingClientRect();
    const move = (type: string, x: number, y: number) => {
      handle.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          isPrimary: true,
          pointerId: 1,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX: x,
          clientY: y,
        }),
      );
    };
    for (const cancel of [true, false]) {
      const grip = handle.getBoundingClientRect();
      move("pointerdown", grip.x + grip.width / 2, grip.y + grip.height / 2);
      move("pointermove", grip.x - 40, grip.y + 40);
      await vi.waitFor(() =>
        expect(card.getBoundingClientRect().height).toBeLessThan(right.height / 2),
      );
      move("pointermove", left.x + 120, left.y + 200);
      await vi.waitFor(() => {
        const held = handle.getBoundingClientRect();
        expect(held.x + held.width / 2).toBeCloseTo(left.x + 120, 0);
        expect(held.y + held.height / 2).toBeCloseTo(left.y + 200, 0);
        expect(chat.getBoundingClientRect().x).toBeCloseTo(right.x, 0);
        expect(card.getBoundingClientRect().top).toBeGreaterThan(left.top + 100);
        expect(guest.getBoundingClientRect().x).toBeCloseTo(slot.getBoundingClientRect().x, 0);
        expect(guest.getBoundingClientRect().y).toBeCloseTo(slot.getBoundingClientRect().y, 0);
      });
      expect(slot.offsetHeight).toBe(initial.height);
      expect(reader.scrollTop).toBe(80);
      expect(guest.style.clipPath).toContain("inset(");
      expect(useBrowserSurfaceStore.getState().byTabId.document?.rect).toEqual(initial);
      if (cancel) document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      move("pointerup", left.x + 120, left.y + 200);
      await vi.waitFor(() => {
        expect(card.getBoundingClientRect().x).toBeCloseTo(cancel ? right.x : left.x, 0);
        expect(card.getBoundingClientRect().y).toBeCloseTo(right.y, 0);
        expect(chat.getBoundingClientRect().x).toBeCloseTo(cancel ? left.x : right.x, 0);
        expect(card.hasAttribute("data-column-drag")).toBe(false);
        expect(guest.style.translate).toBe("");
        expect(guest.style.clipPath).toBe("");
        expect(useBrowserSurfaceStore.getState().byTabId.document?.rect?.x).toBe(
          Math.round(slot.getBoundingClientRect().x),
        );
      });
      expect(card.querySelector("[data-browser-surface-slot]")).toBe(slot);
      expect(slot.isConnected).toBe(true);
      expect(reader.scrollTop).toBe(80);
    }
  });

  it("keeps the original artifact visible until it reaches its thumbnail and restores from it", async () => {
    await page.viewport(1440, 900);
    resetState();
    const store = useRightPanelStore.getState();
    store.openBrowser(THREAD_REF, "document");
    const previewSessions = { document: makePreview("document", { artifactItemId: "page" }) };
    await using screen = await render(
      <>
        <TestMultiColumnHarness previewSessions={previewSessions} />
        <div className="fixed" id={browserSurfaceElementId("document")} />
      </>,
    );
    const canvas = screen.container.querySelector<HTMLElement>("[data-multi-column-workspace]")!;
    const card = () =>
      canvas.querySelector<HTMLElement>('[data-multi-column-card-category="artifact"]')!;
    const original = card();
    const content = original.querySelector("[data-rendered-surface]")!;
    const full = original.getBoundingClientRect();
    const guest = document.getElementById(browserSurfaceElementId("document"))!;
    const initial = useBrowserSurfaceStore.getState().byTabId.document!.rect!;
    Object.assign(guest.style, {
      left: `${initial.x}px`,
      top: `${initial.y}px`,
      width: `${initial.width}px`,
      height: `${initial.height}px`,
    });
    const seek = (node: HTMLElement, fraction: number) => {
      for (const animation of [
        ...canvas.getAnimations(),
        ...node.getAnimations(),
        ...guest.getAnimations(),
      ]) {
        animation.pause();
        animation.currentTime = Number(animation.effect!.getComputedTiming().endTime) * fraction;
      }
      return node.getBoundingClientRect();
    };
    store.minimizeSurfaces(THREAD_REF, ["browser:document"]);
    const chip = () => canvas.querySelector<HTMLElement>("[data-multi-column-minimized-chip]");
    await vi.waitFor(() => expect(chip()).not.toBeNull());
    expect(content.isConnected).toBe(true);
    expect(original.inert).toBe(true);
    const lifted = seek(original, 0.12);
    expect(lifted.width).toBeLessThan(full.width);
    expect(guest.getBoundingClientRect().width / initial.width).toBeCloseTo(
      lifted.width / full.width,
      2,
    );
    expect(useBrowserSurfaceStore.getState().byTabId.document?.visible).toBe(true);
    expect(lifted.top + lifted.height / 2).toBeCloseTo(full.top + full.height / 2, 0);
    seek(original, 0.55);
    window.dispatchEvent(new Event("scroll"));
    expect(useBrowserSurfaceStore.getState().byTabId.document?.rect).toEqual(initial);
    const slot = original.querySelector("[data-browser-surface-slot]")!.getBoundingClientRect();
    expect(Math.abs(guest.getBoundingClientRect().top - slot.top)).toBeLessThan(1);
    expect(Math.abs(guest.getBoundingClientRect().left - slot.left)).toBeLessThan(1);
    for (const animation of canvas.getAnimations()) animation.finish();
    await vi.waitFor(() => expect(original.dataset.shelfFlight).toBeUndefined());
    // The inactive preview keeps its last painted frame while its stream is disconnected.
    expect(content.isConnected).toBe(true);
    expect(content.getBoundingClientRect().width).toBe(0);
    expect(useBrowserSurfaceStore.getState().byTabId.document?.visible).toBe(false);
    expect(guest.getAnimations()).toHaveLength(0);

    // Overflow the shelf rail, scroll it, and verify restoring a scrolled chip starts from its scrolled position.
    const overflowIds = Array.from({ length: 18 }, (_, index) =>
      ThreadId.make(`overflow-side-${index + 1}`),
    );
    for (const sideId of overflowIds) {
      store.openThread(THREAD_REF, sideId);
      store.minimizeSurfaces(THREAD_REF, [`thread:${sideId}`]);
    }
    const rail = canvas.querySelector<HTMLElement>("[data-multi-column-shelf-rail]")!;
    const targetSideId = overflowIds[7]!;
    const targetSideKey = `thread:${targetSideId}`;
    const targetChip = () =>
      canvas.querySelector<HTMLElement>(`[data-multi-column-minimized-chip="${targetSideKey}"]`);
    await vi.waitFor(() => {
      expect(targetChip()).not.toBeNull();
      expect(rail.scrollWidth).toBeGreaterThan(rail.clientWidth + 160);
    });
    for (const animation of canvas.getAnimations()) animation.finish();
    rail.scrollLeft = 0;
    const preScrollRect = targetChip()!.getBoundingClientRect();
    rail.scrollLeft = 200;
    const scrolledRect = targetChip()!.getBoundingClientRect();
    expect(scrolledRect.left).toBeLessThan(preScrollRect.left - 100);
    await userEvent.click(
      targetChip()!.querySelector<HTMLButtonElement>("button[aria-label^='Restore ']")!,
    );
    await vi.waitFor(() => expect(targetChip()).toBeNull());
    const restoredSideCard = canvas.querySelector<HTMLElement>(
      `[data-multi-column-card="${targetSideKey}"]`,
    )!;
    const sideFrom = seek(restoredSideCard, 0);
    expect(sideFrom.left + sideFrom.width / 2).toBeCloseTo(
      scrolledRect.left + scrolledRect.width / 2,
      0,
    );
    for (const animation of canvas.getAnimations()) animation.finish();
    store.closeSurfaces(
      THREAD_REF,
      overflowIds.map((sideId) => `thread:${sideId}`),
    );
    await vi.waitFor(() =>
      expect(canvas.querySelectorAll("[data-multi-column-minimized-chip]").length).toBe(1),
    );
    for (const animation of canvas.getAnimations()) animation.finish();
    rail.scrollLeft = 0;

    const destination = chip()!.getBoundingClientRect();
    store.restoreSurfaces(THREAD_REF, ["browser:document"], "browser:document");
    await vi.waitFor(() => expect(chip()).toBeNull());
    expect(card().querySelector("[data-rendered-surface]")).toBe(content);
    const from = seek(card(), 0);
    expect(guest.getBoundingClientRect().width / initial.width).toBeCloseTo(
      from.width / full.width,
      2,
    );
    expect(from.left + from.width / 2).toBeCloseTo(destination.left + destination.width / 2, 0);
    expect(from.height).toBeCloseTo(destination.height, 0);
    expect(seek(card(), 0.5).width).toBeGreaterThan(from.width);
    for (const animation of canvas.getAnimations()) animation.finish();
    await vi.waitFor(() => expect(card().getBoundingClientRect().width).toBeCloseTo(full.width, 0));
    store.closeSurface(THREAD_REF, "browser:document");
    await vi.waitFor(() => expect(content.isConnected).toBe(false));
  });

  it("animates the main column shrinking when adding a card and expanding when collapsing from multiple columns back to single column", async () => {
    await page.viewport(1440, 900);
    resetState();

    await using screen = await render(<TestMultiColumnHarness previewSessions={{}} />);

    const shellOf = () =>
      screen.container.querySelector<HTMLElement>("[data-multi-column-workspace]")!;
    const mainColOf = () =>
      screen.container.querySelector<HTMLElement>(
        "[data-multi-column-workspace] > [data-chat-column]",
      )!;
    const addButtonOf = () =>
      screen.container.querySelector<HTMLButtonElement>("[data-multi-column-add-button]")!;

    // Initial mount must not run a layout transition.
    expect(shellOf().getAnimations()).toHaveLength(0);
    const idleRect = mainColOf().getBoundingClientRect();

    // 1 column -> 2 columns: main column shrinks horizontally and moves down for the top shelf,
    // while + Add does not run a transition animation.
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Side chat" }));

    await vi.waitFor(() => {
      expect(shellOf().getAttribute("data-multi-column-workspace")).toBe("active");
    });

    const shrinkAnim = shellOf().getAnimations()[0];
    expect(shrinkAnim).toBeDefined();
    shrinkAnim!.pause();
    shrinkAnim!.currentTime = 0;
    const shrinkStartRect = mainColOf().getBoundingClientRect();
    expect(Math.abs(shrinkStartRect.width - idleRect.width)).toBeLessThanOrEqual(4);
    expect(addButtonOf().closest("[data-multi-column-header-trigger]")?.getAnimations()).toEqual(
      [],
    );

    shrinkAnim!.currentTime = 100;
    const shrinkMidRect = mainColOf().getBoundingClientRect();

    shrinkAnim!.finish();
    const twoColRect = mainColOf().getBoundingClientRect();

    expect(shrinkMidRect.width).toBeLessThan(idleRect.width - 40);
    expect(shrinkMidRect.width).toBeGreaterThan(twoColRect.width + 20);
    expect(shrinkMidRect.top).toBeGreaterThan(idleRect.top + 4);
    expect(shrinkMidRect.top).toBeLessThan(twoColRect.top - 2);

    // Add a 3rd column, then collapse all cards (3 columns -> 1 column idle).
    useRightPanelStore.getState().open(THREAD_REF, "diff");
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-multi-column-card]").length).toBe(2);
    });
    for (const anim of shellOf().getAnimations()) anim.finish();
    const threeColRect = mainColOf().getBoundingClientRect();
    expect(threeColRect.width).toBeLessThan(twoColRect.width - 80);

    useRightPanelStore.getState().closeAllSurfaces(THREAD_REF);
    await vi.waitFor(() => {
      expect(shellOf().getAttribute("data-multi-column-workspace")).toBe("idle");
      expect(document.querySelectorAll("[data-multi-column-card]").length).toBe(0);
    });

    const expandAnim = shellOf().getAnimations()[0];
    expect(expandAnim).toBeDefined();
    expandAnim!.pause();
    expandAnim!.currentTime = 0;
    const expandStartRect = mainColOf().getBoundingClientRect();
    expect(Math.abs(expandStartRect.width - threeColRect.width)).toBeLessThanOrEqual(4);
    expect(Math.abs(expandStartRect.top - threeColRect.top)).toBeLessThanOrEqual(2);

    expandAnim!.currentTime = 100;
    const expandMidRect = mainColOf().getBoundingClientRect();
    expect(addButtonOf().closest("[data-multi-column-header-trigger]")?.getAnimations()).toEqual(
      [],
    );

    expandAnim!.finish();
    const restoredIdleRect = mainColOf().getBoundingClientRect();

    expect(expandMidRect.width).toBeGreaterThan(threeColRect.width + 60);
    expect(expandMidRect.width).toBeLessThan(restoredIdleRect.width - 20);
    expect(expandMidRect.top).toBeLessThan(threeColRect.top - 4);
    expect(expandMidRect.top).toBeGreaterThan(restoredIdleRect.top + 2);
    expect(Math.abs(restoredIdleRect.width - idleRect.width)).toBeLessThanOrEqual(2);
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-multi-column-exit-ghost]").length).toBe(0);
    });

    // Minimizing the last visible card (2 columns -> 1 column with shelf active) expands smoothly
    // while keeping the top shelf anchored to the full container width.
    useRightPanelStore.getState().open(THREAD_REF, "diff");
    await vi.waitFor(() => {
      expect(document.querySelector('[data-multi-column-card="diff"]')).not.toBeNull();
    });
    for (const anim of shellOf().getAnimations()) anim.finish();
    const beforeMinRect = mainColOf().getBoundingClientRect();
    const fullShelfWidth = document
      .querySelector<HTMLElement>("[data-multi-column-top-shelf]")!
      .getBoundingClientRect().width;

    useRightPanelStore.getState().minimizeSurfaces(THREAD_REF, ["diff"]);
    await vi.waitFor(() => {
      expect(document.querySelector('[data-multi-column-minimized-chip="diff"]')).not.toBeNull();
    });
    const minExpandAnim = shellOf().getAnimations()[0];
    expect(minExpandAnim).toBeDefined();
    expect(document.querySelector('[data-rendered-surface="diff"]')).not.toBeNull();
    minExpandAnim!.pause();
    minExpandAnim!.currentTime = 0;
    const shelfWidthAtStart = document
      .querySelector<HTMLElement>("[data-multi-column-top-shelf]")!
      .getBoundingClientRect().width;
    expect(Math.abs(shelfWidthAtStart - fullShelfWidth)).toBeLessThanOrEqual(2);

    minExpandAnim!.currentTime = Number(minExpandAnim!.effect!.getComputedTiming().endTime) / 2;
    const minExpandMidRect = mainColOf().getBoundingClientRect();
    const shelfWidthAtMid = document
      .querySelector<HTMLElement>("[data-multi-column-top-shelf]")!
      .getBoundingClientRect().width;
    expect(Math.abs(shelfWidthAtMid - fullShelfWidth)).toBeLessThanOrEqual(2);
    expect(minExpandMidRect.width).toBeGreaterThan(beforeMinRect.width + 40);
    expect(minExpandMidRect.width).toBeLessThan(idleRect.width - 20);

    // Interrupting a running collapse by restoring a card preserves live main-column width continuity
    // instead of snapping to full width.
    const liveMainWidthBeforeInterrupt = minExpandMidRect.width;
    useRightPanelStore.getState().restoreSurfaces(THREAD_REF, ["diff"], "diff");
    await vi.waitFor(() => {
      expect(document.querySelector('[data-multi-column-card="diff"]')).not.toBeNull();
    });
    const reversedAnim = shellOf().getAnimations()[0];
    expect(reversedAnim).toBeDefined();
    reversedAnim!.pause();
    reversedAnim!.currentTime = 0;
    const reversedStartRect = mainColOf().getBoundingClientRect();
    expect(Math.abs(reversedStartRect.width - liveMainWidthBeforeInterrupt)).toBeLessThanOrEqual(4);
    reversedAnim!.finish();
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-multi-column-exit-ghost]").length).toBe(0);
    });

    // Changing root interface font size updates rem-scaled shelf height and idle padding without a vertical jump.
    const prevRootFontSize = document.documentElement.style.fontSize;
    try {
      document.documentElement.style.fontSize = "20px";
      const beforeFontScaleCloseRect = mainColOf().getBoundingClientRect();
      useRightPanelStore.getState().closeAllSurfaces(THREAD_REF);
      await vi.waitFor(() => {
        expect(shellOf().getAttribute("data-multi-column-workspace")).toBe("idle");
      });
      const fontScaleExpandAnim = shellOf().getAnimations()[0];
      expect(fontScaleExpandAnim).toBeDefined();
      fontScaleExpandAnim!.pause();
      fontScaleExpandAnim!.currentTime = 0;
      const fontScaleStartRect = mainColOf().getBoundingClientRect();
      expect(Math.abs(fontScaleStartRect.top - beforeFontScaleCloseRect.top)).toBeLessThanOrEqual(
        2,
      );
      fontScaleExpandAnim!.finish();
      const fontScaleEndRect = mainColOf().getBoundingClientRect();
      expect(Math.abs(fontScaleEndRect.top - 5)).toBeLessThanOrEqual(1);
    } finally {
      document.documentElement.style.fontSize = prevRootFontSize;
    }
  });

  it("keeps Multi-column card column widths per-thread even when sharedPanelWidth is enabled", async () => {
    resetState();
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      language: "en",
      desktopWorkspaceLayout: "multi-column",
      topTabBarEnabled: false,
      sharedPanelWidth: true,
    });
    const sharedWidthKey = "t3code:preview-panel-width";
    window.localStorage.setItem(sharedWidthKey, "720");
    using _cleanup = { [Symbol.dispose]: () => window.localStorage.removeItem(sharedWidthKey) };

    const secondThreadRef = scopeThreadRef(ENV_ID, ThreadId.make("thread-second"));
    useRightPanelStore.getState().open(THREAD_REF, "diff");
    useRightPanelStore.getState().open(secondThreadRef, "diff");
    setMultiColumnWeights(scopedThreadKey(THREAD_REF), { chat: 1.4, diff: 0.6 });

    await using screen = await render(
      <TestMultiColumnHarness previewSessions={{}} threadRef={THREAD_REF} />,
    );
    const shellOf = () =>
      document.querySelector<HTMLElement>('[data-multi-column-workspace="active"]')!;
    await vi.waitFor(() => {
      expect(shellOf().style.gridTemplateColumns).toBe(
        "0px minmax(0px, 0.7fr) 0.375rem minmax(0px, 0.3fr) 0px",
      );
    });

    await screen.rerender(
      <TestMultiColumnHarness previewSessions={{}} threadRef={secondThreadRef} />,
    );
    await vi.waitFor(() => {
      expect(shellOf().style.gridTemplateColumns).toBe(
        "0px minmax(0px, 0.5fr) 0.375rem minmax(0px, 0.5fr) 0px",
      );
    });

    await screen.rerender(<TestMultiColumnHarness previewSessions={{}} threadRef={THREAD_REF} />);
    await vi.waitFor(() => {
      expect(shellOf().style.gridTemplateColumns).toBe(
        "0px minmax(0px, 0.7fr) 0.375rem minmax(0px, 0.3fr) 0px",
      );
    });
  });

  it("hides drag handles when maximized or sole card, morphs maximize to Return to N columns, preserves maximize on background arrivals, and clears it on explicit Add", async () => {
    await page.viewport(1440, 900);
    resetState();
    useRightPanelStore.getState().open(THREAD_REF, "diff");
    useRightPanelStore.getState().open(THREAD_REF, "files");

    await using screen = await render(<TestMultiColumnHarness previewSessions={{}} />);

    // 3 visible columns -> drag handles visible, maximize enabled.
    expect(document.querySelector('[data-multi-column-drag-handle="diff"]')).not.toBeNull();
    const diffZoom = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-maximize-card="diff"]',
    )!;
    expect(diffZoom.disabled).toBe(false);

    // Maximizing morphs the maximize button in place to "Return to 3 columns" and hides drag handle.
    await userEvent.click(diffZoom);
    await vi.waitFor(() => {
      const returnBtn = document.querySelector<HTMLButtonElement>(
        '[data-multi-column-maximize-card="diff"]',
      )!;
      expect(returnBtn.getAttribute("data-return-columns")).toBe("3");
      expect(returnBtn.textContent).toContain("Return to 3 columns");
      expect(document.querySelector('[data-multi-column-drag-handle="diff"]')).toBeNull();
    });

    // Background arrival while maximized keeps Diff maximized and updates the return column count.
    const store = useRightPanelStore.getState();
    store.openProactive(
      THREAD_REF,
      { kind: "subagents", key: "sub-bg-1" },
      store.getUserActionRevision(THREAD_REF),
    );
    await vi.waitFor(() => {
      const returnBtn = document.querySelector<HTMLButtonElement>(
        '[data-multi-column-maximize-card="diff"]',
      )!;
      expect(returnBtn.getAttribute("data-return-columns")).toBe("4");
      expect(returnBtn.textContent).toContain("Return to 4 columns");
    });

    // markUserAction (e.g. dismissing a chat overlay) does not clear maximization.
    store.markUserAction(THREAD_REF);
    expect(
      document
        .querySelector('[data-multi-column-maximize-card="diff"]')
        ?.getAttribute("data-return-columns"),
    ).toBe("4");

    // Clicking "Return to 4 columns" restores all columns and drag handles.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>('[data-multi-column-maximize-card="diff"]')!,
    );
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="diff"]')
          ?.getAttribute("data-return-columns"),
      ).toBeNull();
      expect(document.querySelector('[data-multi-column-drag-handle="diff"]')).not.toBeNull();
    });

    // Explicit user opens outside + Add (diff.toggle, openFile) clear maximization while in-card file opens keep Files maximized.
    store.closeSurface(THREAD_REF, "subagents");
    store.closeSurface(THREAD_REF, "diff");
    await screen.rerender(<TestMultiColumnHarness previewSessions={{}} withChatControls />);
    const chatZoom = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-maximize-card="chat"]',
    )!;
    await userEvent.click(chatZoom);
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="chat"]')
          ?.getAttribute("data-return-columns"),
      ).toBe("2");
    });

    // Opening Diff via toggleMultiColumnDiff clears Chat maximization so Diff is visible.
    toggleMultiColumnDiff(THREAD_REF, undefined, "chat");
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="chat"]')
          ?.getAttribute("data-return-columns"),
      ).toBeNull();
      expect(document.querySelector('[data-multi-column-card="diff"]')).not.toBeNull();
    });

    // Toggling Diff while Chat is maximized and Diff is open behind it reveals Diff instead of minimizing it.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>('[data-multi-column-maximize-card="chat"]')!,
    );
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="chat"]')
          ?.getAttribute("data-return-columns"),
      ).toBe("3");
    });
    toggleMultiColumnDiff(THREAD_REF, undefined, "chat");
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="chat"]')
          ?.getAttribute("data-return-columns"),
      ).toBeNull();
      expect(document.querySelector('[data-multi-column-card="diff"]')).not.toBeNull();
      expect(document.querySelector('[data-multi-column-minimized-chip="diff"]')).toBeNull();
    });

    // Opening a file via openFile while Diff is maximized clears Diff maximization and reveals Files.
    store.closeSurface(THREAD_REF, "files");
    await userEvent.click(
      document.querySelector<HTMLButtonElement>('[data-multi-column-maximize-card="diff"]')!,
    );
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="diff"]')
          ?.getAttribute("data-return-columns"),
      ).toBe("2");
    });
    store.openFile(THREAD_REF, "src/app.ts");
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="diff"]')
          ?.getAttribute("data-return-columns"),
      ).toBeNull();
      expect(document.querySelector('[data-multi-column-card="container:files"]')).not.toBeNull();
    });

    // Opening another file inside a maximized Files card keeps Files maximized.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(
        '[data-multi-column-maximize-card="container:files"]',
      )!,
    );
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="container:files"]')
          ?.getAttribute("data-return-columns"),
      ).toBe("3");
    });
    store.openFile(THREAD_REF, "src/other.ts");
    await expect.element(screen.getByText("Surface: file:src/other.ts")).toBeVisible();
    expect(
      document
        .querySelector('[data-multi-column-maximize-card="container:files"]')
        ?.getAttribute("data-return-columns"),
    ).toBe("3");
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(
        '[data-multi-column-maximize-card="container:files"]',
      )!,
    );
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="container:files"]')
          ?.getAttribute("data-return-columns"),
      ).toBeNull();
    });

    // Explicit user addition via + Add clears maximization so the newly added card is visible.
    store.closeSurface(THREAD_REF, "file:src/app.ts");
    store.closeSurface(THREAD_REF, "file:src/other.ts");
    await userEvent.click(
      document.querySelector<HTMLButtonElement>('[data-multi-column-maximize-card="diff"]')!,
    );
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="diff"]')
          ?.getAttribute("data-return-columns"),
      ).toBe("2");
    });
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Files" }));
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="diff"]')
          ?.getAttribute("data-return-columns"),
      ).toBeNull();
      expect(document.querySelector('[data-multi-column-card="container:files"]')).not.toBeNull();
    });

    // Adding a card via the compact sheet while maximized clears maximization once widened back.
    store.closeSurface(THREAD_REF, "files");
    await userEvent.click(
      document.querySelector<HTMLButtonElement>('[data-multi-column-maximize-card="diff"]')!,
    );
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="diff"]')
          ?.getAttribute("data-return-columns"),
      ).toBe("2");
    });
    await screen.rerender(<TestMultiColumnHarness previewSessions={{}} compactSheet />);
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Files" }));
    await screen.rerender(<TestMultiColumnHarness previewSessions={{}} compactSheet={false} />);
    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-maximize-card="diff"]')
          ?.getAttribute("data-return-columns"),
      ).toBeNull();
      expect(document.querySelector('[data-multi-column-card="container:files"]')).not.toBeNull();
    });
  });

  it("collapses narrow (< 280px) card headers to [□] [⋯] (Scheme 2A) and reopens closed tools from the top-right Closed dropdown", async () => {
    await page.viewport(1440, 900);
    resetState();
    useRightPanelStore.getState().open(THREAD_REF, "diff");
    useRightPanelStore.getState().open(THREAD_REF, "files");
    // Give Diff a narrow weight (< 280px) while Chat + Files remain wide.
    setMultiColumnWeights(scopedThreadKey(THREAD_REF), {
      chat: 1.4,
      diff: 0.35,
      "container:files": 1.25,
    });

    await using _screen = await render(
      <TestMultiColumnHarness previewSessions={{}} withChatControls />,
    );

    await vi.waitFor(() => {
      expect(
        document
          .querySelector('[data-multi-column-card="diff"]')
          ?.getAttribute("data-multi-column-header-stage"),
      ).toBe("narrow");
    });

    // Narrow card shows direct Maximize (□) + one unified More (⋯) instead of separate Minimize/Close buttons.
    expect(document.querySelector('[data-multi-column-maximize-card="diff"]')).not.toBeNull();
    expect(document.querySelector('[data-multi-column-card-more="diff"]')).not.toBeNull();
    expect(document.querySelector('[data-multi-column-hide-card="diff"]')).toBeNull();
    expect(document.querySelector('[data-multi-column-close-card="diff"]')).toBeNull();

    // Closing Diff via its unified More menu records it in the top-right Closed dropdown.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>('[data-multi-column-card-more="diff"]')!,
    );
    await userEvent.click(page.getByRole("menuitem", { name: "Close", exact: true }));
    await vi.waitFor(() => {
      expect(document.querySelector('[data-multi-column-card="diff"]')).toBeNull();
      expect(document.querySelector("[data-multi-column-closed-trigger]")).not.toBeNull();
    });

    // Reopening Diff from the Closed dropdown brings it back onto the canvas and clears the Closed trigger.
    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-closed-trigger]")!,
    );
    await userEvent.click(page.getByRole("button", { name: "Diff" }));
    await vi.waitFor(() => {
      expect(document.querySelector('[data-multi-column-card="diff"]')).not.toBeNull();
      expect(document.querySelector("[data-multi-column-closed-trigger]")).toBeNull();
    });

    // Closing the main conversation card outside a group moves it into Closed → Threads and reopens cleanly.
    const closeChatBtn = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-close-card="chat"]',
    )!;
    expect(closeChatBtn.disabled).toBe(false);
    await userEvent.click(closeChatBtn);
    await vi.waitFor(() => {
      expect(document.querySelector('[data-multi-column-chat-off-canvas="true"]')).not.toBeNull();
      expect(document.querySelector('[data-multi-column-minimized-chip="chat"]')).toBeNull();
      expect(document.querySelector("[data-multi-column-closed-trigger]")).not.toBeNull();
    });
    await userEvent.click(
      document.querySelector<HTMLButtonElement>("[data-multi-column-closed-trigger]")!,
    );
    await userEvent.click(
      document.querySelector<HTMLButtonElement>(
        "[data-multi-column-closed-popover] [data-multi-column-closed-thread] button",
      )!,
    );
    await vi.waitFor(() => {
      expect(document.querySelector('[data-multi-column-chat-off-canvas="true"]')).toBeNull();
      expect(document.querySelector("[data-multi-column-closed-trigger]")).toBeNull();
    });
  });

  it("dims unfocused conversation and tool card headers uniformly and restores active contrast on header hover in light and dark mode", async () => {
    await page.viewport(1440, 900);
    resetState();
    useRightPanelStore.getState().open(THREAD_REF, "diff");

    await using _screen = await render(
      <TestMultiColumnHarness previewSessions={{}} withChatControls />,
    );

    const chatColumn = document.querySelector<HTMLElement>("[data-chat-column]")!;
    const chatHeader = chatColumn.querySelector<HTMLElement>("[data-chat-header]")!;
    const chatTitle = chatHeader.querySelector<HTMLElement>("span")!;
    const chatActions = chatHeader.querySelector<HTMLElement>(
      '[data-multi-column-thread-actions="chat"]',
    )!;
    const diffCard = document.querySelector<HTMLElement>('[data-multi-column-card="diff"]')!;
    const diffHeader = diffCard.querySelector<HTMLElement>(
      '[data-multi-column-card-header="diff"]',
    )!;
    const diffDimRegions = Array.from(
      diffHeader.querySelectorAll<HTMLElement>("[data-multi-column-header-dim]"),
    );
    expect(diffDimRegions).toHaveLength(2);

    // Chat is initially focused; Diff is unfocused and dims both its title group and window controls.
    expect(chatColumn.getAttribute("data-multi-column-focused")).toBe("true");
    expect(diffCard.getAttribute("data-multi-column-focused")).toBe("false");

    const expectOpacity = async (el: HTMLElement, expected: number) => {
      await vi.waitFor(() => {
        expect(Number.parseFloat(getComputedStyle(el).opacity)).toBeCloseTo(expected, 2);
      });
    };

    try {
      for (const [dark, dimmed] of [
        [false, 0.45],
        [true, 0.55],
      ] as const) {
        document.documentElement.classList.toggle("dark", dark);

        // Move pointer away from both headers first.
        await userEvent.hover(document.querySelector('[data-rendered-surface="diff"]')!);
        await expectOpacity(diffDimRegions[0]!, dimmed);
        await expectOpacity(diffDimRegions[1]!, dimmed);
        await expectOpacity(chatTitle, 1);
        await expectOpacity(chatActions, 1);

        // Hovering the unfocused tool card header activates BOTH title and controls.
        await userEvent.hover(diffDimRegions[0]!);
        await expectOpacity(diffDimRegions[0]!, 1);
        await expectOpacity(diffDimRegions[1]!, 1);

        // Clicking Diff focuses it so Chat becomes unfocused and dims both title and actions.
        await userEvent.click(document.querySelector('[data-rendered-surface="diff"]')!);
        await vi.waitFor(() => {
          expect(diffCard.getAttribute("data-multi-column-focused")).toBe("true");
          expect(chatColumn.getAttribute("data-multi-column-focused")).toBe("false");
        });
        await expectOpacity(chatTitle, dimmed);
        await expectOpacity(chatActions, dimmed);

        // Hovering the unfocused conversation header activates BOTH title and trailing controls.
        await userEvent.hover(chatTitle);
        await expectOpacity(chatTitle, 1);
        await expectOpacity(chatActions, 1);

        // Refocus Chat before switching theme.
        await userEvent.click(chatColumn.querySelector(".flex-1")!);
        await vi.waitFor(() => {
          expect(chatColumn.getAttribute("data-multi-column-focused")).toBe("true");
          expect(diffCard.getAttribute("data-multi-column-focused")).toBe("false");
        });
      }

      // Streamed server artifact card forwards top-band hover to the guest and explicitly clears it on direct top/side exit.
      using _desktopBridge = stubGlobal("desktopBridge", { preview: {} });
      const streamedArtifact = makePreview("art-stream", {
        artifactItemId: "item-stream",
        title: "Streamed Deck",
      });
      useRightPanelStore.getState().openBrowser(THREAD_REF, "art-stream");
      await _screen.rerender(
        <RegistryProvider
          initialValues={[
            [
              environmentSession.sessionStateAtom(ENV_ID),
              AsyncResult.success({
                authenticated: true,
                scopes: [AuthPreviewOperateScope],
              }) as never,
              { skipInitialRun: true },
            ],
          ]}
        >
          <TestMultiColumnHarness
            previewSessions={{ "art-stream": streamedArtifact }}
            withChatControls
          />
        </RegistryProvider>,
      );
      await vi.waitFor(() => {
        expect(
          document.querySelector('[data-multi-column-merged-header="artifact"]'),
        ).not.toBeNull();
      });
      // Focus Chat so the streamed artifact card is unfocused.
      await userEvent.click(document.querySelector<HTMLElement>("[data-chat-column] .flex-1")!);
      const artifactBody = document.querySelector<HTMLElement>(
        '[data-multi-column-card-body="browser:art-stream"]',
      )!;
      const artifactMergedHeader = document.querySelector<HTMLElement>(
        '[data-multi-column-merged-header="artifact"]',
      )!;
      const probe = document.querySelector<HTMLElement>(
        '[data-artifact-context-probe="art-stream"]',
      )!;
      await vi.waitFor(() => {
        expect(probe.dataset.cardFocused).toBe("false");
        expect(probe.dataset.cardHeaderHovered).toBe("false");
        expect(probe.dataset.cardHostHoverOnly).toBe("true");
      });

      const bodyRect = artifactBody.getBoundingClientRect();
      artifactBody.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: bodyRect.left + 80,
          clientY: bodyRect.top + 12,
        }),
      );
      await vi.waitFor(() => {
        expect(artifactMergedHeader.getAttribute("data-multi-column-header-hovered")).toBe("true");
        expect(probe.dataset.cardHeaderHovered).toBe("true");
      });

      // Leaving directly upward from the header band clears both host and streamed-guest hover immediately.
      artifactBody.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          clientX: bodyRect.left + 80,
          clientY: bodyRect.top - 10,
        }),
      );
      await vi.waitFor(() => {
        expect(artifactMergedHeader.getAttribute("data-multi-column-header-hovered")).toBeNull();
        expect(probe.dataset.cardHeaderHovered).toBe("false");
      });
    } finally {
      document.documentElement.classList.remove("dark");
    }
  });
});
