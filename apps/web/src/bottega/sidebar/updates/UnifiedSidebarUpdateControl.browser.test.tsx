/**
 * [INPUT]: SidebarUpdatePill with desktop check results, live update events, and server and provider fixtures.
 * [OUTPUT]: Browser coverage of fixed geometry, L1 hover enter/leave, Auto-Peek dedup, Hub retry confirmation, inline provider upgrade confirmation, scoped navigation, and toast fallback.
 * [POS]: Browser regression suite for the unified Option C sidebar update experience.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import { serverUpdateStateAtom } from "@t3tools/client-runtime/state/server";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopBridge, DesktopUpdateState } from "@t3tools/contracts/ipc";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import type { ProviderUpdateCandidate } from "@t3tools/client-runtime/provider-update-all";
import type { ServerUpdateOutcome, ServerUpdateTarget } from "~/components/ServerUpdateAction";
import {
  confirmAndInstallLocalUpdate,
  SidebarUpdatePill,
} from "~/components/sidebar/SidebarUpdatePill";
import { useRefreshOfferedDesktopUpdate } from "./checkForDesktopUpdate";
import type { UpdateEverythingMachine } from "~/components/sidebar/updateEverything.logic";
import {
  readUpdateEverythingRun,
  setUpdateEverythingRun,
  showUpdateEverythingResult,
  waitForUpdateRestart,
} from "~/components/sidebar/updateEverythingRun";
import { SidebarProvider, SidebarTrigger } from "~/components/ui/sidebar";
import { toastManager } from "~/components/ui/toast";
import { confirmDialogsFor } from "~/confirmDialog";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { act, fakeTimers, render, stubGlobal } from "../../../../test/render";
import {
  isSidebarUpdateAnchorVisible,
  recordServerUpdateOutcome,
  resetSidebarUpdateSurface,
} from "./sidebarUpdateSurface";

const LOCAL_ENV = EnvironmentId.make("local-mac");
const REMOTE_ENV = EnvironmentId.make("remote-mini");
const FIXED_EPOCH = Date.parse("2026-12-10T10:10:00.000Z");

const mocks = vi.hoisted(() => {
  const desktopListeners = new Set<() => void>();
  const providerListeners = new Set<() => void>();
  return {
    desktop: null as DesktopUpdateState | null,
    machines: [] as ReadonlyArray<UpdateEverythingMachine>,
    servers: [] as ReadonlyArray<ServerUpdateTarget>,
    providerMachines: [] as ReadonlyArray<{
      readonly environmentId: EnvironmentId;
      readonly label: string;
      readonly candidates: ReadonlyArray<ProviderUpdateCandidate>;
    }>,
    providersByEnvironment: new Map<EnvironmentId, ReadonlyArray<ServerProvider>>(),
    updateOneProvider:
      vi.fn<(environmentId: EnvironmentId, instanceId: ProviderInstanceId) => Promise<boolean>>(),
    updateServer: vi.fn<(target: ServerUpdateTarget) => Promise<ServerUpdateOutcome>>(),
    checkProviders: vi.fn<() => Promise<void>>(),
    subscribeDesktop: (listener: () => void) => {
      desktopListeners.add(listener);
      return () => desktopListeners.delete(listener);
    },
    subscribeProviders: (listener: () => void) => {
      providerListeners.add(listener);
      return () => providerListeners.delete(listener);
    },
    notifyDesktop: () => {
      for (const listener of desktopListeners) listener();
    },
    notifyProviders: () => {
      for (const listener of providerListeners) listener();
    },
  };
});

vi.mock("~/state/desktopUpdate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/state/desktopUpdate")>()),
  useDesktopUpdateState: (await import("react")).useSyncExternalStore.bind(
    null,
    mocks.subscribeDesktop,
    () => mocks.desktop,
  ),
}));
vi.mock("~/state/environments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/state/environments")>()),
  useEnvironmentProviders: (await import("react")).useSyncExternalStore.bind(
    null,
    mocks.subscribeProviders,
    () => mocks.providersByEnvironment,
  ),
}));
vi.mock("~/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/env")>()),
  isElectron: true,
}));
vi.mock("~/components/sidebar/useUpdateEverything", () => ({
  useUpdateEverything: () => ({ machines: mocks.machines }),
  useUpdateTargets: () => ({
    machines: mocks.machines,
    servers: mocks.servers,
    skipped: [],
    providers: {
      machines: mocks.providerMachines,
      updatingEnvironmentIds: new Set(),
      updateOne: mocks.updateOneProvider,
    },
  }),
}));
vi.mock("~/components/ServerUpdateAction", () => ({
  useServerUpdate: () => mocks.updateServer,
}));
vi.mock("~/components/ProviderUpdatesAction", () => ({
  useCheckProviderUpdates: () => mocks.checkProviders,
}));

function makeDesktop(overrides: Partial<DesktopUpdateState> = {}): DesktopUpdateState {
  return {
    enabled: true,
    status: "idle",
    channel: "latest",
    currentVersion: "0.1.24",
    hostArch: "arm64",
    appArch: "arm64",
    runningUnderArm64Translation: false,
    availableVersion: null,
    downloadedVersion: null,
    releaseNotes: [],
    omittedReleaseCount: 0,
    downloadPercent: null,
    checkedAt: null,
    message: null,
    errorContext: null,
    canRetry: false,
    ...overrides,
  };
}

function makeProviderCandidate(
  driver: "claudeAgent" | "codex",
  overrides: Partial<ServerProvider> = {},
): ProviderUpdateCandidate {
  return {
    instanceId: ProviderInstanceId.make(driver),
    driver: ProviderDriverKind.make(driver),
    enabled: true,
    installed: true,
    version: "2.1.300",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-12-10T10:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    versionAdvisory: {
      status: "behind_latest",
      currentVersion: "2.1.300",
      latestVersion: "2.1.304",
      updateCommand: "npm i -g claude",
      canUpdate: true,
      checkedAt: "2026-12-10T10:00:00.000Z",
      message: "Update available.",
    },
    ...overrides,
  } as ProviderUpdateCandidate;
}

// userEvent.click advances fake timers in real time while Playwright waits, and expect.element
// retries advance the fake clock too, so a slow runner can burn the 3s disarm timeout inside one
// arm-confirm pair. A synchronous press dispatches the same events a click produces — the rows
// disarm on outside pointerdown — in one tick, with no fake time spent and no polling in between.
function press(element: HTMLElement): void {
  const init = { bubbles: true, cancelable: true, button: 0, pointerId: 1, isPrimary: true };
  element.dispatchEvent(new PointerEvent("pointerdown", init));
  element.dispatchEvent(new PointerEvent("pointerup", init));
  element.click();
}

function acquireFixture(): Disposable {
  mocks.desktop = makeDesktop();
  mocks.servers = [];
  mocks.providerMachines = [];
  mocks.machines = [
    {
      environmentId: LOCAL_ENV,
      label: "MacBook Pro",
      serverConfig: null,
      connected: true,
      hostedByThisApp: true,
      canMaintain: true,
      updateState: { status: "idle" },
    },
    {
      environmentId: REMOTE_ENV,
      label: "Mac mini",
      serverConfig: null,
      connected: true,
      hostedByThisApp: false,
      canMaintain: true,
      updateState: { status: "idle" },
    },
  ];
  mocks.providersByEnvironment = new Map();
  mocks.updateOneProvider.mockReset().mockResolvedValue(true);
  mocks.updateServer.mockReset().mockResolvedValue({ status: "updated" });
  mocks.checkProviders.mockReset().mockResolvedValue(undefined);
  setUpdateEverythingRun(() => null);
  appAtomRegistry.set(serverUpdateStateAtom(LOCAL_ENV), { status: "idle" });
  appAtomRegistry.set(serverUpdateStateAtom(REMOTE_ENV), { status: "idle" });
  window.localStorage.removeItem("t3code:dismissed-manual-update");
  resetSidebarUpdateSurface();
  return {
    [Symbol.dispose]: () => {
      setUpdateEverythingRun(() => null);
      appAtomRegistry.set(serverUpdateStateAtom(LOCAL_ENV), { status: "idle" });
      appAtomRegistry.set(serverUpdateStateAtom(REMOTE_ENV), { status: "idle" });
      window.localStorage.removeItem("t3code:dismissed-manual-update");
      resetSidebarUpdateSurface();
    },
  };
}

describe("UnifiedSidebarUpdateControl", () => {
  it("stays hidden when idle or quietly checking, surfaces for updates, and keeps an existing offer visible during a refresh", async () => {
    using _fixture = acquireFixture();
    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <ul>
          <SidebarUpdatePill />
        </ul>
      </RegistryContext.Provider>,
    );

    const anchorSelector = '[data-sidebar-update-anchor="true"]';
    expect(screen.container.querySelector(anchorSelector)).toBeNull();

    for (const quietState of [
      makeDesktop({ status: "up-to-date" }),
      makeDesktop({ status: "checking" }),
      makeDesktop({
        status: "error",
        errorContext: "check",
        message: "Connection closed",
        canRetry: true,
      }),
    ]) {
      await act(() => {
        mocks.desktop = quietState;
        mocks.notifyDesktop();
      });
      expect(screen.container.querySelector(anchorSelector)).toBeNull();
    }

    await act(() => {
      mocks.desktop = makeDesktop({
        status: "downloaded",
        availableVersion: "0.1.25",
        downloadedVersion: "0.1.25",
        downloadPercent: 100,
      });
      mocks.notifyDesktop();
    });
    const anchor = screen.container.querySelector<HTMLButtonElement>(anchorSelector);
    expect(anchor?.getAttribute("data-update-glyph")).toBe("downloaded");

    // Quietly refreshing an existing downloaded offer keeps the anchor mounted without flickering out.
    await act(() => {
      mocks.desktop = makeDesktop({
        status: "checking",
        availableVersion: "0.1.25",
        downloadedVersion: "0.1.25",
        downloadPercent: 100,
      });
      mocks.notifyDesktop();
    });
    expect(
      screen.container
        .querySelector<HTMLButtonElement>(anchorSelector)
        ?.getAttribute("data-update-glyph"),
    ).toBe("checking");

    await act(() => {
      mocks.desktop = makeDesktop({ status: "up-to-date" });
      mocks.notifyDesktop();
    });
    expect(screen.container.querySelector(anchorSelector)).toBeNull();
  });

  it("opens L1 hover preview on hover, stays open inside preview, and closes when pointer leaves", async () => {
    using _fixture = acquireFixture();
    mocks.desktop = makeDesktop({
      status: "downloading",
      availableVersion: "0.1.25",
      downloadPercent: 62,
    });

    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <div className="flex items-center justify-between p-12">
          <button type="button">Outside target</button>
          <ul>
            <SidebarUpdatePill />
          </ul>
        </div>
      </RegistryContext.Provider>,
    );

    const anchor = screen.getByRole("button", { name: "Downloading update (62%)" });
    await userEvent.hover(anchor);
    const preview = page.getByText("Downloading 62%");
    await expect.element(preview).toBeVisible();

    await userEvent.hover(preview);
    await expect.element(preview).toBeVisible();

    await userEvent.hover(screen.getByRole("button", { name: "Outside target" }));
    await expect.element(preview).not.toBeInTheDocument();
  });

  it("keeps a fixed 32x32 anchor with numeric countdown, auto-peeks without stealing focus, and postpones on Later", async () => {
    using _fixture = acquireFixture();
    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <div className="flex w-[260px] items-center gap-2 p-2">
          <input aria-label="Composer" type="text" />
          <ul className="flex min-w-0 flex-1 items-center">
            <SidebarUpdatePill />
          </ul>
        </div>
      </RegistryContext.Provider>,
    );

    const composer = screen.getByRole("textbox", { name: "Composer" });
    await userEvent.click(composer);
    expect(document.activeElement).toBe(composer.element());

    let restartDecision!: Promise<boolean>;
    await act(() => {
      setUpdateEverythingRun(() => ({
        localVersion: "0.1.25",
        phase: "updating",
        restartAt: null,
        machines: [],
      }));
      restartDecision = waitForUpdateRestart(13_000);
    });

    const anchor = screen.container.querySelector<HTMLButtonElement>(
      '[data-sidebar-update-anchor="true"]',
    )!;
    expect(anchor.offsetWidth).toBe(32);
    expect(anchor.offsetHeight).toBe(32);
    expect(anchor.getAttribute("data-update-glyph")).toBe("countdown");
    const numberText = anchor.querySelector('[data-update-countdown-number="true"]')?.textContent;
    expect(numberText).toMatch(/^\d+$/);

    const peekLater = page.getByRole("button", { name: "Later" });
    await expect.element(peekLater).toBeVisible();
    expect(document.activeElement).toBe(composer.element());

    await userEvent.click(page.getByRole("button", { name: "Collapse preview" }));
    await expect.element(peekLater).not.toBeInTheDocument();
    expect(anchor.getAttribute("data-update-glyph")).toBe("countdown");

    await userEvent.click(anchor);
    await expect.element(page.getByText("Update center")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Later" }));
    expect(await restartDecision).toBe(false);
  });

  it("auto-peeks failures once without re-peeking remaining items after dismissing one, confirms server retry, and routes eligible provider retries", async () => {
    using _fixture = acquireFixture();
    const failedClaude = makeProviderCandidate("claudeAgent", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Package checksum failed.",
        output: null,
      },
    });
    const remoteTarget: ServerUpdateTarget = {
      environmentId: REMOTE_ENV,
      serverLabel: "Mac mini",
      selfUpdate: "boot-service",
      targetVersion: "0.1.25",
    };
    mocks.providerMachines = [
      { environmentId: LOCAL_ENV, label: "MacBook Pro", candidates: [failedClaude] },
    ];

    const confirmQueue = confirmDialogsFor(window);
    const confirmHostCalls: number[] = [];
    const unsubscribeConfirm = confirmQueue.subscribe(() => {
      confirmHostCalls.push(1);
    });
    using _confirmHost = { [Symbol.dispose]: unsubscribeConfirm };

    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <ul>
          <SidebarUpdatePill />
        </ul>
      </RegistryContext.Provider>,
    );

    await act(() => {
      mocks.providersByEnvironment = new Map([[LOCAL_ENV, [failedClaude]]]);
      recordServerUpdateOutcome({
        environmentId: REMOTE_ENV,
        serverLabel: "Mac mini",
        targetVersion: "0.1.25",
        status: "failed",
        message: "Connection timed out.",
        finishedAt: FIXED_EPOCH,
        target: remoteTarget,
      });
      mocks.notifyProviders();
    });

    const anchor = screen.container.querySelector<HTMLButtonElement>(
      '[data-sidebar-update-anchor="true"]',
    )!;
    expect(anchor.getAttribute("data-update-glyph")).toBe("failed");
    expect(anchor.querySelector('[data-update-failure-count="2"]')?.textContent).toBe("2");

    await expect.element(page.getByText("2 updates failed")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Collapse preview" }));
    await expect.element(page.getByText("2 updates failed")).not.toBeInTheDocument();

    // Open L2 Hub -> verify grouping, eligible provider retry, and server retry confirmation.
    await userEvent.click(anchor);
    await expect.element(page.getByText("Update center")).toBeVisible();
    await expect.element(page.getByText("This computer · MacBook Pro")).toBeVisible();
    await expect.element(page.getByText("Mac mini")).toBeVisible();

    const retryButtons = page.getByRole("button", { name: "Retry", exact: true });
    await userEvent.click(retryButtons.first());
    expect(mocks.updateOneProvider).toHaveBeenCalledExactlyOnceWith(
      LOCAL_ENV,
      failedClaude.instanceId,
    );

    // Standalone server retry asks for restart confirmation before calling updateServer.
    await userEvent.click(retryButtons.nth(1));
    expect(confirmHostCalls.length).toBeGreaterThan(0);
    expect(mocks.updateServer).not.toHaveBeenCalled();
    await act(() => {
      confirmQueue.respond(confirmQueue.read(), false);
    });
    expect(mocks.updateServer).not.toHaveBeenCalled();

    // Dismissing Claude leaves Mac mini -> closing Hub must NOT re-open Auto-Peek for Mac mini.
    await userEvent.click(page.getByRole("button", { name: "Dismiss Claude" }));
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByText("Update center")).not.toBeInTheDocument();
    expect(document.querySelector("[data-update-auto-peek]")).toBeNull();
    expect(anchor.getAttribute("data-update-glyph")).toBe("failed");

    // Re-open Hub and jump straight to SoftwareUpdatesDialog.
    await userEvent.click(anchor);
    await userEvent.click(page.getByRole("button", { name: "Manage all updates" }));
    await expect.element(page.getByRole("dialog", { name: "Software updates" })).toBeVisible();
  });

  it("navigates to the scoped remote environment and instance when opening unchanged provider details", async () => {
    using _fixture = acquireFixture();
    const unchangedRemoteCodex = makeProviderCandidate("codex", {
      updateState: {
        status: "unchanged",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Installed version did not change.",
        output: null,
      },
    });

    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <ul>
          <SidebarUpdatePill />
        </ul>
      </RegistryContext.Provider>,
    );

    await act(() => {
      mocks.providersByEnvironment = new Map([[REMOTE_ENV, [unchangedRemoteCodex]]]);
      mocks.notifyProviders();
    });

    await expect.element(page.getByText("Codex still needs an update")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "View details" }));
    await vi.waitFor(() => {
      expect(screen.router?.state.location.pathname).toBe("/settings/providers");
      expect(screen.router?.state.location.search).toEqual({
        environmentId: REMOTE_ENV,
        instanceId: unchangedRemoteCodex.instanceId,
      });
    });
  });

  it("morphs to emerald check for 3s without peeking or toasting when sidebar is open, and falls back to toast when collapsed", async () => {
    using _fixture = acquireFixture();
    const initialViewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(1280, 800);
    await using _restoreViewport = {
      [Symbol.asyncDispose]: () => page.viewport(initialViewport.width, initialViewport.height),
    };
    using toastAdd = vi.spyOn(toastManager, "add");

    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <SidebarProvider defaultOpen>
          <SidebarTrigger aria-label="Collapse sidebar" />
          <ul>
            <SidebarUpdatePill />
          </ul>
        </SidebarProvider>
      </RegistryContext.Provider>,
    );
    using _timers = fakeTimers();

    expect(isSidebarUpdateAnchorVisible()).toBe(true);

    await act(() => {
      showUpdateEverythingResult(
        {
          localVersion: null,
          updatedServers: 1,
          updatedProviders: 0,
          failures: [],
          restarting: [],
        },
        undefined,
        { suppressIfSidebarVisible: true },
      );
    });

    const anchor = screen.container.querySelector<HTMLButtonElement>(
      '[data-sidebar-update-anchor="true"]',
    )!;
    expect(toastAdd).not.toHaveBeenCalled();
    expect(anchor.getAttribute("data-update-glyph")).toBe("success");
    expect(document.querySelector("[data-update-auto-peek]")).toBeNull();

    await act(() => {
      vi.advanceTimersByTime(3_100);
    });
    expect(screen.container.querySelector('[data-sidebar-update-anchor="true"]')).toBeNull();

    await act(() => {
      screen.container.querySelector<HTMLButtonElement>('[aria-label="Collapse sidebar"]')?.click();
    });
    expect(isSidebarUpdateAnchorVisible()).toBe(false);

    await act(() => {
      showUpdateEverythingResult(
        {
          localVersion: null,
          updatedServers: 1,
          updatedProviders: 0,
          failures: [],
          restarting: [],
        },
        undefined,
        { suppressIfSidebarVisible: true },
      );
    });
    expect(toastAdd).toHaveBeenCalledOnce();
  });

  it("renders fixed 28x28 in TopTabBar only when an update exists without suppressing fallback toasts", async () => {
    using _fixture = acquireFixture();
    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <ul>
          <SidebarUpdatePill placement="top-bar" />
        </ul>
      </RegistryContext.Provider>,
    );

    expect(isSidebarUpdateAnchorVisible()).toBe(false);
    expect(screen.container.querySelector('[data-sidebar-update-anchor="true"]')).toBeNull();

    await act(() => {
      mocks.desktop = makeDesktop({
        status: "available",
        availableVersion: "0.1.25",
      });
      mocks.notifyDesktop();
    });

    expect(isSidebarUpdateAnchorVisible()).toBe(false);
    const anchor = screen.container.querySelector<HTMLButtonElement>(
      '[data-sidebar-update-anchor="true"]',
    )!;
    expect(anchor.offsetWidth).toBe(28);
    expect(anchor.offsetHeight).toBe(28);
  });

  it("blocks provider retry right before execution when a server update starts on the same device", async () => {
    using _fixture = acquireFixture();
    const failedClaude = makeProviderCandidate("claudeAgent", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Package checksum failed.",
        output: null,
      },
    });
    mocks.providerMachines = [
      { environmentId: LOCAL_ENV, label: "MacBook Pro", candidates: [failedClaude] },
    ];

    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <div className="flex h-screen items-end p-8">
          <ul>
            <SidebarUpdatePill />
          </ul>
        </div>
      </RegistryContext.Provider>,
    );

    await act(() => {
      mocks.providersByEnvironment = new Map([[LOCAL_ENV, [failedClaude]]]);
      mocks.notifyProviders();
    });

    const anchor = screen.container.querySelector<HTMLButtonElement>(
      '[data-sidebar-update-anchor="true"]',
    )!;
    await userEvent.click(anchor);
    await expect.element(page.getByText("Update center")).toBeVisible();

    // A standalone server update starts on this device right before Retry is clicked.
    appAtomRegistry.set(serverUpdateStateAtom(LOCAL_ENV), {
      status: "running",
      stage: "downloading",
      fromVersion: "0.1.24",
      targetVersion: "0.1.25",
    });

    await userEvent.click(page.getByRole("button", { name: "Retry", exact: true }).first());
    expect(mocks.updateOneProvider).not.toHaveBeenCalled();
  });

  it("reconciles batch provider failure after Retry all so a succeeding server retry settles and closes the batch", async () => {
    using _fixture = acquireFixture();
    const failedClaude = makeProviderCandidate("claudeAgent", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Claude failed.",
        output: null,
      },
    });
    const remoteTarget: ServerUpdateTarget = {
      environmentId: REMOTE_ENV,
      serverLabel: "Mac mini",
      selfUpdate: "boot-service",
      targetVersion: "0.1.25",
    };
    mocks.providerMachines = [
      { environmentId: REMOTE_ENV, label: "Mac mini", candidates: [failedClaude] },
    ];
    const callOrder: string[] = [];
    mocks.updateOneProvider.mockImplementation(async () => {
      callOrder.push("provider");
      return true;
    });
    mocks.updateServer.mockImplementation(async () => {
      callOrder.push("server");
      return { status: "updated" };
    });

    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <div className="flex h-screen items-end p-8">
          <ul>
            <SidebarUpdatePill />
          </ul>
        </div>
      </RegistryContext.Provider>,
    );

    await act(() => {
      mocks.providersByEnvironment = new Map([[REMOTE_ENV, [failedClaude]]]);
      setUpdateEverythingRun(() => ({
        localVersion: null,
        phase: "updating",
        restartAt: null,
        machines: [
          {
            environmentId: REMOTE_ENV,
            label: "Mac mini",
            updatesProviders: true,
            server: remoteTarget,
            handedOffVersion: null,
            startedAt: FIXED_EPOCH - 10_000,
            result: "failed",
            failure: "Server timed out.",
            providerFailure: "Claude failed.",
          },
        ],
      }));
      mocks.notifyProviders();
    });

    const anchor = screen.container.querySelector<HTMLButtonElement>(
      '[data-sidebar-update-anchor="true"]',
    )!;
    await userEvent.click(anchor);
    await expect.element(page.getByText("Update center")).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Retry all" }));

    await vi.waitFor(() => {
      expect(callOrder).toEqual(["provider", "server"]);
      expect(readUpdateEverythingRun()).toBeNull();
    });
  });

  it("confirms provider and desktop upgrades inline in SoftwareUpdatesDialog without popover, Escape-close, or Enter repeat activation", async () => {
    using _fixture = acquireFixture();
    const installUpdate = vi.fn(async () => ({
      accepted: true,
      completed: true,
      state: mocks.desktop ?? makeDesktop({ status: "downloaded", downloadedVersion: "0.1.26" }),
    }));
    using _bridge = stubGlobal("desktopBridge", {
      installUpdate,
      onUpdateState: () => () => {},
    } as unknown as Window["desktopBridge"]);
    mocks.desktop = makeDesktop({
      status: "downloaded",
      availableVersion: "0.1.25",
      downloadedVersion: "0.1.25",
    });
    const codex = makeProviderCandidate("codex");
    const claude = makeProviderCandidate("claudeAgent");
    const remoteCodex = makeProviderCandidate("codex");
    mocks.machines = mocks.machines.map((machine) =>
      machine.environmentId === REMOTE_ENV
        ? {
            ...machine,
            serverConfig: {
              settings: { autoUpdateProviders: true },
            } as unknown as UpdateEverythingMachine["serverConfig"],
          }
        : machine,
    );
    mocks.providerMachines = [
      { environmentId: LOCAL_ENV, label: "MacBook Pro", candidates: [codex, claude] },
      { environmentId: REMOTE_ENV, label: "Mac mini", candidates: [remoteCodex] },
    ];

    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <ul>
          <SidebarUpdatePill />
        </ul>
      </RegistryContext.Provider>,
    );

    const anchor = screen.container.querySelector<HTMLButtonElement>(
      '[data-sidebar-update-anchor="true"]',
    )!;
    await userEvent.click(anchor);
    const list = page.getByRole("dialog", { name: "Software updates" });
    await expect.element(list).toBeVisible();

    // An armed action disarms after 3s, and a slow runner can take longer between inputs.
    using _timers = fakeTimers();
    const desktopButton = list.getByRole("button", { name: /Upgrade Bottega/ });
    const codexButton = list.getByRole("button", { name: /Codex/ }).first();
    const claudeButton = list.getByRole("button", { name: /Claude/ });

    // Holding Enter must arm once and ignore auto-repeated keydown before keyup.
    (codexButton.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter>2}{/Enter}");
    await expect.element(codexButton.getByText("Confirm upgrade?")).toBeVisible();
    await expect.element(codexButton).toHaveAccessibleName(/Confirm upgrade of Codex/);
    await expect
      .element(list.getByRole("button", { name: /Restart and upgrade/ }))
      .not.toBeInTheDocument();
    expect(mocks.updateOneProvider).not.toHaveBeenCalled();

    // Escape disarms the armed button without closing the dialog.
    await userEvent.keyboard("{Escape}");
    await expect.element(list).toBeVisible();
    await expect.element(codexButton.getByText("Confirm upgrade?")).not.toBeInTheDocument();
    await expect.element(codexButton).toHaveAccessibleName(/Upgrade Codex/);
    expect(mocks.updateOneProvider).not.toHaveBeenCalled();

    // Arming another provider disarms the previously armed one, and a second press confirms.
    press(codexButton.element() as HTMLElement);
    await expect.element(codexButton.getByText("Confirm upgrade?")).toBeVisible();
    press(claudeButton.element() as HTMLElement);
    await expect.element(codexButton.getByText("Confirm upgrade?")).not.toBeInTheDocument();
    await expect.element(claudeButton.getByText("Confirm upgrade?")).toBeVisible();

    // Arming Bottega disarms the provider row, shows inline restart warning, focuses Cancel, and ignores Enter repeat.
    (desktopButton.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter>2}{/Enter}");
    await expect.element(claudeButton.getByText("Confirm upgrade?")).not.toBeInTheDocument();
    await expect
      .element(list.getByText("Bottega will restart. Running threads may stop."))
      .toBeVisible();
    await expect.element(list.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(installUpdate).not.toHaveBeenCalled();

    // Clicking a provider disarms the restart row and arms the provider.
    press(claudeButton.element() as HTMLElement);
    await expect
      .element(list.getByText("Bottega will restart. Running threads may stop."))
      .not.toBeInTheDocument();
    await expect.element(claudeButton.getByText("Confirm upgrade?")).toBeVisible();

    // A second press on the armed button confirms.
    press(claudeButton.element() as HTMLElement);
    expect(mocks.updateOneProvider).toHaveBeenCalledExactlyOnceWith(LOCAL_ENV, claude.instanceId);
    await expect.element(list.getByText("Upgraded", { exact: true })).toBeVisible();

    // A background target-version change disarms a pending desktop confirmation.
    press(desktopButton.element() as HTMLElement);
    await expect
      .element(list.getByText("Bottega will restart. Running threads may stop."))
      .toBeVisible();
    await act(() => {
      mocks.desktop = makeDesktop({
        status: "downloaded",
        availableVersion: "0.1.26",
        downloadedVersion: "0.1.26",
      });
      mocks.notifyDesktop();
    });
    await expect
      .element(list.getByText("Bottega will restart. Running threads may stop."))
      .not.toBeInTheDocument();

    // Confirming the desktop restart calls installUpdate.
    press(desktopButton.element() as HTMLElement);
    await expect
      .element(list.getByText("Bottega will restart. Running threads may stop."))
      .toBeVisible();
    press(
      list.getByRole("button", { name: /Restart and upgrade Bottega/ }).element() as HTMLElement,
    );
    expect(installUpdate).toHaveBeenCalledOnce();

    // Clicking the remote environment's CLI auto-update control closes the dialog and opens that environment's Providers setting.
    const remoteAutoUpdateLink = list.getByRole("button", { name: "Auto-update CLIs: On" });
    await expect.element(remoteAutoUpdateLink).toBeVisible();
    await userEvent.click(remoteAutoUpdateLink);
    await expect.element(list).not.toBeInTheDocument();
    expect(screen.router?.state.location).toMatchObject({
      pathname: "/settings/providers",
      search: { environmentId: REMOTE_ENV },
      hash: "provider-auto-update",
    });
  });

  it("shows manual AppImage download guidance in the hub, opens Bottega releases, and dismisses per version", async () => {
    using _fixture = acquireFixture();
    const openExternal = vi.fn<(url: string) => Promise<boolean>>().mockResolvedValue(true);
    using _bridge = stubGlobal("desktopBridge", {
      openExternal,
    } as unknown as Window["desktopBridge"]);

    mocks.desktop = makeDesktop({
      enabled: false,
      status: "up-to-date",
      channel: "latest",
      availableVersion: null,
    });

    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <ul>
          <SidebarUpdatePill />
        </ul>
      </RegistryContext.Provider>,
    );

    // Extracted AppImage without an available manual update hides the idle auto-update anchor.
    expect(screen.container.querySelector('[data-sidebar-update-anchor="true"]')).toBeNull();

    await act(() => {
      mocks.desktop = makeDesktop({
        enabled: false,
        status: "manual",
        channel: "latest",
        availableVersion: "0.1.25",
      });
      mocks.notifyDesktop();
    });

    const anchor = screen.getByRole("button", { name: "Manual update required" });
    await expect.element(anchor).toBeVisible();
    await expect.element(anchor).toHaveAttribute("data-update-glyph", "manual");
    // Manual notice stays quiet on L0 without auto-peeking.
    expect(document.querySelector("[data-update-auto-peek]")).toBeNull();

    await userEvent.click(anchor);
    const hub = page.getByText("Update 0.1.25 available");
    await expect.element(hub).toBeVisible();
    await expect
      .element(page.getByText(/This copy can’t install updates\. Run the AppImage directly/))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Manage all updates" }))
      .not.toBeInTheDocument();

    await userEvent.click(page.getByRole("button", { name: "Open downloads" }));
    expect(openExternal).toHaveBeenCalledExactlyOnceWith(
      "https://github.com/thinkingjimmy/bottega/releases",
    );

    await userEvent.click(page.getByRole("button", { name: "Dismiss Bottega desktop" }));
    await expect.element(anchor).not.toBeInTheDocument();
    expect(window.localStorage.getItem("t3code:dismissed-manual-update")).toBe(
      JSON.stringify("0.1.25"),
    );

    // A newer release re-surfaces the manual notice automatically.
    await act(() => {
      mocks.desktop = makeDesktop({
        enabled: false,
        status: "manual",
        channel: "latest",
        availableVersion: "0.1.26",
      });
      mocks.notifyDesktop();
    });

    await expect
      .element(screen.getByRole("button", { name: "Manual update required" }))
      .toBeVisible();
  });

  it("refreshes a stale offered or downloaded desktop update when opening SoftwareUpdatesDialog, without clearing install errors", async () => {
    using _fixture = acquireFixture();
    const pendingCheck = Promise.withResolvers<{ checked: boolean; state: DesktopUpdateState }>();
    const checkForUpdate = vi.fn(() => pendingCheck.promise);
    using _bridge = stubGlobal("desktopBridge", {
      checkForUpdate,
      onUpdateState: () => () => {},
    } as unknown as Window["desktopBridge"]);

    mocks.desktop = makeDesktop({
      status: "downloaded",
      availableVersion: "0.1.25",
      downloadedVersion: "0.1.25",
      downloadPercent: 100,
    });

    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <ul>
          <SidebarUpdatePill />
        </ul>
      </RegistryContext.Provider>,
    );

    const anchor = screen.container.querySelector<HTMLButtonElement>(
      '[data-sidebar-update-anchor="true"]',
    )!;
    await userEvent.click(anchor);
    const list = page.getByRole("dialog", { name: "Software updates" });
    await expect.element(list).toBeVisible();
    await expect.element(list.getByText(/0\.1\.24 → 0\.1\.25/)).toBeVisible();
    expect(checkForUpdate).toHaveBeenCalledExactlyOnceWith({ quiet: true });

    // When the background re-check finds a newer release, the open dialog switches to it live.
    const newer = makeDesktop({
      status: "available",
      availableVersion: "0.1.26",
      downloadedVersion: null,
    });
    await act(() => {
      mocks.desktop = newer;
      mocks.notifyDesktop();
      pendingCheck.resolve({ checked: true, state: newer });
    });
    await expect.element(list.getByText("0.1.24 → 0.1.26")).toBeVisible();
    await expect.element(list.getByRole("button", { name: "Download Bottega" })).toBeVisible();

    // Clearing the last offer unmounts only the anchor while preserving open dialog identity and focus.
    const dialogNode = list.element();
    const closeButton = list.getByRole("button", { name: "Close" }).element() as HTMLElement;
    closeButton.focus();
    expect(document.activeElement).toBe(closeButton);
    await act(() => {
      mocks.desktop = makeDesktop({ status: "up-to-date" });
      mocks.notifyDesktop();
    });
    expect(screen.container.querySelector('[data-sidebar-update-anchor="true"]')).toBeNull();
    expect(list.element()).toBe(dialogNode);
    expect(document.activeElement).toBe(closeButton);

    await userEvent.keyboard("{Escape}");
    await expect.element(list).not.toBeInTheDocument();

    // Opening SoftwareUpdatesDialog from Update Center also refreshes an available offer.
    const failedClaude = makeProviderCandidate("claudeAgent", {
      updateState: {
        status: "failed",
        startedAt: "2026-12-10T10:01:00.000Z",
        finishedAt: "2026-12-10T10:02:00.000Z",
        message: "Package checksum failed.",
        output: null,
      },
    });
    checkForUpdate.mockResolvedValue({ checked: true, state: newer });
    await act(() => {
      mocks.desktop = newer;
      mocks.providersByEnvironment = new Map([[LOCAL_ENV, [failedClaude]]]);
      mocks.notifyDesktop();
      mocks.notifyProviders();
    });
    await userEvent.click(page.getByRole("button", { name: "Collapse preview" }));
    const nextAnchor = screen.container.querySelector<HTMLButtonElement>(
      '[data-sidebar-update-anchor="true"]',
    )!;
    await userEvent.click(nextAnchor);
    await userEvent.click(page.getByRole("button", { name: "Manage all updates" }));
    await expect.element(list).toBeVisible();
    expect(checkForUpdate).toHaveBeenCalledTimes(2);
    await userEvent.keyboard("{Escape}");
    await expect.element(list).not.toBeInTheDocument();

    // An actionable install failure stays intact when opening Manage all updates.
    await act(() => {
      mocks.desktop = makeDesktop({
        status: "downloaded",
        availableVersion: "0.1.25",
        downloadedVersion: "0.1.25",
        downloadPercent: 100,
        errorContext: "install",
        message: "Install failed.",
        canRetry: true,
      });
      mocks.notifyDesktop();
    });
    await userEvent.click(page.getByRole("button", { name: "Collapse preview" }));
    await userEvent.click(nextAnchor);
    await userEvent.click(page.getByRole("button", { name: "Manage all updates" }));
    await expect.element(list).toBeVisible();
    expect(checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it("refreshes a stale offer once on entry for Settings → About without re-checking idle or later polls", async () => {
    using _fixture = acquireFixture();
    const checkForUpdate = vi.fn(async () => ({ checked: true, state: makeDesktop() }));
    using _bridge = stubGlobal("desktopBridge", { checkForUpdate });

    function AboutProbe({
      state,
      blocked = false,
    }: {
      readonly state: DesktopUpdateState | null;
      readonly blocked?: boolean;
    }) {
      useRefreshOfferedDesktopUpdate(state, blocked);
      return null;
    }

    const downloaded = makeDesktop({
      status: "downloaded",
      availableVersion: "0.1.25",
      downloadedVersion: "0.1.25",
      downloadPercent: 100,
    });
    const available = makeDesktop({
      status: "available",
      availableVersion: "0.1.26",
    });

    // Starts null while IPC hydrates, then settles and checks once when the offer arrives.
    {
      await using screen = await render(<AboutProbe state={null} />);
      expect(checkForUpdate).not.toHaveBeenCalled();
      await screen.rerender(<AboutProbe state={downloaded} />);
      expect(checkForUpdate).toHaveBeenCalledOnce();
      await screen.rerender(<AboutProbe state={available} />);
      expect(checkForUpdate).toHaveBeenCalledOnce();
    }

    // Starting up-to-date settles without checking, even if a later poll finds an offer while mounted.
    {
      await using screen = await render(
        <AboutProbe state={makeDesktop({ status: "up-to-date" })} />,
      );
      expect(checkForUpdate).toHaveBeenCalledOnce();
      await screen.rerender(<AboutProbe state={available} />);
      expect(checkForUpdate).toHaveBeenCalledOnce();
    }

    // Policy-blocked mounts never check.
    {
      await using _screen = await render(<AboutProbe state={downloaded} blocked />);
      expect(checkForUpdate).toHaveBeenCalledOnce();
    }

    // Confirming a stale Install modal after the refresh replaced it with a newer available build
    // skips installUpdate and emits no false "It downloads now" toast.
    const installUpdate = vi.fn();
    using toastAdd = vi.spyOn(toastManager, "add");
    const confirmQueue = confirmDialogsFor(window);
    const unsubscribeConfirm = confirmQueue.subscribe(() => {});
    using _confirmHost = { [Symbol.dispose]: unsubscribeConfirm };
    const bridge = {
      getUpdateState: vi.fn(async () => available),
      installUpdate,
      onUpdateState: () => () => {},
    } as unknown as DesktopBridge;
    const installRun = confirmAndInstallLocalUpdate(bridge, downloaded);
    await vi.waitFor(() => expect(confirmQueue.read().status).toBe("confirming"));
    await act(() => {
      confirmQueue.respond(confirmQueue.read(), true);
    });
    await installRun;
    expect(installUpdate).not.toHaveBeenCalled();
    expect(toastAdd).not.toHaveBeenCalled();
  });
});
