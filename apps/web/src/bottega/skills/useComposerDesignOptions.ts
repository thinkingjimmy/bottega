/**
 * [INPUT]: Active draft target, prompt text, stored Design options, project/worktree scope, and composer editability flags.
 * [OUTPUT]: useComposerDesignOptions hook returning Design state, fresh-insert reset helper, and BottegaDesignChipContext value.
 * [POS]: Keeps Design mode/style state orchestration and ./DESIGN.md probing out of inherited ChatComposer.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { BottegaDesignOptions } from "@t3tools/contracts/bottega";
import { useComposerDraftStore, type ComposerThreadTarget } from "../../composerDraftStore";
import { DESIGN_SKILL_CONTEXT_ID, hasDesignSkillChipInPrompt } from "./composerSkills";
import { useProjectDesignFile } from "./useProjectDesignFile";

export function useComposerDesignOptions(input: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | null | undefined;
  readonly worktreePath: string | null | undefined;
  readonly draftTarget: ComposerThreadTarget;
  readonly prompt: string;
  readonly designOptions: BottegaDesignOptions | null | undefined;
  readonly probeDisabled: boolean;
}) {
  const designOptions = input.designOptions ?? null;
  const setDesignOptions = useComposerDraftStore((store) => store.setDesignOptions);
  const hasDesignSkillChip = hasDesignSkillChipInPrompt(input.prompt);
  const { hasProjectDesignFile } = useProjectDesignFile({
    environmentId: input.environmentId,
    projectId: input.projectId,
    worktreePath: input.worktreePath,
    enabled: hasDesignSkillChip && !input.probeDisabled,
  });

  const resetIfFresh = (contextId: string) => {
    if (contextId === DESIGN_SKILL_CONTEXT_ID && !hasDesignSkillChip) {
      setDesignOptions(input.draftTarget, null);
    }
  };

  const onChangeDesignOptions = (next: BottegaDesignOptions | null) => {
    setDesignOptions(input.draftTarget, next);
  };

  return {
    designOptions,
    hasProjectDesignFile,
    onChangeDesignOptions,
    resetIfFresh,
  };
}
