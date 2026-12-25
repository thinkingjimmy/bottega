/**
 * [INPUT]: Mobile server config, model selection, locked provider instance, project ID, and composer draft selection.
 * [OUTPUT]: Pure strict-instance model filtering and releasable draft checks for Mobile bound scheduled tasks.
 * [POS]: Pure logic layer for ScheduledTaskBoundModelSync tested with zero mocks.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerConfig as T3ServerConfig } from "@t3tools/contracts/server";
import { draftModelPickMatchesThread } from "@t3tools/shared/model";

import { buildModelOptions, type ModelOption } from "../../../lib/modelOptions";

/**
 * Builds model options for the scheduled-task picker and enforces strict single-instance locking
 * (excluding sibling instances in the same continuation group) to match Web and server preflight.
 */
export function buildScheduledTaskMobilePickerModels(input: {
  readonly workspaceConfig: T3ServerConfig | null | undefined;
  readonly selectedModel: ModelSelection | null;
  readonly lockedProviderInstanceId: ProviderInstanceId | undefined;
  readonly projectId: ProjectId | null;
}): ReadonlyArray<ModelOption> {
  const built = buildModelOptions(
    input.workspaceConfig,
    input.selectedModel,
    input.lockedProviderInstanceId,
    input.projectId,
  );
  return input.lockedProviderInstanceId !== undefined
    ? built.filter((option) => option.selection.instanceId === input.lockedProviderInstanceId)
    : built;
}

/**
 * Returns the pending composer draft selection only when it matches what Settings is syncing, so
 * unrelated unsent cross-provider picks are preserved.
 */
export function selectReleasableMobileBoundModelDraft(
  pendingSelection: ModelSelection | undefined,
  syncedSelection: ModelSelection,
): ModelSelection | null {
  if (!pendingSelection || !draftModelPickMatchesThread(pendingSelection, syncedSelection)) {
    return null;
  }
  return pendingSelection;
}
