/**
 * [INPUT]: A parent thread and a side chat with a saved artifact.
 * [OUTPUT]: Checks that the card opens its artifact in the parent's panel in both default and Labs Multi-column layouts.
 * [POS]: Browser coverage for artifacts in side chats.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  TurnItemId,
  WS_METHODS,
  type OrchestrationV2TurnItem,
  type PreviewOpenInput,
  type PreviewSessionSnapshot,
} from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// Load the lazy route before the test starts so its first transform cannot delay the render.
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import "~/index.css";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  answerRpc,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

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
    openArtifactId: `art_${prefix}_checkout`,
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

it("opens an artifact from a side chat card in the parent panel", async () => {
  await page.viewport(1400, 900);
  const { parent, side, artifact, preview } = createSideChatArtifactFixture("default");
  const navTitledPreview: PreviewSessionSnapshot = {
    ...preview,
    navStatus: {
      _tag: "Success",
      url: "https://example.com/artifacts/checkout",
      title: artifact.title,
    },
  };

  using _environment = installFakeEnvironment([
    parent,
    { ...side, sideChatOf: parent.id, items: [...side.items, artifact] },
  ]);
  const openPreview = vi.fn((_input: PreviewOpenInput) => Effect.succeed(navTitledPreview));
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

  const previewTab = screen.getByRole("button", { name: artifact.title, exact: true });
  await expect.element(previewTab).toHaveAttribute("aria-pressed", "true");
  expect(openPreview).toHaveBeenCalledExactlyOnceWith({
    threadId: parent.id,
    artifactThreadId: side.id,
    artifactItemId: artifact.id,
    runtime: "server",
  });
});

// bottega: Verify Labs Multi-column layout keeps Side Chat and side-chat Artifact side by side and resolves side-chat artifact metadata on minimize.
it("keeps side chat and opened artifact side by side in Multi-column layout and resolves side-chat metadata when minimized", async () => {
  await page.viewport(1440, 900);
  const { parent, side, artifact, preview } = createSideChatArtifactFixture("multi");

  using _environment = installFakeEnvironment([
    parent,
    { ...side, sideChatOf: parent.id, items: [...side.items, artifact] },
  ]);
  const openPreview = vi.fn((_input: PreviewOpenInput) => Effect.succeed(preview));
  using _openPreview = answerRpc(WS_METHODS.previewOpen, openPreview);
  resetPanelAndSettings({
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

  const card = screen.getByTestId("side-thread-pane").getByRole("button", {
    name: `Open artifact ${artifact.title}`,
    exact: true,
  });
  await expect.element(card).toBeVisible();
  await userEvent.click(card);

  const artifactCardSelector = `[data-multi-column-card="browser:${preview.tabId}"]`;
  await vi.waitFor(() => {
    expect(document.querySelector(`[data-multi-column-card="thread:${side.id}"]`)).not.toBeNull();
    const artifactCard = document.querySelector(artifactCardSelector);
    expect(artifactCard).not.toBeNull();
    // Title resolves from the side chat's turn item even though preview navStatus.title is blank.
    expect(artifactCard?.getAttribute("aria-label")).toBe(`Artifact / ${artifact.title}`);
  });

  // Minimize the side-chat artifact -> chip in top shelf resolves its title from artifactThreadId.
  const minimizeBtn = document.querySelector<HTMLButtonElement>(
    `${artifactCardSelector} button[aria-label^="Minimize"]`,
  );
  expect(minimizeBtn).not.toBeNull();
  await userEvent.click(minimizeBtn!);

  await vi.waitFor(() => {
    const chip = document.querySelector(
      `[data-multi-column-minimized-chip="browser:${preview.tabId}"]`,
    );
    expect(chip).not.toBeNull();
    expect(chip?.textContent).toContain(artifact.title);
  });
});
