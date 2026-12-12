/**
 * [INPUT]: Two chat threads with the same App open, and an App from a second project.
 * [OUTPUT]: Checks that opening another thread or project removes the previous App iframe.
 * [POS]: Browser coverage for App document ownership across workspace navigation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ProjectId, WS_METHODS, type AppDetail } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../../test/fakeEnvironment";
import { act, render } from "../../../test/render";
import { appDetailFixture } from "./appFixtures";

vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

vi.mock("./AppFrame", () => ({
  AppFrame: ({ app }: { app: AppDetail }) => (
    <iframe title={app.name} data-project-id={app.projectId} sandbox="" />
  ),
}));

it("detaches the previous App iframe when leaving its thread or project", async () => {
  const first = threadWithHistory("ledger-first", 1);
  const second = threadWithHistory("ledger-second", 1);
  const otherProject = ProjectId.make("other-project");
  const ledger = appDetailFixture({ projectId: PROJECT_ID, appId: "ledger" });
  const otherLedger = appDetailFixture({ projectId: otherProject, appId: "ledger" });
  using _environment = installFakeEnvironment([first, second], {
    extraProjects: [{ id: otherProject, title: "Other project" }],
  });
  using _details = answerRpc(WS_METHODS.appsGet, (ref: Pick<AppDetail, "appId" | "projectId">) =>
    Effect.succeed(appDetailFixture(ref)),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const panel = useRightPanelStore.getState();
  using _panel = { [Symbol.dispose]: () => useRightPanelStore.setState(panel, true) };
  panel.openApp(scopeThreadRef(ENVIRONMENT_ID, first.id), ledger);
  panel.openApp(scopeThreadRef(ENVIRONMENT_ID, second.id), ledger);

  await page.viewport(1440, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${first.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot provides the workspace router.
    router: false,
  });
  const frame = screen.getByTitle(ledger.name, { exact: true });
  const appFrames = () => [...screen.container.querySelectorAll("iframe[data-project-id]")];
  await expect.element(frame).toHaveAttribute("data-project-id", PROJECT_ID);
  const firstFrame = frame.element();

  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: second.id },
    }),
  );
  await expect
    .element(screen.getByText(`Answer 0 for ${second.id}.`, { exact: true }))
    .toBeVisible();
  await expect.element(frame).toHaveAttribute("data-project-id", PROJECT_ID);
  const secondFrame = frame.element();
  expect(firstFrame.isConnected).toBe(false);
  expect(appFrames()).toEqual([secondFrame]);

  await act(() =>
    router.navigate({
      to: "/apps/$projectId/$appId",
      params: { projectId: otherProject, appId: otherLedger.appId },
      search: { environmentId: ENVIRONMENT_ID },
    }),
  );
  await expect.element(frame).toHaveAttribute("data-project-id", otherProject);
  expect(secondFrame.isConnected).toBe(false);
  expect(appFrames()).toEqual([frame.element()]);
});
