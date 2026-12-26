/**
 * [INPUT]: Synthetic saved catalog entries, connection presentations, and relay discovery states.
 * [OUTPUT]: Unit tests for environment availability classification, row/filter status helpers, and the reactive availability atom.
 * [POS]: Regression suite for environmentAvailability.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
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
  NO_ENVIRONMENT_LISTING,
  createEnvironmentAvailabilityByIdAtom,
  environmentListingOf,
  isPauseLifted,
  normalizeConnectionRowStatus,
  resolveEnvironmentAvailability,
  resolveFilterEnvironmentPhase,
  managedRouteIssue,
  resolveRowAvailabilityIndicator,
  type EnvironmentListing,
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

const TUNNEL = { providerKind: "cloudflare_tunnel" };
const MANUAL = { providerKind: "manual" };
const PLAN_REFUSAL = {
  phase: "error",
  error: "Remote control is paused.",
  failureCause: "remote_control_paused",
} as const;

it("shows the managed route separately when the independent route cannot answer", () => {
  const result = {
    managed: true,
    kind: "relay",
    checkedAt: 10,
    stage: "authorization",
    target: "unknown",
    outcome: "blocked",
    cause: "remote_control_paused",
  } as const;
  const connection = {
    phase: "reconnecting",
    error: null,
    traceId: null,
    recovery: {
      results: [result],
      startedAt: 0,
      retryAt: 50000,
      silentRounds: 2,
      issue: "unreachable",
    },
  } as const;
  const input = { connection, relayOnly: false, listing: {} };
  expect(resolveEnvironmentAvailability(input)).toBe("unreachable");
  expect(managedRouteIssue(input)).toBe("remoteControlPaused");
  expect(
    managedRouteIssue({ ...input, listing: { record: { endpoint: { providerKind: "manual" } } } }),
  ).toBe("remoteControlOff");
  expect(managedRouteIssue({ ...input, relayOnly: true })).toBeUndefined();
});

describe("resolveEnvironmentAvailability", () => {
  const resolve = (input: {
    readonly connection: Parameters<typeof resolveEnvironmentAvailability>[0]["connection"];
    readonly listing?: EnvironmentListing | undefined;
    readonly relayOnly?: boolean | undefined;
  }) =>
    resolveEnvironmentAvailability({
      connection: input.connection,
      relayOnly: input.relayOnly ?? true,
      listing: input.listing ?? NO_ENVIRONMENT_LISTING,
    });

  it("keeps a failed retry quiet without evidence from every route", () => {
    expect(
      resolve({
        connection: { phase: "reconnecting", error: "Host tunnel is offline" },
        listing: { availability: "online" },
      }),
    ).toBe("reconnecting");
    expect(resolve({ connection: { phase: "reconnecting", error: "Connection refused" } })).toBe(
      "reconnecting",
    );
  });

  it.each(["unreachable", "syncing", "authorization", "restricted"] as const)(
    "shows %s only from the supervisor",
    (issue) => {
      expect(
        resolve({
          connection: {
            phase: "reconnecting",
            error: "Failure",
            recovery: {
              issue,
              startedAt: 0,
              results: [],
              silentRounds: issue === "unreachable" ? 2 : 0,
              retryAt: null,
            },
          },
        }),
      ).toBe(issue);
    },
  );

  it("distinguishes online, initial connecting, and active reconnecting states", () => {
    expect(
      resolve({
        connection: { phase: "connected", error: null },
        listing: { availability: "offline" },
      }),
    ).toBe("online");
    expect(
      resolve({
        connection: { phase: "connecting", error: null },
        listing: { availability: "checking" },
      }),
    ).toBe("connecting");
    expect(
      resolve({
        connection: { phase: "reconnecting", error: null },
        listing: { availability: "offline" },
      }),
    ).toBe("reconnecting");
    expect(
      resolve({
        connection: {
          phase: "reconnecting",
          error: "Approve this device on your computer",
          awaitingApproval: true,
        },
        listing: { availability: "online" },
      }),
    ).toBe("connecting");
  });

  it.each<{
    readonly name: string;
    readonly connection: Parameters<typeof resolveEnvironmentAvailability>[0]["connection"];
    readonly listing?: EnvironmentListing;
    readonly relayOnly?: boolean;
    readonly expected: ReturnType<typeof resolveEnvironmentAvailability>;
  }>([
    {
      name: "a working connection wins over a stale listing that says off",
      connection: { phase: "connected", error: null },
      listing: { listedAt: 10, record: { endpoint: MANUAL }, availability: "offline" },
      expected: "online",
    },
    {
      name: "a working connection wins over a listing that says paused",
      connection: { phase: "connected", error: null },
      listing: { listedAt: 10, record: { endpoint: TUNNEL, remoteControlPaused: true } },
      expected: "online",
    },
    {
      name: "off reads before the transit states",
      connection: { phase: "reconnecting", error: null },
      listing: { listedAt: 10, record: { endpoint: MANUAL }, availability: "online" },
      expected: "remoteControlOff",
    },
    {
      name: "off is read from the refusal while no listing is loaded",
      connection: { phase: "error", error: "off", failureCause: "tunnel_not_enabled" },
      expected: "remoteControlOff",
    },
    {
      name: "a listing that offers the tunnel again ends a stored off refusal",
      connection: { phase: "error", error: "off", failureCause: "tunnel_not_enabled" },
      listing: { listedAt: 10, record: { endpoint: TUNNEL }, availability: "online" },
      expected: "offline",
    },
    {
      name: "a pause from the listing alone, for a computer this device never connected to",
      connection: null,
      // The relay's health check still answers for a while after the plan ends.
      listing: {
        listedAt: 10,
        record: { endpoint: TUNNEL, remoteControlPaused: true },
        availability: "online",
      },
      expected: "remoteControlPaused",
    },
    {
      name: "a pause from the listing alone reads before a connection that still retries",
      connection: { phase: "reconnecting", error: "Session renewal was refused" },
      listing: { listedAt: 10, record: { endpoint: TUNNEL, remoteControlPaused: true } },
      expected: "remoteControlPaused",
    },
    {
      name: "a pause from the refusal alone, before any listing is loaded",
      connection: { ...PLAN_REFUSAL, refusedAt: 20 },
      expected: "remoteControlPaused",
    },
    {
      name: "a refusal that is newer than a listing without the mark",
      connection: { ...PLAN_REFUSAL, refusedAt: 20 },
      listing: { listedAt: 10, record: { endpoint: TUNNEL, remoteControlPaused: false } },
      expected: "remoteControlPaused",
    },
    {
      name: "a newer listing that says not paused ends an older refusal, also for a computer that is asleep",
      connection: { ...PLAN_REFUSAL, refusedAt: 20 },
      listing: {
        listedAt: 30,
        record: { endpoint: TUNNEL, remoteControlPaused: false },
        availability: "offline",
      },
      expected: "offline",
    },
    {
      name: "a newer listing without any mark ends an older refusal: billing is off, or the plan cannot be read",
      connection: { ...PLAN_REFUSAL, refusedAt: 20 },
      listing: { listedAt: 30, record: { endpoint: TUNNEL } },
      expected: "offline",
    },
    {
      name: "a newer listing that does not have the computer ends an older refusal",
      connection: { ...PLAN_REFUSAL, refusedAt: 20 },
      listing: { listedAt: 30 },
      expected: "offline",
    },
    {
      name: "a newer listing that still says paused keeps the pause",
      connection: { ...PLAN_REFUSAL, refusedAt: 20 },
      listing: { listedAt: 30, record: { endpoint: TUNNEL, remoteControlPaused: true } },
      expected: "remoteControlPaused",
    },
    {
      name: "a listing with no known time does not end a refusal",
      connection: { ...PLAN_REFUSAL, refusedAt: 20 },
      listing: { record: { endpoint: TUNNEL, remoteControlPaused: false } },
      expected: "remoteControlPaused",
    },
    {
      name: "off reads before a pause",
      connection: { ...PLAN_REFUSAL, refusedAt: 20 },
      listing: { listedAt: 10, record: { endpoint: MANUAL, remoteControlPaused: true } },
      expected: "remoteControlOff",
    },
    {
      name: "a computer with a route of its own is not the account's to pause",
      connection: { phase: "reconnecting", error: null },
      listing: { listedAt: 10, record: { endpoint: TUNNEL, remoteControlPaused: true } },
      relayOnly: false,
      expected: "reconnecting",
    },
    {
      name: "a computer with a route of its own is not turned off by the listing",
      connection: { phase: "connecting", error: null },
      listing: { listedAt: 10, record: { endpoint: MANUAL }, availability: "offline" },
      relayOnly: false,
      expected: "connecting",
    },
    {
      name: "billing off: no mark and no refusal change nothing",
      connection: { phase: "error", error: "Pairing credential expired" },
      listing: { listedAt: 10, record: { endpoint: TUNNEL }, availability: "online" },
      expected: "offline",
    },
  ])("$name", ({ connection, listing, relayOnly, expected }) => {
    expect(resolve({ connection, listing, relayOnly })).toBe(expected);
  });

  it("says a blocked connection may be tried again only after a newer listing without the mark", () => {
    const refusal = { failureCause: "remote_control_paused", refusedAt: 20 } as const;
    const marked = { endpoint: TUNNEL, remoteControlPaused: true };
    expect(isPauseLifted({ listedAt: 30, record: { endpoint: TUNNEL } }, refusal)).toBe(true);
    expect(isPauseLifted({ listedAt: 30 }, refusal)).toBe(true);
    expect(isPauseLifted({ listedAt: 30, record: marked }, refusal)).toBe(false);
    expect(isPauseLifted({ listedAt: 10, record: { endpoint: TUNNEL } }, refusal)).toBe(false);
    expect(isPauseLifted(NO_ENVIRONMENT_LISTING, refusal)).toBe(false);
    // Another refusal is not a pause to end.
    expect(
      isPauseLifted({ listedAt: 30, record: { endpoint: TUNNEL } }, { failureCause: "timeout" }),
    ).toBe(false);
  });

  it("reads the listing of one computer with the time of the loaded list", () => {
    const listed = makeDiscovered(EnvironmentId.make("env-listed"), "offline");
    const state = {
      environments: new Map([[listed.environment.environmentId, listed]]),
      listed: true,
      listedAt: 30,
    };
    expect(environmentListingOf(state, "env-listed")).toEqual({
      listedAt: 30,
      record: listed.environment,
      availability: "offline",
    });
    // A loaded list that does not have the computer still says something: it is not marked.
    expect(environmentListingOf(state, "env-gone")).toEqual({
      listedAt: 30,
      record: undefined,
      availability: undefined,
    });
    // While a list is being read again, nothing is known.
    expect(environmentListingOf({ environments: new Map(), listed: false }, "env-listed")).toBe(
      NO_ENVIRONMENT_LISTING,
    );
  });

  it("waits for this client to check its routes even if the relay reported offline", () => {
    expect(
      resolve({
        connection: { phase: "connecting", error: null },
        listing: { availability: "offline" },
        relayOnly: true,
      }),
    ).toBe("connecting");
    expect(
      resolve({
        connection: { phase: "connecting", error: null },
        listing: { availability: "offline" },
        relayOnly: false,
      }),
    ).toBe("connecting");
  });

  it("reports offline for terminal/disconnected phases and falls back to discovery when unloaded", () => {
    for (const phase of ["offline", "available", "error", "unsupported"] as const) {
      expect(resolve({ connection: { phase, error: null } })).toBe("offline");
    }
    expect(resolve({ connection: null, listing: { availability: "offline" } })).toBe("offline");
    expect(resolve({ connection: null, listing: { availability: "checking" } })).toBe("connecting");
    expect(resolve({ connection: null, listing: { availability: "online" } })).toBe("online");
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

    // The relay cannot decide whether a computer is reachable from this device;
    // direct LAN Server stays connecting while attempting its direct route. RC mini is refused
    // with tunnel_not_enabled and absent from the listing, so it reads remoteControlOff. The
    // listing marks Paused mini before its first connection is refused.
    const initial = registry.get(availabilityByIdAtom);
    expect([...initial.entries()]).toEqual([
      [macBook, "connecting"],
      [lanServer, "connecting"],
      [rcMini, "remoteControlOff"],
      [pausedMini, "remoteControlPaused"],
    ]);

    // The first retry updates only the affected computer.
    registry.set(
      presentationById.get(macBook)!,
      makePresentation(mbpEntry, {
        phase: "reconnecting",
        error: "Host tunnel is offline",
        traceId: null,
      }),
    );
    expect(registry.get(availabilityByIdAtom).get(macBook)).toBe("reconnecting");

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
        [macBook, "reconnecting"],
        [lanServer, "connecting"],
        [rcMini, "remoteControlOff"],
        [pausedMini, "remoteControlPaused"],
      ]),
    );

    // A direct failure alone does not mark the host offline.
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
        [macBook, "reconnecting"],
        [lanServer, "reconnecting"],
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
      [lanServer, "reconnecting"],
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
