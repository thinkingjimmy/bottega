/**
 * [INPUT]: AppPanelSurfaces with two App surfaces and a changing active surface.
 * [OUTPUT]: Checks that an inactive App surface stays mounted so its frame keeps the user's draft.
 * [POS]: Browser coverage for the panel mount retention that draft survival depends on.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { AppPanelSurfaces } from "./AppPage";
import { appSurface } from "./appFixtures.ts";
import {
  MultiColumnWorkspaceShell,
  useMultiColumnDeck,
} from "~/bottega/panel/MultiColumnWorkspaceShell";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";

vi.mock("./AppFrame", () => ({
  AppFrame: ({ app }: { app: { appId: string } }) => (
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

// bottega: Keep App iframes mounted across Multi-column minimize, collapse, and restore so drafts survive.
it("keeps App frames mounted with the same DOM element through Multi-column minimize, collapse, and restore", async () => {
  const ledger = surface("ledger");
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

  function MultiColumnAppHarness() {
    const state = useRightPanelStore((store) =>
      selectThreadRightPanelState(store.byThreadKey, threadRef),
    );
    const deck = useMultiColumnDeck({
      enabled: true,
      threadRef,
      rightPanelOpen: state.isOpen,
      surfaces: state.surfaces,
      minimizedSurfaceIds: state.minimizedSurfaceIds ?? [],
      activeSurfaceId: state.activeSurfaceId,
      previewSessions: {},
    });
    return (
      <MultiColumnWorkspaceShell
        threadRef={threadRef}
        mainThreadTitle="Main"
        surfaces={state.surfaces}
        activeSurfaceId={state.activeSurfaceId}
        deck={deck}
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
        mainColumn={<div>Main</div>}
      />
    );
  }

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
});
