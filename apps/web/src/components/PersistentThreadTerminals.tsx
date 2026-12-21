import {
  AuthTerminalOperateScope,
  type EnvironmentId,
  type ResolvedKeybindingsConfig,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import { scopeProjectRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { projectScriptCwd, projectScriptRuntimeEnv } from "@t3tools/shared/projectScripts";
import { resolveTerminalSessionLabel } from "@t3tools/shared/terminalLabelsCopy";
import { useMessages } from "gt-react";
import { lazy, memo, Suspense, useEffect } from "react";
import { useComposerDraftStore } from "../composerDraftStore";
import { useStableCallback } from "../hooks/useStableCallback";
import { preloadChunk, trackRequiredChunkLoad } from "../lib/chunkReloadGuard";
import type { TerminalContextSelection } from "../lib/terminalContext";
import { focusActiveDrawerTerminal, focusTerminal } from "../lib/terminalFocus";
import { cn } from "~/lib/utils";
import {
  selectThreadRightPanelState,
  useRightPanelStore,
  type RightPanelSurface,
} from "../rightPanelStore";
import { useProject, useThreadWorkspace } from "../state/entities";
import { useEnvironmentScope } from "../state/session";
import { useKnownTerminalSessions, useTerminalDrawerSessions } from "../state/terminalSessions";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { useThreadTerminalActions } from "./terminal/useThreadTerminalActions";
import { resolveTerminalWorktreePath } from "./ChatView.logic";
// bottega: Separate panel ownership from terminal execution ownership for cross-checkout group terminals.
import { useTargetedPanelTerminalActions } from "~/bottega/panel/multiColumnTargetSurface";

const loadThreadTerminalDrawer = () => import("./ThreadTerminalDrawer");

const ThreadTerminalDrawer = lazy(() => trackRequiredChunkLoad(loadThreadTerminalDrawer));

export function preloadThreadTerminalDrawer(): void {
  preloadChunk(loadThreadTerminalDrawer);
}

/** Where a drawer or panel opens new terminals when a script run overrides the thread's own. */
export type PersistentTerminalLaunchContext = {
  readonly cwd: string;
  readonly worktreePath: string | null;
};

interface TerminalLaunchLocationWithEnv {
  readonly cwd: string;
  readonly worktreePath: string | null;
  readonly runtimeEnv: Record<string, string>;
}

interface PersistentThreadTerminalDrawerProps {
  threadRef: { environmentId: EnvironmentId; threadId: ThreadId };
  threadId: ThreadId;
  active: boolean;
  composerHeight: number;
  launchContext: PersistentTerminalLaunchContext | null;
  splitShortcutLabel: string | undefined;
  splitVerticalShortcutLabel: string | undefined;
  newShortcutLabel: string | undefined;
  closeShortcutLabel: string | undefined;
  keybindings: ResolvedKeybindingsConfig;
  onAddTerminalContext: (selection: TerminalContextSelection) => void;
}

export const PersistentThreadTerminalDrawer = memo(function PersistentThreadTerminalDrawer({
  threadRef,
  threadId,
  active,
  composerHeight,
  launchContext,
  splitShortcutLabel,
  splitVerticalShortcutLabel,
  newShortcutLabel,
  closeShortcutLabel,
  keybindings,
  onAddTerminalContext,
}: PersistentThreadTerminalDrawerProps) {
  const messages = useMessages();
  const canOperateTerminal = useEnvironmentScope(threadRef.environmentId, AuthTerminalOperateScope);
  const terminalActions = useThreadTerminalActions(threadRef);
  const serverWorkspace = useThreadWorkspace(threadRef);
  const draftThread = useComposerDraftStore((store) => store.getDraftThreadByRef(threadRef));
  const projectRef = serverWorkspace
    ? scopeProjectRef(threadRef.environmentId, serverWorkspace.projectId)
    : draftThread
      ? scopeProjectRef(draftThread.environmentId, draftThread.projectId)
      : null;
  const project = useProject(projectRef);
  const terminalUiState = useTerminalUiStateStore((state) =>
    selectThreadTerminalUiState(state.terminalUiStateByThreadKey, threadRef),
  );
  const visible = active && terminalUiState.terminalOpen;
  const metadata = useTerminalDrawerSessions(threadRef.environmentId, threadId);
  const knownTerminalSessions = metadata?.sessions;
  const snapshotId = metadata?.snapshotId;
  const panelSurfaces = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, threadRef).surfaces,
  );
  const panelTerminalIds = new Set(
    panelSurfaces.flatMap((surface) => (surface.kind === "terminal" ? surface.terminalIds : [])),
  );
  const drawerTerminalSessions =
    knownTerminalSessions?.filter((session) => !panelTerminalIds.has(session.target.terminalId)) ??
    [];
  const terminalLabelsById = new Map<string, string>();
  for (const session of drawerTerminalSessions) {
    terminalLabelsById.set(
      session.target.terminalId,
      resolveTerminalSessionLabel(session.target.terminalId, session.state.summary, messages),
    );
  }
  const terminalLaunchLocationsById = new Map<string, TerminalLaunchLocationWithEnv>();
  for (const session of drawerTerminalSessions) {
    const summary = session.state.summary;
    if (!project || !summary) continue;
    const worktreePathForLaunch =
      launchContext !== null ? launchContext.worktreePath : summary.worktreePath;
    terminalLaunchLocationsById.set(session.target.terminalId, {
      cwd: launchContext?.cwd ?? summary.cwd,
      worktreePath: worktreePathForLaunch,
      runtimeEnv: projectScriptRuntimeEnv({
        project: { cwd: project.workspaceRoot },
        worktreePath: worktreePathForLaunch,
      }),
    });
  }
  const serverOrderedTerminalIds = drawerTerminalSessions.map(
    (session) => session.target.terminalId,
  );
  const storeSetTerminalHeight = useTerminalUiStateStore((state) => state.setTerminalHeight);
  const storeSplitTerminal = useTerminalUiStateStore((state) => state.splitTerminal);
  const storeSplitTerminalVertical = useTerminalUiStateStore(
    (state) => state.splitTerminalVertical,
  );
  const storeNewTerminal = useTerminalUiStateStore((state) => state.newTerminal);
  const storeSetActiveTerminal = useTerminalUiStateStore((state) => state.setActiveTerminal);
  const storeCloseTerminal = useTerminalUiStateStore((state) => state.closeTerminal);
  const reconcileTerminalIds = useTerminalUiStateStore((state) => state.reconcileTerminalIds);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- feeds the server's terminal list into the terminal UI store, which owns how local ids follow it
  useEffect(() => {
    if (snapshotId === undefined) return;
    reconcileTerminalIds(threadRef, serverOrderedTerminalIds, snapshotId);
  }, [reconcileTerminalIds, serverOrderedTerminalIds, snapshotId, threadRef]);
  const worktreePath = serverWorkspace?.worktreePath ?? draftThread?.worktreePath ?? null;
  const effectiveWorktreePath = launchContext !== null ? launchContext.worktreePath : worktreePath;
  const cwd =
    launchContext?.cwd ??
    (project
      ? projectScriptCwd({
          project: { cwd: project.workspaceRoot },
          worktreePath: effectiveWorktreePath,
        })
      : null);
  const runtimeEnv = project
    ? projectScriptRuntimeEnv({
        project: { cwd: project.workspaceRoot },
        worktreePath: effectiveWorktreePath,
      })
    : {};

  const setTerminalHeight = (height: number) => {
    storeSetTerminalHeight(threadRef, height);
  };

  const launchDrawerTerminal = (place: (terminalId: string) => void) => {
    if (!cwd) return;
    const launched = terminalActions.launchTerminal({
      place,
      location: { cwd, worktreePath: effectiveWorktreePath },
    });
    if (!launched) return;
    if (visible) focusTerminal(threadRef, launched.terminalId);
    void launched.result;
  };
  const splitTerminal = useStableCallback(() =>
    launchDrawerTerminal((terminalId) => storeSplitTerminal(threadRef, terminalId)),
  );
  const splitTerminalVertical = useStableCallback(() =>
    launchDrawerTerminal((terminalId) => storeSplitTerminalVertical(threadRef, terminalId)),
  );
  const createNewTerminal = useStableCallback(() =>
    launchDrawerTerminal((terminalId) => storeNewTerminal(threadRef, terminalId)),
  );

  const activateTerminal = (terminalId: string) => {
    storeSetActiveTerminal(threadRef, terminalId);
    if (visible) focusTerminal(threadRef, terminalId);
  };

  const closeTerminal = useStableCallback((terminalId: string) => {
    if (!terminalActions.canWrite()) return;
    terminalActions.closeTerminalSession(terminalId);
    storeCloseTerminal(threadRef, terminalId);
    if (visible) focusActiveDrawerTerminal(threadRef);
  });

  const handleAddTerminalContext = (selection: TerminalContextSelection) => {
    if (!visible) {
      return;
    }
    onAddTerminalContext(selection);
  };

  if (!project || (!terminalUiState.terminalOpen && !active) || !cwd) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <div
        className={cn(
          "grid shrink-0 overflow-clip",
          active ? (visible ? "grid-rows-[1fr]" : "grid-rows-[0fr]") : "hidden",
          active &&
            "[[data-panel-animations=true]_&]:transition-[grid-template-rows] [[data-panel-animations=true]_&]:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:ease-out",
          active && visible && "[[data-panel-animations=true]_&]:starting:grid-rows-[0fr]!",
        )}
      >
        <div className="min-h-0 overflow-clip">
          <ThreadTerminalDrawer
            threadRef={threadRef}
            threadId={threadId}
            cwd={cwd}
            worktreePath={effectiveWorktreePath}
            runtimeEnv={runtimeEnv}
            visible={visible}
            height={terminalUiState.terminalHeight}
            composerHeight={composerHeight}
            // Known-session order is MRU and changes on focus; persisted store order keeps sidebar labels stable.
            terminalIds={
              canOperateTerminal ? terminalUiState.terminalIds : serverOrderedTerminalIds
            }
            activeTerminalId={terminalUiState.activeTerminalId}
            terminalGroups={terminalUiState.terminalGroups}
            activeTerminalGroupId={terminalUiState.activeTerminalGroupId}
            onSplitTerminal={splitTerminal}
            onSplitTerminalVertical={splitTerminalVertical}
            onNewTerminal={createNewTerminal}
            splitShortcutLabel={visible ? splitShortcutLabel : undefined}
            splitVerticalShortcutLabel={visible ? splitVerticalShortcutLabel : undefined}
            newShortcutLabel={visible ? newShortcutLabel : undefined}
            closeShortcutLabel={visible ? closeShortcutLabel : undefined}
            keybindings={keybindings}
            onActiveTerminalChange={activateTerminal}
            onCloseTerminal={closeTerminal}
            // bottega: A collapsed drawer retains its terminal processes.
            onCollapse={() => useTerminalUiStateStore.getState().setTerminalOpen(threadRef, false)}
            onHeightChange={setTerminalHeight}
            onAddTerminalContext={handleAddTerminalContext}
            terminalLabelsById={terminalLabelsById}
            terminalLaunchLocationsById={terminalLaunchLocationsById}
          />
        </div>
      </div>
    </Suspense>
  );
});

