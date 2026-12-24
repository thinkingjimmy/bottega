/**
 * [INPUT]: `project_move_request` turn items, shared target eligibility hook, preflight/proposal RPCs, and project move store state.
 * [OUTPUT]: ProjectMoveProposalCard (inline timeline card & WorkLogRow collapse), useProjectMoveComposerBannerItem (waiting_turn_end & moved-out read-only composer banners), and projectMoveSendBlockReason.
 * [POS]: Integrates agent project-move proposals and source read-only state into TimelineV2EventRow and ChatView.
 * [PROTOCOL]: Update this header when making changes.
 */

import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentThreadShell,
  ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProjectMovePreflightResult } from "@t3tools/contracts/bottega";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { mSource, msg, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  LockIcon,
  MinusIcon,
  MonitorUpIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { ComposerBannerStackItem } from "~/components/chat/ComposerBannerStack";
import { WorkLogRow } from "~/components/chat/WorkLog";
import { Button } from "~/components/ui/button";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import type { MessageResolver } from "~/i18n/messages";
import { readProject, useProject } from "~/state/entities";

import {
  classifyPreflightStep2,
  classifyRecoveryKind,
  extractProjectMoveError,
  formatProjectMoveErrorMessage,
  isActiveMovePhase,
  isMoveInRecovery,
  projectMoveScopeKey,
  type ClassifiedPreflightStep2,
} from "./projectMove.logic";
import { useNavigateToMovedTarget } from "./ProjectMoveBanners";
import {
  PendingProjectMoveProposalView,
  WaitingProjectMoveProposalView,
} from "./ProjectMoveProposalCardView";
import {
  openProjectMoveDialog,
  useProjectMoveStatus,
  useProjectMoveStore,
  useProjectMovedOutNotice,
} from "./projectMoveStore";
import {
  useProjectMoveCanOperate,
  useProjectMoveCommands,
  useProjectMoveEnvironmentsState,
  useProjectMoveTargets,
} from "./useProjectMoveTargets";

export type ProjectMoveRequestItem = Extract<
  OrchestrationV2TurnItem,
  { type: "project_move_request" }
>;

export function ProjectMoveProposalCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: ProjectMoveRequestItem;
  readonly visibility: OrchestrationV2ProjectedTurnItem["visibility"];
}) {
  const gt = useGT();
  const { environments } = useProjectMoveEnvironmentsState();
  const sourceLabel =
    environments.find((env) => env.environmentId === props.environmentId)?.label ??
    props.environmentId;
  const { item, visibility } = props;
  const projectLabel = item.projectTitle ?? gt`This project`;
  const targetLabel = item.acceptedTargetLabel ?? item.targetLabel ?? gt`another computer`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- correlates delayed waiting_turn_end proposal starts to initiator ownership and clears pending state on decline/expiry
  useEffect(() => {
    if (item.moveStatus === "started" && item.moveId !== undefined) {
      const targetEnvId = item.acceptedTargetEnvironmentId ?? item.targetEnvironmentId;
      if (targetEnvId !== undefined) {
        useProjectMoveStore.getState().correlateProposalMove({
          environmentId: props.environmentId,
          projectId: item.projectId,
          turnItemId: item.id,
          moveId: item.moveId,
          targetEnvironmentId: targetEnvId,
          targetLabel,
          projectTitle: projectLabel,
          sourceLabel,
        });
      }
      return;
    }
    if (item.moveStatus === "declined" || item.moveStatus === "expired") {
      useProjectMoveStore
        .getState()
        .clearPendingProposal(props.environmentId, item.projectId, item.id);
    }
  }, [
    item.acceptedTargetEnvironmentId,
    item.id,
    item.moveId,
    item.moveStatus,
    item.projectId,
    item.targetEnvironmentId,
    projectLabel,
    props.environmentId,
    sourceLabel,
    targetLabel,
  ]);

  if (item.moveStatus === "pending" && visibility === "local") {
    return (
      <PendingProjectMoveProposal
        environmentId={props.environmentId}
        sourceLabel={sourceLabel}
        item={item}
      />
    );
  }

  if (item.moveStatus === "waiting_turn_end") {
    return (
      <WaitingProjectMoveProposal
        environmentId={props.environmentId}
        sourceLabel={sourceLabel}
        targetLabel={targetLabel}
        item={item}
      />
    );
  }

  if (item.moveStatus === "pending") {
    return (
      <WorkLogRow
        data-v2-item-type={item.type}
        icon={<LockIcon className="size-3.5 text-icon-muted" aria-hidden />}
        label={gt`Move "${{ project: projectLabel }}" · Waiting for confirmation`}
      />
    );
  }

  if (item.moveStatus === "started") {
    return (
      <WorkLogRow
        data-v2-item-type={item.type}
        icon={<CheckIcon className="size-3.5 text-icon-muted" aria-hidden />}
        label={gt`Move "${{ project: projectLabel }}" · Moving to ${{ target: targetLabel }}`}
      />
    );
  }

  if (item.moveStatus === "declined") {
    return (
      <WorkLogRow
        data-v2-item-type={item.type}
        icon={<MinusIcon className="size-3.5 text-icon-muted" aria-hidden />}
        label={gt`Move "${{ project: projectLabel }}" · Declined`}
      />
    );
  }

  // expired
  return (
    <WorkLogRow
      data-v2-item-type={item.type}
      icon={<XIcon className="size-3.5 text-icon-muted" aria-hidden />}
      label={gt`Previous move confirmation cancelled. Project or conversation changed.`}
    />
  );
}

