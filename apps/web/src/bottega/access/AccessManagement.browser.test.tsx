/**
 * [INPUT]: AccessManagement, mocked sharing account state, and a relay-discovered account computer.
 * [OUTPUT]: Browser tests verifying the clean account card copy, empty incoming list, other account computers group, Connect registration, and Advanced fold.
 * [POS]: Component browser regression suite for the Sharing & access management view.
 * [PROTOCOL]: Update this header when making changes.
 */

import "~/index.css";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { Discovery } from "@t3tools/client-runtime/relay";
import * as Option from "effect/Option";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { AccessManagement } from "./AccessManagement";
import type { SharingHost } from "./useSharingAccess";

const mocks = vi.hoisted(() => ({
  register: vi.fn(async () => ({ _tag: "Success" as const, value: undefined })),
}));

vi.mock("./AccessAccount", () => ({
  useSharingAccount: () => ({
    signInStatus: "ready",
    signedIn: true,
    userId: "user_1",
    name: "Alex",
    email: "alex@example.com",
    avatar: null,
    active: true,
    busy: false,
    error: null,
    hostDenial: null,
    usage: { used: 2, limit: 3 },
    outOfComputers: false,
    publish: true,
    holdWebhooks: false,
    canChangePreferences: true,
    manage: vi.fn(),
    activate: vi.fn(),
    signInWith: vi.fn(),
    signOut: vi.fn(async () => true),
    updatePreferences: vi.fn(async () => undefined),
  }),
}));

vi.mock("~/state/use-atom-command", () => ({
  useAtomCommand: () => mocks.register,
}));

vi.mock("~/hooks/useSettings", () => ({
  useUpdateEnvironmentSettings: () => vi.fn(),
}));

vi.mock("~/components/settings/settingsLayout", () => ({
  useSettingsSearchTarget: () => () => undefined,
  SettingsSection: ({ title, children }: { title: string; children: unknown }) => (
    <section>
      <h3>{title}</h3>
      {children as never}
    </section>
  ),
  SettingsRow: ({
    title,
    description,
    control,
  }: {
    title: string;
    description: string;
    control?: unknown;
  }) => (
    <div>
      <span>{title}</span>
      <span>{description}</span>
      {control as never}
    </div>
  ),
}));

vi.mock("~/components/settings/AdvancedSettings", () => ({
  AdvancedSettings: ({ children }: { children: unknown }) => (
    <div data-testid="advanced-settings">{children as never}</div>
  ),
}));

function buildHost(): SharingHost {
  return {
    environmentId: EnvironmentId.make("mac-mini"),
    environment: {
      environmentId: EnvironmentId.make("mac-mini"),
      label: "Studio Mac mini",
      connection: { phase: "connected" },
    } as SharingHost["environment"],
    configuration: undefined,
    scopes: [],
    canRead: true,
    canWrite: true,
    canWriteSettings: true,
    access: { data: null, error: null, isPending: false } as SharingHost["access"],
    snapshot: { clientSessions: [], connectDevices: [], pairingLinks: [] },
    devices: [],
    requests: [],
    account: {
      id: "user_1",
      label: "alex@example.com",
      viewerMatches: true,
      active: true,
      loading: false,
      busy: false,
      error: null,
      canSignOut: true,
      signOut: async () => true,
    },
    wifiEnabled: false,
    networkPending: false,
    canChangeWifi: true,
    lanEndpoint: undefined,
    updatingWifi: false,
    wifiError: null,
    pairingDenial: undefined,
    setWifiEnabled: async () => true,
  };
}

function buildAccountComputer(): Discovery.RelayDiscoveredEnvironment {
  return {
    environment: {
      environmentId: EnvironmentId.make("macbook-pro"),
      label: "Alex’s MacBook Pro",
      endpoint: {
        httpBaseUrl: "https://macbook.relay.getbottega.app",
        wsBaseUrl: "wss://macbook.relay.getbottega.app/ws",
        providerKind: "cloudflare_tunnel",
      },
      linkedAt: "2026-12-01T00:00:00Z",
    },
    availability: "online",
    status: Option.none(),
    error: Option.none(),
  };
}

describe("AccessManagement", () => {
  it("omits confusing computer quota text, shows empty incoming state, lists other account computers, and connects on click", async () => {
    mocks.register.mockClear();
    await using screen = await render(
      <AccessManagement
        host={buildHost()}
        outbound={[]}
        accountComputers={[buildAccountComputer()]}
        remote={false}
        onAdd={vi.fn()}
        onManage={vi.fn()}
      />,
    );

    await expect.element(screen.getByText("This computer has joined")).toBeVisible();
    await expect.element(screen.getByText(/computers used/i)).not.toBeInTheDocument();
    await expect
      .element(screen.getByText("No devices can control Studio Mac mini yet."))
      .toBeVisible();
    await expect.element(screen.getByText("Other computers on your account")).toBeVisible();
    await expect.element(screen.getByText("Alex’s MacBook Pro")).toBeVisible();
    await expect
      .element(screen.getByText("Devices signed in to alex@example.com can connect"))
      .toBeVisible();

    await screen.getByRole("button", { name: "Connect" }).click();
    expect(mocks.register).toHaveBeenCalledOnce();
  });
});
