/**
 * [INPUT]: Built-in skill IDs, translated labels, composer references, Design option overrides, and saved skill records.
 * [OUTPUT]: Skill definitions, project-bound App edit records, and Design skill draft/stash/clipboard helpers.
 * [POS]: Keeps the plus menu, draft projection, stash, queued edit, and clipboard on the same Bottega skill catalog.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { AppCreate, type BottegaDesignOptions } from "@t3tools/contracts/bottega";
import {
  BOTTEGA_COMPOSER_SKILLS,
  isBottegaSkillForProject,
  openArtifactCreationKey,
  openArtifactTypeForComposerSkill,
  type BottegaAppEditTarget,
  type BottegaSkillContextRecord,
  type ComposerContextRecord,
} from "@t3tools/contracts/composerContext";
import type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
import { serializeBottegaDesignOptions } from "@t3tools/shared/bottega/designOptions";
import { isComposerSkillVisible } from "@t3tools/shared/bottegaFeatures";
import {
  appIdFromComposerAppEditContextId,
  bottegaComposerSkillLabels,
  collectComposerContextReferences,
  composerAppEditContextId,
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import * as Schema from "effect/Schema";

const composerSkills = BOTTEGA_COMPOSER_SKILLS.map((skillId) => {
  const type = openArtifactTypeForComposerSkill(skillId);
  return {
    skillId,
    contextId: toKindScopedComposerContextId("bottega-skill", skillId),
    label: bottegaComposerSkillLabels[skillId],
    artifactType: type,
    actionId: type === undefined ? skillId : openArtifactCreationKey(type),
  };
});
export const visibleComposerSkills = composerSkills.filter(({ skillId }) =>
  isComposerSkillVisible(skillId),
);
const appPrefix = toKindScopedComposerContextId("bottega-skill", "create-app");
export const DESIGN_SKILL_CONTEXT_ID = toKindScopedComposerContextId(
  "bottega-skill",
  "design-options",
);
const DESIGN_SKILL_REFERENCE_MARKER = `](t3-context://v1/bottega-skill/${DESIGN_SKILL_CONTEXT_ID})`;
const validTarget = Schema.is(AppCreate.fields.id);

export function hasDesignSkillChipInPrompt(prompt: string): boolean {
  return prompt.includes(DESIGN_SKILL_REFERENCE_MARKER);
}

function isDesignOptionsSkillId(
  skillId: BottegaSkillContextRecord["skillId"],
): skillId is "design-options" | "open-artifact-create-slides" {
  return skillId === "design-options" || skillId === "open-artifact-create-slides";
}

function designOptionsForSkill(
  skillId: "design-options" | "open-artifact-create-slides",
  serialized: BottegaDesignOptions | undefined,
): BottegaDesignOptions | undefined {
  if (!serialized) return undefined;
  if (skillId === "design-options") return serialized;
  return serializeBottegaDesignOptions({
    ...(serialized.artifactId !== undefined ? { artifactId: serialized.artifactId } : {}),
    ...(serialized.designSystemId !== undefined
      ? { designSystemId: serialized.designSystemId }
      : {}),
  });
}

export function extractDesignOptionsFromRecords(
  records: ReadonlyArray<ComposerContextRecord> | undefined,
): BottegaDesignOptions | null {
  const match = records?.find(
    (record): record is BottegaSkillContextRecord =>
      record.kind === "bottega-skill" &&
      "skillId" in record &&
      isDesignOptionsSkillId(record.skillId) &&
      record.designOptions !== undefined,
  );
  return match?.designOptions ?? null;
}

function stripScopedIdsFromDesignOptions(
  options: BottegaDesignOptions | null | undefined,
  preserve: {
    readonly artifactId: boolean;
    readonly designSystemId: boolean;
  },
): BottegaDesignOptions | null {
  if (!options) return null;
  const { artifactId, designSystemId, ...rest } = options;
  return (
    serializeBottegaDesignOptions({
      ...rest,
      ...(preserve.artifactId && artifactId !== undefined ? { artifactId } : {}),
      ...(preserve.designSystemId && designSystemId !== undefined ? { designSystemId } : {}),
    }) ?? null
  );
}

function resolveRestoredDesignOptions(input: {
  readonly incomingHasDesignChip: boolean;
  readonly incomingOptions: BottegaDesignOptions | null | undefined;
  readonly currentPrompt: string;
  readonly currentOptions: BottegaDesignOptions | null | undefined;
  readonly preserveArtifactId: boolean;
  readonly preserveDesignSystemId: boolean;
}): {
  readonly shouldUpdate: boolean;
  readonly nextOptions: BottegaDesignOptions | null;
} {
  if (!input.incomingHasDesignChip) {
    return { shouldUpdate: false, nextOptions: null };
  }
  const destinationHasLiveChip = hasDesignSkillChipInPrompt(input.currentPrompt);
  if (destinationHasLiveChip && input.currentOptions) {
    return { shouldUpdate: false, nextOptions: null };
  }
  const nextOptions = stripScopedIdsFromDesignOptions(input.incomingOptions, {
    artifactId: input.preserveArtifactId,
    designSystemId: input.preserveDesignSystemId,
  });
  if (destinationHasLiveChip && nextOptions === null) {
    return { shouldUpdate: false, nextOptions: null };
  }
  return { shouldUpdate: true, nextOptions };
}

export function applyRestoredDesignOptions<TTarget extends string | ScopedThreadRef>(input: {
  readonly target: TTarget;
  readonly incomingHasDesignChip: boolean;
  readonly incomingOptions: BottegaDesignOptions | null | undefined;
  readonly currentPrompt: string;
  readonly currentOptions: BottegaDesignOptions | null | undefined;
  readonly sourceEnvironmentId?: EnvironmentId | null;
  readonly sourceThreadId?: ThreadId | undefined;
  readonly setDesignOptions: (target: TTarget, options: BottegaDesignOptions | null) => void;
}): void {
  const preserveDesignSystemId =
    typeof input.target !== "string" &&
    input.sourceEnvironmentId !== undefined &&
    input.sourceEnvironmentId !== null &&
    input.sourceEnvironmentId === input.target.environmentId;
  const preserveArtifactId =
    preserveDesignSystemId &&
    input.sourceThreadId !== undefined &&
    input.sourceThreadId === input.target.threadId;
  const result = resolveRestoredDesignOptions({
    incomingHasDesignChip: input.incomingHasDesignChip,
    incomingOptions: input.incomingOptions,
    currentPrompt: input.currentPrompt,
    currentOptions: input.currentOptions,
    preserveArtifactId,
    preserveDesignSystemId,
  });
  if (result.shouldUpdate) {
    input.setDesignOptions(input.target, result.nextOptions);
  }
}

export function designSkillClipboardRecord(input: {
  readonly wanted: ReadonlySet<string>;
  readonly designOptions: BottegaDesignOptions | null | undefined;
  readonly label: string;
}): BottegaSkillContextRecord | null {
  if (!input.wanted.has(DESIGN_SKILL_CONTEXT_ID)) return null;
  const serialized = serializeBottegaDesignOptions(input.designOptions);
  return {
    version: 1,
    kind: "bottega-skill",
    contextId: DESIGN_SKILL_CONTEXT_ID,
    label: input.label,
    skillId: "design-options",
    ...(serialized !== undefined ? { designOptions: serialized } : {}),
  };
}

export function designSkillStashRecords(
  prompt: string,
  designOptions: BottegaDesignOptions | null | undefined,
): BottegaSkillContextRecord[] {
  const stripped = stripScopedIdsFromDesignOptions(designOptions, {
    artifactId: false,
    designSystemId: false,
  });
  if (!stripped || !hasDesignSkillChipInPrompt(prompt)) return [];
  return composerSkillRecords(prompt, undefined, [], stripped);
}

export function appSkillPrompt(label: string, target?: BottegaAppEditTarget, text?: string) {
  const contextId = target ? composerAppEditContextId(target) : appPrefix;
  return (
    formatComposerContextReference({ kind: "bottega-skill", contextId, label }) + " " + (text ?? "")
  );
}

export function composerSkillByReference(kind: string, contextId: string) {
  if (kind !== "bottega-skill") return;
  const skill = composerSkills.find((skill) => skill.contextId === contextId);
  if (skill) return { ...skill, appId: undefined };
  const appId = appIdFromComposerAppEditContextId(contextId);
  if (!validTarget(appId)) return;
  return {
    skillId: "create-app" as const,
    label: bottegaComposerSkillLabels["create-app"],
    artifactType: undefined,
    appId,
  };
}

export function composerSkillRecords(
  text: string,
  project?: ScopedProjectRef,
  originalRecords: ReadonlyArray<ComposerContextRecord> = [],
  designOptions?: BottegaDesignOptions | null | undefined,
): BottegaSkillContextRecord[] {
  if (!text.includes("](t3-context://v1/bottega-skill/")) return [];
  const originals = new Map(
    originalRecords.flatMap((record) =>
      record.kind === "bottega-skill" && "skillId" in record
        ? [[record.contextId, record] as const]
        : [],
    ),
  );
  const records = new Map<string, BottegaSkillContextRecord>();
  const hasExplicitDesignOptions = designOptions !== undefined;
  const serializedDesignOptions = hasExplicitDesignOptions
    ? serializeBottegaDesignOptions(designOptions)
    : undefined;
  for (const reference of collectComposerContextReferences(text)) {
    if (reference.kind !== "bottega-skill") continue;
    const original = originals.get(reference.contextId);
    if (original !== undefined) {
      if (isBottegaSkillForProject(original, project)) {
        if (isDesignOptionsSkillId(original.skillId) && hasExplicitDesignOptions) {
          const { designOptions: _previousDesignOptions, ...rest } = original;
          const recordDesignOptions = designOptionsForSkill(
            original.skillId,
            serializedDesignOptions,
          );
          records.set(original.contextId, {
            ...rest,
            ...(recordDesignOptions !== undefined ? { designOptions: recordDesignOptions } : {}),
          });
        } else {
          records.set(original.contextId, original);
        }
      }
      continue;
    }
    const skill = composerSkillByReference(reference.kind, reference.contextId);
    if (!skill) continue;
    const target = project && skill.appId ? { ...project, appId: skill.appId } : undefined;
    if (skill.appId && (!target || composerAppEditContextId(target) !== reference.contextId))
      continue;
    const recordDesignOptions =
      isDesignOptionsSkillId(skill.skillId) && hasExplicitDesignOptions
        ? designOptionsForSkill(skill.skillId, serializedDesignOptions)
        : undefined;
    records.set(reference.contextId, {
      version: 1,
      kind: "bottega-skill",
      contextId: reference.contextId,
      label: reference.label,
      skillId: skill.skillId,
      ...(target ? { target } : {}),
      ...(recordDesignOptions !== undefined ? { designOptions: recordDesignOptions } : {}),
    });
  }
  return [...records.values()];
}
