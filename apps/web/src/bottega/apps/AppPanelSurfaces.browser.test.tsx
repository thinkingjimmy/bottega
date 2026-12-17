/**
 * [INPUT]: AppPanelSurfaces with two App surfaces and a changing active surface.
 * [OUTPUT]: Checks that an inactive App surface stays mounted so its frame keeps the user's draft.
 * [POS]: Browser coverage for the panel mount retention that draft survival depends on.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { AppPanelSurfaces } from "./AppPage";
import { appSurface } from "./appFixtures.ts";
import {
  MultiColumnWorkspaceShell,
  useMultiColumnWorkspace,
} from "~/bottega/panel/MultiColumnWorkspaceShell";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";

const DRAFT_IFRAME_SRCDOC = "<!doctype html><html><body><input id='draft' /></body></html>";

vi.mock("./AppFrame", () => ({
  AppFrame: ({ app }: { app: { appId: string } }) =>
    app.appId === "draft-app" ? (
      <iframe
        data-testid="app-frame"
        data-app-id={app.appId}
        title="Draft app"
        sandbox="allow-same-origin"
        srcDoc={DRAFT_IFRAME_SRCDOC}
      />
    ) : (
      <div data-testid="app-frame" data-app-id={app.appId} />
    ),
}));
vi.mock("./AppProblem", () => ({
  AppProblemIndicator: () => null,
  AppPanelTabProblem: () => null,
  appReloadKey: () => "reload-key",
}));
vi.mock("./appNavigation", async () => {
  const { appDetailFixture } = await import("./appFixtures.ts");
  return {
    AppMenu: () => null,
    AppPanelTabMenu: () => null,
    AppPanelTabExtras: ({ children }: { children: unknown }) => children,
    useAppDetail: (app: { appId: string }) => ({
      target: null,
      detail: { data: appDetailFixture(app) },
    }),
  };
});
vi.mock("./appRpc", () => ({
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
        mainThreadTitle="Main"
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

  function ResponsiveAppHarness({ compactSheet }: { readonly compactSheet: boolean }) {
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
          mainThreadTitle="Main"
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
          onCloseSurface={(entry) =>
            useRightPanelStore.getState().closeSurface(threadRef, entry.id)
          }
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
