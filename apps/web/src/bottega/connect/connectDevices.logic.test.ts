/**
 * [INPUT]: Pure Connect device graph model and layout helpers.
 * [OUTPUT]: Unit tests for Connect stages, device unification, directions, controller-only mode, and map layout.
 * [POS]: Regression tests for connectDevices.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  ORCHESTRATION_PROTOCOL_VERSION,
  type ServerConfig,
} from "@t3tools/contracts";
import { resolveSignOutHostSettingsPatch } from "@t3tools/shared/bottega/connect";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import type { IncomingDevice } from "~/bottega/access/accessState";
import {
  buildConnectDeviceList,
  canSignOutConnectDevice,
  computeConnectMapLayout,
  mergeIncompleteSignOutDevices,
  resolveConnectStage,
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
    expect(resolveConnectStage({ signedIn: false, hostLinked: false, peerCount: 0 })).toBe(
      "signed-out",
    );
    expect(resolveConnectStage({ signedIn: true, hostLinked: true, peerCount: 0 })).toBe(
      "no-devices",
    );
    expect(resolveConnectStage({ signedIn: true, hostLinked: true, peerCount: 1 })).toBe(
      "connected",
    );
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
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map([
        [
          miniId,
          {
            environment: {
              environmentId: miniId,
              label: "Mac mini",
              endpoint: { httpBaseUrl: "https://mini.example", wsBaseUrl: "wss://mini.example" },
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
    expect(result.peers).toHaveLength(2);
    const mini = result.peers.find((peer) => peer.id === miniId);
    const iphone = result.peers.find((peer) => peer.id === "jkt-iphone");
    expect(mini?.role).toBe("computer");
    expect(mini?.direction).toBe("both");
    expect(mini?.proofKeyThumbprint).toBe("jkt-mini");
    expect(iphone?.role).toBe("phone");
    expect(iphone?.direction).toBe("incoming");
  });

  it("names an incoming phone with a generic label from its OS, desktops unchanged", () => {
    const build = (devices: ReadonlyArray<IncomingDevice>) =>
      buildConnectDeviceList({
        primaryEnvironmentId: envId("host"),
        hostEnvironment: null,
        hostConfig: makeHostConfig(),
        hostControllerOnly: false,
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
          endpoint: { httpBaseUrl: "https://peer.example", wsBaseUrl: "wss://peer.example" },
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
    expect(coldPro?.status).toBe("offline");
    expect(studio?.status).toBe("offline");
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
              endpoint: { httpBaseUrl: "https://pro.example", wsBaseUrl: "wss://pro.example" },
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
      incomingDevices: [],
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

    const outgoingDisabled = buildConnectDeviceList({
      primaryEnvironmentId: envId("host"),
      hostEnvironment: null,
      hostConfig: makeHostConfig(),
      hostControllerOnly: false,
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
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map([
        [
          envId("mini"),
          {
            environment: {
              environmentId: envId("mini"),
              label: "Mac mini",
              endpoint: { httpBaseUrl: "https://mini.example", wsBaseUrl: "wss://mini.example" },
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
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map([
        [
          miniId,
          {
            environment: {
              environmentId: miniId,
              label: "Mac mini",
              endpoint: { httpBaseUrl: "https://relay.test" },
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
      hostUpdateVersion: null,
      environments: [],
      discoveredEnvironments: new Map([
        [
          miniId,
          {
            environment: {
              environmentId: miniId,
              label: "Mac mini",
              endpoint: { httpBaseUrl: "https://mini.example.test" },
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
