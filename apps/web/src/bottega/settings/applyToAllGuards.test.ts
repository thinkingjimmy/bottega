/**
 * [INPUT]: Pure fixtures for settings keys, managed policy ceilings, inheritance resolutions, and duplicate-label environments.
 * [OUTPUT]: Zero-mock unit tests for Apply to all eligibility guards and skipped-environment labels.
 * [POS]: Covers Bottega's Apply to all safety checks in applyToAllGuards.ts.
 * [PROTOCOL]: Update this header when making changes.
 */
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ManagedPolicySummary } from "@t3tools/contracts/managedPolicy";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import {
  canApplyLayerGroupToAll,
  canApplySettingKeysToAll,
  formatSkippedModelEnvironments,
} from "./applyToAllGuards";

const laptopId = EnvironmentId.make("laptop");
const serverId = EnvironmentId.make("server");
const projectId = ProjectId.make("project");

describe("canApplySettingKeysToAll", () => {
  it("excludes rows backed by dedicated setup or action commands", () => {
    expect(canApplySettingKeysToAll(["defaultProjectScripts"], false)).toBe(false);
    expect(canApplySettingKeysToAll(["defaultProjectScripts"], true)).toBe(false);
    expect(canApplySettingKeysToAll(["enableDeviceSupport"], false)).toBe(false);
    expect(canApplySettingKeysToAll(["enableAgentDeviceAccess"], false)).toBe(false);
    expect(canApplySettingKeysToAll(["enableAgentDeviceAccess"], true)).toBe(true);
    expect(canApplySettingKeysToAll(["defaultAutoPull"], false)).toBe(true);
  });
});

describe("canApplyLayerGroupToAll", () => {
  it("hides Apply to all when every target shares the same project override even if environment tiers differ", () => {
    const projectTarget = {
      projectId,
      settings: { ...DEFAULT_SERVER_SETTINGS, defaultAutoPull: true },
    };
    const identicalOverride = { winner: "project" as const, settings: [true] };
    expect(
      canApplyLayerGroupToAll({
        key: "defaultAutoPull",
        target: projectTarget,
        targets: [projectTarget, projectTarget],
        firstEffective: identicalOverride,
        allEffective: [identicalOverride, { winner: "project", settings: [true] }],
        environments: [{ serverConfig: {} }, { serverConfig: {} }],
      }),
    ).toBe(false);
    expect(
      canApplyLayerGroupToAll({
        key: "defaultAutoPull",
        target: projectTarget,
        targets: [projectTarget, projectTarget],
        firstEffective: identicalOverride,
        allEffective: [identicalOverride, { winner: "environment", settings: [true] }],
        environments: [{ serverConfig: {} }, { serverConfig: {} }],
      }),
    ).toBe(true);
  });

  it("blocks defaultRuntimeMode values above any connected environment's managed policy ceiling", () => {
    const policy: ManagedPolicySummary = {
      organization: "Acme Corp",
      lockedSettings: [],
      limits: { maxRuntimeMode: "approval-required" },
    };
    const fullAccessTarget = {
      projectId: null,
      settings: { ...DEFAULT_SERVER_SETTINGS, defaultRuntimeMode: "full-access" as const },
    };
    const supervisedTarget = {
      projectId: null,
      settings: { ...DEFAULT_SERVER_SETTINGS, defaultRuntimeMode: "approval-required" as const },
    };
    expect(
      canApplyLayerGroupToAll({
        key: "defaultRuntimeMode",
        target: fullAccessTarget,
        targets: [fullAccessTarget, supervisedTarget],
        firstEffective: { winner: "environment", settings: ["full-access"] },
        allEffective: [
          { winner: "environment", settings: ["full-access"] },
          { winner: "environment", settings: ["approval-required"] },
        ],
        environments: [{ serverConfig: {} }, { serverConfig: { managedPolicy: policy } }],
      }),
    ).toBe(false);
    expect(
      canApplyLayerGroupToAll({
        key: "defaultRuntimeMode",
        target: supervisedTarget,
        targets: [supervisedTarget, fullAccessTarget],
        firstEffective: { winner: "environment", settings: ["approval-required"] },
        allEffective: [
          { winner: "environment", settings: ["approval-required"] },
          { winner: "built-in", settings: ["full-access"] },
        ],
        environments: [{ serverConfig: {} }, { serverConfig: { managedPolicy: policy } }],
      }),
    ).toBe(true);
  });

  it("blocks idleCompaction off when any selected environment predates compaction modes", () => {
    const { idleCompaction: _legacyMode, ...legacyBase } = DEFAULT_SERVER_SETTINGS;
    const legacyTarget = {
      projectId: null,
      settings: { ...legacyBase, compactIdleThreads: false },
    };
    const offTarget = {
      projectId: null,
      settings: { ...DEFAULT_SERVER_SETTINGS, idleCompaction: "off" as const },
    };
    const onReturnTarget = {
      projectId: null,
      settings: { ...DEFAULT_SERVER_SETTINGS, idleCompaction: "onReturn" as const },
    };
    const beforeCacheExpiresTarget = {
      projectId: null,
      settings: {
        ...DEFAULT_SERVER_SETTINGS,
        idleCompaction: "beforeCacheExpires" as const,
        compactIdleThreads: true,
      },
    };
    expect(
      canApplyLayerGroupToAll({
        key: "idleCompaction",
        target: offTarget,
        targets: [offTarget, legacyTarget],
        firstEffective: { winner: "environment", settings: ["off", "off"] },
        allEffective: [
          { winner: "environment", settings: ["off", "off"] },
          { winner: "built-in", settings: ["onReturn", "onReturn"] },
        ],
        environments: [{ serverConfig: {} }, { serverConfig: {} }],
      }),
    ).toBe(false);
    expect(
      canApplyLayerGroupToAll({
        key: "idleCompaction",
        target: offTarget,
        targets: [offTarget, onReturnTarget],
        firstEffective: { winner: "environment", settings: ["off", "off"] },
        allEffective: [
          { winner: "environment", settings: ["off", "off"] },
          { winner: "built-in", settings: ["onReturn", "onReturn"] },
        ],
        environments: [{ serverConfig: {} }, { serverConfig: {} }],
      }),
    ).toBe(true);
    expect(
      canApplyLayerGroupToAll({
        key: "idleCompaction",
        target: beforeCacheExpiresTarget,
        targets: [beforeCacheExpiresTarget, legacyTarget],
        firstEffective: {
          winner: "environment",
          settings: ["beforeCacheExpires", "beforeCacheExpires"],
        },
        allEffective: [
          { winner: "environment", settings: ["beforeCacheExpires", "beforeCacheExpires"] },
          { winner: "built-in", settings: ["onReturn", "onReturn"] },
        ],
        environments: [{ serverConfig: {} }, { serverConfig: {} }],
      }),
    ).toBe(true);
  });
});

describe("formatSkippedModelEnvironments", () => {
  it("deduplicates by environmentId and disambiguates machines that share a display name", () => {
    const environments = [
      { environmentId: laptopId, label: "MacBook Pro", displayUrl: "https://10.0.0.1:7000" },
      { environmentId: serverId, label: "MacBook Pro", displayUrl: "https://10.0.0.2:7000" },
    ];
    expect(
      formatSkippedModelEnvironments(
        [
          { environmentId: laptopId, label: "MacBook Pro" },
          { environmentId: laptopId, label: "MacBook Pro" },
          { environmentId: serverId, label: "MacBook Pro" },
        ],
        environments,
      ),
    ).toBe("MacBook Pro · 10.0.0.1:7000, MacBook Pro · 10.0.0.2:7000");
  });
});
