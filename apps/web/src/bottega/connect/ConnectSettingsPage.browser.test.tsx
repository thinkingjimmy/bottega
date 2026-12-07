/**
 * [INPUT]: Finalized desktop Connect UI components (Signed-Out B3, Unified Map/List, Detail Panel, More Settings).
 * [OUTPUT]: Browser tests covering all 3 stages, inline email OTP, direction switching, popover, rename, and PRD §8.6 copy rules.
 * [POS]: Component-level browser regression suite for the redesigned Connect experience.
 * [PROTOCOL]: Update this header when making changes.
 */

import { DEFAULT_SERVER_SETTINGS, EnvironmentId } from "@t3tools/contracts";
import { findForbiddenConnectTerms } from "@t3tools/shared/bottega/connect";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import type { SharingHost } from "~/bottega/access/useSharingAccess";
import "~/index.css";
import { ConnectAccountCard } from "./ConnectAccountCard";
import { ConnectDeviceDetailPanel } from "./ConnectDeviceDetailPanel";
import { ConnectDevicesHeader, ConnectDeviceStage } from "./ConnectDeviceMap";
import { ConnectMoreSettings } from "./ConnectMoreSettings";
import { ConnectSignedOutView } from "./ConnectSignedOutView";
import type { ConnectDeviceItem } from "./connectDevices.logic";

const accountMock = vi.hoisted(() => ({
  signInStatus: "ready" as "unavailable" | "loading" | "failed" | "ready",
  signedIn: false,
  userId: null as string | null,
  name: null as string | null,
  email: null as string | null,
  avatar: null as string | null,
  active: false,
  busy: false,
  error: null as string | null,
  hostDenial: null as string | null,
  outOfComputers: false,
  publish: false,
  holdWebhooks: false,
  canChangePreferences: true,
  updatePreferences: vi.fn(async () => {}),
  signInWith: vi.fn(async () => {}),
  startEmailSignIn: vi.fn(async () => ({ ok: true as const, flow: "sign-in" as const })),
  verifyEmailSignIn: vi.fn(async () => ({ ok: true as const })),
  retryLink: vi.fn(async () => {}),
  signOut: vi.fn(async () => true),
}));

vi.mock("~/bottega/access/AccessAccount", () => ({
  useSharingAccount: () => accountMock,
}));

vi.mock("./ConnectSkyWash", () => ({
  ConnectSkyWash: () => <div data-testid="sky-wash" />,
}));

vi.mock("./ConnectHostWslSection", () => ({
  ConnectHostWslSection: () => null,
}));

vi.mock("~/components/ServerUpdateAction", () => ({
  ServerUpdateAction: ({ label }: { readonly label: string }) => (
    <button type="button">{label}</button>
  ),
  ServerUpdateProgress: () => null,
}));

const hostDevice: ConnectDeviceItem = {
  id: "host",
  role: "host",
  name: "Very Long MacBook Pro Workstation Name",
  icon: "laptop",
  os: "macOS",
  version: "0.1.4",
  updateVersion: null,
  status: "online",
  direction: "disconnected",
  online: true,
  compatible: true,
  lastSeenAt: null,
  environmentId: EnvironmentId.make("host"),
  environment: null,
  discovered: null,
  incoming: null,
  pendingRequest: null,
  proofKeyThumbprint: null,
  relayManaged: true,
  traceId: null,
  controllerOnly: false,
};

