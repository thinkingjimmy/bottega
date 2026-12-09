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
  normalizeConnectionRowStatus,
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
): RelayDiscoveredEnvironment {
  return {
    environment: {
      environmentId,
      label: String(environmentId),
      endpoint: {
        httpBaseUrl: "https://relay.example.com",
        wsBaseUrl: "wss://relay.example.com",
        providerKind: "cloudflare_tunnel",
      },
      linkedAt: "2026-12-01T00:00:00.000Z",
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
  });
});

describe("createEnvironmentAvailabilityByIdAtom", () => {
  const macMini = EnvironmentId.make("env-mac-mini");
  const macBook = EnvironmentId.make("env-macbook-pro");
  const lanServer = EnvironmentId.make("env-lan-server");

  it("tracks connecting, reconnecting, and offline environments reactively with reference stability", () => {
    const registry = AtomRegistry.make();
    const miniEntry = makeRelayEntry(macMini, "Mac mini");
    const mbpEntry = makeRelayEntry(macBook, "MacBook Pro");
    const lanEntry = makeDirectEntry(lanServer, "LAN Server");

    const catalogAtom = Atom.make<EnvironmentCatalogState>({
      isReady: true,
      entries: new Map([
        [macMini, miniEntry],
        [macBook, mbpEntry],
        [lanServer, lanEntry],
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
    ]);
    const discoveryAtom = Atom.make<RelayEnvironmentDiscoveryState>({
      environments: new Map([
        [macMini, makeDiscovered(macMini, "online")],
        [macBook, makeDiscovered(macBook, "offline")],
        [lanServer, makeDiscovered(lanServer, "offline")],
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
    // direct LAN Server stays connecting while attempting its direct route.
    const initial = registry.get(availabilityByIdAtom);
    expect([...initial.entries()]).toEqual([
      [macBook, "offline"],
      [lanServer, "connecting"],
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
    expect([...registry.get(availabilityByIdAtom).entries()]).toEqual([[lanServer, "offline"]]);
  });
});
