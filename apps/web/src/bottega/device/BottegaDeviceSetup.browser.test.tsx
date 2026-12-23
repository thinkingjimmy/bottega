/**
 * [INPUT]: BottegaDeviceSetup, Dialog/WizardPopup wrappers, test/render helpers, vitest browser userEvent.
 * [OUTPUT]: Browser tests covering normal mode selection, empty-environment agent install handoff, and failure retry/fix flows.
 * [POS]: Browser test suite beside apps/web/src/bottega/device/BottegaDeviceSetup.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */
import "~/index.css";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type {
  DeviceConfigureInput,
  DeviceListInput,
  DeviceServiceState,
} from "@t3tools/contracts/device";
import * as Exit from "effect/Exit";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { Dialog } from "~/components/ui/dialog";
import { WizardPopup } from "~/components/ui/wizard";
import { render } from "../../../test/render";

const environmentId = EnvironmentId.make("local");
const projectId = ProjectId.make("proj-1");

const mocks = vi.hoisted(() => ({
  configure:
    vi.fn<
      (args: {
        environmentId: EnvironmentId;
        input: DeviceConfigureInput;
      }) => Promise<Exit.Exit<DeviceServiceState, unknown>>
    >(),
  list: vi.fn<
    (args: {
      environmentId: EnvironmentId;
      input: DeviceListInput;
    }) => Promise<Exit.Exit<DeviceServiceState, unknown>>
  >(),
  handleNewThread: vi.fn(),
  canConfigure: true,
}));

vi.mock(import("~/state/device"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    deviceEnvironment: {
      ...actual.deviceEnvironment,
      configure: mocks.configure as never,
      list: mocks.list as never,
    },
  };
});

vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: unknown) => command) as never,
}));

vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => mocks.canConfigure,
  readEnvironmentScope: () => mocks.canConfigure,
}));

vi.mock(import("~/hooks/useHandleNewThread"), async (original) => ({
  ...(await original()),
  useHandleNewThread: () => ({
    activeThread: null,
    activeDraftThread: null,
    defaultProjectRef: { environmentId, projectId },
    defaultProjectFallbackReady: true,
    handleNewThread: mocks.handleNewThread,
    routeDraftId: null,
    routeThreadRef: null,
  }),
}));

vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  readProjects: () => [{ id: projectId, environmentId, archivedAt: null }] as never,
}));

import { BottegaDeviceSetup } from "./BottegaDeviceSetup";

const makeState = (overrides: Partial<DeviceServiceState> = {}): DeviceServiceState => ({
  hosts: [
    {
      id: "local",
      kind: "local",
      label: "This machine",
      hubInstalled: false,
      agentDeviceInstalled: false,
      platforms: [
        { platform: "ios", available: true },
        { platform: "android", available: false, reason: "Android SDK was not found." },
      ],
    },
  ],
  hostStatus: "disabled",
  hostStatuses: {},
  devices: [],
  sessions: [],
  onboardingCompleted: false,
  agentAccessEnabled: false,
  hubBasePath: "/api/device-hub",
  revision: 0,
  ...overrides,
});

function resetMocks() {
  mocks.configure.mockReset();
  mocks.list.mockReset();
  mocks.handleNewThread.mockReset();
  mocks.canConfigure = true;
}

function renderSetupDialog(props: {
  readonly state: DeviceServiceState;
  readonly onComplete?: () => void;
  readonly onDismiss?: () => void;
}) {
  return render(
    <Dialog open>
      <WizardPopup>
        <BottegaDeviceSetup
          environmentId={environmentId}
          state={props.state}
          onComplete={props.onComplete}
          onDismiss={props.onDismiss}
        />
      </WizardPopup>
    </Dialog>,
  );
}

