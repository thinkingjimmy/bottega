/**
 * [INPUT]: Pure device setup screen, error extraction, project resolution, and prompt builders.
 * [OUTPUT]: Unit tests for Bottega's redesigned device setup logic.
 * [POS]: Unit test suite beside apps/web/src/bottega/device/deviceSetup.logic.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import { describe, expect, it } from "vite-plus/test";

import {
  buildDeviceSetupFixPrompt,
  extractDeviceSetupError,
  hasNoAvailableSimulators,
  resolveDeviceSetupProjectRef,
  resolveDeviceSetupScreen,
} from "./deviceSetup.logic";

const baseState = (overrides: Partial<DeviceServiceState> = {}): DeviceServiceState => ({
  hosts: [
    {
      id: "local",
      kind: "local",
      label: "This machine",
      hubInstalled: false,
      agentDeviceInstalled: false,
      platforms: [
        { platform: "ios", available: true },
        { platform: "android", available: false, reason: "Android SDK was not found." },
      ],
    },
  ],
  hostStatus: "disabled",
  hostStatuses: {},
  devices: [],
  sessions: [],
  onboardingCompleted: false,
  agentAccessEnabled: false,
  hubBasePath: "/api/device-hub",
  revision: 0,
  ...overrides,
});

describe("hasNoAvailableSimulators", () => {
  it("returns false when at least one platform is available", () => {
    expect(hasNoAvailableSimulators(baseState())).toBe(false);
  });

  it("returns true when all reported hosts have no available platforms", () => {
    const state = baseState({
      hosts: [
        {
          id: "local",
          kind: "local",
          label: "This machine",
          hubInstalled: false,
          agentDeviceInstalled: false,
          platforms: [
            { platform: "ios", available: false, reason: "Xcode was not found." },
            { platform: "android", available: false, reason: "Android SDK was not found." },
          ],
        },
      ],
    });
    expect(hasNoAvailableSimulators(state)).toBe(true);
  });

  it("returns false when a remote host has not reported platforms yet or before hosts load", () => {
    expect(hasNoAvailableSimulators(baseState({ hosts: [] }))).toBe(false);
    const state = baseState({
      hosts: [
        {
          id: "local",
          kind: "local",
          label: "This machine",
          hubInstalled: false,
          agentDeviceInstalled: false,
          platforms: [
            { platform: "ios", available: false },
            { platform: "android", available: false },
          ],
        },
        {
          id: "macmini",
          kind: "ssh",
          label: "Mac Mini",
          hubInstalled: false,
          agentDeviceInstalled: false,
          platforms: [],
        },
      ],
    });
    expect(hasNoAvailableSimulators(state)).toBe(false);
  });
});

describe("extractDeviceSetupError", () => {
  it("ignores stale host failures while disabled unless a command just failed", () => {
    const state = baseState({
      hostStatus: "disabled",
      hostStatusDetail: "old failure",
    });
    expect(
      extractDeviceSetupError(state, { commandError: null, requestedAgentAccess: true }),
    ).toBeNull();
    expect(
      extractDeviceSetupError(state, {
        commandError: "ETIMEDOUT registry.npmjs.org",
        requestedAgentAccess: true,
      }),
    ).toEqual({
      kind: "hub",
      detail: "ETIMEDOUT registry.npmjs.org",
    });
  });

  it("classifies local hub, agent tool, and remote host failures", () => {
    const localFailed = baseState({
      hostStatus: "failed",
      hostStatusDetail: "agent-device daemon exited with code 1",
    });
    expect(
      extractDeviceSetupError(localFailed, { commandError: null, requestedAgentAccess: true }),
    ).toEqual({
      kind: "agent",
      hostId: "local",
      hostLabel: "This machine",
      detail: "agent-device daemon exited with code 1",
    });

    const remoteFailed = baseState({
      hostStatus: "idle",
      hosts: [
        {
          id: "local",
          kind: "local",
          label: "This machine",
          hubInstalled: false,
          agentDeviceInstalled: false,
          platforms: [
            { platform: "ios", available: false },
            { platform: "android", available: false },
          ],
        },
        {
          id: "macmini",
          kind: "ssh",
          label: "Mac Mini",
          hubInstalled: false,
          agentDeviceInstalled: false,
          platforms: [{ platform: "ios", available: true }],
        },
      ],
      hostStatuses: {
        macmini: { status: "failed", detail: "ssh macmini.local timed out" },
      },
    });
    expect(
      extractDeviceSetupError(remoteFailed, { commandError: null, requestedAgentAccess: false }),
    ).toEqual({
      kind: "remote",
      hostId: "macmini",
      hostLabel: "Mac Mini",
      detail: "ssh macmini.local timed out",
    });
  });
});

describe("resolveDeviceSetupScreen", () => {
  it("prioritizes progress, then undismissed error, then no-tools, then choice", () => {
    const noToolsState = baseState({
      hosts: [
        {
          id: "local",
          kind: "local",
          label: "This machine",
          hubInstalled: false,
          agentDeviceInstalled: false,
          platforms: [
            { platform: "ios", available: false },
            { platform: "android", available: false },
          ],
        },
      ],
    });
    const error = { kind: "hub" as const, detail: "timeout" };

    expect(
      resolveDeviceSetupScreen({
        state: noToolsState,
        busy: true,
        pending: "enable",
        error,
        dismissedError: false,
      }),
    ).toBe("progress");

    expect(
      resolveDeviceSetupScreen({
        state: baseState(),
        busy: false,
        pending: null,
        error,
        dismissedError: false,
      }),
    ).toBe("error");

    expect(
      resolveDeviceSetupScreen({
        state: baseState(),
        busy: false,
        pending: null,
        error,
        dismissedError: true,
      }),
    ).toBe("choice");

    expect(
      resolveDeviceSetupScreen({
        state: noToolsState,
        busy: false,
        pending: "recheck",
        error: null,
        dismissedError: false,
      }),
    ).toBe("no-tools");
  });
});

describe("resolveDeviceSetupProjectRef & buildDeviceSetupFixPrompt", () => {
  it("prefers a project on the target environment before falling back", () => {
    const localEnv = EnvironmentId.make("local");
    const remoteEnv = EnvironmentId.make("remote");
    const localProject = ProjectId.make("p-local");
    const remoteProject = ProjectId.make("p-remote");

    expect(
      resolveDeviceSetupProjectRef({
        environmentId: remoteEnv,
        activeThreadProject: { environmentId: localEnv, projectId: localProject },
        activeDraftProject: null,
        defaultProjectRef: { environmentId: localEnv, projectId: localProject },
        projects: [
          { id: localProject, environmentId: localEnv },
          { id: remoteProject, environmentId: remoteEnv },
        ],
      }),
    ).toEqual({ environmentId: remoteEnv, projectId: remoteProject });
  });

  it("appends technical details cleanly when present", () => {
    expect(buildDeviceSetupFixPrompt({ promptLead: "Fix this.", detail: null })).toBe("Fix this.");
    expect(buildDeviceSetupFixPrompt({ promptLead: "Fix this.", detail: "  ETIMEDOUT  " })).toBe(
      "Fix this.\n\nETIMEDOUT",
    );
  });
});
