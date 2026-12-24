/**
 * [INPUT]: Built-in skill IDs, native translations, and the draft's project and selection.
 * [OUTPUT]: Plus menu actions, persisted skill references with host and project scoped App targets, and the repair prompt after the chip.
 * [POS]: Applies the same skill IDs in regular, new, and App edit conversations.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { BottegaDesignOptions } from "@t3tools/contracts/bottega";
import {
  BOTTEGA_COMPOSER_SKILLS,
  isBottegaSkillForProject,
  openArtifactCreationKey,
  openArtifactTypeForComposerSkill,
  type BottegaAppEditTarget,
  type BottegaComposerSkillId,
  type BottegaSkillContextRecord,
} from "@t3tools/contracts/composerContext";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { isComposerSkillVisible } from "@t3tools/shared/bottegaFeatures";
import {
  bottegaComposerSkillLabels,
  composerAppEditContextId,
  formatComposerContextReference,
  toKindScopedComposerContextId,
} from "@t3tools/shared/composerContextReferences";
import { msg } from "gt-react-native";
import { useEffect, useEffectEvent, useRef } from "react";
import type { AppSymbolName } from "../../components/ui/AppSymbol";
import {
  captureComposerDraftInsertion,
  getComposerDraftSnapshot,
  insertComposerDraftContext,
  setComposerDraftContext,
} from "../../state/use-composer-drafts";
import {
  formatMobileDesignSkillChipLabel,
  isDesignOptionsSkillRecord,
  normalizeDesignOptionsForSkill,
  updateDesignOptionsRecords,
} from "./composer/designSkill.logic";

export { formatMobileDesignSkillChipLabel, isDesignOptionsSkillRecord };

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

const MOBILE_CREATION_ENTRIES = {
  "create-app": { title: msg("App"), icon: "macwindow" },
  "design-options": { title: msg("Design"), icon: "square.grid.2x2" },
  "open-artifact-create-slides": { title: msg("Slides"), icon: "rectangle.on.rectangle" },
  "open-artifact-create-docs": { title: msg("Document"), icon: "doc.text" },
  "open-artifact-create-whiteboard": { title: msg("Whiteboard"), icon: "paintbrush.pointed" },
  "open-artifact-create-sheets": { title: msg("Spreadsheet"), icon: "tablecells" },
  "open-artifact-create-data": { title: msg("Data report"), icon: "chart.bar.xaxis" },
  "open-artifact-create-design-system": { title: msg("Design system"), icon: "paintbrush" },
  "open-artifact-create-motion": { title: msg("Motion"), icon: "video" },
  "use-base": { title: msg("Base record"), icon: "internaldrive" },
  "ui-review": { title: msg("UI review"), icon: "eye" },
} satisfies Record<
  BottegaComposerSkillId,
  { readonly title: string; readonly icon: AppSymbolName }
>;

export function mobileComposerCreationItems(
  skills: ReadonlyArray<(typeof mobileComposerSkills)[number]>,
  translate: (message: string) => string,
) {
  return skills.map(({ id, skillId }, index) => {
    const entry = MOBILE_CREATION_ENTRIES[skillId];
    return {
      id,
      title: translate(entry.title),
      icon: entry.icon,
      divider:
        index > 0 &&
        (skillId === "use-base" ||
          skillId === "ui-review" ||
          skills[index - 1]?.skillId === "create-app"),
    };
  });
}

export function insertAppSkill(
  draftKey: string,
  skillId: BottegaComposerSkillId,
  label: string,
  {
    target,
    project,
    prompt,
    selection,
    designOptions,
  }: {
    target?: BottegaAppEditTarget;
    project?: ScopedProjectRef;
    prompt?: string;
    selection?: { start: number; end: number };
    designOptions?: BottegaDesignOptions;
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
  const normalizedDesignOptions = normalizeDesignOptionsForSkill(skillId, designOptions);
  const record: BottegaSkillContextRecord = {
    version: 1,
    kind: "bottega-skill",
    contextId,
    label,
    skillId,
    ...(target ? { target } : {}),
    ...(normalizedDesignOptions !== undefined ? { designOptions: normalizedDesignOptions } : {}),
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

export function updateComposerDesignOptions(
  draftKey: string,
  contextId: string,
  designOptions: BottegaDesignOptions | undefined,
): void {
  const draft = getComposerDraftSnapshot(draftKey);
  if (!draft.context) return;
  const updated = updateDesignOptionsRecords(draft.context.records, contextId, designOptions);
  if (!updated.changed) return;
  setComposerDraftContext(draftKey, { ...draft.context, records: updated.records });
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