describe("BottegaDeviceSetup", () => {
  it("selects control mode cleanly without Cancel or steppers and completes setup once ready", async () => {
    resetMocks();
    const onComplete = vi.fn();
    const readyState = makeState({
      hostStatus: "ready",
      hostStatuses: { local: { status: "ready" } },
      agentAccessEnabled: false,
    });
    mocks.configure
      .mockResolvedValueOnce(Exit.succeed(readyState))
      .mockResolvedValueOnce(Exit.succeed({ ...readyState, onboardingCompleted: true }));

    await using _screen = await renderSetupDialog({
      state: makeState(),
      onComplete,
    });

    await expect.element(page.getByRole("heading", { name: "Set up simulators" })).toBeVisible();
    expect(page.getByRole("button", { name: "Cancel", exact: true }).query()).toBeNull();

    const agentRadio = page.getByRole("radio", { name: /With agents/i });
    const manualRadio = page.getByRole("radio", { name: /Manual preview only/i });
    await expect.element(agentRadio).toHaveAttribute("aria-checked", "true");
    await expect
      .element(page.getByRole("button", { name: "Enable with agents", exact: true }))
      .toBeVisible();

    await userEvent.click(manualRadio);
    await expect.element(manualRadio).toHaveAttribute("aria-checked", "true");

    await userEvent.click(page.getByRole("button", { name: "Enable manual preview", exact: true }));

    await vi.waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
    expect(mocks.configure).toHaveBeenNthCalledWith(1, {
      environmentId,
      input: { enabled: true, agentAccessEnabled: false },
    });
    expect(mocks.configure).toHaveBeenNthCalledWith(2, {
      environmentId,
      input: { onboardingCompleted: true },
    });
  });

  it("shows empty-environment guidance, rechecks via inspectOnly, and hands off to a new install draft thread", async () => {
    resetMocks();
    const onDismiss = vi.fn();
    const noToolsState = makeState({
      hosts: [
        {
          id: "local",
          kind: "local",
          label: "This machine",
          hubInstalled: false,
          agentDeviceInstalled: false,
          platforms: [
            { platform: "ios", available: false, reason: "Xcode was not found." },
            { platform: "android", available: false, reason: "Android SDK was not found." },
          ],
        },
      ],
    });
    mocks.list.mockResolvedValueOnce(Exit.succeed(noToolsState));

    await using _screen = await renderSetupDialog({
      state: noToolsState,
      onDismiss,
    });

    await expect
      .element(page.getByRole("heading", { name: "No simulators detected" }))
      .toBeVisible();
    expect(page.getByRole("button", { name: "Cancel", exact: true }).query()).toBeNull();

    await userEvent.click(page.getByRole("button", { name: "Check again", exact: true }));
    expect(mocks.list).toHaveBeenCalledWith({
      environmentId,
      input: { inspectOnly: true },
    });
    await expect.element(page.getByText(/Still no simulator tools detected/i)).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Ask agent to install", exact: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(mocks.handleNewThread).toHaveBeenCalledWith(
      { environmentId, projectId },
      { prompt: expect.stringContaining("iOS Simulator or Android Emulator") },
    );
  });

  it("shows failure details with Back, Check again, and Ask agent to fix without completing onboarding", async () => {
    resetMocks();
    const onComplete = vi.fn();
    const onDismiss = vi.fn();
    const failedState = makeState({
      hostStatus: "failed",
      hostStatusDetail: "ETIMEDOUT registry.npmjs.org:443",
      hostStatuses: {
        local: { status: "failed", detail: "ETIMEDOUT registry.npmjs.org:443" },
      },
      supportsHostRetry: true,
    });
    const recoveredState = makeState({
      hostStatus: "ready",
      hostStatuses: { local: { status: "ready" } },
    });
    mocks.list.mockResolvedValueOnce(Exit.succeed(recoveredState));
    mocks.configure.mockResolvedValueOnce(
      Exit.succeed({ ...recoveredState, onboardingCompleted: true }),
    );

    await using _screen = await renderSetupDialog({
      state: failedState,
      onComplete,
      onDismiss,
    });

    await expect.element(page.getByRole("alert")).toBeVisible();
    await expect.element(page.getByText("Couldn't start local device service")).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "View error details", exact: true }));
    await expect.element(page.getByText("ETIMEDOUT registry.npmjs.org:443")).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Ask agent to fix", exact: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(mocks.handleNewThread).toHaveBeenCalledWith(
      { environmentId, projectId },
      { prompt: expect.stringContaining("ETIMEDOUT registry.npmjs.org:443") },
    );

    await userEvent.click(page.getByRole("button", { name: "Back", exact: true }));
    await expect.element(page.getByRole("radio", { name: /With agents/i })).toBeVisible();
  });

  it("retries a failed host on Check again and finishes onboarding once ready", async () => {
    resetMocks();
    const onComplete = vi.fn();
    const failedState = makeState({
      hostStatus: "failed",
      hostStatusDetail: "ETIMEDOUT registry.npmjs.org:443",
      hostStatuses: {
        local: { status: "failed", detail: "ETIMEDOUT registry.npmjs.org:443" },
      },
      supportsHostRetry: true,
    });
    const recoveredState = makeState({
      hostStatus: "ready",
      hostStatuses: { local: { status: "ready" } },
    });
    mocks.list.mockResolvedValueOnce(Exit.succeed(recoveredState));
    mocks.configure.mockResolvedValueOnce(
      Exit.succeed({ ...recoveredState, onboardingCompleted: true }),
    );

    await using _screen = await renderSetupDialog({
      state: failedState,
      onComplete,
    });

    await userEvent.click(page.getByRole("button", { name: "Check again", exact: true }));
    await vi.waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
    expect(mocks.list).toHaveBeenCalledWith({
      environmentId,
      input: { retryHostId: "local" },
    });
  });
});
