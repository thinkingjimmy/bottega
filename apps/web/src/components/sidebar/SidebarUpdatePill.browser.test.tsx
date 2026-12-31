/**
 * [INPUT]: The sidebar update control, desktop update events, and machine update fixtures.
 * [OUTPUT]: Browser coverage of update discovery, dialog layout, focus, and upgrade actions.
 * [POS]: Regression tests for the sidebar software update entry point.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import type { CSSProperties } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render, stubGlobal } from "../../../test/render";
import { Sidebar, SidebarProvider } from "../ui/sidebar";
import { SidebarChromeFooter } from "./SidebarChrome";
import { SidebarUpdatePill } from "./SidebarUpdatePill";
import type { ServerUpdateOutcome, ServerUpdateTarget } from "../ServerUpdateAction";
import type { UpdateEverythingMachine } from "./updateEverything.logic";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    update: null as DesktopUpdateState | null,
    servers: [] as ReadonlyArray<ServerUpdateTarget>,
    machines: [] as ReadonlyArray<UpdateEverythingMachine>,
    checkProviders: vi.fn<() => Promise<void>>(),
    updateServer: vi.fn<(target: ServerUpdateTarget) => Promise<ServerUpdateOutcome>>(),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => {
      for (const listener of listeners) listener();
    },
  };
});
vi.mock("../../state/desktopUpdate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/desktopUpdate")>()),
  useDesktopUpdateState: (await import("react")).useSyncExternalStore.bind(
    null,
    mocks.subscribe,
    () => mocks.update,
  ),
}));
vi.mock("../../env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../env")>()),
  isElectron: true,
}));
vi.mock("./useUpdateEverything", () => ({
  useUpdateEverything: () => ({ machines: [] }),
  useUpdateTargets: () => ({
    machines: mocks.machines,
    servers: mocks.servers,
    skipped: [],
    providers: { machines: [], updatingEnvironmentIds: new Set() },
  }),
}));
vi.mock("../ServerUpdateAction", () => ({ useServerUpdate: () => mocks.updateServer }));
vi.mock("../ProviderUpdatesAction", () => ({
  useCheckProviderUpdates: () => mocks.checkProviders,
}));

function nightlyUpdate(releaseNotes: DesktopUpdateState["releaseNotes"]): DesktopUpdateState {
  return {
    enabled: true,
    status: "available",
    channel: "nightly",
    currentVersion: "0.0.50-nightly.1",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
    availableVersion: "0.0.50-nightly.2",
    downloadedVersion: null,
    releaseNotes,
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
  };
}

const NO_UPDATE_FEED: DesktopUpdateState = {
  ...nightlyUpdate([]),
  enabled: false,
  status: "disabled",
  availableVersion: null,
  message: "Automatic updates are not available because no update feed is configured.",
};

function setup(update: DesktopUpdateState | null, servers: ReadonlyArray<ServerUpdateTarget> = []) {
  mocks.update = update;
  mocks.servers = servers;
  mocks.machines = servers.map((server) => ({
    environmentId: server.environmentId,
    label: server.serverLabel,
    serverConfig: null,
    connected: true,
    hostedByThisApp: false,
    canMaintain: true,
    updateState: { status: "idle" },
  }));
  mocks.updateServer.mockReset();
  mocks.checkProviders.mockReset().mockResolvedValue(undefined);
}

const serverTarget = (label: string): ServerUpdateTarget => ({
  environmentId: EnvironmentId.make(label),
  serverLabel: label,
  selfUpdate: "boot-service",
  targetVersion: "0.1.11",
});

function publish(update: DesktopUpdateState | null) {
  return act(() => {
    mocks.update = update;
    mocks.notify();
  });
}

describe("SidebarUpdatePill availability", () => {
  // bottega: The unified sidebar update anchor stays hidden while idle and appears only when an update is offered.
  it("hides the desktop update button without an available update and shows it once offered", async () => {
    setup(NO_UPDATE_FEED);
    await using screen = await render(<SidebarUpdatePill />);
    const anyUpdateButton = screen.getByRole("button", {
      name: /Updates unavailable|Check for updates|Software updates/,
    });
    await expect.element(anyUpdateButton).not.toBeInTheDocument();

    await publish({ ...NO_UPDATE_FEED, enabled: true, status: "idle", message: null });
    await expect.element(anyUpdateButton).not.toBeInTheDocument();

    await publish(nightlyUpdate([]));
    await expect.element(screen.getByRole("button", { name: "Software updates" })).toBeEnabled();

    await publish(NO_UPDATE_FEED);
    await expect.element(anyUpdateButton).not.toBeInTheDocument();
  });
});

describe("SidebarUpdatePill upgrade list", () => {
  // bottega: Let SoftwareUpdatesDialog grow to fit arriving rows and scroll only past viewport height.
  it("opens known updates without rescanning and grows to fit arriving results before scrolling", async () => {
    setup(NO_UPDATE_FEED, [serverTarget("Development server")]);
    await using screen = await render(<SidebarUpdatePill />);
    const button = screen.getByRole("button", { name: "Software updates" });
    const list = page.getByRole("dialog", { name: "Software updates" });
    const metrics = () => {
      const popup = list.element() as HTMLElement;
      const viewport = popup.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
      return {
        height: popup.offsetHeight,
        clientHeight: viewport.clientHeight,
        scrollHeight: viewport.scrollHeight,
        overflowEnd: viewport.hasAttribute("data-overflow-y-end"),
      };
    };

    await userEvent.click(button);
    await expect
      .element(list.getByRole("button", { name: /Upgrade.*Development server/ }))
      .toBeVisible();
    const opened = metrics();
    expect(opened.scrollHeight).toBeLessThanOrEqual(opened.clientHeight);
    expect(mocks.checkProviders).not.toHaveBeenCalled();

    await publish(nightlyUpdate([]));
    await expect.element(list.getByRole("button", { name: "Download Bottega" })).toBeVisible();
    await expect
      .element(list.getByRole("button", { name: /Upgrade.*Development server/ }))
      .toBeVisible();
    const expanded = metrics();
    expect(expanded.height).toBeGreaterThan(opened.height);
    expect(expanded.scrollHeight).toBeLessThanOrEqual(expanded.clientHeight);
    await userEvent.keyboard("{Escape}");
    await expect.element(list).not.toBeInTheDocument();

    await userEvent.click(button);
    await expect.element(list.getByRole("button", { name: "Download Bottega" })).toBeVisible();
    expect(metrics().height).toBe(expanded.height);
    expect(metrics().scrollHeight).toBeLessThanOrEqual(metrics().clientHeight);
    expect(mocks.checkProviders).not.toHaveBeenCalled();

    mocks.servers = [
      serverTarget("Development server"),
      ...Array.from({ length: 24 }, (_, index) => serverTarget(`Build server ${index + 1}`)),
    ];
    await publish(nightlyUpdate([]));
    await expect
      .element(list.getByRole("button", { name: /Upgrade.*Build server 1$/ }))
      .toBeVisible();
    await vi.waitFor(() => {
      const overflowed = metrics();
      expect(overflowed.height).toBeGreaterThan(expanded.height);
      expect(overflowed.height).toBeLessThanOrEqual(window.innerHeight);
      expect(overflowed.scrollHeight).toBeGreaterThan(overflowed.clientHeight);
      expect(overflowed.overflowEnd).toBe(true);
    });
  });

  it("does not refocus the update button after a pointer close", async () => {
    setup(NO_UPDATE_FEED, [serverTarget("Development server")]);
    await using screen = await render(<SidebarUpdatePill />);
    const button = screen.getByRole("button", { name: "Software updates" });
    await userEvent.click(button);
    const list = page.getByRole("dialog", { name: "Software updates" });
    await expect.element(list).toBeVisible();

    await userEvent.click(list.getByRole("button", { name: "Close" }));
    await expect.element(list).not.toBeInTheDocument();
    expect(document.activeElement).not.toBe(button.element());
  });

  it("returns focus to the update button after Escape", async () => {
    setup(null, [serverTarget("Development server")]);
    await using screen = await render(<SidebarUpdatePill />);
    const button = screen.getByRole("button", { name: "Software updates" });
    await userEvent.click(button);
    await expect.element(page.getByRole("dialog", { name: "Software updates" })).toBeVisible();

    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(document.activeElement).toBe(button.element()));
  });

  it("checks this app too when it has no update on offer", async () => {
    const upToDate: DesktopUpdateState = {
      ...nightlyUpdate([]),
      status: "up-to-date",
      availableVersion: null,
    };
    const checkForUpdate = vi.fn(async () => ({ checked: true, state: upToDate }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });
    setup(upToDate, [serverTarget("Development server")]);
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Software updates" }));

    await expect.element(page.getByRole("dialog", { name: "Software updates" })).toBeVisible();
    expect(checkForUpdate).toHaveBeenCalledOnce();
  });

  it("confirms and starts only the chosen machine upgrade", async () => {
    const first = serverTarget("Development server");
    const second = serverTarget("Build server");
    setup(null, [first, second]);
    const update = Promise.withResolvers<ServerUpdateOutcome>();
    mocks.updateServer.mockReturnValue(update.promise);
    await using screen = await render(<SidebarUpdatePill />);
    await userEvent.click(screen.getByRole("button", { name: "Software updates" }));
    const list = page.getByRole("dialog", { name: "Software updates" });
    const chosen = list.getByRole("button", { name: /Upgrade.*Development server/ });
    const other = list.getByRole("button", { name: /Upgrade.*Build server/ });
    // bottega: Server upgrades confirm inline in the row rather than opening a popover.
    await userEvent.click(chosen);
    await expect
      .element(list.getByText("Server will restart. Running threads may stop."))
      .toBeVisible();
    await expect.element(list.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await expect.element(other).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(list).toBeVisible();
    await expect.element(chosen).toHaveFocus();
    expect(mocks.updateServer).not.toHaveBeenCalled();

    // Clicking Cancel disarms and returns focus to Upgrade.
    await userEvent.click(chosen);
    await userEvent.click(list.getByRole("button", { name: "Cancel" }));
    await expect.element(chosen).toHaveFocus();
    expect(mocks.updateServer).not.toHaveBeenCalled();

    // Tabbing between Cancel and Restart stays armed; tabbing out of the row disarms it.
    await userEvent.click(chosen);
    const confirmChosen = list.getByRole("button", {
      name: /Restart and upgrade.*Development server/,
    });
    await userEvent.keyboard("{Tab}");
    await expect.element(confirmChosen).toHaveFocus();
    await expect
      .element(list.getByText("Server will restart. Running threads may stop."))
      .toBeVisible();
    await userEvent.keyboard("{Tab}");
    await expect.element(other).toHaveFocus();
    await expect
      .element(list.getByText("Server will restart. Running threads may stop."))
      .not.toBeInTheDocument();

    // Arming another machine disarms the previous row without dropping the click.
    await userEvent.click(chosen);
    await userEvent.click(other);
    await expect
      .element(list.getByRole("button", { name: /Restart and upgrade.*Build server/ }))
      .toBeVisible();
    await expect.element(chosen).toBeVisible();

    await userEvent.click(chosen);
    await userEvent.click(confirmChosen);
    await expect.element(list.getByText("Upgrading…")).toBeVisible();
    await expect.element(other).toBeEnabled();
    expect(mocks.updateServer).toHaveBeenCalledExactlyOnceWith(first);

    await act(() => update.resolve({ status: "updated" }));
    await expect.element(list.getByText("Upgraded", { exact: true })).toBeVisible();
  });

  it("still surfaces the update button for remote or provider updates when desktop updates are disabled", async () => {
    const disabled: DesktopUpdateState = {
      ...nightlyUpdate([]),
      enabled: false,
      status: "disabled",
      availableVersion: null,
      message: "Automatic updates on Linux require the AppImage or the .deb package.",
    };
    const checkForUpdate = vi.fn(async () => ({ checked: false, state: disabled }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });
    setup(disabled, [serverTarget("Development server")]);
    await using screen = await render(<SidebarUpdatePill />);

    const button = screen.getByRole("button", { name: "Software updates" });
    await expect.element(button).toBeVisible();
    await userEvent.click(button);

    const list = page.getByRole("dialog", { name: "Software updates" });
    await expect
      .element(list.getByRole("button", { name: /Upgrade.*Development server/ }))
      .toBeVisible();
    expect(checkForUpdate).not.toHaveBeenCalled();
  });
});

describe("SidebarChromeFooter at the narrowest sidebar", () => {
  it("keeps every footer button inside a narrow sidebar", async () => {
    await page.viewport(1280, 800);
    setup(nightlyUpdate([]), [serverTarget("Development server")]);
    await using screen = await render(
      <SidebarProvider style={{ "--sidebar-width": "13rem" } as CSSProperties}>
        <Sidebar>
          <SidebarChromeFooter isElectron />
        </Sidebar>
      </SidebarProvider>,
    );
    const updateButton = screen.getByRole("button", { name: "Software updates" });
    await expect.element(updateButton).toBeVisible();
    const footer = updateButton.element().closest('[data-sidebar="footer"]')!;
    const buttons = Array.from(footer.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    for (const button of buttons) {
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
        footer.getBoundingClientRect().right,
      );
    }
  });
});
