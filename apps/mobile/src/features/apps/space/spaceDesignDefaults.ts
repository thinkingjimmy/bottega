/**
 * [INPUT]: Newly created Mobile Space Design/Slides artifact IDs, selected or inherited Design Systems, and adopted thread targets.
 * [OUTPUT]: In-memory pending Design/Slides option cache and first-conversation composer draft seeding for Mobile Ask agent flows.
 * [POS]: Bridges Mobile SpaceCreateArtifactSheet selections into the first Ask agent thread draft, mirroring Web's spaceDesignDefaults.ts.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { OpenArtifactId, type BottegaDesignOptions } from "@t3tools/contracts/bottega";

import { scopedThreadKey } from "../../../lib/scopedEntities";
import { getComposerDraftSnapshot } from "../../../state/use-composer-drafts";
import { insertAppSkill } from "../composerSkills";
import { normalizeDesignOptionsForSkill } from "../composer/designSkill.logic";

const MAX_PENDING_ENTRIES = 200;
const memoryStore = new Map<string, BottegaDesignOptions>();

function artifactKey(environmentId: EnvironmentId, artifactId: string): string {
  return `${environmentId}:${artifactId}`;
}

export function resolveEffectiveMobileCreateDesignOptions(input: {
  readonly artifactType: "design" | "slides";
  readonly artifactId: string;
  readonly submittedDesignSystemId: string | null | undefined;
  readonly folderDefaultDesignSystemId: string | null;
}): BottegaDesignOptions {
  const effectiveDesignSystemId =
    typeof input.submittedDesignSystemId === "string"
      ? input.submittedDesignSystemId
      : input.submittedDesignSystemId === null
        ? null
        : input.folderDefaultDesignSystemId;
  const artifactId = OpenArtifactId.make(input.artifactId);
  return {
    ...(effectiveDesignSystemId !== null
      ? { designSystemId: OpenArtifactId.make(effectiveDesignSystemId) }
      : {}),
    artifactId,
  };
}

export function savePendingSpaceDesignOptions(
  environmentId: EnvironmentId,
  artifactId: string,
  options: BottegaDesignOptions | null,
): void {
  const key = artifactKey(environmentId, artifactId);
  if (!options) {
    memoryStore.delete(key);
    return;
  }
  if (!memoryStore.has(key) && memoryStore.size >= MAX_PENDING_ENTRIES) {
    const oldest = memoryStore.keys().next().value;
    if (oldest !== undefined) memoryStore.delete(oldest);
  }
  memoryStore.set(key, { ...options });
}

export function consumePendingSpaceDesignOptions(
  environmentId: EnvironmentId,
  artifactId: string,
): BottegaDesignOptions | null {
  const key = artifactKey(environmentId, artifactId);
  const existing = memoryStore.get(key) ?? null;
  memoryStore.delete(key);
  return existing;
}

export function seedSpaceArtifactDesignDraft(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly artifactType: "design" | "slides";
  readonly designOptions: BottegaDesignOptions;
  readonly chipLabel: string;
}): boolean {
  const draftKey = scopedThreadKey(input.environmentId, input.threadId);
  const existing = getComposerDraftSnapshot(draftKey);
  if (
    existing.text.trim().length > 0 ||
    existing.attachments.length > 0 ||
    (existing.context?.records.length ?? 0) > 0
  ) {
    return false;
  }
  const skillId =
    input.artifactType === "slides"
      ? ("open-artifact-create-slides" as const)
      : ("design-options" as const);
  const normalized = normalizeDesignOptionsForSkill(skillId, input.designOptions);
  if (!normalized) return false;
  insertAppSkill(draftKey, skillId, input.chipLabel, {
    designOptions: normalized,
    selection: { start: 0, end: 0 },
  });
  return true;
}
