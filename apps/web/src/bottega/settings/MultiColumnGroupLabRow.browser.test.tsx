/**
 * [INPUT]: LabsSettingsPanel, real AtomRegistry with seeded environment catalog/config atoms, client settings store, and vitest browser userEvent.
 * [OUTPUT]: Browser tests verifying MultiColumnGroupLabRow visibility gating and placement selection updates with zero module mocks.
 * [POS]: Browser coverage for apps/web/src/bottega/settings/MultiColumnGroupLabRow in Settings -> Labs.
 * [PROTOCOL]: Update this header when making changes.
 */

import { RegistryContext } from "@effect/atom-react";
import {
  AVAILABLE_CONNECTION_STATE,
  BearerConnectionTarget,
  PrimaryConnectionTarget,
  type SupervisorConnectionState,
} from "@t3tools/client-runtime/connection";
import type { EnvironmentCatalogState } from "@t3tools/client-runtime/state/connections";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ServerConfig } from "@t3tools/contracts/server";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Schema from "effect/Schema";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { LabsSettingsPanel } from "~/components/settings/LabsSettingsPanel";
import { SettingsScopeProvider } from "~/components/settings/SettingsScopeContext";
import { environmentCatalog } from "~/connection/catalog";
import { connectionAtomRuntime } from "~/connection/runtime";
import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
  getClientSettings,
} from "~/hooks/useSettings";
import { environmentSession } from "~/state/session";
import { render } from "../../../test/render";

const decodeServerConfig = Schema.decodeUnknownSync(ServerConfig);

interface TestEnvironmentInput {
  readonly id: string;
  readonly connected: boolean;
  readonly threadGroupsEnabled: boolean;
  readonly primary?: boolean;
}

function makeServerConfig(input: TestEnvironmentInput): ServerConfig {
  return decodeServerConfig({
    environment: {
      environmentId: input.id,
      label: input.id,
      platform: { os: "darwin", arch: "arm64", machine: "laptop" },
      serverVersion: "0.1.0",
      capabilities: {},
    },
    auth: {
      policy: "loopback-browser",
      bootstrapMethods: [],
      sessionMethods: [],
      sessionCookieName: "test",
    },
    cwd: "/workspace",
    keybindingsConfigPath: "/workspace/keybindings.json",
    keybindings: [],
    issues: [],
    providers: [],
    availableEditors: [],
    observability: {
      logsDirectoryPath: "/workspace/logs",
      localTracingEnabled: false,
      otlpTracesEnabled: false,
      otlpMetricsEnabled: false,
    },
    settings: {
      threadGroupsEnabled: input.threadGroupsEnabled,
    },
  });
}

function makeConnectionState(connected: boolean): SupervisorConnectionState {
  return {
    ...AVAILABLE_CONNECTION_STATE,
    desired: connected,
    network: "online",
    phase: connected ? "connected" : "offline",
  };
}

function createLabRegistry(environments: readonly TestEnvironmentInput[]) {
  const catalog: EnvironmentCatalogState = {
    isReady: true,
    entries: new Map(
      environments.map((env, index) => {
        const environmentId = EnvironmentId.make(env.id);
        return [
          environmentId,
          {
            target:
              (env.primary ?? index === 0)
                ? new PrimaryConnectionTarget({
                    environmentId,
                    label: env.id,
                    httpBaseUrl: `http://127.0.0.1:3773`,
                    wsBaseUrl: `ws://127.0.0.1:3773`,
                  })
                : new BearerConnectionTarget({
                    environmentId,
                    connectionId: env.id,
                    label: env.id,
                  }),
            profile: Option.none(),
            enabled: true,
          },
        ] as const;
      }),
    ),
  };

  const skip = { skipInitialRun: true } as const;
  return AtomRegistry.make({
    initialValues: [
      [connectionAtomRuntime, AsyncResult.failure(Cause.die("test-isolated")), skip],
      [environmentCatalog.catalogAtom, AsyncResult.success(catalog), skip],
      [environmentCatalog.networkStatusAtom, AsyncResult.success("online"), skip],
      ...environments.flatMap((env) => {
        const environmentId = EnvironmentId.make(env.id);
        return [
          [
            environmentCatalog.stateAtom(environmentId),
            AsyncResult.success(makeConnectionState(env.connected)),
            skip,
          ] as const,
          [
            environmentSession.initialConfigAtom(environmentId),
            AsyncResult.success(env.connected ? Option.some(makeServerConfig(env)) : Option.none()),
            skip,
          ] as const,
          [
            environmentSession.sessionStateAtom(environmentId),
            AsyncResult.success({
              authenticated: true,
              auth: {
                policy: "loopback-browser",
                bootstrapMethods: [],
                sessionMethods: [],
                sessionCookieName: "test",
              },
              role: "owner",
              scopes: ["*"] as const,
            }),
            skip,
          ] as const,
        ];
      }),
    ],
  });
}

