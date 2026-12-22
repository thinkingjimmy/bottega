/**
 * [INPUT]: `project_move_request` turn items, live environment presentations, preflight/proposal RPCs, and project move store state.
 * [OUTPUT]: ProjectMoveProposalCard (inline timeline card & WorkLogRow collapse), useProjectMoveComposerBannerItem (waiting_turn_end & moved-out read-only composer banners), and projectMoveSendBlockReason.
 * [POS]: Integrates agent project-move proposals and source read-only state into TimelineV2EventRow and ChatView.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type {
  EnvironmentThreadShell,
  ThreadStructureVisibleTurnItem,
} from "@t3tools/client-runtime/state/shell";
import {
  AuthOrchestrationOperateScope,
  EnvironmentId,
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2TurnItem,
  type ProjectMovePreflightResult,
} from "@t3tools/contracts";
import { mSource, msg, useGT } from "gt-react";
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

import { useConnectSameAccountScope } from "~/bottega/connect/ThreadHandoffConnectLink";
import type { ComposerBannerStackItem } from "~/components/chat/ComposerBannerStack";
import { WorkLogRow } from "~/components/chat/WorkLog";
import { Button } from "~/components/ui/button";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import type { MessageResolver } from "~/i18n/messages";
import { readProject, useProject } from "~/state/entities";
import {
  useEnvironments,
  usePrimaryEnvironmentId,
  useRetainedRelayEnvironments,
} from "~/state/environments";
import { peerLinkEnvironment } from "~/state/peerLinks";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentsWithScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";

import {
  classifyRecoveryKind,
  isActiveMovePhase,
  isRecoveryLockedPhase,
  projectMoveScopeKey,
  resolveProjectMoveTargets,
} from "./projectMove.logic";
import { useNavigateToMovedTarget } from "./ProjectMoveBanners";
import {
  PendingProjectMoveProposalView,
  WaitingProjectMoveProposalView,
} from "./ProjectMoveProposalCardView";
import {
  projectMoveAcceptProposal,
  projectMoveDeclineProposal,
  projectMovePreflight,
} from "./projectMoveRpc";
import {
  openProjectMoveDialog,
  useProjectMoveStatus,
  useProjectMoveStore,
  useProjectMovedOutNotice,
} from "./projectMoveStore";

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
  const { environments } = useEnvironments();
  const sourceLabel =
    environments.find((env) => env.environmentId === props.environmentId)?.label ??
    props.environmentId;
  const { item, visibility } = props;
  const projectLabel = item.projectTitle ?? gt`This project`;
  const targetLabel = item.acceptedTargetLabel ?? item.targetLabel ?? gt`another computer`;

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
  const decline = useAtomCommand(projectMoveDeclineProposal, { reportFailure: false });
  const canOperate = useAtomValue(projectMoveDeclineProposal.permissionAtom(environmentId));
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
        }).finally(() => setCancelling(false));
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
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const writableEnvironmentIds = useEnvironmentsWithScope(
    environments,
    AuthOrchestrationOperateScope,
  );
  const connectScope = useConnectSameAccountScope();
  const retainedRelayEnvs = useRetainedRelayEnvironments();
  const sourcePeerLinks = useEnvironmentQuery(
    peerLinkEnvironment.list({ environmentId, input: {} }),
  );
  const project = useProject(scopeProjectRef(environmentId, item.projectId));

  const accept = useAtomCommand(projectMoveAcceptProposal, { reportFailure: false });
  const decline = useAtomCommand(projectMoveDeclineProposal, { reportFailure: false });
  const runPreflight = useAtomCommand(projectMovePreflight, { reportFailure: false });
  const canOperate = useAtomValue(projectMoveAcceptProposal.permissionAtom(environmentId));

  const sameAccountEnvironmentIds = new Set<EnvironmentId>();
  if (connectScope.primarySameAccountId != null) {
    sameAccountEnvironmentIds.add(connectScope.primarySameAccountId);
  }
  for (const id of connectScope.connect.keys()) {
    sameAccountEnvironmentIds.add(EnvironmentId.make(id));
  }

  const targets = resolveProjectMoveTargets({
    sourceEnvironmentId: environmentId,
    primaryEnvironmentId,
    environments,
    writableEnvironmentIds,
    sameAccountEnvironmentIds:
      sameAccountEnvironmentIds.size > 0 ? sameAccountEnvironmentIds : null,
    discoveredConnectMachines: [...retainedRelayEnvs.values()].map((env) => ({
      environmentId: env.environment.environmentId,
      label: env.environment.label,
      online: env.availability === "online",
    })),
    sourcePeerLinks: sourcePeerLinks.data?.links,
  });
  const selectableTargets = targets.filter((target) => target.selectable);

  const [pickedTargetId, setPickedTargetId] = useState<EnvironmentId | null>(
    item.targetEnvironmentId ?? null,
  );
  const effectiveTargetId =
    pickedTargetId && selectableTargets.some((t) => t.environmentId === pickedTargetId)
      ? pickedTargetId
      : item.targetEnvironmentId &&
          selectableTargets.some((t) => t.environmentId === item.targetEnvironmentId)
        ? item.targetEnvironmentId
        : (selectableTargets[0]?.environmentId ?? null);
  const selectedTarget =
    selectableTargets.find((target) => target.environmentId === effectiveTargetId) ?? null;
  const displayTargetLabel = selectedTarget?.label ?? item.targetLabel ?? gt`another computer`;
  const projectTitle = project?.title ?? item.projectTitle ?? gt`This project`;

  const [preflight, setPreflight] = useState<ProjectMovePreflightResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const fetchSummary = useEffectEvent((targetId: EnvironmentId) => {
    void runPreflight({
      environmentId,
      input: { projectId: item.projectId, targetEnvironmentId: targetId },
    }).then((result) => {
      if (result._tag === "Success") {
        setPreflight(result.value);
      }
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads live preflight estimate for the proposal card's selected target
  useEffect(() => {
    if (!effectiveTargetId) return;
    fetchSummary(effectiveTargetId);
  }, [effectiveTargetId]);

  const openFullChecklist = () => {
    const liveProject = readProject(scopeProjectRef(environmentId, item.projectId));
    openProjectMoveDialog({
      sourceEnvironmentId: environmentId,
      projectId: item.projectId,
      projectTitle,
      workspaceRoot: liveProject?.workspaceRoot ?? "",
      initialTargetEnvironmentId: effectiveTargetId ?? undefined,
      initialMode: "confirm",
    });
  };

  const handleAccept = async () => {
    if (inFlight.current || !selectedTarget || !canOperate) return;
    if (preflight && (!preflight.canProceed || preflight.requiresGitChoice)) {
      openFullChecklist();
      return;
    }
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
      const code =
        failure && typeof failure === "object" && "code" in failure
          ? (failure as { readonly code?: unknown }).code
          : undefined;
      if (code === "preflight_blocked") {
        openFullChecklist();
        return;
      }
      setError(
        failure instanceof Error ? failure.message : gt`Could not start moving this project.`,
      );
      return;
    }
    if (result.value.status === "started" && result.value.move) {
      useProjectMoveStore
        .getState()
        .recordInitiatedMove(result.value.move.moveId, environmentId, item.projectId);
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
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setError(failure instanceof Error ? failure.message : gt`Could not decline this proposal.`);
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
      error={error}
      onSelectTarget={(value) => {
        setPickedTargetId(value);
        setError(null);
      }}
      onReviewChecklist={openFullChecklist}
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
    return isRecoveryLockedPhase(activeMove.phase)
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
  const { environments } = useEnvironments();
  const navigateToTarget = useNavigateToMovedTarget();
  const declineProposal = useAtomCommand(projectMoveDeclineProposal, { reportFailure: false });
  const [cancellingProposal, setCancellingProposal] = useState(false);

  const envId = input.threadShell?.environmentId ?? null;
  const projectId = input.threadShell?.projectId ?? null;
  const activeMove = useProjectMoveStatus(envId, projectId);
  const movedOut = useProjectMovedOutNotice(envId, projectId);
  const reopenRecoveryToast = useProjectMoveStore((state) => state.reopenRecoveryToast);
  const canDecline = useAtomValue(
    projectMoveDeclineProposal.permissionAtom(envId ?? ("" as EnvironmentId)),
  );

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
              if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
                const failure = squashAtomCommandFailure(result);
                toastManager.add(
                  stackedThreadToast({
                    type: "error",
                    title: gt`Could not cancel move`,
                    ...(failure instanceof Error ? { description: failure.message } : {}),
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
    const isRecovery = isRecoveryLockedPhase(activeMove.phase);

    return {
      id: `project-move-active:${activeMove.moveId}:${activeMove.phase}`,
      variant: recoveryKind === "revoked" ? "error" : isRecovery ? "warning" : "info",
      icon: isRecovery ? <TriangleAlertIcon /> : <MonitorUpIcon />,
      title:
        recoveryKind === "cancelling"
          ? gt`Cancelling transfer. Editing is temporarily locked.`
          : isRecovery
            ? gt`Checking whether ${{ target: activeMove.targetLabel }} received this project`
            : gt`Moving "${{ project: activeMove.projectTitle }}" to ${{ target: activeMove.targetLabel }}`,
      actions: (
        <Button
          size="xs"
          variant="ghost"
          onClick={() => {
            if (isRecovery) {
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
          {isRecovery ? gt`Check again` : gt`View progress`}
        </Button>
      ),
    };
  }

  return null;
}