function WaitingProjectMoveProposal({
  environmentId,
  sourceLabel,
  targetLabel,
  item,
}: {
  readonly environmentId: EnvironmentId;
  readonly sourceLabel: string;
  readonly targetLabel: string;
  readonly item: ProjectMoveRequestItem;
}) {
  const m = useMessages();
  const { declineProposal: decline } = useProjectMoveCommands();
  const canOperate = useProjectMoveCanOperate(environmentId);
  const [cancelling, setCancelling] = useState(false);

  return (
    <WaitingProjectMoveProposalView
      sourceLabel={sourceLabel}
      targetLabel={targetLabel}
      canOperate={canOperate}
      cancelling={cancelling}
      onCancel={() => {
        setCancelling(true);
        void decline({
          environmentId,
          input: { threadId: item.threadId, turnItemId: item.id },
        })
          .then((result) => {
            if (result._tag === "Success") {
              useProjectMoveStore
                .getState()
                .clearPendingProposal(environmentId, item.projectId, item.id);
              return;
            }
            if (!isAtomCommandInterrupted(result)) {
              const failure = squashAtomCommandFailure(result);
              toastManager.add(
                stackedThreadToast({
                  type: "error",
                  title: m(msg("Could not cancel move")),
                  description: formatProjectMoveErrorMessage(
                    failure,
                    m,
                    m(msg("Could not cancel this move right now.")),
                  ),
                }),
              );
            }
          })
          .finally(() => setCancelling(false));
      }}
    />
  );
}