function configureSettings(settings?: Partial<ClientSettings>) {
  __resetClientSettingsPersistenceForTests();
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    language: "en",
    labsWarningAccepted: true,
    ...settings,
  });
}

function renderLabs(registry: ReturnType<typeof createLabRegistry>) {
  return render(
    <RegistryContext.Provider value={registry}>
      <SettingsScopeProvider search={{}} onChange={() => {}}>
        <LabsSettingsPanel />
      </SettingsScopeProvider>
    </RegistryContext.Provider>,
  );
}

describe("MultiColumnGroupLabRow", () => {
  it("stays hidden unless Multi-column layout and at least one connected environment's Thread groups are enabled", async () => {
    using stack = new DisposableStack();

    // Default layout with thread groups enabled -> hidden
    configureSettings({ desktopWorkspaceLayout: "default" });
    const registryDefault = createLabRegistry([
      { id: "local", connected: true, threadGroupsEnabled: true },
    ]);
    stack.defer(() => registryDefault.dispose());

    await using screen = await renderLabs(registryDefault);
    await expect
      .element(screen.getByRole("combobox", { name: "Cross-project groups" }))
      .not.toBeInTheDocument();

    // Multi-column with no connected environment having threadGroupsEnabled -> hidden
    configureSettings({ desktopWorkspaceLayout: "multi-column" });
    const registryDisabled = createLabRegistry([
      { id: "local", connected: true, threadGroupsEnabled: false },
      { id: "offline", connected: false, threadGroupsEnabled: true },
    ]);
    stack.defer(() => registryDisabled.dispose());

    await screen.rerender(
      <RegistryContext.Provider value={registryDisabled}>
        <SettingsScopeProvider search={{}} onChange={() => {}}>
          <LabsSettingsPanel />
        </SettingsScopeProvider>
      </RegistryContext.Provider>,
    );
    await expect
      .element(screen.getByRole("combobox", { name: "Cross-project groups" }))
      .not.toBeInTheDocument();
  });

  it("renders when Multi-column and Thread groups are active and updates client placement preference", async () => {
    using stack = new DisposableStack();

    configureSettings({ desktopWorkspaceLayout: "multi-column" });
    const registry = createLabRegistry([
      { id: "local", connected: true, threadGroupsEnabled: false },
      { id: "remote", connected: true, threadGroupsEnabled: true },
    ]);
    stack.defer(() => registry.dispose());

    await using screen = await renderLabs(registry);

    const trigger = screen.getByRole("combobox", { name: "Cross-project groups" });
    await expect.element(trigger).toHaveTextContent("Primary project folder");

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole("option", { name: "Top Groups section" }));
    await vi.waitFor(() => {
      expect(getClientSettings().multiColumnCrossProjectGroupPlacement).toBe("top-section");
    });

    await userEvent.click(trigger);
    await userEvent.click(screen.getByRole("option", { name: "Primary project folder" }));
    await vi.waitFor(() => {
      expect(getClientSettings().multiColumnCrossProjectGroupPlacement).toBe("primary-project");
    });
  });
});
