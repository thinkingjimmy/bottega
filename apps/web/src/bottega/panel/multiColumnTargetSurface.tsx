/**
 * [INPUT]: Active host thread ref, optional cross-checkout targetThreadRef on diff/files/terminal surfaces, and project/thread entity stores.
 * [OUTPUT]: Cross-checkout action callbacks (onAddFilesForThread, onAddDiffForThread, onAddTerminalForThread) and targeted file-surface resolver for Multi-column thread groups.
 * [POS]: Isolates cross-worktree panel targeting from inherited ChatView.tsx and RightPanelSurfaceContent.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
  type EditorId,
  type EnvironmentId,
  type ProjectId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { projectScriptCwd, projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
import { nextTerminalId } from "@t3tools/shared/terminalLabels";

import type { DraftId } from "~/composerDraftStore";
import { useDiffPanelStore } from "~/diffPanelStore";
import { focusTerminal } from "~/lib/terminalFocus";
import { randomUUID } from "~/lib/utils";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type FileTabMode,
  type RightPanelSurface,
} from "~/rightPanelStore";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  readProject,
  readThreadShell,
  useProject,
  useQuietThreadShell,
  useThreadWorkspace,
} from "~/state/entities";
import { readEnvironmentScope } from "~/state/session";
import { terminalEnvironment } from "~/state/terminal";
import { knownTerminalSessionsAtom } from "~/state/terminalSessions";
import { useAtomCommand } from "~/state/use-atom-command";
import { closingTerminalIds } from "~/components/terminal/closingTerminals";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "~/terminalUiStateStore";

/**
 * Provides cross-checkout Files / Diff / Terminal open callbacks for a group's host workspace.
 * Keeps inherited ChatView.tsx minimal while supporting Track 2's Option B worktree submenus.
 */
export function useMultiColumnGroupTargetActions(input: {
  readonly hostThreadRef: ScopedThreadRef | null;
  readonly onDiffPanelOpen?: (() => void) | undefined;
}): {
  readonly onAddFilesForThread: (targetRef: ScopedThreadRef) => void;
  readonly onAddDiffForThread: (targetRef: ScopedThreadRef) => void;
  readonly onAddTerminalForThread: (targetRef: ScopedThreadRef) => void;
} {
  const openTerminalCommand = useAtomCommand(terminalEnvironment.open, "terminal open");
  const { hostThreadRef, onDiffPanelOpen } = input;

  const onAddFilesForThread = (targetRef: ScopedThreadRef) => {
    if (!hostThreadRef) return;
    useRightPanelStore.getState().open(hostThreadRef, "files", targetRef);
  };

  const onAddDiffForThread = (targetRef: ScopedThreadRef) => {
    if (!hostThreadRef) return;
    useDiffPanelStore.getState().selectDefaultScope(targetRef);
    useRightPanelStore.getState().open(hostThreadRef, "diff", targetRef);
    onDiffPanelOpen?.();
  };

  const onAddTerminalForThread = (targetRef: ScopedThreadRef) => {
    if (!hostThreadRef) return;
    if (!readEnvironmentScope(targetRef.environmentId, AuthTerminalOperateScope)) return;
    const targetShell = readThreadShell(targetRef);
    if (!targetShell) return;
    const project = readProject(scopeProjectRef(targetRef.environmentId, targetShell.projectId));
    if (!project) return;

    const worktreePath = targetShell.worktreePath ?? null;
    const cwd = projectScriptCwd({
      project: { cwd: project.workspaceRoot },
      worktreePath,
    });
    const knownSessions = appAtomRegistry.get(
      knownTerminalSessionsAtom(targetRef.environmentId, targetRef.threadId),
    );
    const drawerIds = selectThreadTerminalUiState(
      useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
      targetRef,
    ).terminalIds;
    const hostPanelIds = selectThreadRightPanelState(
      useRightPanelStore.getState().byThreadKey,
      hostThreadRef,
    ).surfaces.flatMap((surface) => (surface.kind === "terminal" ? surface.terminalIds : []));
    const targetPanelIds = selectThreadRightPanelState(
      useRightPanelStore.getState().byThreadKey,
      targetRef,
    ).surfaces.flatMap((surface) => (surface.kind === "terminal" ? surface.terminalIds : []));
    const existingIds = new Set<string>([
      ...(knownSessions ?? []).map((session) => session.target.terminalId),
      ...drawerIds,
      ...hostPanelIds,
      ...targetPanelIds,
      ...closingTerminalIds(targetRef),
    ]);
    const canReuse =
      knownSessions !== null &&
      readEnvironmentScope(targetRef.environmentId, AuthTerminalReadScope);
    const terminalId = nextTerminalId([...existingIds], canReuse ? undefined : randomUUID());

    useRightPanelStore.getState().openTerminal(hostThreadRef, terminalId, targetRef);
    void openTerminalCommand({
      environmentId: targetRef.environmentId,
      input: {
        threadId: targetRef.threadId,
        terminalId,
        cwd,
        ...(worktreePath !== null ? { worktreePath } : {}),
        env: projectScriptRuntimeEnv({
          project: { cwd: project.workspaceRoot },
          worktreePath,
        }),
      },
    });
    focusTerminal(targetRef, terminalId);
  };

  return {
    onAddFilesForThread,
    onAddDiffForThread,
    onAddTerminalForThread,
  };
}

