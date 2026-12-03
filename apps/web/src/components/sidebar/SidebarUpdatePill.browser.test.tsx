/**
 * [INPUT]: The sidebar update control, desktop update events, and machine update fixtures.
 * [OUTPUT]: Browser coverage of update discovery, dialog layout, focus, and upgrade actions.
 * [POS]: Regression tests for the sidebar software update entry point.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId, type DesktopUpdateState } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render, stubGlobal } from "../../../test/render";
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

const RELEASE_NOTES: DesktopUpdateState["releaseNotes"] = [
  { version: "0.0.50-nightly.2", items: ["Faster sidebar."], totalItems: 1 },
];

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

const releaseNotes = () => document.querySelector('[aria-label="Update release notes"]');

describe("SidebarUpdatePill availability", () => {
  it("hides the desktop update button without a feed", async () => {
    setup(NO_UPDATE_FEED);
    await using screen = await render(<SidebarUpdatePill />);
    const updateButton = screen.getByRole("button", {
      name: /Updates unavailable|Check for updates/,
    });
    await expect.element(updateButton).not.toBeInTheDocument();

    await publish({ ...NO_UPDATE_FEED, enabled: true, status: "idle", message: null });
    await expect.element(updateButton).toBeEnabled();

    await publish(NO_UPDATE_FEED);
    await expect.element(updateButton).not.toBeInTheDocument();
  });
});

describe("SidebarUpdatePill release notes", () => {
  it("closes when the release notes stop applying", async () => {
    setup(nightlyUpdate(RELEASE_NOTES));
    await using _screen = await render(<SidebarUpdatePill />);
    await userEvent.tab();
    await vi.waitFor(() => expect(releaseNotes()).not.toBeNull());

    await publish(nightlyUpdate([]));
    await vi.waitFor(() => expect(releaseNotes()).toBeNull());
  });

  it("opens when release notes arrive while the trigger has keyboard focus", async () => {
    setup(nightlyUpdate([]));
    await using _screen = await render(<SidebarUpdatePill />);
    await userEvent.tab();
    expect(releaseNotes()).toBeNull();

    await publish(
      nightlyUpdate([
        {
          version: "0.0.50-nightly.2",
          items: ["**One-time tasks.** Pick a date."],
          totalItems: 1,
          stats: "3 changes from 2 contributors",
          footer: "Plus 2 more bug fixes.",
        },
      ]),
    );
    await expect.element(page.getByText("One-time tasks.", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Plus 2 more bug fixes.")).toBeVisible();
  });

  it("names the app update and its age while other machines have updates", async () => {
    using _now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-01T22:30:00Z"));
    setup(
      {
        ...nightlyUpdate([{ ...RELEASE_NOTES[0]!, releasedAt: "2026-12-01T17:25:38.754Z" }]),
        status: "downloaded",
        downloadedVersion: "0.0.50-nightly.2",
      },
      [serverTarget("Development server")],
    );
    await using _screen = await render(<SidebarUpdatePill />);
    await userEvent.tab();

    await expect.element(page.getByText("Update ready to install")).toBeVisible();
    await expect.element(page.getByText("0.0.50-nightly.2 · 5h ago")).toBeVisible();
    expect(releaseNotes()?.textContent).not.toContain("Update everything");
  });
});

describe("SidebarUpdatePill upgrade list", () => {
  it("opens known updates without rescanning and keeps the dialog still as results arrive", async () => {
    setup(NO_UPDATE_FEED, [serverTarget("Development server")]);
    await using screen = await render(<SidebarUpdatePill />);
    const button = screen.getByRole("button", { name: "Software updates" });
    const list = page.getByRole("dialog", { name: "Software updates" });
    const bounds = () => {
      const popup = list.element() as HTMLElement;
      return { top: popup.offsetTop, height: popup.offsetHeight };
    };

    await userEvent.click(button);
    await expect
      .element(list.getByRole("button", { name: /Upgrade.*Development server/ }))
      .toBeVisible();
    const opened = bounds();
    expect(mocks.checkProviders).not.toHaveBeenCalled();

    await publish(nightlyUpdate([]));
    await expect
      .element(list.getByRole("button", { name: "Download Bottega" }))
      .toBeInTheDocument();
    expect(bounds()).toEqual(opened);
    await userEvent.keyboard("{Escape}");
    await expect.element(list).not.toBeInTheDocument();

    await userEvent.click(button);
    await expect.element(list.getByRole("button", { name: "Download Bottega" })).toBeVisible();
    expect(bounds().height).toBeGreaterThan(opened.height);
    expect(mocks.checkProviders).not.toHaveBeenCalled();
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
    await userEvent.click(chosen);
    const confirmation = page.getByRole("dialog", { name: /Upgrade Bottega/ });
    await expect.element(confirmation.getByText(/Development server.*restart/)).toBeVisible();
    await expect.element(confirmation.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(chosen).toHaveFocus();
    expect(mocks.updateServer).not.toHaveBeenCalled();

    await userEvent.click(chosen);
    await userEvent.click(confirmation.getByRole("button", { name: "Continue upgrade" }));
    await expect.element(list.getByText("Upgrading…")).toBeVisible();
    await expect.element(other).toBeEnabled();
    expect(mocks.updateServer).toHaveBeenCalledExactlyOnceWith(first);

    await act(() => update.resolve({ status: "updated" }));
    await expect.element(list.getByText("Upgraded", { exact: true })).toBeVisible();
  });
});
