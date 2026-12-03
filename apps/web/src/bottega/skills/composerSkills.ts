/**
 * [INPUT]: Built-in skill IDs, translated labels, composer references, and saved skill records.
 * [OUTPUT]: Skill definitions and project-bound App edit records for selected chips.
 * [POS]: Keeps the plus menu and draft projection on the same catalog.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  AppCreate,
  BOTTEGA_COMPOSER_SKILLS,
  isBottegaSkillForProject,
  openArtifactCreationKey,
  openArtifactTypeForComposerSkill,
  type BottegaAppEditTarget,
  type BottegaSkillContextRecord,
  type ComposerContextRecord,
  type ScopedProjectRef,
} from "@t3tools/contracts";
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
const validTarget = Schema.is(AppCreate.fields.id);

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
  for (const reference of collectComposerContextReferences(text)) {
    if (reference.kind !== "bottega-skill") continue;
    const original = originals.get(reference.contextId);
    if (original !== undefined) {
      if (isBottegaSkillForProject(original, project)) {
        records.set(original.contextId, original);
      }
      continue;
    }
    const skill = composerSkillByReference(reference.kind, reference.contextId);
    if (!skill) continue;
    const target = project && skill.appId ? { ...project, appId: skill.appId } : undefined;
    if (skill.appId && (!target || composerAppEditContextId(target) !== reference.contextId))
      continue;
    records.set(reference.contextId, {
      version: 1,
      kind: "bottega-skill",
      contextId: reference.contextId,
      label: reference.label,
      skillId: skill.skillId,
      ...(target ? { target } : {}),
    });
  }
  return [...records.values()];
}
