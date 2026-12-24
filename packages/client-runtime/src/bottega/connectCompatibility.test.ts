/**
 * [INPUT]: Synthetic saved catalog entries, connection presentations, and relay-discovered descriptors.
 * [OUTPUT]: Unit tests for Connect compatibility classification and independent direct/SSH route preservation.
 * [POS]: Regression suite for connectCompatibility.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  ORCHESTRATION_PROTOCOL_VERSION,
  type ExecutionEnvironmentDescriptor,
} from "@t3tools/contracts/environment";
import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { BearerConnectionProfile } from "../connection/catalog.ts";
import {
  BearerConnectionTarget,
  RelayConnectionTarget,
  SshConnectionTarget,
} from "../connection/model.ts";
import {
  isRelayOnlyConnection,
  resolveEnvironmentIncompatibility,
  resolveProtocolIncompatibility,
} from "./connectCompatibility.ts";

const envId = EnvironmentId.make("env-studio");

function makeDescriptor(protocolVersion: number): ExecutionEnvironmentDescriptor {
  return {
    environmentId: envId,
    label: "Studio Mac",
    platform: { os: "darwin", arch: "arm64", machine: "desktop" },
    serverVersion: "0.1.4",
    orchestrationProtocolVersion: protocolVersion,
    capabilities: { repositoryIdentity: true },
  };
}

const relayTarget = new RelayConnectionTarget({ environmentId: envId, label: "Studio Mac" });
const directTarget = new BearerConnectionTarget({
  environmentId: envId,
  connectionId: "bearer:studio",
  label: "Studio Mac",
});
const directProfile = new BearerConnectionProfile({
  connectionId: directTarget.connectionId,
  environmentId: envId,
  label: "Studio Mac",
  httpBaseUrl: "https://studio.local/",
  wsBaseUrl: "wss://studio.local/",
});
const relayLearnedTarget = new BearerConnectionTarget({
  environmentId: envId,
  connectionId: "learned:studio",
  label: "Studio Mac",
});
const relayLearnedProfile = new BearerConnectionProfile({
  connectionId: relayLearnedTarget.connectionId,
  environmentId: envId,
  label: "Studio Mac",
  httpBaseUrl: "http://192.168.1.5:3773/",
  wsBaseUrl: "ws://192.168.1.5:3773/",
  learned: true,
  authorization: "t3-connect",
});
const sshTarget = new SshConnectionTarget({
  environmentId: envId,
  connectionId: "ssh:studio",
  label: "Studio Mac",
});

describe("resolveProtocolIncompatibility", () => {
  it("distinguishes compatible, outdated host, and outdated client protocols", () => {
    expect(resolveProtocolIncompatibility(undefined)).toBeNull();
    expect(
      resolveProtocolIncompatibility(makeDescriptor(ORCHESTRATION_PROTOCOL_VERSION)),
    ).toBeNull();
    expect(resolveProtocolIncompatibility(makeDescriptor(ORCHESTRATION_PROTOCOL_VERSION - 1))).toBe(
      "host-outdated",
    );
    expect(resolveProtocolIncompatibility(makeDescriptor(ORCHESTRATION_PROTOCOL_VERSION + 1))).toBe(
      "client-outdated",
    );
  });
});

describe("isRelayOnlyConnection", () => {
  it("matches watchDiscoveredCompatibility for relay-only, learned, and independent direct/SSH routes", () => {
    expect(
      isRelayOnlyConnection({
        target: relayTarget,
        profile: Option.none(),
        enabled: true,
      }),
    ).toBe(true);
    expect(
      isRelayOnlyConnection({
        target: relayTarget,
        profile: Option.none(),
        alternateRoutes: [
          { target: relayLearnedTarget, profile: Option.some(relayLearnedProfile) },
        ],
        enabled: true,
      }),
    ).toBe(true);
    expect(
      isRelayOnlyConnection({
        target: directTarget,
        profile: Option.some(directProfile),
        enabled: true,
      }),
    ).toBe(false);
    expect(
      isRelayOnlyConnection({
        target: sshTarget,
        profile: Option.none(),
        enabled: true,
      }),
    ).toBe(false);
    expect(
      isRelayOnlyConnection({
        target: directTarget,
        profile: Option.some(directProfile),
        alternateRoutes: [{ target: relayTarget, profile: Option.none() }],
        enabled: true,
      }),
    ).toBe(false);
  });
});

describe("resolveEnvironmentIncompatibility", () => {
  const olderRelayDescriptor = makeDescriptor(ORCHESTRATION_PROTOCOL_VERSION - 1);
  const newerRelayDescriptor = makeDescriptor(ORCHESTRATION_PROTOCOL_VERSION + 1);

  it("preserves compatibility for independently saved direct or SSH routes sharing an ID with an older relay host", () => {
    for (const entry of [
      { target: directTarget, profile: Option.some(directProfile), enabled: true },
      { target: sshTarget, profile: Option.none(), enabled: true },
      {
        target: directTarget,
        profile: Option.some(directProfile),
        alternateRoutes: [{ target: relayTarget, profile: Option.none() }],
        enabled: true,
      },
    ]) {
      expect(
        resolveEnvironmentIncompatibility({
          environment: {
            entry,
            connection: { phase: "connected", error: null, traceId: null },
            serverConfig: null,
          },
          discoveredDescriptor: olderRelayDescriptor,
        }),
      ).toBeNull();
      expect(
        resolveEnvironmentIncompatibility({
          environment: {
            entry,
            connection: { phase: "reconnecting", error: "Offline", traceId: null },
            serverConfig: null,
          },
          discoveredDescriptor: olderRelayDescriptor,
        }),
      ).toBeNull();
    }
  });

  it("keeps a live connected relay-only connection compatible even if discovery holds a stale descriptor", () => {
    expect(
      resolveEnvironmentIncompatibility({
        environment: {
          entry: { target: relayTarget, profile: Option.none(), enabled: true },
          connection: { phase: "connected", error: null, traceId: null },
          serverConfig: null,
        },
        discoveredDescriptor: olderRelayDescriptor,
      }),
    ).toBeNull();
  });

  it("classifies relay-only and unsaved incompatible hosts with accurate rejection direction", () => {
    expect(
      resolveEnvironmentIncompatibility({
        environment: null,
        discoveredDescriptor: olderRelayDescriptor,
      }),
    ).toBe("host-outdated");
    expect(
      resolveEnvironmentIncompatibility({
        environment: null,
        discoveredDescriptor: newerRelayDescriptor,
      }),
    ).toBe("client-outdated");
    expect(
      resolveEnvironmentIncompatibility({
        environment: {
          entry: { target: relayTarget, profile: Option.none(), enabled: true },
          connection: {
            phase: "unsupported",
            error: "This client is not supported by this server.",
            traceId: null,
          },
          serverConfig: null,
        },
        discoveredDescriptor: newerRelayDescriptor,
      }),
    ).toBe("client-outdated");
  });

  it("returns generic incompatible rather than host-outdated when an independent route is rejected without a descriptor", () => {
    expect(
      resolveEnvironmentIncompatibility({
        environment: {
          entry: { target: directTarget, profile: Option.some(directProfile), enabled: true },
          connection: {
            phase: "unsupported",
            error: "This client is not supported by this server.",
            traceId: null,
          },
          serverConfig: null,
        },
        discoveredDescriptor: olderRelayDescriptor,
      }),
    ).toBe("incompatible");
  });
});
