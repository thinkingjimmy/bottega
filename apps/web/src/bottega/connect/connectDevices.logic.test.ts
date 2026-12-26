/**
 * [INPUT]: Pure Connect device graph model and layout helpers.
 * [OUTPUT]: Unit tests for Connect stages, device unification, directions, controller-only mode, and map layout.
 * [POS]: Regression tests for connectDevices.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { CLOUD_CONNECT_SUBJECT, type AuthAccessSnapshot } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts/environment";
import type { ServerConfig } from "@t3tools/contracts/server";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { resolveSignOutHostSettingsPatch } from "@t3tools/shared/bottega/connect";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import type { Discovery } from "@t3tools/client-runtime/relay";
import type { IncomingDevice } from "~/bottega/access/accessState";
import { runConnectDisconnectDelegationCleanup } from "./connectDelegation.logic";
import {
  buildConnectDeviceList,
  canConnectOutgoing,
  canSignOutConnectDevice,
  computeConnectMapLayout,
  executeConnectDirectionChange,
  hasOutgoingConnectEntry,
  mergeIncompleteSignOutDevices,
  switchReplacedOffActive,
  turnedOffIdsUnconfirmed,
  resolveConnectAccountCardNotice,
  resolveConnectStage,
  resolveOutgoingUnavailableReason,
  resolveSidebarConnectCardMode,
  resolveSidebarConnectedDeviceCount,
  retainAccountComputersListed,
  showsRemoteControlOff,
  type ConnectDeviceItem,
} from "./connectDevices.logic";

const envId = (id: string) => EnvironmentId.make(id);

const GENERIC_NAMES = {
  iphone: "iPhone",
  ipad: "iPad",
  "android-phone": "Android phone",
  "android-tablet": "Android tablet",
  phone: "Phone",
  tablet: "Tablet",
} as const;

// The testing resolver renders the English source, enough to pick a label branch.

function makeHostConfig(overrides?: Partial<ServerConfig["settings"]>): ServerConfig {
  return {
    environment: {
      environmentId: envId("host"),
      label: "MacBook Pro",
      platform: { os: "darwin", arch: "arm64", machine: "laptop" },
      serverVersion: "0.1.4",
      orchestrationProtocolVersion: 2,
      capabilities: { repositoryIdentity: true },
    },
    settings: {
      ...DEFAULT_SERVER_SETTINGS,
      ...overrides,
    },
  } as unknown as ServerConfig;
}

function makeIncomingDevice(overrides: {
  key: string;
  label: string;
  deviceType: "desktop" | "mobile" | "tablet";
  os?: string;
  connected?: boolean;
  environmentId?: EnvironmentId;
}): IncomingDevice {
  return {
    key: overrides.key,
    kind: "account",
    method: "connect",
    connected: overrides.connected ?? true,
    current: false,
    lastActivity: 1000,
    permission: "standard",
    metadata: {
      label: overrides.label,
      deviceType: overrides.deviceType,
      ...(overrides.os ? { os: overrides.os } : {}),
      ...(overrides.environmentId ? { environmentId: overrides.environmentId } : {}),
    },
    device: {
      proofKeyThumbprint: overrides.key,
      verificationCode: "ABCD-1234",
      approvedAt: DateTime.makeUnsafe(1000),
      client: {
        label: overrides.label,
        deviceType: overrides.deviceType,
        ...(overrides.os ? { os: overrides.os } : {}),
        ...(overrides.environmentId ? { environmentId: overrides.environmentId } : {}),
      },
    },
  };
}

describe("resolveConnectStage", () => {
  it("resolves signed-out, no-devices, and connected strictly from live state", () => {
    expect(
      resolveConnectStage({
        signedIn: false,
        hostLinked: false,
        peerCount: 0,
        thisComputerReadsOff: false,
        accountComputersListed: true,
      }),
    ).toBe("signed-out");
    expect(
      resolveConnectStage({
        signedIn: true,
        hostLinked: true,
        peerCount: 0,
        thisComputerReadsOff: false,
        accountComputersListed: true,
      }),
    ).toBe("no-devices");
    expect(
      resolveConnectStage({
        signedIn: true,
        hostLinked: true,
        peerCount: 1,
        thisComputerReadsOff: false,
        accountComputersListed: true,
      }),
    ).toBe("connected");
  });

  // bottega: the guide tells a computer that reads off to turn remote control on, which is wrong
  // for a second computer; the two are told apart only once the account's computers are listed.
  it.each([
    { name: "linked and off", hostLinked: true },
    { name: "not linked yet, or its link state still loading", hostLinked: false },
  ])(
    "shows a computer that reads off ($name) the guide only once the account's computers are listed",
    ({ hostLinked }) => {
      const readsOffWithZeroPeers = {
        signedIn: true,
        hostLinked,
        peerCount: 0,
        thisComputerReadsOff: true,
      };
      expect(resolveConnectStage({ ...readsOffWithZeroPeers, accountComputersListed: false })).toBe(
        "connected",
      );
      expect(resolveConnectStage({ ...readsOffWithZeroPeers, accountComputersListed: true })).toBe(
        "no-devices",
      );
      expect(
        resolveConnectStage({
          ...readsOffWithZeroPeers,
          peerCount: 1,
          accountComputersListed: true,
        }),
      ).toBe("connected");
    },
  );

  it("keeps the loaded account list as the answer while a refresh has cleared it", () => {
    const loaded = { accountId: "acct_1", listed: true };
    const notLoaded = { accountId: "acct_1", listed: false };
    const refreshing = { listed: false, refreshing: true };
    expect(
      retainAccountComputersListed(notLoaded, "acct_1", { listed: true, refreshing: false }),
    ).toBe(true);
    // Every refresh starts by clearing the list; the page must not fall back to "not listed".
    expect(retainAccountComputersListed(loaded, "acct_1", refreshing)).toBe(true);
    expect(retainAccountComputersListed(notLoaded, "acct_1", refreshing)).toBe(false);
    // The list of the last account says nothing about the next account's computers.
    expect(retainAccountComputersListed(loaded, "acct_2", refreshing)).toBe(false);
    // A refresh that ended without a list (offline, an error) is not an answer.
    expect(
      retainAccountComputersListed(loaded, "acct_1", { listed: false, refreshing: false }),
    ).toBe(false);
  });
});

describe("buildConnectDeviceList", () => {
  it("deduplicates a computer present in both outgoing discovery and incoming sessions", () => {
    const miniId = envId("mini");
    const result = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig(),
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map([
        [
          miniId,
          {
            environment: {
              environmentId: miniId,
              label: "Mac mini",
              endpoint: {
                httpBaseUrl: "https://mini.example",
                wsBaseUrl: "wss://mini.example",
                providerKind: "cloudflare_tunnel",
              },
              linkedAt: DateTime.makeUnsafe(1000),
            },
            availability: "online",
            status: Option.some({
              descriptor: {
                environmentId: miniId,
                label: "Mac mini",
                platform: { os: "darwin", arch: "arm64", machine: "mac-mini" },
                serverVersion: "0.1.3",
                orchestrationProtocolVersion: 2,
                capabilities: { repositoryIdentity: true },
              },
            }),
            error: Option.none(),
          } as never,
        ],
      ]),
      incomingDevices: [
        makeIncomingDevice({
          key: "other-mac",
          label: "Mac mini",
          deviceType: "desktop",
          os: "macOS",
        }),
        makeIncomingDevice({
          key: "jkt-mini",
          label: "Mac mini",
          deviceType: "desktop",
          os: "macOS",
          environmentId: miniId,
        }),
        makeIncomingDevice({
          key: "jkt-iphone",
          label: "iPhone",
          deviceType: "mobile",
          os: "iOS",
        }),
      ],
      pendingRequests: [],
      removedEnvironmentIds: new Set(),
      hostFallbackName: "MacBook Pro",
      genericDeviceNames: GENERIC_NAMES,
    });

    expect(result.host?.name).toBe("MacBook Pro");
    expect(result.peers).toHaveLength(3);
    expect(result.peers.find((peer) => peer.id === "other-mac")?.environmentId).toBeNull();
    const mini = result.peers.find((peer) => peer.id === miniId);
    const iphone = result.peers.find((peer) => peer.id === "jkt-iphone");
    expect(mini?.role).toBe("computer");
    expect(mini?.direction).toBe("both");
    expect(mini?.proofKeyThumbprint).toBe("jkt-mini");
    expect(iphone?.role).toBe("phone");
    expect(iphone?.direction).toBe("incoming");
    expect(result.onlinePeerCount).toBe(3);
  });

  it("names an incoming phone with a generic label from its OS, desktops unchanged", () => {
    const build = (devices: ReadonlyArray<IncomingDevice>) =>
      buildConnectDeviceList({
        primaryEnvironmentId: envId("host"),
        hostEnvironment: null,
        hostConfig: makeHostConfig(),
        hostControllerOnly: false,
        hostRemoteControlOff: false,
        hostUpdateVersion: null,
        environments: [],
        discoveredEnvironments: new Map(),
        incomingDevices: devices,
        pendingRequests: [],
        removedEnvironmentIds: new Set(),
        hostFallbackName: "MacBook Pro",
        genericDeviceNames: GENERIC_NAMES,
      });

    expect(
      build([
        makeIncomingDevice({
          key: "k2",
          label: "Bottega Mobile",
          deviceType: "mobile",
          os: "Android",
        }),
      ]).peers[0]?.name,
    ).toBe("Android phone");
    expect(
      build([
        makeIncomingDevice({
          key: "k6",
          label: "Bottega Desktop",
          deviceType: "desktop",
          os: "macOS",
        }),
      ]).peers[0]?.name,
    ).toBe("Bottega Desktop");
  });

  it("lets a customization label win over the generic device name", () => {
    const result = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig({
        connectDeviceCustomizations: { "jkt-phone": { label: "Work phone" } },
      }),
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map(),
      incomingDevices: [
        makeIncomingDevice({
          key: "jkt-phone",
          label: "Bottega Mobile",
          deviceType: "mobile",
          os: "Android",
        }),
      ],
      pendingRequests: [],
      removedEnvironmentIds: new Set(),
      hostFallbackName: "MacBook Pro",
      genericDeviceNames: GENERIC_NAMES,
    });
    expect(result.peers[0]?.name).toBe("Work phone");
  });

  it("names a pending approval request from a phone with a generic label from its OS", () => {
    const result = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig(),
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map(),
      incomingDevices: [],
      pendingRequests: [
        {
          id: "req-1",
          scopes: [],
          createdAt: DateTime.makeUnsafe(1000),
          connectDeviceRequest: {
            client: { label: "Bottega Mobile", deviceType: "mobile", os: "Android" },
          },
        } as never,
      ],
      removedEnvironmentIds: new Set(),
      hostFallbackName: "MacBook Pro",
      genericDeviceNames: GENERIC_NAMES,
    });
    const pending = result.peers.find((peer) => peer.status === "pending-approval");
    expect(pending?.role).toBe("phone");
    expect(pending?.name).toBe("Android phone");
  });

  it("keeps remembered disconnected phones with generic labels named from their OS", () => {
    const result = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig({
        disconnectedConnectDevices: [
          { key: "jkt-old", label: "Bottega Mobile", deviceType: "mobile", os: "Android" },
        ],
      }),
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map(),
      incomingDevices: [],
      pendingRequests: [],
      removedEnvironmentIds: new Set(),
      hostFallbackName: "MacBook Pro",
      genericDeviceNames: GENERIC_NAMES,
    });
    expect(result.peers.find((peer) => peer.id === "jkt-old")?.name).toBe("Android phone");
  });

  it("keeps remembered disconnected phones visible and respects controller-only mode", () => {
    const result = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig({
        blockedConnectPeers: ["jkt-old-phone"],
        disconnectedConnectDevices: [
          {
            key: "jkt-old-phone",
            label: "Old iPhone",
            deviceType: "mobile",
            os: "iOS",
          },
        ],
      }),
      hostControllerOnly: true,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map(),
      incomingDevices: [
        makeIncomingDevice({
          key: "jkt-iphone",
          label: "iPhone",
          deviceType: "mobile",
          os: "iOS",
        }),
      ],
      pendingRequests: [],
      removedEnvironmentIds: new Set(),
      hostFallbackName: "MacBook Pro",
      genericDeviceNames: GENERIC_NAMES,
    });

    expect(result.host?.status).toBe("host-controller-only");
    const activePhone = result.peers.find((peer) => peer.id === "jkt-iphone");
    const oldPhone = result.peers.find((peer) => peer.id === "jkt-old-phone");
    expect(activePhone?.status).toBe("host-controller-only");
    expect(activePhone?.direction).toBe("disconnected");
    expect(oldPhone?.status).toBe("disconnected");
    expect(oldPhone?.name).toBe("Old iPhone");
    expect(result.onlinePeerCount).toBe(0);
  });

  it("keeps an allowed-again device listed as offline and incoming until it connects", () => {
    // The user disconnected the iPad and then chose "Uses this computer" again: the block is
    // gone, the record stays, and the device reads Offline instead of disappearing.
    const build = (incomingDevices: IncomingDevice[]) =>
      buildConnectDeviceList({
        primaryEnvironmentId: envId("host"),
        hostEnvironment: null,
        hostConfig: makeHostConfig({
          blockedConnectPeers: [],
          disconnectedConnectDevices: [
            {
              key: "jkt-ipad",
              label: "iPad",
              deviceType: "tablet",
              os: "iPadOS",
              disconnectedAt: 500,
            },
          ],
        }),
        hostControllerOnly: false,
        hostRemoteControlOff: false,
        hostUpdateVersion: null,
        environments: [],
        discoveredEnvironments: new Map(),
        incomingDevices,
        pendingRequests: [],
        removedEnvironmentIds: new Set(),
        hostFallbackName: "MacBook Pro",
        genericDeviceNames: GENERIC_NAMES,
      });

    const waiting = build([]);
    const remembered = waiting.peers.find((peer) => peer.id === "jkt-ipad");
    expect(remembered).toBeDefined();
    expect(remembered?.status).toBe("offline");
    expect(remembered?.direction).toBe("incoming");
    expect(remembered?.incomingBlocked).toBe(false);

    // When it connects again the live entry wins: exactly one iPad, online.
    const connected = build([
      makeIncomingDevice({ key: "jkt-ipad", label: "iPad", deviceType: "tablet", os: "iPadOS" }),
    ]);
    expect(connected.peers.filter((peer) => peer.id === "jkt-ipad")).toHaveLength(1);
    expect(connected.peers.find((peer) => peer.id === "jkt-ipad")?.status).toBe("online");
  });

  it("treats a key blocked without a card as a legacy sign-out, not a disconnect", () => {
    const build = (withCard: boolean) =>
      buildConnectDeviceList({
        primaryEnvironmentId: envId("host"),
        hostEnvironment: null,
        hostConfig: makeHostConfig({
          blockedConnectPeers: ["jkt-iphone"],
          ...(withCard
            ? {
                disconnectedConnectDevices: [
                  { key: "jkt-iphone", label: "iPhone", deviceType: "mobile", os: "iOS" },
                ],
              }
            : {}),
        }),
        hostControllerOnly: false,
        hostRemoteControlOff: false,
        hostUpdateVersion: null,
        environments: [],
        discoveredEnvironments: new Map(),
        incomingDevices: [
          makeIncomingDevice({
            key: "jkt-iphone",
            label: "iPhone",
            deviceType: "mobile",
            os: "iOS",
          }),
        ],
        pendingRequests: [],
        removedEnvironmentIds: new Set(),
        hostFallbackName: "MacBook Pro",
        genericDeviceNames: GENERIC_NAMES,
      });

    // A legacy sign-out must not show as disconnected once the device is connected again.
    expect(build(false).peers.find((peer) => peer.id === "jkt-iphone")?.direction).toBe("incoming");
    expect(build(true).peers.find((peer) => peer.id === "jkt-iphone")?.direction).toBe(
      "disconnected",
    );
  });

  it("distinguishes removed, connecting, offline, and un-adopted incompatible computers", () => {
    const connectingId = envId("linux");
    const reconnectingId = envId("airbook");
    const relayOfflineConnectingId = envId("cold-pro");
    const offlineId = envId("studio");
    const removedId = envId("work");
    const incompatibleId = envId("old-imac");
    const newerId = envId("new-studio");
    const directPreviewId = envId("preview-direct");

    const makeDiscovered = (input: {
      readonly id: EnvironmentId;
      readonly label: string;
      readonly availability: "online" | "offline" | "checking";
      readonly protocolVersion: number;
      readonly serverVersion: string;
    }) =>
      ({
        environment: {
          environmentId: input.id,
          label: input.label,
          endpoint: {
            httpBaseUrl: "https://peer.example",
            wsBaseUrl: "wss://peer.example",
            providerKind: "cloudflare_tunnel",
          },
          linkedAt: DateTime.makeUnsafe(1000),
        },
        availability: input.availability,
        status: Option.some({
          descriptor: {
            environmentId: input.id,
            label: input.label,
            platform: { os: "darwin", arch: "arm64", machine: "desktop" },
            serverVersion: input.serverVersion,
            orchestrationProtocolVersion: input.protocolVersion,
            capabilities: { repositoryIdentity: true },
          },
        }),
        error: Option.none(),
      }) as never;

    const result = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig({
        blockedConnectPeers: [removedId],
      }),
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [
        {
          environmentId: connectingId,
          label: "Linux Box",
          relayManaged: true,
          entry: {
            enabled: true,
            target: {
              _tag: "RelayConnectionTarget",
              environmentId: connectingId,
              label: "Linux Box",
            },
          },
          connection: { phase: "connecting", error: null, traceId: null },
          serverConfig: null,
        } as never,
        {
          environmentId: reconnectingId,
          label: "AirBook",
          relayManaged: true,
          entry: {
            enabled: true,
            target: {
              _tag: "RelayConnectionTarget",
              environmentId: reconnectingId,
              label: "AirBook",
            },
          },
          connection: { phase: "reconnecting", error: null, traceId: null },
          serverConfig: null,
        } as never,
        {
          environmentId: relayOfflineConnectingId,
          label: "Cold Start Pro",
          relayManaged: true,
          entry: {
            enabled: true,
            target: {
              _tag: "RelayConnectionTarget",
              environmentId: relayOfflineConnectingId,
              label: "Cold Start Pro",
            },
          },
          connection: { phase: "connecting", error: null, traceId: null },
          serverConfig: null,
        } as never,
        {
          environmentId: offlineId,
          label: "Studio Mac",
          relayManaged: true,
          entry: {
            enabled: true,
            target: {
              _tag: "RelayConnectionTarget",
              environmentId: offlineId,
              label: "Studio Mac",
            },
          },
          connection: { phase: "reconnecting", error: "Tunnel is offline", traceId: "trc_1" },
          serverConfig: null,
        } as never,
        {
          environmentId: directPreviewId,
          label: "Preview Server",
          relayManaged: false,
          entry: {
            enabled: true,
            target: {
              _tag: "BearerConnectionTarget",
              environmentId: directPreviewId,
              connectionId: "bearer:preview",
              label: "Preview Server",
            },
            profile: Option.none(),
          },
          connection: { phase: "connected", error: null, traceId: null },
          serverConfig: null,
        } as never,
      ],
      discoveredEnvironments: new Map([
        [
          relayOfflineConnectingId,
          makeDiscovered({
            id: relayOfflineConnectingId,
            label: "Cold Start Pro",
            availability: "offline",
            protocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
            serverVersion: "0.1.4",
          }),
        ],
        [
          offlineId,
          makeDiscovered({
            id: offlineId,
            label: "Studio Mac",
            availability: "offline",
            protocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
            serverVersion: "0.1.4",
          }),
        ],
        [
          removedId,
          makeDiscovered({
            id: removedId,
            label: "Work Desktop",
            availability: "online",
            protocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
            serverVersion: "0.1.4",
          }),
        ],
        [
          incompatibleId,
          makeDiscovered({
            id: incompatibleId,
            label: "Old iMac",
            availability: "online",
            protocolVersion: 1,
            serverVersion: "0.1.0",
          }),
        ],
        [
          newerId,
          makeDiscovered({
            id: newerId,
            label: "New Mac Studio",
            availability: "online",
            protocolVersion: ORCHESTRATION_PROTOCOL_VERSION + 1,
            serverVersion: "0.2.0",
          }),
        ],
        [
          directPreviewId,
          makeDiscovered({
            id: directPreviewId,
            label: "Older Relay Host",
            availability: "online",
            protocolVersion: 1,
            serverVersion: "0.1.0",
          }),
        ],
      ]),
      incomingDevices: [],
      pendingRequests: [],
      removedEnvironmentIds: new Set([removedId]),
      hostFallbackName: "MacBook Pro",
      genericDeviceNames: GENERIC_NAMES,
    });

    const linux = result.peers.find((peer) => peer.id === connectingId);
    const airbook = result.peers.find((peer) => peer.id === reconnectingId);
    const coldPro = result.peers.find((peer) => peer.id === relayOfflineConnectingId);
    const studio = result.peers.find((peer) => peer.id === offlineId);
    const work = result.peers.find((peer) => peer.id === removedId);
    const oldImac = result.peers.find((peer) => peer.id === incompatibleId);
    const newStudio = result.peers.find((peer) => peer.id === newerId);
    const directPreview = result.peers.find((peer) => peer.id === directPreviewId);

    expect(linux?.status).toBe("connecting");
    expect(linux?.compatible).toBe(true);
    expect(airbook?.status).toBe("reconnecting");
    expect(coldPro?.status).toBe("connecting");
    expect(studio?.status).toBe("reconnecting");
    expect(studio?.compatible).toBe(true);
    expect(work?.status).toBe("disconnected");
    expect(work?.direction).toBe("disconnected");
    expect(oldImac?.compatible).toBe(false);
    expect(oldImac?.incompatibility).toBe("host-outdated");
    expect(oldImac?.environment).toBeNull();
    expect(newStudio?.compatible).toBe(false);
    expect(newStudio?.incompatibility).toBe("client-outdated");
    expect(directPreview?.compatible).toBe(true);
    expect(directPreview?.incompatibility).toBeNull();
    expect(directPreview?.status).toBe("online");
    expect(result.onlinePeerCount).toBe(1);
  });

  it("propagates connectRefusal only while outgoing is enabled, prefers live discovered versions, and keeps signInId across disconnects", () => {
    const proId = envId("pro");
    const result = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig({
        disconnectedConnectDevices: [
          {
            key: "jkt-disconnected-phone",
            label: "OPPO Find N5",
            deviceType: "mobile",
            os: "Android",
            signInId: "signin-phone",
          },
        ],
      }),
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [
        {
          environmentId: proId,
          label: "MacBook Pro",
          relayManaged: true,
          entry: {
            enabled: true,
            target: {
              _tag: "BearerConnectionTarget",
              environmentId: proId,
              label: "MacBook Pro",
              connectionId: "lan-pro",
            },
            alternateRoutes: [
              {
                target: {
                  _tag: "RelayConnectionTarget",
                  environmentId: proId,
                  label: "MacBook Pro",
                },
              },
            ],
          },
          connection: {
            phase: "error",
            error: "This device was signed out on that computer.",
            traceId: "trc_pro",
            connectRefusal: "signed_out",
          },
          serverConfig: {
            environment: {
              environmentId: proId,
              label: "MacBook Pro",
              platform: { os: "darwin", arch: "arm64", machine: "laptop" },
              serverVersion: "0.1.4",
              orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
              capabilities: { repositoryIdentity: true },
            },
          },
        } as never,
      ],
      discoveredEnvironments: new Map([
        [
          proId,
          {
            environment: {
              environmentId: proId,
              label: "MacBook Pro",
              endpoint: {
                httpBaseUrl: "https://pro.example",
                wsBaseUrl: "wss://pro.example",
                providerKind: "cloudflare_tunnel",
              },
              linkedAt: DateTime.makeUnsafe(1000),
            },
            availability: "online",
            status: Option.some({
              descriptor: {
                environmentId: proId,
                label: "MacBook Pro",
                platform: { os: "darwin", arch: "arm64", machine: "laptop" },
                serverVersion: "0.1.7",
                orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
                capabilities: { repositoryIdentity: true },
              },
            }),
            error: Option.none(),
          } as never,
        ],
      ]),
      incomingDevices: [
        makeIncomingDevice({
          key: "jkt-pro",
          label: "MacBook Pro",
          deviceType: "desktop",
          os: "darwin",
          environmentId: proId,
          connected: true,
        }),
      ],
      pendingRequests: [],
      removedEnvironmentIds: new Set(),
      hostFallbackName: "Mac mini",
      genericDeviceNames: GENERIC_NAMES,
    });

    const pro = result.peers.find((peer) => peer.id === proId);
    const disconnectedPhone = result.peers.find((peer) => peer.id === "jkt-disconnected-phone");
    expect(pro?.connectRefusal).toBe("signed_out");
    expect(pro?.version).toBe("0.1.7");
    expect(disconnectedPhone?.signInId).toBe("signin-phone");
    expect(result.onlinePeerCount).toBe(0);

    const outgoingDisabled = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig(),
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [
        {
          environmentId: proId,
          label: "MacBook Pro",
          relayManaged: true,
          entry: {
            enabled: false,
            target: { _tag: "RelayConnectionTarget", environmentId: proId, label: "MacBook Pro" },
          },
          connection: {
            phase: "error",
            error: "This device was signed out on that computer.",
            traceId: "trc_pro",
            connectRefusal: "signed_out",
          },
          serverConfig: null,
        } as never,
      ],
      discoveredEnvironments: new Map(),
      incomingDevices: [],
      pendingRequests: [],
      removedEnvironmentIds: new Set(),
      hostFallbackName: "Mac mini",
      genericDeviceNames: GENERIC_NAMES,
    });
    expect(outgoingDisabled.peers.find((peer) => peer.id === proId)?.connectRefusal).toBeNull();
  });
});

describe("computeConnectMapLayout", () => {
  it("places phones/servers on left and peer computers on right", () => {
    const result = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig(),
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map([
        [
          envId("mini"),
          {
            environment: {
              environmentId: envId("mini"),
              label: "Mac mini",
              endpoint: {
                httpBaseUrl: "https://mini.example",
                wsBaseUrl: "wss://mini.example",
                providerKind: "cloudflare_tunnel",
              },
              linkedAt: DateTime.makeUnsafe(1000),
            },
            availability: "online",
            status: Option.some({
              descriptor: {
                environmentId: envId("mini"),
                label: "Mac mini",
                platform: { os: "darwin", arch: "arm64", machine: "mac-mini" },
                serverVersion: "0.1.4",
                orchestrationProtocolVersion: 2,
                capabilities: { repositoryIdentity: true },
              },
            }),
            error: Option.none(),
          } as never,
        ],
      ]),
      incomingDevices: [
        makeIncomingDevice({ key: "jkt-iphone", label: "iPhone", deviceType: "mobile" }),
      ],
      pendingRequests: [],
      removedEnvironmentIds: new Set(),
      hostFallbackName: "MacBook Pro",
      genericDeviceNames: GENERIC_NAMES,
    });

    const layout = computeConnectMapLayout(result.peers);
    expect(layout.positions.get("jkt-iphone")?.side).toBe("left");
    expect(layout.positions.get(envId("mini"))?.side).toBe("right");
  });
});

describe("resolveSignOutHostSettingsPatch", () => {
  it("remembers a signed-out phone by key and sign-in id without blocking the key", () => {
    const connectedPhonePatch = resolveSignOutHostSettingsPatch(
      {
        blockedConnectPeers: ["jkt-other"],
        disconnectedConnectDevices: [],
        signedOutConnectDevices: [],
        connectDeviceCustomizations: {
          "jkt-iphone": { label: "Android" },
          "jkt-other": { label: "Keep me" },
        },
      },
      {
        id: "jkt-iphone",
        environmentId: null,
        proofKeyThumbprint: "jkt-iphone",
        signInId: "signin-1",
      },
    );
    expect(connectedPhonePatch).toEqual({
      blockedConnectPeers: ["jkt-other"],
      disconnectedConnectDevices: [],
      signedOutConnectDevices: [{ key: "jkt-iphone", signInId: "signin-1" }],
      connectDeviceCustomizations: { "jkt-iphone": null },
    });

    const disconnectedPhonePatch = resolveSignOutHostSettingsPatch(
      {
        blockedConnectPeers: ["jkt-old-phone"],
        disconnectedConnectDevices: [
          {
            key: "jkt-old-phone",
            label: "Old iPhone",
            deviceType: "mobile",
            os: "iOS",
          },
        ],
        signedOutConnectDevices: [],
      },
      {
        id: "jkt-old-phone",
        environmentId: null,
        proofKeyThumbprint: "jkt-old-phone",
      },
    );
    expect(disconnectedPhonePatch).toEqual({
      blockedConnectPeers: [],
      disconnectedConnectDevices: [],
      signedOutConnectDevices: [{ key: "jkt-old-phone" }],
    });
  });

  it("replaces a stale signed-out entry and clears a signed-out computer's stale blocks", () => {
    const miniId = envId("mini");
    const patch = resolveSignOutHostSettingsPatch(
      {
        blockedConnectPeers: [miniId, "jkt-mini"],
        disconnectedConnectDevices: [
          {
            key: "jkt-mini",
            label: "Mac mini",
            deviceType: "desktop",
            environmentId: miniId,
          },
        ],
        signedOutConnectDevices: [{ key: "jkt-mini", signInId: "signin-old" }],
      },
      {
        id: miniId,
        environmentId: miniId,
        proofKeyThumbprint: "jkt-mini",
        signInId: "signin-new",
      },
    );
    expect(patch).toEqual({
      blockedConnectPeers: [],
      disconnectedConnectDevices: [],
      signedOutConnectDevices: [{ key: "jkt-mini", signInId: "signin-new", environmentId: miniId }],
    });
  });

  it("never exposes a remembered environmentId or direct Wi-Fi proof key as a Connect proofKeyThumbprint, and gates account sign-out to Connect devices", () => {
    const miniId = envId("mini-env-only");
    const hostId = envId("host");
    const hostConfig = makeHostConfig({
      blockedConnectPeers: [miniId],
      disconnectedConnectDevices: [
        {
          key: miniId,
          label: "Mac mini",
          deviceType: "desktop",
          environmentId: miniId,
        },
      ],
    });
    const wifiPhone: IncomingDevice = {
      key: "sess-wifi-1",
      kind: "session",
      method: "wifi",
      connected: true,
      current: false,
      lastActivity: 1_000,
      permission: "standard",
      metadata: { label: "Direct Phone", deviceType: "mobile", os: "iOS" },
      session: {
        sessionId: "sess-wifi-1" as never,
        subject: "one-time-token",
        role: "client",
        scopes: [],
        permissions: [],
        issuedAt: DateTime.makeUnsafe(1_000),
        expiresAt: DateTime.makeUnsafe(9_000),
        lastConnectedAt: DateTime.makeUnsafe(1_000),
        connected: true,
        current: false,
        proofKeyThumbprint: "jkt-wifi-dpop",
      } as never,
    };

    const result = buildConnectDeviceList({
      primaryEnvironmentId: hostId,
      hostEnvironment: null,
      hostConfig,
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map([
        [
          miniId,
          {
            environment: {
              environmentId: miniId,
              label: "Mac mini",
              endpoint: { httpBaseUrl: "https://relay.test", providerKind: "cloudflare_tunnel" },
            },
            status: Option.none(),
          } as never,
        ],
      ]),
      incomingDevices: [wifiPhone],
      pendingRequests: [],
      removedEnvironmentIds: new Set(),
      updateVersionsById: new Map(),
      hostFallbackName: "MacBook Pro",
      genericDeviceNames: GENERIC_NAMES,
    });

    const mini = result.peers.find((peer) => peer.environmentId === miniId);
    expect(mini?.proofKeyThumbprint).toBeNull();
    expect(mini ? canSignOutConnectDevice(mini) : false).toBe(true);

    const directPhone = result.peers.find((peer) => peer.id === "sess-wifi-1");
    expect(directPhone?.proofKeyThumbprint).toBeNull();
    expect(directPhone ? canSignOutConnectDevice(directPhone) : true).toBe(false);

    // Retaining an incomplete incoming-only phone keeps it visible for retry after host revocation,
    // and enriches a still-visible computer with peer-resolved identifiers.
    const retainedPhone = {
      ...directPhone!,
      id: "jkt-phone-lost",
      name: "iPhone 17 Pro",
      relayManaged: true,
      proofKeyThumbprint: "jkt-phone-lost",
      signInId: "signin-phone-lost",
    };
    const retainedMini = {
      ...mini!,
      proofKeyThumbprint: "jkt-mini-resolved",
      signInId: "signin-mini-resolved",
    };
    const merged = mergeIncompleteSignOutDevices({
      host: result.host,
      peers: result.peers,
      incompleteDevices: [retainedPhone, retainedMini],
    });
    expect(merged.peers.find((peer) => peer.id === "jkt-phone-lost")).toMatchObject({
      proofKeyThumbprint: "jkt-phone-lost",
      signInId: "signin-phone-lost",
    });
    expect(merged.peers.find((peer) => peer.environmentId === miniId)).toMatchObject({
      proofKeyThumbprint: "jkt-mini-resolved",
      signInId: "signin-mini-resolved",
    });
  });

  it("ignores incoming peer-link bot sessions when correlating Connect devices", () => {
    const hostId = envId("host");
    const miniId = envId("mini");
    const peerBotSession: IncomingDevice = {
      key: "sess-peer-bot-1",
      kind: "session",
      method: "app",
      connected: true,
      current: false,
      lastActivity: 2_000,
      permission: "standard",
      metadata: {
        label: "Mac mini",
        deviceType: "bot",
        environmentId: miniId,
      },
      session: {
        sessionId: "sess-peer-bot-1" as never,
        subject: "mcp-client",
        role: "client",
        scopes: [],
        permissions: [],
        issuedAt: DateTime.makeUnsafe(1_000),
        expiresAt: DateTime.makeUnsafe(9_000),
        lastConnectedAt: DateTime.makeUnsafe(2_000),
        connected: true,
        current: false,
      } as never,
    };

    const result = buildConnectDeviceList({
      primaryEnvironmentId: hostId,
      hostEnvironment: null,
      hostConfig: makeHostConfig(),
      hostControllerOnly: false,
      hostRemoteControlOff: false,
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map([
        [
          miniId,
          {
            environment: {
              environmentId: miniId,
              label: "Mac mini",
              endpoint: {
                httpBaseUrl: "https://mini.example.test",
                providerKind: "cloudflare_tunnel",
              },
            },
            status: Option.none(),
          } as never,
        ],
      ]),
      incomingDevices: [
        makeIncomingDevice({
          key: "jkt-mini",
          label: "Mac mini",
          deviceType: "desktop",
          os: "darwin",
          environmentId: miniId,
        }),
        peerBotSession,
      ],
      pendingRequests: [],
      removedEnvironmentIds: new Set(),
      updateVersionsById: new Map(),
      hostFallbackName: "MacBook Pro",
      genericDeviceNames: GENERIC_NAMES,
    });

    expect(result.peers).toHaveLength(1);
    const mini = result.peers[0];
    expect(mini?.incoming?.kind).toBe("account");
    expect(mini?.proofKeyThumbprint).toBe("jkt-mini");
  });
});

describe("Connect signed-out split-brain and outgoing availability", () => {
  const baseAccountNoticeInput = {
    hosted: false,
    controllerOnly: false,
    signInStatus: "ready" as const,
    viewerSignedIn: true,
    viewerUserIdKnown: true,
    hostLinked: true,
    hostActive: true,
    hostLoading: false,
    viewerMatchesHost: true,
    hostDenial: null,
    outOfComputers: false,
    hostError: null,
    discoveryOffline: false,
    discoveryError: null,
    discoveryRefreshing: false,
  };

  it("reports every ConnectAccountCard recovery state in priority order without false mismatches", () => {
    expect(resolveConnectAccountCardNotice(baseAccountNoticeInput)).toBeNull();

    // Host stays linked while client Clerk session signed out (MacBook Pro split-brain).
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        viewerSignedIn: false,
        viewerUserIdKnown: false,
        viewerMatchesHost: false,
      }),
    ).toBe("session-signed-out");

    // Clerk failed to load takes precedence over generic signed-out notice.
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        signInStatus: "failed",
        viewerSignedIn: false,
        viewerUserIdKnown: false,
        viewerMatchesHost: false,
      }),
    ).toBe("sign-in-failed");

    // Unavailable Clerk auth on private origins with a linked host surfaces sign-in-unavailable.
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        signInStatus: "unavailable",
        viewerSignedIn: false,
        viewerUserIdKnown: false,
        viewerMatchesHost: false,
      }),
    ).toBe("sign-in-unavailable");

    // Loading Clerk does not prematurely report signed out.
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        signInStatus: "loading",
        viewerSignedIn: false,
        viewerUserIdKnown: false,
        viewerMatchesHost: false,
      }),
    ).toBeNull();

    // Different account signed in, only once viewer user ID is hydrated.
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        viewerUserIdKnown: false,
        viewerMatchesHost: false,
      }),
    ).toBeNull();
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        viewerUserIdKnown: true,
        viewerMatchesHost: false,
      }),
    ).toBe("account-mismatch");

    // Signed in on desktop while the host link is revoked/unlinked.
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        hostLinked: false,
        hostActive: false,
        viewerMatchesHost: false,
      }),
    ).toBe("host-unlinked");
    // bottega: linked with remote control off is a normal state, not a problem notice.
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        hostLinked: true,
        hostActive: false,
        viewerMatchesHost: true,
      }),
    ).toBeNull();

    // Sidebar shares the same rules and distinguishes loading, revoked host, and discovery failures.
    expect(
      resolveSidebarConnectCardMode({
        ...baseAccountNoticeInput,
        signInStatus: "loading",
        viewerSignedIn: false,
        viewerUserIdKnown: false,
        viewerMatchesHost: false,
      }),
    ).toEqual({ kind: "loading" });
    expect(
      resolveSidebarConnectCardMode({
        ...baseAccountNoticeInput,
        hostLinked: false,
        hostActive: false,
        viewerMatchesHost: false,
      }),
    ).toEqual({ kind: "notice", notice: "host-unlinked" });
    expect(
      resolveSidebarConnectCardMode({
        ...baseAccountNoticeInput,
        discoveryError: "503 Service Unavailable",
      }),
    ).toEqual({ kind: "notice", notice: "discovery-error" });
    expect(
      resolveSidebarConnectCardMode({
        ...baseAccountNoticeInput,
        signInStatus: "unavailable",
        viewerSignedIn: false,
        viewerUserIdKnown: false,
        viewerMatchesHost: false,
      }),
    ).toEqual({ kind: "notice", notice: "sign-in-unavailable" });
    expect(resolveSidebarConnectCardMode(baseAccountNoticeInput)).toEqual({ kind: "signed-in" });
    expect(
      resolveSidebarConnectCardMode({
        ...baseAccountNoticeInput,
        viewerSignedIn: false,
        viewerUserIdKnown: false,
        hostLinked: false,
        hostActive: false,
        viewerMatchesHost: false,
      }),
    ).toEqual({ kind: "signed-out" });

    // Controller-only or hosted web never flags host-unlinked.
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        controllerOnly: true,
        hostLinked: false,
        hostActive: false,
        viewerMatchesHost: false,
      }),
    ).toBeNull();
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        hosted: true,
        hostLinked: false,
        hostActive: false,
        viewerMatchesHost: false,
      }),
    ).toBeNull();

    // Out-of-computers and host errors take precedence over host-unlinked.
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        hostLinked: false,
        hostActive: false,
        outOfComputers: true,
      }),
    ).toBe("out-of-computers");
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        hostLinked: false,
        hostActive: false,
        hostError: "Relay unreachable",
      }),
    ).toBe("host-error");

    // Discovery errors surface only when signed in and not actively refreshing.
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        discoveryError: "503 Service Unavailable",
      }),
    ).toBe("discovery-error");
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        discoveryOffline: true,
      }),
    ).toBe("discovery-error");
    expect(
      resolveConnectAccountCardNotice({
        ...baseAccountNoticeInput,
        discoveryError: "503 Service Unavailable",
        discoveryRefreshing: true,
      }),
    ).toBeNull();
  });

  it("distinguishes outgoing-capable computers from incoming-only and relay-only cached entries", () => {
    const miniId = envId("mini");
    const incomingOnlyComputer = {
      role: "computer" as const,
      environment: null,
      discovered: null,
      relayManaged: true,
    };
    const relayOnlyCatalogComputer = {
      role: "computer" as const,
      environment: {
        environmentId: miniId,
        relayManaged: true,
        entry: {
          enabled: true,
          target: { _tag: "RelayConnectionTarget", environmentId: miniId, label: "Mac mini" },
        },
      } as unknown as ConnectDeviceItem["environment"],
      discovered: null,
      relayManaged: true,
    };
    const directRouteComputer = {
      role: "computer" as const,
      environment: {
        environmentId: miniId,
        relayManaged: false,
        entry: {
          enabled: true,
          target: {
            _tag: "BearerConnectionTarget",
            environmentId: miniId,
            connectionId: "lan-mini",
            label: "Mac mini",
          },
        },
      } as unknown as ConnectDeviceItem["environment"],
      discovered: null,
      relayManaged: false,
    };
    const phone = {
      role: "phone" as const,
      environment: null,
      discovered: null,
      relayManaged: true,
    };

    expect(canConnectOutgoing(incomingOnlyComputer)).toBe(false);
    expect(canConnectOutgoing(relayOnlyCatalogComputer, { hasAccountSession: true })).toBe(true);
    expect(canConnectOutgoing(relayOnlyCatalogComputer, { hasAccountSession: false })).toBe(false);
    expect(canConnectOutgoing(directRouteComputer, { hasAccountSession: false })).toBe(true);
    expect(canConnectOutgoing(phone)).toBe(false);

    const baseReasonInput = {
      device: incomingOnlyComputer,
      signInStatus: "ready" as const,
      viewerSignedIn: true,
      viewerUserIdKnown: true,
      hostLinked: true,
      viewerMatchesHost: true,
      discoveryListed: true,
      discoveryRefreshing: false,
      discoveryOffline: false,
      discoveryError: null,
    };

    expect(
      resolveOutgoingUnavailableReason({ ...baseReasonInput, device: relayOnlyCatalogComputer }),
    ).toBeNull();
    // Cached relay-only entry is blocked when Clerk failed to load; independent direct route stays available.
    expect(
      resolveOutgoingUnavailableReason({
        ...baseReasonInput,
        device: relayOnlyCatalogComputer,
        signInStatus: "failed",
        viewerSignedIn: false,
      }),
    ).toBe("sign-in-failed");
    expect(
      resolveOutgoingUnavailableReason({
        ...baseReasonInput,
        device: directRouteComputer,
        signInStatus: "failed",
        viewerSignedIn: false,
      }),
    ).toBeNull();
    expect(resolveOutgoingUnavailableReason({ ...baseReasonInput, device: phone })).toBeNull();
    expect(
      resolveOutgoingUnavailableReason({
        ...baseReasonInput,
        signInStatus: "unavailable",
        viewerSignedIn: false,
        viewerUserIdKnown: false,
        viewerMatchesHost: false,
      }),
    ).toBe("sign-in-unavailable");
    expect(
      resolveOutgoingUnavailableReason({
        ...baseReasonInput,
        viewerSignedIn: false,
        viewerUserIdKnown: false,
        viewerMatchesHost: false,
      }),
    ).toBe("signed-out");
    expect(
      resolveOutgoingUnavailableReason({
        ...baseReasonInput,
        signInStatus: "failed",
        viewerSignedIn: false,
      }),
    ).toBe("sign-in-failed");
    expect(
      resolveOutgoingUnavailableReason({
        ...baseReasonInput,
        viewerMatchesHost: false,
      }),
    ).toBe("account-mismatch");
    expect(
      resolveOutgoingUnavailableReason({
        ...baseReasonInput,
        discoveryListed: false,
        discoveryRefreshing: true,
      }),
    ).toBe("discovery-loading");
    // Finished refresh with listed=false and no explicit error (missing relay credentials) offers retry instead of sticking on "Checking".
    expect(
      resolveOutgoingUnavailableReason({
        ...baseReasonInput,
        discoveryListed: false,
        discoveryRefreshing: false,
        discoveryError: null,
      }),
    ).toBe("discovery-error");
    expect(
      resolveOutgoingUnavailableReason({
        ...baseReasonInput,
        discoveryListed: false,
        discoveryError: "Network timeout",
      }),
    ).toBe("discovery-error");
    expect(resolveOutgoingUnavailableReason(baseReasonInput)).toBe("peer-unavailable");
  });

  it("aborts impossible or unauthenticated outgoing switches and persists host blocks before destructive cleanup", async () => {
    const hostId = envId("host");
    const miniId = envId("mini");
    const incomingOnlyMini: ConnectDeviceItem = {
      id: "jkt-mini",
      role: "computer",
      name: "Mac mini",
      icon: "laptop",
      os: "macOS",
      version: null,
      updateVersion: null,
      status: "online",
      direction: "incoming",
      online: true,
      compatible: true,
      incompatibility: null,
      connectRefusal: null,
      signInId: "signin-mini",
      lastSeenAt: 1000,
      environmentId: miniId,
      environment: null,
      discovered: null,
      incoming: makeIncomingDevice({
        key: "jkt-mini",
        label: "Mac mini",
        deviceType: "desktop",
        os: "macOS",
        environmentId: miniId,
      }),
      pendingRequest: null,
      proofKeyThumbprint: "jkt-mini",
      relayManaged: true,
      traceId: null,
      controllerOnly: false,
      remoteControl: "unknown",
      incomingBlocked: false,
    };

    const cachedRelayOnlyMini: ConnectDeviceItem = {
      ...incomingOnlyMini,
      environment: {
        environmentId: miniId,
        relayManaged: true,
        entry: {
          enabled: false,
          target: { _tag: "RelayConnectionTarget", environmentId: miniId, label: "Mac mini" },
        },
        connection: { phase: "disconnected", error: null, traceId: null },
        serverConfig: null,
      } as unknown as ConnectDeviceItem["environment"],
    };

    const calls: string[] = [];
    for (const candidate of [incomingOnlyMini, cachedRelayOnlyMini]) {
      const blockedAttempt = await executeConnectDirectionChange({
        device: candidate,
        nextDirection: "outgoing",
        hasAccountSession: false,
        canManageHostIncoming: true,
        currentBlocked: [],
        currentDisconnected: [],
        nowMs: 5000,
        enableOutgoing: async () => {
          calls.push("enableOutgoing");
          return "ok";
        },
        runDisconnectCleanup: async () => {
          calls.push("cleanup");
          return { partialFailure: false };
        },
        saveHostAccessPatch: async () => {
          calls.push("savePatch");
          return "ok";
        },
        revokeIncoming: async () => {
          calls.push("revokeIncoming");
          return "ok";
        },
      });
      expect(blockedAttempt).toEqual({ ok: false, outgoingUnavailable: true });
    }
    expect(calls).toEqual([]);

    // Real delegation cleanup helper: when host settings save fails, incoming peer-link
    // sessions are NEVER revoked and outgoing catalog entries are NOT disabled.
    const failedOrder: string[] = [];
    const failedSave = await executeConnectDirectionChange({
      device: incomingOnlyMini,
      nextDirection: "disconnected",
      canManageHostIncoming: true,
      currentBlocked: [],
      currentDisconnected: [],
      nowMs: 5000,
      enableOutgoing: async () => "ok",
      runDisconnectCleanup: async () =>
        runConnectDisconnectDelegationCleanup({
          primaryId: hostId,
          hostOffersLinks: true,
          canWritePrimaryAccess: true,
          device: {
            environmentId: miniId,
            role: "computer",
            connected: false,
            hasEnvironmentEntry: false,
            offersLinks: false,
            canWriteAccess: false,
          },
          wantOutgoing: false,
          wantIncoming: false,
          hostSessionsLoaded: true,
          fallbackHostIncomingSessionIds: [],
          deviceSessionsLoaded: false,
          fallbackDeviceIncomingSessionIds: [],
          peerUnlink: async () => {
            failedOrder.push("peerUnlink");
            return { ok: true, removed: true, endedThere: true };
          },
          revokePeerLinkSessionsOnHost: async () => {
            failedOrder.push("revokePeerLinkSessions");
            return { ok: true };
          },
          revokeClientSession: async () => {
            failedOrder.push("revokeClientSession");
            return true;
          },
          disableOutgoingEntry: async () => {
            failedOrder.push("disableOutgoing");
          },
        }),
      saveHostAccessPatch: async () => {
        failedOrder.push("saveFailed");
        return "failed";
      },
      revokeIncoming: async () => {
        failedOrder.push("revokeIncoming");
        return "ok";
      },
    });
    expect(failedSave).toEqual({ ok: false, incomingSettingsFailed: true });
    expect(failedOrder).toEqual(["saveFailed"]);

    // When host settings save succeeds, persistence completes strictly BEFORE
    // real delegation cleanup (revokePeerLinkSessionsOnHost) and revokeIncoming.
    const order: string[] = [];
    const saveGate = Promise.withResolvers<"ok">();
    const disconnectPromise = executeConnectDirectionChange({
      device: incomingOnlyMini,
      nextDirection: "disconnected",
      canManageHostIncoming: true,
      currentBlocked: [],
      currentDisconnected: [],
      nowMs: 5000,
      enableOutgoing: async () => "ok",
      runDisconnectCleanup: async () =>
        runConnectDisconnectDelegationCleanup({
          primaryId: hostId,
          hostOffersLinks: true,
          canWritePrimaryAccess: true,
          device: {
            environmentId: miniId,
            role: "computer",
            connected: false,
            hasEnvironmentEntry: false,
            offersLinks: false,
            canWriteAccess: false,
          },
          wantOutgoing: false,
          wantIncoming: false,
          hostSessionsLoaded: true,
          fallbackHostIncomingSessionIds: [],
          deviceSessionsLoaded: false,
          fallbackDeviceIncomingSessionIds: [],
          peerUnlink: async () => ({ ok: true, removed: true, endedThere: true }),
          revokePeerLinkSessionsOnHost: async () => {
            order.push("revokePeerLinkSessions");
            return { ok: true };
          },
          revokeClientSession: async () => true,
          disableOutgoingEntry: async () => {},
        }),
      saveHostAccessPatch: async (patch) => {
        order.push(`saveStart:${patch.blockedConnectPeers.join(",")}`);
        const res = await saveGate.promise;
        order.push("saveEnd");
        return res;
      },
      revokeIncoming: async () => {
        order.push("revokeIncoming");
        return "ok";
      },
    });
    await Promise.resolve();
    expect(order).toEqual(["saveStart:jkt-mini,mini"]);
    saveGate.resolve("ok");
    const disconnectOutcome = await disconnectPromise;
    expect(disconnectOutcome).toEqual({ ok: true });
    expect(order).toEqual([
      "saveStart:jkt-mini,mini",
      "saveEnd",
      "revokePeerLinkSessions",
      "revokeIncoming",
    ]);
  });

  it("allowing an incoming-only device again removes only the block and keeps the record", async () => {
    const miniId = envId("mini");
    const record = {
      key: "jkt-mini",
      label: "Mac mini",
      deviceType: "desktop" as const,
      environmentId: miniId,
      disconnectedAt: 500,
    };
    const baseDevice: ConnectDeviceItem = {
      id: "jkt-mini",
      role: "computer",
      name: "Mac mini",
      icon: "laptop",
      os: "macOS",
      version: null,
      updateVersion: null,
      status: "disconnected",
      direction: "disconnected",
      online: false,
      compatible: true,
      incompatibility: null,
      connectRefusal: null,
      signInId: null,
      lastSeenAt: 1000,
      environmentId: miniId,
      environment: null,
      discovered: null,
      incoming: null,
      pendingRequest: null,
      proofKeyThumbprint: "jkt-mini",
      relayManaged: true,
      traceId: null,
      controllerOnly: false,
      remoteControl: "unknown",
      incomingBlocked: true,
    };
    const device = baseDevice;
    const cachedRelayOnlyMini: ConnectDeviceItem = {
      ...baseDevice,
      environment: {
        environmentId: miniId,
        relayManaged: true,
        entry: {
          enabled: false,
          target: { _tag: "RelayConnectionTarget", environmentId: miniId, label: "Mac mini" },
        },
        connection: { phase: "disconnected", error: null, traceId: null },
        serverConfig: null,
      } as unknown as ConnectDeviceItem["environment"],
    };
    const patches: Array<{
      blockedConnectPeers: string[];
      disconnectedConnectDevices: unknown[];
    }> = [];
    const outcome = await executeConnectDirectionChange({
      device,
      nextDirection: "incoming",
      canManageHostIncoming: true,
      currentBlocked: ["jkt-mini", miniId],
      currentDisconnected: [record],
      nowMs: 5000,
      enableOutgoing: async () => "ok",
      runDisconnectCleanup: async () => ({ partialFailure: false }),
      saveHostAccessPatch: async (patch) => {
        patches.push(patch);
        return "ok";
      },
      revokeIncoming: async () => "ok",
    });
    expect(outcome).toEqual({ ok: true });
    expect(patches).toHaveLength(1);
    expect(patches[0]?.blockedConnectPeers).toEqual([]);
    expect(patches[0]?.disconnectedConnectDevices).toEqual([record]);

    // A computer the catalog or the relay lists loses the record as before.
    const listed = executeConnectDirectionChange({
      device: cachedRelayOnlyMini,
      nextDirection: "incoming",
      canManageHostIncoming: true,
      currentBlocked: ["jkt-mini", miniId],
      currentDisconnected: [record],
      nowMs: 5000,
      enableOutgoing: async () => "ok",
      runDisconnectCleanup: async () => ({ partialFailure: false }),
      saveHostAccessPatch: async (patch) => {
        patches.push(patch);
        return "ok";
      },
      revokeIncoming: async () => "ok",
    });
    expect(await listed).toEqual({ ok: true });
    expect(patches[1]?.disconnectedConnectDevices).toEqual([]);
  });
});

describe("resolveSidebarConnectedDeviceCount", () => {
  it("projects connected incoming devices from the host access snapshot into the peer count", () => {
    const hostId = envId("host");
    const approvedAt = DateTime.makeUnsafe(1000);
    const snapshot = {
      pairingLinks: [],
      connectDevices: [
        {
          proofKeyThumbprint: "jkt-iphone",
          verificationCode: "ABCD-1234",
          approvedAt,
          client: { label: "iPhone 17 Pro", deviceType: "mobile", os: "iOS" },
        },
        {
          proofKeyThumbprint: "jkt-ipad",
          verificationCode: "EFGH-5678",
          approvedAt,
          client: { label: "iPad mini", deviceType: "tablet", os: "iPadOS" },
        },
      ],
      clientSessions: [
        {
          sessionId: "sess_phone" as never,
          subject: CLOUD_CONNECT_SUBJECT,
          role: "client",
          scopes: [],
          createdAt: approvedAt,
          expiresAt: DateTime.makeUnsafe(9_999_999_999),
          lastConnectedAt: approvedAt,
          connected: true,
          current: false,
          proofKeyThumbprint: "jkt-iphone",
          client: { label: "iPhone 17 Pro", deviceType: "mobile", os: "iOS" },
        },
      ],
    } as unknown as AuthAccessSnapshot;

    expect(
      resolveSidebarConnectedDeviceCount({
        primaryEnvironmentId: hostId,
        hostEnvironment: null,
        hostControllerOnly: false,
        hostRemoteControlOff: false,
        environments: [],
        discoveredEnvironments: new Map(),
        accessSnapshot: snapshot,
        removedEnvironmentIds: new Set(),
      }),
    ).toBe(1);
  });
});

// bottega: a computer whose remote control is off has no outgoing side in the device list.
describe("buildConnectDeviceList remote-control-off peers", () => {
  const offId = envId("off-mini");

  const makeOffDiscovered = () =>
    ({
      environment: {
        environmentId: offId,
        label: "Off mini",
        endpoint: {
          httpBaseUrl: "https://off.example",
          wsBaseUrl: "wss://off.example",
          providerKind: "manual",
        },
        linkedAt: DateTime.makeUnsafe(1000),
      },
      availability: "online",
      status: Option.none(),
      error: Option.none(),
    }) as unknown as Discovery.RelayDiscoveredEnvironment;

  const baseInput = {
    primaryEnvironmentId: envId("host"),
    hostEnvironment: null,
    hostConfig: makeHostConfig(),
    hostControllerOnly: false,
    hostRemoteControlOff: false,
    hostUpdateVersion: null,
    environments: [],
    pendingRequests: [],
    removedEnvironmentIds: new Set<EnvironmentId>(),
    hostFallbackName: "MacBook Pro",
    genericDeviceNames: GENERIC_NAMES,
  };

  it("lists an off peer with no incoming entry as off and not online", () => {
    const result = buildConnectDeviceList({
      ...baseInput,
      discoveredEnvironments: new Map([[offId, makeOffDiscovered()]]),
      incomingDevices: [],
    });
    const peer = result.peers.find((item) => item.id === offId);
    expect(peer).toBeDefined();
    expect(peer?.remoteControl).toBe("off");
    expect(peer?.online).toBe(false);
    expect(showsRemoteControlOff(peer!)).toBe(true);
    expect(result.onlinePeerCount).toBe(0);
  });

  it("lists an off peer with an incoming entry as incoming-only", () => {
    const result = buildConnectDeviceList({
      ...baseInput,
      discoveredEnvironments: new Map([[offId, makeOffDiscovered()]]),
      incomingDevices: [
        makeIncomingDevice({
          key: "jkt-off-mini",
          label: "Off mini",
          deviceType: "desktop",
          os: "macOS",
          environmentId: offId,
        }),
      ],
    });
    const peer = result.peers.find((item) => item.id === offId);
    expect(peer).toBeDefined();
    expect(peer?.direction).toBe("incoming");
    expect(peer?.online).toBe(true);
    expect(showsRemoteControlOff(peer!)).toBe(true);
    expect(result.onlinePeerCount).toBe(1);
  });

  it("keeps listing a computer as today when the relay listing is not loaded", () => {
    const catalogId = envId("catalog-mini");
    const result = buildConnectDeviceList({
      ...baseInput,
      environments: [
        {
          environmentId: catalogId,
          label: "Catalog mini",
          relayManaged: true,
          entry: {
            enabled: true,
            target: {
              _tag: "RelayConnectionTarget",
              environmentId: catalogId,
              label: "Catalog mini",
            },
          },
          connection: { phase: "connected", error: null, traceId: null },
          serverConfig: null,
        } as never,
      ],
      discoveredEnvironments: new Map(),
      incomingDevices: [],
    });
    const peer = result.peers.find((item) => item.id === catalogId);
    expect(peer).toBeDefined();
    expect(peer?.direction).toBe("outgoing");
  });

  it("preserves an independent pairing when disconnecting a verified incoming computer", async () => {
    const input: Parameters<typeof buildConnectDeviceList>[0] = {
      ...baseInput,
      environments: [
        {
          environmentId: offId,
          label: "Off mini",
          relayManaged: false,
          entry: {
            enabled: true,
            target: {
              _tag: "BearerConnectionTarget",
              environmentId: offId,
              connectionId: "direct",
              label: "Off mini",
            },
            profile: Option.none(),
          },
          connection: { phase: "connected", error: null, traceId: null },
          serverConfig: null,
        } as never,
      ],
      discoveredEnvironments: new Map([[offId, makeOffDiscovered()]]),
      incomingDevices: [
        makeIncomingDevice({
          key: "jkt-other",
          label: "Off mini",
          deviceType: "desktop",
          os: "macOS",
          environmentId: offId,
        }),
      ],
    };
    const { peers } = buildConnectDeviceList(input);
    const paired = peers.find((peer) => peer.id === offId)!;
    expect(paired.proofKeyThumbprint).toBeNull();
    expect(canSignOutConnectDevice(paired)).toBe(false);

    // Removing Connect from a verified mixed-route computer keeps the independent route.
    const removedEnvironmentIds = new Set([offId]);
    const after = buildConnectDeviceList({ ...input, removedEnvironmentIds });
    expect(after.peers).toHaveLength(1);
    expect(after.peers[0]).toMatchObject({
      environmentId: offId,
      proofKeyThumbprint: "jkt-other",
      direction: "incoming",
      relayManaged: false,
    });

    const device = after.peers[0]!;
    let directEnabled = device.environment!.entry.enabled;
    let incomingAllowed = true;
    const result = await executeConnectDirectionChange({
      device,
      nextDirection: "disconnected",
      canManageHostIncoming: true,
      currentBlocked: [],
      currentDisconnected: [],
      saveHostAccessPatch: async () => "ok",
      enableOutgoing: async () => "failed",
      revokeIncoming: async () => {
        incomingAllowed = false;
        return "ok";
      },
      runDisconnectCleanup: () =>
        runConnectDisconnectDelegationCleanup({
          primaryId: baseInput.primaryEnvironmentId,
          hostOffersLinks: true,
          canWritePrimaryAccess: true,
          device: {
            environmentId: device.environmentId,
            role: device.role,
            connected: device.environment?.connection.phase === "connected",
            hasEnvironmentEntry: hasOutgoingConnectEntry(device, removedEnvironmentIds),
            offersLinks: false,
            canWriteAccess: false,
          },
          wantOutgoing: false,
          wantIncoming: false,
          hostSessionsLoaded: true,
          fallbackHostIncomingSessionIds: [],
          deviceSessionsLoaded: false,
          fallbackDeviceIncomingSessionIds: [],
          peerUnlink: async () => ({ ok: true, removed: false, endedThere: true }),
          revokePeerLinkSessionsOnHost: async () => ({ ok: true }),
          revokeClientSession: async () => true,
          disableOutgoingEntry: async () => {
            directEnabled = false;
          },
        }),
    });
    expect(result).toEqual({ ok: true });
    expect(incomingAllowed).toBe(false);
    expect(directEnabled).toBe(true);
  });

  it("keeps an off peer with an independent direct route listed and usable", () => {
    const result = buildConnectDeviceList({
      ...baseInput,
      environments: [
        {
          environmentId: offId,
          label: "Off mini",
          relayManaged: false,
          entry: {
            enabled: true,
            target: {
              _tag: "BearerConnectionTarget",
              environmentId: offId,
              connectionId: "bearer:off-mini",
              label: "Off mini",
            },
            profile: Option.none(),
          },
          connection: { phase: "connected", error: null, traceId: null },
          serverConfig: null,
        } as never,
      ],
      discoveredEnvironments: new Map([[offId, makeOffDiscovered()]]),
      incomingDevices: [],
    });
    const peer = result.peers.find((item) => item.id === offId);
    expect(peer).toBeDefined();
    expect(peer?.direction).toBe("outgoing");
    // The account status comes from the listing alone, but its own route keeps it usable,
    // so it does not read as remote-control-off.
    expect(peer?.remoteControl).toBe("off");
    expect(peer?.online).toBe(true);
    expect(showsRemoteControlOff(peer!)).toBe(false);
  });

  it("gives an incoming-only computer with no route of its own the off two-choice card", () => {
    const result = buildConnectDeviceList({
      ...baseInput,
      discoveredEnvironments: new Map(),
      incomingDevices: [
        makeIncomingDevice({
          key: "jkt-routeless",
          label: "Routeless mini",
          deviceType: "desktop",
          os: "macOS",
        }),
      ],
    });
    const peer = result.peers.find((item) => item.id === "jkt-routeless");
    expect(peer).toBeDefined();
    expect(peer?.remoteControl).toBe("off");
    expect(peer?.direction).toBe("incoming");
    // No outgoing connection, so no availability: its label stays today's, not "Remote control off".
    expect(peer?.outgoingAvailability).toBeUndefined();
  });

  it("keeps a relay-only peer refused with tunnel_not_enabled listed with its direction and names remote control off", () => {
    const result = buildConnectDeviceList({
      ...baseInput,
      environments: [
        {
          environmentId: offId,
          label: "Off mini",
          relayManaged: true,
          entry: {
            enabled: true,
            target: {
              _tag: "RelayConnectionTarget",
              environmentId: offId,
              label: "Off mini",
            },
            profile: Option.none(),
          },
          connection: {
            phase: "error",
            error: "The relay no longer manages this endpoint",
            traceId: null,
            failureCause: "tunnel_not_enabled",
          },
          serverConfig: null,
        } as never,
      ],
      discoveredEnvironments: new Map(),
      incomingDevices: [],
    });
    const peer = result.peers.find((item) => item.id === offId);
    expect(peer).toBeDefined();
    expect(peer?.direction).toBe("outgoing");
    expect(peer?.outgoingAvailability).toBe("remoteControlOff");
  });
});

// bottega: between computers there are no direction options; the host's own remote control
// decides whether any peer can use it.
describe("buildConnectDeviceList remote control directions", () => {
  const onId = envId("on-mini");

  const makeOnDiscovered = () =>
    ({
      environment: {
        environmentId: onId,
        label: "On mini",
        endpoint: {
          httpBaseUrl: "https://on.example",
          wsBaseUrl: "wss://on.example",
          providerKind: "cloudflare_tunnel",
        },
        linkedAt: DateTime.makeUnsafe(1000),
      },
      availability: "online",
      status: Option.none(),
      error: Option.none(),
    }) as unknown as Discovery.RelayDiscoveredEnvironment;

  const baseInput = {
    primaryEnvironmentId: envId("host"),
    hostEnvironment: null,
    hostConfig: makeHostConfig(),
    hostControllerOnly: false,
    hostRemoteControlOff: false,
    hostUpdateVersion: null,
    environments: [],
    pendingRequests: [],
    removedEnvironmentIds: new Set<EnvironmentId>(),
    hostFallbackName: "MacBook Pro",
    genericDeviceNames: GENERIC_NAMES,
  };

  const buildWithHostOff = (hostRemoteControlOff: boolean, hostRemoteControlPaused = false) =>
    buildConnectDeviceList({
      ...baseInput,
      hostRemoteControlOff,
      hostRemoteControlPaused,
      discoveredEnvironments: new Map([[onId, makeOnDiscovered()]]),
      incomingDevices: [
        makeIncomingDevice({
          key: "jkt-on-mini",
          label: "On mini",
          deviceType: "desktop",
          os: "macOS",
          environmentId: onId,
        }),
        makeIncomingDevice({
          key: "jkt-iphone",
          label: "iPhone",
          deviceType: "mobile",
          os: "iOS",
        }),
      ],
    });

  it("drops every incoming side while this computer's remote control is off", () => {
    const on = buildWithHostOff(false);
    expect(on.peers.find((peer) => peer.id === onId)?.direction).toBe("both");
    expect(on.peers.find((peer) => peer.id === "jkt-iphone")?.direction).toBe("incoming");

    const off = buildWithHostOff(true);
    expect(off.peers.find((peer) => peer.id === onId)?.direction).toBe("outgoing");
    expect(off.peers.find((peer) => peer.id === "jkt-iphone")?.direction).toBe("disconnected");
    expect(off.host).toMatchObject({ remoteControl: "off" });
    expect(off.host?.remoteControlPaused).toBeUndefined();

    // A computer that the account's plan paused is not reached either; only its own node
    // tells the user that it is paused and not off.
    const paused = buildWithHostOff(true, true);
    expect(paused.peers.map((peer) => peer.direction)).toEqual(
      off.peers.map((peer) => peer.direction),
    );
    expect(paused.host).toMatchObject({ remoteControl: "off", remoteControlPaused: true });
  });

  it("marks a peer's remote control on, off, or unknown from the relay listing", () => {
    const offId = envId("off-mini");
    const unknownId = envId("unknown-mini");
    const result = buildConnectDeviceList({
      ...baseInput,
      discoveredEnvironments: new Map([
        [onId, makeOnDiscovered()],
        [
          offId,
          {
            ...makeOnDiscovered(),
            environment: {
              ...makeOnDiscovered().environment,
              environmentId: offId,
              endpoint: {
                httpBaseUrl: "https://off.example",
                wsBaseUrl: "wss://off.example",
                providerKind: "manual",
              },
            },
          } as never,
        ],
      ]),
      environments: [
        {
          environmentId: unknownId,
          label: "Unknown mini",
          relayManaged: true,
          entry: {
            enabled: true,
            target: {
              _tag: "RelayConnectionTarget",
              environmentId: unknownId,
              label: "Unknown mini",
            },
          },
          connection: { phase: "connected", error: null, traceId: null },
          serverConfig: null,
        } as never,
      ],
      incomingDevices: [
        makeIncomingDevice({
          key: "jkt-off-mini",
          label: "Off mini",
          deviceType: "desktop",
          os: "macOS",
          environmentId: offId,
        }),
      ],
    });
    expect(result.peers.find((peer) => peer.id === onId)?.remoteControl).toBe("on");
    expect(result.peers.find((peer) => peer.id === offId)?.remoteControl).toBe("off");
    expect(result.peers.find((peer) => peer.id === unknownId)?.remoteControl).toBe("unknown");
  });

  it("marks a peer incoming-blocked when a disconnect rule names it", () => {
    const result = buildConnectDeviceList({
      ...baseInput,
      hostConfig: makeHostConfig({
        blockedConnectPeers: ["jkt-on-mini"],
        disconnectedConnectDevices: [
          {
            key: "jkt-on-mini",
            label: "On mini",
            deviceType: "desktop",
            os: "macOS",
            environmentId: onId,
          },
        ],
      }),
      discoveredEnvironments: new Map([[onId, makeOnDiscovered()]]),
      incomingDevices: [],
    });
    const peer = result.peers.find((item) => item.id === onId);
    expect(peer?.incomingBlocked).toBe(true);
    expect(result.host?.incomingBlocked).toBe(false);
  });

  it("keeps an off-computer listed on a remembered disconnect record alone", () => {
    const offId = envId("off-mini");
    const result = buildConnectDeviceList({
      ...baseInput,
      hostConfig: makeHostConfig({
        blockedConnectPeers: ["jkt-off-mini"],
        disconnectedConnectDevices: [
          {
            key: "jkt-off-mini",
            label: "Off mini",
            deviceType: "desktop",
            os: "macOS",
            environmentId: offId,
          },
          {
            key: "jkt-gone-mini",
            label: "Gone mini",
            deviceType: "desktop",
            os: "macOS",
          },
        ],
      }),
      discoveredEnvironments: new Map([
        [
          offId,
          {
            ...makeOnDiscovered(),
            environment: {
              ...makeOnDiscovered().environment,
              environmentId: offId,
              endpoint: {
                httpBaseUrl: "https://off.example",
                wsBaseUrl: "wss://off.example",
                providerKind: "manual",
              },
            },
          } as never,
        ],
      ]),
      incomingDevices: [],
    });
    const peer = result.peers.find((item) => item.id === offId);
    expect(peer).toBeDefined();
    expect(peer?.remoteControl).toBe("off");
    expect(peer?.incomingBlocked).toBe(true);
    // A remembered incoming-only computer whose live entry is gone keeps the two-choice card too.
    const gone = result.peers.find((item) => item.id === "jkt-gone-mini");
    expect(gone).toBeDefined();
    expect(gone?.remoteControl).toBe("off");
  });
});

describe("turnedOffIdsUnconfirmed", () => {
  const overlayMiniId = envId("overlay-mini");
  const discoveredWith = (providerKind: string) =>
    new Map([[overlayMiniId as string, { environment: { endpoint: { providerKind } } }]]);

  it("is unconfirmed while the listing still shows the tunnel or the computer is missing", () => {
    expect(
      turnedOffIdsUnconfirmed(new Set([overlayMiniId]), discoveredWith("cloudflare_tunnel")).has(
        overlayMiniId,
      ),
    ).toBe(true);
    expect(turnedOffIdsUnconfirmed(new Set([overlayMiniId]), new Map()).has(overlayMiniId)).toBe(
      true,
    );
  });

  it("is confirmed once the listing itself reads the computer as off", () => {
    expect(turnedOffIdsUnconfirmed(new Set([overlayMiniId]), discoveredWith("manual")).size).toBe(
      0,
    );
  });
});

describe("switchReplacedOffActive", () => {
  const overlayMiniId = envId("overlay-mini");
  const signIn = { accountId: "account-1" };
  const entries = new Map([[overlayMiniId, { at: 1_000, session: signIn }]]);

  it("holds while no listing newer than the success arrived, and ends with the first one", () => {
    // Switched, and nobody lists: the overlay holds, also when a listing predates the success.
    expect(switchReplacedOffActive(entries, signIn, undefined).has(overlayMiniId)).toBe(true);
    expect(switchReplacedOffActive(entries, signIn, 999).has(overlayMiniId)).toBe(true);
    // The other computer is turned on again later, and the next listing shows its tunnel:
    // the overlay ends with that first post-success listing, whatever it says — it reads on.
    expect(switchReplacedOffActive(entries, signIn, 1_001).has(overlayMiniId)).toBe(false);
  });

  it("belongs to the sign-in the switch was made in", () => {
    expect(switchReplacedOffActive(entries, { accountId: "account-1" }, undefined).size).toBe(0);
    expect(switchReplacedOffActive(entries, null, undefined).size).toBe(0);
  });
});

// bottega: a computer this client turned off — its own switch's or the switch to this
// computer's replaced one — reads exactly like a computer the listing shows as off while the
// listing does not show it yet. A relay-only peer loses direction, status and remote control
// with it; a peer with its own direct route keeps the route's reading.
describe("buildConnectDeviceList turn-off overlay", () => {
  const miniId = envId("overlay-mini");

  const makeDiscovered = (providerKind: string) =>
    ({
      environment: {
        environmentId: miniId,
        label: "Overlay mini",
        endpoint: {
          httpBaseUrl: "https://overlay.example",
          wsBaseUrl: "wss://overlay.example",
          providerKind,
        },
        linkedAt: DateTime.makeUnsafe(1000),
      },
      availability: "online",
      status: Option.none(),
      error: Option.none(),
    }) as unknown as Discovery.RelayDiscoveredEnvironment;

  const relayPeerEnv = {
    environmentId: miniId,
    label: "Overlay mini",
    relayManaged: true,
    entry: {
      enabled: true,
      target: {
        _tag: "RelayConnectionTarget",
        environmentId: miniId,
        label: "Overlay mini",
      },
      profile: Option.none(),
    },
    connection: { phase: "connected", error: null, traceId: null },
    serverConfig: null,
  } as never;

  const baseInput = {
    primaryEnvironmentId: envId("host"),
    hostEnvironment: null,
    hostConfig: makeHostConfig(),
    hostControllerOnly: false,
    hostRemoteControlOff: false,
    hostUpdateVersion: null,
    pendingRequests: [],
    removedEnvironmentIds: new Set<EnvironmentId>(),
    hostFallbackName: "MacBook Pro",
    genericDeviceNames: GENERIC_NAMES,
    incomingDevices: [],
  };

  it("a relay-only peer this client turned off reads exactly like the listing's own off", () => {
    const natural = buildConnectDeviceList({
      ...baseInput,
      environments: [relayPeerEnv],
      discoveredEnvironments: new Map([[miniId, makeDiscovered("manual")]]),
    });
    const overlaid = buildConnectDeviceList({
      ...baseInput,
      environments: [relayPeerEnv],
      discoveredEnvironments: new Map([[miniId, makeDiscovered("cloudflare_tunnel")]]),
      turnedOffIds: new Set([miniId]),
    });
    const overlaidPeer = overlaid.peers.find((item) => item.id === miniId);
    const naturalPeer = natural.peers.find((item) => item.id === miniId);
    expect(overlaidPeer).toBeDefined();
    expect(naturalPeer).toBeDefined();
    for (const field of [
      "direction",
      "status",
      "online",
      "remoteControl",
      "connectRefusal",
      "outgoingAvailability",
    ] as const) {
      expect(overlaidPeer?.[field]).toBe(naturalPeer?.[field]);
    }
    expect(showsRemoteControlOff(overlaidPeer!)).toBe(true);
  });

  it("without the overlay the same relay-only peer still reads on through its tunnel", () => {
    const plain = buildConnectDeviceList({
      ...baseInput,
      environments: [relayPeerEnv],
      discoveredEnvironments: new Map([[miniId, makeDiscovered("cloudflare_tunnel")]]),
    });
    const peer = plain.peers.find((item) => item.id === miniId);
    expect(peer?.direction).toBe("outgoing");
    expect(peer?.remoteControl).toBe("on");
    expect(showsRemoteControlOff(peer!)).toBe(false);
  });

  it("a peer with its own direct route keeps the route's reading and only reads remote control off", () => {
    const directPeerEnv = {
      environmentId: miniId,
      label: "Overlay mini",
      relayManaged: false,
      entry: {
        enabled: true,
        target: {
          _tag: "BearerConnectionTarget",
          environmentId: miniId,
          connectionId: "bearer:overlay-mini",
          label: "Overlay mini",
        },
        profile: Option.none(),
      },
      connection: { phase: "connected", error: null, traceId: null },
      serverConfig: null,
    } as never;
    const result = buildConnectDeviceList({
      ...baseInput,
      environments: [directPeerEnv],
      discoveredEnvironments: new Map([[miniId, makeDiscovered("cloudflare_tunnel")]]),
      turnedOffIds: new Set([miniId]),
    });
    const peer = result.peers.find((item) => item.id === miniId);
    expect(peer?.direction).toBe("outgoing");
    expect(peer?.online).toBe(true);
    expect(peer?.remoteControl).toBe("off");
  });
});
