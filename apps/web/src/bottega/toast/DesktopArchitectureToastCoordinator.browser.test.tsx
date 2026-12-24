/**
 * [INPUT]: Mocked desktop update state, Electron flag, desktopBridge, real ToastProvider, and SidebarChromeFooter.
 * [OUTPUT]: Browser tests verifying bottom-right warning toast lifecycle, /welcome suppression, update actions, dismissal persistence, and absence from SidebarChromeFooter.
 * [POS]: Component-level browser coverage for DesktopArchitectureToastCoordinator.
 * [PROTOCOL]: Update this header when making changes.
 */
import type { DesktopUpdateState } from "@t3tools/contracts/ipc";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { SidebarChromeFooter } from "~/components/sidebar/SidebarChrome";
import { SharedTooltipProvider } from "~/components/ui/shared-tooltip";
import { SidebarProvider } from "~/components/ui/sidebar";
import { ToastProvider } from "~/components/ui/toast";
import { act, render, stubGlobal } from "../../../test/render";
import { ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY } from "./desktopArchitectureToast.logic";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    update: null as DesktopUpdateState | null,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    notify: () => {
      for (const listener of listeners) listener();
    },
  };
});

vi.mock("~/env", () => ({ isElectron: true }));

vi.mock("~/state/desktopUpdate", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/state/desktopUpdate")>()),
  useDesktopUpdateState: (await import("react")).useSyncExternalStore.bind(
    null,
    mocks.subscribe,
    () => mocks.update,
  ),
}));

import { DesktopArchitectureToastCoordinator } from "./DesktopArchitectureToastCoordinator";