const macMiniDevice: ConnectDeviceItem = {
  id: "mini",
  role: "computer",
  name: "Mac mini",
  icon: "desktop",
  os: "macOS",
  version: "0.1.3",
  updateVersion: "0.1.4",
  status: "online",
  direction: "both",
  online: true,
  compatible: true,
  lastSeenAt: 1000,
  environmentId: EnvironmentId.make("mini"),
  environment: {
    environmentId: EnvironmentId.make("mini"),
    label: "Mac mini",
    displayUrl: null,
    relayManaged: true,
    serverConfig: {
      environment: {
        environmentId: EnvironmentId.make("mini"),
        label: "Mac mini",
        platform: { os: "darwin", arch: "arm64", machine: "mac-mini" },
        serverVersion: "0.1.3",
        orchestrationProtocolVersion: 2,
        capabilities: { repositoryIdentity: true, serverSelfUpdate: "desktop-managed" },
      },
      settings: DEFAULT_SERVER_SETTINGS,
    },
  } as never,
  discovered: null,
  incoming: null,
  pendingRequest: null,
  proofKeyThumbprint: "jkt-mini",
  relayManaged: true,
  traceId: "trc_mini_1",
  controllerOnly: false,
};

const iphoneDevice: ConnectDeviceItem = {
  id: "iphone",
  role: "phone",
  name: "iPhone",
  icon: "phone",
  os: "iOS",
  version: null,
  updateVersion: null,
  status: "online",
  direction: "incoming",
  online: true,
  compatible: true,
  lastSeenAt: 1000,
  environmentId: null,
  environment: null,
  discovered: null,
  incoming: null,
  pendingRequest: null,
  proofKeyThumbprint: "jkt-iphone",
  relayManaged: true,
  traceId: null,
  controllerOnly: false,
};

describe("ConnectSignedOutView (Option B3)", () => {
  it("renders only sign-in controls and transitions inline email to 6-digit OTP", async () => {
    accountMock.signedIn = false;
    accountMock.name = null;
    accountMock.email = null;
    accountMock.avatar = null;
    accountMock.startEmailSignIn.mockClear();
    accountMock.verifyEmailSignIn.mockClear();
    await using screen = await render(<ConnectSignedOutView linkHost />);

    await expect
      .element(screen.getByRole("heading", { name: "Use this computer from anywhere" }))
      .toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Continue with Apple" })).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Continue with Google" }))
      .toBeVisible();
    await expect
      .element(screen.getByText("New to Bottega? An account is created automatically."))
      .toBeVisible();

    // Zero settings on signed-out stage
    expect(document.body.textContent).not.toContain("More settings");
    expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);

    const emailInput = screen.getByLabelText("Email address");
    await emailInput.fill("jimmy@example.com");
    await screen.getByRole("button", { name: "Continue", exact: true }).click();

    expect(accountMock.startEmailSignIn).toHaveBeenCalledWith("jimmy@example.com", true);
    const codeInput = screen.getByLabelText("6-digit verification code");
    await expect.element(codeInput).toBeVisible();
    await codeInput.fill("482910");
    await screen.getByRole("button", { name: "Sign in" }).click();
    expect(accountMock.verifyEmailSignIn).toHaveBeenCalledWith("sign-in", "482910");
  });
});

