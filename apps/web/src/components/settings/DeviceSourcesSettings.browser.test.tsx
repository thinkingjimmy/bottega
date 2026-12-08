import { EnvironmentId, type DeviceServiceState } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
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
    testState.states.set(environment.id, environment.state);
    return {
      environmentId: EnvironmentId.make(environment.id),
      label: environment.label,
      displayUrl: "",
      connection: { phase: "connected" },
      serverConfig: {
        environment: {
          platform: { os: "darwin", arch: "arm64" },
          capabilities: environment.supportsAndroidAvdDir ? { localAndroidAvdDirectory: true } : {},
        },
        settings: {
          enableDeviceSupport: true,
          deviceHosts: [],
          localAndroidAvdDirectory: environment.localAndroidAvdDirectory ?? "",
        },
      },
    };
  });
  testState.scope = {
    scope: { kind: "environments" },
    environments: scoped,
    connectedEnvironments: scoped,
    environment: scoped[0],
  };
}

const failed = (detail: string) => deviceState({ local: { status: "failed", detail } });

describe("DeviceSourcesSettings", () => {
  it("reveals each failed environment's error through Details when several are listed", async () => {
    setup([
      {
        id: "studio",
        label: "Mac Studio",
        supportsAndroidAvdDir: true,
        state: failed("hub exited with code 1"),
      },
      {
        id: "mini",
        label: "Mac Mini",
        supportsAndroidAvdDir: true,
        state: failed("xcrun: not found"),
      },
    ]);
    await using _screen = await render(
      <DeviceSourcesSettings supportsEas={false} supportsSimlock={false} />,
    );

    // Multi-machine scope hides the single-machine local Android AVD directory button.
    await expect
      .element(page.getByRole("button", { name: "Configure local Android emulator directory" }))
      .not.toBeInTheDocument();

    const studio = page.getByRole("status").filter({ hasText: "Mac Studio" });
    await expect.element(page.getByText("hub exited with code 1")).not.toBeInTheDocument();
    await userEvent.click(studio.getByRole("button", { name: "Details" }));
    await expect.element(page.getByText("hub exited with code 1")).toBeVisible();
  });

  it("opens the local Android emulator directory dialog from the Android column and saves a custom folder", async () => {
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

    await userEvent.click(
      page.getByRole("button", { name: "Configure local Android emulator directory" }),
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
    expect(testState.command).toHaveBeenCalledWith({
      environmentId: EnvironmentId.make("local-env"),
      input: { patch: { localAndroidAvdDirectory: "/Volumes/External/Simulators/android-avd" } },
    });
  });

  it("browses folders through the server filesystem capability and saves the picked AVD directory", async () => {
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
