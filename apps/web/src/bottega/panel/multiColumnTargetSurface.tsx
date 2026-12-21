/**
 * [INPUT]: Active host thread ref, optional cross-checkout targetThreadRef on diff/files/terminal surfaces, peer thread refs, and project/thread entity stores.
 * [OUTPUT]: Cross-checkout action callbacks (onAddFilesForThread, onAddDiffForThread, onAddTerminalForThread), group-peer parent-panel bindings, checkout-separated panel terminal actions, and targeted file-surface resolver for Multi-column thread groups.
 * [POS]: Isolates cross-worktree panel targeting and peer checkout binding from inherited ChatView.tsx, SideThreadPane.tsx, PersistentThreadTerminals.tsx, and RightPanelSurfaceContent.tsx.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect } from "react";
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
  type EditorId,
  type EnvironmentId,
  type PreviewSessionSnapshot,
  type ProjectId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { isHidden } from "@t3tools/shared/bottegaFeatures";
import { projectScriptCwd, projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
import { nextTerminalId } from "@t3tools/shared/terminalLabels";

import type { DraftId } from "~/composerDraftStore";
import { useDiffPanelStore, type ToolCallDiffTarget } from "~/diffPanelStore";
import type { SideChatParentPanel } from "~/lib/sideChatPane";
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
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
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
    const terminalId = allocateScopedPanelTerminalId(hostThreadRef, targetRef);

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

/**
 * Binds an embedded group-peer ChatView's tool-diff and shell-command actions to the peer thread's
 * own environment, project, and checkout (instead of inheriting the host thread's handlers).
 * Disables unsupported operations when the peer has no workspace or lacks terminal write access.
 */
export function useGroupPeerParentPanel(input: {
  readonly parentRef: ScopedThreadRef;
  readonly threadRef: ScopedThreadRef;
  readonly isGroupPeer: boolean;
  readonly fallbackParentPanel: SideChatParentPanel;
}): SideChatParentPanel {
  const { parentRef, threadRef, isGroupPeer, fallbackParentPanel } = input;
  const peerRef = isGroupPeer ? threadRef : null;
  const peerWorkspace = useThreadWorkspace(peerRef);
  const peerProjectRef =
    peerRef !== null && peerWorkspace !== null
      ? scopeProjectRef(peerRef.environmentId, peerWorkspace.projectId)
      : null;
  const peerProject = useProject(peerProjectRef);
  const canOperatePeerTerminal = useEnvironmentScope(
    peerRef?.environmentId ?? null,
    AuthTerminalOperateScope,
  );
  const peerTerminalActions = useThreadTerminalActions(peerRef);

  if (!isGroupPeer) return fallbackParentPanel;

  const hasPeerWorkspace = peerProject !== null;
  const canOpenPeerDiff = !isHidden("diff") && hasPeerWorkspace && !peerProject.isScratch;
  const canRunPeerShell = canOperatePeerTerminal && hasPeerWorkspace;

  const openToolDiff = canOpenPeerDiff
    ? (target: ToolCallDiffTarget) => {
        useDiffPanelStore.getState().selectToolCall(threadRef, target);
        useRightPanelStore.getState().open(parentRef, "diff", threadRef);
      }
    : undefined;

  const runShellCommand = canRunPeerShell
    ? (command: string) => {
        const terminalId = allocateScopedPanelTerminalId(parentRef, threadRef);
        const launched = peerTerminalActions.launchTerminal({
          terminalId,
          place: (id) => useRightPanelStore.getState().openTerminal(parentRef, id, threadRef),
        });
        if (!launched) return;
        focusTerminal(threadRef, launched.terminalId);
        void launched.result.then((result) => {
          if (result._tag === "Success") {
            void peerTerminalActions.writeToTerminal(launched.terminalId, `${command}\r`);
          }
        });
      }
    : undefined;

  return {
    hostRef: parentRef,
    checkoutBoundToThread: true,
    ...(openToolDiff ? { openToolDiff } : {}),
    ...(runShellCommand ? { runShellCommand } : {}),
  };
}

/**
 * Separates panel store ownership (`panelThreadRef`) from terminal execution ownership
 * (`surface.targetThreadRef ?? panelThreadRef`) for a panel terminal card's split/new/activate/close lifecycle.
 */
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
