/**
 * [INPUT]: Built-in skill IDs, native translations, and the draft's project and selection.
 * [OUTPUT]: Plus menu actions, persisted skill references with host and project scoped App targets, and the repair prompt after the chip.
 * [POS]: Applies the same skill IDs in regular, new, and App edit conversations.
 * [PROTOCOL]: Update this header when making changes.
 */

import {
  BOTTEGA_COMPOSER_SKILLS,
  isBottegaSkillForProject,
  openArtifactCreationKey,
  openArtifactTypeForComposerSkill,
  type BottegaAppEditTarget,
  type BottegaComposerSkillId,
  type BottegaSkillContextRecord,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import { isComposerSkillVisible } from "@t3tools/shared/bottegaFeatures";
import {
  bottegaComposerSkillLabels,
  composerAppEditContextId,
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { useEffect, useEffectEvent, useRef } from "react";
import {
  captureComposerDraftInsertion,
  getComposerDraftSnapshot,
  insertComposerDraftContext,
} from "../../state/use-composer-drafts";

export const mobileComposerSkills = BOTTEGA_COMPOSER_SKILLS.filter(isComposerSkillVisible).map(
  (skillId) => {
    const type = openArtifactTypeForComposerSkill(skillId);
    return {
      id: type === undefined ? skillId : openArtifactCreationKey(type),
      skillId,
      title: bottegaComposerSkillLabels[skillId],
    };
  },
);

export function insertAppSkill(
  draftKey: string,
  skillId: BottegaComposerSkillId,
  label: string,
  {
    target,
    project,
    prompt,
    selection,
  }: {
    target?: BottegaAppEditTarget;
    project?: ScopedProjectRef;
    prompt?: string;
    selection?: { start: number; end: number };
  } = {},
) {
  const contextId = target
    ? composerAppEditContextId(target)
    : toKindScopedComposerContextId("bottega-skill", skillId);
  const draft = getComposerDraftSnapshot(draftKey);
  const scope = project ?? draft.project ?? target;
  if (
    draft.context?.records.some(
      (record) =>
        record.kind === "bottega-skill" &&
        "skillId" in record &&
        record.skillId === skillId &&
        isBottegaSkillForProject(record, scope) &&
        (!target || record.contextId === contextId),
    )
  )
    return;
  const record: BottegaSkillContextRecord = {
    version: 1,
    kind: "bottega-skill",
    contextId,
    label,
    skillId,
    ...(target ? { target } : {}),
  };
  const text = formatComposerContextReference(record) + (prompt ? " " + prompt : "");
  insertComposerDraftContext(
    draftKey,
    {
      text,
      context: { version: 1, records: [record] },
    },
    captureComposerDraftInsertion(
      draftKey,
      selection ?? (target ? { start: 0, end: 0 } : undefined),
    ),
  );
}

export type AppEditIntent = { readonly appId: string; readonly repair: boolean };

export function useAppEditSkill(
  draftKey: string | null,
  edit: AppEditIntent | undefined,
  project: { readonly environmentId?: string; readonly projectId?: string } | undefined,
  label: string,
  repairPrompt: string,
) {
  const inserted = useRef(false);
  const apply = useEffectEvent((key: string, target: BottegaAppEditTarget, repair: boolean) => {
    insertAppSkill(key, "create-app", label, { target, prompt: repair ? repairPrompt : "" });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- The route waits for the external draft store to hydrate its selected project.
  useEffect(() => {
    if (!draftKey || !edit || inserted.current) return;
    const stamp = getComposerDraftSnapshot(draftKey).project;
    if (
      !stamp ||
      stamp.environmentId !== project?.environmentId ||
      stamp.projectId !== project.projectId
    )
      return;
    apply(
      draftKey,
      { appId: edit.appId, environmentId: stamp.environmentId, projectId: stamp.projectId },
      edit.repair,
    );
    inserted.current = true;
  }, [draftKey, edit, project]);
}
