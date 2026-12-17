/**
 * [INPUT]: MultiColumnWorkspaceShell, MultiColumnHeaderAddTrigger, real useRightPanelStore, and vitest browser userEvent.
 * [OUTPUT]: Zero-mock browser tests covering + Add quotas, restore quota enforcement, container child selection persistence, focus boundaries, collapse restore, and close transitions.
 * [POS]: Browser coverage for apps/web/src/bottega/panel/MultiColumnWorkspaceShell.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  EnvironmentId,
  ThreadId,
  TurnItemId,
  type PreviewSessionSnapshot,
} from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { useRef } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { render } from "../../../test/render";

import {
  MULTI_COLUMN_CHAT_COLUMN_CLASS,
  MultiColumnHeaderAddTrigger,
  MultiColumnWorkspaceShell,
  useMultiColumnWorkspace,
  type MultiColumnAddActionProps,
} from "./MultiColumnWorkspaceShell";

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

function TestMultiColumnHarness({
  previewSessions,
  compactSheet = false,
}: {
  readonly previewSessions: Readonly<Record<string, PreviewSessionSnapshot>>;
  readonly compactSheet?: boolean;
}) {
  const rightPanelState = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, THREAD_REF),
  );
  const workspace = useMultiColumnWorkspace({
    embedded: false,
    poppedOut: false,
    compactSheet,
    threadRef: THREAD_REF,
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
      useRightPanelStore.getState().openBrowser(THREAD_REF, `web-${nextBrowserCountRef.current}`);
    },
    onAddBrowserInProfile: () => {},
    onAddTerminal: () => useRightPanelStore.getState().openTerminal(THREAD_REF, "term-1"),
    onAddDiff: () => useRightPanelStore.getState().open(THREAD_REF, "diff"),
    onAddFiles: () => useRightPanelStore.getState().open(THREAD_REF, "files"),
    onAddPullRequest: () => {},
    onAddPullRequests: () => {},
    onAddDevice: () => useRightPanelStore.getState().open(THREAD_REF, "device"),
    onAddSideChat: () => {
      nextChatCountRef.current += 1;
      useRightPanelStore
        .getState()
        .openThread(THREAD_REF, ThreadId.make(`side-chat-${nextChatCountRef.current}`));
    },
  };

  return (
    <div className="flex h-dvh w-screen overflow-hidden">
      <MultiColumnWorkspaceShell
        workspace={workspace}
        mainThreadTitle="Build multi-column layout"
        activeSurfaceId={rightPanelState.activeSurfaceId}
        rightPanelOpen={rightPanelState.isOpen}
        previewSessions={previewSessions}
        desktopByTabId={{}}
        terminalLabelsById={new Map()}
        addActions={addActions}
        onCloseSheet={() => useRightPanelStore.getState().close(THREAD_REF)}
        onCloseSurface={(surface: RightPanelSurface) =>
          useRightPanelStore.getState().closeSurface(THREAD_REF, surface.id)
        }
        onCloseSelectedSurfaces={(surfaces) =>
          useRightPanelStore.getState().closeSurfaces(
            THREAD_REF,
            surfaces.map((surface) => surface.id),
          )
        }
        onReorderSurfaces={(orderedIds) =>
          useRightPanelStore.getState().reorderSurfaces(THREAD_REF, orderedIds)
        }
        renderCardSurface={({ surface }) => (
          <div data-rendered-surface={surface.id} className="p-3 text-sm">
            Surface: {surface.id}
          </div>
        )}
      >
        <div className={`flex flex-1 flex-col ${MULTI_COLUMN_CHAT_COLUMN_CLASS}`}>
          <header className="flex h-10 items-center justify-between border-b px-3">
            <span>Main chat</span>
            {!workspace.shelfActive ? (
              <MultiColumnHeaderAddTrigger
                workspace={workspace}
                previewSessions={previewSessions}
                addActions={addActions}
              />
            ) : null}
          </header>
          <div className="flex-1 p-3">Main conversation body</div>
        </div>
      </MultiColumnWorkspaceShell>
    </div>
  );
}

describe("MultiColumnWorkspaceShell", () => {
  it("enforces quotas across add and restore, preserves container child selection across focus, exposes panel focus boundaries, and restores after collapse", async () => {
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
    await userEvent.click(screen.getByRole("menuitem", { name: "Chat" }));

    // Top shelf appears, card header has drag handle + workspace/preview boundaries.
    await expect.element(screen.getByText("Surface: thread:side-chat-1")).toBeVisible();
    expect(document.querySelector("[data-multi-column-top-shelf]")).not.toBeNull();
    const chatCard = document.querySelector('[data-multi-column-card="thread:side-chat-1"]');
    expect(chatCard?.getAttribute("data-workspace-area")).toBe("panel");
    expect(chatCard?.getAttribute("data-preview-panel-mode")).toBe("inline");
    expect(
      document.querySelector('[data-multi-column-drag-handle="thread:side-chat-1"]'),
    ).not.toBeNull();

    // Add 2 browsers -> Browser hits 2/2 while Chat stays enabled.
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Browser/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Browser/ }));
    await expect.element(screen.getByText("Surface: browser:web-2")).toBeVisible();

    // Minimize web-1, refill the slot with web-3 -> restoring web-1 must be blocked at 2/2.
    const minimizeWeb1 = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-card="browser:web-1"] button[aria-label^="Minimize"]',
    );
    await userEvent.click(minimizeWeb1!);
    await vi.waitFor(() => {
      const chip = document.querySelector('[data-multi-column-minimized-chip="browser:web-1"]');
      expect(chip?.textContent).toContain("getbottega.app");
    });

    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Browser/ }));
    await expect.element(screen.getByText("Surface: browser:web-3")).toBeVisible();

    const blockedRestoreWeb1 = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-minimized-chip="browser:web-1"] button[aria-label^="Restore"]',
    );
    expect(blockedRestoreWeb1?.disabled).toBe(true);
    expect(document.querySelectorAll('[data-multi-column-card^="browser:"]').length).toBe(2);

    // Close web-3 -> web-1 chip re-enables and restores cleanly.
    const closeWeb3 = document.querySelector<HTMLButtonElement>(
      '[data-multi-column-card="browser:web-3"] button[aria-label^="Close"]',
    );
    await userEvent.click(closeWeb3!);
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

    // Collapsing the workspace exposes a visible Restore control in the header and keeps quota counts.
    useRightPanelStore.getState().close(THREAD_REF);
    await vi.waitFor(() => {
      expect(document.querySelector("[data-multi-column-top-shelf]")).toBeNull();
      expect(document.querySelector("[data-multi-column-restore-workspace]")).not.toBeNull();
    });
    await userEvent.click(screen.getByRole("button", { name: "Add card" }));
    await expect
      .element(screen.getByRole("menuitem", { name: /Browser/ }))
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
});
