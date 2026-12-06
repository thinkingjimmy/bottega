/**
 * [INPUT]: Synthetic saved mobile environments, relay discovery maps, and remembered disconnect IDs.
 * [OUTPUT]: Unit tests for mobile Connect deduplication, sorting, display naming, and PRD §8.6 copy rules.
 * [POS]: Covers pure mobile Connect domain logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { Discovery } from "@t3tools/client-runtime/relay";
import {
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  ORCHESTRATION_PROTOCOL_VERSION,
} from "@t3tools/contracts";
import { findForbiddenConnectTerms } from "@t3tools/shared/bottega/connect";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import type { EnvironmentPresentation } from "../../../state/environments";
import {
  buildMobileComputerList,
  onlineComputerNames,
  resolveMobileDiscoveryNotice,
} from "./mobileConnect.logic";

function makeEnvironment(input: {
  readonly id: string;
  readonly label: string;
  readonly displayName?: string | null;
  readonly icon?: "laptop" | "desktop" | "server" | "cloud" | null;
  readonly connected?: boolean;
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
      phase: input.connected === false ? "disconnected" : "connected",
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
  readonly online: boolean;
  readonly os?: string;
}): Discovery.RelayDiscoveredEnvironment {
  const environmentId = EnvironmentId.make(input.id);
  return {
    environment: {
      environmentId,
      label: input.label,
    },
    availability: input.online ? "online" : "offline",
    status: Option.some({
      descriptor: {
        environmentId,
        label: input.label,
        platform: { os: input.os ?? "linux", arch: "x64" },
        serverVersion: "0.1.4",
        orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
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
      disconnectedEnvironmentIds: [miniId],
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

  it("enforces PRD §8.6 copy rules across mobile Connect strings", () => {
    const strings = [
      "Connect",
      "Sign in to Bottega",
      "Use your computers from this phone",
      "My computers",
      "iPhone (This device)",
      "Online · Ready",
      "Disconnected",
      "Offline",
      "Use it from this phone",
      "Connect directly. Turn off to hide from each other.",
      "Rename and icon",
      "Sign it out of my account",
      "More settings",
      "Notify this phone when an agent finishes",
      "Show agent progress on the Lock Screen",
      "Share code hosting logins across my computers",
      "Next step: sign in on your computer",
      "Want to add another computer? Open Bottega on it and sign in to the same account. It appears here automatically.",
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