export interface PersistentThreadTerminalPanelProps {
  visible: boolean;
  threadRef: ScopedThreadRef;
  surface: Extract<RightPanelSurface, { kind: "terminal" }>;
  launchContext: PersistentTerminalLaunchContext | null;
  keybindings: ResolvedKeybindingsConfig;
  onAddTerminalContext: (selection: TerminalContextSelection) => void;
  onSplitTerminal: () => void;
  onSplitTerminalVertical: () => void;
  onNewTerminal: () => void;
  onActiveTerminalChange: (terminalId: string) => void;
  onCloseTerminal: (terminalId: string, threadRef?: ScopedThreadRef) => void;
  splitShortcutLabel?: string | undefined;
  splitVerticalShortcutLabel?: string | undefined;
  newShortcutLabel?: string | undefined;
  closeShortcutLabel?: string | undefined;
}

export const PersistentThreadTerminalPanel = memo(function PersistentThreadTerminalPanel({
  visible,
  threadRef,
  surface,
  launchContext,
  keybindings,
  onAddTerminalContext,
  onSplitTerminal,
  onSplitTerminalVertical,
  onNewTerminal,
  onActiveTerminalChange,
  onCloseTerminal,
  splitShortcutLabel,
  splitVerticalShortcutLabel,
  newShortcutLabel,
  closeShortcutLabel,
}: PersistentThreadTerminalPanelProps) {
  const messages = useMessages();
  // bottega: Resolve workspace and terminal sessions from targetThreadRef when opened for another checkout in a group.
  const effectiveThreadRef = surface.targetThreadRef ?? threadRef;
  const effectiveLaunchContext = surface.targetThreadRef ? null : launchContext;
  const serverWorkspace = useThreadWorkspace(effectiveThreadRef);
  const draftThread = useComposerDraftStore((store) =>
    store.getDraftThreadByRef(effectiveThreadRef),
  );
  const projectRef = serverWorkspace
    ? scopeProjectRef(effectiveThreadRef.environmentId, serverWorkspace.projectId)
    : draftThread
      ? scopeProjectRef(draftThread.environmentId, draftThread.projectId)
      : null;
  const project = useProject(projectRef);
  const knownTerminalSessions = useKnownTerminalSessions({
    environmentId: effectiveThreadRef.environmentId,
    threadId: effectiveThreadRef.threadId,
  });
  const threadWorktreePath = serverWorkspace?.worktreePath ?? draftThread?.worktreePath ?? null;
  const activeSummary =
    knownTerminalSessions?.find((session) => session.target.terminalId === surface.activeTerminalId)
      ?.state.summary ?? null;
  const worktreePath = resolveTerminalWorktreePath({
    launchContext: effectiveLaunchContext,
    summary: activeSummary,
    threadWorktreePath,
  });
  const cwd =
    effectiveLaunchContext?.cwd ??
    activeSummary?.cwd ??
    (project ? projectScriptCwd({ project: { cwd: project.workspaceRoot }, worktreePath }) : null);
  const runtimeEnv = project
    ? projectScriptRuntimeEnv({ project: { cwd: project.workspaceRoot }, worktreePath })
    : {};
  const terminalLabelsById = new Map<string, string>();
  const terminalLaunchLocationsById = new Map<string, TerminalLaunchLocationWithEnv>();
  for (const terminalId of surface.terminalIds) {
    const summary =
      knownTerminalSessions?.find((session) => session.target.terminalId === terminalId)?.state
        .summary ?? null;
    terminalLabelsById.set(terminalId, resolveTerminalSessionLabel(terminalId, summary, messages));
    if (!project) continue;
    // bottega: Resolve cwd and worktree from the execution thread's launch context when targeted.
    const terminalWorktreePath = resolveTerminalWorktreePath({
      launchContext: effectiveLaunchContext,
      summary,
      threadWorktreePath,
    });
    terminalLaunchLocationsById.set(terminalId, {
      cwd:
        effectiveLaunchContext?.cwd ??
        summary?.cwd ??
        projectScriptCwd({
          project: { cwd: project.workspaceRoot },
          worktreePath: terminalWorktreePath,
        }),
      worktreePath: terminalWorktreePath,
      runtimeEnv: projectScriptRuntimeEnv({
        project: { cwd: project.workspaceRoot },
        worktreePath: terminalWorktreePath,
      }),
    });
  }

  // bottega: Separate panel ownership (threadRef) from terminal execution ownership (effectiveThreadRef).
  const panelTerminalCallbacks = useTargetedPanelTerminalActions({
    panelThreadRef: threadRef,
    surface,
    cwd,
    worktreePath,
    fallback: {
      onSplitTerminal,
      onSplitTerminalVertical,
      onNewTerminal,
      onActiveTerminalChange,
      onCloseTerminal,
    },
  });

  if (!project || !cwd) return null;

  return (
    <Suspense fallback={null}>
      <ThreadTerminalDrawer
        mode="panel"
        visible={visible}
        // bottega: Bind drawer execution and split/new/close actions to the terminal's execution thread.
        threadRef={effectiveThreadRef}
        threadId={effectiveThreadRef.threadId}
        cwd={cwd}
        worktreePath={worktreePath}
        runtimeEnv={runtimeEnv}
        height={0}
        terminalIds={surface.terminalIds}
        activeTerminalId={surface.activeTerminalId}
        terminalGroups={[
          {
            id: surface.id,
            terminalIds: surface.terminalIds,
            ...(surface.splitDirection === "vertical"
              ? { splitDirection: "vertical" as const }
              : {}),
          },
        ]}
        activeTerminalGroupId={surface.id}
        // bottega: Route panel terminal mutations through panel-vs-execution separated callbacks.
        onSplitTerminal={panelTerminalCallbacks.onSplitTerminal}
        onSplitTerminalVertical={panelTerminalCallbacks.onSplitTerminalVertical}
        onNewTerminal={panelTerminalCallbacks.onNewTerminal}
        splitShortcutLabel={splitShortcutLabel}
        splitVerticalShortcutLabel={splitVerticalShortcutLabel}
        newShortcutLabel={newShortcutLabel}
        closeShortcutLabel={closeShortcutLabel}
        onActiveTerminalChange={panelTerminalCallbacks.onActiveTerminalChange}
        onCloseTerminal={panelTerminalCallbacks.onCloseTerminal}
        onHeightChange={() => undefined}
        onAddTerminalContext={onAddTerminalContext}
        terminalLabelsById={terminalLabelsById}
        terminalLaunchLocationsById={terminalLaunchLocationsById}
        keybindings={keybindings}
      />
    </Suspense>
  );
});

