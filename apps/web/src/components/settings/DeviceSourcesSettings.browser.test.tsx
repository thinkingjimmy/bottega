import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  DeviceServiceState,
  EasDeviceHostConfig,
  SshDeviceHostConfig,
} from "@t3tools/contracts/device";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";

const testState = vi.hoisted(() => ({
  command: vi.fn(),
  inspect: vi.fn(),
  browse: new Map<
    string,
    { parentPath: string; entries: ReadonlyArray<{ name: string; fullPath: string }> }
  >(),
  canBrowse: true,
  states: new Map<string, unknown>(),
  scope: null as unknown,
}));

vi.mock(import("~/state/device"), () => ({
  deviceEnvironment: {
    state: ({ environmentId }: { environmentId: string }) =>
      Atom.make(AsyncResult.success(testState.states.get(environmentId))),
    list: "device.list",
    inspectAndroidAvdDirectory: "device.inspectAndroidAvdDirectory",
  } as never,
}));
vi.mock(import("~/state/filesystem"), () => ({
  filesystemEnvironment: {
    browse: ({ input }: { input: { partialPath: string } }) =>
      Atom.make(
        AsyncResult.success(
          testState.browse.get(input.partialPath) ?? {
            parentPath: input.partialPath.replace(/\/+$/, "") || "/",
            entries: [],
          },
        ),
      ),
  } as never,
  useFilesystemReadAccess: () => ({
    canReadFiles: testState.canBrowse,
    isPending: false,
    error: null,
  }),
}));
vi.mock(import("~/state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((atom: unknown) =>
    atom === "device.inspectAndroidAvdDirectory" ? testState.inspect : testState.command) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: () => true,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => testState.scope) as never,
}));
vi.mock(import("./useHostConnectionChecks"), () => ({
  useHostConnectionChecks: () => ({ checks: {}, testConnection: () => undefined }),
}));

import { DeviceSourcesSettings } from "./DeviceSourcesSettings";

type HostStatus = DeviceServiceState["hostStatuses"][string];

const deviceState = (
  statuses: Record<string, HostStatus>,
  platforms: ReadonlyArray<{ platform: "ios" | "android"; available: boolean }> = [
    { platform: "ios", available: true },
  ],
): DeviceServiceState => ({
  hosts: Object.keys(statuses).map((id) => ({
    kind: id === "local" ? "local" : "ssh",
    id,
    label: id,
    platforms,
    hubInstalled: true,
    agentDeviceInstalled: true,
  })),
  hostStatus: "ready",
  hostStatuses: statuses,
  devices: [],
  sessions: [],
  onboardingCompleted: true,
  agentAccessEnabled: true,
  hubBasePath: "/api/device-hub",
  revision: 1,
});

function setup(
  environments: ReadonlyArray<{
    id: string;
    label: string;
    state: DeviceServiceState;
    connected?: boolean;
    deviceHosts?: ReadonlyArray<SshDeviceHostConfig>;
    easDeviceHosts?: ReadonlyArray<EasDeviceHostConfig>;
    localAndroidAvdDirectory?: string;
    supportsAndroidAvdDir?: boolean;
  }>,
) {
  testState.command.mockReset();
  testState.inspect.mockReset();
  testState.browse.clear();
  testState.canBrowse = true;
  testState.states.clear();
  testState.command.mockResolvedValue({ _tag: "Success", value: undefined });
  testState.inspect.mockResolvedValue({
    _tag: "Success",
    value: {
      emptyInheritsEnv: false,
      choices: [{ id: "default", path: "/Users/dev/.android/avd", exists: true, avdCount: 2 }],
    },
  });
  const scoped = environments.map((environment) => {
    const connected = environment.connected ?? true;
    if (connected) {
      testState.states.set(environment.id, environment.state);
    }
    return {
      environmentId: EnvironmentId.make(environment.id),
      label: environment.label,
      displayUrl: "",
      connection: { phase: connected ? "connected" : "disconnected" },
      serverConfig: connected
        ? {
            environment: {
              platform: { os: "darwin", arch: "arm64" },
              capabilities: environment.supportsAndroidAvdDir
                ? { localAndroidAvdDirectory: true }
                : {},
            },
            settings: {
              enableDeviceSupport: true,
              deviceHosts: environment.deviceHosts ?? [],
              easDeviceHosts: environment.easDeviceHosts ?? [],
              localAndroidAvdDirectory: environment.localAndroidAvdDirectory ?? "",
            },
          }
        : null,
    };
  });
  const connectedScoped = scoped.filter(
    (environment) => environment.connection.phase === "connected",
  );
  testState.scope = {
    scope: { kind: "environments" },
    environments: scoped,
    connectedEnvironments: connectedScoped,
    environment: connectedScoped[0] ?? scoped[0],
  };
}

