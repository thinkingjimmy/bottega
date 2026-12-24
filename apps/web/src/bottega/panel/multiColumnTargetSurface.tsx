/**
 * [INPUT]: Thread panels, checkout targets and project state.
 * [OUTPUT]: File, diff and terminal actions for each checkout, plus preview session lookups.
 * [POS]: Resolves the correct execution environment for tools launched from the workspace.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect } from "react";
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { AuthTerminalOperateScope, AuthTerminalReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { EditorId } from "@t3tools/contracts/editor";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewSessionSnapshot } from "@t3tools/contracts/preview";
import * as Atom from "effect/reactivity/Atom";

import { projectScriptCwd, projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
import { nextTerminalId } from "@t3tools/shared/terminalLabels";

import type { DraftId } from "~/composerDraftStore";
import { useDiffPanelStore } from "~/diffPanelStore";

import { focusActivePanelTerminal, focusTerminal } from "~/lib/terminalFocus";
import { randomUUID } from "~/lib/utils";
import { previewStateAtom } from "~/previewStateStore";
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
import { knownTerminalSessionsAtom, useTerminalDrawerSessions } from "~/state/terminalSessions";
import { useAtomCommand } from "~/state/use-atom-command";
import { closingTerminalIds } from "~/components/terminal/closingTerminals";
import { useThreadTerminalActions } from "~/components/terminal/useThreadTerminalActions";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "~/terminalUiStateStore";
import { MAX_TERMINALS_PER_GROUP } from "~/types";

function allocateScopedPanelTerminalId(
  panelThreadRef: ScopedThreadRef,
  executionThreadRef: ScopedThreadRef,
): string {
  const knownSessions = appAtomRegistry.get(
    knownTerminalSessionsAtom(executionThreadRef.environmentId, executionThreadRef.threadId),
  );
  const drawerIds = selectThreadTerminalUiState(
    useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
    executionThreadRef,
  ).terminalIds;
  const panelIds = selectThreadRightPanelState(
    useRightPanelStore.getState().byThreadKey,
    panelThreadRef,
  ).surfaces.flatMap((surface) => (surface.kind === "terminal" ? surface.terminalIds : []));
  const targetPanelIds =
    scopedThreadKey(panelThreadRef) === scopedThreadKey(executionThreadRef)
      ? []
      : selectThreadRightPanelState(
          useRightPanelStore.getState().byThreadKey,
          executionThreadRef,
        ).surfaces.flatMap((surface) => (surface.kind === "terminal" ? surface.terminalIds : []));
  const existingIds = new Set<string>([
    ...(knownSessions ?? []).map((session) => session.target.terminalId),
    ...drawerIds,
    ...panelIds,
    ...targetPanelIds,
    ...closingTerminalIds(executionThreadRef),
  ]);
  const canReuse =
    knownSessions !== null &&
    readEnvironmentScope(executionThreadRef.environmentId, AuthTerminalReadScope);
  return nextTerminalId([...existingIds], canReuse ? undefined : randomUUID());
}

/** Opens tools in the selected checkout's own panel. */
export function useMultiColumnGroupTargetActions(): {
  readonly onAddFilesForThread: (targetRef: ScopedThreadRef) => void;
  readonly onAddDiffForThread: (targetRef: ScopedThreadRef) => void;
  readonly onAddTerminalForThread: (targetRef: ScopedThreadRef) => void;
} {
  const openTerminalCommand = useAtomCommand(terminalEnvironment.open, "terminal open");

  const onAddFilesForThread = (targetRef: ScopedThreadRef) => {
    useRightPanelStore.getState().open(targetRef, "files");
  };

  const onAddDiffForThread = (targetRef: ScopedThreadRef) => {
    useDiffPanelStore.getState().selectDefaultScope(targetRef);
    useRightPanelStore.getState().open(targetRef, "diff");
  };

  const onAddTerminalForThread = (targetRef: ScopedThreadRef) => {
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
    const terminalId = allocateScopedPanelTerminalId(targetRef, targetRef);

    useRightPanelStore.getState().openTerminal(targetRef, terminalId);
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

/**
 * Imperatively launches a right-panel terminal on `executionThreadRef` while placing it into
 * `panelThreadRef`'s rightPanelStore (used by keyboard shortcuts on a focused foreign terminal card).
 */
export function useLaunchTargetedPanelTerminal() {
  const openTerminalCommand = useAtomCommand(terminalEnvironment.open, "terminal open");
  return (
    panelThreadRef: ScopedThreadRef,
    executionThreadRef: ScopedThreadRef,
    place: (terminalId: string) => void,
  ) => {
    if (!readEnvironmentScope(executionThreadRef.environmentId, AuthTerminalOperateScope)) return;
    const targetShell = readThreadShell(executionThreadRef);
    if (!targetShell) return;
    const project = readProject(
      scopeProjectRef(executionThreadRef.environmentId, targetShell.projectId),
    );
    if (!project) return;
    const worktreePath = targetShell.worktreePath ?? null;
    const cwd = projectScriptCwd({
      project: { cwd: project.workspaceRoot },
      worktreePath,
    });
    const terminalId = allocateScopedPanelTerminalId(panelThreadRef, executionThreadRef);
    place(terminalId);
    void openTerminalCommand({
      environmentId: executionThreadRef.environmentId,
      input: {
        threadId: executionThreadRef.threadId,
        terminalId,
        cwd,
        ...(worktreePath !== null ? { worktreePath } : {}),
        env: projectScriptRuntimeEnv({
          project: { cwd: project.workspaceRoot },
          worktreePath,
        }),
      },
    });
    focusTerminal(executionThreadRef, terminalId);
  };
}

export function useTargetedPanelTerminalActions(input: {
  readonly panelThreadRef: ScopedThreadRef;
  readonly surface: Extract<RightPanelSurface, { kind: "terminal" }>;
  readonly cwd: string | null;
  readonly worktreePath: string | null;
  readonly fallback: {
    readonly onSplitTerminal: () => void;
    readonly onSplitTerminalVertical: () => void;
    readonly onNewTerminal: () => void;
    readonly onActiveTerminalChange: (terminalId: string) => void;
    readonly onCloseTerminal: (terminalId: string, threadRef?: ScopedThreadRef) => void;
  };
}) {
  const { panelThreadRef, surface, cwd, worktreePath, fallback } = input;
  const isForeignTarget =
    surface.targetThreadRef !== undefined &&
    scopedThreadKey(surface.targetThreadRef) !== scopedThreadKey(panelThreadRef);
  const executionThreadRef = surface.targetThreadRef ?? panelThreadRef;
  const targetTerminalActions = useThreadTerminalActions(
    isForeignTarget ? executionThreadRef : null,
  );
  const storeCloseTerminal = useTerminalUiStateStore((state) => state.closeTerminal);

  if (!isForeignTarget) return fallback;

  const launchSplit = (direction: "horizontal" | "vertical") => {
    if (!cwd || surface.terminalIds.length >= MAX_TERMINALS_PER_GROUP) return;
    const terminalId = allocateScopedPanelTerminalId(panelThreadRef, executionThreadRef);
    const launched = targetTerminalActions.launchTerminal({
      terminalId,
      location: { cwd, worktreePath },
      place: (id) =>
        useRightPanelStore.getState().splitTerminal(panelThreadRef, surface.id, id, direction),
    });
    if (!launched) return;
    focusTerminal(executionThreadRef, launched.terminalId);
    void launched.result;
  };

  return {
    onSplitTerminal: () => launchSplit("horizontal"),
    onSplitTerminalVertical: () => launchSplit("vertical"),
    onNewTerminal: () => {
      if (!cwd) return;
      const terminalId = allocateScopedPanelTerminalId(panelThreadRef, executionThreadRef);
      const launched = targetTerminalActions.launchTerminal({
        terminalId,
        location: { cwd, worktreePath },
        place: (id) =>
          useRightPanelStore.getState().openTerminal(panelThreadRef, id, executionThreadRef),
      });
      if (!launched) return;
      focusTerminal(executionThreadRef, launched.terminalId);
      void launched.result;
    },
    onActiveTerminalChange: (terminalId: string) => {
      useRightPanelStore.getState().activateTerminal(panelThreadRef, surface.id, terminalId);
      focusTerminal(executionThreadRef, terminalId);
    },
    onCloseTerminal: (terminalId: string) => {
      if (!readEnvironmentScope(executionThreadRef.environmentId, AuthTerminalOperateScope)) return;
      targetTerminalActions.closeTerminalSession(terminalId, executionThreadRef);
      storeCloseTerminal(executionThreadRef, terminalId);
      useRightPanelStore.getState().closeTerminal(panelThreadRef, surface.id, terminalId);
      focusActivePanelTerminal(panelThreadRef);
    },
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
  const surfaceTarget =
    input.surface !== null &&
    (input.surface.kind === "files" || input.surface.kind === "file") &&
    input.surface.targetThreadRef !== undefined
      ? input.surface.targetThreadRef
      : null;
  const isForeignTarget =
    surfaceTarget !== null &&
    scopedThreadKey(surfaceTarget) !== scopedThreadKey(input.hostThreadRef);
  const rawTarget = isForeignTarget ? surfaceTarget : null;

  const targetWorkspace = useThreadWorkspace(rawTarget);
  const targetShell = useQuietThreadShell(rawTarget);
  const targetProjectRef =
    rawTarget !== null && targetWorkspace !== null
      ? scopeProjectRef(rawTarget.environmentId, targetWorkspace.projectId)
      : null;
  const targetProject = useProject(targetProjectRef);

  if (surfaceTarget === null) {
    return {
      environmentId: input.defaultEnvironmentId,
      targetThreadRef: input.hostThreadRef,
      composerDraftTarget: input.defaultComposerDraftTarget,
      workspaceMutationId: input.defaultWorkspaceMutationId,
      files: input.defaultFiles,
    };
  }

  if (rawTarget === null) {
    return {
      environmentId: input.defaultEnvironmentId,
      targetThreadRef: surfaceTarget,
      composerDraftTarget: input.defaultComposerDraftTarget,
      workspaceMutationId: input.defaultWorkspaceMutationId,
      files: {
        ...input.defaultFiles,
        onOpenFile: (relativePath, tabMode) => {
          useRightPanelStore
            .getState()
            .openFile(input.hostThreadRef, relativePath, undefined, tabMode, surfaceTarget);
        },
      },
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

/**
 * Returns panel terminal IDs whose execution owner is `hostThreadRef`, so foreign checkout
 * terminals hosted in the same panel never hide a host drawer session that happens to share an ID.
 */
export function collectOwnedPanelTerminalIds(
  panelSurfaces: ReadonlyArray<RightPanelSurface>,
  hostThreadRef: ScopedThreadRef,
): ReadonlySet<string> {
  const hostKey = scopedThreadKey(hostThreadRef);
  const ownedIds = new Set<string>();
  for (const surface of panelSurfaces) {
    if (surface.kind !== "terminal") continue;
    if (
      surface.targetThreadRef !== undefined &&
      scopedThreadKey(surface.targetThreadRef) !== hostKey
    ) {
      continue;
    }
    for (const terminalId of surface.terminalIds) {
      ownedIds.add(terminalId);
    }
  }
  return ownedIds;
}

function TargetedPanelTerminalReconciler({
  panelThreadRef,
  executionThreadRef,
}: {
  readonly panelThreadRef: ScopedThreadRef;
  readonly executionThreadRef: ScopedThreadRef;
}) {
  const metadata = useTerminalDrawerSessions(
    executionThreadRef.environmentId,
    executionThreadRef.threadId,
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- feeds the execution thread's server terminal list into the host right panel store
  useEffect(() => {
    if (!metadata) return;
    useRightPanelStore.getState().reconcileTerminalSurfaces(
      panelThreadRef,
      metadata.sessions.map((session) => session.target.terminalId),
      metadata.snapshotId,
      executionThreadRef,
    );
  }, [executionThreadRef, metadata, panelThreadRef]);

  return null;
}

/**
 * Reconciles panel terminals owned by foreign checkout threads hosted inside `panelThreadRef`.
 */
export function ForeignPanelTerminalReconcilers({
  panelThreadRef,
}: {
  readonly panelThreadRef: ScopedThreadRef;
}) {
  const panelSurfaces = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, panelThreadRef).surfaces,
  );
  const hostKey = scopedThreadKey(panelThreadRef);
  const foreignTargets = new Map<string, ScopedThreadRef>();
  for (const surface of panelSurfaces) {
    if (surface.kind !== "terminal" || surface.targetThreadRef === undefined) continue;
    const key = scopedThreadKey(surface.targetThreadRef);
    if (key !== hostKey && !foreignTargets.has(key)) {
      foreignTargets.set(key, surface.targetThreadRef);
    }
  }
  if (foreignTargets.size === 0) return null;
  return (
    <>
      {[...foreignTargets.entries()].map(([key, executionThreadRef]) => (
        <TargetedPanelTerminalReconciler
          key={key}
          panelThreadRef={panelThreadRef}
          executionThreadRef={executionThreadRef}
        />
      ))}
    </>
  );
}

const EMPTY_PREVIEW_SESSIONS: Readonly<Record<string, PreviewSessionSnapshot>> = {};

const foreignPreviewSessionsAtom = Atom.family((keysJson: string) => {
  const keys = JSON.parse(keysJson) as readonly string[];
  return Atom.make<Readonly<Record<string, PreviewSessionSnapshot>>>((get) => {
    if (keys.length === 0) return EMPTY_PREVIEW_SESSIONS;
    const merged: Record<string, PreviewSessionSnapshot> = {};
    for (const key of keys) {
      Object.assign(merged, get(previewStateAtom(key)).sessions);
    }
    return merged;
  });
});

/**
 * Merges server preview snapshots from foreign `targetThreadRef` preview surfaces (such as
 * cross-environment group artifacts) into the host thread's previewSessions lookup.
 */
export function useMergedGroupPreviewSessions(
  hostThreadRef: ScopedThreadRef | null,
  surfaces: ReadonlyArray<RightPanelSurface>,
  hostPreviewSessions: Readonly<Record<string, PreviewSessionSnapshot>>,
): Readonly<Record<string, PreviewSessionSnapshot>> {
  const hostKey = hostThreadRef ? scopedThreadKey(hostThreadRef) : null;
  const foreignKeys: string[] = [];
  const seen = new Set<string>();
  for (const surface of surfaces) {
    if (surface.kind !== "preview" || !surface.resourceId || !surface.targetThreadRef) continue;
    const key = scopedThreadKey(surface.targetThreadRef);
    if (key === hostKey || seen.has(key)) continue;
    seen.add(key);
    foreignKeys.push(key);
  }
  foreignKeys.sort();
  const foreignSessions = useAtomValue(foreignPreviewSessionsAtom(JSON.stringify(foreignKeys)));
  if (foreignKeys.length === 0) return hostPreviewSessions;
  return { ...foreignSessions, ...hostPreviewSessions };
}
