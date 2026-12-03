/**
 * [INPUT]: A parent thread and a side chat with a saved artifact.
 * [OUTPUT]: Checks that the card opens its artifact in the parent's panel.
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
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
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

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

it("opens an artifact from a side chat card in the parent panel", async () => {
  await page.viewport(1400, 900);
  const parent = threadWithHistory("artifact-parent", 1);
  const side = threadWithHistory("artifact-side-chat", 1);
  const run = side.runs[0]!;
  const artifact = {
    id: TurnItemId.make("checkout-design-item"),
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
    openArtifactId: "art_checkoutdesign",
    openArtifactType: "design",
  } satisfies OrchestrationV2TurnItem;

  using _environment = installFakeEnvironment([
    parent,
    { ...side, sideChatOf: parent.id, items: [...side.items, artifact] },
  ]);
  const preview = {
    threadId: parent.id,
    tabId: "checkout-preview",
    runtime: "server",
    navStatus: {
      _tag: "Success",
      url: "https://example.com/artifacts/checkout",
      title: artifact.title,
    },
    canGoBack: false,
    canGoForward: false,
    updatedAt: "2026-03-17T19:12:28.000Z",
  } satisfies PreviewSessionSnapshot;
  const openPreview = vi.fn((_input: PreviewOpenInput) => Effect.succeed(preview));
  using _openPreview = answerRpc(WS_METHODS.previewOpen, openPreview);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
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

  const previewTab = screen.getByRole("button", { name: artifact.title, exact: true });
  await expect.element(previewTab).toHaveAttribute("aria-pressed", "true");
  expect(openPreview).toHaveBeenCalledExactlyOnceWith({
    threadId: parent.id,
    artifactThreadId: side.id,
    artifactItemId: artifact.id,
    runtime: "server",
  });
});