const failed = (detail: string) => deviceState({ local: { status: "failed", detail } });

describe("DeviceSourcesSettings", () => {
  it("shows one Local simulators row per environment and reveals shared host errors through Details", async () => {
    await page.viewport(800, 600);
    const sharedSsh: SshDeviceHostConfig = {
      kind: "ssh",
      id: "ssh-build",
      label: "Build Mac",
      target: "dev@build-mac.local",
    };
    setup([
      {
        id: "studio",
        label: "Mac Studio",
        supportsAndroidAvdDir: true,
        deviceHosts: [sharedSsh],
        state: deviceState({
          local: { status: "failed", detail: "hub exited with code 1" },
          "ssh-build": { status: "failed", detail: "ssh timed out" },
        }),
      },
      {
        id: "mini",
        label: "Mac Mini",
        supportsAndroidAvdDir: true,
        deviceHosts: [sharedSsh],
        state: deviceState({
          local: { status: "failed", detail: "xcrun: not found" },
          "ssh-build": { status: "failed", detail: "host key changed" },
        }),
      },
    ]);
    await using _screen = await render(
      <DeviceSourcesSettings supportsEas={false} supportsSimlock={false} />,
    );

    await expect.element(page.getByRole("columnheader", { name: "Environment" })).toBeVisible();
    await expect.element(page.getByRole("cell", { name: "Mac Studio" })).toBeVisible();
    await expect.element(page.getByRole("cell", { name: "Mac Mini" })).toBeVisible();

    // Shared coverage opens by click/keyboard to list every covered machine.
    await userEvent.click(page.getByRole("button", { name: "All (2)" }));
    await expect.element(page.getByText("Environments", { exact: true })).toBeVisible();
    await userEvent.keyboard("{Escape}");

    // Per-machine local rows surface their own failure directly inline.
    await expect.element(page.getByText("hub exited with code 1")).toBeVisible();
    await expect.element(page.getByText("xcrun: not found")).toBeVisible();

    // Shared rows spanning several environments collapse details into the Details popover.
    const studioSsh = page.getByRole("status").filter({ hasText: "Mac Studio" });
    await expect.element(page.getByText("ssh timed out")).not.toBeInTheDocument();
    await userEvent.click(studioSsh.getByRole("button", { name: "Details" }));
    await expect.element(page.getByText("ssh timed out")).toBeVisible();
  });

  it("summarizes partial coverage, hides unlabeled local rows when all environments are offline, and collapses the Environment column on narrow viewports", async () => {
    await page.viewport(800, 600);
    const partialSsh: SshDeviceHostConfig = {
      kind: "ssh",
      id: "ssh-lab",
      label: "Lab Mac",
      target: "dev@lab-mac.local",
    };
    const studioExpo: EasDeviceHostConfig = {
      kind: "eas",
      id: "eas-studio",
      label: "Expo Cloud",
      accessToken: "token",
      idleMinutes: 10,
      maxConcurrentSessions: 2,
      maxSessionMinutes: 30,
    };
    setup([
      {
        id: "studio",
        label: "Mac Studio",
        supportsAndroidAvdDir: true,
        deviceHosts: [partialSsh],
        easDeviceHosts: [studioExpo],
        state: deviceState(
          {
            local: { status: "ready" },
            "ssh-lab": { status: "ready" },
            "eas-studio": { status: "ready" },
          },
          [{ platform: "android", available: true }],
        ),
      },
      {
        id: "mini",
        label: "Mac Mini",
        supportsAndroidAvdDir: true,
        deviceHosts: [partialSsh],
        state: deviceState({ local: { status: "ready" }, "ssh-lab": { status: "ready" } }, [
          { platform: "android", available: true },
        ]),
      },
      {
        id: "pc",
        label: "Windows PC",
        connected: false,
        state: failed("offline"),
      },
    ]);

    await using screen = await render(
      <DeviceSourcesSettings supportsEas supportsSimlock={false} />,
    );

    await expect.element(page.getByRole("button", { name: "2 of 3" })).toBeVisible();
    expect(page.getByRole("cell", { name: "Mac Studio" }).elements()).toHaveLength(2);
    await expect
      .element(
        page.getByRole("button", {
          name: "Configure local Android emulator directory for Mac Studio",
        }),
      )
      .toBeEnabled();

    await page.viewport(400, 700);
    await expect
      .element(page.getByRole("columnheader", { name: "Environment" }))
      .not.toBeInTheDocument();
    await expect.element(page.getByText("Mac Studio").first()).toBeVisible();
    await expect.element(page.getByRole("button", { name: "2 of 3" })).toBeVisible();
    await page.viewport(800, 600);

    // When every environment in a multi-environment scope is offline, emit no unlabeled Local row.
    setup([
      { id: "studio", label: "Mac Studio", connected: false, state: failed("offline") },
      { id: "pc", label: "Windows PC", connected: false, state: failed("offline") },
    ]);
    await screen.rerender(<DeviceSourcesSettings supportsEas={false} supportsSimlock={false} />);
    await expect.element(page.getByRole("columnheader", { name: "Environment" })).toBeVisible();
    await expect.element(page.getByText("Local simulators")).not.toBeInTheDocument();
  });

  it("opens the local Android emulator directory dialog from the chosen machine's row and saves a custom folder", async () => {
    await page.viewport(800, 600);
    setup([
      {
        id: "studio",
        label: "Mac Studio",
        supportsAndroidAvdDir: true,
        localAndroidAvdDirectory: "/Volumes/External/studio-avd",
        state: deviceState({ local: { status: "ready" } }, [
          { platform: "ios", available: true },
          { platform: "android", available: true },
        ]),
      },
      {
        id: "mini",
        label: "Mac Mini",
        supportsAndroidAvdDir: true,
        state: deviceState({ local: { status: "ready" } }, [
          { platform: "ios", available: true },
          { platform: "android", available: true },
        ]),
      },
    ]);
    testState.inspect.mockImplementation(
      async ({ input }: { readonly input: { readonly path?: string } }) => ({
        _tag: "Success",
        value: {
          emptyInheritsEnv: false,
          choices: [{ id: "default", path: "/Users/dev/.android/avd", exists: true, avdCount: 2 }],
          ...(input.path
            ? {
                inspected: {
                  inputPath: input.path,
                  resolvedPath: input.path,
                  exists: true,
                  isDirectory: true,
                  avdCount: 3,
                },
              }
            : {}),
        },
      }),
    );

    await using _screen = await render(
      <DeviceSourcesSettings supportsEas={false} supportsSimlock={false} />,
    );

    await expect.element(page.getByText("Android AVD: /Volumes/External/studio-avd")).toBeVisible();
    await userEvent.click(
      page.getByRole("button", {
        name: "Configure local Android emulator directory for Mac Mini",
      }),
    );
    await expect
      .element(page.getByRole("heading", { name: "Android emulator directory" }))
      .toBeVisible();
    await expect.element(page.getByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

    await userEvent.click(page.getByRole("radio", { name: /Custom directory/i }));
    const input = page.getByRole("textbox", { name: "Custom Android AVD directory" });
    await userEvent.fill(input, "/Volumes/External/Simulators/android-avd");
    await expect.element(page.getByText(/Found 3 virtual devices/i)).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "Save" }));
    expect(testState.inspect).toHaveBeenCalledWith({
      environmentId: EnvironmentId.make("mini"),
      input: { path: "/Volumes/External/Simulators/android-avd" },
    });
    expect(testState.command).toHaveBeenCalledTimes(1);
    expect(testState.command).toHaveBeenCalledWith({
      environmentId: EnvironmentId.make("mini"),
      input: { patch: { localAndroidAvdDirectory: "/Volumes/External/Simulators/android-avd" } },
    });
  });

  it("browses folders through the server filesystem capability and saves the picked AVD directory", async () => {
    await page.viewport(800, 600);
    setup([
      {
        id: "local-env",
        label: "This machine",
        supportsAndroidAvdDir: true,
        state: deviceState({ local: { status: "ready" } }, [
          { platform: "ios", available: true },
          { platform: "android", available: true },
        ]),
      },
    ]);
    testState.browse.set("/Users/dev/", {
      parentPath: "/Users/dev",
      entries: [{ name: "Simulators", fullPath: "/Users/dev/Simulators" }],
    });
    testState.browse.set("/Users/dev/Simulators/", {
      parentPath: "/Users/dev/Simulators",
      entries: [{ name: "android-avd", fullPath: "/Users/dev/Simulators/android-avd" }],
    });
    testState.browse.set("/Users/dev/Simulators/android-avd/", {
      parentPath: "/Users/dev/Simulators/android-avd",
      entries: [],
    });
    testState.inspect.mockImplementation(
      async ({ input }: { readonly input: { readonly path?: string } }) => ({
        _tag: "Success",
        value: {
          emptyInheritsEnv: false,
          choices: [{ id: "default", path: "/Users/dev/.android/avd", exists: true, avdCount: 1 }],
          ...(input.path
            ? {
                inspected: {
                  inputPath: input.path,
                  resolvedPath: input.path,
                  exists: true,
                  isDirectory: true,
                  avdCount: input.path === "/Users/dev/Simulators/android-avd" ? 2 : 0,
                },
              }
            : {}),
        },
      }),
    );

    await using _screen = await render(
      <DeviceSourcesSettings supportsEas={false} supportsSimlock={false} />,
    );

    await expect
      .element(page.getByRole("columnheader", { name: "Environment" }))
      .not.toBeInTheDocument();

    await userEvent.click(
      page.getByRole("button", { name: "Configure local Android emulator directory" }),
    );
    await userEvent.click(page.getByRole("radio", { name: /Custom directory/i }));
    await userEvent.click(page.getByRole("button", { name: "Browse" }));

    await expect.element(page.getByRole("button", { name: "Simulators" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Simulators" }));
    await expect.element(page.getByRole("button", { name: "android-avd" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "android-avd" }));

    await expect.element(page.getByText(/Found 2 virtual devices/i)).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Save" }));
    expect(testState.command).toHaveBeenCalledWith({
      environmentId: EnvironmentId.make("local-env"),
      input: { patch: { localAndroidAvdDirectory: "/Users/dev/Simulators/android-avd" } },
    });
  });

  it("shows inspection failures and keeps Save disabled until inspection succeeds", async () => {
    setup([
      {
        id: "local-env",
        label: "This machine",
        supportsAndroidAvdDir: true,
        state: deviceState({ local: { status: "ready" } }, [
          { platform: "android", available: true },
        ]),
      },
    ]);
    testState.inspect.mockImplementation(
      async ({ input }: { readonly input: { readonly path?: string } }) =>
        input.path
          ? { _tag: "Failure", cause: Cause.fail(new Error("Host inspection unavailable")) }
          : {
              _tag: "Success",
              value: {
                emptyInheritsEnv: false,
                choices: [
                  { id: "default", path: "/Users/dev/.android/avd", exists: true, avdCount: 1 },
                ],
              },
            },
    );

    await using _screen = await render(
      <DeviceSourcesSettings supportsEas={false} supportsSimlock={false} />,
    );

    await userEvent.click(
      page.getByRole("button", { name: "Configure local Android emulator directory" }),
    );
    await userEvent.click(page.getByRole("radio", { name: /Custom directory/i }));
    await userEvent.fill(
      page.getByRole("textbox", { name: "Custom Android AVD directory" }),
      "/Volumes/External/broken-avd",
    );

    await expect.element(page.getByRole("alert")).toHaveTextContent("Host inspection unavailable");
    await expect.element(page.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("blocks custom directory selection without filesystem read permission while still allowing reset to default", async () => {
    setup([
      {
        id: "local-env",
        label: "This machine",
        supportsAndroidAvdDir: true,
        localAndroidAvdDirectory: "/Volumes/External/android-avd",
        state: deviceState({ local: { status: "ready" } }, [
          { platform: "android", available: true },
        ]),
      },
    ]);
    testState.canBrowse = false;

    await using _screen = await render(
      <DeviceSourcesSettings supportsEas={false} supportsSimlock={false} />,
    );

    await userEvent.click(
      page.getByRole("button", { name: "Configure local Android emulator directory" }),
    );
    await expect
      .element(page.getByText(/needs filesystem read access to choose a custom/i))
      .toBeVisible();
    expect(testState.inspect).not.toHaveBeenCalled();

    await expect.element(page.getByRole("radio", { name: /Custom directory/i })).toBeDisabled();
    await expect
      .element(page.getByRole("textbox", { name: "Custom Android AVD directory" }))
      .toBeDisabled();
    await expect.element(page.getByRole("button", { name: "Browse" })).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: "Save" })).toBeDisabled();

    // Resetting back to system default ("") still works without filesystem read permission.
    await userEvent.click(page.getByRole("radio", { name: /System default/i }));
    await expect.element(page.getByRole("button", { name: "Save" })).toBeEnabled();
    await userEvent.click(page.getByRole("button", { name: "Save" }));
    expect(testState.command).toHaveBeenCalledWith({
      environmentId: EnvironmentId.make("local-env"),
      input: { patch: { localAndroidAvdDirectory: "" } },
    });
  });
});