export interface DefaultFileSurfaceProps {
  readonly onAttachFile?: ((readFile: () => Promise<File>) => Promise<void>) | undefined;
  readonly projectId?: ProjectId | undefined;
  readonly projectName: string | null;
  readonly workspaceRoot: string | undefined;
  readonly availableEditors: ReadonlyArray<EditorId>;
  readonly pendingSurfaceIds: ReadonlySet<string>;
  readonly onOpenFile: (relativePath: string, tabMode?: FileTabMode) => void;
  readonly onPendingChange: (relativePath: string, pending: boolean) => void;
}

/**
 * Resolves workspace root, project metadata, and file-open routing for a `files` / `file`
 * surface that may carry an optional cross-checkout `targetThreadRef`.
 */
export function useTargetedFileSurfaceProps(input: {
  readonly hostThreadRef: ScopedThreadRef;
  readonly defaultEnvironmentId: EnvironmentId;
  readonly defaultComposerDraftTarget: ScopedThreadRef | DraftId;
  readonly defaultWorkspaceMutationId: string | null;
  readonly defaultFiles: DefaultFileSurfaceProps;
  readonly surface: RightPanelSurface | null;
}): {
  readonly environmentId: EnvironmentId;
  readonly targetThreadRef: ScopedThreadRef;
  readonly composerDraftTarget: ScopedThreadRef | DraftId;
  readonly workspaceMutationId: string | null;
  readonly files: DefaultFileSurfaceProps;
} {
  const rawTarget =
    input.surface !== null &&
    (input.surface.kind === "files" || input.surface.kind === "file") &&
    input.surface.targetThreadRef !== undefined &&
    scopedThreadKey(input.surface.targetThreadRef) !== scopedThreadKey(input.hostThreadRef)
      ? input.surface.targetThreadRef
      : null;

  const targetWorkspace = useThreadWorkspace(rawTarget);
  const targetShell = useQuietThreadShell(rawTarget);
  const targetProjectRef =
    rawTarget !== null && targetWorkspace !== null
      ? scopeProjectRef(rawTarget.environmentId, targetWorkspace.projectId)
      : null;
  const targetProject = useProject(targetProjectRef);

  if (rawTarget === null) {
    return {
      environmentId: input.defaultEnvironmentId,
      targetThreadRef: input.hostThreadRef,
      composerDraftTarget: input.defaultComposerDraftTarget,
      workspaceMutationId: input.defaultWorkspaceMutationId,
      files: input.defaultFiles,
    };
  }

  const workspaceRoot = targetWorkspace?.worktreePath ?? targetProject?.workspaceRoot ?? undefined;
  return {
    environmentId: rawTarget.environmentId,
    targetThreadRef: rawTarget,
    composerDraftTarget: rawTarget,
    workspaceMutationId: targetShell?.updatedAt ?? null,
    files: {
      ...input.defaultFiles,
      projectId: targetProject?.id,
      projectName: targetProject?.title ?? null,
      workspaceRoot,
      onOpenFile: (relativePath, tabMode) => {
        useRightPanelStore
          .getState()
          .openFile(input.hostThreadRef, relativePath, undefined, tabMode, rawTarget);
      },
    },
  };
}
