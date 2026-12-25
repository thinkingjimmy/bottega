/**
 * [INPUT]: Synthetic multi-instance mobile server configs and composer draft selections.
 * [OUTPUT]: Zero-mock unit tests for strict single-instance filtering and safe draft release selection.
 * [POS]: Pure unit verification for Mobile scheduled-task bound model sync logic.
 * [PROTOCOL]: Update this header when making changes.
 */

import { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerConfig } from "@t3tools/contracts/server";
import { describe, expect, it } from "vite-plus/test";

import {
  buildScheduledTaskMobilePickerModels,
  selectReleasableMobileBoundModelDraft,
} from "./ScheduledTaskBoundModelSync.logic";

const projectId = ProjectId.make("proj:mobile");
const codexPrimary = ProviderInstanceId.make("codex");
const codexSibling = ProviderInstanceId.make("codex-work");
const claudeId = ProviderInstanceId.make("claudeAgent");

const multiInstanceConfig = {
  environment: {
    platform: { machine: "laptop" },
    capabilities: { scheduledTaskBoundModelSync: true },
  },
  providers: [
    {
      instanceId: codexPrimary,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-10-22T00:00:00.000Z",
      continuation: { groupKey: "codex:shared" },
      models: [{ slug: "gpt-5.4", name: "GPT-5.4", isCustom: false, capabilities: null }],
      skills: [],
      slashCommands: [],
    },
    {
      instanceId: codexSibling,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-10-22T00:00:00.000Z",
      continuation: { groupKey: "codex:shared" },
      models: [{ slug: "gpt-5.5", name: "GPT-5.5", isCustom: false, capabilities: null }],
      skills: [],
      slashCommands: [],
    },
  ],
} as unknown as ServerConfig;

describe("ScheduledTaskBoundModelSync.logic", () => {
  it("excludes sibling instances in the same continuation group when locked to a bound instance", () => {
    const lockedModels = buildScheduledTaskMobilePickerModels({
      workspaceConfig: multiInstanceConfig,
      selectedModel: { instanceId: codexPrimary, model: "gpt-5.4" },
      lockedProviderInstanceId: codexPrimary,
      projectId,
    });
    expect(lockedModels.map((model) => model.selection.instanceId)).toEqual([codexPrimary]);

    const unlockedModels = buildScheduledTaskMobilePickerModels({
      workspaceConfig: multiInstanceConfig,
      selectedModel: { instanceId: codexPrimary, model: "gpt-5.4" },
      lockedProviderInstanceId: undefined,
      projectId,
    });
    expect(unlockedModels.map((model) => model.selection.instanceId)).toEqual([
      codexPrimary,
      codexSibling,
    ]);
  });

  it("releases only composer drafts matching the synced selection and preserves unrelated provider picks", () => {
    const synced: ModelSelection = {
      instanceId: codexPrimary,
      model: "gpt-5.5",
      options: [{ id: "fastMode", value: false }],
    };
    const unrelated: ModelSelection = {
      instanceId: claudeId,
      model: "claude-sonnet-4-6",
    };
    const matching: ModelSelection = {
      instanceId: codexPrimary,
      model: "gpt-5.5",
    };

    expect(selectReleasableMobileBoundModelDraft(unrelated, synced)).toBeNull();
    expect(selectReleasableMobileBoundModelDraft(matching, synced)).toBe(matching);
  });
});