function PendingProjectMoveProposal({
  environmentId,
  sourceLabel,
  item,
}: {
  readonly environmentId: EnvironmentId;
  readonly sourceLabel: string;
  readonly item: ProjectMoveRequestItem;
}) {
  const gt = useGT();
  const m = useMessages();
  const project = useProject(scopeProjectRef(environmentId, item.projectId));

  const {
    acceptProposal: accept,
    declineProposal: decline,
    preflight: runPreflight,
  } = useProjectMoveCommands();
  const canOperate = useProjectMoveCanOperate(environmentId);

  const targets = useProjectMoveTargets(environmentId);
  const selectableTargets = targets.filter((target) => target.selectable);

  const [selectedTargetState, setSelectedTargetState] = useState<{
    readonly targetId: EnvironmentId;
    readonly label: string;
  } | null>(() => {
    if (item.targetEnvironmentId) {
      const matched = targets.find((target) => target.environmentId === item.targetEnvironmentId);
      return {
        targetId: item.targetEnvironmentId,
        label: matched?.label ?? item.targetLabel ?? item.targetEnvironmentId,
      };
    }
    const firstSelectable = selectableTargets[0];
    return firstSelectable
      ? { targetId: firstSelectable.environmentId, label: firstSelectable.label }
      : null;
  });

  const matchedSelection =
    selectedTargetState !== null
      ? (selectableTargets.find((t) => t.environmentId === selectedTargetState.targetId) ?? null)
      : null;
  const selectionLost = selectedTargetState !== null && matchedSelection === null;
  const autoTarget = selectedTargetState === null ? (selectableTargets[0] ?? null) : null;

  // Never silently substitute another computer when the proposed or selected target becomes unavailable.
  const selectedTarget = selectionLost ? null : (matchedSelection ?? autoTarget);
  const effectiveTargetId = selectedTarget?.environmentId ?? null;
  const selectionLostError =
    selectionLost && selectedTargetState !== null
      ? gt`${{ target: selectedTargetState.label }} is no longer available. Choose another computer to continue.`
      : null;
  const displayTargetLabel =
    selectedTarget?.label ??
    (selectionLost ? gt`another computer` : (item.targetLabel ?? gt`another computer`));
  const projectTitle = project?.title ?? item.projectTitle ?? gt`This project`;

  const [preflightState, setPreflightState] = useState<{
    readonly targetId: EnvironmentId | null;
    readonly data: ProjectMovePreflightResult | null;
  }>({ targetId: null, data: null });
  const preflight = preflightState.targetId === effectiveTargetId ? preflightState.data : null;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const preflightSeqRef = useRef(0);

  const fetchSummary = useEffectEvent((targetId: EnvironmentId) => {
    const seq = ++preflightSeqRef.current;
    void runPreflight({
      environmentId,
      input: { projectId: item.projectId, targetEnvironmentId: targetId },
    }).then((result) => {
      if (seq !== preflightSeqRef.current) return;
      if (result._tag === "Success") {
        setPreflightState({ targetId, data: result.value });
      }
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads live preflight estimate and invalidates in-flight lookups when the selected target changes or disconnects
  useEffect(() => {
    if (!effectiveTargetId) {
      preflightSeqRef.current += 1;
      return;
    }
    fetchSummary(effectiveTargetId);
  }, [effectiveTargetId]);

  const openFullChecklist = (initialStep2?: {
    readonly targetEnvironmentId: EnvironmentId;
    readonly info: ClassifiedPreflightStep2;
  }) => {
    const liveProject = readProject(scopeProjectRef(environmentId, item.projectId));
    openProjectMoveDialog({
      sourceEnvironmentId: environmentId,
      projectId: item.projectId,
      projectTitle,
      workspaceRoot: liveProject?.workspaceRoot ?? "",
      initialTargetEnvironmentId:
        initialStep2?.targetEnvironmentId ?? effectiveTargetId ?? undefined,
      initialMode: "confirm",
      proposal: { threadId: item.threadId, turnItemId: item.id },
      ...(initialStep2 ? { initialStep2 } : {}),
    });
  };

  const handleAccept = async () => {
    if (inFlight.current || !selectedTarget || !canOperate) return;
    // Always let `acceptProposal` decide eligibility so a running proposing reply can enter
    // `waiting_turn_end` instead of being blocked by ordinary preflight's `active_threads`.
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    const result = await accept({
      environmentId,
      input: {
        threadId: item.threadId,
        turnItemId: item.id,
        targetEnvironmentId: selectedTarget.environmentId,
      },
    }).finally(() => {
      inFlight.current = false;
      setSubmitting(false);
    });
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const failure = squashAtomCommandFailure(result);
      const extracted = extractProjectMoveError(failure);
      if (extracted?.code === "preflight_blocked") {
        const blockers = extracted.blockers ?? [];
        const step2Info: ClassifiedPreflightStep2 =
          blockers.length > 0
            ? (classifyPreflightStep2({ blockers, requiresGitChoice: false }) ?? {
                kind: "connection",
                blockers,
                requiresConnectSettings: false,
              })
            : { kind: "gitless", blockers: [], requiresConnectSettings: false };
        openFullChecklist({
          targetEnvironmentId: selectedTarget.environmentId,
          info: step2Info,
        });
        return;
      }
      setError(
        formatProjectMoveErrorMessage(failure, m, m(msg("Could not start moving this project."))),
      );
      return;
    }
    if (result.value.status === "waiting_turn_end") {
      useProjectMoveStore.getState().recordPendingProposal({
        sourceEnvironmentId: environmentId,
        projectId: item.projectId,
        threadId: item.threadId,
        turnItemId: item.id,
        targetEnvironmentId: selectedTarget.environmentId,
        targetLabel: selectedTarget.label,
        projectTitle,
        sourceLabel,
      });
      return;
    }
    if (result.value.status === "started" && result.value.move) {
      useProjectMoveStore.getState().recordInitiatedMove({
        moveId: result.value.move.moveId,
        sourceEnvironmentId: environmentId,
        projectId: item.projectId,
        projectTitle: result.value.move.projectTitle,
        sourceLabel: result.value.move.sourceLabel,
        targetEnvironmentId: result.value.move.targetEnvironmentId,
        targetLabel: result.value.move.targetLabel,
      });
      useProjectMoveStore.getState().applyStreamEvent(environmentId, {
        kind: "status",
        status: result.value.move,
      });
    }
  };

  const handleDecline = async () => {
    if (inFlight.current || !canOperate) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    const result = await decline({
      environmentId,
      input: { threadId: item.threadId, turnItemId: item.id },
    }).finally(() => {
      inFlight.current = false;
      setSubmitting(false);
    });
    if (result._tag === "Success") {
      useProjectMoveStore.getState().clearPendingProposal(environmentId, item.projectId, item.id);
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setError(
        formatProjectMoveErrorMessage(failure, m, m(msg("Could not decline this proposal."))),
      );
    }
  };

  return (
    <PendingProjectMoveProposalView
      projectTitle={projectTitle}
      sourceLabel={sourceLabel}
      displayTargetLabel={displayTargetLabel}
      targets={targets}
      effectiveTargetId={effectiveTargetId}
      selectedTarget={selectedTarget}
      preflight={preflight}
      canOperate={canOperate}
      submitting={submitting}
      error={selectionLostError ?? error}
      onSelectTarget={(value) => {
        const picked = targets.find((target) => target.environmentId === value);
        setSelectedTargetState({
          targetId: value,
          label: picked?.label ?? value,
        });
        setError(null);
      }}
      onReviewChecklist={() => openFullChecklist()}
      onDecline={() => void handleDecline()}
      onAccept={() => void handleAccept()}
    />
  );
}

/**
 * Returns a composer send-block reason while a project is actively locked by a move
 * or has already moved out to another computer.
 * Returns `null` during `waiting_turn_end` so sending a new message cancels the queued proposal.
 */
export function projectMoveSendBlockReason(
  shell: Pick<EnvironmentThreadShell, "environmentId" | "projectId"> | null | undefined,
  resolve: MessageResolver = mSource,
): string | null {
  if (!shell) return null;
  const scopeKey = projectMoveScopeKey(shell.environmentId, shell.projectId);
  const state = useProjectMoveStore.getState();
  const movedOut = state.movedOutByKey[scopeKey];
  if (movedOut) {
    return resolve(msg`Moved to ${{ target: movedOut.targetLabel }}`);
  }
  const activeMove = state.activeMovesByKey[scopeKey];
  if (activeMove && isActiveMovePhase(activeMove.phase)) {
    return isMoveInRecovery(activeMove)
      ? resolve(msg`Checking whether ${{ target: activeMove.targetLabel }} received this project`)
      : resolve(msg`Moving to ${{ target: activeMove.targetLabel }}`);
  }
  return null;
}

/**
 * Builds the ChatView composer banner for `waiting_turn_end`, source moved-out read-only state,
 * or an active transfer / recovery lock.
 */
export function useProjectMoveComposerBannerItem(input: {
  readonly threadShell: Pick<EnvironmentThreadShell, "environmentId" | "id" | "projectId"> | null;
  readonly visibleTurnItems?:
    | ReadonlyArray<OrchestrationV2ProjectedTurnItem | ThreadStructureVisibleTurnItem>
    | undefined;
  readonly projectTitle?: string | null | undefined;
}): ComposerBannerStackItem | null {
  const gt = useGT();
  const m = useMessages();
  const { environments } = useProjectMoveEnvironmentsState();
  const navigateToTarget = useNavigateToMovedTarget();
  const { declineProposal } = useProjectMoveCommands();
  const [cancellingProposal, setCancellingProposal] = useState(false);

  const envId = input.threadShell?.environmentId ?? null;
  const projectId = input.threadShell?.projectId ?? null;
  const activeMove = useProjectMoveStatus(envId, projectId);
  const movedOut = useProjectMovedOutNotice(envId, projectId);
  const reopenRecoveryToast = useProjectMoveStore((state) => state.reopenRecoveryToast);
  const canDecline = useProjectMoveCanOperate(envId);

  if (!input.threadShell || !envId || !projectId) return null;

  const sourceLabel = environments.find((env) => env.environmentId === envId)?.label ?? envId;

  const waitingProposal = input.visibleTurnItems?.find(
    (
      entry,
    ): entry is (OrchestrationV2ProjectedTurnItem | ThreadStructureVisibleTurnItem) & {
      readonly item: ProjectMoveRequestItem;
    } => entry.item.type === "project_move_request" && entry.item.moveStatus === "waiting_turn_end",
  )?.item;

  if (waitingProposal) {
    const targetLabel =
      waitingProposal.acceptedTargetLabel ?? waitingProposal.targetLabel ?? gt`another computer`;
    return {
      id: `project-move-waiting:${waitingProposal.id}`,
      variant: "info",
      icon: <MonitorUpIcon />,
      title: gt`Waiting for this reply to finish before moving to ${{ target: targetLabel }}`,
      description: gt`Cancel anytime. Sending a new message cancels this confirmation automatically.`,
      actions: canDecline ? (
        <Button
          size="xs"
          variant="ghost"
          disabled={cancellingProposal}
          onClick={() => {
            setCancellingProposal(true);
            void declineProposal({
              environmentId: envId,
              input: { threadId: waitingProposal.threadId, turnItemId: waitingProposal.id },
            }).then((result) => {
              setCancellingProposal(false);
              if (result._tag === "Success") {
                useProjectMoveStore
                  .getState()
                  .clearPendingProposal(envId, projectId, waitingProposal.id);
                return;
              }
              if (!isAtomCommandInterrupted(result)) {
                const failure = squashAtomCommandFailure(result);
                toastManager.add(
                  stackedThreadToast({
                    type: "error",
                    title: gt`Could not cancel move`,
                    description: formatProjectMoveErrorMessage(
                      failure,
                      m,
                      m(msg("Could not cancel this move right now.")),
                    ),
                  }),
                );
              }
            });
          }}
        >
          {cancellingProposal ? gt`Cancelling…` : gt`Cancel move`}
        </Button>
      ) : undefined,
    };
  }

  if (movedOut) {
    const projectName =
      input.projectTitle ??
      movedOut.workspaceRoot.split("/").filter(Boolean).at(-1) ??
      gt`This project`;
    return {
      id: `project-move-moved-out:${envId}:${projectId}:${movedOut.moveId}`,
      variant: "info",
      icon: <MonitorUpIcon />,
      title: gt`"${{ project: projectName }}" moved to ${{ target: movedOut.targetLabel }}`,
      description: gt`This ${{ source: sourceLabel }} copy is read-only; auto-pull and scheduled tasks are paused.`,
      actions: (
        <Button
          size="xs"
          variant="ghost"
          onClick={() => navigateToTarget(movedOut.targetEnvironmentId, movedOut.targetProjectId)}
        >
          {gt`Open on ${{ target: movedOut.targetLabel }}`}
          <ArrowUpRightIcon />
        </Button>
      ),
    };
  }

  if (activeMove && isActiveMovePhase(activeMove.phase)) {
    const scopeKey = projectMoveScopeKey(envId, projectId);
    const recoveryKind = classifyRecoveryKind(activeMove);
    const inRecovery = isMoveInRecovery(activeMove);

    return {
      id: `project-move-active:${activeMove.moveId}:${activeMove.phase}`,
      variant: recoveryKind === "revoked" ? "error" : inRecovery ? "warning" : "info",
      icon: inRecovery ? <TriangleAlertIcon /> : <MonitorUpIcon />,
      title:
        recoveryKind === "cancelling"
          ? gt`Cancelling transfer. Editing is temporarily locked.`
          : inRecovery
            ? gt`Checking whether ${{ target: activeMove.targetLabel }} received this project`
            : gt`Moving "${{ project: activeMove.projectTitle }}" to ${{ target: activeMove.targetLabel }}`,
      actions: (
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            if (inRecovery) {
              reopenRecoveryToast(scopeKey);
            } else {
              const liveProject = readProject(scopeProjectRef(envId, projectId));
              openProjectMoveDialog({
                sourceEnvironmentId: envId,
                projectId,
                projectTitle: activeMove.projectTitle,
                workspaceRoot: liveProject?.workspaceRoot ?? "",
                initialMode: "progress",
              });
            }
          }}
        >
          {inRecovery ? gt`Check again` : gt`View progress`}
        </Button>
      ),
    };
  }

  return null;
}