describe("ConnectDeviceMap and ConnectDeviceDetailPanel", () => {
  it("opens anchored + Add device popover, switches Map/List, and applies directions without confirm modal", async () => {
    const onSetDirection = vi.fn(async () => {});
    const onSaveIdentity = vi.fn(async () => {});
    const onChangeView = vi.fn();
    const onSelect = vi.fn();

    await using screen = await render(
      <div>
        <ConnectDevicesHeader
          viewMode="map"
          onChangeViewMode={onChangeView}
          accountEmail="jimmy@example.com"
        />
        <ConnectDeviceStage
          viewMode="map"
          host={hostDevice}
          peers={[macMiniDevice, iphoneDevice]}
          all={[hostDevice, macMiniDevice, iphoneDevice]}
          selectedId="mini"
          onSelect={onSelect}
        />
        <ConnectDeviceDetailPanel
          device={macMiniDevice}
          host={hostDevice}
          hostConfig={null}
          hostControllerOnly={false}
          mcpUrl="https://mini.example/mcp"
          updatingState={null}
          onSetDirection={onSetDirection}
          onSaveIdentity={onSaveIdentity}
          onApprovePending={vi.fn(async () => {})}
          onDenyPending={vi.fn(async () => {})}
          onCopyMcpUrl={vi.fn()}
          onCopyDiagnosticId={vi.fn()}
          onSignOutDevice={vi.fn(async () => true)}
          onToggleControllerOnly={vi.fn(async () => true)}
        />
      </div>,
    );

    // Floating + Add device tooltip opens on click
    await screen.getByRole("button", { name: "+ Add device" }).click();
    await expect.element(screen.getByRole("dialog", { name: "Add a device" })).toBeVisible();

    // Computer shows all 4 directions and applies immediately without confirmation dialog
    await expect.element(screen.getByRole("button", { name: "Both ways" })).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Only this computer uses it" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Only it uses this computer" }))
      .toBeVisible();
    await screen.getByRole("button", { name: "Disconnect" }).click();
    expect(onSetDirection).toHaveBeenCalledWith(macMiniDevice, "disconnected");

    // Inline pencil rename + 4 icon picker
    await screen.getByRole("button", { name: "Rename device" }).click();
    const nameInput = screen.getByLabelText("Device name");
    await nameInput.fill("Studio Mini");
    await screen.getByRole("button", { name: "Save" }).click();
    expect(onSaveIdentity).toHaveBeenCalledWith(macMiniDevice, {
      name: "Studio Mini",
      icon: "desktop",
    });

    // Conditional update button appears when online + updateVersion present
    await expect.element(screen.getByRole("button", { name: "Update to 0.1.4" })).toBeVisible();

    // Ghost "..." menu has 3 items for computer
    await screen.getByRole("button", { name: "More actions" }).click();
    await expect
      .element(screen.getByRole("menuitem", { name: "Copy address for other AI apps" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("menuitem", { name: "Copy diagnostic ID" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("menuitem", { name: "Sign it out of my account" }))
      .toBeVisible();

    // PRD §8.6 copy audit on visible rendered text
    expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);
  });

  it("shows 2 options and 1 menu item for phone, and disables incoming when host is controller-only", async () => {
    await using screen = await render(
      <ConnectDeviceDetailPanel
        device={iphoneDevice}
        host={hostDevice}
        hostConfig={null}
        hostControllerOnly={true}
        mcpUrl={null}
        updatingState={null}
        onSetDirection={vi.fn(async () => {})}
        onSaveIdentity={vi.fn(async () => {})}
        onApprovePending={vi.fn(async () => {})}
        onDenyPending={vi.fn(async () => {})}
        onCopyMcpUrl={vi.fn()}
        onCopyDiagnosticId={vi.fn()}
        onSignOutDevice={vi.fn(async () => true)}
        onToggleControllerOnly={vi.fn(async () => true)}
      />,
    );

    const useHostBtn = screen.getByRole("button", { name: "Uses this computer" });
    await expect.element(useHostBtn).toBeDisabled();
    await expect.element(screen.getByRole("button", { name: "Disconnect" })).toBeEnabled();

    await screen.getByRole("button", { name: "More actions" }).click();
    const items = document.querySelectorAll('[role="menuitem"]');
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain("Sign it out of my account");
  });
});

