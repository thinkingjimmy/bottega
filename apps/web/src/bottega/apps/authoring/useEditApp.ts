/**
 * [INPUT]: The App reference, project draft flow, and selected composer skill.
 * [OUTPUT]: The edit and repair actions shared by all App surfaces.
 * [POS]: Opens the App and a targeted Create App conversation in the same project.
 * [PROTOCOL]: Update this header when making changes.
 */

import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { AppSummary } from "@t3tools/contracts/bottega";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import { toastManager } from "~/components/ui/toast";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useRightPanelStore } from "~/rightPanelStore";
import { useEnvironmentScope } from "~/state/session";
import { appSkillPrompt } from "../../skills/composerSkills";

export function useEditApp(app: AppSummary, environmentId: EnvironmentId) {
  const gt = useGT();
  const newThread = useNewThreadHandler();
  const canEdit = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const available = !app.builtIn && canEdit;

  async function open(text: string) {
    if (!available) return;
    try {
      const project = scopeProjectRef(environmentId, app.projectId);
      const result = await newThread(project, {
        envMode: "local",
        prompt: appSkillPrompt(gt`Create App`, { ...project, appId: app.appId }, text),
      });
      if (result)
        useRightPanelStore.getState().openApp(scopeThreadRef(environmentId, result.threadId), app);
    } catch {
      toastManager.add({
        type: "error",
        title: gt`Could not open a conversation to edit the app.`,
      });
    }
  }

  return {
    available,
    edit: () => {
      void open("");
    },
    repair: () => {
      void open(gt`Fix the error this app reported.`);
    },
  };
}