function makeIntelOnArm64State(overrides: Partial<DesktopUpdateState> = {}): DesktopUpdateState {
  return {
    enabled: true,
    status: "up-to-date",
    channel: "latest",
    currentVersion: "1.0.0",
    hostArch: "arm64",
    appArch: "x64",
    runningUnderArm64Translation: true,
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

function setup(update: DesktopUpdateState | null) {
  window.localStorage.removeItem(ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY);
  mocks.update = update;
}

function publish(update: DesktopUpdateState | null) {
  return act(() => {
    mocks.update = update;
    mocks.notify();
  });
}

function createBridgeMock(state: DesktopUpdateState) {
  return {
    downloadUpdate: vi.fn(async () => ({ accepted: true, completed: false, state })),
    installUpdate: vi.fn(async () => ({ accepted: true, completed: true, state })),
    onUpdateState: vi.fn(() => () => {}),
    getUpdateState: vi.fn(async () => state),
  };
}

describe("DesktopArchitectureToastCoordinator", () => {
  it("renders the toast only in Electron and keeps the architecture alert out of SidebarChromeFooter", async () => {
    using _cleanup = {
      [Symbol.dispose]: () =>
        window.localStorage.removeItem(ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY),
    };

    // Non-Electron client shows no toast even with arm64+x64 update state.
    setup(makeIntelOnArm64State());
    await using webScreen = await render(
      <ToastProvider>
        <DesktopArchitectureToastCoordinator electron={false} />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Intel build on Apple Silicon")).not.toBeInTheDocument();
    await webScreen.unmount();

    // Electron arm64+x64 renders the warning in the toast slot, never as an Alert in SidebarChromeFooter.
    setup(makeIntelOnArm64State());
    await using screen = await render(
      <SharedTooltipProvider>
        <SidebarProvider>
          <ToastProvider>
            <SidebarChromeFooter isElectron />
            <DesktopArchitectureToastCoordinator />
          </ToastProvider>
        </SidebarProvider>
      </SharedTooltipProvider>,
    );

    await expect.element(page.getByText("Intel build on Apple Silicon")).toBeVisible();
    await expect.element(screen.getByText("Intel build on Apple Silicon")).not.toBeInTheDocument();
    expect(screen.container.querySelector('[data-slot="alert"]')).toBeNull();
  });

  it("suppresses on /welcome without recording dismissal and re-opens on leaving /welcome", async () => {
    using _cleanup = {
      [Symbol.dispose]: () =>
        window.localStorage.removeItem(ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY),
    };
    setup(makeIntelOnArm64State());
    await using screen = await render(
      <ToastProvider>
        <DesktopArchitectureToastCoordinator />
      </ToastProvider>,
      { router: "/welcome" },
    );

    await expect.element(page.getByText("Intel build on Apple Silicon")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY)).toBeNull();

    await screen.router!.navigate({ href: "/" });
    await expect.element(page.getByText("Intel build on Apple Silicon")).toBeVisible();

    // Navigating back to /welcome closes the toast programmatically without saving dismissal.
    await screen.router!.navigate({ href: "/welcome" });
    await expect.element(page.getByText("Intel build on Apple Silicon")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY)).toBeNull();

    // Returning to the workspace shows it again.
    await screen.router!.navigate({ href: "/" });
    await expect.element(page.getByText("Intel build on Apple Silicon")).toBeVisible();
  });

  it("updates in place across update states and invokes download and install actions", async () => {
    using _cleanup = {
      [Symbol.dispose]: () =>
        window.localStorage.removeItem(ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY),
    };
    const initial = makeIntelOnArm64State({ status: "up-to-date" });
    const bridge = createBridgeMock(initial);
    using _bridge = stubGlobal("desktopBridge", bridge);
    setup(initial);

    await using _screen = await render(
      <ToastProvider>
        <DesktopArchitectureToastCoordinator />
      </ToastProvider>,
    );

    await expect.element(page.getByText("Intel build on Apple Silicon")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Download" })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Restart to update" }))
      .not.toBeInTheDocument();

    // Transition to available -> shows Download button and invokes desktopBridge.downloadUpdate().
    await publish(makeIntelOnArm64State({ status: "available", availableVersion: "1.2.0" }));
    const downloadButton = page.getByRole("button", { name: "Download" });
    await expect.element(downloadButton).toBeVisible();
    await userEvent.click(downloadButton);
    expect(bridge.downloadUpdate).toHaveBeenCalledOnce();

    // Transition to downloading -> clears the action button in place.
    await publish(
      makeIntelOnArm64State({
        status: "downloading",
        availableVersion: "1.2.0",
        downloadPercent: 50,
      }),
    );
    await expect.element(page.getByText("Intel build on Apple Silicon")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Download" })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Restart to update" }))
      .not.toBeInTheDocument();

    // Transition to downloaded -> shows Restart to update button and invokes installUpdate(version).
    await publish(
      makeIntelOnArm64State({
        status: "downloaded",
        availableVersion: "1.2.0",
        downloadedVersion: "1.2.0",
      }),
    );
    const restartButton = page.getByRole("button", { name: "Restart to update" });
    await expect.element(restartButton).toBeVisible();
    await userEvent.click(restartButton);
    expect(bridge.installUpdate).toHaveBeenCalledExactlyOnceWith("1.2.0");
  });

  it("persists manual dismissal per version and reappears when currentVersion changes", async () => {
    using _cleanup = {
      [Symbol.dispose]: () =>
        window.localStorage.removeItem(ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY),
    };
    setup(makeIntelOnArm64State({ currentVersion: "1.0.0" }));

    await using firstMount = await render(
      <ToastProvider>
        <DesktopArchitectureToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Intel build on Apple Silicon")).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Dismiss notification" }));
    await expect.element(page.getByText("Intel build on Apple Silicon")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY)).toBe('"1.0.0"');
    await firstMount.unmount();

    // Remounting on the same version stays hidden.
    await using secondMount = await render(
      <ToastProvider>
        <DesktopArchitectureToastCoordinator />
      </ToastProvider>,
    );
    await expect.element(page.getByText("Intel build on Apple Silicon")).not.toBeInTheDocument();

    // Upgrading to a different currentVersion shows the warning again.
    await publish(makeIntelOnArm64State({ currentVersion: "1.1.0" }));
    await expect.element(page.getByText("Intel build on Apple Silicon")).toBeVisible();
    await secondMount.unmount();

    // Programmatic close on unmount must not record dismissal for 1.1.0.
    expect(window.localStorage.getItem(ARM64_INTEL_WARNING_DISMISSED_VERSION_KEY)).toBe('"1.0.0"');
  });
});
