/**
 * [INPUT]: Finalized desktop Connect UI components (Signed-Out B3, Unified Map/List, Detail Panel, Advanced).
 * [OUTPUT]: Browser tests covering all 3 stages, inline email OTP, direction switching, popover, rename, the guide's first step, the one-time onboarding hint, Advanced load balancing disclosure, and PRD §8.6 copy rules.
 * [POS]: Component-level browser regression suite for the redesigned Connect experience.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  DEFAULT_CLIENT_SETTINGS,
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  type AuthMcpClientAccess,
  type PeerLinkSummary,
} from "@t3tools/contracts";
import { findForbiddenConnectTerms } from "@t3tools/shared/bottega/connect";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { useState } from "react";

import { render, stubGlobal } from "../../../test/render";
import { ToastProvider } from "~/components/ui/toast";
import type { SharingHost } from "~/bottega/access/useSharingAccess";
import { removeLocalStorageItem } from "~/hooks/useLocalStorage";
import {
  __resetClientSettingsPersistenceForTests,
  __setClientSettingsForTests,
} from "~/hooks/useSettings";
import "~/index.css";
import type { EnvironmentPresentation } from "~/state/environments";
import { ConnectAccountCard } from "./ConnectAccountCard";
import {
  resolveConnectDelegationRows,
  type ConnectDelegationMachineInfo,
} from "./connectDelegation.logic";
import { ConnectDeviceDetailPanel } from "./ConnectDeviceDetailPanel";
import { ConnectDevicesHeader, ConnectDeviceStage } from "./ConnectDeviceMap";
import { ConnectControllerOnlyRow } from "./ConnectControllerOnlyRow";
import { ConnectMoreSettings } from "./ConnectMoreSettings";
import { ConnectNoDevicesView } from "./ConnectNoDevicesView";
import { ConnectOnboardingNotice } from "./ConnectOnboardingNotice";
import { ConnectSignedOutView } from "./ConnectSignedOutView";
import type { ConnectDeviceItem } from "./connectDevices.logic";
import { CONNECT_ONBOARDING_HINTS_STORAGE_KEY } from "./connectOnboarding.logic";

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
  activate: vi.fn(),
  updatePreferences: vi.fn(async () => {}),
  signInWith: vi.fn(async () => {}),
  startEmailSignIn: vi.fn(async () => ({ ok: true as const, flow: "sign-in" as const })),
  verifyEmailSignIn: vi.fn(async () => ({ ok: true as const })),
  retryLink: vi.fn(async () => {}),
  signOut: vi.fn(async () => true),
  signOutClient: vi.fn(async () => true),
  revokeDeviceSignIn: vi.fn(async () => "revoked" as const),
  remoteControlOn: true,
  remoteControlPending: null,
  remoteControlBusy: false,
  turnOnRemoteControl: vi.fn(async () => {}),
  turnOffRemoteControl: vi.fn(async () => ({ ok: true as const })),
  turnOffRemoteControlFor: vi.fn(async () => ({ ok: true as const })),
}));

vi.mock("~/bottega/access/AccessAccount", () => ({
  useSharingAccount: () => accountMock,
}));

vi.mock("./ConnectSkyWash", () => ({
  ConnectSkyWash: () => <div data-testid="sky-wash" />,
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
  incompatibility: null,
  connectRefusal: null,
  signInId: null,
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
  remoteControl: "unknown" as const,
  incomingBlocked: false,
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
  incompatibility: null,
  connectRefusal: null,
  signInId: null,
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
  remoteControl: "unknown" as const,
  incomingBlocked: false,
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
  incompatibility: null,
  connectRefusal: null,
  signInId: null,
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
  remoteControl: "unknown" as const,
  incomingBlocked: false,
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
          onRetryDevice={vi.fn(async () => {})}
          onSaveIdentity={onSaveIdentity}
          onApprovePending={vi.fn(async () => {})}
          onDenyPending={vi.fn(async () => {})}
          onCopyMcpUrl={vi.fn()}
          onCopyDiagnosticId={vi.fn()}
          onSignOutDevice={vi.fn(async () => true)}
        />
      </div>,
    );

    // Floating + Add device tooltip opens on click
    await screen.getByRole("button", { name: "+ Add device" }).click();
    await expect.element(screen.getByRole("dialog", { name: "Add a device" })).toBeVisible();

    // bottega: between computers there are no direction options any more.
    expect(screen.getByRole("radiogroup", { name: "Connection direction" }).query()).toBeNull();
    expect(onSetDirection).not.toHaveBeenCalled();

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
        onRetryDevice={vi.fn(async () => {})}
        onSaveIdentity={vi.fn(async () => {})}
        onApprovePending={vi.fn(async () => {})}
        onDenyPending={vi.fn(async () => {})}
        onCopyMcpUrl={vi.fn()}
        onCopyDiagnosticId={vi.fn()}
        onSignOutDevice={vi.fn(async () => true)}
      />,
    );

    const useHostBtn = screen.getByRole("radio", { name: "Uses this computer" });
    await expect.element(useHostBtn).toBeDisabled();
    await expect.element(screen.getByRole("radio", { name: "Disconnect" })).toBeEnabled();

    await screen.getByRole("button", { name: "More actions" }).click();
    const items = document.querySelectorAll('[role="menuitem"]');
    expect(items).toHaveLength(1);
    expect(items[0]?.textContent).toContain("Sign it out of my account");
  });

  it("hides the direction grid and shows a calm recovery strip for offline, connecting, and incompatible computers", async () => {
    const onSetDirection = vi.fn(async () => {});
    const onRetryDevice = vi.fn(async () => {});
    const studioId = EnvironmentId.make("studio");
    const offlineStudio: ConnectDeviceItem = {
      ...macMiniDevice,
      id: "studio",
      name: "Studio Mac",
      status: "offline",
      online: false,
      compatible: true,
      updateVersion: null,
      environment: {
        environmentId: studioId,
        label: "Studio Mac",
        displayUrl: null,
        relayManaged: true,
        entry: {
          enabled: true,
          target: { _tag: "RelayConnectionTarget", environmentId: studioId, label: "Studio Mac" },
        },
        connection: { phase: "reconnecting", error: "Tunnel is offline", traceId: "trc_studio" },
        serverConfig: null,
        refusedRouteIds: [],
      } as never,
      environmentId: studioId,
    };

    {
      await using screen = await render(
        <ConnectDeviceDetailPanel
          device={offlineStudio}
          host={hostDevice}
          hostConfig={null}
          hostControllerOnly={false}
          mcpUrl={null}
          updatingState={null}
          onSetDirection={onSetDirection}
          onRetryDevice={onRetryDevice}
          onSaveIdentity={vi.fn(async () => {})}
          onApprovePending={vi.fn(async () => {})}
          onDenyPending={vi.fn(async () => {})}
          onCopyMcpUrl={vi.fn()}
          onCopyDiagnosticId={vi.fn()}
          onSignOutDevice={vi.fn(async () => true)}
        />,
      );

      await expect.element(screen.getByText("Studio Mac is offline")).toBeVisible();
      expect(screen.getByRole("radiogroup").query()).toBeNull();
      expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);
      await expect.element(screen.getByRole("button", { name: "Retry now" })).toBeVisible();
      expect(screen.getByRole("button", { name: "Disconnect" }).query()).toBeNull();
    }

    // bottega: an old direction choice that still blocks a peer surfaces one "Connect again" step.
    {
      const onSetDirectionBlocked = vi.fn(async () => {});
      const blockedStudio: ConnectDeviceItem = {
        ...offlineStudio,
        direction: "incoming",
        incomingBlocked: true,
      };
      await using screen = await render(
        <ConnectDeviceDetailPanel
          device={blockedStudio}
          host={hostDevice}
          hostConfig={null}
          hostControllerOnly={false}
          mcpUrl={null}
          updatingState={null}
          onSetDirection={onSetDirectionBlocked}
          onRetryDevice={vi.fn(async () => {})}
          onSaveIdentity={vi.fn(async () => {})}
          onApprovePending={vi.fn(async () => {})}
          onDenyPending={vi.fn(async () => {})}
          onCopyMcpUrl={vi.fn()}
          onCopyDiagnosticId={vi.fn()}
          onSignOutDevice={vi.fn(async () => true)}
        />,
      );

      await expect
        .element(screen.getByText("Studio Mac is disconnected from this computer."))
        .toBeVisible();
      await screen.getByRole("button", { name: "Connect again" }).click();
      expect(onSetDirectionBlocked).toHaveBeenCalledWith(blockedStudio, "both");
    }

    const connectingLinux: ConnectDeviceItem = {
      ...macMiniDevice,
      id: "linux",
      name: "Linux Box",
      status: "connecting",
      online: false,
      compatible: true,
      updateVersion: null,
      environment: null,
      environmentId: EnvironmentId.make("linux"),
    };

    {
      await using screen = await render(
        <ConnectDeviceDetailPanel
          device={connectingLinux}
          host={hostDevice}
          hostConfig={null}
          hostControllerOnly={false}
          mcpUrl={null}
          updatingState={null}
          onSetDirection={vi.fn(async () => {})}
          onRetryDevice={vi.fn(async () => {})}
          onSaveIdentity={vi.fn(async () => {})}
          onApprovePending={vi.fn(async () => {})}
          onDenyPending={vi.fn(async () => {})}
          onCopyMcpUrl={vi.fn()}
          onCopyDiagnosticId={vi.fn()}
          onSignOutDevice={vi.fn(async () => true)}
        />,
      );

      await expect.element(screen.getByText("Connecting to Linux Box…")).toBeVisible();
      expect(screen.getByRole("radiogroup").query()).toBeNull();
      expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);
    }

    const incompatibleImac: ConnectDeviceItem = {
      ...macMiniDevice,
      id: "old-imac",
      name: "Old iMac",
      version: "0.1.0",
      status: "offline",
      online: false,
      compatible: false,
      incompatibility: "host-outdated",
      updateVersion: null,
      environment: null,
      environmentId: EnvironmentId.make("old-imac"),
    };

    {
      await using screen = await render(
        <ConnectDeviceDetailPanel
          device={incompatibleImac}
          host={hostDevice}
          hostConfig={null}
          hostControllerOnly={false}
          mcpUrl={null}
          updatingState={null}
          onSetDirection={vi.fn(async () => {})}
          onRetryDevice={vi.fn(async () => {})}
          onSaveIdentity={vi.fn(async () => {})}
          onApprovePending={vi.fn(async () => {})}
          onDenyPending={vi.fn(async () => {})}
          onCopyMcpUrl={vi.fn()}
          onCopyDiagnosticId={vi.fn()}
          onSignOutDevice={vi.fn(async () => true)}
        />,
      );

      await expect
        .element(screen.getByText("This computer is running an older version of Bottega"))
        .toBeVisible();
      expect(screen.getByRole("radiogroup").query()).toBeNull();
      expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);
    }

    {
      await using screen = await render(
        <ConnectDeviceDetailPanel
          device={{
            ...incompatibleImac,
            name: "New Mac Studio",
            version: "0.2.0",
            incompatibility: "client-outdated",
          }}
          host={hostDevice}
          hostConfig={null}
          hostControllerOnly={false}
          mcpUrl={null}
          updatingState={null}
          onSetDirection={vi.fn(async () => {})}
          onRetryDevice={vi.fn(async () => {})}
          onSaveIdentity={vi.fn(async () => {})}
          onApprovePending={vi.fn(async () => {})}
          onDenyPending={vi.fn(async () => {})}
          onCopyMcpUrl={vi.fn()}
          onCopyDiagnosticId={vi.fn()}
          onSignOutDevice={vi.fn(async () => true)}
        />,
      );

      await expect.element(screen.getByText("Update Bottega on this computer")).toBeVisible();
      await expect
        .element(
          screen.getByText(
            "New Mac Studio is running a newer version of Bottega (0.2.0). Update Bottega on this computer to connect.",
          ),
        )
        .toBeVisible();
      expect(screen.getByRole("radiogroup").query()).toBeNull();
      expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);
    }

    // Directly paired Wi-Fi phone (not signed in to the Connect account) does not offer account sign-out.
    {
      const directWifiPhone: ConnectDeviceItem = {
        ...iphoneDevice,
        id: "wifi-phone",
        name: "Direct iPhone",
        relayManaged: false,
        discovered: null,
        proofKeyThumbprint: null,
        incoming: {
          key: "wifi-phone",
          kind: "session",
          method: "wifi",
          connected: true,
          current: false,
          lastActivity: 1_000,
          permission: "standard",
          metadata: { label: "Direct iPhone", deviceType: "mobile", os: "iOS" },
          session: { sessionId: "sess-wifi" } as never,
        },
      };
      await using screen = await render(
        <ConnectDeviceDetailPanel
          device={directWifiPhone}
          host={hostDevice}
          hostConfig={null}
          hostControllerOnly={false}
          mcpUrl={null}
          updatingState={null}
          onSetDirection={vi.fn(async () => {})}
          onRetryDevice={vi.fn(async () => {})}
          onSaveIdentity={vi.fn(async () => {})}
          onApprovePending={vi.fn(async () => {})}
          onDenyPending={vi.fn(async () => {})}
          onCopyMcpUrl={vi.fn()}
          onCopyDiagnosticId={vi.fn()}
          onSignOutDevice={vi.fn(async () => true)}
        />,
      );

      expect(screen.getByRole("button", { name: "More actions" }).query()).toBeNull();
      expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);
    }
  });

  it("disables outgoing directions and shows a sign-in recovery prompt for an incoming-only computer while signed out", async () => {
    const onSignIn = vi.fn();
    const onSetDirection = vi.fn(async () => {});
    const incomingOnlyMini: ConnectDeviceItem = {
      ...macMiniDevice,
      id: "jkt-mini",
      direction: "incoming",
      version: null,
      updateVersion: null,
      environment: null,
      discovered: null,
      incoming: {
        key: "jkt-mini",
        kind: "account",
        method: "connect",
        connected: true,
        current: false,
        lastActivity: 1_000,
        permission: "standard",
        metadata: {
          label: "Mac mini",
          deviceType: "desktop",
          os: "macOS",
          environmentId: EnvironmentId.make("mini"),
        },
        device: {
          proofKeyThumbprint: "jkt-mini",
          verificationCode: "ABCD-1234",
          approvedAt: DateTime.makeUnsafe(1_000),
          client: {
            label: "Mac mini",
            deviceType: "desktop",
            os: "macOS",
            environmentId: EnvironmentId.make("mini"),
          },
        },
      },
    };

    await using screen = await render(
      <ConnectDeviceDetailPanel
        device={incomingOnlyMini}
        host={hostDevice}
        hostConfig={null}
        hostControllerOnly={false}
        mcpUrl={null}
        updatingState={null}
        outgoingUnavailableReason="signed-out"
        onSignIn={onSignIn}
        onSetDirection={onSetDirection}
        onRetryDevice={vi.fn(async () => {})}
        onSaveIdentity={vi.fn(async () => {})}
        onApprovePending={vi.fn(async () => {})}
        onDenyPending={vi.fn(async () => {})}
        onCopyMcpUrl={vi.fn()}
        onCopyDiagnosticId={vi.fn()}
        onSignOutDevice={vi.fn(async () => true)}
      />,
    );

    expect(screen.getByRole("radiogroup", { name: "Connection direction" }).query()).toBeNull();

    const signInButton = screen.getByRole("button", { name: "Sign in" });
    await expect.element(signInButton).toBeVisible();
    await signInButton.click();
    expect(onSignIn).toHaveBeenCalledOnce();
    expect(onSetDirection).not.toHaveBeenCalled();
    expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);

    // An enabled cached relay-only computer that is offline/reconnecting when auth fails
    // shows authentication recovery instead of a futile "Retry now" button.
    const onRetrySignIn = vi.fn();
    const cachedOfflineRelayMini: ConnectDeviceItem = {
      ...macMiniDevice,
      status: "reconnecting",
      online: false,
      direction: "both",
      environment: {
        ...macMiniDevice.environment!,
        entry: {
          enabled: true,
          target: {
            _tag: "RelayConnectionTarget",
            environmentId: EnvironmentId.make("mini"),
            label: "Mac mini",
          },
        },
        connection: { phase: "reconnecting", error: "Missing session", traceId: null },
      } as never,
    };
    await screen.rerender(
      <ConnectDeviceDetailPanel
        device={cachedOfflineRelayMini}
        host={hostDevice}
        hostConfig={null}
        hostControllerOnly={false}
        mcpUrl={null}
        updatingState={null}
        hasAccountSession={false}
        outgoingUnavailableReason="sign-in-failed"
        onRetrySignIn={onRetrySignIn}
        onSetDirection={onSetDirection}
        onRetryDevice={vi.fn(async () => {})}
        onSaveIdentity={vi.fn(async () => {})}
        onApprovePending={vi.fn(async () => {})}
        onDenyPending={vi.fn(async () => {})}
        onCopyMcpUrl={vi.fn()}
        onCopyDiagnosticId={vi.fn()}
        onSignOutDevice={vi.fn(async () => true)}
      />,
    );
    expect(screen.getByRole("button", { name: "Retry now" }).query()).toBeNull();
    const retrySignInButton = screen.getByRole("button", { name: "Try again" });
    await expect.element(retrySignInButton).toBeVisible();
    await retrySignInButton.click();
    expect(onRetrySignIn).toHaveBeenCalledOnce();
    expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);
  });
});

describe("ConnectAccountCard", () => {
  it("shows the account username ahead of email and renders the user avatar", async () => {
    const avatarDataUrl =
      "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='34' height='34'%3E%3Ccircle cx='17' cy='17' r='17' fill='%23000'/%3E%3C/svg%3E";
    accountMock.signInStatus = "ready";
    accountMock.signedIn = true;
    accountMock.userId = "user_1";
    accountMock.name = "Alex Rivera";
    accountMock.email = "alex@example.com";
    accountMock.avatar = avatarDataUrl;
    accountMock.error = null;
    accountMock.hostDenial = null;
    accountMock.outOfComputers = false;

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

    await expect.element(screen.getByText("Alex Rivera")).toBeVisible();
    expect(document.body.textContent).not.toContain("alex@example.com");
    const img = document.querySelector<HTMLImageElement>("img");
    expect(img?.getAttribute("src")).toBe(avatarDataUrl);
  });

  it("wires Sign in, client-only Switch account, and host Disconnect computer separately while surfacing unlink errors", async () => {
    accountMock.signInStatus = "ready";
    accountMock.signedIn = false;
    accountMock.userId = null;
    accountMock.name = null;
    accountMock.email = null;
    accountMock.avatar = null;
    accountMock.error = null;
    accountMock.hostDenial = null;
    accountMock.outOfComputers = false;
    accountMock.activate.mockClear();
    accountMock.signOutClient.mockClear();

    const hostSignOut = vi.fn(async () => false);
    const makeHost = (error: string | null) =>
      ({
        environmentId: EnvironmentId.make("host"),
        environment: { connection: { traceId: null } },
        account: {
          id: "user_alex",
          label: "Alex Rivera",
          active: true,
          viewerMatches: false,
          canSignOut: true,
          loading: false,
          busy: false,
          error,
          signOut: hostSignOut,
        },
      }) as unknown as SharingHost;

    // 1. Signed-out split-brain: Sign in recovers client session; Disconnect computer unlinks host and shows errors.
    {
      await using screen = await render(
        <ConnectAccountCard host={makeHost(null)} controllerOnly={false} />,
      );
      await screen.getByRole("button", { name: "Sign in" }).click();
      expect(accountMock.activate).toHaveBeenCalledWith(true);

      await screen.getByRole("button", { name: "Disconnect computer" }).click();
      await screen.getByRole("button", { name: "Disconnect", exact: true }).click();
      expect(hostSignOut).toHaveBeenCalledOnce();
      await screen.rerender(
        <ConnectAccountCard host={makeHost("Could not sign out.")} controllerOnly={false} />,
      );
      await expect.element(screen.getByRole("alert")).toHaveTextContent("Could not sign out.");
      expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);
    }

    // 2. Account mismatch: Switch account signs out only the client, preserving the host link.
    accountMock.signedIn = true;
    accountMock.userId = "user_other";
    accountMock.name = "Other User";
    hostSignOut.mockClear();
    {
      await using screen = await render(
        <ConnectAccountCard host={makeHost(null)} controllerOnly={false} />,
      );
      await screen.getByRole("button", { name: "Switch account" }).click();
      await screen.getByRole("alertdialog").getByRole("button", { name: "Switch account" }).click();
      expect(accountMock.signOutClient).toHaveBeenCalledOnce();
      expect(hostSignOut).not.toHaveBeenCalled();
      expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);
    }
  });
});

function makeLoadBalancingEnvironment(input: {
  readonly id: string;
  readonly label: string;
  readonly primary?: boolean;
}): EnvironmentPresentation {
  const environmentId = EnvironmentId.make(input.id);
  return {
    environmentId,
    label: input.label,
    relayManaged: !input.primary,
    displayUrl: null,
    entry: {
      environmentId,
      enabled: true,
      target: input.primary
        ? { _tag: "PrimaryConnectionTarget" }
        : { _tag: "RelayConnectionTarget", environmentId, label: input.label },
    },
    connection: {
      phase: "connected",
    },
    serverConfig: {
      environment: {
        environmentId,
        label: input.label,
        platform: { os: "darwin", arch: "arm64", machine: input.primary ? "laptop" : "mac-mini" },
        serverVersion: "0.1.5",
        orchestrationProtocolVersion: 2,
        capabilities: { repositoryIdentity: true, serverSelfUpdate: "desktop-managed" },
      },
      settings: DEFAULT_SERVER_SETTINGS,
    },
  } as unknown as EnvironmentPresentation;
}

describe("ConnectMoreSettings", () => {
  it("opens Advanced and only expands load-balancing options while its switch is on", async () => {
    using cleanup = new DisposableStack();
    cleanup.defer(() => __resetClientSettingsPersistenceForTests());
    __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);

    const host = {
      environmentId: EnvironmentId.make("host"),
      canWriteSettings: true,
      configuration: {
        environment: {
          capabilities: { previewTunnelSetting: true },
        },
        settings: DEFAULT_SERVER_SETTINGS,
      },
      account: {
        id: "acct_1",
        label: "alex@example.com",
        active: true,
        viewerMatches: true,
        canSignOut: true,
        loading: false,
        busy: false,
        error: null,
        signOut: vi.fn(async () => true),
      },
    } as unknown as SharingHost;

    const environments = [
      makeLoadBalancingEnvironment({ id: "host", label: "Jimmy's MacBook Pro", primary: true }),
      makeLoadBalancingEnvironment({ id: "mini", label: "Mac mini" }),
    ];

    await using screen = await render(
      <ConnectMoreSettings host={host} loadBalancingEnvironments={environments} />,
    );

    const advancedTrigger = screen.getByRole("button", { name: "Advanced" });
    await expect.element(advancedTrigger).toBeVisible();
    await advancedTrigger.click();

    const loadBalancingSwitch = screen.getByRole("switch", {
      name: "Send tasks to an idle computer automatically",
    });
    await expect.element(loadBalancingSwitch).toBeVisible();
    await expect.element(loadBalancingSwitch).toHaveAttribute("aria-checked", "false");

    // When off, there is no manual disclosure trigger and clicking the row does not expand it.
    expect(
      screen.getByRole("button", { name: /Send tasks to an idle computer automatically/i }).query(),
    ).toBeNull();
    await screen.getByText("Send tasks to an idle computer automatically").click();
    expect(screen.getByLabelText("Jimmy's MacBook Pro load preference").query()).toBeNull();
    expect(screen.getByLabelText("Mac mini load preference").query()).toBeNull();

    // Turning the switch on automatically reveals per-machine weight controls.
    await loadBalancingSwitch.click();
    await expect.element(loadBalancingSwitch).toHaveAttribute("aria-checked", "true");
    await expect
      .element(screen.getByLabelText("Jimmy's MacBook Pro load preference"))
      .toBeVisible();
    await expect.element(screen.getByLabelText("Mac mini load preference")).toBeVisible();

    // Turning the switch off collapses the per-machine weight controls again.
    await loadBalancingSwitch.click();
    await expect.element(loadBalancingSwitch).toHaveAttribute("aria-checked", "false");
    await vi.waitFor(() => {
      expect(screen.getByLabelText("Jimmy's MacBook Pro load preference").query()).toBeNull();
      expect(screen.getByLabelText("Mac mini load preference").query()).toBeNull();
    });
  });
});

describe("Hosted Web / controller-only peer-to-peer delegation (no primary)", () => {
  it("switches between two connected computers without a primary and toggles, updates, and revokes delegation", async () => {
    const studioDevice: ConnectDeviceItem = {
      ...macMiniDevice,
      id: "studio",
      name: "Studio Mac",
      environmentId: EnvironmentId.make("studio"),
    };
    const peers = [macMiniDevice, studioDevice];
    const discovered = new Map([
      [
        "mini",
        {
          environment: {
            environmentId: EnvironmentId.make("mini"),
            label: "Mac mini",
            endpoint: {
              providerKind: "cloudflare",
              httpBaseUrl: "https://mini.relay.example.test",
              wsBaseUrl: "wss://mini.relay.example.test",
            },
          } as never,
          availability: "online" as const,
          status: Option.none(),
          error: Option.none(),
        },
      ],
      [
        "studio",
        {
          environment: {
            environmentId: EnvironmentId.make("studio"),
            label: "Studio Mac",
            endpoint: {
              providerKind: "cloudflare",
              httpBaseUrl: "https://studio.relay.example.test",
              wsBaseUrl: "wss://studio.relay.example.test",
            },
          } as never,
          availability: "online" as const,
          status: Option.none(),
          error: Option.none(),
        },
      ],
    ]);

    const toInfo = (d: ConnectDeviceItem): ConnectDelegationMachineInfo => ({
      environmentId: d.environmentId!,
      name: d.name,
      role: d.role,
      online: true,
      connected: true,
      compatible: true,
      pendingApproval: false,
      direction: d.direction,
      offersLinks: true,
      canWriteAccess: true,
      hasReachableUrls: true,
    });

    function HostedConnectHarness() {
      const [selectedId, setSelectedId] = useState<string>("mini");
      const [linksBySource, setLinksBySource] = useState<
        Readonly<Record<string, ReadonlyArray<PeerLinkSummary>>>
      >({});
      const selected = peers.find((p) => p.id === selectedId) ?? peers[0]!;
      const infos = peers.map(toInfo);
      const selectedInfo = infos.find((info) => info.environmentId === selected.environmentId)!;
      const rows = resolveConnectDelegationRows({
        selected: selectedInfo,
        primary: null,
        peers: infos,
        hostControllerOnly: true,
        now: DateTime.makeUnsafe("2026-12-12T00:00:00Z"),
        sameAccountScope: { connect: discovered },
        primaryLinks: [],
        selectedLinks: linksBySource[selected.environmentId!] ?? [],
        incomingSessionsByHost: new Map(),
      });

      const handleSet = async (
        row: (typeof rows)[number],
        access: AuthMcpClientAccess,
      ): Promise<void> => {
        const nextLink: PeerLinkSummary = {
          environmentId: row.targetEnvironmentId,
          label: row.targetName,
          urls: [`https://${row.targetEnvironmentId}.relay.example.test`],
          access,
          linkedAt: DateTime.makeUnsafe("2026-12-12T00:00:00Z"),
          expiresAt: DateTime.makeUnsafe("2027-03-12T00:00:00Z"),
          lastReachedAt: DateTime.makeUnsafe("2026-12-12T00:00:00Z"),
          lastError: null,
          status: "reachable",
        };
        setLinksBySource((prev) => ({
          ...prev,
          [row.sourceEnvironmentId]: [
            ...(prev[row.sourceEnvironmentId] ?? []).filter(
              (link) => link.environmentId !== row.targetEnvironmentId,
            ),
            nextLink,
          ],
        }));
      };

      const handleDisable = async (row: (typeof rows)[number]): Promise<void> => {
        setLinksBySource((prev) => ({
          ...prev,
          [row.sourceEnvironmentId]: (prev[row.sourceEnvironmentId] ?? []).filter(
            (link) => link.environmentId !== row.targetEnvironmentId,
          ),
        }));
      };

      return (
        <div>
          <ConnectDeviceStage
            viewMode="list"
            host={null}
            peers={peers}
            all={peers}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
          <ConnectDeviceDetailPanel
            device={selected}
            host={null}
            hostConfig={null}
            hostControllerOnly
            mcpUrl={null}
            updatingState={null}
            delegationRows={rows}
            onSetDirection={vi.fn(async () => {})}
            onSetDelegation={handleSet}
            onDisableDelegation={handleDisable}
            onRetryDevice={vi.fn(async () => {})}
            onSaveIdentity={vi.fn(async () => {})}
            onApprovePending={vi.fn(async () => {})}
            onDenyPending={vi.fn(async () => {})}
            onCopyMcpUrl={vi.fn()}
            onCopyDiagnosticId={vi.fn()}
            onSignOutDevice={vi.fn(async () => true)}
          />
        </div>
      );
    }

    await using screen = await render(<HostedConnectHarness />);

    // Without a primary environment, Mac mini offers delegation to Studio Mac.
    const miniToStudio = screen.getByRole("switch", {
      name: "Let agents on Mac mini use Studio Mac",
    });
    await expect.element(miniToStudio).toHaveAttribute("aria-checked", "false");
    expect(findForbiddenConnectTerms(document.body.textContent ?? "")).toEqual([]);

    // Enabling delegation reveals the live permission picker at Supervised.
    await miniToStudio.click();
    await expect.element(miniToStudio).toHaveAttribute("aria-checked", "true");
    await expect.element(screen.getByText("Ready")).toBeVisible();
    await expect
      .element(screen.getByRole("combobox", { name: "Agent permission level" }))
      .toBeVisible();

    // Selecting Studio Mac lets the user manage the opposite direction (Studio Mac -> Mac mini).
    await screen.getByRole("option", { name: /Studio Mac/i }).click();
    const studioToMini = screen.getByRole("switch", {
      name: "Let agents on Studio Mac use Mac mini",
    });
    await expect.element(studioToMini).toHaveAttribute("aria-checked", "false");

    // Switching back to Mac mini preserves the enabled link and turning it off revokes it.
    await screen.getByRole("option", { name: /Mac mini/i }).click();
    await expect.element(miniToStudio).toHaveAttribute("aria-checked", "true");
    await miniToStudio.click();
    await expect.element(miniToStudio).toHaveAttribute("aria-checked", "false");
  });
});

// bottega: the remote control switch rows on this computer's card and on a peer card.
describe("remote control rows", () => {
  function panelProps(overrides?: Record<string, unknown>) {
    return {
      device: hostDevice,
      host: hostDevice,
      hostConfig: null,
      hostControllerOnly: false,
      mcpUrl: null,
      updatingState: null,
      onSetDirection: vi.fn(async () => {}),
      onRetryDevice: vi.fn(async () => {}),
      onSaveIdentity: vi.fn(async () => {}),
      onApprovePending: vi.fn(async () => {}),
      onDenyPending: vi.fn(async () => {}),
      onCopyMcpUrl: vi.fn(),
      onCopyDiagnosticId: vi.fn(),
      onSignOutDevice: vi.fn(async () => true),
      ...overrides,
    } as const;
  }

  function remoteControlRow(
    overrides?: Partial<{
      state: "on" | "off";
      busy: boolean;
      unavailableReason: string | null;
      onTurnOn: () => void;
      onTurnOff: () => Promise<
        { readonly ok: true } | { readonly ok: false; readonly reason: string | null }
      >;
    }>,
  ) {
    return {
      state: "on" as const,
      busy: false,
      unavailableReason: null,
      onTurnOn: vi.fn(),
      onTurnOff: vi.fn(async () => ({ ok: true as const })),
      ...overrides,
    };
  }

  it("turning off this computer asks no confirmation, and a failure surfaces as an error toast with its reason", async () => {
    const onTurnOff = vi.fn(async () => ({
      ok: false as const,
      reason: "Could not reach Bottega Connect. Check your network.",
    }));
    await using screen = await render(
      <ToastProvider>
        <ConnectDeviceDetailPanel
          {...panelProps({ remoteControl: remoteControlRow({ onTurnOff }) })}
        />
      </ToastProvider>,
    );

    await screen.getByRole("switch", { name: "Remote control" }).click();
    await vi.waitFor(() => {
      expect(onTurnOff).toHaveBeenCalledOnce();
    });
    expect(screen.getByRole("alertdialog").query()).toBeNull();
    await expect.element(page.getByText("Could not turn off remote control.")).toBeVisible();
    await expect
      .element(page.getByText("Could not reach Bottega Connect. Check your network."))
      .toBeVisible();
  });

  it("reads 'Turning off…' for the whole operation even when the row remounts mid-flight", async () => {
    let finishTurnOff: (result: { readonly ok: true }) => void = () => {};
    function Harness() {
      // The account-level owner of the requested operation: the state refresh flips to off,
      // the page stage changes (zero peers → connected), and the row mounts anew — the
      // requested operation survives because the account, not the row, remembers it.
      const [row, setRow] = useState<{
        state: "on" | "off";
        busy: boolean;
        pending: "on" | "off" | null;
        stage: number;
      }>({ state: "on", busy: false, pending: null, stage: 0 });
      return (
        <ConnectDeviceDetailPanel
          key={row.stage}
          {...panelProps({
            remoteControl: {
              ...remoteControlRow(),
              state: row.state,
              busy: row.busy,
              pending: row.pending,
              onTurnOff: () => {
                setRow({ state: "off", busy: true, pending: "off", stage: 1 });
                return new Promise<{ readonly ok: true }>((resolve) => {
                  finishTurnOff = resolve;
                });
              },
            },
          })}
        />
      );
    }
    await using screen = await render(<Harness />);

    await screen.getByRole("switch", { name: "Remote control" }).click();
    await expect.element(page.getByText("Turning off…")).toBeVisible();
    expect(page.getByText("Turning on…").query()).toBeNull();
    await expect
      .element(screen.getByRole("switch", { name: "Remote control" }))
      .toHaveAttribute("aria-checked", "false");
    finishTurnOff({ ok: true });
  });

  it("turning on has no confirmation", async () => {
    const onTurnOn = vi.fn();
    await using screen = await render(
      <ConnectDeviceDetailPanel
        {...panelProps({ remoteControl: remoteControlRow({ state: "off", onTurnOn }) })}
      />,
    );

    await screen.getByRole("switch", { name: "Remote control" }).click();
    expect(onTurnOn).toHaveBeenCalledOnce();
    expect(screen.getByRole("alertdialog").query()).toBeNull();
  });

  const tunnelPeer: ConnectDeviceItem = {
    ...macMiniDevice,
    remoteControl: "on",
    discovered: {
      environment: {
        environmentId: macMiniDevice.environmentId,
        label: "Mac mini",
        endpoint: {
          httpBaseUrl: "https://mini.example",
          wsBaseUrl: "wss://mini.example",
          providerKind: "cloudflare_tunnel",
        },
        linkedAt: DateTime.makeUnsafe(1000),
      },
      availability: "online",
      status: Option.none(),
      error: Option.none(),
    } as never,
  };

  function peerPanelProps(device: ConnectDeviceItem, overrides?: Record<string, unknown>) {
    return {
      ...panelProps({ device }),
      device,
      onTurnOffDeviceRemoteControl: vi.fn(async () => ({ ok: true as const })),
      ...overrides,
    } as const;
  }

  it("a peer the page turned off reads off with its switch disabled before the listing arrives", async () => {
    // What the page's overlay produces after the handler answers ok: the row reads off even
    // though the relay listing has not caught up, and the switch cannot take a second click.
    const overlaidOffPeer: ConnectDeviceItem = { ...tunnelPeer, remoteControl: "off" };
    await using screen = await render(
      <ConnectDeviceDetailPanel {...peerPanelProps(overlaidOffPeer)} />,
    );

    const switchControl = screen.getByRole("switch", { name: "Remote control" });
    await expect.element(switchControl).toHaveAttribute("aria-checked", "false");
    await expect.element(switchControl).toBeDisabled();
  });

  it("turns a peer off through its switch row inside the clipped page container", async () => {
    const onTurnOffDevice = vi.fn(async () => ({ ok: false as const, reason: null }));
    await using screen = await render(
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <ConnectDeviceStage
          viewMode="map"
          host={hostDevice}
          peers={[tunnelPeer]}
          all={[hostDevice, tunnelPeer]}
          selectedId={tunnelPeer.id}
          onSelect={vi.fn()}
        />
        <ConnectDeviceDetailPanel
          {...peerPanelProps(tunnelPeer, { onTurnOffDeviceRemoteControl: onTurnOffDevice })}
        />
      </div>,
    );

    await screen.getByRole("switch", { name: "Remote control" }).click();
    await expect
      .element(screen.getByRole("alertdialog", { name: "Turn off remote control for Mac mini?" }))
      .toBeVisible();
    expect(onTurnOffDevice).not.toHaveBeenCalled();

    // The handler reports the failure in a toast; the dialog closes either way.
    await screen.getByRole("button", { name: "Turn off" }).click();
    await vi.waitFor(() => {
      expect(onTurnOffDevice).toHaveBeenCalledOnce();
      expect(
        screen.getByRole("alertdialog", { name: "Turn off remote control for Mac mini?" }).query(),
      ).toBeNull();
    });
  });
});

// bottega: no direction options between computers; what remains is remote control and one
// "Connect again" recovery for old choices.
describe("slice B2 computer cards", () => {
  function panelProps(overrides?: Record<string, unknown>) {
    return {
      device: macMiniDevice,
      host: hostDevice,
      hostConfig: null,
      hostControllerOnly: false,
      mcpUrl: null,
      updatingState: null,
      onSetDirection: vi.fn(async () => {}),
      onRetryDevice: vi.fn(async () => {}),
      onSaveIdentity: vi.fn(async () => {}),
      onApprovePending: vi.fn(async () => {}),
      onDenyPending: vi.fn(async () => {}),
      onCopyMcpUrl: vi.fn(),
      onCopyDiagnosticId: vi.fn(),
      onSignOutDevice: vi.fn(async () => true),
      ...overrides,
    } as const;
  }

  it("shows the two phone-style tiles for a computer whose remote control is off", async () => {
    const offComputer: ConnectDeviceItem = {
      ...macMiniDevice,
      direction: "incoming",
      remoteControl: "off",
      // The two-choice tiles exist only while there is an incoming side to manage.
      incoming: { kind: "account", connected: true } as never,
    };
    await using screen = await render(
      <ConnectDeviceDetailPanel {...panelProps({ device: offComputer })} />,
    );
    await expect
      .element(screen.getByRole("radio", { name: "Uses this computer" }))
      .toHaveAttribute("aria-checked", "true");
    await expect.element(screen.getByRole("radio", { name: "Disconnect" })).toBeEnabled();
    expect(screen.getByRole("radio", { name: "Both ways" }).query()).toBeNull();
  });

  it("shows the Connect again notice for a disabled outgoing entry and clears it in one step", async () => {
    const onSetDirection = vi.fn(async () => {});
    const disabledOutgoing: ConnectDeviceItem = {
      ...macMiniDevice,
      direction: "disconnected",
      online: false,
      status: "offline",
    };
    await using screen = await render(
      <ConnectDeviceDetailPanel {...panelProps({ device: disabledOutgoing, onSetDirection })} />,
    );
    await expect
      .element(screen.getByText("Mac mini is disconnected from this computer."))
      .toBeVisible();
    await screen.getByRole("button", { name: "Connect again" }).click();
    expect(onSetDirection).toHaveBeenCalledWith(disabledOutgoing, "both");
  });

  it("shows the Connect again notice for a blocked peer while this computer is on", async () => {
    const onSetDirection = vi.fn(async () => {});
    const blockedPeer: ConnectDeviceItem = {
      ...macMiniDevice,
      direction: "outgoing",
      incomingBlocked: true,
    };
    await using screen = await render(
      <ConnectDeviceDetailPanel {...panelProps({ device: blockedPeer, onSetDirection })} />,
    );
    await screen.getByRole("button", { name: "Connect again" }).click();
    expect(onSetDirection).toHaveBeenCalledWith(blockedPeer, "both");
  });

  it("shows no Connect again notice for a healthy on-peer", async () => {
    await using screen = await render(<ConnectDeviceDetailPanel {...panelProps()} />);
    expect(screen.getByRole("button", { name: "Connect again" }).query()).toBeNull();
    expect(screen.getByText(/is disconnected from this computer/).query()).toBeNull();
  });

  it("hides the Connect again notice for a blocked peer while this computer's remote control is off", async () => {
    const blockedPeer: ConnectDeviceItem = {
      ...macMiniDevice,
      direction: "outgoing",
      incomingBlocked: true,
    };
    await using screen = await render(
      <ConnectDeviceDetailPanel
        {...panelProps({ device: blockedPeer, hostRemoteControlOff: true })}
      />,
    );
    expect(screen.getByRole("button", { name: "Connect again" }).query()).toBeNull();
  });

  it("has no Only control other computers switch on the host card", async () => {
    await using screen = await render(
      <ConnectDeviceDetailPanel {...panelProps({ device: hostDevice })} />,
    );
    expect(screen.getByRole("switch", { name: "Only control other computers" }).query()).toBeNull();
  });

  it("shows the controller-only switch in More settings and confirms before restarting", async () => {
    using _bridge = stubGlobal("desktopBridge", {
      setLocalEnvironmentEnabled: vi.fn(),
      getLocalEnvironmentEnabled: () => true,
    });
    const onToggleControllerOnly = vi.fn(async () => true);
    const host = {
      environmentId: EnvironmentId.make("host"),
      canWriteSettings: true,
      configuration: {
        environment: { capabilities: { previewTunnelSetting: true } },
        settings: DEFAULT_SERVER_SETTINGS,
      },
      account: {
        id: "acct_1",
        label: "alex@example.com",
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
      <ConnectMoreSettings
        host={host}
        loadBalancingEnvironments={[]}
        onToggleControllerOnly={onToggleControllerOnly}
      />,
    );
    await screen.getByRole("button", { name: "Advanced" }).click();

    const toggle = screen.getByRole("switch", { name: "Only control other computers" });
    await expect.element(toggle).toBeVisible();
    await toggle.click();
    const confirmButton = screen.getByRole("button", { name: "Restart and turn on" });
    await expect.element(confirmButton).toBeVisible();
    expect(onToggleControllerOnly).not.toHaveBeenCalled();
    await confirmButton.click();
    expect(onToggleControllerOnly).toHaveBeenCalledWith(true);
  });
});

describe("no-devices guide and standalone controller-only row", () => {
  const noDevicesHost = {
    environmentId: EnvironmentId.make("host"),
    canWriteSettings: true,
    configuration: {
      environment: { capabilities: { previewTunnelSetting: true } },
      settings: DEFAULT_SERVER_SETTINGS,
    },
    account: {
      id: "acct_1",
      label: "alex@example.com",
      active: true,
      viewerMatches: true,
      canSignOut: true,
      loading: false,
      busy: false,
      error: null,
      signOut: vi.fn(async () => true),
    },
  } as unknown as SharingHost;

  it("zero peers: the guide's first step turns remote control off and on in one click, with no confirmation", async () => {
    accountMock.signedIn = true;
    accountMock.remoteControlOn = true;
    accountMock.busy = false;
    accountMock.hostDenial = null;
    accountMock.turnOffRemoteControl = vi.fn(async () => ({ ok: true as const }));
    accountMock.turnOnRemoteControl = vi.fn(async () => {});
    try {
      {
        await using screen = await render(
          <ConnectNoDevicesView host={noDevicesHost} controllerOnly={false} />,
        );

        const rowSwitch = screen.getByRole("switch", { name: "Remote control" });
        await expect.element(rowSwitch).toBeVisible();
        await rowSwitch.click();
        await vi.waitFor(() => {
          expect(accountMock.turnOffRemoteControl).toHaveBeenCalledOnce();
        });
        expect(screen.getByRole("alertdialog").query()).toBeNull();
      }

      // Off: the first step is the thing to do, and its switch is the action.
      accountMock.remoteControlOn = false;
      await using screen = await render(
        <ConnectNoDevicesView host={noDevicesHost} controllerOnly={false} />,
      );
      await screen.getByRole("switch", { name: "Remote control" }).click();
      expect(accountMock.turnOnRemoteControl).toHaveBeenCalledOnce();
      expect(screen.getByRole("alertdialog").query()).toBeNull();
    } finally {
      accountMock.signedIn = false;
      accountMock.remoteControlOn = true;
    }
  });

  it("local environment disabled: the standalone controller-only row asks before allowing agents again", async () => {
    using _bridge = stubGlobal("desktopBridge", {
      setLocalEnvironmentEnabled: vi.fn(async () => {}),
      getLocalEnvironmentEnabled: () => false,
    });
    const onToggleControllerOnly = vi.fn(async () => true);

    await using screen = await render(
      <div className="rounded-xl border border-border bg-card">
        <ConnectControllerOnlyRow onToggleControllerOnly={onToggleControllerOnly} />
      </div>,
    );

    const toggle = screen.getByRole("switch", { name: "Only control other computers" });
    await expect.element(toggle).toBeVisible();
    await toggle.click();
    await expect
      .element(
        screen.getByRole("alertdialog", { name: "Allow running agents on this computer again?" }),
      )
      .toBeVisible();
    expect(onToggleControllerOnly).not.toHaveBeenCalled();

    await screen.getByRole("button", { name: "Restart and turn off" }).click();
    await vi.waitFor(() => {
      expect(onToggleControllerOnly).toHaveBeenCalledWith(false);
    });
  });
});

describe("onboarding hint", () => {
  it("offers a second computer the Open action once, and stays quiet on the next visit", async () => {
    removeLocalStorageItem(CONNECT_ONBOARDING_HINTS_STORAGE_KEY);
    const macBookPro: ConnectDeviceItem = {
      ...macMiniDevice,
      id: "mbp",
      name: "MacBook Pro",
      updateVersion: null,
      remoteControl: "on",
      environmentId: EnvironmentId.make("mbp"),
      environment: {
        environmentId: EnvironmentId.make("mbp"),
        connection: { phase: "connected" },
        serverConfig: { scratchWorkspaceRoot: "/home/scratch" },
      } as never,
    };
    const onOpenComputer = vi.fn();
    const notice = () => (
      <ConnectOnboardingNotice
        accountId="acct_1"
        remoteControlOn={false}
        peers={[macBookPro]}
        onOpenComputer={onOpenComputer}
      />
    );

    {
      await using screen = await render(notice());
      await expect
        .element(screen.getByText("This computer can use MacBook Pro now."))
        .toBeVisible();
      await screen.getByRole("button", { name: "Open MacBook Pro" }).click();
      expect(onOpenComputer).toHaveBeenCalledWith(macBookPro);
    }

    await using screen = await render(notice());
    expect(screen.getByRole("status").query()).toBeNull();
  });
});