describe("ConnectAccountCard", () => {
  it("shows the account username ahead of email and renders the user avatar", async () => {
    const avatarDataUrl =
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='34' height='34'%3E%3Ccircle cx='17' cy='17' r='17' fill='%23000'/%3E%3C/svg%3E";
    accountMock.signedIn = true;
    accountMock.name = "Jimmy Wong";
    accountMock.email = "hellojimmywong@gmail.com";
    accountMock.avatar = avatarDataUrl;

    const host = {
      environmentId: EnvironmentId.make("host"),
      environment: { connection: { traceId: null } },
      account: {
        id: null,
        label: null,
        active: true,
        viewerMatches: true,
        canSignOut: true,
        loading: false,
        busy: false,
        error: null,
        signOut: vi.fn(async () => true),
      },
    } as unknown as SharingHost;

    await using screen = await render(<ConnectAccountCard host={host} controllerOnly={false} />);

    await expect.element(screen.getByText("Jimmy Wong")).toBeVisible();
    expect(document.body.textContent).not.toContain("hellojimmywong@gmail.com");
    const img = document.querySelector<HTMLImageElement>("img");
    expect(img?.getAttribute("src")).toBe(avatarDataUrl);
  });

  it("applies pointer cursors to all Connect buttons and matches Settings heading and More settings styles", async () => {
    accountMock.signedIn = true;
    accountMock.name = "Jimmy Wong";
    accountMock.email = "hellojimmywong@gmail.com";
    accountMock.avatar = null;
    accountMock.active = true;

    const host = {
      environmentId: EnvironmentId.make("host"),
      environment: { connection: { traceId: null } },
      configuration: {
        environment: {
          capabilities: { previewTunnelSetting: true },
        },
        settings: DEFAULT_SERVER_SETTINGS,
        managedPolicy: undefined,
      },
      canWriteSettings: true,
      account: {
        id: "acct-1",
        label: "Jimmy Wong",
        active: true,
        viewerMatches: true,
        canSignOut: true,
        loading: false,
        busy: false,
        error: null,
        signOut: vi.fn(async () => true),
      },
    } as unknown as SharingHost;

    await using screen = await render(
      <div>
        <ConnectAccountCard host={host} controllerOnly={false} />
        <ConnectDevicesHeader
          viewMode="map"
          onChangeViewMode={vi.fn()}
          accountEmail="jimmy@example.com"
        />
        <ConnectDeviceStage
          viewMode="map"
          host={hostDevice}
          peers={[macMiniDevice, iphoneDevice]}
          all={[hostDevice, macMiniDevice, iphoneDevice]}
          selectedId="mini"
          onSelect={vi.fn()}
        />
        <ConnectDeviceDetailPanel
          device={macMiniDevice}
          host={hostDevice}
          hostConfig={null}
          hostControllerOnly={false}
          mcpUrl="https://mini.example/mcp"
          updatingState={null}
          onSetDirection={vi.fn(async () => {})}
          onSaveIdentity={vi.fn(async () => {})}
          onApprovePending={vi.fn(async () => {})}
          onDenyPending={vi.fn(async () => {})}
          onCopyMcpUrl={vi.fn()}
          onCopyDiagnosticId={vi.fn()}
          onSignOutDevice={vi.fn(async () => true)}
          onToggleControllerOnly={vi.fn(async () => true)}
        />
        <ConnectMoreSettings host={host} loadBalancingEnvironments={[]} />
      </div>,
    );

    const devicesHeading = screen.getByRole("heading", { name: "My devices" }).element();
    expect(devicesHeading.className).toContain("text-base");
    expect(devicesHeading.className).toContain("font-semibold");

    const moreTrigger = screen.getByRole("button", { name: "More settings" }).element();
    expect(moreTrigger.getAttribute("data-slot")).toBe("collapsible-trigger");
    expect(moreTrigger.closest("h2")).not.toBeNull();
    expect(moreTrigger.textContent).not.toContain("Show");
    expect(moreTrigger.className).toContain("text-base");

    const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")].filter(
      (button) => !button.disabled && button.textContent !== "Update to 0.1.4",
    );
    expect(buttons.length).toBeGreaterThan(8);
    for (const button of buttons) {
      expect(getComputedStyle(button).cursor).toBe("pointer");
    }

    await screen.getByRole("button", { name: "More settings" }).click();
    expect(document.querySelector('[data-slot="settings-group"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-slot="settings-row"]').length).toBe(5);

    const expandedControls = [
      ...document.querySelectorAll<HTMLElement>("button, [role='switch']"),
    ].filter(
      (element) =>
        !(element as HTMLButtonElement).disabled &&
        !element.hasAttribute("data-disabled") &&
        element.textContent !== "Update to 0.1.4",
    );
    expect(expandedControls.length).toBeGreaterThan(12);
    for (const control of expandedControls) {
      expect(getComputedStyle(control).cursor).toBe("pointer");
    }
  });
});