// bottega: Reconcile panel terminals owned by another checkout thread in a Multi-column group.
function TargetedPanelTerminalReconciler({
  panelThreadRef,
  executionThreadRef,
}: {
  panelThreadRef: ScopedThreadRef;
  executionThreadRef: ScopedThreadRef;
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
 * Panel terminals behind another tab have no viewport to see their session end,
 * so this drops the ones the server stops listing, as the drawer's reconcile does.
 */
export function RightPanelTerminalReconciler({ threadRef }: { threadRef: ScopedThreadRef }) {
  const metadata = useTerminalDrawerSessions(threadRef.environmentId, threadRef.threadId);
  // bottega: Track distinct foreign terminal execution owners hosted in this panel so their sessions reconcile too.
  const panelSurfaces = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, threadRef).surfaces,
  );
  const hostKey = scopedThreadKey(threadRef);
  const foreignTargets = new Map<string, ScopedThreadRef>();
  for (const surface of panelSurfaces) {
    if (surface.kind !== "terminal" || surface.targetThreadRef === undefined) continue;
    const key = scopedThreadKey(surface.targetThreadRef);
    if (key !== hostKey && !foreignTargets.has(key)) {
      foreignTargets.set(key, surface.targetThreadRef);
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- feeds the server's terminal list into the right panel store, which drops panel terminals it no longer lists
  useEffect(() => {
    if (!metadata) return;
    useRightPanelStore.getState().reconcileTerminalSurfaces(
      threadRef,
      metadata.sessions.map((session) => session.target.terminalId),
      metadata.snapshotId,
    );
  }, [metadata, threadRef]);

  // bottega: Mount targeted reconcilers for foreign checkout terminals hosted in this panel.
  return foreignTargets.size === 0 ? null : (
    <>
      {[...foreignTargets.entries()].map(([key, executionThreadRef]) => (
        <TargetedPanelTerminalReconciler
          key={key}
          panelThreadRef={threadRef}
          executionThreadRef={executionThreadRef}
        />
      ))}
    </>
  );
}
