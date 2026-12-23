/**
 * [INPUT]: Synthetic saved mobile environments, relay discovery maps, catalog routing entries, and remembered disconnect IDs.
 * [OUTPUT]: Unit tests for mobile Connect deduplication, sorting, display naming, connector line styling, code hosting sharing rows, and PRD §8.6 copy rules.
 * [POS]: Covers pure mobile Connect domain logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BearerConnectionTarget,
  type ConnectionCatalogEntry,
  RelayConnectionTarget,
  pullRequestRoutingConnectionKey,
} from "@t3tools/client-runtime/connection";
import type { Discovery } from "@t3tools/client-runtime/relay";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts/environment";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import {
  CONNECT_DIMMED_LINE_OPACITY,
  CONNECT_DISCONNECTED_LINE_DASH,
  CONNECT_DISCONNECTED_LINE_OPACITY,
  CONNECT_OFFLINE_LINE_DASH,
  CONNECT_WARNING_LINE_DASH,
  findForbiddenConnectTerms,
} from "@t3tools/shared/bottega/connect";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentPresentation } from "../../../state/environments";
import {
  buildMobileCodeHostingSharingRows,
  buildMobileComputerList,
  listedMobileComputers,
  onlineComputerNames,
  resolveMobileConnectorLine,
  resolveMobileDiscoveryNotice,
} from "./mobileConnect.logic";

function makeEnvironment(input: {
  readonly id: string;
  readonly label: string;
  readonly displayName?: string | null;
  readonly icon?: "laptop" | "desktop" | "server" | "cloud" | null;
  readonly connected?: boolean;
  readonly phase?: "connected" | "connecting" | "reconnecting" | "offline" | "available" | "error";
  readonly error?: string | null;
  readonly connectRefusal?: "signed_out" | "disconnected";
  readonly enabled?: boolean;
  readonly os?: string;
}): EnvironmentPresentation {
  const environmentId = EnvironmentId.make(input.id);
  return {
    environmentId,
    label: input.label,
    relayManaged: true,
    entry: {
      environmentId,
      enabled: input.enabled ?? true,
    },
    connection: {
      phase: input.phase ?? (input.connected === false ? "offline" : "connected"),
      error: input.error ?? null,
      ...(input.connectRefusal ? { connectRefusal: input.connectRefusal } : {}),
    },
    serverConfig: {
      environment: {
        environmentId,
        label: input.label,
        platform: { os: input.os ?? "darwin", arch: "arm64" },
        serverVersion: "0.1.3",
        orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
        capabilities: {
          serverSelfUpdate: "desktop-managed",
          terminal: true,
        },
      },
      settings: {
        ...DEFAULT_SERVER_SETTINGS,
        environmentDisplayName: input.displayName ?? null,
        environmentIcon: input.icon ?? null,
      },
    },
  } as unknown as EnvironmentPresentation;
}

function makeDiscovered(input: {
  readonly id: string;
  readonly label: string;
  readonly online?: boolean;
  readonly availability?: Discovery.RelayEnvironmentAvailability;
  readonly os?: string;
  readonly protocolVersion?: number;
  readonly serverVersion?: string;
  readonly providerKind?: "cloudflare_tunnel" | "manual";
  readonly remoteControlPaused?: boolean;
}): Discovery.RelayDiscoveredEnvironment {
  const environmentId = EnvironmentId.make(input.id);
  return {
    environment: {
      environmentId,
      label: input.label,
      ...(input.providerKind ? { endpoint: { providerKind: input.providerKind } } : {}),
      ...(input.remoteControlPaused === undefined
        ? {}
        : { remoteControlPaused: input.remoteControlPaused }),
    },
    availability: input.availability ?? (input.online ? "online" : "offline"),
    status: Option.some({
      descriptor: {
        environmentId,
        label: input.label,
        platform: { os: input.os ?? "linux", arch: "x64" },
        serverVersion: input.serverVersion ?? "0.1.4",
        orchestrationProtocolVersion: input.protocolVersion ?? ORCHESTRATION_PROTOCOL_VERSION,
        capabilities: { repositoryIdentity: true },
      },
    }),
  } as unknown as Discovery.RelayDiscoveredEnvironment;
}

describe("buildMobileComputerList", () => {
  it("deduplicates saved and relay-discovered computers and honors custom display names and icons", () => {
    const mbpId = EnvironmentId.make("env-mbp");
    const miniId = EnvironmentId.make("env-mini");
    const devId = EnvironmentId.make("env-dev");

    const list = buildMobileComputerList({
      environments: [
        makeEnvironment({
          id: mbpId,
          label: "jimmys-mbp.local",
          displayName: "Jimmy's MacBook Pro",
          icon: "laptop",
          connected: true,
          os: "darwin",
        }),
        makeEnvironment({
          id: miniId,
          label: "Mac mini",
          icon: "desktop",
          connected: true,
          enabled: true,
          os: "darwin",
        }),
      ],
      discoveredEnvironments: new Map([
        [
          mbpId,
          makeDiscovered({ id: mbpId, label: "jimmys-mbp.local", online: true, os: "darwin" }),
        ],
        [devId, makeDiscovered({ id: devId, label: "dev-box", online: false, os: "linux" })],
      ]),
      removedEnvironmentIds: new Set([miniId]),
    });

    expect(
      list.map((c) => ({ id: c.environmentId, name: c.name, status: c.status, icon: c.icon })),
    ).toEqual([
      { id: mbpId, name: "Jimmy's MacBook Pro", status: "online", icon: "laptop" },
      { id: devId, name: "dev-box", status: "offline", icon: "server" },
      { id: miniId, name: "Mac mini", status: "disconnected", icon: "desktop" },
    ]);

    expect(list[0]?.os).toBe("macOS");
    expect(list[1]?.os).toBe("Linux");
    expect(onlineComputerNames(list)).toEqual(["Jimmy's MacBook Pro"]);
  });

  it("distinguishes outdated hosts, outdated clients, and preserves compatible direct routes sharing an ID", () => {
    const oldId = EnvironmentId.make("env-old");
    const newerId = EnvironmentId.make("env-newer");
    const directId = EnvironmentId.make("env-direct");
    const directEnv = {
      ...makeEnvironment({
        id: directId,
        label: "Direct Dev Server",
        connected: true,
        os: "darwin",
      }),
      relayManaged: false,
      entry: {
        enabled: true,
        target: {
          _tag: "BearerConnectionTarget",
          environmentId: directId,
          connectionId: "bearer:direct",
          label: "Direct Dev Server",
        },
        profile: Option.none(),
      },
    } as unknown as EnvironmentPresentation;
    const list = buildMobileComputerList({
      environments: [directEnv],
      discoveredEnvironments: new Map([
        [
          oldId,
          makeDiscovered({
            id: oldId,
            label: "Old iMac",
            online: true,
            os: "darwin",
            protocolVersion: 1,
            serverVersion: "0.1.0",
          }),
        ],
        [
          newerId,
          makeDiscovered({
            id: newerId,
            label: "New Mac Studio",
            online: true,
            os: "darwin",
            protocolVersion: ORCHESTRATION_PROTOCOL_VERSION + 1,
            serverVersion: "0.2.0",
          }),
        ],
        [
          directId,
          makeDiscovered({
            id: directId,
            label: "Older Relay Host",
            online: true,
            os: "darwin",
            protocolVersion: 1,
            serverVersion: "0.1.0",
          }),
        ],
      ]),
      removedEnvironmentIds: new Set(),
    });

    const direct = list.find((c) => c.environmentId === directId);
    const oldImac = list.find((c) => c.environmentId === oldId);
    const newStudio = list.find((c) => c.environmentId === newerId);

    expect(direct).toMatchObject({
      environmentId: directId,
      status: "online",
      online: true,
      compatible: true,
      incompatibility: null,
    });
    expect(oldImac).toMatchObject({
      environmentId: oldId,
      name: "Old iMac",
      status: "incompatible",
      online: false,
      compatible: false,
      incompatibility: "host-outdated",
    });
    expect(newStudio).toMatchObject({
      environmentId: newerId,
      name: "New Mac Studio",
      status: "incompatible",
      online: false,
      compatible: false,
      incompatibility: "client-outdated",
    });
    expect(onlineComputerNames(list)).toEqual(["Direct Dev Server"]);
  });

  it("classifies connecting and reconnecting computers separately from failed backoff offline hosts", () => {
    const onlineId = EnvironmentId.make("env-online");
    const connectingId = EnvironmentId.make("env-connecting");
    const reconnectingId = EnvironmentId.make("env-reconnecting");
    const checkingDiscId = EnvironmentId.make("env-checking-disc");
    const backoffOfflineId = EnvironmentId.make("env-backoff-offline");
    const relayOfflineConnectingId = EnvironmentId.make("env-relay-offline-connecting");

    const list = buildMobileComputerList({
      environments: [
        makeEnvironment({ id: onlineId, label: "Mac mini", phase: "connected" }),
        makeEnvironment({ id: connectingId, label: "Studio Mac", phase: "connecting" }),
        makeEnvironment({
          id: reconnectingId,
          label: "AirBook",
          phase: "reconnecting",
          error: null,
        }),
        makeEnvironment({
          id: backoffOfflineId,
          label: "Sleeping Pro",
          phase: "reconnecting",
          error: "Host tunnel is offline",
        }),
        makeEnvironment({
          id: relayOfflineConnectingId,
          label: "Cold Start Pro",
          phase: "connecting",
          error: null,
        }),
      ],
      discoveredEnvironments: new Map([
        [
          checkingDiscId,
          makeDiscovered({ id: checkingDiscId, label: "Cloud Box", availability: "checking" }),
        ],
        [
          relayOfflineConnectingId,
          makeDiscovered({
            id: relayOfflineConnectingId,
            label: "Cold Start Pro",
            availability: "offline",
          }),
        ],
      ]),
      removedEnvironmentIds: new Set(),
    });

    expect(list.map((c) => ({ id: c.environmentId, status: c.status }))).toEqual([
      { id: onlineId, status: "online" },
      { id: reconnectingId, status: "reconnecting" },
      { id: checkingDiscId, status: "connecting" },
      { id: connectingId, status: "connecting" },
      { id: relayOfflineConnectingId, status: "offline" },
      { id: backoffOfflineId, status: "offline" },
    ]);
  });

  it("propagates connectRefusal while enabled, clears it when disabled, and prefers live discovered versions", () => {
    const proId = EnvironmentId.make("env-pro");
    const disabledId = EnvironmentId.make("env-disabled");

    const list = buildMobileComputerList({
      environments: [
        makeEnvironment({
          id: proId,
          label: "MacBook Pro",
          phase: "error",
          error: "This device was signed out on that computer.",
          connectRefusal: "signed_out",
          enabled: true,
        }),
        makeEnvironment({
          id: disabledId,
          label: "Old Laptop",
          phase: "error",
          connectRefusal: "disconnected",
          enabled: false,
        }),
      ],
      discoveredEnvironments: new Map([
        [
          proId,
          makeDiscovered({
            id: proId,
            label: "MacBook Pro",
            online: true,
            os: "darwin",
            serverVersion: "0.1.7",
          }),
        ],
      ]),
      removedEnvironmentIds: new Set(),
    });

    const pro = list.find((c) => c.environmentId === proId);
    const disabled = list.find((c) => c.environmentId === disabledId);
    expect(pro?.connectRefusal).toBe("signed_out");
    expect(pro?.version).toBe("0.1.7");
    expect(disabled?.connectRefusal).toBeNull();
  });

  it("gives each computer the shared answer, and leaves only a computer that is off out of My computers", () => {
    const onId = EnvironmentId.make("env-on");
    const pausedId = EnvironmentId.make("env-paused");
    const refusedId = EnvironmentId.make("env-refused");
    const clearedId = EnvironmentId.make("env-cleared");
    const offSavedId = EnvironmentId.make("env-off-saved");
    const offNewId = EnvironmentId.make("env-off-new");
    const offHiddenId = EnvironmentId.make("env-off-hidden");
    const staleOffId = EnvironmentId.make("env-stale-off");
    const refusal = { phase: "error", error: "Remote control is paused." } as const;
    const withRefusal = (environment: EnvironmentPresentation, refusedAt: number) =>
      ({
        ...environment,
        connection: {
          ...environment.connection,
          failureCause: "remote_control_paused",
          refusedAt,
        },
      }) as EnvironmentPresentation;

    const list = buildMobileComputerList({
      listedAt: 30,
      environments: [
        makeEnvironment({ id: onId, label: "On", connected: true }),
        // The relay refused the connection after the listing was read.
        withRefusal(makeEnvironment({ id: refusedId, label: "Refused", ...refusal }), 40),
        // The listing is newer than the refusal and no longer marks the computer.
        withRefusal(makeEnvironment({ id: clearedId, label: "Cleared", ...refusal }), 20),
        // Saved while it was on, so its cached conversations are on this phone.
        makeEnvironment({ id: offSavedId, label: "Off saved", connected: false }),
        makeEnvironment({ id: offHiddenId, label: "Off hidden", connected: false }),
        // The listing says off, and the phone has a working connection all the same.
        makeEnvironment({ id: staleOffId, label: "Stale off", connected: true }),
      ],
      discoveredEnvironments: new Map([
        [onId, makeDiscovered({ id: onId, label: "On", online: true })],
        [
          pausedId,
          // The relay's health check still answers for a computer that is paused.
          makeDiscovered({
            id: pausedId,
            label: "Paused",
            online: true,
            providerKind: "cloudflare_tunnel",
            remoteControlPaused: true,
          }),
        ],
        [
          clearedId,
          makeDiscovered({
            id: clearedId,
            label: "Cleared",
            providerKind: "cloudflare_tunnel",
            remoteControlPaused: false,
          }),
        ],
        [
          offSavedId,
          makeDiscovered({ id: offSavedId, label: "Off saved", providerKind: "manual" }),
        ],
        [
          offNewId,
          makeDiscovered({ id: offNewId, label: "Off new", online: true, providerKind: "manual" }),
        ],
        [
          offHiddenId,
          makeDiscovered({ id: offHiddenId, label: "Off hidden", providerKind: "manual" }),
        ],
        [
          staleOffId,
          makeDiscovered({ id: staleOffId, label: "Stale off", providerKind: "manual" }),
        ],
      ]),
      // "Use it from this phone" is off: the status says so, and remote control is still off.
      removedEnvironmentIds: new Set([offHiddenId]),
    });

    const read = (computers: ReturnType<typeof buildMobileComputerList>) =>
      Object.fromEntries(
        computers.map((computer) => [
          computer.environmentId,
          `${computer.status}/${computer.availability}`,
        ]),
      );
    expect(read(list)).toEqual({
      [onId]: "online/online",
      [staleOffId]: "online/online",
      [pausedId]: "remoteControlPaused/remoteControlPaused",
      [refusedId]: "remoteControlPaused/remoteControlPaused",
      [clearedId]: "offline/offline",
      [offSavedId]: "remoteControlOff/remoteControlOff",
      [offNewId]: "remoteControlOff/remoteControlOff",
      [offHiddenId]: "disconnected/remoteControlOff",
    });
    expect(
      listedMobileComputers(list)
        .map((computer) => computer.environmentId)
        .toSorted(),
    ).toEqual([clearedId, onId, pausedId, refusedId, staleOffId].toSorted());
  });

  it("enforces PRD §8.6 copy rules across mobile Connect strings", () => {
    const strings = [
      "Connect",
      "Sign in to Bottega",
      "Use your computers from this phone",
      "My computers",
      "iPhone (This device)",
      "Online · Ready",
      "Sign in again",
      "Disconnected on computer",
      "Sign out to reconnect",
      "This device was signed out on Studio Mac. Sign out of your account and sign in again on this device to reconnect.",
      "Studio Mac disconnected this device. Open Connect settings on Studio Mac to allow this device again.",
      "Can’t connect to Studio Mac. Automatic reconnect is paused. Open connection details to see what to try.",
      "Update required",
      "Disconnected",
      "Offline",
      "Connection details",
      "Retry now",
      "Retrying…",
      "Disconnect from this phone",
      "Can’t reach Studio Mac right now. Make sure it’s awake with Bottega open. It will reconnect automatically, and cached chats stay available.",
      "This computer is running an older version of Bottega (0.1.0) and can’t connect right now. Open Bottega on that computer to update.",
      "Studio Mac is running a newer version of Bottega (0.2.0). Update Bottega on this phone to connect.",
      "Update Bottega on this phone",
      "Your computers are running a newer version of Bottega. Update Bottega on this phone to connect.",
      "This phone and Studio Mac are running incompatible versions of Bottega. Update Bottega to connect.",
      "Once your computer is awake with Bottega open, it will connect on its own. No need to retry here.",
      "Use it from this phone",
      "Connect directly. Turn off to hide from each other.",
      "Rename and icon",
      "Sign it out of my account",
      "Advanced",
      "Share PR access",
      "Share PR data and actions across computers signed in to the same code hosting account. Enable on both computers. PR actions require Read and act on both. Applies only to this phone.",
      "Next step: sign in on your computer",
    ];
    for (const copy of strings) {
      expect(findForbiddenConnectTerms(copy), copy).toEqual([]);
    }
  });
});

describe("resolveMobileDiscoveryNotice", () => {
  it("hides the reconnect banner when discovery has Option.none() and is online", () => {
    expect(
      resolveMobileDiscoveryNotice({
        error: Option.none(),
        offline: false,
        onlineComputerCount: 2,
      }),
    ).toBeNull();
  });

  it("hides the banner when offline is flagged while a computer is still online without error", () => {
    expect(
      resolveMobileDiscoveryNotice({
        error: Option.none(),
        offline: true,
        onlineComputerCount: 1,
      }),
    ).toBeNull();
  });

  it("shows the banner without details when offline with no online computers", () => {
    expect(
      resolveMobileDiscoveryNotice({
        error: Option.none(),
        offline: true,
        onlineComputerCount: 0,
      }),
    ).toEqual({
      detail: null,
      traceId: null,
    });
  });

  it("surfaces the formatted error message and trace ID when discovery fails", () => {
    expect(
      resolveMobileDiscoveryNotice({
        error: Option.some({
          message: "Relay returned 503",
          traceId: "trc_123",
        } as never),
        offline: false,
        onlineComputerCount: 1,
      }),
    ).toEqual({
      detail: "Relay returned 503",
      traceId: "trc_123",
    });
  });
});

describe("buildMobileCodeHostingSharingRows", () => {
  it("resolves custom computer names, tree ordering, permissions, and disabled states", () => {
    const mbpId = EnvironmentId.make("env-mbp");
    const miniId = EnvironmentId.make("env-mini");
    const extraId = EnvironmentId.make("env-extra");

    const computers = buildMobileComputerList({
      environments: [
        makeEnvironment({
          id: miniId,
          label: "mac-mini.local",
          displayName: "JimmyWong 的 Mac mini",
          connected: false,
        }),
        makeEnvironment({
          id: mbpId,
          label: "jimmys-mbp.local",
          displayName: "Jimmy's MacBook Pro",
          connected: true,
        }),
      ],
      discoveredEnvironments: new Map(),
      removedEnvironmentIds: new Set(),
    });

    const mbpEntry: ConnectionCatalogEntry = {
      target: new RelayConnectionTarget({ environmentId: mbpId, label: "jimmys-mbp.local" }),
      profile: Option.none(),
      enabled: true,
    };
    const miniEntry: ConnectionCatalogEntry = {
      target: new RelayConnectionTarget({ environmentId: miniId, label: "mac-mini.local" }),
      profile: Option.none(),
      enabled: true,
    };
    const unkeyedEntry: ConnectionCatalogEntry = {
      target: new BearerConnectionTarget({
        environmentId: extraId,
        label: "Backup Box",
        connectionId: "conn-extra",
      }),
      profile: Option.none(),
      enabled: true,
    };

    const mbpKey = pullRequestRoutingConnectionKey(mbpEntry);
    expect(mbpKey).not.toBeNull();

    const catalogEntries = new Map<EnvironmentId, ConnectionCatalogEntry>([
      [extraId, unkeyedEntry],
      [miniId, miniEntry],
      [mbpId, mbpEntry],
    ]);

    const rows = buildMobileCodeHostingSharingRows({
      catalogEntries,
      catalogReady: true,
      permissions: [
        {
          environmentId: mbpId,
          connectionKey: mbpKey!,
          permission: "read",
        },
      ],
      computers,
    });

    expect(rows).toEqual([
      {
        environmentId: mbpId,
        name: "Jimmy's MacBook Pro",
        detail: null,
        permission: "read",
        disabled: false,
      },
      {
        environmentId: miniId,
        name: "JimmyWong 的 Mac mini",
        detail: null,
        permission: "off",
        disabled: false,
      },
      {
        environmentId: extraId,
        name: "Backup Box",
        detail: null,
        permission: "off",
        disabled: true,
      },
    ]);

    const whileLoading = buildMobileCodeHostingSharingRows({
      catalogEntries,
      catalogReady: false,
      permissions: [],
      computers,
    });
    expect(whileLoading.every((row) => row.disabled)).toBe(true);
  });

  it("prefers distinct connection labels over internal IDs when two computers share the same display name", () => {
    const firstId = EnvironmentId.make("env-mac-1");
    const secondId = EnvironmentId.make("env-mac-2");
    const thirdId = EnvironmentId.make("env-mac-3");
    const uniqueId = EnvironmentId.make("env-linux");

    const computers = buildMobileComputerList({
      environments: [
        makeEnvironment({ id: firstId, label: "a.local", displayName: "MacBook Pro" }),
        makeEnvironment({ id: secondId, label: "b.local", displayName: "MacBook Pro" }),
        makeEnvironment({ id: thirdId, label: "MacBook Pro", displayName: "MacBook Pro" }),
        makeEnvironment({ id: uniqueId, label: "c.local", displayName: "Linux Box" }),
      ],
      discoveredEnvironments: new Map(),
      removedEnvironmentIds: new Set(),
    });

    const catalogEntries = new Map<EnvironmentId, ConnectionCatalogEntry>([
      [
        firstId,
        {
          target: new RelayConnectionTarget({ environmentId: firstId, label: "a.local" }),
          profile: Option.none(),
          enabled: true,
        },
      ],
      [
        secondId,
        {
          target: new RelayConnectionTarget({ environmentId: secondId, label: "b.local" }),
          profile: Option.none(),
          enabled: true,
        },
      ],
      [
        thirdId,
        {
          target: new RelayConnectionTarget({ environmentId: thirdId, label: "MacBook Pro" }),
          profile: Option.none(),
          enabled: true,
        },
      ],
      [
        uniqueId,
        {
          target: new RelayConnectionTarget({ environmentId: uniqueId, label: "c.local" }),
          profile: Option.none(),
          enabled: true,
        },
      ],
    ]);

    const rows = buildMobileCodeHostingSharingRows({
      catalogEntries,
      catalogReady: true,
      permissions: [],
      computers,
    });

    expect(
      rows.map((row) => ({ id: row.environmentId, name: row.name, detail: row.detail })),
    ).toEqual([
      { id: uniqueId, name: "Linux Box", detail: null },
      { id: firstId, name: "MacBook Pro", detail: "a.local" },
      { id: secondId, name: "MacBook Pro", detail: "b.local" },
      { id: thirdId, name: "MacBook Pro", detail: thirdId },
    ]);
  });
});

describe("resolveMobileConnectorLine", () => {
  it("aligns dash patterns, tones, widths, and selection dimming with desktop and remounts Path when returning online", () => {
    const miniId = EnvironmentId.make("env-mini");

    const online = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "online",
      selected: false,
    });
    const onlineSelected = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "online",
      selected: true,
    });
    const onlineDimmed = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "online",
      selected: false,
      dimmed: true,
    });
    const connecting = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "connecting",
      selected: false,
    });
    const reconnecting = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "reconnecting",
      selected: false,
    });
    const incompatible = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "incompatible",
      selected: false,
    });
    const offline = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "offline",
      selected: false,
    });
    const disconnected = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "disconnected",
      selected: true,
    });
    const signedOutRefusal = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "offline",
      connectRefusal: "signed_out",
      selected: false,
    });
    const disconnectedRefusal = resolveMobileConnectorLine({
      environmentId: miniId,
      status: "offline",
      connectRefusal: "disconnected",
      selected: false,
    });

    expect(online).toEqual({
      key: "line-env-mini-solid",
      tone: "active",
      endX: 34,
      strokeWidth: 1.5,
      strokeOpacity: 1,
      strokeDasharray: undefined,
    });
    expect(onlineSelected.strokeWidth).toBe(2.1);
    expect(onlineDimmed.strokeOpacity).toBe(CONNECT_DIMMED_LINE_OPACITY);

    for (const warningLine of [
      connecting,
      reconnecting,
      incompatible,
      signedOutRefusal,
      disconnectedRefusal,
    ]) {
      expect(warningLine).toEqual({
        key: "line-env-mini-warning",
        tone: "warning",
        endX: 37,
        strokeWidth: 1.5,
        strokeOpacity: 1,
        strokeDasharray: CONNECT_WARNING_LINE_DASH,
      });
    }

    expect(offline).toEqual({
      key: "line-env-mini-offline",
      tone: "muted",
      endX: 37,
      strokeWidth: 1.5,
      strokeOpacity: 1,
      strokeDasharray: CONNECT_OFFLINE_LINE_DASH,
    });

    expect(disconnected).toEqual({
      key: "line-env-mini-disconnected",
      tone: "muted",
      endX: 37,
      strokeWidth: 1.5,
      strokeOpacity: CONNECT_DISCONNECTED_LINE_OPACITY,
      strokeDasharray: CONNECT_DISCONNECTED_LINE_DASH,
    });

    // Distinct keys force react-native-svg on iOS Fabric to remount Path instead of keeping a stale dash array.
    for (const nonOnline of [connecting, reconnecting, incompatible, offline, disconnected]) {
      expect(online.key).not.toBe(nonOnline.key);
    }
  });
});
