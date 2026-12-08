/**
 * [INPUT]: AppPage rendering Base for pinned and unpinned tables inside a desktop workspace frame.
 * [OUTPUT]: Checks that the host page header hides for pinned Base tables while the desktop sidebar is open, and returns when collapsed, unpinned, or under top tabs.
 * [POS]: Browser coverage for pinned Base page-header visibility in AppPage.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import { BOTTEGA_BASE_APP_ID, EnvironmentId, ProjectId, baseTableRoute } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { SidebarProvider } from "../../components/ui/sidebar";
import { AppPage } from "./AppPage";

const state = vi.hoisted(() => ({
  baseTablePins: ["Ledger"] as string[],
  emitStatus: undefined as
    | ((status: "loading" | "ready" | "failed" | "navigated") => void)
    | undefined,
}));

vi.mock("./AppFrame", () => ({
  AppFrame: ({
    app,
    onStatusChange,
  }: {
    app: { appId: string };
    onStatusChange?: (status: "loading" | "ready" | "failed" | "navigated") => void;
  }) => {
    state.emitStatus = onStatusChange;
    return <div data-testid="app-frame" data-app-id={app.appId} />;
  },
}));
vi.mock("./AppProblem", () => ({
  AppProblemIndicator: () => null,
  appReloadKey: () => "reload-key",
}));
vi.mock("./appNavigation", async () => {
  const { appDetailFixture } = await import("./appFixtures.ts");
  return {
    AppMenu: () => <button type="button">App options</button>,
    useAppDetail: (app: { appId: string }) => ({
      target: null,
      detail: {
        data: {
          ...appDetailFixture(app),
          builtIn: app.appId === BOTTEGA_BASE_APP_ID,
          baseTablePins: state.baseTablePins,
        },
      },
    }),
    useAppSidebarToggle: (_app: unknown, _env: unknown, route?: string) => {
      const table = route?.startsWith("table/") ? decodeURIComponent(route.slice(6)) : undefined;
      return {
        visible: table !== undefined,
        available: table !== undefined,
        added: table !== undefined && state.baseTablePins.includes(table),
        toggle: vi.fn(),
      };
    },
  };
});
vi.mock("./appRpc", async () => {
  const { AsyncResult, Atom } = await import("effect/reactivity");
  return {
    appErrors: () => Atom.make(AsyncResult.success({ errors: [], recentCalls: [] })),
    runAppCommand: vi.fn(),
    getAppAccess: vi.fn(),
  };
});

const environmentId = EnvironmentId.make("environment-1");
const baseApp = { projectId: ProjectId.make("project-1"), appId: BOTTEGA_BASE_APP_ID };

function FramedBasePage({
  route,
  sidebarState = "expanded",
  topTabs = false,
}: {
  route: string;
  sidebarState?: "expanded" | "collapsed";
  topTabs?: boolean;
}) {
  return (
    <div
      data-workspace-frame="card"
      data-sidebar-state={sidebarState}
      {...(topTabs ? { "data-workspace-top-tabs": "true" } : {})}
    >
      <SidebarProvider defaultOpen={sidebarState === "expanded"}>
        <AppPage app={baseApp} environmentId={environmentId} route={route} />
      </SidebarProvider>
    </div>
  );
}

it("hides the page header for a pinned Base table when the desktop sidebar is open, and restores it otherwise", async () => {
  await page.viewport(1280, 800);
  state.baseTablePins = ["Ledger"];

  await using screen = await render(<FramedBasePage route={baseTableRoute("Ledger")} />);
  const header = () => screen.container.querySelector("header")!;
  expect(header()).not.toBeNull();
  expect(getComputedStyle(header()).display).toBe("none");

  // Collapsing the sidebar brings the header back so floating window/sidebar controls have clearance.
  await screen.rerender(
    <FramedBasePage route={baseTableRoute("Ledger")} sidebarState="collapsed" />,
  );
  expect(getComputedStyle(header()).display).toBe("flex");

  // Top-tab mode keeps the header visible because there is no sidebar row App menu.
  await screen.rerender(<FramedBasePage route={baseTableRoute("Ledger")} topTabs />);
  expect(getComputedStyle(header()).display).toBe("flex");

  // Navigating to an unpinned table shows the header again.
  await screen.rerender(<FramedBasePage route={baseTableRoute("Budget")} />);
  expect(getComputedStyle(header()).display).toBe("flex");

  // Back on the pinned table, an iframe load or bridge failure restores the header so navigation stays reachable.
  await screen.rerender(<FramedBasePage route={baseTableRoute("Ledger")} />);
  expect(getComputedStyle(header()).display).toBe("none");
  await act(() => {
    state.emitStatus?.("failed");
  });
  expect(getComputedStyle(header()).display).toBe("flex");
  // Starting a retry returns to "loading"; keep the header visible until the replacement iframe reports "ready".
  await act(() => {
    state.emitStatus?.("loading");
  });
  expect(getComputedStyle(header()).display).toBe("flex");
  await act(() => {
    state.emitStatus?.("ready");
  });
  expect(getComputedStyle(header()).display).toBe("none");
  await act(() => {
    state.emitStatus?.("navigated");
  });
  expect(getComputedStyle(header()).display).toBe("flex");
});
