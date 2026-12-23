/**
 * [INPUT]: Same-project server and draft threads with open/absent App panels, an expired cached AppDetail, a second project thread, and a second project's full-page App route.
 * [OUTPUT]: Checks same-project App iframe reuse across server threads and unsaved drafts, synchronous Base route continuity without intermediate empty navigation, fresh-grant gating on expired cached AppDetail, and immediate detach on explicit close, pop-out close, or leaving the project.
 * [POS]: Browser coverage for App document keep-alive, grant freshness, and cross-project isolation across workspace navigation.
 * [PROTOCOL]: Update this header when making changes.
 */

import { createMemoryHistory } from "@tanstack/react-router";
import {
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import { ProjectId } from "@t3tools/contracts/baseSchemas";
import { BOTTEGA_BASE_APP_ID, type AppDetail } from "@t3tools/contracts/bottega";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import { buildDraftThreadRouteParams } from "~/threadRoutes";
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
import { appPanelRouteKey, useAppPanelRoutes } from "./routes/appPanelRoutes";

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

const frameHarness = vi.hoisted(() => ({
  reportRoute: undefined as ((route: string) => void) | undefined,
  routeHistory: [] as Array<string | undefined>,
  mountedEntryUrls: [] as string[],
}));

function resetFrameHarness() {
  frameHarness.reportRoute = undefined;
  frameHarness.routeHistory.length = 0;
  frameHarness.mountedEntryUrls.length = 0;
  return {
    [Symbol.dispose]: () => {
      frameHarness.reportRoute = undefined;
      frameHarness.routeHistory.length = 0;
      frameHarness.mountedEntryUrls.length = 0;
    },
  };
}

vi.mock("./AppFrame", () => ({
  AppFrame: ({
    app,
    route,
    active,
    reportRoute,
  }: {
    app: AppDetail;
    route?: string;
    active?: boolean;
    reportRoute?: (route: string) => void;
  }) => {
    frameHarness.reportRoute = reportRoute;
    frameHarness.routeHistory.push(route);
    frameHarness.mountedEntryUrls.push(app.entryUrl);
    return (
      <iframe
        title={app.name}
        data-project-id={app.projectId}
        data-entry-url={app.entryUrl}
        data-route={route ?? ""}
        data-active={active === false ? "false" : "true"}
        sandbox=""
      />
    );
  },
}));

it.each(["default", "multi-column"] as const)(
  "reuses and parks same-project App iframes across server threads and unsaved drafts, and detaches on close or leaving the project (%s)",
  async (desktopWorkspaceLayout) => {
    using _harness = resetFrameHarness();
    const first = threadWithHistory("ledger-first", 1);
    const second = threadWithHistory("ledger-second", 1);
    const emptySameProject = threadWithHistory("ledger-empty", 1);
    const otherProject = ProjectId.make("other-project");
    const otherProjectThread = {
      ...threadWithHistory("other-project-thread", 1),
      projectId: otherProject,
    };
    const ledger = appDetailFixture({ projectId: PROJECT_ID, appId: "ledger" });
    const otherLedger = appDetailFixture({ projectId: otherProject, appId: "ledger" });
    using _environment = installFakeEnvironment(
      [first, second, emptySameProject, otherProjectThread],
      {
        extraProjects: [{ id: otherProject, title: "Other project" }],
      },
    );
    using _details = answerRpc(WS_METHODS.appsGet, (ref: Pick<AppDetail, "appId" | "projectId">) =>
      Effect.succeed(appDetailFixture(ref)),
    );
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      desktopWorkspaceLayout,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const panel = useRightPanelStore.getState();
    const draftStoreSnapshot = useComposerDraftStore.getState();
    using _stores = {
      [Symbol.dispose]: () => {
        useRightPanelStore.setState(panel, true);
        useComposerDraftStore.setState(draftStoreSnapshot, true);
      },
    };
    const firstRef = scopeThreadRef(ENVIRONMENT_ID, first.id);
    const secondRef = scopeThreadRef(ENVIRONMENT_ID, second.id);
    panel.openApp(firstRef, { ...ledger, route: "table/Orders" });
    panel.openApp(secondRef, { ...ledger, route: "table/Tasks" });

    // Create an unsaved draft thread in the same project to verify draft navigation keeps the pool alive.
    const sameProjectDraftId = DraftId.make("draft-same-project");
    useComposerDraftStore
      .getState()
      .setProjectDraftThreadId(scopeProjectRef(ENVIRONMENT_ID, PROJECT_ID), sameProjectDraftId);

    await page.viewport(1440, 900);
    const router = getRouter(
      createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${first.id}`] }),
    );
    await router.load();
    await using screen = await render(<AppRoot router={router} />, {
      // AppRoot provides the workspace router.
      router: false,
    });
    const appFrames = () => [
      ...screen.container.querySelectorAll<HTMLIFrameElement>("iframe[data-project-id]"),
    ];

    await expect
      .element(screen.getByTitle(ledger.name, { exact: true }))
      .toHaveAttribute("data-project-id", PROJECT_ID);
    expect(appFrames()).toHaveLength(1);
    const firstFrame = appFrames()[0]!;
    expect(firstFrame.getAttribute("data-project-id")).toBe(PROJECT_ID);
    expect(firstFrame.getAttribute("data-route")).toBe("table/Orders");
    expect(firstFrame.getAttribute("data-active")).toBe("true");

    // 1. Switching to another server thread in the same project with the same App open reuses the exact iframe DOM node.
    await act(() =>
      router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: ENVIRONMENT_ID, threadId: second.id },
      }),
    );
    await expect
      .element(screen.getByText(`Answer 0 for ${second.id}.`, { exact: true }))
      .toBeVisible();
    await vi.waitFor(() => {
      expect(firstFrame.getAttribute("data-route")).toBe("table/Tasks");
    });
    expect(firstFrame.isConnected).toBe(true);
    expect(appFrames()).toEqual([firstFrame]);
    expect(firstFrame.getAttribute("data-active")).toBe("true");

    // 2. Opening a new unsaved draft thread in the same project keeps the iframe parked without detaching.
    await act(() =>
      router.navigate({
        to: "/draft/$draftId",
        params: buildDraftThreadRouteParams(sameProjectDraftId),
      }),
    );
    await vi.waitFor(() => {
      expect(firstFrame.getAttribute("data-active")).toBe("false");
    });
    expect(firstFrame.isConnected).toBe(true);
    expect(appFrames()).toEqual([firstFrame]);

    // 3. Switching to a same-project server thread without the App keeps it parked, and returning restores it.
    await act(() =>
      router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: ENVIRONMENT_ID, threadId: emptySameProject.id },
      }),
    );
    await expect
      .element(screen.getByText(`Answer 0 for ${emptySameProject.id}.`, { exact: true }))
      .toBeVisible();
    expect(firstFrame.isConnected).toBe(true);
    expect(firstFrame.getAttribute("data-active")).toBe("false");
    expect(appFrames()).toEqual([firstFrame]);

    await act(() =>
      router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: ENVIRONMENT_ID, threadId: first.id },
      }),
    );
    await expect
      .element(screen.getByText(`Answer 0 for ${first.id}.`, { exact: true }))
      .toBeVisible();
    await vi.waitFor(() => {
      expect(firstFrame.getAttribute("data-active")).toBe("true");
      expect(firstFrame.getAttribute("data-route")).toBe("table/Orders");
    });
    expect(firstFrame.isConnected).toBe(true);
    expect(appFrames()).toEqual([firstFrame]);

    // 4. Switching to a thread in another project immediately detaches the first project's iframe.
    await act(() =>
      router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: ENVIRONMENT_ID, threadId: otherProjectThread.id },
      }),
    );
    await expect
      .element(screen.getByText(`Answer 0 for ${otherProjectThread.id}.`, { exact: true }))
      .toBeVisible();
    expect(firstFrame.isConnected).toBe(false);
    expect(appFrames()).toEqual([]);

    // 5. Returning to the first project mounts a fresh iframe; explicitly closing its tab immediately detaches it.
    await act(() =>
      router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: ENVIRONMENT_ID, threadId: first.id },
      }),
    );
    await vi.waitFor(() => {
      expect(appFrames()).toHaveLength(1);
    });
    const reopenedFrame = appFrames()[0]!;
    expect(reopenedFrame).not.toBe(firstFrame);
    const surfaceId = useRightPanelStore
      .getState()
      .byThreadKey[scopedThreadKey(firstRef)]?.surfaces.find(
        (surface) => surface.kind === "app",
      )?.id;
    expect(surfaceId).toBeDefined();
    await act(() => {
      useRightPanelStore.getState().closeSurface(firstRef, surfaceId!);
    });
    await vi.waitFor(() => {
      expect(reopenedFrame.isConnected).toBe(false);
      expect(appFrames()).toEqual([]);
    });

    // 6. Navigating from a project thread with an open App to another project's App route detaches the old project's iframe.
    await act(() =>
      router.navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: ENVIRONMENT_ID, threadId: second.id },
      }),
    );
    await vi.waitFor(() => {
      expect(appFrames()).toHaveLength(1);
    });
    const secondProjectCheckFrame = appFrames()[0]!;
    await act(() =>
      router.navigate({
        to: "/apps/$projectId/$appId",
        params: { projectId: otherProject, appId: otherLedger.appId },
        search: { environmentId: ENVIRONMENT_ID },
      }),
    );
    await vi.waitFor(() => {
      expect(appFrames()).toHaveLength(1);
      expect(appFrames()[0]?.getAttribute("data-project-id")).toBe(otherProject);
    });
    expect(secondProjectCheckFrame.isConnected).toBe(false);
  },
);

it("syncs confirmed Base routes synchronously without intermediate empty navigation, preserves deliberate empty routes, and clears all owned keys on unmount", async () => {
  using _harness = resetFrameHarness();
  const first = threadWithHistory("base-first", 1);
  const second = threadWithHistory("base-second", 1);
  const third = threadWithHistory("base-third", 1);
  const otherProject = ProjectId.make("other-base-project");
  const otherProjectThread = {
    ...threadWithHistory("other-base-thread", 1),
    projectId: otherProject,
  };
  const baseApp = appDetailFixture({ projectId: PROJECT_ID, appId: BOTTEGA_BASE_APP_ID });
  using _environment = installFakeEnvironment([first, second, third, otherProjectThread], {
    extraProjects: [{ id: otherProject, title: "Other base project" }],
  });
  using _details = answerRpc(WS_METHODS.appsGet, (ref: Pick<AppDetail, "appId" | "projectId">) =>
    Effect.succeed(appDetailFixture(ref)),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    desktopWorkspaceLayout: "multi-column",
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useAppPanelRoutes.setState({ routes: {}, revisions: {} });
  const panel = useRightPanelStore.getState();
  using _panel = {
    [Symbol.dispose]: () => {
      useRightPanelStore.setState(panel, true);
      useAppPanelRoutes.setState({ routes: {}, revisions: {} });
    },
  };
  const firstRef = scopeThreadRef(ENVIRONMENT_ID, first.id);
  const secondRef = scopeThreadRef(ENVIRONMENT_ID, second.id);
  const thirdRef = scopeThreadRef(ENVIRONMENT_ID, third.id);
  panel.openApp(firstRef, baseApp);
  panel.openApp(secondRef, baseApp);
  panel.openApp(thirdRef, { ...baseApp, route: "table/Tasks" });
  const surfaceId = `app:${PROJECT_ID}:${BOTTEGA_BASE_APP_ID}`;
  const firstRouteKey = appPanelRouteKey(scopedThreadKey(firstRef), surfaceId);
  const secondRouteKey = appPanelRouteKey(scopedThreadKey(secondRef), surfaceId);

  await page.viewport(1440, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${first.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot provides the workspace router.
    router: false,
  });
  const appFrames = () => [
    ...screen.container.querySelectorAll<HTMLIFrameElement>("iframe[data-project-id]"),
  ];

  await vi.waitFor(() => {
    expect(appFrames()).toHaveLength(1);
    expect(frameHarness.reportRoute).toBeTypeOf("function");
  });
  const baseFrame = appFrames()[0]!;

  // User clicks into table/Orders inside Base on Thread 1.
  await act(() => {
    frameHarness.reportRoute?.("table/Orders");
  });
  expect(useAppPanelRoutes.getState().routes[firstRouteKey]).toBe("table/Orders");

  // Switch to Thread 2 (no explicit route): Base must stay on table/Orders synchronously with ZERO intermediate empty route.
  frameHarness.routeHistory.length = 0;
  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: second.id },
    }),
  );
  await vi.waitFor(() => {
    expect(useAppPanelRoutes.getState().routes[secondRouteKey]).toBe("table/Orders");
  });
  expect(appFrames()).toEqual([baseFrame]);
  expect(frameHarness.routeHistory).not.toContain(undefined);
  expect(frameHarness.routeHistory).not.toContain("");

  // Deliberately navigating to the empty table list ("") on Thread 2 is preserved across a round-trip to Thread 3.
  await act(() => {
    frameHarness.reportRoute?.("");
  });
  expect(useAppPanelRoutes.getState().routes[secondRouteKey]).toBe("");
  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: third.id },
    }),
  );
  await vi.waitFor(() => {
    expect(baseFrame.getAttribute("data-route")).toBe("table/Tasks");
  });
  await act(() => {
    frameHarness.reportRoute?.("table/Tasks");
  });
  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: second.id },
    }),
  );
  await vi.waitFor(() => {
    expect(baseFrame.getAttribute("data-route")).toBe("");
    expect(useAppPanelRoutes.getState().routes[secondRouteKey]).toBe("");
  });

  // Switching to Thread 1 restores Thread 1's interactive table/Orders route.
  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: first.id },
    }),
  );
  await vi.waitFor(() => {
    expect(baseFrame.getAttribute("data-route")).toBe("table/Orders");
  });

  // Switching to another project unmounts Base and clears every owned routeKey.
  await act(() =>
    router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: ENVIRONMENT_ID, threadId: otherProjectThread.id },
    }),
  );
  await vi.waitFor(() => {
    expect(baseFrame.isConnected).toBe(false);
    expect(useAppPanelRoutes.getState().routes[firstRouteKey]).toBeUndefined();
    expect(useAppPanelRoutes.getState().routes[secondRouteKey]).toBeUndefined();
  });
});

it("refreshes an expired cached AppDetail once before mounting a new AppFrame and offers retry if the refreshed grant still appears expired", async () => {
  using _harness = resetFrameHarness();
  const thread = threadWithHistory("expired-grant-thread", 1);
  const expiredApp = {
    ...appDetailFixture({ projectId: PROJECT_ID, appId: "expired-check" }),
    accessExpiresAt: 1,
    entryUrl: `/api/apps/${PROJECT_ID}/expired-check/~expired/index.html`,
  };
  const freshApp = {
    ...expiredApp,
    accessExpiresAt: 4_102_444_800_000,
    entryUrl: `/api/apps/${PROJECT_ID}/expired-check/~fresh/index.html`,
  };
  let calls = 0;
  using _environment = installFakeEnvironment([thread]);
  using _details = answerRpc(WS_METHODS.appsGet, () => {
    calls += 1;
    // Call 1 (initial) and Call 2 (automatic refresh) return expired to simulate clock skew;
    // Call 3 (manual Try again) returns a fresh grant.
    return Effect.succeed(calls <= 2 ? expiredApp : freshApp);
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    desktopWorkspaceLayout: "default",
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const panel = useRightPanelStore.getState();
  using _panel = { [Symbol.dispose]: () => useRightPanelStore.setState(panel, true) };
  panel.openApp(scopeThreadRef(ENVIRONMENT_ID, thread.id), expiredApp);

  await page.viewport(1440, 900);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot provides the workspace router.
    router: false,
  });

  const retryButton = screen.getByRole("button", { name: "Try again" });
  await expect.element(retryButton).toBeVisible();
  expect(calls).toBe(2);
  expect(frameHarness.mountedEntryUrls).toEqual([]);

  await retryButton.click();
  await vi.waitFor(() => {
    const iframe = screen.container.querySelector<HTMLIFrameElement>("iframe[data-entry-url]");
    expect(iframe?.getAttribute("data-entry-url")).toBe(freshApp.entryUrl);
  });
  expect(calls).toBe(3);
  expect(frameHarness.mountedEntryUrls).not.toContain(expiredApp.entryUrl);
});
