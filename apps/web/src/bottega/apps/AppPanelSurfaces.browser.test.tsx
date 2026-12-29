/**
 * [INPUT]: AppPanelSurfaces with two App surfaces and a changing active surface.
 * [OUTPUT]: Checks that an inactive App surface stays mounted so its frame keeps the user's draft.
 * [POS]: Browser coverage for the panel mount retention that draft survival depends on.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  BOTTEGA_BASE_APP_ID,
  baseTableRoute,
  type BaseHeaderInsets,
  type BasePinState,
} from "@t3tools/contracts/bottega";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { AppPanelSurfaces } from "./AppPage";
import { appSurface } from "./appFixtures.ts";
import { appPanelRouteKey, useAppPanelRoutes } from "./routes/appPanelRoutes";
import {
  MultiColumnWorkspaceShell,
  useMultiColumnWorkspace,
} from "~/bottega/panel/MultiColumnWorkspaceShell";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";

const DRAFT_IFRAME_SRCDOC = "<!doctype html><html><body><input id='draft' /></body></html>";
const mockState = vi.hoisted(() => ({
  lastBaseFrameProps: null as null | {
    readonly pin?: BasePinState | undefined;
    readonly headerInsets?: BaseHeaderInsets | undefined;
    readonly onCloseCard?: (() => Promise<void> | void) | undefined;
    readonly onHeaderHoverChange?: ((hovered: boolean) => void) | undefined;
    readonly onOpenProjectFile?:
      | ((request: { relativePath: string }) => Promise<string> | string)
      | undefined;
  },
  project: {
    id: "project-1" as ProjectId,
    environmentId: "environment-1" as EnvironmentId,
    title: "Project 1",
    workspaceRoot: "/workspace/project-1",
  } as {
    readonly id: ProjectId;
    readonly environmentId: EnvironmentId;
    readonly title: string;
    readonly workspaceRoot: string;
  } | null,
  threadWorkspace: null as null | {
    readonly projectId: ProjectId;
    readonly worktreePath: string | null;
  },
  resetBaseFrameProps() {
    this.lastBaseFrameProps = null;
  },
  readBaseFrameProps() {
    return this.lastBaseFrameProps;
  },
}));

vi.mock("~/state/entities", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/state/entities")>();
  return {
    ...actual,
    useProject: (ref: { projectId: ProjectId } | null) =>
      ref && mockState.project && mockState.project.id === ref.projectId ? mockState.project : null,
    useThreadWorkspace: () => mockState.threadWorkspace,
  };
});

vi.mock("~/components/files/FilePreviewPanel", () => ({
  default: (props: { readonly relativePath: string | null; readonly cwd: string }) => (
    <div
      data-testid="panel-companion-file-preview"
      data-relative-path={props.relativePath ?? ""}
      data-cwd={props.cwd}
    >
      {props.relativePath}
    </div>
  ),
}));

vi.mock("./AppFrame", () => ({
  AppFrame: (props: {
    app: { appId: string };
    pin?: BasePinState | undefined;
    headerInsets?: BaseHeaderInsets | undefined;
    onCloseCard?: (() => Promise<void> | void) | undefined;
    onHeaderHoverChange?: ((hovered: boolean) => void) | undefined;
    onOpenProjectFile?:
      | ((request: { relativePath: string }) => Promise<string> | string)
      | undefined;
  }) => {
    if (props.app.appId === "bottega.base") {
      mockState.lastBaseFrameProps = {
        pin: props.pin,
        headerInsets: props.headerInsets,
        onCloseCard: props.onCloseCard,
        onHeaderHoverChange: props.onHeaderHoverChange,
        onOpenProjectFile: props.onOpenProjectFile,
      };
    }
    const frame =
      props.app.appId === "draft-app" || props.app.appId === "bottega.base" ? (
        <iframe
          data-testid="app-frame"
          data-app-id={props.app.appId}
          title={props.app.appId === "bottega.base" ? "Base" : "Draft app"}
          sandbox="allow-same-origin"
          srcDoc={DRAFT_IFRAME_SRCDOC}
        />
      ) : (
        <div data-testid="app-frame" data-app-id={props.app.appId} />
      );
    return (
      <>
        {frame}
        {props.onOpenProjectFile ? (
          <button
            type="button"
            onClick={() =>
              void props.onOpenProjectFile?.({
                relativePath: ".agents/skills/find-clean-domain/SKILL.md",
              })
            }
          >
            Open project file
          </button>
        ) : null}
      </>
    );
  },
}));
vi.mock("./AppProblem", () => ({
  AppProblemIndicator: () => null,
  AppPanelTabProblem: () => null,
  appReloadKey: () => "reload-key",
}));
vi.mock("./appNavigation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./appNavigation")>();
  const { appDetailFixture } = await import("./appFixtures.ts");
  return {
    ...actual,
    AppPanelTabMenu: (props: {
      app: { appId: string; projectId: ProjectId };
      threadRef: typeof threadRef;
      onClose?: (() => void) | undefined;
      renderHost?:
        | ((parts: {
            readonly menuButton: import("react").ReactNode;
            readonly menuItems: import("react").ReactNode;
          }) => import("react").ReactNode)
        | undefined;
    }) => (
      <actual.AppMenu
        app={appDetailFixture(props.app)}
        environmentId={props.threadRef.environmentId}
        beside={false}
        compact
        onClose={props.onClose}
        renderHost={props.renderHost}
      />
    ),
    useAppDetail: (app: { appId: string }) => ({
      target: null,
      detail: { data: appDetailFixture(app) },
    }),
    useAppSidebarToggle: (_app: unknown, _environmentId: unknown, route?: string) => ({
      visible: Boolean(route),
      available: Boolean(route),
      added: route === "table/pinned_table",
      toggle: vi.fn(),
    }),
  };
});
vi.mock("./appRpc", async (original) => ({
  ...(await original<typeof import("./appRpc")>()),
  runAppCommand: vi.fn(),
  getAppAccess: vi.fn(),
}));

const threadRef = scopeThreadRef(EnvironmentId.make("environment-1"), ThreadId.make("thread-1"));

const surface = appSurface;

it("keeps every App surface mounted while another tab is selected, so a draft survives the switch", async () => {
  await using screen = await render(
    <AppPanelSurfaces
      surfaces={[surface("ledger"), surface("notes")]}
      activeSurfaceId="app:project-1:ledger"
      threadRef={threadRef}
    />,
  );

  const frames = () => Array.from(screen.container.querySelectorAll('[data-testid="app-frame"]'));
  const wrapperOf = (frame: Element) => frame.parentElement!.parentElement!;
  expect(frames()).toHaveLength(2);
  const ledgerFrame = frames().find((frame) => frame.getAttribute("data-app-id") === "ledger")!;
  const notesFrame = frames().find((frame) => frame.getAttribute("data-app-id") === "notes")!;
  expect(wrapperOf(ledgerFrame).hidden).toBe(false);
  expect(wrapperOf(notesFrame).hidden).toBe(true);

  await screen.rerender(
    <AppPanelSurfaces
      surfaces={[surface("ledger"), surface("notes")]}
      activeSurfaceId="app:project-1:notes"
      threadRef={threadRef}
    />,
  );

  // The same elements are still in the document — the iframe inside was never detached,
  // so the document holding the user's draft is alive.
  expect(frames()).toHaveLength(2);
  expect(screen.container.contains(ledgerFrame)).toBe(true);
  expect(screen.container.contains(notesFrame)).toBe(true);
  expect(wrapperOf(ledgerFrame).hidden).toBe(true);
  expect(wrapperOf(notesFrame).hidden).toBe(false);
});

it("keeps the App surfaces mounted when no surface is selected, as a collapsed panel does", async () => {
  await using screen = await render(
    <AppPanelSurfaces
      surfaces={[surface("ledger")]}
      activeSurfaceId="app:project-1:ledger"
      threadRef={threadRef}
    />,
  );
  const frame = screen.container.querySelector('[data-testid="app-frame"]')!;
  expect(frame).not.toBeNull();

  await screen.rerender(
    <AppPanelSurfaces
      surfaces={[surface("ledger")]}
      activeSurfaceId={null}
      threadRef={threadRef}
    />,
  );

  expect(screen.container.contains(frame)).toBe(true);
  expect(frame.parentElement!.parentElement!.hidden).toBe(true);
});

// bottega: Keep App iframes mounted across Multi-column minimize, collapse, restore, and responsive breakpoint transitions.
it("keeps App frames mounted with the same DOM element through Multi-column minimize, collapse, and restore", async () => {
  const ledger = surface("ledger");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    desktopWorkspaceLayout: "multi-column",
    topTabBarEnabled: false,
  });
  useRightPanelStore.setState({
    byThreadKey: {
      [`${threadRef.environmentId}:${threadRef.threadId}`]: {
        isOpen: true,
        activeSurfaceId: ledger.id,
        surfaces: [ledger, { id: "diff", kind: "diff" }],
      },
    },
    threadPanelVisibilityByThreadKey: {},
    terminalObservationsByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });

  function MultiColumnAppHarness({ compactSheet = false }: { readonly compactSheet?: boolean }) {
    const state = useRightPanelStore((store) =>
      selectThreadRightPanelState(store.byThreadKey, threadRef),
    );
    const workspace = useMultiColumnWorkspace({
      embedded: false,
      poppedOut: false,
      compactSheet,
      threadRef,
      rightPanelState: state,
      previewSessions: {},
    });
    return (
      <MultiColumnWorkspaceShell
        workspace={workspace}
        threadTitle="Main"
        activeSurfaceId={state.activeSurfaceId}
        rightPanelOpen={state.isOpen}
        previewSessions={{}}
        desktopByTabId={{}}
        terminalLabelsById={new Map()}
        addActions={{
          browserAvailable: false,
          terminalAvailable: false,
          diffAvailable: true,
          filesAvailable: false,
          pullRequestAvailable: false,
          pullRequestsAvailable: false,
          deviceAvailable: false,
          subagentsAvailable: false,
          sideChatAvailable: false,
          onAddBrowser: () => {},
          onAddBrowserInProfile: () => {},
          onAddTerminal: () => {},
          onAddDiff: () => {},
          onAddFiles: () => {},
          onAddPullRequest: () => {},
          onAddPullRequests: () => {},
          onAddDevice: () => {},
        }}
        onCloseSheet={() => useRightPanelStore.getState().close(threadRef)}
        onCloseSurface={(entry) => useRightPanelStore.getState().closeSurface(threadRef, entry.id)}
        onCloseSelectedSurfaces={(entries) =>
          useRightPanelStore.getState().closeSurfaces(
            threadRef,
            entries.map((entry) => entry.id),
          )
        }
        onReorderSurfaces={(orderedIds) =>
          useRightPanelStore.getState().reorderSurfaces(threadRef, orderedIds)
        }
        renderCardSurface={({ surface: cardSurface }) =>
          cardSurface.kind === "app" ? (
            <AppPanelSurfaces
              surfaces={[cardSurface]}
              activeSurfaceId={cardSurface.id}
              threadRef={threadRef}
              cardEmbedded
            />
          ) : (
            <div>Diff</div>
          )
        }
      >
        <div>Main</div>
      </MultiColumnWorkspaceShell>
    );
  }

  try {
    await using screen = await render(<MultiColumnAppHarness />);
    const initialFrame = screen.container.querySelector('[data-testid="app-frame"]');
    expect(initialFrame).not.toBeNull();
    const sectionOf = () => initialFrame!.closest("section")!;
    expect(sectionOf().hidden).toBe(false);

    // Observe the deck container to prove the App section is never removed/re-inserted during
    // minimize, restore, collapse, reopen, or horizontal reordering (moving an iframe reloads it).
    let frameDetached = false;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (node === sectionOf() || (node instanceof Element && node.contains(initialFrame))) {
            frameDetached = true;
          }
        }
      }
    });
    observer.observe(screen.container, { childList: true, subtree: true });

    // Drag-reorder Diff before the App -> visual CSS order swaps without moving the App DOM node.
    useRightPanelStore.getState().reorderSurfaces(threadRef, ["diff", ledger.id]);
    await vi.waitFor(() => {
      expect(sectionOf().style.order).toBe("2");
      expect(screen.container.contains(initialFrame)).toBe(true);
      expect(frameDetached).toBe(false);
    });

    // Minimize the App card -> hidden in place without detaching or moving the iframe.
    useRightPanelStore.getState().minimizeSurfaces(threadRef, [ledger.id]);
    await vi.waitFor(() => {
      expect(screen.container.contains(initialFrame)).toBe(true);
      expect(sectionOf().hidden).toBe(true);
      expect(frameDetached).toBe(false);
    });

    // Reorder other cards while the App is minimized -> hidden App stays pinned at its DOM slot.
    useRightPanelStore.getState().open(threadRef, "files");
    useRightPanelStore.getState().reorderSurfaces(threadRef, ["files", "diff", ledger.id]);
    await vi.waitFor(() => {
      expect(screen.container.contains(initialFrame)).toBe(true);
      expect(sectionOf().hidden).toBe(true);
      expect(frameDetached).toBe(false);
    });

    // Restore -> exact same element returns visible without ever detaching.
    useRightPanelStore.getState().restoreSurfaces(threadRef, [ledger.id], ledger.id);
    await vi.waitFor(() => {
      expect(screen.container.contains(initialFrame)).toBe(true);
      expect(sectionOf().hidden).toBe(false);
      expect(frameDetached).toBe(false);
    });

    // Collapse the entire workspace -> exact same element stays mounted hidden.
    useRightPanelStore.getState().close(threadRef);
    await vi.waitFor(() => {
      expect(screen.container.contains(initialFrame)).toBe(true);
      expect(sectionOf().hidden).toBe(true);
      expect(frameDetached).toBe(false);
    });

    // Reopen the workspace -> exact same element returns visible.
    useRightPanelStore.getState().show(threadRef);
    await vi.waitFor(() => {
      expect(screen.container.contains(initialFrame)).toBe(true);
      expect(sectionOf().hidden).toBe(false);
      expect(frameDetached).toBe(false);
    });
    observer.disconnect();
  } finally {
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
  }
});

function ResponsiveAppHarness({ compactSheet = false }: { readonly compactSheet?: boolean }) {
  const state = useRightPanelStore((store) =>
    selectThreadRightPanelState(store.byThreadKey, threadRef),
  );
  const workspace = useMultiColumnWorkspace({
    embedded: false,
    poppedOut: false,
    compactSheet,
    threadRef,
    rightPanelState: state,
    previewSessions: {},
  });
  return (
    <div className="flex h-dvh w-screen overflow-hidden">
      <MultiColumnWorkspaceShell
        workspace={workspace}
        threadTitle="Main"
        activeSurfaceId={state.activeSurfaceId}
        rightPanelOpen={state.isOpen}
        previewSessions={{}}
        desktopByTabId={{}}
        terminalLabelsById={new Map()}
        addActions={{
          browserAvailable: false,
          terminalAvailable: false,
          diffAvailable: true,
          filesAvailable: false,
          pullRequestAvailable: false,
          pullRequestsAvailable: false,
          deviceAvailable: false,
          subagentsAvailable: false,
          sideChatAvailable: false,
          onAddBrowser: () => {},
          onAddBrowserInProfile: () => {},
          onAddTerminal: () => {},
          onAddDiff: () => {},
          onAddFiles: () => {},
          onAddPullRequest: () => {},
          onAddPullRequests: () => {},
          onAddDevice: () => {},
        }}
        onCloseSheet={() => useRightPanelStore.getState().close(threadRef)}
        onCloseSurface={(entry) => useRightPanelStore.getState().closeSurface(threadRef, entry.id)}
        onCloseSelectedSurfaces={(entries) =>
          useRightPanelStore.getState().closeSurfaces(
            threadRef,
            entries.map((entry) => entry.id),
          )
        }
        renderCardSurface={({ surface: cardSurface }) =>
          cardSurface.kind === "app" ? (
            <AppPanelSurfaces
              surfaces={[cardSurface]}
              activeSurfaceId={cardSurface.id}
              threadRef={threadRef}
              cardEmbedded
            />
          ) : (
            <div>Diff</div>
          )
        }
      >
        <div>Main</div>
      </MultiColumnWorkspaceShell>
    </div>
  );
}

// bottega: Preserve real App iframe documents and unsaved in-memory drafts across the 980px responsive breakpoint.
it("preserves a live App iframe document and in-memory draft across wide cards and narrow sheet transitions", async () => {
  const draftApp = surface("draft-app");
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    desktopWorkspaceLayout: "multi-column",
    topTabBarEnabled: false,
  });
  useRightPanelStore.setState({
    byThreadKey: {
      [`${threadRef.environmentId}:${threadRef.threadId}`]: {
        isOpen: true,
        activeSurfaceId: draftApp.id,
        surfaces: [draftApp, { id: "diff", kind: "diff" }],
      },
    },
    threadPanelVisibilityByThreadKey: {},
    terminalObservationsByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });

  try {
    await using screen = await render(<ResponsiveAppHarness compactSheet={false} />);
    const iframe = screen.container.querySelector<HTMLIFrameElement>(
      'iframe[data-testid="app-frame"]',
    )!;
    expect(iframe).not.toBeNull();

    // Wait for srcDoc document to finish loading and write an unsaved in-memory draft and window token.
    await vi.waitFor(() => {
      expect(iframe.contentDocument?.getElementById("draft")).not.toBeNull();
    });
    const draftWindow = iframe.contentWindow as Window & { __draftToken?: symbol };
    const initialToken = Symbol("responsive-draft");
    draftWindow.__draftToken = initialToken;
    const draftInput = iframe.contentDocument!.getElementById("draft") as HTMLInputElement;
    draftInput.value = "unsaved responsive draft";
    let reloadCount = 0;
    iframe.addEventListener("load", () => {
      reloadCount += 1;
    });

    let iframeDetached = false;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (node === iframe || (node instanceof Element && node.contains(iframe))) {
            iframeDetached = true;
          }
        }
      }
    });
    observer.observe(screen.container, { childList: true, subtree: true });

    // Cross into narrow sheet layout (<= 980px).
    await screen.rerender(<ResponsiveAppHarness compactSheet={true} />);
    expect(screen.container.querySelector('[data-multi-column-sheet-frame="open"]')).not.toBeNull();
    expect(iframeDetached).toBe(false);
    expect(reloadCount).toBe(0);
    expect((iframe.contentWindow as Window & { __draftToken?: symbol }).__draftToken).toBe(
      initialToken,
    );
    expect((iframe.contentDocument!.getElementById("draft") as HTMLInputElement).value).toBe(
      "unsaved responsive draft",
    );

    // Switch to Diff tab inside the narrow sheet, then close the sheet.
    useRightPanelStore.getState().activateSurface(threadRef, "diff");
    await vi.waitFor(() => {
      expect(iframe.closest("section")!.hidden).toBe(true);
    });
    useRightPanelStore.getState().close(threadRef);
    await vi.waitFor(() => {
      expect(
        screen.container.querySelector('[data-multi-column-sheet-frame="closed"]'),
      ).not.toBeNull();
    });
    expect(iframeDetached).toBe(false);
    expect(reloadCount).toBe(0);
    expect((iframe.contentWindow as Window & { __draftToken?: symbol }).__draftToken).toBe(
      initialToken,
    );

    // Reopen and widen back past 980px into Multi-column cards.
    useRightPanelStore.getState().show(threadRef);
    await screen.rerender(<ResponsiveAppHarness compactSheet={false} />);
    await vi.waitFor(() => {
      expect(
        screen.container.querySelector('[data-multi-column-sheet-frame="cards"]'),
      ).not.toBeNull();
      expect(iframe.closest("section")!.hidden).toBe(false);
    });
    expect(iframeDetached).toBe(false);
    expect(reloadCount).toBe(0);
    expect((iframe.contentWindow as Window & { __draftToken?: symbol }).__draftToken).toBe(
      initialToken,
    );
    expect((iframe.contentDocument!.getElementById("draft") as HTMLInputElement).value).toBe(
      "unsaved responsive draft",
    );
    observer.disconnect();
  } finally {
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
  }
});

// bottega: Keep Base's merged Multi-column header, live measured insets, empty-table host menu fallback, and iframe DOM identity stable across transitions.
it("merges Base's Multi-column header with measured insets, keeps host menu when no table is active, and never detaches the iframe", async () => {
  await page.viewport(1280, 800);
  const baseCardSurface = {
    ...surface(BOTTEGA_BASE_APP_ID),
    route: baseTableRoute("roadmap_tasks"),
  };
  mockState.resetBaseFrameProps();
  useAppPanelRoutes.setState({ routes: {} });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    desktopWorkspaceLayout: "multi-column",
    topTabBarEnabled: false,
  });
  useRightPanelStore.setState({
    byThreadKey: {
      [`${threadRef.environmentId}:${threadRef.threadId}`]: {
        isOpen: true,
        activeSurfaceId: baseCardSurface.id,
        surfaces: [baseCardSurface],
      },
    },
    threadPanelVisibilityByThreadKey: {},
    terminalObservationsByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });

  try {
    await using screen = await render(<ResponsiveAppHarness compactSheet={false} />);
    const iframe = screen.container.querySelector<HTMLIFrameElement>(
      'iframe[data-app-id="bottega.base"]',
    )!;
    expect(iframe).not.toBeNull();
    const card = iframe.closest<HTMLElement>("[data-multi-column-card]")!;
    expect(card.querySelector('[data-multi-column-merged-header="base"]')).not.toBeNull();
    expect(card.querySelector("[data-multi-column-drag-handle]")).not.toBeNull();
    // Before Base confirms a live table via sdk.ui.routeChanged (loading / error), keep host App menu visible.
    expect(card.querySelector("[data-app-tab-menu]")).not.toBeNull();
    expect(mockState.readBaseFrameProps()?.pin).toEqual({ canToggle: true, pinned: false });

    // Once Base confirms a live table route, host App menu hides and pin state follows the active table.
    const routeKey = appPanelRouteKey(scopedThreadKey(threadRef), baseCardSurface.id);
    useAppPanelRoutes.getState().report(routeKey, baseTableRoute("pinned_table"));
    await vi.waitFor(() => {
      expect(mockState.readBaseFrameProps()?.pin).toEqual({ canToggle: true, pinned: true });
      expect(card.querySelector("[data-app-tab-menu]")).toBeNull();
    });
    const twoColInsets = mockState.readBaseFrameProps()?.headerInsets;
    expect(twoColInsets?.height).toBe(38);
    expect(twoColInsets?.left ?? 0).toBeGreaterThanOrEqual(34);
    expect(twoColInsets?.right ?? 0).toBeGreaterThanOrEqual(56);
    expect(twoColInsets?.focused).toBe(false);
    expect(twoColInsets?.headerHovered).toBe(false);

    // Guest header hover from Base activates the unfocused merged host overlay without focusing the card.
    const mergedHeader = card.querySelector<HTMLElement>(
      '[data-multi-column-merged-header="base"]',
    )!;
    mockState.readBaseFrameProps()?.onHeaderHoverChange?.(true);
    await vi.waitFor(() => {
      expect(mergedHeader.getAttribute("data-multi-column-header-hovered")).toBe("true");
    });

    // Window blur caused by focus transferring into the Base iframe itself must not clear guest hover,
    // whereas a true window blur (document loses focus) clears it cleanly.
    const hasFocusSpy = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const activeElementSpy = vi.spyOn(document, "activeElement", "get").mockReturnValue(iframe);
    try {
      await act(async () => {
        window.dispatchEvent(new Event("blur"));
      });
      expect(mergedHeader.getAttribute("data-multi-column-header-hovered")).toBe("true");
      hasFocusSpy.mockReturnValue(false);
      await act(async () => {
        window.dispatchEvent(new Event("blur"));
      });
      expect(mergedHeader.getAttribute("data-multi-column-header-hovered")).toBeNull();
    } finally {
      activeElementSpy.mockRestore();
      hasFocusSpy.mockRestore();
    }

    mockState.readBaseFrameProps()?.onHeaderHoverChange?.(true);
    await vi.waitFor(() => {
      expect(mergedHeader.getAttribute("data-multi-column-header-hovered")).toBe("true");
    });
    mockState.readBaseFrameProps()?.onHeaderHoverChange?.(false);
    await vi.waitFor(() => {
      expect(mergedHeader.getAttribute("data-multi-column-header-hovered")).toBeNull();
    });

    // Host overlay hover forwards headerHovered: true to Base so its merged table bar activates too.
    await userEvent.hover(card.querySelector<HTMLButtonElement>("[data-multi-column-close-card]")!);
    await vi.waitFor(() => {
      expect(mockState.readBaseFrameProps()?.headerInsets?.headerHovered).toBe(true);
    });
    await userEvent.unhover(
      card.querySelector<HTMLButtonElement>("[data-multi-column-close-card]")!,
    );
    await vi.waitFor(() => {
      expect(mockState.readBaseFrameProps()?.headerInsets?.headerHovered).toBe(false);
    });

    // Clearing the table route (empty DB / last table deleted) restores the host App menu with a real Close item.
    useAppPanelRoutes.getState().report(routeKey, "");
    await vi.waitFor(() => {
      expect(card.querySelector("[data-app-tab-menu]")).not.toBeNull();
    });
    await userEvent.click(screen.getByRole("button", { name: "App options for bottega.base" }));
    await expect.element(page.getByRole("menuitem", { name: "Close" })).toBeVisible();
    await userEvent.keyboard("{Escape}");

    // At narrow card width (< 280px), Base without a table folds App options into the single card overflow menu.
    await page.viewport(520, 800);
    await vi.waitFor(() => {
      expect(card.getAttribute("data-multi-column-header-stage")).toBe("narrow");
      expect(card.querySelector("[data-multi-column-card-more]")).not.toBeNull();
      expect(card.querySelector("[data-app-tab-menu]")).toBeNull();
    });
    await userEvent.click(card.querySelector<HTMLButtonElement>("[data-multi-column-card-more]")!);
    await expect.element(page.getByRole("menuitem", { name: "Open in new window" })).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: "Close" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await page.viewport(1280, 800);
    await vi.waitFor(() => {
      expect(card.getAttribute("data-multi-column-header-stage")).toBe("full");
    });

    useAppPanelRoutes.getState().report(routeKey, baseTableRoute("pinned_table"));
    await vi.waitFor(() => {
      expect(card.querySelector("[data-app-tab-menu]")).toBeNull();
    });

    let iframeDetached = false;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (node === iframe || (node instanceof Element && node.contains(iframe))) {
            iframeDetached = true;
          }
        }
      }
    });
    observer.observe(screen.container, { childList: true, subtree: true });

    // Opening a 3rd column keeps the unified `[⤒] [⤢]` right inset stable without detaching the iframe.
    useRightPanelStore.getState().open(threadRef, "diff");
    await vi.waitFor(() => {
      expect(card.querySelector("[data-multi-column-maximize-card]")).not.toBeNull();
      expect(card.querySelector("[data-multi-column-card-more]")).toBeNull();
      expect(mockState.readBaseFrameProps()?.headerInsets?.right).toBe(twoColInsets?.right);
    });
    expect(iframeDetached).toBe(false);

    // Crossing into narrow sheet mode restores the sheet App menu and zeroes merged insets without detaching the iframe.
    useRightPanelStore.getState().activateSurface(threadRef, baseCardSurface.id);
    await screen.rerender(<ResponsiveAppHarness compactSheet />);
    await vi.waitFor(() => {
      expect(card.querySelector('[data-multi-column-merged-header="base"]')).toBeNull();
      expect(card.querySelector("[data-app-tab-menu]")).not.toBeNull();
      expect(mockState.readBaseFrameProps()?.headerInsets).toEqual({ left: 0, right: 0 });
      // Keep onCloseCard provided across compact/wide transitions so retained Base frames preserve closeCard capability.
      expect(mockState.readBaseFrameProps()?.onCloseCard).toBeDefined();
    });
    expect(iframeDetached).toBe(false);
    observer.disconnect();
  } finally {
    useAppPanelRoutes.setState({ routes: {} });
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
  }
});

it("retains Base closeCard capability when opened first in compact sheet and widened into a merged card", async () => {
  await page.viewport(1280, 800);
  const baseCardSurface = {
    ...surface(BOTTEGA_BASE_APP_ID),
    route: baseTableRoute("roadmap_tasks"),
  };
  mockState.resetBaseFrameProps();
  useAppPanelRoutes.setState({ routes: {} });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    desktopWorkspaceLayout: "multi-column",
    topTabBarEnabled: false,
  });
  useRightPanelStore.setState({
    byThreadKey: {
      [`${threadRef.environmentId}:${threadRef.threadId}`]: {
        isOpen: true,
        activeSurfaceId: baseCardSurface.id,
        surfaces: [baseCardSurface],
      },
    },
    threadPanelVisibilityByThreadKey: {},
    terminalObservationsByThreadKey: {},
    userActionRevisionByThreadKey: {},
    closeRevisionByThreadKey: {},
  });

  try {
    await using screen = await render(<ResponsiveAppHarness compactSheet />);
    const iframe = screen.container.querySelector<HTMLIFrameElement>(
      'iframe[data-app-id="bottega.base"]',
    )!;
    expect(iframe).not.toBeNull();
    // Negotiated at mount even when starting in compact sheet mode.
    expect(mockState.readBaseFrameProps()?.onCloseCard).toBeDefined();
    expect(mockState.readBaseFrameProps()?.headerInsets).toEqual({ left: 0, right: 0 });

    // Widening activates merged header insets without detaching the iframe, and invoking onCloseCard closes the card.
    await screen.rerender(<ResponsiveAppHarness compactSheet={false} />);
    await vi.waitFor(() => {
      expect(mockState.readBaseFrameProps()?.headerInsets?.right ?? 0).toBeGreaterThan(0);
    });
    expect(screen.container.contains(iframe)).toBe(true);
    await mockState.readBaseFrameProps()?.onCloseCard?.();
    await vi.waitFor(() => {
      expect(
        selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, threadRef).surfaces,
      ).toHaveLength(0);
    });

    // Reopening Base without a confirmed live table route exposes Close in the real fallback App menu.
    useRightPanelStore.getState().openApp(threadRef, {
      projectId: ProjectId.make("project-1"),
      appId: BOTTEGA_BASE_APP_ID,
      name: BOTTEGA_BASE_APP_ID,
    });
    await vi.waitFor(() => {
      expect(
        screen.container.querySelector(
          '[data-multi-column-merged-header="base"] [data-app-tab-menu]',
        ),
      ).not.toBeNull();
    });
    await userEvent.click(screen.getByRole("button", { name: "App options for bottega.base" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Close" }));
    await vi.waitFor(() => {
      expect(
        selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, threadRef).surfaces,
      ).toHaveLength(0);
    });
  } finally {
    useAppPanelRoutes.setState({ routes: {} });
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
  }
});

it("routes Base project files to the thread panel when sharing the project root and to BaseFilePane for a different worktree checkout", async () => {
  const baseCardSurface = surface(BOTTEGA_BASE_APP_ID);
  mockState.resetBaseFrameProps();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    desktopWorkspaceLayout: "multi-column",
    topTabBarEnabled: false,
  });

  function ProjectFilePanelHarness() {
    const state = useRightPanelStore((store) =>
      selectThreadRightPanelState(store.byThreadKey, threadRef),
    );
    const workspace = useMultiColumnWorkspace({
      embedded: false,
      poppedOut: false,
      compactSheet: false,
      threadRef,
      rightPanelState: state,
      previewSessions: {},
    });
    return (
      <MultiColumnWorkspaceShell
        workspace={workspace}
        threadTitle="Main"
        activeSurfaceId={state.activeSurfaceId}
        rightPanelOpen={state.isOpen}
        previewSessions={{}}
        desktopByTabId={{}}
        terminalLabelsById={new Map()}
        addActions={{
          browserAvailable: false,
          terminalAvailable: false,
          diffAvailable: false,
          filesAvailable: true,
          pullRequestAvailable: false,
          pullRequestsAvailable: false,
          deviceAvailable: false,
          subagentsAvailable: false,
          sideChatAvailable: false,
          onAddBrowser: () => {},
          onAddBrowserInProfile: () => {},
          onAddTerminal: () => {},
          onAddDiff: () => {},
          onAddFiles: () => {},
          onAddPullRequest: () => {},
          onAddPullRequests: () => {},
          onAddDevice: () => {},
        }}
        onCloseSheet={() => useRightPanelStore.getState().close(threadRef)}
        onCloseSurface={(entry) => useRightPanelStore.getState().closeSurface(threadRef, entry.id)}
        onCloseSelectedSurfaces={(entries) =>
          useRightPanelStore.getState().closeSurfaces(
            threadRef,
            entries.map((entry) => entry.id),
          )
        }
        onReorderSurfaces={(orderedIds) =>
          useRightPanelStore.getState().reorderSurfaces(threadRef, orderedIds)
        }
        renderCardSurface={({ surface: cardSurface }) =>
          cardSurface.kind === "app" ? (
            <AppPanelSurfaces
              surfaces={[cardSurface]}
              activeSurfaceId={cardSurface.id}
              threadRef={threadRef}
              cardEmbedded
            />
          ) : cardSurface.kind === "file" ? (
            <div data-testid="right-panel-file-card">{cardSurface.relativePath}</div>
          ) : null
        }
      >
        <div>Main</div>
      </MultiColumnWorkspaceShell>
    );
  }

  const resetPanel = () =>
    useRightPanelStore.setState({
      byThreadKey: {
        [`${threadRef.environmentId}:${threadRef.threadId}`]: {
          isOpen: true,
          activeSurfaceId: baseCardSurface.id,
          surfaces: [baseCardSurface],
        },
      },
      threadPanelVisibilityByThreadKey: {},
      terminalObservationsByThreadKey: {},
      userActionRevisionByThreadKey: {},
      closeRevisionByThreadKey: {},
    });

  try {
    // 1. Same-project thread sharing the project root opens a real right-panel file card.
    mockState.threadWorkspace = {
      projectId: ProjectId.make("project-1"),
      worktreePath: null,
    };
    resetPanel();
    await using sameRootScreen = await render(<ProjectFilePanelHarness />);
    await userEvent.click(sameRootScreen.getByRole("button", { name: "Open project file" }));
    await expect
      .element(sameRootScreen.getByTestId("right-panel-file-card"))
      .toHaveTextContent(".agents/skills/find-clean-domain/SKILL.md");
    expect(sameRootScreen.container.querySelector("[data-base-file-pane]")).toBeNull();

    // 2. Same-project thread on a separate worktree opens the companion BaseFilePane against project root.
    mockState.threadWorkspace = {
      projectId: ProjectId.make("project-1"),
      worktreePath: "/workspace/project-1-worktree",
    };
    resetPanel();
    await using worktreeScreen = await render(<ProjectFilePanelHarness />);
    await userEvent.click(worktreeScreen.getByRole("button", { name: "Open project file" }));
    await expect
      .element(worktreeScreen.getByTestId("panel-companion-file-preview"))
      .toHaveAttribute("data-cwd", "/workspace/project-1");
    await expect
      .element(worktreeScreen.getByTestId("panel-companion-file-preview"))
      .toHaveAttribute("data-relative-path", ".agents/skills/find-clean-domain/SKILL.md");
    expect(
      worktreeScreen.container.querySelector('[data-testid="right-panel-file-card"]'),
    ).toBeNull();
  } finally {
    mockState.threadWorkspace = null;
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
  }
});
