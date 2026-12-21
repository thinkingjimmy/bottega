/**
 * [INPUT]: Synthetic saved catalog entries, connection presentations, and relay discovery states.
 * [OUTPUT]: Unit tests for environment availability classification, row/filter status helpers, and the reactive availability atom.
 * [POS]: Regression suite for environmentAvailability.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import { Atom, AtomRegistry } from "effect/reactivity";
import { describe, expect, it } from "vite-plus/test";

import {
  BearerConnectionTarget,
  RelayConnectionTarget,
  type ConnectionCatalogEntry,
  type EnvironmentConnectionPresentation,
  type EnvironmentPresentation,
} from "../connection/index.ts";
import type {
  RelayDiscoveredEnvironment,
  RelayEnvironmentAvailability,
  RelayEnvironmentDiscoveryState,
} from "../relay/discovery.ts";
import type { EnvironmentCatalogState } from "../state/connections.ts";
import {
  createEnvironmentAvailabilityByIdAtom,
  isRemoteControlPausedEnvironment,
  normalizeConnectionRowStatus,
  remoteControlRefusalLifted,
  resolveEnvironmentListAvailability,
  resolveFilterEnvironmentPhase,
  resolveRowAvailabilityIndicator,
} from "./environmentAvailability.ts";

function makeRelayEntry(id: EnvironmentId, label: string): ConnectionCatalogEntry {
  return {
    target: new RelayConnectionTarget({ environmentId: id, label }),
    profile: Option.none(),
    enabled: true,
  };
}

function makeDirectEntry(id: EnvironmentId, label: string): ConnectionCatalogEntry {
  return {
    target: new BearerConnectionTarget({
      environmentId: id,
      connectionId: `bearer:${id}`,
      label,
    }),
    profile: Option.none(),
    enabled: true,
  };
}

function makePresentation(
  entry: ConnectionCatalogEntry,
  connection: EnvironmentConnectionPresentation,
): EnvironmentPresentation {
  return {
    entry,
    connection,
    serverConfig: null,
    refusedRouteIds: [],
  };
}

function makeDiscovered(
  environmentId: EnvironmentId,
  availability: RelayEnvironmentAvailability,
  providerKind: "manual" | "cloudflare_tunnel" | "t3_relay" = "cloudflare_tunnel",
  remoteControlPaused?: boolean,
): RelayDiscoveredEnvironment {
  return {
    environment: {
      environmentId,
      label: String(environmentId),
      endpoint: {
        httpBaseUrl: "https://relay.example.com",
        wsBaseUrl: "wss://relay.example.com",
        providerKind,
      },
      linkedAt: "2026-12-01T00:00:00.000Z",
      ...(remoteControlPaused === undefined ? {} : { remoteControlPaused }),
    },
    availability,
    status: Option.none(),
    error: Option.none(),
  };
}

describe("resolveEnvironmentListAvailability", () => {
  it("reports offline for a sleeping/unreachable host in reconnecting backoff with a failure", () => {
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "reconnecting", error: "Host tunnel is offline" },
        discoveryAvailability: "online",
      }),
    ).toBe("offline");
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "reconnecting", error: "Connection refused" },
      }),
    ).toBe("offline");
  });

  it("distinguishes online, initial connecting, and active reconnecting states", () => {
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "connected", error: null },
        discoveryAvailability: "offline",
      }),
    ).toBe("online");
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "connecting", error: null },
        discoveryAvailability: "checking",
      }),
    ).toBe("connecting");
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "reconnecting", error: null },
        discoveryAvailability: "offline",
      }),
    ).toBe("reconnecting");
    expect(
      resolveEnvironmentListAvailability({
        connection: {
          phase: "reconnecting",
          error: "Approve this device on your computer",
          awaitingApproval: true,
        },
        discoveryAvailability: "online",
      }),
    ).toBe("connecting");
    // The remote-control-off signal wins over connecting/reconnecting but never over connected.
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "reconnecting", error: null },
        discoveryAvailability: "online",
        remoteControlOff: true,
      }),
    ).toBe("remoteControlOff");
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "connecting", error: null },
        discoveryAvailability: "offline",
        relayOnly: true,
        remoteControlOff: true,
      }),
    ).toBe("remoteControlOff");
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "connected", error: null },
        remoteControlOff: true,
      }),
    ).toBe("online");
    // Paused reads like off: before offline and the transit states, never over connected.
    // A computer that is off and whose account's plan has ended reads off.
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "error", error: "Remote control is paused." },
        discoveryAvailability: "offline",
        remoteControlPaused: true,
      }),
    ).toBe("remoteControlPaused");
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "reconnecting", error: null },
        remoteControlPaused: true,
      }),
    ).toBe("remoteControlPaused");
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "connected", error: null },
        remoteControlPaused: true,
      }),
    ).toBe("online");
    expect(
      resolveEnvironmentListAvailability({
        connection: null,
        remoteControlOff: true,
        remoteControlPaused: true,
      }),
    ).toBe("remoteControlOff");
  });

  it("reads a relay-only computer as paused from the listing or from the relay's refusal", () => {
    const paused = (input: {
      readonly relayOnly?: boolean;
      readonly listedPaused?: boolean;
      readonly connectionFailureCause?: string;
    }) =>
      isRemoteControlPausedEnvironment({
        relayOnly: input.relayOnly ?? true,
        listedPaused: input.listedPaused,
        connectionFailureCause: input.connectionFailureCause,
      });
    expect(paused({ listedPaused: true })).toBe(true);
    expect(paused({ connectionFailureCause: "remote_control_paused" })).toBe(true);
    // After a payment the listing stops saying it at once and the computer needs minutes to
    // come back; the refusal keeps the reading until the connection is tried again.
    expect(paused({ listedPaused: false, connectionFailureCause: "remote_control_paused" })).toBe(
      true,
    );
    // Billing off: the relay sends no mark and refuses no connection for a plan.
    expect(paused({})).toBe(false);
    expect(paused({ listedPaused: false, connectionFailureCause: "tunnel_not_enabled" })).toBe(
      false,
    );
    // A computer saved over its own route is not the account's to pause.
    expect(paused({ relayOnly: false, listedPaused: true })).toBe(false);
  });

  it("tries a refused connection again only when the listing no longer says off or paused", () => {
    const tunnel = { providerKind: "cloudflare_tunnel" as const, httpBaseUrl: "h", wsBaseUrl: "w" };
    const manual = { ...tunnel, providerKind: "manual" as const };
    expect(remoteControlRefusalLifted("tunnel_not_enabled", { endpoint: manual })).toBe(false);
    expect(remoteControlRefusalLifted("tunnel_not_enabled", { endpoint: tunnel })).toBe(true);
    expect(
      remoteControlRefusalLifted("remote_control_paused", {
        endpoint: tunnel,
        remoteControlPaused: true,
      }),
    ).toBe(false);
    expect(
      remoteControlRefusalLifted("remote_control_paused", {
        endpoint: tunnel,
        remoteControlPaused: false,
      }),
    ).toBe(true);
    // No mark: billing is off, or the relay cannot read the plan and then refuses nothing.
    expect(remoteControlRefusalLifted("remote_control_paused", { endpoint: tunnel })).toBe(true);
    expect(remoteControlRefusalLifted("timeout", { endpoint: tunnel })).toBe(false);
    expect(remoteControlRefusalLifted(undefined, { endpoint: tunnel })).toBe(false);
  });

  it("uses relay discovery offline status during initial connect only for relay-only entries", () => {
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "connecting", error: null },
        discoveryAvailability: "offline",
        relayOnly: true,
      }),
    ).toBe("offline");
    expect(
      resolveEnvironmentListAvailability({
        connection: { phase: "connecting", error: null },
        discoveryAvailability: "offline",
        relayOnly: false,
      }),
    ).toBe("connecting");
  });

  it("reports offline for terminal/disconnected phases and falls back to discovery when unloaded", () => {
    for (const phase of ["offline", "available", "error", "unsupported"] as const) {
      expect(
        resolveEnvironmentListAvailability({
          connection: { phase, error: null },
        }),
      ).toBe("offline");
    }
    expect(
      resolveEnvironmentListAvailability({
        connection: null,
        discoveryAvailability: "offline",
      }),
    ).toBe("offline");
    expect(
      resolveEnvironmentListAvailability({
        connection: null,
        discoveryAvailability: "checking",
      }),
    ).toBe("connecting");
    expect(
      resolveEnvironmentListAvailability({
        connection: null,
        discoveryAvailability: "online",
      }),
    ).toBe("online");
  });
});

describe("row and filter status helpers", () => {
  it("normalizes offline connecting and reconnecting statuses without overriding error, unsupported, or non-connection statuses", () => {
    expect(resolveFilterEnvironmentPhase("reconnecting", "offline")).toBe("offline");
    expect(resolveFilterEnvironmentPhase("connecting", "offline")).toBe("offline");
    expect(resolveFilterEnvironmentPhase("reconnecting", "reconnecting")).toBe("reconnecting");
    expect(resolveFilterEnvironmentPhase("connecting", "connecting")).toBe("connecting");
    expect(resolveFilterEnvironmentPhase("connected", "online")).toBe("connected");
    expect(resolveFilterEnvironmentPhase("connected", undefined)).toBe("connected");
    expect(resolveFilterEnvironmentPhase("error", "offline")).toBe("error");
    expect(resolveFilterEnvironmentPhase("unsupported", "offline")).toBe("unsupported");
    expect(normalizeConnectionRowStatus("ready", "offline")).toBe("ready");
    expect(normalizeConnectionRowStatus("failed", "connecting")).toBe("failed");
    expect(resolveFilterEnvironmentPhase("reconnecting", "remoteControlOff")).toBe("offline");
    expect(resolveFilterEnvironmentPhase("reconnecting", "remoteControlPaused")).toBe("offline");
    expect(normalizeConnectionRowStatus("working", "remoteControlOff")).toBe("working");
  });

  it("shows subtitle availability indicators on non-connection rows and suppresses duplicates when primary status is already a connection state", () => {
    expect(resolveRowAvailabilityIndicator("ready", "offline")).toBe("offline");
    expect(resolveRowAvailabilityIndicator("ready", "connecting")).toBe("connecting");
    expect(resolveRowAvailabilityIndicator("failed", "reconnecting")).toBe("reconnecting");
    expect(resolveRowAvailabilityIndicator("ready", undefined)).toBeNull();
    for (const status of ["offline", "connecting", "reconnecting"] as const) {
      expect(resolveRowAvailabilityIndicator(status, "offline")).toBeNull();
      expect(resolveRowAvailabilityIndicator(status, "connecting")).toBeNull();
    }
    expect(resolveRowAvailabilityIndicator("ready", "remoteControlOff")).toBe("remoteControlOff");
    expect(resolveRowAvailabilityIndicator("offline", "remoteControlOff")).toBeNull();
  });
});

describe("createEnvironmentAvailabilityByIdAtom", () => {
  const macMini = EnvironmentId.make("env-mac-mini");
  const macBook = EnvironmentId.make("env-macbook-pro");
  const lanServer = EnvironmentId.make("env-lan-server");
  const rcMini = EnvironmentId.make("env-rc-mini");
  const pausedMini = EnvironmentId.make("env-paused-mini");

  it("tracks connecting, reconnecting, and offline environments reactively with reference stability", () => {
    const registry = AtomRegistry.make();
    const miniEntry = makeRelayEntry(macMini, "Mac mini");
    const mbpEntry = makeRelayEntry(macBook, "MacBook Pro");
    const lanEntry = makeDirectEntry(lanServer, "LAN Server");
    const rcEntry = makeRelayEntry(rcMini, "RC mini");
    const pausedEntry = makeRelayEntry(pausedMini, "Paused mini");

    const catalogAtom = Atom.make<EnvironmentCatalogState>({
      isReady: true,
      entries: new Map([
        [macMini, miniEntry],
        [macBook, mbpEntry],
        [lanServer, lanEntry],
        [rcMini, rcEntry],
        [pausedMini, pausedEntry],
      ]),
    });
    const presentationById = new Map<EnvironmentId, Atom.Writable<EnvironmentPresentation | null>>([
      [
        macMini,
        Atom.make<EnvironmentPresentation | null>(
          makePresentation(miniEntry, { phase: "connected", error: null, traceId: null }),
        ),
      ],
      [
        macBook,
        Atom.make<EnvironmentPresentation | null>(
          makePresentation(mbpEntry, { phase: "connecting", error: null, traceId: null }),
        ),
      ],
      [
        lanServer,
        Atom.make<EnvironmentPresentation | null>(
          makePresentation(lanEntry, { phase: "connecting", error: null, traceId: null }),
        ),
      ],
      [
        rcMini,
        Atom.make<EnvironmentPresentation | null>(
          makePresentation(rcEntry, {
            phase: "error",
            error: "The relay no longer manages this endpoint",
            traceId: null,
            failureCause: "tunnel_not_enabled",
          }),
        ),
      ],
      [
        pausedMini,
        Atom.make<EnvironmentPresentation | null>(
          makePresentation(pausedEntry, { phase: "connecting", error: null, traceId: null }),
        ),
      ],
    ]);
    const discoveryAtom = Atom.make<RelayEnvironmentDiscoveryState>({
      environments: new Map([
        [macMini, makeDiscovered(macMini, "online")],
        [macBook, makeDiscovered(macBook, "offline")],
        [lanServer, makeDiscovered(lanServer, "offline")],
        [pausedMini, makeDiscovered(pausedMini, "offline", "cloudflare_tunnel", true)],
      ]),
      listed: true,
      refreshing: false,
      offline: false,
      error: Option.none(),
    });

    const availabilityByIdAtom = createEnvironmentAvailabilityByIdAtom({
      catalogValueAtom: catalogAtom,
      presentationAtom: (id) => presentationById.get(id) ?? Atom.make(null),
      discoveryStateValueAtom: discoveryAtom,
    });

    // Relay-only MacBook Pro is offline via discovery even while initial connect is in flight;
    // direct LAN Server stays connecting while attempting its direct route. RC mini is refused
    // with tunnel_not_enabled and absent from the listing, so it reads remoteControlOff. The
    // listing marks Paused mini before its first connection is refused.
    const initial = registry.get(availabilityByIdAtom);
    expect([...initial.entries()]).toEqual([
      [macBook, "offline"],
      [lanServer, "connecting"],
      [rcMini, "remoteControlOff"],
      [pausedMini, "remoteControlPaused"],
    ]);

    // When MacBook Pro moves into reconnecting backoff with an error, the map stays identical.
    registry.set(
      presentationById.get(macBook)!,
      makePresentation(mbpEntry, {
        phase: "reconnecting",
        error: "Host tunnel is offline",
        traceId: null,
      }),
    );
    expect(registry.get(availabilityByIdAtom)).toBe(initial);

    // Live socket drop on Mac mini transitions it to reconnecting without marking it offline.
    registry.set(
      presentationById.get(macMini)!,
      makePresentation(miniEntry, {
        phase: "reconnecting",
        error: null,
        traceId: null,
      }),
    );
    expect(new Map(registry.get(availabilityByIdAtom))).toEqual(
      new Map([
        [macMini, "reconnecting"],
        [macBook, "offline"],
        [lanServer, "connecting"],
        [rcMini, "remoteControlOff"],
        [pausedMini, "remoteControlPaused"],
      ]),
    );

    // When LAN Server fails its direct connect, it transitions from connecting to offline.
    registry.set(
      presentationById.get(lanServer)!,
      makePresentation(lanEntry, {
        phase: "reconnecting",
        error: "Connection refused",
        traceId: null,
      }),
    );
    expect(new Map(registry.get(availabilityByIdAtom))).toEqual(
      new Map([
        [macMini, "reconnecting"],
        [macBook, "offline"],
        [lanServer, "offline"],
        [rcMini, "remoteControlOff"],
        [pausedMini, "remoteControlPaused"],
      ]),
    );

    // When MacBook Pro and Mac mini connect, they drop out of the non-online map immediately.
    registry.set(
      presentationById.get(macMini)!,
      makePresentation(miniEntry, { phase: "connected", error: null, traceId: null }),
    );
    registry.set(
      presentationById.get(macBook)!,
      makePresentation(mbpEntry, { phase: "connected", error: null, traceId: null }),
    );
    expect([...registry.get(availabilityByIdAtom).entries()]).toEqual([
      [lanServer, "offline"],
      [rcMini, "remoteControlOff"],
      [pausedMini, "remoteControlPaused"],
    ]);

    // A listing that agrees remote control is off keeps the reading; one that offers the
    // tunnel again wins over the stored refusal, and the computer goes back to plain offline.
    registry.set(discoveryAtom, {
      environments: new Map([[rcMini, makeDiscovered(rcMini, "offline", "manual")]]),
      listed: true,
      refreshing: false,
      offline: false,
      error: Option.none(),
    });
    expect(registry.get(availabilityByIdAtom).get(rcMini)).toBe("remoteControlOff");
    registry.set(discoveryAtom, {
      environments: new Map([[rcMini, makeDiscovered(rcMini, "online", "cloudflare_tunnel")]]),
      listed: true,
      refreshing: false,
      offline: false,
      error: Option.none(),
    });
    expect(registry.get(availabilityByIdAtom).get(rcMini)).toBe("offline");
  });
});
