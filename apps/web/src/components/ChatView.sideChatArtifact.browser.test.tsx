/**
 * [INPUT]: Side chats with saved artifacts and grouped conversations in a multi-column workspace.
 * [OUTPUT]: Checks artifact cards and links, shelf state across window sizes, ownership and thread details.
 * [POS]: Browser coverage for embedded conversations in ChatView.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import {
  OpenArtifactId,
  OpenArtifactLibraryError,
  type OpenArtifactSetToolbarInput,
} from "@t3tools/contracts/bottega";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import type { PreviewOpenInput, PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
// bottega: Check the actual Markdown copied from a chat selection.
import { serializeRenderedMarkdownFragment } from "@t3tools/shared/markdownClipboard";
import { formatThreadLink } from "@t3tools/shared/threadLinks";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import { useClosedViewStore } from "~/closedViewStore";
// bottega: Exercise the same focus controller as the application entry point.
import { startWorkspaceFocus } from "~/lib/workspaceFocus";
// bottega: A reload starts with the saved layout and a fresh shell.
import { setMultiColumnGroupLayout } from "~/bottega/panel/multiColumnGroupWorkspace.logic";
import { MultiColumnArtifactCardContext } from "~/bottega/artifacts/artifactCardContext";
import { useMultiColumnArtifactToolbarSync } from "~/bottega/artifacts/artifactWebviewBridge";
// Load the lazy route before the test starts so its first transform cannot delay the render.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import "~/index.css";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { usePrimaryEnvironmentId } from "~/state/environments";
import {
  ENVIRONMENT_ID,
  answerRpc,
  assistantItem,
  installFakeEnvironment,
  publishThreadFixtures,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

vi.mock(import("~/env"), async (original) => ({ ...(await original()), isElectron: true }));

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

function createSideChatArtifactFixture(prefix: string) {
  const parent = threadWithHistory(`${prefix}-parent`, 1);
  const side = threadWithHistory(`${prefix}-side-chat`, 1);
  const run = side.runs[0]!;
  const artifact = {
    id: TurnItemId.make(`${prefix}-checkout-design-item`),
    threadId: side.id,
    runId: run.id,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: side.items.length,
    status: "completed",
    title: "Checkout design",
    startedAt: run.requestedAt,
    completedAt: run.completedAt,
    updatedAt: run.requestedAt,
    type: "system_notice",
    message: "Created a design.",
    openArtifactId: `art_${prefix}checkout`,
    openArtifactType: "design",
  } satisfies OrchestrationV2TurnItem;
  const preview = {
    threadId: parent.id,
    tabId: `${prefix}-checkout-preview`,
    runtime: "server",
    artifactThreadId: side.id,
    artifactItemId: artifact.id,
    navStatus: {
      _tag: "Success",
      url: `https://example.com/artifacts/${prefix}-checkout`,
      title: "",
    },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-03-17T19:12:28.000Z",
  } satisfies PreviewSessionSnapshot;
  return { parent, side, artifact, preview };
}

function resetPanelAndSettings(overrides: Partial<ClientSettings> = {}) {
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
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  });
}

it("shows current titles for a side chat card and an inherited link in the parent panel", async () => {
  await page.viewport(1400, 900);
  const { parent, side, artifact, preview } = createSideChatArtifactFixture("default");

  // bottega: A fork can also display a notice owned by a different conversation.
  const {
    side: original,
    artifact: inherited,
    preview: originalPreview,
  } = createSideChatArtifactFixture("original");
  const reply = assistantItem(
    parent.id,
    parent.runs[0]!.id,
    "inherited-reply",
    inherited.ordinal + 1,
    `[View original](open-artifact://artifact/${inherited.openArtifactId})`,
  );
  using _environment = installFakeEnvironment([
    { ...original, items: [...original.items, inherited] },
    { ...parent, items: [...parent.items, inherited, reply] },
    { ...side, sideChatOf: parent.id, items: [...side.items, artifact] },
  ]);
  // bottega: A rename in the editor supersedes the title stored in chat.
  preview.navStatus.title = "Updated checkout";
  originalPreview.threadId = original.id;
  originalPreview.navStatus.url = `http://127.0.0.1:41234/a/${inherited.openArtifactId}`;
  originalPreview.navStatus.title = "Renamed original";
  const openPreview = vi.fn((input: PreviewOpenInput) =>
    Effect.succeed(input.artifactItemId === inherited.id ? originalPreview : preview),
  );
  using _openPreview = answerRpc(WS_METHODS.previewOpen, openPreview);
  resetPanelAndSettings();

  const parentRef = scopeThreadRef(ENVIRONMENT_ID, parent.id);
  useRightPanelStore.getState().openThread(parentRef, side.id);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${parent.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });

  const card = screen.getByTestId("side-thread-pane").getByRole("button", {
    name: `Open artifact ${artifact.title}`,
    exact: true,
  });
  await expect.element(card).toBeVisible();
  await userEvent.click(card);

  const previewTab = screen.getByRole("button", { name: preview.navStatus.title, exact: true });
  await expect.element(previewTab).toHaveAttribute("aria-pressed", "true");
  expect(openPreview).toHaveBeenCalledExactlyOnceWith({
    threadId: parent.id,
    artifactThreadId: side.id,
    artifactItemId: artifact.id,
    // bottega: A side chat open also updates the phone's most recent desktop visit.
    fromDesktop: true,
    runtime: "server",
  });

  // bottega: The regular panel gets the live title from the original thread's session.
  await userEvent.click(screen.getByRole("link", { name: "View original" }));
  await expect
    .element(screen.getByRole("button", { name: "Renamed original", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
});

// bottega: Verify Labs Multi-column layout keeps Side Chat and side-chat Artifact side by side and resolves side-chat artifact metadata on minimize.
it("keeps side chat and opened artifact side by side in Multi-column layout and resolves side-chat metadata when minimized", async () => {
  await page.viewport(1440, 900);
  const { parent, side, artifact, preview } = createSideChatArtifactFixture("multi");
  const reply = assistantItem(
    side.id,
    side.runs[0]!.id,
    "checkout-reply",
    artifact.ordinal + 1,
    `Use the [earlier design](http://127.0.0.1:41234/a/${artifact.openArtifactId}) or [the same design](open-artifact://artifact/${artifact.openArtifactId}).`,
  );

  using _environment = installFakeEnvironment([
    parent,
    { ...side, sideChatOf: parent.id, items: [...side.items, artifact, reply] },
  ]);
  const openPreview = vi.fn((_input: PreviewOpenInput) => Effect.succeed(preview));
  using _openPreview = answerRpc(WS_METHODS.previewOpen, openPreview);
  resetPanelAndSettings({
    browserLinkTarget: "system",
    desktopWorkspaceLayout: "multi-column",
    topTabBarEnabled: false,
  });

  const parentRef = scopeThreadRef(ENVIRONMENT_ID, parent.id);
  useRightPanelStore.getState().openThread(parentRef, side.id);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${parent.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });

  const pane = screen.getByTestId("side-thread-pane");
  const link = pane.getByText("earlier design", { exact: true });
  await expect.element(link).toBeVisible();
  // bottega: A side chat can stay on the canvas on its own.
  const hideMain = screen.getByRole("button", { name: "Hide conversation" });
  await expect.element(hideMain).toBeVisible();
  expect(serializeRenderedMarkdownFragment(link.element().parentElement!)).toContain(
    `[earlier design](open-artifact://artifact/${artifact.openArtifactId})`,
  );
  await userEvent.click(link);

  const artifactCardSelector = `[data-multi-column-card="browser:${preview.tabId}"]`;
  await vi.waitFor(() => {
    expect(document.querySelector(`[data-multi-column-card="thread:${side.id}"]`)).not.toBeNull();
    const artifactCard = document.querySelector(artifactCardSelector);
    expect(artifactCard).not.toBeNull();
    // Title resolves from the side chat's turn item even though preview navStatus.title is blank.
    expect(artifactCard?.getAttribute("aria-label")).toBe(`Artifact / ${artifact.title}`);
  });

  const stable = pane.getByRole("link", { name: "the same design" });
  await expect
    .element(stable)
    .toHaveAttribute("href", `open-artifact://artifact/${artifact.openArtifactId}`);
  await userEvent.click(stable);
  await vi.waitFor(() => expect(openPreview).toHaveBeenCalledTimes(2));
  for (const [input] of openPreview.mock.calls) {
    expect(input).toMatchObject({
      threadId: parent.id,
      artifactThreadId: side.id,
      artifactItemId: artifact.id,
    });
    expect(input.url).toBeUndefined();
  }
  expect(document.querySelectorAll(artifactCardSelector)).toHaveLength(1);
  // Thread details toggle lives inside the main thread card header, not in the top shelf.
  const topShelf = document.querySelector<HTMLElement>("[data-multi-column-top-shelf]");
  const chatHeader = document.querySelector<HTMLElement>("[data-chat-column] [data-chat-header]");
  const chatColumn = document.querySelector<HTMLElement>("[data-chat-column]");
  const sidebarInset = document.querySelector<HTMLElement>('[data-slot="sidebar-inset"]');
  expect(topShelf).not.toBeNull();
  expect(chatHeader).not.toBeNull();
  expect(chatColumn).not.toBeNull();
  expect(sidebarInset).not.toBeNull();
  expect(topShelf!.querySelector("[data-thread-panel-toggle]")).toBeNull();

  const threadDetailsButton = chatHeader!.querySelector<HTMLButtonElement>(
    '[data-thread-panel-toggle] button[aria-label="Toggle thread details panel"]',
  );
  expect(threadDetailsButton).not.toBeNull();
  const headerRect = chatHeader!.getBoundingClientRect();
  const detailsButtonRect = threadDetailsButton!.getBoundingClientRect();
  expect(detailsButtonRect.top).toBeGreaterThanOrEqual(headerRect.top);
  expect(detailsButtonRect.bottom).toBeLessThanOrEqual(headerRect.bottom);

  // Active multi-column unwraps the outer SidebarInset card and places cards flush under the shelf and beside the sidebar.
  const insetStyle = getComputedStyle(sidebarInset!);
  expect(insetStyle.borderTopWidth).toBe("0px");
  expect(insetStyle.borderRadius).toBe("0px");
  expect(insetStyle.marginTop).toBe("0px");
  expect(insetStyle.marginLeft).toBe("0px");
  const shelfRect = topShelf!.getBoundingClientRect();
  const chatColumnRect = chatColumn!.getBoundingClientRect();
  const insetRect = sidebarInset!.getBoundingClientRect();
  expect(Math.abs(chatColumnRect.top - shelfRect.bottom)).toBeLessThanOrEqual(1);
  expect(Math.abs(chatColumnRect.left - insetRect.left)).toBeLessThanOrEqual(1);

  // bottega: The pointer and focus are in the side chat. Other cards still show their `[⤒] [⤢]` controls.
  const mainZoom = chatHeader!.querySelector("[data-multi-column-maximize-card]");
  expect(mainZoom?.checkVisibility({ opacityProperty: true })).toBe(true);
  expect(hideMain.element().checkVisibility({ opacityProperty: true })).toBe(true);

  await userEvent.click(threadDetailsButton!);
  await vi.waitFor(() => {
    expect(document.querySelector("[data-thread-details-card]")).not.toBeNull();
  });
  await userEvent.click(threadDetailsButton!);

  // Side chat card puts Add to chat right after its title, hides Delete, and omits any nested rounded border on its embedded chat column.
  const sideCardHeader = document.querySelector<HTMLElement>(
    `[data-multi-column-card-header="thread:${side.id}"]`,
  );
  const sideCardTitle = document.querySelector<HTMLElement>(
    `[data-multi-column-card-title="thread:${side.id}"]`,
  );
  const sideCard = document.querySelector<HTMLElement>(
    `[data-multi-column-card="thread:${side.id}"]`,
  );
  const embeddedChatColumn = sideCard?.querySelector<HTMLElement>("[data-chat-column]");
  expect(sideCardHeader).not.toBeNull();
  // bottega: Only full group members have their own details control.
  expect(sideCardHeader!.querySelector("[data-thread-panel-toggle]")).toBeNull();
  expect(sideCardTitle).not.toBeNull();
  const addToChatButton = Array.from(sideCardHeader!.querySelectorAll("button")).find((button) =>
    button.textContent?.includes("Add to chat"),
  );
  expect(addToChatButton).not.toBeUndefined();
  expect(
    Math.abs(
      addToChatButton!.getBoundingClientRect().left - sideCardTitle!.getBoundingClientRect().right,
    ),
  ).toBeLessThanOrEqual(12);
  expect(sideCard?.querySelector('button[aria-label="Delete side chat"]')).toBeNull();
  expect(embeddedChatColumn).not.toBeNull();
  expect(getComputedStyle(embeddedChatColumn!).borderTopWidth).toBe("0px");
  expect(getComputedStyle(embeddedChatColumn!).borderRadius).toBe("0px");

  // bottega: Hiding the main conversation leaves both tools visible and independently usable.
  const restoreMain = screen.getByRole("button", { name: `Restore ${parent.title}` });
  await expect.element(restoreMain).not.toBeInTheDocument();
  await userEvent.click(hideMain);
  await expect.element(restoreMain).toBeVisible();
  await expect.element(link).toBeVisible();
  expect(chatColumn!.hidden).toBe(true);
  expect(document.querySelector(artifactCardSelector)).not.toBeNull();

  // Without preview availability or server control (e.g. read-only/unavailable client), Open Artifact keeps its separate host header instead of overlaying unpadded content.
  const artifactCard = document.querySelector<HTMLElement>(artifactCardSelector);
  expect(artifactCard).not.toBeNull();
  expect(artifactCard!.querySelector('[data-multi-column-merged-header="artifact"]')).toBeNull();
  expect(artifactCard!.querySelector("[data-multi-column-drag-handle]")).not.toBeNull();
  expect(artifactCard!.querySelector("[data-multi-column-card-title]")).not.toBeNull();

  // bottega: One click sends the artifact to the shelf without bringing the main chat back.
  const artifactZoomBtn = artifactCard!.querySelector("[data-multi-column-maximize-card]");
  const artifactHideBtn = screen.getByRole("button", { name: /Hide Artifact/ });
  expect(artifactZoomBtn?.checkVisibility({ opacityProperty: true })).toBe(true);
  expect(artifactHideBtn.element().checkVisibility({ opacityProperty: true })).toBe(true);
  await userEvent.click(artifactHideBtn);

  // Sole remaining card (side chat) is natural full width: NOT maximized, no bogus "Return to 1 column", drag handle hidden.
  await vi.waitFor(() => {
    const chip = document.querySelector<HTMLElement>(
      `[data-multi-column-minimized-chip="browser:${preview.tabId}"]`,
    );
    expect(chip).not.toBeNull();
    expect(chip?.textContent).toContain(artifact.title);
    const sideZoomBtn = document.querySelector<HTMLButtonElement>(
      `[data-multi-column-maximize-card="thread:${side.id}"]`,
    );
    expect(sideZoomBtn).not.toBeNull();
    expect(sideZoomBtn?.disabled).toBe(true);
    expect(sideZoomBtn?.getAttribute("data-return-columns")).toBeNull();
    expect(
      document.querySelector(`[data-multi-column-drag-handle="thread:${side.id}"]`),
    ).toBeNull();
    expect(
      document.querySelector(
        `[data-multi-column-card="thread:${side.id}"] button[aria-label^="Hide"]`,
      ),
    ).not.toBeNull();
  });

  // bottega: The main title restores just that conversation, leaving the artifact minimized.
  await userEvent.click(restoreMain);
  await expect.element(hideMain).toBeVisible();
  await expect.element(link).toBeVisible();
  expect(document.querySelector(artifactCardSelector)).toBeNull();

  // + Add keeps the same DOM element and viewport position across active multi-column and idle single-column states,
  // and minimized chips in the top shelf stay cleanly to its left.
  const shell = document.querySelector<HTMLElement>("[data-multi-column-workspace]")!;
  for (const anim of shell.getAnimations()) anim.finish();
  const activeAddButton = document.querySelector<HTMLButtonElement>(
    "[data-multi-column-add-button]",
  );
  expect(activeAddButton).not.toBeNull();
  const activeAddRect = activeAddButton!.getBoundingClientRect();
  const minimizedChip = document.querySelector<HTMLElement>(
    `[data-multi-column-minimized-chip="browser:${preview.tabId}"]`,
  )!;
  expect(minimizedChip.getBoundingClientRect().right).toBeLessThan(activeAddRect.left);

  useRightPanelStore.getState().closeAllSurfaces(parentRef);
  await vi.waitFor(() => {
    expect(document.querySelector("[data-multi-column-top-shelf]")).toBeNull();
  });
  for (const anim of shell.getAnimations()) anim.finish();
  const idleAddButton = document.querySelector<HTMLButtonElement>("[data-multi-column-add-button]");
  expect(idleAddButton).toBe(activeAddButton);
  const idleAddRect = idleAddButton!.getBoundingClientRect();
  expect(Math.abs(activeAddRect.left - idleAddRect.left)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(activeAddRect.right - idleAddRect.right)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(activeAddRect.top - idleAddRect.top)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(activeAddRect.bottom - idleAddRect.bottom)).toBeLessThanOrEqual(0.5);

  useRightPanelStore.getState().openThread(parentRef, side.id);
  await vi.waitFor(() => {
    expect(document.querySelector("[data-multi-column-top-shelf]")).not.toBeNull();
  });
  for (const anim of shell.getAnimations()) anim.finish();
  const reopenedAddButton = document.querySelector<HTMLButtonElement>(
    "[data-multi-column-add-button]",
  );
  expect(reopenedAddButton).toBe(activeAddButton);
  const reopenedAddRect = reopenedAddButton!.getBoundingClientRect();
  expect(Math.abs(reopenedAddRect.left - idleAddRect.left)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(reopenedAddRect.right - idleAddRect.right)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(reopenedAddRect.top - idleAddRect.top)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(reopenedAddRect.bottom - idleAddRect.bottom)).toBeLessThanOrEqual(0.5);

  // bottega: At 12px root font size, the fixed titlebar controls wrapper must stay above the rightmost card's header buttons.
  const prevRootFontSize = document.documentElement.style.fontSize;
  try {
    document.documentElement.style.fontSize = "12px";
    const hideCardBtn = document.querySelector<HTMLButtonElement>(
      `[data-multi-column-card="thread:${side.id}"] button[aria-label^="Hide"]`,
    )!;
    const hideRect = hideCardBtn.getBoundingClientRect();
    const topEdgeHit = document.elementFromPoint(
      hideRect.left + hideRect.width / 2,
      hideRect.top + 1,
    );
    expect(topEdgeHit === hideCardBtn || hideCardBtn.contains(topEdgeHit)).toBe(true);
  } finally {
    document.documentElement.style.fontSize = prevRootFontSize;
  }

  // bottega: The compact sheet keeps the side chat action without an inline title.
  await page.viewport(900, 900);
  await vi.waitFor(() =>
    expect(document.querySelector('[data-preview-panel-mode="sheet"]')).not.toBeNull(),
  );
  await expect.element(screen.getByRole("button", { name: "Add to chat" })).toBeVisible();
});

// bottega: The shelf restores the same draft and the last tool can never leave a blank workspace.
it("hides the main conversation beside a single artifact and restores its draft", async () => {
  await page.viewport(1440, 900);
  const { side: thread, artifact, preview } = createSideChatArtifactFixture("checkout");
  using _environment = installFakeEnvironment([{ ...thread, items: [...thread.items, artifact] }]);
  using _openPreview = answerRpc(WS_METHODS.previewOpen, () =>
    Effect.succeed({ ...preview, threadId: thread.id }),
  );
  using _closePreview = answerRpc(WS_METHODS.previewClose, () => Effect.void);
  resetPanelAndSettings({ desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  using _focus = { [Symbol.dispose]: startWorkspaceFocus(router) };
  // AppRoot owns the real router directly.
  await using screen = await render(<AppRoot router={router} />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: `Open artifact ${artifact.title}` }));
  const maximize = screen.getByRole("button", { name: /Maximize Artifact/ });
  await expect.element(maximize).toBeVisible();
  const editor = screen.getByTestId("composer-editor");
  await userEvent.click(editor);
  await userEvent.keyboard("Check the totals");

  const hide = screen.getByRole("button", { name: "Hide conversation" });
  const restore = screen.getByRole("button", { name: `Restore ${thread.title}` });
  await userEvent.click(hide);
  await expect.element(editor).not.toBeVisible();
  await expect.element(restore).toBeVisible();
  // Sole remaining artifact is natural full width, not maximized.
  await expect.element(maximize).toBeDisabled();
  const sheet = screen.getByRole("dialog", { name: "Workspace panel" });
  await page.viewport(950, 900);
  await expect.element(sheet).toBeVisible();
  await page.viewport(1440, 900);
  await expect.element(maximize).toBeVisible();
  await expect.element(restore).toBeVisible();
  restore.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(editor).toHaveFocus();
  await expect.element(editor).toHaveTextContent("Check the totals");
  await expect.element(restore).not.toBeInTheDocument();

  await userEvent.click(maximize);
  await expect.element(screen.getByRole("button", { name: /Return to 2 columns/ })).toBeVisible();
  await userEvent.click(restore);
  await expect.element(editor).toHaveFocus();
  await expect.element(maximize).toBeVisible();

  await userEvent.click(hide);
  await userEvent.click(screen.getByRole("button", { name: /Hide Artifact/ }));
  await expect.element(editor).toBeVisible();
  await expect.element(editor).toHaveTextContent("Check the totals");
  await expect.element(hide).toBeDisabled();
  // Narrowing the window must not open a tool the user just put away.
  const restoreArtifact = screen.getByRole("button", { name: /Restore Artifact/ });
  await expect.element(restoreArtifact).toBeVisible();
  await page.viewport(950, 900);
  await expect.element(restoreArtifact).not.toBeInTheDocument();
  await expect.element(sheet).not.toBeInTheDocument();
  await userEvent.keyboard("{ControlOrMeta>}{Alt>}b{/Alt}{/ControlOrMeta}");
  await expect.element(sheet).toBeVisible();
  await page.viewport(1440, 900);
  const closeArtifact = screen.getByRole("button", { name: /Close Artifact/ });
  await expect.element(closeArtifact).toBeVisible();
  await userEvent.click(hide);
  await userEvent.click(closeArtifact);
  await expect.element(editor).toBeVisible();
  await expect.element(closeArtifact).not.toBeInTheDocument();
  await expect.element(hide).not.toBeInTheDocument();
});

// bottega: An old settled member may be available only through its on-demand family.
it("retains an older settled thread after following its link into a group", async () => {
  await page.viewport(1820, 900);
  const group = { id: "older-work", name: "Older work" };
  const older = { ...threadWithHistory("older", 1), group, olderSettled: true as const };
  using _environment = installFakeEnvironment(
    [older, { ...threadWithHistory("active", 1), group }],
    { settings: { threadGroupsEnabled: true } },
  );
  resetPanelAndSettings({ desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${older.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/groups/${group.id}`));
  const olderCard = screen.getByTestId(`group-thread:${ENVIRONMENT_ID}:${older.id}`);
  await expect.element(olderCard.getByText("older: question 0")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Thread active", exact: true }));
  await expect.element(screen.getByText("active: question 0")).toBeVisible();
  await expect.element(olderCard.getByText("older: question 0")).toBeVisible();
});

// bottega: Older settled members are absent until the group restores their saved references.
it.each([false, true])(
  "restores the saved columns on a group URL with an active sibling (%s)",
  async (withActive) => {
    await page.viewport(1900, 900);
    const group = { id: withActive ? "mixed-group" : "settled-group", name: "Saved work" };
    const older = {
      ...threadWithHistory(withActive ? "older-mixed" : "older-only", 1),
      group,
      olderSettled: true as const,
    };
    const active = { ...threadWithHistory("sibling", 1), group };
    const members = withActive ? [older, active] : [older];
    using _environment = installFakeEnvironment(members, {
      settings: { threadGroupsEnabled: true },
    });
    resetPanelAndSettings({ desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });
    const keys = members.map((thread) => `${ENVIRONMENT_ID}:${thread.id}`);
    const columns = keys.map((key) => `group-thread:${key}`);
    setMultiColumnGroupLayout(group.id, {
      knownMemberKeys: keys,
      visibleColumnKeys: columns,
      activeMemberKeys: keys.slice(1),
      weightsByColumnKey: {},
      updatedAt: 1,
    });
    const path = `/groups/${group.id}`;
    const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
    await router.load();
    await using screen = await render(<AppRoot router={router} />, { router: false });
    for (const [index, member] of members.entries()) {
      await expect
        .element(screen.getByTestId(columns[index]!).getByText(`${member.id}: question 0`))
        .toBeVisible();
    }
    expect(router.state.location.pathname).toBe(path);
  },
);

// bottega: Turning groups back on should not treat an existing sibling as a live spawn.
it("keeps existing work on the shelf when groups are enabled", async () => {
  await page.viewport(1900, 900);
  const group = { id: "restored-group", name: "Restored group" };
  const entry = { ...threadWithHistory("opened", 1), group };
  const sibling = { ...threadWithHistory("existing", 1), group, createdBy: "agent" as const };
  using _disabled = installFakeEnvironment([entry, sibling], {
    settings: { threadGroupsEnabled: false },
  });
  resetPanelAndSettings({ desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${entry.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  await expect.element(screen.getByTestId("composer-editor")).toBeVisible();
  using _enabled = installFakeEnvironment([entry, sibling], {
    settings: { threadGroupsEnabled: true },
  });
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/groups/${group.id}`));
  await expect
    .element(screen.getByTestId(`group-thread:${ENVIRONMENT_ID}:${entry.id}`))
    .toBeVisible();
  await expect
    .element(screen.getByTestId(`group-thread:${ENVIRONMENT_ID}:${sibling.id}`))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: sibling.title, exact: true }))
    .toBeVisible();
});

// bottega: Find must not move from the first Files panel to the second one.
it("keeps Find in the Files panel whose header has focus", async () => {
  await page.viewport(2600, 900);
  const group = { id: "group-files", name: "Shared files" };
  const first = { ...threadWithHistory("alpha", 1), group };
  const second = { ...threadWithHistory("bravo", 1), group };
  using _environment = installFakeEnvironment([first, second], {
    settings: { threadGroupsEnabled: true },
  });
  resetPanelAndSettings({ desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });
  const router = getRouter(createMemoryHistory({ initialEntries: [`/groups/${group.id}`] }));
  await router.load();
  using _focus = { [Symbol.dispose]: startWorkspaceFocus(router) };
  await using screen = await render(<AppRoot router={router} />, { router: false });
  await expect
    .element(screen.getByTestId(`group-thread:${ENVIRONMENT_ID}:${second.id}`))
    .toBeVisible();
  const openFiles = async (thread: typeof first) => {
    useRightPanelStore.getState().open(scopeThreadRef(ENVIRONMENT_ID, thread.id), "files");
    const owner = `[data-workspace-panel-owner="${ENVIRONMENT_ID}:${thread.id}"]`;
    await vi.waitFor(
      () =>
        expect(document.querySelector(owner + ' input[name="project-files-search"]')).toBeTruthy(),
      { timeout: 5000 },
    );
    return document.querySelector<HTMLElement>(owner)!;
  };
  const files = await openFiles(first);
  await openFiles(second);
  const header = files.querySelector<HTMLButtonElement>("[data-multi-column-card-header] button")!;
  header.focus();
  await expect.element(header).toHaveFocus();
  await userEvent.keyboard("{ControlOrMeta>}f{/ControlOrMeta}");
  await expect
    .element(files.querySelector<HTMLInputElement>('input[name="project-files-search"]')!)
    .toHaveFocus();
});

// bottega: The remaining column must keep its own controls when the route thread leaves the canvas.
it("keeps thread details on the focused group member before and after hiding the entry thread", async () => {
  await page.viewport(2880, 900);
  const group = { id: "design-review", name: "Design review" };
  const entry = { ...threadWithHistory("draft", 1), group };
  const review = { ...threadWithHistory("review", 1), group };
  using _environment = installFakeEnvironment([entry, review], {
    settings: { threadGroupsEnabled: true },
  });
  resetPanelAndSettings({ desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });
  useRightPanelStore
    .getState()
    .setThreadPanelOpen(scopeThreadRef(ENVIRONMENT_ID, review.id), "inline", false);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${entry.id}`] }),
  );
  await router.load();
  using _focus = { [Symbol.dispose]: startWorkspaceFocus(router) };
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/groups/${group.id}`));
  const entryCard = screen.getByTestId(`group-thread:${ENVIRONMENT_ID}:${entry.id}`);
  await expect.element(entryCard.getByTestId("composer-editor")).toHaveFocus();
  await userEvent.click(screen.getByRole("button", { name: review.title, exact: true }));
  const peer = screen.getByTestId(`group-thread:${ENVIRONMENT_ID}:${review.id}`);
  await expect.element(peer.getByTestId("composer-editor")).toBeVisible();
  expect(document.querySelector("[data-side-chat-pane]")).toBeNull();
  for (const thread of [entry, review]) {
    const key = `${ENVIRONMENT_ID}:${thread.id}`;
    expect(useRightPanelStore.getState().byThreadKey[key]?.surfaces ?? []).toEqual([]);
  }
  const details = peer.getByRole("region", { name: "Thread details" });
  const toggleDetails = () =>
    userEvent.keyboard("{ControlOrMeta>}{Shift>}B{/Shift}{/ControlOrMeta}");
  await expect.element(screen.getByRole("region", { name: "Thread details" })).toBeVisible();
  await userEvent.click(peer.getByTestId("composer-editor"));
  await toggleDetails();
  await expect.element(details).toBeVisible();
  await vi.waitFor(() => expect(details.element().contains(document.activeElement)).toBe(true));
  await toggleDetails();
  await expect.element(details).not.toBeInTheDocument();
  await expect.element(peer.getByTestId("composer-editor")).toHaveFocus();

  await userEvent.click(screen.getByRole("button", { name: `Hide ${entry.title}` }));
  expect(router.state.location.pathname).toBe(`/groups/${group.id}`);
  const toggle = screen.getByRole("button", { name: "Toggle thread details panel" });
  await expect.element(toggle).toBeVisible();
  // The header and conversation must handle the same shortcut, even with the entry column hidden.
  toggle.element().focus();
  await toggleDetails();
  await expect.element(details).toBeVisible();
  await expect.element(toggle).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(toggle);
  await expect.element(toggle).toHaveAttribute("aria-pressed", "false");

  // A thread link reveals that column once. Group navigation honours the saved layout.
  await router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: ENVIRONMENT_ID, threadId: entry.id },
    hash: "message-reference",
  });
  await expect
    .element(screen.getByTestId(`group-thread:${ENVIRONMENT_ID}:${entry.id}`))
    .toBeVisible();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(`/groups/${group.id}`));
  expect(router.state.location.hash).toBe("message-reference");
  publishThreadFixtures([{ ...entry, group: null }, review]);
  await expect
    .element(screen.getByTestId(`group-thread:${ENVIRONMENT_ID}:${entry.id}`))
    .not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe(`/groups/${group.id}`);
  await expect.element(peer.getByTestId("composer-editor")).toBeVisible();
  publishThreadFixtures([
    { ...entry, group: null },
    { ...review, group: null },
  ]);
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${review.id}`),
  );
  expect(document.querySelector("[data-multi-column-top-shelf-mode=group]")).toBeNull();
});

// bottega: Non-listable threads that carry a group must open on their own route instead of bouncing into a group workspace that filters them out.
it.each(["subagent", "delegated"] as const)(
  "opens a linked %s thread directly even when it carries a group",
  async (kind) => {
    await page.viewport(1820, 900);
    const group = { id: `non-listable-${kind}`, name: "Parent group" };
    const parent = { ...threadWithHistory(`parent-${kind}`, 1), title: "Parent", group };
    const childBase = {
      ...threadWithHistory(`child-${kind}`, 1),
      title: `Child ${kind}`,
      group,
    };
    const child =
      kind === "subagent"
        ? { ...childBase, providerSubagentOf: parent.id }
        : {
            ...childBase,
            delegatedFrom: {
              environmentId: ENVIRONMENT_ID,
              threadId: parent.id,
              title: parent.title,
            },
          };
    const run = parent.runs[0]!;
    const link = formatThreadLink(
      { environmentId: ENVIRONMENT_ID, threadId: child.id },
      child.title,
    );
    const source = {
      ...parent,
      items: [
        parent.items[0]!,
        assistantItem(parent.id, run.id, `reply-${kind}`, 1, `Dispatched to ${link}.`),
      ],
    };
    using _environment = installFakeEnvironment([source, child], {
      settings: { threadGroupsEnabled: true },
    });
    resetPanelAndSettings({ desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });
    const router = getRouter(createMemoryHistory({ initialEntries: [`/groups/${group.id}`] }));
    await router.load();
    await using screen = await render(<AppRoot router={router} />, {
      // AppRoot brings its own router.
      router: false,
    });
    const chip = screen.getByRole("link", { name: `Thread, ${child.title}` });
    await expect.element(chip).toBeVisible();
    await userEvent.click(chip);
    await expect.element(screen.getByText(`${child.id}: question 0`)).toBeVisible();
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/${child.id}`);
  },
);

// bottega: Verify Server thread artifact merged-header sync retries after an initial Loading/not_found failure, reconciles pending RPCs on rapid switches or exit, and stays silent for non-controlling viewers.
it("retries failed initial Server toolbar sync, reconciles pending updates on exit, and suppresses sync for non-controlling viewers", async () => {
  using _environment = installFakeEnvironment([]);
  const serverArtifactId = OpenArtifactId.make("art_serverretry123");
  const threadOnlyRef = scopeThreadRef(ENVIRONMENT_ID, ThreadId.make("thread-server-retry"));
  const threadTabId = "tab-server-retry-1";
  const threadRuntimeTabId = "runtime-server-retry-1";
  let callIndex = 0;
  let holdSecondResolve: (() => void) | null = null;
  const setToolbarCalls: OpenArtifactSetToolbarInput[] = [];
  using _rpc = answerRpc(
    WS_METHODS.openArtifactsSetToolbar,
    (input: OpenArtifactSetToolbarInput) => {
      setToolbarCalls.push(input);
      callIndex += 1;
      if (callIndex === 1) {
        return Effect.fail(
          new OpenArtifactLibraryError({
            code: "not_found",
            message: "Artifact preview session is not active.",
          }),
        );
      }
      if (callIndex === 2) {
        return Effect.promise(
          () =>
            new Promise<Record<string, never>>((resolve) => {
              holdSecondResolve = () => resolve({});
            }),
        );
      }
      return Effect.succeed({});
    },
  );

  const makeSnapshot = (status: "Loading" | "Success") => ({
    threadId: threadOnlyRef.threadId,
    tabId: threadTabId,
    navStatus:
      status === "Loading"
        ? ({
            _tag: "Loading",
            url: `http://127.0.0.1:41234/a/${serverArtifactId}`,
            title: "",
          } as const)
        : ({
            _tag: "Success",
            url: `http://127.0.0.1:41234/a/${serverArtifactId}`,
            title: "Design Deck",
          } as const),
    canGoBack: false,
    canGoForward: false,
    viewport: { _tag: "fill" as const },
    runtime: "server" as const,
    headless: true,
    reveal: false,
    artifactItemId: TurnItemId.make("item-artifact-server-1"),
    updatedAt: "2026-12-15T00:00:00.000Z",
  });

  const controlReports: Array<readonly [string, boolean]> = [];
  const onServerControlChange = (reportedTabId: string, controlled: boolean) => {
    controlReports.push([reportedTabId, controlled]);
  };
  const twoColInsets = { insetLeft: 30, insetRight: 60, toolbarHeight: 40 };

  function ServerArtifactHarness(props: {
    readonly status: "Loading" | "Success";
    readonly canControlServerToolbar: boolean;
    readonly controlGeneration?: number | undefined;
    readonly streamSettled: boolean;
  }) {
    const primaryEnvId = usePrimaryEnvironmentId();
    const snapshot = makeSnapshot(props.status);
    useMultiColumnArtifactToolbarSync({
      threadRef: threadOnlyRef,
      runtimeTabId: threadRuntimeTabId,
      tabId: threadTabId,
      snapshot,
      viewport: snapshot.viewport,
      canControlServerToolbar: props.canControlServerToolbar && primaryEnvId === ENVIRONMENT_ID,
      serverControlGeneration: props.controlGeneration,
      streamSettled: props.streamSettled,
    });
    return <div data-env-ready={primaryEnvId === ENVIRONMENT_ID ? "true" : "false"} />;
  }

  const renderServer = (props: {
    readonly status: "Loading" | "Success";
    readonly canControlServerToolbar: boolean;
    readonly controlGeneration?: number | undefined;
    readonly streamSettled: boolean;
    readonly merged?: boolean;
  }) => (
    <RegistryContext.Provider value={appAtomRegistry}>
      <MultiColumnArtifactCardContext.Provider
        value={props.merged === false ? null : { insets: twoColInsets, onServerControlChange }}
      >
        <ServerArtifactHarness
          status={props.status}
          canControlServerToolbar={props.canControlServerToolbar}
          controlGeneration={props.controlGeneration}
          streamSettled={props.streamSettled}
        />
      </MultiColumnArtifactCardContext.Provider>
    </RegistryContext.Provider>
  );

  // Non-controlling viewer never sends toolbar updates.
  await using screen = await render(
    renderServer({ status: "Loading", canControlServerToolbar: false, streamSettled: false }),
  );
  expect(setToolbarCalls).toHaveLength(0);
  expect(controlReports.at(-1)).toEqual([threadTabId, false]);

  // Controlling viewer hits transient not_found while Loading -> must NOT cache failure and MUST retry when settled.
  await screen.rerender(
    renderServer({
      status: "Loading",
      canControlServerToolbar: true,
      controlGeneration: 4,
      streamSettled: false,
    }),
  );
  await vi.waitFor(() => {
    expect(setToolbarCalls).toHaveLength(1);
    expect(setToolbarCalls[0]?.controlGeneration).toBe(4);
  });
  await screen.rerender(
    renderServer({
      status: "Success",
      canControlServerToolbar: true,
      controlGeneration: 4,
      streamSettled: true,
    }),
  );
  await vi.waitFor(() => {
    expect(setToolbarCalls).toHaveLength(2);
    expect(holdSecondResolve).not.toBeNull();
  });

  // Leaving merged mode while the second RPC is still in flight must reconcile and clear to null once it resolves.
  await screen.rerender(
    renderServer({
      status: "Success",
      canControlServerToolbar: true,
      controlGeneration: 4,
      streamSettled: true,
      merged: false,
    }),
  );
  expect(setToolbarCalls).toHaveLength(2);
  holdSecondResolve!();
  await vi.waitFor(() => {
    expect(setToolbarCalls).toHaveLength(3);
    expect(setToolbarCalls[2]?.spaceToolbar).toBeNull();
    expect(setToolbarCalls[2]?.controlGeneration).toBe(4);
  });

  // Losing control to another viewer does not send another clear.
  await screen.rerender(
    renderServer({
      status: "Success",
      canControlServerToolbar: false,
      streamSettled: true,
      merged: true,
    }),
  );
  expect(setToolbarCalls).toHaveLength(3);
});

// bottega: Multi-column idle header places Closed (and Restore) to the left of Thread details and keeps every control inside Electron's no-drag region.
it("places Closed to the left of Thread details in idle Multi-column mode and covers all top-right controls in Electron's no-drag overlay", async () => {
  await page.viewport(1440, 900);
  const titleChunk =
    "Very long thread title that should truncate cleanly before the Closed and Thread details controls";
  const thread = {
    ...threadWithHistory("idle-controls", 1),
    title: `${titleChunk} ${titleChunk} ${titleChunk}`,
  };
  using _environment = installFakeEnvironment([thread]);
  resetPanelAndSettings({ desktopWorkspaceLayout: "multi-column", topTabBarEnabled: false });

  const threadRef = scopeThreadRef(ENVIRONMENT_ID, thread.id);
  useClosedViewStore.getState().remember({
    kind: "panel-tab",
    threadRef,
    surface: { id: "diff", kind: "diff" },
  });

  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });

  const header = document.querySelector<HTMLElement>("[data-chat-column] [data-chat-header]")!;
  expect(header.classList.contains("drag-region")).toBe(true);

  const waitForIdleControlGeometry = async (options?: { readonly expectRestore?: boolean }) => {
    let controls!: {
      closed: HTMLButtonElement;
      details: HTMLButtonElement;
      add: HTMLButtonElement;
    };
    await vi.waitFor(() => {
      const restore = document.querySelector<HTMLButtonElement>(
        "[data-multi-column-restore-workspace]",
      );
      const closed = document.querySelector<HTMLButtonElement>(
        "[data-multi-column-closed-trigger]",
      );
      const details = document.querySelector<HTMLButtonElement>(
        '[data-workspace-titlebar-controls] [data-thread-panel-toggle] button[aria-label="Toggle thread details panel"]',
      );
      const add = document.querySelector<HTMLButtonElement>("[data-multi-column-add-button]");
      const noDragOverlay = header.querySelector<HTMLElement>(
        "[data-multi-column-controls-no-drag]",
      );
      const titleButton = header.querySelector<HTMLButtonElement>(
        `button[aria-label="Thread actions for ${thread.title}"]`,
      );
      expect(closed).not.toBeNull();
      expect(details).not.toBeNull();
      expect(add).not.toBeNull();
      expect(noDragOverlay).not.toBeNull();
      expect(titleButton).not.toBeNull();
      expect(getComputedStyle(noDragOverlay!).getPropertyValue("-webkit-app-region")).toBe(
        "no-drag",
      );

      const closedRect = closed!.getBoundingClientRect();
      const detailsRect = details!.getBoundingClientRect();
      const addRect = add!.getBoundingClientRect();
      const overlayRect = noDragOverlay!.getBoundingClientRect();
      let leftmost = closedRect.left;
      if (options?.expectRestore) {
        expect(restore).not.toBeNull();
        const restoreRect = restore!.getBoundingClientRect();
        expect(restoreRect.right).toBeLessThanOrEqual(closedRect.left);
        leftmost = restoreRect.left;
      }
      expect(closedRect.right).toBeLessThanOrEqual(detailsRect.left);
      expect(detailsRect.right).toBeLessThanOrEqual(addRect.left);
      expect(overlayRect.left).toBeLessThanOrEqual(leftmost);
      expect(overlayRect.right).toBeGreaterThanOrEqual(addRect.right);
      expect(overlayRect.top).toBeLessThanOrEqual(detailsRect.top);
      expect(overlayRect.bottom).toBeGreaterThanOrEqual(detailsRect.bottom);
      expect(titleButton!.getBoundingClientRect().right).toBeLessThanOrEqual(leftmost);
      controls = { closed: closed!, details: details!, add: add! };
    });
    return controls;
  };

  const { details } = await waitForIdleControlGeometry();

  // Clicking the Thread details button toggles the details card closed and back open (inline mode).
  await expect.element(screen.getByRole("region", { name: "Thread details" })).toBeVisible();
  await userEvent.click(details);
  await expect
    .element(screen.getByRole("region", { name: "Thread details" }))
    .not.toBeInTheDocument();
  await userEvent.click(details);
  await expect.element(screen.getByRole("region", { name: "Thread details" })).toBeVisible();

  // Clicking the Thread details button also opens and closes it in popover mode (narrower desktop width).
  await page.viewport(1020, 900);
  await vi.waitFor(() => {
    const popoverDetails = document.querySelector<HTMLButtonElement>(
      '[data-workspace-titlebar-controls] [data-thread-panel-toggle] button[aria-label="Toggle thread details panel"]',
    );
    expect(document.querySelector('[data-thread-details-panel="inline"]')).toBeNull();
    expect(popoverDetails?.getAttribute("aria-haspopup")).toBe("dialog");
  });
  const popoverDetails = document.querySelector<HTMLButtonElement>(
    '[data-workspace-titlebar-controls] [data-thread-panel-toggle] button[aria-label="Toggle thread details panel"]',
  )!;
  await userEvent.click(popoverDetails);
  await vi.waitFor(() => {
    expect(document.querySelector('[data-thread-details-panel="popover"]')).not.toBeNull();
  });
  await userEvent.click(popoverDetails);
  await vi.waitFor(() => {
    expect(document.querySelector('[data-thread-details-panel="popover"]')).toBeNull();
  });
  await page.viewport(1440, 900);

  // Opening a card activates the top shelf and moves Thread details into the conversation card header.
  useRightPanelStore.getState().open(threadRef, "files");
  await vi.waitFor(() => {
    expect(document.querySelector("[data-multi-column-top-shelf]")).not.toBeNull();
    const topRightControls = document
      .querySelector<HTMLElement>("[data-multi-column-add-button]")
      ?.closest("[data-panel-layout-controls]");
    expect(topRightControls?.querySelector("[data-thread-panel-toggle]")).toBeNull();
    expect(
      header.querySelector(
        '[data-thread-panel-toggle] button[aria-label="Toggle thread details panel"]',
      ),
    ).not.toBeNull();
  });

  // Collapsing the open panel returns to idle mode with Restore + Closed left of Thread details, all covered by no-drag.
  useRightPanelStore.getState().close(threadRef);
  await vi.waitFor(() => {
    expect(document.querySelector("[data-multi-column-top-shelf]")).toBeNull();
  });
  await waitForIdleControlGeometry({ expectRestore: true });
});
