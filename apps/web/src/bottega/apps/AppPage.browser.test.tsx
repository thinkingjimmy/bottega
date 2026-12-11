/**
 * [INPUT]: AppPage rendering Base for pinned and unpinned tables inside a desktop workspace frame.
 * [OUTPUT]: Checks that the host page header hides for pinned Base tables while the desktop sidebar is open, and returns when collapsed, unpinned, or under top tabs.
 * [POS]: Browser coverage for pinned Base page-header visibility in AppPage.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";

import {
  BOTTEGA_BASE_APP_ID,
  EnvironmentId,
  ProjectId,
  baseTableRoute,
  type BaseHeader,
  type BasePinState,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { SidebarProvider } from "../../components/ui/sidebar";
import { AppPage } from "./AppPage";

const state = vi.hoisted(() => ({
  baseTablePins: ["Ledger"] as string[],
  togglePin: vi.fn(),
  emitStatus: undefined as
    | ((status: "loading" | "ready" | "failed" | "navigated") => void)
    | undefined,
  emitHeader: undefined as ((header: BaseHeader) => void) | undefined,
  emitRoute: undefined as ((route: string) => void) | undefined,
  framePin: undefined as BasePinState | undefined,
  frameOnTogglePin: undefined as (() => Promise<void> | void) | undefined,
  openMenuSignal: 0,
  backSignal: 0,
}));

vi.mock("./AppFrame", () => ({
  AppFrame: ({
    app,
    pin,
    openMenuSignal = 0,
    backSignal = 0,
    onHeader,
    onTogglePin,
    reportRoute,
    onStatusChange,
  }: {
    app: { appId: string };
    pin?: BasePinState;
    openMenuSignal?: number;
    backSignal?: number;
    onHeader?: (header: BaseHeader) => void;
    onTogglePin?: () => Promise<void> | void;
    reportRoute?: (route: string) => void;
    onStatusChange?: (status: "loading" | "ready" | "failed" | "navigated") => void;
  }) => {
    state.emitStatus = onStatusChange;
    state.emitHeader = onHeader;
    state.emitRoute = reportRoute;
    state.framePin = pin;
    state.frameOnTogglePin = onTogglePin;
    state.openMenuSignal = openMenuSignal;
    state.backSignal = backSignal;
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
        toggle: state.togglePin,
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
  fromSpace,
}: {
  route: string;
  sidebarState?: "expanded" | "collapsed";
  topTabs?: boolean;
  fromSpace?: boolean;
}) {
  return (
    <div
      data-workspace-frame="card"
      data-sidebar-state={sidebarState}
      {...(topTabs ? { "data-workspace-top-tabs": "true" } : {})}
    >
      <SidebarProvider defaultOpen={sidebarState === "expanded"}>
        <AppPage
          app={baseApp}
          environmentId={environmentId}
          route={route}
          {...(fromSpace !== undefined ? { fromSpace } : {})}
        />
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

  // Opening even a pinned Base table from Space keeps the lightweight Space back bar visible.
  await screen.rerender(<FramedBasePage route={baseTableRoute("Ledger")} fromSpace />);
  await act(() => {
    state.emitStatus?.("ready");
  });
  expect(getComputedStyle(header()).display).toBe("flex");
  await expect.element(screen.getByRole("link", { name: "Space" })).toBeVisible();
});

it("renders one merged header and forwards pin, More, and Back on narrow mobile web Base", async () => {
  await page.viewport(390, 844);
  state.baseTablePins = ["Ledger"];
  state.togglePin.mockReset();

  await using screen = await render(<FramedBasePage route="" />);
  await act(() => {
    state.emitRoute?.(baseTableRoute("Ledger"));
    state.emitHeader?.({ title: "Ledger", subtitle: "2 rows", narrow: true });
  });

  const headers = screen.container.querySelectorAll("header");
  expect(headers).toHaveLength(1);
  expect(headers[0]?.dataset.baseMobileHeader).toBe("merged");
  await expect.element(screen.getByRole("heading", { name: "Ledger" })).toBeVisible();
  await expect.element(screen.getByText("2 rows")).toBeVisible();
  expect(state.framePin).toEqual({ canToggle: true, pinned: true });
  await state.frameOnTogglePin?.();
  expect(state.togglePin).toHaveBeenCalledTimes(1);

  await userEvent.click(screen.getByRole("button", { name: "More actions" }));
  expect(state.openMenuSignal).toBe(1);
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(state.backSignal).toBe(1);

  await act(() => {
    state.emitStatus?.("loading");
  });
  expect(screen.container.querySelector("header")?.dataset.baseMobileHeader).toBeUndefined();

  await act(() => {
    state.emitStatus?.("ready");
    state.emitHeader?.({ title: "Ledger", subtitle: "2 rows", narrow: true });
  });
  expect(screen.container.querySelector("header")?.dataset.baseMobileHeader).toBe("merged");

  await act(() => {
    state.emitStatus?.("failed");
  });
  expect(screen.container.querySelector("header")?.dataset.baseMobileHeader).toBeUndefined();
});
